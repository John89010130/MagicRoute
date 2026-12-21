"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const mssql_1 = __importDefault(require("mssql"));
const sql_service_1 = require("../services/sql.service");
const database_1 = require("../config/database");
const router = (0, express_1.Router)();
// ==========================================
// ENTREGAS - MagicRoute (startapp_magicroute)
// ==========================================
/**
 * GET /api/entregas/por-data
 * Busca entregas por data (agrupado por lote)
 */
router.get('/por-data', async (req, res) => {
    const idEmpresa = (0, sql_service_1.sanitize)(req.query.IdEmpresa || '');
    if (!(0, sql_service_1.requireParam)(idEmpresa, 'IdEmpresa', res))
        return;
    const codigoMotorista = (0, sql_service_1.sanitize)(req.query.CodigoMotorista || '');
    let dataInicial = (0, sql_service_1.sanitize)(req.query.DataInicial || '');
    let dataFinal = (0, sql_service_1.sanitize)(req.query.DataFinal || '');
    if (dataInicial && !dataFinal)
        dataFinal = dataInicial;
    let whereConds = [`lot.IDEmpresa = ${idEmpresa}`];
    if (codigoMotorista) {
        whereConds.push(`lot.CodigoMotorista = ${codigoMotorista}`);
    }
    if (dataInicial) {
        whereConds.push(`(
      lot.DataLote = '${dataInicial}'
      OR TRY_CAST(lot.DataLote AS DATE) BETWEEN TRY_CAST('${dataInicial}' AS DATE) AND TRY_CAST('${dataFinal}' AS DATE)
      OR TRY_CAST(ent.DataEntrega AS DATE) BETWEEN TRY_CAST('${dataInicial}' AS DATE) AND TRY_CAST('${dataFinal}' AS DATE)
    )`);
    }
    const query = `SELECT
    lot.IDLote,
    lot.IDEmpresa,
    lot.DataLote AS DataEntrega,
    lot.CodigoMotorista,
    MAX(u.Nome) AS NomeMotorista,
    MAX(locSaida.NomeLocal) AS LocalSaida,
    MAX(locChegada.NomeLocal) AS LocalChegada,
    MAX(vei.Veiculo) AS Veiculo,
    MAX(vei.UrlVeiculo) AS UrlVeiculo,
    MAX(vei.PlacaEntrega) AS PlacaEntrega,
    lot.HoraSaidaPrevista,
    lot.HoraRetornoPrevista,
    MAX(lot.Observacoes) AS Observacoes,
    COUNT(DISTINCT CASE WHEN ent.StatusEntrega = 'Pendente' THEN ent.NumeroPedido END) AS Pendente,
    COUNT(DISTINCT CASE WHEN ent.StatusEntrega = 'Entregue' THEN ent.NumeroPedido END) AS Entregue,
    COUNT(DISTINCT CASE WHEN ent.StatusEntrega = 'Em Transporte' OR ent.StatusEntrega = 'EM_ROTA' THEN ent.NumeroPedido END) AS EmTransporte,
    COUNT(DISTINCT ent.NumeroPedido) AS Total,
    ISNULL(lot.Situacao, 'Em Aberto') AS SituacaoLote,
    lot.StatusRoteirizacao
    FROM startapp_magicroute..Lotes lot
    LEFT JOIN startapp_magicroute..Usuarios u ON u.IDEmpresa = lot.IDEmpresa AND u.Codigo = CAST(lot.CodigoMotorista AS NVARCHAR) AND u.TipoPessoa IN ('M', 'A/M')
    LEFT JOIN startapp_magicroute..Veiculos vei ON vei.IdEmpresa = lot.IDEmpresa AND vei.CodigoVeiculo = lot.CodigoVeiculo
    LEFT JOIN startapp_magicroute..Locais locSaida ON locSaida.IDEmpresa = lot.IDEmpresa AND locSaida.CodigoLocal = lot.CodigoLocalSaida
    LEFT JOIN startapp_magicroute..Locais locChegada ON locChegada.IDEmpresa = lot.IDEmpresa AND locChegada.CodigoLocal = lot.CodigoLocalChegada
    LEFT JOIN startapp_magicroute..LotesEntregas ent ON ent.IDEmpresa = lot.IDEmpresa AND ent.IDLote = lot.IDLote
    WHERE ${whereConds.join(' AND ')}
    GROUP BY lot.IDLote, lot.IDEmpresa, lot.DataLote, lot.CodigoMotorista, lot.HoraSaidaPrevista, lot.HoraRetornoPrevista, lot.Situacao, lot.StatusRoteirizacao
    ORDER BY lot.IDLote DESC`;
    await (0, sql_service_1.execAndRespond)(query, res);
});
/**
 * GET /api/entregas/por-lote
 * Busca entregas de um lote específico
 */
router.get('/por-lote', async (req, res) => {
    const idEmpresa = (0, sql_service_1.sanitize)(req.query.IdEmpresa || '');
    if (!(0, sql_service_1.requireParam)(idEmpresa, 'IdEmpresa', res))
        return;
    const codigoMotorista = (0, sql_service_1.sanitize)(req.query.CodigoMotorista || '');
    if (!(0, sql_service_1.requireParam)(codigoMotorista, 'CodigoMotorista', res))
        return;
    const idLote = (0, sql_service_1.sanitize)(req.query.IDLote || '');
    if (!(0, sql_service_1.requireParam)(idLote, 'IDLote', res))
        return;
    const query = `SELECT * FROM startapp_magicroute..Entregas ent
    WHERE ent.IDEmpresa = ${idEmpresa} AND ent.CodigoMotorista = ${codigoMotorista} AND ent.IDLote = ${idLote}
    ORDER BY ent.SequenciaRoteirizada, ent.SequenciaOriginal ASC`;
    await (0, sql_service_1.execAndRespond)(query, res);
});
/**
 * PATCH /api/entregas/salvar-hora-saida
 * Atualiza apenas a hora de saída do lote
 */
router.patch('/salvar-hora-saida', async (req, res) => {
    const { IDEmpresa, IDLote, HoraSaida } = req.body;
    if (!IDEmpresa || !IDLote)
        return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros.' });
    try {
        await (0, database_1.executeQuery)(`
      UPDATE startapp_magicroute..Lotes 
      SET HoraSaidaPrevista = '${(0, sql_service_1.sanitize)(HoraSaida || '')}'
      WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
    `);
        res.json({ sucesso: true, mensagem: 'Hora atualizada.' });
    }
    catch (err) {
        res.status(500).json({ sucesso: false, mensagem: err.message });
    }
});
/**
 * PATCH /api/entregas/salvar-tempo-atendimento
 * Atualiza apenas o tempo de atendimento (parada) do lote
 */
router.patch('/salvar-tempo-atendimento', async (req, res) => {
    const { IDEmpresa, IDLote, TempoAtendimento } = req.body;
    if (!IDEmpresa || !IDLote)
        return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros.' });
    try {
        const valorSet = TempoAtendimento === null || TempoAtendimento === '' ? 'NULL' : Number(TempoAtendimento);
        await (0, database_1.executeQuery)(`
      UPDATE startapp_magicroute..Lotes 
      SET TempoAtendimento = ${valorSet}
      WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
    `);
        res.json({ sucesso: true, mensagem: 'Tempo de atendimento atualizado.' });
    }
    catch (err) {
        res.status(500).json({ sucesso: false, mensagem: err.message });
    }
});
/**
 * PATCH /api/entregas/alterar-motorista
 * Atualiza o motorista designado para o lote
 */
router.patch('/alterar-motorista', async (req, res) => {
    const { IDEmpresa, IDLote, CodigoMotorista } = req.body;
    if (!IDEmpresa || !IDLote || !CodigoMotorista) {
        return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros (IDEmpresa, IDLote ou CodigoMotorista).' });
    }
    try {
        await (0, database_1.executeQuery)(`
      UPDATE startapp_magicroute..Lotes 
      SET CodigoMotorista = ${Number(CodigoMotorista)}
      WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
    `);
        res.json({ sucesso: true, mensagem: 'Motorista do lote alterado com sucesso.' });
    }
    catch (err) {
        res.status(500).json({ sucesso: false, mensagem: err.message });
    }
});
/**
 * PATCH /api/entregas/salvar-data-lote
 * Atualiza a data do lote inteiro e todas as entregas do lote
 */
