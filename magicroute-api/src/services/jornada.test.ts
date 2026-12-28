import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_FUSO_HORARIO,
  DESLOCAMENTO_PROXIMO_DIA_MIN,
  FOLGA_INICIO_EXPEDIENTE_MIN,
  DiaSemanaKey,
  EntregaEntradaCronograma,
  GradeJornadaSemanal,
  calcularCronogramaComJornada,
  calcularDuracaoAlmocoMin,
  encontrarProximoDiaTrabalhado,
  formatHHMM,
  getDefaultGradeJornada,
  normalizarDataISOSegura,
  obterAgoraServidor,
  parseAlmocoOverrides,
  parseHHMM,
  sanitizarFusoHorario,
  sanitizarGradeJornada,
  validarFinalizarPausa,
  validarInicioEntrega,
} from './jornada.service';

// =========================================================================
// 1. Grade padrão e sanitização
// =========================================================================

test('getDefaultGradeJornada: seg-sex ativo (08-18, almoco 12-13), sab/dom inativo', () => {
  const grade = getDefaultGradeJornada();
  assert.equal(grade['0'].ativo, false);
  assert.equal(grade['6'].ativo, false);
  for (const k of ['1', '2', '3', '4', '5'] as DiaSemanaKey[]) {
    assert.equal(grade[k].ativo, true);
    assert.equal(grade[k].inicio, '08:00');
    assert.equal(grade[k].almocoInicio, '12:00');
    assert.equal(grade[k].almocoFim, '13:00');
    assert.equal(grade[k].fim, '18:00');
  }
});

test('sanitizarGradeJornada: entradas malformadas, JSON inválido, dias faltando, inicio >= fim, almocoInicio >= almocoFim', () => {
  // JSON corrompido -> fallback padrão
  const gCorrompida = sanitizarGradeJornada('{invalid json');
  assert.deepEqual(gCorrompida, getDefaultGradeJornada());

  // null / undefined / string vazia
  assert.deepEqual(sanitizarGradeJornada(null), getDefaultGradeJornada());
  assert.deepEqual(sanitizarGradeJornada(''), getDefaultGradeJornada());

  // Entrada parcial com valores inválidos
  const gParcial = sanitizarGradeJornada({
    '1': { ativo: true, inicio: '18:00', fim: '08:00', almocoInicio: '14:00', almocoFim: '13:00' }, // inicio >= fim e almocoInicio >= almocoFim
    '2': { ativo: true, inicio: '23:59', fim: '23:00', almocoInicio: '', almocoFim: '' }, // limite 23:59
    '3': { ativo: true, inicio: '99:99', fim: 'xx:yy', almocoInicio: '12:00', almocoFim: '12:00' }, // horários inválidos e almoco igual
    // dias 0, 4, 5, 6 faltando
  });

  // Dia 1: fim > inicio garantido e almoço inválido zerado
  assert.ok(parseHHMM(gParcial['1'].fim)! > parseHHMM(gParcial['1'].inicio)!);
  assert.equal(gParcial['1'].almocoInicio, '');
  assert.equal(gParcial['1'].almocoFim, '');

  // Dia 2: inicio 23:59 + 60 saturaria em 23:59 -> fallback 08:00..18:00
  assert.equal(gParcial['2'].inicio, '08:00');
  assert.equal(gParcial['2'].fim, '18:00');
  assert.equal(gParcial['2'].almocoInicio, '');
  assert.equal(gParcial['2'].almocoFim, '');

  // Dia 3: horários inválidos -> fallback padrão 08:00..18:00, almoço igual -> vazio
  assert.equal(gParcial['3'].inicio, '08:00');
  assert.equal(gParcial['3'].fim, '18:00');
  assert.equal(gParcial['3'].almocoInicio, '');
  assert.equal(gParcial['3'].almocoFim, '');

  // Dias faltando preenchidos pelo default
  assert.equal(gParcial['0'].ativo, false);
  assert.equal(gParcial['4'].ativo, true);
  assert.equal(gParcial['5'].ativo, true);
  assert.equal(gParcial['6'].ativo, false);
});

test('sanitizarGradeJornada: almoco fora do expediente (ex.: sabado 08:00-12:00 com almoco 12:00-13:00) [EDGE CASE]', () => {
  const g = sanitizarGradeJornada({
    '6': { ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '12:00' },
  });
  // Se almoço começa >= fim do expediente ou termina > fim, não faz sentido almoço fora do expediente!
  const fimMin = parseHHMM(g['6'].fim)!;
  const almFimMin = parseHHMM(g['6'].almocoFim);
  assert.ok(
    almFimMin === null || almFimMin <= fimMin,
    `Esperado almoço dentro do expediente (<= ${g['6'].fim}), recebido ${g['6'].almocoInicio}-${g['6'].almocoFim}`
  );
});

// =========================================================================
// 2. Relógio do Servidor e Fusos Horários
// =========================================================================

