// ---------------------------------------------------------------------------
// probar_cobertura_de_turnos_guardia.mjs — ¿la base cubre un turno de guardia como dice la regla?
//
// Uso, desde la raíz del producto, con la base local levantada y sembrada:
//   node scripts/probar_cobertura_de_turnos_guardia.mjs
//
// Devuelve 0 si la base se comportó como debe y 1 si no.
//
// POR QUÉ EXISTE. Las pruebas del backend contestan con una base de mentira: no ven los permisos,
// ni las políticas, ni los disparadores. Acá cada paso lo da quien lo da en la realidad —el trabajo
// sin persona, el Asistente, la Coordinadora— con su propia sesión y contra la base verdadera.
//
// QUÉ PRUEBA, en orden:
//   1. La consulta de reemplazo. La abre el trabajo sin persona, la contesta sólo el Asistente
//      consultado, y la base anota la hora de la respuesta.
//   2. La elección. La Coordinadora elige a quien contestó que está disponible, y a nadie más. El
//      turno pasa a ese Asistente, el pedido queda resuelto y no se vuelve a elegir ni a contestar.
//   3. El cierre del pedido. Cerrar el turno porque lo cubrió la Coordinadora resuelve el pedido de
//      ese turno y deja abierto el de otro. El trabajo sin persona resuelve el que queda, y un
//      pedido resuelto no cambia.
//   4. El equipo del Servicio. La Coordinadora suma y retira a un Asistente; un Asistente no puede.
//   5. El egreso sin relevo. Se anota una sola vez por turno, y sólo en un turno con llegada.
//   6. Las advertencias al asignar. Quedan anotadas junto con la asignación de un turno, de un turno
//      ausente y de un turno fijo; sin advertencias o sin asignación no se anota nada, y nadie las
//      corrige ni las borra.
// En cada uno se comprueba además que la otra Prestadora no ve ni cambia nada, y que la que no
// puede tocar lo ajeno sí puede trabajar con lo suyo.
//
// CÓMO ENTRA. Adentro de la base local, con el rol y los datos de sesión de cada uno. Los turnos
// son inventados y los arma la prueba, en días en que la siembra no tiene ninguno. Todo corre adentro de una
// transacción que se deshace al final: no deja nada escrito.
// ---------------------------------------------------------------------------

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');

// El contenedor sale de `supabase/config.toml`, como en `probar_aislamiento_en_la_base.mjs`.
const CONTENEDOR = process.env.CONTENEDOR_BASE || (() => {
  const toml = readFileSync(join(RAIZ, 'supabase', 'config.toml'), 'utf8');
  const id = toml.match(/^\s*project_id\s*=\s*"([^"]+)"/m);
  if (!id) throw new Error('No encontré project_id en supabase/config.toml.');
  return `supabase_db_${id[1]}`;
})();

// Los de la siembra.
const PRESTADORA = '11111111-1111-4111-8111-111111111111';
const COORDINADORA = '20000000-0000-4000-8000-000000000003';
const TITULAR = '30000000-0000-4000-8000-000000000002';
const REEMPLAZO = '30000000-0000-4000-8000-000000000001';
const OTRO_ASISTENTE = '30000000-0000-4000-8000-000000000004';
const SERVICIO = '60000000-0000-4000-8000-000000000002';
const PACIENTE = '50000000-0000-4000-8000-000000000002';
const OTRA_PRESTADORA = '22222222-2222-4222-8222-222222222222';
const ADMINISTRADOR_DE_LA_OTRA = '50000000-0000-4000-8000-000000000001';
const SERVICIO_DE_LA_OTRA = '70000000-0000-4000-8000-000000000001';
const ASISTENTE_DE_LA_OTRA = '50000000-0000-4000-8000-000000000003';

// Los que arma la prueba: seis turnos, un turno fijo y tres pedidos de reemplazo.
const TURNO_FIJO = 'f3000000-0000-4000-8000-000000000001';
const turno = (n) => `f1000000-0000-4000-8000-00000000000${n}`;
const pedido = (n) => `f2000000-0000-4000-8000-00000000000${n}`;

