// ============================================================================
// MATERIAIS DAS JORNADAS (PDF e áudio, gratuitos ou pagos)
// ============================================================================
// Modelo de dados:
//   jornadas/{jornadaId}/materiais/{materialId}
//     titulo, descricao, tipo ('pdf' | 'audio'), gratuito (bool),
//     precoCentavos (int, BRL), ordem, ativo, capaUrl/capaPath (opcional),
//     duracao (texto, só áudio), arquivoPath, arquivoTipo, arquivoNome,
//     arquivoUrl (link com token, só nos gratuitos).
//   usuarios/{uid}/materiaisJornada/{materialId}  -> acesso liberado (só servidor grava)
//   vendasMateriaisJornada/{stripeSessionId}       -> registro da venda (só admin lê)
//
// Arquivos: Storage em jornadasMateriais/{jornadaId}/... Só admin lê direto.
// Os gratuitos guardam no documento o link com token (abre sem esperar a
// function); os pagos NUNCA têm o link no documento: quem comprou recebe um
// link temporário pela function urlMaterialJornada.
//
// Uso em index.js:
//   const materiaisJornada = require('./materiaisJornada')(ctx);
//   exports.criarCheckoutMaterialJornada = materiaisJornada.criarCheckoutMaterialJornada;
//   exports.urlMaterialJornada = materiaisJornada.urlMaterialJornada;
//   // no stripeWebhook: metadata.tipo === 'material_jornada'
//   //   -> materiaisJornada.processarCompraMaterialJornada(stripe, session)
//   // charge.refunded -> materiaisJornada.processarReembolsoMaterialJornada(charge)

const crypto = require('crypto');

