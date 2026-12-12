import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabaseClient';
import { llamarApiPanel } from '../../lib/apiPanel';
import { Button } from '../ui/Button';
import { FormField } from '../ui/FormField';
import { Alert } from '../ui/Alert';
import { mensajeDeError } from '../../lib/errores';
import { useModalAccesible } from '../../hooks/useModalAccesible';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { SelectorDePersona } from '../personas/SelectorDePersona';
import { momentoDelCampo, momentoParaElCampo } from '../../lib/horarios';
import {
  MEDIOS_POSIBLES,
  puedeCargarPacienteSolo,
  revisarConsentimiento,
  revisarQuienSeQuedo,
} from '../../lib/pacienteSolo';

/* LO QUE PASÓ EN LA CASA CUANDO NO FUE NADIE

   Ninguno de los dos botones de acá termina el expediente del turno, y ninguno lo cuenta como
   cubierto: la Prestadora no mandó a quien tenía que mandar, y contarlo
   como prestado sería taparle su propia falla y cobrarle al Cliente un servicio que prestó ella.
   Cómo terminó el turno se elige aparte, al cerrarlo.

   POR QUÉ LOS DOS JUNTOS Y NO UNO SOLO. Son dos cosas distintas —en una no hay nadie en la casa,
   en la otra sí— y un mismo turno puede tener las dos: el Cliente aceptó que quedara solo un rato,
   y después igual se quedó alguien. Están juntos porque se cargan en el mismo momento y desde la
   misma pantalla, no porque sean lo mismo.

   EL CONSENTIMIENTO SE REGISTRA, NO SE PIDE. Acá no se le pregunta nada a nadie: se deja escrita
   una conversación que ya ocurrió, con quién se habló y hasta cuándo vale lo que aceptó. Por eso
   se pide el medio —después, si alguien lo discute, es lo único que permite reconstruirlo—.

   Y NO SALE NINGUNA ADVERTENCIA LEGAL. Si algún día hay que advertir algo sobre dejar sola a la
   persona atendida, el texto sale del documento legal de ese país y de ningún otro lado. Hoy
   ninguno lo dice, así que el producto registra el hecho y se calla. */

const TABLA_EXCEPCIONES = 'excepciones_de_relevo';

/**
 * Los dos botones, para un turno.
 *
 * @param {object} props
 * @param {string} props.turnoGuardiaId El turno del que cuelgan los dos hechos.
 * @param {Array} [props.pacientes] Los Pacientes del turno, con `id` y `nombre`. Un turno puede
 *   atender a más de uno, y el consentimiento es de una persona: por eso se pasan todos y se
 *   elige adentro, en vez de quedarse con el primero sin decirlo.
 * @param {string} props.origen Por cuál de los tres caminos el turno se quedó sin nadie.
 * @param {string} [props.incidenteId] El expediente del que salió, cuando hubo uno.
 * @param {Function} [props.alRegistrar] Para que quien llama recargue lo suyo.
 */
export function LoQuePasoEnLaCasa({ turnoGuardiaId, pacientes = [], origen, incidenteId, alRegistrar }) {
  const { t } = useLocale();
  const { usuario } = useAuth();
  const [abriendo, setAbriendo] = useState(null);

  const cerrar = () => setAbriendo(null);
  const listo = () => { setAbriendo(null); alRegistrar?.(); };
  const conId = pacientes.filter((p) => p?.id);

  return (
    <>
      {/* El consentimiento necesita saber de qué persona se habló; sin ninguna el botón no se
          ofrece, porque guardarlo sin Paciente dejaría un registro que no se puede leer. Y lo
          carga sólo el Coordinador: a la administración la base no se lo deja. */}
      {conId.length > 0 && puedeCargarPacienteSolo(usuario) && (
        <Button variant="secondary" onClick={() => setAbriendo('consentimiento')}>
          {t.continuidad.paciente_solo_boton}
        </Button>
      )}
      <Button variant="secondary" onClick={() => setAbriendo('quien_se_quedo')}>
        {t.continuidad.quien_se_quedo_boton}
      </Button>

      {abriendo === 'consentimiento' && (
        <RegistrarConsentimiento
          turnoGuardiaId={turnoGuardiaId}
          pacientes={conId}
          onClose={cerrar}
          onGuardado={listo}
        />
      )}
      {abriendo === 'quien_se_quedo' && (
        <RegistrarQuienSeQuedo
          turnoGuardiaId={turnoGuardiaId}
          origen={origen}
          incidenteId={incidenteId}
          onClose={cerrar}
          onGuardado={listo}
        />
      )}
    </>
  );
}

