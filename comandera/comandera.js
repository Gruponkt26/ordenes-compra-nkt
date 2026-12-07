// ─── COMANDERA TÉRMICA ────────────────────────────────────────────────────────
// Habla ESC/POS por red con la impresora de la cocina (3nstar, 80mm, puerto 9100).
//
// No usa ninguna librería: sólo `net`, que viene con Node. Es a propósito — esto
// corre en una PC de un local, y cada dependencia es una cosa más que puede faltar
// el día que haya que reinstalarlo.

const net = require("net");

const CONFIG = {
  ip: process.env.COMANDERA_IP || "192.168.1.222",
  puerto: parseInt(process.env.COMANDERA_PUERTO || "9100", 10),
  // Caracteres por línea. 80mm de papel son 48 con la fuente normal.
  ancho: parseInt(process.env.COMANDERA_ANCHO || "48", 10),
  // Tabla de caracteres de la impresora. 19 es CP858 y 2 es CP850: las dos tienen
  // los acentos y la ñ. Si el ticket de prueba sale con símbolos raros, probar con 2.
  codepage: parseInt(process.env.COMANDERA_CODEPAGE || "19", 10),
};

// ─── ESC/POS ──────────────────────────────────────────────────────────────────
const ESC = 0x1b, GS = 0x1d;
const CMD = {
  init:        [ESC, 0x40],
  // FS . apaga el modo de caracteres chinos (GBK), que muchas térmicas traen prendido y que rompe los acentos.
  // Con esto las tablas 19, 2, 0 y 16 imprimen bien la ñ y los acentos (probado en la comandera de la cocina).
  sinChino:    [0x1c, 0x2e],
  codepage:   (n) => [ESC, 0x74, n],
  izquierda:   [ESC, 0x61, 0],
  centro:      [ESC, 0x61, 1],
  derecha:     [ESC, 0x61, 2],
  negritaOn:   [ESC, 0x45, 1],
  negritaOff:  [ESC, 0x45, 0],
  normal:      [GS, 0x21, 0x00],
  grande:      [GS, 0x21, 0x11], // doble alto y ancho
  altoDoble:   [GS, 0x21, 0x01],
  avanzar:     (n) => [ESC, 0x64, n],
  cortar:      [GS, 0x56, 0x42, 0x00], // corte parcial, avanzando el papel
  // Código QR con los comandos propios de la impresora (GS ( k, modelo 2, corrección M): no hace falta ninguna librería.
  // `tam` es el tamaño de cada cuadradito (de 1 a 16); 6 queda bien en papel de 80 mm.
  qr: (texto, tam) => {
    const datos = Array.from(Buffer.from(String(texto), "latin1"));
    const n = datos.length + 3;
    return [
      GS, 0x28, 0x6b, 4, 0, 49, 65, 50, 0,                 // modelo 2
      GS, 0x28, 0x6b, 3, 0, 49, 67, tam || 6,              // tamaño
      GS, 0x28, 0x6b, 3, 0, 49, 69, 49,                    // corrección de errores M
      GS, 0x28, 0x6b, n & 0xff, n >> 8, 49, 80, 48, ...datos, // guardar el texto
      GS, 0x28, 0x6b, 3, 0, 49, 81, 48,                    // imprimirlo
    ];
  },
};

// Las térmicas no hablan UTF-8: cada acento hay que mandarlo con el byte que le
// corresponde en la tabla de caracteres de la impresora. Esto es CP850/CP858, que
// es lo que entienden las 3nstar y casi todas las demás.
const ACENTOS = {
  "á":0xa0,"é":0x82,"í":0xa1,"ó":0xa2,"ú":0xa3,
  "Á":0xb5,"É":0x90,"Í":0xd6,"Ó":0xe0,"Ú":0xe9,
  "ñ":0xa4,"Ñ":0xa5,"ü":0x81,"Ü":0x9a,
  "¿":0xa8,"¡":0xad,"°":0xf8,"º":0xa7,"ª":0xa6,"€":0xd5,
};

// Para volver atrás: la previsualización tiene que mostrar letras, no los bytes que
// entiende la impresora, o parece roto cuando en realidad está bien.
const ACENTOS_INVERSO = Object.fromEntries(Object.entries(ACENTOS).map(([ch, b]) => [b, ch]));

function codificar(texto) {
  const bytes = [];
  for (const ch of String(texto)) {
    if (ACENTOS[ch] !== undefined) bytes.push(ACENTOS[ch]);
    else {
      const c = ch.codePointAt(0);
      // Lo que no es ASCII ni un acento conocido sale como "?" en vez de ensuciar
      // el ticket con basura binaria.
      bytes.push(c < 128 ? c : 0x3f);
    }
  }
  return Buffer.from(bytes);
}

