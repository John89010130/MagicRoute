import {
  DIAS_SEMANA_ORDEM,
  DiaJornadaConfig,
  DiaSemanaKey,
  GradeJornadaSemanal,
} from '../utils/jornada';
import { Copy } from 'lucide-react';

interface GradeJornadaEditorProps {
  value: GradeJornadaSemanal;
  onChange: (novaGrade: GradeJornadaSemanal) => void;
  compact?: boolean;
}

export default function GradeJornadaEditor({
  value,
  onChange,
  compact = false,
}: GradeJornadaEditorProps) {
  const handleDiaChange = (
    diaKey: DiaSemanaKey,
    field: keyof DiaJornadaConfig,
    fieldValue: boolean | string
  ) => {
    onChange({
      ...value,
      [diaKey]: {
        ...value[diaKey],
        [field]: fieldValue,
      },
    });
  };

  const handleAplicarSegundaSegSex = () => {
    const seg = value['1'];
    const atualizada: GradeJornadaSemanal = { ...value };
    for (const key of ['1', '2', '3', '4', '5'] as DiaSemanaKey[]) {
      atualizada[key] = { ...seg };
    }
    onChange(atualizada);
  };

  const inputStyle: React.CSSProperties = {
    padding: compact ? '5px 6px' : '7px 8px',
    borderRadius: '6px',
    border: '1px solid #ced4da',
    fontSize: compact ? '0.78rem' : '0.84rem',
    background: '#ffffff',
    color: '#212529',
    width: '100%',
    boxSizing: 'border-box',
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '8px',
        }}
      >
        <span style={{ fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
          Marque os dias trabalhados e defina início, almoço e fim do expediente.
        </span>
        <button
          type="button"
          onClick={handleAplicarSegundaSegSex}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            background: '#f3e8ff',
            color: '#7e22ce',
            border: '1px solid #d8b4fe',
            borderRadius: '8px',
            padding: '6px 12px',
            fontSize: '0.76rem',
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          <Copy size={13} />
          Aplicar Segunda para Seg–Sex
        </button>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            minWidth: compact ? '460px' : '560px',
            fontSize: compact ? '0.78rem' : '0.85rem',
          }}
        >
          <thead>
            <tr style={{ background: '#f8fafc', borderBottom: '1.5px solid #e2e8f0' }}>
              <th style={{ padding: '8px 6px', textAlign: 'left', color: '#475569', fontWeight: 700 }}>Dia</th>
              <th style={{ padding: '8px 6px', textAlign: 'left', color: '#475569', fontWeight: 700 }}>Início</th>
              <th style={{ padding: '8px 6px', textAlign: 'left', color: '#475569', fontWeight: 700 }}>Almoço Início</th>
              <th style={{ padding: '8px 6px', textAlign: 'left', color: '#475569', fontWeight: 700 }}>Almoço Fim</th>
              <th style={{ padding: '8px 6px', textAlign: 'left', color: '#475569', fontWeight: 700 }}>Fim</th>
            </tr>
          </thead>
          <tbody>
            {DIAS_SEMANA_ORDEM.map((dia) => {
              const cfg = value[dia.key];
              return (
                <tr
                  key={dia.key}
                  style={{
                    borderBottom: '1px solid #f1f5f9',
                    opacity: cfg.ativo ? 1 : 0.52,
                    background: cfg.ativo ? '#ffffff' : '#f8fafc',
                  }}
                >
                  <td style={{ padding: '8px 6px', fontWeight: 700, color: '#1e293b', whiteSpace: 'nowrap' }}>
                    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={cfg.ativo}
                        onChange={(e) => handleDiaChange(dia.key, 'ativo', e.target.checked)}
                        style={{ width: '16px', height: '16px', accentColor: '#8c2cf5', cursor: 'pointer' }}
                      />
                      <span>{compact ? dia.curto : dia.label}</span>
                    </label>
                  </td>
                  <td style={{ padding: '6px' }}>
                    <input
                      type="time"
                      value={cfg.inicio}
                      disabled={!cfg.ativo}
                      onChange={(e) => handleDiaChange(dia.key, 'inicio', e.target.value)}
                      style={inputStyle}
                    />
                  </td>
                  <td style={{ padding: '6px' }}>
                    <input
                      type="time"
                      value={cfg.almocoInicio}
                      disabled={!cfg.ativo}
                      onChange={(e) => handleDiaChange(dia.key, 'almocoInicio', e.target.value)}
                      style={inputStyle}
                    />
                  </td>
                  <td style={{ padding: '6px' }}>
                    <input
                      type="time"
                      value={cfg.almocoFim}
                      disabled={!cfg.ativo}
                      onChange={(e) => handleDiaChange(dia.key, 'almocoFim', e.target.value)}
                      style={inputStyle}
                    />
                  </td>
                  <td style={{ padding: '6px' }}>
                    <input
                      type="time"
                      value={cfg.fim}
                      disabled={!cfg.ativo}
                      onChange={(e) => handleDiaChange(dia.key, 'fim', e.target.value)}
                      style={inputStyle}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
