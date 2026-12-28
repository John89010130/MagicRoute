import { useState, useEffect } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { buscarConfiguracoes, salvarConfiguracoes } from '../services/api';
import { Settings, Save, Loader2, Info, Clock } from 'lucide-react';
import GradeJornadaEditor from '../components/GradeJornadaEditor';
import {
  FUSOS_BRASIL,
  GradeJornadaSemanal,
  getDefaultGradeJornada,
  normalizarGradeJornada,
} from '../utils/jornada';

export default function Configuracoes() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [tempoAtendimento, setTempoAtendimento] = useState('');
  const [permiteRoteirizar, setPermiteRoteirizar] = useState(false);
  const [jornadaPadrao, setJornadaPadrao] = useState<GradeJornadaSemanal>(getDefaultGradeJornada());
  const [fusoHorario, setFusoHorario] = useState('America/Sao_Paulo');
  const [sucesso, setSucesso] = useState('');

  useEffect(() => {
    const fetchConfig = async () => {
      if (!user) return;
      try {
        const config = await buscarConfiguracoes(user.idEmpresa);
        if (config && config.TempoAtendimentoPadrao !== undefined && config.TempoAtendimentoPadrao !== null) {
          setTempoAtendimento(config.TempoAtendimentoPadrao.toString());
        }
        if (config && config.PermiteMotoristaRoteirizar !== undefined) {
          setPermiteRoteirizar(!!config.PermiteMotoristaRoteirizar);
        }
        if (config && (config.JornadaPadrao || config.JornadaPadraoJson)) {
          setJornadaPadrao(normalizarGradeJornada(config.JornadaPadrao || config.JornadaPadraoJson));
        }
        if (config && config.FusoHorario) {
          setFusoHorario(String(config.FusoHorario));
        }
      } catch (err) {
        console.error('Erro ao buscar configurações', err);
      } finally {
        setLoading(false);
      }
    };
    fetchConfig();
  }, [user]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setSucesso('');
    try {
      const res = await salvarConfiguracoes(
        user.idEmpresa,
        tempoAtendimento,
        permiteRoteirizar,
        jornadaPadrao,
        fusoHorario
      );
      if (res?.JornadaPadrao) {
        setJornadaPadrao(normalizarGradeJornada(res.JornadaPadrao));
      }
      if (res?.FusoHorario) {
        setFusoHorario(String(res.FusoHorario));
      }
      setSucesso('Configurações salvas com sucesso!');
      setTimeout(() => setSucesso(''), 3500);
    } catch (err: any) {
      alert('Erro ao salvar: ' + err.message);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%', color: '#6c757d' }}>
        <Loader2 size={32} className="animate-spin" />
      </div>
    );
  }

  return (
    <div style={{ padding: '24px', maxWidth: '920px', margin: '0 auto', width: '100%', boxSizing: 'border-box' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
        <div style={{ background: '#f3e8ff', padding: '10px', borderRadius: '12px' }}>
          <Settings size={24} color="#8c2cf5" />
        </div>
        <div>
          <h1 style={{ fontSize: '1.5rem', fontWeight: 700, color: '#212529', margin: 0 }}>Configurações Globais</h1>
          <p style={{ color: '#6c757d', fontSize: '0.9rem', margin: '4px 0 0 0' }}>Gerencie os parâmetros padrões e a jornada dos motoristas da sua empresa</p>
        </div>
      </div>

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
        <div style={{ background: '#fff', borderRadius: '16px', border: '1px solid #eaeaea', padding: '24px', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
          <h2 style={{ fontSize: '1.1rem', fontWeight: 600, color: '#333', margin: '0 0 16px 0' }}>Roteirização e Entregas</h2>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: 600, color: '#495057', marginBottom: '8px' }}>
              Tempo Médio de Atendimento (minutos)
            </label>
            <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
              <input
                type="number"
                min="0"
                step="1"
                required
                value={tempoAtendimento}
                onChange={(e) => setTempoAtendimento(e.target.value)}
                style={{
                  width: '120px',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1px solid #ced4da',
                  fontSize: '0.95rem'
                }}
              />
              <span style={{ fontSize: '0.9rem', color: '#6c757d' }}>minutos por parada</span>
            </div>

            <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', marginTop: '12px', background: '#f8f9fa', padding: '12px', borderRadius: '8px' }}>
              <Info size={16} color="#4dabf7" style={{ flexShrink: 0, marginTop: '2px' }} />
              <p style={{ fontSize: '0.85rem', color: '#6c757d', margin: 0, lineHeight: 1.4 }}>
                Este tempo será somado a cada entrega para simular o tempo que o motorista gasta estacionando e entregando a mercadoria.
                Você pode substituir esse valor individualmente dentro de cada Lote na tela de Entregas.
              </p>
            </div>
          </div>

          <div style={{ borderTop: '1px solid #f1f3f5', paddingTop: '20px' }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: '10px', fontSize: '0.9rem', fontWeight: 600, color: '#495057', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={permiteRoteirizar}
                onChange={(e) => setPermiteRoteirizar(e.target.checked)}
                style={{ width: '18px', height: '18px', accentColor: '#8c2cf5', cursor: 'pointer' }}
              />
              Habilitar Roteirização para Motoristas
            </label>
            <p style={{ fontSize: '0.8rem', color: '#6c757d', margin: '4px 0 0 28px', lineHeight: 1.4 }}>
              Se ativado, os motoristas terão a permissão de recalcular e reordenar a sequência de paradas das suas rotas diretamente pelo aplicativo móvel.
            </p>
          </div>
        </div>

        {/* Card de Jornada Padrão dos Motoristas */}
        <div style={{ background: '#fff', borderRadius: '16px', border: '1px solid #eaeaea', padding: '24px', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px', marginBottom: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ background: '#f3e8ff', padding: '8px', borderRadius: '10px', color: '#8c2cf5', display: 'flex' }}>
                <Clock size={20} />
              </div>
              <div>
                <h2 style={{ fontSize: '1.1rem', fontWeight: 700, color: '#212529', margin: 0 }}>Jornada Padrão dos Motoristas</h2>
                <p style={{ fontSize: '0.82rem', color: '#64748b', margin: '2px 0 0 0' }}>
                  Usada automaticamente no cálculo do cronograma das cargas e no controle de expediente do app (pode ser personalizada por motorista).
                </p>
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: '220px' }}>
              <label style={{ fontSize: '0.74rem', fontWeight: 700, color: '#475569' }}>Fuso Horário da Empresa</label>
              <select
                value={fusoHorario}
                onChange={(e) => setFusoHorario(e.target.value)}
                style={{
                  padding: '8px 10px',
                  borderRadius: '8px',
                  border: '1px solid #ced4da',
                  fontSize: '0.84rem',
                  background: '#ffffff',
                  color: '#212529',
                }}
              >
                {FUSOS_BRASIL.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <GradeJornadaEditor value={jornadaPadrao} onChange={setJornadaPadrao} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
          <button
            type="submit"
            disabled={saving}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px',
              background: '#8c2cf5', color: 'white', border: 'none',
              padding: '12px 24px', borderRadius: '10px', fontWeight: 700,
              cursor: saving ? 'not-allowed' : 'pointer', opacity: saving ? 0.8 : 1,
              boxShadow: '0 4px 12px rgba(140, 44, 245, 0.25)'
            }}
          >
            {saving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
            Salvar Configurações
          </button>
          {sucesso && (
            <span style={{ color: '#2a9d8f', fontSize: '0.92rem', fontWeight: 700 }}>{sucesso}</span>
          )}
        </div>
      </form>
    </div>
  );
}
