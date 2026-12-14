/**
 * La sección «Reemplazos» y las cuatro alertas tempranas.
 *
 *   npm test --prefix backend
 *
 * Lo que se prueba, con el router de verdad contra una base de mentira:
 *
 * - la lectura devuelve lo guardado y si la sección está completa, sin escribir nada;
 * - cada dato se guarda solo, sin esperar a los demás, y queda auditado con su nombre;
 * - un dato inválido se rechaza sin escribir ni auditar nada;
 * - el respaldo tiene que ser un Coordinador activo de la Prestadora;
 * - cada alerta temprana se enciende o se apaga sola, y el cambio queda auditado;
 * - un Coordinador no llega a nada de esto.
 *
 * Con el sistema roto —aceptar un dato inválido, no auditar, decir completa a la incompleta— las
 * pruebas dan al revés. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const COORDINADOR = '33333333-3333-4333-8333-333333333333';
const AJENO = '44444444-4444-4444-8444-444444444444';

let llamadas = [];
// Los niveles de la escalada son de la prestación directa: la prueba la contesta encendida, salvo
// la que mira el rechazo.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
const CON_PRESTACION_DIRECTA = { [claveDeFuncion('directa.habilitado')]: true };
let funciones;

let rolDeQuienLlama;
/** La fila de configuración de la Prestadora, o null si no hay. */
let guardado;
/** Los niveles de escalada de la Prestadora, de los que sale el margen de espera. */
let niveles;

function leerCredencial(autorizacion) {
  try {
    return JSON.parse(Buffer.from(autorizacion.replace('Bearer ', '').split('.')[1], 'base64url').toString());
  } catch {
    return null;
  }
}

const baseFalsa = createServer((req, res) => {
  let crudo = '';
  req.on('data', (parte) => {
    crudo += parte;
  });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    const credencial = leerCredencial(req.headers.authorization ?? '');
    llamadas.push({ clave, url, cuerpo: crudo ? JSON.parse(crudo) : null, credencial });
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    let filas = [];
    if (clave === 'POST /rest/v1/rpc/funciones_habilitadas') filas = funciones;
    if (clave === 'GET /auth/v1/user') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: QUIEN_LLAMA, aud: 'authenticated' }));
      return;
    }
    if (clave === 'GET /rest/v1/usuarios') {
      filas = credencial?.role === 'trabajo_sin_persona'
        ? [{ id: COORDINADOR, nombre: 'Coordinador inventado' }]
        : [{ id: QUIEN_LLAMA, rol: rolDeQuienLlama, prestadora_id: PRESTADORA, desactivada_en: null }];
    }
    if (clave === 'GET /rest/v1/prestadoras') filas = [{ id: PRESTADORA }];
    if (clave === 'GET /rest/v1/configuracion_escalada_coordinador') filas = guardado ? [guardado] : [];
    if (clave === 'POST /rest/v1/rpc/tiene_permiso_la_sesion') filas = true;
    if (clave === 'GET /rest/v1/configuracion_escalada_relevo') filas = niveles;
    if (['PATCH', 'DELETE'].includes(req.method) && url.pathname === '/rest/v1/configuracion_escalada_relevo') {
      filas = [{ id: 'nivel-1' }];
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(filas) ? (filas[0] ?? null) : filas));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { panelConfiguracionRouter } = await import('../panelConfiguracion.js');
const { loQueFaltaDelRelevo } = await import('../../utils/relevoCompleto.js');

