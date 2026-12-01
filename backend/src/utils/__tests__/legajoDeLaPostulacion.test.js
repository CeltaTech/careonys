// Lo que la persona cargó en su postulación llega a su Legajo al incorporarla.
//
// Se prueba con una base de mentira hecha a mano: cada consulta queda anotada con su tabla, lo que
// pidió y con qué filtros, y contesta lo que la prueba le preparó. Así se ve qué fila va a qué
// lugar del Legajo, que nada se escribe en otra Prestadora y que cualquier falla corta el camino.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEPOSITO_FOTOS_DE_POSTULACIONES,
  DEPOSITO_FOTOS_DEL_LEGAJO,
  clavesDeDisponibilidad,
  copiarLaFoto,
  datosDelLegajo,
  domicilioDelLegajo,
  llevarAlLegajo,
  nombreCompleto,
  quitarLaFotoCopiada,
  referenciasDelLegajo,
  rutaDeLaFotoDePostulacion,
  valorDelLegajo,
} from '../legajoDeLaPostulacion.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const OTRA_PRESTADORA = '22222222-2222-4222-8222-222222222222';
const ASISTENTE = '33333333-3333-4333-8333-333333333333';
const TIPO = '44444444-4444-4444-8444-444444444444';
const ESPECIALIDAD_DEL_TIPO = '55555555-5555-4555-8555-555555555555';
const ESPECIALIDAD_DE_OTRO_TIPO = '66666666-6666-4666-8666-666666666666';
const ZONA_NORTE = '77777777-7777-4777-8777-777777777777';
const ZONA_SUR = '88888888-8888-4888-8888-888888888888';

const POSTULACION = {
  nombre: ' Ana ',
  apellido: 'Pérez',
  telefono: '+5491100000000',
  email: 'ana@ejemplo.test',
  fecha_nacimiento: '1990-05-04',
  nacionalidad: 'AR',
  obra_social: 'Obra social de prueba',
  situacion_fiscal: 'monotributo',
  experiencia_clinica: ['alzheimer', 'alzheimer', 'acv'],
  estudios: [{ titulo: 'Auxiliar de enfermería' }],
  experiencia_laboral: [{ lugar: 'Clínica de prueba' }],
  distancia_maxima_km: 15,
  disponibilidad: ['manana', ' tarde ', 'manana'],
  disponible_urgencias: true,
  disponible_con_retiro: false,
  disponible_sin_retiro: 'si',
  especialidades: [ESPECIALIDAD_DEL_TIPO, ESPECIALIDAD_DE_OTRO_TIPO],
  zonas: [ZONA_NORTE, ZONA_SUR],
  referencias_laborales: [
    { nombre: 'Carla Gómez', telefono: '1144445555', vinculo: 'Supervisora' },
    { nombre: 'Sin teléfono', telefono: '' },
    { nombre: '', telefono: '1199998888' },
  ],
  domicilio: 'Calle Falsa 123',
  localidad: 'Banfield',
  lat: -34.74,
  lng: -58.39,
  foto_perfil_url: `${PRESTADORA}/foto-ana.jpg`,
  honorario_pretendido: 4500,
  moneda: 'ARS',
};

/**
 * Una base de mentira. `contestar(llamada)` devuelve `{ data, error }` para cada consulta.
 * Cada llamada anota: tabla, operación, cuerpo y filtros.
 */
function baseDeMentira(contestar = () => ({ data: null, error: null })) {
  const llamadas = [];
  const consulta = (tabla) => {
    const llamada = { tabla, operacion: null, cuerpo: null, filtros: [] };
    const cadena = {
      select(columnas) { if (!llamada.operacion) llamada.operacion = 'select'; llamada.columnas = columnas; return cadena; },
      insert(cuerpo) { llamada.operacion = 'insert'; llamada.cuerpo = cuerpo; return cadena; },
      update(cuerpo) { llamada.operacion = 'update'; llamada.cuerpo = cuerpo; return cadena; },
      delete() { llamada.operacion = 'delete'; return cadena; },
      eq(columna, valor) { llamada.filtros.push(['eq', columna, valor]); return cadena; },
      in(columna, valores) { llamada.filtros.push(['in', columna, valores]); return cadena; },
      then(resolver, rechazar) {
        llamadas.push(llamada);
        return Promise.resolve(contestar(llamada)).then(resolver, rechazar);
      },
    };
    return cadena;
  };
  return { llamadas, from: consulta };
}

