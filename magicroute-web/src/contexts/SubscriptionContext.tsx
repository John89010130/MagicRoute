import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { buscarMinhaAssinatura } from '../services/api';

export interface PlanoAssinatura {
  CodigoPlano: string;
  NomeExibicao: string;
  Descricao: string;
  Ordem: number;
  PrecoCentavos: number;
  MaxMotoristas: number; // -1 = ilimitado
  MaxAdmins: number; // -1 = ilimitado
  MaxVeiculos: number; // -1 = ilimitado
  MaxRotasMes: number; // -1 = ilimitado
  PermiteRoteirizacao: boolean;
  PermiteGpsAoVivo: boolean;
  PermiteImportacaoExcel: boolean;
  PermiteAcessoApp: boolean;
  PermiteIntegracaoApi: boolean;
  MaxCnpjsAdicionais: number;
  Destaque: boolean;
  Ativo: boolean;
}

export interface UsoEmpresa {
  motoristasAtivos: number;
  adminsAtivos: number;
  veiculos: number;
  rotasMes: number;
}

export interface AssinaturaData {
  idEmpresa: number;
  codigoPlano: string;
  status: string;
  statusEfetivo: string;
  dataInicio: string;
  dataVencimento: string;
  cortesiaVitalicia: boolean;
  observacoesAdmin: string;
  ultimaRenovacaoEm: string | null;
  diasRestantes: number;
  avisoVencimento: boolean;
  bloqueada: boolean;
  motivoBloqueio: string | null;
  diasAvisoConfig: number;
  whatsappSuporte: string;
  idEmpresaTitular?: number | null;
  ehEmpresaVinculada?: boolean;
  titularGrupo?: { idEmpresa: number; nomeEmpresa: string; cnpj: string } | null;
  cnpjsVinculadosAtivos?: number;
  isSuperAdmin: boolean;
  infinitePayConfigurado: boolean;
  plano: PlanoAssinatura;
  uso: UsoEmpresa;
  planos: PlanoAssinatura[];
}

export type RecursoPlano =
  | 'roteirizacao'
  | 'gps_ao_vivo'
  | 'importacao_excel'
  | 'acesso_app'
  | 'integracao_api';

export function isLimitUnlimited(limit: number | null | undefined): boolean {
  return limit === null || limit === undefined || Number(limit) < 0;
}

export function formatarCentavos(centavos: number | null | undefined): string {
  const valor = Number(centavos || 0) / 100;
  return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

interface SubscriptionContextType {
  assinatura: AssinaturaData | null;
  planos: PlanoAssinatura[];
  loading: boolean;
  initialized: boolean;
  erro: string | null;
  isSuperAdmin: boolean;
  bloqueada: boolean;
  avisoVencimento: boolean;
  refreshSubscription: () => Promise<void>;
  podeUsar: (recurso: RecursoPlano) => boolean;
}

const SubscriptionContext = createContext<SubscriptionContextType | null>(null);

export function SubscriptionProvider({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuth();
  const sessionKey = isAuthenticated && user?.token ? `${user.idEmpresa}:${user.codigo}` : '';
  const [assinatura, setAssinatura] = useState<AssinaturaData | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(sessionKey));
  const [loadedSessionKey, setLoadedSessionKey] = useState<string>('');
  const [erro, setErro] = useState<string | null>(null);
  const fetchVersionRef = useRef(0);
  const debounceRef = useRef<number | null>(null);

  const initialized = !sessionKey || loadedSessionKey === sessionKey;

  const refreshSubscription = useCallback(async () => {
    if (!isAuthenticated || !user?.token) {
      setAssinatura(null);
      setErro(null);
      setLoading(false);
      setLoadedSessionKey('');
      return;
    }

    const currentKey = `${user.idEmpresa}:${user.codigo}`;
    const version = ++fetchVersionRef.current;
    setLoading(true);
    setErro(null);
    try {
      const data = await buscarMinhaAssinatura();
      if (version === fetchVersionRef.current && data) {
        setAssinatura(data);
      }
    } catch (err: any) {
      console.warn('[SubscriptionContext] Erro ao consultar assinatura:', err);
      if (version === fetchVersionRef.current) {
        setErro(err?.message || 'Não foi possível carregar os planos e a assinatura.');
      }
    } finally {
      if (version === fetchVersionRef.current) {
        setLoading(false);
        setLoadedSessionKey(currentKey);
      }
    }
  }, [isAuthenticated, user?.token, user?.idEmpresa, user?.codigo]);

  useEffect(() => {
    if (isAuthenticated) {
      refreshSubscription();
    } else {
      setAssinatura(null);
      setLoadedSessionKey('');
      setLoading(false);
    }
  }, [isAuthenticated, user?.idEmpresa, user?.codigo, refreshSubscription]);

  // Revalida ao voltar para a aba (com debounce de 300ms) e em caso de HTTP 402
  useEffect(() => {
    if (!isAuthenticated) return;

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (debounceRef.current) window.clearTimeout(debounceRef.current);
        debounceRef.current = window.setTimeout(() => {
          refreshSubscription();
        }, 300);
      }
    };

    const onBlocked = () => {
      refreshSubscription();
    };

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        refreshSubscription();
      }
    }, 5 * 60 * 1000);

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('magicroute:subscription_blocked', onBlocked);

    return () => {
      window.clearInterval(interval);
      if (debounceRef.current) window.clearTimeout(debounceRef.current);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('magicroute:subscription_blocked', onBlocked);
    };
  }, [isAuthenticated, refreshSubscription]);

  const isSuperAdmin = Boolean(assinatura?.isSuperAdmin || user?.isSuperAdmin);
  const bloqueada = Boolean(assinatura?.bloqueada) && !isSuperAdmin;
  const avisoVencimento = Boolean(assinatura?.avisoVencimento) && !bloqueada && !isSuperAdmin;

  const podeUsar = useCallback(
    (recurso: RecursoPlano): boolean => {
      if (isSuperAdmin || assinatura?.cortesiaVitalicia) return true;
      if (!assinatura?.plano) return true;
      if (recurso === 'roteirizacao') return Boolean(assinatura.plano.PermiteRoteirizacao);
      if (recurso === 'gps_ao_vivo') return Boolean(assinatura.plano.PermiteGpsAoVivo);
      if (recurso === 'importacao_excel') return Boolean(assinatura.plano.PermiteImportacaoExcel);
      if (recurso === 'acesso_app') return Boolean(assinatura.plano.PermiteAcessoApp);
      if (recurso === 'integracao_api') return Boolean(assinatura.plano.PermiteIntegracaoApi);
      return true;
    },
    [assinatura, isSuperAdmin]
  );

  return (
    <SubscriptionContext.Provider
      value={{
        assinatura,
        planos: assinatura?.planos || [],
        loading,
        initialized,
        erro,
        isSuperAdmin,
        bloqueada,
        avisoVencimento,
        refreshSubscription,
        podeUsar,
      }}
    >
      {children}
    </SubscriptionContext.Provider>
  );
}

export function useSubscription() {
  const ctx = useContext(SubscriptionContext);
  if (!ctx) {
    throw new Error('useSubscription deve ser usado dentro de SubscriptionProvider');
  }
  return ctx;
}