test('obterAgoraServidor: virada de meia-noite UTC (01:30Z -> dia anterior 22:30 em America/Sao_Paulo e 21:30 em Manaus)', () => {
  // 2026-04-21T01:30:45Z (Terça UTC) -> 2026-04-20 22:30:45 (Segunda BRT, diaSemana=1)
  const ref = new Date('2026-04-21T01:30:45.000Z');

  const sp = obterAgoraServidor('America/Sao_Paulo', ref);
  assert.equal(sp.dataISO, '2026-04-20');
  assert.equal(sp.dataBR, '20/04/2026');
  assert.equal(sp.diaSemana, 1); // Segunda-feira
  assert.equal(sp.horaFormatada, '22:30');
  assert.equal(sp.horaMinutos, 22 * 60 + 30);
  assert.equal(sp.segundosNoDia, (22 * 60 + 30) * 60 + 45);

  const manaus = obterAgoraServidor('America/Manaus', ref);
  assert.equal(manaus.dataISO, '2026-04-20');
  assert.equal(manaus.horaFormatada, '21:30');
  assert.equal(manaus.diaSemana, 1);

  const acre = obterAgoraServidor('America/Rio_Branco', ref);
  assert.equal(acre.dataISO, '2026-04-20');
  assert.equal(acre.horaFormatada, '20:30');
  assert.equal(acre.diaSemana, 1);

  const utc = obterAgoraServidor('UTC', ref);
  assert.equal(utc.dataISO, '2026-04-21');
  assert.equal(utc.horaFormatada, '01:30');
  assert.equal(utc.diaSemana, 2); // Terça-feira

  // Meia-noite exata em SP: 2026-04-21T03:00:00Z -> 2026-04-21 00:00 (não 24:00!)
  const meiaNoiteSP = obterAgoraServidor('America/Sao_Paulo', new Date('2026-04-21T03:00:00.000Z'));
  assert.equal(meiaNoiteSP.dataISO, '2026-04-21');
  assert.equal(meiaNoiteSP.horaFormatada, '00:00');
  assert.equal(meiaNoiteSP.horaMinutos, 0);

  // Fuso inválido -> fallback America/Sao_Paulo
  assert.equal(sanitizarFusoHorario('Mars/Olympus'), DEFAULT_FUSO_HORARIO);
});

// =========================================================================
// 3. Próximo Dia Trabalhado
// =========================================================================

test('encontrarProximoDiaTrabalhado: sexta pula sab/dom -> segunda; todos inativos -> fallback seguro sem loop', () => {
  const grade = getDefaultGradeJornada();

  // 2026-04-24 é Sexta-feira (dia 5)
  const proxDeSexta = encontrarProximoDiaTrabalhado(grade, '2026-04-24', false);
  assert.equal(proxDeSexta.dataISO, '2026-04-27'); // Segunda-feira
  assert.equal(proxDeSexta.dataBR, '27/04/2026');
  assert.equal(proxDeSexta.diaSemana, 1);
  assert.equal(proxDeSexta.diasAvancados, 3);

  // incluirAtual = true em dia ativo -> retorna próprio dia
  const mesmoDia = encontrarProximoDiaTrabalhado(grade, '2026-04-24', true);
  assert.equal(mesmoDia.dataISO, '2026-04-24');
  assert.equal(mesmoDia.diasAvancados, 0);

  // incluirAtual = true em domingo -> retorna segunda
  const deDom = encontrarProximoDiaTrabalhado(grade, '2026-04-26', true);
  assert.equal(deDom.dataISO, '2026-04-27');
  assert.equal(deDom.diasAvancados, 1);

  // Todos inativos -> não entra em loop infinito, retorna dia seguinte seguro
  const todosInativos = getDefaultGradeJornada();
  for (const k of ['0', '1', '2', '3', '4', '5', '6'] as DiaSemanaKey[]) {
    todosInativos[k].ativo = false;
  }
  const fallback = encontrarProximoDiaTrabalhado(todosInativos, '2026-04-24', false);
  assert.equal(fallback.dataISO, '2026-04-25');
  assert.equal(fallback.diasAvancados, 1);
});

// =========================================================================
// 4. Simulador de Cronograma com Jornada
// =========================================================================

function makeEntregasFixas(specs: Array<{ ped: string; distKm: number; viagemMin: number; atendMin?: number; w1?: [string, string]; w2?: [string, string] }>): EntregaEntradaCronograma[] {
  return specs.map((s, idx) => ({
    numeroPedido: s.ped,
    nrNotaFiscal: `NF${idx + 1}`,
    sequenciaOriginal: idx + 1,
    nomeCliente: `Cliente ${s.ped}`,
    lat: -22.73 - idx * 0.01,
    lng: -47.33 - idx * 0.01,
    distanciaKm: s.distKm,
    tempoViagemMin: s.viagemMin,
    tempoAtendimentoMin: s.atendMin ?? 15,
    horaRecebimentoInicio1: s.w1?.[0] ?? null,
    horaRecebimentoFim1: s.w1?.[1] ?? null,
    horaRecebimentoInicio2: s.w2?.[0] ?? null,
    horaRecebimentoFim2: s.w2?.[1] ?? null,
  }));
}

