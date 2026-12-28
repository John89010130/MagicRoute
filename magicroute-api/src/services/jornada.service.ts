/**
 * jornada.service.ts
 *
 * Serviço central de Controle de Jornada do Motorista (100% puro e testável).
 * Responsável por:
 *  - Grade semanal padrão e sanitização de horários
 *  - Relógio oficial do servidor no fuso horário configurado da empresa
 *  - Simulação do cronograma da carga com almoço (embutido ou movido manualmente)
 *    e virada de expediente (+20 min de deslocamento no próximo dia útil)
 *  - Validações server-side de início de entrega e encerramento de pausas
 */

import {
  calcularDistancia,
  estimarTempoViagemMinutos,
  parseHora,
} from './routing.service';

// ==========================================
// Tipos
// ==========================================

export type DiaSemanaKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';

export interface DiaJornadaConfig {
  ativo: boolean;
  inicio: string;       // HH:MM
  almocoInicio: string; // HH:MM ou ''
  almocoFim: string;    // HH:MM ou ''
  fim: string;          // HH:MM
}

export type GradeJornadaSemanal = Record<DiaSemanaKey, DiaJornadaConfig>;

export interface AgoraServidor {
  iso: string;
  dataISO: string;       // YYYY-MM-DD
  dataBR: string;        // DD/MM/YYYY
  diaSemana: number;     // 0=Domingo .. 6=Sábado
  horaMinutos: number;   // 0..1439
  segundosNoDia: number; // 0..86399
  horaFormatada: string; // HH:MM
  epochMs: number;
  fusoHorario: string;
}

export interface LoteJornadaFlags {
  permiteIniciarAntes: boolean;
  permiteFinalizarAlmocoAntes: boolean;
  permiteEntregarPosExpediente: boolean;
}

export interface AlmocoOverrideItem {
  modo: 'auto' | 'antes' | 'depois' | 'meio';
  numeroPedido?: string;
  sequencia?: number;
}

export type AlmocoOverridesMap = Record<string, AlmocoOverrideItem>;

export interface EntregaEntradaCronograma {
  numeroPedido: string;
  nrNotaFiscal: string;
  sequenciaOriginal?: number | null;
  nomeCliente?: string;
  endereco?: string;
  lat: number | null;
  lng: number | null;
  distanciaKm?: number | null;
  tempoViagemMin?: number | null;
  tempoAtendimentoMin?: number | null;
  horaRecebimentoInicio1?: string | null;
  horaRecebimentoFim1?: string | null;
  horaRecebimentoInicio2?: string | null;
  horaRecebimentoFim2?: string | null;
  statusEntrega?: string | null;
}

export interface PausaAlmocoEmbutida {
  inicio: string;
  fim: string;
  inicioMin: number;
  fimMin: number;
  duracaoMin: number;
  subNumero: string; // Ex: "2.1"
  diaIndex: number;
  modo: 'auto' | 'meio';
}

export interface EntregaCronogramaItem {
  ordem: number;
  numeroPedido: string;
  nrNotaFiscal: string;
  sequenciaOriginal?: number | null;
  nomeCliente?: string;
  diaIndex: number;
  dataPrevista: string;   // YYYY-MM-DD
  dataPrevistaBR: string; // DD/MM/YYYY
  horaSaidaTrecho: string;
  horaChegada: string;
  horaFim: string;
  distanciaKm: number;
  tempoViagemMin: number;
  tempoAtendimentoMin: number;
  pausaAlmocoEmbutida: PausaAlmocoEmbutida | null;
}

export type EventoLinhaDoTempo =
  | {
      tipo: 'ENTREGA';
      diaIndex: number;
      dataPrevista: string;
      dataPrevistaBR: string;
      ordem: number;
      entrega: EntregaCronogramaItem;
    }
  | {
      tipo: 'ALMOCO';
      diaIndex: number;
      dataPrevista: string;
      dataPrevistaBR: string;
      inicio: string;
      fim: string;
      duracaoMin: number;
      modo: 'auto' | 'antes' | 'depois';
      referenciaPedido?: string;
      referenciaSequencia?: number;
    }
  | {
      tipo: 'FIM_EXPEDIENTE';
      diaIndex: number;
      dataFim: string;
      dataFimBR: string;
      horaFimExpediente: string;
      proximaData: string;
      proximaDataBR: string;
      proximoInicioExpediente: string;
      horaRetomadaComDeslocamento: string;
      deslocamentoInicialMin: number;
    };

export interface ResultadoCronogramaJornada {
  itens: EntregaCronogramaItem[];
  entregasCronograma: EntregaCronogramaItem[];
  eventosLinhaDoTempo: EventoLinhaDoTempo[];
  distanciaTotalKm: number;
  distanciaEntregasKm: number;
  distanciaRetornoBaseKm: number;
  tempoRetornoBaseMin: number;
  horaSaidaInicial: string;
  horaFimPrevista: string;
  horaRetornoBasePrevista: string;
  dataInicial: string;
  dataFimPrevista: string;
  totalDias: number;
}

export interface ResultadoValidacaoOperacao {
  permitido: boolean;
  codigo?:
    | 'ANTES_DO_EXPEDIENTE'
    | 'POS_EXPEDIENTE'
    | 'DIA_SEM_EXPEDIENTE'
    | 'ALMOCO_EM_ANDAMENTO'
    | 'DESCANSO_EM_ANDAMENTO';
  mensagem?: string;
  liberadoEm?: string;
  liberadoAPartirDe?: string;
  segundosRestantes?: number;
  duracaoMinimaMinutos?: number;
  fimExpediente?: string;
}

export const DEFAULT_FUSO_HORARIO = 'America/Sao_Paulo';
export const FOLGA_INICIO_EXPEDIENTE_MIN = 2;
export const DESLOCAMENTO_PROXIMO_DIA_MIN = 20;

