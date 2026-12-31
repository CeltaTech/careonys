import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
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
import { BarraSuperior } from './BarraSuperior';
import { useAlarmasQueSuenan } from '../../context/AlarmasQueSuenanContext';
import { TIPOS_DE_ALARMA } from '../../lib/alarmasTomadas';
import { enlaceActual, seccionesDelMenu } from './menuDelPanel';

/* Los dibujos del menú, de trazo, en el color del texto que los rodea. Son los de la maqueta
   de la interfaz (carpeta `celtatech/maquetas`). */
const PERSONAS = (
  <>
    <circle cx="9" cy="8" r="3" />
    <circle cx="17" cy="9" r="2.5" />
    <path d="M3.5 20c.5-4 2.3-6 5.5-6s5 2 5.5 6" />
    <path d="M14 15c2.8-.3 4.9 1.3 5.4 5" />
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
  comunicacion: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m4 7 8 6 8-6" />
    </>
  ),
  servicios: (
    <>
      <rect x="4" y="3" width="16" height="18" rx="2" />
      <path d="M8 7h8M8 11h8M8 15h5" />
    </>
  ),
  turnos_guardia: (
    <>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M8 3v4M16 3v4M4 10h16M8 14h3M8 17h5" />
    </>
  ),
  asistentes: PERSONAS,
  clientes: PERSONAS,
  tareas: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="2" />
      <path d="m8 12 3 3 5-6" />
    </>
  ),
  reclutamiento: (
    <>
      <circle cx="10" cy="8" r="3.5" />
      <path d="M3.5 20c.6-4 2.8-6 6.5-6 1.4 0 2.6.3 3.6.9" />
      <path d="M18 14v6M15 17h6" />
    </>
  ),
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
  flecha: <path d="m9 6 6 6-6 6" />,
  menu: <path d="M5 8h14M5 12h14M5 16h14" />,
};

function Icono({ nombre }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONOS[nombre]}
    </svg>
  );
}

