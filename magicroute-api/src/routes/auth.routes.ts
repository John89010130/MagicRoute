import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { signAuthToken, verifyAndUpgradePassword } from '../middleware/auth';
import { isUserSuperAdmin, verificarPermissaoRecurso } from '../services/subscription.service';

const router = Router();

const DB_NAME_REGEX = /^[a-zA-Z0-9_]+$/;

/**
 * GET /api/auth/url-cliente
 * Busca empresa pelo CNPJ (MagicRoute) - parametrizado e retorna apenas campos públicos necessários
 */
router.get('/url-cliente', async (req: Request, res: Response) => {
  try {
    const rawCnpj = String(req.query.CNPJ || '').trim();
    if (!rawCnpj) {
      return res.status(400).json({ mensagem: 'Parâmetro CNPJ não fornecido.' });
    }
    const digits = rawCnpj.replace(/\D/g, '');
    const pool = await getPool();
    const result = await pool.request()
      .input('cnpjRaw', sql.VarChar(40), rawCnpj)
      .input('cnpjDigits', sql.VarChar(20), digits)
      .query(`
        SELECT IDEmpresa, NomeEmpresa, CNPJ
        FROM startapp_magicroute..Empresas
        WHERE CNPJ = @cnpjRaw
           OR REPLACE(REPLACE(REPLACE(REPLACE(CNPJ, '.', ''), '/', ''), '-', ''), ' ', '') = @cnpjDigits
      `);
    res.json(result.recordset);
  } catch (err: any) {
    console.error('[AUTH url-cliente]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao consultar empresa.' });
  }
});

/**
 * POST /api/auth/login
 * Login seguro via POST JSON (senha nunca trafega na URL), validação bcrypt + migração transparente, emite JWT
 */
router.post('/login', async (req: Request, res: Response) => {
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

    const pool = await getPool();
    const result = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('codigo', sql.Int, codigo)
      .input('tipoEsperado', sql.VarChar(10), tipoEsperado)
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

    const senhaOk = await verifyAndUpgradePassword(senha, String(usuario.Senha || ''), idEmpresa, codigo);
    if (!senhaOk) {
      return res.status(401).json({ sucesso: false, mensagem: 'Código, perfil ou senha inválidos.' });
    }

    const nomeUsuario = String(usuario.Nome || `Usuário #${usuario.Codigo}`);
    const tipoPessoaAtivo: 'Administrador' | 'Motorista' = isAdminLogin ? 'Administrador' : 'Motorista';
    const isSuperAdmin = isUserSuperAdmin(
      idEmpresa,
      Number(usuario.Codigo),
      String(usuario.TipoPessoa || tipoEsperado),
      usuario.IsSuperAdmin
    );

    // Acesso ao App do Motorista liberado apenas a partir do plano Prata (PermiteAcessoApp = 1)
    if (!isAdminLogin && !isSuperAdmin) {
      const permApp = await verificarPermissaoRecurso(idEmpresa, 'acesso_app');
      if (!permApp.permitido) {
        return res.status(403).json({
          sucesso: false,
          codigo: 'LIMITE_PLANO',
          recurso: 'acesso_app',
          mensagem: permApp.mensagem,
        });
      }
    }
    const token = signAuthToken({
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
  } catch (err: any) {
    console.error('[AUTH login]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro interno ao autenticar.' });
  }
});

/**
 * POST /api/auth/trocar-perfil
 * Permite a usuários A/M alternarem entre Administrador e Motorista reemitindo um novo JWT assinado.
 * Ao trocar para Motorista, valida acesso_app no plano da empresa (exceto Super Admin).
 */
