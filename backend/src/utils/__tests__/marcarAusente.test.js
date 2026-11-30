/**
 * Quién era el que se quedó esperando el relevo.
 *
 *   npm test --prefix backend
 *
 * POR QUÉ EXISTE ESTA PRUEBA. Cuando un Asistente no llega, el sistema abre un incidente de
 * relevo y ahí anota qué turno de guardia venía terminando: es la persona que se quedó en la casa sin
 * que nadie la reemplace. Si ese turno de guardia no se encuentra, el incidente dice «Ausente sin relevo
 * previo», que es la alerta más grave del sistema — así que elegir mal no es un detalle de
 * presentación, es acusar de algo que no pasó, o dejar a alguien esperando sin avisar.
 *
 * Hasta el 2026-09-05 la elección se hacía comparando las dos horas de reloj como si fueran del
 * mismo día (`hora_fin <= hora_inicio`), y el turno de guardia de noche no lo es: un turno `22:00 → 06:00`
 * termina a la mañana siguiente. Las dos pruebas de la medianoche de acá abajo son justamente las
 * dos caras de ese error, y **fallan** si alguien vuelve a comparar las horas sueltas.
 */
import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';

// La conexión a la base se arma sola al importar, y `createClient` no acepta una dirección
// vacía. Acá no se consulta nada —la función que se prueba es pura—, pero el import la trae.
process.env.SUPABASE_URL = 'http://127.0.0.1:1';
const { laQueTerminoJustoAntes } = await import('../marcarAusente.js');

/** El turno que quedó vacío: mañana del sábado. */
const ENTRANTE = { id: 'entrante', fecha: '2026-09-05', hora_inicio: '08:00', hora_fin: '16:00' };

const NOCHE_DEL_DIA_ANTERIOR = { id: 'noche-anterior', fecha: '2026-09-04', hora_inicio: '22:00', hora_fin: '06:00' };
const NOCHE_DEL_MISMO_DIA = { id: 'noche-siguiente', fecha: '2026-09-05', hora_inicio: '22:00', hora_fin: '06:00' };
const TARDE_DEL_DIA_ANTERIOR = { id: 'tarde-anterior', fecha: '2026-09-04', hora_inicio: '14:00', hora_fin: '22:00' };

describe('laQueTerminoJustoAntes', () => {
  it('sin candidatas no hay saliente: es el caso «ausente sin relevo previo»', () => {
    assert.equal(laQueTerminoJustoAntes(ENTRANTE, []), null);
    assert.equal(laQueTerminoJustoAntes(ENTRANTE, null), null);
  });

  it('elige la que termina más cerca del arranque', () => {
    const elegida = laQueTerminoJustoAntes(ENTRANTE, [TARDE_DEL_DIA_ANTERIOR, NOCHE_DEL_DIA_ANTERIOR]);
    assert.equal(elegida.id, 'noche-anterior');
  });

  it('la que termina justo cuando la otra empieza cuenta: ése es el relevo normal', () => {
    const pegada = { id: 'pegada', fecha: '2026-09-05', hora_inicio: '00:00', hora_fin: '08:00' };
    assert.equal(laQueTerminoJustoAntes(ENTRANTE, [pegada]).id, 'pegada');
  });

  // Primera cara del error de la medianoche: el turno de guardia de noche del día anterior termina a las
  // 06:00 del día del turno vacío, así que es la saliente. Comparando las horas sueltas
  // (`06:00 <= 08:00`) da bien de casualidad; lo que importa es que se la busque en el día
  // anterior, cosa que la consulta vieja no hacía.
  it('la guardia de noche que empezó el día anterior es la saliente', () => {
    const elegida = laQueTerminoJustoAntes(ENTRANTE, [NOCHE_DEL_DIA_ANTERIOR]);
    assert.equal(elegida.id, 'noche-anterior');
  });

  // Segunda cara, y la que rompe de verdad: el turno de guardia de noche del MISMO día empieza a las
  // 22:00 y termina a las 06:00 del día siguiente — o sea, catorce horas DESPUÉS del turno
  // vacío. Comparando las horas sueltas (`06:00 <= 08:00`) figuraba como «ya terminó» y se la
  // señalaba como saliente. No lo es: ni siquiera había empezado.
  it('la guardia de noche del mismo día no es la saliente: termina al otro día', () => {
    assert.equal(laQueTerminoJustoAntes(ENTRANTE, [NOCHE_DEL_MISMO_DIA]), null);
  });

  it('entre las dos noches elige la del día anterior, no la del mismo día', () => {
    const elegida = laQueTerminoJustoAntes(ENTRANTE, [NOCHE_DEL_MISMO_DIA, NOCHE_DEL_DIA_ANTERIOR]);
    assert.equal(elegida.id, 'noche-anterior');
  });

  // El turno de guardia de veinticuatro horas es de las más comunes del rubro y se guarda con las dos
  // horas iguales. Leída literal duraría cero y quedaría descartada por «todavía corriendo».
  it('la guardia de veinticuatro horas del día anterior termina cuando arranca la de hoy', () => {
    const deVeinticuatro = { id: 'de-24', fecha: '2026-09-04', hora_inicio: '08:00', hora_fin: '08:00' };
    assert.equal(laQueTerminoJustoAntes(ENTRANTE, [deVeinticuatro]).id, 'de-24');
  });

  it('una que todavía está corriendo no cuenta', () => {
    const enCurso = { id: 'en-curso', fecha: '2026-09-05', hora_inicio: '06:00', hora_fin: '14:00' };
    assert.equal(laQueTerminoJustoAntes(ENTRANTE, [enCurso]), null);
  });
});

