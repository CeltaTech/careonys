/**
 * La restauración probada de los respaldos de los datos: lo que se puede probar sin base.
 *
 *   node --test src/utils/__tests__/restauracionDelRespaldo.test.js
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import { generateX25519Identity, identityToRecipient } from 'age-encryption';
import { cifradorDeLaPrestadora } from '../cifradoDeLosRespaldos.js';
import { IDENTIDAD } from '../../config/identidadProducto.js';
import {
  TABLAS_PRINCIPALES,
  abrirElRespaldo,
  armarLaConstancia,
  clavesPrivadasDelTexto,
  configuracionAislada,
  decidirLaRestauracion,
  filasEsperadas,
  leerLaComprobacion,
  leerLasColumnas,
  losUltimosPorPrestadora,
  sqlDeLaComprobacion,
  sqlDeLaRestauracion,
  tablasGenerales,
} from '../restauracionDelRespaldo.js';

const UNA = '11111111-1111-4111-8111-111111111111';
const OTRA = '22222222-2222-4222-8222-222222222222';
const CUENTA = '33333333-3333-4333-8333-333333333333';

const respaldo = (prestadora, tablas) => ({ producto: IDENTIDAD.codigo, prestadora, hecho_en: '2026-11-30T03:00:00.000Z', tablas });

describe('abrirElRespaldo', () => {
  it('abre lo que cifró el respaldo nocturno, y no con otra clave', async () => {
    const privada = await generateX25519Identity();
    const ajena = await generateX25519Identity();
    const cifrar = cifradorDeLaPrestadora(UNA, { [UNA]: await identityToRecipient(privada) });
    const contenido = respaldo(UNA, { 'public.prestadoras': [{ id: UNA }] });
    const cifrado = await cifrar(gzipSync(Buffer.from(JSON.stringify(contenido))));
    assert.deepEqual(await abrirElRespaldo(cifrado, [ajena, privada]), contenido);
    await assert.rejects(abrirElRespaldo(cifrado, [ajena]), /No se pudo abrir/);
    await assert.rejects(abrirElRespaldo(cifrado, []), /ninguna clave privada/);
  });

  it('saca las claves privadas de un texto', async () => {
    const privada = await generateX25519Identity();
    assert.deepEqual(clavesPrivadasDelTexto(`# comentario\n${privada}\n`), [privada]);
    assert.deepEqual(clavesPrivadasDelTexto(''), []);
  });
});

describe('losUltimosPorPrestadora', () => {
  it('elige el más nuevo de cada Prestadora y deja afuera lo que no es un respaldo de los datos', () => {
    const nombre = (fecha) => `${IDENTIDAD.codigo}_datos_${fecha}.json.gz.age`;
    const ultimos = losUltimosPorPrestadora([
      `datos/${OTRA}/${nombre('2026-11-29T03-00-00-000Z')}`,
      `datos/${UNA}/${nombre('2026-11-28T03-00-00-000Z')}`,
      `datos/${UNA}/${nombre('2026-11-29T03-00-00-000Z')}`,
      `datos/${OTRA}/otra-cosa.txt`,
      `archivos/certificados/${UNA}/ruta.pdf`,
    ]);
    assert.deepEqual(ultimos, [
      { prestadora: UNA, clave: `datos/${UNA}/${nombre('2026-11-29T03-00-00-000Z')}` },
      { prestadora: OTRA, clave: `datos/${OTRA}/${nombre('2026-11-29T03-00-00-000Z')}` },
    ]);
  });
});

describe('configuracionAislada', () => {
  const toml = `project_id = "${IDENTIDAD.codigo}"\n\n[api]\nport = 44621\n\n[db]\nport = 44622\nshadow_port = 44620\n\n[db.seed]\nenabled = true\nsql_paths = ["./seed.sql"]\n\n[studio]\nport = 44623\n`;

  it('cambia el nombre, corre todos los puertos y apaga la siembra de prueba', () => {
    const aislada = configuracionAislada(toml, { proyecto: `${IDENTIDAD.codigo}_restauracion`, desplazamiento: 500 });
    assert.match(aislada, new RegExp(`project_id = "${IDENTIDAD.codigo}_restauracion"`));
    assert.match(aislada, /\[api\]\nport = 45121/);
    assert.match(aislada, /\[db\]\nport = 45122\nshadow_port = 45120/);
    assert.match(aislada, /\[studio\]\nport = 45123/);
    assert.match(aislada, /\[db\.seed\]\nenabled = false/);
  });

  it('falla si no puede apagar la siembra o cambiar el nombre', () => {
    assert.throws(() => configuracionAislada('[db]\nport = 1\n', { proyecto: 'x', desplazamiento: 1 }), /nombre del proyecto/);
    assert.throws(() => configuracionAislada('project_id = "a"\n', { proyecto: 'x', desplazamiento: 1 }), /siembra/);
    assert.throws(() => configuracionAislada(toml, { proyecto: 'x"; drop', desplazamiento: 1 }), /inválido/);
  });
});

describe('sqlDeLaRestauracion', () => {
  const columnas = leerLasColumnas([
    ['public.clientes', 'id', 'f', 'f'],
    ['public.clientes', 'prestadora_id', 'f', 'f'],
    ['public.clientes', 'nombre_completo', 't', 'f'],
    ['public.numeros', 'id', 'f', 't'],
    ['public.numeros', 'prestadora_id', 'f', 'f'],
  ]);

  it('carga todo en una sola transacción, sin disparadores, salteando las columnas generadas', () => {
    const { sql, faltantes } = sqlDeLaRestauracion([
      respaldo(UNA, {
        'public.clientes': [{ id: 'a', prestadora_id: UNA, nombre_completo: 'Ana Inventada' }],
        'public.numeros': [{ id: 1, prestadora_id: UNA }],
        'public.vacia': [],
      }),
    ], columnas);
    assert.deepEqual(faltantes, []);
    assert.match(sql, /^BEGIN;\nSET LOCAL session_replication_role = replica;\n/);
    assert.match(sql, /\nCOMMIT;$/);
    assert.match(sql, /INSERT INTO "public"\."clientes" \("id", "prestadora_id"\) SELECT/);
    assert.match(sql, /INSERT INTO "public"\."numeros" \("id", "prestadora_id"\) OVERRIDING SYSTEM VALUE SELECT/);
  });

  it('un texto del respaldo no puede cerrar la carga', () => {
    const { sql } = sqlDeLaRestauracion([
      respaldo(UNA, { 'public.clientes': [{ id: '$restauracion0$; DROP TABLE x; --', prestadora_id: UNA }] }),
    ], columnas);
    assert.match(sql, /\$restauracion1\$\[/);
  });

  it('dice qué tabla o columna del respaldo la base ya no tiene', () => {
    const { faltantes } = sqlDeLaRestauracion([
      respaldo(UNA, { 'public.clientes': [{ id: 'a', prestadora_id: UNA, apodo: 'x' }], 'public.borrada': [{ id: 'b' }] }),
    ], columnas);
    assert.deepEqual(faltantes, [
      'public.clientes: la base restaurada no tiene apodo.',
      'public.borrada: la base restaurada no tiene esa tabla.',
    ]);
  });

  it('rechaza un nombre de tabla que no es de public ni de auth', () => {
    assert.throws(() => sqlDeLaRestauracion([respaldo(UNA, { 'pg_catalog.pg_authid': [{}] })], columnas), /inesperado/);
  });
});

describe('los catálogos generales', () => {
  const columnas = leerLasColumnas([
    ['public.prestadoras', 'id', 'f', 'f'],
    ['public.vias', 'id', 'f', 'f'],
    ['public.vias', 'codigo', 'f', 'f'],
    ['public.clientes', 'id', 'f', 'f'],
    ['public.clientes', 'prestadora_id', 'f', 'f'],
    ['auth.users', 'id', 'f', 'f'],
  ]);
  const via = { id: 'v1', codigo: 'oral' };
  const respaldos = [
    respaldo(UNA, { 'public.vias': [via], 'public.clientes': [{ id: 'a', prestadora_id: UNA }] }),
    respaldo(OTRA, { 'public.vias': [via], 'public.clientes': [{ id: 'b', prestadora_id: OTRA }] }),
  ];

  it('son las tablas de public sin columna de Prestadora, salvo la de las Prestadoras', () => {
    assert.deepEqual(tablasGenerales(columnas), ['public.vias']);
  });

  it('reemplazan los de las migraciones y entran una sola vez aunque vengan en cada respaldo', () => {
    const { sql } = sqlDeLaRestauracion(respaldos, columnas);
    assert.match(sql, /DELETE FROM "public"\."vias";\nINSERT INTO "public"\."vias"/);
    assert.equal(sql.match(/INSERT INTO "public"\."vias"/g).length, 1);
    assert.equal(sql.match(/"codigo":"oral"/g).length, 1);
    assert.equal(sql.includes('DELETE FROM "public"."clientes";'), false);
    assert.deepEqual(filasEsperadas(respaldos, ['public.vias']), { 'public.vias': 1, 'public.clientes': 2 });
  });

  it('se cuentan enteros en la base restaurada', () => {
    const sql = sqlDeLaComprobacion(respaldos, ['public.vias', 'public.clientes'], ['public.vias']);
    assert.match(sql, /'public\.vias', count\(\*\) FROM "public"\."vias" t WHERE true;/);
  });
});

describe('las filas comunes de una tabla de las Prestadoras', () => {
  const columnas = leerLasColumnas([
    ['public.mensajes', 'id', 'f', 'f'],
    ['public.mensajes', 'prestadora_id', 'f', 'f'],
    ['public.mensajes', 'texto', 'f', 'f'],
  ]);
  const comun = { id: 'm0', prestadora_id: null, texto: 'Bienvenido' };
  const respaldos = [
    respaldo(UNA, { 'public.mensajes': [comun, { id: 'm1', prestadora_id: UNA, texto: 'Hola' }] }),
    respaldo(OTRA, { 'public.mensajes': [comun, { id: 'm2', prestadora_id: OTRA, texto: 'Buenas' }] }),
  ];

  it('reemplazan las de las migraciones y entran una sola vez aunque vengan en cada respaldo', () => {
    const { sql } = sqlDeLaRestauracion(respaldos, columnas);
    assert.match(sql, /DELETE FROM "public"\."mensajes" WHERE prestadora_id IS NULL;\nINSERT INTO "public"\."mensajes"/);
    assert.equal(sql.match(/"texto":"Bienvenido"/g).length, 1);
    assert.deepEqual(filasEsperadas(respaldos), { 'public.mensajes': 3 });
  });

  it('se cuentan con las de las Prestadoras restauradas', () => {
    const sql = sqlDeLaComprobacion(respaldos, ['public.mensajes']);
    assert.match(sql, /FROM "public"\."mensajes" t WHERE \(t\.prestadora_id = ANY \('\{11111111[^)]*\) OR t\.prestadora_id IS NULL\);/);
  });
});

describe('sqlDeLaComprobacion', () => {
  const respaldos = [respaldo(UNA, { 'public.prestadoras': [{ id: UNA }], 'auth.users': [{ id: CUENTA }], 'public.borrada': [] })];

  it('cuenta sólo las filas de las Prestadoras restauradas, y sólo las tablas que la base tiene', () => {
    const sql = sqlDeLaComprobacion(respaldos, ['public.prestadoras', 'auth.users']);
    assert.match(sql, /'public\.prestadoras', count\(\*\) FROM "public"\."prestadoras" t WHERE t\.id = ANY \('\{11111111/);
    assert.match(sql, /'auth\.users', count\(\*\) FROM "auth"\."users" t WHERE t\.id = ANY \('\{33333333/);
    assert.equal(sql.includes('borrada'), false);
  });

  it('rechaza un identificador que no es válido', () => {
    assert.throws(() => sqlDeLaComprobacion([respaldo("x'); --", {})], []), /no es válido/);
  });
});

describe('decidirLaRestauracion', () => {
  const contenidos = [
    respaldo(UNA, Object.fromEntries(TABLAS_PRINCIPALES.map((t) => [t, [{ id: 'a' }]]))),
    respaldo(OTRA, { 'public.prestadoras': [{ id: OTRA }] }),
  ];
  const esperadas = filasEsperadas(contenidos);
  const conteos = Object.entries(esperadas).map(([t, n]) => ['conteo', t, String(n)]);
  const proteccion = [['proteccion', 'clientes', 't', '4'], ['proteccion', 'prestadoras', 't', '2']];
  const comprobacion = (extra = []) => leerLaComprobacion([...conteos, ...proteccion, ['migraciones', '103'], ...extra]);

  it('suma las filas de todos los respaldos', () => {
    assert.equal(esperadas['public.prestadoras'], 2);
    assert.equal(esperadas['public.clientes'], 1);
  });

  it('bien, con las filas iguales, sin referencias rotas y con la protección por fila', () => {
    const r = decidirLaRestauracion({ esperadas, comprobacion: comprobacion() });
    assert.equal(r.estado, 'bien');
    assert.match(r.motivos[0], /2 tablas de public con la protección por fila encendida y 6 políticas/);
  });

  it('roto, si falta una fila', () => {
    const c = comprobacion();
    c.conteos['public.clientes'] = 0;
    const r = decidirLaRestauracion({ esperadas, comprobacion: c });
    assert.equal(r.estado, 'roto');
    assert.match(r.motivos.join(' '), /public\.clientes: el respaldo trae 1 filas y la base restaurada tiene 0/);
  });

  it('roto, si una fila apunta a otra que no está', () => {
    const r = decidirLaRestauracion({ esperadas, comprobacion: comprobacion([['huerfanas', 'clientes_prestadora_fk', 'clientes', '3']]) });
    assert.equal(r.estado, 'roto');
    assert.match(r.motivos.join(' '), /clientes: 3 filas apuntan a otra que no está/);
  });

  it('roto, si una tabla de public no tiene la protección por fila o ninguna política', () => {
    const apagada = decidirLaRestauracion({ esperadas, comprobacion: comprobacion([['proteccion', 'suelta', 'f', '0']]) });
    assert.match(apagada.motivos.join(' '), /public\.suelta: tiene la protección por fila apagada/);
    const sinPoliticas = decidirLaRestauracion({ esperadas, comprobacion: comprobacion([['proteccion', 'suelta', 't', '0']]) });
    assert.match(sinPoliticas.motivos.join(' '), /public\.suelta: no tiene ninguna política/);
  });

  it('roto, si el respaldo abierto venía roto o la base no recibió algo', () => {
    assert.equal(decidirLaRestauracion({ esperadas, comprobacion: comprobacion(), faltantes: ['public.x: falta'] }).estado, 'roto');
    assert.equal(decidirLaRestauracion({ esperadas, comprobacion: comprobacion(), revisiones: [{ estado: 'roto', motivos: ['m'] }] }).estado, 'roto');
  });

  it('no_probado, si las tablas principales llegan vacías', () => {
    const vacio = [respaldo(UNA, { 'public.prestadoras': [{ id: UNA }] })];
    const r = decidirLaRestauracion({
      esperadas: filasEsperadas(vacio),
      comprobacion: leerLaComprobacion([['conteo', 'public.prestadoras', '1'], ...proteccion]),
    });
    assert.equal(r.estado, 'no_probado');
  });
});

describe('armarLaConstancia', () => {
  it('lleva fecha, respaldos, resultado y cantidades, sin el identificador de ninguna Prestadora', () => {
    const comprobacion = leerLaComprobacion([
      ['conteo', 'public.prestadoras', '2'],
      ['proteccion', 'prestadoras', 't', '2'],
      ['migraciones', '103'],
    ]);
    const constancia = armarLaConstancia({
      fecha: new Date('2026-11-30T08:00:00.000Z'),
      origen: 'depósito principal de respaldo',
      respaldos: [{ archivo: `${IDENTIDAD.codigo}_datos_x.json.gz.age`, hecho_en: '2026-11-30T03:00:00.000Z' }],
      resultado: { estado: 'bien', motivos: ['todo igual'] },
      comprobacion,
    });
    assert.equal(constancia.fecha, '2026-11-30T08:00:00.000Z');
    assert.equal(constancia.resultado, 'bien');
    assert.equal(constancia.migraciones, 103);
    assert.deepEqual(constancia.filas_por_tabla, { 'public.prestadoras': 2 });
    assert.equal(JSON.stringify(constancia).includes(UNA), false);
  });
});
