# Barbearia Cheres

Site de agendamento da Barbearia Cheres (barbeiro: André). HTML + JavaScript puro, sem build.

## Estrutura
- `barbearia-cheres-main/index.html`: site público, página de vendas + telas de agendar e Minha Conta (redesign de 12/2026).
  - `app.js`: **toda a lógica do site público** (Firebase, agendar, remarcar, cancelar, conta, lista de espera, serviços/planos
    da página, horários, JSON-LD). Era o script inline do index.html; funções chamadas por `onclick` são globais.
  - `site.js`: só visual (abertura com a logo, entradas na rolagem, números contando, topo, fotos do hero). Não depende do Firebase.
    `CheresFX.scan(el)` registra elementos montados depois (o app.js chama após renderizar serviços e planos).
  - `style.css`: **gerado** pelo Tailwind CLI a partir de `src/site.css` (`npm run build:css` na raiz) e commitado.
    Depois de mudar classes no index.html, app.js, site.js ou privacidade.html, rodar o build. O `admin.html` segue com o Tailwind do CDN.
  - Ícones: sprite SVG no topo do `<body>` (Font Awesome Free, CC BY 4.0) usado como `<svg class="ic"><use href="#i-nome"/></svg>`.
  - Telas: `#home`, `#client-section`, `#profile-section` (`showScreen`). Serviços e planos são seções da home (`goTo('servicos')`).
  - Animações só com transform/opacity; `prefers-reduced-motion` desliga tudo; a abertura roda 1x por sessão (`sessionStorage.cheresIntro`)
    e o topo + barra do celular ficam acima dela (o Agendar nunca some). Se o site.js falhar, o `<head>` mostra tudo após 4 s.
  - Espaços reservados visíveis (classe `ph`/`ph-inline`) marcam material que o André ainda vai mandar: não publicar na main com eles.
  - `privacidade.html`: aviso de privacidade (link no rodapé e no cadastro). `img/`: logo dourada, fotos WebP, ícones, imagem de
    compartilhamento 1200×630. `fonts/`: Bebas Neue e Inter hospedadas no site.
- `barbearia-cheres-main/admin.html`: painel do barbeiro (Hoje, agenda, horários, CRM, gráficos, bloqueios, administradores).
- `barbearia-cheres-main/attendance.js`: **regra única de atendido/faltou/pendente e valor pago** (`window.CheresAttendance`),
  usada pelo painel (CRM, tela Hoje) e pelo perfil do cliente. Também tem a **fidelidade** (`loyaltyStatus`).
- `barbearia-cheres-main/services.js`: **regra única de serviços, preços e planos** (`window.CheresServices`), carregada pelas
  duas páginas. Nunca escrever listas de serviços/preços fixas no HTML: usar `normalizeServices`/`normalizePlans` e `priceOf`.
- `barbearia-cheres-main/plans.js`: **regra única das assinaturas dos planos** (`window.CheresPlans`): uso do mês,
  vencimento, cobrança, mensagem do WhatsApp. Carregado pelas duas páginas.
- `barbearia-cheres-main/reports.js`: financeiro (faturamento, ticket médio, formas de pagamento) e CSV (`window.CheresReports`), só no painel.
- `barbearia-cheres-main/manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png`: "Adicionar à tela inicial" do painel
  (abre em `/admin`). `sw.js`: service worker mínimo só para notificações no Android (sem `fetch`, sem cache offline).
- `barbearia-cheres-main/schedule.js`: **regra única dos horários** (`window.CheresSchedule`), carregada pelas duas páginas.
  Nunca escrever listas de horários fixas no HTML: usar `CheresSchedule.forDate(date, settings, exceptions)`.
- `database.rules.json`: regras do Realtime Database (fonte única das regras).
- `tests/rules.test.mjs`: testes das regras no emulador. `tests/schedule.test.mjs`, `tests/attendance.test.mjs`, `tests/reports.test.mjs`, `tests/services.test.mjs` e `tests/plans.test.mjs`: testes das funções puras.
- `backups/` (fora do Git): backups do banco antes de mexer em dados existentes.
- `src/site.css` + `tailwind.config.cjs` (raiz): fonte do `style.css` do site público.

## Deploy
- Vercel publica **só a subpasta `barbearia-cheres-main/`** a cada push na `main`. Push na main = produção.
- Domínio: https://barbearia-cheres-barbearia-cheres-m.vercel.app
- Regras do banco: `firebase deploy --only database` (projeto `barbearia-cheres-ab0c0`, já definido em `.firebaserc`).
- Não mover arquivos da subpasta sem ajustar o Root Directory na Vercel.

