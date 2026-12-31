// La barra de arriba del Panel: los contadores, el desplegable de alarmas y adónde lleva cada cosa.
//
// UNA PRUEBA QUE NO PUEDE FALLAR NO PRUEBA NADA: si un contador mostrara otra cuenta, si la campana
// llevara número, si la alarma vencida no quedara arriba y en rojo, si «La tomo yo» apareciera en
// una alarma ya tomada, si la persona que la tomó no pudiera soltarla, si el Asistente en la puerta
// mandara a otra sección en vez de atenderse ahí, o si un enlace llevara a una dirección vieja,
// alguna de estas falla. Se dibuja con los textos reales del catálogo.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom/server';
import { T } from '../../../i18n/translations.js';

const tb = T['es-AR'].barra_superior;
const AHORA = new Date('2026-12-01T15:00:00Z');
const haceMinutos = (m) => new Date(AHORA.getTime() - m * 60000).toISOString();

let alarmas;
let mensajes;
let avisos;

vi.mock('../../../i18n/LocaleContext', () => ({
  useLocale: () => ({ t: T['es-AR'], locale: 'es-AR' }),
}));
vi.mock('../../../context/AuthContext', () => ({
  useAuth: () => ({ usuario: { id: 'yo', rol: 'coordinador' } }),
}));
vi.mock('../../../context/AlarmasQueSuenanContext', () => ({
  useAlarmasQueSuenan: () => alarmas,
}));
vi.mock('../../../context/PedidosDeAutorizacionContext', () => ({
  usePedidosDeAutorizacion: () => ({ recargar: () => {} }),
}));
vi.mock('../../../hooks/useMensajesSinLeer', () => ({ useMensajesSinLeer: () => mensajes }));
vi.mock('../../../hooks/useAvisosDeLaBarra', () => ({ useAvisosDeLaBarra: () => avisos }));
vi.mock('../../../hooks/useHistorialDeAvisos', () => ({
  useHistorialDeAvisos: () => ({ avisos: [], estado: 'listo', error: null, recargar: () => {} }),
}));
vi.mock('../../../pages/turnos_guardia/SolicitudDeIngresoModal', () => ({ SolicitudDeIngresoModal: () => null }));
vi.mock('../../../lib/supabaseClient', () => ({ supabase: {} }));

const { BarraSuperior } = await import('../BarraSuperior.jsx');
const { ListaDeAlarmas } = await import('../barraSuperior/ListaDeAlarmas.jsx');
const { ListaDeAvisos } = await import('../barraSuperior/ListaDeAvisos.jsx');
const { ListaDeMensajes } = await import('../barraSuperior/ListaDeMensajes.jsx');
const { destinoDeLaAlarma } = await import('../barraSuperior/destinoDeLaAlarma.js');
const { textoDelHistorial, textoDelPlazo } = await import('../barraSuperior/textosDeLaBarra.js');

const dibujar = (elemento) =>
  renderToStaticMarkup(<StaticRouter location="/turnos-guardia">{elemento}</StaticRouter>).replaceAll('&amp;', '&');

function contextoDeAlarmas({ enPie = [], estado = 'listo', tomas = {} } = {}) {
  return {
    enPie,
    estado,
    escalada: { respaldo: 15, todos: 45 },
    tomaDe: (tipo, id) => tomas[`${tipo}:${id}`] ?? null,
    tomas: { regla: { minutos_que_dura_hacerse_cargo: 60 }, trabajando: null, tomar: () => {}, soltar: async () => {} },
    recargar: () => {},
  };
}

beforeEach(() => {
  alarmas = contextoDeAlarmas();
  mensajes = { cantidad: 0, porConversacion: {}, estado: 'listo', error: null, recargar: () => {} };
  avisos = { avisos: [], total: 0, estado: 'listo', error: null, recargar: () => {} };
});

