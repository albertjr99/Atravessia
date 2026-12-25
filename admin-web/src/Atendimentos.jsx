import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from './firebase';
import Recolhivel from './Recolhivel';
import SeletorOpcoes from './SeletorOpcoes';
import { IconCopy, IconEyeOff as IconLock, IconPlus, IconTrash, IconVideo, IconWhatsapp, IconRefresh, IconDoc, IconCheck, IconGift, IconTag, IconHeart } from './Icons';
import {
  MAX_GRUPO, reais, modalidadesDe, idModalidade, descricaoAtendimento, ehPago, textoCobranca, valorEmReais,
  STATUS_PAGAMENTO, statusPagamento, resumoRecebido,
} from './atendimentosUtil';
import './atendimentos.css';

// Atendimentos online (psicologia): agenda, convites por pessoa, sala de vídeo
// e anotações privadas. Plano: docs/atendimentos/PLANO.md.
// Dados: atendimentos/{id} (agenda), atendimentosPrivado/{id} (pessoas,
// convites e anotações — só a profissional lê) e configuracoes/atendimentos.
const chamar = (nome, dados) => httpsCallable(functions, nome)(dados).then(r => r.data);
const LIBERA_PROF_MIN = 30;
const TOLERANCIA_MIN = 30;

const ms = (t) => t?.toMillis?.() || 0;
const dataHora = (v) => new Date(v).toLocaleString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const paraInputData = (v) => {
  const d = new Date(v - new Date(v).getTimezoneOffset() * 60000);
  return d.toISOString().slice(0, 16);
};
export const linkDoConvite = (token) => `${window.location.origin}/atendimento.html?c=${token}`;
export function textoWhatsApp(p, a, link) {
  const primeiro = String(p.nome || '').split(' ')[0];
  const pagamento = ehPago(a) ? ` O valor é ${reais(a.valorCentavos)}: pelo link você também confirma sua presença com o pagamento.` : '';
  return `Olá, ${primeiro}! Este é o link da sua sessão online de ${descricaoAtendimento(a)} com ${a.profissionalNome || 'a sua psicóloga'}, `
    + `${dataHora(ms(a.inicio))}:\n${link}\n\nPelo link você cria seu acesso ao Atravessia (é rápido), testa a câmera e o microfone `
    + `e entra na sala no horário.${pagamento} O link é pessoal: por favor, não compartilhe. 💜`;
}
const COBRANCAS = [{ id: 'gratuito', label: 'Gratuito', icone: <IconGift size={15} /> }, { id: 'pago', label: 'Pago', icone: <IconTag size={15} /> }];

// Modalidade + cobrança (formulário de criar e de editar).
function CamposModalidadeCobranca({ modalidades, modalidade, setModalidade, cobranca, setCobranca, valor, setValor }) {
  return (
    <>
      <div className="field-group">
        <label>Modalidade</label>
        <SeletorOpcoes titulo="Modalidade" opcoes={modalidades.map(m => ({ id: m.id, label: m.nome }))} valor={modalidade} onChange={setModalidade} />
      </div>
      <div className="field-group">
        <label>Cobrança</label>
        <SeletorOpcoes titulo="Cobrança" opcoes={COBRANCAS} valor={cobranca} onChange={setCobranca} />
        {cobranca !== 'pago' && <span className="field-hint">Sem cobrança: quem aceitar o convite entra direto na sala no horário.</span>}
      </div>
      {cobranca === 'pago' && (
        <div className="field-group">
          <label>Valor por pessoa (R$)</label>
          <input inputMode="decimal" value={valor} onChange={e => setValor(e.target.value)} placeholder="Ex.: 150" style={{ maxWidth: 220 }} />
          <span className="field-hint">Cada pessoa paga pelo próprio link (pagamento seguro pela Stripe) e só entra na sala depois de pagar. No cartão, você pode marcar “pago por fora” ou “isento”.</span>
        </div>
      )}
    </>
  );
}

const STATUS_PESSOA = {
  convidado: ['Convite enviado', 'badge-inactive'],
  aceito: ['Aceitou', 'badge-perceber'],
  removido: ['Removida(o)', 'badge-inactive'],
};

