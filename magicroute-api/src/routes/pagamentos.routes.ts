import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { requireAdmin, requireSuperAdmin } from '../middleware/auth';
import { invalidarCacheAssinatura } from '../middleware/subscription';
import {
  garantirAssinaturaEmpresa,
  getConfiguracoesSistema,
  listarPlanos,
  obterPlanoPorCodigo,
  obterResumoAssinaturaEmpresa,
  setConfiguracaoSistema,
} from '../services/subscription.service';
import {
  confirmarPagamentoEAtivarAssinatura,
  criarCheckoutMensalInfinitePay,
  getInfinitePayConfig,
  processarEventoWebhookInfinitePay,
  verifyWebhookToken,
} from '../services/infinitepay.service';
import { registrarLogInterno } from './logs.routes';

const router = Router();

// ==========================================
// 1. ROTAS DA EMPRESA AUTENTICADA (ADMIN / MOTORISTA)
// ==========================================

/**
 * GET /api/pagamentos/assinatura
 * Retorna resumo completo da assinatura da empresa autenticada + planos disponíveis
 */
router.get('/assinatura', async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(401).json({ mensagem: 'Sessão inválida.' });
    }

    const [resumo, planos] = await Promise.all([
      obterResumoAssinaturaEmpresa(idEmpresa),
      listarPlanos(true),
    ]);

    const ipCfg = getInfinitePayConfig();

    res.json({
      ...resumo,
      isSuperAdmin: Boolean(req.auth?.isSuperAdmin),
      infinitePayConfigurado: ipCfg.configurado,
      planos,
    });
  } catch (err: any) {
    console.error('[PAGAMENTOS assinatura]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao consultar assinatura.' });
  }
});

/**
 * GET /api/pagamentos/planos
 */
router.get('/planos', async (_req: Request, res: Response) => {
  try {
    const planos = await listarPlanos(true);
    res.json(planos);
  } catch (err: any) {
    console.error('[PAGAMENTOS planos]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao listar planos.' });
  }
});

/**
 * GET /api/pagamentos/historico
 * Histórico de cobranças da própria empresa (restrito a Admin)
 */
router.get('/historico', requireAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const pool = await getPool();
    const result = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`
        SELECT TOP 50
          p.ID, p.OrderNSU, p.CodigoPlano, pl.NomeExibicao AS NomePlano,
          p.ValorCentavos, p.ValorPagoCentavos, p.MetodoPagamento, p.Parcelas,
          p.Status, p.CheckoutUrl, p.InfiniteSlug, p.TransactionNSU, p.ReceiptUrl,
          p.Observacoes, p.CriadoPorNome, p.CriadoEm, p.PagoEm
        FROM startapp_magicroute..PagamentosAssinatura p
        LEFT JOIN startapp_magicroute..PlanosAssinatura pl ON pl.CodigoPlano = p.CodigoPlano
        WHERE p.IDEmpresa = @idEmpresa
        ORDER BY p.CriadoEm DESC
      `);

    res.json(result.recordset);
  } catch (err: any) {
    console.error('[PAGAMENTOS historico]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao consultar histórico de pagamentos.' });
  }
});

/**
 * POST /api/pagamentos/checkout
 * Gera link de pagamento mensal (30 dias) na InfinitePay (PIX ou Cartão)
 */
router.post('/checkout', requireAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const resumoAtual = await obterResumoAssinaturaEmpresa(idEmpresa);
    if (resumoAtual.ehEmpresaVinculada) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `Esta empresa faz parte do grupo econômico de ${resumoAtual.titularGrupo?.nomeEmpresa || 'empresa titular'} e não possui cobrança individual.`,
      });
    }

    const codigoPlano = String(req.body.codigoPlano || req.body.CodigoPlano || '').trim().toLowerCase();

    if (!codigoPlano) {
      return res.status(400).json({ sucesso: false, mensagem: 'Informe o plano desejado.' });
    }

    // Bloqueia downgrade caso o novo plano comporte menos CNPJs adicionais do que os já vinculados ativos
    const novoPlano = await obterPlanoPorCodigo(codigoPlano);
    if (!novoPlano || !novoPlano.Ativo) {
      return res.status(400).json({ sucesso: false, mensagem: 'Plano selecionado não encontrado ou inativo.' });
    }
    const vinculadosAtivos = Number(resumoAtual.cnpjsVinculadosAtivos || 0);
    const maxNovoPlano = Number(novoPlano.MaxCnpjsAdicionais || 0);
    if (vinculadosAtivos > maxNovoPlano) {
      const excedentes = vinculadosAtivos - maxNovoPlano;
      return res.status(400).json({
        sucesso: false,
        codigo: 'CNPJS_EXCEDENTES',
        mensagem: `Não é possível migrar para o plano ${novoPlano.NomeExibicao} (limite de ${maxNovoPlano} CNPJ(s) adicional(is)) pois há ${vinculadosAtivos} CNPJ(s) vinculado(s) ao seu grupo. Solicite a desvinculação de pelo menos ${excedentes} CNPJ(s) antes do downgrade.`,
      });
    }

    // Teste controlado de renovação PIX R$ 1,00 exclusivamente para o usuário 1 da Empresa 1 ao clicar em Renovar
    const ehTesteRenovacaoUsuario1 =
      idEmpresa === 1 &&
      Number(req.auth?.codigo) === 1 &&
      codigoPlano === String(resumoAtual.codigoPlano || '').toLowerCase();

    const checkout = await criarCheckoutMensalInfinitePay({
      idEmpresa,
      codigoPlano,
      usuarioCodigo: Number(req.auth?.codigo || 0),
      usuarioNome: String(req.auth?.nomeUsuario || 'Administrador'),
      ...(ehTesteRenovacaoUsuario1
        ? { valorCentavosOverride: 100, descricaoSufixo: ' [Teste PIX R$ 1,00]' }
        : {}),
    });

    res.json({
      sucesso: true,
      ...checkout,
    });
  } catch (err: any) {
    console.error('[PAGAMENTOS checkout]', err?.message);
    res.status(400).json({
      sucesso: false,
      mensagem: err?.message || 'Não foi possível gerar o link de pagamento.',
    });
  }
});

/**
 * POST /api/pagamentos/confirmar
 * Valida o pagamento junto à InfinitePay (/payment_check) no servidor e ativa o plano.
 * Nunca ativa plano apenas por querystring sem validação server-side.
 */
router.post('/confirmar', requireAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const orderNsu = String(req.body.order_nsu || req.body.orderNsu || '').trim();
    const transactionNsu = String(req.body.transaction_nsu || req.body.transactionNsu || '').trim() || null;
    const slug = String(req.body.slug || req.body.invoice_slug || '').trim() || null;
    const receiptUrl = String(req.body.receipt_url || req.body.receiptUrl || '').trim() || null;

    if (!orderNsu) {
      return res.status(400).json({ sucesso: false, pago: false, mensagem: 'Identificador do pedido (order_nsu) é obrigatório.' });
    }

    const resultado = await confirmarPagamentoEAtivarAssinatura({
      orderNsu,
      transactionNsu,
      slug,
      receiptUrl,
      idEmpresaEsperada: idEmpresa,
    });

    res.json(resultado);
  } catch (err: any) {
    console.error('[PAGAMENTOS confirmar]', err?.message);
    res.status(500).json({
      sucesso: false,
      pago: false,
      mensagem: err?.message || 'Erro ao confirmar pagamento.',
    });
  }
});

// ==========================================
// 1.5 GRUPO ECONÔMICO / CNPJs ADICIONAIS (CLIENTE)
// ==========================================

const ALLOWED_DOC_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

function limparCnpj(valor: string): string {
  return String(valor || '').replace(/\D/g, '');
}

function extrairMetadadosDocs(rawJson: string | null | undefined): Array<{ nome: string; mimeType: string; tamanhoBytes: number }> {
  try {
    const arr = JSON.parse(String(rawJson || '[]'));
    if (!Array.isArray(arr)) return [];
    return arr.map((d: any) => ({
      nome: String(d?.nome || 'documento'),
      mimeType: String(d?.mimeType || 'application/octet-stream'),
      tamanhoBytes: Number(d?.tamanhoBytes || 0),
    }));
  } catch {
    return [];
  }
}

