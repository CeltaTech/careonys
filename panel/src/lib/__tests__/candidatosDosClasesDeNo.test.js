/**
 * Las dos clases de «no» en la lista de quién puede cubrir un hueco.
 *
 *   npm test --prefix panel
 *
 * QUÉ SE PRUEBA ACÁ, Y POR QUÉ ESTO Y NO OTRA COSA. Un candidato puede quedar afuera por dos
 * motivos que se parecen en la pantalla y no son lo mismo:
 *
 *   - `bloqueado`  — lo rechaza la base sin excepción, como la modalidad de trabajo. El botón queda
 *                    apagado.
 *   - `desaconsejado` — lo rechaza esta lista. Que se pise con otro turno de guardia y que haya una
 *                    ausencia registrada son hechos que la base acepta sin decir nada. El botón
 *                    queda encendido, porque quien coordina puede saber que la licencia se cortó
 *                    antes o que los dos turnos de guardia se están permutando. Los documentos que
 *                    no están en regla también van acá: la base los rechaza, pero admite la
 *                    excepción con permiso y motivo al asignar un turno.
 *
 * Confundirlos tiene consecuencia en las dos direcciones: marcar como bloqueado lo que no lo es
 * deja a la Coordinadora sin poder cargar un reemplazo que ya arregló por teléfono, y marcar como
 * desaconsejado lo que la base rechaza manda a alguien a apretar un botón que va a fallar.
 *
 * Qué daría con el sistema roto: si el choque de horarios volviera a poner `bloqueado = true`,
 * fallan las dos primeras; si la modalidad pasara a `desaconsejado`, falla la cuarta; si el orden
 * de los tres grupos se mezclara, falla la última.
 */
import { describe, expect, it } from 'vitest';
import { candidatosParaTurnoGuardia, MOTIVO } from '../candidatos';
import { ADVERTENCIA, advertenciasDeAsignacion } from '../avisosAsignacion';

const HUECO = {
  id: 'g-hueco',
  fecha: '2026-09-20',
  hora_inicio: '08:00',
  hora_fin: '16:00',
  canal_modalidad: 'directa',
  paciente_ids: [],
};

const activo = (id, nombre, canales = ['directa']) => ({
  id,
  nombre,
  estado: 'activo',
  canales,
  disponible: true,
});

const LIBRE = activo('a-libre', 'Ana Prueba');
const OCUPADA = activo('a-ocupada', 'Beatriz Prueba');
const DE_LICENCIA = activo('a-licencia', 'Carla Prueba');
const DE_OTRA_MODALIDAD = activo('a-modalidad', 'Delia Prueba', ['intermediacion']);

/** El otro turno de guardia de Beatriz, el mismo día y a la misma hora que el hueco. */
const TURNO_GUARDIA_QUE_SE_PISA = {
  id: 'g-otra',
  asistente_id: OCUPADA.id,
  fecha: '2026-09-20',
  hora_inicio: '08:00',
  hora_fin: '16:00',
  estado: 'programada',
  paciente_ids: [],
};

/** La licencia de Carla, abierta y sin fecha de vuelta, que es el caso más común. */
const AUSENCIA_ABIERTA = {
  asistente_id: DE_LICENCIA.id,
  fecha_inicio: '2026-09-15',
  fecha_fin: null,
};

const evaluar = (asistentes, extra = {}) =>
  candidatosParaTurnoGuardia(HUECO, {
    asistentes,
    turnos_guardia: [TURNO_GUARDIA_QUE_SE_PISA],
    ausencias: [AUSENCIA_ABIERTA],
    ahora: new Date('2026-09-18T10:00:00'),
    ...extra,
  });

const buscar = (lista, asistente) => lista.find((c) => c.asistente.id === asistente.id);
const motivosEnContra = (candidato) => candidato.enContra.map((m) => m.clave);

const TODOS = [LIBRE, OCUPADA, DE_LICENCIA, DE_OTRA_MODALIDAD];