const app = express();
app.use(express.json());
app.use('/api/panel/configuracion', panelConfiguracionRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const RAIZ = `http://127.0.0.1:${backend.address().port}/api/panel/configuracion`;

after(() => {
  backend.close();
  baseFalsa.close();
});

const RELEVO_COMPLETO = {
  coordinador_backup_id: COORDINADOR,
  convocatoria_modo: 'de_a_uno',
  orden_de_llamado: ['emergencia', 'franquero', 'padron'],
  convocatoria_minutos_por_persona: 10,
  fase_automatica_activa: true,
  convocatoria_arranque: 'si_no_actua',
  minutos_antes_backup: 15,
  minutos_antes_fase_automatica: 120,
  minutos_confirmacion_previa: 120,
  minutos_aviso_cliente_no_vino: 20,
  minutos_aviso_cliente_se_fue: 0,
  sonido_de_alarma_activo: true,
  segundos_entre_sonidos_al_principio: 30,
  minutos_hasta_el_sonido_mas_rapido: 25,
  segundos_entre_sonidos_mas_rapido: 6,
};

beforeEach(() => {
  llamadas = [];
  funciones = CON_PRESTACION_DIRECTA;
  rolDeQuienLlama = 'admin_prestadora';
  niveles = [{ id: 'nivel-1', minutos_demora: 10 }];
  guardado = { prestadora_id: PRESTADORA, coordinador_backup_id: null, minutos_antes_backup: 15, segundos_entre_sonidos_al_principio: 30, minutos_hasta_el_sonido_mas_rapido: 25, segundos_entre_sonidos_mas_rapido: 6 };
});

async function pedir(metodo, ruta, cuerpo) {
  const respuesta = await fetch(`${RAIZ}${ruta}`, {
    method: metodo,
    headers: { Authorization: sesionDePrueba(QUIEN_LLAMA), 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

const escrituras = (tabla) => llamadas.filter((l) => ['POST', 'PATCH'].includes(l.clave.split(' ')[0]) && l.clave.endsWith(`/${tabla}`));
const unaFila = (llamada) => (Array.isArray(llamada.cuerpo) ? llamada.cuerpo[0] : llamada.cuerpo);

describe('lo que le falta a la sección', () => {
  it('sin nada cargado falta todo lo obligatorio, y con el sonido encendido sus tres tiempos', () => {
    assert.deepEqual(loQueFaltaDelRelevo({}), [
      'coordinador_backup_id', 'minutos_antes_backup', 'convocatoria_modo', 'orden_de_llamado',
      'minutos_confirmacion_previa', 'minutos_aviso_cliente_no_vino', 'minutos_aviso_cliente_se_fue',
      'segundos_entre_sonidos_al_principio', 'minutos_hasta_el_sonido_mas_rapido', 'segundos_entre_sonidos_mas_rapido',
    ]);
  });

  it('con todo cargado no falta nada', () => {
    assert.deepEqual(loQueFaltaDelRelevo(RELEVO_COMPLETO), []);
  });

  it('los tiempos no tienen valor de fábrica: vacíos, faltan', () => {
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_antes_backup: null }), ['minutos_antes_backup']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_confirmacion_previa: null }), ['minutos_confirmacion_previa']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_confirmacion_previa: 14 }), ['minutos_confirmacion_previa']);
  });

  it('con el sonido apagado sus tiempos no hacen falta', () => {
    const sinTiempos = { ...RELEVO_COMPLETO, segundos_entre_sonidos_al_principio: null, minutos_hasta_el_sonido_mas_rapido: null, segundos_entre_sonidos_mas_rapido: null };
    assert.equal(loQueFaltaDelRelevo(sinTiempos).length, 3);
    assert.deepEqual(loQueFaltaDelRelevo({ ...sinTiempos, sonido_de_alarma_activo: false }), []);
  });

  it('la espera antes de la búsqueda automática falta sólo si la búsqueda espera al Coordinador', () => {
    const sinEspera = { ...RELEVO_COMPLETO, minutos_antes_fase_automatica: null };
    assert.deepEqual(loQueFaltaDelRelevo(sinEspera), ['minutos_antes_fase_automatica']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...sinEspera, convocatoria_arranque: 'siempre' }), []);
    assert.deepEqual(loQueFaltaDelRelevo({ ...sinEspera, fase_automatica_activa: false }), []);
  });

  it('de a uno pide los minutos por persona; todos juntos no', () => {
    const base = { ...RELEVO_COMPLETO, convocatoria_minutos_por_persona: null };
    assert.deepEqual(loQueFaltaDelRelevo({ ...base, convocatoria_modo: 'de_a_uno' }), ['convocatoria_minutos_por_persona']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...base, convocatoria_modo: 'todos_juntos' }), []);
  });

  it('con la convocatoria automática encendida pide cuándo arranca', () => {
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, convocatoria_arranque: null }), ['convocatoria_arranque']);
  });

  it('los dos plazos del aviso al Cliente son obligatorios y pueden ser cero', () => {
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_aviso_cliente_no_vino: null }), ['minutos_aviso_cliente_no_vino']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_aviso_cliente_se_fue: undefined }), ['minutos_aviso_cliente_se_fue']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_aviso_cliente_no_vino: 0, minutos_aviso_cliente_se_fue: 0 }), []);
  });
});