const DIAS_KEYS: DiaSemanaKey[] = ['0', '1', '2', '3', '4', '5', '6'];

// ==========================================
// Helpers de Hora e Data (UTC-safe)
// ==========================================

export function parseHHMM(val?: string | null): number | null {
  if (!val || typeof val !== 'string') return null;
  const trimmed = val.trim();
  const m = trimmed.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (isNaN(h) || isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function formatHHMM(totalMinutes: number): string {
  const safe = Math.round(totalMinutes);
  const norm = ((safe % 1440) + 1440) % 1440;
  const h = Math.floor(norm / 60);
  const m = norm % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseTempoPrevistoTextoMin(raw?: string | number | null): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number' && !isNaN(raw) && raw >= 0) return raw;
  const str = String(raw).trim().toLowerCase();
  if (!str) return null;

  // Ex: "1h 25m", "2h", "35 min", "40m"
  let total = 0;
  let matched = false;
  const mh = str.match(/(\d+)\s*h/);
  if (mh) {
    total += parseInt(mh[1], 10) * 60;
    matched = true;
  }
  const mm = str.match(/(\d+)\s*(?:min|m\b)/);
  if (mm) {
    total += parseInt(mm[1], 10);
    matched = true;
  }
  if (matched) return total;

  const num = Number(str.replace(',', '.'));
  return !isNaN(num) && num >= 0 ? num : null;
}

export function normalizarDataISOSegura(raw?: string | Date | null): string {
  if (!raw) {
    return obterAgoraServidor().dataISO;
  }
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const y = raw.getUTCFullYear();
    const m = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const d = String(raw.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const str = String(raw).trim();
  const mIso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mIso) {
    return `${mIso[1]}-${mIso[2].padStart(2, '0')}-${mIso[3].padStart(2, '0')}`;
  }
  const mBr = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mBr) {
    return `${mBr[3]}-${mBr[2].padStart(2, '0')}-${mBr[1].padStart(2, '0')}`;
  }
  return obterAgoraServidor().dataISO;
}

export function formatDataISOParaBR(dataISO: string): string {
  const m = String(dataISO || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dataISO;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function adicionarDiasDataISO(dataISO: string, dias: number): string {
  const m = dataISO.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dataISO;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + dias));
  const y = dt.getUTCFullYear();
  const mo = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function getDiaSemanaDeDataISO(dataISO: string): number {
  const m = dataISO.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 1;
  const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return dt.getUTCDay(); // 0=Dom .. 6=Sab
}

export function normalizarTextoComparacao(val?: string | null): string {
  return String(val || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isMotivoAlmoco(motivo?: string | null): boolean {
  const norm = normalizarTextoComparacao(motivo);
  return norm.includes('alimenta') || norm.includes('almo');
}

export function isMotivoDescanso(motivo?: string | null): boolean {
  const norm = normalizarTextoComparacao(motivo);
  return norm.includes('descanso');
}

// ==========================================
// Grade Semanal Padrão e Sanitização
// ==========================================

export function getDefaultGradeJornada(): GradeJornadaSemanal {
  return {
    '0': { ativo: false, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '18:00' },
    '1': { ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '18:00' },
    '2': { ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '18:00' },
    '3': { ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '18:00' },
    '4': { ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '18:00' },
    '5': { ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '18:00' },
    '6': { ativo: false, inicio: '08:00', almocoInicio: '', almocoFim: '', fim: '12:00' },
  };
}

export function sanitizarDiaJornada(
  rawDia: any,
  fallback: DiaJornadaConfig
): DiaJornadaConfig {
  if (!rawDia || typeof rawDia !== 'object') {
    return { ...fallback };
  }

  const ativo = Boolean(rawDia.ativo);
  let inicioMin = parseHHMM(rawDia.inicio);
  let fimMin = parseHHMM(rawDia.fim);

  if (inicioMin === null) inicioMin = parseHHMM(fallback.inicio) ?? 480;
  if (fimMin === null) fimMin = parseHHMM(fallback.fim) ?? 1080;

  if (fimMin <= inicioMin) {
    fimMin = Math.min(23 * 60 + 59, inicioMin + 60);
    if (fimMin <= inicioMin) {
      inicioMin = 480;
      fimMin = 1080;
    }
  }

  const rawAlmIni = String(rawDia.almocoInicio ?? '').trim();
  const rawAlmFim = String(rawDia.almocoFim ?? '').trim();
  let almocoInicio = '';
  let almocoFim = '';

  if (rawAlmIni && rawAlmFim) {
    const aIni = parseHHMM(rawAlmIni);
    const aFim = parseHHMM(rawAlmFim);
    // Só aceita almoço estritamente contido no intervalo do expediente [inicioMin, fimMin]
    if (aIni !== null && aFim !== null && aFim > aIni && aIni >= inicioMin && aFim <= fimMin) {
      almocoInicio = formatHHMM(aIni);
      almocoFim = formatHHMM(aFim);
    }
  }

  return {
    ativo,
    inicio: formatHHMM(inicioMin),
    almocoInicio,
    almocoFim,
    fim: formatHHMM(fimMin),
  };
}

export function sanitizarGradeJornada(raw: any): GradeJornadaSemanal {
  const defaults = getDefaultGradeJornada();
  let obj: any = raw;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return defaults;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return defaults;
    }
  }

  if (!obj || typeof obj !== 'object') {
    return defaults;
  }

  const result = {} as GradeJornadaSemanal;
  for (const k of DIAS_KEYS) {
    result[k] = sanitizarDiaJornada(obj[k], defaults[k]);
  }
  return result;
}

export function parseAlmocoOverrides(raw: any): AlmocoOverridesMap {
  if (!raw) return {};
  let obj: any = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return {};
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return {};
    }
  }
  if (!obj || typeof obj !== 'object') return {};

  const clean: AlmocoOverridesMap = {};
  for (const [k, v] of Object.entries(obj)) {
    const dayNum = Number(k);
    if (isNaN(dayNum) || dayNum < 0 || dayNum > 30) continue;
    if (!v || typeof v !== 'object') continue;
    const item = v as any;
    const modo = String(item.modo || 'auto').toLowerCase();
    if (!['auto', 'antes', 'depois', 'meio'].includes(modo)) continue;
    clean[String(dayNum)] = {
      modo: modo as AlmocoOverrideItem['modo'],
      numeroPedido: item.numeroPedido ? String(item.numeroPedido).trim() : undefined,
      sequencia:
        item.sequencia !== undefined && item.sequencia !== null && !isNaN(Number(item.sequencia))
          ? Number(item.sequencia)
          : undefined,
    };
  }
  return clean;
}

