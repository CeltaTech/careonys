import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { claseDelRenglon, idDelRenglon, useAlarmaSenalada } from '../hooks/useAlarmaSenalada';
import { Cabecera } from '../components/ui/Cabecera';
import { useAuth } from '../context/AuthContext';
import { useConfirmarDestructivo } from '../context/ConfirmacionContext';
import { supabase } from '../lib/supabaseClient';
import { EstadoLista } from '../components/layout/EstadoLista';
import { Button } from '../components/ui/Button';
import { propsDelRenglonQueActua } from '../lib/filaQueAbre';
import { FormField } from '../components/ui/FormField';
import { ElegirAsistente } from '../components/turnos_guardia/ElegirAsistente';
import { Alert } from '../components/ui/Alert';
import { cargarPacientesDeTurnosGuardia, conPacientes, pacientesDeTurnoGuardia, textoDePacientes } from '../lib/pacientesDeTurnoGuardia';
import { reasignarTurnoGuardia } from '../lib/reasignarTurnoGuardia';
import { esAdminOSuperior } from '../lib/roles';
import { usePermisos } from '../context/PermisosContext';
import { AsignarConDocumentosModal } from './turnos_guardia/AsignarConDocumentosModal';
import { laDioUnaPersona } from '../lib/fuentesAlertaTemprana';
import { diaDelMomento, diasDeEspera, horaDelMomento } from '../lib/horarios';
import { nombreMotivoGuardado } from '../lib/motivoDeCierre';
import { con } from '../lib/textos';
import { mensajeDeError } from '../lib/errores';
import { useModalAccesible } from '../hooks/useModalAccesible';
import { TurnosGuardiaSinCubrirAbiertos } from '../components/continuidad/TurnosGuardiaSinCubrirAbiertos';
import { ConsentimientosVigentes } from '../components/continuidad/ConsentimientosVigentes';
import { LaTomoYo } from '../components/continuidad/LaTomoYo';
import { AccionesDeAlarma } from '../components/continuidad/AccionesDeAlarma';
import { RelevoDelIncidente } from '../components/continuidad/RelevoDelIncidente';
import { DecisionDelRelevo } from '../components/continuidad/DecisionDelRelevo';
import { FILTRO_DE_LAS_ALARMAS_EN_PIE, esperaLaDecision } from '../lib/decisionDelRelevo';
import { EgresosSinRelevo } from '../components/continuidad/EgresosSinRelevo';
import { AlarmasDePresencia } from '../components/continuidad/AlarmasDePresencia';
import { useAlarmasTomadas } from '../hooks/useAlarmasTomadas';
import { useAccionesDeAlarma } from '../hooks/useAccionesDeAlarma';
import { TIPOS_DE_ALARMA } from '../lib/alarmasTomadas';
import { quienPuedeResolverElRelevo, RESOLVER_EL_RELEVO } from '../lib/quienResuelveElRelevo';
import { ORIGENES, puedeCargarPacienteSolo } from '../lib/pacienteSolo';
import { RegistrarConsentimiento, RegistrarQuienSeQuedo } from '../components/continuidad/LoQuePasoEnLaCasa';
import '../styles/molde-paginas.css';
import './seguimientoDeTurnosGuardia.css';
import { FICHA_NOMBRE, conSusFichas } from '../lib/fichaDelPaciente';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';
import { useMotivosCierreTurnoGuardia } from '../hooks/useMotivosCierreTurnoGuardia';
import { llamarApiPanel } from '../lib/apiPanel';
import { momentoDelCampo, momentoParaElCampo } from '../lib/horarios';
import { fechaYHorarioDelTurno } from '../lib/fechaYHorarioDelTurno';
import { LO_CUBRIO_EL_COORDINADOR, errorDeLaHora, motivoPorClave } from '../lib/cierreDelTurnoGuardia';
import { CampoHoraDeSalida } from '../components/turnos_guardia/CampoHoraDeSalida';

/* QUIÉN RESUELVE UN INCIDENTE DE RELEVO
   Resolverlo es mandar a alguien a una casa, o dejar escrito que el Paciente quedó con el Cliente
   o con una persona autorizada, o solo. Lo decide quien responde por ese Servicio: su Coordinador, el Administrador, o quien
   tomó la alarma y la está atendiendo. Los demás Coordinadores ven el incidente y pueden tomarlo,
   pero no resolverlo por encima de quien corresponde. */
function puedeResolver(incidente, usuario, serviciosQueCoordino, tomas) {
  return quienPuedeResolverElRelevo({
    usuarioId: usuario?.id,
    rol: usuario?.rol,
    servicioId: incidente.servicio_id,
    serviciosQueCoordino,
    toma: tomas.tomaDe(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, incidente.id),
  }) === RESOLVER_EL_RELEVO.PUEDE;
}

/** Puede resolverlo ya, o puede tomarlo ahora mismo porque nadie lo tiene: el botón lo toma. */
function puedeResolverAlTomar(incidente, usuario, serviciosQueCoordino, tomas) {
  if (puedeResolver(incidente, usuario, serviciosQueCoordino, tomas)) return true;
  return Boolean(usuario?.id) && !tomas.tomaDe(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, incidente.id);
}

const hhmm = (hora) => String(hora ?? '').slice(0, 5);

