import React, { useEffect, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StatusBar, Alert, Image, ActivityIndicator,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../../services/firebase';
import { colors, fonts, spacing, radius, criarEstilos } from '../../theme';
import { LavandaBg } from '../../components';
import { useApp } from '../../hooks/AppContext';
import { useAuth } from '../../hooks/AuthContext';
import { aquecerPagamento, abrirPagamento, mensagemErroPagamento } from '../../utils/pagamento';
import { vendasNoApp, AVISO_SEM_VENDA_IOS } from '../../utils/lojaApple';
import {
  TIPOS_MATERIAL_JORNADA, useMateriaisJornada, useAcessosMateriais, obterUrlMaterial,
  abrirPdfMaterial, precoMaterialTexto, mensagemErroMaterial,
} from '../../utils/materiaisJornada';
import { PLANO_LABEL, corPlano, planoNumero } from './JornadasScreen';

// Página de uma jornada criada pela admin: apresentação e a seção
// "Materiais" (PDFs e áudios, gratuitos ou pagos). Os pagos são comprados pelo
// Stripe (Android e web); no iPhone aparecem sem preço e sem compra (regra da
// App Store), e quem já comprou em outro lugar abre normalmente. O acesso
// chega sozinho (webhook): a tela escuta usuarios/{uid}/materiaisJornada.
export default function JornadaDetalheScreen({ route, navigation }) {
  const insets = useSafeAreaInsets();
  const jornadaId = route?.params?.jornadaId;
  const { jornadasAdmin, temAcesso, usuario } = useApp();
  const { firebaseUser } = useAuth();
  const jornada = jornadasAdmin.find(j => j.id === jornadaId);
  const materiais = useMateriaisJornada(jornadaId);
  const acessos = useAcessosMateriais(firebaseUser?.uid);
  const [abrindo, setAbrindo] = useState(null);
  const [comprando, setComprando] = useState(null);
  const [aguardando, setAguardando] = useState(null);

  const temPagos = (materiais || []).some(m => m.gratuito !== true);
  useEffect(() => { if (vendasNoApp && temPagos) aquecerPagamento('criarCheckoutMaterialJornada'); }, [temPagos]);
  // Pagamento confirmado: o aviso de "aguardando" some sozinho.
  useEffect(() => { if (aguardando && acessos.has(aguardando)) setAguardando(null); }, [acessos, aguardando]);

  const voltar = () => navigation.goBack();

  if (!jornada) {
    return (
      <SafeAreaView style={s.safe} edges={['left', 'right']}>
        <LavandaBg />
        <Topo insetTop={insets.top} onVoltar={voltar} />
        <View style={s.centro}>
          <Ionicons name="compass-outline" size={34} color={colors.lilasIcone} />
          <Text style={s.vazioTxt}>Esta jornada não está disponível no momento.</Text>
        </View>
      </SafeAreaView>
    );
  }

  const planoJornada = planoNumero(jornada.plano);
  const acessoPlano = temAcesso(planoJornada);
  const cor = corPlano(planoJornada);
  const meuPlano = PLANO_LABEL[usuario?.plano] || 'Perceber';

  const liberado = (m) => m.gratuito === true || acessos.has(m.id);

  async function abrir(m) {
    setAbrindo(m.id);
    try {
      const url = await obterUrlMaterial(jornadaId, m);
      if (m.tipo === 'audio') {
        navigation.navigate('AudioPlayer', {
          materialJornada: true,
          audio: {
            id: `materialJornada_${m.id}`, titulo: m.titulo, descricao: m.descricao,
            duracao: m.duracao, categoria: 'Material da jornada', tipo: 'audio', plano: 0, url,
          },
        });
      } else {
        await abrirPdfMaterial(url);
      }
    } catch (e) {
      Alert.alert('Não foi possível abrir', mensagemErroMaterial(e));
    } finally {
      setAbrindo(null);
    }
  }

  async function comprar(m) {
    setComprando(m.id);
    try {
      const { data } = await httpsCallable(functions, 'criarCheckoutMaterialJornada')({ jornadaId, materialId: m.id });
      if (!data?.url) throw new Error('Não recebemos o link de pagamento. Tente novamente em alguns instantes.');
      await abrirPagamento(data.url);
      setAguardando(m.id);
    } catch (e) {
      Alert.alert('Não foi possível abrir o pagamento', mensagemErroPagamento(e));
    } finally {
      setComprando(null);
    }
  }

  const tocar = (m) => {
    if (abrindo || comprando) return;
    if (liberado(m)) { abrir(m); return; }
    if (!vendasNoApp) {
      Alert.alert(m.titulo, `Este material ainda não está liberado na sua conta. ${AVISO_SEM_VENDA_IOS}`);
      return;
    }
    const tipo = m.tipo === 'audio' ? 'Este áudio' : 'Este PDF';
    Alert.alert(m.titulo, `${tipo} é adquirido à parte, por ${precoMaterialTexto(m.precoCentavos)}. Depois da compra, ele fica disponível para você sem prazo.`, [
      { text: 'Agora não', style: 'cancel' },
      { text: 'Adquirir', onPress: () => comprar(m) },
    ]);
  };

  return (
    <SafeAreaView style={s.safe} edges={['left', 'right']}>
      <StatusBar barStyle={colors.statusBar} translucent backgroundColor="transparent" />
      <LavandaBg />
      <Topo insetTop={insets.top} onVoltar={voltar} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + spacing.xxl }}>
        <View style={s.header}>
          <View style={[s.headerIcone, { backgroundColor: cor.fundo }]}>
            <Ionicons name={jornada.icone || 'compass-outline'} size={24} color={cor.tinta} />
          </View>
          <Text style={s.titulo}>{jornada.titulo}</Text>
          {!!jornada.descricao && <Text style={s.desc}>{jornada.descricao}</Text>}
          {!acessoPlano && (
            <TouchableOpacity style={[s.planoAviso, { backgroundColor: cor.fundo }]} activeOpacity={0.85}
              onPress={() => navigation.navigate('Planos')}
              accessibilityLabel={`Jornada do plano ${PLANO_LABEL[planoJornada]}. Ver planos`}>
              <Ionicons name="sparkles-outline" size={16} color={cor.tinta} />
              <Text style={[s.planoAvisoTxt, { color: cor.tinta }]}>
                Esta jornada faz parte do plano {PLANO_LABEL[planoJornada]}. Seu plano atual é o {meuPlano}.
              </Text>
              <Ionicons name="chevron-forward" size={16} color={cor.tinta} />
            </TouchableOpacity>
          )}
        </View>

        <View style={s.secaoTopo}>
          <Text style={s.secao}>Materiais</Text>
          {!!materiais?.length && (
            <Text style={s.legenda}>{materiais.length} {materiais.length === 1 ? 'material' : 'materiais'}</Text>
          )}
        </View>
        <Text style={s.secaoSub}>PDFs e áudios para acompanhar você nesta travessia, no seu ritmo.</Text>

        {!!aguardando && (
          <View style={s.aguardando}>
            <ActivityIndicator size="small" color={colors.lilasTexto} />
            <Text style={s.aguardandoTxt}>Assim que o pagamento for confirmado, o material é liberado aqui automaticamente.</Text>
          </View>
        )}

        {materiais === undefined ? (
          <ActivityIndicator color={colors.lav4} style={{ marginTop: spacing.lg }} />
        ) : materiais.length === 0 ? (
          <View style={s.vazio}>
            <Ionicons name="leaf-outline" size={26} color={colors.lilasIcone} />
            <Text style={s.vazioTxt}>Em breve, materiais em PDF e áudio para acompanhar esta jornada.</Text>
          </View>
        ) : (
          <View style={s.lista}>
            {materiais.map(m => {
              const tipo = TIPOS_MATERIAL_JORNADA[m.tipo] || TIPOS_MATERIAL_JORNADA.pdf;
              const aberto = liberado(m);
              const comprado = m.gratuito !== true && acessos.has(m.id);
              const ocupado = abrindo === m.id || comprando === m.id;
              const meta = [tipo.rotulo, m.tipo === 'audio' ? m.duracao : ''].filter(Boolean).join(' · ');
              const situacao = m.gratuito === true ? 'Gratuito' : comprado ? 'Liberado' : vendasNoApp ? precoMaterialTexto(m.precoCentavos) : 'Bloqueado';
              return (
                <TouchableOpacity key={m.id} style={[s.item, !aberto && s.itemBloqueado]} onPress={() => tocar(m)} activeOpacity={0.85}
                  disabled={ocupado}
                  accessibilityRole="button"
                  accessibilityLabel={`${tipo.rotulo}: ${m.titulo}. ${situacao}`}>
                  <View style={s.itemCapaWrap}>
                    {m.capaUrl ? <Image source={{ uri: m.capaUrl }} style={s.itemCapa} /> : (
                      <View style={[s.itemCapa, s.itemCapaIcone]}>
                        <Ionicons name={tipo.icone} size={22} color={colors.lilasIcone} />
                      </View>
                    )}
                    {!aberto && (
                      <View style={s.cadeado}><Ionicons name="lock-closed" size={11} color="white" /></View>
                    )}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.itemTitulo} numberOfLines={2}>{m.titulo}</Text>
                    {!!m.descricao && <Text style={s.itemDesc} numberOfLines={2}>{m.descricao}</Text>}
                    <View style={s.metaLinha}>
                      <Ionicons name={tipo.icone} size={13} color={colors.texto2} />
                      <Text style={s.metaTxt}>{meta}</Text>
                      {m.gratuito === true && <Text style={[s.selo, s.seloGratis]}>Gratuito</Text>}
                      {comprado && <Text style={[s.selo, s.seloGratis]}>Seu</Text>}
                      {!aberto && vendasNoApp && <Text style={[s.selo, s.seloPreco]}>{precoMaterialTexto(m.precoCentavos)}</Text>}
                    </View>
                  </View>
                  {ocupado
                    ? <ActivityIndicator size="small" color={colors.lilasTexto} />
                    : <Ionicons name={aberto ? (m.tipo === 'audio' ? 'play-circle-outline' : 'open-outline') : 'lock-closed-outline'} size={aberto ? 22 : 18} color={aberto ? colors.lilasTexto : colors.texto2} />}
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Topo({ insetTop, onVoltar }) {
  return (
    <View style={[s.topBar, { paddingTop: insetTop + 8 }]}>
      <TouchableOpacity onPress={onVoltar} style={s.backBtn} accessibilityLabel="Voltar">
        <Ionicons name="chevron-back" size={22} color={colors.titulo} />
      </TouchableOpacity>
      <Text style={s.topTitle}>Jornada</Text>
      <View style={{ width: 44 }} />
    </View>
  );
}

// Cartão de vidro: véu translúcido, borda de luz e sombra ameixa suave.
const vidro = (raio = 24) => ({
  backgroundColor: colors.card, borderRadius: raio, borderWidth: 1, borderColor: colors.bordaLuz,
  shadowColor: colors.sombra, shadowOffset: { width: 0, height: 10 },
  shadowOpacity: colors.escuro ? 0.28 : 0.11, shadowRadius: 20, elevation: 2,
});

const s = criarEstilos(() => ({
  safe: { flex: 1, backgroundColor: colors.bg },
  centro: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: spacing.lg },
  topBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10,
    paddingHorizontal: spacing.lg, paddingBottom: 8,
  },
  backBtn: {
    width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.vidro, borderWidth: 1, borderColor: colors.bordaLuz,
    shadowColor: colors.sombra, shadowOffset: { width: 0, height: 4 }, shadowOpacity: colors.escuro ? 0.25 : 0.08, shadowRadius: 10, elevation: 2,
  },
  topTitle: { flex: 1, textAlign: 'center', fontFamily: fonts.serif, fontSize: 28, lineHeight: 34, color: colors.titulo },
  header: { ...vidro(), marginHorizontal: spacing.lg, marginTop: spacing.sm, marginBottom: spacing.lg, padding: 18 },
  headerIcone: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  titulo: { fontFamily: fonts.serif, fontSize: 30, lineHeight: 36, color: colors.titulo },
  desc: { fontFamily: fonts.body, fontSize: 15, color: colors.texto2, marginTop: 6, lineHeight: 21 },
  planoAviso: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 16 },
  planoAvisoTxt: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 13.5, lineHeight: 19 },
  secaoTopo: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: spacing.lg },
  secao: { fontFamily: fonts.serif, fontSize: 24, lineHeight: 30, color: colors.titulo },
  legenda: { fontFamily: fonts.bodySemi, fontSize: 12.5, color: colors.lilasTexto },
  secaoSub: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.texto2, paddingHorizontal: spacing.lg, marginTop: 2, marginBottom: 12 },
  aguardando: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: spacing.lg, marginBottom: 12,
    padding: 12, borderRadius: 16, backgroundColor: colors.lav1,
  },
  aguardandoTxt: { flex: 1, fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, color: colors.lilasTexto },
  vazio: { ...vidro(22), marginHorizontal: spacing.lg, padding: 20, alignItems: 'center', gap: 8 },
  vazioTxt: { fontFamily: fonts.body, fontSize: 14.5, lineHeight: 20, color: colors.texto2, textAlign: 'center' },
  lista: { paddingHorizontal: spacing.lg, gap: 10 },
  item: { ...vidro(22), flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  itemBloqueado: { opacity: 0.88 },
  itemCapaWrap: { width: 56, height: 56 },
  itemCapa: { width: 56, height: 56, borderRadius: 16, backgroundColor: colors.lav1 },
  itemCapaIcone: { alignItems: 'center', justifyContent: 'center' },
  cadeado: {
    position: 'absolute', right: -4, bottom: -4, width: 22, height: 22, borderRadius: 11,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.lilasIcone, borderWidth: 2, borderColor: colors.bg,
  },
  itemTitulo: { fontFamily: fonts.bodyBold, fontSize: 15.5, lineHeight: 21, color: colors.titulo },
  itemDesc: { fontFamily: fonts.body, fontSize: 13.5, lineHeight: 19, color: colors.texto2, marginTop: 2 },
  metaLinha: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  metaTxt: { fontFamily: fonts.bodyMedium, fontSize: 12.5, color: colors.texto2 },
  selo: { fontFamily: fonts.bodyBold, fontSize: 11.5, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.full, overflow: 'hidden' },
  seloGratis: { backgroundColor: colors.sageFundo, color: colors.sageFg },
  seloPreco: { backgroundColor: colors.lav1, color: colors.lilasTexto },
}));
