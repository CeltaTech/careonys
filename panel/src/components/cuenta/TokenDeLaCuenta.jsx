import { useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { useAuth } from '../../context/AuthContext';
import { supabase } from '../../lib/supabaseClient';
import { IDENTIDAD } from '../../config/identidadProducto';
import { avisar } from '../../lib/mensajeEmergente';
import { confirmarNumero, descartarAlta, prepararAlta, quitarLosDemas } from '../../lib/token';
import { AltaDelToken } from './AltaDelToken';
import { CasillaDelToken } from './CasillaDelToken';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';

/* EL TOKEN DE LA CUENTA, en Seguridad: que está configurado, y cambiarlo de teléfono.

   Cambiar de teléfono es configurar uno nuevo con la sesión completa y, recién con el número del
   teléfono nuevo confirmado, borrar el anterior. Si algo falla a mitad de camino, el teléfono
   anterior sigue sirviendo: nunca queda la cuenta sin token. */
export function TokenDeLaCuenta() {
  const { t } = useLocale();
  const { refrescarToken } = useAuth();
  const [alta, setAlta] = useState(null);
  const [numero, setNumero] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState(null);
  const [errorNumero, setErrorNumero] = useState(null);

  const mfa = supabase.auth.mfa;

  async function empezar() {
    setError(null);
    setTrabajando(true);
    try {
      setAlta(await prepararAlta(mfa, IDENTIDAD.nombre));
    } catch (err) {
      console.error('Token:', err?.message);
      setError(t.comun.error_generico);
    } finally {
      setTrabajando(false);
    }
  }

  async function cancelar() {
    const tokenId = alta?.tokenId;
    setAlta(null);
    setNumero('');
    setErrorNumero(null);
    await descartarAlta(mfa, tokenId);
  }

  async function confirmar(valor) {
    if (trabajando || !alta) return;
    setTrabajando(true);
    setError(null);
    setErrorNumero(null);
    const resultado = await confirmarNumero(mfa, alta.tokenId, valor);
    if (!resultado.ok) {
      if (!resultado.incorrecto) console.error('Token:', resultado.error?.message);
      setNumero('');
      if (resultado.incorrecto) setErrorNumero(t.token.incorrecto);
      else setError(t.comun.error_generico);
      setTrabajando(false);
      return;
    }
    try {
      await quitarLosDemas(mfa, alta.tokenId);
      setAlta(null);
      setNumero('');
      avisar(t.token.cambiado);
    } catch (err) {
      console.error('Token:', err?.message);
      setError(t.comun.error_generico);
    } finally {
      await refrescarToken();
      setTrabajando(false);
    }
  }

  function alEnviar(evento) {
    evento.preventDefault();
    confirmar(numero);
  }

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{t.token.titulo}</h2>
      </div>
      {error && <Alert variant="error">{error}</Alert>}

      {!alta && (
        <>
          <p>{t.token.configurado}</p>
          <div className="molde-acciones">
            <Button variant="secondary" onClick={empezar} disabled={trabajando}>
              {t.token.cambiar_telefono}
            </Button>
          </div>
        </>
      )}

      {alta && (
        <form onSubmit={alEnviar}>
          <AltaDelToken qr={alta.qr} clave={alta.clave} />
          <div className="molde-formgrid">
            <CasillaDelToken
              valor={numero}
              onCambio={(valor) => {
                setNumero(valor);
                if (errorNumero) setErrorNumero(null);
              }}
              onCompleto={confirmar}
              deshabilitada={trabajando}
              error={errorNumero}
            />
          </div>
          <div className="molde-acciones">
            <Button variant="secondary" onClick={cancelar} disabled={trabajando}>
              {t.comun.cancelar}
            </Button>
          </div>
        </form>
      )}
    </section>
  );
}
