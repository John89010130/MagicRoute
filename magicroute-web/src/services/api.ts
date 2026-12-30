import { Capacitor } from '@capacitor/core';
import { getAuthToken } from '../contexts/AuthContext';

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  params?: Record<string, string | number | undefined>;
  body?: Record<string, any>;
  json?: boolean;
  keepalive?: boolean;
}

// Limpar URLs legadas/inseguras salvas no LocalStorage dos clientes
try {
  const savedUrl = localStorage.getItem('CUSTOM_API_URL');
  if (savedUrl) {
    if (
      savedUrl.includes('ngrok') ||
      savedUrl.includes('loca.lt') ||
      savedUrl.includes('localhost') ||
      savedUrl.includes('127.0.0.1') ||
      (typeof window !== 'undefined' && window.location.protocol === 'https:' && savedUrl.startsWith('http:'))
    ) {
      localStorage.removeItem('CUSTOM_API_URL');
      console.log('[API] URL customizada legada/insegura removida do LocalStorage.');
    }
  }
} catch (e) {
  console.error('Erro ao limpar LocalStorage:', e);
}

async function apiRequest<T = any>(endpoint: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', params, body } = options;

  const isLocalDev =
    !Capacitor.isNativePlatform() &&
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  const baseUrl = (
    localStorage.getItem('CUSTOM_API_URL')?.trim() ||
    import.meta.env.VITE_API_URL?.trim() ||
    (isLocalDev ? 'http://localhost:3001' : 'https://api.startapp.net.br')
  ).replace(/\/$/, '');
  let url = `${baseUrl}${endpoint}`;

  // Injetar o skip do ngrok como parâmetro de query string (evita OPTIONS preflight CORS blocks)
  // Em requisições GET, injeta cache-buster (_t) para impedir cache do CapacitorHttp/Android WebView/proxies
  const queryParams: Record<string, string | number | undefined> = {
    ...params,
    'ngrok-skip-browser-warning': 'true',
    ...(method === 'GET' ? { _t: String(Date.now()) } : {}),
  };

  const searchParams = new URLSearchParams();
  Object.entries(queryParams).forEach(([key, value]) => {
    if (value !== undefined && value !== '') {
      searchParams.append(key, String(value));
    }
  });
  url += `?${searchParams.toString()}`;

  const headers: Record<string, string> = {
    'ngrok-skip-browser-warning': 'true',
  };
  const token = getAuthToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const fetchOptions: RequestInit = {
    method,
    headers,
    cache: 'no-store', // Prevent aggressive browser caching of GET requests
    credentials: 'include',
    keepalive: options.keepalive,
  };

  if (body) {
    if (method === 'POST' && !options.json) {
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
      fetchOptions.body = new URLSearchParams(
        Object.entries(body).reduce((acc, [k, v]) => ({ ...acc, [k]: v === undefined || v === null ? '' : String(v) }), {} as Record<string, string>)
      );
    } else {
      headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(body);
    }
  }

  const response = await fetch(url, fetchOptions);
  const text = await response.text();

  if (!response.ok) {
    let errMsg = `Erro ${response.status}`;
    let errorData: any = null;
    try {
      errorData = JSON.parse(text);
      errMsg = errorData.message || errorData.mensagem || errorData.erro || errMsg;
    } catch (e) {}

    // Assinatura vencida / bloqueada (HTTP 402): notifica o contexto global imediatamente
    if (response.status === 402) {
      try {
        window.dispatchEvent(new CustomEvent('magicroute:subscription_blocked', { detail: errorData }));
      } catch {}
    }

    // Sessão expirada ou inválida (fora dos endpoints públicos de auth): limpa estado e volta para o Login
    // Só derruba a sessão se a requisição realmente levou o mesmo token atualmente ativo (evita race condition pós-login)
    if (response.status === 401 && !endpoint.includes('/auth/login') && !endpoint.includes('/auth/cadastrar-empresa')) {
      const currentToken = getAuthToken();
      if (token && (!currentToken || currentToken === token)) {
        try {
          localStorage.removeItem('magicroute_user');
          localStorage.removeItem('gps_tracking_active');
          window.dispatchEvent(new CustomEvent('parar-gps'));
          window.dispatchEvent(new CustomEvent('magicroute:unauthorized'));
          if (typeof window !== 'undefined' && window.location.hash !== '#/' && window.location.hash !== '') {
            window.location.hash = '#/';
          }
        } catch {}
      }
    }

    const apiErr: any = new Error(errMsg);
    apiErr.status = response.status;
    apiErr.data = errorData;
    throw apiErr;
  }

  try {
    return text ? JSON.parse(text) : ({} as any);
  } catch (parseErr) {
    return text as any;
  }
}