router.patch('/salvar-data-lote', async (req, res) => {
    const { IDEmpresa, IDLote, DataLote } = req.body;
    if (!IDEmpresa || !IDLote || !DataLote) {
        return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros.' });
    }
    try {
        let dateISO = ''; // YYYY-MM-DD
        let dateBR = ''; // DD/MM/YYYY
        const cleanDate = (0, sql_service_1.sanitize)(DataLote);
        if (cleanDate.includes('-')) {
            const parts = cleanDate.split('-');
            dateISO = cleanDate;
            dateBR = `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
        else if (cleanDate.includes('/')) {
            const parts = cleanDate.split('/');
            dateISO = `${parts[2]}-${parts[1]}-${parts[0]}`;
            dateBR = cleanDate;
        }
        else {
            return res.status(400).json({ sucesso: false, mensagem: 'Formato de data inválido. Use YYYY-MM-DD ou DD/MM/YYYY.' });
        }
        await (0, database_1.executeQuery)(`
      UPDATE startapp_magicroute..Lotes 
      SET DataLote = '${dateISO}'
      WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
    `);
        await (0, database_1.executeQuery)(`
      UPDATE startapp_magicroute..LotesEntregas 
      SET DataEntrega = '${dateBR}'
      WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
    `);
        res.json({ sucesso: true, mensagem: 'Data do lote e entregas atualizada.' });
    }
    catch (err) {
        res.status(500).json({ sucesso: false, mensagem: err.message });
    }
});
const google_service_1 = require("../services/google.service");
const routing_service_1 = require("../services/routing.service");
const logs_routes_1 = require("./logs.routes");
/**
 * POST /api/entregas/roteirizar
 * Executa roteirização de um lote
 */
router.post('/roteirizar', async (req, res) => {
    console.log('--- ROTEIRIZAR BODY ---', req.body);
    const { IDEmpresa, IDLote, OtimizarRota, HoraSaida, TempoAtendimento } = req.body;
    let mensagemSucesso = '';
    // Força a gravação síncrona dos valores na base ANTES de rodar a roteirização para evitar corrida com o onBlur
    if (HoraSaida !== undefined || TempoAtendimento !== undefined) {
        try {
            const horaStr = HoraSaida ? `'${(0, sql_service_1.sanitize)(HoraSaida)}'` : 'HoraSaidaPrevista';
            const tempoStr = TempoAtendimento === '' || TempoAtendimento === null || TempoAtendimento === undefined ? 'NULL' : Number(TempoAtendimento);
            await (0, database_1.executeQuery)(`
        UPDATE startapp_magicroute..Lotes 
        SET HoraSaidaPrevista = ${HoraSaida !== undefined ? horaStr : 'HoraSaidaPrevista'},
            TempoAtendimento = ${TempoAtendimento !== undefined ? tempoStr : 'TempoAtendimento'}
        WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
      `);
        }
        catch (e) {
            console.error('Erro ao salvar campos opcionais antes da roteirizacao', e);
        }
    }
    try {
        if (Number(OtimizarRota) !== 0) {
            // 1. Tenta no master2 (onde as procedures estão localizadas)
            await (0, database_1.executeQuery)(`EXEC master2..ExecutaRoteirizacao ${Number(IDEmpresa)}, ${Number(IDLote)}, ${Number(OtimizarRota)}`);
            mensagemSucesso = 'Roteirizado via procedure original no master2.';
        }
        else {
            mensagemSucesso = 'Ordem manual preservada. Calculando apenas ETAs.';
        }
    }
    catch (err2) {
        console.warn('Falhou no master2. Tentando no master...', err2.message);
        try {
            if (Number(OtimizarRota) !== 0) {
                // 2. Tenta no master (fallback histórico)
                await (0, database_1.executeQuery)(`EXEC master..ExecutaRoteirizacao ${Number(IDEmpresa)}, ${Number(IDLote)}, ${Number(OtimizarRota)}`);
                mensagemSucesso = 'Roteirizado via procedure no master.';
            }
        }
        catch (err) {
            console.warn('Procedure no master não encontrada ou falhou. Rodando fallback inteligente...', err.message);
            try {
                // ══════════════════════════════════════════════════════════
                // FALLBACK: Roteirização Inteligente com Janelas de Tempo
                // ══════════════════════════════════════════════════════════
                // Buscar entregas com campos de janela de tempo e locais de saída/chegada
                const queryGet = `SELECT le.IDEmpresa, le.IDLote, le.NrNotaFiscal, le.NumeroPedido, le.SequenciaOriginal,
                            le.LatitudeEntrega, le.LongitudeEntrega, 
                            le.DataEntrega, le.DataEntregaExigida, le.HoraEntregaExigida,
                            le.HoraRecebimentoInicio1, le.HoraRecebimentoFim1,
                            le.HoraRecebimentoInicio2, le.HoraRecebimentoFim2,
                            le.StatusEntrega,
                            loc.Latitude as LatOrigemSaida, loc.Longitude as LngOrigemSaida,
                            locCheg.Latitude as LatDestinoChegada, locCheg.Longitude as LngDestinoChegada
                          FROM startapp_magicroute..LotesEntregas le
                          INNER JOIN startapp_magicroute..Lotes l ON l.IDLote = le.IDLote AND l.IDEmpresa = le.IDEmpresa
                          LEFT JOIN startapp_magicroute..Locais loc ON loc.CodigoLocal = l.CodigoLocalSaida AND loc.IDEmpresa = l.IDEmpresa
                          LEFT JOIN startapp_magicroute..Locais locCheg ON locCheg.CodigoLocal = l.CodigoLocalChegada AND locCheg.IDEmpresa = l.IDEmpresa
                          WHERE le.IDEmpresa = ${Number(IDEmpresa)} AND le.IDLote = ${Number(IDLote)}`;
                const entregas = await (0, database_1.executeQuery)(queryGet);
                if (entregas.length === 0) {
                    return res.json({ sucesso: true, mensagem: 'Nenhuma entrega encontrada para roteirizar.' });
                }
                // Buscar configuração de hora de saída e tempo de atendimento
                const configResult = await (0, database_1.executeQuery)(`
          SELECT l.HoraSaidaPrevista, l.TempoAtendimento, e.TempoAtendimentoPadrao 
          FROM startapp_magicroute..Lotes l
          INNER JOIN startapp_magicroute..Empresas e ON e.IDEmpresa = l.IDEmpresa
          WHERE l.IDEmpresa = ${Number(IDEmpresa)} AND l.IDLote = ${Number(IDLote)}
        `);
                const horaSaidaConfig = HoraSaida || (configResult.length > 0 ? configResult[0].HoraSaidaPrevista : '08:00') || '08:00';
                let tempoAtendimentoMin = 5;
                if (configResult.length > 0) {
                    if (configResult[0].TempoAtendimento !== null)
                        tempoAtendimentoMin = configResult[0].TempoAtendimento;
                    else if (configResult[0].TempoAtendimentoPadrao !== null)
                        tempoAtendimentoMin = configResult[0].TempoAtendimentoPadrao;
                }
                // Coordenadas do local de saída e retorno
                let origemLat = parseFloat(entregas[0].LatOrigemSaida || '0');
                let origemLng = parseFloat(entregas[0].LngOrigemSaida || '0');
                let destinoLat = parseFloat(entregas[0].LatDestinoChegada || '0');
                let destinoLng = parseFloat(entregas[0].LngDestinoChegada || '0');
                const isStatusConcluido = (rawStatus) => {
                    const s = String(rawStatus || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
                    if (!s || s.includes('nao entregue') || s.includes('nao realizado') || s.includes('pendente'))
                        return false;
                    return s === 'entregue' || s.includes('concluido') || s.includes('finalizada') || s.includes('entrega realizada');
                };
                // Filtrar entregas já concluídas (manter posição, não reordenar; "Nao Entregue" segue pendente!)
                const entregasConcluidas = entregas.filter((e) => isStatusConcluido(e.StatusEntrega));
                const entregasPendentes = entregas.filter((e) => !isStatusConcluido(e.StatusEntrega));
                if (Number(OtimizarRota) === 0) {
                    mensagemSucesso = 'Recálculo de ETAs mantendo a ordem manual.';
                }
                else {
                    // Preparar dados para o serviço de roteirização
                    const pontosParaRoteirizar = entregasPendentes
                        .map((e) => ({
                        NrNotaFiscal: e.NrNotaFiscal || '',
                        NumeroPedido: e.NumeroPedido || '',
                        SequenciaOriginal: Number(e.SequenciaOriginal || 0),
                        LatitudeEntrega: e.LatitudeEntrega || '0',
                        LongitudeEntrega: e.LongitudeEntrega || '0',
                        DataEntrega: e.DataEntrega || '',
                        DataEntregaExigida: e.DataEntregaExigida || '',
                        HoraEntregaExigida: e.HoraEntregaExigida || '',
                        HoraRecebimentoInicio1: e.HoraRecebimentoInicio1 || '',
                        HoraRecebimentoFim1: e.HoraRecebimentoFim1 || '',
                        HoraRecebimentoInicio2: e.HoraRecebimentoInicio2 || '',
                        HoraRecebimentoFim2: e.HoraRecebimentoFim2 || '',
                        StatusEntrega: e.StatusEntrega || '',
                        lat: parseFloat(e.LatitudeEntrega || '0'),
                        lng: parseFloat(e.LongitudeEntrega || '0'),
                    }))
                        .filter((p) => !isNaN(p.lat) && !isNaN(p.lng) && p.lat !== 0 && p.lng !== 0);
                    const semCoordenadas = entregasPendentes.filter((e) => {
                        const lat = parseFloat(e.LatitudeEntrega || '0');
                        const lng = parseFloat(e.LongitudeEntrega || '0');
                        return isNaN(lat) || isNaN(lng) || (lat === 0 && lng === 0);
                    });
                    if (pontosParaRoteirizar.length <= 1 && semCoordenadas.length === entregasPendentes.length) {
                        // Sem coordenadas válidas – atribuir sequência padrão
                        for (let i = 0; i < entregas.length; i++) {
                            const nf = entregas[i].NrNotaFiscal || '';
                            const ped = entregas[i].NumeroPedido || '';
                            const seqOrig = entregas[i].SequenciaOriginal;
                            let whereMatch = `IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}`;
                            if (seqOrig) {
                                whereMatch += ` AND SequenciaOriginal = ${seqOrig}`;
                            }
                            else {
                                whereMatch += ` AND (NrNotaFiscal = '${nf}' OR NumeroPedido = '${ped}')`;
                            }
                            await (0, database_1.executeQuery)(`UPDATE startapp_magicroute..LotesEntregas 
                                  SET SequenciaRoteirizada = ${i + 1} 
                                  WHERE ${whereMatch}`);
                        }
                        mensagemSucesso = 'Roteirizado por ordem padrão (sem coordenadas suficientes).';
                    }
                    else {
                        // ═══ ROTEIRIZAÇÃO: DEDUPLICAÇÃO DE MESMA COORDENADA + SUPORTE > 25 PARADAS ═══
                        let rotaOtimizada = [];
                        // Agrupa entregas no mesmo ponto físico (4 casas decimais ~11m) para economizar waypoints e mantê-las juntas
                        const gruposMap = new Map();
                        for (const p of pontosParaRoteirizar) {
                            const key = `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
                            if (!gruposMap.has(key))
                                gruposMap.set(key, []);
                            gruposMap.get(key).push(p);
                        }
                        const representantes = Array.from(gruposMap.values()).map(g => g[0]);
                        // Fallback seguro se o Local de Saída não tiver GPS (evita enviar 0,0 — Oceano Atlântico)
                        if ((isNaN(origemLat) || isNaN(origemLng) || (origemLat === 0 && origemLng === 0)) && representantes.length > 0) {
                            origemLat = representantes[0].lat;
                            origemLng = representantes[0].lng;
                        }
                        if (isNaN(destinoLat) || isNaN(destinoLng) || (destinoLat === 0 && destinoLng === 0)) {
                            destinoLat = origemLat;
                            destinoLng = origemLng;
                        }
                        const origin = { lat: origemLat, lng: origemLng };
                        const destination = { lat: destinoLat, lng: destinoLng };
                        const temJanelaHorario = representantes.some((p) => Boolean(String(p.HoraRecebimentoInicio1 || '').trim()) ||
                            Boolean(String(p.HoraRecebimentoFim1 || '').trim()) ||
                            Boolean(String(p.HoraRecebimentoInicio2 || '').trim()) ||
                            Boolean(String(p.HoraRecebimentoFim2 || '').trim()) ||
                            Boolean(String(p.HoraEntregaExigida || '').trim()));
                        // Google Directions API TSP aceita no máximo 25 waypoints e NÃO respeita janelas de recebimento;
                        // quando há janelas cadastradas, usamos o otimizador com janelas diretamente!
                        if (representantes.length <= 25 && !temJanelaHorario) {
                            const waypoints = representantes.map(p => ({ lat: p.lat, lng: p.lng }));
                            try {
                                const resGoogleTSP = await (0, google_service_1.getDirectionsETA)(origin, destination, waypoints, true);
                                if (resGoogleTSP && resGoogleTSP.waypoint_order && resGoogleTSP.waypoint_order.length > 0) {
                                    const repsOrdenados = resGoogleTSP.waypoint_order.map((idx) => representantes[idx]);
                                    for (const rep of repsOrdenados) {
                                        const key = `${rep.lat.toFixed(4)},${rep.lng.toFixed(4)}`;
                                        rotaOtimizada.push(...(gruposMap.get(key) || [rep]));
                                    }
                                    console.log(`[GOOGLE MAPS TSP] Rota ordenada (${representantes.length} paradas únicas / ${rotaOtimizada.length} entregas).`);
                                }
                            }
                            catch (gErr) {
                                console.warn('[GOOGLE MAPS TSP] Erro ao chamar Google TSP, executando fallback local:', gErr.message);
                            }
                        }
                        else if (temJanelaHorario) {
                            console.log(`[ROTEIRIZAÇÃO] Lote possui janelas de recebimento/horário exigido. Usando otimizador com janelas de tempo.`);
                        }
                        else {
                            console.log(`[ROTEIRIZAÇÃO] Lote com ${representantes.length} paradas únicas (> 25 limite Google TSP). Usando otimizador 2-Opt com janelas e velocidade rodoviária.`);
                        }
                        if (rotaOtimizada.length === 0) {
                            const repsOtimizados = (0, routing_service_1.ordenarPorJanelasDeTempo)(representantes, horaSaidaConfig, tempoAtendimentoMin, origemLat, origemLng);
                            for (const rep of repsOtimizados) {
                                const key = `${rep.lat.toFixed(4)},${rep.lng.toFixed(4)}`;
                                rotaOtimizada.push(...(gruposMap.get(key) || [rep]));
                            }
                        }
                        // Gravar sequências das entregas otimizadas
                        let seq = 1;
                        for (const p of rotaOtimizada) {
                            const nf = p.NrNotaFiscal || '';
                            const ped = p.NumeroPedido || '';
                            const seqOrig = p.SequenciaOriginal ? Number(p.SequenciaOriginal) : null;
                            let whereMatch = `IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}`;
                            if (ped && seqOrig !== null && seqOrig > 0) {
                                whereMatch += ` AND NumeroPedido = '${ped}' AND SequenciaOriginal = ${seqOrig}`;
                            }
                            else if (ped) {
                                whereMatch += ` AND NumeroPedido = '${ped}'`;
                            }
                            else if (seqOrig !== null && seqOrig > 0) {
                                whereMatch += ` AND SequenciaOriginal = ${seqOrig}`;
                            }
                            else if (nf) {
                                whereMatch += ` AND NrNotaFiscal = '${nf}'`;
                            }
                            await (0, database_1.executeQuery)(`UPDATE startapp_magicroute..LotesEntregas 
                                  SET SequenciaRoteirizada = ${seq++} 
                                  WHERE ${whereMatch}`);
                        }
                        // Entregas sem coordenadas: colocar no final
                        for (const e of semCoordenadas) {
                            const nf = e.NrNotaFiscal || '';
                            const ped = e.NumeroPedido || '';
                            const seqOrig = e.SequenciaOriginal;
                            let whereMatch = `IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}`;
                            if (seqOrig) {
                                whereMatch += ` AND SequenciaOriginal = ${seqOrig}`;
                            }
                            else {
                                whereMatch += ` AND (NrNotaFiscal = '${nf}' OR NumeroPedido = '${ped}')`;
                            }
                            await (0, database_1.executeQuery)(`UPDATE startapp_magicroute..LotesEntregas 
                                  SET SequenciaRoteirizada = ${seq++} 
                                  WHERE ${whereMatch}`);
                        }
                        // Entregas concluídas: manter no final (não reordenar)
                        for (const e of entregasConcluidas) {
                            const nf = e.NrNotaFiscal || '';
                            const ped = e.NumeroPedido || '';
                            const seqOrig = e.SequenciaOriginal;
                            let whereMatch = `IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}`;
                            if (seqOrig) {
                                whereMatch += ` AND SequenciaOriginal = ${seqOrig}`;
                            }
                            else {
                                whereMatch += ` AND (NrNotaFiscal = '${nf}' OR NumeroPedido = '${ped}')`;
                            }
                            await (0, database_1.executeQuery)(`UPDATE startapp_magicroute..LotesEntregas 
                                  SET SequenciaRoteirizada = ${seq++} 
                                  WHERE ${whereMatch}`);
                        }
                        mensagemSucesso = 'Roteirizado com sucesso pelo algoritmo inteligente (janelas de tempo).';
                    }
                }
            }
            catch (fallbackErr) {
                console.error('Falha geral no fallback da roteirização:', fallbackErr.message);
                return res.status(500).json({ sucesso: false, mensagem: 'Erro na roteirização: ' + fallbackErr.message });
            }
        }
    }
    // --- CÁLCULO DE ETA (Tempo Estimado) COM GOOGLE MAPS (COM CHUNKING PARA > 25 PARADAS) ---
    try {
        const entregasOrdenadas = await (0, database_1.executeQuery)(`
      SELECT e.NrNotaFiscal, e.NumeroPedido, e.SequenciaOriginal, e.LatitudeEntrega, e.LongitudeEntrega, 
             e.HoraRecebimentoInicio1, e.HoraRecebimentoFim1, 
             e.HoraRecebimentoInicio2, e.HoraRecebimentoFim2,
             loc.Latitude as LatitudeLocalSaida, loc.Longitude as LongitudeLocalSaida, 
             locCheg.Latitude as LatitudeLocalChegada, locCheg.Longitude as LongitudeLocalChegada, 
             l.HoraSaidaPrevista, l.DataLote
      FROM startapp_magicroute..LotesEntregas e
      INNER JOIN startapp_magicroute..Lotes l ON l.IDLote = e.IDLote AND l.IDEmpresa = e.IDEmpresa
      LEFT JOIN startapp_magicroute..Locais loc ON loc.CodigoLocal = l.CodigoLocalSaida AND loc.IDEmpresa = l.IDEmpresa
      LEFT JOIN startapp_magicroute..Locais locCheg ON locCheg.CodigoLocal = l.CodigoLocalChegada AND locCheg.IDEmpresa = l.IDEmpresa
      WHERE e.IDEmpresa = ${Number(IDEmpresa)} AND e.IDLote = ${Number(IDLote)}
      ORDER BY e.SequenciaRoteirizada ASC, e.SequenciaOriginal ASC
    `);
        if (entregasOrdenadas.length > 0) {
            const e = entregasOrdenadas[0];
            let latSaida = parseFloat(e.LatitudeLocalSaida);
            let lngSaida = parseFloat(e.LongitudeLocalSaida);
            const paradas = entregasOrdenadas.map((ent, origIdx) => ({
                lat: parseFloat(ent.LatitudeEntrega),
                lng: parseFloat(ent.LongitudeEntrega),
                nf: ent.NrNotaFiscal || '',
                ped: ent.NumeroPedido || '',
                seqOrig: ent.SequenciaOriginal,
                entOrd: ent,
                origIdx,
            })).filter((c) => !isNaN(c.lat) && !isNaN(c.lng) && c.lat !== 0 && c.lng !== 0);
            if (isNaN(latSaida) || isNaN(lngSaida) || latSaida === 0 || lngSaida === 0) {
                if (paradas.length > 0) {
                    latSaida = paradas[0].lat;
                    lngSaida = paradas[0].lng;
                }
                else {
                    latSaida = -22.4145;
                    lngSaida = -47.5615;
                }
            }
            const latChegada = parseFloat(e.LatitudeLocalChegada) || latSaida;
            const lngChegada = parseFloat(e.LongitudeLocalChegada) || lngSaida;
            if (paradas.length > 0) {
                const origemFinal = { lat: latSaida, lng: lngSaida };
                const destinoFinal = { lat: latChegada, lng: lngChegada };
                // Helper Haversine com velocidade adaptativa (urbana 35 km/h vs rodoviária 65 km/h)
                const calcDist = (lat1, lon1, lat2, lon2) => {
                    const R = 6371;
                    const dLat = (lat2 - lat1) * Math.PI / 180;
                    const dLon = (lon2 - lon1) * Math.PI / 180;
                    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
                            Math.sin(dLon / 2) * Math.sin(dLon / 2);
                    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
                };
                const buildFallbackLeg = (p1, p2) => {
                    const distLinhaReta = calcDist(p1.lat, p1.lng, p2.lat, p2.lng);
                    if (distLinhaReta < 0.05) {
                        return { duration: { value: 0 }, distance: { value: 0 } };
                    }
                    const isRodoviario = distLinhaReta > 15;
                    const distKm = distLinhaReta * (isRodoviario ? 1.2 : 1.3);
                    const velKmH = isRodoviario ? 65 : 35;
                    const durationSec = Math.max(120, Math.round((distKm / velKmH) * 3600));
                    return {
                        duration: { value: durationSec },
                        distance: { value: Math.round(distKm * 1000) }
                    };
                };
                // Divide as paradas em blocos de até 23 waypoints intermediários para nunca estourar o limite de 25 do Google
                const CHUNK_SIZE = 23;
                const legs = [];
                let cursorOrigem = origemFinal;
                for (let start = 0; start < paradas.length; start += CHUNK_SIZE) {
                    const slice = paradas.slice(start, start + CHUNK_SIZE);
                    const isUltimoBloco = start + CHUNK_SIZE >= paradas.length;
                    const chunkDest = isUltimoBloco ? destinoFinal : slice[slice.length - 1];
                    const chunkWaypoints = isUltimoBloco ? slice : slice.slice(0, slice.length - 1);
                    let chunkLegs = [];
                    try {
                        const resGoogle = await (0, google_service_1.getDirectionsETA)(cursorOrigem, chunkDest, chunkWaypoints);
                        if (resGoogle && Array.isArray(resGoogle.legs) && resGoogle.legs.length === chunkWaypoints.length + 1) {
                            chunkLegs = resGoogle.legs;
                        }
                    }
                    catch (gErr) {
                        console.warn('[ETA Google] Bloco falhou, usando Haversine:', gErr.message);
                    }
                    if (chunkLegs.length === 0) {
                        const pts = [cursorOrigem, ...chunkWaypoints, chunkDest];
                        for (let k = 0; k < pts.length - 1; k++) {
                            chunkLegs.push(buildFallbackLeg(pts[k], pts[k + 1]));
                        }
                    }
                    legs.push(...chunkLegs);
                    cursorOrigem = slice[slice.length - 1];
                }
                if (legs && legs.length > 0) {
                    let dataBase = new Date();
                    if (e.DataLote) {
                        const dRaw = new Date(e.DataLote);
                        if (!isNaN(dRaw.getTime())) {
                            // Usa componentes UTC do campo DATE do SQL Server para não recuar 1 dia no fuso UTC-3
                            dataBase = new Date(dRaw.getUTCFullYear(), dRaw.getUTCMonth(), dRaw.getUTCDate(), 0, 0, 0, 0);
                        }
                    }
                    const horaInicioRaw = req.body.HoraSaida || e.HoraSaidaPrevista || '08:00';
                    if (horaInicioRaw) {
                        const [h, m] = horaInicioRaw.split(':');
                        if (h && m) {
                            dataBase.setHours(parseInt(h, 10), parseInt(m, 10), 0, 0);
                        }
                    }
                    const horaSaidaInicial = `${dataBase.getHours().toString().padStart(2, '0')}:${dataBase.getMinutes().toString().padStart(2, '0')}`;
                    // Buscar configuração de tempo
                    const configResult = await (0, database_1.executeQuery)(`
              SELECT l.TempoAtendimento, e.TempoAtendimentoPadrao 
              FROM startapp_magicroute..Lotes l
              INNER JOIN startapp_magicroute..Empresas e ON e.IDEmpresa = l.IDEmpresa
              WHERE l.IDEmpresa = ${Number(IDEmpresa)} AND l.IDLote = ${Number(IDLote)}
            `);
                    let tempoAtendimentoMinutos = 5;
                    if (configResult.length > 0) {
                        if (configResult[0].TempoAtendimento !== null) {
                            tempoAtendimentoMinutos = configResult[0].TempoAtendimento;
                        }
                        else if (configResult[0].TempoAtendimentoPadrao !== null) {
                            tempoAtendimentoMinutos = configResult[0].TempoAtendimentoPadrao;
                        }
                    }
                    const tempoAtendimentoSegundos = tempoAtendimentoMinutos * 60;
                    for (let i = 0; i < paradas.length; i++) {
                        if (legs[i]) {
                            const duracaoSegundos = legs[i].duration.value;
                            const distanciaMetros = legs[i].distance.value;
                            const distanciaKm = (distanciaMetros / 1000).toFixed(2);
                            // Soma a viagem (Date faz virada automática de dia em rotas rodoviárias longas!)
                            dataBase.setSeconds(dataBase.getSeconds() + duracaoSegundos);
                            // Aplicar tempo de espera de janelas de atendimento no ETA real
                            const entOrd = paradas[i].entOrd;
                            if (entOrd) {
                                const p1 = (0, routing_service_1.parseHoraRaw)(entOrd.HoraRecebimentoInicio1);
                                const pf1 = (0, routing_service_1.parseHoraRaw)(entOrd.HoraRecebimentoFim1);
                                const p2 = (0, routing_service_1.parseHoraRaw)(entOrd.HoraRecebimentoInicio2);
                                const pf2 = (0, routing_service_1.parseHoraRaw)(entOrd.HoraRecebimentoFim2);
                                const w1Def = p1 !== null && pf1 !== null;
                                const w2Def = p2 !== null && pf2 !== null;
                                if (w1Def || w2Def) {
                                    const curMinOfDay = dataBase.getHours() * 60 + dataBase.getMinutes();
                                    if (w1Def && w2Def) {
                                        const i1Min = p1.h * 60 + p1.m;
                                        const f1Min = pf1.h * 60 + pf1.m;
                                        const i2Min = p2.h * 60 + p2.m;
                                        if (curMinOfDay < i1Min) {
                                            dataBase.setHours(p1.h, p1.m, 0, 0);
                                        }
                                        else if (curMinOfDay > f1Min && curMinOfDay < i2Min) {
                                            dataBase.setHours(p2.h, p2.m, 0, 0);
                                        }
                                    }
                                    else if (w1Def) {
                                        const i1Min = p1.h * 60 + p1.m;
                                        if (curMinOfDay < i1Min) {
                                            dataBase.setHours(p1.h, p1.m, 0, 0);
                                        }
                                    }
                                    else if (w2Def) {
                                        const i2Min = p2.h * 60 + p2.m;
                                        if (curMinOfDay < i2Min) {
                                            dataBase.setHours(p2.h, p2.m, 0, 0);
                                        }
                                    }
                                }
                            }
                            const dataFormatada = `${dataBase.getFullYear()}-${(dataBase.getMonth() + 1).toString().padStart(2, '0')}-${dataBase.getDate().toString().padStart(2, '0')}`;
                            const horaFormatada = `${dataBase.getHours().toString().padStart(2, '0')}:${dataBase.getMinutes().toString().padStart(2, '0')}`;
                            const totalMin = Math.floor(duracaoSegundos / 60);
                            const tempoFormatado = totalMin >= 60 ? `${Math.floor(totalMin / 60)}h ${totalMin % 60}m` : `${totalMin} min`;
                            const curItem = paradas[i];
                            let whereMatch = `IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}`;
                            if (curItem.ped && curItem.seqOrig) {
                                whereMatch += ` AND NumeroPedido = '${(0, sql_service_1.sanitize)(curItem.ped)}' AND SequenciaOriginal = ${Number(curItem.seqOrig)}`;
                            }
                            else if (curItem.ped) {
                                whereMatch += ` AND NumeroPedido = '${(0, sql_service_1.sanitize)(curItem.ped)}'`;
                            }
                            else if (curItem.seqOrig) {
                                whereMatch += ` AND SequenciaOriginal = ${Number(curItem.seqOrig)}`;
                            }
                            else {
                                whereMatch += ` AND NrNotaFiscal = '${(0, sql_service_1.sanitize)(curItem.nf)}'`;
                            }
                            await (0, database_1.executeQuery)(`
                  UPDATE startapp_magicroute..LotesEntregas 
                  SET TempoPrevistoEntrega = '${tempoFormatado}', 
                      DistanciaPrevista = ${distanciaKm}, 
                      DataEntregaPrevista = '${dataFormatada}', 
                      HoraEntregaPrevista = '${horaFormatada}'
                  WHERE ${whereMatch}
                `);
                            // Soma o tempo de atendimento antes de ir pra próxima parada
                            dataBase.setSeconds(dataBase.getSeconds() + tempoAtendimentoSegundos);
                        }
                    }
                    // A última leg é o trecho da última entrega de volta para a base (depósito)
                    const legRetorno = legs[paradas.length];
                    if (legRetorno) {
                        dataBase.setSeconds(dataBase.getSeconds() + legRetorno.duration.value);
                    }
                    const horaRetornoFinal = `${dataBase.getHours().toString().padStart(2, '0')}:${dataBase.getMinutes().toString().padStart(2, '0')}`;
                    // Salvar Início e Fim no Lote
                    await (0, database_1.executeQuery)(`
              UPDATE startapp_magicroute..Lotes 
              SET HoraSaidaPrevista = '${horaSaidaInicial}', HoraRetornoPrevista = '${horaRetornoFinal}'
              WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
            `);
                }
            }
        }
    }
    catch (etaErr) {
        console.error('Erro ao calcular ETAs:', etaErr);
    }
    // Registrar Log de Roteirização/Reordenação
    try {
        const isOtimizacao = Number(OtimizarRota) !== 0;
        const acaoLog = isOtimizacao ? 'REORDENACAO_ROTA' : 'REORDENACAO_ROTA';
        const descLog = isOtimizacao
            ? `Otimizou inteligentemente a rota do Lote #${IDLote}.`
            : `Alterou manualmente a sequência de entregas do Lote #${IDLote}.`;
        await (0, logs_routes_1.registrarLogInterno)({
            idEmpresa: Number(IDEmpresa),
            idLote: Number(IDLote),
            usuario: req.body.UsuarioNome || 'Admin',
            tipoAcao: acaoLog,
            descricao: descLog
        });
    }
    catch (logErr) {
        console.error('Erro ao salvar log de roteirização:', logErr);
    }
    return res.json({ sucesso: true, mensagem: mensagemSucesso });
});
/**
 * POST /api/entregas/gravar-evento
 * Grava data/hora de evento (início/fim entrega)
 */