/**
 * GET /api/pagamentos/grupo
 * Lista CNPJs vinculados e solicitações de inclusão da empresa autenticada
 */
router.get('/grupo', requireAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const resumo = await obterResumoAssinaturaEmpresa(idEmpresa);
    const pool = await getPool();

    const idTitularRef = resumo.ehEmpresaVinculada && resumo.idEmpresaTitular ? resumo.idEmpresaTitular : idEmpresa;

    const [vincRes, solRes] = await Promise.all([
      pool.request()
        .input('idTitular', sql.Int, idTitularRef)
        .query(`
          SELECT e.IDEmpresa, e.NomeEmpresa, e.CNPJ, ea.AtualizadoEm AS VinculadoEm
          FROM startapp_magicroute.dbo.EmpresasAssinaturas ea
          INNER JOIN startapp_magicroute.dbo.Empresas e ON e.IDEmpresa = ea.IDEmpresa
          WHERE ea.IDEmpresaTitular = @idTitular
          ORDER BY e.NomeEmpresa ASC
        `),
      resumo.ehEmpresaVinculada
        ? Promise.resolve({ recordset: [] })
        : pool.request()
            .input('idTitular', sql.Int, idEmpresa)
            .query(`
              SELECT TOP 50
                ID, IDEmpresaTitular, IDEmpresaVinculada, CnpjSolicitado, RazaoSocialSolicitada,
                ObservacaoCliente, DocumentosJson, Status, MotivoDecisao,
                SolicitadoPorNome, AnalisadoPorNome, CriadoEm, AnalisadoEm
              FROM startapp_magicroute.dbo.SolicitacoesVinculoCnpj
              WHERE IDEmpresaTitular = @idTitular
              ORDER BY CriadoEm DESC
            `),
    ]);

    const solicitacoes = solRes.recordset.map((s: any) => ({
      ID: s.ID,
      IDEmpresaTitular: s.IDEmpresaTitular,
      IDEmpresaVinculada: s.IDEmpresaVinculada,
      CnpjSolicitado: s.CnpjSolicitado,
      RazaoSocialSolicitada: s.RazaoSocialSolicitada,
      ObservacaoCliente: s.ObservacaoCliente || '',
      Documentos: extrairMetadadosDocs(s.DocumentosJson),
      Status: s.Status,
      MotivoDecisao: s.MotivoDecisao || '',
      SolicitadoPorNome: s.SolicitadoPorNome || '',
      AnalisadoPorNome: s.AnalisadoPorNome || '',
      CriadoEm: s.CriadoEm,
      AnalisadoEm: s.AnalisadoEm,
    }));

    res.json({
      ehEmpresaVinculada: resumo.ehEmpresaVinculada,
      titularGrupo: resumo.titularGrupo,
      maxCnpjsAdicionais: resumo.plano.MaxCnpjsAdicionais || 0,
      cnpjsVinculadosAtivos: vincRes.recordset.length,
      pendentes: solicitacoes.filter((s: any) => String(s.Status).toUpperCase() === 'PENDENTE').length,
      vinculadas: vincRes.recordset,
      solicitacoes,
    });
  } catch (err: any) {
    console.error('[PAGAMENTOS grupo GET]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao consultar CNPJs do grupo econômico.' });
  }
});

/**
 * POST /api/pagamentos/grupo/solicitar
 * Envia solicitação de inclusão de CNPJ do mesmo grupo + documentos comprobatórios para análise Master
 */