test('calcularCronogramaComJornada: saída assume horário de início da jornada do motorista', () => {
  const grade = getDefaultGradeJornada();
  grade['1'].inicio = '07:30';
  const entregas = makeEntregasFixas([{ ped: 'P1', distKm: 10, viagemMin: 30, atendMin: 10 }]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20', // Segunda
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.equal(res.horaSaidaInicial, '07:30');
  assert.equal(res.itens[0].horaSaidaTrecho, '07:30');
  assert.equal(res.itens[0].horaChegada, '08:00');
  assert.equal(res.itens[0].horaFim, '08:10');
});

test('calcularCronogramaComJornada: almoço no MEIO do deslocamento até entrega N -> gera N.1 Pausa Almoço + continuação', () => {
  const grade = getDefaultGradeJornada(); // 08:00-18:00, almoço 12:00-13:00 (60 min)
  // P1: 08:00 -> viagem 180m (11:00) -> atend 30m (11:30)
  // P2: sai 11:30 -> viagem 50m (chegaria 12:20 -> cruza 12:00 no meio do deslocamento!) -> atend 20m
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 40, viagemMin: 180, atendMin: 30 },
    { ped: 'P2', distKm: 25, viagemMin: 50, atendMin: 20 },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.equal(res.itens[0].pausaAlmocoEmbutida, null);
  assert.ok(res.itens[1].pausaAlmocoEmbutida, 'Entrega 2 deve ter pausa de almoço embutida');
  assert.equal(res.itens[1].pausaAlmocoEmbutida!.subNumero, '2.1');
  assert.equal(res.itens[1].pausaAlmocoEmbutida!.inicio, '12:00');
  assert.equal(res.itens[1].pausaAlmocoEmbutida!.fim, '13:00');
  assert.equal(res.itens[1].pausaAlmocoEmbutida!.duracaoMin, 60);
  // Continuação: chegada adiada em 60 min (12:20 -> 13:20) e fim (12:40 -> 13:40)
  assert.equal(res.itens[1].horaSaidaTrecho, '11:30');
  assert.equal(res.itens[1].horaChegada, '13:20');
  assert.equal(res.itens[1].horaFim, '13:40');
});

test('calcularCronogramaComJornada: almoço no MEIO do atendimento da entrega N -> gera N.1 Pausa Almoço + continuação', () => {
  const grade = getDefaultGradeJornada();
  // P1: 08:00 -> viagem 180m (11:00) -> atend 30m (11:30)
  // P2: sai 11:30 -> viagem 20m (chega 11:50) -> atend 30m (terminaria 12:20 -> cruza 12:00 durante atendimento!)
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 40, viagemMin: 180, atendMin: 30 },
    { ped: 'P2', distKm: 10, viagemMin: 20, atendMin: 30 },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.ok(res.itens[1].pausaAlmocoEmbutida);
  assert.equal(res.itens[1].pausaAlmocoEmbutida!.subNumero, '2.1');
  assert.equal(res.itens[1].pausaAlmocoEmbutida!.inicio, '12:00');
  assert.equal(res.itens[1].pausaAlmocoEmbutida!.fim, '13:00');
  // Chegou às 11:50 (antes do almoço 12:00) -> chegada permanece 11:50, fim adiado +60m para 13:20!
  assert.equal(res.itens[1].horaChegada, '11:50');
  assert.equal(res.itens[1].horaFim, '13:20');
});

test('calcularCronogramaComJornada: mover bloco de almoço (antes, depois, meio, antes da 1ª, depois da última) NUNCA altera km e mantém duração fixa', () => {
  const grade = getDefaultGradeJornada(); // almoço 12:00-13:00 = 60 min
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 12.5, viagemMin: 90, atendMin: 20 },  // 08:00 -> 09:50
    { ped: 'P2', distKm: 18.3, viagemMin: 120, atendMin: 30 }, // 09:50 -> 12:20 (cruza almoço)
    { ped: 'P3', distKm: 9.2, viagemMin: 40, atendMin: 20 },   // depois
  ]);

  const base = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  // Override: depois de P2 (adiar almoço -> inicia 12:20, termina 13:20 -> 60 min fixos!)
  const depoisP2 = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: { '0': { modo: 'depois', numeroPedido: 'P2', sequencia: 2 } },
  });

  assert.equal(depoisP2.distanciaTotalKm, base.distanciaTotalKm);
  assert.equal(depoisP2.distanciaEntregasKm, base.distanciaEntregasKm);
  assert.deepEqual(
    depoisP2.itens.map((x) => x.distanciaKm),
    base.itens.map((x) => x.distanciaKm)
  );
  const almDepoisP2 = depoisP2.eventosLinhaDoTempo.find((e) => e.tipo === 'ALMOCO');
  assert.ok(almDepoisP2 && almDepoisP2.tipo === 'ALMOCO');
  assert.equal(almDepoisP2.inicio, '12:20');
  assert.equal(almDepoisP2.fim, '13:20');
  assert.equal(almDepoisP2.duracaoMin, 60);

  // Override: antes da 1ª entrega (P1)
  const antesP1 = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: { '0': { modo: 'antes', numeroPedido: 'P1', sequencia: 1 } },
  });
  assert.equal(antesP1.distanciaTotalKm, base.distanciaTotalKm);
  assert.equal(antesP1.eventosLinhaDoTempo[0].tipo, 'ALMOCO');
  if (antesP1.eventosLinhaDoTempo[0].tipo === 'ALMOCO') {
    assert.equal(antesP1.eventosLinhaDoTempo[0].inicio, '08:00');
    assert.equal(antesP1.eventosLinhaDoTempo[0].fim, '09:00');
    assert.equal(antesP1.eventosLinhaDoTempo[0].duracaoMin, 60);
  }
  assert.equal(antesP1.itens[0].horaSaidaTrecho, '09:00');

  // Override: depois da última entrega (P3)
  const depoisP3 = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: { '0': { modo: 'depois', numeroPedido: 'P3', sequencia: 3 } },
  });
  assert.equal(depoisP3.distanciaTotalKm, base.distanciaTotalKm);
  const ultimoEv = depoisP3.eventosLinhaDoTempo[depoisP3.eventosLinhaDoTempo.length - 1];
  assert.equal(ultimoEv.tipo, 'ALMOCO');
  if (ultimoEv.tipo === 'ALMOCO') {
    assert.equal(ultimoEv.duracaoMin, 60);
  }

  // Override: meio de P1
  const meioP1 = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: { '0': { modo: 'meio', numeroPedido: 'P1', sequencia: 1 } },
  });
  assert.equal(meioP1.distanciaTotalKm, base.distanciaTotalKm);
  assert.ok(meioP1.itens[0].pausaAlmocoEmbutida);
  assert.equal(meioP1.itens[0].pausaAlmocoEmbutida!.duracaoMin, 60);
});

