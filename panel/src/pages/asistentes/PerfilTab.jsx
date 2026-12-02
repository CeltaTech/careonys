import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { usePermisos } from '../../context/PermisosContext';
import { useModalidades } from '../../context/ModalidadesContext';
import { esAdminOSuperior } from '../../lib/roles';
import {
  MODALIDADES,
  modalidadesDelAsistente,
  modalidadesHabilitadas,
  mensajeDeModalidad,
} from '../../lib/modalidades';
import { COLUMNA_DEL_VALOR, UNIDADES_POSIBLES, unidadDeMedicionDe } from '../../lib/formaDePago';
import {
  FRECUENCIAS_POSIBLES,
  FRECUENCIA_DE_PAGO,
  FRECUENCIA_QUE_SE_PUEDE_TOCAR,
  usaDiaDeCorte,
  soloLoQueCorreDeLaFrecuencia,
} from '../../lib/frecuenciaDePago';
import { nombreTipo } from '../../lib/tiposAsistente';
import { useTiposAsistente } from '../../hooks/useTiposAsistente';
import { useListaDeOpciones } from '../../hooks/useListaDeOpciones';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { supabase } from '../../lib/supabaseClient';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { Interruptor } from '../configuracion/Interruptor';
import { DocumentosDelAsistente } from './DocumentosDelAsistente';
import { ElegirLugares } from '../../components/lugares/ElegirLugares';
import { CamposDeDomicilio } from '../../components/domicilio/CamposDeDomicilio';
import { partesDesdeFila, partesParaGuardar, renglonDelDomicilio } from '../../lib/partesDeDomicilio';
import { coordenadasSiCambio } from '../../lib/coordenadasDeDomicilio';
import { useCatalogoDeLugares } from '../../hooks/useCatalogoDeLugares';
import { llamarApiLugaresDeTrabajo } from '../../lib/apiLugaresDeTrabajo';
import { mensajeDeError } from '../../lib/errores';
import { hoyISO } from '../../lib/horarios';
import { fechaVisible } from '../../lib/fechaVisible';
import { formatearImporte } from '../../lib/dinero';
import {
  CAMPOS_DE_LOS_VALORES_ANTERIORES,
  cambiaElValor,
  esRigeDesdeAnterior,
  filaDelValorDelLegajo,
  historiaDelValor,
  revisarRigeDesde,
} from '../../lib/valorDelLegajo';
import { avisosDelDocumento, nombreDelTipo, normalizarDni, normalizarNumero } from '../../lib/documentoDeIdentidad';
import { useTiposDeDocumento } from '../../hooks/useTiposDeDocumento';
import { useGeneros } from '../../hooks/useGeneros';
import { usePaises } from '../../hooks/usePaises';
import '../../styles/molde-paginas.css';
import '../tarjetas.css';

// Lo que la base rechaza al guardar la identidad, y al pie de qué casillero va.
// `23505` es el documento repetido, que sólo la base puede saber.
const AVISO_DE_LA_BASE = {
  falta_el_documento: ['documento_tipo', 'falta_el_documento'],
  documento_no_corresponde: ['documento_tipo', 'falta_el_documento'],
  numero_no_valido: ['documento_numero', 'numero_no_valido'],
  falta_el_pais_del_documento: ['documento_pais', 'falta_el_pais'],
  falta_el_dni: ['dni', 'falta_el_dni'],
  dni_no_coincide: ['dni', 'dni_no_coincide'],
  falta_el_genero: ['genero', 'falta_el_genero'],
  genero_no_corresponde: ['genero', 'genero_no_reconocido'],
  23505: ['documento_numero', 'legajo_repetido'],
};

// Las columnas de `domicilio_asistente` que dicen si el Asistente ya tenía un domicilio cargado.
const PARTES_GUARDADAS = ['domicilio', 'calle', 'numero', 'piso', 'unidad', 'lugar_id', 'codigo_postal'];

const ORDEN_DE_LOS_CASILLEROS = ['nombre', 'genero', 'documento_tipo', 'documento_numero', 'dni', 'documento_pais', 'rige_desde'];

