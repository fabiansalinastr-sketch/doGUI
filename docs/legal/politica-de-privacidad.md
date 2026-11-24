# Política de privacidad de doGui

> **BORRADOR para revisión de un abogado en Ecuador.** Completa los campos entre `[corchetes]` antes de publicarlo. Última actualización: `[fecha]`.

## 1. Quiénes somos

doGui es un sistema de gestión para restaurantes (pedidos desde el celular del mesero, pantallas de cocina, caja y panel del dueño), operado por **`[Nombre o razón social]`**, RUC `[RUC]`, con domicilio en `[dirección]`, correo de contacto de privacidad: **`[correo-privacidad@dominio]`**.

## 2. Cuál es nuestro papel

- **El restaurante** que usa doGui es el **responsable del tratamiento** de los datos de sus clientes y de su personal: decide para qué se usan.
- **doGui** actúa como **encargado del tratamiento**: procesa esos datos únicamente para prestar el servicio y siguiendo las instrucciones del restaurante (ver el *Contrato de tratamiento de datos*).
- Para los datos de **acceso del dueño** y del **administrador de doGui** (cuenta, contraseña), doGui es responsable del tratamiento.

Si eres cliente de un restaurante y quieres ejercer tus derechos, puedes dirigirte al restaurante o a nosotros; ver la sección 9.

## 3. Qué datos recopilamos

doGui solo guarda lo necesario para operar un restaurante. Estos son **todos** los datos personales que el sistema trata:

| Categoría | Datos concretos | De quién |
|---|---|---|
| Cuenta del dueño | Nombre, correo electrónico, contraseña (guardada cifrada con bcrypt, nunca en texto) | Dueño del restaurante |
| Personal | Nombre, rol, PIN (guardado cifrado), correo (opcional), estado activo/inactivo | Meseros, cocina, cajeros |
| Dispositivos | Nombre del dispositivo, fecha de vinculación, sesiones (tokens de sesión cifrados) | Personal |
| Clientes | Tipo de documento (cédula, RUC, teléfono o consumidor final), número de documento, nombre, teléfono, correo electrónico | Clientes del restaurante, cuando piden factura o dejan sus datos |
| Comprobantes | Copia de los datos del cliente al momento de la venta (nombre, documento, correo, teléfono, «a nombre de»), número, fecha, productos y valores | Clientes |
| Pedidos y pagos | Mesa, mesero, platos, notas del pedido, forma de pago, montos, descuentos | Clientes (sin identificar, salvo que pidan factura) |
| Pedidos online (carta por QR y tienda en línea) | Nombre, celular, correo (solo tienda), dirección de entrega, referencia, zona, notas del pedido, productos y valores. Antes de enviar el pedido la persona **acepta el aviso de privacidad** marcando una casilla | Clientes que piden a domicilio o para retirar |
| Ubicación del repartidor | Su posición (latitud, longitud, precisión, rumbo) **solo mientras lleva pedidos en camino**. Se guarda únicamente la última, sin historial, y se **borra al entregar**. El cliente la ve en el mapa del enlace privado de su pedido | Repartidores del restaurante o de la tienda |
| Punto de entrega (opcional) | Ubicación del celular del cliente, **solo si toca «Usar mi ubicación»** al pedir a domicilio | Clientes que piden a domicilio |
| Comprobantes de transferencia | Fotografías de comprobantes de pago por transferencia, que pueden contener nombre y cuenta de quien pagó | Clientes |
| Datos técnicos | Dirección IP (solo para limitar intentos abusivos y proteger el servicio), fecha y hora de acceso | Todos los usuarios |

**No recopilamos:** ubicación en segundo plano ni fuera de una entrega, contactos, micrófono ni cámara del dispositivo; datos de menores; datos sensibles (salud, religión, etc.); ni números de tarjetas de crédito o débito (doGui solo registra que un pago fue «con tarjeta», no procesa el cobro ni guarda los datos de la tarjeta).

## 4. Para qué usamos los datos y con qué base legal

| Finalidad | Base legal |
|---|---|
| Tomar pedidos, coordinar cocina, cobrar y llevar la caja | Ejecución del servicio contratado por el restaurante |
| Emitir y conservar comprobantes de venta | Cumplimiento de obligaciones legales y tributarias |
| Autenticar usuarios y proteger la cuenta | Ejecución del servicio e interés legítimo en la seguridad |
| Reportes del dueño sobre ventas y clientes frecuentes | Ejecución del servicio |
| Limitar intentos abusivos y prevenir fraude | Interés legítimo en la seguridad |

No usamos los datos para publicidad, perfiles comerciales ni los vendemos o cedemos a otros con fines comerciales.

## 5. Inteligencia artificial y decisiones automatizadas

doGui **no usa inteligencia artificial** para tratar datos personales ni toma decisiones automatizadas que afecten a las personas. Los reportes son cálculos y sumas sobre los datos del propio restaurante. Si en el futuro incorporamos funciones con IA, lo informaremos aquí **antes** de activarlas y, cuando corresponda, pediremos tu consentimiento.

## 6. Con quién compartimos datos (terceros)

doGui guarda los datos en la base de datos del propio restaurante (en el equipo o servidor que este usa), no en servidores de doGui. Solo participan estos terceros:

