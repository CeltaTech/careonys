import { emailDeContactoDePrestadora, enviarEmail, hayMedioDeEnvio } from './email.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { enLaPrestadora } from '../db/connection.js';

// EL CORREO QUE AVISA A LA ADMINISTRACIÓN QUE HAY HISTORIAS CLÍNICAS CON EL PLAZO DE CONSERVACIÓN
// CUMPLIDO. Cuál es el plazo lo dice la regla de conservación del país de la Prestadora, en la base;
// si hoy toca avisar, y cuántas son, también lo decide la base. Sale cuando aparece una historia
// vencida que todavía no se avisó, o una cuyo congelamiento por reclamo terminó.
//
// El correo no borra nada. Borrar lo decide la administración, una historia por vez, desde el Panel.
//
// NO SE APAGA. Es la constancia de que a la Prestadora se le avisó, y por eso no pasa por la
// configuración de notificaciones, donde cada Prestadora enciende y apaga.
//
// PRIMERO SALE EL CORREO Y DESPUÉS SE ANOTA. La constancia queda en el registro de actividad, y es la
// que impide mandar dos veces el mismo aviso. Si el correo no salió, no se anota nada y se vuelve a
// intentar al día siguiente.
//
// Va al email de contacto de la Prestadora. En el registro del servidor nunca queda a quién ni qué.

const MENSAJE = 'historias_clinicas_vencidas';

/** El aviso de esa Prestadora, si le toca hoy. Devuelve cuántas historias avisó, o null. */
export async function avisarLasHistoriasClinicasVencidas(prestadoraId) {
  if (!prestadoraId || !hayMedioDeEnvio()) return null;
  const trabajo = (motivo, consulta) => enLaPrestadora(prestadoraId, motivo, consulta);

  try {
    const { data, error } = await trabajo('aviso de historias clínicas vencidas pendiente', (db) =>
      db.rpc('aviso_de_historias_clinicas_vencidas_pendiente'));
    if (error) throw new Error(error.message);
    const cantidad = Number(data ?? 0);
    if (!Number.isInteger(cantidad) || cantidad < 1) return null;

    const destino = await emailDeContactoDePrestadora(prestadoraId);
    if (!destino) return null;

    const idioma = await trabajo('leer el idioma de la Prestadora', (db) => idiomaDeLaPrestadora(db, prestadoraId));
    const textos = mensajeDelSistema(MENSAJE, idioma, { cantidad: String(cantidad) });
    await enviarEmail({ to: destino, asunto: textos.asunto, texto: textos.texto, prestadoraId });

    const anotado = await trabajo('constancia del aviso de historias clínicas vencidas', (db) =>
      db.rpc('anotar_aviso_de_historias_clinicas_vencidas', { p_cantidad: cantidad }));
    if (anotado.error) throw new Error(anotado.error.message);
    return cantidad;
  } catch (e) {
    console.error('avisoDeHistoriasClinicasVencidas: no se pudo avisar:', e.message);
    return null;
  }
}
