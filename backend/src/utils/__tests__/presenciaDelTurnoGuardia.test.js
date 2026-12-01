/**
 * La presencia del Asistente durante el turno de guardia.
 *
 *   node --test src/utils/__tests__/presenciaDelTurnoGuardia.test.js
 *
 * QUÉ SE PRUEBA. La cuenta de cada alarma: la aplicación cerrada más minutos que los tolerados, el
 * teléfono fuera sin una Salida con el Paciente abierta y sólo con consentimiento, y la salida que
 * pasa el máximo. Después, la vuelta de una Prestadora: con el control apagado resuelve las alarmas
 * abiertas y no abre ninguna; con la aplicación cerrada abre la alarma y la anota como posible
 * Egreso sin relevo. Todo con el trabajo de la Prestadora.
 *
 * La base es de mentira y contesta por HTTP como la de verdad. Datos inventados.
 */
import { strict as assert } from 'node:assert';
import { after, beforeEach, describe, it } from 'node:test';
import { createServer } from 'node:http';
import { prepararCredencialDePrueba } from '../../__tests__/credencialDePrueba.js';

const PRESTADORA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TURNO = 'b0000000-0000-4000-8000-000000000001';
const ASISTENTE = 'c0000000-0000-4000-8000-000000000001';
const AHORA = new Date('2026-10-15T12:00:00Z');
const CONFIG = {
  control_de_ubicacion_en_el_turno_guardia: true,
  minutos_entre_controles_de_ubicacion: 15,
  minutos_de_aplicacion_cerrada_tolerados: 10,
  minutos_maximos_de_salida_con_el_paciente: 120,
  zona_horaria: 'America/Argentina/Buenos_Aires',
};

const haceMinutos = (minutos) => new Date(AHORA.getTime() - minutos * 60_000).toISOString();

let prestadora;
let turnos;
let abiertas;
let salidas;
let tomas;
let llamadas;

const baseFalsa = createServer((req, res) => {
  let cuerpo = '';
  req.on('data', (parte) => { cuerpo += parte; });
  req.on('end', () => {
    const url = new URL(req.url, 'http://interno');
    const clave = `${req.method} ${url.pathname}`;
    llamadas.push({ clave, url, cuerpo: cuerpo ? JSON.parse(cuerpo) : null });

    let filas = [];
    if (clave === 'GET /rest/v1/prestadoras') filas = [prestadora];
    if (clave === 'GET /rest/v1/alarmas_de_presencia') filas = abiertas;
    if (clave === 'GET /rest/v1/turnos_guardia') filas = turnos;
    if (clave === 'GET /rest/v1/salidas_con_el_paciente') filas = salidas;
    if (clave === 'GET /rest/v1/alarmas_tomadas') filas = tomas;
    if (clave === 'GET /rest/v1/configuracion_escalada_coordinador') filas = [{ minutos_insistencia_emergencia: 5, umbrales_premura: null }];
    if (clave === 'PATCH /rest/v1/alarmas_de_presencia') filas = [{ id: url.searchParams.get('id')?.replace('eq.', '') }];
    if (clave === 'POST /rest/v1/alarmas_de_presencia') {
      const fila = JSON.parse(cuerpo);
      filas = [{ id: 'alarma-nueva', atendida_at: null, ultima_notificacion_at: null, veces_notificado: 0, ...fila }];
    }
    if (clave === 'POST /rest/v1/rpc/anotar_egreso_sin_relevo') filas = { id: 'egreso-1', nuevo: true };

    const unoSolo = (req.headers.accept || '').includes('vnd.pgrst.object+json');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(Array.isArray(filas) && unoSolo ? (filas[0] ?? null) : filas));
  });
});

await new Promise((listo) => baseFalsa.listen(0, '127.0.0.1', listo));
process.env.SUPABASE_URL = `http://127.0.0.1:${baseFalsa.address().port}`;
prepararCredencialDePrueba();

const { estadoDeLaPresencia, revisarLaPresencia, CLASES_DE_ALARMA } = await import('../presenciaDelTurnoGuardia.js');

after(() => baseFalsa.close());

beforeEach(() => {
  prestadora = { ...CONFIG };
  turnos = [];
  abiertas = [];
  salidas = [];
  tomas = [];
  llamadas = [];
});

