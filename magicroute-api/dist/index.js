"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const helmet_1 = __importDefault(require("helmet"));
const express_rate_limit_1 = __importDefault(require("express-rate-limit"));
const database_1 = require("./config/database");
const auth_1 = require("./middleware/auth");
const subscription_1 = require("./middleware/subscription");
const subscription_service_1 = require("./services/subscription.service");
const auth_routes_1 = __importDefault(require("./routes/auth.routes"));
const entregas_routes_1 = __importDefault(require("./routes/entregas.routes"));
const dashboard_routes_1 = __importDefault(require("./routes/dashboard.routes"));
const configuracoes_routes_1 = __importDefault(require("./routes/configuracoes.routes"));
const logs_routes_1 = __importStar(require("./routes/logs.routes"));
const gps_routes_1 = __importDefault(require("./routes/gps.routes"));
const pagamentos_routes_1 = __importDefault(require("./routes/pagamentos.routes"));
const google_service_1 = require("./services/google.service");
const app = (0, express_1.default)();
const PORT = process.env.PORT || 3001;
const DB_NAME_REGEX = /^[a-zA-Z0-9_]+$/;
// Cache de tentativas de geocodificação (evita queimar cota no polling de 10s para endereços sem match)
const GEOCODE_TTL_MS = 15 * 60 * 1000;
const geocodeAttemptCache = new Map();
function canAttemptGeocode(key) {
    const now = Date.now();
    const last = geocodeAttemptCache.get(key);
    if (last && now - last < GEOCODE_TTL_MS) {
        return false;
    }
    geocodeAttemptCache.set(key, now);
    if (geocodeAttemptCache.size > 5000) {
        for (const [k, ts] of geocodeAttemptCache.entries()) {
            if (now - ts >= GEOCODE_TTL_MS)
                geocodeAttemptCache.delete(k);
        }
    }
    return true;
}
// ==========================================
// Middlewares globais de segurança
// ==========================================
app.set('trust proxy', 1);
app.set('etag', false);
// Desabilitar cache HTTP em toda a API (previne respostas obsoletas no CapacitorHttp/Android WebView e proxies)
app.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.setHeader('Surrogate-Control', 'no-store');
    next();
});
app.use((0, helmet_1.default)({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
const allowedOrigins = (process.env.CORS_ORIGINS ||
    'https://magicroute.startapp.net.br,http://localhost:5173,http://localhost:3000,http://localhost:4173,capacitor://localhost,https://localhost')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
app.use((0, cors_1.default)({
    origin: (origin, callback) => {
        if (!origin ||
            allowedOrigins.includes(origin) ||
            /^http:\/\/localhost(:\d+)?$/.test(origin) ||
            /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin)) {
            callback(null, true);
        }
        else {
            callback(new Error(`Origem não autorizada pelo CORS: ${origin}`));
        }
    },
    credentials: true,
    maxAge: 86400, // Cache de preflight CORS por 24h (reduz rajadas de OPTIONS no polling)
}));
app.use(express_1.default.json({ limit: '10mb' }));
app.use(express_1.default.urlencoded({ extended: true, limit: '10mb' }));
// Rate limit específico para login (proteção contra força bruta)
const loginLimiter = (0, express_rate_limit_1.default)({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: { sucesso: false, mensagem: 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.' },
});
app.use('/api/auth/login', loginLimiter);
// Rate limit geral da API (generoso para polling de 10s + GPS de múltiplos motoristas)
const generalLimiter = (0, express_rate_limit_1.default)({
    windowMs: 60 * 1000,
    max: 600,
    standardHeaders: true,
    legacyHeaders: false,
    message: { mensagem: 'Limite de requisições excedido. Tente novamente em instantes.' },
});
app.use(generalLimiter);
// Autenticação JWT + isolamento multi-tenant (enforceTenant) GLOBAL em todas as rotas
app.use(auth_1.jwtAuthMiddleware);
// Bloqueio automático imediato quando a assinatura da empresa estiver vencida/congelada/cancelada
app.use(subscription_1.requireActiveSubscription);
// ==========================================
// Health check (com validação real do banco)
// ==========================================
app.get('/', (_req, res) => {
    res.json({ message: 'API MagicRoute TypeScript funcionando! 🚀' });
});
app.get('/api/health', async (_req, res) => {
    try {
        const pool = await (0, database_1.getPool)();
        await pool.request().query('SELECT 1 AS ok');
        res.json({ status: 'ok', database: 'connected', timestamp: new Date().toISOString() });
    }
    catch (err) {
        console.error('[HEALTH] Falha na verificação do banco:', err?.message);
        res.status(503).json({ status: 'degraded', database: 'disconnected', timestamp: new Date().toISOString() });
    }
});
// ==========================================
// Rotas RESTful
// ==========================================
app.use('/api/auth', auth_routes_1.default);
app.use('/api/pagamentos', pagamentos_routes_1.default);
app.use('/api/entregas', entregas_routes_1.default);
app.use('/api/dashboard', dashboard_routes_1.default);
app.use('/api/configuracoes', configuracoes_routes_1.default);
app.use('/api/logs', logs_routes_1.default);
app.use('/api/gps', gps_routes_1.default);
// ==========================================
// Helpers internos parametrizados
// ==========================================
function normalizarDataParaISO(dataStr) {
    if (!dataStr)
        return '';
    const trimmed = dataStr.trim();
    if (trimmed.includes('-'))
        return trimmed;
    if (trimmed.includes('/')) {
        const parts = trimmed.split('/');
        if (parts.length === 3) {
            const [dd, mm, yyyy] = parts;
            return `${yyyy}-${mm}-${dd}`;
        }
    }
    return trimmed;
}
function parseOptionalCoordNum(val) {
    if (val === null || val === undefined)
        return null;
    const s = String(val).trim();
    if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined')
        return null;
    const n = Number(s.replace(',', '.'));
    return isNaN(n) ? null : n;
}
function parseAtivoFlag(val) {
    if (val === false || val === 0)
        return 0;
    const s = String(val ?? '').trim().toLowerCase();
    if (s === 'false' || s === '0')
        return 0;
    return 1;
}
function isMotoristaSession(req) {
    return req.auth?.tipoPessoaAtivo === 'Motorista' || String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';
}
function addEntregaMatchParams(request, opts) {
    const ped = String(opts.numeroPedido || '').trim();
    const nf = String(opts.nrNotaFiscal || '').trim();
    const seq = Number(opts.sequenciaOriginal);
    if (ped && !isNaN(seq) && seq > 0) {
        request.input('matchPed', database_1.sql.NVarChar(50), ped);
        request.input('matchSeq', database_1.sql.Int, seq);
        return 'NumeroPedido = @matchPed AND SequenciaOriginal = @matchSeq';
    }
    if (ped) {
        request.input('matchPed', database_1.sql.NVarChar(50), ped);
        return 'NumeroPedido = @matchPed';
    }
    if (!isNaN(seq) && seq > 0) {
        request.input('matchSeq', database_1.sql.Int, seq);
        return 'SequenciaOriginal = @matchSeq';
    }
    if (nf) {
        request.input('matchNf', database_1.sql.VarChar(50), nf);
        return 'NrNotaFiscal = @matchNf';
    }
    return '';
}
// ==========================================
// Endpoints legados compatíveis (100% parametrizados + JWT + RBAC)
// ==========================================
app.get('/Inicio', (_req, res) => {
    res.json({ message: 'API MAGIC ROUTE Funcionando!' });
});
app.get('/UrlCliente', async (req, res) => {
    try {
        const rawCnpj = String(req.query.CNPJ || '').trim();
        if (!rawCnpj) {
            return res.status(400).json({ mensagem: 'Parâmetro CNPJ não fornecido.' });
        }
        const digits = rawCnpj.replace(/\D/g, '');
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('cnpjRaw', database_1.sql.VarChar(40), rawCnpj)
            .input('cnpjDigits', database_1.sql.VarChar(20), digits)
            .query(`
        SELECT IDEmpresa, NomeEmpresa, CNPJ
        FROM startapp_magicroute..Empresas
        WHERE CNPJ = @cnpjRaw
           OR REPLACE(REPLACE(REPLACE(CNPJ, '.', ''), '/', ''), '-', '') = @cnpjDigits
      `);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[UrlCliente]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao consultar empresa.' });
    }
});
app.get('/BuscaUsuario', (_req, res) => {
    res.status(410).json({
        mensagem: 'Endpoint descontinuado por segurança. Atualize o aplicativo e utilize POST /api/auth/login.',
    });
});
app.get('/BuscaEntregasData', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        if (!idEmpresa || isNaN(idEmpresa)) {
            return res.status(401).json({ mensagem: 'Sessão inválida.' });
        }
        const codMotRaw = isMotoristaSession(req)
            ? String(req.auth?.codigo || '')
            : String(req.query.CodigoMotorista || '').trim();
        const codMot = codMotRaw && codMotRaw !== 'undefined' && codMotRaw !== 'null' && !isNaN(Number(codMotRaw))
            ? Number(codMotRaw)
            : null;
        let dataInicial = String(req.query.DataIncial || req.query.DataInicial || '').trim();
        if (!dataInicial) {
            const today = new Date();
            dataInicial = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        }
        const dataFinal = String(req.query.DataFinal || '').trim() || dataInicial;
        const dInicialISO = normalizarDataParaISO(dataInicial);
        const dFinalISO = normalizarDataParaISO(dataFinal);
        const pool = await (0, database_1.getPool)();
        const request = pool.request().input('idEmpresa', database_1.sql.Int, idEmpresa);
        const whereConds = ['lot.IDEmpresa = @idEmpresa'];
        if (codMot !== null && codMot > 0) {
            request.input('codMot', database_1.sql.Int, codMot);
            whereConds.push('lot.CodigoMotorista = @codMot');
        }
        if (isMotoristaSession(req)) {
            whereConds.push('ISNULL(lot.LiberadoInicio, 0) = 1');
        }
        const incluirEmAndamento = req.query.incluirEmAndamento === 'true';
        if (req.query.ignorarData !== 'true' && dInicialISO) {
            request.input('dInicial', database_1.sql.VarChar(20), dInicialISO);
            request.input('dFinal', database_1.sql.VarChar(20), dFinalISO);
            const emAndamentoSql = incluirEmAndamento
                ? ` OR EXISTS (
            SELECT 1 FROM startapp_magicroute..LotesEntregas leAtv
            WHERE leAtv.IDEmpresa = lot.IDEmpresa
              AND leAtv.IDLote = lot.IDLote
              AND UPPER(LTRIM(RTRIM(ISNULL(leAtv.StatusEntrega, '')))) IN ('EM TRANSPORTE', 'EM_ROTA', 'EM ROTA', 'EM PROGRESSO', 'EM ANDAMENTO')
          )`
                : '';
            whereConds.push(`(
        lot.DataLote = @dInicial
        OR TRY_CAST(lot.DataLote AS DATE) BETWEEN TRY_CAST(@dInicial AS DATE) AND TRY_CAST(@dFinal AS DATE)
        OR TRY_CAST(ent.DataEntrega AS DATE) BETWEEN TRY_CAST(@dInicial AS DATE) AND TRY_CAST(@dFinal AS DATE)
        ${emAndamentoSql}
      )`);
        }
        const result = await request.query(`
      SELECT
        lot.IDLote,
        lot.IDEmpresa,
        lot.DataLote AS DataEntrega,
        lot.CodigoMotorista,
        MAX(u.Nome) AS NomeMotorista,
        MAX(locSaida.NomeLocal) AS LocalSaida,
        MAX(locChegada.NomeLocal) AS LocalChegada,
        MAX(vei.Veiculo) AS Veiculo,
        MAX(vei.UrlVeiculo) AS UrlVeiculo,
        MAX(vei.PlacaEntrega) AS PlacaEntrega,
        lot.HoraSaidaPrevista,
        lot.HoraRetornoPrevista,
        MAX(lot.Observacoes) AS Observacoes,
        COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) = 'PENDENTE' THEN ent.NumeroPedido END) AS Pendente,
        COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('ENTREGUE', 'CONCLUIDO', 'CONCLUÍDO', 'FINALIZADA', 'ENTREGA REALIZADA') THEN ent.NumeroPedido END) AS Entregue,
        COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('EM TRANSPORTE', 'EM_ROTA', 'EM ROTA', 'EM PROGRESSO', 'EM ANDAMENTO') THEN ent.NumeroPedido END) AS EmTransporte,
        COUNT(DISTINCT ent.NumeroPedido) AS Total,
        ISNULL(lot.Situacao, 'Em Aberto') AS SituacaoLote,
        lot.StatusRoteirizacao,
        CAST(ISNULL(lot.LiberadoInicio, 0) AS INT) AS LiberadoInicio
      FROM startapp_magicroute..Lotes lot
      LEFT JOIN startapp_magicroute..Usuarios u ON u.IDEmpresa = lot.IDEmpresa AND u.Codigo = CAST(lot.CodigoMotorista AS NVARCHAR) AND u.TipoPessoa IN ('M', 'A/M')
      LEFT JOIN startapp_magicroute..Veiculos vei ON vei.IdEmpresa = lot.IDEmpresa AND vei.CodigoVeiculo = lot.CodigoVeiculo
      LEFT JOIN startapp_magicroute..Locais locSaida ON locSaida.IDEmpresa = lot.IDEmpresa AND locSaida.CodigoLocal = lot.CodigoLocalSaida
      LEFT JOIN startapp_magicroute..Locais locChegada ON locChegada.IDEmpresa = lot.IDEmpresa AND locChegada.CodigoLocal = lot.CodigoLocalChegada
      LEFT JOIN startapp_magicroute..LotesEntregas ent ON ent.IDEmpresa = lot.IDEmpresa AND ent.IDLote = lot.IDLote
      WHERE ${whereConds.join(' AND ')}
      GROUP BY lot.IDLote, lot.IDEmpresa, lot.DataLote, lot.CodigoMotorista, lot.HoraSaidaPrevista, lot.HoraRetornoPrevista, lot.Situacao, lot.StatusRoteirizacao, lot.LiberadoInicio
      ORDER BY CASE WHEN COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('EM TRANSPORTE', 'EM_ROTA', 'EM ROTA', 'EM PROGRESSO', 'EM ANDAMENTO') THEN ent.NumeroPedido END) > 0 THEN 0 ELSE 1 END, lot.IDLote DESC
    `);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[BuscaEntregasData]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao consultar rotas.' });
    }
});
app.get('/BuscaEntregasIDLote', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        const idLote = Number(req.query.IDLote);
        if (!idEmpresa || isNaN(idLote)) {
            return res.status(400).json({ mensagem: 'IDLote inválido.' });
        }
        const codMotRaw = isMotoristaSession(req)
            ? String(req.auth?.codigo || '')
            : String(req.query.CodigoMotorista || '').trim();
        const codMot = codMotRaw && codMotRaw !== 'undefined' && codMotRaw !== 'null' && !isNaN(Number(codMotRaw))
            ? Number(codMotRaw)
            : null;
        const pool = await (0, database_1.getPool)();
        const request = pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('idLote', database_1.sql.Int, idLote);
        let filterQuery = 'WHERE ent.IDEmpresa = @idEmpresa AND ent.IDLote = @idLote';
        if (codMot !== null && codMot > 0) {
            request.input('codMot', database_1.sql.Int, codMot);
            filterQuery += ' AND ent.CodigoMotorista = @codMot';
        }
        if (isMotoristaSession(req)) {
            filterQuery += ' AND ISNULL(lot.LiberadoInicio, 0) = 1';
        }
        const result = await request.query(`
      SELECT
        ent.*,
        ISNULL(lot.Situacao, 'Em Aberto') AS SituacaoLote,
        CAST(ISNULL(lot.LiberadoInicio, 0) AS INT) AS LiberadoInicio,
        lot.Observacoes AS ObservacoesLote,
        COALESCE(locCheg.NomeLocal, locSaida.NomeLocal) AS NomeLocalChegadaBase,
        COALESCE(locCheg.Endereco, locSaida.Endereco) AS EnderecoLocalChegadaBase,
        COALESCE(locCheg.Bairro, locSaida.Bairro) AS BairroLocalChegadaBase,
        COALESCE(locCheg.Cidade, locSaida.Cidade) AS CidadeLocalChegadaBase,
        COALESCE(locCheg.UF, locSaida.UF) AS UFLocalChegadaBase,
        COALESCE(
          NULLIF(NULLIF(LTRIM(RTRIM(CAST(locCheg.Latitude AS VARCHAR(50)))), ''), '0'),
          NULLIF(NULLIF(LTRIM(RTRIM(CAST(locSaida.Latitude AS VARCHAR(50)))), ''), '0')
        ) AS LatitudeLocalChegadaBase,
        COALESCE(
          NULLIF(NULLIF(LTRIM(RTRIM(CAST(locCheg.Longitude AS VARCHAR(50)))), ''), '0'),
          NULLIF(NULLIF(LTRIM(RTRIM(CAST(locSaida.Longitude AS VARCHAR(50)))), ''), '0')
        ) AS LongitudeLocalChegadaBase
      FROM startapp_magicroute..Entregas ent
      LEFT JOIN startapp_magicroute..Lotes lot ON lot.IDEmpresa = ent.IDEmpresa AND lot.IDLote = ent.IDLote
      LEFT JOIN startapp_magicroute..Locais locSaida ON locSaida.IDEmpresa = lot.IDEmpresa AND locSaida.CodigoLocal = lot.CodigoLocalSaida
      LEFT JOIN startapp_magicroute..Locais locCheg ON locCheg.IDEmpresa = lot.IDEmpresa AND locCheg.CodigoLocal = lot.CodigoLocalChegada
      ${filterQuery}
      ORDER BY ent.SequenciaRoteirizada, ent.SequenciaOriginal ASC
    `);
        const entregas = result.recordset || [];
        const semCoords = entregas.filter((ent) => {
            const lat = Number(ent.LatitudeEntrega);
            const lng = Number(ent.LongitudeEntrega);
            return isNaN(lat) || isNaN(lng) || lat === 0 || lng === 0;
        });
        if (semCoords.length > 0) {
            for (const ent of semCoords) {
                const cacheKey = `${idEmpresa}:${idLote}:${ent.NumeroPedido || ent.NrNotaFiscal || ent.SequenciaOriginal}`;
                if (!canAttemptGeocode(cacheKey)) {
                    continue;
                }
                try {
                    const geo = await (0, google_service_1.geocodeAddress)({
                        endereco: ent.EnderecoEntrega || '',
                        bairro: ent.Bairro || '',
                        cidade: ent.Cidade || '',
                        uf: ent.UFEntrega || '',
                        cep: ent.CEP || '',
                        pais: ent.Pais || 'Brasil',
                    });
                    if (geo && !isNaN(geo.lat) && !isNaN(geo.lng)) {
                        const rUp = pool.request()
                            .input('lat', database_1.sql.VarChar(100), String(geo.lat))
                            .input('lng', database_1.sql.VarChar(100), String(geo.lng))
                            .input('idEmpresa', database_1.sql.Int, idEmpresa)
                            .input('idLote', database_1.sql.Int, idLote);
                        const matchWhere = addEntregaMatchParams(rUp, {
                            numeroPedido: ent.NumeroPedido,
                            nrNotaFiscal: ent.NrNotaFiscal,
                            sequenciaOriginal: ent.SequenciaOriginal,
                        });
                        if (matchWhere) {
                            await rUp.query(`
                UPDATE startapp_magicroute..LotesEntregas
                SET LatitudeEntrega = @lat, LongitudeEntrega = @lng
                WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${matchWhere}
              `);
                        }
                        ent.LatitudeEntrega = String(geo.lat);
                        ent.LongitudeEntrega = String(geo.lng);
                    }
                }
                catch (geocodeErr) {
                    console.error(`[Geocodificação Backend] Falha ao geocodificar pedido ${ent.NumeroPedido}:`, geocodeErr);
                }
            }
        }
        res.json(entregas);
    }
    catch (err) {
        console.error('Erro ao buscar entregas do lote:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao buscar entregas do lote.' });
    }
});
app.post('/RoteirizaIDLote', async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const idLote = Number(req.body.IDLote);
    const otimizarRota = Number(req.body.OtimizarRota ?? 1);
    if (!idEmpresa || !idLote || isNaN(idLote)) {
        return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
    }
    const pool = await (0, database_1.getPool)();
    if (isMotoristaSession(req)) {
        const permRes = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`SELECT ISNULL(PermiteMotoristaRoteirizar, 0) AS Permite FROM startapp_magicroute..Empresas WHERE IDEmpresa = @idEmpresa`);
        if (!permRes.recordset[0]?.Permite) {
            return res.status(403).json({ sucesso: false, mensagem: 'A empresa não permite roteirização pelo motorista.' });
        }
    }
    if (otimizarRota === 0) {
        return res.json({ sucesso: true, mensagem: 'Ordem manual preservada.' });
    }
    if (!req.auth?.isSuperAdmin) {
        const permPlano = await (0, subscription_service_1.verificarPermissaoRecurso)(idEmpresa, 'roteirizacao');
        if (!permPlano.permitido) {
            return res.status(403).json({
                sucesso: false,
                codigo: 'LIMITE_PLANO',
                recurso: 'roteirizacao',
                mensagem: permPlano.mensagem,
            });
        }
    }
    try {
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('idLote', database_1.sql.Int, idLote)
            .input('otimizar', database_1.sql.Int, otimizarRota)
            .query(`EXEC master2..ExecutaRoteirizacao @idEmpresa, @idLote, @otimizar`);
        return res.json({ sucesso: true, mensagem: 'Roteirizado via procedure original no master2.' });
    }
    catch (err2) {
        try {
            await pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .input('idLote', database_1.sql.Int, idLote)
                .input('otimizar', database_1.sql.Int, otimizarRota)
                .query(`EXEC master..ExecutaRoteirizacao @idEmpresa, @idLote, @otimizar`);
            return res.json({ sucesso: true, mensagem: 'Roteirizado via procedure no master.' });
        }
        catch {
            return res.status(500).json({ sucesso: false, mensagem: 'Use /api/entregas/roteirizar para roteirização completa.' });
        }
    }
});
app.post('/AtualizaSequencia', async (req, res) => {
    const idEmp = Number(req.auth?.idEmpresa);
    const idLot = Number(req.body.IDLote);
    let { NrNotaFiscal, NumeroPedido, SequenciaOriginal, Sequencia, Sequencias } = req.body;
    if (!idEmp || !idLot || isNaN(idLot)) {
        return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        if (isMotoristaSession(req)) {
            const permRes = await pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmp)
                .query(`SELECT ISNULL(PermiteMotoristaRoteirizar, 0) AS Permite FROM startapp_magicroute..Empresas WHERE IDEmpresa = @idEmpresa`);
            if (!permRes.recordset[0]?.Permite) {
                return res.status(403).json({ sucesso: false, mensagem: 'A empresa não permite reordenação pelo motorista.' });
            }
        }
        if (typeof Sequencias === 'string') {
            try {
                Sequencias = JSON.parse(Sequencias);
            }
            catch { }
        }
        const updateOne = async (reqFactory, seqVal, item) => {
            const r = reqFactory()
                .input('seqVal', database_1.sql.Int, seqVal)
                .input('idEmp', database_1.sql.Int, idEmp)
                .input('idLot', database_1.sql.Int, idLot);
            const match = addEntregaMatchParams(r, {
                numeroPedido: item.NumeroPedido ?? item.numeroPedido,
                nrNotaFiscal: item.NrNotaFiscal ?? item.nrNotaFiscal,
                sequenciaOriginal: item.SequenciaOriginal ?? item.sequenciaOriginal,
            });
            if (!match)
                return false;
            await r.query(`UPDATE startapp_magicroute..LotesEntregas SET SequenciaRoteirizada = @seqVal WHERE IDEmpresa = @idEmp AND IDLote = @idLot AND ${match}`);
            return true;
        };
        if (Array.isArray(Sequencias) && Sequencias.length > 0) {
            const transaction = pool.transaction();
            await transaction.begin();
            try {
                for (const item of Sequencias) {
                    const seqNum = Number(item.Sequencia ?? item.sequencia);
                    if (!isNaN(seqNum)) {
                        await updateOne(() => transaction.request(), seqNum, item);
                    }
                }
                await transaction.commit();
            }
            catch (txErr) {
                await transaction.rollback();
                throw txErr;
            }
            return res.json({ sucesso: true, mensagem: 'Sequências do lote atualizadas em lote com sucesso.' });
        }
        const ok = await updateOne(() => pool.request(), Number(Sequencia), { NrNotaFiscal, NumeroPedido, SequenciaOriginal });
        if (!ok) {
            return res.status(400).json({ sucesso: false, mensagem: 'Identificador da entrega é obrigatório.' });
        }
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('[AtualizaSequencia]', err?.message);
        res.status(500).json({ sucesso: false, mensagem: 'Erro ao atualizar sequência.' });
    }
});
app.get('/Dashboard', auth_1.requireAdmin, async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`SELECT * FROM startapp_magicroute..DadosDashBoard(@idEmpresa)`);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[Dashboard]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao carregar dashboard.' });
    }
});
app.post('/GravaDataHora', async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigoUsuario = String(req.auth?.codigo ?? '').trim();
    const codigoMotorista = isMotoristaSession(req)
        ? String(req.auth?.codigo ?? '').trim()
        : String(req.body.CodigoMotorista || req.auth?.codigo || '').trim();
    const tipoEvento = String(req.body.TipoEvento || '').trim();
    const chave = String(req.body.Chave || '').trim();
    if (!idEmpresa || !tipoEvento || !chave) {
        return res.status(400).json({ sucesso: false, mensagem: 'Parâmetros obrigatórios ausentes.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const deliveryRes = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('chave', database_1.sql.NVarChar(150), chave)
            .query(`
        SELECT TOP 1
          le.IDEmpresa, le.IDLote, le.NumeroPedido, le.NrNotaFiscal, le.NomeCliente, le.StatusEntrega,
          l.CodigoMotorista
        FROM startapp_magicroute..LotesEntregas le
        INNER JOIN startapp_magicroute..Lotes l ON l.IDEmpresa = le.IDEmpresa AND l.IDLote = le.IDLote
        WHERE le.IDEmpresa = @idEmpresa
          AND (CONCAT(le.IDEmpresa, le.IDLote, le.NumeroPedido) = @chave OR CONCAT(le.IDEmpresa, le.IDLote, le.NrNotaFiscal) = @chave)
      `);
        if (deliveryRes.recordset.length === 0) {
            return res.status(404).json({ sucesso: false, mensagem: 'Entrega não encontrada para esta empresa.' });
        }
        const del = deliveryRes.recordset[0];
        if (isMotoristaSession(req) && Number(del.CodigoMotorista) !== Number(req.auth?.codigo)) {
            return res.status(403).json({ sucesso: false, mensagem: 'Você não tem permissão para alterar entregas deste lote.' });
        }
        let procFalhou = false;
        try {
            await pool.request()
                .input('codUsu', database_1.sql.VarChar(50), codigoUsuario)
                .input('codMot', database_1.sql.VarChar(50), codigoMotorista)
                .input('tipoEvt', database_1.sql.VarChar(50), tipoEvento)
                .input('chave', database_1.sql.VarChar(150), chave)
                .query(`EXEC startapp_magicroute..GravaDataEvento @codUsu, @codMot, @tipoEvt, @chave`);
        }
        catch (procErr) {
            procFalhou = true;
            console.warn('[GravaDataEvento] Aviso:', procErr?.message);
        }
        // Atualização explícita e parametrizada garantindo StatusEntrega consistente em LotesEntregas
        let statusEntrega = String(del.StatusEntrega || '');
        const pedDel = String(del.NumeroPedido || '').trim();
        const nfDel = String(del.NrNotaFiscal || '').trim();
        const buildMatchedReq = () => {
            const r = pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .input('idLote', database_1.sql.Int, Number(del.IDLote));
            let whereMatch = '';
            if (pedDel && nfDel) {
                r.input('numeroPedido', database_1.sql.NVarChar(50), pedDel);
                r.input('nrNotaFiscal', database_1.sql.VarChar(50), nfDel);
                whereMatch = 'NumeroPedido = @numeroPedido AND NrNotaFiscal = @nrNotaFiscal';
            }
            else if (pedDel) {
                r.input('numeroPedido', database_1.sql.NVarChar(50), pedDel);
                whereMatch = 'NumeroPedido = @numeroPedido';
            }
            else if (nfDel) {
                r.input('nrNotaFiscal', database_1.sql.VarChar(50), nfDel);
                whereMatch = 'NrNotaFiscal = @nrNotaFiscal';
            }
            return { r, whereMatch };
        };
        const { r: rUpStatus, whereMatch } = buildMatchedReq();
        if (whereMatch) {
            if (tipoEvento === 'InicioEntrega') {
                const stNorm = statusEntrega.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
                const isNaoEnt = stNorm.includes('nao entregue') || stNorm.includes('nao realizad') || stNorm.includes('insucesso') || stNorm.includes('devolvid') || stNorm.includes('recusad');
                const jaEntregue = !isNaoEnt && (stNorm === 'entregue' || stNorm.includes('concluid') || stNorm.includes('finalizad') || stNorm.includes('realizad'));
                if (!jaEntregue) {
                    rUpStatus.input('novoStatus', database_1.sql.VarChar(50), 'Em Transporte');
                    await rUpStatus.query(`
            UPDATE startapp_magicroute..LotesEntregas
            SET StatusEntrega = @novoStatus
            WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
              AND UPPER(LTRIM(RTRIM(ISNULL(StatusEntrega, '')))) NOT IN ('ENTREGUE', 'CONCLUIDO', 'CONCLUÍDO', 'FINALIZADA', 'FINALIZADO', 'ENTREGA REALIZADA', 'REALIZADA', 'REALIZADO')
          `);
                    statusEntrega = 'Em Transporte';
                }
                try {
                    const { r: rDt } = buildMatchedReq();
                    await rDt.query(`
            UPDATE startapp_magicroute..LotesEntregas
            SET DataInicioEntrega = CASE WHEN NULLIF(LTRIM(RTRIM(CAST(DataInicioEntrega AS VARCHAR(50)))), '') IS NULL THEN CONVERT(VARCHAR(10), GETDATE(), 103) ELSE DataInicioEntrega END,
                HoraInicioEntrega = CASE WHEN NULLIF(LTRIM(RTRIM(CAST(HoraInicioEntrega AS VARCHAR(50)))), '') IS NULL THEN CONVERT(VARCHAR(5), GETDATE(), 108) ELSE HoraInicioEntrega END
            WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
          `);
                }
                catch (dtErr) {
                    console.warn('[GravaDataHora] Aviso ao preencher Data/HoraInicioEntrega:', dtErr?.message);
                }
            }
            else if (tipoEvento === 'FimEntrega') {
                rUpStatus.input('novoStatus', database_1.sql.VarChar(50), 'Entregue');
                await rUpStatus.query(`
          UPDATE startapp_magicroute..LotesEntregas
          SET StatusEntrega = @novoStatus
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
        `);
                statusEntrega = 'Entregue';
                try {
                    const { r: rDt } = buildMatchedReq();
                    await rDt.query(`
            UPDATE startapp_magicroute..LotesEntregas
            SET DataFinalEntrega = CASE WHEN NULLIF(LTRIM(RTRIM(CAST(DataFinalEntrega AS VARCHAR(50)))), '') IS NULL THEN CONVERT(VARCHAR(10), GETDATE(), 103) ELSE DataFinalEntrega END,
                HoraFinalEntrega = CASE WHEN NULLIF(LTRIM(RTRIM(CAST(HoraFinalEntrega AS VARCHAR(50)))), '') IS NULL THEN CONVERT(VARCHAR(5), GETDATE(), 108) ELSE HoraFinalEntrega END
            WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
          `);
                }
                catch (dtErr) {
                    console.warn('[GravaDataHora] Aviso ao preencher Data/HoraFinalEntrega:', dtErr?.message);
                }
            }
            else if (tipoEvento === 'LimpaInicioFinalEntrega') {
                rUpStatus.input('novoStatus', database_1.sql.VarChar(50), 'Pendente');
                await rUpStatus.query(`
          UPDATE startapp_magicroute..LotesEntregas
          SET StatusEntrega = @novoStatus
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
        `);
                statusEntrega = 'Pendente';
                if (procFalhou) {
                    try {
                        const { r: rDt } = buildMatchedReq();
                        await rDt.query(`
              UPDATE startapp_magicroute..LotesEntregas
              SET DataInicioEntrega = NULL, HoraInicioEntrega = NULL, DataFinalEntrega = NULL, HoraFinalEntrega = NULL
              WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
            `);
                    }
                    catch (dtErr) {
                        console.warn('[GravaDataHora] Aviso ao limpar datas de entrega:', dtErr?.message);
                    }
                }
            }
        }
        try {
            let desc = '';
            let acao = 'OUTRO';
            if (tipoEvento === 'InicioEntrega') {
                desc = `Iniciou o deslocamento para a entrega do pedido ${del.NumeroPedido} (Cliente: ${del.NomeCliente}).`;
                acao = 'INICIO_ENTREGA';
            }
            else if (tipoEvento === 'FimEntrega') {
                desc = `Finalizou a entrega do pedido ${del.NumeroPedido} para o cliente ${del.NomeCliente}.`;
                acao = 'ENTREGUE';
            }
            else if (tipoEvento === 'LimpaInicioFinalEntrega') {
                desc = `Reabriu/Reiniciou a entrega do pedido ${del.NumeroPedido} (Cliente: ${del.NomeCliente}).`;
                acao = 'ALTERACAO_ADM';
            }
            if (desc) {
                await (0, logs_routes_1.registrarLogInterno)({
                    idEmpresa,
                    idLote: Number(del.IDLote),
                    usuario: req.auth?.nomeUsuario || `Motorista #${codigoMotorista}`,
                    tipoAcao: acao,
                    descricao: desc,
                });
            }
        }
        catch (logErr) {
            console.error('Erro ao gerar log automático em GravaDataHora:', logErr);
        }
        res.json({
            sucesso: true,
            statusEntrega,
            numeroPedido: del.NumeroPedido,
            nrNotaFiscal: del.NrNotaFiscal,
            idLote: Number(del.IDLote),
        });
    }
    catch (err) {
        console.error('[GravaDataHora]', err?.message);
        res.status(500).json({ sucesso: false, mensagem: 'Erro ao gravar evento.' });
    }
});
// Endpoints legados App Rotas (parametrizados e validados)
app.get('/empresa', async (req, res) => {
    try {
        const cnpj = String(req.query.cnpj || '').replace(/\D/g, '');
        if (!cnpj)
            return res.status(400).json({ mensagem: 'Parâmetro cnpj não fornecido.' });
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('cnpj', database_1.sql.VarChar(20), cnpj)
            .query(`SELECT * FROM apps..Empresas WHERE REPLACE(REPLACE(REPLACE(CAST(cnpj AS VARCHAR(100)),'.',''),'/',''),'-','') = @cnpj`);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[empresa]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao consultar empresa.' });
    }
});
app.get('/Lotes', async (req, res) => {
    try {
        const bd = String(req.query.bd || '').trim();
        const codigoMotorista = Number(req.query.CodigoMotorista);
        const dataEntrega = String(req.query.DataEntrega || '').trim();
        if (!bd || !DB_NAME_REGEX.test(bd) || isNaN(codigoMotorista) || !dataEntrega) {
            return res.status(400).json({ mensagem: 'Parâmetros inválidos.' });
        }
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('codMot', database_1.sql.Int, codigoMotorista)
            .input('dataEnt', database_1.sql.VarChar(20), dataEntrega)
            .query(`
        SELECT idlote, sai.Nome as NomeLocal, sai.horariosaida, vei.veiculo, vei.urlfoto, vei.placa, DataEntrega,
               COUNT(IDENTREGA) as QuantidadeEntregas, SUM(Peso) as Peso,
               (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Pendente' AND ent.codigomotorista = lote.codigomotorista) as Pendentes,
               (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Entregue' AND ent.codigomotorista = lote.codigomotorista) as Entregues,
               (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = N'Não Entregue' AND ent.codigomotorista = lote.codigomotorista) as [Não Entregues]
        FROM [${bd}]..entregas Lote
        LEFT JOIN [${bd}]..LocalSaidas sai ON sai.idlocal = lote.idlocalsaida
        LEFT JOIN [${bd}]..veiculos vei ON vei.codigoveiculo = lote.codigoveiculo
        WHERE codigomotorista = @codMot
          AND (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Pendente' AND ent.codigomotorista = lote.codigomotorista) > 0
          AND dataentrega = CAST(@dataEnt AS DATE)
        GROUP BY idlote, codigomotorista, dataentrega, idlocalsaida, sai.nome, vei.veiculo, vei.urlfoto, vei.placa, sai.horariosaida
      `);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[Lotes]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao consultar lotes.' });
    }
});
app.get('/EntregasPendentes', async (req, res) => {
    try {
        const bd = String(req.query.bd || '').trim();
        const idLote = Number(req.query.IdLote);
        if (!bd || !DB_NAME_REGEX.test(bd) || isNaN(idLote)) {
            return res.status(400).json({ mensagem: 'Parâmetros inválidos.' });
        }
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idLote', database_1.sql.Int, idLote)
            .query(`SELECT * FROM [${bd}]..Entregas WHERE IDLOTE = @idLote AND situacaoentrega = 'Pendente' ORDER BY sequenciaforcada, sequencia ASC`);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[EntregasPendentes]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao consultar entregas pendentes.' });
    }
});
// ==========================================
// Gestão de Lotes e Entregas (Admin)
// ==========================================
app.post('/CriaLote', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigoMotorista = parseInt(String(req.body.CodigoMotorista ?? '1'), 10) || 1;
    const codigoVeiculo = parseInt(String(req.body.CodigoVeiculo ?? '1'), 10) || 1;
    const codigoUsuario = Number(req.auth?.codigo ?? req.body.CodigoUsuario ?? 1) || 1;
    const rawLocalSaida = req.body.CodigoLocalSaida !== undefined && req.body.CodigoLocalSaida !== '' ? req.body.CodigoLocalSaida : '0';
    const rawLocalChegada = req.body.CodigoLocalChegada !== undefined && req.body.CodigoLocalChegada !== '' ? req.body.CodigoLocalChegada : rawLocalSaida;
    const codigoLocalSaida = parseInt(String(rawLocalSaida), 10) || 0;
    const codigoLocalChegada = parseInt(String(rawLocalChegada), 10) || 0;
    try {
        if (!req.auth?.isSuperAdmin) {
            const limRota = await (0, subscription_service_1.verificarLimiteCadastro)(idEmpresa, 'rota_mes');
            if (!limRota.permitido) {
                return res.status(403).json({
                    sucesso: false,
                    codigo: 'LIMITE_PLANO',
                    recurso: 'rota_mes',
                    erro: limRota.mensagem,
                    mensagem: limRota.mensagem,
                });
            }
        }
        const pool = await (0, database_1.getPool)();
        const maxResult = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`SELECT ISNULL(MAX(IDLote), 100) + 1 AS NovoIDLote FROM startapp_magicroute..Lotes WHERE IDEmpresa = @idEmpresa`);
        const novoIdLote = maxResult.recordset[0].NovoIDLote;
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('novoIdLote', database_1.sql.Int, novoIdLote)
            .input('codMot', database_1.sql.Int, codigoMotorista)
            .input('locSaida', database_1.sql.Int, codigoLocalSaida)
            .input('locChegada', database_1.sql.Int, codigoLocalChegada)
            .input('codUsu', database_1.sql.Int, codigoUsuario)
            .input('codVei', database_1.sql.Int, codigoVeiculo)
            .query(`
        INSERT INTO startapp_magicroute..Lotes (
          IDEmpresa, IDLote, DataLote, CodigoMotorista, CodigoLocalSaida, CodigoLocalChegada,
          Observacoes, DataCriacao, CodigoUsuarioCriacao, Situacao, QuantidadeRoteirizacao,
          StatusRoteirizacao, CodigoVeiculo
        ) VALUES (
          @idEmpresa, @novoIdLote, GETDATE(), @codMot,
          @locSaida, @locChegada,
          '', GETDATE(), @codUsu, 'Em Aberto', 0,
          'Pendente', @codVei
        )
      `);
        res.json({ sucesso: true, novoIdLote });
    }
    catch (err) {
        console.error('Erro ao criar lote:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao criar lote.' });
    }
});
app.post('/AdicionarEntrega', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const idLote = Number(req.body.IDLote);
    const nrNotaFiscal = String(req.body.NrNotaFiscal || '').trim().slice(0, 50);
    const numeroPedido = String(req.body.NumeroPedido || '').trim().slice(0, 50);
    const nomeCliente = String(req.body.NomeCliente || '').trim().slice(0, 50);
    const enderecoEntrega = String(req.body.EnderecoEntrega || '').trim().slice(0, 255);
    const bairro = String(req.body.Bairro || '').trim().slice(0, 50);
    const cidade = String(req.body.Cidade || '').trim().slice(0, 50);
    const cep = String(req.body.CEP || '').trim().slice(0, 10);
    const ufEntrega = String(req.body.UFEntrega || 'SP').trim().slice(0, 10);
    const valorRecebido = Number(req.body.ValorRecebido || 0) || 0;
    const tipoPagamento = String(req.body.TipoPagamento || 'A Faturar').trim().slice(0, 50);
    const statusEntrega = String(req.body.StatusEntrega || 'Pendente').trim().slice(0, 50);
    const observacoes = String(req.body.Observacoes || '').trim().slice(0, 255);
    const documentoRecebedor = String(req.body.DocumentoRecebedor || '').trim().slice(0, 50);
    const nomeRecebimento = String(req.body.NomeRecebimento || '').trim().slice(0, 50);
    const dataEntregaExigida = String(req.body.DataEntregaExigida || '').trim().slice(0, 50);
    const horaEntregaExigida = String(req.body.HoraEntregaExigida || '').trim().slice(0, 50);
    const horaRecebimentoInicio1 = String(req.body.HoraRecebimentoInicio1 || '').trim().slice(0, 50);
    const horaRecebimentoFim1 = String(req.body.HoraRecebimentoFim1 || '').trim().slice(0, 50);
    const horaRecebimentoInicio2 = String(req.body.HoraRecebimentoInicio2 || '').trim().slice(0, 50);
    const horaRecebimentoFim2 = String(req.body.HoraRecebimentoFim2 || '').trim().slice(0, 50);
    let dataEntrega = String(req.body.DataEntrega || '').trim();
    if (!idLote || isNaN(idLote) || !nrNotaFiscal || !numeroPedido) {
        return res.status(400).json({ sucesso: false, erro: 'IDLote, NrNotaFiscal e NumeroPedido são obrigatórios.' });
    }
    if (dataEntrega.includes('-')) {
        const parts = dataEntrega.split('-');
        dataEntrega = `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    try {
        const pool = await (0, database_1.getPool)();
        const seqResult = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('idLote', database_1.sql.Int, idLote)
            .query(`SELECT ISNULL(MAX(SequenciaOriginal), 0) + 1 AS NovaSeq FROM startapp_magicroute..LotesEntregas WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote`);
        const novaSeq = seqResult.recordset[0].NovaSeq;
        const today = new Date();
        const hojeStr = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;
        if (!dataEntrega)
            dataEntrega = hojeStr;
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('idLote', database_1.sql.Int, idLote)
            .input('numeroPedido', database_1.sql.NVarChar(50), numeroPedido)
            .input('nrNotaFiscal', database_1.sql.VarChar(50), nrNotaFiscal)
            .input('nomeCliente', database_1.sql.VarChar(50), nomeCliente)
            .input('enderecoEntrega', database_1.sql.NVarChar(255), enderecoEntrega)
            .input('bairro', database_1.sql.NVarChar(50), bairro)
            .input('cidade', database_1.sql.NVarChar(50), cidade)
            .input('cep', database_1.sql.NVarChar(10), cep)
            .input('statusEntrega', database_1.sql.VarChar(50), statusEntrega)
            .input('hojeStr', database_1.sql.VarChar(50), hojeStr)
            .input('dataEntrega', database_1.sql.VarChar(50), dataEntrega)
            .input('novaSeq', database_1.sql.Int, novaSeq)
            .input('ufEntrega', database_1.sql.NVarChar(10), ufEntrega)
            .input('valorRecebido', database_1.sql.Decimal(18, 2), valorRecebido)
            .input('tipoPagamento', database_1.sql.NVarChar(50), tipoPagamento)
            .input('observacoes', database_1.sql.NVarChar(255), observacoes)
            .input('documentoRecebedor', database_1.sql.VarChar(50), documentoRecebedor)
            .input('nomeRecebimento', database_1.sql.VarChar(50), nomeRecebimento)
            .input('dataExigida', database_1.sql.VarChar(50), dataEntregaExigida)
            .input('horaExigida', database_1.sql.VarChar(50), horaEntregaExigida)
            .input('hIni1', database_1.sql.NVarChar(50), horaRecebimentoInicio1)
            .input('hFim1', database_1.sql.NVarChar(50), horaRecebimentoFim1)
            .input('hIni2', database_1.sql.NVarChar(50), horaRecebimentoInicio2)
            .input('hFim2', database_1.sql.NVarChar(50), horaRecebimentoFim2)
            .query(`
        INSERT INTO startapp_magicroute..LotesEntregas (
          IDEmpresa, IDLote, NumeroPedido, NrNotaFiscal, NomeCliente, EnderecoEntrega,
          Bairro, Cidade, CEP, StatusEntrega, DataPedido, DataEntrega,
          StatusRoteirizacao, SequenciaOriginal, SequenciaRoteirizada, DataCriacao, UFEntrega, Pais,
          ValorRecebido, TipoPagamento, Observacoes, DocumentoRecebedor, NomeRecebimento,
          DataEntregaExigida, HoraEntregaExigida, UsuarioCriacao,
          HoraRecebimentoInicio1, HoraRecebimentoFim1, HoraRecebimentoInicio2, HoraRecebimentoFim2
        ) VALUES (
          @idEmpresa, @idLote, @numeroPedido, @nrNotaFiscal, @nomeCliente, @enderecoEntrega,
          @bairro, @cidade, @cep, @statusEntrega, @hojeStr, @dataEntrega,
          'Pendente', @novaSeq, @novaSeq, @hojeStr, @ufEntrega, 'Brasil',
          @valorRecebido, @tipoPagamento, @observacoes, @documentoRecebedor, @nomeRecebimento,
          @dataExigida, @horaExigida, 1,
          @hIni1, @hFim1, @hIni2, @hFim2
        )
      `);
        try {
            await (0, logs_routes_1.registrarLogInterno)({
                idEmpresa,
                idLote,
                usuario: req.auth?.nomeUsuario || 'Admin',
                tipoAcao: 'ALTERACAO_ADM',
                descricao: `Adicionou a entrega do pedido ${numeroPedido} (NF: ${nrNotaFiscal}) para o cliente ${nomeCliente}.`,
            });
        }
        catch { }
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao adicionar entrega:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao adicionar entrega.' });
    }
});
app.post('/EditarEntrega', async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const idLote = Number(req.body.IDLote);
    const nrNotaFiscal = String(req.body.NrNotaFiscal || '').trim().slice(0, 50);
    const numeroPedido = String(req.body.NumeroPedido || '').trim().slice(0, 50);
    const nomeCliente = String(req.body.NomeCliente || '').trim().slice(0, 50);
    const enderecoEntrega = String(req.body.EnderecoEntrega || '').trim().slice(0, 255);
    const bairro = String(req.body.Bairro || '').trim().slice(0, 50);
    const cidade = String(req.body.Cidade || '').trim().slice(0, 50);
    const cep = String(req.body.CEP || '').trim().slice(0, 10);
    const ufEntrega = String(req.body.UFEntrega || 'SP').trim().slice(0, 10);
    const valorRecebido = Number(req.body.ValorRecebido || 0) || 0;
    const tipoPagamento = String(req.body.TipoPagamento || 'A Faturar').trim().slice(0, 50);
    const statusEntrega = String(req.body.StatusEntrega || 'Pendente').trim().slice(0, 50);
    const observacoes = String(req.body.Observacoes || '').trim().slice(0, 255);
    const documentoRecebedor = String(req.body.DocumentoRecebedor || '').trim().slice(0, 50);
    const nomeRecebimento = String(req.body.NomeRecebimento || '').trim().slice(0, 50);
    const dataEntregaExigida = String(req.body.DataEntregaExigida || '').trim().slice(0, 50);
    const horaEntregaExigida = String(req.body.HoraEntregaExigida || '').trim().slice(0, 50);
    const horaRecebimentoInicio1 = String(req.body.HoraRecebimentoInicio1 || '').trim().slice(0, 50);
    const horaRecebimentoFim1 = String(req.body.HoraRecebimentoFim1 || '').trim().slice(0, 50);
    const horaRecebimentoInicio2 = String(req.body.HoraRecebimentoInicio2 || '').trim().slice(0, 50);
    const horaRecebimentoFim2 = String(req.body.HoraRecebimentoFim2 || '').trim().slice(0, 50);
    let dataEntrega = String(req.body.DataEntrega || '').trim();
    if (!idLote || isNaN(idLote) || (!nrNotaFiscal && !numeroPedido)) {
        return res.status(400).json({ sucesso: false, erro: 'IDLote e NrNotaFiscal/NumeroPedido são obrigatórios.' });
    }
    if (dataEntrega.includes('-')) {
        const parts = dataEntrega.split('-');
        dataEntrega = `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    try {
        const pool = await (0, database_1.getPool)();
        // Verifica se o endereço foi alterado para invalidar coordenadas antigas
        let enderecoMudou = false;
        try {
            const rCheck = pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .input('idLote', database_1.sql.Int, idLote);
            const matchCheck = addEntregaMatchParams(rCheck, { numeroPedido, nrNotaFiscal });
            if (matchCheck) {
                const atualRes = await rCheck.query(`
          SELECT TOP 1 EnderecoEntrega, Bairro, Cidade, CEP, UFEntrega
          FROM startapp_magicroute..LotesEntregas
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${matchCheck}
        `);
                if (atualRes.recordset.length > 0) {
                    const cur = atualRes.recordset[0];
                    const normTxt = (v) => String(v || '').trim().toUpperCase();
                    enderecoMudou =
                        normTxt(cur.EnderecoEntrega) !== normTxt(enderecoEntrega) ||
                            normTxt(cur.Bairro) !== normTxt(bairro) ||
                            normTxt(cur.Cidade) !== normTxt(cidade) ||
                            normTxt(cur.CEP).replace(/\D/g, '') !== normTxt(cep).replace(/\D/g, '') ||
                            normTxt(cur.UFEntrega) !== normTxt(ufEntrega);
                }
            }
        }
        catch { }
        const rUp = pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('idLote', database_1.sql.Int, idLote)
            .input('nomeCliente', database_1.sql.VarChar(50), nomeCliente)
            .input('enderecoEntrega', database_1.sql.NVarChar(255), enderecoEntrega)
            .input('bairro', database_1.sql.NVarChar(50), bairro)
            .input('cidade', database_1.sql.NVarChar(50), cidade)
            .input('cep', database_1.sql.NVarChar(10), cep)
            .input('ufEntrega', database_1.sql.NVarChar(10), ufEntrega)
            .input('valorRecebido', database_1.sql.Decimal(18, 2), valorRecebido)
            .input('tipoPagamento', database_1.sql.NVarChar(50), tipoPagamento)
            .input('statusEntrega', database_1.sql.VarChar(50), statusEntrega)
            .input('observacoes', database_1.sql.NVarChar(255), observacoes)
            .input('documentoRecebedor', database_1.sql.VarChar(50), documentoRecebedor)
            .input('nomeRecebimento', database_1.sql.VarChar(50), nomeRecebimento)
            .input('dataExigida', database_1.sql.VarChar(50), dataEntregaExigida)
            .input('horaExigida', database_1.sql.VarChar(50), horaEntregaExigida)
            .input('hIni1', database_1.sql.NVarChar(50), horaRecebimentoInicio1)
            .input('hFim1', database_1.sql.NVarChar(50), horaRecebimentoFim1)
            .input('hIni2', database_1.sql.NVarChar(50), horaRecebimentoInicio2)
            .input('hFim2', database_1.sql.NVarChar(50), horaRecebimentoFim2);
        const matchUp = addEntregaMatchParams(rUp, { numeroPedido, nrNotaFiscal });
        if (!matchUp) {
            return res.status(400).json({ sucesso: false, erro: 'Identificador da entrega inválido.' });
        }
        let extraSets = '';
        if (enderecoMudou) {
            extraSets += ', LatitudeEntrega = NULL, LongitudeEntrega = NULL';
        }
        if (dataEntrega) {
            rUp.input('dataEntrega', database_1.sql.VarChar(50), dataEntrega);
            extraSets += ', DataEntrega = @dataEntrega';
        }
        await rUp.query(`
      UPDATE startapp_magicroute..LotesEntregas
      SET NomeCliente = @nomeCliente,
          EnderecoEntrega = @enderecoEntrega,
          Bairro = @bairro,
          Cidade = @cidade,
          CEP = @cep,
          UFEntrega = @ufEntrega,
          ValorRecebido = @valorRecebido,
          TipoPagamento = @tipoPagamento,
          StatusEntrega = @statusEntrega,
          Observacoes = @observacoes,
          DocumentoRecebedor = @documentoRecebedor,
          NomeRecebimento = @nomeRecebimento,
          DataEntregaExigida = @dataExigida,
          HoraEntregaExigida = @horaExigida,
          HoraRecebimentoInicio1 = @hIni1,
          HoraRecebimentoFim1 = @hFim1,
          HoraRecebimentoInicio2 = @hIni2,
          HoraRecebimentoFim2 = @hFim2
          ${extraSets}
      WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${matchUp}
    `);
        try {
            await (0, logs_routes_1.registrarLogInterno)({
                idEmpresa,
                idLote,
                usuario: req.auth?.nomeUsuario || 'Admin',
                tipoAcao: isMotoristaSession(req) ? 'ALTERACAO_MOTORISTA' : 'ALTERACAO_ADM',
                descricao: `Alterou os dados da entrega do pedido ${numeroPedido} (NF: ${nrNotaFiscal}) para o cliente ${nomeCliente}.`,
            });
        }
        catch { }
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao editar entrega:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao editar entrega.' });
    }
});
app.post('/ExcluirEntrega', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const idLote = Number(req.body.IDLote);
    const nrNotaFiscal = String(req.body.NrNotaFiscal || '').trim();
    const numeroPedido = String(req.body.NumeroPedido || '').trim();
    if (!idLote || isNaN(idLote) || (!nrNotaFiscal && !numeroPedido)) {
        return res.status(400).json({ sucesso: false, erro: 'IDLote e NrNotaFiscal/NumeroPedido são obrigatórios.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const r = pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('idLote', database_1.sql.Int, idLote);
        const match = addEntregaMatchParams(r, { numeroPedido, nrNotaFiscal });
        if (!match) {
            return res.status(400).json({ sucesso: false, erro: 'Identificador da entrega inválido.' });
        }
        await r.query(`DELETE FROM startapp_magicroute..LotesEntregas WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${match}`);
        try {
            await (0, logs_routes_1.registrarLogInterno)({
                idEmpresa,
                idLote,
                usuario: req.auth?.nomeUsuario || 'Admin',
                tipoAcao: 'ALTERACAO_ADM',
                descricao: `Excluiu a entrega do pedido ${numeroPedido} (NF: ${nrNotaFiscal}) do Lote #${idLote}.`,
            });
        }
        catch { }
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao excluir entrega:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao excluir entrega.' });
    }
});
app.post('/AtualizaCoordenadasEntrega', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const idLote = Number(req.body.IDLote);
    const nrNotaFiscal = String(req.body.NrNotaFiscal || '').trim();
    const numeroPedido = String(req.body.NumeroPedido || '').trim();
    const latitude = String(req.body.Latitude || '').trim();
    const longitude = String(req.body.Longitude || '').trim();
    if (!idLote || isNaN(idLote) || (!nrNotaFiscal && !numeroPedido) || !latitude || !longitude) {
        return res.status(400).json({ sucesso: false, erro: 'Parâmetros obrigatórios ausentes.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const r = pool.request()
            .input('lat', database_1.sql.VarChar(100), latitude)
            .input('lng', database_1.sql.VarChar(100), longitude)
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('idLote', database_1.sql.Int, idLote);
        const match = addEntregaMatchParams(r, { numeroPedido, nrNotaFiscal });
        if (!match) {
            return res.status(400).json({ sucesso: false, erro: 'Identificador da entrega inválido.' });
        }
        await r.query(`UPDATE startapp_magicroute..LotesEntregas SET LatitudeEntrega = @lat, LongitudeEntrega = @lng WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${match}`);
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao atualizar coordenadas:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao atualizar coordenadas.' });
    }
});
// ==========================================
// CRUD de Usuários / Motoristas (Admin, bcrypt, sem nunca expor Senha)
// ==========================================
app.get('/ListarUsuarios', auth_1.requireAdmin, async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`
        SELECT IDEmpresa, TipoPessoa, Codigo, Nome, Situacao, CPF, RG, CNH, ValidadeCNH, CategoriaCNH, UrlFoto
        FROM startapp_magicroute..Usuarios
        WHERE IDEmpresa = @idEmpresa
        ORDER BY Nome
      `);
        res.json(result.recordset || []);
    }
    catch (err) {
        console.error('Erro ao listar usuarios:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao listar usuários.' });
    }
});
app.post('/AdicionarUsuario', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const nome = String(req.body.Nome || '').trim().slice(0, 100);
    const tipoPessoa = String(req.body.TipoPessoa || 'M').trim().slice(0, 10);
    const situacao = String(req.body.Situacao || 'Ativo').trim().slice(0, 20);
    const senhaPlain = String(req.body.Senha || '');
    const cpf = String(req.body.CPF || '0').trim().slice(0, 30);
    const rg = String(req.body.RG || '0').trim().slice(0, 30);
    const cnh = String(req.body.CNH || '0').trim().slice(0, 30);
    const validadeCnh = String(req.body.ValidadeCNH || '0').trim().slice(0, 30);
    const categoriaCnh = String(req.body.CategoriaCNH || '0').trim().slice(0, 10);
    const urlFoto = req.body.UrlFoto ? String(req.body.UrlFoto) : '';
    if (!nome || !senhaPlain) {
        return res.status(400).json({ sucesso: false, erro: 'Nome e Senha são obrigatórios.' });
    }
    try {
        if (!req.auth?.isSuperAdmin && situacao.toUpperCase() === 'ATIVO') {
            const tpUpper = tipoPessoa.toUpperCase();
            if (tpUpper === 'M' || tpUpper === 'A/M') {
                const limMot = await (0, subscription_service_1.verificarLimiteCadastro)(idEmpresa, 'motorista');
                if (!limMot.permitido) {
                    return res.status(403).json({
                        sucesso: false,
                        codigo: 'LIMITE_PLANO',
                        recurso: 'motorista',
                        erro: limMot.mensagem,
                        mensagem: limMot.mensagem,
                    });
                }
            }
            if (tpUpper === 'A' || tpUpper === 'A/M') {
                const limAdm = await (0, subscription_service_1.verificarLimiteCadastro)(idEmpresa, 'admin');
                if (!limAdm.permitido) {
                    return res.status(403).json({
                        sucesso: false,
                        codigo: 'LIMITE_PLANO',
                        recurso: 'admin',
                        erro: limAdm.mensagem,
                        mensagem: limAdm.mensagem,
                    });
                }
            }
        }
        const pool = await (0, database_1.getPool)();
        let codigo = Number(req.body.Codigo);
        if (!codigo || isNaN(codigo)) {
            const codeResult = await pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .query(`SELECT ISNULL(MAX(Codigo), 0) + 1 AS ProximoCodigo FROM startapp_magicroute..Usuarios WHERE IDEmpresa = @idEmpresa`);
            codigo = codeResult.recordset[0].ProximoCodigo;
        }
        else {
            const checkResult = await pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .input('codigo', database_1.sql.Int, codigo)
                .input('tipoPessoa', database_1.sql.VarChar(10), tipoPessoa)
                .query(`SELECT COUNT(*) AS Qtd FROM startapp_magicroute..Usuarios WHERE IDEmpresa = @idEmpresa AND Codigo = @codigo AND TipoPessoa = @tipoPessoa`);
            if (checkResult.recordset[0].Qtd > 0) {
                return res.status(400).json({ sucesso: false, erro: `Já existe um usuário com o código ${codigo} para o tipo ${tipoPessoa}.` });
            }
        }
        const senhaHash = await (0, auth_1.hashPassword)(senhaPlain);
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('tipoPessoa', database_1.sql.VarChar(10), tipoPessoa)
            .input('codigo', database_1.sql.Int, codigo)
            .input('nome', database_1.sql.NVarChar(100), nome)
            .input('situacao', database_1.sql.VarChar(20), situacao)
            .input('senha', database_1.sql.VarChar(200), senhaHash)
            .input('cpf', database_1.sql.VarChar(30), cpf)
            .input('rg', database_1.sql.VarChar(30), rg)
            .input('cnh', database_1.sql.VarChar(30), cnh)
            .input('validadeCnh', database_1.sql.VarChar(30), validadeCnh)
            .input('categoriaCnh', database_1.sql.VarChar(10), categoriaCnh)
            .input('urlFoto', database_1.sql.NVarChar(database_1.sql.MAX), urlFoto)
            .query(`
        INSERT INTO startapp_magicroute..Usuarios (
          IDEmpresa, TipoPessoa, Codigo, Nome, Situacao, Senha, CPF, RG, CNH, ValidadeCNH, CategoriaCNH, UrlFoto
        ) VALUES (
          @idEmpresa, @tipoPessoa, @codigo, @nome, @situacao, @senha, @cpf, @rg, @cnh, @validadeCnh, @categoriaCnh, @urlFoto
        )
      `);
        res.json({ sucesso: true, codigo });
    }
    catch (err) {
        console.error('Erro ao adicionar usuario:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao adicionar usuário.' });
    }
});
app.post('/EditarUsuario', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigoOriginal = Number(req.body.CodigoOriginal);
    const tipoPessoaOriginal = String(req.body.TipoPessoaOriginal || '').trim().slice(0, 10);
    const novoCodigo = Number(req.body.Codigo || codigoOriginal);
    const nome = String(req.body.Nome || '').trim().slice(0, 100);
    const tipoPessoa = String(req.body.TipoPessoa || tipoPessoaOriginal).trim().slice(0, 10);
    const situacao = String(req.body.Situacao || 'Ativo').trim().slice(0, 20);
    const senhaPlain = String(req.body.Senha || '').trim();
    const cpf = String(req.body.CPF || '0').trim().slice(0, 30);
    const rg = String(req.body.RG || '0').trim().slice(0, 30);
    const cnh = String(req.body.CNH || '0').trim().slice(0, 30);
    const validadeCnh = String(req.body.ValidadeCNH || '0').trim().slice(0, 30);
    const categoriaCnh = String(req.body.CategoriaCNH || '0').trim().slice(0, 10);
    if (isNaN(codigoOriginal) || !tipoPessoaOriginal) {
        return res.status(400).json({ sucesso: false, erro: 'CodigoOriginal e TipoPessoaOriginal são obrigatórios.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        if (!req.auth?.isSuperAdmin && situacao.toUpperCase() === 'ATIVO') {
            const prevRes = await pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .input('codigoOriginal', database_1.sql.Int, codigoOriginal)
                .input('tipoPessoaOriginal', database_1.sql.VarChar(10), tipoPessoaOriginal)
                .query(`SELECT TOP 1 Situacao, TipoPessoa FROM startapp_magicroute..Usuarios WHERE IDEmpresa = @idEmpresa AND Codigo = @codigoOriginal AND TipoPessoa = @tipoPessoaOriginal`);
            const prevRow = prevRes.recordset[0];
            const eraAtivo = prevRow && ['ATIVO', 'A', ''].includes(String(prevRow.Situacao || 'Ativo').trim().toUpperCase());
            const prevTp = String(prevRow?.TipoPessoa || '').toUpperCase();
            const novoTp = tipoPessoa.toUpperCase();
            const precisaChecarMot = (novoTp === 'M' || novoTp === 'A/M') && (!eraAtivo || !(prevTp === 'M' || prevTp === 'A/M'));
            const precisaChecarAdm = (novoTp === 'A' || novoTp === 'A/M') && (!eraAtivo || !(prevTp === 'A' || prevTp === 'A/M'));
            if (precisaChecarMot) {
                const limMot = await (0, subscription_service_1.verificarLimiteCadastro)(idEmpresa, 'motorista');
                if (!limMot.permitido) {
                    return res.status(403).json({ sucesso: false, codigo: 'LIMITE_PLANO', recurso: 'motorista', erro: limMot.mensagem, mensagem: limMot.mensagem });
                }
            }
            if (precisaChecarAdm) {
                const limAdm = await (0, subscription_service_1.verificarLimiteCadastro)(idEmpresa, 'admin');
                if (!limAdm.permitido) {
                    return res.status(403).json({ sucesso: false, codigo: 'LIMITE_PLANO', recurso: 'admin', erro: limAdm.mensagem, mensagem: limAdm.mensagem });
                }
            }
        }
        if (novoCodigo !== codigoOriginal || tipoPessoa !== tipoPessoaOriginal) {
            const checkResult = await pool.request()
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .input('novoCodigo', database_1.sql.Int, novoCodigo)
                .input('tipoPessoa', database_1.sql.VarChar(10), tipoPessoa)
                .query(`SELECT COUNT(*) AS Qtd FROM startapp_magicroute..Usuarios WHERE IDEmpresa = @idEmpresa AND Codigo = @novoCodigo AND TipoPessoa = @tipoPessoa`);
            if (checkResult.recordset[0].Qtd > 0) {
                return res.status(400).json({ sucesso: false, erro: 'Já existe outro usuário cadastrado com esse novo Código e Tipo de Pessoa.' });
            }
        }
        const rUp = pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigoOriginal', database_1.sql.Int, codigoOriginal)
            .input('tipoPessoaOriginal', database_1.sql.VarChar(10), tipoPessoaOriginal)
            .input('novoCodigo', database_1.sql.Int, novoCodigo)
            .input('tipoPessoa', database_1.sql.VarChar(10), tipoPessoa)
            .input('nome', database_1.sql.NVarChar(100), nome)
            .input('situacao', database_1.sql.VarChar(20), situacao)
            .input('cpf', database_1.sql.VarChar(30), cpf)
            .input('rg', database_1.sql.VarChar(30), rg)
            .input('cnh', database_1.sql.VarChar(30), cnh)
            .input('validadeCnh', database_1.sql.VarChar(30), validadeCnh)
            .input('categoriaCnh', database_1.sql.VarChar(10), categoriaCnh);
        let extraSets = '';
        if (senhaPlain.length > 0) {
            const senhaHash = await (0, auth_1.hashPassword)(senhaPlain);
            rUp.input('senha', database_1.sql.VarChar(200), senhaHash);
            extraSets += ', Senha = @senha';
        }
        if (req.body.UrlFoto !== undefined) {
            rUp.input('urlFoto', database_1.sql.NVarChar(database_1.sql.MAX), String(req.body.UrlFoto || ''));
            extraSets += ', UrlFoto = @urlFoto';
        }
        await rUp.query(`
      UPDATE startapp_magicroute..Usuarios
      SET Codigo = @novoCodigo,
          TipoPessoa = @tipoPessoa,
          Nome = @nome,
          Situacao = @situacao,
          CPF = @cpf,
          RG = @rg,
          CNH = @cnh,
          ValidadeCNH = @validadeCnh,
          CategoriaCNH = @categoriaCnh
          ${extraSets}
      WHERE IDEmpresa = @idEmpresa AND Codigo = @codigoOriginal AND TipoPessoa = @tipoPessoaOriginal
    `);
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao editar usuario:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao editar usuário.' });
    }
});
app.post('/ExcluirUsuario', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigo = Number(req.body.Codigo);
    const tipoPessoa = String(req.body.TipoPessoa || '').trim().slice(0, 10);
    if (isNaN(codigo) || !tipoPessoa) {
        return res.status(400).json({ sucesso: false, erro: 'Codigo e TipoPessoa são obrigatórios.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const refRes = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigo', database_1.sql.Int, codigo)
            .query(`SELECT COUNT(*) AS Qtd FROM startapp_magicroute..Lotes WHERE IDEmpresa = @idEmpresa AND CodigoMotorista = @codigo`);
        const qtdRotas = Number(refRes.recordset[0]?.Qtd || 0);
        if (qtdRotas > 0) {
            return res.status(400).json({
                sucesso: false,
                erro: `Não é possível excluir este usuário pois existem ${qtdRotas} rota(s) vinculada(s). Altere a situação para "Inativo" em vez de excluir.`,
            });
        }
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigo', database_1.sql.Int, codigo)
            .input('tipoPessoa', database_1.sql.VarChar(10), tipoPessoa)
            .query(`DELETE FROM startapp_magicroute..Usuarios WHERE IDEmpresa = @idEmpresa AND Codigo = @codigo AND TipoPessoa = @tipoPessoa`);
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao excluir usuario:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao excluir usuário.' });
    }
});
// ==========================================
// CRUD de Locais / Unidades de Saída
// ==========================================
app.get('/ListarLocais', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`
        SELECT CodigoLocal, NomeLocal, TipoLocal, Endereco, Bairro, Cidade, UF, CEP, Pais, Latitude, Longitude, Observacoes, Ativo, DataCriacao
        FROM startapp_magicroute..Locais
        WHERE IDEmpresa = @idEmpresa
        ORDER BY NomeLocal ASC
      `);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('Erro ao listar locais:', err?.message);
        res.status(500).json({ erro: 'Erro ao listar locais.' });
    }
});
app.post('/AdicionarLocal', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const { NomeLocal, TipoLocal, Endereco, Bairro, Cidade, UF, CEP, Pais, Latitude, Longitude, Observacoes, Ativo } = req.body;
    if (!idEmpresa || !NomeLocal) {
        return res.status(400).json({ sucesso: false, erro: 'NomeLocal é obrigatório.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const codResult = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`SELECT ISNULL(MAX(CodigoLocal), 0) + 1 AS ProximoCodigo FROM startapp_magicroute..Locais WHERE IDEmpresa = @idEmpresa`);
        const novoCodigo = codResult.recordset[0].ProximoCodigo;
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('novoCodigo', database_1.sql.Int, novoCodigo)
            .input('nomeLocal', database_1.sql.NVarChar(150), String(NomeLocal).trim())
            .input('tipoLocal', database_1.sql.NVarChar(50), String(TipoLocal || 'Empresa').trim())
            .input('endereco', database_1.sql.NVarChar(255), String(Endereco || '').trim())
            .input('bairro', database_1.sql.NVarChar(100), String(Bairro || '').trim())
            .input('cidade', database_1.sql.NVarChar(100), String(Cidade || '').trim())
            .input('uf', database_1.sql.VarChar(10), String(UF || '').trim())
            .input('cep', database_1.sql.VarChar(20), String(CEP || '').trim())
            .input('pais', database_1.sql.NVarChar(50), String(Pais || 'Brasil').trim())
            .input('lat', database_1.sql.Float, parseOptionalCoordNum(Latitude))
            .input('lng', database_1.sql.Float, parseOptionalCoordNum(Longitude))
            .input('obs', database_1.sql.NVarChar(255), String(Observacoes || '').trim())
            .input('ativo', database_1.sql.Bit, parseAtivoFlag(Ativo))
            .input('usuarioCriacao', database_1.sql.NVarChar(100), req.auth?.nomeUsuario || String(req.body.UsuarioCriacao || ''))
            .query(`
        INSERT INTO startapp_magicroute..Locais (IDEmpresa, CodigoLocal, NomeLocal, TipoLocal, Endereco, Bairro, Cidade, UF, CEP, Pais, Latitude, Longitude, Observacoes, Ativo, DataCriacao, UsuarioCriacao)
        VALUES (@idEmpresa, @novoCodigo, @nomeLocal, @tipoLocal, @endereco, @bairro, @cidade, @uf, @cep, @pais, @lat, @lng, @obs, @ativo, GETDATE(), @usuarioCriacao)
      `);
        res.json({ sucesso: true, CodigoLocal: novoCodigo });
    }
    catch (err) {
        console.error('Erro ao adicionar local:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao adicionar local.' });
    }
});
app.post('/EditarLocal', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigoLocal = Number(req.body.CodigoLocal);
    const { NomeLocal, TipoLocal, Endereco, Bairro, Cidade, UF, CEP, Pais, Latitude, Longitude, Observacoes, Ativo } = req.body;
    if (!idEmpresa || !codigoLocal || isNaN(codigoLocal)) {
        return res.status(400).json({ sucesso: false, erro: 'CodigoLocal é obrigatório.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigoLocal', database_1.sql.Int, codigoLocal)
            .input('nomeLocal', database_1.sql.NVarChar(150), String(NomeLocal || '').trim())
            .input('tipoLocal', database_1.sql.NVarChar(50), String(TipoLocal || 'Empresa').trim())
            .input('endereco', database_1.sql.NVarChar(255), String(Endereco || '').trim())
            .input('bairro', database_1.sql.NVarChar(100), String(Bairro || '').trim())
            .input('cidade', database_1.sql.NVarChar(100), String(Cidade || '').trim())
            .input('uf', database_1.sql.VarChar(10), String(UF || '').trim())
            .input('cep', database_1.sql.VarChar(20), String(CEP || '').trim())
            .input('pais', database_1.sql.NVarChar(50), String(Pais || 'Brasil').trim())
            .input('lat', database_1.sql.Float, parseOptionalCoordNum(Latitude))
            .input('lng', database_1.sql.Float, parseOptionalCoordNum(Longitude))
            .input('obs', database_1.sql.NVarChar(255), String(Observacoes || '').trim())
            .input('ativo', database_1.sql.Bit, parseAtivoFlag(Ativo))
            .query(`
        UPDATE startapp_magicroute..Locais SET
          NomeLocal = @nomeLocal,
          TipoLocal = @tipoLocal,
          Endereco = @endereco,
          Bairro = @bairro,
          Cidade = @cidade,
          UF = @uf,
          CEP = @cep,
          Pais = @pais,
          Latitude = @lat,
          Longitude = @lng,
          Observacoes = @obs,
          Ativo = @ativo
        WHERE IDEmpresa = @idEmpresa AND CodigoLocal = @codigoLocal
      `);
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao editar local:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao editar local.' });
    }
});
app.post('/ExcluirLocal', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigoLocal = Number(req.body.CodigoLocal);
    if (!idEmpresa || !codigoLocal || isNaN(codigoLocal)) {
        return res.status(400).json({ sucesso: false, erro: 'CodigoLocal é obrigatório.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const refRes = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigoLocal', database_1.sql.Int, codigoLocal)
            .query(`
        SELECT COUNT(*) AS Qtd
        FROM startapp_magicroute..Lotes
        WHERE IDEmpresa = @idEmpresa AND (CodigoLocalSaida = @codigoLocal OR CodigoLocalChegada = @codigoLocal)
      `);
        const qtdRotas = Number(refRes.recordset[0]?.Qtd || 0);
        if (qtdRotas > 0) {
            return res.status(400).json({
                sucesso: false,
                erro: `Não é possível excluir este local pois existem ${qtdRotas} rota(s) vinculada(s). Desmarque "Local ativo" em vez de excluir.`,
            });
        }
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigoLocal', database_1.sql.Int, codigoLocal)
            .query(`DELETE FROM startapp_magicroute..Locais WHERE IDEmpresa = @idEmpresa AND CodigoLocal = @codigoLocal`);
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('Erro ao excluir local:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao excluir local.' });
    }
});
// ==========================================
// Motoristas e Veículos
// ==========================================
app.get('/ListarMotoristas', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`
        SELECT DISTINCT Codigo, Nome, TipoPessoa, Situacao
        FROM startapp_magicroute..Usuarios
        WHERE IDEmpresa = @idEmpresa
          AND TipoPessoa IN ('M', 'A/M')
          AND (Situacao IS NULL OR Situacao = 'Ativo' OR Situacao = 'A')
        ORDER BY Nome ASC
      `);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('Erro ao listar motoristas:', err?.message);
        res.status(500).json({ erro: 'Erro ao listar motoristas.' });
    }
});
app.get('/ListarVeiculos', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`
        SELECT CodigoVeiculo, Veiculo, TipoCombustivel, PlacaEntrega, UrlVeiculo
        FROM startapp_magicroute..Veiculos
        WHERE IdEmpresa = @idEmpresa
        ORDER BY Veiculo ASC
      `);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('Erro ao listar veiculos:', err?.message);
        res.status(500).json({ erro: 'Erro ao listar veículos.' });
    }
});
app.post('/AdicionarVeiculo', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const veiculo = String(req.body.Veiculo || '').trim().slice(0, 100);
    if (!veiculo)
        return res.status(400).json({ sucesso: false, erro: 'Descrição do veículo é obrigatória.' });
    const tipoCombustivel = String(req.body.TipoCombustivel || 'Flex').trim().slice(0, 50);
    const placaEntrega = String(req.body.PlacaEntrega || '').trim().slice(0, 50);
    const urlVeiculo = String(req.body.UrlVeiculo || '');
    try {
        if (!req.auth?.isSuperAdmin) {
            const limVei = await (0, subscription_service_1.verificarLimiteCadastro)(idEmpresa, 'veiculo');
            if (!limVei.permitido) {
                return res.status(403).json({
                    sucesso: false,
                    codigo: 'LIMITE_PLANO',
                    recurso: 'veiculo',
                    erro: limVei.mensagem,
                    mensagem: limVei.mensagem,
                });
            }
        }
        const pool = await (0, database_1.getPool)();
        const nextCodeResult = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`SELECT ISNULL(MAX(CodigoVeiculo), 0) + 1 AS NextCode FROM startapp_magicroute..Veiculos WHERE IdEmpresa = @idEmpresa`);
        const nextCode = nextCodeResult.recordset[0].NextCode || 1;
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('nextCode', database_1.sql.Int, nextCode)
            .input('veiculo', database_1.sql.NVarChar(100), veiculo)
            .input('tipoCombustivel', database_1.sql.NVarChar(50), tipoCombustivel)
            .input('placaEntrega', database_1.sql.NVarChar(50), placaEntrega)
            .input('urlVeiculo', database_1.sql.NVarChar(database_1.sql.MAX), urlVeiculo)
            .query(`
        INSERT INTO startapp_magicroute..Veiculos (IdEmpresa, CodigoVeiculo, Veiculo, TipoCombustivel, PlacaEntrega, UrlVeiculo)
        VALUES (@idEmpresa, @nextCode, @veiculo, @tipoCombustivel, @placaEntrega, @urlVeiculo)
      `);
        res.json({ sucesso: true, mensagem: 'Veículo adicionado com sucesso.' });
    }
    catch (err) {
        console.error('Erro ao adicionar veículo:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao adicionar veículo.' });
    }
});
app.post('/EditarVeiculo', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigoVeiculo = Number(req.body.CodigoVeiculo);
    const veiculo = String(req.body.Veiculo || '').trim().slice(0, 100);
    if (isNaN(codigoVeiculo) || !veiculo) {
        return res.status(400).json({ sucesso: false, erro: 'CodigoVeiculo e Veiculo são obrigatórios.' });
    }
    const tipoCombustivel = String(req.body.TipoCombustivel || 'Flex').trim().slice(0, 50);
    const placaEntrega = String(req.body.PlacaEntrega || '').trim().slice(0, 50);
    const urlVeiculo = String(req.body.UrlVeiculo || '');
    try {
        const pool = await (0, database_1.getPool)();
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigoVeiculo', database_1.sql.Int, codigoVeiculo)
            .input('veiculo', database_1.sql.NVarChar(100), veiculo)
            .input('tipoCombustivel', database_1.sql.NVarChar(50), tipoCombustivel)
            .input('placaEntrega', database_1.sql.NVarChar(50), placaEntrega)
            .input('urlVeiculo', database_1.sql.NVarChar(database_1.sql.MAX), urlVeiculo)
            .query(`
        UPDATE startapp_magicroute..Veiculos
        SET Veiculo = @veiculo,
            TipoCombustivel = @tipoCombustivel,
            PlacaEntrega = @placaEntrega,
            UrlVeiculo = @urlVeiculo
        WHERE IdEmpresa = @idEmpresa AND CodigoVeiculo = @codigoVeiculo
      `);
        res.json({ sucesso: true, mensagem: 'Veículo atualizado com sucesso.' });
    }
    catch (err) {
        console.error('Erro ao editar veículo:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao editar veículo.' });
    }
});
app.post('/ExcluirVeiculo', auth_1.requireAdmin, async (req, res) => {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const codigoVeiculo = Number(req.body.CodigoVeiculo);
    if (isNaN(codigoVeiculo)) {
        return res.status(400).json({ sucesso: false, erro: 'CodigoVeiculo inválido.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const refRes = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigoVeiculo', database_1.sql.Int, codigoVeiculo)
            .query(`SELECT COUNT(*) AS Qtd FROM startapp_magicroute..Lotes WHERE IDEmpresa = @idEmpresa AND CodigoVeiculo = @codigoVeiculo`);
        const qtdRotas = Number(refRes.recordset[0]?.Qtd || 0);
        if (qtdRotas > 0) {
            return res.status(400).json({
                sucesso: false,
                erro: `Não é possível excluir este veículo pois existem ${qtdRotas} rota(s) vinculada(s) no histórico.`,
            });
        }
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigoVeiculo', database_1.sql.Int, codigoVeiculo)
            .query(`DELETE FROM startapp_magicroute..Veiculos WHERE IdEmpresa = @idEmpresa AND CodigoVeiculo = @codigoVeiculo`);
        res.json({ sucesso: true, mensagem: 'Veículo excluído com sucesso.' });
    }
    catch (err) {
        console.error('Erro ao excluir veículo:', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao excluir veículo.' });
    }
});
// ==========================================
// Iniciar servidor
// ==========================================
async function startServer() {
    try {
        const pool = await (0, database_1.getPool)();
        // Migração automática de segurança: ampliar Usuarios.Senha para VARCHAR(200) (hash bcrypt)
        await (0, auth_1.ensureSecuritySchema)();
        // Migração automática de planos, assinaturas e pagamentos InfinitePay
        try {
            await (0, subscription_service_1.ensureSubscriptionSchema)();
        }
        catch (subMigErr) {
            console.error('⚠️ Falha ao verificar/criar tabelas de assinaturas:', subMigErr);
        }
        // Migração de banco: adicionar coluna PermiteMotoristaRoteirizar se não existir
        try {
            await pool.request().query(`
        IF NOT EXISTS (
            SELECT * FROM sys.columns
            WHERE object_id = OBJECT_ID('startapp_magicroute..Empresas')
              AND name = 'PermiteMotoristaRoteirizar'
        )
        BEGIN
            ALTER TABLE startapp_magicroute..Empresas ADD PermiteMotoristaRoteirizar BIT NOT NULL DEFAULT 0;
        END
      `);
            console.log('✅ Migração de banco: Coluna PermiteMotoristaRoteirizar verificada/criada.');
        }
        catch (migErr) {
            console.error('⚠️ Falha ao verificar/adicionar coluna PermiteMotoristaRoteirizar:', migErr);
        }
        // Migração de banco: adicionar coluna LiberadoInicio em Lotes se não existir
        try {
            await pool.request().query(`
        IF NOT EXISTS (
            SELECT * FROM sys.columns
            WHERE object_id = OBJECT_ID('startapp_magicroute..Lotes')
              AND name = 'LiberadoInicio'
        )
        BEGIN
            ALTER TABLE startapp_magicroute..Lotes ADD LiberadoInicio BIT NOT NULL DEFAULT 0;

            -- Preservar visibilidade de lotes já concluídos ou com entregas em andamento (EXEC evita erro de compilação do batch no SQL Server)
            EXEC(N'
              UPDATE lot
              SET LiberadoInicio = 1
              FROM startapp_magicroute..Lotes lot
              WHERE UPPER(LTRIM(RTRIM(ISNULL(lot.Situacao, '''')))) IN (''CONCLUIDO'', ''CONCLUÍDO'', ''FINALIZADO'', ''FINALIZADA'')
                 OR EXISTS (
                     SELECT 1 FROM startapp_magicroute..LotesEntregas le
                     WHERE le.IDEmpresa = lot.IDEmpresa
                       AND le.IDLote = lot.IDLote
                       AND UPPER(LTRIM(RTRIM(ISNULL(le.StatusEntrega, '''')))) IN (
                           ''EM TRANSPORTE'', ''EM_ROTA'', ''EM ROTA'', ''EM PROGRESSO'', ''EM ANDAMENTO''
                       )
                 );
            ');
        END
      `);
            console.log('✅ Migração de banco: Coluna Lotes.LiberadoInicio verificada/criada.');
        }
        catch (libMigErr) {
            console.error('⚠️ Falha ao verificar/adicionar coluna Lotes.LiberadoInicio:', libMigErr);
        }
        // Migração de banco: criar tabela LotesPausas e índice IX_LotesPausas_Empresa_Lote
        try {
            await pool.request().query(`
        IF OBJECT_ID('startapp_magicroute..LotesPausas', 'U') IS NULL
        BEGIN
            CREATE TABLE startapp_magicroute..LotesPausas (
                ID INT IDENTITY(1,1) PRIMARY KEY,
                IDEmpresa INT NOT NULL,
                IDLote INT NOT NULL,
                CodigoMotorista INT NOT NULL,
                NomeMotorista NVARCHAR(150) NULL,
                Motivo NVARCHAR(60) NOT NULL,
                Descricao NVARCHAR(500) NULL,
                DataHoraInicio DATETIME NOT NULL DEFAULT GETDATE(),
                DataHoraFim DATETIME NULL,
                DuracaoMinutos INT NULL,
                Latitude FLOAT NULL,
                Longitude FLOAT NULL
            );
        END;

        IF NOT EXISTS (
            SELECT 1 FROM startapp_magicroute.sys.indexes
            WHERE name = 'IX_LotesPausas_Empresa_Lote'
              AND object_id = OBJECT_ID('startapp_magicroute..LotesPausas')
        )
        BEGIN
            CREATE INDEX IX_LotesPausas_Empresa_Lote
            ON startapp_magicroute..LotesPausas (IDEmpresa, IDLote, DataHoraInicio);
        END;
      `);
            console.log('✅ Migração de banco: Tabela LotesPausas e índice IX_LotesPausas_Empresa_Lote verificados/criados.');
        }
        catch (pausaMigErr) {
            console.error('⚠️ Falha ao verificar/criar tabela LotesPausas:', pausaMigErr);
        }
        app.listen(PORT, () => {
            console.log(`🚀 MagicRoute API (JWT + Bcrypt + Parametrizada) rodando na porta ${PORT}`);
        });
    }
    catch (error) {
        console.error('❌ Erro ao iniciar servidor:', error);
        app.listen(PORT, () => {
            console.log(`⚠️  MagicRoute API rodando SEM banco na porta ${PORT}`);
        });
    }
}
startServer();
//# sourceMappingURL=index.js.map