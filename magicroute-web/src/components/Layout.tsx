import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';
import {
  LayoutDashboard,
  Truck,
  Route as RouteIcon,
  LogOut,
  Bell,
  Sun,
  Moon,
  MapPin,
  Settings,
  X,
  Check,
  Users,
  CreditCard,
  Shield,
  Clock,
} from 'lucide-react';
import React, { useState, useEffect } from 'react';
import { buscarLogs, marcarLogsLidos, trocarPerfilUsuario } from '../services/api';
import { useGpsTracker } from '../hooks/useGpsTracker';
import { getIniciais } from '../utils/statusEntrega';

export default function Layout({ children }: { children?: React.ReactNode }) {
  useGpsTracker();
  const { user, logout, updateUser } = useAuth();
  const { assinatura, isSuperAdmin, bloqueada, avisoVencimento } = useSubscription();
  const navigate = useNavigate();
  const [notifications, setNotifications] = useState<any[]>([]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [trocandoPerfil, setTrocandoPerfil] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    return (localStorage.getItem('magicroute_theme') as 'light' | 'dark') || 'light';
  });

  useEffect(() => {
    if (theme === 'dark') {
      document.documentElement.classList.add('dark');
      localStorage.setItem('magicroute_theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('magicroute_theme', 'light');
    }
  }, [theme]);

  const fetchNotifications = async () => {
    if (!user || bloqueada) return;
    try {
      const data = await buscarLogs(user.idEmpresa, undefined, true);
      setNotifications(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Erro ao buscar notificações:', err);
    }
  };

  useEffect(() => {
    if (user && user.tipoPessoaAtivo !== 'Motorista' && !bloqueada) {
      fetchNotifications();
      const interval = setInterval(fetchNotifications, 10000);
      return () => clearInterval(interval);
    }
  }, [user, bloqueada]);

  const handleMarkAllAsRead = async () => {
    if (!user || notifications.length === 0) return;
    try {
      await marcarLogsLidos(Number(user.idEmpresa));
      setNotifications([]);
    } catch (err) {
      console.error('Erro ao marcar notificações como lidas:', err);
    }
  };

  const handleLogout = () => {
    try {
      localStorage.removeItem('gps_tracking_active');
      window.dispatchEvent(new CustomEvent('parar-gps'));
    } catch {
      // ignora erro de storage
    }
    logout();
    navigate('/');
  };

  const isMotorista = user?.tipoPessoaAtivo === 'Motorista';
  const canSwitch = user?.tipoPessoa === 'A/M';

  const handleTogglePerfil = async () => {
    if (!user || trocandoPerfil) return;
    const novoPapel: 'Administrador' | 'Motorista' =
      user.tipoPessoaAtivo === 'Motorista' ? 'Administrador' : 'Motorista';
    setTrocandoPerfil(true);
    try {
      const res = await trocarPerfilUsuario(novoPapel);
      if (res?.sucesso && res?.token) {
        updateUser({
          tipoPessoaAtivo: res.tipoPessoaAtivo || novoPapel,
          token: res.token,
          ...(res.isSuperAdmin !== undefined ? { isSuperAdmin: Boolean(res.isSuperAdmin) } : {}),
        });
        navigate((res.tipoPessoaAtivo || novoPapel) === 'Motorista' ? '/inicio' : '/dashboard');
      } else {
        alert(res?.mensagem || 'Não foi possível alternar o perfil de acesso.');
      }
    } catch (err: any) {
      alert(err?.message || 'Não foi possível alternar o perfil de acesso.');
    } finally {
      setTrocandoPerfil(false);
    }
  };

  // 1. LAYOUT MOBILE (Motorista) - Visualização limpa para telas mobile
  if (isMotorista) {
    return (
      <div style={{
        background: '#f8f9fe',
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        maxWidth: '480px',
        margin: '0 auto',
        boxShadow: '0 0 20px rgba(0,0,0,0.05)',
        position: 'relative',
      }}>
        {/* Barra superior limpa para evitar sobreposição com Voltar/Atualizar/Badge das telas filhas */}
        <div style={{
          background: '#7c22e8',
          padding: 'calc(8px + env(safe-area-inset-top, 0px)) 16px 8px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
          zIndex: 90,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {canSwitch ? (
              <button
                onClick={handleTogglePerfil}
                disabled={trocandoPerfil}
                style={{
                  background: 'rgba(255,255,255,0.18)',
                  border: '1px solid rgba(255,255,255,0.35)',
                  borderRadius: '20px',
                  padding: '5px 12px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  cursor: trocandoPerfil ? 'wait' : 'pointer',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  opacity: trocandoPerfil ? 0.7 : 1,
                }}
                title="Alternar para Admin"
              >
                {trocandoPerfil ? 'Alternando...' : 'Painel Admin'}
              </button>
            ) : (
              <span style={{ color: 'rgba(255,255,255,0.9)', fontSize: '0.78rem', fontWeight: 700 }}>
                Magic Route
              </span>
            )}
          </div>

          <button
            onClick={handleLogout}
            style={{
              background: 'rgba(255,255,255,0.18)',
              border: 'none',
              borderRadius: '20px',
              padding: '5px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              color: 'white',
              cursor: 'pointer',
              fontSize: '0.74rem',
              fontWeight: 600,
            }}
            title="Sair da conta"
          >
            <LogOut size={14} />
            Sair
          </button>
        </div>

        {/* Conteúdo Principal do Mobile */}
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {children ?? <Outlet />}
        </div>
      </div>
    );
  }

  // 2. LAYOUT DESKTOP (Administrador) - Painel completo das imagens 4 e 5
  return (
    <div style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}>
      {/* Sidebar Cinza Claro */}
      <aside 
        className="sidebar-nav-container"
        style={{
          width: '260px',
          background: 'var(--bg-secondary)',
          borderRight: '1px solid var(--border)',
          padding: '24px 16px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          position: 'fixed',
          top: 0,
          left: 0,
          bottom: 0,
          zIndex: 50,
        }}
      >
        {/* Logo */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '12px 16px', marginBottom: '20px' }}>
          <div style={{
            width: '36px',
            height: '36px',
            borderRadius: '8px',
            background: '#8c2cf5',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}>
            <RouteIcon size={20} color="white" />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: '1.12rem', fontWeight: 700, color: 'var(--text-primary)', lineHeight: 1.2 }}>
              Magic Route
            </div>
            {user?.nomeEmpresa && (
              <div
                title={user.nomeEmpresa}
                style={{
                  fontSize: '0.74rem',
                  fontWeight: 500,
                  color: 'var(--text-secondary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  marginTop: '2px',
                }}
              >
                {user.nomeEmpresa}
              </div>
            )}
          </div>
        </div>

        {/* Links de Navegação */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          <p style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-tertiary)', padding: '0 16px', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>
            Navegação
          </p>

          <NavLink to="/dashboard" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
            <LayoutDashboard size={18} />
            Dashboard
          </NavLink>

          <NavLink to="/rotas" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
            <RouteIcon size={18} />
            Rotas
          </NavLink>

          <NavLink to="/usuarios" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
            <Users size={18} />
            Usuários / Motoristas
          </NavLink>

          <NavLink to="/veiculos" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
            <Truck size={18} />
            Veículos
          </NavLink>

          <NavLink to="/locais" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
            <MapPin size={18} />
            Locais / Unidades
          </NavLink>

          <p style={{ fontSize: '0.75rem', fontWeight: 600, color: 'var(--text-tertiary)', padding: '0 16px', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: '16px', marginBottom: '8px' }}>
            Sistema
          </p>

          <NavLink to="/configuracoes" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
            <Settings size={18} />
            Configurações
          </NavLink>

          <NavLink to="/planos" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
            <CreditCard size={18} />
            Planos e Assinatura
            {bloqueada ? (
              <span style={{ marginLeft: 'auto', background: '#ef4444', color: 'white', fontSize: '0.68rem', padding: '2px 7px', borderRadius: '10px', fontWeight: 700 }}>
                Vencida
              </span>
            ) : avisoVencimento && assinatura ? (
              <span style={{ marginLeft: 'auto', background: '#f59e0b', color: 'white', fontSize: '0.68rem', padding: '2px 7px', borderRadius: '10px', fontWeight: 700 }}>
                {assinatura.diasRestantes <= 0 ? 'Hoje' : `${assinatura.diasRestantes}d`}
              </span>
            ) : null}
          </NavLink>

          {isSuperAdmin && (
            <NavLink to="/master" className={({ isActive }) => `nav-link-adm ${isActive ? 'active' : ''}`}>
              <Shield size={18} />
              Painel Master
            </NavLink>
          )}

          <button 
            onClick={() => setShowNotifications(true)}
            className="nav-link-adm" 
            style={{ border: 'none', background: 'none', cursor: 'pointer', width: '100%', textAlign: 'left' }}
          >
            <Bell size={18} />
            Notificações
            {notifications.length > 0 && (
              <span style={{ marginLeft: 'auto', background: '#e63946', color: 'white', fontSize: '0.75rem', padding: '2px 8px', borderRadius: '10px', fontWeight: 600 }}>
                {notifications.length}
              </span>
            )}
          </button>
        </div>

        {/* Botão para mudar para perfil de Motorista (se for A/M) */}
        {canSwitch && (
          <div style={{ padding: '0 8px', marginBottom: '8px', boxSizing: 'border-box' }}>
            <button 
              onClick={handleTogglePerfil}
              disabled={trocandoPerfil}
              style={{
                width: '100%',
                padding: '10px',
                border: 'none',
                borderRadius: '8px',
                background: 'linear-gradient(135deg, #8c2cf5 0%, #6e1ac9 100%)',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: trocandoPerfil ? 'wait' : 'pointer',
                opacity: trocandoPerfil ? 0.7 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '8px',
                boxShadow: '0 4px 12px rgba(140, 44, 245, 0.2)'
              }}
            >
              <Truck size={16} />
              {trocandoPerfil ? 'Alternando...' : 'Mudar para Motorista'}
            </button>
          </div>
        )}

        {/* Rodapé Alternador de Tema e Sair */}
        <div style={{ marginTop: 'auto', display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <div style={{
            display: 'flex',
            background: 'var(--bg-tertiary)',
            padding: '4px',
            borderRadius: '8px',
            gap: '4px',
          }}>
            <button 
              onClick={() => setTheme('light')}
              style={{ 
                flex: 1, 
                border: 'none', 
                background: theme === 'light' ? 'var(--bg-secondary)' : 'transparent', 
                borderRadius: '6px', 
                padding: '6px 0', 
                fontSize: '0.75rem', 
                fontWeight: 600, 
                color: theme === 'light' ? 'var(--text-primary)' : 'var(--text-secondary)',
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                gap: '6px', 
                boxShadow: theme === 'light' ? '0 1px 3px rgba(0,0,0,0.05)' : 'none',
                cursor: 'pointer'
              }}
            >
              <Sun size={14} /> Light Mode
            </button>
            <button 
              onClick={() => setTheme('dark')}
              style={{ 
                flex: 1, 
                border: 'none', 
                background: theme === 'dark' ? 'var(--bg-secondary)' : 'transparent', 
                borderRadius: '6px', 
                padding: '6px 0', 
                fontSize: '0.75rem', 
                fontWeight: 600, 
                color: theme === 'dark' ? 'var(--text-primary)' : 'var(--text-secondary)',
                display: 'flex', 
                alignItems: 'center', 
                justifyContent: 'center', 
                gap: '6px', 
                boxShadow: theme === 'dark' ? '0 1px 3px rgba(0,0,0,0.15)' : 'none',
                cursor: 'pointer'
              }}
            >
              <Moon size={14} /> Dark Mode
            </button>
          </div>

          <button onClick={handleLogout} className="nav-link-adm" style={{ border: 'none', background: 'none', cursor: 'pointer', width: '100%', textAlign: 'left', color: '#dc3545' }}>
            <LogOut size={18} />
            Sair da Conta
          </button>
        </div>
      </aside>

      {/* Main Content Pane */}
      <div style={{ flex: 1, minWidth: 0, marginLeft: '260px', padding: '24px 32px', minHeight: '100vh', display: 'flex', flexDirection: 'column', boxSizing: 'border-box' }}>
        {/* Cabeçalho Superior */}
        <header style={{
          display: 'flex',
          justifyContent: 'flex-end',
          alignItems: 'center',
          marginBottom: '20px',
        }}>
          {/* Profile Badge real do usuário autenticado */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ textAlign: 'right' }}>
              <p style={{ fontSize: '0.9rem', fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>
                {user?.nomeUsuario || 'Usuário'}
              </p>
              <p style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', margin: 0 }}>
                {user?.tipoPessoaAtivo === 'Administrador' ? 'Administrador' : 'Operação'}
                {user?.codigo ? ` • Cód. ${user.codigo}` : ''}
              </p>
            </div>
            <div style={{
              width: '40px',
              height: '40px',
              borderRadius: '50%',
              background: 'linear-gradient(135deg, #8c2cf5 0%, #6d28d9 100%)',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: '0.88rem',
              letterSpacing: '0.02em',
              boxShadow: '0 2px 8px rgba(140, 44, 245, 0.25)',
            }}>
              {getIniciais(user?.nomeUsuario)}
            </div>
          </div>
        </header>

        {/* Banner de aviso de vencimento (7 dias antes) */}
        {avisoVencimento && assinatura && (
          <div
            style={{
              marginBottom: '18px',
              padding: '12px 16px',
              borderRadius: '10px',
              background: 'rgba(245,158,11,0.14)',
              border: '1px solid #f59e0b',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              color: '#92400e',
              fontSize: '0.86rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <Clock size={18} style={{ flexShrink: 0 }} />
              <span>
                <strong>Sua assinatura ({assinatura.plano.NomeExibicao}) vence em {assinatura.diasRestantes <= 0 ? 'hoje' : `${assinatura.diasRestantes} dia(s)`}</strong>{' '}
                ({new Date(assinatura.dataVencimento).toLocaleDateString('pt-BR')}). Renove para evitar bloqueio automático.
              </span>
            </div>
            <button
              onClick={() => navigate('/planos')}
              style={{
                padding: '7px 14px',
                borderRadius: '8px',
                border: 'none',
                background: '#d97706',
                color: '#ffffff',
                fontWeight: 700,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              Renovar Agora
            </button>
          </div>
        )}

        {/* Children / Outlet Render */}
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          {children ?? <Outlet />}
        </div>
      </div>

      {/* Estilos inline adicionais para links de navegação do admin */}
      <style>{`
        .sidebar-nav-container {
          overflow-y: auto !important;
          scrollbar-width: none !important; /* Firefox */
          -ms-overflow-style: none !important; /* IE e Edge */
        }
        .sidebar-nav-container::-webkit-scrollbar {
          display: none !important; /* Chrome, Safari, Opera */
          width: 0 !important;
          height: 0 !important;
        }
        .nav-link-adm {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 16px;
          border-radius: 8px;
          color: var(--text-secondary);
          font-weight: 500;
          font-size: 0.9rem;
          text-decoration: none;
          transition: all 0.2s ease;
        }
        .nav-link-adm:hover {
          background: var(--bg-tertiary);
          color: var(--text-primary);
        }
        .nav-link-adm.active {
          background: var(--primary-light);
          color: var(--primary);
          font-weight: 600;
        }
      `}</style>
      {/* Drawer de Notificações */}
      {showNotifications && (
        <div style={{
          position: 'fixed',
          top: 0,
          right: 0,
          bottom: 0,
          width: '380px',
          background: 'var(--bg-secondary)',
          boxShadow: '-4px 0 24px rgba(0,0,0,0.15)',
          zIndex: 100,
          display: 'flex',
          flexDirection: 'column',
          fontFamily: 'sans-serif'
        }}>
          {/* Header do Drawer */}
          <div style={{
            padding: '20px 24px',
            borderBottom: '1px solid var(--border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            background: 'var(--bg-primary)'
          }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 700, color: 'var(--text-primary)' }}>Notificações</h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                {notifications.length} novas atualizações
              </p>
            </div>
            <button 
              onClick={() => setShowNotifications(false)}
              style={{ background: 'none', border: 'none', color: 'var(--text-secondary)', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
            >
              <X size={20} />
            </button>
          </div>

          {/* Lista de Notificações */}
          <div style={{ flex: 1, overflowY: 'auto', padding: '16px' }}>
            {notifications.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', color: 'var(--text-secondary)', gap: '12px' }}>
                <Bell size={48} style={{ opacity: 0.25 }} />
                <p style={{ margin: 0, fontSize: '0.85rem', fontWeight: 600 }}>Tudo limpo por aqui!</p>
                <p style={{ margin: 0, fontSize: '0.75rem', opacity: 0.8 }}>Sem notificações pendentes.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {notifications.map((notif, index) => (
                  <div key={index} style={{
                    padding: '14px',
                    borderRadius: '8px',
                    background: 'var(--bg-tertiary)',
                    borderLeft: '4px solid #8c2cf5',
                    fontSize: '0.82rem',
                    lineHeight: '1.4',
                    boxShadow: '0 2px 4px rgba(0,0,0,0.02)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '4px' }}>
                      <strong style={{ color: 'var(--text-primary)' }}>{notif.Usuario}</strong>
                      <span style={{ fontSize: '0.7rem', color: 'var(--text-secondary)' }}>
                        {new Date(notif.DataCriacao).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p style={{ margin: 0, color: 'var(--text-primary)' }}>{notif.Descricao}</p>
                    {notif.IDLote && (
                      <span style={{ display: 'inline-block', marginTop: '6px', background: 'var(--primary-light)', color: 'var(--primary)', fontSize: '0.7rem', fontWeight: 700, padding: '2px 8px', borderRadius: '4px' }}>
                        Lote #{notif.IDLote}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Footer do Drawer */}
          {notifications.length > 0 && (
            <div style={{
              padding: '16px 20px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              justifyContent: 'center',
              background: 'var(--bg-primary)'
            }}>
              <button
                onClick={handleMarkAllAsRead}
                style={{
                  width: '100%',
                  padding: '10px',
                  border: 'none',
                  borderRadius: '8px',
                  background: '#8c2cf5',
                  color: '#ffffff',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 10px rgba(140, 44, 245, 0.2)'
                }}
              >
                <Check size={16} /> Marcar todas como lidas
              </button>
            </div>
          )}
        </div>
      )}

      {/* Backdrop escuro para fechar ao clicar fora */}
      {showNotifications && (
        <div 
          onClick={() => setShowNotifications(false)}
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            background: 'rgba(0,0,0,0.25)',
            zIndex: 99
          }}
        />
      )}
    </div>
  );
}
