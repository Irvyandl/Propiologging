// ===== Pestañas =====
function showTab(name) {
    ['ops', 'reports', 'clients'].forEach(t => $(`tab-${t}`).classList.toggle('hidden', t !== name));
    document.querySelectorAll('.tab-btn').forEach(b => {
        const on = b.dataset.tab === name;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on);
    });
    if (name === 'reports') {
        if (isReportDetail) renderDetailedCharts(currentCalls);
        else renderMainChart(currentCalls, dailyStats);
    }
    if (name === 'clients') loadClients();
    window.scrollTo(0, 0);
}

// ===== Cronómetro y Hold =====
const TIMER_KEY = 'calltrack.timer';
const emptyTimer = () => ({ start: 0, end: 0, holdStart: 0, laps: [] });
let callTimer = emptyTimer();
let timerInterval = null;

function fmtClock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000));
    return `${pad2(Math.floor(s / 60))}:${pad2(s % 60)}`;
}
// :00–:43 conserva el minuto; :44–:59 sube al siguiente
function roundCallMinutes(ms) {
    const s = Math.floor(ms / 1000);
    return Math.floor(s / 60) + (s % 60 >= 44 ? 1 : 0);
}
function saveTimer() {
    try { localStorage.setItem(TIMER_KEY, JSON.stringify(callTimer)); } catch (_) {}
}
function closeHold(at) {
    if (!callTimer.holdStart) return;
    callTimer.laps.push({ start: callTimer.holdStart, end: at });
    callTimer.holdStart = 0;
}
function syncHoldField() {
    const field = $('callHoldMinutes');
    if (!field) return;
    if (!callTimer.start) { field.value = ''; return; }
    const now = Date.now();
    const totalMs = callTimer.laps.reduce((s, l) => s + (l.end - l.start), 0)
        + (callTimer.holdStart ? now - callTimer.holdStart : 0);
    const mins = roundCallMinutes(totalMs);
    field.value = mins > 0 ? mins : '';
}
function toggleCallTimer() {
    const now = Date.now();
    if (callTimer.start && !callTimer.end) {
        closeHold(now);
        callTimer.end = now;
        $('callMinutes').value = roundCallMinutes(now - callTimer.start);
        syncHoldField();
    } else {
        if (callTimer.end && !confirm('Hay una llamada detenida sin guardar. ¿Descartar sus tiempos?')) return;
        callTimer = { ...emptyTimer(), start: now };
        $('callDate').value = todayISO();
        $('callTime').value = localHHMM();
        $('callMinutes').value = '';
        $('callHoldMinutes').value = '';
        dateTimeTouched = true;
        updateTimeHint();
    }
    updateCallEstimate();
    saveTimer();
    renderTimer();
}
function toggleHold() {
    if (!callTimer.start || callTimer.end) return;
    if (callTimer.holdStart) closeHold(Date.now());
    else callTimer.holdStart = Date.now();
    syncHoldField();
    saveTimer();
    renderTimer();
}
function resetCallTimer() {
    callTimer = emptyTimer();
    saveTimer();
    renderTimer();
}
function clearCall() {
    if (callTimer.start && !confirm('¿Limpiar la llamada actual y sus tiempos?')) return;
    resetForm();
    $('saveFeedback').classList.add('hidden');
}
function renderTimer() {
    const { start, end, holdStart, laps } = callTimer;
    const running = !!start && !end;
    const now = Date.now();

    $('timerMain').textContent = fmtClock(start ? (end || now) - start : 0);
    const last = laps[laps.length - 1];
    $('timerHold').textContent = fmtClock(holdStart ? now - holdStart : (last ? last.end - last.start : 0));

    $('btnTimer').textContent = running ? 'Detener llamada' : 'Iniciar llamada';
    $('btnTimer').classList.toggle('is-running', running);
    $('btnHold').textContent = holdStart ? 'Detener Hold' : 'Iniciar Hold';
    $('btnHold').classList.toggle('is-running', !!holdStart);
    $('btnHold').disabled = !running;
    if (holdStart) syncHoldField(); // acumula en vivo mientras el Hold está abierto

    const all = holdStart ? [...laps, { start: holdStart, end: now, open: true }] : laps;
    const total = all.reduce((sum, l) => sum + (l.end - l.start), 0);
    $('holdLaps').innerHTML = all.length
        ? all.map((l, i) => `<div>Hold ${i + 1} · min ${fmtClock(l.start - start)} (${format12(localHHMM(new Date(l.start)))}) · <strong>${fmtClock(l.end - l.start)}</strong>${l.open ? ' en curso' : ''}</div>`).join('')
            + `<div><strong>Total en hold: ${fmtClock(total)}</strong></div>`
        : '';

    if (running && !timerInterval) timerInterval = setInterval(renderTimer, 250);
    if (!running && timerInterval) { clearInterval(timerInterval); timerInterval = null; }
}
function restoreTimer() {
    try {
        const saved = JSON.parse(localStorage.getItem(TIMER_KEY));
        if (saved && saved.start && Array.isArray(saved.laps)) callTimer = saved;
    } catch (_) {}
    if (callTimer.start) {
        $('callDate').value = localISO(new Date(callTimer.start));
        $('callTime').value = localHHMM(new Date(callTimer.start));
        if (callTimer.end) $('callMinutes').value = roundCallMinutes(callTimer.end - callTimer.start);
        syncHoldField();
        dateTimeTouched = true;
        updateCallEstimate();
        updateTimeHint();
    }
    renderTimer();
}

