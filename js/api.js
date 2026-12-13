const RATE = 0.10;
const META_MINUTES = 400;
const HISTORY_DAYS = 180;

const DAYTIME_FIX = { enabled: true, from: 1, to: 5 };

const DEFAULT_CALL_TYPES = [
    'Healthcare / Medical Consultation',
    'Customer Service / General Inquiry',
    'Insurance (Claims & Benefits)',
    'Financial / Banking',
    'Labor and Delivery',
    'Medical Appointments / Scheduling',
    'Legal / Court / Deposition',
    'Social Services / Welfare',
    '911 / Emergency Services',
    'Tech Support',
    'Education / Parent-Teacher'
];
const UNLABELED = 'Sin tipo';
const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie'];

const DAY_RULES = {
    LUNCH_FROM: 13 * 60,
    LUNCH_TO: 15 * 60,
    GAP_BREAK_LUNCH: 30,
    GAP_BREAK_OTHER: 30,
    END_OF_DAY_FROM: 15 * 60,
    END_OF_DAY_GAP: 30
};
const INCLUDE_OBSERVED_HOLIDAYS = false;

const GRID = 'rgba(43,38,32,0.06)';
const FONT = { family: "'Plus Jakarta Sans'" };

const CARD_MODES = { hours: 2, clients: 3, types: 3, timesheet: 2, lowClients: 2, clientAnalysis: 3 };
const cardMode = { hours: 0, clients: 0, types: 0, timesheet: 0, lowClients: 0, clientAnalysis: 0 };
const CARD_META = {
    hours: [
        'Cantidad de llamadas por hora',
        'Minutos en llamada por hora (barras) y acumulado del día (línea)'
    ],
    clients: [
        'Top 10 clientes por minutos totales',
        'Top 10 clientes por cantidad de llamadas',
        'A qué horas llaman con más frecuencia los 10 clientes con más llamadas'
    ],
    types: [
        'Tipos literales, tal cual están guardados en la base de datos',
        'Llamadas sin tipo clasificadas por el tipo más frecuente de su ID de cliente',
        'Macro-categorías por palabras clave'
    ],
    timesheet: [
        'Ocupación por día y hora (tamaño = minutos en llamada, tono = % de ocupación)',
        'Minutos en línea por hora: en llamada + espera, y % de ocupación'
    ],
    lowClients: [
        'Los 10 clientes con menos minutos',
        'Los 10 clientes con menos llamadas'
    ],
    clientAnalysis: [
        'Buscador de ID de cliente · tipos unificados',
        'Clientes únicos por macrocategoría (mayoría simple)',
        'Top 10 clientes con desglose por macrocategoría'
    ]
};

let currentCalls = [];
let historyCalls = [];
let statusLogs = [];
let dailyStats = []; // { date, call_minutes, total_calls, available_minutes, earnings }
let clientTypeIndex = new Map();
let typeResolved = new Map();
let typeSpelling = new Map();
const charts = { main: null, clients: null, types: null, hours: null, timesheet: null, lowClients: null, clientAnalysis: null };
let chartMode = 'minutes';
let moneyClickState = 0;
let isReportDetail = false;
let tableDailyMode = false;
let tableMacroMode = false;
let dateTimeTouched = false;
let selectedMonths = new Set();
let variationRequestId = 0;

const $ = (id) => document.getElementById(id);
const pad2 = (n) => String(n).padStart(2, '0');

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function localISO(d = new Date()) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function localHHMM(d = new Date()) {
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function todayISO() { return localISO(); }
function daysAgoISO(n) {
    const d = new Date();
    d.setDate(d.getDate() - n);
    return localISO(d);
}
function weekdayIndex(dateStr) {
    const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
    return (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7;
}
function isWeekend(dateStr) {
    const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return dow === 0 || dow === 6;
}
function shiftDate(dateStr, days) {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
function daysInclusive(startStr, endStr) {
    const [y1, m1, d1] = startStr.split('-').map(Number);
    const [y2, m2, d2] = endStr.split('-').map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000) + 1;
}

function parseTime(raw, { assumeDaytime = true } = {}) {
    if (raw == null) return null;
    const s = String(raw).trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
    const match = s.match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:([ap])\s?m)?$/);
    if (!match) return null;
    let h = parseInt(match[1], 10);
    const m = parseInt(match[2], 10);
    const meridiem = match[3];
    if (m > 59) return null;

    if (meridiem) {
        if (h < 1 || h > 12) return null;
        if (meridiem === 'a') h = (h === 12) ? 0 : h;
        else h = (h === 12) ? 12 : h + 12;
    } else {
        if (h > 23) return null;
        if (assumeDaytime && DAYTIME_FIX.enabled && h >= DAYTIME_FIX.from && h <= DAYTIME_FIX.to) h += 12;
    }
    return { h, m, hhmm: `${pad2(h)}:${pad2(m)}`, minutesOfDay: h * 60 + m };
}

function format12(hhmm) {
    const t = parseTime(hhmm, { assumeDaytime: false });
    if (!t) return hhmm || '—';
    const suffix = t.h >= 12 ? 'PM' : 'AM';
    const h12 = t.h % 12 === 0 ? 12 : t.h % 12;
    return `${pad2(h12)}:${pad2(t.m)} ${suffix}`;
}

function formatHourLabel(h) {
    const hour = parseInt(h, 10);
    if (hour === 0) return '12 AM';
    if (hour < 12) return `${hour} AM`;
    if (hour === 12) return '12 PM';
    return `${hour - 12} PM`;
}

const _holidayCache = {};
function ymdStr(y, m0, d) { return new Date(Date.UTC(y, m0, d)).toISOString().slice(0, 10); }
function nthWeekdayDate(y, m0, weekday, n) {
    const first = new Date(Date.UTC(y, m0, 1)).getUTCDay();
    return 1 + ((weekday - first + 7) % 7) + (n - 1) * 7;
}
function lastWeekdayDate(y, m0, weekday) {
    const lastDay = new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
    const lastDow = new Date(Date.UTC(y, m0, lastDay)).getUTCDay();
    return lastDay - ((lastDow - weekday + 7) % 7);
}
function usFederalHolidays(year) {
    if (_holidayCache[year]) return _holidayCache[year];
    const map = new Map();
    const fixed = (m0, d, name) => {
        map.set(ymdStr(year, m0, d), name);
        if (INCLUDE_OBSERVED_HOLIDAYS) {
            const dow = new Date(Date.UTC(year, m0, d)).getUTCDay();
            if (dow === 6 && !(m0 === 0 && d === 1)) map.set(ymdStr(year, m0, d - 1), `${name} (observado)`);
            if (dow === 0) map.set(ymdStr(year, m0, d + 1), `${name} (observado)`);
        }
    };
    fixed(0, 1, 'Año Nuevo');
    map.set(ymdStr(year, 0, nthWeekdayDate(year, 0, 1, 3)), 'Día de Martin Luther King Jr.');
    map.set(ymdStr(year, 1, nthWeekdayDate(year, 1, 1, 3)), 'Día de los Presidentes');
    map.set(ymdStr(year, 4, lastWeekdayDate(year, 4, 1)), 'Memorial Day');
    fixed(5, 19, 'Juneteenth');
    fixed(6, 4, 'Día de la Independencia');
    map.set(ymdStr(year, 8, nthWeekdayDate(year, 8, 1, 1)), 'Labor Day');
    map.set(ymdStr(year, 9, nthWeekdayDate(year, 9, 1, 2)), "Columbus Day / Indigenous Peoples' Day");
    fixed(10, 11, 'Veterans Day');
    map.set(ymdStr(year, 10, nthWeekdayDate(year, 10, 4, 4)), 'Thanksgiving Day');
    fixed(11, 25, 'Navidad');
    if (INCLUDE_OBSERVED_HOLIDAYS && new Date(Date.UTC(year + 1, 0, 1)).getUTCDay() === 6) {
        map.set(ymdStr(year, 11, 31), 'Año Nuevo (observado)');
    }
    _holidayCache[year] = map;
    return map;
}
function nonWorkingReason(dateStr) {
    const ds = String(dateStr == null ? '' : dateStr).slice(0, 10);
    const [y, m, d] = ds.split('-').map(Number);
    if (!y || !m || !d) return null;
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    if (dow === 0) return 'Domingo';
    if (dow === 6) return 'Sábado';
    return usFederalHolidays(y).get(ds) || null;
}
function splitWorkingDays(data) {
    const work = [];
    const excluded = new Set();
    data.forEach(r => {
        if (nonWorkingReason(r.call_date || r.date)) excluded.add(r.call_date || r.date);
        else work.push(r);
    });
    return { work, excludedDays: excluded.size };
}
function exclusionNote(n) {
    return n ? `Excluye ${n} día${n === 1 ? '' : 's'} no laborable${n === 1 ? '' : 's'} (fines de semana y feriados de EE. UU.).` : '';
}

function cleanType(t) {
    const s = (t == null ? '' : String(t)).trim();
    if (s === '' || s === '—' || s === '-' || s.toLowerCase() === 'sin tipo') return '';
    return s;
}
function enrich(d) {
    const mins = Number(d.call_minutes) || 0;
    const e = Number(d.earnings);
    return {
        ...d,
        _mins: mins,
        _earn: (d.earnings != null && d.earnings !== '' && !isNaN(e)) ? e : mins * RATE,
        _time: parseTime(d.call_time),
        _type: cleanType(d.call_type),
        _client: (d.client_id == null ? '' : String(d.client_id)).trim() || 'Sin ID',
        _auto: null
    };
}
function callKey(r) {
    return r.id != null ? `id:${r.id}` : `${r.call_date}|${r.call_time}|${r._client}|${r._mins}`;
}
function dedupeCalls(list) {
    const seen = new Set();
    return list.filter(r => {
        const k = callKey(r);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
    });
}

function rebuildClientTypeIndex() {
    const pool = dedupeCalls([...historyCalls, ...currentCalls]);
    const idx = new Map();
    pool.forEach(r => {
        if (!r._type || r._client === 'Sin ID') return;
        if (!idx.has(r._client)) idx.set(r._client, new Map());
        const types = idx.get(r._client);
        const stamp = `${r.call_date || ''} ${r._time ? r._time.hhmm : ''}`;
        const cur = types.get(r._type) || { count: 0, last: '' };
        cur.count += 1;
        if (stamp > cur.last) cur.last = stamp;
        types.set(r._type, cur);
    });
    clientTypeIndex = idx;
    currentCalls.forEach(r => { r._auto = r._type ? null : predictType(r._client); });
}
function predictType(clientId) {
    const types = clientTypeIndex.get(clientId);
    if (!types) return null;
    let best = null;
    types.forEach((info, type) => {
        if (!best
            || info.count > best.count
            || (info.count === best.count && info.last > best.last)
            || (info.count === best.count && info.last === best.last && type.localeCompare(best.type) < 0)) {
            best = { type, count: info.count, last: info.last };
        }
    });
    return best ? best.type : null;
}
function effectiveType(r) {
    if (r._type) return r._type;
    if (cardMode.types === 1 && r._auto) return r._auto;
    return '';
}

