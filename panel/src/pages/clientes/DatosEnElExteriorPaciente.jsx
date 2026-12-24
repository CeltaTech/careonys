import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { llamadorDe } from '../../lib/apiPanel';
import { Button } from '../../components/ui/Button';
import { AutorizacionDelPaciente } from './AutorizacionDelPaciente';

const llamarApi = llamadorDe('/datos-en-el-exterior');

/* La autorización del Cliente para guardar los datos fuera del país. Aparece sólo si la ley del país
   de la empresa la exige; el backend lo contesta. */

/** Si la autorización se exige. Falso mientras no se sabe y si la consulta falla. */
export function useSeExigeDatosEnElExterior() {
  const [seExige, setSeExige] = useState(false);
  useEffect(() => {
    let vigente = true;
    llamarApi('/')
      .then((respuesta) => { if (vigente) setSeExige(respuesta?.aplica === true); })
      .catch(() => { if (vigente) setSeExige(false); });
    return () => { vigente = false; };
  }, []);
  return seExige;
}

/** El botón que abre la ventana, con la ventana adentro. */
export function DatosEnElExteriorPaciente({ paciente }) {
  const { t } = useLocale();
  const [abierta, setAbierta] = useState(false);
  return (
    <>
      <Button variant="secondary" onClick={() => setAbierta(true)}>
        {t.datos_exterior_autorizacion.titulo}
      </Button>
      {abierta && (
        <AutorizacionDelPaciente
          paciente={paciente}
          llamarApi={llamarApi}
          textos={t.datos_exterior_autorizacion}
          tituloDelDocumento={(textos) => textos.datos_exterior_autorizacion.titulo}
          onClose={() => setAbierta(false)}
        />
      )}
    </>
  );
}
