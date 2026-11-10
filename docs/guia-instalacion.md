# Guía de instalación de doGui en un restaurante

Esta guía instala doGui en **una computadora del restaurante** que hace de servidor. Los
celulares de los meseros, la tablet de cocina y la caja se conectan a ella por el **Wi-Fi del
restaurante**. No hace falta internet para trabajar: todo funciona dentro del local.

> Tiempo aproximado: 1 a 1,5 horas la primera vez (la mayor parte es descargar e instalar).

---

## 0. Qué necesitas

| Qué                              | Detalle                                                                                                                                                 |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Computadora del restaurante      | Windows 10 u 11 de 64 bits, 8 GB de RAM o más, 20 GB libres. Que quede **encendida** durante el servicio, idealmente conectada al router **por cable**. |
| Internet (solo para instalar)    | Para descargar Docker y construir doGui la primera vez. Después funciona sin internet.                                                                  |
| Acceso al router del restaurante | Para dejar fija la IP de la computadora (paso 6). Si no lo tienes, pídeselo al técnico de internet.                                                     |
| Celulares / tablets              | Conectados al **mismo Wi-Fi** que la computadora.                                                                                                       |
| Impresora térmica (opcional)     | De 80 mm, instalada en la computadora o tablet de caja.                                                                                                 |

---

## 1. En tu computadora actual: preparar el programa

1. Abre PowerShell en la carpeta del proyecto (`C:\Users\HP\Downloads\Dogui`).
2. Crea el paquete del programa:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\empaquetar.ps1
   ```

   Se crea en el Escritorio un archivo como `dogui-20261109-abc1234.zip` (menos de 1 MB).

3. Copia ese `.zip` a la computadora del restaurante (USB, Google Drive, WhatsApp Web…).

> El paquete **no** incluye tus datos de prueba ni las claves de esta computadora: el restaurante
> empieza limpio, con claves propias. (Si quisieras llevar datos, ver el apartado 13.)

---

## 2. En la computadora del restaurante: instalar Docker Desktop

1. Descarga **Docker Desktop para Windows** desde <https://www.docker.com/products/docker-desktop/>
   e instálalo con las opciones por defecto (usa **WSL 2**).
2. **Reinicia** la computadora si lo pide.
3. Abre Docker Desktop y espera a que diga **"Docker Desktop is running"** (abajo a la izquierda).
   Puedes saltar el inicio de sesión de Docker ("Skip").
4. En Docker Desktop → **Settings (⚙) → General**, activa
   **"Start Docker Desktop when you sign in to your computer"**. Así doGui arranca solo al
   encender la computadora.

> No necesitas instalar Node.js ni pnpm en esta computadora: Docker construye todo por dentro.

---

## 3. Que la computadora no se duerma

Windows → **Configuración → Sistema → Inicio/apagado y suspensión**:

- **Pantalla:** la que quieras.
- **Suspensión (con corriente):** **Nunca**.

Si la computadora se suspende, los celulares pierden la conexión con doGui.

---

## 4. Descomprimir doGui

1. Descomprime el `.zip` en **`C:\doGui`** (debe quedar `C:\doGui\docker-compose.yml`).
   Evita carpetas como Descargas o Escritorio, que se limpian o sincronizan.
2. Abre la carpeta `C:\doGui`, haz clic en la barra de dirección, escribe `powershell` y pulsa
   Enter. Se abre PowerShell **ya ubicado en esa carpeta**.

---

## 5. Configurar y arrancar doGui

En esa ventana de PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\configurar.ps1
```

- Crea el archivo `.env` con **claves secretas únicas** para este restaurante.
- Muestra la **IP de la computadora** en la red del restaurante, por ejemplo `192.168.1.25`.
  **Anótala.**

> **Guarda una copia del archivo `C:\doGui\.env`** en un USB o lugar seguro (no lo compartas).
> Si algún día reinstalas doGui y quieres usar los respaldos, necesitas ese archivo.

Ahora construye y arranca doGui (la primera vez tarda **10 a 15 minutos**):