function canonType(t) {
    return String(t == null ? '' : t)
        .split('/')
        .map(p => p.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' / ');
}
function typeKey(t) { return canonType(t).toLowerCase(); }

function collectTypeStats() {
    const stats = new Map();
    dedupeCalls([...historyCalls, ...currentCalls]).forEach(r => {
        const canon = canonType(r._type);
        if (!canon) return;
        const k = canon.toLowerCase();
        if (!stats.has(k)) stats.set(k, { count: 0, variants: new Map(), label: canon });
        const s = stats.get(k);
        s.count += 1;
        s.variants.set(canon, (s.variants.get(canon) || 0) + 1);
    });
    stats.forEach(s => {
        let best = null;
        s.variants.forEach((n, spelling) => {
            if (!best || n > best.n || (n === best.n && spelling.localeCompare(best.spelling) < 0)) best = { spelling, n };
        });
        s.label = best.spelling;
    });
    return stats;
}

/* Unificación de subramas: agrupa por raíz (primer segmento) y une todas las sub-ramas con / */
function buildCallTypeList() {
    const stats = collectTypeStats();
    const byRoot = new Map(); // rootKey -> { rootLabel, branches: Set, count }

    const addType = (label, count = 0) => {
        const c = canonType(label);
        if (!c) return;
        const segs = c.split(' / ');
        const root = segs[0];
        const rootKey = root.toLowerCase();
        if (!byRoot.has(rootKey)) byRoot.set(rootKey, { rootLabel: root, branches: new Set(), count: 0 });
        const entry = byRoot.get(rootKey);
        entry.count += count;
        segs.slice(1).forEach(b => entry.branches.add(b));
        if (count === 0) entry.rootLabel = root; // prefer DEFAULT spelling when no data
    };

    stats.forEach((s) => addType(s.label, s.count));
    DEFAULT_CALL_TYPES.forEach(t => addType(t, 0));

    typeSpelling = new Map();
    const items = [];
    byRoot.forEach((entry, rootKey) => {
        const branches = [...entry.branches].sort((a, b) => a.localeCompare(b));
        const unified = branches.length
            ? `${entry.rootLabel} / ${branches.join(' / ')}`
            : entry.rootLabel;
        typeSpelling.set(rootKey, unified);
        // also map full keys for resolveTypeSpelling
        typeSpelling.set(typeKey(unified), unified);
        items.push({ label: unified, count: entry.count, rootKey });
    });

    // also keep exact historical spellings for resolve
    stats.forEach((s, k) => {
        if (!typeSpelling.has(k)) typeSpelling.set(k, s.label);
    });

    items.sort((a, b) => (b.count - a.count) || a.label.localeCompare(b.label));
    const list = $('callTypeList');
    list.innerHTML = '';
    items.forEach(it => {
        const opt = document.createElement('option');
        opt.value = it.label;
        list.appendChild(opt);
    });
}

function resolveTypeSpelling(raw) {
    const c = canonType(raw);
    if (!c) return '';
    const k = c.toLowerCase();
    if (typeSpelling.has(k)) return typeSpelling.get(k);
    // try root match
    const root = c.split(' / ')[0].toLowerCase();
    if (typeSpelling.has(root)) {
        // if user added a new branch, incorporate it
        const existing = typeSpelling.get(root);
        const existingSegs = new Set(existing.split(' / ').map(s => s.toLowerCase()));
        const newSegs = c.split(' / ');
        const extra = newSegs.filter(s => !existingSegs.has(s.toLowerCase()));
        if (extra.length) {
            const merged = [...existing.split(' / '), ...extra].join(' / ');
            typeSpelling.set(root, merged);
            typeSpelling.set(typeKey(merged), merged);
            return merged;
        }
        return existing;
    }
    return c;
}

function buildTypeTaxonomy() {
    const entries = [...collectTypeStats().entries()].map(([key, s]) => ({
        key, segs: key.split(' / '), count: s.count, label: s.label
    }));
    const memo = new Map();
    const resolve = (e) => {
        if (memo.has(e.key)) return memo.get(e.key);
        const ext = entries.filter(o => o.segs.length > e.segs.length && e.segs.every((seg, i) => o.segs[i] === seg));
        let result = e;
        if (ext.length) {
            ext.sort((a, b) => (b.count - a.count) || (b.segs.length - a.segs.length) || a.key.localeCompare(b.key));
            result = resolve(ext[0]);
        }
        memo.set(e.key, result);
        return result;
    };
    typeResolved = new Map(entries.map(e => [e.key, resolve(e).label]));
}
function displayType(r) {
    const t = effectiveType(r);
    if (!t) return '';
    return typeResolved.get(typeKey(t)) || canonType(t);
}
function refreshTypeModels() {
    rebuildClientTypeIndex();
    buildTypeTaxonomy();
    buildCallTypeList();
}

const MACRO_RULES = [
    { cat: 'Emergency Services', re: /\b(?:911|emergenc\w*|ambulance\w*|paramedic\w*|police|fire\s?department)\b/i },
    { cat: 'Healthcare', re: /\b(?:medical|medicine|medication\w*|health\s?care|health|pediatric\w*|ob-?\s?gyn|gyn\w*|consult\w*|questionnaire\w*|clinic\w*|hospital\w*|doctor\w*|physician\w*|pharmac\w*|dental|dentist\w*|labs?|prescription\w*|labor and delivery|maternity|patient\w*|nurs\w*|therap\w*|mental|vaccin\w*|surg\w*|procedure\w*|radiolog\w*|referral\w*|urgent care|primary care|specialist\w*|telehealth|telemedicine)\b/i },
    { cat: 'Government Programs', re: /\b(?:government\w*|medicaid|medicare|social security|welfare|social services?|snap|wic|food stamps?|unemployment|housing|tanf|ssi|ssdi|dmv|irs)\b/i },
    { cat: 'Insurance', re: /\b(?:insurance|claims?|coverage|premiums?|co-?pay\w*|deductible\w*|polic(?:y|ies)|underwriting)\b/i },
    { cat: 'Government Programs', re: /\b(?:benefits?|state|department|county|federal)\b/i },
    { cat: 'Financial & Banking', re: /\b(?:financ\w*|banking|bank|loans?|credit|mortgage|payments?|billing|invoice\w*|balance|transfer|debit|tax\w*)\b/i },
    { cat: 'Scheduling & Transport', re: /\b(?:rides?|re-?schedul\w*|schedul\w*|transport\w*|appointment\w*|taxi|uber|lyft|shuttle|trip\w*|booking|reservation\w*|pick-?up|drop-?off)\b/i },
    { cat: 'Legal & Courts', re: /\b(?:legal|court|deposition\w*|attorney\w*|lawyer\w*|law|judge|subpoena\w*|hearing|arbitration|lawsuit)\b/i },
    { cat: 'Education', re: /\b(?:education\w*|school\w*|parent-?\s?teacher|teacher\w*|student\w*|college|university|tutor\w*)\b/i },
    { cat: 'Tech Support', re: /\b(?:tech\w*|software|hardware|password\w*|log-?in|internet|wi-?fi|network|computer|device\w*|troubleshoot\w*)\b/i },
    { cat: 'Customer Service', re: /\b(?:customer|inquir\w*|complaint\w*|general|information|feedback|orders?|support)\b/i }
];
const MACRO_COLORS = {
    'Healthcare': '#1f8a70',
    'Scheduling & Transport': '#6a5acd',
    'Government Programs': '#b3822e',
    'Insurance': '#52439e',
    'Financial & Banking': '#4f8f5e',
    'Emergency Services': '#bd5b4c',
    'Legal & Courts': '#8b7fd4',
    'Education': '#c9a04a',
    'Tech Support': '#3a9b8a',
    'Customer Service': '#d47a6b',
    'Other': '#7c9a6e'
};
function macroCategory(type) {
    const t = canonType(type);
    if (!t) return UNLABELED;
    const hit = MACRO_RULES.find(r => r.re.test(t));
    return hit ? hit.cat : 'Other';
}

async function refreshHistory() {
    try {
        const end = todayISO();
        const start = daysAgoISO(HISTORY_DAYS);
        const res = await fetch(`/api/calls?start=${start}&end=${end}`);
        const data = await res.json();
        historyCalls = Array.isArray(data) ? data.map(enrich) : [];
        refreshTypeModels();
    } catch (e) {
        console.warn('No se pudo cargar historial', e);
        historyCalls = [];
    }
}