function diaCorto(fecha, locale) {
  if (!fecha) return '—';
  return new Date(`${fecha}T00:00:00`).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
}

/** Cuánto hace que se abrió: en minutos la primera hora, después en horas. */
function haceCuanto(momento, t) {
  if (!momento) return '';
  const minutos = Math.max(0, Math.round((Date.now() - new Date(momento).getTime()) / 60000));
  return minutos < 60
    ? con(t.continuidad.hace_minutos, { n: minutos })
    : con(t.continuidad.hace_horas, { n: Math.floor(minutos / 60) });
}

/* Los mensajes de cierre se leen de la vista y no de la tabla: es la misma tabla con una columna
   más, la del nombre de quien cerró. Ese nombre no se puede pedir consultando `usuarios`: esa
   tabla deja que cada persona lea su propia fila y ninguna otra, así que la consulta vuelve
   vacía y acá se dibuja un guión. La vista lo resuelve adentro de la base sin abrir nada de
   `usuarios` — ver la vista `notificaciones_cierre_servicio_quien_cerro`.
   Para marcar un mensaje como visto se sigue escribiendo en la tabla, que es lo único que se
   puede escribir. */
const VISTA_MENSAJES_DE_CIERRE = 'notificaciones_cierre_servicio_quien_cerro';

/* LAS CASAS DONDE SE QUEDÓ CUIDANDO EL CLIENTE O UNA PERSONA AUTORIZADA, Y POR QUÉ SE MIRAN ACÁ

   Cuando no va nadie y termina quedándose el Cliente o una persona autorizada, eso se anota con la fecha desde la
   que rige y sin fecha de fin. Mientras siga sin fin, en esa casa hay alguien cuidando que no es
   personal de la Prestadora: no está cubierto lo que se contrató. Sin esta sección se anotaba y
   no lo leía nadie.

   NO ES UN TURNO CUBIERTO Y NO ES UNA EXCEPCIÓN AUTORIZADA. El Cliente contrató para no tener
   que quedarse; que se haya quedado igual es un defecto grave del servicio que no se pudo
   solucionar, y puede costar el servicio. Nadie le pide al Cliente que se quede, así que acá
   no hay nada que autorizar: quien firma la fila deja escrito el hecho.

   Se cierra escribiendo la fecha de fin. Cerrarla no deshace nada ni borra el hecho: dice que ya
   volvió a haber personal en esa casa, y por eso la fila deja de pedir atención.

   NO SE MUESTRA QUIÉN LO REGISTRÓ. El dato se guarda —la tabla tiene la columna— pero traerlo a
   la pantalla exigiría una vista aparte, porque `usuarios` deja leer únicamente la fila propia.
   El mismo motivo por el que los avisos de cierre se leen de una vista. */
const TABLA_EXCEPCIONES = 'excepciones_de_relevo';

/* LA PANTALLA SE ACTUALIZA SOLA. Mientras hay un relevo que no llega, las respuestas de los
   convocados entran solas, y quien coordina no tiene que apretar nada para verlas. Cada vuelta
   pide todo de nuevo sin mostrar «cargando», y también al volver a mirar la pestaña. Si una vuelta
   falla, queda lo que ya se veía. */
const CADA_CUANTO_SE_ACTUALIZA_MS = 30 * 1000;

