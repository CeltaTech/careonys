// A quién proponer para uno o varios turnos de guardia, y qué advertencias lleva cada nombre.
//
// Las cuentas no están acá: las hacen `candidatos.js` (el orden y los motivos) y
// `avisosAsignacion.js` (qué puede salir mal al asignar). Este archivo sólo junta lo que esas dos
// contestan para la lista que se elige, y no toca la base: lo que necesita lo trae
// `hooks/useSugerenciasDeAsistentes.js`. Así el orden de la lista se prueba sin base.

import {
  candidatosParaTurnoGuardia,
  criteriosDelAsistente,
  estaEnElPadron,
  evaluarCriteriosDelServicio,
  limitesDeSemana,
  MOTIVO,
  motivoPorModalidad,
  PESOS,
  TOPES,
} from './candidatos';
import { advertenciasDeAsignacion } from './avisosAsignacion';
import { ultimoDiaDelTurnoGuardia } from './ausenciaQueTapa';
import { hoyISO } from './horarios';
import { MODALIDAD } from './modalidades';
import { idsDePacientes } from './pacientesDeTurnoGuardia';
import { comparable } from './textoComparable';

const lista = (x) => (Array.isArray(x) ? x : []);

/**
 * Lo que dice un motivo en contra que no es una advertencia. Que nunca haya atendido a este
 * Paciente le resta puntos en el orden, pero no es un problema de asignarle el turno de guardia: si
 * se mostrara como advertencia, la tendría casi todo el Padrón y ninguna se leería.
 */
const NO_ES_ADVERTENCIA = new Set([MOTIVO.SIN_CONTINUIDAD]);

/** El grupo de un candidato: 0 se propone, 1 se puede asignar con advertencia, 2 la base no deja. */
export function grupoDe(candidato) {
  if (candidato?.bloqueado) return 2;
  if (candidato?.desaconsejado) return 1;
  return 0;
}

/**
 * El mismo orden que `candidatosParaTurnoGuardia`: primero el grupo, después el puntaje y, si
 * empatan, el nombre, para que la lista no cambie de orden entre dos recargas.
 */
export function ordenarCandidatos(candidatos) {
  return [...lista(candidatos)].sort((a, b) => {
    if (grupoDe(a) !== grupoDe(b)) return grupoDe(a) - grupoDe(b);
    if ((b.puntaje ?? 0) !== (a.puntaje ?? 0)) return (b.puntaje ?? 0) - (a.puntaje ?? 0);
    return String(a.asistente?.nombre ?? '').localeCompare(String(b.asistente?.nombre ?? ''));
  });
}

/** Una sola vez cada clave: la primera que aparece trae sus valores. */
function sinRepetir(motivos) {
  const vistas = new Set();
  return lista(motivos).filter((m) => {
    if (!m?.clave || vistas.has(m.clave)) return false;
    vistas.add(m.clave);
    return true;
  });
}

/**
 * Junta las listas de candidatos de varios turnos de guardia en una sola.
 *
 * Pasa cuando un mismo Asistente se elige para cubrir varios turnos de una vez, como la ausencia
 * de otro. Cada uno queda con la suma de sus puntajes, con todas sus advertencias sin repetir, y en
 * el peor grupo que tuvo en cualquiera de esos turnos: si se pisa con uno solo, ya no se propone
 * para todos.
 */
export function combinarCandidatos(listasPorTurnoGuardia) {
  const porAsistente = new Map();
  for (const candidatos of lista(listasPorTurnoGuardia)) {
    for (const c of lista(candidatos)) {
      const id = c?.asistente?.id;
      if (!id) continue;
      const previo = porAsistente.get(id);
      if (!previo) {
        porAsistente.set(id, { ...c, aFavor: [...lista(c.aFavor)], enContra: [...lista(c.enContra)] });
        continue;
      }
      previo.puntaje = (previo.puntaje ?? 0) + (c.puntaje ?? 0);
      previo.aFavor.push(...lista(c.aFavor));
      previo.enContra.push(...lista(c.enContra));
      previo.bloqueado = previo.bloqueado || Boolean(c.bloqueado);
      previo.desaconsejado = previo.desaconsejado || Boolean(c.desaconsejado);
    }
  }
  return ordenarCandidatos(
    [...porAsistente.values()].map((c) => ({ ...c, aFavor: sinRepetir(c.aFavor), enContra: sinRepetir(c.enContra) }))
  );
}

