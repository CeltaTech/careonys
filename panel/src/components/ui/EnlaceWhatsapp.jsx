import { linkWhatsapp } from '../../lib/telefono';

// Un teléfono a la vista: el número mismo abre la conversación de WhatsApp. Sin número no dibuja nada.
export function EnlaceWhatsapp({ telefono }) {
  if (!telefono) return null;
  return (
    <a href={linkWhatsapp(telefono)} target="_blank" rel="noreferrer">
      {telefono}
    </a>
  );
}
