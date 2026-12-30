import { getPool, sql } from '../config/database';

export interface PlanoAssinatura {
  CodigoPlano: string;
  NomeExibicao: string;
  Descricao: string;
  Ordem: number;
  PrecoCentavos: number;
  MaxMotoristas: number; // -1 = ilimitado
  MaxAdmins: number; // -1 = ilimitado
  MaxVeiculos: number; // -1 = ilimitado
  MaxRotasMes: number; // -1 = ilimitado
  PermiteRoteirizacao: boolean;
  PermiteGpsAoVivo: boolean;
  PermiteImportacaoExcel: boolean;
  PermiteAcessoApp: boolean;
  PermiteIntegracaoApi: boolean;
  MaxCnpjsAdicionais: number; // 0 = não permite, 2 = Ouro, 5 = Diamante
  Destaque: boolean;
  Ativo: boolean;
}

export interface UsoEmpresa {
  motoristasAtivos: number;
  adminsAtivos: number;
  veiculos: number;
  rotasMes: number;
}

export interface TitularGrupoInfo {
  idEmpresa: number;
  nomeEmpresa: string;
  cnpj: string;
}

export interface ResumoAssinatura {
  idEmpresa: number;
  codigoPlano: string;
  status: string; // 'active' | 'trial' | 'expired' | 'frozen' | 'canceled'
  statusEfetivo: string;
  dataInicio: string;
  dataVencimento: string;
  cortesiaVitalicia: boolean;
  observacoesAdmin: string;
  ultimaRenovacaoEm: string | null;
  diasRestantes: number;
  avisoVencimento: boolean;
  bloqueada: boolean;
  motivoBloqueio: string | null;
  diasAvisoConfig: number;
  whatsappSuporte: string;
  idEmpresaTitular: number | null;
  ehEmpresaVinculada: boolean;
  titularGrupo: TitularGrupoInfo | null;
  cnpjsVinculadosAtivos: number;
  plano: PlanoAssinatura;
  uso: UsoEmpresa;
}

export type RecursoPlano =
  | 'roteirizacao'
  | 'gps_ao_vivo'
  | 'importacao_excel'
  | 'acesso_app'
  | 'integracao_api';
export type TipoLimiteCadastro = 'motorista' | 'admin' | 'veiculo' | 'rota_mes';

export function isLimitUnlimited(limit: number | null | undefined): boolean {
  return limit === null || limit === undefined || Number(limit) < 0;
}

/**
 * Verifica se o usuário tem privilégio de Super Admin (Painel Master).
 * Aceita tanto a coluna Usuarios.IsSuperAdmin = 1 quanto variáveis de ambiente:
 * - SUPER_ADMIN_USUARIOS="1:1,1:2" (formato IDEmpresa:Codigo)
 * - SUPER_ADMIN_EMPRESA_IDS="1" (todos os Admins dessa empresa)
 */
export function isUserSuperAdmin(
  idEmpresa: number,
  codigo: number,
  tipoPessoa?: string,
  dbIsSuperAdmin?: boolean | number | null
): boolean {
  if (dbIsSuperAdmin === true || dbIsSuperAdmin === 1) {
    return true;
  }

  const tp = String(tipoPessoa || '').toUpperCase();
  const isAdmin = tp === 'A' || tp === 'A/M';
  if (!isAdmin) return false;

  const envPairs = String(process.env.SUPER_ADMIN_USUARIOS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (envPairs.includes(`${idEmpresa}:${codigo}`)) {
    return true;
  }

  const envEmpresas = String(process.env.SUPER_ADMIN_EMPRESA_IDS || '')
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => !isNaN(n) && n > 0);
  if (envEmpresas.includes(Number(idEmpresa))) {
    return true;
  }

  return false;
}

function mapPlanoRow(r: any): PlanoAssinatura {
  return {
    CodigoPlano: String(r.CodigoPlano),
    NomeExibicao: String(r.NomeExibicao || r.CodigoPlano),
    Descricao: String(r.Descricao || ''),
    Ordem: Number(r.Ordem || 0),
    PrecoCentavos: Number(r.PrecoCentavos || 0),
    MaxMotoristas: r.MaxMotoristas === null || r.MaxMotoristas === undefined ? -1 : Number(r.MaxMotoristas),
    MaxAdmins: r.MaxAdmins === null || r.MaxAdmins === undefined ? -1 : Number(r.MaxAdmins),
    MaxVeiculos: r.MaxVeiculos === null || r.MaxVeiculos === undefined ? -1 : Number(r.MaxVeiculos),
    MaxRotasMes: r.MaxRotasMes === null || r.MaxRotasMes === undefined ? -1 : Number(r.MaxRotasMes),
    PermiteRoteirizacao: Boolean(r.PermiteRoteirizacao),
    PermiteGpsAoVivo: Boolean(r.PermiteGpsAoVivo),
    PermiteImportacaoExcel: Boolean(r.PermiteImportacaoExcel),
    PermiteAcessoApp: Boolean(r.PermiteAcessoApp),
    PermiteIntegracaoApi: Boolean(r.PermiteIntegracaoApi),
    MaxCnpjsAdicionais: Number(r.MaxCnpjsAdicionais ?? 0),
    Destaque: Boolean(r.Destaque),
    Ativo: r.Ativo === undefined ? true : Boolean(r.Ativo),
  };
}

