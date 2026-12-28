/**
 * `/api/app-asistentes/turnos-guardia` y `/perfil` — lo que el Asistente ve de lo suyo.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. De sus turnos de guardia pasados el Asistente ve sólo las que todavía no se le
 * pagaron: las que cubre el período de una liquidación pagada salen de la lista. Qué períodos se le
 * pagaron lo contesta la base con `periodos_pagados_de_la_sesion`, con su propia credencial. Los
 * reportes de otros Asistentes los lee sólo con un turno de guardia en curso con ese Paciente, y sólo los
 * del Servicio de ese turno de guardia. La obra social y el número de afiliado de un Paciente los
 * recibe sólo entre la llegada y la salida, y sólo si el Cliente firmó la Autorización al
 * Asistente. Y su perfil no lleva la credencial interna del
 * código QR.
 *
 * Qué daría con el sistema roto: si la lista dejara de preguntar los períodos pagados, el turno de guardia
 * de septiembre volvería a aparecer; si se preguntara con otra credencial, falla la comprobación de
 * cuál viajó; si la obra social dejara de pedir la autorización aceptada, el Paciente sin firma
 * volvería a recibirla; si `qr_token` volviera al `select` del perfil, falla la comprobación del pedido. La
 * base de mentira no aplica políticas: qué períodos contesta la función lo prueba la base.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { olvidarPedidos } from '../../middleware/topeDePedidos.js';
import { sesionDePrueba } from '../../__tests__/sesionDePrueba.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const USUARIO = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
const LEGAJO = 'bbbbbbbb-bbbb-bbbb-bbbb-b0000000000b';

/** Qué contesta la base a cada `MÉTODO /ruta`. Lo que no se preparó contesta vacío. */
const respuestas = new Map();
/** Lo que se prepara para que la base conteste un error. */
const FALLA = Symbol('falla');
/** Todo lo que el backend le pidió a la base, con la dirección entera y la credencial. */
let llamadas = [];

const baseFalsa = createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (parte) => (cuerpo += parte));
  req.on('end', () => {
    const ruta = new URL(req.url, 'http://interno').pathname;
    const clave = `${req.method} ${ruta}`;
    llamadas.push({ clave, url: decodeURIComponent(req.url), credencial: req.headers.authorization });

    const preparada = respuestas.get(clave);
    const valor = typeof preparada === 'function' ? preparada({ url: req.url }) : preparada ?? [];
    if (preparada === FALLA) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ message: 'la base no contesta' }));
      return;
    }
    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(unoSolo && Array.isArray(valor) ? valor[0] ?? null : valor));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
const SESION = sesionDePrueba(USUARIO);
prepararCredencialDePrueba();

const { default: express } = await import('express');
await import('express-async-errors');
const { appAsistentesRouter } = await import('../appAsistentes.js');
const { sembrarMensajesDelSistema } = await import('../../i18n/mensajesDelSistema.js');

const app = express();
app.use(express.json());
app.use('/api/app-asistentes', appAsistentesRouter);
const backend = app.listen(0, '127.0.0.1');
await new Promise((listo) => backend.on('listening', listo));
const DIRECCION = `http://127.0.0.1:${backend.address().port}/api/app-asistentes`;

after(() => {
  backend.close();
  baseFalsa.close();
});

async function pedir(camino) {
  const respuesta = await fetch(DIRECCION + camino, { headers: { Authorization: SESION } });
  return { estado: respuesta.status, cuerpo: await respuesta.json() };
}

// Datos inventados: un turno de guardia cobrado, una sin cobrar y una que quedó sin cerrar en el período cobrado.
const turno_guardia = (id, fecha, estado) => ({
  id, paciente_id: null, fecha, hora_inicio: '08:00', hora_fin: '16:00', dias_hasta_el_fin: 0,
  modalidad: null, estado, salida_checkin_at: null, medio_transporte: null,
  checkin_at: null, checkout_at: null,
});
const COBRADA = turno_guardia('turno-guardia-cobrado', '2026-09-10', 'completada');
const SIN_COBRAR = turno_guardia('turno-guardia-sin-cobrar', '2026-10-10', 'completada');
const SIN_CERRAR = turno_guardia('turno-guardia-sin-cerrar', '2026-09-20', 'activa');

