import test from 'node:test';
import assert from 'node:assert/strict';
import { filasSembradas } from '../../i18n/__tests__/mensajesSembrados.js';
import { sembrarMensajesDelSistema } from '../../i18n/mensajesDelSistema.js';
import { IDIOMAS_SOPORTADOS } from '../../i18n/idiomas.js';
import { mensajeDelSistema } from '../../i18n/avisos.js';
import { AUTORIZACION_DE_SIGNOS_VITALES } from '../autorizacionDeSignosVitales.js';
import { AUTORIZACION_DATOS_EN_EL_EXTERIOR } from '../datosEnElExterior.js';
import { EVENTO_AUTORIZACION_REVOCADA, datosDelAviso } from '../avisoRevocacionDeAutorizacion.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const PEDIDO = { prestadoraId: PRESTADORA, pacienteId: 'paciente-1', usuarioId: 'usuario-1' };

/** Una base de mentira: anota cada consulta con sus filtros y contesta lo que diga `contestar`. */
function baseFalsa(contestar) {
  const consultas = [];
  const db = {
    from(tabla) {
      const consulta = { tabla, filtros: {} };
      consultas.push(consulta);
      const cadena = {
        select: () => cadena,
        eq: (columna, valor) => { consulta.filtros[columna] = valor; return cadena; },
        in: (columna, valor) => { consulta.filtros[columna] = valor; return cadena; },
        is: (columna, valor) => { consulta.filtros[columna] = valor; return cadena; },
        maybeSingle: () => cadena,
        then: (bien, mal) => Promise.resolve(contestar(consulta)).then(bien, mal),
      };
      return cadena;
    },
  };
  return { db, consultas };
}

const conServicios = (servicios) => baseFalsa(({ tabla, filtros }) => {
  if (tabla === 'servicios') return { data: servicios, error: null };
  if (tabla === 'pacientes') return { data: { id: 'paciente-1', cliente_id: 'cliente-1' }, error: null };
  if (Array.isArray(filtros.id)) return { data: filtros.id.map((id) => ({ id, email: `${id}@ejemplo.test`, telefono: null })), error: null };
  return { data: { nombre: 'Ana Gómez' }, error: null };
});

test('cada autorización tiene su mensaje, con quién revocó y de qué Paciente, en los tres idiomas', () => {
  sembrarMensajesDelSistema(filasSembradas());
  for (const idioma of IDIOMAS_SOPORTADOS) {
    const mensajes = [AUTORIZACION_DE_SIGNOS_VITALES, AUTORIZACION_DATOS_EN_EL_EXTERIOR].map(({ textoDeLaRevocacion }) =>
      mensajeDelSistema(EVENTO_AUTORIZACION_REVOCADA, idioma,
        { autorizacion: textoDeLaRevocacion, cliente: 'Ana Gómez', paciente: 'Luis Gómez' }, PRESTADORA));
    for (const { asunto, texto } of mensajes) {
      assert.ok(asunto, idioma);
      assert.ok(texto.includes('Ana Gómez') && texto.includes('Luis Gómez'), `${idioma}: ${texto}`);
      assert.doesNotMatch(texto, /[{}]|undefined/);
    }
    assert.notEqual(mensajes[0].texto, mensajes[1].texto, idioma);
  }
});

test('avisa a cada Coordinador de los Servicios vigentes una sola vez, y sólo de esa Prestadora', async () => {
  const { db, consultas } = conServicios([
    { coordinador_id: 'coord-1' }, { coordinador_id: 'coord-1' }, { coordinador_id: 'coord-2' }, { coordinador_id: null },
  ]);

  const { cliente, coordinadores } = await datosDelAviso(db, PEDIDO);

  assert.equal(cliente, 'Ana Gómez');
  assert.deepEqual(coordinadores.map((c) => c.id), ['coord-1', 'coord-2']);
  assert.ok(consultas.every((c) => c.filtros.prestadora_id === PRESTADORA));
  const servicios = consultas.find((c) => c.tabla === 'servicios');
  assert.deepEqual(servicios.filtros, { prestadora_id: PRESTADORA, cliente_id: 'cliente-1', estado: 'vigente' });
  assert.equal(consultas.at(-1).filtros.desactivada_en, null);
  assert.ok('desactivada_en' in consultas.at(-1).filtros);
});

test('sin Coordinador no busca a ninguno', async () => {
  const { db, consultas } = conServicios([]);

  assert.deepEqual((await datosDelAviso(db, PEDIDO)).coordinadores, []);
  assert.equal(consultas.filter((c) => c.tabla === 'usuarios').length, 1);
});

test('si la base falla, el error sale en vez de dar por buena una lista vacía', async () => {
  const { db } = baseFalsa(() => ({ data: null, error: new Error('falla inventada') }));

  await assert.rejects(() => datosDelAviso(db, PEDIDO), /falla inventada/);
});
