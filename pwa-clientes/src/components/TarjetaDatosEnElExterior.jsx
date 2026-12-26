import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import TarjetaDeAutorizacion from './TarjetaDeAutorizacion';

const LLAMADAS = {
  consultar: api.autorizacionDatosEnElExterior,
  ver: api.verAutorizacionDatosEnElExterior,
  documento: api.documentoDatosEnElExterior,
  firmar: api.firmarDatosEnElExterior,
  subir: api.subirDatosEnElExterior,
  revocar: api.revocarDatosEnElExterior,
};

/** La autorización para guardar los datos fuera del país. Aparece sólo donde la ley la exige. */
export default function TarjetaDatosEnElExterior({ pacienteId }) {
  const { t } = useLocale();
  return (
    <TarjetaDeAutorizacion
      personaId={pacienteId}
      llamadas={LLAMADAS}
      nombre="autorización para guardar datos fuera del país"
      idTitulo="tarjeta-datos-en-el-exterior"
      titulo={t.datos_exterior_autorizacion.titulo}
      textos={t.vitales_autorizacion}
      revocacion={{ titulo: t.datos_exterior_autorizacion.revocar_titulo }}
      dependeDelPais
    />
  );
}
