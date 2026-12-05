import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { errorDeLaRespuesta } from '../lib/errores';
import { useAuth } from './AuthContext';
import { claveDeFuncion } from '../lib/codigoEnCeltaTech';

const FuncionesContext = createContext(null);
const API_URL = import.meta.env.VITE_API_URL;

// Qué funciones compró la Prestadora de la sesión, para esconder en el Panel lo que no compró.
// Lo lee de `/api/panel/funciones-habilitadas` (backend `routes/funcionesHabilitadas.js`).
// La lectura es la misma que usa el candado de cada ruta del backend (`exigirFuncion`): lo que se
// ve y lo que se deja hacer no pueden discrepar. Esconder no es el candado; el candado está allá.
//
// Se carga una vez por sesión, igual que ModalidadesContext, y dice sus tres situaciones por
// separado: 'cargando', 'error', 'listo'.
//
// FALLA CERRADO. `tieneFuncion` contesta que no mientras el estado no sea 'listo', y sólo un
// `true` exacto dice que sí.

export function FuncionesProvider({ children }) {
  const { usuario } = useAuth();
  const [funciones, setFunciones] = useState({});
  const [estado, setEstado] = useState('cargando');

  const cargar = useCallback(
    async (sigueValiendo = () => true) => {
      if (sigueValiendo()) {
        setFunciones({});
        setEstado('cargando');
      }
      if (!usuario) return;
      try {
        const { data } = await supabase.auth.getSession();
        const respuesta = await fetch(`${API_URL}/api/panel/funciones-habilitadas`, {
          headers: { Authorization: `Bearer ${data.session?.access_token}` },
        });
        if (!respuesta.ok) throw errorDeLaRespuesta(respuesta, await respuesta.json().catch(() => ({})));
        const leidas = await respuesta.json();
        if (!sigueValiendo()) return;
        if (!leidas || typeof leidas !== 'object' || Array.isArray(leidas)) {
          throw new Error('funciones-habilitadas');
        }
        setFunciones(leidas);
        setEstado('listo');
      } catch {
        if (!sigueValiendo()) return;
        setFunciones({});
        setEstado('error');
      }
    },
    [usuario],
  );

  useEffect(() => {
    let activo = true;
    cargar(() => activo);
    return () => {
      activo = false;
    };
  }, [cargar]);

  /** Si la Prestadora compró la función: `tieneFuncion('directa.medicacion')`. */
  function tieneFuncion(resto) {
    if (estado !== 'listo') return false;
    return funciones[claveDeFuncion(resto)] === true;
  }

  return (
    <FuncionesContext.Provider
      value={{
        tieneFuncion,
        estado,
        cargado: estado === 'listo',
        recargar: () => cargar(),
      }}
    >
      {children}
    </FuncionesContext.Provider>
  );
}

export function useFunciones() {
  const ctx = useContext(FuncionesContext);
  if (!ctx) throw new Error('useFunciones debe usarse dentro de FuncionesProvider');
  return ctx;
}