/** Las advertencias de un candidato que se muestran al lado de su nombre. */
export function etiquetasDe(candidato) {
  return sinRepetir(candidato?.enContra).filter((m) => !NO_ES_ADVERTENCIA.has(m.clave));
}

/**
 * El día en que la base mira los documentos al asignar: el último del turno de guardia. En un turno
 * fijo (`es_serie`), el mayor entre hoy y el día desde el que rige.
 */
export function diaDeLosDocumentos(hueco, hoy = hoyISO()) {
  if (hueco.es_serie) return hueco.fecha > hoy ? hueco.fecha : hoy;
  return ultimoDiaDelTurnoGuardia(hueco);
}

/** El Paciente con el que la base mira los documentos: el del turno de guardia o el primero. */
export function pacienteDeLosDocumentos(hueco) {
  return hueco.paciente_id ?? idsDePacientes(hueco)[0] ?? null;
}

/** Los turnos de guardia con la misma clave exigen los mismos documentos. */
export function claveDeDocumentos(hueco) {
  return [diaDeLosDocumentos(hueco), pacienteDeLosDocumentos(hueco) ?? '', hueco.servicio_id ?? ''].join('|');
}

/** Los datos de un turno de guardia: los de todos, con los documentos que la base exige para él. */
function datosPara(hueco, datos) {
  if (!datos.documentosQueBloqueanPorHueco) return datos;
  return { ...datos, documentosQueBloquean: datos.documentosQueBloqueanPorHueco.get(claveDeDocumentos(hueco)) };
}

/**
 * La lista ordenada para elegir a quién asignar uno o varios turnos de guardia.
 *
 * Sin ningún turno de guardia que mirar —por ejemplo, el equipo de un Servicio que todavía no
 * tiene turnos de guardia ni cronograma, o un turno fijo que no tiene días pendientes— la agenda no
 * opina, y el Padrón se ordena con los criterios del Servicio (`datos.servicio_id`): lugar, tareas,
 * Especialidades, antecedentes y valor acordado. Sin Servicio, o si la base no los contestó, queda
 * por nombre.
 *
 * @param huecos    los turnos de guardia que se van a asignar, cada uno con `fecha`, `hora_inicio`,
 *                  `hora_fin` y, si los tiene, `id`, sus Pacientes y `canal_modalidad`.
 * @param datos     lo mismo que recibe `candidatosParaTurnoGuardia`. Además,
 *                  `documentosQueBloqueanPorHueco` (`claveDeDocumentos` → Asistente → nombres) y, para
 *                  cuando no hay turnos de guardia que mirar, `canal_modalidad`.
 * @param opciones  `{ pesos, topes, excluir }`. `excluir` son ids de Asistente que no se ofrecen.
 */
export function sugerenciasPara(huecos, datos = {}, opciones = {}) {
  const excluir = new Set(lista(opciones.excluir).filter(Boolean));
  const turnos = lista(huecos).filter((h) => h?.fecha && h?.hora_inicio && h?.hora_fin);

  const candidatos = turnos.length
    ? combinarCandidatos(
        turnos.map((h) => candidatosParaTurnoGuardia(h, datosPara(h, datos), { pesos: opciones.pesos, topes: opciones.topes }))
      )
    : ordenarCandidatos(
        lista(datos.asistentes)
          .filter(estaEnElPadron)
          .map((asistente) => candidatoSinTurnos(asistente, datos, opciones))
      );

  return candidatos.filter((c) => !excluir.has(c.asistente?.id));
}

/**
 * Los turnos del cronograma de guardias que nadie cubre, como huecos para ordenar la lista.
 *
 * La base (`turnos_sin_cubrir`) devuelve una fila por Paciente y por tramo sin cubrir. Los tramos
 * con el mismo horario son una sola guardia de la casa, así que se juntan en un hueco con todos sus
 * Pacientes. No llevan id: todavía no son turnos de guardia. La modalidad es la directa, que es
 * con la que la base crea los turnos de guardia y los turnos fijos.
 *
 * @param filas       lo que devolvió `turnos_sin_cubrir`.
 * @param servicioId  el Servicio de esas filas.
 */