/* ---------- Cálculo automático de tiempo disponible por día ---------- */
function mergeIntervals(list) {
    const arr = list.map(x => [x[0], x[1]]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const out = [];
    arr.forEach(iv => {
        const last = out[out.length - 1];
        if (last && iv[0] <= last[1]) last[1] = Math.max(last[1], iv[1]);
        else out.push(iv);
    });
    return out;
}
function subtractIntervals(base, cuts) {
    const c = mergeIntervals(cuts);
    const out = [];
    base.forEach(([a, b]) => {
        let cur = a;
        c.forEach(([x, y]) => {
            if (y <= cur || x >= b) return;
            if (x > cur) out.push([cur, x]);
            cur = Math.max(cur, y);
        });
        if (cur < b) out.push([cur, b]);
    });
    return out;
}
function addToHours(arr, a, b) {
    for (let h = Math.floor(a / 60); h < 24 && h * 60 < b; h++) {
        const lo = Math.max(a, h * 60);
        const hi = Math.min(b, (h + 1) * 60);
        if (hi > lo) arr[h] += hi - lo;
    }
}
function nowMinutes() {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60;
}
function gapBreakThreshold(a, b) {
    const overlapsLunch = a < DAY_RULES.LUNCH_TO && b > DAY_RULES.LUNCH_FROM;
    return overlapsLunch ? DAY_RULES.GAP_BREAK_LUNCH : DAY_RULES.GAP_BREAK_OTHER;
}
function buildDayTimeline(calls, logs, liveNow) {
    const blocks = mergeIntervals(calls.map(r => [r._time.minutesOfDay, Math.min(1440, r._time.minutesOfDay + r._mins)]));
    const events = [];
    blocks.forEach(b => events.push({ type: 'call', t: b[0], s: b[0], e: b[1] }));
    logs.forEach((l, idx) => {
        let t = l._min;
        const inside = blocks.find(b => t > b[0] && t < b[1]);
        if (inside) t = inside[1];
        events.push({ type: 'log', t, status: l.status, order: idx });
    });
    events.sort((x, y) => (x.t - y.t) || ((x.type === 'log' ? 0 : 1) - (y.type === 'log' ? 0 : 1)) || ((x.order || 0) - (y.order || 0)));

    let mode = 'closed';
    let sessStart = 0, brkStart = 0, lastT = 0;
    const sessions = [];
    const breaks = [];

    events.forEach((ev, i) => {
        if (ev.type === 'log') {
            lastT = Math.max(lastT, ev.t);
            if (ev.status === 'online') {
                if (mode === 'closed') { mode = 'online'; sessStart = ev.t; }
                else if (mode === 'break') { breaks.push([brkStart, ev.t]); mode = 'online'; }
            } else if (ev.status === 'break') {
                if (mode === 'online') { mode = 'break'; brkStart = ev.t; }
            } else if (ev.status === 'offline') {
                if (mode === 'break') { breaks.push([brkStart, ev.t]); sessions.push([sessStart, ev.t]); mode = 'closed'; }
                else if (mode === 'online') { sessions.push([sessStart, ev.t]); mode = 'closed'; }
            }
            return;
        }
        if (mode === 'closed') { mode = 'online'; sessStart = ev.s; }
        else if (mode === 'break') { breaks.push([brkStart, ev.s]); mode = 'online'; }
        lastT = Math.max(lastT, ev.e);

        const next = events[i + 1];
        if (!next) {
            let end = ev.e;
            if (liveNow !== null && liveNow - ev.e <= DAY_RULES.END_OF_DAY_GAP) end = Math.max(ev.e, liveNow);
            sessions.push([sessStart, end]);
            mode = 'closed';
        } else if (next.type === 'call') {
            const gap = next.s - ev.e;
            if (ev.s >= DAY_RULES.END_OF_DAY_FROM && gap > DAY_RULES.END_OF_DAY_GAP) {
                sessions.push([sessStart, ev.e]);
                mode = 'closed';
            } else if (gap > gapBreakThreshold(ev.e, next.s)) {
                breaks.push([ev.e, next.s]);
            }
        }
    });

    if (mode === 'online') sessions.push([sessStart, liveNow !== null ? Math.max(lastT, liveNow) : lastT]);
    else if (mode === 'break') sessions.push([sessStart, brkStart]);

    const validBreaks = breaks.filter(b => b[1] > b[0]);
    const online = subtractIntervals(mergeIntervals(sessions.filter(s => s[1] > s[0])), validBreaks);
    return { online, busy: blocks, breaks: mergeIntervals(validBreaks) };
}

function computeDailyStats(calls, statuses) {
    const byDate = {};
    calls.forEach(r => {
        if (!r.call_date) return;
        if (!byDate[r.call_date]) byDate[r.call_date] = { calls: [], logs: [] };
        byDate[r.call_date].calls.push(r);
    });
    statuses.forEach(l => {
        if (!byDate[l._date]) byDate[l._date] = { calls: [], logs: [] };
        byDate[l._date].logs.push(l);
    });

    const today = todayISO();
    const result = [];
    Object.keys(byDate).sort().forEach(date => {
        const d = byDate[date];
        d.logs.sort((a, b) => (a._min - b._min) || ((Number(a.id) || 0) - (Number(b.id) || 0)));
        const withTime = d.calls.filter(r => r._time);
        const callMins = d.calls.reduce((s, r) => s + r._mins, 0);
        const earnings = d.calls.reduce((s, r) => s + r._earn, 0);
        let available = 0;
        if (withTime.length || d.logs.length) {
            const tl = buildDayTimeline(withTime, d.logs, date === today ? nowMinutes() : null);
            available = tl.online.reduce((s, [a, b]) => s + (b - a), 0);
        }
        result.push({
            date,
            call_minutes: callMins,
            total_calls: d.calls.length,
            available_minutes: Math.round(available),
            earnings: +earnings.toFixed(2)
        });
    });
    return result;
}

function productivityColor(diff, avail) {
    if (!avail || avail <= 0) return 'var(--ink)';
    const waitedPct = (diff / avail) * 100;
    if (waitedPct <= 15) return 'var(--green)';
    if (waitedPct <= 30) return 'var(--amber)';
    return 'var(--red)';
}

/* ---------- Status API ---------- */
const STATUS_LABELS = { online: 'En línea', break: 'Descanso', offline: 'Fuera de línea' };
const STATUS_VALUES = new Set(['online', 'break', 'offline']);

function parseStamp(ts) {
    const m = String(ts == null ? '' : ts).match(/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return null;
    const h = parseInt(m[2], 10), mi = parseInt(m[3], 10), s = m[4] ? parseInt(m[4], 10) : 0;
    if (h > 23 || mi > 59 || s > 59) return null;
    return { date: m[1], min: h * 60 + mi + s / 60 };
}
function enrichStatus(r) {
    const st = String(r && r.status != null ? r.status : '').trim().toLowerCase();
    if (!STATUS_VALUES.has(st)) return null;
    const p = parseStamp(r.timestamp);
    if (!p) return null;
    return { ...r, status: st, _date: p.date, _min: p.min };
}
async function fetchStatuses(start, end) {
    try {
        const res = await fetch(`/api/status?start=${start}&end=${end}`);
        if (!res.ok) return [];
        const data = await res.json();
        if (!Array.isArray(data)) return [];
        return data.map(enrichStatus).filter(Boolean)
            .filter(r => (!start || r._date >= start) && (!end || r._date <= end))
            .sort((a, b) => a._date.localeCompare(b._date) || (a._min - b._min) || ((Number(a.id) || 0) - (Number(b.id) || 0)));
    } catch (e) {
        console.warn('No se pudo leer /api/status', e);
        return [];
    }
}
async function refreshStatuses() {
    statusLogs = await fetchStatuses($('filterStart').value, $('filterEnd').value);
    if (isReportDetail) renderTimesheetChart(currentCalls);
}
function setStatusHint(msg, kind) {
    const el = $('statusHint');
    el.textContent = msg;
    el.classList.remove('ok', 'err');
    if (kind) el.classList.add(kind);
}
async function saveStatus() {
    const status = $('statusSelect').value;
    if (!STATUS_VALUES.has(status)) return;
    const now = new Date();
    const timestamp = `${localISO(now)}T${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
    const btn = $('btnStatus');
    btn.disabled = true;
    btn.textContent = '…';
    try {
        const res = await fetch('/api/status', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ status, timestamp })
        });
        let result = {};
        try { result = await res.json(); } catch (_) {}
        if (res.ok && !result.error) {
            setStatusHint(`✔ ${STATUS_LABELS[status]} · ${format12(localHHMM(now))}`, 'ok');
            $('statusSelect').value = '';
            await refreshStatuses();
            await loadReports();
        } else {
            setStatusHint(`✖ ${result.error || 'No se pudo guardar'}`, 'err');
        }
    } catch (e) {
        setStatusHint('✖ Error de red', 'err');
    } finally {
        btn.textContent = 'Guardar';
        btn.disabled = !$('statusSelect').value;
    }
}

/* ---------- Init ---------- */
document.addEventListener('DOMContentLoaded', async () => {
    $('callDate').value = todayISO();
    $('callTime').value = localHHMM();
    $('filterEnd').value = todayISO();
    $('filterStart').value = daysAgoISO(7);

    $('statusSelect').addEventListener('change', () => {
        $('btnStatus').disabled = !STATUS_VALUES.has($('statusSelect').value);
        setStatusHint('', null);
    });
    $('callMinutes').addEventListener('input', () => {
        const v = parseFloat($('callMinutes').value);
        if (!isNaN(v) && v % 1 !== 0) $('callMinutes').value = Math.round(v);
        updateCallEstimate();
    });
    ['callDate', 'callTime'].forEach(id => {
        $(id).addEventListener('input', () => { dateTimeTouched = true; updateTimeHint(); });
    });

    document.querySelectorAll('.chart-card[data-card]').forEach(card => {
        const key = card.dataset.card;
        card.addEventListener('click', (ev) => {
            if (key === 'clientAnalysis' && cardMode.clientAnalysis === 0 && (ev.target.closest('input') || ev.target.closest('button'))) return;
            cycleCard(key);
        });
        card.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); cycleCard(key); }
        });
        updateCardHeader(key);
    });

    document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNowIfPristine(); });
    setInterval(() => { if (!document.hidden) syncNowIfPristine(); }, 30000);

    await checkConnection();
    await Promise.all([loadReports(), refreshHistory(), buildMonthChipsFromData()]);
});

async function checkConnection() {
    const el = $('connectionStatus');
    el.textContent = 'Verificando conexión…';
    el.className = 'status-loading';
    try {
        const res = await fetch('/api/calls?start=2099-01-01&end=2099-01-02');
        if (res.ok) {
            el.textContent = '✅ Conectado a la base de datos';
            el.className = 'status-ok';
        } else throw new Error('No OK');
    } catch (e) {
        el.textContent = '❌ Error de conexión';
        el.className = 'status-error';
    }
}

function formIsPristine() {
    return !$('clientId').value && !$('callType').value && !$('callMinutes').value;
}
function syncNowIfPristine() {
    if (dateTimeTouched || !formIsPristine()) return;
    $('callDate').value = todayISO();
    $('callTime').value = localHHMM();
    updateTimeHint();
}
function resetForm() {
    $('clientId').value = '';
    $('callType').value = '';
    $('callMinutes').value = '';
    $('callDate').value = todayISO();
    $('callTime').value = localHHMM();
    dateTimeTouched = false;
    updateCallEstimate();
    updateTimeHint();
}
function updateTimeHint() {
    const el = $('timeHint');
    const raw = $('callTime').value;
    const t = parseTime(raw);
    if (!t) { el.textContent = ''; return; }
    const literal = parseTime(raw, { assumeDaytime: false });
    const adjusted = literal && literal.h !== t.h;
    el.textContent = `Se guardará como ${format12(t.hhmm)} (${t.hhmm})${adjusted ? ' · turno diurno asumido' : ''}`;
}
function updateCallEstimate() {
    const mins = parseFloat($('callMinutes').value) || 0;
    $('callEstimate').textContent = `$${(mins * RATE).toFixed(2)}`;
}

async function saveCall() {
    const client_id = ($('clientId').value || '').trim();
    const call_type = resolveTypeSpelling($('callType').value || '');
    const call_date = $('callDate').value;
    const timeParsed = parseTime($('callTime').value);
    const call_minutes_raw = $('callMinutes').value;

    const missing = [];
    if (!client_id) missing.push('ID de Cliente');
    if (!call_type) missing.push('Tipo de Llamada');
    if (!call_date) missing.push('Fecha');
    if (!timeParsed) missing.push('Hora');
    if (call_minutes_raw === '' || call_minutes_raw === null) missing.push('Minutos en llamada');

    if (missing.length > 0) {
        showFeedback(`⚠️ Faltan campos: <strong>${missing.join(', ')}</strong>`, false);
        return;
    }

    const call_minutes = Math.round(parseFloat(call_minutes_raw) || 0);
    const call_time = timeParsed.hhmm;

    const btn = $('btnSave');
    btn.disabled = true;
    btn.textContent = 'Guardando…';

    try {
        const res = await fetch('/api/calls', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ client_id, call_type, call_date, call_time, call_minutes })
        });
        const result = await res.json();

        if (res.ok && (result.success || result.id)) {
            const earnings = result.earnings != null ? result.earnings : (call_minutes * RATE);
            showFeedback(`✅ Llamada guardada (${format12(call_time)}). Ganancia: <strong>$${Number(earnings).toFixed(2)}</strong>`, true);
            resetForm();
            await Promise.all([loadReports(), refreshHistory(), buildMonthChipsFromData()]);
        } else {
            showFeedback(`❌ Error: ${esc(result.error || 'No se pudo guardar')}`, false);
        }
    } catch (e) {
        showFeedback('❌ Error de red', false);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar llamada';
    }
}
function showFeedback(msg, ok) {
    const el = $('saveFeedback');
    el.className = ok ? 'alert alert-good' : 'alert alert-bad';
    el.innerHTML = msg;
    el.classList.remove('hidden');
}

/* ---------- Reportes ---------- */
async function loadReports() {
    const start = $('filterStart').value;
    const end = $('filterEnd').value;
    try {
        const [res, statuses] = await Promise.all([
            fetch(`/api/calls?start=${start}&end=${end}`),
            fetchStatuses(start, end)
        ]);
        const data = await res.json();
        currentCalls = Array.isArray(data) ? data.map(enrich) : [];
        statusLogs = statuses;
        refreshTypeModels();
        dailyStats = computeDailyStats(currentCalls, statusLogs);
        updateSummary(currentCalls, dailyStats);
        renderTable();
        updateMeta(dailyStats);
        await updateVariation(dailyStats, start, end);
        if (isReportDetail) renderDetailedCharts(currentCalls);
        else renderMainChart(currentCalls, dailyStats);
    } catch (e) {
        console.error(e);
        currentCalls = [];
        dailyStats = [];
        updateSummary([], []);
        renderTable();
    }
}

function updateSummary(calls, days) {
    let tMins = 0, tMoney = 0;
    calls.forEach(d => { tMins += d._mins; tMoney += d._earn; });
    const tCalls = calls.length;
    $('totalMins').textContent = tMins.toFixed(tMins % 1 === 0 ? 0 : 1);
    $('totalCallsStat').textContent = tCalls;
    $('totalMoney').textContent = `$${tMoney.toFixed(2)}`;
    $('avgTime').textContent = tCalls > 0 ? `${(tMins / tCalls).toFixed(1)}m` : '0m';

    let tDiff = 0;
    days.forEach(d => {
        if (!nonWorkingReason(d.date)) tDiff += (d.available_minutes || 0) - (d.call_minutes || 0);
    });
    $('totalDiff').textContent = Math.round(tDiff);
}

function idleRatioWeekdays(days) {
    let avail = 0, call = 0;
    days.forEach(l => {
        if (nonWorkingReason(l.date)) return;
        avail += (l.available_minutes || 0);
        call += (l.call_minutes || 0);
    });
    return avail > 0 ? ((avail - call) / avail) * 100 : null;
}

async function updateVariation(days, startStr, endStr) {
    const reqId = ++variationRequestId;
    const el = $('dailyVariation');
    const note = $('dailyVariationNote');
    const setEmpty = (msg) => {
        el.innerText = '—';
        el.style.color = 'var(--ink)';
        note.innerText = msg;
    };

    if (!startStr || !endStr || startStr > endStr) return setEmpty('Selecciona un rango de fechas válido');

    const len = daysInclusive(startStr, endStr);
    const prevEnd = shiftDate(startStr, -1);
    const prevStart = shiftDate(prevEnd, -(len - 1));

    let prevDays = [];
    try {
        const [res, statuses] = await Promise.all([
            fetch(`/api/calls?start=${prevStart}&end=${prevEnd}`),
            fetchStatuses(prevStart, prevEnd)
        ]);
        const json = await res.json();
        const prevCalls = Array.isArray(json) ? json.map(enrich) : [];
        prevDays = computeDailyStats(prevCalls, statuses);
    } catch (e) { console.error(e); }

    if (reqId !== variationRequestId) return;

    const curRatio = idleRatioWeekdays(days);
    const prevRatio = idleRatioWeekdays(prevDays);
    if (curRatio === null || prevRatio === null) {
        return setEmpty(`Sin días laborales con datos para comparar ${startStr} → ${endStr} vs ${prevStart} → ${prevEnd}`);
    }

    const delta = curRatio - prevRatio;
    el.innerText = `${delta >= 0 ? '+' : ''}${delta.toFixed(1)}%`;
    el.style.color = delta > 0 ? 'var(--red)' : 'var(--green)';
    note.innerText = `Tiempo no productivo (solo L–V): ${startStr} → ${endStr} vs ${prevStart} → ${prevEnd}`;
}

function updateMeta(days) {
    const weekdays = days.filter(d => !nonWorkingReason(d.date));
    const valEl = $('overtimeVal');
    const fill = $('metaFill');
    if (weekdays.length === 0) {
        valEl.innerText = '—';
        valEl.style.color = 'var(--ink)';
        fill.style.width = '0%';
        fill.className = 'meta-fill';
        $('overtimeNote').innerText = 'Sin días laborales en el periodo';
        return;
    }
    const avgAvail = weekdays.reduce((s, d) => s + (d.available_minutes || 0), 0) / weekdays.length;
    const extra = avgAvail - META_MINUTES;
    const pct = Math.min(100, (avgAvail / META_MINUTES) * 100);
    valEl.innerText = extra >= 0 ? `+${Math.round(extra)} min extra` : `${Math.round(extra)} min`;
    valEl.style.color = extra >= 0 ? 'var(--green)' : 'var(--red)';
    fill.style.width = `${pct}%`;
    fill.className = 'meta-fill' + (extra >= 0 ? ' over' : '');
    $('overtimeNote').innerText = `Promedio L–V: ${Math.round(avgAvail)} min (meta ${META_MINUTES} min)`;
}

function setChartMode(mode) {
    if (isReportDetail) return;
    if (chartMode === mode && mode !== 'minutes') chartMode = 'minutes';
    else chartMode = mode;
    moneyClickState = 0;
    updateKpiActiveStates();
    renderMainChart(currentCalls, dailyStats);
}
function cycleMoneyChart() {
    if (isReportDetail) return;
    moneyClickState = (moneyClickState + 1) % 3;
    if (moneyClickState === 0) chartMode = 'minutes';
    else if (moneyClickState === 1) chartMode = 'earningsDaily';
    else chartMode = 'earningsHourly';
    updateKpiActiveStates();
    renderMainChart(currentCalls, dailyStats);
}
function updateKpiActiveStates() {
    $('kpiMinutes').classList.toggle('active', chartMode === 'minutes');
    $('kpiCalls').classList.toggle('active', chartMode === 'calls');
    $('kpiAvg').classList.toggle('active', chartMode === 'avg');
    $('kpiMoney').classList.toggle('active', chartMode === 'earningsDaily' || chartMode === 'earningsHourly');
    $('kpiDiff').classList.toggle('active', chartMode === 'diff');
    $('kpiMeta').classList.toggle('active', chartMode === 'meta');
    $('kpiVariation').classList.toggle('active', chartMode === 'variation');

    const moneyLabel = $('moneyModeLabel');
    if (chartMode === 'earningsDaily') moneyLabel.textContent = 'Viendo: ganancia total por día';
    else if (chartMode === 'earningsHourly') moneyLabel.textContent = 'Viendo: ganancia promedio por hora';
    else moneyLabel.textContent = 'Click para ver detalles';
}

function toggleReportDetail() {
    isReportDetail = $('reportDetailSwitch').checked;
    const generalWrap = $('generalChartWrap');
    const detailedWrap = $('detailedChartsWrap');

    if (isReportDetail) {
        generalWrap.classList.add('hidden');
        detailedWrap.classList.remove('hidden');
        ['kpiMinutes', 'kpiCalls', 'kpiAvg', 'kpiMoney', 'kpiDiff', 'kpiMeta', 'kpiVariation'].forEach(id => {
            const el = $(id);
            if (el) el.classList.remove('active');
        });
        renderDetailedCharts(currentCalls);
    } else {
        detailedWrap.classList.add('hidden');
        generalWrap.classList.remove('hidden');
        updateKpiActiveStates();
        renderMainChart(currentCalls, dailyStats);
    }
}

function groupByDate(data) {
    const map = {};
    data.forEach(d => {
        const date = d.call_date;
        if (!map[date]) map[date] = { minutes: 0, calls: 0, earnings: 0 };
        map[date].minutes += d._mins;
        map[date].calls += 1;
        map[date].earnings += d._earn;
    });
    const sortedDates = Object.keys(map).sort();
    return {
        labels: sortedDates,
        minutes: sortedDates.map(d => +map[d].minutes.toFixed(1)),
        calls: sortedDates.map(d => map[d].calls),
        earnings: sortedDates.map(d => +map[d].earnings.toFixed(2))
    };
}

function mkChart(key, canvasId, config) {
    if (charts[key]) charts[key].destroy();
    charts[key] = new Chart($(canvasId).getContext('2d'), config);
}

function renderMainChart(calls, days) {
    let sortedDays = [...days].sort((a, b) => a.date.localeCompare(b.date));
    if (chartMode === 'diff' || chartMode === 'meta' || chartMode === 'variation') {
        sortedDays = sortedDays.filter(d => !nonWorkingReason(d.date));
    }
    const labels = sortedDays.map(d => d.date);
    let datasets = [];
    let yTitle = '';
    let type = 'line';

    if (chartMode === 'calls') {
        type = 'bar';
        datasets = [{
            label: 'Llamadas por día',
            data: sortedDays.map(d => d.total_calls || 0),
            backgroundColor: 'rgba(106,90,205,0.55)',
            borderColor: '#6a5acd',
            borderWidth: 1.5,
            borderRadius: 6
        }];
        yTitle = 'Cantidad de llamadas';
    } else if (chartMode === 'earningsDaily') {
        datasets = [{
            label: 'Ganancia total del día ($)',
            data: sortedDays.map(d => +(d.earnings || 0).toFixed(2)),
            borderColor: '#6a5acd',
            backgroundColor: 'rgba(106,90,205,0.18)',
            tension: 0.35, fill: true, borderWidth: 2.5
        }];
        yTitle = 'USD ($) por día';
    } else if (chartMode === 'earningsHourly') {
        datasets = [{
            label: 'Ganancia promedio por hora ($/h)',
            data: sortedDays.map(d => {
                const avail = d.available_minutes || 0;
                if (avail <= 0) return 0;
                return +((d.earnings || 0) / (avail / 60)).toFixed(2);
            }),
            borderColor: '#b3822e',
            backgroundColor: 'rgba(179,130,46,0.14)',
            tension: 0.35, fill: true, borderWidth: 2.5
        }];
        yTitle = 'USD ($) por hora logueada';
    } else if (chartMode === 'avg') {
        datasets = [{
            label: 'Promedio min/llamada por día',
            data: sortedDays.map(d => {
                const c = d.total_calls || 0;
                return c > 0 ? +((d.call_minutes || 0) / c).toFixed(1) : 0;
            }),
            borderColor: '#1f8a70',
            backgroundColor: 'rgba(31,138,112,0.14)',
            tension: 0.35, fill: true, borderWidth: 2.5
        }];
        yTitle = 'Minutos promedio';
    } else if (chartMode === 'meta') {
        datasets = [
            {
                label: 'Tiempo conectado (min)',
                data: sortedDays.map(d => d.available_minutes || 0),
                borderColor: '#1f8a70', backgroundColor: 'rgba(31,138,112,0.1)', tension: 0.35, fill: true, borderWidth: 2.5
            },
            {
                label: `Meta (${META_MINUTES} min)`,
                data: sortedDays.map(() => META_MINUTES),
                borderColor: '#b3822e', backgroundColor: 'rgba(179,130,46,0.1)', fill: false,
                borderWidth: 2, borderDash: [6, 6], pointRadius: 0, pointHoverRadius: 0
            }
        ];
        yTitle = 'Minutos conectados';
    } else if (chartMode === 'diff' || chartMode === 'variation') {
        datasets = [
            {
                label: 'Diferencia (Disponible − Llamada) min',
                data: sortedDays.map(d => (d.available_minutes || 0) - (d.call_minutes || 0)),
                borderColor: '#bd5b4c', backgroundColor: 'rgba(189,91,76,0.12)', tension: 0.35, fill: true, borderWidth: 2.5
            },
            {
                label: '% del día en espera',
                data: sortedDays.map(d => {
                    const avail = d.available_minutes || 0;
                    if (avail === 0) return 0;
                    return +(((avail - (d.call_minutes || 0)) / avail) * 100).toFixed(1);
                }),
                borderColor: '#b3822e', backgroundColor: 'rgba(179,130,46,0.1)', tension: 0.35, fill: false,
                yAxisID: 'y1', borderWidth: 2.5
            }
        ];
        yTitle = 'Minutos / %';
    } else {
        // minutes (default) — comparar minutos en llamada vs disponibles
        datasets = [
            {
                label: 'Minutos en llamada',
                data: sortedDays.map(d => d.call_minutes || 0),
                borderColor: '#6a5acd', backgroundColor: 'rgba(106,90,205,0.1)', tension: 0.35, fill: true, borderWidth: 2.5
            },
            {
                label: 'Tiempo disponible (conexión)',
                data: sortedDays.map(d => d.available_minutes || 0),
                borderColor: '#1f8a70', backgroundColor: 'rgba(31,138,112,0.1)', tension: 0.35, fill: true, borderWidth: 2.5
            }
        ];
        yTitle = 'Minutos';
    }

    const scales = {
        y: { beginAtZero: true, title: { display: true, text: yTitle }, grid: { color: GRID } },
        x: { grid: { display: false } }
    };
    if (chartMode === 'diff' || chartMode === 'variation') {
        scales.y1 = {
            position: 'right',
            beginAtZero: true,
            max: 100,
            grid: { drawOnChartArea: false },
            title: { display: true, text: '% espera' }
        };
    }

    mkChart('main', 'mainChart', {
        type,
        data: { labels, datasets },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { position: 'top', labels: { usePointStyle: true, boxWidth: 8, font: FONT } } },
            elements: { point: { radius: 3, hoverRadius: 5 } },
            animation: { duration: 500, easing: 'easeOutQuint' },
            scales
        }
    });
}

/* ---------- Tarjetas detalladas ---------- */
function updateCardHeader(key) {
    const sub = $(`sub-${key}`);
    const pill = $(`pill-${key}`);
    if (sub) sub.textContent = CARD_META[key][cardMode[key]];
    if (pill) pill.textContent = `Vista ${cardMode[key] + 1}/${CARD_MODES[key]} · clic para cambiar`;
}
function setCaption(key, text) {
    const el = $(`cap-${key}`);
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
}
function cycleCard(key) {
    cardMode[key] = (cardMode[key] + 1) % CARD_MODES[key];
    updateCardHeader(key);
    renderCard(key);
    if (key === 'types') renderTable();
    if (key === 'clientAnalysis') {
        const base = $('clientAnalysisBase');
        const wrap = $('clientAnalysisChartWrap');
        if (cardMode.clientAnalysis === 0) {
            base.classList.remove('hidden');
            wrap.classList.add('hidden');
        } else {
            base.classList.add('hidden');
            wrap.classList.remove('hidden');
        }
    }
    const card = document.querySelector(`.chart-card[data-card="${key}"]`);
    if (card) {
        card.classList.remove('flash');
        void card.offsetWidth;
        card.classList.add('flash');
    }
}
function renderCard(key) {
    ({
        hours: renderHoursChart,
        clients: renderTopClientsChart,
        types: renderTypesChart,
        timesheet: renderTimesheetChart,
        lowClients: renderLowClientsChart,
        clientAnalysis: renderClientAnalysisChart
    })[key](currentCalls);
}
function renderDetailedCharts(data) {
    renderTopClientsChart(data);
    renderTypesChart(data);
    renderHoursChart(data);
    renderTimesheetChart(data);
    renderLowClientsChart(data);
    renderClientAnalysisChart(data);
}

function busyByHour(r) {
    const out = [];
    if (!r._time || r._mins <= 0) return out;
    const start = r._time.minutesOfDay;
    const end = Math.min(1440, start + r._mins);
    for (let h = Math.floor(start / 60); h < 24 && h * 60 < end; h++) {
        const a = Math.max(start, h * 60);
        const b = Math.min(end, (h + 1) * 60);
        if (b > a) out.push([h, b - a]);
    }
    return out;
}

function renderHoursChart(allData) {
    const { work: data, excludedDays } = splitWorkingDays(allData);
    setCaption('hours', exclusionNote(excludedDays));
    const labels = Array.from({ length: 24 }, (_, i) => formatHourLabel(i));
    const xScale = { grid: { display: false }, ticks: { maxRotation: 45, minRotation: 45, font: { size: 10 } } };

    if (cardMode.hours === 0) {
        const counts = Array(24).fill(0);
        data.forEach(r => { if (r._time) counts[r._time.h] += 1; });
        mkChart('hours', 'chartHours', {
            type: 'bar',
            data: { labels, datasets: [{
                label: 'Llamadas', data: counts,
                backgroundColor: 'rgba(31,138,112,0.55)', borderColor: '#1f8a70', borderWidth: 1, borderRadius: 4
            }] },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: { label: (c) => `${c.raw} llamada${c.raw === 1 ? '' : 's'}` } }
                },
                scales: {
                    y: { beginAtZero: true, title: { display: true, text: 'Cantidad de llamadas' }, ticks: { stepSize: 1 }, grid: { color: GRID } },
                    x: xScale
                }
            }
        });
        return;
    }

    const mins = Array(24).fill(0);
    data.forEach(r => busyByHour(r).forEach(([h, m]) => { mins[h] += m; }));
    const minsRounded = mins.map(v => +v.toFixed(1));
    let run = 0;
    const cumulative = mins.map(v => +(run += v).toFixed(1));

    mkChart('hours', 'chartHours', {
        type: 'bar',
        data: { labels, datasets: [
            {
                type: 'bar', label: 'Minutos en la hora', data: minsRounded,
                backgroundColor: 'rgba(31,138,112,0.55)', borderColor: '#1f8a70', borderWidth: 1, borderRadius: 4, order: 2
            },
            {
                type: 'line', label: 'Acumulado del día', data: cumulative, yAxisID: 'y1',
                borderColor: '#b3822e', backgroundColor: 'rgba(179,130,46,0.1)', tension: 0.3,
                borderWidth: 2.5, pointRadius: 0, pointHoverRadius: 4, order: 1
            }
        ] },
        options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11, ...FONT } } },
                tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw} min` } }
            },
            scales: {
                y: { beginAtZero: true, title: { display: true, text: 'Minutos por hora' }, grid: { color: GRID } },
                y1: { position: 'right', beginAtZero: true, title: { display: true, text: 'Acumulado (min)' }, grid: { drawOnChartArea: false } },
                x: xScale
            }
        }
    });
}

