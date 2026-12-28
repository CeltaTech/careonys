// Punto único de verdad de QUIÉN PUEDE CUBRIR UN HUECO (regla 12 de CLAUDE.md §7).
// ============================================================================
//
// La pregunta que contesta. Hay una Guardia sin Asistente y alguien de la Prestadora tiene que
// elegir a quién llamar. Este archivo ordena a los Asistentes de la Prestadora de mejor a peor
// para ese hueco puntual, y —esto es lo importante— **dice por qué** cada uno quedó donde
// quedó, motivo por motivo.
//
// Por qué el "por qué" no es un adorno. Un puntaje solo es una caja negra: quien mira la
// pantalla ve "Ana 82, Luis 74" y no tiene forma de saber si eso tiene sentido. Y muchas veces
// no lo tiene, porque hay cosas que el sistema no sabe (que Luis pidió no volver a esa casa,
// que el Cliente se lleva mejor con Ana). Por eso la lista se entrega con los motivos a la
// vista: el puntaje ordena, la persona decide.
//
// Qué NO hace este archivo: no toca la base, no arma texto y no sabe en qué idioma está el
// Panel. Devuelve **claves de traducción más los valores a reemplazar** —
// `{ clave: 'motivo_ocupado', valores: { desde: '08:00', hasta: '16:00' } }`— y la pantalla
// arma la frase con `t.turnos_guardia.cobertura_panel[clave]`. Es la única forma de que el mismo
// cálculo sirva en los tres idiomas (regla 2 de CLAUDE.md §7).
//
// Todas las cuentas de reloj salen de `lib/horarios.js`, nunca de comparar textos de hora a
// mano: el turno de guardia de noche empieza a las 22:00 y termina a las 06:00 del día siguiente, y
// cualquier cuenta que lea esas dos horas literalmente da mal justo en el caso más común.
//
// ----------------------------------------------------------------------------
// La cercanía: cuándo se dice y cuándo se calla
// ----------------------------------------------------------------------------
//
// El Legajo del Asistente guarda su domicilio, así que la distancia hasta la casa del Paciente
// entra como un criterio más. La calcula la base, no este archivo: el domicilio del Asistente
// sólo lo ve quien tiene el permiso de verlo, y la Coordinadora sin ese permiso también tiene que
// poder ordenar la lista por cercanía. La pantalla pide las distancias ya calculadas con
// `cargarDistanciasDeAsistentes` (`lib/distanciasDeAsistentes.js`), redondeadas a cien metros,
// y las pasa en `datos.distancias`. Ninguna coordenada del Asistente llega al navegador.
//
// Pero la distancia se dice **solo cuando los dos puntos existen de verdad**: si a cualquiera de
// los dos le falta la ubicación, la base no devuelve distancia para ese Asistente y este
// archivo no dice nada sobre cercanía, ni a favor ni en contra. Un candidato ordenado por una
// distancia inventada es peor que un candidato sin ese criterio, porque parece confiable.
//
// Y es distancia en línea recta, no tiempo de viaje. Cinco kilómetros del otro lado de un río
// pueden ser una hora de colectivo. Por eso la cercanía suma bastante menos que la continuidad
// y el motivo que se muestra dice los kilómetros, para que quien lee la lista pueda corregir
// con lo que sabe del barrio.
//
// ----------------------------------------------------------------------------
// Un criterio que la gente espera ver y que HOY NO SE PUEDE CALCULAR
// ----------------------------------------------------------------------------
//
// "La autorización de la Obra Social está agotada."
// Ese dato no existe todavía en ningún lado. El Paciente guarda cuál persona de
// Contactos es su obra social, no un cupo de horas autorizadas ni un saldo. Haría falta guardar
// la autorización (período, horas o guardias autorizadas, consumidas) para poder avisarlo.
//
// Mientras eso no exista, este archivo no lo nombra. Cuando exista, es un peso más en `PESOS`
// y una comprobación más abajo — nada del resto cambia.

import {
  inicioDeTurnoGuardia,
  finDeTurnoGuardia,
  horasDeTurnoGuardia,
  seSuperponen,
  horasDeDescansoEntre,
} from './horarios.js';
// Se reexporta más abajo: la cuenta es la misma del lado del backend, así que vive en un archivo
// propio que se copia allá, y quien la importaba de acá la sigue encontrando.
import { ausenciaQueTapa, ultimoDiaDelTurnoGuardia } from './ausenciaQueTapa.js';
import { trabajaEnModalidad } from './modalidades.js';
import { idsDePacientes } from './idsDePacientes.js';

// Los números con los que se ordena la lista viven en `perfilesDeCandidatos.js`, junto con las
// tres formas armadas que puede elegir la Prestadora. Se vuelven a exportar acá para que quien
// los importaba de este archivo los siga encontrando.
export { PESOS, TOPES } from './perfilesDeCandidatos.js';
import { PESOS, TOPES } from './perfilesDeCandidatos.js';