describe('leer la sección', () => {
  it('devuelve lo guardado, que está incompleta y los Coordinadores, sin escribir nada', async () => {
    const { estado, cuerpo } = await pedir('GET', '/relevo');
    assert.equal(estado, 200);
    assert.equal(cuerpo.relevo.completo, false);
    assert.equal(cuerpo.relevo.minutos_antes_backup, 15);
    assert.deepEqual(cuerpo.coordinadores, [{ id: COORDINADOR, nombre: 'Coordinador inventado' }]);
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });

  it('con todo cargado y margen de espera dice que está completa', async () => {
    guardado = { ...guardado, ...RELEVO_COMPLETO };
    const { cuerpo } = await pedir('GET', '/relevo');
    assert.equal(cuerpo.relevo.completo, true);
  });

  it('sin margen de espera no está completa, aunque esté todo lo demás', async () => {
    guardado = { ...guardado, ...RELEVO_COMPLETO };
    niveles = [{ id: 'nivel-1', minutos_demora: null }];
    const { cuerpo } = await pedir('GET', '/relevo');
    assert.equal(cuerpo.relevo.completo, false);
  });
});

describe('guardar la sección de a un dato', () => {
  it('un dato solo se guarda solo, sin pisar los demás, y queda auditado con su nombre', async () => {
    const { estado, cuerpo } = await pedir('PUT', '/relevo', { minutos_antes_backup: 20 });
    assert.equal(estado, 200);
    assert.equal(cuerpo.ok, true);
    assert.equal(cuerpo.completo, false);

    const [guardada] = escrituras('configuracion_escalada_coordinador');
    const fila = unaFila(guardada);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.minutos_antes_backup, 20);
    assert.equal(Object.hasOwn(fila, 'coordinador_backup_id'), false);
    assert.equal(Object.hasOwn(fila, 'segundos_entre_sonidos_al_principio'), false);

    const [auditoria] = escrituras('registro_actividad');
    assert.ok(auditoria, 'el cambio tiene que quedar auditado');
    const renglon = unaFila(auditoria);
    assert.equal(renglon.accion, 'modificacion_critica');
    assert.equal(renglon.tabla_afectada, 'configuracion_escalada_coordinador');
    assert.deepEqual(renglon.campos_cambiados, ['minutos_antes_backup']);
  });

  it('con lo demás ya cargado, la respuesta dice que quedó completa', async () => {
    guardado = { ...guardado, ...RELEVO_COMPLETO };
    const { cuerpo } = await pedir('PUT', '/relevo', { minutos_antes_backup: 20 });
    assert.equal(cuerpo.completo, true);
  });

  it('el respaldo se guarda si es un Coordinador de la Prestadora', async () => {
    const { estado } = await pedir('PUT', '/relevo', { coordinador_backup_id: COORDINADOR });
    assert.equal(estado, 200);
    assert.equal(unaFila(escrituras('configuracion_escalada_coordinador')[0]).coordinador_backup_id, COORDINADOR);
  });

  it('vaciar un casillero borra lo guardado', async () => {
    const { estado } = await pedir('PUT', '/relevo', { minutos_antes_backup: null });
    assert.equal(estado, 200);
    assert.equal(unaFila(escrituras('configuracion_escalada_coordinador')[0]).minutos_antes_backup, null);
  });

  it('apagar el sonido se guarda solo, y sus tiempos quedan como estaban', async () => {
    const { estado } = await pedir('PUT', '/relevo', { sonido_de_alarma_activo: false });
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    assert.equal(fila.sonido_de_alarma_activo, false);
    assert.equal(Object.hasOwn(fila, 'segundos_entre_sonidos_al_principio'), false);
  });

  it('todos juntos borra los minutos por persona, aunque vengan', async () => {
    const { estado } = await pedir('PUT', '/relevo', { convocatoria_modo: 'todos_juntos', convocatoria_minutos_por_persona: 10 });
    assert.equal(estado, 200);
    assert.equal(unaFila(escrituras('configuracion_escalada_coordinador')[0]).convocatoria_minutos_por_persona, null);
  });

  it('los datos que no son de la sección se ignoran', async () => {
    const { estado } = await pedir('PUT', '/relevo', { minutos_antes_backup: 20, prestadora_id: 'otra', relevo_confirmado_at: '2026-01-01' });
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(Object.hasOwn(fila, 'relevo_confirmado_at'), false);
  });

  const MAL = [
    ['un pedido sin ningún dato de la sección', { otra_cosa: 1 }],
    ['un respaldo que no es Coordinador de la Prestadora', { coordinador_backup_id: AJENO }],
    ['un modo que no existe', { convocatoria_modo: 'por_sorteo' }],
    ['un orden de llamado vacío', { orden_de_llamado: [] }],
    ['un grupo que no existe', { orden_de_llamado: ['vecinos'] }],
    ['un grupo repetido', { orden_de_llamado: ['padron', 'padron'] }],
    ['minutos por persona que no son enteros', { convocatoria_minutos_por_persona: 2.5 }],
    ['minutos por persona de más de un día', { convocatoria_minutos_por_persona: 24 * 60 + 1 }],
    ['un arranque que no existe', { convocatoria_arranque: 'a_veces' }],
    ['un plazo del respaldo en cero', { minutos_antes_backup: 0 }],
    ['la confirmación antes del mínimo', { minutos_confirmacion_previa: 14 }],
    ['el sonido del principio en cero segundos', { segundos_entre_sonidos_al_principio: 0 }],
    ['el sonido más rápido en segundos que no son enteros', { segundos_entre_sonidos_mas_rapido: 1.5 }],
    ['los minutos hasta el sonido más rápido en negativo', { minutos_hasta_el_sonido_mas_rapido: -5 }],
    ['el sonido más rápido más lento que el del principio', { segundos_entre_sonidos_al_principio: 10, segundos_entre_sonidos_mas_rapido: 20 }],
    ['el sonido más rápido más lento que el del principio guardado', { segundos_entre_sonidos_mas_rapido: 40 }],
    ['un plazo del aviso al Cliente negativo', { minutos_aviso_cliente_no_vino: -1 }],
    ['un plazo del aviso al Cliente que no es entero', { minutos_aviso_cliente_se_fue: 2.5 }],
    ['un plazo del aviso al Cliente de más de un día', { minutos_aviso_cliente_no_vino: 24 * 60 + 1 }],
  ];
  for (const [que, cuerpo] of MAL) {
    it(`se rechaza ${que}, sin escribir ni auditar nada`, async () => {
      const respuesta = await pedir('PUT', '/relevo', cuerpo);
      assert.equal(respuesta.estado, 400);
      assert.equal(respuesta.cuerpo.motivo, 'faltan_datos');
      assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
      assert.equal(escrituras('registro_actividad').length, 0);
    });
  }

  it('un Coordinador no puede cambiarla', async () => {
    rolDeQuienLlama = 'coordinador';
    const { estado } = await pedir('PUT', '/relevo', { minutos_antes_backup: 20 });
    assert.equal(estado, 403);
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });
});