// ==========================================
// Auth APIs
// ==========================================

export async function buscarEmpresaPorCNPJ(cnpj: string) {
  return apiRequest('/UrlCliente', { params: { CNPJ: cnpj } });
}

export async function loginUsuario(idEmpresa: string, tipoPessoa: string, codigo: string, senha: string) {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    json: true,
    body: { IdEmpresa: idEmpresa, TipoPessoa: tipoPessoa, Codigo: codigo, Senha: senha },
  });
}

export async function cadastrarEmpresa(payload: {
  nomeEmpresa: string;
  cnpj: string;
  nomeAdmin: string;
  senha: string;
  email?: string;
  telefone?: string;
}) {
  return apiRequest('/api/auth/cadastrar-empresa', {
    method: 'POST',
    json: true,
    body: payload,
  });
}

export async function trocarPerfilUsuario(tipoPessoaAtivo: 'Administrador' | 'Motorista') {
  return apiRequest('/api/auth/trocar-perfil', {
    method: 'POST',
    json: true,
    body: { tipoPessoaAtivo },
  });
}

export async function buscarEmpresaRotas(cnpj: string) {
  return apiRequest('/empresa', { params: { cnpj } });
}

export async function loginMotorista(bd: string, codigoMotorista: number, senhaMotorista: number) {
  return apiRequest('/LoginMotorista', {
    params: { bd, CodigoMotorista: codigoMotorista, SenhaMotorista: senhaMotorista },
  });
}

// ==========================================
// Entregas APIs (MagicRoute)
// ==========================================

export async function buscarEntregasPorData(
  idEmpresa: string,
  codigoMotorista: string,
  dataInicial?: string,
  dataFinal?: string,
  ignorarData?: boolean,
  incluirEmAndamento?: boolean
) {
  return apiRequest('/BuscaEntregasData', {
    params: {
      IdEmpresa: idEmpresa,
      CodigoMotorista: codigoMotorista,
      DataIncial: dataInicial,
      DataFinal: dataFinal,
      ignorarData: ignorarData ? 'true' : undefined,
      incluirEmAndamento: incluirEmAndamento ? 'true' : undefined,
    },
  });
}

export async function buscarEntregasPorLote(
  idEmpresa: string,
  codigoMotorista: string,
  idLote: string
) {
  return apiRequest('/BuscaEntregasIDLote', {
    params: { IdEmpresa: idEmpresa, CodigoMotorista: codigoMotorista, IDLote: idLote },
  });
}

export async function roteirizarLote(idEmpresa: string, idLote: string, otimizarRota: string, horaSaida: string = '', tempoAtendimento: string = '', usuarioNome: string = '') {
  return apiRequest('/api/entregas/roteirizar', {
    method: 'POST',
    body: { IDEmpresa: idEmpresa, IDLote: idLote, OtimizarRota: otimizarRota, HoraSaida: horaSaida, TempoAtendimento: tempoAtendimento, UsuarioNome: usuarioNome },
  });
}

export async function salvarHoraSaidaLote(idEmpresa: string, idLote: string, horaSaida: string) {
  return apiRequest('/api/entregas/salvar-hora-saida', {
    method: 'PATCH',
    body: { IDEmpresa: idEmpresa, IDLote: idLote, HoraSaida: horaSaida },
  });
}

export async function salvarTempoAtendimentoLote(idEmpresa: string, idLote: string, tempoAtendimento: string) {
  return apiRequest('/api/entregas/salvar-tempo-atendimento', {
    method: 'PATCH',
    body: { IDEmpresa: idEmpresa, IDLote: idLote, TempoAtendimento: tempoAtendimento },
  });
}

export async function salvarDataLote(idEmpresa: string, idLote: string, dataLote: string) {
  return apiRequest('/api/entregas/salvar-data-lote', {
    method: 'PATCH',
    body: { IDEmpresa: idEmpresa, IDLote: idLote, DataLote: dataLote },
  });
}

