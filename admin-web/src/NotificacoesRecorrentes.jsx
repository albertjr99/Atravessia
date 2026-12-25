import React, { useEffect, useState } from 'react';
import { db } from './firebase';
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, Timestamp, updateDoc,
} from 'firebase/firestore';
import { IconTime } from './Icons';
import Recolhivel from './Recolhivel';
import SeletorOpcoes from './SeletorOpcoes';
import AcoesItem from './AcoesItem';
import {
  TIPOS_RECORRENCIA, DIAS_SEMANA, normalizarRecorrencia, validarRecorrencia,
  proximoEnvio, descreverRecorrencia, formatarEnvio, hojeBrasiliaISO,
} from './recorrenciaUtils';

// Notificações recorrentes (coleção notificacoesRecorrentes). A Cloud
// Function enviarNotificacoesRecorrentes confere a cada 15 minutos e, na hora
// marcada, publica o aviso como uma comunicação normal (push + sininho).
// Mesma tela no app (oamorqueefica/src/screens/admin/AdminNotificacoesRecorrentes.js).

// Tipos iguais aos do painel do app (o sininho usa o tipo para o ícone e o destino padrão).
const TIPOS = [
  { id: 'incentivo', label: 'Incentivo' },
  { id: 'live', label: 'Live / Evento' },
  { id: 'novidade', label: 'Novidade' },
  { id: 'lembrete', label: 'Lembrete' },
];

// Telas que o toque na notificação pode abrir ('' = lista de notificações).
const DESTINOS = [
  { id: '', label: 'Lista de notificações (padrão)' },
  { id: 'MainTabs', label: 'Início' },
  { id: 'CheckIn', label: 'Check-in emocional' },
  { id: 'Jornadas', label: 'Jornadas e Continue a travessia' },
  { id: 'Cursos', label: 'Cursos' },
  { id: 'Parcerias', label: 'Experimente a vida' },
  { id: 'Audios', label: 'Áudios' },
  { id: 'PequenasVitorias', label: 'Pequenas vitórias' },
  { id: 'DiarioGuiado', label: 'Diário guiado' },
  { id: 'AtravessIA', label: 'AtravessIA' },
];

const DIAS_MES = Array.from({ length: 28 }, (_, i) => ({ id: i + 1, label: `Dia ${i + 1}` }));

const formInicial = () => ({
  texto: '', tipo: 'incentivo', alvo: 'todos', screen: '',
  freq: 'semanal', hora: '09:00', diasSemana: [1], intervaloDias: '15', diaMes: 1,
  dataInicio: hojeBrasiliaISO(), dataFim: '', ativo: true,
});

