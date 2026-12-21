"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sql = void 0;
exports.getPool = getPool;
exports.executeQuery = executeQuery;
exports.executeQueryWithParams = executeQueryWithParams;
const mssql_1 = __importDefault(require("mssql"));
exports.sql = mssql_1.default;
// Configuração flexível do SQL Server (Ambiente Dev & Produção VPS)
// IMPORTANTE: credenciais devem vir exclusivamente do arquivo .env / variáveis de ambiente
const sqlConfig = {
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    server: process.env.DB_SERVER || 'localhost',
    database: process.env.DB_NAME || process.env.DB_DATABASE || 'startapp_magicroute',
    port: process.env.DB_PORT ? parseInt(process.env.DB_PORT, 10) : undefined,
    connectionTimeout: 15000,
    requestTimeout: 60000,
    options: {
        ...(process.env.DB_INSTANCE
            ? { instanceName: process.env.DB_INSTANCE }
            : !process.env.DB_SERVER || process.env.DB_SERVER === 'localhost'
                ? { instanceName: 'TIDSCI_2022' }
                : {}),
        encrypt: process.env.DB_ENCRYPT === 'true',
        trustServerCertificate: true,
    },
    pool: {
        max: 15,
        min: 0,
        idleTimeoutMillis: 30000,
    },
};
let pool = null;
let connectingPromise = null;
async function resetPool(brokenPool) {
    if (pool === brokenPool || !brokenPool) {
        const target = brokenPool || pool;
        pool = null;
        if (target) {
            try {
                await target.close();
            }
            catch {
                // ignora erro ao fechar pool já quebrado
            }
        }
    }
}
async function getPool() {
    if (pool && pool.connected) {
        return pool;
    }
    // Evita múltiplas reconexões simultâneas em rajadas de requisições
    if (connectingPromise) {
        return connectingPromise;
    }
    connectingPromise = (async () => {
        try {
            if (pool && !pool.connected) {
                await resetPool(pool);
            }
            const newPool = await new mssql_1.default.ConnectionPool(sqlConfig).connect();
            newPool.on('error', (err) => {
                console.error('[SQL Pool Error]', err?.message || err);
                resetPool(newPool).catch(() => { });
            });
            pool = newPool;
            console.log('✅ Conectado ao SQL Server');
            return newPool;
        }
        catch (err) {
            pool = null;
            throw err;
        }
        finally {
            connectingPromise = null;
        }
    })();
    return connectingPromise;
}
async function executeQuery(query) {
    const db = await getPool();
    const request = db.request();
    request.timeout = 300000; // 5 minutos para otimizações pesadas
    const result = await request.query(query);
    return result.recordset;
}
async function executeQueryWithParams(query, params) {
    const db = await getPool();
    const request = db.request();
    for (const [name, param] of Object.entries(params)) {
        request.input(name, param.type, param.value);
    }
    const result = await request.query(query);
    return result.recordset;
}
//# sourceMappingURL=database.js.map