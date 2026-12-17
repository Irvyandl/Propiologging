// Archivo: js/crm.js  ·  CRM Fase 3: Hold, KPI mensual y autocompletado por cliente
// Requiere (ya cargados): config.js, api.js, app.js, ops.js

const fmtNum = (n, d = 0) => Number(n || 0).toLocaleString('en-US', { maximumFractionDigits: d });

// ===================== 1 · HOLD (métrica interna) =====================
// Los minutos en Hold NUNCA se suman a call_minutes, ganancias, metas ni conciliación.

function holdTotalMs() {
    const laps = callTimer.laps || [];
    let ms = laps.reduce((s, l) => s + (l.end - l.start), 0);
    if (callTimer.holdStart) ms += Date.now() - callTimer.holdStart;
    return ms;
}
// Vuelca el acumulado del cronómetro en #callHoldMinutes (sigue siendo editable a mano)
function syncHoldField() {
    const el = $('callHoldMinutes');
    if (!el || !callTimer.start) return;
    const mins = roundCallMinutes(holdTotalMs());
    el.value = mins > 0 ? mins : '';
}

function updateHoldCard(calls) {
    if (!$('holdTotal')) return;
    const withHold = calls.filter(r => r._hold > 0);
    const hold = calls.reduce((s, r) => s + r._hold, 0);
    const total = calls.reduce((s, r) => s + r._mins, 0);
    const pct = total > 0 ? (hold / total) * 100 : 0;
    $('holdTotal').textContent = fmtNum(hold, 1);
    $('holdPct').textContent = `${pct.toFixed(1)}%`;
    $('holdCalls').textContent = withHold.length;
    $('holdAvg').textContent = withHold.length ? `${(hold / withHold.length).toFixed(1)}m` : '0m';
    $('holdNote').textContent = total > 0
        ? `${fmtNum(hold, 1)} min en Hold de ${fmtNum(total, 1)} min en llamada del periodo. Es solo control interno: no cambia minutos facturables ni ganancias.`
        : 'Sin llamadas en el periodo seleccionado.';
}

// ===================== 2 · KPI MENSUAL (meta 7,222 min) =====================
let monthCalls = [];
let monthRequestId = 0;

function monthRange(now = new Date()) {
    const y = now.getFullYear(), m = now.getMonth();
    const last = new Date(y, m + 1, 0).getDate();
    const mm = pad2(m + 1);
    return { y, mm, last, start: `${y}-${mm}-01`, end: `${y}-${mm}-${pad2(last)}` };
}

// Usa nonWorkingReason(): L–V sin feriados federales de EE. UU. (mismo calendario del resto de la app)
function computeMonthlyKpi(calls, now = new Date()) {
    const { y, mm, last } = monthRange(now);
    const todayStr = localISO(now);
    const todayD = now.getDate();

    let totalDays = 0, elapsedBefore = 0, remainingInclToday = 0;
    for (let d = 1; d <= last; d++) {
        if (nonWorkingReason(`${y}-${mm}-${pad2(d)}`)) continue;
        totalDays++;
        if (d < todayD) elapsedBefore++;
        else remainingInclToday++;
    }

    let billed = 0, billedBeforeToday = 0, todayMins = 0;
    calls.forEach(r => {
        billed += r._mins;
        if (r.call_date < todayStr) billedBeforeToday += r._mins;
        else if (r.call_date === todayStr) todayMins += r._mins;
    });

    const achieved = billed >= MONTHLY_GOAL;
    const pace = achieved ? 0
        : (remainingInclToday > 0 ? Math.max(0, (MONTHLY_GOAL - billedBeforeToday) / remainingInclToday) : null);
    const baseAvg = totalDays > 0 ? MONTHLY_GOAL / totalDays : 0;
    const avgReal = elapsedBefore > 0 ? billedBeforeToday / elapsedBefore : null;

    return {
        totalDays, elapsedBefore, remainingInclToday,
        billed, billedBeforeToday, todayMins,
        pct: Math.min(100, (billed / MONTHLY_GOAL) * 100),
        achieved, excess: Math.max(0, billed - MONTHLY_GOAL),
        pace, baseAvg, avgReal,
        todayLeft: pace === null ? null : Math.max(0, Math.ceil(pace) - todayMins)
    };
}

function renderDayGoal(k) {
    if (!$('dayGoalText')) return;
    const goal = k.pace === null ? 0 : Math.ceil(k.pace);
    const done = k.todayMins;
    const pct = goal > 0 ? (done / goal) * 100 : 0;
    const met = k.achieved || (goal > 0 && done >= goal);
    $('dayGoalFill').style.width = `${met ? 100 : Math.min(100, pct)}%`;
    $('dayGoalFill').className = 'meta-fill' + (met ? ' over' : '');
    if (k.achieved) $('dayGoalText').textContent = `${fmtNum(done, 1)} min hoy · meta mensual ya cumplida`;
    else if (k.pace === null) $('dayGoalText').textContent = `${fmtNum(done, 1)} min hoy · sin días hábiles restantes`;
    else $('dayGoalText').textContent = `${fmtNum(done, 1)} / ${fmtNum(goal)} min · ${pct.toFixed(1)}%`;
    $('dayGoalSub').textContent = nonWorkingReason(todayISO()) ? 'Hoy no es día hábil: la meta mostrada es la de los próximos días hábiles.' : '';
}