export default function Atendimentos({ showToast }) {
  const uid = auth.currentUser?.uid;
  const [lista, setLista] = useState(null);
  const [privados, setPrivados] = useState({});
  const [config, setConfig] = useState(null);
  const [status, setStatus] = useState(null);
  const [agora, setAgora] = useState(Date.now());

  useEffect(() => {
    if (!uid) return undefined;
    const u1 = onSnapshot(query(collection(db, 'atendimentos'), where('profissionalUid', '==', uid)),
      s => setLista(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setLista([]));
    const u2 = onSnapshot(query(collection(db, 'atendimentosPrivado'), where('profissionalUid', '==', uid)),
      s => setPrivados(Object.fromEntries(s.docs.map(d => [d.id, d.data()]))), () => {});
    const u3 = onSnapshot(doc(db, 'configuracoes', 'atendimentos'), s => setConfig(s.data() || {}), () => setConfig({}));
    const t = setInterval(() => setAgora(Date.now()), 30000);
    return () => { u1(); u2(); u3(); clearInterval(t); };
  }, [uid]);

  const carregarStatus = () => chamar('statusAtendimentos', {}).then(setStatus).catch(() => setStatus(null));
  useEffect(() => { carregarStatus(); }, []);

  const { proximos, passados } = useMemo(() => {
    const todos = [...(lista || [])].sort((a, b) => ms(a.inicio) - ms(b.inicio));
    const ehPassado = (a) => a.status === 'concluido' || a.status === 'cancelado' || ms(a.fim) + TOLERANCIA_MIN * 60000 < agora;
    return { proximos: todos.filter(a => !ehPassado(a)), passados: todos.filter(ehPassado).reverse() };
  }, [lista, agora]);

  return (
    <div className="screen-content at-adm" style={{ maxWidth: 980 }}>
      <div className="screen-header">
        <h1 className="screen-title">Atendimentos</h1>
        <p className="screen-sub">
          Atendimento online (terapia, constelação familiar e outras modalidades), individual ou em grupo de até {MAX_GRUPO} pessoas, gratuito ou pago.
          Crie a sessão, envie o link pessoal de cada pessoa e entre na sala como anfitriã.
          Quem aceita o convite vira usuária do Atravessia, com cortesia enquanto estiver em acompanhamento.
        </p>
      </div>

      {status && (
        status.modoTeste ? (
          <div className="at-adm-aviso at-adm-aviso-teste">
            <strong>Modo de teste (Jitsi público).</strong> As salas são abertas em meet.jit.si, com nome aleatório, sem token por pessoa e sem
            sala de espera automática. Use só para experimentar. Para atender de verdade, configure a chave do Daily (veja docs/atendimentos/PLANO.md).
          </div>
        ) : (
          <div className="at-adm-aviso at-adm-aviso-ok">
            <strong>Daily conectado.</strong> Salas privadas, com horário de abertura e expiração, token por pessoa (nome fixo), sala de espera e sem gravação.
            Você entra como anfitriã: admite, remove pessoas e encerra para todos.
          </div>
        )
      )}

      <Recolhivel titulo="Novo atendimento" subtitulo={`Terapia ou constelação · individual ou em grupo (até ${MAX_GRUPO} pessoas) · gratuito ou pago`} icone={<IconPlus size={18} />}>
        <FormNovo showToast={showToast} modalidades={modalidadesDe(config)} />
      </Recolhivel>

      <h2 className="at-adm-secao">Próximos</h2>
      {lista === null ? <p className="field-hint">Carregando…</p>
        : proximos.length === 0 ? <div className="card at-adm-vazio">Nenhum atendimento agendado. Crie um em “Novo atendimento”.</div>
          : proximos.map(a => <CartaoAtendimento key={a.id} a={a} priv={privados[a.id]} agora={agora} showToast={showToast} modalidades={modalidadesDe(config)} />)}

      {passados.length > 0 && (
        <Recolhivel titulo={`Passados e cancelados (${passados.length})`} subtitulo="Histórico e anotações" icone={<IconDoc size={18} />}>
          {passados.map(a => <CartaoAtendimento key={a.id} a={a} priv={privados[a.id]} agora={agora} showToast={showToast} modalidades={modalidadesDe(config)} passado />)}
        </Recolhivel>
      )}

      <Recolhivel titulo="Configurações" subtitulo="Serviço de vídeo, modalidades, benefício e CRP" icone={<IconVideo size={18} />}>
        {config && <Configuracoes inicial={config} status={status} onSalvo={carregarStatus} showToast={showToast} />}
      </Recolhivel>

      <Recolhivel titulo="Sigilo e boas práticas (CFP)" icone={<IconLock size={18} />}>
        <ul className="at-adm-lista">
          <li>Mantenha o cadastro no e-Psi ativo e o CRP preenchido em Configurações (aparece no convite).</li>
          <li>Cada link é pessoal e de uso único: depois que a pessoa aceita, ele só funciona na conta dela.</li>
          <li>As anotações privadas ficam visíveis só para você (nem as outras administradoras leem). Registre o essencial; o prontuário completo pode seguir no seu sistema de costume.</li>
          <li>Não grave sessões. Gravação só com consentimento expresso e por escrito de todas as pessoas.</li>
          <li>No grupo, as participantes não veem nomes nem e-mails umas das outras fora da sala, nem quem pagou.</li>
          <li>Atendimento pago: o pagamento é feito pela Stripe e aparece aqui em segundos. Reembolsos são feitos no painel da Stripe.</li>
        </ul>
      </Recolhivel>
    </div>
  );
}

// ---- Novo atendimento --------------------------------------------------------
function FormNovo({ showToast, modalidades }) {
  const vazio = { nome: '', email: '' };
  const [tipo, setTipo] = useState('individual');
  const [modalidade, setModalidade] = useState(modalidades[0]?.id);
  const [cobranca, setCobranca] = useState('gratuito');
  const [titulo, setTitulo] = useState('');
  const [inicio, setInicio] = useState('');
  const [duracao, setDuracao] = useState('50');
  const [valor, setValor] = useState('');
  const [pessoas, setPessoas] = useState([{ ...vazio }]);
  const [salvando, setSalvando] = useState(false);
  const [criados, setCriados] = useState(null);

  const setPessoa = (i, k, v) => setPessoas(p => p.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const trocarTipo = (t) => { setTipo(t); if (t === 'individual') setPessoas(p => [p[0] || { ...vazio }]); };

  const criar = async () => {
    if (!inicio) { showToast('Escolha a data e o horário.', 'error'); return; }
    const lista = pessoas.filter(p => p.nome.trim());
    if (!lista.length) { showToast('Adicione o nome de pelo menos uma pessoa.', 'error'); return; }
    if (cobranca === 'pago' && !(valorEmReais(valor) >= 1)) { showToast('Informe o valor por pessoa (a partir de R$ 1,00) ou escolha “Gratuito”.', 'error'); return; }
    setSalvando(true);
    try {
      const r = await chamar('criarAtendimento', {
        tipo, modalidade, cobranca, titulo, inicio: new Date(inicio).getTime(), duracaoMin: Number(duracao),
        participantes: lista, valor: cobranca === 'pago' ? valorEmReais(valor) : null,
      });
      setCriados(r.convites);
      setTitulo(''); setInicio(''); setValor(''); setCobranca('gratuito'); setPessoas([{ ...vazio }]);
      showToast(r.modoTeste ? 'Atendimento criado (modo de teste). Envie os links abaixo.' : 'Atendimento criado. Envie os links abaixo.');
    } catch (e) { showToast(e?.message || 'Não foi possível criar.', 'error'); }
    setSalvando(false);
  };

  return (
    <div>
      <div className="at-adm-segmento" role="tablist">
        {[['individual', 'Individual'], ['grupo', 'Em grupo']].map(([id, nome]) => (
          <button key={id} type="button" role="tab" aria-selected={tipo === id} className={tipo === id ? 'sel' : ''} onClick={() => trocarTipo(id)}>{nome}</button>
        ))}
      </div>
      <p className="field-hint" style={{ marginTop: -8 }}>
        {tipo === 'grupo'
          ? `Em grupo: até ${MAX_GRUPO} pessoas, cada uma com o próprio link. Ninguém vê o e-mail das outras.`
          : `Uma pessoa. Para reunir até ${MAX_GRUPO} pessoas, escolha “Em grupo”.`}
      </p>
      <CamposModalidadeCobranca modalidades={modalidades} modalidade={modalidade} setModalidade={setModalidade}
        cobranca={cobranca} setCobranca={setCobranca} valor={valor} setValor={setValor} />
      <div className="field-group">
        <label>Título (aparece para a pessoa)</label>
        <input value={titulo} onChange={e => setTitulo(e.target.value)} placeholder={tipo === 'grupo' ? 'Ex.: Grupo de apoio ao luto' : 'Ex.: Sessão de acompanhamento'} maxLength={120} />
        <span className="field-hint">Evite colocar o nome da pessoa no título.</span>
      </div>
      <div className="at-adm-linha">
        <div className="field-group" style={{ flex: '2 1 220px' }}>
          <label>Data e horário</label>
          <input type="datetime-local" value={inicio} onChange={e => setInicio(e.target.value)} />
        </div>
        <div className="field-group" style={{ flex: '1 1 120px' }}>
          <label>Duração</label>
          <select value={duracao} onChange={e => setDuracao(e.target.value)}>
            {[30, 45, 50, 60, 90, 120].map(m => <option key={m} value={m}>{m} min</option>)}
          </select>
        </div>
      </div>

      <label className="at-adm-rotulo">{tipo === 'grupo' ? `Participantes (${pessoas.length} de até ${MAX_GRUPO})` : 'Pessoa atendida'}</label>
      {pessoas.map((p, i) => (
        <div key={i} className="at-adm-linha at-adm-pessoa">
          <input value={p.nome} onChange={e => setPessoa(i, 'nome', e.target.value)} placeholder="Nome" aria-label="Nome" />
          <input type="email" value={p.email} onChange={e => setPessoa(i, 'email', e.target.value)} placeholder="E-mail (opcional)" aria-label="E-mail" />
          {pessoas.length > 1 && (
            <button type="button" className="btn-ghost" onClick={() => setPessoas(ps => ps.filter((_, j) => j !== i))} aria-label="Remover pessoa"><IconTrash size={16} /></button>
          )}
        </div>
      ))}
      {tipo === 'grupo' && pessoas.length < MAX_GRUPO && (
        <button type="button" className="btn-secondary" onClick={() => setPessoas(ps => [...ps, { ...vazio }])}><IconPlus size={16} /> Adicionar pessoa</button>
      )}
      <p className="field-hint" style={{ marginTop: 10 }}>Com o e-mail, o cadastro no link já vem preenchido. Cada pessoa recebe um link próprio.</p>
      <button type="button" className="btn-primary" onClick={criar} disabled={salvando}><IconCheck size={16} /> {salvando ? 'Criando…' : 'Criar atendimento'}</button>

      {criados && (
        <div className="at-adm-criados">
          <strong>Links de convite</strong>
          {criados.map(c => (
            <div key={c.participanteId} className="at-adm-link">
              <span>{c.nome}</span>
              <code>{c.link}</code>
              <button type="button" className="btn-secondary" onClick={() => copiar(c.link, showToast)}><IconCopy size={15} /> Copiar</button>
            </div>
          ))}
          <span className="field-hint">Os links também ficam no cartão do atendimento, com o botão do WhatsApp.</span>
        </div>
      )}
    </div>
  );
}

async function copiar(texto, showToast) {
  try { await navigator.clipboard.writeText(texto); showToast('Link copiado.'); } catch { window.prompt('Copie o link:', texto); }
}

// ---- Cartão de um atendimento -----------------------------------------------
function CartaoAtendimento({ a, priv, agora, showToast, passado, modalidades }) {
  const [ocupado, setOcupado] = useState('');
  const pessoas = (priv?.participantes || []).filter(p => p.status !== 'removido');
  const recebido = resumoRecebido(priv);
  const pago = ehPago(a);
  const inicio = ms(a.inicio);
  const fim = ms(a.fim);
  const salaAberta = a.status === 'agendado' && agora >= inicio - LIBERA_PROF_MIN * 60000 && agora <= fim + TOLERANCIA_MIN * 60000;

  const acao = async (nome, dados, ok) => {
    setOcupado(nome);
    try { const r = await chamar(nome, dados); if (ok) showToast(ok); return r; } catch (e) { showToast(e?.message || 'Não foi possível concluir.', 'error'); }
    finally { setOcupado(''); }
    return null;
  };
  const entrar = async () => {
    const r = await acao('entrarNaSala', { atendimentoId: a.id });
    if (r?.url) window.open(r.url, '_blank', 'noopener');
  };
  const mudarStatus = (st, pergunta, ok) => { if (window.confirm(pergunta)) acao('atualizarAtendimento', { id: a.id, status: st }, ok); };
  const novoLink = async (p) => {
    if (!window.confirm(`Gerar um novo link para ${p.nome}? O link anterior deixa de funcionar.`)) return;
    const r = await acao('gerarConviteAtendimento', { id: a.id, participanteId: p.id }, 'Novo link gerado.');
    if (r?.link) copiar(r.link, showToast);
  };

  return (
    <div className={`card at-adm-cartao ${a.status === 'cancelado' ? 'at-adm-cancelado' : ''}`}>
      <div className="at-adm-topo">
        <div style={{ minWidth: 0 }}>
          <div className="at-adm-quando">{dataHora(inicio)} · {a.duracaoMin} min</div>
          <h3 className="at-adm-titulo">{a.titulo}</h3>
          <div className="at-adm-etiquetas">
            <span className="badge badge-acolher">{descricaoAtendimento(a)}</span>
            {a.tipo === 'grupo' && <span className="badge badge-inactive">{pessoas.length} de até {MAX_GRUPO}</span>}
            {textoCobranca(a) && <span className={`badge ${pago ? 'badge-cortesia' : 'badge-perceber'}`}>{textoCobranca(a)}</span>}
            {a.status === 'cancelado' && <span className="badge badge-inactive">Cancelado</span>}
            {a.status === 'concluido' && <span className="badge badge-perceber">Concluído</span>}
            {a.provedor !== 'daily' && <span className="badge badge-cortesia">Teste (Jitsi)</span>}
            {!a.cobranca && a.valorCentavos != null && <span className={`badge ${a.pago ? 'badge-perceber' : 'badge-cortesia'}`}>{reais(a.valorCentavos)} · {a.pago ? 'pago' : 'a receber'}</span>}
          </div>
          {(pago || recebido.totalCentavos > 0) && (
            <div className="field-hint" style={{ marginTop: 6 }}>
              Recebido: <strong>{reais(recebido.totalCentavos)}</strong> · {recebido.pagos} de {recebido.pessoas} pagaram
              {recebido.isentos ? ` · ${recebido.isentos} isenta(s)` : ''}
            </div>
          )}
        </div>
        {!passado && a.status === 'agendado' && (
          <button type="button" className="btn-primary" onClick={entrar} disabled={!salaAberta || !!ocupado}
            title={salaAberta ? 'Abrir a sala como anfitriã' : `A sala abre ${LIBERA_PROF_MIN} min antes`}>
            <IconVideo size={16} /> {ocupado === 'entrarNaSala' ? 'Abrindo…' : 'Entrar na sala'}
          </button>
        )}
      </div>

      <div className="at-adm-pessoas">
        {pessoas.length === 0 && <p className="field-hint">Nenhuma pessoa neste atendimento.</p>}
        {pessoas.map(p => {
          const [rot, cls] = STATUS_PESSOA[p.status] || STATUS_PESSOA.convidado;
          const link = p.convite ? linkDoConvite(p.convite) : '';
          return (
            <div key={p.id} className="at-adm-pessoa-linha">
              <div style={{ minWidth: 0, flex: '1 1 200px' }}>
                <strong>{p.nome}</strong> <span className={`badge ${cls}`}>{rot}</span>
                {p.email && <div className="field-hint">{p.email}</div>}
                <PagamentoPessoa a={a} p={p} acao={acao} ocupado={ocupado} />
              </div>
              {!passado && a.status === 'agendado' && link && (
                <div className="at-adm-acoes">
                  <button type="button" className="btn-secondary" onClick={() => copiar(link, showToast)}><IconCopy size={15} /> Copiar link</button>
                  <a className="btn-secondary" href={`https://wa.me/?text=${encodeURIComponent(textoWhatsApp(p, a, link))}`} target="_blank" rel="noopener noreferrer"><IconWhatsapp size={15} /> WhatsApp</a>
                  <button type="button" className="btn-ghost" onClick={() => novoLink(p)} disabled={!!ocupado} title="Gerar novo link"><IconRefresh size={15} /></button>
                  <button type="button" className="btn-ghost" disabled={!!ocupado} title="Remover do atendimento"
                    onClick={() => window.confirm(`Remover ${p.nome} deste atendimento? O link dela(e) deixa de funcionar.`) && acao('atualizarAtendimento', { id: a.id, remover: [p.id] }, 'Pessoa removida.')}>
                    <IconTrash size={15} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!passado && a.status === 'agendado' && (
        <>
          {(a.tipo === 'grupo' || pessoas.length === 0) && pessoas.length < (a.tipo === 'grupo' ? MAX_GRUPO : 1) && (
            <Recolhivel titulo="Adicionar pessoa" subtitulo={a.tipo === 'grupo' ? `${pessoas.length} de até ${MAX_GRUPO}` : undefined} className="at-adm-sub">
              <AdicionarPessoa id={a.id} acao={acao} />
            </Recolhivel>
          )}
          <Recolhivel titulo="Editar horário, modalidade e cobrança" className="at-adm-sub">
            <EditarAtendimento a={a} acao={acao} modalidades={modalidades} />
          </Recolhivel>
        </>
      )}

      <Recolhivel titulo="Anotações privadas" subtitulo="Só você vê · sigilo profissional" icone={<IconLock size={16} />} className="at-adm-sub">
        <Anotacoes id={a.id} priv={priv} showToast={showToast} />
      </Recolhivel>

      {!passado && a.status === 'agendado' && (
        <div className="at-adm-rodape">
          {agora > inicio && <button type="button" className="btn-secondary" disabled={!!ocupado} onClick={() => mudarStatus('concluido', 'Marcar este atendimento como concluído?', 'Atendimento concluído.')}>Marcar como concluído</button>}
          <button type="button" className="btn-danger" disabled={!!ocupado} onClick={() => mudarStatus('cancelado', 'Cancelar este atendimento? Quem já aceitou recebe um aviso e os links deixam de abrir a sala.', 'Atendimento cancelado.')}>Cancelar atendimento</button>
        </div>
      )}
    </div>
  );
}

// Situação de pagamento de uma pessoa e as marcações manuais da profissional.
// Pagamento feito pela Stripe não é desfeito aqui (reembolso: painel da Stripe).
function PagamentoPessoa({ a, p, acao, ocupado }) {
  const st = statusPagamento(a, p);
  if (st === 'gratuito' && !p.pagamento) return null;
  const [rot, cls] = STATUS_PAGAMENTO[st];
  const manual = p.pagamento?.origem === 'manual';
  const marcar = (status, pergunta, ok) => {
    if (window.confirm(pergunta)) acao('marcarPagamentoAtendimento', { id: a.id, participanteId: p.id, status }, ok);
  };
  return (
    <div className="at-adm-acoes" style={{ marginTop: 6, alignItems: 'center' }}>
      <span className={`badge ${cls}`}>{rot}{(st === 'pago' || st === 'pago_fora') ? ` · ${reais(p.pagamento?.valorCentavos || 0)}` : ''}</span>
      {!!p.pagamentosDuplicados?.length && <span className="badge badge-inactive">Pagou em duplicidade: devolva pela Stripe</span>}
      {a.cobranca === 'pago' && st === 'pendente' && (
        <>
          <button type="button" className="btn-ghost" disabled={!!ocupado}
            onClick={() => marcar('pago_fora', `Marcar ${p.nome} como pago por fora (${reais(a.valorCentavos || 0)})? A sala fica liberada para esta pessoa.`, 'Marcado como pago por fora.')}>
            <IconCheck size={14} /> Pago por fora
          </button>
          <button type="button" className="btn-ghost" disabled={!!ocupado}
            onClick={() => marcar('isento', `Isentar ${p.nome} do pagamento? A sala fica liberada para esta pessoa.`, 'Pessoa isenta.')}>
            <IconHeart size={14} /> Isentar
          </button>
        </>
      )}
      {a.cobranca === 'pago' && manual && (
        <button type="button" className="btn-ghost" disabled={!!ocupado}
          onClick={() => marcar('pendente', `Voltar ${p.nome} para “aguardando pagamento”?`, 'Marcação desfeita.')}>
          <IconRefresh size={14} /> Desfazer
        </button>
      )}
    </div>
  );
}

function AdicionarPessoa({ id, acao }) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  return (
    <div className="at-adm-linha at-adm-pessoa">
      <input value={nome} onChange={e => setNome(e.target.value)} placeholder="Nome" aria-label="Nome" />
      <input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="E-mail (opcional)" aria-label="E-mail" />
      <button type="button" className="btn-primary" disabled={!nome.trim()}
        onClick={async () => { const r = await acao('atualizarAtendimento', { id, adicionar: [{ nome, email }] }, 'Pessoa adicionada. Copie o link dela no cartão.'); if (r) { setNome(''); setEmail(''); } }}>
        <IconPlus size={15} /> Adicionar
      </button>
    </div>
  );
}

function EditarAtendimento({ a, acao, modalidades }) {
  // A modalidade atual continua na lista mesmo se saiu das Configurações.
  const opcoesModalidade = a.modalidade && !modalidades.some(m => m.id === a.modalidade)
    ? [...modalidades, { id: a.modalidade, nome: a.modalidadeNome || a.modalidade }] : modalidades;
  const [titulo, setTitulo] = useState(a.titulo || '');
  const [inicio, setInicio] = useState(paraInputData(ms(a.inicio)));
  const [duracao, setDuracao] = useState(String(a.duracaoMin || 50));
  const [modalidade, setModalidade] = useState(a.modalidade || opcoesModalidade[0]?.id);
  const [cobranca, setCobranca] = useState(a.cobranca === 'pago' ? 'pago' : 'gratuito');
  const [valor, setValor] = useState(a.valorCentavos != null ? String(a.valorCentavos / 100).replace('.', ',') : '');
  const salvar = () => {
    if (cobranca === 'pago' && !(valorEmReais(valor) >= 1)) { window.alert('Informe o valor por pessoa (a partir de R$ 1,00) ou escolha “Gratuito”.'); return; }
    const novoInicio = new Date(inicio).getTime();
    const mudouHorario = novoInicio !== ms(a.inicio) || Number(duracao) !== a.duracaoMin;
    acao('atualizarAtendimento', {
      id: a.id, titulo, cobranca, valor: cobranca === 'pago' ? valorEmReais(valor) : null,
      ...(modalidade && modalidade !== a.modalidade ? { modalidade } : {}),
      ...(mudouHorario ? { inicio: novoInicio, duracaoMin: Number(duracao) } : {}),
    }, mudouHorario ? 'Atendimento atualizado. Quem já aceitou recebe o novo horário.' : 'Atendimento atualizado.');
  };
  return (
    <div>
      <div className="field-group"><label>Título</label><input value={titulo} onChange={e => setTitulo(e.target.value)} maxLength={120} /></div>
      <div className="at-adm-linha">
        <div className="field-group" style={{ flex: '2 1 220px' }}><label>Data e horário</label><input type="datetime-local" value={inicio} onChange={e => setInicio(e.target.value)} /></div>
        <div className="field-group" style={{ flex: '1 1 120px' }}><label>Duração (min)</label><input inputMode="numeric" value={duracao} onChange={e => setDuracao(e.target.value)} /></div>
      </div>
      <CamposModalidadeCobranca modalidades={opcoesModalidade} modalidade={modalidade} setModalidade={setModalidade}
        cobranca={cobranca} setCobranca={setCobranca} valor={valor} setValor={setValor} />
      <button type="button" className="btn-primary" onClick={salvar}><IconCheck size={15} /> Salvar</button>
    </div>
  );
}

function Anotacoes({ id, priv, showToast }) {
  const [texto, setTexto] = useState(priv?.anotacoes || '');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { setTexto(priv?.anotacoes || ''); }, [priv?.anotacoes]);
  const salvar = async () => {
    setSalvando(true);
    try {
      await updateDoc(doc(db, 'atendimentosPrivado', id), { anotacoes: texto, anotacoesAtualizadasEm: serverTimestamp() });
      showToast('Anotações salvas.');
    } catch (e) { showToast('Não foi possível salvar: ' + (e?.message || ''), 'error'); }
    setSalvando(false);
  };
  return (
    <div>
      <p className="at-adm-sigilo">
        Protegidas por sigilo profissional: só você, a psicóloga deste atendimento, consegue ler. Nem outras administradoras nem as pessoas atendidas têm acesso.
        Registre o necessário (Resolução CFP nº 01/2009); evite dados que não ajudem no cuidado.
      </p>
      <textarea rows={6} value={texto} onChange={e => setTexto(e.target.value)} maxLength={50000} style={{ width: '100%', resize: 'vertical' }}
        placeholder="Evolução, combinados, temas para a próxima sessão…" />
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 8, flexWrap: 'wrap' }}>
        <button type="button" className="btn-primary" onClick={salvar} disabled={salvando}><IconCheck size={15} /> {salvando ? 'Salvando…' : 'Salvar anotações'}</button>
        {priv?.anotacoesAtualizadasEm && <span className="field-hint">Última alteração: {dataHora(ms(priv.anotacoesAtualizadasEm))}</span>}
      </div>
    </div>
  );
}

// ---- Configurações -----------------------------------------------------------
function Configuracoes({ inicial, status, onSalvo, showToast }) {
  const [f, setF] = useState({
    provedor: inicial.provedor === 'jitsi' ? 'jitsi' : 'daily',
    ativo: inicial.ativo !== false,
    salaDeEspera: inicial.salaDeEspera !== false,
    permitirChat: inicial.permitirChat !== false,
    telaPacientes: inicial.telaPacientes === true,
    beneficioDias: String(inicial.beneficioDias ?? 60),
    crp: inicial.crp || '',
    nomeProfissional: inicial.nomeProfissional || '',
  });
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const [modalidades, setModalidades] = useState(modalidadesDe(inicial));
  const [novaModalidade, setNovaModalidade] = useState('');
  const addModalidade = () => {
    const nome = novaModalidade.trim().slice(0, 60);
    const id = idModalidade(nome);
    if (!id) return;
    if (modalidades.some(m => m.id === id)) { showToast('Esta modalidade já está na lista.', 'error'); return; }
    setModalidades(l => [...l, { id, nome }]);
    setNovaModalidade('');
  };
  const salvar = async () => {
    const dias = Number(f.beneficioDias);
    if (!Number.isFinite(dias) || dias < 0 || dias > 365) { showToast('O benefício vai de 0 a 365 dias.', 'error'); return; }
    if (!modalidades.length) { showToast('Mantenha pelo menos uma modalidade.', 'error'); return; }
    try {
      await setDoc(doc(db, 'configuracoes', 'atendimentos'), {
        provedor: f.provedor, ativo: f.ativo, salaDeEspera: f.salaDeEspera, beneficioDias: Math.round(dias),
        permitirChat: f.permitirChat, telaPacientes: f.telaPacientes,
        modalidades: modalidades.map(m => ({ id: m.id, nome: m.nome.trim() || m.id })),
        crp: f.crp.trim(), nomeProfissional: f.nomeProfissional.trim(), atualizadoEm: serverTimestamp(),
      }, { merge: true });
      showToast('Configurações salvas.');
      onSalvo?.();
    } catch (e) { showToast('Não foi possível salvar: ' + (e?.message || ''), 'error'); }
  };
  return (
    <div>
      <div className="field-group">
        <label>Serviço de vídeo</label>
        <select value={f.provedor} onChange={e => set('provedor', e.target.value)}>
          <option value="daily">Daily.co (recomendado; precisa da chave no servidor)</option>
          <option value="jitsi">Jitsi público (somente teste)</option>
        </select>
        {status && f.provedor === 'daily' && !status.temChaveDaily && (
          <span className="field-hint">A chave do Daily ainda não está no servidor: enquanto isso, as salas são criadas no Jitsi (modo de teste).</span>
        )}
      </div>
      <label className="at-adm-check"><input type="checkbox" checked={f.ativo} onChange={e => set('ativo', e.target.checked)} /> Atendimentos ligados (permite criar novos)</label>
      <label className="at-adm-check"><input type="checkbox" checked={f.salaDeEspera} onChange={e => set('salaDeEspera', e.target.checked)} /> Sala de espera: a pessoa “bate na porta” e você admite a entrada</label>
      <label className="at-adm-check"><input type="checkbox" checked={f.permitirChat} onChange={e => set('permitirChat', e.target.checked)} /> Chat de texto dentro da sala</label>
      <label className="at-adm-check"><input type="checkbox" checked={f.telaPacientes} onChange={e => set('telaPacientes', e.target.checked)} /> Pacientes podem compartilhar a tela (você sempre pode)</label>
      <span className="field-hint">Valem no Daily e passam a valer na próxima vez que você entrar na sala. Pacientes nunca gravam, não trocam o nome nem mudam configurações da sala.</span>
      <div className="at-adm-linha">
        <div className="field-group" style={{ flex: '1 1 200px' }}>
          <label>Cortesia no app (dias após cada sessão)</label>
          <input inputMode="numeric" value={f.beneficioDias} onChange={e => set('beneficioDias', e.target.value)} />
          <span className="field-hint">Renovada a cada sessão. 0 desliga. Quem já assina não é alterada(o).</span>
        </div>
        <div className="field-group" style={{ flex: '1 1 160px' }}>
          <label>CRP</label>
          <input value={f.crp} onChange={e => set('crp', e.target.value)} placeholder="06/000000" />
        </div>
      </div>
      <div className="field-group">
        <label>Nome profissional (aparece no convite)</label>
        <input value={f.nomeProfissional} onChange={e => set('nomeProfissional', e.target.value)} placeholder="Ex.: Carla Zambi · Psicóloga" />
      </div>
      <div className="field-group">
        <label>Modalidades (tipos de sessão)</label>
        <span className="field-hint">Aparecem ao criar o atendimento, no convite, nos lembretes e no app da pessoa. Renomear ou remover não muda atendimentos já criados.</span>
        {modalidades.map((m, i) => (
          <div key={m.id} className="at-adm-linha at-adm-pessoa" style={{ marginTop: 8 }}>
            <input value={m.nome} maxLength={60} aria-label={`Nome da modalidade ${i + 1}`}
              onChange={e => setModalidades(l => l.map((x, j) => (j === i ? { ...x, nome: e.target.value } : x)))} />
            {modalidades.length > 1 && (
              <button type="button" className="btn-ghost" onClick={() => setModalidades(l => l.filter((_, j) => j !== i))} aria-label={`Remover ${m.nome}`}><IconTrash size={15} /></button>
            )}
          </div>
        ))}
        <div className="at-adm-linha at-adm-pessoa" style={{ marginTop: 8 }}>
          <input value={novaModalidade} onChange={e => setNovaModalidade(e.target.value)} maxLength={60} placeholder="Nova modalidade (ex.: Orientação parental)"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addModalidade(); } }} />
          <button type="button" className="btn-secondary" onClick={addModalidade} disabled={!novaModalidade.trim()}><IconPlus size={15} /> Adicionar</button>
        </div>
      </div>
      <button type="button" className="btn-primary" onClick={salvar}><IconCheck size={15} /> Salvar configurações</button>
    </div>
  );
}

