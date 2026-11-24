# Lista de pendientes de cumplimiento (antes de instalar en un restaurante real)

Nadie puede garantizar «cero multas». Esta lista reduce el riesgo; la última palabra la tiene un abogado en Ecuador.

## Lo ya resuelto en el código
- [x] El comprobante impreso dice «Documento sin validez tributaria (facturación simulada)».
- [x] En producción, la API **se niega a arrancar** con las claves de ejemplo (`AUTH_PIN_PEPPER`, `JWT_ACCESS_SECRET`). `scripts/configurar.ps1` genera claves únicas.
- [x] Endpoint para **anonimizar los datos de un cliente** (`POST /api/customers/:id/anonymize`, solo dueño): deja un evento de auditoría sin datos personales.
- [x] Pantalla **Administración → Clientes** (solo dueño): buscar un cliente, **Exportar** sus datos (CSV o JSON) y **Eliminar datos** con confirmación.
- [x] Borradores de política de privacidad, términos, contrato de tratamiento de datos y aviso para clientes (esta carpeta).

## Lo que debes hacer tú o tu abogado
1. [ ] **Facturación:** o integrar un proveedor autorizado por el SRI, o dejar por contrato que doGui NO emite facturas válidas y que el restaurante factura aparte.
2. [ ] Completar los `[campos]` de los cuatro documentos y hacerlos revisar por un abogado (LOPDP). Publicar la política en un enlace accesible.
3. [ ] Hacer firmar a cada restaurante los **Términos** y el **Contrato de tratamiento de datos**; entregarles el aviso para sus clientes y pedirles que lo muestren en caja.
4. [ ] Confirmar con un abogado/contador el **plazo de conservación** de comprobantes y si hace falta **delegado de protección de datos** o registro ante la autoridad según tu volumen de datos.
5. [ ] Consultar el registro de marcas del **SENADI** por «Dogui» (y dominios) antes de invertir en la marca.
6. [ ] Revisar las **licencias de todas las dependencias** (`pnpm licenses list`) y conservar los avisos obligatorios.
7. [ ] Antes de vender: **prueba de seguridad** independiente, sobre todo del aislamiento entre restaurantes.
8. [ ] Cada nueva integración por API (SRI, correo, WhatsApp, IA…) debe agregarse a la política de privacidad y al contrato **antes** de activarla.
9. [ ] Nunca ejecutar el seed ni usar las credenciales de prueba del README en un local real.
10. [ ] Programar los respaldos (`scripts/respaldo.ps1`) y proteger la carpeta `respaldos/` (contiene datos de clientes).
11. [ ] No pegues datos reales de clientes en herramientas de IA ni en chats al depurar.

## Pendiente de desarrollo (recomendado)
- [ ] Mostrar el aviso de privacidad y el aviso de «sin validez tributaria» en la pantalla de cobro.
- [ ] Limpieza automática de nombre, celular y dirección de pedidos online antiguos (30–90 días tras la entrega).
- [ ] Reducir lo que muestra la página pública de seguimiento (ocultar la dirección completa).
- [ ] Llenar `PRIVACY_CONTACT_EMAIL` en `packages/shared/src/constants.ts` (aparece en /privacidad).
- [ ] Política de retención automática de fotos de comprobantes de transferencia.
