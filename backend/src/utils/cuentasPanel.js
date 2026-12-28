import crypto from 'crypto';
import { supabase, enLaPrestadora, TRABAJO_DE_LA_IMPORTACION } from '../db/connection.js';
import { enviarActivacionCuenta } from './activacionCuenta.js';
import { ErrorConMotivo } from './errorConMotivo.js';
import { exigirQueElCelularSeaDeUnaSolaPersona } from './celularDeUnaSolaPersona.js';
import { coordenadasDeDomicilio } from '../geocodificacion/index.js';
import { acotarAUsuariosDelPanel, laCuentaDelPanelEstaAlAlcance } from '../middleware/alcancePrestadora.js';
import { APROBADAS, filasDeIncorporacion } from './etapasDeIncorporacion.js';
import { guardarLugaresDe } from './lugaresDeCadaPersona.js';
import { nombreDelLugar } from './catalogoDeLugares.js';
import { domicilioEscrito, partesDelDomicilio, partesDeUnRenglon } from './domicilioEscrito.js';
import { cuentaDeLaFila } from './cuentaDeLaFila.js';
import { generoEscrito } from './generoEscrito.js';
import { inicioDeTurnoGuardiaEnLaZona, zonaDeLaPrestadora } from './relojDeLaPrestadora.js';

