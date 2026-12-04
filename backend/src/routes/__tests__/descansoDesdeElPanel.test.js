/**
 * El descanso adentro del turno de guardia, anotado por la Coordinadora.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA RUTA. La que estuvo cuarenta y ocho horas adentro puede haberse olvidado de
 * marcar el rato en que durmió, y ese rato igual existió. Desde el navegador no se puede escribir:
 * la migración que crea la tabla sólo le dio permiso de lectura a quien tiene sesión.
 *
 * Los casos están escritos por el error que evitan:
 *
 *   1. QUE EL DESCANSO SE CONVIERTA EN UN DESCUENTO O EN UNA FALTA. Anotar un descanso no toca la
 *      turno de guardia. Se comprueba mirando qué se escribió, no lo que la ruta dice de sí misma.
 *   2. QUE UNA PRESTADORA ALCANCE EL TURNO DE GUARDIA DE OTRA. El turno de guardia y los descansos se leen con la
 *      credencial de quien pide, y la base decide qué alcanza. El alta va con el trabajo de la
 *      Prestadora de ese turno de guardia, porque la base no le da a quien tiene sesión permiso de alta en
 *      `descansos_turno_guardia`, y nunca con la llave maestra.
 *   3. QUE ENTRE UN RATO IMPOSIBLE. Un fin anterior al principio rompe la restricción de la base, y
 *      el texto crudo de esa restricción nombra tablas y columnas.
 *   4. QUE SE ANOTE UN DESCANSO QUE TODAVÍA NO PASÓ. Acá se registra lo que ya ocurrió.
 *
 * Los datos son inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
// Los turnos de guardia son de la prestación directa: esta base de mentira la contesta encendida.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTRA_PRESTADORA = '99999999-9999-4999-8999-999999999999';
const USUARIO = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TURNO_GUARDIA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TURNO_GUARDIA_DE_OTRA_PRESTADORA = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const DESCANSO = '22222222-2222-4222-8222-222222222222';

const respuestas = new Map();
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    const cuerpo = crudo ? JSON.parse(crudo) : null;
    const credencial = req.headers.authorization;
    llamadas.push({ clave, url: req.url, cuerpo, credencial });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada({ cuerpo, url: req.url, credencial }) : preparada;
    if (valor === undefined) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: `la prueba no preparó respuesta para ${clave}` }));
      return;
    }

    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelTurnosGuardiaRouter } = await import('../panelTurnosGuardia.js');

const app = express();
app.use(express.json());
app.use('/api/panel/turnos-guardia', panelTurnosGuardiaRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/panel/turnos-guardia`;

after(() => {
  backend.close();
  baseFalsa.close();
});

/** Con qué llega a la base lo que va con la llave maestra. */
const LLAVE_MAESTRA = 'Bearer clave-de-mentira';

/** La credencial que mandó el último pedido. */
let credencialEnviada = null;

async function pedir(metodo, ruta, cuerpo) {
  credencialEnviada = sesionDePrueba(USUARIO);
  const opciones = {
    method: metodo,
    headers: { Authorization: credencialEnviada, 'Content-Type': 'application/json' },
  };
  if (cuerpo !== undefined) opciones.body = JSON.stringify(cuerpo);
  const respuesta = await fetch(`${DIRECCION}${ruta}`, opciones);
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

function filasQuePasanLosFiltros(url, filas) {
  const parametros = new URL(url, 'http://interno').searchParams;
  return filas.filter((fila) =>
    [...parametros.entries()].every(([campo, condicion]) => {
      if (!Object.hasOwn(fila, campo)) return true;
      if (condicion === 'is.null') return fila[campo] === null || fila[campo] === undefined;
      if (condicion.startsWith('eq.')) return String(fila[campo]) === condicion.slice(3);
      return true;
    })
  );
}

/**
 * Lo que la base deja ver según la credencial, como hace la protección por fila: la maestra ve
 * todo, y la de la persona sólo lo de su Prestadora.
 */
function visiblesPara(credencial, filas) {
  if (credencial === LLAVE_MAESTRA) return filas;
  return filas.filter((fila) => fila.prestadora_id === PRESTADORA);
}

/** Los descansos que el backend dio de alta en este pedido. */
function descansosAnotados() {
  return llamadas
    .filter((l) => l.clave === 'POST /rest/v1/descansos_turno_guardia')
    .map((l) => (Array.isArray(l.cuerpo) ? l.cuerpo[0] : l.cuerpo));
}

/** Un rato de la noche anterior, ya terminado. */
const ANOCHE = {
  inicio_at: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
  fin_at: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
};

let turnosGuardiaEnLaBase;
let descansosEnLaBase;

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  turnosGuardiaEnLaBase = [
    { id: TURNO_GUARDIA, prestadora_id: PRESTADORA },
    { id: TURNO_GUARDIA_DE_OTRA_PRESTADORA, prestadora_id: OTRA_PRESTADORA },
  ];
  descansosEnLaBase = [];

  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({ [claveDeFuncion('directa.habilitado')]: true }));
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'coordinador', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/turnos_guardia', ({ url, credencial }) =>
    filasQuePasanLosFiltros(url, visiblesPara(credencial, turnosGuardiaEnLaBase))
  );
  respuestas.set('GET /rest/v1/descansos_turno_guardia', ({ url, credencial }) =>
    filasQuePasanLosFiltros(url, visiblesPara(credencial, descansosEnLaBase))
  );
  respuestas.set('POST /rest/v1/descansos_turno_guardia', ({ cuerpo }) => {
    const fila = Array.isArray(cuerpo) ? cuerpo[0] : cuerpo;
    return [{ id: DESCANSO, ...fila }];
  });
});

