import { describe, expect, it } from 'vitest';
import {
  ESTADO_DEL_CASO,
  ORDEN_DE_LOS_RENGLONES,
  RENGLON,
  armarRenglones,
  contarPorMes,
  desdeParaComparar,
  mesesDeComparacion,
} from '../situacionOperativa';

// Datos inventados. El reloj se congela a media mañana del 10 de marzo.
const HOY = '2027-03-10';
const AHORA = new Date(`${HOY}T10:00:00`);
const ctxBase = { ahora: AHORA, turnosGuardiaSinReporte: new Set() };

const turno = (extra) => ({
  id: 't',
  fecha: HOY,
  hora_inicio: '08:00',
  hora_fin: '20:00',
  estado: 'programada',
  asistente_id: 'a1',
  asistente_nombre: 'Ana Prueba',
  pacientes_nombres: ['Paciente Uno'],
  ...extra,
});

const renglon = (renglones, id) => renglones.find((r) => r.id === id);

describe('mesesDeComparacion', () => {
  it('da el mes de hoy y el anterior, con el fin sin incluir', () => {
    expect(mesesDeComparacion('2027-03-10')).toEqual({
      este: { desde: '2027-03-01', hasta: '2027-04-01' },
      anterior: { desde: '2027-02-01', hasta: '2027-03-01' },
    });
  });

  it('cruza el cambio de año', () => {
    expect(mesesDeComparacion('2027-01-05')).toEqual({
      este: { desde: '2027-01-01', hasta: '2027-02-01' },
      anterior: { desde: '2026-12-01', hasta: '2027-01-01' },
    });
    expect(mesesDeComparacion('2026-12-31').este.hasta).toBe('2027-01-01');
  });

  it('pide los hechos desde un día antes del mes anterior', () => {
    expect(desdeParaComparar('2027-03-10')).toBe('2027-01-31');
  });
});

describe('contarPorMes', () => {
  it('cuenta este mes y el anterior y descarta los demás', () => {
    const meses = mesesDeComparacion(HOY);
    const momentos = ['2027-03-01', '2027-03-09', '2027-02-28', '2027-01-31', null, 'no-es-fecha'];
    expect(contarPorMes(momentos, meses)).toEqual({ este: 2, anterior: 1 });
  });
});

