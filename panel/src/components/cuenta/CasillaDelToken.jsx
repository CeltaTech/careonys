import { useLocale } from '../../i18n/LocaleContext';
import { FormField } from '../ui/FormField';
import { CIFRAS_DEL_TOKEN, esNumeroCompleto, limpiarNumero } from '../../lib/token';

// La casilla donde se escribe el token: una sola, sólo cifras, y se envía sola al completar la
// sexta. Es la misma al entrar, al configurarlo y al cambiar de teléfono.
export function CasillaDelToken({ valor, onCambio, onCompleto, deshabilitada = false, error = null }) {
  const { t } = useLocale();

  function cambiar(evento) {
    const limpio = limpiarNumero(evento.target.value);
    onCambio(limpio);
    if (esNumeroCompleto(limpio) && limpio !== valor) onCompleto(limpio);
  }

  return (
    <FormField
      label={t.token.numero}
      name="token"
      type="text"
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={CIFRAS_DEL_TOKEN}
      autoFocus
      required
      disabled={deshabilitada}
      value={valor}
      onChange={cambiar}
      error={error}
    />
  );
}