test('calcularCronogramaComJornada: virada de expediente (Sexta -> pula Sáb/Dom -> Segunda +20 min deslocamento + almoço no dia seguinte)', () => {
  const grade = getDefaultGradeJornada();
  // Sexta 2026-04-24 (08:00-18:00, almoço 12-13)
  // P1: 08:00 + 210m + 30m = 12:00
  // Almoço auto dia 0: 12:00-13:00
  // P2: 13:00 + 210m + 30m = 17:00
  // P3: 17:00 + 90m + 30m = 19:00 (> 18:00) -> VIRA PARA SEGUNDA 2026-04-27!
  // Segunda inicia 08:00 + 20 min = 08:20!
  // P3 no dia 1: 08:20 + 220m (12:00) ... vamos fazer P3 cruzar almoço da Segunda (12:00-13:00)
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 50, viagemMin: 210, atendMin: 30 },
    { ped: 'P2', distKm: 50, viagemMin: 210, atendMin: 30 },
    { ped: 'P3', distKm: 60, viagemMin: 230, atendMin: 30 }, // No dia 0 estoura 18:00; no dia 1 sai 08:20 -> viagem 230m (12:10 -> cruza almoço 12:00!)
    { ped: 'P4', distKm: 20, viagemMin: 30, atendMin: 15 },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-24', // Sexta
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.equal(res.totalDias, 2);
  assert.equal(res.itens[0].dataPrevista, '2026-04-24');
  assert.equal(res.itens[1].dataPrevista, '2026-04-24');
  assert.equal(res.itens[2].dataPrevista, '2026-04-27'); // Pulou sáb/dom!
  assert.equal(res.itens[3].dataPrevista, '2026-04-27');

  const fimExp = res.eventosLinhaDoTempo.find((e) => e.tipo === 'FIM_EXPEDIENTE');
  assert.ok(fimExp && fimExp.tipo === 'FIM_EXPEDIENTE');
  assert.equal(fimExp.dataFim, '2026-04-24');
  assert.equal(fimExp.proximaData, '2026-04-27');
  assert.equal(fimExp.proximoInicioExpediente, '08:00');
  assert.equal(fimExp.horaRetomadaComDeslocamento, '08:20');
  assert.equal(fimExp.deslocamentoInicialMin, DESLOCAMENTO_PROXIMO_DIA_MIN);

  // P3 no dia 1 sai às 08:20, cruza 12:00 -> almoço embutido 3.1
  assert.equal(res.itens[2].horaSaidaTrecho, '08:20');
  assert.ok(res.itens[2].pausaAlmocoEmbutida, 'Dia seguinte deve aplicar almoço novamente!');
  assert.equal(res.itens[2].pausaAlmocoEmbutida!.subNumero, '3.1');
  assert.equal(res.itens[2].pausaAlmocoEmbutida!.diaIndex, 1);
  assert.equal(res.itens[2].horaChegada, '13:10');
});

test('calcularCronogramaComJornada: PermiteEntregarPosExpediente = true continua no mesmo dia sem FIM_EXPEDIENTE', () => {
  const grade = getDefaultGradeJornada();
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 50, viagemMin: 210, atendMin: 30 },
    { ped: 'P2', distKm: 50, viagemMin: 210, atendMin: 30 },
    { ped: 'P3', distKm: 60, viagemMin: 120, atendMin: 30 },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-24',
    gradeJornada: grade,
    permiteEntregarPosExpediente: true,
  });

  assert.equal(res.totalDias, 1);
  assert.equal(res.eventosLinhaDoTempo.filter((e) => e.tipo === 'FIM_EXPEDIENTE').length, 0);
  assert.ok(res.itens.every((i) => i.dataPrevista === '2026-04-24'));
});

test('calcularCronogramaComJornada: proteção anti-loop quando 1 entrega demora mais que o expediente inteiro', () => {
  const grade = getDefaultGradeJornada(); // 08:00-18:00 (10h = 600 min)
  const entregas = makeEntregasFixas([
    { ped: 'GIGANTE', distKm: 500, viagemMin: 700, atendMin: 60 },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.equal(res.itens.length, 1);
  assert.equal(res.totalDias, 1);
});

test('calcularCronogramaComJornada: múltiplos overrides de almoço em rota multi-dia (dia 0 e dia 1)', () => {
  const grade = getDefaultGradeJornada();
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 30, viagemMin: 180, atendMin: 30 }, // 08:00-11:30
    { ped: 'P2', distKm: 30, viagemMin: 240, atendMin: 30 }, // depois do almoço: 12:30-17:00
    { ped: 'P3', distKm: 30, viagemMin: 180, atendMin: 30 }, // vira dia 1: 08:20-11:50
    { ped: 'P4', distKm: 30, viagemMin: 120, atendMin: 30 }, // dia 1
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: {
      '0': { modo: 'depois', numeroPedido: 'P1', sequencia: 1 },
      '1': { modo: 'antes', numeroPedido: 'P4', sequencia: 4 },
    },
  });

  const almocos = res.eventosLinhaDoTempo.filter((e) => e.tipo === 'ALMOCO');
  assert.equal(almocos.length, 2);
  assert.equal(almocos[0].diaIndex, 0);
  assert.equal(almocos[1].diaIndex, 1);
});

