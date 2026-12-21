declare const router: import("express-serve-static-core").Router;
/**
 * Função utilitária parametrizada para registrar log no SQL Server.
 */
export declare function registrarLogInterno(params: {
    idEmpresa: number;
    idLote: number | null;
    usuario: string;
    tipoAcao: string;
    descricao: string;
}): Promise<void>;
export default router;
//# sourceMappingURL=logs.routes.d.ts.map