describe('las cinco alertas tempranas', () => {
  it('sin fila, las cinco y el sonido están encendidos', async () => {
    guardado = null;
    const { estado, cuerpo } = await pedir('GET', '/alertas-tempranas');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.alertas, {
      alerta_aviso_telefonico_activa: true,
      alerta_aviso_demora_activa: true,
      alerta_llegada_tardia_activa: true,
      alerta_sin_aviso_ni_salida_activa: true,
      alerta_sin_confirmacion_activa: true,
      sonido_de_alarma_activo: true,
    });
  });

  it('apagar el sonido guarda sólo eso, y queda auditado', async () => {
    const { estado } = await pedir('PATCH', '/alertas-tempranas', { sonido_de_alarma_activo: false });
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    assert.equal(fila.sonido_de_alarma_activo, false);
    assert.equal(Object.hasOwn(fila, 'alerta_aviso_telefonico_activa'), false);
    const renglon = unaFila(escrituras('registro_actividad')[0]);
    assert.deepEqual(renglon.campos_cambiados, ['sonido_de_alarma_activo']);
  });

  it('el sonido apagado se lee apagado', async () => {
    guardado = { ...guardado, sonido_de_alarma_activo: false };
    const { cuerpo } = await pedir('GET', '/alertas-tempranas');
    assert.equal(cuerpo.alertas.sonido_de_alarma_activo, false);
  });

  it('se lee la apagada como apagada', async () => {
    guardado = { ...guardado, alerta_llegada_tardia_activa: false };
    const { cuerpo } = await pedir('GET', '/alertas-tempranas');
    assert.equal(cuerpo.alertas.alerta_llegada_tardia_activa, false);
    assert.equal(cuerpo.alertas.alerta_aviso_telefonico_activa, true);
  });

  it('apagar una guarda sólo ésa, y queda auditado', async () => {
    const { estado } = await pedir('PATCH', '/alertas-tempranas', { alerta_aviso_telefonico_activa: false });
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    assert.equal(fila.alerta_aviso_telefonico_activa, false);
    assert.equal(Object.hasOwn(fila, 'alerta_llegada_tardia_activa'), false);
    const renglon = unaFila(escrituras('registro_actividad')[0]);
    assert.deepEqual(renglon.campos_cambiados, ['alerta_aviso_telefonico_activa']);
  });

  it('un valor que no es encendido ni apagado se rechaza sin escribir', async () => {
    const { estado, cuerpo } = await pedir('PATCH', '/alertas-tempranas', { alerta_aviso_telefonico_activa: 'no' });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'faltan_datos');
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });

  it('sin ninguna alerta en el pedido se rechaza', async () => {
    const { estado } = await pedir('PATCH', '/alertas-tempranas', { otra_cosa: true });
    assert.equal(estado, 400);
  });
});