router.post('/gravar-evento', async (req, res) => {
    const { CodigoUsuario, CodigoMotorista, TipoEvento, Chave } = req.body;
    try {
        await (0, database_1.executeQuery)(`EXEC startapp_magicroute..GravaDataEvento '${(0, sql_service_1.sanitize)(CodigoUsuario || '')}', '${(0, sql_service_1.sanitize)(CodigoMotorista || '')}', '${(0, sql_service_1.sanitize)(TipoEvento || '')}', '${(0, sql_service_1.sanitize)(Chave || '')}'`);
        // Registrar log descritivo no banco de dados
        try {
            const cleanChave = (0, sql_service_1.sanitize)(Chave || '');
            const deliveryResult = await (0, database_1.executeQuery)(`
        SELECT IDEmpresa, IDLote, NumeroPedido, NrNotaFiscal, NomeCliente
        FROM startapp_magicroute..LotesEntregas
        WHERE CONCAT(IDEmpresa, IDLote, NumeroPedido) = '${cleanChave}'
           OR CONCAT(IDEmpresa, IDLote, NrNotaFiscal) = '${cleanChave}'
      `);
            if (deliveryResult.length > 0) {
                const del = deliveryResult[0];
                let desc = '';
                let acao = 'OUTRO';
                if (TipoEvento === 'InicioEntrega') {
                    desc = `Iniciou o deslocamento para a entrega do pedido ${del.NumeroPedido} (Cliente: ${del.NomeCliente}).`;
                    acao = 'INICIO_ENTREGA';
                }
                else if (TipoEvento === 'FimEntrega') {
                    desc = `Finalizou a entrega do pedido ${del.NumeroPedido} para o cliente ${del.NomeCliente}.`;
                    acao = 'ENTREGUE';
                }
                else if (TipoEvento === 'LimpaInicioFinalEntrega') {
                    desc = `Reabriu/Reiniciou a entrega do pedido ${del.NumeroPedido} (Cliente: ${del.NomeCliente}).`;
                    acao = 'ALTERACAO_ADM';
                }
                if (desc) {
                    let motoristaNome = `Motorista #${CodigoMotorista}`;
                    try {
                        const userResult = await (0, database_1.executeQuery)(`
              SELECT Nome FROM startapp_magicroute..Usuarios 
              WHERE Codigo = '${(0, sql_service_1.sanitize)(CodigoMotorista)}' AND IDEmpresa = ${Number(del.IDEmpresa)}
            `);
                        if (userResult.length > 0) {
                            motoristaNome = userResult[0].Nome;
                        }
                    }
                    catch (e) {
                        console.error('Erro ao buscar nome do motorista para log:', e);
                    }
                    await (0, logs_routes_1.registrarLogInterno)({
                        idEmpresa: Number(del.IDEmpresa),
                        idLote: Number(del.IDLote),
                        usuario: motoristaNome,
                        tipoAcao: acao,
                        descricao: desc
                    });
                }
            }
        }
        catch (logErr) {
            console.error('Erro ao gerar log automático em gravar-evento:', logErr);
        }
        res.json({ sucesso: true });
    }
    catch (err) {
        console.error('[ERRO SQL]', err.message);
        res.status(500).json({ sucesso: false, error: err.message });
    }
});
// ==========================================
// LOTES E ENTREGAS PENDENTES - App Rotas
// ==========================================
/**
 * GET /api/entregas/lotes
 * Busca lotes de entrega por data (App Rotas - banco dinâmico)
 */
