import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';

const router = Router();

/**
 * POST /api/gps/gps-point
 * Grava uma nova coordenada GPS de trajeto com lock de concorrência e parâmetros seguros
 */
router.post('/gps-point', async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.body.IDEmpresa || req.body.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      res.status(400).json({ message: 'IDEmpresa é obrigatório e numérico' });
      return;
    }

    const idLote = Number(req.body.IDLote || req.body.idLote);
    if (!idLote || isNaN(idLote)) {
      res.status(400).json({ message: 'IDLote é obrigatório e numérico' });
      return;
    }

    const numeroPedido = String(req.body.NumeroPedido || req.body.numeroPedido || '').trim();
    if (!numeroPedido) {
      res.status(400).json({ message: 'NumeroPedido é obrigatório' });
      return;
    }

    const latitude = Number(req.body.Latitude);
    const longitude = Number(req.body.Longitude);
    const accuracy = Number(req.body.Accuracy || 0);

    if (isNaN(latitude) || isNaN(longitude)) {
      res.status(400).json({ message: 'Latitude e Longitude inválidas' });
      return;
    }

    const pool = await getPool();
    const request = pool.request();
    request.input('idEmpresa', sql.Int, idEmpresa);
    request.input('idLote', sql.Int, idLote);
    request.input('numeroPedido', sql.VarChar(100), numeroPedido);
    request.input('latitude', sql.Float, latitude);
    request.input('longitude', sql.Float, longitude);
    request.input('accuracy', sql.Float, isNaN(accuracy) ? 0 : accuracy);

    await request.query(`
      BEGIN TRANSACTION;
      INSERT INTO startapp_magicroute..caminhos_gps (ID, IDEmpresa, IDLote, NumeroPedido, Latitude, Longitude, Accuracy)
      SELECT ISNULL(MAX(ID), 0) + 1, @idEmpresa, @idLote, @numeroPedido, @latitude, @longitude, @accuracy
      FROM startapp_magicroute..caminhos_gps WITH (UPDLOCK, HOLDLOCK);
      COMMIT TRANSACTION;
    `);

    res.json({ sucesso: true });
  } catch (error: any) {
    console.error('[GPS] Erro ao gravar ponto GPS:', error?.message || error);
    res.status(500).json({ sucesso: false, message: 'Erro ao gravar ponto GPS' });
  }
});

/**
 * GET /api/gps/gps-points/:idLote
 * Recupera coordenadas registradas para um lote isoladas por empresa (multi-tenant)
 */
router.get('/gps-points/:idLote', async (req: Request, res: Response) => {
  try {
    const idLote = Number(req.params.idLote);
    if (!idLote || isNaN(idLote)) {
      res.status(400).json({ message: 'idLote é obrigatório e numérico' });
      return;
    }

    const rawEmp = req.query.idEmpresa ?? req.query.IdEmpresa ?? req.query.IDEmpresa;
    const idEmpresa = rawEmp !== undefined && String(rawEmp).trim() !== '' ? Number(rawEmp) : null;

    const pool = await getPool();
    const request = pool.request();
    request.input('idLote', sql.Int, idLote);

    let whereClause = 'WHERE IDLote = @idLote';
    if (idEmpresa !== null && !isNaN(idEmpresa) && idEmpresa > 0) {
      request.input('idEmpresa', sql.Int, idEmpresa);
      whereClause += ' AND IDEmpresa = @idEmpresa';
    }

    const result = await request.query(`
      SELECT ID, IDEmpresa, IDLote, NumeroPedido, Latitude, Longitude, Accuracy,
             CONVERT(varchar, DataRegistro, 126) as DataRegistroISO,
             DataRegistro
      FROM startapp_magicroute..caminhos_gps
      ${whereClause}
      ORDER BY ID ASC
    `);

    res.json(result.recordset);
  } catch (error: any) {
    console.error('[GPS] Erro ao buscar pontos GPS:', error?.message || error);
    res.status(500).json({ message: 'Erro ao buscar pontos GPS' });
  }
});

export default router;