describe('los minutos de anticipación de la confirmación del Asistente', () => {
  it('sin fila el plazo viaja vacío, sin valor de fábrica, y la respuesta trae los límites', async () => {
    guardado = null;
    const { estado, cuerpo } = await pedir('GET', '/alertas-tempranas');
    assert.equal(estado, 200);
    assert.equal(cuerpo.minutos_confirmacion_previa, null);
    assert.deepEqual(cuerpo.limites_confirmacion_previa, { minimo: 15, maximo: 1440 });
  });

  it('se lee el plazo guardado', async () => {
    guardado = { ...guardado, minutos_confirmacion_previa: 45 };
    const { cuerpo } = await pedir('GET', '/alertas-tempranas');
    assert.equal(cuerpo.minutos_confirmacion_previa, 45);
  });

  it('un plazo adentro de los límites se guarda solo, y queda auditado', async () => {
    const { estado } = await pedir('PATCH', '/alertas-tempranas', { minutos_confirmacion_previa: 120 });
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    assert.equal(fila.minutos_confirmacion_previa, 120);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(Object.hasOwn(fila, 'alerta_aviso_telefonico_activa'), false);
    const renglon = unaFila(escrituras('registro_actividad')[0]);
    assert.deepEqual(renglon.campos_cambiados, ['minutos_confirmacion_previa']);
  });

  for (const valor of [14, 1441, 30.5, '120', null]) {
    it(`${JSON.stringify(valor)} se rechaza sin escribir`, async () => {
      const { estado, cuerpo } = await pedir('PATCH', '/alertas-tempranas', { minutos_confirmacion_previa: valor });
      assert.equal(estado, 400);
      assert.equal(cuerpo.motivo, 'dato_invalido');
      assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
    });
  }

  it('el Coordinador no lo cambia', async () => {
    rolDeQuienLlama = 'coordinador';
    const { estado } = await pedir('PATCH', '/alertas-tempranas', { minutos_confirmacion_previa: 60 });
    assert.equal(estado, 403);
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });
});

