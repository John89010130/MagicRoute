import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { requireAdmin } from '../middleware/auth';

const router = Router();

function obterDataAtualSP(): { ano: number; mes: number; dia: number; dataISO: string; dataBR: string } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value || String(now.getFullYear());
  const month = parts.find((p) => p.type === 'month')?.value || String(now.getMonth() + 1).padStart(2, '0');
  const day = parts.find((p) => p.type === 'day')?.value || String(now.getDate()).padStart(2, '0');
  return {
    ano: Number(year),
    mes: Number(month),
    dia: Number(day),
    dataISO: `${year}-${month}-${day}`,
    dataBR: `${day}/${month}/${year}`,
  };
}

export async function obterDadosDashboardEmpresa(idEmpresa: number): Promise<any[]> {
  const pool = await getPool();
  const { ano, mes, dataISO } = obterDataAtualSP();

  const [dashRes, extrasRes] = await Promise.all([
    pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`SELECT * FROM startapp_magicroute..DadosDashBoard(@idEmpresa)`),
    pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('ano', sql.Int, ano)
      .input('mes', sql.Int, mes)
      .input('hojeISO', sql.VarChar(10), dataISO)
      .query(`
        SELECT
          COUNT(CASE
            WHEN YEAR(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = @ano
             AND MONTH(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = @mes
             AND UPPER(LTRIM(RTRIM(ISNULL(le.StatusEntrega, '')))) IN ('ENTREGUE', 'CONCLUIDO', 'CONCLUÍDO', 'FINALIZADA', 'FINALIZADO', 'ENTREGA REALIZADA')
            THEN 1
          END) AS EntregasRealizadasMes,
          COUNT(CASE
            WHEN YEAR(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = @ano
             AND MONTH(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = @mes
             AND UPPER(LTRIM(RTRIM(ISNULL(le.StatusEntrega, '')))) IN ('NAO ENTREGUE', 'NÃO ENTREGUE', 'NAO REALIZADA', 'NÃO REALIZADA', 'INSUCESSO', 'DEVOLVIDA', 'RECUSADA')
            THEN 1
          END) AS NaoEntregueMes,
          COUNT(CASE
            WHEN COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE)) = TRY_CAST(@hojeISO AS DATE)
             AND UPPER(LTRIM(RTRIM(ISNULL(le.StatusEntrega, '')))) IN ('NAO ENTREGUE', 'NÃO ENTREGUE', 'NAO REALIZADA', 'NÃO REALIZADA', 'INSUCESSO', 'DEVOLVIDA', 'RECUSADA')
            THEN 1
          END) AS NaoEntregueDia
        FROM startapp_magicroute..LotesEntregas le
        INNER JOIN startapp_magicroute..Lotes l
          ON l.IDEmpresa = le.IDEmpresa AND l.IDLote = le.IDLote
        WHERE le.IDEmpresa = @idEmpresa
      `),
  ]);

  const extras = extrasRes.recordset[0] || {};
  const extraFields = {
    EntregasRealizadasMes: Number(extras.EntregasRealizadasMes || 0),
    NaoEntregueMes: Number(extras.NaoEntregueMes || 0),
    NaoEntregueDia: Number(extras.NaoEntregueDia || 0),
  };

  const rows = dashRes.recordset || [];
  if (rows.length > 0) {
    return rows.map((r: any, idx: number) => (idx === 0 ? { ...r, ...extraFields } : r));
  }
  return [extraFields];
}

/**
 * GET /api/dashboard
 * Retorna KPIs do dashboard (restrito a Admin, idEmpresa sempre do JWT)
 */
router.get('/', requireAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(401).json({ mensagem: 'Empresa não identificada no token.' });
    }
    const dados = await obterDadosDashboardEmpresa(idEmpresa);
    res.json(dados);
  } catch (err: any) {
    console.error('[DASHBOARD]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao buscar dados do dashboard.' });
  }
});

export default router;