/**
 * Migração automática idempotente de tabelas de planos, assinaturas, pagamentos e configurações do sistema.
 * Protege 100% as empresas já existentes em produção atribuindo 30 dias iniciais sem derrubar ninguém.
 */
export async function ensureSubscriptionSchema(): Promise<void> {
  const pool = await getPool();

  // 1. Coluna Usuarios.IsSuperAdmin
  try {
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM startapp_magicroute.sys.columns
        WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.Usuarios')
          AND name = 'IsSuperAdmin'
      )
      BEGIN
        ALTER TABLE startapp_magicroute.dbo.Usuarios
        ADD IsSuperAdmin BIT NOT NULL DEFAULT 0;
      END
    `);
  } catch (err: any) {
    console.warn('[SUBSCRIPTION SCHEMA] Aviso coluna Usuarios.IsSuperAdmin:', err?.message);
  }

  // 2. Tabela PlanosAssinatura + Seed inicial + Migração de colunas novas
  try {
    await pool.request().query(`
      IF OBJECT_ID('startapp_magicroute.dbo.PlanosAssinatura', 'U') IS NULL
      BEGIN
        CREATE TABLE startapp_magicroute.dbo.PlanosAssinatura (
          CodigoPlano VARCHAR(30) NOT NULL PRIMARY KEY,
          NomeExibicao NVARCHAR(80) NOT NULL,
          Descricao NVARCHAR(300) NULL,
          Ordem INT NOT NULL DEFAULT 0,
          PrecoCentavos INT NOT NULL DEFAULT 0,
          MaxMotoristas INT NOT NULL DEFAULT 2,
          MaxAdmins INT NOT NULL DEFAULT 1,
          MaxVeiculos INT NOT NULL DEFAULT 2,
          MaxRotasMes INT NOT NULL DEFAULT 30,
          PermiteRoteirizacao BIT NOT NULL DEFAULT 0,
          PermiteGpsAoVivo BIT NOT NULL DEFAULT 0,
          PermiteImportacaoExcel BIT NOT NULL DEFAULT 0,
          PermiteAcessoApp BIT NOT NULL DEFAULT 0,
          PermiteIntegracaoApi BIT NOT NULL DEFAULT 0,
          MaxCnpjsAdicionais INT NOT NULL DEFAULT 0,
          Destaque BIT NOT NULL DEFAULT 0,
          Ativo BIT NOT NULL DEFAULT 1,
          AtualizadoEm DATETIME NOT NULL DEFAULT GETDATE()
        );
      END
    `);

    // Migração incremental caso a tabela já existisse sem PermiteAcessoApp / PermiteIntegracaoApi
    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM startapp_magicroute.sys.columns
        WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.PlanosAssinatura')
          AND name = 'PermiteAcessoApp'
      )
      BEGIN
        ALTER TABLE startapp_magicroute.dbo.PlanosAssinatura
        ADD PermiteAcessoApp BIT NOT NULL DEFAULT 0;

        EXEC(N'
          UPDATE startapp_magicroute.dbo.PlanosAssinatura
          SET PermiteAcessoApp = CASE WHEN CodigoPlano IN (''prata'', ''ouro'', ''diamante'') THEN 1 ELSE 0 END;

          UPDATE startapp_magicroute.dbo.PlanosAssinatura
          SET MaxMotoristas = 8,
              MaxVeiculos = 8,
              MaxRotasMes = 200,
              PermiteImportacaoExcel = 1,
              Descricao = N''Roteirização + App do Motorista + GPS ao vivo + importação via Excel.''
          WHERE CodigoPlano = ''prata'';
        ');
      END;

      IF NOT EXISTS (
        SELECT 1 FROM startapp_magicroute.sys.columns
        WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.PlanosAssinatura')
          AND name = 'PermiteIntegracaoApi'
      )
      BEGIN
        ALTER TABLE startapp_magicroute.dbo.PlanosAssinatura
        ADD PermiteIntegracaoApi BIT NOT NULL DEFAULT 0;

        EXEC(N'
          UPDATE startapp_magicroute.dbo.PlanosAssinatura
          SET PermiteIntegracaoApi = CASE WHEN CodigoPlano IN (''ouro'', ''diamante'') THEN 1 ELSE 0 END;

          UPDATE startapp_magicroute.dbo.PlanosAssinatura
          SET Descricao = N''Operação completa com rotas ilimitadas, App, Excel e integração via API.''
          WHERE CodigoPlano = ''ouro'';
        ');
      END;

      IF NOT EXISTS (
        SELECT 1 FROM startapp_magicroute.sys.columns
        WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.PlanosAssinatura')
          AND name = 'MaxCnpjsAdicionais'
      )
      BEGIN
        ALTER TABLE startapp_magicroute.dbo.PlanosAssinatura
        ADD MaxCnpjsAdicionais INT NOT NULL DEFAULT 0;

        EXEC(N'
          UPDATE startapp_magicroute.dbo.PlanosAssinatura
          SET MaxCnpjsAdicionais = CASE
            WHEN CodigoPlano = ''ouro'' THEN 2
            WHEN CodigoPlano = ''diamante'' THEN 5
            ELSE 0
          END;
        ');
      END;
    `);

    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM startapp_magicroute.dbo.PlanosAssinatura)
      BEGIN
        INSERT INTO startapp_magicroute.dbo.PlanosAssinatura
          (CodigoPlano, NomeExibicao, Descricao, Ordem, PrecoCentavos, MaxMotoristas, MaxAdmins, MaxVeiculos, MaxRotasMes, PermiteRoteirizacao, PermiteGpsAoVivo, PermiteImportacaoExcel, PermiteAcessoApp, PermiteIntegracaoApi, MaxCnpjsAdicionais, Destaque, Ativo)
        VALUES
          ('basico',   N'Essencial', N'Ideal para pequenas operações iniciando o controle de entregas na Web.',     1,  9990,  2,  1,  2,  30, 0, 0, 0, 0, 0, 0, 0, 1),
          ('bronze',   N'Bronze',    N'Para equipes em crescimento com roteirização inteligente automática.',        2, 19990,  5,  2,  5, 100, 1, 0, 0, 0, 0, 0, 0, 1),
          ('prata',    N'Prata',     N'Roteirização + App do Motorista + GPS ao vivo + importação via Excel.',       3, 34990,  8,  4,  8, 200, 1, 1, 1, 1, 0, 0, 1, 1),
          ('ouro',     N'Ouro',      N'Operação completa com rotas ilimitadas, App, Excel, API e até +2 CNPJs.',     4, 59990, 40, 10, 40,  -1, 1, 1, 1, 1, 1, 2, 0, 1),
          ('diamante', N'Diamante',  N'Sem limites de usuários, veículos ou rotas + até 5 CNPJs do mesmo grupo.',    5, 99990, -1, -1, -1,  -1, 1, 1, 1, 1, 1, 5, 0, 1);
      END
    `);
  } catch (err: any) {
    console.error('[SUBSCRIPTION SCHEMA] Erro em PlanosAssinatura:', err?.message);
  }

  // 3. Tabela EmpresasAssinaturas + Seed para empresas existentes
  try {
    await pool.request().query(`
      IF OBJECT_ID('startapp_magicroute.dbo.EmpresasAssinaturas', 'U') IS NULL
      BEGIN
        CREATE TABLE startapp_magicroute.dbo.EmpresasAssinaturas (
          IDEmpresa INT NOT NULL PRIMARY KEY,
          CodigoPlano VARCHAR(30) NOT NULL DEFAULT 'ouro',
          Status VARCHAR(20) NOT NULL DEFAULT 'trial',
          DataInicio DATETIME NOT NULL DEFAULT GETDATE(),
          DataVencimento DATETIME NOT NULL,
          CortesiaVitalicia BIT NOT NULL DEFAULT 0,
          IDEmpresaTitular INT NULL,
          ObservacoesAdmin NVARCHAR(500) NULL,
          UltimaRenovacaoEm DATETIME NULL,
          AtualizadoEm DATETIME NOT NULL DEFAULT GETDATE()
        );
      END
    `);

    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM startapp_magicroute.sys.columns
        WHERE object_id = OBJECT_ID('startapp_magicroute.dbo.EmpresasAssinaturas')
          AND name = 'IDEmpresaTitular'
      )
      BEGIN
        ALTER TABLE startapp_magicroute.dbo.EmpresasAssinaturas
        ADD IDEmpresaTitular INT NULL;
      END
    `);

    await pool.request().query(`
      IF NOT EXISTS (SELECT 1 FROM startapp_magicroute.dbo.EmpresasAssinaturas)
      BEGIN
        INSERT INTO startapp_magicroute.dbo.EmpresasAssinaturas
          (IDEmpresa, CodigoPlano, Status, DataInicio, DataVencimento, CortesiaVitalicia, ObservacoesAdmin)
        SELECT DISTINCT
          e.IDEmpresa,
          'ouro',
          'trial',
          GETDATE(),
          DATEADD(DAY, 30, GETDATE()),
          0,
          N'Período inicial automático na ativação do módulo de assinaturas'
        FROM startapp_magicroute.dbo.Empresas e
        WHERE e.IDEmpresa IS NOT NULL;
      END
    `);
  } catch (err: any) {
    console.error('[SUBSCRIPTION SCHEMA] Erro em EmpresasAssinaturas:', err?.message);
  }

  // 4. Tabela PagamentosAssinatura + Índice (CREATE INDEX no SQL Server não aceita nome do banco no alvo)
  try {
    await pool.request().query(`
      IF OBJECT_ID('startapp_magicroute.dbo.PagamentosAssinatura', 'U') IS NULL
      BEGIN
        CREATE TABLE startapp_magicroute.dbo.PagamentosAssinatura (
          ID INT IDENTITY(1,1) PRIMARY KEY,
          OrderNSU VARCHAR(80) NOT NULL UNIQUE,
          IDEmpresa INT NOT NULL,
          CodigoPlano VARCHAR(30) NOT NULL,
          ValorCentavos INT NOT NULL,
          ValorPagoCentavos INT NULL,
          MetodoPagamento VARCHAR(30) NULL,
          Parcelas INT NULL,
          Status VARCHAR(20) NOT NULL DEFAULT 'PENDENTE',
          CheckoutUrl NVARCHAR(1000) NULL,
          InfiniteSlug VARCHAR(120) NULL,
          TransactionNSU VARCHAR(120) NULL,
          ReceiptUrl NVARCHAR(1000) NULL,
          PayloadWebhook NVARCHAR(MAX) NULL,
          Observacoes NVARCHAR(500) NULL,
          CriadoPorCodigo INT NULL,
          CriadoPorNome NVARCHAR(120) NULL,
          CriadoEm DATETIME NOT NULL DEFAULT GETDATE(),
          PagoEm DATETIME NULL,
          AtualizadoEm DATETIME NOT NULL DEFAULT GETDATE()
        );
      END
    `);

    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM startapp_magicroute.sys.indexes
        WHERE name = 'IX_PagamentosAssinatura_Empresa_Data'
          AND object_id = OBJECT_ID('startapp_magicroute.dbo.PagamentosAssinatura')
      )
      BEGIN
        EXEC startapp_magicroute.sys.sp_executesql N'
          CREATE INDEX IX_PagamentosAssinatura_Empresa_Data
          ON dbo.PagamentosAssinatura (IDEmpresa, CriadoEm DESC);
        ';
      END
    `);
  } catch (err: any) {
    console.error('[SUBSCRIPTION SCHEMA] Erro em PagamentosAssinatura:', err?.message);
  }

  // 5. Tabela ConfiguracoesSistema
  try {
    await pool.request().query(`
      IF OBJECT_ID('startapp_magicroute.dbo.ConfiguracoesSistema', 'U') IS NULL
      BEGIN
        CREATE TABLE startapp_magicroute.dbo.ConfiguracoesSistema (
          Chave VARCHAR(60) NOT NULL PRIMARY KEY,
          Valor NVARCHAR(500) NULL,
          AtualizadoEm DATETIME NOT NULL DEFAULT GETDATE()
        );
      END;

      IF NOT EXISTS (SELECT 1 FROM startapp_magicroute.dbo.ConfiguracoesSistema WHERE Chave = 'WHATSAPP_SUPORTE')
        INSERT INTO startapp_magicroute.dbo.ConfiguracoesSistema (Chave, Valor) VALUES ('WHATSAPP_SUPORTE', N'');
      IF NOT EXISTS (SELECT 1 FROM startapp_magicroute.dbo.ConfiguracoesSistema WHERE Chave = 'DIAS_AVISO_VENCIMENTO')
        INSERT INTO startapp_magicroute.dbo.ConfiguracoesSistema (Chave, Valor) VALUES ('DIAS_AVISO_VENCIMENTO', N'2');
      IF NOT EXISTS (SELECT 1 FROM startapp_magicroute.dbo.ConfiguracoesSistema WHERE Chave = 'DIAS_TRIAL_PADRAO')
        INSERT INTO startapp_magicroute.dbo.ConfiguracoesSistema (Chave, Valor) VALUES ('DIAS_TRIAL_PADRAO', N'15');
    `);
  } catch (err: any) {
    console.error('[SUBSCRIPTION SCHEMA] Erro em ConfiguracoesSistema:', err?.message);
  }

  // 6. Tabela SolicitacoesVinculoCnpj (Grupo Econômico — aprovação Master com documentos)
  try {
    await pool.request().query(`
      IF OBJECT_ID('startapp_magicroute.dbo.SolicitacoesVinculoCnpj', 'U') IS NULL
      BEGIN
        CREATE TABLE startapp_magicroute.dbo.SolicitacoesVinculoCnpj (
          ID INT IDENTITY(1,1) PRIMARY KEY,
          IDEmpresaTitular INT NOT NULL,
          IDEmpresaVinculada INT NULL,
          CnpjSolicitado VARCHAR(25) NOT NULL,
          RazaoSocialSolicitada NVARCHAR(150) NOT NULL,
          ObservacaoCliente NVARCHAR(500) NULL,
          DocumentosJson NVARCHAR(MAX) NOT NULL,
          Status VARCHAR(20) NOT NULL DEFAULT 'PENDENTE',
          MotivoDecisao NVARCHAR(500) NULL,
          SolicitadoPorCodigo INT NULL,
          SolicitadoPorNome NVARCHAR(120) NULL,
          AnalisadoPorNome NVARCHAR(120) NULL,
          CriadoEm DATETIME NOT NULL DEFAULT GETDATE(),
          AnalisadoEm DATETIME NULL
        );
      END
    `);

    await pool.request().query(`
      IF NOT EXISTS (
        SELECT 1 FROM startapp_magicroute.sys.indexes
        WHERE name = 'IX_SolicitacoesVinculoCnpj_Titular_Status'
          AND object_id = OBJECT_ID('startapp_magicroute.dbo.SolicitacoesVinculoCnpj')
      )
      BEGIN
        EXEC startapp_magicroute.sys.sp_executesql N'
          CREATE INDEX IX_SolicitacoesVinculoCnpj_Titular_Status
          ON dbo.SolicitacoesVinculoCnpj (IDEmpresaTitular, Status, CriadoEm DESC);
        ';
      END
    `);
  } catch (err: any) {
    console.error('[SUBSCRIPTION SCHEMA] Erro em SolicitacoesVinculoCnpj:', err?.message);
  }

  console.log('✅ Migração de banco: Tabelas de Planos, Assinaturas, Pagamentos InfinitePay e Vínculos CNPJ verificadas/criadas.');
}

export async function getConfiguracoesSistema(): Promise<Record<string, string>> {
  const defaults: Record<string, string> = {
    WHATSAPP_SUPORTE: String(process.env.WHATSAPP_SUPORTE || '').trim(),
    DIAS_AVISO_VENCIMENTO: '2',
    DIAS_TRIAL_PADRAO: '15',
  };
  try {
    const pool = await getPool();
    const res = await pool.request().query(`
      SELECT Chave, Valor FROM startapp_magicroute.dbo.ConfiguracoesSistema
    `);
    const map: Record<string, string> = { ...defaults };
    for (const row of res.recordset) {
      map[String(row.Chave)] = String(row.Valor ?? '');
    }
    return map;
  } catch (err: any) {
    console.warn('[SUBSCRIPTION] Fallback em getConfiguracoesSistema:', err?.message);
    return defaults;
  }
}

export async function setConfiguracaoSistema(chave: string, valor: string): Promise<void> {
  const pool = await getPool();
  await pool.request()
    .input('chave', sql.VarChar(60), chave)
    .input('valor', sql.NVarChar(500), valor)
    .query(`
      IF EXISTS (SELECT 1 FROM startapp_magicroute..ConfiguracoesSistema WHERE Chave = @chave)
        UPDATE startapp_magicroute..ConfiguracoesSistema SET Valor = @valor, AtualizadoEm = GETDATE() WHERE Chave = @chave
      ELSE
        INSERT INTO startapp_magicroute..ConfiguracoesSistema (Chave, Valor) VALUES (@chave, @valor)
    `);
}

export async function listarPlanos(apenasAtivos = true): Promise<PlanoAssinatura[]> {
  const pool = await getPool();
  const where = apenasAtivos ? 'WHERE Ativo = 1' : '';
  let res = await pool.request().query(`
    SELECT * FROM startapp_magicroute.dbo.PlanosAssinatura
    ${where}
    ORDER BY Ordem ASC, PrecoCentavos ASC
  `);
  if (res.recordset.length === 0) {
    await ensureSubscriptionSchema();
    res = await pool.request().query(`
      SELECT * FROM startapp_magicroute.dbo.PlanosAssinatura
      ${where}
      ORDER BY Ordem ASC, PrecoCentavos ASC
    `);
  }
  return res.recordset.map(mapPlanoRow);
}

export async function obterPlanoPorCodigo(codigoPlano: string): Promise<PlanoAssinatura | null> {
  const pool = await getPool();
  const res = await pool.request()
    .input('codigo', sql.VarChar(30), codigoPlano.trim().toLowerCase())
    .query(`SELECT TOP 1 * FROM startapp_magicroute..PlanosAssinatura WHERE CodigoPlano = @codigo`);
  if (res.recordset.length === 0) return null;
  return mapPlanoRow(res.recordset[0]);
}

export async function garantirAssinaturaEmpresa(idEmpresa: number): Promise<void> {
  const pool = await getPool();
  const configs = await getConfiguracoesSistema();
  const diasTrial = Math.max(1, Number(configs.DIAS_TRIAL_PADRAO || 15) || 15);

  await pool.request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .input('diasTrial', sql.Int, diasTrial)
    .query(`
      IF NOT EXISTS (SELECT 1 FROM startapp_magicroute..EmpresasAssinaturas WHERE IDEmpresa = @idEmpresa)
      BEGIN
        INSERT INTO startapp_magicroute..EmpresasAssinaturas
          (IDEmpresa, CodigoPlano, Status, DataInicio, DataVencimento, CortesiaVitalicia, ObservacoesAdmin)
        VALUES
          (@idEmpresa, 'ouro', 'trial', GETDATE(), DATEADD(DAY, @diasTrial, GETDATE()), 0, N'Trial automático inicial');
      END
    `);
}

export async function obterUsoEmpresa(idEmpresa: number): Promise<UsoEmpresa> {
  const pool = await getPool();
  // Considera uso consolidado do grupo econômico (empresa titular + todas as filiais vinculadas)
  const res = await pool.request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .query(`
      ;WITH GrupoEmpresas AS (
        SELECT @idEmpresa AS IDEmpresa
        UNION
        SELECT IDEmpresa FROM startapp_magicroute.dbo.EmpresasAssinaturas WHERE IDEmpresaTitular = @idEmpresa
      )
      SELECT
        (SELECT COUNT(*) FROM startapp_magicroute..Usuarios u
          INNER JOIN GrupoEmpresas g ON g.IDEmpresa = u.IDEmpresa
          WHERE u.TipoPessoa IN ('M', 'A/M')
            AND UPPER(LTRIM(RTRIM(ISNULL(u.Situacao, 'Ativo')))) IN ('ATIVO', 'A', '')) AS MotoristasAtivos,
        (SELECT COUNT(*) FROM startapp_magicroute..Usuarios u
          INNER JOIN GrupoEmpresas g ON g.IDEmpresa = u.IDEmpresa
          WHERE u.TipoPessoa IN ('A', 'A/M')
            AND UPPER(LTRIM(RTRIM(ISNULL(u.Situacao, 'Ativo')))) IN ('ATIVO', 'A', '')) AS AdminsAtivos,
        (SELECT COUNT(*) FROM startapp_magicroute..Veiculos v
          INNER JOIN GrupoEmpresas g ON g.IDEmpresa = v.IdEmpresa) AS Veiculos,
        (SELECT COUNT(*) FROM startapp_magicroute..Lotes l
          INNER JOIN GrupoEmpresas g ON g.IDEmpresa = l.IDEmpresa
          WHERE YEAR(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = YEAR(GETDATE())
            AND MONTH(COALESCE(TRY_CONVERT(DATE, l.DataLote, 103), TRY_CAST(l.DataLote AS DATE))) = MONTH(GETDATE())) AS RotasMes
    `);

  const row = res.recordset[0] || {};
  return {
    motoristasAtivos: Number(row.MotoristasAtivos || 0),
    adminsAtivos: Number(row.AdminsAtivos || 0),
    veiculos: Number(row.Veiculos || 0),
    rotasMes: Number(row.RotasMes || 0),
  };
}

export async function obterResumoAssinaturaEmpresa(idEmpresa: number): Promise<ResumoAssinatura> {
  await garantirAssinaturaEmpresa(idEmpresa);

  const pool = await getPool();

  // Verifica se esta empresa é vinculada a uma empresa Titular (Grupo Econômico)
  const linkRes = await pool.request()
    .input('idEmpresa', sql.Int, idEmpresa)
    .query(`
      SELECT TOP 1
        ea.IDEmpresaTitular,
        et.NomeEmpresa AS NomeTitular,
        et.CNPJ AS CnpjTitular
      FROM startapp_magicroute.dbo.EmpresasAssinaturas ea
      LEFT JOIN startapp_magicroute.dbo.Empresas et ON et.IDEmpresa = ea.IDEmpresaTitular
      WHERE ea.IDEmpresa = @idEmpresa
    `);

  const rawTitularId = linkRes.recordset[0]?.IDEmpresaTitular;
  const idEmpresaTitular =
    rawTitularId && Number(rawTitularId) > 0 && Number(rawTitularId) !== Number(idEmpresa)
      ? Number(rawTitularId)
      : null;

  const ehEmpresaVinculada = Boolean(idEmpresaTitular);
  const titularGrupo: TitularGrupoInfo | null = ehEmpresaVinculada
    ? {
        idEmpresa: idEmpresaTitular!,
        nomeEmpresa: String(linkRes.recordset[0]?.NomeTitular || `Empresa #${idEmpresaTitular}`),
        cnpj: String(linkRes.recordset[0]?.CnpjTitular || ''),
      }
    : null;

  // Empresa efetiva dona da assinatura (a própria, ou o Titular do grupo)
  const idEfetivo = idEmpresaTitular || idEmpresa;
  if (idEmpresaTitular) {
    await garantirAssinaturaEmpresa(idEmpresaTitular);
  }

  const [subRes, uso, configs, vincCountRes] = await Promise.all([
    pool.request()
      .input('idEmpresa', sql.Int, idEfetivo)
      .query(`
        SELECT TOP 1
          ea.IDEmpresa,
          ea.CodigoPlano,
          ea.Status,
          ea.DataInicio,
          ea.DataVencimento,
          ea.CortesiaVitalicia,
          ea.ObservacoesAdmin,
          ea.UltimaRenovacaoEm,
          DATEDIFF(DAY, CAST(GETDATE() AS DATE), CAST(ea.DataVencimento AS DATE)) AS DiasRestantes,
          CASE WHEN ea.DataVencimento < GETDATE() THEN 1 ELSE 0 END AS ExpirouAgora,
          p.NomeExibicao, p.Descricao, p.Ordem, p.PrecoCentavos,
          p.MaxMotoristas, p.MaxAdmins, p.MaxVeiculos, p.MaxRotasMes,
          p.PermiteRoteirizacao, p.PermiteGpsAoVivo, p.PermiteImportacaoExcel,
          ISNULL(p.PermiteAcessoApp, 0) AS PermiteAcessoApp,
          ISNULL(p.PermiteIntegracaoApi, 0) AS PermiteIntegracaoApi,
          ISNULL(p.MaxCnpjsAdicionais, 0) AS MaxCnpjsAdicionais,
          p.Destaque, p.Ativo
        FROM startapp_magicroute.dbo.EmpresasAssinaturas ea
        LEFT JOIN startapp_magicroute.dbo.PlanosAssinatura p ON p.CodigoPlano = ea.CodigoPlano
        WHERE ea.IDEmpresa = @idEmpresa
      `),
    obterUsoEmpresa(idEfetivo),
    getConfiguracoesSistema(),
    pool.request()
      .input('idEfetivo', sql.Int, idEfetivo)
      .query(`
        SELECT COUNT(*) AS Qtd
        FROM startapp_magicroute.dbo.EmpresasAssinaturas
        WHERE IDEmpresaTitular = @idEfetivo
      `),
  ]);

  const row = subRes.recordset[0];
  const cortesia = Boolean(row.CortesiaVitalicia);
  const statusBanco = String(row.Status || 'active').toLowerCase();
  const diasRestantes = Number(row.DiasRestantes ?? 0);
  const expirou = Boolean(row.ExpirouAgora);
  const diasAviso = Math.max(1, Number(configs.DIAS_AVISO_VENCIMENTO || 2) || 2);

  let statusEfetivo = statusBanco;
  let bloqueada = false;
  let motivoBloqueio: string | null = null;

  if (!cortesia) {
    if (statusBanco === 'frozen') {
      bloqueada = true;
      statusEfetivo = 'frozen';
      motivoBloqueio = ehEmpresaVinculada
        ? `A assinatura do grupo econômico (${titularGrupo?.nomeEmpresa}) está congelada. Contate o administrador titular.`
        : 'A assinatura desta empresa está temporariamente congelada. Renove ou entre em contato com o suporte.';
    } else if (statusBanco === 'canceled') {
      bloqueada = true;
      statusEfetivo = 'canceled';
      motivoBloqueio = ehEmpresaVinculada
        ? `A assinatura do grupo econômico (${titularGrupo?.nomeEmpresa}) foi cancelada. Contate o administrador titular.`
        : 'A assinatura desta empresa foi cancelada. Escolha um plano mensal para reativar o acesso.';
    } else if (expirou || statusBanco === 'expired') {
      bloqueada = true;
      statusEfetivo = 'expired';
      motivoBloqueio = ehEmpresaVinculada
        ? `A assinatura do grupo econômico (${titularGrupo?.nomeEmpresa}) venceu. A renovação deve ser feita pela empresa titular.`
        : 'Sua assinatura venceu. Renove agora via PIX ou Cartão (InfinitePay) para liberar o sistema imediatamente.';
    }
  } else {
    statusEfetivo = 'active';
  }

  // Empresas vinculadas não recebem banner de cobrança individual (a cobrança é responsabilidade da titular)
  const avisoVencimento = !ehEmpresaVinculada && !cortesia && !bloqueada && diasRestantes <= diasAviso;

  let plano: PlanoAssinatura = row.NomeExibicao
    ? mapPlanoRow(row)
    : {
        CodigoPlano: String(row.CodigoPlano || 'basico'),
        NomeExibicao: 'Essencial',
        Descricao: '',
        Ordem: 1,
        PrecoCentavos: 9990,
        MaxMotoristas: 2,
        MaxAdmins: 1,
        MaxVeiculos: 2,
        MaxRotasMes: 30,
        PermiteRoteirizacao: false,
        PermiteGpsAoVivo: false,
        PermiteImportacaoExcel: false,
        PermiteAcessoApp: false,
        PermiteIntegracaoApi: false,
        MaxCnpjsAdicionais: 0,
        Destaque: false,
        Ativo: true,
      };

  // Durante o período Trial ativo (não vencido/bloqueado), garante acesso completo aos recursos de avaliação (plano Ouro),
  // inclusive para empresas já criadas anteriormente com CodigoPlano = 'basico'.
  if (!cortesia && !bloqueada && statusEfetivo === 'trial' && !['ouro', 'diamante'].includes(plano.CodigoPlano.toLowerCase())) {
    const planoOuro = await obterPlanoPorCodigo('ouro');
    if (planoOuro) {
      plano = planoOuro;
    } else {
      plano = {
        ...plano,
        CodigoPlano: 'ouro',
        NomeExibicao: 'Ouro',
        MaxMotoristas: 40,
        MaxAdmins: 10,
        MaxVeiculos: 40,
        MaxRotasMes: -1,
        PermiteRoteirizacao: true,
        PermiteGpsAoVivo: true,
        PermiteImportacaoExcel: true,
        PermiteAcessoApp: true,
        PermiteIntegracaoApi: true,
        MaxCnpjsAdicionais: 2,
      };
    }
  }

  return {
    idEmpresa,
    codigoPlano: plano.CodigoPlano,
    status: statusBanco,
    statusEfetivo,
    dataInicio: row.DataInicio ? new Date(row.DataInicio).toISOString() : new Date().toISOString(),
    dataVencimento: row.DataVencimento ? new Date(row.DataVencimento).toISOString() : new Date().toISOString(),
    cortesiaVitalicia: cortesia,
    observacoesAdmin: String(row.ObservacoesAdmin || ''),
    ultimaRenovacaoEm: row.UltimaRenovacaoEm ? new Date(row.UltimaRenovacaoEm).toISOString() : null,
    diasRestantes: cortesia ? 9999 : diasRestantes,
    avisoVencimento,
    bloqueada,
    motivoBloqueio,
    diasAvisoConfig: diasAviso,
    whatsappSuporte: String(configs.WHATSAPP_SUPORTE || process.env.WHATSAPP_SUPORTE || '').trim(),
    idEmpresaTitular,
    ehEmpresaVinculada,
    titularGrupo,
    cnpjsVinculadosAtivos: Number(vincCountRes.recordset[0]?.Qtd || 0),
    plano,
    uso,
  };
}