describe('la cuenta de cada alarma', () => {
  const base = { config: CONFIG, conConsentimiento: true, ahora: AHORA, salidaAbierta: null, ultimoControl: null };

  it('la aplicación cerrada: más minutos sin señal que los tolerados', () => {
    const cerrada = estadoDeLaPresencia({ ...base, turno: { checkin_at: haceMinutos(60), ultima_senal_de_la_aplicacion_at: haceMinutos(11) } });
    assert.equal(cerrada[CLASES_DE_ALARMA.APLICACION_CERRADA], true);
    assert.equal(cerrada.minutosSinSenal, 11);
    const abierta = estadoDeLaPresencia({ ...base, turno: { checkin_at: haceMinutos(60), ultima_senal_de_la_aplicacion_at: haceMinutos(2) } });
    assert.equal(abierta[CLASES_DE_ALARMA.APLICACION_CERRADA], false);
  });

  it('sin ninguna señal todavía, cuenta desde la llegada', () => {
    assert.equal(estadoDeLaPresencia({ ...base, turno: { checkin_at: haceMinutos(20) } })[CLASES_DE_ALARMA.APLICACION_CERRADA], true);
    assert.equal(estadoDeLaPresencia({ ...base, turno: { checkin_at: haceMinutos(5) } })[CLASES_DE_ALARMA.APLICACION_CERRADA], false);
  });

  it('fuera sin aviso: sólo con consentimiento y sin una Salida con el Paciente abierta', () => {
    const turno = { checkin_at: haceMinutos(60), ultima_senal_de_la_aplicacion_at: haceMinutos(1) };
    const fuera = { dentro: false, controlado_at: haceMinutos(3) };
    assert.equal(estadoDeLaPresencia({ ...base, turno, ultimoControl: fuera })[CLASES_DE_ALARMA.FUERA_SIN_AVISO], true);
    assert.equal(estadoDeLaPresencia({ ...base, turno, ultimoControl: fuera, conConsentimiento: false })[CLASES_DE_ALARMA.FUERA_SIN_AVISO], false);
    assert.equal(estadoDeLaPresencia({ ...base, turno, ultimoControl: fuera, salidaAbierta: { empezada_at: haceMinutos(10) } })[CLASES_DE_ALARMA.FUERA_SIN_AVISO], false);
    assert.equal(estadoDeLaPresencia({ ...base, turno, ultimoControl: { dentro: true, controlado_at: haceMinutos(3) } })[CLASES_DE_ALARMA.FUERA_SIN_AVISO], false);
  });

  it('un control tomado durante una salida ya terminada no cuenta', () => {
    const turno = { checkin_at: haceMinutos(60), ultima_senal_de_la_aplicacion_at: haceMinutos(1) };
    const estado = estadoDeLaPresencia({
      ...base,
      turno,
      ultimoControl: { dentro: false, controlado_at: haceMinutos(8) },
      ultimaSalidaTerminadaAt: haceMinutos(2),
    });
    assert.equal(estado[CLASES_DE_ALARMA.FUERA_SIN_AVISO], false);
  });

  it('la salida excedida: pasa el máximo de la Prestadora', () => {
    const turno = { checkin_at: haceMinutos(300), ultima_senal_de_la_aplicacion_at: haceMinutos(1) };
    const larga = estadoDeLaPresencia({ ...base, turno, salidaAbierta: { empezada_at: haceMinutos(121) } });
    assert.equal(larga[CLASES_DE_ALARMA.SALIDA_EXCEDIDA], true);
    assert.equal(larga.minutosDeSalida, 121);
    assert.equal(estadoDeLaPresencia({ ...base, turno, salidaAbierta: { empezada_at: haceMinutos(30) } })[CLASES_DE_ALARMA.SALIDA_EXCEDIDA], false);
  });
});

