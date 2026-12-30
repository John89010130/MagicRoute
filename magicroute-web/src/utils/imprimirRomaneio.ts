import type { ResultadoCronogramaJornada } from './jornada';
import { isStatusEntregue, isStatusNaoEntregue } from './statusEntrega';

export interface DadosRomaneioImpressao {
  idLote: string;
  nomeEmpresa?: string;
  cnpjEmpresa?: string;
  dataLote?: string;
  horaSaida?: string;
  horaRetorno?: string;
  descricaoLote?: string;
  motoristaNome?: string;
  motoristaCodigo?: string | number;
  veiculoNome?: string;
  placaVeiculo?: string;
  localSaida?: string;
  localChegada?: string;
  situacaoLote?: string;
  entregas: any[];
  cronogramaJornada?: ResultadoCronogramaJornada | null;
}

function esc(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function fmtMoeda(val: any): string {
  const n = Number(val || 0);
  return n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function fmtDataBR(raw?: string): string {
  if (!raw) return '—';
  const s = String(raw).trim();
  const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (mIso) return `${mIso[3]}/${mIso[2]}/${mIso[1]}`;
  const mBr = s.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
  if (mBr) return `${mBr[1]}/${mBr[2]}/${mBr[3]}`;
  return s;
}

function fmtCep(raw?: string): string {
  const d = String(raw || '').replace(/\D/g, '');
  if (d.length === 8) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return d;
}

function fmtJanela(ent: any): string {
  const parts: string[] = [];
  if (ent.HoraRecebimentoInicio1 && ent.HoraRecebimentoFim1) {
    parts.push(`${ent.HoraRecebimentoInicio1}–${ent.HoraRecebimentoFim1}`);
  }
  if (ent.HoraRecebimentoInicio2 && ent.HoraRecebimentoFim2) {
    parts.push(`${ent.HoraRecebimentoInicio2}–${ent.HoraRecebimentoFim2}`);
  }
  return parts.join(' / ');
}

export function gerarHtmlRomaneio(dados: DadosRomaneioImpressao): string {
  const entregas = Array.isArray(dados.entregas) ? dados.entregas : [];
  const primeira = entregas[0] || {};

  const nomeEmpresa = dados.nomeEmpresa || primeira.LocalSaida || 'MagicRoute';
  const motoristaNome = dados.motoristaNome || primeira.NomeMotorista || (dados.motoristaCodigo ? `Motorista #${dados.motoristaCodigo}` : 'Não informado');
  const veiculoNome = dados.veiculoNome || primeira.veiculo || primeira.Veiculo || 'Não informado';
  const placa = dados.placaVeiculo || primeira.PlacaEntrega || '';
  const localSaida = dados.localSaida || primeira.LocalSaida || '';
  const descricaoLote = dados.descricaoLote || primeira.ObservacoesLote || '';
  const dataLoteBR = fmtDataBR(dados.dataLote || primeira.DataLote || primeira.DataEntrega);
  const horaSaida = dados.horaSaida || primeira.HoraSaidaPrevista || '';
  const horaRetorno = dados.horaRetorno || primeira.HoraRetornoPrevista || '';
  const situacao = dados.situacaoLote || primeira.SituacaoLote || 'Em Aberto';

  const valorTotal = entregas.reduce((acc, e) => acc + Number(e.ValorRecebido || 0), 0);
  const valorEntregue = entregas
    .filter((e) => isStatusEntregue(e.StatusEntrega))
    .reduce((acc, e) => acc + Number(e.ValorRecebido || 0), 0);
  const valorNaoEntregue = entregas
    .filter((e) => isStatusNaoEntregue(e.StatusEntrega))
    .reduce((acc, e) => acc + Number(e.ValorRecebido || 0), 0);

  const cronograma = dados.cronogramaJornada || null;
  const usarTimeline = Boolean(
    cronograma &&
    Array.isArray(cronograma.eventosLinhaDoTempo) &&
    cronograma.eventosLinhaDoTempo.length > 0 &&
    Array.isArray(cronograma.itens) &&
    cronograma.itens.length === entregas.length
  );

  const kmTotal = usarTimeline && cronograma && cronograma.distanciaTotalKm > 0
    ? cronograma.distanciaTotalKm
    : entregas.reduce((acc, e) => acc + Number(e.DistanciaPrevista || 0), 0);
  const qtdEntregues = entregas.filter((e) => isStatusEntregue(e.StatusEntrega)).length;
  const qtdNaoEntregues = entregas.filter((e) => isStatusNaoEntregue(e.StatusEntrega)).length;
  const qtdPendentes = Math.max(0, entregas.length - qtdEntregues - qtdNaoEntregues);

  // Agrupamento financeiro por Forma de Pagamento
  const resumoPagtoMap = new Map<string, { qtd: number; valor: number }>();
  for (const e of entregas) {
    const forma = String(e.TipoPagamento || 'A Faturar').trim() || 'A Faturar';
    const cur = resumoPagtoMap.get(forma) || { qtd: 0, valor: 0 };
    cur.qtd += 1;
    cur.valor += Number(e.ValorRecebido || 0);
    resumoPagtoMap.set(forma, cur);
  }
  const resumoPagto = Array.from(resumoPagtoMap.entries()).sort((a, b) => b[1].valor - a[1].valor);

  const agora = new Date();
  const emissaoStr = `${agora.toLocaleDateString('pt-BR')} às ${agora.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

  const renderLinhaEntregaHtml = (ent: any, idx: number, cronItem?: any): string => {
    const seqRot = Number(ent.SequenciaRoteirizada) || Number(ent.SequenciaOriginal) || idx + 1;
    const seqOrig = Number(ent.SequenciaOriginal) || seqRot;
    const seqDiff = seqOrig !== seqRot;

    const pedido = String(ent.NumeroPedido || '—').trim();
    const nf = String(ent.NrNotaFiscal || '').trim();
    const mostrarNf = nf && nf !== pedido && nf !== '999999' && nf !== '0';
    const dataPed = ent.DataPedido ? fmtDataBR(ent.DataPedido) : '';

    const cliente = String(ent.NomeCliente || '—').trim();
    const receb = String(ent.NomeRecebimento || '').trim();
    const janela = fmtJanela(ent);

    const end = String(ent.EnderecoEntrega || '').trim();
    const bairro = String(ent.Bairro || '').trim();
    const cidade = String(ent.Cidade || '').trim();
    const uf = String(ent.UFEntrega || '').trim();
    const cep = fmtCep(ent.CEP);
    const localLinha = [bairro, cidade && uf ? `${cidade}/${uf}` : cidade || uf, cep ? `CEP ${cep}` : '']
      .filter(Boolean)
      .join(' • ');

    const obs = String(ent.Observacoes || '').trim();
    const eta = String(cronItem?.horaChegada || ent.HoraEntregaPrevista || '').trim();
    const dataPrevistaDia =
      cronItem && cronograma && cronItem.dataPrevista && cronItem.dataPrevista !== cronograma.dataInicial
        ? fmtDataBR(cronItem.dataPrevista).slice(0, 5)
        : '';
    const dist =
      cronItem && typeof cronItem.distanciaKm === 'number'
        ? cronItem.distanciaKm
        : Number(ent.DistanciaPrevista || 0);
    const pagto = String(ent.TipoPagamento || 'A Faturar').trim();
    const valor = Number(ent.ValorRecebido || 0);
    const status = String(ent.StatusEntrega || 'Pendente').trim();
    const isEntregue = isStatusEntregue(status);
    const isNaoEntregue = isStatusNaoEntregue(status);
    const docRec = String(ent.DocumentoRecebedor || '').trim();
    const horaFim = String(ent.HoraFinalEntrega || '').trim();
    const almocoEmbutido = cronItem?.pausaAlmocoEmbutida || null;

    let html = `
      <tr class="${isEntregue ? 'row-entregue' : isNaoEntregue ? 'row-nao-entregue' : ''}">
        <td class="col-seq">
          <div class="seq-badge">${seqRot}</div>
          ${seqDiff ? `<div class="seq-orig">orig. ${seqOrig}</div>` : ''}
        </td>
        <td class="col-ped">
          <div class="ped-num">${esc(pedido)}</div>
          ${mostrarNf ? `<div class="sub-line">NF: ${esc(nf)}</div>` : ''}
          ${dataPed ? `<div class="sub-line">${esc(dataPed)}</div>` : ''}
        </td>
        <td class="col-cli">
          <div class="cli-nome">${esc(cliente)}</div>
          ${receb ? `<div class="sub-line"><b>Receb.:</b> ${esc(receb)}</div>` : ''}
          ${janela ? `<div class="tag-janela">Janela: ${esc(janela)}</div>` : ''}
        </td>
        <td class="col-end">
          <div class="end-main">${esc(end || 'Endereço não informado')}</div>
          ${localLinha ? `<div class="end-sub">${esc(localLinha)}</div>` : ''}
          ${obs ? `<div class="end-obs">${esc(obs)}</div>` : ''}
        </td>
        <td class="col-eta">
          <div class="eta-hora">${eta ? esc(eta) : '—'}</div>
          ${dataPrevistaDia ? `<div class="eta-dia">${esc(dataPrevistaDia)}</div>` : ''}
          ${dist > 0 ? `<div class="sub-line">${dist.toFixed(1).replace('.', ',')} km</div>` : ''}
        </td>
        <td class="col-val">
          <div class="val-num">${esc(fmtMoeda(valor))}</div>
          <div class="val-pagto">${esc(pagto)}</div>
        </td>
        <td class="col-conf">
          ${
            isEntregue
              ? `<div class="status-ok">ENTREGUE${horaFim ? ` (${esc(horaFim)})` : ''}</div>
                 ${docRec ? `<div class="sub-line">Doc: ${esc(docRec)}</div>` : ''}`
              : isNaoEntregue
              ? `<div class="status-fail">NÃO ENTREGUE${horaFim ? ` (${esc(horaFim)})` : ''}</div>
                 ${obs ? `<div class="sub-line">${esc(obs)}</div>` : ''}`
              : `<div class="checks-row">
                   <span>&#9744; Din</span>
                   <span>&#9744; PIX</span>
                   <span>&#9744; Cart</span>
                   <span>&#9744; Out</span>
                 </div>
                 <div class="ass-line">Recebedor / Doc: ______________________</div>`
          }
        </td>
      </tr>
    `;

    if (almocoEmbutido) {
      html += `
        <tr class="row-parada-almoco">
          <td class="col-seq">
            <span class="seq-almoco">${esc(almocoEmbutido.subNumero)}</span>
          </td>
          <td colspan="3" class="parada-texto">
            <strong>Pausa Almoço</strong>
            <span class="parada-sep">&middot;</span>
            <span>${esc(almocoEmbutido.inicio)} – ${esc(almocoEmbutido.fim)} (${esc(almocoEmbutido.duracaoMin)} min)</span>
            <span class="parada-sub">durante entrega #${seqRot}</span>
          </td>
          <td class="col-eta parada-hora">${esc(almocoEmbutido.inicio)}–${esc(almocoEmbutido.fim)}</td>
          <td colspan="2" class="parada-reg">Início: ____:____ &nbsp;&nbsp; Retorno: ____:____</td>
        </tr>
      `;
    }

    return html;
  };

  let linhasEntregas = '';
  if (usarTimeline && cronograma) {
    linhasEntregas = cronograma.eventosLinhaDoTempo
      .map((ev) => {
        if (ev.tipo === 'ENTREGA') {
          const idx = ev.ordem - 1;
          const ent = entregas[idx];
          if (!ent) return '';
          return renderLinhaEntregaHtml(ent, idx, ev.entrega);
        }
        if (ev.tipo === 'ALMOCO') {
          return `
            <tr class="row-parada-almoco">
              <td class="col-seq">
                <span class="seq-almoco">&mdash;</span>
              </td>
              <td colspan="3" class="parada-texto">
                <strong>Pausa Almoço</strong>
                <span class="parada-sep">&middot;</span>
                <span>${esc(ev.inicio)} – ${esc(ev.fim)} (${esc(ev.duracaoMin)} min)</span>
                <span class="parada-sub">parada programada</span>
              </td>
              <td class="col-eta parada-hora">${esc(ev.inicio)}–${esc(ev.fim)}</td>
              <td colspan="2" class="parada-reg">Início: ____:____ &nbsp;&nbsp; Retorno: ____:____</td>
            </tr>
          `;
        }
        if (ev.tipo === 'FIM_EXPEDIENTE') {
          return `
            <tr class="row-parada-expediente">
              <td class="col-seq" style="color:#64748b; font-weight:700;">&mdash;</td>
              <td colspan="3" class="exp-texto">
                <strong>Fim de Expediente (${esc(ev.horaFimExpediente)})</strong>
                <span class="parada-sep">&middot;</span>
                <span>${esc(ev.dataFimBR)}</span>
                <span class="parada-sub">Retoma ${esc(ev.proximaDataBR)} às ${esc(ev.horaRetomadaComDeslocamento)}</span>
              </td>
              <td class="col-eta exp-hora">${esc(ev.horaRetomadaComDeslocamento)}</td>
              <td colspan="2" class="parada-reg">&#9744; Dormir próx. &nbsp; &#9744; Base &nbsp; &#9744; Casa</td>
            </tr>
          `;
        }
        return '';
      })
      .join('');
  } else {
    linhasEntregas = entregas.map((ent, idx) => renderLinhaEntregaHtml(ent, idx)).join('');
  }

  if (entregas.length > 0 && horaRetorno) {
    const tempoRetMin = cronograma?.tempoRetornoBaseMin || 0;
    const tempoRetTxt =
      tempoRetMin > 0
        ? tempoRetMin >= 60
          ? `${Math.floor(tempoRetMin / 60)}h ${tempoRetMin % 60}m`
          : `${tempoRetMin} min`
        : '';
    linhasEntregas += `
      <tr class="row-retorno-base">
        <td class="col-seq" style="color:#64748b; font-weight:700;">&mdash;</td>
        <td colspan="3" class="ret-texto">
          <strong>Retorno ao Depósito (Fim da Rota)</strong>
          ${dados.localChegada ? `<span class="parada-sub">${esc(dados.localChegada)}</span>` : ''}
        </td>
        <td class="col-eta ret-hora">${esc(horaRetorno)}${tempoRetTxt ? `<div class="sub-line">${esc(tempoRetTxt)}</div>` : ''}</td>
        <td colspan="2" class="parada-reg">Chegada Base: ____:____ &nbsp;&nbsp; KM: _________</td>
      </tr>
    `;
  }

  const linhasResumoPagto = resumoPagto
    .map(
      ([forma, info]) => `
        <tr>
          <td>${esc(forma)}</td>
          <td class="num">${info.qtd}</td>
          <td class="num-right">${esc(fmtMoeda(info.valor))}</td>
        </tr>
      `
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <title>Romaneio Carga #${esc(dados.idLote)} — MagicRoute</title>
  <style>
    @page {
      size: A4 landscape;
      margin: 8mm 9mm 12mm 9mm;
      @bottom-left {
        content: "MagicRoute • Romaneio Carga #${esc(dados.idLote)}";
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 7.5pt;
        color: #64748b;
      }
      @bottom-right {
        content: "Página " counter(page) " de " counter(pages);
        font-family: "Segoe UI", Arial, sans-serif;
        font-size: 7.5pt;
        font-weight: 700;
        color: #4c1d95;
      }
    }

    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }

    body {
      margin: 0;
      padding: 0;
      font-family: "Segoe UI", Arial, Helvetica, sans-serif;
      font-size: 8.4pt;
      color: #111827;
      background: #ffffff;
    }

    .accent-bar {
      height: 3.5px;
      background: linear-gradient(90deg, #5b21b6 0%, #8c2cf5 60%, #c084fc 100%);
      border-radius: 3px;
      margin-bottom: 7px;
    }

    .header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 1.5px solid #cbd5e1;
      padding-bottom: 7px;
      margin-bottom: 8px;
      gap: 12px;
    }

    .header-left h1 {
      margin: 0;
      font-size: 13.5pt;
      font-weight: 800;
      color: #1e1b4b;
      letter-spacing: -0.2px;
    }

    .header-sub {
      margin-top: 2px;
      font-size: 8pt;
      color: #475569;
    }

    .header-desc {
      margin-top: 3px;
      display: inline-block;
      background: #f3e8ff;
      color: #5b21b6;
      font-weight: 700;
      font-size: 8.2pt;
      padding: 2px 8px;
      border-radius: 4px;
      border: 1px solid #d8b4fe;
    }

    .header-right {
      display: flex;
      align-items: stretch;
      gap: 10px;
    }

    .lote-box {
      border: 2px solid #4c1d95;
      border-radius: 7px;
      overflow: hidden;
      min-width: 118px;
      text-align: center;
    }

    .lote-box-top {
      background: #4c1d95;
      color: #ffffff;
      font-size: 7pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.6px;
      padding: 2px 8px;
    }

    .lote-box-num {
      font-size: 15pt;
      font-weight: 800;
      color: #1e1b4b;
      padding: 3px 8px;
      line-height: 1.1;
    }

    .meta-right {
      text-align: right;
      font-size: 7.8pt;
      color: #334155;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 2px;
    }

    .info-grid {
      display: grid;
      grid-template-columns: 1.45fr 1.25fr 1.1fr 1.1fr;
      gap: 8px;
      margin-bottom: 9px;
    }

    .info-card {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      padding: 6px 9px;
      background: #f8fafc;
      font-size: 7.9pt;
      line-height: 1.4;
    }

    .info-card-title {
      font-size: 6.8pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: #6d28d9;
      margin-bottom: 2px;
    }

    .info-line strong {
      color: #0f172a;
    }

    table.romaneio {
      width: 100%;
      border-collapse: collapse;
      font-size: 7.8pt;
    }

    table.romaneio thead {
      display: table-header-group;
    }

    table.romaneio th {
      background: #1e293b;
      color: #ffffff;
      font-weight: 700;
      text-align: left;
      padding: 5.5px 6px;
      border: 1px solid #1e293b;
      font-size: 7.4pt;
      text-transform: uppercase;
      letter-spacing: 0.3px;
    }

    table.romaneio td {
      border: 1px solid #cbd5e1;
      padding: 5px 6px;
      vertical-align: top;
      line-height: 1.28;
    }

    table.romaneio tbody tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }

    table.romaneio tbody tr:nth-child(even) {
      background: #fafafa;
    }

    table.romaneio tbody tr.row-entregue {
      background: #f0fdf4;
    }

    table.romaneio tbody tr.row-parada-almoco {
      background: #fffdf5 !important;
    }

    table.romaneio tbody tr.row-parada-almoco td {
      padding: 4px 6px;
      border-top: 1px solid #ecdca6;
      border-bottom: 1px solid #ecdca6;
      vertical-align: middle;
    }

    table.romaneio tbody tr.row-parada-almoco td:first-child {
      border-left: 2.5px solid #d97706;
    }

    .seq-almoco {
      display: inline-block;
      padding: 1px 5px;
      border-radius: 3px;
      background: #fef3c7;
      color: #92400e;
      font-weight: 700;
      font-size: 7pt;
    }

    .parada-texto {
      color: #78350f;
      font-size: 7.4pt;
    }

    .parada-sep {
      margin: 0 4px;
      color: #b45309;
    }

    .parada-sub {
      margin-left: 6px;
      color: #64748b;
      font-size: 6.9pt;
    }

    .parada-hora {
      font-weight: 700;
      color: #92400e;
      font-size: 7.1pt;
      white-space: nowrap;
    }

    .parada-reg {
      font-size: 6.9pt;
      color: #64748b;
      text-align: right;
      white-space: nowrap;
    }

    table.romaneio tbody tr.row-parada-expediente {
      background: #f8fafc !important;
    }

    table.romaneio tbody tr.row-parada-expediente td {
      padding: 4.5px 6px;
      border-top: 1px solid #94a3b8;
      border-bottom: 1px solid #94a3b8;
      vertical-align: middle;
    }

    .exp-texto {
      color: #334155;
      font-size: 7.4pt;
    }

    .exp-hora {
      font-weight: 700;
      color: #334155;
      font-size: 7.3pt;
      white-space: nowrap;
    }

    table.romaneio tbody tr.row-retorno-base {
      background: #f8fafc !important;
    }

    table.romaneio tbody tr.row-retorno-base td {
      padding: 5px 6px;
      border-top: 1.5px solid #cbd5e1;
      vertical-align: middle;
    }

    .ret-texto {
      color: #1e293b;
      font-size: 7.5pt;
    }

    .ret-hora {
      font-weight: 700;
      color: #0f766e;
      font-size: 7.4pt;
      white-space: nowrap;
    }

    .eta-dia {
      font-size: 6.6pt;
      color: #6d28d9;
      font-weight: 700;
      margin-top: 1px;
    }

    .col-seq { width: 36px; text-align: center; vertical-align: middle !important; }
    .col-ped { width: 68px; }
    .col-cli { width: 170px; }
    .col-end { width: auto; }
    .col-eta { width: 58px; text-align: center; }
    .col-val { width: 108px; text-align: right; }
    .col-conf { width: 178px; }

    .seq-badge {
      display: inline-block;
      min-width: 22px;
      height: 22px;
      line-height: 22px;
      border-radius: 50%;
      background: #ede9fe;
      color: #4c1d95;
      border: 1px solid #c4b5fd;
      font-weight: 800;
      font-size: 8.5pt;
      text-align: center;
    }

    .seq-orig {
      font-size: 6.5pt;
      color: #64748b;
      margin-top: 2px;
    }

    .ped-num {
      font-weight: 800;
      color: #0f172a;
      font-size: 8.2pt;
    }

    .cli-nome {
      font-weight: 700;
      color: #0f172a;
      font-size: 7.9pt;
    }

    .sub-line {
      font-size: 6.9pt;
      color: #475569;
      margin-top: 1px;
    }

    .tag-janela {
      display: inline-block;
      margin-top: 2px;
      padding: 1px 5px;
      border-radius: 3px;
      background: #fef3c7;
      color: #92400e;
      font-size: 6.7pt;
      font-weight: 700;
    }

    .end-main {
      font-weight: 600;
      color: #111827;
      font-size: 7.9pt;
    }

    .end-sub {
      font-size: 7.1pt;
      color: #334155;
      margin-top: 1px;
    }

    .end-obs {
      font-size: 7pt;
      color: #5b21b6;
      background: #faf5ff;
      border-left: 2px solid #a855f7;
      padding: 1.5px 5px;
      margin-top: 3px;
    }

    .eta-hora {
      font-weight: 700;
      color: #0f766e;
      font-size: 8.2pt;
    }

    .val-num {
      font-weight: 800;
      color: #0f172a;
      font-size: 8.2pt;
      white-space: nowrap;
    }

    .val-pagto {
      font-size: 6.9pt;
      color: #475569;
      margin-top: 2px;
      word-break: break-word;
    }

    .checks-row {
      display: flex;
      justify-content: space-between;
      font-size: 7pt;
      color: #334155;
      margin-bottom: 10px;
    }

    .ass-line {
      font-size: 6.8pt;
      color: #64748b;
      white-space: nowrap;
    }

    .status-ok {
      font-weight: 800;
      font-size: 7.4pt;
      color: #15803d;
    }

    .closing-block {
      margin-top: 11px;
      page-break-inside: avoid;
      break-inside: avoid;
    }

    .closing-grid {
      display: grid;
      grid-template-columns: 1.15fr 1fr;
      gap: 12px;
      align-items: stretch;
    }

    .summary-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      overflow: hidden;
    }

    .summary-title {
      background: #f1f5f9;
      color: #1e293b;
      font-size: 7.4pt;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      padding: 5px 8px;
      border-bottom: 1px solid #cbd5e1;
    }

    table.resumo {
      width: 100%;
      border-collapse: collapse;
      font-size: 7.7pt;
    }

    table.resumo th, table.resumo td {
      padding: 4px 8px;
      border-bottom: 1px solid #e2e8f0;
    }

    table.resumo th {
      background: #f8fafc;
      color: #475569;
      font-size: 7pt;
      text-transform: uppercase;
      text-align: left;
    }

    table.resumo td.num, table.resumo th.num {
      text-align: center;
      width: 60px;
    }

    table.resumo td.num-right, table.resumo th.num-right {
      text-align: right;
      width: 110px;
      font-weight: 600;
    }

    table.resumo tr.total-row td {
      background: #ede9fe;
      font-weight: 800;
      color: #1e1b4b;
      border-top: 1.5px solid #7c22e8;
      border-bottom: none;
    }

    tr.row-nao-entregue td {
      background: #fef2f2;
    }

    .status-fail {
      color: #b91c1c;
      font-weight: 800;
      font-size: 7.6pt;
    }

    .obs-box {
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      display: flex;
      flex-direction: column;
    }

    .obs-lines {
      padding: 8px 10px;
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 14px;
    }

    .obs-lines div {
      border-bottom: 1px dashed #cbd5e1;
      height: 12px;
    }

    .signatures {
      margin-top: 18px;
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 24px;
      font-size: 7.8pt;
      text-align: center;
    }

    .sig-line {
      border-top: 1px solid #334155;
      padding-top: 4px;
      color: #1e293b;
      font-weight: 700;
    }

    .sig-sub {
      font-size: 7pt;
      color: #64748b;
      margin-top: 1px;
    }

    .footer-note {
      margin-top: 10px;
      padding-top: 4px;
      border-top: 1px solid #e2e8f0;
      display: flex;
      justify-content: space-between;
      font-size: 7pt;
      color: #64748b;
    }
  </style>
</head>
<body>
  <div class="accent-bar"></div>

  <div class="header">
    <div class="header-left">
      <h1>${esc(nomeEmpresa)}</h1>
      <div class="header-sub">
        <strong>ROMANEIO DE ENTREGAS</strong> • MagicRoute
        ${localSaida && localSaida !== nomeEmpresa ? ` • Saída: ${esc(localSaida)}` : ''}
      </div>
      ${descricaoLote ? `<div class="header-desc">${esc(descricaoLote)}</div>` : ''}
    </div>
    <div class="header-right">
      <div class="meta-right">
        <div><strong>Data da Rota:</strong> ${esc(dataLoteBR)}</div>
        <div><strong>Situação:</strong> ${esc(situacao)} (${qtdEntregues} entr.${qtdNaoEntregues > 0 ? ` • ${qtdNaoEntregues} não entr.` : ''}${qtdPendentes > 0 ? ` • ${qtdPendentes} pend.` : ''})</div>
        <div><strong>Emissão:</strong> ${esc(emissaoStr)}</div>
      </div>
      <div class="lote-box">
        <div class="lote-box-top">Carga / Lote</div>
        <div class="lote-box-num">#${esc(dados.idLote)}</div>
      </div>
    </div>
  </div>

  <div class="info-grid">
    <div class="info-card">
      <div class="info-card-title">Motorista &amp; Veículo</div>
      <div class="info-line"><strong>Motorista:</strong> ${esc(motoristaNome)}</div>
      <div class="info-line"><strong>Veículo:</strong> ${esc(veiculoNome)}${placa ? ` (${esc(placa)})` : ''}</div>
    </div>
    <div class="info-card">
      <div class="info-card-title">Totais da Carga</div>
      <div class="info-line"><strong>Entregas:</strong> ${entregas.length} (${qtdEntregues} entr. • ${qtdNaoEntregues} não entr. • ${qtdPendentes} pend.)</div>
      <div class="info-line">
        <strong>Previsto:</strong> ${esc(fmtMoeda(valorTotal))} • <strong>Entregue:</strong> ${esc(fmtMoeda(valorEntregue))}${valorNaoEntregue > 0 ? ` • <strong>Não Entr.:</strong> ${esc(fmtMoeda(valorNaoEntregue))}` : ''}
      </div>
      <div class="info-line">
        <strong>Previsão:</strong> ${horaSaida ? esc(horaSaida) : '—'}${horaRetorno ? ` → ${esc(horaRetorno)}` : ''}
        ${kmTotal > 0 ? ` • <strong>Dist.:</strong> ${kmTotal.toFixed(1).replace('.', ',')} km` : ''}
      </div>
    </div>
    <div class="info-card">
      <div class="info-card-title">Controle de Saída</div>
      <div class="info-line"><strong>KM Saída:</strong> __________________</div>
      <div class="info-line"><strong>Hora Saída:</strong> ________________</div>
    </div>
    <div class="info-card">
      <div class="info-card-title">Controle de Retorno</div>
      <div class="info-line"><strong>KM Chegada:</strong> _______________</div>
      <div class="info-line"><strong>Hora Chegada:</strong> _____________</div>
    </div>
  </div>

  <table class="romaneio">
    <thead>
      <tr>
        <th style="text-align:center;">Seq</th>
        <th>Pedido / NF</th>
        <th>Cliente / Recebedor</th>
        <th>Endereço de Entrega &amp; Observações</th>
        <th style="text-align:center;">Prev.</th>
        <th style="text-align:right;">Valor / Pagto</th>
        <th>Conferência &amp; Recebimento</th>
      </tr>
    </thead>
    <tbody>
      ${linhasEntregas || '<tr><td colspan="7" style="text-align:center; padding:16px;">Nenhuma entrega neste lote.</td></tr>'}
    </tbody>
  </table>

  <div class="closing-block">
    <div class="closing-grid">
      <div class="summary-box">
        <div class="summary-title">Resumo Financeiro por Forma de Pagamento</div>
        <table class="resumo">
          <thead>
            <tr>
              <th>Condição / Forma de Pagamento</th>
              <th class="num">Pedidos</th>
              <th class="num-right">Valor Total</th>
            </tr>
          </thead>
          <tbody>
            ${linhasResumoPagto}
            <tr class="total-row">
              <td>PREVISTO TOTAL DA CARGA</td>
              <td class="num">${entregas.length}</td>
              <td class="num-right">${esc(fmtMoeda(valorTotal))}</td>
            </tr>
            <tr>
              <td>Entregue</td>
              <td class="num">${qtdEntregues}</td>
              <td class="num-right" style="color:#15803d;">${esc(fmtMoeda(valorEntregue))}</td>
            </tr>
            <tr>
              <td>Não Entregue</td>
              <td class="num">${qtdNaoEntregues}</td>
              <td class="num-right" style="color:${qtdNaoEntregues > 0 ? '#b91c1c' : '#475569'};">${esc(fmtMoeda(valorNaoEntregue))}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="obs-box">
        <div class="summary-title">Ocorrências / Anotações da Viagem</div>
        <div class="obs-lines">
          <div></div>
          <div></div>
          <div></div>
          <div></div>
        </div>
      </div>
    </div>

    <div class="signatures">
      <div>
        <div class="sig-line">Motorista</div>
        <div class="sig-sub">${esc(motoristaNome)}</div>
      </div>
      <div>
        <div class="sig-line">Expedição / Conferência de Carga</div>
        <div class="sig-sub">Nome / Visto na Saída</div>
      </div>
      <div>
        <div class="sig-line">Financeiro / Acerto de Retorno</div>
        <div class="sig-sub">Conferência de Valores e Canhotos</div>
      </div>
    </div>

    <div class="footer-note">
      <span>MagicRoute • StartApp — Gestão e Roteirização de Entregas</span>
      <span>Carga #${esc(dados.idLote)} • ${entregas.length} entregas • Total: ${esc(fmtMoeda(valorTotal))}</span>
    </div>
  </div>
</body>
</html>`;
}

export function imprimirRomaneioLote(dados: DadosRomaneioImpressao): void {
  const html = gerarHtmlRomaneio(dados);

  // Usa iframe oculto dedicado para nunca ser bloqueado por pop-up blocker
  // e manter paginação A4 paisagem 100% limpa sem interferência da interface do app.
  const existing = document.getElementById('magicroute-print-frame');
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'magicroute-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    alert('Não foi possível preparar a impressão. Tente novamente.');
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  const triggerPrint = () => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => {
        iframe.remove();
      }, 2000);
    }
  };

  setTimeout(triggerPrint, 250);
}