test('calcularCronogramaComJornada [BUG CHECK]: almoço NÃO pode somar +60min sobre tempo de espera ocioso de janela de recebimento', () => {
  const grade = getDefaultGradeJornada(); // 08:00-18:00, almoço 12:00-13:00
  // Sai 08:00 -> P1 termina 11:00.
  // P2: sai 11:00, viagem 20m (chegaria 11:20), mas cliente só recebe das 13:30 às 17:00!
  // O motorista espera de 11:20 até 13:30 — almoço de 12:00 às 13:00 cabe DENTRO da espera, chegada deve ser 13:30 (NÃO 14:30)!
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 20, viagemMin: 160, atendMin: 20 },
    { ped: 'P2', distKm: 10, viagemMin: 20, atendMin: 15, w1: ['13:30', '17:00'] },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.equal(
    res.itens[1].horaChegada,
    '13:30',
    `Bug detectado: chegada esperada 13:30 (almoço durante a espera), mas retornou ${res.itens[1].horaChegada}`
  );
});

test('calcularCronogramaComJornada [BUG CHECK]: override manual de almoço apontando para entrega em outro dia NÃO deve fazer o almoço do dia sumir', () => {
  const grade = getDefaultGradeJornada();
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 30, viagemMin: 180, atendMin: 30 }, // 08:00-11:30
    { ped: 'P2', distKm: 30, viagemMin: 240, atendMin: 30 }, // 11:30-16:00 (cruza almoço 12-13)
    { ped: 'P3', distKm: 30, viagemMin: 180, atendMin: 30 }, // vai para o dia 1!
  ]);

  // Override no dia 0 apontando para P3 (que foi movida para o dia 1)
  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: {
      '0': { modo: 'depois', numeroPedido: 'P3', sequencia: 3 },
    },
  });

  const temAlmocoDia0 =
    res.eventosLinhaDoTempo.some((e) => e.tipo === 'ALMOCO' && e.diaIndex === 0) ||
    res.itens.some((i) => i.diaIndex === 0 && i.pausaAlmocoEmbutida !== null);

  assert.ok(temAlmocoDia0, 'Bug detectado: almoço do dia 0 sumiu quando override apontou para pedido de outro dia!');
});

test('calcularCronogramaComJornada [BUG CHECK]: lote agendado em Domingo (ativo=false) com HoraSaidaPrevista preenchida e posExpediente=false deve avançar para Segunda', () => {
  const grade = getDefaultGradeJornada();
  const entregas = makeEntregasFixas([{ ped: 'P1', distKm: 10, viagemMin: 30, atendMin: 10 }]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-26', // Domingo (ativo=false)
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    horaSaidaManualMin: 480, // HoraSaidaPrevista = '08:00' vinda do banco
  });

  assert.equal(
    res.itens[0].dataPrevista,
    '2026-04-27',
    `Bug detectado: lote no domingo (inativo) ficou em ${res.itens[0].dataPrevista} porque horaSaidaManualMin foi passado`
  );
});

// =========================================================================
// 5. Validações Server-Side — Início de Entrega
// =========================================================================

function makeAgora(dataISO: string, hhmm: string, sec: number = 0) {
  // Constrói UTC correspondente ao horário de America/Sao_Paulo (-03:00)
  const [h, m] = hhmm.split(':').map(Number);
  const dt = new Date(`${dataISO}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}-03:00`);
  return obterAgoraServidor('America/Sao_Paulo', dt);
}

test('validarInicioEntrega: folga exata de 2 minutos (07:57 bloqueia, 07:58 libera para início 08:00)', () => {
  const grade = getDefaultGradeJornada();
  const flags = { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false };

  const r0757 = validarInicioEntrega({
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-20', '07:57', 59),
  });
  assert.equal(r0757.permitido, false);
  assert.equal(r0757.codigo, 'ANTES_DO_EXPEDIENTE');
  assert.equal(r0757.liberadoAPartirDe, '07:58');
  assert.equal(r0757.segundosRestantes, 1);

  const r0758 = validarInicioEntrega({
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-20', '07:58', 0),
  });
  assert.equal(r0758.permitido, true);
});

test('validarInicioEntrega: PermiteIniciarAntes = true libera antes do expediente', () => {
  const grade = getDefaultGradeJornada();
  const res = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: true, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: makeAgora('2026-04-20', '06:00'),
  });
  assert.equal(res.permitido, true);
});

test('validarInicioEntrega: 2ª carga no mesmo dia dentro do expediente é liberada sem trava de início', () => {
  const grade = getDefaultGradeJornada();
  const res = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: makeAgora('2026-04-20', '14:30'),
    jaTeveOutraCargaHojeNoExpediente: true,
  });
  assert.equal(res.permitido, true);
});

test('validarInicioEntrega: pós-expediente (18:00+) bloqueia com flag false e libera com flag true', () => {
  const grade = getDefaultGradeJornada();
  const resBloq = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: makeAgora('2026-04-20', '18:00'),
  });
  assert.equal(resBloq.permitido, false);
  assert.equal(resBloq.codigo, 'POS_EXPEDIENTE');

  const resLib = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: true },
    agoraServidor: makeAgora('2026-04-20', '18:30'),
  });
  assert.equal(resLib.permitido, true);
});

