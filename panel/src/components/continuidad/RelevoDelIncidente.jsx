import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { llamadorDe } from '../../lib/apiPanel';
import { mensajeDeError } from '../../lib/errores';
import { con } from '../../lib/textos';
import { textoDelMotivo } from '../../lib/textoDelMotivo';
import { horaDelMomento } from '../../lib/horarios';
import { claseBadgeTono, TONO } from '../../lib/tonos';
import { ETIQUETA_DEL_GRUPO } from '../../lib/configuracionDelRelevo';
import {
  aConvocar,
  claveDeLaRespuesta,
  minutosDe,
  sePuedeConvocar,
  sePuedeDescartar,
  sePuedeElegir,
  yaConsultados,
} from '../../lib/relevoDelIncidente';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Alert';
import { EstadoLista } from '../layout/EstadoLista';

const llamarApi = llamadorDe('/relevo');

/* LOS CANDIDATOS PARA EL RELEVO DE UNA ALARMA, en Continuidad.
   ==========================================================================

   El backend arma la lista ordenada de todo el Padrón, con lo que cada uno tiene a favor y en
   contra, sin escribirle a nadie. El Coordinador marca a quiénes convocar y aprieta Convocar.
   Debajo llegan las respuestas, con los minutos que escribió el relevo y los que calcula el GPS,
   uno al lado del otro. Elige a uno, descarta una respuesta, o mantiene al titular.

   `puedeActuar` lo decide Continuidad con la misma regla que «Resolver»: quien no puede resolver
   el incidente ve la lista pero no convoca ni elige.

   `latido` cambia cada vez que Continuidad se actualiza sola. Con cada cambio esta lista se vuelve
   a pedir sin mostrar «cargando»; si esa vuelta falla, queda lo que ya se veía. */