describe('anotar un descanso desde el Panel', () => {
  it('queda guardado con quién lo cargó y con la Prestadora de la guardia', async () => {
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/descansos`, ANOCHE);
    assert.equal(estado, 201);
    assert.equal(cuerpo.descanso.id, DESCANSO);

    const [anotado] = descansosAnotados();
    assert.ok(anotado, 'el descanso tiene que quedar guardado');
    assert.equal(anotado.turno_guardia_id, TURNO_GUARDIA);
    assert.equal(anotado.prestadora_id, PRESTADORA);
    assert.equal(anotado.registrado_por, USUARIO);
    assert.equal(anotado.inicio_at, ANOCHE.inicio_at);
    assert.equal(anotado.fin_at, ANOCHE.fin_at);
    assert.equal(anotado.nota, null);
  });

  // La misma regla de fondo que del lado de la Asistente: descansar disponible no es irse, y
  // anotarlo después tampoco puede convertirse en un descuento ni en una falta.
  it('no toca la guardia: ni la cierra, ni le descuenta nada, ni marca una ausencia', async () => {
    await pedir('POST', `/${TURNO_GUARDIA}/descansos`, ANOCHE);
    const escrituras = llamadas.filter((l) => l.clave.startsWith('PATCH') || l.clave.startsWith('POST /rest/v1/'))
      // Preguntar qué funciones tiene contratadas la Prestadora es una lectura, no una escritura.
      .filter((l) => l.clave !== 'POST /rest/v1/rpc/funciones_habilitadas');
    for (const escritura of escrituras) {
      assert.ok(
        escritura.clave.endsWith('/descansos_turno_guardia'),
        `anotar un descanso no puede escribir en ${escritura.clave}`
      );
    }
  });

  it('la nota se guarda cuando hay algo que decir', async () => {
    await pedir('POST', `/${TURNO_GUARDIA}/descansos`, { ...ANOCHE, nota: '  Lo avisó por teléfono.  ' });
    assert.equal(descansosAnotados()[0].nota, 'Lo avisó por teléfono.');
  });

  it('la guardia se lee con la credencial de quien pide y el alta va con el trabajo de la Prestadora', async () => {
    await pedir('POST', `/${TURNO_GUARDIA}/descansos`, ANOCHE);
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/turnos_guardia');
    assert.equal(lectura.credencial, credencialEnviada);

    const alta = llamadas.find((l) => l.clave === 'POST /rest/v1/descansos_turno_guardia');
    assert.notEqual(alta.credencial, credencialEnviada);
    assert.notEqual(alta.credencial, LLAVE_MAESTRA);
  });

  it('la guardia de otra Prestadora no se distingue de una que no existe', async () => {
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA_DE_OTRA_PRESTADORA}/descansos`, ANOCHE);
    assert.equal(estado, 404);
    assert.equal(descansosAnotados().length, 0);
    assert.doesNotMatch(cuerpo.error, /prestadora/i);
  });

  it('un fin anterior al principio no llega a la base', async () => {
    const { estado, cuerpo } = await pedir('POST', `/${TURNO_GUARDIA}/descansos`, {
      inicio_at: ANOCHE.fin_at,
      fin_at: ANOCHE.inicio_at,
    });
    assert.equal(estado, 400);
    assert.equal(descansosAnotados().length, 0);
    // El motivo sale entendible: nada de nombres de tablas ni de restricciones.
    assert.doesNotMatch(cuerpo.error, /descansos_guardia|check|constraint/i);
  });

  it('un descanso que todavía no pasó no se anota', async () => {
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/descansos`, {
      inicio_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
      fin_at: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
    });
    assert.equal(estado, 400);
    assert.equal(descansosAnotados().length, 0);
  });

  it('sin principio o sin fin no se anota nada', async () => {
    const { estado } = await pedir('POST', `/${TURNO_GUARDIA}/descansos`, { inicio_at: ANOCHE.inicio_at });
    assert.equal(estado, 400);
    assert.equal(descansosAnotados().length, 0);
  });

  it('sin sesión no se llega', async () => {
    const respuesta = await fetch(`${DIRECCION}/${TURNO_GUARDIA}/descansos`, { method: 'POST' });
    assert.equal(respuesta.status, 401);
  });
});

describe('ver los descansos de una guardia', () => {
  it('devuelve los de esa guardia y los pide con la credencial de quien pide', async () => {
    descansosEnLaBase = [
      { id: DESCANSO, turno_guardia_id: TURNO_GUARDIA, prestadora_id: PRESTADORA, ...ANOCHE, nota: null },
      { id: 'otro', turno_guardia_id: 'otro-turno-guardia', prestadora_id: PRESTADORA, ...ANOCHE, nota: null },
    ];
    const { estado, cuerpo } = await pedir('GET', `/${TURNO_GUARDIA}/descansos`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.descansos.length, 1);
    assert.equal(cuerpo.descansos[0].id, DESCANSO);

    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/descansos_turno_guardia');
    assert.equal(lectura.credencial, credencialEnviada);
    assert.match(decodeURIComponent(lectura.url), new RegExp(`prestadora_id=eq\\.${PRESTADORA}`));
  });

  it('una guardia sin descansos devuelve la lista vacía, no un error', async () => {
    const { estado, cuerpo } = await pedir('GET', `/${TURNO_GUARDIA}/descansos`);
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.descansos, []);
  });

  it('la guardia de otra Prestadora no existe para esta sesión', async () => {
    const { estado } = await pedir('GET', `/${TURNO_GUARDIA_DE_OTRA_PRESTADORA}/descansos`);
    assert.equal(estado, 404);
  });
});
