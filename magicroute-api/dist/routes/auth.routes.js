"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const database_1 = require("../config/database");
const auth_1 = require("../middleware/auth");
const subscription_service_1 = require("../services/subscription.service");
const router = (0, express_1.Router)();
const DB_NAME_REGEX = /^[a-zA-Z0-9_]+$/;
/**
 * GET /api/auth/url-cliente
 * Busca empresa pelo CNPJ (MagicRoute) - parametrizado e retorna apenas campos públicos necessários
 */
router.get('/url-cliente', async (req, res) => {
    try {
        const rawCnpj = String(req.query.CNPJ || '').trim();
        if (!rawCnpj) {
            return res.status(400).json({ mensagem: 'Parâmetro CNPJ não fornecido.' });
        }
        const digits = rawCnpj.replace(/\D/g, '');
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('cnpjRaw', database_1.sql.VarChar(40), rawCnpj)
            .input('cnpjDigits', database_1.sql.VarChar(20), digits)
            .query(`
        SELECT IDEmpresa, NomeEmpresa, CNPJ
        FROM startapp_magicroute..Empresas
        WHERE CNPJ = @cnpjRaw
           OR REPLACE(REPLACE(REPLACE(CNPJ, '.', ''), '/', ''), '-', '') = @cnpjDigits
      `);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[AUTH url-cliente]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao consultar empresa.' });
    }
});
/**
 * POST /api/auth/login
 * Login seguro via POST JSON (senha nunca trafega na URL), validação bcrypt + migração transparente, emite JWT
 */
router.post('/login', async (req, res) => {
    try {
        const idEmpresa = Number(req.body.IdEmpresa ?? req.body.idEmpresa ?? req.body.IDEmpresa);
        const rawTipoPessoa = String(req.body.TipoPessoa ?? req.body.tipoPessoa ?? '').trim();
        const codigo = Number(req.body.Codigo ?? req.body.codigo);
        const senha = String(req.body.Senha ?? req.body.senha ?? '');
        if (!idEmpresa || isNaN(idEmpresa) || !codigo || isNaN(codigo) || !senha || !rawTipoPessoa) {
            return res.status(400).json({ sucesso: false, mensagem: 'Informe empresa, perfil, código e senha.' });
        }
        const isAdminLogin = rawTipoPessoa.toLowerCase() === 'administrador' || rawTipoPessoa.toUpperCase() === 'A';
        const tipoEsperado = isAdminLogin ? 'A' : 'M';
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('idEmpresa', database_1.sql.Int, idEmpresa)
            .input('codigo', database_1.sql.Int, codigo)
            .input('tipoEsperado', database_1.sql.VarChar(10), tipoEsperado)
            .query(`
        SELECT IDEmpresa, Codigo, Nome, TipoPessoa, Situacao, Senha, ISNULL(IsSuperAdmin, 0) AS IsSuperAdmin
        FROM startapp_magicroute..Usuarios
        WHERE IDEmpresa = @idEmpresa
          AND Codigo = @codigo
          AND TipoPessoa IN (@tipoEsperado, 'A/M')
      `);
        if (result.recordset.length === 0) {
            return res.status(401).json({ sucesso: false, mensagem: 'Código, perfil ou senha inválidos.' });
        }
        const usuario = result.recordset[0];
        const situacao = String(usuario.Situacao || 'Ativo').trim().toUpperCase();
        if (situacao !== 'ATIVO') {
            return res.status(403).json({ sucesso: false, mensagem: 'Usuário inativo. Procure o administrador da empresa.' });
        }
        const senhaOk = await (0, auth_1.verifyAndUpgradePassword)(senha, String(usuario.Senha || ''), idEmpresa, codigo);
        if (!senhaOk) {
            return res.status(401).json({ sucesso: false, mensagem: 'Código, perfil ou senha inválidos.' });
        }
        const nomeUsuario = String(usuario.Nome || `Usuário #${usuario.Codigo}`);
        const tipoPessoaAtivo = isAdminLogin ? 'Administrador' : 'Motorista';
        const isSuperAdmin = (0, subscription_service_1.isUserSuperAdmin)(idEmpresa, Number(usuario.Codigo), String(usuario.TipoPessoa || tipoEsperado), usuario.IsSuperAdmin);
        const token = (0, auth_1.signAuthToken)({
            idEmpresa,
            codigo: Number(usuario.Codigo),
            nomeUsuario,
            tipoPessoa: String(usuario.TipoPessoa || tipoEsperado),
            tipoPessoaAtivo,
            isSuperAdmin,
        });
        res.json({
            sucesso: true,
            token,
            usuario: {
                IDEmpresa: idEmpresa,
                Codigo: usuario.Codigo,
                Nome: nomeUsuario,
                NomeUsuario: nomeUsuario,
                TipoPessoa: usuario.TipoPessoa,
                TipoPessoaAtivo: tipoPessoaAtivo,
                Situacao: usuario.Situacao || 'Ativo',
                IsSuperAdmin: isSuperAdmin,
            },
        });
    }
    catch (err) {
        console.error('[AUTH login]', err?.message);
        res.status(500).json({ sucesso: false, mensagem: 'Erro interno ao autenticar.' });
    }
});
/**
 * GET /api/auth/busca-usuario (Descontinuado por segurança - senha não pode trafegar em GET)
 */
router.get('/busca-usuario', (_req, res) => {
    res.status(410).json({ mensagem: 'Endpoint descontinuado por segurança. Utilize POST /api/auth/login.' });
});
// ==========================================
// AUTENTICAÇÃO - App Rotas (apps) - Parametrizado
// ==========================================
router.get('/empresa', async (req, res) => {
    try {
        const cnpj = String(req.query.cnpj || '').replace(/\D/g, '');
        if (!cnpj)
            return res.status(400).json({ mensagem: 'Parâmetro cnpj não fornecido.' });
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('cnpj', database_1.sql.VarChar(20), cnpj)
            .query(`SELECT * FROM apps..Empresas WHERE REPLACE(REPLACE(REPLACE(CAST(cnpj AS VARCHAR(100)),'.',''),'/',''),'-','') = @cnpj`);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[AUTH empresa]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao consultar empresa.' });
    }
});
router.get('/login-motorista', async (req, res) => {
    try {
        const bd = String(req.query.bd || '').trim();
        const codigoMotorista = Number(req.query.CodigoMotorista);
        const senhaMotorista = String(req.query.SenhaMotorista || '');
        if (!bd || !DB_NAME_REGEX.test(bd) || isNaN(codigoMotorista) || !senhaMotorista) {
            return res.status(400).json({ mensagem: 'Parâmetros inválidos.' });
        }
        const pool = await (0, database_1.getPool)();
        const result = await pool.request()
            .input('cod', database_1.sql.Int, codigoMotorista)
            .input('sen', database_1.sql.VarChar(100), senhaMotorista)
            .query(`SELECT CODIGOMOTORISTA as Codigo, nome as Motorista FROM [${bd}]..motoristas WHERE CODIGOMOTORISTA = @cod AND SenhaMotorista = @sen`);
        res.json(result.recordset);
    }
    catch (err) {
        console.error('[AUTH login-motorista]', err?.message);
        res.status(500).json({ mensagem: 'Erro ao autenticar motorista.' });
    }
});
exports.default = router;
//# sourceMappingURL=auth.routes.js.map