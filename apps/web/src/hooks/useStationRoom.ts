import { type SocketAck, SocketCommands } from '@dogui/shared';
import { useEffect, useState } from 'react';
import { connectSocket } from '@/lib/socket';

/**
 * Suscribe la pantalla a la sala de una estación. La suscripción se pierde si el socket se
 * reconecta, así que se repite en cada conexión.
 */
export function useStationRoom(stationId: string | null) {
  const [joined, setJoined] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!stationId) return;
    const socket = connectSocket();
    let alive = true;

    const join = async () => {
      try {
        const ack = (await socket
          .timeout(5000)
          .emitWithAck(SocketCommands.STATION_JOIN, { stationId })) as SocketAck;
        if (!alive) return;
        setJoined(ack.ok);
        setError(ack.ok ? null : (ack.message ?? 'No se pudo abrir la estación.'));
      } catch {
        if (alive) setJoined(false);
      }
    };
    const onDisconnect = () => setJoined(false);

    if (socket.connected) void join();
    socket.on('connect', join);
    socket.on('disconnect', onDisconnect);
    return () => {
      alive = false;
      socket.off('connect', join);
      socket.off('disconnect', onDisconnect);
    };
  }, [stationId]);

  return { joined, error };
}