test('validarInicioEntrega: dia não trabalhado (domingo ativo=false) bloqueia, salvo flags', () => {
  const grade = getDefaultGradeJornada();
  const resBloq = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: makeAgora('2026-04-26', '10:00'), // Domingo
  });
  assert.equal(resBloq.permitido, false);
  assert.equal(resBloq.codigo, 'DIA_SEM_EXPEDIENTE');

  const resLib = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: true },
    agoraServidor: makeAgora('2026-04-26', '10:00'),
  });
  assert.equal(resLib.permitido, true);
});

test('validarInicioEntrega: inicio = 00:00 ou 00:01 não quebra cálculo', () => {
  const grade = getDefaultGradeJornada();
  grade['1'].inicio = '00:00';
  grade['1'].fim = '12:00';

  const r0000 = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: makeAgora('2026-04-20', '00:00'),
  });
  assert.equal(r0000.permitido, true);

  grade['1'].inicio = '00:01';
  const r0001 = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: makeAgora('2026-04-20', '00:00'),
  });
  assert.equal(r0001.permitido, true);
});

// =========================================================================
// 6. Validações Server-Side — Finalizar Pausa
// =========================================================================

test('validarFinalizarPausa: almoço com PermiteFinalizarAlmocoAntes=false (3599s bloqueia, 3600s libera) e =true libera imediato', () => {
  const grade = getDefaultGradeJornada(); // almoço 12:00-13:00 = 60 min
  const agora = makeAgora('2026-04-20', '13:00');

  const r3599 = validarFinalizarPausa({
    motivo: 'Alimentação',
    duracaoMinimaMinutos: 60,
    segundosDecorridos: 3599,
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: agora,
  });
  assert.equal(r3599.permitido, false);
  assert.equal(r3599.codigo, 'ALMOCO_EM_ANDAMENTO');
  assert.equal(r3599.segundosRestantes, 1);

  const r3600 = validarFinalizarPausa({
    motivo: 'Alimentação',
    duracaoMinimaMinutos: 60,
    segundosDecorridos: 3600,
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: agora,
  });
  assert.equal(r3600.permitido, true);

  const rFlagTrue = validarFinalizarPausa({
    motivo: 'Alimentação',
    duracaoMinimaMinutos: 60,
    segundosDecorridos: 10,
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: true, permiteEntregarPosExpediente: false },
    agoraServidor: agora,
  });
  assert.equal(rFlagTrue.permitido, true);
});

test('validarFinalizarPausa: descanso pós-expediente bloqueia à noite e antes do próximo expediente, libera às 07:58', () => {
  const grade = getDefaultGradeJornada();
  const flags = { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false };

  // Mesmo dia à noite (18:30)
  const rNoite = validarFinalizarPausa({
    motivo: 'Descanso',
    destinoDescanso: 'BASE',
    segundosDecorridos: 600,
    dataInicioISO: '2026-04-20',
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-20', '18:30'),
  });
  assert.equal(rNoite.permitido, false);
  assert.equal(rNoite.codigo, 'DESCANSO_EM_ANDAMENTO');

  // Dia seguinte às 07:57 (bloqueia)
  const r0757 = validarFinalizarPausa({
    motivo: 'Descanso',
    destinoDescanso: 'BASE',
    segundosDecorridos: 48000,
    dataInicioISO: '2026-04-20',
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-21', '07:57'),
  });
  assert.equal(r0757.permitido, false);
  assert.equal(r0757.codigo, 'DESCANSO_EM_ANDAMENTO');

  // Dia seguinte às 07:58 (libera com folga de 2 min!)
  const r0758 = validarFinalizarPausa({
    motivo: 'Descanso',
    destinoDescanso: 'BASE',
    segundosDecorridos: 48060,
    dataInicioISO: '2026-04-20',
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-21', '07:58'),
  });
  assert.equal(r0758.permitido, true);
});

test('validarFinalizarPausa: outras pausas (Abastecimento, Manutenção) sempre liberam imediatamente', () => {
  const grade = getDefaultGradeJornada();
  const flags = { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false };

  for (const motivo of ['Abastecimento', 'Manutenção', 'Outro']) {
    const res = validarFinalizarPausa({
      motivo,
      segundosDecorridos: 5,
      grade,
      loteConfig: flags,
      agoraServidor: makeAgora('2026-04-20', '10:00'),
    });
    assert.equal(res.permitido, true, `Motivo ${motivo} deveria liberar imediatamente`);
  }
});

