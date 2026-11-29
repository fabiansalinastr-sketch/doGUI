# Pone la clave de Brevo en el servidor de doGui sin que quede en el historial ni en el chat.
# Uso: powershell -ExecutionPolicy Bypass -File C:\Users\HP\Downloads\Dogui\scripts\configurar-correo.ps1
$k = (Read-Host 'Pega SOLO la clave de Brevo (empieza con xkeysib-)').Trim()
if ($k -notlike 'xkeysib-*') {
  Write-Host 'Eso no es una clave de Brevo: debe empezar con xkeysib-. Vuelve a intentarlo.' -ForegroundColor Red
  exit 1
}
$k | ssh -i "$HOME\.ssh\dogui_hetzner" root@49.13.134.206 /opt/dogui/scripts/configurar-correo.sh facturas@doguirest.com.co