export function PerfilTab({ asistente, onActualizado, documentosDelAsistente }) {
  const { t, locale } = useLocale();
  const { usuario } = useAuth();
  const esAdmin = esAdminOSuperior(usuario?.rol);
  const { puede } = usePermisos();
  const puedeEditarIdentidad = esAdmin || puede('gestionar_asistentes');
  // El domicilio y la relación laboral los ve quien la Prestadora haya habilitado; de fábrica,
  // sólo la administración. La relación laboral la cambia sólo la administración.
  const veDomicilio = esAdmin || puede('ver_domicilio_asistente');
  const editaDomicilio = esAdmin || (veDomicilio && puede('gestionar_asistentes'));
  const veRelacion = esAdmin || puede('ver_relacion_laboral_asistente');
  // El valor del Legajo y su historia los ve y los cambia la administración con el permiso de ver
  // los pagos de los Asistentes. La base exige lo mismo para leerlos y para escribirlos.
  const vePagos = esAdmin && puede('ver_pagos_asistente');
  const { paraElegir: tiposAsistente, porId: tiposPorId } = useTiposAsistente();
  const { modalidades } = useModalidades();
  /* La lista de lugares de la Prestadora, pedida una sola vez para las tres cosas que la usan en
     el Legajo del Asistente: el lugar del domicilio, dónde acepta trabajar y el nombre del lugar con el que se
     arma el renglón del domicilio. */
  const catalogoDeLugares = useCatalogoDeLugares();
  const prestadoraId = usePrestadoraActual();
  const { porClase } = useTiposDeDocumento(prestadoraId);
  const { generos } = useGeneros(prestadoraId);
  const { paises } = usePaises();
  /* En qué horarios suele estar disponible: las opciones de la misma lista que usa la postulación.
     La carga el Asistente desde su aplicación y quien coordina la ve al asignar guardias. */
  const disponibilidadPosible = useListaDeOpciones('disponibilidad');

  /* Las formas de recibir trabajo que se pueden marcar en el Legajo del Asistente. El techo lo pone la
     Prestadora con las modalidades que tenga activas. Se suma a la lista la que el Asistente
     ya tenga puesta aunque la Prestadora la haya apagado después: si no se mostrara, quedaría
     escrita en el Legajo del Asistente sin que nadie la vea, y el primer cambio de modalidad lo rechazaría la
     base sin explicación. Mismo criterio que el tipo de Asistente, más abajo. */
  const modalidadesPosibles = useMemo(() => {
    const habilitadas = modalidadesHabilitadas(modalidades);
    const puestas = modalidadesDelAsistente(asistente);
    return MODALIDADES.filter((m) => habilitadas.includes(m) || puestas.includes(m));
  }, [modalidades, asistente]);

  const [form, setForm] = useState({
    nombre: asistente.nombre || '',
    genero: asistente.genero || '',
    documento_tipo: asistente.documento_tipo || '',
    documento_numero: asistente.documento_numero || '',
    documento_pais: asistente.documento_pais || '',
    dni: asistente.dni || '',
    telefono: asistente.telefono || '',
    email: asistente.email || '',
    domicilio: partesDesdeFila(asistente),
    tipo_asistente_id: asistente.tipo_asistente_id || '',
    estado: asistente.estado,
    // Con qué se mide el trabajo de esta persona. Un Legajo del Asistente que todavía no eligió
    // ninguna se mide por hora, que es como se liquida mientras nadie decida otra cosa.
    unidad_medicion: unidadDeMedicionDe(asistente),
    valor_hora: asistente.valor_hora || '',
    valor_turno_guardia: asistente.valor_turno_guardia || '',
    valor_semana: asistente.valor_semana || '',
    valor_mes: asistente.valor_mes || '',
    valor_hora_extra: asistente.valor_hora_extra || '',
    valor_suplencia: asistente.valor_suplencia || '',
    // Desde qué fecha rige un valor nuevo. Arranca en hoy, en el día de la Prestadora, y sólo se
    // guarda si cambió el valor.
    rige_desde: hoyISO(),
    horas_semanales: asistente.horas_semanales || '',
    relacion_laboral_id: asistente.relacion_laboral_id || '',
    modalidades: modalidadesDelAsistente(asistente),
    disponibilidad: Array.isArray(asistente.disponibilidad) ? asistente.disponibilidad : [],
    // Cada cuánto cobra esta persona. Vacío es lo normal y quiere decir «lo que diga la
    // Prestadora»: acá se guarda solamente lo que se arregló distinto con ella. Los campos
    // arrancan en el valor de fábrica para que, al encender el arreglo propio, no haya que
    // completar de cero tres cosas para cambiar una.
    frecuencia_propia: Object.keys(asistente.frecuencia_pago ?? {}).length > 0,
    frecuencia: { ...FRECUENCIA_DE_PAGO, ...(asistente.frecuencia_pago ?? {}) },
  });
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [guardado, setGuardado] = useState(false);
  // Hasta que se aprieta Guardar no se avisa nada; después los avisos se recalculan solos.
  const [intentado, setIntentado] = useState(false);
  // Lo que rechazó la base: [casillero, motivo]. Se olvida en cuanto se toca la identidad.
  const [avisoDeLaBase, setAvisoDeLaBase] = useState(null);

  const tiposDeDocumento = porClase.fisica;
  const tipoDeDocumento = tiposDeDocumento.find((uno) => uno.codigo === form.documento_tipo) ?? null;

  function avisosEnPantalla() {
    const avisos = {};
    if (!form.nombre.trim()) avisos.nombre = 'falta_el_dato';
    if (vePagos && cambiaElValor(asistente, form)) {
      const enLaFecha = revisarRigeDesde(form.rige_desde);
      if (enLaFecha) avisos.rige_desde = enLaFecha;
    }
    return Object.assign(
      avisos,
      avisosDelDocumento({
        tipo: tipoDeDocumento,
        numero: form.documento_numero,
        pais: form.documento_pais,
        dni: form.dni,
        genero: form.genero,
        pideGenero: true,
      }),
    );
  }

  const avisos = intentado ? avisosEnPantalla() : {};
  if (avisoDeLaBase && !avisos[avisoDeLaBase[0]]) avisos[avisoDeLaBase[0]] = avisoDeLaBase[1];
  const TEXTO_DEL_AVISO = {
    falta_el_dato: t.formularios.falta_un_dato_obligatorio,
    falta_el_pais: t.formularios.falta_un_dato_obligatorio,
    falta_el_documento: t.personas.falta_el_documento,
    numero_no_valido: t.personas.numero_no_valido,
    falta_el_dni: t.personas.falta_el_dni,
    dni_no_coincide: t.personas.dni_no_coincide,
    falta_el_genero: t.personas.falta_el_genero,
    genero_no_reconocido: t.personas.genero_no_reconocido,
    legajo_repetido: t.errores.motivos.legajo_repetido,
    rige_desde_anterior: t.asistentes.rige_desde_anterior,
  };
  const avisoDe = (casillero) => (avisos[casillero] ? TEXTO_DEL_AVISO[avisos[casillero]] : undefined);

  function saltarAlPrimero(conAviso) {
    const primero = ORDEN_DE_LOS_CASILLEROS.find((casillero) => conAviso[casillero]);
    if (primero) document.getElementById(`field-${primero}`)?.focus();
  }

  function setIdentidad(campo, valor) {
    set(campo, valor);
    setAvisoDeLaBase(null);
  }

  /* Dónde acepta trabajar esta persona. No está en el Legajo del Asistente: está en una tabla que la cruza con
     cada lugar, y por eso se lee y se escribe por el backend, que deja guardados exactamente los que
     quedaron tildados. Mientras no se pudo leer, no se manda nada al guardar: escribir una lista
     que no se llegó a cargar borraría los lugares que la persona ya tenía. */
  /* Los valores del Legajo que rigieron antes del vigente. Se vuelven a leer cuando cambia la
     fecha del vigente, que es lo que pasa al guardar un valor nuevo. */
  const [anteriores, setAnteriores] = useState([]);
  const [estadoHistoria, setEstadoHistoria] = useState('cargando');
  const [errorHistoria, setErrorHistoria] = useState(null);
  const rigeDesdeDelVigente = asistente.rige_desde_pago;

  const cargarHistoria = useCallback(async () => {
    if (!vePagos) return;
    setEstadoHistoria('cargando');
    setErrorHistoria(null);
    const { data, error: errorLectura } = await supabase
      .from('remuneraciones_asistente_anteriores')
      .select(CAMPOS_DE_LOS_VALORES_ANTERIORES)
      .eq('asistente_id', asistente.id)
      .order('rige_desde', { ascending: false });
    if (errorLectura) {
      setErrorHistoria(mensajeDeError(errorLectura, t));
      setEstadoHistoria('error');
      return;
    }
    setAnteriores(data ?? []);
    setEstadoHistoria('listo');
    // La fecha del vigente está para que se vuelva a leer al guardar un valor nuevo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vePagos, asistente.id, rigeDesdeDelVigente, t]);

  useEffect(() => {
    cargarHistoria();
  }, [cargarHistoria]);

  const historia = historiaDelValor({
    vigente: { ...asistente, moneda: asistente.moneda_pago, rige_desde: asistente.rige_desde_pago },
    anteriores,
  });

  const [lugares, setLugares] = useState([]);
  const [estadoLugares, setEstadoLugares] = useState('cargando');
  const [errorLugares, setErrorLugares] = useState(null);

  const cargarLugares = useCallback(async () => {
    setEstadoLugares('cargando');
    setErrorLugares(null);
    try {
      const datos = await llamarApiLugaresDeTrabajo(`/asistente/${asistente.id}`);
      setLugares(datos.lugares ?? []);
      setEstadoLugares('listo');
    } catch (err) {
      setErrorLugares(mensajeDeError(err, t));
      setEstadoLugares('error');
    }
  }, [asistente.id, t]);

  useEffect(() => {
    cargarLugares();
  }, [cargarLugares]);

  /* Las relaciones laborales que arma la Prestadora en Configuración. Se ofrecen las encendidas, y
     la que ya tenga este Legajo aunque después se haya apagado, para no perderla al guardar. */
  const [relacionesLaborales, setRelacionesLaborales] = useState([]);
  const [errorRelaciones, setErrorRelaciones] = useState(null);
  useEffect(() => {
    if (!veRelacion || !prestadoraId) return;
    let vigente = true;
    supabase
      .from('relaciones_laborales')
      .select('id, nombre, activo')
      .eq('prestadora_id', prestadoraId)
      .order('orden')
      .order('nombre')
      .then(({ data, error: errorLista }) => {
        if (!vigente) return;
        if (errorLista) {
          setErrorRelaciones(mensajeDeError(errorLista, t));
          return;
        }
        setRelacionesLaborales((data ?? []).filter((r) => r.activo || r.id === asistente.relacion_laboral_id));
      });
    return () => {
      vigente = false;
    };
  }, [veRelacion, asistente.relacion_laboral_id, prestadoraId, t]);

  /* Sus Especialidades, elegidas del catálogo del tipo que tiene. La base sólo acepta las del tipo
     ya guardado en el Legajo, así que se escriben después del Legajo, y al cambiar de tipo se
     quedan afuera las del anterior. Mientras no se pudo leer, no se escribe nada. */
  const [catalogoEspecialidades, setCatalogoEspecialidades] = useState([]);
  const [especialidadesGuardadas, setEspecialidadesGuardadas] = useState([]);
  const [especialidadesElegidas, setEspecialidadesElegidas] = useState([]);
  const [estadoEspecialidades, setEstadoEspecialidades] = useState('cargando');
  const [errorEspecialidades, setErrorEspecialidades] = useState(null);

  const cargarEspecialidades = useCallback(async () => {
    if (!prestadoraId) return;
    setEstadoEspecialidades('cargando');
    setErrorEspecialidades(null);
    const [catalogo, propias] = await Promise.all([
      supabase.from('especialidades').select('id, nombre, tipo_asistente_id, activo').eq('prestadora_id', prestadoraId).order('orden').order('nombre'),
      supabase.from('especialidades_asistente').select('especialidad_id').eq('asistente_id', asistente.id),
    ]);
    if (catalogo.error || propias.error) {
      setErrorEspecialidades(mensajeDeError(catalogo.error ?? propias.error, t));
      setEstadoEspecialidades('error');
      return;
    }
    const ids = propias.data.map((fila) => fila.especialidad_id);
    setCatalogoEspecialidades(catalogo.data);
    setEspecialidadesGuardadas(ids);
    setEspecialidadesElegidas(ids);
    setEstadoEspecialidades('listo');
  }, [asistente.id, prestadoraId, t]);

  useEffect(() => {
    cargarEspecialidades();
  }, [cargarEspecialidades]);

  // Las del tipo elegido: las activas, más la que ya tenga aunque después se haya apagado.
  const especialidadesDelTipo = catalogoEspecialidades.filter(
    (especialidad) =>
      especialidad.tipo_asistente_id === form.tipo_asistente_id &&
      (especialidad.activo || especialidadesGuardadas.includes(especialidad.id)),
  );

  function alternarEspecialidad(id) {
    setEspecialidadesElegidas((elegidas) =>
      elegidas.includes(id) ? elegidas.filter((uno) => uno !== id) : [...elegidas, id],
    );
    setGuardado(false);
  }

  async function guardarEspecialidades() {
    const delTipo = new Set(especialidadesDelTipo.map((especialidad) => especialidad.id));
    const deseadas = especialidadesElegidas.filter((id) => delTipo.has(id));
    const sobran = especialidadesGuardadas.filter((id) => !deseadas.includes(id));
    const faltan = deseadas.filter((id) => !especialidadesGuardadas.includes(id));
    if (sobran.length > 0) {
      const { error: errorBorrar } = await supabase
        .from('especialidades_asistente')
        .delete()
        .eq('asistente_id', asistente.id)
        .in('especialidad_id', sobran);
      if (errorBorrar) return errorBorrar;
    }
    if (faltan.length > 0) {
      const { error: errorAgregar } = await supabase.from('especialidades_asistente').insert(
        faltan.map((especialidad_id) => ({
          prestadora_id: usuario?.prestadora_id,
          asistente_id: asistente.id,
          especialidad_id,
        })),
      );
      if (errorAgregar) return errorAgregar;
    }
    setEspecialidadesGuardadas(deseadas);
    setEspecialidadesElegidas(deseadas);
    return null;
  }

  function set(campo, valor) {
    setForm((f) => ({ ...f, [campo]: valor }));
    setGuardado(false);
  }

  function setFrecuencia(clave, valor) {
    setForm((f) => ({ ...f, frecuencia: { ...f.frecuencia, [clave]: valor } }));
    setGuardado(false);
  }

  function alternarDisponibilidad(clave) {
    setForm((f) => ({
      ...f,
      disponibilidad: f.disponibilidad.includes(clave)
        ? f.disponibilidad.filter((c) => c !== clave)
        : [...f.disponibilidad, clave],
    }));
    setGuardado(false);
  }

  function alternarModalidad(modalidad) {
    setForm((f) => ({
      ...f,
      modalidades: f.modalidades.includes(modalidad)
        ? f.modalidades.filter((m) => m !== modalidad)
        : [...f.modalidades, modalidad],
    }));
    setGuardado(false);
  }

  // Si acepta suplencias y urgencias se guarda al tocarlo, sin esperar al botón Guardar.
  const [urgencias, setUrgencias] = useState(asistente.disponible_urgencias === true);
  async function guardarUrgencias(acepta) {
    const { error: errorUrgencias } = await supabase
      .from('asistentes')
      .update({ disponible_urgencias: acepta })
      .eq('id', asistente.id);
    if (errorUrgencias) throw errorUrgencias;
    setUrgencias(acepta);
  }

  async function guardar() {
    setIntentado(true);
    setAvisoDeLaBase(null);
    const enPantalla = avisosEnPantalla();
    if (Object.keys(enPantalla).length > 0) {
      setError(null);
      saltarAlPrimero(enPantalla);
      return;
    }
    /* Sin ninguna forma de recibir trabajo, este Asistente no puede recibir un solo turno de guardia.
       La base lo dejaría guardar así, y el problema recién aparecería el día que se le quiera
       asignar algo, lejos de la pantalla donde se produjo. */
    if (esAdmin && form.modalidades.length === 0) {
      setError(t.modalidades.falta_elegir);
      return;
    }
    setGuardando(true);
    setError(null);
    const partes = partesParaGuardar(form.domicilio);
    const payload = {
      nombre: form.nombre.trim(),
      genero: form.genero,
      documento_tipo: form.documento_tipo,
      documento_numero: normalizarNumero(form.documento_numero, tipoDeDocumento.verifica_modulo_11),
      documento_pais: tipoDeDocumento.lleva_pais ? form.documento_pais : null,
      dni: tipoDeDocumento.contiene_dni ? normalizarDni(form.dni) : null,
      telefono: form.telefono.trim() || null,
      email: form.email.trim() || null,
      tipo_asistente_id: form.tipo_asistente_id || null,
      estado: form.estado,
      disponibilidad: form.disponibilidad.length ? form.disponibilidad : null,
      ...(esAdmin && {
        horas_semanales: form.horas_semanales || null,
        // La columna se llama `canales` de antes y no se renombra (regla 13). La palabra del
        // producto, acá y en toda la pantalla, es modalidad de trabajo.
        canales: form.modalidades,
      }),
    };
    const { error: errorUpdate } = await supabase.from('asistentes').update(payload).eq('id', asistente.id);
    if (errorUpdate) {
      setGuardando(false);
      const deLaBase = AVISO_DE_LA_BASE[errorUpdate.code === '23505' ? '23505' : errorUpdate.message];
      if (deLaBase) {
        setAvisoDeLaBase(deLaBase);
        saltarAlPrimero({ [deLaBase[0]]: true });
        return;
      }
      // La base tiene la última palabra sobre la modalidad: puede rechazar una que la
      // Prestadora apagó mientras esta pantalla estaba abierta. Ese rechazo se traduce a una
      // frase que dice qué pasó y dónde se arregla, nunca el texto crudo del error.
      setError(mensajeDeModalidad(errorUpdate, t.modalidades) ?? t.comun.error_generico);
      return;
    }

    /* Dónde vive, escrito para que lo lea una persona, y su punto en el mapa, que calcula el
       backend sólo si la dirección cambió. Va en `domicilio_asistente`, donde la base exige el
       permiso `ver_domicilio_asistente`. Sin domicilio cargado ni escrito, no se crea la fila. */
    const domicilioEscrito = renglonDelDomicilio(form.domicilio, catalogoDeLugares.lugares) || null;
    const teniaDomicilio = PARTES_GUARDADAS.some((parte) => asistente[parte] != null && asistente[parte] !== '');
    if (editaDomicilio && (domicilioEscrito || teniaDomicilio)) {
      const { error: errorDomicilio } = await supabase
        .from('domicilio_asistente')
        .upsert(
          {
            asistente_id: asistente.id,
            prestadora_id: usuario?.prestadora_id,
            domicilio: domicilioEscrito,
            ...partes,
            ...(await coordenadasSiCambio(asistente, partes)),
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'asistente_id' },
        );
      if (errorDomicilio) {
        setGuardando(false);
        setError(mensajeDeError(errorDomicilio, t));
        return;
      }
    }

    // La relación laboral va en `relacion_laboral_asistente`, y la cambia sólo la administración.
    if (esAdmin && (form.relacion_laboral_id || '') !== (asistente.relacion_laboral_id || '')) {
      const { error: errorRelacion } = form.relacion_laboral_id
        ? await supabase.from('relacion_laboral_asistente').upsert(
            {
              asistente_id: asistente.id,
              prestadora_id: usuario?.prestadora_id,
              relacion_laboral_id: form.relacion_laboral_id,
              updated_at: new Date().toISOString(),
            },
            { onConflict: 'asistente_id' },
          )
        : await supabase.from('relacion_laboral_asistente').delete().eq('asistente_id', asistente.id);
      if (errorRelacion) {
        setGuardando(false);
        setError(mensajeDeError(errorRelacion, t));
        return;
      }
    }

    // Lo que cobra el Asistente se guarda aparte, en `remuneraciones_asistente`, donde la base
    // exige el permiso `ver_pagos_asistente` para leerlo y ser administración para cambiarlo.
    // Puede no existir todavía la fila, así que se usa `upsert`. Si cambió el valor, rige desde la
    // fecha elegida y la base deja el anterior en la historia. Si no cambió, la fecha no se manda:
    // correría la del valor vigente sin dejar historia.
    if (vePagos) {
      const { error: errorRemuneracion } = await supabase.from('remuneraciones_asistente').upsert(
        filaDelValorDelLegajo({
          asistenteId: asistente.id,
          prestadoraId: usuario?.prestadora_id,
          escrito: form,
          rigeDesde: form.rige_desde,
          cambio: cambiaElValor(asistente, form),
          // Sin arreglo propio, vacío: hereda lo de la Prestadora y sigue heredándolo el día
          // que ella lo cambie. Con arreglo propio, sólo lo que difiere de fábrica.
          frecuenciaPago: form.frecuencia_propia ? soloLoQueCorreDeLaFrecuencia(form.frecuencia) : {},
        }),
        { onConflict: 'asistente_id' },
      );
      if (errorRemuneracion) {
        setGuardando(false);
        if (esRigeDesdeAnterior(errorRemuneracion)) {
          setAvisoDeLaBase(['rige_desde', 'rige_desde_anterior']);
          saltarAlPrimero({ rige_desde: true });
          return;
        }
        setError(mensajeDeError(errorRemuneracion, t));
        return;
      }
    }

    if (estadoEspecialidades === 'listo') {
      const errorEspecialidad = await guardarEspecialidades();
      if (errorEspecialidad) {
        setGuardando(false);
        setError(mensajeDeError(errorEspecialidad, t));
        return;
      }
    }

    // Los lugares van por el backend, que es el único que escribe esa tabla.
    if (estadoLugares === 'listo') {
      try {
        await llamarApiLugaresDeTrabajo(`/asistente/${asistente.id}`, {
          method: 'PUT',
          body: JSON.stringify({ lugares }),
        });
      } catch (err) {
        setGuardando(false);
        setError(mensajeDeError(err, t));
        return;
      }
    }

    setGuardando(false);
    setGuardado(true);
    onActualizado();
  }

  return (
    <div className="molde-pila">
      {error && <Alert variant="error">{error}</Alert>}
      {guardado && <Alert variant="info">{t.comun.guardar} <span aria-hidden="true">✓</span></Alert>}

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.asistentes.tabs.perfil}</h2>
        </div>
        <div className="molde-formgrid">
          <div className="tarjeta-dato">
            <div className="panel-mini">{t.asistentes.numero_legajo}</div>
            <b>{asistente.numero_legajo}</b>
          </div>
          <FormField
            label={t.asistentes.col_nombre}
            name="nombre"
            required
            value={form.nombre}
            onChange={(e) => set('nombre', e.target.value)}
            disabled={!puedeEditarIdentidad}
            error={avisoDe('nombre')}
          />
          <FormField
            label={t.asistentes.genero}
            name="genero"
            type="select"
            required
            value={form.genero}
            onChange={(e) => setIdentidad('genero', e.target.value)}
            disabled={!puedeEditarIdentidad}
            error={avisoDe('genero')}
          >
            <option value="">{t.personas.selector_sin_elegir}</option>
            {generos.map((uno) => (
              <option key={uno.codigo} value={uno.codigo}>{t.generos[uno.codigo] ?? uno.codigo}</option>
            ))}
          </FormField>
          <FormField
            label={t.personas.documento_tipo}
            name="documento_tipo"
            type="select"
            required
            value={form.documento_tipo}
            onChange={(e) => setIdentidad('documento_tipo', e.target.value)}
            disabled={!puedeEditarIdentidad}
            error={avisoDe('documento_tipo')}
          >
            <option value="">{t.personas.selector_sin_elegir}</option>
            {tiposDeDocumento.map((uno) => (
              <option key={uno.codigo} value={uno.codigo}>{nombreDelTipo(uno, t.personas.tipos_de_documento)}</option>
            ))}
          </FormField>
          <FormField
            label={t.personas.documento_numero}
            name="documento_numero"
            required
            value={form.documento_numero}
            onChange={(e) => setIdentidad('documento_numero', e.target.value)}
            disabled={!puedeEditarIdentidad}
            error={avisoDe('documento_numero')}
          />
          {tipoDeDocumento?.contiene_dni && (
            <FormField
              label={t.asistentes.dni}
              name="dni"
              required
              inputMode="numeric"
              value={form.dni}
              onChange={(e) => setIdentidad('dni', e.target.value)}
              disabled={!puedeEditarIdentidad}
              error={avisoDe('dni')}
            />
          )}
          {tipoDeDocumento?.lleva_pais && (
            <FormField
              label={t.personas.documento_pais}
              name="documento_pais"
              type="select"
              required
              value={form.documento_pais}
              onChange={(e) => setIdentidad('documento_pais', e.target.value)}
              disabled={!puedeEditarIdentidad}
              error={avisoDe('documento_pais')}
            >
              <option value="">{t.personas.selector_sin_elegir}</option>
              {paises.map((pais) => (
                <option key={pais.codigo} value={pais.codigo}>{pais.nombre}</option>
              ))}
            </FormField>
          )}
          <FormField label={t.asistentes.telefono} name="telefono" value={form.telefono} onChange={(e) => set('telefono', e.target.value)} disabled={!puedeEditarIdentidad} />
          <FormField label={t.asistentes.email} name="email" type="email" value={form.email} onChange={(e) => set('email', e.target.value)} disabled={!puedeEditarIdentidad} />
          {veDomicilio && (
            <div className="molde-ancho">
              <CamposDeDomicilio
                valor={form.domicilio}
                alCambiar={(partes) => set('domicilio', partes)}
                catalogo={catalogoDeLugares}
                deshabilitado={!editaDomicilio}
              />
            </div>
          )}

          <FormField
            label={t.asistentes.col_tipo}
            name="tipo_asistente_id"
            type="select"
            value={form.tipo_asistente_id}
            onChange={(e) => set('tipo_asistente_id', e.target.value)}
            disabled={!puedeEditarIdentidad}
          >
            <option value="">{t.asistentes.tipo_sin_asignar}</option>
            {/* El tipo que tiene puesto puede haberse apagado después; igual se
                muestra, para que no aparezca vacío ni se pierda al guardar. */}
            {tiposAsistente.some((tipo) => tipo.id === form.tipo_asistente_id) === false && form.tipo_asistente_id && (
              <option value={form.tipo_asistente_id}>{nombreTipo(tiposPorId.get(form.tipo_asistente_id), t)}</option>
            )}
            {tiposAsistente.map((tipo) => (
              <option key={tipo.id} value={tipo.id}>{nombreTipo(tipo, t)}</option>
            ))}
          </FormField>

          {asistente.estado === 'cesado' ? (
            <FormField label={t.asistentes.col_estado} name="estado" type="select" value="cesado" disabled>
              <option value="cesado">{t.asistentes.estado_cesado}</option>
            </FormField>
          ) : (
            <FormField label={t.asistentes.col_estado} name="estado" type="select" value={form.estado} onChange={(e) => set('estado', e.target.value)} disabled={!puedeEditarIdentidad}>
              <option value="activo">{t.asistentes.estado_activo}</option>
              <option value="inactivo">{t.asistentes.estado_inactivo}</option>
            </FormField>
          )}

          <div className="tarjeta-dato">
            <div className="panel-mini">{t.asistentes.fecha_alta}</div>
            <b>{fechaVisible(asistente.fecha_alta, locale)}</b>
          </div>
        </div>
      </section>

      {(estadoEspecialidades !== 'listo' || especialidadesDelTipo.length > 0) && form.tipo_asistente_id && (
        <section className="panel-tarjeta">
          <div className="panel-tarjeta-titulo">
            <h2>{t.configuracion.especialidades_titulo}</h2>
          </div>
          <EstadoLista estado={estadoEspecialidades} error={errorEspecialidades} recargar={cargarEspecialidades}>
            <div className="molde-formgrid">
              {especialidadesDelTipo.map((especialidad) => (
                <FormField
                  key={especialidad.id}
                  label={especialidad.nombre}
                  name={`especialidad_${especialidad.id}`}
                  type="checkbox"
                  checked={especialidadesElegidas.includes(especialidad.id)}
                  onChange={() => alternarEspecialidad(especialidad.id)}
                  disabled={guardando || !puedeEditarIdentidad}
                />
              ))}
            </div>
          </EstadoLista>
        </section>
      )}

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.asistentes.disponibilidad}</h2>
        </div>
        <EstadoLista estado={disponibilidadPosible.estado} error={disponibilidadPosible.error} recargar={disponibilidadPosible.recargar}>
          <div className="molde-formgrid">
            {disponibilidadPosible.opciones.map((opcion) => (
              <FormField
                key={opcion.clave}
                label={opcion.texto}
                name={`disponibilidad_${opcion.clave}`}
                type="checkbox"
                checked={form.disponibilidad.includes(opcion.clave)}
                onChange={() => alternarDisponibilidad(opcion.clave)}
                disabled={guardando || !puedeEditarIdentidad}
              />
            ))}
          </div>
        </EstadoLista>
        {/* Se guarda al tocarlo, aparte del botón Guardar del Legajo. Lo ve sólo quien puede
            cambiarlo: la vista del Coordinador sin ese permiso no trae el dato. */}
        {puedeEditarIdentidad && (
          <Interruptor
            etiqueta={t.asistentes.acepta_suplencias_y_urgencias}
            valor={urgencias}
            guardar={guardarUrgencias}
          />
        )}
      </section>

      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.configuracion.lugares_elegir_titulo}</h2>
        </div>
        <EstadoLista estado={estadoLugares} error={errorLugares} recargar={cargarLugares}>
          <ElegirLugares
            catalogo={catalogoDeLugares}
            valor={lugares}
            onChange={(siguiente) => { setLugares(siguiente); setGuardado(false); }}
            deshabilitado={guardando || !puedeEditarIdentidad}
          />
        </EstadoLista>
      </section>

      {veRelacion && (
        <section className="panel-tarjeta">
          <div className="panel-tarjeta-titulo">
            <h2>{t.asistentes.tabs.perfil_relacion_laboral}</h2>
          </div>
          {errorRelaciones && <Alert variant="error">{errorRelaciones}</Alert>}
          <div className="molde-formgrid">
            <FormField label={t.asistentes.tipo_de_relacion} name="relacion_laboral_id" type="select" value={form.relacion_laboral_id} onChange={(e) => set('relacion_laboral_id', e.target.value)} disabled={!esAdmin}>
              <option value="">—</option>
              {relacionesLaborales.map((r) => (
                <option key={r.id} value={r.id}>{r.nombre}</option>
              ))}
            </FormField>

            {vePagos && (
            <>

            {/* Con qué se mide el trabajo lo elige quien carga el Legajo del Asistente. Se muestra el valor de la unidad elegida y no los cuatro, porque
                cuatro casillas de importe al lado invitan a llenar la que no se usa, y un valor
                cargado que no se paga es una pregunta cada vez que alguien abre el Legajo del Asistente. */}
            <FormField label={t.asistentes.unidad_medicion} name="unidad_medicion" type="select" value={form.unidad_medicion} onChange={(e) => set('unidad_medicion', e.target.value)}>
              {UNIDADES_POSIBLES.map((unidad) => (
                <option key={unidad} value={unidad}>{t.asistentes[`unidad_${unidad}`]}</option>
              ))}
            </FormField>

            <FormField
              label={t.asistentes[COLUMNA_DEL_VALOR[form.unidad_medicion]]}
              name={COLUMNA_DEL_VALOR[form.unidad_medicion]}
              type="number"
              value={form[COLUMNA_DEL_VALOR[form.unidad_medicion]]}
              onChange={(e) => set(COLUMNA_DEL_VALOR[form.unidad_medicion], e.target.value)}
            />

            {/* Se pregunta siempre, y no sólo a quien cobra por hora: un turno de guardia con horas de más
                se paga igual midan el trabajo como lo midan. Vacío quiere decir que no está
                cargado, y entonces la liquidación avisa en vez de estimarlo. */}
            <FormField label={t.asistentes.valor_hora_extra} name="valor_hora_extra" type="number" value={form.valor_hora_extra} onChange={(e) => set('valor_hora_extra', e.target.value)} />

            {/* Vacío quiere decir que el turno de guardia cubierto como suplente se paga a su valor
                de siempre, más el adicional que fije la Prestadora. Cargado, se paga a este valor
                y sin adicional. */}
            <FormField label={t.asistentes.valor_suplencia} name="valor_suplencia" type="number" value={form.valor_suplencia} onChange={(e) => set('valor_suplencia', e.target.value)} />

            <FormField
              label={t.asistentes.rige_desde}
              name="rige_desde"
              type="date"
              value={form.rige_desde}
              onChange={(e) => setIdentidad('rige_desde', e.target.value)}
              error={avisoDe('rige_desde')}
            />

            <FormField label={t.asistentes.horas_semanales} name="horas_semanales" type="number" value={form.horas_semanales} onChange={(e) => set('horas_semanales', e.target.value)} />

            {/* Cada cuánto cobra es otra cosa que con qué se le mide el trabajo, y por eso va en su
                propio bloque. Lo normal es que cobre cada cuánto cobra el resto; esto está acá
                porque con cada persona se arregla distinto, y hasta hoy no había dónde anotarlo.
                No cambia ni un centavo: sólo desde qué día hasta qué día va su período. */}
            <div className="molde-ancho">
              <FormField
                label={t.asistentes.frecuencia_pago_propia}
                name="frecuencia_propia"
                type="checkbox"
                checked={form.frecuencia_propia}
                onChange={(e) => set('frecuencia_propia', e.target.checked)}
              />
            </div>

            {form.frecuencia_propia && (
              <>
                <FormField
                  label={t.asistentes.frecuencia_pago_cada_cuanto}
                  name="frecuencia_cada_cuanto"
                  type="select"
                  value={form.frecuencia.cada_cuanto}
                  onChange={(e) => setFrecuencia('cada_cuanto', e.target.value)}
                >
                  {FRECUENCIAS_POSIBLES.map((cual) => (
                    <option key={cual} value={cual}>
                      {t.configuracion.condiciones_cliente.valores.frecuencia_de_cobro[cual]}
                    </option>
                  ))}
                </FormField>

                {usaDiaDeCorte(form.frecuencia.cada_cuanto) && (
                  <FormField
                    label={t.asistentes.frecuencia_pago_dia_de_corte}
                    name="frecuencia_dia_de_corte"
                    type="select"
                    value={form.frecuencia.dia_de_corte}
                    onChange={(e) => setFrecuencia('dia_de_corte', Number(e.target.value))}
                  >
                    {[1, 2, 3, 4, 5, 6, 7].map((dia) => (
                      <option key={dia} value={dia}>
                        {t.configuracion.frecuencia_pago_dias[dia]}
                      </option>
                    ))}
                  </FormField>
                )}

                <FormField
                  label={t.asistentes.frecuencia_pago_dias_hasta_el_pago}
                  name="frecuencia_dias_hasta_el_pago"
                  type="number"
                  min={FRECUENCIA_QUE_SE_PUEDE_TOCAR.dias_hasta_el_pago.minimo}
                  max={FRECUENCIA_QUE_SE_PUEDE_TOCAR.dias_hasta_el_pago.maximo}
                  value={form.frecuencia.dias_hasta_el_pago}
                  onChange={(e) =>
                    setFrecuencia('dias_hasta_el_pago', e.target.value === '' ? '' : Number(e.target.value))
                  }
                />
              </>
            )}
            </>
            )}
          </div>
        </section>
      )}

      {vePagos && (
        <section className="panel-tarjeta">
          <div className="panel-tarjeta-titulo">
            <h2>{t.asistentes.historia_valor.titulo}</h2>
          </div>
          <EstadoLista
            estado={estadoHistoria}
            error={errorHistoria}
            recargar={cargarHistoria}
            vacio={estadoHistoria === 'listo' && historia.length === 0}
          >
            <div className="tarjeta-desplazable">
              <table className="panel-tabla">
                <thead>
                  <tr>
                    <th>{t.asistentes.historia_valor.col_unidad}</th>
                    <th>{t.asistentes.historia_valor.col_valor}</th>
                    <th>{t.asistentes.historia_valor.col_hora_extra}</th>
                    <th>{t.asistentes.historia_valor.col_suplencia}</th>
                    <th>{t.asistentes.historia_valor.col_moneda}</th>
                    <th>{t.asistentes.historia_valor.col_desde}</th>
                    <th>{t.asistentes.historia_valor.col_hasta}</th>
                  </tr>
                </thead>
                <tbody>
                  {historia.map((renglon) => (
                    <tr key={renglon.clave}>
                      <td>{t.asistentes[`unidad_${renglon.unidad_medicion}`]}</td>
                      <td>{renglon.valor === null ? '—' : formatearImporte(renglon.valor, renglon.moneda, locale)}</td>
                      <td>{renglon.valor_hora_extra === null ? '—' : formatearImporte(renglon.valor_hora_extra, renglon.moneda, locale)}</td>
                      <td>{renglon.valor_suplencia === null ? '—' : formatearImporte(renglon.valor_suplencia, renglon.moneda, locale)}</td>
                      <td>{renglon.moneda ?? '—'}</td>
                      <td>{fechaVisible(renglon.rige_desde, locale)}</td>
                      <td>{renglon.vigente ? t.asistentes.historia_valor.vigente : fechaVisible(renglon.rige_hasta, locale)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </EstadoLista>
        </section>
      )}

      {esAdmin && (
        <section className="panel-tarjeta">
          <div className="panel-tarjeta-titulo">
            <h2>{t.modalidades.etiqueta}</h2>
          </div>
          <div className="molde-formgrid">
            {modalidadesPosibles.map((modalidad) => (
              <FormField
                key={modalidad}
                label={t.modalidades[modalidad]}
                name={`modalidad_${modalidad}`}
                type="checkbox"
                checked={form.modalidades.includes(modalidad)}
                onChange={() => alternarModalidad(modalidad)}
              />
            ))}
          </div>
        </section>
      )}

      <div className="molde-acciones">
        <Button onClick={guardar} disabled={guardando || !puedeEditarIdentidad}>{guardando ? t.comun.guardando : t.comun.guardar}</Button>
      </div>

      {(esAdmin || puede('ver_documentos_asistente') || puede('cargar_documentos_asistente')) && <DocumentosDelAsistente asistenteId={asistente.id} {...documentosDelAsistente} />}
    </div>
  );
}
