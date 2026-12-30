import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import sql from 'mssql';
import { getPool } from '../config/database';
import { hashPassword, requireAdmin } from '../middleware/auth';
import { getDirectionsETA } from '../services/google.service';
import {
  ordenarPorJanelasDeTempo,
  otimizarSequenciaEspacial2Opt,
  EntregaParaRoteirizar,
  parseHoraRaw,
} from '../services/routing.service';
import {
  isLimitUnlimited,
  obterResumoAssinaturaEmpresa,
  verificarPermissaoRecurso,
} from '../services/subscription.service';
import { registrarLogInterno } from './logs.routes';
import {
  DEFAULT_FUSO_HORARIO,
  DiaSemanaKey,
  calcularDuracaoAlmocoMin,
  isMotivoAlmoco,
  obterAgoraServidor,
  parseAlmocoOverrides,
  sanitizarFusoHorario,
  validarFinalizarPausa,
} from '../services/jornada.service';
import {
  calcularDataFusoPorSegundosDecorridos,
  carregarContextoJornadaLote,
  obterHoraInicioJornadaMotoristaNoDia,
  obterJornadaEfetivaMotorista,
  persistirCronogramaNoBanco,
  validarInicioEntregaNoBanco,
} from '../services/jornada.db';

const router = Router();
const DB_NAME_REGEX = /^[a-zA-Z0-9_]+$/;

function formatarDataHoraSP(
  date: Date = new Date(),
  timeZone: string = DEFAULT_FUSO_HORARIO
): { dataSP: string; horaSP: string } {
  const tz = sanitizarFusoHorario(timeZone || DEFAULT_FUSO_HORARIO);
  const parts = new Intl.DateTimeFormat('pt-BR', {
    timeZone: tz,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const day = parts.find((p) => p.type === 'day')?.value || '01';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const year = parts.find((p) => p.type === 'year')?.value || String(date.getFullYear());
  const rawHour = parts.find((p) => p.type === 'hour')?.value || '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  const minute = parts.find((p) => p.type === 'minute')?.value || '00';

  return {
    dataSP: `${day}/${month}/${year}`,
    horaSP: `${hour}:${minute}`,
  };
}

function calcularHoraFusoPorSegundosDecorridos(
  timeZone: string,
  segundosDecorridos: number
): string {
  const sec = Math.max(0, Number(segundosDecorridos || 0));
  const dt = new Date(Date.now() - sec * 1000);
  return formatarDataHoraSP(dt, timeZone).horaSP;
}

// ==========================================
// ENTREGAS - MagicRoute (startapp_magicroute)
// ==========================================

/**
 * GET /api/entregas/por-data
 * Busca entregas por data (agrupado por lote) - parametrizado e isolado por empresa/motorista
 */
router.get('/por-data', async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(401).json({ mensagem: 'Sessão inválida.' });
    }

    const isMotoristaSessao = req.auth?.tipoPessoaAtivo === 'Motorista' || String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';
    const codMotRaw = isMotoristaSessao ? String(req.auth?.codigo || '') : String(req.query.CodigoMotorista || '').trim();
    const codMot = codMotRaw && !isNaN(Number(codMotRaw)) ? Number(codMotRaw) : null;

    const dataInicial = String(req.query.DataInicial || '').trim();
    const dataFinal = String(req.query.DataFinal || '').trim() || dataInicial;

    const pool = await getPool();
    const request = pool.request().input('idEmpresa', sql.Int, idEmpresa);
    const whereConds = ['lot.IDEmpresa = @idEmpresa'];

    if (codMot !== null && codMot > 0) {
      request.input('codMot', sql.Int, codMot);
      whereConds.push('lot.CodigoMotorista = @codMot');
    }

    if (isMotoristaSessao) {
      whereConds.push('ISNULL(lot.LiberadoInicio, 0) = 1');
    }

    const incluirEmAndamento = req.query.incluirEmAndamento === 'true';

    if (dataInicial) {
      request.input('dataInicial', sql.VarChar(20), dataInicial);
      request.input('dataFinal', sql.VarChar(20), dataFinal);
      const emAndamentoSql = incluirEmAndamento
        ? ` OR EXISTS (
            SELECT 1 FROM startapp_magicroute..LotesEntregas leAtv
            WHERE leAtv.IDEmpresa = lot.IDEmpresa
              AND leAtv.IDLote = lot.IDLote
              AND UPPER(LTRIM(RTRIM(ISNULL(leAtv.StatusEntrega, '')))) IN ('EM TRANSPORTE', 'EM_ROTA', 'EM ROTA', 'EM PROGRESSO', 'EM ANDAMENTO')
          )`
        : '';
      whereConds.push(`(
        lot.DataLote = @dataInicial
        OR TRY_CAST(lot.DataLote AS DATE) BETWEEN TRY_CAST(@dataInicial AS DATE) AND TRY_CAST(@dataFinal AS DATE)
        OR TRY_CAST(ent.DataEntrega AS DATE) BETWEEN TRY_CAST(@dataInicial AS DATE) AND TRY_CAST(@dataFinal AS DATE)
        ${emAndamentoSql}
      )`);
    }

    const result = await request.query(`
      SELECT
        lot.IDLote,
        lot.IDEmpresa,
        lot.DataLote AS DataEntrega,
        lot.CodigoMotorista,
        MAX(u.Nome) AS NomeMotorista,
        MAX(locSaida.NomeLocal) AS LocalSaida,
        MAX(locChegada.NomeLocal) AS LocalChegada,
        MAX(vei.Veiculo) AS Veiculo,
        MAX(vei.UrlVeiculo) AS UrlVeiculo,
        MAX(vei.PlacaEntrega) AS PlacaEntrega,
        lot.HoraSaidaPrevista,
        lot.HoraRetornoPrevista,
        MAX(lot.Observacoes) AS Observacoes,
        COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('PENDENTE', '') THEN ent.NumeroPedido END) AS Pendente,
        COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('ENTREGUE', 'CONCLUIDO', 'CONCLUÍDO', 'FINALIZADA', 'ENTREGA REALIZADA') THEN ent.NumeroPedido END) AS Entregue,
        COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('NAO ENTREGUE', 'NÃO ENTREGUE', 'NAO REALIZADA', 'NÃO REALIZADA', 'INSUCESSO', 'DEVOLVIDA', 'RECUSADA') THEN ent.NumeroPedido END) AS NaoEntregue,
        COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('EM TRANSPORTE', 'EM_ROTA', 'EM ROTA', 'EM PROGRESSO', 'EM ANDAMENTO') THEN ent.NumeroPedido END) AS EmTransporte,
        COUNT(DISTINCT ent.NumeroPedido) AS Total,
        ISNULL(lot.Situacao, 'Em Aberto') AS SituacaoLote,
        lot.StatusRoteirizacao,
        CAST(ISNULL(lot.LiberadoInicio, 0) AS INT) AS LiberadoInicio
      FROM startapp_magicroute..Lotes lot
      LEFT JOIN startapp_magicroute..Usuarios u ON u.IDEmpresa = lot.IDEmpresa AND u.Codigo = CAST(lot.CodigoMotorista AS NVARCHAR) AND u.TipoPessoa IN ('M', 'A/M')
      LEFT JOIN startapp_magicroute..Veiculos vei ON vei.IdEmpresa = lot.IDEmpresa AND vei.CodigoVeiculo = lot.CodigoVeiculo
      LEFT JOIN startapp_magicroute..Locais locSaida ON locSaida.IDEmpresa = lot.IDEmpresa AND locSaida.CodigoLocal = lot.CodigoLocalSaida
      LEFT JOIN startapp_magicroute..Locais locChegada ON locChegada.IDEmpresa = lot.IDEmpresa AND locChegada.CodigoLocal = lot.CodigoLocalChegada
      LEFT JOIN startapp_magicroute..LotesEntregas ent ON ent.IDEmpresa = lot.IDEmpresa AND ent.IDLote = lot.IDLote
      WHERE ${whereConds.join(' AND ')}
      GROUP BY lot.IDLote, lot.IDEmpresa, lot.DataLote, lot.CodigoMotorista, lot.HoraSaidaPrevista, lot.HoraRetornoPrevista, lot.Situacao, lot.StatusRoteirizacao, lot.LiberadoInicio
      ORDER BY CASE WHEN COUNT(DISTINCT CASE WHEN UPPER(LTRIM(RTRIM(ISNULL(ent.StatusEntrega, '')))) IN ('EM TRANSPORTE', 'EM_ROTA', 'EM ROTA', 'EM PROGRESSO', 'EM ANDAMENTO') THEN ent.NumeroPedido END) > 0 THEN 0 ELSE 1 END, lot.IDLote DESC
    `);

    res.json(result.recordset);
  } catch (err: any) {
    console.error('[ENTREGAS por-data]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao buscar lotes por data.' });
  }
});

/**
 * GET /api/entregas/por-lote
 * Busca entregas de um lote específico
 */
router.get('/por-lote', async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const idLote = Number(req.query.IDLote);
    const isMotoristaSessao = req.auth?.tipoPessoaAtivo === 'Motorista' || String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';
    const codigoMotorista = isMotoristaSessao ? Number(req.auth?.codigo) : Number(req.query.CodigoMotorista);

    if (!idEmpresa || isNaN(idLote) || isNaN(codigoMotorista)) {
      return res.status(400).json({ mensagem: 'Parâmetros obrigatórios ausentes ou inválidos.' });
    }

    const pool = await getPool();
    const filterLiberado = isMotoristaSessao ? ' AND ISNULL(lot.LiberadoInicio, 0) = 1' : '';
    const result = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('codigoMotorista', sql.Int, codigoMotorista)
      .input('idLote', sql.Int, idLote)
      .query(`
        SELECT ent.*, CAST(ISNULL(lot.LiberadoInicio, 0) AS INT) AS LiberadoInicio
        FROM startapp_magicroute..Entregas ent
        LEFT JOIN startapp_magicroute..Lotes lot ON lot.IDEmpresa = ent.IDEmpresa AND lot.IDLote = ent.IDLote
        WHERE ent.IDEmpresa = @idEmpresa AND ent.CodigoMotorista = @codigoMotorista AND ent.IDLote = @idLote${filterLiberado}
        ORDER BY ent.SequenciaRoteirizada, ent.SequenciaOriginal ASC
      `);

    res.json(result.recordset);
  } catch (err: any) {
    console.error('[ENTREGAS por-lote]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao buscar entregas do lote.' });
  }
});

/**
 * PATCH /api/entregas/salvar-hora-saida
 * Atualiza apenas a hora de saída do lote (Admin)
 */
router.patch('/salvar-hora-saida', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const horaSaida = String(req.body.HoraSaida || '').trim().slice(0, 10);
  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros.' });
  }

  try {
    const pool = await getPool();
    await pool.request()
      .input('horaSaida', sql.NVarChar(10), horaSaida)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET HoraSaidaPrevista = @horaSaida
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);
    res.json({ sucesso: true, mensagem: 'Hora atualizada.' });
  } catch (err: any) {
    console.error('[ENTREGAS salvar-hora-saida]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao atualizar hora de saída.' });
  }
});

/**
 * PATCH /api/entregas/salvar-tempo-atendimento
 * Atualiza apenas o tempo de atendimento (parada) do lote (Admin)
 */
router.patch('/salvar-tempo-atendimento', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const { TempoAtendimento } = req.body;
  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros.' });
  }

  try {
    const tempoNum = TempoAtendimento === null || TempoAtendimento === '' || TempoAtendimento === undefined ? null : Number(TempoAtendimento);
    if (tempoNum !== null && isNaN(tempoNum)) {
      return res.status(400).json({ sucesso: false, mensagem: 'Tempo de atendimento inválido.' });
    }
    const pool = await getPool();
    await pool.request()
      .input('tempo', sql.Int, tempoNum)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET TempoAtendimento = @tempo
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);
    res.json({ sucesso: true, mensagem: 'Tempo de atendimento atualizado.' });
  } catch (err: any) {
    console.error('[ENTREGAS salvar-tempo-atendimento]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao atualizar tempo de atendimento.' });
  }
});

/**
 * PATCH /api/entregas/alterar-motorista
 * Atualiza o motorista designado para o lote (Admin)
 */
router.patch('/alterar-motorista', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const codigoMotorista = Number(req.body.CodigoMotorista);
  if (!idEmpresa || !idLote || isNaN(idLote) || !codigoMotorista || isNaN(codigoMotorista)) {
    return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros (IDLote ou CodigoMotorista).' });
  }

  try {
    const pool = await getPool();
    const loteDataRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`SELECT TOP 1 DataLote FROM startapp_magicroute..Lotes WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote`);

    let horaSaidaNovoMot = '08:00';
    try {
      horaSaidaNovoMot = await obterHoraInicioJornadaMotoristaNoDia(
        pool,
        idEmpresa,
        codigoMotorista,
        loteDataRes.recordset[0]?.DataLote || null
      );
    } catch {}

    await pool.request()
      .input('codMot', sql.Int, codigoMotorista)
      .input('horaSaida', sql.NVarChar(10), horaSaidaNovoMot)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET CodigoMotorista = @codMot,
            HoraSaidaPrevista = @horaSaida
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);
    res.json({ sucesso: true, HoraSaidaPrevista: horaSaidaNovoMot, mensagem: 'Motorista do lote alterado com sucesso.' });
  } catch (err: any) {
    console.error('[ENTREGAS alterar-motorista]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao alterar motorista do lote.' });
  }
});

/**
 * PATCH /api/entregas/salvar-data-lote
 * Atualiza a data do lote inteiro e todas as entregas do lote (Admin)
 */
router.patch('/salvar-data-lote', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const rawDate = String(req.body.DataLote || '').trim();
  if (!idEmpresa || !idLote || isNaN(idLote) || !rawDate) {
    return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros.' });
  }

  try {
    let dateISO = '';
    let dateBR = '';
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      const parts = rawDate.split('-');
      dateISO = rawDate;
      dateBR = `${parts[2]}/${parts[1]}/${parts[0]}`;
    } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(rawDate)) {
      const parts = rawDate.split('/');
      dateISO = `${parts[2]}-${parts[1]}-${parts[0]}`;
      dateBR = rawDate;
    } else {
      return res.status(400).json({ sucesso: false, mensagem: 'Formato de data inválido. Use YYYY-MM-DD ou DD/MM/YYYY.' });
    }

    const pool = await getPool();
    await pool.request()
      .input('dateISO', sql.VarChar(10), dateISO)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET DataLote = @dateISO
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);

    await pool.request()
      .input('dateBR', sql.VarChar(20), dateBR)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..LotesEntregas
        SET DataEntrega = @dateBR
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);

    res.json({ sucesso: true, mensagem: 'Data do lote e entregas atualizada.' });
  } catch (err: any) {
    console.error('[ENTREGAS salvar-data-lote]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao atualizar data do lote.' });
  }
});

/**
 * POST /api/entregas/roteirizar
 * Executa roteirização de um lote (valida permissão quando chamado por Motorista)
 */
