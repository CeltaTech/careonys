import { enLaPrestadora } from '../db/connection.js';
import { estaCertificada, exigirLaPrestadora } from './prestadoraCertificada.js';
import { enviarPushAsistente } from './push.js';
import { avisarPorWhatsapp } from './whatsapp.js';
import { configuracionEvento } from './email.js';
import { mensajeDelSistema } from '../i18n/avisos.js';
import { frase } from '../i18n/mensajesDelSistema.js';
import { fechaParaLeer } from './fechas.js';
import { minutosDeConfirmacionPrevia, tocaPedirLaConfirmacion } from './confirmacionPrevia.js';
import { idiomaDeLaPrestadora } from '../i18n/idiomaDeLaPrestadora.js';
import { turnosGuardiaEnLicenciaAdentro } from './turnoGuardiaDeLicencia.js';
import { diaEnLaZona, inicioDeTurnoGuardiaEnLaZona, finDeTurnoGuardiaEnLaZona } from './relojDeLaPrestadora.js';
import { pacientesDeTurnosGuardia } from './pacientesDeTurnoGuardia.js';

// Recorre los 3 eventos de push a Asistentes listados en
// docs/PRD_04_05_App_Servicio.md:115 ("Nuevo turno de guardia asignado, mensajes del coordinador,
// recordatorios"). Mismo patrón de "ya notificado" que revisarNotificacionesCoordinador.js:
// cada evento tiene su propia columna *_enviado_at, se manda una sola vez, y el trabajo corre
// cada pocos minutos, una vez por cada Prestadora certificada.

// Cuánto antes se le recuerda a la Asistente su próximo turno de guardia, mientras la Prestadora no
// haya elegido otra cosa. Es el mismo valor que la columna `prestadoras.minutos_aviso_previo_turno_guardia`
// tiene por defecto: está escrito en los dos lados a propósito, así una Prestadora que nunca
// tocó el número se comporta igual que una que guardó el de fábrica.
export const MINUTOS_ANTES_RECORDATORIO = 60;

// Los mismos topes que la regla de la base (`prestadoras_minutos_aviso_previo_turno_guardia_check`). Se exponen para que el
// backend rechace el número antes que la base, y el Panel reciba un mensaje en castellano en
// vez del error crudo de Postgres.
export const LIMITES_PREAVISO_TURNO_GUARDIA = { minimo: 5, maximo: 1440 };

// Cuánto antes del fin del turno de guardia se le recuerda al Asistente que presente el Reporte
// Diario, mientras la Prestadora no haya elegido otra cosa. Es el valor por defecto de la columna
// `prestadoras.minutos_recordatorio_reporte`, con el mismo criterio que el de arriba.
export const MINUTOS_ANTES_RECORDATORIO_REPORTE = 30;

// Los mismos topes que la regla de la base (`prestadoras_minutos_recordatorio_reporte_check`).
export const LIMITES_RECORDATORIO_REPORTE = { minimo: 5, maximo: 1440 };

// Cada cuántas horas se le repite al Asistente el aviso de que falta su Reporte Diario, mientras
// la Prestadora no haya elegido otra cosa. Es el valor por defecto de la columna
// `prestadoras.horas_entre_avisos_reporte_pendiente`, con el mismo criterio que los de arriba.
export const HORAS_ENTRE_AVISOS_REPORTE_PENDIENTE = 2;

// Los mismos topes que la regla de la base (`prestadoras_horas_entre_avisos_reporte_pendiente_check`).
// Más de un aviso por hora deja de leerse; menos de uno por día deja que el reporte se olvide.
export const LIMITES_INSISTENCIA_REPORTE = { minimo: 1, maximo: 24 };

const EVENTO_AVISO_RUTINA = 'aviso_rutina_asistente';