export function calcularDuracaoAlmocoMin(dia: DiaJornadaConfig): number {
  const ini = parseHHMM(dia.almocoInicio);
  const fim = parseHHMM(dia.almocoFim);
  if (ini === null || fim === null || fim <= ini) return 0;
  return fim - ini;
}

// ==========================================
// Relógio Oficial do Servidor (Fuso Configurado)
// ==========================================

export function sanitizarFusoHorario(fuso?: string | null): string {
  const candidate = String(fuso || '').trim() || DEFAULT_FUSO_HORARIO;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_FUSO_HORARIO;
  }
}

export function obterAgoraServidor(
  fusoHorario: string = DEFAULT_FUSO_HORARIO,
  referenceDate?: Date
): AgoraServidor {
  const tz = sanitizarFusoHorario(fusoHorario);
  const now = referenceDate ? new Date(referenceDate.getTime()) : new Date();

  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(now);
  const getPart = (type: string) => parts.find((p) => p.type === type)?.value || '00';

  const year = getPart('year');
  const month = getPart('month');
  const day = getPart('day');
  const hour = parseInt(getPart('hour'), 10) % 24;
  const minute = parseInt(getPart('minute'), 10);
  const second = parseInt(getPart('second'), 10);

  const dataISO = `${year}-${month}-${day}`;
  const dataBR = `${day}/${month}/${year}`;
  const diaSemana = getDiaSemanaDeDataISO(dataISO);
  const horaMinutos = hour * 60 + minute;
  const segundosNoDia = horaMinutos * 60 + second;
  const horaFormatada = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

  return {
    iso: now.toISOString(),
    dataISO,
    dataBR,
    diaSemana,
    horaMinutos,
    segundosNoDia,
    horaFormatada,
    epochMs: now.getTime(),
    fusoHorario: tz,
  };
}

// ==========================================
// Próximo Dia Trabalhado
// ==========================================

export interface ProximoDiaTrabalhado {
  dataISO: string;
  dataBR: string;
  diaSemana: number;
  config: DiaJornadaConfig;
  diasAvancados: number;
}

export function encontrarProximoDiaTrabalhado(
  grade: GradeJornadaSemanal,
  dataAtualISO: string,
  incluirAtual: boolean = false
): ProximoDiaTrabalhado {
  const baseISO = normalizarDataISOSegura(dataAtualISO);
  const startOffset = incluirAtual ? 0 : 1;

  for (let offset = startOffset; offset <= 14; offset++) {
    const candidateISO = adicionarDiasDataISO(baseISO, offset);
    const dow = getDiaSemanaDeDataISO(candidateISO);
    const cfg = grade[String(dow) as DiaSemanaKey];
    if (cfg && cfg.ativo) {
      return {
        dataISO: candidateISO,
        dataBR: formatDataISOParaBR(candidateISO),
        diaSemana: dow,
        config: cfg,
        diasAvancados: offset,
      };
    }
  }

  // Fallback de segurança caso nenhum dia esteja ativo na grade
  const fallbackISO = adicionarDiasDataISO(baseISO, incluirAtual ? 0 : 1);
  const dow = getDiaSemanaDeDataISO(fallbackISO);
  const fallbackCfg = grade[String(dow) as DiaSemanaKey] || getDefaultGradeJornada()['1'];
  return {
    dataISO: fallbackISO,
    dataBR: formatDataISOParaBR(fallbackISO),
    diaSemana: dow,
    config: fallbackCfg,
    diasAvancados: incluirAtual ? 0 : 1,
  };
}

// ==========================================
// Simulador de Cronograma com Jornada
// ==========================================

export interface CalcularCronogramaParams {
  entregas: EntregaEntradaCronograma[];
  origem: { lat: number | null; lng: number | null };
  destinoFinal?: { lat: number | null; lng: number | null } | null;
  dataInicialISO: string;
  gradeJornada: GradeJornadaSemanal;
  permiteEntregarPosExpediente: boolean;
  permiteIniciarAntes?: boolean;
  tempoAtendimentoPadraoMin?: number;
  almocoOverrides?: AlmocoOverridesMap | Record<number, AlmocoOverrideItem>;
  horaSaidaManualMin?: number | null;
}

function aplicarJanelaRecebimento(
  chegadaMin: number,
  ent: EntregaEntradaCronograma
): number {
  const i1 = parseHora(ent.horaRecebimentoInicio1);
  const f1 = parseHora(ent.horaRecebimentoFim1);
  const i2 = parseHora(ent.horaRecebimentoInicio2);
  const f2 = parseHora(ent.horaRecebimentoFim2);

  const hasW1 = i1 !== null && f1 !== null;
  const hasW2 = i2 !== null && f2 !== null;

  if (hasW1 && hasW2) {
    if (chegadaMin < i1!) return i1!;
    if (chegadaMin > f1! && chegadaMin < i2!) return i2!;
    return chegadaMin;
  }
  if (hasW1 && chegadaMin < i1!) return i1!;
  if (hasW2 && chegadaMin < i2!) return i2!;
  return chegadaMin;
}

