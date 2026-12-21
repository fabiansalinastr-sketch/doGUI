-- CreateTable
CREATE TABLE "telemetry_readings" (
    "id" UUID NOT NULL,
    "device_id" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "temp_c" DOUBLE PRECISION,
    "current_l1" DOUBLE PRECISION,
    "current_l2" DOUBLE PRECISION,
    "rssi" DOUBLE PRECISION,
    "snr" DOUBLE PRECISION,
    "on_battery" BOOLEAN NOT NULL DEFAULT false,
    "packets" INTEGER,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "telemetry_readings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "telemetry_readings_device_id_created_at_idx" ON "telemetry_readings"("device_id", "created_at");