router.post('/roteirizar', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const otimizarRota = Number(req.body.OtimizarRota ?? 1);
  const { HoraSaida, TempoAtendimento } = req.body;
  let mensagemSucesso = '';

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }

  const pool = await getPool();

  // RBAC: se for Motorista, checar se a empresa permite motorista roteirizar
  const isMotoristaSessao = req.auth?.tipoPessoaAtivo === 'Motorista' || String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';
  if (isMotoristaSessao) {
    const permRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`SELECT ISNULL(PermiteMotoristaRoteirizar, 0) AS Permite FROM startapp_magicroute..Empresas WHERE IDEmpresa = @idEmpresa`);
    if (!permRes.recordset[0]?.Permite) {
      return res.status(403).json({ sucesso: false, mensagem: 'A empresa não permite roteirização pelo motorista.' });
    }
  }

  // Checa se o plano permite roteirização automática (quando otimizarRota !== 0)
  if (otimizarRota !== 0 && !req.auth?.isSuperAdmin) {
    const permPlano = await verificarPermissaoRecurso(idEmpresa, 'roteirizacao');
    if (!permPlano.permitido) {
      return res.status(403).json({
        sucesso: false,
        codigo: 'LIMITE_PLANO',
        recurso: 'roteirizacao',
        mensagem: permPlano.mensagem,
      });
    }
  }

  // Helper seguro para atualizar SequenciaRoteirizada parametrizada
  const atualizarSeqEntrega = async (seqVal: number, opts: { ped?: string; nf?: string; seqOrig?: number | null }) => {
    const r = pool.request()
      .input('seqVal', sql.Int, seqVal)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote);

    const ped = String(opts.ped || '').trim();
    const nf = String(opts.nf || '').trim();
    const seqOrig = opts.seqOrig ? Number(opts.seqOrig) : null;

    if (ped && seqOrig && seqOrig > 0) {
      r.input('ped', sql.NVarChar(50), ped).input('seqOrig', sql.Int, seqOrig);
      await r.query(`UPDATE startapp_magicroute..LotesEntregas SET SequenciaRoteirizada = @seqVal WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND NumeroPedido = @ped AND SequenciaOriginal = @seqOrig`);
    } else if (ped) {
      r.input('ped', sql.NVarChar(50), ped);
      await r.query(`UPDATE startapp_magicroute..LotesEntregas SET SequenciaRoteirizada = @seqVal WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND NumeroPedido = @ped`);
    } else if (seqOrig && seqOrig > 0) {
      r.input('seqOrig', sql.Int, seqOrig);
      await r.query(`UPDATE startapp_magicroute..LotesEntregas SET SequenciaRoteirizada = @seqVal WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND SequenciaOriginal = @seqOrig`);
    } else if (nf) {
      r.input('nf', sql.VarChar(50), nf);
      await r.query(`UPDATE startapp_magicroute..LotesEntregas SET SequenciaRoteirizada = @seqVal WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND NrNotaFiscal = @nf`);
    }
  };

  // Força a gravação síncrona dos valores na base ANTES de rodar a roteirização
  if (HoraSaida !== undefined || TempoAtendimento !== undefined) {
    try {
      const rUp = pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('idLote', sql.Int, idLote);
      const sets: string[] = [];
      if (HoraSaida !== undefined && HoraSaida !== '') {
        rUp.input('horaSaida', sql.NVarChar(10), String(HoraSaida).trim().slice(0, 10));
        sets.push('HoraSaidaPrevista = @horaSaida');
      }
      if (TempoAtendimento !== undefined) {
        const tempoNum = TempoAtendimento === '' || TempoAtendimento === null ? null : Number(TempoAtendimento);
        if (tempoNum === null || !isNaN(tempoNum)) {
          rUp.input('tempo', sql.Int, tempoNum);
          sets.push('TempoAtendimento = @tempo');
        }
      }
      if (sets.length > 0) {
        await rUp.query(`UPDATE startapp_magicroute..Lotes SET ${sets.join(', ')} WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote`);
      }
    } catch (e) {
      console.error('Erro ao salvar campos opcionais antes da roteirizacao', e);
    }
  }

  try {
    if (otimizarRota !== 0) {
      await pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('idLote', sql.Int, idLote)
        .input('otimizar', sql.Int, otimizarRota)
        .query(`EXEC master2..ExecutaRoteirizacao @idEmpresa, @idLote, @otimizar`);
      mensagemSucesso = 'Roteirizado via procedure original no master2.';
    } else {
      mensagemSucesso = 'Ordem manual preservada. Calculando apenas ETAs.';
    }
  } catch (err2: any) {
    console.warn('Falhou no master2. Tentando no master...', err2.message);
    try {
      if (otimizarRota !== 0) {
        await pool.request()
          .input('idEmpresa', sql.Int, idEmpresa)
          .input('idLote', sql.Int, idLote)
          .input('otimizar', sql.Int, otimizarRota)
          .query(`EXEC master..ExecutaRoteirizacao @idEmpresa, @idLote, @otimizar`);
        mensagemSucesso = 'Roteirizado via procedure no master.';
      }
    } catch (err: any) {
      console.warn('Procedure no master não encontrada ou falhou. Rodando fallback inteligente...', err.message);

      try {
        const entRes = await pool.request()
          .input('idEmpresa', sql.Int, idEmpresa)
          .input('idLote', sql.Int, idLote)
          .query(`
            SELECT le.IDEmpresa, le.IDLote, le.NrNotaFiscal, le.NumeroPedido, le.SequenciaOriginal,
                   le.LatitudeEntrega, le.LongitudeEntrega,
                   le.DataEntrega, le.DataEntregaExigida, le.HoraEntregaExigida,
                   le.HoraRecebimentoInicio1, le.HoraRecebimentoFim1,
                   le.HoraRecebimentoInicio2, le.HoraRecebimentoFim2,
                   le.StatusEntrega,
                   loc.Latitude as LatOrigemSaida, loc.Longitude as LngOrigemSaida,
                   locCheg.Latitude as LatDestinoChegada, locCheg.Longitude as LngDestinoChegada
            FROM startapp_magicroute..LotesEntregas le
            INNER JOIN startapp_magicroute..Lotes l ON l.IDLote = le.IDLote AND l.IDEmpresa = le.IDEmpresa
            LEFT JOIN startapp_magicroute..Locais loc ON loc.CodigoLocal = l.CodigoLocalSaida AND loc.IDEmpresa = l.IDEmpresa
            LEFT JOIN startapp_magicroute..Locais locCheg ON locCheg.CodigoLocal = l.CodigoLocalChegada AND locCheg.IDEmpresa = l.IDEmpresa
            WHERE le.IDEmpresa = @idEmpresa AND le.IDLote = @idLote
          `);
        const entregas = entRes.recordset || [];

        if (entregas.length === 0) {
          return res.json({ sucesso: true, mensagem: 'Nenhuma entrega encontrada para roteirizar.' });
        }

        const configRes = await pool.request()
          .input('idEmpresa', sql.Int, idEmpresa)
          .input('idLote', sql.Int, idLote)
          .query(`
            SELECT l.HoraSaidaPrevista, l.TempoAtendimento, l.CodigoMotorista, l.DataLote, e.TempoAtendimentoPadrao
            FROM startapp_magicroute..Lotes l
            INNER JOIN startapp_magicroute..Empresas e ON e.IDEmpresa = l.IDEmpresa
            WHERE l.IDEmpresa = @idEmpresa AND l.IDLote = @idLote
          `);
        const configResult = configRes.recordset || [];

        let horaSaidaConfig = HoraSaida || (configResult.length > 0 ? configResult[0].HoraSaidaPrevista : '') || '';
        if (!horaSaidaConfig && configResult.length > 0) {
          try {
            horaSaidaConfig = await obterHoraInicioJornadaMotoristaNoDia(
              pool,
              idEmpresa,
              configResult[0].CodigoMotorista ? Number(configResult[0].CodigoMotorista) : null,
              configResult[0].DataLote
            );
          } catch {
            horaSaidaConfig = '08:00';
          }
        }
        if (!horaSaidaConfig) horaSaidaConfig = '08:00';
        let tempoAtendimentoMin = 5;
        if (configResult.length > 0) {
          if (configResult[0].TempoAtendimento !== null) tempoAtendimentoMin = configResult[0].TempoAtendimento;
          else if (configResult[0].TempoAtendimentoPadrao !== null) tempoAtendimentoMin = configResult[0].TempoAtendimentoPadrao;
        }

        let origemLat = parseFloat(entregas[0].LatOrigemSaida || '0');
        let origemLng = parseFloat(entregas[0].LngOrigemSaida || '0');
        let destinoLat = parseFloat(entregas[0].LatDestinoChegada || '0');
        let destinoLng = parseFloat(entregas[0].LngDestinoChegada || '0');

        const isStatusConcluido = (rawStatus: any): boolean => {
          const s = String(rawStatus || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
          if (!s || s.includes('nao entregue') || s.includes('nao realizado') || s.includes('pendente')) return false;
          return s === 'entregue' || s.includes('concluido') || s.includes('finalizada') || s.includes('entrega realizada');
        };

        const entregasConcluidas = entregas.filter((e: any) => isStatusConcluido(e.StatusEntrega));
        const entregasPendentes = entregas.filter((e: any) => !isStatusConcluido(e.StatusEntrega));

        if (otimizarRota === 0) {
          mensagemSucesso = 'Recálculo de ETAs mantendo a ordem manual.';
        } else {
          const pontosParaRoteirizar: EntregaParaRoteirizar[] = entregasPendentes
            .map((e: any) => ({
              NrNotaFiscal: e.NrNotaFiscal || '',
              NumeroPedido: e.NumeroPedido || '',
              SequenciaOriginal: Number(e.SequenciaOriginal || 0),
              LatitudeEntrega: e.LatitudeEntrega || '0',
              LongitudeEntrega: e.LongitudeEntrega || '0',
              DataEntrega: e.DataEntrega || '',
              DataEntregaExigida: e.DataEntregaExigida || '',
              HoraEntregaExigida: e.HoraEntregaExigida || '',
              HoraRecebimentoInicio1: e.HoraRecebimentoInicio1 || '',
              HoraRecebimentoFim1: e.HoraRecebimentoFim1 || '',
              HoraRecebimentoInicio2: e.HoraRecebimentoInicio2 || '',
              HoraRecebimentoFim2: e.HoraRecebimentoFim2 || '',
              StatusEntrega: e.StatusEntrega || '',
              lat: parseFloat(e.LatitudeEntrega || '0'),
              lng: parseFloat(e.LongitudeEntrega || '0'),
            }))
            .filter((p: EntregaParaRoteirizar) => !isNaN(p.lat) && !isNaN(p.lng) && p.lat !== 0 && p.lng !== 0);

          const semCoordenadas = entregasPendentes.filter((e: any) => {
            const lat = parseFloat(e.LatitudeEntrega || '0');
            const lng = parseFloat(e.LongitudeEntrega || '0');
            return isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0);
          });

          if (pontosParaRoteirizar.length <= 1 && semCoordenadas.length === entregasPendentes.length) {
            for (let i = 0; i < entregas.length; i++) {
              await atualizarSeqEntrega(i + 1, {
                ped: entregas[i].NumeroPedido,
                nf: entregas[i].NrNotaFiscal,
                seqOrig: entregas[i].SequenciaOriginal,
              });
            }
            mensagemSucesso = 'Roteirizado por ordem padrão (sem coordenadas suficientes).';
          } else {
            let rotaOtimizada: EntregaParaRoteirizar[] = [];
            const gruposMap = new Map<string, EntregaParaRoteirizar[]>();
            for (const p of pontosParaRoteirizar) {
              const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
              if (!gruposMap.has(key)) gruposMap.set(key, []);
              gruposMap.get(key)!.push(p);
            }
            const representantes: EntregaParaRoteirizar[] = Array.from(gruposMap.values()).map(g => g[0]);

            if ((isNaN(origemLat) || isNaN(origemLng) || (origemLat === 0 && origemLng === 0)) && representantes.length > 0) {
              origemLat = representantes[0].lat;
              origemLng = representantes[0].lng;
            }
            if (isNaN(destinoLat) || isNaN(destinoLng) || (destinoLat === 0 && destinoLng === 0)) {
              destinoLat = origemLat;
              destinoLng = origemLng;
            }

            const origin = { lat: origemLat, lng: origemLng };
            const destination = { lat: destinoLat, lng: destinoLng };

            const temJanelaHorario = representantes.some(
              (p) =>
                Boolean(String(p.HoraRecebimentoInicio1 || '').trim()) ||
                Boolean(String(p.HoraRecebimentoFim1 || '').trim()) ||
                Boolean(String(p.HoraRecebimentoInicio2 || '').trim()) ||
                Boolean(String(p.HoraRecebimentoFim2 || '').trim()) ||
                Boolean(String(p.HoraEntregaExigida || '').trim())
            );

            if (representantes.length <= 25 && !temJanelaHorario) {
              const waypoints = representantes.map(p => ({ lat: p.lat, lng: p.lng }));
              try {
                const resGoogleTSP = await getDirectionsETA(origin, destination, waypoints, true);
                if (resGoogleTSP && resGoogleTSP.waypoint_order && resGoogleTSP.waypoint_order.length > 0) {
                  const repsGoogle: EntregaParaRoteirizar[] = resGoogleTSP.waypoint_order.map((idx: number) => representantes[idx]);
                  const repsRefinados = otimizarSequenciaEspacial2Opt<EntregaParaRoteirizar>(repsGoogle, origin, destination);
                  for (const rep of repsRefinados) {
                    const key = `${rep.lat.toFixed(4)},${rep.lng.toFixed(4)}`;
                    rotaOtimizada.push(...(gruposMap.get(key) || [rep]));
                  }
                }
              } catch (gErr: any) {
                console.warn('[GOOGLE MAPS TSP] Erro ao chamar Google TSP, executando fallback local:', gErr.message);
              }
            }

            if (rotaOtimizada.length === 0) {
              const repsOtimizadosRaw = ordenarPorJanelasDeTempo(
                representantes,
                horaSaidaConfig,
                tempoAtendimentoMin,
                origemLat,
                origemLng
              );
              const repsOtimizados = !temJanelaHorario
                ? otimizarSequenciaEspacial2Opt(repsOtimizadosRaw, origin, destination)
                : repsOtimizadosRaw;
              for (const rep of repsOtimizados) {
                const key = `${rep.lat.toFixed(4)},${rep.lng.toFixed(4)}`;
                rotaOtimizada.push(...(gruposMap.get(key) || [rep]));
              }
            }

            let seq = 1;
            for (const p of rotaOtimizada) {
              await atualizarSeqEntrega(seq++, { ped: p.NumeroPedido, nf: p.NrNotaFiscal, seqOrig: p.SequenciaOriginal });
            }
            for (const e of semCoordenadas) {
              await atualizarSeqEntrega(seq++, { ped: e.NumeroPedido, nf: e.NrNotaFiscal, seqOrig: e.SequenciaOriginal });
            }
            for (const e of entregasConcluidas) {
              await atualizarSeqEntrega(seq++, { ped: e.NumeroPedido, nf: e.NrNotaFiscal, seqOrig: e.SequenciaOriginal });
            }

            mensagemSucesso = 'Roteirizado com sucesso pelo algoritmo inteligente (janelas de tempo).';
          }
        }
      } catch (fallbackErr: any) {
        console.error('Falha geral no fallback da roteirização:', fallbackErr.message);
        return res.status(500).json({ sucesso: false, mensagem: 'Erro na roteirização.' });
      }
    }
  }

  // --- CÁLCULO DE ETA (Tempo Estimado) COM GOOGLE MAPS ---
  try {
    const entOrdRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        SELECT e.NrNotaFiscal, e.NumeroPedido, e.SequenciaOriginal, e.LatitudeEntrega, e.LongitudeEntrega,
               e.HoraRecebimentoInicio1, e.HoraRecebimentoFim1,
               e.HoraRecebimentoInicio2, e.HoraRecebimentoFim2,
               loc.Latitude as LatitudeLocalSaida, loc.Longitude as LongitudeLocalSaida,
               locCheg.Latitude as LatitudeLocalChegada, locCheg.Longitude as LongitudeLocalChegada,
               l.HoraSaidaPrevista, l.DataLote, l.CodigoMotorista
        FROM startapp_magicroute..LotesEntregas e
        INNER JOIN startapp_magicroute..Lotes l ON l.IDLote = e.IDLote AND l.IDEmpresa = e.IDEmpresa
        LEFT JOIN startapp_magicroute..Locais loc ON loc.CodigoLocal = l.CodigoLocalSaida AND loc.IDEmpresa = l.IDEmpresa
        LEFT JOIN startapp_magicroute..Locais locCheg ON locCheg.CodigoLocal = l.CodigoLocalChegada AND locCheg.IDEmpresa = l.IDEmpresa
        WHERE e.IDEmpresa = @idEmpresa AND e.IDLote = @idLote
        ORDER BY e.SequenciaRoteirizada ASC, e.SequenciaOriginal ASC
      `);
    const entregasOrdenadas = entOrdRes.recordset || [];

    if (entregasOrdenadas.length > 0) {
      const e = entregasOrdenadas[0];
      let latSaida = parseFloat(e.LatitudeLocalSaida);
      let lngSaida = parseFloat(e.LongitudeLocalSaida);

      const paradas = entregasOrdenadas.map((ent: any, origIdx: number) => ({
        lat: parseFloat(ent.LatitudeEntrega),
        lng: parseFloat(ent.LongitudeEntrega),
        nf: ent.NrNotaFiscal || '',
        ped: ent.NumeroPedido || '',
        seqOrig: ent.SequenciaOriginal,
        entOrd: ent,
        origIdx,
      })).filter((c: any) => !isNaN(c.lat) && !isNaN(c.lng) && c.lat !== 0 && c.lng !== 0);

      if (isNaN(latSaida) || isNaN(lngSaida) || latSaida === 0 || lngSaida === 0) {
        if (paradas.length > 0) {
          latSaida = paradas[0].lat;
          lngSaida = paradas[0].lng;
        } else {
          latSaida = -22.4145;
          lngSaida = -47.5615;
        }
      }

      const latChegada = parseFloat(e.LatitudeLocalChegada) || latSaida;
      const lngChegada = parseFloat(e.LongitudeLocalChegada) || lngSaida;

      if (paradas.length > 0) {
        const origemFinal = { lat: latSaida, lng: lngSaida };
        const destinoFinal = { lat: latChegada, lng: lngChegada };

        const calcDist = (lat1: number, lon1: number, lat2: number, lon2: number) => {
          const R = 6371;
          const dLat = (lat2 - lat1) * Math.PI / 180;
          const dLon = (lon2 - lon1) * Math.PI / 180;
          const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                    Math.sin(dLon / 2) * Math.sin(dLon / 2);
          return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        };

        const buildFallbackLeg = (p1: { lat: number; lng: number }, p2: { lat: number; lng: number }) => {
          const distLinhaReta = calcDist(p1.lat, p1.lng, p2.lat, p2.lng);
          if (distLinhaReta < 0.05) {
            return { duration: { value: 0 }, distance: { value: 0 } };
          }
          const isRodoviario = distLinhaReta > 15;
          const distKm = distLinhaReta * (isRodoviario ? 1.2 : 1.3);
          const velKmH = isRodoviario ? 65 : 35;
          const durationSec = Math.max(120, Math.round((distKm / velKmH) * 3600));
          return {
            duration: { value: durationSec },
            distance: { value: Math.round(distKm * 1000) }
          };
        };

        const CHUNK_SIZE = 23;
        const legs: any[] = [];
        let cursorOrigem = origemFinal;

        for (let start = 0; start < paradas.length; start += CHUNK_SIZE) {
          const slice = paradas.slice(start, start + CHUNK_SIZE);
          const isUltimoBloco = start + CHUNK_SIZE >= paradas.length;
          const chunkDest = isUltimoBloco ? destinoFinal : slice[slice.length - 1];
          const chunkWaypoints = isUltimoBloco ? slice : slice.slice(0, slice.length - 1);

          let chunkLegs: any[] = [];
          try {
            const resGoogle = await getDirectionsETA(cursorOrigem, chunkDest, chunkWaypoints);
            if (resGoogle && Array.isArray(resGoogle.legs) && resGoogle.legs.length === chunkWaypoints.length + 1) {
              chunkLegs = resGoogle.legs;
            }
          } catch (gErr: any) {
            console.warn('[ETA Google] Bloco falhou, usando Haversine:', gErr.message);
          }

          if (chunkLegs.length === 0) {
            const pts = [cursorOrigem, ...chunkWaypoints, chunkDest];
            for (let k = 0; k < pts.length - 1; k++) {
              chunkLegs.push(buildFallbackLeg(pts[k], pts[k + 1]));
            }
          }

          legs.push(...chunkLegs);
          cursorOrigem = slice[slice.length - 1];
        }

        if (legs && legs.length > 0) {
          let dataBase = new Date();
          if (e.DataLote) {
            const dRaw = new Date(e.DataLote);
            if (!isNaN(dRaw.getTime())) {
              dataBase = new Date(dRaw.getUTCFullYear(), dRaw.getUTCMonth(), dRaw.getUTCDate(), 0, 0, 0, 0);
            }
          }
          let horaInicioRaw = req.body.HoraSaida || e.HoraSaidaPrevista || '';
          if (!horaInicioRaw) {
            try {
              horaInicioRaw = await obterHoraInicioJornadaMotoristaNoDia(
                pool,
                idEmpresa,
                e.CodigoMotorista ? Number(e.CodigoMotorista) : null,
                e.DataLote
              );
            } catch {
              horaInicioRaw = '08:00';
            }
          }
          if (!horaInicioRaw) horaInicioRaw = '08:00';
          if (horaInicioRaw) {
            const [h, m] = String(horaInicioRaw).split(':');
            if (h && m) {
              dataBase.setHours(parseInt(h, 10), parseInt(m, 10), 0, 0);
            }
          }

          const horaSaidaInicial = `${dataBase.getHours().toString().padStart(2, '0')}:${dataBase.getMinutes().toString().padStart(2, '0')}`;

          const cfgRes = await pool.request()
            .input('idEmpresa', sql.Int, idEmpresa)
            .input('idLote', sql.Int, idLote)
            .query(`
              SELECT l.TempoAtendimento, e.TempoAtendimentoPadrao
              FROM startapp_magicroute..Lotes l
              INNER JOIN startapp_magicroute..Empresas e ON e.IDEmpresa = l.IDEmpresa
              WHERE l.IDEmpresa = @idEmpresa AND l.IDLote = @idLote
            `);
          const configResult = cfgRes.recordset || [];

          let tempoAtendimentoMinutos = 5;
          if (configResult.length > 0) {
            if (configResult[0].TempoAtendimento !== null) {
              tempoAtendimentoMinutos = configResult[0].TempoAtendimento;
            } else if (configResult[0].TempoAtendimentoPadrao !== null) {
              tempoAtendimentoMinutos = configResult[0].TempoAtendimentoPadrao;
            }
          }
          const tempoAtendimentoSegundos = tempoAtendimentoMinutos * 60;

          // Verifica uma única vez se HoraPrevistaEntrega existe em LotesEntregas
          let hasHoraPrevistaCol = false;
          try {
            const colCheck = await pool.request().query(`
              SELECT COUNT(*) AS Qtd
              FROM startapp_magicroute.sys.columns
              WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.LotesEntregas')
                AND name = 'HoraPrevistaEntrega'
            `);
            hasHoraPrevistaCol = Number(colCheck.recordset[0]?.Qtd || 0) > 0;
          } catch {}

          for (let i = 0; i < paradas.length; i++) {
            if (legs[i]) {
              const duracaoSegundos = legs[i].duration.value;
              const distanciaMetros = legs[i].distance.value;
              const distanciaKm = Number((distanciaMetros / 1000).toFixed(2));

              dataBase.setSeconds(dataBase.getSeconds() + duracaoSegundos);

              const entOrd = paradas[i].entOrd;
              if (entOrd) {
                const p1 = parseHoraRaw(entOrd.HoraRecebimentoInicio1);
                const pf1 = parseHoraRaw(entOrd.HoraRecebimentoFim1);
                const p2 = parseHoraRaw(entOrd.HoraRecebimentoInicio2);
                const pf2 = parseHoraRaw(entOrd.HoraRecebimentoFim2);

                const w1Def = p1 !== null && pf1 !== null;
                const w2Def = p2 !== null && pf2 !== null;

                if (w1Def || w2Def) {
                  const curMinOfDay = dataBase.getHours() * 60 + dataBase.getMinutes();
                  if (w1Def && w2Def) {
                    const i1Min = p1.h * 60 + p1.m;
                    const f1Min = pf1.h * 60 + pf1.m;
                    const i2Min = p2.h * 60 + p2.m;
                    if (curMinOfDay < i1Min) dataBase.setHours(p1.h, p1.m, 0, 0);
                    else if (curMinOfDay > f1Min && curMinOfDay < i2Min) dataBase.setHours(p2.h, p2.m, 0, 0);
                  } else if (w1Def) {
                    if (curMinOfDay < p1.h * 60 + p1.m) dataBase.setHours(p1.h, p1.m, 0, 0);
                  } else if (w2Def) {
                    if (curMinOfDay < p2.h * 60 + p2.m) dataBase.setHours(p2.h, p2.m, 0, 0);
                  }
                }
              }

              const dataFormatada = `${dataBase.getFullYear()}-${(dataBase.getMonth() + 1).toString().padStart(2, '0')}-${dataBase.getDate().toString().padStart(2, '0')}`;
              const horaFormatada = `${dataBase.getHours().toString().padStart(2, '0')}:${dataBase.getMinutes().toString().padStart(2, '0')}`;
              const totalMin = Math.floor(duracaoSegundos / 60);
              const tempoFormatado = totalMin >= 60 ? `${Math.floor(totalMin / 60)}h ${totalMin % 60}m` : `${totalMin} min`;

              const curItem = paradas[i];
              const rEta = pool.request()
                .input('tempoPrev', sql.NVarChar(50), tempoFormatado)
                .input('distKm', sql.Float, distanciaKm)
                .input('dataPrev', sql.VarChar(20), dataFormatada)
                .input('horaPrev', sql.VarChar(10), horaFormatada)
                .input('idEmpresa', sql.Int, idEmpresa)
                .input('idLote', sql.Int, idLote);

              let whereClause = 'IDEmpresa = @idEmpresa AND IDLote = @idLote';
              if (curItem.ped && curItem.seqOrig) {
                rEta.input('ped', sql.NVarChar(50), String(curItem.ped)).input('seqOrig', sql.Int, Number(curItem.seqOrig));
                whereClause += ' AND NumeroPedido = @ped AND SequenciaOriginal = @seqOrig';
              } else if (curItem.ped) {
                rEta.input('ped', sql.NVarChar(50), String(curItem.ped));
                whereClause += ' AND NumeroPedido = @ped';
              } else if (curItem.seqOrig) {
                rEta.input('seqOrig', sql.Int, Number(curItem.seqOrig));
                whereClause += ' AND SequenciaOriginal = @seqOrig';
              } else {
                rEta.input('nf', sql.VarChar(50), String(curItem.nf));
                whereClause += ' AND NrNotaFiscal = @nf';
              }

              await rEta.query(`
                UPDATE startapp_magicroute..LotesEntregas
                SET TempoPrevistoEntrega = @tempoPrev,
                    DistanciaPrevista = @distKm,
                    DataEntregaPrevista = @dataPrev,
                    HoraEntregaPrevista = @horaPrev${hasHoraPrevistaCol ? ',\n                    HoraPrevistaEntrega = @horaPrev' : ''}
                WHERE ${whereClause}
              `);

              dataBase.setSeconds(dataBase.getSeconds() + tempoAtendimentoSegundos);
            }
          }

          const legRetorno = legs[paradas.length];
          if (legRetorno) {
            dataBase.setSeconds(dataBase.getSeconds() + legRetorno.duration.value);
          }
          const horaRetornoFinal = `${dataBase.getHours().toString().padStart(2, '0')}:${dataBase.getMinutes().toString().padStart(2, '0')}`;

          await pool.request()
            .input('horaSaida', sql.NVarChar(10), horaSaidaInicial)
            .input('horaRetorno', sql.NVarChar(10), horaRetornoFinal)
            .input('idEmpresa', sql.Int, idEmpresa)
            .input('idLote', sql.Int, idLote)
            .query(`
              UPDATE startapp_magicroute..Lotes
              SET HoraSaidaPrevista = @horaSaida, HoraRetornoPrevista = @horaRetorno
              WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
            `);
        }
      }
    }
  } catch (etaErr) {
    console.error('Erro ao calcular ETAs:', etaErr);
  }

  try {
    const isOtimizacao = otimizarRota !== 0;
    const descLog = isOtimizacao
      ? `Otimizou inteligentemente a rota do Lote #${idLote}.`
      : `Alterou manualmente a sequência de entregas do Lote #${idLote}.`;

    await registrarLogInterno({
      idEmpresa,
      idLote,
      usuario: req.auth?.nomeUsuario || req.body.UsuarioNome || 'Admin',
      tipoAcao: 'REORDENACAO_ROTA',
      descricao: descLog
    });
  } catch (logErr) {
    console.error('Erro ao salvar log de roteirização:', logErr);
  }

  let cronogramaJornada: any = null;
  try {
    const ctxJornada = await carregarContextoJornadaLote(pool, idEmpresa, idLote);
    if (ctxJornada) {
      cronogramaJornada = ctxJornada.cronogramaJornada;
      // Persiste ETAs, datas previstas e hora de retorno considerando almoço e virada de expediente
      await persistirCronogramaNoBanco(pool, idEmpresa, idLote, ctxJornada.cronogramaJornada);
    }
  } catch (jErr: any) {
    console.warn('[ENTREGAS roteirizar] Aviso ao calcular/persistir cronogramaJornada:', jErr?.message);
  }

  // Atualiza StatusRoteirizacao = 'Roteirizado' em Lotes e (se a coluna existir) em LotesEntregas,
  // e sincroniza HoraPrevistaEntrega com a horaChegada final do cronograma se a coluna existir.
  try {
    const statusColsRes = await pool.request().query(`
      SELECT
        (SELECT COUNT(*) FROM startapp_magicroute.sys.columns WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.Lotes') AND name = 'StatusRoteirizacao') AS HasLotesStatus,
        (SELECT COUNT(*) FROM startapp_magicroute.sys.columns WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.LotesEntregas') AND name = 'StatusRoteirizacao') AS HasEntStatus,
        (SELECT COUNT(*) FROM startapp_magicroute.sys.columns WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.LotesEntregas') AND name = 'HoraPrevistaEntrega') AS HasHoraPrevista
    `);
    const sc = statusColsRes.recordset[0] || {};
    if (Number(sc.HasLotesStatus) > 0) {
      await pool.request()
        .input('statusRot', sql.NVarChar(50), 'Roteirizado')
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('idLote', sql.Int, idLote)
        .query(`
          UPDATE startapp_magicroute..Lotes
          SET StatusRoteirizacao = @statusRot
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
        `);
    }
    if (Number(sc.HasEntStatus) > 0) {
      await pool.request()
        .input('statusRot', sql.NVarChar(50), 'Roteirizado')
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('idLote', sql.Int, idLote)
        .query(`
          UPDATE startapp_magicroute..LotesEntregas
          SET StatusRoteirizacao = @statusRot
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
        `);
    }
    if (Number(sc.HasHoraPrevista) > 0 && cronogramaJornada?.itens?.length > 0) {
      for (const item of cronogramaJornada.itens) {
        if (!item?.horaChegada) continue;
        const rHp = pool.request()
          .input('horaPrev', sql.VarChar(10), String(item.horaChegada))
          .input('idEmpresa', sql.Int, idEmpresa)
          .input('idLote', sql.Int, idLote);
        let whereHp = 'IDEmpresa = @idEmpresa AND IDLote = @idLote';
        if (item.numeroPedido) {
          rHp.input('ped', sql.NVarChar(50), String(item.numeroPedido));
          whereHp += ' AND NumeroPedido = @ped';
        } else if (item.nrNotaFiscal) {
          rHp.input('nf', sql.VarChar(50), String(item.nrNotaFiscal));
          whereHp += ' AND NrNotaFiscal = @nf';
        } else {
          continue;
        }
        await rHp.query(`
          UPDATE startapp_magicroute..LotesEntregas
          SET HoraPrevistaEntrega = @horaPrev
          WHERE ${whereHp}
        `);
      }
    }
  } catch (stErr: any) {
    console.warn('[ENTREGAS roteirizar] Aviso ao atualizar StatusRoteirizacao/HoraPrevistaEntrega:', stErr?.message);
  }

  return res.json({ sucesso: true, mensagem: mensagemSucesso, cronogramaJornada });
});

