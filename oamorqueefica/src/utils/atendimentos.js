import { useEffect, useState } from 'react';
import { Platform, Linking, Share } from 'react-native';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../services/firebase';
import { abrirPagamento } from './pagamento';

// Atendimentos online (docs/atendimentos/PLANO.md). Mesmos horários das
// Cloud Functions: participante entra 10 min antes; a profissional, 30 min.
export const SITE_URL = 'https://o-amor-que-fica.web.app';
export const LIBERA_MIN = 10;
export const LIBERA_PROF_MIN = 30;
export const TOLERANCIA_MIN = 30;

export const chamar = (nome, dados) => httpsCallable(functions, nome)(dados).then(r => r.data);
export const ms = (t) => t?.toMillis?.() || (typeof t === 'number' ? t : 0);
export const dataHora = (v) => new Date(v).toLocaleString('pt-BR', {
  weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
});
export const linkConvite = (token) => `${SITE_URL}/atendimento.html?c=${token}`;
export const reais = (c) => `R$ ${(c / 100).toFixed(2).replace('.', ',')}`;
export const MAX_GRUPO = 12;

// Modalidade (tipo de sessão): lista editável em Atendimentos › Configurações
// (configuracoes/atendimentos.modalidades). Sem lista, vale a padrão.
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

// Situação de pagamento de uma participante (só a profissional lê atendimentosPrivado).
export const STATUS_PAGAMENTO = {
  gratuito: { rotulo: 'Gratuito', cor: 'lilas' },
  pendente: { rotulo: 'Aguardando pagamento', cor: 'dourado' },
  pago: { rotulo: 'Pago', cor: 'salvia' },
  pago_fora: { rotulo: 'Pago por fora', cor: 'salvia' },
  isento: { rotulo: 'Isento', cor: 'lilas' },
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

// Abre a página de pagamento (Stripe) do atendimento pago. Devolve
// { url } | { jaPago } | { gratuito }.
// iOS: sessões ao vivo de pessoa para pessoa (terapia, constelação) podem ser
// pagas fora do app (App Store Review Guideline 3.1.3(d), "Person-to-Person
// Services"). Por isso este pagamento NÃO depende de `vendasNoApp` e o botão
// aparece também no iPhone.
export async function pagarAtendimento(atendimentoId) {
  const r = await chamar('criarCheckoutAtendimento', { atendimentoId });
  if (r?.url) await abrirPagamento(r.url);
  return r || {};
}

// Situação de pagamento da própria usuária (statusPagamentoAtendimento só
// devolve a de quem pergunta). `recarregar` depois de voltar do pagamento.
export function useMeusPagamentos(lista) {
  const ids = (lista || []).filter(ehPago).map(a => a.id).sort().join(',');
  const [pagamentos, setPagamentos] = useState({});
  const [versao, setVersao] = useState(0);
  useEffect(() => {
    if (!ids) { setPagamentos({}); return; }
    let vivo = true;
    chamar('statusPagamentoAtendimento', { atendimentoIds: ids.split(',') })
      .then(r => { if (vivo) setPagamentos(r?.pagamentos || {}); }).catch(() => {});
    return () => { vivo = false; };
  }, [ids, versao]);
  return { pagamentos, recarregar: () => setVersao(v => v + 1) };
}

export function salaAberta(a, agora = Date.now(), anfitria = false) {
  if (!a || a.status !== 'agendado') return false;
  const antes = (anfitria ? LIBERA_PROF_MIN : LIBERA_MIN) * 60000;
  return agora >= ms(a.inicio) - antes && agora <= ms(a.fim) + TOLERANCIA_MIN * 60000;
}
export const ehPassado = (a, agora = Date.now()) =>
  a.status === 'concluido' || a.status === 'cancelado' || ms(a.fim) + TOLERANCIA_MIN * 60000 < agora;

export function separar(lista, agora = Date.now()) {
  const todos = [...lista].sort((x, y) => ms(x.inicio) - ms(y.inicio));
  return { proximos: todos.filter(a => !ehPassado(a, agora)), passados: todos.filter(a => ehPassado(a, agora)).reverse() };
}

// Sessão agendada que começa nas próximas `horas` (ou já está acontecendo).
// Usada no cartão "Sua sessão começa em X min — Entrar" (Home e Perfil).
export function sessaoProxima(lista, agora = Date.now(), horas = 6) {
  return [...(lista || [])]
    .filter(a => a.status === 'agendado'
      && ms(a.fim) + TOLERANCIA_MIN * 60000 >= agora
      && ms(a.inicio) - agora <= horas * 3600000)
    .sort((x, y) => ms(x.inicio) - ms(y.inicio))[0] || null;
}
export function textoFalta(inicioMs, agora = Date.now()) {
  const min = Math.ceil((inicioMs - agora) / 60000);
  if (min <= 0) return 'Sua sessão já começou';
  if (min < 60) return `Sua sessão começa em ${min} min`;
  const h = Math.floor(min / 60); const m = min % 60;
  return `Sua sessão começa em ${h} h${m ? ` ${m} min` : ''}`;
}

// Atendimentos em que a usuária está (convite aceito).
export function useMeusAtendimentos(uid) {
  const [lista, setLista] = useState(null);
  useEffect(() => {
    if (!uid) { setLista([]); return undefined; }
    return onSnapshot(query(collection(db, 'atendimentos'), where('participantesUids', 'array-contains', uid)),
      s => setLista(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setLista([]));
  }, [uid]);
  return lista;
}

export function textoWhatsApp(p, a, link) {
  const primeiro = String(p.nome || '').split(' ')[0];
  const pagamento = ehPago(a) ? ` O valor é ${reais(a.valorCentavos)}: pelo link você também confirma sua presença com o pagamento.` : '';
  return `Olá, ${primeiro}! Este é o link da sua sessão online de ${descricaoAtendimento(a)} com ${a.profissionalNome || 'a sua psicóloga'}, `
    + `${dataHora(ms(a.inicio))}:\n${link}\n\nPelo link você cria seu acesso ao Atravessia (é rápido), testa a câmera e o microfone `
    + `e entra na sala no horário.${pagamento} O link é pessoal: por favor, não compartilhe. 💜`;
}

export async function compartilharLink(texto) {
  if (Platform.OS === 'web') {
    try { await navigator.clipboard.writeText(texto); return 'copiado'; } catch { window.prompt('Copie o texto:', texto); return 'manual'; }
  }
  await Share.share({ message: texto });
  return 'compartilhado';
}
export function abrirWhatsApp(texto) {
  return Linking.openURL(`https://wa.me/?text=${encodeURIComponent(texto)}`);
}

// "25/12/2026" + "14:30" → milissegundos (horário do aparelho).
export function dataDoFormulario(data, hora) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(data).trim());
  const h = /^(\d{1,2}):(\d{2})$/.exec(String(hora).trim());
  if (!m || !h) return null;
  const d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(h[1]), Number(h[2]));
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}
export function formularioDaData(v) {
  const d = new Date(v);
  const p = (n) => String(n).padStart(2, '0');
  return { data: `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`, hora: `${p(d.getHours())}:${p(d.getMinutes())}` };
}