function isOverrideMatchEntrega(
  override: AlmocoOverrideItem | undefined,
  ent: EntregaEntradaCronograma,
  ordem: number
): boolean {
  if (!override) return false;
  if (override.numeroPedido && String(override.numeroPedido).trim() !== '') {
    return String(override.numeroPedido).trim() === String(ent.numeroPedido || '').trim();
  }
  if (override.sequencia !== undefined && override.sequencia !== null) {
    return Number(override.sequencia) === ordem;
  }
  return false;
}

function isCoordValida(lat?: number | null, lng?: number | null): boolean {
  return (
    lat !== null &&
    lat !== undefined &&
    lng !== null &&
    lng !== undefined &&
    !isNaN(lat) &&
    !isNaN(lng) &&
    !(lat === 0 && lng === 0)
  );
}

export function calcularCronogramaComJornada(
  params: CalcularCronogramaParams
): ResultadoCronogramaJornada {
  const {
    entregas,
    origem,
    destinoFinal,
    gradeJornada,
    permiteEntregarPosExpediente,
    permiteIniciarAntes = false,
    horaSaidaManualMin = null,
  } = params;

  const tempoAtendimentoPadrao =
    params.tempoAtendimentoPadraoMin !== undefined && !isNaN(params.tempoAtendimentoPadraoMin)
      ? Math.max(0, Number(params.tempoAtendimentoPadraoMin))
      : 5;

  const overrides: AlmocoOverridesMap = {};
  if (params.almocoOverrides) {
    for (const [k, v] of Object.entries(params.almocoOverrides)) {
      if (v) overrides[String(k)] = v;
    }
  }

  const dataBaseISO = normalizarDataISOSegura(params.dataInicialISO);
  const dowInicial = getDiaSemanaDeDataISO(dataBaseISO);
  const cfgInicial = gradeJornada[String(dowInicial) as DiaSemanaKey];

  let dataAtualISO = dataBaseISO;
  let diaConfig: DiaJornadaConfig = cfgInicial;
  let avancouDiaInicialInativo = false;

  if (!cfgInicial?.ativo && !permiteEntregarPosExpediente) {
    const prox = encontrarProximoDiaTrabalhado(gradeJornada, dataBaseISO, false);
    dataAtualISO = prox.dataISO;
    diaConfig = prox.config;
    avancouDiaInicialInativo = true;
  }

  const dataInicioSimulacaoISO = dataAtualISO;

  const inicioJornadaDia0Min = parseHHMM(diaConfig?.inicio) ?? 480;
  const inicioDia0Min =
    !avancouDiaInicialInativo && horaSaidaManualMin !== null && !isNaN(horaSaidaManualMin)
      ? (() => {
          const manualClamp = Math.max(0, Math.min(1439, Math.round(horaSaidaManualMin)));
          // Se não permite iniciar antes do expediente, a saída nunca começa antes do início da jornada
          return permiteIniciarAntes ? manualClamp : Math.max(manualClamp, inicioJornadaDia0Min);
        })()
      : inicioJornadaDia0Min;

  const horaSaidaInicial = formatHHMM(inicioDia0Min);

  if (!entregas || entregas.length === 0) {
    return {
      itens: [],
      entregasCronograma: [],
      eventosLinhaDoTempo: [],
      distanciaTotalKm: 0,
      distanciaEntregasKm: 0,
      distanciaRetornoBaseKm: 0,
      tempoRetornoBaseMin: 0,
      horaSaidaInicial,
      horaFimPrevista: horaSaidaInicial,
      horaRetornoBasePrevista: horaSaidaInicial,
      dataInicial: dataAtualISO,
      dataFimPrevista: dataAtualISO,
      totalDias: 1,
    };
  }

  // 1. Pré-calcular distâncias e tempos de viagem de cada perna (INVARIANTE ao almoço!)
  const origemValida = isCoordValida(origem.lat, origem.lng)
    ? { lat: Number(origem.lat), lng: Number(origem.lng) }
    : (() => {
        const primeiraComCoord = entregas.find((e) => isCoordValida(e.lat, e.lng));
        return primeiraComCoord
          ? { lat: Number(primeiraComCoord.lat), lng: Number(primeiraComCoord.lng) }
          : null;
      })();

  const destinoValido =
    destinoFinal && isCoordValida(destinoFinal.lat, destinoFinal.lng)
      ? { lat: Number(destinoFinal.lat), lng: Number(destinoFinal.lng) }
      : origemValida;

  let cursorCoord = origemValida;
  const pernas: Array<{ distanciaKm: number; tempoViagemMin: number }> = [];
  let distanciaEntregasKm = 0;

  for (const ent of entregas) {
    let distKm: number | null =
      ent.distanciaKm !== null && ent.distanciaKm !== undefined && !isNaN(Number(ent.distanciaKm)) && Number(ent.distanciaKm) >= 0
        ? Number(ent.distanciaKm)
        : null;
    let tempoMin: number | null =
      ent.tempoViagemMin !== null && ent.tempoViagemMin !== undefined && !isNaN(Number(ent.tempoViagemMin)) && Number(ent.tempoViagemMin) >= 0
        ? Number(ent.tempoViagemMin)
        : null;

    if (isCoordValida(ent.lat, ent.lng)) {
      const destPt = { lat: Number(ent.lat), lng: Number(ent.lng) };
      if (cursorCoord) {
        const dLinhaReta = calcularDistancia(cursorCoord, destPt);
        const circuity = dLinhaReta > 15 ? 1.2 : 1.3;
        if (distKm === null) {
          distKm = dLinhaReta < 0.05 ? 0 : Number((dLinhaReta * circuity).toFixed(2));
        }
        if (tempoMin === null) {
          tempoMin = dLinhaReta < 0.05 ? 0 : Math.max(2, Math.round(estimarTempoViagemMinutos(dLinhaReta)));
        }
      }
      cursorCoord = destPt;
    }

    const finalDist = Number((distKm ?? 0).toFixed(2));
    const finalTempo = Math.max(0, Math.round(tempoMin ?? 0));
    pernas.push({ distanciaKm: finalDist, tempoViagemMin: finalTempo });
    distanciaEntregasKm += finalDist;
  }

  let distanciaRetornoBaseKm = 0;
  let tempoRetornoBaseMin = 0;
  if (cursorCoord && destinoValido) {
    const dRet = calcularDistancia(cursorCoord, destinoValido);
    if (dRet >= 0.05) {
      const circuity = dRet > 15 ? 1.2 : 1.3;
      distanciaRetornoBaseKm = Number((dRet * circuity).toFixed(2));
      tempoRetornoBaseMin = Math.max(2, Math.round(estimarTempoViagemMinutos(dRet)));
    }
  }
  const distanciaTotalKm = Number((distanciaEntregasKm + distanciaRetornoBaseKm).toFixed(2));

  // 2. Simulação temporal dia a dia (com fallback seguro caso override manual não dê match no dia)
  const itens: EntregaCronogramaItem[] = [];
  const eventosLinhaDoTempo: EventoLinhaDoTempo[] = [];

  const simularUmDia = (
    startIdx: number,
    diaIdx: number,
    dataDiaISO: string,
    cfgDia: DiaJornadaConfig,
    relogioInicial: number,
    overrideAtivo: AlmocoOverrideItem | undefined
  ) => {
    const dayItens: EntregaCronogramaItem[] = [];
    const dayEventos: EventoLinhaDoTempo[] = [];
    const fimExpedienteMin = parseHHMM(cfgDia.fim) ?? 1080;
    const almocoInicioMin = parseHHMM(cfgDia.almocoInicio);
    const duracaoAlmocoMin = calcularDuracaoAlmocoMin(cfgDia);
    const temOverrideManualNoDia =
      Boolean(overrideAtivo) && (overrideAtivo!.modo === 'antes' || overrideAtivo!.modo === 'depois');

    let relogio: number = relogioInicial;
    let almocoFeito: boolean = false;
    let entregasNoDia: number = 0;
    let idx: number = startIdx;
    let estourouExpediente: boolean = false;

    while (idx < entregas.length) {
      const ent = entregas[idx];
      const ordem = idx + 1;
      const perna = pernas[idx];
      const tempoAtend =
        ent.tempoAtendimentoMin !== null &&
        ent.tempoAtendimentoMin !== undefined &&
        !isNaN(Number(ent.tempoAtendimentoMin))
          ? Math.max(0, Number(ent.tempoAtendimentoMin))
          : tempoAtendimentoPadrao;

      let tempRelogio: number = relogio;
      let tempAlmocoFeito: boolean = almocoFeito;
      let eventoAlmocoAntes: Extract<EventoLinhaDoTempo, { tipo: 'ALMOCO' }> | null = null;
      let pausaEmbutida: PausaAlmocoEmbutida | null = null;

      // A) Override manual "antes" desta entrega
      if (
        !tempAlmocoFeito &&
        duracaoAlmocoMin > 0 &&
        overrideAtivo?.modo === 'antes' &&
        isOverrideMatchEntrega(overrideAtivo, ent, ordem)
      ) {
        eventoAlmocoAntes = {
          tipo: 'ALMOCO',
          diaIndex: diaIdx,
          dataPrevista: dataDiaISO,
          dataPrevistaBR: formatDataISOParaBR(dataDiaISO),
          inicio: formatHHMM(tempRelogio),
          fim: formatHHMM(tempRelogio + duracaoAlmocoMin),
          duracaoMin: duracaoAlmocoMin,
          modo: 'antes',
          referenciaPedido: ent.numeroPedido,
          referenciaSequencia: ordem,
        };
        tempRelogio += duracaoAlmocoMin;
        tempAlmocoFeito = true;
      }

      // B) Almoço automático caso já tenha atingido almocoInicio antes mesmo de sair para esta entrega
      if (
        !tempAlmocoFeito &&
        duracaoAlmocoMin > 0 &&
        !temOverrideManualNoDia &&
        almocoInicioMin !== null &&
        tempRelogio >= almocoInicioMin
      ) {
        eventoAlmocoAntes = {
          tipo: 'ALMOCO',
          diaIndex: diaIdx,
          dataPrevista: dataDiaISO,
          dataPrevistaBR: formatDataISOParaBR(dataDiaISO),
          inicio: formatHHMM(tempRelogio),
          fim: formatHHMM(tempRelogio + duracaoAlmocoMin),
          duracaoMin: duracaoAlmocoMin,
          modo: 'auto',
          referenciaPedido: ent.numeroPedido,
          referenciaSequencia: ordem,
        };
        tempRelogio += duracaoAlmocoMin;
        tempAlmocoFeito = true;
      }

      const horaSaidaTrechoMin = tempRelogio;
      const chegadaViagemMin = horaSaidaTrechoMin + perna.tempoViagemMin;
      const chegadaComJanelaBase = aplicarJanelaRecebimento(chegadaViagemMin, ent);
      let chegadaMin = chegadaComJanelaBase;
      let fimMin = chegadaMin + tempoAtend;

      // C) Almoço caindo NO MEIO do percurso, espera de janela ou atendimento da entrega (auto ou override 'meio')
      const forcarMeio =
        overrideAtivo?.modo === 'meio' && isOverrideMatchEntrega(overrideAtivo, ent, ordem);
      const cruzaAlmocoAuto =
        !temOverrideManualNoDia &&
        almocoInicioMin !== null &&
        horaSaidaTrechoMin < almocoInicioMin &&
        fimMin > almocoInicioMin;

      if (!tempAlmocoFeito && duracaoAlmocoMin > 0 && (forcarMeio || cruzaAlmocoAuto)) {
        const inicioPausa =
          almocoInicioMin !== null && horaSaidaTrechoMin < almocoInicioMin && fimMin > almocoInicioMin
            ? almocoInicioMin
            : Math.round((horaSaidaTrechoMin + fimMin) / 2);

        const fimPausa = inicioPausa + duracaoAlmocoMin;

        if (chegadaViagemMin > inicioPausa) {
          // Almoço caiu durante o deslocamento: soma duração do almoço à viagem e depois aplica janela de recebimento
          const chegadaViagemPosAlmoco = chegadaViagemMin + duracaoAlmocoMin;
          chegadaMin = aplicarJanelaRecebimento(chegadaViagemPosAlmoco, ent);
          fimMin = chegadaMin + tempoAtend;
        } else if (chegadaComJanelaBase >= fimPausa) {
          // Motorista chegou antes do almoço e está aguardando janela que abre após o fim do almoço:
          // o almoço cabe integralmente na espera ociosa (NÃO soma +60 min extras!)
          chegadaMin = chegadaComJanelaBase;
          fimMin = chegadaMin + tempoAtend;
        } else if (chegadaComJanelaBase > inicioPausa && chegadaComJanelaBase < fimPausa) {
          // Janela abre durante o almoço -> inicia atendimento logo após o fim do almoço
          chegadaMin = fimPausa;
          fimMin = chegadaMin + tempoAtend;
        } else {
          // Chegou e iniciou atendimento antes do almoço, cruzando o almoço durante o atendimento
          chegadaMin = chegadaComJanelaBase;
          fimMin = chegadaMin + tempoAtend + duracaoAlmocoMin;
        }

        pausaEmbutida = {
          inicio: formatHHMM(inicioPausa),
          fim: formatHHMM(fimPausa),
          inicioMin: inicioPausa,
          fimMin: fimPausa,
          duracaoMin: duracaoAlmocoMin,
          subNumero: `${ordem}.1`,
          diaIndex: diaIdx,
          modo: forcarMeio ? 'meio' : 'auto',
        };
        tempAlmocoFeito = true;
      }

      // D) Verificação de Fim de Expediente (apenas se permiteEntregarPosExpediente === false)
      // Proteção anti-loop: se entregasNoDia === 0, permite executar a 1ª entrega do dia mesmo que ultrapasse o fim.
      if (
        !permiteEntregarPosExpediente &&
        entregasNoDia > 0 &&
        (horaSaidaTrechoMin >= fimExpedienteMin || fimMin > fimExpedienteMin)
      ) {
        estourouExpediente = true;
        break;
      }

      if (eventoAlmocoAntes) {
        dayEventos.push(eventoAlmocoAntes);
      }

      const diasExtrasChegada = Math.floor(chegadaMin / 1440);
      const dataChegadaISO =
        diasExtrasChegada > 0 ? adicionarDiasDataISO(dataDiaISO, diasExtrasChegada) : dataDiaISO;

      const itemCronograma: EntregaCronogramaItem = {
        ordem,
        numeroPedido: ent.numeroPedido,
        nrNotaFiscal: ent.nrNotaFiscal,
        sequenciaOriginal: ent.sequenciaOriginal ?? null,
        nomeCliente: ent.nomeCliente,
        diaIndex: diaIdx,
        dataPrevista: dataChegadaISO,
        dataPrevistaBR: formatDataISOParaBR(dataChegadaISO),
        horaSaidaTrecho: formatHHMM(horaSaidaTrechoMin),
        horaChegada: formatHHMM(chegadaMin),
        horaFim: formatHHMM(fimMin),
        distanciaKm: perna.distanciaKm,
        tempoViagemMin: perna.tempoViagemMin,
        tempoAtendimentoMin: tempoAtend,
        pausaAlmocoEmbutida: pausaEmbutida,
      };

      dayItens.push(itemCronograma);
      dayEventos.push({
        tipo: 'ENTREGA',
        diaIndex: diaIdx,
        dataPrevista: dataChegadaISO,
        dataPrevistaBR: formatDataISOParaBR(dataChegadaISO),
        ordem,
        entrega: itemCronograma,
      });

      relogio = fimMin;
      almocoFeito = tempAlmocoFeito;
      entregasNoDia += 1;

      // E) Override manual "depois" desta entrega
      if (
        !almocoFeito &&
        duracaoAlmocoMin > 0 &&
        overrideAtivo?.modo === 'depois' &&
        isOverrideMatchEntrega(overrideAtivo, ent, ordem)
      ) {
        dayEventos.push({
          tipo: 'ALMOCO',
          diaIndex: diaIdx,
          dataPrevista: dataDiaISO,
          dataPrevistaBR: formatDataISOParaBR(dataDiaISO),
          inicio: formatHHMM(relogio),
          fim: formatHHMM(relogio + duracaoAlmocoMin),
          duracaoMin: duracaoAlmocoMin,
          modo: 'depois',
          referenciaPedido: ent.numeroPedido,
          referenciaSequencia: ordem,
        });
        relogio += duracaoAlmocoMin;
        almocoFeito = true;
      }

      idx += 1;
    }

    return {
      dayItens,
      dayEventos,
      nextIdx: idx,
      relogioFinal: relogio,
      almocoFeito,
      estourouExpediente,
      fimExpedienteMin,
      almocoInicioMin,
      duracaoAlmocoMin,
    };
  };

  let diaIndex: number = 0;
  let relogioMin: number = inicioDia0Min;
  let cursorEntrega: number = 0;

  while (cursorEntrega < entregas.length) {
    const overrideDia = overrides[String(diaIndex)];
    let sim = simularUmDia(cursorEntrega, diaIndex, dataAtualISO, diaConfig, relogioMin, overrideDia);

    // Fallback de segurança (CRÍTICO-1): se havia override manual no dia mas ele não deu match em nenhuma entrega do dia
    // (ex.: pedido foi movido para outro dia ou removido), re-simula o dia em modo automático para o almoço nunca sumir!
    if (
      overrideDia &&
      (overrideDia.modo === 'antes' || overrideDia.modo === 'depois' || overrideDia.modo === 'meio') &&
      !sim.almocoFeito &&
      sim.duracaoAlmocoMin > 0 &&
      sim.almocoInicioMin !== null &&
      sim.relogioFinal > sim.almocoInicioMin
    ) {
      sim = simularUmDia(cursorEntrega, diaIndex, dataAtualISO, diaConfig, relogioMin, undefined);
    }

    itens.push(...sim.dayItens);
    eventosLinhaDoTempo.push(...sim.dayEventos);
    relogioMin = sim.relogioFinal;
    cursorEntrega = sim.nextIdx;

    if (sim.estourouExpediente && cursorEntrega < entregas.length) {
      const diasExtrasRelogio = Math.floor(relogioMin / 1440);
      const dataBaseFimDia =
        diasExtrasRelogio > 0 ? adicionarDiasDataISO(dataAtualISO, diasExtrasRelogio) : dataAtualISO;
      const prox = encontrarProximoDiaTrabalhado(gradeJornada, dataBaseFimDia, false);
      const proxInicioMin = parseHHMM(prox.config.inicio) ?? 480;
      const retomadaMin = proxInicioMin + DESLOCAMENTO_PROXIMO_DIA_MIN;

      eventosLinhaDoTempo.push({
        tipo: 'FIM_EXPEDIENTE',
        diaIndex,
        dataFim: dataBaseFimDia,
        dataFimBR: formatDataISOParaBR(dataBaseFimDia),
        horaFimExpediente: formatHHMM(sim.fimExpedienteMin),
        proximaData: prox.dataISO,
        proximaDataBR: prox.dataBR,
        proximoInicioExpediente: formatHHMM(proxInicioMin),
        horaRetomadaComDeslocamento: formatHHMM(retomadaMin),
        deslocamentoInicialMin: DESLOCAMENTO_PROXIMO_DIA_MIN,
      });

      diaIndex += 1;
      dataAtualISO = prox.dataISO;
      diaConfig = prox.config;
      relogioMin = retomadaMin;
    }
  }

  const horaFimPrevista = formatHHMM(relogioMin);
  const retornoTotalMin = relogioMin + tempoRetornoBaseMin;
  const diasExtrasFinal = Math.floor(retornoTotalMin / 1440);
  const dataFimFinalISO =
    diasExtrasFinal > 0 ? adicionarDiasDataISO(dataAtualISO, diasExtrasFinal) : dataAtualISO;
  const horaRetornoBasePrevista = formatHHMM(retornoTotalMin);

  return {
    itens,
    entregasCronograma: itens,
    eventosLinhaDoTempo,
    distanciaTotalKm,
    distanciaEntregasKm: Number(distanciaEntregasKm.toFixed(2)),
    distanciaRetornoBaseKm,
    tempoRetornoBaseMin: Math.max(0, Math.round(tempoRetornoBaseMin)),
    horaSaidaInicial,
    horaFimPrevista,
    horaRetornoBasePrevista,
    dataInicial: dataInicioSimulacaoISO,
    dataFimPrevista: dataFimFinalISO,
    totalDias: diaIndex + 1,
  };
}

