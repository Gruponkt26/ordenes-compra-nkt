// Aviso diario del Calendario: cada mañana (lo dispara el cron de Vercel, ver vercel.json) manda una notificación con lo que hay anotado para
// ese día y cuántas tareas quedaron atrasadas, a quien cargó cada nota. Usa las mismas variables VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY que el chat
// y los dispositivos suscriptos de la tabla pautas (ámbito "push_sub"). Se manda una sola vez por día aunque se llame dos veces.
// Opcional: si en Vercel se define CRON_SECRET, sólo responde a quien lo manda (Vercel lo manda solo en sus crons).

const webpush = require("web-push");
const SURL = "https://qcfwqnqtrqyjdfvakwxt.supabase.co";
const SKEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFjZndxbnF0cnF5amRmdmFrd3h0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1NzYxODMsImV4cCI6MjA5NjE1MjE4M30.Zh5jN_oGXde0JGBJ_NTBn5Mkr2m6lI3VPjAsqrzd6Gc";
const H = { "apikey": SKEY, "Authorization": "Bearer " + SKEY, "Content-Type": "application/json" };

async function pedir(ruta, opciones) {
  return fetch(SURL + "/rest/v1/" + ruta, Object.assign({ headers: H }, opciones || {}));
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET" && req.method !== "POST") return res.status(405).json({ error: "Método no permitido." });
  const secreto = String(process.env.CRON_SECRET || "").trim();
  if (secreto && req.headers["authorization"] !== "Bearer " + secreto) return res.status(401).json({ error: "No autorizado." });
  const pub = String(process.env.VAPID_PUBLIC_KEY || "").trim();
  const priv = String(process.env.VAPID_PRIVATE_KEY || "").trim();
  if (!pub || !priv) {
    return res.status(500).json({ error: "Faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en las variables de entorno de Vercel." });
  }

  try {
    webpush.setVapidDetails("https://ordenes-compra-nkt.vercel.app", pub, priv);
    // Hora de Argentina (UTC-3): el día se cuenta ahí, no en UTC.
    const hoy = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);

    const okId = "pushok_cal_" + hoy;
    const rok = await pedir("pautas?id=eq." + encodeURIComponent(okId) + "&select=id");
    const yaHecho = await rok.json();
    if (Array.isArray(yaHecho) && yaHecho.length) return res.status(200).json({ enviados: 0, motivo: "ya avisado hoy" });

    const rc = await pedir("pautas?ambito=eq.calendario&select=id,texto,usuario");
    const filas = await rc.json();
    // Por usuario: lo de hoy y las tareas atrasadas.
    const porUsuario = {};
    for (const f of (Array.isArray(filas) ? filas : [])) {
      let d = null;
      try { d = JSON.parse(f.texto); } catch (e) {}
      if (!d || !d.fecha || !d.titulo || d.hecho) continue;
      const u = f.usuario || "";
      if (!u) continue;
      const x = porUsuario[u] || (porUsuario[u] = { hoy: [], atrasadas: 0 });
      if (d.fecha === hoy) x.hoy.push({ hora: d.hora || "", titulo: String(d.titulo) });
      else if (d.tipo === "tarea" && d.fecha < hoy) x.atrasadas++;
    }
    const usuarios = Object.keys(porUsuario).filter(function (u) { return porUsuario[u].hoy.length > 0 || porUsuario[u].atrasadas > 0; });
    if (usuarios.length === 0) return res.status(200).json({ enviados: 0, motivo: "nada para avisar" });

    const ahora = new Date().toISOString();
    await pedir("pautas", {
      method: "POST",
      headers: Object.assign({}, H, { "Prefer": "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify({ id: okId, ambito: "chat_push_ok", texto: "", usuario: "calendario", created_at: ahora, updated_at: ahora }),
    });

    const rs = await pedir("pautas?ambito=eq.push_sub&select=id,texto,usuario");
    const subs = await rs.json();
    let enviados = 0;
    for (const s of (Array.isArray(subs) ? subs : [])) {
      const info = porUsuario[s.usuario];
      if (!info || !(info.hoy.length > 0 || info.atrasadas > 0)) continue;
      let d = null;
      try { d = JSON.parse(s.texto); } catch (e) {}
      if (!d || !d.sub || !d.sub.endpoint) continue;
      const lista = info.hoy.sort(function (a, b) { return String(a.hora || "99").localeCompare(String(b.hora || "99")); })
        .map(function (e) { return (e.hora ? e.hora + " " : "") + e.titulo; });
      const partes = [];
      if (lista.length) partes.push(lista.join(" · "));
      if (info.atrasadas) partes.push("⚠️ " + info.atrasadas + " tarea" + (info.atrasadas === 1 ? "" : "s") + " atrasada" + (info.atrasadas === 1 ? "" : "s"));
      const aviso = JSON.stringify({
        title: lista.length ? "🗓️ Hoy en el calendario (" + lista.length + ")" : "🗓️ Tareas atrasadas",
        body: partes.join("\n").slice(0, 200),
        tag: "calendario_" + hoy,
        url: "/",
      });
      try {
        await webpush.sendNotification(d.sub, aviso, { TTL: 60 * 60 * 12 });
        enviados++;
      } catch (e) {
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          await pedir("pautas?id=eq." + encodeURIComponent(s.id), { method: "DELETE" });
        } else {
          console.error("push-calendario:", e && e.statusCode, e && e.body);
        }
      }
    }
    return res.status(200).json({ enviados, usuarios: usuarios.length });
  } catch (e) {
    console.error("push-calendario:", e);
    return res.status(500).json({ error: "No se pudo avisar." });
  }
};

module.exports.config = { maxDuration: 30 };