// Fase 11: estos mensajes son de rutina, no críticos — van solo por push. Si el push falla
// (o la Asistente no tiene ninguna suscripción activa) y la Prestadora activó
// whatsapp_activo para este evento, recién ahí se manda por WhatsApp. Nunca en paralelo,
// para no generar costo de mensajería en cada mensaje de rutina — mismo criterio que
// notificarCoordinador() en whatsapp.js, pero con el respaldo condicionado al fallo del
// push en vez de ser el canal preferido.
export async function respaldoWhatsappSiFalla({ prestadoraId, asistenteId, enviadoPorPush, titulo, cuerpo }) {
  if (enviadoPorPush) return;

  const config = await configuracionEvento(EVENTO_AVISO_RUTINA, prestadoraId);
  // Que el canal esté encendido y tenga plantilla aprobada lo mira `avisarPorWhatsapp`, en un
  // solo lugar. Acá sólo se mira si la Prestadora apagó el mensaje entero.
  if (config?.activo === false) return;

  const { data: asistente, error } = await enLaPrestadora(prestadoraId, 'teléfono del Asistente para el respaldo', (db) => db
    .from('asistentes')
    .select('telefono')
    .eq('prestadora_id', prestadoraId)
    .eq('id', asistenteId)
    .maybeSingle());
  // Sin saber si tiene teléfono no se da por avisado: quien llama decide si lo reintenta.
  if (error) throw new Error(error.message);
  if (!asistente?.telefono) return;

  try {
    // Lo empieza la Prestadora, así que va por la plantilla que le eligió al mensaje. Sin plantilla
    // aprobada no sale nada: éste es un mensaje de rutina y no tiene otro canal atrás.
    await avisarPorWhatsapp({
      config,
      prestadoraId,
      telefono: asistente.telefono,
      valores: [titulo, cuerpo],
    });
  } catch (err) {
    console.error(`Error enviando WhatsApp de respaldo (${EVENTO_AVISO_RUTINA}) a asistente ${asistenteId}:`, err.message);
  }
}

// Un aviso al Asistente: anota que salió, y recién entonces lo manda. Si la marca no se puede
// guardar, no se manda, porque saldría de nuevo en cada vuelta. Si lo que falla es el envío, la marca
// vuelve a como estaba y el aviso sale en la vuelta siguiente.
//
// `vigente` es lo que tiene que seguir siendo cierto en la fila para que el aviso corresponda: que
// el turno de guardia siga en manos del mismo Asistente, por ejemplo.
async function reservarYAvisar({
  db, prestadoraId, tabla, columna, fila, vigente = {}, ahora = new Date(), titulo, cuerpo, url,
}) {
  const anterior = fila[columna] ?? null;
  const marca = ahora.toISOString();

  let reserva = db.from(tabla).update({ [columna]: marca }).eq('prestadora_id', prestadoraId).eq('id', fila.id);
  for (const [campo, valor] of Object.entries(vigente)) reserva = reserva.eq(campo, valor);
  reserva = anterior ? reserva.eq(columna, anterior) : reserva.is(columna, null);
  const { data: reservadas, error } = await reserva.select('id');
  if (error) {
    console.error(`Error anotando el aviso al Asistente (${columna}, ${fila.id}):`, error.message);
    return;
  }
  if (!reservadas?.length) return;

  try {
    const enviadoPorPush = await enviarPushAsistente(prestadoraId, fila.asistente_id, { titulo, cuerpo, url });
    await respaldoWhatsappSiFalla({ prestadoraId, asistenteId: fila.asistente_id, enviadoPorPush, titulo, cuerpo });
  } catch (err) {
    console.error(`No salió el aviso al Asistente (${columna}, ${fila.id}):`, err.message);
    const { error: errorAlSoltar } = await db
      .from(tabla)
      .update({ [columna]: anterior })
      .eq('prestadora_id', prestadoraId)
      .eq('id', fila.id)
      .eq(columna, marca);
    if (errorAlSoltar) {
      console.error(`Error soltando la marca del aviso al Asistente (${columna}, ${fila.id}):`, errorAlSoltar.message);
    }
  }
}

