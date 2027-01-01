import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { consumoPorDia, type Consumo } from './energia';
import { momentoDeLectura } from './momento';
import { movimientos, type Movimiento } from './movimientos';
import { tramosTapa, type TramoTapa } from './tramos-tapa';

export interface TelemetriaLecturaEntrada {
  dispositivo: string;
  evento: string;
  tempC?: number | null;
  corrienteL1?: number | null;
  corrienteL2?: number | null;
  rssi?: number | null;
  snr?: number | null;
  conBateria?: boolean;
  tapaAbierta?: boolean | null;
  paquetes?: number | null;
  voltaje?: number | null;
  potenciaW?: number | null;
  energiaKwh?: number | null;
  haceSegundos?: number;
}

export interface TelemetriaPunto {
  t: string;
  tempC: number | null;
  corrienteL1: number | null;
  corrienteL2: number | null;
  rssi: number | null;
  voltaje: number | null;
  potenciaW: number | null;
}

export interface TelemetriaEvento {
  t: string;
  evento: string;
  tempC: number | null;
  corrienteL1: number | null;
  corrienteL2: number | null;
  conBateria: boolean;
}

export interface TelemetriaResumen {
  dispositivos: string[];
  dispositivo: string | null;
  horas: number;
  ultima: {
    t: string;
    evento: string;
    tempC: number | null;
    corrienteL1: number | null;
    corrienteL2: number | null;
    rssi: number | null;
    snr: number | null;
    conBateria: boolean;
    /** true = abierta, false = cerrada, null = el nodo no lo informa. */
    tapaAbierta: boolean | null;
    paquetes: number | null;
    voltaje: number | null;
    potenciaW: number | null;
    energiaKwh: number | null;
  } | null;
  puntos: TelemetriaPunto[];
  eventos: TelemetriaEvento[];
  tapa: TramoTapa[];
  movimientos: Movimiento[];
  consumo: Consumo;
}

/** Máximo de puntos por gráfico: más que esto no se distingue en pantalla. */
const MAX_PUNTOS = 2000;
/** Los datos más viejos se borran solos para que la tabla no crezca sin límite. */
const DIAS_CONSERVAR = 180;
/** El sensor de temperatura sin conectar da -127: no es una lectura real. */
const TEMP_SIN_SENSOR = -100;

@Injectable()
export class TelemetriaService {
  private recibidas = 0;

  constructor(private readonly prisma: PrismaService) {}

  async guardar(e: TelemetriaLecturaEntrada): Promise<void> {
    await this.prisma.telemetryReading.create({
      data: {
        createdAt: momentoDeLectura(e.haceSegundos, new Date()),
        deviceId: e.dispositivo,
        event: e.evento,
        tempC: typeof e.tempC === 'number' && e.tempC > TEMP_SIN_SENSOR ? e.tempC : null,
        currentL1: e.corrienteL1 ?? null,
        currentL2: e.corrienteL2 ?? null,
        rssi: e.rssi ?? null,
        snr: e.snr ?? null,
        onBattery: e.conBateria ?? false,
        lidOpen: e.tapaAbierta ?? null,
        packets: e.paquetes ?? null,
        voltage: e.voltaje ?? null,
        powerW: e.potenciaW ?? null,
        energyKwh: e.energiaKwh ?? null,
      },
    });
    // Limpieza barata: una de cada 500 lecturas borra lo muy viejo.
    this.recibidas += 1;
    if (this.recibidas % 500 === 0) {
      const limite = new Date(Date.now() - DIAS_CONSERVAR * 24 * 3600 * 1000);
      await this.prisma.telemetryReading.deleteMany({ where: { createdAt: { lt: limite } } });
    }
  }

  async resumen(dispositivo: string | undefined, horas: number): Promise<TelemetriaResumen> {
    const grupos = await this.prisma.telemetryReading.groupBy({ by: ['deviceId'] });
    const dispositivos = grupos.map((g) => g.deviceId).sort();
    const elegido =
      dispositivo && dispositivos.includes(dispositivo) ? dispositivo : (dispositivos[0] ?? null);
    if (!elegido) {
      return {
        dispositivos,
        dispositivo: null,
        horas,
        ultima: null,
        puntos: [],
        eventos: [],
        tapa: [],
        movimientos: [],
        consumo: { totalKwh: null, porDia: [] },
      };
    }

    const desde = new Date(Date.now() - horas * 3600 * 1000);
    // Se piden las más nuevas primero: si se llega al tope, se pierden las viejas y no las de hoy.
    const filas = (
      await this.prisma.telemetryReading.findMany({
        where: { deviceId: elegido, createdAt: { gte: desde } },
        orderBy: { createdAt: 'desc' },
        take: 50000,
      })
    ).reverse();
    const ultimaFila = await this.prisma.telemetryReading.findFirst({
      where: { deviceId: elegido },
      orderBy: { createdAt: 'desc' },
    });

    // Si hay demasiados puntos se toma uno de cada n (sin perder el último).
    const paso = Math.max(1, Math.ceil(filas.length / MAX_PUNTOS));
    const puntos: TelemetriaPunto[] = filas
      .filter((_, i) => i % paso === 0 || i === filas.length - 1)
      .map((f) => ({
        t: f.createdAt.toISOString(),
        tempC: f.tempC,
        corrienteL1: f.currentL1,
        corrienteL2: f.currentL2,
        rssi: f.rssi,
        voltaje: f.voltage,
        potenciaW: f.powerW,
      }));

    const eventos: TelemetriaEvento[] = filas
      .filter((f) => f.event !== 'OK')
      .slice(-40)
      .reverse()
      .map((f) => ({
        t: f.createdAt.toISOString(),
        evento: f.event,
        tempC: f.tempC,
        corrienteL1: f.currentL1,
        corrienteL2: f.currentL2,
        conBateria: f.onBattery,
      }));

    return {
      dispositivos,
      dispositivo: elegido,
      horas,
      ultima: ultimaFila
        ? {
            t: ultimaFila.createdAt.toISOString(),
            evento: ultimaFila.event,
            tempC: ultimaFila.tempC,
            corrienteL1: ultimaFila.currentL1,
            corrienteL2: ultimaFila.currentL2,
            rssi: ultimaFila.rssi,
            snr: ultimaFila.snr,
            conBateria: ultimaFila.onBattery,
            tapaAbierta: ultimaFila.lidOpen,
            paquetes: ultimaFila.packets,
            voltaje: ultimaFila.voltage,
            potenciaW: ultimaFila.powerW,
            energiaKwh: ultimaFila.energyKwh,
          }
        : null,
      puntos,
      eventos,
      tapa: tramosTapa(filas, new Date()),
      movimientos: movimientos(filas),
      consumo: consumoPorDia(filas),
    };
  }
}