// ─── ARMADO DEL TICKET ────────────────────────────────────────────────────────
// Corta por palabras, no por letras: un plato que no entra se parte en dos líneas
// enteras y no a la mitad de "Provoleta".
function envolver(texto, ancho, sangria) {
  const pref = " ".repeat(sangria || 0);
  const palabras = String(texto).split(/\s+/).filter(Boolean);
  const lineas = [];
  let actual = "";
  for (const palabra of palabras) {
    const tentativa = actual ? actual + " " + palabra : palabra;
    if ((pref + tentativa).length <= ancho) { actual = tentativa; continue; }
    if (actual) lineas.push(pref + actual);
    // Una palabra sola más larga que el papel se corta a lo bruto, no hay otra.
    actual = palabra.length > ancho - pref.length ? palabra.slice(0, ancho - pref.length) : palabra;
  }
  if (actual) lineas.push(pref + actual);
  return lineas.length ? lineas : [pref];
}

function dosColumnas(izq, der, ancho) {
  const relleno = Math.max(1, ancho - izq.length - der.length);
  return izq + " ".repeat(relleno) + der;
}

function pesos(n) {
  return "$" + Math.round(Number(n) || 0).toLocaleString("es-AR");
}

// Ticket de control (precuenta) para el cliente, con el formato del que ya se usaba: local y dirección,
// «Control del Pedido», mesa, fecha, hora y mozo, una tabla Cant. · Descripción · Subtot. · Total, y los totales.
function armarControl(t, c) {
  const partes = [];
  const crudo = (arr) => partes.push(Buffer.from(arr));
  const linea = (txt) => partes.push(codificar((txt === undefined ? "" : txt) + "\n"));
  const dinero = (n) => (Math.round((Number(n) || 0) * 100) / 100).toFixed(2);
  const W = c.ancho;
  crudo(CMD.init); crudo(CMD.sinChino); crudo(CMD.codepage(c.codepage));
  crudo(CMD.centro);
  crudo(CMD.grande); linea(t.local || ""); crudo(CMD.normal);
  if (t.direccion) { crudo(CMD.altoDoble); envolver(t.direccion, W, 0).forEach(linea); crudo(CMD.normal); }
  linea();
  crudo(CMD.negritaOn); crudo(CMD.altoDoble); linea("Control del Pedido"); crudo(CMD.normal); crudo(CMD.negritaOff);
  crudo(CMD.izquierda);
  crudo(CMD.altoDoble); crudo(CMD.negritaOn);
  linea(t.mesa || "");
  crudo(CMD.negritaOff);
  linea("Fecha: " + (t.fecha || "") + "   Hora: " + (t.horaSolo || ""));
  if (t.mozo) linea("Mozo: " + t.mozo);
  if (t.personas) linea("Personas: " + t.personas);
  crudo(CMD.normal);
  linea("-".repeat(W));
  // Columnas: Cant. (5) · Descripción (resto) · Subtot. (9) · Total (10)
  const wCant = 5, wSub = 9, wTot = 10, wDesc = W - wCant - wSub - wTot - 3;
  const der = (s, n) => String(s).padStart(n).slice(-n);
  crudo(CMD.negritaOn);
  linea("Cant.".padEnd(wCant) + " " + "Descripcion".padEnd(wDesc) + " " + der("Subtot.", wSub) + " " + der("Total", wTot));
  crudo(CMD.negritaOff);
  linea("-".repeat(W));
  crudo(CMD.altoDoble);
  for (const i of t.items || []) {
    const cant = Number(i.cant) || 1, unit = Number(i.precio) || 0;
    const desc = envolver(i.nombre || "", wDesc, 0);
    linea(String(cant.toFixed(2)).padEnd(wCant).slice(0, wCant) + " " + desc[0].padEnd(wDesc) + " " + der(dinero(unit), wSub) + " " + der(dinero(unit * cant), wTot));
    for (const resto of desc.slice(1)) linea(" ".repeat(wCant + 1) + resto);
  }
  crudo(CMD.normal);
  linea("-".repeat(W));
  crudo(CMD.altoDoble);
  linea(dosColumnas("Subtotal:", dinero(t.subtotal), W));
  linea(dosColumnas("Descuento:" + (t.motivoDescuento ? " (" + t.motivoDescuento + ")" : ""), Number(t.descuento) > 0 ? "-" + dinero(t.descuento) : "", W));
  crudo(CMD.negritaOn);
  linea(dosColumnas("Total:", dinero(t.total), W));
  crudo(CMD.negritaOff); crudo(CMD.normal);
  linea();
  // QR para sumarse a la comunidad: el ticket de control es el que se lleva el cliente. Se apaga con --sin-qr.
  if (t.qr) {
    crudo(CMD.centro); crudo(CMD.negritaOn); linea("Sumate a la Comunidad PA Gastronomica"); crudo(CMD.negritaOff);
    linea("y obtene beneficios en los comercios adheridos");
    crudo(CMD.qr(t.qr, 6));
    linea(String(t.qr).replace(/^https?:\/\//, ""));
    linea();
  }
  crudo(CMD.centro); crudo(CMD.negritaOn); linea("DOCUMENTO NO VALIDO COMO FACTURA"); crudo(CMD.negritaOff);
  crudo(CMD.avanzar(4));
  crudo(CMD.cortar);
  return Buffer.concat(partes);
}

// Devuelve el buffer listo para mandarle a la impresora.
function armar(ticket, cfg) {
  const c = { ...CONFIG, ...(cfg || {}) };
  if (ticket.control) return armarControl(ticket.control, c);
  const partes = [];
  const crudo = (arr) => partes.push(Buffer.from(arr));
  const linea = (txt) => partes.push(codificar((txt === undefined ? "" : txt) + "\n"));

  crudo(CMD.init);
  crudo(CMD.sinChino);
  crudo(CMD.codepage(c.codepage));

  // Encabezado: lo que el cocinero tiene que ver de un vistazo desde lejos
  crudo(CMD.centro);
  crudo(CMD.grande);
  linea(ticket.tipo || "COMANDA");
  crudo(CMD.normal);
  crudo(CMD.negritaOn);
  linea(ticket.local || "");
  crudo(CMD.negritaOff);
  crudo(CMD.izquierda);
  linea("-".repeat(c.ancho));
  // Número, fecha, mozo y dirección en doble alto (mismo ancho: entran los mismos caracteres por línea).
  crudo(CMD.altoDoble);
  crudo(CMD.negritaOn);
  linea(dosColumnas(
    ticket.numero ? "Comanda #" + ticket.numero : "",
    ticket.hora || "",
    c.ancho
  ));
  crudo(CMD.negritaOff);
  if (ticket.mozo) linea("Mozo: " + ticket.mozo);
  if (ticket.personas) linea("Personas: " + ticket.personas);
  if (ticket.direccion) envolver("Dir: " + ticket.direccion, c.ancho, 0).forEach(linea);
  if (ticket.telefono) linea("Tel: " + ticket.telefono);
  crudo(CMD.normal);
  linea("-".repeat(c.ancho));
  linea();

  // Ítems: la cantidad va pegada al margen y el nombre en negrita, porque es lo
  // único que la cocina realmente lee.
  for (const item of ticket.items || []) {
    crudo(CMD.altoDoble);   // los ítems y sus aclaraciones, más grandes: es lo que la cocina lee de lejos
    const cant = String(item.cant || 1) + "x ";
    const nombre = envolver(item.nombre || "", c.ancho - cant.length, 0);
    crudo(CMD.negritaOn);
    linea(cant + nombre[0]);
    for (const resto of nombre.slice(1)) linea(" ".repeat(cant.length) + resto);
    crudo(CMD.negritaOff);
    // La aclaración es lo que arruina un plato si no se lee: va indentada y sola.
    if (item.nota) envolver(">> " + item.nota, c.ancho, cant.length).forEach(linea);
    if (item.precio !== undefined && item.precio !== null) {
      linea(dosColumnas("", pesos(item.precio * (item.cant || 1)), c.ancho));
    }
    crudo(CMD.normal);
    linea();
  }

  if (ticket.total !== undefined && ticket.total !== null) {
    linea("-".repeat(c.ancho));
    crudo(CMD.altoDoble);
    // El total va en alto doble, así que entran la mitad de caracteres por línea.
    linea(dosColumnas("TOTAL", pesos(ticket.total), c.ancho));
    crudo(CMD.normal);
  }

  const notas = (Array.isArray(ticket.nota) ? ticket.nota : [ticket.nota]).filter(Boolean);   // una o varias líneas al pie
  if (notas.length) {
    linea("-".repeat(c.ancho));
    crudo(CMD.altoDoble);
    for (const n of notas) envolver(n, c.ancho, 0).forEach(linea);
    crudo(CMD.normal);
  }

  crudo(CMD.avanzar(4));
  crudo(CMD.cortar);
  return Buffer.concat(partes);
}

// ─── ENVÍO ────────────────────────────────────────────────────────────────────
// Abre el socket, manda y cierra. Si la impresora no contesta en 8 segundos, falla
// con un mensaje que dice qué pasó: "no imprimió" sin más no le sirve a nadie.
function enviar(buffer, cfg) {
  const c = { ...CONFIG, ...(cfg || {}) };
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let listo = false;
    socket.setTimeout(8000);
    socket.on("timeout", () => {
      socket.destroy();
      if (!listo) reject(new Error("La impresora " + c.ip + ":" + c.puerto + " no contestó en 8 segundos. ¿Está prendida y en la red?"));
    });
    socket.on("error", (e) => {
      socket.destroy();
      if (!listo) reject(new Error(
        e.code === "ECONNREFUSED" ? "La impresora " + c.ip + " rechazó la conexión en el puerto " + c.puerto + ". ¿Es el puerto correcto?" :
        e.code === "EHOSTUNREACH" || e.code === "ENETUNREACH" ? "No se llega a " + c.ip + ". ¿Está la PC en la misma red que la impresora?" :
        "Error hablando con la impresora: " + e.message
      ));
    });
    socket.connect(c.puerto, c.ip, () => {
      socket.write(buffer, () => {
        listo = true;
        socket.end();
        resolve();
      });
    });
  });
}