router.post('/trocar-perfil', async (req: Request, res: Response) => {
  try {
    if (!req.auth) {
      return res.status(401).json({ sucesso: false, mensagem: 'Sessão não autenticada.' });
    }

    const idEmpresa = Number(req.auth.idEmpresa);
    const codigo = Number(req.auth.codigo);
    const tpAtual = String(req.auth.tipoPessoa || '').trim().toUpperCase();

    if (tpAtual !== 'A/M') {
      return res.status(403).json({
        sucesso: false,
        mensagem: 'Apenas usuários com perfil duplo (Administrador/Motorista) podem alternar de perfil.',
      });
    }

    const rawNovo = String(req.body.tipoPessoaAtivo ?? req.body.novoPerfil ?? '').trim().toLowerCase();
    let novoPapel: 'Administrador' | 'Motorista' | null = null;
    if (rawNovo === 'administrador' || rawNovo === 'a' || rawNovo === 'admin') {
      novoPapel = 'Administrador';
    } else if (rawNovo === 'motorista' || rawNovo === 'm') {
      novoPapel = 'Motorista';
    }

    if (!novoPapel) {
      return res.status(400).json({
        sucesso: false,
        mensagem: 'Perfil destino inválido. Informe "Administrador" ou "Motorista".',
      });
    }

    // Revalida no banco que o usuário continua ativo e A/M
    const pool = await getPool();
    const userRes = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .input('codigo', sql.Int, codigo)
      .query(`
        SELECT TOP 1 Nome, TipoPessoa, Situacao, ISNULL(IsSuperAdmin, 0) AS IsSuperAdmin
        FROM startapp_magicroute..Usuarios
        WHERE IDEmpresa = @idEmpresa AND Codigo = @codigo AND UPPER(LTRIM(RTRIM(TipoPessoa))) = 'A/M'
      `);

    if (userRes.recordset.length === 0) {
      return res.status(403).json({
        sucesso: false,
        mensagem: 'Usuário não possui mais permissão de perfil duplo (A/M). Faça login novamente.',
      });
    }

    const row = userRes.recordset[0];
    const sit = String(row.Situacao || 'Ativo').trim().toUpperCase();
    if (!['ATIVO', 'A', ''].includes(sit)) {
      return res.status(403).json({ sucesso: false, mensagem: 'Usuário inativo.' });
    }

    const isSuperAdmin = isUserSuperAdmin(idEmpresa, codigo, String(row.TipoPessoa || 'A/M'), row.IsSuperAdmin);

    if (novoPapel === 'Motorista' && !isSuperAdmin) {
      const permApp = await verificarPermissaoRecurso(idEmpresa, 'acesso_app');
      if (!permApp.permitido) {
        return res.status(403).json({
          sucesso: false,
          codigo: 'LIMITE_PLANO',
          recurso: 'acesso_app',
          mensagem:
            permApp.mensagem ||
            'O acesso ao aplicativo do motorista está disponível a partir do plano Prata. Faça upgrade em Planos e Assinatura.',
        });
      }
    }

    const token = signAuthToken({
      idEmpresa,
      codigo,
      nomeUsuario: String(row.Nome || req.auth.nomeUsuario || `Usuário #${codigo}`),
      tipoPessoa: 'A/M',
      tipoPessoaAtivo: novoPapel,
      isSuperAdmin,
    });

    res.json({
      sucesso: true,
      token,
      tipoPessoaAtivo: novoPapel,
      isSuperAdmin,
    });
  } catch (err: any) {
    console.error('[AUTH trocar-perfil]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao trocar perfil de acesso.' });
  }
});

/**
 * GET /api/auth/busca-usuario (Descontinuado por segurança - senha não pode trafegar em GET)
 */
router.get('/busca-usuario', (_req: Request, res: Response) => {
  res.status(410).json({ mensagem: 'Endpoint descontinuado por segurança. Utilize POST /api/auth/login.' });
});

// ==========================================
// AUTENTICAÇÃO - App Rotas (apps) - Parametrizado
// ==========================================
router.get('/empresa', async (req: Request, res: Response) => {
  try {
    const cnpj = String(req.query.cnpj || '').replace(/\D/g, '');
    if (!cnpj) return res.status(400).json({ mensagem: 'Parâmetro cnpj não fornecido.' });
    const pool = await getPool();
    const result = await pool.request()
      .input('cnpj', sql.VarChar(20), cnpj)
      .query(`SELECT * FROM apps..Empresas WHERE REPLACE(REPLACE(REPLACE(CAST(cnpj AS VARCHAR(100)),'.',''),'/',''),'-','') = @cnpj`);
    res.json(result.recordset);
  } catch (err: any) {
    console.error('[AUTH empresa]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao consultar empresa.' });
  }
});

router.get('/login-motorista', async (req: Request, res: Response) => {
  try {
    const bd = String(req.query.bd || '').trim();
    const codigoMotorista = Number(req.query.CodigoMotorista);
    const senhaMotorista = String(req.query.SenhaMotorista || '');
    if (!bd || !DB_NAME_REGEX.test(bd) || isNaN(codigoMotorista) || !senhaMotorista) {
      return res.status(400).json({ mensagem: 'Parâmetros inválidos.' });
    }
    const pool = await getPool();
    const result = await pool.request()
      .input('cod', sql.Int, codigoMotorista)
      .input('sen', sql.VarChar(100), senhaMotorista)
      .query(`SELECT CODIGOMOTORISTA as Codigo, nome as Motorista FROM [${bd}]..motoristas WHERE CODIGOMOTORISTA = @cod AND SenhaMotorista = @sen`);
    res.json(result.recordset);
  } catch (err: any) {
    console.error('[AUTH login-motorista]', err?.message);
    res.status(500).json({ mensagem: 'Erro ao autenticar motorista.' });
  }
});

export default router;
