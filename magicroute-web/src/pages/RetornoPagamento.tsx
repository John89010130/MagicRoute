import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { CheckCircle2, Clock, AlertCircle, RefreshCw, ArrowRight } from 'lucide-react';
import { confirmarPagamentoInfinitePay } from '../services/api';
import { useSubscription } from '../contexts/SubscriptionContext';

export default function RetornoPagamento() {
  const location = useLocation();
  const navigate = useNavigate();
  const { refreshSubscription } = useSubscription();

  const [estado, setEstado] = useState<'verificando' | 'pago' | 'pendente' | 'erro'>('verificando');
  const [mensagem, setMensagem] = useState('Validando seu pagamento diretamente com a InfinitePay...');
  const [novaValidade, setNovaValidade] = useState<string | null>(null);
  const [tentativas, setTentativas] = useState(0);
  const timerRef = useRef<number | null>(null);

  const searchParams = new URLSearchParams(location.search);
  const orderNsu = searchParams.get('order_nsu') || '';
  const transactionNsu = searchParams.get('transaction_nsu') || '';
  const slug = searchParams.get('slug') || searchParams.get('invoice_slug') || '';
  const receiptUrl = searchParams.get('receipt_url') || '';

  const verificar = useCallback(
    async (tentativaAtual: number) => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      if (!orderNsu) {
        setEstado('erro');
        setMensagem('Identificador do pedido (order_nsu) não encontrado na URL de retorno.');
        return;
      }

      setEstado('verificando');
      try {
        const res = await confirmarPagamentoInfinitePay({
          order_nsu: orderNsu,
          transaction_nsu: transactionNsu || undefined,
          slug: slug || undefined,
          receipt_url: receiptUrl || undefined,
        });

        if (res?.pago) {
          setEstado('pago');
          setMensagem(res.mensagem || 'Pagamento confirmado! Sua assinatura foi renovada por 30 dias.');
          setNovaValidade(res.novaDataVencimento || null);
          await refreshSubscription();
          return;
        }

        // Ainda não apareceu como pago (ex.: processamento assíncrono de 2-5s)
        if (tentativaAtual < 3) {
          setEstado('pendente');
          setMensagem('Aguardando confirmação da InfinitePay... verificando novamente em instantes.');
          setTentativas(tentativaAtual + 1);
          timerRef.current = window.setTimeout(() => {
            verificar(tentativaAtual + 1);
          }, 4000);
        } else {
          setEstado('pendente');
          setMensagem(
            res?.mensagem ||
              'Pagamento ainda em processamento pela InfinitePay. Assim que for aprovado, seu plano será liberado automaticamente.'
          );
        }
      } catch (err: any) {
        setEstado('erro');
        setMensagem(err?.message || 'Erro ao validar o pagamento com a InfinitePay.');
      }
    },
    [orderNsu, transactionNsu, slug, receiptUrl, refreshSubscription]
  );

  useEffect(() => {
    verificar(0);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [verificar]);

  const formatarData = (iso?: string | null) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  return (
    <div
      style={{
        maxWidth: '560px',
        margin: '40px auto',
        background: 'var(--bg-secondary)',
        border: '1px solid var(--border)',
        borderRadius: '16px',
        padding: '32px',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '16px',
      }}
    >
      {estado === 'verificando' && <RefreshCw size={52} color="#8c2cf5" className="spin" />}
      {estado === 'pago' && <CheckCircle2 size={56} color="#10b981" />}
      {estado === 'pendente' && <Clock size={54} color="#f59e0b" />}
      {estado === 'erro' && <AlertCircle size={54} color="#ef4444" />}

      <h1 style={{ margin: 0, fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)' }}>
        {estado === 'verificando' && 'Confirmando pagamento...'}
        {estado === 'pago' && 'Pagamento confirmado!'}
        {estado === 'pendente' && 'Pagamento em processamento'}
        {estado === 'erro' && 'Não foi possível confirmar'}
      </h1>

      <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>{mensagem}</p>

      {novaValidade && (
        <div
          style={{
            background: 'rgba(16,185,129,0.12)',
            border: '1px solid #10b981',
            borderRadius: '10px',
            padding: '10px 18px',
            fontSize: '0.9rem',
            fontWeight: 700,
            color: '#047857',
          }}
        >
          Assinatura válida até {formatarData(novaValidade)}
        </div>
      )}

      {orderNsu && (
        <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
          Pedido: <code>{orderNsu}</code>
          {tentativas > 0 && estado === 'pendente' ? ` • Tentativa ${tentativas}/3` : ''}
        </div>
      )}

      <div style={{ display: 'flex', gap: '12px', marginTop: '8px', flexWrap: 'wrap', justifyContent: 'center' }}>
        {estado !== 'pago' && (
          <button
            onClick={() => verificar(3)}
            disabled={estado === 'verificando'}
            style={{
              padding: '10px 18px',
              borderRadius: '9px',
              border: '1px solid var(--border)',
              background: 'var(--bg-primary)',
              color: 'var(--text-primary)',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
            }}
          >
            <RefreshCw size={15} />
            Verificar novamente
          </button>
        )}

        <button
          onClick={() => navigate(estado === 'pago' ? '/dashboard' : '/planos')}
          style={{
            padding: '10px 22px',
            borderRadius: '9px',
            border: 'none',
            background: '#8c2cf5',
            color: '#ffffff',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          {estado === 'pago' ? 'Ir para o Dashboard' : 'Voltar para Planos'}
          <ArrowRight size={16} />
        </button>
      </div>
    </div>
  );
}
