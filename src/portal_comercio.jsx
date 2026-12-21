// Portal de los comercios adheridos de la comunidad (/comercio/?c=ID&k=CODIGO).
// El comercio entra con su link privado, completa su información y sus promos, y manda los cambios a revisión:
// no se publican hasta que administración los aprueba (Administración → Comunidad → Comercios adheridos).
import React, { useState, useEffect } from "react";
import { descargarPlaca } from "./placa_comercio.js";
import { descargarCartel } from "./cartel_comercio.js";
import { SURL, SH } from "./comun.js";
import { linkWsp, leerPauta, achicarLogo, subirLogoComercio, TarjetaComercio, cargarNovedadesComercios, cargarSociosPorComercio, semanaClave, achicarFotoNov, subirFotoNovedad, fechaCorta, promoVigente, normCodigo, estadoCupon, renovarCupon, reactivarCupon, cargarConfigGrupo, otorgarJugada, cargarOfertasPremio, cargarPremios, cargarSorteos, premiosDelMes, guardarFila, cargarCanjesComercios, resumenCanjes, cargarOpinionesComercios, resumenOpiniones, detalleOpinion, PREGUNTAS_COMERCIO, leerMenu, contarSociosComunidad, armarReporteComercio, textoReporteComercio, mesAnteriorClave, nombreMesClave, mesClave, normBono, bonoActivo, cargarBonosComercio, promoDias, promoCuando, promoAhora } from "./grupo.jsx";

var CAMPOS = ["nombre", "desc", "direccion", "horarios", "wsp", "carta", "menu", "regalo_qr", "instagram", "color", "logo", "beneficio", "promo_desde", "promo_hasta", "promo_cond", "promo_dias", "promo_h1", "promo_h2"];
var PAUTAS = [
  "Respeto el beneficio que publico, en las condiciones que publico, a todo socio que muestre su cupón.",
  "Atiendo al socio igual que a cualquier otro cliente.",
  "No cobro de más ni pongo condiciones extra por usar el cupón.",
  "Mantengo mi información y mis promos al día (horarios, vigencia, condiciones).",
  "Respondo a administración dentro de las 48 horas ante un reclamo.",
  "Aporto al menos un premio por mes para el sorteo de la comunidad.",
  "Entiendo que administración puede pausar mi tarjeta si no se cumplen estas pautas.",
];
function hoyISO() { var h = new Date(); return h.getFullYear() + "-" + String(h.getMonth() + 1).padStart(2, "0") + "-" + String(h.getDate()).padStart(2, "0"); }

