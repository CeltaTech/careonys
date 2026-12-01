import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { Fragment, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { useEmpresa } from '../../context/EmpresaContext';
import { usePermisos } from '../../context/PermisosContext';
import { useModalidades } from '../../context/ModalidadesContext';
import { useEmergenciasSinAtender } from '../../context/EmergenciasSinAtenderContext';
import { useVetosSinVer } from '../../context/VetosSinVerContext';
import { esAdminOSuperior } from '../../lib/roles';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { MODALIDAD } from '../../lib/modalidades';
import { supabase } from '../../lib/supabaseClient';
import { llamarApiContenidos } from '../../lib/apiContenidos';
import { SelectoresPreferencias } from './SelectoresPreferencias';
import { EquipoNuevo } from './EquipoNuevo';
import { AvisoDeInactividad } from './AvisoDeInactividad';
import { SonidoDeAlarmas } from './SonidoDeAlarmas';
import { useAlarmasQueSuenan } from '../../context/AlarmasQueSuenanContext';
import { TIPOS_DE_ALARMA } from '../../lib/alarmasTomadas';

/* Los dibujos del menú, de trazo, en el color del texto que los rodea. Son los de la maqueta
   de la interfaz (carpeta `celtatech/maquetas`); Facturación no tiene entrada allá y conserva
   el suyo. */
const PERSONAS = (
  <>
    <circle cx="9" cy="8" r="3" />
    <circle cx="17" cy="9" r="2.5" />
    <path d="M3.5 20c.5-4 2.3-6 5.5-6s5 2 5.5 6" />
    <path d="M14 15c2.8-.3 4.9 1.3 5.4 5" />
  </>
);
const SOBRE = (
  <>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m4 7 8 6 8-6" />
  </>
);
const ICONOS = {
  inicio: (
    <>
      <path d="m3 10 9-7 9 7" />
      <path d="M5 9v11h14V9" />
      <path d="M9 20v-6h6v6" />
    </>
  ),
  servicios: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 7h8M8 11h8M8 15h5" />
    </>
  ),
  asistentes: PERSONAS,
  turnos_guardia: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M4 10h16M8 14h3M8 17h5" />
    </>
  ),
  clientes: PERSONAS,
  facturacion: (
    <>
      <path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  informes: (
    <>
      <path d="M4 20h16" />
      <path d="M7 16v-5M12 16V6M17 16v-8" />
    </>
  ),
  comunicacion: SOBRE,
  configuracion: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.8 1.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V20h-2.6v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1-1.8-1.8.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H4v-2.6h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1L7 6.6l.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5V5h2.6v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.8 1.8-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.1v2.6h-.1a1.7 1.7 0 0 0-1.1 1.4Z" />
    </>
  ),
  buscar: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  campana: (
    <>
      <path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </>
  ),
  mensajes: SOBRE,
  menu: <path d="M5 8h14M5 12h14M5 16h14" />,
};

function Icono({ nombre }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONOS[nombre]}
    </svg>
  );
}

function Contador({ cantidad, clase = 'panel-nav-contador' }) {
  const { t } = useLocale();
  if (!(cantidad > 0)) return null;
  return (
    <span className={clase} aria-label={t.nav.esperando_cantidad.replace('{cantidad}', cantidad)}>
      {cantidad}
    </span>
  );
}

// La barra de la izquierda se oculta del todo en el teléfono; ahí la hamburguesa la abre encima.
const TELEFONO = '(max-width: 760px)';

function iniciales(nombre) {
  return (nombre ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0].toUpperCase())
    .join('');
}

// La ruta pertenece a la sección si es la misma o cuelga de ella (`/asistentes/123`).
function coincide(ruta, enlace) {
  if (enlace.end) return ruta === enlace.a;
  return ruta === enlace.a || ruta.startsWith(`${enlace.a}/`);
}

