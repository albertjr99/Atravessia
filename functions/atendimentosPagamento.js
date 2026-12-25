// ============================================================================
// ATENDIMENTOS — pagamento por participante (Stripe Checkout, modo `payment`)
// ============================================================================
// Ver docs/atendimentos/PLANO.md (seção "Modalidade e cobrança").
//
// Atendimento pago (atendimentos/{id}.cobranca === 'pago'): cada participante
// paga `valorCentavos` (preço por pessoa) depois de aceitar o convite e só
// então entra na sala (entrarNaSala confere). A profissional sempre entra.
//
// Situação de cada pessoa: atendimentosPrivado/{id}.participantes[i].pagamento
//   { status: 'pago' | 'pago_fora' | 'isento', valorCentavos, origem: 'stripe' | 'manual',
//     pagoEm?, sessionId?, paymentIntent?, marcadoPor?, marcadoEm? }
// Sem `pagamento` (ou status 'pendente') = aguardando pagamento.
// Só a profissional lê atendimentosPrivado: ninguém do grupo vê o pagamento
// de outra pessoa; a própria pessoa consulta o seu por statusPagamentoAtendimento.
//
// Metadados da sessão do Stripe (e do PaymentIntent):
//   { tipo: 'atendimento', atendimentoId, participanteId, uid }
// O stripeWebhook (index.js) chama processarPagamentoAtendimento quando
// metadata.tipo === 'atendimento' (checkout.session.completed e
// checkout.session.async_payment_succeeded).
//
// iOS: sessões de terapia/constelação ao vivo, de pessoa para pessoa, podem
// usar pagamento externo ao app (App Store Review Guideline 3.1.3(d),
// "Person-to-Person Services"). Por isso este fluxo NÃO passa por
// `vendasNoApp` e o botão de pagar aparece também no iPhone.
//
// Reembolso: fora do escopo por enquanto. É feito no painel da Stripe; a
// marcação aqui não muda sozinha (a profissional pode ajustar manualmente).
// ============================================================================

const STATUS_QUITADO = ['pago', 'pago_fora', 'isento'];
const VALOR_MINIMO_CENTAVOS = 100;          // R$ 1,00 (a Stripe aceita a partir de R$ 0,50)
const CHECKOUT_VALIDADE_MIN = 60;           // a página de pagamento expira em 1 h

