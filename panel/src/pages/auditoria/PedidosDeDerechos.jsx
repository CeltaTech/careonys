import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { Button } from '../../components/ui/Button';
import { FormField } from '../../components/ui/FormField';
import { Alert } from '../../components/ui/Alert';
import { SelectorDePersona } from '../../components/personas/SelectorDePersona';
import { mensajeDeError } from '../../lib/errores';
import { fechaVisible } from '../../lib/fechaVisible';
import { hoyISO, momentoDelReloj } from '../../lib/horarios';
import {
  TONO_DE_LA_SITUACION,
  bajarDatosDeLaPersona,
  cargarSolicitud,
  conMayuscula,
  marcarRespondida,
  nombreDeLaPersona,
  situacionDeLaSolicitud,
  traerSolicitudes,
  traerTiposDeDerecho,
} from '../../lib/pedidosDeDerechos';

/* LO QUE LAS PERSONAS PIDEN SOBRE SUS DATOS: acceso, corrección, supresión y los demás derechos.
   Se carga en una fila, se ve con su vencimiento —la que vence primero arriba— y desde la misma
   fila se marca respondida o se bajan los datos de la persona para entregárselos. */
export function PedidosDeDerechos() {
  const { t, locale } = useLocale();
  const textos = t.derechos_de_la_persona;
  const [solicitudes, setSolicitudes] = useState([]);
  const [tipos, setTipos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [errorDeAccion, setErrorDeAccion] = useState(null);
  const [enCurso, setEnCurso] = useState(null);

  const recargar = useCallback(() => {
    let vigente = true;
    setEstado('cargando');
    Promise.all([traerSolicitudes(), traerTiposDeDerecho(locale)])
      .then(([lista, catalogo]) => {
        if (!vigente) return;
        setSolicitudes(lista ?? []);
        setTipos(catalogo ?? []);
        setEstado(lista?.length ? 'listo' : 'vacio');
      })
      .catch((err) => {
        if (!vigente) return;
        setError(mensajeDeError(err, t));
        setEstado('error');
      });
    return () => { vigente = false; };
  }, [locale, t]);

  useEffect(() => recargar(), [recargar]);

  async function actuar(clave, operacion) {
    setEnCurso(clave);
    setErrorDeAccion(null);
    try {
      await operacion();
    } catch (err) {
      setErrorDeAccion(mensajeDeError(err, t));
    } finally {
      setEnCurso(null);
    }
  }

  const alCargar = (datos) => actuar('cargar', async () => {
    const nueva = await cargarSolicitud(datos);
    setSolicitudes((anteriores) => ordenadas([...anteriores, nueva]));
    setEstado('listo');
  });

  const alResponder = (solicitud) => actuar(`responder:${solicitud.id}`, async () => {
    const actualizada = await marcarRespondida(solicitud.id);
    setSolicitudes((anteriores) => anteriores.map((s) => (s.id === actualizada.id ? actualizada : s)));
  });

  const alBajar = (solicitud) => actuar(`bajar:${solicitud.id}`, () => (
    bajarDatosDeLaPersona(solicitud.persona_id, `${textos.archivo}-${nombreDeLaPersona(solicitud.persona) || solicitud.persona_id}`)
  ));

  const nombreDelTipo = (clave) => conMayuscula(tipos.find((tipo) => tipo.clave === clave)?.nombre ?? clave);

  return (
    <section className="panel-tarjeta tarjeta-desplazable">
      <div className="panel-tarjeta-titulo">
        <h2>{textos.titulo}</h2>
      </div>

      {estado !== 'cargando' && estado !== 'error' && (
        <FormularioDeSolicitud t={t} tipos={tipos} guardando={enCurso === 'cargar'} alGuardar={alCargar} />
      )}
      {errorDeAccion && <Alert variant="error">{errorDeAccion}</Alert>}

      {estado === 'cargando' && <p className="molde-vacio">{t.comun.cargando}</p>}
      {estado === 'error' && (
        <p className="molde-vacio">
          {error || t.comun.error_generico}{' '}
          <Button variant="secondary" onClick={recargar}>{t.comun.reintentar}</Button>
        </p>
      )}
      {estado === 'vacio' && <p className="molde-vacio">{textos.vacio}</p>}
      {estado === 'listo' && (
        <TablaDeSolicitudes
          t={t}
          locale={locale}
          solicitudes={solicitudes}
          nombreDelTipo={nombreDelTipo}
          enCurso={enCurso}
          alResponder={alResponder}
          alBajar={alBajar}
        />
      )}
    </section>
  );
}

/** La que vence primero arriba; las que no tienen vencimiento, al final por fecha de recepción. */
function ordenadas(lista) {
  const clave = (s) => (s.vence_en ? new Date(s.vence_en).getTime() : Number.POSITIVE_INFINITY);
  return [...lista].sort((a, b) => (
    clave(a) - clave(b) || new Date(a.recibida_en).getTime() - new Date(b.recibida_en).getTime()
  ));
}

/** La fecha de recepción elegida, como momento. Hoy es ahora: lo pone el backend. */
function momentoDeRecepcion(fecha) {
  if (!fecha || fecha === hoyISO()) return undefined;
  return momentoDelReloj(fecha, '00:00').toISOString();
}

export function FormularioDeSolicitud({ t, tipos, guardando, alGuardar }) {
  const textos = t.derechos_de_la_persona;
  const [personaId, setPersonaId] = useState(null);
  const [tipo, setTipo] = useState('');
  const [recibida, setRecibida] = useState(hoyISO());
  const [faltan, setFaltan] = useState({});

  async function guardar(evento) {
    evento.preventDefault();
    const faltantes = { persona: !personaId, tipo: !tipo, recibida: !recibida };
    setFaltan(faltantes);
    if (Object.values(faltantes).some(Boolean)) return;
    await alGuardar({ personaId, tipo, recibidaEn: momentoDeRecepcion(recibida) });
    setPersonaId(null);
    setTipo('');
    setRecibida(hoyISO());
  }

  const requerido = t.formularios.falta_un_dato_obligatorio;

  return (
    <form className="panel-form-fila" onSubmit={guardar} noValidate>
      <SelectorDePersona
        valor={personaId}
        alElegir={(id) => { setPersonaId(id); if (id) setFaltan((f) => ({ ...f, persona: false })); }}
        label={textos.col_persona}
        name="derecho_persona"
        required
        error={faltan.persona ? requerido : null}
        deshabilitado={guardando}
      />
      <FormField
        label={textos.col_tipo}
        name="derecho_tipo"
        type="select"
        required
        value={tipo}
        error={faltan.tipo ? requerido : null}
        onChange={(e) => { setTipo(e.target.value); if (e.target.value) setFaltan((f) => ({ ...f, tipo: false })); }}
        disabled={guardando}
      >
        <option value="">{t.comun.seleccionar}</option>
        {tipos.map((opcion) => (
          <option key={opcion.clave} value={opcion.clave}>{conMayuscula(opcion.nombre)}</option>
        ))}
      </FormField>
      <FormField
        label={textos.col_recibida}
        name="derecho_recibida"
        type="date"
        required
        max={hoyISO()}
        value={recibida}
        error={faltan.recibida ? requerido : null}
        onChange={(e) => { setRecibida(e.target.value); if (e.target.value) setFaltan((f) => ({ ...f, recibida: false })); }}
        disabled={guardando}
      />
      <Button type="submit" disabled={guardando}>
        {guardando ? t.comun.guardando : textos.cargar}
      </Button>
    </form>
  );
}

export function TablaDeSolicitudes({ t, locale, solicitudes, nombreDelTipo, enCurso, alResponder, alBajar, ahora = new Date() }) {
  const textos = t.derechos_de_la_persona;
  return (
    <table className="panel-tabla">
      <thead>
        <tr>
          <th>{textos.col_persona}</th>
          <th>{textos.col_tipo}</th>
          <th>{textos.col_recibida}</th>
          <th>{textos.col_vence}</th>
          <th>{textos.col_estado}</th>
          <th aria-label={textos.col_acciones} />
        </tr>
      </thead>
      <tbody>
        {solicitudes.map((solicitud) => {
          const situacion = situacionDeLaSolicitud(solicitud, ahora);
          const respondida = situacion === 'respondida';
          return (
            <tr key={solicitud.id}>
              <td>{nombreDeLaPersona(solicitud.persona)}</td>
              <td>{nombreDelTipo(solicitud.tipo)}</td>
              <td>{fechaVisible(solicitud.recibida_en, locale)}</td>
              <td>{solicitud.vence_en ? fechaVisible(solicitud.vence_en, locale) : textos.sin_vencimiento}</td>
              <td>
                <span className={`badge ${TONO_DE_LA_SITUACION[situacion]}`}>
                  {textos[`situacion_${situacion}`]}
                </span>
              </td>
              <td>
                <div className="panel-fila-acciones">
                  {!respondida && (
                    <Button
                      variant="secondary"
                      disabled={enCurso !== null}
                      onClick={() => alResponder(solicitud)}
                    >
                      {enCurso === `responder:${solicitud.id}` ? t.comun.guardando : textos.marcar_respondida}
                    </Button>
                  )}
                  <Button
                    variant="secondary"
                    disabled={enCurso !== null || !solicitud.persona_id}
                    onClick={() => alBajar(solicitud)}
                  >
                    {textos.bajar_datos}
                  </Button>
                </div>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