function clientStats(data) {
    const map = {};
    data.forEach(r => {
        if (r._client === 'Sin ID') return;
        if (!map[r._client]) map[r._client] = { id: r._client, minutes: 0, calls: 0 };
        map[r._client].minutes += r._mins;
        map[r._client].calls += 1;
    });
    return Object.values(map);
}
function rankClients(data, by, dir) {
    const arr = clientStats(data);
    arr.sort((a, b) => {
        const primary = dir === 'desc' ? (b[by] - a[by]) : (a[by] - b[by]);
        const other = by === 'minutes' ? 'calls' : 'minutes';
        const secondary = dir === 'desc' ? (b[other] - a[other]) : (a[other] - b[other]);
        return primary || secondary || a.id.localeCompare(b.id);
    });
    return arr.slice(0, 10);
}
function hBarConfig(rows, by, label, bg, border) {
    const unit = by === 'minutes' ? 'min' : (by === 'calls' ? 'llamadas' : '');
    return {
        type: 'bar',
        data: {
            labels: rows.map(r => r.id),
            datasets: [{
                label,
                data: rows.map(r => by === 'minutes' ? +r.minutes.toFixed(1) : r.calls),
                backgroundColor: bg, borderColor: border, borderWidth: 1, borderRadius: 5
            }]
        },
        options: {
            indexAxis: 'y',
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: (c) => `${c.raw} ${unit}` } }
            },
            scales: {
                x: {
                    beginAtZero: true,
                    title: { display: true, text: by === 'minutes' ? 'Minutos' : 'Cantidad de llamadas' },
                    ticks: by === 'calls' ? { stepSize: 1 } : {},
                    grid: { color: GRID }
                },
                y: { grid: { display: false } }
            }
        }
    };
}
function renderTopClientsChart(allData) {
    const data = allData;
    if (cardMode.clients !== 2) setCaption('clients', '');
    if (cardMode.clients === 0) {
        mkChart('clients', 'chartTopClients',
            hBarConfig(rankClients(data, 'minutes', 'desc'), 'minutes', 'Minutos totales', 'rgba(106,90,205,0.65)', '#6a5acd'));
        return;
    }
    if (cardMode.clients === 1) {
        mkChart('clients', 'chartTopClients',
            hBarConfig(rankClients(data, 'calls', 'desc'), 'calls', 'Llamadas', 'rgba(31,138,112,0.6)', '#1f8a70'));
        return;
    }
    const { work, excludedDays } = splitWorkingDays(allData);
    setCaption('clients', exclusionNote(excludedDays));
    const top = rankClients(work, 'calls', 'desc');
    const topIds = top.map(t => t.id);
    const counts = {};
    work.forEach(r => {
        if (!r._time || !topIds.includes(r._client)) return;
        const k = `${r._client}|${r._time.h}`;
        counts[k] = (counts[k] || 0) + 1;
    });
    const maxN = Math.max(1, ...Object.values(counts));
    const points = Object.entries(counts).map(([k, n]) => {
        const [id, h] = k.split('|');
        return { x: Number(h), y: id, n, r: 4 + 10 * (n / maxN) };
    });
    const hours = points.map(p => p.x);
    const xmin = hours.length ? Math.max(0, Math.min(...hours) - 1) : 0;
    const xmax = hours.length ? Math.min(23, Math.max(...hours) + 1) : 23;
    const step = (xmax - xmin) > 12 ? 2 : 1;

    mkChart('clients', 'chartTopClients', {
        type: 'bubble',
        data: { datasets: [{
            label: 'Llamadas', data: points,
            backgroundColor: 'rgba(106,90,205,0.5)', borderColor: '#6a5acd', borderWidth: 1
        }] },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: {
                    title: () => '',
                    label: (c) => `${c.raw.y} · ${formatHourLabel(c.raw.x)}: ${c.raw.n} llamada${c.raw.n === 1 ? '' : 's'}`
                } }
            },
            scales: {
                x: {
                    type: 'linear', min: xmin - 0.5, max: xmax + 0.5,
                    ticks: { stepSize: step, callback: (v) => Number.isInteger(v) ? formatHourLabel(v) : '', font: { size: 10 } },
                    title: { display: true, text: 'Hora del día' },
                    grid: { color: GRID }
                },
                y: { type: 'category', labels: topIds, reverse: true, grid: { color: GRID } }
            }
        }
    });
}
function renderLowClientsChart(data) {
    if (cardMode.lowClients === 0) {
        mkChart('lowClients', 'chartLowClients',
            hBarConfig(rankClients(data, 'minutes', 'asc'), 'minutes', 'Minutos totales', 'rgba(179,130,46,0.6)', '#b3822e'));
    } else {
        mkChart('lowClients', 'chartLowClients',
            hBarConfig(rankClients(data, 'calls', 'asc'), 'calls', 'Llamadas', 'rgba(189,91,76,0.55)', '#bd5b4c'));
    }
}