// ==========================================
// Validadores Server-Side (Motorista)
// ==========================================

export interface ValidarInicioEntregaParams {
  grade: GradeJornadaSemanal;
  loteConfig: LoteJornadaFlags;
  agoraServidor: AgoraServidor;
  jaTeveOutraCargaHojeNoExpediente?: boolean;
  temPausaDescansoAberta?: boolean;
  pausaDescansoDataISO?: string | null;
  pausaAlmocoAberta?: {
    motivo: string;
    duracaoMinimaMinutos?: number | null;
    segundosDecorridos: number;
  } | null;
}

export function validarInicioEntrega(
  params: ValidarInicioEntregaParams
): ResultadoValidacaoOperacao {
  const {
    grade,
    loteConfig,
    agoraServidor,
    temPausaDescansoAberta,
    pausaDescansoDataISO,
    pausaAlmocoAberta,
  } = params;

  // 0. Se houver pausa de almoço obrigatória aberta, bloqueia início de entrega até cumprir o tempo mínimo
  if (pausaAlmocoAberta) {
    const valAlm = validarFinalizarPausa({
      motivo: pausaAlmocoAberta.motivo,
      duracaoMinimaMinutos: pausaAlmocoAberta.duracaoMinimaMinutos,
      segundosDecorridos: pausaAlmocoAberta.segundosDecorridos,
      grade,
      loteConfig,
      agoraServidor,
    });
    if (!valAlm.permitido) {
      return valAlm;
    }
  }

  const diaAtual = grade[String(agoraServidor.diaSemana) as DiaSemanaKey];

  if (!diaAtual || !diaAtual.ativo) {
    if (loteConfig.permiteIniciarAntes || loteConfig.permiteEntregarPosExpediente) {
      return { permitido: true };
    }
    const prox = encontrarProximoDiaTrabalhado(grade, agoraServidor.dataISO, false);
    return {
      permitido: false,
      codigo: temPausaDescansoAberta ? 'DESCANSO_EM_ANDAMENTO' : 'DIA_SEM_EXPEDIENTE',
      mensagem: `Hoje não há expediente cadastrado na sua jornada. Próximo expediente previsto: ${prox.dataBR} às ${prox.config.inicio}.`,
      liberadoEm: `${prox.dataBR} às ${prox.config.inicio}`,
    };
  }

  const inicioMin = parseHHMM(diaAtual.inicio) ?? 480;
  const fimMin = parseHHMM(diaAtual.fim) ?? 1080;
  const inicioLiberadoMin = Math.max(0, inicioMin - FOLGA_INICIO_EXPEDIENTE_MIN);

  // 1. Antes do início do expediente (com folga de 2 minutos)
  if (agoraServidor.horaMinutos < inicioLiberadoMin) {
    if (loteConfig.permiteIniciarAntes) {
      return { permitido: true };
    }
    const liberadoSecNoDia = inicioLiberadoMin * 60;
    const segundosRestantes = Math.max(1, liberadoSecNoDia - agoraServidor.segundosNoDia);
    const isDescansoDiaAnterior = Boolean(
      temPausaDescansoAberta && (!pausaDescansoDataISO || pausaDescansoDataISO <= agoraServidor.dataISO)
    );
    return {
      permitido: false,
      codigo: isDescansoDiaAnterior ? 'DESCANSO_EM_ANDAMENTO' : 'ANTES_DO_EXPEDIENTE',
      mensagem: `Seu expediente inicia às ${diaAtual.inicio} (liberação a partir de ${formatHHMM(inicioLiberadoMin)}). Aguarde o horário ou solicite liberação ao gestor.`,
      liberadoEm: diaAtual.inicio,
      liberadoAPartirDe: formatHHMM(inicioLiberadoMin),
      segundosRestantes,
    };
  }

  // 2. Após o fim do expediente
  if (agoraServidor.horaMinutos >= fimMin) {
    if (loteConfig.permiteEntregarPosExpediente) {
      return { permitido: true };
    }
    return {
      permitido: false,
      codigo: temPausaDescansoAberta ? 'DESCANSO_EM_ANDAMENTO' : 'POS_EXPEDIENTE',
      mensagem: `Fim do expediente atingido (${diaAtual.fim}). Não é permitido iniciar novas entregas fora do expediente. Finalize entregas em andamento ou pause para descanso.`,
      fimExpediente: diaAtual.fim,
    };
  }

  // Dentro do horário do expediente (vale inclusive para 2ª carga do mesmo dia)
  return { permitido: true };
}