// Lo que CeltaTech le dejó encendido a la Prestadora de la prueba: todas las funciones de la
// aplicación del Asistente. La prueba que apaga una pisa esta respuesta. La contesta la base falsa
// de este archivo, y no la de `entradaDePrueba.js`.
globalThis.laBaseFalsaContestaLasFuncionesHabilitadas = true;
const FUNCIONES_DE_LA_APLICACION_DEL_ASISTENTE = [
  'directa.habilitado', 'directa.ubicacion', 'directa.mapa', 'directa.llegada_estimada',
  'directa.relevo_automatico', 'directa.ausencias', 'directa.salida_con_el_paciente', 'directa.reporte_por_voz',
  'directa.reporte_con_foto', 'directa.signos_vitales', 'directa.alertas_de_la_ia', 'contenidos.habilitado',
  'calificaciones.habilitado',
];
const funcionesEncendidas = () => Object.fromEntries(FUNCIONES_DE_LA_APLICACION_DEL_ASISTENTE.map((f) => [claveDeFuncion(f), true]));

beforeEach(() => {
  llamadas = [];
  respuestas.clear();
  olvidarPedidos();

  respuestas.set('GET /auth/v1/user', () => ({ id: USUARIO, aud: 'authenticated' }));
  respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', funcionesEncendidas);
  respuestas.set('GET /rest/v1/usuarios', () => [{ rol: 'asistente', prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/asistentes', () => [{ id: LEGAJO, prestadora_id: PRESTADORA }]);
  respuestas.set('GET /rest/v1/prestadoras', () => [{ zona_horaria: 'America/Argentina/Buenos_Aires' }]);
  respuestas.set('GET /rest/v1/turnos_guardia', () => [SIN_COBRAR, SIN_CERRAR, COBRADA]);
  respuestas.set('POST /rest/v1/rpc/periodos_pagados_de_la_sesion', () => [
    { desde: '2026-09-01', hasta: '2026-09-30' },
  ]);
});

describe('GET /turnos-guardia — las pasadas, sólo las que no se le pagaron', () => {
  it('saca la que cubre un período pagado y deja la que sigue sin cerrar', async () => {
    const { estado, cuerpo } = await pedir('/turnos-guardia');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.turnos_guardia.map((g) => g.id), ['turno-guardia-sin-cobrar', 'turno-guardia-sin-cerrar']);
  });

  it('pregunta los períodos pagados con la credencial del Asistente', async () => {
    await pedir('/turnos-guardia');
    const pregunta = llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/periodos_pagados_de_la_sesion');
    assert.ok(pregunta, 'no preguntó qué períodos se le pagaron');
    assert.equal(pregunta.credencial, SESION);
  });

  it('sin ningún período pagado no saca ninguna', async () => {
    respuestas.set('POST /rest/v1/rpc/periodos_pagados_de_la_sesion', () => []);
    const { cuerpo } = await pedir('/turnos-guardia');
    assert.equal(cuerpo.turnos_guardia.length, 3);
  });
});

describe('GET /pacientes/:id/reportes — sólo con una guardia en curso, y de ese Servicio', () => {
  const PACIENTE = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  const SERVICIO = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

  beforeEach(() => {
    respuestas.set('GET /rest/v1/configuracion_visibilidad_app', () => [
      { clave: 'asistente_reportes_anteriores', visible: true },
    ]);
    respuestas.set('POST /rest/v1/rpc/alcanza_la_informacion_de_salud_la_sesion', () => true);
    respuestas.set('GET /rest/v1/reportes', () => [{ id: 'reporte-1', observaciones: 'Inventado', created_at: '2026-10-01T10:00:00Z' }]);
  });

  it('sin una guardia en curso con el Paciente no lee ningún reporte', async () => {
    respuestas.set('GET /rest/v1/turno_guardia_pacientes', () => []);
    const { estado } = await pedir(`/pacientes/${PACIENTE}/reportes`);
    assert.equal(estado, 403);
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/reportes'), 'leyó reportes sin guardia en curso');
  });

  it('con una guardia en curso lee sólo los del Servicio de esa guardia', async () => {
    respuestas.set('GET /rest/v1/turno_guardia_pacientes', () => [{ turnos_guardia: { servicio_id: SERVICIO } }]);
    const { estado, cuerpo } = await pedir(`/pacientes/${PACIENTE}/reportes`);
    assert.equal(estado, 200);
    assert.equal(cuerpo.reportes.length, 1);

    const enCurso = llamadas.find((l) => l.clave === 'GET /rest/v1/turno_guardia_pacientes');
    assert.ok(enCurso.url.includes('turnos_guardia.estado=eq.activa'), 'no pidió que la guardia esté en curso');
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/reportes');
    assert.ok(lectura.url.includes(`turnos_guardia.servicio_id=eq.${SERVICIO}`), 'no recortó los reportes al Servicio');
  });
});

describe('GET /turnos-guardia/:id — la obra social y el número de afiliado, sólo en curso y con la autorización', () => {
  const PACIENTE = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  const FICHA_OBRA_SOCIAL = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const EN_CURSO = { ...SIN_CERRAR, paciente_id: PACIENTE, checkin_at: '2026-09-20T11:00:00Z' };

  beforeEach(() => {
    respuestas.set('GET /rest/v1/pacientes', () => [{
      id: PACIENTE, obra_social_persona_id: FICHA_OBRA_SOCIAL, numero_afiliado: 'INV-0001',
      personas: { nombre_visible: 'Paciente Inventado' },
    }]);
    respuestas.set('GET /rest/v1/personas', () => [{ id: FICHA_OBRA_SOCIAL, nombre_visible: 'Obra Social Inventada' }]);
    respuestas.set('GET /rest/v1/autorizaciones_monitoreo_paciente', () => [{ paciente_id: PACIENTE }]);
  });

  it('en curso y con la autorización aceptada, la manda junto al Paciente', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => [EN_CURSO]);
    const { estado, cuerpo } = await pedir('/turnos-guardia/turno-guardia-sin-cerrar');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.coberturaPorPaciente, {
      [PACIENTE]: { obra_social: 'Obra Social Inventada', numero_afiliado: 'INV-0001' },
    });
    const autorizacion = llamadas.find((l) => l.clave === 'GET /rest/v1/autorizaciones_monitoreo_paciente');
    assert.ok(autorizacion.url.includes('estado=eq.aceptada'), 'no pidió que la autorización esté aceptada');
    const ficha = llamadas.find((l) => l.clave === 'GET /rest/v1/personas');
    assert.ok(ficha.url.includes(FICHA_OBRA_SOCIAL), 'no acotó la lectura a los datos de su obra social');
  });

  it('en curso y sin la autorización aceptada, no la manda ni la busca', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => [EN_CURSO]);
    respuestas.set('GET /rest/v1/autorizaciones_monitoreo_paciente', () => []);
    const { estado, cuerpo } = await pedir('/turnos-guardia/turno-guardia-sin-cerrar');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.coberturaPorPaciente, {});
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/personas'), 'buscó la obra social sin la autorización');
  });

  it('antes de la llegada, no la manda ni busca la autorización', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => [{ ...SIN_CERRAR, paciente_id: PACIENTE }]);
    const { estado, cuerpo } = await pedir('/turnos-guardia/turno-guardia-sin-cerrar');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.coberturaPorPaciente, {});
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/autorizaciones_monitoreo_paciente'), 'buscó la autorización fuera de la guardia');
  });

  it('terminada, no la manda ni la busca', async () => {
    respuestas.set('GET /rest/v1/turnos_guardia', () => [{ ...SIN_COBRAR, paciente_id: PACIENTE }]);
    const { estado, cuerpo } = await pedir('/turnos-guardia/turno-guardia-sin-cobrar');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.coberturaPorPaciente, {});
    assert.ok(!llamadas.some((l) => l.clave === 'GET /rest/v1/personas'), 'buscó la obra social fuera de la guardia');
  });
});

