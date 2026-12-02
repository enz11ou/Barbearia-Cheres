// ============ FIREBASE CONFIG ✅ CREDENCIAIS REAIS ============
const firebaseConfig = {
    apiKey: "AIzaSyAxCHl2NtwXEKlUfW0FZUVuN8BJMJuzuSY",
    authDomain: "barbearia-cheres-ab0c0.firebaseapp.com",
    databaseURL: "https://barbearia-cheres-ab0c0-default-rtdb.firebaseio.com",
    projectId: "barbearia-cheres-ab0c0",
    storageBucket: "barbearia-cheres-ab0c0.firebasestorage.app",
    messagingSenderId: "79579054508",
    appId: "1:79579054508:web:755d6d39037e2a9a22ba09"
};

firebase.initializeApp(firebaseConfig);
const db = firebase.database();
const auth = firebase.auth();
auth.languageCode = 'pt-BR';
const appointmentsRef = db.ref('appointments');
const blockedDatesRef = db.ref('blockedDates');
const blockedTimeSlotsRef = db.ref('blockedTimeSlots');
const historyRef = db.ref('appointmentHistory');
const bookedSlotsRef = db.ref('bookedSlots');
const scheduleRef = db.ref('settings/schedule');
const scheduleExceptionsRef = db.ref('scheduleExceptions');
const loyaltySettingsRef = db.ref('settings/loyalty');
let loyaltyCfg = null;        // settings/loyalty (null = 7 cortes, desde 03/11/2026)
let myRedeemedCount = 0;      // brindes de fidelidade já usados pelo cliente logado
let mySub = null, mySubPays = {};   // assinatura do plano e mensalidades do cliente logado (só leitura)
const myWaitlist = {};        // data -> true/false (se o cliente está na lista de espera do dia)

// ============ DATA STRUCTURES ============
let scheduleSettings = null;   // semana padrão salva pelo barbeiro (null = padrão do schedule.js)
let scheduleExceptions = {};   // datas especiais a partir de hoje
// Só mostra a grade depois de ler o horário (ou de a leitura falhar, caindo no padrão).
const scheduleReady = { settings: false, exceptions: false };
const scheduleLoaded = () => scheduleReady.settings && scheduleReady.exceptions;
let bookedSlots = {};   // só horários ocupados (sem dados pessoais)
let myAppointments = [];
let myHistory = [];
let myCancelled = [];
let blockedDates = [];
let blockedTimeSlots = [];

// Serviços e planos (settings/services e settings/plans). Começa com a lista padrão (usada só até a leitura do banco).
let services = CheresServices.normalizeServices(null);
let plans = CheresServices.normalizePlans(null);
// Preço de tabela de um registro (gravado > tabela antiga até 03/11/2026 > tabela atual).
const servicePrices = rec => CheresServices.priceOf(rec, services);

// ============ HORÁRIOS OCUPADOS (PÚBLICO, SEM DADOS PESSOAIS) ============
function slotKey(date, time) {
    return `${date}_${time.replace(':', '')}`;
}

// ============ FIREBASE LISTENERS ============
// Redesenha as grades abertas (agendar e remarcar) quando o horário de funcionamento muda.
function refreshSlotGrids() {
    const dateVal = document.getElementById('bookingDate').value;
    if (dateVal) generateTimeSlots(dateVal);
    if (rescheduleTarget) renderRescheduleSlots();
}

function updateOpenDaysText() {
    const label = document.getElementById('openDaysLabel');
    if (label) label.textContent = CheresSchedule.describeOpenDays(scheduleSettings);
}

loyaltySettingsRef.on('value', snap => { loyaltyCfg = snap.val(); renderLoyaltyEvery(); renderProfile(); }, () => {});

// ============ SERVIÇOS E PLANOS ============
// Os cartões da página só aparecem depois da primeira leitura do banco (a lista padrão do services.js
// tem preços antigos e não deve piscar na tela). Se a leitura falhar, vale a lista padrão.
let servicesLoaded = false, plansLoaded = false;

// Preço grande dos cartões: "R$ 40" (ou "R$ 42,50"), contando do zero quando aparece na tela.
// O valor real fica sempre no texto para leitor de tela e Google; só a cópia visível é animada.
function bigPrice(n, cls) {
    if (!(n > 0)) return `<p class="price ${cls}">Consulte</p>`;
    const int = Number.isInteger(n);
    const text = int ? `R$ ${n}` : formatMoney(n);
    return `<p class="price ${cls}"><span aria-hidden="true" data-count="${n}" data-prefix="R$ " data-decimals="${int ? 0 : 2}">${text}</span><span class="sr-only">${text}</span></p>`;
}

function skeletonCards(n) {
    return Array.from({ length: n }, () => '<div class="card h-44 opacity-40" aria-hidden="true"></div>').join('');
}

function serviceCard(s, i) {
    return `<div class="card card-hover p-4 sm:p-6 flex flex-col" data-reveal style="--d:${i % 3}">
        <h4 class="font-display text-2xl sm:text-3xl leading-none">${escapeHtml(s.name)}</h4>
        ${bigPrice(s.price, 'text-5xl sm:text-6xl gold-fill mt-3 mb-5 sm:mb-6')}
        <button type="button" data-service="${escapeHtml(s.name)}" onclick="rebook(this.dataset.service)" class="btn btn-ghost btn-sm mt-auto sm:self-start whitespace-nowrap !px-3 sm:!px-4" aria-label="Agendar ${escapeHtml(s.name)}">
            Agendar<span class="hidden sm:inline">&nbsp;este</span> <svg class="ic" aria-hidden="true"><use href="#i-arrow-right"/></svg>
        </button>
    </div>`;
}

function renderServices() {
    const list = CheresServices.active(services);
    [['individual', 'servicesIndividual'], ['combo', 'servicesCombo']].forEach(([cat, id]) => {
        const items = list.filter(s => s.category === cat);
        const box = document.getElementById(id);
        box.innerHTML = servicesLoaded ? items.map(serviceCard).join('') : skeletonCards(3);
        document.getElementById(id + 'Block').classList.toggle('hidden', servicesLoaded && !items.length);
        if (window.CheresFX) CheresFX.scan(box);
    });
    // Seletor do agendamento: mantém a escolha se o serviço continuar ativo.
    const sel = document.getElementById('service');
    const chosen = sel.value;
    sel.innerHTML = '<option value="">Selecione o serviço</option>' + list
        .map(s => `<option value="${escapeHtml(s.name)}">${escapeHtml(s.name)} - ${formatMoney(s.price)}</option>`).join('');
    if (list.some(s => s.name === chosen)) sel.value = chosen;
}

// Quanto o plano vale a pena, comparando com o serviço avulso mais caro que ele cobre (calculado, nunca fixo).
// Plano com limite de cortes: "Economize R$ X por mês". Plano ilimitado: a partir de qual visita compensa.
// Devolve texto puro (quem insere no HTML escapa).
function planValueText(p) {
    if (!servicesLoaded) return '';
    const act = CheresServices.active(services);
    const covered = act.filter(s => p.services.includes(s.name));
    // Só compara com o Corte quando o plano não lista serviços; serviços listados mas desativados = sem comparação.
    const pool = p.services.length ? covered : act.filter(s => s.name === 'Corte');
    if (!pool.length) return '';
    const base = pool.reduce((a, b) => (b.price > a.price ? b : a));
    if (!(base.price > 0)) return '';
    const unlimited = p.uses >= 31;
    if (!unlimited) {
        const save = Math.round((p.uses * base.price - p.price) * 100) / 100;
        return save > 0 ? `Economize ${formatMoney(save).replace(',00', '')} por mês em relação ao ${base.name.toLowerCase()} avulso` : '';
    }
    const n = Math.floor(p.price / base.price) + 1;
    const corte = /^corte$/i.test(base.name);
    return `Compensa a partir ${corte ? `do ${n}º corte` : `da ${n}ª visita`} no mês (${base.name.toLowerCase()} avulso: ${formatMoney(base.price).replace(',00', '')})`;
}

