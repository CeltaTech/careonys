import { useLocale } from '../../i18n/LocaleContext';

// Lo que hace falta para configurar el token en el teléfono: el código QR para escanear y la
// clave para escribir a mano si el teléfono no puede escanear. El QR llega del servicio de acceso
// como imagen ya armada.
export function AltaDelToken({ qr, clave }) {
  const { t } = useLocale();
  return (
    <div className="token-alta">
      <p>{t.token.escanear}</p>
      <img className="token-qr" src={qr} alt={t.token.qr} />
      <p>{t.token.clave_a_mano}</p>
      <code className="token-clave">{clave}</code>
    </div>
  );
}