/** El primer momento que se propone es ahora, en el formato que entiende el campo de fecha y hora. */
function ahoraParaElCampo(desplazamientoEnHoras = 0) {
  const momento = new Date(Date.now() + desplazamientoEnHoras * 60 * 60 * 1000);
  // En el reloj de la Prestadora, que es el de la casa del Paciente, y no en hora universal.
  return momentoParaElCampo(momento);
}

/* `alGuardar`, cuando viene, corre después de anotar el hecho y antes de cerrar la ventana: es lo
   que usa el incidente de relevo para darse por resuelto con lo que se acaba de anotar. Si falla,
   el hecho ya quedó escrito, así que reintentar no lo vuelve a anotar: sólo repite ese paso. */
export function RegistrarConsentimiento({ turnoGuardiaId, pacientes, onClose, onGuardado, alGuardar }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const [anotado, setAnotado] = useState(false);
  const [pacienteId, setPacienteId] = useState(pacientes[0].id);
  const [personaId, setPersonaId] = useState(null);
  const [medio, setMedio] = useState(MEDIOS_POSIBLES[0]);
  const [desde, setDesde] = useState(() => ahoraParaElCampo());
  const [hasta, setHasta] = useState(() => ahoraParaElCampo(8));
  const [nota, setNota] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const datos = {
    persona_id: personaId,
    medio,
    desde_at: desde,
    hasta_at: hasta,
    nota,
  };
  const revision = revisarConsentimiento(datos);

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      if (!anotado) {
        // El permiso y el cierre del turno de guardia que se va son una sola operación, y la
        // base sólo la deja hacer al Coordinador que coordina el Servicio del turno.
        await llamarApiPanel(`/turnos-guardia/${turnoGuardiaId}/paciente-solo`, {
          method: 'POST',
          body: JSON.stringify({
            pacienteId,
            personaId,
            medio,
            desde: momentoDelCampo(desde).toISOString(),
            hasta: momentoDelCampo(hasta).toISOString(),
            nota: nota.trim() || null,
          }),
        });
        setAnotado(true);
      }
      if (alGuardar) await alGuardar();
      onGuardado();
    } catch (e) {
      setError(mensajeDeError(e, t));
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h3 id={modal.idTitulo}>{t.continuidad.paciente_solo_titulo}</h3>
        {/* Con un solo Paciente no se pregunta nada: no hay nada que elegir, y una lista de una
            opción es un paso de más. Con dos o más, se elige, porque el Cliente de uno no puede
            aceptar nada por el otro. */}
        {pacientes.length > 1 && (
          <FormField
            label={t.continuidad.col_paciente}
            name="paciente-consentimiento"
            type="select"
            value={pacienteId}
            onChange={(e) => setPacienteId(e.target.value)}
          >
            {pacientes.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre || '—'}</option>
            ))}
          </FormField>
        )}

        {/* Quien lo aceptó se elige de Contactos: así queda guardada la persona que firmó, y no
            un nombre tecleado que no se cruza con nadie. */}
        <SelectorDePersona
          name="quien-consintio"
          label={t.continuidad.paciente_solo_quien}
          valor={personaId}
          alElegir={setPersonaId}
          clase="fisica"
          required
        />

        <FormField
          label={t.continuidad.paciente_solo_medio}
          name="medio"
          type="select"
          value={medio}
          onChange={(e) => setMedio(e.target.value)}
        >
          {MEDIOS_POSIBLES.map((cual) => (
            <option key={cual} value={cual}>{t.continuidad[`paciente_solo_medio_${cual}`]}</option>
          ))}
        </FormField>

        <FormField
          label={t.continuidad.paciente_solo_desde}
          name="desde"
          type="datetime-local"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
          required
        />
        {/* El fin se pide igual que el comienzo, y no es un olvido que no sea optativo: un
            consentimiento sin fin no es un consentimiento, es una renuncia abierta, y el Cliente
            nunca aceptó eso. */}
        <FormField
          label={t.continuidad.paciente_solo_hasta}
          name="hasta"
          type="datetime-local"
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
          required
        />

        <FormField
          label={t.continuidad.paciente_solo_nota}
          name="nota-consentimiento"
          type="textarea"
          value={nota}
          onChange={(e) => setNota(e.target.value)}
        />

        {!revision.ok && personaId && (
          <Alert variant="error">{t.continuidad[`paciente_solo_falta_${revision.campo}`] ?? t.continuidad.paciente_solo_falta_desde_at}</Alert>
        )}
        {error && <Alert variant="error">{error}</Alert>}

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={guardar} disabled={guardando || !revision.ok}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* Quién se quedó es el Cliente o una persona autorizada de ese Cliente: la base lo deduce de la
   persona elegida y lo devuelve, y `alGuardar` lo recibe para cerrar el incidente con eso mismo. */
