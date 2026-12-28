import { useCallback, useEffect, useId, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { useFunciones } from '../../context/FuncionesContext';
import { llamarApiConfiguracion } from '../../lib/apiConfiguracion';
import { mensajeDeError } from '../../lib/errores';
import { avisar } from '../../lib/mensajeEmergente';
import { con } from '../../lib/textos';
import {
  ACCIONES,
  LISTAS,
  MINUTOS_DE_ESPERA,
  MODOS,
  SERVICIOS,
  accionDe,
  bordesDeLaRepeticion,
  conLaAccion,
  enMinutos,
  esperaGeneral,
  laOtraClase,
  minutosValidos,
  modoQueRige,
  modosQueSeOfrecen,
  repeticionGeneral,
} from '../../lib/situacionesDeAlarma';
import { traducirValor } from '../../i18n/valores';
import { useNombresDeSituaciones } from '../../hooks/useNombresDeSituaciones';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { Casillero, Desplegable, Interruptor, InterruptorDeFila, Numero, SIN_GUARDAR } from './Interruptor';
import './configuracion.css';

/* EMERGENCIAS Y URGENCIAS, en Configuración › Mensajes.
   ==========================================================================

   Las dos listas de la Prestadora. Cada situación dice a quién se llama, cada cuánto se repite el
   aviso y, por cada acción que admite, si se hace sola, si la dispara una persona o si no se hace.
   Las de fábrica se desactivan; las propias además se renombran y se borran. Todo se guarda al
   cambiarlo.

   Un número vacío quiere decir que rige el valor general, que se ve adentro del casillero vacío.

   `vuelta` cambia cuando otra sección cambió un valor general: se vuelve a leer sin mostrar
   «cargando». `alCambiarLaBusqueda` avisa que cambió si la búsqueda de reemplazo arranca sola, que
   decide qué datos pide la configuración del relevo. */

const RUTA = '/situaciones-de-alarma';

const llamarApi = (ruta, method, cuerpo) =>
  llamarApiConfiguracion(`${RUTA}${ruta}`, method ? { method, body: cuerpo ? JSON.stringify(cuerpo) : undefined } : undefined);

export function EmergenciasYUrgencias({ vuelta = 0, alCambiarLaBusqueda }) {
  const { t } = useLocale();
  const tc = t.configuracion;
  const confirmarDestructivo = useConfirmarDestructivo();
  const { tieneFuncion, estado: estadoFunciones } = useFunciones();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [trabajandoId, setTrabajandoId] = useState(null);
  const [agregandoEn, setAgregandoEn] = useState(null);
  const situaciones = datos?.situaciones ?? [];
  const { nombreDe, estado: estadoDeLosNombres, error: errorDeLosNombres } = useNombresDeSituaciones(situaciones);

  const cargar = useCallback(async (silencioso) => {
    if (!silencioso) setEstado('cargando');
    setError(null);
    try {
      setDatos(await llamarApi('/'));
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      if (!silencioso) setEstado('error');
    }
  }, [t]);

  const recargar = useCallback(() => cargar(false), [cargar]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  useEffect(() => {
    if (vuelta) cargar(true);
  }, [vuelta, cargar]);

  const reemplazar = (id, cambiarla) =>
    setDatos((d) => ({ ...d, situaciones: d.situaciones.map((s) => (s.id === id ? cambiarla(s) : s)) }));

  async function cambiar(situacion, cambios) {
    await llamarApi(`/${situacion.id}`, 'PATCH', cambios);
    reemplazar(situacion.id, (s) => ({ ...s, ...cambios }));
    if ('activo' in cambios && situacion.admite.includes(ACCIONES.REEMPLAZO)) alCambiarLaBusqueda?.();
  }

  async function cambiarAccion(situacion, accion, modo, minutos) {
    await llamarApi(`/${situacion.id}/acciones/${accion}`, 'PUT', { modo, minutos });
    reemplazar(situacion.id, (s) => conLaAccion(s, accion, modo, minutos));
    if (accion === ACCIONES.REEMPLAZO) alCambiarLaBusqueda?.();
  }

  async function cambiarCualquierCoordinador(cambios) {
    await llamarApi('/cualquier-coordinador', 'PATCH', cambios);
    setDatos((d) => ({ ...d, cualquier_coordinador: { ...d.cualquier_coordinador, ...cambios } }));
  }

  // Lo que hace un botón de la situación. Después se vuelve a leer: al cambiar de lista cambian
  // también las acciones que admite.
  async function hacer(situacion, tarea) {
    setTrabajandoId(situacion.id);
    setError(null);
    try {
      await tarea();
      await cargar(true);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setTrabajandoId(null);
    }
  }

  const pasarALaOtra = (situacion) =>
    hacer(situacion, async () => {
      await llamarApi(`/${situacion.id}`, 'PATCH', { clase: laOtraClase(situacion.clase) });
      avisar(tc.interruptor_guardado);
    });

  async function borrar(situacion) {
    const texto = con(tc.situaciones_confirmar_borrar, { nombre: situacion.nombre });
    if (!(await confirmarDestructivo({ texto, confirmar: t.comun.borrar }))) return;
    hacer(situacion, async () => {
      const { desactivada } = await llamarApi(`/${situacion.id}`, 'DELETE');
      if (desactivada) avisar(tc.situaciones_quedo_desactivada);
    });
  }

  const falta = estadoFunciones === 'cargando' || estadoDeLosNombres === 'cargando';

  return (
    <section className="config-tarjeta config-ancho">
      <h2>{tc.situaciones_titulo}</h2>
      <EstadoLista estado={estado === 'listo' && falta ? 'cargando' : estado} error={error} vacio={false} recargar={recargar}>
        {datos && (
          <>
            {error && <Alert variant="error">{error}</Alert>}
            {errorDeLosNombres && <Alert variant="error">{errorDeLosNombres}</Alert>}
            <Interruptor
              etiqueta={tc.situaciones_cualquier_coordinador}
              valor={datos.cualquier_coordinador.activo}
              guardar={(activo) => cambiarCualquierCoordinador({ activo })}
            />
            {datos.cualquier_coordinador.activo && (
              <Numero
                etiqueta={tc.situaciones_minutos_de_espera}
                valor={datos.cualquier_coordinador.minutos}
                {...MINUTOS_DE_ESPERA}
                guardar={(minutos) => cambiarCualquierCoordinador({ minutos })}
              />
            )}
            {LISTAS.map((clase) => (
              <div key={clase}>
                <div className="config-subtitulo config-titulo-con-accion">
                  <h3>{traducirValor(tc, `situaciones_lista_${clase}`)}</h3>
                  <Button variant="secondary" onClick={() => setAgregandoEn(clase)}>
                    {traducirValor(tc, `situaciones_agregar_${clase}`)}
                  </Button>
                </div>
                <div className="avisos-eventos">
                  {situaciones.filter((s) => s.clase === clase).map((situacion) => (
                    <Situacion
                      key={situacion.id}
                      situacion={situacion}
                      nombre={nombreDe(situacion)}
                      generales={datos.generales}
                      conRelevoAutomatico={tieneFuncion('directa.relevo_automatico')}
                      trabajando={trabajandoId === situacion.id}
                      cambiar={(cambios) => cambiar(situacion, cambios)}
                      cambiarAccion={(accion, modo, minutos) => cambiarAccion(situacion, accion, modo, minutos)}
                      pasarALaOtra={() => pasarALaOtra(situacion)}
                      borrar={() => borrar(situacion)}
                    />
                  ))}
                </div>
              </div>
            ))}
          </>
        )}
      </EstadoLista>
      {agregandoEn && (
        <AgregarSituacion
          clase={agregandoEn}
          onClose={() => setAgregandoEn(null)}
          onAgregada={() => {
            setAgregandoEn(null);
            cargar(true);
          }}
        />
      )}
    </section>
  );
}

/* Un casillero de minutos que puede quedar vacío. Vacío rige el valor general, que se muestra
   adentro. Si no hay valor general que valga, el número es obligatorio. */
function Minutos({ etiqueta, valor, general, bordes, requerido = false, guardar, ...resto }) {
  const { t } = useLocale();
  return (
    <Casillero
      etiqueta={etiqueta}
      type="number"
      inputMode="numeric"
      min={bordes.minimo}
      max={bordes.maximo}
      placeholder={requerido ? undefined : String(general ?? t.configuracion.situaciones_valor_general)}
      requerido={requerido}
      valor={valor}
      validar={(texto) => (minutosValidos(texto, bordes) ? null : con(t.configuracion.numero_fuera_de_borde, bordes))}
      guardar={(texto) => guardar(enMinutos(texto))}
      {...resto}
    />
  );
}

/* Una situación. Desactivada, queda sólo su nombre y lo que se puede hacer con ella entera. */
export function Situacion({
  situacion,
  nombre,
  generales,
  conRelevoAutomatico,
  trabajando,
  cambiar,
  cambiarAccion,
  pasarALaOtra,
  borrar,
}) {
  const { t } = useLocale();
  const tc = t.configuracion;
  const idTitulo = useId();
  const esPropia = !situacion.clave;

  return (
    <div className="avisos-evento" role="group" aria-labelledby={idTitulo}>
      <div className="config-titulo-con-accion">
        <h3 id={idTitulo}>{nombre}</h3>
        <InterruptorDeFila
          etiqueta={con(t.comun.campo_de_fila, { campo: tc.situaciones_activa, nombre })}
          valor={situacion.activo}
          guardar={(activo) => cambiar({ activo })}
          deshabilitado={trabajando}
        />
      </div>
      {situacion.activo && (
        <>
          {esPropia && (
            <Casillero
              etiqueta={tc.situaciones_nombre}
              requerido
              maxLength={120}
              valor={situacion.nombre}
              guardar={(texto) => cambiar({ nombre: texto.trim() })}
            />
          )}
          {situacion.la_elige_el_asistente && (
            <Interruptor
              etiqueta={tc.motivos_cierre_col_pide_detalle}
              valor={situacion.pide_detalle}
              guardar={(pide_detalle) => cambiar({ pide_detalle })}
            />
          )}
          <Desplegable
            etiqueta={tc.situaciones_servicio}
            valor={situacion.servicio_de_emergencia}
            opciones={[
              { valor: '', texto: tc.situaciones_servicio_ninguno },
              ...SERVICIOS.map((s) => ({ valor: s, texto: traducirValor(tc, `situaciones_servicio_${s}`) })),
            ]}
            guardar={(servicio) => cambiar({ servicio_de_emergencia: servicio || null })}
          />
          <Minutos
            etiqueta={tc.situaciones_repetir}
            unidad={tc.aviso_unidad_minutos}
            valor={situacion.minutos_entre_avisos}
            general={repeticionGeneral(situacion.clase, generales)}
            bordes={bordesDeLaRepeticion(situacion.clase)}
            guardar={(minutos_entre_avisos) => cambiar({ minutos_entre_avisos })}
          />
          {situacion.admite.map((accion) => (
            <AccionDeSituacion
              key={accion}
              situacion={situacion}
              accion={accion}
              generales={generales}
              conRelevoAutomatico={conRelevoAutomatico}
              guardar={(modo, minutos) => cambiarAccion(accion, modo, minutos)}
            />
          ))}
        </>
      )}
      <div className="config-acciones">
        <Button variant="secondary" onClick={pasarALaOtra} disabled={trabajando}>
          {traducirValor(tc, `situaciones_pasar_a_${laOtraClase(situacion.clase)}`)}
        </Button>
        {esPropia && (
          <Button variant="secondary" onClick={borrar} disabled={trabajando}>
            {t.comun.borrar}
          </Button>
        )}
      </div>
    </div>
  );
}

/* Una acción: cómo se hace y, si se hace sola, a los cuántos minutos. Cuando no hay un valor general
   que la haga salir, elegir que se haga sola pide primero el número y recién ahí se guarda. */
function AccionDeSituacion({ situacion, accion, generales, conRelevoAutomatico, guardar }) {
  const { t } = useLocale();
  const tc = t.configuracion;
  const [faltanLosMinutos, setFaltanLosMinutos] = useState(false);
  const general = esperaGeneral(accion, generales);
  const modo = faltanLosMinutos ? MODOS.SOLA : modoQueRige(situacion, accion, { generales, conRelevoAutomatico });

  async function elegir(elegido) {
    if (elegido === MODOS.SOLA && general === null) {
      setFaltanLosMinutos(true);
      return SIN_GUARDAR;
    }
    await guardar(elegido || null, null);
    setFaltanLosMinutos(false);
    return true;
  }

  return (
    <>
      <Desplegable
        etiqueta={traducirValor(t.alarmas, `accion_${accion}`)}
        valor={modo}
        opciones={modosQueSeOfrecen(accion, conRelevoAutomatico).map((m) => ({
          valor: m ?? '',
          texto: traducirValor(tc, `situaciones_modo_${m ?? 'ninguno'}`),
        }))}
        guardar={elegir}
      />
      {modo === MODOS.SOLA && (
        <Minutos
          etiqueta={tc.situaciones_minutos_de_espera}
          valor={faltanLosMinutos ? null : accionDe(situacion, accion)?.minutos}
          general={general}
          requerido={general === null}
          autoFocus={faltanLosMinutos}
          bordes={MINUTOS_DE_ESPERA}
          guardar={async (minutos) => {
            await guardar(MODOS.SOLA, minutos);
            setFaltanLosMinutos(false);
          }}
        />
      )}
    </>
  );
}

function AgregarSituacion({ clase, onClose, onAgregada }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const tc = t.configuracion;
  const [nombre, setNombre] = useState('');
  const [intentado, setIntentado] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function agregar() {
    setIntentado(true);
    if (!nombre.trim()) {
      document.getElementById('field-nombre_situacion')?.focus();
      return;
    }
    setGuardando(true);
    setError(null);
    try {
      await llamarApi('/', 'POST', { nombre: nombre.trim(), clase });
      onAgregada();
    } catch (err) {
      setError(mensajeDeError(err, t));
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{traducirValor(tc, `situaciones_agregar_${clase}`)}</h2>
        {error && <Alert variant="error">{error}</Alert>}
        <FormField
          label={tc.situaciones_nombre}
          name="nombre_situacion"
          value={nombre}
          maxLength={120}
          onChange={(e) => setNombre(e.target.value)}
          required
          error={intentado && !nombre.trim() ? t.formularios.falta_un_dato_obligatorio : undefined}
        />
        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={agregar} disabled={guardando}>{guardando ? t.comun.guardando : t.comun.guardar}</Button>
        </div>
      </div>
    </div>
  );
}