router.post('/grupo/solicitar', requireAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const resumo = await obterResumoAssinaturaEmpresa(idEmpresa);

    if (resumo.bloqueada && !req.auth?.isSuperAdmin) {
      return res.status(402).json({
        sucesso: false,
        codigo: 'ASSINATURA_VENCIDA',
        mensagem:
          resumo.motivoBloqueio ||
          'Sua assinatura está vencida. Renove o plano antes de solicitar a inclusão de CNPJs no grupo econômico.',
      });
    }

    if (resumo.ehEmpresaVinculada) {
      return res.status(403).json({
        sucesso: false,
        mensagem: 'Empresas vinculadas não podem adicionar outros CNPJs. A solicitação deve ser feita pela empresa titular.',
      });
    }

    const limiteCnpjs = Number(resumo.plano.MaxCnpjsAdicionais || 0);
    if (limiteCnpjs <= 0 && !req.auth?.isSuperAdmin) {
      return res.status(403).json({
        sucesso: false,
        codigo: 'LIMITE_PLANO',
        mensagem: `O plano ${resumo.plano.NomeExibicao} não inclui CNPJs adicionais. Faça upgrade para o plano Ouro (até 2 CNPJs) ou Diamante (até 5 CNPJs).`,
      });
    }

    const cnpjRaw = String(req.body.cnpj || '').trim();
    const cnpjDigitos = limparCnpj(cnpjRaw);
    const razaoSocial = String(req.body.razaoSocial || '').trim().slice(0, 150);
    const observacao = String(req.body.observacao || '').trim().slice(0, 500);
    const documentos = Array.isArray(req.body.documentos) ? req.body.documentos : [];

    if (cnpjDigitos.length !== 14) {
      return res.status(400).json({ sucesso: false, mensagem: 'Informe um CNPJ válido com 14 dígitos.' });
    }
    if (!razaoSocial || razaoSocial.length < 3) {
      return res.status(400).json({ sucesso: false, mensagem: 'Informe a Razão Social ou nome da empresa do grupo.' });
    }
    if (documentos.length === 0) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Anexe os documentos comprobatórios das empresas e o quadro societário (PDF ou imagem) para análise.',
      });
    }
    if (documentos.length > 4) {
      return res.status(400).json({ sucesso: false, mensagem: 'Envie no máximo 4 arquivos por solicitação.' });
    }

    const docsValidados: Array<{ nome: string; mimeType: string; tamanhoBytes: number; base64: string }> = [];
    let totalBytesAnexos = 0;
    for (const d of documentos) {
      const nome = String(d?.nome || 'documento').trim().slice(0, 120);
      const mimeType = String(d?.mimeType || '').toLowerCase().trim();
      const base64 = String(d?.base64 || '').trim();

      if (!ALLOWED_DOC_MIMES.has(mimeType)) {
        return res.status(400).json({
          sucesso: false,
          mensagem: `Formato não permitido em "${nome}". Envie apenas PDF, JPG, PNG ou WEBP.`,
        });
      }
      if (!base64 || base64.length < 20) {
        return res.status(400).json({ sucesso: false, mensagem: `Arquivo "${nome}" está vazio ou inválido.` });
      }
      const bytesAprox = Math.floor((base64.length * 3) / 4);
      if (bytesAprox > 5 * 1024 * 1024) {
        return res.status(400).json({
          sucesso: false,
          mensagem: `O arquivo "${nome}" excede o limite máximo de 5 MB.`,
        });
      }
      totalBytesAnexos += bytesAprox;
      if (totalBytesAnexos > 20 * 1024 * 1024) {
        return res.status(400).json({
          sucesso: false,
          mensagem: 'O tamanho total combinado dos documentos excede o limite máximo de 20 MB.',
        });
      }
      docsValidados.push({ nome, mimeType, tamanhoBytes: bytesAprox, base64 });
    }

    const pool = await getPool();

    // Checa CNPJ da própria empresa titular
    const selfRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`SELECT TOP 1 CNPJ FROM startapp_magicroute.dbo.Empresas WHERE IDEmpresa = @idEmpresa`);
    const selfCnpj = limparCnpj(String(selfRes.recordset[0]?.CNPJ || ''));
    if (selfCnpj && selfCnpj === cnpjDigitos) {
      return res.status(400).json({ sucesso: false, mensagem: 'Não é possível vincular o mesmo CNPJ da empresa titular.' });
    }

    // Checa cota (vinculados ativos + solicitações pendentes)
    const cotaRes = await pool.request()
      .input('idTitular', sql.Int, idEmpresa)
      .query(`
        SELECT
          (SELECT COUNT(*) FROM startapp_magicroute.dbo.EmpresasAssinaturas WHERE IDEmpresaTitular = @idTitular) AS Ativos,
          (SELECT COUNT(*) FROM startapp_magicroute.dbo.SolicitacoesVinculoCnpj WHERE IDEmpresaTitular = @idTitular AND Status = 'PENDENTE') AS Pendentes
      `);
    const ativos = Number(cotaRes.recordset[0]?.Ativos || 0);
    const pendentes = Number(cotaRes.recordset[0]?.Pendentes || 0);
    if (limiteCnpjs > 0 && ativos + pendentes >= limiteCnpjs) {
      return res.status(403).json({
        sucesso: false,
        mensagem: `Limite de ${limiteCnpjs} CNPJ(s) adicional(is) do plano ${resumo.plano.NomeExibicao} atingido (${ativos} ativo(s) e ${pendentes} em análise).`,
      });
    }

    // Checa duplicidade pendente para este CNPJ
    const dupRes = await pool.request()
      .input('cnpjDigits', sql.VarChar(20), cnpjDigitos)
      .query(`
        SELECT TOP 1 ID, Status, IDEmpresaTitular
        FROM startapp_magicroute.dbo.SolicitacoesVinculoCnpj
        WHERE REPLACE(REPLACE(REPLACE(REPLACE(CnpjSolicitado, '.', ''), '/', ''), '-', ''), ' ', '') = @cnpjDigits
          AND Status = 'PENDENTE'
      `);
    if (dupRes.recordset.length > 0) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Já existe uma solicitação em análise para este CNPJ.',
      });
    }

    // Verifica se o CNPJ já existe na tabela Empresas (e se já está vinculado a outro titular ou é titular de filiais)
    const empAlvoRes = await pool.request()
      .input('cnpjDigits', sql.VarChar(20), cnpjDigitos)
      .query(`
        SELECT TOP 1 e.IDEmpresa, ea.IDEmpresaTitular
        FROM startapp_magicroute.dbo.Empresas e
        LEFT JOIN startapp_magicroute.dbo.EmpresasAssinaturas ea ON ea.IDEmpresa = e.IDEmpresa
        WHERE REPLACE(REPLACE(REPLACE(REPLACE(e.CNPJ, '.', ''), '/', ''), '-', ''), ' ', '') = @cnpjDigits
      `);

    const idEmpAlvo = empAlvoRes.recordset[0]?.IDEmpresa ? Number(empAlvoRes.recordset[0].IDEmpresa) : null;
    const titularExistente = empAlvoRes.recordset[0]?.IDEmpresaTitular ? Number(empAlvoRes.recordset[0].IDEmpresaTitular) : null;
    if (titularExistente) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Este CNPJ já está vinculado a um grupo econômico ativo.',
      });
    }

    if (idEmpAlvo) {
      const alvoEhTitularRes = await pool.request()
        .input('idEmpAlvo', sql.Int, idEmpAlvo)
        .query(`
          SELECT COUNT(*) AS Qtd
          FROM startapp_magicroute.dbo.EmpresasAssinaturas
          WHERE IDEmpresaTitular = @idEmpAlvo
        `);
      if (Number(alvoEhTitularRes.recordset[0]?.Qtd || 0) > 0) {
        return res.status(400).json({
          sucesso: false,
          mensagem: 'Este CNPJ já é titular de outro grupo econômico com filiais vinculadas e não pode ser vinculado como filial.',
        });
      }
    }

    const cnpjFormatado = cnpjDigitos.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5');

    await pool.request()
      .input('idTitular', sql.Int, idEmpresa)
      .input('idVinculada', sql.Int, idEmpAlvo)
      .input('cnpj', sql.VarChar(25), cnpjFormatado)
      .input('razao', sql.NVarChar(150), razaoSocial)
      .input('obs', sql.NVarChar(500), observacao)
      .input('docsJson', sql.NVarChar(sql.MAX), JSON.stringify(docsValidados))
      .input('solCod', sql.Int, Number(req.auth?.codigo || 0))
      .input('solNome', sql.NVarChar(120), String(req.auth?.nomeUsuario || 'Administrador'))
      .query(`
        INSERT INTO startapp_magicroute.dbo.SolicitacoesVinculoCnpj
          (IDEmpresaTitular, IDEmpresaVinculada, CnpjSolicitado, RazaoSocialSolicitada, ObservacaoCliente, DocumentosJson, Status, SolicitadoPorCodigo, SolicitadoPorNome)
        VALUES
          (@idTitular, @idVinculada, @cnpj, @razao, @obs, @docsJson, 'PENDENTE', @solCod, @solNome)
      `);

    try {
      await registrarLogInterno({
        idEmpresa,
        idLote: null,
        usuario: req.auth?.nomeUsuario || 'Admin',
        tipoAcao: 'SOLICITACAO_GRUPO_CNPJ',
        descricao: `Solicitou inclusão do CNPJ ${cnpjFormatado} (${razaoSocial}) no grupo econômico com ${docsValidados.length} documento(s) para análise.`,
      });
    } catch {}

    res.json({
      sucesso: true,
      mensagem: 'Solicitação enviada com sucesso! Os documentos serão analisados pelo administrador do MagicRoute para aprovação.',
    });
  } catch (err: any) {
    console.error('[PAGAMENTOS grupo solicitar]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao enviar solicitação de vínculo de CNPJ.' });
  }
});

// ==========================================
// 2. WEBHOOK PÚBLICO INFINITEPAY
// ==========================================

/**
 * POST /api/pagamentos/webhook/infinitepay?token=...
 * Recebe notificações assíncronas da InfinitePay e revalida via /payment_check
 */
router.post('/webhook/infinitepay', async (req: Request, res: Response) => {
  try {
    const token = String(req.query.token || '').trim();
    if (!verifyWebhookToken(token)) {
      console.warn('[INFINITEPAY WEBHOOK] Token inválido recebido.');
      return res.status(401).json({ ok: false, mensagem: 'Token de webhook inválido.' });
    }

    const result = await processarEventoWebhookInfinitePay(req.body || {});
    if (!result.ok) {
      return res.status(400).json(result);
    }

    res.status(200).json(result);
  } catch (err: any) {
    console.error('[INFINITEPAY WEBHOOK] Erro:', err?.message);
    res.status(400).json({ ok: false, mensagem: 'Erro ao processar webhook.' });
  }
});

// ==========================================
// 3. PAINEL MASTER (SUPER ADMIN)
// ==========================================

/**
 * GET /api/pagamentos/master/empresas
 * Lista todas as empresas cadastradas com assinatura, plano e uso atual
 */
