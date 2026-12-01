import { useLocale } from '../../i18n/LocaleContext';
import { con } from '../../lib/textos';
import { cuandoDelCaso } from '../../lib/cuandoEnElInicio';

const CLAVE_RELATIVA = { hoy: 'cuando_hoy', ayer: 'cuando_ayer', manana: 'cuando_manana' };

/** «Hoy 14:30», «Ayer», «20/11 08:00». Sin momento, nada. */
export function Cuando({ momento, hoy, soloDia = false }) {
  const { t, locale } = useLocale();
  const cuando = cuandoDelCaso(momento, hoy, { soloDia, locale });
  if (!cuando) return null;
  const texto = cuando.relativo
    ? con(t.inicio[CLAVE_RELATIVA[cuando.relativo]], { hora: cuando.hora })
    : `${cuando.fecha} ${cuando.hora}`;
  return <>{texto.trim()}</>;
}