// Cada paso: qué se hace, quién lo hace, qué se le pide a la base y qué tiene que contestar.
// Lo que contesta es el valor pedido o, si la base lo rechazó, el motivo del rechazo.
const PERSONA = (id) => ({ persona: id });
const TRABAJO = (prestadora) => ({ prestadora });
const LA_BASE = {}; // Sin sesión: mira cómo quedó la fila de verdad, sin que nada la filtre.

const SIN_POLITICA = (tabla) => `new row violates row-level security policy for table "${tabla}"`;

// Cuántas filas tocó una escritura.
const tocadas = (escritura) => `WITH x AS (${escritura} RETURNING 1) SELECT count(*) FROM x`;

const abrirPedido = (n, delTurno) => tocadas(`
  INSERT INTO public.incidentes_relevo (id, prestadora_id, turno_guardia_entrante_id)
  VALUES ('${pedido(n)}', '${PRESTADORA}', '${turno(delTurno)}')`);
const consultar = (n, asistente, prestadora = PRESTADORA) => tocadas(`
  INSERT INTO public.consultas_de_relevo (prestadora_id, incidente_id, asistente_id, rol, origen)
  VALUES ('${prestadora}', '${pedido(n)}', '${asistente}', 'suplente', 'automatica')`);
const contestar = (respuesta, minutos) => tocadas(`
  UPDATE public.consultas_de_relevo SET respuesta = '${respuesta}', minutos_que_indica = ${minutos}
   WHERE incidente_id = '${pedido(1)}' AND asistente_id = '${REEMPLAZO}'`);
const elegir = (asistente) => `
  SELECT public.elegir_el_relevo('${pedido(1)}', '${asistente}', false, 'Reemplazo inventado', NULL)`;
const cerrar = (n) => `
  SELECT public.cerrar_turno_guardia('${turno(n)}',
    (current_date - 20 + time '13:00') AT TIME ZONE 'America/Argentina/Buenos_Aires', false,
    (SELECT id FROM public.motivos_cierre_turno_guardia
      WHERE prestadora_id = '${PRESTADORA}' AND clave = 'lo_cubrio_el_coordinador'),
    NULL, '${COORDINADORA}')`;
const comoQuedo = (n) => `
  SELECT CASE WHEN resuelto_at IS NULL THEN 'abierto'
         ELSE concat_ws('/', resuelto_por_tipo, resuelto_por_id, resuelto_por_usuario) END
    FROM public.incidentes_relevo WHERE id = '${pedido(n)}'`;
const alEquipo = (servicio, asistente, situacion, francos, prestadora = PRESTADORA) => tocadas(`
  INSERT INTO public.equipo_servicio (prestadora_id, servicio_id, asistente_id, situacion, cubre_francos)
  VALUES ('${prestadora}', '${servicio}', '${asistente}', '${situacion}', ${francos})
  ON CONFLICT (servicio_id, asistente_id)
  DO UPDATE SET situacion = EXCLUDED.situacion, cubre_francos = EXCLUDED.cubre_francos`);
const anotarEgreso = (n, origen) => `
  SELECT public.anotar_egreso_sin_relevo('${turno(n)}', '${origen}', now())->>'nuevo'`;
const ADVERTENCIAS = `'[{"clave": "superposicion", "valores": {"desde": "14:00", "hasta": "20:00"}, "grave": true}]'::jsonb`;
const asignar = (n, asistente, advertencias = ADVERTENCIAS) => `
  SELECT public.asignar_turno_guardia('${turno(n)}', '${asistente}', p_avisos => ${advertencias})->>'sin_cambios'`;
const anotadas = (donde) => `
  SELECT concat_ws('/', count(*), min(usuario_id::text), min(asistente_id::text), min(avisos->0->>'clave'))
    FROM public.auditoria_asignaciones_con_aviso WHERE ${donde}`;
const cuantos = (tabla, donde) => `SELECT count(*) FROM public.${tabla} WHERE ${donde}`;