router.get('/master/empresas', requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const pool = await getPool();
    const result = await pool.request().query(`
      SELECT
        e.IDEmpresa,
        e.NomeEmpresa,
        e.CNPJ,
        COALESCE(eat.CodigoPlano, ea.CodigoPlano, 'basico') AS CodigoPlano,
        ISNULL(p.NomeExibicao, COALESCE(eat.CodigoPlano, ea.CodigoPlano, 'basico')) AS NomePlano,
        ISNULL(p.PrecoCentavos, 0) AS PrecoCentavos,
        COALESCE(eat.Status, ea.Status, 'trial') AS Status,
        COALESCE(eat.DataInicio, ea.DataInicio) AS DataInicio,
        COALESCE(eat.DataVencimento, ea.DataVencimento) AS DataVencimento,
        CAST(ISNULL(COALESCE(eat.CortesiaVitalicia, ea.CortesiaVitalicia), 0) AS BIT) AS CortesiaVitalicia,
        ea.IDEmpresaTitular,
        et.NomeEmpresa AS NomeTitular,
        et.CNPJ AS CnpjTitular,
        (SELECT COUNT(*) FROM startapp_magicroute.dbo.EmpresasAssinaturas sub WHERE sub.IDEmpresaTitular = e.IDEmpresa) AS CnpjsVinculadosAtivos,
        ISNULL(ea.ObservacoesAdmin, '') AS ObservacoesAdmin,
        COALESCE(eat.UltimaRenovacaoEm, ea.UltimaRenovacaoEm) AS UltimaRenovacaoEm,
        DATEDIFF(DAY, CAST(GETDATE() AS DATE), CAST(COALESCE(eat.DataVencimento, ea.DataVencimento) AS DATE)) AS DiasRestantes,
        CASE
          WHEN ISNULL(COALESCE(eat.CortesiaVitalicia, ea.CortesiaVitalicia), 0) = 1 THEN 'active'
          WHEN LOWER(ISNULL(COALESCE(eat.Status, ea.Status), '')) IN ('frozen', 'canceled') THEN LOWER(COALESCE(eat.Status, ea.Status))
          WHEN COALESCE(eat.DataVencimento, ea.DataVencimento) IS NULL OR COALESCE(eat.DataVencimento, ea.DataVencimento) < GETDATE() THEN 'expired'
          ELSE LOWER(ISNULL(COALESCE(eat.Status, ea.Status), 'active'))
        END AS StatusEfetivo,
        (SELECT COUNT(*) FROM startapp_magicroute..Usuarios u
          WHERE u.IDEmpresa = e.IDEmpresa AND u.TipoPessoa IN ('M', 'A/M')
            AND UPPER(LTRIM(RTRIM(ISNULL(u.Situacao, 'Ativo')))) IN ('ATIVO', 'A', '')) AS MotoristasAtivos,
        (SELECT COUNT(*) FROM startapp_magicroute..Usuarios u
          WHERE u.IDEmpresa = e.IDEmpresa AND u.TipoPessoa IN ('A', 'A/M')
            AND UPPER(LTRIM(RTRIM(ISNULL(u.Situacao, 'Ativo')))) IN ('ATIVO', 'A', '')) AS AdminsAtivos,
        (SELECT COUNT(*) FROM startapp_magicroute..Veiculos v WHERE v.IdEmpresa = e.IDEmpresa) AS Veiculos,
        (SELECT COUNT(*) FROM startapp_magicroute..Lotes l
          WHERE l.IDEmpresa = e.IDEmpresa
            AND YEAR(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = YEAR(GETDATE())
            AND MONTH(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = MONTH(GETDATE())) AS RotasMes
      FROM startapp_magicroute..Empresas e
      LEFT JOIN startapp_magicroute..EmpresasAssinaturas ea ON ea.IDEmpresa = e.IDEmpresa
      LEFT JOIN startapp_magicroute..EmpresasAssinaturas eat ON eat.IDEmpresa = ea.IDEmpresaTitular
      LEFT JOIN startapp_magicroute..Empresas et ON et.IDEmpresa = ea.IDEmpresaTitular
      LEFT JOIN startapp_magicroute..PlanosAssinatura p ON p.CodigoPlano = COALESCE(eat.CodigoPlano, ea.CodigoPlano)
      ORDER BY e.IDEmpresa ASC
    `);

    res.json(result.recordset);
  } catch (err: any) {
    console.error('[MASTER empresas]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao listar empresas.' });
  }
});

/**
 * PATCH /api/pagamentos/master/empresas/:idEmpresa
 * Permite ao Super Admin alterar plano, status, vencimento, estender +30 dias,
 * ativar cortesia vitalícia e opcionalmente registrar pagamento manual.
 */