function planWhatsApp(name) {
    const text = `Olá, André! Vim pelo site da Barbearia Cheres e quero assinar o ${name}. Como faço?`;
    return `https://wa.me/${BARBER_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

function renderPlans() {
    const grid = document.getElementById('plansGrid');
    if (!plansLoaded) { grid.innerHTML = skeletonCards(2); return; }
    grid.removeAttribute('aria-busy');
    const list = CheresServices.active(plans);
    grid.innerHTML = list.map((p, i) => {
        const value = planValueText(p);
        return `
        <div class="card card-hover ${p.featured ? 'card-featured' : ''} p-7 sm:p-8 flex flex-col" data-reveal style="--d:${i}">
            ${p.featured ? '<div><span class="badge-gold">Mais popular</span></div>' : '<div class="hidden md:block h-[26px]"></div>'}
            <h3 class="text-4xl mt-3">${escapeHtml(p.name)}</h3>
            <div class="flex items-end gap-2 mt-4">${bigPrice(p.price, 'text-7xl gold-fill')}<span class="text-muted mb-2">/mês</span></div>
            ${value ? `<p class="mt-3 text-sm font-semibold text-amber-300">${escapeHtml(value)}</p>` : ''}
            ${p.perks.length ? `<ul class="mt-6 space-y-3 text-bone/90">${p.perks.map(x => `<li class="flex items-start gap-3"><svg class="ic text-gold mt-1" aria-hidden="true"><use href="#i-check"/></svg> ${escapeHtml(x)}</li>`).join('')}</ul>` : ''}
            <div class="mt-auto pt-8"><a href="${planWhatsApp(p.name)}" target="_blank" rel="noopener" class="btn ${p.featured ? 'btn-gold' : 'btn-ghost'} w-full">Quero este plano</a></div>
        </div>`;
    }).join('');
    document.getElementById('plansEmpty').classList.toggle('hidden', list.length > 0);
    if (window.CheresFX) CheresFX.scan(grid);
}

db.ref('settings/services').on('value', snap => {
    services = CheresServices.normalizeServices(snap.val());
    servicesLoaded = true;
    renderServices();
    renderPlans();   // a economia dos planos depende dos preços dos serviços
    renderProfile();
    updateBusinessData();
}, () => { servicesLoaded = true; renderServices(); renderPlans(); });
db.ref('settings/plans').on('value', snap => {
    plans = CheresServices.normalizePlans(snap.val());
    plansLoaded = true;
    renderPlans();
}, () => { plansLoaded = true; renderPlans(); });

// Fidelidade: "a cada N cortes" nos textos da página.
function renderLoyaltyEvery() {
    const every = loyaltyCfg && Number.isInteger(loyaltyCfg.every) && loyaltyCfg.every > 0 ? loyaltyCfg.every : 7;
    document.querySelectorAll('.js-loyalty-every').forEach(el => { el.textContent = every; });
}

// ============ HORÁRIOS NA PÁGINA E DADOS PARA O GOOGLE ============
// Seg a Dom com primeiro e último horário de agendamento, direto do settings/schedule.
function weekHours() {
    return [1, 2, 3, 4, 5, 6, 0].map(dow => {
        const d = CheresSchedule.weekday(scheduleSettings, dow);
        return { dow, open: d.open, first: d.times[0], last: d.times[d.times.length - 1] };
    });
}

function renderHours() {
    const days = weekHours();
    const list = document.getElementById('hoursList');
    if (list) list.innerHTML = days.map(d => `
        <div class="flex justify-between gap-4 py-2.5">
            <dt class="font-display text-xl tracking-wide">${CheresSchedule.DAY_NAMES[d.dow]}</dt>
            <dd class="font-display text-xl ${d.open ? 'text-gold' : 'text-muted'}">${d.open ? `${d.first} – ${d.last}` : 'Fechado'}</dd>
        </div>`).join('');
    renderTodayHours();
    const foot = document.getElementById('footerHours');
    if (foot) {
        const hours = CheresSchedule.describeHours(scheduleSettings);
        foot.textContent = `${CheresSchedule.describeOpenDays(scheduleSettings)}${hours ? ', ' + hours : ''}`;
    }
    updateBusinessData();
}

// "18:00" -> "18:30" (o último horário de agendamento termina meia hora depois).
function plusSlot(t) {
    const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + CheresSchedule.SLOT_MINUTES;
    return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// Topo: horário de hoje (data especial > dia da semana > padrão, igual à grade de agendar).
function renderTodayHours() {
    const box = document.getElementById('todayHours'), text = document.getElementById('todayHoursText');
    if (!box || !text || !scheduleLoaded()) return;
    const day = CheresSchedule.forDate(localISODate(), scheduleSettings, scheduleExceptions);
    const blocked = blockedDates.some(item => item.date === localISODate());
    const open = day.open && !blocked;
    text.textContent = open ? `${day.times[0]} – ${day.times[day.times.length - 1]}` : 'Fechado';
    text.className = `block font-display text-xl tracking-wide mt-1 ${open ? 'text-gold' : 'text-muted'}`;
    box.classList.remove('invisible');
}

// Atualiza o bloco HairSalon (horário e faixa de preço) com os dados do banco.
function updateBusinessData() {
    const el = document.getElementById('ldBusiness');
    if (!el) return;
    try {
        const data = JSON.parse(el.textContent);
        const codes = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
        if (scheduleReady.settings) {
            data.openingHoursSpecification = weekHours().filter(d => d.open).map(d => ({
                '@type': 'OpeningHoursSpecification',
                dayOfWeek: 'https://schema.org/' + ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][d.dow],
                opens: d.first,
                closes: plusSlot(d.last)
            }));
            data.openingHours = weekHours().filter(d => d.open).map(d => `${codes[d.dow]} ${d.first}-${d.last}`);
        }
        if (servicesLoaded) {
            const prices = CheresServices.active(services).map(s => s.price).filter(n => n > 0);
            const brl = n => formatMoney(n).replace(',00', '');
            if (prices.length) data.priceRange = `${brl(Math.min(...prices))} – ${brl(Math.max(...prices))}`;
        }
        el.textContent = JSON.stringify(data);
    } catch (e) {}
}

scheduleRef.on('value', snapshot => {
    scheduleSettings = snapshot.val();
    scheduleReady.settings = true;
    updateOpenDaysText();
    renderHours();
    refreshSlotGrids();
}, () => { scheduleReady.settings = true; renderHours(); refreshSlotGrids(); });

scheduleExceptionsRef.orderByKey().startAt(localISODate()).on('value', snapshot => {
    scheduleExceptions = snapshot.val() || {};
    scheduleReady.exceptions = true;
    renderTodayHours();
    refreshSlotGrids();
}, () => { scheduleReady.exceptions = true; renderTodayHours(); refreshSlotGrids(); });

bookedSlotsRef.on('value', snapshot => {
    bookedSlots = snapshot.val() || {};
    const dateVal = document.getElementById('bookingDate').value;
    if (dateVal) generateTimeSlots(dateVal);
});

blockedDatesRef.on('value', snapshot => {
    blockedDates = [];
    snapshot.forEach(child => {
        blockedDates.push({ key: child.key, date: child.val() });
    });
    renderTodayHours();
    const dateVal = document.getElementById('bookingDate').value;
    if (dateVal) generateTimeSlots(dateVal);
});

blockedTimeSlotsRef.on('value', snapshot => {
    blockedTimeSlots = [];
    snapshot.forEach(child => {
        blockedTimeSlots.push({ key: child.key, ...child.val() });
    });
    const dateVal = document.getElementById('bookingDate').value;
    if (dateVal) generateTimeSlots(dateVal);
});

// ============ TIME SLOTS ============
function isTimePast(date, time) {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
    if (date !== today) return date < today;
    const [h, m] = time.split(':').map(Number);
    const slotDate = new Date();
    slotDate.setHours(h, m, 0, 0);
    return now >= slotDate;
}

// Calcula o estado de cada horário de um dia (usado na tela de agendar e na de remarcar).
function getDaySlots(date) {
    const result = { closedMessage: '', slots: [] };
    if (!date) return result;
    if (!scheduleLoaded()) {
        result.loading = true;
        result.closedMessage = '<svg class="ic animate-spin mr-2" aria-hidden="true"><use href="#i-spinner"/></svg>Carregando horários…';
        return result;
    }

    const day = CheresSchedule.forDate(date, scheduleSettings, scheduleExceptions);
    if (!day.open) {
        result.closedMessage = day.source === 'exception'
            ? '<svg class="ic mr-2" aria-hidden="true"><use href="#i-calendar-xmark"/></svg>A barbearia não atende nesta data'
            : `<svg class="ic mr-2" aria-hidden="true"><use href="#i-ban"/></svg>Fechado neste dia da semana. Atendemos: ${escapeHtml(CheresSchedule.describeOpenDays(scheduleSettings))}`;
        return result;
    }
    if (blockedDates.some(item => item.date === date)) {
        result.closedMessage = '<svg class="ic mr-2" aria-hidden="true"><use href="#i-calendar-xmark"/></svg>Data bloqueada pelo barbeiro';
        return result;
    }

    result.slots = day.times.map(time => {
        const blockedSlot = blockedTimeSlots.find(s => s.date === date && s.time === time);
        let state = 'free';
        if (isTimePast(date, time)) state = 'past';
        else if (blockedSlot) state = 'blocked';
        else if (bookedSlots[slotKey(date, time)]) state = 'booked';
        return { time, state, reason: blockedSlot ? (blockedSlot.reason || 'Bloqueado') : '' };
    });
    return result;
}

// Confere de novo na hora de gravar (o barbeiro pode ter mudado o horário com a tela aberta).
function isSlotFree(date, time) {
    return getDaySlots(date).slots.some(s => s.time === time && s.state === 'free');
}

function renderSlotButtons(container, date, onPick) {
    container.innerHTML = '';
    if (!date) return;
    const day = getDaySlots(date);
    if (day.closedMessage) {
        container.innerHTML = `<p class="col-span-full text-center ${day.loading ? 'text-zinc-400' : 'text-red-400'} py-4">${day.closedMessage}</p>`;
        return;
    }
    day.slots.forEach(({ time, state, reason }) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'slot-btn w-full py-3.5 text-sm font-medium rounded-2xl border transition-all';
        if (state === 'past') {
            btn.className += ' past-time border-zinc-700';
            btn.textContent = time;
            btn.title = 'Horário passado';
        } else if (state === 'blocked') {
            btn.className += ' blocked border-red-800';
            btn.innerHTML = `${time}<br><span style="font-size:10px;opacity:0.8">${escapeHtml(reason)}</span>`;
            btn.title = `Bloqueado: ${reason}`;
        } else if (state === 'booked') {
            btn.className += ' booked border-zinc-700';
            btn.textContent = time;
            btn.title = 'Horário ocupado';
        } else {
            btn.className += ' border-amber-600 hover:bg-amber-500 hover:text-black';
            btn.textContent = time;
            btn.onclick = () => onPick(time, btn);
        }
        container.appendChild(btn);
    });
}

function generateTimeSlots(date) {
    renderSlotButtons(document.getElementById('timeSlots'), date, (time, btn) => selectTime(time, btn));
    renderWaitlistBox(date);
}

// ============ LISTA DE ESPERA ============
// Dia lotado = aberto, com horários ainda por vir, mas nenhum livre.
// Só conta como lotado se há horários ocupados por clientes (dia todo bloqueado pelo barbeiro não é "lotado").
function isDayFull(date) {
    const day = getDaySlots(date);
    if (day.closedMessage || !day.slots.length) return false;
    const upcoming = day.slots.filter(s => s.state !== 'past');
    return upcoming.some(s => s.state === 'booked') && !upcoming.some(s => s.state === 'free');
}

// Acompanha em tempo real a vaga do cliente na lista de espera do dia escolhido.
let waitlistWatch = null;
function watchMyWaitlist(date) {
    const key = currentClient ? `${date}/${currentClient.phoneKey}` : null;
    if (waitlistWatch && waitlistWatch.key === key) return;
    if (waitlistWatch) waitlistWatch.ref.off('value', waitlistWatch.cb);
    waitlistWatch = null;
    if (!key) return;
    const ref = db.ref(`waitlist/${key}`);
    const cb = snap => {
        myWaitlist[date] = snap.exists();
        if (document.getElementById('bookingDate').value === date) renderWaitlistBox(date);
    };
    ref.on('value', cb, () => { myWaitlist[date] = false; });
    waitlistWatch = { key, ref, cb };
}

function renderWaitlistBox(date) {
    const box = document.getElementById('waitlistBox');
    if (!box) return;
    if (!date || !currentClient || !isDayFull(date)) { box.classList.add('hidden'); return; }
    box.classList.remove('hidden');
    watchMyWaitlist(date);
    if (myWaitlist[date] === undefined) {
        box.innerHTML = '<p class="text-sm text-zinc-400">Verificando a lista de espera…</p>';
        return;
    }
    const inList = myWaitlist[date];
    box.innerHTML = inList
        ? `<p class="font-semibold text-amber-400"><svg class="ic mr-2" aria-hidden="true"><use href="#i-hourglass-half"/></svg>Você está na lista de espera de ${escapeHtml(formatBR(date))}</p>
           <p class="text-sm text-zinc-400 mt-1">Se abrir um horário, o André te chama no WhatsApp.</p>
           <button type="button" id="waitlistBtn" class="mt-3 text-sm text-zinc-300 hover:text-white underline">Sair da lista de espera</button>`
        : `<p class="font-semibold"><svg class="ic mr-2 text-amber-500" aria-hidden="true"><use href="#i-calendar-xmark"/></svg>Este dia está lotado</p>
           <p class="text-sm text-zinc-400 mt-1">Entre na lista de espera: se alguém cancelar, o André te avisa no WhatsApp.</p>
           <button type="button" id="waitlistBtn" class="mt-3 bg-amber-500 hover:bg-amber-600 text-black px-5 py-2.5 rounded-xl font-bold text-sm transition">Entrar na lista de espera</button>`;
    document.getElementById('waitlistBtn').onclick = () => toggleWaitlist(date, !inList);
}

async function toggleWaitlist(date, join) {
    if (!currentClient) { openAccountModal('client'); return; }
    if (join && !requireVerified()) return;
    const ref = db.ref(`waitlist/${date}/${currentClient.phoneKey}`);
    try {
        if (join) await ref.set({ name: currentClient.name, uid: currentClient.uid, createdAt: new Date().toISOString() });
        else await ref.remove();
        myWaitlist[date] = join;
        renderWaitlistBox(date);
    } catch (e) {
        console.error('Lista de espera:', e);
        alert('Não foi possível atualizar a lista de espera. Tente de novo.');
    }
}

function selectTime(time, element) {
    const name = document.getElementById('clientName').value.trim();
    const phone = document.getElementById('clientPhone').value.trim();
    const service = document.getElementById('service').value;
    const date = document.getElementById('bookingDate').value;

    if (!name || !phone || !service || !date) {
        alert('❌ Preencha todos os campos antes de escolher o horário.');
        return;
    }

    document.querySelectorAll('#timeSlots button').forEach(b => {
        if (!b.classList.contains('booked') && !b.classList.contains('blocked') && !b.classList.contains('past-time')) {
            b.classList.remove('bg-amber-500', 'text-black');
            b.classList.add('border-amber-600');
        }
    });

    element.classList.remove('border-amber-600');
    element.classList.add('bg-amber-500', 'text-black');

    if (confirm(`Confirmar agendamento para ${time}?`)) {
        saveAppointment(name, phone, service, date, time);
    }
}

function saveAppointment(name, phone, service, date, time) {
    if (!currentClient) {
        alert('❌ Para agendar, entre na sua conta.');
        openAccountModal('client');
        return;
    }
    if (!requireVerified()) return;
    name = currentClient.name;
    phone = formatPhone(currentClient.phoneKey);
    const key = slotKey(date, time);
    if (!isSlotFree(date, time)) {
        alert('Este horário não está disponível!');
        generateTimeSlots(date);
        return;
    }
    const slotRef = bookedSlotsRef.child(key);
    // Reserva o horário de forma atômica: se outro cliente pegou no mesmo instante, a reserva falha.
    // O valor guardado é o uid do cliente, para que só ele (ou o barbeiro) possa liberar o horário.
    slotRef.transaction(current => (current ? undefined : currentClient.uid)).then(result => {
        if (!result.committed) {
            alert('Este horário acabou de ser ocupado por outro cliente. Escolha outro.');
            generateTimeSlots(date);
            return;
        }
        return appointmentsRef.push({
            name, phone, phoneKey: currentClient.phoneKey, service, date, time,
            status: 'active', email: currentClient.email
        }).then(() => {
            if (myWaitlist[date]) {
                db.ref(`waitlist/${date}/${currentClient.phoneKey}`).remove().catch(() => {});
                myWaitlist[date] = false;
            }
            alert(`✅ Agendamento confirmado!\n\nNome: ${name}\nServiço: ${service}\nData: ${date}\nHorário: ${time}\n\nPara avisar o André, toque em "Confirmar no WhatsApp" em Minha Conta.`);
            document.getElementById('bookingForm').reset();
            document.getElementById('bookingDate').value = date;
            prefillClientForm();
            generateTimeSlots(date);
        }).catch(err => {
            slotRef.remove();
            alert('Erro ao salvar: ' + err.message);
        });
    }).catch(err => alert('Erro ao salvar: ' + err.message));
}

// ============ CONTA DO CLIENTE (CADASTRO, LOGIN E PERFIL) ============
const clientsRef = db.ref('clients');
const cancelledRef = db.ref('cancelledAppointments');
const CANCEL_MIN_HOURS = 0; // antecedência mínima (em horas) para o cliente cancelar ou remarcar; 0 = até a hora do horário
let currentClient = null;
let subscribedKey = null;
let clientSubs = [];
let pendingAfterLogin = null;
let loginFails = 0;
let loginLockedUntil = 0;
let authBusy = false;   // evita que o monitor de login interfira enquanto cadastro/login/recuperação estão em andamento

function normalizePhone(p) {
    let d = String(p || '').replace(/\D/g, '');
    if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
    return d;
}

function formatPhone(d) {
    if (d.length === 11) return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`;
    if (d.length === 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`;
    return d;
}

function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

function formatBR(date) {
    const [y, m, d] = date.split('-');
    const wd = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'][new Date(date + 'T00:00:00').getDay()];
    return `${wd}, ${d}/${m}/${y}`;
}

function formatMoney(n) {
    return 'R$ ' + Number(n).toFixed(2).replace('.', ',');
}

function openAccountModal(target) {
    pendingAfterLogin = target || null;
    document.getElementById('accountModal').classList.remove('hidden');
}

function closeAccountModal() {
    document.getElementById('accountModal').classList.add('hidden');
}

function accountButtonClick() {
    if (currentClient) showSection('profile');
    else openAccountModal('profile');
}

function goAfterLogin() {
    const target = pendingAfterLogin || 'profile';
    pendingAfterLogin = null;
    closeAccountModal();
    showSection(target);
}

function switchAccountTab(tab) {
    const forms = { login: 'accLoginForm', register: 'accRegisterForm', forgot: 'accForgotForm' };
    Object.entries(forms).forEach(([name, id]) => {
        document.getElementById(id).classList.toggle('hidden', name !== tab);
    });
    const on = 'flex-1 py-2.5 rounded-xl font-semibold text-sm bg-amber-500 text-black';
    const off = 'flex-1 py-2.5 rounded-xl font-semibold text-sm bg-coal-3 text-white border border-white/15';
    document.getElementById('accTabLogin').className = tab === 'login' ? on : off;
    document.getElementById('accTabRegister').className = tab === 'register' ? on : off;
}

// Busca do Firebase só os agendamentos/histórico/cancelamentos do cliente logado (consulta por telefone).
function syncClientSubscriptions() {
    const key = currentClient ? currentClient.phoneKey : null;
    if (key === subscribedKey) return;
    clientSubs.forEach(s => s.q.off('value', s.cb));
    clientSubs = [];
    myAppointments = [];
    myHistory = [];
    myCancelled = [];
    myRedeemedCount = 0;
    mySub = null; mySubPays = {};
    Object.keys(myWaitlist).forEach(k => delete myWaitlist[k]);
    subscribedKey = key;
    if (!key) return;
    [
        [appointmentsRef, list => { myAppointments = list; }],
        [historyRef, list => { myHistory = list; }],
        [cancelledRef, list => { myCancelled = list; }]
    ].forEach(([ref, assign]) => {
        const q = ref.orderByChild('phoneKey').equalTo(key);
        const cb = snap => {
            const list = [];
            snap.forEach(child => { list.push({ key: child.key, ...child.val() }); });
            assign(list);
            renderProfile();
        };
        q.on('value', cb);
        clientSubs.push({ q, cb });
    });
    const loyaltyQ = db.ref(`loyalty/${key}/redeemed`);
    const loyaltyCb = snap => { myRedeemedCount = snap.numChildren(); renderProfile(); };
    loyaltyQ.on('value', loyaltyCb, () => {});
    clientSubs.push({ q: loyaltyQ, cb: loyaltyCb });
    [[`subscriptions/${key}`, snap => { mySub = CheresPlans.normalizeSubscription(snap.val()); }],
     [`subscriptionPayments/${key}`, snap => { mySubPays = snap.val() || {}; }]].forEach(([path, assign]) => {
        const q = db.ref(path);
        const cb = snap => { assign(snap); renderProfile(); };
        q.on('value', cb, () => {});
        clientSubs.push({ q, cb });
    });
}

// "Meu plano" na Minha Conta: cortes usados no mês e situação da mensalidade (o cliente só lê).
function renderMyPlan() {
    const box = document.getElementById('profPlan');
    const sb = mySub;
    box.classList.toggle('hidden', !sb || sb.status === 'cancelled');
    if (!sb || sb.status === 'cancelled') return;
    const $ = id => document.getElementById(id);
    const today = localISODate(), month = CheresPlans.monthOf(today);
    const active = sb.status === 'active';
    $('profPlanName').textContent = sb.planName;
    $('profPlanStatus').textContent = active ? 'Ativo' : 'Pausado';
    $('profPlanStatus').className = `text-xs font-semibold px-2.5 py-1 rounded-full ${active ? 'bg-emerald-900/60 text-emerald-300' : 'bg-zinc-700 text-zinc-200'}`;
    $('profPlanUse').classList.toggle('hidden', !active);
    if (!active) {
        const owed = CheresPlans.billing(sb, mySubPays, today).late;
        $('profPlanText').textContent = 'Seu plano está pausado. Fale com o André para retomar.' + (owed ? ` Há ${owed === 1 ? '1 mensalidade' : owed + ' mensalidades'} em aberto.` : '');
        return;
    }
    const used = CheresPlans.usedInMonth([...myAppointments, ...myHistory], month, null, sb.startDate);
    const left = Math.max(0, sb.uses - used);
    $('profPlanMonth').textContent = `Cortes do plano em ${CheresPlans.monthLabel(month)}`;
    $('profPlanCount').textContent = `${used} de ${sb.uses}`;
    $('profPlanFill').style.width = `${Math.min(100, Math.round((used / sb.uses) * 100))}%`;
    $('profPlanBar').setAttribute('aria-valuemax', String(sb.uses));
    $('profPlanBar').setAttribute('aria-valuenow', String(used));
    const bill = CheresPlans.billing(sb, mySubPays, today);
    const due = d => d.split('-').reverse().slice(0, 2).join('/');
    const billText = !bill.open ? `Mensalidade em dia. Próximo vencimento: ${due(bill.next.due)}.`
        : bill.open.state === 'late' ? `A mensalidade de ${CheresPlans.monthLabel(bill.open.month)} venceu em ${due(bill.open.due)}. Fale com o André para acertar.`
        : `Próxima mensalidade: ${formatMoney(sb.price)}, vence em ${due(bill.open.due)}.`;
    $('profPlanText').textContent = `${left ? `Ainda ${left === 1 ? 'resta 1 corte' : `restam ${left} cortes`} este mês` : 'Você já usou todos os cortes do plano este mês'} (${sb.services.join(', ')}). Os cortes não acumulam para o mês seguinte. ${billText}`;
}

function updateAccountUI() {
    syncClientSubscriptions();
    const label = document.getElementById('accountBtnLabel');
    label.textContent = currentClient ? currentClient.name.split(' ')[0].toUpperCase() : 'MINHA CONTA';
    updateBookingGate();
    renderProfile();
}

function updateBookingGate() {
    const gate = document.getElementById('bookingGate');
    const box = document.getElementById('bookingBox');
    if (!gate || !box) return;
    const ok = !!currentClient && currentClient.verified;
    const needsVerify = !!currentClient && !currentClient.verified;
    gate.classList.toggle('hidden', ok);
    box.classList.toggle('hidden', !ok);
    document.getElementById('bookingGateTitle').textContent = needsVerify ? 'Confirme seu e-mail para agendar' : 'Entre na sua conta para agendar';
    document.getElementById('bookingGateText').textContent = needsVerify
        ? `Confirme seu e-mail pelo link enviado para ${currentClient.email} e depois volte aqui. Se não encontrar, toque em "enviar de novo". ${EMAIL_HINT}`
        : 'Para marcar um horário você precisa ter cadastro. É rápido e você ainda pode ver e cancelar seus agendamentos depois.';
    document.getElementById('bookingGateBtn').textContent = needsVerify ? 'JÁ CONFIRMEI' : 'ENTRAR / CRIAR CONTA';
    document.getElementById('bookingGateResend').classList.toggle('hidden', !needsVerify);
    if (ok) prefillClientForm();
}

function bookingGateClick() {
    if (currentClient && !currentClient.verified) checkVerification();
    else openAccountModal('client');
}

// ============ CONFIRMAÇÃO DE E-MAIL ============
// Onde o e-mail do Firebase costuma aparecer (remetente padrão do projeto).
const EMAIL_HINT = 'O e-mail vem de noreply@barbearia-cheres-ab0c0.firebaseapp.com. Se não chegar em alguns minutos, procure em Spam ou Lixo eletrônico e, no Gmail, também nas abas Promoções e Atualizações.';
// Só agenda/remarca quem confirmou o e-mail (o banco também exige isso).
async function sendVerification() {
    const user = auth.currentUser;
    if (!user) return;
    try {
        await user.sendEmailVerification({ url: window.location.origin + '/' });
    } catch (e) {
        if (e.code === 'auth/unauthorized-continue-uri' || e.code === 'auth/invalid-continue-uri') await user.sendEmailVerification();
        else throw e;
    }
}

async function resendVerification() {
    try {
        await sendVerification();
        alert(`📧 Enviamos um novo link para ${currentClient.email}.\n\n${EMAIL_HINT}`);
    } catch (err) {
        alert('Não foi possível enviar agora: ' + authErrorMessage(err));
    }
}

async function checkVerification() {
    const user = auth.currentUser;
    if (!user || !currentClient) return;
    try {
        await user.reload();
        if (!user.emailVerified) {
            alert('Ainda não recebemos a confirmação. Abra o e-mail que enviamos e toque no link. Se não encontrar, toque em "enviar de novo".');
            return;
        }
        await user.getIdToken(true);   // atualiza o token para o banco enxergar a confirmação
        currentClient.verified = true;
        updateAccountUI();
        alert('✅ E-mail confirmado! Agora você já pode agendar.');
    } catch (err) {
        alert(authErrorMessage(err));
    }
}

function requireVerified() {
    if (currentClient && currentClient.verified) return true;
    alert('📧 Confirme seu e-mail antes de agendar ou remarcar. Enviamos um link para ' + (currentClient ? currentClient.email : 'o seu e-mail') + '.');
    showSection('client');
    return false;
}

function authErrorMessage(err) {
    const map = {
        'auth/email-already-in-use': 'Este e-mail já está cadastrado em outra conta.',
        'auth/weak-password': 'A senha deve ter pelo menos 6 caracteres.',
        'auth/invalid-email': 'E-mail inválido.',
        'auth/network-request-failed': 'Sem conexão com a internet. Tente de novo.',
        'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos ou use "Esqueci minha senha".',
        'auth/operation-not-allowed': 'O login por e-mail ainda não foi ativado no Firebase (Authentication → Método de login).'
    };
    return (err && map[err.code]) || (err && err.message) || 'Erro inesperado. Tente de novo.';
}

function failLogin() {
    loginFails++;
    if (loginFails >= 5) { loginLockedUntil = Date.now() + 30000; loginFails = 0; }
    alert('❌ E-mail/telefone ou senha incorretos.');
}

// Clientes cadastrados antes da confirmação de e-mail ficam liberados (lista gravada só pelo Firebase CLI).
async function isVerifiedExempt(uid) {
    try {
        return (await db.ref('verifiedExempt/' + uid).once('value')).exists();
    } catch (e) {
        return false;
    }
}

function setCurrentClient(phoneKey, data, uid, exempt = false) {
    const verified = exempt || !!(auth.currentUser && auth.currentUser.uid === uid && auth.currentUser.emailVerified);
    currentClient = { phoneKey, name: data.name, email: data.email || '', since: data.createdAt || '', uid, verified };
    updateAccountUI();
}

async function registerClient() {
    const name = document.getElementById('accRegName').value.trim();
    const phoneRaw = document.getElementById('accRegPhone').value;
    const pin = document.getElementById('accRegPin').value.trim();
    const phoneKey = normalizePhone(phoneRaw);
    const emailCheck = validateEmail(document.getElementById('accRegEmail').value);

    if (name.length < 2) { alert('❌ Informe seu nome completo.'); return; }
    if (phoneKey.length < 10 || phoneKey.length > 11) { alert('❌ Informe um telefone válido com DDD.'); return; }
    if (!emailCheck.ok) { alert(emailCheck.msg); return; }
    if (pin.length < 6 || pin.length > 64) { alert('❌ A senha deve ter pelo menos 6 caracteres (pode usar letras, números e símbolos).'); return; }

    authBusy = true;
    try {
        // A conta é criada antes de consultar o telefone: o banco só responde a quem está logado.
        const cred = await auth.createUserWithEmailAndPassword(emailCheck.email, pin);
        let phoneTaken;
        try {
            phoneTaken = (await clientsRef.child(phoneKey).once('value')).exists();
        } catch (e) {
            phoneTaken = true;   // sem permissão de leitura = o telefone pertence a outra conta
        }
        if (phoneTaken) {
            await cred.user.delete().catch(() => {});
            alert('Já existe uma conta com este telefone. Use a aba Entrar.');
            switchAccountTab('login');
            return;
        }
        const record = { name, phone: formatPhone(phoneKey), email: emailCheck.email, uid: cred.user.uid, createdAt: new Date().toISOString() };
        try {
            await clientsRef.child(phoneKey).set(record);
        } catch (e) {
            await cred.user.delete().catch(() => {});
            throw e;
        }
        document.getElementById('accRegPin').value = '';
        await sendVerification().catch(() => {});
        setCurrentClient(phoneKey, record, cred.user.uid);
        goAfterLogin();
    } catch (err) {
        alert('Erro ao criar conta: ' + authErrorMessage(err));
    } finally {
        authBusy = false;
    }
}

async function findClientByUid(uid) {
    const snap = await clientsRef.orderByChild('uid').equalTo(uid).once('value');
    let rec = null;
    snap.forEach(child => { rec = { phoneKey: child.key, data: child.val() }; return true; });
    return rec;
}

async function loginClient() {
    if (Date.now() < loginLockedUntil) {
        alert('Muitas tentativas. Aguarde alguns segundos e tente de novo.');
        return;
    }
    const email = document.getElementById('accLoginId').value.trim().toLowerCase();
    const password = document.getElementById('accLoginPin').value.trim();
    if (!email || !password) { alert('❌ Informe seu e-mail e a senha.'); return; }
    if (!email.includes('@')) { alert('❌ O login é feito com o e-mail que você cadastrou.'); return; }

    authBusy = true;
    try {
        let user = null;
        try {
            user = (await auth.signInWithEmailAndPassword(email, password)).user;
        } catch (e) {
            const wrongCredentials = ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials'];
            if (wrongCredentials.includes(e.code)) { failLogin(); return; }
            throw e;
        }
        const rec = await findClientByUid(user.uid);
        if (!rec) {
            await auth.signOut();
            alert('Não encontramos o cadastro desta conta. Crie sua conta na aba Cadastrar.');
            return;
        }
        loginFails = 0;
        document.getElementById('accLoginPin').value = '';
        const exempt = await isVerifiedExempt(user.uid);
        if (!user.emailVerified && !exempt) await sendVerification().catch(() => {});
        setCurrentClient(rec.phoneKey, rec.data, user.uid, exempt);
        goAfterLogin();
    } catch (err) {
        alert(authErrorMessage(err));
    } finally {
        authBusy = false;
    }
}

async function sendResetEmail(email) {
    try {
        await auth.sendPasswordResetEmail(email, { url: window.location.origin + '/' });
    } catch (e) {
        // domínio do site ainda não autorizado no Firebase: envia o link sem o botão "voltar ao site"
        if (e.code === 'auth/unauthorized-continue-uri' || e.code === 'auth/invalid-continue-uri') {
            await auth.sendPasswordResetEmail(email);
        } else {
            throw e;
        }
    }
}

async function forgotPassword() {
    const email = document.getElementById('accForgotId').value.trim().toLowerCase();
    if (!email || !email.includes('@')) { alert('❌ Informe o e-mail da sua conta.'); return; }
    try {
        await sendResetEmail(email);
        // mesma resposta exista a conta ou não, para não revelar quem é cliente
        alert('Se existir uma conta com esse e-mail, enviamos um link para criar uma nova senha.\n\n' + EMAIL_HINT);
        document.getElementById('accForgotId').value = '';
        switchAccountTab('login');
    } catch (err) {
        alert('Não foi possível enviar o e-mail agora: ' + authErrorMessage(err));
    }
}

async function changePassword() {
    if (!currentClient || !currentClient.email) return;
    try {
        await sendResetEmail(currentClient.email);
        alert('✅ Enviamos um link para ' + currentClient.email + '. Abra o e-mail para criar a nova senha.');
    } catch (err) {
        alert('Não foi possível enviar o e-mail agora: ' + authErrorMessage(err));
    }
}

function validateEmail(raw) {
    const email = String(raw || '').trim().toLowerCase();
    const invalid = { ok: false, msg: '❌ Informe um e-mail válido (exemplo: nome@gmail.com).' };
    if (!email || email.length > 254 || email.includes('..')) return invalid;
    if (!/^[a-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(email)) return invalid;
    const [user, domain] = email.split('@');
    if (user.startsWith('.') || user.endsWith('.') || user.length > 64) return invalid;
    if (!/^[a-z]{2,}$/.test(domain.split('.').pop())) return invalid;
    const typos = {
        'gmial.com': 'gmail.com', 'gmai.com': 'gmail.com', 'gnail.com': 'gmail.com', 'gmail.con': 'gmail.com',
        'gmail.co': 'gmail.com', 'gmail.com.br': 'gmail.com', 'gamil.com': 'gmail.com', 'hotmial.com': 'hotmail.com',
        'hotmail.con': 'hotmail.com', 'hotmal.com': 'hotmail.com', 'outlok.com': 'outlook.com', 'outlook.con': 'outlook.com',
        'yaho.com': 'yahoo.com', 'yahoo.con': 'yahoo.com', 'icloud.con': 'icloud.com'
    };
    if (typos[domain]) return { ok: false, msg: `❌ Você quis dizer ${user}@${typos[domain]}? Corrija o e-mail e tente de novo.` };
    return { ok: true, email };
}

function logoutClient() {
    currentClient = null;
    updateAccountUI();
    showHero();
    auth.signOut().catch(() => {});
}

function renderProfile() {
    if (!currentClient || !document.getElementById('profName')) return;
    const $ = id => document.getElementById(id);
    const price = a => CheresAttendance.listPrice(a, servicePrices);

    const upcoming = myAppointments.filter(a => !isTimePast(a.date, a.time))
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    // Para o cliente, "pendente" (o barbeiro ainda não marcou) aparece como concluído; falta aparece como "Não compareceu".
    const outcomeOf = (a, inHistory) => CheresAttendance.outcome(a, isTimePast, inHistory);
    const past = [
        ...myAppointments.filter(a => isTimePast(a.date, a.time)).map(a => ({ ...a, outcome: outcomeOf(a, false) })),
        ...myHistory.map(a => ({ ...a, outcome: outcomeOf(a, true) }))
    ].map(a => ({ ...a, status: a.outcome === 'noshow' ? 'noshow' : 'completed' }));
    const completed = past.filter(a => a.status === 'completed');
    const cancelled = myCancelled.map(a => ({ ...a, status: 'cancelled' }));
    const history = [...past, ...cancelled].sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    const spent = a => (a.outcome === 'attended' ? CheresAttendance.paidValue(a, servicePrices, 'attended') : price(a));

    $('profAvatar').textContent = currentClient.name.trim().charAt(0).toUpperCase();
    $('profName').textContent = currentClient.name;
    $('profPhone').textContent = formatPhone(currentClient.phoneKey);
    $('profEmail').textContent = currentClient.email || 'Não informado';
    $('profSince').textContent = currentClient.since
        ? 'Cliente desde ' + new Date(currentClient.since).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })
        : 'Cliente Cheres';

    $('profStatVisits').textContent = completed.length;
    $('profStatNext').textContent = upcoming.length ? `${upcoming[0].date.split('-').reverse().slice(0, 2).join('/')} às ${upcoming[0].time}` : '—';
    $('profStatSpent').textContent = formatMoney(completed.reduce((s, a) => s + spent(a), 0));

    // Fidelidade: a cada N cortes atendidos (contados a partir do início do programa), 1 grátis.
    const loyal = CheresAttendance.loyaltyStatus(past, myRedeemedCount, loyaltyCfg);
    $('profLoyaltyCount').textContent = `${loyal.progress} de ${loyal.every} cortes`;
    $('profLoyaltyFill').style.width = `${Math.round((loyal.progress / loyal.every) * 100)}%`;
    $('profLoyaltyBar').setAttribute('aria-valuemax', String(loyal.every));
    $('profLoyaltyBar').setAttribute('aria-valuenow', String(loyal.progress));
    $('profLoyaltyText').textContent = (loyal.available
        ? `Você tem ${loyal.available} corte${loyal.available === 1 ? '' : 's'} grátis! É só avisar o André no próximo atendimento.`
        : `Faltam ${loyal.remaining} corte${loyal.remaining === 1 ? '' : 's'} para o seu corte grátis. A cada ${loyal.every} cortes, 1 é por nossa conta.`)
        + (mySub && mySub.status === 'active' ? ' Os cortes feitos pelo plano não entram na contagem.' : '');

    renderMyPlan();

    $('profUpcoming').innerHTML = upcoming.length ? upcoming.map(a => `
        <div class="bg-zinc-900 border border-zinc-700 rounded-2xl p-4 flex flex-col gap-3">
            <div>
                <p class="font-semibold">${escapeHtml(a.service)}</p>
                <p class="text-sm text-zinc-400">${formatBR(a.date)} às ${escapeHtml(a.time)} • ${formatMoney(price(a))}</p>
                ${a.rescheduledFrom ? '<p class="text-xs text-blue-300 mt-1"><svg class="ic mr-1" aria-hidden="true"><use href="#i-rotate"/></svg>Remarcado</p>' : ''}
            </div>
            <div class="flex flex-wrap gap-2">
                <button onclick="confirmOnWhatsApp('${escapeHtml(a.key)}')" class="bg-green-600 hover:bg-green-500 text-white px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2"><svg class="ic" aria-hidden="true"><use href="#i-whatsapp"/></svg> Confirmar no WhatsApp</button>
                <button onclick="openRescheduleModal('${escapeHtml(a.key)}')" class="bg-zinc-800 hover:bg-zinc-700 text-amber-400 border border-amber-600 px-4 py-2 rounded-xl text-sm font-semibold transition flex items-center gap-2"><svg class="ic" aria-hidden="true"><use href="#i-calendar-days"/></svg> Remarcar</button>
                <button onclick="cancelMyAppointment('${escapeHtml(a.key)}')" class="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-xl text-sm font-semibold transition">Cancelar</button>
            </div>
        </div>`).join('')
        : '<p class="text-zinc-400 text-sm bg-zinc-900 rounded-2xl p-4">Você não tem agendamentos futuros.</p>';

    $('profHistory').innerHTML = history.length ? history.map(a => {
        const isDone = a.status === 'completed';
        const badge = isDone
            ? '<span class="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-900/60 text-emerald-300 border border-emerald-700">Concluído</span>'
            : a.status === 'noshow'
                ? '<span class="text-xs font-semibold px-2.5 py-1 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-600">Não compareceu</span>'
                : '<span class="text-xs font-semibold px-2.5 py-1 rounded-full bg-red-900/50 text-red-300 border border-red-800">Cancelado</span>';
        return `
        <div class="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex items-center justify-between gap-3">
            <div class="min-w-0">
                <p class="font-semibold ${isDone ? '' : 'text-zinc-400 line-through'}">${escapeHtml(a.service)}</p>
                <p class="text-sm text-zinc-400">${formatBR(a.date)} às ${escapeHtml(a.time)}${isDone ? ' • ' + formatMoney(spent(a)) : ''}</p>
            </div>
            <div class="flex items-center gap-2 shrink-0">
                ${badge}
                <button data-service="${escapeHtml(a.service)}" onclick="rebook(this.dataset.service)" class="text-amber-500 hover:text-amber-400 text-xs font-semibold underline">Agendar de novo</button>
            </div>
        </div>`;
    }).join('')
        : '<p class="text-zinc-400 text-sm bg-zinc-900 rounded-2xl p-4">Seu histórico aparece aqui depois do primeiro atendimento.</p>';
}

// ============ REMARCAR AGENDAMENTO ============
let rescheduleTarget = null;

function localISODate(d) {
    d = d || new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function tooLateToChange(app, what) {
    if (CANCEL_MIN_HOURS <= 0) return false;
    const hoursLeft = (new Date(`${app.date}T${app.time}:00`) - new Date()) / 3600000;
    if (hoursLeft >= CANCEL_MIN_HOURS) return false;
    alert(`${what} só podem ser feitos com pelo menos ${CANCEL_MIN_HOURS}h de antecedência. Fale com a barbearia pelo WhatsApp.`);
    return true;
}

function openRescheduleModal(key) {
    const a = myAppointments.find(x => x.key === key);
    if (!a || !currentClient) { alert('Agendamento não encontrado.'); return; }
    if (tooLateToChange(a, 'Remarcações')) return;
    rescheduleTarget = a;
    const today = localISODate();
    document.getElementById('rsCurrent').textContent = `${a.service} • ${formatBR(a.date)} às ${a.time}`;
    const dateInput = document.getElementById('rsDate');
    dateInput.min = today;
    dateInput.value = a.date >= today ? a.date : today;
    document.getElementById('rescheduleModal').classList.remove('hidden');
    renderRescheduleSlots();
}

function closeRescheduleModal() {
    document.getElementById('rescheduleModal').classList.add('hidden');
    rescheduleTarget = null;
}

function renderRescheduleSlots() {
    renderSlotButtons(document.getElementById('rsSlots'), document.getElementById('rsDate').value, (time) => confirmReschedule(document.getElementById('rsDate').value, time));
}

async function confirmReschedule(date, time) {
    const a = rescheduleTarget;
    if (!a || !currentClient) return;
    if (date === a.date && time === a.time) { alert('Escolha um horário diferente do atual.'); return; }
    if (!requireVerified()) { closeRescheduleModal(); return; }
    if (!isSlotFree(date, time)) { alert('Este horário não está mais disponível. Escolha outro.'); renderRescheduleSlots(); return; }
    if (!confirm(`Remarcar ${a.service} para ${formatBR(date)} às ${time}?`)) return;

    const newRef = bookedSlotsRef.child(slotKey(date, time));
    try {
        // Reserva o novo horário de forma atômica antes de largar o antigo.
        const result = await newRef.transaction(current => (current ? undefined : currentClient.uid));
        if (!result.committed) {
            alert('Este horário acabou de ser ocupado por outro cliente. Escolha outro.');
            renderRescheduleSlots();
            return;
        }
        try {
            await appointmentsRef.child(a.key).update({
                date, time,
                rescheduledFrom: `${a.date} ${a.time}`,
                rescheduledAt: new Date().toISOString(),
                rescheduledBy: null   // a última remarcação foi do cliente
            });
        } catch (e) {
            newRef.remove();
            throw e;
        }
        // Horário marcado pelo barbeiro não pode ser liberado pelo cliente; a sincronização do painel limpa depois.
        await bookedSlotsRef.child(slotKey(a.date, a.time)).remove().catch(() => {});
        closeRescheduleModal();
        alert(`✅ Agendamento remarcado!\n\nNovo horário: ${formatBR(date)} às ${time}\n\nPara avisar o André, toque em "Confirmar no WhatsApp" em Minha Conta.`);
        const d = document.getElementById('bookingDate').value;
        if (d) generateTimeSlots(d);
    } catch (err) {
        alert('Erro ao remarcar: ' + err.message);
    }
}

// WhatsApp do barbeiro (André). Para trocar o número, altere só esta linha (código do país + DDD + número, sem espaços).
const BARBER_WHATSAPP = '5521967004239';

function confirmOnWhatsApp(key) {
    const a = myAppointments.find(x => x.key === key);
    if (!a || !currentClient) return;
    const was = a.rescheduledFrom ? a.rescheduledFrom.split(' ') : null;
    const intro = was
        ? 'Olá, André! Acabei de remarcar o meu horário pelo site da Barbearia Cheres.'
        : 'Olá, André! Acabei de agendar pelo site da Barbearia Cheres.';
    const before = was ? `\nHorário anterior: ${formatBR(was[0])} às ${was[1]}` : '';
    const text = `${intro}\n\nServiço: ${a.service}\nDia: ${formatBR(a.date)}\nHorário: ${a.time}${before}\nNome: ${currentClient.name}\nTelefone: ${formatPhone(currentClient.phoneKey)}\n\nPode conferir e confirmar o meu horário, por favor? Obrigado!`;
    window.open(`https://wa.me/${BARBER_WHATSAPP}?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}

function rebook(service) {
    showSection('client');
    const sel = document.getElementById('service');
    if (sel && Array.from(sel.options).some(o => o.value === service)) sel.value = service;
}

function cancelMyAppointment(key) {
    const app = myAppointments.find(a => a.key === key);
    if (!currentClient || !app) {
        alert('Agendamento não encontrado.');
        return;
    }
    if (tooLateToChange(app, 'Cancelamentos')) return;
    if (!confirm(`Cancelar ${app.service} em ${formatBR(app.date)} às ${app.time}?`)) return;
    const record = { name: app.name, phone: app.phone, phoneKey: currentClient.phoneKey, service: app.service, date: app.date, time: app.time, cancelledAt: new Date().toISOString(), cancelledBy: 'client' };
    if (app.email) record.email = app.email;
    cancelledRef.push(record)
        .then(() => Promise.all([appointmentsRef.child(key).remove(), bookedSlotsRef.child(slotKey(app.date, app.time)).remove().catch(() => {})]))
        .then(() => {
            alert('✅ Agendamento cancelado! O horário foi liberado.');
            const d = document.getElementById('bookingDate').value;
            if (d) generateTimeSlots(d);
        })
        .catch(err => alert('Erro ao cancelar: ' + err.message));
}

function prefillClientForm() {
    if (!currentClient) return;
    const n = document.getElementById('clientName');
    const p = document.getElementById('clientPhone');
    n.value = currentClient.name;
    p.value = formatPhone(currentClient.phoneKey);
    n.readOnly = true;
    p.readOnly = true;
    n.classList.add('opacity-70');
    p.classList.add('opacity-70');
}

document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeAccountModal(); closeRescheduleModal(); }
});