describe('quien ese día ya tiene otra guardia', () => {
  it('queda desaconsejado, no bloqueado: la base no mira la superposición al asignar', () => {
    const beatriz = buscar(evaluar(TODOS), OCUPADA);
    expect(beatriz.desaconsejado).toBe(true);
    expect(beatriz.bloqueado).toBe(false);
  });

  it('y se ve por qué, con el horario de la otra guardia', () => {
    const beatriz = buscar(evaluar(TODOS), OCUPADA);
    expect(motivosEnContra(beatriz)).toContain(MOTIVO.OCUPADO);
  });
});

describe('un turno que el Asistente no trabajó no lo ocupa', () => {
  it.each(['cancelada', 'ausente', 'cubierta_por_el_coordinador'])('en estado %s se lo propone', (estado) => {
    const beatriz = buscar(evaluar(TODOS, { turnos_guardia: [{ ...TURNO_GUARDIA_QUE_SE_PISA, estado }] }), OCUPADA);
    expect(beatriz.desaconsejado).toBe(false);
    expect(motivosEnContra(beatriz)).not.toContain(MOTIVO.OCUPADO);
  });
});

describe('quien tiene una ausencia registrada que tapa esa fecha', () => {
  it('queda desaconsejada, no bloqueada', () => {
    const carla = buscar(evaluar(TODOS), DE_LICENCIA);
    expect(carla.desaconsejado).toBe(true);
    expect(carla.bloqueado).toBe(false);
  });

  it('y el motivo no dice de qué ausencia se trata', () => {
    const carla = buscar(evaluar(TODOS), DE_LICENCIA);
    const ausencia = carla.enContra.find((m) => m.clave === MOTIVO.AUSENCIA);
    expect(ausencia).toBeTruthy();
    // El tipo de licencia puede ser información de salud y no llega ni hasta acá.
    expect(JSON.stringify(ausencia.valores ?? {})).not.toMatch(/enfermedad|accidente|tipo/i);
  });
});

describe('quien trabaja en otra modalidad', () => {
  it('queda bloqueada: eso lo rechaza la base', () => {
    const delia = buscar(evaluar(TODOS), DE_OTRA_MODALIDAD);
    expect(delia.bloqueado).toBe(true);
  });
});

describe('a quien no le pasa nada', () => {
  it('ni bloqueada ni desaconsejada', () => {
    const ana = buscar(evaluar(TODOS), LIBRE);
    expect(ana.bloqueado).toBe(false);
    expect(ana.desaconsejado).toBe(false);
  });
});

describe('lo que se le muestra a quien confirma', () => {
  // Que la lista mande a alguien al fondo no alcanza: si la Coordinadora igual lo elige, el
  // motivo tiene que volver a aparecer en el cartel de confirmación. Si no, el «asignar igual»
  // se aprieta sin saber por qué el sistema lo desaconsejaba.
  const datos = {
    asistentes: TODOS,
    turnos_guardia: [TURNO_GUARDIA_QUE_SE_PISA],
    ausencias: [AUSENCIA_ABIERTA],
    ahora: new Date('2026-09-18T10:00:00'),
  };

  it('la ausencia registrada llega al cartel, y como algo serio', () => {
    const advertencias = advertenciasDeAsignacion(HUECO, DE_LICENCIA.id, datos);
    const ausencia = advertencias.find((a) => a.clave === ADVERTENCIA.AUSENCIA);
    expect(ausencia).toBeTruthy();
    expect(ausencia.grave).toBe(true);
  });

  it('el choque de horarios llega al cartel con el horario de la otra guardia', () => {
    const advertencias = advertenciasDeAsignacion(HUECO, OCUPADA.id, datos);
    const choque = advertencias.find((a) => a.clave === ADVERTENCIA.SUPERPOSICION);
    expect(choque).toBeTruthy();
    expect(choque.valores).toEqual({ desde: '08:00', hasta: '16:00' });
  });

  it('a quien no le pasa nada no se le muestra ningún cartel', () => {
    expect(advertenciasDeAsignacion(HUECO, LIBRE.id, datos)).toEqual([]);
  });
});

