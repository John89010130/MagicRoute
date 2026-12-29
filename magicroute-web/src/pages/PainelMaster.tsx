import { useEffect, useState } from 'react';
import {
  Shield,
  Building2,
  CreditCard,
  Settings,
  RefreshCw,
  Edit3,
  PlusCircle,
  CheckCircle2,
  AlertTriangle,
  Search,
  Save,
  X,
  Link2,
  FileText,
  Unlink,
} from 'lucide-react';
import {
  masterAtualizarEmpresa,
  masterBaixarDocumentoVinculo,
  masterBuscarConfig,
  masterDecidirVinculo,
  masterDesvincularEmpresa,
  masterListarEmpresas,
  masterListarPagamentos,
  masterListarPlanos,
  masterListarVinculos,
  masterSalvarConfig,
  masterSalvarPlano,
  masterVerificarPagamento,
} from '../services/api';
import { formatarCentavos, isLimitUnlimited, PlanoAssinatura, useSubscription } from '../contexts/SubscriptionContext';

interface EmpresaMaster {
  IDEmpresa: number;
  NomeEmpresa: string;
  CNPJ: string;
  CodigoPlano: string;
  NomePlano: string;
  PrecoCentavos: number;
  Status: string;
  StatusEfetivo: string;
  DataInicio: string | null;
  DataVencimento: string | null;
  CortesiaVitalicia: boolean;
  IDEmpresaTitular?: number | null;
  NomeTitular?: string | null;
  CnpjTitular?: string | null;
  CnpjsVinculadosAtivos?: number;
  ObservacoesAdmin: string;
  DiasRestantes: number | null;
  MotoristasAtivos: number;
  AdminsAtivos: number;
  Veiculos: number;
  RotasMes: number;
}

interface PagamentoMaster {
  ID: number;
  OrderNSU: string;
  IDEmpresa: number;
  NomeEmpresa: string;
  CNPJ: string;
  CodigoPlano: string;
  NomePlano: string;
  ValorCentavos: number;
  ValorPagoCentavos: number | null;
  MetodoPagamento: string | null;
  Parcelas: number | null;
  Status: string;
  Observacoes: string | null;
  CriadoPorNome: string | null;
  CriadoEm: string;
  PagoEm: string | null;
}

interface ConfigMaster {
  whatsappSuporte: string;
  diasAvisoVencimento: number;
  diasTrialPadrao: number;
  infinitePay: {
    configurado: boolean;
    temHandle: boolean;
    handleMascara: string;
    temApiKey: boolean;
    baseUrl: string;
    webhookUrlExemplo: string;
  };
}

interface SolicitacaoVinculoMaster {
  ID: number;
  IDEmpresaTitular: number;
  NomeTitular: string;
  CnpjTitular: string;
  PlanoTitular: string;
  NomePlanoTitular: string;
  LimiteCnpjsTitular: number;
  VinculadosAtivosTitular: number;
  IDEmpresaVinculada: number | null;
  EmpresaEncontradaNome: string | null;
  CnpjSolicitado: string;
  RazaoSocialSolicitada: string;
  ObservacaoCliente: string;
  Documentos: Array<{ nome: string; mimeType: string; tamanhoBytes: number }>;
  Status: string;
  MotivoDecisao: string;
  SolicitadoPorNome: string;
  AnalisadoPorNome: string;
  CriadoEm: string;
  AnalisadoEm: string | null;
}

interface VinculoAtivoMaster {
  IDEmpresa: number;
  NomeEmpresa: string;
  CNPJ: string;
  IDEmpresaTitular: number;
  NomeTitular: string;
  CnpjTitular: string;
  NomePlanoTitular: string;
  VinculadoEm: string;
}

function fmtDate(iso?: string | null) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR');
}