// ---- Cartão "Próxima sessão" (Dashboard) -------------------------------------
// Aparece no início do painel quando a profissional tem sessão nos próximos 7
// dias. "Entrar na sala" abre direto como anfitriã (30 min antes até 30 min
// depois do fim); fora da janela, leva à agenda.
export function ProximaSessao({ irPara }) {
  const uid = auth.currentUser?.uid;
  const [lista, setLista] = useState([]);
  const [agora, setAgora] = useState(Date.now());
  const [abrindo, setAbrindo] = useState(false);
  const [erro, setErro] = useState('');
  useEffect(() => {
    if (!uid) return undefined;
    const u = onSnapshot(query(collection(db, 'atendimentos'), where('profissionalUid', '==', uid)),
      s => setLista(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setLista([]));
    const t = setInterval(() => setAgora(Date.now()), 30000);
    return () => { u(); clearInterval(t); };
  }, [uid]);
  const a = lista
    .filter(x => x.status === 'agendado' && ms(x.fim) + TOLERANCIA_MIN * 60000 >= agora && ms(x.inicio) - agora <= 7 * 86400000)
    .sort((x, y) => ms(x.inicio) - ms(y.inicio))[0];
  if (!a) return null;
  const aberta = agora >= ms(a.inicio) - LIBERA_PROF_MIN * 60000;
  const faltaMin = Math.ceil((ms(a.inicio) - agora) / 60000);
  const quando = faltaMin <= 0 ? 'Acontecendo agora' : faltaMin < 120 ? `Começa em ${faltaMin} min` : dataHora(ms(a.inicio));
  const entrar = async () => {
    setErro(''); setAbrindo(true);
    try {
      const r = await chamar('entrarNaSala', { atendimentoId: a.id });
      if (r?.url) window.open(r.url, '_blank', 'noopener');
    } catch (e) { setErro(e?.message || 'Não foi possível abrir a sala.'); }
    setAbrindo(false);
  };
  return (
    <section className="card at-adm-proxima">
      <h2 className="card-title"><IconVideo size={20} />Próxima sessão</h2>
      <div className="at-adm-topo">
        <div style={{ minWidth: 0 }}>
          <div className="at-adm-quando">{quando} · {a.duracaoMin} min</div>
          <h3 className="at-adm-titulo">{a.titulo}</h3>
          <span className="field-hint">{descricaoAtendimento(a)}{a.tipo === 'grupo' ? ` · ${a.totalParticipantes || 0} pessoas` : ''}{textoCobranca(a) ? ` · ${textoCobranca(a)}` : ''}{a.provedor !== 'daily' ? ' · modo de teste' : ''}</span>
        </div>
        <div className="at-adm-acoes">
          {aberta
            ? <button type="button" className="btn-primary" onClick={entrar} disabled={abrindo}><IconVideo size={16} /> {abrindo ? 'Abrindo…' : 'Entrar na sala'}</button>
            : <span className="field-hint">A sala abre {LIBERA_PROF_MIN} min antes</span>}
          <button type="button" className="btn-secondary" onClick={() => irPara?.('atendimentos')}>Ver agenda</button>
        </div>
      </div>
      {erro && <p className="field-hint" style={{ color: 'var(--erro, #B4415A)' }}>{erro}</p>}
    </section>
  );
}
