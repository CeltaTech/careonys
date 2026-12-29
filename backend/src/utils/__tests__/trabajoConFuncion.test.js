/**
 * Que un trabajo sin persona no corra para una Prestadora que no tiene contratada su función.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. `programar`, en server.js, recorre las Prestadoras de a una. Si el
 * trabajo es de una función contratada, antes de correrlo se lee lo encendido con la conexión de
 * esa Prestadora. Con la función apagada, o con la lectura fallida, el trabajo no corre para ella.
 *
 * Además se mira server.js: cada trabajo lleva la función que le toca, y los que no dependen de
 * nada contratado no llevan ninguna.
 *
 * Datos inventados, como manda CLAUDE.md §6.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { readFileSync } from 'node:fs';
import { correrSiLaFuncionEstaEncendida } from '../trabajoConFuncion.js';
import { claveDeFuncion } from '../../config/codigoEnCeltaTech.js';

const PRESTACION_DIRECTA = claveDeFuncion('directa.habilitado');

/** Una conexión de mentira que contesta lo encendido y cuenta cuántas veces se la leyó. */
function conexionQueContesta(respuesta) {
  const conexion = {
    lecturas: 0,
    async rpc(nombre) {
      assert.equal(nombre, 'funciones_habilitadas');
      conexion.lecturas += 1;
      return respuesta;
    },
  };
  return conexion;
}

function trabajoQueCuenta() {
  const trabajo = { veces: 0, correr: async () => { trabajo.veces += 1; } };
  return trabajo;
}

describe('correrSiLaFuncionEstaEncendida', () => {
  it('con la función apagada, la Prestadora se saltea', async () => {
    const conexion = conexionQueContesta({ data: { [PRESTACION_DIRECTA]: false }, error: null });
    const trabajo = trabajoQueCuenta();
    const corrio = await correrSiLaFuncionEstaEncendida({ funcion: PRESTACION_DIRECTA, conexion, correr: trabajo.correr });
    assert.equal(corrio, false);
    assert.equal(trabajo.veces, 0);
  });

  it('con la función ausente de lo encendido, la Prestadora se saltea', async () => {
    const conexion = conexionQueContesta({ data: { [claveDeFuncion('directa.ubicacion')]: true }, error: null });
    const trabajo = trabajoQueCuenta();
    assert.equal(await correrSiLaFuncionEstaEncendida({ funcion: PRESTACION_DIRECTA, conexion, correr: trabajo.correr }), false);
    assert.equal(trabajo.veces, 0);
  });

  it('con la función encendida, el trabajo corre una vez', async () => {
    const conexion = conexionQueContesta({ data: { [PRESTACION_DIRECTA]: true }, error: null });
    const trabajo = trabajoQueCuenta();
    const corrio = await correrSiLaFuncionEstaEncendida({ funcion: PRESTACION_DIRECTA, conexion, correr: trabajo.correr });
    assert.equal(corrio, true);
    assert.equal(trabajo.veces, 1);
    assert.equal(conexion.lecturas, 1);
  });

  it('con la lectura fallida, falla cerrado y no corre', async () => {
    const conexion = conexionQueContesta({ data: null, error: { message: 'falla inventada' } });
    const trabajo = trabajoQueCuenta();
    assert.equal(await correrSiLaFuncionEstaEncendida({ funcion: PRESTACION_DIRECTA, conexion, correr: trabajo.correr }), false);
    assert.equal(trabajo.veces, 0);
  });

  it('sin conexión, falla cerrado y no corre', async () => {
    const trabajo = trabajoQueCuenta();
    assert.equal(await correrSiLaFuncionEstaEncendida({ funcion: PRESTACION_DIRECTA, conexion: null, correr: trabajo.correr }), false);
    assert.equal(trabajo.veces, 0);
  });

  it('sin función, corre siempre y no lee lo encendido', async () => {
    const conexion = conexionQueContesta({ data: {}, error: null });
    const trabajo = trabajoQueCuenta();
    assert.equal(await correrSiLaFuncionEstaEncendida({ conexion, correr: trabajo.correr }), true);
    assert.equal(trabajo.veces, 1);
    assert.equal(conexion.lecturas, 0);
  });
});

describe('server.js: la función de cada trabajo programado', () => {
  const texto = readFileSync(new URL('../../server.js', import.meta.url), 'utf8');

  const conFuncion = {
    revisarVencimientos: 'asistentes.vencimientos',
    revisarAusenciasAutomaticas: 'directa.habilitado',
    revisarNotificacionesCoordinador: 'directa.habilitado',
    revisarConvocatoriasDeRelevo: 'directa.relevo_automatico',
    revisarLaPresencia: 'directa.ubicacion',
    pasajeDiarioDeTurnosGuardia: 'directa.habilitado',
    revisarRecordatoriosPush: 'directa.habilitado',
    revisarAlertasIA: 'directa.alertas_de_la_ia',
    revisarAvisosAutomaticosDelCierreDelServicio: 'directa.habilitado',
    revisarTurnosGuardiaSinCubrir: 'directa.habilitado',
    revisarAusenciasAvisadas: 'directa.ausencias',
    revisarSuspensionesPorDocumentos: 'directa.ausencias',
    extenderCoberturasDeAusencia: 'directa.ausencias',
    revisarIncidentesTurnoGuardiaSinCubrir: 'directa.habilitado',
    revisarLlegadasDemoradas: 'directa.habilitado',
    revisarExtensionesDeTurnoGuardia: 'directa.habilitado',
    avisarLosPlazosDeUbicacionVencidos: 'directa.ubicacion',
    ajustarLosPreciosPorIndice: 'directa.facturacion',
  };

  const sinFuncion = [
    'avisarLasHistoriasClinicasVencidas',
    'revisarEmergenciasSinTomar',
    'recordarLosEnlacesDeActivacion',
    'avisarLosCambiosDeEmail',
    'borrarLoVencidoDelRegistroDeAccesos',
    'reaplicarLosBorradosDeHistoriasClinicas',
    'avisarElBorradoDelRegistroDeAccesos',
    'ajustarLosValoresDelLegajoPorIndice',
    'informarLosAccesosFueraDeLoNormal',
    'avisarLosDerechosPorVencer',
  ];

  function renglonDe(nombre) {
    const renglones = texto.split('\n').filter((r) => r.startsWith(`programar(${nombre},`));
    assert.equal(renglones.length, 1, `${nombre} tiene que programarse una sola vez`);
    return renglones[0];
  }

  for (const [nombre, funcion] of Object.entries(conFuncion)) {
    it(`${nombre} corre sólo con ${funcion} encendida`, () => {
      assert.ok(renglonDe(nombre).includes(`funcion: claveDeFuncion('${funcion}')`));
    });
  }

  for (const nombre of sinFuncion) {
    it(`${nombre} no depende de ninguna función`, () => {
      assert.ok(!renglonDe(nombre).includes('funcion:'));
    });
  }

  it('todo trabajo programado está en una de las dos listas', () => {
    const programados = [...texto.matchAll(/^programar\((\w+),/gm)].map((m) => m[1]);
    const conocidos = new Set([...Object.keys(conFuncion), ...sinFuncion]);
    assert.deepEqual(programados.filter((n) => !conocidos.has(n)), []);
  });
});