export async function verificarPermissaoRecurso(
  idEmpresa: number,
  recurso: RecursoPlano
): Promise<{ permitido: boolean; mensagem?: string; planoAtual: string }> {
  const resumo = await obterResumoAssinaturaEmpresa(idEmpresa);
  if (resumo.cortesiaVitalicia) {
    return { permitido: true, planoAtual: resumo.plano.NomeExibicao };
  }

  if (recurso === 'roteirizacao' && !resumo.plano.PermiteRoteirizacao) {
    return {
      permitido: false,
      planoAtual: resumo.plano.NomeExibicao,
      mensagem: `A roteirização automática inteligente não está disponível no plano ${resumo.plano.NomeExibicao}. Faça upgrade para o plano Bronze ou superior.`,
    };
  }
  if (recurso === 'gps_ao_vivo' && !resumo.plano.PermiteGpsAoVivo) {
    return {
      permitido: false,
      planoAtual: resumo.plano.NomeExibicao,
      mensagem: `O rastreamento GPS ao vivo não está disponível no plano ${resumo.plano.NomeExibicao}. Faça upgrade para o plano Prata ou superior.`,
    };
  }
  if (recurso === 'importacao_excel' && !resumo.plano.PermiteImportacaoExcel) {
    return {
      permitido: false,
      planoAtual: resumo.plano.NomeExibicao,
      mensagem: `A importação de rotas via planilha Excel não está disponível no plano ${resumo.plano.NomeExibicao}. Faça upgrade para o plano Prata ou superior.`,
    };
  }
  if (recurso === 'acesso_app' && !resumo.plano.PermiteAcessoApp) {
    return {
      permitido: false,
      planoAtual: resumo.plano.NomeExibicao,
      mensagem: `O acesso ao aplicativo do motorista está disponível a partir do plano Prata. Peça ao administrador da sua empresa para fazer upgrade em Planos e Assinatura.`,
    };
  }
  if (recurso === 'integracao_api' && !resumo.plano.PermiteIntegracaoApi) {
    return {
      permitido: false,
      planoAtual: resumo.plano.NomeExibicao,
      mensagem: `A integração via API está disponível a partir do plano Ouro. Faça upgrade em Planos e Assinatura.`,
    };
  }

  return { permitido: true, planoAtual: resumo.plano.NomeExibicao };
}

