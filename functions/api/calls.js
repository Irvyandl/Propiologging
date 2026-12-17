// Archivo: functions/api/calls.js

const TARIFA = 0.10;
const RESOLUTIONS = ['completed', 'dropped', 'transferred', 'follow_up'];

// hold_minutes es solo una métrica interna: NUNCA entra en call_minutes ni en earnings.
function parseHold(value) {
    const n = parseFloat(value);
    return Number.isFinite(n) && n > 0 ? Math.round(n * 10) / 10 : 0;
}
function jsonRes(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json" }
    });
}

export async function onRequestPost(context) {
    try {
        const { request, env } = context;
        const body = await request.json();

        const clientId = (body.client_id == null ? '' : String(body.client_id)).trim();
        if (!clientId || !body.call_date || !body.call_time) {
            return jsonRes({ error: "Faltan campos obligatorios (client_id, call_date, call_time)" }, 400);
        }

        const callMinutes = parseFloat(body.call_minutes) || 0;
        const earnings = callMinutes * TARIFA;
        const resolution = RESOLUTIONS.includes(body.resolution) ? body.resolution : null;
        const notes = (body.notes == null ? '' : String(body.notes)).trim().slice(0, 300) || null;
        const callType = (body.call_type == null ? '' : String(body.call_type)).trim() || null;

          const holdMinutes = parseHold(body.hold_minutes);
        if (holdMinutes > callMinutes) {
            return jsonRes({ error: "Los minutos en Hold no pueden superar los minutos en llamada" }, 400);
        }

        const info = await env.DB.prepare(
            `INSERT INTO client_calls (client_id, call_type, call_date, call_time, call_minutes, earnings, resolution, notes, hold_minutes)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
             WHERE NOT EXISTS (SELECT 1 FROM client_calls WHERE call_date = ? AND ${SQL_NORM_TIME} = ?)`
        ).bind(
            clientId,
            callType,
            body.call_date,
            body.call_time,
            callMinutes,
            earnings,
                       resolution,
            notes,
            holdMinutes,
            body.call_date,
            normTime(body.call_time)
        ).run();

        if (!info.meta?.changes) {
            return jsonRes({ error: `Llamada duplicada: ya existe una el ${body.call_date} a las ${normTime(body.call_time)}. No se guardó.` }, 409);
        }

        return jsonRes({
            success: true,
            id: info.meta?.last_row_id ?? null,
            earnings
        });
    } catch (e) {
        console.error("Error en POST /api/calls:", e.message);
        return jsonRes({ error: e.message }, 500);
    }
}

// HH:MM normalizado, con la misma regla diurna de la app (01–05 h se leen como PM)
function normTime(raw) {
    const m = String(raw == null ? '' : raw).trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return String(raw).trim();
    let h = parseInt(m[1], 10);
    if (h >= 1 && h <= 5) h += 12;
    return `${String(h).padStart(2, '0')}:${m[2]}`;
}
// El mismo cálculo sobre la columna call_time (para comparar en SQL)
const SQL_NORM_TIME = `printf('%02d:%s',
    CASE WHEN CAST(call_time AS INTEGER) BETWEEN 1 AND 5 THEN CAST(call_time AS INTEGER) + 12 ELSE CAST(call_time AS INTEGER) END,
    substr(call_time, instr(call_time, ':') + 1, 2))`;

// Editar una llamada (PUT /api/calls)  ·  body: { id, client_id, call_type, call_date, call_time, call_minutes, resolution, notes }
export async function onRequestPut(context) {
    try {
        const { request, env } = context;
        const body = await request.json();

        const id = parseInt(body.id, 10);
        if (!id) return jsonRes({ error: "Falta id" }, 400);

        const clientId = (body.client_id == null ? '' : String(body.client_id)).trim();
        if (!clientId || !body.call_date || !body.call_time) {
            return jsonRes({ error: "Faltan campos obligatorios (client_id, call_date, call_time)" }, 400);
        }

        const callMinutes = parseFloat(body.call_minutes) || 0;
        const earnings = callMinutes * TARIFA;
        const resolution = RESOLUTIONS.includes(body.resolution) ? body.resolution : null;
      const notes = (body.notes == null ? '' : String(body.notes)).trim().slice(0, 300) || null;
        const callType = (body.call_type == null ? '' : String(body.call_type)).trim() || null;
        const holdMinutes = parseHold(body.hold_minutes);

        if (holdMinutes > callMinutes) {
            return jsonRes({ error: "Los minutos en Hold no pueden superar los minutos en llamada" }, 400);
        }

        const info = await env.DB.prepare(
            `UPDATE client_calls
             SET client_id = ?, call_type = ?, call_date = ?, call_time = ?, call_minutes = ?, earnings = ?, resolution = ?, notes = ?, hold_minutes = ?
             WHERE id = ?`
        ).bind(clientId, callType, body.call_date, body.call_time, callMinutes, earnings, resolution, notes, holdMinutes, id).run();

        if (!info.meta.changes) return jsonRes({ error: "Llamada no encontrada" }, 404);
        return jsonRes({ success: true, id, earnings });
    } catch (e) {
        console.error("Error en PUT /api/calls:", e.message);
        return jsonRes({ error: e.message }, 500);
    }
    }


// Eliminar una llamada (DELETE /api/calls?id=123)
export async function onRequestDelete(context) {
    try {
        const { request, env } = context;
        const id = parseInt(new URL(request.url).searchParams.get('id'), 10);
        if (!id) return jsonRes({ error: "Falta id" }, 400);

        const info = await env.DB.prepare("DELETE FROM client_calls WHERE id = ?").bind(id).run();
        if (!info.meta.changes) return jsonRes({ error: "Llamada no encontrada" }, 404);
        return jsonRes({ success: true, id });
    } catch (e) {
        console.error("Error en DELETE /api/calls:", e.message);
        return jsonRes({ error: e.message }, 500);
    }
}

export async function onRequestGet(context) {
    const { env, request } = context;
    const url = new URL(request.url);
    const start = url.searchParams.get('start');
    const end = url.searchParams.get('end');

    try {
        // Lista de meses con datos: salta de mes en mes por el índice (~1 lectura por mes)
        if (url.searchParams.get('months') === '1') {
            const { results } = await env.DB.prepare(`
                WITH RECURSIVE m(month) AS (
                    SELECT substr(MAX(call_date), 1, 7) FROM client_calls
                    UNION ALL
                    SELECT substr((SELECT MAX(call_date) FROM client_calls WHERE call_date < m.month || '-01'), 1, 7)
                    FROM m WHERE m.month IS NOT NULL
                )
                SELECT month FROM m WHERE month IS NOT NULL
            `).all();
            return jsonRes((results || []).map(r => r.month));
        }

        let query = "SELECT * FROM client_calls ORDER BY call_date DESC, call_time DESC LIMIT 500";
        let params = [];
        
        if (start && end) {
            query = "SELECT * FROM client_calls WHERE call_date >= ? AND call_date <= ? ORDER BY call_date ASC, call_time ASC";
            params = [start, end];
        }

        const { results } = await env.DB.prepare(query).bind(...params).all();
        return new Response(JSON.stringify(results || []), {
            headers: { "Content-Type": "application/json" }
        });
    } catch (e) {
        console.error("Error en GET /api/calls:", e.message);
        return new Response(JSON.stringify({ error: e.message }), { 
            status: 500,
            headers: { "Content-Type": "application/json" }
        });
    }
}
