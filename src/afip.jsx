// Finanzas ▸ AFIP: lo que figura en AFIP («Mis Comprobantes Recibidos») contra lo anotado como facturado y lo que falta reclamar, por local.
// El archivo se baja de AFIP (CSV) y se sube acá; no se conecta a AFIP.
import React, { useState } from "react";
import { fmtDate } from "./comun.js";

var CODIGOS_NC = [3, 8, 13, 21, 43, 53, 110, 112, 113, 114, 115, 119, 120, 203, 208, 213];

function sinTildes(s) { return String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim(); }
function palabras(s) { return sinTildes(s).replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(function (w) { return w.length > 2; }); }

// CSV con comillas; separador ; o , según lo que traiga la primera línea.
export function leerCSV(texto) {
  var t = String(texto || "").replace(/^﻿/, "");
  var primera = t.split(/\r?\n/)[0] || "";
  var sep = (primera.match(/;/g) || []).length >= (primera.match(/,/g) || []).length ? ";" : ",";
  var filas = [], fila = [], cel = "", q = false;
  for (var i = 0; i < t.length; i++) {
    var ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cel += '"'; i++; } else q = false; } else cel += ch; }
    else if (ch === '"') q = true;
    else if (ch === sep) { fila.push(cel); cel = ""; }
    else if (ch === "\n") { fila.push(cel.replace(/\r$/, "")); filas.push(fila); fila = []; cel = ""; }
    else cel += ch;
  }
  if (cel !== "" || fila.length) { fila.push(cel.replace(/\r$/, "")); filas.push(fila); }
  return filas.filter(function (f) { return f.some(function (c) { return String(c).trim() !== ""; }); });
}

// Importes: «1.234,56», «1234,56» o «1234.56».
export function numeroAr(v) {
  var s = String(v == null ? "" : v).replace(/[^\d,.\-]/g, "");
  if (!s) return 0;
  if (s.indexOf(",") !== -1) s = s.replace(/\./g, "").replace(",", ".");
  else if ((s.match(/\./g) || []).length > 1) s = s.replace(/\./g, "");
  var n = parseFloat(s);
  return isNaN(n) ? 0 : n;
}
function fechaIso(v) {
  var s = String(v || "").trim();
  var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return m[1] + "-" + m[2] + "-" + m[3];
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(s); if (m) return m[3] + "-" + m[2].padStart(2, "0") + "-" + m[1].padStart(2, "0");
  return "";
}

// Del archivo de AFIP a una lista de comprobantes: {f: fecha, t: código de tipo, n: «pv-número», c: CUIT emisor, d: emisor, m: total (negativo si es nota de crédito)}.
export function comprobantesDeCSV(texto) {
  var filas = leerCSV(texto);
  if (filas.length < 2) return { error: "El archivo está vacío.", rows: [] };
  var cab = filas[0].map(sinTildes);
  var col = function (re, no) { for (var i = 0; i < cab.length; i++) { if (re.test(cab[i]) && !(no && no.test(cab[i]))) return i; } return -1; };
  var iF = col(/fecha/), iT = col(/^tipo$|tipo de comprobante|tipo comprobante/), iPv = col(/punto de venta|pto/), iN = col(/numero desde|^numero$|nro\.? desde|numero de comprobante/),
      iC = col(/doc.*emisor|cuit.*emisor|nro\.? doc/, /tipo doc/), iD = col(/denominacion|razon social|emisor$/, /doc/), iM = col(/^imp\.? total|^total|importe total/), iTc = col(/tipo de cambio|tipo cambio/);
  if (iF < 0 || iM < 0) return { error: "No encontré las columnas de fecha e importe total. ¿Es el archivo de «Mis Comprobantes Recibidos» en CSV?", rows: [] };
  var rows = [];
  filas.slice(1).forEach(function (f) {
    var fecha = fechaIso(f[iF]); if (!fecha) return;
    var tTxt = iT >= 0 ? String(f[iT] || "") : "", cod = parseInt((tTxt.match(/\d+/) || ["0"])[0], 10) || 0;
    var total = numeroAr(f[iM]); var tc = iTc >= 0 ? numeroAr(f[iTc]) : 1; if (tc > 1.0001) total = total * tc;
    var esNC = CODIGOS_NC.indexOf(cod) !== -1 || /credito/.test(sinTildes(tTxt));
    var pv = iPv >= 0 ? String(f[iPv] || "").replace(/\D/g, "") : "", nro = iN >= 0 ? String(f[iN] || "").replace(/\D/g, "") : "";
    rows.push({ f: fecha, t: cod, n: (pv ? pv.padStart(5, "0") + "-" : "") + (nro ? nro.padStart(8, "0") : ""), c: iC >= 0 ? String(f[iC] || "").replace(/\D/g, "") : "", d: String(iD >= 0 ? f[iD] || "" : "").trim().slice(0, 40), m: Math.round((esNC ? -Math.abs(total) : total) * 100) / 100 });
  });
  if (!rows.length) return { error: "No encontré comprobantes en el archivo.", rows: [] };
  return { rows: rows };
}

