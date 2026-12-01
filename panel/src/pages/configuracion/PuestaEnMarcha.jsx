import { GuiaPrimerosPasos } from '../../components/estado-actual/GuiaPrimerosPasos';

/* La guía de primeros pasos, como una sección más de Configuración: está a mano para quien la
   busque y no se le cruza a nadie al entrar al Panel. */
export function ConfiguracionPuestaEnMarcha() {
  return (
    <div className="config-grilla">
      <div className="config-ancho">
        <GuiaPrimerosPasos />
      </div>
    </div>
  );
}
