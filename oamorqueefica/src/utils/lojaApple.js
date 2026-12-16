import { Platform } from 'react-native';

// Regra 3.1.1 da App Store: no iPhone, conteúdo digital (planos, cursos,
// relatório por período) só pode ser vendido pela compra da própria Apple.
// Por isso, no iOS o app não mostra preços nem botões de compra: quem já
// contratou pelo Android ou pelo site continua com acesso normal aqui.
// Android e web seguem vendendo pelo Stripe, como antes.
export const vendasNoApp = Platform.OS !== 'ios';

// Texto neutro mostrado no iPhone no lugar da compra. Não pode indicar outro
// lugar para pagar (a Apple também proíbe isso).
export const AVISO_SEM_VENDA_IOS = 'A contratação não está disponível no app para iPhone.';
