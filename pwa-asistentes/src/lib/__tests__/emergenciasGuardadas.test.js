/**
 * Lo guardado en el teléfono para avisar una emergencia: de quién es, qué se manda y a quién se llama.
 *
 *   npm test --prefix pwa-asistentes
 */
import { test } from 'node:test';
import { strict as assert } from 'node:assert';

const deposito = new Map();
globalThis.localStorage = {
  getItem: (clave) => deposito.get(clave) ?? null,
  setItem: (clave, valor) => deposito.set(clave, valor),
};

const {
  alCambiarLoGuardado, anotarEmergencias, aQuienLlamar, datosDeLaEmergencia, emergenciasDe, loGuardado, nombreDeLaSituacion,
} = await import('../emergenciasGuardadas.js');

const INCENDIO = {
  id: 's-1', nombre: 'Incendio', i18n: { 'es-AR': 'Incendio', en: 'Fire' }, pide_detalle: false, servicio_de_emergencia: 'bomberos',
};
const OTRAS = { id: 's-2', nombre: 'Otras', i18n: null, pide_detalle: true, servicio_de_emergencia: null };
const TELEFONOS = { salud: '107', bomberos: '100', policia: null };

test('queda en el teléfono y avisa a la pantalla que ya estaba abierta', () => {
  let avisos = 0;
  const dejarDeOir = alCambiarLoGuardado(() => { avisos += 1; });
  anotarEmergencias({ telefono: '1', telefonos: TELEFONOS, situaciones: [INCENDIO] }, 'ana');
  dejarDeOir();
  assert.equal(avisos, 1);
  assert.deepEqual(JSON.parse([...deposito.values()][0]), loGuardado());
  assert.equal(loGuardado(), loGuardado(), 'mientras no cambie es el mismo objeto');
});

test('sólo se le muestra a la cuenta que la recibió', () => {
  assert.deepEqual(emergenciasDe(loGuardado(), 'ana').situaciones, [INCENDIO]);
  assert.deepEqual(emergenciasDe(loGuardado(), 'luis').situaciones, []);
  assert.deepEqual(emergenciasDe(loGuardado(), undefined).situaciones, []);
  assert.deepEqual(emergenciasDe({ telefonos: {}, situaciones: [INCENDIO] }, undefined).situaciones, []);
  assert.deepEqual(emergenciasDe(null, 'ana').situaciones, []);
});

test('un servidor que todavía no manda la lista deja el texto libre', () => {
  anotarEmergencias({ telefono: '1' }, 'ana');
  assert.deepEqual(emergenciasDe(loGuardado(), 'ana'), { duenoId: 'ana', telefonos: {}, situaciones: [] });
});

test('el nombre sale en el idioma de la pantalla, y si no está, el que mandó el servidor', () => {
  assert.equal(nombreDeLaSituacion(INCENDIO, 'en'), 'Fire');
  assert.equal(nombreDeLaSituacion(INCENDIO, 'pt-BR'), 'Incendio');
  assert.equal(nombreDeLaSituacion(OTRAS, 'en'), 'Otras');
});

test('lo que se manda lleva la situación, su nombre y si el teléfono pedía detalle', () => {
  const acto = { ocurridoAt: '2027-06-02T10:00:00.000Z', clienteUuid: 'u-1' };
  assert.deepEqual(datosDeLaEmergencia({ situacion: INCENDIO, detalle: '', ...acto }), {
    situacion_id: 's-1', situacion_nombre: 'Incendio', sin_pedir_detalle: true, detalle: '',
    ocurrido_at: acto.ocurridoAt, clienteUuid: 'u-1',
  });
  assert.equal(datosDeLaEmergencia({ situacion: OTRAS, detalle: ' algo ', ...acto }).sin_pedir_detalle, false);
  assert.deepEqual(datosDeLaEmergencia({ situacion: null, detalle: ' algo ', ...acto }), {
    detalle: 'algo', ocurrido_at: acto.ocurridoAt, clienteUuid: 'u-1',
  });
});

test('se llama al servicio de la situación y, si no hay, a la Prestadora', () => {
  const llamar = (situacion, telefonoDeLaPrestadora = '4444') =>
    aQuienLlamar({ situacion, telefonos: TELEFONOS, telefonoDeLaPrestadora });
  assert.deepEqual(llamar(INCENDIO), { servicio: 'bomberos', telefono: '100' });
  assert.deepEqual(llamar({ ...INCENDIO, servicio_de_emergencia: 'policia' }), { servicio: null, telefono: '4444' });
  assert.deepEqual(llamar(OTRAS), { servicio: null, telefono: '4444' });
  assert.deepEqual(llamar(null), { servicio: null, telefono: '4444' });
  assert.equal(llamar(null, null), null);
});
