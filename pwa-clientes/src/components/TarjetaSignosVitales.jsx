import { api } from '../lib/api';
import { useLocale } from '../i18n/LocaleContext';
import ApoderadoDelCliente from './ApoderadoDelCliente';
import TarjetaDeAutorizacion from './TarjetaDeAutorizacion';

const LLAMADAS = {
  consultar: api.autorizacionSignosVitales,
  ver: api.verAutorizacionSignosVitales,
  documento: api.documentoSignosVitales,
  firmar: api.firmarSignosVitales,
  subir: api.subirSignosVitales,
  revocar: api.revocarSignosVitales,
};

/** La autorización para que un Asistente le tome los signos vitales al Paciente. */
export default function TarjetaSignosVitales({ pacienteId }) {
  const { t } = useLocale();
  return (
    <TarjetaDeAutorizacion
      personaId={pacienteId}
      llamadas={LLAMADAS}
      nombre="autorización de signos vitales"
      idTitulo="tarjeta-signos-vitales"
      titulo={t.vitales_autorizacion.titulo}
      textos={t.vitales_autorizacion}
      revocacion={{ titulo: t.vitales_autorizacion.revocar_titulo, texto: t.vitales_autorizacion.revocar_texto }}
      pie={(cargar) => <ApoderadoDelCliente funcion="signos_vitales" embebido onCambio={cargar} />}
    />
  );
}
