import { Request, Response, NextFunction } from 'express';
export interface AuthPayload {
    idEmpresa: number;
    codigo: number;
    nomeUsuario: string;
    tipoPessoa: string;
    tipoPessoaAtivo: 'Administrador' | 'Motorista';
    isSuperAdmin?: boolean;
}
declare global {
    namespace Express {
        interface Request {
            auth?: AuthPayload;
        }
    }
}
export declare function isBcryptHash(val?: string | null): boolean;
export declare function hashPassword(plain: string): Promise<string>;
export declare function verifyAndUpgradePassword(plain: string, stored: string, idEmpresa: number, codigo: number): Promise<boolean>;
export declare function ensureSecuritySchema(): Promise<void>;
export declare function signAuthToken(payload: AuthPayload): string;
export declare function verifyAuthToken(token: string): AuthPayload | null;
/**
 * Middleware global de autenticação JWT + isolamento multi-tenant (enforceTenant).
 * Deriva idEmpresa e perfil exclusivamente do token assinado — nunca confia no cliente.
 */
export declare function jwtAuthMiddleware(req: Request, res: Response, next: NextFunction): void;
/**
 * Middleware RBAC para rotas administrativas (aceita apenas perfil 'A' ou 'A/M').
 */
export declare function requireAdmin(req: Request, res: Response, next: NextFunction): void;
/**
 * Middleware RBAC para rotas do Painel Master (Super Admin).
 */
export declare function requireSuperAdmin(req: Request, res: Response, next: NextFunction): void;
export declare const apiKeyAuth: typeof jwtAuthMiddleware;
//# sourceMappingURL=auth.d.ts.map