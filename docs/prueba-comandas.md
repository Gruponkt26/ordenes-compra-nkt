# Prueba de comandas · El Bodegón

Las comandas se usan solo en **El Bodegón** (Kusama no se integra). Nada de esto se probó todavía con impresoras reales.

## Antes de empezar (una sola vez, en la PC de impresión)
1. Copiar a la carpeta `comandera` los archivos nuevos: `barra.js`, `comandera.js` y `probar-qr.bat`.
2. **Dejar** `set NKT_LOCAL=l1` en `iniciar-barra.bat` y en `iniciar-cocina.bat`: la PC imprime solo lo del Bodegón y los tickets salen como siempre.
3. Para la prueba, agregar `--con-pruebas` al final de la línea de `node` en los dos:
   - barra: `node barra.js --usb-guardada --con-pruebas`
   - cocina: `node barra.js --destino cocina --ip 192.168.1.222 --con-pruebas`
4. Cerrar y abrir `iniciar-todo.bat`.

## Prueba
1. Comandas del Bodegón → **🎮 Practicar (simulador)**.
2. Abrir el turno: pide **quién abre la caja** (responsable de caja).
3. Marchar una comanda con comida y bebida (sale en barra y en cocina). Revisar que salga **una sola vez** en cada impresora, sin "?" delante de "Mesa".
4. Probar la pantalla de cocina, si la usan.
5. Cobrar la cuenta y **imprimir la cuenta (ticket de control)**: tiene que traer el **QR de la comunidad** al pie. Escanearlo con el celular: abre la página de la comunidad. (Antes se puede probar solo el QR con `probar-qr.bat`.)
6. Cerrar el turno: pide **quién cierra la caja**.

## Al terminar
1. **🔄 Empezar de cero** y **Salir de la práctica**.
2. En la PC de impresión: sacar `--con-pruebas` de los dos `.bat` y reiniciar `iniciar-todo.bat`.
3. Mirar la caja del día: igual que antes de la prueba.

## Para arrancar en serio
- Interruptor de papel de cocina prendido (Comandas → "Imprimir también en papel lo que va a la cocina").
- `iniciar-todo.bat` en la carpeta Inicio de Windows y la PC de impresión sin dormirse.
- Categorías de bebida marcadas (hecho).
- Impresora de cocina con IP fija.
- Un mozo o cajero con una comanda de práctica hecha.

## Abierto
- Pantalla de cocina: no se revisó.
- Verificación de caja: se retoma junto con las comandas (que el esperado salga de los cobros y un solo control al cerrar el turno).
- Si el QR del ticket no sale bien: agregar `--sin-qr` a la línea `node barra.js …` de `iniciar-barra.bat`.