const PASOS = [
  // 1. La consulta de reemplazo.
  ['el trabajo sin persona abre el pedido', TRABAJO(PRESTADORA), abrirPedido(1, 1), '1'],
  ['el trabajo sin persona consulta a un Asistente', TRABAJO(PRESTADORA), consultar(1, REEMPLAZO), '1'],
  ['el trabajo sin persona consulta a otro Asistente', TRABAJO(PRESTADORA), consultar(1, OTRO_ASISTENTE), '1'],
  ['la otra Prestadora ve el pedido', TRABAJO(OTRA_PRESTADORA), cuantos('incidentes_relevo', `id = '${pedido(1)}'`), '0'],
  ['la otra Prestadora ve las consultas', TRABAJO(OTRA_PRESTADORA), cuantos('consultas_de_relevo', `incidente_id = '${pedido(1)}'`), '0'],
  ['la otra Prestadora consulta por este pedido', TRABAJO(OTRA_PRESTADORA), consultar(1, ASISTENTE_DE_LA_OTRA), SIN_POLITICA('consultas_de_relevo')],
  ['el Asistente consultado ve sólo su consulta', PERSONA(REEMPLAZO), cuantos('consultas_de_relevo', `incidente_id = '${pedido(1)}'`), '1'],
  ['la Coordinadora elige a quien todavía no contestó', PERSONA(COORDINADORA), elegir(REEMPLAZO), 'relevo_sin_respuesta_disponible'],
  ['otro Asistente contesta la consulta ajena', PERSONA(OTRO_ASISTENTE), contestar('disponible', 5), '0'],
  ['la Coordinadora contesta por el Asistente', PERSONA(COORDINADORA), contestar('disponible', 5), '0'],
  ['el Asistente contesta que está disponible', PERSONA(REEMPLAZO), contestar('disponible', 20), '1'],
  ['la base anotó la respuesta con su hora', LA_BASE, `
    SELECT concat_ws('/', respuesta, minutos_que_indica, respondido_at IS NOT NULL)
      FROM public.consultas_de_relevo WHERE incidente_id = '${pedido(1)}' AND asistente_id = '${REEMPLAZO}'`, 'disponible/20/t'],

  // 2. La elección.
  ['la otra Prestadora elige en este pedido', PERSONA(ADMINISTRADOR_DE_LA_OTRA), elegir(REEMPLAZO), 'reasignacion_sin_turno_guardia'],
  ['el trabajo sin persona elige', TRABAJO(PRESTADORA), elegir(REEMPLAZO), 'permission denied for function elegir_el_relevo'],
  ['la Coordinadora elige a quien no contestó', PERSONA(COORDINADORA), elegir(OTRO_ASISTENTE), 'relevo_sin_respuesta_disponible'],
  ['el turno, antes de la elección', LA_BASE, `SELECT asistente_id FROM public.turnos_guardia WHERE id = '${turno(1)}'`, TITULAR],
  ['la Coordinadora elige a quien está disponible, y recibe a quién reemplaza', PERSONA(COORDINADORA), elegir(REEMPLAZO), TITULAR],
  ['el turno, después de la elección', LA_BASE, `SELECT asistente_id FROM public.turnos_guardia WHERE id = '${turno(1)}'`, REEMPLAZO],
  ['el pedido, después de la elección', LA_BASE, comoQuedo(1), `suplente/${REEMPLAZO}/${COORDINADORA}`],
  ['la Coordinadora vuelve a elegir', PERSONA(COORDINADORA), elegir(REEMPLAZO), 'relevo_ya_resuelto'],
  ['el Asistente contesta con el pedido resuelto', PERSONA(REEMPLAZO), contestar('no_disponible', 'NULL'), '0'],

  // 3. El cierre del pedido.
  ['el trabajo sin persona abre el segundo pedido', TRABAJO(PRESTADORA), abrirPedido(2, 2), '1'],
  ['el trabajo sin persona abre el tercer pedido', TRABAJO(PRESTADORA), abrirPedido(3, 3), '1'],
  ['la Coordinadora cierra el turno porque lo cubrió ella', PERSONA(COORDINADORA), `WITH c AS MATERIALIZED (${cerrar(2)}) SELECT 'cerrado' FROM c`, 'cerrado'],
  ['el turno cerrado', LA_BASE, `SELECT estado FROM public.turnos_guardia WHERE id = '${turno(2)}'`, 'cubierta_por_el_coordinador'],
  ['el pedido de ese turno', LA_BASE, comoQuedo(2), `coordinador/${COORDINADORA}`],
  ['el pedido del otro turno', LA_BASE, comoQuedo(3), 'abierto'],
  ['la otra Prestadora resuelve el que queda abierto', TRABAJO(OTRA_PRESTADORA), tocadas(`
    UPDATE public.incidentes_relevo SET resuelto_at = now(), resuelto_por_tipo = 'coordinador' WHERE id = '${pedido(3)}'`), '0'],
  ['el trabajo sin persona resuelve el que queda abierto', TRABAJO(PRESTADORA), tocadas(`
    UPDATE public.incidentes_relevo SET resuelto_at = now(), resuelto_por_tipo = 'coordinador' WHERE id = '${pedido(3)}'`), '1'],
  ['el pedido que resolvió el trabajo sin persona', LA_BASE, comoQuedo(3), 'coordinador'],

  // 4. El equipo del Servicio.
  ['la Coordinadora suma a un Asistente que cubre francos', PERSONA(COORDINADORA), alEquipo(SERVICIO, REEMPLAZO, 'sumada', true), '1'],
  ['el equipo, con el Asistente sumado', PERSONA(COORDINADORA), `
    SELECT concat_ws('/', situacion, cubre_francos) FROM public.equipo_servicio
     WHERE servicio_id = '${SERVICIO}' AND asistente_id = '${REEMPLAZO}'`, 'sumada/t'],
  ['un Asistente se suma a sí mismo', PERSONA(OTRO_ASISTENTE), alEquipo(SERVICIO, OTRO_ASISTENTE, 'sumada', false), SIN_POLITICA('equipo_servicio')],
  ['la Coordinadora lo retira y lo deja cubriendo francos', PERSONA(COORDINADORA), alEquipo(SERVICIO, REEMPLAZO, 'sacada', true),
    'new row for relation "equipo_servicio" violates check constraint "equipo_servicio_sacada_no_cubre_francos"'],
  ['la Coordinadora lo retira', PERSONA(COORDINADORA), alEquipo(SERVICIO, REEMPLAZO, 'sacada', false), '1'],
  ['la otra Prestadora ve el equipo de este Servicio', PERSONA(ADMINISTRADOR_DE_LA_OTRA), cuantos('equipo_servicio', `servicio_id = '${SERVICIO}'`), '0'],
  ['la otra Prestadora suma a su Asistente a este Servicio', PERSONA(ADMINISTRADOR_DE_LA_OTRA),
    alEquipo(SERVICIO, ASISTENTE_DE_LA_OTRA, 'sumada', false), SIN_POLITICA('equipo_servicio')],
  ['la otra Prestadora suma a su Asistente a su propio Servicio', PERSONA(ADMINISTRADOR_DE_LA_OTRA),
    alEquipo(SERVICIO_DE_LA_OTRA, ASISTENTE_DE_LA_OTRA, 'sumada', false, OTRA_PRESTADORA), '1'],

  // 5. El egreso sin relevo.
  ['la otra Prestadora anota el egreso de este turno', TRABAJO(OTRA_PRESTADORA), anotarEgreso(4, 'relevo_sin_nadie'), 'turno_guardia_sin_entrada'],
  ['el egreso de un turno sin llegada', TRABAJO(PRESTADORA), anotarEgreso(3, 'relevo_sin_nadie'), 'turno_guardia_sin_entrada'],
  ['el egreso con un origen que no existe', TRABAJO(PRESTADORA), anotarEgreso(4, 'inventado'), 'origen_desconocido'],
  ['el egreso, la primera vez', TRABAJO(PRESTADORA), anotarEgreso(4, 'relevo_sin_nadie'), 'true'],
  ['el egreso, la segunda vez', TRABAJO(PRESTADORA), anotarEgreso(4, 'ubicacion_fuera'), 'false'],
  ['el egreso guardado', LA_BASE, `
    SELECT string_agg(concat_ws('/', origen, asistente_id), ',') FROM public.egresos_sin_relevo WHERE turno_guardia_id = '${turno(4)}'`, `relevo_sin_nadie/${TITULAR}`],
  ['la Coordinadora ve el egreso', PERSONA(COORDINADORA), cuantos('egresos_sin_relevo', `turno_guardia_id = '${turno(4)}'`), '1'],
  ['la otra Prestadora ve el egreso', PERSONA(ADMINISTRADOR_DE_LA_OTRA), cuantos('egresos_sin_relevo', `turno_guardia_id = '${turno(4)}'`), '0'],

  // 6. Las advertencias al asignar.
  ['la Coordinadora asigna el turno con una advertencia a la vista', PERSONA(COORDINADORA), asignar(5, REEMPLAZO), 'false'],
  ['la advertencia de ese turno', LA_BASE, anotadas(`turno_guardia_id = '${turno(5)}'`), `1/${COORDINADORA}/${REEMPLAZO}/superposicion`],
  ['la Coordinadora vuelve a asignarlo a quien ya lo espera', PERSONA(COORDINADORA), asignar(5, REEMPLAZO), 'true'],
  ['la asignación que no cambió nada no anota otra', LA_BASE, anotadas(`turno_guardia_id = '${turno(5)}'`), `1/${COORDINADORA}/${REEMPLAZO}/superposicion`],
  ['la Coordinadora lo asigna sin advertencias', PERSONA(COORDINADORA), asignar(5, TITULAR, "'[]'::jsonb"), 'false'],
  ['sin advertencias no se anota nada', LA_BASE, cuantos('auditoria_asignaciones_con_aviso', `turno_guardia_id = '${turno(5)}'`), '1'],
  ['la otra Prestadora asigna este turno', PERSONA(ADMINISTRADOR_DE_LA_OTRA), asignar(5, ASISTENTE_DE_LA_OTRA), 'turno_guardia_no_encontrado'],
  ['la asignación rechazada no anota nada', LA_BASE, cuantos('auditoria_asignaciones_con_aviso', `turno_guardia_id = '${turno(5)}'`), '1'],
  ['la Coordinadora cubre un turno ausente con una advertencia', PERSONA(COORDINADORA), `
    SELECT public.reasignar_turno_guardia_por_emergencia('${turno(6)}', '${REEMPLAZO}', 'Reemplazo inventado', p_avisos => ${ADVERTENCIAS})::text`, ''],
  ['la advertencia del turno ausente', LA_BASE, anotadas(`turno_guardia_id = '${turno(6)}'`), `1/${COORDINADORA}/${REEMPLAZO}/superposicion`],
  ['la Coordinadora asigna el turno fijo con una advertencia', PERSONA(COORDINADORA), `
    SELECT public.asignar_serie('${TURNO_FIJO}', '${REEMPLAZO}', ${ADVERTENCIAS})->>'sin_cambios'`, 'false'],
  ['la advertencia del turno fijo', LA_BASE, anotadas(`serie_id = '${TURNO_FIJO}'`), `1/${COORDINADORA}/${REEMPLAZO}/superposicion`],
  ['la Coordinadora borra una advertencia anotada', PERSONA(COORDINADORA), tocadas('DELETE FROM public.auditoria_asignaciones_con_aviso'),
    'permission denied for table auditoria_asignaciones_con_aviso'],
  ['la Coordinadora corrige una advertencia anotada', PERSONA(COORDINADORA), tocadas("UPDATE public.auditoria_asignaciones_con_aviso SET created_at = now()"),
    'permission denied for table auditoria_asignaciones_con_aviso'],
  ['la otra Prestadora ve las advertencias', PERSONA(ADMINISTRADOR_DE_LA_OTRA), cuantos('auditoria_asignaciones_con_aviso', `prestadora_id = '${PRESTADORA}'`), '0'],
];