describe('los contadores de la barra', () => {
  it('cada botón cuenta lo suyo, la campana no lleva número y nada se abre solo', () => {
    alarmas = contextoDeAlarmas({
      enPie: [
        { tipo: 'incidente_relevo', id: 'r-1', desde: haceMinutos(3), seToma: true },
        { tipo: 'egreso_sin_relevo', id: 'e-1', desde: haceMinutos(3), seToma: false },
      ],
    });
    avisos = { ...avisos, total: 5 };
    mensajes = { ...mensajes, cantidad: 120 };
    const html = dibujar(<BarraSuperior />);
    expect(html).toContain(`aria-label="${tb.alarmas}: 2"`);
    expect(html).toContain(`aria-label="${tb.avisos}: 5"`);
    expect(html).toContain(`aria-label="${tb.mensajes}: 120"`);
    expect(html).toContain('>99+<');
    expect(html).toContain(`aria-label="${tb.historial}"`);
    expect(html.match(/barra-sup-contador/g)).toHaveLength(3);
    expect(html).not.toContain('barra-sup-desplegable');
  });

  it('sin nada en pie, ningún contador', () => {
    expect(dibujar(<BarraSuperior />)).not.toContain('barra-sup-contador');
  });
});

describe('el desplegable de alarmas', () => {
  const enPie = [
    { tipo: 'incidente_turno_guardia_sin_cubrir', id: 's-1', desde: haceMinutos(5), turno: 't-1', seToma: true, situacion: { clave: 'turno_proximo_sin_asistente' } },
    { tipo: 'persona_en_la_puerta', id: 'p-1', desde: haceMinutos(2), seToma: false, pedido: { id: 'p-1', asistente: 'Asistente Inventada' } },
    { tipo: 'incidente_relevo', id: 'r-1', desde: haceMinutos(20), turno: 't-2', seToma: true, situacion: { clave: 'relevo_que_no_llego' } },
    { tipo: 'emergencia_turno_guardia', id: 'm-1', desde: haceMinutos(1), turno: 't-3', seToma: true },
  ];
  const tomas = {
    'incidente_relevo:r-1': { tomada_por: 'otra', tomada_por_nombre: 'Coordinadora Inventada', tomada_at: haceMinutos(70), vence_at: haceMinutos(10) },
    'emergencia_turno_guardia:m-1': { tomada_por: 'yo', tomada_at: haceMinutos(1), vence_at: new Date(AHORA.getTime() + 59 * 60000).toISOString() },
  };

  const lista = () => {
    alarmas = contextoDeAlarmas({ enPie, tomas });
    return dibujar(<ListaDeAlarmas ahora={AHORA} onAtender={() => {}} onCerrar={() => {}} />);
  };

  it('la vencida arriba y en rojo; la que no tiene plazo, al final', () => {
    const renglones = [...lista().matchAll(/barra-sup-tono-(\w+)/g)].map((m) => m[1]);
    expect(renglones).toEqual(['vencido', 'verde', 'verde', 'neutro']);
  });

  it('sin botones para tomar, soltar ni abrir: el renglón entero abre, y dice quién la atiende', () => {
    const html = lista();
    expect(html).not.toContain('class="btn');
    expect(html).toContain('Coordinadora Inventada la está atendiendo');
  });

  it('el Asistente en la puerta se atiende ahí; las demás se abren en su turno de guardia', () => {
    const html = lista();
    expect(html).toContain(tb.persona_en_la_puerta);
    expect(html).toContain('Asistente Inventada');
    expect(html.match(/<button type="button" class="barra-sup-alarma-texto barra-sup-alarma-abre"/g)).toHaveLength(1);
    expect(html).toContain('href="/turnos-guardia?turno=t-1"');
    expect(html).toContain('href="/turnos-guardia?turno=t-2"');
    expect(html).toContain('href="/turnos-guardia?vista=emergencias&turno=t-3&alarma=m-1"');
    expect(html.match(/class="barra-sup-alarma-texto barra-sup-alarma-abre" href=/g)).toHaveLength(3);
  });

  it('los cuatro estados', () => {
    alarmas = contextoDeAlarmas({ estado: 'cargando' });
    expect(dibujar(<ListaDeAlarmas ahora={AHORA} />)).toContain(tb.cargando);
    alarmas = contextoDeAlarmas({ estado: 'error' });
    expect(dibujar(<ListaDeAlarmas ahora={AHORA} />)).toContain('role="alert"');
    alarmas = contextoDeAlarmas();
    expect(dibujar(<ListaDeAlarmas ahora={AHORA} />)).toBe('');
  });
});

