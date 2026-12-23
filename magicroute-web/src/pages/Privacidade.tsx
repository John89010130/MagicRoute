import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck } from 'lucide-react';

export default function Privacidade() {
  const navigate = useNavigate();

  return (
    <div style={{ minHeight: '100vh', background: '#f8f9fe', color: '#1e293b', fontFamily: 'sans-serif', paddingBottom: '48px' }}>
      <div style={{
        background: 'linear-gradient(135deg, #8c2cf5 0%, #6d28d9 100%)',
        color: '#ffffff',
        padding: 'calc(28px + env(safe-area-inset-top, 0px)) 20px 44px 20px',
      }}>
        <div style={{ maxWidth: '820px', margin: '0 auto' }}>
          <button
            onClick={() => navigate(-1)}
            style={{
              background: 'rgba(255,255,255,0.18)',
              border: 'none',
              color: '#ffffff',
              borderRadius: '8px',
              padding: '8px 14px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              cursor: 'pointer',
              fontWeight: 600,
              fontSize: '0.85rem',
              marginBottom: '16px',
            }}
          >
            <ArrowLeft size={16} /> Voltar
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <ShieldCheck size={28} />
            <h1 style={{ margin: 0, fontSize: '1.6rem', fontWeight: 800 }}>Política de Privacidade — MagicRoute</h1>
          </div>
          <p style={{ margin: '6px 0 0', opacity: 0.9, fontSize: '0.9rem' }}>
            Startapp Tecnologia • Aplicativo Android (com.magicroute.app) e Plataforma Web
          </p>
        </div>
      </div>

      <div style={{ maxWidth: '820px', margin: '-20px auto 0', padding: '0 16px' }}>
        <div style={{
          background: '#ffffff',
          borderRadius: '16px',
          padding: '28px',
          boxShadow: '0 10px 30px rgba(15, 23, 42, 0.06)',
          border: '1px solid #e2e8f0',
          lineHeight: 1.65,
          fontSize: '0.94rem',
          color: '#334155',
        }}>
          <p style={{ marginTop: 0 }}><strong>Última atualização:</strong> Dezembro de 2026</p>
          <p>
            Esta Política de Privacidade explica como o <strong>MagicRoute</strong>, operado pela{' '}
            <strong>Startapp Tecnologia</strong>, coleta, utiliza e protege os dados dos usuários de acordo
            com a LGPD (Lei nº 13.709/2018) e as políticas da Google Play.
          </p>

          <h2 style={{ color: '#6d28d9', fontSize: '1.1rem', marginTop: '24px' }}>1. Uso Corporativo</h2>
          <p>
            O MagicRoute é um sistema corporativo de roteirização e gestão de entregas destinado a empresas
            contratantes, seus administradores logísticos e motoristas cadastrados.
          </p>

          <h2 style={{ color: '#6d28d9', fontSize: '1.1rem', marginTop: '24px' }}>2. Dados Coletados</h2>
          <ul style={{ paddingLeft: '20px' }}>
            <li><strong>Autenticação:</strong> CNPJ da empresa, código do usuário, nome, perfil de acesso e senha protegida com hash bcrypt.</li>
            <li><strong>Localização (GPS):</strong> latitude, longitude, precisão e data/hora, coletados <strong>exclusivamente enquanto uma entrega ou retorno à base estiver ativo</strong>.</li>
            <li><strong>Operação de entregas:</strong> lotes, pedidos, endereços, horários de início/fim, pausas e dados de recebimento.</li>
          </ul>

          <div style={{
            background: '#f5f3ff',
            borderLeft: '4px solid #8c2cf5',
            padding: '14px 16px',
            borderRadius: '8px',
            margin: '16px 0',
          }}>
            <strong>Rastreamento GPS em rota ativa:</strong> a localização só é capturada após o motorista
            iniciar uma entrega ou o retorno à base, mantendo uma notificação visível no aparelho durante
            todo o trajeto (mesmo ao usar Waze ou Google Maps). Ao pausar ou finalizar a rota, o rastreamento
            é encerrado imediatamente.
          </div>

          <h2 style={{ color: '#6d28d9', fontSize: '1.1rem', marginTop: '24px' }}>3. Compartilhamento e Segurança</h2>
          <p>
            Não vendemos nem compartilhamos dados para fins publicitários. Toda comunicação usa HTTPS, tokens
            JWT validados no servidor e isolamento rigoroso por empresa (multi-tenant).
          </p>

          <h2 style={{ color: '#6d28d9', fontSize: '1.1rem', marginTop: '24px' }}>4. Exclusão de Conta e Dados</h2>
          <p>
            Para solicitar a exclusão da sua conta ou dos seus dados pessoais, entre em contato com o
            administrador da sua empresa ou envie e-mail para{' '}
            <a href="mailto:suporte@startapp.net.br" style={{ color: '#7c3aed', fontWeight: 700 }}>
              suporte@startapp.net.br
            </a>{' '}
            informando CNPJ da empresa, nome e código de usuário. O atendimento ocorre em até 15 dias corridos.
          </p>
        </div>
      </div>
    </div>
  );
}