router.get('/lotes', async (req, res) => {
    const bd = (0, sql_service_1.sanitize)(req.query.bd || '');
    if (!(0, sql_service_1.requireParam)(bd, 'bd', res))
        return;
    const codigoMotorista = (0, sql_service_1.sanitize)(req.query.CodigoMotorista || '');
    if (!(0, sql_service_1.requireParam)(codigoMotorista, 'CodigoMotorista', res))
        return;
    const dataEntrega = (0, sql_service_1.sanitize)(req.query.DataEntrega || '');
    if (!(0, sql_service_1.requireParam)(dataEntrega, 'DataEntrega', res))
        return;
    const query = `SELECT
    idlote,
    sai.Nome as NomeLocal,
    sai.horariosaida,
    vei.veiculo,
    vei.urlfoto,
    vei.placa,
    DataEntrega,
    COUNT(IDENTREGA) as QuantidadeEntregas,
    SUM(Peso) as Peso,
    (SELECT COUNT(IDENTREGA) FROM ${bd}..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Pendente' AND ent.codigomotorista = lote.codigomotorista) as Pendentes,
    (SELECT COUNT(IDENTREGA) FROM ${bd}..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Entregue' AND ent.codigomotorista = lote.codigomotorista) as Entregues,
    (SELECT COUNT(IDENTREGA) FROM ${bd}..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Não Entregue' AND ent.codigomotorista = lote.codigomotorista) as [Não Entregues]
    FROM ${bd}..entregas Lote
    LEFT JOIN ${bd}..LocalSaidas sai ON sai.idlocal = lote.idlocalsaida
    LEFT JOIN ${bd}..veiculos vei ON vei.codigoveiculo = lote.codigoveiculo
    WHERE codigomotorista = ${codigoMotorista}
      AND (SELECT COUNT(IDENTREGA) FROM ${bd}..Entregas ent WHERE ent.idlote = lote.idlote AND situacaoentrega = 'Pendente' AND ent.codigomotorista = lote.codigomotorista) > 0
      AND dataentrega = CAST('${dataEntrega}' AS DATE)
    GROUP BY idlote, codigomotorista, dataentrega, idlocalsaida, sai.nome, vei.veiculo, vei.urlfoto, vei.placa, sai.horariosaida`;
    await (0, sql_service_1.execAndRespond)(query, res);
});
/**
 * GET /api/entregas/pendentes
 * Busca entregas pendentes de um lote (App Rotas)
 */
