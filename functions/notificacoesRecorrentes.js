// ============================================================================
// NOTIFICAÇÕES: "Continue a travessia" automática e envios recorrentes
// ============================================================================
// Carregado no fim de index.js:
//   Object.assign(exports, require('./notificacoesRecorrentes')({ ... }));
//
// 1) comunicarNovoItemTravessia: um item novo ativo em travessiaItens (seção
//    "Continue a travessia", tela Jornadas) vira um aviso "novidade" para
//    todas as usuárias, com push — mesmas regras de comunicarNovaParceria
//    (uma vez por item, sem demo; liga/desliga em
//    configuracoes/comunicacaoAutomatica.travessia, padrão: ligado).
//
// 2) enviarNotificacoesRecorrentes: a cada 15 minutos, envia as notificações
//    programadas em notificacoesRecorrentes/{id} cujo proximoEnvio já chegou.
//    Cada envio cria um documento em notificacoesEditoriais exatamente como
//    uma comunicação manual do painel (origem 'admin' → pushComunicacaoAdmin
//    manda o push; o sininho do app mostra o aviso). O id do aviso é fixo por
//    ocorrência (rec_{id}_{proximoEnvioMs}) e tudo acontece numa transação:
//    uma nova tentativa nunca manda duas vezes a mesma ocorrência.
//    O aviso anterior da mesma programação é desativado, para o sininho não
//    acumular cópias do mesmo lembrete.
//
//    notificacoesRecorrentes/{id} = {
//      texto, tipo, alvo, screen?,           (iguais aos de notificacoesEditoriais)
//      recorrencia: { tipo, hora, diasSemana?, intervaloDias?, diaMes?, dataInicio, dataFim? },
//      ativo, proximoEnvio (Timestamp | null), ultimoEnvio, ultimaNotificacaoId,
//      totalEnvios, criadoEm, atualizadoEm,
//    }
//    O painel (app e web) calcula proximoEnvio ao salvar/retomar; o servidor
//    recalcula depois de cada envio (conta em ./recorrencia.js, a mesma do app).
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { proximoEnvio, normalizarRecorrencia } = require('./recorrencia');

// Função parada (ex.: cobrança suspensa) por mais que isso: a ocorrência
// perdida não é enviada atrasada; só passa para a próxima data.
const ATRASO_MAXIMO_MS = 2 * 60 * 60 * 1000;
const TIPOS_VALIDOS = new Set(['incentivo', 'lembrete', 'novidade', 'live']);
const ALVOS_VALIDOS = new Set(['todos', 'plano1', 'gratis', 'plano2', 'plano3']);

module.exports = function criarNotificacoesRecorrentes({
  db, admin, TIMEZONE, comunicarNovidadeAutomatica, ehItemNovo, comunicacaoAutomaticaLigada,
}) {
  const { Timestamp, FieldValue } = admin.firestore;

  const comunicarNovoItemTravessia = onDocumentWritten('travessiaItens/{itemId}', async (event) => {
    const antes = event.data?.before;
    const depois = event.data?.after;
    if (!depois?.exists) return;
    const id = event.params.itemId;
    const item = depois.data();
    // Item sem `ativo` conta como ativo no app. Demonstração não é anunciada.
    if (item.ativo === false || item.demo === true || id.startsWith('demo')) return;
    if (antes?.exists && antes.data().ativo !== false) return;
    if (!ehItemNovo(antes, depois)) return;
    const titulo = String(item.titulo || '').trim();
    if (!titulo || !(await comunicacaoAutomaticaLigada('travessia'))) return;
    await comunicarNovidadeAutomatica({
      tipo: 'travessia', id,
      texto: `Novidade no Continue a travessia: ${titulo} 💜`, screen: 'Jornadas',
    });
  });

  async function enviarOcorrencia(ref, agora) {
    return db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return 'sumiu';
      const p = snap.data();
      const prox = p.proximoEnvio?.toMillis?.();
      if (p.ativo === false || !prox || prox > agora) return 'fora';

      const recorrencia = normalizarRecorrencia(p.recorrencia || {});
      const texto = String(p.texto || '').trim();
      const ocorrenciaId = `rec_${ref.id}_${prox}`;
      const avisoRef = db.collection('notificacoesEditoriais').doc(ocorrenciaId);
      const jaEnviado = (await tx.get(avisoRef)).exists;
      const anteriorRef = p.ultimaNotificacaoId && p.ultimaNotificacaoId !== ocorrenciaId
        ? db.collection('notificacoesEditoriais').doc(String(p.ultimaNotificacaoId)) : null;
      const anterior = anteriorRef ? await tx.get(anteriorRef) : null;

      const enviar = !jaEnviado && !!texto && agora - prox <= ATRASO_MAXIMO_MS;
      const seguinte = proximoEnvio(recorrencia, Math.max(agora, prox));
      const atualizacao = {
        proximoEnvio: seguinte ? Timestamp.fromMillis(seguinte) : null,
        atualizadoEm: FieldValue.serverTimestamp(),
      };
      // Sem próxima data (passou do término ou ficou inválida): encerra.
      if (!seguinte) Object.assign(atualizacao, { ativo: false, encerradoEm: FieldValue.serverTimestamp() });

      if (enviar) {
        const screen = typeof p.screen === 'string' && /^[A-Za-z]{2,40}$/.test(p.screen) ? p.screen : null;
        tx.create(avisoRef, {
          tipo: TIPOS_VALIDOS.has(p.tipo) ? p.tipo : 'incentivo',
          alvo: ALVOS_VALIDOS.has(p.alvo) ? p.alvo : 'todos',
          texto, ativa: true, origem: 'admin',
          recorrente: true, recorrenciaId: ref.id,
          ...(screen ? { screen } : {}),
          criadoEm: FieldValue.serverTimestamp(),
          enviadoEm: FieldValue.serverTimestamp(),
        });
        if (anterior?.exists && anterior.data().ativa !== false) tx.update(anteriorRef, { ativa: false });
        Object.assign(atualizacao, {
          ultimoEnvio: FieldValue.serverTimestamp(),
          ultimaNotificacaoId: ocorrenciaId,
          totalEnvios: FieldValue.increment(1),
        });
      } else if (!jaEnviado) {
        atualizacao.ultimaOcorrenciaPerdida = Timestamp.fromMillis(prox);
      }
      tx.update(ref, atualizacao);
      return enviar ? 'enviado' : (jaEnviado ? 'repetido' : 'perdido');
    });
  }

  const enviarNotificacoesRecorrentes = onSchedule({ schedule: 'every 15 minutes', timeZone: TIMEZONE }, async () => {
    const agora = Date.now();
    // Filtro de `ativo` feito aqui (evita índice composto); pausadas ficam
    // com proximoEnvio null e nem entram na consulta.
    const snap = await db.collection('notificacoesRecorrentes')
      .where('proximoEnvio', '<=', Timestamp.fromMillis(agora)).get();
    for (const d of snap.docs) {
      try {
        const r = await enviarOcorrencia(d.ref, agora);
        if (r === 'perdido') console.warn('[Recorrentes] ocorrência atrasada não enviada:', d.id);
      } catch (e) {
        console.error('[Recorrentes] falha ao enviar', d.id, e?.message);
      }
    }
  });

  return { comunicarNovoItemTravessia, enviarNotificacoesRecorrentes };
};
