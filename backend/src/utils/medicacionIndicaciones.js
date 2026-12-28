// Punto único de verdad (Regla 12, CLAUDE.md §7) para resolver "medicación vigente" de un
// Paciente y "¿puede este Asistente administrar esta vía?" — consumido por
// appClientes.js/appAsistentes.js, revisarAlertasIA.js, panelMedicacion.js (cola de
// pendientes) y appAsistentesMedicacion.js (filtro de órdenes).

// Cada función entra con la conexión que recibe, que va primero. Detrás va `prestadoraId`, sin
// valor por defecto, como en el resto del archivo: quien llama puede pasar la llave maestra, que se
// saltea la protección por fila, y ahí lo único que separa una Prestadora de otra es este filtro.
//
// `hoy` es el día de la Prestadora (`2026-08-01`), sacado de su zona horaria con
// `relojDeLaPrestadora.js`. Lo pasa siempre quien llama, la tarea programada o la ruta, y nunca es
// el día del servidor, que cuenta en hora universal. Sin él, corta.
export async function medicacionVigenteDelPaciente(db, prestadoraId, pacienteId, hoy) {
  if (typeof hoy !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(hoy)) {
    throw new Error('medicacionVigenteDelPaciente: falta el día de hoy de la Prestadora');
  }
  const hoyISO = hoy;
  const { data, error } = await db
    .from('indicaciones_medicacion')
    .select('id, medicamento, dosis, frecuencia, via_administracion_id, via:vias_administracion(clave), fecha_desde, fecha_hasta')
    .eq('prestadora_id', prestadoraId)
    .eq('paciente_id', pacienteId)
    .eq('estado', 'aceptada')
    .lte('fecha_desde', hoyISO)
    .or(`fecha_hasta.is.null,fecha_hasta.gte.${hoyISO}`)
    .order('created_at', { ascending: false });
  // Una lectura que falla no es un Paciente sin medicación: se corta acá.
  if (error) throw new Error(error.message);
  return (data || []).map(({ via, ...indicacion }) => ({ ...indicacion, via_clave: via?.clave ?? null }));
}

