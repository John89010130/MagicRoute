import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { buscarEntregasPorData } from '../services/api';
import { isLoteConcluido } from '../utils/statusEntrega';
import { Calendar, List, Map, MapPin, Truck, RefreshCw, Package } from 'lucide-react';

export default function Inicio() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [lotes, setLotes] = useState<any[]>([]);
  const [abaAtiva, setAbaAtiva] = useState<'abertos' | 'finalizados'>('abertos');
  const [loading, setLoading] = useState(true);
  const fetchVersionRef = useRef<number>(0);

  const aplicarLoteRecemFinalizado = (lista: any[]) => {
    const navState = (location.state as any) || null;
    const navFresh =
      navState?.loteFinalizadoId &&
      Date.now() - Number(navState.refreshTs || 0) < 15000;
    let loteFinId: string | null = navFresh ? String(navState.loteFinalizadoId) : null;
    if (!loteFinId) {
      try {
        const raw = sessionStorage.getItem('magicroute_lote_finalizado_recente');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.idLote && Date.now() - Number(parsed.ts || 0) < 15000) {
            loteFinId = String(parsed.idLote);
          } else {
            sessionStorage.removeItem('magicroute_lote_finalizado_recente');
          }
        }
      } catch {}
    }
    if (!loteFinId) return lista;
    return lista.map((l: any) =>
      String(l.IDLote) === loteFinId ? { ...l, SituacaoLote: 'Concluido', Situacao: 'Concluido' } : l
    );
  };

  const fetchLotes = async (silent: boolean = false) => {
    if (!user) return;
    const reqVer = ++fetchVersionRef.current;
    if (!silent) setLoading(true);
    try {
      const result = await buscarEntregasPorData(
        user.idEmpresa,
        user.codigo,
        undefined,
        undefined,
        true // ignorarData
      );
      if (reqVer !== fetchVersionRef.current) return;
      const lista = Array.isArray(result) ? result : [];
      setLotes(aplicarLoteRecemFinalizado(lista));
      try {
        const raw = sessionStorage.getItem('magicroute_lote_finalizado_recente');
        if (raw) {
          const parsed = JSON.parse(raw);
          const confirmado = lista.find((l: any) => String(l.IDLote) === String(parsed?.idLote));
          if (!confirmado || isLoteConcluido(confirmado.SituacaoLote || confirmado.Situacao)) {
            sessionStorage.removeItem('magicroute_lote_finalizado_recente');
          }
        }
      } catch {}
    } catch (err) {
      console.error('Erro ao buscar lotes:', err);
      if (!silent && reqVer === fetchVersionRef.current) setLotes([]);
    } finally {
      if (!silent && reqVer === fetchVersionRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchLotes(false);

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const handleVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (document.visibilityState !== 'visible') return;
        console.log('[Inicio] App ganhou foco/visibilidade. Atualizando lotes...');
        fetchLotes(true);
      }, 300);
    };

    window.addEventListener('focus', handleVisible);
    document.addEventListener('visibilitychange', handleVisible);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('focus', handleVisible);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [user, location.key]);

  const handleLoteClick = (lote: any) => {
    navigate(`/entregas?idLote=${lote.IDLote}`);
  };

  const qtdAbertos = lotes.filter(l => !isLoteConcluido(l.SituacaoLote || l.Situacao)).length;
  const qtdFinalizados = lotes.filter(l => isLoteConcluido(l.SituacaoLote || l.Situacao)).length;

  const lotesFiltrados = lotes.filter(l => {
    const isFinalizado = isLoteConcluido(l.SituacaoLote || l.Situacao);
    if (abaAtiva === 'finalizados') return isFinalizado;
    return !isFinalizado;
  });

  return (
    <div style={{ display: 'flex', flexDirection: 'column', flex: 1, height: '100%', position: 'relative', background: '#f8f9fe' }}>
      {/* Header Roxo (Imagem 2) */}
      <div style={{
        background: '#8c2cf5',
        padding: 'calc(24px + env(safe-area-inset-top, 0px)) 16px 24px 16px',
        color: '#ffffff',
        textAlign: 'center',
        position: 'relative',
        boxShadow: '0 4px 10px rgba(140, 44, 245, 0.15)',
        borderBottomLeftRadius: '24px',
        borderBottomRightRadius: '24px',
      }}>
        <h1 style={{ fontSize: '1.4rem', fontWeight: 600, margin: 0, letterSpacing: '0.02em' }}>
          Minhas Entregas
        </h1>
        <p style={{ fontSize: '0.85rem', opacity: 0.9, margin: '6px 0 0 0', fontWeight: 500 }}>
          {(() => {
            const hrs = new Date().getHours();
            let greeting = 'Boa noite';
            if (hrs < 12) greeting = 'Bom dia';
            else if (hrs < 18) greeting = 'Boa tarde';
            return `${greeting}, ${user?.nomeUsuario || 'Motorista'}`;
          })()}!
        </p>
        <button 
          onClick={() => fetchLotes(false)}
          style={{
            position: 'absolute',
            left: '16px',
            top: '50%',
            transform: 'translateY(-50%)',
            background: 'none',
            border: 'none',
            color: '#ffffff',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
          }}
          title="Atualizar"
        >
          <RefreshCw size={18} />
        </button>
      </div>

      {/* Seletor de Abas Sutil (Sem sujar layout) */}
      <div style={{ display: 'flex', justifyContent: 'center', gap: '20px', padding: '12px 16px', background: '#ffffff', borderBottom: '1px solid #eaeaea' }}>
        <button 
          onClick={() => setAbaAtiva('abertos')}
          style={{
            background: 'none',
            border: 'none',
            padding: '6px 12px',
            fontSize: '0.85rem',
            fontWeight: 700,
            color: abaAtiva === 'abertos' ? '#8c2cf5' : '#868e96',
            borderBottom: abaAtiva === 'abertos' ? '2.5px solid #8c2cf5' : '2.5px solid transparent',
            cursor: 'pointer',
            transition: 'all 0.2s',
            outline: 'none'
          }}
        >
          Em Aberto ({qtdAbertos})
        </button>
        <button 
          onClick={() => setAbaAtiva('finalizados')}
          style={{
            background: 'none',
            border: 'none',
            padding: '6px 12px',
            fontSize: '0.85rem',
            fontWeight: 700,
            color: abaAtiva === 'finalizados' ? '#8c2cf5' : '#868e96',
            borderBottom: abaAtiva === 'finalizados' ? '2.5px solid #8c2cf5' : '2.5px solid transparent',
            cursor: 'pointer',
            transition: 'all 0.2s',
            outline: 'none'
          }}
        >
          Finalizados ({qtdFinalizados})
        </button>
      </div>

      {/* Lista de Lotes com Rolagem */}
      <div style={{ flex: 1, padding: '20px 16px', overflowY: 'auto', paddingBottom: '90px' }}>
        {loading ? (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '200px', gap: '12px' }}>
            <div className="spinner" style={{ borderColor: '#eaeaea', borderTopColor: '#8c2cf5' }} />
            <p style={{ color: '#868e96', fontSize: '0.9rem' }}>Buscando lotes...</p>
          </div>
        ) : lotesFiltrados.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '40px 20px', color: '#868e96' }}>
            <Package size={48} style={{ opacity: 0.3, marginBottom: '12px' }} />
            <h3 style={{ fontSize: '1.1rem', color: '#495057', marginBottom: '6px' }}>Nenhum lote aqui</h3>
            <p style={{ fontSize: '0.85rem' }}>Não há lotes nesta categoria no momento.</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            {lotesFiltrados.map((lote, index) => {
              const pendente = Number(lote.Pendente || 0);
              const entregue = Number(lote.Entregue || 0);
              const naoEntregue = Number(lote.NaoEntregue || 0);
              const emTransporte = Number(lote.EmTransporte || 0);
              const total = Number(lote.Total || (pendente + entregue + naoEntregue + emTransporte));

              return (
                <div
                  key={lote.IDLote || index}
                  onClick={() => handleLoteClick(lote)}
                  style={{
                    background: '#ffffff',
                    borderRadius: '16px',
                    padding: '12px',
                    boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
                    border: '1.5px solid #eaeaea',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    cursor: 'pointer',
                    transition: 'transform 0.15s ease, box-shadow 0.15s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-2px)';
                    e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.08)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'translateY(0)';
                    e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.04)';
                  }}
                >
                  {/* Foto do Veículo à Esquerda */}
                  <div style={{
                    width: '80px',
                    height: '80px',
                    borderRadius: '12px',
                    border: '1.5px solid #eaeaea',
                    background: '#f8f9fa',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    flexShrink: 0
                  }}>
                    {lote.UrlVeiculo ? (
                      <img 
                        src={lote.UrlVeiculo} 
                        alt={lote.Veiculo || 'Veículo'} 
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    ) : (
                      <Truck size={32} color="#8c2cf5" />
                    )}
                  </div>

                  {/* Lote Info à Direita */}
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
                    {/* Linha 1: Lote e Status Pills */}
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                      <h3 style={{ fontSize: '0.92rem', fontWeight: 800, color: '#1e293b', margin: 0 }}>
                        Lote {lote.IDLote}
                      </h3>
                      <div style={{ display: 'flex', gap: '4px', flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        <span style={{ fontSize: '0.7rem', background: '#e2f9f3', color: '#10b981', fontWeight: 700, padding: '2px 8px', borderRadius: '12px' }}>
                          {entregue}/{total} Feito
                        </span>
                        {naoEntregue > 0 && (
                          <span style={{ fontSize: '0.7rem', background: '#fef2f2', color: '#dc2626', fontWeight: 700, padding: '2px 8px', borderRadius: '12px' }}>
                            {naoEntregue} Não Entr.
                          </span>
                        )}
                        {pendente > 0 && (
                          <span style={{ fontSize: '0.7rem', background: '#fff3e0', color: '#e67700', fontWeight: 700, padding: '2px 8px', borderRadius: '12px' }}>
                            {pendente} Pend.
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Linha 2: Data da Rota */}
                    <div style={{ fontSize: '0.8rem', color: '#8c2cf5', fontWeight: 800, margin: 0 }}>
                      {(() => {
                        const raw = lote.DataEntrega || lote.DataLote || '';
                        if (!raw) return 'N/A';
                        try {
                          const datePart = raw.split('T')[0];
                          const parts = datePart.split('-');
                          if (parts.length === 3) return `${parts[2]}/${parts[1]}/${parts[0]}`;
                        } catch (e) {}
                        return raw;
                      })()}
                    </div>

                    {/* Linha 3: Hora Início e Retorno Estimado (em baixo da data) */}
                    <div style={{ fontSize: '0.76rem', color: '#475569', margin: 0, fontWeight: 600 }}>
                      Saída: {lote.HoraSaidaPrevista || lote.HoraSaida || '--:--'} {lote.HoraRetornoPrevista ? `às ${lote.HoraRetornoPrevista}` : ''}
                    </div>

                    {/* Linha 4: Veículo e Placa (sem emojis e sem parênteses) */}
                    <p style={{ fontSize: '0.76rem', color: '#64748b', margin: 0, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                      <strong>{lote.Veiculo || 'Veículo'}</strong> {lote.PlacaEntrega ? `• ${lote.PlacaEntrega}` : ''}
                    </p>

                    {/* Linha 5: Locais de Saída e Chegada (sem emojis) */}
                    <p style={{ fontSize: '0.76rem', color: '#64748b', margin: 0, textOverflow: 'ellipsis', overflow: 'hidden', whiteSpace: 'nowrap' }}>
                      {lote.LocalSaida || 'Base'} ➔ {lote.LocalChegada || lote.LocalSaida || 'Base'}
                    </p>
                  </div>

                  {/* Ícones de Ação à Direita */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'center', paddingLeft: '8px' }}>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        handleLoteClick(lote);
                      }}
                      style={{ background: 'none', border: 'none', color: '#495057', cursor: 'pointer', padding: '6px' }}
                      title="Ver entregas"
                    >
                      <List size={22} />
                    </button>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        navigate(`/mapa?idLote=${lote.IDLote}`);
                      }}
                      style={{ background: 'none', border: 'none', color: '#495057', cursor: 'pointer', padding: '6px' }}
                      title="Ver no mapa"
                    >
                      <Map size={20} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>



      {/* Footer Roxo Estético (Idêntico ao original da Imagem) */}
      <div style={{
        background: '#8c2cf5',
        height: '24px',
        borderTopLeftRadius: '24px',
        borderTopRightRadius: '24px',
        zIndex: 50,
      }} />
    </div>
  );
}
