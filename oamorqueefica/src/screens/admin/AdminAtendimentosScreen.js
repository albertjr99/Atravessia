import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TextInput, ScrollView, Alert, Switch, TouchableOpacity, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { collection, doc, onSnapshot, query, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { db } from '../../services/firebase';
import { useAuth } from '../../hooks/AuthContext';
import { colors, fonts, spacing, criarEstilos } from '../../theme';
import { est, BotaoAdmin, acento } from './adminEstilo';
import AdminLayout from './AdminLayout';
import Recolhivel from '../../components/Recolhivel';
import SeletorOpcoes from '../../components/SeletorOpcoes';
import {
  chamar, ms, dataHora, reais, separar, salaAberta, linkConvite, textoWhatsApp,
  compartilharLink, abrirWhatsApp, dataDoFormulario, formularioDaData, LIBERA_PROF_MIN,
  MAX_GRUPO, modalidadesDe, idModalidade, descricaoAtendimento, ehPago, textoCobranca,
  STATUS_PAGAMENTO, statusPagamento, resumoRecebido,
} from '../../utils/atendimentos';

// Atendimentos online (psicologia) — mesma área do painel web (Atendimentos.jsx).
// Agenda, convite por pessoa (compartilhar/WhatsApp), entrar na sala como
// anfitriã e anotações privadas (atendimentosPrivado: só a profissional lê).
const confirmar = (titulo, msg, onOk) => {
  if (Platform.OS === 'web') { if (window.confirm(`${titulo}\n\n${msg}`)) onOk(); return; }
  Alert.alert(titulo, msg, [{ text: 'Voltar', style: 'cancel' }, { text: 'Confirmar', style: 'destructive', onPress: onOk }]);
};
const avisar = (msg) => (Platform.OS === 'web' ? window.alert(msg) : Alert.alert('Atendimentos', msg));
// "150", "150,50", "1.250,00" ou "150.50" → número em reais.
const valorEmReais = (v) => {
  const t = String(v ?? '').trim().replace(/[^\d.,]/g, '');
  if (!t) return null;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};
const COBRANCAS = [{ id: 'gratuito', label: 'Gratuito', icone: 'gift-outline' }, { id: 'pago', label: 'Pago', icone: 'card-outline' }];

function Selo({ texto, cor = 'lilas' }) {
  const c = acento(cor);
  return <Text style={[s.selo, { backgroundColor: c.fundo, color: c.texto }]}>{texto}</Text>;
}

// Modalidade + cobrança (formulário de criar e de editar).
function CamposModalidadeCobranca({ modalidades, modalidade, setModalidade, cobranca, setCobranca, valor, setValor }) {
  return (
    <View>
      <Text style={s.label}>Modalidade</Text>
      <SeletorOpcoes titulo="Modalidade" opcoes={modalidades.map(m => ({ id: m.id, label: m.nome }))} valor={modalidade} onChange={setModalidade} />
      <Text style={s.label}>Cobrança</Text>
      <SeletorOpcoes titulo="Cobrança" opcoes={COBRANCAS} valor={cobranca} onChange={setCobranca} />
      {cobranca === 'pago' ? (
        <>
          <Campo rotulo="Valor por pessoa (R$)" value={valor} onChangeText={setValor} keyboardType="decimal-pad" placeholder="Ex.: 150" />
          <Text style={s.dica}>Cada pessoa paga pelo próprio link (pagamento seguro pela Stripe) e só entra na sala depois de pagar. Você pode marcar “pago por fora” ou “isento” no cartão.</Text>
        </>
      ) : <Text style={s.dica}>Sem cobrança: quem aceitar o convite entra direto na sala no horário.</Text>}
    </View>
  );
}

export default function AdminAtendimentosScreen({ navigation }) {
  const { firebaseUser } = useAuth();
  const uid = firebaseUser?.uid;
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

  const { proximos, passados } = useMemo(() => separar(lista || [], agora), [lista, agora]);

  return (
    <AdminLayout navigation={navigation} currentScreen="AdminAtendimentos">
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={s.scroll}>
        <Text style={s.sobre}>Pessoas</Text>
        <Text style={s.pageTitle}>Atendimentos</Text>
        <Text style={s.pageSub}>
          Atendimento online (terapia, constelação familiar e outras modalidades), individual ou em grupo de até 12 pessoas, gratuito ou pago. Crie a sessão, envie o link pessoal de cada pessoa e entre na sala como anfitriã.
        </Text>

        {status && (
          <View style={[est.aviso(status.modoTeste ? 'dourado' : 'salvia'), { marginTop: spacing.md }]}>
            <Ionicons name={status.modoTeste ? 'flask-outline' : 'shield-checkmark-outline'} size={18} color={colors.td} />
            <Text style={est.avisoTxt(status.modoTeste ? 'dourado' : 'salvia')}>
              {status.modoTeste
                ? 'Modo de teste (Jitsi público): salas com nome aleatório, sem token por pessoa. Use só para experimentar; para atender de verdade, configure a chave do Daily.'
                : 'Daily conectado: salas privadas com expiração, token por pessoa, sala de espera e sem gravação.'}
            </Text>
          </View>
        )}

        <View style={{ height: spacing.md }} />
        <Recolhivel titulo="Novo atendimento" subtitulo={`Terapia ou constelação · individual ou em grupo (até ${MAX_GRUPO} pessoas) · gratuito ou pago`} icone="add-circle-outline">
          <FormNovo modalidades={modalidadesDe(config)} />
        </Recolhivel>

        <Text style={s.secao}>Próximos</Text>
        {lista === null ? <Text style={s.dica}>Carregando…</Text>
          : proximos.length === 0 ? <Text style={s.dica}>Nenhum atendimento agendado.</Text>
            : proximos.map(a => <Cartao key={a.id} a={a} priv={privados[a.id]} agora={agora} navigation={navigation} modalidades={modalidadesDe(config)} />)}

        {passados.length > 0 && (
          <Recolhivel titulo={`Passados e cancelados (${passados.length})`} icone="time-outline" estilo={{ marginTop: spacing.md }}>
            {passados.map(a => <Cartao key={a.id} a={a} priv={privados[a.id]} agora={agora} navigation={navigation} modalidades={modalidadesDe(config)} passado />)}
          </Recolhivel>
        )}

        <Recolhivel titulo="Configurações" subtitulo="Serviço de vídeo, modalidades, benefício e CRP" icone="settings-outline" estilo={{ marginTop: spacing.md }}>
          {config && <Configuracoes inicial={config} status={status} onSalvo={carregarStatus} />}
        </Recolhivel>
      </ScrollView>
    </AdminLayout>
  );
}

function Campo({ rotulo, ...props }) {
  return (
    <View style={{ flex: 1, minWidth: 120 }}>
      {!!rotulo && <Text style={s.label}>{rotulo}</Text>}
      <TextInput style={s.input} placeholderTextColor={colors.tl} {...props} />
    </View>
  );
}

function FormNovo({ modalidades }) {
  const vazio = { nome: '', email: '' };
  const [tipo, setTipo] = useState('individual');
  const [modalidade, setModalidade] = useState(modalidades[0]?.id);
  const [cobranca, setCobranca] = useState('gratuito');
  const [titulo, setTitulo] = useState('');
  const [data, setData] = useState('');
  const [hora, setHora] = useState('');
  const [duracao, setDuracao] = useState('50');
  const [valor, setValor] = useState('');
  const [pessoas, setPessoas] = useState([{ ...vazio }]);
  const [salvando, setSalvando] = useState(false);
  const [criados, setCriados] = useState(null);
  const setPessoa = (i, k, v) => setPessoas(p => p.map((x, j) => (j === i ? { ...x, [k]: v } : x)));

  const criar = async () => {
    const inicio = dataDoFormulario(data, hora);
    if (!inicio) { avisar('Preencha a data (DD/MM/AAAA) e o horário (HH:MM).'); return; }
    const lista = pessoas.filter(p => p.nome.trim());
    if (!lista.length) { avisar('Adicione o nome de pelo menos uma pessoa.'); return; }
    if (cobranca === 'pago' && !(valorEmReais(valor) >= 1)) { avisar('Informe o valor por pessoa (a partir de R$ 1,00) ou escolha “Gratuito”.'); return; }
    setSalvando(true);
    try {
      const r = await chamar('criarAtendimento', {
        tipo, modalidade, cobranca, titulo, inicio, duracaoMin: Number(duracao) || 50, participantes: lista,
        valor: cobranca === 'pago' ? valorEmReais(valor) : null,
      });
      setCriados(r.convites);
      setTitulo(''); setData(''); setHora(''); setValor(''); setCobranca('gratuito'); setPessoas([{ ...vazio }]);
    } catch (e) { avisar(e?.message || 'Não foi possível criar.'); }
    setSalvando(false);
  };

  return (
    <View>
      <View style={est.trilho()}>
        {[['individual', 'Individual'], ['grupo', 'Em grupo']].map(([id, nome]) => (
          <TouchableOpacity key={id} style={[est.aba(), tipo === id && est.abaSel()]}
            onPress={() => { setTipo(id); if (id === 'individual') setPessoas(p => [p[0] || { ...vazio }]); }}>
            <Text style={[est.abaTxt(), tipo === id && est.abaTxtSel()]}>{nome}</Text>
          </TouchableOpacity>
        ))}
      </View>
      <Text style={s.dica}>
        {tipo === 'grupo'
          ? `Em grupo: até ${MAX_GRUPO} pessoas, cada uma com o próprio link. Ninguém vê o e-mail das outras.`
          : `Uma pessoa. Para reunir até ${MAX_GRUPO} pessoas, escolha “Em grupo”.`}
      </Text>
      <CamposModalidadeCobranca modalidades={modalidades} modalidade={modalidade} setModalidade={setModalidade}
        cobranca={cobranca} setCobranca={setCobranca} valor={valor} setValor={setValor} />
      <Campo rotulo="Título (aparece para a pessoa)" value={titulo} onChangeText={setTitulo} placeholder="Ex.: Sessão de acompanhamento" maxLength={120} />
      <Text style={s.dica}>Evite colocar o nome da pessoa no título.</Text>
      <View style={s.par}>
        <Campo rotulo="Data" value={data} onChangeText={setData} placeholder="DD/MM/AAAA" keyboardType="numbers-and-punctuation" />
        <Campo rotulo="Horário" value={hora} onChangeText={setHora} placeholder="HH:MM" keyboardType="numbers-and-punctuation" />
      </View>
      <Campo rotulo="Duração (min)" value={duracao} onChangeText={setDuracao} keyboardType="number-pad" />
      <Text style={s.label}>{tipo === 'grupo' ? `Participantes (${pessoas.length} de até ${MAX_GRUPO})` : 'Pessoa atendida'}</Text>
      {pessoas.map((p, i) => (
        <View key={i} style={s.pessoaForm}>
          <TextInput style={s.input} value={p.nome} onChangeText={t => setPessoa(i, 'nome', t)} placeholder="Nome" placeholderTextColor={colors.tl} />
          <TextInput style={[s.input, { marginTop: 6 }]} value={p.email} onChangeText={t => setPessoa(i, 'email', t)} placeholder="E-mail (opcional)"
            placeholderTextColor={colors.tl} autoCapitalize="none" keyboardType="email-address" />
          {pessoas.length > 1 && (
            <TouchableOpacity onPress={() => setPessoas(ps => ps.filter((_, j) => j !== i))} style={s.linkAcao}>
              <Ionicons name="trash-outline" size={15} color={colors.roseTexto} /><Text style={[s.linkTxt, { color: colors.roseTexto }]}>Remover</Text>
            </TouchableOpacity>
          )}
        </View>
      ))}
      {tipo === 'grupo' && pessoas.length < MAX_GRUPO && (
        <TouchableOpacity onPress={() => setPessoas(ps => [...ps, { ...vazio }])} style={s.linkAcao}>
          <Ionicons name="add" size={16} color={colors.lilasTexto} /><Text style={s.linkTxt}>Adicionar pessoa</Text>
        </TouchableOpacity>
      )}
      <BotaoAdmin title={salvando ? 'Criando…' : 'Criar atendimento'} onPress={criar} disabled={salvando} style={{ marginTop: spacing.md }} />
      {criados && (
        <View style={[est.tenue(), { padding: 12, marginTop: spacing.md }]}>
          <Text style={s.cardTitulo}>Links de convite</Text>
          {criados.map(c => (
            <View key={c.participanteId} style={{ marginTop: 8 }}>
              <Text style={s.corpo}>{c.nome}</Text>
              <Text style={s.dica} selectable>{c.link}</Text>
              <TouchableOpacity onPress={() => compartilharLink(c.link)} style={s.linkAcao}>
                <Ionicons name="share-outline" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>Compartilhar link</Text>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function Cartao({ a, priv, agora, navigation, passado, modalidades }) {
  const [ocupado, setOcupado] = useState(false);
  const pessoas = (priv?.participantes || []).filter(p => p.status !== 'removido');
  const recebido = resumoRecebido(priv);
  const pago = ehPago(a);
  const aberta = salaAberta(a, agora, true);
  const ativo = !passado && a.status === 'agendado';

  const acao = async (nome, dados, ok) => {
    setOcupado(true);
    try { const r = await chamar(nome, dados); if (ok) avisar(ok); return r; } catch (e) { avisar(e?.message || 'Não foi possível concluir.'); return null; } finally { setOcupado(false); }
  };

  return (
    <View style={s.card}>
      <Text style={s.quando}>{dataHora(ms(a.inicio))} · {a.duracaoMin} min</Text>
      <Text style={s.cardTitulo}>{a.titulo}</Text>
      <View style={s.selos}>
        <Selo texto={descricaoAtendimento(a)} />
        {a.tipo === 'grupo' && <Selo texto={`${pessoas.length} de até ${MAX_GRUPO}`} cor="nevoa" />}
        {!!textoCobranca(a) && <Selo texto={textoCobranca(a)} cor={pago ? 'dourado' : 'salvia'} />}
        {!a.cobranca && a.valorCentavos != null && <Selo texto={`${reais(a.valorCentavos)} · ${a.pago ? 'pago' : 'a receber'}`} cor="dourado" />}
        {a.status === 'cancelado' && <Selo texto="Cancelado" cor="rosa" />}
        {a.status === 'concluido' && <Selo texto="Concluído" cor="salvia" />}
        {a.provedor !== 'daily' && <Selo texto="Teste (Jitsi)" cor="neutro" />}
      </View>
      {(pago || recebido.totalCentavos > 0) && (
        <Text style={[s.dica, { marginTop: 6 }]}>
          Recebido: <Text style={s.forte}>{reais(recebido.totalCentavos)}</Text> · {recebido.pagos} de {recebido.pessoas} pagaram
          {recebido.isentos ? ` · ${recebido.isentos} isenta(s)` : ''}
        </Text>
      )}

      {ativo && (
        <BotaoAdmin title={aberta ? 'Entrar na sala' : `Sala abre ${LIBERA_PROF_MIN} min antes`} icone="videocam" disabled={!aberta}
          onPress={() => navigation.navigate('SalaAtendimento', { atendimentoId: a.id })} style={{ marginTop: 12 }} />
      )}

      {pessoas.map(p => {
        const link = p.convite ? linkConvite(p.convite) : '';
        return (
          <View key={p.id} style={s.pessoa}>
            <Text style={s.corpo}>{p.nome} <Text style={s.dica}>· {p.status === 'aceito' ? 'aceitou' : 'convite enviado'}</Text></Text>
            {!!p.email && <Text style={s.dica}>{p.email}</Text>}
            <Pagamento a={a} p={p} acao={acao} ocupado={ocupado} />
            {ativo && !!link && (
              <View style={s.acoes}>
                <TouchableOpacity style={s.linkAcao} onPress={() => compartilharLink(link)}>
                  <Ionicons name="share-outline" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>Link</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.linkAcao} onPress={() => abrirWhatsApp(textoWhatsApp(p, a, link))}>
                  <Ionicons name="logo-whatsapp" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>WhatsApp</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.linkAcao} disabled={ocupado}
                  onPress={() => confirmar('Novo link', `O link anterior de ${p.nome} deixa de funcionar.`, async () => {
                    const r = await acao('gerarConviteAtendimento', { id: a.id, participanteId: p.id });
                    if (r?.link) compartilharLink(r.link);
                  })}>
                  <Ionicons name="refresh" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>Novo link</Text>
                </TouchableOpacity>
                <TouchableOpacity style={s.linkAcao} disabled={ocupado}
                  onPress={() => confirmar('Remover pessoa', `Remover ${p.nome} deste atendimento?`, () => acao('atualizarAtendimento', { id: a.id, remover: [p.id] }, 'Pessoa removida.'))}>
                  <Ionicons name="trash-outline" size={15} color={colors.roseTexto} /><Text style={[s.linkTxt, { color: colors.roseTexto }]}>Remover</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        );
      })}

      {ativo && (a.tipo === 'grupo' || pessoas.length === 0) && pessoas.length < (a.tipo === 'grupo' ? MAX_GRUPO : 1) && (
        <Recolhivel titulo="Adicionar pessoa" subtitulo={a.tipo === 'grupo' ? `${pessoas.length} de até ${MAX_GRUPO}` : undefined} estilo={s.sub}>
          <AdicionarPessoa id={a.id} acao={acao} />
        </Recolhivel>
      )}
      {ativo && <Recolhivel titulo="Editar horário, modalidade e cobrança" estilo={s.sub}><Editar a={a} acao={acao} modalidades={modalidades} /></Recolhivel>}
      <Recolhivel titulo="Anotações privadas" subtitulo="Só você vê · sigilo profissional" icone="lock-closed-outline" estilo={s.sub}>
        <Anotacoes id={a.id} priv={priv} />
      </Recolhivel>

      {ativo && (
        <View style={s.acoes}>
          {agora > ms(a.inicio) && (
            <TouchableOpacity style={s.linkAcao} disabled={ocupado}
              onPress={() => confirmar('Concluir', 'Marcar este atendimento como concluído?', () => acao('atualizarAtendimento', { id: a.id, status: 'concluido' }))}>
              <Ionicons name="checkmark-done" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>Concluir</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={s.linkAcao} disabled={ocupado}
            onPress={() => confirmar('Cancelar atendimento', 'Quem já aceitou recebe um aviso e os links deixam de abrir a sala.', () => acao('atualizarAtendimento', { id: a.id, status: 'cancelado' }, 'Atendimento cancelado.'))}>
            <Ionicons name="close-circle-outline" size={15} color={colors.roseTexto} /><Text style={[s.linkTxt, { color: colors.roseTexto }]}>Cancelar atendimento</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

// Situação de pagamento de uma pessoa e as marcações manuais da profissional.
// Pagamento feito pela Stripe não é desfeito aqui (reembolso: painel da Stripe).
function Pagamento({ a, p, acao, ocupado }) {
  const st = statusPagamento(a, p);
  if (st === 'gratuito' && !p.pagamento) return null;
  const info = STATUS_PAGAMENTO[st];
  const manual = p.pagamento?.origem === 'manual';
  const marcar = (status, pergunta, ok) => confirmar('Pagamento', pergunta, () => acao('marcarPagamentoAtendimento', { id: a.id, participanteId: p.id, status }, ok));
  return (
    <View style={{ marginTop: 6 }}>
      <View style={s.selos}>
        <Selo texto={info.rotulo + (st === 'pago' || st === 'pago_fora' ? ` · ${reais(p.pagamento?.valorCentavos || 0)}` : '')} cor={info.cor} />
        {!!p.pagamentosDuplicados?.length && <Selo texto="Pagou em duplicidade: devolva pela Stripe" cor="rosa" />}
      </View>
      {a.cobranca === 'pago' && st !== 'pago' && (
        <View style={s.acoes}>
          {st === 'pendente' && (
            <>
              <TouchableOpacity style={s.linkAcao} disabled={ocupado}
                onPress={() => marcar('pago_fora', `Marcar ${p.nome} como pago por fora (${reais(a.valorCentavos || 0)})? A sala fica liberada para esta pessoa.`, 'Marcado como pago por fora.')}>
                <Ionicons name="cash-outline" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>Pago por fora</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.linkAcao} disabled={ocupado}
                onPress={() => marcar('isento', `Isentar ${p.nome} do pagamento? A sala fica liberada para esta pessoa.`, 'Pessoa isenta.')}>
                <Ionicons name="heart-outline" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>Isentar</Text>
              </TouchableOpacity>
            </>
          )}
          {manual && (
            <TouchableOpacity style={s.linkAcao} disabled={ocupado}
              onPress={() => marcar('pendente', `Voltar ${p.nome} para “aguardando pagamento”?`, 'Marcação desfeita.')}>
              <Ionicons name="arrow-undo-outline" size={15} color={colors.lilasTexto} /><Text style={s.linkTxt}>Desfazer</Text>
            </TouchableOpacity>
          )}
        </View>
      )}
    </View>
  );
}

function AdicionarPessoa({ id, acao }) {
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  return (
    <View>
      <Campo rotulo="Nome" value={nome} onChangeText={setNome} />
      <Campo rotulo="E-mail (opcional)" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
      <BotaoAdmin title="Adicionar" disabled={!nome.trim()} style={{ marginTop: 12 }}
        onPress={async () => { const r = await acao('atualizarAtendimento', { id, adicionar: [{ nome, email }] }, 'Pessoa adicionada. Compartilhe o link dela no cartão.'); if (r) { setNome(''); setEmail(''); } }} />
    </View>
  );
}

function Editar({ a, acao, modalidades }) {
  const f = formularioDaData(ms(a.inicio));
  // A modalidade atual continua na lista mesmo se saiu das Configurações.
  const opcoesModalidade = a.modalidade && !modalidades.some(m => m.id === a.modalidade)
    ? [...modalidades, { id: a.modalidade, nome: a.modalidadeNome || a.modalidade }] : modalidades;
  const [titulo, setTitulo] = useState(a.titulo || '');
  const [data, setData] = useState(f.data);
  const [hora, setHora] = useState(f.hora);
  const [duracao, setDuracao] = useState(String(a.duracaoMin || 50));
  const [modalidade, setModalidade] = useState(a.modalidade || opcoesModalidade[0]?.id);
  const [cobranca, setCobranca] = useState(a.cobranca === 'pago' ? 'pago' : 'gratuito');
  const [valor, setValor] = useState(a.valorCentavos != null ? String(a.valorCentavos / 100).replace('.', ',') : '');
  const salvar = () => {
    const inicio = dataDoFormulario(data, hora);
    if (!inicio) { avisar('Preencha a data (DD/MM/AAAA) e o horário (HH:MM).'); return; }
    if (cobranca === 'pago' && !(valorEmReais(valor) >= 1)) { avisar('Informe o valor por pessoa (a partir de R$ 1,00) ou escolha “Gratuito”.'); return; }
    const mudou = inicio !== ms(a.inicio) || Number(duracao) !== a.duracaoMin;
    acao('atualizarAtendimento', {
      id: a.id, titulo, cobranca, valor: cobranca === 'pago' ? valorEmReais(valor) : null,
      ...(modalidade && modalidade !== a.modalidade ? { modalidade } : {}),
      ...(mudou ? { inicio, duracaoMin: Number(duracao) } : {}),
    }, 'Atendimento atualizado.');
  };
  return (
    <View>
      <Campo rotulo="Título" value={titulo} onChangeText={setTitulo} />
      <View style={s.par}>
        <Campo rotulo="Data" value={data} onChangeText={setData} keyboardType="numbers-and-punctuation" />
        <Campo rotulo="Horário" value={hora} onChangeText={setHora} keyboardType="numbers-and-punctuation" />
      </View>
      <Campo rotulo="Duração (min)" value={duracao} onChangeText={setDuracao} keyboardType="number-pad" />
      <CamposModalidadeCobranca modalidades={opcoesModalidade} modalidade={modalidade} setModalidade={setModalidade}
        cobranca={cobranca} setCobranca={setCobranca} valor={valor} setValor={setValor} />
      <BotaoAdmin title="Salvar" onPress={salvar} style={{ marginTop: 12 }} />
    </View>
  );
}

function Anotacoes({ id, priv }) {
  const [texto, setTexto] = useState(priv?.anotacoes || '');
  const [salvando, setSalvando] = useState(false);
  useEffect(() => { setTexto(priv?.anotacoes || ''); }, [priv?.anotacoes]);
  const salvar = async () => {
    setSalvando(true);
    try {
      await updateDoc(doc(db, 'atendimentosPrivado', id), { anotacoes: texto, anotacoesAtualizadasEm: serverTimestamp() });
      avisar('Anotações salvas.');
    } catch (e) { avisar('Não foi possível salvar: ' + (e?.message || '')); }
    setSalvando(false);
  };
  return (
    <View>
      <View style={est.aviso('lilas')}>
        <Ionicons name="lock-closed-outline" size={16} color={colors.lilasTexto} />
        <Text style={est.avisoTxt('lilas')}>Sigilo profissional: só você, a psicóloga deste atendimento, lê estas anotações. Nem outras administradoras nem as pessoas atendidas têm acesso.</Text>
      </View>
      <TextInput style={[s.input, { minHeight: 140, textAlignVertical: 'top', marginTop: 10 }]} multiline value={texto} onChangeText={setTexto}
        maxLength={50000} placeholder="Evolução, combinados, temas para a próxima sessão…" placeholderTextColor={colors.tl} />
      <BotaoAdmin title={salvando ? 'Salvando…' : 'Salvar anotações'} onPress={salvar} disabled={salvando} style={{ marginTop: 10 }} />
    </View>
  );
}

function Configuracoes({ inicial, status, onSalvo }) {
  const [provedor, setProvedor] = useState(inicial.provedor === 'jitsi' ? 'jitsi' : 'daily');
  const [ativo, setAtivo] = useState(inicial.ativo !== false);
  const [salaDeEspera, setSalaDeEspera] = useState(inicial.salaDeEspera !== false);
  const [permitirChat, setPermitirChat] = useState(inicial.permitirChat !== false);
  const [telaPacientes, setTelaPacientes] = useState(inicial.telaPacientes === true);
  const [dias, setDias] = useState(String(inicial.beneficioDias ?? 60));
  const [crp, setCrp] = useState(inicial.crp || '');
  const [nomeProfissional, setNomeProfissional] = useState(inicial.nomeProfissional || '');
  const [modalidades, setModalidades] = useState(modalidadesDe(inicial));
  const [novaModalidade, setNovaModalidade] = useState('');
  const addModalidade = () => {
    const nome = novaModalidade.trim().slice(0, 60);
    const id = idModalidade(nome);
    if (!id) return;
    if (modalidades.some(m => m.id === id)) { avisar('Esta modalidade já está na lista.'); return; }
    setModalidades(l => [...l, { id, nome }]);
    setNovaModalidade('');
  };
  const salvar = async () => {
    const n = Number(dias);
    if (!Number.isFinite(n) || n < 0 || n > 365) { avisar('O benefício vai de 0 a 365 dias.'); return; }
    if (!modalidades.length) { avisar('Mantenha pelo menos uma modalidade.'); return; }
    try {
      await setDoc(doc(db, 'configuracoes', 'atendimentos'), {
        provedor, ativo, salaDeEspera, permitirChat, telaPacientes, beneficioDias: Math.round(n), crp: crp.trim(), nomeProfissional: nomeProfissional.trim(),
        modalidades: modalidades.map(m => ({ id: m.id, nome: m.nome.trim() || m.id })), atualizadoEm: serverTimestamp(),
      }, { merge: true });
      avisar('Configurações salvas.');
      onSalvo?.();
    } catch (e) { avisar('Não foi possível salvar: ' + (e?.message || '')); }
  };
  return (
    <View>
      <Text style={s.label}>Serviço de vídeo</Text>
      <View style={est.trilho()}>
        {[['daily', 'Daily (produção)'], ['jitsi', 'Jitsi (teste)']].map(([id, nome]) => (
          <TouchableOpacity key={id} style={[est.aba(), provedor === id && est.abaSel()]} onPress={() => setProvedor(id)}>
            <Text style={[est.abaTxt(), provedor === id && est.abaTxtSel()]}>{nome}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {status && provedor === 'daily' && !status.temChaveDaily && (
        <Text style={s.dica}>A chave do Daily ainda não está no servidor: as salas seguem no Jitsi (modo de teste).</Text>
      )}
      <View style={s.linhaSwitch}><Text style={[s.corpo, { flex: 1 }]}>Atendimentos ligados</Text><Switch value={ativo} onValueChange={setAtivo} /></View>
      <View style={s.linhaSwitch}><Text style={[s.corpo, { flex: 1 }]}>Sala de espera (você admite a entrada)</Text><Switch value={salaDeEspera} onValueChange={setSalaDeEspera} /></View>
      <View style={s.linhaSwitch}><Text style={[s.corpo, { flex: 1 }]}>Chat de texto dentro da sala</Text><Switch value={permitirChat} onValueChange={setPermitirChat} /></View>
      <View style={s.linhaSwitch}><Text style={[s.corpo, { flex: 1 }]}>Pacientes podem compartilhar a tela</Text><Switch value={telaPacientes} onValueChange={setTelaPacientes} /></View>
      <Campo rotulo="Cortesia no app (dias após cada sessão; 0 desliga)" value={dias} onChangeText={setDias} keyboardType="number-pad" />
      <Campo rotulo="CRP" value={crp} onChangeText={setCrp} placeholder="06/000000" />
      <Campo rotulo="Nome profissional (aparece no convite)" value={nomeProfissional} onChangeText={setNomeProfissional} />
      <Text style={s.label}>Modalidades (tipos de sessão)</Text>
      <Text style={s.dica}>Aparecem ao criar o atendimento, no convite, nos lembretes e no app da pessoa. Renomear ou remover não muda atendimentos já criados.</Text>
      {modalidades.map((m, i) => (
        <View key={m.id} style={[s.par, { alignItems: 'center', marginTop: 6 }]}>
          <TextInput style={[s.input, { flex: 1 }]} value={m.nome} maxLength={60}
            onChangeText={t => setModalidades(l => l.map((x, j) => (j === i ? { ...x, nome: t } : x)))} accessibilityLabel={`Nome da modalidade ${i + 1}`} />
          {modalidades.length > 1 && (
            <TouchableOpacity style={s.linkAcao} onPress={() => setModalidades(l => l.filter((_, j) => j !== i))} accessibilityLabel={`Remover ${m.nome}`}>
              <Ionicons name="trash-outline" size={15} color={colors.roseTexto} />
            </TouchableOpacity>
          )}
        </View>
      ))}
      <View style={[s.par, { alignItems: 'flex-end', marginTop: 6 }]}>
        <Campo value={novaModalidade} onChangeText={setNovaModalidade} placeholder="Nova modalidade (ex.: Orientação parental)" maxLength={60} />
        <TouchableOpacity style={s.linkAcao} onPress={addModalidade} disabled={!novaModalidade.trim()}>
          <Ionicons name="add" size={16} color={colors.lilasTexto} /><Text style={s.linkTxt}>Adicionar</Text>
        </TouchableOpacity>
      </View>
      <BotaoAdmin title="Salvar configurações" onPress={salvar} style={{ marginTop: spacing.md }} />
    </View>
  );
}

const s = criarEstilos(() => ({
  scroll: { padding: spacing.lg, paddingBottom: 48 },
  sobre: est.sobretitulo(),
  pageTitle: est.titulo(),
  pageSub: est.subtitulo(),
  secao: { ...est.secao(), marginTop: spacing.lg, marginBottom: 10 },
  label: est.rotulo(),
  input: est.campo(),
  dica: est.dica(),
  corpo: est.corpo(),
  cardTitulo: { ...est.cartaoTitulo(), marginTop: 2 },
  par: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  card: { ...est.vidro(22), padding: 16, marginBottom: 12 },
  quando: { fontFamily: fonts.bodyBold, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase', color: colors.lilasTexto },
  pessoa: { ...est.tenue(14), padding: 12, marginTop: 10 },
  pessoaForm: { ...est.tenue(14), padding: 10, marginBottom: 8 },
  acoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  linkAcao: { flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 40, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.lav1 },
  linkTxt: { fontFamily: fonts.bodyBold, fontSize: 13, color: colors.lilasTexto },
  sub: { marginTop: 10, marginBottom: 0, shadowOpacity: 0, elevation: 0 },
  selos: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  selo: { fontFamily: fonts.bodyBold, fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, overflow: 'hidden' },
  forte: { fontFamily: fonts.bodyBold, color: colors.titulo },
  linhaSwitch: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 12 },
}));
