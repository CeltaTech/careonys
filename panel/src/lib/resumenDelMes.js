// Las cuentas de los gráficos del Inicio: Servicios mes por mes, Prestaciones y Ventas.
// ============================================================================
//
// Acá sólo se cuenta. Las filas las trae la pantalla y el dibujo lo hace ella; así cada cuenta se
// puede probar sin base y sin navegador.

import { correElDia } from './vigenciaPrestacion';

/** El primer día de un mes corrido `meses` desde el de `diaIso`. */
function primeroCorrido(diaIso, meses) {
  const [a, m] = String(diaIso).slice(0, 7).split('-').map(Number);
  const total = a * 12 + (m - 1) + meses;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`;
}

/**
 * Los últimos `cuantos` meses hasta el de hoy incluido, del más viejo al más nuevo:
 * `[{ mes: 'AAAA-MM', desde, hasta }]`, con `desde` incluido y `hasta` sin incluir.
 */
export function mesesHaciaAtras(hoy, cuantos = 12) {
  const meses = [];
  for (let i = cuantos - 1; i >= 0; i -= 1) {
    const desde = primeroCorrido(hoy, -i);
    meses.push({ mes: desde.slice(0, 7), desde, hasta: primeroCorrido(desde, 1) });
  }
  return meses;
}

/**
 * Cuántos Servicios estuvieron en pie algún día de cada mes. Un Servicio cuenta en un mes si su
 * período —de `vigente_desde` a `vigente_hasta`, incluido; sin fin, sigue abierto— toca ese mes.
 * Sin `vigente_desde` no cuenta: no se puede decir cuándo empezó.
 */
export function serviciosMesPorMes(servicios, meses) {
  return meses.map(({ mes, desde, hasta }) => ({
    mes,
    cantidad: (servicios ?? []).filter((s) => {
      if (!s?.vigente_desde) return false;
      if (s.vigente_desde >= hasta) return false;
      return !s.vigente_hasta || s.vigente_hasta >= desde;
    }).length,
  }));
}

/** De mayor a menor, y a igual cantidad por nombre, para que el gráfico no cambie de orden solo. */
const porCantidad = (a, b) => b.cantidad - a.cantidad || String(a.nombre).localeCompare(String(b.nombre));

/** Cuántas Prestaciones corren hoy, por tipo: `[{ nombre, cantidad }]`. */
export function contarPrestaciones(prestaciones, hoy) {
  const cuenta = new Map();
  for (const p of prestaciones ?? []) {
    if (!correElDia(p, hoy)) continue;
    const nombre = p.tipo_servicio || null;
    cuenta.set(nombre, (cuenta.get(nombre) ?? 0) + 1);
  }
  return [...cuenta.entries()].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort(porCantidad);
}

/**
 * Cuánto se vende hoy por tipo de Prestación, una torta por moneda: importes de monedas distintas
 * no se suman. Devuelve `[{ moneda, total, tramos: [{ nombre, cantidad }] }]`, con `cantidad`
 * como importe. Una Prestación sin precio o sin moneda no entra: no se sabe cuánto vale.
 */
export function ventasPorPrestacion(prestaciones, hoy) {
  const porMoneda = new Map();
  for (const p of prestaciones ?? []) {
    if (!correElDia(p, hoy)) continue;
    const importe = Number(p.precio_final);
    if (!p.moneda || !Number.isFinite(importe) || importe <= 0) continue;
    if (!porMoneda.has(p.moneda)) porMoneda.set(p.moneda, new Map());
    const tramos = porMoneda.get(p.moneda);
    const nombre = p.tipo_servicio || null;
    tramos.set(nombre, (tramos.get(nombre) ?? 0) + importe);
  }
  return [...porMoneda.entries()]
    .map(([moneda, tramos]) => {
      const lista = [...tramos.entries()].map(([nombre, cantidad]) => ({ nombre, cantidad })).sort(porCantidad);
      return { moneda, total: lista.reduce((s, x) => s + x.cantidad, 0), tramos: lista };
    })
    .sort((a, b) => a.moneda.localeCompare(b.moneda));
}