function renderMonthly(k) {
    if (!$('monthText')) return;
    renderDayGoal(k);
    // Barra mensual (Analítica y Reportes)
    $('monthFill').style.width = `${k.pct}%`;
    $('monthFill').className = 'meta-fill' + (k.achieved ? ' over' : '');
    if (k.achieved) {
        $('monthText').textContent = `¡Meta mensual cumplida! ${fmtNum(k.billed)} / ${fmtNum(MONTHLY_GOAL)} min · excedente +${fmtNum(k.excess)} min`;
    } else if (k.pace === null) {
        $('monthText').textContent = `Llevas ${fmtNum(k.billed)} / ${fmtNum(MONTHLY_GOAL)} min (${k.pct.toFixed(1)}%) · sin días hábiles restantes (faltaron ${fmtNum(MONTHLY_GOAL - k.billed)} min)`;
    } else {
        $('monthText').textContent = `Llevas ${fmtNum(k.billed)} / ${fmtNum(MONTHLY_GOAL)} min (${k.pct.toFixed(1)}%) · Meta móvil hoy: ${fmtNum(Math.ceil(k.pace))} min/día`;
    }
    const left = (!k.achieved && k.todayLeft !== null && k.todayMins > 0) ? ` · faltan hoy ${fmtNum(k.todayLeft)} min` : '';
    $('monthSub').textContent = `${k.totalDays} días hábiles este mes (L–V sin feriados de EE. UU.) · quedan ${k.remainingInclToday} incl. hoy${left}`;

    // Tarjeta KPI (Analítica y Reportes)
    if (k.achieved) {
        $('kpiPaceVal').textContent = '¡Meta mensual cumplida!';
        $('kpiPaceVal').style.color = 'var(--green)';
        $('kpiPaceNote').textContent = `Excedente: +${fmtNum(k.excess)} min sobre ${fmtNum(MONTHLY_GOAL)}`;
    } else if (k.pace === null) {
        $('kpiPaceVal').textContent = '—';
        $('kpiPaceVal').style.color = 'var(--ink)';
        $('kpiPaceNote').textContent = `No quedan días hábiles · faltaron ${fmtNum(MONTHLY_GOAL - k.billed)} min`;
    } else {
        $('kpiPaceVal').textContent = `${fmtNum(Math.ceil(k.pace))} min/día`;
        $('kpiPaceVal').style.color = k.pace > k.baseAvg ? 'var(--red)' : 'var(--green)';
        $('kpiPaceNote').textContent = `Faltan ${fmtNum(MONTHLY_GOAL - k.billedBeforeToday)} min (sin contar hoy) en ${k.remainingInclToday} día${k.remainingInclToday === 1 ? '' : 's'} hábil${k.remainingInclToday === 1 ? '' : 'es'} incl. hoy`;
    }

    if (k.avgReal === null) {
        $('kpiMonthAvgVal').textContent = '—';
        $('kpiMonthAvgVal').style.color = 'var(--ink)';
        $('kpiMonthAvgNote').textContent = `Aún no hay días hábiles completos este mes · meta base ${k.baseAvg.toFixed(1)} min/día`;
    } else {
        const delta = k.avgReal - k.baseAvg;
        $('kpiMonthAvgVal').textContent = `${k.avgReal.toFixed(1)} min/día`;
        $('kpiMonthAvgVal').style.color = delta >= 0 ? 'var(--green)' : 'var(--red)';
        $('kpiMonthAvgNote').textContent = `Meta base ${k.baseAvg.toFixed(1)} (${fmtNum(MONTHLY_GOAL)} / ${k.totalDays} días) · ${delta >= 0 ? '+' : ''}${delta.toFixed(1)} · ${k.elapsedBefore} día${k.elapsedBefore === 1 ? '' : 's'} hábil${k.elapsedBefore === 1 ? '' : 'es'} transcurrido${k.elapsedBefore === 1 ? '' : 's'}`;
    }
}

async function loadMonth() {
    const reqId = ++monthRequestId;
    const { start, end } = monthRange();
    try {
        const res = await fetch(`/api/calls?start=${start}&end=${end}`);
        const data = await res.json();
        if (reqId !== monthRequestId || !Array.isArray(data)) return;
        monthCalls = data.map(enrich);
        renderMonthly(computeMonthlyKpi(monthCalls));
    } catch (e) { console.warn('No se pudo cargar el mes', e); }
    refreshClientDirectory();
}

// ===================== 4 · AUTOCOMPLETADO POR ID DE CLIENTE =====================
let lastAutoType = '';
let clientHintTimer = null;

