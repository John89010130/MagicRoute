import crypto from 'crypto';
import { getPool, sql } from '../config/database';
import { garantirAssinaturaEmpresa, obterPlanoPorCodigo } from './subscription.service';
import { invalidarCacheAssinatura } from '../middleware/subscription';
import { registrarLogInterno } from '../routes/logs.routes';

const DEFAULT_API_BASE = 'https://api.checkout.infinitepay.io';
const LEGACY_PUBLIC_API_BASE = 'https://api.infinitepay.io/invoices/public/checkout';

export function getInfinitePayConfig() {
  const handle = String(process.env.INFINITEPAY_HANDLE || '').trim().replace(/^\$/, '');
  const apiKey = String(process.env.INFINITEPAY_API_KEY || '').trim();
  const baseUrl = String(
    process.env.INFINITEPAY_API_BASE_URL || (apiKey ? DEFAULT_API_BASE : LEGACY_PUBLIC_API_BASE)
  )
    .trim()
    .replace(/\/$/, '');
  const appPublicUrl = String(process.env.APP_PUBLIC_URL || 'https://magicroute.startapp.net.br')
    .trim()
    .replace(/\/$/, '');
  const apiPublicUrl = String(process.env.API_PUBLIC_URL || 'https://api.startapp.net.br')
    .trim()
    .replace(/\/$/, '');

  return {
    handle,
    apiKey,
    baseUrl,
    appPublicUrl,
    apiPublicUrl,
    configurado: Boolean(handle),
  };
}

export function getWebhookSecret(): string {
  const envSecret = String(process.env.INFINITEPAY_WEBHOOK_SECRET || '').trim();
  if (envSecret.length >= 12) return envSecret;
  const seed = `${process.env.JWT_SECRET || process.env.DB_PASSWORD || 'mr-dev'}:infinitepay-webhook-v1`;
  return crypto.createHash('sha256').update(seed).digest('hex').slice(0, 32);
}