export async function alterarMotoristaLote(idEmpresa: string, idLote: string, codigoMotorista: number) {
  return apiRequest('/api/entregas/alterar-motorista', {
    method: 'PATCH',
    body: { IDEmpresa: idEmpresa, IDLote: idLote, CodigoMotorista: codigoMotorista },
  });
}

export async function buscarConfiguracoes(idEmpresa: string) {
  return apiRequest(`/api/configuracoes/empresa/${idEmpresa}`, {
    method: 'GET',
  });
}

export async function salvarConfiguracoes(
  idEmpresa: string,
  tempoAtendimentoPadrao: string,
  permiteMotoristaRoteirizar?: boolean,
  jornadaPadrao?: any,
  fusoHorario?: string
) {
  return apiRequest('/api/configuracoes/empresa', {
    method: 'PATCH',
    json: true,
    body: {
      IDEmpresa: idEmpresa,
      TempoAtendimentoPadrao: tempoAtendimentoPadrao,
      PermiteMotoristaRoteirizar: permiteMotoristaRoteirizar,
      ...(jornadaPadrao !== undefined ? { JornadaPadrao: jornadaPadrao } : {}),
      ...(fusoHorario !== undefined ? { FusoHorario: fusoHorario } : {}),
    },
  });
}

export async function atualizarSequencia(
  idEmpresa: string,
  idLote: string,
  nrNotaFiscal: string,
  sequencia: number,
  numeroPedido?: string,
  sequenciaOriginal?: number,
  sequenciasLote?: any[]
) {
  if (sequenciasLote && sequenciasLote.length > 0) {
    return apiRequest('/AtualizaSequencia', {
      method: 'POST',
      json: true,
      body: { IDEmpresa: idEmpresa, IDLote: idLote, Sequencias: sequenciasLote },
    });
  }
  return apiRequest('/AtualizaSequencia', {
    method: 'POST',
    json: true,
    body: {
      IDEmpresa: idEmpresa,
      IDLote: idLote,
      NrNotaFiscal: nrNotaFiscal,
      NumeroPedido: numeroPedido,
      SequenciaOriginal: sequenciaOriginal,
      Sequencia: sequencia
    },
  });
}

export async function gravarEvento(
  codigoUsuario: string,
  codigoMotorista: string,
  tipoEvento: string,
  chave: string
) {
  return apiRequest('/api/entregas/gravar-evento', {
    method: 'POST',
    body: { CodigoUsuario: codigoUsuario, CodigoMotorista: codigoMotorista, TipoEvento: tipoEvento, Chave: chave },
    keepalive: true,
  });
}

export async function registrarOcorrenciaEntrega(payload: {
  IDLote: string | number;
  NumeroPedido?: string;
  NrNotaFiscal?: string;
  Motivo: string;
  Observacao?: string;
}) {
  return apiRequest('/api/entregas/registrar-ocorrencia', {
    method: 'POST',
    json: true,
    body: {
      ...payload,
      IDLote: Number(payload.IDLote),
    },
  });
}

// ==========================================
// Lotes e Entregas Pendentes (App Rotas)
// ==========================================

export async function buscarLotes(bd: string, codigoMotorista: number, dataEntrega: string) {
  return apiRequest('/Lotes', {
    params: { bd, CodigoMotorista: codigoMotorista, DataEntrega: dataEntrega },
  });
}

export async function buscarEntregasPendentes(bd: string, idLote: number) {
  return apiRequest('/EntregasPendentes', { params: { bd, IdLote: idLote } });
}

// ==========================================
// Dashboard
// ==========================================

export async function buscarDashboard(idEmpresa: string) {
  return apiRequest('/Dashboard', { params: { IdEmpresa: idEmpresa } });
}

export async function criarNovaRota(
  idEmpresa: number,
  codigoMotorista: number,
  codigoVeiculo: number,
  codigoLocalSaida: number = 0,
  codigoLocalChegada: number = 0,
  codigoUsuario: number = 1
) {
  return apiRequest('/CriaLote', {
    method: 'POST',
    body: {
      IdEmpresa: idEmpresa,
      CodigoMotorista: codigoMotorista,
      CodigoVeiculo: codigoVeiculo,
      CodigoLocalSaida: codigoLocalSaida,
      CodigoLocalChegada: codigoLocalChegada,
      CodigoUsuario: codigoUsuario,
    }
  });
}

