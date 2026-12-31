import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { supabase } from '../../lib/supabaseClient';
import { Button } from '../ui/Button';
import { Alert } from '../ui/Alert';
import { EstadoLista } from '../layout/EstadoLista';
import { useAlarmasQueSuenan } from '../../context/AlarmasQueSuenanContext';
import { TIPOS_DE_ALARMA } from '../../lib/alarmasTomadas';
import { mensajeDeError, errorDeLaRespuesta } from '../../lib/errores';
import { fechaYHoraDelMomento } from '../../lib/horarios';

const API_URL = import.meta.env.VITE_API_URL;

// El envío pasa siempre por el backend: el token de WhatsApp de cada Prestadora vive en la
// bóveda de Supabase y nunca puede llegar al navegador (CLAUDE.md §6).
async function llamarApi(path, opciones = {}) {
  const { data } = await supabase.auth.getSession();
  const respuesta = await fetch(`${API_URL}/api/panel/whatsapp${path}`, {
    ...opciones,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${data.session?.access_token}`,
      ...opciones.headers,
    },
  });
  const resultado = await respuesta.json().catch(() => ({}));
  // El backend manda en `codigo` el detalle de por qué no se pudo enviar —hoy
  // `whatsapp_no_configurado` o `envio_fallido`, de `routes/panelWhatsapp.js`—, que es
  // exactamente lo que `lib/errores.js` llama un motivo: un código con el que dice qué pasó, no
  // una frase. Se lo pasa como tal para que viaje adentro del error junto con el número de la
  // respuesta, en vez de perderse al armar el Error a mano.
  if (!respuesta.ok) {
    throw errorDeLaRespuesta(respuesta, { ...resultado, motivo: resultado.motivo ?? resultado.codigo });
  }
  return resultado;
}

// Un mensaje saliente que todavía no salió.
function esBorrador(mensaje) {
  return (
    mensaje.direccion === 'saliente' &&
    !mensaje.enviado_automaticamente &&
    !mensaje.revisado_por_coordinador_at
  );
}

export function HiloWhatsapp({ conversacionId, onCambio }) {
  const { t, locale } = useLocale();
  const [mensajes, setMensajes] = useState([]);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [descartando, setDescartando] = useState(false);
  const [atendiendo, setAtendiendo] = useState(false);
  const { enPie, recargar: recargarAlarmas } = useAlarmasQueSuenan();
  const emergencia = enPie.find(
    (a) => a.tipo === TIPOS_DE_ALARMA.EMERGENCIA_POR_WHATSAPP && a.conversacion === conversacionId,
  );

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    const { data, error: errorConsulta } = await supabase
      .from('mensajes_whatsapp')
      .select('id, direccion, texto, generado_por_ia, enviado_automaticamente, revisado_por_coordinador_at, created_at')
      .eq('conversacion_id', conversacionId)
      .order('created_at', { ascending: true });

    if (errorConsulta) {
      setError(mensajeDeError(errorConsulta, t));
      setEstado('error');
      return;
    }

    const filas = data ?? [];
    setMensajes(filas);
    // La respuesta que quedó sin salir arranca escrita en el cuadro de texto: el Coordinador
    // la corrige si hace falta y la manda, en vez de escribir todo de cero.
    const borrador = [...filas].reverse().find(esBorrador);
    setTexto(borrador ? borrador.texto : '');
    setEstado('listo');
  }, [conversacionId, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function enviar() {
    if (!texto.trim()) return;
    setEnviando(true);
    setError(null);
    try {
      await llamarApi(`/conversaciones/${conversacionId}/responder`, {
        method: 'POST',
        body: JSON.stringify({ texto: texto.trim() }),
      });
      recargar();
      recargarAlarmas();
      onCambio?.();
    } catch (err) {
      setError(
        err.motivo === 'whatsapp_no_configurado'
          ? t.comunicacion.whatsapp_no_configurado
          : t.comunicacion.error_envio_whatsapp,
      );
    } finally {
      setEnviando(false);
    }
  }

  async function descartar() {
    setDescartando(true);
    setError(null);
    try {
      await llamarApi(`/conversaciones/${conversacionId}/descartar`, { method: 'POST' });
      recargar();
      onCambio?.();
    } catch {
      setError(t.comun.error_generico);
    } finally {
      setDescartando(false);
    }
  }

  async function marcarAtendida() {
    setAtendiendo(true);
    setError(null);
    try {
      await llamarApi(`/conversaciones/${conversacionId}/emergencia-atendida`, { method: 'POST' });
      onCambio?.();
    } catch (err) {
      setError(mensajeDeError(err, t));
    } finally {
      setAtendiendo(false);
      recargarAlarmas();
    }
  }

  const hayBorrador = mensajes.some(esBorrador);

  return (
    <div>
      {error && <Alert variant="error">{error}</Alert>}

      <EstadoLista
        estado={estado}
        error={error}
        vacio={estado === 'listo' && mensajes.length === 0}
        recargar={recargar}
        mensajeVacio={t.comunicacion.sin_mensajes_whatsapp}
      >
        <div className="panel-chat-hilo">
          {mensajes.map((m) => (
            <div
              key={m.id}
              className={`panel-chat-burbuja ${m.direccion === 'saliente' ? 'panel-chat-burbuja-propia' : ''} ${
                esBorrador(m) ? 'panel-chat-burbuja-borrador' : ''
              }`}
            >
              <div className="panel-chat-burbuja-autor">
                {m.direccion === 'entrante' ? t.comunicacion.autor_contacto : t.comunicacion.autor_prestadora}
                {m.generado_por_ia && ` · ${t.comunicacion.redactado_por_ia}`}
                {m.enviado_automaticamente && ` · ${t.comunicacion.enviado_automaticamente}`}
                {esBorrador(m) && ` · ${t.comunicacion.sin_enviar}`}
              </div>
              <div className="panel-chat-burbuja-texto">{m.texto}</div>
              <div className="panel-chat-burbuja-hora">{fechaYHoraDelMomento(m.created_at, locale)}</div>
            </div>
          ))}
        </div>
      </EstadoLista>

      <div className="panel-chat-envio">
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder={t.comunicacion.placeholder_whatsapp}
          aria-label={t.comunicacion.placeholder_whatsapp}
          rows={3}
        />
        <Button onClick={enviar} disabled={enviando || !texto.trim()}>
          {enviando ? t.comun.guardando : t.comunicacion.enviar_whatsapp}
        </Button>
        {hayBorrador && (
          <Button variant="secondary" onClick={descartar} disabled={descartando}>
            {t.comunicacion.descartar_borrador}
          </Button>
        )}
        {emergencia && (
          <Button variant="secondary" onClick={marcarAtendida} disabled={atendiendo}>
            {t.emergencias.marcar_atendida}
          </Button>
        )}
      </div>
    </div>
  );
}