function renderTypesChart(data) {
    const byType = {};
    const macroMode = cardMode.types === 2;
    const otherTypes = {};
    data.forEach(r => {
        let t;
        if (macroMode) {
            t = macroCategory(r._type);
            if (t === 'Other') { const c = canonType(r._type); otherTypes[c] = (otherTypes[c] || 0) + 1; }
        } else {
            t = effectiveType(r) || UNLABELED;
        }
        byType[t] = (byType[t] || 0) + 1;
    });

    const entries = Object.entries(byType).sort((a, b) => {
        if (a[0] === UNLABELED) return 1;
        if (b[0] === UNLABELED) return -1;
        return b[1] - a[1];
    });
    const labels = entries.map(([t]) => t);
    const values = entries.map(([, c]) => c);

    const palette = ['#6a5acd', '#1f8a70', '#b3822e', '#bd5b4c', '#4f8f5e', '#52439e', '#3a9b8a', '#c9a04a', '#d47a6b', '#7c9a6e', '#8b7fd4'];
    let p = 0;
    const colors = labels.map(l => {
        if (l === UNLABELED) return '#cfc6b4';
        if (macroMode && MACRO_COLORS[l]) return MACRO_COLORS[l];
        return palette[p++ % palette.length];
    });

    mkChart('types', 'chartTypes', {
        type: 'doughnut',
        data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 2, borderColor: '#fffdf9' }] },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { display: labels.length <= 8, position: 'bottom', labels: { boxWidth: 10, font: { size: 11, ...FONT } } },
                tooltip: { callbacks: { label: (c) => {
                    const total = c.dataset.data.reduce((a, b) => a + b, 0);
                    const pct = total > 0 ? ((c.raw / total) * 100).toFixed(1) : 0;
                    return `${c.label}: ${c.raw} (${pct}%)`;
                } } }
            }
        }
    });

    if (macroMode) {
        const distinct = new Set(data.filter(r => r._type).map(r => typeKey(r._type))).size;
        const cats = labels.filter(l => l !== UNLABELED).length;
        const others = Object.entries(otherTypes).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
        setCaption('types', `${distinct} tipo${distinct === 1 ? '' : 's'} distinto${distinct === 1 ? '' : 's'} agrupado${distinct === 1 ? '' : 's'} en ${cats} categoría${cats === 1 ? '' : 's'}.`
            + (others.length ? ` Sin categoría (Other): ${others.join(', ')}.` : ''));
        return;
    }

    const unlabeled = data.filter(r => !r._type);
    if (!unlabeled.length) { setCaption('types', ''); return; }
    if (cardMode.types === 1) {
        const assigned = unlabeled.filter(r => r._auto).length;
        const rest = unlabeled.length - assigned;
        setCaption('types', `${assigned} de ${unlabeled.length} llamadas sin tipo se clasificaron según el tipo más frecuente de su ID de cliente${rest ? ` · ${rest} sin historial clasificado` : ''}.`);
    } else {
        setCaption('types', `${unlabeled.length} llamada${unlabeled.length === 1 ? '' : 's'} sin tipo. Haz clic para ver otras vistas.`);
    }
}

