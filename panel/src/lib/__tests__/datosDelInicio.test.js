import { describe, expect, it } from 'vitest';
import {
  coberturaDeHoy,
  conNombreDelAsistente,
  contarPostulaciones,
  documentosDeClientesSinFirmar,
  fondoDeDona,
  inicioDeLaSemana,
  porcentaje,
  turnosSinReporte,
} from '../datosDelInicio';

// Datos inventados. El 10 de marzo de 2027 es miércoles.
const HOY = '2027-03-10';
const ctx = { ahora: new Date(`${HOY}T10:00:00`), turnosGuardiaSinReporte: new Set() };

describe('documentosDeClientesSinFirmar', () => {
  it('junta por Cliente y por lugar, y la medicación abre en Salud del Paciente', () => {
    const renglones = documentosDeClientesSinFirmar({
      autorizaciones: [{ cliente_id: 'c1' }, { cliente_id: 'c1' }],
      consentimientosPagador: [{ cliente_id: 'c1', servicio_id: 's1' }],
      consentimientosMedicacion: [{ indicaciones_medicacion: { cliente_id: 'c2' } }, { indicaciones_medicacion: null }],
    });
    expect(renglones).toEqual([
      { clave: 'c1|/clientes/c1', clienteId: 'c1', a: '/clientes/c1', solapa: 'personas_autorizadas', cantidad: 2 },
      { clave: 'c1|/servicios/s1', clienteId: 'c1', a: '/servicios/s1', solapa: 'pagos', cantidad: 1 },
      {
        clave: 'c2|/salud-del-paciente?vista=medicacion',
        clienteId: 'c2',
        a: '/salud-del-paciente?vista=medicacion',
        solapa: null,
        cantidad: 1,
      },
    ]);
  });
});

describe('turnosSinReporte', () => {
  it('cuenta el turno sin informe y el que tiene informe de un solo Paciente de dos', () => {
    const completados = [
      { id: 'g1', paciente_ids: ['p1'] },
      { id: 'g2', paciente_ids: ['p1', 'p2'] },
      { id: 'g3', paciente_ids: ['p1'] },
    ];
    const reportes = [
      { turno_guardia_id: 'g2', paciente_id: 'p1' },
      { turno_guardia_id: 'g3', paciente_id: 'p1' },
    ];
    expect([...turnosSinReporte(completados, reportes)].sort()).toEqual(['g1', 'g2']);
  });
});

describe('coberturaDeHoy', () => {
  it('separa cubiertas, en riesgo y sin cubrir, sin las canceladas ni otros días', () => {
    const base = { fecha: HOY, hora_inicio: '12:00', hora_fin: '20:00', estado: 'programada', asistente_id: 'a1' };
    const turnos = [
      { ...base, id: 'g1' },
      { ...base, id: 'g2', asistente_id: null },
      { ...base, id: 'g3', hora_inicio: '08:00' },
      { ...base, id: 'g4', estado: 'cancelada' },
      { ...base, id: 'g5', fecha: '2027-03-11' },
    ];
    expect(coberturaDeHoy(turnos, HOY, ctx)).toEqual({ total: 3, sinCobertura: 1, enRiesgo: 1, cubiertas: 1 });
  });
});

describe('contarPostulaciones', () => {
  it('cuenta las de hoy y las de la semana, que empieza el domingo', () => {
    expect(inicioDeLaSemana(HOY)).toBe('2027-03-07');
    const postulaciones = [
      { creado_en: `${HOY}T09:00:00` },
      { creado_en: '2027-03-07T09:00:00' },
      { creado_en: '2027-03-06T09:00:00' },
      { creado_en: null },
    ];
    expect(contarPostulaciones(postulaciones, HOY)).toEqual({ hoy: 1, semana: 2 });
  });
});

describe('fondoDeDona y porcentaje', () => {
  it('sin datos usa el tono neutro y con datos reparte el círculo', () => {
    expect(fondoDeDona([{ color: 'x', cantidad: 0 }])).toBe('var(--tono-neutro-fondo)');
    expect(fondoDeDona([{ color: 'a', cantidad: 1 }, { color: 'b', cantidad: 3 }])).toBe(
      'conic-gradient(a 0% 25%, b 25% 100%)',
    );
    expect(porcentaje(1, 3)).toBe(33);
    expect(porcentaje(1, 0)).toBe(0);
  });
});

describe('conNombreDelAsistente', () => {
  it('pone el nombre y deja nulo el turno sin Asistente', () => {
    const turnos = conNombreDelAsistente([{ id: 'g1', asistente_id: 'a1' }, { id: 'g2', asistente_id: null }], {
      a1: 'Ana Prueba',
    });
    expect(turnos.map((g) => g.asistente_nombre)).toEqual(['Ana Prueba', null]);
  });
});