router.get('/pendentes', async (req, res) => {
    const bd = (0, sql_service_1.sanitize)(req.query.bd || '');
    if (!(0, sql_service_1.requireParam)(bd, 'bd', res))
        return;
    const idLote = (0, sql_service_1.sanitize)(req.query.IdLote || '');
    if (!(0, sql_service_1.requireParam)(idLote, 'IdLote', res))
        return;
    const query = `SELECT * FROM ${bd}..Entregas
    WHERE IDLOTE = ${idLote} AND situacaoentrega = 'Pendente'
    ORDER BY sequenciaforcada, sequencia ASC`;
    await (0, sql_service_1.execAndRespond)(query, res);
});
/**
 * POST /api/entregas/importar-lote
 * Importa uma lista de entregas em lote para um IDLote
 */
router.post('/importar-lote', async (req, res) => {
    console.log('[importar-lote] body recebido:', req.body);
    const { IdEmpresa, IDLote, Entregas, UsuarioNome } = req.body;
    if (!IdEmpresa || !IDLote || !Array.isArray(Entregas) || Entregas.length === 0) {
        return res.status(400).json({ sucesso: false, erro: 'Parâmetros inválidos ou lista de entregas vazia.' });
    }
    try {
        const pool = await (0, database_1.getPool)();
        const transaction = pool.transaction();
        await transaction.begin();
        try {
            // 1. Obter maior sequencia original atual
            const seqResult = await transaction.request().query(`
        SELECT ISNULL(MAX(SequenciaOriginal), 0) AS MaxSeq 
        FROM startapp_magicroute..LotesEntregas 
        WHERE IDEmpresa = ${Number(IdEmpresa)} AND IDLote = ${Number(IDLote)}
      `);
            let seq = seqResult.recordset[0].MaxSeq || 0;
            const today = new Date();
            const dd = String(today.getDate()).padStart(2, '0');
            const mm = String(today.getMonth() + 1).padStart(2, '0');
            const yyyy = today.getFullYear();
            const hojeStr = `${dd}/${mm}/${yyyy}`;
            for (const entrega of Entregas) {
                seq++;
                const pedido = (0, sql_service_1.sanitize)(String(entrega.NumeroPedido || ''));
                const nota = (0, sql_service_1.sanitize)(String(entrega.NrNotaFiscal || ''));
                const cliente = (0, sql_service_1.sanitize)(String(entrega.NomeCliente || ''));
                const endereco = (0, sql_service_1.sanitize)(String(entrega.EnderecoEntrega || ''));
                const bairro = (0, sql_service_1.sanitize)(String(entrega.Bairro || ''));
                const cidade = (0, sql_service_1.sanitize)(String(entrega.Cidade || ''));
                const cep = (0, sql_service_1.sanitize)(String(entrega.CEP || ''));
                const uf = (0, sql_service_1.sanitize)(String(entrega.UFEntrega || 'SP'));
                const valor = Number(entrega.ValorRecebido || 0);
                const pagamento = (0, sql_service_1.sanitize)(String(entrega.TipoPagamento || 'A Faturar'));
                const obs = (0, sql_service_1.sanitize)(String(entrega.Observacoes || ''));
                let dataEntrega = (0, sql_service_1.sanitize)(String(entrega.DataEntrega || hojeStr));
                if (dataEntrega.includes('-')) {
                    const parts = dataEntrega.split('-');
                    dataEntrega = `${parts[2]}/${parts[1]}/${parts[0]}`;
                }
                const lat = entrega.LatitudeEntrega !== undefined && entrega.LatitudeEntrega !== '' ? `'${(0, sql_service_1.sanitize)(String(entrega.LatitudeEntrega))}'` : 'NULL';
                const lng = entrega.LongitudeEntrega !== undefined && entrega.LongitudeEntrega !== '' ? `'${(0, sql_service_1.sanitize)(String(entrega.LongitudeEntrega))}'` : 'NULL';
                const horaInicio1 = (0, sql_service_1.sanitize)(String(entrega.HoraRecebimentoInicio1 || ''));
                const horaFim1 = (0, sql_service_1.sanitize)(String(entrega.HoraRecebimentoFim1 || ''));
                const horaInicio2 = (0, sql_service_1.sanitize)(String(entrega.HoraRecebimentoInicio2 || ''));
                const horaFim2 = (0, sql_service_1.sanitize)(String(entrega.HoraRecebimentoFim2 || ''));
                // Validação extra no backend
                if (!pedido || !nota || !cliente) {
                    throw new Error(`Dados obrigatórios ausentes para o cliente ${cliente || '(Desconhecido)'}.`);
                }
                if (!endereco && (lat === 'NULL' || lng === 'NULL')) {
                    throw new Error(`Entrega do pedido ${pedido} deve possuir Endereço ou Latitude e Longitude.`);
                }
                const queryInsert = `
          INSERT INTO startapp_magicroute..LotesEntregas (
            IDEmpresa, IDLote, NumeroPedido, NrNotaFiscal, NomeCliente, EnderecoEntrega, 
            Bairro, Cidade, CEP, StatusEntrega, DataPedido, DataEntrega, 
            StatusRoteirizacao, SequenciaOriginal, SequenciaRoteirizada, DataCriacao, UFEntrega, Pais,
            ValorRecebido, TipoPagamento, Observacoes, DocumentoRecebedor, NomeRecebimento,
            UsuarioCriacao, LatitudeEntrega, LongitudeEntrega,
            HoraRecebimentoInicio1, HoraRecebimentoFim1, HoraRecebimentoInicio2, HoraRecebimentoFim2
          ) VALUES (
            ${Number(IdEmpresa)}, ${Number(IDLote)}, '${pedido}', '${nota}', '${cliente}', '${endereco}', 
            '${bairro}', '${cidade}', '${cep}', 'Pendente', '${hojeStr}', '${dataEntrega}', 
            'Pendente', ${seq}, ${seq}, '${hojeStr}', '${uf}', 'Brasil',
            ${valor}, '${pagamento}', '${obs}', '', '',
            1, ${lat}, ${lng},
            '${horaInicio1}', '${horaFim1}', '${horaInicio2}', '${horaFim2}'
          )
        `;
                await transaction.request().query(queryInsert);
            }
            await transaction.commit();
            // Gravar log da importação em lote
            try {
                await (0, logs_routes_1.registrarLogInterno)({
                    idEmpresa: Number(IdEmpresa),
                    idLote: Number(IDLote),
                    usuario: (0, sql_service_1.sanitize)(UsuarioNome || 'Admin'),
                    tipoAcao: 'ALTERACAO_ADM',
                    descricao: `Importou ${Entregas.length} entregas em lote a partir de planilha.`
                });
            }
            catch (logErr) {
                console.error('Erro ao salvar log de importação em lote:', logErr);
            }
            res.json({ sucesso: true, mensagem: `Importadas ${Entregas.length} entregas com sucesso.` });
        }
        catch (innerErr) {
            await transaction.rollback();
            throw innerErr;
        }
    }
    catch (err) {
        console.error('Erro ao importar entregas em lote:', err);
        res.status(500).json({ sucesso: false, erro: err.message });
    }
});
/**
 * Converte data flexível (DD/MM/YYYY, YYYY-MM-DD ou ISO) para { iso: 'YYYY-MM-DD', br: 'DD/MM/YYYY' }
 */
