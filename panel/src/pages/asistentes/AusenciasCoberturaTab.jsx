import { useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useEmpresa } from '../../context/EmpresaContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { supabase } from '../../lib/supabaseClient';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { generarConstanciaAusencia, descargarPDF } from '../../lib/constanciaDeAusencia';
import { prepararMembrete } from '../../lib/membrete';
import { ElegirAsistente } from '../../components/turnos_guardia/ElegirAsistente';
import { turnosGuardiaAfectados, turnosGuardiaSinCubrir, sumarLasYaCubiertas } from '../../lib/turnosGuardiaAfectados';
import { FRANCO, SUSPENSION_POR_DOCUMENTOS, VACACIONES, todaviaNoVolvio } from '../../lib/ausenciaQueTapa';
import { diasComputados } from '../../lib/diasDeAusencia';
import { mensajeDeError } from '../../lib/errores';
import { con } from '../../lib/textos';
import { fechaVisible as fechaDeLaBase } from '../../lib/fechaVisible';
import { llamadorDe } from '../../lib/apiPanel';
import { useMotivosSustitucionTurnoGuardia } from '../../hooks/useMotivosSustitucionTurnoGuardia';
import { nombreMotivoSustitucion, valorGuardado } from '../../lib/motivoDeSustitucion';
import { useMotivosViaticoTurnoGuardia } from '../../hooks/useMotivosViaticoTurnoGuardia';
import { useFrasesDelSistema } from '../../hooks/useFrasesDelSistema';
import { useCatalogo } from '../../hooks/useCatalogo';
import { useMonedaActual } from '../../hooks/useMonedaActual';
import { nombreDeLaMoneda } from '../../lib/nombreDeLaMoneda';
import { clavesDeLasFrases, nombreMotivoViatico } from '../../lib/motivoDeViatico';
import {
  monedasParaElegir,
  primerViaticoConAviso,
  revisarViaticos,
  viaticoNuevo,
  viaticosParaEnviar,
} from '../../lib/viaticosDeLaCobertura';
import { hoyISO, momentoDelCampo, momentoParaElCampo, sumarDias } from '../../lib/horarios';
import '../../styles/molde-paginas.css';
import './renglonDelAsistente.css';

const TIPOS =['enfermedad_inculpable', 'accidente_inculpable', VACACIONES, FRANCO, 'otra_licencia', 'ausencia_no_justificada'];

// Cómo se llama quien cubre, según la ausencia: la programada, un suplente; el franco, el franquero;
// la imprevista, un reemplazo.
const QUIEN_CUBRE = { [VACACIONES]: 'asignar_suplente', otra_licencia: 'asignar_suplente', [FRANCO]: 'asignar_franquero' };

// El momento de ahora con la forma que pide una caja de fecha y hora (`2026-09-16T14:30`), en el
// reloj de la Prestadora. Es lo que viene puesto en «cuándo avisó»: el caso corriente es que la
// Coordinadora cargue la ausencia al enterarse, y el que avisó antes se corrige hacia atrás.
function ahoraLocal() {
  return momentoParaElCampo(new Date());
}

// De lo que escribió la Coordinadora al momento exacto que se guarda. Vacío devuelve `null`, y
// entonces la base pone el momento de la carga: una ausencia sin este dato se trata como urgente,
// que es el error barato.
function momentoGuardado(texto) {
  const momento = momentoDelCampo(texto);
  return momento ? momento.toISOString() : null;
}
const llamarApiAusencias = llamadorDe('/ausencias');

// Los turnos de guardia de una persona que caen en una ausencia. La suspensión por documentos no
// tiene fecha de fin, y alcanza a todos los que vengan.
function consultaDeTurnosGuardia(asistenteId, ausencia) {
  const consulta = supabase
    .from('turnos_guardia')
    .select('id, fecha, estado')
    .eq('asistente_id', asistenteId)
    .gte('fecha', ausencia.fecha_inicio);
  return ausencia.fecha_fin ? consulta.lte('fecha', ausencia.fecha_fin) : consulta;
}