test('parseAlmocoOverrides e normalizarDataISOSegura: formatos diversos e proteção contra entradas inválidas', () => {
  assert.equal(normalizarDataISOSegura('20/04/2026'), '2026-04-20');
  assert.equal(normalizarDataISOSegura('2026-04-20T00:00:00.000Z'), '2026-04-20');
  assert.equal(normalizarDataISOSegura(new Date('2026-04-20T12:00:00Z')), '2026-04-20');

  const ov = parseAlmocoOverrides(JSON.stringify({
    '0': { modo: 'depois', numeroPedido: 'P2', sequencia: 2 },
    '99': { modo: 'antes', numeroPedido: 'P1' }, // fora do limite > 30 -> ignorado
    '1': { modo: 'invalido', numeroPedido: 'P3' }, // modo inválido -> ignorado
  }));
  assert.deepEqual(Object.keys(ov), ['0']);
  assert.equal(ov['0'].modo, 'depois');
  assert.equal(ov['0'].numeroPedido, 'P2');
  assert.equal(calcularDuracaoAlmocoMin({ ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:30', fim: '18:00' }), 90);
  assert.equal(formatHHMM(1440 + 30), '00:30');
  assert.equal(FOLGA_INICIO_EXPEDIENTE_MIN, 2);
});

// =========================================================================
// 7. Testes Ampliados — Rodada 2 (Regressão das Correções)
// =========================================================================

test('Rodada 2: Sábado padrão sem almoço (08:00-12:00) e sanitização limpa almoço fora do expediente', () => {
  const def = getDefaultGradeJornada();
  assert.equal(def['6'].ativo, false);
  assert.equal(def['6'].inicio, '08:00');
  assert.equal(def['6'].fim, '12:00');
  assert.equal(def['6'].almocoInicio, '');
  assert.equal(def['6'].almocoFim, '');

  // Almoço começando antes do expediente ou terminando depois do fim -> limpo
  const san = sanitizarGradeJornada({
    '1': { ativo: true, inicio: '09:00', almocoInicio: '08:30', almocoFim: '09:30', fim: '18:00' },
    '2': { ativo: true, inicio: '08:00', almocoInicio: '17:30', almocoFim: '18:30', fim: '18:00' },
    '3': { ativo: true, inicio: '08:00', almocoInicio: '12:00', almocoFim: '13:00', fim: '18:00' },
  });
  assert.equal(san['1'].almocoInicio, '');
  assert.equal(san['1'].almocoFim, '');
  assert.equal(san['2'].almocoInicio, '');
  assert.equal(san['2'].almocoFim, '');
  assert.equal(san['3'].almocoInicio, '12:00');
  assert.equal(san['3'].almocoFim, '13:00');
});

test('Rodada 2: validarInicioEntrega bloqueia com pausa de almoço obrigatória aberta e libera quando cumprida ou flag=true', () => {
  const grade = getDefaultGradeJornada();
  const agora = makeAgora('2026-04-20', '12:25');

  const bloqueado = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: agora,
    pausaAlmocoAberta: { motivo: 'Alimentação', duracaoMinimaMinutos: 60, segundosDecorridos: 1500 },
  });
  assert.equal(bloqueado.permitido, false);
  assert.equal(bloqueado.codigo, 'ALMOCO_EM_ANDAMENTO');
  assert.equal(bloqueado.segundosRestantes, 2100);

  // Flag permiteFinalizarAlmocoAntes = true libera mesmo com 1500s
  const liberadoFlag = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: true, permiteEntregarPosExpediente: false },
    agoraServidor: agora,
    pausaAlmocoAberta: { motivo: 'Alimentação', duracaoMinimaMinutos: 60, segundosDecorridos: 1500 },
  });
  assert.equal(liberadoFlag.permitido, true);

  // Duração cumprida (3600s) libera mesmo com flag = false
  const liberadoTempo = validarInicioEntrega({
    grade,
    loteConfig: { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false },
    agoraServidor: makeAgora('2026-04-20', '13:00'),
    pausaAlmocoAberta: { motivo: 'Alimentação', duracaoMinimaMinutos: 60, segundosDecorridos: 3600 },
  });
  assert.equal(liberadoTempo.permitido, true);
});

test('Rodada 2: pausa de Descanso SEM DestinoDescanso bloqueia fora do expediente e libera dentro do expediente', () => {
  const grade = getDefaultGradeJornada();
  const flags = { permiteIniciarAntes: false, permiteFinalizarAlmocoAntes: false, permiteEntregarPosExpediente: false };

  // Pós-expediente sem DestinoDescanso -> BLOQUEIA
  const rPos = validarFinalizarPausa({
    motivo: 'Descanso',
    destinoDescanso: null,
    segundosDecorridos: 300,
    dataInicioISO: '2026-04-20',
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-20', '19:00'),
  });
  assert.equal(rPos.permitido, false);
  assert.equal(rPos.codigo, 'DESCANSO_EM_ANDAMENTO');

  // Dia seguinte antes das 07:58 -> BLOQUEIA
  const rAntes = validarFinalizarPausa({
    motivo: 'Descanso',
    destinoDescanso: null,
    segundosDecorridos: 40000,
    dataInicioISO: '2026-04-20',
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-21', '07:57'),
  });
  assert.equal(rAntes.permitido, false);
  assert.equal(rAntes.codigo, 'DESCANSO_EM_ANDAMENTO');

  // Dentro do expediente (07:58) -> LIBERA
  const rDentro = validarFinalizarPausa({
    motivo: 'Descanso',
    destinoDescanso: null,
    segundosDecorridos: 40060,
    dataInicioISO: '2026-04-20',
    grade,
    loteConfig: flags,
    agoraServidor: makeAgora('2026-04-21', '07:58'),
  });
  assert.equal(rDentro.permitido, true);
});

test('Rodada 2: almoço no meio do deslocamento reaplica Janela 2 quando chegada pós-almoço ultrapassa Janela 1', () => {
  const grade = getDefaultGradeJornada(); // almoço 12:00-13:00 (60 min)
  // P1 termina às 11:40 (08:00 + 200m + 20m = 11:40).
  // P2: sai 11:40, viagem 30m (sem almoço chegaria 12:10, dentro da Janela 1 08:00-12:30).
  // Com almoço 12:00-13:00 no deslocamento -> chegada vira 13:10 -> fora da Janela 1 (12:30) -> deve aguardar Janela 2 (14:00)!
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 30, viagemMin: 200, atendMin: 20 },
    { ped: 'P2', distKm: 15, viagemMin: 30, atendMin: 15, w1: ['08:00', '12:30'], w2: ['14:00', '17:00'] },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.ok(res.itens[1].pausaAlmocoEmbutida);
  assert.equal(res.itens[1].horaChegada, '14:00');
  assert.equal(res.itens[1].horaFim, '14:15');
});