/** Un depósito de mentira: anota lo que baja, sube y borra. */
function depositoDeMentira({ archivo = null, errorLectura = null, errorSubida = null, errorBorrado = null } = {}) {
  const movimientos = [];
  return {
    movimientos,
    storage: {
      from(deposito) {
        return {
          async download(ruta) {
            movimientos.push({ accion: 'bajar', deposito, ruta });
            return { data: errorLectura ? null : archivo, error: errorLectura };
          },
          async upload(ruta, contenido, opciones) {
            movimientos.push({ accion: 'subir', deposito, ruta, contenido, opciones });
            return { data: errorSubida ? null : { path: ruta }, error: errorSubida };
          },
          async remove(rutas) {
            movimientos.push({ accion: 'borrar', deposito, rutas });
            return { data: null, error: errorBorrado };
          },
        };
      },
    },
  };
}

const filtro = (llamada, columna) => llamada.filtros.find(([, c]) => c === columna)?.[2];

// --------------------------------------------------------------------------------------------
// Los datos que van al Legajo mismo.
// --------------------------------------------------------------------------------------------

test('el nombre del Legajo junta nombre y apellido', () => {
  assert.equal(nombreCompleto(POSTULACION), 'Ana Pérez');
  assert.equal(nombreCompleto({ nombre: 'Ana' }), 'Ana');
});

test('los horarios se guardan sin repetir, y sin ninguno quedan nulos', () => {
  assert.deepEqual(clavesDeDisponibilidad(['manana', ' tarde ', 'manana', '']), ['manana', 'tarde']);
  assert.equal(clavesDeDisponibilidad([]), null);
  assert.equal(clavesDeDisponibilidad(undefined), null);
});

test('cada dato de la postulación va a su columna del Legajo', () => {
  assert.deepEqual(datosDelLegajo(POSTULACION), {
    nombre: 'Ana Pérez',
    telefono: '+5491100000000',
    email: 'ana@ejemplo.test',
    fecha_nacimiento: '1990-05-04',
    nacionalidad: 'AR',
    obra_social: 'Obra social de prueba',
    situacion_fiscal: 'monotributo',
    experiencia_clinica: ['alzheimer', 'acv'],
    estudios: [{ titulo: 'Auxiliar de enfermería' }],
    experiencia_laboral: [{ lugar: 'Clínica de prueba' }],
    distancia_maxima_km: 15,
    disponibilidad: ['manana', 'tarde'],
    disponible_urgencias: true,
    disponible_con_retiro: false,
    // Sólo un sí de verdad cuenta como sí.
    disponible_sin_retiro: false,
  });
});

test('una postulación con lo mínimo deja vacías las listas y nulos los textos', () => {
  const datos = datosDelLegajo({ nombre: 'Ana', apellido: 'Pérez' });
  assert.equal(datos.obra_social, null);
  assert.deepEqual(datos.experiencia_clinica, []);
  assert.deepEqual(datos.estudios, []);
  assert.deepEqual(datos.experiencia_laboral, []);
  assert.equal(datos.disponibilidad, null);
  assert.equal(datos.disponible_urgencias, false);
});

test('sólo se copian las referencias con nombre y teléfono, pendientes de llamar', () => {
  assert.deepEqual(referenciasDelLegajo(POSTULACION, { prestadoraId: PRESTADORA, asistenteId: ASISTENTE }), [{
    prestadora_id: PRESTADORA,
    asistente_id: ASISTENTE,
    nombre: 'Carla Gómez',
    telefono: '1144445555',
    vinculo: 'Supervisora',
    resultado: 'pendiente',
  }]);
});

test('el domicilio lleva la localidad escrita y la ubicación sólo si está entera', () => {
  const ids = { prestadoraId: PRESTADORA, asistenteId: ASISTENTE };
  assert.deepEqual(domicilioDelLegajo(POSTULACION, ids), {
    asistente_id: ASISTENTE,
    prestadora_id: PRESTADORA,
    domicilio: 'Calle Falsa 123, Banfield',
    lat: -34.74,
    lng: -58.39,
  });
  assert.deepEqual(domicilioDelLegajo({ localidad: 'Banfield', lat: -34 }, ids), {
    asistente_id: ASISTENTE, prestadora_id: PRESTADORA, domicilio: 'Banfield', lat: null, lng: null,
  });
  assert.equal(domicilioDelLegajo({}, ids), null);
});