function computeOccupancy(calls, statuses) {
    const mk = () => Array.from({ length: 5 }, () => Array(24).fill(0));
    const busy = mk(), online = mk(), wait = mk(), brk = mk();
    const days = {};
    const bucket = (d) => days[d] || (days[d] = { calls: [], logs: [] });
    calls.forEach(r => { if (r._time) bucket(r.call_date).calls.push(r); });
    statuses.forEach(l => bucket(l._date).logs.push(l));

    const excluded = new Set();
    const today = todayISO();
    let workDays = 0;
    Object.keys(days).forEach(date => {
        if (nonWorkingReason(date)) { excluded.add(date); return; }
        const wd = weekdayIndex(date);
        if (wd > 4) { excluded.add(date); return; }
        const d = days[date];
        d.logs.sort((a, b) => (a._min - b._min) || ((Number(a.id) || 0) - (Number(b.id) || 0)));
        const tl = buildDayTimeline(d.calls, d.logs, date === today ? nowMinutes() : null);
        const o = Array(24).fill(0), b = Array(24).fill(0), k = Array(24).fill(0);
        tl.online.forEach(([x, y]) => addToHours(o, x, y));
        tl.busy.forEach(([x, y]) => addToHours(b, x, y));
        tl.breaks.forEach(([x, y]) => addToHours(k, x, y));
        for (let h = 0; h < 24; h++) {
            online[wd][h] += o[h];
            busy[wd][h] += b[h];
            wait[wd][h] += Math.max(0, o[h] - b[h]);
            brk[wd][h] += k[h];
        }
        workDays += 1;
    });
    return { busy, online, wait, brk, excludedDays: excluded.size, workDays };
}

