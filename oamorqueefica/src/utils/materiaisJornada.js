import { useEffect, useState } from 'react';
import { Linking, Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { collection, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../services/firebase';

// Materiais das jornadas (PDF e áudio, gratuitos ou pagos).
// Firestore: jornadas/{jornadaId}/materiais/{materialId}; acesso aos pagos em
// usuarios/{uid}/materiaisJornada/{materialId} (gravado só pelo servidor).
// Arquivos no Storage em jornadasMateriais/{jornadaId}/ (leitura direta só
// admin). Os gratuitos trazem o link no documento (arquivoUrl); os pagos são
// abertos pelo link temporário da function urlMaterialJornada.

export const TIPOS_MATERIAL_JORNADA = {
  pdf: { rotulo: 'PDF', icone: 'document-text-outline' },
  audio: { rotulo: 'Áudio', icone: 'headset-outline' },
};

export const PASTA_MATERIAIS_JORNADA = 'jornadasMateriais';

// 1990 -> "R$ 19,90"
export function precoMaterialTexto(centavos) {
  const n = Math.round(Number(centavos) || 0);
  return (n / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 2 });
}

// "19,90" | "19.90" | "R$ 19,90" -> 1990 (ou null se inválido)
export function centavosDeTexto(texto) {
  const limpo = String(texto ?? '').replace(/[^\d,.]/g, '');
  if (!limpo) return null;
  // Último separador seguido de 1 ou 2 dígitos é o decimal; os demais são de milhar.
  let i = Math.max(limpo.lastIndexOf(','), limpo.lastIndexOf('.'));
  if (i >= 0 && !/^\d{1,2}$/.test(limpo.slice(i + 1))) i = -1;
  const inteiro = (i >= 0 ? limpo.slice(0, i) : limpo).replace(/[,.]/g, '') || '0';
  const decimal = i >= 0 ? limpo.slice(i + 1).replace(/[,.]/g, '').padEnd(2, '0').slice(0, 2) : '00';
  const n = Number(inteiro) * 100 + Number(decimal);
  return Number.isFinite(n) ? n : null;
}

// 1990 -> "19,90" (para o campo de edição)
export const textoDeCentavos = (c) => (Number(c) > 0 ? (Number(c) / 100).toFixed(2).replace('.', ',') : '');

export const ordenarMateriaisJornada = (lista) => [...lista].sort((a, b) =>
  (Number(a.ordem) || 0) - (Number(b.ordem) || 0)
  || String(a.titulo || '').localeCompare(String(b.titulo || ''), 'pt-BR'));

// Materiais de uma jornada em tempo real. `todos` (admin) inclui os inativos.
// undefined enquanto carrega.
export function useMateriaisJornada(jornadaId, { todos = false } = {}) {
  const [materiais, setMateriais] = useState(undefined);
  useEffect(() => {
    if (!jornadaId) { setMateriais([]); return undefined; }
    return onSnapshot(collection(db, 'jornadas', jornadaId, 'materiais'), (snap) => {
      const docs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      setMateriais(ordenarMateriaisJornada(todos ? docs : docs.filter(m => m.ativo === true)));
    }, () => setMateriais([]));
  }, [jornadaId, todos]);
  return materiais;
}

// Ids dos materiais pagos que a pessoa já tem (Set).
export function useAcessosMateriais(uid) {
  const [ids, setIds] = useState(() => new Set());
  useEffect(() => {
    if (!uid) { setIds(new Set()); return undefined; }
    return onSnapshot(collection(db, 'usuarios', uid, 'materiaisJornada'),
      (snap) => setIds(new Set(snap.docs.map(d => d.id))),
      () => setIds(new Set()));
  }, [uid]);
  return ids;
}

// Link para abrir o arquivo: o salvo no documento (gratuitos) ou um link
// temporário pedido ao servidor (pagos, ou gratuitos sem link salvo).
export async function obterUrlMaterial(jornadaId, material) {
  if (material.gratuito === true && /^https:\/\//.test(material.arquivoUrl || '')) return material.arquivoUrl;
  const { data } = await httpsCallable(functions, 'urlMaterialJornada')({ jornadaId, materialId: material.id });
  if (!data?.url) throw new Error('Não recebemos o link do arquivo.');
  return data.url;
}

// Abre o PDF dentro do app (navegador interno), com o navegador padrão como reserva.
export async function abrirPdfMaterial(url) {
  if (Platform.OS === 'web') { window.open(url, '_blank', 'noopener'); return; }
  try {
    await WebBrowser.openBrowserAsync(url, { showTitle: true, enableBarCollapsing: true, dismissButtonStyle: 'close' });
  } catch {
    await Linking.openURL(url);
  }
}

export function mensagemErroMaterial(e) {
  const codigo = String(e?.code || '').replace('functions/', '');
  if (['permission-denied', 'not-found', 'failed-precondition', 'invalid-argument'].includes(codigo)) return e.message;
  if (codigo === 'unauthenticated') return 'Sua sessão expirou. Entre novamente e tente de novo.';
  return 'Não foi possível abrir o material agora. Verifique sua internet e tente de novo em instantes.';
}
