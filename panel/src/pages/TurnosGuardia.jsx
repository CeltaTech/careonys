import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { supabase } from '../lib/supabaseClient';
import { useFiltros } from '../hooks/useFiltros';
import { EstadoLista } from '../components/layout/EstadoLista';
import { Button } from '../components/ui/Button';
import { propsDeFilaQueAbre } from '../lib/filaQueAbre';
import { Alert } from '../components/ui/Alert';
import { NuevoTurnoGuardiaModal } from './turnos_guardia/NuevoTurnoGuardiaModal';
import { PanelDelTurnoGuardia } from './turnos_guardia/PanelDelTurnoGuardia';
import { textoDelAsignado } from '../lib/asignadoDelTurno';
import { RESOLUCION, resolverSenalado } from '../lib/senaladoEnLaDireccion';
import { VISTAS_DE_GUARDIAS, ejeDeLaDireccion, vistaDeLaDireccion } from './turnos_guardia/semanaDeGuardias';
import { Continuidad } from './Continuidad';
import { EmergenciasEnTurnoGuardia } from './EmergenciasEnTurnoGuardia';
import { Evv } from './Evv';
import { GrillaTurnosGuardia } from './turnos_guardia/GrillaTurnosGuardia';
import { BarraAccionesMasivas } from './turnos_guardia/BarraAccionesMasivas';
import { TurnosGuardiaSinCerrar } from './turnos_guardia/TurnosGuardiaSinCerrar';
import { FILA_SIN_CUBRIR, estaSinCubrir, filaDeTurnoGuardia } from '../lib/cobertura';
import { cargarPacientesDeTurnosGuardia, conPacientes, textoDePacientes } from '../lib/pacientesDeTurnoGuardia';
import { SITUACION, situacionDeTurnoGuardia } from '../lib/semaforoTurnoGuardia';
import { claseBadgeTono, TONO } from '../lib/tonos';
import { reasignarTurnoGuardia } from '../lib/reasignarTurnoGuardia';
import {
  cargarAsignacionesPendientes,
  pedidoDeConfirmacion,
  pedidoDeConfirmacionDelMovimiento,
  quienTieneElTurnoGuardia,
} from '../lib/asignarTurnoGuardia';
import { useConfirmacion } from '../context/ConfirmacionContext';
import { moverTurnoGuardia } from '../lib/moverTurnoGuardia';
import { mensajeDeError } from '../lib/errores';
import { excepcionPorId } from '../lib/excepciones';
import { con } from '../lib/textos';
import { useUmbrales } from '../context/UmbralesContext';
import { usePedidosDeAutorizacion } from '../context/PedidosDeAutorizacionContext';
import { SolicitudDeIngresoModal } from './turnos_guardia/SolicitudDeIngresoModal';
import { AsignarConDocumentosModal } from './turnos_guardia/AsignarConDocumentosModal';
import { useAuth } from '../context/AuthContext';
import { usePermisos } from '../context/PermisosContext';
import { esAdminOSuperior } from '../lib/roles';
// Las dos vienen del punto único de verdad de las fechas. Esta pantalla tenía su propia copia de
// `hoyISO`, escrita con `toISOString()` a secas, que devuelve el día en huso cero: quien mira
// desde Buenos Aires después de las nueve de la noche abría la lista en el día siguiente, y las
// guardias que estaba buscando ya no estaban. La de `lib/horarios.js` corre el huso antes de
// cortar, y es la que usa todo el resto del Panel.
import { hoyISO, sumarDias } from '../lib/horarios';
import {
  VISTAS,
  ZOOMS,
  desdeDeLaConsulta,
  guardarPreferencia,
  leerPreferencia,
  rangoDeVista,
  tocaElRango,
} from '../lib/agendaTurnosGuardia';
import { textoDelHorario } from '../lib/horarioDeTurnoGuardia';
import { aplicarAccionesMasivas } from '../lib/aplicarAccionesMasivas';
import { cargarTurnosCubiertosPorSuplente } from '../lib/turnosCubiertosPorSuplente';
import './listadosMaqueta.css';
import './turnos_guardia/guardias.css';
import { FICHA_NOMBRE, conSusFichas } from '../lib/fichaDelPaciente';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { estaEnElPadron } from '../lib/candidatos';

const ESTADOS = ['programada', 'activa', 'completada', 'salida_sin_reporte', 'cubierta_por_el_coordinador', 'cancelada', 'ausente', 'pausada', 'suspendida'];

/** Las dos formas de ver los turnos de guardia que se recuerdan por cuenta. La grilla es la principal. */
const FORMAS = ['grilla', 'lista'];

/** Las vistas de la página que muestran turnos de guardia; las demás son Continuidad, Emergencias y Verificación. */
const VISTAS_DE_TURNOS = ['semana', 'lista'];

/*
 * Cómo se lee cada situación del semáforo (`lib/semaforoTurnoGuardia.js`) en las tres palabras de la
 * lista, y con qué tono. Qué se puede hacer con el turno lo dice su panel de acciones, que se abre
 * con el mismo botón en todas las filas.
 */
const SIN_COBERTURA = { estado: 'sin_cobertura', tono: TONO.CRITICO };
const EN_RIESGO = { estado: 'en_riesgo', tono: TONO.ATENCION };
const CUBIERTA = { estado: 'cubierta', tono: TONO.EXITO };
const CUBIERTA_POR_SUPLENTE = { estado: 'cubierta_por_suplente', tono: TONO.EXITO };
// El Asistente no fue y el Coordinador cubrió el turno en persona: para el Paciente está cubierto.
const CUBIERTA_POR_EL_COORDINADOR = { estado: 'cubierta_por_el_coordinador', tono: TONO.EXITO };

