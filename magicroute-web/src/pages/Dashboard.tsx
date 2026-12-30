import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { buscarDashboard, buscarEntregasPorData } from '../services/api';
import { isLoteConcluido } from '../utils/statusEntrega';
import { useNavigate } from 'react-router-dom';
import {
  Package,
  Monitor,
  Compass,
  MoreVertical,
  RefreshCw,
  TrendingUp,
  MapPin,
  Truck
} from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';

const dashboardStyles = `
  @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700;800&display=swap');
  
  .dashboard-container {
    font-family: 'Outfit', sans-serif;
    display: flex;
    flex-direction: column;
    gap: 24px;
    background: #f8f9fe;
    min-height: 100%;
    color: #212529;
  }
  
  .dashboard-card {
    background: #ffffff;
    border-radius: 20px;
    padding: 24px;
    border: 1.5px solid #eaeaea;
    box-shadow: 0 4px 16px rgba(140, 44, 245, 0.02);
    transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  }
  
  .dashboard-card:hover {
    transform: translateY(-4px);
    box-shadow: 0 10px 24px rgba(140, 44, 245, 0.06);
    border-color: #8c2cf5;
  }
  
  .dashboard-table {
    width: 100%;
    border-collapse: collapse;
    text-align: left;
  }
  
  .dashboard-table th {
    padding: 16px 12px;
    font-size: 0.75rem;
    font-weight: 700;
    color: #adb5bd;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border-bottom: 2px solid #f1f3f5;
  }
  
  .dashboard-table td {
    padding: 18px 12px;
    font-size: 0.88rem;
    border-bottom: 1px solid #f1f3f5;
    vertical-align: middle;
  }
  
  .dashboard-table tr {
    transition: background-color 0.2s ease;
  }
  
  .dashboard-table tr:hover {
    background-color: #fdfcff;
  }

  .badge-transito {
    background: rgba(12, 133, 153, 0.1);
    color: #0c8599;
    font-size: 0.75rem;
    font-weight: 700;
    padding: 6px 12px;
    border-radius: 20px;
    display: inline-block;
  }

  .badge-iniciar {
    background: rgba(108, 117, 125, 0.1);
    color: #495057;
    font-size: 0.75rem;
    font-weight: 700;
    padding: 6px 12px;
    border-radius: 20px;
    display: inline-block;
  }
`;

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState<any>(null);
  const [lotesDia, setLotesDia] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchDashboardData = async (silent = false) => {
    if (!user) return;
    if (!silent) setLoading(true);
    try {
      // 1. Dashboard KPIs
      const resultDash = await buscarDashboard(user.idEmpresa);
      if (resultDash && resultDash.length > 0) {
        setData(resultDash[0]);
      }

      // 2. Tabela: rotas do dia de hoje + qualquer rota com entrega em andamento no momento
      const today = new Date();
      const yyyy = today.getFullYear();
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const dd = String(today.getDate()).padStart(2, '0');
      const todayStr = `${yyyy}-${mm}-${dd}`;
      const resultLotes = await buscarEntregasPorData(
        user.idEmpresa,
        '', // Tudo do administrador
        todayStr,
        todayStr,
        false,
        true // incluirEmAndamento: inclui rotas com entrega Em Progresso/Em Transporte independente da data
      );
      setLotesDia(resultLotes || []);
    } catch (err) {
      console.error('Erro ao buscar dados do dashboard:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData(false);
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') fetchDashboardData(true);
    }, 15000);
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const handleVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (document.visibilityState === 'visible') fetchDashboardData(true);
      }, 300);
    };
    window.addEventListener('focus', handleVisible);
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
      clearInterval(interval);
      if (debounceTimer) clearTimeout(debounceTimer);
      window.removeEventListener('focus', handleVisible);
      document.removeEventListener('visibilitychange', handleVisible);
    };
  }, [user]);

  // Gráficos circulares auxiliares
  const renderHalfPie = (percentValue: number) => {
    const pieData = [
      { value: percentValue },
      { value: 100 - percentValue }
    ];
    return (
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={pieData}
            cx="50%"
            cy="50%"
            innerRadius={32}
            outerRadius={45}
            paddingAngle={0}
            dataKey="value"
            startAngle={90}
            endAngle={-270}
          >
            <Cell fill="#8c2cf5" />
            <Cell fill="#e9ecef" />
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    );
  };

  const entregasFinalizadasDia = data?.EntregasFinalizadasDia ?? 0;
  const entregasDia = data?.EntregasDia ?? 0;
  const rotasFinalizadasDia = data?.RotasFinalizadasDia ?? 0;
  const rotasDia = data?.RotasDia ?? 0;

  const percentEntregas = data?.PercentEntregasDia 
    ? Number(data.PercentEntregasDia * 100) 
    : (entregasDia > 0 ? (entregasFinalizadasDia / entregasDia) * 100 : 0);

  const percentRotas = data?.PercentRotasDia 
    ? Number(data.PercentRotasDia * 100) 
    : (rotasDia > 0 ? (rotasFinalizadasDia / rotasDia) * 100 : 0);

  // Agrupar entregas por Lote para exibir uma linha por Rota/Motorista
  const lotesAgrupados: any[] = [];
  const lotesVistos = new Set();
  lotesDia.forEach(e => {
    if (e.IDLote && !lotesVistos.has(e.IDLote)) {
      lotesVistos.add(e.IDLote);
      lotesAgrupados.push(e);
    }
  });

  return (
    <div className="dashboard-container">
      <style>{dashboardStyles}</style>

      {/* Título da Página */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
        <div>
          <h1 style={{ fontSize: '1.85rem', fontWeight: 800, color: '#1a1d20', margin: 0, letterSpacing: '-0.02em' }}>Overview</h1>
          <p style={{ fontSize: '0.88rem', color: '#6c757d', margin: '4px 0 0 0', fontWeight: 500 }}>Análise de Entregas Geral</p>
        </div>
        <button 
          onClick={() => fetchDashboardData(false)}
          style={{
            background: '#ffffff',
            border: '1.5px solid #eaeaea',
            borderRadius: '12px',
            padding: '10px 18px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            color: '#495057',
            cursor: 'pointer',
            fontWeight: 700,
            fontSize: '0.85rem',
            boxShadow: '0 2px 6px rgba(0,0,0,0.02)',
            transition: 'all 0.15s ease'
          }}
          onMouseEnter={(e) => e.currentTarget.style.borderColor = '#8c2cf5'}
          onMouseLeave={(e) => e.currentTarget.style.borderColor = '#eaeaea'}
        >
          <RefreshCw size={14} /> Atualizar
        </button>
      </div>

      {/* Grid de 4 Cards Menores no Topo */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '20px'
      }}>
        {/* Entregas no Mês */}
        <div className="dashboard-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <p style={{ fontSize: '0.78rem', fontWeight: 700, color: '#adb5bd', margin: '0 0 6px 0', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Entregas no Mês</p>
            <h3 style={{ fontSize: '2.1rem', fontWeight: 800, color: '#1a1d20', margin: 0 }}>{data?.EntregasMes ?? 0}</h3>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#f3f0ff', color: '#8c2cf5', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(140, 44, 245, 0.08)' }}>
            <Package size={22} />
          </div>
        </div>

        {/* Entregas em Aberto */}
        <div className="dashboard-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <p style={{ fontSize: '0.78rem', fontWeight: 700, color: '#adb5bd', margin: '0 0 6px 0', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Entregas em Aberto</p>
            <h3 style={{ fontSize: '2.1rem', fontWeight: 800, color: '#1a1d20', margin: 0 }}>{data?.EntregasEmAbertas ?? 0}</h3>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#e7f5ff', color: '#228be6', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(34, 139, 230, 0.08)' }}>
            <Monitor size={22} />
          </div>
        </div>

        {/* Rotas no Mês */}
        <div className="dashboard-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <p style={{ fontSize: '0.78rem', fontWeight: 700, color: '#adb5bd', margin: '0 0 6px 0', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Rotas no Mês</p>
            <h3 style={{ fontSize: '2.1rem', fontWeight: 800, color: '#1a1d20', margin: 0 }}>{data?.Lotes ?? 0}</h3>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#e3fafc', color: '#0c8599', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(12, 133, 153, 0.08)' }}>
            <Compass size={22} />
          </div>
        </div>

        {/* Rotas em Aberto */}
        <div className="dashboard-card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <p style={{ fontSize: '0.78rem', fontWeight: 700, color: '#adb5bd', margin: '0 0 6px 0', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Rotas em Aberto</p>
            <h3 style={{ fontSize: '2.1rem', fontWeight: 800, color: '#1a1d20', margin: 0 }}>{data?.RotasEmAberta ?? 0}</h3>
          </div>
          <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: '#f3f0ff', color: '#8c2cf5', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 4px 10px rgba(140, 44, 245, 0.08)' }}>
            <TrendingUp size={22} />
          </div>
        </div>
      </div>

      {/* Grid Principal Duas Colunas */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 2.2fr', gap: '24px', alignItems: 'start' }}>
        {/* Coluna Esquerda: Gráficos circulares empilhados */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
          {/* Card Entregas do Dia */}
          <div className="dashboard-card" style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '24px',
            cursor: 'pointer'
          }} onClick={() => navigate('/rotas')}>
            <div>
              <p style={{ fontSize: '0.78rem', fontWeight: 700, color: '#adb5bd', margin: '0 0 6px 0', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Entregas do Dia</p>
              <h3 style={{ fontSize: '1.65rem', fontWeight: 800, color: '#1a1d20', margin: 0 }}>
                {entregasFinalizadasDia} / {entregasDia}
              </h3>
              {Number(data?.NaoEntregueDia || 0) > 0 && (
                <p style={{ margin: '4px 0 0 0', fontSize: '0.74rem', fontWeight: 600, color: '#dc2626' }}>
                  {data.NaoEntregueDia} não entregue(s) hoje
                </p>
              )}
            </div>
            {/* Gráfico circular */}
            <div style={{ width: '90px', height: '90px', position: 'relative' }}>
              {renderHalfPie(percentEntregas)}
              <span style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', fontSize: '0.92rem', fontWeight: 800, color: '#8c2cf5' }}>
                {percentEntregas.toFixed(0)}%
              </span>
            </div>
          </div>

          {/* Card Rotas do Dia */}
          <div className="dashboard-card" style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '24px',
            cursor: 'pointer'
          }} onClick={() => navigate('/rotas')}>
            <div>
              <p style={{ fontSize: '0.78rem', fontWeight: 700, color: '#adb5bd', margin: '0 0 6px 0', textTransform: 'uppercase', letterSpacing: '0.03em' }}>Rotas do Dia</p>
              <h3 style={{ fontSize: '1.65rem', fontWeight: 800, color: '#1a1d20', margin: 0 }}>
                {rotasFinalizadasDia} / {rotasDia}
              </h3>
            </div>
            {/* Gráfico circular */}
            <div style={{ width: '90px', height: '90px', position: 'relative' }}>
              {renderHalfPie(percentRotas)}
              <span style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', fontSize: '0.92rem', fontWeight: 800, color: '#8c2cf5' }}>
                {percentRotas.toFixed(0)}%
              </span>
            </div>
          </div>

          {/* Taxa de Conclusão no Mês (dados reais, sem contar Não Entregue como entregue) */}
          {(() => {
            const totalMes = Number(data?.EntregasMes ?? 0);
            const abertasMes = Number(data?.EntregasEmAbertas ?? 0);
            const naoEntregueMes = Number(data?.NaoEntregueMes ?? 0);
            const entreguesMes =
              data?.EntregasRealizadasMes !== undefined
                ? Number(data.EntregasRealizadasMes || 0)
                : Math.max(0, totalMes - abertasMes - naoEntregueMes);
            const restanteMes = Math.max(0, totalMes - entreguesMes);
            const pctMes = totalMes > 0 ? Math.round((entreguesMes / totalMes) * 100) : 0;
            const pieData = totalMes > 0
              ? [{ value: entreguesMes }, { value: restanteMes }]
              : [{ value: 0 }, { value: 1 }];
            return (
              <div className="dashboard-card" style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '12px',
                alignItems: 'center',
                textAlign: 'center',
              }}>
                <h4 style={{ fontSize: '1rem', fontWeight: 800, color: 'var(--text-primary)', width: '100%', textAlign: 'left', margin: 0 }}>
                  Conclusão no Mês
                </h4>
                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', width: '100%', textAlign: 'left', margin: '0 0 8px 0', fontWeight: 500 }}>
                  Proporção real de entregas realizadas sobre o total do mês.
                </p>

                <div style={{ width: '150px', height: '150px', position: 'relative' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={pieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={52}
                        outerRadius={70}
                        paddingAngle={0}
                        stroke="none"
                        dataKey="value"
                        startAngle={90}
                        endAngle={-270}
                      >
                        <Cell fill="#8c2cf5" />
                        <Cell fill="rgba(148, 163, 184, 0.25)" />
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)', textAlign: 'center' }}>
                    <span style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.02em' }}>
                      {pctMes}%
                    </span>
                  </div>
                </div>

                <p style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', margin: '8px 0 0 0', lineHeight: '1.45' }}>
                  <strong style={{ color: 'var(--text-primary)', fontWeight: 700 }}>
                    {entreguesMes} de {totalMes} entregues
                  </strong><br />
                  {abertasMes} em aberto
                  {naoEntregueMes > 0 && (
                    <>
                      {' • '}
                      <span style={{ color: '#dc2626', fontWeight: 600 }}>
                        {naoEntregueMes} não entregue(s)
                      </span>
                    </>
                  )}
                </p>
              </div>
            );
          })()}
        </div>

        {/* Coluna Direita: Tabela Grande */}
        <div className="dashboard-card" style={{ padding: '24px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
            <div>
              <h3 style={{ fontSize: '1.15rem', fontWeight: 800, color: '#1a1d20', margin: 0, letterSpacing: '-0.01em' }}>
                Entregas em andamento por motorista
              </h3>
              <p style={{ fontSize: '0.82rem', color: '#6c757d', margin: '4px 0 0 0', fontWeight: 500 }}>
                Rotas do dia e entregas em andamento em tempo real
              </p>
            </div>
            {/* Botão Roxo */}
            <button
              onClick={() => navigate('/rotas')}
              style={{
                background: '#8c2cf5',
                color: '#ffffff',
                border: 'none',
                padding: '10px 20px',
                borderRadius: '12px',
                fontSize: '0.8rem',
                fontWeight: 700,
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(140, 44, 245, 0.25)',
                transition: 'all 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.transform = 'translateY(-2px)'}
              onMouseLeave={(e) => e.currentTarget.style.transform = 'translateY(0)'}
            >
              Ir para Rotas do dia!
            </button>
          </div>

          {/* Tabela de Motoristas/Rotas */}
          <div style={{ overflowX: 'auto' }}>
            <table className="dashboard-table">
              <thead>
                <tr>
                  <th>Rota/Entrega</th>
                  <th>Motorista</th>
                  <th>Progresso</th>
                  <th>Situação Atual</th>
                  <th style={{ textAlign: 'center' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {lotesAgrupados.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: '24px 12px', textAlign: 'center', color: '#868e96', fontSize: '0.9rem', fontWeight: 600 }}>
                      Nenhuma rota cadastrada para hoje ou em andamento no momento.
                    </td>
                  </tr>
                ) : (
                  lotesAgrupados.map((lote, idx) => {
                    const motoristaNome = lote.NomeMotorista || `Motorista #${lote.CodigoMotorista || '—'}`;
                    const iniciaisMot = String(motoristaNome).trim().split(/\s+/).map((p: string) => p[0]).slice(0, 2).join('').toUpperCase() || 'M';
                    const veiculoNome = lote.Veiculo || lote.veiculo || 'Veículo não informado';
                    const placaVei = lote.PlacaEntrega || '';
                    
                    // Situação atual calculada pelos contadores do banco + SituacaoLote
                    const pendente = Number(lote.Pendente || 0);
                    const entregue = Number(lote.Entregue || 0);
                    const naoEntregue = Number(lote.NaoEntregue || 0);
                    const emTransporte = Number(lote.EmTransporte || 0);
                    const total = Number(lote.Total || (pendente + entregue + naoEntregue + emTransporte));
                    const loteConcluido = isLoteConcluido(lote.SituacaoLote || lote.Situacao);

                    let statusTexto = 'A iniciar';
                    let badgeBg = 'rgba(108, 117, 125, 0.1)';
                    let badgeColor = '#495057';

                    if (loteConcluido) {
                      statusTexto = 'Concluída';
                      badgeBg = 'rgba(40, 167, 69, 0.1)';
                      badgeColor = '#28a745';
                    } else if (total > 0) {
                      if (entregue === total) {
                        statusTexto = 'Entregue';
                        badgeBg = 'rgba(40, 167, 69, 0.1)';
                        badgeColor = '#28a745';
                      } else if (emTransporte > 0) {
                        statusTexto = 'Em Andamento';
                        badgeBg = 'rgba(16, 185, 129, 0.14)';
                        badgeColor = '#059669';
                      } else if (entregue > 0 || naoEntregue > 0) {
                        statusTexto = 'Em Andamento';
                        badgeBg = 'rgba(54, 162, 235, 0.12)';
                        badgeColor = '#0284c7';
                      }
                    }

                    const podeVerAoVivo = !loteConcluido && emTransporte > 0;

                    return (
                      <tr key={idx} onClick={() => navigate(`/mapa?idLote=${lote.IDLote}${podeVerAoVivo ? '&focarMotorista=true' : ''}`)} style={{ cursor: 'pointer' }}>
                        <td style={{ fontWeight: 700, color: '#495057' }}>
                          <div>#{lote.IDLote}</div>
                          {lote.Observacoes && (
                            <div style={{ fontSize: '0.72rem', fontWeight: 500, color: '#64748b', marginTop: '2px' }}>
                              {lote.Observacoes}
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                            <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: '#f3e8ff', color: '#7c22e8', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.8rem', flexShrink: 0 }}>
                              {iniciaisMot}
                            </div>
                            <div>
                              <p style={{ margin: 0, fontSize: '0.88rem', fontWeight: 700, color: '#1a1d20' }}>{motoristaNome}</p>
                              <p style={{ margin: 0, fontSize: '0.75rem', color: '#8c2cf5', fontWeight: 600 }}>
                                {placaVei ? `${veiculoNome} - ${placaVei}` : veiculoNome}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td style={{ fontWeight: 500, color: '#495057' }}>
                          <div>{entregue}/{total} entregas</div>
                          {naoEntregue > 0 && (
                            <div style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: 600, marginTop: '2px' }}>
                              ({naoEntregue} não entr.)
                            </div>
                          )}
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '3px' }}>
                            <span style={{
                              background: badgeBg,
                              color: badgeColor,
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              padding: '5px 12px',
                              borderRadius: '20px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px'
                            }}>
                              {podeVerAoVivo && (
                                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
                              )}
                              {statusTexto}
                            </span>
                            {loteConcluido && naoEntregue > 0 && (
                              <span style={{ fontSize: '0.7rem', color: '#dc2626', fontWeight: 600, paddingLeft: '4px' }}>
                                {naoEntregue} não entr.
                              </span>
                            )}
                          </div>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <div style={{ display: 'flex', gap: '6px', justifyContent: 'center', flexWrap: 'wrap' }}>
                            {!loteConcluido ? (
                              <button
                                onClick={(e) => { e.stopPropagation(); navigate(`/mapa?idLote=${lote.IDLote}&focarMotorista=true`); }}
                                style={{
                                  background: '#10b981',
                                  border: 'none',
                                  color: '#ffffff',
                                  padding: '6px 10px',
                                  borderRadius: '6px',
                                  fontSize: '0.75rem',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '5px',
                                  boxShadow: '0 2px 6px rgba(16, 185, 129, 0.25)'
                                }}
                                title="Abrir mapa já focado no motorista ao vivo"
                              >
                                <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: '#ffffff', display: 'inline-block' }} />
                                Ver ao vivo
                              </button>
                            ) : (
                              <button
                                onClick={(e) => { e.stopPropagation(); navigate(`/mapa?idLote=${lote.IDLote}`); }}
                                style={{ background: '#e3fafc', border: 'none', color: '#0c8599', padding: '6px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                                title="Visualizar trajeto da rota concluída"
                              >
                                Ver Rota
                              </button>
                            )}
                            <button 
                              onClick={(e) => { e.stopPropagation(); navigate(`/entregas?idLote=${lote.IDLote}`); }}
                              style={{ background: '#f3f0ff', border: 'none', color: '#8c2cf5', padding: '6px 10px', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, cursor: 'pointer' }}
                            >
                              Entregas
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
