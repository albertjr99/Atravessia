import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TouchableOpacity, TextInput, Switch, Image, ActivityIndicator, Platform, Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, query, serverTimestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { ref as sRef, deleteObject, uploadBytesResumable, getDownloadURL } from 'firebase/storage';
import { db, storage } from '../../services/firebase';
import { uploadToStorage } from '../../utils/storageUpload';
import { confirmar } from '../../utils/confirm';
import { colors, fonts, spacing, criarEstilos } from '../../theme';
import { est, acento, BotaoAdmin, AcoesItem, useFormRecolhivel } from './adminEstilo';
import Recolhivel from '../../components/Recolhivel';
import SeletorOpcoes from '../../components/SeletorOpcoes';
import {
  TIPOS_MATERIAL_JORNADA, PASTA_MATERIAIS_JORNADA, useMateriaisJornada, precoMaterialTexto,
  centavosDeTexto, textoDeCentavos, obterUrlMaterial, abrirPdfMaterial, mensagemErroMaterial,
} from '../../utils/materiaisJornada';

// Materiais de uma jornada (PDF e áudio, gratuitos ou pagos) — mesma tela do
// painel web (admin-web/src/MateriaisJornada.jsx).
// Firestore: jornadas/{jornadaId}/materiais; vendas em vendasMateriaisJornada.
// Storage: jornadasMateriais/{jornadaId}/. Os pagos não guardam o link do
// arquivo no documento: quem comprou recebe um link temporário do servidor.
const MB = 1024 * 1024;
const LIMITES = { pdf: 100 * MB, audio: 200 * MB, imagem: 10 * MB };
const ACEITA = { pdf: 'application/pdf', audio: 'audio/*', imagem: 'image/*' };
const PRECO_MINIMO = 100;

const formVazio = (ordem = 0) => ({
  tipo: 'pdf', titulo: '', descricao: '', gratuito: true, preco: '', duracao: '',
  arquivoUrl: '', arquivoPath: '', arquivoTipo: '', arquivoNome: '',
  capaUrl: '', capaPath: '', ordem: String(ordem), ativo: true,
});

const nomeSeguro = (nome) => String(nome || '').trim().replace(/\s+/g, '_').replace(/[^\w.\-]/g, '') || 'arquivo';
const caminhosDe = (m) => [m?.arquivoPath, m?.capaPath].filter(Boolean);

function avisar(msg) {
  if (Platform.OS === 'web') window.alert(msg); else Alert.alert('', msg);
}

async function apagarArquivo(path) {
  if (!path) return;
  try { await deleteObject(sRef(storage, path)); } catch {}
}