export function RelevoDelIncidente({ incidenteId, puedeActuar, latido, onResuelto }) {
  const { t, locale } = useLocale();
  const tc = t.continuidad;
  const confirmar = useConfirmarDestructivo();
  const [datos, setDatos] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [errorDeCarga, setErrorDeCarga] = useState(null);
  const [error, setError] = useState(null);
  const [marcados, setMarcados] = useState(() => new Set());
  const [trabajando, setTrabajando] = useState(null);
  const enVueloRef = useRef(false);

  const cargar = useCallback(async (silencioso) => {
    if (enVueloRef.current) return;
    enVueloRef.current = true;
    if (!silencioso) {
      setEstado('cargando');
      setErrorDeCarga(null);
    }
    try {
      const respuesta = await llamarApi(`/${incidenteId}`);
      setDatos(respuesta);
      setEstado('listo');
    } catch (err) {
      if (!silencioso) {
        setErrorDeCarga(mensajeDeError(err, t));
        setEstado('error');
      }
    } finally {
      enVueloRef.current = false;
    }
  }, [incidenteId, t]);

  useEffect(() => {
    cargar(false);
  }, [cargar]);

  useEffect(() => {
    if (latido) cargar(true);
  }, [latido, cargar]);

  const candidatos = datos?.candidatos ?? [];
  const consultas = datos?.consultas ?? [];
  const nombreDe = (asistenteId) => candidatos.find((c) => c.asistenteId === asistenteId)?.nombre ?? '—';
  // Los motivos a favor y en contra se dicen con los mismos textos que la sugerencia de Asistentes
  // al asignar un turno. Un motivo sin texto no se muestra: no se inventa una frase.
  const textosDeMotivos = t.turnos_guardia.cobertura_panel;
  const motivo = (m) => textoDelMotivo(textosDeMotivos, m, locale);

  function marcar(asistenteId, marcado) {
    setMarcados((anterior) => {
      const nuevo = new Set(anterior);
      if (marcado) nuevo.add(asistenteId);
      else nuevo.delete(asistenteId);
      return nuevo;
    });
  }

  async function hacer(clave, accion) {
    setTrabajando(clave);
    setError(null);
    try {
      await accion();
      return true;
    } catch (err) {
      setError(mensajeDeError(err, t));
      return false;
    } finally {
      setTrabajando(null);
    }
  }

  async function convocar() {
    const asistenteIds = aConvocar(candidatos, marcados, consultas);
    if (asistenteIds.length === 0) return;
    const salio = await hacer('convocar', () =>
      llamarApi(`/${incidenteId}/convocar`, { method: 'POST', body: JSON.stringify({ asistenteIds }) }));
    if (salio) {
      setMarcados(new Set());
      cargar(true);
    }
  }

  async function descartar(consulta) {
    const salio = await hacer(consulta.id, () =>
      llamarApi(`/${incidenteId}/consultas/${consulta.id}/descartar`, { method: 'POST' }));
    if (salio) cargar(true);
  }

  async function elegir(consulta) {
    const texto = con(tc.relevo_confirmar_elegir, { nombre: nombreDe(consulta.asistenteId) });
    if (!(await confirmar({ texto, confirmar: tc.relevo_elegir }))) return;
    const salio = await hacer(consulta.id, () =>
      llamarApi(`/${incidenteId}/elegir`, { method: 'POST', body: JSON.stringify({ asistenteId: consulta.asistenteId }) }));
    if (salio) onResuelto?.();
  }

  async function mantenerTitular() {
    if (!(await confirmar({ texto: tc.relevo_confirmar_titular, confirmar: tc.relevo_mantener_titular }))) return;
    const salio = await hacer('titular', () =>
      llamarApi(`/${incidenteId}/elegir`, { method: 'POST', body: JSON.stringify({ titular: true }) }));
    if (salio) onResuelto?.();
  }

  const consultados = yaConsultados(consultas);
  const automatica = datos?.automatica;
  const ocupado = trabajando !== null;
  const hayParaConvocar = aConvocar(candidatos, marcados, consultas).length > 0;

  return (
    <div className="seguimiento-relevo">
      <EstadoLista estado={estado} error={errorDeCarga} vacio={false} recargar={() => cargar(false)}>
        {datos && (
          <>
            {error && <Alert variant="error">{error}</Alert>}
            {automatica && (
              <span className="panel-mini">
                {automatica.activa
                  ? con(tc.relevo_automatica_encendida, { modo: t.configuracion[`relevo_modo_${automatica.modo}`] ?? '' })
                  : tc.relevo_automatica_apagada}
              </span>
            )}

            <h3 className="seguimiento-subtitulo">{tc.relevo_titulo}</h3>
            {candidatos.length === 0 && <span className="panel-mini">{tc.relevo_vacio}</span>}
            {candidatos.map((c) => {
              const convocable = sePuedeConvocar(c, consultas);
              const aFavor = (c.aFavor ?? []).map(motivo).filter(Boolean);
              const enContra = (c.enContra ?? []).map(motivo).filter(Boolean);
              return (
                <div className="panel-fila-alerta" key={c.asistenteId}>
                  <label>
                    {puedeActuar && (
                      <input
                        type="checkbox"
                        checked={convocable && marcados.has(c.asistenteId)}
                        disabled={!convocable || ocupado}
                        onChange={(e) => marcar(c.asistenteId, e.target.checked)}
                      />
                    )}{' '}
                    <b>{c.nombre}</b>
                  </label>
                  <span className="panel-mini">
                    {ETIQUETA_DEL_GRUPO[c.grupo]?.(t) ?? ''}
                    {c.ponderacion !== null && c.ponderacion !== undefined ? ` · ${con(tc.relevo_ponderacion, { valor: c.ponderacion })}` : ''}
                    {consultados.has(c.asistenteId) ? ` · ${tc.relevo_ya_consultado}` : ''}
                  </span>
                  {(aFavor.length > 0 || enContra.length > 0) && (
                    <small>
                      {aFavor.map((texto) => (
                        <span key={texto}><span className={claseBadgeTono(TONO.EXITO)}>{texto}</span>{' '}</span>
                      ))}
                      {enContra.map((texto) => (
                        <span key={texto}><span className={claseBadgeTono(TONO.ATENCION)}>{texto}</span>{' '}</span>
                      ))}
                    </small>
                  )}
                </div>
              );
            })}
            {puedeActuar && candidatos.length > 0 && (
              <div className="seguimiento-acciones">
                <Button onClick={convocar} disabled={ocupado || !hayParaConvocar}>
                  {trabajando === 'convocar' ? tc.relevo_convocando : tc.relevo_convocar}
                </Button>
              </div>
            )}

            <h3 className="seguimiento-subtitulo">{tc.relevo_consultados_titulo}</h3>
            {consultas.length === 0 && <span className="panel-mini">{tc.relevo_consultados_vacio}</span>}
            {consultas.map((consulta) => {
              const indica = minutosDe(consulta.minutos_que_indica);
              const gps = minutosDe(consulta.minutos_por_gps);
              return (
                <div className="panel-fila-alerta seguimiento-fila" key={consulta.id}>
                  <div>
                    <b>{nombreDe(consulta.asistenteId)}</b>
                    <span className="panel-mini">
                      {tc[claveDeLaRespuesta(consulta)]}
                      {consulta.descartada_at ? ` · ${tc.relevo_descartada}` : ''}
                      {' · '}
                      {consulta.origen === 'automatica' ? tc.relevo_origen_automatica : tc.relevo_origen_coordinador}
                    </span>
                    {consulta.respuesta === 'disponible' && (
                      <span className="panel-mini">
                        {indica !== null ? con(tc.relevo_minutos_que_indica, { minutos: indica }) : ''}
                        {' · '}
                        {gps !== null ? con(tc.relevo_minutos_por_gps, { minutos: gps }) : tc.relevo_sin_gps}
                      </span>
                    )}
                    {!consulta.respuesta && consulta.plazo_vence_at && (
                      <span className="panel-mini">{con(tc.relevo_plazo_vence, { hora: horaDelMomento(consulta.plazo_vence_at, locale) })}</span>
                    )}
                  </div>
                  {puedeActuar && (
                    <div className="seguimiento-acciones">
                      {sePuedeElegir(consulta, candidatos) && (
                        <Button onClick={() => elegir(consulta)} disabled={ocupado}>{tc.relevo_elegir}</Button>
                      )}
                      {sePuedeDescartar(consulta) && (
                        <Button variant="secondary" onClick={() => descartar(consulta)} disabled={ocupado}>{tc.relevo_descartar}</Button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {puedeActuar && (
              <div className="seguimiento-acciones">
                <Button variant="secondary" onClick={mantenerTitular} disabled={ocupado}>{tc.relevo_mantener_titular}</Button>
              </div>
            )}
          </>
        )}
      </EstadoLista>
    </div>
  );
}