describe('adónde lleva cada alarma', () => {
  it('a su turno de guardia, la emergencia con su vista, y sin turno a continuidad', () => {
    expect(destinoDeLaAlarma({ tipo: 'incidente_relevo', turno: 'a' })).toBe('/turnos-guardia?turno=a');
    expect(destinoDeLaAlarma({ tipo: 'emergencia_turno_guardia', turno: 'b' })).toBe('/turnos-guardia?vista=emergencias&turno=b');
    expect(destinoDeLaAlarma({ tipo: 'emergencia_turno_guardia' })).toBe('/turnos-guardia?vista=emergencias');
    expect(destinoDeLaAlarma({ tipo: 'emergencia_por_whatsapp', id: 'w1', conversacion: 'c1' })).toBe(
      '/comunicacion?conversacion=whatsapp%3Ac1',
    );
    expect(destinoDeLaAlarma({ tipo: 'alarma_de_presencia' })).toBe('/turnos-guardia?vista=continuidad');
    expect(destinoDeLaAlarma({ tipo: 'emergencia_turno_guardia', turno: 'b', id: 'e1' })).toBe(
      '/turnos-guardia?vista=emergencias&turno=b&alarma=e1',
    );
  });
});

describe('los textos que arma la barra', () => {
  it('la cuenta regresiva dice qué va a pasar o qué pasó', () => {
    const t = T['es-AR'];
    expect(textoDelPlazo({ motivo: 'escalada', tono: 'verde', minutos: 4 }, t)).toBe('Pasa al siguiente aviso en 4 min');
    expect(textoDelPlazo({ motivo: 'escalada', tono: 'vencido', minutos: 4 }, t)).toBe('Pasó al siguiente aviso hace 4 min');
    expect(textoDelPlazo({ motivo: 'toma', tono: 'ambar', minutos: 2 }, t)).toBe('Vuelve a sonar en 2 min');
    expect(textoDelPlazo({ motivo: null, tono: 'neutro', minutos: 9 }, t)).toBe('Hace 9 min');
  });

  it('el historial nombra la alarma y a quién se avisó', () => {
    expect(textoDelHistorial({ tipo: 'egreso_sin_relevo', escalon: 'administracion' }, T['es-AR']).alarma).toBe(
      tb.tipo_egreso_sin_relevo,
    );
    expect(textoDelHistorial({ tipo: 'incidente_relevo', escalon: 'administracion' }, T['es-AR'])).toEqual({
      alarma: tb.tipo_incidente_relevo,
      escalon: tb.escalon_administracion,
    });
  });
});

describe('avisos y mensajes', () => {
  it('cada aviso lleva a su sección', () => {
    const html = dibujar(
      <ListaDeAvisos
        avisos={[
          { clave: 'decisiones_vetadas', cantidad: 2, destino: '/decisiones-vetadas' },
          { clave: 'alertas_ia', cantidad: 1, destino: '/salud-del-paciente?vista=estado' },
        ]}
        estado="listo"
      />,
    );
    expect(html).toContain('href="/decisiones-vetadas"');
    expect(html).toContain(tb.decisiones_vetadas);
    expect(html).toContain('href="/salud-del-paciente?vista=estado"');
  });

  it('sin avisos no se dice nada', () => {
    expect(dibujar(<ListaDeAvisos avisos={[]} estado="listo" />)).toBe('');
  });

  it('cada conversación abre Comunicación con ella abierta', () => {
    const html = dibujar(<ListaDeMensajes porConversacion={{ 'interno:a-1': 3 }} estado="listo" recargar={() => {}} />);
    expect(html).toContain('href="/comunicacion?conversacion=interno%3Aa-1"');
    expect(html).toContain('href="/comunicacion"');
    expect(html).toContain('>3<');
  });

  it('sin mensajes no se dice nada, pero queda el enlace a Comunicación', () => {
    const html = dibujar(<ListaDeMensajes porConversacion={{}} estado="listo" recargar={() => {}} />);
    expect(html).not.toContain('barra-sup-nada');
    expect(html).toContain(tb.ir_a_comunicacion);
  });
});
