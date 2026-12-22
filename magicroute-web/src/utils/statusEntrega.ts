/**
 * Helpers centralizados de status de entrega, números BR e iniciais de avatar.
 * Garante que "Não Entregue" NUNCA seja tratado como "Entregue".
 */

function normStatus(raw?: string | null): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function isStatusNaoEntregue(raw?: string | null): boolean {
  const s = normStatus(raw);
  return s.includes('nao entregue') || s.includes('nao realizad') || s.includes('insucesso') || s.includes('devolvid') || s.includes('recusad');
}

export function isStatusEntregue(raw?: string | null): boolean {
  const s = normStatus(raw);
  if (!s || isStatusNaoEntregue(s) || s.includes('pendente')) return false;
  return s === 'entregue' || s.includes('concluid') || s.includes('finalizad') || s.includes('realizad');
}

export function isStatusEmTransporte(raw?: string | null): boolean {
  const s = normStatus(raw);
  return s.includes('transporte') || s.includes('rota') || s.includes('andamento') || s.includes('progresso');
}

export function isStatusTratada(raw?: string | null): boolean {
  return isStatusEntregue(raw) || isStatusNaoEntregue(raw);
}

export function isLoteConcluido(raw?: string | null): boolean {
  const s = normStatus(raw);
  return s === 'concluido' || s === 'finalizado' || s === 'finalizada' || s === 'entregue';
}

/**
 * Converte valores monetários BR ("1.250,50", "R$ 568,11") ou US ("1250.50") corretamente.
 */
export function parseNumeroBR(raw: any): number {
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  const s = String(raw ?? '').trim().replace(/[R$\s]/g, '');
  if (!s) return 0;
  if (s.includes(',') && s.includes('.')) {
    return parseFloat(s.replace(/\./g, '').replace(',', '.')) || 0;
  }
  if (s.includes(',')) {
    return parseFloat(s.replace(',', '.')) || 0;
  }
  return parseFloat(s) || 0;
}

export function getIniciais(nome?: string | null): string {
  const parts = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