export async function adicionarEntrega(body: any) {
  return apiRequest('/AdicionarEntrega', { method: 'POST', body });
}

export async function importarEntregasLote(body: { IdEmpresa: string; IDLote: string; Entregas: any[]; UsuarioNome: string }) {
  return apiRequest('/api/entregas/importar-lote', { method: 'POST', body, json: true });
}

export async function importarRotasExcel(body: {
  IdEmpresa: number;
  UsuarioNome: string;
  CodigoUsuario: number;
  RemoverAusentes: boolean;
  Rotas: any[];
}) {
  return apiRequest('/api/entregas/importar-rotas-excel', { method: 'POST', body, json: true });
}

export async function editarEntrega(body: any) {
  return apiRequest('/EditarEntrega', { method: 'POST', body });
}

export async function excluirEntrega(body: any) {
  return apiRequest('/ExcluirEntrega', { method: 'POST', body });
}

export async function atualizarCoordenadasEntrega(body: any) {
  return apiRequest('/AtualizaCoordenadasEntrega', { method: 'POST', body });
}

export async function listarUsuarios(idEmpresa: string) {
  return apiRequest('/ListarUsuarios', { params: { IdEmpresa: idEmpresa } });
}

export async function adicionarUsuario(body: any) {
  return apiRequest('/AdicionarUsuario', { method: 'POST', json: true, body });
}

export async function editarUsuario(body: any) {
  return apiRequest('/EditarUsuario', { method: 'POST', json: true, body });
}

export async function excluirUsuario(body: any) {
  return apiRequest('/ExcluirUsuario', { method: 'POST', body });
}

// ==========================================
// Locais / Unidades de Saída
// ==========================================
export async function listarLocais(idEmpresa: string) {
  return apiRequest('/ListarLocais', { params: { IdEmpresa: idEmpresa } });
}

export async function adicionarLocal(body: any) {
  return apiRequest('/AdicionarLocal', { method: 'POST', body, json: true });
}

export async function editarLocal(body: any) {
  return apiRequest('/EditarLocal', { method: 'POST', body, json: true });
}

export async function excluirLocal(body: any) {
  return apiRequest('/ExcluirLocal', { method: 'POST', body });
}

export async function listarMotoristas(idEmpresa: string) {
  return apiRequest('/ListarMotoristas', { params: { IdEmpresa: idEmpresa } });
}

export async function listarVeiculos(idEmpresa: string) {
  return apiRequest('/ListarVeiculos', { params: { IdEmpresa: idEmpresa } });
}

export async function adicionarVeiculo(body: any) {
  return apiRequest('/AdicionarVeiculo', { method: 'POST', body });
}

export async function editarVeiculo(body: any) {
  return apiRequest('/EditarVeiculo', { method: 'POST', body });
}

export async function excluirVeiculo(body: any) {
  return apiRequest('/ExcluirVeiculo', { method: 'POST', body });
}

// ==========================================
// Logs e Notificações (LogsMagicRoute)
// ==========================================
export async function criarLog(idEmpresa: number, idLote: number | null, usuario: string, tipoAcao: string, descricao: string) {
  return apiRequest('/api/logs/criar', {
    method: 'POST',
    body: {
      IDEmpresa: idEmpresa,
      IDLote: idLote,
      Usuario: usuario,
      TipoAcao: tipoAcao,
      Descricao: descricao
    }
  });
}

export async function buscarLogs(idEmpresa: string, idLote?: number, apenasNaoLidos?: boolean) {
  return apiRequest('/api/logs', {
    params: {
      IdEmpresa: idEmpresa,
      IDLote: idLote ? String(idLote) : undefined,
      ApenasNaoLidos: apenasNaoLidos ? 'true' : 'false'
    }
  });
}

export async function marcarLogsLidos(idEmpresa: number, idLote?: number, ids?: number[]) {
  return apiRequest('/api/logs/marcar-lidos', {
    method: 'POST',
    body: {
      IDEmpresa: idEmpresa,
      IDLote: idLote,
      IDs: ids
    }
  });
}

