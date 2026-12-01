import { useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useLocale } from '../i18n/LocaleContext';
import { FormField } from '../components/ui/FormField';
import { Button } from '../components/ui/Button';
import { Alert } from '../components/ui/Alert';
import { errorDeLaRespuesta, mensajeDeError } from '../lib/errores';
import { MINIMO_DE_CARACTERES, claveAceptable } from '../lib/reglaDeClave';
import { avisar } from '../lib/mensajeEmergente';
import { PantallaDeIngreso } from '../components/layout/PantallaDeIngreso';

const API_URL = import.meta.env.VITE_API_URL;

// Los tres motivos que contesta el backend son definitivos: con ese mismo enlace, reintentar no
// sirve nunca. Cuando llega uno, el formulario se retira en vez de quedar invitando a un intento
// que ya se sabe que va a fallar.
const MOTIVOS_SIN_REINTENTO = ['token_invalido', 'token_ya_usado', 'token_vencido'];

// Donde el administrador de una Prestadora nueva elige su contraseña.
//
// Va afuera del Panel, al lado de la entrada, porque quien llega acá
// todavía no tiene con qué entrar: trae la llave que le llegó por correo, y esa llave es toda
// su credencial. El backend la revisa en `/api/activar-cuenta/:prestadora`, que es la misma puerta que usan
// las dos aplicaciones de teléfono: la llave no distingue rol, así que no hay una segunda.
//
// Existe porque el alta de una Prestadora la crea desde CeltaTech (`panelPrestadoras.js`), y
// quien la da de alta no puede ver ni elegir la contraseña de nadie.
//
// ACÁ TAMBIÉN SE OFRECE VERIFICAR EL TELÉFONO, y es el mejor momento para hacerlo: quien elige su
// contraseña tiene el teléfono en la mano. El número es opcional, y todo lo que venga después
// también: sin número no sale ningún código, y con código a medias la cuenta ya quedó activa y la
// pantalla de ingreso sigue a la vista. **Verificar es una oferta, nunca un requisito para
// entrar.** El mecanismo es el que ya existe —el mismo código, el mismo tope, el mismo
// vencimiento—, llamado desde `/api/activar-cuenta/:prestadora/telefono/confirmar`.
export function ActivarCuenta() {
  const { t } = useLocale();
  const [searchParams] = useSearchParams();
  // El enlace sirve sólo si trae las dos cosas: la Prestadora dice en cuál se busca el código.
  const prestadora = searchParams.get('prestadora');
  const token = prestadora ? searchParams.get('token') : null;
  const [password, setPassword] = useState('');
  const [confirmacion, setConfirmacion] = useState('');
  const [telefono, setTelefono] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  // El segundo paso, y es opcional de punta a punta: aparece sólo si esa persona escribió un
  // número y el código salió. La pantalla de ingreso queda a la vista igual, así que dejarlo a
  // medias no la traba (`docs/PLAN_HASTA_PRODUCCION.md`, paso 4).
  const [hayCodigo, setHayCodigo] = useState(false);
  const [codigo, setCodigo] = useState('');
  const [confirmando, setConfirmando] = useState(false);
  const [errorCodigo, setErrorCodigo] = useState(null);
  const [motivoSinReintento, setMotivoSinReintento] = useState('');
  const [pidiendoEnlace, setPidiendoEnlace] = useState(false);
  const [enlaceNuevoEnviado, setEnlaceNuevoEnviado] = useState(false);
  // Los dos problemas de acá son de un campo concreto —la contraseña corta, la repetida que no
  // coincide—, así que el mensaje se cuelga de ese campo y no de todo el formulario. Arriba queda
  // el cartel general sólo para lo que contesta el backend, que no es de ningún campo.
  const [errorCampo, setErrorCampo] = useState(null);
  const [activada, setActivada] = useState(false);

  const mensajeDe = (campo) => (errorCampo?.campo === campo ? errorCampo.texto : undefined);

  async function handleActivar(evento) {
    evento.preventDefault();
    setError(null);
    setErrorCampo(null);

    if (!claveAceptable(password)) {
      setErrorCampo({
        campo: 'password',
        texto: t.auth.activar_password_corta.replace('{{minimo}}', MINIMO_DE_CARACTERES),
      });
      return;
    }
    if (password !== confirmacion) {
      setErrorCampo({ campo: 'confirmacion', texto: t.auth.activar_no_coincide });
      return;
    }

    setEnviando(true);
    try {
      const respuesta = await fetch(`${API_URL}/api/activar-cuenta/${encodeURIComponent(prestadora)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, telefono: telefono.trim() }),
      });
      const resultado = await respuesta.json().catch(() => ({}));
      // La explicación viene del backend, que es el único que sabe qué pasó: manda un motivo y acá
      // se busca la frase en las traducciones. Esta pantalla no compara códigos.
      if (!respuesta.ok) throw errorDeLaRespuesta(respuesta, resultado);
      setActivada(true);
      setHayCodigo(Boolean(resultado?.codigoEnviado));
    } catch (err) {
      setError(mensajeDeError(err, t));
      if (MOTIVOS_SIN_REINTENTO.includes(err?.motivo)) setMotivoSinReintento(err.motivo);
    } finally {
      setEnviando(false);
    }
  }

  // Un enlace nuevo, pedido desde acá cuando el de esta persona venció. El backend contesta siempre
  // lo mismo, haya mandado algo o no, así que la respuesta buena se muestra igual en todos los casos.
  async function pedirEnlaceNuevo() {
    setPidiendoEnlace(true);
    try {
      const respuesta = await fetch(`${API_URL}/api/activar-cuenta/${encodeURIComponent(prestadora)}/enlace-nuevo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const resultado = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) throw errorDeLaRespuesta(respuesta, resultado);
      setEnlaceNuevoEnviado(true);
      avisar(t.auth.activar_enlace_nuevo_enviado);
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setPidiendoEnlace(false);
    }
  }

  // El código del teléfono. Va con la contraseña que se acaba de elegir: el enlace dice de quién
  // es la cuenta y la contraseña prueba que es esa persona.
  async function handleCodigo(evento) {
    evento.preventDefault();
    setErrorCodigo(null);
    setConfirmando(true);
    try {
      const respuesta = await fetch(`${API_URL}/api/activar-cuenta/${encodeURIComponent(prestadora)}/telefono/confirmar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, password, codigo }),
      });
      const resultado = await respuesta.json().catch(() => ({}));
      if (!respuesta.ok) throw errorDeLaRespuesta(respuesta, resultado);
      setCodigo('');
      setHayCodigo(false);
      avisar(t.auth.activar_telefono_verificado);
    } catch (err) {
      setErrorCodigo(mensajeDeError(err, t));
    } finally {
      setConfirmando(false);
    }
  }

  if (!token) {
    return (
      <PantallaDeIngreso>
        <div className="login-card">
          <h1>{t.auth.activar_titulo}</h1>
          <Alert variant="error">{t.auth.activar_token_invalido}</Alert>
        </div>
      </PantallaDeIngreso>
    );
  }

  if (activada) {
    return (
      <PantallaDeIngreso>
        <div className="login-card">
          <h1>{t.auth.activar_titulo}</h1>
          <Alert variant="success">{t.auth.activar_exito}</Alert>

          {hayCodigo && (
            <form onSubmit={handleCodigo}>
              {errorCodigo && <Alert variant="error">{errorCodigo}</Alert>}
              <FormField
                label={t.auth.activar_codigo}
                name="codigo"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
              />
              <Button type="submit" disabled={confirmando || !codigo}>
                {confirmando ? t.auth.activar_codigo_confirmando : t.auth.activar_codigo_confirmar}
              </Button>
            </form>
          )}

          <Link to="/login">{t.auth.activar_ingresar}</Link>
        </div>
      </PantallaDeIngreso>
    );
  }

  if (motivoSinReintento) {
    return (
      <PantallaDeIngreso>
        <div className="login-card">
          <h1>{t.auth.activar_titulo}</h1>
          {/* Pedido el enlace nuevo, el cartel del enlace vencido ya no dice nada que sirva y sale
              entero: lo que pasó lo cuenta el mensaje emergente. */}
          {!enlaceNuevoEnviado && <Alert variant="error">{error}</Alert>}
          {motivoSinReintento === 'token_ya_usado' && (
            <Link to="/login">{t.auth.activar_ingresar}</Link>
          )}
          {motivoSinReintento === 'token_vencido' && !enlaceNuevoEnviado && (
            <Button onClick={pedirEnlaceNuevo} disabled={pidiendoEnlace}>{t.auth.activar_enlace_nuevo}</Button>
          )}
        </div>
      </PantallaDeIngreso>
    );
  }

  return (
    <PantallaDeIngreso>
      <form className="login-card" onSubmit={handleActivar}>
        <h1>{t.auth.activar_titulo}</h1>

        {error && <Alert variant="error">{error}</Alert>}

        <FormField
          label={t.auth.activar_password_nueva}
          name="password"
          type="password"
          autoComplete="new-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={mensajeDe('password')}
        />

        <FormField
          label={t.auth.activar_password_confirmar}
          name="confirmacion"
          type="password"
          autoComplete="new-password"
          required
          value={confirmacion}
          onChange={(e) => setConfirmacion(e.target.value)}
          error={mensajeDe('confirmacion')}
        />

        <FormField
          label={t.auth.activar_telefono}
          name="telefono"
          type="tel"
          autoComplete="tel"
          value={telefono}
          onChange={(e) => setTelefono(e.target.value)}
        />

        <Button type="submit" disabled={enviando}>
          {enviando ? t.auth.activar_enviando : t.auth.activar_confirmar}
        </Button>
      </form>
    </PantallaDeIngreso>
  );
}
