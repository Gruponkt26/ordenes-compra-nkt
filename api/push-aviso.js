// Avisos del equipo (Aviso a todos) con la app cerrada (Web Push).
//
// La app llama acá después de guardar un aviso, mandando solo el id. El título y el texto se leen de la base
// (no se confía en lo que manda el navegador), solo se avisa de avisos recientes y una única vez. Usa las mismas
// variables VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY que el chat, y los dispositivos suscriptos de la tabla pautas (ámbito "push_sub").

const webpush = require("web-push");
const SURL = "https://qcfwqnqtrqyjdfvakwxt.supabase.co";
const SKEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFjZndxbnF0cnF5amRmdmFrd3h0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1NzYxODMsImV4cCI6MjA5NjE1MjE4M30.Zh5jN_oGXde0JGBJ_NTBn5Mkr2m6lI3VPjAsqrzd6Gc";
const H = { "apikey": SKEY, "Authorization": "Bearer " + SKEY, "Content-Type": "application/json" };
const CANAL_TODOS = "chat_todos";
const CANAL_PRIV = "chat_priv_sofia_oficina";

async function pedir(ruta, opciones) {
  const r = await fetch(SURL + "/rest/v1/" + ruta, Object.assign({ headers: H }, opciones || {}));
  return r;
}

module.exports = async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "Usá POST." });
  const pub = String(process.env.VAPID_PUBLIC_KEY || "").trim();
  const priv = String(process.env.VAPID_PRIVATE_KEY || "").trim();
  if (!pub || !priv) {
    return res.status(500).json({ error: "Faltan VAPID_PUBLIC_KEY y VAPID_PRIVATE_KEY en las variables de entorno de Vercel." });
  }

  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch (e) { body = null; } }
  const id = body && String(body.id || "");
  if (!id || !/^aviso_[A-Za-z0-9_-]{1,60}$/.test(id)) return res.status(400).json({ error: "Aviso inválido." });

  try {
    webpush.setVapidDetails("https://ordenes-compra-nkt.vercel.app", pub, priv);

    const ra = await pedir("pautas?id=eq." + encodeURIComponent(id) + "&select=id,ambito,texto,usuario,created_at");
    const filas = await ra.json();
    const av = Array.isArray(filas) ? filas[0] : null;
    if (!av || av.ambito !== "aviso_todos") return res.status(404).json({ error: "No encontré ese aviso." });
    if (Date.now() - new Date(av.created_at).getTime() > 3 * 60 * 1000) {
      return res.status(200).json({ enviados: 0, motivo: "viejo" });
    }
    let dato = null;
    try { dato = JSON.parse(av.texto); } catch (e) {}
    if (!dato || !String(dato.titulo || "").trim()) return res.status(400).json({ error: "El aviso no tiene título." });

    // Un aviso se manda una sola vez, aunque se llame dos veces.
    const okId = "pushok_" + id;
    const rok = await pedir("pautas?id=eq." + encodeURIComponent(okId) + "&select=id");
    const yaHecho = await rok.json();
    if (Array.isArray(yaHecho) && yaHecho.length) return res.status(200).json({ enviados: 0, motivo: "ya avisado" });
    const ahora = new Date().toISOString();
    await pedir("pautas", {
      method: "POST",
      headers: Object.assign({}, H, { "Prefer": "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify({ id: okId, ambito: "chat_push_ok", texto: "", usuario: av.usuario, created_at: ahora, updated_at: ahora }),
    });

    const rs = await pedir("pautas?ambito=eq.push_sub&select=id,texto,usuario");
    const subs = await rs.json();
    const aviso = JSON.stringify({
      title: "📢 " + String(dato.titulo).slice(0, 80),
      body: String(dato.texto || "").slice(0, 140),
      tag: "aviso_todos",
      url: "/",
    });

    let enviados = 0;
    for (const s of (Array.isArray(subs) ? subs : [])) {
      if (s.usuario === av.usuario) continue;
      let d = null;
      try { d = JSON.parse(s.texto); } catch (e) {}
      if (!d || !d.sub || !d.sub.endpoint) continue;
      try {
        await webpush.sendNotification(d.sub, aviso, { TTL: 60 * 60 * 24 });
        enviados++;
      } catch (e) {
        // El dispositivo ya no existe (desinstaló la app o quitó el permiso): se borra.
        if (e && (e.statusCode === 404 || e.statusCode === 410)) {
          await pedir("pautas?id=eq." + encodeURIComponent(s.id), { method: "DELETE" });
        } else {
          console.error("push-aviso:", e && e.statusCode, e && e.body);
        }
      }
    }
    return res.status(200).json({ enviados });
  } catch (e) {
    console.error("push-aviso:", e);
    return res.status(500).json({ error: "No se pudo avisar." });
  }
};

module.exports.config = { maxDuration: 30 };
