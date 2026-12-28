/**
 * El aviso legal de la vía de medicación: se muestra cuando la indicación se puede aceptar —nadie
 * asignado— y la vía pide habilitación, es decir, algún tipo de Asistente activo la tiene
 * prohibida. La oral no lleva aviso. Todo con datos inventados.
 *
 *   npm test --prefix backend
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { laViaPideElAviso, laViaPideHabilitacion, medicacionVigenteDelPaciente } from '../medicacionIndicaciones.js';

const PRESTADORA = 'pre-1';

describe('medicacionVigenteDelPaciente', () => {
  /** Una base inventada que contesta siempre lo mismo a la única consulta. */
  const pedir = (respuesta) => {
    const consulta = { then: (listo) => listo(respuesta) };
    for (const paso of ['select', 'eq', 'lte', 'or', 'order']) consulta[paso] = () => consulta;
    return medicacionVigenteDelPaciente({ from: () => consulta }, PRESTADORA, 'pac-1', '2026-08-01');
  };

  it('una falla de lectura corta: no pasa por «no toma medicación»', async () => {
    await assert.rejects(() => pedir({ data: null, error: { message: 'la base no contestó' } }), /la base no contestó/);
  });

  it('sin indicaciones vigentes devuelve una lista vacía', async () => {
    assert.deepEqual(await pedir({ data: [], error: null }), []);
  });
});

/**
 * Una conexión inventada: dos tipos de Asistente; el cuidador tiene una prohibición que alcanza a
 * la vía subcutánea, y el enfermero ninguna.
 */
function conexion({ fallaTipos = false, fallaProhibiciones = false } = {}) {
  const respuestas = {
    prestadoras: { data: { pais: 'AR' }, error: null },
    tipos_asistente: fallaTipos
      ? { data: null, error: { message: 'sin permiso' } }
      : { data: [{ id: 'tipo-cuidador' }, { id: 'tipo-enfermero' }], error: null },
    vias_que_alcanza_la_prohibicion: { data: [{ via_administracion_id: 'via-subcutanea' }], error: null },
  };
  return {
    from(nombre) {
      const filtros = {};
      const consulta = {
        select: () => consulta,
        eq(columna, valor) {
          filtros[columna] = valor;
          return consulta;
        },
        in: () => consulta,
        or: () => consulta,
        maybeSingle: async () => respuestas[nombre],
        then(ok) {
          if (nombre === 'tareas_tipo_asistente') {
            if (fallaProhibiciones) return ok({ data: null, error: { message: 'sin permiso' } });
            const propias = filtros.tipo_asistente_id === 'tipo-cuidador' ? [{ id: 'prohibicion-1' }] : [];
            return ok({ data: propias, error: null });
          }
          return ok(respuestas[nombre]);
        },
      };
      return consulta;
    },
  };
}

describe('laViaPideHabilitacion', () => {
  it('la vía que algún tipo tiene prohibida pide habilitación', async () => {
    assert.equal(await laViaPideHabilitacion(conexion(), PRESTADORA, 'via-subcutanea'), true);
  });

  it('la oral, que ningún tipo tiene prohibida, no la pide', async () => {
    assert.equal(await laViaPideHabilitacion(conexion(), PRESTADORA, 'via-oral'), false);
  });

  it('sin vía elegida no la pide', async () => {
    assert.equal(await laViaPideHabilitacion(conexion(), PRESTADORA, null), false);
  });

  it('si no se pueden leer los tipos, contesta que sí', async () => {
    assert.equal(await laViaPideHabilitacion(conexion({ fallaTipos: true }), PRESTADORA, 'via-oral'), true);
  });

  it('si no se pueden leer las prohibiciones, contesta que sí', async () => {
    assert.equal(await laViaPideHabilitacion(conexion({ fallaProhibiciones: true }), PRESTADORA, 'via-oral'), true);
  });
});

describe('laViaPideElAviso', () => {
  it('avisa sin nadie asignado y con una vía que pide habilitación', () => {
    assert.equal(laViaPideElAviso({ hayAsignados: false, alguienPuede: false }, true), true);
  });

  it('no avisa con una vía que no pide habilitación', () => {
    assert.equal(laViaPideElAviso({ hayAsignados: false, alguienPuede: false }, false), false);
  });

  it('no avisa con asignados: ahí puede alguno o se rechaza', () => {
    assert.equal(laViaPideElAviso({ hayAsignados: true, alguienPuede: true }, true), false);
    assert.equal(laViaPideElAviso({ hayAsignados: true, alguienPuede: false }, true), false);
  });
});