// Carga de la carta: una fila por producto (categoría opcional, nombre y precio). Se guarda como un texto JSON en el campo «menu».
function EditorMenu(props) {
  var [filas, setFilas] = useState(function () { var l = leerMenu(props.valor); return l.length ? l : []; });
  function emitir(l) { setFilas(l); props.onChange(JSON.stringify(l.filter(function (x) { return String(x.n || "").trim(); }).map(function (x) { return { c: String(x.c || "").trim(), n: String(x.n).trim().slice(0, 60), p: Math.max(0, Number(x.p) || 0) }; }))); }
  function cambiar(i, k, v) { var l = filas.map(function (x, j) { return j === i ? { ...x, [k]: v } : x; }); emitir(l); }
  var cats = []; filas.forEach(function (x) { if (x.c && cats.indexOf(x.c) < 0) cats.push(x.c); });
  var inp = props.inp;
  return (
    <div>
      <datalist id="cats-menu">{cats.map(function (c) { return <option key={c} value={c} />; })}</datalist>
      {filas.map(function (x, i) {
        return (
          <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 92px 34px", gap: 6, marginBottom: 6 }}>
            <input value={x.n} onChange={function (e) { cambiar(i, "n", e.target.value); }} placeholder="Producto" maxLength={60} style={inp} />
            <input value={x.p === 0 && !x.n ? "" : x.p} onChange={function (e) { cambiar(i, "p", e.target.value.replace(/[^\d.]/g, "")); }} inputMode="numeric" placeholder="Precio $" style={inp} />
            <button type="button" onClick={function () { emitir(filas.filter(function (_, j) { return j !== i; })); }} title="Quitar" style={{ border: "1px solid #2A2A2A", background: "none", color: "#E0714A", borderRadius: 10, cursor: "pointer", fontSize: 16 }}>✕</button>
            <input list="cats-menu" value={x.c} onChange={function (e) { cambiar(i, "c", e.target.value); }} placeholder="Categoría (ej: Cafés, Tortas) — opcional" style={{ ...inp, gridColumn: "1 / -1", fontSize: 13, padding: "8px 12px" }} />
          </div>
        );
      })}
      <button type="button" onClick={function () { if (filas.length < 80) emitir(filas.concat([{ c: filas.length ? filas[filas.length - 1].c : "", n: "", p: "" }])); }} style={{ padding: "9px 14px", borderRadius: 10, border: "1px dashed #3A3A3A", background: "none", color: "#B8B8B8", fontFamily: "inherit", fontSize: 13, fontWeight: 700, cursor: "pointer" }}>+ Agregar producto</button>
    </div>
  );
}
export default function PortalComercio() {
  var q = new URLSearchParams(window.location.search);
  var id = q.get("c") || "", clave = q.get("k") || "";
  var inv = q.get("i") || "";                       // invitación para un comercio NUEVO (formulario vacío): /comercio/?i=CODIGO
  var abierta = q.has("alta");                      // formulario abierto, sin invitación: /comercio/?alta=1 (el botón de la página de Comunidad)
  var modoAlta = (!!inv || abierta) && !id;
  var [altaKey, setAltaKey] = useState(inv);        // con qué clave se guarda la solicitud (la invitación, o una propia si el formulario es abierto)
  var [wspAdm, setWspAdm] = useState("");           // WhatsApp de administración, para avisar que se mandó la solicitud
  var [altaRow, setAltaRow] = useState(null);       // la solicitud de alta que ya mandó este comercio: {datos, comercio_id, estado, motivo}
  var [altaLink, setAltaLink] = useState("");       // su link permanente, cuando ya lo aprobaron
  var [idAlta] = useState(function () { return "com_" + Date.now(); });
  var [estado, setEstado] = useState("cargando");   // cargando | invalido | ok
  var [pub, setPub] = useState(null);                 // lo que está publicado
  var [cambio, setCambio] = useState(null);           // el último pedido de cambio: {datos, estado, enviado_at, motivo}
  var [form, setForm] = useState({});
  var [acepta, setAcepta] = useState(false);
  var [subiendo, setSubiendo] = useState(false);
  var [enviando, setEnviando] = useState(false);
  var [msg, setMsg] = useState("");
  var [error, setError] = useState("");
  var [novs, setNovs] = useState([]);                       // las novedades que mandó este comercio
  var [nov, setNov] = useState({ titulo: "", texto: "", foto_url: "", hasta: "", repetir: false });
  var [subiendoFoto, setSubiendoFoto] = useState(false);
  var [enviandoNov, setEnviandoNov] = useState(false);
  var [msgNov, setMsgNov] = useState("");
  var [errorNov, setErrorNov] = useState("");
  var [vista, setVista] = useState("tarjeta");               // tarjeta | canje | numeros
  var [codigo, setCodigo] = useState("");
  var [bonoC, setBonoC] = useState(null);                     // el regalo de bienvenida (REG-XXXX) que se está mirando para entregar
  var [cuponC, setCuponC] = useState(null);                   // el cupón que se está mirando para canjear
  var [msgC, setMsgC] = useState("");
  var [ocupadoC, setOcupadoC] = useState(false);
  var [montoC, setMontoC] = useState("");
  var [ofertas, setOfertas] = useState([]);       // los premios que este comercio ofreció para el sorteo
  var [premiosTodos, setPremiosTodos] = useState([]);
  var [sorteosHechos, setSorteosHechos] = useState([]);
  var [ticketsOn, setTicketsOn] = useState(false);
  var [of, setOf] = useState({ premio: "", cond: "", fecha: "" });
  var [enviandoOf, setEnviandoOf] = useState(false);
  var [msgOf, setMsgOf] = useState("");
  var [msgLink, setMsgLink] = useState("");
  var [msgRep, setMsgRep] = useState("");
  var [mesRep, setMesRep] = useState("actual");               // el reporte del mes: "actual" o "pasado"
  var [totalSocios, setTotalSocios] = useState(null);         // cuántos socios tiene la comunidad en total
  var [sociosQR, setSociosQR] = useState({ total: 0, mes: 0 });   // socios que se sumaron escaneando el QR de este comercio
  var [haciendoCartel, setHaciendoCartel] = useState(false);
  var [haciendoPlaca, setHaciendoPlaca] = useState("");   // "post" | "historia" mientras se arma la imagen
  var [msgPlaca, setMsgPlaca] = useState("");
  // Ofrecer un premio para el sorteo: queda pendiente hasta que administración lo aprueba (entonces se crea como un sorteo de este comercio).
  function ofrecerPremio() {
    var prem = of.premio.trim();
    if (prem.length < 3) { setMsgOf("Escribí cuál es el premio."); return; }
    if (ofertas.filter(function (x) { return x.comercio_id === id && x.estado === "pendiente"; }).length >= 5) { setMsgOf("Ya tenés 5 premios esperando aprobación. Esperá a que administración los revise."); return; }
    setEnviandoOf(true); setMsgOf("");
    var oid = "ofpre_" + id + "_" + Date.now(), reg = { comercio_id: id, comercio_nombre: (pub && pub.nombre) || "", premio: prem.slice(0, 120), cond: of.cond.trim().slice(0, 300), fecha_sugerida: of.fecha || "", estado: "pendiente", enviado_at: new Date().toISOString() };
    guardarFila(oid, "grupo_oferta_premio", reg).then(function (ok) {
      setEnviandoOf(false);
      if (!ok) { setMsgOf("No se pudo enviar. Probá de nuevo."); return; }
      setOfertas(function (l) { return [{ id: oid, ...reg }].concat(l); }); setOf({ premio: "", cond: "", fecha: "" });
      setMsgOf("✓ Enviado. Administración lo revisa y, si lo aprueba, aparece como un sorteo de tu comercio.");
    });
  }
  function bajarCartel() {
    setHaciendoCartel(true); setMsgPlaca("");
    descargarCartel(pub, id).then(function () { setHaciendoCartel(false); setMsgPlaca("✓ Listo, se bajó el cartel."); setTimeout(function () { setMsgPlaca(""); }, 5000); },
      function () { setHaciendoCartel(false); setMsgPlaca("No se pudo armar el cartel. Probá de nuevo."); });
  }
  function bajarPlaca(formato) {
    setHaciendoPlaca(formato); setMsgPlaca("");
    descargarPlaca(pub, formato, id).then(function () { setHaciendoPlaca(""); setMsgPlaca("✓ Listo, se bajó la imagen."); setTimeout(function () { setMsgPlaca(""); }, 5000); },
      function () { setHaciendoPlaca(""); setMsgPlaca("No se pudo armar la imagen. Probá de nuevo."); });
  }
  var [opiniones, setOpiniones] = useState([]);                // las opiniones de los socios sobre este comercio
  var [canjes, setCanjes] = useState([]);                     // los canjes de este comercio

  useEffect(function () {
    document.title = "Portal de comercios · Comunidad PA Gastronómica";
    cargarConfigGrupo().then(function (cfg) { setWspAdm((cfg && cfg.wspAdmin) || ((cfg && cfg.locales && cfg.locales.l1) || {}).wsp || ""); });
    if (modoAlta) {
      (async function () {
        var clave2 = inv;
        if (inv) { var invi = await leerPauta("cominv_" + inv); if (!invi) { setEstado("invalido"); return; } }
        else { try { clave2 = localStorage.getItem("nkt_comercio_alta") || ""; } catch (e) { clave2 = ""; } setAltaKey(clave2); }
        var a = clave2 ? await leerPauta("comalta_" + clave2) : null;
        var vacio = {}; CAMPOS.forEach(function (x) { vacio[x] = (a && a.estado === "rechazada" && a.datos && a.datos[x] !== undefined) ? a.datos[x] : ""; });
        if (!vacio.color) vacio.color = "#1A6B8A";
        if (a && a.estado === "aprobada" && a.comercio_id) { var k2 = await leerPauta("comkey_" + a.comercio_id); if (k2 && k2.token) setAltaLink(window.location.origin + "/comercio/?c=" + encodeURIComponent(a.comercio_id) + "&k=" + k2.token); }
        setAltaRow(a); setForm(vacio); setAcepta(false); setEstado("ok");
      })();
      return;
    }
    if (!id || !clave) { setEstado("invalido"); return; }
    (async function () {
      var k = await leerPauta("comkey_" + id);
      if (!k || k.token !== clave) { setEstado("invalido"); return; }
      var p = await leerPauta(id);
      if (!p) { setEstado("invalido"); return; }
      var c = await leerPauta("comcambio_" + id);
      var base = {}; CAMPOS.forEach(function (x) { base[x] = (c && c.estado === "pendiente" && c.datos && c.datos[x] !== undefined) ? c.datos[x] : (p[x] === undefined ? "" : p[x]); });
      if (!base.color) base.color = "#1A6B8A";
      cargarNovedadesComercios().then(function (l) { setNovs(l.filter(function (n) { return n.comercio_id === id; })); });
      cargarSociosPorComercio().then(function (o) { setSociosQR(o[id] || { total: 0, mes: 0 }); });
      contarSociosComunidad().then(setTotalSocios);
      cargarOfertasPremio().then(function (l) { setOfertas(l); });
      cargarPremios(true).then(setPremiosTodos); cargarSorteos().then(setSorteosHechos); cargarConfigGrupo().then(function (cf) { setTicketsOn(!!cf.ticketsActivo); });
      cargarOpinionesComercios().then(function (l) { setOpiniones(l); });
      cargarCanjesComercios().then(function (l) { setCanjes(l.filter(function (x) { return x.comercio_id === id; })); });
      setPub(p); setCambio(c); setForm(base); setAcepta(!!p.pautas_ok_at || !!(c && c.datos && c.datos.pautas_ok)); setEstado("ok");
    })();
  }, []);

  function setF(k, v) { setForm(function (f) { var n = { ...f }; n[k] = v; return n; }); }
  function elegirLogo(e) {
    var file = e.target.files && e.target.files[0]; if (!file) return;
    setSubiendo(true); setError("");
    achicarLogo(file).then(function (blob) {
      if (!blob) { setSubiendo(false); setError("No se pudo leer esa imagen."); return; }
      subirLogoComercio(blob, (modoAlta ? idAlta : id) + "_" + Date.now()).then(function (r) { setSubiendo(false); if (r.ok) setF("logo", r.url); else setError("No se pudo subir el logo. Probá de nuevo."); });
    });
  }
  function enviar() {
    setError("");
    if (!String(form.nombre || "").trim()) { setError("Falta el nombre de tu comercio."); return; }
    if (String(form.beneficio || "").trim()) {
      if (!form.promo_hasta) { setError("Poné hasta qué fecha vale la promo."); return; }
      if (form.promo_hasta < hoyISO()) { setError("La fecha de fin de la promo ya pasó."); return; }
      if (form.promo_desde && form.promo_desde > form.promo_hasta) { setError("La promo termina antes de empezar. Revisá las fechas."); return; }
      if (!!form.promo_h1 !== !!form.promo_h2) { setError("Si ponés un horario, completá la hora de inicio y la de fin."); return; }
      if (form.promo_h1 && form.promo_h1 === form.promo_h2) { setError("El horario de la promo empieza y termina a la misma hora. Revisalo."); return; }
    }
    if (modoAlta && !String(form.wsp || "").trim()) { setError("Poné tu WhatsApp: lo necesitamos para avisarte cuando tu comercio esté publicado."); return; }
    if (!acepta) { setError("Para enviar tenés que aceptar las pautas de la comunidad."); return; }
    setEnviando(true);
    var ahora = new Date().toISOString();
    var datos = {}; CAMPOS.forEach(function (x) { datos[x] = typeof form[x] === "string" ? form[x].trim() : form[x]; });
    datos.pautas_ok = true;
    if (modoAlta) {
      var idCom = (altaRow && altaRow.comercio_id) || idAlta;
      var claveA = altaKey || ("abierta_" + idAlta);
      if (!altaKey) { setAltaKey(claveA); if (!inv) { try { localStorage.setItem("nkt_comercio_alta", claveA); } catch (e) {} } }
      var filaA = { id: "comalta_" + claveA, ambito: "grupo_comercio_alta", texto: JSON.stringify({ datos: datos, comercio_id: idCom, estado: "pendiente", enviado_at: ahora, nombre: datos.nombre }), usuario: "", created_at: ahora, updated_at: ahora };
      fetch(SURL + "/rest/v1/pautas", { method: "POST", headers: { ...SH, "Prefer": "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(filaA) })
        .then(function (r) { setEnviando(false); if (!r.ok) { setError("No se pudo enviar. Revisá tu conexión y probá de nuevo."); return; } setAltaRow({ datos: datos, comercio_id: idCom, estado: "pendiente", enviado_at: ahora }); window.scrollTo(0, 0); })
        .catch(function () { setEnviando(false); setError("No se pudo enviar. Revisá tu conexión y probá de nuevo."); });
      return;
    }
    // «base»: lo que estaba publicado cuando el comercio mandó sus cambios. Al aprobar solo se publica lo que de verdad cambió respecto de esto.
    var baseSnap = {}; CAMPOS.forEach(function (x) { baseSnap[x] = pub && pub[x] !== undefined ? pub[x] : ""; });
    var fila = { id: "comcambio_" + id, ambito: "grupo_comercio_cambio", texto: JSON.stringify({ datos: datos, base: baseSnap, estado: "pendiente", enviado_at: ahora, nombre: datos.nombre }), usuario: "", created_at: ahora, updated_at: ahora };
    fetch(SURL + "/rest/v1/pautas", { method: "POST", headers: { ...SH, "Prefer": "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(fila) })
      .then(function (r) {
        setEnviando(false);
        if (!r.ok) { setError("No se pudo enviar. Revisá tu conexión y probá de nuevo."); return; }
        setCambio({ datos: datos, estado: "pendiente", enviado_at: ahora }); setMsg("✓ Listo. Administración lo revisa y, cuando lo apruebe, se publica."); window.scrollTo(0, 0);
      }).catch(function () { setEnviando(false); setError("No se pudo enviar. Revisá tu conexión y probá de nuevo."); });
  }

  // Canje por código escrito, igual que en los locales de Grupo Nkt: el cupón se usa una sola vez y al socio le llega el siguiente.
  // Un código REG-XXXX es un regalo de bienvenida por sumarse con el QR de este comercio: se entrega y queda usado.
  function buscarBono(rb) {
    setOcupadoC(true); setMsgC(""); setCuponC(null); setBonoC(null);
    leerPauta("bono_" + rb).then(function (b) {
      setOcupadoC(false);
      if (!b) setMsgC("No existe un regalo con el código " + rb + ".");
      else if (b.comercio_id !== id) setMsgC("Ese regalo es de otro comercio.");
      else setBonoC({ codigo: rb, ...b });
    });
  }
  function entregarBono() {
    if (!bonoC || !bonoActivo(bonoC)) return;
    if (!window.confirm("¿Entregar el regalo «" + bonoC.regalo + "» a " + (String(bonoC.nombre || "").split(" ")[0] || "el socio") + "?\n\nDespués no se puede volver a usar.")) return;
    setOcupadoC(true);
    leerPauta("bono_" + bonoC.codigo).then(function (fresco) {
      if (fresco && fresco.estado === "usado") { setOcupadoC(false); setBonoC({ codigo: bonoC.codigo, ...fresco }); setMsgC("Ese regalo ya fue entregado."); return; }
      var nuevo = { ...bonoC, estado: "usado", usado_at: new Date().toISOString() }; delete nuevo.id;
      guardarFila("bono_" + bonoC.codigo, "grupo_bono_qr", nuevo).then(function (ok) {
        setOcupadoC(false);
        if (!ok) { setMsgC("No se pudo guardar. Probá de nuevo."); return; }
        setBonoC({ codigo: bonoC.codigo, ...nuevo }); setMsgC("✅ Entregado. Gracias por recibir a un socio nuevo.");
      });
    });
  }
  function buscarCupon() {
    var rb = normBono(codigo); if (rb) { buscarBono(rb); return; }
    var c = normCodigo(codigo); if (!c) return;
    setOcupadoC(true); setMsgC(""); setCuponC(null); setBonoC(null);
    leerPauta("cupon_" + c).then(function (x) { setOcupadoC(false); if (!x) setMsgC("No existe un cupón con el código " + c + "."); else setCuponC(x); });
  }
  function reactivar() {
    if (!cuponC || estadoCupon(cuponC) !== "vencido") return;
    var nombrePila = String(cuponC.nombre || "").split(" ")[0] || "el socio";
    if (!window.confirm("¿" + nombrePila + " hizo una compra hoy en tu comercio?\n\nSi es así se le da un cupón nuevo (el vencido no se puede canjear).")) return;
    setOcupadoC(true);
    reactivarCupon(cuponC, "", (pub && pub.nombre) || "").then(function (r) {
      setOcupadoC(false);
      if (r.nuevo) { setCuponC(r.nuevo); setMsgC("✅ Cupón nuevo listo: " + r.nuevo.codigo + ". Ya lo podés canjear en esta compra."); }
      else if (r.ya) { setCuponC(r.ya); setMsgC("Ya tiene un cupón vigente: " + r.ya.codigo + "."); }
      else setMsgC(r.error || "No se pudo reactivar.");
    });
  }
  function canjear() {
    if (!cuponC || estadoCupon(cuponC) !== "activo") return;
    var promo = promoVigente(pub);
    if (pub && pub.activo === false) { setMsgC("Tu tarjeta está pausada por administración: no se pueden registrar canjes."); return; }
    if (!promo) { setMsgC("Tu tarjeta no tiene una promo vigente. Cargala en «Mi tarjeta» para poder canjear."); return; }
    var nombrePila = String(cuponC.nombre || "").split(" ")[0] || "el socio";
    if (!promoAhora(pub) && !window.confirm("Tu promo vale " + promoCuando(pub) + " y ahora no corresponde.\n\n¿Querés darle el beneficio igual a " + nombrePila + "?")) return;
    if (!window.confirm("¿Registrar el canje del cupón " + cuponC.codigo + " de " + nombrePila + "?\n\nLe das: " + promo + ".\nDespués no se puede volver a usar.")) return;
    setOcupadoC(true);
    leerPauta("cupon_" + cuponC.codigo).then(function (fresco) {
      if (fresco && fresco.estado === "usado") { setOcupadoC(false); setCuponC(fresco); setMsgC("Ese cupón ya fue canjeado."); return; }
      var ahora = new Date().toISOString();
      var nuevo = { ...cuponC, estado: "usado", usado_at: ahora, usado_local: (pub && pub.nombre) || "", usado_comercio: id, beneficio: promo };
      guardarFila("cupon_" + cuponC.codigo, "cupon", nuevo).then(function (ok) {
        if (!ok) { setOcupadoC(false); setMsgC("No se pudo guardar el canje. Probá de nuevo."); return; }
        var monto = parseFloat(String(montoC).replace(",", ".")) || 0;
        var reg = { comercio_id: id, comercio_nombre: (pub && pub.nombre) || "", codigo: cuponC.codigo, wsp: cuponC.wsp, nombre: nombrePila, beneficio: promo, monto: monto, at: ahora, prueba: cuponC.prueba ? 1 : 0 };
        guardarFila("comcanje_" + id + "_" + cuponC.codigo, "grupo_canje_comercio", reg).then(function () {
          setCanjes(function (l) { return [{ id: "comcanje_" + id + "_" + cuponC.codigo, ...reg }].concat(l); });
          cargarConfigGrupo().then(function (cfg) { if (cfg.ticketsActivo && !cuponC.prueba) otorgarJugada(cuponC.wsp, "canje", cuponC.codigo, { local: (pub && pub.nombre) || "", comercio: id }); return renovarCupon(cuponC.wsp, cfg); }).then(function () {
            setOcupadoC(false); setCuponC(nuevo); setMontoC(""); setCodigo(""); setMsgC("✅ Canjeado. Dale: " + promo + ".");
          });
        });
      });
    });
  }
  // Una novedad por semana; las extra las habilita administración (se cobran aparte).
  var semana = semanaClave();
  var repiteActiva = novs.some(function (n) { return n.repetir && n.estado === "aprobada" && n.activa !== false; });
  // Una novedad que se repite cada semana ocupa la novedad semanal aunque se haya cargado antes.
  var usadas = novs.filter(function (n) { return n.estado !== "rechazada" && (n.semana === semana || (n.repetir && n.estado === "aprobada" && n.activa !== false)); }).length;
  var extra = pub && pub.novedad_extra && pub.novedad_extra.sem === semana ? Number(pub.novedad_extra.n) || 0 : 0;
  var puedeNov = usadas < 1 + extra;
  // Activa o desactiva la repetición semanal de una novedad ya publicada. Al desactivarla, sigue hasta que termine la semana en curso y se va.
  function cambiarRepeticion(n, repetir) {
    var o = { ...n }; delete o.id; delete o.comercio;
    o.repetir = repetir;
    if (!repetir) {
      var ancla = new Date(n.aprobada_at || n.enviado_at || Date.now()).getTime(), sem = 7 * 864e5;
      var fin = new Date(ancla + (Math.floor((Date.now() - ancla) / sem) + 1) * sem);
      o.hasta = fin.getFullYear() + "-" + String(fin.getMonth() + 1).padStart(2, "0") + "-" + String(fin.getDate()).padStart(2, "0");
    }
    guardarFila(n.id, "grupo_novedad_comercio", o).then(function (ok) {
      if (!ok) { setErrorNov("No se pudo guardar el cambio. Probá de nuevo."); return; }
      setNovs(function (l) { return l.map(function (x) { return x.id === n.id ? { ...x, repetir: repetir, hasta: o.hasta } : x; }); });
      setMsgNov(repetir ? "✓ Tu novedad se va a repetir cada semana." : "✓ Listo: tu novedad se muestra hasta el " + fechaCorta(o.hasta) + " y después se va.");
    });
  }
  function elegirFoto(e) {
    var file = e.target.files && e.target.files[0]; if (!file) return;
    setSubiendoFoto(true); setErrorNov("");
    achicarFotoNov(file, 1200).then(function (blob) {
      if (!blob) { setSubiendoFoto(false); setErrorNov("No se pudo leer esa imagen."); return; }
      subirFotoNovedad(blob, "c_" + id + "_" + Date.now()).then(function (r) { setSubiendoFoto(false); if (r.ok) setNov(function (n) { return { ...n, foto_url: r.url }; }); else setErrorNov("No se pudo subir la foto. Probá de nuevo."); });
    });
  }
  function enviarNov() {
    setErrorNov(""); setMsgNov("");
    if (!String(nov.titulo).trim()) { setErrorNov("Falta el título de la novedad."); return; }
    if (!String(nov.texto).trim()) { setErrorNov("Contá en pocas palabras de qué se trata."); return; }
    var hasta = nov.hasta || new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    if (hasta < hoyISO()) { setErrorNov("La fecha de fin ya pasó."); return; }
    setEnviandoNov(true);
    var ahora = new Date().toISOString(), nid = "comnov_" + id + "_" + Date.now();
    var obj = { comercio_id: id, comercio_nombre: (pub && pub.nombre) || form.nombre || "", color: (pub && pub.color) || "", titulo: nov.titulo.trim(), texto: nov.texto.trim(), foto_url: nov.foto_url || "", hasta: hasta, repetir: !!nov.repetir, extra: usadas >= 1, estado: "pendiente", enviado_at: ahora, semana: semana, activa: true };
    fetch(SURL + "/rest/v1/pautas", { method: "POST", headers: { ...SH, "Prefer": "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ id: nid, ambito: "grupo_novedad_comercio", texto: JSON.stringify(obj), usuario: "", created_at: ahora, updated_at: ahora }) })
      .then(function (r) {
        setEnviandoNov(false);
        if (!r.ok) { setErrorNov("No se pudo enviar. Probá de nuevo."); return; }
        setNovs(function (l) { return [{ id: nid, comercio: true, ...obj }].concat(l); });
        setNov({ titulo: "", texto: "", foto_url: "", hasta: "", repetir: false });
        setMsgNov("✓ Enviada. Administración la revisa y, cuando la apruebe, la ven los socios.");
      }).catch(function () { setEnviandoNov(false); setErrorNov("No se pudo enviar. Revisá tu conexión."); });
  }
  var fondo = { minHeight: "100vh", background: "#0D0D0D", color: "#F0EDE8", fontFamily: "'Inter',system-ui,sans-serif", padding: "22px 16px 60px", boxSizing: "border-box" };
  var caja = { maxWidth: 480, margin: "0 auto" };
  var inp = { width: "100%", boxSizing: "border-box", padding: "11px 12px", borderRadius: 10, border: "1px solid #2A2A2A", background: "#111", color: "#F0EDE8", fontFamily: "inherit", fontSize: 15, marginBottom: 8 };
  var lbl = { display: "block", fontSize: 11, color: "#8C8C8C", textTransform: "uppercase", letterSpacing: 1, margin: "10px 2px 5px", fontWeight: 700 };
  var tarj = { background: "#111", border: "1px solid #1E1E1E", borderRadius: 14, padding: "14px", marginBottom: 14 };

  if (estado === "cargando") return <div style={fondo}><div style={{ ...caja, textAlign: "center", color: "#8C8C8C", paddingTop: 80 }}>Cargando…</div></div>;
  if (estado === "invalido") return (
    <div style={fondo}><div style={{ ...caja, textAlign: "center", paddingTop: 70 }}>
      <div style={{ fontSize: 40 }}>🔒</div>
      <div style={{ fontSize: 18, fontWeight: 800, margin: "10px 0 6px" }}>Este link no es válido</div>
      <div style={{ fontSize: 14, color: "#9A9A9A", lineHeight: 1.5 }}>Puede estar mal copiado o haberse reemplazado por uno nuevo. Pedile a administración de la comunidad que te mande tu link de nuevo.</div>
      {wspAdm && <a href={linkWsp(wspAdm, "Hola! Me llegó un link de la Comunidad PA Gastronómica pero no me funciona. ¿Me lo pueden mandar de nuevo?")} target="_blank" rel="noreferrer" style={{ display: "block", marginTop: 16, padding: "12px", borderRadius: 10, background: "#25D366", color: "#08240F", fontWeight: 800, textDecoration: "none", fontSize: 14 }}>💬 Comunicarme con administración</a>}
    </div></div>
  );

  var pausado = pub && pub.activo === false;
  var pendiente = cambio && cambio.estado === "pendiente";
  return (
    <div style={fondo}><div style={caja}>
      <div style={{ textAlign: "center", marginBottom: 14 }}>
        <div style={{ fontSize: 11, letterSpacing: 2, color: "#8C8C8C", textTransform: "uppercase" }}>{modoAlta ? "Portal de comercios · Comunidad PA Gastronómica" : "Comunidad PA Gastronómica · tus lugares en Punta Alta"}</div>
        <div style={{ fontSize: 21, fontWeight: 800, marginTop: 3 }}>{modoAlta ? "Sumá tu comercio gastronómico" : "Portal de comercios"}</div>
        <div style={{ fontSize: 13, color: "#9A9A9A", marginTop: 3 }}>{modoAlta ? "Buscamos cafés, bares, restaurantes y todo lo relacionado con la gastronomía en la ciudad y la zona. Completá los datos de tu comercio y tu promo para los socios: administración los revisa y te avisa por WhatsApp." : "Completá tu información y tus promos. Administración las revisa y las publica."}</div>
        {wspAdm && <a href={linkWsp(wspAdm, modoAlta ? "Hola! Recibí la invitación para sumar mi comercio a la Comunidad PA Gastronómica y tengo una consulta." : "Hola! Soy un comercio de la Comunidad PA Gastronómica" + (pub && pub.nombre ? " («" + pub.nombre + "»)" : "") + " y tengo una consulta.")} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 10, padding: "9px 16px", borderRadius: 999, background: "#25D366", color: "#08240F", fontWeight: 800, textDecoration: "none", fontSize: 13 }}>💬 Comunicarme con administración</a>}
      </div>

      {modoAlta && altaRow && altaRow.estado === "pendiente" && <div style={{ ...tarj, borderColor: "#D4A01788", background: "#16120A", textAlign: "center" }}><div style={{ fontSize: 34 }}>✅</div><div style={{ fontSize: 16, fontWeight: 800, margin: "4px 0", color: "#E5C467" }}>Recibimos tu solicitud</div><div style={{ fontSize: 13.5, color: "#C8B27A", lineHeight: 1.5 }}>Administración de la comunidad la está revisando. Cuando la aprueben te avisamos por WhatsApp con el link de tu portal.</div>{wspAdm && <a href={linkWsp(wspAdm, "Hola! Acabo de mandar la solicitud de mi comercio" + ((altaRow.datos || {}).nombre ? " «" + altaRow.datos.nombre + "»" : "") + " para sumarme a la Comunidad PA Gastronómica.")} target="_blank" rel="noreferrer" style={{ display: "block", marginTop: 12, padding: "12px", borderRadius: 10, background: "#25D366", color: "#08240F", fontWeight: 800, textDecoration: "none", fontSize: 14 }}>💬 Avisar a administración por WhatsApp</a>}</div>}
      {modoAlta && altaRow && altaRow.estado === "aprobada" && <div style={{ ...tarj, borderColor: "#3A7D4488", background: "#0F2415", textAlign: "center" }}><div style={{ fontSize: 34 }}>🎉</div><div style={{ fontSize: 16, fontWeight: 800, margin: "4px 0", color: "#9FE0AA" }}>¡Tu comercio ya está en la comunidad!</div><div style={{ fontSize: 13.5, color: "#B8D8BE", lineHeight: 1.5 }}>Este es tu portal: ahí editás tu tarjeta, cargás tus novedades y canjeás los cupones. Guardá el link.</div>{altaLink && <a href={altaLink} style={{ display: "block", marginTop: 10, padding: "12px", borderRadius: 10, background: "#3A7D44", color: "#fff", fontWeight: 800, textDecoration: "none" }}>Entrar a mi portal</a>}</div>}
      {modoAlta && altaRow && altaRow.estado === "rechazada" && <div style={{ ...tarj, borderColor: "#C1440E88", background: "#1F120C", fontSize: 13.5 }}><b style={{ color: "#E0714A" }}>✕ No pudimos aprobar tu solicitud.</b>{altaRow.motivo ? <div style={{ marginTop: 4 }}>Motivo: {altaRow.motivo}</div> : null}<div style={{ marginTop: 4, color: "#B8B8B8" }}>Corregí lo que haga falta y volvé a enviarla.</div></div>}

      {msg && <div style={{ ...tarj, borderColor: "#3A7D4488", background: "#0F2415", color: "#9FE0AA", fontSize: 13.5, fontWeight: 700 }}>{msg}</div>}
      {pausado && <div style={{ ...tarj, borderColor: "#C1440E88", background: "#1F120C", fontSize: 13.5, lineHeight: 1.5 }}><b style={{ color: "#E0714A" }}>⏸ Tu tarjeta está pausada por administración.</b>{pub.pausa_motivo ? <div style={{ marginTop: 4 }}>Motivo: {pub.pausa_motivo}</div> : null}<div style={{ marginTop: 4, color: "#B8B8B8" }}>Escribile a administración para resolverlo y volver a aparecer.</div></div>}
      {pendiente && !msg && <div style={{ ...tarj, borderColor: "#D4A01788", background: "#16120A", fontSize: 13.5, color: "#E5C467" }}>📝 Mandaste cambios{cambio.enviado_at ? " el " + new Date(cambio.enviado_at).toLocaleDateString("es-AR") : ""}. Están en revisión. Podés seguir editando y volver a enviar.</div>}
      {cambio && cambio.estado === "rechazado" && <div style={{ ...tarj, borderColor: "#C1440E88", background: "#1F120C", fontSize: 13.5 }}><b style={{ color: "#E0714A" }}>✕ Tu último pedido no se aprobó.</b>{cambio.motivo ? <div style={{ marginTop: 4 }}>Motivo: {cambio.motivo}</div> : null}<div style={{ marginTop: 4, color: "#B8B8B8" }}>Corregilo y volvelo a enviar.</div></div>}
      {cambio && cambio.estado === "aprobado" && !msg && <div style={{ ...tarj, borderColor: "#3A7D4488", fontSize: 13.5, color: "#9FE0AA" }}>✓ Tu último cambio fue aprobado y ya está publicado.</div>}

      {!modoAlta && <div style={{ display: "flex", gap: 6, marginBottom: 14 }}>
        {[["tarjeta", "🏪 Mi tarjeta"], ["canje", "🎟️ Canjear cupón"], ["numeros", "📊 Mis números"], ["opiniones", "⭐ Opiniones"], ["premios", "🎁 Sorteos"]].map(function (t) { var on = vista === t[0]; return <button key={t[0]} onClick={function () { setVista(t[0]); }} style={{ flex: 1, padding: "10px 4px", borderRadius: 10, border: "1px solid " + (on ? "#1A6B8A" : "#2A2A2A"), background: on ? "#1A6B8A33" : "#111", color: on ? "#F0EDE8" : "#9A9A9A", fontFamily: "inherit", fontSize: 12.5, fontWeight: 700, cursor: "pointer" }}>{t[1]}</button>; })}
      </div>}

      {vista === "canje" && !modoAlta && (
        <div style={tarj}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>🎟️ Canjear cupón de la comunidad</div>
          <div style={{ fontSize: 12.5, color: "#9A9A9A", lineHeight: 1.45, marginTop: 3 }}>Pedile al cliente el código que le figura en su celular (por ejemplo NKT-4K7P) y escribilo acá. Si es un regalo de bienvenida por sumarse con tu QR, el código empieza con REG-.</div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <input value={codigo} onChange={function (e) { setCodigo(e.target.value); }} placeholder="NKT-XXXX" style={{ ...inp, marginBottom: 0, flex: 1, letterSpacing: 2, textTransform: "uppercase", fontSize: 16 }} />
            <button onClick={buscarCupon} disabled={ocupadoC} style={{ padding: "0 18px", borderRadius: 10, border: "none", background: "#1A6B8A", color: "#fff", fontWeight: 800, fontSize: 14, cursor: "pointer" }}>{ocupadoC ? "…" : "Buscar"}</button>
          </div>
          {msgC && <div style={{ fontSize: 13.5, color: msgC.indexOf("✅") === 0 ? "#8FD19A" : "#F0A090", marginTop: 10, lineHeight: 1.45, fontWeight: 700 }}>{msgC}</div>}
          {bonoC && (function () {
            var ok = bonoActivo(bonoC), col = ok ? "#D4A017" : "#E0714A";
            return (
              <div style={{ marginTop: 10, border: "1px solid " + col + "88", borderRadius: 12, padding: "12px 14px" }}>
                <div style={{ fontSize: 16, fontWeight: 800 }}>🎁 Regalo de bienvenida · <span style={{ color: col }}>{ok ? "válido" : bonoC.estado === "usado" ? "ya entregado" : "vencido"}</span></div>
                <div style={{ fontSize: 12.5, color: "#B8B8B8", marginTop: 4, lineHeight: 1.55 }}>
                  {String(bonoC.nombre || "").split(" ")[0] || "Socio"} · código {bonoC.codigo} · vence el {new Date(bonoC.vence).toLocaleDateString("es-AR")}
                  <div style={{ color: "#F0EDE8", fontWeight: 700, marginTop: 4 }}>Le corresponde: {bonoC.regalo}</div>
                  {bonoC.usado_at && <div>Entregado el {new Date(bonoC.usado_at).toLocaleString("es-AR")}</div>}
                </div>
                {ok && <button onClick={entregarBono} disabled={ocupadoC} style={{ width: "100%", marginTop: 10, padding: "13px", borderRadius: 10, border: "none", background: "#8B6A1A", color: "#fff", fontFamily: "inherit", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>🎁 Entregar regalo</button>}
              </div>
            );
          })()}
          {cuponC && (function () {
            var est = estadoCupon(cuponC), ok = est === "activo", col = ok ? "#4C9A5A" : "#E0714A", promo = promoVigente(pub);
            return (
              <div style={{ marginTop: 10, border: "1px solid " + col + "66", borderRadius: 12, padding: "12px 14px" }}>
                <div style={{ fontSize: 16, fontWeight: 800 }}>{String(cuponC.nombre || "").split(" ")[0] || "Socio"} · <span style={{ color: col }}>{ok ? "✅ válido" : est === "usado" ? "❌ ya usado" : "❌ vencido"}</span></div>
                <div style={{ fontSize: 12.5, color: "#B8B8B8", marginTop: 4, lineHeight: 1.55 }}>
                  Código {cuponC.codigo} · vence el {new Date(cuponC.vence).toLocaleDateString("es-AR")}
                  {cuponC.usado_at && <div>Canjeado el {new Date(cuponC.usado_at).toLocaleString("es-AR")}{cuponC.usado_local ? " en " + cuponC.usado_local : ""}</div>}
                  {ok && promo && !promoAhora(pub) && <div style={{ color: "#E5C467", marginTop: 4, fontWeight: 700 }}>⏰ Tu promo vale {promoCuando(pub)}: ahora no corresponde.</div>}
                  {ok && (promo ? <div style={{ color: "#F0EDE8", fontWeight: 700, marginTop: 4 }}>🎁 Le corresponde: {promo}</div> : <div style={{ color: "#E5C467", marginTop: 4 }}>⚠️ Tu tarjeta no tiene una promo vigente.</div>)}
                </div>
                {est === "vencido" && <button onClick={reactivar} disabled={ocupadoC} style={{ width: "100%", marginTop: 10, padding: "13px", borderRadius: 10, border: "none", background: "#8B6A1A", color: "#fff", fontFamily: "inherit", fontSize: 14, fontWeight: 800, cursor: "pointer" }}>🔄 Hizo una compra: darle un cupón nuevo</button>}
                {ok && promo && (
                  <div>
                    <label style={lbl}>¿Cuánto gastó? (opcional, es para tus números)</label>
                    <input value={montoC} onChange={function (e) { setMontoC(e.target.value); }} inputMode="decimal" placeholder="Ej: 8500" style={inp} />
                    <button onClick={canjear} disabled={ocupadoC} style={{ width: "100%", padding: "13px", borderRadius: 10, border: "none", background: "#3A7D44", color: "#fff", fontFamily: "inherit", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>✅ Registrar canje</button>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {vista === "premios" && !modoAlta && (function () {
        var mias = ofertas.filter(function (x) { return x.comercio_id === id; });
        var nMes = premiosDelMes(id, ofertas, premiosTodos);
        return (
          <div>
            <div style={{ ...tarj, borderColor: nMes > 0 ? "#3A7D4488" : "#D4A01788", background: nMes > 0 ? "#0F1A10" : "#16120A" }}>
              <div style={{ fontSize: 15, fontWeight: 800 }}>🎁 Tu compromiso: un premio por mes</div>
              <div style={{ fontSize: 13, color: "#B8B8B8", lineHeight: 1.5, marginTop: 4 }}>Parte de ser comercio adherido es aportar <b style={{ color: "#F0EDE8" }}>al menos un premio por mes</b> para el sorteo de la comunidad. Los socios ganan tickets al opinar y al usar su cupón, y los suman al sorteo que prefieran: es una vitrina más para tu comercio.</div>
              <div style={{ marginTop: 8, fontSize: 13.5, fontWeight: 800, color: nMes > 0 ? "#9FE0AA" : "#E5C467" }}>{nMes > 0 ? "✓ Este mes ya ofreciste " + nMes + " premio" + (nMes === 1 ? "" : "s") + "." : "⚠️ Este mes todavía no ofreciste ningún premio."}</div>
              {!ticketsOn && <div style={{ fontSize: 11.5, color: "#8C8C8C", marginTop: 6, lineHeight: 1.45 }}>Los sorteos todavía no arrancaron: lo que ofrezcas queda listo para cuando la comunidad los active.</div>}
            </div>
            <div style={tarj}>
              <div style={{ fontSize: 15, fontWeight: 800 }}>Ofrecer un premio</div>
              <label style={lbl}>Premio *</label>
              <input value={of.premio} onChange={function (e) { var v = e.target.value; setOf(function (x) { return { ...x, premio: v }; }); }} placeholder="Ej: un desayuno para dos" style={inp} />
              <label style={lbl}>Condiciones (opcional)</label>
              <textarea value={of.cond} onChange={function (e) { var v = e.target.value; setOf(function (x) { return { ...x, cond: v }; }); }} rows={2} placeholder="Ej: válido de lunes a jueves, hasta 30 días después del sorteo" style={{ ...inp, resize: "vertical" }} />
              <label style={lbl}>Fecha sugerida para el sorteo (opcional)</label>
              <input type="date" value={of.fecha} onChange={function (e) { var v = e.target.value; setOf(function (x) { return { ...x, fecha: v }; }); }} style={inp} />
              {msgOf && <div style={{ fontSize: 13, color: msgOf.charAt(0) === "✓" ? "#9FE0AA" : "#F0A090", fontWeight: 700, margin: "8px 0" }}>{msgOf}</div>}
              <button onClick={ofrecerPremio} disabled={enviandoOf} style={{ width: "100%", marginTop: 10, padding: 13, borderRadius: 12, border: "none", background: enviandoOf ? "#2A2A2A" : "#1A6B8A", color: "#fff", fontFamily: "inherit", fontSize: 15, fontWeight: 800, cursor: "pointer" }}>{enviandoOf ? "Enviando…" : "Enviar para aprobación"}</button>
              <div style={{ fontSize: 11, color: "#7E7E7E", marginTop: 8, lineHeight: 1.45 }}>Administración lo revisa antes de mostrarlo a los socios. El sorteo lo hace administración, así queda parejo y registrado; vos solo ponés el premio.</div>
            </div>
            <div style={tarj}>
              <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6 }}>Mis premios</div>
              {mias.length === 0 && <div style={{ fontSize: 13, color: "#7E7E7E" }}>Todavía no ofreciste ninguno.</div>}
              {mias.map(function (x) {
                var sort = x.premio_id ? sorteosHechos.find(function (s) { return s.premio_id === x.premio_id; }) : null;
                return (
                  <div key={x.id} style={{ borderTop: "1px solid #1A1A1A", padding: "8px 0", fontSize: 13 }}>
                    <b>{x.premio}</b>
                    <div style={{ fontSize: 11.5, color: x.estado === "aprobado" ? "#8FD19A" : x.estado === "rechazado" ? "#E0714A" : "#E5C467" }}>{x.estado === "aprobado" ? "✓ Aprobado: ya figura como sorteo de tu comercio" : x.estado === "rechazado" ? "✕ No se aprobó" + (x.motivo ? ": " + x.motivo : "") : "⏳ Esperando aprobación"}{x.fecha_sugerida ? " · sorteo sugerido el " + fechaCorta(x.fecha_sugerida) : ""}</div>
                    {sort && <div style={{ fontSize: 11.5, color: "#9FE0AA" }}>🏆 Sorteo realizado: ganó {sort.ganador_publico}</div>}
                  </div>);
              })}
            </div>
          </div>
        );
      })()}

      {vista === "opiniones" && !modoAlta && (function () {
        var r = resumenOpiniones(opiniones, id);
        return (
          <div>
            <div style={{ fontSize: 13, color: "#9A9A9A", margin: "0 2px 8px", lineHeight: 1.45 }}>Lo que los socios de la comunidad opinan de tu comercio. Se ve el nombre de pila, nunca el WhatsApp.</div>
            <div style={{ ...tarj, textAlign: "center" }}>
              <div style={{ fontSize: 34, fontWeight: 800, color: "#D4A017" }}>{r.n ? "★ " + r.prom.toFixed(1).replace(".", ",") : "—"}</div>
              <div style={{ fontSize: 12.5, color: "#8C8C8C" }}>{r.n ? r.n + (r.n === 1 ? " opinión" : " opiniones") : "Todavía no hay opiniones. Los socios pueden dejarla desde tu tarjeta, con el botón ⭐ Dejar opinión."}</div>
            </div>
            {r.n > 0 && PREGUNTAS_COMERCIO.some(function (q) { return r.por[q[0]].n > 0; }) && (
              <div style={{ ...tarj, padding: "10px 12px" }}>
                {PREGUNTAS_COMERCIO.map(function (q) {
                  var x = r.por[q[0]];
                  return <div key={q[0]} style={{ display: "flex", justifyContent: "space-between", fontSize: 13, padding: "3px 0" }}><span style={{ color: "#C8C8C8" }}>{q[1]}</span><b style={{ color: "#D4A017" }}>{x.n ? "★ " + x.prom.toFixed(1).replace(".", ",") : "—"}</b></div>;
                })}
              </div>
            )}
            {r.lista.slice(0, 30).map(function (o) {
              return (
                <div key={o.id} style={{ ...tarj, padding: "10px 12px" }}>
                  <div style={{ fontSize: 13, fontWeight: 800 }}><span style={{ color: "#D4A017" }}>{"★".repeat(Math.round(Number(o.estrellas) || 0))}</span><span style={{ color: "#3A3A3A" }}>{"★".repeat(5 - Math.round(Number(o.estrellas) || 0))}</span> <span style={{ fontSize: 12, color: "#9A9A9A", fontWeight: 400 }}>{String(o.nombre || "Un socio").split(" ")[0]} · {new Date(o.at).toLocaleDateString("es-AR")}</span></div>
                  {detalleOpinion(o) && <div style={{ fontSize: 11.5, color: "#8C8C8C", marginTop: 3 }}>{detalleOpinion(o)}</div>}
                  {o.comentario && <div style={{ fontSize: 13, color: "#C8C8C8", marginTop: 4, lineHeight: 1.45 }}>“{o.comentario}”</div>}
                </div>
              );
            })}
          </div>
        );
      })()}
      {vista === "numeros" && !modoAlta && (function () {
        var r30 = resumenCanjes(canjes, id, 30), rt = resumenCanjes(canjes, id, 0);
        var caja = function (t, v, sub) { return <div style={{ flex: "1 1 120px", background: "#111", border: "1px solid #1E1E1E", borderRadius: 12, padding: "11px 12px" }}><div style={{ fontSize: 10, color: "#8C8C8C", textTransform: "uppercase", letterSpacing: 1 }}>{t}</div><div style={{ fontSize: 26, fontWeight: 800, color: "#F0EDE8", lineHeight: 1.15 }}>{v}</div>{sub && <div style={{ fontSize: 11, color: "#7E7E7E" }}>{sub}</div>}</div>; };
        return (
          <div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              <div style={{ flex: "1 1 200px", background: "linear-gradient(160deg,#0F2230,#111)", border: "1px solid #1A6B8A88", borderRadius: 14, padding: "13px 14px" }}>
                <div style={{ fontSize: 11, color: "#8FD1E6", textTransform: "uppercase", letterSpacing: 1, fontWeight: 800 }}>🤝 Socios que sumaste</div>
                <div style={{ fontSize: 34, fontWeight: 800, color: "#F0EDE8", lineHeight: 1.15, marginTop: 2 }}>{sociosQR.total}<span style={{ fontSize: 13, fontWeight: 600, color: "#8C8C8C" }}> en total</span></div>
                <div style={{ fontSize: 12.5, color: "#9FD0E0", marginTop: 1 }}>{sociosQR.mes} este mes</div>
                <div style={{ fontSize: 11.5, color: "#7E7E7E", marginTop: 4, lineHeight: 1.4 }}>Se sumaron con el QR de tu cartel o de tu placa.</div>
              </div>
              <div style={{ flex: "1 1 200px", background: "linear-gradient(160deg,#2A1D05,#111)", border: "1px solid #D4A01766", borderRadius: 14, padding: "13px 14px" }}>
                <div style={{ fontSize: 11, color: "#E5C467", textTransform: "uppercase", letterSpacing: 1, fontWeight: 800 }}>👥 Socios en la comunidad</div>
                <div style={{ fontSize: 34, fontWeight: 800, color: "#F0EDE8", lineHeight: 1.15, marginTop: 2 }}>{totalSocios === null ? "…" : totalSocios}</div>
                <div style={{ fontSize: 11.5, color: "#7E7E7E", marginTop: 4, lineHeight: 1.4 }}>{totalSocios > 0 && sociosQR.total > 0 ? "Vos sumaste el " + Math.round(sociosQR.total / totalSocios * 100) + " % de ellos." : "Todos los que ya tienen su cupón."}</div>
              </div>
            </div>
            {(function () {
              var mk = mesRep === "pasado" ? mesAnteriorClave(mesClave()) : mesClave();
              var rep = armarReporteComercio(id, canjes, sociosQR, opiniones, mk);
              var texto = textoReporteComercio((pub && pub.nombre) || "mi comercio", rep);
              return (
                <div style={{ ...tarj, border: "1px solid #3A7D4488", background: "linear-gradient(160deg,#0F1A10,#111)" }}>
                  <div style={{ fontSize: 15, fontWeight: 800 }}>📄 Tu reporte de {nombreMesClave(mk)}</div>
                  <div style={{ display: "flex", gap: 6, margin: "8px 0" }}>
                    {[["actual", "Este mes"], ["pasado", "Mes pasado"]].map(function (t) { var on = mesRep === t[0]; return <button key={t[0]} onClick={function () { setMesRep(t[0]); }} style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid " + (on ? "#4C9A5A" : "#2A2A2A"), background: on ? "#4C9A5A33" : "none", color: on ? "#9FE0AA" : "#8C8C8C", fontFamily: "inherit", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>{t[1]}</button>; })}
                  </div>
                  <div style={{ fontSize: 13, color: "#C8C8C8", lineHeight: 1.7, whiteSpace: "pre-wrap" }}>{texto.split("\n").slice(3, -2).join("\n")}</div>
                  <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                    <a href={"https://wa.me/?text=" + encodeURIComponent(texto)} target="_blank" rel="noreferrer" style={{ padding: "9px 14px", borderRadius: 10, background: "#25D366", color: "#08240f", fontSize: 13, fontWeight: 800, textDecoration: "none" }}>💬 Compartir por WhatsApp</a>
                    <button onClick={function () { try { navigator.clipboard.writeText(texto); setMsgRep("✓ Copiado"); setTimeout(function () { setMsgRep(""); }, 2500); } catch (e) {} }} style={{ padding: "9px 14px", borderRadius: 10, border: "1px solid #333", background: "#161616", color: "#F0EDE8", fontFamily: "inherit", fontSize: 13, cursor: "pointer" }}>{msgRep || "Copiar"}</button>
                  </div>
                </div>
              );
            })()}
            <div style={{ fontSize: 13, color: "#9A9A9A", margin: "0 2px 8px", lineHeight: 1.45 }}>Lo que la Comunidad PA Gastronómica te trajo, en los últimos 30 días.</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
              {caja("Canjes", String(r30.canjes), rt.canjes + " en total")}
              {caja("Socios distintos", String(r30.socios), rt.socios + " en total")}
              {caja("Volvieron", String(r30.volvieron), "usaron 2 veces o más")}
              {caja("Gasto anotado", r30.gasto > 0 ? "$" + Math.round(r30.gasto).toLocaleString("es-AR") : "—", r30.gasto > 0 ? "de los canjes con monto" : "anotalo al canjear")}
            </div>
            <div style={tarj}>
              <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 6 }}>Últimos canjes</div>
              {rt.lista.length === 0 && <div style={{ fontSize: 13, color: "#7E7E7E" }}>Todavía no registraste canjes.</div>}
              {rt.lista.slice(0, 15).map(function (x, i) { return (
                <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "7px 0", borderTop: i === 0 ? "none" : "1px solid #1A1A1A", fontSize: 13 }}>
                  <span><b>{x.nombre}</b> <span style={{ color: "#8C8C8C" }}>· {x.beneficio}</span></span>
                  <span style={{ color: "#8C8C8C", whiteSpace: "nowrap" }}>{new Date(x.at).toLocaleDateString("es-AR")}{x.monto > 0 ? " · $" + Math.round(x.monto).toLocaleString("es-AR") : ""}</span>
                </div>); })}
            </div>
          </div>
        );
      })()}

      {modoAlta && !(altaRow && (altaRow.estado === "pendiente" || altaRow.estado === "aprobada")) && (
        <div style={{ ...tarj, borderColor: "#C1440E88", background: "linear-gradient(160deg,#1C120C,#111)" }}>
          <div style={{ fontSize: 17, fontWeight: 800, color: "#F0EDE8" }}>Qué ganás al sumarte</div>
          <div style={{ fontSize: 13, color: "#B8B8B8", lineHeight: 1.45, marginTop: 3 }}>Una vitrina gastronómica entre vecinos: los socios de la comunidad llegan a tu puerta con un beneficio en la mano.</div>
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 7 }}>
            {[["🏪", "Tu tarjeta en la página", "con tu logo, dirección, horarios, WhatsApp y tu promo."],
              ["🎟️", "Cupones que llegan solos", "el socio te muestra su código y, cuando lo usa, recibe el siguiente."],
              ["📣", "Una novedad por semana", "para contar un plato nuevo, un evento o una oferta."],
              ["📊", "Tus números", "cuántos cupones se canjearon y cuántos socios vuelven."],
              ["🔑", "Tu portal propio", "editás tu información y tus promos cuando quieras."],
              ["🖼️", "Tu placa para redes", "una imagen con tu logo y tu promo, lista para publicar."],
              ["🖨️", "Tu cartel de mostrador", "una hoja con tu logo, tu promo y un QR: ves cuántos socios nuevos trajiste."],
              ["🎁", "Sorteos con tu premio", "los socios suman tickets al sorteo que prefieran; vos aportás el premio y figurás como su dueño."],
              ["📲", "Te difundimos en nuestras redes", "El Bodegón, Kusama, Colantonio's y la Comunidad PA Gastronómica."]].map(function (b, i) {
              return <div key={i} style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5, lineHeight: 1.4 }}><span style={{ fontSize: 18, lineHeight: 1.2 }}>{b[0]}</span><span><b style={{ color: "#F0EDE8" }}>{b[1]}</b> <span style={{ color: "#B8B8B8" }}>· {b[2]}</span></span></div>;
            })}
          </div>
          <div style={{ marginTop: 12, padding: "10px 12px", borderRadius: 10, background: "#C1440E22", border: "1px solid #C1440E66", textAlign: "center", fontSize: 14, fontWeight: 800, color: "#FF9A66" }}>🎁 Los primeros 2 meses, sin cargo</div>
          <div style={{ marginTop: 8, fontSize: 12.5, color: "#E8A07A", textAlign: "center", fontWeight: 700, lineHeight: 1.5 }}>Muy pronto: 🛵 cadetería integrada</div>
          <div style={{ marginTop: 10, fontSize: 11.5, color: "#8C8C8C", lineHeight: 1.45, textAlign: "center" }}>Antes de que terminen los 2 meses te informamos el valor de la cuota y decidís si seguís. Nada se publica sin que administración lo apruebe.</div>
          <div style={{ marginTop: 10, textAlign: "center", fontSize: 13, color: "#B8B8B8" }}>Completá los datos de tu comercio acá abajo 👇</div>
        </div>
      )}

      {vista === "tarjeta" && !(modoAlta && altaRow && (altaRow.estado === "pendiente" || altaRow.estado === "aprobada")) && (
      <div>
      <div style={tarj}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>Tu comercio</div>
        <label style={lbl}>Nombre *</label>
        <input value={form.nombre || ""} onChange={function (e) { setF("nombre", e.target.value); }} placeholder="Ej: Café San Juan" style={inp} />
        <label style={lbl}>Descripción corta</label>
        <input value={form.desc || ""} onChange={function (e) { setF("desc", e.target.value); }} placeholder="Ej: Café de especialidad y pastelería" style={inp} />
        <label style={lbl}>Dirección</label>
        <input value={form.direccion || ""} onChange={function (e) { setF("direccion", e.target.value); }} placeholder="Calle y número" style={inp} />
        <label style={lbl}>Horarios</label>
        <textarea value={form.horarios || ""} onChange={function (e) { setF("horarios", e.target.value); }} rows={2} placeholder="Ej: Lun a Sáb de 8 a 20 h" style={{ ...inp, resize: "vertical" }} />
        <label style={lbl}>WhatsApp</label>
        <input value={form.wsp || ""} onChange={function (e) { setF("wsp", e.target.value); }} inputMode="tel" placeholder="Ej: 2914123456" style={inp} />
        <label style={lbl}>Tu carta: productos y precios (opcional)</label>
        <div style={{ fontSize: 12, color: "#8C8C8C", margin: "-2px 0 8px", lineHeight: 1.45 }}>Los socios la ven dentro de la app, en «Ver la carta». Como el resto de tu tarjeta, la revisa administración antes de publicarla.</div>
        <EditorMenu valor={form.menu} onChange={function (v) { setF("menu", v); }} inp={inp} />
        <label style={lbl}>🎁 Regalo para quien se suma con tu QR (opcional)</label>
        <div style={{ fontSize: 12, color: "#8C8C8C", margin: "-2px 0 8px", lineHeight: 1.45 }}>Ej: «un café de regalo». El socio nuevo que escanea tu cartel o tu placa recibe un código para retirarlo en tu comercio (uno por persona, vale 30 días). Lo revisa administración.</div>
        <input value={form.regalo_qr || ""} onChange={function (e) { setF("regalo_qr", e.target.value.slice(0, 80)); }} placeholder="Ej: un café de regalo" style={inp} />
        <label style={lbl}>Enlace de tu carta (opcional)</label>
        <input value={form.carta || ""} onChange={function (e) { setF("carta", e.target.value); }} placeholder="Ej: tucomercio.com/carta" style={inp} />
        <label style={lbl}>Instagram (opcional)</label>
        <input value={form.instagram || ""} onChange={function (e) { setF("instagram", e.target.value); }} placeholder="Ej: @tucomercio" style={inp} />
        <label style={lbl}>Logo</label>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <input type="file" accept="image/*" onChange={elegirLogo} style={{ fontSize: 12.5, color: "#C8C8C8", maxWidth: 220 }} />
          {subiendo && <span style={{ fontSize: 12, color: "#D4A017" }}>subiendo…</span>}
          {form.logo && !subiendo && <img src={form.logo} alt="logo" style={{ height: 36, background: "#fff", borderRadius: 6 }} />}
        </div>
        <label style={lbl}>Color de tu tarjeta</label>
        <input type="color" value={form.color || "#1A6B8A"} onChange={function (e) { setF("color", e.target.value); }} style={{ width: 54, height: 34, border: "none", background: "none", padding: 0 }} />
      </div>

      <div style={tarj}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>🎟️ Tu promo para los socios</div>
        <div style={{ fontSize: 12.5, color: "#9A9A9A", lineHeight: 1.45, marginTop: 3 }}>Lo que le das a quien te muestre su cupón de la comunidad. Se muestra sola hasta la fecha de fin.</div>
        <label style={lbl}>¿Qué ofrecés?</label>
        <input value={form.beneficio || ""} onChange={function (e) { setF("beneficio", e.target.value); }} placeholder="Ej: 10% de descuento en cafetería" style={inp} />
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><label style={lbl}>Desde (opcional)</label><input type="date" value={form.promo_desde || ""} onChange={function (e) { setF("promo_desde", e.target.value); }} style={inp} /></div>
          <div style={{ flex: 1 }}><label style={lbl}>Hasta *</label><input type="date" value={form.promo_hasta || ""} onChange={function (e) { setF("promo_hasta", e.target.value); }} style={inp} /></div>
        </div>
        <label style={lbl}>¿Qué días vale? (si no marcás ninguno, todos los días)</label>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 6 }}>
          {[[1, "Lun"], [2, "Mar"], [3, "Mié"], [4, "Jue"], [5, "Vie"], [6, "Sáb"], [0, "Dom"]].map(function (d) {
            var sel = promoDias(form).indexOf(d[0]) >= 0;
            return <button type="button" key={d[0]} onClick={function () { var cur = promoDias(form); var nuevo = sel ? cur.filter(function (x) { return x !== d[0]; }) : cur.concat([d[0]]); setF("promo_dias", nuevo.sort(function (a, b) { return a - b; }).join(",")); }} style={{ padding: "9px 12px", borderRadius: 10, border: "1px solid " + (sel ? "#D4A017" : "#2A2A2A"), background: sel ? "#2A1D05" : "#111", color: sel ? "#F5C542" : "#9A9A9A", fontFamily: "inherit", fontSize: 13, fontWeight: 800, cursor: "pointer" }}>{d[1]}</button>;
          })}
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ flex: 1 }}><label style={lbl}>Desde las (opcional)</label><input type="time" value={form.promo_h1 || ""} onChange={function (e) { setF("promo_h1", e.target.value); }} style={inp} /></div>
          <div style={{ flex: 1 }}><label style={lbl}>Hasta las (opcional)</label><input type="time" value={form.promo_h2 || ""} onChange={function (e) { setF("promo_h2", e.target.value); }} style={inp} /></div>
        </div>
        {promoCuando(form) && <div style={{ fontSize: 12.5, color: "#F5D98A", margin: "-2px 0 8px" }}>🕒 Tu promo vale {promoCuando(form)}.</div>}
        <label style={lbl}>Condiciones (opcional)</label>
        <input value={form.promo_cond || ""} onChange={function (e) { setF("promo_cond", e.target.value); }} placeholder="Ej: una por mesa, no acumulable, de lunes a jueves" style={inp} />
      </div>

      <div style={{ fontSize: 11, color: "#8C8C8C", textTransform: "uppercase", letterSpacing: 1.4, margin: "4px 4px 8px", fontWeight: 700 }}>Así se va a ver</div>
      <TarjetaComercio c={{ ...form, nombre: form.nombre || "Tu comercio" }} />

      <div style={tarj}>
        <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>Pautas de la comunidad</div>
        <ul style={{ margin: "0 0 10px", paddingLeft: 18, fontSize: 13, color: "#C8C8C8", lineHeight: 1.55 }}>{PAUTAS.map(function (t, i) { return <li key={i}>{t}</li>; })}</ul>
        <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 13.5, cursor: "pointer" }}><input type="checkbox" checked={acepta} onChange={function (e) { setAcepta(e.target.checked); }} style={{ marginTop: 3 }} />Leí las pautas y las acepto.</label>
      </div>

      {error && <div style={{ ...tarj, borderColor: "#C1440E88", color: "#F0A090", fontSize: 13.5 }}>{error}</div>}
      <button onClick={enviar} disabled={enviando || subiendo} style={{ width: "100%", padding: "14px", borderRadius: 12, border: "none", background: enviando || subiendo ? "#2A2A2A" : "#1A6B8A", color: "#fff", fontFamily: "inherit", fontSize: 16, fontWeight: 800, cursor: "pointer" }}>{enviando ? "Enviando…" : (modoAlta ? "Enviar mi solicitud" : "Enviar para revisión")}</button>
      <div style={{ fontSize: 11.5, color: "#7E7E7E", textAlign: "center", marginTop: 10, lineHeight: 1.5 }}>Lo que envíes no se publica hasta que administración lo apruebe.</div>

      {!modoAlta && (<div>
      <div style={{ height: 22 }} />
      <div style={tarj}>
        <div style={{ fontSize: 15, fontWeight: 800 }}>📣 Tu novedad para los socios</div>
        <div style={{ fontSize: 12.5, color: "#9A9A9A", lineHeight: 1.45, marginTop: 3 }}>Un plato nuevo, un evento, algo para contarle a la comunidad. Tenés <b style={{ color: "#F0EDE8" }}>1 novedad por semana</b>. Si querés publicar otra novedad en la misma semana, el costo es de <b style={{ color: "#E5C467" }}>$8.000 por 1 semana</b>.</div>
        {msgNov && <div style={{ marginTop: 8, fontSize: 13, color: "#9FE0AA", fontWeight: 700 }}>{msgNov}</div>}
        {puedeNov ? (
          <div>
            <label style={lbl}>Título *</label>
            <input value={nov.titulo} onChange={function (e) { var v = e.target.value; setNov(function (n) { return { ...n, titulo: v }; }); }} placeholder="Ej: Nueva torta de la casa" style={inp} />
            <label style={lbl}>Contalo en pocas palabras *</label>
            <textarea value={nov.texto} onChange={function (e) { var v = e.target.value; setNov(function (n) { return { ...n, texto: v }; }); }} rows={3} placeholder="Qué es, cuándo y cualquier condición. Sin precios que no puedas sostener." style={{ ...inp, resize: "vertical" }} />
            <label style={lbl}>Foto (opcional)</label>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <input type="file" accept="image/*" onChange={elegirFoto} style={{ fontSize: 12.5, color: "#C8C8C8", maxWidth: 220 }} />
              {subiendoFoto && <span style={{ fontSize: 12, color: "#D4A017" }}>subiendo…</span>}
              {nov.foto_url && !subiendoFoto && <img src={nov.foto_url} alt="foto" style={{ height: 44, borderRadius: 6 }} />}
            </div>
            <div onClick={function () { setNov(function (n) { return { ...n, repetir: !n.repetir }; }); }} style={{ display: "flex", alignItems: "center", gap: 10, margin: "12px 0 6px", padding: "11px 12px", borderRadius: 10, border: "1px solid " + (nov.repetir ? "#D4A017" : "#2A2A2A"), background: nov.repetir ? "#2A1D05" : "#111", cursor: "pointer" }}>
              <span style={{ width: 22, height: 22, borderRadius: 6, border: "2px solid " + (nov.repetir ? "#D4A017" : "#555"), background: nov.repetir ? "#D4A017" : "none", color: "#1A1200", fontWeight: 900, fontSize: 15, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>{nov.repetir ? "✓" : ""}</span>
              <span style={{ fontSize: 13.5, fontWeight: 800 }}>🔁 Repetir novedad semanal<span style={{ display: "block", fontSize: 11.5, fontWeight: 400, color: "#9A9A9A", marginTop: 2 }}>{nov.repetir ? "Se repite sola cada semana hasta que la desactives." : "Si no la activás, la novedad se va cuando pasa la semana."}</span></span>
            </div>
            {!nov.repetir && <div><label style={lbl}>Se muestra hasta (si lo dejás vacío, 7 días)</label>
            <input type="date" value={nov.hasta} onChange={function (e) { var v = e.target.value; setNov(function (n) { return { ...n, hasta: v }; }); }} style={inp} /></div>}
            {errorNov && <div style={{ fontSize: 13, color: "#F0A090", marginBottom: 8 }}>{errorNov}</div>}
            <button onClick={enviarNov} disabled={enviandoNov || subiendoFoto} style={{ width: "100%", padding: "12px", borderRadius: 10, border: "none", background: enviandoNov || subiendoFoto ? "#2A2A2A" : "#8B6A1A", color: "#fff", fontFamily: "inherit", fontSize: 14.5, fontWeight: 800, cursor: "pointer" }}>{enviandoNov ? "Enviando…" : "Enviar novedad para revisión"}</button>
          </div>
        ) : (
          <div style={{ marginTop: 10, background: "#16120A", border: "1px solid #D4A01755", borderRadius: 10, padding: "10px 12px", fontSize: 13, color: "#E5C467", lineHeight: 1.45 }}>{repiteActiva ? "Tu novedad se repite cada semana, así que ya ocupa tu novedad semanal. Para cargar una distinta, desactivá la repetición abajo (la actual se va cuando pasa la semana) y cargá la nueva desde la semana que viene." : "Ya mandaste tu novedad de esta semana. La próxima podés cargarla desde el lunes."}
            <div style={{ marginTop: 8, padding: "9px 11px", borderRadius: 8, background: "#241A06", border: "1px solid #D4A017", color: "#F5D98A", fontWeight: 700 }}>💲 ¿Querés publicar otra novedad en la misma semana? Cuesta <b>$8.000</b> y dura <b>1 semana</b>.{wspAdm && <a href={linkWsp(wspAdm, "Hola! Quiero publicar otra novedad esta semana en la Comunidad PA Gastronómica (8.000 pesos, 1 semana). Mi comercio: " + ((pub && pub.nombre) || ""))} target="_blank" rel="noreferrer" style={{ display: "block", marginTop: 6, color: "#25D366", fontWeight: 800, textDecoration: "none" }}>💬 Pedirlo por WhatsApp →</a>}</div></div>
        )}
        {novs.length > 0 && (
          <div style={{ marginTop: 12 }}>
            <div style={{ fontSize: 11, color: "#8C8C8C", textTransform: "uppercase", letterSpacing: 1, fontWeight: 700, marginBottom: 4 }}>Tus novedades</div>
            {novs.slice(0, 5).map(function (n) { return (
              <div key={n.id} style={{ borderTop: "1px solid #1A1A1A", padding: "7px 0", fontSize: 13 }}>
                <b>{n.titulo}</b>
                <div style={{ fontSize: 11.5, color: n.estado === "aprobada" ? "#8FD19A" : n.estado === "rechazada" ? "#E0714A" : "#E5C467" }}>{n.estado === "aprobada" ? "✓ Publicada" + (n.repetir ? " · 🔁 se repite cada semana" : (n.hasta ? " hasta el " + fechaCorta(n.hasta) : "")) : n.estado === "rechazada" ? "✕ No se aprobó" + (n.motivo ? ": " + n.motivo : "") : "📝 En revisión"}</div>
                {n.estado === "aprobada" && n.activa !== false && <button onClick={function () { cambiarRepeticion(n, !n.repetir); }} style={{ marginTop: 5, padding: "6px 11px", borderRadius: 8, border: "1px solid " + (n.repetir ? "#D4A017" : "#3A3A3A"), background: n.repetir ? "#2A1D05" : "none", color: n.repetir ? "#F5C542" : "#C8C8C8", fontFamily: "inherit", fontSize: 12, fontWeight: 800, cursor: "pointer" }}>{n.repetir ? "🔁 Se repite cada semana · tocá para dejar de repetir" : "🔁 Repetir novedad semanal"}</button>}
              </div>); })}
          </div>
        )}
      </div>

      {pub && !pausado && (
        <div style={tarj}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>🔗 Tu link para compartir</div>
          <div style={{ fontSize: 12.5, color: "#9A9A9A", lineHeight: 1.45, marginTop: 3 }}>Un link propio que abre la comunidad con tu tarjeta a la vista. Mandalo por WhatsApp o ponelo en tu Instagram: quien se suma desde ahí queda anotado como socio que trajiste vos.</div>
          {(function () {
            var link = window.location.origin + "/grupo/?de=" + id + "&c=" + id;
            var texto = "Mirá lo que tenemos en " + ((pub && pub.nombre) || "mi comercio") + " para los socios de la Comunidad PA Gastronómica 👇 " + link;
            return (
              <div>
                <div style={{ marginTop: 8, padding: "9px 11px", background: "#0D0D0D", border: "1px solid #2A2A2A", borderRadius: 9, fontSize: 12, color: "#E5C467", wordBreak: "break-all" }}>{link}</div>
                <div style={{ display: "flex", gap: 8, marginTop: 8, flexWrap: "wrap" }}>
                  <a href={"https://wa.me/?text=" + encodeURIComponent(texto)} target="_blank" rel="noreferrer" style={{ padding: "9px 14px", borderRadius: 10, background: "#25D366", color: "#08240f", fontSize: 13, fontWeight: 800, textDecoration: "none" }}>💬 Mandarlo por WhatsApp</a>
                  <button onClick={function () { try { navigator.clipboard.writeText(link); setMsgLink("✓ Link copiado"); setTimeout(function () { setMsgLink(""); }, 2500); } catch (e) {} }} style={{ padding: "9px 14px", borderRadius: 10, border: "1px solid #333", background: "#161616", color: "#F0EDE8", fontFamily: "inherit", fontSize: 13, cursor: "pointer" }}>{msgLink || "Copiar el link"}</button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {pub && !pausado && (
        <div style={tarj}>
          <div style={{ fontSize: 15, fontWeight: 800 }}>📣 Tu placa para redes</div>
          <div style={{ fontSize: 12.5, color: "#9A9A9A", lineHeight: 1.45, marginTop: 3 }}>Una imagen lista para publicar: «Somos parte de la Comunidad PA Gastronómica», con tu logo, tu nombre y tu promo de hoy. Publicala en tus redes y etiquetá a la Comunidad PA Gastronómica: te ayuda a vos y a la comunidad.</div>
          {msgPlaca && <div style={{ marginTop: 8, fontSize: 13, color: "#9FE0AA", fontWeight: 700 }}>{msgPlaca}</div>}
          <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
            {[["post", "⬇️ Para publicación"], ["historia", "⬇️ Para historias"]].map(function (t) {
              return <button key={t[0]} disabled={haciendoPlaca} onClick={function () { bajarPlaca(t[0]); }} style={{ flex: "1 1 150px", padding: "11px", borderRadius: 10, border: "1px solid #3A7D4488", background: "#3A7D4422", color: "#8FD19A", fontFamily: "inherit", fontSize: 13.5, fontWeight: 800, cursor: "pointer" }}>{haciendoPlaca === t[0] ? "Armando…" : t[1]}</button>;
            })}
          </div>
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #1E1E1E" }}>
            <div style={{ fontSize: 15, fontWeight: 800 }}>🖨️ Cartel para tu mostrador</div>
            <div style={{ fontSize: 12.5, color: "#9A9A9A", lineHeight: 1.45, marginTop: 3 }}>Una hoja A4 para imprimir y pegar en tu local: «Somos parte de la Comunidad PA Gastronómica», con tu logo, tu promo y un código QR. Quien lo escanea se suma a la comunidad, y te contamos cuántos socios nuevos trajiste (lo ves en <b style={{ color: "#F0EDE8" }}>Mis números</b>).</div>
            <button disabled={haciendoCartel} onClick={bajarCartel} style={{ marginTop: 10, width: "100%", padding: "11px", borderRadius: 10, border: "1px solid #3A7D4488", background: "#3A7D4422", color: "#8FD19A", fontFamily: "inherit", fontSize: 13.5, fontWeight: 800, cursor: "pointer" }}>{haciendoCartel ? "Armando…" : "⬇️ Bajar el cartel para imprimir"}</button>
          </div>
          <div style={{ fontSize: 11, color: "#7E7E7E", marginTop: 8, lineHeight: 1.45 }}>Muestra lo que está publicado hoy en tu tarjeta. Si cambiás tu promo, volvé a bajarla cuando se apruebe.</div>
        </div>
      )}

      </div>)}
      </div>
      )}
    </div></div>
  );
}

