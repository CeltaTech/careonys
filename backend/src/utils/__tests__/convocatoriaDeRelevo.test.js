/**
 * La convocatoria de relevos: lo que se decide sin tocar la base.
 *
 *   npm test --prefix backend
 *
 * QUÉ PROTEGEN ESTOS CASOS:
 *
 *   1. QUE LA LISTA INCLUYA AL TITULAR, o que no respete el orden de grupos de la Prestadora.
 *   2. QUE LA AUTOMÁTICA LE VUELVA A PREGUNTAR A QUIEN YA FUE CONSULTADO.
 *   3. QUE SIGA PREGUNTANDO DESPUÉS DE UN «SÍ» que nadie descartó.
 *   4. QUE DE A UNO PREGUNTE A DOS, o no espere el plazo de la persona consultada.
 *   5. QUE AL TERMINARSE LA LISTA SE LE AVISE AL COORDINADOR MÁS DE UNA VEZ.
 *   6. QUE ARRANQUE CON LA CONVOCATORIA SIN CONFIRMAR, apagada o con el pedido resuelto.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

process.env.SUPABASE_URL ??= 'http://127.0.0.1:9';
prepararCredencialDePrueba();

const { grupoDe, listaDeCandidatos, proximoPaso } = await import('../convocatoriaDeRelevo.js');

const AHORA = new Date('2026-09-15T21:00:00Z');
const TITULAR = 'a0000000-0000-4000-8000-000000000000';
const A = 'a0000000-0000-4000-8000-00000000000a';
const B = 'a0000000-0000-4000-8000-00000000000b';
const C = 'a0000000-0000-4000-8000-00000000000c';

const tipos = new Map([
  [A, new Set(['emergencia'])],
  [B, new Set(['franquero'])],
]);

const CONFIG = {
  fase_automatica_activa: true,
  relevo_confirmado_at: '2026-09-01T00:00:00Z',
  convocatoria_modo: 'de_a_uno',
  convocatoria_minutos_por_persona: 10,
  convocatoria_arranque: 'inmediato',
  minutos_antes_fase_automatica: 15,
  orden_de_llamado: ['emergencia', 'franquero', 'padron'],
};
const INCIDENTE = { id: 'i1', iniciado_at: '2026-09-15T20:50:00Z', resuelto_at: null, convocatoria_sin_nadie_at: null };
const CANDIDATOS = [
  { asistenteId: A, grupo: 'emergencia', disponible: true },
  { asistenteId: B, grupo: 'franquero', disponible: true },
  { asistenteId: C, grupo: 'padron', disponible: true },
];

const paso = (cambios = {}) =>
  proximoPaso({ config: CONFIG, incidente: INCIDENTE, consultas: [], candidatos: CANDIDATOS, ahora: AHORA, ...cambios });

describe('en qué grupo cae cada Asistente', () => {
  it('el primero del orden de la Prestadora que lo nombra', () => {
    assert.equal(grupoDe(A, tipos, ['emergencia', 'padron']), 'emergencia');
    assert.equal(grupoDe(A, tipos, ['padron', 'emergencia']), 'padron');
    assert.equal(grupoDe(B, tipos, ['emergencia', 'franquero']), 'franquero');
  });

  it('sin tipo, es del Padrón', () => {
    assert.equal(grupoDe(C, tipos, ['emergencia', 'franquero', 'padron']), 'padron');
  });

  it('con un grupo que el orden no nombra, queda en el suyo', () => {
    assert.equal(grupoDe(B, tipos, ['emergencia']), 'franquero');
  });
});

describe('la lista de candidatos', () => {
  const evaluados = [
    { asistente: { id: C, nombre: 'Carla Inventada' }, puntaje: 90 },
    { asistente: { id: TITULAR, nombre: 'Titular Inventado' }, puntaje: 95 },
    { asistente: { id: B, nombre: 'Bruno Inventado', disponible: false }, puntaje: 70, bloqueado: true },
    { asistente: { id: A, nombre: 'Ana Inventada' }, puntaje: 50 },
  ];

  it('sin el titular y por grupo, en el orden de la Prestadora', () => {
    const lista = listaDeCandidatos({ evaluados, tiposPorAsistente: tipos, orden: CONFIG.orden_de_llamado, titularId: TITULAR });
    assert.deepEqual(lista.map((c) => c.asistenteId), [A, B, C]);
    assert.deepEqual(lista.map((c) => c.grupo), ['emergencia', 'franquero', 'padron']);
  });

  it('adentro de cada grupo respeta el orden de la cuenta de candidatos', () => {
    const lista = listaDeCandidatos({
      evaluados: [
        { asistente: { id: C }, puntaje: 10 },
        { asistente: { id: 'a0000000-0000-4000-8000-0000000000dd' }, puntaje: 99 },
      ],
      tiposPorAsistente: tipos,
      orden: CONFIG.orden_de_llamado,
    });
    assert.deepEqual(lista.map((c) => c.asistenteId), [C, 'a0000000-0000-4000-8000-0000000000dd']);
  });

  it('lleva si está bloqueado o no disponible, y no inventa una ponderación', () => {
    const lista = listaDeCandidatos({
      evaluados: [{ asistente: { id: B, disponible: false }, bloqueado: true, puntaje: Number.NaN }],
      tiposPorAsistente: tipos,
      orden: CONFIG.orden_de_llamado,
    });
    assert.equal(lista[0].bloqueado, true);
    assert.equal(lista[0].disponible, false);
    assert.equal(lista[0].ponderacion, null);
  });
});

describe('qué hace la convocatoria automática', () => {
  it('apagada, sin confirmar o con el pedido resuelto, nada', () => {
    assert.equal(paso({ config: { ...CONFIG, fase_automatica_activa: false } }).tipo, 'nada');
    assert.equal(paso({ config: { ...CONFIG, relevo_confirmado_at: null } }).tipo, 'nada');
    assert.equal(paso({ incidente: { ...INCIDENTE, resuelto_at: '2026-09-15T20:59:00Z' } }).tipo, 'nada');
  });

  it('de a uno, le pregunta sólo al primero, con su plazo', () => {
    const { tipo, a } = paso();
    assert.equal(tipo, 'preguntar');
    assert.equal(a.length, 1);
    assert.equal(a[0].asistenteId, A);
    assert.equal(a[0].rol, 'emergencia');
    assert.equal(a[0].lugar, 1);
    assert.equal(a[0].plazoVence, new Date(AHORA.getTime() + 10 * 60000).toISOString());
  });

  it('de a uno, mientras la persona consultada está en su plazo, espera', () => {
    const consultas = [{ asistente_id: A, origen: 'automatica', respuesta: null, plazo_vence_at: '2026-09-15T21:05:00Z' }];
    assert.equal(paso({ consultas }).tipo, 'esperar');
  });

  it('de a uno, vencido el plazo, pasa al próximo y no le vuelve a preguntar al anterior', () => {
    const consultas = [{ asistente_id: A, origen: 'automatica', respuesta: null, plazo_vence_at: '2026-09-15T20:55:00Z' }];
    const { tipo, a } = paso({ consultas });
    assert.equal(tipo, 'preguntar');
    assert.deepEqual(a.map((x) => x.asistenteId), [B]);
  });

  it('un «no» pasa al próximo', () => {
    const consultas = [{ asistente_id: A, origen: 'automatica', respuesta: 'no_disponible' }];
    assert.deepEqual(paso({ consultas }).a.map((x) => x.asistenteId), [B]);
  });

  it('un «sí» la detiene; descartado, sigue', () => {
    const si = { asistente_id: A, origen: 'automatica', respuesta: 'disponible', descartada_at: null };
    assert.equal(paso({ consultas: [si] }).tipo, 'detenida');
    const descartado = { ...si, descartada_at: '2026-09-15T20:58:00Z' };
    assert.deepEqual(paso({ consultas: [descartado] }).a.map((x) => x.asistenteId), [B]);
  });

  it('no le pregunta a quien ya consultó el Coordinador', () => {
    const consultas = [{ asistente_id: A, origen: 'coordinador', respuesta: null, plazo_vence_at: null }];
    assert.deepEqual(paso({ consultas }).a.map((x) => x.asistenteId), [B]);
  });

  it('todos juntos, le pregunta a todos los que quedan, sin plazo', () => {
    const config = { ...CONFIG, convocatoria_modo: 'todos_juntos' };
    const consultas = [{ asistente_id: B, origen: 'automatica', respuesta: 'no_disponible' }];
    const { tipo, a } = paso({ config, consultas });
    assert.equal(tipo, 'preguntar');
    assert.deepEqual(a.map((x) => x.asistenteId), [A, C]);
    assert.ok(a.every((x) => x.plazoVence === null));
  });

  it('todos juntos, con todos consultados y alguno sin contestar, espera', () => {
    const config = { ...CONFIG, convocatoria_modo: 'todos_juntos' };
    const consultas = CANDIDATOS.map((c, i) => ({
      asistente_id: c.asistenteId,
      origen: 'automatica',
      respuesta: i === 0 ? null : 'no_disponible',
      plazo_vence_at: null,
    }));
    assert.equal(paso({ config, consultas }).tipo, 'esperar');
  });

  it('se salta a quien no está disponible, está bloqueado o es de un grupo que el orden no nombra', () => {
    const config = { ...CONFIG, orden_de_llamado: ['franquero', 'padron'] };
    const candidatos = [
      { asistenteId: A, grupo: 'emergencia', disponible: true },
      { asistenteId: B, grupo: 'franquero', disponible: false },
      { asistenteId: C, grupo: 'padron', disponible: true, bloqueado: true },
    ];
    assert.equal(paso({ config, candidatos }).tipo, 'sin_nadie');
  });

  it('terminada la lista sin un «sí», avisa una sola vez', () => {
    const consultas = CANDIDATOS.map((c) => ({ asistente_id: c.asistenteId, origen: 'automatica', respuesta: 'no_disponible' }));
    assert.equal(paso({ consultas }).tipo, 'sin_nadie');
    const yaAvisado = { ...INCIDENTE, convocatoria_sin_nadie_at: '2026-09-15T20:59:00Z' };
    assert.equal(paso({ consultas, incidente: yaAvisado }).tipo, 'nada');
  });

  it('sin la lista armada, la pide', () => {
    assert.equal(paso({ candidatos: null }).tipo, 'necesita_candidatos');
  });

  it('«si no actúa el Coordinador»: espera los minutos, y no arranca si el Coordinador ya convocó', () => {
    const config = { ...CONFIG, convocatoria_arranque: 'si_no_actua' };
    assert.equal(paso({ config }).tipo, 'nada');
    const despues = new Date('2026-09-15T21:06:00Z');
    assert.equal(paso({ config, ahora: despues }).tipo, 'preguntar');
    const consultas = [{ asistente_id: C, origen: 'coordinador', respuesta: null }];
    assert.equal(paso({ config, ahora: despues, consultas }).tipo, 'nada');
  });
});
