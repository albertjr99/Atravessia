import React, { useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, TextInput, Alert, Switch } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, Timestamp, updateDoc,
} from 'firebase/firestore';
import { db } from '../../services/firebase';
import { colors, fonts, spacing, criarEstilos } from '../../theme';
import { est, acento, BotaoAdmin, AcoesItem } from './adminEstilo';
import { confirmar } from '../../utils/confirm';
import Recolhivel from '../../components/Recolhivel';
import SeletorOpcoes from '../../components/SeletorOpcoes';
import { mascaraDataBR, brParaISO, isoParaBR } from '../../utils/vigencia';
import {
  TIPOS_RECORRENCIA, DIAS_SEMANA, normalizarRecorrencia, validarRecorrencia,
  proximoEnvio, descreverRecorrencia, formatarEnvio, hojeBrasiliaISO,
} from '../../utils/recorrencia';

// Notificações recorrentes (coleção notificacoesRecorrentes). A Cloud
// Function enviarNotificacoesRecorrentes confere a cada 15 minutos e, na hora
// marcada, publica o aviso como uma comunicação normal (push + sininho).
// Mesma tela no painel web (admin-web/src/NotificacoesRecorrentes.jsx).

// Telas que o toque na notificação pode abrir ('' = lista de notificações).
export const DESTINOS = [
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

const mascaraHora = (txt) => {
  const d = String(txt || '').replace(/\D/g, '').slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
};

const formInicial = () => ({
  texto: '', tipo: 'incentivo', alvo: 'todos', screen: '',
  freq: 'semanal', hora: '09:00', diasSemana: [1], intervaloDias: '15', diaMes: 1,
  dataInicio: isoParaBR(hojeBrasiliaISO()), dataFim: '', ativo: true,
});

export default function AdminNotificacoesRecorrentes({ tipos, alvos }) {
  const [lista, setLista] = useState([]);
  const [form, setForm] = useState(formInicial);
  const [editId, setEditId] = useState(null);
  const [aberto, setAberto] = useState(false);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => onSnapshot(collection(db, 'notificacoesRecorrentes'), (snap) => {
    const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    // Ativas primeiro, pela data do próximo envio.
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
      dataInicio: isoParaBR(r.dataInicio || ''), dataFim: isoParaBR(r.dataFim || ''), ativo: item.ativo !== false,
    });
    setEditId(item.id);
    setAberto(true);
  };
  const cancelar = () => { setForm(formInicial()); setEditId(null); setAberto(false); };

  const salvar = async () => {
    if (salvando) return;
    if (!form.texto.trim()) { Alert.alert('Atenção', 'Escreva o texto da notificação.'); return; }
    const dataInicio = brParaISO(form.dataInicio);
    const dataFim = brParaISO(form.dataFim);
    if (!dataInicio) { Alert.alert('Atenção', 'Informe a data de início no formato dd/mm/aaaa.'); return; }
    if (dataFim === null) { Alert.alert('Atenção', 'A data de término precisa estar no formato dd/mm/aaaa (ou fique em branco).'); return; }
    const recorrencia = normalizarRecorrencia({
      tipo: form.freq, hora: form.hora, diasSemana: form.diasSemana,
      intervaloDias: Number(form.intervaloDias), diaMes: Number(form.diaMes), dataInicio, dataFim,
    });
    const erro = validarRecorrencia(recorrencia);
    if (erro) { Alert.alert('Atenção', erro); return; }
    const prox = form.ativo ? proximoEnvio(recorrencia) : null;
    if (form.ativo && !prox) { Alert.alert('Atenção', 'Com essas datas não há próximo envio. Confira a data de término.'); return; }
    setSalvando(true);
    try {
      const dados = {
        texto: form.texto.trim(), tipo: form.tipo, alvo: form.alvo, screen: form.screen || null,
        recorrencia, ativo: form.ativo, proximoEnvio: prox ? Timestamp.fromMillis(prox) : null,
        atualizadoEm: serverTimestamp(),
      };
      if (editId) await updateDoc(doc(db, 'notificacoesRecorrentes', editId), dados);
      else await addDoc(collection(db, 'notificacoesRecorrentes'), { ...dados, totalEnvios: 0, criadoEm: serverTimestamp() });
      Alert.alert('Pronto', prox ? `Programada. Próximo envio: ${formatarEnvio(prox)}.` : 'Programação salva (pausada).');
      cancelar();
    } catch (e) {
      Alert.alert('Erro', 'Não foi possível salvar a programação. Verifique a conexão.');
    } finally {
      setSalvando(false);
    }
  };

  const alternarAtivo = async (item) => {
    const ativar = item.ativo === false;
    const prox = ativar ? proximoEnvio(normalizarRecorrencia(item.recorrencia || {})) : null;
    if (ativar && !prox) { Alert.alert('Atenção', 'Não há próximo envio nessa programação. Edite as datas para retomar.'); return; }
    try {
      await updateDoc(doc(db, 'notificacoesRecorrentes', item.id), {
        ativo: ativar, proximoEnvio: prox ? Timestamp.fromMillis(prox) : null, atualizadoEm: serverTimestamp(),
      });
    } catch {
      Alert.alert('Erro', 'Não foi possível alterar a programação.');
    }
  };

  const apagar = (item) => confirmar('Apagar programação', 'Os próximos envios desta notificação serão cancelados. Os avisos já enviados continuam na lista de publicadas.',
    () => deleteDoc(doc(db, 'notificacoesRecorrentes', item.id)).catch(() => Alert.alert('Erro', 'Não foi possível apagar.')),
    'Apagar');

  const ativas = lista.filter(i => i.ativo !== false).length;

  return (
    <View style={{ marginBottom: spacing.xl }}>
      <Recolhivel
        titulo={editId ? 'Editar envio recorrente' : 'Programar envio recorrente'}
        subtitulo="Ex.: toda segunda às 9h, a cada 15 dias, todo dia 1º do mês"
        icone="repeat-outline"
        aberto={aberto}
        onAlternar={setAberto}
        estilo={{ marginBottom: spacing.md }}
      >
        <Text style={st.label}>Mensagem</Text>
        <TextInput
          style={[st.input, { minHeight: 80, textAlignVertical: 'top' }]}
          placeholder="Escreva a mensagem que as usuárias verão..."
          placeholderTextColor={colors.tl}
          multiline
          value={form.texto}
          onChangeText={v => set('texto', v)}
        />

        <Text style={st.label}>Tipo</Text>
        <SeletorOpcoes opcoes={tipos} valor={form.tipo} onChange={v => set('tipo', v)} titulo="Tipo" />

        <Text style={st.label}>Destinatárias</Text>
        <SeletorOpcoes opcoes={alvos} valor={form.alvo} onChange={v => set('alvo', v)} titulo="Destinatárias" />

        <Text style={st.label}>Ao tocar, abrir</Text>
        <SeletorOpcoes opcoes={DESTINOS} valor={form.screen} onChange={v => set('screen', v)} titulo="Ao tocar, abrir" />

        <Text style={st.label}>Frequência</Text>
        <SeletorOpcoes opcoes={TIPOS_RECORRENCIA} valor={form.freq} onChange={v => set('freq', v)} titulo="Frequência" />

        {form.freq === 'semanal' && (
          <>
            <Text style={st.label}>Dias da semana</Text>
            <View style={st.row}>
              {DIAS_SEMANA.map(d => {
                const sel = form.diasSemana.includes(d.id);
                return (
                  <TouchableOpacity key={d.id} style={[st.chip, sel && st.chipSel]} onPress={() => alternarDia(d.id)}
                    accessibilityRole="checkbox" accessibilityState={{ checked: sel }} accessibilityLabel={d.nome}>
                    <Text style={[st.chipTxt, sel && st.chipTxtSel]}>{d.curto}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </>
        )}

        {form.freq === 'intervalo' && (
          <>
            <Text style={st.label}>De quantos em quantos dias</Text>
            <TextInput style={st.input} value={form.intervaloDias} keyboardType="number-pad" maxLength={3}
              onChangeText={v => set('intervaloDias', v.replace(/\D/g, ''))} placeholder="15" placeholderTextColor={colors.tl} />
            <Text style={st.dica}>A contagem começa na data de início.</Text>
          </>
        )}

        {form.freq === 'mensal' && (
          <>
            <Text style={st.label}>Dia do mês</Text>
            <SeletorOpcoes opcoes={DIAS_MES} valor={Number(form.diaMes)} onChange={v => set('diaMes', v)} titulo="Dia do mês" />
            <Text style={st.dica}>Até o dia 28, para valer em todos os meses.</Text>
          </>
        )}

        <Text style={st.label}>Horário (Brasília)</Text>
        <TextInput style={st.input} value={form.hora} keyboardType="number-pad" maxLength={5}
          onChangeText={v => set('hora', mascaraHora(v))} placeholder="09:00" placeholderTextColor={colors.tl} />

        <View style={st.duas}>
          <View style={{ flex: 1 }}>
            <Text style={st.label}>Começa em</Text>
            <TextInput style={st.input} value={form.dataInicio} keyboardType="number-pad" maxLength={10}
              onChangeText={v => set('dataInicio', mascaraDataBR(v))} placeholder="dd/mm/aaaa" placeholderTextColor={colors.tl} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.label}>Termina em (opcional)</Text>
            <TextInput style={st.input} value={form.dataFim} keyboardType="number-pad" maxLength={10}
              onChangeText={v => set('dataFim', mascaraDataBR(v))} placeholder="dd/mm/aaaa" placeholderTextColor={colors.tl} />
          </View>
        </View>

        <View style={st.linhaAtivo}>
          <View style={{ flex: 1 }}>
            <Text style={st.rotuloAtivo}>Programação ativa</Text>
            <Text style={st.dica}>Desligada, fica salva sem enviar.</Text>
          </View>
          <Switch value={form.ativo} onValueChange={v => set('ativo', v)} trackColor={{ true: colors.lav4 }} />
        </View>

        <BotaoAdmin title={salvando ? 'Salvando...' : editId ? 'Salvar alterações' : 'Programar envio'}
          onPress={salvar} icone="calendar-outline" carregando={salvando} style={{ marginTop: spacing.lg }} />
        {!!editId && <BotaoAdmin title="Cancelar edição" variant="secondary" onPress={cancelar} style={{ marginTop: 10 }} />}
      </Recolhivel>

      <Text style={st.secao}>Programadas{lista.length ? ` · ${ativas} ativa${ativas === 1 ? '' : 's'}` : ''}</Text>
      {lista.length === 0 && <Text style={st.vazio}>Nenhum envio recorrente programado ainda.</Text>}
      {lista.length > 0 && (
        <View style={st.lista}>
          {lista.map((item, i) => {
            const prox = item.proximoEnvio?.toMillis?.();
            const pausada = item.ativo === false;
            const situacao = pausada
              ? (item.encerradoEm ? 'Encerrada (passou da data de término)' : 'Pausada')
              : prox ? `Próximo envio: ${formatarEnvio(prox)}` : 'Sem próximo envio';
            const ult = item.ultimoEnvio?.toMillis?.();
            return (
              <View key={item.id} style={[st.item, i > 0 && st.itemDiv, pausada && { opacity: 0.7 }]}>
                <View style={{ flexDirection: 'row', gap: 12 }}>
                  <View style={st.icone}>
                    <Ionicons name="repeat-outline" size={19} color={acento('lilas').tinta} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={st.texto}>{item.texto}</Text>
                    <Text style={st.freq}>{descreverRecorrencia(normalizarRecorrencia(item.recorrencia || {}))}</Text>
                    <Text style={[st.situacao, pausada && { color: colors.texto2 }]}>{situacao}</Text>
                    <Text style={st.meta}>
                      {[
                        tipos.find(t => t.id === item.tipo)?.label,
                        alvos.find(a => a.id === (item.alvo || 'todos'))?.label,
                        item.screen ? `Abre: ${DESTINOS.find(d => d.id === item.screen)?.label || item.screen}` : null,
                        ult ? `Último envio: ${formatarEnvio(ult)}` : null,
                      ].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                </View>
                <AcoesItem
                  onEditar={() => editar(item)}
                  onApagar={() => apagar(item)}
                  extra={(
                    <TouchableOpacity style={st.pausar} onPress={() => alternarAtivo(item)} accessibilityRole="button">
                      <Ionicons name={pausada ? 'play-outline' : 'pause-outline'} size={16} color={colors.texto2} />
                      <Text style={st.pausarTxt}>{pausada ? 'Retomar' : 'Pausar'}</Text>
                    </TouchableOpacity>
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

const st = criarEstilos(() => ({
  label: est.rotulo(),
  input: est.campo(),
  dica: est.dica(),
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: est.chip(),
  chipSel: est.chipSel(),
  chipTxt: est.chipTxt(),
  chipTxtSel: est.chipTxtSel(),
  duas: { flexDirection: 'row', gap: 12 },
  linhaAtivo: { flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.bordaSuave },
  rotuloAtivo: { fontFamily: fonts.bodyBold, fontSize: 15, color: colors.td },
  secao: { ...est.secao(), marginBottom: 10 },
  vazio: { ...est.legenda(), marginBottom: spacing.md },
  lista: { ...est.vidro(26), paddingVertical: 2 },
  item: { paddingVertical: 14, paddingHorizontal: 16 },
  itemDiv: est.divisoria(),
  icone: { ...est.pilula(40), backgroundColor: acento('lilas').fundo },
  texto: { fontFamily: fonts.body, fontSize: 15, color: colors.td, lineHeight: 22 },
  freq: { fontFamily: fonts.bodySemi, fontSize: 13.5, color: colors.lilasTexto, marginTop: 4 },
  situacao: { fontFamily: fonts.bodyBold, fontSize: 13.5, color: acento('salvia').texto, marginTop: 2 },
  meta: { ...est.legenda(), marginTop: 2 },
  pausar: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 12 },
  pausarTxt: { fontFamily: fonts.bodySemi, fontSize: 14, color: colors.texto2 },
}), { escalar: false });