// ===== Hoy: header y últimas 10 =====
let todayCalls = [];
let todayRequestId = 0;

function findCall(id) {
    return [...currentCalls, ...todayCalls].find(c => String(c.id) === String(id));
}
async function loadToday() {
    const reqId = ++todayRequestId;
    const today = todayISO();
    try {
        const [res, statuses] = await Promise.all([
            fetch(`/api/calls?start=${today}&end=${today}`),
            fetchLastStatus()
        ]);
        const data = await res.json();
        if (reqId !== todayRequestId || !Array.isArray(data)) return;
        todayCalls = data.map(enrich);
        renderToday();
        renderLastStatus(statuses);
    } catch (e) { console.warn('No se pudo cargar el día', e); }
}
async function fetchLastStatus() {
    try {
        const res = await fetch('/api/status?last=1');
        const data = res.ok ? await res.json() : [];
        return Array.isArray(data) ? data.map(enrichStatus).filter(Boolean) : [];
    } catch (e) { return []; }
}
function renderLastStatus(statuses) {
    const last = statuses[statuses.length - 1];
    if (!last) return setStatusHint('Sin registro', null);
    const hhmm = `${pad2(Math.floor(last._min / 60))}:${pad2(Math.floor(last._min % 60))}`;
    const date = last._date === todayISO() ? '' : ` (${last._date})`;
    setStatusHint(`${STATUS_LABELS[last.status]} desde ${format12(hhmm)}${date}`, 'ok');
}
function renderToday() {
    const mins = todayCalls.reduce((s, r) => s + r._mins, 0);
    const earn = todayCalls.reduce((s, r) => s + r._earn, 0);
    $('todayMins').textContent = `${Math.round(mins)} min`;
    $('todayEarn').textContent = `$${earn.toFixed(2)}`;

    const rows = [...todayCalls]
        .sort((a, b) => ((b._time?.minutesOfDay ?? 0) - (a._time?.minutesOfDay ?? 0)) || (b.id - a.id))
        .slice(0, 10);
    document.querySelector('#todayTable tbody').innerHTML = rows.length ? rows.map(r => `
        <tr>
            <td data-label="Hora">${r._time ? format12(r._time.hhmm) : '—'}</td>
            <td data-label="ID Cliente">${esc(r.client_id || '—')}</td>
            <td data-label="Tipo">${typeBadge(r)}</td>
            <td data-label="Resolución">${resolutionCell(r)}</td>
            <td data-label="Minutos">${r._mins}</td>
            <td data-label="Ganancia">$${r._earn.toFixed(2)}</td>
            <td data-label="Acciones"><div class="row-actions">
                <button class="outline btn-icon" data-act="edit" data-id="${esc(r.id)}" title="Editar">✏️</button>
                <button class="outline btn-icon btn-danger" data-act="del" data-id="${esc(r.id)}" title="Eliminar">🗑</button>
            </div></td>
        </tr>`).join('')
        : '<tr><td colspan="7" style="text-align:center;color:var(--ink-faint);">Sin llamadas hoy</td></tr>';
}

// ===== Directorio de clientes =====
let clientDirectory = [];
const openGroups = new Set();