/** Las claves de traducción que devuelve este archivo. Viven en `t.turnos_guardia.cobertura_panel`. */
export const MOTIVO = {
  CONTINUIDAD: 'motivo_continuidad',
  CONTINUIDAD_UNA_VEZ: 'motivo_continuidad_una',
  SIN_CONTINUIDAD: 'motivo_sin_continuidad',
  OCUPADO: 'motivo_ocupado',
  /**
   * Uno solo para las cuatro clases de ausencia que admite la tabla, y el texto que se muestra
   * no nombra ninguna: dice que esa persona no está disponible ese día y nada más. Una licencia
   * por enfermedad es información de salud (CLAUDE.md §6) y no tiene por qué leerse desde una
   * lista de candidatos; el tipo ni siquiera llega hasta este archivo (ver `ausenciaQueTapa`).
   */
  AUSENCIA: 'motivo_ausencia',
  /**
   * Uno por modalidad, en vez de uno solo con la modalidad adentro. La frase la arma la
   * pantalla reemplazando valores a secas, así que un `{modalidad}` le llegaría en crudo
   * —"intermediacion", en minúscula y sin traducir— justo en el motivo que explica por qué
   * alguien no puede tomar el turno de guardia.
   */
  MODALIDAD_DIRECTA: 'motivo_modalidad_directa',
  MODALIDAD_INTERMEDIACION: 'motivo_modalidad_intermediacion',
  /**
   * Lo dijo el propio Asistente desde su aplicación. El texto no inventa un motivo —no se sabe
   * por qué, y no hace falta saberlo— ni sugiere qué hacer: sólo lo pone donde se ve.
   */
  NO_DISPONIBLE: 'motivo_no_disponible',
  DOCUMENTOS_AL_DIA: 'motivo_documentos_al_dia',
  DOCUMENTOS_POR_VENCER: 'motivo_documentos_por_vencer',
  /**
   * Un documento ya vencido el día del turno de guardia. La base rechaza la asignación, salvo que
   * quien asigna tenga permiso para la excepción y escriba el motivo. Por eso no se bloquea: no se
   * propone y va con los que se asignan con advertencia.
   */
  DOCUMENTOS_VENCIDOS: 'motivo_documentos_vencidos',
  CERCA: 'motivo_cerca',
  LEJOS: 'motivo_lejos',
  HORAS: 'motivo_horas',
  HORAS_PASA: 'motivo_horas_pasa',
  DESCANSO: 'motivo_descanso',
  DESCANSO_CORTO: 'motivo_descanso_corto',
  /*
   * Los criterios del Servicio. Los calcula la base (`criterios_de_candidatas`), porque miran
   * datos que la lista no trae: el lugar que acepta cada Asistente, las tareas de los Pacientes,
   * las calificaciones, la asistencia y el valor acordado.
   */
  TAREA_PROHIBIDA: 'motivo_tarea_prohibida',
  LUGAR_NO_ACEPTADO: 'motivo_lugar_no_aceptado',
  TAREAS_NO_INCLUIDAS: 'motivo_tareas_no_incluidas',
  TAREAS_NO_INCLUIDAS_UNA: 'motivo_tareas_no_incluidas_una',
  FALTA_ESPECIALIDAD: 'motivo_falta_especialidad',
  FALTA_ESPECIALIDAD_UNA: 'motivo_falta_especialidad_una',
  CALIFICACION: 'motivo_calificacion',
  CALIFICACION_UNA: 'motivo_calificacion_una',
  FALTAS_SIN_AVISO: 'motivo_faltas_sin_aviso',
  FALTAS_SIN_AVISO_UNA: 'motivo_faltas_sin_aviso_una',
  LLEGADAS_TARDE: 'motivo_llegadas_tarde',
  LLEGADAS_TARDE_UNA: 'motivo_llegadas_tarde_una',
  VALOR_NO_ENCAJA: 'motivo_valor_no_encaja',
};

/** Qué motivo le corresponde a cada modalidad de guardia. */
const MOTIVO_POR_MODALIDAD = {
  directa: MOTIVO.MODALIDAD_DIRECTA,
  intermediacion: MOTIVO.MODALIDAD_INTERMEDIACION,
};

// ============================================================================
// Ayudas chicas
// ============================================================================

/** Las horas se muestran con un decimal como mucho: "7.5 h" sí, "7.4999999 h" no. */
const redondear = (n) => Math.round(n * 10) / 10;

/** `hora_inicio` puede venir como '08:00:00'. En pantalla se muestra 'HH:MM'. */
const hhmm = (h) => (typeof h === 'string' ? h.slice(0, 5) : h);

/**
 * El día de un `Date` en el formato en que lo guarda la base: '2026-08-01'.
 * Se corre por la zona horaria antes de recortar, porque `toISOString` a secas pasa a UTC y en
 * Argentina eso cambia el día para todo lo que pase antes de las 21:00.
 */
const diaDe = (fecha) => {
  const corrida = new Date(fecha.getTime() - fecha.getTimezoneOffset() * 60000);
  return corrida.toISOString().slice(0, 10);
};

/** Suma días a una fecha '2026-08-01' y devuelve otra igual. */
const sumarDiasISO = (fechaISO, dias) => {
  const f = new Date(`${fechaISO}T00:00:00`);
  f.setDate(f.getDate() + dias);
  return diaDe(f);
};

const lista = (x) => (Array.isArray(x) ? x : []);

// ============================================================================
// LAS COMPROBACIONES COMPARTIDAS
//
// Todo lo que sigue está exportado a propósito. `avisosAsignacion.js` contesta una pregunta
// distinta —"¿qué puede salir mal si le doy este turno de guardia a este Asistente?"— pero se apoya en
// exactamente las mismas cuentas: si se pisa con otro turno de guardia, cuánto descansa, cuántas horas
// lleva en la semana, qué documentos vencen. Escribirlas dos veces sería garantizar que algún día
// la lista de candidatos diga una cosa y la advertencia de confirmación diga otra sobre la misma
// persona y el mismo turno de guardia — el error más difícil de encontrar, porque no rompe nada: solo
// hace que nadie vuelva a confiar en la pantalla. Están escritas una sola vez, acá
// (regla 12 de CLAUDE.md §7).
// ============================================================================

