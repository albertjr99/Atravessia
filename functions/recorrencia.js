// Recorrência das notificações programadas (coleção notificacoesRecorrentes).
// Mesma conta no app (oamorqueefica/src/utils/recorrencia.js), no painel web
// (admin-web/src/recorrenciaUtils.js) e no servidor (functions/recorrencia.js):
// ao mudar uma, mude as três.
//
// Horário de Brasília: o Brasil não tem horário de verão desde 2019, então a
// conta usa o deslocamento fixo de -03:00 (sem depender de Intl, que no
// Hermes nem sempre traz os fusos).
//
// recorrencia = {
//   tipo: 'diaria' | 'semanal' | 'intervalo' | 'mensal',
//   hora: 'HH:MM',
//   diasSemana: [0..6]   (semanal; 0 = domingo),
//   intervaloDias: N     (intervalo; a contar de dataInicio),
//   diaMes: 1..28        (mensal),
//   dataInicio: 'AAAA-MM-DD', dataFim: 'AAAA-MM-DD' | '' (inclusive),
// }

const OFFSET_BRASILIA_MIN = -180;
const DIA_MS = 86400000;

const TIPOS_RECORRENCIA = [
  { id: 'diaria', label: 'Diária' },
  { id: 'semanal', label: 'Semanal' },
  { id: 'intervalo', label: 'A cada N dias' },
  { id: 'mensal', label: 'Mensal' },
];

const DIAS_SEMANA = [
  { id: 0, curto: 'Dom', nome: 'domingo' },
  { id: 1, curto: 'Seg', nome: 'segunda' },
  { id: 2, curto: 'Ter', nome: 'terça' },
  { id: 3, curto: 'Qua', nome: 'quarta' },
  { id: 4, curto: 'Qui', nome: 'quinta' },
  { id: 5, curto: 'Sex', nome: 'sexta' },
  { id: 6, curto: 'Sáb', nome: 'sábado' },
];

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
function ehDataISO(s) {
  const m = ISO.exec(String(s || ''));
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}
const ehHora = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));

// Dia = número de dias desde 01/01/1970 (calendário, sem hora).
const isoParaDia = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d) / DIA_MS; };
const diaParaISO = (dia) => new Date(dia * DIA_MS).toISOString().slice(0, 10);
const diaLocal = (ms) => Math.floor((ms + OFFSET_BRASILIA_MIN * 60000) / DIA_MS);
const diaSemana = (dia) => ((dia % 7) + 7 + 4) % 7; // 01/01/1970 foi quinta-feira
const instante = (dia, hora) => {
  const [h, m] = hora.split(':').map(Number);
  return dia * DIA_MS + (h * 60 + m - OFFSET_BRASILIA_MIN) * 60000;
};

const hojeBrasiliaISO = (agoraMs = Date.now()) => diaParaISO(diaLocal(agoraMs));