test('Rodada 2: janela abre NO MEIO do almoço (12:30) -> atendimento inicia logo após fim do almoço (13:00)', () => {
  const grade = getDefaultGradeJornada();
  // P1 termina 11:20. P2 sai 11:20, viagem 10m (chega 11:30), janela abre 12:30-17:00.
  // Almoço 12:00-13:00 -> como janela abre 12:30 (meio do almoço), atendimento inicia às 13:00!
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 20, viagemMin: 180, atendMin: 20 },
    { ped: 'P2', distKm: 5, viagemMin: 10, atendMin: 20, w1: ['12:30', '17:00'] },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  assert.ok(res.itens[1].pausaAlmocoEmbutida);
  assert.equal(res.itens[1].horaChegada, '13:00');
  assert.equal(res.itens[1].horaFim, '13:20');
});

test('Rodada 2: override "antes" que empurra entrega além do fim do expediente aciona fallback e NÃO apaga almoço do dia 0', () => {
  const grade = getDefaultGradeJornada(); // 08:00-18:00, almoço 12:00-13:00
  // P1: 08:00-11:30, P2: 11:30-16:30, P3: 16:30-17:30 (sem almoço).
  // Override no dia 0: almoço 'antes' de P3 -> P3 ficaria 17:30-18:30 (> 18:00) -> P3 vira para dia 1!
  // Fallback do dia 0 deve garantir que o almoço do dia 0 não suma!
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 30, viagemMin: 190, atendMin: 20 },
    { ped: 'P2', distKm: 40, viagemMin: 280, atendMin: 20 },
    { ped: 'P3', distKm: 15, viagemMin: 40, atendMin: 20 },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: {
      '0': { modo: 'antes', numeroPedido: 'P3', sequencia: 3 },
    },
  });

  const temAlmocoDia0 =
    res.eventosLinhaDoTempo.some((e) => e.tipo === 'ALMOCO' && e.diaIndex === 0) ||
    res.itens.some((i) => i.diaIndex === 0 && i.pausaAlmocoEmbutida !== null);
  assert.ok(temAlmocoDia0, 'Fallback deveria preservar almoço do dia 0 quando override empurra entrega para dia 1');
});

test('Rodada 2: override inexistente não quebra nem altera distâncias', () => {
  const grade = getDefaultGradeJornada();
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 15.5, viagemMin: 180, atendMin: 20 },
    { ped: 'P2', distKm: 24.5, viagemMin: 120, atendMin: 20 },
  ]);

  const base = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
  });

  const comInexistente = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    almocoOverrides: { '0': { modo: 'depois', numeroPedido: 'NAO_EXISTE', sequencia: 99 } },
  });

  assert.equal(comInexistente.distanciaTotalKm, base.distanciaTotalKm);
  assert.deepEqual(
    comInexistente.itens.map((x) => x.distanciaKm),
    base.itens.map((x) => x.distanciaKm)
  );
  const temAlmocoDia0 =
    comInexistente.eventosLinhaDoTempo.some((e) => e.tipo === 'ALMOCO' && e.diaIndex === 0) ||
    comInexistente.itens.some((i) => i.diaIndex === 0 && i.pausaAlmocoEmbutida !== null);
  assert.ok(temAlmocoDia0);
});

test('Ajuste visual/dados: PermiteIniciarAntes = false respeita inicio da jornada mesmo com HoraSaidaPrevista anterior (07:00 -> 08:00)', () => {
  const grade = getDefaultGradeJornada();
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 10, viagemMin: 30, atendMin: 15 },
  ]);

  const bloqueado = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    permiteIniciarAntes: false,
    horaSaidaManualMin: 420, // 07:00
  });
  assert.equal(bloqueado.horaSaidaInicial, '08:00');
  assert.equal(bloqueado.itens[0].horaChegada, '08:30');

  const liberado = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -22.72, lng: -47.32 },
    dataInicialISO: '2026-04-20',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    permiteIniciarAntes: true,
    horaSaidaManualMin: 420, // 07:00
  });
  assert.equal(liberado.horaSaidaInicial, '07:00');
  assert.equal(liberado.itens[0].horaChegada, '07:30');
});

test('Ajuste visual/dados: viagem única > 24h (ex.: 32h) avança corretamente dataPrevista e data de FIM_EXPEDIENTE', () => {
  const grade = getDefaultGradeJornada();
  const entregas = makeEntregasFixas([
    { ped: 'P1', distKm: 2300, viagemMin: 1923, atendMin: 25 }, // 32h 03m
    { ped: 'P2', distKm: 20, viagemMin: 40, atendMin: 15 },
  ]);

  const res = calcularCronogramaComJornada({
    entregas,
    origem: { lat: -9.45, lng: -40.49 },
    dataInicialISO: '2026-12-28',
    gradeJornada: grade,
    permiteEntregarPosExpediente: false,
    permiteIniciarAntes: false,
  });

  // 08:00 + 32h03m + 1h almoço = 41h03m -> dia seguinte (29/12/2026) às 17:03
  assert.equal(res.itens[0].dataPrevista, '2026-12-29');
  assert.equal(res.itens[0].horaChegada, '17:03');
  // P2 deve ir para o próximo dia útil após 29/12 -> 30/12/2026
  assert.equal(res.itens[1].dataPrevista, '2026-12-30');
});
