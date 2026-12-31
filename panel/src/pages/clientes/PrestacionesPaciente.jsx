import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { usePermisos } from '../../context/PermisosContext';
import { esAdminOSuperior } from '../../lib/roles';
import { supabase } from '../../lib/supabaseClient';
import { TONO, claseBadge, claseBadgeTono } from '../../lib/tonos';
import { Button } from '../../components/ui/Button';
import { propsDelRenglonQueActua } from '../../lib/filaQueAbre';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { mensajeDeError } from '../../lib/errores';
import { fechaVisible } from '../../lib/fechaVisible';
import { CronogramaDeGuardias } from './CronogramaDeGuardias';
import { AlcanceDeLaPrestacion } from './AlcanceDeLaPrestacion';
import { ListasDelAlcance } from '../../components/ui/ListasDelAlcance';
import { alcanceParaCargar, columnasDelAlcance, faltaQueIncluye } from '../../lib/alcanceDeLaPrestacion';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { hoyISO } from '../../lib/horarios';
import { situacion } from '../../lib/vigenciaPrestacion';
import { servicioSirveParaCliente } from '../../lib/serviciosDelPaciente';
import { FORMAS_DE_PRECIO_POSIBLES, condicionDe } from '../../lib/condicionesDelCliente';
import {
  SENTIDOS_DEL_AJUSTE_POSIBLES,
  TIPOS_DE_AJUSTE_POSIBLES,
  calcularPrecioFinal,
  columnasDelPrecio,
  esSinPrecio,
  faltantesDelPrecio,
  cambioDePrecioValido,
  idsReemplazados,
} from '../../lib/precioDeLaPrestacion';
import '../../styles/molde-paginas.css';
import '../tarjetas.css';

// Las situaciones en las que una Prestación sigue en pie: puede cambiar de precio desde una fecha
// y armar su cronograma de guardias.
const SIGUE_EN_PIE = ['corriendo', 'por_empezar'];

// Cómo se muestra un tipo de servicio de la lista: el tipo y la modalidad. Es el mismo texto que
// guarda una Prestación con precio de lista.
const nombreDelTipo = (fila) => [fila.tipo_servicio, fila.modalidad].filter(Boolean).join(' — ');

// Un importe escrito que no sirve: negativo o que no es número. Vacío es «falta», no «mal».
const importeMalEscrito = (valor) => valor !== '' && !(Number(valor) >= 0);

// El orden de los casilleros en el formulario, para saltar al primero que falte.
const ORDEN_DE_LOS_CASILLEROS = [
  'servicio_id',
  'forma_de_precio',
  'precio_lista_id',
  'tipo_servicio',
  'precio_escrito',
  'tipo_de_ajuste',
  'valor_del_ajuste',
  'precio_turno_guardia_adicional',
  'precio_hora_adicional',
  'alcance_incluye',
  'vigente_desde',
  'vigente_hasta',
];