describe('GET /perfil — sin la credencial interna del código QR', () => {
  it('no la pide a la base', async () => {
    await pedir('/perfil');
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/asistentes' && l.url.includes('tipo_asistente_id'));
    assert.ok(lectura, 'no leyó el perfil');
    assert.ok(!lectura.url.includes('qr_token'), 'el perfil sigue pidiendo qr_token');
  });
});

describe('GET /perfil — la zona horaria de la Prestadora', () => {
  it('viaja con el perfil, leída de la base con la sesión del Asistente', async () => {
    respuestas.set('GET /rest/v1/prestadoras', ({ url }) => (decodeURIComponent(url).includes('zona_horaria')
      ? [{ zona_horaria: 'America/Sao_Paulo' }]
      : [{ dias_aviso_vencimiento_documentos: 30 }]));
    const { estado, cuerpo } = await pedir('/perfil');
    assert.equal(estado, 200);
    assert.equal(cuerpo.zonaHoraria, 'America/Sao_Paulo');

    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/prestadoras' && l.url.includes('zona_horaria'));
    assert.ok(lectura, 'no leyó la zona de la Prestadora');
    assert.equal(lectura.credencial, SESION, 'la zona se leyó con otra credencial');
    assert.ok(lectura.url.includes(`id=eq.${PRESTADORA}`), 'no acotó la lectura a su Prestadora');
  });
});

