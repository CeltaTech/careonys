import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { mensajeDeError } from '../../lib/errores';
import { traducirValor } from '../../i18n/valores';
import { fechaVisible } from '../../lib/fechaVisible';
import { claseBadge, claseBadgeTono } from '../../lib/tonos';
import { hoyISO } from '../../lib/horarios';
import { con } from '../../lib/textos';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import {
  cargarTurnosGuardiaDePacientes,
  cargarPacientesDeTurnosGuardia,
  conPacientes,
  textoDePacientes,
} from '../../lib/pacientesDeTurnoGuardia';
import { estaActiva, situacionDeTurnoGuardia, tonoDeTurnoGuardia } from '../../lib/semaforoTurnoGuardia';
import { useUmbrales } from '../../context/UmbralesContext';
import { armarBuscadorDeRangos, tieneSignoFueraDeRango } from '../../lib/signosVitales';
import { soloSinResolver } from '../../lib/alertaSinResolver';
import { informacionDeSalud } from '../../lib/informacionDeSalud';

/* Lo que le está pasando a los Pacientes de un Cliente: guardias, reportes y alertas.
   ==========================================================================

   Los tres datos ya existen y ya se muestran en otras pantallas del Panel —Guardias, Reportes
   y Alertas—. Acá no se inventa ninguna consulta nueva: se hacen las mismas preguntas,
   acotadas a los Pacientes de este Cliente, y se muestran con los mismos encabezados y los
   mismos carteles de estado. Si mañana cambia cómo se lee una alerta, cambia en un solo lugar
   y la Ficha del cliente cambia con ella.

   Las tres secciones viven en este archivo y no adentro de `FichaDelCliente.jsx` porque cada
   una trae sus propios datos y tiene sus propios cuatro estados: metidas en la Ficha del cliente serían
   nueve variables de estado más en un componente que ya es largo.

   Por qué reciben los Pacientes por parámetro y no el id del Cliente: la Ficha del cliente ya los tiene
   cargados, con nombre y todo. Volver a pedirlos sería una consulta de más y, peor, abriría la
   posibilidad de que las dos listas no coincidan. */

/* Cuántas filas como mucho. Un Cliente con guardias generadas por serie puede tener cientos
   programadas por delante, y un año de guardias son cientos de reportes: esto es la Ficha del cliente, no
   la pantalla de Guardias ni la de Reportes. Cuando se llega al tope se avisa, que es lo que
   evita que alguien crea que está viendo todo. */
const TOPE_TURNOS_GUARDIA = 50;
const TOPE_REPORTES = 30;

/* Las columnas de `turnos_guardia` que hacen falta. Las cinco últimas no se muestran: las necesita
   `situacionDeTurnoGuardia` para decidir en qué situación está el turno de guardia ahora. Si alguna faltara,
   la situación saldría mal sin que nada avise —un turno de guardia en curso se leería como programada—,
   así que están todas juntas acá con este comentario al lado. */
const COLUMNAS_TURNO_GUARDIA =
  'id, fecha, hora_inicio, hora_fin, paciente_id, asistentes(nombre), estado, asistente_id, checkin_at, checkout_at';

/**
 * Los cuatro estados de una de estas secciones, en un solo lugar.
 *
 * `cargar` devuelve `{ filas, tope }` y este enganche se ocupa del resto: mientras corre el
 * estado es "cargando", si levanta un error queda "error" con el texto ya traducido, y si
 * termina bien queda "listo". Ninguna de las tres secciones vuelve a escribir esto.
 */
