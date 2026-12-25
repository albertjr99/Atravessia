# Atendimentos online no Atravessia — plano de implementação

**Para:** Carla (fundadora, administradora e psicóloga) e Larissa
**Objetivo:** a Carla atende pelo Atravessia, individualmente ou em grupo, com vídeo e áudio no celular (app) e na web. Ela gera um **link pessoal** para cada cliente. Quem aceita o convite **vira usuária do Atravessia** com poucos toques e ganha um benefício no app.

> **Situação (02/11/2026):** o MVP está implementado e funciona em **modo de teste** (Jitsi público). Para atender de verdade, falta a conta do Daily e os itens da seção 8. Nesta revisão: caminho até a sessão encurtado (seção 5 e 10), travas de segurança no Daily (seção 2.1) e comparação final das plataformas (seção 2).

---

## 1. Resumo da recomendação

| | |
|---|---|
| **Provedor de vídeo** | **Daily.co** (salas criadas por API, privadas, com horário para abrir e expirar, token por pessoa, sala de espera, sem gravação, funciona no navegador e dentro do app). |
| **Plano B** | Whereby Embedded (sala de espera nativa e visual pronto) ou JaaS/8x8 (Jitsi com JWT). O código já tem um **adaptador de provedor**: trocar é escrever um bloco novo, sem mexer nas telas. |
| **Benefício** | **Cortesia de acompanhamento:** acesso ao app por **60 dias após cada sessão**, renovado automaticamente a cada nova sessão. Quem já assina não é alterada. Configurável no painel. |
| **Conversão** | O próprio link de convite cria a conta (nome, e-mail já preenchido, senha) e registra o aceite do termo. Depois da sessão, a página leva ao app (Google Play ou versão web). |
| **Custo estimado** | Para o volume inicial (ex.: 40 sessões individuais + 4 grupos por mês), fica dentro da cota gratuita do Daily (10 mil minutos-participante por mês). Ver seção 3. |

---

## 2. Opções de tecnologia de vídeo

Critérios: salas criadas por API, links que expiram, token por participante, sala de espera, **sem gravação**, criptografia em trânsito, funciona no navegador sem instalar nada e **dentro de WebView** no app, custo, esforço de implementação.

| Provedor | Prós | Contras | Custo aproximado* |
|---|---|---|---|
| **Daily.co** ✅ | API simples (sala + token em 2 chamadas); interface pronta ("Prebuilt") em iframe/WebView; salas privadas com `nbf`/`exp`; *knocking* (sala de espera); gravação desligada por padrão; escolha de câmera/microfone/fone na tela de entrada; DPA disponível; servidores em São Paulo (propriedade `geo`). | Empresa nos EUA (transferência internacional — exige cláusulas no contrato); interface em português, mas com a marca Daily discreta. | Grátis até 10 mil min-participante/mês; depois ~US$ 0,004/min-participante. |
| **Whereby Embedded** | Visual mais "acolhedor" e personalizável; sala de espera (*knock*) nativa e muito clara; salas por API com data de fim; funciona bem em WebView. | Sem token por participante no mesmo nível do Daily (usa `roomKey` para anfitriã e link de visitante); planos pagos desde o início. | Plano a partir de ~US$ 7–10/mês + uso por minuto. |
| **Jitsi público (meet.jit.si)** | Grátis, sem conta; serve para **testar** agora. | Sem contrato nem DPA; qualquer pessoa com o nome da sala entra; desde 2023 exige login de moderadora (Google/GitHub) e corta chamadas **embutidas em iframe após 5 min** — por isso, na web, o modo de teste abre a sala em nova aba. **Não usar com clientes reais.** | Grátis. |
| **JaaS (Jitsi as a Service, 8x8)** | Jitsi com JWT por participante, sala de espera, opção de E2EE; interface conhecida. | Cobrança por usuária ativa/mês; configuração do JWT (chave RSA) mais trabalhosa. | Grátis até 25 usuárias ativas/mês; depois ~US$ 0,99 por usuária ativa (faixas). |
| **100ms** | Salas e tokens por API, "Prebuilt" com link, papéis (anfitriã/participante). | Painel e documentação mais voltados a desenvolvedores; menos maduro para WebView. | ~10 mil min grátis/mês; depois ~US$ 0,004/min. |
| **Agora** | Muito robusto, ótimo em redes ruins. | Não tem interface pronta: precisaria construir toda a tela de chamada (web e app nativo) — semanas de trabalho. | ~10 mil min grátis/mês; depois ~US$ 0,99–3,99 por mil min. |
| **LiveKit (Cloud ou próprio servidor)** | Código aberto, tokens por participante nativos, pode rodar em servidor próprio no Brasil (máximo controle de dados). | Interface precisa ser montada (há exemplo "Meet"); servidor próprio exige manutenção. | Cloud com cota gratuita e depois cobrança por minuto; servidor próprio ~US$ 20–60/mês + manutenção. |