// Mantém o cliente logado entre visitas e identifica quem é pelo login oficial do Firebase.
auth.onAuthStateChanged(async user => {
    if (authBusy) return;
    if (!user) {
        if (currentClient) { currentClient = null; updateAccountUI(); }
        return;
    }
    try {
        // Quem acabou de clicar no link de confirmação volta já liberado para agendar.
        await user.reload().catch(() => {});
        if (user.emailVerified && !(await user.getIdTokenResult().catch(() => ({ claims: {} }))).claims.email_verified) await user.getIdToken(true).catch(() => {});
        const rec = await findClientByUid(user.uid);
        if (authBusy) return;
        if (rec) setCurrentClient(rec.phoneKey, rec.data, user.uid, await isVerifiedExempt(user.uid));
        // O login é compartilhado com o painel: não desloga o barbeiro só porque ele abriu o site.
        else if (!(await db.ref('admins/' + user.uid).once('value').catch(() => null))?.exists()) auth.signOut().catch(() => {});
    } catch (e) {}
});
try { localStorage.removeItem('cheresClient'); } catch (e) {}
updateAccountUI();


// ============ NAVIGATION ============
// Telas: página inicial (#home), agendar e Minha Conta. Serviços e planos agora são seções da página inicial.
const SCREENS = ['home', 'client-section', 'profile-section'];
function showScreen(id) {
    SCREENS.forEach(s => document.getElementById(s).classList.toggle('hidden', s !== id));
    const el = document.getElementById(id);
    el.classList.remove('screen-in');
    void el.offsetWidth;   // reinicia a transição de entrada
    el.classList.add('screen-in');
    document.body.classList.toggle('on-booking', id === 'client-section');
    document.getElementById('siteHeader').classList.toggle('solid', id !== 'home');
}