/**
 * El único valor de `asistentes.estado` que significa que esa persona sigue trabajando en la
 * Prestadora. La columna admite tres —`activo`, `inactivo` y `cesado`, por la regla
 * `asistentes_estado_check` de la base— y los otros dos son formas de haberse ido: uno con
 * vuelta y el otro sin ella.
 */
export const ESTADO_ACTIVO = 'activo';

/**
 * ¿Sigue en el Padrón? Es lo único que este archivo le pregunta al estado del Asistente, y
 * está escrito una sola vez para que la respuesta no se bifurque (regla 12 de CLAUDE.md §7).
 *
 * Un Asistente con la cuenta desactivada tampoco: no se le ofrece trabajo. La consulta que lo
 * trae tiene que pedir `cuenta_desactivada`; la vista del coordinador ya no lo incluye.
 */
export function estaEnElPadron(asistente) {
  return asistente?.estado === ESTADO_ACTIVO && asistente?.cuenta_desactivada !== true;
}

/**
 * ¿Se puso disponible para que le ofrezcan trabajo?
 *
 * Es otra pregunta que la de arriba y la contesta otra persona: `estado` lo decide la
 * Prestadora, esto lo decide el Asistente desde su aplicación
 * (`asistentes.disponible`). Se lee con `!== false` a propósito: un Asistente
 * cargado antes de que la columna existiera, o traído por una consulta que no la pidió, llega
 * sin el dato, y eso no significa que se haya puesto no disponible.
 */
export function estaDisponible(asistente) {
  return asistente?.disponible !== false;
}

/**
 * Los estados en que el Asistente anotado en un turno de guardia no lo trabaja: se canceló, faltó, o
 * lo cubrió el Coordinador porque no fue. Son los mismos que descarta la base.
 */
export const ESTADOS_QUE_NO_OCUPAN = new Set(['cancelada', 'ausente', 'cubierta_por_el_coordinador']);

/**
 * Los turnos de guardia que ocupan realmente a un Asistente.
 *
 * Se sacan los que no trabaja (`ESTADOS_QUE_NO_OCUPAN`) y el turno de guardia que se está
 * evaluando, para el caso de una reasignación: un turno de guardia nunca se pisa consigo misma.
 */
export function turnosGuardiaDeAsistente(asistenteId, turnos_guardia, excluirTurnoGuardiaId = null) {
  return lista(turnos_guardia).filter(
    (g) =>
      g.asistente_id === asistenteId &&
      !ESTADOS_QUE_NO_OCUPAN.has(g.estado) &&
      (!excluirTurnoGuardiaId || g.id !== excluirTurnoGuardiaId)
  );
}

/**
 * El turno de guardia del Asistente que se pisa con esta, o `null` si no hay ninguna.
 * Nadie puede estar en dos casas a la vez: esto es lo único que bloquea sin discusión.
 */
export function turnoGuardiaQueSePisa(turno_guardia, turnosGuardiaDelAsistente) {
  return lista(turnosGuardiaDelAsistente).find((g) => seSuperponen(g, turno_guardia)) ?? null;
}

// La ausencia registrada que tapa un turno de guardia. Se escribe una sola vez en
// `lib/ausenciaQueTapa.js`, porque el backend hace la misma pregunta al marcar la llegada, y se
// reexporta desde acá porque es una comprobación compartida más, como las de arriba.
export { ausenciaQueTapa };

/**
 * Cuántas horas de descanso le quedan al Asistente alrededor de este turno de guardia, mirando tanto la
 * guardia anterior como la siguiente. Devuelve `null` si no tiene ningún turno de guardia cerca.
 *
 * Se mira para los dos lados porque el descanso corto se puede producir de las dos maneras:
 * porque salió hace poco, o porque entra enseguida después.
 */
export function descansoMasCorto(turno_guardia, turnosGuardiaDelAsistente) {
  let menor = null;
  for (const otra of lista(turnosGuardiaDelAsistente)) {
    if (seSuperponen(otra, turno_guardia)) continue; // eso ya es superposición, no descanso corto
    const horas =
      finDeTurnoGuardia(otra) <= inicioDeTurnoGuardia(turno_guardia)
        ? horasDeDescansoEntre(otra, turno_guardia)
        : horasDeDescansoEntre(turno_guardia, otra);
    if (horas < 0) continue;
    if (menor === null || horas < menor) menor = horas;
  }
  return menor;
}

/**
 * Los dos bordes de la semana a la que pertenece una fecha '2026-08-01'.
 * `desde` incluido, `hasta` excluido.
 */
export function limitesDeSemana(fechaISO, diaInicio = TOPES.dia_inicio_semana) {
  const desde = new Date(`${fechaISO}T00:00:00`);
  const corrimiento = (desde.getDay() - diaInicio + 7) % 7;
  desde.setDate(desde.getDate() - corrimiento);
  const hasta = new Date(desde);
  hasta.setDate(hasta.getDate() + 7);
  return { desde, hasta };
}

/**
 * El tope semanal que le corresponde a este Asistente: el menor entre lo que él acepta trabajar
 * (su Legajo) y el máximo que fija la Prestadora. Si no tiene el suyo cargado, manda el de ella.
 */
export function topeSemanalDe(asistente, topes = TOPES) {
  const propio = Number(asistente?.horas_semanales);
  return Number.isFinite(propio) && propio > 0
    ? Math.min(propio, topes.horas_semanales)
    : topes.horas_semanales;
}