// El contador del menú es neutro: dice cuántas cosas esperan, no las pinta de alarma. Lo que
// suena se avisa en la barra de arriba.
function Contador({ cantidad }) {
  const { t } = useLocale();
  if (!(cantidad > 0)) return null;
  return (
    <span className="panel-nav-contador" aria-label={t.nav.esperando_cantidad.replace('{cantidad}', cantidad)}>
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
  const suenanEnContinuidad = alarmas.suenan.filter(
    (a) => a.tipo !== TIPOS_DE_ALARMA.EMERGENCIA && a.tipo !== TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP,
  ).length;
  const ubicacion = useLocation();
  const navegar = useNavigate();

  const [menuAbierto, setMenuAbierto] = useState(false);
  const [barraOculta, setBarraOculta] = useState(false);
  const [perfilAbierto, setPerfilAbierto] = useState(false);
  // Las secciones que la persona plegó o desplegó a mano. La sección donde está parada se ve
  // siempre abierta.
  const [desplegadas, setDesplegadas] = useState({});
  const [busqueda, setBusqueda] = useState('');
  const [asistentesEncontrados, setAsistentesEncontrados] = useState([]);
  const [estadoBusqueda, setEstadoBusqueda] = useState('listo');
  const [busquedaAbierta, setBusquedaAbierta] = useState(false);
  const perfilRef = useRef(null);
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

  const ruta = ubicacion.pathname;
  const secciones = seccionesDelMenu({
    t,
    rol: usuario?.rol,
    esAdmin,
    puede,
    directa,
    hayPadron,
    verDirecta,
    verMatch,
    vetadas: vetadas.length,
    rutaActual: ruta,
    emergencias: emergenciasSinAtender.length,
    suenanEnContinuidad,
    puedePublicarContenidos,
    hayContenidos,
  });
  const actual = enlaceActual(secciones, ruta, ubicacion.search);
  const seccionActual = secciones.find((seccion) => seccion.visibles.includes(actual));

  // Al cambiar de dirección se cierra todo lo desplegado.
  useEffect(() => {
    setMenuAbierto(false);
    setPerfilAbierto(false);
    setBusquedaAbierta(false);
  }, [ruta, ubicacion.search]);

  // Un clic afuera cierra el desplegable abierto.
  useEffect(() => {
    function alHacerClic(evento) {
      if (perfilRef.current && !perfilRef.current.contains(evento.target)) setPerfilAbierto(false);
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

  const estaDesplegada = (seccion) => desplegadas[seccion.clave] ?? seccion === seccionActual;
  function alternarSeccion(seccion) {
    setDesplegadas((antes) => ({ ...antes, [seccion.clave]: !estaDesplegada(seccion) }));
  }

  // En el teléfono la hamburguesa abre la barra encima del contenido; en pantalla ancha la oculta
  // o la vuelve a mostrar.
  function alTocarHamburguesa() {
    if (window.matchMedia?.(TELEFONO).matches) setMenuAbierto((abierto) => !abierto);
    else setBarraOculta((oculta) => !oculta);
  }

  function claseDeEnlace(enlace, base) {
    return `${base}${enlace === actual ? ' active' : ''}`;
  }

  return (
    <div className={`panel-layout${menuAbierto ? ' menu-abierto' : ''}${barraOculta ? ' barra-oculta' : ''}`}>
      <a className="salto-al-contenido" href="#contenido-principal">
        {t.nav.saltar_al_contenido}
      </a>
      <aside className="panel-sidebar">
        <div className="panel-logo">{empresa?.nombre ?? ''}</div>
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
            onKeyDown={(evento) => {
              if (evento.key === 'Escape') setBusquedaAbierta(false);
            }}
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
                  <Link to={resultado.a} onClick={() => setBusqueda('')}>
                    {resultado.texto}
                    <small>{resultado.detalle}</small>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </form>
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
        <nav className="panel-nav" aria-label={t.nav.menu_principal}>
          {secciones.map((seccion) => {
            const unica = seccion.visibles.length === 1;
            const abierta = !unica && estaDesplegada(seccion);
            const idLista = `panel-nav-${seccion.clave}`;
            const principal = seccion.visibles[0];
            return (
              <Fragment key={seccion.clave}>
                {primeraDeGrupo.has(seccion.clave) && (
                  <div className="panel-nav-grupo">{rotuloDeGrupo[seccion.grupo]}</div>
                )}
                <div className={`panel-nav-seccion${seccion === seccionActual ? ' actual' : ''}`}>
                  <Link
                    to={principal.a}
                    className={unica ? claseDeEnlace(principal, 'panel-nav-titulo') : 'panel-nav-titulo'}
                    aria-current={unica && principal === actual ? 'page' : undefined}
                  >
                    <Icono nombre={seccion.clave} />
                    <span className="panel-nav-etiqueta">{seccion.texto}</span>
                    {!abierta && <Contador cantidad={seccion.contador} />}
                  </Link>
                  {!unica && (
                    <button
                      type="button"
                      className={`panel-nav-plegar${abierta ? ' abierta' : ''}`}
                      aria-expanded={abierta}
                      aria-controls={idLista}
                      aria-label={(abierta ? t.nav.ocultar_opciones : t.nav.mostrar_opciones).replace('{seccion}', seccion.texto)}
                      onClick={() => alternarSeccion(seccion)}
                    >
                      <Icono nombre="flecha" />
                    </button>
                  )}
                </div>
                {!unica && (
                  <ul className="panel-nav-lista" id={idLista} hidden={!abierta}>
                    {seccion.visibles.map((enlace) => (
                      <li key={enlace.a}>
                        <Link
                          to={enlace.a}
                          className={claseDeEnlace(enlace, 'panel-nav-enlace')}
                          aria-current={enlace === actual ? 'page' : undefined}
                        >
                          <span className="panel-nav-etiqueta">{enlace.texto}</span>
                          <Contador cantidad={enlace.contador} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </Fragment>
            );
          })}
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
          <BarraSuperior />
        </header>
        <AvisoDeInactividad />
        {alarmas.sonidoActivo && (
          <SonidoDeAlarmas suenan={alarmas.suenan} tiempos={alarmas.tiempos} ahora={alarmas.ahora} />
        )}
        <main className="panel-content" id="contenido-principal" tabIndex={-1}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