function scrollTopNow() {
    try { window.scrollTo({ top: 0, behavior: 'instant' }); } catch (e) { window.scrollTo(0, 0); }
}

function showSection(section) {
    if (section === 'profile' && !currentClient) { openAccountModal('profile'); return; }
    if (section === 'services' || section === 'plans') { goTo(section === 'services' ? 'servicos' : 'planos'); return; }
    if (section === 'client') {
        showScreen('client-section');
        generateTimeSlots(document.getElementById('bookingDate').value);
        updateBookingGate();
    }
    if (section === 'profile') { showScreen('profile-section'); renderProfile(); }
    scrollTopNow();
}

function showHero() {
    const wasHome = !document.getElementById('home').classList.contains('hidden');
    showScreen('home');
    if (wasHome) window.scrollTo({ top: 0, behavior: window.CheresFX && CheresFX.reduced ? 'auto' : 'smooth' });
    else scrollTopNow();
}

// Links do menu: volta para a página inicial (se estiver em outra tela) e rola até a seção.
function goTo(id) {
    const home = document.getElementById('home');
    if (home.classList.contains('hidden')) { showScreen('home'); scrollTopNow(); }
    const target = document.getElementById(id);
    if (target) target.scrollIntoView({ behavior: window.CheresFX && CheresFX.reduced ? 'auto' : 'smooth' });
    return false;
}

// ============ INITIALIZATION ============
// Os scripts têm "defer": quando este roda, a página já foi lida (não precisa esperar as imagens).
(function initPage() {
    const today = localISODate();
    const dateInput = document.getElementById('bookingDate');
    dateInput.setAttribute('min', today);
    dateInput.value = today;
    dateInput.addEventListener('change', () => generateTimeSlots(dateInput.value));

    renderServices();
    renderPlans();
    renderLoyaltyEvery();
    generateTimeSlots(today);

    setInterval(() => {
        const currentDate = document.getElementById('bookingDate').value;
        if (currentDate && !document.getElementById('client-section').classList.contains('hidden')) {
            generateTimeSlots(currentDate);
        }
    }, 60000);
})();