test('el honorario pretendido pasa a ser el valor por hora del Legajo, con su moneda', () => {
  assert.deepEqual(valorDelLegajo(POSTULACION, { prestadoraId: PRESTADORA, asistenteId: ASISTENTE }), {
    asistente_id: ASISTENTE, prestadora_id: PRESTADORA, valor_hora: 4500, moneda: 'ARS',
  });
});

test('sin honorario, o sin moneda, no hay valor en el Legajo', () => {
  const ids = { prestadoraId: PRESTADORA, asistenteId: ASISTENTE };
  assert.equal(valorDelLegajo({ ...POSTULACION, honorario_pretendido: null }, ids), null);
  assert.equal(valorDelLegajo({ ...POSTULACION, honorario_pretendido: 0 }, ids), null);
  assert.equal(valorDelLegajo({ ...POSTULACION, moneda: null }, ids), null);
  assert.equal(valorDelLegajo({ ...POSTULACION, moneda: '  ' }, ids), null);
});

test('la foto sólo se toma de la carpeta de esta Prestadora', () => {
  assert.equal(rutaDeLaFotoDePostulacion(POSTULACION, PRESTADORA), `${PRESTADORA}/foto-ana.jpg`);
  assert.equal(rutaDeLaFotoDePostulacion({ foto_perfil_url: `${OTRA_PRESTADORA}/x.jpg` }, PRESTADORA), null);
  assert.equal(rutaDeLaFotoDePostulacion({ foto_perfil_url: `${PRESTADORA}/../${OTRA_PRESTADORA}/x.jpg` }, PRESTADORA), null);
  assert.equal(rutaDeLaFotoDePostulacion({ foto_perfil_url: `${PRESTADORA}//x.jpg` }, PRESTADORA), null);
  assert.equal(rutaDeLaFotoDePostulacion({ foto_perfil_url: 'https://afuera.test/x.jpg' }, PRESTADORA), null);
  assert.equal(rutaDeLaFotoDePostulacion({ foto_perfil_url: `${PRESTADORA}` }, PRESTADORA), null);
  assert.equal(rutaDeLaFotoDePostulacion({}, PRESTADORA), null);
});

// --------------------------------------------------------------------------------------------
// Las filas que cuelgan del Legajo.
// --------------------------------------------------------------------------------------------

function contestacionesDeLaPrestadora(llamada) {
  if (llamada.tabla === 'especialidades' && llamada.operacion === 'select') {
    // Como la base: sólo devuelve las del tipo pedido.
    return { data: filtro(llamada, 'tipo_asistente_id') === TIPO ? [{ id: ESPECIALIDAD_DEL_TIPO }] : [], error: null };
  }
  if (llamada.tabla === 'zona_lugares' && llamada.operacion === 'select') {
    return { data: [{ lugar_id: 'lugar-a' }, { lugar_id: 'lugar-b' }, { lugar_id: 'lugar-a' }], error: null };
  }
  return { data: null, error: null };
}

