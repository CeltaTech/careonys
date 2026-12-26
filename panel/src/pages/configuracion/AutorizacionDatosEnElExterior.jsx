import { Fragment, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamarApiConfiguracion as llamarApi } from '../../lib/apiConfiguracion';
import { Button } from '../../components/ui/Button';
import { TextoDeAutorizacion } from './TextoDeAutorizacion';
import './configuracion.css';

const RUTA = '/autorizacion-datos-en-el-exterior';

/* Quién la firma, y dónde vive el texto de cada una. */
const TEXTOS = [
  { firma: 'contratante', ruta: RUTA },
  { firma: 'asistente', ruta: `${RUTA}-del-asistente` },
];

/* La autorización para guardar los datos fuera del país, la del Contratante y la del Asistente:
   desde acá se edita el texto de cada una.

   CUÁNDO APARECE. Sólo si la ley del país de la empresa la exige: el backend contesta
   `aplica: false` en los demás. Mientras no se sabe, o si la consulta falla, tampoco aparece. */
export function AutorizacionDatosEnElExterior() {
  const { t } = useLocale();
  const [aplica, setAplica] = useState(false);
  const [editando, setEditando] = useState(null);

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
        <span>
          {TEXTOS.map((texto) => (
            <Fragment key={texto.firma}>
              <Button variant="secondary" onClick={() => setEditando(texto)}>
                {t.datos_exterior_autorizacion[texto.firma]}
              </Button>{' '}
            </Fragment>
          ))}
        </span>
      </div>
      {editando && (
        <TextoDeAutorizacion
          ruta={editando.ruta}
          titulo={`${t.datos_exterior_autorizacion.titulo} — ${t.datos_exterior_autorizacion[editando.firma]}`}
          onClose={() => setEditando(null)}
        />
      )}
    </section>
  );
}