// Trabaja en una sola Prestadora, la que le pasa `programar` en server.js, y sólo si está
// certificada. Con cuánta anticipación se avisa lo elige cada Prestadora.
export async function revisarRecordatoriosPush(prestadoraId, ahora = new Date()) {
  exigirLaPrestadora(prestadoraId, 'revisarRecordatoriosPush');
  if (!(await estaCertificada(prestadoraId))) return;
  await revisarLosRecordatoriosDeUnaPrestadora(prestadoraId, ahora);
}

/** Lo de una sola Prestadora, con la credencial del trabajo de esa Prestadora. */
export function revisarLosRecordatoriosDeUnaPrestadora(prestadoraId, ahora) {
  return enLaPrestadora(prestadoraId, 'revisar los avisos al Asistente', async (db) => {
    const { data: prestadora, error } = await db
      .from('prestadoras')
      .select('minutos_aviso_previo_turno_guardia, minutos_recordatorio_reporte, horas_entre_avisos_reporte_pendiente, zona_horaria')
      .eq('id', prestadoraId)
      .maybeSingle();
    if (error) {
      console.error(`Error consultando la anticipación de los avisos (prestadora ${prestadoraId}):`, error.message);
      return;
    }
    const minutosAntes = prestadora?.minutos_aviso_previo_turno_guardia ?? MINUTOS_ANTES_RECORDATORIO;
    await revisarTurnosGuardiaAsignados(db, prestadoraId);
    await revisarMensajesCoordinador(db, prestadoraId);
    // La insistencia por el Reporte Diario pendiente se mide desde el aviso anterior, no desde la
    // hora del turno: no depende de la zona.
    const horasEntreAvisos = prestadora?.horas_entre_avisos_reporte_pendiente ?? HORAS_ENTRE_AVISOS_REPORTE_PENDIENTE;
    await revisarReportesPendientes(db, prestadoraId, horasEntreAvisos, ahora);
    // El recordatorio se mide contra la hora del turno, que es la de la casa del Paciente. Sin la
    // zona de la Prestadora no se manda: saldría horas corrido.
    if (!prestadora?.zona_horaria) {
      console.error(`La Prestadora ${prestadoraId} no tiene zona horaria: no se revisan los recordatorios de turno próximo.`);
      return;
    }
    await revisarRecordatoriosTurnoGuardiaProximo(db, prestadoraId, minutosAntes, ahora, prestadora.zona_horaria);
    const minutosAntesDelFin = prestadora.minutos_recordatorio_reporte ?? MINUTOS_ANTES_RECORDATORIO_REPORTE;
    await revisarRecordatoriosReporte(db, prestadoraId, minutosAntesDelFin, ahora, prestadora.zona_horaria);
    await revisarPedidosDeConfirmacion(db, prestadoraId, ahora, prestadora.zona_horaria);
  });
}

const MS_POR_MINUTO = 60_000;