router.patch('/master/empresas/:idEmpresa', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.params.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(400).json({ sucesso: false, mensagem: 'IDEmpresa inválido.' });
    }

    await garantirAssinaturaEmpresa(idEmpresa);

    const {
      codigoPlano,
      status,
      dataVencimento,
      adicionarDias,
      cortesiaVitalicia,
      observacoesAdmin,
      observacaoPagamentoManual,
      desvincularExcedentes,
      registrarPagamentoManual,
      valorManualCentavos,
    } = req.body;

    const pool = await getPool();

    // Checa se a empresa é vinculada (filial) para evitar alteração inócua de plano/vencimento sem desvincular
    const linkInfoRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`
        SELECT TOP 1 IDEmpresaTitular, ISNULL(CortesiaVitalicia, 0) AS CortesiaVitalicia
        FROM startapp_magicroute.dbo.EmpresasAssinaturas
        WHERE IDEmpresa = @idEmpresa
      `);
    if (linkInfoRes.recordset[0]?.IDEmpresaTitular) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `Esta empresa está vinculada à titular #${linkInfoRes.recordset[0].IDEmpresaTitular}. Desvincule-a primeiro ou gerencie diretamente a empresa titular.`,
      });
    }

    const r = pool.request().input('idEmpresa', sql.Int, idEmpresa);
    const sets: string[] = ['AtualizadoEm = GETDATE()'];

    let excedentesParaDesvincular = 0;

    if (codigoPlano !== undefined && String(codigoPlano).trim() !== '') {
      const cod = String(codigoPlano).trim().toLowerCase();
      const planCheck = await pool.request()
        .input('cod', sql.VarChar(30), cod)
        .query(`SELECT TOP 1 CodigoPlano, NomeExibicao, PrecoCentavos, ISNULL(MaxCnpjsAdicionais, 0) AS MaxCnpjsAdicionais FROM startapp_magicroute..PlanosAssinatura WHERE CodigoPlano = @cod`);
      if (planCheck.recordset.length === 0) {
        return res.status(400).json({ sucesso: false, mensagem: `Plano "${cod}" não existe.` });
      }

      const maxCnpjsNovo = Number(planCheck.recordset[0].MaxCnpjsAdicionais || 0);
      const vincCountRes = await pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .query(`SELECT COUNT(*) AS Qtd FROM startapp_magicroute.dbo.EmpresasAssinaturas WHERE IDEmpresaTitular = @idEmpresa`);
      const vinculadosAtivos = Number(vincCountRes.recordset[0]?.Qtd || 0);
      const cortesiaResultante =
        cortesiaVitalicia !== undefined
          ? Boolean(cortesiaVitalicia)
          : Boolean(linkInfoRes.recordset[0]?.CortesiaVitalicia);

      if (!cortesiaResultante && vinculadosAtivos > maxCnpjsNovo) {
        if (desvincularExcedentes !== true) {
          const excedente = vinculadosAtivos - maxCnpjsNovo;
          return res.status(400).json({
            sucesso: false,
            codigo: 'CNPJS_EXCEDENTES',
            vinculadosAtivos,
            limiteNovoPlano: maxCnpjsNovo,
            mensagem: `Esta empresa possui ${vinculadosAtivos} CNPJ(s) filial(is) vinculado(s), mas o plano ${planCheck.recordset[0].NomeExibicao} permite no máximo ${maxCnpjsNovo}. Desvincule ${excedente} filial(is) ou confirme a opção de desvincular automaticamente os excedentes.`,
          });
        }
        excedentesParaDesvincular = vinculadosAtivos - maxCnpjsNovo;
      }

      r.input('codigoPlano', sql.VarChar(30), cod);
      sets.push('CodigoPlano = @codigoPlano');
    }

    if (status !== undefined && String(status).trim() !== '') {
      const st = String(status).trim().toLowerCase();
      if (!['active', 'trial', 'expired', 'frozen', 'canceled'].includes(st)) {
        return res.status(400).json({ sucesso: false, mensagem: 'Status inválido.' });
      }
      r.input('status', sql.VarChar(20), st);
      sets.push('Status = @status');
    }

    if (cortesiaVitalicia !== undefined) {
      r.input('cortesia', sql.Bit, cortesiaVitalicia ? 1 : 0);
      sets.push('CortesiaVitalicia = @cortesia');
    }

    if (observacoesAdmin !== undefined) {
      r.input('obs', sql.NVarChar(500), String(observacoesAdmin || '').slice(0, 500));
      sets.push('ObservacoesAdmin = @obs');
    }

    if (adicionarDias !== undefined && !isNaN(Number(adicionarDias)) && Number(adicionarDias) > 0) {
      const dias = Math.min(3650, Math.floor(Number(adicionarDias)));
      r.input('dias', sql.Int, dias);
      sets.push(`DataVencimento = CASE WHEN DataVencimento > GETDATE() THEN DATEADD(DAY, @dias, DataVencimento) ELSE DATEADD(DAY, @dias, GETDATE()) END`);
      sets.push(`UltimaRenovacaoEm = GETDATE()`);
      if (status === undefined) {
        sets.push(`Status = 'active'`);
      }
    } else if (dataVencimento !== undefined && String(dataVencimento).trim() !== '') {
      const dt = new Date(String(dataVencimento));
      if (isNaN(dt.getTime())) {
        return res.status(400).json({ sucesso: false, mensagem: 'Data de vencimento inválida.' });
      }
      r.input('dataVenc', sql.DateTime, dt);
      sets.push('DataVencimento = @dataVenc');
    }

    await r.query(`
      UPDATE startapp_magicroute..EmpresasAssinaturas
      SET ${sets.join(', ')}
      WHERE IDEmpresa = @idEmpresa
    `);

    if (excedentesParaDesvincular > 0) {
      const filiaisExcedentesRes = await pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('qtd', sql.Int, excedentesParaDesvincular)
        .query(`
          SELECT TOP (@qtd) IDEmpresa
          FROM startapp_magicroute.dbo.EmpresasAssinaturas
          WHERE IDEmpresaTitular = @idEmpresa
          ORDER BY AtualizadoEm DESC, IDEmpresa DESC
        `);

      for (const f of filiaisExcedentesRes.recordset) {
        const idFilial = Number(f.IDEmpresa);
        await pool.request()
          .input('idFilial', sql.Int, idFilial)
          .query(`
            UPDATE startapp_magicroute.dbo.EmpresasAssinaturas
            SET IDEmpresaTitular = NULL,
                ObservacoesAdmin = N'Vínculo removido automaticamente por downgrade de plano da titular',
                AtualizadoEm = GETDATE()
            WHERE IDEmpresa = @idFilial;

            UPDATE startapp_magicroute.dbo.SolicitacoesVinculoCnpj
            SET Status = 'REVOGADO',
                AnalisadoEm = GETDATE()
            WHERE IDEmpresaVinculada = @idFilial AND Status = 'APROVADO';
          `);
      }
    }

    if (registrarPagamentoManual) {
      const subAtual = await pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .query(`
          SELECT TOP 1 ea.CodigoPlano, ISNULL(p.PrecoCentavos, 0) AS PrecoCentavos
          FROM startapp_magicroute..EmpresasAssinaturas ea
          LEFT JOIN startapp_magicroute..PlanosAssinatura p ON p.CodigoPlano = ea.CodigoPlano
          WHERE ea.IDEmpresa = @idEmpresa
        `);
      const codPlanoFinal = String(subAtual.recordset[0]?.CodigoPlano || codigoPlano || 'basico');
      const valorFinal =
        valorManualCentavos !== undefined && !isNaN(Number(valorManualCentavos))
          ? Math.max(0, Math.round(Number(valorManualCentavos)))
          : Number(subAtual.recordset[0]?.PrecoCentavos || 0);
      const orderNsu = `MAN-${idEmpresa}-${codPlanoFinal}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
      const obsPagManual = String(
        observacaoPagamentoManual || observacoesAdmin || 'Liberação manual via Painel Master'
      ).slice(0, 500);

      await pool.request()
        .input('orderNsu', sql.VarChar(80), orderNsu)
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('codigoPlano', sql.VarChar(30), codPlanoFinal)
        .input('valor', sql.Int, valorFinal)
        .input('obs', sql.NVarChar(500), obsPagManual)
        .input('criadoCod', sql.Int, Number(req.auth?.codigo || 0))
        .input('criadoNome', sql.NVarChar(120), String(req.auth?.nomeUsuario || 'Super Admin'))
        .query(`
          INSERT INTO startapp_magicroute..PagamentosAssinatura
            (OrderNSU, IDEmpresa, CodigoPlano, ValorCentavos, ValorPagoCentavos, MetodoPagamento, Parcelas, Status, Observacoes, CriadoPorCodigo, CriadoPorNome, PagoEm)
          VALUES
            (@orderNsu, @idEmpresa, @codigoPlano, @valor, @valor, 'manual_admin', 1, 'MANUAL', @obs, @criadoCod, @criadoNome, GETDATE())
        `);
    }

    try {
      await registrarLogInterno({
        idEmpresa,
        idLote: null,
        usuario: req.auth?.nomeUsuario || 'Super Admin',
        tipoAcao: 'ASSINATURA_MASTER',
        descricao: `Assinatura atualizada pelo Painel Master (${codigoPlano ? `plano=${codigoPlano} ` : ''}${status ? `status=${status} ` : ''}${adicionarDias ? `+${adicionarDias}d` : ''}).`,
      });
    } catch {}

    // Limpa todo o cache para que todas as filiais vinculadas reflitam imediatamente
    invalidarCacheAssinatura();
    const resumoAtualizado = await obterResumoAssinaturaEmpresa(idEmpresa);
    res.json({ sucesso: true, assinatura: resumoAtualizado });
  } catch (err: any) {
    console.error('[MASTER atualizar empresa]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao atualizar assinatura da empresa.' });
  }
});

/**
 * GET /api/pagamentos/master/planos
 */
router.get('/master/planos', requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const planos = await listarPlanos(false);
    res.json(planos);
  } catch (err: any) {
    console.error('[MASTER planos]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao listar planos.' });
  }
});

/**
 * PUT /api/pagamentos/master/planos/:codigoPlano
 * Edita preço, limites (-1 = ilimitado) e recursos de um plano
 */
router.put('/master/planos/:codigoPlano', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const codigoPlano = String(req.params.codigoPlano || '').trim().toLowerCase();
    if (!codigoPlano) {
      return res.status(400).json({ sucesso: false, mensagem: 'Código do plano inválido.' });
    }

    const {
      NomeExibicao,
      Descricao,
      Ordem,
      PrecoCentavos,
      MaxMotoristas,
      MaxAdmins,
      MaxVeiculos,
      MaxRotasMes,
      PermiteRoteirizacao,
      PermiteGpsAoVivo,
      PermiteImportacaoExcel,
      PermiteAcessoApp,
      PermiteIntegracaoApi,
      MaxCnpjsAdicionais,
      Destaque,
      Ativo,
    } = req.body;

    const parseLimit = (v: any, fallback: number) => {
      if (v === null || v === '' || v === undefined) return fallback;
      const n = Number(v);
      return isNaN(n) ? fallback : Math.trunc(n);
    };

    const pool = await getPool();
    await pool.request()
      .input('codigoPlano', sql.VarChar(30), codigoPlano)
      .input('nome', sql.NVarChar(80), String(NomeExibicao || codigoPlano).trim().slice(0, 80))
      .input('desc', sql.NVarChar(300), String(Descricao || '').trim().slice(0, 300))
      .input('ordem', sql.Int, Math.max(0, Number(Ordem ?? 1) || 1))
      .input('preco', sql.Int, Math.max(0, Math.round(Number(PrecoCentavos ?? 0) || 0)))
      .input('maxMot', sql.Int, parseLimit(MaxMotoristas, 2))
      .input('maxAdm', sql.Int, parseLimit(MaxAdmins, 1))
      .input('maxVei', sql.Int, parseLimit(MaxVeiculos, 2))
      .input('maxRot', sql.Int, parseLimit(MaxRotasMes, 30))
      .input('permRot', sql.Bit, PermiteRoteirizacao ? 1 : 0)
      .input('permGps', sql.Bit, PermiteGpsAoVivo ? 1 : 0)
      .input('permExc', sql.Bit, PermiteImportacaoExcel ? 1 : 0)
      .input('permApp', sql.Bit, PermiteAcessoApp ? 1 : 0)
      .input('permApi', sql.Bit, PermiteIntegracaoApi ? 1 : 0)
      .input('maxCnpjs', sql.Int, Math.max(0, parseLimit(MaxCnpjsAdicionais, 0)))
      .input('destaque', sql.Bit, Destaque ? 1 : 0)
      .input('ativo', sql.Bit, Ativo === false ? 0 : 1)
      .query(`
        UPDATE startapp_magicroute..PlanosAssinatura
        SET NomeExibicao = @nome,
            Descricao = @desc,
            Ordem = @ordem,
            PrecoCentavos = @preco,
            MaxMotoristas = @maxMot,
            MaxAdmins = @maxAdm,
            MaxVeiculos = @maxVei,
            MaxRotasMes = @maxRot,
            PermiteRoteirizacao = @permRot,
            PermiteGpsAoVivo = @permGps,
            PermiteImportacaoExcel = @permExc,
            PermiteAcessoApp = @permApp,
            PermiteIntegracaoApi = @permApi,
            MaxCnpjsAdicionais = @maxCnpjs,
            Destaque = @destaque,
            Ativo = @ativo,
            AtualizadoEm = GETDATE()
        WHERE CodigoPlano = @codigoPlano
      `);

    invalidarCacheAssinatura();
    const planos = await listarPlanos(false);
    res.json({ sucesso: true, planos });
  } catch (err: any) {
    console.error('[MASTER editar plano]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao atualizar plano.' });
  }
});

/**
 * GET /api/pagamentos/master/pagamentos
 * Histórico global de pagamentos (InfinitePay + manuais)
 */
router.get('/master/pagamentos', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const statusFiltro = String(req.query.status || '').trim().toUpperCase();
    const pool = await getPool();
    const r = pool.request();
    let where = '';
    if (statusFiltro && statusFiltro !== 'TODOS') {
      r.input('status', sql.VarChar(20), statusFiltro);
      where = 'WHERE p.Status = @status';
    }

    const result = await r.query(`
      SELECT TOP 150
        p.ID, p.OrderNSU, p.IDEmpresa, e.NomeEmpresa, e.CNPJ,
        p.CodigoPlano, pl.NomeExibicao AS NomePlano,
        p.ValorCentavos, p.ValorPagoCentavos, p.MetodoPagamento, p.Parcelas,
        p.Status, p.CheckoutUrl, p.InfiniteSlug, p.TransactionNSU, p.ReceiptUrl,
        p.Observacoes, p.CriadoPorNome, p.CriadoEm, p.PagoEm
      FROM startapp_magicroute..PagamentosAssinatura p
      LEFT JOIN startapp_magicroute..Empresas e ON e.IDEmpresa = p.IDEmpresa
      LEFT JOIN startapp_magicroute..PlanosAssinatura pl ON pl.CodigoPlano = p.CodigoPlano
      ${where}
      ORDER BY p.CriadoEm DESC
    `);

    res.json(result.recordset);
  } catch (err: any) {
    console.error('[MASTER pagamentos]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao listar pagamentos.' });
  }
});

/**
 * POST /api/pagamentos/master/pagamentos/:orderNsu/verificar
 * Permite ao Super Admin reconsultar um pedido pendente diretamente na InfinitePay
 */
router.post('/master/pagamentos/:orderNsu/verificar', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const orderNsu = String(req.params.orderNsu || '').trim();
    const resultado = await confirmarPagamentoEAtivarAssinatura({ orderNsu });
    res.json(resultado);
  } catch (err: any) {
    console.error('[MASTER verificar pagamento]', err?.message);
    res.status(500).json({ sucesso: false, pago: false, mensagem: 'Erro ao verificar pagamento.' });
  }
});

/**
 * GET /api/pagamentos/master/config
 */
router.get('/master/config', requireSuperAdmin, async (_req: Request, res: Response) => {
  try {
    const configs = await getConfiguracoesSistema();
    const ip = getInfinitePayConfig();
    res.json({
      whatsappSuporte: configs.WHATSAPP_SUPORTE || '',
      diasAvisoVencimento: Number(configs.DIAS_AVISO_VENCIMENTO || 7) || 7,
      diasTrialPadrao: Number(configs.DIAS_TRIAL_PADRAO || 15) || 15,
      infinitePay: {
        configurado: ip.configurado,
        temHandle: Boolean(ip.handle),
        handleMascara: ip.handle ? `${ip.handle.slice(0, 3)}***` : '',
        temApiKey: Boolean(ip.apiKey),
        baseUrl: ip.baseUrl,
        webhookUrlExemplo: `${ip.apiPublicUrl}/api/pagamentos/webhook/infinitepay`,
      },
    });
  } catch (err: any) {
    console.error('[MASTER config GET]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao ler configurações.' });
  }
});

/**
 * PATCH /api/pagamentos/master/config
 */
router.patch('/master/config', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const { whatsappSuporte, diasAvisoVencimento, diasTrialPadrao } = req.body;

    if (whatsappSuporte !== undefined) {
      const cleanPhone = String(whatsappSuporte).replace(/\D/g, '').slice(0, 20);
      await setConfiguracaoSistema('WHATSAPP_SUPORTE', cleanPhone);
    }
    if (diasAvisoVencimento !== undefined) {
      const dias = Math.max(1, Math.min(60, Number(diasAvisoVencimento) || 7));
      await setConfiguracaoSistema('DIAS_AVISO_VENCIMENTO', String(dias));
    }
    if (diasTrialPadrao !== undefined) {
      const dias = Math.max(1, Math.min(90, Number(diasTrialPadrao) || 15));
      await setConfiguracaoSistema('DIAS_TRIAL_PADRAO', String(dias));
    }

    res.json({ sucesso: true, mensagem: 'Configurações do sistema salvas.' });
  } catch (err: any) {
    console.error('[MASTER config PATCH]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao salvar configurações.' });
  }
});

// ==========================================
// 4. PAINEL MASTER — ANÁLISE E APROVAÇÃO DE CNPJs DO MESMO GRUPO
// ==========================================

/**
 * GET /api/pagamentos/master/vinculos
 * Lista solicitações de vínculo de CNPJ (com metadados dos documentos) e vínculos ativos
 */
router.get('/master/vinculos', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const statusFiltro = String(req.query.status || '').trim().toUpperCase();
    const pool = await getPool();
    const r = pool.request();
    let where = '';
    if (statusFiltro && statusFiltro !== 'TODOS') {
      r.input('status', sql.VarChar(20), statusFiltro);
      where = 'WHERE s.Status = @status';
    }

    const [solRes, ativosRes, pendCountRes] = await Promise.all([
      r.query(`
        SELECT TOP 150
          s.ID, s.IDEmpresaTitular, et.NomeEmpresa AS NomeTitular, et.CNPJ AS CnpjTitular,
          ISNULL(ea.CodigoPlano, 'basico') AS PlanoTitular,
          ISNULL(p.NomeExibicao, ea.CodigoPlano) AS NomePlanoTitular,
          ISNULL(p.MaxCnpjsAdicionais, 0) AS LimiteCnpjsTitular,
          (SELECT COUNT(*) FROM startapp_magicroute.dbo.EmpresasAssinaturas x WHERE x.IDEmpresaTitular = s.IDEmpresaTitular) AS VinculadosAtivosTitular,
          s.IDEmpresaVinculada,
          ev.IDEmpresa AS EmpresaEncontradaId,
          ev.NomeEmpresa AS EmpresaEncontradaNome,
          s.CnpjSolicitado, s.RazaoSocialSolicitada, s.ObservacaoCliente,
          s.DocumentosJson, s.Status, s.MotivoDecisao,
          s.SolicitadoPorNome, s.AnalisadoPorNome, s.CriadoEm, s.AnalisadoEm
        FROM startapp_magicroute.dbo.SolicitacoesVinculoCnpj s
        LEFT JOIN startapp_magicroute.dbo.Empresas et ON et.IDEmpresa = s.IDEmpresaTitular
        LEFT JOIN startapp_magicroute.dbo.EmpresasAssinaturas ea ON ea.IDEmpresa = s.IDEmpresaTitular
        LEFT JOIN startapp_magicroute.dbo.PlanosAssinatura p ON p.CodigoPlano = ea.CodigoPlano
        OUTER APPLY (
          SELECT TOP 1 evInner.IDEmpresa, evInner.NomeEmpresa
          FROM startapp_magicroute.dbo.Empresas evInner
          WHERE evInner.IDEmpresa = s.IDEmpresaVinculada
             OR REPLACE(REPLACE(REPLACE(REPLACE(evInner.CNPJ, '.', ''), '/', ''), '-', ''), ' ', '')
                = REPLACE(REPLACE(REPLACE(REPLACE(s.CnpjSolicitado, '.', ''), '/', ''), '-', ''), ' ', '')
          ORDER BY CASE WHEN evInner.IDEmpresa = s.IDEmpresaVinculada THEN 0 ELSE 1 END, evInner.IDEmpresa ASC
        ) ev
        ${where}
        ORDER BY CASE WHEN s.Status = 'PENDENTE' THEN 0 ELSE 1 END, s.CriadoEm DESC
      `),
      pool.request().query(`
        SELECT
          ea.IDEmpresa,
          ef.NomeEmpresa,
          ef.CNPJ,
          ea.IDEmpresaTitular,
          et.NomeEmpresa AS NomeTitular,
          et.CNPJ AS CnpjTitular,
          ISNULL(p.NomeExibicao, eat.CodigoPlano) AS NomePlanoTitular,
          ea.AtualizadoEm AS VinculadoEm
        FROM startapp_magicroute.dbo.EmpresasAssinaturas ea
        INNER JOIN startapp_magicroute.dbo.Empresas ef ON ef.IDEmpresa = ea.IDEmpresa
        INNER JOIN startapp_magicroute.dbo.Empresas et ON et.IDEmpresa = ea.IDEmpresaTitular
        LEFT JOIN startapp_magicroute.dbo.EmpresasAssinaturas eat ON eat.IDEmpresa = ea.IDEmpresaTitular
        LEFT JOIN startapp_magicroute.dbo.PlanosAssinatura p ON p.CodigoPlano = eat.CodigoPlano
        WHERE ea.IDEmpresaTitular IS NOT NULL
        ORDER BY et.NomeEmpresa ASC, ef.NomeEmpresa ASC
      `),
      pool.request().query(`
        SELECT COUNT(*) AS TotalPendentes
        FROM startapp_magicroute.dbo.SolicitacoesVinculoCnpj
        WHERE Status = 'PENDENTE'
      `),
    ]);

    const solicitacoes = solRes.recordset.map((s: any) => ({
      ID: s.ID,
      IDEmpresaTitular: s.IDEmpresaTitular,
      NomeTitular: s.NomeTitular || `Empresa #${s.IDEmpresaTitular}`,
      CnpjTitular: s.CnpjTitular || '',
      PlanoTitular: s.PlanoTitular,
      NomePlanoTitular: s.NomePlanoTitular || s.PlanoTitular,
      LimiteCnpjsTitular: Number(s.LimiteCnpjsTitular || 0),
      VinculadosAtivosTitular: Number(s.VinculadosAtivosTitular || 0),
      IDEmpresaVinculada: s.IDEmpresaVinculada || s.EmpresaEncontradaId || null,
      EmpresaEncontradaNome: s.EmpresaEncontradaNome || null,
      CnpjSolicitado: s.CnpjSolicitado,
      RazaoSocialSolicitada: s.RazaoSocialSolicitada,
      ObservacaoCliente: s.ObservacaoCliente || '',
      Documentos: extrairMetadadosDocs(s.DocumentosJson),
      Status: s.Status,
      MotivoDecisao: s.MotivoDecisao || '',
      SolicitadoPorNome: s.SolicitadoPorNome || '',
      AnalisadoPorNome: s.AnalisadoPorNome || '',
      CriadoEm: s.CriadoEm,
      AnalisadoEm: s.AnalisadoEm,
    }));

    res.json({
      solicitacoes,
      vinculosAtivos: ativosRes.recordset,
      totalPendentes: Number(pendCountRes.recordset[0]?.TotalPendentes || 0),
    });
  } catch (err: any) {
    console.error('[MASTER vinculos GET]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao listar solicitações de vínculo de CNPJ.' });
  }
});

