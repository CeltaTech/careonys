/* Las pestañas de «Facturación y pagos», con el candado de cada una escrito una sola vez.
   ==========================================================================

   El dinero va junto: saldos de los Clientes, pagos a los Asistentes, lista de precios y precios
   ajustados por índice. Cada pestaña es una dirección propia y conserva el candado que le pone
   App.jsx; acá se repite la misma condición para no mostrar una pestaña que la dirección después
   rechazaría. El menú lateral puede tomar de acá a qué pestaña lleva la entrada de la sección:
   la primera que quien mira puede abrir. */

export const PESTANAS_DE_FACTURACION_Y_PAGOS = [
  {
    clave: 'saldos',
    a: '/facturacion',
    ver: ({ esAdmin, puede, verDirecta }) =>
      verDirecta && (esAdmin || puede('ver_facturacion_cliente') || puede('ver_estado_de_cuenta_cliente')),
  },
  {
    clave: 'pagos',
    a: '/pagos-asistentes',
    ver: ({ esAdmin, puede, hayPadron }) => hayPadron && (esAdmin || puede('ver_pagos_asistente')),
  },
  {
    clave: 'precios',
    a: '/lista-precios',
    ver: ({ esAdmin, puede, verDirecta }) => verDirecta && (esAdmin || puede('ver_facturacion_cliente')),
  },
  {
    clave: 'revisar_precios',
    a: '/revisar-precios',
    ver: ({ esAdmin }) => esAdmin,
  },
];

/** Las pestañas que quien mira puede abrir, en orden. Ante un dato que falta, la pestaña no se ve. */
export function pestanasVisibles(contexto) {
  const puede = typeof contexto?.puede === 'function' ? contexto.puede : () => false;
  const completo = {
    esAdmin: contexto?.esAdmin === true,
    verDirecta: contexto?.verDirecta === true,
    hayPadron: contexto?.hayPadron === true,
    puede,
  };
  return PESTANAS_DE_FACTURACION_Y_PAGOS.filter((p) => p.ver(completo) === true);
}