export function AusenciasCoberturaTab({ asistente }) {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const { empresa } = useEmpresa();
  const [ausencias, setAusencias] = useState([]);
  const [coberturas, setCoberturas] = useState({});
  // Los turnos sin cubrir de las ausencias cargadas antes de que se guardara esa lista. Se averiguan
  // al abrir la pestaña sólo para ordenar a quién proponer, y no se escriben: eso lo hace
  // `afectadasDe` al asignar el sustituto.
  const [sinCubrirAveriguados, setSinCubrirAveriguados] = useState({});
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const [nueva, setNueva] = useState({ tipo: 'enfermedad_inculpable', fecha_inicio: '', fecha_fin: '', observaciones: '', avisada_en: ahoraLocal() });
  const [coberturaForm, setCoberturaForm] = useState({});
  const [fechaForm, setFechaForm] = useState({});
  const [cambiosDeFecha, setCambiosDeFecha] = useState({});
  const [turnosGuardiaCubiertos, setTurnosGuardiaCubiertos] = useState({});
  const [turnosGuardiaFijos, setTurnosGuardiaFijos] = useState([]);
  const [subiendoCertificado, setSubiendoCertificado] = useState(null);
  const [armandoConstancia, setArmandoConstancia] = useState(null);
  const [errorCertificado, setErrorCertificado] = useState(null);
  const {
    filas: motivosSustitucion,
    estado: estadoMotivos,
    error: errorMotivos,
  } = useMotivosSustitucionTurnoGuardia(prestadoraId);

  // Los viáticos de la cobertura: el motivo sale del catálogo de la Prestadora, con los de fábrica
  // nombrados por las frases del sistema; la moneda viene puesta en la de la Prestadora.
  const monedaDeLaPrestadora = useMonedaActual();
  const {
    filas: motivosViatico,
    estado: estadoMotivosViatico,
    error: errorMotivosViatico,
  } = useMotivosViaticoTurnoGuardia(prestadoraId);
  const { frases: frasesViatico, error: errorFrasesViatico } = useFrasesDelSistema(clavesDeLasFrases(motivosViatico), locale);
  const { filas: filasDeMonedas, error: errorMonedas } = useCatalogo('monedas_por_pais', {
    columnas: 'moneda',
    orden: 'moneda',
  });
  // Por ausencia: si ya se apretó «Guardar cobertura», para mostrar los avisos de los viáticos.
  const [viaticosIntentados, setViaticosIntentados] = useState({});

  function viaticosDe(ausenciaId) {
    return coberturaForm[ausenciaId]?.viaticos ?? [];
  }

  function cambiarViaticos(ausenciaId, cambiar) {
    setCoberturaForm((prev) => ({
      ...prev,
      [ausenciaId]: { ...prev[ausenciaId], viaticos: cambiar(prev[ausenciaId]?.viaticos ?? []) },
    }));
  }

  function agregarViatico(ausenciaId) {
    cambiarViaticos(ausenciaId, (renglones) => [...renglones, viaticoNuevo(monedaDeLaPrestadora)]);
  }

  function quitarViatico(ausenciaId, indice) {
    cambiarViaticos(ausenciaId, (renglones) => renglones.filter((_, i) => i !== indice));
  }

  function escribirViatico(ausenciaId, indice, campo, valor) {
    cambiarViaticos(ausenciaId, (renglones) => renglones.map((r, i) => (i === indice ? { ...r, [campo]: valor } : r)));
  }

  // La fila del catálogo que está elegida en el formulario de una ausencia. Se busca por lo que se
  // guarda —la clave o el nombre—, que es lo mismo que viaja al backend, y sirve para saber si esa
  // causa obliga a explicar.
  function motivoElegido(ausenciaId) {
    const valor = coberturaForm[ausenciaId]?.motivo;
    if (!valor) return null;
    return motivosSustitucion.find((m) => valorGuardado(m) === valor) ?? null;
  }

  async function recargar() {
    if (!prestadoraId) return;
    setEstado('cargando');
    // Quién puede cubrir cada ausencia lo trae `ElegirAsistente`, ordenado por quién está libre.
    const [
      { data: dataAusencias, error: errorAusencias },
      { data: dataSeries, error: errorSeries },
    ] = await Promise.all([
      supabase.from('ausencias').select('*').eq('asistente_id', asistente.id).order('fecha_inicio', { ascending: false }),
      // Los turnos fijos de esta persona, para elegir cuál se cubre.
      supabase.from('series_turnos_guardia').select('id, dias_semana, hora_inicio, hora_fin').eq('asistente_id', asistente.id),
    ]);
    if (errorAusencias || errorSeries) {
      setError(mensajeDeError(errorAusencias ?? errorSeries, t));
      setEstado('error');
      return;
    }
    // Qué turnos de esas ausencias ya tienen sustituto. Se trae junto con las ausencias y no al
    // apretar el botón: la tarjeta tiene que poder decir cuántas faltan antes de que nadie toque
    // nada. Si esta consulta falla, la pestaña entra en error en vez de dibujar cero cubiertas,
    // que llevaría a asignar de nuevo lo que ya está asignado.
    const lista = dataAusencias ?? [];
    const porAusencia = {};
    const cambiosPorAusencia = {};
    const turnosGuardiaPorAusencia = {};
    if (lista.length > 0) {
      const ids = lista.map((a) => a.id);
      const [
        { data: dataCobertura, error: errorCobertura },
        { data: dataCambios, error: errorCambios },
        { data: dataTurnosGuardia, error: errorTurnosGuardia },
      ] = await Promise.all([
        supabase.from('turnos_guardia_cobertura').select('id, ausencia_id, turno_guardia_original_id').in('ausencia_id', ids),
        supabase.from('ausencias_cambios_de_fecha').select('id, ausencia_id, fecha_anterior, fecha_nueva, cambiado_at')
          .in('ausencia_id', ids).order('cambiado_at'),
        supabase.from('coberturas_de_ausencia')
          .select('id, ausencia_id, aceptada_at, objetada_at, asistentes(nombre), series_turnos_guardia(dias_semana, hora_inicio, hora_fin)')
          .in('ausencia_id', ids).order('created_at'),
      ]);
      const errorLectura = errorCobertura ?? errorCambios ?? errorTurnosGuardia;
      if (errorLectura) {
        setError(mensajeDeError(errorLectura, t));
        setEstado('error');
        return;
      }
      for (const cobertura of dataCobertura ?? []) {
        (porAusencia[cobertura.ausencia_id] ??= []).push(cobertura);
      }
      for (const cambio of dataCambios ?? []) {
        (cambiosPorAusencia[cambio.ausencia_id] ??= []).push(cambio);
      }
      for (const turno_guardia of dataTurnosGuardia ?? []) {
        (turnosGuardiaPorAusencia[turno_guardia.ausencia_id] ??= []).push(turno_guardia);
      }
    }

    setAusencias(lista);
    setCoberturas(porAusencia);
    setCambiosDeFecha(cambiosPorAusencia);
    setTurnosGuardiaCubiertos(turnosGuardiaPorAusencia);
    setTurnosGuardiaFijos(dataSeries ?? []);
    setSinCubrirAveriguados(await averiguarSinCubrir(lista, porAusencia));
    setEstado('listo');
  }

  // Para las ausencias sin la lista guardada de turnos afectados: cuáles quedan sin cubrir, con la
  // misma cuenta que hace `turnosGuardiaDeLaAusencia`. Si la consulta falla, esa ausencia queda sin
  // dato y la lista de sustitutos sale por nombre, sin orden por disponibilidad.
  async function averiguarSinCubrir(lista, porAusencia) {
    const viejas = lista.filter((a) => !Array.isArray(a.turnos_guardia_afectados) && a.fecha_inicio);
    const pares = await Promise.all(
      viejas.map(async (a) => {
        const { data, error: errorTurnosGuardia } = await consultaDeTurnosGuardia(asistente.id, a);
        if (errorTurnosGuardia) return null;
        const afectadas = sumarLasYaCubiertas(turnosGuardiaAfectados(data ?? [], a), porAusencia[a.id]);
        return [a.id, turnosGuardiaSinCubrir(afectadas, porAusencia[a.id])];
      })
    );
    return Object.fromEntries(pares.filter(Boolean));
  }

  useEffect(() => { recargar(); }, [asistente.id, prestadoraId]);

  // Qué turnos de guardia deja sin Asistente esta ausencia. Se pregunta al guardarla y queda escrito en la
  // ausencia: lo que hay que cubrir son turnos, no un rango de fechas, y sin esta lista la
  // cobertura quedaba colgada de la ausencia sin decir de qué día. Cuál cuenta lo decide
  // `turnosGuardiaAfectados`, y acá sólo se traen las de esta persona desde el primer día.
  //
  // La fecha de fin es siempre la prevista, y se vuelve a calcular cada vez que se la cambia o se
  // registra la vuelta.
  //
  // Y lo ya cubierto se suma aparte, porque la consulta no lo encuentra: un turno cubierto pasó a
  // nombre de quien lo hace, así que dejó de ser de esta persona. Por qué eso importa lo explica
  // `sumarLasYaCubiertas`, que es donde vive la regla.
  async function turnosGuardiaDeLaAusencia(ausencia) {
    const { data, error: errorTurnosGuardia } = await consultaDeTurnosGuardia(asistente.id, ausencia);
    if (errorTurnosGuardia) throw errorTurnosGuardia;

    return sumarLasYaCubiertas(turnosGuardiaAfectados(data ?? [], ausencia), coberturas[ausencia.id]);
  }

  // Los turnos de guardia que esta ausencia dejó descubiertas. Las cargadas antes de que esto se escribiera
  // tienen la columna vacía, y ahí se averigua ahora y se guarda: son ausencias reales, con turnos
  // reales sin cubrir, y dejarlas sin poder asignar un sustituto sería castigarlas por haber sido
  // cargadas primero.
  async function afectadasDe(ausencia) {
    if (Array.isArray(ausencia.turnos_guardia_afectados)) return ausencia.turnos_guardia_afectados;
    // La suspensión no tiene fin: cada día se generan turnos nuevos, y una lista guardada quedaría vieja.
    if (ausencia.tipo === SUSPENSION_POR_DOCUMENTOS) return [];
    const afectadas = await turnosGuardiaDeLaAusencia(ausencia);
    const { error: errorUpdate } = await supabase
      .from('ausencias')
      .update({ turnos_guardia_afectados: afectadas })
      .eq('id', ausencia.id);
    if (errorUpdate) throw errorUpdate;
    return afectadas;
  }

  async function registrarAusencia() {
    if (!nueva.fecha_inicio || !nueva.fecha_fin) return;
    setGuardando(true);
    setError(null);

    let afectadas;
    try {
      afectadas = await turnosGuardiaDeLaAusencia(nueva);
    } catch {
      // Sin saber qué turnos quedan descubiertos la ausencia no se guarda. Guardarla igual la
      // dejaría con la lista vacía, que se lee como «no afectó a ninguno» y no como «no se pudo
      // averiguar»: nadie iría a buscar una cobertura que la pantalla dice que no hace falta.
      setGuardando(false);
      setError(t.comun.error_generico);
      return;
    }

    const { error: errorInsert } = await supabase.from('ausencias').insert({
      prestadora_id: prestadoraId,
      asistente_id: asistente.id,
      tipo: nueva.tipo,
      fecha_inicio: nueva.fecha_inicio,
      fecha_fin: nueva.fecha_fin,
      observaciones: nueva.observaciones || null,
      avisada_en: momentoGuardado(nueva.avisada_en),
      turnos_guardia_afectados: afectadas,
      dias_computados: diasComputados(nueva),
    });
    setGuardando(false);
    if (errorInsert) {
      setError(t.comun.error_generico);
      return;
    }
    setNueva({ tipo: 'enfermedad_inculpable', fecha_inicio: '', fecha_fin: '', observaciones: '', avisada_en: ahoraLocal() });
    recargar();
  }

  // Mover el fin de la ausencia: una fecha prevista nueva, o la vuelta. La vuelta deja el último
  // día de ausencia en el anterior. Cada cambio de la fecha prevista lo anota la base en el
  // historial; acá se rehacen los dos números que dependen de ella —los días computados, que
  // imprime la constancia, y los turnos que quedaron sin Asistente— y se guardan junto con la
  // fecha, de una sola vez. La cobertura por turno fijo la corre sola el backend.
  async function moverElFin(ausencia, { fechaFin, fechaVuelta = null }) {
    if (!fechaFin || fechaFin < ausencia.fecha_inicio) return;
    setGuardando(true);
    setError(null);

    const movida = { ...ausencia, fecha_fin: fechaFin };
    let afectadas;
    try {
      afectadas = await turnosGuardiaDeLaAusencia(movida);
    } catch {
      setGuardando(false);
      setError(t.comun.error_generico);
      return;
    }

    const cambios = { fecha_fin: fechaFin, turnos_guardia_afectados: afectadas, dias_computados: diasComputados(movida) };
    if (fechaVuelta) cambios.fecha_vuelta_real = fechaVuelta;
    const { error: errorUpdate } = await supabase.from('ausencias').update(cambios).eq('id', ausencia.id);
    setGuardando(false);
    if (errorUpdate) {
      setError(mensajeDeError(errorUpdate, t));
      return;
    }
    setFechaForm((prev) => ({ ...prev, [ausencia.id]: {} }));
    recargar();
  }

  function cambiarFechaPrevista(ausencia) {
    return moverElFin(ausencia, { fechaFin: fechaForm[ausencia.id]?.prevista });
  }

  function registrarVuelta(ausencia) {
    const vuelta = fechaForm[ausencia.id]?.vuelta;
    if (!vuelta || vuelta <= ausencia.fecha_inicio) return;
    return moverElFin(ausencia, { fechaFin: sumarDias(vuelta, -1), fechaVuelta: vuelta });
  }

  // Un turno fijo se describe por sus días y su horario: «Lunes, Miércoles 08:00–20:00». Sin turno
  // fijo, la cobertura es de los turnos sueltos del ausente.
  function nombreDelTurnoGuardia(serie) {
    if (!serie) return t.asistentes.ausencias.otros_turnos_guardia;
    const dias = (serie.dias_semana ?? []).map((d) => t.turnos_guardia.nuevo_turno_guardia.dias[d] ?? d).join(', ');
    return `${dias} ${serie.hora_inicio?.slice(0, 5) ?? ''}–${serie.hora_fin?.slice(0, 5) ?? ''}`;
  }

  // Objetada, esperando que el sustituto conteste, o aceptada.
  function textoDeLaCobertura(cobertura) {
    const ta = t.asistentes.ausencias;
    if (cobertura.objetada_at) return ta.turno_guardia_objetado;
    if (!cobertura.aceptada_at) return ta.turno_guardia_sin_responder;
    return ta.turno_guardia_cubierto_por;
  }

  const fechaVisible = (fecha) => fechaDeLaBase(fecha, locale);

  async function descargarConstancia(ausencia) {
    setArmandoConstancia(ausencia.id);
    try {
      const membrete = await prepararMembrete();
      const doc = generarConstanciaAusencia({
        asistente, ausencia, tipoLabel: t.asistentes.ausencias[`tipo_${ausencia.tipo}`], nombreEmpresa: empresa?.nombre ?? '', membrete,
      });
      descargarPDF(doc, `constancia-ausencia-${asistente.nombre}-${ausencia.fecha_inicio}.pdf`);
    } finally {
      setArmandoConstancia(null);
    }
  }

  async function subirCertificado(ausenciaId, archivo) {
    if (!archivo) return;
    setSubiendoCertificado(ausenciaId);
    setErrorCertificado(null);
    try {
      const formData = new FormData();
      formData.append('archivo', archivo);
      await llamarApiAusencias(`/${ausenciaId}/certificado`, { method: 'POST', body: formData });
      await recargar();
    } catch {
      setErrorCertificado(t.asistentes.ausencias.certificado_invalido);
    } finally {
      setSubiendoCertificado(null);
    }
  }

  async function verCertificado(ausenciaId) {
    try {
      const { url } = await llamarApiAusencias(`/${ausenciaId}/certificado-url`);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setErrorCertificado(mensajeDeError(err, t));
    }
  }

  // La cobertura se pide al backend por turno fijo, para toda la ausencia: el sustituto hace ese
  // turno hasta la vuelta, y si la fecha prevista se corre la cobertura la sigue sola
  // (`backend/src/utils/coberturaDeAusencia.js`). Sin turno elegido van todos los turnos fijos del
  // ausente, y los turnos de guardia sueltos se cubren una por una. Un turno que ya tiene sustituto no se
  // vuelve a cubrir: apretar dos veces no duplica nada.
  //
  // El reemplazo queda esperando que el sustituto lo acepte, una sola vez para todos sus días. Los
  // turnos pasan a su nombre al aceptar, y ahí avisa el backend.
  //
  // Un turno de guardia sola, fuera de esto, se sigue cubriendo desde el turno de guardia mismo.
  const refsAdvertencias = useRef({});
  async function asignarCobertura(ausencia) {
    const formulario = coberturaForm[ausencia.id] ?? {};
    const sustitutoId = formulario.asistente_sustituto_id;
    if (!sustitutoId) return;
    const renglones = formulario.viaticos ?? [];
    setViaticosIntentados((prev) => ({ ...prev, [ausencia.id]: true }));
    const primero = primerViaticoConAviso(revisarViaticos(renglones));
    if (primero) {
      document.getElementById(`field-viatico-${ausencia.id}-${primero.indice}-${primero.casillero}`)?.focus();
      return;
    }
    const advertencias = refsAdvertencias.current[ausencia.id]?.(sustitutoId) ?? [];
    setGuardando(true);
    setError(null);

    try {
      // Las ausencias cargadas antes de que existiera la lista de turnos afectados la calculan
      // ahora, para que la tarjeta pueda decir cuántos faltan.
      await afectadasDe(ausencia);
      await llamarApiAusencias(`/${ausencia.id}/cobertura`, {
        method: 'POST',
        body: JSON.stringify({
          asistente_sustituto_id: sustitutoId,
          serie_id: formulario.serie_id || null,
          motivo: formulario.motivo || null,
          motivo_detalle: formulario.motivo_detalle || null,
          viaticos: viaticosParaEnviar(renglones),
          advertencias,
        }),
      });
    } catch (err) {
      setGuardando(false);
      setError(mensajeDeError(err, t));
      return;
    }
    setGuardando(false);

    setCoberturaForm((prev) => ({ ...prev, [ausencia.id]: {} }));
    setViaticosIntentados((prev) => ({ ...prev, [ausencia.id]: false }));
    recargar();
  }

  // La lista de viáticos de una ausencia: cero o varios renglones con motivo, importe y moneda.
  // Los avisos aparecen al apretar «Guardar cobertura» y se van en cuanto el dato se completa.
  function renderViaticos(ausenciaId) {
    const v = t.asistentes.ausencias;
    const renglones = viaticosDe(ausenciaId);
    const avisos = viaticosIntentados[ausenciaId] ? revisarViaticos(renglones) : [];
    const TEXTO_DEL_AVISO = {
      falta_el_dato: t.formularios.falta_un_dato_obligatorio,
      importe_no_valido: v.viatico_importe_no_valido,
    };
    const avisoDe = (indice, casillero) => TEXTO_DEL_AVISO[avisos[indice]?.[casillero]];
    const monedas = monedasParaElegir(filasDeMonedas, monedaDeLaPrestadora, ...renglones.map((r) => r.moneda));
    return (
      <div className="molde-pila">
        <b>{v.viaticos}</b>
        {estadoMotivosViatico === 'vacio' && <Alert variant="info">{v.viatico_sin_motivos}</Alert>}
        {errorMotivosViatico && <Alert variant="error">{errorMotivosViatico}</Alert>}
        {errorFrasesViatico && <Alert variant="error">{errorFrasesViatico}</Alert>}
        {errorMonedas && <Alert variant="error">{errorMonedas}</Alert>}
        {renglones.map((renglon, indice) => (
          // El renglón no tiene identificador propio: se agrega y se quita por su lugar en la lista.
          <div key={indice} className="molde-formgrid">
            <FormField
              label={v.viatico_motivo}
              name={`viatico-${ausenciaId}-${indice}-motivo`}
              type="select"
              required
              value={renglon.motivo}
              onChange={(e) => escribirViatico(ausenciaId, indice, 'motivo', e.target.value)}
              error={avisoDe(indice, 'motivo')}
              disabled={guardando}
            >
              <option value="">{t.turnos_guardia.nuevo_turno_guardia.elegir}</option>
              {motivosViatico.map((m) => (
                <option key={m.id} value={valorGuardado(m)}>{nombreMotivoViatico(m, frasesViatico)}</option>
              ))}
            </FormField>
            <FormField
              label={v.viatico_importe}
              name={`viatico-${ausenciaId}-${indice}-importe`}
              type="number"
              min="0"
              step="any"
              required
              value={renglon.importe}
              onChange={(e) => escribirViatico(ausenciaId, indice, 'importe', e.target.value)}
              error={avisoDe(indice, 'importe')}
              disabled={guardando}
            />
            <FormField
              label={v.viatico_moneda}
              name={`viatico-${ausenciaId}-${indice}-moneda`}
              type="select"
              value={renglon.moneda}
              onChange={(e) => escribirViatico(ausenciaId, indice, 'moneda', e.target.value)}
              disabled={guardando}
            >
              {!renglon.moneda && <option value="">—</option>}
              {monedas.map((codigo) => (
                <option key={codigo} value={codigo}>{nombreDeLaMoneda(codigo, locale)}</option>
              ))}
            </FormField>
            <div className="molde-acciones">
              <Button variant="secondary" onClick={() => quitarViatico(ausenciaId, indice)} disabled={guardando}>
                {v.viatico_quitar}
              </Button>
            </div>
          </div>
        ))}
        <div className="molde-acciones">
          <Button
            variant="secondary"
            onClick={() => agregarViatico(ausenciaId)}
            disabled={guardando || estadoMotivosViatico !== 'listo'}
          >
            {v.viatico_agregar}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="molde-pila">
      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.asistentes.ausencias.titulo}</h2>
        </div>
        {error && <Alert variant="error">{error}</Alert>}
        {errorCertificado && <Alert variant="error">{errorCertificado}</Alert>}

        <EstadoLista estado={estado} error={error} vacio={estado === 'listo' && ausencias.length === 0} recargar={recargar}>
          <div>
          {ausencias.map((a) => {
            // Cuántos turnos faltan cubrir. Con la lista todavía sin calcular —las ausencias
            // cargadas antes de que esto existiera— no se sabe, y entonces el sustituto se ofrece
            // igual: la cuenta se hace al asignarlo.
            const afectadas = Array.isArray(a.turnos_guardia_afectados) ? a.turnos_guardia_afectados : null;
            const esSuspension = a.tipo === SUSPENSION_POR_DOCUMENTOS;
            const sinCubrir = esSuspension
              ? (a.fecha_vuelta_real ? [] : sinCubrirAveriguados[a.id] ?? null)
              : afectadas === null ? null : turnosGuardiaSinCubrir(afectadas, coberturas[a.id]);
            return (
            <div key={a.id} className="panel-fila-alerta">
              <div className="renglon-del-asistente">
                <b>
                  {esSuspension && !turnosGuardiaCubiertos[a.id]?.some((c) => c.aceptada_at && !c.objetada_at)
                    ? t.asistentes.ausencias.suspension_sin_reemplazo
                    : t.asistentes.ausencias[`tipo_${a.tipo}`]} — {a.fecha_fin
                    ? fechaVisible(a.fecha_inicio)
                    : con(t.asistentes.ausencias.suspension_desde, { fecha: fechaVisible(a.fecha_inicio) })}
                  {!a.fecha_fin ? null : a.fecha_vuelta_real
                    ? ` · ${con(todaviaNoVolvio(a) ? t.asistentes.ausencias.vuelve_el : t.asistentes.ausencias.volvio_el, { fecha: fechaVisible(a.fecha_vuelta_real) })}`
                    : ` → ${fechaVisible(a.fecha_fin)} (${t.asistentes.ausencias.prevista})`}
                </b>
                {a.dias_computados !== null && a.dias_computados !== undefined && (
                  <span className="panel-mini">{a.dias_computados === 1 ? t.asistentes.ausencias.dias_computados_uno : con(t.asistentes.ausencias.dias_computados, { n: a.dias_computados })}</span>
                )}
                {a.observaciones && <span className="panel-mini">{a.observaciones}</span>}

                {/* Pasada la fecha prevista sin vuelta registrada, la cobertura sigue y el sistema
                    pregunta hasta que alguien la anote. */}
                {!esSuspension && !a.fecha_vuelta_real && a.fecha_fin < hoyISO() && (
                  <Alert variant="warning">{t.asistentes.ausencias.vuelta_sin_confirmar}</Alert>
                )}

                {/* Mientras no volvió, se puede correr la fecha prevista o anotar la vuelta. */}
                {!esSuspension && todaviaNoVolvio(a) && (
                  <div className="molde-formgrid">
                    <div>
                      <FormField
                        label={t.asistentes.ausencias.nueva_fecha_prevista}
                        name={`prevista-${a.id}`}
                        type="date"
                        value={fechaForm[a.id]?.prevista || ''}
                        onChange={(e) => setFechaForm((prev) => ({ ...prev, [a.id]: { ...prev[a.id], prevista: e.target.value } }))}
                      />
                      <Button variant="secondary" onClick={() => cambiarFechaPrevista(a)} disabled={guardando || !fechaForm[a.id]?.prevista}>
                        {t.asistentes.ausencias.cambiar_fecha_prevista}
                      </Button>
                    </div>
                    <div>
                      <FormField
                        label={t.asistentes.ausencias.fecha_vuelta}
                        name={`vuelta-${a.id}`}
                        type="date"
                        value={fechaForm[a.id]?.vuelta || ''}
                        onChange={(e) => setFechaForm((prev) => ({ ...prev, [a.id]: { ...prev[a.id], vuelta: e.target.value } }))}
                      />
                      <Button variant="secondary" onClick={() => registrarVuelta(a)} disabled={guardando || !fechaForm[a.id]?.vuelta}>
                        {t.asistentes.ausencias.registrar_vuelta}
                      </Button>
                    </div>
                  </div>
                )}

                {cambiosDeFecha[a.id]?.length > 0 && (
                  <div className="panel-historial-fechas">
                    <b>{t.asistentes.ausencias.historial_fechas}</b>
                    {cambiosDeFecha[a.id].map((c) => (
                      <span key={c.id} className="panel-mini">
                        {con(t.asistentes.ausencias.cambio_de_fecha, {
                          antes: fechaVisible(c.fecha_anterior),
                          despues: fechaVisible(c.fecha_nueva),
                          cuando: fechaVisible(c.cambiado_at),
                        })}
                      </span>
                    ))}
                  </div>
                )}

                {turnosGuardiaCubiertos[a.id]?.length > 0 && (
                  <div className="panel-turnos-guardia-cubiertos">
                    {turnosGuardiaCubiertos[a.id].map((c) => (
                      <span key={c.id} className="panel-mini">
                        {con(textoDeLaCobertura(c), {
                          turno_guardia: nombreDelTurnoGuardia(c.series_turnos_guardia),
                          nombre: c.asistentes?.nombre ?? '',
                        })}
                      </span>
                    ))}
                  </div>
                )}

                {!esSuspension && <div className="molde-formgrid">
                  <div className="molde-campo">
                    <b>{t.asistentes.ausencias.certificado_medico}</b>
                    <span className="panel-mini">
                      {a.certificado_url ? t.asistentes.ausencias.certificado_cargado : t.asistentes.ausencias.sin_certificado}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png"
                      aria-label={t.asistentes.ausencias.certificado_medico}
                      disabled={subiendoCertificado === a.id}
                      onChange={(e) => subirCertificado(a.id, e.target.files?.[0])}
                    />
                    {subiendoCertificado === a.id && <span className="panel-mini">{t.asistentes.ausencias.subiendo_certificado}</span>}
                  </div>
                </div>}
                {!esSuspension && <div className="molde-acciones">
                  <Button variant="secondary" onClick={() => descargarConstancia(a)} disabled={armandoConstancia === a.id}>
                    {t.asistentes.ausencias.descargar_constancia}
                  </Button>
                  {a.certificado_url && (
                    <Button variant="secondary" onClick={() => verCertificado(a.id)}>
                      {t.asistentes.ausencias.ver_certificado}
                    </Button>
                  )}
                </div>}

                {/* Sin turnos que cubrir no se pide ningún sustituto: no habría dónde ponerlo. */}
                {(sinCubrir === null || sinCubrir.length > 0) && (
                  <>
                    {/* Por qué la hace otro. La lista sale del catálogo de la Prestadora: si se quedó
                        sin ninguna encendida no hay nada que elegir, y se lo dice, porque un
                        desplegable vacío no explica nada. */}
                    {estadoMotivos === 'vacio' && (
                      <Alert variant="info">{t.asistentes.ausencias.sustitucion_sin_motivos}</Alert>
                    )}
                    {errorMotivos && <Alert variant="error">{errorMotivos}</Alert>}
                    <div className="molde-formgrid">
                      {turnosGuardiaFijos.length > 0 && (
                        <FormField
                          label={t.asistentes.ausencias.turno_guardia_fijo}
                          name={`turno_guardia-${a.id}`}
                          type="select"
                          value={coberturaForm[a.id]?.serie_id || ''}
                          onChange={(e) => setCoberturaForm((prev) => ({ ...prev, [a.id]: { ...prev[a.id], serie_id: e.target.value } }))}
                        >
                          <option value="">{t.asistentes.ausencias.todos_los_turnos_guardia}</option>
                          {turnosGuardiaFijos.map((s) => (
                            <option key={s.id} value={s.id}>{nombreDelTurnoGuardia(s)}</option>
                          ))}
                        </FormField>
                      )}
                      {/* Primero quien está libre en los turnos que faltan cubrir —los del turno
                          fijo elegido, si se eligió uno—; las advertencias van al lado del nombre. */}
                      <div className="molde-ancho">
                        <ElegirAsistente
                          idsHuecos={sinCubrir ?? sinCubrirAveriguados[a.id] ?? []}
                          serieId={coberturaForm[a.id]?.serie_id || null}
                          exigeLugar={false}
                          refAdvertencias={(advertenciasDe) => { refsAdvertencias.current[a.id] = advertenciasDe; }}
                          excluir={[asistente.id]}
                          label={t.asistentes.ausencias[QUIEN_CUBRE[a.tipo] ?? 'asignar_reemplazo']}
                          name={`sustituto-${a.id}`}
                          value={coberturaForm[a.id]?.asistente_sustituto_id || ''}
                          onChange={(id) => setCoberturaForm((prev) => ({ ...prev, [a.id]: { ...prev[a.id], asistente_sustituto_id: id } }))}
                          disabled={guardando}
                        />
                      </div>
                      <FormField
                        label={t.asistentes.ausencias.sustitucion_motivo}
                        name={`motivo-sustitucion-${a.id}`}
                        type="select"
                        value={coberturaForm[a.id]?.motivo || ''}
                        onChange={(e) => setCoberturaForm((prev) => ({ ...prev, [a.id]: { ...prev[a.id], motivo: e.target.value } }))}
                        disabled={estadoMotivos !== 'listo'}
                      >
                        <option value="">{t.turnos_guardia.nuevo_turno_guardia.elegir}</option>
                        {motivosSustitucion.map((m) => (
                          <option key={m.id} value={valorGuardado(m)}>
                            {nombreMotivoSustitucion(m, t)}
                          </option>
                        ))}
                      </FormField>
                      {motivoElegido(a.id)?.pide_detalle && (
                        <div className="molde-ancho">
                          <FormField
                            label={t.asistentes.ausencias.sustitucion_motivo_detalle}
                            name={`motivo-detalle-${a.id}`}
                            type="textarea"
                            value={coberturaForm[a.id]?.motivo_detalle || ''}
                            onChange={(e) => setCoberturaForm((prev) => ({ ...prev, [a.id]: { ...prev[a.id], motivo_detalle: e.target.value } }))}
                          />
                        </div>
                      )}
                    </div>
                    {renderViaticos(a.id)}
                    <div className="molde-acciones">
                      <Button variant="secondary" onClick={() => asignarCobertura(a)} disabled={guardando}>
                        {t.asistentes.ausencias.guardar_cobertura}
                      </Button>
                    </div>
                  </>
                )}
              </div>
            </div>
            );
          })}
          </div>
        </EstadoLista>
      </section>

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.asistentes.ausencias.registrar_nueva}</h2>
        </div>
        <div className="molde-formgrid">
          <FormField label={t.asistentes.ausencias.tipo} name="tipo" type="select" value={nueva.tipo} onChange={(e) => setNueva((f) => ({ ...f, tipo: e.target.value }))}>
            {TIPOS.map((tipo) => <option key={tipo} value={tipo}>{t.asistentes.ausencias[`tipo_${tipo}`]}</option>)}
          </FormField>
          <FormField
            label={t.asistentes.ausencias.avisada_en}
            name="avisada_en"
            type="datetime-local"
            value={nueva.avisada_en}
            onChange={(e) => setNueva((f) => ({ ...f, avisada_en: e.target.value }))}
          />
          <FormField label={t.asistentes.ausencias.fecha_inicio} name="fecha_inicio" type="date" value={nueva.fecha_inicio} onChange={(e) => setNueva((f) => ({ ...f, fecha_inicio: e.target.value }))} required />
          <FormField label={t.asistentes.ausencias.fecha_fin} name="fecha_fin" type="date" value={nueva.fecha_fin} onChange={(e) => setNueva((f) => ({ ...f, fecha_fin: e.target.value }))} required />
          <div className="molde-ancho">
            <FormField label={t.comun.nota_interna} name="observaciones" type="textarea" value={nueva.observaciones} onChange={(e) => setNueva((f) => ({ ...f, observaciones: e.target.value }))} />
          </div>
        </div>
        <div className="molde-acciones">
          <Button onClick={registrarAusencia} disabled={guardando || !nueva.fecha_inicio || !nueva.fecha_fin}>
            {guardando ? t.comun.guardando : t.asistentes.ausencias.registrar_nueva}
          </Button>
        </div>
      </section>
    </div>
  );
}