describe('la vuelta de una Prestadora', () => {
  it('con el control apagado resuelve las alarmas abiertas y no abre ninguna', async () => {
    prestadora = { ...CONFIG, control_de_ubicacion_en_el_turno_guardia: false };
    abiertas = [{ id: 'alarma-1', turno_guardia_id: TURNO, clase: CLASES_DE_ALARMA.APLICACION_CERRADA, abierta_at: haceMinutos(30) }];
    turnos = [{ id: TURNO, asistente_id: ASISTENTE, checkin_at: haceMinutos(60), ultima_senal_de_la_aplicacion_at: haceMinutos(30) }];
    await revisarLaPresencia(PRESTADORA, AHORA);
    const resueltas = llamadas.filter((l) => l.clave === 'PATCH /rest/v1/alarmas_de_presencia');
    assert.equal(resueltas.length, 1);
    assert.equal(resueltas[0].cuerpo.resuelta_at, AHORA.toISOString());
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/alarmas_de_presencia'), false);
    assert.equal(llamadas.some((l) => l.clave === 'GET /rest/v1/turnos_guardia'), false);
  });

  it('con la aplicación cerrada abre la alarma y la anota como posible Egreso sin relevo', async () => {
    turnos = [{ id: TURNO, asistente_id: ASISTENTE, checkin_at: haceMinutos(60), ultima_senal_de_la_aplicacion_at: haceMinutos(25) }];
    await revisarLaPresencia(PRESTADORA, AHORA);
    const abiertasAhora = llamadas.filter((l) => l.clave === 'POST /rest/v1/alarmas_de_presencia');
    assert.equal(abiertasAhora.length, 1);
    assert.equal(abiertasAhora[0].cuerpo.clase, CLASES_DE_ALARMA.APLICACION_CERRADA);
    assert.equal(abiertasAhora[0].cuerpo.prestadora_id, PRESTADORA);
    const egreso = llamadas.find((l) => l.clave === 'POST /rest/v1/rpc/anotar_egreso_sin_relevo');
    assert.ok(egreso);
    assert.equal(egreso.cuerpo.p_origen, 'aplicacion_cerrada');
    assert.equal(egreso.cuerpo.p_turno_guardia_id, TURNO);
  });

  describe('la salida con el Paciente excedida', () => {
    const conLaSalidaExcedida = () => {
      turnos = [{ id: TURNO, asistente_id: ASISTENTE, checkin_at: haceMinutos(300), ultima_senal_de_la_aplicacion_at: haceMinutos(1) }];
      salidas = [{ id: 'salida-1', turno_guardia_id: TURNO, empezada_at: haceMinutos(150), terminada_at: null }];
      abiertas = [{
        id: 'alarma-salida', turno_guardia_id: TURNO, clase: CLASES_DE_ALARMA.SALIDA_EXCEDIDA,
        abierta_at: haceMinutos(30), ultima_notificacion_at: haceMinutos(29), veces_notificado: 1,
        atendida_at: haceMinutos(28),
      }];
    };
    const insistio = () => llamadas.some((l) => l.clave === 'PATCH /rest/v1/alarmas_de_presencia' && l.cuerpo?.ultima_notificacion_at);

    it('insiste mientras nadie la tomó, aunque alguien la haya atendido antes', async () => {
      conLaSalidaExcedida();
      await revisarLaPresencia(PRESTADORA, AHORA);
      assert.equal(insistio(), true);
    });

    it('tomada, no insiste mientras dura la toma', async () => {
      conLaSalidaExcedida();
      tomas = [{ referencia_id: 'alarma-salida', tomada_at: haceMinutos(5), vence_at: new Date(AHORA.getTime() + 30 * 60_000).toISOString(), soltada_at: null }];
      await revisarLaPresencia(PRESTADORA, AHORA);
      assert.equal(insistio(), false);
      const pregunta = llamadas.find((l) => l.clave === 'GET /rest/v1/alarmas_tomadas');
      assert.equal(pregunta.url.searchParams.get('tipo'), 'eq.alarma_de_presencia');
    });
  });

  it('con la aplicación abierta y sin controles no abre ninguna alarma', async () => {
    turnos = [{ id: TURNO, asistente_id: ASISTENTE, checkin_at: haceMinutos(60), ultima_senal_de_la_aplicacion_at: haceMinutos(1) }];
    await revisarLaPresencia(PRESTADORA, AHORA);
    assert.equal(llamadas.some((l) => l.clave === 'POST /rest/v1/alarmas_de_presencia'), false);
  });
});