export async function gravarPontoGPS(
  idEmpresa: string,
  idLote: string,
  numeroPedido: string,
  latitude: number,
  longitude: number,
  accuracy?: number,
  dataRegistro?: string
) {
  return apiRequest('/api/gps/gps-point', {
    method: 'POST',
    json: true,
    body: {
      IDEmpresa: idEmpresa,
      IDLote: idLote,
      NumeroPedido: numeroPedido,
      Latitude: latitude,
      Longitude: longitude,
      Accuracy: accuracy,
      ...(dataRegistro ? { DataRegistro: dataRegistro } : {}),
    },
    keepalive: true,
  });
}

export async function buscarPontosGPS(idLote: string, idEmpresa?: string | number) {
  return apiRequest(`/api/gps/gps-points/${idLote}`, {
    params: idEmpresa ? { IdEmpresa: String(idEmpresa) } : undefined,
  });
}

export async function finalizarLote(idEmpresa: string, idLote: string, usuarioNome: string) {
  return apiRequest('/api/entregas/finalizar-lote', {
    method: 'PATCH',
    body: { IDEmpresa: idEmpresa, IDLote: idLote, UsuarioNome: usuarioNome }
  });
}

export async function reabrirLote(idEmpresa: string, idLote: string, usuarioNome: string) {
  return apiRequest('/api/entregas/reabrir-lote', {
    method: 'PATCH',
    body: { IDEmpresa: idEmpresa, IDLote: idLote, UsuarioNome: usuarioNome }
  });
}

export async function buscarInfoLote(idLote: string | number) {
  return apiRequest(`/api/entregas/lote-info/${idLote}`, {
    method: 'GET',
  });
}

export async function salvarConfiguracaoJornadaLote(payload: {
  IDLote: string | number;
  PermiteIniciarAntes?: boolean | number;
  PermiteFinalizarAlmocoAntes?: boolean | number;
  PermiteEntregarPosExpediente?: boolean | number;
  AlmocoPosicaoJson?: any;
}) {
  return apiRequest('/api/entregas/configuracao-jornada-lote', {
    method: 'PATCH',
    json: true,
    body: {
      ...payload,
      IDLote: Number(payload.IDLote),
    },
  });
}

export async function alterarLiberacaoInicioLote(
  idEmpresa: string,
  idLote: string,
  liberadoInicio: 0 | 1,
  usuarioNome: string
) {
  return apiRequest('/api/entregas/liberar-inicio', {
    method: 'PATCH',
    body: {
      IDEmpresa: idEmpresa,
      IDLote: idLote,
      LiberadoInicio: liberadoInicio,
      UsuarioNome: usuarioNome,
    },
  });
}

// ==========================================
// Retorno à Base, Finalização pelo Motorista e Pausas
// ==========================================

export async function iniciarRetornoBase(idLote: string | number, nomeBase?: string) {
  return apiRequest('/api/entregas/iniciar-retorno-base', {
    method: 'POST',
    json: true,
    body: { IDLote: Number(idLote), NomeBase: nomeBase || '' },
  });
}

export async function motoristaFinalizarRota(
  idLote: string | number,
  coords?: { latitude: number; longitude: number } | null
) {
  return apiRequest('/api/entregas/motorista-finalizar-rota', {
    method: 'POST',
    json: true,
    body: {
      IDLote: Number(idLote),
      ...(coords ? { Latitude: coords.latitude, Longitude: coords.longitude } : {}),
    },
  });
}

export async function buscarPausasLote(idLote: string | number) {
  return apiRequest(`/api/entregas/pausas/${idLote}`, {
    method: 'GET',
  });
}

export async function iniciarPausaLote(
  idLote: string | number,
  motivo: string,
  descricao?: string,
  coords?: { latitude: number; longitude: number } | null,
  destinoDescanso?: 'DORMIR_PROXIMO' | 'BASE' | 'CASA'
) {
  return apiRequest('/api/entregas/pausas/iniciar', {
    method: 'POST',
    json: true,
    body: {
      IDLote: Number(idLote),
      Motivo: motivo,
      Descricao: descricao || '',
      ...(coords ? { Latitude: coords.latitude, Longitude: coords.longitude } : {}),
      ...(destinoDescanso ? { DestinoDescanso: destinoDescanso } : {}),
    },
  });
}