// Cruza los comprobantes de AFIP de un mes con los egresos: mismo importe (±$1 o 0,5 %), fecha cercana y, de preferencia, mismo proveedor y CUIT.
export function cruzarAfip(comps, gastos) {
  var usados = {}, res = [];
  var orden = comps.map(function (c, i) { return { c: c, i: i }; }).sort(function (a, b) { return Math.abs(b.c.m) - Math.abs(a.c.m); });
  orden.forEach(function (o) {
    var c = o.c;
    if (c.m < 0) { res[o.i] = { c: c, estado: "nc" }; return; }
    var pa = palabras(c.d), tf = new Date(c.f + "T12:00:00").getTime(), mejor = null, mejorPts = -1;
    gastos.forEach(function (g) {
      if (usados[g.id] || !(parseFloat(g.monto) > 0) || !g.fecha) return;
      var m = parseFloat(g.monto), tol = Math.max(1, c.m * 0.005);
      if (Math.abs(m - c.m) > tol) return;
      var dias = Math.abs(new Date(g.fecha + "T12:00:00").getTime() - tf) / 86400000; if (dias > 60) return;
      var pg = palabras(g.concepto + " " + (g.detalle || "")), com = pa.filter(function (w) { return pg.indexOf(w) !== -1; }).length;
      var pts = com * 10 + (g.facturado ? 6 : 0) + (g.facturado && g.facturacion === c.cuitId ? 4 : 0) - dias / 10;
      if (pts > mejorPts) { mejorPts = pts; mejor = g; }
    });
    if (mejor) { usados[mejor.id] = true; res[o.i] = { c: c, g: mejor, estado: mejor.facturado ? (mejor.facturacion === c.cuitId || !c.cuitId ? "ok" : "otrocuit") : "sinfactura" }; }
    else res[o.i] = { c: c, estado: "nocargada" };
  });
  return { filas: res, usados: usados };
}