describe('el orden de la lista', () => {
  it('primero quien se propone, después lo desaconsejado, al final lo que la base rechaza', () => {
    const lista = evaluar([DE_OTRA_MODALIDAD, OCUPADA, LIBRE, DE_LICENCIA]);
    const grupos = lista.map((c) => (c.bloqueado ? 'base' : c.desaconsejado ? 'lista' : 'propone'));
    expect(grupos).toEqual(['propone', 'lista', 'lista', 'base']);
  });
});

describe('quien tiene un documento vencido el día del turno de guardia', () => {
  // Con el sistema roto (sin distinguir el vencido del que está por vencer), el motivo diría
  // «vence el …» con una fecha que ya pasó, y la Asistente quedaría entre los propuestos.
  const documentos = [{ asistente_id: LIBRE.id, fecha_vencimiento: '2026-09-10' }];

  it('queda desaconsejada, no bloqueada, y el motivo dice que está vencido', () => {
    const ana = buscar(evaluar([LIBRE], { documentos }), LIBRE);
    expect(ana.desaconsejado).toBe(true);
    expect(ana.bloqueado).toBe(false);
    expect(motivosEnContra(ana)).toContain(MOTIVO.DOCUMENTOS_VENCIDOS);
    expect(motivosEnContra(ana)).not.toContain(MOTIVO.DOCUMENTOS_POR_VENCER);
  });

  it('con el turno ya empezado, el documento que venció ayer no figura como «por vencer»', () => {
    const vencioAyer = [{ asistente_id: LIBRE.id, fecha_vencimiento: '2026-09-21' }];
    const ana = buscar(evaluar([LIBRE], { documentos: vencioAyer, ahora: new Date('2026-09-22T10:00:00') }), LIBRE);
    expect(ana.desaconsejado).toBe(true);
    expect(motivosEnContra(ana)).toContain(MOTIVO.DOCUMENTOS_VENCIDOS);
    expect(motivosEnContra(ana)).not.toContain(MOTIVO.DOCUMENTOS_POR_VENCER);
  });

  it('en un turno de noche se mira el día en que termina', () => {
    const deNoche = { ...HUECO, hora_inicio: '22:00', hora_fin: '06:00', dias_hasta_el_fin: 1 };
    const [ana] = candidatosParaTurnoGuardia(deNoche, {
      asistentes: [LIBRE],
      documentos: [{ asistente_id: LIBRE.id, fecha_vencimiento: deNoche.fecha }],
      ahora: new Date('2026-09-18T10:00:00'),
    });
    expect(ana.desaconsejado).toBe(true);
    expect(motivosEnContra(ana)).toContain(MOTIVO.DOCUMENTOS_VENCIDOS);
  });

  it.each([
    ['un Map', new Map([[LIBRE.id, ['Certificado']]])],
    ['un objeto', { [LIBRE.id]: ['Certificado'] }],
  ])('al que la base rechaza por un documento sin vencer no se lo propone ni se lo da por al día (%s)', (_, documentosQueBloquean) => {
    const alDia = [{ asistente_id: LIBRE.id, fecha_vencimiento: '2028-01-01' }];
    const ana = buscar(evaluar([LIBRE], { documentos: alDia, documentosQueBloquean }), LIBRE);
    expect(ana.desaconsejado).toBe(true);
    expect(ana.bloqueado).toBe(false);
    expect(ana.aFavor.map((m) => m.clave)).not.toContain(MOTIVO.DOCUMENTOS_AL_DIA);
    expect(motivosEnContra(ana)).not.toContain(MOTIVO.DOCUMENTOS_VENCIDOS);
  });

  it('el que vence después del turno de guardia sigue siendo «por vencer» y no desaconseja', () => {
    const porVencer = [{ asistente_id: LIBRE.id, fecha_vencimiento: '2026-09-25' }];
    const ana = buscar(evaluar([LIBRE], { documentos: porVencer }), LIBRE);
    expect(ana.desaconsejado).toBe(false);
    expect(motivosEnContra(ana)).toContain(MOTIVO.DOCUMENTOS_POR_VENCER);
  });
});