## Firebase
- SDK compat 10.13.1 via CDN; Realtime Database + Authentication (e-mail/senha).
- A `apiKey` no HTML é pública por natureza; a segurança está nas regras.
- Nós: `appointments`, `appointmentHistory`, `cancelledAppointments`, `clients` (chave = telefone, com `uid`),
  `contacts` (clientes cadastrados pelo barbeiro), `bookedSlots` (horários ocupados, valor = uid do dono ou `'barber'`),
  `blockedDates`, `blockedTimeSlots`, `admins` (uid → e-mail), `owner` (uid do André), `adminInvites`
  (chave = e-mail com "." trocado por ","), `verifiedExempt` (clientes antigos liberados da confirmação de e-mail).
- Horário de funcionamento (leitura pública, escrita só admin, formato validado nas regras):
  - `settings/schedule/days/{0-6}` = `{ open, times: { "HHMM": true } }` (0 = domingo). Dia sem nada salvo = padrão.
  - `scheduleExceptions/{AAAA-MM-DD}` = `{ closed: true }` ou `{ times: { "HHMM": true } }`.
  - Prioridade: data especial > dia da semana salvo > padrão (ter a sáb, 09:00 a 18:00, último horário 18:00).
  - O Firebase pode devolver `days` como array; o `schedule.js` já trata.
  - Mudança de horário nunca apaga agendamentos: o painel lista os que ficam de fora e pede confirmação.
  - As regras não sabem se um horário está aberto (isso depende do `schedule.js`); `bookedSlots` aceita
    qualquer HH:00/HH:30 de 00 a 23h, e o site confere a grade antes de reservar.

- Atendimento (Fase 2), campos gravados só pelo barbeiro no próprio agendamento e levados para o histórico:
  - `attendance` (`attended` | `noshow`), `payment` (`{ method: pix|cash|card, amount }`), `price` (preço da época),
    `attendanceAt`, `remindedFor` (`"AAAA-MM-DD HH:MM"`: lembrete vale só para esse horário), `rescheduledBy: 'barber'`.
  - A limpeza diária (`cleanupPastAppointments`) move o dia encerrado para `appointmentHistory` com `status: 'pending'`
    (ou o `attendance` já marcado). Nada vira concluído sozinho.
  - Histórico antigo com `status: 'completed'` (antes de 03/11/2026) conta como atendido pelo preço da tabela.
  - Visitas e total gasto contam só atendidos (valor pago). Para "tempo sem vir", pendente também conta.
  - O cliente vê falta como "Não compareceu" e pendente como "Concluído".
  - Avisos de agendar/remarcar/cancelar: comparam leituras do banco; o que o próprio painel faz não gera aviso.
  - Gravações em registro que pode sumir (marcação, lembrete, remarcar, mudança para o histórico) usam transação
    "só se existir". Na transação, devolver `null` (não `undefined`) quando vier vazio: vazio pode ser só falta de
    cache, e `undefined` aborta sem consultar o servidor.
  - As regras recusam `appointments/$id` sem `date` e `time`, mesmo do admin (um registro órfão travava o painel).

- Gestão (Fase 4A):
  - `clientNotes/{telefone}` = `{ notes, birthday: "MM-DD", updatedAt }` — só admin (anotações na ficha e na tela Hoje).
  - `expenses/{AAAA-MM}/{id}` = `{ label, amount, date: "AAAA-MM-DD" (dentro do mês da chave), createdAt }` — só admin.
    Despesas antigas sem `date` usam o dia local de `createdAt` (`CheresReports.expenseDate`).
  - Aba Financeiro (a Visão Geral foi incorporada nela): filtro de período (Hoje, Ontem, semanas, meses, De/Até) que vale
    para cartões, despesas, lucro e gráficos. Só atendidos, pelo valor pago (histórico antigo pela tabela, forma "não informada").
    "Próximos agendamentos" e "Próximos 7 dias" olham para frente e não dependem do filtro.
  - Fidelidade: `settings/loyalty` = `{ every: 7, since: "2026-11-03" }` (público lê). Conta cortes atendidos
    (serviço com "Corte" no nome) desde `since`. `loyalty/{telefone}/redeemed/{id}` = `{ date, at }`: admin grava, cliente lê o dele.
  - Lista de espera: `waitlist/{data}/{telefone}` = `{ name, uid, createdAt, notifiedAt? }`. O cliente (e-mail confirmado)
    entra/sai só da própria vaga; `notifiedAt` só admin. Dias passados são apagados pelo painel (dado temporário).

