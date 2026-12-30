import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import { getPool, sql } from '../config/database';
import { isUserSuperAdmin } from '../services/subscription.service';

export interface AuthPayload {
  idEmpresa: number;
  codigo: number;
  nomeUsuario: string;
  tipoPessoa: string; // 'A' | 'M' | 'A/M'
  tipoPessoaAtivo: 'Administrador' | 'Motorista';
  isSuperAdmin?: boolean;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthPayload;
    }
  }
}

const BCRYPT_ROUNDS = 10;

function getJwtSecret(): string {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16) {
    return process.env.JWT_SECRET.trim();
  }
  const seed = `${process.env.DB_PASSWORD || 'dev-only'}:${process.env.GOOGLE_MAPS_API_KEY || ''}:magicroute-jwt-v1`;
  return crypto.createHash('sha256').update(seed).digest('hex');
}

export function isBcryptHash(val?: string | null): boolean {
  return typeof val === 'string' && /^\$2[aby]\$\d{2}\$.{53}$/.test(val);
}

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(String(plain), BCRYPT_ROUNDS);
}

function safeTimingEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function verifyAndUpgradePassword(
  plain: string,
  stored: string,
  idEmpresa: number,
  codigo: number
): Promise<boolean> {
  if (!stored) return false;
  if (isBcryptHash(stored)) {
    return bcrypt.compare(plain, stored);
  }
  // Retrocompatibilidade segura: valida senha legada uma única vez e já migra para bcrypt
  const ok = safeTimingEqual(plain, stored);
  if (ok) {
    try {
      const hashed = await hashPassword(plain);
      const pool = await getPool();
      await pool.request()
        .input('hash', sql.VarChar(200), hashed)
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('codigo', sql.Int, codigo)
        .query(`
          UPDATE startapp_magicroute..Usuarios
          SET Senha = @hash
          WHERE IDEmpresa = @idEmpresa AND Codigo = @codigo
        `);
    } catch (err: any) {
      console.warn('[AUTH] Aviso ao migrar senha para bcrypt:', err?.message);
    }
  }
  return ok;
}

export async function ensureSecuritySchema(): Promise<void> {
  try {
    const pool = await getPool();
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
  } catch (err: any) {
    console.warn('[SCHEMA] Aviso ao verificar coluna Usuarios.Senha:', err?.message);
  }
}

export function signAuthToken(payload: AuthPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '24h' });
}

export function verifyAuthToken(token: string): AuthPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret()) as AuthPayload;
    if (!decoded || !decoded.idEmpresa || !decoded.codigo) return null;
    return decoded;
  } catch {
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
  '/api/auth/cadastrar-empresa',
  '/api/auth/empresa',
  '/api/auth/login-motorista',
  '/api/pagamentos/webhook/infinitepay',
]);

/**
 * Middleware global de autenticação JWT + isolamento multi-tenant (enforceTenant).
 * Deriva idEmpresa e perfil exclusivamente do token assinado — nunca confia no cliente.
 */
export function jwtAuthMiddleware(req: Request, res: Response, next: NextFunction): void {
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
    if ('IdEmpresa' in req.query) req.query.IdEmpresa = empStr;
    if ('idEmpresa' in req.query) req.query.idEmpresa = empStr;
    if ('IDEmpresa' in req.query) req.query.IDEmpresa = empStr;
  }
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    if ('IdEmpresa' in req.body) req.body.IdEmpresa = payload.idEmpresa;
    if ('idEmpresa' in req.body) req.body.idEmpresa = payload.idEmpresa;
    if ('IDEmpresa' in req.body) req.body.IDEmpresa = payload.idEmpresa;
  }

  next();
}

/**
 * Middleware RBAC para rotas administrativas (aceita apenas perfil 'A' ou 'A/M').
 */
export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const tp = String(req.auth?.tipoPessoa || '').toUpperCase();
  if (tp === 'A' || tp === 'A/M') {
    next();
    return;
  }
  res.status(403).json({ mensagem: 'Acesso restrito a administradores.' });
}

const SUPER_ADMIN_CACHE_TTL_MS = 30 * 1000;
const superAdminCache = new Map<string, { ok: boolean; expiresAt: number }>();

/**
 * Middleware RBAC para rotas do Painel Master (Super Admin).
 * Revalida no banco (cache curto de 30s) que o usuário continua ativo e com privilégio Super Admin.
 */
export async function requireSuperAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.auth || req.auth.isSuperAdmin !== true) {
    res.status(403).json({ mensagem: 'Acesso restrito ao Painel Master (Super Admin).' });
    return;
  }

  const idEmpresa = Number(req.auth.idEmpresa);
  const codigo = Number(req.auth.codigo);
  const tipoPessoa = String(req.auth.tipoPessoa || '').trim().toUpperCase();
  if (!idEmpresa || isNaN(idEmpresa) || !codigo || isNaN(codigo) || !tipoPessoa) {
    res.status(403).json({ mensagem: 'Acesso restrito ao Painel Master (Super Admin).' });
    return;
  }

  const cacheKey = `${idEmpresa}:${codigo}:${tipoPessoa}`;
  const now = Date.now();
  const cached = superAdminCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    if (cached.ok) {
      next();
      return;
    }
    res.status(403).json({ mensagem: 'Privilégio de Super Admin revogado ou usuário inativo.' });
    return;
  }

  try {
    const pool = await getPool();
    const result = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('codigo', sql.Int, codigo)
      .input('tipoPessoa', sql.VarChar(10), tipoPessoa)
      .query(`
        SELECT TOP 1 TipoPessoa, Situacao, ISNULL(IsSuperAdmin, 0) AS IsSuperAdmin
        FROM startapp_magicroute..Usuarios
        WHERE IDEmpresa = @idEmpresa
          AND Codigo = @codigo
          AND UPPER(LTRIM(RTRIM(TipoPessoa))) = @tipoPessoa
        ORDER BY ISNULL(IsSuperAdmin, 0) DESC
      `);

    if (result.recordset.length === 0) {
      superAdminCache.set(cacheKey, { ok: false, expiresAt: now + SUPER_ADMIN_CACHE_TTL_MS });
      res.status(403).json({ mensagem: 'Usuário não encontrado ou sem privilégio de Super Admin.' });
      return;
    }

    const row = result.recordset[0];
    const situacao = String(row.Situacao || 'Ativo').trim().toUpperCase();
    const ativo = ['ATIVO', 'A', ''].includes(situacao);
    const stillSuper = ativo && isUserSuperAdmin(idEmpresa, codigo, String(row.TipoPessoa || ''), row.IsSuperAdmin);

    superAdminCache.set(cacheKey, { ok: stillSuper, expiresAt: now + SUPER_ADMIN_CACHE_TTL_MS });

    if (stillSuper) {
      next();
      return;
    }

    res.status(403).json({ mensagem: 'Privilégio de Super Admin revogado ou usuário inativo.' });
  } catch (err: any) {
    console.error('[AUTH requireSuperAdmin] Falha ao revalidar Super Admin:', err?.message);
    res.status(503).json({ mensagem: 'Não foi possível validar privilégio de Super Admin no momento.' });
  }
}

// Mantém export legado para compatibilidade de imports
export const apiKeyAuth = jwtAuthMiddleware;
