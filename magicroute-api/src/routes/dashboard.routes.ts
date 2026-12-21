import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { requireAdmin } from '../middleware/auth';

const router = Router();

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
    const pool = await getPool();
    const result = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`SELECT * FROM startapp_magicroute..DadosDashBoard(@idEmpresa)`);
    res.json(result.recordset);
  } catch (err: any) {
    console.error('[DASHBOARD]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao buscar dados do dashboard.' });
  }
});

export default router;
