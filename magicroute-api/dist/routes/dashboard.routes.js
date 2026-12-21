"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const database_1 = require("../config/database");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
/**
 * GET /api/dashboard
 * Retorna KPIs do dashboard (restrito a Admin, idEmpresa sempre do JWT)
 */
router.get('/', auth_1.requireAdmin, async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        if (!idEmpresa || isNaN(idEmpresa)) {
            return res.status(401).json({ mensagem: 'Empresa não identificada no token.' });
        }
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`SELECT * FROM startapp_magicroute..DadosDashBoard(@idEmpresa)`);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[DASHBOARD]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao buscar dados do dashboard.' });
    }
});
exports.default = router;
//# sourceMappingURL=dashboard.routes.js.map