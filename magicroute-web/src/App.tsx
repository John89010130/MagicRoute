import { ReactNode, useEffect } from 'react';
import { HashRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { AuthProvider, getStoredUser, useAuth } from './contexts/AuthContext';
import { SubscriptionProvider, useSubscription } from './contexts/SubscriptionContext';
import Layout from './components/Layout';
import Login from './pages/Login';
import Inicio from './pages/Inicio';
import Entregas from './pages/Entregas';
import Dashboard from './pages/Dashboard';
import Rotas from './pages/Rotas';
import Mapa from './pages/Mapa';
import Usuarios from './pages/Usuarios';
import Locais from './pages/Locais';
import Configuracoes from './pages/Configuracoes';
import Veiculos from './pages/Veiculos';
import Privacidade from './pages/Privacidade';
import Planos from './pages/Planos';
import RetornoPagamento from './pages/RetornoPagamento';
import PainelMaster from './pages/PainelMaster';
import AppUpdater from './components/AppUpdater';

/**
 * Converte o retorno da InfinitePay (que anexa ?pagamento_retorno=1&order_nsu=...&slug=...&transaction_nsu=...
 * na query string padrão antes do "#") para a rota interna do HashRouter (#/planos/retorno?...),
 * preservando todos os parâmetros sem recarregar a página.
 */
function normalizarRetornoInfinitePayNaUrl() {
  if (typeof window === 'undefined') return;
  const search = window.location.search;
  if (!search) return;
  // Normaliza eventuais '?' duplicados concatenados pela InfinitePay (ex.: ?pagamento_retorno=1&order_nsu=... ?slug=...)
  const rawSearch = search.startsWith('?') ? search.slice(1) : search;
  const normalizedSearch = rawSearch.replace(/\?/g, '&');
  const params = new URLSearchParams(normalizedSearch);
  if (params.get('pagamento_retorno') === '1' || (params.get('order_nsu') && (params.get('slug') || params.get('transaction_nsu')))) {
    params.delete('pagamento_retorno');
    const cleanQs = params.toString();
    if (!getStoredUser()) {
      try {
        sessionStorage.setItem('magicroute_pending_payment_return', cleanQs);
      } catch {}
    }
    const targetHash = `#/planos/retorno${cleanQs ? `?${cleanQs}` : ''}`;
    window.history.replaceState(null, '', `${window.location.pathname}${targetHash}`);
  }
}

normalizarRetornoInfinitePayNaUrl();

function ProtectedLayout() {
  const { isAuthenticated, user } = useAuth();
  const { bloqueada, assinatura, podeUsar, initialized } = useSubscription();
  const location = useLocation();

  const isMotorista = user?.tipoPessoaAtivo === 'Motorista' || user?.tipoPessoa === 'M';
  const semAcessoAppMotorista = Boolean(isMotorista && assinatura && !podeUsar('acesso_app'));

  // Ao detectar assinatura bloqueada ou motorista sem acesso ao App, encerra imediatamente qualquer GPS ativo
  useEffect(() => {
    if (isAuthenticated && (bloqueada || semAcessoAppMotorista)) {
      try {
        localStorage.removeItem('gps_tracking_active');
        window.dispatchEvent(new CustomEvent('parar-gps'));
      } catch {}
    }
  }, [isAuthenticated, bloqueada, semAcessoAppMotorista]);

  if (!isAuthenticated) {
    if (location.pathname === '/planos/retorno' && location.search) {
      try {
        const cleanQs = location.search.replace(/^\?/, '').replace(/\?/g, '&');
        if (cleanQs) {
          sessionStorage.setItem('magicroute_pending_payment_return', cleanQs);
        }
      } catch {}
    }
    return <Navigate to="/" replace />;
  }

  // Aguarda o primeiro carregamento da assinatura antes de renderizar módulos protegidos (evita flash e rajada de 402)
  if (!initialized) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '12px',
          background: 'var(--bg-primary, #f8f9fe)',
          color: 'var(--text-secondary, #64748b)',
        }}
      >
        <Loader2 size={32} color="#8c2cf5" className="spin" />
        <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>Carregando assinatura...</span>
      </div>
    );
  }

  // Bloqueio imediato no vencimento:
  // - Motorista vê tela informativa limpa (sem checkout externo — compatível com Play Store)
  // - Admin fica restrito às telas /planos e /planos/retorno até regularizar
  if (bloqueada) {
    if (isMotorista) {
      return (
        <Layout>
          <div
            style={{
              padding: '32px 20px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              gap: '14px',
              minHeight: '65vh',
            }}
          >
            <div
              style={{
                width: '64px',
                height: '64px',
                borderRadius: '50%',
                background: 'rgba(239,68,68,0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AlertTriangle size={32} color="#dc2626" />
            </div>
            <h2 style={{ margin: 0, fontSize: '1.2rem', fontWeight: 800, color: '#111827' }}>
              Assinatura da empresa vencida
            </h2>
            <p style={{ margin: 0, fontSize: '0.9rem', color: '#4b5563', maxWidth: '340px', lineHeight: 1.5 }}>
              O acesso da empresa <strong>{user?.nomeEmpresa}</strong> está temporariamente suspenso.
              Entre em contato com o administrador da sua empresa para renovar a assinatura do MagicRoute.
            </p>
            {assinatura?.dataVencimento && (
              <span style={{ fontSize: '0.78rem', color: '#6b7280' }}>
                Vencimento: {new Date(assinatura.dataVencimento).toLocaleDateString('pt-BR')}
              </span>
            )}
          </div>
        </Layout>
      );
    }

    const rotaPermitidaQuandoBloqueado =
      location.pathname === '/planos' || location.pathname === '/planos/retorno';
    if (!rotaPermitidaQuandoBloqueado) {
      return <Navigate to="/planos" replace />;
    }
  }

  // Acesso ao App do Motorista liberado apenas a partir do plano Prata
  if (isMotorista && assinatura && !podeUsar('acesso_app')) {
    return (
      <Layout>
        <div
          style={{
            padding: '32px 20px',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            gap: '14px',
            minHeight: '65vh',
          }}
        >
          <div
            style={{
              width: '64px',
              height: '64px',
              borderRadius: '50%',
              background: 'rgba(140,44,245,0.12)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <AlertTriangle size={32} color="#7c22e8" />
          </div>
          <h2 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 800, color: '#111827' }}>
            App do Motorista indisponível no plano atual
          </h2>
          <p style={{ margin: 0, fontSize: '0.9rem', color: '#4b5563', maxWidth: '340px', lineHeight: 1.5 }}>
            O plano atual da empresa (<strong>{assinatura.plano.NomeExibicao}</strong>) não inclui o aplicativo do motorista.
            O acesso ao App é liberado a partir do plano <strong>Prata</strong>.
          </p>
        </div>
      </Layout>
    );
  }

  return <Layout />;
}

function AdminRoute({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const isMotorista = user?.tipoPessoaAtivo === 'Motorista' || user?.tipoPessoa === 'M';
  if (isMotorista) {
    return <Navigate to="/inicio" replace />;
  }
  return <>{children}</>;
}

function SuperAdminRoute({ children }: { children: ReactNode }) {
  const { isSuperAdmin, initialized } = useSubscription();
  if (!initialized) return null;
  if (!isSuperAdmin) {
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function AppRoutes() {
  const { isAuthenticated, user } = useAuth();

  useEffect(() => {
    normalizarRetornoInfinitePayNaUrl();
  }, []);

  const getRedirectPath = () => {
    if (!isAuthenticated) return '/';
    return user?.tipoPessoaAtivo === 'Motorista' || user?.tipoPessoa === 'M' ? '/inicio' : '/dashboard';
  };

  return (
    <Routes>
      <Route
        path="/"
        element={isAuthenticated ? <Navigate to={getRedirectPath()} replace /> : <Login />}
      />
      <Route path="/privacidade" element={<Privacidade />} />
      {/* Layout Route persistente: trocar entre /inicio, /entregas, /mapa, /rotas não desmonta o Layout nem o serviço de GPS */}
      <Route element={<ProtectedLayout />}>
        <Route path="/inicio" element={<Inicio />} />
        <Route path="/entregas" element={<Entregas />} />
        <Route path="/mapa" element={<Mapa />} />
        <Route path="/dashboard" element={<AdminRoute><Dashboard /></AdminRoute>} />
        <Route path="/rotas" element={<AdminRoute><Rotas /></AdminRoute>} />
        <Route path="/usuarios" element={<AdminRoute><Usuarios /></AdminRoute>} />
        <Route path="/locais" element={<AdminRoute><Locais /></AdminRoute>} />
        <Route path="/veiculos" element={<AdminRoute><Veiculos /></AdminRoute>} />
        <Route path="/configuracoes" element={<AdminRoute><Configuracoes /></AdminRoute>} />
        <Route path="/planos" element={<AdminRoute><Planos /></AdminRoute>} />
        <Route path="/planos/retorno" element={<AdminRoute><RetornoPagamento /></AdminRoute>} />
        <Route path="/master" element={<AdminRoute><SuperAdminRoute><PainelMaster /></SuperAdminRoute></AdminRoute>} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <SubscriptionProvider>
          <AppUpdater />
          <AppRoutes />
        </SubscriptionProvider>
      </AuthProvider>
    </HashRouter>
  );
}
