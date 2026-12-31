import { useLocale } from '../i18n/LocaleContext';
import '../pages/postulaciones.css';

/* Las partes repetibles del formulario de postulación, como las muestran la postulación y el Legajo
   del Asistente. */

// Un mes del formulario («2024-03») con el nombre del mes en el idioma de quien mira. Lo que no
// tiene esa forma se muestra como vino.
function mesVisible(valor, locale) {
  const partes = /^(\d{4})-(\d{2})$/.exec(String(valor ?? ''));
  if (!partes) return valor || '';
  return new Date(Number(partes[1]), Number(partes[2]) - 1, 1).toLocaleDateString(locale, { month: 'short', year: 'numeric' });
}

// Los renglones de una parte repetible del formulario: estudios, experiencia laboral, referencias.
// Cada renglón junta sus datos en una línea; sin renglones, un guion como cualquier otro dato.
export function Renglones({ filas, armar }) {
  const lista = (Array.isArray(filas) ? filas : []).map(armar).filter(Boolean);
  if (lista.length === 0) return <b>—</b>;
  return (
    <ul className="postulaciones-renglones">
      {lista.map((texto, i) => (
        <li key={i}>{texto}</li>
      ))}
    </ul>
  );
}

export function juntar(...partes) {
  return partes.map((parte) => String(parte ?? '').trim()).filter(Boolean).join(' · ');
}

export function Estudios({ filas }) {
  return <Renglones filas={filas} armar={(fila) => juntar(fila?.titulo, fila?.institucion, fila?.anio)} />;
}

export function ExperienciaLaboral({ filas }) {
  const { locale } = useLocale();
  return (
    <Renglones
      filas={filas}
      armar={(fila) => {
        const periodo = [mesVisible(fila?.desde, locale), mesVisible(fila?.hasta, locale)].filter(Boolean).join(' – ');
        return juntar(fila?.puesto, fila?.lugar, periodo);
      }}
    />
  );
}
