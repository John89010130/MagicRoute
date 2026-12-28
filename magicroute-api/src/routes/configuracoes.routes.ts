import { Router, Request, Response } from 'express';
import { getPool, sql } from '../config/database';
import { requireAdmin } from '../middleware/auth';
import { requireIntegracaoApi } from '../middleware/subscription';
import { obterResumoAssinaturaEmpresa } from '../services/subscription.service';
import {
  DEFAULT_FUSO_HORARIO,
  sanitizarFusoHorario,
  sanitizarGradeJornada,
} from '../services/jornada.service';

const router = Router();

/**
 * GET /api/configuracoes/empresa/:idEmpresa
 * Retorna as configurações globais da empresa autenticada (isolado pelo JWT)
 */
router.get('/empresa/:idEmpresa', async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(401).json({ erro: 'Empresa não identificada na sessão.' });
    }

    const pool = await getPool();
    const result = await pool.request()
      .input('idEmpresa', sql.Int, idEmpresa)
      .query(`
        SELECT
          IDEmpresa,
          TempoAtendimentoPadrao,
          ISNULL(PermiteMotoristaRoteirizar, 0) AS PermiteMotoristaRoteirizar,
          JornadaPadraoJson,
          FusoHorario
        FROM startapp_magicroute..Empresas
        WHERE IDEmpresa = @idEmpresa
      `);

    if (result.recordset.length > 0) {
      const row = result.recordset[0];
      const jornadaPadrao = sanitizarGradeJornada(row.JornadaPadraoJson);
      const fusoHorario = sanitizarFusoHorario(row.FusoHorario || DEFAULT_FUSO_HORARIO);
      res.json({
        ...row,
        JornadaPadrao: jornadaPadrao,
        JornadaPadraoJson: row.JornadaPadraoJson || JSON.stringify(jornadaPadrao),
        FusoHorario: fusoHorario,
      });
    } else {
      res.status(404).json({ erro: 'Empresa não encontrada.' });
    }
  } catch (err: any) {
    console.error('[CONFIG GET]', err?.message);
    res.status(500).json({ erro: 'Erro ao buscar configurações.' });
  }
});

/**
 * PATCH /api/configuracoes/empresa
 * Atualiza configurações globais da empresa (restrito a Admin)
 */
router.patch('/empresa', requireAdmin, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const {
      TempoAtendimentoPadrao,
      PermiteMotoristaRoteirizar,
      JornadaPadrao,
      JornadaPadraoJson,
      FusoHorario,
    } = req.body;
    if (!idEmpresa || isNaN(idEmpresa)) {
      return res.status(401).json({ sucesso: false, mensagem: 'Empresa não identificada.' });
    }

    const pool = await getPool();
    const request = pool.request().input('idEmpresa', sql.Int, idEmpresa);
    const updates: string[] = [];

    if (TempoAtendimentoPadrao !== undefined && TempoAtendimentoPadrao !== '') {
      const tempo = Number(TempoAtendimentoPadrao);
      if (isNaN(tempo) || tempo < 0 || tempo > 240) {
        return res.status(400).json({ sucesso: false, mensagem: 'Tempo médio de atendimento inválido.' });
      }
      request.input('tempo', sql.Int, tempo);
      updates.push('TempoAtendimentoPadrao = @tempo');
    }

    if (PermiteMotoristaRoteirizar !== undefined) {
      request.input('permite', sql.Bit, PermiteMotoristaRoteirizar ? 1 : 0);
      updates.push('PermiteMotoristaRoteirizar = @permite');
    }

    let jornadaSanitizada: any = undefined;
    const rawJornada = JornadaPadrao !== undefined ? JornadaPadrao : JornadaPadraoJson;
    if (rawJornada !== undefined) {
      jornadaSanitizada = sanitizarGradeJornada(rawJornada);
      request.input('jornadaPadraoJson', sql.NVarChar(sql.MAX), JSON.stringify(jornadaSanitizada));
      updates.push('JornadaPadraoJson = @jornadaPadraoJson');
    }

    let fusoSanitizado: string | undefined = undefined;
    if (FusoHorario !== undefined) {
      fusoSanitizado = sanitizarFusoHorario(String(FusoHorario || DEFAULT_FUSO_HORARIO));
      request.input('fusoHorario', sql.NVarChar(60), fusoSanitizado);
      updates.push('FusoHorario = @fusoHorario');
    }

    if (updates.length > 0) {
      await request.query(`
        UPDATE startapp_magicroute..Empresas
        SET ${updates.join(', ')}
        WHERE IDEmpresa = @idEmpresa
      `);
    }

    res.json({
      sucesso: true,
      mensagem: 'Configurações atualizadas com sucesso.',
      ...(jornadaSanitizada ? { JornadaPadrao: jornadaSanitizada } : {}),
      ...(fusoSanitizado ? { FusoHorario: fusoSanitizado } : {}),
    });
  } catch (err: any) {
    console.error('[CONFIG PATCH]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao salvar configurações.' });
  }
});

/**
 * GET /api/configuracoes/integracao-api
 * Status e parâmetros da integração ERP via API (restrito a Admin + planos com PermiteIntegracaoApi)
 */
router.get('/integracao-api', requireAdmin, requireIntegracaoApi, async (req: Request, res: Response) => {
  try {
    const idEmpresa = Number(req.auth?.idEmpresa);
    const resumo = await obterResumoAssinaturaEmpresa(idEmpresa);
    res.json({
      sucesso: true,
      habilitado: true,
      idEmpresa,
      plano: resumo.plano.NomeExibicao,
      codigoPlano: resumo.plano.CodigoPlano,
      endpoints: {
        importarLote: '/api/entregas/importar-lote',
        importarRotasExcel: '/api/entregas/importar-rotas-excel',
        listarEntregasPorData: '/api/entregas/por-data',
        consultarLote: '/api/entregas/lote-info/:idLote',
      },
    });
  } catch (err: any) {
    console.error('[CONFIG integracao-api]', err?.message);
    res.status(500).json({ sucesso: false, mensagem: 'Erro ao consultar status da integração API.' });
  }
});

export default router;