/**
 * POST /api/entregas/gravar-evento
 * Grava data/hora de evento (início/fim entrega) - parametrizado e isolado por empresa
 */
router.post('/gravar-evento', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const isMotoristaSessao = req.auth?.tipoPessoaAtivo === 'Motorista' || String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';
  const codigoUsuario = String(req.auth?.codigo ?? '').trim();
  const codigoMotorista = isMotoristaSessao
    ? String(req.auth?.codigo ?? '').trim()
    : String(req.body.CodigoMotorista || req.auth?.codigo || '').trim();
  const tipoEvento = String(req.body.TipoEvento || '').trim();
  const chave = String(req.body.Chave || '').trim();

  if (!idEmpresa || !tipoEvento || !chave) {
    return res.status(400).json({ sucesso: false, mensagem: 'Parâmetros obrigatórios ausentes.' });
  }

  try {
    const pool = await getPool();

    // Validar que a entrega pertence à empresa do token (multi-tenant) + ownership do motorista
    const deliveryRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('chave', sql.NVarChar(150), chave)
      .query(`
        SELECT TOP 1
          le.IDEmpresa, le.IDLote, le.NumeroPedido, le.NrNotaFiscal, le.NomeCliente, le.StatusEntrega,
          le.DataInicioEntrega, le.HoraInicioEntrega,
          l.CodigoMotorista
        FROM startapp_magicroute..LotesEntregas le
        INNER JOIN startapp_magicroute..Lotes l ON l.IDEmpresa = le.IDEmpresa AND l.IDLote = le.IDLote
        WHERE le.IDEmpresa = @idEmpresa
          AND (CONCAT(le.IDEmpresa, le.IDLote, le.NumeroPedido) = @chave OR CONCAT(le.IDEmpresa, le.IDLote, le.NrNotaFiscal) = @chave)
      `);

    if (deliveryRes.recordset.length === 0) {
      return res.status(404).json({ sucesso: false, mensagem: 'Entrega não encontrada para esta empresa.' });
    }

    const del = deliveryRes.recordset[0];
    const tinhaDataInicioAntes = Boolean(String(del.DataInicioEntrega ?? '').trim());
    const tinhaHoraInicioAntes = Boolean(String(del.HoraInicioEntrega ?? '').trim());
    const { dataSP, horaSP } = formatarDataHoraSP();

    if (isMotoristaSessao && Number(del.CodigoMotorista) !== Number(req.auth?.codigo)) {
      return res.status(403).json({ sucesso: false, mensagem: 'Você não tem permissão para alterar entregas deste lote.' });
    }

    // Enforcement Server-Side de Jornada (motorista):
    // - InicioEntrega: sempre valida jornada + pausas obrigatórias
    // - FimEntrega: se entrega JÁ ESTÁ em transporte/percurso, NUNCA bloqueia; se ainda está Pendente (nunca iniciada), exige validação de jornada!
    // - LimpaInicioFinalEntrega: nunca bloqueia
    if (isMotoristaSessao) {
      const statusAtualNorm = String(del.StatusEntrega || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();
      const estaEmTransporte = ['EM TRANSPORTE', 'EM ROTA', 'EM_ROTA', 'EM ANDAMENTO', 'EM PROGRESSO'].includes(statusAtualNorm);
      const deveValidarJornada =
        tipoEvento === 'InicioEntrega' || (tipoEvento === 'FimEntrega' && !estaEmTransporte);

      if (deveValidarJornada) {
        const valJornada = await validarInicioEntregaNoBanco(pool, idEmpresa, Number(del.IDLote));
        if (!valJornada.permitido) {
          return res.status(403).json({
            sucesso: false,
            codigo: valJornada.codigo,
            mensagem: valJornada.mensagem,
            segundosRestantes: valJornada.segundosRestantes,
            liberadoEm: valJornada.liberadoEm,
            liberadoAPartirDe: valJornada.liberadoAPartirDe,
            fimExpediente: valJornada.fimExpediente,
          });
        }
      }
    }

    let procFalhou = false;
    try {
      await pool.request()
        .input('codUsu', sql.VarChar(50), codigoUsuario)
        .input('codMot', sql.VarChar(50), codigoMotorista)
        .input('tipoEvt', sql.VarChar(50), tipoEvento)
        .input('chave', sql.VarChar(150), chave)
        .query(`EXEC startapp_magicroute..GravaDataEvento @codUsu, @codMot, @tipoEvt, @chave`);
    } catch (procErr: any) {
      procFalhou = true;
      console.warn('[GravaDataEvento] Aviso:', procErr?.message);
    }

    // Garantir atualização explícita e parametrizada de StatusEntrega em LotesEntregas
    let statusEntrega = String(del.StatusEntrega || '');
    const pedDel = String(del.NumeroPedido || '').trim();
    const nfDel = String(del.NrNotaFiscal || '').trim();
    const buildMatchedReq = () => {
      const r = pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('idLote', sql.Int, Number(del.IDLote));
      let whereMatch = '';
      if (pedDel && nfDel) {
        r.input('numeroPedido', sql.NVarChar(50), pedDel);
        r.input('nrNotaFiscal', sql.VarChar(50), nfDel);
        whereMatch = 'NumeroPedido = @numeroPedido AND NrNotaFiscal = @nrNotaFiscal';
      } else if (pedDel) {
        r.input('numeroPedido', sql.NVarChar(50), pedDel);
        whereMatch = 'NumeroPedido = @numeroPedido';
      } else if (nfDel) {
        r.input('nrNotaFiscal', sql.VarChar(50), nfDel);
        whereMatch = 'NrNotaFiscal = @nrNotaFiscal';
      }
      return { r, whereMatch };
    };

    const { r: rUpStatus, whereMatch } = buildMatchedReq();

    if (whereMatch) {
      if (tipoEvento === 'InicioEntrega') {
        const stNorm = statusEntrega.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        const isNaoEnt = stNorm.includes('nao entregue') || stNorm.includes('nao realizad') || stNorm.includes('insucesso') || stNorm.includes('devolvid') || stNorm.includes('recusad');
        const jaEntregue = !isNaoEnt && (stNorm === 'entregue' || stNorm.includes('concluid') || stNorm.includes('finalizad') || stNorm.includes('realizad'));
        if (!jaEntregue) {
          rUpStatus.input('novoStatus', sql.VarChar(50), 'Em Transporte');
          await rUpStatus.query(`
            UPDATE startapp_magicroute..LotesEntregas
            SET StatusEntrega = @novoStatus
            WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
              AND UPPER(LTRIM(RTRIM(ISNULL(StatusEntrega, '')))) NOT IN ('ENTREGUE', 'CONCLUIDO', 'CONCLUÍDO', 'FINALIZADA', 'FINALIZADO', 'ENTREGA REALIZADA', 'REALIZADA', 'REALIZADO')
          `);
          statusEntrega = 'Em Transporte';
        }
        try {
          const { r: rDt } = buildMatchedReq();
          rDt.input('dataSP', sql.VarChar(20), dataSP);
          rDt.input('horaSP', sql.VarChar(10), horaSP);
          const setsDt: string[] = [];
          if (!tinhaDataInicioAntes) setsDt.push('DataInicioEntrega = @dataSP');
          if (!tinhaHoraInicioAntes) setsDt.push('HoraInicioEntrega = @horaSP');
          if (setsDt.length > 0) {
            await rDt.query(`
              UPDATE startapp_magicroute..LotesEntregas
              SET ${setsDt.join(', ')}
              WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
            `);
          }
        } catch (dtErr: any) {
          console.warn('[gravar-evento] Aviso ao preencher Data/HoraInicioEntrega:', dtErr?.message);
        }
      } else if (tipoEvento === 'FimEntrega') {
        rUpStatus.input('novoStatus', sql.VarChar(50), 'Entregue');
        await rUpStatus.query(`
          UPDATE startapp_magicroute..LotesEntregas
          SET StatusEntrega = @novoStatus
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
        `);
        statusEntrega = 'Entregue';
        try {
          const { r: rDt } = buildMatchedReq();
          rDt.input('dataSP', sql.VarChar(20), dataSP);
          rDt.input('horaSP', sql.VarChar(10), horaSP);
          const setsDt: string[] = [
            'DataFinalEntrega = @dataSP',
            'HoraFinalEntrega = @horaSP',
          ];
          if (!tinhaDataInicioAntes) setsDt.push('DataInicioEntrega = @dataSP');
          if (!tinhaHoraInicioAntes) setsDt.push('HoraInicioEntrega = @horaSP');
          await rDt.query(`
            UPDATE startapp_magicroute..LotesEntregas
            SET ${setsDt.join(', ')}
            WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
          `);
        } catch (dtErr: any) {
          console.warn('[gravar-evento] Aviso ao preencher Data/HoraFinalEntrega:', dtErr?.message);
        }
      } else if (tipoEvento === 'LimpaInicioFinalEntrega') {
        rUpStatus.input('novoStatus', sql.VarChar(50), 'Pendente');
        await rUpStatus.query(`
          UPDATE startapp_magicroute..LotesEntregas
          SET StatusEntrega = @novoStatus
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
        `);
        statusEntrega = 'Pendente';
        if (procFalhou) {
          try {
            const { r: rDt } = buildMatchedReq();
            await rDt.query(`
              UPDATE startapp_magicroute..LotesEntregas
              SET DataInicioEntrega = NULL, HoraInicioEntrega = NULL, DataFinalEntrega = NULL, HoraFinalEntrega = NULL
              WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereMatch}
            `);
          } catch (dtErr: any) {
            console.warn('[gravar-evento] Aviso ao limpar datas de entrega:', dtErr?.message);
          }
        }
      }
    }

    try {
      let desc = '';
      let acao = 'OUTRO';

      if (tipoEvento === 'InicioEntrega') {
        desc = `Iniciou o deslocamento para a entrega do pedido ${del.NumeroPedido} (Cliente: ${del.NomeCliente}).`;
        acao = 'INICIO_ENTREGA';
      } else if (tipoEvento === 'FimEntrega') {
        desc = `Finalizou a entrega do pedido ${del.NumeroPedido} para o cliente ${del.NomeCliente}.`;
        acao = 'ENTREGUE';
      } else if (tipoEvento === 'LimpaInicioFinalEntrega') {
        desc = `Reabriu/Reiniciou a entrega do pedido ${del.NumeroPedido} (Cliente: ${del.NomeCliente}).`;
        acao = 'ALTERACAO_ADM';
      }

      if (desc) {
        let motoristaNome = req.auth?.nomeUsuario || `Motorista #${codigoMotorista}`;
        try {
          const userRes = await pool.request()
            .input('codMot', sql.Int, Number(codigoMotorista) || 0)
            .input('idEmpresa', sql.Int, idEmpresa)
            .query(`SELECT TOP 1 Nome FROM startapp_magicroute..Usuarios WHERE Codigo = @codMot AND IDEmpresa = @idEmpresa`);
          if (userRes.recordset.length > 0 && userRes.recordset[0].Nome) {
            motoristaNome = userRes.recordset[0].Nome;
          }
        } catch (e) {
          console.error('Erro ao buscar nome do motorista para log:', e);
        }

        await registrarLogInterno({
          idEmpresa,
          idLote: Number(del.IDLote),
          usuario: motoristaNome,
          tipoAcao: acao,
          descricao: desc
        });
      }
    } catch (logErr) {
      console.error('Erro ao gerar log automático em gravar-evento:', logErr);
    }

    res.json({
      sucesso: true,
      statusEntrega,
      numeroPedido: del.NumeroPedido,
      nrNotaFiscal: del.NrNotaFiscal,
      idLote: Number(del.IDLote),
      ...(tipoEvento === 'InicioEntrega' ? { dataInicioEntrega: tinhaDataInicioAntes ? del.DataInicioEntrega : dataSP, horaInicioEntrega: tinhaHoraInicioAntes ? del.HoraInicioEntrega : horaSP } : {}),
      ...(tipoEvento === 'FimEntrega' ? { dataFinalEntrega: dataSP, horaFinalEntrega: horaSP } : {}),
    });
  } catch (err: any) {
    console.error('[ERRO gravar-evento]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao gravar evento da entrega.' });
  }
});

