import { ReactNode } from 'react';
import { HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext';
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
import AppUpdater from './components/AppUpdater';

function ProtectedLayout() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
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

function AppRoutes() {
  const { isAuthenticated, user } = useAuth();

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
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <HashRouter>
      <AuthProvider>
        <AppUpdater />
        <AppRoutes />
      </AuthProvider>
    </HashRouter>
  );
}
