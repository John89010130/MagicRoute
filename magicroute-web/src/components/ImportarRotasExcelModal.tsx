import { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import {
  FileSpreadsheet,
  Upload,
  X,
  CheckCircle2,
  AlertCircle,
  Download,
  ChevronDown,
  ChevronUp,
  Truck,
  Package,
  Calendar
} from 'lucide-react';
import { importarRotasExcel, listarLocais } from '../services/api';

export interface EntregaImportada {
  NumeroPedido: string;
  NrNotaFiscal: string;
  SequenciaOriginal: number;
  DataPedido: string;
  DataEntrega: string;
  NomeCliente: string;
  NomeRecebimento: string;
  TelefoneContato: string;
  EnderecoEntrega: string;
  Bairro: string;
  Cidade: string;
  UFEntrega: string;
  CEP: string;
  TipoPagamento: string;
  ValorRecebido: number;
  Observacoes: string;
  LatitudeEntrega: string;
  LongitudeEntrega: string;
  HoraRecebimentoInicio1: string;
  HoraRecebimentoFim1: string;
  HoraRecebimentoInicio2: string;
  HoraRecebimentoFim2: string;
}

export interface RotaImportada {
  NumeroCarga: number;
  DataCargaISO: string;
  DataOrigemLabel: string;
  DescricaoCarga: string;
  CodigoMotorista: number;
  NomeMotorista: string;
  CodigoVeiculo: number;
  NomeVeiculo: string;
  PlacaVeiculo: string;
  HoraSaidaPrevista: string;
  CodigoLocalSaida: number;
  CodigoLocalChegada: number;
  Entregas: EntregaImportada[];
}

interface Props {
  idEmpresa: string;
  usuarioNome: string;
  codigoUsuario: number;
  onClose: () => void;
  onImported: (datasImportadas: string[], unicoIdLote?: number) => void;
}

function normalizeKey(str: string): string {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

function cellToString(val: any): string {
  if (val === undefined || val === null) return '';
  if (val instanceof Date && !isNaN(val.getTime())) {
    const dd = String(val.getUTCDate()).padStart(2, '0');
    const mm = String(val.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = val.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
  }
  return String(val).trim();
}

function parseDataToISO(raw: any): string {
  if (raw === undefined || raw === null || String(raw).trim() === '') return '';
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const yyyy = raw.getUTCFullYear();
    const mm = String(raw.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(raw.getUTCDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  }
  const s = String(raw).trim();
  const mBr = s.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (mBr) {
    return `${mBr[3]}-${mBr[2].padStart(2, '0')}-${mBr[1].padStart(2, '0')}`;
  }
  const mIso = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mIso) {
    return `${mIso[1]}-${mIso[2].padStart(2, '0')}-${mIso[3].padStart(2, '0')}`;
  }
  const num = Number(s);
  if (!isNaN(num) && num > 25000 && num < 80000) {
    const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(num) * 86400000);
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`;
  }
  return '';
}

function isoToBr(iso: string): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

function parseNumeroBR(raw: any): number {
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  const s = String(raw || '').trim().replace(/[R$\s]/g, '');
  if (!s) return 0;
  // Trata "1.234,56" e "1234.56"
  if (s.includes(',') && s.includes('.')) {
    return parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (s.includes(',')) {
    return parseFloat(s.replace(',', '.')) || 0;
  }
  return parseFloat(s) || 0;
}

function getTodayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function ImportarRotasExcelModal({
  idEmpresa,
  usuarioNome,
  codigoUsuario,
  onClose,
  onImported,
}: Props) {
  const [locais, setLocais] = useState<any[]>([]);
  const [localPadrao, setLocalPadrao] = useState<number>(1);
  const [fileName, setFileName] = useState<string>('');
  const [rotasParsed, setRotasParsed] = useState<RotaImportada[]>([]);
  const [erros, setErros] = useState<string[]>([]);
  const [removerAusentes, setRemoverAusentes] = useState<boolean>(false);
  const [expandedCarga, setExpandedCarga] = useState<number | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [resultado, setResultado] = useState<any | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await listarLocais(idEmpresa);
        const ativos = Array.isArray(data) ? data.filter((l: any) => l.Ativo !== false) : [];
        setLocais(ativos);
        if (ativos.length > 0) {
          setLocalPadrao(Number(ativos[0].CodigoLocal) || 1);
        }
      } catch (err) {
        console.error('Erro ao carregar locais para importação:', err);
      }
    })();
  }, [idEmpresa]);

  const baixarModelo = () => {
    const headers = [
      'NumeroCarga', 'DataCarga', 'DescricaoCarga',
      'CodigoMotorista', 'NomeMotorista', 'CodigoVeiculo', 'NomeVeiculo', 'PlacaVeiculo',
      'HoraSaidaPrevista', 'CodigoLocalSaida', 'CodigoLocalChegada',
      'NumeroPedido', 'NrNotaFiscal', 'SequenciaOriginal', 'DataPedido', 'DataEntrega',
      'NomeCliente', 'NomeRecebimento', 'TelefoneContato',
      'EnderecoEntrega', 'Bairro', 'Cidade', 'UFEntrega', 'CEP',
      'TipoPagamento', 'ValorRecebido', 'Observacoes',
      'LatitudeEntrega', 'LongitudeEntrega',
      'HoraRecebimentoInicio1', 'HoraRecebimentoFim1', 'HoraRecebimentoInicio2', 'HoraRecebimentoFim2'
    ];
    const sample = [
      1535, isoToBr(getTodayISO()), 'ROTA EXEMPLO',
      6, 'SEBASTIÃO', 5, 'FORD 816', 'OIZ2E29',
      '07:00', localPadrao, localPadrao,
      '477694', '477694', 1, isoToBr(getTodayISO()), isoToBr(getTodayISO()),
      'CLIENTE EXEMPLO LTDA', 'JOÃO', '(74) 99999-0000',
      'AV PRINCIPAL, 100', 'CENTRO', 'JUAZEIRO', 'BA', '48900000',
      'A RECEBER PIX', 1250.50, 'Ref: Próximo à praça',
      '', '', '', '', '', ''
    ];
    const ws = XLSX.utils.aoa_to_sheet([headers, sample]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Cargas');
    XLSX.writeFile(wb, 'modelo_importacao_rotas_magicroute.xlsx');
  };

  const processarLinhas = (rawRows: any[][]) => {
    setResultado(null);
    const parseErrors: string[] = [];

    // 1. Auto-detectar linha de cabeçalho nas primeiras 25 linhas (suporta cabeçalho do CADREL na linha 4)
    let headerRowIndex = -1;
    for (let i = 0; i < Math.min(25, rawRows.length); i++) {
      const normalized = (rawRows[i] || []).map((c) => normalizeKey(cellToString(c)));
      const temCarga = normalized.some((h) => ['numerocarga', 'idlote', 'nrcarga', 'carga', 'nrlancto'].includes(h));
      const temPedido = normalized.some((h) => ['numeropedido', 'nrpedido', 'pedido'].includes(h));
      if (temCarga && temPedido) {
        headerRowIndex = i;
        break;
      }
    }

    if (headerRowIndex === -1) {
      setRotasParsed([]);
      setErros([
        'Não foi possível localizar o cabeçalho da planilha. Certifique-se de que existem as colunas obrigatórias "NumeroCarga" e "NumeroPedido" (exportação padrão CADREL / MagicRoute).'
      ]);
      return;
    }

    const headerCells = (rawRows[headerRowIndex] || []).map((c) => normalizeKey(cellToString(c)));
    const findCol = (...aliases: string[]) => {
      for (const a of aliases) {
        const idx = headerCells.indexOf(normalizeKey(a));
        if (idx !== -1) return idx;
      }
      return -1;
    };

    const idxCarga = findCol('NumeroCarga', 'IDLote', 'NrCarga', 'Carga', 'NrLancto');
    const idxDataCarga = findCol('DataCarga', 'DataLote');
    const idxDescCarga = findCol('DescricaoCarga', 'Descricao', 'ObservacoesCarga');
    const idxCodMot = findCol('CodigoMotorista', 'CodMotorista');
    const idxNomeMot = findCol('NomeMotorista', 'Motorista');
    const idxCodVei = findCol('CodigoVeiculo', 'CodVeiculo');
    const idxNomeVei = findCol('NomeVeiculo', 'Veiculo');
    const idxPlaca = findCol('PlacaVeiculo', 'Placa', 'PlacaEntrega');
    const idxHoraSaida = findCol('HoraSaidaPrevista', 'HoraSaida');
    const idxLocSaida = findCol('CodigoLocalSaida', 'LocalSaida');
    const idxLocCheg = findCol('CodigoLocalChegada', 'LocalChegada');

    const idxPedido = findCol('NumeroPedido', 'NrPedido', 'Pedido');
    const idxNF = findCol('NrNotaFiscal', 'NrNFSaida', 'NotaFiscal');
    const idxSeq = findCol('SequenciaOriginal', 'Sequencia', 'Ordem');
    const idxDataPed = findCol('DataPedido', 'DataEmissao');
    const idxDataEnt = findCol('DataEntrega');
    const idxCliente = findCol('NomeCliente', 'RazaoSocial', 'Cliente');
    const idxReceb = findCol('NomeRecebimento', 'NomeRecebedor');
    const idxTel = findCol('TelefoneContato', 'Telefone', 'TelefoneRecebedor');
    const idxEnd = findCol('EnderecoEntrega', 'Endereco');
    const idxBairro = findCol('Bairro');
    const idxCidade = findCol('Cidade');
    const idxUF = findCol('UFEntrega', 'UF', 'Estado');
    const idxCEP = findCol('CEP', 'CEPCliente');
    const idxPagto = findCol('TipoPagamento', 'CondicaoPagto', 'FormaPagamento');
    const idxValor = findCol('ValorRecebido', 'ValorTotalNota', 'Valor');
    const idxObs = findCol('Observacoes', 'Observacao', 'PontoReferencia');
    const idxLat = findCol('LatitudeEntrega', 'Latitude');
    const idxLng = findCol('LongitudeEntrega', 'Longitude');
    const idxHIni1 = findCol('HoraRecebimentoInicio1');
    const idxHFim1 = findCol('HoraRecebimentoFim1');
    const idxHIni2 = findCol('HoraRecebimentoInicio2');
    const idxHFim2 = findCol('HoraRecebimentoFim2');

    if (idxCliente === -1) {
      setRotasParsed([]);
      setErros(['Coluna obrigatória "NomeCliente" não encontrada na planilha.']);
      return;
    }

    const rotasMap = new Map<number, RotaImportada>();

    for (let r = headerRowIndex + 1; r < rawRows.length; r++) {
      const row = rawRows[r] || [];
      if (row.every((c) => cellToString(c) === '')) continue;

      const getRaw = (idx: number) => (idx !== -1 && row[idx] !== undefined ? row[idx] : '');
      const getStr = (idx: number) => cellToString(getRaw(idx));
      const linhaExcel = r + 1;

      const cargaNum = parseInt(getStr(idxCarga).replace(/\D/g, ''), 10);
      if (!cargaNum || isNaN(cargaNum)) {
        parseErrors.push(`Linha ${linhaExcel}: NumeroCarga inválido ("${getStr(idxCarga)}").`);
        continue;
      }

      const pedido = getStr(idxPedido);
      const cliente = getStr(idxCliente);
      const endereco = getStr(idxEnd);
      const latStr = getStr(idxLat).replace(',', '.');
      const lngStr = getStr(idxLng).replace(',', '.');
      const hasCoords =
        latStr !== '' && lngStr !== '' && !isNaN(Number(latStr)) && !isNaN(Number(lngStr)) && Number(latStr) !== 0 && Number(lngStr) !== 0;

      if (!pedido) {
        parseErrors.push(`Linha ${linhaExcel} (Carga #${cargaNum}): NumeroPedido vazio.`);
        continue;
      }
      if (!cliente) {
        parseErrors.push(`Linha ${linhaExcel} (Pedido ${pedido}): NomeCliente vazio.`);
        continue;
      }
      if (!endereco && !hasCoords) {
        parseErrors.push(`Linha ${linhaExcel} (Pedido ${pedido}): informe EnderecoEntrega ou Latitude/Longitude.`);
        continue;
      }

      if (!rotasMap.has(cargaNum)) {
        const descCarga = getStr(idxDescCarga);
        const dataColISO = parseDataToISO(getRaw(idxDataCarga));
        const matchDesc = descCarga.match(/(\d{2})\/(\d{2})\/(\d{4})/);
        const dataDescISO = matchDesc ? `${matchDesc[3]}-${matchDesc[2]}-${matchDesc[1]}` : '';

        // Prioriza data explícita na descrição da rota (ex: "ROTA-CASA NOVA 18/12/2026") quando existir,
        // senão usa DataCarga do ERP — sempre editável pelo usuário antes de importar!
        const dataFinalISO = dataDescISO || dataColISO || getTodayISO();
        const dataOrigemLabel = dataDescISO && dataDescISO !== dataColISO
          ? `Data lida da descrição (${isoToBr(dataDescISO)}) — ERP: ${isoToBr(dataColISO || dataFinalISO)}`
          : `Data do ERP (${isoToBr(dataFinalISO)})`;

        const locS = parseInt(getStr(idxLocSaida), 10) || localPadrao;
        const locC = parseInt(getStr(idxLocCheg), 10) || locS;

        rotasMap.set(cargaNum, {
          NumeroCarga: cargaNum,
          DataCargaISO: dataFinalISO,
          DataOrigemLabel: dataOrigemLabel,
          DescricaoCarga: descCarga,
          CodigoMotorista: parseInt(getStr(idxCodMot), 10) || 0,
          NomeMotorista: getStr(idxNomeMot),
          CodigoVeiculo: parseInt(getStr(idxCodVei), 10) || 0,
          NomeVeiculo: getStr(idxNomeVei),
          PlacaVeiculo: getStr(idxPlaca),
          HoraSaidaPrevista: getStr(idxHoraSaida) || '07:00',
          CodigoLocalSaida: locS,
          CodigoLocalChegada: locC,
          Entregas: [],
        });
      }

      const rotaAtual = rotasMap.get(cargaNum)!;
      const rawNf = getStr(idxNF);
      const nfFinal = !rawNf || rawNf === '0' || rawNf === '999999' ? pedido : rawNf;
      const seqNum = parseInt(getStr(idxSeq), 10) || rotaAtual.Entregas.length + 1;
      const dataPedISO = parseDataToISO(getRaw(idxDataPed));
      const dataEntISO = parseDataToISO(getRaw(idxDataEnt));

      rotaAtual.Entregas.push({
        NumeroPedido: pedido,
        NrNotaFiscal: nfFinal,
        SequenciaOriginal: seqNum,
        DataPedido: dataPedISO ? isoToBr(dataPedISO) : isoToBr(rotaAtual.DataCargaISO),
        DataEntrega: dataEntISO ? isoToBr(dataEntISO) : isoToBr(rotaAtual.DataCargaISO),
        NomeCliente: cliente,
        NomeRecebimento: getStr(idxReceb),
        TelefoneContato: getStr(idxTel),
        EnderecoEntrega: endereco,
        Bairro: getStr(idxBairro),
        Cidade: getStr(idxCidade),
        UFEntrega: getStr(idxUF),
        CEP: getStr(idxCEP).replace(/\D/g, ''),
        TipoPagamento: getStr(idxPagto) || 'A Faturar',
        ValorRecebido: parseNumeroBR(getRaw(idxValor)),
        Observacoes: getStr(idxObs),
        LatitudeEntrega: hasCoords ? latStr : '',
        LongitudeEntrega: hasCoords ? lngStr : '',
        HoraRecebimentoInicio1: getStr(idxHIni1),
        HoraRecebimentoFim1: getStr(idxHFim1),
        HoraRecebimentoInicio2: getStr(idxHIni2),
        HoraRecebimentoFim2: getStr(idxHFim2),
      });
    }

    const listaRotas = Array.from(rotasMap.values());
    setRotasParsed(listaRotas);
    setErros(parseErrors);
    if (listaRotas.length === 1) {
      setExpandedCarga(listaRotas[0].NumeroCarga);
    } else {
      setExpandedCarga(null);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);

    const reader = new FileReader();
    if (file.name.toLowerCase().endsWith('.csv')) {
      // Parser CSV robusto via XLSX: suporta vírgulas/quebras dentro de aspas e detecta UTF-8 vs Windows-1252 (acentos do Excel BR)
      reader.onload = (ev) => {
        const buf = new Uint8Array(ev.target?.result as ArrayBuffer);
        let text = new TextDecoder('utf-8', { fatal: false }).decode(buf);
        if (text.includes('\uFFFD')) {
          text = new TextDecoder('windows-1252').decode(buf);
        }
        const wb = XLSX.read(text, { type: 'string', raw: false });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
        processarLinhas(rows);
      };
      reader.readAsArrayBuffer(file);
    } else {
      reader.onload = (ev) => {
        const data = new Uint8Array(ev.target?.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array', cellDates: false });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
        processarLinhas(rows);
      };
      reader.readAsArrayBuffer(file);
    }
  };

  const atualizarCampoRota = (numeroCarga: number, patch: Partial<RotaImportada>) => {
    setRotasParsed((prev) =>
      prev.map((r) => {
        if (r.NumeroCarga !== numeroCarga) return r;
        const next = { ...r, ...patch };
        if (patch.DataCargaISO) {
          const br = isoToBr(patch.DataCargaISO);
          next.Entregas = next.Entregas.map((ent) => ({ ...ent, DataEntrega: br }));
        }
        return next;
      })
    );
  };

  const handleConfirmar = async () => {
    if (rotasParsed.length === 0) return;
    setLoading(true);
    setErros([]);
    try {
      const payloadRotas = rotasParsed.map((r) => ({
        NumeroCarga: r.NumeroCarga,
        DataCarga: r.DataCargaISO,
        DescricaoCarga: r.DescricaoCarga,
        CodigoMotorista: r.CodigoMotorista,
        NomeMotorista: r.NomeMotorista,
        CodigoVeiculo: r.CodigoVeiculo,
        NomeVeiculo: r.NomeVeiculo,
        PlacaVeiculo: r.PlacaVeiculo,
        HoraSaidaPrevista: r.HoraSaidaPrevista,
        CodigoLocalSaida: r.CodigoLocalSaida,
        CodigoLocalChegada: r.CodigoLocalChegada,
        Entregas: r.Entregas,
      }));

      const res = await importarRotasExcel({
        IdEmpresa: Number(idEmpresa),
        UsuarioNome: usuarioNome,
        CodigoUsuario: codigoUsuario,
        RemoverAusentes: removerAusentes,
        Rotas: payloadRotas,
      });

      if (res && res.sucesso) {
        setResultado(res);
      } else {
        setErros([res?.erro || 'Erro desconhecido ao importar planilha.']);
      }
    } catch (err: any) {
      setErros(['Erro de comunicação com o servidor: ' + (err?.message || String(err))]);
    } finally {
      setLoading(false);
    }
  };

  const totalEntregas = rotasParsed.reduce((acc, r) => acc + r.Entregas.length, 0);

  return (
    <div style={{
      position: 'fixed',
      top: 0, left: 0, right: 0, bottom: 0,
      background: 'rgba(15, 23, 42, 0.65)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      zIndex: 250,
      padding: '20px',
    }}>
      <div style={{
        background: '#ffffff',
        borderRadius: '18px',
        width: '100%',
        maxWidth: '920px',
        maxHeight: '90vh',
        display: 'flex',
        flexDirection: 'column',
        boxShadow: '0 25px 60px rgba(0,0,0,0.25)',
        overflow: 'hidden',
        fontFamily: "'Outfit', sans-serif",
      }}>
        {/* Header */}
        <div style={{
          padding: '20px 24px',
          borderBottom: '1px solid #f1f5f9',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          background: 'linear-gradient(135deg, #faf5ff 0%, #ffffff 100%)',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{
              width: '40px', height: '40px', borderRadius: '10px',
              background: '#f3e8ff', color: '#7c22e8',
              display: 'flex', alignItems: 'center', justifyContent: 'center'
            }}>
              <FileSpreadsheet size={22} />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: 700, color: '#1e293b' }}>
                Importar Rotas via Excel (ERP)
              </h3>
              <p style={{ margin: '2px 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                Cria novas rotas ou atualiza cargas já existentes preservando entregas em andamento.
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              if (resultado) {
                const datas = (resultado.resumo || []).map((r: any) => r.dataLote).filter(Boolean);
                onImported(datas);
              } else {
                onClose();
              }
            }}
            style={{ background: 'transparent', border: 'none', color: '#64748b', cursor: 'pointer', padding: '6px' }}
          >
            <X size={20} />
          </button>
        </div>

        {/* Corpo com rolagem */}
        <div style={{ padding: '20px 24px', overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {resultado ? (
            /* Tela de sucesso */
            <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', padding: '12px 0' }}>
              <div style={{
                background: '#ecfdf5',
                border: '1px solid #a7f3d0',
                borderRadius: '12px',
                padding: '16px 20px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
              }}>
                <CheckCircle2 size={28} color="#059669" />
                <div>
                  <h4 style={{ margin: 0, color: '#065f46', fontSize: '1rem' }}>
                    {resultado.mensagem}
                  </h4>
                  <p style={{ margin: '4px 0 0', color: '#047857', fontSize: '0.82rem' }}>
                    Ao abrir a rota, os endereços sem coordenadas serão geocodificados automaticamente no mapa.
                  </p>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {(resultado.resumo || []).map((item: any) => (
                  <div key={item.idLote} style={{
                    border: '1px solid #e2e8f0',
                    borderRadius: '10px',
                    padding: '14px 16px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px',
                  }}>
                    <div>
                      <span style={{
                        display: 'inline-block',
                        padding: '2px 10px',
                        borderRadius: '999px',
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        marginRight: '8px',
                        background: item.acao === 'criada' ? '#ede9fe' : '#e0f2fe',
                        color: item.acao === 'criada' ? '#6d28d9' : '#0369a1',
                      }}>
                        {item.acao === 'criada' ? 'ROTA CRIADA' : 'ROTA ATUALIZADA'}
                      </span>
                      <strong style={{ color: '#1e293b', fontSize: '0.95rem' }}>Carga #{item.idLote}</strong>
                      <span style={{ color: '#64748b', fontSize: '0.82rem', marginLeft: '8px' }}>
                        ({isoToBr(item.dataLote)})
                      </span>
                      <p style={{ margin: '6px 0 0', fontSize: '0.82rem', color: '#475569' }}>
                        {item.entregasInseridas} inserida(s) • {item.entregasAtualizadas} atualizada(s)
                        {item.entregasPreservadas > 0 ? ` • ${item.entregasPreservadas} preservada(s) (em rota/entregue)` : ''}
                        {item.entregasRemovidas > 0 ? ` • ${item.entregasRemovidas} removida(s)` : ''}
                      </p>
                      {item.aviso && (
                        <p style={{ margin: '6px 0 0', fontSize: '0.8rem', color: '#b45309', background: '#fffbeb', border: '1px solid #fde68a', padding: '6px 10px', borderRadius: '8px', fontWeight: 600 }}>
                          ⚠️ {item.aviso}
                        </p>
                      )}
                      {item.motoristaCadastrado && (
                        <p style={{ margin: '6px 0 0', fontSize: '0.8rem', color: '#4338ca', background: '#eef2ff', border: '1px solid #c7d2fe', padding: '6px 10px', borderRadius: '8px' }}>
                          👤 Novo motorista cadastrado automaticamente: <strong>{item.motoristaNome}</strong> (Cód. {item.motoristaCodigo})
                          {item.motoristaSenhaTemporaria ? (
                            <> • Senha inicial: <strong style={{ fontFamily: 'monospace' }}>{item.motoristaSenhaTemporaria}</strong> (anote ou altere em Usuários)</>
                          ) : null}
                        </p>
                      )}
                      {item.veiculoCadastrado && (
                        <p style={{ margin: '4px 0 0', fontSize: '0.78rem', color: '#0369a1' }}>
                          🚚 Novo veículo cadastrado automaticamente na frota.
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Área de upload + botão baixar modelo */}
              <div style={{ display: 'flex', gap: '12px', alignItems: 'stretch', flexWrap: 'wrap' }}>
                <label style={{
                  flex: 1,
                  minWidth: '280px',
                  border: '2px dashed #c4b5fd',
                  borderRadius: '12px',
                  padding: '18px 20px',
                  background: '#faf5ff',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '14px',
                  cursor: 'pointer',
                }}>
                  <Upload size={24} color="#7c22e8" />
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, color: '#4c1d95', fontSize: '0.92rem' }}>
                      {fileName ? `Arquivo selecionado: ${fileName}` : 'Clique para selecionar o Excel (.xlsx / .xls / .csv)'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: '#6b7280', marginTop: '2px' }}>
                      Compatível diretamente com o Excel exportado pelo CADREL (cabeçalho detectado automaticamente).
                    </div>
                  </div>
                  <input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileChange}
                    style={{ display: 'none' }}
                  />
                </label>

                <button
                  type="button"
                  onClick={baixarModelo}
                  style={{
                    padding: '12px 16px',
                    borderRadius: '12px',
                    border: '1.5px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#475569',
                    fontWeight: 600,
                    fontSize: '0.82rem',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <Download size={16} /> Baixar Modelo
                </button>
              </div>

              {/* Erros */}
              {erros.length > 0 && (
                <div style={{
                  background: '#fef2f2',
                  border: '1px solid #fecaca',
                  borderRadius: '10px',
                  padding: '12px 16px',
                  color: '#991b1b',
                  fontSize: '0.82rem',
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, marginBottom: '4px' }}>
                    <AlertCircle size={16} /> Avisos / Erros encontrados ({erros.length})
                  </div>
                  <ul style={{ margin: '4px 0 0', paddingLeft: '18px', maxHeight: '160px', overflowY: 'auto' }}>
                    {erros.map((err, i) => <li key={i}>{err}</li>)}
                  </ul>
                </div>
              )}

              {/* Cards das Cargas Detectadas */}
              {rotasParsed.length > 0 && (
                <>
                  <div style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '10px',
                    padding: '10px 14px',
                    background: '#f8fafc',
                    borderRadius: '10px',
                    border: '1px solid #e2e8f0',
                  }}>
                    <div style={{ fontSize: '0.85rem', fontWeight: 700, color: '#334155' }}>
                      {rotasParsed.length} carga(s) detectada(s) • {totalEntregas} entrega(s) no total
                    </div>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.8rem', color: '#475569', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={removerAusentes}
                        onChange={(e) => setRemoverAusentes(e.target.checked)}
                      />
                      Ao atualizar rota existente, remover pedidos pendentes que não estão neste Excel
                    </label>
                  </div>

                  {rotasParsed.map((rota) => {
                    const valorTotal = rota.Entregas.reduce((s, e) => s + (e.ValorRecebido || 0), 0);
                    const isOpen = expandedCarga === rota.NumeroCarga;
                    return (
                      <div key={rota.NumeroCarga} style={{
                        border: '1.5px solid #e2e8f0',
                        borderRadius: '12px',
                        overflow: 'hidden',
                      }}>
                        <div style={{
                          padding: '14px 16px',
                          background: '#ffffff',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '12px',
                        }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                <span style={{
                                  background: '#7c22e8', color: '#fff',
                                  padding: '3px 10px', borderRadius: '6px',
                                  fontWeight: 700, fontSize: '0.85rem'
                                }}>
                                  Carga #{rota.NumeroCarga}
                                </span>
                                {rota.DescricaoCarga && (
                                  <span style={{ fontWeight: 700, color: '#1e293b', fontSize: '0.92rem' }}>
                                    {rota.DescricaoCarga}
                                  </span>
                                )}
                              </div>
                              <div style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', marginTop: '6px', fontSize: '0.8rem', color: '#475569' }}>
                                <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                  <Truck size={14} color="#7c22e8" />
                                  {rota.NomeMotorista || `Motorista #${rota.CodigoMotorista}`}
                                  {rota.NomeVeiculo ? ` • ${rota.NomeVeiculo}` : ''}
                                  {rota.PlacaVeiculo ? ` (${rota.PlacaVeiculo})` : ''}
                                </span>
                                <span style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                                  <Package size={14} color="#0c8599" />
                                  {rota.Entregas.length} pedido(s) • R$ {valorTotal.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => setExpandedCarga(isOpen ? null : rota.NumeroCarga)}
                              style={{
                                background: '#f8fafc',
                                border: '1px solid #cbd5e1',
                                borderRadius: '8px',
                                padding: '6px 12px',
                                fontSize: '0.78rem',
                                fontWeight: 600,
                                color: '#334155',
                                cursor: 'pointer',
                                display: 'flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              {isOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                              {isOpen ? 'Ocultar pedidos' : 'Ver pedidos'}
                            </button>
                          </div>

                          {/* Controles rápidos por carga: Data, Saída e Local */}
                          <div style={{
                            display: 'grid',
                            gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
                            gap: '10px',
                            paddingTop: '10px',
                            borderTop: '1px solid #f1f5f9',
                          }}>
                            <div>
                              <label style={{ display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>
                                <Calendar size={12} /> Data da Rota
                              </label>
                              <input
                                type="date"
                                value={rota.DataCargaISO}
                                onChange={(e) => atualizarCampoRota(rota.NumeroCarga, { DataCargaISO: e.target.value })}
                                style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                              />
                              <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: '2px' }}>{rota.DataOrigemLabel}</div>
                            </div>

                            <div>
                              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>
                                Hora Saída Prevista
                              </label>
                              <input
                                type="time"
                                value={rota.HoraSaidaPrevista}
                                onChange={(e) => atualizarCampoRota(rota.NumeroCarga, { HoraSaidaPrevista: e.target.value })}
                                style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem' }}
                              />
                            </div>

                            <div>
                              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', marginBottom: '4px' }}>
                                Local de Saída / Retorno
                              </label>
                              <select
                                value={String(rota.CodigoLocalSaida)}
                                onChange={(e) => {
                                  const v = Number(e.target.value) || localPadrao;
                                  atualizarCampoRota(rota.NumeroCarga, { CodigoLocalSaida: v, CodigoLocalChegada: v });
                                }}
                                style={{ width: '100%', padding: '7px 10px', borderRadius: '8px', border: '1px solid #cbd5e1', fontSize: '0.84rem', background: '#fff' }}
                              >
                                {locais.length === 0 && <option value={rota.CodigoLocalSaida}>Local #{rota.CodigoLocalSaida}</option>}
                                {locais.map((l) => (
                                  <option key={l.CodigoLocal} value={String(l.CodigoLocal)}>
                                    {l.NomeLocal}{l.Cidade ? ` — ${l.Cidade}/${l.UF}` : ''}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        </div>

                        {isOpen && (
                          <div style={{ borderTop: '1px solid #e2e8f0', maxHeight: '240px', overflowY: 'auto', background: '#fafafa' }}>
                            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.78rem' }}>
                              <thead>
                                <tr style={{ background: '#f1f5f9', color: '#475569', textAlign: 'left' }}>
                                  <th style={{ padding: '7px 10px' }}>Seq</th>
                                  <th style={{ padding: '7px 10px' }}>Pedido</th>
                                  <th style={{ padding: '7px 10px' }}>Cliente</th>
                                  <th style={{ padding: '7px 10px' }}>Endereço / Cidade</th>
                                  <th style={{ padding: '7px 10px' }}>Pagamento</th>
                                  <th style={{ padding: '7px 10px', textAlign: 'right' }}>Valor</th>
                                </tr>
                              </thead>
                              <tbody>
                                {rota.Entregas.map((ent, idx) => (
                                  <tr key={`${ent.NumeroPedido}-${idx}`} style={{ borderTop: '1px solid #e2e8f0' }}>
                                    <td style={{ padding: '6px 10px', fontWeight: 700, color: '#6d28d9' }}>{ent.SequenciaOriginal}</td>
                                    <td style={{ padding: '6px 10px', fontWeight: 600 }}>{ent.NumeroPedido}</td>
                                    <td style={{ padding: '6px 10px' }}>{ent.NomeCliente}</td>
                                    <td style={{ padding: '6px 10px', color: '#475569' }}>
                                      {ent.EnderecoEntrega}{ent.Bairro ? `, ${ent.Bairro}` : ''}{ent.Cidade ? ` — ${ent.Cidade}/${ent.UFEntrega}` : ''}
                                    </td>
                                    <td style={{ padding: '6px 10px', color: '#475569' }}>{ent.TipoPagamento}</td>
                                    <td style={{ padding: '6px 10px', textAlign: 'right', fontWeight: 600 }}>
                                      R$ {ent.ValorRecebido.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div style={{
          padding: '16px 24px',
          borderTop: '1px solid #f1f5f9',
          display: 'flex',
          justifyContent: 'flex-end',
          gap: '10px',
          background: '#fafafa',
        }}>
          {resultado ? (
            <>
              <button
                type="button"
                onClick={() => {
                  const datas = (resultado.resumo || []).map((x: any) => x.dataLote).filter(Boolean);
                  onImported(datas);
                }}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: '1.5px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                Ver Lista de Rotas
              </button>
              {(resultado.resumo || []).length === 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const unico = resultado.resumo[0];
                    onImported([unico.dataLote], unico.idLote);
                  }}
                  style={{
                    padding: '10px 22px',
                    borderRadius: '10px',
                    border: 'none',
                    background: 'linear-gradient(135deg, #8c2cf5, #6d28d9)',
                    color: '#ffffff',
                    fontWeight: 700,
                    fontSize: '0.86rem',
                    cursor: 'pointer',
                    boxShadow: '0 4px 12px rgba(140,44,245,0.3)',
                  }}
                >
                  Abrir Carga #{resultado.resumo[0].idLote}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                disabled={loading}
                style={{
                  padding: '10px 18px',
                  borderRadius: '10px',
                  border: '1.5px solid #e2e8f0',
                  background: '#ffffff',
                  color: '#64748b',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: 'pointer',
                }}
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleConfirmar}
                disabled={loading || rotasParsed.length === 0}
                style={{
                  padding: '10px 22px',
                  borderRadius: '10px',
                  border: 'none',
                  background: loading || rotasParsed.length === 0 ? '#cbd5e1' : 'linear-gradient(135deg, #8c2cf5, #6d28d9)',
                  color: '#ffffff',
                  fontWeight: 700,
                  fontSize: '0.86rem',
                  cursor: loading || rotasParsed.length === 0 ? 'not-allowed' : 'pointer',
                  boxShadow: loading || rotasParsed.length === 0 ? 'none' : '0 4px 12px rgba(140,44,245,0.3)',
                }}
              >
                {loading
                  ? 'Importando...'
                  : `Confirmar Importação (${rotasParsed.length} ${rotasParsed.length === 1 ? 'carga' : 'cargas'} / ${totalEntregas} pedidos)`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
