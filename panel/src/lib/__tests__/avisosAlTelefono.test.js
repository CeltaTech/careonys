import { describe, expect, it, vi } from 'vitest';
import {
  apagarAvisos,
  claveEnBytes,
  cuerpoDeLaSuscripcion,
  encenderAvisos,
  soportaAvisos,
  TRABAJADOR_DE_FONDO,
} from '../avisosAlTelefono';

/* Encender y apagar los avisos del Panel en un aparato. El navegador es de mentira. */

function navegador({ permiso = 'granted', suscripta = null } = {}) {
  const suscripcion = suscripta ?? {
    endpoint: 'https://avisos.example.test/abc',
    toJSON: () => ({ endpoint: 'https://avisos.example.test/abc', keys: { p256dh: 'p', auth: 'a' } }),
    unsubscribe: vi.fn(() => Promise.resolve(true)),
  };
  let actual = suscripta;
  const pushManager = {
    getSubscription: vi.fn(() => Promise.resolve(actual)),
    subscribe: vi.fn(() => { actual = suscripcion; return Promise.resolve(suscripcion); }),
  };
  const registro = { pushManager };
  const serviceWorker = {
    register: vi.fn(() => Promise.resolve(registro)),
    ready: Promise.resolve(registro),
    getRegistration: vi.fn(() => Promise.resolve(registro)),
  };
  return {
    ventana: { navigator: { serviceWorker }, PushManager: {}, Notification: { requestPermission: vi.fn(() => Promise.resolve(permiso)) } },
    suscripcion,
    pushManager,
    serviceWorker,
  };
}

describe('si el navegador puede', () => {
  it('hace falta trabajador de fondo, avisos y suscripción', () => {
    expect(soportaAvisos(navegador().ventana)).toBe(true);
    expect(soportaAvisos({ navigator: {} })).toBe(false);
    expect(soportaAvisos(undefined)).toBe(false);
  });
});

describe('la clave y la suscripción', () => {
  it('convierte la clave pública a bytes', () => {
    expect(Array.from(claveEnBytes('AQID_w'))).toEqual([1, 2, 3, 255]);
  });

  it('sube sólo la dirección y las dos claves', () => {
    const { suscripcion } = navegador();
    expect(cuerpoDeLaSuscripcion(suscripcion)).toEqual({ endpoint: 'https://avisos.example.test/abc', keys: { p256dh: 'p', auth: 'a' } });
  });
});

describe('encender', () => {
  it('registra el trabajador de fondo, se suscribe y sube la suscripción', async () => {
    const { ventana, serviceWorker, pushManager } = navegador();
    const llamarApi = vi.fn(() => Promise.resolve({ ok: true }));
    await encenderAvisos(llamarApi, 'AQID_w', ventana);
    expect(serviceWorker.register).toHaveBeenCalledWith(TRABAJADOR_DE_FONDO);
    expect(pushManager.subscribe).toHaveBeenCalledTimes(1);
    expect(llamarApi).toHaveBeenCalledWith('/suscripcion', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(llamarApi.mock.calls[0][1].body).endpoint).toBe('https://avisos.example.test/abc');
  });

  it('con el permiso negado no se suscribe ni llama al backend', async () => {
    const { ventana, pushManager } = navegador({ permiso: 'denied' });
    const llamarApi = vi.fn();
    await expect(encenderAvisos(llamarApi, 'AQID_w', ventana)).rejects.toMatchObject({ bloqueados: true });
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(llamarApi).not.toHaveBeenCalled();
  });

  it('si el backend no la guardó, el aparato no queda suscripto', async () => {
    const { ventana, suscripcion } = navegador();
    const llamarApi = vi.fn(() => Promise.reject(new Error('caido')));
    await expect(encenderAvisos(llamarApi, 'AQID_w', ventana)).rejects.toThrow('caido');
    expect(suscripcion.unsubscribe).toHaveBeenCalled();
  });
});

describe('apagar', () => {
  it('borra en el backend y después en el navegador', async () => {
    const suscripta = { endpoint: 'https://avisos.example.test/xyz', unsubscribe: vi.fn(() => Promise.resolve(true)) };
    const { ventana } = navegador({ suscripta });
    const llamarApi = vi.fn(() => Promise.resolve({ ok: true }));
    await apagarAvisos(llamarApi, ventana);
    expect(llamarApi).toHaveBeenCalledWith('/suscripcion', { method: 'DELETE', body: JSON.stringify({ endpoint: 'https://avisos.example.test/xyz' }) });
    expect(suscripta.unsubscribe).toHaveBeenCalled();
  });

  it('sin suscripción no llama a nadie', async () => {
    const { ventana } = navegador();
    const llamarApi = vi.fn();
    await apagarAvisos(llamarApi, ventana);
    expect(llamarApi).not.toHaveBeenCalled();
  });
});