// Qué vías de administración le están prohibidas a un tipo de Asistente: las que alcanzan las
// prohibiciones de ese tipo, sean de fábrica para el país de la Prestadora o propias de ella.
// Con la llave maestra la base no recorta nada, así que el país y la Prestadora se filtran acá.
async function viasProhibidasAlTipo(db, prestadoraId, tipoAsistenteId) {
  const { data: prestadora } = await db.from('prestadoras').select('pais').eq('id', prestadoraId).maybeSingle();
  if (!prestadora?.pais) return null;
  const { data: prohibiciones, error } = await db
    .from('tareas_tipo_asistente')
    .select('id')
    .eq('tipo_asistente_id', tipoAsistenteId)
    .eq('clase', 'prohibida')
    .or(`prestadora_id.eq.${prestadoraId},and(prestadora_id.is.null,pais.eq.${prestadora.pais})`);
  if (error) return null;
  if (!prohibiciones?.length) return new Set();
  const { data: vias, error: errorVias } = await db
    .from('vias_que_alcanza_la_prohibicion')
    .select('via_administracion_id')
    .in('prohibicion_id', prohibiciones.map((p) => p.id))
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`);
  if (errorVias) return null;
  return new Set((vias || []).map((v) => v.via_administracion_id));
}

// ¿Puede este Asistente dar una medicación por esta vía? Falla cerrado: sin vía elegida, sin tipo
// de Asistente o sin poder leer las prohibiciones, la respuesta es no. Que tenga la matrícula de su
// tipo se controla al asignarle el turno de guardia.
export async function asistentePuedeDarLaVia(db, prestadoraId, asistenteId, viaAdministracionId) {
  if (!viaAdministracionId) return false;
  const { data: asistente } = await db
    .from('asistentes')
    .select('tipo_asistente_id')
    .eq('id', asistenteId)
    .eq('prestadora_id', prestadoraId)
    .maybeSingle();
  if (!asistente?.tipo_asistente_id) return false;
  const prohibidas = await viasProhibidasAlTipo(db, prestadoraId, asistente.tipo_asistente_id);
  if (!prohibidas) return false;
  return !prohibidas.has(viaAdministracionId);
}

// Asistentes con algún Turno de guardia futuro o de hoy para ese Paciente — no hace falta un vínculo
// dedicado "asistente asignado", turnos de guardia ya es la fuente real de asignación en el resto del
// sistema (mismo criterio que appClientes.js:/pacientes/:id/asistente).
//
// Se pregunta por la lista del turno de guardia y no por la columna vieja: si un turno cubre a dos
// personas de la misma casa, el Asistente atiende a las dos, y para la segunda no aparecía
// nadie. De acá cuelga el aviso de que nadie asignado puede dar esa vía, así que quedarse corto
// significa avisar de más sobre un pedido que sí se podía cumplir.
//
// Lo contesta la base (`asistentes_asignados_al_paciente`), que mira los turnos de guardia de todas las
// zonas: quien coordina sólo ve las de la suya, y el bloqueo tiene que mirarlas todas. La
// Prestadora sale de la sesión. Si no se puede leer, falla: callar a los asignados destrabaría la vía.
export async function asistentesAsignadosAlPaciente(db, pacienteId) {
  const { data, error } = await db.rpc('asistentes_asignados_al_paciente', { p_paciente: pacienteId });
  if (error) throw error;
  return data || [];
}

// ¿Hay Asistentes asignados, y alguno puede dar esta vía? Son dos preguntas y no una: sin nadie
// asignado la indicación se acepta igual; con asignados y ninguno que pueda, sólo se rechaza.
export async function laViaFrenteALosAsignados(db, prestadoraId, pacienteId, viaAdministracionId) {
  const asignados = await asistentesAsignadosAlPaciente(db, pacienteId);
  for (const asistenteId of asignados) {
    if (await asistentePuedeDarLaVia(db, prestadoraId, asistenteId, viaAdministracionId)) {
      return { hayAsignados: true, alguienPuede: true };
    }
  }
  return { hayAsignados: asignados.length > 0, alguienPuede: false };
}

// Sólo se rechaza cuando hay asignados y ninguno puede. Sin asignados todavía no hay a quién culpar.
export function laViaBloquea({ hayAsignados, alguienPuede }) {
  return hayAsignados && !alguienPuede;
}

// LA ADVERTENCIA LEGAL DE LA VÍA. Con asignados y ninguno que pueda, la indicación sólo se rechaza:
// es la tarea que la ley le prohíbe a ese tipo, y esa no se asigna. Sin nadie asignado se acepta,
// y ahí el documento legal del país avisa el riesgo de aceptarla sin un Asistente habilitado
// (`docs/legal/argentina.md`, sección de la habilitación por vía). Sólo cuando la vía pide
// habilitación: la oral la puede dar cualquiera, y avisar sobre ella sería avisar de nada. El
// texto sale de `advertencias_legales` con esta clave; si el país no lo tiene, no hay aviso.
export const FUNCION_DEL_AVISO_DE_LA_VIA = 'aceptar_medicacion_sin_asistente_habilitado';

// ¿Esta vía pide una habilitación? Sí, si algún tipo de Asistente activo de esta Prestadora la
// tiene prohibida. Si no se pueden leer las prohibiciones de algún tipo, se contesta que sí: el
// aviso no frena nada, y callarlo por una lectura fallida es peor que mostrarlo de más.
export async function laViaPideHabilitacion(db, prestadoraId, viaAdministracionId) {
  if (!viaAdministracionId) return false;
  const { data: tipos, error } = await db
    .from('tipos_asistente')
    .select('id')
    .eq('activo', true)
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`);
  if (error || !tipos) return true;
  for (const tipo of tipos) {
    const prohibidas = await viasProhibidasAlTipo(db, prestadoraId, tipo.id);
    if (!prohibidas || prohibidas.has(viaAdministracionId)) return true;
  }
  return false;
}

// Se avisa cuando la indicación se puede aceptar —nadie asignado todavía— y la vía pide habilitación.
export function laViaPideElAviso({ hayAsignados }, pideHabilitacion) {
  return !hayAsignados && pideHabilitacion === true;
}

// Qué tipos de Asistente pueden dar esta vía en esta Prestadora: los activos —generales o
// propios— a los que ninguna prohibición les alcanza esa vía. Sin vía, ninguno.
export async function tiposQuePuedenDarLaVia(db, prestadoraId, viaAdministracionId) {
  if (!viaAdministracionId) return [];
  const { data: tipos, error } = await db
    .from('tipos_asistente')
    .select('id, clave, nombre, prestadora_id, orden')
    .eq('activo', true)
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`)
    .order('orden');
  if (error || !tipos) return [];
  const pueden = [];
  for (const tipo of tipos) {
    const prohibidas = await viasProhibidasAlTipo(db, prestadoraId, tipo.id);
    if (prohibidas && !prohibidas.has(viaAdministracionId)) pueden.push(tipo);
  }
  return pueden;
}
