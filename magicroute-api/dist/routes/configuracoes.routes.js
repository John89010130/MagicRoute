"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const database_1 = require("../config/database");
const auth_1 = require("../middleware/auth");
const router = (0, express_1.Router)();
/**
 * GET /api/configuracoes/empresa/:idEmpresa
 * Retorna as configurações globais da empresa autenticada (isolado pelo JWT)
 */
router.get('/empresa/:idEmpresa', async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        if (!idEmpresa || isNaN(idEmpresa)) {
            return res.status(401).json({ erro: 'Empresa não identificada na sessão.' });
        }
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .query(`
        SELECT IDEmpresa, TempoAtendimentoPadrao, ISNULL(PermiteMotoristaRoteirizar, 0) AS PermiteMotoristaRoteirizar
        FROM startapp_magicroute..Empresas
        WHERE IDEmpresa = @idEmpresa
      `);
        if (result.recordset.length > 0) {
            res.json(result.recordset[0]);
        }
        else {
            res.status(404).json({ erro: 'Empresa não encontrada.' });
        }
    }
    catch (err) {
        console.error('[CONFIG GET]', err?.message);
        res.status(500).json({ erro: 'Erro ao buscar configurações.' });
    }
});
/**
 * PATCH /api/configuracoes/empresa
 * Atualiza configurações globais da empresa (restrito a Admin)
 */
router.patch('/empresa', auth_1.requireAdmin, async (req, res) => {
    try {
        const idEmpresa = Number(req.auth?.idEmpresa);
        const { TempoAtendimentoPadrao, PermiteMotoristaRoteirizar } = req.body;
        if (!idEmpresa || isNaN(idEmpresa)) {
            return res.status(401).json({ sucesso: false, mensagem: 'Empresa não identificada.' });
        }
        const pool = await (0, database_1.getPool)();
        const request = pool.request().input('idEmpresa', database_1.sql.Int, idEmpresa);
        const updates = [];
        if (TempoAtendimentoPadrao !== undefined) {
            const tempo = Number(TempoAtendimentoPadrao);
            if (isNaN(tempo) || tempo < 0 || tempo > 240) {
                return res.status(400).json({ sucesso: false, mensagem: 'Tempo médio de atendimento inválido.' });
            }
            request.input('tempo', database_1.sql.Int, tempo);
            updates.push('TempoAtendimentoPadrao = @tempo');
        }
        if (PermiteMotoristaRoteirizar !== undefined) {
            request.input('permite', database_1.sql.Bit, PermiteMotoristaRoteirizar ? 1 : 0);
            updates.push('PermiteMotoristaRoteirizar = @permite');
        }
        if (updates.length > 0) {
            await request.query(`
        UPDATE startapp_magicroute..Empresas
        SET ${updates.join(', ')}
        WHERE IDEmpresa = @idEmpresa
      `);
        }
        res.json({ sucesso: true, mensagem: 'Configurações atualizadas com sucesso.' });
    }
    catch (err) {
        console.error('[CONFIG PATCH]', err?.message);
        res.status(500).json({ sucesso: false, mensagem: 'Erro ao salvar configurações.' });
    }
});
exports.default = router;
//# sourceMappingURL=configuracoes.routes.js.map