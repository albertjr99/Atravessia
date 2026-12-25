import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { ref as sRef, deleteObject, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { httpsCallable } from 'firebase/functions';
import { db, storage, functions } from './firebase';
import Recolhivel from './Recolhivel';
import AcoesItem from './AcoesItem';
import { IconAudio, IconCheck, IconChevron, IconDoc, IconDown, IconEdit, IconEye, IconEyeOff, IconLink, IconPlus, IconUp, IconUpload } from './Icons';

// Materiais de uma jornada (PDF e áudio, gratuitos ou pagos) — porte de
// oamorqueefica/src/screens/admin/AdminMateriaisJornada.js.
// Firestore: jornadas/{jornadaId}/materiais/{materialId}
//   titulo, descricao, tipo ('pdf' | 'audio'), gratuito, precoCentavos (BRL),
//   ordem, ativo, capaUrl/capaPath, duracao (áudio), arquivoPath, arquivoTipo,
//   arquivoNome, arquivoUrl (só nos gratuitos: os pagos são entregues pela
//   function urlMaterialJornada a quem comprou).
// Vendas: vendasMateriaisJornada (gravadas pelo webhook do Stripe).
// Storage: jornadasMateriais/{jornadaId}/.
const MB = 1024 * 1024;
const LIMITES = { pdf: 100 * MB, audio: 200 * MB, imagem: 10 * MB };
const ACEITA = { pdf: 'application/pdf', audio: 'audio/*', imagem: 'image/*' };
const PRECO_MINIMO = 100;
const TIPOS = [
  { id: 'pdf', label: 'PDF', Icon: IconDoc },
  { id: 'audio', label: 'Áudio', Icon: IconAudio },
];
const tipoInfo = (id) => TIPOS.find(t => t.id === id) || TIPOS[0];

const formVazio = (ordem = 0) => ({
  tipo: 'pdf', titulo: '', descricao: '', gratuito: true, preco: '', duracao: '',
  arquivoUrl: '', arquivoPath: '', arquivoTipo: '', arquivoNome: '',
  capaUrl: '', capaPath: '', ordem: String(ordem), ativo: true,
});

export const precoTexto = (c) => ((Math.round(Number(c) || 0)) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
const textoDeCentavos = (c) => (Number(c) > 0 ? (Number(c) / 100).toFixed(2).replace('.', ',') : '');
// "19,90" | "19.90" | "1.000" -> centavos (mesma regra do app)
function centavosDeTexto(texto) {
  const limpo = String(texto ?? '').replace(/[^\d,.]/g, '');
  if (!limpo) return null;
  let i = Math.max(limpo.lastIndexOf(','), limpo.lastIndexOf('.'));
  if (i >= 0 && !/^\d{1,2}$/.test(limpo.slice(i + 1))) i = -1;
  const inteiro = (i >= 0 ? limpo.slice(0, i) : limpo).replace(/[,.]/g, '') || '0';
  const decimal = i >= 0 ? limpo.slice(i + 1).padEnd(2, '0').slice(0, 2) : '00';
  const n = Number(inteiro) * 100 + Number(decimal);
  return Number.isFinite(n) ? n : null;
}
const nomeSeguro = (nome) => String(nome || '').trim().replace(/\s+/g, '_').replace(/[^\w.\-]/g, '') || 'arquivo';
const caminhosDe = (m) => [m?.arquivoPath, m?.capaPath].filter(Boolean);
const ordenar = (lista) => [...lista].sort((a, b) =>
  (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR'));

async function apagarArquivo(path) {
  if (!path) return;
  try { await deleteObject(sRef(storage, path)); } catch { /* já não existe */ }
}

function Chips({ opcoes, valor, onChange }) {
  return (
    <div className="chip-row" style={{ marginBottom: 0 }}>
      {opcoes.map(o => (
        <button key={o.id} type="button" className={`chip ${valor === o.id ? 'chip-active' : ''}`} onClick={() => onChange(o.id)}>{o.label}</button>
      ))}
    </div>
  );
}

export default function MateriaisJornada({ jornada, onVoltar, showToast }) {
  const jornadaId = jornada.id;
  const [materiais, setMateriais] = useState(null);
  const [erro, setErro] = useState('');
  const [vendas, setVendas] = useState({});
  const [aberto, setAberto] = useState(false);
  const [form, setForm] = useState(() => formVazio());
  const [editando, setEditando] = useState(null);
  const [enviados, setEnviados] = useState([]);
  const [enviando, setEnviando] = useState(null); // { campo, pct }
  const [salvando, setSalvando] = useState(false);
  const [abrindo, setAbrindo] = useState(null);
  const formRef = useRef(null);

  useEffect(() => onSnapshot(collection(db, 'jornadas', jornadaId, 'materiais'),
    (snap) => { setMateriais(ordenar(snap.docs.map(d => ({ id: d.id, ...d.data() })))); setErro(''); },
    (e) => { setMateriais([]); setErro(e?.message || 'Erro ao carregar.'); }), [jornadaId]);

  // Vendas por material (reembolsadas não contam).
  useEffect(() => onSnapshot(query(collection(db, 'vendasMateriaisJornada'), where('jornadaId', '==', jornadaId)),
    (snap) => {
      const mapa = {};
      snap.docs.forEach(d => {
        const v = d.data();
        if (v.status === 'reembolsada') return;
        const atual = mapa[v.materialId] || { qtd: 0, totalCentavos: 0 };
        mapa[v.materialId] = { qtd: atual.qtd + 1, totalCentavos: atual.totalCentavos + (Number(v.valorPagoCentavos) || 0) };
      });
      setVendas(mapa);
    },
    () => setVendas({})), [jornadaId]);

  const resumo = useMemo(() => Object.values(vendas).reduce((a, v) => ({ qtd: a.qtd + v.qtd, total: a.total + v.totalCentavos }), { qtd: 0, total: 0 }), [vendas]);
  const set = (campo, v) => setForm(p => ({ ...p, [campo]: v }));

  const subir = (campo, classe, file, aoEnviar) => {
    if (!file) return;
    const mime = file.type || (classe === 'pdf' ? 'application/pdf' : '');
    const ok = classe === 'pdf' ? mime === 'application/pdf' : mime.startsWith(`${classe === 'imagem' ? 'image' : classe}/`);
    if (!ok) { showToast(`"${file.name}" não é do tipo esperado.`, 'error'); return; }
    if (file.size > LIMITES[classe]) { showToast(`"${file.name}" passa de ${Math.round(LIMITES[classe] / MB)} MB.`, 'error'); return; }
    const path = `jornadasMateriais/${jornadaId}/${Date.now()}_${nomeSeguro(file.name)}`;
    const r = sRef(storage, path);
    const tarefa = uploadBytesResumable(r, file, { contentType: mime });
    setEnviando({ campo, pct: 0 });
    tarefa.on('state_changed',
      (snap) => setEnviando({ campo, pct: snap.totalBytes ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0 }),
      (e) => { setEnviando(null); showToast('Não foi possível enviar o arquivo: ' + (e?.message || ''), 'error'); },
      async () => {
        try {
          const url = await getDownloadURL(r);
          setEnviados(p => [...p, path]);
          aoEnviar({ url, path, mime, nome: file.name });
        } catch (e) {
          showToast('Arquivo enviado, mas o link não foi gerado: ' + (e?.message || ''), 'error');
        } finally { setEnviando(null); }
      });
  };

  const limpar = () => { setForm(formVazio((materiais || []).length)); setEditando(null); setEnviados([]); };
  const novo = () => {
    limpar();
    setAberto(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };
  const cancelar = async () => {
    const descartar = enviados;
    limpar();
    setAberto(false);
    await Promise.all(descartar.map(apagarArquivo));
  };

  const editar = (m) => {
    setEditando(m);
    setEnviados([]);
    setForm({
      ...formVazio(),
      tipo: m.tipo === 'audio' ? 'audio' : 'pdf', titulo: m.titulo || '', descricao: m.descricao || '',
      gratuito: m.gratuito === true, preco: textoDeCentavos(m.precoCentavos), duracao: m.duracao || '',
      arquivoUrl: m.arquivoUrl || '', arquivoPath: m.arquivoPath || '', arquivoTipo: m.arquivoTipo || '', arquivoNome: m.arquivoNome || '',
      capaUrl: m.capaUrl || '', capaPath: m.capaPath || '',
      ordem: m.ordem != null ? String(m.ordem) : '0', ativo: m.ativo === true,
    });
    setAberto(true);
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
  };

  const trocarTipo = (tipo) => setForm(p => (p.tipo === tipo ? p : {
    ...p, tipo, arquivoUrl: '', arquivoPath: '', arquivoTipo: '', arquivoNome: '',
  }));

  const salvar = async () => {
    const titulo = form.titulo.trim();
    if (!titulo) { showToast('Informe o título do material.', 'error'); return; }
    if (!form.arquivoPath) { showToast(form.tipo === 'audio' ? 'Envie o arquivo de áudio antes de salvar.' : 'Envie o PDF antes de salvar.', 'error'); return; }
    const precoCentavos = form.gratuito ? 0 : centavosDeTexto(form.preco);
    if (!form.gratuito && (!precoCentavos || precoCentavos < PRECO_MINIMO)) { showToast('Informe o preço do material (a partir de R$ 1,00).', 'error'); return; }

    setSalvando(true);
    try {
      // Gratuito: guarda o link com token (abre na hora). Pago: nunca guarda o link.
      let arquivoUrl = '';
      if (form.gratuito) {
        arquivoUrl = form.arquivoUrl;
        if (!arquivoUrl) arquivoUrl = await getDownloadURL(sRef(storage, form.arquivoPath)).catch(() => '');
      }
      const dados = {
        tipo: form.tipo, titulo: titulo.slice(0, 160), descricao: form.descricao.trim().slice(0, 400),
        gratuito: !!form.gratuito, precoCentavos,
        duracao: form.tipo === 'audio' ? form.duracao.trim().slice(0, 20) : '',
        arquivoPath: form.arquivoPath, arquivoTipo: form.arquivoTipo, arquivoNome: String(form.arquivoNome || '').slice(0, 200), arquivoUrl,
        capaUrl: form.capaUrl, capaPath: form.capaPath,
        ordem: Number(form.ordem) || 0, ativo: !!form.ativo,
      };
      if (editando) await updateDoc(doc(db, 'jornadas', jornadaId, 'materiais', editando.id), { ...dados, atualizadoEm: serverTimestamp() });
      else await addDoc(collection(db, 'jornadas', jornadaId, 'materiais'), { ...dados, criadoEm: serverTimestamp() });
      const usados = new Set(caminhosDe(dados));
      const sobras = [...enviados, ...caminhosDe(editando)].filter(p => !usados.has(p));
      showToast(editando ? 'Material atualizado.' : 'Material cadastrado.');
      limpar();
      setAberto(false);
      await Promise.all(sobras.map(apagarArquivo));
    } catch (e) {
      showToast('Não foi possível salvar: ' + (e?.message || ''), 'error');
    } finally { setSalvando(false); }
  };

  const alternarAtivo = async (m) => {
    try {
      await updateDoc(doc(db, 'jornadas', jornadaId, 'materiais', m.id), { ativo: m.ativo !== true, atualizadoEm: serverTimestamp() });
      showToast(m.ativo === true ? 'Material desativado.' : 'Material ativado no app.');
    } catch (e) { showToast('Não foi possível alterar: ' + (e?.message || ''), 'error'); }
  };

  // Reordena trocando de lugar com o vizinho e renumerando 0, 1, 2…
  const mover = async (i, d) => {
    const lista = [...(materiais || [])];
    const j = i + d;
    if (j < 0 || j >= lista.length) return;
    [lista[i], lista[j]] = [lista[j], lista[i]];
    try {
      const lote = writeBatch(db);
      lista.forEach((m, k) => { if (Number(m.ordem) !== k) lote.update(doc(db, 'jornadas', jornadaId, 'materiais', m.id), { ordem: k }); });
      await lote.commit();
    } catch (e) { showToast('Não foi possível reordenar: ' + (e?.message || ''), 'error'); }
  };

  const apagar = async (m) => {
    const qtd = vendas[m.id]?.qtd || 0;
    const aviso = qtd > 0
      ? `${qtd} ${qtd === 1 ? 'pessoa comprou' : 'pessoas compraram'} este material e ${qtd === 1 ? 'perderá' : 'perderão'} o acesso. Para só tirar da vitrine, prefira desativar (quem comprou continua com acesso).`
      : 'O arquivo enviado também será apagado.';
    if (!window.confirm(`Apagar "${m.titulo || 'sem título'}"? ${aviso}`)) return;
    try {
      await deleteDoc(doc(db, 'jornadas', jornadaId, 'materiais', m.id));
      await Promise.all(caminhosDe(m).map(apagarArquivo));
      if (editando?.id === m.id) limpar();
      showToast('Material apagado.');
    } catch (e) { showToast('Não foi possível apagar: ' + (e?.message || ''), 'error'); }
  };

  const abrir = async (m) => {
    // Abre a aba já no clique (evita o bloqueio de pop-up) e carrega o link depois.
    const aba = window.open('', '_blank');
    setAbrindo(m.id);
    try {
      let url = m.gratuito === true && m.arquivoUrl ? m.arquivoUrl : '';
      if (!url) {
        const { data } = await httpsCallable(functions, 'urlMaterialJornada')({ jornadaId, materialId: m.id });
        url = data?.url || '';
      }
      if (!url) throw new Error('Não recebemos o link do arquivo.');
      if (aba) aba.location.href = url; else window.open(url, '_blank', 'noopener');
    } catch (e) {
      aba?.close();
      showToast('Não foi possível abrir o material: ' + (e?.message || ''), 'error');
    } finally { setAbrindo(null); }
  };

  const AreaEnvio = ({ campo, classe, rotulo, sub, aoEnviar }) => {
    const ativo = enviando?.campo === campo;
    return (
      <div>
        <label className="file-upload-area" style={enviando ? { opacity: 0.6, pointerEvents: 'none' } : undefined}>
          <input type="file" accept={ACEITA[classe]}
            onChange={e => { const fl = e.target.files?.[0]; subir(campo, classe, fl, aoEnviar); e.target.value = ''; }} />
          <div className="file-upload-icon"><IconUpload size={22} /></div>
          <div className="file-upload-text">{ativo ? `Enviando… ${enviando.pct}%` : rotulo}</div>
          {sub && <div className="file-upload-sub">{sub}</div>}
        </label>
        {ativo && (
          <div style={{ marginTop: 8 }}>
            <div className="upload-progress"><div className="upload-progress-bar" style={{ width: `${enviando.pct}%` }} /></div>
          </div>
        )}
      </div>
    );
  };

  const TipoIcon = tipoInfo(form.tipo).Icon;

  return (
    <div className="screen-content">
      <button type="button" className="btn-ghost" onClick={onVoltar} style={{ marginBottom: 12 }}>
        <span style={{ display: 'inline-flex', transform: 'rotate(180deg)' }}><IconChevron size={15} /></span> Voltar às jornadas
      </button>
      <div className="screen-header-row">
        <div>
          <h1 className="screen-title">{jornada.titulo}</h1>
          <p className="screen-sub">
            Materiais em PDF e áudio desta jornada. Os gratuitos abrem para qualquer pessoa logada; os pagos são vendidos pelo
            app (Android) e pela web e liberados automaticamente após o pagamento. No iPhone, os pagos aparecem sem preço e sem compra.
          </p>
        </div>
        <button className="btn-primary" onClick={novo}>+ Novo material</button>
      </div>

      {resumo.qtd > 0 && (
        <div className="list-card" style={{ marginBottom: 16 }}>
          <div className="list-card-body">
            <div className="list-card-title">{resumo.qtd} {resumo.qtd === 1 ? 'venda' : 'vendas'} nesta jornada</div>
            <div className="list-card-desc">Total recebido: {precoTexto(resumo.total)} (sem contar reembolsos)</div>
          </div>
        </div>
      )}

      <div ref={formRef}>
        <Recolhivel
          titulo={editando ? `Editar: ${editando.titulo || 'material'}` : 'Novo material'}
          subtitulo={editando ? 'Altere e salve, ou cancele para descartar' : 'Clique para cadastrar um PDF ou áudio'}
          icone={editando ? <IconEdit size={16} /> : <IconPlus size={16} />}
          aberto={aberto}
          onAlternar={(v) => { if (v && !editando) setForm(formVazio((materiais || []).length)); setAberto(v); }}
        >
          <div className="field-group">
            <label>Tipo</label>
            <Chips opcoes={TIPOS} valor={form.tipo} onChange={trocarTipo} />
          </div>
          <div className="field-group">
            <label>Título *</label>
            <input type="text" value={form.titulo} onChange={e => set('titulo', e.target.value)} placeholder="Ex.: Caderno de reflexões da semana" />
          </div>
          <div className="field-group">
            <label>Descrição curta</label>
            <textarea rows={2} value={form.descricao} onChange={e => set('descricao', e.target.value)} placeholder="Uma ou duas frases sobre o que a pessoa vai encontrar" />
          </div>

          <div className="field-group">
            <label>{form.tipo === 'audio' ? 'Arquivo de áudio *' : 'Arquivo PDF *'}</label>
            {form.arquivoPath && (
              <p className="field-hint" style={{ marginTop: 0 }}>
                <IconCheck size={14} /> {form.arquivoNome || form.arquivoPath.split('/').pop()}
              </p>
            )}
            <AreaEnvio campo="arquivo" classe={form.tipo}
              rotulo={form.arquivoPath ? 'Trocar arquivo' : form.tipo === 'audio' ? 'Enviar áudio' : 'Enviar PDF'}
              sub={`${form.tipo === 'audio' ? 'MP3, M4A, WAV' : 'PDF'} · até ${Math.round(LIMITES[form.tipo] / MB)} MB`}
              aoEnviar={(a) => setForm(p => ({ ...p, arquivoUrl: a.url, arquivoPath: a.path, arquivoTipo: a.mime, arquivoNome: a.nome }))} />
          </div>

          {form.tipo === 'audio' && (
            <div className="field-group">
              <label>Duração (opcional)</label>
              <input type="text" value={form.duracao} onChange={e => set('duracao', e.target.value)} placeholder="Ex.: 12 min" />
            </div>
          )}

          <div className="field-row">
            <div className="field-group">
              <label>Cobrança</label>
              <Chips opcoes={[{ id: 'gratuito', label: 'Gratuito' }, { id: 'pago', label: 'Pago' }]} valor={form.gratuito ? 'gratuito' : 'pago'} onChange={v => set('gratuito', v === 'gratuito')} />
            </div>
            {!form.gratuito && (
              <div className="field-group">
                <label>Preço (R$) *</label>
                <input type="text" inputMode="decimal" value={form.preco} onChange={e => set('preco', e.target.value.replace(/[^\d,.]/g, ''))} placeholder="Ex.: 19,90" />
                <span className="field-hint">Pagamento único pelo Stripe. O acesso é liberado sozinho e não expira.</span>
              </div>
            )}
          </div>

          <div className="field-group">
            <label>Capa (opcional)</label>
            <div className="trv-capa-linha">
              {form.capaUrl ? <img className="trv-capa" src={form.capaUrl} alt="Capa" /> : <div className="trv-capa trv-capa-vazia"><TipoIcon size={22} /></div>}
              <div style={{ flex: 1, minWidth: 200 }}>
                <AreaEnvio campo="capa" classe="imagem" rotulo={form.capaUrl ? 'Trocar capa' : 'Enviar capa'} sub="Imagem até 10 MB · sem capa, o app mostra o ícone do tipo"
                  aoEnviar={(a) => setForm(p => ({ ...p, capaUrl: a.url, capaPath: a.path }))} />
                {form.capaUrl && <button type="button" className="btn-secondary" style={{ marginTop: 8 }} onClick={() => setForm(p => ({ ...p, capaUrl: '', capaPath: '' }))}>Remover capa</button>}
              </div>
            </div>
          </div>

          <div className="field-row">
            <div className="field-group">
              <label>Ordem</label>
              <input type="number" value={form.ordem} onChange={e => set('ordem', e.target.value)} placeholder="0" />
            </div>
            <div className="field-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
              <div className="toggle-row" style={{ marginBottom: 6 }}>
                <label className="toggle">
                  <input type="checkbox" checked={!!form.ativo} onChange={e => set('ativo', e.target.checked)} />
                  <span className="toggle-slider" />
                </label>
                <span style={{ fontSize: 13, color: 'var(--text-dark)' }}>Ativo (visível no app)</span>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn-secondary" onClick={cancelar} disabled={salvando}>Cancelar</button>
            <button type="button" className="btn-primary" onClick={salvar} disabled={salvando || !!enviando}>
              <IconCheck size={16} /> {salvando ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </Recolhivel>
      </div>

      <div className="section-label" style={{ marginTop: 18 }}>Materiais ({materiais?.length || 0})</div>
      {erro && <p className="field-hint" style={{ color: 'var(--cor-erro)' }}>Não foi possível carregar: {erro}</p>}
      {materiais === null ? (
        <div className="loading-state"><div className="spinner" style={{ margin: '0 auto 10px' }} />Carregando...</div>
      ) : materiais.length === 0 ? (
        <div className="empty-state">
          <div className="empty-icon"><IconDoc size={34} /></div>
          <p>Nenhum material nesta jornada ainda.</p>
        </div>
      ) : (
        <div className="list-grid">
          {materiais.map((m, i) => {
            const t = tipoInfo(m.tipo);
            const v = vendas[m.id];
            return (
              <div key={m.id} className={`list-card ${m.ativo === true ? '' : 'inactive'}`}>
                {m.capaUrl ? <img className="trv-thumb" src={m.capaUrl} alt="" loading="lazy" /> : <div className="list-card-icon"><t.Icon size={17} /></div>}
                <div className="list-card-body">
                  <div className="list-card-title">{m.titulo || '(sem título)'}</div>
                  {m.descricao && <div className="list-card-desc">{m.descricao}</div>}
                  <div className="list-card-badges">
                    <span className="badge">{t.label}{m.tipo === 'audio' && m.duracao ? ` · ${m.duracao}` : ''}</span>
                    <span className={`badge ${m.gratuito === true ? 'badge-perceber' : 'badge-acolher'}`}>{m.gratuito === true ? 'Gratuito' : precoTexto(m.precoCentavos)}</span>
                    <span className={`badge ${m.ativo === true ? 'badge-perceber' : 'badge-inactive'}`}>{m.ativo === true ? 'Ativo' : 'Inativo'}</span>
                    {m.gratuito !== true && (
                      <span className="badge badge-inactive">{v?.qtd || 0} {(v?.qtd || 0) === 1 ? 'venda' : 'vendas'}{v?.qtd ? ` · ${precoTexto(v.totalCentavos)}` : ''}</span>
                    )}
                  </div>
                  <AcoesItem onEditar={() => editar(m)} onApagar={() => apagar(m)} rotuloApagar="Apagar material">
                    <button type="button" className="btn-secondary" onClick={() => abrir(m)} disabled={abrindo === m.id}>
                      <IconLink size={15} /> {abrindo === m.id ? 'Abrindo…' : 'Abrir'}
                    </button>
                    <button type="button" className="btn-secondary" onClick={() => alternarAtivo(m)}>
                      {m.ativo === true ? <><IconEyeOff size={15} /> Desativar</> : <><IconEye size={15} /> Ativar</>}
                    </button>
                  </AcoesItem>
                </div>
                <div className="list-card-actions" style={{ flexDirection: 'column', gap: 6 }}>
                  <button type="button" className="icon-btn" disabled={i === 0} onClick={() => mover(i, -1)} title="Subir"><IconUp size={15} /></button>
                  <button type="button" className="icon-btn" disabled={i === materiais.length - 1} onClick={() => mover(i, 1)} title="Descer"><IconDown size={15} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
