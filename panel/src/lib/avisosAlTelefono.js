/* Los avisos del Panel en el teléfono o la computadora de quien trabaja.
   ==========================================================================

   QUÉ ES. Un aviso del sistema operativo —el que aparece aunque el Panel esté cerrado— cuando una
   alarma grave queda abierta. Cada persona lo enciende o lo apaga en su propia página de
   Seguridad, aparato por aparato.

   CÓMO FUNCIONA. El navegador registra el trabajador de fondo del Panel (`public/sw.js`), pide
   permiso para mostrar avisos y genera una suscripción: una dirección propia del servicio de
   avisos del navegador, más dos claves para cifrar lo que se le manda. La suscripción sube al
   backend, que es quien manda los avisos. Apagar borra la suscripción en los dos lados.

   EL TRABAJADOR DE FONDO SE REGISTRA SÓLO ACÁ, al encender los avisos. El Panel no lo necesita
   para nada más, y registrarlo para todos cambiaría cómo se carga el Panel sin motivo.

   Sin pantalla: el navegador y el llamador del backend se reciben de afuera, y se prueba solo. */

export const TRABAJADOR_DE_FONDO = '/sw.js';

/** Si este navegador puede recibir avisos. */
export function soportaAvisos(ventana = typeof window === 'undefined' ? undefined : window) {
  return Boolean(
    ventana?.navigator?.serviceWorker && ventana.PushManager && ventana.Notification,
  );
}

/** La clave pública del backend, que llega en base64 para direcciones, convertida a bytes. */
export function claveEnBytes(base64url) {
  const relleno = '='.repeat((4 - (base64url.length % 4)) % 4);
  const base64 = (base64url + relleno).replace(/-/g, '+').replace(/_/g, '/');
  const texto = atob(base64);
  return Uint8Array.from(texto, (c) => c.charCodeAt(0));
}

/** La suscripción en la forma que espera el backend: `{ endpoint, keys: { p256dh, auth } }`. */
export function cuerpoDeLaSuscripcion(suscripcion) {
  const { endpoint, keys } = suscripcion.toJSON();
  return { endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } };
}

/** La suscripción de este aparato, o `null` si los avisos no están encendidos acá. */
export async function suscripcionDeEsteAparato(ventana = window) {
  const registro = await ventana.navigator.serviceWorker.getRegistration(TRABAJADOR_DE_FONDO);
  if (!registro) return null;
  return registro.pushManager.getSubscription();
}

/** El error que dice que el navegador bloqueó los avisos. */
export const AVISOS_BLOQUEADOS = 'avisos_bloqueados';

/**
 * Enciende los avisos en este aparato.
 * @param {(path: string, opciones?: object) => Promise<any>} llamarApi El llamador de
 *   `/avisos-al-telefono`.
 * @param {string} clavePublica La que devolvió el backend.
 */
export async function encenderAvisos(llamarApi, clavePublica, ventana = window) {
  const permiso = await ventana.Notification.requestPermission();
  if (permiso !== 'granted') {
    const error = new Error(AVISOS_BLOQUEADOS);
    error.bloqueados = true;
    throw error;
  }
  await ventana.navigator.serviceWorker.register(TRABAJADOR_DE_FONDO);
  const registro = await ventana.navigator.serviceWorker.ready;
  const suscripcion =
    (await registro.pushManager.getSubscription()) ??
    (await registro.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: claveEnBytes(clavePublica) }));
  try {
    await llamarApi('/suscripcion', { method: 'POST', body: JSON.stringify(cuerpoDeLaSuscripcion(suscripcion)) });
  } catch (err) {
    // Si el backend no la guardó, el aparato no queda suscripto a medias.
    await suscripcion.unsubscribe().catch(() => {});
    throw err;
  }
}

/** Apaga los avisos en este aparato: primero en el backend, después en el navegador. */
export async function apagarAvisos(llamarApi, ventana = window) {
  const suscripcion = await suscripcionDeEsteAparato(ventana);
  if (!suscripcion) return;
  await llamarApi('/suscripcion', { method: 'DELETE', body: JSON.stringify({ endpoint: suscripcion.endpoint }) });
  await suscripcion.unsubscribe();
}