/**
 * POST /api/entregas/registrar-ocorrencia
 * Registra uma entrega como "Não Entregue" com motivo/observação (Motorista dono do lote liberado ou Admin)
 */
router.post('/registrar-ocorrencia', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const isMotoristaSessao = req.auth?.tipoPessoaAtivo === 'Motorista' || String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';
  const idLote = Number(req.body.IDLote ?? req.body.idLote);
  const numeroPedido = String(req.body.NumeroPedido ?? req.body.numeroPedido ?? '').trim().slice(0, 50);
  const nrNotaFiscal = String(req.body.NrNotaFiscal ?? req.body.nrNotaFiscal ?? '').trim().slice(0, 50);
  const motivo = String(req.body.Motivo ?? req.body.motivo ?? '').trim();
  const observacao = String(req.body.Observacao ?? req.body.observacao ?? '').trim();

  if (!idEmpresa || isNaN(idEmpresa)) {
    return res.status(401).json({ sucesso: false, mensagem: 'Sessão inválida.' });
  }
  if (!idLote || isNaN(idLote) || (!numeroPedido && !nrNotaFiscal)) {
    return res.status(400).json({ sucesso: false, mensagem: 'Informe IDLote e NumeroPedido/NrNotaFiscal.' });
  }
  if (!motivo) {
    return res.status(400).json({ sucesso: false, mensagem: 'Informe o motivo da não entrega.' });
  }

  const motivoFinal = `${motivo}${observacao ? ` — ${observacao}` : ''}`.slice(0, 255);

  try {
    const pool = await getPool();
    const rFind = pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote);

    let whereMatch = '';
    if (numeroPedido && nrNotaFiscal) {
      rFind.input('numeroPedido', sql.NVarChar(50), numeroPedido);
      rFind.input('nrNotaFiscal', sql.VarChar(50), nrNotaFiscal);
      whereMatch = 'le.NumeroPedido = @numeroPedido AND le.NrNotaFiscal = @nrNotaFiscal';
    } else if (numeroPedido) {
      rFind.input('numeroPedido', sql.NVarChar(50), numeroPedido);
      whereMatch = 'le.NumeroPedido = @numeroPedido';
    } else {
      rFind.input('nrNotaFiscal', sql.VarChar(50), nrNotaFiscal);
      whereMatch = 'le.NrNotaFiscal = @nrNotaFiscal';
    }

    const foundRes = await rFind.query(`
      SELECT TOP 1
        le.IDEmpresa, le.IDLote, le.NumeroPedido, le.NrNotaFiscal, le.NomeCliente, le.StatusEntrega,
        le.DataInicioEntrega, le.HoraInicioEntrega,
        l.CodigoMotorista, CAST(ISNULL(l.LiberadoInicio, 0) AS INT) AS LiberadoInicio
      FROM startapp_magicroute..LotesEntregas le
      INNER JOIN startapp_magicroute..Lotes l ON l.IDEmpresa = le.IDEmpresa AND l.IDLote = le.IDLote
      WHERE le.IDEmpresa = @idEmpresa AND le.IDLote = @idLote AND ${whereMatch}
    `);

    if (foundRes.recordset.length === 0) {
      return res.status(404).json({ sucesso: false, mensagem: 'Entrega não encontrada para esta empresa.' });
    }

    const del = foundRes.recordset[0];

    if (isMotoristaSessao) {
      if (Number(del.CodigoMotorista) !== Number(req.auth?.codigo)) {
        return res.status(403).json({ sucesso: false, mensagem: 'Você não tem permissão para alterar entregas deste lote.' });
      }
      if (Number(del.LiberadoInicio) !== 1) {
        return res.status(403).json({ sucesso: false, mensagem: 'Este lote não está liberado para operação.' });
      }
    }

    const stNorm = String(del.StatusEntrega || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();
    const isNaoEnt =
      stNorm.includes('nao entregue') ||
      stNorm.includes('nao realizad') ||
      stNorm.includes('insucesso') ||
      stNorm.includes('devolvid') ||
      stNorm.includes('recusad');
    const jaEntregue =
      !isNaoEnt &&
      (stNorm === 'entregue' || stNorm.includes('concluid') || stNorm.includes('finalizad') || stNorm.includes('realizad'));

    if (jaEntregue) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Esta entrega já foi finalizada como Entregue e não pode ser marcada como Não Entregue.',
      });
    }

    const { dataSP, horaSP } = formatarDataHoraSP();
    const tinhaDataInicio = Boolean(String(del.DataInicioEntrega ?? '').trim());
    const tinhaHoraInicio = Boolean(String(del.HoraInicioEntrega ?? '').trim());

    const rUp = pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .input('status', sql.VarChar(50), 'Não Entregue')
      .input('obs', sql.NVarChar(255), motivoFinal)
      .input('dataSP', sql.VarChar(20), dataSP)
      .input('horaSP', sql.VarChar(10), horaSP);

    let whereUp = '';
    const pedDel = String(del.NumeroPedido || '').trim();
    const nfDel = String(del.NrNotaFiscal || '').trim();
    if (pedDel && nfDel) {
      rUp.input('numeroPedido', sql.NVarChar(50), pedDel);
      rUp.input('nrNotaFiscal', sql.VarChar(50), nfDel);
      whereUp = 'NumeroPedido = @numeroPedido AND NrNotaFiscal = @nrNotaFiscal';
    } else if (pedDel) {
      rUp.input('numeroPedido', sql.NVarChar(50), pedDel);
      whereUp = 'NumeroPedido = @numeroPedido';
    } else {
      rUp.input('nrNotaFiscal', sql.VarChar(50), nfDel);
      whereUp = 'NrNotaFiscal = @nrNotaFiscal';
    }

    const sets = [
      'StatusEntrega = @status',
      'Observacoes = @obs',
      'DataFinalEntrega = @dataSP',
      'HoraFinalEntrega = @horaSP',
    ];
    if (!tinhaDataInicio) sets.push('DataInicioEntrega = @dataSP');
    if (!tinhaHoraInicio) sets.push('HoraInicioEntrega = @horaSP');

    await rUp.query(`
      UPDATE startapp_magicroute..LotesEntregas
      SET ${sets.join(', ')}
      WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ${whereUp}
    `);

    try {
      await registrarLogInterno({
        idEmpresa,
        idLote,
        usuario: req.auth?.nomeUsuario || (isMotoristaSessao ? `Motorista #${req.auth?.codigo}` : 'Admin'),
        tipoAcao: 'NAO_ENTREGUE',
        descricao: `Registrou NÃO ENTREGUE no pedido ${del.NumeroPedido} (Cliente: ${del.NomeCliente}). Motivo: ${motivoFinal}`,
      });
    } catch (logErr) {
      console.error('[registrar-ocorrencia] Erro ao gerar log:', logErr);
    }

    return res.json({
      sucesso: true,
      statusEntrega: 'Não Entregue',
      dataFinalEntrega: dataSP,
      horaFinalEntrega: horaSP,
      observacoes: motivoFinal,
    });
  } catch (err: any) {
    console.error('[ERRO registrar-ocorrencia]', err?.message);
    return res.status(500).json({ sucesso: false, mensagem: 'Erro ao registrar ocorrência na entrega.' });
  }
});

// ==========================================
// LOTES E ENTREGAS PENDENTES - App Rotas (Parametrizado)
// ==========================================

router.get('/lotes', async (req: Request, res: Response) => {
  try {
    const bd = String(req.query.bd || '').trim();
    const codigoMotorista = Number(req.query.CodigoMotorista);
    const dataEntrega = String(req.query.DataEntrega || '').trim();
    if (!bd || !DB_NAME_REGEX.test(bd) || isNaN(codigoMotorista) || !dataEntrega) {
      return res.status(400).json({ mensagem: 'Parâmetros inválidos.' });
    }
    const pool = await getPool();
    const result = await pool.request()
      .input('codMot', sql.Int, codigoMotorista)
      .input('dataEnt', sql.VarChar(20), dataEntrega)
      .query(`
        SELECT idlote, sai.Nome as NomeLocal, sai.horariosaida, vei.veiculo, vei.urlfoto, vei.placa, DataEntrega,
               COUNT(IDENTREGA) as QuantidadeEntregas, SUM(Peso) as Peso,
               (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Pendente' AND ent.codigomotorista = lote.codigomotorista) as Pendentes,
               (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Entregue' AND ent.codigomotorista = lote.codigomotorista) as Entregues,
               (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = N'Não Entregue' AND ent.codigomotorista = lote.codigomotorista) as [Não Entregues]
        FROM [${bd}]..entregas Lote
        LEFT JOIN [${bd}]..LocalSaidas sai ON sai.idlocal = lote.idlocalsaida
        LEFT JOIN [${bd}]..veiculos vei ON vei.codigoveiculo = lote.codigoveiculo
        WHERE codigomotorista = @codMot
          AND (SELECT COUNT(IDENTREGA) FROM [${bd}]..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Pendente' AND ent.codigomotorista = lote.codigomotorista) > 0
          AND dataentrega = CAST(@dataEnt AS DATE)
        GROUP BY idlote, codigomotorista, dataentrega, idlocalsaida, sai.nome, vei.veiculo, vei.urlfoto, vei.placa, sai.horariosaida
      `);
    res.json(result.recordset);
  } catch (err: any) {
    console.error('[ENTREGAS lotes]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao consultar lotes.' });
  }
});

router.get('/pendentes', async (req: Request, res: Response) => {
  try {
    const bd = String(req.query.bd || '').trim();
    const idLote = Number(req.query.IdLote);
    if (!bd || !DB_NAME_REGEX.test(bd) || isNaN(idLote)) {
      return res.status(400).json({ mensagem: 'Parâmetros inválidos.' });
    }
    const pool = await getPool();
    const result = await pool.request()
      .input('idLote', sql.Int, idLote)
      .query(`SELECT * FROM [${bd}]..Entregas WHERE IDLOTE = @idLote AND situacaoentrega = 'Pendente' ORDER BY sequenciaforcada, sequencia ASC`);
    res.json(result.recordset);
  } catch (err: any) {
    console.error('[ENTREGAS pendentes]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao consultar pendentes.' });
  }
});

/**
 * POST /api/entregas/importar-lote (Admin, 100% parametrizado)
 */
