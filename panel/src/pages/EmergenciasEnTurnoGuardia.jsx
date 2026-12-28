import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { Cabecera } from '../components/ui/Cabecera';
import { llamarApiEmergencias } from '../lib/apiEmergencias';
import { diaDelMomento, horaDelMomento } from '../lib/horarios';
import { fechaVisible } from '../lib/fechaVisible';
import { horaCorta } from '../lib/horarioDeTurnoGuardia';
import { RESOLUCION, resolverSenalado, sinParametro } from '../lib/senaladoEnLaDireccion';
import { claseBadge } from '../lib/tonos';
import { EstadoLista } from '../components/layout/EstadoLista';
import { Button } from '../components/ui/Button';
import { Alert } from '../components/ui/Alert';
import { FormField } from '../components/ui/FormField';
import { mensajeDeError } from '../lib/errores';
import { useModalAccesible } from '../hooks/useModalAccesible';
import { useAlarmasTomadas } from '../hooks/useAlarmasTomadas';
import { useAccionesDeAlarma } from '../hooks/useAccionesDeAlarma';
import { useNombresDeSituaciones } from '../hooks/useNombresDeSituaciones';
import { LaTomoYo } from '../components/continuidad/LaTomoYo';
import { AccionesDeAlarma } from '../components/continuidad/AccionesDeAlarma';
import { useEmergenciasSinAtender } from '../context/EmergenciasSinAtenderContext';
import { TIPOS_DE_ALARMA } from '../lib/alarmasTomadas';
import { propsDeFilaQueAbre } from '../lib/filaQueAbre';
import './tarjetas.css';
import './seguimientoDeTurnosGuardia.css';

/* Las emergencias avisadas desde un turno de guardia.
   ==========================================================================

   DE DÓNDE VIENEN. Las aprieta un Asistente desde la aplicación mientras está trabajando
   (`pwa-asistentes/src/components/EmergenciaEnTurnoGuardia.jsx`). Cuando entra una, el Coordinador
   recibe el mensaje por WhatsApp o por correo en el momento; ese mensaje dice de qué turno de guardia se trata
   y nada más, porque sale por un canal público. **El texto que escribió el Asistente se lee acá**,
   que es donde el permiso se comprueba.

   QUÉ SE HACE CON ELLAS. Se leen y se marcan atendidas, con una nota de qué se hizo. Marcarla no
   es cerrar el turno de guardia ni corregir nada: es dejar constancia de que alguien la tomó, para que
   después se pueda distinguir la que se atendió de la que quedó sin leer.

   POR QUÉ NO ESTÁ ADENTRO DE ALERTAS. Aquélla muestra lo que dedujo la revisión automática de
   reportes. Esto lo apretó una persona que estaba adentro de una casa, y mezclarlos haría que se
   lean con el mismo peso. */