// El margen de espera al titular que avisó que llega tarde sale de los minutos de demora de los
// niveles de escalada, y no tiene valor de fábrica. Un nivel con minutos fuera de un día no se
// guarda; sin ningún nivel con minutos, la sección queda incompleta.
describe('el margen de espera', () => {
  it('un nivel con minutos fuera de un día no se guarda', async () => {
    for (const minutos of [0, -5, 1441, 2.5, 'diez']) {
      llamadas = [];
      const alta = await pedir('POST', '/escalada-relevo', { nivel: 2, minutos_demora: minutos, plantilla_mensaje: 'Texto inventado' });
      assert.equal(alta.estado, 400, `alta con ${minutos}`);
      const cambio = await pedir('PATCH', '/escalada-relevo/nivel-1', { minutos_demora: minutos });
      assert.equal(cambio.estado, 400, `cambio con ${minutos}`);
      assert.equal(escrituras('configuracion_escalada_relevo').length, 0);
    }
  });

  it('borrar el único nivel se acepta, y la sección queda incompleta', async () => {
    guardado = { ...guardado, ...RELEVO_COMPLETO };
    const { estado } = await pedir('DELETE', '/escalada-relevo/nivel-1');
    assert.equal(estado, 200);
    niveles = [];
    const { cuerpo } = await pedir('GET', '/relevo');
    assert.equal(cuerpo.relevo.completo, false);
  });

  it('cambiar sólo el texto de un nivel se acepta', async () => {
    const { estado } = await pedir('PATCH', '/escalada-relevo/nivel-1', { plantilla_mensaje: 'Texto inventado' });
    assert.equal(estado, 200);
  });
});

describe('los niveles de la escalada sin la prestación directa', () => {
  for (const [metodo, ruta, cuerpo] of [
    ['GET', '/escalada-relevo'],
    ['POST', '/escalada-relevo', { nivel: 2, minutos_demora: 20, plantilla_mensaje: 'Texto inventado' }],
    ['PATCH', '/escalada-relevo/nivel-1', { plantilla_mensaje: 'Texto inventado' }],
    ['DELETE', '/escalada-relevo/nivel-1'],
  ]) {
    it(`${metodo} se rechaza sin tocar los niveles`, async () => {
      funciones = {};
      const { estado, cuerpo: respuesta } = await pedir(metodo, ruta, cuerpo);
      assert.equal(estado, 403);
      assert.equal(respuesta.motivo, 'funcion_no_contratada');
      assert.equal(llamadas.filter((l) => l.url.pathname === '/rest/v1/configuracion_escalada_relevo').length, 0);
    });
  }
});