router.post('/importar-lote', requireAdmin, async (req: Request, res: Response) => {
  const idEmp = Number(req.auth?.idEmpresa);
  const idLot = Number(req.body.IDLote);
  const Entregas = req.body.Entregas;
  const usuarioNome = String(req.auth?.nomeUsuario || req.body.UsuarioNome || 'Admin').slice(0, 50);

  if (!idEmp || !idLot || isNaN(idLot) || !Array.isArray(Entregas) || Entregas.length === 0) {
    return res.status(400).json({ sucesso: false, erro: 'Parâmetros inválidos ou lista de entregas vazia.' });
  }

  try {
    if (!req.auth?.isSuperAdmin) {
      const permExcel = await verificarPermissaoRecurso(idEmp, 'importacao_excel');
      if (!permExcel.permitido) {
        return res.status(403).json({
          sucesso: false,
          codigo: 'LIMITE_PLANO',
          recurso: 'importacao_excel',
          erro: permExcel.mensagem,
          mensagem: permExcel.mensagem,
        });
      }
    }

    const pool = await getPool();
    const transaction = pool.transaction();
    await transaction.begin();

    try {
      const seqResult = await transaction.request()
        .input('idEmp', sql.Int, idEmp)
        .input('idLot', sql.Int, idLot)
        .query(`
          SELECT ISNULL(MAX(SequenciaOriginal), 0) AS MaxSeq
          FROM startapp_magicroute..LotesEntregas
          WHERE IDEmpresa = @idEmp AND IDLote = @idLot
        `);
      let seq = seqResult.recordset[0].MaxSeq || 0;

      const today = new Date();
      const hojeStr = `${String(today.getDate()).padStart(2, '0')}/${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`;

      for (const entrega of Entregas) {
        seq++;
        const pedido = String(entrega.NumeroPedido || '').trim().slice(0, 50);
        const nota = String(entrega.NrNotaFiscal || '').trim().slice(0, 50);
        const cliente = String(entrega.NomeCliente || '').trim().slice(0, 50);
        const endereco = String(entrega.EnderecoEntrega || '').trim().slice(0, 255);
        const bairro = String(entrega.Bairro || '').trim().slice(0, 50);
        const cidade = String(entrega.Cidade || '').trim().slice(0, 50);
        const cep = String(entrega.CEP || '').trim().slice(0, 10);
        const uf = String(entrega.UFEntrega || 'SP').trim().slice(0, 10);
        const valor = Number(entrega.ValorRecebido || 0) || 0;
        const pagamento = String(entrega.TipoPagamento || 'A Faturar').trim().slice(0, 50);
        const obs = String(entrega.Observacoes || '').trim().slice(0, 255);

        let dataEntrega = String(entrega.DataEntrega || hojeStr).trim();
        if (dataEntrega.includes('-')) {
          const parts = dataEntrega.split('-');
          dataEntrega = `${parts[2]}/${parts[1]}/${parts[0]}`;
        }

        const lat = entrega.LatitudeEntrega !== undefined && entrega.LatitudeEntrega !== '' ? String(entrega.LatitudeEntrega).trim() : null;
        const lng = entrega.LongitudeEntrega !== undefined && entrega.LongitudeEntrega !== '' ? String(entrega.LongitudeEntrega).trim() : null;
        const horaInicio1 = String(entrega.HoraRecebimentoInicio1 || '').trim().slice(0, 50);
        const horaFim1 = String(entrega.HoraRecebimentoFim1 || '').trim().slice(0, 50);
        const horaInicio2 = String(entrega.HoraRecebimentoInicio2 || '').trim().slice(0, 50);
        const horaFim2 = String(entrega.HoraRecebimentoFim2 || '').trim().slice(0, 50);

        if (!pedido || !nota || !cliente) {
          throw new Error(`Dados obrigatórios ausentes para o cliente ${cliente || '(Desconhecido)'}.`);
        }
        if (!endereco && (!lat || !lng)) {
          throw new Error(`Entrega do pedido ${pedido} deve possuir Endereço ou Latitude e Longitude.`);
        }

        await transaction.request()
          .input('idEmp', sql.Int, idEmp)
          .input('idLot', sql.Int, idLot)
          .input('pedido', sql.NVarChar(50), pedido)
          .input('nota', sql.VarChar(50), nota)
          .input('cliente', sql.VarChar(50), cliente)
          .input('endereco', sql.NVarChar(255), endereco)
          .input('bairro', sql.NVarChar(50), bairro)
          .input('cidade', sql.NVarChar(50), cidade)
          .input('cep', sql.NVarChar(10), cep)
          .input('hojeStr', sql.VarChar(50), hojeStr)
          .input('dataEntrega', sql.VarChar(50), dataEntrega)
          .input('seq', sql.Int, seq)
          .input('uf', sql.NVarChar(10), uf)
          .input('valor', sql.Decimal(18, 2), valor)
          .input('pagamento', sql.NVarChar(50), pagamento)
          .input('obs', sql.NVarChar(255), obs)
          .input('lat', sql.VarChar(100), lat)
          .input('lng', sql.VarChar(100), lng)
          .input('hIni1', sql.NVarChar(50), horaInicio1)
          .input('hFim1', sql.NVarChar(50), horaFim1)
          .input('hIni2', sql.NVarChar(50), horaInicio2)
          .input('hFim2', sql.NVarChar(50), horaFim2)
          .query(`
            INSERT INTO startapp_magicroute..LotesEntregas (
              IDEmpresa, IDLote, NumeroPedido, NrNotaFiscal, NomeCliente, EnderecoEntrega,
              Bairro, Cidade, CEP, StatusEntrega, DataPedido, DataEntrega,
              StatusRoteirizacao, SequenciaOriginal, SequenciaRoteirizada, DataCriacao, UFEntrega, Pais,
              ValorRecebido, TipoPagamento, Observacoes, DocumentoRecebedor, NomeRecebimento,
              UsuarioCriacao, LatitudeEntrega, LongitudeEntrega,
              HoraRecebimentoInicio1, HoraRecebimentoFim1, HoraRecebimentoInicio2, HoraRecebimentoFim2
            ) VALUES (
              @idEmp, @idLot, @pedido, @nota, @cliente, @endereco,
              @bairro, @cidade, @cep, 'Pendente', @hojeStr, @dataEntrega,
              'Pendente', @seq, @seq, @hojeStr, @uf, 'Brasil',
              @valor, @pagamento, @obs, '', '',
              1, @lat, @lng,
              @hIni1, @hFim1, @hIni2, @hFim2
            )
          `);
      }

      await transaction.commit();

      try {
        await registrarLogInterno({
          idEmpresa: idEmp,
          idLote: idLot,
          usuario: usuarioNome,
          tipoAcao: 'ALTERACAO_ADM',
          descricao: `Importou ${Entregas.length} entregas em lote a partir de planilha.`
        });
      } catch (logErr) {
        console.error('Erro ao salvar log de importação em lote:', logErr);
      }

      res.json({ sucesso: true, mensagem: `Importadas ${Entregas.length} entregas com sucesso.` });
    } catch (innerErr: any) {
      await transaction.rollback();
      throw innerErr;
    }
  } catch (err: any) {
    console.error('Erro ao importar entregas em lote:', err);
    res.status(500).json({ sucesso: false, erro: err.message });
  }
});

/**
 * Converte data flexível (DD/MM/YYYY, YYYY-MM-DD ou ISO) para { iso: 'YYYY-MM-DD', br: 'DD/MM/YYYY' }
 */
function normalizarDataFlexivel(raw?: string | number | null): { iso: string; br: string } {
  const hoje = new Date();
  const fallbackIso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
  const fallbackBr = `${String(hoje.getDate()).padStart(2, '0')}/${String(hoje.getMonth() + 1).padStart(2, '0')}/${hoje.getFullYear()}`;

  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return { iso: fallbackIso, br: fallbackBr };
  }

  const str = String(raw).trim();

  // Formato DD/MM/YYYY
  const mBr = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mBr) {
    const dd = mBr[1].padStart(2, '0');
    const mm = mBr[2].padStart(2, '0');
    const yyyy = mBr[3];
    return { iso: `${yyyy}-${mm}-${dd}`, br: `${dd}/${mm}/${yyyy}` };
  }

  // Formato YYYY-MM-DD
  const mIso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mIso) {
    const yyyy = mIso[1];
    const mm = mIso[2].padStart(2, '0');
    const dd = mIso[3].padStart(2, '0');
    return { iso: `${yyyy}-${mm}-${dd}`, br: `${dd}/${mm}/${yyyy}` };
  }

  // Serial numérico do Excel (dias desde 1899-12-30)
  const num = Number(str);
  if (!isNaN(num) && num > 25000 && num < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(num) * 86400000);
    const yyyy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return { iso: `${yyyy}-${mm}-${dd}`, br: `${dd}/${mm}/${yyyy}` };
  }

  return { iso: fallbackIso, br: fallbackBr };
}

/**
 * POST /api/entregas/importar-rotas-excel
 * Cria ou atualiza uma ou mais rotas (Lotes + LotesEntregas) a partir de planilha Excel/CSV exportada do ERP.
 */