export function Continuidad({ incrustada = false }) {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const { usuario } = useAuth();
  const confirmarDestructivo = useConfirmarDestructivo();
  const [incidentes, setIncidentes] = useState([]);
  const [alertas, setAlertas] = useState([]);
  const [notificacionesCierre, setNotificacionesCierre] = useState([]);
  const [excepciones, setExcepciones] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const senalada = useAlarmaSenalada(estado === 'listo');
  const [error, setError] = useState(null);
  const [incidenteResolviendo, setIncidenteResolviendo] = useState(null);
  const [actualizandoId, setActualizandoId] = useState(null);
  const [serviciosQueCoordino, setServiciosQueCoordino] = useState([]);
  const tomas = useAlarmasTomadas();
  const acciones = useAccionesDeAlarma();
  const recargarAcciones = acciones.recargar;
  const [latido, setLatido] = useState(0);
  const enVueloRef = useRef(false);

  const cargar = useCallback(async (silencioso) => {
    if (!prestadoraId) return;
    if (enVueloRef.current) return;
    enVueloRef.current = true;
    // Aparte de las listas: si falla, las alarmas se ven igual.
    recargarAcciones();
    if (!silencioso) {
      setEstado('cargando');
      setError(null);
    }
    try {
      const [
        { data: incidentesData, error: errorIncidentes },
        { data: alertasData, error: errorAlertas },
        { data: notificacionesData, error: errorNotificaciones },
        { data: excepcionesData, error: errorExcepciones },
      ] = await Promise.all([
        supabase.from('incidentes_relevo').select('*').eq('prestadora_id', prestadoraId).or(FILTRO_DE_LAS_ALARMAS_EN_PIE).order('iniciado_at', { ascending: true }),
        supabase.from('alertas_tempranas_turno_guardia').select('*').eq('prestadora_id', prestadoraId).is('resuelto_at', null).order('detectado_at', { ascending: true }),
        supabase.from(VISTA_MENSAJES_DE_CIERRE).select('*').eq('prestadora_id', prestadoraId).is('visto_at', null).order('created_at', { ascending: true }),
        supabase.from(TABLA_EXCEPCIONES).select('*').eq('prestadora_id', prestadoraId).is('hasta_at', null).order('desde_at', { ascending: true }),
      ]);
      if (errorIncidentes) throw errorIncidentes;
      if (errorAlertas) throw errorAlertas;
      if (errorNotificaciones) throw errorNotificaciones;
      if (errorExcepciones) throw errorExcepciones;

      // El turno sale derecho de la fila. Antes se llegaba dando la vuelta por el incidente de
      // relevo, y esa vuelta dejó de servir cuando el hecho pasó a llegar también por los otros
      // dos caminos, que no abren ningún incidente.
      const idsTurnosGuardia = Array.from(
        new Set([
          ...(incidentesData ?? []).flatMap((i) => [i.turno_guardia_entrante_id, i.turno_guardia_saliente_id].filter(Boolean)),
          ...(alertasData ?? []).map((a) => a.turno_guardia_id),
          ...(excepcionesData ?? []).map((e) => e.turno_guardia_id).filter(Boolean),
        ]),
      );

      const [{ data: turnosGuardiaData }, { data: coordinados, error: errorCoordinados }, pacientesPorTurnoGuardia] = await Promise.all([
        idsTurnosGuardia.length
          ? supabase.from('turnos_guardia').select('id, paciente_id, asistente_id, servicio_id, estado, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, checkin_at').in('id', idsTurnosGuardia)
          : Promise.resolve({ data: [] }),
        supabase.rpc('servicios_que_coordino'),
        cargarPacientesDeTurnosGuardia(idsTurnosGuardia),
      ]);
      if (errorCoordinados) throw errorCoordinados;

      // Un turno puede cubrir a más de un Paciente. Se piden los nombres de todos: quien mira
      // esta pantalla está decidiendo a quién manda a una casa donde faltó alguien, y saber si
      // se quedó sin atender una persona o dos cambia la urgencia del asunto.
      const idsPacientesTurnosGuardia = (turnosGuardiaData ?? []).flatMap((g) => pacientesDeTurnoGuardia(g, pacientesPorTurnoGuardia));
      const idsPacientesNotificaciones = (notificacionesData ?? []).map((n) => n.paciente_id);
      const idsPacientes = Array.from(new Set([...idsPacientesTurnosGuardia, ...idsPacientesNotificaciones]));

      // Quien se quedó es una persona de Contactos, y el nombre no está
      // copiado en la fila: se lo busca cada vez, que es lo que permite que cambiarlo en
      // Contactos se vea en todos lados. `nombre_visible` lo arma la base.
      const idsPersonasQueSeQuedaron = Array.from(
        new Set((excepcionesData ?? []).map((e) => e.persona_id).filter(Boolean)),
      );

      const [{ data: pacientesData }, { data: asistentesData }, { data: personasData }] = await Promise.all([
        idsPacientes.length ? supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).in('id', idsPacientes) : Promise.resolve({ data: [] }),
        // El Padrón entero, con su estado. Sin filtrar por estado porque esta misma lista le pone el
        // nombre al Asistente que faltó en cada incidente y en cada alerta, y quien después se
        // fue de la Prestadora tiene que seguir teniendo nombre en un incidente de la semana
        // pasada. Quién puede tomar el reemplazo lo decide `ResolverIncidente`, más abajo.
        supabase.from('asistentes').select('id, nombre, estado, cuenta_desactivada').eq('prestadora_id', prestadoraId).order('nombre'),
        idsPersonasQueSeQuedaron.length
          ? supabase.from('personas').select('id, nombre_visible').in('id', idsPersonasQueSeQuedaron)
          : Promise.resolve({ data: [] }),
      ]);

      const pacientesPorId = Object.fromEntries(conSusFichas(pacientesData).map((p) => [p.id, p.nombre]));
      const turnosGuardiaPorId = Object.fromEntries(
        conPacientes(turnosGuardiaData ?? [], pacientesPorTurnoGuardia, pacientesPorId).map((g) => [g.id, g]),
      );
      const nombresDelTurnoGuardia = (g) => (g ? textoDePacientes(g.pacientes_nombres, t.turnos_guardia.pacientes_y_mas) : '—');
      const asistentesPorId = Object.fromEntries((asistentesData ?? []).map((a) => [a.id, a.nombre]));

      const filasNotificaciones = (notificacionesData ?? []).map((n) => ({
        ...n,
        paciente_nombre: pacientesPorId[n.paciente_id] || '—',
        asistente_nombre: asistentesPorId[n.asistente_id] || '—',
        cerrado_por_nombre: n.cerrado_por_nombre || '—',
      }));

      const nombresDePersonas = Object.fromEntries(
        (personasData ?? []).map((p) => [p.id, p.nombre_visible]),
      );

      const filasExcepciones = (excepcionesData ?? []).map((e) => {
        const g = turnosGuardiaPorId[e.turno_guardia_id];
        return {
          ...e,
          paciente_nombre: nombresDelTurnoGuardia(g),
          quien_se_quedo_nombre: nombresDePersonas[e.persona_id] ?? null,
          dias_abierta: diasDeEspera(e.desde_at),
        };
      });

      // Primero el turno que empezó antes: es la casa que lleva más rato esperando.
      const filas = (incidentesData ?? [])
        .map((i) => {
          const g = turnosGuardiaPorId[i.turno_guardia_entrante_id] ?? null;
          return {
            ...i,
            turno_guardia: g,
            servicio_id: g?.servicio_id ?? null,
            paciente_nombre: nombresDelTurnoGuardia(g),
            pacientes: g?.pacientes ?? [],
            asistente_ausente_nombre: g ? asistentesPorId[g.asistente_id] || '—' : '—',
            // Cuando llegó el Asistente que faltaba, el turno ya lo tiene el reemplazo: el que
            // faltó es el titular anotado en la alarma, y el del turno es quien lo reemplazó.
            espera_la_decision: esperaLaDecision(i),
            titular_nombre: asistentesPorId[i.titular_asistente_id] || '—',
            reemplazo_nombre:
              g?.asistente_id && g.asistente_id !== i.titular_asistente_id ? asistentesPorId[g.asistente_id] || '—' : '—',
            reemplazo_llego_at: g?.asistente_id && g.asistente_id !== i.titular_asistente_id ? g.checkin_at ?? null : null,
            orden: g ? `${g.fecha}T${g.hora_inicio}` : '',
          };
        })
        .sort((a, b) => a.orden.localeCompare(b.orden));

      const filasAlertas = (alertasData ?? []).map((a) => {
        const g = turnosGuardiaPorId[a.turno_guardia_id];
        return {
          ...a,
          paciente_nombre: nombresDelTurnoGuardia(g),
          asistente_nombre: g ? asistentesPorId[g.asistente_id] || '—' : '—',
          turno_guardia: g ?? null,
        };
      });

      setIncidentes(filas);
      setAlertas(filasAlertas);
      setNotificacionesCierre(filasNotificaciones);
      setExcepciones(filasExcepciones);
      setServiciosQueCoordino(coordinados ?? []);
      setEstado('listo');
    } catch (err) {
      if (!silencioso) {
        setError(mensajeDeError(err, t));
        setEstado('error');
      }
    } finally {
      enVueloRef.current = false;
    }
  }, [prestadoraId, t, recargarAcciones]);

  // Lo llama también el botón de «Reintentar», que pasa el evento: cualquier cosa que no sea
  // `true` es una carga a la vista.
  const recargar = useCallback(() => cargar(false), [cargar]);
  const recargarTomas = tomas.recargar;

  useEffect(() => {
    const actualizar = () => {
      cargar(true);
      recargarTomas();
      setLatido((n) => n + 1);
    };
    const reloj = setInterval(actualizar, CADA_CUANTO_SE_ACTUALIZA_MS);
    const alVolverAMirar = () => {
      if (document.visibilityState === 'visible') actualizar();
    };
    document.addEventListener('visibilitychange', alVolverAMirar);
    return () => {
      clearInterval(reloj);
      document.removeEventListener('visibilitychange', alVolverAMirar);
    };
  }, [cargar, recargarTomas]);

  async function abrirLaResolucion(incidente) {
    const errorAlTomar = await tomas.tomarAlActuar(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, incidente.id);
    if (!errorAlTomar) setIncidenteResolviendo(incidente);
  }

  async function resolverAlerta(alerta) {
    if (!(await confirmarDestructivo(t.continuidad.confirmar_resolver_alerta))) return;
    if (await tomas.tomarAlActuar(TIPOS_DE_ALARMA.ALERTA_TEMPRANA, alerta.id)) return;
    setActualizandoId(alerta.id);
    try {
      const { error: errorUpdate } = await supabase
        .from('alertas_tempranas_turno_guardia')
        .update({ resuelto_at: new Date().toISOString() })
        .eq('id', alerta.id);
      if (errorUpdate) throw errorUpdate;
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function marcarVistaNotificacion(notificacion) {
    setActualizandoId(notificacion.id);
    try {
      const { error: errorUpdate } = await supabase
        .from('notificaciones_cierre_servicio')
        .update({ visto_at: new Date().toISOString(), visto_por: usuario.id })
        .eq('id', notificacion.id);
      if (errorUpdate) throw errorUpdate;
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  // Cerrar una excepción es escribirle la fecha de fin, y nada más. No toca el incidente, que ya
  // estaba resuelto, ni el turno de guardia: dice que en esa casa volvió a haber personal de la
  // Prestadora, y a partir de ahí la excepción es historia y deja de pedir atención.
  async function cerrarExcepcion(excepcion) {
    if (!(await confirmarDestructivo(t.continuidad.excepciones_confirmar_cerrar))) return;
    setActualizandoId(excepcion.id);
    try {
      const { error: errorUpdate } = await supabase
        .from(TABLA_EXCEPCIONES)
        .update({ hasta_at: new Date().toISOString() })
        .eq('id', excepcion.id);
      if (errorUpdate) throw errorUpdate;
      recargar();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setActualizandoId(null);
    }
  }

  return (
    <div>
      {!incrustada && <Cabecera titulo={t.continuidad.titulo} />}
      {estado === 'listo' && error && <Alert variant="error">{error}</Alert>}
      {tomas.errorDeLaToma && <Alert variant="error">{mensajeDeError(tomas.errorDeLaToma, t)}</Alert>}

      <div className="molde-pila">
      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.continuidad.incidentes_titulo}</h2>
        </div>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && incidentes.length === 0}
        recargar={recargar}
      >
        {incidentes.map((i) => (
          <Fragment key={i.id}>
          <div
            id={idDelRenglon(i.id)}
            {...propsDelRenglonQueActua(
              i.turno_guardia && !i.espera_la_decision && puedeResolverAlTomar(i, usuario, serviciosQueCoordino, tomas) && actualizandoId !== i.id && tomas.trabajando !== i.id
                ? () => abrirLaResolucion(i)
                : null,
              claseDelRenglon('panel-fila-alerta seguimiento-fila', i.id, senalada),
            )}
          >
            <div>
              <b>{i.paciente_nombre}</b>
              <span className="panel-mini">
                {/* El pedido se abre también antes de marcar ausente al titular: cuando avisó que
                    se demora más del margen, o cuando no se lo ve en camino a tiempo. */}
                {i.espera_la_decision ? con(t.continuidad.relevo_decision_encabezado, {
                  dia: diaCorto(i.turno_guardia?.fecha, locale),
                  desde: hhmm(i.turno_guardia?.hora_inicio),
                  hasta: hhmm(i.turno_guardia?.hora_fin),
                }) : con(i.turno_guardia?.estado === 'ausente' ? t.continuidad.no_llego : t.continuidad.se_demora, {
                  asistente: i.asistente_ausente_nombre,
                  dia: diaCorto(i.turno_guardia?.fecha, locale),
                  desde: hhmm(i.turno_guardia?.hora_inicio),
                  hasta: hhmm(i.turno_guardia?.hora_fin),
                })}
              </span>
              <span className="panel-mini">{haceCuanto(i.iniciado_at, t)}</span>
            </div>
            <div className="seguimiento-acciones">
              <AccionesDeAlarma
                tipo={TIPOS_DE_ALARMA.INCIDENTE_RELEVO}
                referenciaId={i.id}
                acciones={acciones}
                laTieneOtraPersona={tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, i.id)}
              />
              <LaTomoYo tipo={TIPOS_DE_ALARMA.INCIDENTE_RELEVO} referenciaId={i.id} {...tomas} />
            </div>
          </div>
          {i.espera_la_decision ? (
            <DecisionDelRelevo
              incidente={i}
              puedeActuar={Boolean(i.turno_guardia) && puedeResolverAlTomar(i, usuario, serviciosQueCoordino, tomas)}
              antesDeDecidir={() => tomas.tomarAlActuar(TIPOS_DE_ALARMA.INCIDENTE_RELEVO, i.id)}
              onDecidido={recargar}
            />
          ) : (
            <RelevoDelIncidente
              incidenteId={i.id}
              puedeActuar={Boolean(i.turno_guardia) && puedeResolver(i, usuario, serviciosQueCoordino, tomas)}
              latido={latido}
              onResuelto={recargar}
            />
          )}
          </Fragment>
        ))}
      </EstadoLista>
      </section>

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.continuidad.alertas_tempranas_titulo}</h2>
        </div>
      <EstadoLista
        estado={estado}
        error={null}
        vacio={estado === 'listo' && alertas.length === 0}
        recargar={recargar}
      >
        {alertas.map((a) => (
          <div
            key={a.id}
            {...propsDelRenglonQueActua(
              !tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.ALERTA_TEMPRANA, a.id) && actualizandoId !== a.id
                ? () => resolverAlerta(a)
                : null,
              'panel-fila-alerta seguimiento-fila',
            )}
          >
            <div>
              <b>{fechaYHorarioDelTurno(a.turno_guardia, locale)}</b>
              <span className="panel-mini">{t.continuidad.col_paciente}: {a.paciente_nombre}</span>
              <span className="panel-mini">{t.continuidad.col_ausente}: {a.asistente_nombre}</span>
              {/* DE DÓNDE SALIÓ ESTA ALERTA, dicho en cada fila. Hay cuatro orígenes posibles:
                  el aviso que el Coordinador levantó por teléfono, el que dio el Asistente desde
                  su teléfono, la cuenta de la hora estimada de llegada, y la hora de inicio
                  alcanzada sin que nadie apretara nada. Decir «Aviso telefónico previo» en todas,
                  viniera de donde viniera, sería contar cuatro cosas distintas como una sola.

                  No se pueden mezclar. Apretar «voy demorado» es un acto de una persona y la
                  protege; que la cuenta diga que no llega es un hecho y no es mérito de nadie.
                  Por eso además del nombre del origen va el renglón de abajo, que dice cuál de
                  las dos cosas es, sin que haya que conocer los códigos.

                  Una fuente desconocida —una fila vieja, o una que escriba una versión
                  posterior— no se calla ni se inventa: se dice que no se sabe de dónde salió. */}
              <span className="panel-mini">
                {t.continuidad[`fuente_${a.fuente}`] ?? t.continuidad.fuente_desconocida}
                {a.detectado_at ? ` · ${con(t.continuidad.anotada_a_las, { hora: horaDelMomento(a.detectado_at, locale) })}` : ''}
              </span>
              <span className="panel-mini">
                {laDioUnaPersona(a.fuente) ? t.continuidad.la_dio_una_persona : t.continuidad.la_anoto_el_sistema}
              </span>
              {/* El motivo se guarda en la misma columna con dos vocabularios distintos: el aviso
                  telefónico guarda el texto del motivo que cargó la Prestadora, y el aviso del
                  Asistente guarda uno de los cinco códigos de `lib/motivosDemora.js`, que se lee
                  traducido. Se prueba el código primero y, si no es uno, se muestra tal cual
                  vino: cambiar el texto de la Prestadora por un guión sería perder el dato. */}
              {a.motivo && <span className="panel-mini">{t.continuidad.col_motivo}: {t.continuidad[`motivo_demora_${a.motivo}`] || a.motivo}</span>}
            </div>
            <div className="seguimiento-acciones">
              <AccionesDeAlarma
                tipo={TIPOS_DE_ALARMA.ALERTA_TEMPRANA}
                referenciaId={a.id}
                acciones={acciones}
                laTieneOtraPersona={tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.ALERTA_TEMPRANA, a.id)}
              />
              <LaTomoYo tipo={TIPOS_DE_ALARMA.ALERTA_TEMPRANA} referenciaId={a.id} {...tomas} />
            </div>
          </div>
        ))}
      </EstadoLista>
      </section>

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.continuidad.notificaciones_cierre_titulo}</h2>
        </div>
      <EstadoLista
        estado={estado}
        error={null}
        vacio={estado === 'listo' && notificacionesCierre.length === 0}
        recargar={recargar}
      >
        {notificacionesCierre.map((n) => (
          <div
            key={n.id}
            {...propsDelRenglonQueActua(actualizandoId !== n.id ? () => marcarVistaNotificacion(n) : null, 'panel-fila-alerta seguimiento-fila')}
          >
            <div>
              <b>{t.continuidad.col_paciente}: {n.paciente_nombre}</b>
              <span className="panel-mini">{t.continuidad.col_ausente}: {n.asistente_nombre}</span>
              <span className="panel-mini">{t.continuidad.notificaciones_cierre_cerrado_por}: {n.cerrado_por_nombre}</span>
              <span className="panel-mini">{t.continuidad.col_motivo}: {nombreMotivoGuardado(n.motivo, t)}</span>
              {n.motivo_detalle && <p className="seguimiento-texto">{n.motivo_detalle}</p>}
            </div>
          </div>
        ))}
      </EstadoLista>
      </section>

      {/* Trae y recarga sus propios datos: no comparte ninguno con lo de arriba —mira los turnos
          sin nadie asignado, no las ausencias de quien sí lo estaba— y meterlo en la misma
          recarga ataría dos listas que no se enteran una de la otra. */}
      <TurnosGuardiaSinCubrirAbiertos acciones={acciones} />

      {/* El Asistente que se fue sin que llegara el relevo. Trae sus propios datos, igual que la
          lista de arriba. */}
      <EgresosSinRelevo acciones={acciones} />

      {/* La aplicación cerrada, el Asistente fuera sin aviso o la Salida con el Paciente excedida.
          Trae sus propios datos, igual que la lista de arriba. */}
      <AlarmasDePresencia />

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.continuidad.excepciones_titulo}</h2>
        </div>
      <EstadoLista
        estado={estado}
        error={null}
        vacio={estado === 'listo' && excepciones.length === 0}
        recargar={recargar}
      >
        {excepciones.map((e) => (
          <div
            key={e.id}
            {...propsDelRenglonQueActua(actualizandoId !== e.id ? () => cerrarExcepcion(e) : null, 'panel-fila-alerta seguimiento-fila')}
          >
            <div>
              <b>{t.continuidad.col_paciente}: {e.paciente_nombre}</b>
              <span className="panel-mini">{t.continuidad.excepciones_col_quien_se_quedo}: {e.quien_se_quedo_nombre || '—'}</span>
              <span className="panel-mini">{t.continuidad.excepciones_col_desde}: {diaDelMomento(e.desde_at) || '—'}</span>
              {/* Por cuál de los tres caminos se llegó hasta acá. Un origen que esta versión no
                  conoce no se calla ni se inventa: se dice que no se sabe. */}
              <span className="panel-mini">
                {t.continuidad.excepciones_col_origen}:{' '}
                {t.continuidad[`excepciones_origen_${e.origen}`] ?? t.continuidad.excepciones_origen_desconocido}
              </span>
              {/* Cuánto lleva abierta, que es lo que dice cuál mirar primero. El día en que se
                  registró se dice aparte porque «hace tres días» y «el 12» contestan preguntas
                  distintas: una, si esto se está estirando; la otra, contra qué turno mirarlo. */}
              <div className="panel-turno-guardia-alerta">
                {e.dias_abierta === 0
                  ? t.continuidad.excepciones_abierta_hoy
                  : e.dias_abierta === 1
                    ? t.continuidad.excepciones_abierta_un_dia
                    : con(t.continuidad.excepciones_abierta_dias, { n: e.dias_abierta })}
              </div>
              {e.motivo && <span className="panel-mini">{t.continuidad.col_motivo}: {e.motivo}</span>}
            </div>
          </div>
        ))}
      </EstadoLista>
      </section>

      {/* Va debajo y aparte: son dos hechos distintos. Arriba, las casas donde quedó cuidando
          el Cliente o una persona autorizada; acá, aquellas en las que el Cliente aceptó que la persona
          atendida quedara sola. Un mismo turno puede tener los dos, y ninguno explica al otro. */}
      <ConsentimientosVigentes />
      </div>

      {incidenteResolviendo && (
        <ResolverIncidente
          incidente={incidenteResolviendo}
          onClose={() => setIncidenteResolviendo(null)}
          onResuelto={() => { setIncidenteResolviendo(null); recargar(); }}
        />
      )}
    </div>
  );
}