export function verifyWebhookToken(received: string): boolean {
  const expected = getWebhookSecret();
  const a = Buffer.from(String(received || ''), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function gerarOrderNsu(idEmpresa: number, codigoPlano: string): string {
  const rand = crypto.randomBytes(4).toString('hex');
  return `MR-${idEmpresa}-${codigoPlano}-${Date.now()}-${rand}`;
}

export interface CriarCheckoutParams {
  idEmpresa: number;
  codigoPlano: string;
  usuarioCodigo: number;
  usuarioNome: string;
  valorCentavosOverride?: number;
  descricaoSufixo?: string;
}

/**
 * Cria um link de pagamento mensal (30 dias) na InfinitePay (PIX + Cartão)
 * usando EXCLUSIVAMENTE o preço gravado na tabela PlanosAssinatura no banco.
 */
export async function criarCheckoutMensalInfinitePay(params: CriarCheckoutParams) {
  const cfg = getInfinitePayConfig();
  if (!cfg.configurado) {
    throw new Error(
      'InfinitePay ainda não está configurada no servidor. Configure INFINITEPAY_HANDLE e INFINITEPAY_API_KEY no .env da API.'
    );
  }

  const plano = await obterPlanoPorCodigo(params.codigoPlano);
  if (!plano || !plano.Ativo) {
    throw new Error('Plano selecionado não encontrado ou inativo.');
  }
  const valorCobradoCentavos =
    params.valorCentavosOverride && params.valorCentavosOverride >= 100
      ? Math.round(params.valorCentavosOverride)
      : plano.PrecoCentavos;

  if (!valorCobradoCentavos || valorCobradoCentavos < 100) {
    throw new Error('O plano selecionado possui valor inválido para cobrança (mínimo R$ 1,00).');
  }

  await garantirAssinaturaEmpresa(params.idEmpresa);

  const pool = await getPool();
  const empRes = await pool.request()
    .input('idEmpresa', sql.Int, params.idEmpresa)
    .query(`SELECT TOP 1 NomeEmpresa, CNPJ FROM startapp_magicroute..Empresas WHERE IDEmpresa = @idEmpresa`);
  const nomeEmpresa = String(empRes.recordset[0]?.NomeEmpresa || `Empresa #${params.idEmpresa}`).trim();

  const orderNsu = gerarOrderNsu(params.idEmpresa, plano.CodigoPlano);

  // Registra o pedido PENDENTE antes de chamar o gateway
  await pool.request()
    .input('orderNsu', sql.VarChar(80), orderNsu)
    .input('idEmpresa', sql.Int, params.idEmpresa)
    .input('codigoPlano', sql.VarChar(30), plano.CodigoPlano)
    .input('valorCentavos', sql.Int, valorCobradoCentavos)
    .input('criadoPorCodigo', sql.Int, params.usuarioCodigo)
    .input('criadoPorNome', sql.NVarChar(120), params.usuarioNome)
    .query(`
      INSERT INTO startapp_magicroute..PagamentosAssinatura
        (OrderNSU, IDEmpresa, CodigoPlano, ValorCentavos, Status, CriadoPorCodigo, CriadoPorNome)
      VALUES
        (@orderNsu, @idEmpresa, @codigoPlano, @valorCentavos, 'PENDENTE', @criadoPorCodigo, @criadoPorNome)
    `);

  // URL de retorno SEM "#" para que a InfinitePay anexe ?slug=...&transaction_nsu=... sem quebrar o HashRouter.
  // O App.tsx detecta pagamento_retorno=1 em window.location.search e roteia para #/planos/retorno.
  const redirectUrl = `${cfg.appPublicUrl}/?pagamento_retorno=1&order_nsu=${encodeURIComponent(orderNsu)}`;
  const webhookUrl = `${cfg.apiPublicUrl}/api/pagamentos/webhook/infinitepay?token=${encodeURIComponent(getWebhookSecret())}`;

  const sufixoDesc = params.descricaoSufixo ? String(params.descricaoSufixo) : '';
  const payload: Record<string, any> = {
    handle: cfg.handle,
    order_nsu: orderNsu,
    redirect_url: redirectUrl,
    webhook_url: webhookUrl,
    webhook: {
      url: webhookUrl,
      events: ['paid', 'settled', 'refunded', 'canceled', 'payment_failed'],
    },
    items: [
      {
        quantity: 1,
        price: valorCobradoCentavos,
        description: `MagicRoute Plano ${plano.NomeExibicao} (30 dias)${sufixoDesc} - ${nomeEmpresa}`.slice(0, 120),
      },
    ],
  };

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cfg.apiKey) {
    headers['X-Api-Key'] = cfg.apiKey;
  }

  let responseData: any = null;
  let checkoutUrl = '';
  let slug = '';

  try {
    const resp = await fetch(`${cfg.baseUrl}/links`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    const rawText = await resp.text();
    try {
      responseData = rawText ? JSON.parse(rawText) : {};
    } catch {
      responseData = { raw: rawText };
    }

    if (!resp.ok) {
      const errDetail =
        responseData?.message ||
        responseData?.error ||
        responseData?.errors?.[0] ||
        `HTTP ${resp.status}`;
      throw new Error(`InfinitePay recusou a criação do link: ${errDetail}`);
    }

    checkoutUrl = String(responseData?.url || responseData?.checkout_url || '').trim();
    slug = String(responseData?.slug || responseData?.invoice_slug || '').trim();

    if (!checkoutUrl) {
      throw new Error('InfinitePay não retornou a URL de pagamento.');
    }

    // Fallback: se a resposta não trouxer slug explicitamente, extrai do último segmento da checkoutUrl
    if (!slug && checkoutUrl) {
      try {
        const parsed = new URL(checkoutUrl);
        const segments = parsed.pathname.split('/').filter(Boolean);
        if (segments.length > 0) {
          slug = decodeURIComponent(segments[segments.length - 1]).trim().slice(0, 120);
        }
      } catch {
        // ignora erro de parse de URL
      }
    }
  } catch (err: any) {
    await pool.request()
      .input('orderNsu', sql.VarChar(80), orderNsu)
      .input('obs', sql.NVarChar(500), String(err?.message || 'Erro ao criar link InfinitePay').slice(0, 500))
      .query(`
        UPDATE startapp_magicroute..PagamentosAssinatura
        SET Status = 'FALHOU', Observacoes = @obs, AtualizadoEm = GETDATE()
        WHERE OrderNSU = @orderNsu
      `);
    throw err;
  }

  await pool.request()
    .input('orderNsu', sql.VarChar(80), orderNsu)
    .input('checkoutUrl', sql.NVarChar(1000), checkoutUrl)
    .input('slug', sql.VarChar(120), slug || null)
    .query(`
      UPDATE startapp_magicroute..PagamentosAssinatura
      SET CheckoutUrl = @checkoutUrl,
          InfiniteSlug = COALESCE(@slug, InfiniteSlug),
          AtualizadoEm = GETDATE()
      WHERE OrderNSU = @orderNsu
    `);

  return {
    orderNsu,
    checkoutUrl,
    slug,
    valorCentavos: valorCobradoCentavos,
    plano: {
      codigoPlano: plano.CodigoPlano,
      nomeExibicao: plano.NomeExibicao,
    },
  };
}

export interface PaymentCheckResult {
  ok: boolean;
  paid: boolean;
  amount: number;
  paidAmount: number;
  installments: number;
  captureMethod: string;
  receiptUrl?: string | null;
  raw: any;
  erro?: string;
}

/**
 * Validação obrigatória server-side junto à InfinitePay (/payment_check).
 * Nunca libera plano sem confirmação real da API InfinitePay.
 */
export async function consultarPaymentCheckInfinitePay(params: {
  orderNsu: string;
  transactionNsu?: string | null;
  slug?: string | null;
}): Promise<PaymentCheckResult> {
  const cfg = getInfinitePayConfig();
  if (!cfg.configurado) {
    return {
      ok: false,
      paid: false,
      amount: 0,
      paidAmount: 0,
      installments: 1,
      captureMethod: '',
      raw: null,
      erro: 'InfinitePay não configurada no servidor.',
    };
  }

  const body: Record<string, any> = {
    handle: cfg.handle,
    order_nsu: params.orderNsu,
  };
  if (params.transactionNsu) body.transaction_nsu = params.transactionNsu;
  if (params.slug) body.slug = params.slug;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (cfg.apiKey) {
    headers['X-Api-Key'] = cfg.apiKey;
  }

  try {
    const resp = await fetch(`${cfg.baseUrl}/payment_check`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    const rawText = await resp.text();
    let data: any = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { raw: rawText };
    }

    if (!resp.ok) {
      return {
        ok: false,
        paid: false,
        amount: 0,
        paidAmount: 0,
        installments: 1,
        captureMethod: '',
        raw: data,
        erro: data?.message || data?.error || `HTTP ${resp.status}`,
      };
    }

    const paid = data?.paid === true || String(data?.paid).toLowerCase() === 'true';
    const receiptUrl = String(data?.receipt_url || data?.receiptUrl || '').trim() || null;
    return {
      ok: true,
      paid,
      amount: Number(data?.amount || 0),
      paidAmount: Number(data?.paid_amount || data?.amount || 0),
      installments: Number(data?.installments || 1),
      captureMethod: String(data?.capture_method || '').toLowerCase(),
      receiptUrl,
      raw: data,
    };
  } catch (err: any) {
    return {
      ok: false,
      paid: false,
      amount: 0,
      paidAmount: 0,
      installments: 1,
      captureMethod: '',
      raw: null,
      erro: err?.message || 'Erro de comunicação com a InfinitePay.',
    };
  }
}

export interface ConfirmacaoResultado {
  sucesso: boolean;
  pago: boolean;
  jaProcessado?: boolean;
  mensagem: string;
  orderNsu: string;
  codigoPlano?: string;
  novaDataVencimento?: string;
  metodoPagamento?: string;
}

/**
 * Confirma o pagamento consultando /payment_check na InfinitePay e ativa/renova a assinatura
 * por +30 dias de forma transacional e idempotente (nunca soma dias duplicados).
 */
export async function confirmarPagamentoEAtivarAssinatura(params: {
  orderNsu: string;
  transactionNsu?: string | null;
  slug?: string | null;
  receiptUrl?: string | null;
  rawWebhook?: any;
  idEmpresaEsperada?: number | null;
}): Promise<ConfirmacaoResultado> {
  const orderNsu = String(params.orderNsu || '').trim();
  if (!orderNsu) {
    return { sucesso: false, pago: false, mensagem: 'order_nsu não informado.', orderNsu: '' };
  }

  const pool = await getPool();
  const pagRes = await pool.request()
    .input('orderNsu', sql.VarChar(80), orderNsu)
    .query(`
      SELECT TOP 1 *
      FROM startapp_magicroute..PagamentosAssinatura
      WHERE OrderNSU = @orderNsu
    `);

  if (pagRes.recordset.length === 0) {
    return { sucesso: false, pago: false, mensagem: 'Pedido de pagamento não encontrado.', orderNsu };
  }

  const pag = pagRes.recordset[0];
  const idEmpresa = Number(pag.IDEmpresa);

  if (params.idEmpresaEsperada && Number(params.idEmpresaEsperada) !== idEmpresa) {
    return { sucesso: false, pago: false, mensagem: 'Este pagamento não pertence à sua empresa.', orderNsu };
  }

  // Idempotência: se já foi confirmado antes, retorna os dados atuais sem somar mais 30 dias
  if (String(pag.Status).toUpperCase() === 'PAGO') {
    const subAt = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`SELECT TOP 1 CodigoPlano, DataVencimento FROM startapp_magicroute..EmpresasAssinaturas WHERE IDEmpresa = @idEmpresa`);
    return {
      sucesso: true,
      pago: true,
      jaProcessado: true,
      mensagem: 'Pagamento já confirmado e plano ativo!',
      orderNsu,
      codigoPlano: String(subAt.recordset[0]?.CodigoPlano || pag.CodigoPlano),
      novaDataVencimento: subAt.recordset[0]?.DataVencimento
        ? new Date(subAt.recordset[0].DataVencimento).toISOString()
        : undefined,
      metodoPagamento: String(pag.MetodoPagamento || ''),
    };
  }

  const txNsu = String(params.transactionNsu || pag.TransactionNSU || '').trim() || null;
  const slug = String(params.slug || pag.InfiniteSlug || '').trim() || null;

  // Atualiza identificadores recebidos antes do payment_check (facilita rechecagem futura)
  if (txNsu || slug || params.receiptUrl) {
    await pool.request()
      .input('orderNsu', sql.VarChar(80), orderNsu)
      .input('txNsu', sql.VarChar(120), txNsu)
      .input('slug', sql.VarChar(120), slug)
      .input('receiptUrl', sql.NVarChar(1000), params.receiptUrl ? String(params.receiptUrl).slice(0, 1000) : null)
      .query(`
        UPDATE startapp_magicroute..PagamentosAssinatura
        SET TransactionNSU = COALESCE(@txNsu, TransactionNSU),
            InfiniteSlug = COALESCE(@slug, InfiniteSlug),
            ReceiptUrl = COALESCE(@receiptUrl, ReceiptUrl),
            AtualizadoEm = GETDATE()
        WHERE OrderNSU = @orderNsu
      `);
  }

  // Consulta real e obrigatória na InfinitePay
  const check = await consultarPaymentCheckInfinitePay({
    orderNsu,
    transactionNsu: txNsu,
    slug,
  });

  if (!check.ok) {
    return {
      sucesso: false,
      pago: false,
      mensagem: `Ainda não foi possível confirmar na InfinitePay (${check.erro || 'aguardando processamento'}). Tente novamente em alguns segundos.`,
      orderNsu,
    };
  }

  if (!check.paid) {
    return {
      sucesso: true,
      pago: false,
      mensagem: 'Pagamento ainda pendente de confirmação pela InfinitePay.',
      orderNsu,
    };
  }

  // Validação de integridade de valor: exige valor verificado positivo e >= valor do plano contratado
  const valorEsperado = Number(pag.ValorCentavos || 0);
  const valorVerificado = check.amount > 0 ? check.amount : check.paidAmount;
  if (valorEsperado > 0 && (valorVerificado <= 0 || valorVerificado < valorEsperado)) {
    console.error(`[INFINITEPAY] Divergência de valor em ${orderNsu}: esperado=${valorEsperado}, recebido=${valorVerificado}`);
    return {
      sucesso: false,
      pago: false,
      mensagem: 'Divergência de valor detectada na confirmação do pagamento. Contate o suporte.',
      orderNsu,
    };
  }

  const receiptUrlFinal = params.receiptUrl || check.receiptUrl || null;

  await garantirAssinaturaEmpresa(idEmpresa);

  // Transação atômica e idempotente
  const transaction = pool.transaction();
  await transaction.begin();
  let novaDataVencimentoISO: string | undefined;

  try {
    const payloadStr = JSON.stringify({
      payment_check: check.raw,
      webhook: params.rawWebhook || null,
    }).slice(0, 8000);

    const upPag = await transaction.request()
      .input('orderNsu', sql.VarChar(80), orderNsu)
      .input('valorPago', sql.Int, check.paidAmount || valorEsperado)
      .input('metodo', sql.VarChar(30), check.captureMethod || 'infinitepay')
      .input('parcelas', sql.Int, check.installments || 1)
      .input('txNsu', sql.VarChar(120), txNsu)
      .input('slug', sql.VarChar(120), slug)
      .input('receiptUrl', sql.NVarChar(1000), receiptUrlFinal ? String(receiptUrlFinal).slice(0, 1000) : null)
      .input('payload', sql.NVarChar(sql.MAX), payloadStr)
      .query(`
        UPDATE startapp_magicroute..PagamentosAssinatura
        SET Status = 'PAGO',
            ValorPagoCentavos = @valorPago,
            MetodoPagamento = @metodo,
            Parcelas = @parcelas,
            TransactionNSU = COALESCE(@txNsu, TransactionNSU),
            InfiniteSlug = COALESCE(@slug, InfiniteSlug),
            ReceiptUrl = COALESCE(@receiptUrl, ReceiptUrl),
            PayloadWebhook = @payload,
            PagoEm = GETDATE(),
            AtualizadoEm = GETDATE()
        WHERE OrderNSU = @orderNsu AND Status <> 'PAGO'
      `);

    if ((upPag.rowsAffected?.[0] || 0) === 1) {
      // Se já estava no mesmo plano e ainda tinha dias restantes, soma +30 dias à DataVencimento atual;
      // caso contrário (vencido ou troca/upgrade de plano), ativa por 30 dias a partir de agora.
      const upSub = await transaction.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('codigoPlano', sql.VarChar(30), String(pag.CodigoPlano))
        .query(`
          UPDATE startapp_magicroute..EmpresasAssinaturas
          SET DataVencimento = CASE
                WHEN CodigoPlano = @codigoPlano AND DataVencimento > GETDATE() AND Status IN ('active', 'trial')
                  THEN DATEADD(DAY, 30, DataVencimento)
                ELSE DATEADD(DAY, 30, GETDATE())
              END,
              CodigoPlano = @codigoPlano,
              Status = 'active',
              UltimaRenovacaoEm = GETDATE(),
              AtualizadoEm = GETDATE()
          OUTPUT INSERTED.DataVencimento
          WHERE IDEmpresa = @idEmpresa
        `);

      if (upSub.recordset[0]?.DataVencimento) {
        novaDataVencimentoISO = new Date(upSub.recordset[0].DataVencimento).toISOString();
      }
    } else {
      const subAt = await transaction.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .query(`SELECT TOP 1 DataVencimento FROM startapp_magicroute..EmpresasAssinaturas WHERE IDEmpresa = @idEmpresa`);
      if (subAt.recordset[0]?.DataVencimento) {
        novaDataVencimentoISO = new Date(subAt.recordset[0].DataVencimento).toISOString();
      }
    }

    await transaction.commit();
    // Limpa todo o cache para que todas as filiais vinculadas à titular reflitam imediatamente
    invalidarCacheAssinatura();
  } catch (txErr) {
    await transaction.rollback();
    throw txErr;
  }

  try {
    await registrarLogInterno({
      idEmpresa,
      idLote: null,
      usuario: pag.CriadoPorNome || 'InfinitePay',
      tipoAcao: 'ASSINATURA_PAGA',
      descricao: `Pagamento InfinitePay confirmado (${check.captureMethod || 'checkout'}) - Plano ${pag.CodigoPlano} renovado por 30 dias (Pedido ${orderNsu}).`,
    });
  } catch {}

  return {
    sucesso: true,
    pago: true,
    mensagem: 'Pagamento confirmado com sucesso! Sua assinatura foi ativada por 30 dias.',
    orderNsu,
    codigoPlano: String(pag.CodigoPlano),
    novaDataVencimento: novaDataVencimentoISO,
    metodoPagamento: check.captureMethod || 'infinitepay',
  };
}

/**
 * Processa eventos recebidos no webhook da InfinitePay.
 * Sempre valida na API /payment_check antes de liberar qualquer plano.
 */
export async function processarEventoWebhookInfinitePay(payload: any): Promise<{ ok: boolean; mensagem: string }> {
  const eventType = String(payload?.event || payload?.status || '').toLowerCase().trim();
  const orderNsu = String(payload?.order_nsu || payload?.data?.order_nsu || '').trim();
  const transactionNsu = String(payload?.transaction_nsu || payload?.data?.transaction_nsu || '').trim() || null;
  const slug = String(payload?.invoice_slug || payload?.slug || payload?.data?.invoice_slug || payload?.data?.slug || '').trim() || null;
  const receiptUrl = String(payload?.receipt_url || payload?.data?.receipt_url || '').trim() || null;

  if (!orderNsu) {
    return { ok: false, mensagem: 'Webhook sem order_nsu.' };
  }

  if (eventType === 'canceled' || eventType === 'payment_failed' || eventType === 'refunded') {
    const novoStatus = eventType === 'refunded' ? 'ESTORNADO' : eventType === 'canceled' ? 'CANCELADO' : 'FALHOU';
    const pool = await getPool();

    // Captura estado anterior do pedido antes do UPDATE (evita congelar por estorno de pedido que nunca foi PAGO)
    const prevPagRes = await pool.request()
      .input('orderNsu', sql.VarChar(80), orderNsu)
      .query(`
        SELECT TOP 1 ID, IDEmpresa, Status, PagoEm, CriadoEm
        FROM startapp_magicroute..PagamentosAssinatura
        WHERE OrderNSU = @orderNsu
      `);
    const prevPag = prevPagRes.recordset[0] || null;
    const estavaPago = prevPag && String(prevPag.Status || '').toUpperCase() === 'PAGO';

    await pool.request()
      .input('orderNsu', sql.VarChar(80), orderNsu)
      .input('novoStatus', sql.VarChar(20), novoStatus)
      .input('payload', sql.NVarChar(sql.MAX), JSON.stringify(payload).slice(0, 8000))
      .query(`
        UPDATE startapp_magicroute..PagamentosAssinatura
        SET Status = CASE WHEN Status = 'PAGO' AND @novoStatus <> 'ESTORNADO' THEN Status ELSE @novoStatus END,
            PayloadWebhook = @payload,
            AtualizadoEm = GETDATE()
        WHERE OrderNSU = @orderNsu
      `);

    // Só congela assinatura se o pedido estornado estava PAGO E não há nenhum pagamento PAGO/MANUAL posterior da empresa
    if (eventType === 'refunded' && estavaPago && prevPag) {
      const refData = prevPag.PagoEm || prevPag.CriadoEm || new Date(0);
      const posteriorRes = await pool.request()
        .input('idEmpresa', sql.Int, Number(prevPag.IDEmpresa))
        .input('pagId', sql.Int, Number(prevPag.ID))
        .input('refData', sql.DateTime, new Date(refData))
        .query(`
          SELECT TOP 1 ID
          FROM startapp_magicroute..PagamentosAssinatura
          WHERE IDEmpresa = @idEmpresa
            AND ID <> @pagId
            AND Status IN ('PAGO', 'MANUAL')
            AND (ID > @pagId OR COALESCE(PagoEm, CriadoEm) > @refData)
        `);

      if (posteriorRes.recordset.length === 0) {
        await pool.request()
          .input('idEmpresa', sql.Int, Number(prevPag.IDEmpresa))
          .input('orderNsu', sql.VarChar(80), orderNsu)
          .query(`
            UPDATE startapp_magicroute..EmpresasAssinaturas
            SET Status = 'frozen',
                ObservacoesAdmin = N'Assinatura congelada automaticamente por estorno InfinitePay (' + @orderNsu + N')',
                AtualizadoEm = GETDATE()
            WHERE IDEmpresa = @idEmpresa AND ISNULL(CortesiaVitalicia, 0) = 0
          `);
        invalidarCacheAssinatura();
      }
    }

    return { ok: true, mensagem: `Evento ${eventType} registrado para ${orderNsu}.` };
  }

  // Para 'paid', 'settled' ou webhook direto sem campo event (padrão clássico InfinitePay)
  const resultado = await confirmarPagamentoEAtivarAssinatura({
    orderNsu,
    transactionNsu,
    slug,
    receiptUrl,
    rawWebhook: payload,
  });

  return {
    ok: resultado.sucesso,
    mensagem: resultado.mensagem,
  };
}
