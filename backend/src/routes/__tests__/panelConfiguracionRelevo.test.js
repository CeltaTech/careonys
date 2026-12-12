/**
 * La configuración del relevo y las cuatro alertas tempranas.
 *
 *   npm test --prefix backend
 *
 * Lo que se prueba, con el router de verdad contra una base de mentira:
 *
 * - la lectura devuelve lo guardado y una sugerencia calculada, y la sugerencia no se escribe;
 * - la confirmación rechaza lo incompleto o lo que la base no admite, sin escribir nada;
 * - la confirmación completa se guarda como confirmada, con quién la hizo, y queda auditada;
 * - el respaldo tiene que ser un Coordinador activo de la Prestadora;
 * - con el relevo confirmado, el formulario de la escalada no puede dejarlo incompleto;
 * - cada alerta temprana se enciende o se apaga sola, y el cambio queda auditado;
 * - un Coordinador no llega a nada de esto.
 *
 * Con el sistema roto —guardar la sugerencia, aceptar lo incompleto, no auditar— las pruebas dan
 * al revés. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const QUIEN_LLAMA = '22222222-2222-4222-8222-222222222222';
const COORDINADOR = '33333333-3333-4333-8333-333333333333';
const AJENO = '44444444-4444-4444-8444-444444444444';

let llamadas = [];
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
const { panelConfiguracionRouter, loQueFaltaDelRelevo, sugerenciaDelRelevo } = await import('../panelConfiguracion.js');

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
};

beforeEach(() => {
  llamadas = [];
  rolDeQuienLlama = 'admin_prestadora';
  niveles = [{ id: 'nivel-1', minutos_demora: 10 }];
  guardado = { prestadora_id: PRESTADORA, coordinador_backup_id: null, minutos_antes_backup: 15, minutos_antes_fase_automatica: 20, fase_automatica_activa: false, relevo_confirmado_at: null, segundos_entre_sonidos_al_principio: 30, minutos_hasta_el_sonido_mas_rapido: 25, segundos_entre_sonidos_mas_rapido: 6 };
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

describe('lo que le falta al relevo', () => {
  it('sin nada cargado falta todo lo obligatorio', () => {
    assert.deepEqual(loQueFaltaDelRelevo({}), [
      'coordinador_backup_id', 'minutos_antes_backup', 'convocatoria_modo', 'orden_de_llamado',
      'minutos_confirmacion_previa', 'minutos_aviso_cliente_no_vino', 'minutos_aviso_cliente_se_fue',
    ]);
  });

  it('los tiempos del relevo no tienen valor de fábrica: vacíos, faltan', () => {
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_antes_backup: null }), ['minutos_antes_backup']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_confirmacion_previa: null }), ['minutos_confirmacion_previa']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_confirmacion_previa: 14 }), ['minutos_confirmacion_previa']);
  });

  it('la espera antes de la búsqueda automática falta sólo si la búsqueda espera al Coordinador', () => {
    const sinEspera = { ...RELEVO_COMPLETO, minutos_antes_fase_automatica: null };
    assert.deepEqual(loQueFaltaDelRelevo(sinEspera), ['minutos_antes_fase_automatica']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...sinEspera, convocatoria_arranque: 'siempre' }), []);
    assert.deepEqual(loQueFaltaDelRelevo({ ...sinEspera, fase_automatica_activa: false }), []);
  });

  it('de a uno pide los minutos por persona; todos juntos no', () => {
    const base = { coordinador_backup_id: COORDINADOR, minutos_antes_backup: 15, minutos_confirmacion_previa: 120, orden_de_llamado: ['padron'], minutos_aviso_cliente_no_vino: 5, minutos_aviso_cliente_se_fue: 5 };
    assert.deepEqual(loQueFaltaDelRelevo({ ...base, convocatoria_modo: 'de_a_uno' }), ['convocatoria_minutos_por_persona']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...base, convocatoria_modo: 'todos_juntos' }), []);
  });

  it('con la convocatoria automática encendida pide cuándo arranca', () => {
    const fila = { ...RELEVO_COMPLETO, convocatoria_arranque: null };
    assert.deepEqual(loQueFaltaDelRelevo(fila), ['convocatoria_arranque']);
  });

  it('la sugerencia usa los tiempos guardados y no inventa los minutos por persona', () => {
    const sugerencia = sugerenciaDelRelevo(guardado);
    assert.equal(sugerencia.convocatoria_modo, 'de_a_uno');
    assert.deepEqual(sugerencia.orden_de_llamado, ['emergencia', 'franquero', 'padron']);
    assert.equal(sugerencia.minutos_antes_backup, 15);
    assert.equal(sugerencia.minutos_antes_fase_automatica, 20);
    assert.equal(sugerencia.convocatoria_minutos_por_persona, null);
  });

  it('a una Prestadora nueva, sin tiempos guardados, se le sugieren y no se le guardan', () => {
    const vacia = { ...guardado, minutos_antes_backup: null, minutos_antes_fase_automatica: null, minutos_confirmacion_previa: null };
    const sugerencia = sugerenciaDelRelevo(vacia);
    assert.equal(sugerencia.minutos_antes_backup, 15);
    assert.equal(sugerencia.minutos_antes_fase_automatica, 120);
    assert.equal(sugerencia.minutos_confirmacion_previa, 120);
    assert.equal(vacia.minutos_confirmacion_previa, null);
  });

  it('los dos plazos del aviso al Cliente son obligatorios y pueden ser cero', () => {
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_aviso_cliente_no_vino: null }), ['minutos_aviso_cliente_no_vino']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_aviso_cliente_se_fue: undefined }), ['minutos_aviso_cliente_se_fue']);
    assert.deepEqual(loQueFaltaDelRelevo({ ...RELEVO_COMPLETO, minutos_aviso_cliente_no_vino: 0, minutos_aviso_cliente_se_fue: 0 }), []);
  });

  it('la sugerencia no inventa los plazos del aviso al Cliente', () => {
    const sugerencia = sugerenciaDelRelevo(guardado);
    assert.equal(sugerencia.minutos_aviso_cliente_no_vino, null);
    assert.equal(sugerencia.minutos_aviso_cliente_se_fue, null);
    const conPlazos = sugerenciaDelRelevo({ ...guardado, minutos_aviso_cliente_no_vino: 0, minutos_aviso_cliente_se_fue: 45 });
    assert.equal(conPlazos.minutos_aviso_cliente_no_vino, 0);
    assert.equal(conPlazos.minutos_aviso_cliente_se_fue, 45);
  });

  it('la sugerencia trae los tiempos del sonido de alarma que la Prestadora tiene guardados', () => {
    const sugerencia = sugerenciaDelRelevo(guardado);
    assert.equal(sugerencia.segundos_entre_sonidos_al_principio, 30);
    assert.equal(sugerencia.minutos_hasta_el_sonido_mas_rapido, 25);
    assert.equal(sugerencia.segundos_entre_sonidos_mas_rapido, 6);
  });
});

describe('leer la configuración del relevo', () => {
  it('devuelve lo guardado sin confirmar, la sugerencia y los Coordinadores, sin escribir nada', async () => {
    const { estado, cuerpo } = await pedir('GET', '/relevo');
    assert.equal(estado, 200);
    assert.equal(cuerpo.relevo.confirmado, false);
    assert.equal(cuerpo.sugerencia.convocatoria_modo, 'de_a_uno');
    assert.deepEqual(cuerpo.coordinadores, [{ id: COORDINADOR, nombre: 'Coordinador inventado' }]);
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });

  it('con la confirmación guardada dice que está confirmada', async () => {
    guardado = { ...guardado, ...RELEVO_COMPLETO, relevo_confirmado_at: '2026-11-01T12:00:00Z' };
    const { cuerpo } = await pedir('GET', '/relevo');
    assert.equal(cuerpo.relevo.confirmado, true);
  });
});

describe('confirmar la configuración del relevo', () => {
  it('lo completo se guarda confirmado, con quién lo hizo, y queda auditado', async () => {
    const { estado, cuerpo } = await pedir('PUT', '/relevo', RELEVO_COMPLETO);
    assert.equal(estado, 200);
    assert.equal(cuerpo.confirmado, true);

    const [guardada] = escrituras('configuracion_escalada_coordinador');
    const fila = unaFila(guardada);
    assert.equal(fila.prestadora_id, PRESTADORA);
    assert.equal(fila.relevo_confirmado_por, QUIEN_LLAMA);
    assert.ok(fila.relevo_confirmado_at);
    assert.deepEqual(fila.orden_de_llamado, RELEVO_COMPLETO.orden_de_llamado);
    assert.equal(fila.convocatoria_minutos_por_persona, 10);
    assert.equal(fila.minutos_aviso_cliente_no_vino, 20);
    assert.equal(fila.minutos_aviso_cliente_se_fue, 0);
    assert.equal(fila.minutos_antes_backup, 15);
    assert.equal(fila.minutos_confirmacion_previa, 120);

    const [auditoria] = escrituras('registro_actividad');
    assert.ok(auditoria, 'el cambio tiene que quedar auditado');
    const renglon = unaFila(auditoria);
    assert.equal(renglon.accion, 'modificacion_critica');
    assert.equal(renglon.tabla_afectada, 'configuracion_escalada_coordinador');
    assert.ok(renglon.campos_cambiados.includes('relevo_confirmado_at'));
  });

  it('todos juntos no guarda minutos por persona, aunque vengan', async () => {
    const { estado } = await pedir('PUT', '/relevo', { ...RELEVO_COMPLETO, convocatoria_modo: 'todos_juntos', convocatoria_minutos_por_persona: 10 });
    assert.equal(estado, 200);
    assert.equal(unaFila(escrituras('configuracion_escalada_coordinador')[0]).convocatoria_minutos_por_persona, null);
  });

  const MAL = [
    ['sin respaldo', { coordinador_backup_id: undefined }],
    ['con un respaldo que no es Coordinador de la Prestadora', { coordinador_backup_id: AJENO }],
    ['con un modo que no existe', { convocatoria_modo: 'por_sorteo' }],
    ['sin orden de llamado', { orden_de_llamado: [] }],
    ['con un grupo que no existe', { orden_de_llamado: ['vecinos'] }],
    ['con un grupo repetido', { orden_de_llamado: ['padron', 'padron'] }],
    ['de a uno sin minutos por persona', { convocatoria_minutos_por_persona: undefined }],
    ['con minutos que no son enteros', { convocatoria_minutos_por_persona: 2.5 }],
    ['con minutos de más de un día', { convocatoria_minutos_por_persona: 24 * 60 + 1 }],
    ['sin decir si la convocatoria automática va', { fase_automatica_activa: undefined }],
    ['con la convocatoria automática y un arranque que no existe', { convocatoria_arranque: 'a_veces' }],
    ['con un plazo del respaldo en cero', { minutos_antes_backup: 0 }],
    ['sin los minutos antes de avisar al respaldo', { minutos_antes_backup: null }],
    ['sin los minutos de anticipación de la confirmación', { minutos_confirmacion_previa: null }],
    ['con la confirmación antes del mínimo', { minutos_confirmacion_previa: 14 }],
    ['sin la espera de la búsqueda automática que espera al Coordinador', { minutos_antes_fase_automatica: null }],
    ['con el sonido del principio en cero segundos', { segundos_entre_sonidos_al_principio: 0 }],
    ['con el sonido más rápido en segundos que no son enteros', { segundos_entre_sonidos_mas_rapido: 1.5 }],
    ['con los minutos hasta el sonido más rápido en negativo', { minutos_hasta_el_sonido_mas_rapido: -5 }],
    ['con el sonido más rápido más lento que el del principio', { segundos_entre_sonidos_al_principio: 10, segundos_entre_sonidos_mas_rapido: 20 }],
    ['con el sonido más rápido más lento que el del principio guardado', { segundos_entre_sonidos_mas_rapido: 40 }],
    ['sin el plazo del aviso al Cliente por el Asistente que no vino', { minutos_aviso_cliente_no_vino: undefined }],
    ['sin el plazo del aviso al Cliente por el Asistente que se fue', { minutos_aviso_cliente_se_fue: null }],
    ['con un plazo del aviso al Cliente negativo', { minutos_aviso_cliente_no_vino: -1 }],
    ['con un plazo del aviso al Cliente que no es entero', { minutos_aviso_cliente_se_fue: 2.5 }],
    ['con un plazo del aviso al Cliente de más de un día', { minutos_aviso_cliente_no_vino: 24 * 60 + 1 }],
  ];
  for (const [que, cambio] of MAL) {
    it(`se rechaza ${que}, sin escribir ni auditar nada`, async () => {
      const { estado, cuerpo } = await pedir('PUT', '/relevo', { ...RELEVO_COMPLETO, ...cambio });
      assert.equal(estado, 400);
      assert.equal(cuerpo.motivo, 'faltan_datos');
      assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
      assert.equal(escrituras('registro_actividad').length, 0);
    });
  }

  it('los tiempos del sonido de alarma se guardan cuando vienen', async () => {
    const tiempos = { segundos_entre_sonidos_al_principio: 20, minutos_hasta_el_sonido_mas_rapido: 15, segundos_entre_sonidos_mas_rapido: 5 };
    const { estado } = await pedir('PUT', '/relevo', { ...RELEVO_COMPLETO, ...tiempos });
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    for (const [campo, valor] of Object.entries(tiempos)) assert.equal(fila[campo], valor);
  });

  it('los tiempos del sonido de alarma que no vienen no se pisan', async () => {
    const { estado } = await pedir('PUT', '/relevo', RELEVO_COMPLETO);
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    assert.equal('segundos_entre_sonidos_al_principio' in fila, false);
    assert.equal('minutos_hasta_el_sonido_mas_rapido' in fila, false);
    assert.equal('segundos_entre_sonidos_mas_rapido' in fila, false);
  });

  it('con la convocatoria automática encendida y sin arranque, usa el guardado si lo hay', async () => {
    guardado = { ...guardado, convocatoria_arranque: 'siempre' };
    const { estado } = await pedir('PUT', '/relevo', { ...RELEVO_COMPLETO, convocatoria_arranque: undefined });
    assert.equal(estado, 200);
  });

  it('un Coordinador no puede confirmarla', async () => {
    rolDeQuienLlama = 'coordinador';
    const { estado } = await pedir('PUT', '/relevo', RELEVO_COMPLETO);
    assert.equal(estado, 403);
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });
});

describe('con el relevo confirmado, la escalada no lo deja incompleto', () => {
  // El formulario de la escalada se guarda entero, y siempre lleva sus tramos de insistencia.
  const TRAMOS = [{ maximo_minutos: 60, intervalo_minutos: 10 }, { maximo_minutos: null, intervalo_minutos: 60 }];

  beforeEach(() => {
    guardado = { ...guardado, ...RELEVO_COMPLETO, relevo_confirmado_at: '2026-11-01T12:00:00Z' };
  });

  it('quitar el respaldo se rechaza sin escribir', async () => {
    const { estado, cuerpo } = await pedir('PATCH', '/escalada-coordinador', { umbrales_premura: TRAMOS, coordinador_backup_id: null });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'faltan_datos');
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });

  it('cambiar el respaldo por otro se guarda', async () => {
    const { estado } = await pedir('PATCH', '/escalada-coordinador', { umbrales_premura: TRAMOS, coordinador_backup_id: COORDINADOR, fase_automatica_activa: false });
    assert.equal(estado, 200);
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 1);
  });

  it('borrar los minutos antes de avisar al respaldo se rechaza sin escribir', async () => {
    const { estado, cuerpo } = await pedir('PATCH', '/escalada-coordinador', { umbrales_premura: TRAMOS, minutos_antes_backup: null });
    assert.equal(estado, 400);
    assert.equal(cuerpo.motivo, 'faltan_datos');
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });

  it('la insistencia de la emergencia vacía no se escribe como cero', async () => {
    const { estado } = await pedir('PATCH', '/escalada-coordinador', { umbrales_premura: TRAMOS, minutos_insistencia_emergencia: null });
    assert.equal(estado, 200);
    const fila = unaFila(escrituras('configuracion_escalada_coordinador')[0]);
    assert.equal(Object.hasOwn(fila, 'minutos_insistencia_emergencia'), false);
  });

  it('sin confirmar, el formulario de la escalada sigue como antes', async () => {
    guardado = { ...guardado, relevo_confirmado_at: null };
    const { estado } = await pedir('PATCH', '/escalada-coordinador', { umbrales_premura: TRAMOS, coordinador_backup_id: null });
    assert.equal(estado, 200);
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
// niveles de escalada, y no tiene valor de fábrica. Con el sistema roto —se acepta sin margen— cada
// caso ve la escritura hecha y un 200.
describe('el margen de espera es obligatorio', () => {
  const confirmado = () => {
    guardado = { ...guardado, relevo_confirmado_at: '2026-12-01T10:00:00Z' };
  };

  it('sin ningún nivel con minutos de demora el relevo no se confirma', async () => {
    niveles = [{ id: 'nivel-1', minutos_demora: null }];
    const { estado, cuerpo } = await pedir('PUT', '/relevo', RELEVO_COMPLETO);
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'faltan_los_minutos_de_demora');
    assert.equal(escrituras('configuracion_escalada_coordinador').length, 0);
  });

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

  it('con el relevo confirmado, borrar el único nivel con margen se rechaza', async () => {
    confirmado();
    const { estado, cuerpo } = await pedir('DELETE', '/escalada-relevo/nivel-1');
    assert.equal(estado, 409);
    assert.equal(cuerpo.motivo, 'faltan_los_minutos_de_demora');
    assert.ok(!llamadas.some((l) => l.clave === 'DELETE /rest/v1/configuracion_escalada_relevo'));
  });

  it('con el relevo confirmado, vaciar los minutos del único nivel se rechaza', async () => {
    confirmado();
    const { estado } = await pedir('PATCH', '/escalada-relevo/nivel-1', { minutos_demora: null });
    assert.equal(estado, 409);
    assert.equal(escrituras('configuracion_escalada_relevo').length, 0);
  });

  it('con otro nivel que conserva margen, borrar uno se acepta', async () => {
    confirmado();
    niveles = [{ id: 'nivel-1', minutos_demora: 10 }, { id: 'nivel-2', minutos_demora: 30 }];
    const { estado } = await pedir('DELETE', '/escalada-relevo/nivel-1');
    assert.equal(estado, 200);
  });

  it('cambiar sólo el texto de un nivel no mira el margen', async () => {
    confirmado();
    niveles = [];
    const { estado } = await pedir('PATCH', '/escalada-relevo/nivel-1', { plantilla_mensaje: 'Texto inventado' });
    assert.equal(estado, 200);
  });

  it('sin el relevo confirmado todavía, se puede borrar el único nivel', async () => {
    const { estado } = await pedir('DELETE', '/escalada-relevo/nivel-1');
    assert.equal(estado, 200);
  });
});
