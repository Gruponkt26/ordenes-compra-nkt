@echo off
rem Imprime un ticket de control de mentira (la cuenta del cliente) con el QR de la comunidad, en la impresora USB de la barra.
rem Sirve para ver que el QR sale bien ANTES de usarlo en serio. Despues de imprimirlo, escanealo con el celular: tiene que abrir la pagina de la comunidad.
rem Si el QR no sale o sale cualquier cosa, apagalo agregando  --sin-qr  en la linea de "node barra.js" de iniciar-barra.bat.
cd /d "%~dp0"
node barra.js --demo-control --usb-guardada
echo.
pause
