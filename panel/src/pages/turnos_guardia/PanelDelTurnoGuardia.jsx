import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { textoDelMotivo } from '../../lib/textoDelMotivo';
import { mensajeDeError } from '../../lib/errores';
import { fechaYHoraDelMomento } from '../../lib/horarios';
import { claseBadgeTono, TONO } from '../../lib/tonos';
import { grupoDe } from '../../lib/sugerenciasDeAsistentes';
import { useSugerenciasDeAsistentes } from '../../hooks/useSugerenciasDeAsistentes';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { Button } from '../../components/ui/Button';
import { TurnoGuardiaAcciones } from './TurnoGuardiaAcciones';
import { aQuienesNoSugerir } from '../../lib/asignadoDelTurno';
import { ESTADO_EN_CURSO } from '../../lib/turnoGuardiaSinCerrar';
import { cargarHistorialDelTurnoGuardia } from './historialDelTurnoGuardia';
import { asignacionVigenteFueraDeLaSugerencia, fueraDeLaSugerencia } from './semanaDeGuardias';

/* EL PANEL DEL TURNO DE GUARDIA, A LA DERECHA DE LA SEMANA

   Se abre al tocar un turno de guardia y queda en la dirección (`?turno=<id>`). De arriba hacia
   abajo: los datos del turno, las sugerencias de Asistentes con sus razones —se asigna con un
   clic—, las acciones de siempre y la historia del turno.

   No guarda nada por su cuenta: asignar pasa por la misma reasignación de la página, con su
   pedido de confirmación y su «Asignar igual»; las demás acciones son las de
   `TurnoGuardiaAcciones`.

   «Asignado fuera de la sugerencia» se calcula al asignar, comparando contra las sugerencias que
   se veían, y la base lo guarda en la asignación. La marca que se ve sale de la historia del
   turno: la de la asignación vigente, que es la más reciente. */

const ESTADO_QUE_PIDE_MOTIVO = 'ausente';

