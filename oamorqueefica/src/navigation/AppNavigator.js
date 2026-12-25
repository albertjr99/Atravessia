import React, { useRef, useEffect, useState, useMemo } from 'react';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StyleSheet, View, ActivityIndicator, TouchableOpacity, Text } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useAbrirNotificacoes } from './abrirNotificacao';
import PermissaoNotificacoes from '../components/PermissaoNotificacoes';
import AvisoAtualizacao from '../components/AvisoAtualizacao';
import AdminVersaoAppScreen from '../screens/admin/AdminVersaoAppScreen';

import HomeScreen from '../screens/home/HomeScreen';
import AudiosScreen from '../screens/audios/AudiosScreen';
import AudioPlayerScreen from '../screens/audios/AudioPlayerScreen';
import PequenasVitoriasScreen from '../screens/jornadas/PequenasVitoriasScreen';
import RelatoriosScreen from '../screens/relatorios/RelatoriosScreen';
import CheckInScreen from '../screens/checkin/CheckInScreen';
import CadastroScreen from '../screens/auth/CadastroScreen';
import LoginScreen from '../screens/auth/LoginScreen';
import PlanosScreen from '../screens/planos/PlanosScreen';
import NotificacoesScreen from '../screens/notificacoes/NotificacoesScreen';
import DatasSensiveisScreen from '../screens/perfil/DatasSensiveisScreen';
import RedeApoioScreen from '../screens/perfil/RedeApoioScreen';

import AdminHomeScreen from '../screens/admin/AdminHomeScreen';
import AdminNotificacoesScreen from '../screens/admin/AdminNotificacoesScreen';
import AdminUsuariasScreen from '../screens/admin/AdminUsuariasScreen';
import AdminRelatoriosScreen from '../screens/admin/AdminRelatoriosScreen';
import AdminPerfilScreen from '../screens/admin/AdminPerfilScreen';
import AdminInstitucionalScreen from '../screens/admin/AdminInstitucionalScreen';
import AdminRecursosIAScreen from '../screens/admin/AdminRecursosIAScreen';
import AdminParceriasScreen from '../screens/admin/AdminParceriasScreen';
import AdminBeneficiosScreen from '../screens/admin/AdminBeneficiosScreen';
import AdminVitoriasScreen from '../screens/admin/AdminVitoriasScreen';
import AdminPrecosScreen from '../screens/admin/AdminPrecosScreen';
import AdminJornadasScreen from '../screens/admin/AdminJornadasScreen';
import AdminMensagensRelatorioScreen from '../screens/admin/AdminMensagensRelatorioScreen';
import AdminFrasesScreen from '../screens/admin/AdminFrasesScreen';
import AdminAudiosScreen from '../screens/admin/AdminAudiosScreen';
import AdminTravessiaScreen from '../screens/admin/AdminTravessiaScreen';
import AdminOutrosConteudosScreen from '../screens/admin/AdminOutrosConteudosScreen';
import AdminVideosScreen from '../screens/admin/AdminVideosScreen';
import AdminProdutosScreen from '../screens/admin/AdminProdutosScreen';
import AdminAtravessIAScreen from '../screens/admin/AdminAtravessIAScreen';
import AdminIndicacoesScreen from '../screens/admin/AdminIndicacoesScreen';
import AdminPedidosCashbackScreen from '../screens/admin/AdminPedidosCashbackScreen';
import MeusPedidosCashbackScreen from '../screens/indicacoes/MeusPedidosCashbackScreen';
import AdminCashbackScreen from '../screens/admin/AdminCashbackScreen';
import AdminArtesScreen from '../screens/admin/AdminArtesScreen';
import ParceriasScreen from '../screens/parcerias/ParceriasScreen';
import VoucherScreen from '../screens/parcerias/VoucherScreen';
import MeusCuponsScreen from '../screens/parcerias/MeusCuponsScreen';
import ConfirmarResgateScreen from '../screens/parcerias/ConfirmarResgateScreen';
import InteresseImovelScreen from '../screens/imoveis/InteresseImovelScreen';
import IndicacaoImovelScreen from '../screens/imoveis/IndicacaoImovelScreen';
import MinhasIndicacoesImoveisScreen from '../screens/imoveis/MinhasIndicacoesImoveisScreen';
import AdminImobiliariasScreen from '../screens/admin/AdminImobiliariasScreen';
import FavoritosScreen from '../screens/favoritos/FavoritosScreen';
import JornadasScreen from '../screens/jornadas/JornadasScreen';
import JornadaDetalheScreen from '../screens/jornadas/JornadaDetalheScreen';
import OnboardingScreen from '../screens/onboarding/OnboardingScreen';
import ConteudoScreen from '../screens/conteudos/ConteudoScreen';
import LembreteScreen from '../screens/perfil/LembreteScreen';
import ProdutosScreen from '../screens/produtos/ProdutosScreen';
import AparenciaScreen from '../screens/perfil/AparenciaScreen';
import { IA_PAINEL } from '../config/recursos';
import PlanoAnoScreen from '../screens/atravessia/PlanoAnoScreen';
import AtravessIAScreen from '../screens/atravessia/AtravessIAScreen';
import ConversaIAScreen from '../screens/atravessia/ConversaIAScreen';
import DiarioGuiadoScreen from '../screens/atravessia/DiarioGuiadoScreen';
import CartaMesScreen from '../screens/atravessia/CartaMesScreen';
import CashbackScreen from '../screens/cashback/CashbackScreen';
import IndicacoesScreen from '../screens/indicacoes/IndicacoesScreen';
import PerfilScreen from '../screens/perfil/PerfilScreen';
import GuardarMemoriaScreen from '../screens/memoria/GuardarMemoriaScreen';
import CursosScreen from '../screens/cursos/CursosScreen';
import CursoScreen from '../screens/cursos/CursoScreen';
import AulaScreen from '../screens/cursos/AulaScreen';
import AdminCursosScreen from '../screens/admin/AdminCursosScreen';
import AdminAtendimentosScreen from '../screens/admin/AdminAtendimentosScreen';
import MeusAtendimentosScreen from '../screens/atendimentos/MeusAtendimentosScreen';
import SalaAtendimentoScreen from '../screens/atendimentos/SalaAtendimentoScreen';
import { SobreScreen, SejaParceiroScreen } from '../screens/institucional/TextoInstitucionalScreen';
import FaqScreen from '../screens/institucional/FaqScreen';
import TravessinhosScreen from '../screens/travessinhos/TravessinhosScreen';
import AdminTravessinhosScreen from '../screens/admin/AdminTravessinhosScreen';