| Tercero | Para qué | Qué datos ven | Dónde |
|---|---|---|---|
| **Cloudflare, Inc.** (solo si el restaurante activa el acceso por dominio propio) | Conectar de forma segura el sistema con internet (túnel) | El tráfico de la aplicación en tránsito, incluida la dirección IP de quien se conecta | Estados Unidos y otros países (transferencia internacional) |
| **Meta Platforms (WhatsApp)** | Enviar o recibir mensajes del pedido cuando el restaurante o el cliente abren WhatsApp desde el sistema | Número de celular y el texto del mensaje que se envía | Estados Unidos y otros países |
| **Google (Google Maps)** | Abrir la dirección de entrega en el mapa para el repartidor | La dirección o ubicación de entrega, al abrir el enlace | Estados Unidos y otros países |
| **Repartidores del restaurante** | Entregar el pedido | Nombre, celular, dirección y punto de entrega del pedido asignado | Ecuador |
| **OpenStreetMap Foundation** | Mostrar el mapa del seguimiento del pedido | La dirección IP del celular que abre el mapa y la zona del mapa que se ve (no el pedido ni los datos de la persona) | Reino Unido y otros países |
| **Proveedor de facturación electrónica / SRI** `[nombre del proveedor, cuando se integre]` | Emitir comprobantes electrónicos autorizados | Datos del comprador y de la venta necesarios para el comprobante | Ecuador `[confirmar]` |

También podemos comunicar datos a **autoridades** cuando una ley o una orden judicial lo exija.
Cada vez que se integre un servicio externo nuevo mediante API, actualizaremos esta tabla antes de activarlo.

## 7. Transferencias internacionales

Al abrir WhatsApp (Meta) o Google Maps, los datos indicados pasan a esas empresas, que los tratan bajo sus propias políticas. Cuando el restaurante usa el túnel de Cloudflare, el tráfico puede pasar por servidores fuera de Ecuador. Cloudflare aplica sus propias garantías contractuales de protección de datos. Si el restaurante no usa el túnel, el sistema funciona solo en su red local.

## 8. Cuánto tiempo conservamos los datos

- **Cuenta y personal:** mientras el restaurante use el servicio. Un usuario eliminado se desactiva y se le borra el PIN; si nunca tuvo actividad, se borra por completo.
- **Pedidos online:** nombre, celular, dirección y notas se conservan **60 días** desde el último cambio del pedido y luego el sistema los anonimiza automáticamente (revisa cada 6 horas); el titular puede pedir antes su eliminación y el restaurante la hace desde Administración → Clientes. Se conservan fechas, montos y productos (registro contable).
- **Clientes:** mientras el restaurante lo necesite o hasta que el titular pida su eliminación.
- **Comprobantes y registros tributarios:** durante el plazo que exige la normativa tributaria, `[plazo: confirmar con contador o abogado]`.
- **Copias de seguridad:** 30 días por defecto (configurable por el restaurante); los datos borrados desaparecen de las copias cuando estas se renuevan.
- **Al terminar el servicio:** devolvemos los datos al restaurante y los borramos de nuestros sistemas en `[30]` días, salvo lo que la ley obligue a conservar.

## 9. Tus derechos

Tienes derecho a: **ser informado**, **acceder** a tus datos, **rectificarlos**, **eliminarlos**, **oponerte** a su tratamiento, **suspenderlo**, **portarlos** y **no ser objeto de decisiones automatizadas**.

**Cómo ejercerlos:** escribe a `[correo-privacidad@dominio]` indicando tu nombre y tu documento o teléfono, y qué derecho quieres ejercer. Respondemos en un máximo de `[15]` días. Si eres cliente de un restaurante, podemos trasladar tu solicitud al restaurante.

**Sobre la eliminación:** cuando lo pides, **borramos tu cédula/RUC, nombre, teléfono y correo** de la ficha de cliente y quitamos tu correo, teléfono y «a nombre de» de tus comprobantes. Por obligación tributaria, los comprobantes ya emitidos **conservan el nombre y el documento del comprador** durante el plazo legal. Te lo informaremos al responder. Dejamos un registro de que la eliminación se hizo, sin datos personales.

Si no estás conforme con la respuesta, puedes reclamar ante la **Autoridad de Protección de Datos Personales** del Ecuador.

## 10. Cómo protegemos los datos

Conexión cifrada (HTTPS); contraseñas y PIN guardados cifrados; sesiones con vencimiento y que se cierran al desvincular un dispositivo; separación estricta entre restaurantes (un usuario nunca ve datos de otro, verificado con pruebas automáticas); límites de intentos para evitar adivinar PIN y contraseñas; copias de seguridad. Si ocurre una **violación de seguridad** que afecte datos personales, avisaremos al restaurante sin demora y colaboraremos para notificar a la autoridad y a los afectados cuando la ley lo exija.

## 11. Menores de edad

doGui no está dirigido a menores y no pide datos de menores. Si un restaurante registra datos de un menor, debe contar con la autorización de su representante.

## 12. Cookies y rastreo

doGui **no usa cookies, ni analítica, ni publicidad, ni rastreadores de terceros**. Para funcionar guarda en el propio dispositivo (almacenamiento local del navegador) la sesión iniciada, el menú y los pedidos pendientes de enviar cuando no hay conexión. La sesión se elimina al cerrar sesión; el menú y los pedidos pendientes quedan en ese dispositivo hasta que se envían o se borran los datos del navegador.

## 13. Cambios a esta política

Si cambiamos esta política de forma importante (por ejemplo, un nuevo tercero o una función con IA), lo avisaremos a los restaurantes antes de que el cambio aplique. La fecha de la última actualización está al inicio.