```powershell
docker compose up -d --build
```

Cuando termine, comprueba que está todo arriba:

```powershell
docker compose ps
```

Deben aparecer `postgres`, `api` y `web` con estado **Up** (la API dice `healthy` al minuto).

Prueba en el navegador de esa computadora: **<https://localhost>**. Saldrá un aviso de
"conexión no segura": es normal (el certificado es del propio local). Pulsa **Configuración
avanzada → Continuar**.

---

## 6. Red del restaurante (para que entren los celulares)

### 6.1 Marcar el Wi-Fi como red privada

Windows → **Configuración → Red e Internet → Wi-Fi** (o Ethernet si va por cable) → clic en la
red del restaurante → **Perfil de red: Privada**.

### 6.2 Permitir doGui en el firewall

Abre PowerShell **como administrador** (tecla Windows → escribe PowerShell → clic derecho →
**Ejecutar como administrador** → Sí; el título debe decir "Administrador: Windows PowerShell"):

```powershell
New-NetFirewallRule -DisplayName "doGui (red local)" -Direction Inbound -Protocol TCP -LocalPort 80,443 -Action Allow -Profile Private
```

### 6.3 Dejar fija la IP de la computadora (muy recomendado)

Si el router le cambia la IP a la computadora, los celulares dejan de encontrarla. En la
configuración del router, busca **"Reserva DHCP"**, "IP estática" o "Address Reservation" y
reserva para esta computadora la IP que anotaste en el paso 5.

> Si no puedes hacerlo y un día la IP cambia: en `C:\doGui` ejecuta
> `powershell -ExecutionPolicy Bypass -File .\scripts\configurar.ps1` y luego
> `docker compose up -d`, y usa la IP nueva en los celulares.

---

## 7. Crear tu cuenta de administrador de doGui

En PowerShell, en `C:\doGui`:

```powershell
docker compose exec api node dist/admin/crear-admin.js
```

Pide tu nombre y correo, y muestra una **contraseña temporal**. Guárdala. Para poner una propia:

```powershell
docker compose exec api node dist/admin/crear-admin.js --nombre "Tu nombre" --correo tu@correo.com --clave "TuClaveSegura2026" --si
```

Tu panel queda en **`https://<IP>/plataforma`** (o `https://localhost/plataforma`).

---

## 8. Crear el restaurante

Elige **una** forma:

- **Desde tu panel** (`/plataforma`) → **Nuevo restaurante**: nombre, RUC, dueño y su correo.
  Te muestra la contraseña temporal del dueño.
- **Por comando:**

  ```powershell
  docker compose exec api node dist/admin/crear-restaurante.js
  ```

Entrega al dueño su **correo y contraseña temporal**. Al entrar, puede cambiarla en
**Administrar → Usuarios**.

> **No ejecutes el seed de ejemplo** (`docker:seed`) en el restaurante: crea el restaurante de
> prueba "El Fogón" con ventas inventadas. Solo sirve para practicar.

---

## 9. Certificado para los celulares (quita el aviso de "no seguro")

En `C:\doGui`:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\certificado.ps1
```

Genera `C:\doGui\docker\certs\dogui-ca.crt`. Pásalo a cada celular/tablet (WhatsApp a ti
mismo, correo o cable) e instálalo:

- **Android:** Ajustes → Seguridad → **Cifrado y credenciales → Instalar un certificado →
  Certificado de CA** → elige el archivo.
- **iPhone/iPad:** ábrelo → Ajustes → **Perfil descargado → Instalar**. Luego Ajustes → General →
  Información → **Confianza de certificados** → actívalo.

Con el certificado instalado no sale el aviso y funciona mejor el modo sin conexión.

---

## 10. Configurar el restaurante (lo hace el dueño)

1. En la computadora o en su celular: **`https://<IP>`** → entra con su correo y contraseña.
2. **Administrar**, en este orden:
   1. **Estaciones:** Cocina, Parrilla, Bar…
   2. **Menú:** categorías y platos con precio y estación. En platos que se preparan en dos
      estaciones (ej. arroz con carne asada), marcar **"También se prepara en"**.
   3. **Mesas:** nombre y capacidad.
   4. **Usuarios:** meseros, cocina y caja, cada uno con su **PIN** de 4 dígitos.
   5. **Ajustes:** datos del local (RUC, dirección), IVA, servicio, tiempo de alerta de cocina.