router.post('/importar-rotas-excel', requireAdmin, async (req: Request, res: Response) => {
  const { UsuarioNome, CodigoUsuario, RemoverAusentes, Rotas } = req.body || {};

  const idEmp = Number(req.auth?.idEmpresa);
  if (!idEmp || isNaN(idEmp) || !Array.isArray(Rotas) || Rotas.length === 0) {
    return res.status(400).json({
      sucesso: false,
      erro: 'Parâmetros inválidos: informe pelo menos uma rota com entregas.'
    });
  }

  const codUsu = Number(req.auth?.codigo ?? CodigoUsuario) || 1;
  const nomeUsu = String(req.auth?.nomeUsuario || UsuarioNome || 'Admin').slice(0, 50);
  const removerAusentes = Boolean(RemoverAusentes);

  try {
    const pool = await getPool();

    if (!req.auth?.isSuperAdmin) {
      const permExcel = await verificarPermissaoRecurso(idEmp, 'importacao_excel');
      if (!permExcel.permitido) {
        return res.status(403).json({
          sucesso: false,
          codigo: 'LIMITE_PLANO',
          recurso: 'importacao_excel',
          erro: permExcel.mensagem,
          mensagem: permExcel.mensagem,
        });
      }

      const resumo = await obterResumoAssinaturaEmpresa(idEmp);
      if (!resumo.cortesiaVitalicia) {
        const { plano, uso } = resumo;

        // 1. Checar quais lotes da planilha já existem na empresa e contar apenas os NOVOS no mês atual
        const lotesExistRes = await pool.request()
          .input('idEmp', sql.Int, idEmp)
          .query(`SELECT IDLote FROM startapp_magicroute..Lotes WHERE IDEmpresa = @idEmp`);
        const lotesExistentes = new Set<number>(lotesExistRes.recordset.map((r: any) => Number(r.IDLote)));

        const agora = new Date();
        const anoAtual = agora.getFullYear();
        const mesAtual = agora.getMonth() + 1;

        const novosLotesNoMes = new Set<number>();
        const novosMotCandidatos = new Set<number>();
        const novosVeiCandidatos = new Set<number>();

        for (const rota of Rotas) {
          const idLoteNum = Number(rota?.NumeroCarga || rota?.IDLote);
          if (idLoteNum && !isNaN(idLoteNum) && !lotesExistentes.has(idLoteNum)) {
            const dataFmt = normalizarDataFlexivel(rota?.DataCarga || rota?.DataLote);
            const [yStr, mStr] = dataFmt.iso.split('-');
            if (Number(yStr) === anoAtual && Number(mStr) === mesAtual) {
              novosLotesNoMes.add(idLoteNum);
            }
          }

          const codMot = Number(rota?.CodigoMotorista) || 0;
          const nomeMot = String(rota?.NomeMotorista || '').trim();
          if (codMot > 0 && nomeMot) {
            novosMotCandidatos.add(codMot);
          }

          const codVei = Number(rota?.CodigoVeiculo) || 0;
          const nomeVei = String(rota?.NomeVeiculo || '').trim();
          const placaVei = String(rota?.PlacaVeiculo || '').trim();
          if (codVei > 0 && (nomeVei || placaVei)) {
            novosVeiCandidatos.add(codVei);
          }
        }

        if (
          novosLotesNoMes.size > 0 &&
          !isLimitUnlimited(plano.MaxRotasMes) &&
          uso.rotasMes + novosLotesNoMes.size > plano.MaxRotasMes
        ) {
          const msg = `Limite do plano ${plano.NomeExibicao} excedido: ${uso.rotasMes} rota(s) no mês atual + ${novosLotesNoMes.size} nova(s) ultrapassa o máximo de ${plano.MaxRotasMes} rota(s)/mês. Faça upgrade em "Planos e Assinatura".`;
          return res.status(403).json({
            sucesso: false,
            codigo: 'LIMITE_PLANO',
            recurso: 'rota_mes',
            erro: msg,
            mensagem: msg,
          });
        }

        // 2. Validar cota de motoristas antes de auto-cadastrar na tabela Usuarios
        if (novosMotCandidatos.size > 0 && !isLimitUnlimited(plano.MaxMotoristas)) {
          const motsExistRes = await pool.request()
            .input('idEmp', sql.Int, idEmp)
            .query(`SELECT DISTINCT Codigo FROM startapp_magicroute..Usuarios WHERE IDEmpresa = @idEmp`);
          const motsExistentes = new Set<number>(motsExistRes.recordset.map((r: any) => Number(r.Codigo)));
          let novosMotoristas = 0;
          for (const cod of novosMotCandidatos) {
            if (!motsExistentes.has(cod)) novosMotoristas++;
          }
          if (novosMotoristas > 0 && uso.motoristasAtivos + novosMotoristas > plano.MaxMotoristas) {
            const msg = `Limite do plano ${plano.NomeExibicao} excedido: a planilha cadastraria ${novosMotoristas} novo(s) motorista(s), ultrapassando o limite de ${plano.MaxMotoristas} motorista(s) ativo(s) (atual: ${uso.motoristasAtivos}). Faça upgrade em "Planos e Assinatura".`;
            return res.status(403).json({
              sucesso: false,
              codigo: 'LIMITE_PLANO',
              recurso: 'motorista',
              erro: msg,
              mensagem: msg,
            });
          }
        }

        // 3. Validar cota de veículos antes de auto-cadastrar na tabela Veiculos
        if (novosVeiCandidatos.size > 0 && !isLimitUnlimited(plano.MaxVeiculos)) {
          const veisExistRes = await pool.request()
            .input('idEmp', sql.Int, idEmp)
            .query(`SELECT DISTINCT CodigoVeiculo FROM startapp_magicroute..Veiculos WHERE IdEmpresa = @idEmp`);
          const veisExistentes = new Set<number>(veisExistRes.recordset.map((r: any) => Number(r.CodigoVeiculo)));
          let novosVeiculos = 0;
          for (const cod of novosVeiCandidatos) {
            if (!veisExistentes.has(cod)) novosVeiculos++;
          }
          if (novosVeiculos > 0 && uso.veiculos + novosVeiculos > plano.MaxVeiculos) {
            const msg = `Limite do plano ${plano.NomeExibicao} excedido: a planilha cadastraria ${novosVeiculos} novo(s) veículo(s), ultrapassando o limite de ${plano.MaxVeiculos} veículo(s) (atual: ${uso.veiculos}). Faça upgrade em "Planos e Assinatura".`;
            return res.status(403).json({
              sucesso: false,
              codigo: 'LIMITE_PLANO',
              recurso: 'veiculo',
              erro: msg,
              mensagem: msg,
            });
          }
        }
      }
    }

    const transaction = pool.transaction();
    await transaction.begin();

    try {
      // Buscar local padrão ativo da empresa (fallback caso Excel não traga ou traga local inexistente)
      const locaisRes = await transaction.request()
        .input('idEmp', sql.Int, idEmp)
        .query(`
          SELECT CodigoLocal
          FROM startapp_magicroute..Locais
          WHERE IDEmpresa = @idEmp AND ISNULL(Ativo, 1) = 1
          ORDER BY CodigoLocal ASC
        `);
      const locaisValidos = new Set<number>(locaisRes.recordset.map((r: any) => Number(r.CodigoLocal)));
      const localPadraoEmpresa = locaisRes.recordset.length > 0 ? Number(locaisRes.recordset[0].CodigoLocal) : 1;

      const hojeFmt = normalizarDataFlexivel(null);
      const resumoRotas: any[] = [];
      let rotasCriadas = 0;
      let rotasAtualizadas = 0;

      for (const rota of Rotas) {
        const idLote = Number(rota.NumeroCarga || rota.IDLote);
        if (!idLote || isNaN(idLote)) {
          throw new Error('Existe uma rota sem NumeroCarga (IDLote) numérico válido.');
        }

        const entregas = Array.isArray(rota.Entregas) ? rota.Entregas : [];
        if (entregas.length === 0) {
          throw new Error(`Carga #${idLote} não possui nenhuma entrega na planilha.`);
        }

        const dataCargaFmt = normalizarDataFlexivel(rota.DataCarga || rota.DataLote);
        const descricaoCarga = String(rota.DescricaoCarga || rota.Observacoes || '').trim().slice(0, 255);
        const codMotorista = Number(rota.CodigoMotorista) || 0;
        let horaSaida = String(rota.HoraSaidaPrevista || '').trim().slice(0, 10);
        if (!horaSaida) {
          try {
            horaSaida = await obterHoraInicioJornadaMotoristaNoDia(
              transaction,
              idEmp,
              codMotorista > 0 ? codMotorista : null,
              dataCargaFmt.iso
            );
          } catch {
            horaSaida = '08:00';
          }
        }
        const nomeMotorista = String(rota.NomeMotorista || '').trim().slice(0, 50);
        const codVeiculo = Number(rota.CodigoVeiculo) || 0;
        const nomeVeiculo = String(rota.NomeVeiculo || '').trim().slice(0, 50);
        const placaVeiculo = String(rota.PlacaVeiculo || '').trim().slice(0, 50);

        let codLocalSaida = Number(rota.CodigoLocalSaida) || localPadraoEmpresa;
        let codLocalChegada = Number(rota.CodigoLocalChegada) || codLocalSaida;
        if (locaisValidos.size > 0 && !locaisValidos.has(codLocalSaida)) {
          codLocalSaida = localPadraoEmpresa;
        }
        if (locaisValidos.size > 0 && !locaisValidos.has(codLocalChegada)) {
          codLocalChegada = codLocalSaida;
        }

        let motoristaCadastrado = false;
        let motoristaSenhaTemporaria: string | null = null;
        let veiculoCadastrado = false;

        // Auto-cadastrar motorista se vier no Excel e ainda não existir na empresa (com senha temporária aleatória segura)
        if (codMotorista > 0 && nomeMotorista) {
          const checkMot = await transaction.request()
            .input('idEmp', sql.Int, idEmp)
            .input('codMot', sql.Int, codMotorista)
            .query(`
              SELECT TOP 1 Codigo FROM startapp_magicroute..Usuarios
              WHERE IDEmpresa = @idEmp AND Codigo = @codMot
            `);
          if (checkMot.recordset.length === 0) {
            const senhaTemp = String(crypto.randomInt(100000, 999999));
            const senhaHash = await hashPassword(senhaTemp);
            await transaction.request()
              .input('idEmp', sql.Int, idEmp)
              .input('codMot', sql.Int, codMotorista)
              .input('nome', sql.VarChar(50), nomeMotorista)
              .input('senha', sql.VarChar(200), senhaHash)
              .query(`
                INSERT INTO startapp_magicroute..Usuarios (IDEmpresa, TipoPessoa, Codigo, Nome, Situacao, Senha)
                VALUES (@idEmp, 'M', @codMot, @nome, 'Ativo', @senha)
              `);
            motoristaCadastrado = true;
            motoristaSenhaTemporaria = senhaTemp;
          }
        }

        // Auto-cadastrar veículo se vier no Excel e ainda não existir na empresa
        if (codVeiculo > 0 && (nomeVeiculo || placaVeiculo)) {
          const checkVei = await transaction.request()
            .input('idEmp', sql.Int, idEmp)
            .input('codVei', sql.Int, codVeiculo)
            .query(`
              SELECT TOP 1 CodigoVeiculo FROM startapp_magicroute..Veiculos
              WHERE IdEmpresa = @idEmp AND CodigoVeiculo = @codVei
            `);
          if (checkVei.recordset.length === 0) {
            await transaction.request()
              .input('idEmp', sql.Int, idEmp)
              .input('codVei', sql.Int, codVeiculo)
              .input('veiculo', sql.NVarChar(50), nomeVeiculo || `Veículo #${codVeiculo}`)
              .input('placa', sql.NVarChar(50), placaVeiculo)
              .query(`
                INSERT INTO startapp_magicroute..Veiculos (IdEmpresa, CodigoVeiculo, Veiculo, TipoCombustivel, UrlVeiculo, PlacaEntrega)
                VALUES (@idEmp, @codVei, @veiculo, 'Diesel', '', @placa)
              `);
            veiculoCadastrado = true;
          }
        }

        // Verificar se a carga (IDLote) já existe na empresa
        const checkLote = await transaction.request()
          .input('idEmp', sql.Int, idEmp)
          .input('idLote', sql.Int, idLote)
          .query(`
            SELECT TOP 1 IDLote, Situacao
            FROM startapp_magicroute..Lotes
            WHERE IDEmpresa = @idEmp AND IDLote = @idLote
          `);

        const loteJaExiste = checkLote.recordset.length > 0;
        const loteEstavaConcluido =
          loteJaExiste &&
          String(checkLote.recordset[0]?.Situacao || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .trim()
            .toLowerCase() === 'concluido';

        if (!loteJaExiste) {
          await transaction.request()
            .input('idEmp', sql.Int, idEmp)
            .input('idLote', sql.Int, idLote)
            .input('dataLote', sql.VarChar(10), dataCargaFmt.iso)
            .input('codMot', sql.Int, codMotorista)
            .input('locSaida', sql.Int, codLocalSaida)
            .input('locChegada', sql.Int, codLocalChegada)
            .input('obs', sql.NVarChar(255), descricaoCarga)
            .input('dataCriacao', sql.VarChar(10), hojeFmt.iso)
            .input('codUsu', sql.Int, codUsu)
            .input('codVei', sql.Int, codVeiculo)
            .input('horaSaida', sql.NVarChar(10), horaSaida)
            .query(`
              INSERT INTO startapp_magicroute..Lotes (
                IDEmpresa, IDLote, DataLote, CodigoMotorista, CodigoLocalSaida, CodigoLocalChegada,
                Observacoes, DataCriacao, CodigoUsuarioCriacao, Situacao, QuantidadeRoteirizacao,
                StatusRoteirizacao, CodigoVeiculo, HoraSaidaPrevista
              ) VALUES (
                @idEmp, @idLote, CAST(@dataLote AS DATE), @codMot, @locSaida, @locChegada,
                @obs, CAST(@dataCriacao AS DATE), @codUsu, 'Em Aberto', 0,
                'Pendente', @codVei, @horaSaida
              )
            `);
          rotasCriadas++;
        } else {
          await transaction.request()
            .input('idEmp', sql.Int, idEmp)
            .input('idLote', sql.Int, idLote)
            .input('dataLote', sql.VarChar(10), dataCargaFmt.iso)
            .input('codMot', sql.Int, codMotorista)
            .input('locSaida', sql.Int, codLocalSaida)
            .input('locChegada', sql.Int, codLocalChegada)
            .input('obs', sql.NVarChar(255), descricaoCarga)
            .input('codVei', sql.Int, codVeiculo)
            .input('horaSaida', sql.NVarChar(10), horaSaida)
            .query(`
              UPDATE startapp_magicroute..Lotes
              SET DataLote = CAST(@dataLote AS DATE),
                  CodigoMotorista = CASE WHEN @codMot > 0 THEN @codMot ELSE CodigoMotorista END,
                  CodigoVeiculo = CASE WHEN @codVei > 0 THEN @codVei ELSE CodigoVeiculo END,
                  CodigoLocalSaida = @locSaida,
                  CodigoLocalChegada = @locChegada,
                  Observacoes = CASE WHEN LEN(@obs) > 0 THEN @obs ELSE Observacoes END,
                  HoraSaidaPrevista = CASE WHEN LEN(@horaSaida) > 0 THEN @horaSaida ELSE HoraSaidaPrevista END
              WHERE IDEmpresa = @idEmp AND IDLote = @idLote
            `);
          rotasAtualizadas++;
        }

        // Buscar entregas já existentes neste lote (indexadas por NumeroPedido)
        const existEntRes = await transaction.request()
          .input('idEmp', sql.Int, idEmp)
          .input('idLote', sql.Int, idLote)
          .query(`
            SELECT NumeroPedido, StatusEntrega, EnderecoEntrega, Bairro, Cidade, UFEntrega, LatitudeEntrega, LongitudeEntrega
            FROM startapp_magicroute..LotesEntregas
            WHERE IDEmpresa = @idEmp AND IDLote = @idLote
          `);

        const mapaExistentes = new Map<string, any>();
        for (const row of existEntRes.recordset) {
          mapaExistentes.set(String(row.NumeroPedido || '').trim(), row);
        }

        const pedidosPlanilha = new Set<string>();
        let entregasInseridas = 0;
        let entregasAtualizadas = 0;
        let entregasPreservadas = 0;
        let entregasRemovidas = 0;

        for (let idx = 0; idx < entregas.length; idx++) {
          const ent = entregas[idx];
          const pedido = String(ent.NumeroPedido || '').trim().slice(0, 50);
          if (!pedido) {
            throw new Error(`Carga #${idLote}: linha ${idx + 1} sem NumeroPedido.`);
          }

          // Evita duplicação caso o mesmo pedido apareça 2x na mesma planilha
          if (pedidosPlanilha.has(pedido)) continue;
          pedidosPlanilha.add(pedido);

          const rawNota = String(ent.NrNotaFiscal || '').trim();
          const nota = (!rawNota || rawNota === '0' || rawNota === '999999' ? pedido : rawNota).slice(0, 50);
          const cliente = String(ent.NomeCliente || '').trim().slice(0, 50);
          if (!cliente) {
            throw new Error(`Carga #${idLote}, Pedido ${pedido}: NomeCliente está vazio.`);
          }

          const nomeRecebimento = String(ent.NomeRecebimento || '').trim().slice(0, 50);
          const endereco = String(ent.EnderecoEntrega || '').trim().slice(0, 255);
          const bairro = String(ent.Bairro || '').trim().slice(0, 50);
          const cidade = String(ent.Cidade || '').trim().slice(0, 50);
          const uf = String(ent.UFEntrega || '').trim().slice(0, 10);
          const cep = String(ent.CEP || '').replace(/\D/g, '').slice(0, 10);
          const tipoPagamento = (String(ent.TipoPagamento || 'A Faturar').trim() || 'A Faturar').slice(0, 50);
          const valor = Number(String(ent.ValorRecebido ?? '0').replace(',', '.')) || 0;

          let obs = String(ent.Observacoes || '').trim();
          const tel = String(ent.TelefoneContato || '').trim();
          if (tel && !obs.includes(tel)) {
            obs = obs ? `${obs} | Tel: ${tel}` : `Tel: ${tel}`;
          }
          obs = obs.slice(0, 255);

          const dataPedFmt = normalizarDataFlexivel(ent.DataPedido || dataCargaFmt.br);
          const dataEntFmt = normalizarDataFlexivel(ent.DataEntrega || dataCargaFmt.br);

          const seqOrig = Number(ent.SequenciaOriginal) > 0 ? Number(ent.SequenciaOriginal) : idx + 1;

          const latRaw = ent.LatitudeEntrega !== undefined && ent.LatitudeEntrega !== null ? String(ent.LatitudeEntrega).trim().replace(',', '.') : '';
          const lngRaw = ent.LongitudeEntrega !== undefined && ent.LongitudeEntrega !== null ? String(ent.LongitudeEntrega).trim().replace(',', '.') : '';
          const hasLatLng = latRaw !== '' && lngRaw !== '' && !isNaN(Number(latRaw)) && !isNaN(Number(lngRaw)) && Number(latRaw) !== 0 && Number(lngRaw) !== 0;

          if (!endereco && !hasLatLng) {
            throw new Error(`Carga #${idLote}, Pedido ${pedido}: informe EnderecoEntrega ou Latitude/Longitude.`);
          }

          const hIni1 = String(ent.HoraRecebimentoInicio1 || '').trim().slice(0, 50);
          const hFim1 = String(ent.HoraRecebimentoFim1 || '').trim().slice(0, 50);
          const hIni2 = String(ent.HoraRecebimentoInicio2 || '').trim().slice(0, 50);
          const hFim2 = String(ent.HoraRecebimentoFim2 || '').trim().slice(0, 50);

          const existente = mapaExistentes.get(pedido);

          if (!existente) {
            await transaction.request()
              .input('idEmp', sql.Int, idEmp)
              .input('idLote', sql.Int, idLote)
              .input('pedido', sql.NVarChar(50), pedido)
              .input('nota', sql.VarChar(50), nota)
              .input('dataPed', sql.VarChar(50), dataPedFmt.br)
              .input('dataEnt', sql.VarChar(50), dataEntFmt.br)
              .input('cliente', sql.VarChar(50), cliente)
              .input('receb', sql.VarChar(50), nomeRecebimento)
              .input('end', sql.NVarChar(255), endereco)
              .input('bairro', sql.NVarChar(50), bairro)
              .input('cidade', sql.NVarChar(50), cidade)
              .input('cep', sql.NVarChar(10), cep)
              .input('uf', sql.NVarChar(10), uf)
              .input('obs', sql.NVarChar(255), obs)
              .input('dataCriacao', sql.NVarChar(50), hojeFmt.br)
              .input('usuCriacao', sql.NVarChar(50), String(codUsu))
              .input('seq', sql.Int, seqOrig)
              .input('pagto', sql.NVarChar(50), tipoPagamento)
              .input('valor', sql.Decimal(18, 2), valor)
              .input('lat', sql.VarChar(100), hasLatLng ? latRaw : null)
              .input('lng', sql.VarChar(100), hasLatLng ? lngRaw : null)
              .input('hIni1', sql.NVarChar(50), hIni1)
              .input('hFim1', sql.NVarChar(50), hFim1)
              .input('hIni2', sql.NVarChar(50), hIni2)
              .input('hFim2', sql.NVarChar(50), hFim2)
              .query(`
                INSERT INTO startapp_magicroute..LotesEntregas (
                  IDEmpresa, IDLote, NumeroPedido, NrNotaFiscal, DataPedido, DataEntrega,
                  NomeCliente, NomeRecebimento, EnderecoEntrega, Bairro, Cidade, CEP, UFEntrega, Pais,
                  StatusEntrega, Observacoes, DataCriacao, UsuarioCriacao, StatusRoteirizacao,
                  SequenciaOriginal, SequenciaRoteirizada, TipoPagamento, ValorRecebido, DocumentoRecebedor,
                  LatitudeEntrega, LongitudeEntrega,
                  HoraRecebimentoInicio1, HoraRecebimentoFim1, HoraRecebimentoInicio2, HoraRecebimentoFim2
                ) VALUES (
                  @idEmp, @idLote, @pedido, @nota, @dataPed, @dataEnt,
                  @cliente, @receb, @end, @bairro, @cidade, @cep, @uf, 'Brasil',
                  'Pendente', @obs, @dataCriacao, @usuCriacao, 'Pendente',
                  @seq, @seq, @pagto, @valor, '',
                  @lat, @lng,
                  @hIni1, @hFim1, @hIni2, @hFim2
                )
              `);
            entregasInseridas++;
          } else {
            const statusAtual = String(existente.StatusEntrega || '').trim().toLowerCase();
            if (statusAtual !== 'pendente' && statusAtual !== '') {
              // Nunca sobrescreve entregas já em transporte ou entregues
              entregasPreservadas++;
              continue;
            }

            // Preserva lat/lng já existente se o endereço não mudou e a planilha não trouxe lat/lng
            const enderecoMudou =
              String(existente.EnderecoEntrega || '').trim().toUpperCase() !== endereco.toUpperCase() ||
              String(existente.Bairro || '').trim().toUpperCase() !== bairro.toUpperCase() ||
              String(existente.Cidade || '').trim().toUpperCase() !== cidade.toUpperCase() ||
              String(existente.UFEntrega || '').trim().toUpperCase() !== uf.toUpperCase();

            const latFinal = hasLatLng
              ? latRaw
              : enderecoMudou
                ? null
                : (existente.LatitudeEntrega || null);
            const lngFinal = hasLatLng
              ? lngRaw
              : enderecoMudou
                ? null
                : (existente.LongitudeEntrega || null);

            await transaction.request()
              .input('idEmp', sql.Int, idEmp)
              .input('idLote', sql.Int, idLote)
              .input('pedido', sql.NVarChar(50), pedido)
              .input('nota', sql.VarChar(50), nota)
              .input('dataPed', sql.VarChar(50), dataPedFmt.br)
              .input('dataEnt', sql.VarChar(50), dataEntFmt.br)
              .input('cliente', sql.VarChar(50), cliente)
              .input('receb', sql.VarChar(50), nomeRecebimento)
              .input('end', sql.NVarChar(255), endereco)
              .input('bairro', sql.NVarChar(50), bairro)
              .input('cidade', sql.NVarChar(50), cidade)
              .input('cep', sql.NVarChar(10), cep)
              .input('uf', sql.NVarChar(10), uf)
              .input('obs', sql.NVarChar(255), obs)
              .input('seq', sql.Int, seqOrig)
              .input('pagto', sql.NVarChar(50), tipoPagamento)
              .input('valor', sql.Decimal(18, 2), valor)
              .input('lat', sql.VarChar(100), latFinal)
              .input('lng', sql.VarChar(100), lngFinal)
              .input('hIni1', sql.NVarChar(50), hIni1)
              .input('hFim1', sql.NVarChar(50), hFim1)
              .input('hIni2', sql.NVarChar(50), hIni2)
              .input('hFim2', sql.NVarChar(50), hFim2)
              .query(`
                UPDATE startapp_magicroute..LotesEntregas
                SET NrNotaFiscal = @nota,
                    DataPedido = @dataPed,
                    DataEntrega = @dataEnt,
                    NomeCliente = @cliente,
                    NomeRecebimento = @receb,
                    EnderecoEntrega = @end,
                    Bairro = @bairro,
                    Cidade = @cidade,
                    CEP = @cep,
                    UFEntrega = @uf,
                    Observacoes = @obs,
                    SequenciaOriginal = @seq,
                    TipoPagamento = @pagto,
                    ValorRecebido = @valor,
                    LatitudeEntrega = @lat,
                    LongitudeEntrega = @lng,
                    HoraRecebimentoInicio1 = CASE WHEN LEN(@hIni1) > 0 THEN @hIni1 ELSE HoraRecebimentoInicio1 END,
                    HoraRecebimentoFim1 = CASE WHEN LEN(@hFim1) > 0 THEN @hFim1 ELSE HoraRecebimentoFim1 END,
                    HoraRecebimentoInicio2 = CASE WHEN LEN(@hIni2) > 0 THEN @hIni2 ELSE HoraRecebimentoInicio2 END,
                    HoraRecebimentoFim2 = CASE WHEN LEN(@hFim2) > 0 THEN @hFim2 ELSE HoraRecebimentoFim2 END
                WHERE IDEmpresa = @idEmp AND IDLote = @idLote AND NumeroPedido = @pedido
              `);
            entregasAtualizadas++;
          }
        }

        // Opcional: remover pedidos pendentes que não vieram na nova planilha
        if (loteJaExiste && removerAusentes) {
          for (const [pedExist, rowExist] of mapaExistentes.entries()) {
            const st = String(rowExist.StatusEntrega || '').trim().toLowerCase();
            if (!pedidosPlanilha.has(pedExist) && (st === 'pendente' || st === '')) {
              await transaction.request()
                .input('idEmp', sql.Int, idEmp)
                .input('idLote', sql.Int, idLote)
                .input('pedido', sql.NVarChar(50), pedExist)
                .query(`
                  DELETE FROM startapp_magicroute..LotesEntregas
                  WHERE IDEmpresa = @idEmp AND IDLote = @idLote AND NumeroPedido = @pedido AND ISNULL(StatusEntrega, 'Pendente') = 'Pendente'
                `);
              entregasRemovidas++;
            }
          }
        }

        resumoRotas.push({
          idLote,
          dataLote: dataCargaFmt.iso,
          acao: loteJaExiste ? 'atualizada' : 'criada',
          entregasInseridas,
          entregasAtualizadas,
          entregasPreservadas,
          entregasRemovidas,
          motoristaCadastrado,
          motoristaCodigo: motoristaCadastrado ? codMotorista : undefined,
          motoristaNome: motoristaCadastrado ? nomeMotorista : undefined,
          motoristaSenhaTemporaria: motoristaCadastrado ? motoristaSenhaTemporaria : undefined,
          veiculoCadastrado,
          aviso: loteEstavaConcluido
            ? `Atenção: Carga #${idLote} já estava marcada como Concluída. Entregas já finalizadas foram preservadas.`
            : undefined,
        });
      }

      await transaction.commit();

      // Registrar log de auditoria por carga
      for (const item of resumoRotas) {
        try {
          const acaoTxt = item.acao === 'criada' ? 'Criou' : 'Atualizou';
          await registrarLogInterno({
            idEmpresa: idEmp,
            idLote: item.idLote,
            usuario: nomeUsu,
            tipoAcao: 'ALTERACAO_ADM',
            descricao: `${acaoTxt} a Rota #${item.idLote} via Excel (${item.entregasInseridas} inseridas, ${item.entregasAtualizadas} atualizadas, ${item.entregasPreservadas} preservadas${item.entregasRemovidas ? `, ${item.entregasRemovidas} removidas` : ''}).`
          });
        } catch (logErr) {
          console.error('Erro ao salvar log de importação de rota via Excel:', logErr);
        }
      }

      res.json({
        sucesso: true,
        rotasCriadas,
        rotasAtualizadas,
        resumo: resumoRotas,
        mensagem: `Importação concluída: ${rotasCriadas} rota(s) criada(s) e ${rotasAtualizadas} atualizada(s).`
      });
    } catch (innerErr: any) {
      await transaction.rollback();
      throw innerErr;
    }
  } catch (err: any) {
    console.error('Erro ao importar rotas via Excel:', err);
    res.status(500).json({ sucesso: false, erro: err.message });
  }
});

/**
 * PATCH /api/entregas/finalizar-lote
 * Dar baixa / finalizar um lote de entrega (Admin)
 */
router.patch('/finalizar-lote', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros obrigatórios.' });
  }

  try {
    const pool = await getPool();
    const usuarioAdmin = req.auth?.nomeUsuario || req.body.UsuarioNome || 'Admin';

    // Encerrar automaticamente qualquer pausa aberta do lote ao dar baixa pelo Admin
    try {
      const closedPausas = await pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('idLote', sql.Int, idLote)
        .query(`
          UPDATE startapp_magicroute..LotesPausas
          SET DataHoraFim = GETDATE(),
              DuracaoMinutos = DATEDIFF(MINUTE, DataHoraInicio, GETDATE())
          OUTPUT INSERTED.*
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND DataHoraFim IS NULL
        `);

      for (const p of closedPausas.recordset || []) {
        await registrarLogInterno({
          idEmpresa,
          idLote,
          usuario: usuarioAdmin,
          tipoAcao: 'PAUSA_FIM',
          descricao: `Encerrou pausa (${p.Motivo}) automaticamente ao dar baixa no lote — duração: ${p.DuracaoMinutos ?? 0} min.`,
        });
      }
    } catch (pausaErr: any) {
      console.error('[ENTREGAS finalizar-lote] Erro ao fechar pausas abertas:', pausaErr?.message);
    }

    await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET Situacao = 'Concluido'
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);

    try {
      await registrarLogInterno({
        idEmpresa,
        idLote,
        usuario: usuarioAdmin,
        tipoAcao: 'ALTERACAO_ADM',
        descricao: `Deu baixa / finalizou o Lote #${idLote}.`
      });
    } catch (logErr) {
      console.error('Erro ao registrar log:', logErr);
    }

    res.json({ sucesso: true, mensagem: 'Lote finalizado com sucesso.' });
  } catch (err: any) {
    console.error('[ENTREGAS finalizar-lote]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao finalizar lote.' });
  }
});

