import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { supabase } from '../lib/supabaseClient';
import { distanciaKm } from '../lib/distancia';
import { claseBadge, claseBadgeTono, TONO } from '../lib/tonos';
import { useFiltros } from '../hooks/useFiltros';
import { EstadoLista } from '../components/layout/EstadoLista';
import { cargarPacientesDeTurnosGuardia, pacientesDeTurnoGuardia, textoDePacientes } from '../lib/pacientesDeTurnoGuardia';
import { llegoAlDomicilio } from '../lib/toleranciaCheckin';
import { domiciliosPorFecha, domicilioDe } from '../lib/domicilioDelDia';
import { mensajeDeError } from '../lib/errores';
import { hoyISO, sumarDias } from '../lib/horarios';
import { fechaVisible } from '../lib/fechaVisible';
import { horaCorta } from '../lib/horarioDeTurnoGuardia';
import './tarjetas.css';
import './seguimientoDeTurnosGuardia.css';
import { FICHA_NOMBRE, conSusFichas } from '../lib/fichaDelPaciente';
import { usePrestadoraActual } from '../hooks/usePrestadoraActual';

/*
 * Esta pantalla existe para auditar los check-in, así que tiene que dar el mismo veredicto que
 * dio el backend cuando ese check-in entró. Dos cosas hacen falta para eso, y las dos vienen de
 * afuera de este archivo:
 *
 *   - **Cuántos metros se toleran** los elige cada Prestadora en Configuración → El cuidado.
 *     Antes acá había un número fijo de trescientos metros, más del doble de lo que tolera el
 *     backend por omisión: el mismo check-in podía estar bien para uno y mal para la otra.
 *   - **Contra qué dirección se mide** es la del día de ese turno, no la que figura hoy en el
 *     Paciente. Si el Paciente pasó una temporada en otra casa, el Asistente fue ahí.
 */

function estadoVerificacion(punto, paciente, configuracion) {
  if (!punto?.lat || !punto?.lng) return 'sin_datos';
  if (!paciente?.lat || !paciente?.lng) return 'sin_domicilio';
  const metros = distanciaKm(punto.lat, punto.lng, paciente.lat, paciente.lng) * 1000;
  const llego = llegoAlDomicilio(metros, configuracion);
  if (llego === null) return 'sin_domicilio';
  return llego ? 'verificado' : 'fuera_de_rango';
}

/*
 * Dónde marcó el Asistente, cuando el turno cubre a más de un Paciente.
 *
 * Alcanza con haber llegado al domicilio de **alguno** de ellos: normalmente viven en la misma
 * casa, y aunque cada domicilio esté cargado con coordenadas apenas distintas, estar en una de
 * las dos puertas es estar donde había que estar. Exigirlo contra los dos daría "fuera de
 * rango" a alguien que llegó bien.
 *
 * El orden en que se elige es de mejor a peor, no el primero que aparezca: verificado gana a
 * fuera de rango, y fuera de rango gana a un domicilio sin cargar.
 */
const ORDEN_VERIFICACION = ['verificado', 'fuera_de_rango', 'sin_domicilio'];

function estadoVerificacionDelTurnoGuardia(punto, pacientes, configuracion) {
  if (!punto?.lat || !punto?.lng) return 'sin_datos';
  if (!pacientes?.length) return 'sin_domicilio';
  const estados = pacientes.map((p) => estadoVerificacion(punto, p, configuracion));
  return ORDEN_VERIFICACION.find((e) => estados.includes(e)) ?? 'sin_domicilio';
}

