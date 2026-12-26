import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import TarjetaDeAutorizacion from './TarjetaDeAutorizacion';

const LLAMADAS = {
  consultar: api.autorizacionDatosEnElExterior,
  ver: api.verAutorizacionDatosEnElExterior,
  documento: api.documentoDatosEnElExterior,
  firmar: api.firmarDatosEnElExterior,
  subir: api.subirDatosEnElExterior,
};

/**
 * La autorización del Asistente para guardar sus datos fuera del país. Aparece sólo donde la ley la
 * exige, y sin ella se sigue trabajando igual.
 */
export default function TarjetaDatosEnElExterior() {
  const { t } = useLocale();
  return (
    <TarjetaDeAutorizacion
      llamadas={LLAMADAS}
      nombre="autorización para guardar datos fuera del país"
      idTitulo="tarjeta-datos-en-el-exterior"
      titulo={t.datos_exterior_autorizacion.titulo}
      textos={t.datos_exterior_autorizacion}
      dependeDelPais
    />
  );
}
