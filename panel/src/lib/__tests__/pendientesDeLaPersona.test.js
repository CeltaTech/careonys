import { describe, expect, it } from 'vitest';
import { GRUPO, TIPO_DE_PENDIENTE, agruparPendientes, armarPendientes, grupoDelDia } from '../pendientesDeLaPersona';

// Datos inventados.
const HOY = '2027-03-10';

describe('grupoDelDia', () => {
  it('separa vencidas, hoy, mañana y más adelante', () => {
    expect(grupoDelDia('2027-03-09', HOY)).toBe(GRUPO.VENCIDAS);
    expect(grupoDelDia(HOY, HOY)).toBe(GRUPO.HOY);
    expect(grupoDelDia('2027-03-11', HOY)).toBe(GRUPO.MANANA);
    expect(grupoDelDia('2027-03-12', HOY)).toBe(GRUPO.MAS_ADELANTE);
    expect(grupoDelDia(null, HOY)).toBe(GRUPO.MAS_ADELANTE);
  });
});

describe('armarPendientes', () => {
  it('cada pendiente lleva directo a la cosa, abierta', () => {
    const pendientes = armarPendientes({
      documentos: [
        { documento_id: 'd1', asistente_id: 'a1', asistente_nombre: 'Ana Prueba', nombre: 'Seguro', fecha_vencimiento: '2027-03-12' },
      ],
      cargas: [{ id: 'c1', cargado_en: '2027-03-09', paciente_nombre: 'Paciente Uno' }],
      pedidos: [{ id: 'p1', turnoGuardiaId: 'g1', pedidoEn: '2027-03-10', asistente: 'Bruno Prueba' }],
      vetos: [{ id: 'v1', vetada_at: '2027-03-10', servicio_etiqueta: 'Servicio Prueba' }],
      turnosSinCubrir: [{ id: 'g2', fecha: '2027-03-11', hora_inicio: '08:00', pacientes_nombres: ['Paciente Dos'] }],
      egresos: [{ id: 'e1', turno_guardia_id: 'g3', detectado_at: '2027-03-10', asistente_nombre: 'Carla Prueba' }],
      documentosDeClientes: [
        { clave: 'k1|/clientes/k1', a: '/clientes/k1', solapa: 'personas_autorizadas', cantidad: 2, nombre: 'Cliente Prueba' },
      ],
    });
    const destino = Object.fromEntries(pendientes.map((p) => [p.tipo, [p.a, p.estado]]));
    expect(destino).toEqual({
      [TIPO_DE_PENDIENTE.DOCUMENTO]: ['/asistentes/a1', undefined],
      [TIPO_DE_PENDIENTE.CARGA]: ['/cargas-pendientes', undefined],
      [TIPO_DE_PENDIENTE.PEDIDO]: ['/turnos-guardia?turno=g1&pedido=p1', undefined],
      [TIPO_DE_PENDIENTE.VETO]: ['/decisiones-vetadas', undefined],
      [TIPO_DE_PENDIENTE.SIN_CUBRIR]: ['/turnos-guardia?turno=g2', undefined],
      [TIPO_DE_PENDIENTE.EGRESO]: ['/turnos-guardia?turno=g3', undefined],
      [TIPO_DE_PENDIENTE.DOCUMENTO_DE_CLIENTE]: ['/clientes/k1', { solapa: 'personas_autorizadas' }],
    });
  });

  it('sin nada, no hay pendientes', () => {
    expect(armarPendientes()).toEqual([]);
  });
});

describe('agruparPendientes', () => {
  it('devuelve sólo los grupos con algo, en orden y con los que no tienen fecha al final', () => {
    const elementos = [
      { clave: 'sin-fecha', dia: null, momento: null },
      { clave: 'lejos', dia: '2027-03-20', momento: '2027-03-20' },
      { clave: 'vencida-2', dia: '2027-03-08', momento: '2027-03-08T10:00' },
      { clave: 'vencida-1', dia: '2027-03-08', momento: '2027-03-08T09:00' },
      { clave: 'hoy', dia: HOY, momento: `${HOY}T08:00` },
    ];
    const grupos = agruparPendientes(elementos, HOY);
    expect(grupos.map((g) => [g.id, g.elementos.map((e) => e.clave)])).toEqual([
      [GRUPO.VENCIDAS, ['vencida-1', 'vencida-2']],
      [GRUPO.HOY, ['hoy']],
      [GRUPO.MAS_ADELANTE, ['lejos', 'sin-fecha']],
    ]);
  });
});
