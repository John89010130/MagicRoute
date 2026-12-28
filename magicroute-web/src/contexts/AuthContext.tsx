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

// Cache em memória do token atual para leitura síncrona imediata antes mesmo de qualquer useEffect rodar
let inMemoryToken = '';

export function getStoredUser(): UserData | null {
  try {
    const saved = localStorage.getItem('magicroute_user');
    if (!saved) return null;
    const parsed = JSON.parse(saved);
    if (!parsed || typeof parsed !== 'object' || !parsed.token) {
      // Sessão legada sem JWT: limpa para exigir 1 novo login seguro
      localStorage.removeItem('magicroute_user');
      inMemoryToken = '';
      return null;
    }
    inMemoryToken = String(parsed.token || '');
    return parsed as UserData;
  } catch {
    try {
      localStorage.removeItem('magicroute_user');
    } catch {}
    inMemoryToken = '';
    return null;
  }
}

export function getAuthToken(): string {
  if (inMemoryToken) return inMemoryToken;
  return getStoredUser()?.token || '';
}

function persistUserSync(data: UserData | null): void {
  inMemoryToken = data?.token ? String(data.token) : '';
  try {
    if (data) {
      localStorage.setItem('magicroute_user', JSON.stringify(data));
    } else {
      localStorage.removeItem('magicroute_user');
    }
  } catch {}
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserData | null>(() => getStoredUser());

  useEffect(() => {
    persistUserSync(user);
  }, [user]);

  // Escuta evento global de sessão expirada (HTTP 401 vindo da API)
  useEffect(() => {
    const handleUnauthorized = () => {
      persistUserSync(null);
      setUser(null);
    };
    window.addEventListener('magicroute:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('magicroute:unauthorized', handleUnauthorized);
  }, []);

  // Persiste token SINCRONAMENTE antes do setUser para que effects filhos (ex: SubscriptionProvider)
  // já encontrem o JWT no primeiro render pós-login sem disparar HTTP 401.
  const login = (data: UserData) => {
    persistUserSync(data);
    setUser(data);
  };

  const logout = () => {
    persistUserSync(null);
    setUser(null);
  };

  const updateUser = (data: Partial<UserData>) => {
    setUser((prev) => {
      const next = prev ? { ...prev, ...data } : null;
      persistUserSync(next);
      return next;
    });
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
