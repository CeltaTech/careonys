import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { claseDelRenglon, idDelRenglon, useAlarmaSenalada } from '../../hooks/useAlarmaSenalada';
import { useAuth } from '../../context/AuthContext';
import { useEmpresa } from '../../context/EmpresaContext';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { supabase } from '../../lib/supabaseClient';
import { EstadoLista } from '../layout/EstadoLista';
import { Button } from '../ui/Button';
import { FormField } from '../ui/FormField';
import { Alert } from '../ui/Alert';
import { cargarPacientesDeTurnosGuardia, conPacientes, pacientesDeTurnoGuardia } from '../../lib/pacientesDeTurnoGuardia';
import { diaDelMomento } from '../../lib/horarios';
import { fechaYHorarioDelTurno } from '../../lib/fechaYHorarioDelTurno';
import { con } from '../../lib/textos';
import { mensajeDeError } from '../../lib/errores';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import {
  esDefectoGrave,
  horasHastaElTurnoGuardia,
  revisarCierre,
  valorDelFinal,
} from '../../lib/incidenteTurnoGuardiaSinCubrir';
import { useFinalesTurnoGuardiaSinCubrir } from '../../hooks/useFinalesTurnoGuardiaSinCubrir';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { useAlarmasTomadas } from '../../hooks/useAlarmasTomadas';
import { LaTomoYo } from './LaTomoYo';
import { AccionesDeAlarma } from './AccionesDeAlarma';
import { TIPOS_DE_ALARMA } from '../../lib/alarmasTomadas';
import { ORIGENES } from '../../lib/pacienteSolo';
import { LoQuePasoEnLaCasa } from './LoQuePasoEnLaCasa';
import { propsDelRenglonQueActua } from '../../lib/filaQueAbre';
import '../../pages/seguimientoDeTurnosGuardia.css';
import { FICHA_NOMBRE, conSusFichas } from '../../lib/fichaDelPaciente';
import { AsignarTurnoGuardiaModal } from '../turnos_guardia/AsignarTurnoGuardiaModal';

/* LOS TURNOS QUE QUEDARON SIN NADIE, Y POR QUÉ NO SE VAN SOLOS DE ACÁ

   Un turno sin Asistente asignado produce un mensaje, y el mensaje se termina cuando se manda. Esta
   sección muestra la otra mitad: el turno queda abierto hasta que una persona diga cómo terminó.
   Quien abre y quien insiste es el backend; quien cierra a mano es quien coordina.

   EL FINAL QUE SE ELIGE NO ES UN TRÁMITE. Que nadie haya ido, o que la persona atendida haya
   quedado sola, no es una variante de «se cubrió»: es un defecto grave que no se pudo solucionar,
   y así queda escrito. Por eso esos finales traen un cartel antes de guardarlos, y no se esconden
   detrás de una lista igual a las otras. Cuál de ellos es una falla lo dice el catálogo de cada
   Prestadora, porque un final que inventó ella no está en ninguna lista del código.

   Y LA LISTA DE FINALES ES DE ELLA. Sale de `finales_turno_guardia_sin_cubrir`, no está escrita acá. Nace
   con los que trae el producto y a partir de ahí ella saca, apaga y agrega los suyos. Uno de los
   que trae —«se resolvió de otra manera»— pide escribir qué se hizo, y existe porque la destreza
   de quien coordina no entra en ninguna lista.

   LO QUE CIERRA SOLO NO APARECE ACÁ. Si apareció una Asistente asignada, o el turno se canceló,
   el backend lo cierra sin preguntar: eso ya está escrito en la base. Lo que nadie puede saber
   mirando la base es cómo se arregló la casa esa noche. */

const TABLA = 'incidentes_turno_guardia_sin_cubrir';