/**
 * PATCH /api/entregas/reabrir-lote
 * Reabre um lote finalizado (Admin)
 */
router.patch('/reabrir-lote', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros obrigatórios.' });
  }

  try {
    const pool = await getPool();
    await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET Situacao = 'Em Aberto'
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);

    try {
      await registrarLogInterno({
        idEmpresa,
        idLote,
        usuario: req.auth?.nomeUsuario || req.body.UsuarioNome || 'Admin',
        tipoAcao: 'ALTERACAO_ADM',
        descricao: `Reabriu o Lote #${idLote}.`
      });
    } catch (logErr) {
      console.error('Erro ao registrar log:', logErr);
    }

    res.json({ sucesso: true, mensagem: 'Lote reaberto com sucesso.' });
  } catch (err: any) {
    console.error('[ENTREGAS reabrir-lote]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao reabrir lote.' });
  }
});

/**
 * GET /api/entregas/lote-info/:idLote
 * Retorna metadados do lote + jornada do motorista + relógio oficial do servidor + cronogramaJornada
 */
router.get('/lote-info/:idLote', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.params.idLote);
  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }

  try {
    const isMotoristaSessao = req.auth?.tipoPessoaAtivo === 'Motorista' || String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';
    const pool = await getPool();
    const ctx = await carregarContextoJornadaLote(pool, idEmpresa, idLote);

    if (!ctx) {
      return res.status(404).json({ sucesso: false, mensagem: 'Lote não encontrado.' });
    }

    if (
      isMotoristaSessao &&
      (Number(ctx.lote.CodigoMotorista) !== Number(req.auth?.codigo || 0) || Number(ctx.lote.LiberadoInicio) !== 1)
    ) {
      return res.status(404).json({ sucesso: false, mensagem: 'Lote não encontrado.' });
    }

    res.json({
      IDLote: ctx.lote.IDLote,
      IDEmpresa: ctx.lote.IDEmpresa,
      DataLote: ctx.lote.DataLote,
      CodigoMotorista: ctx.lote.CodigoMotorista,
      SituacaoLote: ctx.lote.SituacaoLote,
      HoraSaidaPrevista: ctx.lote.HoraSaidaPrevista,
      HoraRetornoPrevista: ctx.lote.HoraRetornoPrevista,
      TempoAtendimento: ctx.lote.TempoAtendimento,
      Observacoes: ctx.lote.Observacoes,
      LiberadoInicio: ctx.lote.LiberadoInicio,
      PermiteFinalizarAlmocoAntes: ctx.lote.PermiteFinalizarAlmocoAntes,
      PermiteIniciarAntes: ctx.lote.PermiteIniciarAntes,
      PermiteEntregarPosExpediente: ctx.lote.PermiteEntregarPosExpediente,
      AlmocoPosicaoJson: ctx.lote.AlmocoPosicaoJson || null,
      servidorAgora: ctx.servidorAgora,
      jornadaMotorista: ctx.jornadaMotorista,
      cronogramaJornada: ctx.cronogramaJornada,
    });
  } catch (err: any) {
    console.error('[ENTREGAS lote-info]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao buscar informações do lote.' });
  }
});

/**
 * PATCH /api/entregas/configuracao-jornada-lote
 * Atualiza flags de controle de jornada do lote e/ou posição manual do almoço (Admin)
 */
router.patch('/configuracao-jornada-lote', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }

  try {
    const pool = await getPool();
    const request = pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote);
    const sets: string[] = [];
    const alteracoesDesc: string[] = [];

    const parseBit = (v: any) => (v === true || v === 1 || v === '1' || v === 'true' ? 1 : 0);

    if (req.body.PermiteIniciarAntes !== undefined) {
      const bitVal = parseBit(req.body.PermiteIniciarAntes);
      request.input('permiteAntes', sql.Bit, bitVal);
      sets.push('PermiteIniciarAntes = @permiteAntes');
      alteracoesDesc.push(`Iniciar antes: ${bitVal ? 'Sim' : 'Não'}`);
    }

    if (req.body.PermiteFinalizarAlmocoAntes !== undefined) {
      const bitVal = parseBit(req.body.PermiteFinalizarAlmocoAntes);
      request.input('permiteAlmoco', sql.Bit, bitVal);
      sets.push('PermiteFinalizarAlmocoAntes = @permiteAlmoco');
      alteracoesDesc.push(`Finalizar almoço antes: ${bitVal ? 'Sim' : 'Não'}`);
    }

    if (req.body.PermiteEntregarPosExpediente !== undefined) {
      const bitVal = parseBit(req.body.PermiteEntregarPosExpediente);
      request.input('permitePos', sql.Bit, bitVal);
      sets.push('PermiteEntregarPosExpediente = @permitePos');
      alteracoesDesc.push(`Entregar pós-expediente: ${bitVal ? 'Sim' : 'Não'}`);
    }

    if (req.body.AlmocoPosicaoJson !== undefined) {
      let jsonStr: string | null = null;
      if (req.body.AlmocoPosicaoJson !== null && req.body.AlmocoPosicaoJson !== '') {
        const parsed = parseAlmocoOverrides(req.body.AlmocoPosicaoJson);
        jsonStr = Object.keys(parsed).length > 0 ? JSON.stringify(parsed) : null;
      }
      request.input('almocoJson', sql.NVarChar(sql.MAX), jsonStr);
      sets.push('AlmocoPosicaoJson = @almocoJson');
      alteracoesDesc.push(jsonStr ? 'Posição do almoço ajustada manualmente' : 'Posição do almoço restaurada para automático');
    }

    if (sets.length === 0) {
      return res.status(400).json({ sucesso: false, mensagem: 'Nenhum parâmetro de jornada informado.' });
    }

    const upd = await request.query(`
      UPDATE startapp_magicroute..Lotes
      SET ${sets.join(', ')}
      WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
    `);

    if (!upd.rowsAffected || upd.rowsAffected[0] === 0) {
      return res.status(404).json({ sucesso: false, mensagem: 'Lote não encontrado.' });
    }

    try {
      await registrarLogInterno({
        idEmpresa,
        idLote,
        usuario: req.auth?.nomeUsuario || 'Admin',
        tipoAcao: 'ALTERACAO_ADM',
        descricao: `Atualizou regras de jornada do Lote #${idLote} (${alteracoesDesc.join(' | ')}).`,
      });
    } catch {}

    const ctx = await carregarContextoJornadaLote(pool, idEmpresa, idLote);

    if (
      ctx &&
      (req.body.AlmocoPosicaoJson !== undefined || req.body.PermiteEntregarPosExpediente !== undefined)
    ) {
      try {
        await persistirCronogramaNoBanco(pool, idEmpresa, idLote, ctx.cronogramaJornada);
      } catch (persistErr: any) {
        console.warn('[ENTREGAS configuracao-jornada-lote] Aviso ao persistir ETAs recalculados:', persistErr?.message);
      }
    }

    res.json({
      sucesso: true,
      PermiteFinalizarAlmocoAntes: ctx?.lote.PermiteFinalizarAlmocoAntes ?? 0,
      PermiteIniciarAntes: ctx?.lote.PermiteIniciarAntes ?? 0,
      PermiteEntregarPosExpediente: ctx?.lote.PermiteEntregarPosExpediente ?? 0,
      AlmocoPosicaoJson: ctx?.lote.AlmocoPosicaoJson || null,
      servidorAgora: ctx?.servidorAgora || null,
      jornadaMotorista: ctx?.jornadaMotorista || null,
      cronogramaJornada: ctx?.cronogramaJornada || null,
    });
  } catch (err: any) {
    console.error('[ENTREGAS configuracao-jornada-lote]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao salvar configuração de jornada do lote.' });
  }
});

/**
 * PATCH /api/entregas/liberar-inicio
 * Libera (1) ou desabilita (0) a rota para aparecer na tela inicial do motorista (Admin)
 */
router.patch('/liberar-inicio', requireAdmin, async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const rawLiberado = req.body.LiberadoInicio;
  const liberadoNum = rawLiberado === true || rawLiberado === 1 || rawLiberado === '1' || rawLiberado === 'true' ? 1 : 0;

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros obrigatórios.' });
  }

  try {
    const pool = await getPool();
    const updateRes = await pool.request()
      .input('liberado', sql.Bit, liberadoNum)
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET LiberadoInicio = @liberado
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);

    if (!updateRes.rowsAffected || updateRes.rowsAffected[0] === 0) {
      return res.status(404).json({ sucesso: false, mensagem: 'Lote não encontrado.' });
    }

    try {
      await registrarLogInterno({
        idEmpresa,
        idLote,
        usuario: req.auth?.nomeUsuario || req.body.UsuarioNome || 'Admin',
        tipoAcao: 'ALTERACAO_ADM',
        descricao: liberadoNum === 1
          ? `Liberou a rota do Lote #${idLote} para o motorista iniciar.`
          : `Desabilitou a rota do Lote #${idLote} da tela inicial do motorista.`
      });
    } catch (logErr) {
      console.error('Erro ao registrar log de liberação:', logErr);
    }

    res.json({
      sucesso: true,
      LiberadoInicio: liberadoNum,
      mensagem: liberadoNum === 1
        ? 'Rota liberada para o motorista iniciar.'
        : 'Rota desabilitada da tela inicial do motorista.'
    });
  } catch (err: any) {
    console.error('[ENTREGAS liberar-inicio]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao atualizar liberação da rota.' });
  }
});

// ==========================================
// Helpers de Validação de Lote, Ownership e Coordenadas
// ==========================================
function isLoteConcluido(situacao?: string | null): boolean {
  return String(situacao || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase() === 'concluido';
}

function parseCoordOpcional(val: any, min: number, max: number): number | null {
  if (val === null || val === undefined) return null;
  const s = String(val).trim().replace(',', '.');
  if (!s || s.toLowerCase() === 'null' || s.toLowerCase() === 'undefined') return null;
  const n = Number(s);
  if (isNaN(n) || n < min || n > max) return null;
  return n;
}

async function validarLoteEAcesso(pool: sql.ConnectionPool, req: Request, idLote: number) {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const loteRes = await pool.request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .input('idLote', sql.Int, idLote)
    .query(`
      SELECT TOP 1 IDLote, CodigoMotorista, ISNULL(Situacao, 'Em Aberto') AS Situacao
      FROM startapp_magicroute..Lotes
      WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
    `);

  if (loteRes.recordset.length === 0) {
    return { errorStatus: 404, errorMsg: 'Lote não encontrado para esta empresa.' };
  }

  const lote = loteRes.recordset[0];
  const isMotoristaSessao =
    req.auth?.tipoPessoaAtivo === 'Motorista' ||
    String(req.auth?.tipoPessoa || '').toUpperCase() === 'M';

  if (isMotoristaSessao && Number(lote.CodigoMotorista) !== Number(req.auth?.codigo)) {
    return { errorStatus: 403, errorMsg: 'Você não tem permissão para acessar este lote.' };
  }

  return { lote, isMotoristaSessao };
}

/**
 * POST /api/entregas/iniciar-retorno-base
 * Registra início do deslocamento de retorno à base (Motorista ou Admin)
 */
router.post('/iniciar-retorno-base', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const nomeBase = String(req.body.NomeBase || '').trim().slice(0, 150);

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }

  try {
    const pool = await getPool();
    const check = await validarLoteEAcesso(pool, req, idLote);
    if (check.errorStatus) {
      return res.status(check.errorStatus).json({ sucesso: false, mensagem: check.errorMsg });
    }

    if (isLoteConcluido(check.lote?.Situacao)) {
      return res.status(400).json({ sucesso: false, mensagem: 'Este lote já foi concluído.' });
    }

    const usuario = req.auth?.nomeUsuario || `Motorista #${req.auth?.codigo || ''}`;
    const descricao = nomeBase
      ? `Iniciou o retorno à base (${nomeBase}) do Lote #${idLote}.`
      : `Iniciou o retorno à base do Lote #${idLote}.`;

    await registrarLogInterno({
      idEmpresa,
      idLote,
      usuario,
      tipoAcao: 'RETORNO_BASE',
      descricao,
    });

    return res.json({ sucesso: true, iniciadoEm: new Date().toISOString() });
  } catch (err: any) {
    console.error('[ENTREGAS iniciar-retorno-base]', err?.message);
    return res.status(500).json({ sucesso: false, mensagem: 'Erro ao registrar retorno à base.' });
  }
});

/**
 * POST /api/entregas/motorista-finalizar-rota
 * Finaliza a rota após chegada à base (Motorista ou Admin)
 */