// Le pide al Asistente que confirme que va al turno de guardia. Sale una sola vez por turno de
// guardia y por Asistente, cuando falta el doble del plazo que fijó la Prestadora para confirmar:
// las fechas salen de `confirmacionPrevia.js`. Si el turno de guardia pasa a otro Asistente, la
// base borra la marca y el nuevo recibe el suyo.
async function revisarPedidosDeConfirmacion(db, prestadoraId, ahora, zona) {
  const { data: configuracion, error: errorConfiguracion } = await db
    .from('configuracion_escalada_coordinador')
    .select('minutos_confirmacion_previa')
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (errorConfiguracion) {
    console.error(`Error consultando el plazo para confirmar (prestadora ${prestadoraId}):`, errorConfiguracion.message);
    return;
  }
  const minutos = minutosDeConfirmacionPrevia(configuracion);
  // Sin el plazo configurado no se le pide la confirmación a nadie.
  if (minutos === null) return;

  // El filtro por `fecha` es sólo para no traerse la agenda entera; la cuenta fina se hace
  // después contra la hora de inicio.
  const { data: turnos_guardia, error } = await db
    .from('turnos_guardia')
    .select('id, asistente_id, estado, checkin_at, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, salida_checkin_at, asistencia_confirmada_at')
    .eq('prestadora_id', prestadoraId)
    .is('push_confirmacion_enviado_at', null)
    .is('asistencia_confirmada_at', null)
    .is('checkin_at', null)
    .eq('estado', 'programada')
    .not('asistente_id', 'is', null)
    .gte('fecha', diaEnLaZona(new Date(ahora.getTime() - 24 * 60 * MS_POR_MINUTO), zona))
    .lte('fecha', diaEnLaZona(new Date(ahora.getTime() + 2 * minutos * MS_POR_MINUTO), zona));

  if (error) {
    console.error(`Error consultando turnos de guardia para pedir la confirmación (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  const porConfirmar = (turnos_guardia ?? []).filter((turno_guardia) =>
    tocaPedirLaConfirmacion({ turno_guardia, inicio: inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona), ahora, minutos }));
  if (!porConfirmar.length) return;

  // Durante la licencia no tiene turnos de guardia, así que tampoco hay nada que confirmar. No se
  // marca como enviado: si el Coordinador anota la vuelta a tiempo, el aviso sale en la próxima vuelta.
  const deLicencia = await turnosGuardiaEnLicenciaAdentro(db, prestadoraId, porConfirmar);
  const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
  const titulo = frase('confirmacion_previa.titulo', idioma, {}, prestadoraId);

  for (const turno_guardia of porConfirmar) {
    if (deLicencia.has(turno_guardia.id)) continue;

    const cuerpo = frase('confirmacion_previa.cuerpo', idioma, {
      fecha: fechaParaLeer(turno_guardia.fecha, idioma),
      horaInicio: turno_guardia.hora_inicio,
    }, prestadoraId);

    // Sólo si el turno de guardia sigue en manos del mismo Asistente: si cambió, el nuevo tiene que
    // recibir el suyo.
    await reservarYAvisar({
      db,
      prestadoraId,
      tabla: 'turnos_guardia',
      columna: 'push_confirmacion_enviado_at',
      fila: turno_guardia,
      vigente: { asistente_id: turno_guardia.asistente_id },
      titulo,
      cuerpo,
      url: `/turnos-guardia/${turno_guardia.id}`,
    });
  }
}

async function revisarTurnosGuardiaAsignados(db, prestadoraId) {
  const { data: turnos_guardia, error } = await db
    .from('turnos_guardia')
    .select('id, asistente_id, fecha, hora_inicio')
    .eq('prestadora_id', prestadoraId)
    .is('push_asignacion_enviado_at', null)
    .not('asistente_id', 'is', null);

  if (error) {
    console.error(`Error consultando guardias para push de asignación (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!turnos_guardia?.length) return;

  // Una sola vez por Prestadora: todos los mensajes de esta vuelta los lee la misma gente.
  const idioma = await idiomaDeLaPrestadora(db, prestadoraId);

  for (const turno_guardia of turnos_guardia) {
    const { titulo, cuerpo } = mensajeDelSistema('turno_guardia_asignado', idioma, {
      fecha: turno_guardia.fecha,
      horaInicio: turno_guardia.hora_inicio,
    });

    await reservarYAvisar({
      db,
      prestadoraId,
      tabla: 'turnos_guardia',
      columna: 'push_asignacion_enviado_at',
      fila: turno_guardia,
      vigente: { asistente_id: turno_guardia.asistente_id },
      titulo,
      cuerpo,
      url: `/turnos-guardia/${turno_guardia.id}`,
    });
  }
}

async function revisarMensajesCoordinador(db, prestadoraId) {
  const { data: mensajes, error } = await db
    .from('mensajes_asistente')
    .select('id, asistente_id, mensaje')
    .eq('prestadora_id', prestadoraId)
    .is('push_enviado_at', null);

  if (error) {
    console.error(`Error consultando mensajes_asistente para push (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!mensajes?.length) return;

  const idioma = await idiomaDeLaPrestadora(db, prestadoraId);

  for (const mensaje of mensajes) {
    const { titulo } = mensajeDelSistema('mensaje_del_coordinador', idioma);

    await reservarYAvisar({
      db,
      prestadoraId,
      tabla: 'mensajes_asistente',
      columna: 'push_enviado_at',
      fila: mensaje,
      titulo,
      cuerpo: mensaje.mensaje,
      url: '/perfil',
    });
  }
}

async function revisarRecordatoriosTurnoGuardiaProximo(db, prestadoraId, minutosAntes, ahora, zona) {
  const { data: turnos_guardia, error } = await db
    .from('turnos_guardia')
    .select('id, asistente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, estado, checkin_at')
    .eq('prestadora_id', prestadoraId)
    .is('push_recordatorio_enviado_at', null)
    .is('checkin_at', null)
    .eq('estado', 'programada')
    .not('asistente_id', 'is', null);

  if (error) {
    console.error(`Error consultando guardias para recordatorio push (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!turnos_guardia?.length) return;

  const limite = new Date(ahora.getTime() + minutosAntes * 60_000);
  const proximas = turnos_guardia.filter((turno_guardia) => {
    const inicio = inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona);
    return inicio.getTime() <= limite.getTime() && inicio.getTime() >= ahora.getTime();
  });
  if (!proximas.length) return;

  // Durante la licencia no tiene turnos de guardia, así que tampoco recordatorio. No se marca como
  // enviado: si el Coordinador anota la vuelta a tiempo, el recordatorio sale en la próxima vuelta.
  const deLicencia = await turnosGuardiaEnLicenciaAdentro(db, prestadoraId, proximas);
  const idioma = await idiomaDeLaPrestadora(db, prestadoraId);

  for (const turno_guardia of proximas) {
    if (deLicencia.has(turno_guardia.id)) continue;

    const { titulo, cuerpo } = mensajeDelSistema('recordatorio_de_turno_guardia', idioma, {
      fecha: turno_guardia.fecha,
      horaInicio: turno_guardia.hora_inicio,
    });

    await reservarYAvisar({
      db,
      prestadoraId,
      tabla: 'turnos_guardia',
      columna: 'push_recordatorio_enviado_at',
      fila: turno_guardia,
      vigente: { asistente_id: turno_guardia.asistente_id },
      titulo,
      cuerpo,
      url: `/turnos-guardia/${turno_guardia.id}`,
    });
  }
}

// Cuando faltan los minutos que eligió la Prestadora para que termine un turno de guardia en curso
// y el Asistente todavía no presentó el Reporte Diario, se lo recuerda. Una sola vez por turno.
// El reporte está presentado cuando cada Paciente del turno tiene el suyo: es la misma cuenta que
// decide si el turno se puede cerrar en la aplicación del Asistente.
async function revisarRecordatoriosReporte(db, prestadoraId, minutosAntes, ahora, zona) {
  const { data: turnos_guardia, error } = await db
    .from('turnos_guardia')
    .select('id, asistente_id, paciente_id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin')
    .eq('prestadora_id', prestadoraId)
    .is('push_recordatorio_reporte_enviado_at', null)
    .is('checkout_at', null)
    .eq('estado', 'activa')
    .not('asistente_id', 'is', null);

  if (error) {
    console.error(`Error consultando guardias para el recordatorio del Reporte (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!turnos_guardia?.length) return;

  const desde = ahora.getTime() + minutosAntes * 60_000;
  const porTerminar = turnos_guardia.filter((turno_guardia) => {
    const fin = finDeTurnoGuardiaEnLaZona(turno_guardia, zona).getTime();
    return fin <= desde && fin > ahora.getTime();
  });
  if (!porTerminar.length) return;

  // Sólo se pregunta qué Paciente tiene reporte en cada turno: nunca el contenido del reporte.
  const pacientes = await pacientesDeTurnosGuardia(db, prestadoraId, porTerminar, 'id');
  const { data: reportes, error: errorReportes } = await db
    .from('reportes')
    .select('turno_guardia_id, paciente_id')
    .eq('prestadora_id', prestadoraId)
    .in('turno_guardia_id', porTerminar.map((g) => g.id));
  if (errorReportes) {
    console.error(`Error consultando los reportes para el recordatorio del Reporte (prestadora ${prestadoraId}):`, errorReportes.message);
    return;
  }
  const conReporte = new Set((reportes ?? []).map((r) => `${r.turno_guardia_id}:${r.paciente_id}`));

  const sinReporte = porTerminar.filter((turno_guardia) => {
    const delTurno = pacientes.get(turno_guardia.id) ?? [];
    return delTurno.some((p) => !conReporte.has(`${turno_guardia.id}:${p.id}`));
  });
  if (!sinReporte.length) return;

  const idioma = await idiomaDeLaPrestadora(db, prestadoraId);
  const { titulo, cuerpo } = mensajeDelSistema('recordatorio_del_reporte', idioma);

  for (const turno_guardia of sinReporte) {
    await reservarYAvisar({
      db,
      prestadoraId,
      tabla: 'turnos_guardia',
      columna: 'push_recordatorio_reporte_enviado_at',
      fila: turno_guardia,
      vigente: { asistente_id: turno_guardia.asistente_id },
      titulo,
      cuerpo,
      url: `/turnos-guardia/${turno_guardia.id}`,
    });
  }
}

// Mientras un turno de guardia sigue en «Salida sin Reporte Diario», al Asistente se le repite el
// aviso de que falta su reporte cada las horas que eligió la Prestadora, hasta que lo presente. El
// primer aviso sale en el momento de la salida y anota la hora; de ahí en más se cuenta desde el
// último. Al Cliente no le llega nada.
export async function revisarReportesPendientes(db, prestadoraId, horasEntreAvisos, ahora) {
  const limite = new Date(ahora.getTime() - horasEntreAvisos * 3_600_000).toISOString();
  const { data: turnos_guardia, error } = await db
    .from('turnos_guardia')
    .select('id, asistente_id, fecha, push_reporte_pendiente_enviado_at')
    .eq('prestadora_id', prestadoraId)
    .eq('estado', 'salida_sin_reporte')
    .not('asistente_id', 'is', null)
    .or(`push_reporte_pendiente_enviado_at.is.null,push_reporte_pendiente_enviado_at.lte."${limite}"`);

  if (error) {
    console.error(`Error consultando los Reportes pendientes (prestadora ${prestadoraId}):`, error.message);
    return;
  }
  if (!turnos_guardia?.length) return;

  const idioma = await idiomaDeLaPrestadora(db, prestadoraId);

  for (const turno_guardia of turnos_guardia) {
    const { titulo, cuerpo } = mensajeDelSistema('reporte_pendiente', idioma, { fecha: turno_guardia.fecha }, prestadoraId);
    // Sólo si sigue pendiente: si el reporte ya llegó, no se le avisa.
    await reservarYAvisar({
      db,
      prestadoraId,
      tabla: 'turnos_guardia',
      columna: 'push_reporte_pendiente_enviado_at',
      fila: turno_guardia,
      vigente: { estado: 'salida_sin_reporte' },
      ahora,
      titulo,
      cuerpo,
      url: `/turnos-guardia/${turno_guardia.id}`,
    });
  }
}