/**
 * Cuántas horas lleva el Asistente en la semana de este turno de guardia, sin contarla y contándola.
 *
 * Un turno de guardia cuenta en la semana en la que **empieza**. La de las 22:00 del domingo que
 * termina el lunes a las 06:00 cuenta entera en la semana del domingo: partirla al medio sería
 * más exacto en teoría y mucho más difícil de entender para quien lee el número.
 */
export function cargaSemanal(turno_guardia, turnosGuardiaDelAsistente, topes = TOPES) {
  const { desde, hasta } = limitesDeSemana(turno_guardia.fecha, topes.dia_inicio_semana);
  let horas = 0;
  for (const g of lista(turnosGuardiaDelAsistente)) {
    const inicio = inicioDeTurnoGuardia(g);
    if (inicio >= desde && inicio < hasta) horas += horasDeTurnoGuardia(g);
  }
  return { sinEsta: horas, conEsta: horas + horasDeTurnoGuardia(turno_guardia) };
}

/**
 * El documento del Asistente que vence primero, o `null`. Los que no tienen fecha de vencimiento no
 * cuentan: no se sabe si vencen, y suponer que sí sería inventar.
 */
export function documentoQueVencePrimero(asistenteId, documentos) {
  const conFecha = lista(documentos).filter(
    (d) => d.asistente_id === asistenteId && d.fecha_vencimiento
  );
  if (!conFecha.length) return null;
  return conFecha.reduce((mejor, d) =>
    d.fecha_vencimiento < mejor.fecha_vencimiento ? d : mejor
  );
}

/** La lista de nombres de un Asistente en un `Map` u objeto, o una lista vacía si no está. */
function nombresDe(porAsistente, asistenteId) {
  if (!porAsistente) return [];
  return lista(porAsistente instanceof Map ? porAsistente.get(asistenteId) : porAsistente[asistenteId]);
}

/**
 * La clave de un grupo de Pacientes: los mismos Pacientes en cualquier orden dan la misma clave.
 * Con ella se busca la cuenta de continuidad que hizo la base para ese grupo.
 */
export function claveDePacientes(pacienteIds) {
  return [...new Set((pacienteIds ?? []).filter(Boolean))].sort().join(',');
}

/**
 * Cuántas veces este Asistente ya atendió a esta gente.
 *
 * "Ya atendió" significa que el turno de guardia empezó antes de ahora y no se canceló ni quedó como
 * ausencia. Un turno de guardia futuro ya asignada no es continuidad todavía: es una intención.
 *
 * Recibe la lista de Pacientes del hueco, no uno solo, y cuenta el turno de guardia si el Asistente ya
 * atendió a **alguno** de ellos: quien viene atendiendo hace meses a la señora de la casa no
 * es un desconocido porque ahora el turno incluya también al marido. Contar por un solo
 * Paciente le borraba toda la historia y lo mandaba al fondo de la lista de candidatos.
 *
 * La cuenta completa la hace la base: `continuidad` es lo que devolvió
 * `asistentes_que_atendieron_a_pacientes` para cada grupo de Pacientes (clave de
 * `claveDePacientes` → Asistente → cantidad). Sin ella se cuentan los turnos de guardia recibidos.
 */
export function vecesQueAtendio(asistenteId, pacienteIds, turnos_guardia, ahora, continuidad = null) {
  if (continuidad) return continuidad.get(claveDePacientes(pacienteIds))?.get(asistenteId) ?? 0;
  const buscados = new Set((pacienteIds ?? []).filter(Boolean));
  if (buscados.size === 0) return 0;
  return lista(turnos_guardia).filter(
    (g) =>
      g.asistente_id === asistenteId &&
      idsDePacientes(g).some((id) => buscados.has(id)) &&
      !ESTADOS_QUE_NO_OCUPAN.has(g.estado) &&
      inicioDeTurnoGuardia(g) < ahora
  ).length;
}

/**
 * A cuántos kilómetros vive el Asistente del Paciente más cercano de este turno de guardia, o `null`.
 *
 * `distancias` es lo que devolvió `cargarDistanciasDeAsistentes`: un objeto de id de Asistente →
 * metros, ya calculado por la base contra el Paciente más cercano del hueco. Con varios Pacientes
 * la base toma **el más cercano**, que es lo único que se puede afirmar: el Asistente viaja hasta
 * esa casa y las demás le quedan a un paso.
 *
 * Devuelve `null` —y no un número grande, ni un cero— cuando ese Asistente no tiene distancia:
 * le falta el domicilio ubicado en el mapa, o a ninguno de los Pacientes del turno de guardia. Quien
 * llama tiene que callarse en ese caso. Una distancia inventada es peor que ninguna distancia,
 * porque parece confiable y nadie la vuelve a revisar.
 *
 * Es distancia en línea recta, no tiempo de viaje.
 */
export function kmHastaElPaciente(asistenteId, distancias) {
  if (!asistenteId || !distancias) return null;
  const valor = distancias[asistenteId];
  if (valor === null || valor === undefined || valor === '') return null;
  const metros = Number(valor);
  if (!Number.isFinite(metros) || metros < 0) return null;
  return metros / 1000;
}

// ============================================================================
// La lista de candidatos
// ============================================================================