module.exports = (ctx) => {
  const {
    db, admin, onCall, HttpsError, OPCOES_CHECKOUT, stripeDe, getOrCreateCustomer,
    criarSessaoCheckout, opcoesCheckoutStudio, comErroPagamento, carregarAtendimentoDaProfissional,
    enviarPush, idValido, urlRetorno, reaisTexto, TIMEZONE, SITE_URL, TEXTO_ACEITE_TERMOS,
    descricaoAtendimento, statusPagamentoParticipante, centavos,
  } = ctx;

  const quando = (a) => (a.inicio?.toDate?.() || new Date(0)).toLocaleString('pt-BR', { timeZone: TIMEZONE, dateStyle: 'short', timeStyle: 'short' });

  async function pushPara(uid, title, body, data) {
    if (!uid) return;
    const token = (await db.collection('usuarios').doc(uid).get()).data()?.pushToken;
    if (token) await enviarPush([{ to: token, title, body, data }]);
  }

  // ---- Participante: abrir a página de pagamento -----------------------------
  const criarCheckoutAtendimento = onCall(OPCOES_CHECKOUT, comErroPagamento(async (request) => {
    if (request.data?.aquecer) return { ok: true };
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta para confirmar sua presença.');
    const id = idValido(request.data?.atendimentoId, 'Atendimento inválido.');

    const aRef = db.collection('atendimentos').doc(id);
    const privRef = db.collection('atendimentosPrivado').doc(id);
    const [aSnap, privSnap, userSnap] = await Promise.all([aRef.get(), privRef.get(), db.collection('usuarios').doc(uid).get()]);
    if (!aSnap.exists) throw new HttpsError('not-found', 'Atendimento não encontrado.');
    const a = aSnap.data();
    const p = (privSnap.data()?.participantes || []).find(x => x.uid === uid && x.status !== 'removido');
    if (!p) throw new HttpsError('permission-denied', 'Você não está neste atendimento.');
    if (a.status === 'cancelado') throw new HttpsError('failed-precondition', 'Este atendimento foi cancelado.');
    if (a.status === 'concluido' || (a.fim?.toMillis?.() || 0) < Date.now()) throw new HttpsError('failed-precondition', 'Este atendimento já terminou.');
    const st = statusPagamentoParticipante(a, p);
    if (st === 'gratuito') return { gratuito: true };
    if (STATUS_QUITADO.includes(st)) return { jaPago: true, status: st };
    const valor = Number(a.valorCentavos) || 0;
    if (valor < VALOR_MINIMO_CENTAVOS) throw new HttpsError('failed-precondition', 'O valor deste atendimento ainda não foi definido. Fale com a sua psicóloga.');

    // Página de pagamento ainda válida e com o mesmo valor: reaproveita (evita
    // pagar duas vezes por abrir o botão de novo).
    const aberto = p.checkoutAberto;
    if (aberto?.url && aberto.valorCentavos === valor && (aberto.expiraEm?.toMillis?.() || 0) > Date.now() + 5 * 60000) {
      return { url: aberto.url };
    }

    const stripe = stripeDe();
    const userData = userSnap.data() || {};
    const email = userData.email || String(request.auth.token?.email || '');
    const customerId = userSnap.exists ? await getOrCreateCustomer(stripe, uid, { ...userData, email }) : null;

    // Sem códigos promocionais nem cashback: o valor é o combinado com a profissional.
    const opcoes = opcoesCheckoutStudio({ assinatura: false, comDesconto: false });
    delete opcoes.allow_promotion_codes;
    const metadata = { tipo: 'atendimento', atendimentoId: id, participanteId: p.id, uid };
    const desc = descricaoAtendimento(a);
    const expiraMs = Date.now() + CHECKOUT_VALIDADE_MIN * 60000;

    const session = await criarSessaoCheckout(stripe, {
      ...opcoes,
      mode: 'payment',
      ...(customerId ? { customer: customerId } : (email ? { customer_email: email } : {})),
      locale: 'pt-BR',
      line_items: [{
        price_data: {
          currency: 'brl',
          product_data: {
            name: `Atendimento online: ${desc} · ${quando(a)}`.slice(0, 250),
            description: `Com ${a.profissionalNome || 'a sua psicóloga'}${a.crp ? ` · CRP ${a.crp}` : ''}`.slice(0, 300),
          },
          unit_amount: valor,
        },
        quantity: 1,
      }],
      success_url: urlRetorno(request.data?.successUrl) || `${SITE_URL}/checkout-sucesso.html`,
      cancel_url: urlRetorno(request.data?.cancelUrl) || `${SITE_URL}/checkout-cancelado.html`,
      expires_at: Math.floor(expiraMs / 1000),
      metadata,
      payment_intent_data: { metadata, description: `Atendimento online Atravessia: ${desc} (${quando(a)})` },
      custom_text: {
        submit: { message: 'Com o pagamento, sua presença na sessão fica confirmada.' },
        terms_of_service_acceptance: { message: TEXTO_ACEITE_TERMOS },
      },
    });

    // Guarda a página aberta (só o servidor e a profissional leem este documento).
    await db.runTransaction(async (tx) => {
      const priv = (await tx.get(privRef)).data() || {};
      const participantes = (priv.participantes || []).map(x => (x.id === p.id
        ? { ...x, checkoutAberto: { sessionId: session.id, url: session.url, valorCentavos: valor, expiraEm: admin.firestore.Timestamp.fromMillis(expiraMs) } }
        : x));
      tx.set(privRef, { participantes }, { merge: true });
    });
    return { url: session.url };
  }));

  // ---- Participante: a minha situação de pagamento ----------------------------
  // Só devolve a situação de QUEM pergunta (nunca a de outras pessoas do grupo).
  const statusPagamentoAtendimento = onCall({ memory: '256MiB' }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta.');
    const ids = [...new Set((Array.isArray(request.data?.atendimentoIds) ? request.data.atendimentoIds : []).map(String))].slice(0, 30);
    const resposta = {};
    await Promise.all(ids.map(async (id) => {
      try { idValido(id, ''); } catch { return; }
      const [aSnap, privSnap] = await Promise.all([db.collection('atendimentos').doc(id).get(), db.collection('atendimentosPrivado').doc(id).get()]);
      const a = aSnap.data();
      if (!a || !(a.participantesUids || []).includes(uid)) return;
      const p = (privSnap.data()?.participantes || []).find(x => x.uid === uid && x.status !== 'removido');
      if (!p) return;
      resposta[id] = { status: statusPagamentoParticipante(a, p), valorCentavos: a.cobranca === 'pago' ? (a.valorCentavos || 0) : 0 };
    }));
    return { pagamentos: resposta };
  });

  // ---- Profissional: marcar pago por fora / isento / voltar a pendente --------
  const marcarPagamentoAtendimento = onCall({ memory: '256MiB' }, async (request) => {
    const d = request.data || {};
    const { uid, a } = await carregarAtendimentoDaProfissional(request, d.id);
    const status = ['pago_fora', 'isento', 'pendente'].includes(d.status) ? d.status : null;
    if (!status) throw new HttpsError('invalid-argument', 'Escolha: pago por fora, isento ou aguardando pagamento.');
    let valorManual = Number(a.valorCentavos) || 0;
    if (status === 'pago_fora' && d.valor != null && d.valor !== '') {
      const c = centavos(d.valor);
      if (c == null || c > 10000000) throw new HttpsError('invalid-argument', 'Valor inválido.');
      valorManual = c;
    }
    const privRef = db.collection('atendimentosPrivado').doc(d.id);
    let nome = '';
    await db.runTransaction(async (tx) => {
      const priv = (await tx.get(privRef)).data() || {};
      const participantes = [...(priv.participantes || [])];
      const i = participantes.findIndex(p => p.id === d.participanteId && p.status !== 'removido');
      if (i < 0) throw new HttpsError('not-found', 'Pessoa não encontrada neste atendimento.');
      const p = participantes[i];
      nome = p.nome;
      if (p.pagamento?.origem === 'stripe' && p.pagamento?.status === 'pago') {
        throw new HttpsError('failed-precondition', 'Este pagamento foi feito pela Stripe e não pode ser alterado aqui. Se precisar devolver o valor, faça o reembolso no painel da Stripe.');
      }
      const agora = admin.firestore.Timestamp.now();
      const { pagamento: _, ...resto } = p;
      participantes[i] = status === 'pendente'
        ? resto
        : {
          ...resto,
          pagamento: {
            status, origem: 'manual', marcadoPor: uid, marcadoEm: agora,
            valorCentavos: status === 'isento' ? 0 : valorManual,
            ...(status === 'pago_fora' ? { pagoEm: agora } : {}),
          },
        };
      tx.set(privRef, { participantes }, { merge: true });
    });
    const textos = { pago_fora: `${nome}: marcado como pago por fora.`, isento: `${nome}: isento(a) de pagamento.`, pendente: `${nome}: voltou para aguardando pagamento.` };
    return { ok: true, mensagem: textos[status] };
  });

  // ---- Webhook: pagamento confirmado -> participante pago ---------------------
  // Idempotente: se a mesma sessão do Stripe chegar de novo, nada muda.
  async function processarPagamentoAtendimento(stripe, session) {
    const { atendimentoId, participanteId, uid } = session.metadata || {};
    if (!atendimentoId || !participanteId) { console.error('[Atendimentos] pagamento sem atendimentoId/participanteId', session.id); return; }
    if (session.payment_status && session.payment_status !== 'paid') {
      console.log('[Atendimentos] pagamento ainda não confirmado', session.id, session.payment_status);
      return;
    }
    const aRef = db.collection('atendimentos').doc(String(atendimentoId));
    const privRef = db.collection('atendimentosPrivado').doc(String(atendimentoId));
    const paymentIntent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null;
    const valorPago = Number(session.amount_total) || 0;

    const r = await db.runTransaction(async (tx) => {
      const [aSnap, privSnap] = await Promise.all([tx.get(aRef), tx.get(privRef)]);
      if (!aSnap.exists || !privSnap.exists) return { motivo: 'sem-atendimento' };
      const participantes = [...(privSnap.data().participantes || [])];
      const i = participantes.findIndex(p => p.id === participanteId);
      if (i < 0) return { motivo: 'sem-participante' };
      const p = participantes[i];
      if (p.pagamento?.sessionId === session.id || (p.pagamentosDuplicados || []).some(x => x.sessionId === session.id)) return { motivo: 'repetido' };
      const registro = { status: 'pago', origem: 'stripe', valorCentavos: valorPago, pagoEm: admin.firestore.Timestamp.now(), sessionId: session.id, paymentIntent };
      const { checkoutAberto: _, ...resto } = p;
      // Já estava pago pela Stripe (duas páginas pagas): guarda a segunda para a
      // profissional devolver o valor e mantém o primeiro registro.
      if (p.pagamento?.status === 'pago' && p.pagamento?.origem === 'stripe') {
        participantes[i] = { ...resto, pagamentosDuplicados: [...(p.pagamentosDuplicados || []), registro] };
        tx.set(privRef, { participantes }, { merge: true });
        return { a: aSnap.data(), p, duplicado: true };
      }
      participantes[i] = { ...resto, pagamento: registro };
      tx.set(privRef, { participantes }, { merge: true });
      return { a: aSnap.data(), p, removido: p.status === 'removido' };
    });
    if (!r.a) { if (r.motivo !== 'repetido') console.warn('[Atendimentos] pagamento não aplicado', r.motivo, session.id); return; }

    const desc = descricaoAtendimento(r.a);
    const valorTxt = reaisTexto(valorPago);
    const dados = { screen: 'AdminAtendimentos', tipo: 'atendimento', atendimentoId: String(atendimentoId) };
    if (r.duplicado) {
      await pushPara(r.a.profissionalUid, 'Atravessia · Pagamento em duplicidade',
        `${r.p.nome} pagou de novo ${valorTxt} (${desc}, ${quando(r.a)}). Se for o caso, devolva o valor pelo painel da Stripe.`, dados);
      return;
    }
    await pushPara(r.a.profissionalUid, 'Atravessia · Pagamento recebido',
      `${r.p.nome} confirmou presença: ${valorTxt} recebido (${desc}, ${quando(r.a)}).${r.removido ? ' Atenção: esta pessoa tinha sido removida do atendimento.' : ''}`, dados);
    await pushPara(uid || r.p.uid, 'Atravessia · Presença confirmada',
      `Pagamento confirmado. Sua presença na sessão de ${desc} (${quando(r.a)}) está garantida. Até lá!`,
      { screen: 'MeusAtendimentos', tipo: 'atendimento', atendimentoId: String(atendimentoId) });
  }

  return { criarCheckoutAtendimento, statusPagamentoAtendimento, marcarPagamentoAtendimento, processarPagamentoAtendimento };
};

module.exports.STATUS_QUITADO = STATUS_QUITADO;