export interface ValidarFinalizarPausaParams {
  motivo: string;
  destinoDescanso?: string | null;
  duracaoMinimaMinutos?: number | null;
  segundosDecorridos: number;
  dataInicioISO?: string | null;
  grade: GradeJornadaSemanal;
  loteConfig: LoteJornadaFlags;
  agoraServidor: AgoraServidor;
}

export function validarFinalizarPausa(
  params: ValidarFinalizarPausaParams
): ResultadoValidacaoOperacao {
  const {
    motivo,
    destinoDescanso,
    duracaoMinimaMinutos,
    segundosDecorridos,
    dataInicioISO,
    grade,
    loteConfig,
    agoraServidor,
  } = params;

  const diaAtual = grade[String(agoraServidor.diaSemana) as DiaSemanaKey];

  // 1. Pausa de Almoço / Alimentação
  if (isMotivoAlmoco(motivo)) {
    if (loteConfig.permiteFinalizarAlmocoAntes) {
      return { permitido: true };
    }
    const duracaoPadraoDia = diaAtual ? calcularDuracaoAlmocoMin(diaAtual) : 60;
    const duracaoMin =
      duracaoMinimaMinutos && duracaoMinimaMinutos > 0
        ? duracaoMinimaMinutos
        : duracaoPadraoDia > 0
          ? duracaoPadraoDia
          : 60;
    const duracaoSeg = duracaoMin * 60;
    const decorridos = Math.max(0, Math.floor(segundosDecorridos));

    if (decorridos < duracaoSeg) {
      const segundosRestantes = Math.max(1, duracaoSeg - decorridos);
      return {
        permitido: false,
        codigo: 'ALMOCO_EM_ANDAMENTO',
        mensagem: `Pausa de almoço em andamento. O tempo mínimo obrigatório de ${duracaoMin} minutos ainda não foi cumprido.`,
        duracaoMinimaMinutos: duracaoMin,
        segundosRestantes,
      };
    }
    return { permitido: true };
  }

  // 2. Pausa de Descanso Pós-Expediente (aplica trava se DestinoDescanso preenchido OU se fora do expediente, evitando burla sem DestinoDescanso)
  if (isMotivoDescanso(motivo)) {
    const validacaoExpediente = validarInicioEntrega({
      grade,
      loteConfig,
      agoraServidor,
      temPausaDescansoAberta: true,
      pausaDescansoDataISO: dataInicioISO,
    });
    if (!validacaoExpediente.permitido) {
      return {
        permitido: false,
        codigo: 'DESCANSO_EM_ANDAMENTO',
        mensagem:
          validacaoExpediente.mensagem ||
          'Descanso pós-expediente em andamento. Aguarde o início do próximo expediente.',
        liberadoEm: validacaoExpediente.liberadoEm,
        liberadoAPartirDe: validacaoExpediente.liberadoAPartirDe,
        segundosRestantes: validacaoExpediente.segundosRestantes,
        fimExpediente: validacaoExpediente.fimExpediente,
      };
    }
  }

  return { permitido: true };
}