import { useAuth } from '../hooks/AuthContext';
import { useTema } from '../hooks/TemaContext';
import ContaInativa from '../components/ContaInativa';
import LocalizacaoObrigatoria from '../components/LocalizacaoObrigatoria';
import { colors, fonts, criarEstilos } from '../theme';

const Stack = createNativeStackNavigator();

function AuthStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="Login" component={LoginScreen} />
      <Stack.Screen name="Cadastro" component={CadastroScreen} />
    </Stack.Navigator>
  );
}

function MainStack({ rotaInicial = 'MainTabs' }) {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName={rotaInicial}>
      <Stack.Screen name="Onboarding" component={OnboardingScreen} options={{ gestureEnabled: false }} />
      <Stack.Screen name="MainTabs" component={HomeScreen} />
      <Stack.Screen name="Inicio" component={HomeScreen} />
      <Stack.Screen name="Audios" component={AudiosScreen} />
      <Stack.Screen name="AudioPlayer" component={AudioPlayerScreen} />
      <Stack.Screen name="PequenasVitorias" component={PequenasVitoriasScreen} />
      <Stack.Screen name="Relatorios" component={RelatoriosScreen} />
      <Stack.Screen name="CheckIn" component={CheckInScreen} />
      <Stack.Screen name="Planos" component={PlanosScreen} />
      <Stack.Screen name="Notificacoes" component={NotificacoesScreen} />
      <Stack.Screen name="DatasSensiveis" component={DatasSensiveisScreen} />
      <Stack.Screen name="RedeApoio" component={RedeApoioScreen} />
      <Stack.Screen name="Parcerias" component={ParceriasScreen} />
      <Stack.Screen name="Voucher" component={VoucherScreen} />
      <Stack.Screen name="MeusCupons" component={MeusCuponsScreen} />
      <Stack.Screen name="ConfirmarResgate" component={ConfirmarResgateScreen} />
      {/* Imobiliárias: parcerias comuns em Experimente a vida; o botão "Quero indicação" abre estas telas. */}
      <Stack.Screen name="InteresseImovel" component={InteresseImovelScreen} />
      <Stack.Screen name="IndicacaoImovel" component={IndicacaoImovelScreen} />
      <Stack.Screen name="MinhasIndicacoesImoveis" component={MinhasIndicacoesImoveisScreen} />
      <Stack.Screen name="Favoritos" component={FavoritosScreen} />
      <Stack.Screen name="Jornadas" component={JornadasScreen} />
      <Stack.Screen name="JornadaDetalhe" component={JornadaDetalheScreen} />
      <Stack.Screen name="Conteudo" component={ConteudoScreen} />
      <Stack.Screen name="Lembrete" component={LembreteScreen} />
      <Stack.Screen name="Produtos" component={ProdutosScreen} />
      <Stack.Screen name="Aparencia" component={AparenciaScreen} />
      {/* AtravessIA: as telas ficam registradas; quem decide se aparecem e para
          quais planos são as administradoras, no painel (configuracoes/recursosIA). */}
      <Stack.Screen name="AtravessIA" component={AtravessIAScreen} />
      <Stack.Screen name="ConversaIA" component={ConversaIAScreen} />
      <Stack.Screen name="DiarioGuiado" component={DiarioGuiadoScreen} />
      <Stack.Screen name="CartaMes" component={CartaMesScreen} />
      <Stack.Screen name="Cashback" component={CashbackScreen} />
      <Stack.Screen name="Indicacoes" component={IndicacoesScreen} />
      <Stack.Screen name="MeusPedidosCashback" component={MeusPedidosCashbackScreen} />
      <Stack.Screen name="PlanoAno" component={PlanoAnoScreen} />
      <Stack.Screen name="Perfil" component={PerfilScreen} />
      <Stack.Screen name="GuardarMemoria" component={GuardarMemoriaScreen} />
      <Stack.Screen name="Cursos" component={CursosScreen} />
      <Stack.Screen name="Curso" component={CursoScreen} />
      <Stack.Screen name="Aula" component={AulaScreen} />
      <Stack.Screen name="MeusAtendimentos" component={MeusAtendimentosScreen} />
      <Stack.Screen name="SalaAtendimento" component={SalaAtendimentoScreen} options={{ gestureEnabled: false }} />
      <Stack.Screen name="Sobre" component={SobreScreen} />
      <Stack.Screen name="SejaParceiro" component={SejaParceiroScreen} />
      <Stack.Screen name="PerguntasFrequentes" component={FaqScreen} />
      <Stack.Screen name="Travessinhos" component={TravessinhosScreen} />
    </Stack.Navigator>
  );
}

