// EL TOKEN DEL PANEL.
//
// El token es el número de 6 cifras que muestra una aplicación del teléfono y que cambia cada 30
// segundos. Toda cuenta del Panel lo usa, en todas las Prestadoras por igual: sin él, el backend
// no atiende ningún pedido del Panel salvo el de salir (`backend/src/middleware/requiereRolPanel.js`,
// «El token es obligatorio en el Panel»).
//
// Acá vive sólo la cuenta, sin pantalla: qué le falta a la sesión, cómo se configura un token
// nuevo y cómo se confirma el número. Recibe el objeto `mfa` del servicio de acceso
// (`supabase.auth.mfa`) para poder probarse sin red.

export const ESTADO_DEL_TOKEN = Object.freeze({
  // Entró con el token.
  OK: 'ok',
  // Todavía no configuró ninguno: se lo configura.
  REQUIERE_ALTA: 'requiere_alta',
  // Lo tiene configurado y todavía no lo escribió en esta sesión.
  REQUIERE_NUMERO: 'requiere_numero',
  // No se pudo saber. Falla cerrado: no se entra.
  ERROR: 'error',
});

export const CIFRAS_DEL_TOKEN = 6;

// Los rechazos del servicio de acceso que quieren decir «ese número no es».
const NUMERO_EQUIVOCADO = new Set(['mfa_verification_failed', 'mfa_challenge_expired', 'invalid_credentials']);

/** Qué le falta a la sesión. Cualquier respuesta que no se entienda es un error, nunca un «pase». */
export async function estadoDelToken(mfa) {
  try {
    const { data, error } = await mfa.getAuthenticatorAssuranceLevel();
    if (error || !data) return ESTADO_DEL_TOKEN.ERROR;
    if (data.currentLevel === 'aal2') return ESTADO_DEL_TOKEN.OK;
    if (data.currentLevel !== 'aal1') return ESTADO_DEL_TOKEN.ERROR;
    if (data.nextLevel === 'aal2') return ESTADO_DEL_TOKEN.REQUIERE_NUMERO;
    if (data.nextLevel === 'aal1') return ESTADO_DEL_TOKEN.REQUIERE_ALTA;
    return ESTADO_DEL_TOKEN.ERROR;
  } catch {
    return ESTADO_DEL_TOKEN.ERROR;
  }
}

/** Los tokens de la cuenta, del tipo que usa el Panel. Lanza si no se pudo leer. */
async function tokensDeLaCuenta(mfa) {
  const { data, error } = await mfa.listFactors();
  if (error) throw error;
  return (data?.all ?? []).filter((f) => f.factor_type === 'totp');
}

/** El token ya configurado de la cuenta, o nulo. Lanza si no se pudo leer. */
export async function tokenConfigurado(mfa) {
  const tokens = await tokensDeLaCuenta(mfa);
  return tokens.find((f) => f.status === 'verified') ?? null;
}

/**
 * Empieza la configuración de un token: devuelve el código QR, como imagen lista para mostrar, y
 * la clave para escribir a mano. Antes borra los que quedaron a medio configurar —una pantalla
 * cerrada a mitad de camino—, que no sirven para nada y ocupan lugar.
 *
 * `emisor` es el nombre con que la aplicación del teléfono muestra la cuenta.
 */
export async function prepararAlta(mfa, emisor) {
  const tokens = await tokensDeLaCuenta(mfa);
  for (const sinTerminar of tokens.filter((f) => f.status !== 'verified')) {
    const { error } = await mfa.unenroll({ factorId: sinTerminar.id });
    if (error) throw error;
  }
  const { data, error } = await mfa.enroll({ factorType: 'totp', issuer: emisor });
  if (error) throw error;
  if (!data?.id || !data?.totp?.qr_code || !data?.totp?.secret) throw new Error('token: respuesta incompleta');
  return { tokenId: data.id, qr: data.totp.qr_code, clave: data.totp.secret };
}

/**
 * Confirma el número que muestra el teléfono. Devuelve `{ ok: true }`, o `{ ok: false, incorrecto }`
 * para separar «ese número no es» de «no se pudo preguntar».
 */
export async function confirmarNumero(mfa, tokenId, numero) {
  try {
    const { error } = await mfa.challengeAndVerify({ factorId: tokenId, code: numero });
    if (!error) return { ok: true };
    return { ok: false, incorrecto: NUMERO_EQUIVOCADO.has(error.code), error };
  } catch (error) {
    return { ok: false, incorrecto: false, error };
  }
}

/**
 * Cambiar de teléfono, el último paso: con el token nuevo ya confirmado, se borran todos los
 * demás. Así el teléfono anterior deja de servir. Exige haber entrado con el token, cosa que el
 * servicio de acceso hace cumplir.
 */
export async function quitarLosDemas(mfa, tokenIdQueQueda) {
  const tokens = await tokensDeLaCuenta(mfa);
  for (const otro of tokens.filter((f) => f.id !== tokenIdQueQueda)) {
    const { error } = await mfa.unenroll({ factorId: otro.id });
    if (error) throw error;
  }
}

/** Borra un token a medio configurar, cuando quien lo empezó se arrepiente. Nunca lanza. */
export async function descartarAlta(mfa, tokenId) {
  if (!tokenId) return;
  try {
    await mfa.unenroll({ factorId: tokenId });
  } catch {
    // Si no se pudo, lo borra la próxima configuración (`prepararAlta`).
  }
}

/** Lo escrito en la casilla, dejando sólo las cifras y nunca más de seis. */
export function limpiarNumero(texto) {
  return String(texto ?? '').replace(/\D/g, '').slice(0, CIFRAS_DEL_TOKEN);
}

export function esNumeroCompleto(texto) {
  return new RegExp(`^\\d{${CIFRAS_DEL_TOKEN}}$`).test(String(texto ?? ''));
}