export function EmergenciasEnTurnoGuardia({ incrustada = false }) {
  const { t, locale } = useLocale();
  const [emergencias, setEmergencias] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [soloSinAtender, setSoloSinAtender] = useState(true);
  const [seleccionada, setSeleccionada] = useState(null);
  const tomas = useAlarmasTomadas();
  const acciones = useAccionesDeAlarma();
  const recargarAcciones = acciones.recargar;
  const { nombreDe } = useNombresDeSituaciones(emergencias.map((e) => e.situacion));
  const { recargar: recargarSinAtender } = useEmergenciasSinAtender();
  const [parametros, setParametros] = useSearchParams();
  const senalada = parametros.get('alarma');

  // Abrir una emergencia sin atender toma la alarma a nombre de quien la abrió, si nadie la tenía:
  // los demás dejan de recibir el aviso mientras la lee. No hay un botón aparte para tomarla.
  const { tomarAlActuar } = tomas;
  const abrirLaEmergencia = useCallback(
    (emergencia) => {
      setSeleccionada(emergencia);
      if (!emergencia.atendida_at) tomarAlActuar(TIPOS_DE_ALARMA.EMERGENCIA, emergencia.id);
    },
    [tomarAlActuar],
  );

  // Una emergencia tocada en un renglón de alarmas llega con su número en la dirección: se abre su
  // detalle directamente. Se quita el número para que cerrar el detalle no lo vuelva a abrir. La
  // que ya se atendió no está entre las que faltan atender: se la busca entre todas.
  useEffect(() => {
    const { que, fila } = resolverSenalado({ id: senalada, estado, filas: emergencias, esUnaParte: soloSinAtender });
    if (que === RESOLUCION.ESPERAR) return;
    if (que === RESOLUCION.AMPLIAR) {
      setEstado('cargando');
      setSoloSinAtender(false);
      return;
    }
    if (que === RESOLUCION.ABRIR) abrirLaEmergencia(fila);
    setParametros((p) => sinParametro(p, 'alarma'), { replace: true });
  }, [estado, senalada, emergencias, soloSinAtender, setParametros, abrirLaEmergencia]);

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    // Aparte de la lista: si falla, las emergencias se ven igual.
    recargarAcciones();
    try {
      const { emergencias: filas } = await llamarApiEmergencias(
        soloSinAtender ? '/?estado=sin_atender' : '/',
      );
      setEmergencias(filas || []);
      setEstado('listo');
    } catch (err) {
      setError(mensajeDeError(err, t));
      setEstado('error');
    }
  }, [t, soloSinAtender, recargarAcciones]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  // Las dos maneras de filtrar: en la cabecera propia o, adentro de Guardias, en una barra sin título.
  const filtros = (
    <>
      <Button variant={soloSinAtender ? 'primary' : 'secondary'} onClick={() => setSoloSinAtender(true)}>
        {t.emergencias.filtro_sin_atender}
      </Button>
      <Button variant={soloSinAtender ? 'secondary' : 'primary'} onClick={() => setSoloSinAtender(false)}>
        {t.emergencias.filtro_todas}
      </Button>
    </>
  );

  return (
    <div>
      {incrustada ? (
        <div className="guardias-barra-vistas">
          <div className="guardias-filtros">{filtros}</div>
        </div>
      ) : (
        <Cabecera titulo={t.emergencias.titulo}>{filtros}</Cabecera>
      )}
      {tomas.errorDeLaToma && <Alert variant="error">{mensajeDeError(tomas.errorDeLaToma, t)}</Alert>}

      <section className="panel-tarjeta tarjeta-desplazable">
        <div className="panel-tarjeta-titulo">
          <h2>{soloSinAtender ? t.emergencias.filtro_sin_atender : t.emergencias.filtro_todas}</h2>
        </div>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && emergencias.length === 0}
        recargar={recargar}
      >
        <table className="panel-tabla">
          <thead>
            <tr>
              <th>{t.emergencias.col_momento}</th>
              <th>{t.alarmas.emergencia}</th>
              <th>{t.emergencias.col_turno_guardia}</th>
              <th>{t.emergencias.col_asistente}</th>
              <th>{t.emergencias.col_estado}</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {emergencias.map((emergencia) => (
              <tr key={emergencia.id} {...propsDeFilaQueAbre(() => abrirLaEmergencia(emergencia))}>
                <td>
                  <b>{fechaVisible(diaDelMomento(emergencia.reportado_at), locale)}</b>
                  <div className="panel-mini">{horaDelMomento(emergencia.reportado_at, locale)}</div>
                </td>
                <td>{nombreDe(emergencia.situacion)}</td>
                <td>
                  {emergencia.turno_guardia
                    ? `${fechaVisible(emergencia.turno_guardia.fecha, locale)} ${horaCorta(emergencia.turno_guardia.hora_inicio)}`
                    : '—'}
                </td>
                <td>{emergencia.turno_guardia?.asistente || '—'}</td>
                <td>
                  <span className={claseBadge(emergencia.atendida_at ? 'atendida' : 'sin_atender')}>
                    {emergencia.atendida_at
                      ? t.emergencias.estado_atendida
                      : t.emergencias.estado_sin_atender}
                  </span>
                </td>
                <td>
                  <div className="seguimiento-celda-acciones">
                    {!emergencia.atendida_at && (
                      <>
                        <AccionesDeAlarma
                          tipo={TIPOS_DE_ALARMA.EMERGENCIA}
                          referenciaId={emergencia.id}
                          acciones={acciones}
                          laTieneOtraPersona={tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.EMERGENCIA, emergencia.id)}
                        />
                        <LaTomoYo tipo={TIPOS_DE_ALARMA.EMERGENCIA} referenciaId={emergencia.id} {...tomas} />
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </EstadoLista>
      </section>

      {seleccionada && (
        <DetalleDeEmergencia
          emergencia={seleccionada}
          situacion={seleccionada.situacion && nombreDe(seleccionada.situacion)}
          acciones={acciones}
          laTieneOtraPersona={tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.EMERGENCIA, seleccionada.id)}
          onClose={() => setSeleccionada(null)}
          onAtendida={() => {
            setSeleccionada(null);
            recargar();
            tomas.recargar();
            recargarSinAtender();
          }}
        />
      )}
    </div>
  );
}

/* El detalle, que es lo único que no viajó por ningún mensaje, y la forma de marcarla atendida.
   La nota es opcional: obligarla haría que quien está resolviendo algo urgente tenga que
   escribir antes de poder seguir. */
function DetalleDeEmergencia({ emergencia, situacion, acciones, laTieneOtraPersona, onClose, onAtendida }) {
  const modal = useModalAccesible(onClose);
  const { t, locale } = useLocale();
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function marcarAtendida() {
    setGuardando(true);
    setError(null);
    try {
      await llamarApiEmergencias(`/${emergencia.id}/atencion`, {
        method: 'POST',
        body: JSON.stringify({ nota }),
      });
      onAtendida();
    } catch (err) {
      setError(mensajeDeError(err, t));
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h2 id={modal.idTitulo}>{t.emergencias.detalle_titulo}</h2>

        {error && <Alert variant="error">{error}</Alert>}

        {situacion && <p><b>{situacion}</b></p>}

        <p className="panel-explicacion">
          {fechaVisible(diaDelMomento(emergencia.reportado_at), locale)}{' '}
          {horaDelMomento(emergencia.reportado_at, locale)}
          {emergencia.turno_guardia?.asistente ? ` — ${emergencia.turno_guardia.asistente}` : ''}
          {emergencia.turno_guardia?.paciente ? ` — ${emergencia.turno_guardia.paciente}` : ''}
        </p>

        {emergencia.detalle && <p style={{ whiteSpace: 'pre-wrap' }}>{emergencia.detalle}</p>}

        {/* A quién llama Coordinación: el Contratante, con cada teléfono listo para marcar. Si
            quien mira no tiene permiso para ver Personas, el Backend no lo manda y no se muestra. */}
        {emergencia.turno_guardia?.contratante && (
          <p>
            <b>{t.emergencias.contratante}:</b> {emergencia.turno_guardia.contratante.nombre}
            {emergencia.turno_guardia.contratante.telefonos.length === 0
              ? ` — ${t.emergencias.contratante_sin_telefono}`
              : emergencia.turno_guardia.contratante.telefonos.map((telefono) => (
                  <span key={telefono}>
                    {' — '}
                    <a href={`tel:${telefono.replace(/[^\d+]/g, '')}`}>{telefono}</a>
                  </span>
                ))}
          </p>
        )}

        {!emergencia.atendida_at && (
          <div className="seguimiento-celda-acciones">
            <AccionesDeAlarma
              tipo={TIPOS_DE_ALARMA.EMERGENCIA}
              referenciaId={emergencia.id}
              acciones={acciones}
              laTieneOtraPersona={laTieneOtraPersona}
            />
          </div>
        )}

        {emergencia.atendida_at ? (
          <Alert variant="info">
            <p>
              {t.emergencias.atendida_el} {fechaVisible(diaDelMomento(emergencia.atendida_at), locale)}{' '}
              {horaDelMomento(emergencia.atendida_at, locale)}
            </p>
            {emergencia.atendida_nota && <p>{emergencia.atendida_nota}</p>}
          </Alert>
        ) : (
          <FormField
            label={t.emergencias.campo_nota}
            name="nota"
            type="textarea"
            rows={4}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
            disabled={guardando}
          />
        )}

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>
            {t.comun.cerrar}
          </Button>
          {!emergencia.atendida_at && !laTieneOtraPersona && (
            <Button onClick={marcarAtendida} disabled={guardando}>
              {guardando ? t.comun.guardando : t.emergencias.marcar_atendida}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
