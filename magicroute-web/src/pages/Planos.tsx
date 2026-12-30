import { useEffect, useState } from 'react';
import { Capacitor } from '@capacitor/core';
import {
  Check,
  X as XIcon,
  CreditCard,
  ShieldCheck,
  RefreshCw,
  AlertTriangle,
  ExternalLink,
  MessageCircle,
  Clock,
  Crown,
  Sparkles,
  Receipt,
  Building2,
  Upload,
  FileText,
  Trash2,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  useSubscription,
  formatarCentavos,
  isLimitUnlimited,
  PlanoAssinatura,
} from '../contexts/SubscriptionContext';
import {
  buscarGrupoEconomico,
  buscarHistoricoPagamentos,
  confirmarPagamentoInfinitePay,
  criarCheckoutInfinitePay,
  solicitarVinculoCnpjGrupo,
} from '../services/api';

interface PagamentoHistorico {
  ID: number;
  OrderNSU: string;
  CodigoPlano: string;
  NomePlano?: string;
  ValorCentavos: number;
  ValorPagoCentavos?: number | null;
  MetodoPagamento?: string | null;
  Parcelas?: number | null;
  Status: string;
  CheckoutUrl?: string | null;
  ReceiptUrl?: string | null;
  Observacoes?: string | null;
  CriadoEm: string;
  PagoEm?: string | null;
}