function AdminStack() {
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      <Stack.Screen name="AdminHome" component={AdminHomeScreen} />
      <Stack.Screen name="AdminNotificacoes" component={AdminNotificacoesScreen} />
      <Stack.Screen name="AdminUsuarias" component={AdminUsuariasScreen} />
      <Stack.Screen name="AdminRelatorios" component={AdminRelatoriosScreen} />
      <Stack.Screen name="AdminPerfil" component={AdminPerfilScreen} />
      <Stack.Screen name="AdminInstitucional" component={AdminInstitucionalScreen} />
      <Stack.Screen name="Sobre" component={SobreScreen} />
      <Stack.Screen name="PerguntasFrequentes" component={FaqScreen} />
      <Stack.Screen name="AdminRecursosIA" component={AdminRecursosIAScreen} />
      <Stack.Screen name="AdminParcerias" component={AdminParceriasScreen} />
      <Stack.Screen name="AdminBeneficios" component={AdminBeneficiosScreen} />
      <Stack.Screen name="AdminVitorias" component={AdminVitoriasScreen} />
      <Stack.Screen name="AdminPrecos" component={AdminPrecosScreen} />
      <Stack.Screen name="AdminJornadas" component={AdminJornadasScreen} />
      <Stack.Screen name="AdminMensagens" component={AdminMensagensRelatorioScreen} />
      <Stack.Screen name="AdminFrases" component={AdminFrasesScreen} />
      <Stack.Screen name="AdminAudios" component={AdminAudiosScreen} />
      <Stack.Screen name="AdminTravessia" component={AdminTravessiaScreen} />
      <Stack.Screen name="AdminOutrosConteudos" component={AdminOutrosConteudosScreen} />
      <Stack.Screen name="AdminVideos" component={AdminVideosScreen} />
      <Stack.Screen name="AdminProdutos" component={AdminProdutosScreen} />
      <Stack.Screen name="AdminTravessinhos" component={AdminTravessinhosScreen} />
      {IA_PAINEL && <Stack.Screen name="AdminAtravessIA" component={AdminAtravessIAScreen} />}
      <Stack.Screen name="AdminIndicacoes" component={AdminIndicacoesScreen} />
      <Stack.Screen name="AdminPedidosCashback" component={AdminPedidosCashbackScreen} />
      <Stack.Screen name="AdminImobiliarias" component={AdminImobiliariasScreen} />
      <Stack.Screen name="AdminCashback" component={AdminCashbackScreen} />
      <Stack.Screen name="AdminArtes" component={AdminArtesScreen} />
      <Stack.Screen name="AdminCursos" component={AdminCursosScreen} />
      <Stack.Screen name="AdminVersaoApp" component={AdminVersaoAppScreen} />
      <Stack.Screen name="AdminAtendimentos" component={AdminAtendimentosScreen} />
      <Stack.Screen name="SalaAtendimento" component={SalaAtendimentoScreen} options={{ gestureEnabled: false }} />
    </Stack.Navigator>
  );
}