3. **Vincular dispositivos:** en cada celular/tablet del personal, el dueño entra con su correo y
   va a **Panel → Dispositivos → Vincular este dispositivo**. Desde ahí, cada empleado entra
   solo con su PIN.
4. **Instalar como app:** en el celular, Chrome → menú ⋮ → **Agregar a la pantalla principal**;
   iPhone → Safari → **Compartir → Agregar a inicio**.

- **Carteles QR:** en **Administrar → Mesas → Carteles QR** revisa que la dirección sea
  `https://<IP>` (no `localhost`) e imprímelos. Si cambias de Wi-Fi o de IP, vuelve a
  imprimirlos.

---

## 11. Respaldos diarios (no lo saltes)

Hacer un respaldo ahora mismo:

```powershell
powershell -ExecutionPolicy Bypass -File C:\doGui\scripts\respaldo.ps1
```

Quedan en `C:\doGui\respaldos\` (se borran solos los de más de 30 días). **Copia de vez en
cuando esa carpeta a un USB o a la nube**: si se daña la computadora, los respaldos que estén
solo en ella se pierden con ella.

### Programarlo todos los días

1. Tecla Windows → escribe **Programador de tareas** → ábrelo.
2. **Crear tarea básica…** → Nombre: `Respaldo doGui`.
3. Desencadenador: **Diariamente**, a una hora en que la computadora esté encendida y sin
   servicio (por ejemplo 16:00, o al cerrar).
4. Acción: **Iniciar un programa**:
   - Programa: `powershell.exe`
   - Argumentos: `-ExecutionPolicy Bypass -File C:\doGui\scripts\respaldo.ps1`
   - Iniciar en: `C:\doGui`
5. Finalizar. (Opcional: en las propiedades de la tarea, marca "Ejecutar tanto si el usuario
   inició sesión como si no".)

### Restaurar un respaldo

Reemplaza **todos** los datos actuales por los del respaldo:

```powershell
powershell -ExecutionPolicy Bypass -File C:\doGui\scripts\restaurar.ps1 -Archivo C:\doGui\respaldos\dogui-20261120-1600.dump
```

Pide escribir `RESTAURAR` para confirmar.

---

## 12. El día del beta

Antes de abrir:

- [ ] Computadora encendida, Docker Desktop abierto, `https://localhost` carga.
- [ ] Celulares en el Wi-Fi del restaurante, con doGui abierto y vinculado.
- [ ] **Abrir caja** con el efectivo inicial (rol caja).
- [ ] Pedido de prueba completo: mesero toma pedido → cocina lo marca listo → aviso al mesero →
      caja cobra → imprimir comprobante de prueba (papel 80 mm).
- [ ] Probar apagar el Wi-Fi de un celular, tomar un pedido y volver a encenderlo: debe enviarse.

Durante el servicio:

- Los comprobantes son **simulados** ("sin validez tributaria"): sigue emitiendo tus facturas
  reales como lo haces hoy.
- Anota lo que moleste o falte: eso define la siguiente versión.

Al cerrar:

- **Cerrar caja** con el conteo de efectivo.
- Revisar el **panel del dueño** (ventas del día, platos, tiempos de cocina).
- Hacer un respaldo (si no está programado).

---

## 13. (Recomendado) Dominio propio con túnel de Cloudflare

Con un dominio (ej.: `https://app.tudominio.com`) no hay aviso de «conexión no segura», no hace
falta instalar el certificado en los celulares, la IP deja de importar y la carta QR funciona
también con datos móviles. Requiere internet en el local.

1. En **dash.cloudflare.com**: compra el dominio (**Domain Registration**).
2. **Zero Trust → Networks → Tunnels → Create a tunnel → Cloudflared**, nombre `dogui-local`,
   elige **Docker** y copia el **token** (el texto largo después de `--token`). No ejecutes ese
   comando.