export async function verificarLimiteCadastro(
  idEmpresa: number,
  tipo: TipoLimiteCadastro
): Promise<{ permitido: boolean; mensagem?: string; atual: number; limite: number }> {
  const resumo = await obterResumoAssinaturaEmpresa(idEmpresa);
  const { plano, uso } = resumo;

  if (resumo.cortesiaVitalicia) {
    return { permitido: true, atual: 0, limite: -1 };
  }

  if (tipo === 'motorista') {
    if (!isLimitUnlimited(plano.MaxMotoristas) && uso.motoristasAtivos >= plano.MaxMotoristas) {
      return {
        permitido: false,
        atual: uso.motoristasAtivos,
        limite: plano.MaxMotoristas,
        mensagem: `Limite do plano ${plano.NomeExibicao} atingido: máximo de ${plano.MaxMotoristas} motorista(s) ativo(s). Faça upgrade em "Planos e Assinatura".`,
      };
    }
    return { permitido: true, atual: uso.motoristasAtivos, limite: plano.MaxMotoristas };
  }

  if (tipo === 'admin') {
    if (!isLimitUnlimited(plano.MaxAdmins) && uso.adminsAtivos >= plano.MaxAdmins) {
      return {
        permitido: false,
        atual: uso.adminsAtivos,
        limite: plano.MaxAdmins,
        mensagem: `Limite do plano ${plano.NomeExibicao} atingido: máximo de ${plano.MaxAdmins} administrador(es) ativo(s). Faça upgrade em "Planos e Assinatura".`,
      };
    }
    return { permitido: true, atual: uso.adminsAtivos, limite: plano.MaxAdmins };
  }

  if (tipo === 'veiculo') {
    if (!isLimitUnlimited(plano.MaxVeiculos) && uso.veiculos >= plano.MaxVeiculos) {
      return {
        permitido: false,
        atual: uso.veiculos,
        limite: plano.MaxVeiculos,
        mensagem: `Limite do plano ${plano.NomeExibicao} atingido: máximo de ${plano.MaxVeiculos} veículo(s). Faça upgrade em "Planos e Assinatura".`,
      };
    }
    return { permitido: true, atual: uso.veiculos, limite: plano.MaxVeiculos };
  }

  if (tipo === 'rota_mes') {
    if (!isLimitUnlimited(plano.MaxRotasMes) && uso.rotasMes >= plano.MaxRotasMes) {
      return {
        permitido: false,
        atual: uso.rotasMes,
        limite: plano.MaxRotasMes,
        mensagem: `Limite do plano ${plano.NomeExibicao} atingido: máximo de ${plano.MaxRotasMes} rota(s) no mês atual. Faça upgrade em "Planos e Assinatura".`,
      };
    }
    return { permitido: true, atual: uso.rotasMes, limite: plano.MaxRotasMes };
  }

  return { permitido: true, atual: 0, limite: -1 };
}
