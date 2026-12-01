import { supabase } from './supabaseClient';

/* Los mensajes de Comunicación que la persona del Panel todavía no leyó.
   ==========================================================================

   La cuenta es de cada persona: cada una marca hasta dónde leyó cada conversación, y la base
   cuenta los mensajes entrantes posteriores a esa marca. Qué conversaciones ve cada una lo decide
   la protección por fila de los mensajes, así que el Coordinador cuenta sólo las de su zona.

   Acá están sólo las llamadas a la base. El estado vive en `hooks/useMensajesSinLeer.js`. */

/** Los canales de Comunicación que se cuentan. */
export const CANALES = ['interno', 'whatsapp'];

/**
 * Los mensajes sin leer de quien pregunta, por conversación.
 * @returns {Promise<{ canal: string, conversacion_id: string, cantidad: number }[]>}
 */
export async function traerMensajesSinLeer() {
  const { data, error } = await supabase.rpc('mensajes_sin_leer');
  if (error) throw error;
  return data ?? [];
}

/** Marca leída una conversación hasta este momento. */
export async function marcarConversacionLeida(canal, conversacionId) {
  if (!CANALES.includes(canal) || !conversacionId) return;
  const { error } = await supabase.rpc('marcar_conversacion_leida', {
    p_canal: canal,
    p_conversacion_id: conversacionId,
  });
  if (error) throw error;
}

/** El total y la cuenta por conversación (`canal:id`), a partir de las filas de la base. */
export function resumirSinLeer(filas) {
  const porConversacion = {};
  let cantidad = 0;
  for (const fila of filas ?? []) {
    const n = Number(fila.cantidad) || 0;
    if (n <= 0) continue;
    porConversacion[`${fila.canal}:${fila.conversacion_id}`] = n;
    cantidad += n;
  }
  return { cantidad, porConversacion };
}

/**
 * Los nombres de las conversaciones con mensajes sin leer, para listarlas en la barra.
 * El canal interno se nombra por el Asistente; el WhatsApp, por el Asistente si está vinculado y
 * si no por el teléfono. Quien no es de la administración lee los Asistentes de su zona por la
 * misma vista que usa Comunicación.
 * @returns {Promise<Record<string, { nombre?: string, telefono?: string }>>} por `canal:id`.
 */
export async function nombresDeLasConversaciones(claves, { esAdmin }) {
  const ids = (canal) => claves.filter((c) => c.startsWith(`${canal}:`)).map((c) => c.slice(canal.length + 1));
  const internos = ids('interno');
  const whatsapp = ids('whatsapp');
  const [asistentes, conversaciones] = await Promise.all([
    internos.length
      ? supabase.from(esAdmin ? 'asistentes' : 'asistentes_coordinador').select('id, nombre').in('id', internos)
      : { data: [] },
    whatsapp.length
      ? supabase.from('conversaciones_whatsapp').select('id, telefono, asistentes(nombre)').in('id', whatsapp)
      : { data: [] },
  ]);
  if (asistentes.error) throw asistentes.error;
  if (conversaciones.error) throw conversaciones.error;
  const nombres = {};
  for (const a of asistentes.data ?? []) nombres[`interno:${a.id}`] = { nombre: a.nombre };
  for (const c of conversaciones.data ?? []) {
    nombres[`whatsapp:${c.id}`] = { nombre: c.asistentes?.nombre, telefono: c.telefono };
  }
  return nombres;
}
