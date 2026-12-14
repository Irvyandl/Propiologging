const RATE = 0.10;
const META_MINUTES = 400;
const MONTHLY_GOAL = 7222; // meta mensual de minutos facturados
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

const STATUS_LABELS = { online: 'En línea', break: 'Descanso', offline: 'Fuera de línea' };
const STATUS_VALUES = new Set(['online', 'break', 'offline']);

// CRM: resolución de llamada (código guardado en D1 -> etiqueta mostrada)
const RESOLUTIONS = {
    completed: 'Completed',
    dropped: 'Hung Up / Dropped',
    transferred: 'Transferred'
};

// CRM: estado de la tabla de llamadas (filtros, paginación, edición)
let tableSearch = '';
let tableMacroFilter = '';
let tablePage = 1;
let tablePageSize = 25;
let editingCallId = null;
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

const TZ_FORMAT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Managua', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
});
function tzParts(d = new Date()) {
    return Object.fromEntries(TZ_FORMAT.formatToParts(d).map(p => [p.type, p.value]));
}
function localISO(d) {
    const p = tzParts(d);
    return `${p.year}-${p.month}-${p.day}`;
}
function localHHMM(d) {
    const p = tzParts(d);
    return `${p.hour}:${p.minute}`;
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
        _hold: Math.max(0, Number(d.hold_minutes) || 0), // métrica interna: no entra en _mins ni _earn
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

function buildCallTypeList() {
    const stats = collectTypeStats();
    const byRoot = new Map();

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
        if (count === 0) entry.rootLabel = root;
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
        typeSpelling.set(typeKey(unified), unified);
        items.push({ label: unified, count: entry.count, rootKey });
    });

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
    const root = c.split(' / ')[0].toLowerCase();
    if (typeSpelling.has(root)) {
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
    const p = tzParts();
    return Number(p.hour) * 60 + Number(p.minute) + Number(p.second) / 60;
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
       const span = mergeIntervals(sessions.filter(s => s[1] > s[0])).reduce((t, s) => t + (s[1] - s[0]), 0);
    return { online, busy: blocks, breaks: mergeIntervals(validBreaks), span };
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
           let available = 0, spanMin = 0;
        if (withTime.length || d.logs.length) {
            const tl = buildDayTimeline(withTime, d.logs, date === today ? nowMinutes() : null);
                        available = tl.online.reduce((s, [a, b]) => s + (b - a), 0);
            spanMin = tl.span;
        }
        result.push({
            date,
            call_minutes: callMins,
            total_calls: d.calls.length,
                     available_minutes: Math.round(available),
            break_minutes: Math.max(0, Math.round(spanMin) - Math.round(available)),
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