function formatarDataBR(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatarDataHoraBR(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatarLimite(valor: number): string {
  return isLimitUnlimited(valor) ? 'Ilimitado' : String(valor);
}

function statusBadgeStyle(status: string): { bg: string; color: string; label: string } {
  const s = String(status || '').toUpperCase();
  if (s === 'PAGO' || s === 'ACTIVE') return { bg: 'rgba(16,185,129,0.14)', color: '#059669', label: s === 'PAGO' ? 'Pago' : 'Ativa' };
  if (s === 'MANUAL') return { bg: 'rgba(59,130,246,0.14)', color: '#2563eb', label: 'Liberação Manual' };
  if (s === 'TRIAL') return { bg: 'rgba(140,44,245,0.14)', color: '#7c22e8', label: 'Período Trial' };
  if (s === 'PENDENTE') return { bg: 'rgba(245,158,11,0.16)', color: '#d97706', label: 'Pendente' };
  if (s === 'ESTORNADO') return { bg: 'rgba(239,68,68,0.14)', color: '#dc2626', label: 'Estornado' };
  if (s === 'CANCELADO' || s === 'CANCELED') return { bg: 'rgba(107,114,128,0.16)', color: '#4b5563', label: 'Cancelado' };
  if (s === 'FROZEN') return { bg: 'rgba(239,68,68,0.14)', color: '#dc2626', label: 'Congelada' };
  if (s === 'EXPIRED') return { bg: 'rgba(239,68,68,0.14)', color: '#dc2626', label: 'Vencida' };
  return { bg: 'rgba(239,68,68,0.12)', color: '#b91c1c', label: s || 'Indefinido' };
}

export default function Planos() {
  const { user } = useAuth();
  const { assinatura, planos, loading, erro, bloqueada, avisoVencimento, refreshSubscription } = useSubscription();

  const [historico, setHistorico] = useState<PagamentoHistorico[]>([]);
  const [loadingHist, setLoadingHist] = useState(false);
  const [checkoutLoadingPlano, setCheckoutLoadingPlano] = useState<string | null>(null);
  const [checkoutUrlGerado, setCheckoutUrlGerado] = useState<{ url: string; nomePlano: string; popupBloqueado: boolean } | null>(null);
  const [verificandoOrder, setVerificandoOrder] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tipo: 'ok' | 'erro' | 'info'; texto: string } | null>(null);
  const [erroGrupo, setErroGrupo] = useState<string | null>(null);

  // Grupo Econômico (Multi-CNPJ)
  const [grupoData, setGrupoData] = useState<{
    maxCnpjsAdicionais: number;
    cnpjsVinculadosAtivos: number;
    pendentes: number;
    vinculadas: Array<{ IDEmpresa: number; NomeEmpresa: string; CNPJ: string; VinculadoEm?: string }>;
    solicitacoes: Array<{
      ID: number;
      CnpjSolicitado: string;
      RazaoSocialSolicitada: string;
      ObservacaoCliente: string;
      Documentos: Array<{ nome: string; mimeType: string; tamanhoBytes: number }>;
      Status: string;
      MotivoDecisao: string;
      CriadoEm: string;
      AnalisadoEm?: string | null;
    }>;
  } | null>(null);
  const [cnpjGrupo, setCnpjGrupo] = useState('');
  const [razaoGrupo, setRazaoGrupo] = useState('');
  const [obsGrupo, setObsGrupo] = useState('');
  const [docsGrupo, setDocsGrupo] = useState<Array<{ nome: string; mimeType: string; tamanhoBytes: number; base64: string }>>([]);
  const [enviandoGrupo, setEnviandoGrupo] = useState(false);

  // Política Google Play Store: no APK distribuído pela Play Store não abrir pagamento externo
  const isPlayStoreApp = import.meta.env.VITE_PLAY_STORE === 'true' && Capacitor.isNativePlatform();

  const carregarGrupo = async () => {
    setErroGrupo(null);
    try {
      const data = await buscarGrupoEconomico();
      if (data) setGrupoData(data);
    } catch (err: any) {
      setErroGrupo(err?.message || 'Não foi possível carregar os dados do grupo econômico.');
    }
  };

  const carregarHistorico = async () => {
    setLoadingHist(true);
    try {
      const data = await buscarHistoricoPagamentos();
      setHistorico(Array.isArray(data) ? data : []);
    } catch {
      // ignora erro silenciosamente
    } finally {
      setLoadingHist(false);
    }
  };

  useEffect(() => {
    refreshSubscription();
    carregarHistorico();
    carregarGrupo();
  }, [refreshSubscription]);

  const handleAnexarDocsGrupo = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setFeedback(null);
    const novos: Array<{ nome: string; mimeType: string; tamanhoBytes: number; base64: string }> = [...docsGrupo];
    let totalBytes = novos.reduce((acc, item) => acc + Number(item.tamanhoBytes || 0), 0);
    const MAX_TOTAL_BYTES = 20 * 1024 * 1024;

    for (const file of Array.from(files)) {
      if (novos.length >= 4) {
        setFeedback({ tipo: 'erro', texto: 'Máximo de 4 documentos por solicitação.' });
        break;
      }
      if (file.size > 5 * 1024 * 1024) {
        setFeedback({ tipo: 'erro', texto: `O arquivo "${file.name}" excede o limite de 5 MB.` });
        continue;
      }
      if (totalBytes + file.size > MAX_TOTAL_BYTES) {
        setFeedback({ tipo: 'erro', texto: 'O total combinado dos documentos anexados não pode ultrapassar 20 MB.' });
        break;
      }
      const allowed = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!allowed.includes(file.type.toLowerCase())) {
        setFeedback({ tipo: 'erro', texto: `Formato não suportado em "${file.name}". Envie PDF, JPG, PNG ou WEBP.` });
        continue;
      }
      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error(`Não foi possível ler o arquivo "${file.name}".`));
          reader.readAsDataURL(file);
        });
        const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
        novos.push({
          nome: file.name,
          mimeType: file.type.toLowerCase(),
          tamanhoBytes: file.size,
          base64,
        });
        totalBytes += file.size;
      } catch (readErr: any) {
        setFeedback({
          tipo: 'erro',
          texto: readErr?.message || `Falha ao ler o arquivo "${file.name}". Tente novamente.`,
        });
      }
    }
    setDocsGrupo(novos);
  };

  const handleEnviarSolicitacaoGrupo = async () => {
    setFeedback(null);
    if (!cnpjGrupo.trim() || !razaoGrupo.trim()) {
      setFeedback({ tipo: 'erro', texto: 'Informe o CNPJ e a Razão Social da empresa do grupo.' });
      return;
    }
    if (docsGrupo.length === 0) {
      setFeedback({ tipo: 'erro', texto: 'Anexe os documentos das empresas e o quadro societário para comprovação.' });
      return;
    }
    setEnviandoGrupo(true);
    try {
      const res = await solicitarVinculoCnpjGrupo({
        cnpj: cnpjGrupo,
        razaoSocial: razaoGrupo,
        observacao: obsGrupo,
        documentos: docsGrupo.map((d) => ({ nome: d.nome, mimeType: d.mimeType, base64: d.base64 })),
      });
      if (res?.sucesso) {
        setFeedback({ tipo: 'ok', texto: res.mensagem || 'Solicitação enviada para análise!' });
        setCnpjGrupo('');
        setRazaoGrupo('');
        setObsGrupo('');
        setDocsGrupo([]);
        await carregarGrupo();
      } else {
        setFeedback({ tipo: 'erro', texto: res?.mensagem || 'Não foi possível enviar a solicitação.' });
      }
    } catch (err: any) {
      setFeedback({ tipo: 'erro', texto: err?.message || 'Erro ao enviar solicitação.' });
    } finally {
      setEnviandoGrupo(false);
    }
  };

  const handlePagarInfinitePay = async (plano: PlanoAssinatura) => {
    setFeedback(null);
    setCheckoutUrlGerado(null);
    setCheckoutLoadingPlano(plano.CodigoPlano);
    try {
      const res = await criarCheckoutInfinitePay(plano.CodigoPlano);
      if (res?.sucesso && res?.checkoutUrl) {
        const win = window.open(res.checkoutUrl, '_blank', 'noopener,noreferrer');
        const popupBloqueado = !win;
        setCheckoutUrlGerado({
          url: res.checkoutUrl,
          nomePlano: plano.NomeExibicao,
          popupBloqueado,
        });
        setFeedback({
          tipo: 'info',
          texto: popupBloqueado
            ? `Link de pagamento gerado para o plano ${plano.NomeExibicao}! Seu navegador bloqueou a abertura automática — clique no botão abaixo para abrir a página da InfinitePay.`
            : `Link de pagamento gerado para o plano ${plano.NomeExibicao}! Conclua o pagamento via PIX ou Cartão na aba da InfinitePay.`,
        });
        carregarHistorico();
      } else {
        setFeedback({ tipo: 'erro', texto: res?.mensagem || 'Não foi possível gerar o link de pagamento.' });
      }
    } catch (err: any) {
      setFeedback({ tipo: 'erro', texto: err?.message || 'Erro ao iniciar checkout InfinitePay.' });
    } finally {
      setCheckoutLoadingPlano(null);
    }
  };

  const handleVerificarPedido = async (orderNsu: string) => {
    setFeedback(null);
    setVerificandoOrder(orderNsu);
    try {
      const res = await confirmarPagamentoInfinitePay({ order_nsu: orderNsu });
      if (res?.pago) {
        setFeedback({ tipo: 'ok', texto: res.mensagem || 'Pagamento confirmado! Assinatura atualizada.' });
        await Promise.all([refreshSubscription(), carregarHistorico()]);
      } else {
        setFeedback({
          tipo: 'info',
          texto: res?.mensagem || 'Pagamento ainda consta como pendente na InfinitePay.',
        });
      }
    } catch (err: any) {
      setFeedback({ tipo: 'erro', texto: err?.message || 'Erro ao verificar pagamento.' });
    } finally {
      setVerificandoOrder(null);
    }
  };

  const handleWhatsApp = (plano?: PlanoAssinatura) => {
    const fone = String(assinatura?.whatsappSuporte || '').replace(/\D/g, '');
    if (!fone) {
      setFeedback({ tipo: 'info', texto: 'Número de WhatsApp de suporte ainda não configurado pelo administrador.' });
      return;
    }
    const planoTxt = plano ? `o plano *${plano.NomeExibicao}* (${formatarCentavos(plano.PrecoCentavos)}/mês)` : 'minha assinatura do MagicRoute';
    const msg = `Olá! Gostaria de contratar/renovar ${planoTxt} para a empresa *${user?.nomeEmpresa || ''}* (CNPJ: ${user?.cnpj || ''}, ID #${user?.idEmpresa || ''}).`;
    window.open(`https://wa.me/${fone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  };

  const renderUsoCard = (label: string, atual: number, limite: number) => {
    const ilimitado = isLimitUnlimited(limite);
    const pct = ilimitado ? 20 : Math.min(100, limite > 0 ? Math.round((atual / limite) * 100) : 100);
    const critico = !ilimitado && atual >= limite;
    return (
      <div
        style={{
          background: 'var(--bg-primary)',
          border: `1px solid ${critico ? '#ef4444' : 'var(--border)'}`,
          borderRadius: '10px',
          padding: '12px 14px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>{label}</span>
          <span style={{ fontSize: '0.82rem', fontWeight: 700, color: critico ? '#dc2626' : 'var(--text-primary)' }}>
            {atual} / {formatarLimite(limite)}
          </span>
        </div>
        <div style={{ height: '6px', borderRadius: '999px', background: 'var(--bg-tertiary)', overflow: 'hidden' }}>
          <div
            style={{
              width: `${pct}%`,
              height: '100%',
              background: critico ? '#ef4444' : ilimitado ? '#10b981' : '#8c2cf5',
              transition: 'width 0.3s ease',
            }}
          />
        </div>
      </div>
    );
  };

  const statusAtualBadge = assinatura?.cortesiaVitalicia
    ? { bg: 'rgba(16,185,129,0.16)', color: '#059669', label: 'Cortesia Vitalícia' }
    : statusBadgeStyle(assinatura?.statusEfetivo || 'active');

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '1280px', width: '100%', margin: '0 auto' }}>
      {/* Cabeçalho */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '10px' }}>
            <CreditCard size={26} color="#8c2cf5" />
            Planos e Assinatura
          </h1>
          <p style={{ margin: '4px 0 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
            Planos mensais (30 dias) com pagamento seguro via PIX ou Cartão de Crédito pela InfinitePay.
          </p>
        </div>

        <button
          onClick={() => {
            refreshSubscription();
            carregarHistorico();
            carregarGrupo();
          }}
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
            cursor: 'pointer',
            fontWeight: 600,
            fontSize: '0.84rem',
          }}
        >
          <RefreshCw size={15} className={loading ? 'spin' : ''} />
          Atualizar status
        </button>
      </div>

      {/* Alerta de bloqueio ou aviso de vencimento */}
      {bloqueada && (
        <div
          style={{
            background: 'rgba(239,68,68,0.12)',
            border: '1px solid #ef4444',
            borderRadius: '12px',
            padding: '16px 20px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            color: '#b91c1c',
          }}
        >
          <AlertTriangle size={24} style={{ flexShrink: 0 }} />
          <div style={{ flex: 1 }}>
            <strong style={{ display: 'block', fontSize: '0.96rem' }}>Acesso suspenso por vencimento da assinatura</strong>
            <span style={{ fontSize: '0.86rem' }}>
              {assinatura?.motivoBloqueio || 'Escolha um plano abaixo e conclua o pagamento via PIX ou Cartão para liberar todos os módulos na hora.'}
            </span>
          </div>
        </div>
      )}

      {!bloqueada && avisoVencimento && assinatura && (
        <div
          style={{
            background: 'rgba(245,158,11,0.14)',
            border: '1px solid #f59e0b',
            borderRadius: '12px',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            color: '#92400e',
          }}
        >
          <Clock size={22} style={{ flexShrink: 0 }} />
          <div>
            <strong>Atenção:</strong> sua assinatura vence em{' '}
            <strong>
              {assinatura.diasRestantes <= 0
                ? 'hoje'
                : assinatura.diasRestantes === 1
                ? '1 dia'
                : `${assinatura.diasRestantes} dias`}
            </strong>{' '}
            ({formatarDataBR(assinatura.dataVencimento)}). Ao renovar o mesmo plano adiantado, os +30 dias são somados à data atual sem perder nenhum dia.
          </div>
        </div>
      )}

      {feedback && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            fontSize: '0.88rem',
            fontWeight: 600,
            background:
              feedback.tipo === 'ok'
                ? 'rgba(16,185,129,0.14)'
                : feedback.tipo === 'erro'
                ? 'rgba(239,68,68,0.14)'
                : 'rgba(140,44,245,0.12)',
            color: feedback.tipo === 'ok' ? '#047857' : feedback.tipo === 'erro' ? '#b91c1c' : '#6d28d9',
            border: `1px solid ${feedback.tipo === 'ok' ? '#10b981' : feedback.tipo === 'erro' ? '#ef4444' : '#8c2cf5'}`,
            display: 'flex',
            flexDirection: 'column',
            gap: '10px',
          }}
        >
          <span>{feedback.texto}</span>
          {checkoutUrlGerado && (
            <div>
              <a
                href={checkoutUrlGerado.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '8px',
                  padding: '9px 16px',
                  borderRadius: '8px',
                  background: '#8c2cf5',
                  color: '#ffffff',
                  textDecoration: 'none',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                }}
              >
                <ExternalLink size={15} />
                Abrir página de pagamento InfinitePay ({checkoutUrlGerado.nomePlano})
              </a>
            </div>
          )}
        </div>
      )}

      {assinatura?.cortesiaVitalicia && (
        <div
          style={{
            background: 'rgba(16,185,129,0.12)',
            border: '1px solid #10b981',
            borderRadius: '12px',
            padding: '14px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            color: '#047857',
            fontSize: '0.88rem',
          }}
        >
          <Crown size={22} style={{ flexShrink: 0 }} />
          <div>
            <strong>Cortesia Vitalícia ativa nesta empresa!</strong>
            <div style={{ fontSize: '0.82rem', marginTop: '2px' }}>
              Seu acesso está liberado permanentemente sem vencimento e sem necessidade de pagamento mensal.
            </div>
          </div>
        </div>
      )}

      {/* Resumo do Plano Atual + Uso */}
      {assinatura && (
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
            borderRadius: '14px',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '18px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.78rem', textTransform: 'uppercase', fontWeight: 700, color: 'var(--text-secondary)', letterSpacing: '0.05em' }}>
                  Plano Atual
                </span>
                <span
                  style={{
                    background: statusAtualBadge.bg,
                    color: statusAtualBadge.color,
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    padding: '3px 10px',
                    borderRadius: '999px',
                  }}
                >
                  {statusAtualBadge.label}
                </span>
              </div>
              <h2 style={{ margin: '4px 0 0 0', fontSize: '1.35rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                {assinatura.plano.NomeExibicao}{' '}
                <span style={{ fontSize: '0.95rem', fontWeight: 600, color: '#8c2cf5' }}>
                  {assinatura.statusEfetivo === 'trial' && !bloqueada && !assinatura.cortesiaVitalicia
                    ? '(Avaliação gratuita)'
                    : `(${formatarCentavos(assinatura.plano.PrecoCentavos)}/mês)`}
                </span>
              </h2>
              {assinatura.statusEfetivo === 'trial' && !bloqueada && !assinatura.cortesiaVitalicia && (
                <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                  Período de avaliação ativo — todos os recursos (roteirização, App do Motorista, GPS ao vivo e Excel) estão liberados para teste.
                </p>
              )}
            </div>

            <div style={{ textAlign: 'right' }}>
              <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', fontWeight: 600 }}>Vencimento</div>
              <div style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)' }}>
                {assinatura.cortesiaVitalicia ? 'Vitalício (Cortesia)' : formatarDataBR(assinatura.dataVencimento)}
              </div>
              {!assinatura.cortesiaVitalicia && (
                <div style={{ fontSize: '0.76rem', color: assinatura.diasRestantes <= 7 ? '#d97706' : 'var(--text-secondary)' }}>
                  {assinatura.diasRestantes < 0
                    ? `Vencido há ${Math.abs(assinatura.diasRestantes)} dia(s)`
                    : assinatura.diasRestantes === 0
                    ? 'Vence hoje'
                    : `${assinatura.diasRestantes} dia(s) restante(s)`}
                </div>
              )}
            </div>
          </div>

          {/* Barras de Uso */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
            {renderUsoCard('Motoristas Ativos', assinatura.uso.motoristasAtivos, assinatura.plano.MaxMotoristas)}
            {renderUsoCard('Administradores Ativos', assinatura.uso.adminsAtivos, assinatura.plano.MaxAdmins)}
            {renderUsoCard('Veículos Cadastrados', assinatura.uso.veiculos, assinatura.plano.MaxVeiculos)}
            {renderUsoCard('Rotas no Mês Atual', assinatura.uso.rotasMes, assinatura.plano.MaxRotasMes)}
          </div>

          {assinatura.ehEmpresaVinculada && assinatura.titularGrupo && (
            <div
              style={{
                background: 'rgba(140,44,245,0.09)',
                border: '1px solid #8c2cf5',
                borderRadius: '10px',
                padding: '14px 16px',
                display: 'flex',
                alignItems: 'center',
                gap: '12px',
                color: 'var(--text-primary)',
                fontSize: '0.88rem',
              }}
            >
              <Building2 size={22} color="#8c2cf5" style={{ flexShrink: 0 }} />
              <div>
                <strong>Empresa vinculada ao Grupo Econômico (sem cobrança individual)</strong>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: '2px' }}>
                  Esta empresa consome o plano <strong>{assinatura.plano.NomeExibicao}</strong> sob responsabilidade da empresa titular{' '}
                  <strong>{assinatura.titularGrupo.nomeEmpresa}</strong> ({assinatura.titularGrupo.cnpj}).
                </div>
              </div>
            </div>
          )}

          {!assinatura.ehEmpresaVinculada && (assinatura.cnpjsVinculadosAtivos || 0) > 0 && (
            <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
              * Uso consolidado do grupo econômico (esta empresa titular + {assinatura.cnpjsVinculadosAtivos} CNPJ(s) vinculado(s)).
            </div>
          )}
        </div>
      )}

      {/* Aviso Play Store (se aplicável) */}
      {isPlayStoreApp && !assinatura?.ehEmpresaVinculada && (
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            padding: '18px 20px',
            fontSize: '0.9rem',
            color: 'var(--text-primary)',
          }}
        >
          <strong>Gerenciamento de Assinatura via Web:</strong> Para contratar ou renovar seu plano, acesse o painel administrativo pelo navegador em{' '}
          <strong>magicroute.startapp.net.br</strong>.
        </div>
      )}

      {/* Grade dos Planos Mensais (oculta para empresas filiais vinculadas a um titular) */}
      {!assinatura?.ehEmpresaVinculada && (
      <div>
        <h2 style={{ margin: '0 0 14px 0', fontSize: '1.15rem', fontWeight: 700, color: 'var(--text-primary)' }}>
          Escolha ou renove seu plano mensal
        </h2>

        {assinatura && !assinatura.infinitePayConfigurado && !isPlayStoreApp && (
          <div
            style={{
              marginBottom: '14px',
              padding: '12px 16px',
              borderRadius: '10px',
              background: 'rgba(245,158,11,0.14)',
              border: '1px solid #f59e0b',
              color: '#92400e',
              fontSize: '0.85rem',
              fontWeight: 600,
            }}
          >
            Checkout online InfinitePay ainda não ativado no servidor (verifique <code>INFINITEPAY_HANDLE</code> e <code>INFINITEPAY_API_KEY</code> no <code>.env</code> da VPS e reinicie o PM2).
          </div>
        )}

        {erro && (
          <div
            style={{
              marginBottom: '14px',
              padding: '12px 16px',
              borderRadius: '10px',
              background: 'rgba(239,68,68,0.12)',
              border: '1px solid #ef4444',
              color: '#b91c1c',
              fontSize: '0.86rem',
              fontWeight: 600,
            }}
          >
            Erro ao carregar planos: {erro}. Clique em &quot;Atualizar status&quot; para tentar novamente.
          </div>
        )}

        {!loading && planos.length === 0 && !erro && (
          <div
            style={{
              padding: '24px',
              borderRadius: '12px',
              border: '1px solid var(--border)',
              background: 'var(--bg-secondary)',
              color: 'var(--text-secondary)',
              fontSize: '0.88rem',
              textAlign: 'center',
            }}
          >
            Nenhum plano disponível encontrado. Clique em &quot;Atualizar status&quot; acima.
          </div>
        )}

        {loading && planos.length === 0 && (
          <div
            style={{
              padding: '24px',
              borderRadius: '12px',
              border: '1px solid var(--border)',
              background: 'var(--bg-secondary)',
              color: 'var(--text-secondary)',
              fontSize: '0.88rem',
              textAlign: 'center',
            }}
          >
            Carregando planos disponíveis...
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(235px, 1fr))', gap: '16px' }}>
          {(() => {
            const temPlanoParaRenovar = Boolean(
              assinatura?.codigoPlano && planos.some((p) => p.CodigoPlano === assinatura.codigoPlano)
            );

            return planos.map((plano) => {
            const ehAtual = assinatura?.codigoPlano === plano.CodigoPlano;
            const mostrarPopular = Boolean(plano.Destaque) && !temPlanoParaRenovar;
            const pagandoEste = checkoutLoadingPlano === plano.CodigoPlano;
            const bordaDestaque = ehAtual
              ? '2px solid #10b981'
              : mostrarPopular
              ? '2px solid #8c2cf5'
              : '1px solid var(--border)';

            return (
              <div
                key={plano.CodigoPlano}
                style={{
                  background: 'var(--bg-secondary)',
                  border: bordaDestaque,
                  borderRadius: '14px',
                  padding: '20px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '14px',
                  position: 'relative',
                  boxShadow: mostrarPopular
                    ? '0 8px 24px rgba(140,44,245,0.12)'
                    : ehAtual
                    ? '0 4px 16px rgba(16,185,129,0.08)'
                    : 'none',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                  <h3 style={{ margin: 0, fontSize: '1.12rem', fontWeight: 800, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {plano.CodigoPlano === 'diamante' && <Crown size={17} color="#f59e0b" />}
                    {plano.NomeExibicao}
                  </h3>
                  {ehAtual ? (
                    <span style={{ background: 'rgba(16,185,129,0.16)', color: '#059669', fontSize: '0.68rem', fontWeight: 700, padding: '3px 8px', borderRadius: '999px' }}>
                      Atual
                    </span>
                  ) : mostrarPopular ? (
                    <span style={{ background: '#8c2cf5', color: '#fff', fontSize: '0.68rem', fontWeight: 700, padding: '3px 8px', borderRadius: '999px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                      <Sparkles size={11} /> Popular
                    </span>
                  ) : null}
                </div>

                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--text-secondary)', minHeight: '36px', lineHeight: 1.4 }}>
                  {plano.Descricao}
                </p>

                <div>
                  <span style={{ fontSize: '1.65rem', fontWeight: 800, color: 'var(--text-primary)' }}>
                    {formatarCentavos(plano.PrecoCentavos)}
                  </span>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}> / 30 dias</span>
                </div>

                <div style={{ borderTop: '1px solid var(--border)', paddingTop: '12px', display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.82rem', color: 'var(--text-primary)', flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={15} color="#10b981" />
                    <span>
                      <strong>{formatarLimite(plano.MaxMotoristas)}</strong> motorista(s) ativo(s)
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={15} color="#10b981" />
                    <span>
                      <strong>{formatarLimite(plano.MaxAdmins)}</strong> administrador(es)
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={15} color="#10b981" />
                    <span>
                      <strong>{formatarLimite(plano.MaxVeiculos)}</strong> veículo(s)
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <Check size={15} color="#10b981" />
                    <span>
                      <strong>{formatarLimite(plano.MaxRotasMes)}</strong> rotas por mês
                    </span>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: plano.PermiteRoteirizacao ? 1 : 0.55 }}>
                    {plano.PermiteRoteirizacao ? <Check size={15} color="#10b981" /> : <XIcon size={15} color="#ef4444" />}
                    <span>Roteirização inteligente Google</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: plano.PermiteAcessoApp ? 1 : 0.55 }}>
                    {plano.PermiteAcessoApp ? <Check size={15} color="#10b981" /> : <XIcon size={15} color="#ef4444" />}
                    <span>Acesso ao App do Motorista</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: plano.PermiteGpsAoVivo ? 1 : 0.55 }}>
                    {plano.PermiteGpsAoVivo ? <Check size={15} color="#10b981" /> : <XIcon size={15} color="#ef4444" />}
                    <span>Rastreamento GPS ao vivo</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: plano.PermiteImportacaoExcel ? 1 : 0.55 }}>
                    {plano.PermiteImportacaoExcel ? <Check size={15} color="#10b981" /> : <XIcon size={15} color="#ef4444" />}
                    <span>Importação de cargas via Excel</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: plano.PermiteIntegracaoApi ? 1 : 0.55 }}>
                    {plano.PermiteIntegracaoApi ? <Check size={15} color="#10b981" /> : <XIcon size={15} color="#ef4444" />}
                    <span>Integração via API</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', opacity: (plano.MaxCnpjsAdicionais || 0) > 0 ? 1 : 0.55 }}>
                    {(plano.MaxCnpjsAdicionais || 0) > 0 ? <Check size={15} color="#10b981" /> : <XIcon size={15} color="#ef4444" />}
                    <span>
                      {(plano.MaxCnpjsAdicionais || 0) > 0
                        ? `Até +${plano.MaxCnpjsAdicionais} CNPJs do mesmo grupo`
                        : 'CNPJs adicionais do grupo'}
                    </span>
                  </div>
                </div>

                {!isPlayStoreApp && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '6px' }}>
                    <button
                      onClick={() => handlePagarInfinitePay(plano)}
                      disabled={
                        Boolean(checkoutLoadingPlano) ||
                        !assinatura?.infinitePayConfigurado ||
                        Boolean(assinatura?.cortesiaVitalicia)
                      }
                      style={{
                        width: '100%',
                        padding: '11px 14px',
                        borderRadius: '9px',
                        border: 'none',
                        background: assinatura?.cortesiaVitalicia
                          ? '#059669'
                          : ehAtual
                          ? '#059669'
                          : mostrarPopular
                          ? '#8c2cf5'
                          : '#111827',
                        color: '#ffffff',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                        cursor:
                          Boolean(checkoutLoadingPlano) ||
                          !assinatura?.infinitePayConfigurado ||
                          Boolean(assinatura?.cortesiaVitalicia)
                            ? 'not-allowed'
                            : 'pointer',
                        opacity: !assinatura?.infinitePayConfigurado || assinatura?.cortesiaVitalicia ? 0.65 : 1,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '8px',
                      }}
                      title={
                        assinatura?.cortesiaVitalicia
                          ? 'Empresa possui Cortesia Vitalícia ativa — pagamento não necessário'
                          : !assinatura?.infinitePayConfigurado
                          ? 'InfinitePay ainda não configurada no servidor'
                          : 'Pagar com PIX ou Cartão via InfinitePay'
                      }
                    >
                      <CreditCard size={16} />
                      {assinatura?.cortesiaVitalicia
                        ? 'Cortesia Vitalícia ativa'
                        : pagandoEste
                        ? 'Gerando link...'
                        : ehAtual
                        ? 'Renovar (+30 dias)'
                        : 'Pagar PIX / Cartão'}
                    </button>

                    {assinatura?.whatsappSuporte && (
                      <button
                        onClick={() => handleWhatsApp(plano)}
                        style={{
                          width: '100%',
                          padding: '8px 12px',
                          borderRadius: '8px',
                          border: '1px solid #10b981',
                          background: 'transparent',
                          color: '#059669',
                          fontWeight: 600,
                          fontSize: '0.78rem',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: '6px',
                        }}
                      >
                        <MessageCircle size={14} />
                        Pagar via WhatsApp
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          });
          })()}
        </div>

        <div style={{ marginTop: '12px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
          <ShieldCheck size={16} color="#10b981" />
          <span>
            Pagamento processado com segurança pela <strong>InfinitePay</strong> (PIX com aprovação instantânea ou Cartão de Crédito).
            A confirmação é validada automaticamente pelo servidor.
          </span>
        </div>
      </div>
      )}

      {/* Grupo Econômico — CNPJs Adicionais sob o mesmo plano */}
      {!assinatura?.ehEmpresaVinculada && (
        <div
          style={{
            background: 'var(--bg-secondary)',
            border: '1px solid var(--border)',
            borderRadius: '14px',
            padding: '20px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: '16px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.08rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Building2 size={19} color="#8c2cf5" />
                CNPJs do Mesmo Grupo Econômico
              </h3>
              <p style={{ margin: '4px 0 0 0', fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                Inclua outras empresas do seu grupo para consumirem este mesmo plano sem cobrança individual (sujeito à comprovação societária e aprovação).
              </p>
            </div>
            {(assinatura?.plano?.MaxCnpjsAdicionais || 0) > 0 && (
              <span
                style={{
                  background: 'rgba(140,44,245,0.12)',
                  color: '#7c22e8',
                  padding: '5px 12px',
                  borderRadius: '999px',
                  fontSize: '0.78rem',
                  fontWeight: 700,
                }}
              >
                {grupoData?.cnpjsVinculadosAtivos ?? 0} / {assinatura?.plano?.MaxCnpjsAdicionais} CNPJ(s) vinculados
                {(grupoData?.pendentes || 0) > 0 ? ` (+${grupoData?.pendentes} em análise)` : ''}
              </span>
            )}
          </div>

          {erroGrupo && (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: '9px',
                background: 'rgba(239,68,68,0.12)',
                border: '1px solid #ef4444',
                color: '#b91c1c',
                fontSize: '0.82rem',
                fontWeight: 600,
              }}
            >
              {erroGrupo}
            </div>
          )}

          {/* Empresas já vinculadas — sempre visíveis quando houver, mesmo se MaxCnpjsAdicionais <= 0 */}
          {grupoData && grupoData.vinculadas.length > 0 && (
            <div>
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-secondary)', marginBottom: '8px' }}>
                CNPJs ativos consumindo este plano ({grupoData.vinculadas.length}):
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                {grupoData.vinculadas.map((v) => (
                  <div
                    key={v.IDEmpresa}
                    style={{
                      padding: '10px 14px',
                      borderRadius: '9px',
                      background: 'rgba(16,185,129,0.1)',
                      border: '1px solid #10b981',
                      fontSize: '0.82rem',
                    }}
                  >
                    <strong style={{ color: 'var(--text-primary)' }}>#{v.IDEmpresa} — {v.NomeEmpresa}</strong>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>{v.CNPJ}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {(assinatura?.plano?.MaxCnpjsAdicionais || 0) <= 0 ? (
            <div
              style={{
                padding: '14px 16px',
                borderRadius: '10px',
                background: 'var(--bg-primary)',
                border: '1px dashed var(--border)',
                fontSize: '0.84rem',
                color: 'var(--text-secondary)',
              }}
            >
              A vinculação de CNPJs adicionais do mesmo grupo econômico está disponível nos planos{' '}
              <strong>Ouro (até +2 CNPJs)</strong> e <strong>Diamante (até +5 CNPJs)</strong>.
            </div>
          ) : (
            <>
              {/* Formulário de nova solicitação */}
              {grupoData && grupoData.cnpjsVinculadosAtivos + grupoData.pendentes < (assinatura?.plano?.MaxCnpjsAdicionais || 0) && (
                <div
                  style={{
                    background: 'var(--bg-primary)',
                    border: '1px solid var(--border)',
                    borderRadius: '12px',
                    padding: '16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '12px',
                  }}
                >
                  <div style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-primary)' }}>
                    Solicitar inclusão de novo CNPJ do grupo
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '10px' }}>
                    <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      CNPJ da empresa do grupo *
                      <input
                        value={cnpjGrupo}
                        onChange={(e) => setCnpjGrupo(e.target.value)}
                        placeholder="00.000.000/0001-00"
                        style={{ width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                      />
                    </label>
                    <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                      Razão Social / Nome da empresa *
                      <input
                        value={razaoGrupo}
                        onChange={(e) => setRazaoGrupo(e.target.value)}
                        placeholder="Ex: Empresa Filial Ltda"
                        style={{ width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                      />
                    </label>
                  </div>

                  <label style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Observações (opcional)
                    <input
                      value={obsGrupo}
                      onChange={(e) => setObsGrupo(e.target.value)}
                      placeholder="Ex: Mesmos sócios da matriz — contrato social em anexo"
                      style={{ width: '100%', marginTop: '4px', padding: '8px 10px', borderRadius: '7px', border: '1px solid var(--border)', background: 'var(--bg-secondary)', color: 'var(--text-primary)', boxSizing: 'border-box' }}
                    />
                  </label>

                  <div>
                    <div style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-secondary)', marginBottom: '6px' }}>
                      Documentos comprobatórios (Cartão CNPJ e Contrato Social / Quadro Societário — PDF, JPG ou PNG, até 4 arquivos de 5 MB) *
                    </div>
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '8px',
                        padding: '8px 14px',
                        borderRadius: '8px',
                        border: '1px dashed #8c2cf5',
                        color: '#7c22e8',
                        fontWeight: 700,
                        fontSize: '0.8rem',
                        cursor: 'pointer',
                      }}
                    >
                      <Upload size={15} />
                      Anexar documentos
                      <input
                        type="file"
                        multiple
                        accept=".pdf,image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleAnexarDocsGrupo(e.target.files);
                          e.target.value = '';
                        }}
                      />
                    </label>

                    {docsGrupo.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '10px' }}>
                        {docsGrupo.map((d, i) => (
                          <div
                            key={`${d.nome}-${i}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '6px 10px',
                              borderRadius: '7px',
                              background: 'var(--bg-secondary)',
                              border: '1px solid var(--border)',
                              fontSize: '0.76rem',
                              color: 'var(--text-primary)',
                            }}
                          >
                            <FileText size={14} color="#8c2cf5" />
                            <span>{d.nome} ({Math.max(1, Math.round(d.tamanhoBytes / 1024))} KB)</span>
                            <button
                              type="button"
                              onClick={() => setDocsGrupo((prev) => prev.filter((_, idx) => idx !== i))}
                              style={{ border: 'none', background: 'none', cursor: 'pointer', color: '#dc2626', display: 'flex', padding: 0 }}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <button
                      onClick={handleEnviarSolicitacaoGrupo}
                      disabled={enviandoGrupo}
                      style={{
                        padding: '10px 18px',
                        borderRadius: '9px',
                        border: 'none',
                        background: '#8c2cf5',
                        color: '#ffffff',
                        fontWeight: 700,
                        fontSize: '0.84rem',
                        cursor: enviandoGrupo ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {enviandoGrupo ? 'Enviando documentos...' : 'Enviar para Análise e Aprovação'}
                    </button>
                  </div>
                </div>
              )}

              {/* Histórico de solicitações enviadas */}
              {grupoData && grupoData.solicitacoes.length > 0 && (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                    <thead>
                      <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                        <th style={{ padding: '8px' }}>Data</th>
                        <th style={{ padding: '8px' }}>CNPJ / Razão Social</th>
                        <th style={{ padding: '8px' }}>Documentos</th>
                        <th style={{ padding: '8px' }}>Status</th>
                        <th style={{ padding: '8px' }}>Retorno da Análise</th>
                      </tr>
                    </thead>
                    <tbody>
                      {grupoData.solicitacoes.map((s) => (
                        <tr key={s.ID} style={{ borderBottom: '1px solid var(--border)' }}>
                          <td style={{ padding: '8px', color: 'var(--text-primary)' }}>{formatarDataBR(s.CriadoEm)}</td>
                          <td style={{ padding: '8px', color: 'var(--text-primary)' }}>
                            <strong>{s.RazaoSocialSolicitada}</strong>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-secondary)' }}>{s.CnpjSolicitado}</div>
                          </td>
                          <td style={{ padding: '8px', color: 'var(--text-secondary)' }}>
                            {s.Documentos.length} arquivo(s)
                          </td>
                          <td style={{ padding: '8px', fontWeight: 700 }}>
                            <span
                              style={{
                                padding: '3px 9px',
                                borderRadius: '999px',
                                fontSize: '0.72rem',
                                background:
                                  s.Status === 'APROVADO'
                                    ? 'rgba(16,185,129,0.14)'
                                    : s.Status === 'PENDENTE'
                                    ? 'rgba(245,158,11,0.16)'
                                    : 'rgba(239,68,68,0.14)',
                                color:
                                  s.Status === 'APROVADO'
                                    ? '#059669'
                                    : s.Status === 'PENDENTE'
                                    ? '#d97706'
                                    : '#dc2626',
                              }}
                            >
                              {s.Status === 'PENDENTE' ? 'Em Análise' : s.Status}
                            </span>
                          </td>
                          <td style={{ padding: '8px', color: 'var(--text-secondary)' }}>
                            {s.MotivoDecisao || (s.Status === 'PENDENTE' ? 'Aguardando aprovação do administrador' : '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Histórico de Pagamentos (oculto para empresas filiais vinculadas) */}
      {!assinatura?.ehEmpresaVinculada && (
      <div
        style={{
          background: 'var(--bg-secondary)',
          border: '1px solid var(--border)',
          borderRadius: '14px',
          padding: '20px 24px',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
          <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Receipt size={18} color="#8c2cf5" />
            Histórico de Pagamentos
          </h3>
          {loadingHist && <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>Carregando...</span>}
        </div>

        {historico.length === 0 ? (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
            Nenhum pagamento registrado para esta empresa até o momento.
          </p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.83rem' }}>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border)', textAlign: 'left', color: 'var(--text-secondary)' }}>
                  <th style={{ padding: '10px 8px' }}>Data</th>
                  <th style={{ padding: '10px 8px' }}>Plano</th>
                  <th style={{ padding: '10px 8px' }}>Valor</th>
                  <th style={{ padding: '10px 8px' }}>Método</th>
                  <th style={{ padding: '10px 8px' }}>Status</th>
                  <th style={{ padding: '10px 8px', textAlign: 'right' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {historico.map((item) => {
                  const badge = statusBadgeStyle(item.Status);
                  const isPendente = String(item.Status).toUpperCase() === 'PENDENTE';
                  return (
                    <tr key={item.ID} style={{ borderBottom: '1px solid var(--border)' }}>
                      <td style={{ padding: '10px 8px', color: 'var(--text-primary)' }}>
                        {formatarDataHoraBR(item.PagoEm || item.CriadoEm)}
                      </td>
                      <td style={{ padding: '10px 8px', fontWeight: 600, color: 'var(--text-primary)' }}>
                        {item.NomePlano || item.CodigoPlano}
                      </td>
                      <td style={{ padding: '10px 8px', color: 'var(--text-primary)', fontWeight: 600 }}>
                        {formatarCentavos(item.ValorPagoCentavos || item.ValorCentavos)}
                      </td>
                      <td style={{ padding: '10px 8px', color: 'var(--text-secondary)', textTransform: 'uppercase', fontSize: '0.76rem' }}>
                        {item.MetodoPagamento === 'pix'
                          ? 'PIX'
                          : item.MetodoPagamento === 'credit_card'
                          ? `Cartão${item.Parcelas && item.Parcelas > 1 ? ` (${item.Parcelas}x)` : ''}`
                          : item.MetodoPagamento === 'manual_admin'
                          ? 'Manual Admin'
                          : item.MetodoPagamento || 'InfinitePay'}
                      </td>
                      <td style={{ padding: '10px 8px' }}>
                        <span
                          style={{
                            background: badge.bg,
                            color: badge.color,
                            padding: '3px 9px',
                            borderRadius: '999px',
                            fontSize: '0.74rem',
                            fontWeight: 700,
                          }}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td style={{ padding: '10px 8px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                          {isPendente && !isPlayStoreApp && (
                            <>
                              {item.CheckoutUrl && (
                                <a
                                  href={item.CheckoutUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    color: '#8c2cf5',
                                    fontWeight: 600,
                                    textDecoration: 'none',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: '4px',
                                  }}
                                >
                                  Pagar <ExternalLink size={13} />
                                </a>
                              )}
                              <button
                                onClick={() => handleVerificarPedido(item.OrderNSU)}
                                disabled={verificandoOrder === item.OrderNSU}
                                style={{
                                  padding: '5px 10px',
                                  borderRadius: '6px',
                                  border: '1px solid var(--border)',
                                  background: 'var(--bg-primary)',
                                  color: 'var(--text-primary)',
                                  cursor: 'pointer',
                                  fontSize: '0.76rem',
                                  fontWeight: 600,
                                }}
                              >
                                {verificandoOrder === item.OrderNSU ? 'Verificando...' : 'Já paguei (Verificar)'}
                              </button>
                            </>
                          )}
                          {item.ReceiptUrl && (
                            <a
                              href={item.ReceiptUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              style={{
                                color: '#059669',
                                fontWeight: 600,
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              Comprovante <ExternalLink size={13} />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      )}
    </div>
  );
}
