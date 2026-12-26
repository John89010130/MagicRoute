"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.apiKeyAuth = void 0;
exports.isBcryptHash = isBcryptHash;
exports.hashPassword = hashPassword;
exports.verifyAndUpgradePassword = verifyAndUpgradePassword;
exports.ensureSecuritySchema = ensureSecuritySchema;
exports.signAuthToken = signAuthToken;
exports.verifyAuthToken = verifyAuthToken;
exports.jwtAuthMiddleware = jwtAuthMiddleware;
exports.requireAdmin = requireAdmin;
exports.requireSuperAdmin = requireSuperAdmin;
const crypto_1 = __importDefault(require("crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const database_1 = require("../config/database");
const BCRYPT_ROUNDS = 10;
function getJwtSecret() {
    if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
        return process.env.JWT_SECRET.trim();
    }
    const seed = `${process.env.DB_PASSWORD || 'dev-only'}:${process.env.GOOGLE_MAPS_API_KEY || ''}:magicroute-jwt-v1`;
    return crypto_1.default.createHash('sha256').update(seed).digest('hex');
}
function isBcryptHash(val) {
    return typeof val === 'string' && /^\$2[aby]\$\d{2}\$.{53}$/.test(val);
}
async function hashPassword(plain) {
    return bcryptjs_1.default.hash(String(plain), BCRYPT_ROUNDS);
}
function safeTimingEqual(a, b) {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length)
        return false;
    return crypto_1.default.timingSafeEqual(bufA, bufB);
}
async function verifyAndUpgradePassword(plain, stored, idEmpresa, codigo) {
    if (!stored)
        return false;
    if (isBcryptHash(stored)) {
        return bcryptjs_1.default.compare(plain, stored);
    }
    // Retrocompatibilidade segura: valida senha legada uma única vez e já migra para bcrypt
    const ok = safeTimingEqual(plain, stored);
    if (ok) {
        try {
            const hashed = await hashPassword(plain);
            const pool = await (0, database_1.getPool)();
            await pool.request()
                .input('hash', database_1.sql.VarChar(200), hashed)
                .input('idEmpresa', database_1.sql.Int, idEmpresa)
                .input('codigo', database_1.sql.Int, codigo)
                .query(`
          UPDATE startapp_magicroute..Usuarios
          SET Senha = @hash
          WHERE IDEmpresa = @idEmpresa AND Codigo = @codigo
        `);
        }
        catch (err) {
            console.warn('[AUTH] Aviso ao migrar senha para bcrypt:', err?.message);
        }
    }
    return ok;
}
async function ensureSecuritySchema() {
    try {
        const pool = await (0, database_1.getPool)();
        await pool.request().query(`
      IF EXISTS (
        SELECT 1
        FROM startapp_magicroute.INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_NAME = 'Usuarios'
          AND COLUMN_NAME = 'Senha'
          AND (CHARACTER_MAXIMUM_LENGTH IS NOT NULL AND CHARACTER_MAXIMUM_LENGTH <> -1 AND CHARACTER_MAXIMUM_LENGTH < 100)
      )
      BEGIN
        ALTER TABLE startapp_magicroute..Usuarios ALTER COLUMN Senha VARCHAR(200) NULL;
      END
    `);
    }
    catch (err) {
        console.warn('[SCHEMA] Aviso ao verificar coluna Usuarios.Senha:', err?.message);
    }
}
function signAuthToken(payload) {
    return jsonwebtoken_1.default.sign(payload, getJwtSecret(), { expiresIn: '24h' });
}
function verifyAuthToken(token) {
    try {
        const decoded = jsonwebtoken_1.default.verify(token, getJwtSecret());
        if (!decoded || !decoded.idEmpresa || !decoded.codigo)
            return null;
        return decoded;
    }
    catch {
        return null;
    }
}
const PUBLIC_PATHS = new Set([
    '/',
    '/Inicio',
    '/api/health',
    '/UrlCliente',
    '/api/auth/url-cliente',
    '/api/auth/login',
    '/api/auth/empresa',
    '/api/auth/login-motorista',
    '/api/pagamentos/webhook/infinitepay',
]);
/**
 * Middleware global de autenticação JWT + isolamento multi-tenant (enforceTenant).
 * Deriva idEmpresa e perfil exclusivamente do token assinado — nunca confia no cliente.
 */
function jwtAuthMiddleware(req, res, next) {
    if (req.method === 'OPTIONS') {
        next();
        return;
    }
    if (PUBLIC_PATHS.has(req.path)) {
        next();
        return;
    }
    const authHeader = String(req.headers.authorization || '');
    if (!authHeader.startsWith('Bearer ')) {
        res.status(401).json({ mensagem: 'Sessão não autenticada. Faça login novamente.' });
        return;
    }
    const token = authHeader.slice(7).trim();
    const payload = verifyAuthToken(token);
    if (!payload) {
        res.status(401).json({ mensagem: 'Sessão expirada ou inválida. Faça login novamente.' });
        return;
    }
    req.auth = payload;
    // Enforce Tenant: força IdEmpresa do token em query e body (bloqueia IDOR entre empresas)
    const empStr = String(payload.idEmpresa);
    if (req.query) {
        if ('IdEmpresa' in req.query)
            req.query.IdEmpresa = empStr;
        if ('idEmpresa' in req.query)
            req.query.idEmpresa = empStr;
        if ('IDEmpresa' in req.query)
            req.query.IDEmpresa = empStr;
    }
    if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
        if ('IdEmpresa' in req.body)
            req.body.IdEmpresa = payload.idEmpresa;
        if ('idEmpresa' in req.body)
            req.body.idEmpresa = payload.idEmpresa;
        if ('IDEmpresa' in req.body)
            req.body.IDEmpresa = payload.idEmpresa;
    }
    next();
}
/**
 * Middleware RBAC para rotas administrativas (aceita apenas perfil 'A' ou 'A/M').
 */
function requireAdmin(req, res, next) {
    const tp = String(req.auth?.tipoPessoa || '').toUpperCase();
    if (tp === 'A' || tp === 'A/M') {
        next();
        return;
    }
    res.status(403).json({ mensagem: 'Acesso restrito a administradores.' });
}
/**
 * Middleware RBAC para rotas do Painel Master (Super Admin).
 */
function requireSuperAdmin(req, res, next) {
    if (req.auth?.isSuperAdmin === true) {
        next();
        return;
    }
    res.status(403).json({ mensagem: 'Acesso restrito ao Painel Master (Super Admin).' });
}
// Mantém export legado para compatibilidade de imports
exports.apiKeyAuth = jwtAuthMiddleware;
//# sourceMappingURL=auth.js.map