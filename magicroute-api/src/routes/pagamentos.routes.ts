import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { requireAdmin, requireSuperAdmin } from '../middleware/auth';
import { invalidarCacheAssinatura } from '../middleware/subscription';
import {
  garantirAssinaturaEmpresa,
  getConfiguracoesSistema,
  listarPlanos,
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
    const codigoPlano = String(req.body.codigoPlano || req.body.CodigoPlano || '').trim().toLowerCase();

    if (!codigoPlano) {
      return res.status(400).json({ sucesso: false, mensagem: 'Informe o plano desejado.' });
    }

    const checkout = await criarCheckoutMensalInfinitePay({
      idEmpresa,
      codigoPlano,
      usuarioCodigo: Number(req.auth?.codigo || 0),
      usuarioNome: String(req.auth?.nomeUsuario || 'Administrador'),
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
        ISNULL(ea.CodigoPlano, 'basico') AS CodigoPlano,
        ISNULL(p.NomeExibicao, ea.CodigoPlano) AS NomePlano,
        ISNULL(p.PrecoCentavos, 0) AS PrecoCentavos,
        ISNULL(ea.Status, 'trial') AS Status,
        ea.DataInicio,
        ea.DataVencimento,
        CAST(ISNULL(ea.CortesiaVitalicia, 0) AS BIT) AS CortesiaVitalicia,
        ISNULL(ea.ObservacoesAdmin, '') AS ObservacoesAdmin,
        ea.UltimaRenovacaoEm,
        DATEDIFF(DAY, CAST(GETDATE() AS DATE), CAST(ea.DataVencimento AS DATE)) AS DiasRestantes,
        CASE
          WHEN ISNULL(ea.CortesiaVitalicia, 0) = 1 THEN 'active'
          WHEN LOWER(ISNULL(ea.Status, '')) IN ('frozen', 'canceled') THEN LOWER(ea.Status)
          WHEN ea.DataVencimento IS NULL OR ea.DataVencimento < GETDATE() THEN 'expired'
          ELSE LOWER(ISNULL(ea.Status, 'active'))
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
      LEFT JOIN startapp_magicroute..PlanosAssinatura p ON p.CodigoPlano = ea.CodigoPlano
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
      registrarPagamentoManual,
      valorManualCentavos,
    } = req.body;

    const pool = await getPool();
    const r = pool.request().input('idEmpresa', sql.Int, idEmpresa);
    const sets: string[] = ['AtualizadoEm = GETDATE()'];

    if (codigoPlano !== undefined && String(codigoPlano).trim() !== '') {
      const cod = String(codigoPlano).trim().toLowerCase();
      const planCheck = await pool.request()
        .input('cod', sql.VarChar(30), cod)
        .query(`SELECT TOP 1 CodigoPlano, PrecoCentavos FROM startapp_magicroute..PlanosAssinatura WHERE CodigoPlano = @cod`);
      if (planCheck.recordset.length === 0) {
        return res.status(400).json({ sucesso: false, mensagem: `Plano "${cod}" não existe.` });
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

      await pool.request()
        .input('orderNsu', sql.VarChar(80), orderNsu)
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('codigoPlano', sql.VarChar(30), codPlanoFinal)
        .input('valor', sql.Int, valorFinal)
        .input('obs', sql.NVarChar(500), String(observacoesAdmin || 'Liberação manual via Painel Master').slice(0, 500))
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

    invalidarCacheAssinatura(idEmpresa);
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

export default router;
