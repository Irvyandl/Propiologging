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

async function saveStatus() {
    const status = $('statusSelect').value;
    if (!STATUS_VALUES.has(status)) return;
    const now = new Date();

    const btn = $('btnStatus');
    const p = tzParts(now);
    const timestamp = `${localISO(now)}T${p.hour}:${p.minute}:${p.second}`;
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

async function saveCall() {
    const client_id = $('clientId').value.trim();
    const call_type = $('callType').value.trim();
    const call_date = $('callDate').value;
    const call_time = $('callTime').value;
    const call_minutes = parseFloat($('callMinutes').value);
    const resolution = $('callResolution') ? $('callResolution').value : '';
    const notes = $('callNotes') ? $('callNotes').value.trim() : '';

    if (!client_id) return showFeedback('❌ Ingresa el ID de Cliente', false);
    if (!call_type) return showFeedback('❌ Selecciona o escribe el Tipo de Llamada', false);
    if (!call_date) return showFeedback('❌ Selecciona una Fecha', false);
    if (!call_time) return showFeedback('❌ Selecciona una Hora', false);
       if (isNaN(call_minutes) || call_minutes < 0) return showFeedback('❌ Ingresa minutos válidos', false);
    const hold_minutes = Math.round(parseFloat($('callHoldMinutes').value) || 0);
    if (hold_minutes < 0 || hold_minutes > call_minutes) return showFeedback('❌ Los minutos en Hold no pueden ser negativos ni superar los minutos en llamada', false);
    const btn = $('btnSave');
    btn.disabled = true;
    btn.textContent = 'Guardando…';

    try {
        const res = await fetch('/api/calls', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ client_id, call_type, call_date, call_time, call_minutes, resolution, notes, hold_minutes })
        });
        const result = await res.json();

        if (res.ok && (result.success || result.id)) {
            const earnings = result.earnings != null ? result.earnings : (call_minutes * RATE);
            showFeedback(`✅ Llamada guardada (${format12(call_time)}). Ganancia: <strong>$${Number(earnings).toFixed(2)}</strong>`, true);
            try { resetForm(); } catch (err) { console.warn('resetForm:', err); }
            Promise.all([loadReports(), refreshHistory(), buildMonthChipsFromData()]).catch(err => console.warn('Recarga:', err));
        } else {
            showFeedback(`❌ Error: ${esc(result.error || 'No se pudo guardar')}`, false);
        }
    } catch (e) {
        console.error('Error real en saveCall:', e);
        showFeedback('❌ Error de red', false);
    } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar llamada';
    }
}

async function saveEditedCall() {
    if (editingCallId == null) return;

    const client_id = ($('editClientId').value || '').trim();
    const rawType = ($('editCallType').value || '').trim();
    const call_type = rawType ? resolveTypeSpelling(rawType) : null;
    const call_date = $('editCallDate').value;
    const timeParsed = parseTime($('editCallTime').value, { assumeDaytime: false });
    const minsRaw = $('editCallMinutes').value;

    const missing = [];
    if (!client_id) missing.push('ID de Cliente');
    if (!call_date) missing.push('Fecha');
    if (!timeParsed) missing.push('Hora');
    if (minsRaw === '' || minsRaw === null) missing.push('Minutos');

    const fb = $('editFeedback');
    if (missing.length) {
        fb.className = 'alert alert-bad';
        fb.innerHTML = `⚠️ Faltan campos: <strong>${missing.join(', ')}</strong>`;
        return;
    }

    const holdVal = Math.round(parseFloat($('editHoldMinutes').value) || 0);
    if (holdVal < 0 || holdVal > Math.round(parseFloat(minsRaw) || 0)) {
        fb.className = 'alert alert-bad';
        fb.textContent = '⚠️ Los minutos en Hold no pueden ser negativos ni superar los minutos en llamada';
        return;
    }

    const btn = $('btnEditSave');
    btn.disabled = true;
    btn.textContent = 'Guardando…';
    try {
        const res = await fetch('/api/calls', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                id: editingCallId,
                client_id,
                call_type,
                call_date,
                call_time: timeParsed.hhmm,
                call_minutes: Math.round(parseFloat(minsRaw) || 0),
                resolution: $('editResolution').value || null,
                notes: ($('editNotes').value || '').trim() || null,
                hold_minutes: holdVal
            })
        });
        const result = await res.json().catch(() => ({}));
        if (res.ok && result.success) {
            closeEditModal();
            await Promise.all([loadReports(), refreshHistory(), buildMonthChipsFromData()]);
        } else {
            fb.className = 'alert alert-bad';
            fb.innerHTML = `❌ ${esc(result.error || 'No se pudo guardar')}`;
        }
    } catch (e) {
        fb.className = 'alert alert-bad';
        fb.textContent = '❌ Error de red';
    } finally {
        btn.disabled = false;
        btn.textContent = 'Guardar cambios';
    }
}

async function deleteCall(id) {
    if (id == null || id === '') return;
    const r = findCall(id);
    const detail = r ? `\n\n${r.call_date} · ${r._client} · ${r._mins} min` : '';
    if (!confirm(`¿Eliminar esta llamada? Esta acción no se puede deshacer.${detail}`)) return;

    try {
        const res = await fetch(`/api/calls?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
        const result = await res.json().catch(() => ({}));
        if (res.ok && result.success) {
            closeEditModal();
            await Promise.all([loadReports(), refreshHistory(), buildMonthChipsFromData()]);
        } else {
            alert('Error: ' + (result.error || 'no se pudo eliminar'));
        }
    } catch (e) {
        alert('Error de red');
    }
}

async function loadReports() {
    const start = $('filterStart').value;
    const end = $('filterEnd').value;
       if (typeof loadToday === 'function') loadToday();
    if (typeof loadMonth === 'function') loadMonth();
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

let monthChipsKey = null; // caché en memoria de la lista de meses
async function buildMonthChipsFromData() {
    const container = $('monthChips');
    if (monthChipsKey === null) container.innerHTML = '<span style="font-size:0.85rem;color:var(--ink-faint);">Cargando…</span>';
    try {
        const res = await fetch('/api/calls?months=1');
        const months = await res.json();
        if (!Array.isArray(months) || months.length === 0) {
            monthChipsKey = null;
            selectedMonths.clear();
            container.innerHTML = '<span style="font-size:0.85rem;color:var(--ink-faint);">Sin datos aún</span>';
            return;
        }
        // Mismos meses que la vez anterior: se conservan chips y selección, solo se recalcula el pago
        if (months.join() === monthChipsKey) return loadPaymentComparison();
        monthChipsKey = months.join();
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