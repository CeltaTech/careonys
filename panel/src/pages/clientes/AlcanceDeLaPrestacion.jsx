import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { supabase } from '../../lib/supabaseClient';
import { Button } from '../../components/ui/Button';
import { Alert } from '../../components/ui/Alert';
import { ListasDelAlcance, RenglonesDelAlcance } from '../../components/ui/ListasDelAlcance';
import { LISTAS_DEL_ALCANCE, alcanceParaCargar, columnasDelAlcance, faltaQueIncluye } from '../../lib/alcanceDeLaPrestacion';
import { mensajeDeError } from '../../lib/errores';

// El alcance de una Prestación ya cargada: qué incluye y qué no incluye. Lo corrige quien puede
// modificar la Prestación; los demás lo leen.
export function AlcanceDeLaPrestacion({ prestacion, editable, onCerrar, onGuardado }) {
  const { t } = useLocale();
  const [alcance, setAlcance] = useState(() => alcanceParaCargar(prestacion));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [intentoGuardar, setIntentoGuardar] = useState(false);
  const falta = faltaQueIncluye(alcance);

  async function guardar() {
    setIntentoGuardar(true);
    if (falta) {
      document.getElementById('field-alcance_incluye')?.focus();
      return;
    }
    setGuardando(true);
    setError(null);
    const { data, error: fallo } = await supabase
      .from('prestaciones')
      .update(columnasDelAlcance(alcance))
      .eq('id', prestacion.id)
      .select('id');
    setGuardando(false);
    if (fallo || (data ?? []).length === 0) {
      setError(fallo ? mensajeDeError(fallo, t) : t.comun.error_generico);
      return;
    }
    onGuardado();
  }

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{t.prestaciones.alcance.titulo} — {prestacion.tipo_servicio}</h2>
      </div>
      {error && <Alert variant="error">{error}</Alert>}
      <div className="molde-formgrid">
        {editable ? (
          <ListasDelAlcance
            alcance={alcance}
            onCambio={setAlcance}
            ocupado={guardando}
            error={intentoGuardar && falta ? t.formularios.falta_un_dato_obligatorio : undefined}
          />
        ) : (
          LISTAS_DEL_ALCANCE.map((lista) => (
            <div key={lista}>
              <h3>{t.prestaciones.alcance[lista]}</h3>
              <RenglonesDelAlcance renglones={prestacion[lista]} />
            </div>
          ))
        )}
      </div>
      <div className="molde-acciones">
        <Button variant="secondary" onClick={onCerrar} disabled={guardando}>
          {editable ? t.comun.cancelar : t.comun.cerrar}
        </Button>
        {editable && (
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? t.comun.guardando : t.comun.guardar}
          </Button>
        )}
      </div>
    </section>
  );
}
