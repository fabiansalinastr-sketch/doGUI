# Monitor de transformador (telemetría)

Módulo **aislado** que recibe las lecturas de un receptor LoRa/ESP32 (nodo en el trafo + receptor
en casa) y las muestra en gráficos. No tiene relación con los restaurantes ni las tiendas, y solo
lo ve el administrador de la plataforma.

## Cómo funciona

```
nodo (trafo) --LoRa--> receptor (casa) --HTTPS--> POST /api/telemetria/lecturas --> tabla telemetry_readings
                                                                    página: /plataforma/trafo (admin)
```

- **Recepción:** `POST /api/telemetria/lecturas` con la cabecera `X-Telemetria-Key`. Responde `204`.
- **Sin internet:** el receptor guarda las lecturas en su memoria (unos 10 días) y al volver las sube con `haceSegundos`, para que queden en su hora real.
  Sin `TELEMETRIA_KEY` en el servidor la ruta no existe (404): el módulo queda **apagado**.
- **Gráficos:** `GET /api/plataforma/telemetria?dispositivo=TRAFO1&horas=24` (token de administrador).
  Página en `/plataforma/trafo`: último dato, temperatura, corrientes L1/L2, energía (red/batería),
  señal LoRa y tabla de eventos. Si el nodo deja de transmitir, la línea se corta (hueco).
- **Retención:** se borran solas las lecturas de más de 180 días.

## Activarlo

1. Genera una clave larga (por ejemplo `openssl rand -hex 32`) y ponla en el `.env` del servidor:
   `TELEMETRIA_KEY=...`
2. Despliega (`pnpm docker:up`): aplica la migración que crea la tabla `telemetry_readings`.
3. Pon **la misma clave** en el receptor (`secretos.h`, `TELEMETRIA_KEY`).

Cuerpo JSON de una lectura (todo menos `dispositivo` y `evento` es opcional):

```json
{
  "dispositivo": "TRAFO1",
  "evento": "OK",
  "tempC": 23.1,
  "corrienteL1": 0.0,
  "corrienteL2": 0.0,
  "rssi": -42,
  "snr": 9.5,
  "conBateria": false,
  "paquetes": 120,
  "voltaje": 121.4,
  "potenciaW": 850,
  "energiaKwh": 12.345
}
```

El nodo calcula la potencia activa (voltaje × corriente muestra a muestra) y acumula los kWh; la
página muestra el consumo del período y por día a partir de ese contador. Son valores
referenciales, no de facturación. Con el voltaje medido entre las dos fases (más de 180 V), cada
línea se calcula con la mitad.

## Quitarlo por completo

1. Borra la carpeta `apps/api/src/telemetria/`.
2. En `apps/api/src/app.module.ts` quita el `import` y `TelemetriaModule` de `imports`.
3. Borra `apps/web/src/pages/plataforma/TelemetriaPage.tsx` y `TelemetriaGraficas.tsx` y, en `apps/web/src/App.tsx`, su
   `lazy(...)` y la ruta `/plataforma/trafo`.
4. En `apps/api/prisma/schema.prisma` borra el modelo `TelemetryReading`.
5. Crea una migración que elimine la tabla (Prisma no borra tablas por sí solo):
   ```sql
   DROP TABLE IF EXISTS "telemetry_readings";
   ```
   (por ejemplo en `apps/api/prisma/migrations/<fecha>_quitar_telemetria/migration.sql`).
6. Quita `TELEMETRIA_KEY` de `.env`, `.env.example` y `docker-compose.yml`, y borra este archivo.

Mientras no se haga el paso 5, la tabla puede quedarse sin molestar: nada más la usa.