/**
 * GET /api/pagamentos/master/vinculos/:id/documento/:docIndex
 * Retorna o documento comprobatório (base64 + mimeType) para análise do Super Admin
 */
router.get('/master/vinculos/:id/documento/:docIndex', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const docIndex = Number(req.params.docIndex);
    if (!id || isNaN(id) || isNaN(docIndex) || docIndex < 0) {
      return res.status(400).json({ mensagem: 'Parâmetros inválidos.' });
    }

    const pool = await getPool();
    const result = await pool.request()
      .input('id', sql.Int, id)
      .query(`SELECT TOP 1 DocumentosJson FROM startapp_magicroute.dbo.SolicitacoesVinculoCnpj WHERE ID = @id`);

    if (result.recordset.length === 0) {
      return res.status(404).json({ mensagem: 'Solicitação não encontrada.' });
    }

    const docs = JSON.parse(String(result.recordset[0].DocumentosJson || '[]'));
    if (!Array.isArray(docs) || !docs[docIndex]) {
      return res.status(404).json({ mensagem: 'Documento não encontrado.' });
    }

    res.json(docs[docIndex]);
  } catch (err: any) {
    console.error('[MASTER vinculos documento]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao abrir documento.' });
  }
});

/**
 * POST /api/pagamentos/master/vinculos/:id/decidir
 * Aprova ou Rejeita a solicitação de vínculo de CNPJ do mesmo grupo econômico
 */