/**
 * Ordena a los Asistentes de la Prestadora de mejor a peor para cubrir un hueco.
 *
 * @param hueco     la fila de `turnos_guardia` sin Asistente que hay que tapar.
 * @param datos     lo que la pantalla ya cargó:
 *                    asistentes     → el Padrón de la Prestadora, entero. Quién sigue estando
 *                                     se decide acá adentro, no en la consulta de la pantalla
 *                                     (ver `estaEnElPadron` y el porqué unas líneas más abajo)
 *                    guardias       → todas las del rango, para ver ocupación y carga semanal
 *                    ausencias      → filas de `ausencias` que se pisan con el rango cargado,
 *                                     con `asistente_id`, `fecha_inicio` y `fecha_fin` y nada
 *                                     más: el tipo de ausencia no viaja (CLAUDE.md §6). Si no
 *                                     vienen, nadie se bloquea por ausencia
 *                    documentos     → filas de `documentos_asistente`
 *                    documentosQueBloquean → id de Asistente → nombres de los documentos por los que
 *                                     la base rechaza la asignación: vencidos, sin cargar, en
 *                                     revisión u observados. `Map` u objeto. Si no viene, se miran
 *                                     sólo los vencimientos de `documentos`
 *                    distancias     → id de Asistente → metros hasta el Paciente más cercano
 *                                     del hueco, como lo devuelve `cargarDistanciasDeAsistentes`.
 *                                     Si no vienen, no se dice nada de la cercanía; ningún otro
 *                                     criterio cambia.
 *                    ahora          → Date
 * @param opciones  `{ pesos, topes }` — todos opcionales, todos para pisar
 *                  los valores de arriba sin tocar este archivo.
 *
 * @returns array ordenado de mejor a peor. Cada elemento:
 *   { asistente, puntaje, aFavor: [{clave, valores}], enContra: [...], bloqueado, desaconsejado }
 *
 * Los bloqueados y los desaconsejados **también vienen en la lista**, al final y con su motivo a
 * la vista. Sacarlos haría que quien mira se pregunte por qué falta fulano y no encuentre
 * respuesta en ningún lado; verlo al fondo con "ese día ya tiene un turno de guardia de 08:00 a 16:00"
 * cierra la pregunta.
 *
 * `bloqueado` es el no de la base y no se puede pasar por arriba; `desaconsejado` es el no de la
 * lista y sí. La diferencia está explicada adentro de `evaluarAsistente`.
 */
export function candidatosParaTurnoGuardia(hueco, datos = {}, opciones = {}) {
  if (!hueco) return [];

  const pesos = { ...PESOS, ...(opciones.pesos ?? {}) };
  const topes = { ...TOPES, ...(opciones.topes ?? {}) };
  const ahora = datos.ahora ?? new Date();

  /* Quien ya no trabaja en la Prestadora se va de la lista.
     ------------------------------------------------------------------------------------------
     POR QUÉ EL FILTRO VIVE ACÁ Y NO EN LA CONSULTA DE LA PANTALLA. La pantalla que abre el panel
     de cobertura pide el Padrón una sola vez y lo usa para tres cosas distintas: poner el
     nombre del Asistente en cada turno de guardia ya asignada de la grilla, llenar los desplegables de
     reasignación, y alimentar esta lista. Filtrar en esa consulta arreglaría esta lista y
     rompería la primera: un turno de guardia de la semana pasada que cubrió alguien que después fue
     cesado se quedaría sin nombre, con un guión donde antes había una persona.
     Y sobre todo, la pregunta "¿a quién se puede proponer para un hueco?" es de este archivo,
     que es el punto único de verdad (regla 12 de CLAUDE.md §7). Dejarla escrita en cada consulta
     que arme una lista de candidatos es garantizar que la próxima pantalla se la olvide.

     POR QUÉ SE VAN Y NO QUEDAN AL FONDO CON SU MOTIVO, que es lo que hace todo el resto de este
     archivo. La diferencia es real: los bloqueados de más abajo son gente del Padrón que no
     puede tomar Este turno de guardia, y verlos ahí cierra la pregunta "¿por qué no aparece fulana?".
     Quien ya no trabaja en la Prestadora no es un candidato bloqueado: no es un candidato.
     Arrastrarlo por el fondo de todos los huecos, para siempre, sería ruido. */
  const asistentes = lista(datos.asistentes).filter(estaEnElPadron);
  const turnos_guardia = lista(datos.turnos_guardia);
  const ausencias = lista(datos.ausencias);
  const documentos = lista(datos.documentos);

  const distancias = datos.distancias ?? null;
  const continuidad = datos.continuidad ?? null;
  const criterios = datos.criterios ?? null;
  const documentosQueBloquean = datos.documentosQueBloquean ?? null;

  const evaluados = asistentes.map((asistente) =>
    evaluarAsistente(asistente, {
      hueco,
      turnos_guardia,
      ausencias,
      documentos,
      documentosQueBloquean,
      distancias,
      continuidad,
      criterios,
      ahora,
      pesos,
      topes,
    })
  );

  // Tres grupos, en este orden: los que se proponen, los desaconsejados —que se pueden asignar
  // con advertencia— y al final los bloqueados, que la base no deja. Dentro de cada grupo, por puntaje. El
  // desempate por nombre es para que la lista no baile entre dos recargas cuando dos Asistentes
  // empatan: una lista que se reordena sola es una lista en la que no se confía.
  const grupo = (c) => (c.bloqueado ? 2 : c.desaconsejado ? 1 : 0);
  return evaluados.sort((a, b) => {
    if (grupo(a) !== grupo(b)) return grupo(a) - grupo(b);
    if (b.puntaje !== a.puntaje) return b.puntaje - a.puntaje;
    return String(a.asistente?.nombre ?? '').localeCompare(String(b.asistente?.nombre ?? ''));
  });
}