export async function finalizarPausaLote(idLote: string | number, idPausa?: number) {
  return apiRequest('/api/entregas/pausas/finalizar', {
    method: 'POST',
    json: true,
    body: {
      IDLote: Number(idLote),
      ...(idPausa ? { IDPausa: idPausa } : {}),
    },
  });
}

// ==========================================
// Assinaturas, Planos e Pagamentos InfinitePay
// ==========================================

export async function buscarMinhaAssinatura() {
  return apiRequest('/api/pagamentos/assinatura', { method: 'GET' });
}

export async function buscarHistoricoPagamentos() {
  return apiRequest('/api/pagamentos/historico', { method: 'GET' });
}

export async function criarCheckoutInfinitePay(codigoPlano: string) {
  return apiRequest('/api/pagamentos/checkout', {
    method: 'POST',
    json: true,
    body: { codigoPlano },
  });
}

export async function confirmarPagamentoInfinitePay(params: {
  order_nsu: string;
  transaction_nsu?: string;
  slug?: string;
  receipt_url?: string;
}) {
  return apiRequest('/api/pagamentos/confirmar', {
    method: 'POST',
    json: true,
    body: params,
  });
}

// ==========================================
// Painel Master (Super Admin)
// ==========================================

export async function masterListarEmpresas() {
  return apiRequest('/api/pagamentos/master/empresas', { method: 'GET' });
}

export async function masterAtualizarEmpresa(idEmpresa: number, payload: Record<string, any>) {
  return apiRequest(`/api/pagamentos/master/empresas/${idEmpresa}`, {
    method: 'PATCH',
    json: true,
    body: payload,
  });
}

export async function masterListarPlanos() {
  return apiRequest('/api/pagamentos/master/planos', { method: 'GET' });
}

export async function masterSalvarPlano(codigoPlano: string, payload: Record<string, any>) {
  return apiRequest(`/api/pagamentos/master/planos/${codigoPlano}`, {
    method: 'PUT',
    json: true,
    body: payload,
  });
}

export async function masterListarPagamentos(status?: string) {
  return apiRequest('/api/pagamentos/master/pagamentos', {
    method: 'GET',
    params: status && status !== 'TODOS' ? { status } : undefined,
  });
}

export async function masterVerificarPagamento(orderNsu: string) {
  return apiRequest(`/api/pagamentos/master/pagamentos/${encodeURIComponent(orderNsu)}/verificar`, {
    method: 'POST',
    json: true,
    body: {},
  });
}

export async function masterBuscarConfig() {
  return apiRequest('/api/pagamentos/master/config', { method: 'GET' });
}

export async function masterSalvarConfig(payload: Record<string, any>) {
  return apiRequest('/api/pagamentos/master/config', {
    method: 'PATCH',
    json: true,
    body: payload,
  });
}

// ==========================================
// Grupo Econômico / Multi-CNPJ
// ==========================================

export async function buscarGrupoEconomico() {
  return apiRequest('/api/pagamentos/grupo', { method: 'GET' });
}

export async function solicitarVinculoCnpjGrupo(payload: {
  cnpj: string;
  razaoSocial: string;
  observacao?: string;
  documentos: Array<{ nome: string; mimeType: string; base64: string }>;
}) {
  return apiRequest('/api/pagamentos/grupo/solicitar', {
    method: 'POST',
    json: true,
    body: payload,
  });
}

export async function masterListarVinculos(status?: string) {
  return apiRequest('/api/pagamentos/master/vinculos', {
    method: 'GET',
    params: status && status !== 'TODOS' ? { status } : undefined,
  });
}

export async function masterBaixarDocumentoVinculo(id: number, docIndex: number) {
  return apiRequest(`/api/pagamentos/master/vinculos/${id}/documento/${docIndex}`, {
    method: 'GET',
  });
}

export async function masterDecidirVinculo(
  id: number,
  payload: { acao: 'APROVAR' | 'REJEITAR'; motivoDecisao?: string; idEmpresaVinculada?: number | null }
) {
  return apiRequest(`/api/pagamentos/master/vinculos/${id}/decidir`, {
    method: 'POST',
    json: true,
    body: payload,
  });
}

export async function masterDesvincularEmpresa(idEmpresa: number) {
  return apiRequest(`/api/pagamentos/master/vinculos/desvincular/${idEmpresa}`, {
    method: 'POST',
    json: true,
    body: {},
  });
}