function useSeccion(cargar) {
  const { t } = useLocale();
  const [datos, setDatos] = useState({ filas: [], tope: false });
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    try {
      setDatos(await cargar());
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [cargar, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  return { datos, estado, error, recargar };
}

/** La tarjeta de cada sección, con su título y, a la derecha, el aviso de tope si lo hay. */
function TarjetaDeSeccion({ titulo, aviso, children }) {
  return (
    <section className="panel-tarjeta tarjeta-desplazable">
      <div className="panel-tarjeta-titulo">
        <h2>{titulo}</h2>
        {aviso && <span className="panel-mini">{aviso}</span>}
      </div>
      {children}
    </section>
  );
}

/** Los ids de los Pacientes del Cliente, y sus nombres a mano. */
function idsDe(pacientes) {
  return (pacientes ?? []).map((p) => p.id).filter(Boolean);
}

function nombresDe(pacientes) {
  return Object.fromEntries((pacientes ?? []).map((p) => [p.id, p.nombre]));
}

/* Los turnos de guardia que le quedan por delante al Cliente.
   ==========================================================================

   Se piden desde hoy en adelante y se descartan las que ya no esperan nada. La situación de
   cada una sale del semáforo (`lib/semaforoTurnoGuardia.js`), el mismo que pinta la grilla de
   Guardias: no se vuelve a decidir acá qué significa cada estado. */
export function TurnosGuardiaActivosDelCliente({ pacientes }) {
  const { t, locale } = useLocale();
  /* Los mismos umbrales que pinta la grilla de Guardias, que son los que configuró esta
     Prestadora. Sin esto la Ficha del cliente diría «sin cerrar» a las dos horas mientras la
     grilla lo dice a los quince minutos, con los mismos datos delante. */
  const umbrales = useUmbrales();

  const cargar = useCallback(async () => {
    const ids = idsDe(pacientes);
    if (ids.length === 0) return { filas: [], tope: false };

    const desde = hoyISO();
    const turnos_guardia = await cargarTurnosGuardiaDePacientes(ids, COLUMNAS_TURNO_GUARDIA, (consulta) =>
      consulta
        .gte('fecha', desde)
        .order('fecha', { ascending: true })
        .order('hora_inicio', { ascending: true })
        .limit(TOPE_TURNOS_GUARDIA),
    );

    const ctx = { umbrales };
    const activas = turnos_guardia
      .filter((g) => estaActiva(g, ctx))
      // Los dos caminos de `cargarTurnosGuardiaDePacientes` llegan mezclados, así que el orden se
      // rehace acá: primero la más próxima, que es lo que se quiere ver de un vistazo.
      .sort((a, b) => `${a.fecha} ${a.hora_inicio}`.localeCompare(`${b.fecha} ${b.hora_inicio}`))
      .slice(0, TOPE_TURNOS_GUARDIA);

    // A quiénes atiende cada turno de guardia. Sólo se ponen los nombres de este Cliente: si un turno
    // cubre además a alguien de otra casa, esa persona no es asunto de la Ficha del cliente.
    const porTurnoGuardia = await cargarPacientesDeTurnosGuardia(activas.map((g) => g.id));
    const filas = conPacientes(activas, porTurnoGuardia, nombresDe(pacientes)).map((g) => ({
      ...g,
      asistente_nombre: g.asistentes?.nombre || '—',
      situacion: situacionDeTurnoGuardia(g, ctx),
      tono: tonoDeTurnoGuardia(g, ctx),
    }));

    return { filas, tope: filas.length === TOPE_TURNOS_GUARDIA };
  }, [pacientes, umbrales]);

  const { datos, estado, error, recargar } = useSeccion(cargar);

  return (
    <TarjetaDeSeccion
      titulo={t.clientes.turnos_guardia_activos}
      aviso={datos.tope && con(t.clientes.turnos_guardia_tope, { n: TOPE_TURNOS_GUARDIA })}
    >
    <EstadoLista
      estado={estado}
      error={error}
      vacio={estado === 'listo' && datos.filas.length === 0}
      recargar={recargar}
    >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.clientes.turnos_guardia_col_fecha}</th>
              <th>{t.clientes.turnos_guardia_col_horario}</th>
              <th>{t.clientes.turnos_guardia_col_paciente}</th>
              <th>{t.clientes.turnos_guardia_col_asistente}</th>
              <th>{t.clientes.turnos_guardia_col_situacion}</th>
            </tr>
          </thead>
          <tbody>
            {datos.filas.map((g) => (
              <tr key={g.id}>
                <td>{fechaVisible(g.fecha, locale)}</td>
                <td>
                  {g.hora_inicio} – {g.hora_fin}
                </td>
                <td>{textoDePacientes(g.pacientes_nombres, t.turnos_guardia.pacientes_y_mas)}</td>
                <td>{g.asistente_nombre}</td>
                <td>
                  <span className={claseBadgeTono(g.tono)}>{t.turnos_guardia.situacion[g.situacion]}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
    </EstadoLista>
    </TarjetaDeSeccion>
  );
}

/* Los reportes de los Pacientes del Cliente.
   ==========================================================================

   Es la consulta de la pantalla de Reportes acotada a estos Pacientes y sin rango de fechas:
   acá lo que se busca es el historial, no un período. Los rangos de referencia de signos
   vitales se piden igual que allá, porque "fuera de rango" depende de cuál es el rango normal
   de esa persona y no de un número general. */
export function ReportesDelCliente({ pacientes }) {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();

  const cargar = useCallback(async () => {
    const ids = idsDe(pacientes);
    if (ids.length === 0) return { filas: [], tope: false };

    const [{ data, error: errorReportes }, { data: rangosData }] = await Promise.all([
      informacionDeSalud
        .from('reportes')
        .select(
          'id, created_at, paciente_id, estado_animo, signos_vitales, incidentes, confirmado_asistente, turnos_guardia(fecha, asistentes(nombre))',
        )
        .in('paciente_id', ids)
        .order('created_at', { ascending: false })
        .limit(TOPE_REPORTES),
      informacionDeSalud
        .from('rangos_referencia_vitales')
        .select('signo, paciente_id, valor_min, valor_max, unidad')
        .eq('prestadora_id', prestadoraId),
    ]);

    if (errorReportes) throw errorReportes;

    const buscador = armarBuscadorDeRangos(rangosData);
    const nombres = nombresDe(pacientes);
    const filas = (data ?? []).map((r) => ({
      ...r,
      paciente_nombre: nombres[r.paciente_id] || '—',
      asistente_nombre: r.turnos_guardia?.asistentes?.nombre || '—',
      // La fecha del reporte es la de su turno de guardia. Si el reporte no cuelga de ninguna, se cae al
      // día en que se escribió, que es lo único que se sabe.
      fecha: r.turnos_guardia?.fecha ?? r.created_at,
      fuera_de_rango: tieneSignoFueraDeRango(r.signos_vitales, r.paciente_id, buscador),
    }));

    return { filas, tope: filas.length === TOPE_REPORTES };
  }, [pacientes, prestadoraId]);

  const { datos, estado, error, recargar } = useSeccion(cargar);

  return (
    <TarjetaDeSeccion
      titulo={t.clientes.historial_reportes}
      aviso={datos.tope && con(t.clientes.reportes_tope, { n: TOPE_REPORTES })}
    >
    <EstadoLista
      estado={estado}
      error={error}
      vacio={estado === 'listo' && datos.filas.length === 0}
      recargar={recargar}
      mensajeVacio={t.clientes.reportes_vacio}
    >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.reportes.col_fecha}</th>
              <th>{t.reportes.col_paciente}</th>
              <th>{t.reportes.col_asistente}</th>
              <th>{t.reportes.col_animo}</th>
              <th>{t.reportes.col_senales}</th>
            </tr>
          </thead>
          <tbody>
            {datos.filas.map((r) => (
              <tr key={r.id}>
                <td>{fechaVisible(r.fecha, locale)}</td>
                <td>{r.paciente_nombre}</td>
                <td>{r.asistente_nombre}</td>
                <td>{r.estado_animo ? t.reportes[`animo_${r.estado_animo}`] : '—'}</td>
                <td>
                  {r.incidentes && <span className="badge badge-critico">{t.reportes.senal_incidente}</span>}
                  {r.fuera_de_rango && <span className="badge badge-atencion">{t.reportes.senal_fuera_rango}</span>}
                  {!r.confirmado_asistente && <span className="badge badge-neutro">{t.reportes.senal_sin_confirmar}</span>}
                  {!r.incidentes && !r.fuera_de_rango && r.confirmado_asistente && t.reportes.sin_novedades}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
    </EstadoLista>
    </TarjetaDeSeccion>
  );
}

/* Las alertas todavía abiertas de los Pacientes del Cliente.
   ==========================================================================

   Es la consulta de la pantalla de Alertas con el filtro de "pendientes" puesto y acotada a
   estos Pacientes. Acá no hay tope: esconder una alerta sin resolver es justamente lo que no
   puede pasar. Y se ordenan por fecha y no por gravedad, para no escribir por segunda vez el
   orden de gravedad que ya vive en la pantalla de Alertas; el color de cada nivel sale del
   mismo lugar de siempre. */
export function AlertasDelCliente({ pacientes }) {
  const { t, locale } = useLocale();

  const cargar = useCallback(async () => {
    const ids = idsDe(pacientes);
    if (ids.length === 0) return { filas: [], tope: false };

    const { data, error: errorAlertas } = await soloSinResolver(
      informacionDeSalud
        .from('alertas')
        .select('id, created_at, nivel, descripcion, paciente_id'),
    )
      .in('paciente_id', ids)
      .order('created_at', { ascending: false });

    if (errorAlertas) throw errorAlertas;

    const nombres = nombresDe(pacientes);
    return {
      filas: (data ?? []).map((a) => ({ ...a, paciente_nombre: nombres[a.paciente_id] || '—' })),
      tope: false,
    };
  }, [pacientes]);

  const { datos, estado, error, recargar } = useSeccion(cargar);

  return (
    <TarjetaDeSeccion titulo={t.clientes.alertas_activas}>
    <EstadoLista
      estado={estado}
      error={error}
      vacio={estado === 'listo' && datos.filas.length === 0}
      recargar={recargar}
    >
      <table className="panel-tabla">
        <thead>
          <tr>
            <th>{t.alertas.col_fecha}</th>
            <th>{t.alertas.col_paciente}</th>
            <th>{t.alertas.col_nivel}</th>
            <th>{t.alertas.col_descripcion}</th>
          </tr>
        </thead>
        <tbody>
          {datos.filas.map((a) => (
            <tr key={a.id}>
              <td>{fechaVisible(a.created_at, locale)}</td>
              <td>{a.paciente_nombre}</td>
              <td>
                <span className={claseBadge(a.nivel)}>{traducirValor(t.alertas, `nivel_${a.nivel}`)}</span>
              </td>
              <td>{a.descripcion || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </EstadoLista>
    </TarjetaDeSeccion>
  );
}