- Serviços e planos (Fase 3), aba "Serviços" do painel (público lê, só admin grava, formato validado nas regras):
  - `settings/services/{id}` = `{ name, price, category: individual|combo, order, active }`.
  - `settings/plans/{id}` = `{ name, price, perks: [até 6 textos], featured, order, active }`.
  - Sem nada salvo valem as listas padrão do `services.js` (as de antes da Fase 3).
  - O agendamento guarda só o **nome** do serviço. Por isso o nome de um serviço salvo é fixo no editor; para "renomear",
    cria-se outro e desativa-se o antigo ("No site" desmarcado). Serviço nunca é excluído, só desativado.
  - Preço de um registro (`CheresServices.priceOf`): `price` gravado > tabela antiga (registros até 03/11/2026) >
    tabela atual pelo nome (inclui desativados) > tabela antiga > 0. O `price` é gravado ao marcar Atendido e quando
    o dia fecha (`moveToHistory`); agendamento futuro segue o preço atual até o dia.
  - O editor trabalha num rascunho e grava a lista inteira com `set`; se o banco mudar com rascunho aberto, avisa.
  - Plano também tem `uses` (cortes por mês) e `services` (nomes dos serviços pagos pelo plano).

- Assinantes (Fase 4B). Regras do dono: ciclo = mês do calendário com vencimento num dia fixo (1–28); cortes não
  acumulam; corte pago pelo plano não conta na fidelidade; o cliente vê o próprio plano em Minha Conta (só leitura).
  - `subscriptions/{telefone}` = `{ planId, planName, price, uses, services, dueDay, startDate, billFrom: "AAAA-MM",
    status: active|paused|cancelled, statusAt, createdAt, owed?: { "AAAA-MM": true } }`. Nome, preço, usos e serviços
    são copiados do plano na adesão (mudar o plano não muda quem já assina). Admin grava; cliente lê só o dele.
  - `subscriptionPayments/{telefone}/{AAAA-MM}` = `{ amount, method: pix|cash|card, paidAt, recordedAt }` (mesmo acesso).
  - Corte pelo plano = atendimento com `payment: { method: 'plan', amount: 0 }`. Uso do mês conta esses registros
    desde o `startDate` da assinatura atual.
  - Cobrança (`CheresPlans.billing`): meses de `billFrom` até o atual + `owed`. Pausar/cancelar grava em `owed` o que
    já venceu sem pagar; retomar muda `billFrom` para o mês da retomada (meses pausados não são cobrados); reassinar
    leva o `owed` junto. No primeiro mês, o vencimento nunca é antes do início/retomada.
  - Financeiro: mensalidades entram no faturamento na data do pagamento (linha "Mensalidades dos planos"); não entram
    no ticket médio nem no "serviço mais vendido". O CSV de atendimentos não traz mensalidades.

## Regras de segurança (não quebrar)
- Visitante lê só `bookedSlots`, `blockedDates`, `blockedTimeSlots`, `settings` e `scheduleExceptions`.
- `settings/$other` é recusado: ao criar um nó novo em `settings`, acrescentar a regra dele (já existem `schedule`, `loyalty`, `services`, `plans`).
- Cliente lê/escreve só os próprios dados, via query `orderByChild('phoneKey').equalTo(...)`.
- Agendar/remarcar exige e-mail confirmado ou estar em `verifiedExempt`. Cancelar não exige.
- Admin tem permissão **por nó**, não na raiz: no RTDB uma permissão dada na raiz não pode ser revogada abaixo,
  e isso protege o `owner` (André), que ninguém pode remover.
- Novos admins só por convite no painel; o convidado precisa confirmar o e-mail. `owner` e `verifiedExempt`
  só são gravados pelo Firebase CLI.
- Ao mudar regras: rodar `npm test` antes de publicar. Ao publicar regras + código juntos, gravar os dados
  necessários antes, publicar regras e fazer o push logo em seguida.

## Testes
- `npm test` na raiz: roda `test:schedule` (só Node) e `test:rules` (sobe o emulador do Database). Precisa de Java 21:
  `JAVA_HOME` = `C:\Program Files\Eclipse Adoptium\jdk-21*` (o Java 8 da máquina não serve).
- A Vercel não roda build: o único passo de build é local (`npm run build:css`) e o resultado vai no commit.
- Para as páginas não há lint; `node --check` no app.js/site.js e testar no navegador (360 px e computador).
- Lighthouse (12/2026, nesta máquina, modo simulado): site novo 63–72 em Desempenho contra 38–43 do antigo; 88 com CPU 4× real.
  O que mais pesa agora é o Firebase compat (3 scripts) e o iframe de login do Google. Acessibilidade, SEO e boas práticas: 100.

## Pendências conhecidas
- Telefone do cliente não é verificado (o dono escolheu confirmar só o e-mail): uma conta nova com o telefone
  de um cliente sem conta enxerga o histórico dele.
- Serviços não têm duração no banco (os cartões mostram só nome e preço).
- Planos: a página calcula "compensa a partir do Nº corte" (ilimitado) ou "economize R$ X" (com limite) contra o serviço avulso mais
  caro que o plano cobre. O botão "Quero este plano" abre o WhatsApp (a assinatura é feita pelo André no painel).
- Ideias de evolução em `../adnre.txt` (duração dos serviços ocupando mais de um horário, lembretes, fidelidade etc.).