describe('armarRenglones', () => {
  it('devuelve los renglones siempre y en orden, aunque estén vacíos', () => {
    const renglones = armarRenglones({ ctx: ctxBase, hoy: HOY });
    expect(renglones.map((r) => r.id)).toEqual(ORDEN_DE_LOS_RENGLONES);
    expect(renglones.every((r) => r.cantidad === 0 && !r.marcado)).toBe(true);
  });

  it('marca la emergencia y lleva a la vista de emergencias', () => {
    const renglones = armarRenglones({
      ctx: ctxBase,
      hoy: HOY,
      turnos_guardia: [turno({ id: 'g1' })],
      emergencias: [{ id: 'e1', turno_guardia_id: 'g1', reportado_at: `${HOY}T09:00:00`, relevo_de_emergencia: true }],
    });
    const r = renglon(renglones, RENGLON.EMERGENCIA);
    expect(r.cantidad).toBe(1);
    expect(r.marcado).toBe(true);
    expect(r.casos[0]).toMatchObject({
      titulo: 'Ana Prueba',
      pacientes: ['Paciente Uno'],
      estado: ESTADO_DEL_CASO.RELEVO_DE_EMERGENCIA,
      a: '/turnos-guardia?vista=emergencias&alarma=e1',
    });
  });

  it('el pedido de salida se dice de salida, y cada caso lleva a su cosa abierta', () => {
    const renglones = armarRenglones({
      ctx: ctxBase,
      hoy: HOY,
      turnos_guardia: [],
      pedidos: [
        { id: 'p1', turnoGuardiaId: 'g1', momento: 'checkin', pedidoEn: `${HOY}T08:00:00`, asistente: 'Ana Prueba' },
        { id: 'p2', turnoGuardiaId: 'g2', momento: 'checkout', pedidoEn: `${HOY}T09:00:00`, asistente: 'Bruno Prueba' },
      ],
      alertas: [{ id: 'l1', nivel: 'roja', paciente_nombre: 'Paciente Uno', created_at: `${HOY}T09:00:00` }],
      postulaciones: [{ id: 'o1', nombre: 'Carla', apellido: 'Prueba', creado_en: `${HOY}T09:00:00` }],
    });
    const casos = Object.fromEntries(renglones.flatMap((r) => r.casos).map((c) => [c.a, c.estado]));
    expect(casos).toEqual({
      '/turnos-guardia?turno=g1&pedido=p1': ESTADO_DEL_CASO.ESPERA_ENTRADA,
      '/turnos-guardia?turno=g2&pedido=p2': ESTADO_DEL_CASO.ESPERA_SALIDA,
      '/salud-del-paciente?vista=estado&alerta=l1': ESTADO_DEL_CASO.ALERTA_ROJA,
      '/postulaciones?postulacion=o1': ESTADO_DEL_CASO.PENDIENTE,
    });
  });

  it('no cuenta dos veces la ausencia del turno que ya está tarde', () => {
    const tarde = turno({ id: 'g1' });
    const renglones = armarRenglones({
      ctx: ctxBase,
      hoy: HOY,
      desde: '2027-03-08',
      hasta: '2027-03-16',
      turnos_guardia: [tarde],
      incidentesRelevo: [
        { id: 'i1', turno_guardia_entrante_id: 'g1', turno_guardia_saliente_id: null, iniciado_at: `${HOY}T08:20:00` },
        { id: 'i2', turno_guardia_entrante_id: 'g9', turno_guardia_saliente_id: null, iniciado_at: `${HOY}T07:00:00` },
      ],
    });
    const r = renglon(renglones, RENGLON.AUSENCIAS);
    expect(r.cantidad).toBe(2);
    expect(r.casos.map((c) => c.a)).toEqual(['/turnos-guardia?turno=g9', '/turnos-guardia?turno=g1']);
    expect(r.marcado).toBe(true);
    expect(r.destino.a).toBe('/turnos-guardia?vista=lista&desde=2027-03-08&hasta=2027-03-16');
    expect(r.destino.estado).toMatchObject({ excepcion: 'tarde', turnos_guardia: ['g1'] });
  });

  it('marca los turnos sin asignación sólo cuando alguno está por empezar', () => {
    const lejano = turno({ id: 'g2', asistente_id: null, fecha: '2027-03-15' });
    const sinMarca = armarRenglones({ ctx: ctxBase, hoy: HOY, turnos_guardia: [lejano] });
    expect(renglon(sinMarca, RENGLON.SIN_ASIGNACION)).toMatchObject({ cantidad: 1, marcado: false });

    const cercano = turno({ id: 'g3', asistente_id: null, fecha: '2027-03-11' });
    const conMarca = armarRenglones({ ctx: ctxBase, hoy: HOY, turnos_guardia: [lejano, cercano] });
    expect(renglon(conMarca, RENGLON.SIN_ASIGNACION)).toMatchObject({ cantidad: 2, marcado: true });
  });

  it('el límite de un hueco urgente sale de los umbrales de la Prestadora', () => {
    const lejano = turno({ id: 'g2', asistente_id: null, fecha: '2027-03-15' });
    const renglones = armarRenglones({
      ctx: { ...ctxBase, umbrales: { horas_hueco_urgente: 24 * 10 } },
      hoy: HOY,
      turnos_guardia: [lejano],
    });
    expect(renglon(renglones, RENGLON.SIN_ASIGNACION).marcado).toBe(true);
  });

  it('separa el relevo que no llegó y el Egreso sin relevo en Asistente ausente', () => {
    const renglones = armarRenglones({
      ctx: ctxBase,
      hoy: HOY,
      turnos_guardia: [turno({ id: 'g4', asistente_nombre: 'Bruno Prueba', fecha: '2027-03-12' })],
      incidentesRelevo: [
        { id: 'i3', turno_guardia_entrante_id: 'g5', turno_guardia_saliente_id: 'g4', iniciado_at: `${HOY}T08:00:00` },
      ],
      egresos: [{ id: 'x1', turno_guardia_id: 'g6', asistente_nombre: 'Carla Prueba', detectado_at: `${HOY}T09:00:00` }],
    });
    const r = renglon(renglones, RENGLON.ASISTENTE_AUSENTE);
    expect(r.casos.map((c) => [c.titulo, c.estado, c.a])).toEqual([
      ['Bruno Prueba', ESTADO_DEL_CASO.RELEVO_NO_LLEGO, '/turnos-guardia?turno=g4'],
      ['Carla Prueba', ESTADO_DEL_CASO.EGRESO_SIN_RELEVO, '/turnos-guardia?turno=g6'],
    ]);
    expect(renglon(renglones, RENGLON.AUSENCIAS).cantidad).toBe(0);
  });

  it('cuenta la salida sin registrar pasado el plazo para cerrar', () => {
    const ayer = turno({ id: 'g7', fecha: '2027-03-09', checkin_at: '2027-03-09T08:00:00' });
    const renglones = armarRenglones({ ctx: ctxBase, hoy: HOY, turnos_guardia: [ayer] });
    expect(renglon(renglones, RENGLON.SALIDA_SIN_REGISTRAR)).toMatchObject({ cantidad: 1, marcado: true });
  });

  it('Estado del Paciente cuenta amarillas y rojas y se marca sólo con una roja', () => {
    const amarilla = { id: 'al1', nivel: 'amarilla', created_at: `${HOY}T08:00:00`, paciente_nombre: 'Paciente Uno' };
    const verde = { id: 'al2', nivel: 'verde', created_at: `${HOY}T08:00:00` };
    const sinRoja = armarRenglones({ ctx: ctxBase, hoy: HOY, alertas: [amarilla, verde] });
    expect(renglon(sinRoja, RENGLON.ESTADO_DEL_PACIENTE)).toMatchObject({ cantidad: 1, marcado: false });

    const roja = { ...amarilla, id: 'al3', nivel: 'roja' };
    const conRoja = armarRenglones({ ctx: ctxBase, hoy: HOY, alertas: [amarilla, roja] });
    expect(renglon(conRoja, RENGLON.ESTADO_DEL_PACIENTE)).toMatchObject({ cantidad: 2, marcado: true });
  });

  it('Documentación no repite el documento y se marca con uno vencido o que impide trabajar', () => {
    const porVencer = {
      asistente_id: 'a1',
      asistente_nombre: 'Ana Prueba',
      nombre: 'Certificado',
      fecha_vencimiento: '2027-03-20',
    };
    const sinMarca = armarRenglones({ ctx: ctxBase, hoy: HOY, diasDePreaviso: 30, documentosQueVencen: [porVencer] });
    const r1 = renglon(sinMarca, RENGLON.DOCUMENTACION);
    expect(r1).toMatchObject({ cantidad: 1, marcado: false });
    expect(r1.casos[0]).toMatchObject({ estado: ESTADO_DEL_CASO.POR_VENCER, a: '/asistentes/a1' });

    const vencido = { ...porVencer, nombre: 'Seguro', fecha_vencimiento: '2027-03-01' };
    const conMarca = armarRenglones({
      ctx: ctxBase,
      hoy: HOY,
      diasDePreaviso: 30,
      documentosQueVencen: [porVencer, vencido],
      documentosQueImpiden: [{ asistente_id: 'a1', asistente_nombre: 'Ana Prueba', nombre: 'Certificado' }],
    });
    const r2 = renglon(conMarca, RENGLON.DOCUMENTACION);
    expect(r2.cantidad).toBe(2);
    expect(r2.marcado).toBe(true);
    expect(r2.casos.map((c) => c.estado).sort()).toEqual(
      [ESTADO_DEL_CASO.IMPIDE_TRABAJAR, ESTADO_DEL_CASO.VENCIDO].sort(),
    );
  });

  it('Informes y Postulante nunca se marcan', () => {
    const terminado = turno({ id: 'g8', fecha: '2027-03-09', estado: 'completada' });
    const renglones = armarRenglones({
      ctx: { ...ctxBase, turnosGuardiaSinReporte: new Set(['g8']) },
      hoy: HOY,
      turnos_guardia: [terminado],
      postulaciones: [{ id: 'p1', nombre: 'Dora Prueba', creado_en: `${HOY}T08:00:00` }],
    });
    expect(renglon(renglones, RENGLON.INFORMES)).toMatchObject({ cantidad: 1, marcado: false });
    expect(renglon(renglones, RENGLON.POSTULANTE)).toMatchObject({ cantidad: 1, marcado: false });
  });

  it('compara con el mes anterior sólo los renglones que tienen hechos', () => {
    const renglones = armarRenglones({
      ctx: ctxBase,
      hoy: HOY,
      meses: mesesDeComparacion(HOY),
      hechos: { [RENGLON.EMERGENCIA]: ['2027-03-02', '2027-02-10', '2027-02-11'] },
    });
    expect(renglon(renglones, RENGLON.EMERGENCIA).comparacion).toEqual({ este: 1, anterior: 2 });
    expect(renglon(renglones, RENGLON.INFORMES).comparacion).toBeNull();
  });
});
