/**
 * jornada.db.ts
 *
 * Camada de acesso a dados (100% SQL parametrizado) para Controle de Jornada.
 * Compartilhada entre entregas.routes.ts e index.ts.
 */

import sql from 'mssql';
import {
  AlmocoOverridesMap,
  AgoraServidor,
  DEFAULT_FUSO_HORARIO,
  DiaSemanaKey,
  EntregaEntradaCronograma,
  GradeJornadaSemanal,
  LoteJornadaFlags,
  ResultadoCronogramaJornada,
  ResultadoValidacaoOperacao,
  calcularCronogramaComJornada,
  calcularDuracaoAlmocoMin,
  encontrarProximoDiaTrabalhado,
  isMotivoAlmoco,
  isMotivoDescanso,
  normalizarDataISOSegura,
  obterAgoraServidor,
  parseAlmocoOverrides,
  parseHHMM,
  parseTempoPrevistoTextoMin,
  sanitizarFusoHorario,
  sanitizarGradeJornada,
  validarFinalizarPausa,
  validarInicioEntrega,
} from './jornada.service';

export interface ResidenciaMotorista {
  temResidencia: boolean;
  endereco: string;
  lat: number | null;
  lng: number | null;
}

export interface BaseLoteInfo {
  nome: string;
  endereco: string;
  lat: number | null;
  lng: number | null;
}

export interface ContextoJornadaLote {
  lote: any;
  fusoHorario: string;
  servidorAgora: AgoraServidor;
  grade: GradeJornadaSemanal;
  personalizada: boolean;
  loteFlags: LoteJornadaFlags;
  almocoOverrides: AlmocoOverridesMap;
  tempoAtendimentoMin: number;
  residencia: ResidenciaMotorista;
  base: BaseLoteInfo;
  jornadaMotorista: {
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
    residencia: ResidenciaMotorista;
    base: BaseLoteInfo;
  };
  cronogramaJornada: ResultadoCronogramaJornada;
}

function parseFloatNullable(val: any): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim().replace(',', '.');
  if (!s || s === '0' || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return null;
  const n = Number(s);
  return isNaN(n) || n === 0 ? null : n;
}

export async function obterJornadaEfetivaMotorista(
  pool: sql.ConnectionPool | sql.Transaction,
  idEmpresa: number,
  codigoMotorista: number | null
): Promise<{
  grade: GradeJornadaSemanal;
  personalizada: boolean;
  fusoHorario: string;
  tempoAtendimentoPadrao: number;
  residencia: ResidenciaMotorista;
}> {
  const empRes = await pool
    .request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .query(`
      SELECT TOP 1
        JornadaPadraoJson,
        FusoHorario,
        ISNULL(TempoAtendimentoPadrao, 5) AS TempoAtendimentoPadrao
      FROM startapp_magicroute..Empresas
      WHERE IDEmpresa = @idEmpresa
    `);

  const emp = empRes.recordset[0] || {};
  const fusoHorario = sanitizarFusoHorario(emp.FusoHorario || DEFAULT_FUSO_HORARIO);
  const gradeEmpresa = sanitizarGradeJornada(emp.JornadaPadraoJson);
  const tempoAtendimentoPadrao =
    emp.TempoAtendimentoPadrao !== null && emp.TempoAtendimentoPadrao !== undefined
      ? Number(emp.TempoAtendimentoPadrao)
      : 5;

  let grade = gradeEmpresa;
  let personalizada = false;
  let residencia: ResidenciaMotorista = {
    temResidencia: false,
    endereco: '',
    lat: null,
    lng: null,
  };

  if (codigoMotorista && !isNaN(codigoMotorista) && codigoMotorista > 0) {
    const motRes = await pool
      .request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('codMot', sql.Int, codigoMotorista)
      .query(`
        SELECT TOP 1
          CAST(ISNULL(JornadaPersonalizada, 0) AS INT) AS JornadaPersonalizada,
          JornadaJson,
          EnderecoResidencia,
          LatitudeResidencia,
          LongitudeResidencia
        FROM startapp_magicroute..Usuarios
        WHERE IDEmpresa = @idEmpresa
          AND Codigo = @codMot
          AND TipoPessoa IN ('M', 'A/M')
        ORDER BY CASE WHEN TipoPessoa = 'M' THEN 0 ELSE 1 END
      `);

    const mot = motRes.recordset[0];
    if (mot) {
      if (Number(mot.JornadaPersonalizada) === 1 && mot.JornadaJson) {
        grade = sanitizarGradeJornada(mot.JornadaJson);
        personalizada = true;
      }
      const endRes = String(mot.EnderecoResidencia || '').trim();
      residencia = {
        temResidencia: endRes.length > 0,
        endereco: endRes,
        lat: parseFloatNullable(mot.LatitudeResidencia),
        lng: parseFloatNullable(mot.LongitudeResidencia),
      };
    }
  }

  return { grade, personalizada, fusoHorario, tempoAtendimentoPadrao, residencia };
}

