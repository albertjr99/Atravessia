// Atendimentos online: modalidade e cobrança (mesmas regras de
// oamorqueefica/src/utils/atendimentos.js e das Cloud Functions).
// Usado pelo painel (Atendimentos.jsx) e pela página do convite (AtendimentoConvite.jsx).

export const MAX_GRUPO = 12;
export const reais = (c) => ((Number(c) || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// Lista editável em Atendimentos › Configurações (configuracoes/atendimentos.modalidades).
export const MODALIDADES_PADRAO = [{ id: 'terapia', nome: 'Terapia' }, { id: 'constelacao', nome: 'Constelação familiar' }];
export const modalidadesDe = (config) => {
  const l = (config?.modalidades || []).filter(m => m?.id && m?.nome);
  return l.length ? l : MODALIDADES_PADRAO;
};
export const idModalidade = (nome) => String(nome || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
export const nomeModalidade = (a) => a?.modalidadeNome || 'Terapia';
// "Terapia individual" / "Constelação familiar em grupo"
export const descricaoAtendimento = (a) => `${nomeModalidade(a)} ${a?.tipo === 'grupo' ? 'em grupo' : 'individual'}`;
export const ehPago = (a) => a?.cobranca === 'pago' && (a?.valorCentavos || 0) > 0;
export const textoCobranca = (a) => (ehPago(a) ? `${reais(a.valorCentavos)} por pessoa` : a?.cobranca === 'gratuito' ? 'Gratuito' : '');

// "150", "150,50", "1.250,00" ou "150.50" → número em reais.
export const valorEmReais = (v) => {
  const t = String(v ?? '').trim().replace(/[^\d.,]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};

// Situação de pagamento de uma participante (só a profissional lê atendimentosPrivado).
export const STATUS_PAGAMENTO = {
  gratuito: ['Gratuito', 'badge-acolher'],
  pendente: ['Aguardando pagamento', 'badge-cortesia'],
  pago: ['Pago', 'badge-perceber'],
  pago_fora: ['Pago por fora', 'badge-perceber'],
  isento: ['Isento', 'badge-acolher'],
};
export function statusPagamento(a, p) {
  const st = p?.pagamento?.status;
  if (st === 'pago' || st === 'pago_fora' || st === 'isento') return st;
  return a?.cobranca === 'pago' ? 'pendente' : 'gratuito';
}
export function resumoRecebido(priv) {
  const ativos = (priv?.participantes || []).filter(p => p.status !== 'removido');
  const quitados = ativos.filter(p => ['pago', 'pago_fora'].includes(p.pagamento?.status));
  return {
    totalCentavos: quitados.reduce((t, p) => t + (Number(p.pagamento?.valorCentavos) || 0), 0),
    pagos: quitados.length,
    isentos: ativos.filter(p => p.pagamento?.status === 'isento').length,
    pessoas: ativos.length,
  };
}
