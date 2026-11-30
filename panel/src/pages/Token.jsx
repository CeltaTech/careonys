import { useEffect, useRef, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { useAuth } from '../context/AuthContext';
import { supabase } from '../lib/supabaseClient';
import { IDENTIDAD } from '../config/identidadProducto';
import { ESTADO_DEL_TOKEN, confirmarNumero, prepararAlta, tokenConfigurado } from '../lib/token';
import { AltaDelToken } from '../components/cuenta/AltaDelToken';
import { CasillaDelToken } from '../components/cuenta/CasillaDelToken';
import { Button } from '../components/ui/Button';
import { Alert } from '../components/ui/Alert';

// EL TOKEN, DESPUÉS DE LA CONTRASEÑA.
//
// Toda cuenta del Panel pasa por acá antes de ver cualquier pantalla (`lib/token.js`). La primera
// vez lo configura: escanea el código QR, o escribe la clave a mano, y confirma con el primer
// número. Las siguientes, escribe el número y nada más. La casilla se envía sola al completar la
// sexta cifra.
//
// Quien perdió el teléfono no tiene salida desde acá: el Administrador le quita el token desde
// Usuarios del Panel, y al volver a entrar configura uno nuevo.
export function Token() {
  const { t } = useLocale();
  const { session, usuario, estado, estadoToken, refrescarToken, logout } = useAuth();
  const [alta, setAlta] = useState(null);
  const [tokenId, setTokenId] = useState(null);
  const [numero, setNumero] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [falla, setFalla] = useState(false);
  const preparado = useRef(false);

  const conSesion = estado === 'listo' && session && usuario;

  // La configuración se empieza una sola vez por pantalla: cada vez que se empieza, el servicio
  // de acceso arma un QR nuevo y el anterior deja de servir.
  useEffect(() => {
    if (!conSesion || preparado.current) return;
    if (estadoToken !== ESTADO_DEL_TOKEN.REQUIERE_ALTA && estadoToken !== ESTADO_DEL_TOKEN.REQUIERE_NUMERO) return;
    preparado.current = true;
    const mfa = supabase.auth.mfa;
    const paso = estadoToken === ESTADO_DEL_TOKEN.REQUIERE_ALTA
      ? prepararAlta(mfa, IDENTIDAD.nombre).then((nueva) => {
        setAlta(nueva);
        setTokenId(nueva.tokenId);
      })
      : tokenConfigurado(mfa).then((configurado) => {
        if (!configurado) throw new Error('token: sin token configurado');
        setTokenId(configurado.id);
      });
    paso.catch((err) => {
      console.error('Token:', err?.message);
      setFalla(true);
    });
  }, [conSesion, estadoToken]);

  if (estado === 'cargando' && !estadoToken) {
    return <div className="pantalla-cargando">{t.comun.cargando}</div>;
  }
  if (estado === 'listo' && (!session || !usuario)) return <Navigate to="/login" replace />;
  if (estadoToken === ESTADO_DEL_TOKEN.OK) return <Navigate to="/" replace />;

  async function enviar(valor) {
    if (enviando || !tokenId) return;
    setEnviando(true);
    setError(null);
    const resultado = await confirmarNumero(supabase.auth.mfa, tokenId, valor);
    if (resultado.ok) {
      // Con el token confirmado, la sesión ya es la completa y esta pantalla se va sola.
      const nuevo = await refrescarToken();
      if (nuevo === ESTADO_DEL_TOKEN.OK) return;
    } else if (!resultado.incorrecto) {
      console.error('Token:', resultado.error?.message);
    }
    setNumero('');
    setError(resultado.ok || !resultado.incorrecto ? t.comun.error_generico : t.token.incorrecto);
    setEnviando(false);
  }

  async function salir() {
    setEnviando(true);
    await logout();
  }

  function alEnviarElFormulario(evento) {
    evento.preventDefault();
    enviar(numero);
  }

  const sinSalida = falla || estado === 'error' || estadoToken === ESTADO_DEL_TOKEN.ERROR;
  const configurando = estadoToken === ESTADO_DEL_TOKEN.REQUIERE_ALTA;

  return (
    <div className="login-pantalla">
      <form className="login-card" onSubmit={alEnviarElFormulario}>
        <h1>{configurando ? t.token.titulo_alta : t.token.titulo_numero}</h1>

        {sinSalida && <Alert variant="error">{t.comun.error_generico}</Alert>}

        {!sinSalida && configurando && alta && <AltaDelToken qr={alta.qr} clave={alta.clave} />}

        {!sinSalida && tokenId && (
          <CasillaDelToken
            valor={numero}
            onCambio={(valor) => {
              setNumero(valor);
              if (error) setError(null);
            }}
            onCompleto={enviar}
            deshabilitada={enviando}
            error={error}
          />
        )}

        {!sinSalida && !tokenId && <p>{t.comun.cargando}</p>}

        <Button type="button" variant="secondary" onClick={salir} disabled={enviando && !error}>
          {t.nav.cerrar_sesion}
        </Button>

        <p className="login-pie">{t.auth.con_tecnologia_de}</p>
      </form>
    </div>
  );
}