router.post('/master/vinculos/:id/decidir', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const id = Number(req.params.id);
    const acao = String(req.body.acao || '').trim().toUpperCase();
    const motivoDecisao = String(req.body.motivoDecisao || '').trim().slice(0, 500);
    const idEmpresaVinculadaManual = req.body.idEmpresaVinculada ? Number(req.body.idEmpresaVinculada) : null;

    if (!id || isNaN(id) || !['APROVAR', 'REJEITAR'].includes(acao)) {
      return res.status(400).json({ sucesso: false, mensagem: 'Informe uma ação válida (APROVAR ou REJEITAR).' });
    }

    const pool = await getPool();
    const solRes = await pool.request()
      .input('id', sql.Int, id)
      .query(`SELECT TOP 1 * FROM startapp_magicroute.dbo.SolicitacoesVinculoCnpj WHERE ID = @id`);

    if (solRes.recordset.length === 0) {
      return res.status(404).json({ sucesso: false, mensagem: 'Solicitação não encontrada.' });
    }

    const sol = solRes.recordset[0];
    if (String(sol.Status || '').toUpperCase() !== 'PENDENTE') {
      return res.status(400).json({
        sucesso: false,
        mensagem: `Esta solicitação já foi processada anteriormente (status atual: ${sol.Status}).`,
      });
    }

    const idTitular = Number(sol.IDEmpresaTitular);

    if (acao === 'REJEITAR') {
      const rejRes = await pool.request()
        .input('id', sql.Int, id)
        .input('motivo', sql.NVarChar(500), motivoDecisao || 'Documentação não comprova pertencimento ao mesmo grupo econômico.')
        .input('analisadoPor', sql.NVarChar(120), String(req.auth?.nomeUsuario || 'Super Admin'))
        .query(`
          UPDATE startapp_magicroute.dbo.SolicitacoesVinculoCnpj
          SET Status = 'REJEITADO',
              MotivoDecisao = @motivo,
              AnalisadoPorNome = @analisadoPor,
              AnalisadoEm = GETDATE()
          WHERE ID = @id AND Status = 'PENDENTE'
        `);
      if ((rejRes.rowsAffected?.[0] || 0) !== 1) {
        return res.status(409).json({ sucesso: false, mensagem: 'Esta solicitação já foi decidida concorrentemente.' });
      }
      return res.json({ sucesso: true, mensagem: 'Solicitação rejeitada.' });
    }

    // APROVAR: localizar a empresa vinculada na tabela Empresas (pelo ID manual, ID salvo ou CNPJ)
    let idVinculada = idEmpresaVinculadaManual || (sol.IDEmpresaVinculada ? Number(sol.IDEmpresaVinculada) : null);
    if (!idVinculada) {
      const cnpjDigits = limparCnpj(String(sol.CnpjSolicitado || ''));
      const empFind = await pool.request()
        .input('cnpjDigits', sql.VarChar(20), cnpjDigits)
        .query(`
          SELECT TOP 1 IDEmpresa FROM startapp_magicroute.dbo.Empresas
          WHERE REPLACE(REPLACE(REPLACE(REPLACE(CNPJ, '.', ''), '/', ''), '-', ''), ' ', '') = @cnpjDigits
        `);
      if (empFind.recordset.length > 0) {
        idVinculada = Number(empFind.recordset[0].IDEmpresa);
      }
    }

    if (!idVinculada || isNaN(idVinculada)) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `O CNPJ ${sol.CnpjSolicitado} ainda não está cadastrado na tabela Empresas. Cadastre a empresa no MagicRoute primeiro ou informe o IDEmpresa para concluir a aprovação.`,
      });
    }

    if (idVinculada === idTitular) {
      return res.status(400).json({ sucesso: false, mensagem: 'A empresa vinculada não pode ser igual à empresa titular.' });
    }

    // Valida existência real de idVinculada na tabela Empresas
    const existeEmpRes = await pool.request()
      .input('idVinculada', sql.Int, idVinculada)
      .query(`SELECT TOP 1 IDEmpresa FROM startapp_magicroute.dbo.Empresas WHERE IDEmpresa = @idVinculada`);
    if (existeEmpRes.recordset.length === 0) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `A empresa #${idVinculada} não existe na tabela Empresas.`,
      });
    }

    // Valida que a empresa titular não é ela mesma uma filial
    const titularCheckRes = await pool.request()
      .input('idTitular', sql.Int, idTitular)
      .query(`SELECT TOP 1 IDEmpresaTitular FROM startapp_magicroute.dbo.EmpresasAssinaturas WHERE IDEmpresa = @idTitular`);
    if (titularCheckRes.recordset[0]?.IDEmpresaTitular) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `A empresa #${idTitular} já é filial de outra empresa (#${titularCheckRes.recordset[0].IDEmpresaTitular}) e não pode atuar como titular.`,
      });
    }

    // Valida que idVinculada não está vinculada a outro titular nem é titular de outras filiais (evita cadeia A -> B -> C)
    const vincCheckRes = await pool.request()
      .input('idVinculada', sql.Int, idVinculada)
      .query(`
        SELECT
          (SELECT TOP 1 IDEmpresaTitular FROM startapp_magicroute.dbo.EmpresasAssinaturas WHERE IDEmpresa = @idVinculada) AS TitularAtual,
          (SELECT COUNT(*) FROM startapp_magicroute.dbo.EmpresasAssinaturas WHERE IDEmpresaTitular = @idVinculada) AS FiliaisProprias
      `);
    const titularAtualVinc = vincCheckRes.recordset[0]?.TitularAtual ? Number(vincCheckRes.recordset[0].TitularAtual) : null;
    const filiaisPropriasVinc = Number(vincCheckRes.recordset[0]?.FiliaisProprias || 0);
    if (titularAtualVinc) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `A empresa #${idVinculada} já está vinculada à titular #${titularAtualVinc}.`,
      });
    }
    if (filiaisPropriasVinc > 0) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `A empresa #${idVinculada} já é titular de ${filiaisPropriasVinc} filial(is) e não pode ser vinculada como filial de outro grupo.`,
      });
    }

    // Valida cota de CNPJs adicionais da titular (exceto cortesia vitalícia)
    const resumoTitular = await obterResumoAssinaturaEmpresa(idTitular);
    const maxCnpjsTitular = Number(resumoTitular.plano.MaxCnpjsAdicionais || 0);
    if (!resumoTitular.cortesiaVitalicia && resumoTitular.cnpjsVinculadosAtivos >= maxCnpjsTitular) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `Limite de CNPJs adicionais da titular #${idTitular} atingido (${resumoTitular.cnpjsVinculadosAtivos}/${maxCnpjsTitular} no plano ${resumoTitular.plano.NomeExibicao}).`,
      });
    }

    await garantirAssinaturaEmpresa(idVinculada);

    // Transação atômica para evitar aprovação duplicada/concorrente e inconsistência
    const transaction = pool.transaction();
    await transaction.begin();
    try {
      const upSol = await transaction.request()
        .input('id', sql.Int, id)
        .input('idVinculada', sql.Int, idVinculada)
        .input('motivo', sql.NVarChar(500), motivoDecisao || 'Documentos e quadro societário aprovados.')
        .input('analisadoPor', sql.NVarChar(120), String(req.auth?.nomeUsuario || 'Super Admin'))
        .query(`
          UPDATE startapp_magicroute.dbo.SolicitacoesVinculoCnpj
          SET Status = 'APROVADO',
              IDEmpresaVinculada = @idVinculada,
              MotivoDecisao = @motivo,
              AnalisadoPorNome = @analisadoPor,
              AnalisadoEm = GETDATE()
          WHERE ID = @id AND Status = 'PENDENTE'
        `);

      if ((upSol.rowsAffected?.[0] || 0) !== 1) {
        await transaction.rollback();
        return res.status(409).json({
          sucesso: false,
          mensagem: 'Esta solicitação já foi decidida por outra operação.',
        });
      }

      await transaction.request()
        .input('idVinculada', sql.Int, idVinculada)
        .input('idTitular', sql.Int, idTitular)
        .input('obs', sql.NVarChar(500), `Vinculada ao grupo econômico da empresa #${idTitular} (Solicitação #${id})`)
        .query(`
          UPDATE startapp_magicroute.dbo.EmpresasAssinaturas
          SET IDEmpresaTitular = @idTitular,
              ObservacoesAdmin = @obs,
              AtualizadoEm = GETDATE()
          WHERE IDEmpresa = @idVinculada
        `);

      await transaction.commit();
    } catch (txErr) {
      await transaction.rollback();
      throw txErr;
    }

    invalidarCacheAssinatura();

    try {
      await registrarLogInterno({
        idEmpresa: idTitular,
        idLote: null,
        usuario: req.auth?.nomeUsuario || 'Super Admin',
        tipoAcao: 'APROVACAO_GRUPO_CNPJ',
        descricao: `Vínculo aprovado: empresa #${idVinculada} (${sol.CnpjSolicitado}) agora consome o plano da titular #${idTitular}.`,
      });
    } catch {}

    res.json({
      sucesso: true,
      mensagem: `Aprovado! A empresa #${idVinculada} (${sol.CnpjSolicitado}) agora consome o plano do titular sem cobrança individual.`,
    });
  } catch (err: any) {
    console.error('[MASTER vinculos decidir]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao processar decisão do vínculo.' });
  }
});

/**
 * POST /api/pagamentos/master/vinculos/desvincular/:idEmpresa
 * Remove o vínculo de grupo econômico de uma empresa filial
 */
router.post('/master/vinculos/desvincular/:idEmpresa', requireSuperAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.params.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(400).json({ sucesso: false, mensagem: 'IDEmpresa inválido.' });
    }

    const pool = await getPool();
    await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`
        UPDATE startapp_magicroute.dbo.EmpresasAssinaturas
        SET IDEmpresaTitular = NULL,
            ObservacoesAdmin = N'Vínculo de grupo econômico removido pelo Painel Master',
            AtualizadoEm = GETDATE()
        WHERE IDEmpresa = @idEmpresa;

        UPDATE startapp_magicroute.dbo.SolicitacoesVinculoCnpj
        SET Status = 'REVOGADO',
            AnalisadoEm = GETDATE()
        WHERE IDEmpresaVinculada = @idEmpresa AND Status = 'APROVADO';
      `);

    invalidarCacheAssinatura();
    res.json({ sucesso: true, mensagem: `Vínculo removido da empresa #${idEmpresa}.` });
  } catch (err: any) {
    console.error('[MASTER desvincular]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao desvincular empresa.' });
  }
});

export default router;