// Impresora USB: no tiene IP, así que se le manda el papel por Windows, por el nombre con el que figura en «Impresoras y escáneres».
// Va como documento RAW (los bytes de la impresora, sin pasar por el driver gráfico) con imprimir-usb.ps1: no comparte la impresora
// ni le cambia nada, y convive con lo que ya la use (el spooler de Windows va haciendo cola).
const os = require("os");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
function enviarUSB(buffer, nombre) {
  return new Promise((resolve, reject) => {
    if (process.platform !== "win32" && !process.env.COMANDERA_POWERSHELL) return reject(new Error("La impresora USB solo se maneja desde Windows. Esta PC no es Windows."));
    const archivo = path.join(os.tmpdir(), "comanda_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6) + ".bin");
    fs.writeFileSync(archivo, buffer);
    const ps = process.env.COMANDERA_POWERSHELL || "powershell.exe";
    let listo = false;
    const salir = (fn, arg) => { if (listo) return; listo = true; fn(arg); };
    // -InputFormat None y cerrar la entrada: PowerShell 2.0 (Windows 7) se queda esperando datos y no termina nunca.
    const hijo = execFile(ps, ["-NoProfile", "-NonInteractive", "-InputFormat", "None", "-ExecutionPolicy", "Bypass", "-File", path.join(__dirname, "imprimir-usb.ps1"), "-Impresora", nombre, "-Archivo", archivo], { timeout: 30000, windowsHide: true }, (err, out, errout) => {
      try { fs.unlinkSync(archivo); } catch (e) {}
      // Si el script ya avisó «OK-NKT», el ticket salió: no importa cómo termine PowerShell después.
      if (String(out || "").indexOf("OK-NKT") !== -1) return salir(resolve);
      if (err) return salir(reject, new Error(String(errout || err.message).trim().split("\n").filter(Boolean)[0] || "No se pudo imprimir por USB."));
      salir(resolve);
    });
    try { hijo.stdin.end(); } catch (e) {}
    hijo.stdout.on("data", (d) => {
      if (String(d).indexOf("OK-NKT") !== -1) { salir(resolve); try { hijo.kill(); } catch (e) {} }
    });
  });
}
// Los nombres de las impresoras instaladas en Windows, para elegir bien el de la barra.
function listarImpresorasWindows() {
  const ps = process.env.COMANDERA_POWERSHELL || "powershell.exe";
  const wmic = process.env.COMANDERA_WMIC || "wmic";
  const limpiar = (t) => String(t || "").split(/\r?\n/).map((x) => x.replace(/\0/g, "").trim()).filter(Boolean);
  // 1) PowerShell (Get-WmiObject anda desde Windows 7; Get-Printer no existe antes de Windows 8).
  const conPowerShell = () => new Promise((resolve, reject) => {
    execFile(ps, ["-NoProfile", "-Command", "Get-WmiObject -Class Win32_Printer | ForEach-Object { $_.Name }"], { timeout: 45000, windowsHide: true }, (err, out, errTxt) => {
      if (err) return reject(new Error("PowerShell: " + (limpiar(errTxt)[0] || err.message)));
      resolve(limpiar(out));
    });
  });
  // 2) wmic, que viene con Windows y no depende de PowerShell.
  const conWmic = () => new Promise((resolve, reject) => {
    execFile(wmic, ["printer", "get", "name"], { timeout: 45000, windowsHide: true }, (err, out, errTxt) => {
      if (err) return reject(new Error("wmic: " + (limpiar(errTxt)[0] || err.message)));
      resolve(limpiar(out).filter((x) => x.toLowerCase() !== "name"));
    });
  });
  return conPowerShell().catch((e) => ({ falla: e.message })).then((r) => {
    if (Array.isArray(r) && r.length) return r;
    return conWmic().catch((e) => ({ falla: (r && r.falla ? r.falla + " | " : "") + e.message })).then((r2) => {
      if (Array.isArray(r2) && r2.length) return r2;
      if (Array.isArray(r2)) return [];
      throw new Error("No se pudo leer la lista de impresoras. " + r2.falla);
    });
  });
}

// La impresora USB elegida se guarda en impresora.txt (al lado del programa), así no hay que escribir el nombre.
const ARCHIVO_IMPRESORA = require("path").join(__dirname, "impresora.txt");
function impresoraGuardada() {
  try { return require("fs").readFileSync(ARCHIVO_IMPRESORA, "utf8").replace(/^\uFEFF/, "").trim(); } catch (e) { return ""; }
}
// Muestra las impresoras numeradas, pregunta cuál es y la guarda. Devuelve el nombre elegido.
async function elegirImpresoraUSB() {
  const lista = await listarImpresorasWindows();
  if (!lista.length) throw new Error("Windows no muestra ninguna impresora instalada.");
  console.log("Impresoras instaladas en esta PC:\n");
  lista.forEach((n, i) => console.log("  " + (i + 1) + ")  " + n));
  const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });
  const n = await new Promise((res) => rl.question("\nEscribí el NÚMERO de la impresora de la barra y apretá Enter: ", (r) => { rl.close(); res(parseInt(r, 10)); }));
  if (!(n >= 1 && n <= lista.length)) throw new Error("Ese número no está en la lista.");
  const nombre = lista[n - 1];
  require("fs").writeFileSync(ARCHIVO_IMPRESORA, nombre, "utf8");
  console.log("\nElegiste: " + nombre + "  (queda guardada en impresora.txt)\n");
  return nombre;
}

