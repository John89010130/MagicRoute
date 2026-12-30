import { useState, useEffect, useRef } from 'react';
import * as XLSX from 'xlsx';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useSubscription } from '../contexts/SubscriptionContext';
import { buscarEntregasPorLote, buscarInfoLote, alterarLiberacaoInicioLote, salvarConfiguracaoJornadaLote, roteirizarLote, salvarHoraSaidaLote, salvarTempoAtendimentoLote, salvarDataLote, gravarEvento, registrarOcorrenciaEntrega, atualizarSequencia, adicionarEntrega, editarEntrega, excluirEntrega, criarLog, buscarLogs, buscarPontosGPS, importarEntregasLote, buscarConfiguracoes, finalizarLote, reabrirLote, listarMotoristas, alterarMotoristaLote, iniciarRetornoBase, motoristaFinalizarRota, buscarPausasLote, iniciarPausaLote, finalizarPausaLote } from '../services/api';
import { ArrowLeft, Check, Navigation, Package, RefreshCw, Loader2, List, MapPin, CheckCircle2, RotateCcw, Edit, Trash2, Printer, Plus, Compass, History, Upload, XCircle, ArrowUp, ArrowDown, Pause, Play, Home, Clock, ArrowRight, Flag, Send, EyeOff, Utensils, Moon, Lock, AlertTriangle } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { adicionarGpsLog, ativarModoPiP, setEntregaAtivaPiP, abrirNavegacaoNativaComPiP } from '../hooks/useGpsTracker';
import { imprimirRomaneioLote } from '../utils/imprimirRomaneio';
import { isStatusEntregue, isStatusNaoEntregue, isStatusEmTransporte, isStatusTratada, isLoteConcluido, parseNumeroBR } from '../utils/statusEntrega';
import {
  AlmocoOverrideItem,
  AlmocoOverridesMap,
  DiaSemanaKey,
  JornadaMotoristaInfo,
  ResultadoCronogramaJornada,
  formatarDestinoDescanso,
  formatarRegressivo,
  isMotivoAlmoco,
  isMotivoDescanso,
  obterHorarioNoFuso,
  parseHHMM,
} from '../utils/jornada';