\* Valores de referência de 2025–2026, em dólar, sem impostos; conferir no site de cada provedor antes de contratar.

**Por que Daily:** é o que atende todos os critérios com o menor esforço e já está implementado no MVP. Se no futuro o controle total dos dados no Brasil for prioridade, LiveKit em servidor próprio é o caminho (mais trabalho, mesmo adaptador).

### 2.0 Comparação final (revisão de 02/11/2026) — Daily × Whereby × JaaS

Caso do Atravessia: poucos atendimentos por mês, sigilo, nada para instalar, precisa funcionar **dentro do app (WebView)** e **dentro da página (iframe)**, e a paciente **não pode** trocar nome, mexer na sala, gravar ou convidar ninguém.

| Critério | **Daily (Prebuilt)** ✅ | Whereby Embedded | JaaS (Jitsi as a Service, 8x8) |
|---|---|---|---|
| Entrada só com credencial individual e no horário | Sim: token por pessoa com `nbf`/`exp`, sala `private` | Parcial: link de visitante é o mesmo para todos; anfitriã usa `roomKey` | Sim: JWT por pessoa com `nbf`/`exp` |
| Nome fixo (paciente não digita) | Sim: `user_name` no token; sem tela de pré-entrada para a paciente | Não: `displayName` vai no link e pode ser editado | Parcial: nome vem do JWT, mas a trava `readOnlyName` é do lado do navegador |
| Sem gravação / sem botão de gravar | Sim: sala sem `enable_recording` + `enable_recording_ui: false` no token | Sim (gravação é opção paga da sala) | Sim: `features.recording: false` no JWT |
| Bloquear compartilhar tela só da paciente | Sim: `enable_screenshare` e `permissions.canSend` no token | Não por pessoa | Parcial (por JWT `features` + config) |
| Sem chat (opcional) | Sim: `enable_chat` da sala | Sim: parâmetro `chat=off` no link (editável) | Sim: config (editável no navegador) |
| Sala de espera + anfitriã admite/remove/encerra | Sim: `enable_knocking` + `knocking` no token; dona (`is_owner`) admite, remove, encerra para todos | Sim (knock nativo, muito bom) | Sim (lobby) |
| WebView/iframe | Sim (Prebuilt é uma página) | Sim | Sim (precisa liberar câmera no WebView) |
| Custo no volume previsto | Grátis (cota de 10 mil min-participante/mês) | Pago desde o início (plano + minutos) | Grátis até 25 usuárias ativas/mês |
| Esforço (já implementado?) | **Pronto** no código; só falta a chave | Novo adaptador + tela | Novo adaptador + chave RSA + JWT |

**Recomendação: Daily (Prebuilt).** É o único dos três em que **todas** as travas pedidas ficam no servidor (no token e na sala), e não em parâmetros que a pessoa poderia editar no navegador. Cabe na cota gratuita e já está implementado. Whereby fica como alternativa se a prioridade virar o visual; JaaS se um dia for preciso E2EE nativo.

### 2.1 Travas de segurança implementadas (Daily)

Onde: `functions/index.js`, seção ATENDIMENTOS — `travasSalaDaily` (sala) e `PROVEDORES_VIDEO.daily.urlParticipante` (token). Os comentários no código listam cada parâmetro.