function renderTimesheetChart(data) {
    const occ = computeOccupancy(data, statusLogs);
    const note = exclusionNote(occ.excludedDays);

    if (cardMode.timesheet === 0) {
        const points = [];
        let peak = null;
        let maxBusy = 0;
        for (let wd = 0; wd < 5; wd++) for (let h = 0; h < 24; h++) maxBusy = Math.max(maxBusy, occ.busy[wd][h]);
        for (let wd = 0; wd < 5; wd++) for (let h = 0; h < 24; h++) {
            const b = occ.busy[wd][h];
            const o = occ.online[wd][h];
            if (b <= 0 && o <= 0) continue;
            const share = o > 0 ? Math.min(1, b / o) : 0;
            const pt = {
                x: h, y: WEEKDAYS[wd], busy: b, online: o, wait: occ.wait[wd][h], occ: share,
                r: b > 0 ? 3 + 11 * (b / maxBusy) : 2
            };
            points.push(pt);
            if (b > 0 && (!peak || b > peak.busy)) peak = pt;
        }
        const hrs = points.map(p => p.x);
        const xmin = hrs.length ? Math.max(0, Math.min(...hrs) - 1) : 0;
        const xmax = hrs.length ? Math.min(23, Math.max(...hrs) + 1) : 23;
        const step = (xmax - xmin) > 12 ? 2 : 1;

        mkChart('timesheet', 'chartTimesheet', {
            type: 'bubble',
            data: { datasets: [{
                label: 'Ocupación', data: points,
                backgroundColor: points.map(p => `rgba(106,90,205,${(0.18 + 0.72 * p.occ).toFixed(2)})`),
                borderColor: '#6a5acd', borderWidth: 1
            }] },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: { callbacks: {
                        title: (items) => items.length ? `${items[0].raw.y} · ${formatHourLabel(items[0].raw.x)}` : '',
                        label: (c) => [
                            `En llamada: ${c.raw.busy.toFixed(0)} min`,
                            `Espera: ${c.raw.wait.toFixed(0)} min`,
                            `En línea: ${c.raw.online.toFixed(0)} min`,
                            `Ocupación: ${(c.raw.occ * 100).toFixed(0)}%`
                        ]
                    } }
                },
                scales: {
                    x: {
                        type: 'linear', min: xmin - 0.5, max: xmax + 0.5,
                        ticks: { stepSize: step, callback: (v) => Number.isInteger(v) ? formatHourLabel(v) : '', font: { size: 10 } },
                        title: { display: true, text: 'Hora del día' },
                        grid: { color: GRID }
                    },
                    y: { type: 'category', labels: WEEKDAYS, reverse: true, grid: { color: GRID } }
                }
            }
        });
        setCaption('timesheet', [
            peak ? `Franja pico: ${peak.y} ${formatHourLabel(peak.x)} · ${peak.busy.toFixed(0)} min en llamada · ${(peak.occ * 100).toFixed(0)}% de ocupación.` : '',
            'En línea = jornada menos breaks.',
            note
        ].filter(Boolean).join(' '));
        return;
    }

    const busyH = Array(24).fill(0), onlineH = Array(24).fill(0), waitH = Array(24).fill(0), brkH = Array(24).fill(0);
    for (let wd = 0; wd < 5; wd++) for (let h = 0; h < 24; h++) {
        busyH[h] += occ.busy[wd][h];
        onlineH[h] += occ.online[wd][h];
        waitH[h] += occ.wait[wd][h];
        brkH[h] += occ.brk[wd][h];
    }
    const hours = [];
    for (let h = 0; h < 24; h++) if (busyH[h] > 0 || onlineH[h] > 0) hours.push(h);
    const first = hours.length ? hours[0] : 0;
    const last = hours.length ? hours[hours.length - 1] : 23;
    const range = [];
    for (let h = first; h <= last; h++) range.push(h);
    const occPct = range.map(h => onlineH[h] > 0 ? +Math.min(100, (busyH[h] / onlineH[h]) * 100).toFixed(0) : 0);

    mkChart('timesheet', 'chartTimesheet', {
        type: 'bar',
        data: { labels: range.map(formatHourLabel), datasets: [
            {
                type: 'bar', label: 'En llamada', data: range.map(h => +busyH[h].toFixed(1)),
                backgroundColor: 'rgba(106,90,205,0.65)', borderColor: '#6a5acd', borderWidth: 1, borderRadius: 4, stack: 'min', order: 2
            },
            {
                type: 'bar', label: 'Espera', data: range.map(h => +waitH[h].toFixed(1)),
                backgroundColor: 'rgba(31,138,112,0.35)', borderColor: '#1f8a70', borderWidth: 1, borderRadius: 4, stack: 'min', order: 2
            },
            {
                type: 'line', label: '% ocupación', data: occPct, yAxisID: 'y1',
                borderColor: '#b3822e', backgroundColor: 'rgba(179,130,46,0.1)', tension: 0.3,
                borderWidth: 2.5, pointRadius: 3, order: 1
            }
        ] },
        options: {
            responsive: true, maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: {
                legend: { position: 'bottom', labels: { usePointStyle: true, boxWidth: 8, font: { size: 11, ...FONT } } },
                tooltip: { callbacks: { label: (c) => c.dataset.yAxisID === 'y1' ? `${c.dataset.label}: ${c.raw}%` : `${c.dataset.label}: ${c.raw} min` } }
            },
            scales: {
                y: { beginAtZero: true, stacked: true, title: { display: true, text: 'Minutos en línea' }, grid: { color: GRID } },
                y1: { position: 'right', beginAtZero: true, max: 100, title: { display: true, text: '% ocupación' }, grid: { drawOnChartArea: false } },
                x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 45, minRotation: 45, font: { size: 10 } } }
            }
        }
    });

    let peakH = null;
    range.forEach(h => { if (peakH === null || busyH[h] > busyH[peakH]) peakH = h; });
    const totalBreak = brkH.reduce((a, b) => a + b, 0);
    setCaption('timesheet', [
        peakH !== null && busyH[peakH] > 0
            ? `Hora pico: ${formatHourLabel(peakH)} · ${busyH[peakH].toFixed(0)} min en llamada, ${waitH[peakH].toFixed(0)} min de espera (${occPct[range.indexOf(peakH)]}% de ocupación).`
            : '',
        totalBreak > 0 ? `Breaks descontados: ${totalBreak.toFixed(0)} min.` : '',
        note
    ].filter(Boolean).join(' '));
}

/* ---------- Nueva tarjeta Análisis de Clientes ---------- */
function searchClientId() {
    const q = ($('clientSearchInput').value || '').trim().toLowerCase();
    const el = $('clientSearchResult');
    if (!q) {
        el.innerHTML = '<span style="color:var(--ink-faint)">Ingresa un ID de cliente</span>';
        return;
    }
    const matches = currentCalls.filter(r => r._client.toLowerCase() === q || r._client.toLowerCase().includes(q));
    if (!matches.length) {
        el.innerHTML = `No se encontraron llamadas para <strong>${esc(q)}</strong>`;
        return;
    }
    const types = [...new Set(matches.map(r => r._type).filter(Boolean))].sort();
    const unified = types.length ? types.map(t => canonType(t)).join(' / ') : 'Sin tipo registrado';
    el.innerHTML = `<strong>${matches.length}</strong> llamada${matches.length === 1 ? '' : 's'} · Tipos: <em>${esc(unified)}</em>`;
}

