import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Modal, TextInput, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { httpsCallable } from 'firebase/functions';
import { functions } from '../../services/firebase';
import { colors, criarEstilos } from '../../theme';

// "Excluir minha conta" (exigência da App Store e do Google Play). Fica no fim
// do Perfil, discreto e longe do "Sair". Pede para digitar EXCLUIR e chama a
// Cloud Function excluirConta, que cancela a assinatura, apaga os dados e o
// login. Depois disso a sessão é encerrada.
export default function ExcluirConta({ onExcluida }) {
  const [aberto, setAberto] = useState(false);
  const [texto, setTexto] = useState('');
  const [excluindo, setExcluindo] = useState(false);
  const ok = texto.trim().toUpperCase() === 'EXCLUIR';

  const fechar = () => { if (!excluindo) { setAberto(false); setTexto(''); } };

  const excluir = async () => {
    if (!ok || excluindo) return;
    setExcluindo(true);
    try {
      await httpsCallable(functions, 'excluirConta')({ confirmacao: 'EXCLUIR' });
      setAberto(false);
      Alert.alert('Conta excluída', 'Seus dados foram apagados. Agradecemos por ter caminhado com a gente. 💜');
      await onExcluida?.();
    } catch (e) {
      const msg = String(e?.code || '').includes('unauthenticated')
        ? 'Sua sessão expirou. Entre novamente e tente de novo.'
        : (e?.message && !String(e.message).toLowerCase().includes('internal') ? e.message : 'Não foi possível excluir agora. Verifique sua internet e tente de novo.');
      Alert.alert('Não foi possível excluir a conta', msg);
    } finally {
      setExcluindo(false);
    }
  };

  return (
    <>
      <TouchableOpacity style={s.link} onPress={() => setAberto(true)} accessibilityRole="button" accessibilityLabel="Excluir minha conta">
        <Text style={s.linkTxt}>Excluir minha conta</Text>
      </TouchableOpacity>

      <Modal visible={aberto} transparent animationType="fade" onRequestClose={fechar}>
        <KeyboardAvoidingView style={s.fundo} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={s.caixa}>
            <View style={s.icone}><Ionicons name="trash-outline" size={26} color={colors.roseTexto} /></View>
            <Text style={s.titulo}>Excluir sua conta?</Text>
            <Text style={s.texto}>
              Isso apaga de vez seus check-ins, diário, memórias, cartas, favoritos, cursos e demais registros, além do seu
              acesso ao app. Se você tiver uma assinatura, ela será cancelada. Não é possível desfazer.
            </Text>
            <Text style={s.rotulo}>Para confirmar, digite EXCLUIR</Text>
            <TextInput
              style={s.campo}
              value={texto}
              onChangeText={setTexto}
              placeholder="EXCLUIR"
              placeholderTextColor={colors.tl}
              autoCapitalize="characters"
              autoCorrect={false}
              editable={!excluindo}
              accessibilityLabel="Digite EXCLUIR para confirmar"
            />
            <TouchableOpacity
              style={[s.botao, (!ok || excluindo) && { opacity: 0.45 }]}
              onPress={excluir}
              disabled={!ok || excluindo}
              accessibilityRole="button"
              accessibilityLabel="Excluir conta definitivamente"
            >
              {excluindo ? <ActivityIndicator color="#fff" /> : <Text style={s.botaoTxt}>Excluir definitivamente</Text>}
            </TouchableOpacity>
            <TouchableOpacity onPress={fechar} style={s.cancelar} disabled={excluindo}>
              <Text style={s.cancelarTxt}>Manter minha conta</Text>
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const s = criarEstilos(() => ({
  link: { alignSelf: 'center', marginTop: 28, paddingVertical: 10, paddingHorizontal: 16 },
  linkTxt: { fontFamily: 'Figtree_600SemiBold', fontSize: 13.5, color: colors.texto2, textDecorationLine: 'underline' },
  fundo: { flex: 1, backgroundColor: colors.sobreposicao, alignItems: 'center', justifyContent: 'center', padding: 20 },
  caixa: {
    width: '100%', maxWidth: 420, alignItems: 'center', backgroundColor: colors.cardSolido, borderRadius: 28,
    paddingHorizontal: 24, paddingTop: 26, paddingBottom: 12, borderWidth: 1, borderColor: colors.bordaLuz,
  },
  icone: { width: 56, height: 56, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.roseFundo, marginBottom: 12 },
  titulo: { fontFamily: 'Titulo', fontSize: 24, color: colors.titulo, textAlign: 'center' },
  texto: { fontFamily: 'Figtree_400Regular', fontSize: 14.5, lineHeight: 21, color: colors.texto2, textAlign: 'center', marginTop: 8 },
  rotulo: { fontFamily: 'Figtree_700Bold', fontSize: 13.5, color: colors.titulo, alignSelf: 'stretch', marginTop: 18, marginBottom: 6 },
  campo: {
    alignSelf: 'stretch', borderWidth: 1, borderColor: colors.lav2, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12,
    fontFamily: 'Figtree_600SemiBold', fontSize: 16, color: colors.titulo, backgroundColor: colors.card,
  },
  botao: { alignSelf: 'stretch', marginTop: 16, paddingVertical: 15, borderRadius: 999, alignItems: 'center', backgroundColor: '#B4415E' },
  botaoTxt: { fontFamily: 'Figtree_700Bold', fontSize: 16, color: '#fff' },
  cancelar: { paddingVertical: 12, paddingHorizontal: 20 },
  cancelarTxt: { fontFamily: 'Figtree_700Bold', fontSize: 15, color: colors.texto2 },
}));