function escolherArquivoWeb(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

// Escolhe e envia um arquivo para jornadasMateriais/{jornadaId}/, com
// progresso (0 a 100). Devolve { url, path, mime, nome } ou null se cancelou.
async function enviarArquivo(jornadaId, classe, onProgresso) {
  const confere = (mime, tam, nome) => {
    const ok = classe === 'pdf' ? mime === 'application/pdf' : mime.startsWith(`${classe === 'imagem' ? 'image' : classe}/`);
    if (!ok) throw new Error(`"${nome}" não é do tipo esperado (${classe === 'pdf' ? 'PDF' : classe === 'audio' ? 'áudio' : 'imagem'}).`);
    if (tam && tam > LIMITES[classe]) throw new Error(`"${nome}" passa de ${Math.round(LIMITES[classe] / MB)} MB.`);
  };
  if (Platform.OS === 'web') {
    const f = await escolherArquivoWeb(ACEITA[classe]);
    if (!f) return null;
    const mime = f.type || (classe === 'pdf' ? 'application/pdf' : '');
    confere(mime, f.size, f.name);
    const path = `${PASTA_MATERIAIS_JORNADA}/${jornadaId}/${Date.now()}_${nomeSeguro(f.name)}`;
    const r = sRef(storage, path);
    await new Promise((resolve, reject) => {
      const tarefa = uploadBytesResumable(r, f, { contentType: mime });
      tarefa.on('state_changed',
        (snap) => onProgresso(snap.totalBytes ? Math.round((snap.bytesTransferred / snap.totalBytes) * 100) : 0),
        reject, resolve);
    });
    return { url: await getDownloadURL(r), path, mime, nome: f.name };
  }
  const res = await DocumentPicker.getDocumentAsync({ type: ACEITA[classe], copyToCacheDirectory: true });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  const mime = a.mimeType || (classe === 'pdf' ? 'application/pdf' : classe === 'audio' ? 'audio/mpeg' : 'image/jpeg');
  confere(mime, a.size, a.name);
  const path = `${PASTA_MATERIAIS_JORNADA}/${jornadaId}/${Date.now()}_${nomeSeguro(a.name)}`;
  const url = await uploadToStorage(a.uri, path, mime, onProgresso);
  return { url, path, mime, nome: a.name };
}

export default function AdminMateriaisJornada({ jornada, rolagem, onVoltar }) {
  const jornadaId = jornada.id;
  const materiais = useMateriaisJornada(jornadaId, { todos: true });
  const f = useFormRecolhivel(rolagem);
  const [vendas, setVendas] = useState({});
  const [form, setForm] = useState(() => formVazio());
  const [editando, setEditando] = useState(null);
  const [enviados, setEnviados] = useState([]);
  const [enviando, setEnviando] = useState(null); // { campo, pct }
  const [salvando, setSalvando] = useState(false);
  const [erroForm, setErroForm] = useState('');
  const [abrindo, setAbrindo] = useState(null);

  // Vendas (só as pagas; reembolsadas não contam) por material.
  useEffect(() => onSnapshot(
    query(collection(db, 'vendasMateriaisJornada'), where('jornadaId', '==', jornadaId)),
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

  const enviar = async (campo, classe, aoEnviar) => {
    setErroForm('');
    setEnviando({ campo, pct: 0 });
    try {
      const arq = await enviarArquivo(jornadaId, classe, (pct) => setEnviando({ campo, pct }));
      if (arq) { setEnviados(p => [...p, arq.path]); aoEnviar(arq); }
    } catch (e) {
      setErroForm(e?.message || 'Não foi possível enviar o arquivo.');
    } finally { setEnviando(null); }
  };

  const limparForm = () => { setForm(formVazio((materiais || []).length)); setEditando(null); setEnviados([]); setErroForm(''); };

  const novo = () => { limparForm(); f.abrirERolar(); };

  const cancelar = async () => {
    const descartar = enviados;
    limparForm();
    f.setAberto(false);
    await Promise.all(descartar.map(apagarArquivo));
  };

  const editar = (m) => {
    setEditando(m);
    setEnviados([]);
    setErroForm('');
    setForm({
      ...formVazio(),
      tipo: m.tipo === 'audio' ? 'audio' : 'pdf', titulo: m.titulo || '', descricao: m.descricao || '',
      gratuito: m.gratuito === true, preco: textoDeCentavos(m.precoCentavos), duracao: m.duracao || '',
      arquivoUrl: m.arquivoUrl || '', arquivoPath: m.arquivoPath || '', arquivoTipo: m.arquivoTipo || '', arquivoNome: m.arquivoNome || '',
      capaUrl: m.capaUrl || '', capaPath: m.capaPath || '',
      ordem: m.ordem != null ? String(m.ordem) : '0', ativo: m.ativo === true,
    });
    f.abrirERolar();
  };

  const trocarTipo = (tipo) => setForm(p => (p.tipo === tipo ? p : {
    ...p, tipo, arquivoUrl: '', arquivoPath: '', arquivoTipo: '', arquivoNome: '',
  }));

  const salvar = async () => {
    const titulo = form.titulo.trim();
    if (!titulo) { setErroForm('Informe o título do material.'); return; }
    if (!form.arquivoPath) { setErroForm(form.tipo === 'audio' ? 'Envie o arquivo de áudio antes de salvar.' : 'Envie o PDF antes de salvar.'); return; }
    const precoCentavos = form.gratuito ? 0 : centavosDeTexto(form.preco);
    if (!form.gratuito && (!precoCentavos || precoCentavos < PRECO_MINIMO)) { setErroForm('Informe o preço do material (a partir de R$ 1,00).'); return; }

    setSalvando(true);
    setErroForm('');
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
      limparForm();
      f.setAberto(false);
      await Promise.all(sobras.map(apagarArquivo));
    } catch (e) {
      setErroForm(`Não foi possível salvar: ${e?.code || e?.message || 'tente novamente.'}`);
    } finally { setSalvando(false); }
  };

  const alternarAtivo = async (m) => {
    try { await updateDoc(doc(db, 'jornadas', jornadaId, 'materiais', m.id), { ativo: m.ativo !== true, atualizadoEm: serverTimestamp() }); }
    catch (e) { avisar(`Não foi possível alterar: ${e?.message || ''}`); }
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
    } catch (e) { avisar(`Não foi possível reordenar: ${e?.message || ''}`); }
  };

  const apagar = (m) => {
    const qtd = vendas[m.id]?.qtd || 0;
    const aviso = qtd > 0
      ? `${qtd} ${qtd === 1 ? 'pessoa comprou' : 'pessoas compraram'} este material e ${qtd === 1 ? 'perderá' : 'perderão'} o acesso. Para só tirar da vitrine, prefira desativar (quem comprou continua com acesso).`
      : 'O arquivo enviado também será apagado.';
    confirmar('Apagar material', `Apagar "${m.titulo || 'sem título'}"? ${aviso}`, async () => {
      try {
        await deleteDoc(doc(db, 'jornadas', jornadaId, 'materiais', m.id));
        await Promise.all(caminhosDe(m).map(apagarArquivo));
        if (editando?.id === m.id) limparForm();
      } catch (e) { avisar(`Não foi possível apagar: ${e?.message || ''}`); }
    }, 'Apagar');
  };

  const abrir = async (m) => {
    setAbrindo(m.id);
    try {
      const url = await obterUrlMaterial(jornadaId, m);
      await abrirPdfMaterial(url); // áudio também abre no navegador (prévia da admin)
    } catch (e) { avisar(mensagemErroMaterial(e)); }
    finally { setAbrindo(null); }
  };

  const BotaoEnvio = ({ campo, classe, rotulo, icone, aoEnviar }) => {
    const ativo = enviando?.campo === campo;
    return (
      <View style={{ gap: 6 }}>
        <TouchableOpacity style={[s.upload, !!enviando && { opacity: 0.6 }]} disabled={!!enviando}
          onPress={() => enviar(campo, classe, aoEnviar)} activeOpacity={0.8}>
          {ativo ? <ActivityIndicator size="small" color={colors.lilasTexto} /> : <Ionicons name={icone} size={18} color={colors.lilasTexto} />}
          <Text style={s.uploadTxt}>{ativo ? `Enviando… ${enviando.pct}%` : rotulo}</Text>
        </TouchableOpacity>
        {ativo && (
          <View style={s.barra}><View style={[s.barraCheia, { width: `${enviando.pct}%` }]} /></View>
        )}
      </View>
    );
  };

  const tipoForm = TIPOS_MATERIAL_JORNADA[form.tipo];

  return (
    <View>
      <TouchableOpacity onPress={onVoltar} style={s.voltar} accessibilityRole="button" accessibilityLabel="Voltar às jornadas">
        <Ionicons name="chevron-back" size={18} color={colors.lilasTexto} />
        <Text style={s.voltarTxt}>Voltar às jornadas</Text>
      </TouchableOpacity>
      <Text style={s.pageTitle}>{jornada.titulo}</Text>
      <Text style={s.pageSub}>
        Materiais em PDF e áudio desta jornada. Os gratuitos abrem para qualquer pessoa logada; os pagos são vendidos pelo app
        (Android) e pela web e liberados automaticamente após o pagamento. No iPhone, os pagos aparecem sem preço e sem compra.
      </Text>

      {resumo.qtd > 0 && (
        <View style={s.resumo}>
          <Ionicons name="bag-check-outline" size={18} color={acento('salvia').texto} />
          <Text style={s.resumoTxt}>{resumo.qtd} {resumo.qtd === 1 ? 'venda' : 'vendas'} nesta jornada · {precoMaterialTexto(resumo.total)}</Text>
        </View>
      )}

      <View onLayout={f.onLayout}>
        <Recolhivel
          titulo={editando ? `Editar: ${editando.titulo || 'material'}` : 'Novo material'}
          subtitulo={editando ? 'Altere e salve, ou cancele para descartar' : 'Toque para cadastrar um PDF ou áudio'}
          icone={editando ? 'create-outline' : 'add-circle-outline'}
          aberto={f.aberto}
          onAlternar={(v) => { if (v && !editando) setForm(formVazio((materiais || []).length)); f.setAberto(v); }}
        >
          <Text style={s.label}>Tipo</Text>
          <SeletorOpcoes titulo="Tipo" valor={form.tipo} onChange={trocarTipo}
            opcoes={Object.entries(TIPOS_MATERIAL_JORNADA).map(([id, t]) => ({ id, label: t.rotulo, icone: t.icone }))} />

          <Text style={s.label}>Título *</Text>
          <TextInput style={s.input} value={form.titulo} onChangeText={v => set('titulo', v)} placeholder="Ex.: Caderno de reflexões da semana" placeholderTextColor={colors.tl} />
          <Text style={s.label}>Descrição curta</Text>
          <TextInput style={[s.input, { minHeight: 64 }]} value={form.descricao} onChangeText={v => set('descricao', v)} multiline textAlignVertical="top"
            placeholder="Uma ou duas frases sobre o que a pessoa vai encontrar" placeholderTextColor={colors.tl} />

          <Text style={s.label}>{form.tipo === 'audio' ? 'Arquivo de áudio *' : 'Arquivo PDF *'}</Text>
          {!!form.arquivoPath && (
            <View style={s.arquivoOk}>
              <Ionicons name="checkmark-circle" size={16} color={colors.sageFg} />
              <Text style={s.arquivoOkTxt} numberOfLines={1}>{form.arquivoNome || form.arquivoPath.split('/').pop()}</Text>
            </View>
          )}
          <BotaoEnvio campo="arquivo" classe={form.tipo} icone="cloud-upload-outline"
            rotulo={form.arquivoPath ? 'Trocar arquivo' : form.tipo === 'audio' ? 'Enviar áudio' : 'Enviar PDF'}
            aoEnviar={(a) => setForm(p => ({ ...p, arquivoUrl: a.url, arquivoPath: a.path, arquivoTipo: a.mime, arquivoNome: a.nome }))} />
          <Text style={s.dica}>{tipoForm.rotulo} até {Math.round(LIMITES[form.tipo] / MB)} MB.</Text>

          {form.tipo === 'audio' && (
            <>
              <Text style={s.label}>Duração (opcional)</Text>
              <TextInput style={s.input} value={form.duracao} onChangeText={v => set('duracao', v)} placeholder="Ex.: 12 min" placeholderTextColor={colors.tl} />
            </>
          )}

          <Text style={s.label}>Cobrança</Text>
          <SeletorOpcoes titulo="Cobrança" valor={form.gratuito ? 'gratuito' : 'pago'} onChange={v => set('gratuito', v === 'gratuito')}
            opcoes={[{ id: 'gratuito', label: 'Gratuito', icone: 'gift-outline' }, { id: 'pago', label: 'Pago', icone: 'card-outline' }]} />
          {!form.gratuito && (
            <>
              <Text style={s.label}>Preço (R$) *</Text>
              <TextInput style={s.input} value={form.preco} onChangeText={v => set('preco', v.replace(/[^\d,.]/g, ''))} keyboardType="decimal-pad"
                placeholder="Ex.: 19,90" placeholderTextColor={colors.tl} />
              <Text style={s.dica}>Pagamento único pelo Stripe. O acesso é liberado sozinho e não expira.</Text>
            </>
          )}

          <Text style={s.label}>Capa (opcional)</Text>
          <View style={s.capaLinha}>
            {form.capaUrl ? <Image source={{ uri: form.capaUrl }} style={s.capa} /> : (
              <View style={[s.capa, s.capaVazia]}><Ionicons name={tipoForm.icone} size={22} color={colors.lilasIcone} /></View>
            )}
            <View style={{ flex: 1, gap: 6 }}>
              <BotaoEnvio campo="capa" classe="imagem" icone="image-outline" rotulo={form.capaUrl ? 'Trocar capa' : 'Enviar capa'}
                aoEnviar={(a) => setForm(p => ({ ...p, capaUrl: a.url, capaPath: a.path }))} />
              {!!form.capaUrl && (
                <TouchableOpacity onPress={() => setForm(p => ({ ...p, capaUrl: '', capaPath: '' }))}>
                  <Text style={s.link}>Remover capa</Text>
                </TouchableOpacity>
              )}
              <Text style={s.dica}>Sem capa, o app mostra o ícone do tipo.</Text>
            </View>
          </View>

          <View style={{ width: 120 }}>
            <Text style={s.label}>Ordem</Text>
            <TextInput style={s.input} value={form.ordem} onChangeText={v => set('ordem', v.replace(/[^\d-]/g, ''))} keyboardType="number-pad" placeholder="0" placeholderTextColor={colors.tl} />
          </View>
          <View style={s.chave}>
            <Text style={s.chaveTxt}>Ativo (visível no app)</Text>
            <Switch value={form.ativo} onValueChange={v => set('ativo', v)} trackColor={{ true: colors.lav4 }} />
          </View>

          {!!erroForm && <Text style={s.erro}>{erroForm}</Text>}
          <View style={[s.linha, { marginTop: spacing.md }]}>
            <BotaoAdmin title="Cancelar" variant="secondary" onPress={cancelar} disabled={salvando} style={{ flex: 1 }} />
            <BotaoAdmin title={salvando ? 'Salvando…' : 'Salvar'} icone="checkmark" onPress={salvar} disabled={salvando || !!enviando} style={{ flex: 1 }} />
          </View>
        </Recolhivel>
      </View>

      {!f.aberto && (
        <BotaoAdmin title="+ Novo material" onPress={novo} style={{ marginTop: spacing.md, alignSelf: 'flex-start' }} />
      )}

      <Text style={[s.secao, { marginTop: spacing.lg }]}>Materiais ({materiais?.length || 0})</Text>
      {materiais === undefined ? <ActivityIndicator color={colors.lav4} style={{ marginTop: 16 }} />
        : materiais.length === 0 ? <Text style={s.dica}>Nenhum material nesta jornada ainda.</Text>
          : (
            <View style={s.lista}>
              {materiais.map((m, i) => {
                const t = TIPOS_MATERIAL_JORNADA[m.tipo] || TIPOS_MATERIAL_JORNADA.pdf;
                const v = vendas[m.id];
                return (
                  <View key={m.id} style={[s.item, m.ativo !== true && { opacity: 0.75 }]}>
                    <View style={[s.linha, { alignItems: 'flex-start' }]}>
                      {m.capaUrl ? <Image source={{ uri: m.capaUrl }} style={s.thumb} /> : (
                        <View style={[s.thumb, s.capaVazia]}><Ionicons name={t.icone} size={22} color={colors.lilasIcone} /></View>
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.itemTit} numberOfLines={2}>{m.titulo || 'Sem título'}</Text>
                        {!!m.descricao && <Text style={s.itemDesc} numberOfLines={2}>{m.descricao}</Text>}
                        <View style={s.etiquetas}>
                          <Text style={s.etq}>{t.rotulo}{m.tipo === 'audio' && m.duracao ? ` · ${m.duracao}` : ''}</Text>
                          <Text style={[s.etq, m.gratuito === true ? s.etqVerde : s.etqLilas]}>{m.gratuito === true ? 'Gratuito' : precoMaterialTexto(m.precoCentavos)}</Text>
                          <Text style={[s.etq, m.ativo === true ? s.etqVerde : s.etqRasc]}>{m.ativo === true ? 'Ativo' : 'Inativo'}</Text>
                          {m.gratuito !== true && (
                            <Text style={s.etq}>{v?.qtd || 0} {(v?.qtd || 0) === 1 ? 'venda' : 'vendas'}{v?.qtd ? ` · ${precoMaterialTexto(v.totalCentavos)}` : ''}</Text>
                          )}
                        </View>
                      </View>
                      <View style={s.ordemCol}>
                        <TouchableOpacity onPress={() => mover(i, -1)} disabled={i === 0} style={[s.mini, i === 0 && { opacity: 0.3 }]} accessibilityLabel="Subir material">
                          <Ionicons name="arrow-up" size={16} color={colors.lilasTexto} />
                        </TouchableOpacity>
                        <TouchableOpacity onPress={() => mover(i, 1)} disabled={i === materiais.length - 1} style={[s.mini, i === materiais.length - 1 && { opacity: 0.3 }]} accessibilityLabel="Descer material">
                          <Ionicons name="arrow-down" size={16} color={colors.lilasTexto} />
                        </TouchableOpacity>
                      </View>
                    </View>
                    <AcoesItem
                      onEditar={() => editar(m)}
                      onApagar={() => apagar(m)}
                      rotuloApagar="Apagar material"
                      extra={(
                        <>
                          <TouchableOpacity style={s.extraBtn} onPress={() => abrir(m)} disabled={abrindo === m.id} activeOpacity={0.8}>
                            {abrindo === m.id ? <ActivityIndicator size="small" color={colors.lilasTexto} /> : <Ionicons name="open-outline" size={16} color={colors.lilasTexto} />}
                            <Text style={s.extraTxt}>Abrir</Text>
                          </TouchableOpacity>
                          <View style={s.extraBtn}>
                            <Switch value={m.ativo === true} onValueChange={() => alternarAtivo(m)} trackColor={{ true: colors.lav4 }}
                              style={{ transform: [{ scaleX: 0.8 }, { scaleY: 0.8 }] }} accessibilityLabel={m.ativo === true ? 'Desativar' : 'Ativar'} />
                          </View>
                        </>
                      )}
                    />
                  </View>
                );
              })}
            </View>
          )}
    </View>
  );
}

const s = criarEstilos(() => ({
  voltar: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, alignSelf: 'flex-start' },
  voltarTxt: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.lilasTexto },
  pageTitle: est.titulo(),
  pageSub: { ...est.subtitulo(), marginBottom: spacing.md },
  secao: { ...est.secao(), marginBottom: 10 },
  label: est.rotulo(),
  dica: est.dica(),
  input: est.campo(),
  linha: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  resumo: { ...est.aviso('salvia'), flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: spacing.md },
  resumoTxt: { ...est.avisoTxt('salvia') },
  upload: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 46, paddingHorizontal: 14,
    borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.lav3, backgroundColor: colors.lav1,
  },
  uploadTxt: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.lilasTexto },
  barra: { height: 6, borderRadius: 3, backgroundColor: colors.lav2, overflow: 'hidden' },
  barraCheia: { height: 6, borderRadius: 3, backgroundColor: colors.lav4 },
  arquivoOk: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 },
  arquivoOkTxt: { flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.texto2 },
  capaLinha: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  capa: { width: 84, height: 84, borderRadius: 16, backgroundColor: colors.lav1 },
  capaVazia: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lav1 },
  link: { fontFamily: fonts.bodySemi, fontSize: 13, color: colors.lilasTexto, textDecorationLine: 'underline' },
  chave: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 12, gap: 12 },
  chaveTxt: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 14, color: colors.td },
  erro: { ...est.aviso('rosa'), ...est.avisoTxt('rosa'), marginTop: 10, flex: 0 },
  lista: { gap: 12 },
  item: { ...est.vidro(22), padding: 14 },
  thumb: { width: 60, height: 60, borderRadius: 14, backgroundColor: colors.lav1 },
  itemTit: { fontFamily: fonts.bodyBold, fontSize: 15.5, color: colors.titulo },
  itemDesc: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.texto2, marginTop: 2 },
  etiquetas: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  etq: {
    fontFamily: fonts.bodySemi, fontSize: 11.5, color: colors.texto2, backgroundColor: acento('neutro').fundo,
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: 'hidden',
  },
  etqVerde: { color: acento('salvia').texto, backgroundColor: acento('salvia').fundo },
  etqLilas: { color: acento('lilas').texto, backgroundColor: acento('lilas').fundo },
  etqRasc: { color: acento('dourado').texto, backgroundColor: acento('dourado').fundo },
  ordemCol: { gap: 6 },
  mini: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cardSolido },
  extraBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 8 },
  extraTxt: { fontFamily: fonts.bodySemi, fontSize: 13.5, color: colors.lilasTexto },
}), { escalar: false });