router.post('/motorista-finalizar-rota', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const lat = parseCoordOpcional(req.body.Latitude, -90, 90);
  const lng = parseCoordOpcional(req.body.Longitude, -180, 180);

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }

  try {
    const pool = await getPool();
    const check = await validarLoteEAcesso(pool, req, idLote);
    if (check.errorStatus) {
      return res.status(check.errorStatus).json({ sucesso: false, mensagem: check.errorMsg });
    }

    // Contar separadamente Entregues, NaoEntregues (status finais de insucesso) e Pendentes bloqueantes
    const resumoRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        SELECT
          SUM(CASE
            WHEN UPPER(LTRIM(RTRIM(ISNULL(StatusEntrega, '')))) IN (
              'ENTREGUE', 'CONCLUIDO', 'CONCLUÍDO', 'FINALIZADA', 'FINALIZADO', 'ENTREGA REALIZADA', 'REALIZADA', 'REALIZADO'
            ) THEN 1 ELSE 0
          END) AS Entregues,
          SUM(CASE
            WHEN UPPER(LTRIM(RTRIM(ISNULL(StatusEntrega, '')))) IN (
              'NAO ENTREGUE', N'NÃO ENTREGUE', 'NAO REALIZADA', N'NÃO REALIZADA',
              'NAO REALIZADO', N'NÃO REALIZADO', 'INSUCESSO',
              'DEVOLVIDA', 'DEVOLVIDO', 'RECUSADA', 'RECUSADO'
            ) THEN 1 ELSE 0
          END) AS NaoEntregues,
          SUM(CASE
            WHEN UPPER(LTRIM(RTRIM(ISNULL(StatusEntrega, '')))) NOT IN (
              'ENTREGUE', 'CONCLUIDO', 'CONCLUÍDO', 'FINALIZADA', 'FINALIZADO', 'ENTREGA REALIZADA', 'REALIZADA', 'REALIZADO',
              'NAO ENTREGUE', N'NÃO ENTREGUE', 'NAO REALIZADA', N'NÃO REALIZADA',
              'NAO REALIZADO', N'NÃO REALIZADO', 'INSUCESSO',
              'DEVOLVIDA', 'DEVOLVIDO', 'RECUSADA', 'RECUSADO'
            ) THEN 1 ELSE 0
          END) AS Pendentes
        FROM startapp_magicroute..LotesEntregas
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);

    const entregues = Number(resumoRes.recordset[0]?.Entregues || 0);
    const naoEntregues = Number(resumoRes.recordset[0]?.NaoEntregues || 0);
    const pendentes = Number(resumoRes.recordset[0]?.Pendentes || 0);

    // Idempotente se já estiver concluído
    if (isLoteConcluido(check.lote?.Situacao)) {
      return res.json({
        sucesso: true,
        mensagem: 'Rota já estava finalizada.',
        entregues,
        naoEntregues,
      });
    }

    if (pendentes > 0) {
      return res.status(400).json({
        sucesso: false,
        mensagem: `Ainda existem ${pendentes} entrega(s) pendente(s) neste lote. Conclua ou registre insucesso em todas antes de finalizar a rota.`,
      });
    }

    const usuario = req.auth?.nomeUsuario || `Motorista #${req.auth?.codigo || ''}`;

    // Fechar qualquer pausa aberta automaticamente
    try {
      const closedPausas = await pool.request()
        .input('idEmpresa', sql.Int, idEmpresa)
        .input('idLote', sql.Int, idLote)
        .query(`
          UPDATE startapp_magicroute..LotesPausas
          SET DataHoraFim = GETDATE(),
              DuracaoMinutos = DATEDIFF(MINUTE, DataHoraInicio, GETDATE())
          OUTPUT INSERTED.*
          WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND DataHoraFim IS NULL
        `);

      for (const p of closedPausas.recordset || []) {
        await registrarLogInterno({
          idEmpresa,
          idLote,
          usuario,
          tipoAcao: 'PAUSA_FIM',
          descricao: `Encerrou pausa (${p.Motivo}) automaticamente ao finalizar a rota — duração: ${p.DuracaoMinutos ?? 0} min.`,
        });
      }
    } catch (pausaErr: any) {
      console.error('[motorista-finalizar-rota] Erro ao fechar pausas abertas:', pausaErr?.message);
    }

    // Concluir lote
    await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        UPDATE startapp_magicroute..Lotes
        SET Situacao = 'Concluido'
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
      `);

    // Gravar ponto GPS final 'RETORNO' se coordenadas válidas
    if (lat !== null && lng !== null && !(lat === 0 && lng === 0)) {
      try {
        await pool.request()
          .input('idEmpresa', sql.Int, idEmpresa)
          .input('idLote', sql.Int, idLote)
          .input('numeroPedido', sql.VarChar(100), 'RETORNO')
          .input('latitude', sql.Float, lat)
          .input('longitude', sql.Float, lng)
          .input('accuracy', sql.Float, 0)
          .query(`
            BEGIN TRANSACTION;
            INSERT INTO startapp_magicroute..caminhos_gps (ID, IDEmpresa, IDLote, NumeroPedido, Latitude, Longitude, Accuracy)
            SELECT ISNULL(MAX(ID), 0) + 1, @idEmpresa, @idLote, @numeroPedido, @latitude, @longitude, @accuracy
            FROM startapp_magicroute..caminhos_gps WITH (UPDLOCK, HOLDLOCK);
            COMMIT TRANSACTION;
          `);
      } catch (gpsErr: any) {
        console.error('[motorista-finalizar-rota] Aviso ao gravar ponto GPS final RETORNO:', gpsErr?.message);
      }
    }

    const resumoLog = naoEntregues > 0
      ? `${entregues} entregue(s) e ${naoEntregues} não entregue(s)`
      : `${entregues} entregue(s)`;

    await registrarLogInterno({
      idEmpresa,
      idLote,
      usuario,
      tipoAcao: 'ROTA_FINALIZADA',
      descricao: `Chegou na base e finalizou a rota do Lote #${idLote} (${resumoLog}).`,
    });

    return res.json({
      sucesso: true,
      mensagem: 'Rota finalizada com sucesso!',
      entregues,
      naoEntregues,
    });
  } catch (err: any) {
    console.error('[ENTREGAS motorista-finalizar-rota]', err?.message);
    return res.status(500).json({ sucesso: false, mensagem: 'Erro ao finalizar rota.' });
  }
});

// ==========================================
// PAUSAS NA ROTA (LotesPausas)
// ==========================================

/**
 * GET /api/entregas/pausas/:idLote
 * Lista todas as pausas de um lote (ordenadas por DataHoraInicio ASC, ID ASC)
 */
router.get('/pausas/:idLote', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.params.idLote);

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }

  try {
    const pool = await getPool();
    const check = await validarLoteEAcesso(pool, req, idLote);
    if (check.errorStatus) {
      return res.status(check.errorStatus).json({ sucesso: false, mensagem: check.errorMsg });
    }

    const empFusoRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`SELECT TOP 1 FusoHorario FROM startapp_magicroute..Empresas WHERE IDEmpresa = @idEmpresa`);
    const fusoEmpresa = sanitizarFusoHorario(empFusoRes.recordset[0]?.FusoHorario || DEFAULT_FUSO_HORARIO);

    const result = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        SELECT
          ID,
          IDEmpresa,
          IDLote,
          CodigoMotorista,
          NomeMotorista,
          Motivo,
          Descricao,
          CONVERT(varchar(33), DataHoraInicio, 126) AS DataHoraInicioISO,
          DataHoraInicio,
          CONVERT(varchar(33), DataHoraFim, 126) AS DataHoraFimISO,
          DataHoraFim,
          CASE
            WHEN DataHoraFim IS NULL THEN DATEDIFF(MINUTE, DataHoraInicio, GETDATE())
            ELSE ISNULL(DuracaoMinutos, DATEDIFF(MINUTE, DataHoraInicio, DataHoraFim))
          END AS DuracaoMinutos,
          CASE
            WHEN DataHoraFim IS NULL THEN DATEDIFF(SECOND, DataHoraInicio, GETDATE())
            ELSE DATEDIFF(SECOND, DataHoraInicio, DataHoraFim)
          END AS DuracaoSegundosAtual,
          DATEDIFF(SECOND, DataHoraInicio, GETDATE()) AS SegundosDesdeInicio,
          CASE
            WHEN DataHoraFim IS NULL THEN NULL
            ELSE DATEDIFF(SECOND, DataHoraFim, GETDATE())
          END AS SegundosDesdeFim,
          Latitude,
          Longitude,
          DestinoDescanso,
          DuracaoMinimaMinutos
        FROM startapp_magicroute..LotesPausas
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote
        ORDER BY DataHoraInicio ASC, ID ASC
      `);

    const pausasComFuso = (result.recordset || []).map((p: any) => {
      const temFim =
        p.DataHoraFim != null && p.SegundosDesdeFim !== null && p.SegundosDesdeFim !== undefined;
      const dataInicioFusoISO = calcularDataFusoPorSegundosDecorridos(fusoEmpresa, Number(p.SegundosDesdeInicio || 0));
      const dataFimFusoISO = temFim
        ? calcularDataFusoPorSegundosDecorridos(fusoEmpresa, Number(p.SegundosDesdeFim || 0))
        : null;
      return {
        ...p,
        DataInicioFusoISO: dataInicioFusoISO,
        DataFimFusoISO: dataFimFusoISO,
        HoraInicioFuso: calcularHoraFusoPorSegundosDecorridos(fusoEmpresa, Number(p.SegundosDesdeInicio || 0)),
        HoraFimFuso: temFim
          ? calcularHoraFusoPorSegundosDecorridos(fusoEmpresa, Number(p.SegundosDesdeFim || 0))
          : null,
      };
    });

    return res.json(pausasComFuso);
  } catch (err: any) {
    console.error('[ENTREGAS pausas GET]', err?.message);
    return res.status(500).json({ sucesso: false, mensagem: 'Erro ao buscar pausas do lote.' });
  }
});

/**
 * POST /api/entregas/pausas/iniciar
 * Inicia uma pausa na rota do lote (suporta DestinoDescanso e grava DuracaoMinimaMinutos para almoço)
 */
router.post('/pausas/iniciar', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const motivo = String(req.body.Motivo || '').trim();
  const descricao = String(req.body.Descricao || '').trim();
  const lat = parseCoordOpcional(req.body.Latitude, -90, 90);
  const lng = parseCoordOpcional(req.body.Longitude, -180, 180);
  const destinoDescansoRaw = String(req.body.DestinoDescanso || '').trim().toUpperCase();
  const destinosValidos = ['DORMIR_PROXIMO', 'BASE', 'CASA'];

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }
  if (!motivo) {
    return res.status(400).json({ sucesso: false, mensagem: 'Motivo da pausa é obrigatório.' });
  }
  if (motivo.length > 60) {
    return res.status(400).json({ sucesso: false, mensagem: 'Motivo da pausa deve ter no máximo 60 caracteres.' });
  }
  if (motivo.toLowerCase() === 'outro' && !descricao) {
    return res.status(400).json({ sucesso: false, mensagem: 'Informe a descrição quando o motivo for "Outro".' });
  }
  if (descricao.length > 500) {
    return res.status(400).json({ sucesso: false, mensagem: 'Descrição da pausa deve ter no máximo 500 caracteres.' });
  }
  if (destinoDescansoRaw && !destinosValidos.includes(destinoDescansoRaw)) {
    return res.status(400).json({ sucesso: false, mensagem: 'DestinoDescanso inválido.' });
  }
  const destinoDescanso = destinoDescansoRaw || null;

  try {
    const pool = await getPool();
    const check = await validarLoteEAcesso(pool, req, idLote);
    if (check.errorStatus) {
      return res.status(check.errorStatus).json({ sucesso: false, mensagem: check.errorMsg });
    }

    if (isLoteConcluido(check.lote?.Situacao)) {
      return res.status(400).json({ sucesso: false, mensagem: 'Não é possível iniciar pausa em um lote já concluído.' });
    }

    const abertaRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .query(`
        SELECT TOP 1 ID
        FROM startapp_magicroute..LotesPausas
        WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND DataHoraFim IS NULL
      `);

    if (abertaRes.recordset.length > 0) {
      return res.status(409).json({ sucesso: false, mensagem: 'Já existe uma pausa em andamento neste lote.' });
    }

    const codMotorista = check.isMotoristaSessao
      ? Number(req.auth?.codigo || 0)
      : Number(check.lote?.CodigoMotorista || req.auth?.codigo || 0);
    const nomeMotorista = String(req.auth?.nomeUsuario || `Motorista #${codMotorista}`).trim().slice(0, 150);

    // Validar residência cadastrada no servidor quando DestinoDescanso === 'CASA'
    // e obter duração mínima do almoço quando motivo for Almoço/Alimentação
    let duracaoMinimaMinutos: number | null = null;
    if (destinoDescanso === 'CASA' || isMotivoAlmoco(motivo)) {
      const jornadaInfo = await obterJornadaEfetivaMotorista(pool, idEmpresa, codMotorista);

      if (destinoDescanso === 'CASA' && !jornadaInfo.residencia.temResidencia) {
        return res.status(400).json({
          sucesso: false,
          codigo: 'RESIDENCIA_NAO_CADASTRADA',
          mensagem: 'Endereço de residência não cadastrado para este motorista.',
        });
      }

      if (isMotivoAlmoco(motivo)) {
        const agora = obterAgoraServidor(jornadaInfo.fusoHorario);
        const diaHoje = jornadaInfo.grade[String(agora.diaSemana) as DiaSemanaKey];
        const durDia = diaHoje ? calcularDuracaoAlmocoMin(diaHoje) : 60;
        duracaoMinimaMinutos = durDia > 0 ? durDia : 60;
      }
    }

    const insertRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .input('codMot', sql.Int, codMotorista)
      .input('nomeMot', sql.NVarChar(150), nomeMotorista)
      .input('motivo', sql.NVarChar(60), motivo)
      .input('descricao', sql.NVarChar(500), descricao || null)
      .input('lat', sql.Float, lat !== null && lng !== null && !(lat === 0 && lng === 0) ? lat : null)
      .input('lng', sql.Float, lat !== null && lng !== null && !(lat === 0 && lng === 0) ? lng : null)
      .input('destinoDescanso', sql.NVarChar(40), destinoDescanso)
      .input('duracaoMinima', sql.Int, duracaoMinimaMinutos)
      .query(`
        INSERT INTO startapp_magicroute..LotesPausas (
          IDEmpresa, IDLote, CodigoMotorista, NomeMotorista, Motivo, Descricao, DataHoraInicio, Latitude, Longitude,
          DestinoDescanso, DuracaoMinimaMinutos
        )
        OUTPUT
          INSERTED.*,
          CONVERT(varchar(33), INSERTED.DataHoraInicio, 126) AS DataHoraInicioISO,
          0 AS DuracaoSegundosAtual
        VALUES (
          @idEmpresa, @idLote, @codMot, @nomeMot, @motivo, @descricao, GETDATE(), @lat, @lng,
          @destinoDescanso, @duracaoMinima
        )
      `);

    const pausa = insertRes.recordset[0];

    await registrarLogInterno({
      idEmpresa,
      idLote,
      usuario: nomeMotorista,
      tipoAcao: 'PAUSA_INICIO',
      descricao: descricao
        ? `Iniciou pausa na rota (${motivo}${destinoDescanso ? ` - ${destinoDescanso}` : ''}): ${descricao}`
        : `Iniciou pausa na rota (${motivo}${destinoDescanso ? ` - ${destinoDescanso}` : ''}).`,
    });

    return res.status(201).json({ sucesso: true, pausa });
  } catch (err: any) {
    console.error('[ENTREGAS pausas/iniciar]', err?.message);
    return res.status(500).json({ sucesso: false, mensagem: 'Erro ao iniciar pausa.' });
  }
});

/**
 * POST /api/entregas/pausas/finalizar
 * Finaliza a pausa aberta no lote (valida trava de almoço e descanso pós-expediente para motorista)
 */
router.post('/pausas/finalizar', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  const idLote = Number(req.body.IDLote);
  const idPausaRaw = req.body.IDPausa !== undefined && req.body.IDPausa !== null && req.body.IDPausa !== ''
    ? Number(req.body.IDPausa)
    : null;

  if (!idEmpresa || !idLote || isNaN(idLote)) {
    return res.status(400).json({ sucesso: false, mensagem: 'IDLote inválido.' });
  }

  try {
    const pool = await getPool();
    const check = await validarLoteEAcesso(pool, req, idLote);
    if (check.errorStatus) {
      return res.status(check.errorStatus).json({ sucesso: false, mensagem: check.errorMsg });
    }

    // Ler pausa aberta primeiro usando DATEDIFF(SECOND, DataHoraInicio, GETDATE()) no SQL Server (imune a diferenças de fuso Node vs SQL)
    const rFind = pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote);

    let extraFilter = '';
    if (idPausaRaw !== null && !isNaN(idPausaRaw) && idPausaRaw > 0) {
      rFind.input('idPausa', sql.Int, idPausaRaw);
      extraFilter = ' AND ID = @idPausa';
    }

    const openRes = await rFind.query(`
      SELECT TOP 1
        ID, Motivo, DestinoDescanso, DuracaoMinimaMinutos,
        DATEDIFF(SECOND, DataHoraInicio, GETDATE()) AS SegundosDecorridos
      FROM startapp_magicroute..LotesPausas
      WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND DataHoraFim IS NULL${extraFilter}
      ORDER BY ID DESC
    `);

    if (openRes.recordset.length === 0) {
      return res.status(404).json({ sucesso: false, mensagem: 'Nenhuma pausa ativa encontrada para este lote.' });
    }

    const pausaAberta = openRes.recordset[0];

    // Enforcement Server-Side para motorista
    if (check.isMotoristaSessao) {
      const ctx = await carregarContextoJornadaLote(pool, idEmpresa, idLote);
      if (ctx) {
        const segsDec = Math.max(0, Number(pausaAberta.SegundosDecorridos || 0));
        const dataInicioFusoISO = calcularDataFusoPorSegundosDecorridos(ctx.fusoHorario, segsDec);
        const val = validarFinalizarPausa({
          motivo: String(pausaAberta.Motivo || ''),
          destinoDescanso: pausaAberta.DestinoDescanso || null,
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

        if (!val.permitido) {
          return res.status(403).json({
            sucesso: false,
            codigo: val.codigo,
            mensagem: val.mensagem,
            segundosRestantes: val.segundosRestantes,
            duracaoMinimaMinutos: val.duracaoMinimaMinutos,
            liberadoEm: val.liberadoEm,
            liberadoAPartirDe: val.liberadoAPartirDe,
          });
        }
      }
    }

    const rFin = pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('idLote', sql.Int, idLote)
      .input('idPausaAlvo', sql.Int, Number(pausaAberta.ID));

    const updRes = await rFin.query(`
      UPDATE startapp_magicroute..LotesPausas
      SET DataHoraFim = GETDATE(),
          DuracaoMinutos = DATEDIFF(MINUTE, DataHoraInicio, GETDATE())
      OUTPUT
        INSERTED.*,
        CONVERT(varchar(33), INSERTED.DataHoraInicio, 126) AS DataHoraInicioISO,
        CONVERT(varchar(33), INSERTED.DataHoraFim, 126) AS DataHoraFimISO
      WHERE IDEmpresa = @idEmpresa AND IDLote = @idLote AND ID = @idPausaAlvo AND DataHoraFim IS NULL
    `);

    if (updRes.recordset.length === 0) {
      return res.status(404).json({ sucesso: false, mensagem: 'Nenhuma pausa ativa encontrada para este lote.' });
    }

    const pausa = updRes.recordset[0];
    const usuario = req.auth?.nomeUsuario || `Motorista #${req.auth?.codigo || ''}`;

    await registrarLogInterno({
      idEmpresa,
      idLote,
      usuario,
      tipoAcao: 'PAUSA_FIM',
      descricao: `Retomou a rota após pausa (${pausa.Motivo}) — duração: ${pausa.DuracaoMinutos ?? 0} min.`,
    });

    return res.status(200).json({ sucesso: true, pausa });
  } catch (err: any) {
    console.error('[ENTREGAS pausas/finalizar]', err?.message);
    return res.status(500).json({ sucesso: false, mensagem: 'Erro ao finalizar pausa.' });
  }
});

export default router;
