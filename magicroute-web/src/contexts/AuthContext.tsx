import React, { createContext, useContext, useState, useEffect, ReactNode } from 'react';

export interface UserData {
  idEmpresa: string;
  nomeEmpresa: string;
  cnpj: string;
  urlApi: string;
  tipoPessoa: string;
  tipoPessoaAtivo?: string;
  codigo: string;
  nomeUsuario: string;
  token?: string;
  bd?: string;
  isSuperAdmin?: boolean;
}

interface AuthContextType {
  user: UserData | null;
  isAuthenticated: boolean;
  login: (data: UserData) => void;
  logout: () => void;
  updateUser: (data: Partial<UserData>) => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

export function getStoredUser(): UserData | null {
  try {
    const saved = localStorage.getItem('magicroute_user');
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || !parsed.token) {
      // Sessão legada sem JWT: limpa para exigir 1 novo login seguro
      localStorage.removeItem('magicroute_user');
      return null;
    }
    return parsed as UserData;
  } catch {
    try {
      localStorage.removeItem('magicroute_user');
    } catch {}
    return null;
  }
}

export function getAuthToken(): string {
  return getStoredUser()?.token || '';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserData | null>(() => getStoredUser());

  useEffect(() => {
    try {
      if (user) {
        localStorage.setItem('magicroute_user', JSON.stringify(user));
      } else {
        localStorage.removeItem('magicroute_user');
      }
    } catch {}
  }, [user]);

  // Escuta evento global de sessão expirada (HTTP 401 vindo da API)
  useEffect(() => {
    const handleUnauthorized = () => {
      setUser(null);
    };
    window.addEventListener('magicroute:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('magicroute:unauthorized', handleUnauthorized);
  }, []);

  const login = (data: UserData) => setUser(data);
  const logout = () => setUser(null);
  const updateUser = (data: Partial<UserData>) => {
    setUser(prev => (prev ? { ...prev, ...data } : null));
  };

  return (
    <AuthContext.Provider value={{ user, isAuthenticated: Boolean(user && user.token), login, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de um AuthProvider');
  }
  return context;
}