test('especialidades, lugares, referencias, domicilio y valor llegan al Legajo en esta Prestadora', async () => {
  const db = baseDeMentira(contestacionesDeLaPrestadora);
  await llevarAlLegajo(db, {
    postulacion: POSTULACION, prestadoraId: PRESTADORA, asistenteId: ASISTENTE, tipoAsistenteId: TIPO,
  });

  const [buscarEspecialidades, anotarEspecialidades, buscarLugares, borrarLugares, anotarLugares,
    anotarReferencias, anotarDomicilio, anotarValor] = db.llamadas;

  assert.equal(buscarEspecialidades.tabla, 'especialidades');
  assert.equal(filtro(buscarEspecialidades, 'prestadora_id'), PRESTADORA);
  assert.deepEqual(filtro(buscarEspecialidades, 'id'), [ESPECIALIDAD_DEL_TIPO, ESPECIALIDAD_DE_OTRO_TIPO]);
  assert.equal(anotarEspecialidades.tabla, 'especialidades_asistente');
  assert.deepEqual(anotarEspecialidades.cuerpo, [
    { prestadora_id: PRESTADORA, asistente_id: ASISTENTE, especialidad_id: ESPECIALIDAD_DEL_TIPO },
  ]);

  assert.equal(buscarLugares.tabla, 'zona_lugares');
  assert.equal(filtro(buscarLugares, 'prestadora_id'), PRESTADORA);
  assert.deepEqual(filtro(buscarLugares, 'zona_id'), [ZONA_NORTE, ZONA_SUR]);
  assert.equal(borrarLugares.operacion, 'delete');
  assert.equal(anotarLugares.tabla, 'asistente_lugares');
  assert.deepEqual(anotarLugares.cuerpo, [
    { asistente_id: ASISTENTE, lugar_id: 'lugar-a', prestadora_id: PRESTADORA },
    { asistente_id: ASISTENTE, lugar_id: 'lugar-b', prestadora_id: PRESTADORA },
  ]);

  assert.equal(anotarReferencias.tabla, 'referencias_laborales_asistente');
  assert.equal(anotarReferencias.cuerpo.length, 1);
  assert.equal(anotarDomicilio.tabla, 'domicilio_asistente');
  assert.equal(anotarDomicilio.cuerpo.domicilio, 'Calle Falsa 123, Banfield');
  assert.equal(anotarValor.tabla, 'remuneraciones_asistente');
  assert.equal(anotarValor.operacion, 'insert');
  assert.deepEqual(anotarValor.cuerpo, {
    asistente_id: ASISTENTE, prestadora_id: PRESTADORA, valor_hora: 4500, moneda: 'ARS',
  });

  for (const llamada of db.llamadas) {
    const filas = [].concat(llamada.cuerpo ?? []);
    for (const fila of filas) assert.equal(fila.prestadora_id, PRESTADORA, `${llamada.tabla} sin la Prestadora`);
  }
  assert.equal(db.llamadas.length, 8);
});

test('una postulación sin especialidades, zonas, referencias ni domicilio no escribe nada', async () => {
  const db = baseDeMentira();
  await llevarAlLegajo(db, {
    postulacion: { nombre: 'Ana' }, prestadoraId: PRESTADORA, asistenteId: ASISTENTE, tipoAsistenteId: TIPO,
  });
  assert.equal(db.llamadas.length, 0);
});

test('si ninguna especialidad es del tipo elegido, no se anota ninguna', async () => {
  const db = baseDeMentira(contestacionesDeLaPrestadora);
  await llevarAlLegajo(db, {
    postulacion: { especialidades: [ESPECIALIDAD_DE_OTRO_TIPO] },
    prestadoraId: PRESTADORA, asistenteId: ASISTENTE, tipoAsistenteId: 'otro-tipo',
  });
  assert.deepEqual(db.llamadas.map((l) => `${l.operacion} ${l.tabla}`), ['select especialidades']);
});

test('si la base rechaza una fila, el error corta el camino y no se sigue escribiendo', async () => {
  const db = baseDeMentira((llamada) => (llamada.tabla === 'referencias_laborales_asistente'
    ? { data: null, error: { message: 'permission denied for table referencias_laborales_asistente' } }
    : contestacionesDeLaPrestadora(llamada)));
  await assert.rejects(llevarAlLegajo(db, {
    postulacion: POSTULACION, prestadoraId: PRESTADORA, asistenteId: ASISTENTE, tipoAsistenteId: TIPO,
  }));
  assert.ok(!db.llamadas.some((l) => l.tabla === 'domicilio_asistente'));
});

// --------------------------------------------------------------------------------------------
// La foto.
// --------------------------------------------------------------------------------------------

const fotoDePrueba = (tipo = 'image/jpeg', bytes = 10) => new Blob([new Uint8Array(bytes)], { type: tipo });