function normalizarDataFlexivel(raw) {
    const hoje = new Date();
    const fallbackIso = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    const fallbackBr = `${String(hoje.getDate()).padStart(2, '0')}/${String(hoje.getMonth() + 1).padStart(2, '0')}/${hoje.getFullYear()}`;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return { iso: fallbackIso, br: fallbackBr };
    }
    const str = String(raw).trim();
    // Formato DD/MM/YYYY
    const mBr = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (mBr) {
        const dd = mBr[1].padStart(2, '0');
        const mm = mBr[2].padStart(2, '0');
        const yyyy = mBr[3];
        return { iso: `${yyyy}-${mm}-${dd}`, br: `${dd}/${mm}/${yyyy}` };
    }
    // Formato YYYY-MM-DD
    const mIso = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (mIso) {
        const yyyy = mIso[1];
        const mm = mIso[2].padStart(2, '0');
        const dd = mIso[3].padStart(2, '0');
        return { iso: `${yyyy}-${mm}-${dd}`, br: `${dd}/${mm}/${yyyy}` };
    }
    // Serial numérico do Excel (dias desde 1899-12-30)
    const num = Number(str);
    if (!isNaN(num) && num > 25000 && num < 80000) {
        const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(num) * 86400000);
        const yyyy = dt.getUTCFullYear();
        const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(dt.getUTCDate()).padStart(2, '0');
        return { iso: `${yyyy}-${mm}-${dd}`, br: `${dd}/${mm}/${yyyy}` };
    }
    return { iso: fallbackIso, br: fallbackBr };
}
/**
 * POST /api/entregas/importar-rotas-excel
 * Cria ou atualiza uma ou mais rotas (Lotes + LotesEntregas) a partir de planilha Excel/CSV exportada do ERP.
 */
