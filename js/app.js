document.addEventListener('DOMContentLoaded', async () => {
    $('callDate').value = todayISO();
    $('callTime').value = localHHMM();
    $('filterEnd').value = todayISO();
    $('filterStart').value = daysAgoISO(7);

    $('statusSelect').addEventListener('change', () => {
        $('btnStatus').disabled = !STATUS_VALUES.has($('statusSelect').value);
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

    // CRM: filtros, acciones de fila y modal
    buildMacroFilter();
    document.querySelector('#reportTable tbody').addEventListener('click', (ev) => {
        const btn = ev.target.closest('button[data-act]');
        if (!btn) return;
        if (btn.dataset.act === 'edit') openEditModal(btn.dataset.id);
        else if (btn.dataset.act === 'del') deleteCall(btn.dataset.id);
    });
    $('editModal').addEventListener('click', (ev) => { if (ev.target === ev.currentTarget) closeEditModal(); });
    document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && !$('editModal').classList.contains('hidden')) closeEditModal();
    });

    await checkConnection();
    await Promise.all([loadReports(), refreshHistory(), buildMonthChipsFromData()]);
});

function setStatusHint(msg, kind) {
    const el = $('statusHint');
    el.textContent = msg;
    el.classList.remove('ok', 'err');
    if (kind) el.classList.add(kind);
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
    $('callHoldMinutes').value = '';
    if (typeof clearClientHint === 'function') clearClientHint();
    $('callResolution').value = '';
    $('callNotes').value = '';
    $('callDate').value = todayISO();    $('callTime').value = localHHMM();
       dateTimeTouched = false;
    resetCallTimer();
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
function showFeedback(msg, ok) {
    const el = $('saveFeedback');
    el.className = ok ? 'alert alert-good' : 'alert alert-bad';
    el.innerHTML = msg;
    el.classList.remove('hidden');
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
    if (typeof updateHoldCard === 'function') updateHoldCard(calls);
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

function searchClientId() {
    const q = ($('clientSearchInput').value || '').trim().toLowerCase();
    const el = $('clientSearchResult');
    if (!q) {
        el.innerHTML = '<span style="color:var(--ink-faint)">Ingresa un ID de cliente</span>';
        return;
    }
    const keys = new Set(currentCalls
        .filter(r => r._client.toLowerCase().includes(q) || clientGroup(r._client).key.toLowerCase().includes(q))
        .map(r => clientGroup(r._client).key));
    const matches = currentCalls.filter(r => keys.has(clientGroup(r._client).key));
    if (!matches.length) {
        el.innerHTML = `No se encontraron llamadas para <strong>${esc(q)}</strong>`;
        return;
    }
    const types = [...new Set(matches.map(r => r._type).filter(Boolean))].sort();
    const unified = types.length ? types.map(t => canonType(t)).join(' / ') : 'Sin tipo registrado';
    const ids = new Set(matches.map(r => r._client)).size;
    el.innerHTML = `<strong>${matches.length}</strong> llamada${matches.length === 1 ? '' : 's'}${ids > 1 ? ` · ${ids} IDs` : ''} · Tipos: <em>${esc(unified)}</em>`;
}

// ===== CRM: filtros, paginación, badges y modal de edición =====
function buildMacroFilter() {
    const cats = [...Object.keys(MACRO_COLORS), UNLABELED];
    $('callMacroFilter').innerHTML = '<option value="">Todas las macrocategorías</option>' +
        cats.map(c => `<option value="${esc(c)}">${esc(c)}</option>`).join('');
}
function onCallsFilterChange() {
    tableSearch = $('callSearch').value || '';
    tableMacroFilter = $('callMacroFilter').value || '';
    tablePage = 1;
    renderTable();
}
function clearCallFilters() {
    $('callSearch').value = '';
    $('callMacroFilter').value = '';
    onCallsFilterChange();
}
function changePage(delta) { tablePage += delta; renderTable(); }
function changePageSize() {
    tablePageSize = parseInt($('pageSizeSelect').value, 10) || 25;
    tablePage = 1;
    renderTable();
}
function updatePager(total, totalPages) {
    $('pagerInfo').textContent = total
        ? `${total} llamada${total === 1 ? '' : 's'} · página ${tablePage} de ${totalPages}`
        : '0 llamadas';
    $('pagerPrev').disabled = tablePage <= 1;
    $('pagerNext').disabled = tablePage >= totalPages;
}
function rowMacro(r) { return macroCategory(effectiveType(r)); }

function typeBadge(row) {
    const literal = effectiveType(row);
    if (!literal) return '<span class="muted">—</span>';
    const full = displayType(row) || canonType(literal);
    const macro = rowMacro(row);
    const label = tableMacroMode ? macro : (full.split(' / ')[0] || full);
    const tip = [full, `Macrocategoría: ${macro}`];
    if (canonType(literal) !== full) tip.push(`Registrado como: ${literal}`);
    const color = MACRO_COLORS[macro] || 'var(--ink-soft)';
    const auto = !row._type ? '<span class="auto-badge">auto</span>' : '';
    return `<span class="type-badge" style="--badge:${color}" title="${esc(tip.join('\n'))}">${esc(label)}</span>${auto}`;
}
function resolutionCell(row) {
    const label = RESOLUTIONS[row.resolution];
    const chip = label ? `<span class="res-chip res-${esc(row.resolution)}">${esc(label)}</span>` : '';
    const note = row.notes ? `<span class="note-ico" title="${esc(row.notes)}">📝</span>` : '';
    return (chip || note) ? chip + note : '<span class="muted">—</span>';
}

function openEditModal(id) {
    const r = findCall(id);
    if (!r) return;
    editingCallId = r.id;
    $('editClientId').value = r.client_id || '';
    $('editCallType').value = r._type || '';
    $('editCallDate').value = r.call_date || '';
    $('editCallTime').value = r._time ? r._time.hhmm : '';
        $('editCallMinutes').value = r._mins;
    $('editHoldMinutes').value = r._hold || '';
    $('editResolution').value = RESOLUTIONS[r.resolution] ? r.resolution : '';
    $('editNotes').value = r.notes || '';
    $('editFeedback').className = 'hidden';
    $('editModal').classList.remove('hidden');
    $('editClientId').focus();
}
function closeEditModal() {
    editingCallId = null;
    $('editModal').classList.add('hidden');
}

function toggleTableMode() {
    tableDailyMode = $('tableDailySwitch').checked;
    tableMacroMode = $('tableMacroSwitch').checked;
    renderTable();
}

function renderTable() {
    const tbody = document.querySelector('#reportTable tbody');
    const thead = $('tableHead');
    tbody.innerHTML = '';
    $('callsToolbar').classList.toggle('hidden', tableDailyMode);
    $('callsPager').classList.toggle('hidden', tableDailyMode);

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
                <td data-label="Disponible">${Math.round(avail)}${row.break_minutes > 0 ? `<div class="avail-sub">+ ${row.break_minutes} desc. = ${Math.round(avail) + row.break_minutes} total</div>` : ''}</td>
                <td data-label="Diferencia" style="color:${diffColor}; font-weight:700;">${diffShown}</td>
                <td data-label="Promedio">${avg} min</td>
                <td data-label="Ganancia">$${gan}</td>`;
            tbody.appendChild(tr);
        });
        return;
    }

    thead.innerHTML = `<th>Fecha</th><th>Hora</th><th>ID Cliente</th><th>Tipo</th><th>Resolución</th><th>Minutos</th><th>Ganancia</th><th>Acciones</th>`;

    const stamp = (r) => `${r.call_date || ''} ${r._time ? r._time.hhmm : '00:00'}`;
    let rows = [...currentCalls].sort((a, b) => stamp(b).localeCompare(stamp(a)));

    const q = tableSearch.trim().toLowerCase();
    if (q) rows = rows.filter(r => r._client.toLowerCase().includes(q));
    if (tableMacroFilter) rows = rows.filter(r => rowMacro(r) === tableMacroFilter);

    if (!rows.length) {
        const filtered = q || tableMacroFilter;
        tbody.innerHTML = `<tr><td colspan="8" style="text-align:center;color:var(--ink-faint);padding:20px;">${filtered ? 'Ninguna llamada coincide con los filtros' : 'No hay registros en el periodo seleccionado'}</td></tr>`;
        updatePager(0, 1);
        return;
    }

    const totalPages = Math.max(1, Math.ceil(rows.length / tablePageSize));
    tablePage = Math.min(Math.max(1, tablePage), totalPages);
    const pageRows = rows.slice((tablePage - 1) * tablePageSize, tablePage * tablePageSize);

    pageRows.forEach(row => {
        const timeCell = row._time ? format12(row._time.hhmm) : esc(row.call_time || '—');
        const actions = row.id != null
            ? `<div class="row-actions">
                    <button class="outline btn-icon" data-act="edit" data-id="${esc(row.id)}" title="Editar">✏️</button>
                    <button class="outline btn-icon btn-danger" data-act="del" data-id="${esc(row.id)}" title="Eliminar">🗑</button>
               </div>`
            : '<span class="muted">—</span>';
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td data-label="Fecha">${esc(row.call_date || '—')}</td>
            <td data-label="Hora">${timeCell}</td>
            <td data-label="ID Cliente">${esc(row.client_id || '—')}</td>
            <td data-label="Tipo">${typeBadge(row)}</td>
            <td data-label="Resolución">${resolutionCell(row)}</td>
            <td data-label="Minutos">${row._mins % 1 === 0 ? row._mins : row._mins.toFixed(1)}</td>
            <td data-label="Ganancia">$${row._earn.toFixed(2)}</td>
            <td data-label="Acciones">${actions}</td>
        `;
        tbody.appendChild(tr);
    });
    updatePager(rows.length, totalPages);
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
            Tipo: macroCategory(effectiveType(r)),
            Minutos: r._mins,
            Ganancia: +r._earn.toFixed(2),
            'Resolución': RESOLUTIONS[r.resolution] || '',
                  Notas: r.notes || '',
            'Hold (min)': r._hold || 0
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
               macroCategory(effectiveType(r)),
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