export function PanelDelTurnoGuardia({
  turno_guardia,
  nombreDeAsistente,
  onClose,
  onReasignar,
  onActualizada,
  // Cuántas veces se pidió abrir este turno de guardia: volver a pedirlo con el panel ya abierto
  // lo arma de nuevo, y un turno sin cerrar vuelve a mostrar la ventana de cierre.
  vez = 0,
}) {
  const { t, locale } = useLocale();
  const tv = t.guardias_v2;

  useEffect(() => {
    const alPresionar = (e) => {
      if (e.key === 'Escape' && !document.querySelector('.panel-modal')) onClose();
    };
    document.addEventListener('keydown', alPresionar);
    return () => document.removeEventListener('keydown', alPresionar);
  }, [onClose]);

  const idsHuecos = useMemo(() => [turno_guardia.id], [turno_guardia.id]);
  const { asistente_id, pendiente_asistente_id } = turno_guardia;
  const excluir = useMemo(
    () => aQuienesNoSugerir({ asistente_id, pendiente_asistente_id }),
    [asistente_id, pendiente_asistente_id],
  );

  // Con la ventana angosta el panel queda debajo de la semana: al abrir un turno se lo trae a la vista.
  const raiz = useRef(null);
  useEffect(() => {
    raiz.current?.scrollIntoView({ block: 'nearest' });
  }, [turno_guardia.id, vez]);
  const sugerencias = useSugerenciasDeAsistentes({
    idsHuecos,
    servicioId: turno_guardia.servicio_id ?? null,
    turnoGuardiaId: turno_guardia.id,
    excluir,
  });
  const { candidatos, advertenciasDe } = sugerencias;
  const [asignandoA, setAsignandoA] = useState(null);
  const historial = useHistorialDelTurno(turno_guardia.id);
  const recargarHistorial = historial.cargar;
  const fueraDeSugerencia = asignacionVigenteFueraDeLaSugerencia(historial.eventos);

  // La misma reasignación de la página, con la marca de si salió de la sugerencia y con las
  // advertencias que se veían, que la base guarda. Después, la historia se vuelve a leer para mostrar la asignación nueva.
  const reasignar = useCallback(
    async (turnoGuardiaId, asistenteId, fecha, motivo) => {
      const fuera = fueraDeLaSugerencia(candidatos, asistenteId);
      const salioBien = await onReasignar(turnoGuardiaId, asistenteId, fecha, motivo, fuera, advertenciasDe(asistenteId));
      if (salioBien) recargarHistorial();
      return salioBien;
    },
    [candidatos, advertenciasDe, onReasignar, recargarHistorial],
  );

  async function asignar(asistenteId) {
    setAsignandoA(asistenteId);
    try {
      await reasignar(turno_guardia.id, asistenteId, turno_guardia.fecha, '');
    } finally {
      setAsignandoA(null);
    }
  }

  // Un turno de guardia en curso ya tiene a su Asistente trabajando: sugerir a otro no corresponde.
  const enCurso = turno_guardia.estado === ESTADO_EN_CURSO;
  const sePuedeAsignarConUnClic = turno_guardia.estado !== ESTADO_QUE_PIDE_MOTIVO;
  const motivo = (m) => textoDelMotivo(t.turnos_guardia.cobertura_panel, m, locale);

  const sugerenciasDelTurno = (
    <section className="guardias-panel-seccion" aria-labelledby="guardias-sugerencias">
      <h3 id="guardias-sugerencias">{tv.sugerencias}</h3>
      <EstadoLista
        estado={sugerencias.estado}
        error={sugerencias.error}
        vacio={sugerencias.estado === 'vacio'}
        recargar={sugerencias.recargar}
        mensajeVacio={tv.sugerencias_vacias}
      >
        <ul className="guardias-candidatas">
          {sugerencias.candidatos.map((c) => {
            const grupo = grupoDe(c);
            const aFavor = (c.aFavor ?? []).map(motivo).filter(Boolean);
            const enContra = (c.enContra ?? []).map(motivo).filter(Boolean);
            return (
              <li key={c.asistente.id} className="guardias-candidata" data-grupo={grupo}>
                <div className="guardias-candidata-cabecera">
                  <span className="guardias-iniciales" aria-hidden="true">{iniciales(c.asistente.nombre)}</span>
                  <b className="guardias-candidata-nombre">{c.asistente.nombre}</b>
                  {grupo === 1 && <span className={claseBadgeTono(TONO.ATENCION)}>{tv.con_advertencias}</span>}
                  {grupo === 2 && <span className={claseBadgeTono(TONO.NEUTRO)}>{tv.no_disponible}</span>}
                </div>
                {aFavor.length > 0 && (
                  <div className="guardias-razones">
                    <span className="panel-mini">{tv.a_favor}</span>
                    <ul>{aFavor.map((texto) => <li key={texto}>{texto}</li>)}</ul>
                  </div>
                )}
                {enContra.length > 0 && (
                  <div className="guardias-razones guardias-razones-en-contra">
                    <span className="panel-mini">{tv.en_contra}</span>
                    <ul>{enContra.map((texto) => <li key={texto}>{texto}</li>)}</ul>
                  </div>
                )}
                {sePuedeAsignarConUnClic && (
                  <Button
                    variant={grupo === 0 ? 'primary' : 'secondary'}
                    onClick={() => asignar(c.asistente.id)}
                    disabled={asignandoA !== null || grupo === 2}
                  >
                    {asignandoA === c.asistente.id ? tv.asignando : tv.asignar}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      </EstadoLista>
    </section>
  );

  return (
    <aside ref={raiz} className="guardias-panel" aria-labelledby="guardias-panel-titulo">
      <div className="guardias-panel-cabecera">
        <h2 id="guardias-panel-titulo">{t.turnos_guardia.detalle.titulo}</h2>
        <button type="button" className="guardias-panel-cerrar" onClick={onClose} aria-label={tv.cerrar_panel}>
          ×
        </button>
      </div>

      {fueraDeSugerencia && (
        <p className="guardias-fuera-de-sugerencia">
          <span className={claseBadgeTono(TONO.ATENCION)}>{tv.fuera_de_la_sugerencia}</span>
        </p>
      )}

      <TurnoGuardiaAcciones
        key={`${turno_guardia.id}-${vez}`}
        turno_guardia={turno_guardia}
        onReasignar={reasignar}
        onClose={onClose}
        onActualizada={onActualizada}
        enPanel
        antesDeLasAcciones={enCurso ? null : sugerenciasDelTurno}
      />

      <HistorialDelTurno historial={historial} nombreDeAsistente={nombreDeAsistente} locale={locale} />
    </aside>
  );
}

function iniciales(nombre) {
  return (nombre ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((parte) => parte[0].toUpperCase())
    .join('');
}

// La historia del turno, leída una vez para la lista y para la marca de la asignación vigente.
function useHistorialDelTurno(turnoGuardiaId) {
  const { t } = useLocale();
  const textoDeError = t.guardias_v2.historial_error;
  const [carga, setCarga] = useState({ estado: 'cargando', error: null, eventos: [] });

  const cargar = useCallback(async () => {
    setCarga({ estado: 'cargando', error: null, eventos: [] });
    try {
      const eventos = await cargarHistorialDelTurnoGuardia(turnoGuardiaId);
      setCarga({ estado: eventos.length ? 'listo' : 'vacio', error: null, eventos });
    } catch (err) {
      setCarga({ estado: 'error', error: mensajeDeError(err, t) || textoDeError, eventos: [] });
    }
  }, [turnoGuardiaId, t, textoDeError]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  return useMemo(() => ({ ...carga, cargar }), [carga, cargar]);
}

function HistorialDelTurno({ historial: carga, nombreDeAsistente, locale }) {
  const { t } = useLocale();
  const tv = t.guardias_v2;
  const cargar = carga.cargar;

  return (
    <section className="guardias-panel-seccion" aria-labelledby="guardias-historial">
      <h3 id="guardias-historial">{tv.historial}</h3>
      <EstadoLista
        estado={carga.estado}
        error={carga.error}
        vacio={carga.estado === 'vacio'}
        recargar={cargar}
        mensajeVacio={tv.historial_vacio}
      >
        <ol className="guardias-historial">
          {carga.eventos.map((e) => (
            <li key={e.id}>
              <span>{con(tv.evento[e.clave], { asistente: nombreDeAsistente(e.asistenteId) })}</span>
              {e.motivo && <span className="panel-mini"> · {e.motivo}</span>}
              <span className="panel-mini guardias-historial-momento">{fechaYHoraDelMomento(e.momento, locale)}</span>
            </li>
          ))}
        </ol>
      </EstadoLista>
    </section>
  );
}