const LECTURA_DE_SITUACION = {
  [SITUACION.HUECO_URGENTE]: SIN_COBERTURA,
  [SITUACION.AUSENTE]: SIN_COBERTURA,
  [SITUACION.TARDE]: EN_RIESGO,
  [SITUACION.SIN_CERRAR]: EN_RIESGO,
  [SITUACION.HUECO]: EN_RIESGO,
  [SITUACION.CANCELADA]: { estado: 'cancelada', tono: TONO.NEUTRO },
  [SITUACION.CUBIERTA_POR_EL_COORDINADOR]: CUBIERTA_POR_EL_COORDINADOR,
};

function lecturaDeTurnoGuardia(turno_guardia, ctx) {
  const lectura = LECTURA_DE_SITUACION[situacionDeTurnoGuardia(turno_guardia, ctx)];
  if (lectura) return lectura;
  return turno_guardia.cubierta_por_suplente ? CUBIERTA_POR_SUPLENTE : CUBIERTA;
}

export function TurnosGuardia() {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [filas, setFilas] = useState([]);
  const [estadoCarga, setEstadoCarga] = useState('cargando');
  const [error, setError] = useState(null);
  // Por qué no salió lo último que se hizo sobre un turno de guardia. Va aparte del error de carga: la
  // lista sigue a la vista, y el error de carga sólo se ve cuando la lista no se pudo traer.
  const [aviso, setAviso] = useState(null);
  // Si lo último que no salió fue una asignación frenada por documentos pendientes: cuáles son y
  // cómo repetirla con el motivo. Con el permiso, el aviso ofrece «Asignar igual».
  const [excepcion, setExcepcion] = useState(null);
  const [asignandoIgual, setAsignandoIgual] = useState(false);
  const { usuario } = useAuth();
  const { puede } = usePermisos();
  const puedeAsignarIgual = esAdminOSuperior(usuario?.rol) || puede('asignar_con_documentos_pendientes');
  // El rango de fechas arranca en hoy, o en el día que pide el enlace que trajo hasta acá —el de un
  // turno que no deja desactivar una cuenta—. Se calcula una sola vez, al abrir la pantalla.
  const [parametros, setParametros] = useSearchParams();
  const desdeDelEnlace = parametros.get('desde');
  const hastaDelEnlace = parametros.get('hasta');
  // El enlace desde la ficha de un Servicio trae ese Servicio: la agenda muestra sólo sus turnos.
  const servicioDelEnlace = parametros.get('servicio');
  const filtrosIniciales = useMemo(() => {
    const esFecha = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? '');
    const desde = esFecha(desdeDelEnlace) ? desdeDelEnlace : hoyISO();
    // Sin enlace, la lista mira dos semanas desde hoy. Es el valor de arranque del filtro, no un
    // tope: la persona lo cambia en «Filtrar», y la grilla no lo usa.
    const hasta = esFecha(hastaDelEnlace) && hastaDelEnlace >= desde ? hastaDelEnlace : sumarDias(desde, 14);
    return { desde, hasta, estado: '', sinCubrir: false, busqueda: '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const { f, set, limpiar, hayFiltros } = useFiltros(filtrosIniciales);
  // Un aviso del Estado actual trae hasta acá los turnos de guardia exactas que contó: la lista muestra
  // ésas y ninguna más, para que el número del aviso y la lista no puedan discrepar.
  const { state } = useLocation();
  const [delAviso, setDelAviso] = useState(() =>
    excepcionPorId(state?.excepcion) && Array.isArray(state?.turnos_guardia)
      ? { excepcion: excepcionPorId(state.excepcion), parametros: state.parametros ?? {}, ids: new Set(state.turnos_guardia) }
      : null,
  );
  // El alta de un turno de guardia: `true` desde el botón, o lo que dice la casilla de la grilla.
  const [mostrarNueva, setMostrarNueva] = useState(false);
  const [mostrarFiltros, setMostrarFiltros] = useState(false);
  // Grilla o lista, y en la grilla qué vista y qué acercamiento. Se recuerda por cada cuenta, en
  // este aparato. La grilla es la forma principal; la lista queda para buscar y revisar de corrido.
  const [forma, setForma] = useState(() => leerPreferencia('forma', usuario?.id, FORMAS, 'grilla'));
  // La vista de la página la pide la dirección (`?vista=`); sin ella, la forma recordada.
  const vistaPedida = parametros.get('vista');
  const vistaDePagina = vistaPedida ? vistaDeLaDireccion(vistaPedida) : forma === 'lista' ? 'lista' : 'semana';
  const muestraTurnos = VISTAS_DE_TURNOS.includes(vistaDePagina);
  // Cómo se agrupa la semana: manda el Servicio del enlace, después `?eje=`, después lo recordado.
  const ejeDelEnlace = ejeDeLaDireccion(parametros.get('eje'));
  const [vistaRecordada, setVista] = useState(() => leerPreferencia('vista', usuario?.id, VISTAS, 'asistente'));
  const vista = servicioDelEnlace ? 'servicio' : ejeDelEnlace ?? vistaRecordada;
  const [zoom, setZoom] = useState(() => leerPreferencia('zoom', usuario?.id, ZOOMS, 'semana'));
  // El día que se mira en la grilla. El rango lo decide el acercamiento: no hay tope de días.
  const [ancla, setAncla] = useState(() => filtrosIniciales.desde);
  const verGrilla = vistaDePagina === 'semana';
  // Los turnos de guardia elegidos para una acción de a muchos, por id.
  const [elegidos, setElegidos] = useState(() => new Set());
  // El turno de guardia abierto en el panel de la derecha vive en la dirección (`?turno=<id>`).
  const turnoEnLaDireccion = parametros.get('turno');
  // Quién está en la puerta esperando que lo dejen entrar. El Asistente que no pudo leer el
  // código QR llama a quien coordina; quien coordina busca su turno de guardia acá, abre «Solicitud de
  // ingreso», lee quién la pide y por qué, verifica como acostumbre y autoriza. Eso vale lo mismo
  // que leer el código QR: la llegada queda comprobada con quién la autorizó, y la salida del
  // Asistente que se va, autorizada.
  const {
    pedidos: pedidosDeAutorizacion,
    estado: estadoDeLosPedidos,
    recargar: recargarPedidos,
  } = usePedidosDeAutorizacion();
  const pedidoPorTurnoGuardia = useMemo(
    () => new Map(pedidosDeAutorizacion.map((p) => [p.turnoGuardiaId, p])),
    [pedidosDeAutorizacion]
  );
  const [solicitudAbierta, setSolicitudAbierta] = useState(null);
  const [asistentes, setAsistentes] = useState([]);
  const [nombreDelPaciente, setNombreDelPaciente] = useState({});
  // Los Servicios que pueden recibir turnos de guardia, para que la grilla por Servicio tenga sus filas
  // aunque esa semana no haya ningún turno.
  const [servicios, setServicios] = useState([]);
  // Lo que el cronograma de guardias pide y ningún turno de guardia cubre todavía, día por día y con su
  // horario. Sólo lo pide la grilla: es lo que se programa con un clic desde la casilla.
  const [porProgramar, setPorProgramar] = useState([]);
  const { pedirConfirmacion } = useConfirmacion();

  // Qué días se piden a la base. En la grilla, los que muestra el acercamiento; en la lista, los
  // del filtro. Se piden también los que empezaron antes, tantos días antes como dura el turno de
  // guardia más largo de la Prestadora: un turno no tiene tope de días, y uno largo que arrancó
  // antes sigue adentro del rango.
  const rango = useMemo(
    () => (verGrilla ? rangoDeVista(zoom, ancla) : { desde: f.desde, hasta: f.hasta }),
    [verGrilla, zoom, ancla, f.desde, f.hasta],
  );

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstadoCarga('cargando');
    setError(null);

    // Cuántos días dura el turno más largo que empezó antes del rango: es lo que se mira hacia atrás.
    const { data: masLargo, error: errorMasLargo } = await supabase
      .from('turnos_guardia')
      .select('dias_hasta_el_fin')
      .eq('prestadora_id', prestadoraId)
      .lt('fecha', rango.desde)
      .order('dias_hasta_el_fin', { ascending: false })
      .limit(1);
    if (errorMasLargo) {
      setError(mensajeDeError(errorMasLargo, t));
      setEstadoCarga('error');
      return;
    }
    const diasDelMasLargo = Number(masLargo?.[0]?.dias_hasta_el_fin) || 0;

    const [
      { data: turnosGuardiaData, error: errorTurnosGuardia },
      { data: asistentesData, error: errorAsistentes },
      { data: pacientesData, error: errorPacientes },
      { data: serviciosData, error: errorServicios },
    ] = await Promise.all([
      supabase
        .from('turnos_guardia')
        .select('*')
        .eq('prestadora_id', prestadoraId)
        .gte('fecha', desdeDeLaConsulta(rango.desde, diasDelMasLargo))
        .lte('fecha', rango.hasta)
        .order('fecha', { ascending: true })
        .order('hora_inicio', { ascending: true }),
      // Se pide el Padrón entero, sin filtrar por estado, y se pide también el estado. Las dos
      // cosas son a propósito: la lista se usa para ponerle el nombre a cada turno de guardia ya asignada
      // —y un turno de guardia que cubrió alguien que después se fue tiene que seguir mostrando ese
      // nombre, no un guión— y también para llenar el desplegable de reasignación, que sí tiene
      // que dejar afuera a quien ya no trabaja acá. Por eso el estado viaja: el filtro lo aplica
      // la puerta que reparte trabajo (`estaEnElPadron` en TurnoGuardiaAcciones.jsx), no la consulta.
      supabase.from('asistentes').select('id, nombre, estado, cuenta_desactivada, disponibilidad').eq('prestadora_id', prestadoraId),
      supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).eq('prestadora_id', prestadoraId),
      supabase.from('servicios').select('id, etiqueta, estado, coordinador_id').eq('prestadora_id', prestadoraId),
    ]);
    const { data: sinCubrirData, error: errorSinCubrir } = verGrilla
      ? await supabase.rpc('turnos_sin_cubrir_del_periodo', { p_desde: rango.desde, p_hasta: rango.hasta })
      : { data: [], error: null };

    const falla = errorTurnosGuardia || errorAsistentes || errorPacientes || errorServicios || errorSinCubrir;
    if (falla) {
      setError(mensajeDeError(falla, t));
      setEstadoCarga('error');
      return;
    }

    setAsistentes(asistentesData ?? []);
    const asistentesPorId = Object.fromEntries((asistentesData ?? []).map((a) => [a.id, a.nombre]));
    const pacientesPorId = Object.fromEntries(conSusFichas(pacientesData).map((p) => [p.id, p.nombre]));
    setNombreDelPaciente(pacientesPorId);
    const serviciosPorId = Object.fromEntries((serviciosData ?? []).map((s) => [s.id, s.etiqueta]));
    // Sin Coordinador el Servicio no está habilitado y la base rechaza sus turnos de guardia.
    setServicios((serviciosData ?? []).filter((s) => s.estado === 'vigente' && s.coordinador_id));
    setPorProgramar(
      (sinCubrirData ?? []).map((h) => ({
        id: `por-programar:${h.guardia_id}:${h.paciente_id}:${h.fecha}:${h.hora_inicio}`,
        por_programar: true,
        asistente_id: null,
        servicio_id: h.servicio_id,
        guardia_id: h.guardia_id,
        paciente_id: h.paciente_id,
        fecha: h.fecha,
        hora_inicio: h.hora_inicio,
        hora_fin: h.hora_fin,
        dias_hasta_el_fin: h.dias_hasta_el_fin,
        servicio_etiqueta: serviciosPorId[h.servicio_id] || '',
        pacientes: [{ id: h.paciente_id, nombre: pacientesPorId[h.paciente_id] ?? null }],
        paciente_ids: [h.paciente_id],
        pacientes_nombres: [pacientesPorId[h.paciente_id] ?? null],
      })),
    );

    // A quiénes atiende cada turno de guardia: un turno puede cubrir a más de una persona, y esa lista
    // no vive en el turno de guardia sino en su propia tabla (ver `lib/pacientesDeTurnoGuardia.js`).
    // Y a quién se espera en cada turno asignado que todavía no se aceptó.
    let pacientesPorTurnoGuardia;
    let pendientes;
    let cubiertosPorSuplente;
    try {
      const ids = (turnosGuardiaData ?? []).map((g) => g.id);
      [pacientesPorTurnoGuardia, pendientes, cubiertosPorSuplente] = await Promise.all([
        cargarPacientesDeTurnosGuardia(ids),
        cargarAsignacionesPendientes(turnosGuardiaData ?? []),
        cargarTurnosCubiertosPorSuplente(turnosGuardiaData ?? []),
      ]);
    } catch (errorPacientes) {
      setError(mensajeDeError(errorPacientes, t));
      setEstadoCarga('error');
      return;
    }

    const delRango = (turnosGuardiaData ?? []).filter((g) => tocaElRango(g, rango.desde, rango.hasta));
    const filasConNombres = conPacientes(delRango, pacientesPorTurnoGuardia, pacientesPorId).map((g) => ({
      ...g,
      asistente_nombre: asistentesPorId[g.asistente_id] || '—',
      pendiente_asistente_id: pendientes.get(g.id) ?? null,
      pendiente_nombre: pendientes.has(g.id) ? asistentesPorId[pendientes.get(g.id)] || '—' : null,
      servicio_etiqueta: serviciosPorId[g.servicio_id] || '',
      cubierta_por_suplente: cubiertosPorSuplente.has(g.id),
    }));

    setFilas(filasConNombres);
    setEstadoCarga('listo');
    // Solo el rango de fechas se pide al servidor: los demás filtros se aplican acá, en
    // memoria, y no tienen que volver a consultar la base cada vez que cambian.
  }, [rango.desde, rango.hasta, verGrilla, prestadoraId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  /* El nombre que se muestra se arma acá y no al cargar: el resumen depende del idioma
     ("y 3 más"), y cambiar de idioma no tiene por qué volver a consultar la base. */
  const filasFiltradas = useMemo(() => {
    const b = f.busqueda.toLowerCase();
    return filas
      .map((g) => ({
        ...g,
        paciente_nombre: textoDePacientes(g.pacientes_nombres, t.turnos_guardia.pacientes_y_mas, null),
      }))
      .filter((g) => {
        if (delAviso && !delAviso.ids.has(g.id)) return false;
        if (servicioDelEnlace && g.servicio_id !== servicioDelEnlace) return false;
        const coincideEstado = !f.estado || g.estado === f.estado;
        const coincideCobertura = !f.sinCubrir || estaSinCubrir(g);
        // La búsqueda mira TODOS los nombres del turno, no el resumen: en un asilo el resumen
        // muestra dos y esconde dieciocho, y buscar a uno de esos dieciocho no daría nada.
        const coincideBusqueda =
          !b ||
          g.asistente_nombre?.toLowerCase().includes(b) ||
          (g.pacientes_nombres ?? []).some((n) => n?.toLowerCase().includes(b));
        return coincideEstado && coincideCobertura && coincideBusqueda;
      });
  }, [filas, f, t, delAviso, servicioDelEnlace]);

  // Lo que falta programar, con los mismos filtros que los turnos de guardia. Un aviso del Estado
  // actual y el filtro por estado hablan de turnos ya creados: con ellos no se muestra.
  const porProgramarFiltrados = useMemo(() => {
    if (delAviso || f.estado) return [];
    const b = f.busqueda.toLowerCase();
    return porProgramar
      .filter((h) => !servicioDelEnlace || h.servicio_id === servicioDelEnlace)
      .filter((h) => !b || h.pacientes_nombres.some((n) => n?.toLowerCase().includes(b)))
      .map((h) => ({ ...h, paciente_nombre: textoDePacientes(h.pacientes_nombres, t.turnos_guardia.pacientes_y_mas, null) }));
  }, [porProgramar, delAviso, f.estado, f.busqueda, servicioDelEnlace, t]);

  // Las filas que la grilla dibuja siempre, aunque no tengan ningún turno de guardia: cada Asistente
  // del Padrón y cada Servicio habilitado. Así toda casilla vacía sirve para programar o para soltar.
  const filasBase = useMemo(() => {
    if (delAviso) return { asistente: [], servicio: [] };
    const b = f.busqueda.toLowerCase();
    const coincide = (n) => !b || (n ?? '').toLowerCase().includes(b);
    return {
      asistente: f.sinCubrir ? [] : asistentes.filter(estaEnElPadron).filter((a) => coincide(a.nombre)),
      servicio: servicios
        .filter((s) => !servicioDelEnlace || s.id === servicioDelEnlace)
        .filter((s) => coincide(s.etiqueta)),
    };
  }, [asistentes, servicios, delAviso, f.busqueda, f.sinCubrir, servicioDelEnlace]);

  // Programar desde una casilla de la grilla: abre el alta con lo que la casilla ya dice. Si la casilla
  // es de un Paciente y todo lo que falta cubrirle esa semana es de un solo Servicio, va ese Servicio.
  function programarDesdeLaGrilla(datos) {
    let { servicioId } = datos;
    if (!servicioId && datos.pacienteId) {
      const suyos = new Set(
        [...porProgramar, ...filas]
          .filter((g) => (g.paciente_ids ?? [g.paciente_id]).includes(datos.pacienteId))
          .map((g) => g.servicio_id)
          .filter(Boolean),
      );
      if (suyos.size === 1) [servicioId] = suyos;
    }
    setMostrarNueva({ ...datos, servicioId: servicioId ?? '' });
  }

  /* El reloj entra una sola vez por carga, igual que en el Estado actual: si cada turno de guardia
     preguntara la hora por su cuenta, dos turnos de guardia de la misma pantalla podrían estar mirando
     momentos distintos. Los umbrales —a partir de cuántas horas un hueco es urgente, con cuántos
     minutos de demora se llega tarde, cuánto puede quedar un turno de guardia sin cerrar— los trae
     `useUmbrales()` de la configuración de esta Prestadora; esta pantalla no los repite ni los
     decide. */
  const umbrales = useUmbrales();
  const ctx = useMemo(() => ({ ahora: new Date(), umbrales }), [filas, umbrales]); // eslint-disable-line react-hooks/exhaustive-deps

  // El turno nuevo puede haberse creado y no haberse podido asignar: queda sin asignar, y se
  // dice por qué.
  function cerrarYRecargar(motivo = null, pendiente = null) {
    setMostrarNueva(false);
    avisarResultado({ error: motivo, documentosPendientes: pendiente?.documentos ?? null }, pendiente?.reintentar);
  }

  // Lo que dejó una operación sobre un turno de guardia: el motivo si no salió y, si la frenaron los
  // documentos, cómo repetirla con el motivo de la excepción.
  function avisarResultado({ error: falla, documentosPendientes }, reintentar) {
    setAviso(falla);
    setExcepcion(falla && documentosPendientes && reintentar ? { documentos: documentosPendientes, reintentar } : null);
    recargar();
  }

  // Si el turno ya tenía a alguien, aceptado o esperando respuesta, se avisa que lo pierde antes de
  // cambiarlo. Qué se dice en cada caso lo decide `pedidoDeConfirmacion`.
  async function confirmaElCambio(turno_guardia, asistenteId) {
    const nombreNuevo = asistentes.find((a) => a.id === asistenteId)?.nombre ?? null;
    const pedido = pedidoDeConfirmacion(turno_guardia, asistenteId, nombreNuevo, t);
    return pedido ? pedirConfirmacion(pedido) : true;
  }

  // Los tres pasos de una reasignación viven en `lib/reasignarTurnoGuardia.js`, no acá: el
  // Estado actual hace exactamente lo mismo y no puede haber dos versiones de esta operación.
  async function handleReasignar(turnoGuardiaId, asistenteId, fecha, motivo = '', fueraDeLaSugerencia = false, advertencias = []) {
    const turnoGuardiaActual = filas.find((g) => g.id === turnoGuardiaId);
    if (!turnoGuardiaActual) return false;
    if (!(await confirmaElCambio(turnoGuardiaActual, asistenteId))) return false;

    const resultado = await reasignarTurnoGuardia(turnoGuardiaActual, asistenteId, fecha, t, motivo, null, fueraDeLaSugerencia, advertencias);
    avisarResultado(resultado, (motivoExcepcion) =>
      reasignarTurnoGuardia(turnoGuardiaActual, asistenteId, fecha, t, motivo, motivoExcepcion, fueraDeLaSugerencia, advertencias),
    );
    return !resultado.error;
  }

  // Y lo mismo con arrastrar un turno de guardia a otra celda de la grilla: lo que eso significa está en
  // `lib/moverTurnoGuardia.js`. Esta pantalla es la única que lo llama; el banco de pruebas del
  // Estado actual dibuja la misma grilla, pero no guarda nada.
  async function alMoverTurnoGuardia({ turnoGuardiaId, ...movimiento }) {
    const turnoGuardiaActual = filas.find((g) => g.id === turnoGuardiaId);
    if (!turnoGuardiaActual) return;
    const cambiaDeAsistente = movimiento.vista === 'asistente' && movimiento.fila !== filaDeTurnoGuardia(turnoGuardiaActual);
    if (cambiaDeAsistente) {
      const asistenteId = movimiento.fila === FILA_SIN_CUBRIR ? null : movimiento.fila;
      if (!(await confirmaElCambio(turnoGuardiaActual, asistenteId))) return;
    }

    // Llevarlo a otro Paciente se pregunta siempre. Con Asistente el turno entero queda sin
    // cubrir, así que se nombran todos sus Pacientes; sin Asistente pasa sólo el que se arrastró.
    if (movimiento.vista === 'paciente' && movimiento.fila !== movimiento.filaOrigen) {
      const origen = quienTieneElTurnoGuardia(turnoGuardiaActual)
        ? new Intl.ListFormat(locale, { type: 'conjunction' }).format(turnoGuardiaActual.pacientes_nombres ?? [])
        : nombreDelPaciente[movimiento.filaOrigen] ?? '—';
      const destino = nombreDelPaciente[movimiento.fila] ?? '—';
      if (!(await pedirConfirmacion(pedidoDeConfirmacionDelMovimiento(turnoGuardiaActual, origen, destino, t)))) return;
    }

    // La Prestadora con la que se guarda es la de la sesión, nunca la que trae el turno de guardia.
    const conLaSesion = { ...movimiento, prestadoraId: usuario?.prestadora_id ?? null };
    const resultado = await moverTurnoGuardia(turnoGuardiaActual, conLaSesion, t);
    avisarResultado(resultado, (motivoExcepcion) => moverTurnoGuardia(turnoGuardiaActual, conLaSesion, t, motivoExcepcion));
  }

  const tl = t.turnos_guardia.listado;
  const opcionesDelHorario = {
    locale,
    hoy: hoyISO(),
    textos: { hoy: t.turnos_guardia.dia_hoy, manana: tl.dia_manana, duracion: t.turnos_guardia.duracion_horas },
  };

  // Cambia datos de la dirección sin sumar un paso al botón de volver del navegador.
  const cambiarDireccion = useCallback(
    (cambios) =>
      setParametros(
        (actual) => {
          const nueva = new URLSearchParams(actual);
          for (const [clave, valor] of Object.entries(cambios)) {
            if (valor === null) nueva.delete(clave);
            else nueva.set(clave, valor);
          }
          return nueva;
        },
        { replace: true },
      ),
    [setParametros],
  );

  function cambiarVistaDePagina(nueva) {
    const deTurnos = VISTAS_DE_TURNOS.includes(nueva);
    if (deTurnos) {
      const nuevaForma = nueva === 'lista' ? 'lista' : 'grilla';
      setForma(nuevaForma);
      guardarPreferencia('forma', usuario?.id, nuevaForma);
    }
    cambiarDireccion({ vista: nueva, turno: deTurnos ? turnoEnLaDireccion : null });
  }

  function cambiarVista(nueva) {
    setVista(nueva);
    guardarPreferencia('vista', usuario?.id, nueva);
    if (!servicioDelEnlace) cambiarDireccion({ eje: ejeDeLaDireccion(nueva) });
  }

  const [vecesAbierto, setVecesAbierto] = useState(0);
  const abrirTurno = useCallback(
    (turno_guardia) => {
      setVecesAbierto((n) => n + 1);
      cambiarDireccion({ turno: turno_guardia.id });
    },
    [cambiarDireccion],
  );
  const cerrarTurno = useCallback(() => cambiarDireccion({ turno: null }), [cambiarDireccion]);

  // Un pedido de autorización señalado en la dirección abre su ventana. Si no está en la lista, que
  // puede ser de hace unos segundos, se la vuelve a pedir una vez; el que ya no espera se quita, y
  // queda abierto su turno de guardia.
  const pedidoEnLaDireccion = parametros.get('pedido');
  const pedidoBuscado = useRef(null);
  useEffect(() => {
    const { que, fila } = resolverSenalado({
      id: pedidoEnLaDireccion,
      estado: estadoDeLosPedidos,
      filas: pedidosDeAutorizacion,
      esUnaParte: pedidoBuscado.current !== pedidoEnLaDireccion,
    });
    if (que === RESOLUCION.ESPERAR) return;
    if (que === RESOLUCION.AMPLIAR) {
      pedidoBuscado.current = pedidoEnLaDireccion;
      recargarPedidos();
      return;
    }
    if (que === RESOLUCION.ABRIR) setSolicitudAbierta(fila);
    cambiarDireccion({ pedido: null });
  }, [pedidoEnLaDireccion, estadoDeLosPedidos, pedidosDeAutorizacion, recargarPedidos, cambiarDireccion]);

  // Tocar un turno de guardia lo abre; si alguien espera en la puerta, además abre su pedido.
  const abrirTurnoOPedido = useCallback(
    (turno_guardia) => {
      const pedido = pedidoPorTurnoGuardia.get(turno_guardia.id);
      if (pedido) setSolicitudAbierta(pedido);
      abrirTurno(turno_guardia);
    },
    [pedidoPorTurnoGuardia, abrirTurno],
  );
  const nombreDeAsistente = useCallback(
    (id) => (id ? asistentes.find((a) => a.id === id)?.nombre ?? '—' : '—'),
    [asistentes],
  );

  const turnoAbierto = useMemo(
    () =>
      turnoEnLaDireccion
        ? filasFiltradas.find((g) => g.id === turnoEnLaDireccion) ?? filas.find((g) => g.id === turnoEnLaDireccion) ?? null
        : null,
    [turnoEnLaDireccion, filasFiltradas, filas],
  );

  // Un enlace a un turno de guardia que no cae en los días cargados lleva la semana, o la lista,
  // hasta su fecha. Se busca una sola vez por turno.
  const turnoBuscado = useRef(null);
  useEffect(() => {
    if (!turnoEnLaDireccion || !muestraTurnos || estadoCarga !== 'listo' || turnoAbierto) return;
    if (turnoBuscado.current === turnoEnLaDireccion) return;
    turnoBuscado.current = turnoEnLaDireccion;
    supabase
      .from('turnos_guardia')
      .select('fecha')
      .eq('id', turnoEnLaDireccion)
      .maybeSingle()
      .then(({ data, error: errorDelTurno }) => {
        if (errorDelTurno) {
          turnoBuscado.current = null;
          setAviso(mensajeDeError(errorDelTurno, t));
          return;
        }
        if (!data?.fecha) return;
        setAncla(data.fecha);
        if (data.fecha < f.desde) set('desde', data.fecha);
        if (data.fecha > f.hasta) set('hasta', data.fecha);
      });
  }, [turnoEnLaDireccion, muestraTurnos, estadoCarga, turnoAbierto, f.desde, f.hasta, set, t]);

  function cambiarZoom(nuevo) {
    setZoom(nuevo);
    guardarPreferencia('zoom', usuario?.id, nuevo);
  }

  // La selección para las acciones de a muchos. En la grilla se elige con Ctrl y clic, o con la
  // barra espaciadora; en la lista, con la casilla de cada fila.
  function alternarElegido(turno_guardia) {
    setElegidos((actual) => {
      const nuevo = new Set(actual);
      if (nuevo.has(turno_guardia.id)) nuevo.delete(turno_guardia.id);
      else nuevo.add(turno_guardia.id);
      return nuevo;
    });
  }

  const elegidosALaVista = useMemo(() => filasFiltradas.filter((g) => elegidos.has(g.id)), [filasFiltradas, elegidos]);
  const todosElegidos = filasFiltradas.length > 0 && elegidosALaVista.length === filasFiltradas.length;

  function alternarTodos() {
    setElegidos(todosElegidos ? new Set() : new Set(filasFiltradas.map((g) => g.id)));
  }

  // La barra confirma antes de cancelar y dice cuántos salieron; esto guarda y vuelve a traer.
  async function aplicarDeAMuchos(orden) {
    const resultado = await aplicarAccionesMasivas(elegidosALaVista, orden, t, usuario?.prestadora_id ?? null);
    setAviso(resultado.error);
    setExcepcion(null);
    if (!resultado.error) setElegidos(new Set());
    await recargar();
    return { ok: resultado.ok, total: resultado.total };
  }

  function textoDelEstado(estado) {
    if (estado === 'cancelada' || estado === 'cubierta_por_el_coordinador') return t.turnos_guardia[`estado_${estado}`];
    return tl[`cobertura_${estado}`];
  }

  return (
    <div className="listado-maqueta">
      <Cabecera titulo={t.turnos_guardia.titulo}>
        {muestraTurnos && (
          <>
            <Button variant="secondary" onClick={() => setMostrarFiltros((v) => !v)} aria-expanded={mostrarFiltros}>
              {t.comun.filtrar}
            </Button>
            <Button onClick={() => setMostrarNueva(true)}>{tl.nueva}</Button>
          </>
        )}
      </Cabecera>

      <div className="guardias-barra-vistas">
        <div className="guardias-vistas" role="group" aria-label={t.guardias_v2.vistas}>
          {VISTAS_DE_GUARDIAS.map((cual) => (
            <button key={cual} type="button" aria-pressed={vistaDePagina === cual} onClick={() => cambiarVistaDePagina(cual)}>
              {t.guardias_v2[`vista_${cual}`]}
            </button>
          ))}
        </div>
      </div>

      {vistaDePagina === 'continuidad' && <Continuidad incrustada />}
      {vistaDePagina === 'emergencias' && <EmergenciasEnTurnoGuardia incrustada />}
      {vistaDePagina === 'verificacion' && <Evv incrustada />}

      {muestraTurnos && (
        <>

      {/* Va arriba de todo a propósito: es lo que hay que resolver, y no depende del rango de
          fechas de abajo. Trae sus propios datos, mirando hacia atrás sin límite, porque un
          turno de guardia que quedó abierta el mes pasado no cae dentro de ningún rango que alguien
          tenga puesto. */}
      <TurnosGuardiaSinCerrar onCerrada={recargar} />

      <div className="guardias-cuerpo">
      <section className="panel-tarjeta">
        {mostrarFiltros && (
          <div className="panel-filtros">
            {/* En la grilla los días los decide el acercamiento; las fechas filtran la lista. */}
            {!verGrilla && (
              <>
                <FormFieldFecha label={t.turnos_guardia.filtro_desde} value={f.desde} onChange={(v) => set('desde', v)} />
                <FormFieldFecha label={t.turnos_guardia.filtro_hasta} value={f.hasta} onChange={(v) => set('hasta', v)} />
              </>
            )}
            <select value={f.estado} onChange={(e) => set('estado', e.target.value)} aria-label={t.comun.filtro_estado}>
              <option value="">{t.comun.todos}</option>
              {ESTADOS.map((e) => (
                <option key={e} value={e}>{t.turnos_guardia[`estado_${e}`]}</option>
              ))}
            </select>
            <input
              type="text"
              placeholder={t.turnos_guardia.buscar}
              aria-label={t.turnos_guardia.buscar}
              value={f.busqueda}
              onChange={(e) => set('busqueda', e.target.value)}
            />
            <label>
              <input
                type="checkbox"
                checked={f.sinCubrir}
                onChange={(e) => set('sinCubrir', e.target.checked)}
              />
              {t.turnos_guardia.cobertura_solo_huecos}
            </label>
          </div>
        )}

        {delAviso && (
          <div className="estado-actual-filtro-activo">
            <span>
              {con(t.estado_actual.filtrando_por, {
                excepcion: con(t.estado_actual[delAviso.excepcion.claveEtiqueta], delAviso.parametros),
              })}
            </span>
            <Button variant="secondary" onClick={() => setDelAviso(null)}>
              {t.estado_actual.quitar_filtro}
            </Button>
          </div>
        )}

        {aviso && (
          <Alert variant="error">
            {aviso}
            {excepcion && puedeAsignarIgual && (
              <>
                {' '}
                <Button variant="secondary" onClick={() => setAsignandoIgual(true)}>
                  {t.documentos_asistente.asignar_igual}
                </Button>
              </>
            )}
          </Alert>
        )}

        <EstadoLista
          estado={estadoCarga}
          error={error}
          // La grilla se dibuja aunque esté vacía: sin ella no habría cómo mirar otro período.
          vacio={estadoCarga === 'listo' && !verGrilla && filasFiltradas.length === 0}
          recargar={recargar}
          filtrado={hayFiltros}
          onLimpiarFiltros={limpiar}
          mensajeVacio={t.turnos_guardia.sin_turnos_guardia_rango}
        >
          {verGrilla ? (
            <GrillaTurnosGuardia
              turnos_guardia={filasFiltradas}
              desde={rango.desde}
              hasta={rango.hasta}
              vista={vista}
              onVista={cambiarVista}
              zoom={zoom}
              onZoom={cambiarZoom}
              diaElegido={ancla}
              onDiaElegido={setAncla}
              onNavegar={setAncla}
              ctx={ctx}
              seleccionadas={elegidos}
              onAlternarSeleccion={alternarElegido}
              onAbrir={abrirTurnoOPedido}
              onMover={alMoverTurnoGuardia}
              filasBase={filasBase}
              porProgramar={porProgramarFiltrados}
              onProgramar={programarDesdeLaGrilla}
            />
          ) : (
            <div className="listado-maqueta-tabla">
              <table className="panel-tabla">
                <thead>
                  <tr>
                    <th>
                      <input type="checkbox" checked={todosElegidos} onChange={alternarTodos} aria-label={tl.elegir_todos} />
                    </th>
                    <th>{tl.col_horario}</th>
                    <th>{tl.col_servicio}</th>
                    <th>{tl.col_responsable}</th>
                    <th>{tl.col_asignacion}</th>
                    <th>{tl.col_estado}</th>
                  </tr>
                </thead>
                <tbody>
                  {filasFiltradas.map((g) => {
                    const lectura = lecturaDeTurnoGuardia(g, ctx);
                    const servicio = [g.servicio_etiqueta, g.paciente_nombre].filter(Boolean).join(' · ') || '—';
                    return (
                      <tr
                        key={g.id}
                        {...propsDeFilaQueAbre(() => abrirTurnoOPedido(g))}
                      >
                        <td>
                          <input
                            type="checkbox"
                            checked={elegidos.has(g.id)}
                            onChange={() => alternarElegido(g)}
                            aria-label={tl.col_elegir}
                          />
                        </td>
                        <td>{textoDelHorario(g, opcionesDelHorario)}</td>
                        <td>{servicio}</td>
                        <td>{tl[`responsable_${g.canal_modalidad}`] ?? '—'}</td>
                        <td>
                          {textoDelAsignado(g, t, tl.sin_asignar)}
                        </td>
                        <td>
                          {pedidoPorTurnoGuardia.has(g.id) ? (
                            <span className={claseBadgeTono(TONO.ATENCION)}>{pedidoPorTurnoGuardia.get(g.id)?.momento === 'checkout' ? tl.solicitud_de_egreso : tl.solicitud_de_ingreso}</span>
                          ) : (
                            <span className={claseBadgeTono(lectura.tono)}>{textoDelEstado(lectura.estado)}</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </EstadoLista>

        <BarraAccionesMasivas
          seleccionadas={elegidosALaVista}
          onAplicar={aplicarDeAMuchos}
          onLimpiar={() => setElegidos(new Set())}
        />
      </section>

      {turnoAbierto && (
        <PanelDelTurnoGuardia
          turno_guardia={turnoAbierto}
          vez={vecesAbierto}
          nombreDeAsistente={nombreDeAsistente}
          onClose={cerrarTurno}
          onReasignar={handleReasignar}
          onActualizada={recargar}
        />
      )}
      </div>
        </>
      )}

      {mostrarNueva && (
        <NuevoTurnoGuardiaModal
          inicial={mostrarNueva === true ? null : mostrarNueva}
          onClose={() => setMostrarNueva(false)}
          onCreada={cerrarYRecargar}
        />
      )}

      {asignandoIgual && excepcion && (
        <AsignarConDocumentosModal
          documentos={excepcion.documentos}
          reintentar={excepcion.reintentar}
          onClose={() => setAsignandoIgual(false)}
          onAsignado={() => {
            setAsignandoIgual(false);
            setAviso(null);
            setExcepcion(null);
            recargar();
          }}
        />
      )}

      {solicitudAbierta && (
        <SolicitudDeIngresoModal
          pedido={solicitudAbierta}
          onClose={() => setSolicitudAbierta(null)}
          onAutorizado={() => {
            setSolicitudAbierta(null);
            recargarPedidos();
            recargar();
          }}
        />
      )}

    </div>
  );
}

function FormFieldFecha({ label, value, onChange }) {
  return (
    <label>
      {label}
      <input type="date" value={value} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}
