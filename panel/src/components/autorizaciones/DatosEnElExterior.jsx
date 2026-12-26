import { useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { Button } from '../ui/Button';
import { AutorizacionDelPaciente } from '../../pages/clientes/AutorizacionDelPaciente';

/* La autorización para guardar los datos fuera del país, la del Contratante y la del Asistente.
   Aparece sólo si la ley del país de la empresa la exige; el backend lo contesta. */

/** Si la autorización se exige. Falso mientras no se sabe y si la consulta falla. */
export function useSeExigeLaAutorizacion(llamarApi) {
  const [seExige, setSeExige] = useState(false);
  useEffect(() => {
    let vigente = true;
    llamarApi('/')
      .then((respuesta) => { if (vigente) setSeExige(respuesta?.aplica === true); })
      .catch(() => { if (vigente) setSeExige(false); });
    return () => { vigente = false; };
  }, [llamarApi]);
  return seExige;
}

/** El botón que abre la ventana, con la ventana adentro. `persona` es de quién son los datos.
    Sin `puedeRevocar`, la ventana no ofrece revocarla. */
export function BotonDatosEnElExterior({ persona, llamarApi, puedeRevocar = true }) {
  const { t } = useLocale();
  const [abierta, setAbierta] = useState(false);
  const textos = t.datos_exterior_autorizacion;
  return (
    <>
      <Button variant="secondary" onClick={() => setAbierta(true)}>
        {textos.titulo}
      </Button>
      {abierta && (
        <AutorizacionDelPaciente
          paciente={persona}
          llamarApi={llamarApi}
          textos={puedeRevocar ? textos : { ...textos, retirar: undefined }}
          tituloDelDocumento={(delIdioma) => delIdioma.datos_exterior_autorizacion.titulo}
          onClose={() => setAbierta(false)}
        />
      )}
    </>
  );
}