async function refreshClientDirectory() {
    try {
        const res = await fetch('/api/clients');
        const data = await res.json();
        if (res.ok && Array.isArray(data)) { clientDirectory = data; refreshAliasViews(); }
    } catch (_) { /* silencioso: se usa el historial como respaldo */ }
}

// Macrocategoría con más llamadas del cliente (empate: la usada más recientemente)
function predictMacro(clientId) {
    const types = clientTypeIndex.get(clientId);
    if (!types) return null;
    const totals = new Map();
    types.forEach((info, type) => {
        const cat = macroCategory(type);
        const cur = totals.get(cat) || { count: 0, last: '' };
        cur.count += info.count;
        if (info.last > cur.last) cur.last = info.last;
        totals.set(cat, cur);
    });
    const ranked = [...totals].filter(([cat]) => cat !== 'Other')
        .sort((a, b) => (b[1].count - a[1].count) || b[1].last.localeCompare(a[1].last));
    return ranked.length ? ranked[0][0] : null;
}

function lookupClient(rawId) {
    const key = String(rawId || '').trim().toLowerCase();
    if (!key) return null;
    const dir = clientDirectory.find(c => String(c.client_id).trim().toLowerCase() === key);
    const mine = dedupeCalls([...historyCalls, ...currentCalls, ...todayCalls, ...monthCalls])
        .filter(r => r._client.toLowerCase() === key);
    if (!dir && !mine.length) return null;
    const id = dir ? String(dir.client_id).trim() : mine[0]._client;
    const last = dir ? dir.last_date : mine.reduce((m, r) => (r.call_date > m ? r.call_date : m), '');
    return {
        id,
        inDirectory: !!dir,
        alias: dir && dir.alias ? dir.alias : '',
        notes: dir && dir.notes ? dir.notes : '',
        calls: dir ? dir.calls : mine.length,
        last,
        type: predictMacro(id)
    };
}

function clearClientHint() {
    const el = $('clientHint');
    if (el) { el.classList.add('hidden'); el.innerHTML = ''; }
    lastAutoType = '';
}

function onClientIdChanged() {
    const raw = $('clientId').value.trim();
    const el = $('clientHint');
    if (!raw) { clearClientHint(); return; }
    const k = lookupClient(raw);
    if (!k) {
        el.className = 'client-hint is-new';
        el.innerHTML = '🆕 Cliente nuevo: aún no hay llamadas con este ID.';
        return;
    }

    // Pre-rellenar tipo solo si está vacío (o si el valor actual lo puso este mismo autocompletado)
    const typeEl = $('callType');
    let typeNote = '';
    if (k.type && (!typeEl.value.trim() || typeEl.value === lastAutoType)) {
        typeEl.value = k.type;
        lastAutoType = k.type;
        typeNote = `<div class="client-hint-notes">Tipo sugerido: <strong>${esc(k.type)}</strong></div>`;
    } else if (k.type && typeEl.value.trim() && macroCategory(typeEl.value) !== k.type) {
        typeNote = `<div class="client-hint-notes">Macrocategoría más frecuente: ${esc(k.type)}</div>`;
    }

    const alias = k.alias ? `<span class="client-alias">${esc(k.alias)}</span> · ` : '';
    const notes = k.notes ? `<div class="client-hint-notes">📝 ${esc(k.notes)}</div>` : '';
    const edit = k.inDirectory
        ? `<button type="button" class="outline btn-sm-inline" onclick="quickEditClient('${esc(k.id).replace(/'/g, '&#39;')}')">Editar alias / notas</button>`
        : '';
    el.className = 'client-hint';
    el.innerHTML = `<div class="client-hint-row"><span>👤 ${alias}${k.calls} llamada${k.calls === 1 ? '' : 's'} · última ${esc(k.last || '—')}</span>${edit}</div>${notes}${typeNote}`;
}

async function quickEditClient(id) {
    $('directorySearch').value = id;
    showTab('clients');
    openGroups.add(clientGroup(id).key);
    await loadClients();
    const row = [...document.querySelectorAll('#clientsTable tbody tr')].find(tr => tr.dataset.id === id);
    if (row) {
        const input = row.querySelector('.cli-alias');
        input.focus();
        row.scrollIntoView({ block: 'center' });
    }
}

// ===================== Arranque =====================
document.addEventListener('DOMContentLoaded', () => {
    const hold = $('callHoldMinutes');
    if (hold) hold.addEventListener('input', () => {
        const v = parseFloat(hold.value);
        if (!isNaN(v) && v % 1 !== 0) hold.value = Math.round(v);
    });

    const cid = $('clientId');
    cid.addEventListener('input', () => {
        clearTimeout(clientHintTimer);
        clientHintTimer = setTimeout(onClientIdChanged, 350);
    });
    cid.addEventListener('change', () => { clearTimeout(clientHintTimer); onClientIdChanged(); });

    refreshClientDirectory();
    loadMonth();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadMonth(); });
});