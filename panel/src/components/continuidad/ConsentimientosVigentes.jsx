import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { supabase } from '../../lib/supabaseClient';
import { EstadoLista } from '../layout/EstadoLista';
import { diaDelMomento, horaDelMomento } from '../../lib/horarios';
import { con } from '../../lib/textos';
import { mensajeDeError } from '../../lib/errores';
import '../../pages/seguimientoDeTurnosGuardia.css';
import { FICHA_NOMBRE, conSusFichas } from '../../lib/fichaDelPaciente';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';

/* LOS CONSENTIMIENTOS QUE TODAVÍA VALEN

   Un registro que no lee nadie no sirve de nada. Esta sección muestra los consentimientos cuyo
   plazo todavía no venció: son las casas donde, ahora mismo, el Cliente aceptó que la persona
   atendida quede sola un rato.

   NO SE PUEDE CERRAR NI EDITAR NADA DESDE ACÁ, Y ES A PROPÓSITO. Un consentimiento es el registro
   de una conversación que ya ocurrió: no se revoca apretando un botón en el Panel, se revoca
   hablando de nuevo con el Cliente, y eso es otro registro. Lo único que lo termina es que llegue
   su hora.

   LOS VENCIDOS NO SE MUESTRAN. Ya no hay nada que hacer con ellos y llenarían la pantalla. Siguen
   escritos: lo que se mira acá es lo que está pasando hoy, no el archivo. */

const TABLA = 'consentimientos_paciente_solo';

export function ConsentimientosVigentes() {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [filas, setFilas] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    try {
      const { data, error: errorConsentimientos } = await supabase
        .from(TABLA)
        .select('id, paciente_id, persona_id, medio, desde_at, hasta_at, nota')
        .eq('prestadora_id', prestadoraId)
        .gte('hasta_at', new Date().toISOString())
        .order('hasta_at', { ascending: true });
      if (errorConsentimientos) throw errorConsentimientos;

      const registros = data ?? [];
      const ids = [...new Set(registros.map((c) => c.paciente_id).filter(Boolean))];
      const idsPersonas = [...new Set(registros.map((c) => c.persona_id).filter(Boolean))];
      // Los nombres se piden aparte porque la fila guarda los identificadores: el del Paciente y
      // el de la persona de Contactos que aceptó. Uno que no vuelva no se inventa: se dibuja un
      // guión.
      const [{ data: pacientes, error: errorPacientes }, { data: personas, error: errorPersonas }] = await Promise.all([
        ids.length
          ? supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).in('id', ids)
          : { data: [], error: null },
        idsPersonas.length
          ? supabase.from('personas').select('id, nombre_visible').in('id', idsPersonas)
          : { data: [], error: null },
      ]);
      if (errorPacientes) throw errorPacientes;
      if (errorPersonas) throw errorPersonas;
      const nombresPorId = Object.fromEntries(conSusFichas(pacientes).map((p) => [p.id, p.nombre]));
      const personasPorId = Object.fromEntries((personas ?? []).map((p) => [p.id, p.nombre_visible]));

      setFilas(registros.map((c) => ({
        ...c,
        paciente_nombre: nombresPorId[c.paciente_id] || '—',
        quien_nombre: personasPorId[c.persona_id] || '—',
      })));
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t));
      setEstado('error');
    }
  }, [prestadoraId, t]);

  useEffect(() => { recargar(); }, [recargar]);

  return (
    <>
      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.continuidad.consentimientos_titulo}</h2>
        </div>
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && filas.length === 0}
        recargar={recargar}
        mensajeVacio={t.continuidad.consentimientos_vacio}
      >
        {filas.map((c) => (
          <div key={c.id} className="panel-fila-alerta seguimiento-fila">
            <div>
              <b>{t.continuidad.col_paciente}: {c.paciente_nombre}</b>
              <span className="panel-mini">{t.continuidad.paciente_solo_quien}: {c.quien_nombre}</span>
              <span className="panel-mini">
                {t.continuidad.paciente_solo_medio}:{' '}
                {t.continuidad[`paciente_solo_medio_${c.medio}`] ?? t.continuidad.paciente_solo_medio_desconocido}
              </span>
              {/* Hasta cuándo vale, que es lo único que hay que mirar para saber si todavía
                  alcanza. Con día y hora: un plazo de ocho horas dicho sólo por el día no dice
                  nada. */}
              <div className="panel-turno-guardia-alerta">
                {con(t.continuidad.consentimientos_vale_hasta, {
                  dia: diaDelMomento(c.hasta_at) || '—',
                  hora: horaDelMomento(c.hasta_at, locale) || '—',
                })}
              </div>
              {c.nota && <span className="panel-mini">{t.continuidad.paciente_solo_nota}: {c.nota}</span>}
            </div>
          </div>
        ))}
      </EstadoLista>
      </section>
    </>
  );
}