export default function NotificacoesRecorrentes({ showToast, alvos }) {
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(formInicial);
  const [editId, setEditId] = useState(null);
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => onSnapshot(collection(db, 'notificacoesRecorrentes'), snap => {
    const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    docs.sort((a, b) => (a.proximoEnvio?.toMillis?.() ?? Infinity) - (b.proximoEnvio?.toMillis?.() ?? Infinity));
    setLista(docs);
  }, () => {}), []);

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const alternarDia = (id) => setForm(f => ({
    ...f, diasSemana: f.diasSemana.includes(id) ? f.diasSemana.filter(d => d !== id) : [...f.diasSemana, id],
  }));

  const editar = (item) => {
    const r = item.recorrencia || {};
    setForm({
      texto: item.texto || '', tipo: item.tipo || 'incentivo', alvo: item.alvo || 'todos', screen: item.screen || '',
      freq: r.tipo || 'diaria', hora: r.hora || '09:00', diasSemana: r.diasSemana || [1],
      intervaloDias: String(r.intervaloDias || 15), diaMes: r.diaMes || 1,
      dataInicio: r.dataInicio || hojeBrasiliaISO(), dataFim: r.dataFim || '', ativo: item.ativo !== false,
    });
    setEditId(item.id);
    setAberto(true);
    window.scrollTo?.({ top: 0, behavior: 'smooth' });
  };
  const cancelar = () => { setForm(formInicial()); setEditId(null); setAberto(false); };

  const salvar = async () => {
    if (salvando) return;
    if (!form.texto.trim()) { showToast('Escreva o texto da notificação.', 'error'); return; }
    const recorrencia = normalizarRecorrencia({
      tipo: form.freq, hora: form.hora, diasSemana: form.diasSemana,
      intervaloDias: Number(form.intervaloDias), diaMes: Number(form.diaMes),
      dataInicio: form.dataInicio, dataFim: form.dataFim,
    });
    const erro = validarRecorrencia(recorrencia);
    if (erro) { showToast(erro, 'error'); return; }
    const prox = form.ativo ? proximoEnvio(recorrencia) : null;
    if (form.ativo && !prox) { showToast('Com essas datas não há próximo envio. Confira a data de término.', 'error'); return; }
    setSalvando(true);
    try {
      const dados = {
        texto: form.texto.trim(), tipo: form.tipo, alvo: form.alvo, screen: form.screen || null,
        recorrencia, ativo: form.ativo, proximoEnvio: prox ? Timestamp.fromMillis(prox) : null,
        atualizadoEm: serverTimestamp(),
      };
      if (editId) await updateDoc(doc(db, 'notificacoesRecorrentes', editId), dados);
      else await addDoc(collection(db, 'notificacoesRecorrentes'), { ...dados, totalEnvios: 0, criadoEm: serverTimestamp() });
      showToast(prox ? `Programada. Próximo envio: ${formatarEnvio(prox)}.` : 'Programação salva (pausada).');
      cancelar();
    } catch (e) {
      showToast('Erro ao salvar: ' + (e.message || ''), 'error');
    }
    setSalvando(false);
  };

  const alternarAtivo = async (item) => {
    const ativar = item.ativo === false;
    const prox = ativar ? proximoEnvio(normalizarRecorrencia(item.recorrencia || {})) : null;
    if (ativar && !prox) { showToast('Não há próximo envio nessa programação. Edite as datas para retomar.', 'error'); return; }
    try {
      await updateDoc(doc(db, 'notificacoesRecorrentes', item.id), {
        ativo: ativar, proximoEnvio: prox ? Timestamp.fromMillis(prox) : null, atualizadoEm: serverTimestamp(),
      });
      showToast(ativar ? `Retomada. Próximo envio: ${formatarEnvio(prox)}.` : 'Programação pausada.');
    } catch (e) { showToast('Erro ao alterar: ' + (e.message || ''), 'error'); }
  };

  const apagar = async (item) => {
    if (!window.confirm('Apagar esta programação?\n\nOs próximos envios serão cancelados. Os avisos já enviados continuam no histórico.')) return;
    try {
      await deleteDoc(doc(db, 'notificacoesRecorrentes', item.id));
      showToast('Programação apagada.');
    } catch (e) { showToast('Erro ao apagar: ' + (e.message || ''), 'error'); }
  };

  const ativas = lista.filter(i => i.ativo !== false).length;

  return (
    <>
      <Recolhivel
        titulo={editId ? 'Editar envio recorrente' : 'Programar envio recorrente'}
        subtitulo="Ex.: toda segunda às 9h, a cada 15 dias, todo dia 1º do mês"
        icone={<IconTime size={18} />}
        aberto={aberto}
        onAlternar={setAberto}
        className="recolhivel-espaco"
      >
        <div className="field-group">
          <label>Mensagem</label>
          <textarea value={form.texto} onChange={e => set('texto', e.target.value)}
            placeholder="Escreva a mensagem que as usuárias verão..." rows={3} />
        </div>

        <div className="field-row">
          <div className="field-group">
            <label>Tipo</label>
            <SeletorOpcoes opcoes={TIPOS} valor={form.tipo} onChange={v => set('tipo', v)} titulo="Tipo" />
          </div>
          <div className="field-group">
            <label>Destinatárias</label>
            <SeletorOpcoes opcoes={alvos} valor={form.alvo} onChange={v => set('alvo', v)} titulo="Destinatárias" />
          </div>
        </div>

        <div className="field-group">
          <label>Ao tocar, abrir</label>
          <SeletorOpcoes opcoes={DESTINOS} valor={form.screen} onChange={v => set('screen', v)} titulo="Ao tocar, abrir" />
        </div>

        <div className="field-group">
          <label>Frequência</label>
          <SeletorOpcoes opcoes={TIPOS_RECORRENCIA} valor={form.freq} onChange={v => set('freq', v)} titulo="Frequência" />
        </div>

        {form.freq === 'semanal' && (
          <div className="field-group">
            <label>Dias da semana</label>
            <div className="chip-row" style={{ flexWrap: 'wrap' }}>
              {DIAS_SEMANA.map(d => {
                const sel = form.diasSemana.includes(d.id);
                return (
                  <button key={d.id} type="button" className={`chip ${sel ? 'chip-active' : ''}`}
                    aria-pressed={sel} aria-label={d.nome} onClick={() => alternarDia(d.id)}>{d.curto}</button>
                );
              })}
            </div>
          </div>
        )}

        <div className="field-row">
          {form.freq === 'intervalo' && (
            <div className="field-group">
              <label>De quantos em quantos dias</label>
              <input type="number" min={1} max={365} value={form.intervaloDias}
                onChange={e => set('intervaloDias', e.target.value.replace(/\D/g, ''))} />
              <span className="field-hint">A contagem começa na data de início.</span>
            </div>
          )}
          {form.freq === 'mensal' && (
            <div className="field-group">
              <label>Dia do mês</label>
              <SeletorOpcoes opcoes={DIAS_MES} valor={Number(form.diaMes)} onChange={v => set('diaMes', v)} titulo="Dia do mês" />
              <span className="field-hint">Até o dia 28, para valer em todos os meses.</span>
            </div>
          )}
          <div className="field-group">
            <label>Horário (Brasília)</label>
            <input type="time" value={form.hora} onChange={e => set('hora', e.target.value)} />
          </div>
        </div>

        <div className="field-row">
          <div className="field-group">
            <label>Começa em</label>
            <input type="date" value={form.dataInicio} onChange={e => set('dataInicio', e.target.value)} />
          </div>
          <div className="field-group">
            <label>Termina em (opcional)</label>
            <input type="date" value={form.dataFim} onChange={e => set('dataFim', e.target.value)} />
          </div>
        </div>

        <div className="toggle-row">
          <label className="toggle">
            <input type="checkbox" checked={form.ativo} onChange={e => set('ativo', e.target.checked)} />
            <span className="toggle-slider" />
          </label>
          <span style={{ fontSize: 13, color: 'var(--text-dark)' }}>
            <strong>Programação ativa</strong><br /><span style={{ color: 'var(--text-mid)' }}>Desligada, fica salva sem enviar.</span>
          </span>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, flexWrap: 'wrap' }}>
          {editId && <button type="button" className="btn-ghost" onClick={cancelar}>Cancelar edição</button>}
          <button type="button" className="btn-primary" onClick={salvar} disabled={salvando || !form.texto.trim()}>
            {salvando ? 'Salvando...' : editId ? 'Salvar alterações' : 'Programar envio'}
          </button>
        </div>
      </Recolhivel>

      <div className="card">
        <h2 className="card-title">Envios recorrentes{lista.length ? ` · ${ativas} ativa${ativas === 1 ? '' : 's'}` : ''}</h2>
        {lista.length === 0 ? (
          <p style={{ color: 'var(--text-light)', fontSize: 13 }}>Nenhum envio recorrente programado ainda.</p>
        ) : (
          <div className="list-grid">
            {lista.map(item => {
              const prox = item.proximoEnvio?.toMillis?.();
              const ult = item.ultimoEnvio?.toMillis?.();
              const pausada = item.ativo === false;
              const situacao = pausada
                ? (item.encerradoEm ? 'Encerrada (passou da data de término)' : 'Pausada')
                : prox ? `Próximo envio: ${formatarEnvio(prox)}` : 'Sem próximo envio';
              return (
                <div key={item.id} className={`list-card ${pausada ? 'inactive' : ''}`}>
                  <div className="list-card-icon"><IconTime size={18} /></div>
                  <div className="list-card-body">
                    <div className="list-card-title">{item.texto}</div>
                    <div className="list-card-desc">{descreverRecorrencia(normalizarRecorrencia(item.recorrencia || {}))}</div>
                    <div className="list-card-desc"><strong>{situacao}</strong>{ult ? ` · Último envio: ${formatarEnvio(ult)}` : ''}</div>
                    <div className="list-card-badges">
                      <span className="badge">{TIPOS.find(t => t.id === item.tipo)?.label || item.tipo}</span>
                      <span className="badge">{alvos.find(a => a.id === (item.alvo || 'todos'))?.label || item.alvo}</span>
                      {item.screen && <span className="badge">Abre: {DESTINOS.find(d => d.id === item.screen)?.label || item.screen}</span>}
                      {pausada && <span className="badge badge-inactive">{item.encerradoEm ? 'Encerrada' : 'Pausada'}</span>}
                    </div>
                    <AcoesItem onEditar={() => editar(item)} onApagar={() => apagar(item)} rotuloApagar="Apagar programação">
                      <button type="button" className="btn-ghost" onClick={() => alternarAtivo(item)}>{pausada ? 'Retomar' : 'Pausar'}</button>
                    </AcoesItem>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
