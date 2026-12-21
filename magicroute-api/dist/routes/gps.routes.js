"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const database_1 = require("../config/database");
const router = (0, express_1.Router)();
/**
 * POST /api/gps/gps-point
 * Grava uma nova coordenada GPS de trajeto com lock de concorrência e parâmetros seguros
 */
router.post('/gps-point', async (req, res) => {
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
        const pool = await (0, database_1.getPool)();
        const request = pool.request();
        request.input('idEmpresa', database_1.sql.Int, idEmpresa);
        request.input('idLote', database_1.sql.Int, idLote);
        request.input('numeroPedido', database_1.sql.VarChar(100), numeroPedido);
        request.input('latitude', database_1.sql.Float, latitude);
        request.input('longitude', database_1.sql.Float, longitude);
        request.input('accuracy', database_1.sql.Float, isNaN(accuracy) ? 0 : accuracy);
        await request.query(`
      BEGIN TRANSACTION;
      INSERT INTO startapp_magicroute..caminhos_gps (ID, IDEmpresa, IDLote, NumeroPedido, Latitude, Longitude, Accuracy)
      SELECT ISNULL(MAX(ID), 0) + 1, @idEmpresa, @idLote, @numeroPedido, @latitude, @longitude, @accuracy
      FROM startapp_magicroute..caminhos_gps WITH (UPDLOCK, HOLDLOCK);
      COMMIT TRANSACTION;
    `);
        res.json({ sucesso: true });
    }
    catch (error) {
        console.error('[GPS] Erro ao gravar ponto GPS:', error?.message || error);
        res.status(500).json({ sucesso: false, message: 'Erro ao gravar ponto GPS' });
    }
});
/**
 * GET /api/gps/gps-points/:idLote
 * Recupera coordenadas registradas para um lote isoladas por empresa (multi-tenant)
 */
router.get('/gps-points/:idLote', async (req, res) => {
    try {
        const idLote = Number(req.params.idLote);
        if (!idLote || isNaN(idLote)) {
            res.status(400).json({ message: 'idLote é obrigatório e numérico' });
            return;
        }
        const rawEmp = req.query.idEmpresa ?? req.query.IdEmpresa ?? req.query.IDEmpresa;
        const idEmpresa = rawEmp !== undefined && String(rawEmp).trim() !== '' ? Number(rawEmp) : null;
        const pool = await (0, database_1.getPool)();
        const request = pool.request();
        request.input('idLote', database_1.sql.Int, idLote);
        let whereClause = 'WHERE IDLote = @idLote';
        if (idEmpresa !== null && !isNaN(idEmpresa) && idEmpresa > 0) {
            request.input('idEmpresa', database_1.sql.Int, idEmpresa);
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
    }
    catch (error) {
        console.error('[GPS] Erro ao buscar pontos GPS:', error?.message || error);
        res.status(500).json({ message: 'Erro ao buscar pontos GPS' });
    }
});
exports.default = router;
//# sourceMappingURL=gps.routes.js.map