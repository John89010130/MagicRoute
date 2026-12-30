import { useState, useEffect, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth, UserData } from '../contexts/AuthContext';
import { buscarEmpresaPorCNPJ, cadastrarEmpresa, loginUsuario } from '../services/api';
import { CheckCircle2, Eye, EyeOff, Loader2, Settings } from 'lucide-react';

export default function Login() {
  const navigate = useNavigate();
  const { login } = useAuth();

  const [modo, setModo] = useState<'login' | 'cadastro'>('login');

  // Estados do Login
  const [tipoPessoa, setTipoPessoa] = useState('Motorista');
  const [cnpj, setCnpj] = useState('');
  const [codigo, setCodigo] = useState('');
  const [senha, setSenha] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [empresaInfo, setEmpresaInfo] = useState<any>(null);

  // Estados do Cadastro de Empresa
  const [cadNomeEmpresa, setCadNomeEmpresa] = useState('');
  const [cadCnpj, setCadCnpj] = useState('');
  const [cadNomeAdmin, setCadNomeAdmin] = useState('');
  const [cadEmail, setCadEmail] = useState('');
  const [cadTelefone, setCadTelefone] = useState('');
  const [cadSenha, setCadSenha] = useState('');
  const [cadConfirmarSenha, setCadConfirmarSenha] = useState('');
  const [showCadPassword, setShowCadPassword] = useState(false);
  const [showCadConfirmPassword, setShowCadConfirmPassword] = useState(false);
  const [cadastroConcluido, setCadastroConcluido] = useState<UserData | null>(null);
  const [segundosRedirect, setSegundosRedirect] = useState(6);

  const [showApiConfig, setShowApiConfig] = useState(false);
  const [customApiUrl, setCustomApiUrl] = useState(localStorage.getItem('CUSTOM_API_URL') || '');

  const acessarPainelAposCadastro = (userData: UserData) => {
    login(userData);
    navigate('/dashboard');
  };

  useEffect(() => {
    if (!cadastroConcluido) return;
    if (segundosRedirect <= 0) {
      acessarPainelAposCadastro(cadastroConcluido);
      return;
    }
    const timer = window.setTimeout(() => {
      setSegundosRedirect((prev) => prev - 1);
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cadastroConcluido, segundosRedirect]);

  const handleSaveApiUrl = () => {
    if (customApiUrl.trim()) {
      localStorage.setItem('CUSTOM_API_URL', customApiUrl.trim());
      alert('URL da API salva com sucesso: ' + customApiUrl.trim());
    } else {
      localStorage.removeItem('CUSTOM_API_URL');
      alert('URL customizada removida. Usando API padrão.');
    }
    setShowApiConfig(false);
  };

  // Formatar CNPJ (00.000.000/0000-00)
  const formatCNPJ = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 14);
    return digits
      .replace(/^(\d{2})(\d)/, '$1.$2')
      .replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3')
      .replace(/\.(\d{3})(\d)/, '.$1/$2')
      .replace(/(\d{4})(\d)/, '$1-$2');
  };

  // Formatar Telefone / WhatsApp
  const formatTelefone = (value: string) => {
    const digits = value.replace(/\D/g, '').slice(0, 11);
    if (digits.length <= 2) return digits;
    if (digits.length <= 6) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
    if (digits.length <= 10) return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  };

  const alternarModo = (novoModo: 'login' | 'cadastro') => {
    setError('');
    setModo(novoModo);
  };

  const handleCNPJChange = async (value: string) => {
    setCnpj(value);
    setEmpresaInfo(null);
    setError('');

    const cleanValue = value.trim();
    if (cleanValue.length >= 2) {
      try {
        let result = await buscarEmpresaPorCNPJ(cleanValue);
        if (result && result.length > 0 && result[0].IDEmpresa) {
          setEmpresaInfo(result[0]);
          return;
        }

        const digitsOnly = cleanValue.replace(/\D/g, '');
        if (digitsOnly && digitsOnly !== cleanValue) {
          result = await buscarEmpresaPorCNPJ(digitsOnly);
          if (result && result.length > 0 && result[0].IDEmpresa) {
            setEmpresaInfo(result[0]);
            return;
          }
        }

        const formatted = formatCNPJ(cleanValue);
        if (formatted && formatted !== cleanValue && formatted !== digitsOnly) {
          result = await buscarEmpresaPorCNPJ(formatted);
          if (result && result.length > 0 && result[0].IDEmpresa) {
            setEmpresaInfo(result[0]);
            return;
          }
        }
      } catch (err: any) {
        setError(`Erro ao buscar CNPJ: ${err?.message || err || 'Erro desconhecido'}. URL: ${localStorage.getItem('CUSTOM_API_URL') || import.meta.env.VITE_API_URL || 'Padrão'}`);
      }
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    let info = empresaInfo;

    if (!info && cnpj.trim()) {
      setLoading(true);
      try {
        const cleanValue = cnpj.trim();
        let result = await buscarEmpresaPorCNPJ(cleanValue);
        if (result && result.length > 0 && result[0].IDEmpresa) {
          info = result[0];
        } else {
          const digitsOnly = cleanValue.replace(/\D/g, '');
          result = await buscarEmpresaPorCNPJ(digitsOnly);
          if (result && result.length > 0 && result[0].IDEmpresa) {
            info = result[0];
          }
        }
      } catch {
        // erro
      } finally {
        setLoading(false);
      }
    }

    if (!info) {
      setError('Informe um CNPJ válido primeiro.');
      return;
    }

    if (!codigo || !senha) {
      setError('Preencha código e senha.');
      return;
    }

    setLoading(true);

    try {
      const result = await loginUsuario(
        String(info.IDEmpresa),
        tipoPessoa,
        codigo,
        senha
      );

      if (result && result.sucesso && result.token && result.usuario) {
        const u = result.usuario;
        const dbTipo = u.TipoPessoa || (tipoPessoa === 'Administrador' ? 'A' : 'M');
        const perfilAtivoFinal = u.TipoPessoaAtivo || tipoPessoa;
        login({
          idEmpresa: String(info.IDEmpresa),
          nomeEmpresa: info.NomeEmpresa || info.Empresa || 'Empresa',
          cnpj: cnpj,
          urlApi: info.UrlAPI || '',
          tipoPessoa: dbTipo,
          tipoPessoaAtivo: perfilAtivoFinal,
          codigo: String(u.Codigo || codigo),
          nomeUsuario: u.Nome || u.NomeUsuario || 'Usuário',
          token: result.token,
          isSuperAdmin: Boolean(u.IsSuperAdmin),
        });

        // Se o usuário voltou da InfinitePay deslogado e entrou como Admin, redireciona direto para confirmar o pagamento
        let pendingReturnQs = '';
        if (perfilAtivoFinal !== 'Motorista') {
          try {
            pendingReturnQs = sessionStorage.getItem('magicroute_pending_payment_return') || '';
            if (pendingReturnQs) {
              sessionStorage.removeItem('magicroute_pending_payment_return');
            }
          } catch {}
        }

        if (pendingReturnQs) {
          navigate(`/planos/retorno?${pendingReturnQs}`);
        } else {
          const targetPath = perfilAtivoFinal === 'Motorista' ? '/inicio' : '/dashboard';
          navigate(targetPath);
        }
      } else {
        setError(result?.mensagem || 'Código, perfil ou senha inválidos.');
      }
    } catch (err: any) {
      setError(err.message || 'Erro ao realizar login. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const handleCadastroSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    const nomeEmp = cadNomeEmpresa.trim();
    const cnpjDigitos = cadCnpj.replace(/\D/g, '');
    const nomeAdm = cadNomeAdmin.trim();
    const emailLimpo = cadEmail.trim();
    const telLimpo = cadTelefone.trim();

    if (nomeEmp.length < 2) {
      setError('Informe o nome da empresa (mínimo 2 caracteres).');
      return;
    }
    if (cnpjDigitos.length !== 14) {
      setError('Informe um CNPJ válido com 14 dígitos.');
      return;
    }
    if (nomeAdm.length < 2) {
      setError('Informe o nome do administrador.');
      return;
    }
    if (emailLimpo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpo)) {
      setError('Informe um e-mail válido.');
      return;
    }
    if (cadSenha.length < 6) {
      setError('A senha deve ter no mínimo 6 caracteres.');
      return;
    }
    if (cadSenha !== cadConfirmarSenha) {
      setError('A confirmação de senha não confere.');
      return;
    }

    setLoading(true);
    try {
      const result = await cadastrarEmpresa({
        nomeEmpresa: nomeEmp,
        cnpj: cnpjDigitos,
        nomeAdmin: nomeAdm,
        senha: cadSenha,
        email: emailLimpo || undefined,
        telefone: telLimpo || undefined,
      });

      if (result && result.sucesso && result.token && result.usuario && result.empresa) {
        const u = result.usuario;
        const emp = result.empresa;
        const userData: UserData = {
          idEmpresa: String(emp.IDEmpresa),
          nomeEmpresa: emp.NomeEmpresa || nomeEmp,
          cnpj: result.cnpj || emp.CNPJ || formatCNPJ(cnpjDigitos),
          urlApi: '',
          tipoPessoa: u.TipoPessoa || 'A',
          tipoPessoaAtivo: u.TipoPessoaAtivo || 'Administrador',
          codigo: String(result.codigo ?? u.Codigo ?? 1),
          nomeUsuario: u.Nome || u.NomeUsuario || nomeAdm,
          token: result.token,
          isSuperAdmin: Boolean(u.IsSuperAdmin),
        };
        setSegundosRedirect(6);
        setCadastroConcluido(userData);
      } else {
        setError(result?.mensagem || 'Não foi possível concluir o cadastro.');
      }
    } catch (err: any) {
      setError(err?.message || 'Erro ao cadastrar empresa. Tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  const cadastroInputStyle = {
    width: '100%',
    padding: '12px 14px',
    borderRadius: '10px',
    border: '1.5px solid #ced4da',
    fontSize: '0.94rem',
    outline: 'none',
    color: '#343a40',
    background: '#ffffff',
  } as const;

  return (
    <div style={{
      background: '#f8f9fe',
      minHeight: '100vh',
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      padding: '24px 16px',
    }}>
      {/* Card de Login / Cadastro Limpo */}
      <div style={{
        width: '100%',
        maxWidth: '420px',
        background: '#ffffff',
        borderRadius: '24px',
        boxShadow: '0 10px 30px rgba(140, 44, 245, 0.08)',
        border: '1.5px solid #eaeaea',
        display: 'flex',
        flexDirection: 'column',
        padding: modo === 'cadastro' ? '32px 28px' : '40px 28px',
        position: 'relative',
      }}>
        {/* Botão de engrenagem para configurar API (oculto em produção por segurança) */}
        {!import.meta.env.PROD && (
          <button
            type="button"
            onClick={() => setShowApiConfig(!showApiConfig)}
            style={{
              position: 'absolute',
              top: '20px',
              right: '20px',
              background: 'none',
              border: 'none',
              color: '#adb5bd',
              cursor: 'pointer',
              padding: '4px',
              transition: 'color 0.2s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.color = '#8c2cf5')}
            onMouseLeave={(e) => (e.currentTarget.style.color = '#adb5bd')}
            title="Configurar URL da API"
          >
            <Settings size={20} />
          </button>
        )}

        {!import.meta.env.PROD && showApiConfig && (
          <div style={{
            background: '#f8f9fa',
            padding: '16px',
            borderRadius: '16px',
            border: '1.5px solid #ced4da',
            marginBottom: '24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}>
            <label style={{ fontSize: '0.78rem', fontWeight: 700, color: '#495057' }}>URL da API Customizada (Localtunnel/Ngrok):</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                type="text"
                value={customApiUrl}
                onChange={(e) => setCustomApiUrl(e.target.value)}
                placeholder="https://..."
                style={{
                  flex: 1,
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1.5px solid #ced4da',
                  fontSize: '0.85rem',
                  outline: 'none',
                }}
              />
              <button
                type="button"
                onClick={handleSaveApiUrl}
                style={{
                  background: '#8c2cf5',
                  color: 'white',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '8px 14px',
                  fontSize: '0.85rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Salvar
              </button>
            </div>
            <p style={{ margin: 0, fontSize: '0.7rem', color: '#868e96' }}>Deixe vazio para usar o padrão (.env ou local).</p>
          </div>
        )}

        {/* Logo MagicRoute */}
        <div style={{ display: 'flex', justifyContent: 'center', marginBottom: modo === 'cadastro' ? '16px' : '32px' }}>
          <div style={{ position: 'relative', width: modo === 'cadastro' ? '72px' : '120px', height: modo === 'cadastro' ? '72px' : '120px' }}>
            <svg viewBox="0 0 100 100" style={{ width: '100%', height: '100%' }}>
              <path d="M50,15 C35,15 25,27 25,40 C25,58 50,85 50,85 C50,85 75,58 75,40 C75,27 65,15 50,15 Z" fill="none" stroke="#8c2cf5" strokeWidth="6" />
              <circle cx="50" cy="40" r="12" fill="#8c2cf5" />
              <path d="M20,80 C35,65 65,95 80,80" fill="none" stroke="#8c2cf5" strokeWidth="5" strokeLinecap="round" />
              <circle cx="20" cy="80" r="5" fill="#8c2cf5" />
              <circle cx="80" cy="80" r="5" fill="#8c2cf5" />
            </svg>
          </div>
        </div>

        {cadastroConcluido ? (
          /* Confirmação limpa pós-cadastro exibindo o Código de Acesso: 1 */
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', textAlign: 'center' }}>
            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <CheckCircle2 size={44} color="#16a34a" />
            </div>

            <div>
              <h2 style={{ margin: '0 0 6px 0', fontSize: '1.35rem', fontWeight: 600, color: '#212529' }}>
                Empresa cadastrada!
              </h2>
              <p style={{ margin: 0, fontSize: '0.88rem', color: '#6c757d', lineHeight: 1.45 }}>
                Sua conta de Administrador já está ativa e pronta para uso.
              </p>
            </div>

            <div style={{
              background: '#f8f9fa',
              border: '1px solid #e9ecef',
              borderRadius: '12px',
              padding: '14px 16px',
              textAlign: 'left',
              display: 'flex',
              flexDirection: 'column',
              gap: '8px',
              fontSize: '0.88rem',
              color: '#495057',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ color: '#6c757d' }}>Empresa</span>
                <strong style={{ color: '#212529', textAlign: 'right' }}>{cadastroConcluido.nomeEmpresa}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ color: '#6c757d' }}>CNPJ</span>
                <strong style={{ color: '#212529' }}>{cadastroConcluido.cnpj}</strong>
              </div>
              <div style={{
                borderTop: '1px solid #e9ecef',
                paddingTop: '8px',
                marginTop: '2px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}>
                <span style={{ color: '#495057', fontWeight: 600 }}>Código de Acesso</span>
                <span style={{
                  fontSize: '1.15rem',
                  fontWeight: 700,
                  color: '#8c2cf5',
                  background: 'rgba(140, 44, 245, 0.08)',
                  padding: '2px 12px',
                  borderRadius: '8px',
                }}>
                  {cadastroConcluido.codigo}
                </span>
              </div>
            </div>

            <p style={{ margin: 0, fontSize: '0.8rem', color: '#6c757d' }}>
              Guarde o código <strong>{cadastroConcluido.codigo}</strong> para seus próximos logins como Administrador.
            </p>

            <button
              type="button"
              onClick={() => acessarPainelAposCadastro(cadastroConcluido)}
              style={{
                width: '100%',
                background: '#8c2cf5',
                color: '#ffffff',
                border: 'none',
                padding: '13px 20px',
                borderRadius: '10px',
                fontSize: '0.98rem',
                fontWeight: 600,
                cursor: 'pointer',
                boxShadow: '0 4px 10px rgba(140, 44, 245, 0.25)',
              }}
            >
              Acessar Painel {segundosRedirect > 0 ? `(${segundosRedirect}s)` : ''}
            </button>
          </div>
        ) : modo === 'login' ? (
          <>
            {/* Título Login */}
            <h2 style={{
              textAlign: 'center',
              fontSize: '2rem',
              fontWeight: '500',
              color: '#333',
              marginBottom: '32px',
              fontFamily: 'sans-serif'
            }}>
              Login
            </h2>

            {/* Formulário de Login */}
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
              {/* Tipo de acesso */}
              <div style={{ position: 'relative' }}>
                <select
                  value={tipoPessoa}
                  onChange={(e) => setTipoPessoa(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '16px',
                    borderRadius: '12px',
                    border: '2px solid #8c2cf5',
                    background: '#ffffff',
                    fontSize: '1rem',
                    color: '#495057',
                    outline: 'none',
                    appearance: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="Motorista">Motorista</option>
                  <option value="Administrador">Administrador</option>
                </select>
                <div style={{
                  position: 'absolute',
                  right: '16px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  pointerEvents: 'none',
                  borderLeft: '6px solid transparent',
                  borderRight: '6px solid transparent',
                  borderTop: '6px solid #8c2cf5',
                }} />
              </div>

              {/* CNPJ */}
              <div>
                <input
                  type="text"
                  placeholder="Informe o CNPJ"
                  value={cnpj}
                  onChange={(e) => handleCNPJChange(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '16px',
                    borderRadius: '12px',
                    border: '1.5px solid #ced4da',
                    fontSize: '1rem',
                    outline: 'none',
                    color: '#495057',
                  }}
                />
                {empresaInfo && (
                  <p style={{
                    fontSize: '0.8rem',
                    color: '#28a745',
                    marginTop: '6px',
                    paddingLeft: '4px',
                    fontWeight: 600
                  }}>
                    ✓ {empresaInfo.NomeEmpresa || empresaInfo.Empresa}
                  </p>
                )}
              </div>

              {/* Código e Senha em linha */}
              <div style={{ display: 'flex', gap: '12px' }}>
                <div style={{ width: '100px', flexShrink: 0 }}>
                  <input
                    type="text"
                    placeholder="Codigo"
                    value={codigo}
                    onChange={(e) => setCodigo(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '16px',
                      borderRadius: '12px',
                      border: '1.5px solid #ced4da',
                      fontSize: '1rem',
                      outline: 'none',
                      color: '#495057',
                      textAlign: 'center',
                    }}
                  />
                </div>

                <div style={{ flex: 1, position: 'relative' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    placeholder="Informe sua senha"
                    value={senha}
                    onChange={(e) => setSenha(e.target.value)}
                    style={{
                      width: '100%',
                      padding: '16px 44px 16px 16px',
                      borderRadius: '12px',
                      border: '1.5px solid #ced4da',
                      fontSize: '1rem',
                      outline: 'none',
                      color: '#495057',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    style={{
                      position: 'absolute',
                      right: '14px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      background: 'none',
                      border: 'none',
                      color: '#6c757d',
                      cursor: 'pointer',
                      padding: '4px',
                      display: 'flex',
                      alignItems: 'center',
                    }}
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              {error && (
                <p style={{
                  color: '#dc3545',
                  fontSize: '0.85rem',
                  padding: '10px 14px',
                  background: '#f8d7da',
                  borderRadius: '8px',
                  border: '1px solid #f5c6cb',
                  margin: '4px 0 0 0',
                  wordBreak: 'break-word',
                  userSelect: 'text',
                  WebkitUserSelect: 'text',
                }}>
                  {error}
                </p>
              )}

              {/* Mantenha-me conectado + Botão Entrar */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: '12px'
              }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '0.85rem', color: '#6c757d' }}>
                  <input
                    type="checkbox"
                    defaultChecked
                    style={{
                      width: '18px',
                      height: '18px',
                      accentColor: '#8c2cf5',
                      cursor: 'pointer',
                    }}
                  />
                  Mantenha-me Conectado
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  style={{
                    background: '#8c2cf5',
                    color: '#ffffff',
                    border: 'none',
                    padding: '12px 36px',
                    borderRadius: '8px',
                    fontSize: '1rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    boxShadow: '0 4px 10px rgba(140, 44, 245, 0.3)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    transition: 'all 0.2s ease',
                  }}
                >
                  {loading ? (
                    <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} />
                  ) : (
                    'Entrar'
                  )}
                </button>
              </div>
            </form>

            {/* Link discreto para cadastro de nova empresa */}
            <div style={{
              marginTop: '24px',
              paddingTop: '18px',
              borderTop: '1px solid #f1f3f5',
              textAlign: 'center',
              fontSize: '0.88rem',
              color: '#6c757d',
            }}>
              Não tem conta?{' '}
              <button
                type="button"
                onClick={() => alternarModo('cadastro')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#8c2cf5',
                  fontWeight: 600,
                  fontSize: '0.88rem',
                  cursor: 'pointer',
                  padding: '2px 4px',
                }}
              >
                Cadastre sua empresa
              </button>
            </div>
          </>
        ) : (
          <>
            {/* Título Cadastro */}
            <div style={{ textAlign: 'center', marginBottom: '20px' }}>
              <h2 style={{
                margin: '0 0 4px 0',
                fontSize: '1.45rem',
                fontWeight: 600,
                color: '#212529',
              }}>
                Cadastre sua empresa
              </h2>
              <p style={{ margin: 0, fontSize: '0.84rem', color: '#6c757d' }}>
                Crie sua conta de administrador para começar
              </p>
            </div>

            {/* Formulário de Cadastro */}
            <form onSubmit={handleCadastroSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <input
                type="text"
                placeholder="Nome da empresa *"
                value={cadNomeEmpresa}
                onChange={(e) => { setCadNomeEmpresa(e.target.value); setError(''); }}
                maxLength={150}
                required
                style={cadastroInputStyle}
              />

              <input
                type="text"
                inputMode="numeric"
                placeholder="CNPJ (00.000.000/0000-00) *"
                value={cadCnpj}
                onChange={(e) => { setCadCnpj(formatCNPJ(e.target.value)); setError(''); }}
                maxLength={18}
                required
                style={cadastroInputStyle}
              />

              <input
                type="text"
                placeholder="Nome do administrador *"
                value={cadNomeAdmin}
                onChange={(e) => { setCadNomeAdmin(e.target.value); setError(''); }}
                maxLength={100}
                required
                style={cadastroInputStyle}
              />

              <input
                type="email"
                placeholder="E-mail (opcional)"
                value={cadEmail}
                onChange={(e) => { setCadEmail(e.target.value); setError(''); }}
                maxLength={150}
                style={cadastroInputStyle}
              />

              <input
                type="tel"
                placeholder="Telefone / WhatsApp (opcional)"
                value={cadTelefone}
                onChange={(e) => { setCadTelefone(formatTelefone(e.target.value)); setError(''); }}
                maxLength={16}
                style={cadastroInputStyle}
              />

              <div style={{ position: 'relative' }}>
                <input
                  type={showCadPassword ? 'text' : 'password'}
                  placeholder="Senha (mínimo 6 caracteres) *"
                  value={cadSenha}
                  onChange={(e) => { setCadSenha(e.target.value); setError(''); }}
                  minLength={6}
                  maxLength={100}
                  required
                  style={{ ...cadastroInputStyle, paddingRight: '42px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowCadPassword(!showCadPassword)}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#6c757d',
                    cursor: 'pointer',
                    padding: '4px',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  {showCadPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>

              <div style={{ position: 'relative' }}>
                <input
                  type={showCadConfirmPassword ? 'text' : 'password'}
                  placeholder="Confirmar senha *"
                  value={cadConfirmarSenha}
                  onChange={(e) => { setCadConfirmarSenha(e.target.value); setError(''); }}
                  minLength={6}
                  maxLength={100}
                  required
                  style={{ ...cadastroInputStyle, paddingRight: '42px' }}
                />
                <button
                  type="button"
                  onClick={() => setShowCadConfirmPassword(!showCadConfirmPassword)}
                  style={{
                    position: 'absolute',
                    right: '12px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    color: '#6c757d',
                    cursor: 'pointer',
                    padding: '4px',
                    display: 'flex',
                    alignItems: 'center',
                  }}
                >
                  {showCadConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>

              {error && (
                <p style={{
                  color: '#dc3545',
                  fontSize: '0.84rem',
                  padding: '10px 12px',
                  background: '#f8d7da',
                  borderRadius: '8px',
                  border: '1px solid #f5c6cb',
                  margin: '2px 0 0 0',
                  wordBreak: 'break-word',
                }}>
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                style={{
                  width: '100%',
                  background: '#8c2cf5',
                  color: '#ffffff',
                  border: 'none',
                  padding: '13px 20px',
                  borderRadius: '10px',
                  fontSize: '0.98rem',
                  fontWeight: 600,
                  cursor: loading ? 'not-allowed' : 'pointer',
                  boxShadow: '0 4px 10px rgba(140, 44, 245, 0.28)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  marginTop: '6px',
                  opacity: loading ? 0.85 : 1,
                }}
              >
                {loading ? (
                  <>
                    <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} />
                    Cadastrando...
                  </>
                ) : (
                  'Cadastrar Empresa'
                )}
              </button>
            </form>

            {/* Link discreto para voltar ao Login */}
            <div style={{
              marginTop: '18px',
              paddingTop: '14px',
              borderTop: '1px solid #f1f3f5',
              textAlign: 'center',
              fontSize: '0.86rem',
              color: '#6c757d',
            }}>
              Já tenho conta?{' '}
              <button
                type="button"
                onClick={() => alternarModo('login')}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#8c2cf5',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                  padding: '2px 4px',
                }}
              >
                Voltar ao login
              </button>
            </div>
          </>
        )}

        <div style={{ textAlign: 'center', marginTop: '16px' }}>
          <button
            type="button"
            onClick={() => navigate('/privacidade')}
            style={{
              background: 'none',
              border: 'none',
              color: '#868e96',
              fontSize: '0.78rem',
              cursor: 'pointer',
              textDecoration: 'underline',
              padding: '4px 8px',
            }}
          >
            Política de Privacidade
          </button>
        </div>
      </div>
    </div>
  );
}