export default function AppNavigator() {
  const { firebaseUser, isAdmin, carregando, perfil, verComoUsuaria, setVerComoUsuaria } = useAuth();
  const insets = useSafeAreaInsets();
  const navigationRef = useRef(null);
  const { versao, escuro, setModoAdmin } = useTema();
  // Ao trocar o tema as telas são redesenhadas (key), voltando para onde
  // a usuária estava (estado de navegação guardado).
  const estadoNav = useRef(undefined);
  const modoAdmin = !!firebaseUser && isAdmin && !verComoUsuaria;
  useEffect(() => { setModoAdmin(modoAdmin); }, [modoAdmin, setModoAdmin]);
  const temaNav = useMemo(() => {
    const base = escuro ? DarkTheme : DefaultTheme;
    return { ...base, colors: { ...base.colors, background: colors.bg, card: colors.card, border: colors.border, text: colors.td, primary: colors.lav4 } };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [versao, escuro]);

  // Primeiro acesso: o app começa pela apresentação enquanto o perfil tiver
  // onboardingPendente. No cadastro o perfil pode chegar um instante depois do
  // login, então a pilha é remontada quando a marca aparece (`key`). Ao terminar,
  // a marca some mas a chave não muda — senão a navegação feita no fim da
  // apresentação (ex.: ir direto ao check-in) seria desfeita.
  const uid = firebaseUser?.uid || null;
  const [onboardingDoUid, setOnboardingDoUid] = useState(null);
  const precisaOnboarding = perfil?.onboardingPendente === true;
  useEffect(() => {
    if (!uid) setOnboardingDoUid(null);
    else if (precisaOnboarding) setOnboardingDoUid(uid);
  }, [uid, precisaOnboarding]);
  const comecaNoOnboarding = !!uid && (precisaOnboarding || onboardingDoUid === uid);

  // Toque numa notificação (inclusive com o app fechado): ver abrirNotificacao.js.
  useAbrirNotificacoes(navigationRef);

  let content;
  if (carregando) {
    content = (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.lav4} size="large" />
      </View>
    );
  } else if (!firebaseUser) {
    content = <AuthStack />;
  } else if (!isAdmin && perfil?.status === 'inativa') {
    // Conta inativada pela equipe: nada é apagado, só o uso fica bloqueado.
    content = <ContaInativa />;
  } else if (isAdmin && !verComoUsuaria) {
    content = <><AdminStack /><PermissaoNotificacoes uid={uid} /></>;
  } else {
    content = (
      <>
        <MainStack
          key={comecaNoOnboarding ? `onboarding-${uid}` : 'app'}
          rotaInicial={comecaNoOnboarding ? 'Onboarding' : 'MainTabs'}
        />
        {/* Convite das notificações logo no primeiro acesso. */}
        <PermissaoNotificacoes uid={uid} />
        {/* Estado e cidade obrigatórios (contas antigas), depois da apresentação. */}
        {!isAdmin && perfil && !precisaOnboarding && (!/^[A-Z]{2}$/.test(String(perfil.estado || '')) || !String(perfil.cidade || '').trim()) && (
          <LocalizacaoObrigatoria key={uid} />
        )}
      </>
    );
  }

  return (
    <GestureHandlerRootView style={styles.root}>
      <NavigationContainer
        key={`tema-${versao}`}
        ref={navigationRef}
        theme={temaNav}
        initialState={estadoNav.current}
        onStateChange={(s) => { estadoNav.current = s; }}
      >
        {content}
      </NavigationContainer>
      {isAdmin && verComoUsuaria && !carregando && (
        <TouchableOpacity
          style={[styles.voltarPainel, { bottom: insets.bottom + 86 }]}
          onPress={() => setVerComoUsuaria(false)}
          activeOpacity={0.85}
        >
          <Ionicons name="shield-checkmark" size={15} color="white" />
          <Text style={styles.voltarPainelTxt}>Voltar ao painel</Text>
        </TouchableOpacity>
      )}
      {/* Por último e fora das pilhas: aparece na frente de tudo, também antes
          do login, e não é remontado ao trocar de tela ou de tema. */}
      <AvisoAtualizacao uid={uid} />
    </GestureHandlerRootView>
  );
}

const styles = criarEstilos(() => ({
  root: { flex: 1 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  voltarPainel: {
    position: 'absolute', right: 14, zIndex: 50,
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingVertical: 9, paddingHorizontal: 14, borderRadius: 999,
    backgroundColor: colors.lav6,
    shadowColor: '#2E2740', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 10, elevation: 8,
  },
  voltarPainelTxt: { fontFamily: fonts.bodyBold, fontSize: 12.5, color: 'white' },
}));