/**
 * El motivo por el que un Asistente no puede tomar trabajo de esa modalidad, o `null` si puede o si
 * no se sabe la modalidad.
 */
export function motivoPorModalidad(asistente, modalidad) {
  const motivo = MOTIVO_POR_MODALIDAD[modalidad];
  return motivo && !trabajaEnModalidad(asistente, modalidad) ? motivo : null;
}

/** Todo lo que se mira de un solo Asistente. Devuelve el elemento de la lista, sin ordenar. */
function evaluarAsistente(asistente, ctx) {
  const { hueco, turnos_guardia, documentos, ahora, pesos, topes } = ctx;

  const aFavor = [];
  const enContra = [];
  let puntaje = 0;
  /* Las dos clases de «no» y por qué no son la misma.
     ------------------------------------------------------------------------------------------
     `bloqueado` es el no de la BASE: la modalidad de trabajo la hace cumplir un
     disparador, así que la asignación falla igual, se apriete lo que se apriete. Mostrar un botón
     encendido ahí sería mandar a alguien contra una pared.

     `desaconsejado` es el no de ESTA PANTALLA, sobre hechos en los que quien coordina puede saber
     algo que el sistema no sabe. Que se pise con otro turno de guardia y que haya una ausencia
     registrada, la base los acepta sin decir nada: la licencia pudo cortarse antes, los dos turnos
     pueden estar permutándose. Un documento que no está en regla, la base lo rechaza, salvo que
     quien asigna un turno tenga permiso para la excepción y escriba el motivo; un turno fijo no
     admite esa excepción. Ahí la lista propone que no, y quien decide sigue siendo la persona: el botón queda encendido, con el motivo
     delante y dejando constancia de lo que pasó por arriba.

     Los dos van al fondo de la lista con su motivo a la vista, y los dos restan lo mismo. Lo
     único que cambia entre uno y otro es si se puede apretar el botón. */
  let bloqueado = false;
  let desaconsejado = false;

  const suma = (destino, clave, valores, peso) => {
    destino.push(valores ? { clave, valores } : { clave, valores: {} });
    puntaje += peso;
  };

  const propias = turnosGuardiaDeAsistente(asistente.id, turnos_guardia, hueco.id);

  // El último día que ocupa el turno de guardia. La de noche arranca a las 22:00 y termina a las 06:00
  // del día siguiente, así que "el día del turno de guardia" en realidad son dos, y las dos
  // comprobaciones que miran el almanaque —la ausencia y los documentos— tienen que llegar hasta
  // el final y no quedarse en el comienzo. Es el mismo día que mira la base.
  const ultimoDia = ultimoDiaDelTurnoGuardia(hueco);

  // --- 1. Continuidad. El criterio que más pesa: para el Paciente y su Cliente, que venga
  //        alguien conocido vale más que cualquier comodidad de la agenda.
  const veces = vecesQueAtendio(asistente.id, idsDePacientes(hueco), turnos_guardia, ahora, ctx.continuidad);
  if (veces > 0) {
    const puntos = Math.min(veces * pesos.continuidad_por_vez, pesos.continuidad_maxima);
    suma(aFavor, veces === 1 ? MOTIVO.CONTINUIDAD_UNA_VEZ : MOTIVO.CONTINUIDAD, { n: veces }, puntos);
  } else {
    suma(enContra, MOTIVO.SIN_CONTINUIDAD, null, pesos.sin_continuidad);
  }

  // --- 2. ¿Está libre a esa hora? Nadie puede estar en dos casas a la vez, así que esta persona
  //        no se propone. Pero no es un bloqueo de la base: la base acepta la asignación sin
  //        decir nada, y quien coordina puede saber que esos dos turnos de guardia se están permutando.
  //        Por eso va a `desaconsejado` y no a `bloqueado` (ver la diferencia más arriba).
  const choque = turnoGuardiaQueSePisa(hueco, propias);
  if (choque) {
    desaconsejado = true;
    suma(
      enContra,
      MOTIVO.OCUPADO,
      { desde: hhmm(choque.hora_inicio), hasta: hhmm(choque.hora_fin) },
      pesos.ocupado
    );
  } else {
    puntaje += pesos.libre;
  }

  // --- 2 bis. La modalidad de trabajo. Bloquea, porque la base rechaza la asignación
  //        sin excepción: en prestación directa la Prestadora dirige el trabajo y en Match el
  //        Asistente elige qué toma (CLAUDE.md §3). Quien no trabaja en la modalidad de esta
  //        guardia no es que esté peor puesto que otro: es que ese turno de guardia no es para él.
  //
  //        La regla la hace cumplir la base, en las tres puertas. Acá se la anticipa para que
  //        el motivo se vea antes de elegir a esa persona (`lib/modalidades.js`).
  const motivoDeModalidad = motivoPorModalidad(asistente, hueco.canal_modalidad);
  if (motivoDeModalidad) {
    bloqueado = true;
    suma(enContra, motivoDeModalidad, null, pesos.modalidad_distinta);
  }

  // --- 2 ter. Ausencias registradas. Pesa igual que estar ocupado, y por el mismo motivo: quien
  //        tiene una ausencia que cubre esa fecha no está ese día, y eso no se arregla con un
  //        descuento de puntaje. Tampoco lo hace cumplir la base, así que es de la misma clase
  //        que el choque de horarios: se desaconseja, no se bloquea.
  //
  //        Sin esta comprobación, quien está de licencia no solo aparece: aparece **arriba**,
  //        porque no tiene ningún turno de guardia encima y se lleva los puntos de "ese día lo tiene
  //        libre".
  //
  //        El motivo que se muestra no dice de qué ausencia se trata, y el tipo ni siquiera
  //        llega hasta acá: la razón está escrita en `ausenciaQueTapa` (CLAUDE.md §6).
  if (ausenciaQueTapa(asistente.id, ctx.ausencias, hueco.fecha, ultimoDia)) {
    desaconsejado = true;
    suma(enContra, MOTIVO.AUSENCIA, null, pesos.ausencia);
  }

  // --- 2 quater. El interruptor que mueve el propio Asistente. Resta como un bloqueo y **no
  //        bloquea**: se va al fondo de los que sí se pueden proponer, con el motivo a la vista.
  //
  //        La diferencia con la ausencia, que está tres renglones más arriba y se parece mucho,
  //        es quién lo dijo y qué significa. Una ausencia registrada es un hecho de la agenda:
  //        ese día esa persona no está. Esto es una preferencia que puso ella misma y que puede
  //        estar vieja, o haber cambiado en una conversación de ayer. Quien mira esta lista
  //        puede saber eso; la lista no. Por eso acá se muestra y no se decide.
  //
  //        Donde no hay nadie mirando sí se respeta sin preguntar: la convocatoria automática de
  //        reemplazos no le escribe (`backend/src/utils/convocatoriaDeRelevo.js`).
  if (!estaDisponible(asistente)) {
    suma(enContra, MOTIVO.NO_DISPONIBLE, null, pesos.no_disponible);
  }

  // --- 4. Documentación. Lo que la base rechaza (`documentosQueBloquean`) no se propone. Si sólo
  //        falta cargarlo, está en revisión u observado, no hay motivo escrito que lo diga, y
  //        nunca se anota como «al día» ni con una fecha que no tiene. Si el Asistente no tiene ningún documento con vencimiento cargado no se
  //        dice nada: "documentos al día" sería mentira, porque lo que pasa es que no hay documentos
  //        cargados, y no hay clave de traducción para esa tercera situación.
  const documento = documentoQueVencePrimero(asistente.id, documentos);
  const rechazadoPorDocumentos = nombresDe(ctx.documentosQueBloquean, asistente.id).length > 0;
  if (rechazadoPorDocumentos) desaconsejado = true;
  const hoy = diaDe(ahora);
  const diaQueSeMira = ultimoDia > hoy ? ultimoDia : hoy;
  const vencido = Boolean(documento) && documento.fecha_vencimiento < diaQueSeMira;
  const porVencer = Boolean(documento) && !vencido
    && documento.fecha_vencimiento <= sumarDiasISO(hueco.fecha, topes.dias_aviso_vencimiento);
  if (rechazadoPorDocumentos && !vencido && !porVencer) {
    puntaje += pesos.documentos_por_vencer;
  } else if (documento) {
    if (vencido) {
      desaconsejado = true;
      suma(enContra, MOTIVO.DOCUMENTOS_VENCIDOS, { fecha: documento.fecha_vencimiento }, pesos.documentos_por_vencer);
    } else if (porVencer) {
      suma(enContra, MOTIVO.DOCUMENTOS_POR_VENCER, { fecha: documento.fecha_vencimiento }, pesos.documentos_por_vencer);
    } else {
      suma(aFavor, MOTIVO.DOCUMENTOS_AL_DIA, null, pesos.documentos_al_dia);
    }
  }

  // --- 5. Horas de la semana. Pasarse del tope no bloquea: la Prestadora puede decidir pagarlo,
  //        y un turno de guardia sin cubrir es peor que una hora extra. Solo tiene que verse.
  const tope = topeSemanalDe(asistente, topes);
  const carga = cargaSemanal(hueco, propias, topes);
  if (carga.conEsta > tope) {
    suma(enContra, MOTIVO.HORAS_PASA, { tope: redondear(tope) }, pesos.horas_pasa_el_tope);
  } else if (carga.sinEsta >= tope * topes.proporcion_horas_para_avisar) {
    // Resta proporcional: cuanto más cerca del tope, más resta. No es lo mismo estar al 76 %
    // que al 99 %, y un castigo fijo trataría esos dos casos igual.
    const cercania = Math.min(carga.conEsta / tope, 1);
    suma(
      enContra,
      MOTIVO.HORAS,
      { horas: redondear(carga.sinEsta), tope: redondear(tope) },
      pesos.horas_cerca_del_tope * cercania
    );
  }

  // --- 6. Descanso entre guardias. Tampoco bloquea, por el mismo motivo que las horas.
  const descanso = descansoMasCorto(hueco, propias);
  if (descanso !== null) {
    if (descanso < topes.horas_descanso_minimo) {
      suma(enContra, MOTIVO.DESCANSO_CORTO, { horas: redondear(descanso) }, pesos.descanso_corto);
    } else if (descanso <= topes.horas_descanso_a_mencionar) {
      suma(aFavor, MOTIVO.DESCANSO, { horas: redondear(descanso) }, pesos.descanso_ok);
    }
  }

  // --- 7. Cercanía. No bloquea nunca: hay gente que viaja una hora todos los días y lo tiene
  //        resuelto. Y se calla cuando falta cualquiera de los dos domicilios en el mapa. El
  //        motivo muestra los kilómetros para que quien lee la lista pueda
  //        corregir con lo que sabe del barrio: son en línea recta, no de viaje.
  const km = kmHastaElPaciente(asistente?.id, ctx.distancias);
  if (km !== null) {
    if (km <= topes.km_cerca) {
      suma(aFavor, MOTIVO.CERCA, { km: redondear(km) }, pesos.cerca);
    } else if (km >= topes.km_lejos) {
      suma(enContra, MOTIVO.LEJOS, { km: redondear(km) }, pesos.lejos);
    }
    // Entre un borde y el otro no se dice nada: a doce kilómetros no hay nada que opinar.
  }

  // --- 8. Los criterios del Servicio, que contesta la base. Si la base no contestó —error o sin
  //        permiso— no hay fila, y estos criterios no opinan: el resto de la cuenta sigue igual.
  const delServicio = evaluarCriteriosDelServicio(
    criteriosDelAsistente(ctx.criterios, hueco.servicio_id, asistente.id),
    pesos,
    topes
  );
  aFavor.push(...delServicio.aFavor);
  enContra.push(...delServicio.enContra);
  puntaje += delServicio.puntaje;
  if (delServicio.bloqueado) bloqueado = true;

  return {
    asistente,
    puntaje: Math.round(puntaje),
    aFavor,
    enContra,
    bloqueado,
    desaconsejado,
  };
}

