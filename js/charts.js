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
        const g = clientGroup(r._client);
        if (!map[g.key]) map[g.key] = { key: g.key, id: g.label, minutes: 0, calls: 0 };
        map[g.key].minutes += r._mins;
        map[g.key].calls += 1;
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
    const labelByKey = new Map(top.map(t => [t.key, t.id]));
    const counts = {};
    work.forEach(r => {
        const label = labelByKey.get(clientGroup(r._client).key);
        if (!r._time || !label) return;
        const k = `${label}|${r._time.h}`;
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
            t = macroCategory(r._type || r._auto);
            if (t === 'Other') { const c = canonType(r._type || r._auto); otherTypes[c] = (otherTypes[c] || 0) + 1; }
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
        const distinct = new Set(data.filter(r => r._type || r._auto).map(r => typeKey(r._type || r._auto))).size;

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