// Agrupación solo visual: alias.trim().toLowerCase() || client_id (D1 no se modifica)
function clientGroup(clientId) {
    const c = clientDirectory.find(x => String(x.client_id).trim() === clientId);
    const alias = c && c.alias ? String(c.alias).trim() : '';
    return { key: alias.toLowerCase() || clientId, label: alias || clientId };
}
function refreshAliasViews() {
    if (!isReportDetail || $('tab-reports').classList.contains('hidden')) return;
    renderTopClientsChart(currentCalls);
    renderLowClientsChart(currentCalls);
}
function groupDirectory() {
    const groups = new Map();
    clientDirectory.forEach(c => {
        const alias = String(c.alias || '').trim();
        const key = alias.toLowerCase() || c.client_id;
        if (!groups.has(key)) groups.set(key, { key, alias, members: [], calls: 0, minutes: 0, last: '' });
        const g = groups.get(key);
        g.members.push(c);
        g.calls += Number(c.calls) || 0;
        g.minutes += Number(c.minutes) || 0;
        if ((c.last_date || '') > g.last) g.last = c.last_date;
    });
    return [...groups.values()].sort((a, b) => b.last.localeCompare(a.last));
}

async function loadClients() {
    try {
        const res = await fetch('/api/clients');
        const data = await res.json();
        if (!res.ok || !Array.isArray(data)) throw new Error(data.error || 'Respuesta inválida');
        clientDirectory = data;
        renderClients();
    } catch (e) {
        $('directoryHint').textContent = `No se pudo cargar el directorio: ${e.message}`;
    }
}
function renderClients() {
    const q = $('directorySearch').value.trim().toLowerCase();
       const found = groupDirectory().filter(g => g.members.some(c => `${c.client_id} ${c.alias || ''}`.toLowerCase().includes(q)));
    const clientRow = (c, group) => `
        <tr data-id="${esc(c.client_id)}"${group ? ` class="cli-member${openGroups.has(group) ? '' : ' hidden'}"` : ''}>
            <td data-label="ID Cliente">${group ? '↳ ' : ''}${esc(c.client_id)}</td>
            <td data-label="Alias"><input type="text" class="cli-alias" value="${esc(c.alias)}" maxlength="80"></td>
            <td data-label="Notas"><input type="text" class="cli-notes" value="${esc(c.notes)}" maxlength="300"></td>
            <td data-label="Llamadas">${c.calls}</td>
            <td data-label="Minutos">${Math.round(c.minutes || 0)}</td>
            <td data-label="Última">${esc(c.last_date)}</td>
            <td data-label="Guardar"><button class="outline btn-sm-inline">Guardar</button></td>
        </tr>`;
    document.querySelector('#clientsTable tbody').innerHTML = found.slice(0, 50).map(g => {
        if (g.members.length === 1) return clientRow(g.members[0]);
        return `
        <tr data-group="${esc(g.key)}">
            <td data-label="ID Cliente"><strong>${g.members.length} IDs agrupados</strong></td>
            <td data-label="Alias"><strong>${esc(g.alias || g.key)}</strong></td>
            <td data-label="Notas">—</td>
            <td data-label="Llamadas">${g.calls}</td>
            <td data-label="Minutos">${Math.round(g.minutes)}</td>
            <td data-label="Última">${esc(g.last)}</td>
            <td data-label="IDs"><button class="outline btn-sm-inline" data-toggle="1">${openGroups.has(g.key) ? 'Ocultar' : 'Ver IDs'}</button></td>
        </tr>` + g.members.map(c => clientRow(c, g.key)).join('');
    }).join('');
    $('directoryHint').textContent = `${found.length} clientes${found.length > 50 ? ' · mostrando 50, usa el buscador' : ''}`;
}
async function saveClient(row) {
    const client_id = row.dataset.id;
    const alias = row.querySelector('.cli-alias').value.trim();
    const notes = row.querySelector('.cli-notes').value.trim();
    try {
        const res = await fetch('/api/clients', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_id, alias, notes })
        });
        const result = await res.json();
        if (!res.ok || !result.success) throw new Error(result.error || 'No se pudo guardar');
        const item = clientDirectory.find(c => c.client_id === client_id);
        if (item) Object.assign(item, { alias, notes });
        if (alias) openGroups.add(alias.toLowerCase());
        renderClients();
        refreshAliasViews();
        $('directoryHint').textContent = `✔ ${client_id} guardado`;
    } catch (e) {
        $('directoryHint').textContent = `✖ ${e.message}`;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    restoreTimer();
    document.querySelector('#todayTable tbody').addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-act]');
        if (!btn) return;
        if (btn.dataset.act === 'edit') openEditModal(btn.dataset.id);
        else deleteCall(btn.dataset.id);
    });
    document.querySelector('#clientsTable tbody').addEventListener('click', (ev) => {
        const btn = ev.target.closest('button');
        if (!btn) return;
        if (btn.dataset.toggle) {
            const key = btn.closest('tr').dataset.group;
            if (openGroups.has(key)) openGroups.delete(key); else openGroups.add(key);
            renderClients();
        } else saveClient(btn.closest('tr'));
    });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) loadToday(); });
});