export function TurnosGuardiaSinCubrirAbiertos({ acciones }) {
  const { t, locale } = useLocale();
  const [abiertos, setAbiertos] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const senalada = useAlarmaSenalada(estado === 'listo');
  const [error, setError] = useState(null);
  const [cerrando, setCerrando] = useState(null);
  const [asignando, setAsignando] = useState(null);
  const tomas = useAlarmasTomadas();
  const prestadoraId = usePrestadoraActual();
  // Las horas que faltan para cada turno se cuentan con la zona horaria de la Prestadora.
  const zona = useEmpresa().empresa?.zona_horaria;

  const recargar = useCallback(async () => {
    if (!prestadoraId) return;
    setEstado('cargando');
    setError(null);
    try {
      const { data, error: errorIncidentes } = await supabase
        .from(TABLA)
        .select('id, turno_guardia_id, abierto_at, veces_recordado')
        .eq('prestadora_id', prestadoraId)
        .is('resuelto_at', null)
        .order('abierto_at', { ascending: true });
      if (errorIncidentes) throw errorIncidentes;

      const filas = data ?? [];
      const idsTurnosGuardia = [...new Set(filas.map((f) => f.turno_guardia_id).filter(Boolean))];
      const { data: turnos_guardia, error: errorTurnosGuardia } = idsTurnosGuardia.length
        ? await supabase
            .from('turnos_guardia')
            // La modalidad, los días que dura y la serie hacen falta para proponer a quién asignarlo.
            .select('id, asistente_id, paciente_id, serie_id, estado, fecha, hora_inicio, hora_fin, dias_hasta_el_fin, canal_modalidad')
            .in('id', idsTurnosGuardia)
        : { data: [], error: null };
      if (errorTurnosGuardia) throw errorTurnosGuardia;

      const mapaPacientes = await cargarPacientesDeTurnosGuardia(idsTurnosGuardia);

      // Los nombres se piden aparte porque el vínculo guarda ids. Un Paciente cuyo nombre no
      // vuelva no se inventa: `conPacientes` lo deja en nulo y acá se dibuja un guión.
      const idsPacientes = [
        ...new Set((turnos_guardia ?? []).flatMap((g) => pacientesDeTurnoGuardia(g, mapaPacientes))),
      ];
      const { data: nombres, error: errorPacientes } = idsPacientes.length
        ? await supabase.from('pacientes').select(`id, ${FICHA_NOMBRE}`).in('id', idsPacientes)
        : { data: [], error: null };
      if (errorPacientes) throw errorPacientes;
      const nombresPorId = Object.fromEntries(conSusFichas(nombres).map((p) => [p.id, p.nombre]));

      // Un turno puede atender a más de un Paciente; se nombran todos.
      const porId = new Map(
        conPacientes(turnos_guardia ?? [], mapaPacientes, nombresPorId).map((g) => [g.id, g])
      );

      setAbiertos(
        filas.map((f) => {
          const turno_guardia = porId.get(f.turno_guardia_id) ?? null;
          return {
            ...f,
            turno_guardia,
            pacientes: turno_guardia?.pacientes ?? [],
            horas: turno_guardia ? horasHastaElTurnoGuardia(turno_guardia, new Date(), zona) : null,
          };
        })
      );
      setEstado('listo');
    } catch (e) {
      setError(mensajeDeError(e, t));
      setEstado('error');
    }
  }, [prestadoraId, zona, t]);

  useEffect(() => { recargar(); }, [recargar]);

  return (
    <>
      <section className="panel-tarjeta">
        <div className="panel-tarjeta-titulo">
          <h2>{t.continuidad.turnos_guardia_vacios_titulo}</h2>
        </div>
      {tomas.errorDeLaToma && <Alert variant="error">{mensajeDeError(tomas.errorDeLaToma, t)}</Alert>}
      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && abiertos.length === 0}
        recargar={recargar}
      >
        {abiertos.map((i) => (
          <div
            key={i.id}
            id={idDelRenglon(i.id)}
            {...propsDelRenglonQueActua(
              tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, i.id) || tomas.trabajando === i.id
                ? null
                : () => {
                    if (i.turno_guardia) setAsignando(i);
                    else setCerrando(i);
                    tomas.tomarAlActuar(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, i.id);
                  },
              claseDelRenglon('panel-fila-alerta seguimiento-fila', i.id, senalada),
            )}
          >
            <div>
              <b>
                {fechaYHorarioDelTurno(i.turno_guardia, locale)}
              </b>
              <span className="panel-mini">
                {t.continuidad.col_paciente}:{' '}
                {i.pacientes.map((p) => p.nombre).filter(Boolean).join(', ') || '—'}
              </span>
              {/* Cuánto falta, o cuánto hace que tenía que haber empezado. Son la misma cuenta y
                  se dicen distinto a propósito: una pide apurarse, la otra ya es una falla. */}
              {i.horas !== null && (
                <div className="panel-turno-guardia-alerta">
                  {i.horas >= 0
                    ? con(t.continuidad.turnos_guardia_vacios_empieza_en, { n: Math.round(i.horas) })
                    : con(t.continuidad.turnos_guardia_vacios_empezo_hace, { n: Math.round(-i.horas) })}
                </div>
              )}
              <span className="panel-mini">
                {t.continuidad.turnos_guardia_vacios_abierto_desde}: {diaDelMomento(i.abierto_at) || '—'}
              </span>
              <span className="panel-mini">
                {con(t.continuidad.turnos_guardia_vacios_recordatorios, { n: i.veces_recordado ?? 0 })}
              </span>
            </div>
            <div className="seguimiento-acciones">
              {/* Tocar el texto del renglón abre la asignación, con quien está libre primero. El
                  turno sigue abierto hasta que el Asistente lo acepte, y ahí lo cierra el backend.
                  Cerrarlo sin cubrir es la otra salida y conserva su botón. */}
              {i.turno_guardia && !tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, i.id) && (
                <Button variant="secondary" onClick={() => { setCerrando(i); tomas.tomarAlActuar(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, i.id); }} disabled={tomas.trabajando === i.id}>{t.continuidad.turnos_guardia_vacios_cerrar}</Button>
              )}
              <AccionesDeAlarma
                tipo={TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR}
                referenciaId={i.id}
                acciones={acciones}
                laTieneOtraPersona={tomas.laTieneOtraPersona(TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR, i.id)}
              />
              {/* Asignarlo o cerrarlo toma la alarma: mientras tanto el recordatorio no le llega a
                  los demás, y el renglón dice quién lo está atendiendo. */}
              <LaTomoYo tipo={TIPOS_DE_ALARMA.TURNO_GUARDIA_SIN_CUBRIR} referenciaId={i.id} {...tomas} />
              {/* Los dos hechos que pueden haber pasado en esa casa. Ninguno cierra el turno:
                  registrarlos no lo cuenta como cubierto, y por eso están al lado del botón de
                  cerrar y no adentro de él. */}
              <LoQuePasoEnLaCasa
                turnoGuardiaId={i.turno_guardia_id}
                pacientes={i.pacientes}
                origen={ORIGENES.TURNO_GUARDIA_SIN_CUBRIR}
                incidenteId={i.id}
                alRegistrar={recargar}
              />
            </div>
          </div>
        ))}
      </EstadoLista>
      </section>

      {cerrando && (
        <CerrarTurnoGuardiaVacio
          incidente={cerrando}
          onClose={() => setCerrando(null)}
          onCerrado={() => { setCerrando(null); recargar(); }}
        />
      )}

      {asignando && (
        <AsignarTurnoGuardiaModal
          turnoGuardia={asignando.turno_guardia}
          pacientes={asignando.pacientes}
          onClose={() => setAsignando(null)}
          onAsignado={() => { setAsignando(null); recargar(); }}
        />
      )}
    </>
  );
}