function renderClientAnalysisChart(data) {
    if (cardMode.clientAnalysis === 0) {
        $('clientAnalysisBase').classList.remove('hidden');
        $('clientAnalysisChartWrap').classList.add('hidden');
        setCaption('clientAnalysis', '');
        return;
    }
    $('clientAnalysisBase').classList.add('hidden');
    $('clientAnalysisChartWrap').classList.remove('hidden');

    if (cardMode.clientAnalysis === 1) {
        // Clientes únicos por macrocategoría (mayoría simple)
        const byClient = {};
        data.forEach(r => {
            if (r._client === 'Sin ID') return;
            if (!byClient[r._client]) byClient[r._client] = {};
            const cat = macroCategory(r._type);
            byClient[r._client][cat] = (byClient[r._client][cat] || 0) + 1;
        });
        const macroCounts = {};
        Object.values(byClient).forEach(cats => {
            let best = null, bestN = -1;
            Object.entries(cats).forEach(([c, n]) => {
                if (n > bestN || (n === bestN && c.localeCompare(best) < 0)) { best = c; bestN = n; }
            });
            if (best) macroCounts[best] = (macroCounts[best] || 0) + 1;
        });
        const entries = Object.entries(macroCounts).sort((a, b) => b[1] - a[1]);
        const labels = entries.map(([c]) => c);
        const values = entries.map(([, n]) => n);
        const colors = labels.map(l => MACRO_COLORS[l] || '#7c9a6e');

        mkChart('clientAnalysis', 'chartClientAnalysis', {
            type: 'doughnut',
            data: { labels, datasets: [{ data: values, backgroundColor: colors, borderWidth: 2, borderColor: '#fffdf9' }] },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11, ...FONT } } },
                    tooltip: { callbacks: { label: (c) => `${c.label}: ${c.raw} cliente${c.raw === 1 ? '' : 's'}` } }
                }
            }
        });
        setCaption('clientAnalysis', `${Object.keys(byClient).length} clientes únicos asignados por mayoría de macrocategoría.`);
        return;
    }

    // Vista 2: Top 10 clientes con desglose por macro
    const byClient = {};
    data.forEach(r => {
        if (r._client === 'Sin ID') return;
        if (!byClient[r._client]) byClient[r._client] = { total: 0, macros: {} };
        byClient[r._client].total += 1;
        const cat = macroCategory(r._type);
        byClient[r._client].macros[cat] = (byClient[r._client].macros[cat] || 0) + 1;
    });
    const top = Object.entries(byClient)
        .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]))
        .slice(0, 10);
    const allMacros = [...new Set(top.flatMap(([, v]) => Object.keys(v.macros)))].sort();
    const datasets = allMacros.map((m, i) => ({
        label: m,
        data: top.map(([, v]) => v.macros[m] || 0),
        backgroundColor: MACRO_COLORS[m] || `hsl(${(i * 47) % 360}, 45%, 55%)`,
        borderWidth: 0
    }));

    mkChart('clientAnalysis', 'chartClientAnalysis', {
        type: 'bar',
        data: { labels: top.map(([id]) => id), datasets },
        options: {
            indexAxis: 'y',
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 10, ...FONT } } },
                tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${c.raw}` } }
            },
            scales: {
                x: { stacked: true, beginAtZero: true, title: { display: true, text: 'Llamadas' }, grid: { color: GRID } },
                y: { stacked: true, grid: { display: false } }
            }
        }
    });
    setCaption('clientAnalysis', 'Top 10 clientes por volumen de llamadas, desglosado por macrocategoría.');
}

/* ---------- Tabla ---------- */
function toggleTableMode() {
    tableDailyMode = $('tableDailySwitch').checked;
    tableMacroMode = $('tableMacroSwitch').checked;
    renderTable();
}

function renderTable() {
    const tbody = document.querySelector('#reportTable tbody');
    const thead = $('tableHead');
    tbody.innerHTML = '';

    if (tableDailyMode) {
        thead.innerHTML = `<th>Fecha</th><th>Min. Llamada</th><th># Llamadas</th><th>Disponible</th><th>Diferencia</th><th>Promedio</th><th>Ganancia ($)</th>`;
        if (!dailyStats.length) {
            tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;color:var(--ink-faint);padding:20px;">No hay registros en el periodo seleccionado</td></tr>`;
            return;
        }
        const sorted = [...dailyStats].sort((a, b) => b.date.localeCompare(a.date));
        sorted.forEach(row => {
            const call = row.call_minutes || 0;
            const calls = row.total_calls || 0;
            const avail = row.available_minutes || 0;
            const avg = calls > 0 ? (call / calls).toFixed(1) : '0';
            const gan = (row.earnings != null ? row.earnings : call * RATE).toFixed(2);
            const diff = avail - call;
            const weekend = !!nonWorkingReason(row.date);
            const diffShown = weekend ? '-' : Math.round(diff);
            const diffColor = weekend ? 'var(--green)' : productivityColor(diff, avail);
            const tr = document.createElement('tr');
            tr.innerHTML = `<td data-label="Fecha">${esc(row.date)}</td>
                <td data-label="Min. Llamada">${Math.round(call)}</td>
                <td data-label="# Llamadas">${calls}</td>
                <td data-label="Disponible">${Math.round(avail)}</td>
                <td data-label="Diferencia" style="color:${diffColor}; font-weight:700;">${diffShown}</td>
                <td data-label="Promedio">${avg} min</td>
                <td data-label="Ganancia">$${gan}</td>`;
            tbody.appendChild(tr);
        });
        return;
    }

    // Vista por llamada
    thead.innerHTML = `<th>Fecha</th><th>Hora</th><th>ID Cliente</th><th>Tipo</th><th>Minutos</th><th>Ganancia</th>`;
    if (!currentCalls.length) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--ink-faint);padding:20px;">No hay registros en el periodo seleccionado</td></tr>`;
        return;
    }

    const stamp = (r) => `${r.call_date || ''} ${r._time ? r._time.hhmm : '00:00'}`;
    const sorted = [...currentCalls].sort((a, b) => stamp(b).localeCompare(stamp(a)));

    sorted.forEach(row => {
        let typeCell;
        if (tableMacroMode) {
            const cat = macroCategory(row._type);
            typeCell = `<span>${esc(cat)}</span>`;
        } else {
            const literal = effectiveType(row);
            const shown = displayType(row);
            const isAuto = !row._type && !!literal;
            const changed = literal && canonType(literal) !== shown;
            const titleAttr = changed ? ` title="Registrado como: ${esc(literal)}"` : '';
            typeCell = isAuto
                ? `<span class="type-auto"${titleAttr}>${esc(shown)}</span><span class="auto-badge">auto</span>`
                : `<span${titleAttr}>${esc(shown || '—')}</span>`;
        }
        const timeCell = row._time ? format12(row._time.hhmm) : esc(row.call_time || '—');
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="Fecha">${esc(row.call_date || '—')}</td>
            <td data-label="Hora">${timeCell}</td>
            <td data-label="ID Cliente">${esc(row.client_id || '—')}</td>
            <td data-label="Tipo">${typeCell}</td>
            <td data-label="Minutos">${row._mins % 1 === 0 ? row._mins : row._mins.toFixed(1)}</td>
            <td data-label="Ganancia">$${row._earn.toFixed(2)}</td>
        `;
        tbody.appendChild(tr);
    });
}

/* ---------- Conciliación de pagos ---------- */
async function buildMonthChipsFromData() {
    const container = $('monthChips');
    container.innerHTML = '<span style="font-size:0.85rem;color:var(--ink-faint);">Cargando…</span>';
    try {
        const res = await fetch('/api/calls?start=2020-01-01&end=2030-12-31');
        const logs = await res.json();
        if (!Array.isArray(logs) || logs.length === 0) {
            container.innerHTML = '<span style="font-size:0.85rem;color:var(--ink-faint);">Sin datos aún</span>';
            return;
        }
        const monthsSet = new Set();
        logs.forEach(l => {
            const d = l.call_date || l.date;
            if (d) monthsSet.add(String(d).slice(0, 7));
        });
        const months = [...monthsSet].sort().reverse();
        container.innerHTML = '';
        selectedMonths.clear();
        months.forEach((val, idx) => {
            const [y, m] = val.split('-');
            const d = new Date(parseInt(y), parseInt(m) - 1, 1);
            const label = d.toLocaleString('es', { month: 'short', year: 'numeric' });
            const chip = document.createElement('div');
            chip.className = 'month-chip';
            chip.textContent = label;
            chip.dataset.month = val;
            chip.onclick = () => {
                chip.classList.toggle('selected');
                if (chip.classList.contains('selected')) selectedMonths.add(val);
                else selectedMonths.delete(val);
                loadPaymentComparison();
            };
            if (idx === 0) {
                chip.classList.add('selected');
                selectedMonths.add(val);
            }
            container.appendChild(chip);
        });
        loadPaymentComparison();
    } catch (e) {
        console.error(e);
        container.innerHTML = '<span style="font-size:0.85rem;color:var(--ink-faint);">Error al cargar meses</span>';
    }
}

async function loadPaymentComparison() {
    if (selectedMonths.size === 0) return;
    let totalCallMins = 0;
    for (const month of selectedMonths) {
        const [y, m] = month.split('-').map(Number);
        const lastDay = new Date(y, m, 0).getDate();
        const start = `${month}-01`;
        const end = `${month}-${String(lastDay).padStart(2, '0')}`;
        try {
            const res = await fetch(`/api/calls?start=${start}&end=${end}`);
            const logs = await res.json();
            if (Array.isArray(logs)) {
                logs.forEach(l => { totalCallMins += (Number(l.call_minutes) || 0); });
            }
        } catch (e) { console.error(e); }
    }
    const calcEstimate = totalCallMins * RATE;
    $('calcEarnings').innerText = `$${calcEstimate.toFixed(2)}`;

    const firstMonth = [...selectedMonths][0];
    try {
        const resPay = await fetch(`/api/payments?month=${firstMonth}`);
        const payData = await resPay.json();
        if (payData && payData.amount_received != null) {
            $('realPayment').value = payData.amount_received;
            calculateDiscrepancy(calcEstimate, payData.amount_received);
        } else {
            $('realPayment').value = '';
            $('discrepancyBox').classList.add('hidden');
        }
    } catch (e) {}
}

async function savePayment() {
    if (selectedMonths.size === 0) return alert('Selecciona al menos un mes');
    const amount = parseFloat($('realPayment').value) || 0;
    const month = [...selectedMonths][0];
    try {
        const res = await fetch('/api/payments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ month_id: month, amount_received: amount, payment_date: todayISO() })
        });
        const result = await res.json();
        if (res.ok && result.success) await loadPaymentComparison();
        else alert('Error: ' + (result.error || 'desconocido'));
    } catch (e) { alert('Error de red'); }
}

function calculateDiscrepancy(estimate, real) {
    const box = $('discrepancyBox');
    box.classList.remove('hidden', 'alert-good', 'alert-bad', 'alert-info');
    const diff = real - estimate;
    if (Math.abs(diff) < 0.5) {
        box.innerHTML = `✅ <strong>Coincide con el pago estimado</strong> por minutos en llamada.`;
        box.classList.add('alert-good');
    } else if (diff < 0) {
        const loss = Math.abs(diff);
        const minsLost = (loss / RATE).toFixed(0);
        box.innerHTML = `⚠️ <strong>Déficit de pago</strong><br>Faltan <strong>$${loss.toFixed(2)}</strong> respecto al estimado por minutos en llamada.<br>Equivale a aprox. <strong>${minsLost} minutos</strong> no pagados.`;
        box.classList.add('alert-bad');
    } else {
        box.innerHTML = `🎉 <strong>Superávit</strong><br>Te pagaron <strong>$${diff.toFixed(2)}</strong> por encima del estimado por minutos en llamada.`;
        box.classList.add('alert-good');
    }
}

/* ---------- Exportaciones ---------- */
function exportExcel() {
    if (!currentCalls.length && !dailyStats.length) return alert('No hay datos para exportar');

    let rows;
    if (tableDailyMode) {
        rows = dailyStats.map(r => ({
            Fecha: r.date,
            'Min. Llamada': Math.round(r.call_minutes || 0),
            Llamadas: r.total_calls || 0,
            Disponible: Math.round(r.available_minutes || 0),
            Diferencia: nonWorkingReason(r.date) ? '-' : Math.round((r.available_minutes || 0) - (r.call_minutes || 0)),
            Promedio: r.total_calls > 0 ? +((r.call_minutes / r.total_calls).toFixed(1)) : 0,
            Ganancia: +(r.earnings || 0).toFixed(2)
        }));
    } else {
        rows = currentCalls.map(r => ({
            Fecha: r.call_date || '',
            Hora: r._time ? r._time.hhmm : (r.call_time || ''),
            'ID Cliente': r.client_id || '',
            Tipo: tableMacroMode ? macroCategory(r._type) : (r._type || ''),
            Minutos: r._mins,
            Ganancia: +r._earn.toFixed(2)
        }));
    }

    const tMins = currentCalls.reduce((s, d) => s + d._mins, 0);
    const tEarn = currentCalls.reduce((s, d) => s + d._earn, 0);
    rows.push({});
    rows.push({ Fecha: 'RESUMEN', Minutos: +tMins.toFixed(1), Ganancia: +tEarn.toFixed(2) });
    rows.push({ Fecha: '© 2025 Irvin Prado. Ascende Superius – Seek Higher Things' });

    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, tableDailyMode ? 'Resumen Diario' : 'Llamadas');
    XLSX.writeFile(wb, `CallTrack_${$('filterStart').value}_${$('filterEnd').value}.xlsx`);
}

function exportPDF() {
    if (!currentCalls.length && !dailyStats.length) return alert('No hay datos para exportar');

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF('p', 'mm', 'a4');
    const start = $('filterStart').value;
    const end = $('filterEnd').value;

    doc.setFontSize(16);
    doc.text('CallTrack · Reporte de Llamadas | Irvin Prado', 14, 18);
    doc.setFontSize(10);
    doc.setTextColor(80);
    doc.text(`Periodo: ${start} → ${end}  |  Vista: ${tableDailyMode ? 'Resumen diario' : 'Por llamada'}`, 14, 25);
    doc.setTextColor(0);

    let head, body;
    if (tableDailyMode) {
        head = [['Fecha', 'Min.Llam', '#Llam', 'Dispon.', 'Difer.', 'Prom.', 'Ganancia']];
        body = dailyStats.map(r => [
            r.date,
            Math.round(r.call_minutes || 0),
            r.total_calls || 0,
            Math.round(r.available_minutes || 0),
            nonWorkingReason(r.date) ? '-' : Math.round((r.available_minutes || 0) - (r.call_minutes || 0)),
            r.total_calls > 0 ? (r.call_minutes / r.total_calls).toFixed(1) : '0',
            (r.earnings || 0).toFixed(2)
        ]);
    } else {
        head = [['Fecha', 'Hora', 'ID Cliente', 'Tipo', 'Minutos', 'Ganancia']];
        body = currentCalls.map(r => [
            r.call_date || '',
            r._time ? r._time.hhmm : (r.call_time || ''),
            r.client_id || '',
            tableMacroMode ? macroCategory(r._type) : (r._type || ''),
            r._mins % 1 === 0 ? r._mins : r._mins.toFixed(1),
            r._earn.toFixed(2)
        ]);
    }

    doc.autoTable({
        head, body,
        startY: 30,
        styles: { fontSize: 8 },
        headStyles: { fillColor: [106, 90, 205] }
    });

    let y = doc.lastAutoTable.finalY + 12;
    doc.setFontSize(12);
    doc.setTextColor(106, 90, 205);
    doc.text('Resumen', 14, y);
    doc.setTextColor(0);
    y += 8;
    doc.setFontSize(10);

    doc.text(`Minutos en llamada: ${$('totalMins').textContent}`, 14, y);
    doc.text(`Llamadas totales: ${$('totalCallsStat').textContent}`, 100, y);
    y += 6;
    doc.text(`Promedio por llamada: ${$('avgTime').textContent}`, 14, y);
    doc.text(`Ganancia total: ${$('totalMoney').textContent}`, 100, y);
    y += 6;
    doc.text(`Diferencia neta (min): ${$('totalDiff').textContent}`, 14, y);
    doc.text(`Variación: ${$('dailyVariation').textContent}`, 100, y);

    y += 14;
    doc.setFontSize(9);
    doc.setTextColor(100);
    doc.text('© 2025 Irvin Prado. Ascende Superius – Seek Higher Things', 14, y);

    doc.save(`CallTrack_${start}_${end}.pdf`);
}