function fmtDateInput(iso?: string | null) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function PainelMaster() {
  const { refreshSubscription } = useSubscription();
  const [aba, setAba] = useState<'empresas' | 'planos' | 'vinculos' | 'pagamentos'>('empresas');
  const [empresas, setEmpresas] = useState<EmpresaMaster[]>([]);
  const [planos, setPlanos] = useState<PlanoAssinatura[]>([]);
  const [pagamentos, setPagamentos] = useState<PagamentoMaster[]>([]);
  const [solicitacoesVinculo, setSolicitacoesVinculo] = useState<SolicitacaoVinculoMaster[]>([]);
  const [vinculosAtivos, setVinculosAtivos] = useState<VinculoAtivoMaster[]>([]);
  const [totalVinculosPendentes, setTotalVinculosPendentes] = useState(0);
  const [filtroVinc, setFiltroVinc] = useState('TODOS');
  const [motivosDecisao, setMotivosDecisao] = useState<Record<number, string>>({});
  const [idEmpManual, setIdEmpManual] = useState<Record<number, string>>({});
  const [processandoVincId, setProcessandoVincId] = useState<number | null>(null);
  const [config, setConfig] = useState<ConfigMaster | null>(null);
  const [busca, setBusca] = useState('');
  const [filtroPag, setFiltroPag] = useState('TODOS');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ tipo: 'ok' | 'erro'; texto: string } | null>(null);

  // Modal edição empresa
  const [editEmp, setEditEmp] = useState<EmpresaMaster | null>(null);
  const [dataVencimentoOriginal, setDataVencimentoOriginal] = useState('');
  const [formEmp, setFormEmp] = useState({
    codigoPlano: 'ouro',
    status: 'active',
    dataVencimento: '',
    adicionarDias: '',
    cortesiaVitalicia: false,
    observacoesAdmin: '',
    registrarPagamentoManual: false,
    valorManualReais: '',
    desvincularExcedentes: false,
  });
  const [salvandoEmp, setSalvandoEmp] = useState(false);

  // Edição de plano
  const [editPlano, setEditPlano] = useState<PlanoAssinatura | null>(null);
  const [precoReaisStr, setPrecoReaisStr] = useState('');
  const [salvandoPlano, setSalvandoPlano] = useState(false);

  // Config global
  const [cfgWhatsapp, setCfgWhatsapp] = useState('');
  const [cfgDiasAviso, setCfgDiasAviso] = useState('2');
  const [cfgDiasTrial, setCfgDiasTrial] = useState('15');
  const [salvandoCfg, setSalvandoCfg] = useState(false);
  const [verificandoNsu, setVerificandoNsu] = useState<string | null>(null);

  const carregarTudo = async () => {
    setLoading(true);
    try {
      const [emps, pls, pags, cfg, vincs] = await Promise.all([
        masterListarEmpresas(),
        masterListarPlanos(),
        masterListarPagamentos(filtroPag),
        masterBuscarConfig(),
        masterListarVinculos(filtroVinc),
      ]);
      setEmpresas(Array.isArray(emps) ? emps : []);
      setPlanos(Array.isArray(pls) ? pls : []);
      setPagamentos(Array.isArray(pags) ? pags : []);
      if (vincs) {
        setSolicitacoesVinculo(Array.isArray(vincs.solicitacoes) ? vincs.solicitacoes : []);
        setVinculosAtivos(Array.isArray(vincs.vinculosAtivos) ? vincs.vinculosAtivos : []);
        setTotalVinculosPendentes(Number(vincs.totalPendentes || 0));
      }
      if (cfg) {
        setConfig(cfg);
        setCfgWhatsapp(cfg.whatsappSuporte || '');
        setCfgDiasAviso(String(cfg.diasAvisoVencimento || 2));
        setCfgDiasTrial(String(cfg.diasTrialPadrao || 15));
      }
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao carregar dados do Painel Master.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    carregarTudo();
  }, [filtroPag, filtroVinc]);

  const abrirDocumentoVinculo = async (solId: number, docIndex: number) => {
    setMsg(null);
    try {
      const doc = await masterBaixarDocumentoVinculo(solId, docIndex);
      if (!doc?.base64) {
        setMsg({ tipo: 'erro', texto: 'Documento não disponível.' });
        return;
      }
      const byteChars = atob(doc.base64);
      const byteNumbers = new Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i++) {
        byteNumbers[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([new Uint8Array(byteNumbers)], { type: doc.mimeType || 'application/octet-stream' });
      const blobUrl = URL.createObjectURL(blob);
      const win = window.open(blobUrl, '_blank', 'noopener,noreferrer');
      if (!win) {
        // Fallback se o navegador bloquear pop-up: dispara download direto
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = doc.nome || `documento-${solId}-${docIndex}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      window.setTimeout(() => {
        try {
          URL.revokeObjectURL(blobUrl);
        } catch {}
      }, 60000);
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao abrir documento.' });
    }
  };

  const decidirVinculo = async (sol: SolicitacaoVinculoMaster, acao: 'APROVAR' | 'REJEITAR') => {
    const label = acao === 'APROVAR' ? 'APROVAR e vincular' : 'REJEITAR';
    if (!window.confirm(`Confirmar ${label} o CNPJ ${sol.CnpjSolicitado} (${sol.RazaoSocialSolicitada}) ao grupo de ${sol.NomeTitular}?`)) {
      return;
    }
    setProcessandoVincId(sol.ID);
    setMsg(null);
    try {
      const idManualStr = idEmpManual[sol.ID];
      const res = await masterDecidirVinculo(sol.ID, {
        acao,
        motivoDecisao: motivosDecisao[sol.ID] || '',
        idEmpresaVinculada: idManualStr ? Number(idManualStr) : sol.IDEmpresaVinculada,
      });
      setMsg({ tipo: 'ok', texto: res?.mensagem || 'Decisão registrada.' });
      await Promise.all([carregarTudo(), refreshSubscription()]);
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao registrar decisão.' });
    } finally {
      setProcessandoVincId(null);
    }
  };

  const desvincularFilialPorId = async (idEmpresa: number, nomeEmpresa: string, nomeTitular?: string | null) => {
    if (!window.confirm(`Desvincular a empresa #${idEmpresa} (${nomeEmpresa}) do grupo de ${nomeTitular || 'empresa titular'}? Ela voltará a ter cobrança própria.`)) {
      return;
    }
    setMsg(null);
    try {
      const res = await masterDesvincularEmpresa(idEmpresa);
      setMsg({ tipo: 'ok', texto: res?.mensagem || 'Vínculo removido.' });
      await Promise.all([carregarTudo(), refreshSubscription()]);
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao desvincular empresa.' });
    }
  };

  const desvincularFilial = async (v: VinculoAtivoMaster) => {
    await desvincularFilialPorId(v.IDEmpresa, v.NomeEmpresa, v.NomeTitular);
  };

  const abrirModalEmpresa = (emp: EmpresaMaster) => {
    if (emp.IDEmpresaTitular) {
      const titular = empresas.find((x) => x.IDEmpresa === emp.IDEmpresaTitular);
      if (titular) {
        abrirModalEmpresa(titular);
        return;
      }
      setMsg({
        tipo: 'erro',
        texto: `A empresa #${emp.IDEmpresa} é vinculada à titular #${emp.IDEmpresaTitular}. Desvincule-a primeiro ou gerencie a titular.`,
      });
      return;
    }
    const dtOrig = fmtDateInput(emp.DataVencimento);
    setEditEmp(emp);
    setDataVencimentoOriginal(dtOrig);
    setFormEmp({
      codigoPlano: emp.CodigoPlano || 'basico',
      status: emp.Status || 'active',
      dataVencimento: dtOrig,
      adicionarDias: '',
      cortesiaVitalicia: Boolean(emp.CortesiaVitalicia),
      observacoesAdmin: emp.ObservacoesAdmin || '',
      registrarPagamentoManual: false,
      valorManualReais: emp.PrecoCentavos ? (emp.PrecoCentavos / 100).toFixed(2).replace('.', ',') : '',
      desvincularExcedentes: false,
    });
  };

  const salvarEmpresa = async () => {
    if (!editEmp) return;
    setSalvandoEmp(true);
    setMsg(null);
    try {
      const payload: Record<string, any> = {
        codigoPlano: formEmp.codigoPlano,
        status: formEmp.status,
        cortesiaVitalicia: formEmp.cortesiaVitalicia,
        observacoesAdmin: formEmp.observacoesAdmin,
        registrarPagamentoManual: formEmp.registrarPagamentoManual,
        desvincularExcedentes: formEmp.desvincularExcedentes,
      };
      if (formEmp.adicionarDias && Number(formEmp.adicionarDias) > 0) {
        payload.adicionarDias = Number(formEmp.adicionarDias);
      } else if (formEmp.dataVencimento && formEmp.dataVencimento !== dataVencimentoOriginal) {
        payload.dataVencimento = `${formEmp.dataVencimento}T23:59:59`;
      }
      if (formEmp.registrarPagamentoManual && formEmp.valorManualReais) {
        const num = Number(formEmp.valorManualReais.replace(/\./g, '').replace(',', '.'));
        if (!isNaN(num)) payload.valorManualCentavos = Math.round(num * 100);
      }

      await masterAtualizarEmpresa(editEmp.IDEmpresa, payload);
      setMsg({ tipo: 'ok', texto: `Assinatura da empresa ${editEmp.NomeEmpresa} atualizada com sucesso!` });
      setEditEmp(null);
      await Promise.all([carregarTudo(), refreshSubscription()]);
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao salvar alterações.' });
    } finally {
      setSalvandoEmp(false);
    }
  };

  const renovarRapido30Dias = async (emp: EmpresaMaster) => {
    if (!window.confirm(`Liberar +30 dias e registrar pagamento manual para ${emp.NomeEmpresa}?`)) return;
    setMsg(null);
    try {
      await masterAtualizarEmpresa(emp.IDEmpresa, {
        status: 'active',
        adicionarDias: 30,
        registrarPagamentoManual: true,
        observacaoPagamentoManual: 'Renovação rápida +30 dias via Painel Master',
      });
      setMsg({ tipo: 'ok', texto: `+30 dias aplicados para ${emp.NomeEmpresa}!` });
      await Promise.all([carregarTudo(), refreshSubscription()]);
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao aplicar renovação rápida.' });
    }
  };

  const abrirEdicaoPlano = (pl: PlanoAssinatura) => {
    setEditPlano({ ...pl });
    setPrecoReaisStr((pl.PrecoCentavos / 100).toFixed(2).replace('.', ','));
  };

  const salvarPlano = async () => {
    if (!editPlano) return;
    setSalvandoPlano(true);
    setMsg(null);
    try {
      const precoNum = Number(precoReaisStr.replace(/\./g, '').replace(',', '.'));
      const precoCentavos = isNaN(precoNum) ? editPlano.PrecoCentavos : Math.round(precoNum * 100);
      await masterSalvarPlano(editPlano.CodigoPlano, {
        ...editPlano,
        PrecoCentavos: precoCentavos,
      });
      setMsg({ tipo: 'ok', texto: `Plano ${editPlano.NomeExibicao} salvo com sucesso!` });
      setEditPlano(null);
      await Promise.all([carregarTudo(), refreshSubscription()]);
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao salvar plano.' });
    } finally {
      setSalvandoPlano(false);
    }
  };

  const salvarConfigGlobal = async () => {
    setSalvandoCfg(true);
    setMsg(null);
    try {
      await masterSalvarConfig({
        whatsappSuporte: cfgWhatsapp,
        diasAvisoVencimento: Number(cfgDiasAviso) || 2,
        diasTrialPadrao: Number(cfgDiasTrial) || 15,
      });
      setMsg({ tipo: 'ok', texto: 'Configurações globais salvas!' });
      await Promise.all([carregarTudo(), refreshSubscription()]);
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao salvar configurações.' });
    } finally {
      setSalvandoCfg(false);
    }
  };

  const verificarPagamentoMaster = async (orderNsu: string) => {
    setVerificandoNsu(orderNsu);
    setMsg(null);
    try {
      const res = await masterVerificarPagamento(orderNsu);
      setMsg({ tipo: res?.pago ? 'ok' : 'erro', texto: res?.mensagem || 'Verificação concluída.' });
      await carregarTudo();
    } catch (err: any) {
      setMsg({ tipo: 'erro', texto: err?.message || 'Erro ao consultar InfinitePay.' });
    } finally {
      setVerificandoNsu(null);
    }
  };

  const empresasFiltradas = empresas.filter((e) => {
    const q = busca.trim().toLowerCase();
    if (!q) return true;
    return (
      String(e.NomeEmpresa || '').toLowerCase().includes(q) ||
      String(e.CNPJ || '').toLowerCase().includes(q) ||
      String(e.IDEmpresa).includes(q)
    );
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '1320px', width: '100%', margin: '0 auto' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.55rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <Shield size={25} color="#8c2cf5" />
            Painel Master — Assinaturas & InfinitePay
          </h1>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Controle global de clientes, validades, liberações manuais, preços de planos e recebimentos InfinitePay.
          </p>
        </div>

        <button
          onClick={carregarTudo}
          disabled={loading}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '9px 14px',
            borderRadius: '8px',
            border: '1px solid var(--border)',
            background: 'var(--bg-secondary)',
            color: 'var(--text-primary)',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
          Atualizar
        </button>
      </div>

      {msg && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            fontWeight: 600,
            fontSize: '0.86rem',
            background: msg.tipo === 'ok' ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)',
            color: msg.tipo === 'ok' ? '#047857' : '#b91c1c',
            border: `1px solid ${msg.tipo === 'ok' ? '#10b981' : '#ef4444'}`,
          }}
        >
          {msg.texto}
        </div>
      )}

      {/* Abas */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid var(--border)', paddingBottom: '10px' }}>
        {[
          { id: 'empresas', label: `Empresas (${empresas.length})`, icon: Building2, badge: 0 },
          { id: 'planos', label: `Planos & Preços (${planos.length})`, icon: CreditCard, badge: 0 },
          { id: 'vinculos', label: 'CNPJs / Grupo Econômico', icon: Link2, badge: totalVinculosPendentes },
          { id: 'pagamentos', label: 'Pagamentos & Configurações', icon: Settings, badge: 0 },
        ].map((t) => {
          const Icon = t.icon;
          const ativo = aba === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setAba(t.id as any)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                padding: '9px 16px',
                borderRadius: '9px',
                border: ativo ? 'none' : '1px solid var(--border)',
                background: ativo ? '#8c2cf5' : 'var(--bg-secondary)',
                color: ativo ? '#ffffff' : 'var(--text-primary)',
                fontWeight: 700,
                fontSize: '0.85rem',
                cursor: 'pointer',
              }}
            >
              <Icon size={16} />
              {t.label}
              {t.badge > 0 && (
                <span
                  style={{
                    background: '#ef4444',
                    color: '#ffffff',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    padding: '1px 7px',
                    borderRadius: '999px',
                  }}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* ABA 1: EMPRESAS */}
      {aba === 'empresas' && (
        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px 20px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '14px', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative', flex: '1 1 280px', maxWidth: '420px' }}>
              <Search size={16} style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', color: 'var(--text-secondary)' }} />
              <input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar por nome, CNPJ ou ID..."
                style={{
                  width: '100%',
                  padding: '9px 12px 9px 36px',
                  borderRadius: '8px',
                  border: '1px solid var(--border)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontSize: '0.85rem',
                  boxSizing: 'border-box',
                }}
              />
            </div>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: '10px 8px' }}>Empresa</th>
                  <th style={{ padding: '10px 8px' }}>Plano</th>
                  <th style={{ padding: '10px 8px' }}>Status</th>
                  <th style={{ padding: '10px 8px' }}>Vencimento</th>
                  <th style={{ padding: '10px 8px' }}>Uso (Mot/Adm/Vei/Rotas)</th>
                  <th style={{ padding: '10px 8px', textAlign: 'right' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {empresasFiltradas.map((emp) => {
                  const vencida = !emp.CortesiaVitalicia && (emp.StatusEfetivo === 'expired' || emp.StatusEfetivo === 'frozen' || emp.StatusEfetivo === 'canceled');
                  return (
                    <tr key={emp.IDEmpresa} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '11px 8px' }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-primary)' }}>
                          #{emp.IDEmpresa} — {emp.NomeEmpresa}
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{emp.CNPJ}</div>
                        {emp.IDEmpresaTitular && (
                          <div style={{ marginTop: '4px', display: 'inline-block', padding: '2px 7px', borderRadius: '6px', background: 'rgba(140,44,245,0.12)', color: '#7c22e8', fontSize: '0.7rem', fontWeight: 700 }}>
                            Vinculada ao grupo de #{emp.IDEmpresaTitular} ({emp.NomeTitular || 'Titular'})
                          </div>
                        )}
                        {!emp.IDEmpresaTitular && (emp.CnpjsVinculadosAtivos || 0) > 0 && (
                          <div style={{ marginTop: '4px', display: 'inline-block', padding: '2px 7px', borderRadius: '6px', background: 'rgba(16,185,129,0.14)', color: '#059669', fontSize: '0.7rem', fontWeight: 700 }}>
                            Titular (+{emp.CnpjsVinculadosAtivos} CNPJ vinculado)
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '11px 8px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {emp.NomePlano || emp.CodigoPlano}
                        {emp.IDEmpresaTitular ? (
                          <div style={{ fontSize: '0.72rem', fontWeight: 600, color: '#7c22e8' }}>
                            (herdado da titular #{emp.IDEmpresaTitular})
                          </div>
                        ) : (
                          <div style={{ fontSize: '0.74rem', fontWeight: 500, color: 'var(--text-secondary)' }}>
                            {formatarCentavos(emp.PrecoCentavos)}/mês
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '11px 8px' }}>
                        <span
                          style={{
                            padding: '3px 9px',
                            borderRadius: '999px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                            background: emp.CortesiaVitalicia
                              ? 'rgba(16,185,129,0.16)'
                              : vencida
                              ? 'rgba(239,68,68,0.14)'
                              : emp.StatusEfetivo === 'trial'
                              ? 'rgba(140,44,245,0.14)'
                              : 'rgba(16,185,129,0.14)',
                            color: emp.CortesiaVitalicia
                              ? '#059669'
                              : vencida
                              ? '#dc2626'
                              : emp.StatusEfetivo === 'trial'
                              ? '#7c22e8'
                              : '#059669',
                          }}
                        >
                          {emp.CortesiaVitalicia
                            ? 'Cortesia Vitalícia'
                            : emp.StatusEfetivo === 'expired'
                            ? 'Vencida'
                            : emp.StatusEfetivo === 'frozen'
                            ? 'Congelada'
                            : emp.StatusEfetivo === 'canceled'
                            ? 'Cancelada'
                            : emp.StatusEfetivo === 'trial'
                            ? 'Trial'
                            : 'Ativa'}
                        </span>
                        {emp.IDEmpresaTitular && (
                          <div style={{ fontSize: '0.7rem', color: 'var(--text-secondary)', marginTop: '3px' }}>
                            herdado da titular #{emp.IDEmpresaTitular}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '11px 8px', color: 'var(--text-primary)' }}>
                        {emp.CortesiaVitalicia ? 'Nunca vence' : fmtDate(emp.DataVencimento)}
                        {!emp.CortesiaVitalicia && emp.DiasRestantes !== null && (
                          <div style={{ fontSize: '0.73rem', color: emp.DiasRestantes <= 7 ? '#d97706' : 'var(--text-secondary)' }}>
                            {emp.DiasRestantes < 0
                              ? `Há ${Math.abs(emp.DiasRestantes)}d`
                              : `${emp.DiasRestantes}d restantes`}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '11px 8px', color: 'var(--text-secondary)' }}>
                        {emp.MotoristasAtivos}M • {emp.AdminsAtivos}A • {emp.Veiculos}V • {emp.RotasMes}R
                      </td>
                      <td style={{ padding: '11px 8px', textAlign: 'right' }}>
                        {emp.IDEmpresaTitular ? (
                          <div style={{ display: 'inline-flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                            <button
                              onClick={() => desvincularFilialPorId(emp.IDEmpresa, emp.NomeEmpresa, emp.NomeTitular)}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '7px',
                                border: '1px solid #ef4444',
                                background: 'transparent',
                                color: '#dc2626',
                                fontWeight: 700,
                                fontSize: '0.76rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Unlink size={13} /> Desvincular
                            </button>
                            <button
                              onClick={() => abrirModalEmpresa(emp)}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '7px',
                                border: '1px solid #8c2cf5',
                                background: 'rgba(140,44,245,0.1)',
                                color: '#7c22e8',
                                fontWeight: 700,
                                fontSize: '0.76rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Edit3 size={13} /> Gerenciar Titular
                            </button>
                          </div>
                        ) : (
                          <div style={{ display: 'inline-flex', gap: '8px' }}>
                            <button
                              onClick={() => renovarRapido30Dias(emp)}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '7px',
                                border: '1px solid #10b981',
                                background: 'transparent',
                                color: '#059669',
                                fontWeight: 700,
                                fontSize: '0.76rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <PlusCircle size={13} /> +30d
                            </button>
                            <button
                              onClick={() => abrirModalEmpresa(emp)}
                              style={{
                                padding: '6px 10px',
                                borderRadius: '7px',
                                border: 'none',
                                background: '#8c2cf5',
                                color: '#fff',
                                fontWeight: 700,
                                fontSize: '0.76rem',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <Edit3 size={13} /> Gerenciar
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ABA 2: PLANOS & PREÇOS */}
      {aba === 'planos' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
          {planos.map((pl) => (
            <div
              key={pl.CodigoPlano}
              style={{
                background: 'var(--bg-secondary)',
                border: pl.Destaque ? '2px solid #8c2cf5' : '1px solid var(--border)',
                borderRadius: '14px',
                padding: '18px',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--text-primary)' }}>{pl.NomeExibicao}</strong>
                  <div style={{ fontSize: '0.73rem', color: 'var(--text-secondary)' }}>Código: {pl.CodigoPlano}</div>
                </div>
                <span style={{ fontSize: '1.1rem', fontWeight: 800, color: '#8c2cf5' }}>
                  {formatarCentavos(pl.PrecoCentavos)}
                </span>
              </div>
              <p style={{ margin: 0, fontSize: '0.79rem', color: 'var(--text-secondary)' }}>{pl.Descricao}</p>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: '4px' }}>
                <div>Motoristas: <strong>{isLimitUnlimited(pl.MaxMotoristas) ? 'Ilimitado' : pl.MaxMotoristas}</strong></div>
                <div>Admins: <strong>{isLimitUnlimited(pl.MaxAdmins) ? 'Ilimitado' : pl.MaxAdmins}</strong></div>
                <div>Veículos: <strong>{isLimitUnlimited(pl.MaxVeiculos) ? 'Ilimitado' : pl.MaxVeiculos}</strong></div>
                <div>Rotas/mês: <strong>{isLimitUnlimited(pl.MaxRotasMes) ? 'Ilimitado' : pl.MaxRotasMes}</strong></div>
                <div>Roteirização: <strong>{pl.PermiteRoteirizacao ? 'Sim' : 'Não'}</strong></div>
                <div>App Motorista: <strong>{pl.PermiteAcessoApp ? 'Sim' : 'Não'}</strong></div>
                <div>GPS ao Vivo: <strong>{pl.PermiteGpsAoVivo ? 'Sim' : 'Não'}</strong></div>
                <div>Importação Excel: <strong>{pl.PermiteImportacaoExcel ? 'Sim' : 'Não'}</strong></div>
                <div>Integração API: <strong>{pl.PermiteIntegracaoApi ? 'Sim' : 'Não'}</strong></div>
                <div>CNPJs Adicionais (Grupo): <strong>{pl.MaxCnpjsAdicionais || 0}</strong></div>
              </div>
              <button
                onClick={() => abrirEdicaoPlano(pl)}
                style={{
                  marginTop: 'auto',
                  padding: '9px',
                  borderRadius: '8px',
                  border: '1px solid var(--border)',
                  background: 'var(--bg-primary)',
                  color: 'var(--text-primary)',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '6px',
                }}
              >
                <Edit3 size={14} /> Editar Plano
              </button>
            </div>
          ))}
        </div>
      )}

      {/* ABA 2.5: CNPJs / GRUPO ECONÔMICO */}
      {aba === 'vinculos' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px', flexWrap: 'wrap', gap: '10px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                  Solicitações de Vínculo de CNPJ (Comprovação de Grupo Econômico)
                </h3>
                <p style={{ margin: '4px 0 0 0', fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  Analise o Cartão CNPJ e o Contrato Social / Quadro Societário enviados antes de aprovar.
                </p>
              </div>
              <select
                value={filtroVinc}
                onChange={(e) => setFiltroVinc(e.target.value)}
                style={{ padding: '7px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.82rem' }}
              >
                <option value="TODOS">Todos os status</option>
                <option value="PENDENTE">Pendentes</option>
                <option value="APROVADO">Aprovados</option>
                <option value="REJEITADO">Rejeitados</option>
                <option value="REVOGADO">Revogados</option>
              </select>
            </div>

            {solicitacoesVinculo.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                Nenhuma solicitação encontrada para este filtro.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                {solicitacoesVinculo.map((sol) => {
                  const pendente = sol.Status === 'PENDENTE';
                  return (
                    <div
                      key={sol.ID}
                      style={{
                        background: 'var(--bg-primary)',
                        border: pendente ? '1px solid #f59e0b' : '1px solid var(--border)',
                        borderRadius: '12px',
                        padding: '16px',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '12px',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '10px' }}>
                        <div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>
                            Solicitação #{sol.ID} • {new Date(sol.CriadoEm).toLocaleString('pt-BR')} • Por {sol.SolicitadoPorNome}
                          </div>
                          <div style={{ fontSize: '0.95rem', fontWeight: 800, color: 'var(--text-primary)', marginTop: '3px' }}>
                            Titular: #{sol.IDEmpresaTitular} {sol.NomeTitular} ({sol.CnpjTitular})
                          </div>
                          <div style={{ fontSize: '0.8rem', color: '#7c22e8', fontWeight: 700 }}>
                            Plano {sol.NomePlanoTitular} • Cota usada: {sol.VinculadosAtivosTitular} / {sol.LimiteCnpjsTitular} CNPJ(s)
                          </div>
                        </div>

                        <span
                          style={{
                            padding: '4px 10px',
                            borderRadius: '999px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            background:
                              sol.Status === 'APROVADO'
                                ? 'rgba(16,185,129,0.14)'
                                : sol.Status === 'PENDENTE'
                                ? 'rgba(245,158,11,0.16)'
                                : 'rgba(239,68,68,0.14)',
                            color:
                              sol.Status === 'APROVADO'
                                ? '#059669'
                                : sol.Status === 'PENDENTE'
                                ? '#d97706'
                                : '#dc2626',
                          }}
                        >
                          {sol.Status}
                        </span>
                      </div>

                      <div style={{ padding: '10px 12px', borderRadius: '8px', background: 'var(--bg-secondary)', border: '1px solid var(--border)', fontSize: '0.84rem' }}>
                        <div>
                          <strong>CNPJ solicitado para inclusão:</strong> {sol.CnpjSolicitado} — <strong>{sol.RazaoSocialSolicitada}</strong>
                        </div>
                        <div style={{ fontSize: '0.78rem', marginTop: '4px', color: sol.IDEmpresaVinculada ? '#059669' : '#d97706', fontWeight: 600 }}>
                          {sol.IDEmpresaVinculada
                            ? `Empresa localizada no MagicRoute: #${sol.IDEmpresaVinculada} (${sol.EmpresaEncontradaNome || sol.RazaoSocialSolicitada})`
                            : 'CNPJ ainda não encontrado automaticamente na tabela Empresas (cadastre a empresa ou informe o IDEmpresa abaixo para aprovar).'}
                        </div>
                        {sol.ObservacaoCliente && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                            Observação do cliente: {sol.ObservacaoCliente}
                          </div>
                        )}
                      </div>

                      {/* Documentos anexados */}
                      <div>
                        <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                          Documentos enviados para comprovação ({sol.Documentos.length}):
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                          {sol.Documentos.map((doc, idx) => (
                            <button
                              key={`${sol.ID}-${idx}`}
                              onClick={() => abrirDocumentoVinculo(sol.ID, idx)}
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '6px',
                                padding: '7px 12px',
                                borderRadius: '8px',
                                border: '1px solid #8c2cf5',
                                background: 'var(--bg-secondary)',
                                color: '#7c22e8',
                                fontWeight: 700,
                                fontSize: '0.78rem',
                                cursor: 'pointer',
                              }}
                            >
                              <FileText size={14} />
                              Abrir: {doc.nome} ({Math.max(1, Math.round(doc.tamanhoBytes / 1024))} KB)
                            </button>
                          ))}
                        </div>
                      </div>

                      {pendente ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', borderTop: '1px solid var(--border)', paddingTop: '12px' }}>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                            <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                              IDEmpresa da filial (preenchido automático se encontrado)
                              <input
                                type="number"
                                value={idEmpManual[sol.ID] ?? (sol.IDEmpresaVinculada ? String(sol.IDEmpresaVinculada) : '')}
                                onChange={(e) => setIdEmpManual({ ...idEmpManual, [sol.ID]: e.target.value })}
                                placeholder="Ex: 738"
                                style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                              />
                            </label>
                            <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                              Motivo / Observação da sua decisão
                              <input
                                value={motivosDecisao[sol.ID] || ''}
                                onChange={(e) => setMotivosDecisao({ ...motivosDecisao, [sol.ID]: e.target.value })}
                                placeholder="Ex: Quadro societário conferido e aprovado"
                                style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                              />
                            </label>
                          </div>

                          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                            <button
                              onClick={() => decidirVinculo(sol, 'APROVAR')}
                              disabled={processandoVincId === sol.ID}
                              style={{
                                padding: '9px 16px',
                                borderRadius: '8px',
                                border: 'none',
                                background: '#059669',
                                color: '#ffffff',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                cursor: 'pointer',
                              }}
                            >
                              {processandoVincId === sol.ID ? 'Processando...' : 'Aprovar e Vincular ao Plano'}
                            </button>
                            <button
                              onClick={() => decidirVinculo(sol, 'REJEITAR')}
                              disabled={processandoVincId === sol.ID}
                              style={{
                                padding: '9px 16px',
                                borderRadius: '8px',
                                border: '1px solid #ef4444',
                                background: 'transparent',
                                color: '#dc2626',
                                fontWeight: 700,
                                fontSize: '0.82rem',
                                cursor: 'pointer',
                              }}
                            >
                              Rejeitar
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', borderTop: '1px solid var(--border)', paddingTop: '8px' }}>
                          Analisado por <strong>{sol.AnalisadoPorNome || 'Master'}</strong>
                          {sol.AnalisadoEm ? ` em ${new Date(sol.AnalisadoEm).toLocaleString('pt-BR')}` : ''}
                          {sol.MotivoDecisao ? ` — ${sol.MotivoDecisao}` : ''}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Vínculos ativos */}
          <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px 20px' }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
              Empresas Vinculadas Ativas ({vinculosAtivos.length})
            </h3>
            {vinculosAtivos.length === 0 ? (
              <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                Nenhuma empresa vinculada a grupo econômico no momento.
              </p>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                      <th style={{ padding: '9px 8px' }}>Empresa Filial / Vinculada</th>
                      <th style={{ padding: '9px 8px' }}>Titular Responsável</th>
                      <th style={{ padding: '9px 8px' }}>Plano Herdado</th>
                      <th style={{ padding: '9px 8px', textAlign: 'right' }}>Ação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {vinculosAtivos.map((v) => (
                      <tr key={v.IDEmpresa} style={{ borderBottom: '1px solid var(--border)' }}>
                        <td style={{ padding: '9px 8px', color: 'var(--text-primary)' }}>
                          <strong>#{v.IDEmpresa} — {v.NomeEmpresa}</strong>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{v.CNPJ}</div>
                        </td>
                        <td style={{ padding: '9px 8px', color: 'var(--text-primary)' }}>
                          <strong>#{v.IDEmpresaTitular} — {v.NomeTitular}</strong>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{v.CnpjTitular}</div>
                        </td>
                        <td style={{ padding: '9px 8px', fontWeight: 700, color: '#7c22e8' }}>{v.NomePlanoTitular}</td>
                        <td style={{ padding: '9px 8px', textAlign: 'right' }}>
                          <button
                            onClick={() => desvincularFilial(v)}
                            style={{
                              padding: '6px 10px',
                              borderRadius: '7px',
                              border: '1px solid #ef4444',
                              background: 'transparent',
                              color: '#dc2626',
                              fontWeight: 700,
                              fontSize: '0.75rem',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Unlink size={13} /> Desvincular
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 3: PAGAMENTOS & CONFIGURAÇÕES */}
      {aba === 'pagamentos' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          {/* Status InfinitePay + Config global */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '16px' }}>
            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px 20px' }}>
              <h3 style={{ margin: '0 0 12px 0', fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Status da Integração InfinitePay (.env da VPS)
              </h3>
              {config ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.84rem' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: config.infinitePay.configurado ? '#059669' : '#dc2626' }}>
                    {config.infinitePay.configurado ? <CheckCircle2 size={18} /> : <AlertTriangle size={18} />}
                    {config.infinitePay.configurado ? 'InfinitePay Ativa e Configurada' : 'InfinitePay pendente no .env'}
                  </div>
                  <div>InfiniteTag (Handle): <strong>{config.infinitePay.temHandle ? config.infinitePay.handleMascara : 'Não configurada'}</strong></div>
                  <div>API Key (X-Api-Key): <strong>{config.infinitePay.temApiKey ? 'Configurada' : 'Não configurada (usando modo público)'}</strong></div>
                  <div>Endpoint: <code>{config.infinitePay.baseUrl}</code></div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: '4px' }}>
                    Webhook automático: <code>{config.infinitePay.webhookUrlExemplo}</code>
                  </div>
                </div>
              ) : null}
            </div>

            <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Configurações Comerciais
              </h3>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                WhatsApp de Vendas/Suporte (com DDI + DDD, ex: 5511999999999)
                <input
                  value={cfgWhatsapp}
                  onChange={(e) => setCfgWhatsapp(e.target.value)}
                  placeholder="5511999999999"
                  style={{ width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Avisar vencimento (dias antes)
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={cfgDiasAviso}
                    onChange={(e) => setCfgDiasAviso(e.target.value)}
                    style={{ width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                  />
                </label>
                <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                  Dias de Trial (novas empresas)
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={cfgDiasTrial}
                    onChange={(e) => setCfgDiasTrial(e.target.value)}
                    style={{ width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                  />
                </label>
              </div>
              <button
                onClick={salvarConfigGlobal}
                disabled={salvandoCfg}
                style={{
                  alignSelf: 'flex-start',
                  padding: '9px 16px',
                  borderRadius: '8px',
                  border: 'none',
                  background: '#8c2cf5',
                  color: '#fff',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <Save size={15} /> {salvandoCfg ? 'Salvando...' : 'Salvar Configurações'}
              </button>
            </div>
          </div>

          {/* Histórico global de pagamentos */}
          <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border)', borderRadius: '14px', padding: '18px 20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap', gap: '10px' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                Recebimentos e Pedidos ({pagamentos.length})
              </h3>
              <select
                value={filtroPag}
                onChange={(e) => setFiltroPag(e.target.value)}
                style={{ padding: '7px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', fontSize: '0.82rem' }}
              >
                <option value="TODOS">Todos os status</option>
                <option value="PAGO">Pagos (InfinitePay)</option>
                <option value="MANUAL">Liberações Manuais</option>
                <option value="PENDENTE">Pendentes</option>
                <option value="ESTORNADO">Estornados</option>
                <option value="CANCELADO">Cancelados</option>
              </select>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                    <th style={{ padding: '9px 8px' }}>Data</th>
                    <th style={{ padding: '9px 8px' }}>Empresa</th>
                    <th style={{ padding: '9px 8px' }}>Plano</th>
                    <th style={{ padding: '9px 8px' }}>Valor</th>
                    <th style={{ padding: '9px 8px' }}>Status</th>
                    <th style={{ padding: '9px 8px', textAlign: 'right' }}>Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {pagamentos.map((p) => (
                    <tr key={p.ID} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '9px 8px', color: 'var(--text-primary)' }}>
                        {new Date(p.PagoEm || p.CriadoEm).toLocaleString('pt-BR')}
                      </td>
                      <td style={{ padding: '9px 8px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        #{p.IDEmpresa} {p.NomeEmpresa}
                      </td>
                      <td style={{ padding: '9px 8px', color: 'var(--text-primary)' }}>{p.NomePlano || p.CodigoPlano}</td>
                      <td style={{ padding: '9px 8px', fontWeight: 700, color: 'var(--text-primary)' }}>
                        {formatarCentavos(p.ValorPagoCentavos || p.ValorCentavos)}
                      </td>
                      <td style={{ padding: '9px 8px', fontWeight: 700 }}>{p.Status}</td>
                      <td style={{ padding: '9px 8px', textAlign: 'right' }}>
                        {p.Status === 'PENDENTE' && (
                          <button
                            onClick={() => verificarPagamentoMaster(p.OrderNSU)}
                            disabled={verificandoNsu === p.OrderNSU}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              border: '1px solid var(--border)',
                              background: 'var(--bg-primary)',
                              color: 'var(--text-primary)',
                              cursor: 'pointer',
                              fontSize: '0.75rem',
                              fontWeight: 600,
                            }}
                          >
                            {verificandoNsu === p.OrderNSU ? 'Consultando...' : 'Checar InfinitePay'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: GERENCIAR EMPRESA */}
      {editEmp && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.45)',
            zIndex: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              background: 'var(--bg-secondary)',
              borderRadius: '14px',
              maxWidth: '520px',
              width: '100%',
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>
                #{editEmp.IDEmpresa} — {editEmp.NomeEmpresa}
              </h3>
              <button onClick={() => setEditEmp(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Plano
                <select
                  value={formEmp.codigoPlano}
                  onChange={(e) => setFormEmp({ ...formEmp, codigoPlano: e.target.value })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                >
                  {planos.map((pl) => (
                    <option key={pl.CodigoPlano} value={pl.CodigoPlano}>
                      {pl.NomeExibicao} ({formatarCentavos(pl.PrecoCentavos)})
                    </option>
                  ))}
                </select>
              </label>

              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Status
                <select
                  value={formEmp.status}
                  onChange={(e) => setFormEmp({ ...formEmp, status: e.target.value })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)' }}
                >
                  <option value="active">Ativa</option>
                  <option value="trial">Trial</option>
                  <option value="expired">Vencida</option>
                  <option value="frozen">Congelada</option>
                  <option value="canceled">Cancelada</option>
                </select>
              </label>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Data de vencimento exata
                <input
                  type="date"
                  value={formEmp.dataVencimento}
                  onChange={(e) => setFormEmp({ ...formEmp, dataVencimento: e.target.value, adicionarDias: '' })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>

              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                OU somar dias (ex: 30)
                <input
                  type="number"
                  min={0}
                  placeholder="Ex: 30"
                  value={formEmp.adicionarDias}
                  onChange={(e) => setFormEmp({ ...formEmp, adicionarDias: e.target.value })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
            </div>

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={formEmp.cortesiaVitalicia}
                onChange={(e) => setFormEmp({ ...formEmp, cortesiaVitalicia: e.target.checked })}
              />
              Cortesia Vitalícia (nunca vence e sem restrição de limites)
            </label>

            {(() => {
              const planoSel = planos.find((p) => p.CodigoPlano === formEmp.codigoPlano);
              const vincs = Number(editEmp.CnpjsVinculadosAtivos || 0);
              const maxNovo = Number(planoSel?.MaxCnpjsAdicionais || 0);
              if (!formEmp.cortesiaVitalicia && vincs > maxNovo) {
                const exced = vincs - maxNovo;
                return (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: '8px',
                      background: 'rgba(245,158,11,0.14)',
                      border: '1px solid #f59e0b',
                      color: '#92400e',
                      fontSize: '0.8rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                    }}
                  >
                    <strong>
                      Atenção: esta titular possui {vincs} filial(is) vinculada(s), acima do limite ({maxNovo}) do plano {planoSel?.NomeExibicao || formEmp.codigoPlano}.
                    </strong>
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontWeight: 700 }}>
                      <input
                        type="checkbox"
                        checked={formEmp.desvincularExcedentes}
                        onChange={(e) => setFormEmp({ ...formEmp, desvincularExcedentes: e.target.checked })}
                      />
                      Desvincular automaticamente {exced} filial(is) excedente(s) ao salvar
                    </label>
                  </div>
                );
              }
              return null;
            })()}

            <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem', fontWeight: 600, color: 'var(--text-primary)', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={formEmp.registrarPagamentoManual}
                onChange={(e) => setFormEmp({ ...formEmp, registrarPagamentoManual: e.target.checked })}
              />
              Registrar pagamento manual no histórico (ex.: PIX direto/WhatsApp)
            </label>

            {formEmp.registrarPagamentoManual && (
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Valor recebido (R$)
                <input
                  value={formEmp.valorManualReais}
                  onChange={(e) => setFormEmp({ ...formEmp, valorManualReais: e.target.value })}
                  placeholder="199,90"
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
            )}

            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Observações internas
              <textarea
                rows={2}
                value={formEmp.observacoesAdmin}
                onChange={(e) => setFormEmp({ ...formEmp, observacoesAdmin: e.target.value })}
                style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
              />
            </label>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                onClick={() => setEditEmp(null)}
                style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600 }}
              >
                Cancelar
              </button>
              <button
                onClick={salvarEmpresa}
                disabled={salvandoEmp}
                style={{ padding: '9px 18px', borderRadius: '8px', border: 'none', background: '#8c2cf5', color: '#fff', cursor: 'pointer', fontWeight: 700 }}
              >
                {salvandoEmp ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDITAR PLANO */}
      {editPlano && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.45)',
            zIndex: 200,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            style={{
              background: 'var(--bg-secondary)',
              borderRadius: '14px',
              maxWidth: '540px',
              width: '100%',
              padding: '22px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: '12px',
              maxHeight: '90vh',
              overflowY: 'auto',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0, color: 'var(--text-primary)' }}>Editar Plano: {editPlano.CodigoPlano}</h3>
              <button onClick={() => setEditPlano(null)} style={{ border: 'none', background: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Nome de exibição
                <input
                  value={editPlano.NomeExibicao}
                  onChange={(e) => setEditPlano({ ...editPlano, NomeExibicao: e.target.value })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Preço mensal (R$)
                <input
                  value={precoReaisStr}
                  onChange={(e) => setPrecoReaisStr(e.target.value)}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
            </div>

            <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
              Descrição
              <input
                value={editPlano.Descricao}
                onChange={(e) => setEditPlano({ ...editPlano, Descricao: e.target.value })}
                style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
              />
            </label>

            <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
              Dica: informe <strong>-1</strong> em qualquer limite para torná-lo <strong>Ilimitado</strong>.
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Máx. Motoristas
                <input
                  type="number"
                  value={editPlano.MaxMotoristas}
                  onChange={(e) => setEditPlano({ ...editPlano, MaxMotoristas: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Máx. Admins
                <input
                  type="number"
                  value={editPlano.MaxAdmins}
                  onChange={(e) => setEditPlano({ ...editPlano, MaxAdmins: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Máx. Veículos
                <input
                  type="number"
                  value={editPlano.MaxVeiculos}
                  onChange={(e) => setEditPlano({ ...editPlano, MaxVeiculos: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Máx. Rotas/Mês
                <input
                  type="number"
                  value={editPlano.MaxRotasMes}
                  onChange={(e) => setEditPlano({ ...editPlano, MaxRotasMes: Number(e.target.value) })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
              <label style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                Máx. CNPJs Adicionais (Grupo)
                <input
                  type="number"
                  min={0}
                  value={editPlano.MaxCnpjsAdicionais ?? 0}
                  onChange={(e) => setEditPlano({ ...editPlano, MaxCnpjsAdicionais: Math.max(0, Number(e.target.value)) })}
                  style={{ width: '100%', marginTop: '4px', padding: '8px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-primary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                />
              </label>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '4px', fontSize: '0.84rem', color: 'var(--text-primary)' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editPlano.PermiteRoteirizacao}
                  onChange={(e) => setEditPlano({ ...editPlano, PermiteRoteirizacao: e.target.checked })}
                />
                Libera Roteirização Inteligente Google
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editPlano.PermiteAcessoApp}
                  onChange={(e) => setEditPlano({ ...editPlano, PermiteAcessoApp: e.target.checked })}
                />
                Libera Acesso ao App do Motorista
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editPlano.PermiteGpsAoVivo}
                  onChange={(e) => setEditPlano({ ...editPlano, PermiteGpsAoVivo: e.target.checked })}
                />
                Libera Rastreamento GPS ao Vivo
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editPlano.PermiteImportacaoExcel}
                  onChange={(e) => setEditPlano({ ...editPlano, PermiteImportacaoExcel: e.target.checked })}
                />
                Libera Importação de Rotas via Excel
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editPlano.PermiteIntegracaoApi}
                  onChange={(e) => setEditPlano({ ...editPlano, PermiteIntegracaoApi: e.target.checked })}
                />
                Libera Integração via API
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editPlano.Destaque}
                  onChange={(e) => setEditPlano({ ...editPlano, Destaque: e.target.checked })}
                />
                Exibir selo &quot;Popular&quot;
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={editPlano.Ativo}
                  onChange={(e) => setEditPlano({ ...editPlano, Ativo: e.target.checked })}
                />
                Plano ativo para contratação
              </label>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '10px', marginTop: '6px' }}>
              <button
                onClick={() => setEditPlano(null)}
                style={{ padding: '9px 16px', borderRadius: '8px', border: '1px solid var(--border)', background: 'transparent', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600 }}
              >
                Cancelar
              </button>
              <button
                onClick={salvarPlano}
                disabled={salvandoPlano}
                style={{ padding: '9px 18px', borderRadius: '8px', border: 'none', background: '#8c2cf5', color: '#fff', cursor: 'pointer', fontWeight: 700 }}
              >
                {salvandoPlano ? 'Salvando...' : 'Salvar Plano'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