test('la foto se lee con la sesión de quien incorpora, se sube con el trabajo y se anota en el Legajo', async () => {
  const lectura = depositoDeMentira({ archivo: fotoDePrueba() });
  const trabajoDeposito = depositoDeMentira();
  const trabajoBase = baseDeMentira();
  const dbTrabajo = { ...trabajoBase, storage: trabajoDeposito.storage };
  let avisada = null;

  const destino = await copiarLaFoto({
    dbLectura: lectura, dbTrabajo, postulacion: POSTULACION, prestadoraId: PRESTADORA, asistenteId: ASISTENTE,
    alCopiar: (ruta) => { avisada = ruta; },
  });

  assert.equal(destino, `${PRESTADORA}/${ASISTENTE}/perfil`);
  assert.equal(avisada, destino);
  assert.deepEqual(lectura.movimientos, [
    { accion: 'bajar', deposito: DEPOSITO_FOTOS_DE_POSTULACIONES, ruta: `${PRESTADORA}/foto-ana.jpg` },
  ]);
  const [subida] = trabajoDeposito.movimientos;
  assert.equal(subida.deposito, DEPOSITO_FOTOS_DEL_LEGAJO);
  assert.equal(subida.ruta, destino);
  assert.deepEqual(subida.opciones, { contentType: 'image/jpeg', upsert: false });
  assert.equal(subida.contenido.length, 10);

  const [anotacion] = trabajoBase.llamadas;
  assert.equal(anotacion.tabla, 'asistentes');
  assert.deepEqual(anotacion.cuerpo, { foto_url: destino });
  assert.equal(filtro(anotacion, 'id'), ASISTENTE);
  assert.equal(filtro(anotacion, 'prestadora_id'), PRESTADORA);
});

test('sin foto, o con una foto fuera de la carpeta de la Prestadora, no se copia nada', async () => {
  const lectura = depositoDeMentira({ archivo: fotoDePrueba() });
  for (const postulacion of [{}, { foto_perfil_url: `${OTRA_PRESTADORA}/x.jpg` }]) {
    const resultado = await copiarLaFoto({
      dbLectura: lectura, dbTrabajo: baseDeMentira(), postulacion, prestadoraId: PRESTADORA, asistenteId: ASISTENTE,
    });
    assert.equal(resultado, null);
  }
  assert.equal(lectura.movimientos.length, 0);
});

test('una foto que no se puede leer corta la incorporación', async () => {
  const lectura = depositoDeMentira({ errorLectura: { message: 'Object not found' } });
  const trabajo = depositoDeMentira();
  await assert.rejects(copiarLaFoto({
    dbLectura: lectura, dbTrabajo: { ...baseDeMentira(), storage: trabajo.storage },
    postulacion: POSTULACION, prestadoraId: PRESTADORA, asistenteId: ASISTENTE,
  }));
  assert.equal(trabajo.movimientos.length, 0);
});

test('una foto de otro formato o demasiado grande no se copia', async () => {
  for (const archivo of [fotoDePrueba('image/gif'), fotoDePrueba('image/png', 5 * 1024 * 1024 + 1)]) {
    const trabajo = depositoDeMentira();
    await assert.rejects(copiarLaFoto({
      dbLectura: depositoDeMentira({ archivo }), dbTrabajo: { ...baseDeMentira(), storage: trabajo.storage },
      postulacion: POSTULACION, prestadoraId: PRESTADORA, asistenteId: ASISTENTE,
    }));
    assert.equal(trabajo.movimientos.length, 0);
  }
});

test('si anotar la foto falla, quien llama ya sabe qué copia borrar', async () => {
  const trabajo = depositoDeMentira();
  const base = baseDeMentira(() => ({ data: null, error: { message: 'falla' } }));
  let avisada = null;
  await assert.rejects(copiarLaFoto({
    dbLectura: depositoDeMentira({ archivo: fotoDePrueba() }), dbTrabajo: { ...base, storage: trabajo.storage },
    postulacion: POSTULACION, prestadoraId: PRESTADORA, asistenteId: ASISTENTE,
    alCopiar: (ruta) => { avisada = ruta; },
  }));
  assert.equal(avisada, `${PRESTADORA}/${ASISTENTE}/perfil`);
});

test('borrar la copia de una incorporación fallida nunca lanza', async () => {
  const bien = depositoDeMentira();
  await quitarLaFotoCopiada(bien, 'a/b/perfil');
  assert.deepEqual(bien.movimientos, [{ accion: 'borrar', deposito: DEPOSITO_FOTOS_DEL_LEGAJO, rutas: ['a/b/perfil'] }]);

  const originalError = console.error;
  console.error = () => {};
  try {
    await quitarLaFotoCopiada(depositoDeMentira({ errorBorrado: { message: 'falla' } }), 'a/b/perfil');
    await quitarLaFotoCopiada({ storage: { from() { throw new Error('sin conexión'); } } }, 'a/b/perfil');
  } finally {
    console.error = originalError;
  }

  const nada = depositoDeMentira();
  await quitarLaFotoCopiada(nada, null);
  assert.equal(nada.movimientos.length, 0);
});