**Na sala (vale para todas):** `privacy: 'private'`; `nbf`/`exp` (abre 30 min antes, fecha 30 min após o fim) + `eject_at_room_exp`; **sem** `enable_recording`; `enable_knocking` (sala de espera, conforme Configurações); `enable_chat` (conforme Configurações); `enable_people_ui` e `enable_hand_raising` só em grupo; `enable_advanced_chat`, `enable_emoji_reactions`, `enable_live_captions_ui`, `enable_breakout_rooms`, `enable_pip_ui` desligados; `enable_video_processing_ui` ligado (desfoque de fundo protege o ambiente da pessoa); `lang: 'pt-BR'`. As travas são reaplicadas sempre que a Carla entra, então mudanças em Configurações valem também para sessões já criadas.

**No token da paciente:** `user_name` e `user_id` vindos do convite/conta (ela não digita nome); `is_owner: false`; `permissions.canAdmin: false`; `enable_screenshare` e `permissions.canSend` sem tela (a menos que a Carla libere); `enable_recording_ui: false`; `enable_prejoin_ui: false` (sem tela intermediária e sem campo de nome; o teste de câmera fica na página do convite, opcional); `knocking: true` quando a sala de espera está ligada (mesmo com token, espera a Carla admitir); `nbf` = 10 min antes; `exp` + `eject_at_token_exp`; `redirect_on_meeting_exit` → página "Sessão encerrada".

**No token da Carla:** `is_owner: true` (admite quem bate, silencia, remove, **encerra para todos**), pode compartilhar tela, com tela de pré-entrada para conferir câmera e microfone.

**Quem recebe token:** só a conta vinculada ao convite (uso único), só se não foi removida, só na janela do horário (`entrarNaSala` confere tudo no servidor). Link encaminhado não funciona em outra conta.

**No app (WebView):** só abre o domínio do provedor (`onShouldStartLoadWithRequest`), sem barra de endereço, sem novas janelas, sem download, sem localização; botão vermelho **"Sair da sessão"** sempre visível (e o "voltar" do Android pergunta antes); tela fica ligada durante a sessão (`expo-keep-awake`, que já vem dentro do pacote `expo` — recomendado declarar com `npx expo install expo-keep-awake` no próximo build); explicação antes do pedido de câmera e microfone.

> **Limite conhecido:** o "Configurações" que aparece dentro do Daily só troca câmera, microfone e fone **do próprio aparelho** — não mexe na sala. A documentação do Daily não traz uma trava explícita para "editar o próprio nome" durante a chamada; por isso a paciente entra **sem** tela de pré-entrada e, no individual, sem a lista de pessoas. Mesmo que alguém mudasse o nome exibido, o registro do Daily guarda o `user_id` do token e a Carla vê quem entrou.

**Modo de teste (Jitsi público): as travas acima NÃO valem.** Não há token nem expiração; o link leva opções (`readOnlyName`, `toolbarButtons` reduzido para a paciente, `disableInviteFunctions`, `disableProfile`, gravação e transmissão desligadas), mas a pessoa pode editá-las. **Só para experimentar, nunca com pacientes.**

---

## 3. Estimativa de uso (Daily)

| Cenário mensal | Cálculo | Minutos-participante |
|---|---|---|
| 40 sessões individuais de 50 min | 40 × 50 × 2 pessoas | 4.000 |
| 4 grupos de 90 min com 8 pessoas + Carla | 4 × 90 × 9 | 3.240 |
| **Total** | | **7.240** → dentro da cota gratuita |

Com o dobro desse volume, o excedente custaria cerca de US$ 18/mês.

---

## 4. Requisitos éticos e legais (CFP e LGPD)

> Este capítulo é orientação técnica, não parecer jurídico. A Carla deve confirmar o texto vigente das resoluções no site do CFP (o atendimento mediado por tecnologia foi regulado pela **Resolução CFP nº 11/2018**, com mudanças posteriores — inclusive a Resolução CFP nº 4/2020 e a norma de 2024 sobre serviços mediados por TDICs).