router.post('/importar-rotas-excel', async (req, res) => {
    const { IdEmpresa, UsuarioNome, CodigoUsuario, RemoverAusentes, Rotas } = req.body || {};
    const idEmp = Number(IdEmpresa);
    if (!idEmp || isNaN(idEmp) || !Array.isArray(Rotas) || Rotas.length === 0) {
        return res.status(400).json({
            sucesso: false,
            erro: 'Parâmetros inválidos: informe IdEmpresa e pelo menos uma rota com entregas.'
        });
    }
    const codUsu = Number(CodigoUsuario) || 1;
    const nomeUsu = String(UsuarioNome || 'Admin').slice(0, 50);
    const removerAusentes = Boolean(RemoverAusentes);
    try {
        const pool = await (0, database_1.getPool)();
        const transaction = pool.transaction();
        await transaction.begin();
        try {
            // Buscar local padrão ativo da empresa (fallback caso Excel não traga ou traga local inexistente)
            const locaisRes = await transaction.request()
                .input('idEmp', mssql_1.default.Int, idEmp)
                .query(`
          SELECT CodigoLocal
          FROM startapp_magicroute..Locais
          WHERE IDEmpresa = @idEmp AND ISNULL(Ativo, 1) = 1
          ORDER BY CodigoLocal ASC
        `);
            const locaisValidos = new Set(locaisRes.recordset.map((r) => Number(r.CodigoLocal)));
            const localPadraoEmpresa = locaisRes.recordset.length > 0 ? Number(locaisRes.recordset[0].CodigoLocal) : 1;
            const hojeFmt = normalizarDataFlexivel(null);
            const resumoRotas = [];
            let rotasCriadas = 0;
            let rotasAtualizadas = 0;
            for (const rota of Rotas) {
                const idLote = Number(rota.NumeroCarga || rota.IDLote);
                if (!idLote || isNaN(idLote)) {
                    throw new Error('Existe uma rota sem NumeroCarga (IDLote) numérico válido.');
                }
                const entregas = Array.isArray(rota.Entregas) ? rota.Entregas : [];
                if (entregas.length === 0) {
                    throw new Error(`Carga #${idLote} não possui nenhuma entrega na planilha.`);
                }
                const dataCargaFmt = normalizarDataFlexivel(rota.DataCarga || rota.DataLote);
                const descricaoCarga = String(rota.DescricaoCarga || rota.Observacoes || '').trim().slice(0, 255);
                const horaSaida = String(rota.HoraSaidaPrevista || '07:00').trim().slice(0, 10) || '07:00';
                const codMotorista = Number(rota.CodigoMotorista) || 0;
                const nomeMotorista = String(rota.NomeMotorista || '').trim().slice(0, 50);
                const codVeiculo = Number(rota.CodigoVeiculo) || 0;
                const nomeVeiculo = String(rota.NomeVeiculo || '').trim().slice(0, 50);
                const placaVeiculo = String(rota.PlacaVeiculo || '').trim().slice(0, 50);
                let codLocalSaida = Number(rota.CodigoLocalSaida) || localPadraoEmpresa;
                let codLocalChegada = Number(rota.CodigoLocalChegada) || codLocalSaida;
                if (locaisValidos.size > 0 && !locaisValidos.has(codLocalSaida)) {
                    codLocalSaida = localPadraoEmpresa;
                }
                if (locaisValidos.size > 0 && !locaisValidos.has(codLocalChegada)) {
                    codLocalChegada = codLocalSaida;
                }
                let motoristaCadastrado = false;
                let veiculoCadastrado = false;
                // Auto-cadastrar motorista se vier no Excel e ainda não existir na empresa
                if (codMotorista > 0 && nomeMotorista) {
                    const checkMot = await transaction.request()
                        .input('idEmp', mssql_1.default.Int, idEmp)
                        .input('codMot', mssql_1.default.Int, codMotorista)
                        .query(`
              SELECT TOP 1 Codigo FROM startapp_magicroute..Usuarios
              WHERE IDEmpresa = @idEmp AND Codigo = @codMot
            `);
                    if (checkMot.recordset.length === 0) {
                        await transaction.request()
                            .input('idEmp', mssql_1.default.Int, idEmp)
                            .input('codMot', mssql_1.default.Int, codMotorista)
                            .input('nome', mssql_1.default.VarChar(50), nomeMotorista)
                            .input('senha', mssql_1.default.VarChar(50), String(codMotorista))
                            .query(`
                INSERT INTO startapp_magicroute..Usuarios (IDEmpresa, TipoPessoa, Codigo, Nome, Situacao, Senha)
                VALUES (@idEmp, 'M', @codMot, @nome, 'Ativo', @senha)
              `);
                        motoristaCadastrado = true;
                    }
                }
                // Auto-cadastrar veículo se vier no Excel e ainda não existir na empresa
                if (codVeiculo > 0 && (nomeVeiculo || placaVeiculo)) {
                    const checkVei = await transaction.request()
                        .input('idEmp', mssql_1.default.Int, idEmp)
                        .input('codVei', mssql_1.default.Int, codVeiculo)
                        .query(`
              SELECT TOP 1 CodigoVeiculo FROM startapp_magicroute..Veiculos
              WHERE IdEmpresa = @idEmp AND CodigoVeiculo = @codVei
            `);
                    if (checkVei.recordset.length === 0) {
                        await transaction.request()
                            .input('idEmp', mssql_1.default.Int, idEmp)
                            .input('codVei', mssql_1.default.Int, codVeiculo)
                            .input('veiculo', mssql_1.default.NVarChar(50), nomeVeiculo || `Veículo #${codVeiculo}`)
                            .input('placa', mssql_1.default.NVarChar(50), placaVeiculo)
                            .query(`
                INSERT INTO startapp_magicroute..Veiculos (IdEmpresa, CodigoVeiculo, Veiculo, TipoCombustivel, UrlVeiculo, PlacaEntrega)
                VALUES (@idEmp, @codVei, @veiculo, 'Diesel', '', @placa)
              `);
                        veiculoCadastrado = true;
                    }
                }
                // Verificar se a carga (IDLote) já existe na empresa
                const checkLote = await transaction.request()
                    .input('idEmp', mssql_1.default.Int, idEmp)
                    .input('idLote', mssql_1.default.Int, idLote)
                    .query(`
            SELECT TOP 1 IDLote, Situacao
            FROM startapp_magicroute..Lotes
            WHERE IDEmpresa = @idEmp AND IDLote = @idLote
          `);
                const loteJaExiste = checkLote.recordset.length > 0;
                if (!loteJaExiste) {
                    await transaction.request()
                        .input('idEmp', mssql_1.default.Int, idEmp)
                        .input('idLote', mssql_1.default.Int, idLote)
                        .input('dataLote', mssql_1.default.VarChar(10), dataCargaFmt.iso)
                        .input('codMot', mssql_1.default.Int, codMotorista)
                        .input('locSaida', mssql_1.default.Int, codLocalSaida)
                        .input('locChegada', mssql_1.default.Int, codLocalChegada)
                        .input('obs', mssql_1.default.NVarChar(255), descricaoCarga)
                        .input('dataCriacao', mssql_1.default.VarChar(10), hojeFmt.iso)
                        .input('codUsu', mssql_1.default.Int, codUsu)
                        .input('codVei', mssql_1.default.Int, codVeiculo)
                        .input('horaSaida', mssql_1.default.NVarChar(10), horaSaida)
                        .query(`
              INSERT INTO startapp_magicroute..Lotes (
                IDEmpresa, IDLote, DataLote, CodigoMotorista, CodigoLocalSaida, CodigoLocalChegada,
                Observacoes, DataCriacao, CodigoUsuarioCriacao, Situacao, QuantidadeRoteirizacao,
                StatusRoteirizacao, CodigoVeiculo, HoraSaidaPrevista
              ) VALUES (
                @idEmp, @idLote, CAST(@dataLote AS DATE), @codMot, @locSaida, @locChegada,
                @obs, CAST(@dataCriacao AS DATE), @codUsu, 'Em Aberto', 0,
                'Pendente', @codVei, @horaSaida
              )
            `);
                    rotasCriadas++;
                }
                else {
                    await transaction.request()
                        .input('idEmp', mssql_1.default.Int, idEmp)
                        .input('idLote', mssql_1.default.Int, idLote)
                        .input('dataLote', mssql_1.default.VarChar(10), dataCargaFmt.iso)
                        .input('codMot', mssql_1.default.Int, codMotorista)
                        .input('locSaida', mssql_1.default.Int, codLocalSaida)
                        .input('locChegada', mssql_1.default.Int, codLocalChegada)
                        .input('obs', mssql_1.default.NVarChar(255), descricaoCarga)
                        .input('codVei', mssql_1.default.Int, codVeiculo)
                        .input('horaSaida', mssql_1.default.NVarChar(10), horaSaida)
                        .query(`
              UPDATE startapp_magicroute..Lotes
              SET DataLote = CAST(@dataLote AS DATE),
                  CodigoMotorista = CASE WHEN @codMot > 0 THEN @codMot ELSE CodigoMotorista END,
                  CodigoVeiculo = CASE WHEN @codVei > 0 THEN @codVei ELSE CodigoVeiculo END,
                  CodigoLocalSaida = @locSaida,
                  CodigoLocalChegada = @locChegada,
                  Observacoes = CASE WHEN LEN(@obs) > 0 THEN @obs ELSE Observacoes END,
                  HoraSaidaPrevista = CASE WHEN LEN(@horaSaida) > 0 THEN @horaSaida ELSE HoraSaidaPrevista END
              WHERE IDEmpresa = @idEmp AND IDLote = @idLote
            `);
                    rotasAtualizadas++;
                }
                // Buscar entregas já existentes neste lote (indexadas por NumeroPedido)
                const existEntRes = await transaction.request()
                    .input('idEmp', mssql_1.default.Int, idEmp)
                    .input('idLote', mssql_1.default.Int, idLote)
                    .query(`
            SELECT NumeroPedido, StatusEntrega, EnderecoEntrega, Bairro, Cidade, UFEntrega, LatitudeEntrega, LongitudeEntrega
            FROM startapp_magicroute..LotesEntregas
            WHERE IDEmpresa = @idEmp AND IDLote = @idLote
          `);
                const mapaExistentes = new Map();
                for (const row of existEntRes.recordset) {
                    mapaExistentes.set(String(row.NumeroPedido || '').trim(), row);
                }
                const pedidosPlanilha = new Set();
                let entregasInseridas = 0;
                let entregasAtualizadas = 0;
                let entregasPreservadas = 0;
                let entregasRemovidas = 0;
                for (let idx = 0; idx < entregas.length; idx++) {
                    const ent = entregas[idx];
                    const pedido = String(ent.NumeroPedido || '').trim().slice(0, 50);
                    if (!pedido) {
                        throw new Error(`Carga #${idLote}: linha ${idx + 1} sem NumeroPedido.`);
                    }
                    // Evita duplicação caso o mesmo pedido apareça 2x na mesma planilha
                    if (pedidosPlanilha.has(pedido))
                        continue;
                    pedidosPlanilha.add(pedido);
                    const rawNota = String(ent.NrNotaFiscal || '').trim();
                    const nota = (!rawNota || rawNota === '0' || rawNota === '999999' ? pedido : rawNota).slice(0, 50);
                    const cliente = String(ent.NomeCliente || '').trim().slice(0, 50);
                    if (!cliente) {
                        throw new Error(`Carga #${idLote}, Pedido ${pedido}: NomeCliente está vazio.`);
                    }
                    const nomeRecebimento = String(ent.NomeRecebimento || '').trim().slice(0, 50);
                    const endereco = String(ent.EnderecoEntrega || '').trim().slice(0, 255);
                    const bairro = String(ent.Bairro || '').trim().slice(0, 50);
                    const cidade = String(ent.Cidade || '').trim().slice(0, 50);
                    const uf = String(ent.UFEntrega || '').trim().slice(0, 10);
                    const cep = String(ent.CEP || '').replace(/\D/g, '').slice(0, 10);
                    const tipoPagamento = (String(ent.TipoPagamento || 'A Faturar').trim() || 'A Faturar').slice(0, 50);
                    const valor = Number(String(ent.ValorRecebido ?? '0').replace(',', '.')) || 0;
                    let obs = String(ent.Observacoes || '').trim();
                    const tel = String(ent.TelefoneContato || '').trim();
                    if (tel && !obs.includes(tel)) {
                        obs = obs ? `${obs} | Tel: ${tel}` : `Tel: ${tel}`;
                    }
                    obs = obs.slice(0, 255);
                    const dataPedFmt = normalizarDataFlexivel(ent.DataPedido || dataCargaFmt.br);
                    const dataEntFmt = normalizarDataFlexivel(ent.DataEntrega || dataCargaFmt.br);
                    const seqOrig = Number(ent.SequenciaOriginal) > 0 ? Number(ent.SequenciaOriginal) : idx + 1;
                    const latRaw = ent.LatitudeEntrega !== undefined && ent.LatitudeEntrega !== null ? String(ent.LatitudeEntrega).trim().replace(',', '.') : '';
                    const lngRaw = ent.LongitudeEntrega !== undefined && ent.LongitudeEntrega !== null ? String(ent.LongitudeEntrega).trim().replace(',', '.') : '';
                    const hasLatLng = latRaw !== '' && lngRaw !== '' && !isNaN(Number(latRaw)) && !isNaN(Number(lngRaw)) && Number(latRaw) !== 0 && Number(lngRaw) !== 0;
                    if (!endereco && !hasLatLng) {
                        throw new Error(`Carga #${idLote}, Pedido ${pedido}: informe EnderecoEntrega ou Latitude/Longitude.`);
                    }
                    const hIni1 = String(ent.HoraRecebimentoInicio1 || '').trim().slice(0, 50);
                    const hFim1 = String(ent.HoraRecebimentoFim1 || '').trim().slice(0, 50);
                    const hIni2 = String(ent.HoraRecebimentoInicio2 || '').trim().slice(0, 50);
                    const hFim2 = String(ent.HoraRecebimentoFim2 || '').trim().slice(0, 50);
                    const existente = mapaExistentes.get(pedido);
                    if (!existente) {
                        await transaction.request()
                            .input('idEmp', mssql_1.default.Int, idEmp)
                            .input('idLote', mssql_1.default.Int, idLote)
                            .input('pedido', mssql_1.default.NVarChar(50), pedido)
                            .input('nota', mssql_1.default.VarChar(50), nota)
                            .input('dataPed', mssql_1.default.VarChar(50), dataPedFmt.br)
                            .input('dataEnt', mssql_1.default.VarChar(50), dataEntFmt.br)
                            .input('cliente', mssql_1.default.VarChar(50), cliente)
                            .input('receb', mssql_1.default.VarChar(50), nomeRecebimento)
                            .input('end', mssql_1.default.NVarChar(255), endereco)
                            .input('bairro', mssql_1.default.NVarChar(50), bairro)
                            .input('cidade', mssql_1.default.NVarChar(50), cidade)
                            .input('cep', mssql_1.default.NVarChar(10), cep)
                            .input('uf', mssql_1.default.NVarChar(10), uf)
                            .input('obs', mssql_1.default.NVarChar(255), obs)
                            .input('dataCriacao', mssql_1.default.NVarChar(50), hojeFmt.br)
                            .input('usuCriacao', mssql_1.default.NVarChar(50), String(codUsu))
                            .input('seq', mssql_1.default.Int, seqOrig)
                            .input('pagto', mssql_1.default.NVarChar(50), tipoPagamento)
                            .input('valor', mssql_1.default.Decimal(18, 2), valor)
                            .input('lat', mssql_1.default.VarChar(100), hasLatLng ? latRaw : null)
                            .input('lng', mssql_1.default.VarChar(100), hasLatLng ? lngRaw : null)
                            .input('hIni1', mssql_1.default.NVarChar(50), hIni1)
                            .input('hFim1', mssql_1.default.NVarChar(50), hFim1)
                            .input('hIni2', mssql_1.default.NVarChar(50), hIni2)
                            .input('hFim2', mssql_1.default.NVarChar(50), hFim2)
                            .query(`
                INSERT INTO startapp_magicroute..LotesEntregas (
                  IDEmpresa, IDLote, NumeroPedido, NrNotaFiscal, DataPedido, DataEntrega,
                  NomeCliente, NomeRecebimento, EnderecoEntrega, Bairro, Cidade, CEP, UFEntrega, Pais,
                  StatusEntrega, Observacoes, DataCriacao, UsuarioCriacao, StatusRoteirizacao,
                  SequenciaOriginal, SequenciaRoteirizada, TipoPagamento, ValorRecebido, DocumentoRecebedor,
                  LatitudeEntrega, LongitudeEntrega,
                  HoraRecebimentoInicio1, HoraRecebimentoFim1, HoraRecebimentoInicio2, HoraRecebimentoFim2
                ) VALUES (
                  @idEmp, @idLote, @pedido, @nota, @dataPed, @dataEnt,
                  @cliente, @receb, @end, @bairro, @cidade, @cep, @uf, 'Brasil',
                  'Pendente', @obs, @dataCriacao, @usuCriacao, 'Pendente',
                  @seq, @seq, @pagto, @valor, '',
                  @lat, @lng,
                  @hIni1, @hFim1, @hIni2, @hFim2
                )
              `);
                        entregasInseridas++;
                    }
                    else {
                        const statusAtual = String(existente.StatusEntrega || '').trim().toLowerCase();
                        if (statusAtual !== 'pendente' && statusAtual !== '') {
                            // Nunca sobrescreve entregas já em transporte ou entregues
                            entregasPreservadas++;
                            continue;
                        }
                        // Preserva lat/lng já existente se o endereço não mudou e a planilha não trouxe lat/lng
                        const enderecoMudou = String(existente.EnderecoEntrega || '').trim().toUpperCase() !== endereco.toUpperCase() ||
                            String(existente.Bairro || '').trim().toUpperCase() !== bairro.toUpperCase() ||
                            String(existente.Cidade || '').trim().toUpperCase() !== cidade.toUpperCase() ||
                            String(existente.UFEntrega || '').trim().toUpperCase() !== uf.toUpperCase();
                        const latFinal = hasLatLng
                            ? latRaw
                            : enderecoMudou
                                ? null
                                : (existente.LatitudeEntrega || null);
                        const lngFinal = hasLatLng
                            ? lngRaw
                            : enderecoMudou
                                ? null
                                : (existente.LongitudeEntrega || null);
                        await transaction.request()
                            .input('idEmp', mssql_1.default.Int, idEmp)
                            .input('idLote', mssql_1.default.Int, idLote)
                            .input('pedido', mssql_1.default.NVarChar(50), pedido)
                            .input('nota', mssql_1.default.VarChar(50), nota)
                            .input('dataPed', mssql_1.default.VarChar(50), dataPedFmt.br)
                            .input('dataEnt', mssql_1.default.VarChar(50), dataEntFmt.br)
                            .input('cliente', mssql_1.default.VarChar(50), cliente)
                            .input('receb', mssql_1.default.VarChar(50), nomeRecebimento)
                            .input('end', mssql_1.default.NVarChar(255), endereco)
                            .input('bairro', mssql_1.default.NVarChar(50), bairro)
                            .input('cidade', mssql_1.default.NVarChar(50), cidade)
                            .input('cep', mssql_1.default.NVarChar(10), cep)
                            .input('uf', mssql_1.default.NVarChar(10), uf)
                            .input('obs', mssql_1.default.NVarChar(255), obs)
                            .input('seq', mssql_1.default.Int, seqOrig)
                            .input('pagto', mssql_1.default.NVarChar(50), tipoPagamento)
                            .input('valor', mssql_1.default.Decimal(18, 2), valor)
                            .input('lat', mssql_1.default.VarChar(100), latFinal)
                            .input('lng', mssql_1.default.VarChar(100), lngFinal)
                            .input('hIni1', mssql_1.default.NVarChar(50), hIni1)
                            .input('hFim1', mssql_1.default.NVarChar(50), hFim1)
                            .input('hIni2', mssql_1.default.NVarChar(50), hIni2)
                            .input('hFim2', mssql_1.default.NVarChar(50), hFim2)
                            .query(`
                UPDATE startapp_magicroute..LotesEntregas
                SET NrNotaFiscal = @nota,
                    DataPedido = @dataPed,
                    DataEntrega = @dataEnt,
                    NomeCliente = @cliente,
                    NomeRecebimento = @receb,
                    EnderecoEntrega = @end,
                    Bairro = @bairro,
                    Cidade = @cidade,
                    CEP = @cep,
                    UFEntrega = @uf,
                    Observacoes = @obs,
                    SequenciaOriginal = @seq,
                    TipoPagamento = @pagto,
                    ValorRecebido = @valor,
                    LatitudeEntrega = @lat,
                    LongitudeEntrega = @lng,
                    HoraRecebimentoInicio1 = CASE WHEN LEN(@hIni1) > 0 THEN @hIni1 ELSE HoraRecebimentoInicio1 END,
                    HoraRecebimentoFim1 = CASE WHEN LEN(@hFim1) > 0 THEN @hFim1 ELSE HoraRecebimentoFim1 END,
                    HoraRecebimentoInicio2 = CASE WHEN LEN(@hIni2) > 0 THEN @hIni2 ELSE HoraRecebimentoInicio2 END,
                    HoraRecebimentoFim2 = CASE WHEN LEN(@hFim2) > 0 THEN @hFim2 ELSE HoraRecebimentoFim2 END
                WHERE IDEmpresa = @idEmp AND IDLote = @idLote AND NumeroPedido = @pedido
              `);
                        entregasAtualizadas++;
                    }
                }
                // Opcional: remover pedidos pendentes que não vieram na nova planilha
                if (loteJaExiste && removerAusentes) {
                    for (const [pedExist, rowExist] of mapaExistentes.entries()) {
                        const st = String(rowExist.StatusEntrega || '').trim().toLowerCase();
                        if (!pedidosPlanilha.has(pedExist) && (st === 'pendente' || st === '')) {
                            await transaction.request()
                                .input('idEmp', mssql_1.default.Int, idEmp)
                                .input('idLote', mssql_1.default.Int, idLote)
                                .input('pedido', mssql_1.default.NVarChar(50), pedExist)
                                .query(`
                  DELETE FROM startapp_magicroute..LotesEntregas
                  WHERE IDEmpresa = @idEmp AND IDLote = @idLote AND NumeroPedido = @pedido AND ISNULL(StatusEntrega, 'Pendente') = 'Pendente'
                `);
                            entregasRemovidas++;
                        }
                    }
                }
                resumoRotas.push({
                    idLote,
                    dataLote: dataCargaFmt.iso,
                    acao: loteJaExiste ? 'atualizada' : 'criada',
                    entregasInseridas,
                    entregasAtualizadas,
                    entregasPreservadas,
                    entregasRemovidas,
                    motoristaCadastrado,
                    veiculoCadastrado,
                });
            }
            await transaction.commit();
            // Registrar log de auditoria por carga
            for (const item of resumoRotas) {
                try {
                    const acaoTxt = item.acao === 'criada' ? 'Criou' : 'Atualizou';
                    await (0, logs_routes_1.registrarLogInterno)({
                        idEmpresa: idEmp,
                        idLote: item.idLote,
                        usuario: (0, sql_service_1.sanitize)(nomeUsu),
                        tipoAcao: 'ALTERACAO_ADM',
                        descricao: `${acaoTxt} a Rota #${item.idLote} via Excel (${item.entregasInseridas} inseridas, ${item.entregasAtualizadas} atualizadas, ${item.entregasPreservadas} preservadas${item.entregasRemovidas ? `, ${item.entregasRemovidas} removidas` : ''}).`
                    });
                }
                catch (logErr) {
                    console.error('Erro ao salvar log de importação de rota via Excel:', logErr);
                }
            }
            res.json({
                sucesso: true,
                rotasCriadas,
                rotasAtualizadas,
                resumo: resumoRotas,
                mensagem: `Importação concluída: ${rotasCriadas} rota(s) criada(s) e ${rotasAtualizadas} atualizada(s).`
            });
        }
        catch (innerErr) {
            await transaction.rollback();
            throw innerErr;
        }
    }
    catch (err) {
        console.error('Erro ao importar rotas via Excel:', err);
        res.status(500).json({ sucesso: false, erro: err.message });
    }
});
/**
 * PATCH /api/entregas/finalizar-lote
 * Dar baixa / finalizar um lote de entrega
 */
