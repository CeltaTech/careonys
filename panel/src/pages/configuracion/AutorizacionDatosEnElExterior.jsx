import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { Button } from '../../components/ui/Button';
import { TextoDeAutorizacion } from './TextoDeAutorizacion';
import './configuracion.css';

const RUTA = '/autorizacion-datos-en-el-exterior';

/* La autorización del Cliente para guardar los datos fuera del país: desde acá se edita su texto.

   CUÁNDO APARECE. Sólo si la ley del país de la empresa la exige: el backend contesta
   `aplica: false` en los demás. Mientras no se sabe, o si la consulta falla, tampoco aparece. */
export function AutorizacionDatosEnElExterior() {
  const { t } = useLocale();
  const [aplica, setAplica] = useState(false);
  const [editando, setEditando] = useState(false);

  useEffect(() => {
    let vigente = true;
    llamarApi(RUTA)
      .then((respuesta) => { if (vigente) setAplica(respuesta?.aplica === true); })
      .catch(() => { if (vigente) setAplica(false); });
    return () => { vigente = false; };
  }, []);

  if (!aplica) return null;

  return (
    <section className="config-tarjeta">
      <div className="config-titulo-con-accion">
        <h2>{t.datos_exterior_autorizacion.titulo}</h2>
        <Button variant="secondary" onClick={() => setEditando(true)}>
          {t.vitales_autorizacion.autorizacion}
        </Button>
      </div>
      {editando && (
        <TextoDeAutorizacion ruta={RUTA} titulo={t.datos_exterior_autorizacion.titulo} onClose={() => setEditando(false)} />
      )}
    </section>
  );
}
