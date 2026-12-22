-- Monitor de transformador: estado de la tapa de la caja (abierta/cerrada) en cada lectura.
-- Columna nueva y opcional: las lecturas anteriores quedan en NULL (sin dato).
ALTER TABLE "telemetry_readings" ADD COLUMN "lid_open" BOOLEAN;
