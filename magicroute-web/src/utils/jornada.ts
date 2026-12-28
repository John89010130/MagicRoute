/**
 * jornada.ts (Frontend)
 *
 * Tipos, constantes e helpers espelho para o Controle de Jornada do Motorista.
 */

export type DiaSemanaKey = '0' | '1' | '2' | '3' | '4' | '5' | '6';

export interface DiaJornadaConfig {
  ativo: boolean;
  inicio: string;
  almocoInicio: string;
  almocoFim: string;
  fim: string;
}

export type GradeJornadaSemanal = Record<DiaSemanaKey, DiaJornadaConfig>;

export interface AlmocoOverrideItem {
  modo: 'auto' | 'antes' | 'depois' | 'meio';
  numeroPedido?: string;
  sequencia?: number;
}

export type AlmocoOverridesMap = Record<string, AlmocoOverrideItem>;

export interface PausaAlmocoEmbutida {
  inicio: string;
  fim: string;
  inicioMin: number;
  fimMin: number;
  duracaoMin: number;
  subNumero: string;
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
  dataPrevista: string;
  dataPrevistaBR: string;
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
  tempoRetornoBaseMin?: number;
  horaSaidaInicial: string;
  horaFimPrevista: string;
  horaRetornoBasePrevista: string;
  dataInicial: string;
  dataFimPrevista: string;
  totalDias: number;
}

export interface ServidorAgoraInfo {
  iso: string;
  dataISO: string;
  dataBR: string;
  diaSemana: number;
  horaMinutos: number;
  segundosNoDia: number;
  horaFormatada: string;
  epochMs: number;
  fusoHorario: string;
}

export interface JornadaMotoristaInfo {
  grade: GradeJornadaSemanal;
  personalizada: boolean;
  fusoHorario: string;
  hoje: {
    dataISO: string;
    dataBR: string;
    diaSemana: number;
    ativo: boolean;
    inicio: string;
    almocoInicio: string;
    almocoFim: string;
    fim: string;
    duracaoAlmocoMin: number;
  };
  proximoDiaUtil: {
    dataISO: string;
    dataBR: string;
    diaSemana: number;
    inicio: string;
    fim: string;
  };
  residencia: {
    temResidencia: boolean;
    endereco: string;
    lat: number | null;
    lng: number | null;
  };
  base: {
    nome: string;
    endereco: string;
    lat: number | null;
    lng: number | null;
  };
}

export const DIAS_SEMANA_ORDEM: Array<{ key: DiaSemanaKey; label: string; curto: string }> = [
  { key: '1', label: 'Segunda-feira', curto: 'Seg' },
  { key: '2', label: 'Terça-feira', curto: 'Ter' },
  { key: '3', label: 'Quarta-feira', curto: 'Qua' },
  { key: '4', label: 'Quinta-feira', curto: 'Qui' },
  { key: '5', label: 'Sexta-feira', curto: 'Sex' },
  { key: '6', label: 'Sábado', curto: 'Sáb' },
  { key: '0', label: 'Domingo', curto: 'Dom' },
];

export const FUSOS_BRASIL = [
  { value: 'America/Sao_Paulo', label: 'Brasília / São Paulo (UTC-3)' },
  { value: 'America/Manaus', label: 'Manaus / Amazonas (UTC-4)' },
  { value: 'America/Cuiaba', label: 'Cuiabá / Mato Grosso (UTC-4)' },
  { value: 'America/Fortaleza', label: 'Fortaleza / Nordeste (UTC-3)' },
  { value: 'America/Belem', label: 'Belém / Pará (UTC-3)' },
  { value: 'America/Rio_Branco', label: 'Rio Branco / Acre (UTC-5)' },
];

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

export function normalizarGradeJornada(raw: any): GradeJornadaSemanal {
  const defaults = getDefaultGradeJornada();
  let parsed = raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return defaults;
    }
  }
  if (!parsed || typeof parsed !== 'object') return defaults;

  const out = { ...defaults };
  for (const key of ['0', '1', '2', '3', '4', '5', '6'] as DiaSemanaKey[]) {
    if (parsed[key] && typeof parsed[key] === 'object') {
      out[key] = {
        ativo: Boolean(parsed[key].ativo),
        inicio: String(parsed[key].inicio || defaults[key].inicio),
        almocoInicio: parsed[key].almocoInicio !== undefined ? String(parsed[key].almocoInicio || '') : defaults[key].almocoInicio,
        almocoFim: parsed[key].almocoFim !== undefined ? String(parsed[key].almocoFim || '') : defaults[key].almocoFim,
        fim: String(parsed[key].fim || defaults[key].fim),
      };
    }
  }
  return out;
}

export function parseHHMM(val?: string | null): number | null {
  if (!val || typeof val !== 'string') return null;
  const m = val.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (isNaN(h) || isNaN(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function formatarRegressivo(totalSeconds: number): string {
  const sec = Math.max(0, Math.ceil(totalSeconds));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (h > 0) return `${pad(h)}:${pad(m)}:${pad(s)}`;
  return `${pad(m)}:${pad(s)}`;
}

export function isMotivoAlmoco(motivo?: string | null): boolean {
  const norm = String(motivo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return norm.includes('alimenta') || norm.includes('almo');
}

export function isMotivoDescanso(motivo?: string | null): boolean {
  const norm = String(motivo || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  return norm.includes('descanso');
}

export function formatarDestinoDescanso(destino?: string | null): string | null {
  const d = String(destino || '').trim().toUpperCase();
  if (d === 'DORMIR_PROXIMO') return 'Dormir próximo';
  if (d === 'BASE') return 'Ir para Base';
  if (d === 'CASA') return 'Ir para Casa';
  return null;
}

export function obterHorarioNoFuso(epochMs: number, fusoHorario: string = 'America/Sao_Paulo') {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: fusoHorario || 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(new Date(epochMs));
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
    const year = get('year');
    const month = get('month');
    const day = get('day');
    const h = parseInt(get('hour'), 10) % 24;
    const m = parseInt(get('minute'), 10);
    const s = parseInt(get('second'), 10);
    const dtUtc = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
    return {
      dataISO: `${year}-${month}-${day}`,
      dataBR: `${day}/${month}/${year}`,
      diaSemana: dtUtc.getUTCDay(),
      horaMinutos: h * 60 + m,
      segundosNoDia: (h * 60 + m) * 60 + s,
      horaFormatada: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    };
  } catch {
    const d = new Date(epochMs);
    const h = d.getHours();
    const m = d.getMinutes();
    const s = d.getSeconds();
    return {
      dataISO: d.toISOString().split('T')[0],
      dataBR: d.toLocaleDateString('pt-BR'),
      diaSemana: d.getDay(),
      horaMinutos: h * 60 + m,
      segundosNoDia: (h * 60 + m) * 60 + s,
      horaFormatada: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`,
    };
  }
}