export async function obterHoraInicioJornadaMotoristaNoDia(
  pool: sql.ConnectionPool | sql.Transaction,
  idEmpresa: number,
  codigoMotorista: number | null,
  dataISO?: string | null
): Promise<string> {
  const { grade, fusoHorario } = await obterJornadaEfetivaMotorista(pool, idEmpresa, codigoMotorista);
  const refISO = dataISO ? normalizarDataISOSegura(dataISO) : obterAgoraServidor(fusoHorario).dataISO;
  const prox = encontrarProximoDiaTrabalhado(grade, refISO, true);
  return prox.config.inicio || '08:00';
}

export async function carregarContextoJornadaLote(
  pool: sql.ConnectionPool,
  idEmpresa: number,
  idLote: number
): Promise<ContextoJornadaLote | null> {
  const loteRes = await pool
    .request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .input('idLote', sql.Int, idLote)
    .query(`
      SELECT TOP 1
        lot.IDLote,
        lot.IDEmpresa,
        lot.DataLote,
        lot.CodigoMotorista,
        ISNULL(lot.Situacao, 'Em Aberto') AS SituacaoLote,
        lot.HoraSaidaPrevista,
        lot.HoraRetornoPrevista,
        lot.TempoAtendimento,
        lot.Observacoes,
        CAST(ISNULL(lot.LiberadoInicio, 0) AS INT) AS LiberadoInicio,
        CAST(ISNULL(lot.PermiteFinalizarAlmocoAntes, 0) AS INT) AS PermiteFinalizarAlmocoAntes,
        CAST(ISNULL(lot.PermiteIniciarAntes, 0) AS INT) AS PermiteIniciarAntes,
        CAST(ISNULL(lot.PermiteEntregarPosExpediente, 0) AS INT) AS PermiteEntregarPosExpediente,
        lot.AlmocoPosicaoJson,
        locSaida.NomeLocal AS NomeLocalSaida,
        locSaida.Endereco AS EnderecoLocalSaida,
        locSaida.Bairro AS BairroLocalSaida,
        locSaida.Cidade AS CidadeLocalSaida,
        locSaida.UF AS UFLocalSaida,
        locSaida.Latitude AS LatitudeLocalSaida,
        locSaida.Longitude AS LongitudeLocalSaida,
        locCheg.NomeLocal AS NomeLocalChegada,
        locCheg.Endereco AS EnderecoLocalChegada,
        locCheg.Bairro AS BairroLocalChegada,
        locCheg.Cidade AS CidadeLocalChegada,
        locCheg.UF AS UFLocalChegada,
        locCheg.Latitude AS LatitudeLocalChegada,
        locCheg.Longitude AS LongitudeLocalChegada
      FROM startapp_magicroute..Lotes lot
      LEFT JOIN startapp_magicroute..Locais locSaida
        ON locSaida.IDEmpresa = lot.IDEmpresa AND locSaida.CodigoLocal = lot.CodigoLocalSaida
      LEFT JOIN startapp_magicroute..Locais locCheg
        ON locCheg.IDEmpresa = lot.IDEmpresa AND locCheg.CodigoLocal = lot.CodigoLocalChegada
      WHERE lot.IDEmpresa = @idEmpresa AND lot.IDLote = @idLote
    `);

  if (!loteRes.recordset || loteRes.recordset.length === 0) {
    return null;
  }

  const lote = loteRes.recordset[0];
  const codMot = lote.CodigoMotorista ? Number(lote.CodigoMotorista) : null;

  const { grade, personalizada, fusoHorario, tempoAtendimentoPadrao, residencia } =
    await obterJornadaEfetivaMotorista(pool, idEmpresa, codMot);

  const servidorAgora = obterAgoraServidor(fusoHorario);
  const diaHojeCfg = grade[String(servidorAgora.diaSemana) as DiaSemanaKey];
  const proxDiaUtil = encontrarProximoDiaTrabalhado(grade, servidorAgora.dataISO, false);

  const loteFlags: LoteJornadaFlags = {
    permiteIniciarAntes: Number(lote.PermiteIniciarAntes) === 1,
    permiteFinalizarAlmocoAntes: Number(lote.PermiteFinalizarAlmocoAntes) === 1,
    permiteEntregarPosExpediente: Number(lote.PermiteEntregarPosExpediente) === 1,
  };

  const almocoOverrides = parseAlmocoOverrides(lote.AlmocoPosicaoJson);

  const tempoAtendimentoMin =
    lote.TempoAtendimento !== null && lote.TempoAtendimento !== undefined && !isNaN(Number(lote.TempoAtendimento))
      ? Number(lote.TempoAtendimento)
      : tempoAtendimentoPadrao;

  const latSaida = parseFloatNullable(lote.LatitudeLocalSaida);
  const lngSaida = parseFloatNullable(lote.LongitudeLocalSaida);
  const latChegada = parseFloatNullable(lote.LatitudeLocalChegada) ?? latSaida;
  const lngChegada = parseFloatNullable(lote.LongitudeLocalChegada) ?? lngSaida;

  const nomeBase = String(lote.NomeLocalChegada || lote.NomeLocalSaida || 'Base / Depósito').trim();
  const partesBase = [
    lote.EnderecoLocalChegada || lote.EnderecoLocalSaida || '',
    lote.BairroLocalChegada || lote.BairroLocalSaida || '',
    [lote.CidadeLocalChegada || lote.CidadeLocalSaida || '', lote.UFLocalChegada || lote.UFLocalSaida || '']
      .filter(Boolean)
      .join('/'),
  ].filter(Boolean);
  const base: BaseLoteInfo = {
    nome: nomeBase,
    endereco: partesBase.join(' - ') || nomeBase,
    lat: latChegada,
    lng: lngChegada,
  };

  // Carregar entregas ordenadas do lote para simular o cronograma
  const entRes = await pool
    .request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .input('idLote', sql.Int, idLote)
    .query(`
      SELECT
        NumeroPedido,
        NrNotaFiscal,
        SequenciaOriginal,
        SequenciaRoteirizada,
        NomeCliente,
        EnderecoEntrega,
        LatitudeEntrega,
        LongitudeEntrega,
        DistanciaPrevista,
        TempoPrevistoEntrega,
        HoraRecebimentoInicio1,
        HoraRecebimentoFim1,
        HoraRecebimentoInicio2,
        HoraRecebimentoFim2,
        StatusEntrega
      FROM startapp_magicroute..LotesEntregas
      WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      ORDER BY SequenciaRoteirizada ASC, SequenciaOriginal ASC
    `);

  const entregasEntrada: EntregaEntradaCronograma[] = (entRes.recordset || []).map((e: any) => {
    const tempoParsed = parseTempoPrevistoTextoMin(e.TempoPrevistoEntrega);
    const hasDistRaw =
      e.DistanciaPrevista !== null &&
      e.DistanciaPrevista !== undefined &&
      !isNaN(Number(e.DistanciaPrevista));
    const distNum = hasDistRaw ? Number(e.DistanciaPrevista) : null;
    // Aceita 0 km quando ambos DistanciaPrevista e TempoPrevistoEntrega foram explicitamente calculados (ex.: 2 entregas no mesmo endereço)
    const distanciaKmValida =
      distNum !== null && (distNum > 0 || (distNum === 0 && tempoParsed !== null))
        ? distNum
        : null;

    return {
      numeroPedido: String(e.NumeroPedido || '').trim(),
      nrNotaFiscal: String(e.NrNotaFiscal || '').trim(),
      sequenciaOriginal: e.SequenciaOriginal !== null && e.SequenciaOriginal !== undefined ? Number(e.SequenciaOriginal) : null,
      nomeCliente: String(e.NomeCliente || '').trim(),
      endereco: String(e.EnderecoEntrega || '').trim(),
      lat: parseFloatNullable(e.LatitudeEntrega),
      lng: parseFloatNullable(e.LongitudeEntrega),
      distanciaKm: distanciaKmValida,
      tempoViagemMin: tempoParsed,
      tempoAtendimentoMin: tempoAtendimentoMin,
      horaRecebimentoInicio1: e.HoraRecebimentoInicio1 || null,
      horaRecebimentoFim1: e.HoraRecebimentoFim1 || null,
      horaRecebimentoInicio2: e.HoraRecebimentoInicio2 || null,
      horaRecebimentoFim2: e.HoraRecebimentoFim2 || null,
      statusEntrega: e.StatusEntrega || null,
    };
  });

  const dataLoteISO = normalizarDataISOSegura(lote.DataLote || servidorAgora.dataISO);
  const horaSaidaManualMin = parseHHMM(lote.HoraSaidaPrevista);

  const cronogramaJornada = calcularCronogramaComJornada({
    entregas: entregasEntrada,
    origem: { lat: latSaida, lng: lngSaida },
    destinoFinal: { lat: latChegada, lng: lngChegada },
    dataInicialISO: dataLoteISO,
    gradeJornada: grade,
    permiteEntregarPosExpediente: loteFlags.permiteEntregarPosExpediente,
    permiteIniciarAntes: loteFlags.permiteIniciarAntes,
    tempoAtendimentoPadraoMin: tempoAtendimentoMin,
    almocoOverrides,
    horaSaidaManualMin,
  });

  return {
    lote,
    fusoHorario,
    servidorAgora,
    grade,
    personalizada,
    loteFlags,
    almocoOverrides,
    tempoAtendimentoMin,
    residencia,
    base,
    jornadaMotorista: {
      grade,
      personalizada,
      fusoHorario,
      hoje: {
        dataISO: servidorAgora.dataISO,
        dataBR: servidorAgora.dataBR,
        diaSemana: servidorAgora.diaSemana,
        ativo: Boolean(diaHojeCfg?.ativo),
        inicio: diaHojeCfg?.inicio || '08:00',
        almocoInicio: diaHojeCfg?.almocoInicio || '',
        almocoFim: diaHojeCfg?.almocoFim || '',
        fim: diaHojeCfg?.fim || '18:00',
        duracaoAlmocoMin: diaHojeCfg ? calcularDuracaoAlmocoMin(diaHojeCfg) : 60,
      },
      proximoDiaUtil: {
        dataISO: proxDiaUtil.dataISO,
        dataBR: proxDiaUtil.dataBR,
        diaSemana: proxDiaUtil.diaSemana,
        inicio: proxDiaUtil.config.inicio,
        fim: proxDiaUtil.config.fim,
      },
      residencia,
      base,
    },
    cronogramaJornada,
  };
}