export function huecosDeTurnosSinCubrir(filas, servicioId = null) {
  const porHorario = new Map();
  for (const f of lista(filas)) {
    if (!f?.fecha || !f?.hora_inicio || !f?.hora_fin) continue;
    const dias = Number(f.dias_hasta_el_fin) || 0;
    const clave = [f.fecha, f.hora_inicio, f.hora_fin, dias].join('|');
    if (!porHorario.has(clave)) {
      porHorario.set(clave, {
        id: null,
        servicio_id: servicioId,
        fecha: f.fecha,
        hora_inicio: f.hora_inicio,
        hora_fin: f.hora_fin,
        dias_hasta_el_fin: dias,
        canal_modalidad: MODALIDAD.DIRECTA,
        paciente_ids: new Set(),
      });
    }
    if (f.paciente_id) porHorario.get(clave).paciente_ids.add(f.paciente_id);
  }
  return [...porHorario.values()]
    .map((h) => ({ ...h, paciente_ids: [...h.paciente_ids].sort() }))
    .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`));
}

/** Un candidato evaluado sólo con los criterios del Servicio y, si se conoce, la modalidad. */
function candidatoSinTurnos(asistente, datos, opciones) {
  const fila = criteriosDelAsistente(datos.criterios, datos.servicio_id, asistente.id);
  const pesos = { ...PESOS, ...(opciones.pesos ?? {}) };
  const evaluado = evaluarCriteriosDelServicio(fila, pesos, { ...TOPES, ...(opciones.topes ?? {}) });
  const motivo = motivoPorModalidad(asistente, datos.canal_modalidad);
  const { aFavor } = evaluado;
  const enContra = motivo ? [...evaluado.enContra, { clave: motivo, valores: {} }] : evaluado.enContra;
  const puntaje = evaluado.puntaje + (motivo ? pesos.modalidad_distinta : 0);
  const bloqueado = evaluado.bloqueado || Boolean(motivo);
  return { asistente, puntaje: Math.round(puntaje), aFavor, enContra, bloqueado, desaconsejado: false };
}

/**
 * Qué puede salir mal si se le asignan estos turnos de guardia a este Asistente. Cada advertencia
 * una sola vez, las graves primero, como las devuelve `advertenciasDeAsignacion`.
 */
export function advertenciasPara(huecos, asistenteId, datos = {}, opciones = {}) {
  if (!asistenteId) return [];
  const todas = lista(huecos).flatMap((h) => advertenciasDeAsignacion(h, asistenteId, datos, { topes: opciones.topes }));
  return sinRepetir(todas).sort((a, b) => Number(b.grave) - Number(a.grave));
}

/** Los candidatos cuyo nombre contiene lo que se escribió, sin importar tildes ni mayúsculas. */
export function filtrarPorNombre(candidatos, busqueda) {
  const buscado = comparable(busqueda);
  if (!buscado) return lista(candidatos);
  return lista(candidatos).filter((c) => comparable(c.asistente?.nombre).includes(buscado));
}

/** Un día del almanaque local como `AAAA-MM-DD`, sin pasar por la hora universal. */
function diaISO(f) {
  const m = String(f.getMonth() + 1).padStart(2, '0');
  const d = String(f.getDate()).padStart(2, '0');
  return `${f.getFullYear()}-${m}-${d}`;
}

/** Una fecha `AAAA-MM-DD` corrida algunos días. */
function correrDias(fechaISO, dias) {
  const f = new Date(`${fechaISO}T00:00:00`);
  f.setDate(f.getDate() + dias);
  return diaISO(f);
}

/**
 * Qué días de turnos de guardia hay que traer para evaluar estos huecos: desde el comienzo de la
 * semana del primero —para contar las horas de esa semana— hasta el fin de la semana del último.
 * Se suma un día de cada lado para ver el descanso con un turno de guardia de la noche anterior o
 * de la mañana siguiente.
 *
 * @returns {{ desde: string, hasta: string } | null}  `hasta` incluido.
 */
export function rangoDeFechas(huecos, topes = TOPES) {
  const fechas = lista(huecos).map((h) => h?.fecha).filter(Boolean).sort();
  if (!fechas.length) return null;
  const diaInicio = topes?.dia_inicio_semana ?? TOPES.dia_inicio_semana;
  const primera = fechas[0];
  const ultima = fechas[fechas.length - 1];
  const inicioSemana = diaISO(limitesDeSemana(primera, diaInicio).desde);
  return { desde: correrDias(inicioSemana, -1), hasta: correrDias(ultima, 7) };
}