/**
 * La fila que contestó la base para un Asistente en un Servicio, o `null` si no hay.
 *
 * @param criterios  `Map` de Servicio → `Map` de Asistente → fila de `criterios_de_candidatas`.
 */
export function criteriosDelAsistente(criterios, servicioId, asistenteId) {
  if (!(criterios instanceof Map) || !servicioId || !asistenteId) return null;
  const delServicio = criterios.get(servicioId);
  return delServicio instanceof Map ? delServicio.get(asistenteId) ?? null : null;
}

/** Un conteo que llega de la base. Vacío o ilegible cuenta como cero. */
function conteo(x) {
  const n = Number(x);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Lo que dicen los criterios del Servicio de un Asistente. Un valor vacío no suma ni resta.
 *
 * - Una tarea prohibida para su tipo bloquea: la base rechaza la asignación.
 * - Que no acepte el lugar resta.
 * - Las tareas fuera de su tipo, la especialidad que falta y el valor que no encaja son
 *   advertencias: se muestran y no mueven el orden.
 * - Las calificaciones suman por estrella del promedio; las faltas sin aviso y las llegadas tarde
 *   restan por cada una.
 *
 * @param fila  una fila de `criterios_de_candidatas`, o `null`.
 * @returns {{ aFavor: object[], enContra: object[], puntaje: number, bloqueado: boolean }}
 */
export function evaluarCriteriosDelServicio(fila, pesos = PESOS, topes = TOPES) {
  const resultado = { aFavor: [], enContra: [], puntaje: 0, bloqueado: false };
  if (!fila) return resultado;
  const p = { ...PESOS, ...(pesos ?? {}) };
  const meses = (topes ?? TOPES).meses_de_antecedentes ?? TOPES.meses_de_antecedentes;
  const suma = (destino, clave, valores, peso) => {
    destino.push({ clave, valores: valores ?? {} });
    resultado.puntaje += peso;
  };

  if (fila.tarea_prohibida === true) {
    resultado.bloqueado = true;
    suma(resultado.enContra, MOTIVO.TAREA_PROHIBIDA, null, p.tarea_prohibida);
  }
  if (fila.acepta_lugar === false) {
    suma(resultado.enContra, MOTIVO.LUGAR_NO_ACEPTADO, null, p.lugar_no_aceptado);
  }
  const noIncluidas = conteo(fila.tareas_no_incluidas);
  if (noIncluidas > 0) suma(resultado.enContra, noIncluidas === 1 ? MOTIVO.TAREAS_NO_INCLUIDAS_UNA : MOTIVO.TAREAS_NO_INCLUIDAS, { n: noIncluidas }, 0);
  const sinEspecialidad = conteo(fila.falta_especialidad);
  if (sinEspecialidad > 0) suma(resultado.enContra, sinEspecialidad === 1 ? MOTIVO.FALTA_ESPECIALIDAD_UNA : MOTIVO.FALTA_ESPECIALIDAD, { n: sinEspecialidad }, 0);
  if (fila.encaja_valor === false) suma(resultado.enContra, MOTIVO.VALOR_NO_ENCAJA, null, 0);

  const promedio = fila.promedio_estrellas === null || fila.promedio_estrellas === undefined ? NaN : Number(fila.promedio_estrellas);
  const calificaciones = conteo(fila.cantidad_calificaciones);
  if (Number.isFinite(promedio) && calificaciones > 0) {
    const estrellas = Math.round(promedio * 10) / 10;
    suma(resultado.aFavor, calificaciones === 1 ? MOTIVO.CALIFICACION_UNA : MOTIVO.CALIFICACION, { estrellas, n: calificaciones, meses }, promedio * p.calificacion_por_estrella);
  }
  const faltas = conteo(fila.faltas_sin_aviso);
  if (faltas > 0) suma(resultado.enContra, faltas === 1 ? MOTIVO.FALTAS_SIN_AVISO_UNA : MOTIVO.FALTAS_SIN_AVISO, { n: faltas, meses }, faltas * p.falta_sin_aviso);
  const tarde = conteo(fila.llegadas_tarde);
  if (tarde > 0) suma(resultado.enContra, tarde === 1 ? MOTIVO.LLEGADAS_TARDE_UNA : MOTIVO.LLEGADAS_TARDE, { n: tarde, meses }, tarde * p.llegada_tarde);

  return resultado;
}