export function PrestacionesPaciente({ paciente, onClose }) {
  const modal = useModalAccesible(onClose);
  const { t, locale } = useLocale();
  const { usuario } = useAuth();
  const { puede, cargado } = usePermisos();
  const prestadoraId = usePrestadoraActual();
  // El precio lo ven y lo cargan la administración y quien gestiona la facturación de los
  // Clientes. La Coordinadora carga la Prestación sin precio y arma su cronograma. La base aplica
  // el mismo corte: sin el permiso, lee la vista sin importes y sólo puede guardar sin precio.
  const esAdmin = esAdminOSuperior(usuario?.rol);
  const veLosPrecios = esAdmin || puede('ver_facturacion_cliente');
  const permisosListos = esAdmin || cargado;
  // Los tipos de servicio que rigen, sin precio: entre ésos elige quien carga sin ver los precios.
  const [tiposQueRigen, setTiposQueRigen] = useState([]);
  const [listaPrecios, setListaPrecios] = useState([]);
  const [prestaciones, setPrestaciones] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  // Todos los Servicios vigentes que alcanza esta sesión. Cuáles de ellos le sirven a este
  // Paciente lo decide `servicioSirveParaCliente`, que es la regla de la base y no una escrita
  // acá. La lista entera se guarda igual porque también sirve para nombrar los ya cerrados.
  const [serviciosDelCliente, setServiciosDelCliente] = useState([]);
  const [cierres, setCierres] = useState([]);

  // La forma de precio que ofrece de entrada el formulario: la que eligió la Prestadora, o la de
  // fábrica. Quien carga puede usar la otra en cada Prestación.
  const [reglaDeLaPrestadora, setReglaDeLaPrestadora] = useState(null);
  const formaDeEntrada = condicionDe('forma_de_precio', reglaDeLaPrestadora, null);

  const [mostrandoForm, setMostrandoForm] = useState(false);
  // La Prestación cuyo precio se cambia, o null si se carga una nueva.
  const [reemplazaA, setReemplazaA] = useState(null);
  // La Prestación sin precio a la que se le pone el precio, o null.
  const [ponerPrecioA, setPonerPrecioA] = useState(null);
  const [servicioId, setServicioId] = useState('');
  const [forma, setForma] = useState('');
  const [precioListaId, setPrecioListaId] = useState('');
  const [sentidoDelAjuste, setSentidoDelAjuste] = useState('');
  const [tipoServicioEscrito, setTipoServicioEscrito] = useState('');
  const [precioEscrito, setPrecioEscrito] = useState('');
  // Los precios pactados del turno de guardia y de la hora adicionales. Vacíos, la factura cobra el
  // adicional al precio proporcional del pactado.
  const [precioTurnoGuardiaAdicional, setPrecioTurnoGuardiaAdicional] = useState('');
  const [precioHoraAdicional, setPrecioHoraAdicional] = useState('');
  const [cantidadTurnosGuardia, setCantidadTurnosGuardia] = useState('');
  const [feriados, setFeriados] = useState(false);
  const [viajes, setViajes] = useState(false);
  const [hospitalizacion, setHospitalizacion] = useState(false);
  const [tipoDescuento, setTipoDescuento] = useState('');
  const [valorDescuento, setValorDescuento] = useState('');
  const [alcance, setAlcance] = useState(() => alcanceParaCargar(null));
  const [nota, setNota] = useState('');
  // Lo pactado casi siempre arranca el día en que se carga, así que la fecha viene puesta; y
  // casi nunca tiene fecha de fin acordada de antemano, así que ésa viene vacía y quiere decir
  // que sigue hasta que se la dé de baja.
  const [vigenteDesde, setVigenteDesde] = useState(() => hoyISO());
  const [vigenteHasta, setVigenteHasta] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [errorForm, setErrorForm] = useState(null);
  // Los avisos al pie de cada casillero aparecen recién al apretar Guardar.
  const [intentoGuardar, setIntentoGuardar] = useState(false);

  // La Prestación cuyo cronograma de guardias está abierto, o null.
  const [cronogramaDe, setCronogramaDe] = useState(null);

  // La Prestación cuyo alcance está abierto, o null.
  const [prestacionDelAlcance, setPrestacionDelAlcance] = useState(null);

  const [marcandoRevisado, setMarcandoRevisado] = useState(null);
  const [errorRevision, setErrorRevision] = useState(null);

  const [asistentesAviso, setAsistentesAviso] = useState([]);
  const [marcandoAvisoId, setMarcandoAvisoId] = useState(null);

  const recargar = useCallback(async () => {
    if (!prestadoraId || !permisosListos) return;
    setEstado('cargando');
    setError(null);

    const vacio = Promise.resolve({ data: [], error: null });
    const [listaResp, prestacionesResp, cierresResp, serviciosResp, reglaResp, tiposResp] = await Promise.all([
      // El precio que rige hoy, uno por tipo: la promoción vigente si la hay, y si no el de siempre.
      veLosPrecios
        ? supabase.rpc('precios_de_lista_que_rigen', { p_fecha: hoyISO() }).order('tipo_servicio')
        : vacio,
      supabase
        .from(veLosPrecios ? 'prestaciones' : 'prestaciones_sin_importes')
        .select('*')
        .eq('paciente_id', paciente.id)
        .order('created_at', { ascending: false }),
      supabase.from('cierres_servicio_paciente').select('id, servicio_id').eq('paciente_id', paciente.id),
      // Los Servicios vigentes de la Prestadora. Cuáles de ellos sirven para este Paciente lo
      // decide abajo la misma regla que aplica la base, y no una consulta escrita a medida acá.
      supabase
        .from('servicios')
        .select('id, etiqueta, cliente_id')
        .eq('prestadora_id', prestadoraId)
        .eq('estado', 'vigente')
        .order('etiqueta'),
      // Los valores de fábrica de la Prestadora. La protección por fila sólo se los abre a la
      // administración: para la coordinación llega vacío y rige el de fábrica del producto. Por
      // eso un error acá no frena la pantalla: sólo cambia qué forma viene elegida de entrada.
      veLosPrecios
        ? supabase
            .from('configuracion_facturacion_clientes')
            .select('regla')
            .eq('prestadora_id', prestadoraId)
            .maybeSingle()
        : Promise.resolve({ data: null, error: null }),
      veLosPrecios ? vacio : supabase.rpc('tipos_de_servicio_que_rigen'),
    ]);

    const falla =
      listaResp.error || prestacionesResp.error || cierresResp.error || serviciosResp.error || tiposResp.error;
    if (falla) {
      setError(mensajeDeError(falla, t));
      setEstado('error');
      return;
    }

    setListaPrecios(listaResp.data ?? []);
    setTiposQueRigen(tiposResp.data ?? []);
    setPrestaciones(prestacionesResp.data ?? []);
    setCierres(cierresResp.data ?? []);
    setServiciosDelCliente(serviciosResp.data ?? []);
    setReglaDeLaPrestadora(reglaResp.error ? null : reglaResp.data?.regla ?? null);

    const idsCierre = (cierresResp.data ?? []).map((c) => c.id);
    if (idsCierre.length > 0) {
      const { data: asistentesAvisoData, error: errorAvisos } = await supabase
        .from('cierre_servicio_asistentes')
        .select('*, asistentes(nombre)')
        .in('cierre_id', idsCierre);
      if (!errorAvisos) setAsistentesAviso(asistentesAvisoData ?? []);
    } else {
      setAsistentesAviso([]);
    }

    setEstado('listo');
  }, [paciente.id, prestadoraId, permisosListos, veLosPrecios, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  const precioSeleccionado = useMemo(
    () => listaPrecios.find((p) => String(p.id) === String(precioListaId)),
    [listaPrecios, precioListaId]
  );

  // Lo cargado, en la forma que piden las funciones del precio.
  const datosDelPrecio = {
    forma,
    renglon: precioSeleccionado,
    sentido: sentidoDelAjuste,
    tipo: tipoDescuento,
    valor: valorDescuento,
    tipoServicio: tipoServicioEscrito,
    precioEscrito,
  };

  const precioFinalCalculado = calcularPrecioFinal({
    forma,
    precioLista: precioSeleccionado?.precio,
    sentido: sentidoDelAjuste,
    tipo: tipoDescuento,
    valor: valorDescuento,
    precioEscrito,
  });

  const reemplazadas = useMemo(() => idsReemplazados(prestaciones), [prestaciones]);

  const sigueEnPie = (p) => SIGUE_EN_PIE.includes(situacion(p)) && !reemplazadas.has(p.id) && Boolean(p.servicio_id);
  const sePuedeCambiarElPrecio = (p) => veLosPrecios && !esSinPrecio(p.forma_de_precio) && sigueEnPie(p);
  const sePuedePonerElPrecio = (p) => veLosPrecios && esSinPrecio(p.forma_de_precio) && !reemplazadas.has(p.id);

  // El aviso de cada casillero, por nombre. Se calcula siempre y se muestra sólo después de
  // apretar Guardar: así desaparece en cuanto el dato se completa.
  const avisos = {};
  if (!servicioId) avisos.servicio_id = t.formularios.falta_un_dato_obligatorio;
  if (veLosPrecios) {
    // Quien ve los precios guarda siempre con precio: la forma vacía es de quien no los ve.
    if (esSinPrecio(forma)) avisos.forma_de_precio = t.formularios.falta_un_dato_obligatorio;
    for (const campo of faltantesDelPrecio(datosDelPrecio)) {
      const escrito = campo === 'precio_escrito' ? precioEscrito : campo === 'valor_del_ajuste' ? valorDescuento : '';
      avisos[campo] = importeMalEscrito(escrito) ? t.prestaciones.precio_invalido : t.formularios.falta_un_dato_obligatorio;
    }
    if (importeMalEscrito(precioTurnoGuardiaAdicional)) avisos.precio_turno_guardia_adicional = t.prestaciones.precio_invalido;
    if (importeMalEscrito(precioHoraAdicional)) avisos.precio_hora_adicional = t.prestaciones.precio_invalido;
  } else if (!tipoServicioEscrito) {
    avisos.tipo_servicio = t.formularios.falta_un_dato_obligatorio;
  }
  // Toda Prestación nueva dice qué incluye. El cambio de precio de una que se cargó sin alcance se
  // guarda igual.
  if (!reemplazaA && !ponerPrecioA && faltaQueIncluye(alcance)) {
    avisos.alcance_incluye = t.formularios.falta_un_dato_obligatorio;
  }
  // Al poner el precio no se tocan las fechas: siguen las de la Prestación.
  if (!ponerPrecioA) {
    if (!vigenteDesde) avisos.vigente_desde = t.formularios.falta_un_dato_obligatorio;
    else if (reemplazaA && !cambioDePrecioValido(reemplazaA, vigenteDesde, reemplazadas)) {
      avisos.vigente_desde = t.prestaciones.cambio_fuera_de_vigencia;
    }
    // La base rechaza un período dado vuelta, pero el mensaje que devolvería habla de una
    // restricción y de una columna. Acá se avisa antes y con palabras de quien está cargando.
    if (vigenteHasta && vigenteDesde && vigenteHasta < vigenteDesde) avisos.vigente_hasta = t.prestaciones.vigencia_al_reves;
  }

  const avisoDe = (campo) => (intentoGuardar ? avisos[campo] : undefined);

  // Un mismo Cliente puede tener varios Servicios abiertos a la vez. Se ofrecen los que la base
  // acepta para este Paciente, menos los que ya se cerraron para él: ésos no se ofrecen ni para
  // colgarles una Prestación nueva ni para volver a cerrarlos.
  const serviciosAbiertos = useMemo(() => {
    const cerrados = new Set(cierres.map((c) => c.servicio_id).filter(Boolean));
    return serviciosDelCliente.filter(
      (s) => !cerrados.has(s.id) && servicioSirveParaCliente(s, paciente.cliente_id),
    );
  }, [serviciosDelCliente, cierres, paciente.cliente_id]);

  // Cuando hay uno solo no se hace elegir; cuando hay varios, la elección es de quien carga.
  useEffect(() => {
    if (reemplazaA || ponerPrecioA) return;
    const unico = serviciosAbiertos.length === 1 ? serviciosAbiertos[0].id : '';
    setServicioId((actual) => (serviciosAbiertos.some((s) => s.id === actual) ? actual : unico));
  }, [serviciosAbiertos, reemplazaA, ponerPrecioA]);

  function abrirNueva() {
    limpiarForm();
    setForma(veLosPrecios ? formaDeEntrada : '');
    setMostrandoForm(true);
  }

  // Poner el precio a una Prestación que se cargó sin él. Se completa la misma fila: no hay una
  // anterior que reemplazar, porque hasta ahora no había precio pactado.
  function abrirPonerPrecio(prestacion) {
    limpiarForm();
    setPonerPrecioA(prestacion);
    setServicioId(prestacion.servicio_id ?? '');
    setForma(formaDeEntrada);
    setTipoServicioEscrito(prestacion.tipo_servicio || '');
    setMostrandoForm(true);
  }

  // Cambiar el precio desde una fecha: el formulario viene con lo pactado en la anterior, y lo
  // que se guarda es otra Prestación que la reemplaza. La anterior no se pisa: la base la cierra
  // el día antes del arranque de la nueva.
  function abrirCambioDePrecio(anterior) {
    limpiarForm();
    const c = anterior.configuracion ?? {};
    const formaAnterior = anterior.forma_de_precio || (anterior.precio_lista_id ? 'lista' : 'directo');
    setReemplazaA(anterior);
    setServicioId(anterior.servicio_id);
    setForma(formaAnterior);
    if (formaAnterior === 'lista') {
      // El renglón de antes si sigue rigiendo, o la promoción que hoy rige en su lugar.
      const previo = String(anterior.precio_lista_id);
      const queRige = listaPrecios.find(
        (r) => String(r.id) === previo || String(r.promocion_de) === previo
      );
      setPrecioListaId(queRige ? String(queRige.id) : '');
      setSentidoDelAjuste(anterior.sentido_del_ajuste || '');
      setTipoDescuento(anterior.tipo_descuento || '');
      setValorDescuento(anterior.valor_descuento ?? '');
    } else {
      setTipoServicioEscrito(anterior.tipo_servicio || '');
    }
    setCantidadTurnosGuardia(c.cantidad_turnos_guardia ?? '');
    setFeriados(Boolean(c.feriados));
    setViajes(Boolean(c.viajes));
    setHospitalizacion(Boolean(c.hospitalizacion));
    setAlcance(alcanceParaCargar(anterior));
    setNota(anterior.nota ?? '');
    setPrecioTurnoGuardiaAdicional(anterior.precio_turno_guardia_adicional ?? '');
    setPrecioHoraAdicional(anterior.precio_hora_adicional ?? '');
    const hoy = hoyISO();
    setVigenteDesde(hoy > anterior.vigente_desde ? hoy : '');
    setVigenteHasta(anterior.vigente_hasta ?? '');
    setMostrandoForm(true);
  }

  function cerrarForm() {
    setMostrandoForm(false);
    limpiarForm();
  }

  function limpiarForm() {
    setPrestacionDelAlcance(null);
    setAlcance(alcanceParaCargar(null));
    setReemplazaA(null);
    setPonerPrecioA(null);
    setForma('');
    setPrecioListaId('');
    setSentidoDelAjuste('');
    setTipoServicioEscrito('');
    setPrecioEscrito('');
    setPrecioTurnoGuardiaAdicional('');
    setPrecioHoraAdicional('');
    setCantidadTurnosGuardia('');
    setFeriados(false);
    setViajes(false);
    setHospitalizacion(false);
    setTipoDescuento('');
    setValorDescuento('');
    setNota('');
    setVigenteDesde(hoyISO());
    setVigenteHasta('');
    setErrorForm(null);
    setIntentoGuardar(false);
  }

  async function handleGuardarPrestacion() {
    setIntentoGuardar(true);
    const primero = ORDEN_DE_LOS_CASILLEROS.find((campo) => avisos[campo]);
    if (primero) {
      document.getElementById(`field-${primero}`)?.focus();
      return;
    }

    const columnas = columnasDelPrecio(veLosPrecios ? datosDelPrecio : { forma: '' });
    if (!columnas) return;
    const adicionales = veLosPrecios
      ? {
          precio_turno_guardia_adicional: precioTurnoGuardiaAdicional === '' ? null : Number(precioTurnoGuardiaAdicional),
          precio_hora_adicional: precioHoraAdicional === '' ? null : Number(precioHoraAdicional),
        }
      : { precio_turno_guardia_adicional: null, precio_hora_adicional: null };

    setGuardando(true);
    setErrorForm(null);

    if (ponerPrecioA) {
      // Sólo si sigue sin precio: si otra persona se lo puso mientras tanto, no se pisa.
      const { data: puestas, error: errorUpdate } = await supabase
        .from('prestaciones')
        .update({ ...columnas, ...adicionales })
        .eq('id', ponerPrecioA.id)
        .is('forma_de_precio', null)
        .select('id');
      setGuardando(false);
      if (errorUpdate || (puestas ?? []).length === 0) {
        setErrorForm(errorUpdate ? mensajeDeError(errorUpdate, t) : t.comun.error_generico);
        return;
      }
      cerrarForm();
      recargar();
      return;
    }

    // Sin el permiso, la Prestación va sin precio: la forma vacía se manda escrita, porque la base
    // pone una de fábrica si no viene. Y sin `.select()`: quien no ve los precios no puede leer
    // la fila de la tabla que acaba de guardar.
    const { error: errorInsert } = await supabase.from('prestaciones').insert({
      prestadora_id: prestadoraId,
      // De qué Servicio es lo que se pacta, y a quién se le presta. Las dos cosas: el precio y
      // el calendario son del Servicio, y el Paciente sigue siendo quien lo recibe.
      servicio_id: servicioId,
      paciente_id: paciente.id,
      ...columnas,
      ...(veLosPrecios ? {} : { tipo_servicio: tipoServicioEscrito }),
      configuracion: {
        cantidad_turnos_guardia: cantidadTurnosGuardia,
        feriados,
        viajes,
        hospitalizacion,
      },
      nota,
      ...columnasDelAlcance(alcance),
      ...adicionales,
      estado: 'vigente',
      vigente_desde: vigenteDesde,
      vigente_hasta: vigenteHasta || null,
      // Si es un cambio de precio, a cuál reemplaza. La base cierra esa el día antes, en la misma
      // operación: si no se puede, no se guarda ninguna de las dos.
      prestacion_anterior_id: reemplazaA?.id ?? null,
    });

    if (errorInsert) {
      setErrorForm(mensajeDeError(errorInsert, t));
      setGuardando(false);
      return;
    }

    setGuardando(false);
    cerrarForm();
    // Con un cambio de precio, el cronograma abierto puede ser el de la Prestación reemplazada.
    setCronogramaDe(null);
    recargar();
  }

  async function handleMarcarRevisado(prestacionId) {
    setMarcandoRevisado(prestacionId);
    setErrorRevision(null);
    const { error: errorUpdate } = await supabase.from('prestaciones').update({ requiere_revision: false }).eq('id', prestacionId);
    setMarcandoRevisado(null);
    if (errorUpdate) {
      setErrorRevision(t.comun.error_generico);
      return;
    }
    recargar();
  }

  async function handleMarcarAvisadoVerbalmente(id) {
    setMarcandoAvisoId(id);
    await supabase
      .from('cierre_servicio_asistentes')
      .update({ avisado_verbalmente_at: new Date().toISOString(), avisado_verbalmente_por: usuario.id })
      .eq('id', id);
    setMarcandoAvisoId(null);
    recargar();
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.prestaciones.titulo} — {paciente.nombre}</h2>

        {estado === 'cargando' && <p className="estado-cargando">{t.comun.cargando}</p>}
        {estado === 'error' && <Alert variant="error">{error || t.comun.error_generico}</Alert>}

        {estado === 'listo' && (
          <div className="molde-pila">
            <section className="panel-tarjeta tarjeta-desplazable">
              <div className="panel-tarjeta-titulo">
                <h2>{t.prestaciones.vigentes_titulo}</h2>
                <div className="molde-acciones">
                  {!mostrandoForm && (
                    <Button variant="secondary" onClick={abrirNueva}>{t.prestaciones.nueva_prestacion}</Button>
                  )}
                </div>
              </div>
              {errorRevision && <Alert variant="error">{errorRevision}</Alert>}
              {prestaciones.length === 0 ? (
                <p className="molde-vacio">{t.prestaciones.sin_prestaciones}</p>
              ) : (
                <table className="panel-tabla">
                  <thead>
                    <tr>
                      <th>{t.prestaciones.col_tipo_servicio}</th>
                      {veLosPrecios && <th>{t.prestaciones.col_precio_final}</th>}
                      <th>{t.prestaciones.col_vigencia}</th>
                      <th>{t.prestaciones.col_situacion}</th>
                      {veLosPrecios && <th>{t.prestaciones.col_revision}</th>}
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {prestaciones.map((p) => (
                      <tr key={p.id}>
                        <td><b>{p.tipo_servicio}</b></td>
                        {veLosPrecios && (
                          <td>
                            {esSinPrecio(p.forma_de_precio) ? (
                              <span className={claseBadgeTono(TONO.ATENCION)}>{t.prestaciones.sin_precio}</span>
                            ) : (
                              p.precio_final
                            )}
                          </td>
                        )}
                        <td>
                          {fechaVisible(p.vigente_desde, locale)} →{' '}
                          {p.vigente_hasta ? fechaVisible(p.vigente_hasta, locale) : <span className="panel-dato-vacio">{t.prestaciones.vigencia_sin_fin}</span>}
                        </td>
                        <td>
                          <span className={claseBadge(situacion(p))}>
                            {t.prestaciones[`situacion_${situacion(p)}`]}
                          </span>
                        </td>
                        {veLosPrecios && (
                          <td>
                            {p.requiere_revision ? (
                              <span className={claseBadgeTono(TONO.ATENCION)}>{t.prestaciones.a_revisar}</span>
                            ) : (
                              <span className={claseBadgeTono(TONO.EXITO)}>{t.prestaciones.al_dia}</span>
                            )}
                          </td>
                        )}
                        <td>
                          <div className="molde-acciones">
                            {veLosPrecios && p.requiere_revision && (
                              <Button variant="secondary" onClick={() => handleMarcarRevisado(p.id)} disabled={marcandoRevisado === p.id}>
                                {t.prestaciones.marcar_revisado}
                              </Button>
                            )}
                            {!mostrandoForm && sePuedeCambiarElPrecio(p) && (
                              <Button variant="secondary" onClick={() => abrirCambioDePrecio(p)}>
                                {t.prestaciones.cambiar_precio}
                              </Button>
                            )}
                            {!mostrandoForm && sePuedePonerElPrecio(p) && (
                              <Button variant="secondary" onClick={() => abrirPonerPrecio(p)}>
                                {t.prestaciones.poner_precio}
                              </Button>
                            )}
                            {!mostrandoForm && prestacionDelAlcance?.id !== p.id && (
                              <Button variant="secondary" onClick={() => setPrestacionDelAlcance(p)}>
                                {t.prestaciones.alcance.titulo}
                              </Button>
                            )}
                            {sigueEnPie(p) && cronogramaDe?.id !== p.id && (
                              <Button variant="secondary" onClick={() => setCronogramaDe(p)}>
                                {t.prestaciones.cronograma.titulo}
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {prestacionDelAlcance && (
              <AlcanceDeLaPrestacion
                key={prestacionDelAlcance.id}
                prestacion={prestacionDelAlcance}
                editable={veLosPrecios && sigueEnPie(prestacionDelAlcance)}
                onCerrar={() => setPrestacionDelAlcance(null)}
                onGuardado={() => {
                  setPrestacionDelAlcance(null);
                  recargar();
                }}
              />
            )}

            {cronogramaDe && (
              <CronogramaDeGuardias
                key={cronogramaDe.id}
                prestacion={cronogramaDe}
                prestadoraId={prestadoraId}
                onCerrar={() => setCronogramaDe(null)}
              />
            )}

            {mostrandoForm && (
              <section className="panel-tarjeta">
                <div className="panel-tarjeta-titulo">
                  <h2>
                    {reemplazaA
                      ? t.prestaciones.cambio_de_precio_titulo
                      : ponerPrecioA
                        ? `${t.prestaciones.poner_precio} — ${ponerPrecioA.tipo_servicio}`
                        : t.prestaciones.nueva_prestacion}
                  </h2>
                </div>
                {errorForm && <Alert variant="error">{errorForm}</Alert>}
                {!reemplazaA && !ponerPrecioA && serviciosAbiertos.length === 0 && <Alert variant="info">{t.prestaciones.sin_servicio_abierto}</Alert>}

                <div className="molde-formgrid">
                  <FormField
                    label={t.prestaciones.servicio}
                    name="servicio_id"
                    type="select"
                    value={servicioId}
                    onChange={(e) => setServicioId(e.target.value)}
                    disabled={Boolean(reemplazaA || ponerPrecioA)}
                    error={avisoDe('servicio_id')}
                    required
                  >
                    <option value="">—</option>
                    {(reemplazaA || ponerPrecioA
                      ? serviciosDelCliente.filter((s) => s.id === (reemplazaA || ponerPrecioA).servicio_id)
                      : serviciosAbiertos
                    ).map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.etiqueta}
                      </option>
                    ))}
                  </FormField>

                  {!veLosPrecios && (
                    <FormField
                      label={t.prestaciones.col_tipo_servicio}
                      name="tipo_servicio"
                      type="select"
                      value={tipoServicioEscrito}
                      onChange={(e) => setTipoServicioEscrito(e.target.value)}
                      error={avisoDe('tipo_servicio')}
                      required
                    >
                      <option value="">—</option>
                      {tiposQueRigen.map((fila) => (
                        <option key={nombreDelTipo(fila)} value={nombreDelTipo(fila)}>
                          {nombreDelTipo(fila)}
                        </option>
                      ))}
                    </FormField>
                  )}

                  {veLosPrecios && (
                    <FormField
                      label={t.prestaciones.forma_de_precio}
                      name="forma_de_precio"
                      type="select"
                      value={forma}
                      onChange={(e) => setForma(e.target.value)}
                      error={avisoDe('forma_de_precio')}
                      required
                    >
                      {FORMAS_DE_PRECIO_POSIBLES.map((f) => (
                        <option key={f} value={f}>
                          {t.prestaciones[`forma_de_precio_${f}`]}
                        </option>
                      ))}
                    </FormField>
                  )}

                  {veLosPrecios && forma === 'lista' && (
                    <>
                      <FormField
                        label={t.prestaciones.col_tipo_servicio}
                        name="precio_lista_id"
                        type="select"
                        value={precioListaId}
                        onChange={(e) => setPrecioListaId(e.target.value)}
                        error={avisoDe('precio_lista_id')}
                        required
                      >
                        <option value="">—</option>
                        {listaPrecios.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.tipo_servicio} — {p.modalidad} ({p.precio})
                          </option>
                        ))}
                      </FormField>

                      <FormField
                        label={t.prestaciones.ajuste}
                        name="sentido_del_ajuste"
                        type="select"
                        value={sentidoDelAjuste}
                        onChange={(e) => setSentidoDelAjuste(e.target.value)}
                      >
                        <option value="">{t.prestaciones.sin_ajuste}</option>
                        {SENTIDOS_DEL_AJUSTE_POSIBLES.map((sentido) => (
                          <option key={sentido} value={sentido}>
                            {t.prestaciones[`ajuste_${sentido}`]}
                          </option>
                        ))}
                      </FormField>

                      {sentidoDelAjuste && (
                        <>
                          <FormField
                            label={t.prestaciones.tipo_de_ajuste}
                            name="tipo_de_ajuste"
                            type="select"
                            value={tipoDescuento}
                            onChange={(e) => setTipoDescuento(e.target.value)}
                            error={avisoDe('tipo_de_ajuste')}
                            required
                          >
                            <option value="">—</option>
                            {TIPOS_DE_AJUSTE_POSIBLES.map((tipo) => (
                              <option key={tipo} value={tipo}>
                                {t.prestaciones[`descuento_${tipo}`]}
                              </option>
                            ))}
                          </FormField>
                          <FormField
                            label={t.prestaciones.valor_del_ajuste}
                            name="valor_del_ajuste"
                            type="number"
                            min="0"
                            step="0.01"
                            value={valorDescuento}
                            onChange={(e) => setValorDescuento(e.target.value)}
                            error={avisoDe('valor_del_ajuste')}
                            required
                          />
                        </>
                      )}
                    </>
                  )}

                  {veLosPrecios && forma === 'directo' && (
                    <>
                      <FormField
                        label={t.prestaciones.col_tipo_servicio}
                        name="tipo_servicio"
                        value={tipoServicioEscrito}
                        onChange={(e) => setTipoServicioEscrito(e.target.value)}
                        error={avisoDe('tipo_servicio')}
                        required
                      />
                      <FormField
                        label={t.prestaciones.precio_escrito}
                        name="precio_escrito"
                        type="number"
                        min="0"
                        step="0.01"
                        value={precioEscrito}
                        onChange={(e) => setPrecioEscrito(e.target.value)}
                        error={avisoDe('precio_escrito')}
                        required
                      />
                    </>
                  )}

                  {!ponerPrecioA && (
                    <>
                      <FormField
                        label={t.prestaciones.cantidad_turnos_guardia}
                        name="cantidad_turnos_guardia"
                        type="number"
                        value={cantidadTurnosGuardia}
                        onChange={(e) => setCantidadTurnosGuardia(e.target.value)}
                      />
                      <div className="molde-ancho">
                        <FormField label={t.prestaciones.feriados} name="feriados" type="checkbox" checked={feriados} onChange={(e) => setFeriados(e.target.checked)} />
                        <FormField label={t.prestaciones.viajes} name="viajes" type="checkbox" checked={viajes} onChange={(e) => setViajes(e.target.checked)} />
                        <FormField label={t.prestaciones.hospitalizacion} name="hospitalizacion" type="checkbox" checked={hospitalizacion} onChange={(e) => setHospitalizacion(e.target.checked)} />
                      </div>
                    </>
                  )}

                  {veLosPrecios && (
                    <>
                      <FormField
                        label={t.prestaciones.precio_turno_guardia_adicional}
                        name="precio_turno_guardia_adicional"
                        type="number"
                        min="0"
                        step="0.01"
                        value={precioTurnoGuardiaAdicional}
                        onChange={(e) => setPrecioTurnoGuardiaAdicional(e.target.value)}
                        error={avisoDe('precio_turno_guardia_adicional')}
                      />
                      <FormField
                        label={t.prestaciones.precio_hora_adicional}
                        name="precio_hora_adicional"
                        type="number"
                        min="0"
                        step="0.01"
                        value={precioHoraAdicional}
                        onChange={(e) => setPrecioHoraAdicional(e.target.value)}
                        error={avisoDe('precio_hora_adicional')}
                      />
                    </>
                  )}

                  {!ponerPrecioA && (
                    <>
                      <ListasDelAlcance
                        alcance={alcance}
                        onCambio={setAlcance}
                        ocupado={guardando}
                        error={avisoDe('alcance_incluye')}
                      />
                      <FormField
                        label={t.prestaciones.vigente_desde}
                        name="vigente_desde"
                        type="date"
                        value={vigenteDesde}
                        onChange={(e) => setVigenteDesde(e.target.value)}
                        error={avisoDe('vigente_desde')}
                        required
                      />
                      <FormField
                        label={t.prestaciones.vigente_hasta}
                        name="vigente_hasta"
                        type="date"
                        value={vigenteHasta}
                        onChange={(e) => setVigenteHasta(e.target.value)}
                        error={avisoDe('vigente_hasta')}
                      />

                      <div className="molde-ancho">
                        <FormField label={t.comun.nota_interna} name="nota" type="textarea" value={nota} onChange={(e) => setNota(e.target.value)} />
                      </div>
                    </>
                  )}

                  {precioFinalCalculado !== null && (
                    <div className="tarjeta-dato molde-ancho">
                      <div className="panel-mini">{t.prestaciones.precio_final_calculado}</div>
                      <b>{precioFinalCalculado}</b>
                    </div>
                  )}
                </div>

                <div className="molde-acciones">
                  <Button variant="secondary" onClick={cerrarForm} disabled={guardando}>
                    {t.comun.cancelar}
                  </Button>
                  <Button onClick={handleGuardarPrestacion} disabled={guardando}>
                    {guardando ? t.comun.guardando : t.comun.guardar}
                  </Button>
                </div>
              </section>
            )}

            {['admin_prestadora', 'coordinador'].includes(usuario.rol) && cierres.length > 0 && asistentesAviso.length > 0 && (
              <section className="panel-tarjeta tarjeta-desplazable">
                <div className="panel-tarjeta-titulo">
                  <h2>{t.prestaciones.aviso_asistente_titulo}</h2>
                </div>
                <table className="panel-tabla">
                  <thead>
                    <tr>
                      <th>{t.prestaciones.aviso_asistente_col_asistente}</th>
                      <th>{t.prestaciones.aviso_asistente_col_estado}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {asistentesAviso.map((fila) => (
                      <tr
                        key={fila.id}
                        {...propsDelRenglonQueActua(
                          !fila.avisado_verbalmente_at && marcandoAvisoId !== fila.id
                            ? () => handleMarcarAvisadoVerbalmente(fila.id)
                            : null,
                          '',
                        )}
                      >
                        <td><b>{fila.asistentes?.nombre || '—'}</b></td>
                        <td>
                          {fila.avisado_verbalmente_at ? (
                            <span className={claseBadgeTono(TONO.EXITO)}>{t.prestaciones.aviso_asistente_avisado_verbalmente}</span>
                          ) : fila.aviso_automatico_enviado_at ? (
                            <span className={claseBadgeTono(TONO.INFO)}>{t.prestaciones.aviso_asistente_aviso_automatico_enviado}</span>
                          ) : (
                            <span className={claseBadgeTono(TONO.ATENCION)}>{t.prestaciones.aviso_asistente_pendiente}</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>
        )}

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose}>
            {t.comun.cerrar}
          </Button>
        </div>
      </div>
    </div>
  );
}