export default function PanelAfip(p) {
  var FACT = p.facturacion || [], LOCS = p.locales || [];
  var gastos = (p.gastos || []).filter(function (g) { return g && g.fecha && parseFloat(g.monto) > 0; });
  var fmt = function (n) { return (n < 0 ? "-" : "") + "$" + Math.abs(Math.round(n) || 0).toLocaleString("es-AR"); };
  var guardados = p.comprobantes || {};   // {id: {cuitId, mes, rows}}
  var mesesAfip = [];
  Object.keys(guardados).forEach(function (k) { var m = guardados[k] && guardados[k].mes; if (m && mesesAfip.indexOf(m) === -1) mesesAfip.push(m); });
  mesesAfip.sort().reverse();
  var [mes, setMes] = useState(mesesAfip[0] || new Date().toISOString().slice(0, 7));
  var [cuitSub, setCuitSub] = useState(FACT[0] ? FACT[0].id : "");
  var [previa, setPrevia] = useState(null);
  var [msg, setMsg] = useState("");
  var [abierto, setAbierto] = useState({});
  var carta = { background: "#111", border: "1px solid #1E1E1E", borderRadius: 12, padding: "14px 16px", marginBottom: 12 };
  var btn = function (c) { return { padding: "7px 13px", borderRadius: 8, border: "none", background: c, color: "#fff", fontFamily: "'Inter',sans-serif", fontSize: 12, fontWeight: 700, cursor: "pointer" }; };

  function elegirArchivo(e) {
    var f = e.target.files && e.target.files[0]; if (!f) return;
    var r = new FileReader();
    r.onload = function () {
      var out = comprobantesDeCSV(String(r.result || ""));
      if (out.error) { setPrevia(null); setMsg("⚠️ " + out.error); return; }
      var porMes = {}; out.rows.forEach(function (x) { var m = x.f.slice(0, 7); (porMes[m] = porMes[m] || []).push(x); });
      setPrevia({ nombre: f.name, porMes: porMes, total: out.rows.length }); setMsg("");
    };
    r.readAsText(f, "utf-8");
    e.target.value = "";
  }
  function guardarPrevia() {
    if (!previa || !cuitSub) return;
    var cuit = (FACT.find(function (x) { return x.id === cuitSub; }) || {}).cuit || "";
    Object.keys(previa.porMes).forEach(function (m) {
      p.onSaveMes("afip_" + cuitSub + "_" + m, { cuitId: cuitSub, cuit: cuit, mes: m, rows: previa.porMes[m], cargado: new Date().toISOString() });
    });
    var ms = Object.keys(previa.porMes).sort();
    setMsg("✓ Cargados " + previa.total + " comprobantes (" + ms.join(", ") + ")."); setMes(ms[ms.length - 1]); setPrevia(null);
  }

  // Comprobantes del mes elegido (de todos los CUIT cargados) y su cruce con los egresos.
  var comps = [], cuitsCargados = {};
  Object.keys(guardados).forEach(function (k) {
    var x = guardados[k]; if (!x || x.mes !== mes) return;
    cuitsCargados[x.cuitId] = true;
    (x.rows || []).forEach(function (r) { comps.push({ ...r, cuitId: x.cuitId }); });
  });
  var hayDatos = comps.length > 0;
  var cruce = hayDatos ? cruzarAfip(comps, gastos.filter(function (g) { return g.fecha.slice(0, 7) >= prevMes(mes) && g.fecha.slice(0, 7) <= sigMes(mes); })) : { filas: [], usados: {} };
  var rec = p.reclamos || {};
  var pendiente = function (id) { return rec[id] && rec[id].estado === "pendiente"; };

  // Por local.
  var porProv = {};   // {local: {proveedor: {afip, anotada, reclamar, n}}}
  var tocarP = function (loc, nom) { var L = (porProv[loc] = porProv[loc] || {}); var k = String(nom || "Sin proveedor").trim() || "Sin proveedor"; return (L[k] = L[k] || { afip: 0, anotada: 0, reclamar: 0, n: 0 }); };
  var porLocal = {}; var tocar = function (id) { return (porLocal[id] = porLocal[id] || { afip: 0, anotada: 0, reclamar: 0, nReclamar: 0 }); };
  cruce.filas.forEach(function (x) {
    var loc = x.g && x.estado !== "nc" ? x.g.local : "_sin";
    tocar(loc).afip += x.c.m; var pp = tocarP(loc, loc === "_sin" ? x.c.d : x.g.concepto); pp.afip += x.c.m;
  });
  var anotadasNoAfip = [];
  gastos.forEach(function (g) {
    if (g.fecha.slice(0, 7) !== mes) return;
    if (g.facturado && (!g.facturacion || cuitsCargados[g.facturacion])) {
      tocar(g.local).anotada += parseFloat(g.monto); tocarP(g.local, g.concepto).anotada += parseFloat(g.monto);
      if (!cruce.usados[g.id] && hayDatos) anotadasNoAfip.push(g);
    }
    if (pendiente(g.id) && !g.facturado) { var t = tocar(g.local); t.reclamar += parseFloat(g.monto); t.nReclamar++; var pr = tocarP(g.local, g.concepto); pr.reclamar += parseFloat(g.monto); pr.n++; }
  });
  Object.keys(rec).forEach(function (k) {   // compras a cuenta corriente (no son egresos)
    var r = rec[k]; if (!/^mov_/.test(k) || !r || r.estado !== "pendiente" || String(r.fecha || "").slice(0, 7) !== mes) return;
    var t = tocar(r.local || "_sin"); t.reclamar += parseFloat(r.monto) || 0; t.nReclamar++;
    var pr = tocarP(r.local || "_sin", String(r.concepto || "").replace(/\s·\s(compra|pago)$/, "")); pr.reclamar += parseFloat(r.monto) || 0; pr.n++;
  });
  var ids = LOCS.map(function (l) { return l.id; }).filter(function (id) { return porLocal[id]; });
  if (porLocal._sin) ids.push("_sin");
  var tot = { afip: 0, anotada: 0, reclamar: 0 }; ids.forEach(function (id) { tot.afip += porLocal[id].afip; tot.anotada += porLocal[id].anotada; tot.reclamar += porLocal[id].reclamar; });
  var nombreLocal = function (id) { var l = LOCS.find(function (x) { return x.id === id; }); return id === "_sin" ? "❓ Sin local (no cargadas)" : (l ? (l.emoji || "") + " " + l.nombre : id); };

  var detalleProv = ids.map(function (id) {
    var L = porProv[id] || {}, nombres = Object.keys(L).sort(function (a, b) { return Math.max(L[b].afip, L[b].anotada, L[b].reclamar) - Math.max(L[a].afip, L[a].anotada, L[a].reclamar); });
    return { id: id, nombres: nombres, L: L };
  });
  var listaNoCargada = cruce.filas.filter(function (x) { return x.estado === "nocargada"; });
  var listaSinFactura = cruce.filas.filter(function (x) { return x.estado === "sinfactura"; });
  var listaOtroCuit = cruce.filas.filter(function (x) { return x.estado === "otrocuit"; });
  var listaNC = cruce.filas.filter(function (x) { return x.estado === "nc"; });
  var secc = function (key, titulo, color, n, cuerpo) {
    return (
      <div style={carta}>
        <div onClick={function () { setAbierto({ ...abierto, [key]: !abierto[key] }); }} style={{ cursor: "pointer", fontSize: 13, fontWeight: 800, color: n ? color : "#6E6E6E" }}>{abierto[key] ? "▾" : "▸"} {titulo} ({n})</div>
        {abierto[key] && <div style={{ marginTop: 8 }}>{n === 0 ? <div style={{ fontSize: 12, color: "#6E6E6E" }}>Nada para mostrar.</div> : cuerpo}</div>}
      </div>
    );
  };
  var filaC = function (x, extra) {
    return (
      <div key={x.c.f + x.c.n + x.c.m} style={{ display: "flex", gap: 8, alignItems: "center", padding: "7px 0", borderTop: "1px solid #1A1A1A", flexWrap: "wrap" }}>
        <div style={{ flex: 1, minWidth: 170 }}>
          <div style={{ fontSize: 12.5, fontWeight: 700, color: "#F0EDE8" }}>{x.c.d || "Proveedor"} <span style={{ fontWeight: 400, color: "#8C8C8C" }}>· {x.c.n}</span></div>
          <div style={{ fontSize: 11, color: "#8C8C8C" }}>{fmtDate(x.c.f)}{x.g ? " · egreso: " + x.g.concepto + " (" + nombreLocal(x.g.local).replace(/^\S+\s/, "") + ", " + fmtDate(x.g.fecha) + ")" : ""}</div>
        </div>
        <div style={{ fontSize: 13, fontWeight: 800 }}>{fmt(x.c.m)}</div>
        {extra}
      </div>
    );
  };

  return (
    <div style={{ fontFamily: "'Inter',sans-serif" }}>
      <div style={carta}>
        <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 2 }}>🏛️ AFIP vs. facturado</div>
        <div style={{ fontSize: 11.5, color: "#8C8C8C", lineHeight: 1.5, marginBottom: 10 }}>Subí el archivo de AFIP (<b>Mis Comprobantes ▸ Recibidos ▸ Exportar CSV</b>) de cada CUIT. La app lo cruza con los egresos y te muestra, por local, lo que figura en AFIP, lo anotado como facturado y lo que falta reclamar. No se conecta a AFIP: solo lee el archivo que subís.</div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={cuitSub} onChange={function (e) { setCuitSub(e.target.value); }} style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #2A2A2A", background: "#0F0F0F", color: "#F0EDE8", fontSize: 12.5 }}>
            {FACT.map(function (f) { return <option key={f.id} value={f.id}>{f.razonSocial} — {f.cuit}</option>; })}
          </select>
          <label style={{ ...btn("#1A6B8A"), display: "inline-block" }}>📂 Elegir archivo CSV<input type="file" accept=".csv,text/csv,text/plain" onChange={elegirArchivo} style={{ display: "none" }} /></label>
        </div>
        {previa && (
          <div style={{ marginTop: 10, padding: "10px 12px", borderRadius: 10, border: "1px solid #1A6B8A66", background: "#0A1620", fontSize: 12.5, lineHeight: 1.6 }}>
            <b>{previa.nombre}</b>: {previa.total} comprobantes · {Object.keys(previa.porMes).sort().map(function (m) { return m + " (" + previa.porMes[m].length + ")"; }).join(" · ")}
            <div style={{ fontSize: 11, color: "#8C8C8C" }}>Se guarda para {(FACT.find(function (f) { return f.id === cuitSub; }) || {}).razonSocial}. Si ya había datos de esos meses para ese CUIT, se reemplazan.</div>
            <div style={{ marginTop: 6, display: "flex", gap: 8 }}><button onClick={guardarPrevia} style={btn("#3A7D44")}>Guardar</button><button onClick={function () { setPrevia(null); }} style={btn("#333")}>Cancelar</button></div>
          </div>
        )}
        {msg && <div style={{ fontSize: 12, marginTop: 8, color: msg.indexOf("⚠️") === 0 ? "#E0714A" : "#8FD19A" }}>{msg}</div>}
        {Object.keys(guardados).length > 0 && (
          <div style={{ fontSize: 11, color: "#6E6E6E", marginTop: 8, lineHeight: 1.8 }}>Cargado: {Object.keys(guardados).sort().map(function (k) {
            var x = guardados[k]; var f = FACT.find(function (y) { return y.id === x.cuitId; });
            return <span key={k} style={{ display: "inline-block", marginRight: 8, padding: "1px 7px", borderRadius: 6, background: "#161616" }}>{x.mes} · {f ? f.razonSocial.split(" ")[0] : x.cuitId} · {(x.rows || []).length}
              <span onClick={function () { if (window.confirm("¿Borrar lo cargado de AFIP para " + x.mes + " (" + (f ? f.razonSocial : x.cuitId) + ")?")) p.onBorrarMes(k); }} style={{ cursor: "pointer", marginLeft: 5, color: "#C1440E" }}>✕</span></span>;
          })}</div>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
        <span style={{ fontSize: 12, color: "#8C8C8C" }}>Mes:</span>
        <input type="month" value={mes} onChange={function (e) { if (e.target.value) setMes(e.target.value); }} style={{ padding: "7px 10px", borderRadius: 8, border: "1px solid #2A2A2A", background: "#0F0F0F", color: "#F0EDE8", fontSize: 12.5 }} />
        {mesesAfip.slice(0, 4).map(function (m) { return <button key={m} onClick={function () { setMes(m); }} style={{ ...btn(m === mes ? "#8B2FC9" : "#222"), padding: "6px 10px" }}>{m}</button>; })}
      </div>

      {!hayDatos && <div style={{ ...carta, color: "#D4A017", fontSize: 12.5 }}>Todavía no cargaste datos de AFIP para {mes}. Abajo se ve lo anotado y lo que falta reclamar; subí el archivo para compararlo.</div>}

      <div style={carta}>
        <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>📊 Por local · {mes}</div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5, minWidth: 460 }}>
            <thead><tr style={{ color: "#8C8C8C", fontSize: 10.5, textTransform: "uppercase", letterSpacing: 0.6 }}>
              <th style={{ textAlign: "left", padding: "4px 6px" }}>Local</th><th style={{ textAlign: "right", padding: "4px 6px" }}>Figura en AFIP</th><th style={{ textAlign: "right", padding: "4px 6px" }}>Anotada facturada</th><th style={{ textAlign: "right", padding: "4px 6px" }}>Falta reclamar</th><th style={{ textAlign: "right", padding: "4px 6px" }}>Anotada − AFIP</th>
            </tr></thead>
            <tbody>
              {ids.length === 0 && <tr><td colSpan={5} style={{ padding: 10, color: "#6E6E6E" }}>Sin movimientos en este mes.</td></tr>}
              {ids.map(function (id) {
                var t = porLocal[id], dif = t.anotada - t.afip, hay = hayDatos;
                return <tr key={id} style={{ borderTop: "1px solid #1A1A1A" }}>
                  <td style={{ padding: "7px 6px", fontWeight: 700 }}>{nombreLocal(id)}</td>
                  <td style={{ padding: "7px 6px", textAlign: "right" }}>{hay ? fmt(t.afip) : "—"}</td>
                  <td style={{ padding: "7px 6px", textAlign: "right" }}>{fmt(t.anotada)}</td>
                  <td style={{ padding: "7px 6px", textAlign: "right", color: t.reclamar ? "#D4A017" : "#6E6E6E" }}>{fmt(t.reclamar)}{t.nReclamar ? " (" + t.nReclamar + ")" : ""}</td>
                  <td style={{ padding: "7px 6px", textAlign: "right", color: !hay ? "#6E6E6E" : Math.abs(dif) < 2 ? "#4C9A5A" : "#E0714A", fontWeight: 700 }}>{hay ? fmt(dif) : "—"}</td>
                </tr>;
              })}
              {ids.length > 0 && <tr style={{ borderTop: "2px solid #2A2A2A", fontWeight: 800 }}>
                <td style={{ padding: "7px 6px" }}>Total</td><td style={{ padding: "7px 6px", textAlign: "right" }}>{hayDatos ? fmt(tot.afip) : "—"}</td><td style={{ padding: "7px 6px", textAlign: "right" }}>{fmt(tot.anotada)}</td><td style={{ padding: "7px 6px", textAlign: "right" }}>{fmt(tot.reclamar)}</td><td style={{ padding: "7px 6px", textAlign: "right" }}>{hayDatos ? fmt(tot.anotada - tot.afip) : "—"}</td>
              </tr>}
            </tbody>
          </table>
        </div>
        <div style={{ fontSize: 10.5, color: "#6E6E6E", marginTop: 8, lineHeight: 1.5 }}>El local de cada factura de AFIP sale del egreso con el que coincide (mismo importe, fecha cercana y proveedor parecido). Las que no coinciden con ningún egreso quedan «sin local». Importes con IVA incluido. Las notas de crédito restan.</div>
      </div>

      <div style={carta}>
        <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 2 }}>🚚 Detalle por proveedor · {mes}</div>
        <div style={{ fontSize: 11, color: "#8C8C8C", marginBottom: 8 }}>Tocá un local para ver proveedor por proveedor: lo que figura en AFIP, lo anotado como facturado y lo que falta reclamar.</div>
        {detalleProv.length === 0 && <div style={{ fontSize: 12, color: "#6E6E6E" }}>Sin movimientos en este mes.</div>}
        {detalleProv.map(function (d) {
          var ab = !!abierto["prov_" + d.id], t = porLocal[d.id];
          return (
            <div key={d.id} style={{ borderTop: "1px solid #1A1A1A" }}>
              <div onClick={function () { setAbierto({ ...abierto, ["prov_" + d.id]: !ab }); }} style={{ cursor: "pointer", padding: "9px 2px", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ flex: 1, minWidth: 140, fontSize: 13, fontWeight: 800 }}>{ab ? "▾" : "▸"} {nombreLocal(d.id)} <span style={{ fontWeight: 400, color: "#8C8C8C", fontSize: 11 }}>· {d.nombres.length} proveedor{d.nombres.length === 1 ? "" : "es"}</span></span>
                <span style={{ fontSize: 11, color: "#8C8C8C" }}>{hayDatos ? "AFIP " + fmt(t.afip) + " · " : ""}facturado {fmt(t.anotada)} · <span style={{ color: t.reclamar ? "#D4A017" : "#8C8C8C" }}>a reclamar {fmt(t.reclamar)}</span></span>
              </div>
              {ab && (
                <div style={{ overflowX: "auto", paddingBottom: 8 }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12, minWidth: 440 }}>
                    <thead><tr style={{ color: "#6E6E6E", fontSize: 10, textTransform: "uppercase" }}><th style={{ textAlign: "left", padding: "3px 6px" }}>Proveedor</th><th style={{ textAlign: "right", padding: "3px 6px" }}>AFIP</th><th style={{ textAlign: "right", padding: "3px 6px" }}>Facturado</th><th style={{ textAlign: "right", padding: "3px 6px" }}>A reclamar</th></tr></thead>
                    <tbody>{d.nombres.map(function (n) {
                      var x = d.L[n];
                      return <tr key={n} style={{ borderTop: "1px solid #161616" }}>
                        <td style={{ padding: "5px 6px" }}>{n}</td>
                        <td style={{ padding: "5px 6px", textAlign: "right", color: hayDatos ? "#F0EDE8" : "#6E6E6E" }}>{hayDatos ? fmt(x.afip) : "—"}</td>
                        <td style={{ padding: "5px 6px", textAlign: "right" }}>{fmt(x.anotada)}</td>
                        <td style={{ padding: "5px 6px", textAlign: "right", color: x.reclamar ? "#D4A017" : "#6E6E6E" }}>{fmt(x.reclamar)}{x.n ? " (" + x.n + ")" : ""}</td>
                      </tr>;
                    })}</tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {hayDatos && secc("nocargada", "🔴 Figuran en AFIP y no están cargadas en Egresos", "#E0714A", listaNoCargada.length, listaNoCargada.map(function (x) { return filaC(x); }))}
      {hayDatos && secc("sinfactura", "🟡 Figuran en AFIP pero el egreso está cargado sin factura", "#D4A017", listaSinFactura.length, listaSinFactura.map(function (x) {
        return filaC(x, <button onClick={function () { if (window.confirm("Marcar «" + x.g.concepto + "» (" + fmt(x.g.monto) + ") como facturada a " + ((FACT.find(function (f) { return f.id === x.c.cuitId; }) || {}).razonSocial || "") + "?" + (pendiente(x.g.id) ? "\n\nTambién se da por recibida la factura que había que reclamar." : ""))) p.onMarcarFacturada(x.g, x.c.cuitId, x.c.f); }} style={btn("#3A7D44")}>Marcar facturada</button>);
      }))}
      {hayDatos && secc("otrocuit", "🟠 Cargadas como facturadas a otro CUIT", "#E07B00", listaOtroCuit.length, listaOtroCuit.map(function (x) { return filaC(x, <span style={{ fontSize: 11, color: "#E07B00" }}>en Egresos figura a {(FACT.find(function (f) { return f.id === x.g.facturacion; }) || {}).razonSocial || "otro CUIT"}</span>); }))}
      {hayDatos && secc("noafip", "🔵 Anotadas como facturadas que no aparecen en AFIP", "#4CB6DC", anotadasNoAfip.length, anotadasNoAfip.map(function (g) {
        return <div key={g.id} style={{ display: "flex", gap: 8, padding: "7px 0", borderTop: "1px solid #1A1A1A", fontSize: 12.5 }}><div style={{ flex: 1 }}><b>{g.concepto}</b> <span style={{ color: "#8C8C8C" }}>· {nombreLocal(g.local).replace(/^\S+\s/, "")} · {fmtDate(g.fecha)}</span></div><b>{fmt(g.monto)}</b></div>;
      }))}
      {hayDatos && listaNC.length > 0 && secc("nc", "↩️ Notas de crédito del mes", "#8C8C8C", listaNC.length, listaNC.map(function (x) { return filaC(x); }))}
    </div>
  );
}

function prevMes(m) { var a = m.split("-"), d = new Date(parseInt(a[0], 10), parseInt(a[1], 10) - 2, 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }
function sigMes(m) { var a = m.split("-"), d = new Date(parseInt(a[0], 10), parseInt(a[1], 10), 1); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0"); }
