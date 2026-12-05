import { createClient } from '@supabase/supabase-js';
import { avisarSiEstaSuspendida } from './errores';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY;

// Todo pedido de Supabase pasa por acá, también la renovación automática de la sesión, que no le
// devuelve el error a ninguna pantalla. Si el servicio de acceso contesta que la Prestadora está
// suspendida, se avisa antes de entregar la respuesta: así el motivo queda anotado antes de que
// Supabase cierre la sesión y la aplicación vuelva a la pantalla de ingreso.
// El mensaje se lee de los mismos campos de donde lo lee Supabase para armar su error.
async function pedidoQueReconoceLaSuspension(...argumentos) {
  const respuesta = await fetch(...argumentos);
  if (respuesta.status === 403) {
    const datos = await respuesta.clone().json().catch(() => null);
    avisarSiEstaSuspendida({
      status: 403,
      motivo: datos?.motivo,
      message: datos?.msg ?? datos?.message ?? datos?.error_description ?? datos?.error,
    });
  }
  return respuesta;
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  global: { fetch: pedidoQueReconoceLaSuspension },
});
