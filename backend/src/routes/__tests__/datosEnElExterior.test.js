// La autorización para guardar los datos fuera del país, la del Cliente y la del Asistente, aparece
// sólo donde la ley la exige. Por qué existe esta prueba:
//
//   · Donde la ley no la exige, la función tiene que quedar lista y sin aparecer: ni se la muestra,
//     ni se guarda un documento, ni se lee ninguna autorización.
//   · Donde la exige, tiene que funcionar con sólo encender el país en el catálogo.
//   · Un país que no está en el catálogo no la exige: nada se supone.
//
// La base es de mentira y contesta lo que cada prueba prepara. Los permisos de la base de verdad no
// se prueban acá: los miran las pruebas de aislamiento de `scripts/`.

import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const USUARIO = '22222222-2222-4222-8222-222222222222';
const PACIENTE = '33333333-3333-4333-8333-333333333333';
const AUTORIZACION = '44444444-4444-4444-8444-444444444444';
const CLIENTE = '55555555-5555-4555-8555-555555555555';
const ASISTENTE = '66666666-6666-4666-8666-666666666666';

const AUTORIZACIONES = 'GET /rest/v1/autorizaciones_datos_en_el_exterior';
const AUTORIZACIONES_DEL_ASISTENTE = 'GET /rest/v1/autorizaciones_datos_en_el_exterior_del_asistente';
const CATALOGO = 'GET /rest/v1/autorizacion_datos_en_el_exterior_por_pais';

/** Qué contesta la base a cada `MÉTODO /ruta`. Cada prueba prepara lo suyo. */
const respuestas = new Map();
/** Todo lo que el backend le pidió a la base, en orden. */
let llamadas = [];

function respuestaDelDeposito(metodo, ruta) {
  if (metodo === 'POST' && ruta.startsWith('/storage/v1/object/sign/')) {
    return { signedURL: `${ruta.replace('/storage/v1', '')}?token=enlace-de-mentira` };
  }
  if (metodo === 'POST' && ruta.startsWith('/storage/v1/object/')) {
    return { Key: ruta.replace('/storage/v1/object/', ''), Id: 'archivo-de-mentira' };
  }
  return undefined;
}

