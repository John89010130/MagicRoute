import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';

const router = Router();

/**
 * Função utilitária parametrizada para registrar log no SQL Server.
 */
export async function registrarLogInterno(params: {
  idEmpresa: number;
  idLote: number | null;
  usuario: string;
  tipoAcao: string;
  descricao: string;
}) {
  try {
    const pool = await getPool();
    await pool.request()
      .input('idEmpresa', sql.Int, Number(params.idEmpresa))
      .input('idLote', sql.Int, params.idLote ? Number(params.idLote) : null)
      .input('usuario', sql.NVarChar(150), String(params.usuario || 'Sistema').slice(0, 150))
      .input('tipoAcao', sql.NVarChar(60), String(params.tipoAcao || 'ACAO').slice(0, 60))
      .input('descricao', sql.NVarChar(sql.MAX), String(params.descricao || ''))
      .query(`
        INSERT INTO startapp_magicroute..LogsMagicRoute (IDEmpresa, IDLote, Usuario, TipoAcao, Descricao, DataCriacao, Lido)
        VALUES (@idEmpresa, @idLote, @usuario, @tipoAcao, @descricao, GETDATE(), 0)
      `);
  } catch (err: any) {
    console.error('[ERRO REGISTRAR LOG]', err?.message);
  }
}

/**
 * POST /api/logs/criar
 */
router.post('/criar', async (req: Request, res: Response) => {
  const idEmpresa = Number(req.auth?.idEmpresa);
  if (!idEmpresa || isNaN(idEmpresa)) {
    return res.status(401).json({ sucesso: false, erro: 'Sessão inválida.' });
  }

  const { IDLote, Usuario, TipoAcao, Descricao } = req.body;
  await registrarLogInterno({
    idEmpresa,
    idLote: IDLote ? Number(IDLote) : null,
    usuario: Usuario || req.auth?.nomeUsuario || 'Sistema',
    tipoAcao: TipoAcao || 'OUTRO',
    descricao: Descricao || '',
  });

  return res.json({ sucesso: true });
});

/**
 * GET /api/logs
 */
router.get('/', async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(401).json({ sucesso: false, erro: 'Sessão inválida.' });
    }

    const idLote = req.query.IDLote ? Number(req.query.IDLote) : null;
    const apenasNaoLidos = req.query.ApenasNaoLidos === 'true';
    const limiteRaw = req.query.Limite ? Number(req.query.Limite) : 50;
    const limite = Math.max(1, Math.min(200, isNaN(limiteRaw) ? 50 : limiteRaw));

    const pool = await getPool();
    const request = pool.request()
      .input('limite', sql.Int, limite)
      .input('idEmpresa', sql.Int, idEmpresa);

    let where = 'WHERE IDEmpresa = @idEmpresa';
    if (idLote !== null && !isNaN(idLote)) {
      request.input('idLote', sql.Int, idLote);
      where += ' AND IDLote = @idLote';
    }
    if (apenasNaoLidos) {
      where += ' AND Lido = 0';
    }

    const result = await request.query(`
      SELECT TOP (@limite) IDLog, IDEmpresa, IDLote, Usuario, TipoAcao, Descricao, DataCriacao, Lido
      FROM startapp_magicroute..LogsMagicRoute
      ${where}
      ORDER BY IDLog DESC
    `);

    res.json(result.recordset);
  } catch (err: any) {
    console.error('[ERRO BUSCAR LOGS]', err?.message);
    res.status(500).json({ sucesso: false, erro: 'Erro ao buscar logs.' });
  }
});

/**
 * POST /api/logs/marcar-lidos
 */
router.post('/marcar-lidos', async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(401).json({ sucesso: false, erro: 'Sessão inválida.' });
    }

    const { IDLote, IDs } = req.body;
    const pool = await getPool();
    const request = pool.request().input('idEmpresa', sql.Int, idEmpresa);
    let where = 'WHERE IDEmpresa = @idEmpresa AND Lido = 0';

    const cleanLote = Number(IDLote);
    if (IDLote !== undefined && IDLote !== null && IDLote !== 'undefined' && IDLote !== 'null' && !isNaN(cleanLote)) {
      request.input('idLote', sql.Int, cleanLote);
      where += ' AND IDLote = @idLote';
    }

    if (Array.isArray(IDs) && IDs.length > 0) {
      const validIds = IDs.map(Number).filter((id) => Number.isInteger(id) && id > 0);
      if (validIds.length > 0) {
        const placeholders = validIds.map((val, i) => {
          request.input(`id${i}`, sql.Int, val);
          return `@id${i}`;
        });
        where += ` AND IDLog IN (${placeholders.join(',')})`;
      }
    }

    await request.query(`
      UPDATE startapp_magicroute..LogsMagicRoute
      SET Lido = 1
      ${where}
    `);

    res.json({ sucesso: true });
  } catch (err: any) {
    console.error('[ERRO MARCAR LIDOS]', err?.message);
    res.status(500).json({ sucesso: false, erro: 'Erro ao marcar logs como lidos.' });
  }
});

export default router;
