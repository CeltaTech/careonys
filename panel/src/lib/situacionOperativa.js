// La Situación operativa del Inicio: los renglones del tablero, de lo más grave a lo de rutina.
// ============================================================================
//
// Cada renglón dice tres cosas: cuántos casos hay ahora, si pasó su límite y cuántos hechos de
// ese tipo hubo este mes y el anterior. Las tres salen de acá y de ningún otro lado, así que el
// número del mosaico, la lista que se abre debajo y la marca no pueden decir cosas distintas.
//
// Los límites no se escriben acá: un renglón se marca con la misma regla que ya usa el resto del
// Panel —`esCritica` de las excepciones, el preaviso de los documentos, el nivel crítico de las
// alertas—, y esas reglas leen los umbrales que configuró cada Prestadora.
//
// Nada aparece dos veces: cada caso cae en un solo renglón.

import { diaDelMomento, sumarDias } from './horarios';
import { excepcionPorId, filtrarPorExcepcion } from './excepciones';
import { NIVEL_CRITICO } from './alertaSinResolver';
import { ESTADO_VENCIMIENTO, diasParaVencer, estadoDeVencimiento } from './reglaVencimientos';
import { nombreCompleto } from './nombreDelPostulante';
import { destinoDelPedido } from './destinoDelPedido';
import { desdeCuandoEstaEnPie, destinoDeLaDecision, esperaLaDecision } from './decisionDelRelevo';

/** Los renglones, en el orden en que se muestran. Es también la clave de su texto. */
export const RENGLON = Object.freeze({
  EMERGENCIA: 'emergencia',
  AUSENCIAS: 'ausencias',
  EN_ESPERA: 'en_espera',
  SIN_ASIGNACION: 'sin_asignacion',
  ASISTENTE_AUSENTE: 'asistente_ausente',
  SALIDA_SIN_REGISTRAR: 'salida_sin_registrar',
  ESTADO_DEL_PACIENTE: 'estado_del_paciente',
  DOCUMENTACION: 'documentacion',
  INFORMES: 'informes',
  POSTULANTE: 'postulante',
});

export const ORDEN_DE_LOS_RENGLONES = [
  RENGLON.EMERGENCIA,
  RENGLON.AUSENCIAS,
  RENGLON.EN_ESPERA,
  RENGLON.SIN_ASIGNACION,
  RENGLON.ASISTENTE_AUSENTE,
  RENGLON.SALIDA_SIN_REGISTRAR,
  RENGLON.ESTADO_DEL_PACIENTE,
  RENGLON.DOCUMENTACION,
  RENGLON.INFORMES,
  RENGLON.POSTULANTE,
];

/** El estado que lleva cada caso en el detalle. Es la clave de su texto. */
export const ESTADO_DEL_CASO = Object.freeze({
  SIN_ATENDER: 'sin_atender',
  RELEVO_DE_EMERGENCIA: 'relevo_de_emergencia',
  TARDE: 'tarde',
  AUSENCIA_SIN_RELEVO: 'ausencia_sin_relevo',
  ESPERA_ENTRADA: 'espera_entrada',
  ESPERA_SALIDA: 'espera_salida',
  SIN_CUBRIR: 'sin_cubrir',
  RELEVO_NO_LLEGO: 'relevo_no_llego',
  EGRESO_SIN_RELEVO: 'egreso_sin_relevo',
  SIN_CERRAR: 'sin_cerrar',
  ALERTA_ROJA: 'alerta_roja',
  ALERTA_AMARILLA: 'alerta_amarilla',
  VENCIDO: 'vencido',
  POR_VENCER: 'por_vencer',
  IMPIDE_TRABAJAR: 'impide_trabajar',
  SIN_INFORME: 'sin_informe',
  PENDIENTE: 'pendiente',
});

