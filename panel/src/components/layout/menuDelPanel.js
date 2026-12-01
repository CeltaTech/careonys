import { MODALIDAD } from '../../lib/modalidades';
import { pestanasVisibles } from '../../pages/facturacionYPagos';

/* EL MENÚ DEL PANEL, como lista de datos.
   ==========================================================================

   Las secciones y su orden son los del diseño v2. Cada enlace lleva su candado (`ver`)
   escrito una sola vez, al lado del enlace, y es el mismo que aplica la dirección en App.jsx.

   Un enlace puede apuntar a una vista de una página (`/turnos-guardia?vista=continuidad`). La
   vista se compara aparte de la dirección, porque la dirección sola no distingue una vista de
   otra de la misma página.

   Lugar reservado para lo que todavía no existe (docs/PLAN_HASTA_PRODUCCION.md, «Dónde van las
   funciones previstas»): la conversación del Servicio va en Comunicación; Capacitación y Empresas
   tercerizadas van en Asistentes; las etapas del reclutamiento, adentro de Postulaciones. */

/**
 * @param {object} p
 * @param {object} p.t Los textos del idioma en uso.
 * @returns {{ clave: string, grupo?: string, texto: string, enlaces: object[] }[]}
 */
export function seccionesDelMenu({
  t,
  rol,
  esAdmin,
  puede,
  directa,
  hayPadron,
  verDirecta,
  verMatch,
  vetadas,
  rutaActual,
  emergencias,
  suenanEnContinuidad,
  puedePublicarContenidos,
  hayContenidos,
}) {
  return [
    {
      clave: 'inicio',
      texto: t.nav.sec_panel_control,
      enlaces: [{ a: '/', texto: t.nav.sec_panel_control, ver: true, end: true }],
    },
    {
      clave: 'comunicacion',
      texto: t.nav.sec_comunicaciones,
      enlaces: [
        { a: '/comunicacion', texto: t.nav.comunicacion, ver: true },
        { a: '/contenidos', texto: t.nav.contenidos, ver: puedePublicarContenidos || hayContenidos },
      ],
    },
    {
      clave: 'servicios',
      texto: t.nav.sec_servicios,
      enlaces: [{ a: '/servicios', texto: t.nav.servicios, ver: verDirecta, modalidad: MODALIDAD.DIRECTA }],
    },
    {
      clave: 'turnos_guardia',
      texto: t.nav.sec_guardias,
      enlaces: [
        { a: '/turnos-guardia', texto: t.nav.turnos_guardia, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        { a: '/turnos-guardia?vista=continuidad', texto: t.nav.continuidad, ver: hayPadron, contador: suenanEnContinuidad },
        { a: '/turnos-guardia?vista=emergencias', texto: t.nav.emergencias, ver: hayPadron, contador: emergencias },
        { a: '/turnos-guardia?vista=verificacion', texto: t.nav.verificacion_turnos_guardia, ver: hayPadron },
      ],
    },
    {
      clave: 'asistentes',
      texto: t.nav.sec_asistentes,
      enlaces: [
        { a: '/asistentes', texto: t.nav.asistentes, ver: hayPadron },
        { a: '/documentacion', texto: t.nav.documentacion_a_regularizar, ver: hayPadron },
      ],
    },
    {
      clave: 'clientes',
      texto: t.nav.sec_clientes,
      enlaces: [
        // Una sola sección de Clientes para las dos modalidades: el Cliente es uno solo en la base,
        // y la pantalla muestra lo que cada uno tiene de cada modalidad (pages/Clientes.jsx).
        { a: '/clientes', texto: t.nav.clientes, ver: hayPadron },
        { a: '/personas', texto: t.nav.personas, ver: esAdmin || puede('ver_personas') },
        // La plata de Match es de la administración: el mismo candado que la ruta (App.jsx).
        { a: '/intermediacion/clientes', texto: t.nav.intermediacion_clientes, ver: verMatch && esAdmin, modalidad: MODALIDAD.INTERMEDIACION },
      ],
    },
    {
      clave: 'tareas',
      grupo: 'gestion',
      texto: t.nav.sec_tareas_pendientes,
      enlaces: [
        { a: '/cargas-pendientes', texto: t.nav.cargas_pendientes, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        // Sólo para el Coordinador, y sólo mientras tenga alguna sin ver o esté en la página.
        {
          a: '/decisiones-vetadas',
          texto: t.nav.decisiones_vetadas,
          ver: verDirecta && rol === 'coordinador' && (vetadas > 0 || rutaActual === '/decisiones-vetadas'),
          contador: vetadas,
          modalidad: MODALIDAD.DIRECTA,
        },
      ],
    },
    {
      clave: 'reclutamiento',
      grupo: 'gestion',
      texto: t.nav.sec_reclutamiento,
      enlaces: [{ a: '/postulaciones', texto: t.nav.postulaciones, ver: hayPadron }],
    },
    {
      clave: 'facturacion',
      grupo: 'gestion',
      texto: t.nav.sec_facturacion_y_pagos,
      enlaces: [
        // Una sola entrada para las pestañas de la página: lleva a la primera que quien mira puede
        // abrir, y queda marcada en cualquiera de ellas. Los candados son los de cada pestaña.
        ...entradaDeFacturacion({ t, esAdmin, puede, verDirecta, hayPadron }),
        { a: '/intermediacion/formas-de-cobro', texto: t.nav.intermediacion_formas_de_cobro, ver: verMatch && esAdmin, modalidad: MODALIDAD.INTERMEDIACION },
      ],
    },
    {
      clave: 'informes',
      grupo: 'gestion',
      texto: t.nav.sec_reportes,
      enlaces: [
        { a: '/salud-del-paciente?vista=reportes', texto: t.nav.reportes, ver: verDirecta, modalidad: MODALIDAD.DIRECTA, predeterminada: true },
        { a: '/salud-del-paciente?vista=medicacion', texto: t.nav.medicacion, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        { a: '/salud-del-paciente?vista=estado', texto: t.nav.alertas, ver: directa },
        { a: '/informes-obra-social', texto: t.nav.informes_obra_social, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        { a: '/auditoria', texto: t.nav.auditoria, ver: esAdmin },
        { a: '/intermediacion/auditoria-legal', texto: t.nav.intermediacion_auditoria_legal, ver: verMatch && esAdmin, modalidad: MODALIDAD.INTERMEDIACION },
      ],
    },
    {
      clave: 'configuracion',
      grupo: 'gestion',
      texto: t.nav.sec_configuracion,
      enlaces: [
        { a: '/configuracion', texto: t.nav.configuracion, ver: esAdmin },
        { a: '/usuarios-panel', texto: t.nav.usuarios_panel, ver: esAdmin },
        { a: '/respuestas-preparadas', texto: t.nav.plantillas, ver: esAdmin },
        { a: '/importacion', texto: t.nav.importacion, ver: esAdmin || puede('importar_datos_masivos') },
        { a: '/habilitar-clave', texto: t.nav.habilitar_clave, ver: esAdmin || puede('habilitar_cambio_de_clave') },
        { a: '/intermediacion/funciones-con-riesgo-legal', texto: t.nav.intermediacion_funciones_riesgo, ver: verMatch, modalidad: MODALIDAD.INTERMEDIACION },
      ],
    },
  ]
    .map((seccion) => {
      const visibles = seccion.enlaces.filter((enlace) => enlace.ver);
      return {
        ...seccion,
        visibles,
        contador: visibles.reduce((suma, enlace) => suma + (enlace.contador ?? 0), 0),
      };
    })
    .filter((seccion) => seccion.visibles.length > 0);
}

function entradaDeFacturacion(contexto) {
  const pestanas = pestanasVisibles(contexto);
  if (pestanas.length === 0) return [];
  return [
    {
      a: pestanas[0].a,
      texto: contexto.t.nav.sec_facturacion_y_pagos,
      ver: true,
      tambien: pestanas.map((pestana) => pestana.a),
    },
  ];
}

function partes(a) {
  const [ruta, consulta = ''] = a.split('?');
  return { ruta, vista: new URLSearchParams(consulta).get('vista') };
}

/* El enlace que corresponde a donde se está parado. Primero el que nombra la vista abierta; si
   ninguno la nombra, el de la dirección sola, o el de la vista que la página abre sin que se la
   pidan (`predeterminada`). La dirección incluye lo que cuelga de ella: `/asistentes/123` es de
   «Asistentes». */
export function enlaceActual(secciones, pathname, search) {
  const vistaAbierta = new URLSearchParams(search).get('vista');
  const enlaces = secciones.flatMap((seccion) => seccion.visibles);
  const cuelga = (ruta) => pathname === ruta || (ruta !== '/' && pathname.startsWith(`${ruta}/`));

  const conVista = enlaces.find((enlace) => {
    const { ruta, vista } = partes(enlace.a);
    return vista && pathname === ruta && vista === vistaAbierta;
  });
  if (conVista) return conVista;

  const vistasConEnlace = new Set(
    enlaces.map((enlace) => partes(enlace.a)).filter((p) => p.ruta === pathname && p.vista).map((p) => p.vista),
  );
  const sinVista = enlaces.find((enlace) => {
    const { ruta, vista } = partes(enlace.a);
    if (vista) return false;
    if (enlace.end) return pathname === ruta;
    const rutas = enlace.tambien ?? [ruta];
    return rutas.some(cuelga) && !vistasConEnlace.has(vistaAbierta);
  });
  if (sinVista) return sinVista;

  return enlaces.find((enlace) => {
    const { ruta, vista } = partes(enlace.a);
    return vista && enlace.predeterminada && pathname === ruta;
  });
}