// Comprueba que un tipo de Asistente exista y sea de los que esta Prestadora puede usar:
// los generales de CeltaTech (`prestadora_id` vacío) o los que creó ella misma. Devuelve el
// mismo id si está bien, y `null` si no vino ninguno.
//
// Hace falta escribirlo: entra con la conexión que recibe, y quien llama puede pasar la llave
// maestra, que las reglas de aislamiento de la base no frenan. El filtro por Prestadora se escribe
// acá a mano o no existe (CLAUDE.md §5, regla de aislamiento).
//
// Todas las funciones de este archivo que van a la base reciben la conexión de quien las llama,
// salvo `crearCuentaConPerfil`, `desactivarCuenta` y `borrarCuentaDeUnAltaCortada`, que entran con la credencial del trabajo sin
// persona, adentro de la Prestadora que se les nombra.
export async function validarTipoAsistente(db, tipoAsistenteId, prestadoraId) {
  if (!tipoAsistenteId) return null;

  const { data, error } = await db
    .from('tipos_asistente')
    .select('id')
    .eq('id', tipoAsistenteId)
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`)
    .maybeSingle();

  if (error) throw new Error(error.message);
  if (!data) throw new Error('El tipo de Asistente indicado no existe o no es de esta Prestadora');
  return data.id;
}

// Deja un texto comparable: sin mayúsculas, sin tildes, sin nada que no sea letra.
function comparable(texto) {
  return String(texto ?? '')
    .normalize('NFD')
    .toLowerCase()
    .replace(/[^a-z]/g, '');
}

// Busca a qué tipo del catálogo corresponde un nombre escrito en una planilla.
//
// Es a propósito MÁS ESTRICTO que la sugerencia que hace el Panel: acá tiene que decir lo
// mismo —ignorando mayúsculas, tildes y puntuación— y nada más. "Enfermería" encuentra a
// "Enfermero/a" solo si así se llama el tipo; "Enf." no encuentra nada.
//
// Cuando no encuentra, devuelve `null` y el Asistente entra sin tipo. Eso es deliberado: el
// tipo decide si a esa persona se le va a exigir Matrícula para poder atender, y adivinarlo
// mal deja trabajando a alguien que no debería. El que entra sin tipo aparece después en la
// lista de Asistentes, marcado, para que una persona lo complete — se ve, no se esconde.
export async function resolverTipoAsistentePorNombre(db, texto, prestadoraId) {
  if (!comparable(texto)) return null;
  return resolverTipoAsistenteEnCatalogo(texto, await catalogoDeTiposAsistente(db, prestadoraId));
}

// Los tipos que esa Prestadora puede usar: los cuatro de fábrica (sin Prestadora) más los
// propios. El filtro por Prestadora va escrito acá a mano por el mismo motivo que arriba.
export async function catalogoDeTiposAsistente(db, prestadoraId) {
  const { data, error } = await db
    .from('tipos_asistente')
    .select('id, clave, nombre, prestadora_id')
    .or(`prestadora_id.is.null,prestadora_id.eq.${prestadoraId}`)
    .eq('activo', true);

  if (error) throw new Error(error.message);
  return data || [];
}

// La comparación sola, sin ir a la base. Existe aparte para que quien tenga que preguntar por
// muchos nombres de una sola planilla lea el catálogo una vez y no una vez por nombre — y sobre
// todo para que la regla de arriba, que decide si un Asistente entra con tipo o sin él, siga
// escrita en un solo lugar.
export function resolverTipoAsistenteEnCatalogo(texto, catalogo) {
  const buscado = comparable(texto);
  if (!buscado) return null;

  const encontrados = (catalogo || []).filter((tipo) =>
    comparable(tipo.nombre) === buscado || (!tipo.prestadora_id && comparable(tipo.clave) === buscado),
  );

  return encontrados.length === 1 ? encontrados[0].id : null;
}

// Los motivos con que la base rechaza un alta o una baja, y que la pantalla sabe traducir. El
// resto de los errores de la base no viaja: es texto crudo (CLAUDE.md §6).
const MOTIVOS_DE_LA_BASE = ['correo_de_esta_prestadora', 'faltan_datos', 'usuario_en_uso', 'usuario_mal_escrito'];

// Da de alta una cuenta: su cuenta de ingreso y su fila en `usuarios`, juntas.
//
// Lo hace la base con `dar_de_alta_la_cuenta`, sin llave maestra: o pasan las dos o ninguna, y la
// Prestadora sale de la credencial de este trabajo, nunca de lo que venga en el pedido. Una cuenta
// de ingreso que quedó sola de un alta anterior la borra la misma base antes de seguir.
//
// Sólo la gente de la Prestadora: coordinación, Asistentes, Clientes y sus personas autorizadas. La cuenta del
// Administrador y la del equipo técnico son de CeltaTech, y la base se niega a crearlas.
//
// Para la coordinación, `passwordTemporal` vuelve al Panel para que se la comuniquen, y
// `nombreDeUsuario` es obligatorio: es la parte que escribe el Administrador (`nombreDeUsuario.js`).
// Para Cliente, Asistente y personas autorizadas la persona nunca la ve: con `enviarActivacion: true` sale el correo
// para elegir la primera clave (activacionCuenta.js).
export async function crearCuentaConPerfil({
  email, nombre, telefono, rol, prestadoraId, nombreDeUsuario, enviarActivacion = false,
}) {
  if (!prestadoraId) throw new ErrorConMotivo('faltan_datos', 'crearCuentaConPerfil: falta la Prestadora');

  // UN CELULAR ES DE UNA SOLA PERSONA, y se comprueba acá porque acá pasan todas las altas: la del
  // Panel, la del Asistente y la de las personas autorizadas del Cliente. Escrito en cada ruta serían tres copias
  // de la misma decisión. La línea fija de una casa no cae nunca acá, y el mensaje no lleva el
  // número adentro. La unicidad la impone igual la base, con un índice único.
  await exigirQueElCelularSeaDeUnaSolaPersona({ telefono, prestadoraId });

  const passwordTemporal = crypto.randomBytes(24).toString('base64url');

  const { data: userId, error } = await enLaPrestadora(prestadoraId, 'alta de cuenta', () =>
    supabase.rpc('dar_de_alta_la_cuenta', {
      p_email: email,
      p_clave: passwordTemporal,
      p_rol: rol,
      p_nombre: nombre,
      p_telefono: telefono ?? null,
      p_nombre_de_usuario: nombreDeUsuario ?? null,
    }));
  if (error) {
    if (MOTIVOS_DE_LA_BASE.includes(error.message)) throw new ErrorConMotivo(error.message);
    throw new Error(error.message);
  }
  if (!userId) throw new Error('crearCuentaConPerfil: la base no devolvió la cuenta');

  if (enviarActivacion) {
    try {
      await enviarActivacionCuenta({ usuarioId: userId, email, nombre, rol, prestadoraId });
    } catch (errorActivacion) {
      // La cuenta ya quedó creada correctamente — un fallo al mandar el email (ej. SMTP
      // caído en ese momento) no debe deshacer el alta. Si el enlace llegó a guardarse, lo vuelve a
      // mandar el recordatorio automático (`recordarLosEnlacesDeActivacion`).
      console.error('Error al enviar el email de activación:', errorActivacion.message);
    }
  }

  return { userId, passwordTemporal };
}

// Desactiva una cuenta. LA CUENTA NO SE BORRA: queda con su fila y su historia, y no puede entrar.
//
// Lo hace la base con `desactivar_la_cuenta`, adentro de la Prestadora que se nombra acá: bloquea la
// cuenta de ingreso, cierra sus sesiones, anula lo que tenía pendiente para entrar y guarda cuándo y
// por qué. Una cuenta de otra Prestadora, una que no existe, una ya desactivada y la del
// Administrador o del equipo técnico se contestan igual: no hay nada que desactivar. Sin cuenta, sin
// Prestadora o sin motivo no se le pregunta nada a la base (CLAUDE.md §5, falla cerrado).
export async function desactivarCuenta(userId, { prestadoraId, motivo } = {}) {
  const motivoEscrito = typeof motivo === 'string' ? motivo.trim() : '';
  if (!motivoEscrito) throw new ErrorConMotivo('faltan_datos');
  if (!userId || !prestadoraId) throw new Error('No hay permiso para desactivar esa cuenta');

  const { data: desactivada, error } = await enLaPrestadora(prestadoraId, 'desactivación de cuenta', () =>
    supabase.rpc('desactivar_la_cuenta', { p_usuario: userId, p_motivo: motivoEscrito }));
  // Con turnos sin terminar la base no la desactiva: se contesta cuáles son y qué hacer con cada uno.
  if (error?.message === 'desactivacion_con_turnos_guardia_por_delante') {
    throw await errorPorTurnosGuardiaSinTerminar(userId, prestadoraId);
  }
  if (error) throw new Error(error.message);
  if (desactivada !== true) throw new Error('No hay permiso para desactivar esa cuenta');
}

// Los dos motivos por los que un turno sin terminar traba la desactivación. El que todavía no
// empezó se reasigna; el que ya empezó o ya pasó, y no tiene ni el fin del turno ni el cierre desde
// el Panel, se cierra.
export const MOTIVO_TURNOS_GUARDIA_POR_DELANTE = 'desactivacion_con_turnos_guardia_por_delante';
export const MOTIVO_TURNOS_GUARDIA_SIN_CERRAR = 'desactivacion_con_turnos_guardia_sin_cerrar';

//
// La hora de inicio del turno es la de la casa del Paciente: se lee en la zona horaria de la
// Prestadora. Leída con la hora del servidor, que cuenta en hora universal, un turno de las 08:00
// de Argentina empezaba a las 05:00 de allá. Sin zona, corta.
export function motivoDelTurnoGuardiaQueTraba(turno_guardia, zona, ahora = new Date()) {
  if (turno_guardia.tipo === 'serie') return MOTIVO_TURNOS_GUARDIA_POR_DELANTE;
  const empezo = Boolean(turno_guardia.checkin_at) || !(inicioDeTurnoGuardiaEnLaZona(turno_guardia, zona) > ahora);
  return empezo ? MOTIVO_TURNOS_GUARDIA_SIN_CERRAR : MOTIVO_TURNOS_GUARDIA_POR_DELANTE;
}

// Arma el error con los turnos que traban, de esa Prestadora y de ninguna otra: la base los busca
// adentro de la Prestadora del trabajo. Si la lista no se pudo leer, el error sigue diciendo que hay
// turnos por delante, sin la lista.
export async function errorPorTurnosGuardiaSinTerminar(userId, prestadoraId, ahora = new Date()) {
  // La zona se lee con la misma conexión de esa Prestadora que trae los turnos.
  const { data, error, zona } = await enLaPrestadora(prestadoraId, 'turnos que traban la desactivación', async () => ({
    ...(await supabase.rpc('turnos_guardia_que_traban_la_desactivacion', { p_usuario: userId })),
    zona: await zonaDeLaPrestadora(supabase, prestadoraId),
  }));
  if (error) console.error('No se pudieron leer los turnos que traban la desactivación:', error.message);

  const turnos_guardia = (data ?? []).map((turno_guardia) => ({
    tipo: turno_guardia.tipo,
    id: turno_guardia.id,
    fecha: turno_guardia.fecha,
    hora_inicio: turno_guardia.hora_inicio,
    hora_fin: turno_guardia.hora_fin,
    cliente: turno_guardia.cliente,
    motivo: motivoDelTurnoGuardiaQueTraba(turno_guardia, zona, ahora),
  }));
  const motivos = [MOTIVO_TURNOS_GUARDIA_POR_DELANTE, MOTIVO_TURNOS_GUARDIA_SIN_CERRAR]
    .filter((motivo) => turnos_guardia.some((turno_guardia) => turno_guardia.motivo === motivo));
  if (!motivos.length) motivos.push(MOTIVO_TURNOS_GUARDIA_POR_DELANTE);

  const fallo = new ErrorConMotivo(motivos[0]);
  fallo.motivos = motivos;
  fallo.turnos_guardia = turnos_guardia;
  return fallo;
}

// Borra una cuenta recién creada, cuando el alta se cortó por la mitad. Es el único borrado de una
// cuenta, y la base sólo lo hace si la cuenta nunca entró (`deshacer_el_alta_de_la_cuenta`).
export async function borrarCuentaDeUnAltaCortada(userId, { prestadoraId } = {}) {
  if (!userId || !prestadoraId) throw new Error('No hay permiso para deshacer esa alta');

  const { data: borrada, error } = await enLaPrestadora(prestadoraId, 'alta deshecha', () =>
    supabase.rpc('deshacer_el_alta_de_la_cuenta', { p_usuario: userId }));
  if (error) throw new Error(error.message);
  if (borrada !== true) throw new Error('No hay permiso para deshacer esa alta');
}

// Deshace un alta que se cortó por la mitad. **Nunca falla**: pase lo que pase, termina.
//
// Por qué importa que no falle. Un alta que se corta tiene siempre dos partes: el problema
// real (falta una configuración, la base no contestó) y la limpieza de lo que alcanzó a
// crearse. Cuando la limpieza se escribe suelta, un tropiezo suyo pisa el problema real: la
// persona ve el error de la limpieza, o directamente no ve nada porque la respuesta al Panel
// nunca llega a mandarse y la pantalla se queda esperando para siempre. Acá la limpieza se
// traga sus propios tropiezos, los deja anotados en el registro del servidor, y devuelve si
// pudo o no — para que el problema de verdad sea el que llegue a la pantalla.
//
// `filas` son las tablas a limpiar, en orden de hija a madre. `columna` es por dónde se
// busca (por omisión `id`), `valor` con qué se compara (por omisión el id de la cuenta), y
// `sinPrestadora` marca las tablas que no tienen esa columna (ver las listas de más abajo).
//
// `prestadoraId` es obligatorio y no tiene valor por omisión: sin él este borrado alcanzaría
// filas de cualquier Organización. Falla cerrado — sin Prestadora no se limpia nada.
export async function deshacerAlta(db, userId, { prestadoraId, filas = [] } = {}) {
  if (!prestadoraId) {
    console.error('deshacerAlta: sin Prestadora no se limpia nada', userId);
    return false;
  }

  let limpioTodo = true;

  // La red propia de esta función, por la misma razón que la de `borrarCuentaDeUnAltaCortada`: el borrado de
  // abajo recibe el nombre de la tabla y la columna desde afuera y no puede defenderse solo, así
  // que la pertenencia se comprueba una vez acá, antes de tocar nada. Se comprueba sobre la
  // cuenta y no tabla por tabla porque dos de las tablas de la lista no tienen columna de
  // Prestadora (`verificaciones_asistente`, `personas_autorizadas`) y cuelgan de esta misma
  // cuenta — filtrar solo las que sí la tienen dejaría a las otras sin red y, encima, se
  // borran primero. Si la cuenta no es de esta Prestadora, no se limpia nada.
  if (userId) {
    // La lectura se acota con el mismo ayudante que la de `borrarCuentaDeUnAltaCortada`, y sin `esSuperadmin`: lo
    // que se deshace son altas de Cliente, Asistente o personas autorizadas, todas de una Prestadora.
    // Una cuenta de otra Organización no aparece, y no aparecer es lo mismo que no estar.
    const { data: duena, error: errorDuena } = await acotarAUsuariosDelPanel(
      db.from('usuarios').select('rol, prestadora_id').eq('id', userId),
      { prestadoraId },
    ).maybeSingle();
    if (errorDuena || !duena) {
      // Sin fila de la que colgar no hay nada que limpiar y tampoco forma de comprobar de quién
      // es. Puede quedar una cuenta de acceso sin nadie detrás; el próximo intento con ese mismo
      // correo la va a reconocer como sobrante y la va a borrar sola (`dar_de_alta_la_cuenta`).
      // Se anota el id, nunca el correo (CLAUDE.md §6).
      console.error('deshacerAlta: no hay cuenta a limpiar en esta Prestadora', userId);
      return false;
    }
    // La misma regla de siempre, preguntada donde se escribió una sola vez. Sin `esSuperadmin`,
    // así que una cuenta del equipo técnico de CeltaTech tampoco se limpia por acá: lo que se
    // deshace son altas de Cliente, Asistente o personas autorizadas, nunca cuentas de Panel.
    if (!laCuentaDelPanelEstaAlAlcance(duena, { prestadoraId })) {
      console.error('deshacerAlta: la cuenta no es de esta Prestadora, no se limpió nada', userId);
      return false;
    }
  }

  for (const fila of filas) {
    const valor = fila.valor ?? userId;
    if (!valor) continue;
    try {
      // Cada tabla se borra nombrando la Prestadora. Las tres que no tienen esa columna van
      // marcadas en las listas de abajo: cuelgan de la cuenta, y la pertenencia de la cuenta ya
      // se comprobó al entrar.
      const { error } = await db
        .from(fila.tabla)
        .delete()
        .eq(fila.columna || 'id', valor)
        .match(fila.sinPrestadora ? {} : { prestadora_id: prestadoraId });
      if (error) throw new Error(error.message);
    } catch (error) {
      limpioTodo = false;
      console.error(`deshacerAlta: quedó sin limpiar ${fila.tabla}`, error.message);
    }
  }

  if (userId) {
    try {
      await borrarCuentaDeUnAltaCortada(userId, { prestadoraId });
    } catch (error) {
      limpioTodo = false;
      // Se anota el id, nunca el correo (CLAUDE.md §6). Si esto aparece en el registro, quedó
      // una cuenta de acceso sin nadie detrás — y el próximo intento con ese mismo correo la
      // va a reconocer como sobrante y la va a borrar sola (ver `dar_de_alta_la_cuenta`).
      console.error('deshacerAlta: quedó una cuenta de acceso sin borrar', userId, error.message);
    }
  }

  return limpioTodo;
}

// Qué deja atrás cada tipo de alta, de la fila hija a la madre. Escrito una sola vez porque
// lo usan tanto el deshacer de un alta cortada como la reversión de un lote importado que la
// Prestadora rechazó — es la misma lista, y tenerla dos veces es cómo se olvida una tabla en
// una de las dos (regla 12 de CLAUDE.md §7).
//
// `sinPrestadora: true` marca las tablas que no tienen columna de Organización: se borran
// colgando del Legajo del Asistente o de la cuenta, cuya pertenencia el deshacer comprueba antes de tocar
// nada. Todas las demás se borran nombrando la Prestadora.
export const FILAS_DE_UN_ASISTENTE = [
  { tabla: 'asistente_lugares', columna: 'asistente_id' },
  { tabla: 'verificaciones_asistente', columna: 'asistente_id', sinPrestadora: true },
  { tabla: 'referencias_laborales_asistente', columna: 'asistente_id' },
  { tabla: 'asistentes' },
];

export const FILAS_DE_UNA_CLIENTE = [
  { tabla: 'servicios', columna: 'cliente_id' },
  { tabla: 'pacientes', columna: 'cliente_id' },
  { tabla: 'clientes' },
];

// Las cuatro tablas de arriba cuelgan del LEGAJO DEL ASISTENTE, no de la cuenta, y desde que el Legajo tiene
// identificador propio esos dos números dejaron de ser el mismo. Por eso el valor con el que se
// busca se dice acá y no se deja librado al valor por omisión del deshacer, que es el de la
// cuenta: sin esto la limpieza pasaría por encima sin borrar nada y no se notaría.
//
// Sin Legajo del Asistente no hay nada que limpiar de ese lado: el alta se cortó antes de crearla, y lo único
// que queda es la cuenta, que el deshacer borra igual.
export const filasDeUnAsistente = (asistenteId) =>
  asistenteId ? FILAS_DE_UN_ASISTENTE.map((fila) => ({ ...fila, valor: asistenteId })) : [];

export const filasDeUnaCliente = (clienteId) =>
  clienteId ? FILAS_DE_UNA_CLIENTE.map((fila) => ({ ...fila, valor: clienteId })) : [];

const FILAS_DE_UNA_PERSONA_AUTORIZADA = [
  { tabla: 'permisos_personas_autorizadas', columna: 'usuario_id', sinPrestadora: true },
  { tabla: 'personas_autorizadas', columna: 'usuario_id', sinPrestadora: true },
];

// Lógica de alta manual de un Asistente, extraída de panelCuentas.js (ruta /asistente-directo)
// en la Fase 3 (importación masiva) del plan "Terminar la Etapa 2 (Panel)" para que la
// importación fila-por-fila reutilice exactamente el mismo camino de creación que el alta
// manual de la Fase 1, en vez de duplicar la lógica (ver alcance de la Fase 3 en el plan
// aprobado: "no se construye un camino de creación de datos paralelo y distinto").
export async function crearAsistenteDirecto({
  nombre, telefono, email, documento, documento_tipo, documento_numero, documento_pais, dni, genero,
  domicilio, domicilioPartido, tipo_asistente_id, tipo_asistente, lugares, estado,
  valor_hora, horas_semanales, modalidades, rige_desde,
  prestadoraId, usuarioPanelId, importacionId, db,
}) {
  if (!nombre || !email) {
    throw new ErrorConMotivo('faltan_datos', 'Faltan datos obligatorios (nombre, email)');
  }
  // Desde qué día rige el valor del Legajo. Es optativo: sin fecha, la base lo hace regir desde
  // hoy en el día de la Prestadora. Se comprueba antes de crear nada.
  if (rige_desde && !esFechaValida(rige_desde)) throw new ErrorConMotivo('dato_invalido');

  // Cómo figura ante el organismo fiscal. El Panel manda el tipo elegido de la lista; una planilla
  // manda sólo el número, y entonces el tipo es el primero del país que lleva dígito verificador,
  // igual que en las personas importadas. La base valida el número, el DNI y el género.
  const identidad = await identidadDelAsistente(db, {
    prestadoraId, documento, documento_tipo, documento_numero, documento_pais, dni, genero,
  });

  // En qué modalidad de trabajo va a estar esta persona. Si el alta no lo dice —una planilla
  // importada, por ejemplo—, no se manda nada y la base lo completa con las modalidades que la
  // Prestadora tenga activas. Elegirlo acá por las dudas sería adivinar en el único lugar donde
  // no hace falta, y además duplicaría esa cuenta (Regla 12).
  const modalidadesElegidas =
    Array.isArray(modalidades) && modalidades.length > 0 ? modalidades : null;

  // Dos maneras de decir el tipo, según de dónde venga: el Panel manda el identificador
  // porque lo eligió de una lista; una planilla importada manda el nombre escrito, que hay
  // que buscar en el catálogo. Si viene el identificador, manda ese.
  const tipoAsistenteId = tipo_asistente_id
    ? await validarTipoAsistente(db, tipo_asistente_id, prestadoraId)
    : await resolverTipoAsistentePorNombre(db, tipo_asistente, prestadoraId);

  // Dónde vive, escrito para que lo lea una persona, y ese mismo lugar en coordenadas para
  // poder medir distancias — la cercanía al elegir a quién llamar, y de dónde salió el viaje.
  // Las coordenadas las saca de la dirección el servicio del país de la Prestadora
  // (`geocodificacion/`); si no hay servicio para ese país, si se cae o si no la encuentra,
  // quedan en nulo y el alta sigue igual: el texto es el dato. Dato sensible: no sale en
  // registros ni en URLs (CLAUDE.md §6).
  //
  // Desde el Panel llega partido —calle, número, piso, unidad y cuál de los lugares de la
  // Prestadora—; desde una planilla importada llega como un renglón suelto, que es lo que la
  // planilla trae. En los dos casos se guardan las partes que haya, y el renglón lo arma
  // `domicilioEscrito`, que es el único lugar donde se decide dónde va cada coma.
  const partes = partesDelDomicilio(domicilioPartido);
  const nombreDeSuLugar = await nombreDelLugar(db, partes.lugar_id, prestadoraId);
  const domicilioDelAsistente = domicilioEscrito({ ...partes, lugar: nombreDeSuLugar }) || domicilio || null;
  const ubicacion = await coordenadasDeDomicilio({ prestadoraId, direccion: domicilioDelAsistente });

  // Dos identificadores, y ya no son el mismo número. `cuentaId` es la persona —con qué entra,
  // cómo se llama, qué teléfono tiene—; `asistenteId` es su Legajo en esta Prestadora, que la base
  // numera sola. La misma persona puede tener otro Legajo de Asistente en otra Prestadora, con su propia
  // antigüedad y sus propias matrículas, colgando de esta misma cuenta.
  let cuentaId;
  let asistenteId;
  try {
    ({ userId: cuentaId } = await crearCuentaConPerfil({
      email, nombre, telefono, rol: 'asistente', prestadoraId, enviarActivacion: true,
    }));

    const { data: asistenteNuevo, error: errorAsistente } = await db.from('asistentes').insert({
      usuario_id: cuentaId,
      nombre,
      ...identidad,
      telefono: telefono || null,
      email,
      tipo_asistente_id: tipoAsistenteId,
      estado: estado || 'activo',
      horas_semanales: horas_semanales || null,
      // La columna se llama `canales` de antes y no se renombra (regla 13 de CLAUDE.md §7).
      ...(modalidadesElegidas && { canales: modalidadesElegidas }),
      prestadora_id: prestadoraId,
      importacion_id: importacionId || null,
      pendiente_conformidad: Boolean(importacionId),
    }).select('id').single();
    if (errorAsistente) throw errorDeLaIdentidad(errorAsistente, 'asistente');
    asistenteId = asistenteNuevo.id;

    // Dónde acepta trabajar esta persona. Se guarda por la misma función que usa su Legajo, para
    // que el alta y la corrección dejen la lista igual. Si alguno de los lugares no es de esta
    // Organización, la clave foránea compuesta rechaza la escritura entera, el alta se deshace
    // como cualquier otro tropiezo y no queda un Legajo a medias.
    await guardarLugaresDe(db, 'asistente_lugares', 'asistente_id', asistenteId, prestadoraId, lugares);

    // El domicilio va a su propia tabla, donde la base exige el permiso
    // `ver_domicilio_asistente` antes de mostrarlo. Sin ningún dato no se crea la fila.
    const domicilioCompleto = { domicilio: domicilioDelAsistente, ...partes, ...ubicacion };
    if (Object.values(domicilioCompleto).some((valor) => valor !== null && valor !== undefined && valor !== '')) {
      const { error: errorDomicilio } = await db.from('domicilio_asistente').insert({
        asistente_id: asistenteId,
        prestadora_id: prestadoraId,
        ...domicilioCompleto,
      });
      if (errorDomicilio) throw new Error(errorDomicilio.message);
    }

    // Lo que cobra el Asistente va a su propia tabla, no a su Legajo: ahí la base exige el
    // permiso `ver_pagos_asistente` antes de mostrarlo. Si el alta no trae ningún importe no
    // se crea la fila — una fila vacía no dice nada distinto de que no haya fila.
    if (valor_hora) {
      const { error: errorRemuneracion } = await db.from('remuneraciones_asistente').insert({
        asistente_id: asistenteId,
        prestadora_id: prestadoraId,
        valor_hora: valor_hora || null,
        ...(rige_desde ? { rige_desde } : {}),
      });
      if (errorRemuneracion) throw new Error(errorRemuneracion.message);
    }

    // Filas importadas quedan ocultas por RLS (pendiente_conformidad=true) hasta que la
    // Prestadora las conforme — no tiene sentido correr acá la política de verificación de
    // alta manual sobre una fila que todavía no es operable; ese paso corre recién al
    // conformar el lote (panelImportacion.js /conformar, vía activarVerificacionAltaAsistente).
    if (importacionId) {
      return { asistenteId };
    }

    await activarVerificacionAltaAsistente(db, asistenteId, prestadoraId, usuarioPanelId);

    return { asistenteId };
  } catch (error) {
    await deshacerAlta(db, cuentaId, { prestadoraId, filas: filasDeUnAsistente(asistenteId) });
    throw error;
  }
}

// Extraída de crearAsistenteDirecto para que el alta manual (arriba) y la conformidad
// post-importación (panelImportacion.js /conformar) apliquen exactamente la misma política
// de verificación en vez de duplicarla (Regla 12, CLAUDE.md §7).
export async function activarVerificacionAltaAsistente(db, asistenteId, prestadoraId, usuarioPanelId) {
  const { data: prestadora, error: errorPrestadora } = await db
    .from('prestadoras')
    .select('politica_verificacion_alta_manual')
    .eq('id', prestadoraId)
    .single();
  if (errorPrestadora) throw new Error(errorPrestadora.message);

  const politica = prestadora.politica_verificacion_alta_manual;
  if (politica === 'pendiente' || politica === 'aprobado') {
    // Las etapas son las que esa Prestadora tiene configuradas, las mismas que arma una
    // postulación aprobada. La política decide si nacen cumplidas o por cumplir, no cuáles son:
    // un alta a mano y una postulación son dos puertas al mismo proceso.
    const filasVerificacion = await filasDeIncorporacion(db, asistenteId, prestadoraId, {
      aprobadas: politica === 'aprobado' ? APROBADAS.TODAS : APROBADAS.NINGUNA,
      revisadoPor: usuarioPanelId,
    });
    const { error: errorVerificaciones } = await db.from('verificaciones_asistente').insert(filasVerificacion);
    if (errorVerificaciones) throw new Error(errorVerificaciones.message);
  }
}

// Revierte un lote importado y rechazado por la Prestadora (panelImportacion.js /rechazar):
// mismo desarmado que el catch de crearAsistenteDirecto/crearClienteImportado, aplicado a
// todas las filas que compartan `importacionId` en vez de a una sola fila recién creada.
// Devuelven `false` si algo quedó sin limpiar, para que la pantalla pueda contar bien
// cuántas filas se revirtieron de verdad.
//
// Reciben el identificador del Legajo del Asistente o de la Ficha del cliente, que es lo que guarda
// el lote importado, y buscan de qué cuenta cuelga: son dos números distintos desde que ese
// renglón dejó de ser la cuenta.
export async function revertirAsistenteImportado(db, asistenteId, prestadoraId) {
  return revertirImportada(db, 'asistentes', asistenteId, prestadoraId, filasDeUnAsistente(asistenteId));
}

export async function revertirClienteImportada(db, clienteId, prestadoraId) {
  return revertirImportada(db, 'clientes', clienteId, prestadoraId, filasDeUnaCliente(clienteId));
}

// Sin saber de qué cuenta cuelga no se borra nada: quedaría una cuenta suelta sin su renglón.
async function revertirImportada(db, tabla, filaId, prestadoraId, filas) {
  let cuentaId;
  try {
    cuentaId = await cuentaDeLaFila(tabla, filaId, prestadoraId, { trabajo: TRABAJO_DE_LA_IMPORTACION });
  } catch (error) {
    console.error(`Importación, no se pudo leer la cuenta de ${tabla} ${filaId}:`, error.message);
    return false;
  }
  return deshacerAlta(db, cuentaId, { prestadoraId, filas });
}

// Suma una persona autorizada a un Cliente ya existente: crea su cuenta con
// `crearCuentaConPerfil` igual que cualquier otro rol de login propio, y en vez de una fila en
// `clientes` (eso es solo para el titular) crea la fila en `personas_autorizadas` que la vincula.
//
// La persona queda en Contactos, buscada por su CUIL: si ya está se usa esa,
// y si no se crea. El DNI no se pide aparte: son los ocho dígitos del medio del CUIL.
//
// No se le escribe ningún acceso. Anotada no ve nada: los accesos rigen recién cuando el titular
// firma la autorización que la nombra, y armarla es lo que hace quien llama después de esto.
export async function agregarPersonaAutorizada({
  db, email, nombre, apellido, documento, genero, telefono, clienteId, prestadoraId, creadoPor,
}) {
  if (!nombre || !apellido || !email || !clienteId) {
    throw new ErrorConMotivo('faltan_datos', 'Faltan datos obligatorios (nombre, apellido, email, clienteId)');
  }
  const cuil = soloElNumero(documento);
  if (!cuil) throw new ErrorConMotivo('falta_el_documento', 'Falta el CUIL');

  // Y el Cliente tiene que ser de esta Prestadora. Sin esto, un número de Cliente de otra alcanza
  // para meterle a alguien adentro de las personas autorizadas de un Paciente ajeno, con acceso a sus
  // datos. Que hoy lo tape la pantalla que llama no es aislamiento: es que nadie probó otra puerta.
  // Falla cerrada — sin Prestadora, o si el Cliente no es suya, no se crea nada.
  if (!prestadoraId || !(await cuentaDeLaFila('clientes', clienteId, prestadoraId))) {
    throw new ErrorConMotivo('cliente_de_otra_prestadora', `cliente ${clienteId} fuera de la Prestadora`);
  }

  // La persona va antes que la cuenta: un CUIL mal escrito vuelve sin dejar una cuenta a medio hacer.
  const persona = await fichaPorDocumento(db, {
    prestadoraId,
    documento: cuil,
    dni: cuil.slice(2, 10).replace(/^0+/, ''),
    genero,
    nombre,
    apellido,
    email,
    telefono,
    deQuien: 'persona_autorizada',
  });

  // La misma persona no se anota dos veces en el mismo Cliente. La base lo exige igual con su
  // índice único; esto es para contestar con el motivo y no con el error crudo.
  const { data: yaEsta, error: errorYaEsta } = await db
    .from('personas_autorizadas')
    .select('usuario_id')
    .eq('prestadora_id', prestadoraId)
    .eq('cliente_id', clienteId)
    .eq('persona_id', persona.id)
    .maybeSingle();
  if (errorYaEsta) throw new Error(errorYaEsta.message);
  if (yaEsta) throw new ErrorConMotivo('ya_es_persona_autorizada', 'Ya está anotada en este Cliente');

  let miembroId;
  try {
    ({ userId: miembroId } = await crearCuentaConPerfil({
      email, nombre: `${nombre} ${apellido}`, telefono, rol: 'cliente', prestadoraId, enviarActivacion: true,
    }));

    const { error: errorMiembro } = await db
      .from('personas_autorizadas')
      .insert({ usuario_id: miembroId, cliente_id: clienteId, prestadora_id: prestadoraId, persona_id: persona.id, email, creado_por: creadoPor });
    if (errorMiembro) throw new Error(errorMiembro.message);

    return { miembroId };
  } catch (error) {
    await deshacerAlta(db, miembroId, { prestadoraId, filas: FILAS_DE_UNA_PERSONA_AUTORIZADA });
    throw error;
  }
}

// Quita a una persona autorizada de un Cliente: borra su vínculo con el Cliente
// (`personas_autorizadas` y sus accesos) y desactiva su cuenta, que no se borra
// (`desactivarCuenta`). El motivo es obligatorio y queda guardado en la cuenta. Devuelve si
// desactivó una cuenta.
export async function revocarPersonaAutorizada(db, usuarioId, { prestadoraId, clienteId, motivo }) {
  if (typeof motivo !== 'string' || !motivo.trim()) throw new ErrorConMotivo('faltan_datos');

  // La misma comprobación que al agregarla, y por un motivo más fuerte: acá se quita un acceso. Los dos
  // borrados de abajo van por número de cuenta, sin Prestadora, y corren ANTES de `desactivarCuenta`,
  // que es la que valida. Sin esto, un número de Cliente ajeno alcanza para dejar sin accesos a
  // una persona autorizada de otra Prestadora, y la validación llega tarde.
  if (!prestadoraId || !clienteId || !(await cuentaDeLaFila('clientes', clienteId, prestadoraId))) {
    throw new ErrorConMotivo('cliente_de_otra_prestadora', `cliente ${clienteId} fuera de la Prestadora`);
  }

  const { data: miembro, error: errorMiembro } = await db
    .from('personas_autorizadas')
    .select('cliente_id')
    .eq('prestadora_id', prestadoraId)
    .eq('usuario_id', usuarioId)
    .maybeSingle();
  if (errorMiembro) throw new Error(errorMiembro.message);
  // Si ya no figura entre las personas autorizadas de este Cliente, no queda nada que quitar: se
  // termina sin tocar nada y sin avisar, porque lo que se pedía ya está hecho. Una persona de otro
  // Cliente cae acá también, y tampoco se la toca.
  if (!miembro || miembro.cliente_id !== clienteId) return false;

  for (const tabla of ['permisos_personas_autorizadas', 'personas_autorizadas']) {
    const { error } = await db.from(tabla).delete().eq('prestadora_id', prestadoraId).eq('usuario_id', usuarioId);
    if (error) throw new Error(error.message);
  }
  await desactivarCuenta(usuarioId, { prestadoraId, motivo });
  return true;
}

// Da de alta un Cliente que llega en una planilla importada: es la cartera que la Prestadora ya
// atendía antes de usar Careonys.
//
// Quien contrata y el Paciente están en Contactos: cada uno tiene sus datos,
// buscados por su documento, y la Ficha del cliente y el Paciente los apuntan. Los datos de una
// persona no se borran nunca, así que si el alta se corta después de crearlas, las personas quedan
// en Contactos, y la próxima vez que llegue esa fila se las encuentra por su documento.
//
// El Paciente se reconoce por su documento. Si la fila no lo trae, se lo da por la misma persona
// que contrata solamente cuando el nombre es el mismo; si no, la fila no se carga: adivinar quién
// es cargaría a alguien sin documento, que es una persona que después nadie puede encontrar.
//
// Y una fila que ya entró no entra dos veces. Si quien contrata ya tiene en esta Prestadora una
// Ficha del cliente con ese mismo Paciente, la fila se cuenta como que ya estaba y no se crea nada:
// así la Prestadora puede volver a importar la planilla corregida sin duplicar lo que sí se cargó.
export async function crearClienteImportado({
  nombreContacto, apellidoContacto, documentoContacto, dniContacto, generoContacto, telefono, email,
  nombrePaciente, documentoPaciente, dniPaciente, generoPaciente, domicilioPaciente, domicilioDelPacientePartido,
  fechaNacimientoPaciente, nivelComplejidadPaciente, patologiasPaciente, servicio,
  prestadoraId, importacionId, pendienteConformidad = Boolean(importacionId), db,
}) {
  if (!nombreContacto || !apellidoContacto || !email || !nombrePaciente) {
    throw new ErrorConMotivo('faltan_datos', 'Faltan datos obligatorios (nombreContacto, apellidoContacto, email, nombrePaciente)');
  }
  const documento = soloElNumero(documentoContacto);
  if (!documento) {
    throw new ErrorConMotivo('falta_el_documento', 'La fila no trae el documento de quien contrata');
  }
  const documentoDelPaciente = soloElNumero(documentoPaciente);
  const elPacienteEsQuienContrata = documentoDelPaciente
    ? documentoDelPaciente === documento
    : mismoNombre(nombrePaciente, `${nombreContacto} ${apellidoContacto}`);
  if (!documentoDelPaciente && !elPacienteEsQuienContrata) {
    throw new ErrorConMotivo('falta_el_documento_del_paciente', 'La fila no trae el documento del Paciente');
  }

  // El domicilio llega partido si alguien lo partió, o en un renglón suelto, que es lo que trae la
  // planilla: de ese renglón se toman la calle y el número. El renglón para ubicarlo en el mapa se
  // arma con `domicilioEscrito`, que es el único lugar donde se decide dónde va cada coma; el
  // nombre del lugar se busca acá porque vive en otra tabla.
  const partes = partesDelDomicilio(domicilioDelPacientePartido);
  if (!partes.calle && domicilioPaciente) {
    // Del renglón se toman sólo las partes que tienen columna: el resto —localidad, partido— no
    // se guarda como texto, lo resuelve la importación contra la lista de lugares.
    const { calle, numero, piso } = partesDeUnRenglon(domicilioPaciente);
    Object.assign(partes, { calle, numero, piso });
  }
  const nombreDeSuLugar = await nombreDelLugar(db, partes.lugar_id, prestadoraId);

  // Su punto en el mapa, si se lo puede ubicar. La localidad viaja aparte porque desempata: la misma
  // calle con el mismo número existe en decenas de partidos. Si no se puede ubicar, el Paciente se
  // da de alta igual con las coordenadas en nulo (ver `geocodificacion/index.js`).
  const ubicacion = await coordenadasDeDomicilio({
    prestadoraId,
    direccion: domicilioEscrito({ ...partes, lugar: nombreDeSuLugar }) || domicilioPaciente || null,
    localidad: nombreDeSuLugar || undefined,
  });

  // Las personas van antes que la cuenta: un documento mal escrito rechaza la fila sin dejar una
  // cuenta de acceso a medio hacer.
  const persona = await fichaPorDocumento(db, {
    prestadoraId, documento, dni: dniContacto, genero: generoContacto,
    nombre: nombreContacto, apellido: apellidoContacto, email, telefono,
  });
  const fichaDelPaciente = elPacienteEsQuienContrata
    ? persona
    : await fichaPorDocumento(db, {
      prestadoraId, documento: documentoDelPaciente, dni: dniPaciente, genero: generoPaciente,
      ...nombreYApellido(nombrePaciente), deQuien: 'paciente',
    });
  await completarFicha(db, {
    prestadoraId,
    personaId: fichaDelPaciente.id,
    datos: { ...partes, ...ubicacion, fecha_nacimiento: fechaNacimientoPaciente || null },
  });

  const yaEstaba = await clienteQueYaEstaba(db, {
    prestadoraId, contratanteId: persona.id, pacientePersonaId: fichaDelPaciente.id,
  });
  if (yaEstaba) {
    return {
      yaEstaba: true, clienteId: yaEstaba.id, pacienteId: yaEstaba.pacienteId, numeroCliente: yaEstaba.numero_cliente,
    };
  }

  // Igual que en el alta de Asistente: la cuenta es la persona y la Ficha del cliente es lo suyo en
  // esta Prestadora. La misma persona puede ser Cliente en otra sin volver a darse de alta.
  let cuentaId;
  let clienteId;
  try {
    ({ userId: cuentaId } = await crearCuentaConPerfil({
      email, nombre: `${nombreContacto} ${apellidoContacto}`, telefono, rol: 'cliente', prestadoraId, enviarActivacion: true,
    }));

    const { data: clienteNuevo, error: errorCliente } = await db
      .from('clientes')
      .insert({
        usuario_id: cuentaId,
        contratante_persona_id: persona.id,
        prestadora_id: prestadoraId,
        importacion_id: importacionId || null,
        pendiente_conformidad: Boolean(importacionId) && pendienteConformidad,
      })
      .select('id, numero_cliente')
      .single();
    if (errorCliente) throw new Error(errorCliente.message);
    clienteId = clienteNuevo.id;

    const { data: paciente, error: errorPaciente } = await db
      .from('pacientes')
      .insert({
        cliente_id: clienteId,
        persona_id: fichaDelPaciente.id,
        prestadora_id: prestadoraId,
        importacion_id: importacionId || null,
        pendiente_conformidad: Boolean(importacionId) && pendienteConformidad,
      })
      .select('id')
      .single();
    if (errorPaciente) throw new Error(errorPaciente.message);

    // La información de salud vive aparte, con la regla de la historia clínica.
    if (nivelComplejidadPaciente || patologiasPaciente?.length) {
      const { error: errorSalud } = await db
        .from('informacion_de_salud_del_paciente')
        .insert({
          prestadora_id: prestadoraId,
          paciente_id: paciente.id,
          nivel_complejidad: nivelComplejidadPaciente || null,
          patologias: patologiasPaciente || [],
        });
      if (errorSalud) throw new Error(errorSalud.message);
    }

    // El Servicio, si la planilla lo trae. Un Cliente sin Servicio también es válido: se le abre
    // uno después, desde Servicios.
    const servicioId = String(servicio ?? '').trim()
      ? await crearServicioDelCliente(db, {
        prestadoraId, clienteId, etiqueta: servicio,
      })
      : null;

    return {
      clienteId,
      pacienteId: paciente.id,
      servicioId,
      numeroCliente: clienteNuevo.numero_cliente,
      fichaQueYaExistia: persona.yaExistia,
    };
  } catch (error) {
    await deshacerAlta(db, cuentaId, { prestadoraId, filas: filasDeUnaCliente(clienteId) });
    throw error;
  }
}

// Un Servicio nuevo de un Cliente que ya existe. Lo llaman las dos credenciales: la de quien pide,
// cuando el Panel le abre un Servicio a un Cliente que ya estaba, y la del trabajo sin persona,
// cuando el Servicio nace junto con el Cliente. La base exige que el Cliente sea de la misma
// Prestadora, y a una persona con sesión, además, el permiso `gestionar_servicios`.
//
// Si lo crea un Coordinador, el Servicio nace coordinado por él. Lo comercial —con el Contratante
// del Cliente ya anotado— lo crea la base junto con el Servicio.
export async function crearServicioDelCliente(db, {
  prestadoraId, clienteId, etiqueta, coordinadorId, vigenteDesde, vigenteHasta,
}) {
  const nombre = String(etiqueta ?? '').trim();
  if (!prestadoraId || !clienteId || !nombre) throw new ErrorConMotivo('faltan_datos');
  const periodo = periodoDelServicio({ vigenteDesde, vigenteHasta });
  const { data, error } = await db
    .from('servicios')
    .insert({
      prestadora_id: prestadoraId,
      etiqueta: nombre,
      cliente_id: clienteId,
      ...periodo,
      ...(coordinadorId ? { coordinador_id: coordinadorId, coordinador_asignado_por: coordinadorId } : {}),
    })
    .select('id')
    .single();
  if (error) throw new Error(error.message);
  return data.id;
}

const FECHA_ISO = /^\d{4}-\d{2}-\d{2}$/;

function esFechaValida(valor) {
  if (!FECHA_ISO.test(valor)) return false;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

// El período del Servicio que se está creando. Las dos fechas son optativas: sin el primer día, la
// base pone el de hoy; sin el último, el Servicio es de duración indeterminada. Si vienen, tienen
// que ser fechas reales y el último día no puede ser anterior al primero.
export function periodoDelServicio({ vigenteDesde, vigenteHasta } = {}) {
  const desde = vigenteDesde ? String(vigenteDesde).trim() : '';
  const hasta = vigenteHasta ? String(vigenteHasta).trim() : '';
  if (desde && !esFechaValida(desde)) throw new ErrorConMotivo('dato_invalido');
  if (hasta && !esFechaValida(hasta)) throw new ErrorConMotivo('dato_invalido');
  if (desde && hasta && hasta < desde) throw new ErrorConMotivo('dato_invalido');
  return {
    ...(desde ? { vigente_desde: desde } : {}),
    ...(hasta ? { vigente_hasta: hasta } : {}),
  };
}

// Con qué datos se crea la cuenta de quien contrata: el nombre, el email y el teléfono, que viven
// en Contactos. Se leen con la credencial de quien pide, por dos motivos: así sólo alcanza a
// personas que esa persona ve, y el trabajo sin persona no puede leer el email, sólo escribirlo.
// También comprueba que el Paciente sea una persona que quien pide ve.
export async function datosDeQuienContrata(dbDeQuienPide, { prestadoraId, contratantePersonaId, pacientePersonaId }) {
  if (!prestadoraId || !contratantePersonaId || !pacientePersonaId) throw new ErrorConMotivo('faltan_datos');
  const { data: fichas, error: errorFichas } = await dbDeQuienPide
    .from('personas')
    .select('id, nombre, apellido, email')
    .eq('prestadora_id', prestadoraId)
    .in('id', [contratantePersonaId, pacientePersonaId]);
  if (errorFichas) throw new Error(errorFichas.message);
  const contratante = fichas?.find((ficha) => ficha.id === contratantePersonaId);
  if (!contratante || !fichas.some((ficha) => ficha.id === pacientePersonaId)) {
    throw new ErrorConMotivo('persona_no_encontrada');
  }
  if (!contratante.email) throw new ErrorConMotivo('falta_el_email_de_quien_contrata');

  const { data: telefono, error: errorTelefono } = await dbDeQuienPide
    .from('telefonos_de_la_persona')
    .select('telefono')
    .eq('prestadora_id', prestadoraId)
    .eq('persona_id', contratantePersonaId)
    .limit(1)
    .maybeSingle();
  if (errorTelefono) throw new Error(errorTelefono.message);

  return {
    nombre: [contratante.nombre, contratante.apellido].filter(Boolean).join(' '),
    email: contratante.email,
    telefono: telefono?.telefono ?? null,
  };
}

// Un Cliente nuevo con su primer Servicio, desde Servicios del Panel. Quien contrata y el Paciente
// ya están en Contactos: el Panel manda cuáles, no sus datos. Los datos de la cuenta de quien
// contrata llegan en `contratante`, leídos antes con `datosDeQuienContrata`.
//
// Si esa persona ya contrata en esta Prestadora para ese mismo Paciente, el Cliente ya existe y no
// se crea otro: se lo elige de la lista.
//
// Cuando se carga uno por uno dentro de un lote de importación, `importacionId` es ese lote: el
// Cliente y su Paciente quedan marcados con él y esperan la misma revisión que los importados. La
// ruta comprueba antes que el lote esté abierto y sea de esta Prestadora.
export async function crearClienteConServicio(db, {
  prestadoraId, contratantePersonaId, pacientePersonaId, contratante, etiqueta, coordinadorId, vigenteDesde, vigenteHasta,
  importacionId,
}) {
  if (!prestadoraId || !contratantePersonaId || !pacientePersonaId || !contratante?.email
    || !String(etiqueta ?? '').trim()) {
    throw new ErrorConMotivo('faltan_datos');
  }
  // El período se revisa antes de crear la cuenta, para no crearla y deshacerla por una fecha mal.
  periodoDelServicio({ vigenteDesde, vigenteHasta });

  const yaEstaba = await clienteQueYaEstaba(db, {
    prestadoraId, contratanteId: contratantePersonaId, pacientePersonaId,
  });
  if (yaEstaba) throw new ErrorConMotivo('el_cliente_ya_existe');

  let cuentaId;
  let clienteId;
  try {
    ({ userId: cuentaId } = await crearCuentaConPerfil({
      email: contratante.email,
      nombre: contratante.nombre,
      telefono: contratante.telefono,
      rol: 'cliente',
      prestadoraId,
      enviarActivacion: true,
    }));

    const { data: clienteNuevo, error: errorCliente } = await db
      .from('clientes')
      .insert({
        usuario_id: cuentaId,
        contratante_persona_id: contratantePersonaId,
        prestadora_id: prestadoraId,
        importacion_id: importacionId || null,
        pendiente_conformidad: Boolean(importacionId),
      })
      .select('id, numero_cliente')
      .single();
    if (errorCliente) throw new Error(errorCliente.message);
    clienteId = clienteNuevo.id;

    const { error: errorPaciente } = await db
      .from('pacientes')
      .insert({
        cliente_id: clienteId,
        persona_id: pacientePersonaId,
        prestadora_id: prestadoraId,
        importacion_id: importacionId || null,
        pendiente_conformidad: Boolean(importacionId),
      });
    if (errorPaciente) throw new Error(errorPaciente.message);

    const servicioId = await crearServicioDelCliente(db, {
      prestadoraId, clienteId, etiqueta, coordinadorId, vigenteDesde, vigenteHasta,
    });
    return { clienteId, servicioId, numeroCliente: clienteNuevo.numero_cliente };
  } catch (error) {
    await deshacerAlta(db, cuentaId, { prestadoraId, filas: filasDeUnaCliente(clienteId) });
    throw error;
  }
}

// El documento sin puntos, guiones ni espacios, que es como se guarda.
function soloElNumero(valor) {
  return String(valor ?? '').replace(/[\s.-]/g, '');
}

// Las palabras de un nombre, sin mayúsculas ni tildes y en orden, para comparar dos nombres sin que
// importe si uno empieza por el apellido.
function palabrasDelNombre(texto) {
  return String(texto ?? '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().split(/[\s,]+/).filter(Boolean).sort();
}

function mismoNombre(uno, otro) {
  const a = palabrasDelNombre(uno);
  const b = palabrasDelNombre(otro);
  return a.length > 0 && a.length === b.length && a.every((palabra, i) => palabra === b[i]);
}

// Un nombre que llega entero, partido como lo partió el pase de los Pacientes a Contactos: la
// última palabra es el apellido y lo anterior son los nombres.
function nombreYApellido(texto) {
  const palabras = String(texto ?? '').trim().split(/\s+/).filter(Boolean);
  if (palabras.length < 2) return { nombre: palabras[0] ?? '', apellido: null };
  return { nombre: palabras.slice(0, -1).join(' '), apellido: palabras[palabras.length - 1] };
}

// Lo que la base contesta cuando el documento, el DNI o el género no sirven. Viajan como motivo: son
// códigos, y la frase está en las traducciones. Los del Paciente tienen su propio código, porque en
// la fila hay dos personas y la frase tiene que decir cuál es. El documento repetido de un
// Asistente dice Legajo, y el de una persona de Contactos dice persona.
const MOTIVOS_DEL_DOCUMENTO = {
  contratante: {
    falta_el_documento: 'falta_el_documento',
    numero_no_valido: 'numero_no_valido',
    falta_el_dni: 'falta_el_dni',
    dni_no_coincide: 'dni_no_coincide',
    falta_el_genero: 'falta_el_genero',
    genero_no_corresponde: 'genero_no_reconocido',
    23505: 'documento_repetido',
  },
  paciente: {
    falta_el_documento: 'falta_el_documento_del_paciente',
    numero_no_valido: 'documento_del_paciente_no_valido',
    falta_el_dni: 'falta_el_dni_del_paciente',
    dni_no_coincide: 'dni_del_paciente_no_coincide',
    falta_el_genero: 'falta_el_genero_del_paciente',
    genero_no_corresponde: 'genero_no_reconocido',
    23505: 'documento_repetido',
  },
  asistente: {
    falta_el_documento: 'falta_el_documento',
    numero_no_valido: 'numero_no_valido',
    falta_el_dni: 'falta_el_dni',
    dni_no_coincide: 'dni_no_coincide',
    falta_el_genero: 'falta_el_genero',
    genero_no_corresponde: 'genero_no_reconocido',
    23505: 'legajo_repetido',
  },
  persona_autorizada: {
    falta_el_documento: 'falta_el_documento',
    numero_no_valido: 'numero_no_valido',
    falta_el_dni: 'falta_el_dni',
    dni_no_coincide: 'dni_no_coincide',
    falta_el_genero: 'falta_el_genero',
    genero_no_corresponde: 'genero_no_reconocido',
    23505: 'documento_repetido',
  },
};

// El error de la base, convertido en el motivo que corresponde a quién era. Lo que no es de la
// identidad sigue como error común, con el texto crudo sólo para el registro del servidor.
export function errorDeLaIdentidad(error, deQuien) {
  const motivos = MOTIVOS_DEL_DOCUMENTO[deQuien];
  const motivo = error.code === '23505'
    ? (/documento/.test(error.message) ? motivos[23505] : null)
    : motivos[error.message];
  return motivo ? new ErrorConMotivo(motivo, error.message) : new Error(error.message);
}

// Los tipos de documento de persona física del país de la Prestadora que llevan dígito verificador,
// en el orden del catálogo. Es lo que se busca y se pone cuando el número llega sin decir de qué
// tipo es, que es lo que pasa con una planilla.
async function tiposFiscalesDelPais(db, prestadoraId) {
  return (await documentosDePersonaFisica(db, prestadoraId)).filter((tipo) => tipo.verifica_modulo_11);
}

async function documentosDePersonaFisica(db, prestadoraId) {
  const { data: prestadora } = await db
    .from('prestadoras')
    .select('pais')
    .eq('id', prestadoraId)
    .single();
  const { data: tipos, error } = await db
    .from('catalogo_documentos_de_identidad')
    .select('codigo, contiene_dni, verifica_modulo_11')
    .eq('pais', prestadora?.pais)
    .eq('clase', 'fisica')
    .eq('activo', true)
    .order('orden');
  if (error) throw new Error(error.message);
  return tipos ?? [];
}

// Lo que se puede saber antes de ir a la base: que el dato está y que el género se entiende. Que el
// número sea válido y que el DNI coincida lo dice la base, que es una sola regla para todos.
function exigirDniYGenero({ contieneDni, dni, genero, deQuien }) {
  const motivos = MOTIVOS_DEL_DOCUMENTO[deQuien];
  const dniLimpio = soloElNumero(dni);
  if (contieneDni && !dniLimpio) throw new ErrorConMotivo(motivos.falta_el_dni, 'Falta el DNI');
  const leido = generoEscrito(genero);
  if (leido.falta) throw new ErrorConMotivo(motivos.falta_el_genero, 'Falta el género');
  if (leido.desconocido) throw new ErrorConMotivo('genero_no_reconocido', 'Género no reconocido');
  return { dni: contieneDni ? dniLimpio : null, genero: leido.codigo };
}

export async function identidadDelAsistente(db, {
  prestadoraId, documento, documento_tipo, documento_numero, documento_pais, dni, genero,
}) {
  const numero = soloElNumero(documento_numero ?? documento);
  if (!numero) throw new ErrorConMotivo('falta_el_documento', 'Falta el documento');

  const tipos = await documentosDePersonaFisica(db, prestadoraId);
  const tipo = documento_tipo
    ? tipos.find((uno) => uno.codigo === documento_tipo)
    : tipos.find((uno) => uno.verifica_modulo_11);

  return {
    // Un tipo que no está en el catálogo del país viaja igual, y la base lo rechaza con su motivo.
    documento_tipo: tipo?.codigo ?? documento_tipo ?? null,
    documento_numero: numero,
    documento_pais: documento_pais || null,
    ...exigirDniYGenero({ contieneDni: Boolean(tipo?.contiene_dni), dni, genero, deQuien: 'asistente' }),
  };
}

// Los datos de una persona, buscada por su documento. Una persona se guarda una sola vez: si ya está
// en Contactos, se usan esos datos tal como están —nombre, apellido y correo quedan los que
// tenía— y lo único que se le suma es el teléfono, si no lo tenía. Si no está, se crea.
//
// Se busca entre los tipos del país que llevan dígito verificador, porque el mismo número puede
// estar cargado como CUIL o como CUIT. Cuál se pone a una persona nueva es el primero de esos tipos
// en el orden del catálogo: qué número se pide en cada país lo dice el catálogo, no el código.
//
// El DNI y el género se piden siempre, también cuando la persona ya existe: una fila que llega sin
// ellos vuelve con su motivo, como cualquier otro dato que falte. Si la persona ya está, el DNI de
// la fila tiene que ser el que ya tiene cargado, que la base ya comparó con su número fiscal.
async function fichaPorDocumento(db, {
  prestadoraId, documento, dni, genero, nombre, apellido, email, telefono, deQuien = 'contratante',
}) {
  const tipos = await tiposFiscalesDelPais(db, prestadoraId);
  const codigos = tipos.map((tipo) => tipo.codigo);
  const identidad = exigirDniYGenero({ contieneDni: Boolean(tipos[0]?.contiene_dni), dni, genero, deQuien });

  if (codigos.length) {
    const { data: existente, error: errorExistente } = await db
      .from('personas')
      .select('id, dni')
      .eq('prestadora_id', prestadoraId)
      .eq('clase', 'fisica')
      .eq('documento_numero', documento)
      .in('documento_tipo', codigos)
      .limit(1)
      .maybeSingle();
    if (errorExistente) throw new Error(errorExistente.message);

    if (existente) {
      if (existente.dni && identidad.dni && existente.dni !== identidad.dni.replace(/^0+/, '')) {
        throw new ErrorConMotivo(MOTIVOS_DEL_DOCUMENTO[deQuien].dni_no_coincide, 'El DNI no coincide');
      }
      if (telefono) await sumarTelefono(db, { prestadoraId, personaId: existente.id, telefono });
      // Quien sólo era Apoderado quedó cargado sin género; acá se completa con el que se pidió.
      const { error: errorGenero } = await db.rpc('completar_genero_de_la_persona', {
        p_persona: existente.id,
        p_genero: identidad.genero,
      });
      if (errorGenero) throw errorDeLaIdentidad(errorGenero, deQuien);
      return { id: existente.id, yaExistia: true };
    }
  }

  const { data: persona, error: errorPersona } = await db
    .from('personas')
    .insert({
      prestadora_id: prestadoraId,
      clase: 'fisica',
      nombre,
      apellido,
      documento_tipo: codigos[0] ?? null,
      documento_numero: documento,
      ...identidad,
      email: email || null,
    })
    .select('id')
    .single();
  if (errorPersona) throw errorDeLaIdentidad(errorPersona, deQuien);

  if (telefono) await sumarTelefono(db, { prestadoraId, personaId: persona.id, telefono });
  return { id: persona.id, yaExistia: false };
}

// Le escribe a una persona lo que la fila trae y ella todavía no tiene. Lo que ya estaba cargado
// no se pisa: sus datos pueden haberse corregido a mano después de la primera importación, y la
// planilla vieja no sabe nada de eso. La ubicación en el mapa va entera o no va.
async function completarFicha(db, { prestadoraId, personaId, datos }) {
  const columnas = Object.keys(datos);
  const { data: ficha, error: errorFicha } = await db
    .from('personas')
    .select(columnas.join(', '))
    .eq('id', personaId)
    .eq('prestadora_id', prestadoraId)
    .single();
  if (errorFicha) throw new Error(errorFicha.message);

  const faltan = {};
  for (const columna of columnas) {
    if (datos[columna] != null && ficha?.[columna] == null) faltan[columna] = datos[columna];
  }
  if (ficha?.lat != null || faltan.lat == null || faltan.lng == null) {
    delete faltan.lat;
    delete faltan.lng;
  }
  if (!Object.keys(faltan).length) return;

  const { error } = await db
    .from('personas')
    .update(faltan)
    .eq('id', personaId)
    .eq('prestadora_id', prestadoraId);
  if (error) throw new Error(error.message);
}

// La Ficha del cliente de esta Prestadora en la que esa persona contrata para ese Paciente, si ya
// existe. Cuenta también la que está esperando conformidad: es la que dejó la importación anterior.
async function clienteQueYaEstaba(db, { prestadoraId, contratanteId, pacientePersonaId }) {
  const { data: pacientes, error: errorPacientes } = await db
    .from('pacientes')
    .select('id, cliente_id')
    .eq('prestadora_id', prestadoraId)
    .eq('persona_id', pacientePersonaId);
  if (errorPacientes) throw new Error(errorPacientes.message);
  const clientes = [...new Set((pacientes ?? []).map((fila) => fila.cliente_id).filter(Boolean))];
  if (!clientes.length) return null;

  const { data: cliente, error: errorCliente } = await db
    .from('clientes')
    .select('id, numero_cliente')
    .eq('prestadora_id', prestadoraId)
    .eq('contratante_persona_id', contratanteId)
    .in('id', clientes)
    .limit(1)
    .maybeSingle();
  if (errorCliente) throw new Error(errorCliente.message);
  if (!cliente) return null;
  // El Paciente de ese Cliente, para quien tenga que colgarle una Prestación.
  const delPaciente = pacientes.find((fila) => fila.cliente_id === cliente.id);
  return { ...cliente, pacienteId: delPaciente?.id ?? null };
}

// Un teléfono más en los datos de la persona, salvo que ya lo tenga escrito igual.
async function sumarTelefono(db, { prestadoraId, personaId, telefono }) {
  const { data: yaEsta, error: errorYaEsta } = await db
    .from('telefonos_de_la_persona')
    .select('id')
    .eq('prestadora_id', prestadoraId)
    .eq('persona_id', personaId)
    .eq('telefono', telefono)
    .limit(1)
    .maybeSingle();
  if (errorYaEsta) throw new Error(errorYaEsta.message);
  if (yaEsta) return;
  const { error } = await db
    .from('telefonos_de_la_persona')
    .insert({ prestadora_id: prestadoraId, persona_id: personaId, telefono });
  if (error) throw new Error(error.message);
}