// Deixa só os campos do tipo escolhido, com os tipos certos.
function normalizarRecorrencia(r = {}) {
  const tipo = TIPOS_RECORRENCIA.some(t => t.id === r.tipo) ? r.tipo : 'diaria';
  const base = {
    tipo,
    hora: String(r.hora || '').trim(),
    dataInicio: String(r.dataInicio || '').trim(),
    dataFim: String(r.dataFim || '').trim(),
  };
  if (tipo === 'semanal') {
    base.diasSemana = [...new Set((r.diasSemana || []).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort();
  }
  if (tipo === 'intervalo') base.intervaloDias = Number(r.intervaloDias);
  if (tipo === 'mensal') base.diaMes = Number(r.diaMes);
  return base;
}

// Mensagem do primeiro problema encontrado, ou null se estiver tudo certo.
function validarRecorrencia(r) {
  if (!r || !TIPOS_RECORRENCIA.some(t => t.id === r.tipo)) return 'Escolha a frequência do envio.';
  if (!ehHora(r.hora)) return 'Informe o horário no formato HH:MM (ex.: 09:00).';
  if (!ehDataISO(r.dataInicio)) return 'Informe uma data de início válida.';
  if (r.dataFim && !ehDataISO(r.dataFim)) return 'A data de término não é válida.';
  if (r.dataFim && r.dataFim < r.dataInicio) return 'A data de término precisa ser depois da data de início.';
  if (r.tipo === 'semanal' && !(Array.isArray(r.diasSemana) && r.diasSemana.length)) return 'Escolha pelo menos um dia da semana.';
  if (r.tipo === 'intervalo' && !(Number.isInteger(r.intervaloDias) && r.intervaloDias >= 1 && r.intervaloDias <= 365)) {
    return 'Informe de quantos em quantos dias (de 1 a 365).';
  }
  if (r.tipo === 'mensal' && !(Number.isInteger(r.diaMes) && r.diaMes >= 1 && r.diaMes <= 28)) {
    return 'Escolha o dia do mês (de 1 a 28, para valer em todos os meses).';
  }
  return null;
}

// Próximo envio (ms) estritamente depois de `aposMs`, ou null se não houver
// (recorrência inválida ou já passou da data de término).
function proximoEnvio(r, aposMs = Date.now()) {
  if (validarRecorrencia(r)) return null;
  const inicio = isoParaDia(r.dataInicio);
  const fim = r.dataFim ? isoParaDia(r.dataFim) : Infinity;
  let dia = Math.max(inicio, diaLocal(aposMs));
  if (r.tipo === 'intervalo') {
    const n = r.intervaloDias;
    dia = inicio + Math.ceil((dia - inicio) / n) * n;
    for (let i = 0; i < 3 && dia <= fim; i++, dia += n) {
      const t = instante(dia, r.hora);
      if (t > aposMs) return t;
    }
    return null;
  }
  for (let i = 0; i < 40 && dia <= fim; i++, dia++) {
    if (r.tipo === 'semanal' && !r.diasSemana.includes(diaSemana(dia))) continue;
    if (r.tipo === 'mensal' && Number(diaParaISO(dia).slice(8, 10)) !== r.diaMes) continue;
    const t = instante(dia, r.hora);
    if (t > aposMs) return t;
  }
  return null;
}

const isoParaBR = (s) => s.split('-').reverse().join('/');
function juntar(lista) {
  return lista.length <= 1 ? lista.join('') : `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}`;
}

// Texto curto para a lista: "Toda semana: segunda e quarta, às 09:00".
function descreverRecorrencia(r) {
  if (!r || validarRecorrencia(r)) return 'Frequência incompleta';
  let txt;
  if (r.tipo === 'diaria') txt = `Todos os dias, às ${r.hora}`;
  else if (r.tipo === 'semanal') {
    txt = r.diasSemana.length === 7
      ? `Todos os dias, às ${r.hora}`
      : `Toda semana: ${juntar(r.diasSemana.map(d => DIAS_SEMANA[d].nome))}, às ${r.hora}`;
  } else if (r.tipo === 'intervalo') {
    txt = r.intervaloDias === 1
      ? `Todos os dias, às ${r.hora}`
      : `A cada ${r.intervaloDias} dias, às ${r.hora} (a partir de ${isoParaBR(r.dataInicio)})`;
  } else txt = `Todo mês, no dia ${r.diaMes}, às ${r.hora}`;
  return r.dataFim ? `${txt} · até ${isoParaBR(r.dataFim)}` : txt;
}

// "seg., 28/12/2026 às 09:00" (horário de Brasília).
function formatarEnvio(ms) {
  if (!Number.isFinite(ms)) return '';
  const local = ms + OFFSET_BRASILIA_MIN * 60000;
  const dia = Math.floor(local / DIA_MS);
  const min = Math.round((local - dia * DIA_MS) / 60000);
  const hh = String(Math.floor(min / 60)).padStart(2, '0');
  const mm = String(min % 60).padStart(2, '0');
  return `${DIAS_SEMANA[diaSemana(dia)].curto.toLowerCase()}., ${isoParaBR(diaParaISO(dia))} às ${hh}:${mm}`;
}

module.exports = {
  OFFSET_BRASILIA_MIN, TIPOS_RECORRENCIA, DIAS_SEMANA, ehDataISO, ehHora, hojeBrasiliaISO,
  normalizarRecorrencia, validarRecorrencia, proximoEnvio, descreverRecorrencia, formatarEnvio,
};
