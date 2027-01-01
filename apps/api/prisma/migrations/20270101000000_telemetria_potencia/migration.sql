-- Monitor de transformador: voltaje, potencia activa y contador de energía del nodo.
-- Columnas nuevas y opcionales: las lecturas anteriores quedan en NULL (sin dato).
ALTER TABLE "telemetry_readings"
  ADD COLUMN "voltage" DOUBLE PRECISION,
  ADD COLUMN "power_w" DOUBLE PRECISION,
  ADD COLUMN "energy_kwh" DOUBLE PRECISION;
