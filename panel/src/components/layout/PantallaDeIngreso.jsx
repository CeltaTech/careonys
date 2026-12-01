import { useLocale } from '../../i18n/LocaleContext';

/* EL MOLDE DE LAS PANTALLAS DE ENTRADA: entrar, activar la cuenta, pedir y poner una contraseña
   nueva. A la izquierda la franja de la marca; a la derecha, el formulario. En el teléfono la franja
   queda arriba y angosta.

   Antes de entrar no se sabe de qué Prestadora es la persona (se entra con el nombre de usuario),
   así que la franja no lleva marca de ninguna: lleva sólo la línea «con la tecnología de …», que va
   siempre. */
export function PantallaDeIngreso({ children }) {
  const { t } = useLocale();
  return (
    <div className="ingreso">
      <div className="ingreso-lado">
        <p className="ingreso-credito">{t.auth.con_tecnologia_de}</p>
      </div>
      <div className="ingreso-contenido">
        <div className="ingreso-columna">{children}</div>
      </div>
    </div>
  );
}
