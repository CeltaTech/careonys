// Los derechos sobre los datos, sin pantalla.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si el pedido manda la persona propia, si la persona
// elegida no es la de quien usa la aplicación, si la solicitud nueva no queda arriba o se repite, si
// un estado, un lugar o una categoría desconocidos se muestran como código, o si el archivo bajado
// pierde los datos, alguna de estas falla.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  archivoDeDatos,
  categoriasDelAcceso,
  conLaSolicitudNueva,
  cuerpoDelPedido,
  estadoDeLaSolicitud,
  lugarDelAcceso,
  nombreDeLaPersona,
  personaPorOmision,
  quienAccedio,
} from '../derechosDeLaPersona.js';

const TEXTOS = {
  usted: 'Usted',
  sistema: 'Sistema',
  estados: { pendiente: 'Pendiente', respondida: 'Respondida' },
  lugares: { panel: 'Panel', aplicacion_clientes: 'Aplicación de Clientes', sistema: 'Sistema' },
  categorias: { alertas: 'Alertas', reportes: 'Reportes', otra: 'Otra información de salud' },
};

const PROPIA = { id: 'a', nombre: 'Ana Prueba', propia: true };
const PACIENTE = { id: 'b', nombre: 'Beto Prueba', propia: false };

test('la persona propia se nombra «usted» y la sin nombre lleva guion', () => {
  assert.equal(nombreDeLaPersona(PROPIA, TEXTOS), 'Usted');
  assert.equal(nombreDeLaPersona(PACIENTE, TEXTOS), 'Beto Prueba');
  assert.equal(nombreDeLaPersona({ id: 'c', nombre: null, propia: false }, TEXTOS), '—');
});

test('viene elegida quien usa la aplicación, aunque no sea la primera', () => {
  assert.equal(personaPorOmision([PACIENTE, PROPIA]), 'a');
  assert.equal(personaPorOmision([PACIENTE]), 'b');
  assert.equal(personaPorOmision([]), '');
});

test('el pedido lleva la persona sólo cuando es un Paciente', () => {
  assert.deepEqual(cuerpoDelPedido('acceso', 'a', [PROPIA, PACIENTE]), { tipo: 'acceso' });
  assert.deepEqual(cuerpoDelPedido('acceso', 'b', [PROPIA, PACIENTE]), { tipo: 'acceso', persona_id: 'b' });
  assert.deepEqual(cuerpoDelPedido('acceso', 'zzz', [PROPIA, PACIENTE]), { tipo: 'acceso' });
});

test('la solicitud nueva queda arriba y no se repite', () => {
  const viejas = [{ id: '1' }, { id: '2' }];
  assert.deepEqual(conLaSolicitudNueva(viejas, { id: '3' }).map((s) => s.id), ['3', '1', '2']);
  assert.deepEqual(conLaSolicitudNueva(viejas, { id: '2' }).map((s) => s.id), ['2', '1']);
});

test('un estado desconocido no se muestra como código', () => {
  assert.equal(estadoDeLaSolicitud('pendiente', TEXTOS), 'Pendiente');
  assert.equal(estadoDeLaSolicitud('inventado', TEXTOS), '—');
  assert.equal(estadoDeLaSolicitud('toString', TEXTOS), '—');
});

test('el acceso sin persona es del sistema, y el lugar desconocido también', () => {
  assert.equal(quienAccedio({ quien: 'Carla Prueba' }, TEXTOS), 'Carla Prueba');
  assert.equal(quienAccedio({ quien: null }, TEXTOS), 'Sistema');
  assert.equal(lugarDelAcceso({ lugar: 'panel' }, TEXTOS.lugares), 'Panel');
  assert.equal(lugarDelAcceso({ lugar: 'otro_lado' }, TEXTOS.lugares), 'Sistema');
});

test('las categorías sin nombre caen en «otra» y no se repiten', () => {
  assert.deepEqual(
    categoriasDelAcceso({ categorias: ['alertas', 'desconocida', 'reportes', 'alertas', 'otra_mas'] }, TEXTOS.categorias),
    ['Alertas', 'Otra información de salud', 'Reportes'],
  );
  assert.deepEqual(categoriasDelAcceso({ categorias: null }, TEXTOS.categorias), []);
});

test('el archivo bajado conserva los datos', async () => {
  const datos = { nombre: 'Ana Prueba', pacientes_del_cliente: [{ nombre: 'Beto Prueba' }] };
  const archivo = archivoDeDatos(datos);
  assert.match(archivo.type, /^application\/json/);
  assert.deepEqual(JSON.parse(await archivo.text()), datos);
});
