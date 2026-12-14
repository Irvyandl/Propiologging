function jsonRes(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { "Content-Type": "application/json" }
    });
}

export async function onRequestGet({ env }) {
    try {
        const { results } = await env.DB.prepare(`
            SELECT c.client_id, cl.alias, cl.notes, c.calls, c.minutes, c.last_date
            FROM (
                SELECT TRIM(client_id) AS client_id, COUNT(*) AS calls,
                       SUM(call_minutes) AS minutes, MAX(call_date) AS last_date
                FROM client_calls
                WHERE TRIM(client_id) != ''
                GROUP BY TRIM(client_id)
            ) c
            LEFT JOIN clients cl ON cl.client_id = c.client_id
            ORDER BY c.last_date DESC, c.client_id
        `).all();
        return jsonRes(results || []);
    } catch (e) {
        return jsonRes({ error: e.message }, 500);
    }
}

export async function onRequestPut({ request, env }) {
    try {
        const body = await request.json();
        const clientId = String(body.client_id || '').trim();
        if (!clientId) return jsonRes({ error: "Falta client_id" }, 400);
        const alias = String(body.alias || '').trim().slice(0, 80) || null;
        const notes = String(body.notes || '').trim().slice(0, 300) || null;

        const info = await env.DB.prepare(
            "UPDATE clients SET alias = ?, notes = ?, updated_at = datetime('now') WHERE client_id = ?"
        ).bind(alias, notes, clientId).run();

        if (!info.meta.changes) {
            await env.DB.prepare(
                "INSERT INTO clients (client_id, alias, notes, updated_at) VALUES (?, ?, ?, datetime('now'))"
            ).bind(clientId, alias, notes).run();
        }
        return jsonRes({ success: true });
    } catch (e) {
        return jsonRes({ error: e.message }, 500);
    }
}