3. En el túnel, **Public Hostname → Add**: subdominio `app`, tu dominio, servicio **HTTP**, URL
   `web:80`.
4. En `C:\doGui`:

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\scripts\configurar-tunel.ps1
   ```

   Pide el dominio y el token (no se muestra al pegarlo), los guarda en `.env` y arranca el túnel.

5. Vuelve a imprimir los **carteles QR** (ahora usan el dominio).

Para volver a solo red local: `.\scripts\configurar-tunel.ps1 -Quitar`.

---

## 13b. (Opcional) Llevar datos desde otra computadora

Normalmente el restaurante empieza vacío. Si necesitas llevar los datos de otra instalación:

1. En la computadora de origen: `.\scripts\respaldo.ps1` y copia el `.dump` **y su archivo `.env`**.
2. En la del restaurante, **antes del paso 5**, copia ese `.env` a `C:\doGui\.env` (así los PIN
   siguen funcionando) y luego ejecuta `configurar.ps1` (solo actualiza la IP).
3. Después del paso 5: `.\scripts\restaurar.ps1 -Archivo <ruta al .dump>`.

---

## 14. Problemas comunes

| Problema                                              | Solución                                                                                                                                                                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| El celular dice **"No hay conexión con el servidor"** | Mismo Wi-Fi; red **Privada** y regla de firewall (paso 6); la IP no cambió (`ipconfig` en la computadora). Cierra la pestaña del navegador y ábrela de nuevo.               |
| `https://localhost` no carga                          | Abre Docker Desktop y espera "running"; luego `docker compose up -d` en `C:\doGui`.                                                                                         |
| `docker compose ps` muestra la API reiniciándose      | `docker compose logs api` y envía el mensaje a soporte.                                                                                                                     |
| Se fue la luz                                         | Al volver, enciende la computadora: Docker y doGui arrancan solos (si activaste el paso 2.4). Los pedidos tomados sin conexión en los celulares se envían al volver la red. |
| Un dueño olvidó su contraseña                         | Tu panel `/plataforma` → **Restablecer contraseña**, o `docker compose exec api node dist/admin/restablecer-clave.js --correo dueno@...`                                    |
| Un empleado olvidó su PIN                             | El dueño le asigna uno nuevo en **Administrar → Usuarios**.                                                                                                                 |
| PIN bloqueado por intentos fallidos                   | Esperar 2 minutos en ese dispositivo.                                                                                                                                       |
| Actualizar doGui a una versión nueva                  | Copia el `.zip` nuevo, descomprímelo **encima** de `C:\doGui` (conserva `.env` y `respaldos\`), y ejecuta `docker compose up -d --build`. Haz un respaldo antes.            |

---

## 15. Comandos útiles (en `C:\doGui`)

| Para qué                      | Comando                                                                                      |
| ----------------------------- | -------------------------------------------------------------------------------------------- |
| Arrancar / aplicar cambios    | `docker compose up -d --build`                                                               |
| Ver si está todo arriba       | `docker compose ps`                                                                          |
| Ver errores de la API         | `docker compose logs --tail 100 api`                                                         |
| Detener doGui                 | `docker compose down` (los datos se conservan)                                               |
| Nuevo restaurante             | `docker compose exec api node dist/admin/crear-restaurante.js`                               |
| Tu cuenta de administrador    | `docker compose exec api node dist/admin/crear-admin.js`                                     |
| Restablecer clave de un dueño | `docker compose exec api node dist/admin/restablecer-clave.js --correo <correo>`             |
| Respaldo ahora                | `powershell -ExecutionPolicy Bypass -File .\scripts\respaldo.ps1`                            |
| Certificado para celulares    | `powershell -ExecutionPolicy Bypass -File .\scripts\certificado.ps1`                         |
| Cambió la IP                  | `powershell -ExecutionPolicy Bypass -File .\scripts\configurar.ps1` y `docker compose up -d` |