router.patch('/finalizar-lote', async (req, res) => {
    const { IDEmpresa, IDLote, UsuarioNome } = req.body;
    if (!IDEmpresa || !IDLote)
        return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros obrigatórios.' });
    try {
        await (0, database_1.executeQuery)(`
      UPDATE startapp_magicroute..Lotes 
      SET Situacao = 'Concluido'
      WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
    `);
        try {
            await (0, logs_routes_1.registrarLogInterno)({
                idEmpresa: Number(IDEmpresa),
                idLote: Number(IDLote),
                usuario: (0, sql_service_1.sanitize)(UsuarioNome || 'Admin'),
                tipoAcao: 'ALTERACAO_ADM',
                descricao: `Deu baixa / finalizou o Lote #${IDLote}.`
            });
        }
        catch (logErr) {
            console.error('Erro ao registrar log:', logErr);
        }
        res.json({ sucesso: true, mensagem: 'Lote finalizado com sucesso.' });
    }
    catch (err) {
        res.status(500).json({ sucesso: false, mensagem: err.message });
    }
});
/**
 * PATCH /api/entregas/reabrir-lote
 * Reabre um lote finalizado
 */
router.patch('/reabrir-lote', async (req, res) => {
    const { IDEmpresa, IDLote, UsuarioNome } = req.body;
    if (!IDEmpresa || !IDLote)
        return res.status(400).json({ sucesso: false, mensagem: 'Faltam parâmetros obrigatórios.' });
    try {
        await (0, database_1.executeQuery)(`
      UPDATE startapp_magicroute..Lotes 
      SET Situacao = 'Em Aberto'
      WHERE IDEmpresa = ${Number(IDEmpresa)} AND IDLote = ${Number(IDLote)}
    `);
        try {
            await (0, logs_routes_1.registrarLogInterno)({
                idEmpresa: Number(IDEmpresa),
                idLote: Number(IDLote),
                usuario: (0, sql_service_1.sanitize)(UsuarioNome || 'Admin'),
                tipoAcao: 'ALTERACAO_ADM',
                descricao: `Reabriu o Lote #${IDLote}.`
            });
        }
        catch (logErr) {
            console.error('Erro ao registrar log:', logErr);
        }
        res.json({ sucesso: true, mensagem: 'Lote reaberto com sucesso.' });
    }
    catch (err) {
        res.status(500).json({ sucesso: false, mensagem: err.message });
    }
});
exports.default = router;
//# sourceMappingURL=entregas.routes.js.map