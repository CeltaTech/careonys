/**
 * Una lectura o un borrado que falla no pasa por trabajo hecho, al deshacer una fila importada y al
 * agregar o quitar una persona autorizada.
 *
 *   npm test --prefix backend
 *
 * La base es de mentira y contesta por HTTP. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';

const PRESTADORA = '11111111-1111-1111-1111-111111111111';
const LEGAJO = '22222222-2222-2222-2222-222222222222';
const CUENTA = '33333333-3333-3333-3333-333333333333';

const respuestas = new Map();
/** El `MÉTODO /ruta` que la base rechaza, o `null`. */
let falla = null;
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    const clave = `${req.method} ${new URL(req.url, 'http://interno').pathname}`;
    llamadas.push(clave);
    const valor = respuestas.get(clave) ?? [];
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(clave === falla ? 400 : 200, { 'Content-Type': 'application/json' });
    if (clave === falla) res.end(JSON.stringify({ message: 'la base no contestó' }));
    else res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});
await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;

const { agregarPersonaAutorizada, revertirAsistenteImportado, revertirClienteImportada, revocarPersonaAutorizada } = await import('../cuentasPanel.js');
const { conexionDe } = await import('../../__tests__/adentroDeUnaPrestadora.js');
const db = conexionDe();

after(() => baseFalsa.close());
beforeEach(() => {
  respuestas.clear();
  falla = null;
  llamadas = [];
});

describe('deshacer una fila importada', () => {
  for (const [tabla, revertir] of [['asistentes', revertirAsistenteImportado], ['clientes', revertirClienteImportada]]) {
    it(`si no se puede leer de qué cuenta cuelga (${tabla}), devuelve false, no borra nada y lo registra`, async (t) => {
      const registro = t.mock.method(console, 'error', () => {});
      falla = `GET /rest/v1/${tabla}`;
      assert.equal(await revertir(db, LEGAJO, PRESTADORA), false);
      assert.deepEqual(llamadas.filter((c) => c.startsWith('DELETE') || c.includes('/rpc/')), []);
      assert.ok(registro.mock.calls.some((c) => c.arguments.join(' ').includes('la base no contestó')));
    });
  }
});

describe('quitar una persona autorizada', () => {
  const quitar = () => revocarPersonaAutorizada(db, CUENTA, { prestadoraId: PRESTADORA, clienteId: LEGAJO, motivo: 'Motivo inventado' });

  beforeEach(() => {
    respuestas.set('GET /rest/v1/clientes', [{ usuario_id: CUENTA }]);
    respuestas.set('GET /rest/v1/personas_autorizadas', [{ cliente_id: LEGAJO }]);
  });

  it('una falla de lectura no pasa por «ya no figura»', async () => {
    falla = 'GET /rest/v1/personas_autorizadas';
    await assert.rejects(quitar, /la base no contestó/);
  });

  it('si ya no figura, no hay nada que quitar', async () => {
    respuestas.set('GET /rest/v1/personas_autorizadas', []);
    assert.equal(await quitar(), false);
  });

  for (const tabla of ['permisos_personas_autorizadas', 'personas_autorizadas']) {
    it(`si no se puede borrar de ${tabla}, no se sigue ni se desactiva la cuenta`, async () => {
      falla = `DELETE /rest/v1/${tabla}`;
      await assert.rejects(quitar, /la base no contestó/);
      assert.equal(llamadas.at(-1), falla);
    });
  }
});

describe('agregar una persona autorizada', () => {
  const agregar = (mas = {}) => agregarPersonaAutorizada({
    db, email: 'persona@ejemplo.test', nombre: 'Persona', apellido: 'Inventada', documento: '20-12345678-6', genero: 'x',
    clienteId: LEGAJO, prestadoraId: PRESTADORA, creadoPor: CUENTA, ...mas,
  });

  beforeEach(() => {
    respuestas.set('GET /rest/v1/clientes', [{ usuario_id: CUENTA }]);
    respuestas.set('POST /rest/v1/personas', [{ id: 'persona-1' }]);
    respuestas.set('GET /rest/v1/prestadoras', [{ pais: 'AR' }]);
  });

  it('si no se puede leer si ya estaba anotada, no se crea la cuenta', async () => {
    falla = 'GET /rest/v1/personas_autorizadas';
    await assert.rejects(agregar(), /la base no contestó/);
    assert.equal(llamadas.at(-1), falla);
  });

  it('si no se puede leer si ya tenía el teléfono, no se lo anota otra vez', async () => {
    falla = 'GET /rest/v1/telefonos_de_la_persona';
    await assert.rejects(agregar({ telefono: '+5491100000000' }), /la base no contestó/);
    assert.equal(llamadas.at(-1), falla);
  });
});
