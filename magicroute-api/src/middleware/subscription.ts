import { Request, Response, NextFunction } from 'express';
import { obterResumoAssinaturaEmpresa, ResumoAssinatura } from '../services/subscription.service';

interface CacheEntry {
  resumo: ResumoAssinatura;
  expiresAt: number;
}

const CACHE_TTL_MS = 15 * 1000;
const assinaturaCache = new Map<number, CacheEntry>();

export function invalidarCacheAssinatura(idEmpresa?: number): void {
  if (idEmpresa === undefined) {
    assinaturaCache.clear();
    return;
  }
  assinaturaCache.delete(Number(idEmpresa));
}

async function getResumoCached(idEmpresa: number): Promise<ResumoAssinatura> {
  const now = Date.now();
  const cached = assinaturaCache.get(idEmpresa);
  if (cached && cached.expiresAt > now) {
    return cached.resumo;
  }
  const resumo = await obterResumoAssinaturaEmpresa(idEmpresa);
  assinaturaCache.set(idEmpresa, { resumo, expiresAt: now + CACHE_TTL_MS });
  return resumo;
}

const EXEMPT_PREFIXES = [
  '/api/auth',
  '/api/pagamentos',
  '/api/health',
  '/UrlCliente',
  '/Inicio',
  '/empresa',
];

function isPathExempt(path: string): boolean {
  if (path === '/') return true;
  return EXEMPT_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
}

/**
 * Middleware global de bloqueio imediato quando a assinatura da empresa está vencida,
 * congelada ou cancelada.
 * - Sempre libera rotas públicas, autenticação, telas de assinatura/pagamento e Painel Master.
 * - Nunca bloqueia usuários Super Admin ou empresas com CortesiaVitalicia = 1.
 */
export async function requireActiveSubscription(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (req.method === 'OPTIONS' || !req.auth || isPathExempt(req.path)) {
    next();
    return;
  }

  // Super Admin nunca fica bloqueado para sempre poder operar o Painel Master
  if (req.auth.isSuperAdmin === true) {
    next();
    return;
  }

  const idEmpresa = Number(req.auth.idEmpresa);
  if (!idEmpresa || isNaN(idEmpresa)) {
    next();
    return;
  }

  try {
    const resumo = await getResumoCached(idEmpresa);
    if (resumo.bloqueada) {
      res.status(402).json({
        sucesso: false,
        codigo: 'ASSINATURA_VENCIDA',
        status: resumo.statusEfetivo,
        dataVencimento: resumo.dataVencimento,
        mensagem:
          resumo.motivoBloqueio ||
          'Sua assinatura venceu. Renove em Planos e Assinatura para continuar usando o MagicRoute.',
      });
      return;
    }

    // Se for sessão de Motorista e o plano da empresa não libera acesso ao App (ex.: Essencial / Bronze)
    const isMotoristaSessao =
      req.auth.tipoPessoaAtivo === 'Motorista' || String(req.auth.tipoPessoa || '').toUpperCase() === 'M';
    if (isMotoristaSessao && !resumo.cortesiaVitalicia && !resumo.plano.PermiteAcessoApp) {
      res.status(403).json({
        sucesso: false,
        codigo: 'LIMITE_PLANO',
        recurso: 'acesso_app',
        mensagem:
          'O acesso ao aplicativo do motorista está disponível a partir do plano Prata. Solicite ao administrador da sua empresa o upgrade.',
      });
      return;
    }

    next();
  } catch (err: any) {
    console.error('[SUBSCRIPTION MIDDLEWARE] Falha ao validar assinatura:', err?.message);
    // Fail-open em erro transitório de rede/SQL para não travar operação por instabilidade pontual
    next();
  }
}
