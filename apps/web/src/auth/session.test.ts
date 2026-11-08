import { type LoginResponse } from '@dogui/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** localStorage en memoria (los tests corren en Node). */
function memoryStorage() {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const login = (userId: string, refreshToken: string): LoginResponse => ({
  accessToken: `access-${userId}-${refreshToken}`,
  refreshToken,
  expiresIn: 900,
  user: { id: userId, name: userId, role: 'MESERO', restaurantId: 'r1', deviceId: 'd1' },
});

function mockRefresh(response: LoginResponse) {
  const fetchMock = vi
    .fn()
    .mockResolvedValue({ ok: true, status: 200, json: async () => response });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('sesión compartida entre pestañas', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('localStorage', memoryStorage());
    vi.stubGlobal('navigator', {});
  });
  afterEach(() => vi.unstubAllGlobals());

  it('renueva el token de la misma persona', async () => {
    const s = await import('./session');
    s.setSession({ ...login('carlos', 'r1'), expiresIn: 0 });
    mockRefresh(login('carlos', 'r2'));

    expect(await s.refreshAccess()).toBe(true);
    expect(await s.getAccessToken()).toBe('access-carlos-r2');
    expect(s.getRefreshToken()).toBe('r2');
  });

  it('si otra persona entró en otra pestaña, esta pestaña NO se convierte en ella', async () => {
    const s = await import('./session');
    const expired = vi.fn();
    s.sessionEvents.addEventListener('expired', expired);

    // Pestaña 1: Carlos. Luego Ana entra en la pestaña 2 y el refresh guardado pasa a ser suyo.
    s.setSession({ ...login('carlos', 'r1'), expiresIn: 0 });
    localStorage.setItem('dogui.refresh', 'ana-r1');
    mockRefresh(login('ana', 'ana-r2'));

    expect(await s.refreshAccess()).toBe(false);
    expect(expired).toHaveBeenCalledOnce();
    // Peticiones posteriores en esta pestaña tampoco adoptan la sesión de Ana.
    expect(await s.getAccessToken()).toBeNull();
    expect(await s.refreshAccess()).toBe(false);
    // La sesión de Ana sigue disponible para su pestaña.
    expect(s.getRefreshToken()).toBe('ana-r2');
  });

  it('tras expulsar a la pestaña, un nuevo PIN en ella vuelve a funcionar', async () => {
    const s = await import('./session');
    s.setSession({ ...login('carlos', 'r1'), expiresIn: 0 });
    localStorage.setItem('dogui.refresh', 'ana-r1');
    mockRefresh(login('ana', 'ana-r2'));
    await s.refreshAccess();

    s.setSession(login('carlos', 'c-nuevo'));
    expect(await s.getAccessToken()).toBe('access-carlos-c-nuevo');
  });
});
