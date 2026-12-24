import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import TarjetaDeAutorizacion from './TarjetaDeAutorizacion';

const LLAMADAS = {
  consultar: api.autorizacionSignosVitales,
  ver: api.verAutorizacionSignosVitales,
  documento: api.documentoSignosVitales,
  firmar: api.firmarSignosVitales,
  subir: api.subirSignosVitales,
};

/** La autorización para que un Asistente le tome los signos vitales al Paciente. */
export default function TarjetaSignosVitales({ pacienteId }) {
  const { t } = useLocale();
  return (
    <TarjetaDeAutorizacion
      pacienteId={pacienteId}
      llamadas={LLAMADAS}
      nombre="autorización de signos vitales"
      idTitulo="tarjeta-signos-vitales"
      titulo={t.vitales_autorizacion.titulo}
      apoderado="signos_vitales"
    />
  );
}