export function RegistrarQuienSeQuedo({ turnoGuardiaId, origen, incidenteId, onClose, onGuardado, alGuardar }) {
  const modal = useModalAccesible(onClose);
  const { t } = useLocale();
  const { usuario } = useAuth();
  const prestadoraId = usePrestadoraActual();
  const [anotado, setAnotado] = useState(null);
  const [personaId, setPersonaId] = useState(null);
  const [desde, setDesde] = useState(() => ahoraParaElCampo());
  const [motivo, setMotivo] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  const revision = revisarQuienSeQuedo({
    persona_id: personaId,
    origen,
    desde_at: desde,
    motivo,
  });

  async function guardar() {
    setGuardando(true);
    setError(null);
    try {
      let fila = anotado;
      if (!fila) {
        const { data, error: errorInsert } = await supabase.from(TABLA_EXCEPCIONES).insert({
          prestadora_id: prestadoraId,
          turno_guardia_id: turnoGuardiaId,
          origen,
          incidente_id: incidenteId ?? null,
          persona_id: personaId,
          // Quien firma deja escrito el hecho. No autorizó nada: al Cliente no se le pide que se
          // quede, y una columna que dijera lo contrario mentiría sobre lo que pasó.
          registrado_por: usuario?.id ?? null,
          motivo: motivo.trim() || null,
          desde_at: momentoDelCampo(desde).toISOString(),
        }).select('quien_cubrio').single();
        if (errorInsert) throw errorInsert;
        fila = data;
        setAnotado(data);
      }
      if (alGuardar) await alGuardar(fila);
      onGuardado();
    } catch (e) {
      setError(mensajeDeError(e, t));
      setGuardando(false);
    }
  }

  return (
    <div className="panel-modal-fondo" onClick={onClose}>
      <div className="panel-modal" onClick={(e) => e.stopPropagation()} {...modal.props}>
        <h3 id={modal.idTitulo}>{t.continuidad.quien_se_quedo_titulo}</h3>

        {/* Se dice antes de cargarlo, mientras todavía se puede elegir otra cosa. */}
        <Alert variant="error">{t.continuidad.resolver_quien_se_quedo_es_defecto_grave}</Alert>

        {/* Quién se quedó se elige de Contactos: es el Cliente o una persona autorizada, con quien
            la Prestadora se vuelve a cruzar, y un nombre tecleado la convertiría cada vez en
            alguien distinto. */}
        <SelectorDePersona
          name="quien-se-quedo"
          label={t.continuidad.resolver_quien_se_quedo_persona}
          valor={personaId}
          alElegir={setPersonaId}
          clase="fisica"
        />
        <FormField
          label={t.continuidad.quien_se_quedo_desde}
          name="quien-se-quedo-desde"
          type="datetime-local"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
          required
        />
        {/* Optativo, y a propósito: el Cliente no tiene que justificar por qué se quedó en su
            propia casa. */}
        <FormField
          label={t.continuidad.resolver_quien_se_quedo_motivo}
          name="quien-se-quedo-motivo"
          type="textarea"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
        />

        {error && <Alert variant="error">{error}</Alert>}

        <div className="panel-modal-acciones">
          <Button variant="secondary" onClick={onClose} disabled={guardando}>{t.comun.cancelar}</Button>
          <Button onClick={guardar} disabled={guardando || !revision.ok}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        </div>
      </div>
    </div>
  );
}