### 4.1 Psicologia (CFP)
- **Cadastro no e-Psi** (https://e-psi.cfp.org.br) ativo antes de atender online. O número do **CRP** aparece no convite (Painel › Atendimentos › Configurações).
- **Sigilo** (Código de Ética, Resolução CFP nº 10/2005): salas privadas por atendimento, links pessoais e de uso único, nada de conteúdo da sessão nos servidores do Atravessia.
- **Gravação proibida** sem consentimento expresso, prévio e por escrito de todas as pessoas: as salas são criadas **sem gravação** (Daily: `enable_recording` ausente; Jitsi: gravação e transmissão desligadas no link). O termo deixa isso explícito para as clientes.
- **TCLE / contrato:** modelo em `docs/atendimentos/tcle-modelo.md`. O aceite é obrigatório no link e fica registrado (data, hora, versão, IP resumido e tipo de aparelho) em `consentimentosAtendimento`.
- **Registro documental (prontuário)** — Resolução CFP nº 1/2009 (e alterações): guarda por no mínimo 5 anos, acesso restrito à psicóloga.
- **Crianças e adolescentes:** consentimento de responsável legal (prever no contrato da Carla).
- **Urgência e emergência:** o termo informa que o atendimento online não é serviço de emergência e indica CVV 188 e SAMU 192.
- **Grupo:** o termo inclui o compromisso de sigilo entre participantes; no sistema, uma participante **não vê** nome nem e-mail das outras fora da sala.

### 4.2 Onde fica o prontuário e quem acessa
- **Anotações privadas** por atendimento em `atendimentosPrivado/{id}` (Firestore): a regra permite leitura **somente à psicóloga do atendimento** — nem a outra administradora, nem as clientes.
- Atenção: pessoas com acesso ao **console do Firebase/Google Cloud** (donas do projeto) conseguem ver qualquer dado. Recomendações:
  1. MVP: usar as anotações como **prontuário mínimo** (evolução, combinados) e manter o prontuário completo no sistema que a Carla já usa, se houver;
  2. restringir quem tem papel de Proprietário/Editor no projeto Firebase;
  3. Fase 3: **criptografia no navegador** das anotações com uma senha só da Carla (ninguém mais consegue ler, nem pelo console).

### 4.3 LGPD
- Dados de saúde são **dados sensíveis**. Base legal: tutela da saúde por profissional da área (art. 11, II, "f") + consentimento informado no TCLE.
- **Minimização:** a agenda (`atendimentos`) não tem e-mails nem links; os dados das pessoas ficam em `atendimentosPrivado`; a sala do provedor fica em `atendimentosSala` (só servidor).
- **Transferência internacional:** Daily (EUA) e Firebase (Google). Assinar o DPA do Daily e registrar na política de privacidade; usar cláusulas-padrão (Resolução ANPD nº 19/2024).
- Atualizar a **política de privacidade** e indicar o **encarregado(a)** de dados.
- Direitos de acesso, correção e exclusão respeitando a guarda obrigatória do prontuário.

---

## 5. Plano de conversão (cliente → usuária do Atravessia)

1. **Convite:** a Carla cria o atendimento e envia o link pessoal pelo WhatsApp (botão pronto, com texto acolhedor) ou copia o link.
2. **Página do convite** (`/atendimento.html?c=…`): mostra com quem, data, hora e duração. A pessoa:
   - **cria o acesso** (nome, e-mail já preenchido, senha) **ou entra** se já tem conta;
   - lê o **resumo do termo** (com o texto completo a um toque) e aceita;
   - o convite é **vinculado à conta** (uso único: depois disso, só abre nessa conta).
3. **Benefício imediato:** *Cortesia de acompanhamento* — acesso ao app até **60 dias depois da sessão**, renovado a cada sessão (`cortesia.origem = 'atendimento'`). Se ela já assina, nada muda. Usa o mesmo mecanismo de cortesia que o painel já tem (o app libera o acesso enquanto a cortesia estiver no prazo).
   - Observação: a cortesia do projeto libera **todo** o app (não só o Acolher). Se as donas preferirem limitar ao Acolher, a Fase 2 inclui `cortesia.plano` e um ajuste em `temAcesso` no app.
   - Tudo numa tela só: nome e e-mail já vêm do convite; ela só cria a senha e marca o termo. Se o e-mail já tem conta, a página tenta entrar com a mesma senha (sem trocar de aba); se não der, pede só a senha.
   - **Aceite lembrado:** quem já aceitou a mesma versão do termo em outro convite não marca de novo (o registro em `consentimentosAtendimento` guarda `origem: 'aceite-anterior-mesma-versao'`).
4. **Teste de câmera e microfone** opcional e **recolhido** ("Testar câmera e microfone (opcional)"), abaixo do botão de entrar.
5. **Entrar na sala:** o botão acende sozinho **10 minutos antes**. Na web, a sala abre dentro da página (Daily) ou em nova aba (modo de teste). Ao sair (ou quando a Carla encerra para todos), a página mostra o "depois da sessão".
6. **Depois da sessão:** tela "Continue cuidando de você no app Atravessia" com Google Play e versão web (`/app/`), lembrando que é o mesmo e-mail e senha.
7. **No app:** a conta já tem o perfil completo (com a apresentação inicial) e o atendimento aparece em **Perfil › Meus atendimentos**. Nas 6 horas antes da sessão, a **Home** e o **Perfil** mostram o cartão **"Sua sessão começa em X min — Entrar"**: um toque abre a sala (se ainda faltar mais de 10 min, a tela conta o tempo e entra sozinha). Lembretes por push **1 hora** antes (abre Meus atendimentos) e **10 minutos** antes (o toque **abre a sala direto**: `data.screen = 'SalaAtendimento'` + `atendimentoId`).

Fase 2: **link mágico** (entrar só pelo e-mail, sem senha — Firebase "Email link sign-in", precisa ser ligado no console) e convite por e-mail automático.

---

## 6. O que foi implementado (MVP)

### Dados
| Coleção | Conteúdo | Quem lê | Quem grava |
|---|---|---|---|
| `configuracoes/atendimentos` | `provedor` (`daily`/`jitsi`), `ativo`, `beneficioDias`, `salaDeEspera`, `crp`, `nomeProfissional`, `modalidades [{id, nome}]` | usuárias logadas | administradoras |
| `atendimentos/{id}` | `tipo`, `modalidade`, `modalidadeNome`, `cobranca` (`gratuito`/`pago`), `valorCentavos` (preço **por pessoa**), `titulo`, `profissionalUid`, `profissionalNome`, `crp`, `inicio`, `fim`, `duracaoMin`, `status` (`agendado`/`cancelado`/`concluido`), `participantesUids`, `totalParticipantes`, `provedor`, marcas de lembrete (`pago` só em atendimentos antigos) | a profissional e as participantes | só servidor |
| `atendimentosPrivado/{id}` | `participantes [{id, nome, email, convite, status, uid, aceitoEm, ultimaEntradaEm, pagamento?, checkoutAberto?, pagamentosDuplicados?}]`, `anotacoes` | **só a profissional** | servidor; ela só altera `anotacoes` |
| `atendimentosSala/{id}` | `provedor`, `roomName`, `salaUrl` | ninguém (servidor) | servidor |
| `convitesAtendimento/{token}` | convite por pessoa, uso único, expira 1 dia após o fim | ninguém (servidor) | servidor |
| `consentimentosAtendimento` | registro do aceite do TCLE | administradoras | servidor |

> Diferença em relação ao pedido original: `participantes` (com e-mails e links) ficou em `atendimentosPrivado`, e não em `atendimentos`, para que, num grupo, uma participante não consiga ler os dados das outras.

### Modalidade e cobrança (dezembro/2026)
- **Modalidade:** "Terapia" ou "Constelação familiar" (lista padrão), editável em Atendimentos › Configurações (`configuracoes/atendimentos.modalidades`). Combina com individual/grupo: "Terapia individual", "Constelação familiar em grupo". Aparece nas listas do painel, no app da pessoa, no convite, no texto do WhatsApp, nos lembretes e nos avisos. O atendimento guarda o nome (`modalidadeNome`): renomear ou remover da lista não muda o que já foi criado. Atendimentos antigos aparecem como "Terapia".
- **Grupo de até 12 pessoas** (`ATEND_MAX_GRUPO`): cada uma com o próprio convite; a sala do Daily tem `max_participants` = pessoas + profissional + 2 de folga, ajustado quando entra alguém no grupo. O formulário mostra "Em grupo: até 12 pessoas" e a contagem "x de até 12".
- **Gratuito ou pago:** a profissional escolhe ao criar/editar; no pago, informa o **valor por pessoa** (mínimo R$ 1,00).
- **Fluxo do pagamento** (`functions/atendimentosPagamento.js`): a pessoa aceita o convite → vê o valor e **"Pagar e confirmar presença"** (página do convite, app em Meus atendimentos e na tela da sala) → `criarCheckoutAtendimento` abre o Stripe Checkout (`mode: 'payment'`, sem cupom, expira em 1 h; reaproveita a página aberta para não cobrar duas vezes) com `metadata { tipo: 'atendimento', atendimentoId, participanteId, uid }` → o `stripeWebhook` (`checkout.session.completed` / `async_payment_succeeded`) chama `processarPagamentoAtendimento`, que grava `pagamento: { status: 'pago', origem: 'stripe', valorCentavos, pagoEm, sessionId, paymentIntent }` na pessoa (idempotente) e avisa a profissional e a pessoa por push. Pagamento em duplicidade fica em `pagamentosDuplicados` com aviso para devolver.
- **Entrada na sala:** `entrarNaSala` recusa quem ainda não pagou (`details.motivo: 'pagamento'`, mensagem com o valor); a profissional sempre entra. O lembrete de 1 h/10 min de quem não pagou pede para concluir o pagamento.
- **Painel (app e web):** por pessoa, Gratuito / Aguardando pagamento / Pago / Pago por fora / Isento, com "Pago por fora", "Isentar" e "Desfazer" (`marcarPagamentoAtendimento`; pagamento da Stripe não se desfaz por ali) e o **total recebido** do atendimento.
- **Sigilo:** a pessoa só consulta a própria situação (`statusPagamentoAtendimento`); ninguém do grupo vê pagamento nem e-mail de outra pessoa.
- **iPhone:** sessões ao vivo de pessoa para pessoa podem ser pagas fora do app (App Store Review Guideline 3.1.3(d)); o botão aparece também no iOS e não depende de `vendasNoApp`.
- **Fora do escopo:** reembolso (feito no painel da Stripe; a marcação no painel não muda sozinha) e repasse a outras profissionais.

### Cloud Functions (seção "ATENDIMENTOS" no fim de `functions/index.js`)
- `statusAtendimentos` (admin) — provedor em uso e se está em modo de teste.
- `criarAtendimento` / `atualizarAtendimento` (admin) — cria sala no provedor, convites por pessoa; altera horário (atualiza a sala e avisa por push), título, valor, pessoas, cancela (exclui a sala) ou conclui.
- `gerarConviteAtendimento` (admin) — novo link (o anterior deixa de valer).
- `obterConviteAtendimento` (público, por token, com limite de tentativas por IP) — dados mínimos da sessão.
- `aceitarConviteAtendimento` (autenticada) — cria o perfil (se for conta nova), vincula o convite, registra o TCLE e concede a cortesia.
- `entrarNaSala` (autenticada) — confere participação e horário (participante: 10 min antes; profissional: 30 min antes; até 30 min após o fim) e devolve o link do provedor (Daily: token por pessoa; anfitriã com token de dona). Renova a cortesia.
- `lembretesAtendimento` (a cada 5 min) — push 1 h e 10 min antes para participantes e profissional.
- `criarCheckoutAtendimento` (participante), `statusPagamentoAtendimento` (participante, só a própria situação) e `marcarPagamentoAtendimento` (profissional) — em `functions/atendimentosPagamento.js`.

### Telas
- **Painel web** › Pessoas › **Atendimentos** (`admin-web/src/Atendimentos.jsx`) e **app** › painel › Atendimentos (`AdminAtendimentosScreen.js`): próximos e passados, novo atendimento (individual/grupo), links por pessoa (copiar, WhatsApp, novo link, remover), entrar na sala como anfitriã, editar, cancelar, concluir, **anotações privadas** com aviso de sigilo, configurações. Formulários em recolhíveis.
- **Página do convite** `admin-web/atendimento.html` (`AtendimentoConvite.jsx`).
- **App da usuária:** `MeusAtendimentosScreen` (atalho no Perfil), `CartaoProximaSessao` (Home e Perfil, nas 6 h antes) e `SalaAtendimentoScreen` (WebView travada no domínio do provedor, explicação das permissões, contagem até abrir, tela ligada, "Sair da sessão"; na versão web do app abre em nova aba).
- **Painel web › Dashboard:** cartão **"Próxima sessão"** com *Entrar na sala* (`ProximaSessao` em `Atendimentos.jsx`).
- **Configurações novas** (`configuracoes/atendimentos`): `permitirChat` (padrão ligado) e `telaPacientes` (padrão desligado), no painel web e no app.
- `app.json`: permissões Android `CAMERA`, `MODIFY_AUDIO_SETTINGS` (RECORD_AUDIO já existia) e textos iOS de câmera e microfone. O plugin `expo-audio` estava com `microphonePermission: false`, o que **apagaria** a permissão de microfone no iOS — agora tem o texto.

---

## 7. Fases

| Fase | Entregas | Depende de |
|---|---|---|
| **1 · MVP (pronto, modo de teste)** | Tudo da seção 6, com Jitsi público. | Deploy (functions, regras, hosting) e um novo build do app. |
| **2 · Produção** | Chave do Daily como *secret*; TCLE revisado; CRP e nome profissional preenchidos; política de privacidade; teste ponta a ponta em Android, iPhone (Safari e app) e computador. Opcional: `geo: 'sa-east-1'` nas salas do Daily. | Donas (seção 8). |
| **3 · Completo** | ~~Pagamento da sessão pelo Stripe~~ (feito: por participante, ver "Modalidade e cobrança"); reembolso automático; sessões recorrentes; link mágico; convite e lembrete por e-mail; arquivo `.ics` para agenda; cortesia só do Acolher (`cortesia.plano`); anotações criptografadas no navegador; presença e relatório de sessões; vários profissionais. | Decisões de produto e preços. |

---

## 8. O que depende das donas

1. **Daily.co — passo a passo:**
   1. Acesse **dashboard.daily.co** e clique em **Sign up**. Use o e-mail da empresa (não o pessoal). Escolha um nome de subdomínio (ex.: `atravessia` → as salas ficam em `atravessia.daily.co`).
   2. No painel do Daily, menu **Developers** → copie a **API key** (guarde em lugar seguro; não mande por WhatsApp).
   3. Em **Settings › Privacy/DPA** (ou pelo site do Daily, "Data Processing Addendum"), aceite o **DPA** — necessário pela LGPD.
   4. Não é preciso criar salas no painel: o Atravessia cria uma sala por sessão sozinho.
   5. Quem cuida do deploy cadastra a chave no Firebase (só uma vez):
      ```
      firebase functions:secrets:set DAILY_API_KEY
      ```
      e, em `functions/index.js` (seção ATENDIMENTOS), troca `chaveDaily` para `defineSecret('DAILY_API_KEY')` e acrescenta `secrets: [DAILY_API_KEY]` em `OPCOES_ATEND` (o passo a passo está no comentário do código). Depois, `firebase deploy --only functions`.
   6. No painel do Atravessia: **Pessoas › Atendimentos › Configurações** → *Serviço de vídeo*: **Daily.co**; confira *Sala de espera*, *Chat de texto* e *Pacientes podem compartilhar a tela*; preencha **CRP** e **nome profissional**; **Salvar**. O aviso verde "Daily conectado" confirma.
   7. Faça um atendimento de teste com uma das donas como "paciente" (celular pelo app + computador pela página).
2. **CFP:** confirmar o cadastro da Carla no e-Psi e preencher CRP e nome profissional em Atendimentos › Configurações.
3. **Termo:** revisar `docs/atendimentos/tcle-modelo.md` (de preferência com advogada) e, se mudar, subir a versão nos três lugares indicados no arquivo.
4. **Política de privacidade:** incluir atendimentos online, provedores (Daily, Google/Firebase) e encarregado(a) de dados.
5. **Decidir o benefício:** dias de cortesia (padrão 60) e se libera o app inteiro ou só o Acolher.
6. **Deploy:** `firebase deploy --only firestore:rules,functions,hosting` (hosting depois do build do painel) e **novo build do app** (EAS) — a sala embutida usa `react-native-webview` e as novas permissões nativas, que só chegam com versão nova na loja.
7. **Acesso ao console:** revisar quem tem papel de Proprietário/Editor no Firebase (sigilo do prontuário).

---

## 9. Riscos e cuidados

| Risco | Mitigação |
|---|---|
| Usar o modo de teste com clientes reais | Avisos fixos no painel, no convite e na sala. Configurar o Daily antes do primeiro atendimento. |
| Jitsi público: moderadora precisa entrar com Google/GitHub; embutido cai em 5 min | Na web o teste abre em nova aba; no app, preferir que a Carla entre pelo computador durante os testes. |
| Link encaminhado a outra pessoa | Convite de uso único (vinculado à primeira conta), expira 1 dia após o fim, "Novo link" invalida o anterior; com Daily, sala de espera para a Carla admitir. |
| Câmera/microfone no WebView (Android antigo, iOS < 14.3) | Permissões pedidas antes de abrir; se falhar, a pessoa pode entrar pelo navegador com o mesmo link. |
| Acesso ao prontuário pelo console do Firebase | Restringir IAM; Fase 3 com criptografia no navegador. |
| Custos acima da cota | Volume estimado bem abaixo; acompanhar o painel do Daily. |
| Mudança das normas do CFP | Revisar o termo e este plano a cada atualização do CFP. |
| Instabilidade de internet | Sala continua aberta 30 min após o fim; termo prevê remarcação. |

---

## 10. Roteiro da sessão (linguagem simples)

### Carla (psicóloga)
1. **Agendar:** Painel › Pessoas › Atendimentos › *Novo atendimento* → data, hora, nome (e e-mail, se tiver) → *Criar atendimento*.
2. **Enviar o convite:** no cartão do atendimento, botão **WhatsApp** (mensagem pronta) ou **Copiar link**. Cada pessoa tem o seu link.
3. **No dia:** 1 hora antes e 10 minutos antes chega um aviso no celular. O de 10 minutos abre a sala com um toque.
4. **Entrar:** a partir de 30 minutos antes, clique em **Entrar na sala** no cartão **"Próxima sessão"** (início do painel) ou na agenda. No app: painel › Atendimentos › *Entrar na sala*.
5. **Na sala:** quando a paciente "bater na porta", aparece um aviso → **Admitir**. Você pode silenciar, remover alguém e, no fim, **encerrar para todos** (menu de sair › "Encerrar para todos").
6. **Depois:** *Anotações privadas* no cartão (só você lê) e, se quiser, **Marcar como concluído**.

### Paciente — primeira vez (pelo link)
1. Abre o link do WhatsApp.
2. Vê com quem e quando; nome e e-mail já estão preenchidos. **Cria uma senha**, marca **"Li e aceito"** e toca no botão. (Se já tem conta, a mesma tela só pede a senha.)
3. Se quiser, abre **"Testar câmera e microfone (opcional)"**.
4. No horário, toca **Entrar na sala** (o botão acende sozinho 10 minutos antes) e aguarda a Carla admitir.
5. Ao sair, a página convida para continuar no app com o mesmo e-mail e senha.

### Paciente — próximas sessões (pelo app)
1. Recebe o aviso "começa em 10 minutos" e toca nele **ou** toca em **Entrar** no cartão "Sua sessão começa em X min" na tela inicial.
2. Na primeira vez, o app explica e pede câmera e microfone (um toque em *Permitir*).
3. Aguarda a Carla admitir. Para sair, botão vermelho **Sair da sessão**.

Sem formulários, sem escolher nome, sem configurar nada.
