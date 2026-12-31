import { useCallback, useEffect, useState } from 'react';
import { useLocale } from '../../i18n/LocaleContext';
import { usePrestadoraActual } from '../../hooks/usePrestadoraActual';
import { useConfirmarDestructivo } from '../../context/ConfirmacionContext';
import { supabase } from '../../lib/supabaseClient';
import { claseBadge } from '../../lib/tonos';
import { Button } from '../../components/ui/Button';
import { Alert } from '../../components/ui/Alert';
import { FormField } from '../../components/ui/FormField';
import { EstadoLista } from '../../components/layout/EstadoLista';
import { mensajeDeError } from '../../lib/errores';
import { hoyISO } from '../../lib/horarios';
import { fechaVisible } from '../../lib/fechaVisible';
import { diasParaVencer } from '../../lib/reglaVencimientos';
import '../../styles/molde-paginas.css';
import '../tarjetas.css';

// La baja gana sobre el calendario: un certificado dado de baja se ve así aunque no haya vencido.
function estadoDe(certificado) {
  if (!certificado.activo) return 'inactivo';
  const dias = diasParaVencer(certificado.fecha_vencimiento, hoyISO());
  return dias !== null && dias < 0 ? 'vencido' : 'activo';
}

export function CertificadoTab({ asistente }) {
  const { t, locale } = useLocale();
  const prestadoraId = usePrestadoraActual();
  const [certificado, setCertificado] = useState(null);
  const [estado, setEstado] = useState('cargando');
  const [error, setError] = useState(null);
  const [emitiendo, setEmitiendo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [vencimiento, setVencimiento] = useState('');
  const [errorVencimiento, setErrorVencimiento] = useState(null);
  const confirmarDestructivo = useConfirmarDestructivo();

  const recargar = useCallback(async () => {
    setEstado('cargando');
    setError(null);
    const { data, error: errorConsulta } = await supabase
      .from('certificados')
      .select('*')
      .eq('asistente_id', asistente.id)
      .order('fecha_emision', { ascending: false })
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (errorConsulta) {
      setError(mensajeDeError(errorConsulta, t));
      setEstado('error');
      return;
    }
    setCertificado(data);
    setVencimiento(data?.fecha_vencimiento ?? '');
    setErrorVencimiento(null);
    setEstado('listo');
  }, [asistente.id, t]);

  useEffect(() => {
    recargar();
  }, [recargar]);

  async function emitirCertificado() {
    setEmitiendo(true);
    setError(null);
    const { error: errorInsert } = await supabase.from('certificados').insert({
      prestadora_id: prestadoraId,
      asistente_id: asistente.id,
      fecha_emision: hoyISO(),
    });
    setEmitiendo(false);
    if (errorInsert) {
      setError(t.comun.error_generico);
      return;
    }
    recargar();
  }

  // Si otra persona lo dio de baja mientras tanto, no cambia nada y la pestaña se pone al día.
  async function cambiar(cambios) {
    setGuardando(true);
    setError(null);
    const { error: errorCambio } = await supabase
      .from('certificados')
      .update(cambios)
      .eq('id', certificado.id)
      .eq('activo', true);
    setGuardando(false);
    if (errorCambio) {
      setError(mensajeDeError(errorCambio, t));
      return;
    }
    recargar();
  }

  // La fecha se guarda al salir del casillero. Vacía, el certificado no vence.
  function guardarVencimiento(evento) {
    const incompleta = evento.target.validity.badInput;
    if (!incompleta && vencimiento === (certificado.fecha_vencimiento ?? '')) {
      setErrorVencimiento(null);
      return;
    }
    if (incompleta || (vencimiento && vencimiento < certificado.fecha_emision)) {
      setErrorVencimiento(t.errores.motivos.fecha_invalida);
      return;
    }
    cambiar({ fecha_vencimiento: vencimiento || null });
  }

  async function darDeBaja() {
    const motivo = await confirmarDestructivo({
      texto: t.asistentes.certificado.confirmar_baja,
      confirmar: t.asistentes.certificado.dar_de_baja,
      motivo: true,
    });
    if (!motivo) return;
    cambiar({ activo: false, motivo_de_la_baja: motivo });
  }

  const etapasCompletas = asistente.estado === 'activo';

  return (
    <section className="panel-tarjeta">
      <div className="panel-tarjeta-titulo">
        <h2>{t.asistentes.certificado.titulo}</h2>
        {certificado && (
          <span className={claseBadge(estadoDe(certificado))}>
            {t.asistentes.certificado[`estado_${estadoDe(certificado)}`]}
          </span>
        )}
      </div>
      {error && <Alert variant="error">{error}</Alert>}

      <EstadoLista estado={estado} error={error} vacio={false} recargar={recargar}>
        {certificado && (
          <>
            <div className="panel-grilla panel-columnas-3">
              <div className="tarjeta-dato">
                <div className="panel-mini">{t.asistentes.certificado.fecha_emision}</div>
                <b>{fechaVisible(certificado.fecha_emision, locale)}</b>
              </div>
              {!certificado.activo && certificado.fecha_vencimiento && (
                <div className="tarjeta-dato">
                  <div className="panel-mini">{t.asistentes.certificado.fecha_vencimiento}</div>
                  <b>{fechaVisible(certificado.fecha_vencimiento, locale)}</b>
                </div>
              )}
              {!certificado.activo && (
                <>
                  <div className="tarjeta-dato">
                    <div className="panel-mini">{t.asistentes.certificado.fecha_baja}</div>
                    <b>{fechaVisible(certificado.dado_de_baja_en, locale)}</b>
                  </div>
                  <div className="tarjeta-dato">
                    <div className="panel-mini">{t.comun.motivo}</div>
                    <b>{certificado.motivo_de_la_baja}</b>
                  </div>
                </>
              )}
            </div>
            {certificado.activo && (
              <>
                <div className="molde-formgrid">
                  <FormField
                    label={t.asistentes.certificado.fecha_vencimiento}
                    name="certificado-vencimiento"
                    type="date"
                    min={certificado.fecha_emision}
                    value={vencimiento}
                    onChange={(e) => setVencimiento(e.target.value)}
                    onBlur={guardarVencimiento}
                    disabled={guardando}
                    error={errorVencimiento}
                  />
                </div>
                <div className="molde-acciones">
                  <Button variant="secondary" onClick={darDeBaja} disabled={guardando}>
                    {t.asistentes.certificado.dar_de_baja}
                  </Button>
                </div>
              </>
            )}
          </>
        )}
        {!certificado?.activo && (
          <>
            {!etapasCompletas && <Alert variant="info">{t.asistentes.certificado.requiere_activo}</Alert>}
            <div className="molde-acciones">
              <Button onClick={emitirCertificado} disabled={emitiendo || !etapasCompletas}>
                {emitiendo ? t.comun.guardando : t.asistentes.certificado.emitir}
              </Button>
            </div>
          </>
        )}
      </EstadoLista>
    </section>
  );
}