export function Evv({ incrustada = false }) {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [filas, setFilas] = useState([]);
  const [estadoCarga, setEstadoCarga] = useState('cargando');
  const [error, setError] = useState(null);
  // El rango de fechas arranca en la última semana: se calcula una sola vez, al abrir la pantalla.
  const filtrosIniciales = useMemo(
    () => ({ desde: sumarDias(hoyISO(), -7), hasta: hoyISO(), estado: '' }),
    []
  );
  const { f, set, limpiar, hayFiltros } = useFiltros(filtrosIniciales);

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstadoCarga('cargando');
    setError(null);

    const [
      { data: turnosGuardiaData, error: errorTurnosGuardia },
      { data: asistentesData },
      { data: pacientesData },
      { data: configuracion },
    ] = await Promise.all([
      supabase
        .from('turnos_guardia')
        .select('id, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, estado, asistente_id, paciente_id, checkin_at, checkin_lat, checkin_lng, checkout_at, checkout_lat, checkout_lng')
        .eq('prestadora_id', prestadoraId)
        .gte('fecha', f.desde)
        .lte('fecha', f.hasta)
        .in('estado', ['activa', 'completada', 'salida_sin_reporte'])
        .order('fecha', { ascending: false })
        .order('hora_inicio', { ascending: true }),
      supabase.from('asistentes').select('id, nombre').eq('prestadora_id', prestadoraId),
      // Del Paciente alcanza con el nombre: las coordenadas contra las que se mide no son las
      // del Paciente sino las del día de cada turno, y esas las contesta la base más abajo.
      supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).eq('prestadora_id', prestadoraId),
      // Los metros que tolera esta Prestadora: una sola fila.
      supabase
        .from('configuracion_ausencia_automatica')
        .select('metros_tolerancia_checkin')
        .eq('prestadora_id', prestadoraId)
        .maybeSingle(),
    ]);

    if (errorTurnosGuardia) {
      setError(mensajeDeError(errorTurnosGuardia, t));
      setEstadoCarga('error');
      return;
    }

    const asistentesPorId = Object.fromEntries((asistentesData ?? []).map((a) => [a.id, a.nombre]));
    const pacientesPorId = Object.fromEntries(conSusFichas(pacientesData).map((p) => [p.id, p]));

    let pacientesPorTurnoGuardia;
    try {
      pacientesPorTurnoGuardia = await cargarPacientesDeTurnosGuardia((turnosGuardiaData ?? []).map((g) => g.id));
    } catch (e) {
      setError(mensajeDeError(e, t));
      setEstadoCarga('error');
      return;
    }

    // A quién hay que ubicar en cada fecha. Un turno de esta semana y otro del mes pasado
    // pueden ser del mismo Paciente sin ser la misma dirección, así que la pregunta se agrupa
    // por día y no por persona.
    const pacientesPorFecha = {};
    for (const g of turnosGuardiaData ?? []) {
      const pedidos = pacientesPorFecha[g.fecha] ?? [];
      for (const id of pacientesDeTurnoGuardia(g, pacientesPorTurnoGuardia)) {
        if (!pedidos.includes(id)) pedidos.push(id);
      }
      pacientesPorFecha[g.fecha] = pedidos;
    }
    const domicilios = await domiciliosPorFecha(pacientesPorFecha);

    const filasConEstado = (turnosGuardiaData ?? []).map((g) => {
      // Todos los Pacientes del turno, ordenados por nombre para que dos turnos con la misma
      // gente se lean igual, y cada uno con las coordenadas que le regían ese día.
      const pacientes = pacientesDeTurnoGuardia(g, pacientesPorTurnoGuardia)
        .map((id) => {
          const paciente = pacientesPorId[id];
          if (!paciente) return null;
          const delDia = domicilioDe(domicilios, g.fecha, id);
          return { ...paciente, lat: delDia?.lat ?? null, lng: delDia?.lng ?? null };
        })
        .filter(Boolean)
        .sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? ''));
      return {
        ...g,
        asistente_nombre: asistentesPorId[g.asistente_id] || '—',
        paciente_nombre: textoDePacientes(
          pacientes.map((p) => p.nombre),
          t.turnos_guardia.pacientes_y_mas,
        ),
        estado_checkin: estadoVerificacionDelTurnoGuardia({ lat: g.checkin_lat, lng: g.checkin_lng }, pacientes, configuracion),
        estado_checkout: estadoVerificacionDelTurnoGuardia({ lat: g.checkout_lat, lng: g.checkout_lng }, pacientes, configuracion),
      };
    });

    setFilas(filasConEstado);
    setEstadoCarga('listo');
    // Solo el rango de fechas se pide al servidor: el filtro de verificación se aplica acá,
    // en memoria, y no tiene que volver a consultar la base cada vez que cambia.
  }, [f.desde, f.hasta, prestadoraId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const filasFiltradas = useMemo(() => {
    if (!f.estado) return filas;
    return filas.filter((g) => g.estado_checkin === f.estado || g.estado_checkout === f.estado);
  }, [filas, f]);

  return (
    <div>
      {!incrustada && <Cabecera titulo={t.evv.titulo} />}
      <section className="panel-tarjeta tarjeta-desplazable">
      <div className="panel-filtros seguimiento-filtros">
        <label>
          {t.turnos_guardia.filtro_desde}
          <input type="date" value={f.desde} onChange={(e) => set('desde', e.target.value)} />
        </label>
        <label>
          {t.turnos_guardia.filtro_hasta}
          <input type="date" value={f.hasta} onChange={(e) => set('hasta', e.target.value)} />
        </label>
        <select value={f.estado} onChange={(e) => set('estado', e.target.value)} aria-label={t.comun.filtro_estado}>
          <option value="">{t.comun.todos}</option>
          <option value="verificado">{t.evv.estado_verificado}</option>
          <option value="fuera_de_rango">{t.evv.estado_fuera_de_rango}</option>
          <option value="sin_datos">{t.evv.estado_sin_datos}</option>
          <option value="sin_domicilio">{t.evv.estado_sin_domicilio}</option>
        </select>
      </div>

      <EstadoLista
        estado={estadoCarga}
        error={error}
        vacio={estadoCarga === 'listo' && filasFiltradas.length === 0}
        recargar={recargar}
        filtrado={hayFiltros}
        onLimpiarFiltros={limpiar}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.evv.col_fecha}</th>
              <th>{t.evv.col_asistente}</th>
              <th>{t.evv.col_paciente}</th>
              <th>{t.evv.col_checkin}</th>
              <th>{t.evv.col_checkout}</th>
            </tr>
          </thead>
          <tbody>
            {filasFiltradas.map((g) => (
              <tr key={g.id}>
                <td>
                  <b>{fechaVisible(g.fecha, locale)}</b>
                  <div className="panel-mini">{horaCorta(g.hora_inicio)}–{horaCorta(g.hora_fin)}</div>
                </td>
                <td>{g.asistente_nombre}</td>
                <td>{g.paciente_nombre}</td>
                <td>
                  {g.checkin_at ? (
                    <span className={claseBadge(g.estado_checkin)}>{t.evv[`estado_${g.estado_checkin}`]}</span>
                  ) : (
                    <span className={claseBadgeTono(TONO.NEUTRO)}>{t.evv.sin_checkin}</span>
                  )}
                </td>
                <td>
                  {g.checkout_at ? (
                    <span className={claseBadge(g.estado_checkout)}>{t.evv[`estado_${g.estado_checkout}`]}</span>
                  ) : (
                    <span className={claseBadgeTono(TONO.NEUTRO)}>{t.evv.sin_checkout}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>
      </section>
    </div>
  );
}