/** Los estados que se dibujan en rojo: lo vencido o lo que falló. */
export const ESTADOS_CRITICOS = new Set([
  ESTADO_DEL_CASO.SIN_ATENDER,
  ESTADO_DEL_CASO.RELEVO_DE_EMERGENCIA,
  ESTADO_DEL_CASO.TARDE,
  ESTADO_DEL_CASO.AUSENCIA_SIN_RELEVO,
  ESTADO_DEL_CASO.RELEVO_NO_LLEGO,
  ESTADO_DEL_CASO.EGRESO_SIN_RELEVO,
  ESTADO_DEL_CASO.SIN_CERRAR,
  ESTADO_DEL_CASO.ALERTA_ROJA,
  ESTADO_DEL_CASO.VENCIDO,
  ESTADO_DEL_CASO.IMPIDE_TRABAJAR,
]);

/** Los niveles de alerta que cuentan en «Estado del Paciente»: amarillo o rojo. */
export const NIVELES_DEL_PACIENTE = new Set(['amarilla', NIVEL_CRITICO]);

const ANTERIOR = 'anterior';
const ESTE = 'este';

/** El primer día del mes de un día ISO, y el del mes siguiente o anterior. */
function primeroDelMes(diaIso) {
  return `${String(diaIso).slice(0, 7)}-01`;
}
function correrMeses(primeroIso, meses) {
  const [a, m] = primeroIso.split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

/**
 * Los dos meses que se comparan: el de hoy y el anterior. `desde` es el primer día, incluido, y
 * `hasta` el primer día del mes siguiente, sin incluir.
 */
export function mesesDeComparacion(hoy) {
  const este = primeroDelMes(hoy);
  return {
    este: { desde: este, hasta: correrMeses(este, 1) },
    anterior: { desde: correrMeses(este, -1), hasta: este },
  };
}

/** Desde qué momento hay que pedir los hechos para cubrir los dos meses. Un día de margen por la
    zona horaria: el día de cada hecho lo decide después `diaDelMomento`. */
export function desdeParaComparar(hoy) {
  return sumarDias(mesesDeComparacion(hoy).anterior.desde, -1);
}

/** Cuántos de esos momentos cayeron este mes y cuántos el anterior, con el día de la Prestadora. */
export function contarPorMes(momentos, meses) {
  const cuenta = { [ESTE]: 0, [ANTERIOR]: 0 };
  for (const momento of momentos ?? []) {
    const dia = diaDelMomento(momento);
    if (!dia) continue;
    if (dia >= meses.este.desde && dia < meses.este.hasta) cuenta[ESTE] += 1;
    else if (dia >= meses.anterior.desde && dia < meses.anterior.hasta) cuenta[ANTERIOR] += 1;
  }
  return { este: cuenta[ESTE], anterior: cuenta[ANTERIOR] };
}

const aTurno = (id) => `/turnos-guardia?turno=${id}`;
const momentoDelTurno = (g) => (g?.fecha ? `${g.fecha}T${String(g.hora_inicio ?? '00:00').slice(0, 5)}` : null);
const pacientesDelTurno = (g) => (g?.pacientes_nombres ?? []).filter(Boolean);

function casoDeTurno(g, estado, prefijo) {
  return {
    clave: `${prefijo}-${g.id}`,
    momento: momentoDelTurno(g),
    titulo: g.asistente_nombre ?? null,
    pacientes: pacientesDelTurno(g),
    estado,
    a: aTurno(g.id),
  };
}

/**
 * Arma los renglones. `entrada` trae lo que la pantalla cargó:
 *   hoy, desde, hasta              → el día de hoy y la ventana de los turnos de guardia.
 *   turnos_guardia                 → los de la ventana, con `asistente_nombre` y sus Pacientes.
 *   ctx                            → el contexto de las excepciones (reloj, umbrales, conjuntos).
 *   emergencias                    → las que nadie atendió.
 *   incidentesRelevo               → los abiertos, con entrante y saliente.
 *   egresos                        → los Egresos sin relevo sin atender.
 *   pedidos                        → los pedidos de autorización de entrada o salida.
 *   alertas                        → las sin resolver, con `nivel`.
 *   documentosQueVencen, documentosQueImpiden → los de los Asistentes.
 *   postulaciones                  → las pendientes.
 *   hechos                         → por renglón, los momentos de cada hecho para comparar.
 *   meses                          → los de `mesesDeComparacion`.
 */
export function armarRenglones(entrada) {
  const {
    turnos_guardia = [],
    ctx = {},
    emergencias = [],
    incidentesRelevo = [],
    egresos = [],
    pedidos = [],
    alertas = [],
    documentosQueVencen = [],
    documentosQueImpiden = [],
    postulaciones = [],
    hechos = {},
    meses,
    desde,
    hasta,
    diasDePreaviso = 0,
    hoy,
  } = entrada ?? {};

  const turnoPorId = new Map(turnos_guardia.map((g) => [g.id, g]));
  const deExcepcion = (id) => filtrarPorExcepcion(turnos_guardia, id, ctx);
  const aLaLista = (id) => ({
    a: `/turnos-guardia?vista=lista&desde=${desde}&hasta=${hasta}`,
    estado: {
      excepcion: id,
      parametros: excepcionPorId(id).parametros(ctx),
      turnos_guardia: deExcepcion(id).map((g) => g.id),
    },
  });
  const comparar = (clave) => (hechos[clave] && meses ? contarPorMes(hechos[clave], meses) : null);

  // Emergencia.
  const casosEmergencia = emergencias.map((e) => {
    const g = turnoPorId.get(e.turno_guardia_id);
    return {
      clave: `emergencia-${e.id}`,
      momento: e.reportado_at,
      titulo: g?.asistente_nombre ?? null,
      pacientes: pacientesDelTurno(g),
      estado: e.relevo_de_emergencia ? ESTADO_DEL_CASO.RELEVO_DE_EMERGENCIA : ESTADO_DEL_CASO.SIN_ATENDER,
      a: `/turnos-guardia?vista=emergencias&alarma=${encodeURIComponent(e.id)}`,
    };
  });

  // Ausencias no programadas: quien no llegó a su turno y la ausencia sin relevo previo. El turno
  // que ya está en la primera lista no se cuenta otra vez por su incidente.
  const tarde = deExcepcion('tarde');
  const idsTarde = new Set(tarde.map((g) => g.id));
  const ausenciasSinRelevo = incidentesRelevo.filter(
    (i) => !i.turno_guardia_saliente_id && !idsTarde.has(i.turno_guardia_entrante_id),
  );
  const casosAusencias = [
    ...tarde.map((g) => casoDeTurno(g, ESTADO_DEL_CASO.TARDE, 'tarde')),
    ...ausenciasSinRelevo.map((i) => {
      const g = turnoPorId.get(i.turno_guardia_entrante_id);
      return {
        clave: `ausencia-${i.id}`,
        momento: desdeCuandoEstaEnPie(i),
        titulo: g?.asistente_nombre ?? null,
        pacientes: pacientesDelTurno(g),
        estado: ESTADO_DEL_CASO.AUSENCIA_SIN_RELEVO,
        a: esperaLaDecision(i)
          ? destinoDeLaDecision(i.id)
          : i.turno_guardia_entrante_id ? aTurno(i.turno_guardia_entrante_id) : '/turnos-guardia?vista=continuidad',
      };
    }),
  ];

  // Ingreso/Egreso en espera.
  const casosEnEspera = pedidos.map((p) => ({
    clave: `pedido-${p.id}`,
    momento: p.pedidoEn,
    titulo: p.asistente ?? null,
    pacientes: [],
    estado: p.momento === 'checkout' ? ESTADO_DEL_CASO.ESPERA_SALIDA : ESTADO_DEL_CASO.ESPERA_ENTRADA,
    a: destinoDelPedido(p),
  }));

  // Turnos sin asignación.
  const sinCubrir = deExcepcion('sin_cubrir');
  const casosSinAsignacion = sinCubrir.map((g) => casoDeTurno(g, ESTADO_DEL_CASO.SIN_CUBRIR, 'sin-cubrir'));

  // Asistente ausente: el relevo que no llegó y el Egreso sin relevo.
  const relevosQueNoLlegaron = incidentesRelevo.filter((i) => i.turno_guardia_saliente_id);
  const casosAsistenteAusente = [
    ...relevosQueNoLlegaron.map((i) => {
      const g = turnoPorId.get(i.turno_guardia_saliente_id);
      return {
        clave: `relevo-${i.id}`,
        momento: desdeCuandoEstaEnPie(i),
        titulo: g?.asistente_nombre ?? null,
        pacientes: pacientesDelTurno(g),
        estado: ESTADO_DEL_CASO.RELEVO_NO_LLEGO,
        a: esperaLaDecision(i) ? destinoDeLaDecision(i.id) : aTurno(i.turno_guardia_saliente_id),
      };
    }),
    ...egresos.map((e) => ({
      clave: `egreso-${e.id}`,
      momento: e.detectado_at,
      titulo: e.asistente_nombre ?? null,
      pacientes: e.pacientes_nombres ?? [],
      estado: ESTADO_DEL_CASO.EGRESO_SIN_RELEVO,
      a: aTurno(e.turno_guardia_id),
    })),
  ];

  // Salida sin registrar.
  const sinCerrar = deExcepcion('sin_cerrar');
  const casosSalida = sinCerrar.map((g) => casoDeTurno(g, ESTADO_DEL_CASO.SIN_CERRAR, 'sin-cerrar'));

  // Estado del Paciente.
  const alertasDelPaciente = alertas.filter((a) => NIVELES_DEL_PACIENTE.has(a.nivel));
  const casosPaciente = alertasDelPaciente.map((a) => ({
    clave: `alerta-${a.id}`,
    momento: a.created_at,
    titulo: a.paciente_nombre ?? null,
    pacientes: [],
    detalle: a.descripcion ?? null,
    estado: a.nivel === NIVEL_CRITICO ? ESTADO_DEL_CASO.ALERTA_ROJA : ESTADO_DEL_CASO.ALERTA_AMARILLA,
    a: `/salud-del-paciente?vista=estado&alerta=${encodeURIComponent(a.id)}`,
  }));

  // Documentación: los que vencen y los que impiden trabajar, una sola vez cada documento.
  const documentos = new Map();
  for (const d of documentosQueImpiden) {
    documentos.set(`${d.asistente_id}|${d.nombre}`, {
      ...d,
      estadoDelCaso: ESTADO_DEL_CASO.IMPIDE_TRABAJAR,
    });
  }
  for (const d of documentosQueVencen) {
    const clave = `${d.asistente_id}|${d.nombre}`;
    if (documentos.has(clave)) continue;
    const vencido =
      estadoDeVencimiento(diasParaVencer(d.fecha_vencimiento, hoy ?? undefined), diasDePreaviso) === ESTADO_VENCIMIENTO.VENCIDO;
    documentos.set(clave, { ...d, estadoDelCaso: vencido ? ESTADO_DEL_CASO.VENCIDO : ESTADO_DEL_CASO.POR_VENCER });
  }
  const casosDocumentacion = [...documentos.entries()].map(([clave, d]) => ({
    clave: `documento-${clave}`,
    momento: d.fecha_vencimiento ?? null,
    soloDia: true,
    titulo: d.asistente_nombre ?? null,
    pacientes: [],
    detalle: d.nombre ?? null,
    estado: d.estadoDelCaso,
    a: `/asistentes/${d.asistente_id}`,
  }));

  // Informes.
  const sinInforme = deExcepcion('reportes');
  const casosInformes = sinInforme.map((g) => casoDeTurno(g, ESTADO_DEL_CASO.SIN_INFORME, 'informe'));

  // Postulante.
  const casosPostulante = postulaciones.map((p) => ({
    clave: `postulacion-${p.id}`,
    momento: p.creado_en,
    titulo: nombreCompleto(p) || null,
    pacientes: [],
    estado: ESTADO_DEL_CASO.PENDIENTE,
    a: `/postulaciones?postulacion=${encodeURIComponent(p.id)}`,
  }));

  const sinCubrirExc = excepcionPorId('sin_cubrir');
  const renglones = {
    [RENGLON.EMERGENCIA]: {
      casos: casosEmergencia,
      marcado: casosEmergencia.length > 0,
      destino: { a: '/turnos-guardia?vista=emergencias' },
      comparacion: comparar(RENGLON.EMERGENCIA),
    },
    [RENGLON.AUSENCIAS]: {
      casos: casosAusencias,
      marcado: casosAusencias.length > 0,
      destino: aLaLista('tarde'),
      comparacion: comparar(RENGLON.AUSENCIAS),
    },
    [RENGLON.EN_ESPERA]: {
      casos: casosEnEspera,
      marcado: false,
      destino: { a: '/turnos-guardia' },
      comparacion: null,
    },
    [RENGLON.SIN_ASIGNACION]: {
      casos: casosSinAsignacion,
      marcado: sinCubrir.length > 0 && sinCubrirExc.esCritica(sinCubrir, ctx),
      destino: aLaLista('sin_cubrir'),
      comparacion: comparar(RENGLON.SIN_ASIGNACION),
    },
    [RENGLON.ASISTENTE_AUSENTE]: {
      casos: casosAsistenteAusente,
      marcado: casosAsistenteAusente.length > 0,
      destino: { a: '/turnos-guardia?vista=continuidad' },
      comparacion: comparar(RENGLON.ASISTENTE_AUSENTE),
    },
    [RENGLON.SALIDA_SIN_REGISTRAR]: {
      casos: casosSalida,
      marcado: casosSalida.length > 0,
      destino: aLaLista('sin_cerrar'),
      comparacion: null,
    },
    [RENGLON.ESTADO_DEL_PACIENTE]: {
      casos: casosPaciente,
      marcado: alertasDelPaciente.some((a) => a.nivel === NIVEL_CRITICO),
      destino: { a: '/salud-del-paciente?vista=estado' },
      comparacion: comparar(RENGLON.ESTADO_DEL_PACIENTE),
    },
    [RENGLON.DOCUMENTACION]: {
      casos: casosDocumentacion,
      marcado: casosDocumentacion.some(
        (c) => c.estado === ESTADO_DEL_CASO.VENCIDO || c.estado === ESTADO_DEL_CASO.IMPIDE_TRABAJAR,
      ),
      destino: { a: '/documentacion' },
      comparacion: null,
    },
    [RENGLON.INFORMES]: {
      casos: casosInformes,
      marcado: false,
      destino: aLaLista('reportes'),
      comparacion: null,
    },
    [RENGLON.POSTULANTE]: {
      casos: casosPostulante,
      marcado: false,
      destino: { a: '/postulaciones' },
      comparacion: comparar(RENGLON.POSTULANTE),
    },
  };

  return ORDEN_DE_LOS_RENGLONES.map((id) => ({
    id,
    ...renglones[id],
    casos: ordenarCasos(renglones[id].casos),
    cantidad: renglones[id].casos.length,
  }));
}

/** Del más viejo al más nuevo: lo que lleva más tiempo esperando va primero. Sin fecha, al final. */
export function ordenarCasos(casos) {
  return [...casos].sort((a, b) => {
    if (!a.momento && !b.momento) return 0;
    if (!a.momento) return 1;
    if (!b.momento) return -1;
    return String(a.momento).localeCompare(String(b.momento));
  });
}