/* RESOLVER UN INCIDENTE: CUATRO FORMAS DE TERMINAR, EN UNA SOLA VENTANA
   Mandar a un Asistente, dejar escrito que fue en persona quien coordina, que se quedó cuidando el
   Cliente o una persona autorizada, o que el Cliente aceptó que el Paciente quede solo. El tipo de reemplazo no se elige: la base lo deduce de a quién se
   mandó, y anota sola quién resolvió y cuándo.
   La lista es la misma del turno vacante en Guardias —el Padrón, sin quien ya se fue—, y la
   reasignación es la misma función: `lib/reasignarTurnoGuardia.js`. A quien ya está en otro turno a esa
   hora lo rechaza la base. */
function ResolverIncidente({ incidente, onClose, onResuelto }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const { usuario } = useAuth();
  const { puede } = usePermisos();
  const puedeAsignarIgual = esAdminOSuperior(usuario?.rol) || puede('asignar_con_documentos_pendientes');
  const [forma, setForma] = useState(null);
  const [asistenteId, setAsistenteId] = useState('');
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [documentosPendientes, setDocumentosPendientes] = useState(null);
  const [asignandoIgual, setAsignandoIgual] = useState(false);

  const turno_guardia = incidente.turno_guardia;
  // El mismo elegidor de Asistentes de toda la página de Guardias, con sus sugerencias.
  const idsHuecos = useMemo(() => (turno_guardia?.id ? [turno_guardia.id] : []), [turno_guardia?.id]);
  const excluir = useMemo(() => (turno_guardia?.asistente_id ? [turno_guardia.asistente_id] : []), [turno_guardia?.asistente_id]);

  // Las advertencias se leen al mandarlo: al repetir con el motivo, la lista ya no está a la vista.
  const refAdvertencias = useRef(null);
  const advertencias = useRef([]);
  const reasignar = (motivoExcepcion = null) =>
    reasignarTurnoGuardia(turno_guardia, asistenteId, turno_guardia.fecha, t, motivo.trim(), motivoExcepcion, false, advertencias.current);

  async function mandarAsistente() {
    advertencias.current = refAdvertencias.current?.(asistenteId) ?? [];
    setGuardando(true);
    setError(null);
    setDocumentosPendientes(null);
    const resultado = await reasignar();
    if (resultado.error) {
      setGuardando(false);
      setError(resultado.error);
      setDocumentosPendientes(resultado.documentosPendientes);
      return;
    }
    // Con el turno todavía programado, la reasignación no cierra el pedido: sólo lo cierra la de
    // emergencia, sobre el ausente. El Coordinador ya eligió a quién mandar, así que se cierra acá.
    if (turno_guardia.estado !== 'ausente') {
      const { error: errorIncidente } = await supabase
        .from('incidentes_relevo')
        .update({ resuelto_at: new Date().toISOString(), resuelto_por_tipo: 'suplente', resuelto_por_id: asistenteId })
        .eq('id', incidente.id);
      if (errorIncidente) {
        setGuardando(false);
        setError(mensajeDeError(errorIncidente, t));
        return;
      }
    }
    setGuardando(false);
    onResuelto();
  }

  // Cerrar el incidente con lo que se acaba de anotar en la casa. Sin Asistente: la base exige
  // que estas dos formas no nombren a nadie.
  const cerrarComo = (tipo) => async () => {
    const { error: errorIncidente } = await supabase
      .from('incidentes_relevo')
      .update({ resuelto_at: new Date().toISOString(), resuelto_por_tipo: tipo, resuelto_por_id: null })
      .eq('id', incidente.id);
    if (errorIncidente) throw errorIncidente;
  };

  // Fue en persona quien coordina. Si el Asistente del turno no llegó, la guardia quedó cubierta:
  // el turno se cierra por el único camino del cierre, con el motivo del producto y la hora en
  // que el Coordinador se fue, que se propone con la del momento. La base deja el turno cubierto
  // por el Coordinador, nunca ausente, y cierra ella misma la alarma. Si el Asistente ya está en
  // la casa, o el turno no tiene Asistente, no hay turno que cerrar: sólo se cierra la alarma.
  const prestadoraId = usePrestadoraActual();
  const motivos = useMotivosCierreTurnoGuardia(prestadoraId);
  const cierraElTurno = Boolean(
    turno_guardia?.id && turno_guardia.asistente_id && !turno_guardia.checkin_at
    && ['ausente', 'programada'].includes(turno_guardia.estado),
  );
  const [horaCubierta, setHoraCubierta] = useState('');
  const [errorHoraCubierta, setErrorHoraCubierta] = useState(null);

  async function loCubrioElCoordinador() {
    setError(null);
    setDocumentosPendientes(null);
    if (!cierraElTurno) {
      setGuardando(true);
      try {
        await cerrarComo('coordinador')();
      } catch (err) {
        setGuardando(false);
        setError(mensajeDeError(err, t));
        return;
      }
      setGuardando(false);
      onResuelto();
      return;
    }
    // Primer toque: abre el casillero de la hora, con la del momento.
    if (forma !== 'coordinador') {
      setHoraCubierta(momentoParaElCampo(new Date()));
      setErrorHoraCubierta(null);
      setForma('coordinador');
      return;
    }
    const momento = momentoDelCampo(horaCubierta);
    if (!momento) {
      setErrorHoraCubierta(t.cierre_turno_guardia.errores_hora.hora_de_salida_obligatoria);
      document.querySelector('[name="hora-cubierta"]')?.focus();
      return;
    }
    const motivoDelCierre = motivoPorClave(motivos.filas, LO_CUBRIO_EL_COORDINADOR);
    if (!motivoDelCierre) {
      setError(motivos.estado === 'error' ? motivos.error : t.continuidad.cubierta_sin_motivo);
      return;
    }
    setGuardando(true);
    try {
      await llamarApiPanel(`/turnos-guardia/${turno_guardia.id}/cerrar`, {
        method: 'POST',
        body: JSON.stringify({ motivoId: motivoDelCierre.id, hora: momento.toISOString(), detalle: null }),
      });
    } catch (err) {
      setGuardando(false);
      const textoDeLaHora = errorDeLaHora(err, t);
      if (textoDeLaHora) setErrorHoraCubierta(textoDeLaHora);
      else setError(mensajeDeError(err, t));
      return;
    }
    setGuardando(false);
    onResuelto();
  }

  if (forma === 'quien_se_quedo') {
    return (
      <RegistrarQuienSeQuedo
        turnoGuardiaId={turno_guardia.id}
        origen={ORIGENES.RELEVO}
        incidenteId={incidente.id}
        onClose={onClose}
        onGuardado={onResuelto}
        // Se cierra como lo que la base dedujo de la persona elegida: el Cliente o una persona
        // autorizada. Sin ese dato no se cierra con ningún tipo supuesto.
        alGuardar={(fila) => {
          if (!fila?.quien_cubrio) throw new Error('falta_quien_se_quedo');
          return cerrarComo(fila.quien_cubrio)();
        }}
      />
    );
  }

  if (forma === 'solo') {
    return (
      <RegistrarConsentimiento
        turnoGuardiaId={turno_guardia.id}
        pacientes={incidente.pacientes.filter((p) => p?.id)}
        onClose={onClose}
        onGuardado={onResuelto}
        alGuardar={cerrarComo('paciente_solo')}
      />
    );
  }

  if (asignandoIgual && documentosPendientes) {
    return (
      <AsignarConDocumentosModal
        documentos={documentosPendientes}
        reintentar={reasignar}
        onClose={() => setAsignandoIgual(false)}
        onAsignado={onResuelto}
      />
    );
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.continuidad.resolver}</h2>
        <p className="panel-mini">{incidente.paciente_nombre}</p>

        <ElegirAsistente
          idsHuecos={idsHuecos}
          servicioId={turno_guardia?.servicio_id ?? null}
          turnoGuardiaId={turno_guardia?.id ?? null}
          excluir={excluir}
          refAdvertencias={refAdvertencias}
          label={t.continuidad.resolver_asistente}
          name="asistente_id"
          value={asistenteId}
          onChange={(id) => setAsistenteId(id)}
          disabled={guardando}
        />
        <FormField
          label={t.comun.motivo}
          name="motivo"
          type="textarea"
          required
          maxLength={500}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />

        {error && (
          <Alert variant="error">
            {error}
            {documentosPendientes && puedeAsignarIgual && (
              <>
                {' '}
                <Button variant="secondary" onClick={() => setAsignandoIgual(true)}>
                  {t.documentos_asistente.asignar_igual}
                </Button>
              </>
            )}
          </Alert>
        )}

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={mandarAsistente} disabled={guardando || !asistenteId || !motivo.trim()}>
            {guardando ? t.comun.guardando : t.continuidad.resolver_mandar}
          </Button>
        </div>

        {forma === 'coordinador' && (
          <CampoHoraDeSalida
            name="hora-cubierta"
            valor={horaCubierta}
            error={errorHoraCubierta}
            disabled={guardando}
            alCambiar={(valor) => {
              setHoraCubierta(valor);
              if (valor) setErrorHoraCubierta(null);
            }}
          />
        )}

        <div className="seguimiento-otras-formas">
          <Button
            variant={forma === 'coordinador' ? 'primary' : 'secondary'}
            onClick={loCubrioElCoordinador}
            disabled={guardando || (cierraElTurno && motivos.estado === 'cargando')}
          >
            {forma === 'coordinador' && guardando
              ? t.comun.guardando
              : t.continuidad.turnos_guardia_vacios_cierre_lo_cubrio_la_coordinadora}
          </Button>
          <Button variant="secondary" onClick={() => setForma('quien_se_quedo')} disabled={guardando}>
            {t.continuidad.quien_se_quedo_boton}
          </Button>
          {incidente.pacientes.some((p) => p?.id) && puedeCargarPacienteSolo(usuario) && (
            <Button variant="secondary" onClick={() => setForma('solo')} disabled={guardando}>
              {t.continuidad.paciente_solo_boton}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