export function calcularDataFusoPorSegundosDecorridos(
  fusoHorario: string,
  segundosDecorridos: number
): string {
  const segs = Math.max(0, Number(segundosDecorridos) || 0);
  const inicioRef = new Date(Date.now() - segs * 1000);
  return obterAgoraServidor(fusoHorario, inicioRef).dataISO;
}

export async function persistirCronogramaNoBanco(
  pool: sql.ConnectionPool,
  idEmpresa: number,
  idLote: number,
  cronograma: ResultadoCronogramaJornada
): Promise<void> {
  for (const item of cronograma.itens) {
    const r = pool
      .request()
      .input('dataPrev', sql.VarChar(20), item.dataPrevista)
      .input('horaPrev', sql.VarChar(10), item.horaChegada)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote);

    let where = 'IDEmpresa = @idEmpresa AND IDLote = @idLote';
    if (item.numeroPedido && item.sequenciaOriginal) {
      r.input('ped', sql.NVarChar(50), item.numeroPedido).input('seqOrig', sql.Int, Number(item.sequenciaOriginal));
      where += ' AND NumeroPedido = @ped AND SequenciaOriginal = @seqOrig';
    } else if (item.numeroPedido) {
      r.input('ped', sql.NVarChar(50), item.numeroPedido);
      where += ' AND NumeroPedido = @ped';
    } else if (item.sequenciaOriginal) {
      r.input('seqOrig', sql.Int, Number(item.sequenciaOriginal));
      where += ' AND SequenciaOriginal = @seqOrig';
    } else if (item.nrNotaFiscal) {
      r.input('nf', sql.VarChar(50), item.nrNotaFiscal);
      where += ' AND NrNotaFiscal = @nf';
    } else {
      continue;
    }

    await r.query(`
      UPDATE startapp_magicroute..LotesEntregas
      SET DataEntregaPrevista = @dataPrev,
          HoraEntregaPrevista = @horaPrev
      WHERE ${where}
    `);
  }

  if (cronograma.itens.length > 0) {
    await pool
      .request()
      .input('horaSaida', sql.NVarChar(10), cronograma.horaSaidaInicial)
      .input('horaRetorno', sql.NVarChar(10), cronograma.horaRetornoBasePrevista)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET HoraSaidaPrevista = @horaSaida,
            HoraRetornoPrevista = @horaRetorno
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);
  }
}