describe('GET /perfil — lo que hace falta para avisar una emergencia', () => {
  const FABRICA = { id: 's-1', clave: 'incendio', nombre: null, pide_detalle: false, servicio_de_emergencia: 'bomberos' };
  const PROPIA = { id: 's-2', clave: null, nombre: 'Corte de luz', pide_detalle: true, servicio_de_emergencia: null };

  beforeEach(() => {
    respuestas.set('GET /rest/v1/prestadoras', () => [{ pais: 'BR', zona_horaria: 'America/Sao_Paulo' }]);
    respuestas.set('GET /rest/v1/configuracion_prestadora', () => [{ telefono_emergencias: '+55 11 5555 0911' }]);
    respuestas.set('GET /rest/v1/telefonos_de_emergencia', () => [
      { jurisdiccion: 'BR', clase: 'salud', telefono: '192' },
      { jurisdiccion: 'BR', clase: 'bomberos', telefono: '193' },
    ]);
    respuestas.set('GET /rest/v1/situaciones_de_alarma', () => [FABRICA, PROPIA]);
  });

  it('lleva el teléfono de la Prestadora, los tres servicios y las situaciones en su orden', async () => {
    sembrarMensajesDelSistema([
      { clave: 'situacion_de_alarma.incendio', i18n: { 'es-AR': 'Incendio', en: 'Fire', 'pt-BR': 'Incêndio' } },
    ]);
    const { estado, cuerpo } = await pedir('/perfil');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.emergencias, {
      telefono: '+55 11 5555 0911',
      telefonos: { salud: '192', bomberos: '193', policia: null },
      situaciones: [
        { ...FABRICA, nombre: 'Incêndio', i18n: { 'es-AR': 'Incendio', en: 'Fire', 'pt-BR': 'Incêndio' } },
        { ...PROPIA, i18n: null },
      ],
    });
    const lectura = llamadas.find((l) => l.clave === 'GET /rest/v1/situaciones_de_alarma');
    assert.equal(lectura.credencial, SESION, 'las situaciones se leyeron con otra credencial');
    assert.ok(lectura.url.includes('order=orden.asc,created_at.asc'), lectura.url);
  });

  it('si las situaciones no se pueden leer, el perfil sale igual con la lista vacía', async () => {
    respuestas.set('GET /rest/v1/situaciones_de_alarma', FALLA);
    const { estado, cuerpo } = await pedir('/perfil');
    assert.equal(estado, 200);
    assert.deepEqual(cuerpo.emergencias.situaciones, []);
    assert.equal(cuerpo.emergencias.telefono, '+55 11 5555 0911');
  });
});

describe('sin la prestación directa encendida', () => {
  const apagar = (...funciones) => respuestas.set('POST /rest/v1/rpc/funciones_habilitadas', () => ({
    ...funcionesEncendidas(),
    ...Object.fromEntries(funciones.map((f) => [claveDeFuncion(f), false])),
  }));

  it('los turnos de guardia no se ven', async () => {
    apagar('directa.habilitado');
    const { estado, cuerpo } = await pedir('/turnos-guardia');
    assert.equal(estado, 403);
    assert.equal(cuerpo.motivo, 'funcion_no_contratada');
  });
});
