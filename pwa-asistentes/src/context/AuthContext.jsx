import { createContext, useContext, useEffect, useState } from 'react';
import { supabase } from '../lib/supabaseClient';
import { alSuspenderseLaPrestadora, errorDeLaRespuesta } from '../lib/errores';
import { olvidarMarca } from '../lib/marcaGuardada';
import { descartarSesionGuardada, guardarSesionBajoLaHuella } from '../lib/accesoGuardado';
import { api } from '../lib/api';
import { anotarFinDeSesion, CAUSAS_DE_FIN_DE_SESION } from '../lib/finDeSesion';
import { anotarActividad, anotarCierrePorSuspension } from '../lib/ultimaActividad';

// Este proveedor contesta tres cosas distintas, y nunca las confunde entre sí:
//   'cargando' — todavía no se sabe quién entró;
//   'error'    — no se pudo averiguar, y la pantalla lo dice en vez de mostrarse vacía;
//   'listo'    — se averiguó, haya sesión o no la haya.
// Antes, una lectura fallida dejaba el usuario en nulo y quien lo recibía no podía distinguir
// «todavía no llegó» de «falló», así que mostraba un vacío tranquilizador.
const AuthContext = createContext(null);

const API_URL = import.meta.env.VITE_API_URL;

// El backend contesta con qué dirección conoce el servicio de acceso a esa cuenta. Contesta lo
// mismo exista la cuenta o no, así que la que no existe falla después, al probar la contraseña.
async function direccionDeAcceso(usuario) {
  const respuesta = await fetch(`${API_URL}/api/ingreso/correo-de-acceso`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ usuario }),
  });
  const datos = await respuesta.json().catch(() => ({}));
  if (!respuesta.ok || !datos.correo) throw errorDeLaRespuesta(respuesta, datos);
  return datos.correo;
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined);
  const [usuario, setUsuario] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const cargando = estado === 'cargando';

  useEffect(() => {
    let activo = true;

    async function traerUsuario(userId) {
      const { data, error } = await supabase
        .from('usuarios')
        .select('id, rol, nombre, prestadora_id')
        .eq('id', userId)
        .maybeSingle();
      if (error) return { usuario: null, fallo: true };
      return { usuario: data ?? null, fallo: false };
    }

    async function cargarUsuario(userId) {
      setEstado('cargando');
      let traido;
      try {
        traido = await traerUsuario(userId);
      } catch {
        traido = { usuario: null, fallo: true };
      }
      if (!activo) return;
      if (traido.fallo) {
        setUsuario(null);
        setEstado('error');
        return;
      }
      setUsuario(traido.usuario);
      setEstado('listo');
    }

    async function cargarSesion() {
      let datos;
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw error;
        datos = data;
      } catch {
        if (!activo) return;
        setSession(null);
        setUsuario(null);
        setEstado('error');
        return;
      }
      if (!activo) return;
      setSession(datos.session);
      if (datos.session) {
        await cargarUsuario(datos.session.user.id);
      } else {
        setEstado('listo');
      }
    }

    cargarSesion();

    const { data: listener } = supabase.auth.onAuthStateChange((_evento, nuevaSesion) => {
      setSession(nuevaSesion);
      if (nuevaSesion) {
        cargarUsuario(nuevaSesion.user.id);
      } else {
        setUsuario(null);
        setEstado('listo');
      }
    });

    return () => {
      activo = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  // Se entra con el nombre de usuario, que es único en todo el sistema: no hace falta decir de qué
  // Prestadora es la cuenta.
  async function login(usuario, password) {
    // Una entrada nueva empieza a contar de cero: si no, la quietud de la sesión anterior la
    // cerraría apenas abierta.
    anotarActividad();
    try {
      const acceso = await direccionDeAcceso(usuario);
      const { error } = await supabase.auth.signInWithPassword({ email: acceso, password });
      return { error };
    } catch (error) {
      return { error };
    }
  }

  // Con un acceso guardado de esta persona, cerrar sesión no la revoca: la deja cifrada en el
  // teléfono y se vuelve a abrir con la huella (`lib/accesoGuardado.js`). Supabase no tiene una
  // forma pública de soltar la sesión sin revocarla, así que se usa la interna; si una versión
  // nueva la saca, se cierra como siempre.
  //
  // La marca de la Prestadora se olvida siempre: con la sesión cerrada, el teléfono no dice de qué
  // Prestadora es la cuenta, se haya guardado el acceso o no. Al volver a entrar se pide de nuevo.
  //
  // Antes de cerrar queda la constancia en el registro de actividad, con la sesión que todavía
  // vale; si no se pudo dejar, se cierra igual (`lib/finDeSesion.js`). El cierre por inactividad
  // hace exactamente lo mismo, con otra causa.
  async function cerrarSesion(causa) {
    await anotarFinDeSesion(api.finDeSesion, causa);
    const { data } = await supabase.auth.getSession();
    let guardada = false;
    if (typeof supabase.auth._removeSession === 'function') {
      guardada = await guardarSesionBajoLaHuella(data?.session).catch(() => false);
    }
    if (guardada) {
      await supabase.auth._removeSession();
    } else {
      descartarSesionGuardada();
      await supabase.auth.signOut();
    }
    await olvidarMarca();
  }

  // El botón de cerrar sesión la llama con el evento del clic: por eso la causa no viaja como
  // argumento, y cada cierre tiene su propia función.
  const logout = () => cerrarSesion(CAUSAS_DE_FIN_DE_SESION.A_MANO);
  const cerrarPorInactividad = () => cerrarSesion(CAUSAS_DE_FIN_DE_SESION.POR_INACTIVIDAD);

  // Después de cerrar todas las sesiones de la cuenta. El backend ya las revocó y dejó su
  // constancia, así que acá no se anota nada ni se guarda nada bajo la huella: el acceso guardado
  // en este teléfono también quedó sin valor y se descarta. La salida es sólo local, porque la
  // sesión ya no existe del otro lado.
  async function salirTrasCerrarTodas() {
    descartarSesionGuardada();
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    await olvidarMarca();
  }

  // Si la Prestadora queda suspendida con la sesión abierta (`lib/errores.js`), del otro lado la
  // sesión ya no sirve: se sale igual que después de cerrar todas. El motivo queda anotado antes
  // de salir, para que la pantalla de ingreso lo muestre apenas aparece.
  useEffect(
    () =>
      alSuspenderseLaPrestadora(() => {
        anotarCierrePorSuspension();
        salirTrasCerrarTodas();
      }),
    []
  );

  return (
    <AuthContext.Provider value={{ session, usuario, estado, cargando, login, logout, cerrarPorInactividad, salirTrasCerrarTodas }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return ctx;
}