export async function validarInicioEntregaNoBanco(
  pool: sql.ConnectionPool,
  idEmpresa: number,
  idLote: number
): Promise<ResultadoValidacaoOperacao> {
  const ctx = await carregarContextoJornadaLote(pool, idEmpresa, idLote);
  if (!ctx) return { permitido: true };

  // Verifica qualquer pausa aberta no lote usando DATEDIFF(SECOND, DataHoraInicio, GETDATE()) (imune a fuso do SQL Server)
  const pausaAbertaRes = await pool
    .request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .input('idLote', sql.Int, idLote)
    .query(`
      SELECT TOP 1
        ID,
        Motivo,
        DestinoDescanso,
        DuracaoMinimaMinutos,
        DATEDIFF(SECOND, DataHoraInicio, GETDATE()) AS SegundosDecorridos
      FROM startapp_magicroute..LotesPausas
      WHERE IDEmpresa = @idEmpresa
        AND IDLote = @idLote
        AND DataHoraFim IS NULL
      ORDER BY ID DESC
    `);

  const pausaAberta = pausaAbertaRes.recordset[0] || null;
  let temPausaDescansoAberta = false;
  let pausaDescansoDataISO: string | null = null;
  let pausaAlmocoAberta: {
    motivo: string;
    duracaoMinimaMinutos?: number | null;
    segundosDecorridos: number;
  } | null = null;

  if (pausaAberta) {
    const segsDec = Math.max(0, Number(pausaAberta.SegundosDecorridos || 0));
    const dataInicioFusoISO = calcularDataFusoPorSegundosDecorridos(ctx.fusoHorario, segsDec);
    const motivo = String(pausaAberta.Motivo || '');

    if (isMotivoAlmoco(motivo)) {
      const valAlmoco = validarFinalizarPausa({
        motivo,
        duracaoMinimaMinutos:
          pausaAberta.DuracaoMinimaMinutos !== null && pausaAberta.DuracaoMinimaMinutos !== undefined
            ? Number(pausaAberta.DuracaoMinimaMinutos)
            : null,
        segundosDecorridos: segsDec,
        dataInicioISO: dataInicioFusoISO,
        grade: ctx.grade,
        loteConfig: ctx.loteFlags,
        agoraServidor: ctx.servidorAgora,
      });
      if (!valAlmoco.permitido) {
        return valAlmoco;
      }
      pausaAlmocoAberta = {
        motivo,
        duracaoMinimaMinutos: pausaAberta.DuracaoMinimaMinutos,
        segundosDecorridos: segsDec,
      };
    } else if (isMotivoDescanso(motivo)) {
      temPausaDescansoAberta = true;
      pausaDescansoDataISO = dataInicioFusoISO;
      const valDescanso = validarFinalizarPausa({
        motivo,
        destinoDescanso: pausaAberta.DestinoDescanso || null,
        segundosDecorridos: segsDec,
        dataInicioISO: dataInicioFusoISO,
        grade: ctx.grade,
        loteConfig: ctx.loteFlags,
        agoraServidor: ctx.servidorAgora,
      });
      if (!valDescanso.permitido) {
        return valDescanso;
      }
    }
  }

  return validarInicioEntrega({
    grade: ctx.grade,
    loteConfig: ctx.loteFlags,
    agoraServidor: ctx.servidorAgora,
    temPausaDescansoAberta,
    pausaDescansoDataISO,
    pausaAlmocoAberta,
  });
}