// Dos caminos pueden abrir el pedido de relevo del mismo turno en el mismo instante. La base deja
// uno solo abierto y rechaza el segundo como duplicado; el que pierde tiene que seguir con el pedido
// que abrió el otro, no fallar ni abrir uno nuevo.
describe('abrirPedidoDeRelevo cuando otro lo abrió en el mismo instante', () => {
  /** Base de mentira: cada consulta se resuelve con lo que diga `responder`. */
  function baseDeMentira(responder) {
    return {
      from(tabla) {
        const pedido = { tabla, operacion: 'select', filtros: [] };
        const cadena = {
          select() { return cadena; },
          insert() { pedido.operacion = 'insert'; return cadena; },
          eq(c, v) { pedido.filtros.push(['eq', c, v]); return cadena; },
          is(c, v) { pedido.filtros.push(['is', c, v]); return cadena; },
          in() { return cadena; },
          gte() { return cadena; },
          lte() { return cadena; },
          order() { return cadena; },
          limit() { return cadena; },
          single() { pedido.unico = true; return cadena; },
          maybeSingle() { pedido.unico = true; return cadena; },
          then(ok, mal) { return Promise.resolve(responder(pedido)).then(ok, mal); },
        };
        return cadena;
      },
    };
  }

  it('sigue con el pedido que abrió el otro', async () => {
    const { abrirPedidoDeRelevo } = await import('../marcarAusente.js');
    let lecturas = 0;
    const db = baseDeMentira((p) => {
      if (p.tabla !== 'incidentes_relevo') return { data: [], error: null };
      if (p.operacion === 'insert') return { data: null, error: { code: '23505', message: 'duplicado' } };
      lecturas += 1;
      // La primera lectura no ve nada todavía; la segunda ve el pedido que abrió el otro camino.
      return lecturas === 1 ? { data: [], error: null } : { data: { id: 'el-otro' }, error: null };
    });
    const r = await abrirPedidoDeRelevo({ db, turno_guardia: { id: 'tg', fecha: '2026-09-05' }, prestadoraId: 'p' });
    assert.deepEqual(r, { ok: true, incidenteId: 'el-otro', abierto: false });
  });

  it('otro error al abrir se informa como falla', async () => {
    const { abrirPedidoDeRelevo } = await import('../marcarAusente.js');
    const db = baseDeMentira((p) => {
      if (p.tabla !== 'incidentes_relevo') return { data: [], error: null };
      if (p.operacion === 'insert') return { data: null, error: { code: '42501', message: 'sin permiso' } };
      return { data: [], error: null };
    });
    const r = await abrirPedidoDeRelevo({ db, turno_guardia: { id: 'tg', fecha: '2026-09-05' }, prestadoraId: 'p' });
    assert.equal(r.ok, false);
  });
});