module.exports = (ctx) => {
  const {
    db, admin, onCall, HttpsError,
    OPCOES_CHECKOUT, stripeDe, getOrCreateCustomer, comErroPagamento,
    opcoesCheckoutStudio, criarSessaoCheckout, TEXTO_ACEITE_TERMOS, SITE_URL,
    idValido, urlRetornoCurso, enviarPush, ADMIN_EMAILS = [],
  } = ctx;

  const COL_VENDAS = 'vendasMateriaisJornada';
  const PRECO_MINIMO_CENTAVOS = 100; // R$ 1,00
  // Tempo de validade do link temporário: o áudio precisa durar a escuta inteira.
  const VALIDADE_MS = { pdf: 60 * 60 * 1000, audio: 4 * 60 * 60 * 1000 };

  const refMaterial = (jornadaId, materialId) =>
    db.collection('jornadas').doc(jornadaId).collection('materiais').doc(materialId);
  const refAcesso = (uid, materialId) =>
    db.collection('usuarios').doc(uid).collection('materiaisJornada').doc(materialId);

  async function ehAdmin(request) {
    const email = String(request.auth?.token?.email || '').toLowerCase();
    if (ADMIN_EMAILS.includes(email)) return true;
    const snap = await db.collection('usuarios').doc(request.auth.uid).get();
    return snap.data()?.role === 'admin';
  }

  const precoDe = (m) => {
    const n = Math.round(Number(m?.precoCentavos));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  // ---- Checkout (Stripe) -----------------------------------------------------
  const criarCheckoutMaterialJornada = onCall(OPCOES_CHECKOUT, comErroPagamento(async (request) => {
    if (request.data?.aquecer) return { ok: true };

    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta para adquirir este material.');
    const jornadaId = idValido(request.data?.jornadaId, 'Jornada não informada.');
    const materialId = idValido(request.data?.materialId, 'Material não informado.');

    const userRef = db.collection('usuarios').doc(uid);
    const [jornadaSnap, materialSnap, userSnap, acessoSnap] = await Promise.all([
      db.collection('jornadas').doc(jornadaId).get(),
      refMaterial(jornadaId, materialId).get(),
      userRef.get(),
      refAcesso(uid, materialId).get(),
    ]);
    const jornada = jornadaSnap.data();
    const material = materialSnap.data();
    if (!jornada || jornada.ativa === false || !material || material.ativo !== true) {
      throw new HttpsError('failed-precondition', 'Este material não está disponível no momento.');
    }
    if (material.gratuito === true) throw new HttpsError('failed-precondition', 'Este material é gratuito: é só abrir.');
    if (acessoSnap.exists) throw new HttpsError('already-exists', 'Você já tem este material. É só tocar nele para abrir.');
    const valorCentavos = precoDe(material);
    if (valorCentavos < PRECO_MINIMO_CENTAVOS) throw new HttpsError('failed-precondition', 'O preço deste material ainda não foi definido.');

    const stripe = stripeDe();
    const customerId = await getOrCreateCustomer(stripe, uid, userSnap.data() || {});

    const opcoes = opcoesCheckoutStudio({ assinatura: false, comDesconto: false });
    const metadata = { uid, tipo: 'material_jornada', jornadaId, materialId };
    const titulo = String(material.titulo || 'Material').slice(0, 180);
    const tipoTxt = material.tipo === 'audio' ? 'Áudio' : 'PDF';
    const capa = /^https:\/\//.test(material.capaUrl || '') ? [material.capaUrl] : undefined;

    const session = await criarSessaoCheckout(stripe, {
      ...opcoes,
      mode: 'payment',
      customer: customerId,
      locale: 'pt-BR',
      line_items: [{
        price_data: {
          currency: 'brl',
          product_data: {
            name: `${tipoTxt}: ${titulo}`,
            description: `Material da jornada "${String(jornada.titulo || 'Atravessia').slice(0, 200)}"`,
            ...(capa ? { images: capa } : {}),
          },
          unit_amount: valorCentavos,
        },
        quantity: 1,
      }],
      success_url: urlRetornoCurso(request.data?.successUrl) || `${SITE_URL}/checkout-sucesso.html`,
      cancel_url: urlRetornoCurso(request.data?.cancelUrl) || `${SITE_URL}/checkout-cancelado.html`,
      metadata,
      payment_intent_data: { metadata, description: `Material da jornada: ${titulo}` },
      custom_text: {
        submit: { message: 'Acesso sem prazo ao material, direto no app.' },
        terms_of_service_acceptance: { message: TEXTO_ACEITE_TERMOS },
      },
    });
    return { url: session.url };
  }));

  // ---- Link do arquivo (gratuito, comprado ou admin) -------------------------
  // Devolve um link temporário assinado. Se a conta de serviço não puder
  // assinar (permissão "Criador de token" ausente no IAM), usa o link com token
  // do próprio arquivo, que só é entregue a quem tem acesso.
  const urlMaterialJornada = onCall({ memory: '256MiB' }, async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError('unauthenticated', 'Entre na sua conta para abrir este material.');
    const jornadaId = idValido(request.data?.jornadaId, 'Jornada não informada.');
    const materialId = idValido(request.data?.materialId, 'Material não informado.');

    const [materialSnap, acessoSnap] = await Promise.all([
      refMaterial(jornadaId, materialId).get(),
      refAcesso(uid, materialId).get(),
    ]);
    const material = materialSnap.data();
    if (!material) throw new HttpsError('not-found', 'Este material não está mais disponível.');
    const comprado = acessoSnap.exists;
    const adminOk = !comprado && (await ehAdmin(request));
    // Quem comprou continua com acesso mesmo se o material for desativado depois.
    if (material.ativo !== true && !comprado && !adminOk) throw new HttpsError('not-found', 'Este material não está mais disponível.');
    if (material.gratuito !== true && !comprado && !adminOk) {
      throw new HttpsError('permission-denied', 'Este material ainda não foi liberado para você.');
    }
    const caminho = String(material.arquivoPath || '');
    if (!caminho.startsWith('jornadasMateriais/')) throw new HttpsError('failed-precondition', 'O arquivo deste material ainda não foi enviado.');

    const arquivo = admin.storage().bucket().file(caminho);
    const [existe] = await arquivo.exists();
    if (!existe) throw new HttpsError('not-found', 'O arquivo deste material não foi encontrado. Avise a equipe Atravessia.');

    const validade = VALIDADE_MS[material.tipo] || VALIDADE_MS.pdf;
    try {
      const [url] = await arquivo.getSignedUrl({
        version: 'v4', action: 'read', expires: Date.now() + validade,
        ...(material.tipo === 'pdf' ? { responseDisposition: 'inline', responseType: 'application/pdf' } : {}),
      });
      return { url, expiraEm: Date.now() + validade };
    } catch (e) {
      console.warn('[MateriaisJornada] link assinado indisponível; usando token do arquivo:', e?.message);
    }
    const [meta] = await arquivo.getMetadata();
    let token = String(meta?.metadata?.firebaseStorageDownloadTokens || '').split(',')[0];
    if (!token) {
      token = crypto.randomUUID();
      await arquivo.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } });
    }
    const bucket = admin.storage().bucket().name;
    return { url: `https://firebasestorage.googleapis.com/v0/b/${bucket}/o/${encodeURIComponent(caminho)}?alt=media&token=${token}`, expiraEm: null };
  });

  // ---- Webhook: compra concluída -> acesso liberado --------------------------
  // Idempotente: o id da venda é o id da sessão do Stripe.
  async function processarCompraMaterialJornada(stripe, session) {
    const { uid, jornadaId, materialId } = session.metadata || {};
    if (!uid || !jornadaId || !materialId) { console.error('[MateriaisJornada] sessão sem uid/jornadaId/materialId', session.id); return; }
    if (session.payment_status && session.payment_status !== 'paid') {
      console.log('[MateriaisJornada] pagamento ainda não confirmado', session.id, session.payment_status);
      return;
    }
    const vendaRef = db.collection(COL_VENDAS).doc(session.id);
    if ((await vendaRef.get()).exists) return;

    const [materialSnap, jornadaSnap] = await Promise.all([
      refMaterial(jornadaId, materialId).get(),
      db.collection('jornadas').doc(jornadaId).get(),
    ]);
    const material = materialSnap.data() || {};
    const jornada = jornadaSnap.data() || {};
    const paymentIntentId = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id || null;

    const criada = await db.runTransaction(async (tx) => {
      const atual = await tx.get(vendaRef);
      if (atual.exists) return false;
      const agora = admin.firestore.FieldValue.serverTimestamp();
      tx.set(vendaRef, {
        uid, jornadaId, materialId,
        materialTitulo: material.titulo || '', materialTipo: material.tipo || '',
        jornadaTitulo: jornada.titulo || '',
        valorPagoCentavos: Number(session.amount_total) || 0,
        moeda: session.currency || 'brl',
        stripeSessionId: session.id, stripePaymentIntent: paymentIntentId,
        status: 'paga', criadaEm: agora,
      });
      tx.set(refAcesso(uid, materialId), {
        materialId, jornadaId, vendaId: session.id, liberadoEm: agora,
      }, { merge: true });
      return true;
    });
    if (!criada) return;

    const token = (await db.collection('usuarios').doc(uid).get()).data()?.pushToken;
    if (token) {
      await enviarPush([{
        to: token,
        title: 'Seu material já está liberado 💜',
        body: `"${material.titulo || 'Seu material'}" está esperando por você na jornada${jornada.titulo ? ` "${jornada.titulo}"` : ''}.`,
        data: { screen: 'JornadaDetalhe', jornadaId },
      }]);
    }
  }

  // ---- Webhook: reembolso total -> acesso removido ---------------------------
  async function processarReembolsoMaterialJornada(charge) {
    if (!charge?.refunded) return; // reembolso parcial: mantém o acesso
    const pi = typeof charge.payment_intent === 'string' ? charge.payment_intent : charge.payment_intent?.id;
    if (!pi) return;
    const snap = await db.collection(COL_VENDAS).where('stripePaymentIntent', '==', pi).get();
    for (const d of snap.docs) {
      await db.runTransaction(async (tx) => {
        const atual = await tx.get(d.ref);
        const v = atual.data() || {};
        if (v.status === 'reembolsada' || !v.uid || !v.materialId) return;
        const acessoRef = refAcesso(v.uid, v.materialId);
        const acesso = await tx.get(acessoRef);
        tx.update(d.ref, { status: 'reembolsada', reembolsadaEm: admin.firestore.FieldValue.serverTimestamp() });
        if (acesso.exists && (!acesso.data().vendaId || acesso.data().vendaId === d.id)) tx.delete(acessoRef);
      });
    }
  }

  return {
    criarCheckoutMaterialJornada,
    urlMaterialJornada,
    processarCompraMaterialJornada,
    processarReembolsoMaterialJornada,
  };
};