/* CERRAR EL EXPEDIENTE DICIENDO CÓMO TERMINÓ

   La lista de finales no está escrita acá: sale del catálogo de esta Prestadora. Uno de ellos —«se
   resolvió de otra manera»— obliga a escribir qué se hizo, y existe justamente porque la destreza
   de quien coordina no entra en ninguna lista.

   EL NOMBRE VISIBLE SALE DE DOS LADOS. Un final que trajo el producto tiene clave y su texto está
   en las traducciones; uno que escribió la Prestadora se muestra tal cual, sin traducir, porque lo
   escribió ella en su idioma. */
function CerrarTurnoGuardiaVacio({ incidente, onClose, onCerrado }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const { usuario } = useAuth();
  const prestadoraId = usePrestadoraActual();
  const confirmarDestructivo = useConfirmarDestructivo();
  const finales = useFinalesTurnoGuardiaSinCubrir(prestadoraId);
  const [elegido, setElegido] = useState('');
  const [detalle, setDetalle] = useState('');
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  // Ninguno viene elegido de arranque: el primero de la lista no es el final más probable, y
  // dejarlo puesto hace que un descuido cierre el expediente diciendo algo que no pasó.
  const fila = finales.filas.find((f) => valorDelFinal(f) === elegido) ?? null;
  const revision = revisarCierre({ fila, detalle });

  async function guardar() {
    if (!(await confirmarDestructivo(t.continuidad.turnos_guardia_vacios_confirmar_cerrar))) return;
    setGuardando(true);
    setError(null);
    try {
      const { error: errorUpdate } = await supabase
        .from(TABLA)
        .update({
          resuelto_at: new Date().toISOString(),
          resuelto_como: elegido,
          resuelto_detalle: detalle.trim() || null,
          resuelto_por: usuario?.id ?? null,
          nota: nota.trim() || null,
        })
        .eq('id', incidente.id);
      if (errorUpdate) throw errorUpdate;
      onCerrado();
    } catch (e) {
      setError(mensajeDeError(e, t));
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h3 id={modal.idTitulo}>{t.continuidad.turnos_guardia_vacios_como_termino}</h3>

        {finales.estado === 'cargando' && <p>{t.comun.cargando}</p>}
        {finales.estado === 'error' && <Alert variant="error">{finales.error}</Alert>}
        {/* Sin lista no hay nada que elegir, y eso no es una falla del sistema: es una Prestadora
            que apagó todos sus finales. Se dice, y se dice dónde se arregla. */}
        {finales.estado === 'vacio' && (
          <Alert variant="error">{t.continuidad.turnos_guardia_vacios_sin_finales}</Alert>
        )}

        {finales.estado === 'listo' && (
          <FormField
            label={t.continuidad.turnos_guardia_vacios_como_termino}
            name="como-termino"
            type="select"
            value={elegido}
            onChange={(e) => { setElegido(e.target.value); setDetalle(''); }}
            required
          >
            <option value="">{t.continuidad.turnos_guardia_vacios_elegir}</option>
            {finales.filas.map((f) => (
              <option key={f.id} value={valorDelFinal(f)}>
                {f.clave ? t.continuidad[`turnos_guardia_vacios_cierre_${f.clave}`] ?? f.clave : f.nombre}
              </option>
            ))}
          </FormField>
        )}

        {/* El cartel sale antes de guardar, no después: quien lo cierra tiene que saber qué está
            dejando escrito mientras todavía puede elegir otra cosa. */}
        {esDefectoGrave(fila) && (
          <Alert variant="error">{t.continuidad.turnos_guardia_vacios_defecto_grave}</Alert>
        )}

        {fila?.pide_detalle && (
          <FormField
            label={t.continuidad.turnos_guardia_vacios_detalle}
            name="detalle-cierre"
            type="textarea"
            value={detalle}
            onChange={(e) => setDetalle(e.target.value)}
            required
          />
        )}

        <FormField
          label={t.continuidad.turnos_guardia_vacios_nota}
          name="nota-cierre"
          type="textarea"
          value={nota}
          onChange={(e) => setNota(e.target.value)}
        />

        {error && <Alert variant="error">{error}</Alert>}

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>
            {t.comun.cancelar}
          </Button>
          <Button onClick={guardar} disabled={guardando || !revision.ok}>
            {t.continuidad.turnos_guardia_vacios_guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}