function imprimir(ticket, cfg) {
  const c = { ...CONFIG, ...(cfg || {}) };
  const buf = armar(ticket, cfg);
  return c.usb ? enviarUSB(buf, c.usb) : enviar(buf, cfg);
}

// Cómo se vería el ticket, sin impresora de por medio. Sirve para mirar el formato
// acá y para entender qué salió mal cuando lo impreso no es lo esperado.
function previsualizar(ticket, cfg) {
  const c = { ...CONFIG, ...(cfg || {}) };
  const bytes = armar(ticket, c);
  let texto = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    // Saltear los comandos, que no se imprimen: son instrucciones para la impresora.
    if (b === 0x1c && bytes[i + 1] === 0x2e) { i += 1; continue; }              // sin modo chino
    if (b === ESC || b === GS) {
      const sig = bytes[i + 1];
      if (b === ESC && sig === 0x40) { i += 1; continue; }                       // init
      if (b === ESC && (sig === 0x74 || sig === 0x61 || sig === 0x45 || sig === 0x64)) { i += 2; continue; }
      if (b === GS && sig === 0x28 && bytes[i + 2] === 0x6b) {                   // QR: en la vista previa se muestra el texto, no el dibujo
        const largo = bytes[i + 3] + bytes[i + 4] * 256;
        if (bytes[i + 5] === 49 && bytes[i + 6] === 80) texto += "\n        [ CODIGO QR: " + bytes.slice(i + 8, i + 5 + largo).toString("latin1") + " ]\n";
        i += 4 + largo; continue;
      }
      if (b === GS && sig === 0x21) { i += 2; continue; }                        // tamaño
      if (b === GS && sig === 0x56) { i += 3; continue; }                        // corte
      continue;
    }
    texto += ACENTOS_INVERSO[b] !== undefined ? ACENTOS_INVERSO[b] : String.fromCharCode(b);
  }
  return texto;
}

module.exports = { CONFIG, imprimir, armar, enviar, enviarUSB, listarImpresorasWindows, impresoraGuardada, elegirImpresoraUSB, previsualizar, codificar, envolver, dosColumnas };
