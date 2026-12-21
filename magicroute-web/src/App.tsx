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
import AppUpdater from './components/AppUpdater';

function ProtectedLayout() {
  const { isAuthenticated } = useAuth();
  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }
  return <Layout />;
}

function AppRoutes() {
  const { isAuthenticated, user } = useAuth();

  const getRedirectPath = () => {
    if (!isAuthenticated) return '/';
    return user?.tipoPessoaAtivo === 'Motorista' ? '/inicio' : '/dashboard';
  };

  return (
    <Routes>
      <Route
        path="/"
        element={isAuthenticated ? <Navigate to={getRedirectPath()} replace /> : <Login />}
      />
      {/* Layout Route persistente: trocar entre /inicio, /entregas, /mapa, /rotas não desmonta o Layout nem o serviço de GPS */}
      <Route element={<ProtectedLayout />}>
        <Route path="/inicio" element={<Inicio />} />
        <Route path="/entregas" element={<Entregas />} />
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/rotas" element={<Rotas />} />
        <Route path="/usuarios" element={<Usuarios />} />
        <Route path="/locais" element={<Locais />} />
        <Route path="/veiculos" element={<Veiculos />} />
        <Route path="/configuracoes" element={<Configuracoes />} />
        <Route path="/mapa" element={<Mapa />} />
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