export function Layout() {
  const { t } = useLocale();
  const { usuario, logout } = useAuth();
  const prestadoraId = usePrestadoraActual();
  const { empresa } = useEmpresa();
  const { puede } = usePermisos();
  const { tieneModalidad, ambas, vista, elegirVista, enVista } = useModalidades();
  // El contador de emergencias se pregunta solo cada pocos segundos: del otro lado hay alguien
  // esperando, y no puede depender de que a alguien se le ocurra abrir esa sección.
  const { emergencias: emergenciasSinAtender } = useEmergenciasSinAtender();
  const { vetadas } = useVetosSinVer();
  // Lo que hace sonar el Panel: la misma lista alimenta el sonido y el contador de Continuidad,
  // para que el Panel nunca suene sin mostrar por qué en cualquier pantalla.
  const alarmas = useAlarmasQueSuenan();
  const suenanEnContinuidad = alarmas.suenan.filter((a) => a.tipo !== TIPOS_DE_ALARMA.EMERGENCIA).length;
  const ubicacion = useLocation();
  const navegar = useNavigate();

  const [menuAbierto, setMenuAbierto] = useState(false);
  const [barraOculta, setBarraOculta] = useState(false);
  const [perfilAbierto, setPerfilAbierto] = useState(false);
  const [avisosAbiertos, setAvisosAbiertos] = useState(false);
  const [busqueda, setBusqueda] = useState('');
  const [asistentesEncontrados, setAsistentesEncontrados] = useState([]);
  const [estadoBusqueda, setEstadoBusqueda] = useState('listo');
  const [busquedaAbierta, setBusquedaAbierta] = useState(false);
  const perfilRef = useRef(null);
  const avisosRef = useRef(null);
  const buscadorRef = useRef(null);

  const esAdmin = esAdminOSuperior(usuario?.rol);
  const puedePublicarContenidos = esAdmin || puede('publicar_contenidos');

  // Contenidos aparece para quien publica, y para el resto sólo cuando hay algo publicado para el
  // personal. Si la pregunta falla, la sección no se muestra.
  const [hayContenidos, setHayContenidos] = useState(false);
  useEffect(() => {
    if (!usuario || puedePublicarContenidos) return undefined;
    let vigente = true;
    llamarApiContenidos('/hay')
      .then(({ hay }) => vigente && setHayContenidos(!!hay))
      .catch((err) => {
        console.error(err);
        if (vigente) setHayContenidos(false);
      });
    return () => {
      vigente = false;
    };
  }, [usuario, puedePublicarContenidos]);
  // El nombre de cada modalidad sale de lib/modalidades.js, el mismo lugar del que lo toma el
  // candado de la dirección (App.jsx).
  const directa = tieneModalidad(MODALIDAD.DIRECTA);
  const intermediacion = tieneModalidad(MODALIDAD.INTERMEDIACION);
  const hayPadron = directa || intermediacion;
  // Con las dos habilitadas se mira una por vez: lo propio de cada modalidad aparece sólo cuando
  // es la que está en vista. Lo común, las emergencias y las alertas se ven siempre.
  const verDirecta = directa && enVista(MODALIDAD.DIRECTA);
  const verMatch = intermediacion && enVista(MODALIDAD.INTERMEDIACION);

  /* El menú, como lista de datos. El candado de cada enlace (`ver`) está escrito una sola vez,
     al lado del enlace, y es el mismo que aplica la dirección en App.jsx. */
  const secciones = [
    {
      clave: 'inicio',
      texto: t.nav.sec_inicio,
      enlaces: [
        { a: '/', texto: t.nav.estado_actual, ver: true, end: true },
        { a: '/resumen-del-mes', texto: t.nav.resumen_del_mes, ver: true },
      ],
    },
    {
      clave: 'servicios',
      texto: t.nav.sec_servicios,
      enlaces: [
        { a: '/servicios', texto: t.nav.servicios, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        // Sólo para el Coordinador, y sólo mientras tenga alguna sin ver o esté en la página.
        {
          a: '/decisiones-vetadas',
          texto: t.nav.decisiones_vetadas,
          ver: verDirecta && usuario?.rol === 'coordinador' && (vetadas.length > 0 || ubicacion.pathname === '/decisiones-vetadas'),
          contador: vetadas.length,
          modalidad: MODALIDAD.DIRECTA,
        },
      ],
    },
    {
      clave: 'asistentes',
      texto: t.nav.sec_asistentes,
      enlaces: [
        { a: '/asistentes', texto: t.nav.asistentes, ver: hayPadron },
        { a: '/documentacion', texto: t.nav.documentacion, ver: hayPadron },
        { a: '/postulaciones', texto: t.nav.postulaciones, ver: hayPadron },
        // Una remuneración es dato sensible: el Admin la ve siempre, el Coordinador sólo si su
        // Prestadora se lo habilitó.
        { a: '/pagos-asistentes', texto: t.nav.pagos_asistentes, ver: hayPadron && (esAdmin || puede('ver_pagos_asistente')) },
      ],
    },
    {
      clave: 'turnos_guardia',
      texto: t.nav.sec_turnos_guardia,
      enlaces: [
        { a: '/turnos-guardia', texto: t.nav.turnos_guardia, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        { a: '/emergencias', texto: t.nav.emergencias, ver: hayPadron, contador: emergenciasSinAtender.length, critico: true },
        { a: '/continuidad', texto: t.nav.continuidad, ver: hayPadron, contador: suenanEnContinuidad, critico: true },
        { a: '/verificacion-turnos-guardia', texto: t.nav.verificacion_turnos_guardia, ver: hayPadron },
        { a: '/reportes', texto: t.nav.reportes, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        { a: '/medicacion', texto: t.nav.medicacion, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        { a: '/alertas', texto: t.nav.alertas, ver: directa },
      ],
    },
    {
      clave: 'clientes',
      texto: t.nav.sec_clientes,
      enlaces: [
        { a: '/personas', texto: t.nav.personas, ver: esAdmin || puede('ver_personas') },
        // Una sola sección de Clientes para las dos modalidades: el Cliente es uno solo en la base,
        // y la pantalla muestra lo que cada uno tiene de cada modalidad (pages/Clientes.jsx).
        { a: '/clientes', texto: t.nav.clientes, ver: hayPadron },
        { a: '/cargas-pendientes', texto: t.nav.cargas_pendientes, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        // La plata de Match es de la administración: el mismo candado que la ruta (App.jsx).
        { a: '/intermediacion/clientes', texto: t.nav.intermediacion_clientes, ver: verMatch && esAdmin, modalidad: MODALIDAD.INTERMEDIACION },
      ],
    },
    {
      clave: 'facturacion',
      grupo: 'gestion',
      texto: t.nav.sec_facturacion,
      enlaces: [
        // La facturación y la lista de precios son de la administración o de quien tenga el
        // permiso de ver la facturación; el estado de cuenta, que vive en la misma página, también
        // lo abre su propio permiso. Los mismos candados que las direcciones (App.jsx).
        {
          a: '/facturacion',
          texto: t.nav.facturacion,
          ver: verDirecta && (esAdmin || puede('ver_facturacion_cliente') || puede('ver_estado_de_cuenta_cliente')),
          modalidad: MODALIDAD.DIRECTA,
        },
        { a: '/lista-precios', texto: t.nav.lista_precios, ver: verDirecta && (esAdmin || puede('ver_facturacion_cliente')), modalidad: MODALIDAD.DIRECTA },
        { a: '/intermediacion/formas-de-cobro', texto: t.nav.intermediacion_formas_de_cobro, ver: verMatch && esAdmin, modalidad: MODALIDAD.INTERMEDIACION },
      ],
    },
    {
      clave: 'informes',
      grupo: 'gestion',
      texto: t.nav.sec_informes,
      enlaces: [
        { a: '/informes-obra-social', texto: t.nav.informes_obra_social, ver: verDirecta, modalidad: MODALIDAD.DIRECTA },
        { a: '/auditoria', texto: t.nav.auditoria, ver: esAdmin },
        { a: '/intermediacion/auditoria-legal', texto: t.nav.intermediacion_auditoria_legal, ver: verMatch && esAdmin, modalidad: MODALIDAD.INTERMEDIACION },
      ],
    },
    {
      clave: 'comunicacion',
      grupo: 'gestion',
      texto: t.nav.sec_comunicacion,
      enlaces: [
        { a: '/comunicacion', texto: t.nav.comunicacion, ver: true },
        { a: '/respuestas-preparadas', texto: t.nav.respuestas_preparadas, ver: esAdmin },
        { a: '/contenidos', texto: t.nav.contenidos, ver: puedePublicarContenidos || hayContenidos },
      ],
    },
    {
      clave: 'configuracion',
      grupo: 'gestion',
      texto: t.nav.sec_configuracion,
      enlaces: [
        { a: '/configuracion', texto: t.nav.configuracion, ver: esAdmin },
        { a: '/usuarios-panel', texto: t.nav.usuarios_panel, ver: esAdmin },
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

  const ruta = ubicacion.pathname;
  const seccionActual = secciones.find((seccion) => seccion.visibles.some((enlace) => coincide(ruta, enlace)));

  const avisos = secciones
    .flatMap((seccion) => seccion.visibles)
    .filter((enlace) => enlace.contador > 0)
    .sort((a, b) => Number(Boolean(b.critico)) - Number(Boolean(a.critico)));
  const totalAvisos = avisos.reduce((suma, enlace) => suma + enlace.contador, 0);
  // Mientras haya una emergencia sin atender, Notificaciones se ve en rojo desde cualquier página.
  const hayAvisoCritico = avisos.some((aviso) => aviso.critico);

  // Al cambiar de dirección se cierra todo lo desplegado.
  useEffect(() => {
    setMenuAbierto(false);
    setPerfilAbierto(false);
    setAvisosAbiertos(false);
    setBusquedaAbierta(false);
  }, [ruta]);

  // Un clic afuera cierra el desplegable abierto.
  useEffect(() => {
    function alHacerClic(evento) {
      if (perfilRef.current && !perfilRef.current.contains(evento.target)) setPerfilAbierto(false);
      if (avisosRef.current && !avisosRef.current.contains(evento.target)) setAvisosAbiertos(false);
      if (buscadorRef.current && !buscadorRef.current.contains(evento.target)) setBusquedaAbierta(false);
    }
    document.addEventListener('mousedown', alHacerClic);
    return () => document.removeEventListener('mousedown', alHacerClic);
  }, []);

  // El buscador encuentra Asistentes de la Prestadora actual por nombre.
  const texto = busqueda.trim();
  useEffect(() => {
    if (!hayPadron || !prestadoraId || texto.length < 2) {
      setAsistentesEncontrados([]);
      setEstadoBusqueda('listo');
      return undefined;
    }
    let vigente = true;
    setEstadoBusqueda('cargando');
    const espera = setTimeout(async () => {
      const limpio = texto.replace(/[%_,()]/g, '');
      const { data, error } = await supabase
        .from('asistentes')
        .select('id, nombre')
        .eq('prestadora_id', prestadoraId)
        .eq('cuenta_desactivada', false)
        .ilike('nombre', `%${limpio}%`)
        .order('nombre')
        .limit(6);
      if (!vigente) return;
      if (error) {
        console.error(error);
        setAsistentesEncontrados([]);
        setEstadoBusqueda('error');
        return;
      }
      setAsistentesEncontrados(data ?? []);
      setEstadoBusqueda('listo');
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [texto, hayPadron, prestadoraId]);

  const normalizar = (valor) => valor.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const paginasEncontradas =
    texto.length < 2
      ? []
      : secciones
          .flatMap((seccion) => seccion.visibles.map((enlace) => ({ ...enlace, seccion: seccion.texto })))
          .filter((enlace) => normalizar(enlace.texto).includes(normalizar(texto)))
          .slice(0, 6);
  const resultados = [
    ...asistentesEncontrados.map((asistente) => ({
      a: `/asistentes/${asistente.id}`,
      texto: asistente.nombre,
      detalle: t.nav.sec_asistentes,
    })),
    ...paginasEncontradas.map((enlace) => ({ a: enlace.a, texto: enlace.texto, detalle: enlace.seccion })),
  ];

  function alBuscar(evento) {
    evento.preventDefault();
    if (resultados.length > 0) navegar(resultados[0].a);
  }

  // Al cambiar de modalidad se vuelve al inicio, que muestra lo de la modalidad elegida.
  function alElegirModalidad(modalidad) {
    if (modalidad === vista) return;
    elegirVista(modalidad);
    navegar('/');
  }

  const rolTexto = usuario?.rol ? t.usuarios_panel[`rol_${usuario.rol}`] : '';

  // El rótulo del grupo va una sola vez, antes de la primera sección visible que pertenece a él.
  const gruposVistos = new Set();
  const primeraDeGrupo = new Set();
  for (const seccion of secciones) {
    if (seccion.grupo && !gruposVistos.has(seccion.grupo)) {
      gruposVistos.add(seccion.grupo);
      primeraDeGrupo.add(seccion.clave);
    }
  }
  const rotuloDeGrupo = { gestion: t.nav.grupo_gestion };

  // En el teléfono la hamburguesa abre la barra encima del contenido; en pantalla ancha la oculta
  // o la vuelve a mostrar.
  function alTocarHamburguesa() {
    if (window.matchMedia?.(TELEFONO).matches) setMenuAbierto((abierto) => !abierto);
    else setBarraOculta((oculta) => !oculta);
  }

  return (
    <div className={`panel-layout${menuAbierto ? ' menu-abierto' : ''}${barraOculta ? ' barra-oculta' : ''}`}>
      <a className="salto-al-contenido" href="#contenido-principal">
        {t.nav.saltar_al_contenido}
      </a>
      <aside className="panel-sidebar">
        <div className="panel-logo">{empresa?.nombre ?? ''}</div>
        {ambas && (
          <div className="panel-modalidad" role="group" aria-label={t.nav.modalidad_en_vista}>
            {[
              [MODALIDAD.DIRECTA, t.configuracion.modalidades_directa],
              [MODALIDAD.INTERMEDIACION, t.configuracion.modalidades_intermediacion],
            ].map(([modalidad, nombre]) => (
              <button
                key={modalidad}
                type="button"
                className={vista === modalidad ? 'activa' : undefined}
                aria-pressed={vista === modalidad}
                onClick={() => alElegirModalidad(modalidad)}
              >
                {nombre}
              </button>
            ))}
          </div>
        )}
        <nav aria-label={t.nav.menu_principal}>
          {secciones.map((seccion) => (
            <Fragment key={seccion.clave}>
              {primeraDeGrupo.has(seccion.clave) && (
                <div className="panel-nav-grupo">{rotuloDeGrupo[seccion.grupo]}</div>
              )}
              <NavLink
                to={seccion.visibles[0].a}
                end={seccion.visibles[0].end}
                className={seccion === seccionActual ? 'active' : undefined}
                aria-current={seccion === seccionActual ? 'page' : undefined}
              >
                <Icono nombre={seccion.clave} />
                <span className="panel-nav-etiqueta">{seccion.texto}</span>
                <Contador cantidad={seccion.contador} />
              </NavLink>
            </Fragment>
          ))}
        </nav>
        <div className="panel-perfil" ref={perfilRef}>
          {perfilAbierto && (
            <div className="panel-perfil-menu">
              <NavLink to="/seguridad">{t.nav.seguridad}</NavLink>
              <SelectoresPreferencias />
              <button type="button" className="panel-salir" onClick={logout}>
                {t.nav.cerrar_sesion}
              </button>
            </div>
          )}
          <button
            type="button"
            className="panel-perfil-boton"
            aria-expanded={perfilAbierto}
            onClick={() => setPerfilAbierto((abierto) => !abierto)}
          >
            <span className="panel-avatar" aria-hidden="true">{iniciales(usuario?.nombre)}</span>
            <span className="panel-perfil-datos">
              <span className="panel-perfil-nombre">{usuario?.nombre}</span>
              <span className="panel-perfil-detalle">{rolTexto}</span>
              <span className="panel-perfil-organizacion">{empresa?.nombre ?? ''}</span>
            </span>
            <span className="panel-perfil-flecha" aria-hidden="true">⌄</span>
          </button>
        </div>
      </aside>
      <div className="panel-velo" onClick={() => setMenuAbierto(false)} aria-hidden="true" />
      <div className="panel-main">
        <EquipoNuevo />
        <header className="panel-header">
          <button
            type="button"
            className="panel-header-hamburguesa"
            aria-label={t.nav.abrir_menu}
            aria-expanded={menuAbierto || !barraOculta}
            onClick={alTocarHamburguesa}
          >
            <Icono nombre="menu" />
          </button>
          <form className="panel-buscador" role="search" ref={buscadorRef} onSubmit={alBuscar}>
            <Icono nombre="buscar" />
            <input
              type="search"
              value={busqueda}
              placeholder={t.nav.buscar}
              aria-label={t.nav.buscar}
              onChange={(evento) => {
                setBusqueda(evento.target.value);
                setBusquedaAbierta(true);
              }}
              onFocus={() => setBusquedaAbierta(true)}
            />
            {busquedaAbierta && texto.length >= 2 && (
              <ul className="panel-desplegable">
                {estadoBusqueda === 'error' && (
                  <li className="panel-desplegable-nada" role="alert">{t.comun.error_generico}</li>
                )}
                {estadoBusqueda === 'cargando' && resultados.length === 0 && (
                  <li className="panel-desplegable-nada" role="status">{t.comun.cargando}</li>
                )}
                {estadoBusqueda === 'listo' && resultados.length === 0 && (
                  <li className="panel-desplegable-nada">{t.nav.sin_resultados}</li>
                )}
                {resultados.map((resultado) => (
                  <li key={resultado.a}>
                    <NavLink to={resultado.a} onClick={() => setBusqueda('')}>
                      {resultado.texto}
                      <small>{resultado.detalle}</small>
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </form>
          <div className="panel-header-acciones">
            <div className="panel-notificaciones" ref={avisosRef}>
              <button
                type="button"
                className={`panel-header-enlace${hayAvisoCritico ? ' panel-notificaciones-critico' : ''}`}
                aria-expanded={avisosAbiertos}
                onClick={() => setAvisosAbiertos((abierto) => !abierto)}
              >
                <Icono nombre="campana" />
                {t.nav.notificaciones}
                <Contador cantidad={totalAvisos} clase="panel-header-contador" />
              </button>
              {avisosAbiertos && (
                <ul className="panel-desplegable">
                  {avisos.length === 0 ? (
                    <li className="panel-desplegable-nada">{t.nav.sin_notificaciones}</li>
                  ) : (
                    avisos.map((aviso) => (
                      <li key={aviso.a} className={aviso.critico ? 'panel-desplegable-critico' : undefined}>
                        <NavLink to={aviso.a}>
                          {aviso.texto}
                          <Contador cantidad={aviso.contador} />
                        </NavLink>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </div>
            {/* Sin contador: el Panel no lleva cuenta de mensajes sin leer. */}
            <NavLink to="/comunicacion" className="panel-header-enlace">
              <Icono nombre="mensajes" />
              {t.nav.mensajes}
            </NavLink>
          </div>
        </header>
        <AvisoDeInactividad />
        {alarmas.sonidoActivo && (
          <SonidoDeAlarmas suenan={alarmas.suenan} tiempos={alarmas.tiempos} ahora={alarmas.ahora} />
        )}
        <main className="panel-content" id="contenido-principal" tabIndex={-1}>
          {seccionActual && seccionActual.visibles.length > 1 && (
            <nav className="panel-subnav" aria-label={seccionActual.texto}>
              {seccionActual.visibles.map((enlace) => (
                <NavLink key={enlace.a} to={enlace.a} end={enlace.end}>
                  {enlace.texto}
                  <Contador cantidad={enlace.contador} />
                </NavLink>
              ))}
            </nav>
          )}
          <Outlet />
        </main>
      </div>
    </div>
  );
}
