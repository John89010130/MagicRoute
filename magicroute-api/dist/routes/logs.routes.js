"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registrarLogInterno = registrarLogInterno;
const express_1 = require("express");
const database_1 = require("../config/database");
const router = (0, express_1.Router)();
/**
 * Função utilitária parametrizada para registrar log no SQL Server.
 */
async function registrarLogInterno(params) {
    try {
        const pool = await (0, database_1.getPool)();
        await pool.request()
            .input('idEmpresa', database_1.sql.Int, Number(params.idEmpresa))
            .input('idLote', database_1.sql.Int, params.idLote ? Number(params.idLote) : null)
            .input('usuario', database_1.sql.NVarChar(150), String(params.usuario || 'Sistema').slice(0, 150))
            .input('tipoAcao', database_1.sql.NVarChar(60), String(params.tipoAcao || 'ACAO').slice(0, 60))
            .input('descricao', database_1.sql.NVarChar(database_1.sql.MAX), String(params.descricao || ''))
            .query(`
        INSERT INTO startapp_magicroute..LogsMagicRoute (IDEmpresa, IDLote, Usuario, TipoAcao, Descricao, DataCriacao, Lido)
        VALUES (@idEmpresa, @idLote, @usuario, @tipoAcao, @descricao, GETDATE(), 0)
      `);
    }
    catch (err) {
        console.error('[ERRO REGISTRAR LOG]', err?.message);
    }
}
/**
 * POST /api/logs/criar
 */
router.post('/criar', async (req, res) => {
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
router.get('/', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        if (!idEmpresa || isNaN(idEmpresa)) {
            return res.status(401).json({ sucesso: false, erro: 'Sessão inválida.' });
        }
        const idLote = req.query.IDLote ? Number(req.query.IDLote) : null;
        const apenasNaoLidos = req.query.ApenasNaoLidos === 'true';
        const limiteRaw = req.query.Limite ? Number(req.query.Limite) : 50;
        const limite = Math.max(1, Math.min(200, isNaN(limiteRaw) ? 50 : limiteRaw));
        const pool = await (0, database_1.getPool)();
        const request = pool.request()
            .input('limite', database_1.sql.Int, limite)
            .input('idEmpresa', database_1.sql.Int, idEmpresa);
        let where = 'WHERE IDEmpresa = @idEmpresa';
        if (idLote !== null && !isNaN(idLote)) {
            request.input('idLote', database_1.sql.Int, idLote);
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
    }
    catch (err) {
        console.error('[ERRO BUSCAR LOGS]', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao buscar logs.' });
    }
});
/**
 * POST /api/logs/marcar-lidos
 */
router.post('/marcar-lidos', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        if (!idEmpresa || isNaN(idEmpresa)) {
            return res.status(401).json({ sucesso: false, erro: 'Sessão inválida.' });
        }
        const { IDLote, IDs } = req.body;
        const pool = await (0, database_1.getPool)();
        const request = pool.request().input('idEmpresa', database_1.sql.Int, idEmpresa);
        let where = 'WHERE IDEmpresa = @idEmpresa AND Lido = 0';
        const cleanLote = Number(IDLote);
        if (IDLote !== undefined && IDLote !== null && IDLote !== 'undefined' && IDLote !== 'null' && !isNaN(cleanLote)) {
            request.input('idLote', database_1.sql.Int, cleanLote);
            where += ' AND IDLote = @idLote';
        }
        if (Array.isArray(IDs) && IDs.length > 0) {
            const validIds = IDs.map(Number).filter((id) => Number.isInteger(id) && id > 0);
            if (validIds.length > 0) {
                const placeholders = validIds.map((val, i) => {
                    request.input(`id${i}`, database_1.sql.Int, val);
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
    }
    catch (err) {
        console.error('[ERRO MARCAR LIDOS]', err?.message);
        res.status(500).json({ sucesso: false, erro: 'Erro ao marcar logs como lidos.' });
    }
});
exports.default = router;
//# sourceMappingURL=logs.routes.js.map