const baseFalsa = createServer((req, res) => {
  const partes = [];
  req.on('data', (parte) => partes.push(parte));
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    let cuerpo = null;
    if ((req.headers['content-type'] || '').includes('json')) {
      try { cuerpo = JSON.parse(Buffer.concat(partes).toString()); } catch { cuerpo = null; }
    }
    llamadas.push({ clave, url: req.url, cuerpo, credencial: req.headers.authorization });

    const contestar = (estado, valor) => {
      res.writeHead(estado, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(valor));
    };
    const valor = respuestas.has(clave) ? respuestas.get(clave) : respuestaDelDeposito(req.method, ruta);
    if (valor === undefined) {
      contestar(400, { message: `la prueba no preparó respuesta para ${clave}` });
      return;
    }
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    if (unoSolo && Array.isArray(valor) && valor.length === 0) {
      contestar(406, { code: 'PGRST116', message: 'no hay filas' });
      return;
    }
    contestar(200, unoSolo && Array.isArray(valor) ? valor[0] : valor);
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
process.env.PWA_CLIENTES_URL = 'https://clientes.ejemplo.com';
prepararCredencialDePrueba();

// Los import van después de dejar puestas las variables de entorno: la conexión a la base se arma
// en el momento en que se importa.
const { default: express } = await import('express');
await import('express-async-errors');
const { panelDatosEnElExteriorRouter } = await import('../panelDatosEnElExterior.js');
const { appClientesDatosEnElExteriorRouter } = await import('../appClientesDatosEnElExterior.js');
const { appAsistentesDatosEnElExteriorRouter } = await import('../appAsistentesDatosEnElExterior.js');
const { panelDatosEnElExteriorDelAsistenteRouter } = await import('../panelDatosEnElExteriorDelAsistente.js');

const app = express();
app.use(express.json());
app.use('/panel', panelDatosEnElExteriorRouter);
app.use('/cliente', appClientesDatosEnElExteriorRouter);
app.use('/panel-asistente', panelDatosEnElExteriorDelAsistenteRouter);
app.use('/asistente', appAsistentesDatosEnElExteriorRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}`;

after(() => {
  backend.close();
  baseFalsa.close();
});

const credencial = () => sesionDePrueba(USUARIO);

async function pedir(metodo, ruta, cuerpo) {
  const opciones = { method: metodo, headers: { Authorization: credencial() } };
  if (cuerpo !== undefined) {
    opciones.headers['Content-Type'] = 'application/json';
    opciones.body = JSON.stringify(cuerpo);
  }
  const respuesta = await fetch(`${DIRECCION}${ruta}`, opciones);
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

async function subirDocumentoFirmado(donde) {
  const cuerpo = new FormData();
  cuerpo.append('archivo', new Blob([new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34])], { type: 'application/pdf' }), 'autorizacion.pdf');
  const respuesta = await fetch(`${DIRECCION}/${donde}/documento`, {
    method: 'POST',
    headers: { Authorization: credencial() },
    body: cuerpo,
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const llamadasA = (clave) => llamadas.filter((l) => l.clave === clave);
const rpc = (nombre) => llamadasA(`POST /rest/v1/rpc/${nombre}`);
const subidas = () => llamadas.filter((l) => l.clave.startsWith('POST /storage/v1/object/'));

/** Pone a la Prestadora en un país y dice qué trae el catálogo para él. */
function enUnPais(pais, filaDelCatalogo) {
  respuestas.set('GET /rest/v1/prestadoras', [{ id: PRESTADORA, pais }]);
  respuestas.set(CATALOGO, filaDelCatalogo);
}
const dondeSeExige = () => enUnPais('CR', [{ exigido: true }]);
const DONDE_NO_SE_EXIGE = [
  ['el catálogo la trae apagada', () => enUnPais('CL', [{ exigido: false }])],
  ['el país no está en el catálogo', () => enUnPais('AR', [])],
];

/** Que no se haya mostrado, leído ni guardado nada de una autorización que la ley no pide. */
function nadaSeToco() {
  assert.equal(llamadasA(AUTORIZACIONES).length, 0);
  assert.equal(llamadasA(AUTORIZACIONES_DEL_ASISTENTE).length, 0);
  assert.equal(subidas().length, 0);
  assert.equal(llamadas.some((l) => l.clave.includes('/rpc/') && l.clave.includes('datos_en_el_exterior')), false);
}

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', {});
  respuestas.set('GET /auth/v1/user', { id: USUARIO, aud: 'authenticated' });
  respuestas.set('POST /rest/v1/registro_actividad', []);
  respuestas.set('POST /rest/v1/consultas_a_hce', []);
  respuestas.set('GET /rest/v1/pacientes', [{ id: PACIENTE, prestadora_id: PRESTADORA, cliente_id: CLIENTE }]);
  respuestas.set('GET /rest/v1/asistentes', [{ id: ASISTENTE, prestadora_id: PRESTADORA }]);
  respuestas.set(AUTORIZACIONES_DEL_ASISTENTE, [
    { id: AUTORIZACION, metodo: 'aplicacion', estado: 'aceptada', created_at: '2026-10-01T10:00:00Z' },
  ]);
  respuestas.set(AUTORIZACIONES, [
    { id: AUTORIZACION, metodo: 'aplicacion', estado: 'aceptada', created_at: '2026-10-01T10:00:00Z' },
  ]);
});

describe('en el Panel', () => {
  beforeEach(() => {
    respuestas.set('GET /rest/v1/usuarios', [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA, desactivada_en: null }]);
  });

  it('donde la ley la exige, aparece, y se mira el catálogo del país de la Prestadora', async () => {
    dondeSeExige();

    const { estado, cuerpo } = await pedir('GET', '/panel');

    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { aplica: true });
    assert.ok(llamadasA(CATALOGO)[0].url.includes('pais=eq.CR'), llamadasA(CATALOGO)[0].url);
  });

  it('donde la ley la exige, muestra la que rige, leída con la credencial de quien pide', async () => {
    dondeSeExige();

    const { estado, cuerpo } = await pedir('GET', `/panel/${PACIENTE}`);

    assert.equal(estado, 200);
    assert.equal(cuerpo.aplica, true);
    assert.equal(cuerpo.autorizacion.id, AUTORIZACION);
    const [consulta] = llamadasA(AUTORIZACIONES);
    assert.equal(consulta.credencial, credencial());
    assert.ok(consulta.url.includes(`paciente_id=eq.${PACIENTE}`), consulta.url);
  });

  it('donde la ley la exige, el documento firmado se guarda en su lugar y después se cierra', async () => {
    dondeSeExige();
    respuestas.set('POST /rest/v1/rpc/cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado', null);

    const { estado } = await subirDocumentoFirmado(`panel/${PACIENTE}`);

    assert.equal(estado, 200);
    const [subida] = subidas();
    assert.ok(subida.clave.includes(`/${PRESTADORA}/${PACIENTE}/autorizacion-datos-en-el-exterior-`), subida.clave);
    const [cierre] = rpc('cerrar_autorizacion_datos_en_el_exterior_con_documento_firmado');
    assert.equal(cierre.credencial, credencial());
    assert.equal(cierre.cuerpo.p_paciente, PACIENTE);
    assert.ok(subida.clave.endsWith(cierre.cuerpo.p_archivo), cierre.cuerpo.p_archivo);
    assert.ok(llamadas.indexOf(subida) < llamadas.indexOf(cierre), 'se cerró antes de guardar');
  });

  it('se revoca a nombre de quien lo hace', async () => {
    dondeSeExige();
    respuestas.set('POST /rest/v1/rpc/revisar_autorizacion_datos_en_el_exterior', true);

    const { estado } = await pedir('POST', `/panel/autorizacion/${AUTORIZACION}/retirar`, {});

    assert.equal(estado, 200);
    const [llamada] = rpc('revisar_autorizacion_datos_en_el_exterior');
    assert.equal(llamada.credencial, credencial());
    assert.equal(llamada.cuerpo.p_autorizacion, AUTORIZACION);
    assert.equal(llamada.cuerpo.p_estado, 'retirada');
  });

  for (const [caso, preparar] of DONDE_NO_SE_EXIGE) {
    it(`no aparece ni se guarda nada si ${caso}`, async () => {
      preparar();

      assert.deepEqual(await pedir('GET', '/panel'), { estado: 200, cuerpo: { aplica: false } });
      assert.deepEqual(await pedir('GET', `/panel/${PACIENTE}`), { estado: 200, cuerpo: { aplica: false } });
      assert.equal((await pedir('GET', `/panel/${PACIENTE}/para-firmar`)).estado, 404);
      assert.equal((await subirDocumentoFirmado(`panel/${PACIENTE}`)).estado, 404);
      nadaSeToco();
    });
  }
});

describe('en la aplicación del Cliente', () => {
  beforeEach(() => {
    respuestas.set('GET /rest/v1/usuarios', [{ rol: 'cliente', prestadora_id: PRESTADORA, desactivada_en: null }]);
    respuestas.set('GET /rest/v1/clientes', [{ id: CLIENTE }]);
    respuestas.set('GET /rest/v1/personas_autorizadas', []);
    respuestas.set('GET /rest/v1/configuracion_visibilidad_app', []);
    respuestas.set('GET /rest/v1/permisos_personas_autorizadas', []);
  });

  it('donde la ley la exige, el Contratante la ve y la puede firmar', async () => {
    dondeSeExige();
    respuestas.set(AUTORIZACIONES, []);

    const { estado, cuerpo } = await pedir('GET', `/cliente/${PACIENTE}`);

    assert.equal(estado, 200);
    assert.equal(cuerpo.aplica, true);
    assert.equal(cuerpo.autorizacion, null);
    assert.equal(cuerpo.puedeFirmar, true);
  });

  it('una persona autorizada la ve, y no la puede firmar por el Contratante', async () => {
    dondeSeExige();
    respuestas.set('GET /rest/v1/clientes', []);
    respuestas.set('GET /rest/v1/personas_autorizadas', [{ cliente_id: CLIENTE }]);
    respuestas.set('GET /rest/v1/permisos_personas_autorizadas', [
      { clave: 'persona_autorizada_ficha_del_paciente', permitido: true },
    ]);

    const { estado, cuerpo } = await pedir('GET', `/cliente/${PACIENTE}`);

    assert.equal(estado, 200);
    assert.equal(cuerpo.aplica, true);
    assert.equal(cuerpo.puedeFirmar, false);
  });

  it('donde la ley la exige, el Contratante la revoca', async () => {
    dondeSeExige();
    const ruta = 'POST /rest/v1/rpc/revocar_autorizacion_datos_en_el_exterior_del_titular';
    respuestas.set(ruta, true);

    const { estado, cuerpo } = await pedir('POST', `/cliente/${PACIENTE}/revocar`, {});

    assert.equal(estado, 200);
    assert.deepEqual(cuerpo, { ok: true });
    assert.equal(llamadasA(ruta).length, 1);
    assert.deepEqual(llamadasA(ruta)[0].cuerpo, { p_usuario: USUARIO, p_paciente: PACIENTE });
  });

  it('una persona autorizada no la revoca por el Contratante', async () => {
    dondeSeExige();
    respuestas.set('GET /rest/v1/clientes', []);
    respuestas.set('GET /rest/v1/personas_autorizadas', [{ cliente_id: CLIENTE }]);
    respuestas.set('GET /rest/v1/permisos_personas_autorizadas', [
      { clave: 'persona_autorizada_ficha_del_paciente', permitido: true },
    ]);
    const ruta = 'POST /rest/v1/rpc/revocar_autorizacion_datos_en_el_exterior_del_titular';
    respuestas.set(ruta, true);

    assert.equal((await pedir('POST', `/cliente/${PACIENTE}/revocar`, {})).estado, 403);
    assert.equal(llamadasA(ruta).length, 0);
  });

  for (const [caso, preparar] of DONDE_NO_SE_EXIGE) {
    it(`no aparece ni se guarda nada si ${caso}`, async () => {
      preparar();

      assert.deepEqual(await pedir('GET', `/cliente/${PACIENTE}`), { estado: 200, cuerpo: { aplica: false } });
      assert.equal((await pedir('GET', `/cliente/${PACIENTE}/documento`)).estado, 404);
      assert.equal((await pedir('POST', `/cliente/${PACIENTE}/firmar`, { idioma: 'es-AR' })).estado, 404);
      assert.equal((await subirDocumentoFirmado(`cliente/${PACIENTE}`)).estado, 404);
      nadaSeToco();
    });
  }
});

describe('en el Legajo del Asistente', () => {
  beforeEach(() => {
    respuestas.set('GET /rest/v1/usuarios', [{ rol: 'admin_prestadora', prestadora_id: PRESTADORA, desactivada_en: null }]);
  });

  it('donde la ley la exige, muestra la que rige, leída con la credencial de quien pide', async () => {
    dondeSeExige();

    const { estado, cuerpo } = await pedir('GET', `/panel-asistente/${ASISTENTE}`);

    assert.equal(estado, 200);
    assert.equal(cuerpo.aplica, true);
    assert.equal(cuerpo.autorizacion.id, AUTORIZACION);
    const [consulta] = llamadasA(AUTORIZACIONES_DEL_ASISTENTE);
    assert.equal(consulta.credencial, credencial());
    assert.ok(consulta.url.includes(`asistente_id=eq.${ASISTENTE}`), consulta.url);
    assert.equal(llamadasA('POST /rest/v1/consultas_a_hce').length, 0);
  });

  it('el documento firmado se guarda en el lugar del Asistente y después se cierra', async () => {
    dondeSeExige();
    respuestas.set('POST /rest/v1/rpc/cerrar_datos_en_el_exterior_del_asistente_con_documento', null);

    const { estado } = await subirDocumentoFirmado(`panel-asistente/${ASISTENTE}`);

    assert.equal(estado, 200);
    const [subida] = subidas();
    assert.ok(subida.clave.includes(`/${PRESTADORA}/${ASISTENTE}/autorizacion-datos-en-el-exterior-`), subida.clave);
    const [cierre] = rpc('cerrar_datos_en_el_exterior_del_asistente_con_documento');
    assert.equal(cierre.credencial, credencial());
    assert.equal(cierre.cuerpo.p_asistente, ASISTENTE);
    assert.ok(subida.clave.endsWith(cierre.cuerpo.p_archivo), cierre.cuerpo.p_archivo);
    assert.ok(llamadas.indexOf(subida) < llamadas.indexOf(cierre), 'se cerró antes de guardar');
  });

  it('se revoca a nombre de quien lo hace', async () => {
    dondeSeExige();
    respuestas.set('POST /rest/v1/rpc/revisar_autorizacion_datos_en_el_exterior_del_asistente', true);

    const { estado } = await pedir('POST', `/panel-asistente/autorizacion/${AUTORIZACION}/retirar`, {});

    assert.equal(estado, 200);
    const [llamada] = rpc('revisar_autorizacion_datos_en_el_exterior_del_asistente');
    assert.equal(llamada.credencial, credencial());
    assert.equal(llamada.cuerpo.p_autorizacion, AUTORIZACION);
    assert.equal(llamada.cuerpo.p_estado, 'retirada');
  });

  it('el Coordinador no la revoca', async () => {
    dondeSeExige();
    respuestas.set('GET /rest/v1/usuarios', [{ rol: 'coordinador', prestadora_id: PRESTADORA, desactivada_en: null }]);

    const { estado } = await pedir('POST', `/panel-asistente/autorizacion/${AUTORIZACION}/retirar`, {});

    assert.equal(estado, 403);
    assert.equal(rpc('revisar_autorizacion_datos_en_el_exterior_del_asistente').length, 0);
  });

  for (const [caso, preparar] of DONDE_NO_SE_EXIGE) {
    it(`no aparece ni se guarda nada si ${caso}`, async () => {
      preparar();

      assert.deepEqual(await pedir('GET', `/panel-asistente/${ASISTENTE}`), { estado: 200, cuerpo: { aplica: false } });
      assert.equal((await pedir('GET', `/panel-asistente/${ASISTENTE}/para-firmar`)).estado, 404);
      assert.equal((await subirDocumentoFirmado(`panel-asistente/${ASISTENTE}`)).estado, 404);
      nadaSeToco();
    });
  }
});

describe('en la aplicación del Asistente', () => {
  beforeEach(() => {
    respuestas.set('GET /rest/v1/usuarios', [{ rol: 'asistente', prestadora_id: PRESTADORA, desactivada_en: null }]);
  });

  it('donde la ley la exige, la ve y la puede firmar', async () => {
    dondeSeExige();
    respuestas.set(AUTORIZACIONES_DEL_ASISTENTE, []);

    const { estado, cuerpo } = await pedir('GET', '/asistente');

    assert.equal(estado, 200);
    assert.equal(cuerpo.aplica, true);
    assert.equal(cuerpo.autorizacion, null);
    assert.equal(cuerpo.puedeFirmar, true);
  });

  it('el documento firmado que sube queda a su nombre', async () => {
    dondeSeExige();
    respuestas.set('POST /rest/v1/rpc/registrar_autorizacion_datos_en_el_exterior_del_asistente', AUTORIZACION);

    const { estado } = await subirDocumentoFirmado('asistente');

    assert.ok(estado === 200 || estado === 201, String(estado));
    const [subida] = subidas();
    assert.ok(subida.clave.includes(`/${PRESTADORA}/${ASISTENTE}/autorizacion-datos-en-el-exterior-`), subida.clave);
    const [registro] = rpc('registrar_autorizacion_datos_en_el_exterior_del_asistente');
    assert.equal(registro.cuerpo.p_asistente, ASISTENTE);
    assert.equal(registro.cuerpo.p_usuario, USUARIO);
  });

  for (const [caso, preparar] of DONDE_NO_SE_EXIGE) {
    it(`no aparece ni se guarda nada si ${caso}`, async () => {
      preparar();

      assert.deepEqual(await pedir('GET', '/asistente'), { estado: 200, cuerpo: { aplica: false } });
      assert.equal((await pedir('GET', '/asistente/documento')).estado, 404);
      assert.equal((await pedir('POST', '/asistente/firmar', { idioma: 'es-AR' })).estado, 404);
      assert.equal((await subirDocumentoFirmado('asistente')).estado, 404);
      nadaSeToco();
    });
  }
});