const texto = (v) => (v == null ? 'NULL' : `'${v}'`);

const SQL = `
BEGIN;

-- Hace un pedido con la sesión de quien se diga y contesta el valor o el motivo del rechazo.
CREATE FUNCTION pg_temp.hacer(p_persona uuid, p_prestadora uuid, p_pedido text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  BEGIN
    IF p_persona IS NOT NULL THEN
      PERFORM set_config('request.jwt.claims',
        jsonb_build_object('sub', p_persona, 'role', 'authenticated')::text, true);
      SET LOCAL ROLE authenticated;
    ELSIF p_prestadora IS NOT NULL THEN
      PERFORM set_config('request.jwt.claims',
        jsonb_build_object('role', 'trabajo_sin_persona', 'prestadora_id', p_prestadora)::text, true);
      SET LOCAL ROLE trabajo_sin_persona;
    END IF;
    EXECUTE p_pedido INTO v;
  EXCEPTION WHEN OTHERS THEN
    v := SQLERRM;
  END;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN COALESCE(v, 'nada');
END; $f$;

-- Los turnos, todos del mismo Servicio y en días en que la siembra no tiene ninguno: el 1 es el
-- que se cubre con un reemplazo, el 2 lo cubre la Coordinadora, el 3 sigue sin nadie, el 4 tiene
-- la llegada marcada, y el 5 y el 6 se asignan con advertencias.
INSERT INTO public.turnos_guardia
  (id, prestadora_id, servicio_id, asistente_id, paciente_id, coordinador_id, fecha, hora_inicio,
   hora_fin, dias_hasta_el_fin, modalidad, estado, canal_modalidad, checkin_at)
SELECT t.id::uuid, '${PRESTADORA}', '${SERVICIO}', '${TITULAR}', '${PACIENTE}', '${COORDINADORA}',
       current_date + t.dias, '07:00', '13:00', 0, 'presencial', t.estado, 'directa', t.llegada
  FROM (VALUES
    ('${turno(1)}', 60, 'programada', NULL::timestamptz),
    ('${turno(2)}', -20, 'ausente', NULL),
    ('${turno(3)}', -18, 'ausente', NULL),
    ('${turno(4)}', -16, 'activa', (current_date - 16 + time '07:00') AT TIME ZONE 'America/Argentina/Buenos_Aires'),
    ('${turno(5)}', 62, 'programada', NULL),
    ('${turno(6)}', -14, 'ausente', NULL)
  ) AS t(id, dias, estado, llegada);

-- El turno fijo, sin nadie asignado y sin ningún día generado.
INSERT INTO public.series_turnos_guardia
  (id, prestadora_id, servicio_id, paciente_id, dias_semana, hora_inicio, hora_fin, modalidad, vigente_desde)
VALUES ('${TURNO_FIJO}', '${PRESTADORA}', '${SERVICIO}', '${PACIENTE}', ARRAY['lunes'], '07:00', '13:00', 'presencial', current_date + 70);

-- El equipo de los dos Servicios arranca sin correcciones para los Asistentes de la prueba.
DELETE FROM public.equipo_servicio
 WHERE servicio_id IN ('${SERVICIO}', '${SERVICIO_DE_LA_OTRA}');

${PASOS.map(([, quien, pedir]) => `SELECT 'PASO:' || replace(pg_temp.hacer(${texto(quien.persona)}, ${texto(quien.prestadora)}, $pedido$${pedir}$pedido$), E'\\n', ' ');`).join('\n')}

ROLLBACK;
`;