export default function Entregas() {
  const { user } = useAuth();
  const { podeUsar } = useSubscription();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const idLote = searchParams.get('idLote') || '';

  const [entregas, setEntregas] = useState<any[]>([]);
  const entregasRef = useRef<any[]>([]);
  const [permiteRoteirizar, setPermiteRoteirizar] = useState(false);
  const [showCelebration, setShowCelebration] = useState(false);
  const [loading, setLoading] = useState(true);
  const [roteirizando, setRoteirizando] = useState(false);
  const [isRouteForced, setIsRouteForced] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [formHoraSaida, setFormHoraSaida] = useState('');
  const [formTempoAtendimento, setFormTempoAtendimento] = useState('');
  const [formDataLote, setFormDataLote] = useState('');
  const [motoristas, setMotoristas] = useState<any[]>([]);
  const [selectedMotorista, setSelectedMotorista] = useState<string>('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [selectedEntrega, setSelectedEntrega] = useState<any>(null);

  // Modal de ocorrência ("Não entreguei")
  const [ocorrenciaEntrega, setOcorrenciaEntrega] = useState<any>(null);
  const [ocorrenciaMotivo, setOcorrenciaMotivo] = useState('');
  const [ocorrenciaObs, setOcorrenciaObs] = useState('');
  const [salvandoOcorrencia, setSalvandoOcorrencia] = useState(false);

  // Controle ViaCEP automático (evita chamadas duplicadas no onChange + onBlur)
  const [buscandoCep, setBuscandoCep] = useState(false);
  const ultimoCepBuscadoRef = useRef<string>('');

  // Form Fields
  const [formPedido, setFormPedido] = useState('');
  const [formNota, setFormNota] = useState('');
  const [formCliente, setFormCliente] = useState('');
  const [formEndereco, setFormEndereco] = useState('');
  const [formBairro, setFormBairro] = useState('');
  const [formCidade, setFormCidade] = useState('');
  const [formCep, setFormCep] = useState('');
  const [formUf, setFormUf] = useState('SP');
  const [formValor, setFormValor] = useState('0');
  const [formPagamento, setFormPagamento] = useState('A Faturar');
  const [formStatus, setFormStatus] = useState('Pendente');
  const [formObs, setFormObs] = useState('');
  const [formDocRecebedor, setFormDocRecebedor] = useState('');
  const [formNomeRecebimento, setFormNomeRecebimento] = useState('');
  const [formDataExigida, setFormDataExigida] = useState('');
  const [formHoraExigida, setFormHoraExigida] = useState('');
  const [formHoraInicio1, setFormHoraInicio1] = useState('');
  const [formHoraFim1, setFormHoraFim1] = useState('');
  const [formHoraInicio2, setFormHoraInicio2] = useState('');
  const [formHoraFim2, setFormHoraFim2] = useState('');
  const [formDataEntrega, setFormDataEntrega] = useState('');
  const [formLoading, setFormLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'entregas' | 'logs'>('entregas');
  const [loteLogs, setLoteLogs] = useState<any[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [gpsTrace, setGpsTrace] = useState<any>(null);
  const [loadingGpsTrace, setLoadingGpsTrace] = useState(false);

  // Modal de seleção de app de navegação
  const [showNavModal, setShowNavModal] = useState(false);
  const [navModalEntrega, setNavModalEntrega] = useState<any>(null);
  const [navModalAudio, setNavModalAudio] = useState<HTMLAudioElement | null>(null);

  // Estado de entrega ativa para widget flutuante e modo PiP nativo
  const [entregaEmTransporte, setEntregaEmTransporte] = useState<any>(null);
  const [widgetDismissed, setWidgetDismissed] = useState<boolean>(false);
  const widgetDismissedRef = useRef<boolean>(false);
  const [finalizandoKey, setFinalizandoKey] = useState<string | null>(null);
  const [iniciandoKey, setIniciandoKey] = useState<string | null>(null);
  const [isInPip, setIsInPip] = useState<boolean>(false);
  const fetchVersionRef = useRef<number>(0);

  // Modal "Deseja iniciar a próxima entrega?" (suporta entregas "Não Entregue" com Retentar ou Retornar à Base)
  const [proximaEntregaModal, setProximaEntregaModal] = useState<{
    concluida: any;
    proxima: any;
    restantes: number;
    somenteNaoEntregues?: boolean;
    qtdNaoEntregues?: number;
  } | null>(null);

  // Retorno à Base (2 Momentos)
  const [retornandoBase, setRetornandoBase] = useState<boolean>(false);
  const [finalizandoRota, setFinalizandoRota] = useState<boolean>(false);
  const [showRotaFinalizadaModal, setShowRotaFinalizadaModal] = useState<boolean>(false);
  const [resumoRotaFinalizada, setResumoRotaFinalizada] = useState<{ entregues: number; naoEntregues: number } | null>(null);

  // Pausas da Rota (Motorista + Admin)
  const [pausas, setPausas] = useState<any[]>([]);
  const [showPausaModal, setShowPausaModal] = useState<boolean>(false);
  const [pausaMotivo, setPausaMotivo] = useState<string>('Abastecimento');
  const [pausaDescricao, setPausaDescricao] = useState<string>('');
  const [pausaLoading, setPausaLoading] = useState<boolean>(false);
  const [acaoLoteLoading, setAcaoLoteLoading] = useState<boolean>(false);
  const [liberadoInicio, setLiberadoInicio] = useState<number>(0);
  const [liberacaoLoading, setLiberacaoLoading] = useState<boolean>(false);
  const [loteSituacaoFallback, setLoteSituacaoFallback] = useState<string>('Em Aberto');
  const [pausaElapsedSec, setPausaElapsedSec] = useState<number>(0);
  const pausaAnchorMsRef = useRef<number | null>(null);
  const pausasVersionRef = useRef<number>(0);

  // Controle de Jornada do Motorista (Flags da Carga, Relógio Servidor, Cronograma e Descanso)
  const [permiteIniciarAntes, setPermiteIniciarAntes] = useState<boolean>(false);
  const [permiteFinalizarAlmocoAntes, setPermiteFinalizarAlmocoAntes] = useState<boolean>(false);
  const [permiteEntregarPosExpediente, setPermiteEntregarPosExpediente] = useState<boolean>(false);
  const [almocoOverrides, setAlmocoOverrides] = useState<AlmocoOverridesMap>({});
  const [jornadaMotorista, setJornadaMotorista] = useState<JornadaMotoristaInfo | null>(null);
  const [cronogramaJornada, setCronogramaJornada] = useState<ResultadoCronogramaJornada | null>(null);
  const [serverOffsetMs, setServerOffsetMs] = useState<number>(0);
  const [serverNowMs, setServerNowMs] = useState<number>(() => Date.now());
  const [salvandoJornadaLote, setSalvandoJornadaLote] = useState<boolean>(false);
  const [showDescansoModal, setShowDescansoModal] = useState<boolean>(false);
  const [descansoLoading, setDescansoLoading] = useState<boolean>(false);
  const [descansoNavDestino, setDescansoNavDestino] = useState<'BASE' | 'CASA' | null>(null);
  const [pausaDestinoDescanso, setPausaDestinoDescanso] = useState<'DORMIR_PROXIMO' | 'BASE' | 'CASA'>('DORMIR_PROXIMO');
  const [jornadaCarregada, setJornadaCarregada] = useState<boolean>(false);
  const [draggedAlmocoDia, setDraggedAlmocoDia] = useState<number | null>(null);
  const jornadaInfoVersionRef = useRef<number>(0);

  const MOTIVOS_PAUSA = ['Abastecimento', 'Café / Lanche', 'Alimentação', 'Descanso', 'Manutenção', 'Outro'];

  const getEntregaKey = (ent: any, fallbackIdx?: number): string => {
    if (!ent) return String(fallbackIdx ?? '');
    const ped = String(ent.NumeroPedido || ent.NUMEROPEDIDO || '').trim();
    const nf = String(ent.NrNotaFiscal || ent.NRNOTAFISCAL || ent.NRDOCUMENTO || '').trim();
    const seqOrig = ent.SequenciaOriginal ?? ent.SEQUENCIAORIGINAL ?? '';
    if (ped && seqOrig !== '' && seqOrig !== null && seqOrig !== undefined) return `${ped}::${seqOrig}`;
    if (ped && nf) return `${ped}::${nf}`;
    if (ped) return ped;
    if (nf) return nf;
    if (seqOrig !== '' && seqOrig !== null && seqOrig !== undefined) return `seq::${seqOrig}`;
    return `idx::${fallbackIdx ?? 0}`;
  };

  const buildEntregaChave = (entrega: any): string => {
    const emp = entrega?.IDEmpresa || user?.idEmpresa || '';
    const identificador = entrega?.NumeroPedido || entrega?.NrNotaFiscal || entrega?.NRDOCUMENTO || '';
    return `${emp}${idLote}${identificador}`;
  };

  const aplicarFilaOfflineNaLista = (lista: any[]): any[] => {
    try {
      const saved = localStorage.getItem('magicroute_offline_events');
      if (!saved) return lista;
      const fila: any[] = JSON.parse(saved);
      if (!Array.isArray(fila) || fila.length === 0) return lista;

      return lista.map((ent) => {
        const emp = ent?.IDEmpresa || user?.idEmpresa || '';
        const ped = String(ent?.NumeroPedido || '').trim();
        const nf = String(ent?.NrNotaFiscal || ent?.NRDOCUMENTO || '').trim();
        const chavePed = ped ? `${emp}${idLote}${ped}` : '';
        const chaveNf = nf ? `${emp}${idLote}${nf}` : '';
        const eventosItem = fila.filter(
          (ev) => ev?.chave && (ev.chave === chavePed || ev.chave === chaveNf)
        );
        if (eventosItem.length === 0) return ent;

        let novoStatus = ent.StatusEntrega || ent.SITUACAOENTREGA || 'Pendente';
        for (const ev of eventosItem) {
          if (ev.tipoEvento === 'FimEntrega') novoStatus = 'Entregue';
          else if (ev.tipoEvento === 'InicioEntrega' && !isStatusEntregue(novoStatus)) novoStatus = 'Em Transporte';
          else if (ev.tipoEvento === 'LimpaInicioFinalEntrega') novoStatus = 'Pendente';
        }
        return { ...ent, StatusEntrega: novoStatus, SITUACAOENTREGA: novoStatus };
      });
    } catch {
      return lista;
    }
  };

  const isSameEntrega = (a: any, b: any): boolean => {
    if (!a || !b) return false;
    const pedA = String(a.NumeroPedido || a.NUMEROPEDIDO || '').trim();
    const pedB = String(b.NumeroPedido || b.NUMEROPEDIDO || '').trim();
    const nfA = String(a.NrNotaFiscal || a.NRNOTAFISCAL || a.NRDOCUMENTO || '').trim();
    const nfB = String(b.NrNotaFiscal || b.NRNOTAFISCAL || b.NRDOCUMENTO || '').trim();
    const seqA = a.SequenciaOriginal ?? a.SEQUENCIAORIGINAL;
    const seqB = b.SequenciaOriginal ?? b.SEQUENCIAORIGINAL;
    if (pedA && pedB) {
      if (pedA !== pedB) return false;
      if (seqA !== undefined && seqA !== null && seqB !== undefined && seqB !== null && String(seqA) !== '' && String(seqB) !== '') {
        return String(seqA) === String(seqB);
      }
      if (nfA && nfB) return nfA === nfB;
      return true;
    }
    if (nfA && nfB) return nfA === nfB;
    if (seqA !== undefined && seqA !== null && seqB !== undefined && seqB !== null) {
      return String(seqA) === String(seqB);
    }
    return false;
  };

  const getDestinoBase = () => {
    const primeira = entregasRef.current[0] || entregas[0] || {};
    const nome =
      primeira.NomeLocalChegadaBase ||
      primeira.LocalChegada ||
      primeira.LocalSaida ||
      'Depósito / Base';
    const partesEnd = [
      primeira.EnderecoLocalChegadaBase || primeira.EnderecoLocalChegada || primeira.EnderecoLocalSaida || '',
      primeira.BairroLocalChegadaBase || '',
      [primeira.CidadeLocalChegadaBase || '', primeira.UFLocalChegadaBase || ''].filter(Boolean).join('/'),
    ].filter(Boolean);
    const endereco = partesEnd.join(' - ') || nome;
    const latRaw =
      primeira.LatitudeLocalChegadaBase ??
      primeira.LatitudeLocalChegada ??
      primeira.LatitudeLocalSaida ??
      primeira.LatitudeChegada ??
      primeira.LatitudeSaida ??
      '';
    const lngRaw =
      primeira.LongitudeLocalChegadaBase ??
      primeira.LongitudeLocalChegada ??
      primeira.LongitudeLocalSaida ??
      primeira.LongitudeChegada ??
      primeira.LongitudeSaida ??
      '';
    const lat = latRaw !== null && latRaw !== undefined && String(latRaw) !== '0' ? String(latRaw) : '';
    const lng = lngRaw !== null && lngRaw !== undefined && String(lngRaw) !== '0' ? String(lngRaw) : '';
    return {
      nome,
      endereco,
      lat,
      lng,
      horaRetornoPrevista: formatarRetornoPrevisto(primeira.HoraRetornoPrevista || ''),
    };
  };

  const capturarCoordsRapidas = (timeoutMs: number = 2500): Promise<{ latitude: number; longitude: number } | null> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        resolve(null);
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, timeoutMs);

      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
          }
        },
        () => {
          if (!settled) {
            settled = true;
            clearTimeout(timer);
            resolve(null);
          }
        },
        { enableHighAccuracy: false, timeout: timeoutMs, maximumAge: 60000 }
      );
    });
  };

  const formatarHoraISO = (isoStr?: string | null, fallbackDate?: any): string => {
    const raw = String(isoStr || fallbackDate || '').trim();
    if (!raw) return '--:--';
    if (/^\d{2}:\d{2}$/.test(raw)) return raw;
    // ISO vindo do SQL Server (UTC): se não tiver Z nem offset explícito, trata como UTC (raw + 'Z') antes de converter para America/Sao_Paulo
    const isoUtc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(raw) && !/Z$|[+-]\d{2}:\d{2}$/.test(raw)
      ? `${raw}Z`
      : raw;
    try {
      const d = new Date(isoUtc);
      if (!isNaN(d.getTime())) {
        return d.toLocaleTimeString('pt-BR', {
          timeZone: 'America/Sao_Paulo',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    } catch {}
    const m = raw.match(/T(\d{2}:\d{2})/);
    if (m) return m[1];
    return '--:--';
  };

  const formatarDataISO = (isoStr?: string | null, fallbackDate?: any): string => {
    const raw = String(isoStr || fallbackDate || '').trim();
    if (!raw) return '—';
    const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    try {
      const d = new Date(raw);
      if (!isNaN(d.getTime())) return d.toLocaleDateString('pt-BR');
    } catch {}
    return '—';
  };

  const formatarCronometro = (totalSeconds: number): string => {
    const sec = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    if (h > 0) return `${pad(h)}:${pad(m)}:${pad(s)}`;
    return `${pad(m)}:${pad(s)}`;
  };

  const formatarDuracaoMin = (min?: number | null): string => {
    const m = Math.max(0, Number(min || 0));
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rem = m % 60;
    return rem > 0 ? `${h}h ${rem}min` : `${h}h`;
  };

  const pausaAtiva = pausas.find((p: any) => !p.DataHoraFim) || null;
  const pausaAtivaRef = useRef<any>(null);
  useEffect(() => {
    pausaAtivaRef.current = pausaAtiva;
  }, [pausaAtiva]);
  const totalMinutosPausa = pausas.reduce((acc: number, p: any) => {
    if (!p.DataHoraFim) {
      return acc + Math.max(0, Math.floor(pausaElapsedSec / 60));
    }
    return acc + Math.max(0, Number(p.DuracaoMinutos || 0));
  }, 0);
  const [offlineEventsCount, setOfflineEventsCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('magicroute_offline_events');
      return saved ? (JSON.parse(saved) as any[]).length : 0;
    } catch {
      return 0;
    }
  });

  const enfileirarEventoOffline = (ev: { codigoUsuario: string; codigoMotorista: string; tipoEvento: string; chave: string }) => {
    try {
      const saved = localStorage.getItem('magicroute_offline_events');
      const fila: any[] = saved ? JSON.parse(saved) : [];
      fila.push({ ...ev, criadoEm: new Date().toISOString() });
      localStorage.setItem('magicroute_offline_events', JSON.stringify(fila));
      setOfflineEventsCount(fila.length);
    } catch {}
  };

  const sincronizarEventosOffline = async () => {
    let fila: any[] = [];
    try {
      const saved = localStorage.getItem('magicroute_offline_events');
      fila = saved ? JSON.parse(saved) : [];
    } catch {
      localStorage.removeItem('magicroute_offline_events');
      setOfflineEventsCount(0);
      return;
    }
    if (fila.length === 0) return;

    const restantes: any[] = [];
    let sincronizouAlgum = false;
    for (let i = 0; i < fila.length; i++) {
      const item = fila[i];
      try {
        await gravarEvento(item.codigoUsuario, item.codigoMotorista, item.tipoEvento, item.chave);
        sincronizouAlgum = true;
      } catch (err: any) {
        const msg = String(err?.message || '');
        // Descarta erros 4xx permanentes (ex: entrega já removida), mantém falhas de rede/5xx
        if (!/Erro 4\d\d|não encontrada/i.test(msg)) {
          restantes.push(...fila.slice(i));
          break;
        }
      }
    }
    try {
      localStorage.setItem('magicroute_offline_events', JSON.stringify(restantes));
    } catch {}
    setOfflineEventsCount(restantes.length);
    if (sincronizouAlgum) {
      fetchEntregas(true);
    }
  };

  useEffect(() => {
    const handlePipChange = (e: Event) => {
      const ev = e as CustomEvent;
      setIsInPip(Boolean(ev.detail?.isInPip));
    };
    const handleOnlineOrVisible = () => {
      if (document.visibilityState === 'visible') {
        sincronizarEventosOffline();
      }
    };
    sincronizarEventosOffline();
    window.addEventListener('pip-change', handlePipChange);
    window.addEventListener('online', sincronizarEventosOffline);
    document.addEventListener('visibilitychange', handleOnlineOrVisible);
    return () => {
      window.removeEventListener('pip-change', handlePipChange);
      window.removeEventListener('online', sincronizarEventosOffline);
      document.removeEventListener('visibilitychange', handleOnlineOrVisible);
    };
  }, []);



  // States para Importação de Planilha
  const [showImportModal, setShowImportModal] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importData, setImportData] = useState<any[]>([]);
  const [importErrors, setImportErrors] = useState<string[]>([]);
  const [importLoading, setImportLoading] = useState(false);

  const handleDownloadTemplate = () => {
    const headers = [
      'NumeroPedido',
      'NrNotaFiscal',
      'NomeCliente',
      'EnderecoEntrega',
      'Bairro',
      'Cidade',
      'CEP',
      'UFEntrega',
      'ValorRecebido',
      'TipoPagamento',
      'DataEntrega',
      'LatitudeEntrega',
      'LongitudeEntrega',
      'Observacoes',
      'HoraRecebimentoInicio1',
      'HoraRecebimentoFim1',
      'HoraRecebimentoInicio2',
      'HoraRecebimentoFim2'
    ];
    
    // Duas linhas de exemplo prontas (uma com endereço, outra com lat/lng)
    const row1 = [
      'P001',
      'NF101A',
      'Cliente Exemplo 1',
      'Av. Paulista, 1000',
      'Bela Vista',
      'São Paulo',
      '01310-100',
      'SP',
      150.50,
      'Pix',
      '15/07/2026',
      '',
      '',
      'Cuidado ao descarregar no local',
      '08:00',
      '11:30',
      '',
      ''
    ];
    const row2 = [
      'P002',
      'NF102B',
      'Cliente Exemplo 2',
      '',
      '',
      '',
      '',
      '',
      0.00,
      'A Faturar',
      '15/07/2026',
      -23.5612,
      -46.6553,
      'Entregar para o porteiro',
      '',
      '',
      '',
      ''
    ];
    
    const worksheet = XLSX.utils.aoa_to_sheet([headers, row1, row2]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Entregas');
    XLSX.writeFile(workbook, `modelo_importacao_lote_${idLote}.xlsx`);
  };

  const processParsedRows = (headers: string[], dataRows: string[][]) => {
    const parsedItems: any[] = [];
    const errors: string[] = [];
    
    const colIndex = (name: string) => headers.findIndex(h => h.toLowerCase() === name.toLowerCase());
    
    const idxPedido = colIndex('NumeroPedido');
    const idxNota = colIndex('NrNotaFiscal');
    const idxCliente = colIndex('NomeCliente');
    const idxEndereco = colIndex('EnderecoEntrega');
    const idxBairro = colIndex('Bairro');
    const idxCidade = colIndex('Cidade');
    const idxCep = colIndex('CEP');
    const idxUf = colIndex('UFEntrega');
    const idxValor = colIndex('ValorRecebido');
    const idxPagamento = colIndex('TipoPagamento');
    const idxData = colIndex('DataEntrega');
    const idxLat = colIndex('LatitudeEntrega');
    const idxLng = colIndex('LongitudeEntrega');
    const idxObs = colIndex('Observacoes');
    const idxHInicio1 = colIndex('HoraRecebimentoInicio1');
    const idxHFim1 = colIndex('HoraRecebimentoFim1');
    const idxHInicio2 = colIndex('HoraRecebimentoInicio2');
    const idxHFim2 = colIndex('HoraRecebimentoFim2');
    
    if (idxPedido === -1 || idxNota === -1 || idxCliente === -1) {
      setImportErrors(['Cabeçalhos obrigatórios ausentes. Certifique-se de que a planilha possui as colunas: NumeroPedido, NrNotaFiscal, NomeCliente.']);
      return;
    }
    
    for (let i = 0; i < dataRows.length; i++) {
      const rowCells = dataRows[i];
      if (rowCells.every(c => !c.trim())) continue;
      
      const getValue = (idx: number) => (idx !== -1 && rowCells[idx] !== undefined) ? rowCells[idx] : '';
      
      const numLinha = i + 2;
      const pedido = getValue(idxPedido).trim();
      const nota = getValue(idxNota).trim();
      const cliente = getValue(idxCliente).trim();
      const endereco = getValue(idxEndereco).trim();
      const bairro = getValue(idxBairro).trim();
      const cidade = getValue(idxCidade).trim();
      const cep = getValue(idxCep).trim();
      const uf = getValue(idxUf).trim() || 'SP';
      const valorStr = getValue(idxValor).trim() || '0';
      const pagamento = getValue(idxPagamento).trim() || 'A Faturar';
      const dataStr = getValue(idxData).trim();
      const latStr = getValue(idxLat).trim();
      const lngStr = getValue(idxLng).trim();
      const obs = getValue(idxObs).trim();
      const hInicio1 = getValue(idxHInicio1).trim();
      const hFim1 = getValue(idxHFim1).trim();
      const hInicio2 = getValue(idxHInicio2).trim();
      const hFim2 = getValue(idxHFim2).trim();
      
      if (!pedido) {
        errors.push(`Linha ${numLinha}: Coluna 'NumeroPedido' está vazia.`);
        continue;
      }
      if (!nota) {
        errors.push(`Linha ${numLinha}: Coluna 'NrNotaFiscal' está vazia.`);
        continue;
      }
      if (!cliente) {
        errors.push(`Linha ${numLinha}: Coluna 'NomeCliente' está vazia.`);
        continue;
      }
      
      const latNum = parseFloat(latStr.replace(',', '.'));
      const lngNum = parseFloat(lngStr.replace(',', '.'));
      const hasCoords = !isNaN(latNum) && !isNaN(lngNum) && latNum !== 0 && lngNum !== 0;
      
      if (!endereco && !hasCoords) {
        errors.push(`Linha ${numLinha} (Pedido ${pedido}): Deve conter 'EnderecoEntrega' ou 'LatitudeEntrega' e 'LongitudeEntrega' válidos.`);
        continue;
      }
      
      const valor = parseNumeroBR(valorStr);
      if (valorStr !== '' && isNaN(valor)) {
        errors.push(`Linha ${numLinha} (Pedido ${pedido}): Coluna 'ValorRecebido' deve ser numérica (valor informado: '${valorStr}').`);
        continue;
      }
      
      parsedItems.push({
        NumeroPedido: pedido,
        NrNotaFiscal: nota,
        NomeCliente: cliente,
        EnderecoEntrega: endereco,
        Bairro: bairro,
        Cidade: cidade,
        CEP: cep,
        UFEntrega: uf,
        ValorRecebido: valor,
        TipoPagamento: pagamento,
        DataEntrega: dataStr,
        LatitudeEntrega: hasCoords ? String(latNum) : '',
        LongitudeEntrega: hasCoords ? String(lngNum) : '',
        Observacoes: obs,
        HoraRecebimentoInicio1: hInicio1,
        HoraRecebimentoFim1: hFim1,
        HoraRecebimentoInicio2: hInicio2,
        HoraRecebimentoFim2: hFim2
      });
    }
    
    setImportData(parsedItems);
    setImportErrors(errors);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFile(file);
    
    const reader = new FileReader();
    
    if (file.name.endsWith('.csv')) {
      reader.onload = (event) => {
        const text = event.target?.result as string;
        if (!text) return;
        
        const lines = text.split(/\r?\n/);
        if (lines.length <= 1) {
          setImportErrors(['A planilha está vazia ou sem cabeçalhos.']);
          return;
        }
        
        const headerLine = lines[0];
        let separator = ';';
        if (headerLine.includes(',') && !headerLine.includes(';')) {
          separator = ',';
        }
        
        const headers = headerLine.split(separator).map(h => h.replace(/^"|"$/g, '').trim());
        processParsedRows(headers, lines.slice(1).map(line => {
          if (separator === ';') {
            return line.split(';').map(c => c.replace(/^"|"$/g, '').trim());
          } else {
            const matches = line.match(/(".*?"|[^",\s]+)(?=\s*,|\s*$)/g);
            return matches ? matches.map(c => c.replace(/^"|"$/g, '').trim()) : line.split(',').map(c => c.trim());
          }
        }));
      };
      reader.readAsText(file, 'UTF-8');
    } else {
      reader.onload = (event) => {
        const data = new Uint8Array(event.target?.result as ArrayBuffer);
        const workbook = XLSX.read(data, { type: 'array' });
        const sheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[sheetName];
        
        const rows = XLSX.utils.sheet_to_json<any[]>(worksheet, { header: 1 });
        if (rows.length <= 1) {
          setImportErrors(['A planilha está vazia ou sem cabeçalhos.']);
          return;
        }
        
        const headers = (rows[0] as any[]).map(h => String(h || '').trim());
        const dataRows = rows.slice(1).map(row => {
          const formattedRow: string[] = [];
          for (let colIdx = 0; colIdx < headers.length; colIdx++) {
            formattedRow.push(row[colIdx] !== undefined ? String(row[colIdx]) : '');
          }
          return formattedRow;
        });
        
        processParsedRows(headers, dataRows);
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const handleConfirmImport = async () => {
    if (!user || !idLote || importData.length === 0) return;
    setImportLoading(true);
    try {
      const res = await importarEntregasLote({
        IdEmpresa: user.idEmpresa,
        IDLote: idLote,
        Entregas: importData,
        UsuarioNome: user.nomeUsuario
      });
      if (res && res.sucesso) {
        setShowImportModal(false);
        alert(res.mensagem || 'Importação realizada com sucesso!');
        await fetchEntregas(true);
        fetchInfoJornadaLote();
        fetchLoteLogs(true);
      } else {
        alert('Erro ao importar: ' + (res.erro || 'Desconhecido'));
      }
    } catch (err: any) {
      console.error(err);
      alert(err?.message || 'Erro ao importar entregas.');
    } finally {
      setImportLoading(false);
    }
  };

  const renderImportModal = () => {
    return (
      <div style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(15,23,42,0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 200,
        padding: '20px',
        boxSizing: 'border-box'
      }}>
        <div style={{
          background: '#ffffff',
          borderRadius: '20px',
          width: '100%',
          maxWidth: '580px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '28px',
          boxShadow: '0 25px 60px rgba(0,0,0,0.2)',
          display: 'flex',
          flexDirection: 'column',
          gap: '18px',
          fontFamily: "sans-serif",
          boxSizing: 'border-box'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid #f1f5f9', paddingBottom: '12px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: 700, color: '#1e293b' }}>Importar Planilha de Entregas</h3>
              <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>Selecione o arquivo Excel (.xlsx, .xls) ou CSV com as entregas.</p>
            </div>
            <span style={{ fontSize: '0.75rem', color: '#8c2cf5', background: '#f3f0ff', padding: '4px 8px', borderRadius: '4px', fontWeight: 600 }}>Lote #{idLote}</span>
          </div>

          {/* Passo 1: Download de Modelo */}
          <div style={{ background: '#f8f9fa', padding: '16px', borderRadius: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', border: '1px solid #e9ecef' }}>
            <div>
              <h5 style={{ margin: 0, fontSize: '0.85rem', color: '#495057', fontWeight: 700 }}>1. Planilha Modelo de Exemplo (.xlsx)</h5>
              <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: '#868e96' }}>Baixe o modelo pré-formatado para preencher.</p>
            </div>
            <button
              type="button"
              onClick={handleDownloadTemplate}
              style={{ background: '#ffffff', border: '1.5px solid #8c2cf5', color: '#8c2cf5', padding: '8px 14px', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              Baixar Modelo
            </button>
          </div>

          {/* Passo 2: Upload de Arquivo */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            <label style={{ fontSize: '0.75rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em' }}>2. Upload do Arquivo (.xlsx, .xls, .csv)</label>
            <input
              type="file"
              accept=".xlsx, .xls, .csv"
              onChange={handleFileChange}
              style={{ padding: '12px', borderRadius: '10px', border: '1.5px dashed #ced4da', background: '#f8f9fe', outline: 'none', cursor: 'pointer', fontSize: '0.85rem' }}
            />
          </div>

          {/* Resultados de Validação */}
          {(importData.length > 0 || importErrors.length > 0) && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h5 style={{ margin: 0, fontSize: '0.8rem', color: '#495057', fontWeight: 700 }}>Resumo do Processamento:</h5>
              
              {/* Sucesso */}
              {importData.length > 0 && (
                <div style={{ background: 'rgba(40, 167, 69, 0.1)', border: '1px solid rgba(40, 167, 69, 0.2)', padding: '10px 14px', borderRadius: '8px', color: '#28a745', fontSize: '0.8rem', display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 600 }}>
                  <Check size={16} /> ✓ {importData.length} entregas válidas e prontas para importação.
                </div>
              )}
              
              {/* Erros */}
              {importErrors.length > 0 && (
                <div style={{ background: 'rgba(220, 53, 69, 0.08)', border: '1px solid rgba(220, 53, 69, 0.15)', padding: '12px 14px', borderRadius: '8px', color: '#dc3545', fontSize: '0.8rem', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <strong style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>⚠️ Encontrados {importErrors.length} erros de validação:</strong>
                  <div style={{ maxHeight: '120px', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '4px', paddingLeft: '8px' }}>
                    {importErrors.map((err, idx) => (
                      <span key={idx}>• {err}</span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Botões de Ação */}
          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', paddingTop: '14px', borderTop: '1px solid #f1f5f9', marginTop: '8px' }}>
            <button
              onClick={() => setShowImportModal(false)}
              style={{ padding: '10px 18px', border: '1.5px solid #e2e8f0', borderRadius: '10px', background: '#fff', color: '#64748b', fontWeight: 700, cursor: 'pointer', fontSize: '0.875rem' }}
              disabled={importLoading}
            >
              Cancelar
            </button>
            <button
              onClick={handleConfirmImport}
              style={{ padding: '10px 24px', border: 'none', borderRadius: '10px', background: (importLoading || importData.length === 0) ? '#d1d5db' : 'linear-gradient(135deg, #8c2cf5, #6d28d9)', color: '#fff', fontWeight: 700, cursor: (importLoading || importData.length === 0) ? 'not-allowed' : 'pointer', fontSize: '0.875rem', boxShadow: (importLoading || importData.length === 0) ? 'none' : '0 4px 14px rgba(140,44,245,0.3)' }}
              disabled={importLoading || importData.length === 0}
            >
              {importLoading ? 'Importando...' : 'Confirmar Importação'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  const fetchLoteLogs = async (silent: boolean = false) => {
    if (!user || !idLote) return;
    if (!silent) setLoadingLogs(true);
    try {
      const data = await buscarLogs(user.idEmpresa, Number(idLote));
      setLoteLogs(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Erro ao buscar logs do lote:', err);
    } finally {
      if (!silent) setLoadingLogs(false);
    }
  };

  const fetchPausas = async () => {
    if (!user || !idLote) return;
    const reqVer = ++pausasVersionRef.current;
    try {
      const data = await buscarPausasLote(idLote);
      // Ignora resposta obsoleta caso já tenha ocorrido iniciar/retomar pausa mais recente
      if (reqVer !== pausasVersionRef.current) return;
      const list = Array.isArray(data) ? data : [];
      setPausas(list);
      const ativa = list.find((p: any) => !p.DataHoraFim) || null;
      pausaAtivaRef.current = ativa;
      if (ativa) {
        const segs =
          ativa.DuracaoSegundosAtual !== undefined && ativa.DuracaoSegundosAtual !== null
            ? Math.max(0, Number(ativa.DuracaoSegundosAtual))
            : Math.max(0, Number(ativa.DuracaoMinutos || 0) * 60);
        pausaAnchorMsRef.current = Date.now() - segs * 1000;
        setPausaElapsedSec(segs);
      } else {
        pausaAnchorMsRef.current = null;
        setPausaElapsedSec(0);
      }
    } catch (err) {
      console.error('Erro ao buscar pausas do lote:', err);
    }
  };

  const reverseGeocode = async (lat: number, lng: number, streetOnly = false): Promise<string> => {
    const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
    if (!apiKey) return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
    try {
      const res = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&key=${apiKey}`);
      const data = await res.json();
      if (data.status === 'OK' && data.results.length > 0) {
        const result = data.results[0];
        const routeComponent = result.address_components.find((c: any) => c.types.includes('route'));
        const streetNumberComponent = result.address_components.find((c: any) => c.types.includes('street_number'));
        
        if (routeComponent) {
          if (streetOnly) return routeComponent.long_name;
          const num = streetNumberComponent ? `, ${streetNumberComponent.long_name}` : '';
          return `${routeComponent.long_name}${num}`;
        }
        return result.formatted_address.split(',')[0];
      }
    } catch (e) {
      console.error('Erro no reverseGeocode:', e);
    }
    return `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  };

  const fetchAndProcessGpsTrace = async (pedido: string) => {
    if (!idLote) return;
    if (!podeUsar('gps_ao_vivo')) {
      setGpsTrace(null);
      return;
    }
    setLoadingGpsTrace(true);
    setGpsTrace(null);
    try {
      const allPoints = await buscarPontosGPS(idLote, user?.idEmpresa);
      const deliveryPoints = (allPoints || []).filter((p: any) => p.NumeroPedido === pedido);
      
      if (deliveryPoints.length === 0) {
        setGpsTrace(null);
        return;
      }

      // 1. Ponto Inicial (Partida)
      const firstPt = deliveryPoints[0];
      const startAddress = await reverseGeocode(firstPt.Latitude, firstPt.Longitude);
      const startTime = new Date(firstPt.DataRegistro).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      // 2. Ponto Final (Chegada)
      const lastPt = deliveryPoints[deliveryPoints.length - 1];
      const endAddress = await reverseGeocode(lastPt.Latitude, lastPt.Longitude);
      const endTime = new Date(lastPt.DataRegistro).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

      // 3. Pontos intermediários
      const intermediateStreets: string[] = [];
      const sampledPoints: any[] = [];
      
      // Amostragem para evitar estouro da cota de requisições do Google
      const step = Math.max(1, Math.floor(deliveryPoints.length / 8));
      for (let i = 1; i < deliveryPoints.length - 1; i += step) {
        sampledPoints.push(deliveryPoints[i]);
      }

      for (const pt of sampledPoints) {
        const street = await reverseGeocode(pt.Latitude, pt.Longitude, true);
        if (
          street && 
          !intermediateStreets.includes(street) && 
          street !== startAddress.split(',')[0] && 
          street !== endAddress.split(',')[0]
        ) {
          intermediateStreets.push(street);
        }
      }

      setGpsTrace({
        start: { address: startAddress, time: startTime },
        end: { address: endAddress, time: endTime },
        streets: intermediateStreets
      });
    } catch (err) {
      console.error('Erro ao processar histórico de trajeto:', err);
    } finally {
      setLoadingGpsTrace(false);
    }
  };

  // Integração de busca automática por CEP (ViaCEP) ao completar 8 dígitos ou sair do campo
  const buscarCepViaCep = async (cepValor: string) => {
    const cepLimpo = cepValor.replace(/\D/g, '');
    if (cepLimpo.length !== 8 || ultimoCepBuscadoRef.current === cepLimpo) return;
    ultimoCepBuscadoRef.current = cepLimpo;
    setBuscandoCep(true);
    try {
      const res = await fetch(`https://viacep.com.br/ws/${cepLimpo}/json/`);
      const data = await res.json();
      if (!data.erro) {
        setFormEndereco(data.logradouro || '');
        setFormBairro(data.bairro || '');
        setFormCidade(data.localidade || '');
        setFormUf(data.uf || 'SP');
      }
    } catch (err) {
      console.error('Erro ao buscar CEP:', err);
      ultimoCepBuscadoRef.current = '';
    } finally {
      setBuscandoCep(false);
    }
  };

  const handleCepChange = (valor: string) => {
    const formatted = formatCEP(valor);
    setFormCep(formatted);
    const digits = formatted.replace(/\D/g, '');
    if (digits.length < 8) {
      ultimoCepBuscadoRef.current = '';
    } else if (digits.length === 8) {
      buscarCepViaCep(formatted);
    }
  };

  const handleCepBlur = async () => {
    await buscarCepViaCep(formCep);
  };

  const handleOpenAdd = () => {
    setFormPedido('');
    setFormNota('');
    setFormCliente('');
    setFormEndereco('');
    setFormBairro('');
    setFormCidade('Americana');
    setFormCep('');
    setFormUf('SP');
    setFormValor('0');
    setFormPagamento('A Faturar');
    setFormStatus('Pendente');
    setFormObs('');
    setFormDocRecebedor('');
    setFormNomeRecebimento('');
    setFormDataExigida('');
    setFormHoraExigida('');
    setFormHoraInicio1('');
    setFormHoraFim1('');
    setFormHoraInicio2('');
    setFormHoraFim2('');
    const today = new Date();
    const dd = String(today.getDate()).padStart(2, '0');
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const yyyy = today.getFullYear();
    const hojeStr = `${dd}/${mm}/${yyyy}`;
    setFormDataEntrega(hojeStr);
    setShowAddModal(true);
  };

  const handleOpenEdit = (ent: any) => {
    setSelectedEntrega(ent);
    setFormPedido(ent.NumeroPedido || ent.NUMEROPEDIDO || '');
    setFormNota(ent.NrNotaFiscal || ent.NRNOTAFISCAL || '');
    setFormCliente(ent.NomeCliente || ent.NOMECLIENTE || '');
    setFormEndereco(ent.EnderecoEntrega || ent.ENDERECOENTREGA || '');
    setFormBairro(ent.Bairro || ent.BAIRRO || '');
    setFormCidade(ent.Cidade || ent.CIDADE || 'Americana');
    setFormCep(ent.CEP || ent.Cep || '');
    setFormUf(ent.UFEntrega || ent.UF || 'SP');
    setFormValor(String(ent.ValorRecebido || ent.VALORRECEBIDO || '0'));
    setFormPagamento(ent.TipoPagamento || ent.TIPOPAGAMENTO || 'A Faturar');
    setFormStatus(ent.StatusEntrega || ent.STATUSENTREGA || 'Pendente');
    setFormObs(ent.Observacoes || ent.OBSERVACOES || '');
    setFormDocRecebedor(ent.DocumentoRecebedor || ent.DOCUMENTORECEBEDOR || '');
    setFormNomeRecebimento(ent.NomeRecebimento || ent.NOMERECEBIMENTO || '');
    setFormDataExigida(ent.DataEntregaExigida || ent.DATAENTREGAEXIGIDA || '');
    setFormHoraExigida(ent.HoraEntregaExigida || ent.HORAENTREGAEXIGIDA || '');
    setFormHoraInicio1(ent.HoraRecebimentoInicio1 || ent.HORARECEBIMENTOINICIO1 || '');
    setFormHoraFim1(ent.HoraRecebimentoFim1 || ent.HORARECEBIMENTOFIM1 || '');
    setFormHoraInicio2(ent.HoraRecebimentoInicio2 || ent.HORARECEBIMENTOINICIO2 || '');
    setFormHoraFim2(ent.HoraRecebimentoFim2 || ent.HORARECEBIMENTOFIM2 || '');
    setFormDataEntrega(ent.DataEntrega || ent.DATAENTREGA || '');
    const pedido = ent.NumeroPedido || ent.NUMEROPEDIDO || '';
    if (pedido) {
      fetchAndProcessGpsTrace(pedido);
    }
    setShowEditModal(true);
  };

  const handleAddSubmit = async () => {
    if (!user || !idLote) return;
    if (!formPedido || !formNota || !formCliente || !formEndereco) {
      alert('Pedido, Nota Fiscal, Cliente e Endereço são obrigatórios!');
      return;
    }
    setFormLoading(true);
    try {
      await adicionarEntrega({
        IdEmpresa: user.idEmpresa,
        IDLote: idLote,
        NumeroPedido: formPedido,
        NrNotaFiscal: formNota,
        NomeCliente: formCliente,
        EnderecoEntrega: formEndereco,
        Bairro: formBairro,
        Cidade: formCidade,
        CEP: formCep,
        UFEntrega: formUf,
        ValorRecebido: Number(formValor),
        TipoPagamento: formPagamento,
        StatusEntrega: formStatus,
        Observacoes: formObs,
        DocumentoRecebedor: formDocRecebedor,
        NomeRecebimento: formNomeRecebimento,
        DataEntregaExigida: formDataExigida,
        HoraEntregaExigida: formHoraExigida,
        HoraRecebimentoInicio1: formHoraInicio1,
        HoraRecebimentoFim1: formHoraFim1,
        HoraRecebimentoInicio2: formHoraInicio2,
        HoraRecebimentoFim2: formHoraFim2,
        DataEntrega: formDataEntrega,
        UsuarioNome: user.nomeUsuario
      });
      setShowAddModal(false);
      await fetchEntregas(true);
      fetchInfoJornadaLote();
      fetchLoteLogs(true);
    } catch (err: any) {
      console.error(err);
      alert('Erro ao adicionar entrega: ' + err.message);
    } finally {
      setFormLoading(false);
    }
  };

  const handleEditSubmit = async () => {
    if (!user || !idLote || !selectedEntrega) return;
    if (!formCliente || !formEndereco) {
      alert('Cliente e Endereço são obrigatórios!');
      return;
    }
    setFormLoading(true);
    try {
      await editarEntrega({
        IdEmpresa: user.idEmpresa,
        IDLote: idLote,
        NumeroPedido: selectedEntrega.NumeroPedido,
        NrNotaFiscal: selectedEntrega.NrNotaFiscal,
        NomeCliente: formCliente,
        EnderecoEntrega: formEndereco,
        Bairro: formBairro,
        Cidade: formCidade,
        CEP: formCep,
        UFEntrega: formUf,
        ValorRecebido: Number(formValor),
        TipoPagamento: formPagamento,
        StatusEntrega: formStatus,
        Observacoes: formObs,
        DocumentoRecebedor: formDocRecebedor,
        NomeRecebimento: formNomeRecebimento,
        DataEntregaExigida: formDataExigida,
        HoraEntregaExigida: formHoraExigida,
        HoraRecebimentoInicio1: formHoraInicio1,
        HoraRecebimentoFim1: formHoraFim1,
        HoraRecebimentoInicio2: formHoraInicio2,
        HoraRecebimentoFim2: formHoraFim2,
        DataEntrega: formDataEntrega,
        UsuarioNome: user.nomeUsuario
      });
      setShowEditModal(false);
      // Atualização otimista imediata na linha editada (incluindo troca de StatusEntrega)
      fetchVersionRef.current++;
      const atualizadasEdit = entregasRef.current.map(ent =>
        isSameEntrega(ent, selectedEntrega)
          ? {
              ...ent,
              NomeCliente: formCliente,
              EnderecoEntrega: formEndereco,
              Bairro: formBairro,
              Cidade: formCidade,
              CEP: formCep,
              UFEntrega: formUf,
              ValorRecebido: Number(formValor),
              TipoPagamento: formPagamento,
              StatusEntrega: formStatus,
              SITUACAOENTREGA: formStatus,
              Observacoes: formObs,
              DocumentoRecebedor: formDocRecebedor,
              NomeRecebimento: formNomeRecebimento,
              DataEntregaExigida: formDataExigida,
              HoraEntregaExigida: formHoraExigida,
              HoraRecebimentoInicio1: formHoraInicio1,
              HoraRecebimentoFim1: formHoraFim1,
              HoraRecebimentoInicio2: formHoraInicio2,
              HoraRecebimentoFim2: formHoraFim2,
              DataEntrega: formDataEntrega,
            }
          : ent
      );
      entregasRef.current = atualizadasEdit;
      setEntregas(atualizadasEdit);
      await fetchEntregas(true);
      fetchInfoJornadaLote();
      fetchLoteLogs(true);
    } catch (err: any) {
      console.error(err);
      alert('Erro ao editar entrega: ' + err.message);
    } finally {
      setFormLoading(false);
    }
  };

  const handleDelete = async (ent: any) => {
    if (!user || !idLote) return;
    if (!window.confirm(`Deseja realmente excluir a entrega do cliente "${ent.NomeCliente || ent.NomeRecebimento}"?`)) return;
    try {
      await excluirEntrega({
        IdEmpresa: user.idEmpresa,
        IDLote: idLote,
        NumeroPedido: ent.NumeroPedido,
        NrNotaFiscal: ent.NrNotaFiscal,
        UsuarioNome: user.nomeUsuario
      });
      // Remoção otimista imediata da lista
      fetchVersionRef.current++;
      const restantes = entregasRef.current.filter(e => !isSameEntrega(e, ent));
      entregasRef.current = restantes;
      setEntregas(restantes);
      await fetchEntregas(true);
      fetchInfoJornadaLote();
      fetchLoteLogs(true);
    } catch (err: any) {
      console.error(err);
      alert('Erro ao excluir entrega: ' + err.message);
    }
  };

  const handlePrint = () => {
    const primeira = entregas[0] || {};
    const codMot = selectedMotorista || primeira.CodigoMotorista;
    const motObj = motoristas.find((m) => String(m.Codigo) === String(codMot));
    const motoristaNome = motObj?.Nome || primeira.NomeMotorista || (codMot ? `Motorista #${codMot}` : 'Não informado');

    imprimirRomaneioLote({
      idLote,
      nomeEmpresa: user?.nomeEmpresa,
      cnpjEmpresa: user?.cnpj,
      dataLote: formDataLote || primeira.DataLote || primeira.DataEntrega,
      horaSaida: cronogramaJornada?.horaSaidaInicial || formHoraSaida || primeira.HoraSaidaPrevista,
      horaRetorno: formatarRetornoPrevisto(primeira.HoraRetornoPrevista || ''),
      descricaoLote: primeira.ObservacoesLote,
      motoristaNome,
      motoristaCodigo: codMot,
      veiculoNome: primeira.veiculo || primeira.Veiculo,
      placaVeiculo: primeira.PlacaEntrega,
      localSaida: primeira.LocalSaida,
      localChegada: primeira.LocalChegada,
      situacaoLote: primeira.SituacaoLote,
      entregas,
      cronogramaJornada,
    });
  };

  useEffect(() => {
    entregasRef.current = entregas;
  }, [entregas]);

  const checkIsLate = (ent: any, horaOverride?: string) => {
    const horaPrev = horaOverride || ent.HoraEntregaPrevista;
    if (!horaPrev) return false;
    const [hp, mp] = String(horaPrev).split(':').map(Number);
    if (isNaN(hp) || isNaN(mp)) return false;
    const currentMin = hp * 60 + mp;

    const w1Def = ent.HoraRecebimentoInicio1 && ent.HoraRecebimentoFim1;
    const w2Def = ent.HoraRecebimentoInicio2 && ent.HoraRecebimentoFim2;

    if (w1Def || w2Def) {
      if (w1Def && w2Def) {
        const [h1, m1] = ent.HoraRecebimentoInicio1.split(':').map(Number);
        const [hf1, mf1] = ent.HoraRecebimentoFim1.split(':').map(Number);
        const [h2, m2] = ent.HoraRecebimentoInicio2.split(':').map(Number);
        const [hf2, mf2] = ent.HoraRecebimentoFim2.split(':').map(Number);
        
        const i1Min = h1 * 60 + m1;
        const f1Min = hf1 * 60 + mf1;
        const i2Min = h2 * 60 + m2;
        const f2Min = hf2 * 60 + mf2;

        if (currentMin < i1Min) {
          return false;
        }
        if (currentMin <= f1Min) {
          return false;
        }
        if (currentMin < i2Min) {
          return false;
        }
        return currentMin > (f2Min + 15);
      }
      
      if (w1Def) {
        const [hf1, mf1] = ent.HoraRecebimentoFim1.split(':').map(Number);
        return currentMin > (hf1 * 60 + mf1 + 15);
      }

      if (w2Def) {
        const [hf2, mf2] = ent.HoraRecebimentoFim2.split(':').map(Number);
        return currentMin > (hf2 * 60 + mf2 + 15);
      }
    }

    // Fallback para a HoraEntregaExigida antiga
    if (ent.HoraEntregaExigida) {
      const [he, me] = ent.HoraEntregaExigida.split(':').map(Number);
      if (!isNaN(he) && !isNaN(me)) {
        return currentMin > (he * 60 + me + 15);
      }
    }

    return false;
  };

  const formatarHoraFimComData = (horaInicio: string, horaFim: string, dataLoteStr?: string) => {
    if (!horaFim) return '';
    if (!horaInicio) return horaFim;

    const [hIni, mIni] = horaInicio.split(':').map(Number);
    const [hFim, mFim] = horaFim.split(':').map(Number);

    if (isNaN(hIni) || isNaN(hFim)) return horaFim;

    const minIni = hIni * 60 + (mIni || 0);
    const minFim = hFim * 60 + (mFim || 0);

    // Se a hora final for menor que a inicial (ex: inicio 23:30, fim 00:13), passou da meia-noite (+1 dia)
    if (minFim < minIni) {
      if (dataLoteStr) {
        try {
          const dateObj = new Date(dataLoteStr.includes('T') ? dataLoteStr : `${dataLoteStr}T12:00:00`);
          dateObj.setDate(dateObj.getDate() + 1);
          const diaStr = String(dateObj.getDate()).padStart(2, '0');
          const mesStr = String(dateObj.getMonth() + 1).padStart(2, '0');
          const anoStr = dateObj.getFullYear();
          return `${diaStr}/${mesStr}/${anoStr} - ${horaFim}`;
        } catch (e) {}
      }
      return `${horaFim} (+1 dia)`;
    }

    return horaFim;
  };

  const formatarRetornoPrevisto = (horaFallback?: string) => {
    if (cronogramaJornada?.horaRetornoBasePrevista) {
      const dataIni = cronogramaJornada.dataInicial || formDataLote;
      const dataFim = cronogramaJornada.dataFimPrevista;
      if (dataFim && dataIni && dataFim !== dataIni) {
        return `${formatarDataISO(dataFim)} - ${cronogramaJornada.horaRetornoBasePrevista}`;
      }
      return cronogramaJornada.horaRetornoBasePrevista;
    }
    const horaFim = horaFallback || entregas[0]?.HoraRetornoPrevista || '';
    const horaIni = entregas[0]?.HoraSaidaPrevista || '';
    return formatarHoraFimComData(horaIni, horaFim, formDataLote);
  };

  const getTempoTotalTrânsito = () => {
    if (entregas.length === 0) return '';
    const saida = entregas[0].HoraSaidaPrevista;
    const chegada = entregas[0].HoraRetornoPrevista || entregas[entregas.length - 1].HoraEntregaPrevista;
    if (!saida || !chegada) return '';
    
    const [h1, m1] = saida.split(':').map(Number);
    const [h2, m2] = chegada.split(':').map(Number);
    if (isNaN(h1) || isNaN(m1) || isNaN(h2) || isNaN(m2)) return '';
    
    let diffMin = (h2 * 60 + m2) - (h1 * 60 + m1);
    if (diffMin < 0) {
      diffMin += 24 * 60;
    }
    
    const h = Math.floor(diffMin / 60);
    const m = diffMin % 60;
    if (h > 0) {
      return `${h}h${m.toString().padStart(2, '0')}m`;
    }
    return `${m} min`;
  };

  const fetchEntregas = async (silent: boolean = false) => {
    if (!user) return;
    if (!idLote) {
      setLoading(false);
      return;
    }
    const reqVersion = ++fetchVersionRef.current;
    if (!silent) setLoading(true);
    try {
      const isAdmFetch = user.tipoPessoaAtivo === 'Administrador';
      const result = await buscarEntregasPorLote(user.idEmpresa, isAdmFetch ? '' : user.codigo, idLote);

      // Ignora resposta obsoleta caso já tenha ocorrido mutação otimista ou requisição mais recente
      if (reqVersion !== fetchVersionRef.current) return;

      const rawSorted = (result || []).sort((a: any, b: any) => {
        const seqA = Number(a.SequenciaRoteirizada ?? a.SequenciaOriginal ?? 999);
        const seqB = Number(b.SequenciaRoteirizada ?? b.SequenciaOriginal ?? 999);
        return seqA - seqB;
      });
      const sorted = aplicarFilaOfflineNaLista(rawSorted);

      entregasRef.current = sorted;
      setEntregas(sorted);

      // Re-hidratar widget flutuante de entrega em transporte automaticamente (respeitando widgetDismissedRef)
      const emTransp = sorted.find((e: any) => isStatusEmTransporte(e.StatusEntrega || e.SITUACAOENTREGA)) || null;
      if (emTransp) {
        if (!widgetDismissedRef.current) {
          setEntregaEmTransporte(emTransp);
        }
      } else {
        setEntregaEmTransporte(null);
      }

      if (sorted && sorted.length > 0) {
        const situacaoAtual = String(sorted[0].SituacaoLote || 'Em Aberto');
        setLoteSituacaoFallback(situacaoAtual);
        setLiberadoInicio(Number(sorted[0].LiberadoInicio) === 1 ? 1 : 0);
        const todasTratadasLista = sorted.every((e: any) => isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA));
        if (isLoteConcluido(situacaoAtual) || !todasTratadasLista) {
          setRetornandoBase(false);
          if (isLoteConcluido(situacaoAtual)) {
            try {
              const savedRet = localStorage.getItem('magicroute_retorno_base');
              if (savedRet) {
                const parsed = JSON.parse(savedRet);
                if (String(parsed?.idLote) === String(idLote)) {
                  localStorage.removeItem('magicroute_retorno_base');
                }
              }
            } catch {}
          }
        }

        const horaBanco = sorted[0].HoraSaidaPrevista || '';
        setFormHoraSaida(horaBanco.substring(0, 5));
        
        if (sorted[0].TempoAtendimento !== undefined && sorted[0].TempoAtendimento !== null) {
          setFormTempoAtendimento(sorted[0].TempoAtendimento.toString());
        }

        setSelectedMotorista(String(sorted[0].CodigoMotorista || ''));

        const dataLoteBanco = sorted[0].DataLote || '';
        if (dataLoteBanco) {
          try {
            const isoDate = new Date(dataLoteBanco).toISOString().split('T')[0];
            setFormDataLote(isoDate);
          } catch (e) {
            console.error('Erro ao formatar DataLote:', e);
          }
        }
      } else if (isAdmFetch) {
        try {
          const info = await buscarInfoLote(idLote);
          if (reqVersion !== fetchVersionRef.current) return;
          if (info) {
            setLiberadoInicio(Number(info.LiberadoInicio) === 1 ? 1 : 0);
            setLoteSituacaoFallback(String(info.SituacaoLote || 'Em Aberto'));
            if (info.HoraSaidaPrevista) setFormHoraSaida(String(info.HoraSaidaPrevista).substring(0, 5));
            if (info.TempoAtendimento !== undefined && info.TempoAtendimento !== null) {
              setFormTempoAtendimento(String(info.TempoAtendimento));
            }
            if (info.CodigoMotorista) setSelectedMotorista(String(info.CodigoMotorista));
            if (info.DataLote) {
              try {
                setFormDataLote(new Date(info.DataLote).toISOString().split('T')[0]);
              } catch {}
            }
          }
        } catch (infoErr) {
          console.warn('Não foi possível buscar metadados do lote vazio:', infoErr);
        }
      }
    } catch (err) {
      console.error('Erro ao buscar entregas:', err);
      if (!silent && reqVersion === fetchVersionRef.current) {
        entregasRef.current = [];
        setEntregas([]);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const fetchInfoJornadaLote = async () => {
    if (!user || !idLote) return;
    const reqVer = ++jornadaInfoVersionRef.current;
    try {
      const info = await buscarInfoLote(idLote);
      if (reqVer !== jornadaInfoVersionRef.current || !info) return;
      setPermiteIniciarAntes(Number(info.PermiteIniciarAntes) === 1);
      setPermiteFinalizarAlmocoAntes(Number(info.PermiteFinalizarAlmocoAntes) === 1);
      setPermiteEntregarPosExpediente(Number(info.PermiteEntregarPosExpediente) === 1);
      if (info.AlmocoPosicaoJson) {
        try {
          const parsed = typeof info.AlmocoPosicaoJson === 'string' ? JSON.parse(info.AlmocoPosicaoJson) : info.AlmocoPosicaoJson;
          setAlmocoOverrides(parsed && typeof parsed === 'object' ? parsed : {});
        } catch {
          setAlmocoOverrides({});
        }
      } else {
        setAlmocoOverrides({});
      }
      if (info.jornadaMotorista) {
        setJornadaMotorista(info.jornadaMotorista);
      }
      if (info.cronogramaJornada) {
        setCronogramaJornada(info.cronogramaJornada);
      }
      if (info.servidorAgora?.epochMs) {
        const offset = Number(info.servidorAgora.epochMs) - Date.now();
        setServerOffsetMs(offset);
        setServerNowMs(Date.now() + offset);
      }
    } catch (err) {
      console.warn('Aviso ao buscar contexto de jornada do lote:', err);
    } finally {
      if (reqVer === jornadaInfoVersionRef.current) {
        setJornadaCarregada(true);
      }
    }
  };

  // Relógio sincronizado com o servidor (1s) para travas e contadores regressivos
  useEffect(() => {
    setServerNowMs(Date.now() + serverOffsetMs);
    const timer = setInterval(() => {
      setServerNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => clearInterval(timer);
  }, [serverOffsetMs]);

  // Estado computado de expediente em tempo real (Motorista)
  const calcularEstadoExpedienteMotorista = () => {
    if (!jornadaMotorista) {
      return {
        bloqueado: false,
        codigo: null as null | 'ANTES_DO_EXPEDIENTE' | 'POS_EXPEDIENTE' | 'DIA_SEM_EXPEDIENTE',
        segundosRestantes: 0,
        inicioHora: '08:00',
        fimHora: '18:00',
        almocoInicioMin: null as number | null,
        almocoInicioStr: '',
        almocoFimStr: '',
        duracaoAlmocoMin: 60,
        diaAtivo: true,
        agoraMin: 0,
      };
    }

    const agoraFuso = obterHorarioNoFuso(serverNowMs, jornadaMotorista.fusoHorario);
    const diaCfg = jornadaMotorista.grade[String(agoraFuso.diaSemana) as DiaSemanaKey];
    const inicioMin = parseHHMM(diaCfg?.inicio) ?? 480;
    const fimMin = parseHHMM(diaCfg?.fim) ?? 1080;
    const inicioLiberadoMin = Math.max(0, inicioMin - 2);
    const almIniMin = parseHHMM(diaCfg?.almocoInicio);
    const almFimMin = parseHHMM(diaCfg?.almocoFim);
    const durAlm = almIniMin !== null && almFimMin !== null && almFimMin > almIniMin ? almFimMin - almIniMin : 60;

    let codigo: null | 'ANTES_DO_EXPEDIENTE' | 'POS_EXPEDIENTE' | 'DIA_SEM_EXPEDIENTE' = null;
    let segundosRestantes = 0;

    if (!diaCfg?.ativo) {
      if (!permiteIniciarAntes && !permiteEntregarPosExpediente) {
        codigo = 'DIA_SEM_EXPEDIENTE';
      }
    } else if (agoraFuso.horaMinutos < inicioLiberadoMin) {
      if (!permiteIniciarAntes) {
        codigo = 'ANTES_DO_EXPEDIENTE';
        segundosRestantes = Math.max(0, inicioLiberadoMin * 60 - agoraFuso.segundosNoDia);
      }
    } else if (agoraFuso.horaMinutos >= fimMin) {
      if (!permiteEntregarPosExpediente) {
        codigo = 'POS_EXPEDIENTE';
      }
    }

    return {
      bloqueado: Boolean(codigo),
      codigo,
      segundosRestantes,
      inicioHora: diaCfg?.inicio || '08:00',
      fimHora: diaCfg?.fim || '18:00',
      almocoInicioMin: almIniMin,
      almocoInicioStr: diaCfg?.almocoInicio || '',
      almocoFimStr: diaCfg?.almocoFim || '',
      duracaoAlmocoMin: durAlm,
      diaAtivo: Boolean(diaCfg?.ativo),
      agoraMin: agoraFuso.horaMinutos,
    };
  };

  const estadoExpediente = calcularEstadoExpedienteMotorista();

  // Trava do botão Retomar na pausa de Almoço ou Descanso Pós-Expediente (Motorista)
  const pausaEhAlmoco = Boolean(pausaAtiva && isMotivoAlmoco(pausaAtiva.Motivo));
  const pausaEhDescansoPosExp = Boolean(
    pausaAtiva &&
    isMotivoDescanso(pausaAtiva.Motivo) &&
    (Boolean(pausaAtiva.DestinoDescanso) || estadoExpediente.bloqueado)
  );
  const duracaoMinimaAlmocoAtivo = Number(
    pausaAtiva?.DuracaoMinimaMinutos || estadoExpediente.duracaoAlmocoMin || 60
  );
  const segundosRestantesAlmoco =
    pausaEhAlmoco && !permiteFinalizarAlmocoAntes
      ? Math.max(0, duracaoMinimaAlmocoAtivo * 60 - pausaElapsedSec)
      : 0;
  const isAdmSession = user?.tipoPessoaAtivo === 'Administrador';
  const retomarBloqueadoAlmoco = Boolean(!isAdmSession && pausaEhAlmoco && !permiteFinalizarAlmocoAntes && segundosRestantesAlmoco > 0);
  const retomarBloqueadoDescanso = Boolean(!isAdmSession && pausaEhDescansoPosExp && estadoExpediente.bloqueado);
  const retomarBloqueado = retomarBloqueadoAlmoco || retomarBloqueadoDescanso;

  // Handlers de Jornada do Gestor (Admin) — Atualização Otimista Imediata
  const handleToggleJornadaFlag = async (
    campo: 'PermiteIniciarAntes' | 'PermiteFinalizarAlmocoAntes' | 'PermiteEntregarPosExpediente',
    novoValor: boolean
  ) => {
    if (!user || !idLote || salvandoJornadaLote) return;
    const prevAntes = permiteIniciarAntes;
    const prevAlmoco = permiteFinalizarAlmocoAntes;
    const prevPos = permiteEntregarPosExpediente;

    // Atualização otimista imediata
    jornadaInfoVersionRef.current++;
    if (campo === 'PermiteIniciarAntes') setPermiteIniciarAntes(novoValor);
    if (campo === 'PermiteFinalizarAlmocoAntes') setPermiteFinalizarAlmocoAntes(novoValor);
    if (campo === 'PermiteEntregarPosExpediente') setPermiteEntregarPosExpediente(novoValor);
    setSalvandoJornadaLote(true);

    try {
      const res = await salvarConfiguracaoJornadaLote({
        IDLote: idLote,
        [campo]: novoValor ? 1 : 0,
      });
      if (res?.cronogramaJornada) setCronogramaJornada(res.cronogramaJornada);
      if (res?.jornadaMotorista) setJornadaMotorista(res.jornadaMotorista);
      if (res?.servidorAgora?.epochMs) {
        const offset = Number(res.servidorAgora.epochMs) - Date.now();
        setServerOffsetMs(offset);
        setServerNowMs(Date.now() + offset);
      }
      fetchLoteLogs(true);
    } catch (err: any) {
      // Rollback em caso de erro
      setPermiteIniciarAntes(prevAntes);
      setPermiteFinalizarAlmocoAntes(prevAlmoco);
      setPermiteEntregarPosExpediente(prevPos);
      alert('Erro ao salvar regra de jornada: ' + (err?.message || 'Erro de conexão'));
    } finally {
      setSalvandoJornadaLote(false);
    }
  };

  const handleMoverAlmoco = async (diaIndex: number, novoOverride: AlmocoOverrideItem | null) => {
    if (!user || !idLote || salvandoJornadaLote) return;
    const prevOverrides = { ...almocoOverrides };
    const nextOverrides: AlmocoOverridesMap = { ...almocoOverrides };

    if (!novoOverride || novoOverride.modo === 'auto') {
      delete nextOverrides[String(diaIndex)];
    } else {
      nextOverrides[String(diaIndex)] = novoOverride;
    }

    // Atualização otimista imediata
    jornadaInfoVersionRef.current++;
    setAlmocoOverrides(nextOverrides);
    setSalvandoJornadaLote(true);

    try {
      const res = await salvarConfiguracaoJornadaLote({
        IDLote: idLote,
        AlmocoPosicaoJson: Object.keys(nextOverrides).length > 0 ? nextOverrides : null,
      });
      if (res?.cronogramaJornada) setCronogramaJornada(res.cronogramaJornada);
      if (res?.jornadaMotorista) setJornadaMotorista(res.jornadaMotorista);
      fetchLoteLogs(true);
    } catch (err: any) {
      setAlmocoOverrides(prevOverrides);
      alert('Erro ao mover bloco de almoço: ' + (err?.message || 'Erro de conexão'));
    } finally {
      setSalvandoJornadaLote(false);
    }
  };

  const handleIniciarAlmocoRapido = async () => {
    if (!user || !idLote || pausaLoading || pausaAtiva) return;
    setPausaLoading(true);
    try {
      const coords = await capturarCoordsRapidas(2000);
      const res = await iniciarPausaLote(idLote, 'Alimentação', 'Pausa de almoço', coords);
      const novaPausa = res?.pausa || {
        ID: Date.now(),
        IDEmpresa: Number(user.idEmpresa),
        IDLote: Number(idLote),
        CodigoMotorista: Number(user.codigo || 0),
        NomeMotorista: user.nomeUsuario || '',
        Motivo: 'Alimentação',
        Descricao: 'Pausa de almoço',
        DataHoraInicio: new Date().toISOString(),
        DataHoraInicioISO: new Date().toISOString(),
        DataHoraFim: null,
        DataHoraFimISO: null,
        DuracaoMinutos: 0,
        DuracaoSegundosAtual: 0,
        DuracaoMinimaMinutos: estadoExpediente.duracaoAlmocoMin || 60,
      };
      pausasVersionRef.current++;
      pausaAtivaRef.current = novaPausa;
      pausaAnchorMsRef.current = Date.now();
      setPausaElapsedSec(0);
      setPausas((prev) => [...prev.filter((p: any) => Number(p.ID) !== Number(novaPausa.ID)), novaPausa]);
      // GPS CONTÍNUO: NUNCA para o GPS ao iniciar almoço!
      await fetchPausas();
      fetchLoteLogs(true);
    } catch (err: any) {
      alert('Não foi possível iniciar o almoço: ' + (err?.message || 'Erro de conexão'));
    } finally {
      setPausaLoading(false);
    }
  };

  const handleConfirmarDescansoFimExpediente = async (destino: 'DORMIR_PROXIMO' | 'BASE' | 'CASA') => {
    if (!user || !idLote || descansoLoading) return;
    if (destino === 'CASA' && !jornadaMotorista?.residencia?.temResidencia) {
      alert('Endereço de residência não cadastrado para este motorista.');
      return;
    }

    setDescansoLoading(true);
    try {
      const descMap = {
        DORMIR_PROXIMO: 'Fim de expediente — Dormir em lugar próximo',
        BASE: 'Fim de expediente — Retorno para Base',
        CASA: 'Fim de expediente — Ir para Casa',
      };
      const coords = await capturarCoordsRapidas(2000);
      const res = await iniciarPausaLote(idLote, 'Descanso', descMap[destino], coords, destino);
      const novaPausa = res?.pausa || {
        ID: Date.now(),
        IDEmpresa: Number(user.idEmpresa),
        IDLote: Number(idLote),
        CodigoMotorista: Number(user.codigo || 0),
        NomeMotorista: user.nomeUsuario || '',
        Motivo: 'Descanso',
        Descricao: descMap[destino],
        DestinoDescanso: destino,
        DataHoraInicio: new Date().toISOString(),
        DataHoraInicioISO: new Date().toISOString(),
        DataHoraFim: null,
        DataHoraFimISO: null,
        DuracaoMinutos: 0,
        DuracaoSegundosAtual: 0,
      };
      pausasVersionRef.current++;
      pausaAtivaRef.current = novaPausa;
      pausaAnchorMsRef.current = Date.now();
      setPausaElapsedSec(0);
      setPausas((prev) => [...prev.filter((p: any) => Number(p.ID) !== Number(novaPausa.ID)), novaPausa]);

      // GPS CONTÍNUO: NUNCA para o GPS no descanso pós-expediente!
      // Se o motorista escolheu ir para Base ou Casa e o GPS não estiver ativo ainda, ativa GPS contínuo
      if ((destino === 'BASE' || destino === 'CASA') && !localStorage.getItem('gps_tracking_active')) {
        window.dispatchEvent(new CustomEvent('iniciar-gps', {
          detail: {
            idEmpresa: String(user.idEmpresa),
            idLote: String(idLote),
            numeroPedido: destino === 'BASE' ? 'DESCANSO_BASE' : 'DESCANSO_CASA',
            nomeCliente: destino === 'BASE' ? getDestinoBase().nome : 'Residência do Motorista',
          },
        }));
      }

      if (destino === 'BASE' || destino === 'CASA') {
        setDescansoNavDestino(destino);
      } else {
        setDescansoNavDestino(null);
        setShowDescansoModal(false);
      }
      await fetchPausas();
      fetchLoteLogs(true);
    } catch (err: any) {
      alert('Não foi possível registrar pausa de descanso: ' + (err?.message || 'Erro de conexão'));
    } finally {
      setDescansoLoading(false);
    }
  };

  const abrirNavegacaoDestinoDescanso = (destino: 'BASE' | 'CASA', app: 'waze' | 'maps') => {
    if (destino === 'BASE') {
      const base = jornadaMotorista?.base || getDestinoBase();
      abrirNavegador(app, base.lat ?? '', base.lng ?? '', base.endereco || base.nome);
    } else {
      const res = jornadaMotorista?.residencia;
      if (!res?.temResidencia) return;
      abrirNavegador(app, res.lat ?? '', res.lng ?? '', res.endereco);
    }
  };

  useEffect(() => {
    setJornadaCarregada(false);
    fetchEntregas();
    if (idLote && user) {
      fetchLoteLogs();
      fetchPausas();
      fetchInfoJornadaLote();
    } else {
      setJornadaCarregada(true);
    }

    // Restaurar estado de Retorno à Base persistido (localStorage + gps_tracking_active)
    if (idLote) {
      try {
        let ativo = false;
        const savedRet = localStorage.getItem('magicroute_retorno_base');
        if (savedRet) {
          const parsed = JSON.parse(savedRet);
          if (String(parsed?.idLote) === String(idLote)) ativo = true;
        }
        const savedGps = localStorage.getItem('gps_tracking_active');
        if (savedGps) {
          const parsedGps = JSON.parse(savedGps);
          if (String(parsedGps?.idLote) === String(idLote) && String(parsedGps?.numeroPedido) === 'RETORNO') {
            ativo = true;
          }
        }
        setRetornandoBase(ativo);
      } catch {}
    }

    let refreshDebounceTimer: ReturnType<typeof setTimeout> | null = null;
    const scheduleVisibleRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer);
      refreshDebounceTimer = setTimeout(() => {
        if (document.visibilityState !== 'visible') return;
        fetchEntregas(true);
        if (idLote && user) {
          fetchPausas();
          fetchLoteLogs(true);
          fetchInfoJornadaLote();
        }
      }, 300);
    };

    window.addEventListener('focus', scheduleVisibleRefresh);
    document.addEventListener('visibilitychange', scheduleVisibleRefresh);

    return () => {
      if (refreshDebounceTimer) clearTimeout(refreshDebounceTimer);
      window.removeEventListener('focus', scheduleVisibleRefresh);
      document.removeEventListener('visibilitychange', scheduleVisibleRefresh);
    };
  }, [idLote, user]);

  // Sincronizar retorno à base também a partir do histórico de logs do lote
  useEffect(() => {
    if (!idLote || loteLogs.length === 0) return;
    const sitAtual = entregas.length > 0 ? (entregas[0].SituacaoLote || 'Em Aberto') : 'Em Aberto';
    const todasTratadasAtual =
      entregas.length > 0 && entregas.every((e: any) => isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA));
    if (isLoteConcluido(sitAtual) || !todasTratadasAtual) {
      setRetornandoBase(false);
      return;
    }
    // Só restaura retorno à base se o evento mais recente entre os marcos da rota for RETORNO_BASE
    const marcoMaisRecente = loteLogs.find((l: any) =>
      ['RETORNO_BASE', 'ROTA_FINALIZADA', 'INICIO_ENTREGA'].includes(String(l.TipoAcao || ''))
    );
    if (marcoMaisRecente?.TipoAcao === 'RETORNO_BASE') {
      setRetornandoBase(true);
    }
  }, [loteLogs, entregas, idLote]);

  // Cronômetro ao vivo enquanto houver pausa ativa
  useEffect(() => {
    if (!pausaAtiva) {
      setPausaElapsedSec(0);
      return;
    }
    if (pausaAnchorMsRef.current === null) {
      const segs =
        pausaAtiva.DuracaoSegundosAtual !== undefined && pausaAtiva.DuracaoSegundosAtual !== null
          ? Math.max(0, Number(pausaAtiva.DuracaoSegundosAtual))
          : Math.max(0, Number(pausaAtiva.DuracaoMinutos || 0) * 60);
      pausaAnchorMsRef.current = Date.now() - segs * 1000;
    }
    const updateTick = () => {
      if (pausaAnchorMsRef.current !== null) {
        setPausaElapsedSec(Math.max(0, Math.floor((Date.now() - pausaAnchorMsRef.current) / 1000)));
      }
    };
    updateTick();
    const timer = setInterval(updateTick, 1000);
    return () => clearInterval(timer);
  }, [pausaAtiva?.ID]);

  // Polling silencioso de 15s na visão Admin quando aba visível e lote não concluído
  useEffect(() => {
    const isAdminUser = user?.tipoPessoaAtivo === 'Administrador';
    const sitAtual = entregas.length > 0 ? (entregas[0].SituacaoLote || 'Em Aberto') : 'Em Aberto';
    if (!isAdminUser || !idLote || isLoteConcluido(sitAtual)) return;

    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        fetchEntregas(true);
        fetchPausas();
        fetchLoteLogs(true);
        fetchInfoJornadaLote();
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [user, idLote, entregas.length > 0 ? entregas[0]?.SituacaoLote : '']);

  useEffect(() => {
    const fetchConfig = async () => {
      if (!user) return;
      try {
        const config = await buscarConfiguracoes(user.idEmpresa);
        setPermiteRoteirizar(!!config?.PermiteMotoristaRoteirizar);
      } catch (err) {
        console.error('Erro ao buscar configurações da empresa:', err);
      }
    };
    fetchConfig();
  }, [user]);

  useEffect(() => {
    const finishedLote = localStorage.getItem('lote_recem_finalizado');
    if (finishedLote && String(finishedLote) === String(idLote)) {
      setShowCelebration(true);
      localStorage.removeItem('lote_recem_finalizado');
    }
  }, [idLote]);

  useEffect(() => {
    const fetchMotoristasList = async () => {
      if (!user) return;
      try {
        const data = await listarMotoristas(user.idEmpresa);
        setMotoristas(data || []);
      } catch (err) {
        console.error('Erro ao buscar motoristas:', err);
      }
    };
    fetchMotoristasList();
  }, [user]);

  const handleMotoristaChange = async (e: any) => {
    const newMotoristaCode = e.target.value;
    setSelectedMotorista(newMotoristaCode);
    if (!user || !idLote) return;
    try {
      await alterarMotoristaLote(user.idEmpresa, idLote, newMotoristaCode);
      const motObj = motoristas.find(m => String(m.Codigo) === String(newMotoristaCode));
      const motNome = motObj ? motObj.Nome : `Motorista ${newMotoristaCode}`;
      await criarLog(
        Number(user.idEmpresa), 
        Number(idLote), 
        user.nomeUsuario,
        'ALTERAR_MOTORISTA',
        `Alterou o motorista do lote para ${motNome}`
      );
      alert('Motorista alterado com sucesso!');
      await fetchEntregas(true);
      fetchInfoJornadaLote();
      fetchLoteLogs(true);
    } catch (err: any) {
      alert('Erro ao alterar motorista: ' + err.message);
      if (entregas.length > 0) {
        setSelectedMotorista(String(entregas[0].CodigoMotorista || ''));
      }
    }
  };

  const handleHoraSaidaBlur = async (e: any) => {
    if (!user || !idLote) return;
    const val = String(e.target.value || '').trim();
    const atual = String(entregas[0]?.HoraSaidaPrevista || '').trim();
    if (!val || val === atual) return;
    try {
      await salvarHoraSaidaLote(user.idEmpresa, idLote, val);
      await roteirizarLote(user.idEmpresa, idLote, '0', val, formTempoAtendimento, user.nomeUsuario);
      await criarLog(
        Number(user.idEmpresa), 
        Number(idLote), 
        user.nomeUsuario, 
        'ALTERACAO_ADM', 
        `Alterou a hora de saída do depósito para ${val}.`
      );
      await fetchEntregas(true);
      fetchInfoJornadaLote();
    } catch (err) {
      console.error('Erro ao salvar hora de saída:', err);
    }
  };

  const handleTempoAtendimentoBlur = async (e: any) => {
    if (!user || !idLote) return;
    const val = String(e.target.value ?? '').trim();
    const atual = entregas[0]?.TempoAtendimento !== null && entregas[0]?.TempoAtendimento !== undefined
      ? String(entregas[0].TempoAtendimento).trim()
      : '';
    if (val === atual) return;
    try {
      await salvarTempoAtendimentoLote(user.idEmpresa, idLote, val);
      await roteirizarLote(user.idEmpresa, idLote, '0', formHoraSaida, val, user.nomeUsuario);
      await criarLog(
        Number(user.idEmpresa), 
        Number(idLote), 
        user.nomeUsuario, 
        'ALTERACAO_ADM', 
        val ? `Alterou o tempo de atendimento do lote para ${val} min.` : 'Restaurou o tempo de atendimento para o padrão da empresa.'
      );
      await fetchEntregas(true);
      fetchInfoJornadaLote();
    } catch (err) {
      console.error('Erro ao salvar tempo de atendimento:', err);
    }
  };

  const handleDataLoteBlur = async (e: any) => {
    if (!user || !idLote || !e.target.value) return;
    try {
      await salvarDataLote(user.idEmpresa, idLote, e.target.value);
      await criarLog(
        Number(user.idEmpresa), 
        Number(idLote), 
        user.nomeUsuario, 
        'ALTERACAO_ADM', 
        `Alterou a data das entregas do lote para ${e.target.value}.`
      );
      await fetchEntregas();
      fetchInfoJornadaLote();
    } catch (err) {
      console.error('Erro ao salvar data do lote:', err);
    }
  };

  const handleRoteirizar = async () => {
    if (!user || !idLote) return;
    setRoteirizando(true);
    try {
      await salvarHoraSaidaLote(user.idEmpresa, idLote, formHoraSaida);
      await salvarTempoAtendimentoLote(user.idEmpresa, idLote, formTempoAtendimento);
      const resRot = await roteirizarLote(user.idEmpresa, idLote, '1', formHoraSaida, formTempoAtendimento, user.nomeUsuario);
      if (resRot?.cronogramaJornada) {
        setCronogramaJornada(resRot.cronogramaJornada);
      }
      setIsRouteForced(false); 
      await fetchEntregas(true);
      fetchInfoJornadaLote();
      fetchLoteLogs(true);
    } catch (err: any) {
      console.error('Erro ao roteirizar:', err);
      alert(err?.message || 'Erro ao roteirizar. Verifique se o serviço de rotas está ativo.');
    } finally {
      setRoteirizando(false);
    }
  };

  // Monta as URLs de navegação para Waze e Google Maps
  const buildNavUrls = (entrega: any) => {
    const lat = entrega.LatitudeEntrega || entrega.LATITUDE;
    const lng = entrega.LongitudeEntrega || entrega.LONGITUDE;
    const endereco = entrega.EnderecoEntrega || entrega.ENDERECO || '';

    let wazeUrl = '';
    let mapsUrl = '';

    if (lat && lng && lat !== '0' && lng !== '0') {
      wazeUrl = `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;
      mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
    } else if (endereco) {
      wazeUrl = `https://waze.com/ul?q=${encodeURIComponent(endereco)}&navigate=yes`;
      mapsUrl = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(endereco)}&travelmode=driving`;
    }
    return { wazeUrl, mapsUrl };
  };

  // Abre os navegadores usando plugin nativo (APK Android com PiP) ou esquemas web/iOS
  const abrirNavegador = async (app: 'waze' | 'maps', lat: any, lng: any, endereco: string) => {
    const isAndroid = /android/i.test(navigator.userAgent);
    const isIOS = /ipad|iphone|ipod/i.test(navigator.userAgent);
    const hasCoords = lat && lng && lat !== '0' && lng !== '0';

    // No APK Android nativo: usa o plugin MagicPip para entrar em Picture-in-Picture
    // e lançar Waze/Maps via Intent com FLAG_ACTIVITY_NEW_TASK (sem sair do WebView do MagicRoute!)
    if (Capacitor.isNativePlatform() && isAndroid) {
      const ok = await abrirNavegacaoNativaComPiP(app, lat, lng, endereco);
      if (ok) return;
    }

    let url = '';
    if (app === 'waze') {
      if (hasCoords) {
        url = `waze://?ll=${lat},${lng}&navigate=yes`;
      } else if (endereco) {
        url = `waze://?q=${encodeURIComponent(endereco)}&navigate=yes`;
      }
      if (!isAndroid && !isIOS) {
        url = hasCoords 
          ? `https://waze.com/ul?ll=${lat},${lng}&navigate=yes` 
          : `https://waze.com/ul?q=${encodeURIComponent(endereco)}&navigate=yes`;
      }
    } else { // Google Maps
      if (isIOS) {
        url = hasCoords
          ? `comgooglemaps://?daddr=${lat},${lng}&directionsmode=driving`
          : `comgooglemaps://?daddr=${encodeURIComponent(endereco)}&directionsmode=driving`;
      } else if (isAndroid) {
        url = hasCoords
          ? `google.navigation:q=${lat},${lng}`
          : `google.navigation:q=${encodeURIComponent(endereco)}`;
      } else {
        url = hasCoords
          ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`
          : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(endereco)}&travelmode=driving`;
      }
    }

    adicionarGpsLog(`Abrindo app de navegação (${app}): ${url}`);

    if (isIOS || isAndroid) {
      window.location.href = url;

      // Fallback temporizado de 2 segundos se o app não estiver instalado (somente fora do APK nativo)
      const tStart = Date.now();
      setTimeout(() => {
        if (!document.hidden && !Capacitor.isNativePlatform() && Date.now() - tStart < 2500) {
          adicionarGpsLog('App nativo não respondeu. Abrindo link web/fallback.');
          const webUrl = app === 'waze'
            ? (hasCoords ? `https://waze.com/ul?ll=${lat},${lng}&navigate=yes` : `https://waze.com/ul?q=${encodeURIComponent(endereco)}&navigate=yes`)
            : (hasCoords ? `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving` : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(endereco)}&travelmode=driving`);
          window.location.href = webUrl;
        }
      }, 1800);
    } else {
      window.open(url, '_blank');
    }
  };

  // Helpers de Pausas na Rota (REGRA OBRIGATÓRIA: NENHUMA pausa para o GPS!)
  const encerrarPausaSilenciosa = async () => {
    const ativa = pausaAtivaRef.current;
    if (!idLote || !ativa) return;
    if (!isAdm && retomarBloqueado) return;
    try {
      const res = await finalizarPausaLote(idLote, ativa.ID);
      pausasVersionRef.current++;
      const nowIso = new Date().toISOString();
      const pausaFechada = res?.pausa;
      setPausas(prev =>
        prev.map((p: any) => {
          if (pausaFechada && Number(p.ID) === Number(pausaFechada.ID)) return pausaFechada;
          if (!p.DataHoraFim) {
            return { ...p, DataHoraFim: nowIso, DataHoraFimISO: nowIso, DuracaoMinutos: p.DuracaoMinutos ?? 0 };
          }
          return p;
        })
      );
      pausaAtivaRef.current = null;
      pausaAnchorMsRef.current = null;
      setPausaElapsedSec(0);
      await fetchPausas();
      fetchLoteLogs(true);
    } catch (err) {
      console.error('Aviso: falha ao encerrar pausa ativa automaticamente:', err);
    }
  };

  const handleConfirmarPausa = async () => {
    if (!user || !idLote || pausaLoading) return;
    const isCafeLanche = pausaMotivo === 'Café / Lanche';
    const motivoLimpo = isCafeLanche ? 'Outro' : pausaMotivo.trim();
    const descRaw = pausaDescricao.trim();
    const descLimpa = isCafeLanche
      ? (descRaw ? `Café / Lanche rápido — ${descRaw}` : 'Café / Lanche rápido')
      : descRaw;
    if (!motivoLimpo) {
      alert('Selecione o motivo da pausa.');
      return;
    }
    if (!isCafeLanche && motivoLimpo.toLowerCase() === 'outro' && !descLimpa) {
      alert('Informe uma breve descrição para o motivo "Outro".');
      return;
    }

    const isDescanso = isMotivoDescanso(motivoLimpo);
    if (isDescanso && pausaDestinoDescanso === 'CASA' && !jornadaMotorista?.residencia?.temResidencia) {
      alert('Endereço de residência não cadastrado para este motorista.');
      return;
    }

    setPausaLoading(true);
    try {
      const coords = await capturarCoordsRapidas(2000);
      const destinoFinal = isDescanso ? pausaDestinoDescanso : undefined;
      const res = await iniciarPausaLote(idLote, motivoLimpo, descLimpa, coords, destinoFinal);

      // Atualização otimista imediata usando o registro retornado pelo servidor (botão vira "Retomar" em 0ms)
      const novaPausa = res?.pausa || {
        ID: Date.now(),
        IDEmpresa: Number(user.idEmpresa),
        IDLote: Number(idLote),
        CodigoMotorista: Number(user.codigo || 0),
        NomeMotorista: user.nomeUsuario || '',
        Motivo: motivoLimpo,
        Descricao: descLimpa || null,
        DestinoDescanso: destinoFinal || null,
        DataHoraInicio: new Date().toISOString(),
        DataHoraInicioISO: new Date().toISOString(),
        DataHoraFim: null,
        DataHoraFimISO: null,
        DuracaoMinutos: 0,
        DuracaoSegundosAtual: 0,
        DuracaoMinimaMinutos: isMotivoAlmoco(motivoLimpo) ? (estadoExpediente.duracaoAlmocoMin || 60) : null,
      };
      pausasVersionRef.current++;
      pausaAtivaRef.current = novaPausa;
      pausaAnchorMsRef.current = Date.now();
      setPausaElapsedSec(0);
      setPausas(prev => [...prev.filter((p: any) => Number(p.ID) !== Number(novaPausa.ID)), novaPausa]);

      // GPS CONTÍNUO: NUNCA dispara parar-gps nas pausas (Almoço, Descanso, Abastecimento, etc.)!
      if (isDescanso && (destinoFinal === 'BASE' || destinoFinal === 'CASA') && !localStorage.getItem('gps_tracking_active')) {
        window.dispatchEvent(new CustomEvent('iniciar-gps', {
          detail: {
            idEmpresa: String(user.idEmpresa),
            idLote: String(idLote),
            numeroPedido: destinoFinal === 'BASE' ? 'DESCANSO_BASE' : 'DESCANSO_CASA',
            nomeCliente: destinoFinal === 'BASE' ? getDestinoBase().nome : 'Residência do Motorista',
          },
        }));
      }

      setShowPausaModal(false);
      setPausaDescricao('');
      if (isDescanso && (destinoFinal === 'BASE' || destinoFinal === 'CASA')) {
        setDescansoNavDestino(destinoFinal);
        setShowDescansoModal(true);
      }
      await fetchPausas();
      fetchLoteLogs(true);
    } catch (err: any) {
      alert('Não foi possível iniciar a pausa: ' + (err?.message || 'Erro de conexão'));
    } finally {
      setPausaLoading(false);
    }
  };

  const handleRetomarPausa = async () => {
    if (!user || !idLote || pausaLoading) return;
    if (retomarBloqueado) {
      if (retomarBloqueadoAlmoco) {
        alert(`Pausa de almoço obrigatória em andamento. Retomada liberada em ${formatarRegressivo(segundosRestantesAlmoco)}.`);
      } else if (retomarBloqueadoDescanso) {
        alert('Descanso pós-expediente em andamento. Aguarde o início do próximo expediente para retomar.');
      }
      return;
    }

    setPausaLoading(true);
    try {
      const idPausaAtual = pausaAtiva?.ID ?? pausaAtivaRef.current?.ID;
      const res = await finalizarPausaLote(idLote, idPausaAtual);

      // Atualização otimista imediata usando o registro fechado retornado pelo servidor (botão volta para "Pausar" em 0ms)
      pausasVersionRef.current++;
      const nowIso = new Date().toISOString();
      const pausaFechada = res?.pausa;
      const minDecorridos = Math.max(0, Math.floor(pausaElapsedSec / 60));
      setPausas(prev =>
        prev.map((p: any) => {
          if (pausaFechada && Number(p.ID) === Number(pausaFechada.ID)) return pausaFechada;
          if (!p.DataHoraFim) {
            return { ...p, DataHoraFim: nowIso, DataHoraFimISO: nowIso, DuracaoMinutos: p.DuracaoMinutos ?? minDecorridos };
          }
          return p;
        })
      );
      pausaAtivaRef.current = null;
      pausaAnchorMsRef.current = null;
      setPausaElapsedSec(0);
      setDescansoNavDestino(null);

      // GPS permanece ativo continuamente (nunca foi parado durante a pausa)

      await fetchPausas();
      fetchLoteLogs(true);
    } catch (err: any) {
      if (err?.status === 403 && err?.data?.mensagem) {
        alert(err.data.mensagem);
        fetchInfoJornadaLote();
        fetchPausas();
      } else {
        alert('Não foi possível retomar a rota: ' + (err?.message || 'Erro de conexão'));
      }
    } finally {
      setPausaLoading(false);
    }
  };

  const abrirModalRetornoBase = (formal?: boolean) => {
    if (!user) return;
    const base = getDestinoBase();
    const todasTratadasLista =
      entregasRef.current.length > 0 &&
      entregasRef.current.every((e: any) => isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA));
    const isFormal = formal !== undefined ? formal : todasTratadasLista;

    let audio: HTMLAudioElement | null = null;
    if (isFormal) {
      try {
        if ('audioSession' in navigator) {
          try { (navigator as any).audioSession.type = 'playback'; } catch (e) {}
        }
        audio = new Audio('data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU2LjM2LjEwMAAAAAAAAAAAAAAA//OEAAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAEAAABIADAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDV1dXV1dXV1dXV1dXV1dXV1dXV1dXV1dXV6urq6urq6urq6urq6urq6urq6urq6urq6v////////////////////////////////8AAAAATGF2YzU2LjQxAAAAAAAAAAAAAAAAJAAAAAAAAAAAASDs90hvAAAAAAAAAAAAAAAAAAAA//MUZAAAAAGkAAAAAAAAA0gAAAAATEFN//MUZAMAAAGkAAAAAAAAA0gAAAAARTMu//MUZAYAAAGkAAAAAAAAA0gAAAAAOTku//MUZAkAAAGkAAAAAAAAA0gAAAAANVVV');
        audio.loop = true;
        audio.play().then(() => {
          (window as any)._gpsSilentAudio = audio;
        }).catch(() => {});
      } catch {}
    }

    setNavModalEntrega({
      NumeroPedido: 'RETORNO',
      NomeCliente: base.nome,
      EnderecoEntrega: base.endereco,
      LatitudeEntrega: base.lat,
      LongitudeEntrega: base.lng,
      IDEmpresa: user.idEmpresa,
      somenteNavegacao: !isFormal,
    });
    setNavModalAudio(audio);
    setShowNavModal(true);
  };

  const handleFinalizarRotaNaBase = async () => {
    if (!user || !idLote || finalizandoRota) return;
    setFinalizandoRota(true);
    try {
      const coords = await capturarCoordsRapidas(2500);
      const res = await motoristaFinalizarRota(idLote, coords);

      const entreguesCalc =
        res?.entregues !== undefined && res?.entregues !== null
          ? Number(res.entregues)
          : entregasRef.current.filter((e: any) => isStatusEntregue(e.StatusEntrega || e.SITUACAOENTREGA)).length;
      const naoEntreguesCalc =
        res?.naoEntregues !== undefined && res?.naoEntregues !== null
          ? Number(res.naoEntregues)
          : entregasRef.current.filter((e: any) => isStatusNaoEntregue(e.StatusEntrega || e.SITUACAOENTREGA)).length;
      setResumoRotaFinalizada({ entregues: entreguesCalc, naoEntregues: naoEntreguesCalc });

      window.dispatchEvent(new CustomEvent('parar-gps'));
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = null;
      }
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLOSE_TRANSPORT_NOTIFICATION' });
      }
      try {
        localStorage.removeItem('magicroute_retorno_base');
        localStorage.removeItem('lote_recem_finalizado');
        sessionStorage.setItem(
          'magicroute_lote_finalizado_recente',
          JSON.stringify({ idLote: String(idLote), ts: Date.now() })
        );
      } catch {}

      // Atualização otimista imediata da situação do lote e encerramento local de pausas
      fetchVersionRef.current++;
      pausasVersionRef.current++;
      const loteConcluidoLista = entregasRef.current.map((e: any) => ({
        ...e,
        SituacaoLote: 'Concluido',
      }));
      entregasRef.current = loteConcluidoLista;
      setEntregas(loteConcluidoLista);
      const nowIsoFim = new Date().toISOString();
      setPausas(prev =>
        prev.map((p: any) => (!p.DataHoraFim ? { ...p, DataHoraFim: nowIsoFim, DataHoraFimISO: nowIsoFim } : p))
      );
      pausaAtivaRef.current = null;
      pausaAnchorMsRef.current = null;
      setPausaElapsedSec(0);

      setRetornandoBase(false);
      setEntregaEmTransporte(null);
      setShowCelebration(false);
      setShowRotaFinalizadaModal(true);

      await Promise.all([
        fetchEntregas(true),
        fetchPausas(),
        fetchLoteLogs(true),
      ]);
    } catch (err: any) {
      alert('Não foi possível finalizar a rota na base: ' + (err?.message || 'Verifique sua conexão e tente novamente.'));
    } finally {
      setFinalizandoRota(false);
    }
  };

  // Inicia GPS e dispara evento de entrega, depois abre o app escolhido
  const prosseguirNavegacao = (entrega: any, audio: HTMLAudioElement | null, app: 'waze' | 'maps' | 'none') => {
    if (!user) return;
    const isRetornoDeposito = String(entrega.NumeroPedido) === 'RETORNO';

    if (isRetornoDeposito && entrega.somenteNavegacao) {
      // Ainda há entregas pendentes: apenas abre navegação sem ativar estado formal de retorno à base
      if (app !== 'none') {
        const lat = entrega.LatitudeEntrega || entrega.LATITUDE;
        const lng = entrega.LongitudeEntrega || entrega.LONGITUDE;
        const enderecoStr = entrega.EnderecoEntrega || entrega.ENDERECO || '';
        abrirNavegador(app, lat, lng, enderecoStr);
      }
      return;
    }

    // Se houver pausa ativa, encerra automaticamente ao voltar a dirigir
    if (pausaAtivaRef.current) {
      encerrarPausaSilenciosa();
    }

    widgetDismissedRef.current = false;
    setWidgetDismissed(false);

    if (isRetornoDeposito) {
      adicionarGpsLog('Iniciando retorno à base...');
      setRetornandoBase(true);
      try {
        localStorage.setItem('magicroute_retorno_base', JSON.stringify({
          idLote: String(idLote),
          iniciadoEm: new Date().toISOString(),
        }));
      } catch {}

      iniciarRetornoBase(idLote, entrega.NomeCliente)
        .then(() => fetchLoteLogs(true))
        .catch((err) => console.warn('Aviso ao registrar log de retorno à base:', err));

      // Disparar GPS com NumeroPedido = 'RETORNO'
      window.dispatchEvent(new CustomEvent('iniciar-gps', {
        detail: {
          idEmpresa: String(entrega.IDEmpresa || user.idEmpresa),
          idLote: String(idLote),
          numeroPedido: 'RETORNO',
          nomeCliente: String(entrega.NomeCliente || 'Retorno à Base'),
          audioElement: audio,
        }
      }));

      if (app !== 'none') {
        const lat = entrega.LatitudeEntrega || entrega.LATITUDE;
        const lng = entrega.LongitudeEntrega || entrega.LONGITUDE;
        const enderecoStr = entrega.EnderecoEntrega || entrega.ENDERECO || '';
        abrirNavegador(app, lat, lng, enderecoStr);
      }
      return;
    }

    // Se estava em retorno à base e iniciou/retentou uma entrega, limpa retorno à base
    if (retornandoBase) {
      setRetornandoBase(false);
      try { localStorage.removeItem('magicroute_retorno_base'); } catch {}
    }

    adicionarGpsLog('Iniciando processo de entrega...');

    const ativarTransporteENavegacao = () => {
      fetchVersionRef.current++;
      const atualizadas = entregasRef.current.map(ent =>
        isSameEntrega(ent, entrega)
          ? { ...ent, StatusEntrega: 'Em Transporte', SITUACAOENTREGA: 'Em Transporte' }
          : ent
      );
      entregasRef.current = atualizadas;
      setEntregas(atualizadas);

      setEntregaEmTransporte({ ...entrega, StatusEntrega: 'Em Transporte', SITUACAOENTREGA: 'Em Transporte' });

      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        const clienteNome = entrega.NomeCliente || entrega.NOMECLIENTE || `Pedido ${entrega.NumeroPedido}`;
        const endereco = entrega.EnderecoEntrega || entrega.ENDERECO || '';
        navigator.serviceWorker.controller.postMessage({
          type: 'SHOW_TRANSPORT_NOTIFICATION',
          clienteNome,
          endereco
        });
      }

      window.dispatchEvent(new CustomEvent('iniciar-gps', {
        detail: {
          idEmpresa: String(entrega.IDEmpresa || user.idEmpresa),
          idLote: String(idLote),
          numeroPedido: String(entrega.NumeroPedido || entrega.NrNotaFiscal || entrega.NRDOCUMENTO || ''),
          nomeCliente: String(entrega.NomeCliente || entrega.NOMECLIENTE || ''),
          audioElement: audio
        }
      }));

      if (app !== 'none') {
        const lat = entrega.LatitudeEntrega || entrega.LATITUDE;
        const lng = entrega.LongitudeEntrega || entrega.LONGITUDE;
        const enderecoStr = entrega.EnderecoEntrega || entrega.ENDERECO || '';
        abrirNavegador(app, lat, lng, enderecoStr);
      }
    };

    // Só ativa GPS, notificação SW e abre Waze/Maps após validação server-side (ou em erro de rede offline real, NUNCA em 403!)
    const chave = buildEntregaChave(entrega);
    gravarEvento(user.codigo, user.codigo, 'InicioEntrega', chave)
      .then(async () => {
        ativarTransporteENavegacao();
        await fetchEntregas(true);
        fetchLoteLogs(true);
      })
      .catch((err: any) => {
        if (err?.status === 403) {
          if (audio) {
            try { audio.pause(); } catch {}
          }
          alert(err?.data?.mensagem || err?.message || 'Início de entrega bloqueado pelo controle de jornada.');
          fetchInfoJornadaLote();
          fetchPausas();
          return;
        }
        // Erro de rede/offline real: enfileira offline e prossegue com GPS + navegação
        console.error('Aviso: falha ao gravar início de entrega (salvo na fila offline):', err);
        enfileirarEventoOffline({
          codigoUsuario: user.codigo,
          codigoMotorista: user.codigo,
          tipoEvento: 'InicioEntrega',
          chave,
        });
        ativarTransporteENavegacao();
      });
  };

  const handleIniciarEntrega = async (entrega: any) => {
    if (!user) return;

    // Verificação imediata de bloqueio de jornada/pausa obrigatória (Motorista)
    if (!isAdm) {
      if (!jornadaCarregada) {
        alert('Carregando regras de jornada do servidor. Tente novamente em instantes.');
        return;
      }
      if (retomarBloqueadoAlmoco) {
        alert(`Pausa de almoço obrigatória em andamento. Retomada liberada em ${formatarRegressivo(segundosRestantesAlmoco)}.`);
        return;
      }
      if (estadoExpediente.bloqueado) {
        if (estadoExpediente.codigo === 'ANTES_DO_EXPEDIENTE') {
          alert(`Seu expediente inicia às ${estadoExpediente.inicioHora}. Liberação em ${formatarRegressivo(estadoExpediente.segundosRestantes)}.`);
        } else if (estadoExpediente.codigo === 'POS_EXPEDIENTE') {
          setDescansoNavDestino(null);
          setShowDescansoModal(true);
        } else {
          alert('Hoje não há expediente liberado na sua jornada. Aguarde o próximo dia útil ou liberação do gestor.');
        }
        return;
      }
    }

    const keyIni = getEntregaKey(entrega);
    setIniciandoKey(keyIni);

    // Se houver pausa ativa (e liberada), encerrar automaticamente ao iniciar uma entrega
    if (pausaAtivaRef.current) {
      encerrarPausaSilenciosa();
    }

    // Pedir permissão de notificações sem travar a abertura do modal
    if ('Notification' in window && Notification.permission === 'default') {
      try {
        Notification.requestPermission().catch(() => {});
      } catch (e) {}
    }

    const { wazeUrl, mapsUrl } = buildNavUrls(entrega);

    // Iniciar áudio silencioso no gesto de clique (obrigatório para mobile)
    let audio: HTMLAudioElement | null = null;
    try {
      if ('audioSession' in navigator) {
        try { (navigator as any).audioSession.type = 'playback'; } catch (e) {}
      }
      audio = new Audio('data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU2LjM2LjEwMAAAAAAAAAAAAAAA//OEAAAAAAAAAAAAAAAAAAAAAAAASW5mbwAAAA8AAAAEAAABIADAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDV1dXV1dXV1dXV1dXV1dXV1dXV1dXV1dXV6urq6urq6urq6urq6urq6urq6urq6urq6v////////////////////////////////8AAAAATGF2YzU2LjQxAAAAAAAAAAAAAAAAJAAAAAAAAAAAASDs90hvAAAAAAAAAAAAAAAAAAAA//MUZAAAAAGkAAAAAAAAA0gAAAAATEFN//MUZAMAAAGkAAAAAAAAA0gAAAAARTMu//MUZAYAAAGkAAAAAAAAA0gAAAAAOTku//MUZAkAAAGkAAAAAAAAA0gAAAAANVVV');
      audio.loop = true;
      audio.play().then(() => {
        (window as any)._gpsSilentAudio = audio;
        if ('mediaSession' in navigator) {
          navigator.mediaSession.metadata = new MediaMetadata({
            title: 'Rastreamento MagicRoute',
            artist: 'Em Transporte',
            album: 'GPS Ativo'
          });
        }
      }).catch(() => {});
    } catch (e) {}

    // Pedir permissão de localização (timeout curto de 2s para feedback imediato)
    if (!navigator.geolocation) {
      alert('Seu navegador não suporta geolocalização.');
      setIniciandoKey(null);
      setNavModalEntrega(entrega);
      setNavModalAudio(audio);
      setShowNavModal(true);
      return;
    }

    navigator.geolocation.getCurrentPosition(
      () => {
        setIniciandoKey(null);
        setNavModalEntrega(entrega);
        setNavModalAudio(audio);
        setShowNavModal(true);
      },
      (error) => {
        if (error.code === error.PERMISSION_DENIED) {
          if (audio) { try { audio.pause(); (window as any)._gpsSilentAudio = null; } catch (e) {} }
          alert(
            "Atenção: Acesso à localização foi negado.\n\n" +
            "O rastreamento não funcionará até que você conceda permissão nas configurações do celular."
          );
        }
        setIniciandoKey(null);
        setNavModalEntrega(entrega);
        setNavModalAudio(audio);
        setShowNavModal(true);
      },
      { enableHighAccuracy: false, timeout: 2000, maximumAge: 60000 }
    );

    void wazeUrl; void mapsUrl;
  };



  const handleCancelarInicio = async (entrega: any) => {
    if (!user) return;
    const confirm = window.confirm("Deseja realmente cancelar o trajeto iniciado de entrega?");
    if (!confirm) return;

    const chave = buildEntregaChave(entrega);
    try {
      await gravarEvento(user.codigo, user.codigo, 'LimpaInicioFinalEntrega', chave);

      // Só para o GPS e limpa estado após confirmação do servidor
      window.dispatchEvent(new CustomEvent('parar-gps'));
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = null;
      }
      fetchVersionRef.current++;
      const atualizadas = entregasRef.current.map(ent =>
        isSameEntrega(ent, entrega)
          ? { ...ent, StatusEntrega: 'Pendente', SITUACAOENTREGA: 'Pendente' }
          : ent
      );
      entregasRef.current = atualizadas;
      setEntregas(atualizadas);
      setEntregaEmTransporte(null);
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLOSE_TRANSPORT_NOTIFICATION' });
      }
      await fetchEntregas(true);
      fetchLoteLogs(true);
    } catch (err) {
      console.error('Erro ao cancelar início da entrega:', err);
      alert('Não foi possível cancelar agora (verifique sua conexão com a internet). O rastreamento segue ativo.');
    }
  };

  const handleFinalizarEntrega = async (entrega: any) => {
    if (!user) return;

    // Se entrega ainda NÃO foi iniciada (Pendente) e motorista está bloqueado pela jornada/almoço, bloqueia baixa direta!
    // Se entrega JÁ ESTÁ Em Transporte, permite finalizar SEMPRE (mesmo após o fim do expediente).
    const statusAtualItem = entrega.StatusEntrega || entrega.SITUACAOENTREGA || '';
    const jaEstaEmTransporte = isStatusEmTransporte(statusAtualItem);
    if (!isAdm && !jaEstaEmTransporte) {
      if (!jornadaCarregada) {
        alert('Carregando regras de jornada do servidor. Tente novamente em instantes.');
        return;
      }
      if (retomarBloqueadoAlmoco) {
        alert(`Pausa de almoço obrigatória em andamento. Retomada liberada em ${formatarRegressivo(segundosRestantesAlmoco)}.`);
        return;
      }
      if (estadoExpediente.bloqueado) {
        if (estadoExpediente.codigo === 'ANTES_DO_EXPEDIENTE') {
          alert(`Seu expediente inicia às ${estadoExpediente.inicioHora}. Liberação em ${formatarRegressivo(estadoExpediente.segundosRestantes)}.`);
        } else if (estadoExpediente.codigo === 'POS_EXPEDIENTE') {
          setDescansoNavDestino(null);
          setShowDescansoModal(true);
        } else {
          alert('Hoje não há expediente liberado na sua jornada.');
        }
        return;
      }
    }

    const keyEntrega = getEntregaKey(entrega);
    if (finalizandoKey === keyEntrega) return;
    setFinalizandoKey(keyEntrega);

    const chave = buildEntregaChave(entrega);

    // Encerrar pausa ativa automaticamente ao dar baixa em entrega
    if (pausaAtivaRef.current) {
      encerrarPausaSilenciosa();
    }

    const listaAnterior = entregasRef.current;
    const idxAtual = listaAnterior.findIndex(e => isSameEntrega(e, entrega));
    const listaAtualizada = listaAnterior.map(e =>
      isSameEntrega(e, entrega)
        ? { ...e, StatusEntrega: 'Entregue', SITUACAOENTREGA: 'Entregue' }
        : e
    );

    const abrirProximoPasso = (listaPosBaixa: any[]) => {
      const sitLote = listaPosBaixa[0]?.SituacaoLote || 'Em Aberto';
      const pendentesNormais = listaPosBaixa.filter(
        (e: any) => !isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA)
      );
      const naoEntreguesRestantes = listaPosBaixa.filter(
        (e: any) => isStatusNaoEntregue(e.StatusEntrega || e.SITUACAOENTREGA)
      );

      if (pendentesNormais.length === 0) {
        if (naoEntreguesRestantes.length === 0) {
          if (!isLoteConcluido(sitLote)) {
            setShowCelebration(true);
          }
          return;
        }
        // Restam apenas entregas "Não Entregue": se pós-expediente/dia sem expediente, oferecer descanso/retorno em vez de retentar
        if (!isAdm && (estadoExpediente.codigo === 'POS_EXPEDIENTE' || estadoExpediente.codigo === 'DIA_SEM_EXPEDIENTE')) {
          setDescansoNavDestino(null);
          setShowDescansoModal(true);
          return;
        }
        // Dentro do expediente: oferecer "Retentar entrega" OU "Iniciar Retorno à Base"
        const proxNaoEnt =
          (idxAtual >= 0
            ? listaPosBaixa.slice(idxAtual + 1).find((e: any) => isStatusNaoEntregue(e.StatusEntrega || e.SITUACAOENTREGA))
            : null) || naoEntreguesRestantes[0];
        if (proxNaoEnt && !isLoteConcluido(sitLote)) {
          setProximaEntregaModal({
            concluida: entrega,
            proxima: proxNaoEnt,
            restantes: naoEntreguesRestantes.length,
            somenteNaoEntregues: true,
            qtdNaoEntregues: naoEntreguesRestantes.length,
          });
        }
        return;
      }

      const isPendenteNormal = (e: any) => !isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA);

      let proxima: any = null;
      if (idxAtual >= 0) {
        proxima = listaPosBaixa.slice(idxAtual + 1).find(isPendenteNormal) || null;
      }
      if (!proxima) {
        proxima = listaPosBaixa.find(isPendenteNormal) || null;
      }

      if (proxima) {
        // Se o expediente já encerrou após finalizar a entrega em curso, convida a pausar para descanso
        if (!isAdm && (estadoExpediente.codigo === 'POS_EXPEDIENTE' || estadoExpediente.codigo === 'DIA_SEM_EXPEDIENTE')) {
          setDescansoNavDestino(null);
          setShowDescansoModal(true);
          return;
        }
        setProximaEntregaModal({
          concluida: entrega,
          proxima,
          restantes: pendentesNormais.length,
          somenteNaoEntregues: false,
          qtdNaoEntregues: naoEntreguesRestantes.length,
        });
      }
    };

    try {
      await gravarEvento(user.codigo, user.codigo, 'FimEntrega', chave);

      // Atualização otimista imediata antes do fetch silencioso + invalida fetches antigos
      fetchVersionRef.current++;
      entregasRef.current = listaAtualizada;
      setEntregas(listaAtualizada);

      // GPS CONTÍNUO: mantém o GPS rodando até a finalização final da rota na base!
      setEntregaEmTransporte(null);
      if ('serviceWorker' in navigator && navigator.serviceWorker.controller) {
        navigator.serviceWorker.controller.postMessage({ type: 'CLOSE_TRANSPORT_NOTIFICATION' });
      }

      abrirProximoPasso(listaAtualizada);

      await fetchEntregas(true);
      fetchLoteLogs(true);
    } catch (err: any) {
      if (err?.status === 403) {
        alert(err?.data?.mensagem || err?.message || 'Operação bloqueada pelo controle de jornada.');
        fetchInfoJornadaLote();
        fetchPausas();
        return;
      }
      console.error('Erro ao finalizar entrega (enfileirando offline):', err);
      enfileirarEventoOffline({
        codigoUsuario: user.codigo,
        codigoMotorista: user.codigo,
        tipoEvento: 'FimEntrega',
        chave,
      });
      setEntregaEmTransporte(null);
      fetchVersionRef.current++;
      entregasRef.current = listaAtualizada;
      setEntregas(listaAtualizada);
      abrirProximoPasso(listaAtualizada);
      alert('Sem sinal de internet agora. A baixa foi salva na fila offline e será enviada automaticamente assim que a conexão voltar.');
    } finally {
      setFinalizandoKey(null);
    }
  };

  const handleAbrirModalOcorrencia = (entrega: any) => {
    setOcorrenciaEntrega(entrega);
    setOcorrenciaMotivo('');
    setOcorrenciaObs('');
  };

  const handleConfirmarOcorrencia = async () => {
    if (!user || !ocorrenciaEntrega || salvandoOcorrencia) return;
    if (!ocorrenciaMotivo) {
      alert('Selecione o motivo da não entrega.');
      return;
    }
    if (ocorrenciaMotivo === 'Outro' && !ocorrenciaObs.trim()) {
      alert('Descreva o motivo na observação.');
      return;
    }

    setSalvandoOcorrencia(true);
    try {
      if (pausaAtivaRef.current) {
        encerrarPausaSilenciosa();
      }

      const res = await registrarOcorrenciaEntrega({
        IDLote: idLote,
        NumeroPedido: String(ocorrenciaEntrega.NumeroPedido || '').trim() || undefined,
        NrNotaFiscal: String(ocorrenciaEntrega.NrNotaFiscal || ocorrenciaEntrega.NRDOCUMENTO || '').trim() || undefined,
        Motivo: ocorrenciaMotivo,
        Observacao: ocorrenciaObs.trim() || undefined,
      });

      const motivoSalvo = res?.observacoes || `${ocorrenciaMotivo}${ocorrenciaObs.trim() ? ` — ${ocorrenciaObs.trim()}` : ''}`;
      const horaFinalSalva = res?.horaFinalEntrega || '';

      const listaAnterior = entregasRef.current;
      const idxAtual = listaAnterior.findIndex((e) => isSameEntrega(e, ocorrenciaEntrega));
      const listaAtualizada = listaAnterior.map((e) =>
        isSameEntrega(e, ocorrenciaEntrega)
          ? {
              ...e,
              StatusEntrega: 'Não Entregue',
              SITUACAOENTREGA: 'Não Entregue',
              Observacoes: motivoSalvo,
              ...(horaFinalSalva ? { HoraFinalEntrega: horaFinalSalva } : {}),
            }
          : e
      );

      fetchVersionRef.current++;
      entregasRef.current = listaAtualizada;
      setEntregas(listaAtualizada);

      if (entregaEmTransporte && isSameEntrega(entregaEmTransporte, ocorrenciaEntrega)) {
        setEntregaEmTransporte(null);
      }

      const entregaTratada = ocorrenciaEntrega;
      setOcorrenciaEntrega(null);
      setOcorrenciaMotivo('');
      setOcorrenciaObs('');

      // Oferecer próxima parada pendente ou retorno à base se todas tratadas
      const sitLote = listaAtualizada[0]?.SituacaoLote || 'Em Aberto';
      const pendentesNormais = listaAtualizada.filter(
        (e: any) => !isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA)
      );
      if (pendentesNormais.length === 0) {
        if (!isLoteConcluido(sitLote)) {
          setShowCelebration(true);
        }
      } else {
        const isPend = (e: any) => !isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA);
        const proxima =
          (idxAtual >= 0 ? listaAtualizada.slice(idxAtual + 1).find(isPend) : null) ||
          listaAtualizada.find(isPend) ||
          null;
        if (proxima) {
          if (!isAdm && (estadoExpediente.codigo === 'POS_EXPEDIENTE' || estadoExpediente.codigo === 'DIA_SEM_EXPEDIENTE')) {
            setDescansoNavDestino(null);
            setShowDescansoModal(true);
          } else {
            const qtdNaoEnt = listaAtualizada.filter((e: any) => isStatusNaoEntregue(e.StatusEntrega || e.SITUACAOENTREGA)).length;
            setProximaEntregaModal({
              concluida: entregaTratada,
              proxima,
              restantes: pendentesNormais.length,
              somenteNaoEntregues: false,
              qtdNaoEntregues: qtdNaoEnt,
            });
          }
        }
      }

      await fetchEntregas(true);
      fetchLoteLogs(true);
    } catch (err: any) {
      alert(err?.data?.mensagem || err?.message || 'Não foi possível registrar a ocorrência. Tente novamente.');
    } finally {
      setSalvandoOcorrencia(false);
    }
  };

  const handleReabrirEntrega = async (entrega: any) => {
    if (!user) return;
    const chave = buildEntregaChave(entrega);

    try {
      await gravarEvento(user.codigo, user.codigo, 'LimpaInicioFinalEntrega', chave);
      window.dispatchEvent(new CustomEvent('parar-gps'));
      fetchVersionRef.current++;
      const atualizadas = entregasRef.current.map(ent =>
        isSameEntrega(ent, entrega)
          ? { ...ent, StatusEntrega: 'Pendente', SITUACAOENTREGA: 'Pendente' }
          : ent
      );
      entregasRef.current = atualizadas;
      setEntregas(atualizadas);
      await fetchEntregas(true);
      fetchLoteLogs(true);
    } catch (err) {
      console.error('Erro ao reabrir entrega:', err);
      alert('Não foi possível reabrir a entrega agora. Verifique sua conexão com a internet e tente novamente.');
    }
  };

  const handleAlterarLiberacaoInicio = async (novoValor: 0 | 1) => {
    if (!user || !idLote || liberacaoLoading) return;
    setLiberacaoLoading(true);
    try {
      await alterarLiberacaoInicioLote(user.idEmpresa, idLote, novoValor, user.nomeUsuario);
      // Atualização otimista imediata da flag LiberadoInicio
      fetchVersionRef.current++;
      setLiberadoInicio(novoValor);
      const atualizadas = entregasRef.current.map((e: any) => ({ ...e, LiberadoInicio: novoValor }));
      entregasRef.current = atualizadas;
      setEntregas(atualizadas);
      await Promise.all([fetchEntregas(true), fetchLoteLogs(true)]);
    } catch (err: any) {
      alert('Erro ao atualizar liberação da rota: ' + err.message);
    } finally {
      setLiberacaoLoading(false);
    }
  };

  const handleFinalizarLote = async () => {
    if (!user || !idLote || acaoLoteLoading) return;
    if (!window.confirm('Deseja realmente dar baixa / finalizar este lote de entrega?')) return;
    setAcaoLoteLoading(true);
    try {
      await finalizarLote(user.idEmpresa, idLote, user.nomeUsuario);
      // Atualização otimista imediata da situação do lote e fechamento de pausas abertas
      fetchVersionRef.current++;
      pausasVersionRef.current++;
      const atualizadas = entregasRef.current.map((e: any) => ({ ...e, SituacaoLote: 'Concluido' }));
      entregasRef.current = atualizadas;
      setEntregas(atualizadas);
      const nowIso = new Date().toISOString();
      setPausas(prev => prev.map((p: any) => (!p.DataHoraFim ? { ...p, DataHoraFim: nowIso, DataHoraFimISO: nowIso } : p)));
      pausaAtivaRef.current = null;
      pausaAnchorMsRef.current = null;
      setPausaElapsedSec(0);
      await Promise.all([fetchEntregas(true), fetchPausas(), fetchLoteLogs(true)]);
    } catch (err: any) {
      alert('Erro ao finalizar lote: ' + err.message);
    } finally {
      setAcaoLoteLoading(false);
    }
  };

  const handleReabrirLote = async () => {
    if (!user || !idLote || acaoLoteLoading) return;
    if (!window.confirm('Deseja realmente reabrir este lote de entrega?')) return;
    setAcaoLoteLoading(true);
    try {
      await reabrirLote(user.idEmpresa, idLote, user.nomeUsuario);
      // Atualização otimista imediata da situação do lote para Em Aberto
      fetchVersionRef.current++;
      const atualizadas = entregasRef.current.map((e: any) => ({ ...e, SituacaoLote: 'Em Aberto' }));
      entregasRef.current = atualizadas;
      setEntregas(atualizadas);
      await Promise.all([fetchEntregas(true), fetchPausas(), fetchLoteLogs(true)]);
    } catch (err: any) {
      alert('Erro ao reabrir lote: ' + err.message);
    } finally {
      setAcaoLoteLoading(false);
    }
  };

  const handleAbrirMapa = (entrega: any) => {
    const lat = entrega.LatitudeEntrega || entrega.LATITUDE;
    const lng = entrega.LongitudeEntrega || entrega.LONGITUDE;
    const endereco = entrega.EnderecoEntrega || entrega.ENDERECO || '';

    if (lat && lng && lat !== '0' && lng !== '0') {
      window.open(`https://www.google.com/maps?q=${lat},${lng}`, '_blank');
    } else if (endereco) {
      window.open(`https://www.google.com/maps/search/${encodeURIComponent(endereco)}`, '_blank');
    }
  };

  const draggedIndexRef = useRef<number | null>(null);
  const saveVersionRef = useRef<number>(0);

  const salvarNovaOrdem = async (novaLista: any[]) => {
    if (!user || !idLote) return;
    
    // Atualizar sequências visuais locais imediatamente
    const listaComSequencia = novaLista.map((item, idx) => ({
      ...item,
      SequenciaRoteirizada: idx + 1
    }));

    entregasRef.current = listaComSequencia;
    setEntregas([...listaComSequencia]);

    const currentVersion = ++saveVersionRef.current;

    try {
      const sequenciasPayload = listaComSequencia.map((entrega, idx) => ({
        NrNotaFiscal: entrega.NrNotaFiscal || entrega.NRDOCUMENTO || '',
        NumeroPedido: entrega.NumeroPedido || '',
        SequenciaOriginal: entrega.SequenciaOriginal || entrega.SEQUENCIAORIGINAL || null,
        Sequencia: idx + 1
      }));

      try {
        await atualizarSequencia(
          user.idEmpresa,
          idLote,
          '',
          0,
          '',
          undefined,
          sequenciasPayload
        );
      } catch (batchErr) {
        console.warn('Envio em lote falhou ou backend antigo; executando atualizações individuais:', batchErr);
        await Promise.all(
          listaComSequencia.map((entrega, idx) => {
            const nf = entrega.NrNotaFiscal || entrega.NRDOCUMENTO || '';
            const pedido = entrega.NumeroPedido || '';
            const seqOrig = entrega.SequenciaOriginal || entrega.SEQUENCIAORIGINAL || undefined;
            return atualizarSequencia(user.idEmpresa, idLote, nf, idx + 1, pedido, seqOrig);
          })
        );
      }
      
      // Se houve uma nova movimentação do usuário enquanto salvava, aborta
      if (saveVersionRef.current !== currentVersion) return;

      const resRotManual = await roteirizarLote(user.idEmpresa, idLote, '0', formHoraSaida, formTempoAtendimento, user.nomeUsuario);
      if (resRotManual?.cronogramaJornada) {
        setCronogramaJornada(resRotManual.cronogramaJornada);
      }
      
      if (saveVersionRef.current !== currentVersion) return;

      setIsRouteForced(true);
      fetchInfoJornadaLote();

      // Em vez de refazer o fetch no banco e arriscar ler a view antes da sincronização do SQL Server,
      // buscamos os dados novos e mesclamos os ETAs mantendo a ordem exata da lista do usuário
      try {
        const isAdm = user.tipoPessoaAtivo === 'Administrador';
        const result = await buscarEntregasPorLote(user.idEmpresa, isAdm ? '' : user.codigo, idLote);
        
        if (saveVersionRef.current !== currentVersion) return;

        if (Array.isArray(result) && result.length > 0) {
          const mapNovosDados = new Map();
          result.forEach((item: any) => {
            const key = item.SequenciaOriginal || item.NrNotaFiscal || item.NumeroPedido;
            if (key) mapNovosDados.set(String(key), item);
          });

          // Atualizar horários previstos/ETAs e totais do lote mantendo a posição exata da tela
          const horaSaidaLote = result[0]?.HoraSaidaPrevista;
          const horaRetornoLote = result[0]?.HoraRetornoPrevista;

          const listaAtualizada = entregasRef.current.map((ent: any) => {
            const key = ent.SequenciaOriginal || ent.NrNotaFiscal || ent.NumeroPedido;
            const novo = mapNovosDados.get(String(key));
            const base = novo ? {
              ...ent,
              HoraEntregaPrevista: novo.HoraEntregaPrevista || ent.HoraEntregaPrevista,
              TempoPrevistoEntrega: novo.TempoPrevistoEntrega || ent.TempoPrevistoEntrega,
              DistanciaPrevista: novo.DistanciaPrevista || ent.DistanciaPrevista,
              DataEntregaPrevista: novo.DataEntregaPrevista || ent.DataEntregaPrevista,
              HoraSaidaPrevista: novo.HoraSaidaPrevista || ent.HoraSaidaPrevista,
              HoraRetornoPrevista: novo.HoraRetornoPrevista || ent.HoraRetornoPrevista
            } : ent;

            if (horaSaidaLote) base.HoraSaidaPrevista = horaSaidaLote;
            if (horaRetornoLote) base.HoraRetornoPrevista = horaRetornoLote;

            return base;
          });

          entregasRef.current = listaAtualizada;
          setEntregas([...listaAtualizada]);
        }
      } catch (e) {
        console.warn('Erro ao atualizar ETAs em segundo plano:', e);
      }
    } catch (err) {
      console.error('Erro ao atualizar sequencias:', err);
    }
  };

  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    const listCopy = [...entregasRef.current];
    const item = listCopy[index];
    listCopy.splice(index, 1);
    listCopy.splice(index - 1, 0, item);

    const reordered = listCopy.map((ent, idx) => ({ ...ent, SequenciaRoteirizada: idx + 1 }));
    entregasRef.current = reordered;
    setEntregas(reordered);
    salvarNovaOrdem(reordered);
  };

  const handleMoveDown = (index: number) => {
    if (index >= entregasRef.current.length - 1) return;
    const listCopy = [...entregasRef.current];
    const item = listCopy[index];
    listCopy.splice(index, 1);
    listCopy.splice(index + 1, 0, item);

    const reordered = listCopy.map((ent, idx) => ({ ...ent, SequenciaRoteirizada: idx + 1 }));
    entregasRef.current = reordered;
    setEntregas(reordered);
    salvarNovaOrdem(reordered);
  };

  const handleDragStart = (e: React.DragEvent, index: number) => {
    draggedIndexRef.current = index;
    setDraggedIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    (e.currentTarget as HTMLElement).style.opacity = '0.4';
  };

  const handleDragOver = (e: React.DragEvent, overIndex: number) => {
    e.preventDefault();
    const fromIndex = draggedIndexRef.current;
    if (fromIndex === null || fromIndex === overIndex) return;

    const listCopy = [...entregasRef.current];
    const draggedItem = listCopy[fromIndex];
    if (!draggedItem) return;

    listCopy.splice(fromIndex, 1);
    listCopy.splice(overIndex, 0, draggedItem);
    
    draggedIndexRef.current = overIndex;
    setDraggedIndex(overIndex);

    const reordered = listCopy.map((ent, idx) => ({ ...ent, SequenciaRoteirizada: idx + 1 }));
    entregasRef.current = reordered;
    setEntregas(reordered);
  };

  const handleDragEnd = (e: React.DragEvent) => {
    (e.currentTarget as HTMLElement).style.opacity = '1';
    setDraggedIndex(null);
    draggedIndexRef.current = null;
    const listaFinal = [...entregasRef.current];
    salvarNovaOrdem(listaFinal);
  };

  const getStatusBadge = (status: string) => {
    const s = (status || '').toLowerCase();
    if (s.includes('entregue') && !s.includes('não')) return 'badge-success';
    if (s.includes('transporte')) return 'badge-info';
    if (s.includes('pendente')) return 'badge-warning';
    return 'badge-danger';
  };

  const isAdm = user?.tipoPessoaAtivo === 'Administrador';
  const loteSituacao = entregas.length > 0 ? (entregas[0].SituacaoLote || 'Em Aberto') : loteSituacaoFallback;

  const formatCPF_CNPJ = (val: string) => {
    let v = val.replace(/\D/g, "");
    if (v.length <= 11) {
      v = v.replace(/(\d{3})(\d)/, "$1.$2");
      v = v.replace(/(\d{3})(\d)/, "$1.$2");
      v = v.replace(/(\d{3})(\d{1,2})$/, "$1-$2");
    } else {
      v = v.replace(/^(\d{2})(\d)/, "$1.$2");
      v = v.replace(/^(\d{2})\.(\d{3})(\d)/, "$1.$2.$3");
      v = v.replace(/\.(\d{3})(\d)/, ".$1/$2");
      v = v.replace(/(\d{4})(\d)/, "$1-$2");
    }
    return v;
  };

  const formatCEP = (val: string) => {
    let v = val.replace(/\D/g, "");
    v = v.replace(/^(\d{5})(\d)/, "$1-$2");
    return v.substring(0, 9);
  };

  const formatDate = (val: string) => {
    let v = val.replace(/\D/g, "");
    v = v.replace(/^(\d{2})(\d)/, "$1/$2");
    v = v.replace(/^(\d{2})\/(\d{2})(\d)/, "$1/$2/$3");
    return v.substring(0, 10);
  };

  const formatTime = (val: string) => {
    let v = val.replace(/\D/g, "");
    v = v.replace(/^(\d{2})(\d)/, "$1:$2");
    return v.substring(0, 5);
  };

  const renderFormModal = (title: string, onSubmit: () => void, isNew: boolean) => {
    return (
      <div style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        background: 'rgba(0,0,0,0.5)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 200,
        padding: '20px',
        boxSizing: 'border-box'
      }}>
        <form 
          onSubmit={(e) => { e.preventDefault(); onSubmit(); }}
          style={{
          background: '#ffffff',
          borderRadius: '16px',
          width: '100%',
          maxWidth: '680px',
          maxHeight: '90vh',
          overflowY: 'auto',
          padding: '28px',
          boxShadow: '0 15px 35px rgba(0,0,0,0.2)',
          display: 'flex',
          flexDirection: 'column',
          gap: '16px',
          fontFamily: 'sans-serif',
          boxSizing: 'border-box'
        }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1.5px solid #f1f3f5', paddingBottom: '12px', boxSizing: 'border-box' }}>
            <h3 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 700, color: '#212529' }}>{title}</h3>
            <span style={{ fontSize: '0.75rem', color: '#868e96', background: '#f1f3f5', padding: '4px 8px', borderRadius: '4px', fontWeight: 600 }}>Lote #{idLote}</span>
          </div>
          
          <div style={{ background: '#f8f9fa', padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box' }}>
            <h4 style={{ margin: 0, fontSize: '0.8rem', color: '#8c2cf5', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Dados do Pedido e Status</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1.2fr', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Número Pedido *</label>
                <input 
                  type="text" 
                  value={formPedido} 
                  onChange={(e) => setFormPedido(e.target.value)}
                  disabled={!isNew}
                  required
                  placeholder="Ex: P001"
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: !isNew ? '#e9ecef' : '#ffffff', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Nota Fiscal *</label>
                <input 
                  type="text" 
                  value={formNota} 
                  onChange={(e) => setFormNota(e.target.value)}
                  disabled={!isNew}
                  required
                  placeholder="Ex: NF101A"
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: !isNew ? '#e9ecef' : '#ffffff', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Status da Entrega</label>
                <select
                  value={formStatus}
                  onChange={(e) => setFormStatus(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem', height: '37px' }}
                >
                  <option value="Pendente">Pendente</option>
                  <option value="Em Transporte">Em Transporte</option>
                  <option value="Entregue">Entregue</option>
                  <option value="Nao Entregue">Não Entregue</option>
                </select>
              </div>
            </div>
          </div>

          <div style={{ background: '#f8f9fa', padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box' }}>
            <h4 style={{ margin: 0, fontSize: '0.8rem', color: '#8c2cf5', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Destinatário e Recebimento</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Nome do Cliente *</label>
                <input 
                  type="text" 
                  value={formCliente} 
                  onChange={(e) => setFormCliente(e.target.value)}
                  required
                  placeholder="Nome Completo do Cliente"
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Nome do Recebedor</label>
                  <input 
                    type="text" 
                    value={formNomeRecebimento} 
                    onChange={(e) => setFormNomeRecebimento(e.target.value)}
                    placeholder="Nome de quem assinou"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Documento Recebedor (CPF/RG)</label>
                  <input 
                    type="text" 
                    value={formDocRecebedor} 
                    onChange={(e) => setFormDocRecebedor(formatCPF_CNPJ(e.target.value))}
                    placeholder="Documento de quem assinou"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div style={{ background: '#f8f9fa', padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', boxSizing: 'border-box' }}>
              <h4 style={{ margin: 0, fontSize: '0.8rem', color: '#8c2cf5', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Endereço de Entrega</h4>
              <span style={{ fontSize: '0.65rem', background: 'rgba(140, 44, 245, 0.08)', color: '#8c2cf5', padding: '2px 6px', borderRadius: '4px', fontWeight: 600 }}>Busca CEP integrada</span>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box' }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 2fr 0.8fr', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>CEP</span>
                    {buscandoCep && (
                      <span style={{ fontSize: '0.68rem', color: '#8c2cf5', fontWeight: 600 }}>Buscando...</span>
                    )}
                  </label>
                  <input 
                    type="text" 
                    value={formCep} 
                    onChange={(e) => handleCepChange(e.target.value)}
                    onBlur={handleCepBlur}
                    placeholder="Ex: 13400-000"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Endereço Completo (Rua, Nº) *</label>
                  <input 
                    type="text" 
                    value={formEndereco} 
                    onChange={(e) => setFormEndereco(e.target.value)}
                    required
                    placeholder="Rua, Avenida, Número, Complemento"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Bairro</label>
                  <input 
                    type="text" 
                    value={formBairro} 
                    onChange={(e) => setFormBairro(e.target.value)}
                    placeholder="Bairro"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Cidade *</label>
                  <input 
                    type="text" 
                    value={formCidade} 
                    onChange={(e) => setFormCidade(e.target.value)}
                    required
                    placeholder="Cidade"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                  <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>UF *</label>
                  <input 
                    type="text" 
                    value={formUf} 
                    onChange={(e) => setFormUf(e.target.value)}
                    required
                    placeholder="SP"
                    maxLength={2}
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div style={{ background: '#f8f9fa', padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box' }}>
            <h4 style={{ margin: 0, fontSize: '0.8rem', color: '#8c2cf5', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Valores e Prazo de Entrega</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.2fr 1fr', gap: '12px', width: '100%', boxSizing: 'border-box' }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Valor Receber (R$)</label>
                <input 
                  type="number" 
                  value={formValor} 
                  onChange={(e) => setFormValor(e.target.value)}
                  placeholder="0.00"
                  step="0.01"
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Tipo de Pagamento</label>
                <select
                  value={formPagamento}
                  onChange={(e) => setFormPagamento(e.target.value)}
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem', height: '37px' }}
                >
                  <option value="A Faturar">A Faturar</option>
                  <option value="Dinheiro">Dinheiro</option>
                  <option value="Cartao Credito">Cartão de Crédito</option>
                  <option value="Cartao Debito">Cartão de Débito</option>
                  <option value="Pix">Pix</option>
                  <option value="Cheque">Cheque</option>
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Data Entrega *</label>
                <input 
                  type="text" 
                  value={formDataEntrega} 
                  onChange={(e) => setFormDataEntrega(formatDate(e.target.value))}
                  placeholder="DD/MM/YYYY"
                  required
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Data Exigida</label>
                <input 
                  type="text" 
                  value={formDataExigida} 
                  onChange={(e) => setFormDataExigida(formatDate(e.target.value))}
                  placeholder="DD/MM/YYYY"
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
                <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Hora Exigida</label>
                <input 
                  type="text" 
                  value={formHoraExigida} 
                  onChange={(e) => setFormHoraExigida(formatTime(e.target.value))}
                  placeholder="HH:MM"
                  style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                />
              </div>
            </div>
          </div>

          <div style={{ background: '#f8f9fa', padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '12px', boxSizing: 'border-box' }}>
            <h4 style={{ margin: 0, fontSize: '0.8rem', color: '#8c2cf5', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Janelas de Recebimento (Horários do Cliente)</h4>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', width: '100%', boxSizing: 'border-box' }}>
              <div style={{ borderRight: '1.5px dashed #eaeaea', paddingRight: '16px', display: 'flex', flexDirection: 'column', gap: '8px', boxSizing: 'border-box' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Janela 1 (Ex: Manhã)</span>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', boxSizing: 'border-box' }}>
                  <input 
                    type="text" 
                    value={formHoraInicio1} 
                    onChange={(e) => setFormHoraInicio1(formatTime(e.target.value))}
                    placeholder="Início (08:00)"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                  <span style={{ fontSize: '0.8rem', color: '#868e96' }}>até</span>
                  <input 
                    type="text" 
                    value={formHoraFim1} 
                    onChange={(e) => setFormHoraFim1(formatTime(e.target.value))}
                    placeholder="Fim (11:30)"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', boxSizing: 'border-box' }}>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Janela 2 (Ex: Tarde)</span>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', boxSizing: 'border-box' }}>
                  <input 
                    type="text" 
                    value={formHoraInicio2} 
                    onChange={(e) => setFormHoraInicio2(formatTime(e.target.value))}
                    placeholder="Início (14:40)"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                  <span style={{ fontSize: '0.8rem', color: '#868e96' }}>até</span>
                  <input 
                    type="text" 
                    value={formHoraFim2} 
                    onChange={(e) => setFormHoraFim2(formatTime(e.target.value))}
                    placeholder="Fim (18:00)"
                    style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem' }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', boxSizing: 'border-box' }}>
            <label style={{ fontSize: '0.72rem', fontWeight: 700, color: '#495057' }}>Observações / Instruções Especiais</label>
            <textarea 
              value={formObs} 
              onChange={(e) => setFormObs(e.target.value)}
              placeholder="Ex: Deixar na portaria com o zelador..."
              rows={2}
              style={{ width: '100%', boxSizing: 'border-box', padding: '8px 12px', borderRadius: '8px', border: '1.5px solid #ced4da', outline: 'none', background: '#ffffff', fontSize: '0.85rem', resize: 'vertical', fontFamily: 'sans-serif' }}
            />
          </div>

          {!isNew && (
            <div style={{ background: '#f3f0ff', padding: '16px', borderRadius: '12px', display: 'flex', flexDirection: 'column', gap: '10px', boxSizing: 'border-box', border: '1.5px solid #dcd3ff' }}>
              <h4 style={{ margin: 0, fontSize: '0.8rem', color: '#8c2cf5', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.5px' }}>Trajeto Realizado pelo Motorista (GPS)</h4>
              
              {loadingGpsTrace ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.85rem', color: '#6c757d' }}>
                  <div className="spinner" style={{ width: '16px', height: '16px', border: '2px solid #eaeaea', borderTopColor: '#8c2cf5' }} />
                  <span>Carregando histórico de ruas...</span>
                </div>
              ) : gpsTrace ? (
                <div style={{ fontSize: '0.85rem', color: '#495057', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
                    <span style={{ color: '#2a9d8f', fontWeight: 'bold' }}>Iniciou às {gpsTrace.start.time}:</span>
                    <span style={{ fontWeight: 600 }}>{gpsTrace.start.address}</span>
                  </div>
                  
                  {gpsTrace.streets.length > 0 && (
                    <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                      <span style={{ color: '#8c2cf5', fontWeight: 'bold' }}>Percurso:</span>
                      <span style={{ color: '#495057', fontWeight: 500, background: '#ffffff', padding: '4px 8px', borderRadius: '8px', border: '1px solid #eaeaea' }}>
                        {gpsTrace.streets.join(' ➔ ')}
                      </span>
                    </div>
                  )}
                  
                  <div style={{ display: 'flex', gap: '6px', alignItems: 'flex-start' }}>
                    <span style={{ color: '#e63946', fontWeight: 'bold' }}>Finalizou às {gpsTrace.end.time}:</span>
                    <span style={{ fontWeight: 600 }}>{gpsTrace.end.address}</span>
                  </div>
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: '0.82rem', color: '#868e96', fontStyle: 'italic' }}>
                  Nenhum trajeto de GPS capturado para esta entrega.
                </p>
              )}
            </div>
          )}

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'flex-end', marginTop: '12px', borderTop: '1.5px solid #f1f3f5', paddingTop: '16px', boxSizing: 'border-box' }}>
            <button 
              type="button"
              onClick={() => {
                if (isNew) setShowAddModal(false);
                else setShowEditModal(false);
              }}
              style={{ padding: '10px 18px', border: '1.5px solid #eaeaea', borderRadius: '8px', background: '#ffffff', color: '#495057', fontWeight: 600, cursor: 'pointer', fontSize: '0.85rem' }}
              disabled={formLoading}
            >
              Cancelar
            </button>
            <button 
              type="submit"
              style={{ padding: '10px 22px', border: 'none', borderRadius: '8px', background: '#8c2cf5', color: '#ffffff', fontWeight: 600, cursor: 'pointer', boxShadow: '0 4px 12px rgba(140, 44, 245, 0.2)', fontSize: '0.85rem' }}
              disabled={formLoading}
            >
              {formLoading ? 'Salvando...' : 'Salvar'}
            </button>
          </div>
        </form>
      </div>
    );
  };

  const renderRomaneio = () => null;

  if (isInPip) {
    const isRetornoPip = retornandoBase && !entregaEmTransporte;
    const basePip = getDestinoBase();
    const bgPip = pausaAtiva
      ? 'linear-gradient(135deg, #b45309 0%, #f59e0b 100%)'
      : isRetornoPip
        ? 'linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%)'
        : 'linear-gradient(135deg, #4c1d95 0%, #7c22e8 100%)';
    const badgeLabelPip = pausaAtiva
      ? `EM PAUSA • ${formatarCronometro(pausaElapsedSec)}`
      : isRetornoPip
        ? 'RETORNANDO À BASE'
        : 'GPS ATIVO';
    const dotColorPip = pausaAtiva ? '#fef08a' : isRetornoPip ? '#93c5fd' : '#4ade80';
    const cliPip = pausaAtiva
      ? pausaAtiva.Motivo
      : isRetornoPip
        ? basePip.nome
        : entregaEmTransporte?.NomeCliente || entregaEmTransporte?.NOMECLIENTE || (idLote ? `Lote #${idLote}` : 'Em Rota');
    const pedPip = pausaAtiva
      ? (idLote ? `Lote #${idLote}` : 'Rota pausada')
      : isRetornoPip
        ? `Retorno • Lote #${idLote}`
        : entregaEmTransporte?.NumeroPedido ? `Pedido #${entregaEmTransporte.NumeroPedido}` : 'Rastreamento ativo';

    return (
      <div style={{
        position: 'fixed',
        inset: 0,
        zIndex: 999999,
        background: bgPip,
        color: '#ffffff',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: 'center',
        padding: '10px',
        textAlign: 'center',
        fontFamily: 'sans-serif',
        overflow: 'hidden',
      }}>
        <div style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          background: 'rgba(255, 255, 255, 0.16)',
          border: '1px solid rgba(255, 255, 255, 0.4)',
          borderRadius: '999px',
          padding: '2px 9px',
          fontSize: '10px',
          fontWeight: 800,
          letterSpacing: '0.4px',
          marginBottom: '6px',
        }}>
          <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: dotColorPip, display: 'inline-block' }} />
          {badgeLabelPip}
        </div>
        <div style={{
          fontSize: '12px',
          fontWeight: 800,
          lineHeight: 1.2,
          maxWidth: '100%',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}>
          {cliPip}
        </div>
        <div style={{ fontSize: '10px', opacity: 0.85, marginTop: '2px' }}>
          {pedPip} • MagicRoute
        </div>
      </div>
    );
  }

  if (isAdm) {
    if (!idLote) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', padding: '24px', fontFamily: 'sans-serif', alignItems: 'center', justifyContent: 'center', height: '80vh' }}>
          <Package size={64} style={{ color: '#8c2cf5', opacity: 0.3, marginBottom: '16px' }} />
          <h3 style={{ fontSize: '1.2rem', color: '#495057', marginBottom: '8px', fontWeight: 700 }}>Nenhum Lote Selecionado</h3>
          <p style={{ color: '#6c757d', fontSize: '0.9rem', maxWidth: '300px', textAlign: 'center', margin: '0 0 16px 0' }}>
            Vá para a tela de <strong>Rotas</strong> ou <strong>Dashboard</strong> e clique nas ações de uma rota ativa para abrir as entregas.
          </p>
          <button 
            onClick={() => navigate('/rotas')}
            style={{ background: '#8c2cf5', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '10px 20px', fontWeight: 600, cursor: 'pointer', boxShadow: '0 4px 12px rgba(140, 44, 245, 0.2)' }}
          >
            Ver Rotas
          </button>
        </div>
      );
    }

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', padding: '24px', fontFamily: 'sans-serif' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <button 
                onClick={() => navigate('/rotas')} 
                style={{ background: '#ffffff', border: '1.5px solid #eaeaea', borderRadius: '8px', padding: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', color: '#495057' }}
              >
                <ArrowLeft size={18} />
              </button>
              <div>
                <h1 style={{ fontSize: '1.6rem', fontWeight: 700, color: '#333', margin: 0 }}>Entregas do Lote #{idLote}</h1>
                <p style={{ fontSize: '0.85rem', color: '#868e96', margin: '4px 0 0 0' }}>Administração, edição e sequenciamento da rota</p>
                {entregas.length > 0 && (cronogramaJornada?.horaSaidaInicial || entregas[0].HoraSaidaPrevista) && (() => {
                  const horaIniCab = cronogramaJornada?.horaSaidaInicial || entregas[0].HoraSaidaPrevista;
                  const retornoCab = formatarRetornoPrevisto(entregas[0].HoraRetornoPrevista || entregas[entregas.length - 1].HoraEntregaPrevista);
                  const multiDiaCab = Boolean(cronogramaJornada && cronogramaJornada.dataFimPrevista && cronogramaJornada.dataInicial && cronogramaJornada.dataFimPrevista !== cronogramaJornada.dataInicial);
                  return (
                    <p style={{ fontSize: '0.85rem', color: '#2a9d8f', fontWeight: 700, margin: '4px 0 0 0' }}>
                      Início Previsto: {horaIniCab} • Fim Estimado: {retornoCab} {!multiDiaCab && getTempoTotalTrânsito() && `• Em Trânsito: ${getTempoTotalTrânsito()}`}
                    </p>
                  );
                })()}
                {pausas.length > 0 && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', marginTop: '6px', background: '#fef3c7', border: '1px solid #fcd34d', color: '#92400e', padding: '3px 10px', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 700 }}>
                    <Pause size={12} />
                    <span>
                      {pausas.length} pausa(s) registrada(s) • Total: {formatarDuracaoMin(totalMinutosPausa)}
                      {pausaAtiva ? ` • EM PAUSA AGORA (${pausaAtiva.Motivo})` : ''}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
          
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button 
              onClick={handlePrint}
              style={{ background: '#ffffff', border: '1.5px solid #eaeaea', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', color: '#495057', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}
            >
              <Printer size={16} /> Imprimir Lote
            </button>
            <button 
              onClick={() => navigate(`/mapa?idLote=${idLote}`)}
              style={{ background: '#ffffff', border: '1.5px solid #eaeaea', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', color: '#0c8599', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}
            >
              <Compass size={16} /> Ver no Mapa
            </button>
            <div style={{ display: 'flex', alignItems: 'center', background: '#f8f9fa', padding: '4px 8px', borderRadius: '8px', border: '1.5px solid #eaeaea' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#495057', marginRight: '8px' }}>Data Entrega:</label>
              <input 
                type="date" 
                value={formDataLote}
                onChange={(e) => setFormDataLote(e.target.value)}
                onBlur={handleDataLoteBlur}
                style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '0.85rem', fontWeight: 600, color: '#333' }}
              />
            </div>

            {motoristas.length > 0 && (
              <div style={{ display: 'flex', alignItems: 'center', background: '#f8f9fa', padding: '4px 8px', borderRadius: '8px', border: '1.5px solid #eaeaea' }}>
                <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#495057', marginRight: '8px' }}>Motorista:</label>
                <select 
                  value={selectedMotorista}
                  onChange={handleMotoristaChange}
                  style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '0.85rem', fontWeight: 600, color: '#333', cursor: 'pointer' }}
                >
                  <option value="">Selecione...</option>
                  {motoristas.map((m: any) => (
                    <option key={m.Codigo} value={String(m.Codigo)}>
                      {m.Nome || `Motorista ${m.Codigo}`}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ display: 'flex', alignItems: 'center', background: '#f8f9fa', padding: '4px 8px', borderRadius: '8px', border: '1.5px solid #eaeaea' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#495057', marginRight: '8px' }}>Saída (opcional):</label>
              <input 
                type="time" 
                value={formHoraSaida}
                onChange={(e) => setFormHoraSaida(e.target.value)}
                onBlur={handleHoraSaidaBlur}
                style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '0.85rem', fontWeight: 600, color: '#333' }}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', background: '#f8f9fa', padding: '4px 8px', borderRadius: '8px', border: '1.5px solid #eaeaea' }}>
              <label style={{ fontSize: '0.75rem', fontWeight: 600, color: '#495057', marginRight: '8px' }}>Tempo/Parada (min):</label>
              <input 
                type="number"
                placeholder="Padrão"
                value={formTempoAtendimento}
                onChange={(e) => setFormTempoAtendimento(e.target.value)}
                onBlur={handleTempoAtendimentoBlur}
                style={{ border: 'none', background: 'transparent', outline: 'none', fontSize: '0.85rem', fontWeight: 600, color: '#333', width: '60px' }}
              />
            </div>
            <button 
              onClick={handleRoteirizar}
              disabled={roteirizando}
              style={{ background: '#ffffff', border: '1.5px solid #eaeaea', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', color: '#8c2cf5', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}
            >
              {roteirizando ? <Loader2 size={16} className="spinner" /> : <RefreshCw size={16} />} 
              {roteirizando ? 'Roteirizando...' : 'Roteirizar Lote'}
            </button>
            {isRouteForced && (
              <span style={{ background: '#fff3cd', color: '#856404', border: '1px solid #ffeeba', padding: '6px 12px', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 600 }}>
                ⚠️ Rota Manual (Forçada)
              </span>
            )}
            <button 
              onClick={() => {
                setImportFile(null);
                setImportData([]);
                setImportErrors([]);
                setShowImportModal(true);
              }}
              style={{ background: '#ffffff', border: '1.5px solid #eaeaea', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', color: '#495057', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem' }}
            >
              <Upload size={16} /> Importar Planilha
            </button>
            <button 
              onClick={handleOpenAdd}
              style={{ background: '#8c2cf5', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '0.85rem', boxShadow: '0 2px 8px rgba(140, 44, 245, 0.2)' }}
            >
              <Plus size={16} /> Adicionar Entrega
            </button>

            {liberadoInicio === 1 ? (
              <button
                onClick={() => handleAlterarLiberacaoInicio(0)}
                disabled={liberacaoLoading}
                style={{ background: '#e8590c', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', cursor: liberacaoLoading ? 'wait' : 'pointer', opacity: liberacaoLoading ? 0.7 : 1, fontWeight: 600, fontSize: '0.85rem', boxShadow: '0 2px 8px rgba(232, 89, 12, 0.22)' }}
                title="Ocultar esta rota da tela inicial do motorista"
              >
                <EyeOff size={16} /> {liberacaoLoading ? 'Desabilitando...' : 'Desabilitar rota do Inicio'}
              </button>
            ) : (
              <button
                onClick={() => handleAlterarLiberacaoInicio(1)}
                disabled={liberacaoLoading}
                style={{ background: '#0284c7', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', cursor: liberacaoLoading ? 'wait' : 'pointer', opacity: liberacaoLoading ? 0.7 : 1, fontWeight: 600, fontSize: '0.85rem', boxShadow: '0 2px 8px rgba(2, 132, 199, 0.22)' }}
                title="Liberar esta rota para aparecer ao motorista"
              >
                <Send size={16} /> {liberacaoLoading ? 'Liberando...' : 'Liberar Rota p/ Iniciar'}
              </button>
            )}

            {isLoteConcluido(loteSituacao) ? (
              <button 
                onClick={handleReabrirLote}
                disabled={acaoLoteLoading}
                style={{ background: '#ffc107', color: '#212529', border: 'none', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', cursor: acaoLoteLoading ? 'wait' : 'pointer', opacity: acaoLoteLoading ? 0.7 : 1, fontWeight: 600, fontSize: '0.85rem' }}
              >
                <RotateCcw size={16} /> {acaoLoteLoading ? 'Reabrindo...' : 'Reabrir Lote'}
              </button>
            ) : (
              <button 
                onClick={handleFinalizarLote}
                disabled={acaoLoteLoading}
                style={{ background: '#28a745', color: '#ffffff', border: 'none', borderRadius: '8px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px', cursor: acaoLoteLoading ? 'wait' : 'pointer', opacity: acaoLoteLoading ? 0.7 : 1, fontWeight: 600, fontSize: '0.85rem', boxShadow: '0 2px 8px rgba(40, 167, 69, 0.2)' }}
              >
                <CheckCircle2 size={16} /> {acaoLoteLoading ? 'Finalizando...' : 'Dar Baixa no Lote'}
              </button>
            )}
          </div>
        </div>

        {/* Barra Clean (1 linha): Regras de Jornada da Carga (Admin) */}
        <div style={{
          background: '#ffffff',
          border: '1px solid #eaeaea',
          borderRadius: '10px',
          padding: '8px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.78rem', color: '#64748b' }}>
            <Clock size={14} color="#8c2cf5" />
            <span style={{ fontWeight: 700, color: '#334155' }}>Jornada</span>
            {jornadaMotorista?.hoje && (
              <span>
                {jornadaMotorista.hoje.ativo ? `${jornadaMotorista.hoje.inicio}–${jornadaMotorista.hoje.fim}` : 'Folga hoje'}
                {jornadaMotorista.hoje.almocoInicio && jornadaMotorista.hoje.almocoFim
                  ? ` · Almoço ${jornadaMotorista.hoje.almocoInicio}–${jornadaMotorista.hoje.almocoFim}`
                  : ''}
                {jornadaMotorista.personalizada ? ' (Personalizada)' : ''}
              </span>
            )}
            {salvandoJornadaLote && (
              <span style={{ color: '#8c2cf5', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                <Loader2 size={12} className="spinner" /> Salvando
              </span>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap' }}>
            {[
              {
                key: 'PermiteIniciarAntes' as const,
                label: 'Iniciar antes',
                value: permiteIniciarAntes,
                desc: 'Libera início de entregas antes do horário de expediente do motorista',
              },
              {
                key: 'PermiteFinalizarAlmocoAntes' as const,
                label: 'Encerrar almoço antes',
                value: permiteFinalizarAlmocoAntes,
                desc: 'Permite retomar da pausa de almoço antes de completar o tempo configurado',
              },
              {
                key: 'PermiteEntregarPosExpediente' as const,
                label: 'Pós-expediente',
                value: permiteEntregarPosExpediente,
                desc: 'Permite iniciar entregas após o fim do expediente no mesmo dia',
              },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                title={item.desc}
                disabled={salvandoJornadaLote}
                onClick={() => handleToggleJornadaFlag(item.key, !item.value)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '7px',
                  background: 'transparent',
                  border: 'none',
                  padding: '2px 0',
                  cursor: salvandoJornadaLote ? 'wait' : 'pointer',
                  fontSize: '0.78rem',
                  fontWeight: 600,
                  color: item.value ? '#6d28d9' : '#475569',
                }}
              >
                <span>{item.label}</span>
                <span style={{
                  width: '30px',
                  height: '17px',
                  borderRadius: '999px',
                  background: item.value ? '#8c2cf5' : '#cbd5e1',
                  position: 'relative',
                  display: 'inline-block',
                  transition: 'background 0.15s ease',
                  flexShrink: 0,
                }}>
                  <span style={{
                    width: '13px',
                    height: '13px',
                    borderRadius: '50%',
                    background: '#ffffff',
                    position: 'absolute',
                    top: '2px',
                    left: item.value ? '15px' : '2px',
                    transition: 'left 0.15s ease',
                    boxShadow: '0 1px 2px rgba(0,0,0,0.18)',
                  }} />
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Banner amarelo no topo quando motorista está em pausa agora */}
        {pausaAtiva && !isLoteConcluido(loteSituacao) && (
          <div style={{
            background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
            border: '1.5px solid #f59e0b',
            borderRadius: '12px',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
            color: '#78350f',
            boxShadow: '0 4px 12px rgba(245, 158, 11, 0.14)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#f59e0b', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Pause size={18} />
              </div>
              <div>
                <div style={{ fontWeight: 800, fontSize: '0.92rem' }}>
                  Motorista em pausa agora — {pausaAtiva.Motivo}
                  {pausaAtiva.NomeMotorista ? ` (${pausaAtiva.NomeMotorista})` : ''}
                </div>
                <div style={{ fontSize: '0.8rem', opacity: 0.9, marginTop: '2px' }}>
                  Iniciada às {pausaAtiva.HoraInicioFuso || formatarHoraISO(pausaAtiva.DataHoraInicioISO, pausaAtiva.DataHoraInicio)}
                  {pausaAtiva.Descricao ? ` • ${pausaAtiva.Descricao}` : ''}
                </div>
              </div>
            </div>
            <div style={{
              background: '#ffffff',
              border: '1px solid #f59e0b',
              borderRadius: '999px',
              padding: '6px 14px',
              fontSize: '0.85rem',
              fontWeight: 800,
              color: '#92400e',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}>
              <Clock size={14} />
              há {formatarCronometro(pausaElapsedSec)}
            </div>
          </div>
        )}

        {/* Abas */}
        <div style={{ display: 'flex', gap: '8px', borderBottom: '1px solid #eaeaea', marginBottom: '16px' }}>
          <button
            onClick={() => setActiveTab('entregas')}
            style={{
              padding: '12px 20px',
              background: activeTab === 'entregas' ? 'rgba(140, 44, 245, 0.08)' : 'transparent',
              borderTop: 'none',
              borderLeft: 'none',
              borderRight: 'none',
              borderBottom: activeTab === 'entregas' ? '3px solid #8c2cf5' : '3px solid transparent',
              borderRadius: '8px 8px 0 0',
              color: activeTab === 'entregas' ? '#8c2cf5' : '#868e96',
              fontWeight: 600,
              fontSize: '0.9rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.2s'
            }}
          >
            <List size={16} /> Entregas da Rota
          </button>
          <button
            onClick={() => setActiveTab('logs')}
            style={{
              padding: '12px 20px',
              background: activeTab === 'logs' ? 'rgba(140, 44, 245, 0.08)' : 'transparent',
              borderTop: 'none',
              borderLeft: 'none',
              borderRight: 'none',
              borderBottom: activeTab === 'logs' ? '3px solid #8c2cf5' : '3px solid transparent',
              borderRadius: '8px 8px 0 0',
              color: activeTab === 'logs' ? '#8c2cf5' : '#868e96',
              fontWeight: 600,
              fontSize: '0.9rem',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              transition: 'all 0.2s'
            }}
          >
            <History size={16} /> Histórico de Logs
          </button>
        </div>

        {activeTab === 'logs' ? (
          <div style={{ background: '#ffffff', borderRadius: '12px', padding: '24px', border: '1.5px solid #eaeaea' }}>
            <h3 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#333', marginBottom: '16px' }}>Histórico de Atividades do Lote #{idLote}</h3>
            {loadingLogs ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '200px', gap: '12px' }}>
                <Loader2 size={36} className="spinner" style={{ color: '#8c2cf5' }} />
                <p style={{ color: '#868e96', fontSize: '0.9rem' }}>Carregando histórico...</p>
              </div>
            ) : loteLogs.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 0', color: '#868e96', gap: '12px' }}>
                <History size={48} style={{ opacity: 0.25 }} />
                <p style={{ margin: 0, fontSize: '0.9rem', fontWeight: 600 }}>Nenhum log registrado para este lote.</p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', position: 'relative' }}>
                {/* Linha vertical do Timeline */}
                <div style={{
                  position: 'absolute',
                  left: '17px',
                  top: '12px',
                  bottom: '12px',
                  width: '2px',
                  background: '#eaeaea',
                  zIndex: 1
                }} />

                {loteLogs.map((log, index) => {
                  let badgeBg = '#f1f3f5';
                  let badgeColor = '#495057';
                  let badgeLabel = log.TipoAcao || 'EVENTO';
                  if (log.TipoAcao === 'ENTREGUE') { badgeBg = '#e6fcf5'; badgeColor = '#0ca678'; badgeLabel = 'Entregue'; }
                  else if (log.TipoAcao === 'INICIO_ENTREGA') { badgeBg = '#e3fafc'; badgeColor = '#0b7285'; badgeLabel = 'Início Entrega'; }
                  else if (log.TipoAcao === 'REORDENACAO_ROTA') { badgeBg = '#f3f0ff'; badgeColor = '#7048e8'; badgeLabel = 'Reordenação'; }
                  else if (log.TipoAcao === 'ALTERACAO_ADM') { badgeBg = '#fff9db'; badgeColor = '#f08c00'; badgeLabel = 'Alteração Adm'; }
                  else if (log.TipoAcao === 'PAUSA_INICIO') { badgeBg = '#fef3c7'; badgeColor = '#b45309'; badgeLabel = 'Início de Pausa'; }
                  else if (log.TipoAcao === 'PAUSA_FIM') { badgeBg = '#d1fae5'; badgeColor = '#047857'; badgeLabel = 'Fim de Pausa'; }
                  else if (log.TipoAcao === 'RETORNO_BASE') { badgeBg = '#dbeafe'; badgeColor = '#1d4ed8'; badgeLabel = 'Retorno à Base'; }
                  else if (log.TipoAcao === 'ROTA_FINALIZADA') { badgeBg = '#dcfce7'; badgeColor = '#15803d'; badgeLabel = 'Rota Finalizada'; }

                  return (
                    <div key={log.IDLog || index} style={{ display: 'flex', gap: '16px', alignItems: 'flex-start', position: 'relative', zIndex: 2 }}>
                      {/* Círculo do Timeline */}
                      <div style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '50%',
                        background: badgeBg,
                        border: `2px solid ${badgeColor}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: badgeColor,
                        fontWeight: 'bold',
                        fontSize: '0.75rem',
                        boxShadow: '0 2px 4px rgba(0,0,0,0.05)',
                        flexShrink: 0,
                      }}>
                        {loteLogs.length - index}
                      </div>

                      {/* Conteúdo do Log */}
                      <div style={{
                        flex: 1,
                        background: '#f8f9fe',
                        borderRadius: '10px',
                        padding: '16px',
                        boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
                        border: '1px solid #f1f3f5'
                      }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px', marginBottom: '6px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <span style={{ background: badgeBg, color: badgeColor, fontSize: '0.72rem', fontWeight: 700, padding: '2px 8px', borderRadius: '999px' }}>
                              {badgeLabel}
                            </span>
                            {log.Usuario && (
                              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>
                                {log.Usuario}
                              </span>
                            )}
                          </div>
                          <span style={{ fontSize: '0.78rem', color: '#868e96' }}>
                            {new Date(log.DataCriacao).toLocaleString('pt-BR')}
                          </span>
                        </div>
                        <p style={{ margin: 0, fontSize: '0.85rem', color: '#495057', lineHeight: '1.4' }}>
                          {log.Descricao}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          /* Tabela de Entregas */
          <div style={{ background: '#ffffff', borderRadius: '12px', padding: '24px', border: '1.5px solid #eaeaea' }}>
            {loading ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '200px', gap: '12px' }}>
                <Loader2 size={36} className="spinner" style={{ color: '#8c2cf5' }} />
                <p style={{ color: '#868e96', fontSize: '0.9rem' }}>Carregando entregas...</p>
              </div>
            ) : entregas.length === 0 ? (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 0', textAlign: 'center' }}>
                <Package size={48} style={{ color: '#8c2cf5', opacity: 0.3, marginBottom: '12px' }} />
                <h3 style={{ fontSize: '1.1rem', color: '#495057', margin: 0 }}>Nenhuma entrega cadastrada</h3>
                <p style={{ fontSize: '0.85rem', color: '#868e96', margin: '4px 0 0 0' }}>Clique em "Adicionar Entrega" para registrar a primeira parada do lote.</p>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
                  <thead>
                    <tr style={{ borderBottom: '1.5px solid #f1f3f5' }}>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Seq</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Pedido</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>NF</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Cliente</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Endereço</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Bairro</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Cidade</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Data</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Exigida</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Viagem</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Chegada</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase' }}>Status</th>
                      <th style={{ padding: '12px 8px', fontSize: '0.75rem', fontWeight: 700, color: '#adb5bd', textTransform: 'uppercase', textAlign: 'center' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const eventosTimeline = cronogramaJornada?.eventosLinhaDoTempo || [];
                      const usarTimeline =
                        eventosTimeline.length > 0 &&
                        cronogramaJornada &&
                        cronogramaJornada.itens.length === entregas.length;

                      const renderLinhaEntregaAdmin = (ent: any, idx: number, cronItem?: any) => {
                        const status = (ent.StatusEntrega || 'Pendente').toLowerCase();
                        let badgeBg = '#f1f3f5';
                        let badgeColor = '#495057';
                        let statusText = 'Pendente';

                        if (isStatusNaoEntregue(status)) {
                          badgeBg = '#fee2e2';
                          badgeColor = '#b91c1c';
                          statusText = 'Não Entregue';
                        } else if (isStatusEmTransporte(status)) {
                          badgeBg = '#e3fafc';
                          badgeColor = '#0c8599';
                          statusText = 'Em Transporte';
                        } else if (isStatusEntregue(status)) {
                          badgeBg = 'rgba(42, 157, 143, 0.1)';
                          badgeColor = '#2a9d8f';
                          statusText = 'Entregue';
                        }
                        const isEntregue = statusText === 'Entregue';
                        const almocoEmbutido = cronItem?.pausaAlmocoEmbutida || null;
                        const dataExibida = cronItem?.dataPrevistaBR || ent.DataEntrega || 'N/A';
                        const horaChegadaExibida = cronItem?.horaChegada || ent.HoraEntregaPrevista || 'N/A';
                        const tempoViagemExibido =
                          cronItem && cronItem.tempoViagemMin !== undefined
                            ? (cronItem.tempoViagemMin >= 60
                                ? `${Math.floor(cronItem.tempoViagemMin / 60)}h ${cronItem.tempoViagemMin % 60}m`
                                : `${cronItem.tempoViagemMin} min`)
                            : (ent.TempoPrevistoEntrega || 'N/A');

                        const rows: any[] = [];

                        rows.push(
                          <tr
                            key={getEntregaKey(ent, idx)}
                            draggable={!isEntregue}
                            onDragStart={(e) => handleDragStart(e, idx)}
                            onDragOver={(e) => {
                              if (draggedAlmocoDia !== null) {
                                e.preventDefault();
                                return;
                              }
                              handleDragOver(e, idx);
                            }}
                            onDrop={(e) => {
                              if (draggedAlmocoDia !== null) {
                                e.preventDefault();
                                const diaAlvo = cronItem ? cronItem.diaIndex : draggedAlmocoDia;
                                setDraggedAlmocoDia(null);
                                if (cronItem && cronItem.diaIndex !== draggedAlmocoDia) {
                                  return; // Mantém drag restrito ao mesmo dia do bloco de almoço
                                }
                                handleMoverAlmoco(diaAlvo, {
                                  modo: 'depois',
                                  numeroPedido: String(ent.NumeroPedido || ''),
                                  sequencia: idx + 1,
                                });
                              }
                            }}
                            onDragEnd={handleDragEnd}
                            style={{
                              borderBottom: almocoEmbutido ? 'none' : '1px solid #f1f3f5',
                              cursor: isEntregue ? 'default' : 'grab',
                              opacity: isEntregue ? 0.65 : 1,
                              background: draggedIndex === idx ? '#f8f9fe' : '#ffffff',
                            }}
                          >
                            <td style={{ padding: '10px 8px', fontSize: '0.85rem', fontWeight: 700, color: '#495057' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                                {isAdm && !isEntregue && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); handleMoveUp(idx); }}
                                      disabled={idx === 0}
                                      title="Mover para cima"
                                      style={{
                                        border: 'none',
                                        background: 'transparent',
                                        cursor: idx === 0 ? 'default' : 'pointer',
                                        opacity: idx === 0 ? 0.2 : 0.7,
                                        padding: 0,
                                        display: 'flex',
                                      }}
                                    >
                                      <ArrowUp size={12} color="#8c2cf5" />
                                    </button>
                                    <button
                                      onClick={(e) => { e.stopPropagation(); handleMoveDown(idx); }}
                                      disabled={idx === entregas.length - 1}
                                      title="Mover para baixo"
                                      style={{
                                        border: 'none',
                                        background: 'transparent',
                                        cursor: idx === entregas.length - 1 ? 'default' : 'pointer',
                                        opacity: idx === entregas.length - 1 ? 0.2 : 0.7,
                                        padding: 0,
                                        display: 'flex',
                                      }}
                                    >
                                      <ArrowDown size={12} color="#8c2cf5" />
                                    </button>
                                  </div>
                                )}
                                <span style={{
                                  background: '#8c2cf5',
                                  color: '#ffffff',
                                  borderRadius: '50%',
                                  width: '24px',
                                  height: '24px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '0.78rem',
                                  fontWeight: 700,
                                }}>
                                  {idx + 1}
                                </span>
                              </div>
                            </td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', fontWeight: 600 }}>{ent.NumeroPedido || 'N/A'}</td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', color: '#495057' }}>{ent.NrNotaFiscal || 'N/A'}</td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', fontWeight: 700, color: '#8c2cf5' }}>
                              {ent.NomeCliente || 'N/A'}
                            </td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', color: '#495057' }}>{ent.EnderecoEntrega || 'N/A'}</td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', color: '#495057' }}>{ent.Bairro || 'N/A'}</td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', color: '#495057' }}>{ent.Cidade || 'N/A'}</td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', color: cronItem?.diaIndex > 0 ? '#7e22ce' : '#495057', fontWeight: cronItem?.diaIndex > 0 ? 700 : 400 }}>
                              {dataExibida}
                            </td>
                            <td style={{ padding: '14px 8px', fontSize: '0.82rem', color: (ent.HoraRecebimentoInicio1 || ent.HoraRecebimentoInicio2 || ent.HoraEntregaExigida) ? '#e67700' : '#adb5bd', fontWeight: 600 }}>
                              {(() => {
                                const w1 = (ent.HoraRecebimentoInicio1 && ent.HoraRecebimentoFim1)
                                  ? `${ent.HoraRecebimentoInicio1}-${ent.HoraRecebimentoFim1}`
                                  : '';
                                const w2 = (ent.HoraRecebimentoInicio2 && ent.HoraRecebimentoFim2)
                                  ? `${ent.HoraRecebimentoInicio2}-${ent.HoraRecebimentoFim2}`
                                  : '';
                                if (w1 && w2) return `${w1} | ${w2}`;
                                if (w1) return w1;
                                if (w2) return w2;
                                return ent.HoraEntregaExigida || '—';
                              })()}
                            </td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', color: '#6c757d', fontWeight: 600 }}>{tempoViagemExibido}</td>
                            <td style={{ padding: '14px 8px', fontSize: '0.85rem', fontWeight: 600, color: checkIsLate(ent, cronItem?.horaChegada) ? '#e63946' : '#2a9d8f', whiteSpace: 'nowrap' }}>
                              <div>
                                {horaChegadaExibida}
                                {checkIsLate(ent, cronItem?.horaChegada) && (
                                  <span title="Atraso previsto" style={{ marginLeft: '4px', fontSize: '0.7rem' }}>⚠️</span>
                                )}
                              </div>
                              {cronItem?.horaFim && (
                                <div style={{ fontSize: '0.72rem', color: '#94a3b8', fontWeight: 500 }}>
                                  → {cronItem.horaFim}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: '14px 8px' }}>
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '3px' }}>
                                <span style={{ background: badgeBg, color: badgeColor, fontSize: '0.75rem', fontWeight: 600, padding: '4px 10px', borderRadius: '20px', whiteSpace: 'nowrap' }}>
                                  {statusText}
                                </span>
                                {(ent.HoraInicioEntrega || ent.HoraFinalEntrega) && (
                                  <span style={{ fontSize: '0.71rem', color: '#64748b', fontWeight: 500, whiteSpace: 'nowrap' }}>
                                    {ent.HoraInicioEntrega && ent.HoraFinalEntrega
                                      ? `${ent.HoraInicioEntrega} → ${ent.HoraFinalEntrega}`
                                      : (ent.HoraFinalEntrega || ent.HoraInicioEntrega)}
                                  </span>
                                )}
                                {statusText === 'Não Entregue' && ent.Observacoes && (
                                  <span
                                    title={ent.Observacoes}
                                    style={{
                                      fontSize: '0.71rem',
                                      color: '#991b1b',
                                      maxWidth: '190px',
                                      lineHeight: 1.3,
                                    }}
                                  >
                                    {ent.Observacoes}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td style={{ padding: '14px 8px', textAlign: 'center' }}>
                              <div style={{ display: 'flex', gap: '8px', justifyContent: 'center' }}>
                                <button
                                  onClick={() => handleOpenEdit(ent)}
                                  style={{ background: '#f1f3f5', border: 'none', color: '#495057', padding: '6px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                  <Edit size={12} /> Editar
                                </button>
                                <button
                                  onClick={() => handleDelete(ent)}
                                  style={{ background: '#fff5f5', border: 'none', color: '#e63946', padding: '6px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '4px' }}
                                >
                                  <Trash2 size={12} /> Excluir
                                </button>
                              </div>
                            </td>
                          </tr>
                        );

                        // Sub-bloco amarelo clean (1 linha) quando o almoço cai no percurso da entrega N ({N}.1 Pausa Almoço)
                        if (almocoEmbutido) {
                          rows.push(
                            <tr
                              key={`almoco-emb-${getEntregaKey(ent, idx)}`}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', String(almocoEmbutido.diaIndex));
                                e.dataTransfer.effectAllowed = 'move';
                                setDraggedAlmocoDia(almocoEmbutido.diaIndex);
                              }}
                              onDragEnd={() => setDraggedAlmocoDia(null)}
                              style={{ background: '#fffdf2', borderBottom: '1px solid #f3e8c0', cursor: 'grab' }}
                              title="Arraste ou use as setas para mover o almoço (altera apenas os horários, sem mudar trajeto/km)"
                            >
                              <td style={{ padding: '7px 8px', borderLeft: '3px solid #f59e0b' }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  marginLeft: isAdm ? '18px' : '0px',
                                  background: '#fef3c7',
                                  color: '#92400e',
                                  border: '1px solid #fcd34d',
                                  borderRadius: '999px',
                                  padding: '1px 7px',
                                  fontSize: '0.72rem',
                                  fontWeight: 700,
                                }}>
                                  {almocoEmbutido.subNumero}
                                </span>
                              </td>
                              <td colSpan={11} style={{ padding: '7px 8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.8rem', color: '#92400e' }}>
                                  <Utensils size={13} color="#d97706" />
                                  <strong style={{ fontWeight: 700 }}>Pausa Almoço</strong>
                                  <span style={{ fontWeight: 600 }}>{almocoEmbutido.inicio} – {almocoEmbutido.fim}</span>
                                  <span style={{ color: '#b45309', fontSize: '0.75rem' }}>({almocoEmbutido.duracaoMin} min)</span>
                                  <span style={{ color: '#a16207', fontSize: '0.75rem' }}>
                                    · durante entrega #{idx + 1} (retoma até {cronItem.horaChegada})
                                  </span>
                                </div>
                              </td>
                              <td style={{ padding: '7px 8px', textAlign: 'center' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <button
                                    type="button"
                                    disabled={salvandoJornadaLote}
                                    title={`Mover almoço para antes da entrega #${idx + 1}`}
                                    onClick={() =>
                                      handleMoverAlmoco(almocoEmbutido.diaIndex, {
                                        modo: 'antes',
                                        numeroPedido: String(ent.NumeroPedido || ''),
                                        sequencia: idx + 1,
                                      })
                                    }
                                    style={{ background: '#ffffff', border: '1px solid #e5d599', color: '#92400e', width: '26px', height: '24px', borderRadius: '6px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={salvandoJornadaLote}
                                    title={`Mover almoço para depois da entrega #${idx + 1}`}
                                    onClick={() =>
                                      handleMoverAlmoco(almocoEmbutido.diaIndex, {
                                        modo: 'depois',
                                        numeroPedido: String(ent.NumeroPedido || ''),
                                        sequencia: idx + 1,
                                      })
                                    }
                                    style={{ background: '#ffffff', border: '1px solid #e5d599', color: '#92400e', width: '26px', height: '24px', borderRadius: '6px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        return rows;
                      };

                      if (!usarTimeline) {
                        return entregas.map((ent, idx) => renderLinhaEntregaAdmin(ent, idx));
                      }

                      return eventosTimeline.flatMap((ev, evIdx) => {
                        if (ev.tipo === 'ENTREGA') {
                          const idx = ev.ordem - 1;
                          const ent = entregas[idx];
                          if (!ent) return [];
                          return renderLinhaEntregaAdmin(ent, idx, ev.entrega);
                        }

                        if (ev.tipo === 'ALMOCO') {
                          const itensDoMesmoDia = (cronogramaJornada?.itens || []).filter(
                            (it) => it.diaIndex === ev.diaIndex
                          );
                          const refSeq = ev.referenciaSequencia || itensDoMesmoDia[0]?.ordem || 1;
                          const posNoDia = itensDoMesmoDia.findIndex((it) => it.ordem === refSeq);
                          const idxNoDia = posNoDia >= 0 ? posNoDia : 0;
                          const itemAtualDia = itensDoMesmoDia[idxNoDia];
                          const itemAnteriorDia = idxNoDia > 0 ? itensDoMesmoDia[idxNoDia - 1] : null;
                          const itemProximoDia =
                            idxNoDia >= 0 && idxNoDia < itensDoMesmoDia.length - 1
                              ? itensDoMesmoDia[idxNoDia + 1]
                              : null;

                          const moverParaCima = () => {
                            if (ev.modo === 'depois' && itemAtualDia) {
                              handleMoverAlmoco(ev.diaIndex, {
                                modo: 'antes',
                                numeroPedido: String(itemAtualDia.numeroPedido || ''),
                                sequencia: itemAtualDia.ordem,
                              });
                            } else if (itemAnteriorDia) {
                              handleMoverAlmoco(ev.diaIndex, {
                                modo: 'antes',
                                numeroPedido: String(itemAnteriorDia.numeroPedido || ''),
                                sequencia: itemAnteriorDia.ordem,
                              });
                            }
                          };
                          const moverParaBaixo = () => {
                            if ((ev.modo === 'antes' || ev.modo === 'auto') && itemAtualDia) {
                              handleMoverAlmoco(ev.diaIndex, {
                                modo: 'depois',
                                numeroPedido: String(itemAtualDia.numeroPedido || ''),
                                sequencia: itemAtualDia.ordem,
                              });
                            } else if (itemProximoDia) {
                              handleMoverAlmoco(ev.diaIndex, {
                                modo: 'depois',
                                numeroPedido: String(itemProximoDia.numeroPedido || ''),
                                sequencia: itemProximoDia.ordem,
                              });
                            }
                          };
                          const podeSubir = (ev.modo === 'depois' && Boolean(itemAtualDia)) || Boolean(itemAnteriorDia);
                          const podeDescer = (ev.modo !== 'depois' && Boolean(itemAtualDia)) || Boolean(itemProximoDia);

                          return [
                            <tr
                              key={`almoco-bloco-${ev.diaIndex}-${evIdx}`}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', String(ev.diaIndex));
                                e.dataTransfer.effectAllowed = 'move';
                                setDraggedAlmocoDia(ev.diaIndex);
                              }}
                              onDragEnd={() => setDraggedAlmocoDia(null)}
                              style={{ background: '#fffdf2', borderTop: '1px solid #f3e8c0', borderBottom: '1px solid #f3e8c0', cursor: 'grab' }}
                              title="Arraste ou use as setas para ajustar o horário do almoço (não altera km/trajeto)"
                            >
                              <td style={{ padding: '7px 8px', borderLeft: '3px solid #f59e0b' }}>
                                <span style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  marginLeft: isAdm ? '18px' : '0px',
                                  width: '24px',
                                  height: '24px',
                                  background: '#fef3c7',
                                  color: '#b45309',
                                  border: '1px solid #fcd34d',
                                  borderRadius: '50%',
                                }}>
                                  <Utensils size={12} />
                                </span>
                              </td>
                              <td colSpan={11} style={{ padding: '7px 8px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '0.8rem', color: '#92400e' }}>
                                  <strong style={{ fontWeight: 700 }}>Pausa Almoço</strong>
                                  <span style={{ fontWeight: 600 }}>{ev.inicio} – {ev.fim}</span>
                                  <span style={{ color: '#b45309', fontSize: '0.75rem' }}>({ev.duracaoMin} min)</span>
                                  {ev.modo !== 'auto' && (
                                    <span style={{ color: '#a16207', fontSize: '0.74rem' }}>· ajustado</span>
                                  )}
                                </div>
                              </td>
                              <td style={{ padding: '7px 8px', textAlign: 'center' }}>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                                  <button
                                    type="button"
                                    disabled={!podeSubir || salvandoJornadaLote}
                                    onClick={moverParaCima}
                                    title="Mover almoço para cima"
                                    style={{ background: '#ffffff', border: '1px solid #e5d599', color: '#92400e', width: '26px', height: '24px', borderRadius: '6px', cursor: podeSubir ? 'pointer' : 'not-allowed', opacity: podeSubir ? 1 : 0.35, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                                  >
                                    <ArrowUp size={12} />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!podeDescer || salvandoJornadaLote}
                                    onClick={moverParaBaixo}
                                    title="Mover almoço para baixo"
                                    style={{ background: '#ffffff', border: '1px solid #e5d599', color: '#92400e', width: '26px', height: '24px', borderRadius: '6px', cursor: podeDescer ? 'pointer' : 'not-allowed', opacity: podeDescer ? 1 : 0.35, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                                  >
                                    <ArrowDown size={12} />
                                  </button>
                                  {ev.modo !== 'auto' && (
                                    <button
                                      type="button"
                                      disabled={salvandoJornadaLote}
                                      onClick={() => handleMoverAlmoco(ev.diaIndex, null)}
                                      title="Restaurar posição automática do almoço"
                                      style={{ background: '#ffffff', border: '1px solid #e5d599', color: '#92400e', padding: '0 6px', height: '24px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700, cursor: 'pointer' }}
                                    >
                                      Auto
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>,
                          ];
                        }

                        if (ev.tipo === 'FIM_EXPEDIENTE') {
                          return [
                            <tr key={`fim-exp-${ev.diaIndex}-${evIdx}`} style={{ background: '#f8fafc', borderTop: '1px solid #e2e8f0', borderBottom: '1px solid #e2e8f0' }}>
                              <td colSpan={13} style={{ padding: '7px 14px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', fontSize: '0.78rem', color: '#475569' }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', fontWeight: 600 }}>
                                    <Moon size={13} color="#64748b" />
                                    <span>Fim de expediente ({ev.horaFimExpediente}) · {ev.dataFimBR}</span>
                                  </div>
                                  <span
                                    title={`Início do expediente ${ev.proximoInicioExpediente} + ${ev.deslocamentoInicialMin} min de deslocamento`}
                                    style={{ color: '#64748b', fontSize: '0.76rem', fontWeight: 600 }}
                                  >
                                    Retoma em {ev.proximaDataBR} às {ev.horaRetomadaComDeslocamento}
                                  </span>
                                </div>
                              </td>
                            </tr>,
                          ];
                        }

                        return [];
                      });
                    })()}
                    {pausas.map((p: any) => {
                      const emAndamento = !p.DataHoraFim;
                      const horaIni = p.HoraInicioFuso || formatarHoraISO(p.DataHoraInicioISO, p.DataHoraInicio);
                      const horaFim = emAndamento ? 'Em andamento' : (p.HoraFimFuso || formatarHoraISO(p.DataHoraFimISO, p.DataHoraFim));
                      const durTexto = emAndamento
                        ? formatarCronometro(pausaElapsedSec)
                        : formatarDuracaoMin(p.DuracaoMinutos);
                      const temCoords =
                        p.Latitude !== null &&
                        p.Latitude !== undefined &&
                        p.Longitude !== null &&
                        p.Longitude !== undefined &&
                        Number(p.Latitude) !== 0 &&
                        Number(p.Longitude) !== 0;

                      return (
                        <tr
                          key={`pausa-row-${p.ID}`}
                          style={{
                            background: emAndamento ? '#fef3c7' : '#fffbeb',
                            borderBottom: '1px solid #fde68a',
                          }}
                        >
                          <td style={{ padding: '12px 8px', fontSize: '0.85rem', fontWeight: 700, color: '#92400e' }}>
                            <span style={{
                              background: '#f59e0b',
                              color: '#ffffff',
                              borderRadius: '50%',
                              width: '24px',
                              height: '24px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                            }}>
                              <Pause size={12} />
                            </span>
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '0.8rem', fontWeight: 800, color: '#92400e' }}>PAUSA</td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: '#b45309' }}>—</td>
                          <td style={{ padding: '12px 8px', fontSize: '0.85rem', fontWeight: 700, color: '#78350f' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              <span>{p.Motivo}</span>
                              {formatarDestinoDescanso(p.DestinoDescanso) && (
                                <span style={{ fontSize: '0.68rem', fontWeight: 800, background: '#ede9fe', color: '#5b21b6', border: '1px solid #c4b5fd', padding: '1px 7px', borderRadius: '999px' }}>
                                  {formatarDestinoDescanso(p.DestinoDescanso)}
                                </span>
                              )}
                            </div>
                            {p.NomeMotorista ? (
                              <div style={{ fontSize: '0.72rem', fontWeight: 500, color: '#92400e' }}>{p.NomeMotorista}</div>
                            ) : null}
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: '#78350f' }}>
                            {p.Descricao || 'Pausa registrada durante a rota'}
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: '#b45309' }}>—</td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: '#b45309' }}>—</td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: '#78350f' }}>
                            {formatarDataISO(p.DataHoraInicioISO, p.DataHoraInicio)}
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: '#92400e', fontWeight: 600 }}>
                            Início: {horaIni}
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: '#92400e', fontWeight: 700 }}>
                            {durTexto}
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '0.82rem', color: emAndamento ? '#b45309' : '#78350f', fontWeight: 600 }}>
                            {emAndamento ? 'Em andamento' : `Fim: ${horaFim}`}
                          </td>
                          <td style={{ padding: '12px 8px' }}>
                            <span style={{
                              background: emAndamento ? '#f59e0b' : '#fde68a',
                              color: emAndamento ? '#ffffff' : '#92400e',
                              fontSize: '0.73rem',
                              fontWeight: 700,
                              padding: '4px 10px',
                              borderRadius: '20px',
                              whiteSpace: 'nowrap',
                            }}>
                              {emAndamento ? 'Em Pausa' : 'Pausa Concluída'}
                            </span>
                          </td>
                          <td style={{ padding: '12px 8px', textAlign: 'center' }}>
                            {temCoords ? (
                              <a
                                href={`https://www.google.com/maps?q=${p.Latitude},${p.Longitude}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={{
                                  background: '#ffffff',
                                  border: '1px solid #f59e0b',
                                  color: '#92400e',
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  fontSize: '0.73rem',
                                  fontWeight: 700,
                                  textDecoration: 'none',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                }}
                              >
                                <MapPin size={12} /> Mapa
                              </a>
                            ) : (
                              <span style={{ color: '#b45309', fontSize: '0.8rem' }}>—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                    {entregas.length > 0 && (cronogramaJornada?.horaRetornoBasePrevista || entregas[0].HoraRetornoPrevista) && (() => {
                      const tempoRetMin = cronogramaJornada?.tempoRetornoBaseMin;
                      const tempoRetTxt =
                        tempoRetMin && tempoRetMin > 0
                          ? (tempoRetMin >= 60 ? `${Math.floor(tempoRetMin / 60)}h ${tempoRetMin % 60}m` : `${tempoRetMin} min`)
                          : '—';
                      return (
                        <tr style={{ background: '#f8f9fa', borderBottom: '1px solid #eaeaea' }}>
                          <td colSpan={9} style={{ padding: '12px 8px', fontSize: '0.84rem', fontWeight: 700, color: '#495057', textAlign: 'right' }}>
                            Retorno ao Depósito (Fim da Rota)
                          </td>
                          <td style={{ padding: '12px 8px', fontSize: '0.84rem', color: '#6c757d', fontWeight: 600, whiteSpace: 'nowrap' }}>{tempoRetTxt}</td>
                          <td colSpan={3} style={{ padding: '12px 8px', fontSize: '0.84rem', color: '#2a9d8f', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {formatarRetornoPrevisto(entregas[0].HoraRetornoPrevista)}
                          </td>
                        </tr>
                      );
                    })()}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* Modal de Adicionar Entrega */}
        {showAddModal && renderFormModal('Adicionar Nova Entrega', handleAddSubmit, true)}

        {/* Modal de Editar Entrega */}
        {showEditModal && renderFormModal('Editar Entrega', handleEditSubmit, false)}

        {/* Modal de Importar Planilha */}
        {showImportModal && renderImportModal()}

        {/* Romaneio de Impressão para o Motorista */}
        {renderRomaneio()}
      </div>
    );
  }

  if (!idLote) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <div style={{
          background: '#8c2cf5',
          padding: '24px 16px',
          color: '#ffffff',
          textAlign: 'center',
          position: 'relative',
        }}>
          <h1 style={{ fontSize: '1.4rem', fontWeight: 600, margin: 0 }}>Entregas</h1>
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '40px 24px', textAlign: 'center' }}>
          <Package size={64} style={{ color: '#8c2cf5', opacity: 0.3, marginBottom: '16px' }} />
          <h3 style={{ fontSize: '1.2rem', color: '#495057', marginBottom: '8px' }}>Nenhum Lote Selecionado</h3>
          <p style={{ color: '#6c757d', fontSize: '0.9rem', maxWidth: '300px' }}>
            Vá para a tela <strong>Início</strong> e clique na lista para abrir as entregas do lote.
          </p>
        </div>
      </div>
    );
  }

  const loteConcluido = isLoteConcluido(loteSituacao);
  const hasRoteirizar = isAdm || permiteRoteirizar;
  const hasWidget = Boolean((entregaEmTransporte || retornandoBase) && !widgetDismissed && !loteConcluido);
  const todasTratadas = entregas.length > 0 && entregas.every((e: any) => isStatusTratada(e.StatusEntrega || e.SITUACAOENTREGA));
  const destinoBase = getDestinoBase();
  const listPaddingBottom = hasRoteirizar && hasWidget
    ? 'calc(230px + env(safe-area-inset-bottom, 0px))'
    : (hasRoteirizar || hasWidget)
      ? 'calc(168px + env(safe-area-inset-bottom, 0px))'
      : 'calc(104px + env(safe-area-inset-bottom, 0px))';
  const fabBottom = hasRoteirizar && hasWidget
    ? 'calc(164px + env(safe-area-inset-bottom, 0px))'
    : (hasRoteirizar || hasWidget)
      ? 'calc(92px + env(safe-area-inset-bottom, 0px))'
      : 'calc(20px + env(safe-area-inset-bottom, 0px))';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', position: 'relative' }}>
      {/* Header Roxo com botão voltar e badge do Lote */}
      <div style={{
        background: '#8c2cf5',
        padding: 'calc(24px + env(safe-area-inset-top, 0px)) 16px 24px 16px',
        color: '#ffffff',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        boxShadow: '0 4px 10px rgba(140, 44, 245, 0.15)',
        borderBottomLeftRadius: '24px',
        borderBottomRightRadius: '24px',
      }}>
        <button 
          onClick={() => navigate('/inicio')}
          style={{ background: 'none', border: 'none', color: '#ffffff', cursor: 'pointer', display: 'flex', alignItems: 'center' }}
        >
          <ArrowLeft size={24} />
        </button>

        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: 600, margin: 0 }}>
            Entregas Pendentes
          </h1>
          {entregas.length > 0 && (cronogramaJornada?.horaSaidaInicial || entregas[0].HoraSaidaPrevista) && (() => {
            const horaIniMob = cronogramaJornada?.horaSaidaInicial || entregas[0].HoraSaidaPrevista;
            const retornoMob = formatarRetornoPrevisto(entregas[0].HoraRetornoPrevista || entregas[entregas.length - 1].HoraEntregaPrevista);
            const multiDiaMob = Boolean(cronogramaJornada && cronogramaJornada.dataFimPrevista && cronogramaJornada.dataInicial && cronogramaJornada.dataFimPrevista !== cronogramaJornada.dataInicial);
            return (
              <p style={{ fontSize: '0.75rem', opacity: 0.9, margin: '2px 0 0 0', fontWeight: 600 }}>
                Início: {horaIniMob} • Fim: {retornoMob} {!multiDiaMob && getTempoTotalTrânsito() && `• Trânsito: ${getTempoTotalTrânsito()}`}
              </p>
            );
          })()}
        </div>

        {/* Badge do lote */}
        <div style={{
          background: 'rgba(255,255,255,0.2)',
          padding: '6px 12px',
          borderRadius: '8px',
          fontWeight: 700,
          fontSize: '0.9rem',
        }}>
          [{idLote}]
        </div>
      </div>

      {/* Banner de eventos aguardando sincronização offline */}
      {offlineEventsCount > 0 && (
        <div style={{
          background: '#fffbeb',
          borderBottom: '1px solid #fde68a',
          color: '#92400e',
          padding: '8px 16px',
          fontSize: '0.78rem',
          fontWeight: 600,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '8px',
        }}>
          <span>📡 {offlineEventsCount} evento(s) salvo(s) offline aguardando sinal.</span>
          <button
            type="button"
            onClick={() => sincronizarEventosOffline()}
            style={{ background: '#f59e0b', color: '#fff', border: 'none', borderRadius: '6px', padding: '4px 10px', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
          >
            Sincronizar
          </button>
        </div>
      )}

      {/* Banner Amarelo Sticky: Em Pausa (com trava de almoço / descanso pós-expediente + atalho Waze/Maps se Base/Casa) */}
      {pausaAtiva && !loteConcluido && (
        <div style={{
          position: 'sticky',
          top: 0,
          zIndex: 20,
          background: 'linear-gradient(135deg, #fef3c7 0%, #fde68a 100%)',
          borderBottom: '1.5px solid #f59e0b',
          color: '#78350f',
          padding: '10px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
          boxShadow: '0 4px 12px rgba(245, 158, 11, 0.18)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
              <div style={{
                width: '32px',
                height: '32px',
                borderRadius: '10px',
                background: '#f59e0b',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                {pausaEhAlmoco ? <Utensils size={16} /> : pausaEhDescansoPosExp ? <Moon size={16} /> : <Pause size={16} />}
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: '0.8rem', fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span>EM PAUSA • {pausaAtiva.Motivo}</span>
                  {formatarDestinoDescanso(pausaAtiva.DestinoDescanso) && (
                    <span style={{
                      background: '#ede9fe',
                      color: '#5b21b6',
                      border: '1px solid #c4b5fd',
                      borderRadius: '999px',
                      padding: '1px 7px',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                    }}>
                      {formatarDestinoDescanso(pausaAtiva.DestinoDescanso)}
                    </span>
                  )}
                  <span style={{
                    background: '#ffffff',
                    color: '#92400e',
                    border: '1px solid #f59e0b',
                    borderRadius: '999px',
                    padding: '1px 8px',
                    fontSize: '0.72rem',
                    fontFamily: 'monospace',
                  }}>
                    {formatarCronometro(pausaElapsedSec)}
                  </span>
                </div>
                {pausaAtiva.Descricao && (
                  <div style={{ fontSize: '0.72rem', color: '#92400e', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: '2px' }}>
                    {pausaAtiva.Descricao}
                  </div>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled={pausaLoading || retomarBloqueado}
              onClick={handleRetomarPausa}
              style={{
                background: retomarBloqueado
                  ? '#cbd5e1'
                  : 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                color: retomarBloqueado ? '#475569' : '#ffffff',
                border: 'none',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '0.74rem',
                fontWeight: 800,
                cursor: (pausaLoading || retomarBloqueado) ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                flexShrink: 0,
                boxShadow: retomarBloqueado ? 'none' : '0 2px 8px rgba(16, 185, 129, 0.3)',
              }}
            >
              {retomarBloqueado ? <Lock size={13} /> : <Play size={14} />}
              {pausaLoading
                ? '...'
                : retomarBloqueadoAlmoco
                  ? `Almoço • ${formatarRegressivo(segundosRestantesAlmoco)}`
                  : retomarBloqueadoDescanso
                    ? (estadoExpediente.codigo === 'ANTES_DO_EXPEDIENTE'
                        ? `Libera em ${formatarRegressivo(estadoExpediente.segundosRestantes)}`
                        : `Libera ${jornadaMotorista?.proximoDiaUtil?.dataBR || ''} ${jornadaMotorista?.proximoDiaUtil?.inicio || ''}`)
                    : 'Retomar Rota'}
            </button>
          </div>

          {pausaEhDescansoPosExp && (pausaAtiva.DestinoDescanso === 'BASE' || pausaAtiva.DestinoDescanso === 'CASA') && (
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', paddingTop: '4px', borderTop: '1px dashed #f59e0b' }}>
              <button
                type="button"
                onClick={() => abrirNavegacaoDestinoDescanso(pausaAtiva.DestinoDescanso, 'waze')}
                style={{ flex: 1, background: '#ffffff', color: '#78350f', border: '1px solid #d97706', borderRadius: '8px', padding: '6px 10px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🗺️ Abrir no Waze ({pausaAtiva.DestinoDescanso === 'BASE' ? 'Base' : 'Casa'})
              </button>
              <button
                type="button"
                onClick={() => abrirNavegacaoDestinoDescanso(pausaAtiva.DestinoDescanso, 'maps')}
                style={{ flex: 1, background: '#ffffff', color: '#78350f', border: '1px solid #d97706', borderRadius: '8px', padding: '6px 10px', fontSize: '0.74rem', fontWeight: 700, cursor: 'pointer' }}
              >
                🌍 Google Maps ({pausaAtiva.DestinoDescanso === 'BASE' ? 'Base' : 'Casa'})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Banner de Controle de Expediente — Antes do Início ou Dia sem Expediente */}
      {!loteConcluido && !pausaAtiva && (estadoExpediente.codigo === 'ANTES_DO_EXPEDIENTE' || estadoExpediente.codigo === 'DIA_SEM_EXPEDIENTE') && (
        <div style={{
          background: 'linear-gradient(135deg, #f3e8ff 0%, #ede9fe 100%)',
          borderBottom: '1.5px solid #8c2cf5',
          color: '#4c1d95',
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
        }}>
          <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#8c2cf5', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <Lock size={17} />
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            {estadoExpediente.codigo === 'ANTES_DO_EXPEDIENTE' ? (
              <>
                <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>
                  Expediente inicia às {estadoExpediente.inicioHora} — liberação em {formatarRegressivo(estadoExpediente.segundosRestantes)}
                </div>
                <div style={{ fontSize: '0.72rem', color: '#6b21a8', marginTop: '2px' }}>
                  Novas entregas ficam liberadas 2 min antes do início do expediente (salvo liberação do gestor).
                </div>
              </>
            ) : (
              <>
                <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>
                  Hoje não há expediente cadastrado na sua jornada
                </div>
                <div style={{ fontSize: '0.72rem', color: '#6b21a8', marginTop: '2px' }}>
                  Próximo expediente: {jornadaMotorista?.proximoDiaUtil?.dataBR} às {jornadaMotorista?.proximoDiaUtil?.inicio}.
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Banner de Fim de Expediente — Pós-Expediente */}
      {!loteConcluido && !pausaAtiva && estadoExpediente.codigo === 'POS_EXPEDIENTE' && !todasTratadas && (
        <div style={{
          background: 'linear-gradient(135deg, #fff1f2 0%, #ffe4e6 100%)',
          borderBottom: '1.5px solid #f43f5e',
          color: '#881337',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{ width: '34px', height: '34px', borderRadius: '10px', background: '#e11d48', color: '#ffffff', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <Moon size={17} />
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: '0.84rem', fontWeight: 800 }}>
                Fim de Expediente ({estadoExpediente.fimHora})
              </div>
              <div style={{ fontSize: '0.73rem', color: '#9f1239', marginTop: '2px', lineHeight: 1.35 }}>
                {entregaEmTransporte
                  ? 'Seu expediente encerrou. Conclua a entrega em andamento normalmente — novas entregas estão bloqueadas.'
                  : 'Expediente encerrado com entregas pendentes. Pause para descanso escolhendo seu destino abaixo.'}
              </div>
            </div>
          </div>

          {!entregaEmTransporte && (
            <button
              type="button"
              onClick={() => {
                setDescansoNavDestino(null);
                setShowDescansoModal(true);
              }}
              style={{
                width: '100%',
                background: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                padding: '10px 14px',
                fontSize: '0.82rem',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                boxShadow: '0 3px 10px rgba(225, 29, 72, 0.25)',
              }}
            >
              <Moon size={15} />
              Pausar para Descanso (Dormir / Base / Casa)
            </button>
          )}
        </div>
      )}

      {/* Sugestão de Almoço (NÃO bloqueante, 1 clique — filtrada pela data atual no fuso da empresa) */}
      {(() => {
        const hojeFusoISO = obterHorarioNoFuso(serverNowMs, jornadaMotorista?.fusoHorario).dataISO;
        const jaFezAlmocoHoje = pausas.some((p: any) => {
          if (!isMotivoAlmoco(p.Motivo)) return false;
          const dataPausa =
            p.DataInicioFusoISO ||
            (p.SegundosDesdeInicio !== undefined && p.SegundosDesdeInicio !== null
              ? obterHorarioNoFuso(serverNowMs - Number(p.SegundosDesdeInicio) * 1000, jornadaMotorista?.fusoHorario).dataISO
              : String(p.DataHoraInicioISO || '').slice(0, 10));
          return dataPausa === hojeFusoISO;
        });
        return (
          !loteConcluido &&
          !pausaAtiva &&
          !todasTratadas &&
          !estadoExpediente.bloqueado &&
          estadoExpediente.diaAtivo &&
          estadoExpediente.almocoInicioMin !== null &&
          estadoExpediente.agoraMin >= estadoExpediente.almocoInicioMin &&
          !jaFezAlmocoHoje
        );
      })() && (
        <div style={{
          background: '#fffbeb',
          borderBottom: '1.5px solid #fcd34d',
          color: '#78350f',
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '10px',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
            <Utensils size={16} color="#d97706" style={{ flexShrink: 0 }} />
            <div style={{ fontSize: '0.76rem', fontWeight: 700, lineHeight: 1.3 }}>
              Horário de almoço ({estadoExpediente.almocoInicioStr} – {estadoExpediente.almocoFimStr}) — Deseja iniciar a pausa de Alimentação?
            </div>
          </div>
          <button
            type="button"
            disabled={pausaLoading}
            onClick={handleIniciarAlmocoRapido}
            style={{
              background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
              color: '#ffffff',
              border: 'none',
              borderRadius: '9px',
              padding: '7px 11px',
              fontSize: '0.74rem',
              fontWeight: 800,
              cursor: pausaLoading ? 'not-allowed' : 'pointer',
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            Iniciar Almoço
          </button>
        </div>
      )}

      {/* Banner Azul: Retornando à Base */}
      {retornandoBase && !loteConcluido && (
        <div style={{
          background: 'linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%)',
          borderBottom: '1.5px solid #3b82f6',
          padding: '12px 14px',
          display: 'flex',
          flexDirection: 'column',
          gap: '10px',
          boxShadow: '0 4px 12px rgba(59, 130, 246, 0.14)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '34px',
              height: '34px',
              borderRadius: '10px',
              background: '#2563eb',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}>
              <Home size={18} />
            </div>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: '0.74rem', fontWeight: 800, color: '#1d4ed8', textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                Retornando à Base
              </div>
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#1e3a8a', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {destinoBase.nome}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              disabled={finalizandoRota}
              onClick={handleFinalizarRotaNaBase}
              style={{
                flex: 1,
                minWidth: '175px',
                background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '0.78rem',
                fontWeight: 800,
                cursor: finalizandoRota ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                boxShadow: '0 3px 10px rgba(16, 185, 129, 0.3)',
              }}
            >
              {finalizandoRota ? <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> : <Flag size={15} />}
              {finalizandoRota ? 'Finalizando...' : 'Cheguei na Base — Finalizar Rota'}
            </button>
            <button
              type="button"
              onClick={() => abrirModalRetornoBase(true)}
              style={{
                background: '#ffffff',
                color: '#1d4ed8',
                border: '1.5px solid #93c5fd',
                borderRadius: '10px',
                padding: '10px 12px',
                fontSize: '0.76rem',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '5px',
              }}
            >
              <Navigation size={14} />
              Abrir Waze/Maps
            </button>
          </div>
        </div>
      )}

      {/* Lista de Entregas */}
      <div style={{ flex: 1, padding: '20px 16px', overflowY: 'auto', paddingBottom: listPaddingBottom }}>
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '200px', gap: '12px' }}>
            <div className="spinner" style={{ borderColor: '#eaeaea', borderTopColor: '#8c2cf5' }} />
            <p style={{ color: '#868e96', fontSize: '0.9rem' }}>Buscando entregas...</p>
          </div>
        ) : entregas.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#868e96' }}>
            <Package size={48} style={{ opacity: 0.3, marginBottom: '12px' }} />
            <h3>Nenhuma entrega pendente</h3>
            <p style={{ fontSize: '0.85rem' }}>Não há registros pendentes para este lote.</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {(() => {
              const eventosMob = cronogramaJornada?.eventosLinhaDoTempo || [];
              const usarCronoMob =
                eventosMob.length > 0 &&
                cronogramaJornada &&
                cronogramaJornada.itens.length === entregas.length;

              const renderCardEntregaMob = (entrega: any, index: number, cronItem?: any) => {
                const rawStatusMob = entrega.StatusEntrega || entrega.SITUACAOENTREGA || '';
                const isNaoEntregue = isStatusNaoEntregue(rawStatusMob);
                const isEntregue = isStatusEntregue(rawStatusMob);
                const isEmTransporte = isStatusEmTransporte(rawStatusMob);
                const cardKey = getEntregaKey(entrega, index);
                const isFinalizandoEste = finalizandoKey === cardKey;
                const bloqueadoIniciarEste = Boolean(!isAdm && (!jornadaCarregada || estadoExpediente.bloqueado || retomarBloqueadoAlmoco));
                const bloqueadoFinalizarEste = Boolean(!isEmTransporte && bloqueadoIniciarEste);
                const almocoEmb = cronItem?.pausaAlmocoEmbutida || null;

                return (
                  <div
                    key={cardKey}
                    draggable={!isEntregue && (isAdm || permiteRoteirizar)}
                    onDragStart={(e) => { if (isAdm || permiteRoteirizar) handleDragStart(e, index); }}
                    onDragOver={(e) => { if (isAdm || permiteRoteirizar) handleDragOver(e, index); }}
                    onDragEnd={(e) => { if (isAdm || permiteRoteirizar) handleDragEnd(e); }}
                    style={{
                      background: isEntregue ? '#f8f9fa' : '#ffffff',
                      opacity: isEntregue ? 0.65 : 1,
                      borderRadius: '16px',
                      padding: '12px',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
                      border: '1.5px solid #eaeaea',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                      cursor: !isEntregue && (isAdm || permiteRoteirizar) ? 'grab' : 'default',
                      userSelect: 'none',
                      transition: 'all 0.2s ease',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      {/* Detalhes da Entrega */}
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
                        {/* Linha 1: Pedido, NF e Badge de Sequência */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                          <h3 style={{ fontSize: '0.92rem', fontWeight: 700, color: '#1e293b', margin: 0, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                            Pedido: {entrega.NumeroPedido || 'N/A'} • NF: {entrega.NrNotaFiscal || entrega.NRDOCUMENTO || 'N/A'}
                          </h3>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {isNaoEntregue && (
                              <span style={{ fontSize: '0.7rem', background: '#fee2e2', color: '#b91c1c', fontWeight: 700, padding: '2px 8px', borderRadius: '12px' }}>
                                Não Entregue
                              </span>
                            )}
                            {isEmTransporte && (
                              <span style={{ fontSize: '0.7rem', background: '#e0f2fe', color: '#0369a1', fontWeight: 700, padding: '2px 8px', borderRadius: '12px' }}>
                                Em Transporte
                              </span>
                            )}
                            <span style={{ fontSize: '0.7rem', background: '#f3e8ff', color: '#8c2cf5', fontWeight: 700, padding: '2px 8px', borderRadius: '12px' }}>
                              Seq: {entrega.SequenciaRoteirizada || entrega.SEQUENCIA || index + 1}
                            </span>
                          </div>
                        </div>

                        {/* Linha 2: Cliente */}
                        <p style={{ fontSize: '0.86rem', color: '#8c2cf5', fontWeight: 800, margin: 0, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                          {entrega.NomeCliente || entrega.NOMECLIENTE || 'Cliente'}
                        </p>

                        {/* Linha 3: Endereço completo (até 2 linhas) */}
                        <p style={{
                          fontSize: '0.8rem',
                          color: '#334155',
                          fontWeight: 600,
                          margin: 0,
                          lineHeight: 1.35,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}>
                          {entrega.EnderecoEntrega || entrega.ENDERECO || 'Não informado'}, {entrega.Bairro || entrega.BAIRRO || ''} - {entrega.Cidade || entrega.CIDADE || ''}/{entrega.UFEntrega || entrega.UF || ''}
                        </p>

                        {/* Linha 4: Data e Chegada */}
                        <p style={{ fontSize: '0.76rem', color: '#64748b', margin: 0 }}>
                          {cronItem?.dataPrevistaBR
                            ? `${cronItem.dataPrevistaBR} • `
                            : (() => {
                                const raw = entrega.DataEntrega || entrega.DATAENTREGA || '';
                                if (!raw) return '';
                                try {
                                  const parts = raw.split('T')[0].split('-');
                                  if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]} • `;
                                } catch (e) {}
                                return raw ? `${raw} • ` : '';
                              })()}
                          Chegada: {cronItem?.horaChegada || entrega.HoraEntregaPrevista || '--:--'}{' '}
                          {entrega.TempoPrevistoEntrega ? (() => {
                            const t = String(entrega.TempoPrevistoEntrega).trim();
                            return `(Viagem: ${/(min|h)/i.test(t) ? t : `${t} min`})`;
                          })() : ''}
                        </p>

                        {/* Motivo discreto quando Não Entregue */}
                        {isNaoEntregue && entrega.Observacoes && (
                          <p style={{ fontSize: '0.76rem', color: '#991b1b', margin: '2px 0 0 0', lineHeight: 1.35 }}>
                            Motivo: {entrega.Observacoes}
                          </p>
                        )}
                      </div>

                      {/* Barra Inferior Clean de Ações (minHeight 44px com rótulos claros) */}
                      {!isEntregue && !isNaoEntregue ? (
                        <div style={{
                          display: 'grid',
                          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                          gap: '6px',
                          paddingTop: '8px',
                          borderTop: '1px solid #f1f3f5',
                        }}>
                          {isEmTransporte ? (
                            <button
                              onClick={() => handleCancelarInicio(entrega)}
                              disabled={isFinalizandoEste}
                              style={{
                                minHeight: '44px',
                                background: '#fee2e2',
                                color: '#b91c1c',
                                border: '1px solid #fecaca',
                                borderRadius: '10px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '4px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                cursor: isFinalizandoEste ? 'not-allowed' : 'pointer',
                                opacity: isFinalizandoEste ? 0.6 : 1,
                                padding: '0 6px',
                              }}
                              title="Cancelar início de entrega"
                            >
                              <XCircle size={15} />
                              <span>Cancelar</span>
                            </button>
                          ) : (
                            <button
                              onClick={() => handleIniciarEntrega(entrega)}
                              disabled={isFinalizandoEste || iniciandoKey === cardKey || bloqueadoIniciarEste}
                              style={{
                                minHeight: '44px',
                                background: bloqueadoIniciarEste ? '#e2e8f0' : '#8c2cf5',
                                color: bloqueadoIniciarEste ? '#475569' : '#ffffff',
                                border: 'none',
                                borderRadius: '10px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '4px',
                                fontSize: '0.74rem',
                                fontWeight: 700,
                                cursor: (isFinalizandoEste || iniciandoKey === cardKey || bloqueadoIniciarEste) ? 'not-allowed' : 'pointer',
                                opacity: isFinalizandoEste ? 0.6 : 1,
                                padding: '0 6px',
                              }}
                              title={
                                bloqueadoIniciarEste
                                  ? (estadoExpediente.codigo === 'ANTES_DO_EXPEDIENTE'
                                      ? `Expediente inicia às ${estadoExpediente.inicioHora}`
                                      : estadoExpediente.codigo === 'POS_EXPEDIENTE'
                                        ? 'Fim de expediente atingido'
                                        : 'Aguarde liberação da jornada')
                                  : 'Iniciar transporte para esta entrega'
                              }
                            >
                              {iniciandoKey === cardKey ? (
                                <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />
                              ) : bloqueadoIniciarEste ? (
                                <Lock size={15} />
                              ) : (
                                <Navigation size={15} />
                              )}
                              <span>Iniciar</span>
                            </button>
                          )}

                          <button
                            onClick={() => handleFinalizarEntrega(entrega)}
                            disabled={isFinalizandoEste || bloqueadoFinalizarEste}
                            style={{
                              minHeight: '44px',
                              background: (isFinalizandoEste || bloqueadoFinalizarEste) ? '#e2e8f0' : '#16a34a',
                              color: bloqueadoFinalizarEste ? '#475569' : '#ffffff',
                              border: 'none',
                              borderRadius: '10px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              cursor: isFinalizandoEste ? 'wait' : bloqueadoFinalizarEste ? 'not-allowed' : 'pointer',
                              padding: '0 6px',
                            }}
                            title={bloqueadoFinalizarEste ? 'Aguarde liberação da jornada para realizar esta entrega' : 'Entrega Realizada'}
                          >
                            {isFinalizandoEste ? (
                              <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />
                            ) : (
                              <Check size={15} />
                            )}
                            <span>Entreguei</span>
                          </button>

                          <button
                            onClick={() => handleAbrirModalOcorrencia(entrega)}
                            disabled={isFinalizandoEste}
                            style={{
                              minHeight: '44px',
                              background: '#fff5f5',
                              color: '#b91c1c',
                              border: '1px solid #fecaca',
                              borderRadius: '10px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '3px',
                              fontSize: '0.7rem',
                              fontWeight: 700,
                              cursor: isFinalizandoEste ? 'not-allowed' : 'pointer',
                              padding: '0 4px',
                              lineHeight: 1.15,
                              textAlign: 'center',
                            }}
                            title="Registrar ocorrência / Não entregue"
                          >
                            <span>Não entr.</span>
                          </button>

                          <button
                            onClick={() => handleAbrirMapa(entrega)}
                            style={{
                              minHeight: '44px',
                              background: '#f8fafc',
                              color: '#334155',
                              border: '1px solid #cbd5e1',
                              borderRadius: '10px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '4px',
                              fontSize: '0.74rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              padding: '0 6px',
                            }}
                            title="Visualizar no Mapa"
                          >
                            <MapPin size={15} />
                            <span>Mapa</span>
                          </button>
                        </div>
                      ) : (
                        <div style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '8px',
                          paddingTop: '8px',
                          borderTop: '1px dashed #e2e8f0',
                        }}>
                          {isEntregue ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#15803d', fontWeight: 700, fontSize: '0.82rem' }}>
                              <CheckCircle2 size={16} /> Entrega Realizada
                            </div>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#b91c1c', fontWeight: 700, fontSize: '0.82rem' }}>
                              <XCircle size={16} /> Não Entregue
                            </div>
                          )}

                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                            {isEntregue && !loteConcluido && (
                              <button
                                onClick={() => handleReabrirEntrega(entrega)}
                                style={{
                                  minHeight: '38px',
                                  background: 'none',
                                  border: '1px solid #fecaca',
                                  color: '#dc2626',
                                  fontSize: '0.76rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  cursor: 'pointer',
                                  padding: '0 10px',
                                  borderRadius: '8px',
                                }}
                                title="Reabrir Entrega"
                              >
                                <RotateCcw size={13} />
                                Reabrir
                              </button>
                            )}
                            {isNaoEntregue && !loteConcluido && (
                              <button
                                onClick={() => handleIniciarEntrega(entrega)}
                                disabled={bloqueadoIniciarEste}
                                style={{
                                  minHeight: '38px',
                                  background: bloqueadoIniciarEste ? '#e2e8f0' : '#f3e8ff',
                                  border: '1px solid #d8b4fe',
                                  color: bloqueadoIniciarEste ? '#64748b' : '#7e22ce',
                                  fontSize: '0.76rem',
                                  fontWeight: 700,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '4px',
                                  cursor: bloqueadoIniciarEste ? 'not-allowed' : 'pointer',
                                  padding: '0 10px',
                                  borderRadius: '8px',
                                }}
                                title="Retentar entrega"
                              >
                                <Navigation size={13} />
                                Retentar
                              </button>
                            )}
                            <button
                              onClick={() => handleAbrirMapa(entrega)}
                              style={{
                                minHeight: '38px',
                                background: '#f8fafc',
                                color: '#334155',
                                border: '1px solid #cbd5e1',
                                borderRadius: '8px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                gap: '4px',
                                fontSize: '0.76rem',
                                fontWeight: 700,
                                cursor: 'pointer',
                                padding: '0 10px',
                              }}
                              title="Visualizar no Mapa"
                            >
                              <MapPin size={15} />
                              Mapa
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Sub-card amarelo embutido dentro do card da entrega N ({N}.1 Pausa Almoço) */}
                    {almocoEmb && (
                      <div style={{
                        background: '#fef9c3',
                        border: '1px solid #facc15',
                        borderRadius: '10px',
                        padding: '8px 10px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '3px',
                        fontSize: '0.75rem',
                        color: '#854d0e',
                      }}>
                        <div style={{ fontWeight: 800, display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <Utensils size={12} color="#ca8a04" />
                          <span>{almocoEmb.subNumero} — Pausa Almoço ({almocoEmb.inicio} – {almocoEmb.fim})</span>
                        </div>
                        <div style={{ fontSize: '0.72rem', fontWeight: 600 }}>
                          Continuação da entrega #{index + 1}: chegada {cronItem.horaChegada} • término {cronItem.horaFim}
                        </div>
                      </div>
                    )}
                  </div>
                );
              };

              if (!usarCronoMob) {
                return entregas.map((entrega, index) => renderCardEntregaMob(entrega, index));
              }

              return eventosMob.map((ev, evIdx) => {
                if (ev.tipo === 'ENTREGA') {
                  const idx = ev.ordem - 1;
                  const ent = entregas[idx];
                  if (!ent) return null;
                  return renderCardEntregaMob(ent, idx, ev.entrega);
                }
                if (ev.tipo === 'ALMOCO') {
                  return (
                    <div
                      key={`mob-almoco-${ev.diaIndex}-${evIdx}`}
                      style={{
                        background: '#fef08a',
                        border: '1.5px solid #eab308',
                        borderRadius: '14px',
                        padding: '10px 14px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        color: '#713f12',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <Utensils size={16} color="#b45309" />
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: 800 }}>
                            Pausa Almoço Prevista ({ev.inicio} – {ev.fim})
                          </div>
                          <div style={{ fontSize: '0.72rem', fontWeight: 600, color: '#92400e' }}>
                            {ev.duracaoMin} min • {ev.dataPrevistaBR}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                }
                if (ev.tipo === 'FIM_EXPEDIENTE') {
                  return (
                    <div
                      key={`mob-fim-exp-${ev.diaIndex}-${evIdx}`}
                      style={{
                        background: 'linear-gradient(135deg, #ede9fe 0%, #dbeafe 100%)',
                        border: '1.5px solid #7c3aed',
                        borderRadius: '14px',
                        padding: '11px 14px',
                        color: '#3b0764',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '3px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.8rem', fontWeight: 800 }}>
                        <Moon size={15} color="#6d28d9" />
                        Fim de Expediente ({ev.dataFimBR} às {ev.horaFimExpediente})
                      </div>
                      <div style={{ fontSize: '0.73rem', fontWeight: 600, color: '#4c1d95' }}>
                        Continuação em {ev.proximaDataBR} às {ev.horaRetomadaComDeslocamento} (+{ev.deslocamentoInicialMin} min deslocamento)
                      </div>
                    </div>
                  );
                }
                return null;
              });
            })()}

            {/* Cards Amarelos de Pausas Registradas na Rota (após entregas e antes da base, sem afetar drag-and-drop) */}
            {pausas.length > 0 && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' }}>
                {pausas.map((p: any) => {
                  const emAndamento = !p.DataHoraFim;
                  const horaIni = p.HoraInicioFuso || formatarHoraISO(p.DataHoraInicioISO, p.DataHoraInicio);
                  const horaFim = p.HoraFimFuso || formatarHoraISO(p.DataHoraFimISO, p.DataHoraFim);
                  const minAtivo = Math.max(0, Math.floor(pausaElapsedSec / 60));

                  return (
                    <div
                      key={`pausa-card-${p.ID}`}
                      style={{
                        background: emAndamento ? '#fef3c7' : '#fffbeb',
                        borderRadius: '14px',
                        padding: '12px 14px',
                        border: emAndamento ? '1.5px solid #f59e0b' : '1.5px solid #fcd34d',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '10px',
                        boxShadow: '0 2px 8px rgba(245, 158, 11, 0.08)',
                      }}
                    >
                      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: '4px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <span style={{
                            background: '#f59e0b',
                            color: '#ffffff',
                            fontSize: '0.68rem',
                            fontWeight: 800,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                          }}>
                            <Pause size={10} /> PAUSA
                          </span>
                          <span style={{ fontSize: '0.88rem', fontWeight: 800, color: '#78350f' }}>
                            {p.Motivo}
                          </span>
                          {formatarDestinoDescanso(p.DestinoDescanso) && (
                            <span style={{
                              background: '#ede9fe',
                              color: '#5b21b6',
                              border: '1px solid #c4b5fd',
                              fontSize: '0.66rem',
                              fontWeight: 800,
                              padding: '2px 7px',
                              borderRadius: '999px',
                            }}>
                              {formatarDestinoDescanso(p.DestinoDescanso)}
                            </span>
                          )}
                        </div>
                        {p.Descricao && (
                          <p style={{ margin: 0, fontSize: '0.78rem', color: '#92400e', lineHeight: 1.35 }}>
                            {p.Descricao}
                          </p>
                        )}
                        <div style={{ fontSize: '0.74rem', color: '#b45309', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                          <Clock size={12} />
                          {emAndamento ? (
                            <span>Iniciada às {horaIni} • Em pausa agora • há {minAtivo} min</span>
                          ) : (
                            <span>{horaIni} → {horaFim} • Duração: {formatarDuracaoMin(p.DuracaoMinutos)}</span>
                          )}
                        </div>
                      </div>
                      {emAndamento && !loteConcluido && (
                        <button
                          type="button"
                          disabled={pausaLoading || retomarBloqueado}
                          onClick={handleRetomarPausa}
                          style={{
                            background: retomarBloqueado
                              ? '#cbd5e1'
                              : 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                            color: retomarBloqueado ? '#475569' : '#ffffff',
                            border: 'none',
                            borderRadius: '10px',
                            padding: '8px 12px',
                            fontSize: '0.74rem',
                            fontWeight: 800,
                            cursor: (pausaLoading || retomarBloqueado) ? 'not-allowed' : 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '5px',
                            flexShrink: 0,
                          }}
                        >
                          {retomarBloqueado ? <Lock size={13} /> : <Play size={13} />}
                          {retomarBloqueadoAlmoco
                            ? `Retomar em ${formatarRegressivo(segundosRestantesAlmoco)}`
                            : retomarBloqueadoDescanso
                              ? 'Aguarde expediente'
                              : 'Retomar'}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Card de Retorno ao Depósito / Base (adaptado aos 4 estados da rota) */}
            {entregas.length > 0 && (
              <div style={{
                background: loteConcluido
                  ? '#ecfdf5'
                  : retornandoBase
                    ? '#eff6ff'
                    : todasTratadas
                      ? '#f5f3ff'
                      : '#ffffff',
                borderRadius: '16px',
                padding: '16px',
                border: loteConcluido
                  ? '2px solid #10b981'
                  : retornandoBase
                    ? '2px solid #3b82f6'
                    : todasTratadas
                      ? '2px solid #8c2cf5'
                      : '2px dashed #8c2cf5',
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                marginTop: '8px',
                boxShadow: '0 4px 12px rgba(140, 44, 245, 0.06)',
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px' }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <Home size={16} color={loteConcluido ? '#059669' : retornandoBase ? '#2563eb' : '#8c2cf5'} />
                      <h3 style={{ fontSize: '0.95rem', fontWeight: 800, color: '#1e293b', margin: 0 }}>
                        Retorno ao Depósito / Base
                      </h3>
                    </div>
                    <p style={{ fontSize: '0.82rem', color: '#475569', margin: '4px 0 0 0', fontWeight: 700 }}>
                      {destinoBase.nome}
                    </p>
                    {destinoBase.endereco && destinoBase.endereco !== destinoBase.nome && (
                      <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '2px 0 0 0' }}>
                        {destinoBase.endereco}
                      </p>
                    )}
                    {destinoBase.horaRetornoPrevista && (
                      <p style={{ fontSize: '0.74rem', color: '#8c2cf5', fontWeight: 700, margin: '4px 0 0 0' }}>
                        Chegada Estimada: {destinoBase.horaRetornoPrevista}
                      </p>
                    )}
                  </div>
                  {loteConcluido && (
                    <span style={{
                      background: '#10b981',
                      color: '#ffffff',
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      padding: '4px 10px',
                      borderRadius: '999px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      flexShrink: 0,
                    }}>
                      <CheckCircle2 size={13} /> Concluída
                    </span>
                  )}
                  {!loteConcluido && retornandoBase && (
                    <span style={{
                      background: '#2563eb',
                      color: '#ffffff',
                      fontSize: '0.7rem',
                      fontWeight: 800,
                      padding: '4px 10px',
                      borderRadius: '999px',
                      flexShrink: 0,
                    }}>
                      Em Retorno
                    </span>
                  )}
                </div>

                {!loteConcluido && (
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {retornandoBase ? (
                      <>
                        <button
                          type="button"
                          disabled={finalizandoRota}
                          onClick={handleFinalizarRotaNaBase}
                          style={{
                            flex: 1,
                            minWidth: '170px',
                            background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                            color: '#ffffff',
                            border: 'none',
                            padding: '11px 14px',
                            borderRadius: '12px',
                            fontWeight: 800,
                            fontSize: '0.8rem',
                            cursor: finalizandoRota ? 'not-allowed' : 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '6px',
                            boxShadow: '0 4px 12px rgba(16, 185, 129, 0.28)',
                          }}
                        >
                          {finalizandoRota ? <Loader2 size={16} style={{ animation: 'spin 1s linear infinite' }} /> : <Flag size={16} />}
                          {finalizandoRota ? 'Finalizando...' : 'Cheguei na Base — Finalizar Rota'}
                        </button>
                        <button
                          type="button"
                          onClick={() => abrirModalRetornoBase(true)}
                          style={{
                            background: '#ffffff',
                            color: '#2563eb',
                            border: '1.5px solid #93c5fd',
                            padding: '11px 14px',
                            borderRadius: '12px',
                            fontWeight: 700,
                            fontSize: '0.8rem',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '5px',
                          }}
                        >
                          <Navigation size={15} /> Waze/Maps
                        </button>
                      </>
                    ) : todasTratadas ? (
                      <button
                        type="button"
                        onClick={() => abrirModalRetornoBase(true)}
                        style={{
                          width: '100%',
                          background: 'linear-gradient(135deg, #8c2cf5 0%, #6e1ac9 100%)',
                          color: '#ffffff',
                          border: 'none',
                          padding: '12px 16px',
                          borderRadius: '12px',
                          fontWeight: 800,
                          fontSize: '0.86rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '8px',
                          boxShadow: '0 4px 14px rgba(140, 44, 245, 0.3)',
                        }}
                      >
                        <Navigation size={16} />
                        Iniciar Retorno à Base
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => abrirModalRetornoBase(false)}
                        style={{
                          width: '100%',
                          background: 'linear-gradient(135deg, #8c2cf5 0%, #6e1ac9 100%)',
                          color: '#ffffff',
                          border: 'none',
                          padding: '10px 16px',
                          borderRadius: '12px',
                          fontWeight: 700,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                          boxShadow: '0 4px 12px rgba(140, 44, 245, 0.25)',
                        }}
                      >
                        <Navigation size={16} />
                        Iniciar Volta (Waze/Maps)
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* FAB Flutuante Amarelo "Pausar" (vira verde "Retomar • MM:SS" ou bloqueado no almoço/descanso) */}
      {!loteConcluido && (
        <button
          id="fab-pausar-rota"
          type="button"
          disabled={pausaLoading || Boolean(pausaAtiva && retomarBloqueado)}
          onClick={() => {
            if (pausaAtiva) {
              handleRetomarPausa();
            } else {
              setPausaMotivo('Abastecimento');
              setPausaDescricao('');
              setShowPausaModal(true);
            }
          }}
          style={{
            position: 'fixed',
            right: 'max(16px, calc(50% - 224px))',
            bottom: fabBottom,
            zIndex: 8100,
            background: pausaAtiva
              ? (retomarBloqueado
                  ? '#cbd5e1'
                  : 'linear-gradient(135deg, #10b981 0%, #059669 100%)')
              : 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
            color: pausaAtiva ? (retomarBloqueado ? '#475569' : '#ffffff') : '#1c1917',
            border: pausaAtiva
              ? (retomarBloqueado ? '1.5px solid #94a3b8' : '1.5px solid rgba(255,255,255,0.35)')
              : '1.5px solid #d97706',
            borderRadius: '999px',
            padding: '11px 16px',
            fontSize: '0.8rem',
            fontWeight: 800,
            cursor: (pausaLoading || (pausaAtiva && retomarBloqueado)) ? 'not-allowed' : 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '7px',
            boxShadow: pausaAtiva
              ? (retomarBloqueado ? '0 4px 10px rgba(100,116,139,0.2)' : '0 6px 18px rgba(16, 185, 129, 0.38)')
              : '0 6px 18px rgba(245, 158, 11, 0.42)',
            transition: 'bottom 0.2s ease, transform 0.15s ease',
          }}
        >
          {pausaAtiva ? (
            retomarBloqueadoAlmoco ? (
              <>
                <Lock size={15} />
                <span>Almoço • Retomar em {formatarRegressivo(segundosRestantesAlmoco)}</span>
              </>
            ) : retomarBloqueadoDescanso ? (
              <>
                <Lock size={15} />
                <span>
                  {estadoExpediente.codigo === 'ANTES_DO_EXPEDIENTE'
                    ? `Descanso • ${formatarRegressivo(estadoExpediente.segundosRestantes)}`
                    : 'Descanso • Aguarde expediente'}
                </span>
              </>
            ) : (
              <>
                <Play size={16} />
                <span>Retomar • {formatarCronometro(pausaElapsedSec)}</span>
              </>
            )
          ) : (
            <>
              <Pause size={16} />
              <span>Pausar</span>
            </>
          )}
        </button>
      )}

      {/* Botão "Roteirizar" Grande e Roxo Fixo na Parte Inferior */}
      {hasRoteirizar && (
        <div style={{
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          background: '#f8f9fe',
          padding: '12px 16px calc(12px + env(safe-area-inset-bottom, 0px)) 16px',
          borderTop: '1px solid #eaeaea',
          zIndex: 5
        }}>
          <button
            onClick={handleRoteirizar}
            disabled={roteirizando}
            style={{
              background: '#8c2cf5',
              color: '#ffffff',
              border: 'none',
              width: '100%',
              padding: '16px',
              borderRadius: '16px',
              fontSize: '1rem',
              fontWeight: 700,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '8px',
              cursor: 'pointer',
              boxShadow: '0 4px 12px rgba(140, 44, 245, 0.3)',
            }}
          >
            {roteirizando ? (
              <>
                <Loader2 size={18} style={{ animation: 'spin 1s linear infinite' }} />
                Processando Rota...
              </>
            ) : (
              <>
                <Navigation size={18} style={{ transform: 'rotate(45deg)' }} />
                Roteirizar
              </>
            )}
          </button>
        </div>
      )}

      {/* Modal: Entrega realizada! Deseja iniciar a próxima entrega? */}
      {proximaEntregaModal && (
        <div
          onClick={() => setProximaEntregaModal(null)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9500,
            padding: '16px',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '22px',
              width: '100%',
              maxWidth: '380px',
              padding: '24px 20px',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              textAlign: 'center',
              animation: 'scaleUp 0.25s cubic-bezier(0.34, 1.56, 0.64, 1)',
            }}
          >
            <div style={{
              width: '56px',
              height: '56px',
              borderRadius: '50%',
              background: 'rgba(16, 185, 129, 0.12)',
              color: '#10b981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto',
            }}>
              <CheckCircle2 size={32} />
            </div>

            <div>
              <h3 style={{ margin: 0, fontSize: '1.18rem', fontWeight: 800, color: '#0f172a' }}>
                Entrega realizada!
              </h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.86rem', color: '#475569', lineHeight: 1.4 }}>
                {proximaEntregaModal.somenteNaoEntregues
                  ? `Não há mais entregas pendentes. Resta(m) ${proximaEntregaModal.qtdNaoEntregues || proximaEntregaModal.restantes} entrega(s) marcada(s) como "Não Entregue".`
                  : 'Deseja iniciar a próxima entrega agora?'}
              </p>
            </div>

            <div style={{
              background: '#f8fafc',
              border: proximaEntregaModal.somenteNaoEntregues ? '1.5px solid #fecaca' : '1.5px solid #e2e8f0',
              borderRadius: '14px',
              padding: '12px 14px',
              textAlign: 'left',
              display: 'flex',
              flexDirection: 'column',
              gap: '5px',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{
                  fontSize: '0.72rem',
                  fontWeight: 800,
                  background: '#f3e8ff',
                  color: '#7e22ce',
                  padding: '2px 8px',
                  borderRadius: '999px',
                }}>
                  Seq #{proximaEntregaModal.proxima.SequenciaRoteirizada || proximaEntregaModal.proxima.SEQUENCIA || '—'} • Pedido {proximaEntregaModal.proxima.NumeroPedido || 'N/A'}
                </span>
                <span style={{
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  color: proximaEntregaModal.somenteNaoEntregues ? '#b91c1c' : '#0369a1',
                  background: proximaEntregaModal.somenteNaoEntregues ? '#fee2e2' : '#e0f2fe',
                  padding: '2px 8px',
                  borderRadius: '999px',
                }}>
                  {proximaEntregaModal.somenteNaoEntregues
                    ? `Não Entregue (${proximaEntregaModal.restantes})`
                    : `Restam ${proximaEntregaModal.restantes}`}
                </span>
              </div>
              <div style={{ fontSize: '0.92rem', fontWeight: 800, color: '#8c2cf5', marginTop: '2px' }}>
                {proximaEntregaModal.proxima.NomeCliente || proximaEntregaModal.proxima.NOMECLIENTE || 'Próximo Cliente'}
              </div>
              <div style={{ fontSize: '0.78rem', color: '#334155', lineHeight: 1.35 }}>
                {proximaEntregaModal.proxima.EnderecoEntrega || proximaEntregaModal.proxima.ENDERECO || 'Endereço não informado'}
                {proximaEntregaModal.proxima.Bairro ? `, ${proximaEntregaModal.proxima.Bairro}` : ''}
                {proximaEntregaModal.proxima.Cidade ? ` - ${proximaEntregaModal.proxima.Cidade}` : ''}
              </div>
              {proximaEntregaModal.proxima.HoraEntregaPrevista && (
                <div style={{ fontSize: '0.74rem', color: '#0f766e', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '4px', marginTop: '2px' }}>
                  <Clock size={12} /> Previsão de chegada: {proximaEntregaModal.proxima.HoraEntregaPrevista}
                </div>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px' }}>
              {proximaEntregaModal.somenteNaoEntregues ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setProximaEntregaModal(null);
                      abrirModalRetornoBase(true);
                    }}
                    style={{
                      width: '100%',
                      background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                      color: '#ffffff',
                      border: 'none',
                      padding: '13px 16px',
                      borderRadius: '12px',
                      fontSize: '0.92rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      boxShadow: '0 4px 14px rgba(37, 99, 235, 0.3)',
                    }}
                  >
                    <Home size={17} />
                    Iniciar Retorno à Base
                  </button>
                  {!isAdm && estadoExpediente.bloqueado ? (
                    <button
                      type="button"
                      onClick={() => {
                        setProximaEntregaModal(null);
                        setDescansoNavDestino(null);
                        setShowDescansoModal(true);
                      }}
                      style={{
                        width: '100%',
                        background: '#fff1f2',
                        color: '#be123c',
                        border: '1.5px solid #fda4af',
                        padding: '12px 16px',
                        borderRadius: '12px',
                        fontSize: '0.88rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                      }}
                    >
                      <Moon size={15} />
                      Pausar para Descanso
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const prox = proximaEntregaModal.proxima;
                        setProximaEntregaModal(null);
                        handleIniciarEntrega(prox);
                      }}
                      style={{
                        width: '100%',
                        background: '#f5f3ff',
                        color: '#7c3aed',
                        border: '1.5px solid #c4b5fd',
                        padding: '12px 16px',
                        borderRadius: '12px',
                        fontSize: '0.88rem',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                      }}
                    >
                      <RotateCcw size={15} />
                      Retentar entrega
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setProximaEntregaModal(null)}
                    style={{
                      width: '100%',
                      background: '#f1f5f9',
                      color: '#475569',
                      border: 'none',
                      padding: '10px 16px',
                      borderRadius: '12px',
                      fontSize: '0.84rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Agora não
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const prox = proximaEntregaModal.proxima;
                      setProximaEntregaModal(null);
                      handleIniciarEntrega(prox);
                    }}
                    style={{
                      width: '100%',
                      background: 'linear-gradient(135deg, #8c2cf5 0%, #6e1ac9 100%)',
                      color: '#ffffff',
                      border: 'none',
                      padding: '13px 16px',
                      borderRadius: '12px',
                      fontSize: '0.92rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '8px',
                      boxShadow: '0 4px 14px rgba(140, 44, 245, 0.3)',
                    }}
                  >
                    <ArrowRight size={17} />
                    Sim, iniciar próxima
                  </button>
                  <button
                    type="button"
                    onClick={() => setProximaEntregaModal(null)}
                    style={{
                      width: '100%',
                      background: '#f1f5f9',
                      color: '#475569',
                      border: 'none',
                      padding: '11px 16px',
                      borderRadius: '12px',
                      fontSize: '0.85rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Agora não
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal de Pausa da Rota */}
      {showPausaModal && (
        <div
          onClick={() => !pausaLoading && setShowPausaModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9600,
            padding: '16px',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '20px',
              width: '100%',
              maxWidth: '390px',
              padding: '22px 20px',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '40px',
                height: '40px',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
                color: '#1c1917',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                <Pause size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>
                  Pausar Rota
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  Informe o motivo para registrar a pausa no lote
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                Motivo *
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {MOTIVOS_PAUSA.map((motivo) => {
                  const selected = pausaMotivo === motivo;
                  const labelMotivo =
                    motivo === 'Alimentação'
                      ? (permiteFinalizarAlmocoAntes ? 'Almoço' : 'Almoço (mín. 1h)')
                      : motivo;
                  return (
                    <button
                      key={motivo}
                      type="button"
                      onClick={() => {
                        setPausaMotivo(motivo);
                        if (isMotivoDescanso(motivo)) {
                          setPausaDestinoDescanso('DORMIR_PROXIMO');
                        }
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '999px',
                        border: selected ? '1.5px solid #d97706' : '1.5px solid #e2e8f0',
                        background: selected ? '#fef3c7' : '#f8fafc',
                        color: selected ? '#92400e' : '#334155',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      {labelMotivo}
                    </button>
                  );
                })}
              </div>
            </div>

            {isMotivoDescanso(pausaMotivo) && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                  Destino do Descanso *
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {[
                    { key: 'DORMIR_PROXIMO' as const, label: 'Dormir em Lugar Próximo', disabled: false, hint: 'Pausa no local atual' },
                    { key: 'BASE' as const, label: 'Ir para Base', disabled: false, hint: `${jornadaMotorista?.base?.nome || destinoBase.nome} (Waze / Maps)` },
                    {
                      key: 'CASA' as const,
                      label: 'Ir para Casa',
                      disabled: !jornadaMotorista?.residencia?.temResidencia,
                      hint: jornadaMotorista?.residencia?.temResidencia
                        ? (jornadaMotorista.residencia.endereco || 'Abrir Waze / Maps')
                        : 'Endereço de residência não cadastrado',
                    },
                  ].map((opt) => {
                    const ativo = pausaDestinoDescanso === opt.key && !opt.disabled;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={opt.disabled}
                        onClick={() => !opt.disabled && setPausaDestinoDescanso(opt.key)}
                        style={{
                          textAlign: 'left',
                          padding: '9px 12px',
                          borderRadius: '10px',
                          border: ativo ? '1.5px solid #7c3aed' : '1.5px solid #e2e8f0',
                          background: opt.disabled ? '#f1f5f9' : ativo ? '#f5f3ff' : '#f8fafc',
                          opacity: opt.disabled ? 0.6 : 1,
                          cursor: opt.disabled ? 'not-allowed' : 'pointer',
                        }}
                      >
                        <div style={{ fontSize: '0.8rem', fontWeight: 800, color: opt.disabled ? '#64748b' : ativo ? '#5b21b6' : '#0f172a' }}>
                          {opt.label}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: opt.disabled ? '#94a3b8' : '#64748b', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {opt.hint}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase' }}>
                Descrição {pausaMotivo.toLowerCase() === 'outro' ? '(Obrigatória) *' : '(Opcional)'}
              </label>
              <textarea
                value={pausaDescricao}
                onChange={(e) => setPausaDescricao(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder={
                  pausaMotivo.toLowerCase() === 'outro'
                    ? 'Descreva o motivo da pausa...'
                    : 'Observação adicional (opcional)...'
                }
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1.5px solid #cbd5e1',
                  fontSize: '0.85rem',
                  fontFamily: 'inherit',
                  resize: 'vertical',
                  outline: 'none',
                }}
              />
            </div>

            <div style={{
              background: '#ecfdf5',
              border: '1px solid #a7f3d0',
              borderRadius: '10px',
              padding: '10px 12px',
              fontSize: '0.76rem',
              color: '#065f46',
              lineHeight: 1.4,
            }}>
              O rastreamento GPS permanece <strong>ativo continuamente</strong> durante a pausa e só é encerrado ao finalizar a rota na base.
            </div>

            <div style={{ display: 'flex', gap: '10px', marginTop: '4px' }}>
              <button
                type="button"
                disabled={pausaLoading}
                onClick={() => setShowPausaModal(false)}
                style={{
                  flex: 1,
                  padding: '11px',
                  borderRadius: '10px',
                  border: '1.5px solid #e2e8f0',
                  background: '#ffffff',
                  color: '#475569',
                  fontWeight: 700,
                  fontSize: '0.85rem',
                  cursor: pausaLoading ? 'not-allowed' : 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={pausaLoading || (pausaMotivo.toLowerCase() === 'outro' && !pausaDescricao.trim())}
                onClick={handleConfirmarPausa}
                style={{
                  flex: 1.3,
                  padding: '11px',
                  borderRadius: '10px',
                  border: 'none',
                  background: (pausaLoading || (pausaMotivo.toLowerCase() === 'outro' && !pausaDescricao.trim()))
                    ? '#e2e8f0'
                    : 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
                  color: (pausaLoading || (pausaMotivo.toLowerCase() === 'outro' && !pausaDescricao.trim()))
                    ? '#94a3b8'
                    : '#1c1917',
                  fontWeight: 800,
                  fontSize: '0.86rem',
                  cursor: (pausaLoading || (pausaMotivo.toLowerCase() === 'outro' && !pausaDescricao.trim()))
                    ? 'not-allowed'
                    : 'pointer',
                  boxShadow: '0 4px 12px rgba(245, 158, 11, 0.3)',
                }}
              >
                {pausaLoading ? 'Registrando...' : 'Confirmar Pausa'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Fim de Expediente — Pausar para Descanso (3 opções: Dormir / Base / Casa) */}
      {showDescansoModal && (
        <div
          onClick={() => !descansoLoading && setShowDescansoModal(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.7)',
            backdropFilter: 'blur(4px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9650,
            padding: '16px',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#ffffff',
              borderRadius: '20px',
              width: '100%',
              maxWidth: '400px',
              padding: '22px 20px',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.3)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{
                width: '42px',
                height: '42px',
                borderRadius: '12px',
                background: 'linear-gradient(135deg, #e11d48 0%, #be123c 100%)',
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}>
                <Moon size={20} />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 800, color: '#0f172a' }}>
                  Fim de Expediente — Descanso
                </h3>
                <p style={{ margin: '2px 0 0 0', fontSize: '0.78rem', color: '#64748b' }}>
                  {descansoNavDestino
                    ? `Pausa registrada! Escolha o navegador para ir até ${descansoNavDestino === 'BASE' ? 'a Base' : 'sua Casa'}:`
                    : 'Escolha como deseja encerrar o expediente hoje:'}
                </p>
              </div>
            </div>

            {descansoNavDestino ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div style={{
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  borderRadius: '12px',
                  padding: '10px 12px',
                  fontSize: '0.78rem',
                  color: '#065f46',
                  fontWeight: 600,
                }}>
                  Pausa de Descanso iniciada com sucesso. O rastreamento GPS permanece ativo continuamente.
                </div>

                <button
                  type="button"
                  onClick={() => abrirNavegacaoDestinoDescanso(descansoNavDestino, 'waze')}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: '#f8fafc',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: '12px',
                    padding: '13px 16px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    color: '#0f172a',
                    fontSize: '0.88rem',
                  }}
                >
                  <span>🗺️ Abrir no Waze</span>
                  <span style={{ color: '#8c2cf5' }}>›</span>
                </button>

                <button
                  type="button"
                  onClick={() => abrirNavegacaoDestinoDescanso(descansoNavDestino, 'maps')}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    background: '#f8fafc',
                    border: '1.5px solid #e2e8f0',
                    borderRadius: '12px',
                    padding: '13px 16px',
                    cursor: 'pointer',
                    fontWeight: 700,
                    color: '#0f172a',
                    fontSize: '0.88rem',
                  }}
                >
                  <span>🌍 Abrir no Google Maps</span>
                  <span style={{ color: '#8c2cf5' }}>›</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDescansoNavDestino(null);
                    setShowDescansoModal(false);
                  }}
                  style={{
                    width: '100%',
                    padding: '11px',
                    borderRadius: '10px',
                    border: 'none',
                    background: '#f1f5f9',
                    color: '#475569',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    cursor: 'pointer',
                  }}
                >
                  Fechar
                </button>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {/* Opção 1: Dormir em Lugar Próximo */}
                <button
                  type="button"
                  disabled={descansoLoading}
                  onClick={() => handleConfirmarDescansoFimExpediente('DORMIR_PROXIMO')}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '13px 14px',
                    borderRadius: '12px',
                    border: '1.5px solid #e2e8f0',
                    background: '#f8fafc',
                    cursor: descansoLoading ? 'wait' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#ede9fe', color: '#7c3aed', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Moon size={18} />
                  </div>
                  <div>
                    <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#0f172a' }}>Dormir em Lugar Próximo</div>
                    <div style={{ fontSize: '0.73rem', color: '#64748b' }}>Registra pausa de Descanso no local atual</div>
                  </div>
                </button>

                {/* Opção 2: Ir para Base */}
                <button
                  type="button"
                  disabled={descansoLoading}
                  onClick={() => handleConfirmarDescansoFimExpediente('BASE')}
                  style={{
                    width: '100%',
                    textAlign: 'left',
                    padding: '13px 14px',
                    borderRadius: '12px',
                    border: '1.5px solid #bfdbfe',
                    background: '#eff6ff',
                    cursor: descansoLoading ? 'wait' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                  }}
                >
                  <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: '#dbeafe', color: '#1d4ed8', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Home size={18} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#1e3a8a' }}>Ir para Base</div>
                    <div style={{ fontSize: '0.73rem', color: '#3b82f6', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {jornadaMotorista?.base?.nome || destinoBase.nome} • Abre Waze / Google Maps
                    </div>
                  </div>
                </button>

                {/* Opção 3: Ir para Casa (desabilitada em cinza se sem residência cadastrada) */}
                {(() => {
                  const temCasa = Boolean(jornadaMotorista?.residencia?.temResidencia);
                  return (
                    <button
                      type="button"
                      disabled={descansoLoading || !temCasa}
                      onClick={() => temCasa && handleConfirmarDescansoFimExpediente('CASA')}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        padding: '13px 14px',
                        borderRadius: '12px',
                        border: temCasa ? '1.5px solid #a7f3d0' : '1.5px solid #e2e8f0',
                        background: temCasa ? '#ecfdf5' : '#f1f5f9',
                        opacity: temCasa ? 1 : 0.65,
                        cursor: !temCasa ? 'not-allowed' : descansoLoading ? 'wait' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        gap: '12px',
                      }}
                    >
                      <div style={{
                        width: '36px',
                        height: '36px',
                        borderRadius: '10px',
                        background: temCasa ? '#d1fae5' : '#e2e8f0',
                        color: temCasa ? '#047857' : '#94a3b8',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}>
                        <Home size={18} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '0.88rem', fontWeight: 800, color: temCasa ? '#065f46' : '#64748b' }}>
                          Ir para Casa
                        </div>
                        <div style={{ fontSize: '0.73rem', color: temCasa ? '#059669' : '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {temCasa
                            ? (jornadaMotorista?.residencia?.endereco || 'Abrir no Waze / Google Maps')
                            : 'Endereço de residência não cadastrado'}
                        </div>
                      </div>
                    </button>
                  );
                })()}

                <div style={{
                  background: '#ecfdf5',
                  border: '1px solid #a7f3d0',
                  borderRadius: '10px',
                  padding: '8px 10px',
                  fontSize: '0.73rem',
                  color: '#065f46',
                  lineHeight: 1.35,
                }}>
                  O rastreamento GPS permanece <strong>ativo continuamente</strong> durante todo o descanso.
                </div>

                <button
                  type="button"
                  disabled={descansoLoading}
                  onClick={() => setShowDescansoModal(false)}
                  style={{
                    width: '100%',
                    padding: '10px',
                    borderRadius: '10px',
                    border: '1.5px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#475569',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    cursor: descansoLoading ? 'not-allowed' : 'pointer',
                  }}
                >
                  Cancelar
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Pop-up Momento A: Todas entregas concluídas -> Iniciar Retorno à Base */}
      {showCelebration && (
        <div style={{
          position: 'fixed',
          top: 0, left: 0, right: 0, bottom: 0,
          background: 'rgba(15, 23, 42, 0.85)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          fontFamily: 'sans-serif',
          backdropFilter: 'blur(8px)',
          animation: 'fadeIn 0.3s ease-out',
          padding: '16px',
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '24px',
            width: '100%',
            maxWidth: '400px',
            padding: '32px 24px',
            textAlign: 'center',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            animation: 'scaleUp 0.4s cubic-bezier(0.34, 1.56, 0.64, 1)',
            position: 'relative',
            overflow: 'hidden'
          }}>
            <div className="confetti-container" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none' }}>
              {[...Array(20)].map((_, i) => {
                const colors = ['#8c2cf5', '#10b981', '#3b82f6', '#f59e0b', '#ec4899'];
                return (
                  <div
                    key={i}
                    style={{
                      position: 'absolute',
                      width: '10px',
                      height: '10px',
                      background: colors[i % colors.length],
                      borderRadius: i % 2 === 0 ? '50%' : '2px',
                      left: `${(i * 19 + 7) % 96}%`,
                      top: '-20px',
                      transform: `rotate(${(i * 47) % 360}deg)`,
                      opacity: 0.8,
                      animation: `fall 2.5s infinite linear`,
                      animationDelay: `${(i % 7) * 0.28}s`
                    }}
                  />
                );
              })}
            </div>

            <div style={{
              width: '76px',
              height: '76px',
              borderRadius: '50%',
              background: 'rgba(16, 185, 129, 0.12)',
              color: '#10b981',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 20px auto',
            }}>
              <CheckCircle2 size={46} />
            </div>

            <h2 style={{ margin: '0 0 10px 0', fontSize: '1.45rem', fontWeight: 800, color: '#1e293b' }}>
              Parabéns!
            </h2>
            <p style={{ margin: '0 0 22px 0', fontSize: '0.92rem', color: '#64748b', lineHeight: 1.5 }}>
              Todas as entregas do lote foram concluídas! Inicie o retorno para <strong>{destinoBase.nome}</strong> para finalizar a rota.
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <button
                type="button"
                onClick={() => {
                  setShowCelebration(false);
                  abrirModalRetornoBase(true);
                }}
                style={{
                  width: '100%',
                  background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)',
                  color: '#ffffff',
                  border: 'none',
                  padding: '14px',
                  borderRadius: '12px',
                  fontSize: '0.95rem',
                  fontWeight: 800,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  boxShadow: '0 4px 14px rgba(37, 99, 235, 0.35)',
                }}
              >
                <Home size={18} />
                Iniciar Retorno à Base
              </button>
              <button
                type="button"
                onClick={() => setShowCelebration(false)}
                style={{
                  width: '100%',
                  background: '#f1f5f9',
                  color: '#475569',
                  border: 'none',
                  padding: '12px',
                  borderRadius: '12px',
                  fontSize: '0.86rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Voltar para a lista
              </button>
            </div>
          </div>

          <style>{`
            @keyframes fadeIn {
              from { opacity: 0; }
              to { opacity: 1; }
            }
            @keyframes scaleUp {
              from { transform: scale(0.85); opacity: 0; }
              to { transform: scale(1); opacity: 1; }
            }
            @keyframes fall {
              0% { top: -20px; transform: translateY(0) rotate(0deg); }
              100% { top: 100%; transform: translateY(300px) rotate(360deg); }
            }
          `}</style>
        </div>
      )}

      {/* Pop-up Momento B: Rota Finalizada com Sucesso na Base */}
      {showRotaFinalizadaModal && (() => {
        const qtdEntreguesFinal =
          resumoRotaFinalizada?.entregues ??
          entregas.filter((e: any) => isStatusEntregue(e.StatusEntrega || e.SITUACAOENTREGA)).length;
        const qtdNaoEntreguesFinal =
          resumoRotaFinalizada?.naoEntregues ??
          entregas.filter((e: any) => isStatusNaoEntregue(e.StatusEntrega || e.SITUACAOENTREGA)).length;

        return (
        <div style={{
          position: 'fixed',
          inset: 0,
          background: 'rgba(15, 23, 42, 0.85)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 9999,
          fontFamily: 'sans-serif',
          backdropFilter: 'blur(8px)',
          animation: 'fadeIn 0.3s ease-out',
          padding: '16px',
        }}>
          <div style={{
            background: '#ffffff',
            borderRadius: '24px',
            width: '100%',
            maxWidth: '400px',
            padding: '32px 24px',
            textAlign: 'center',
            boxShadow: '0 20px 40px rgba(0,0,0,0.3)',
            animation: 'scaleUp 0.35s cubic-bezier(0.34, 1.56, 0.64, 1)',
            position: 'relative',
          }}>
            <div style={{
              width: '78px',
              height: '78px',
              borderRadius: '50%',
              background: 'rgba(16, 185, 129, 0.14)',
              color: '#059669',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 18px auto',
            }}>
              <Flag size={42} />
            </div>

            <h2 style={{ margin: '0 0 8px 0', fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>
              Rota Finalizada com Sucesso!
            </h2>
            <p style={{ margin: '0 0 18px 0', fontSize: '0.88rem', color: '#64748b', lineHeight: 1.45 }}>
              {qtdNaoEntreguesFinal > 0
                ? `Chegada na base confirmada e lote #${idLote} encerrado com ${qtdEntreguesFinal} entregue(s) e ${qtdNaoEntreguesFinal} não entregue(s).`
                : `Chegada na base confirmada e lote #${idLote} encerrado.`}
            </p>

            <div style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: '14px',
              padding: '12px 14px',
              marginBottom: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
              textAlign: 'left',
              fontSize: '0.82rem',
              color: '#334155',
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Entregas realizadas</span>
                <strong style={{ color: '#059669' }}>{qtdEntreguesFinal}</strong>
              </div>
              {qtdNaoEntreguesFinal > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ color: '#64748b' }}>Não entregues</span>
                  <strong style={{ color: '#b91c1c' }}>{qtdNaoEntreguesFinal}</strong>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#64748b' }}>Pausas registradas</span>
                <strong>{pausas.length > 0 ? `${pausas.length} (${formatarDuracaoMin(totalMinutosPausa)})` : 'Nenhuma'}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ color: '#64748b' }}>Base</span>
                <strong style={{ textAlign: 'right' }}>{destinoBase.nome}</strong>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowRotaFinalizadaModal(false);
                navigate('/inicio', { state: { loteFinalizadoId: String(idLote), refreshTs: Date.now() } });
              }}
              style={{
                width: '100%',
                background: 'linear-gradient(135deg, #8c2cf5 0%, #6e1ac9 100%)',
                color: '#ffffff',
                border: 'none',
                padding: '14px',
                borderRadius: '12px',
                fontSize: '0.95rem',
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: '0 4px 14px rgba(140, 44, 245, 0.3)',
              }}
            >
              Voltar para Minhas Entregas
            </button>
          </div>
        </div>
        );
      })()}
      
      {/* Modal Simples de Ocorrência ("Não entreguei") */}
      {ocorrenciaEntrega && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
            zIndex: 9999,
          }}
          onClick={() => !salvandoOcorrencia && setOcorrenciaEntrega(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '420px',
              background: '#ffffff',
              borderRadius: '18px',
              padding: '20px',
              boxShadow: '0 20px 45px rgba(15, 23, 42, 0.2)',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
            }}
          >
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: '#1e293b' }}>
                Registrar Não Entrega
              </h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: '#64748b' }}>
                Pedido {ocorrenciaEntrega.NumeroPedido || 'N/A'} — {ocorrenciaEntrega.NomeCliente || 'Cliente'}
              </p>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              {[
                'Cliente ausente',
                'Estabelecimento fechado',
                'Endereço não encontrado',
                'Recusado pelo cliente',
                'Avaria / Falta de mercadoria',
                'Outro',
              ].map((motivoOpt) => {
                const selected = ocorrenciaMotivo === motivoOpt;
                return (
                  <button
                    key={motivoOpt}
                    type="button"
                    onClick={() => setOcorrenciaMotivo(motivoOpt)}
                    style={{
                      padding: '8px 12px',
                      borderRadius: '10px',
                      border: selected ? '1.5px solid #dc2626' : '1px solid #cbd5e1',
                      background: selected ? '#fef2f2' : '#f8fafc',
                      color: selected ? '#b91c1c' : '#334155',
                      fontSize: '0.8rem',
                      fontWeight: selected ? 700 : 600,
                      cursor: 'pointer',
                    }}
                  >
                    {motivoOpt}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
              <label style={{ fontSize: '0.78rem', fontWeight: 600, color: '#475569' }}>
                Observação {ocorrenciaMotivo === 'Outro' ? '(obrigatória)' : '(opcional)'}
              </label>
              <textarea
                rows={2}
                value={ocorrenciaObs}
                onChange={(e) => setOcorrenciaObs(e.target.value)}
                maxLength={200}
                placeholder="Detalhes adicionais sobre a ocorrência..."
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 12px',
                  borderRadius: '10px',
                  border: '1.5px solid #cbd5e1',
                  fontSize: '0.86rem',
                  fontFamily: 'inherit',
                  outline: 'none',
                  resize: 'vertical',
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '4px' }}>
              <button
                type="button"
                disabled={salvandoOcorrencia}
                onClick={() => setOcorrenciaEntrega(null)}
                style={{
                  minHeight: '42px',
                  padding: '0 16px',
                  borderRadius: '10px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#475569',
                  fontWeight: 600,
                  fontSize: '0.86rem',
                  cursor: salvandoOcorrencia ? 'not-allowed' : 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={salvandoOcorrencia || !ocorrenciaMotivo}
                onClick={handleConfirmarOcorrencia}
                style={{
                  minHeight: '42px',
                  padding: '0 18px',
                  borderRadius: '10px',
                  border: 'none',
                  background: !ocorrenciaMotivo ? '#cbd5e1' : '#dc2626',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: salvandoOcorrencia || !ocorrenciaMotivo ? 'not-allowed' : 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                {salvandoOcorrencia && <Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} />}
                Confirmar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal de Seleção de Navegador (Popup Discreto Fundo Branco) ─────── */}
      {showNavModal && navModalEntrega && (() => {
        const isRetornoModal = String(navModalEntrega.NumeroPedido) === 'RETORNO';
        const fecharNavModal = () => {
          setShowNavModal(false);
          if (navModalAudio) {
            try {
              navModalAudio.pause();
              navModalAudio.currentTime = 0;
              if ((window as any)._gpsSilentAudio === navModalAudio) {
                (window as any)._gpsSilentAudio = null;
              }
            } catch {}
            setNavModalAudio(null);
          }
        };
        return (
          <div
            onClick={fecharNavModal}
            style={{
              position: 'fixed', inset: 0,
              background: 'rgba(0, 0, 0, 0.4)',
              backdropFilter: 'blur(3px)',
              zIndex: 9000,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '16px',
              animation: 'fadeIn 0.15s ease'
            }}
          >
            <div
              onClick={e => e.stopPropagation()}
              style={{
                background: '#ffffff',
                borderRadius: '16px',
                padding: '20px',
                width: '100%',
                maxWidth: '340px',
                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)',
                border: '1px solid #e2e8f0',
                textAlign: 'center'
              }}
            >
              <h3 style={{ color: '#1e293b', margin: '0 0 8px 0', fontSize: '1.05rem', fontWeight: 700 }}>
                {isRetornoModal ? 'Retorno à Base' : 'Escolha o Navegador'}
              </h3>
              <p style={{ color: '#64748b', fontSize: '0.78rem', margin: '0 0 20px 0', lineHeight: '1.4' }}>
                {isRetornoModal
                  ? `Selecione o aplicativo para guiar até ${navModalEntrega.NomeCliente || 'a Base'}:`
                  : 'Selecione o aplicativo para guiar até o destino:'}
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {/* Waze */}
                <button
                  id="btn-nav-waze"
                  onClick={() => {
                    setShowNavModal(false);
                    prosseguirNavegacao(navModalEntrega, navModalAudio, 'waze');
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', justifySelf: 'center', gap: '12px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px', padding: '12px 16px',
                    cursor: 'pointer', color: '#334155',
                    fontSize: '0.88rem', fontWeight: 600,
                    width: '100%',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                  onMouseLeave={e => (e.currentTarget.style.background = '#f8fafc')}
                >
                  <span style={{ fontSize: '1.25rem' }}>🗺️</span>
                  <div>
                    <div style={{ color: '#0f172a' }}>Waze</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 400 }}>Abrir app nativo</div>
                  </div>
                  <span style={{ marginLeft: 'auto', color: '#8c2cf5', fontSize: '1.1rem' }}>›</span>
                </button>

                {/* Google Maps */}
                <button
                  id="btn-nav-maps"
                  onClick={() => {
                    setShowNavModal(false);
                    prosseguirNavegacao(navModalEntrega, navModalAudio, 'maps');
                  }}
                  style={{
                    display: 'flex', alignItems: 'center', justifySelf: 'center', gap: '12px',
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px', padding: '12px 16px',
                    cursor: 'pointer', color: '#334155',
                    fontSize: '0.88rem', fontWeight: 600,
                    width: '100%',
                    textAlign: 'left',
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.background = '#f1f5f9')}
                  onMouseLeave={e => (e.currentTarget.style.background = '#f8fafc')}
                >
                  <span style={{ fontSize: '1.25rem' }}>🌍</span>
                  <div>
                    <div style={{ color: '#0f172a' }}>Google Maps</div>
                    <div style={{ fontSize: '0.7rem', color: '#64748b', fontWeight: 400 }}>Abrir rotas do Maps</div>
                  </div>
                  <span style={{ marginLeft: 'auto', color: '#8c2cf5', fontSize: '1.1rem' }}>›</span>
                </button>

                {/* Opção extra no Retorno à Base formal: Seguir sem mapa (apenas GPS) */}
                {isRetornoModal && !navModalEntrega.somenteNavegacao && (
                  <button
                    id="btn-nav-gps-only"
                    onClick={() => {
                      setShowNavModal(false);
                      prosseguirNavegacao(navModalEntrega, navModalAudio, 'none');
                    }}
                    style={{
                      display: 'flex', alignItems: 'center', justifySelf: 'center', gap: '12px',
                      background: '#eff6ff',
                      border: '1px solid #bfdbfe',
                      borderRadius: '10px', padding: '12px 16px',
                      cursor: 'pointer', color: '#1e3a8a',
                      fontSize: '0.86rem', fontWeight: 600,
                      width: '100%',
                      textAlign: 'left',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <span style={{ fontSize: '1.2rem' }}>📍</span>
                    <div>
                      <div style={{ color: '#1e3a8a' }}>Seguir sem mapa (apenas GPS)</div>
                      <div style={{ fontSize: '0.7rem', color: '#3b82f6', fontWeight: 400 }}>Rastrear retorno sem abrir navegador</div>
                    </div>
                    <span style={{ marginLeft: 'auto', color: '#2563eb', fontSize: '1.1rem' }}>›</span>
                  </button>
                )}

                {/* Cancelar */}
                <button
                  id="btn-nav-cancel"
                  onClick={fecharNavModal}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    borderRadius: '10px', padding: '10px',
                    cursor: 'pointer', color: '#64748b',
                    fontSize: '0.82rem', marginTop: '4px',
                    fontWeight: 500,
                    transition: 'all 0.15s ease',
                  }}
                  onMouseEnter={e => (e.currentTarget.style.color = '#334155')}
                  onMouseLeave={e => (e.currentTarget.style.color = '#64748b')}
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Widget Flutuante "Em Transporte" ou "Retornando à Base" ────── */}
      {hasWidget && (() => {
        const isModoRetorno = !entregaEmTransporte && retornandoBase;
        const widgetKey = entregaEmTransporte ? getEntregaKey(entregaEmTransporte) : 'RETORNO';
        const isWidgetBusy = isModoRetorno ? finalizandoRota : finalizandoKey === widgetKey;

        return (
          <div
            id="floating-transport-widget"
            style={{
              position: 'fixed',
              bottom: hasRoteirizar
                ? 'calc(92px + env(safe-area-inset-bottom, 0px))'
                : 'calc(20px + env(safe-area-inset-bottom, 0px))',
              left: '50%',
              transform: 'translateX(-50%)',
              zIndex: 8000,
              animation: 'slideUpFade 0.3s cubic-bezier(0.34, 1.56, 0.64, 1)',
              width: 'calc(100% - 24px)',
              maxWidth: '380px',
            }}
          >
            <div style={{
              background: '#ffffff',
              border: isModoRetorno ? '1.5px solid #93c5fd' : '1px solid #e2e8f0',
              borderRadius: '14px',
              padding: '10px 10px',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.08), 0 4px 6px -4px rgba(0, 0, 0, 0.08)',
            }}>
              {/* Indicador pulsante */}
              <div style={{ position: 'relative', flexShrink: 0, display: 'flex', alignItems: 'center' }}>
                <div style={{
                  width: '9px', height: '9px',
                  borderRadius: '50%',
                  background: isModoRetorno ? '#2563eb' : '#22c55e',
                  boxShadow: isModoRetorno ? '0 0 6px #2563eb' : '0 0 6px #22c55e',
                  animation: 'pulseDot 1.5s ease-in-out infinite',
                }} />
              </div>

              {/* Info da entrega ou retorno */}
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: isModoRetorno ? '#2563eb' : '#22c55e', fontSize: '0.65rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.03em' }}>
                  {isModoRetorno ? 'RETORNANDO À BASE' : 'Em Rota'}
                </div>
                <div style={{
                  color: '#1e293b', fontSize: '0.78rem', fontWeight: 600,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'
                }}>
                  {isModoRetorno
                    ? destinoBase.nome
                    : (entregaEmTransporte.NomeCliente || entregaEmTransporte.NOMECLIENTE || `Pedido ${entregaEmTransporte.NumeroPedido}`)}
                </div>
              </div>

              {/* Botão de Janela Flutuante (PiP) compacto para 360px */}
              {(Capacitor.isNativePlatform() || (typeof window !== 'undefined' && (window as any).AndroidPip?.isPipSupported?.())) && (
                <button
                  id="btn-widget-pip"
                  onClick={() => ativarModoPiP()}
                  style={{
                    background: 'rgba(140, 44, 245, 0.12)',
                    border: '1px solid rgba(140, 44, 245, 0.3)',
                    borderRadius: '8px',
                    padding: '6px 8px',
                    color: '#8c2cf5',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    transition: 'all 0.15s ease',
                    flexShrink: 0,
                  }}
                  title="Minimizar para Janela Flutuante (PiP)"
                >
                  PiP
                </button>
              )}

              {/* Botão principal compacto: Finalizar Entrega ou Na Base */}
              <button
                id="btn-widget-voltar-app"
                disabled={isWidgetBusy}
                onClick={() => {
                  if (isModoRetorno) {
                    handleFinalizarRotaNaBase();
                  } else {
                    handleFinalizarEntrega(entregaEmTransporte);
                  }
                }}
                style={{
                  background: isWidgetBusy
                    ? '#94a3b8'
                    : isModoRetorno
                      ? '#10b981'
                      : '#8c2cf5',
                  border: 'none',
                  borderRadius: '8px',
                  padding: '6px 9px',
                  color: '#ffffff',
                  fontSize: '0.72rem',
                  fontWeight: 700,
                  cursor: isWidgetBusy ? 'wait' : 'pointer',
                  whiteSpace: 'nowrap',
                  boxShadow: isModoRetorno
                    ? '0 2px 4px rgba(16, 185, 129, 0.25)'
                    : '0 2px 4px rgba(140, 44, 245, 0.2)',
                  transition: 'all 0.15s ease',
                  flexShrink: 0,
                }}
              >
                {isWidgetBusy ? '...' : isModoRetorno ? 'Na Base' : 'Finalizar'}
              </button>

              {/* Fechar widget */}
              <button
                onClick={() => {
                  widgetDismissedRef.current = true;
                  setWidgetDismissed(true);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#94a3b8',
                  cursor: 'pointer',
                  padding: '4px',
                  fontSize: '0.9rem',
                  lineHeight: 1,
                  flexShrink: 0,
                }}
                title="Fechar Widget"
              >
                ✕
              </button>
            </div>
          </div>
        );
      })()}

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; }
          to   { opacity: 1; }
        }
        @keyframes slideUpFade {
          from { opacity: 0; transform: translateX(-50%) translateY(16px); }
          to   { opacity: 1; transform: translateX(-50%) translateY(0); }
        }
        @keyframes pulseDot {
          0%, 100% { opacity: 1; transform: scale(1); }
          50%       { opacity: 0.4; transform: scale(1.35); }
        }
        @keyframes scaleUp {
          from { transform: scale(0.85); opacity: 0; }
          to { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
}