const corrida = spawnSync(
  'docker',
  ['exec', '-i', CONTENEDOR, 'psql', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-qtA'],
  { input: SQL, encoding: 'utf8' },
);
if (corrida.error || corrida.status !== 0) {
  console.error('La prueba no pudo correr hasta el final.');
  console.error(corrida.error?.message ?? corrida.stderr.trim());
  process.exit(1);
}

const obtenido = corrida.stdout.split(/\r?\n/).filter((r) => r.startsWith('PASO:')).map((r) => r.slice(5));
const fallas = [];
if (obtenido.length !== PASOS.length) {
  fallas.push(`La prueba anotó ${obtenido.length} resultados y se esperaban ${PASOS.length}.`);
}
PASOS.forEach(([que, , , valor], i) => {
  if (obtenido[i] !== valor) fallas.push(`${que}: se esperaba «${valor}» y la base contestó «${obtenido[i]}».`);
});

if (fallas.length) {
  for (const f of fallas) console.error(f);
  process.exit(1);
}
console.log(`La base cubre un turno de guardia como dice la regla (${PASOS.length} pasos): la consulta de reemplazo, la elección, el cierre del pedido, el equipo del Servicio, el egreso sin relevo y las advertencias al asignar; la otra Prestadora no ve ni cambia nada.`);
