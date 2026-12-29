// ---------------------------------------------------------------------------
// probar_matricula_vencida.mjs — ¿la matrícula vencida deja un turno de guardia descubierto?
//
// Uso, desde la raíz del producto, con la base local levantada:
//   node scripts/probar_matricula_vencida.mjs
//
// Devuelve 0 si todo dio lo esperado y 1 si no.
//
// QUÉ PRUEBA, en la base:
//   - mientras corre el plazo no se abre ninguna suspensión;
//   - terminado el plazo se abre una sola, y el Asistente conserva sus turnos;
//   - se le siguen generando los días de su turno fijo, y no se le puede dar un turno nuevo;
//   - el turno pasa al reemplazo y puede volver al titular aunque la matrícula siga vencida;
//   - al aprobarse la matrícula renovada termina, y si nadie lo reemplazó no queda registrada;
//   - quien nunca tuvo la matrícula aprobada no entra;
//   - el trabajo de otra Prestadora no la abre, y una persona con sesión no puede pedirla.
//
// Todo corre adentro de una transacción que termina en ROLLBACK: no queda nada cambiado.
// ---------------------------------------------------------------------------

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const toml = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');
const proyecto = toml.match(/^\s*project_id\s*=\s*"([^"]+)"/m)?.[1];
if (!proyecto) throw new Error('No encontré project_id en supabase/config.toml.');

const SQL = String.raw`
BEGIN;
CREATE TEMP TABLE fallas (que text);
GRANT ALL ON fallas TO PUBLIC;

CREATE FUNCTION pg_temp.trabajo(p_prestadora uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  PERFORM set_config('request.jwt.claims',
    jsonb_build_object('role', 'trabajo_sin_persona', 'prestadora_id', p_prestadora)::text, true);
  SET LOCAL ROLE trabajo_sin_persona;
END; $f$;

CREATE FUNCTION pg_temp.esperar(p_que text, p_ok boolean) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_ok IS NOT TRUE THEN INSERT INTO fallas VALUES (p_que); END IF;
END; $f$;

DO $prueba$
DECLARE
  c_prestadora constant uuid := '11111111-1111-4111-8111-111111111111';
  c_otra       constant uuid := '22222222-2222-4222-8222-222222222222';
  c_titular    constant uuid := '30000000-0000-4000-8000-000000000002';
  c_reemplazo  constant uuid := '30000000-0000-4000-8000-000000000003';
  v_tipo uuid; v_documento uuid; v_ausencia uuid; v_cobertura uuid; v_serie uuid := gen_random_uuid();
  v_turno turnos_guardia; v_n integer; v_nuevo uuid; v_hoy date;
BEGIN
  v_hoy := interno.hoy_de_la_prestadora(c_prestadora);
  SELECT r.tipo_asistente_id, t.id INTO v_tipo, v_documento
    FROM tipos_documento_por_tipo_asistente r JOIN tipos_documento_asistente t ON t.id = r.tipo_documento_id
   WHERE t.prestadora_id = c_prestadora AND t.impide_trabajar AND t.vencimiento = 'fecha_del_documento' LIMIT 1;
  PERFORM pg_temp.esperar('la matrícula no pide fecha de vencimiento', v_documento IS NOT NULL);

  UPDATE asistentes SET tipo_asistente_id = v_tipo WHERE id = c_titular;
  UPDATE asistentes SET canales = ARRAY['directa'] WHERE id = c_reemplazo;
  SELECT * INTO v_turno FROM turnos_guardia WHERE asistente_id = c_titular AND estado = 'programada' LIMIT 1;
  INSERT INTO series_turnos_guardia (id, prestadora_id, asistente_id, paciente_id, dias_semana, hora_inicio, hora_fin,
                                     modalidad, vigente_desde, servicio_id)
  VALUES (v_serie, c_prestadora, NULL, v_turno.paciente_id, ARRAY[interno.dia_de_la_semana(v_turno.fecha)], v_turno.hora_inicio, v_turno.hora_fin,
          v_turno.modalidad, v_hoy, v_turno.servicio_id);
  UPDATE series_turnos_guardia SET asistente_id = c_titular WHERE id = v_serie;

  -- Quien nunca tuvo la matrícula aprobada no entra.
  PERFORM pg_temp.trabajo(c_prestadora);
  SELECT count(*) INTO v_n FROM revisar_suspensiones_por_documentos();
  PERFORM pg_temp.esperar('se abrió para quien nunca tuvo la matrícula', v_n = 0);
  RESET ROLE;

  INSERT INTO documentos_asistente (prestadora_id, asistente_id, tipo_documento_id, estado, fecha_vencimiento, ruta_archivo)
  VALUES (c_prestadora, c_titular, v_documento, 'aprobado', v_hoy - 5, 'prueba');
  UPDATE documentos_asistente SET estado = 'aprobado' WHERE asistente_id = c_titular AND tipo_documento_id = v_documento;

  UPDATE tipos_documento_asistente SET dias_de_gracia = 10 WHERE id = v_documento;
  PERFORM pg_temp.trabajo(c_prestadora);
  SELECT count(*) INTO v_n FROM revisar_suspensiones_por_documentos();
  PERFORM pg_temp.esperar('se abrió mientras corría el plazo', v_n = 0);
  RESET ROLE;

  UPDATE tipos_documento_asistente SET dias_de_gracia = 2 WHERE id = v_documento;
  PERFORM pg_temp.trabajo(c_otra);
  PERFORM * FROM revisar_suspensiones_por_documentos();
  RESET ROLE;
  PERFORM pg_temp.esperar('la abrió el trabajo de otra Prestadora',
    NOT EXISTS (SELECT 1 FROM ausencias WHERE asistente_id = c_titular AND tipo = 'suspension_por_documentos'));

  PERFORM pg_temp.trabajo(c_prestadora);
  SELECT count(*) INTO v_n FROM revisar_suspensiones_por_documentos();
  PERFORM pg_temp.esperar('no se abrió al terminar el plazo', v_n = 1);
  SELECT count(*) INTO v_n FROM revisar_suspensiones_por_documentos();
  PERFORM pg_temp.esperar('se avisó dos veces', v_n = 0);
  PERFORM pg_temp.esperar('perdió su turno',
    (SELECT asistente_id FROM turnos_guardia WHERE id = v_turno.id) = c_titular);

  -- El día nuevo de su turno fijo.
  BEGIN
    INSERT INTO turnos_guardia (prestadora_id, asistente_id, paciente_id, servicio_id, serie_id, fecha, hora_inicio, hora_fin, modalidad)
    VALUES (c_prestadora, c_titular, v_turno.paciente_id, v_turno.servicio_id, v_serie, v_turno.fecha + 7, v_turno.hora_inicio, v_turno.hora_fin, v_turno.modalidad);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.esperar('no se generó el día de su turno fijo: ' || SQLERRM, false);
  END;
  -- Un turno suelto nuevo no le corresponde.
  BEGIN
    INSERT INTO turnos_guardia (prestadora_id, asistente_id, paciente_id, servicio_id, fecha, hora_inicio, hora_fin, modalidad)
    VALUES (c_prestadora, c_titular, v_turno.paciente_id, v_turno.servicio_id, v_turno.fecha + 14, v_turno.hora_inicio, v_turno.hora_fin, v_turno.modalidad);
    PERFORM pg_temp.esperar('se le dio un turno nuevo', false);
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.esperar('el rechazo no fue por los documentos: ' || SQLERRM, SQLERRM LIKE 'documentos_bloquean%');
  END;

  -- El turno pasa al reemplazo que aceptó, y vuelve si después no puede.
  SELECT id INTO v_ausencia FROM ausencias WHERE asistente_id = c_titular AND tipo = 'suspension_por_documentos';
  RESET ROLE;
  INSERT INTO coberturas_de_ausencia (prestadora_id, ausencia_id, asistente_sustituto_id, aceptada_at)
  VALUES (c_prestadora, v_ausencia, c_reemplazo, now()) RETURNING id INTO v_cobertura;
  PERFORM pg_temp.trabajo(c_prestadora);
  PERFORM cubrir_turno_guardia_con_sustituto(v_turno.id, c_reemplazo, v_ausencia, v_cobertura);
  PERFORM pg_temp.esperar('el turno no pasó al reemplazo',
    (SELECT asistente_id FROM turnos_guardia WHERE id = v_turno.id) = c_reemplazo);
  BEGIN
    UPDATE turnos_guardia SET asistente_id = c_titular WHERE id = v_turno.id;
    PERFORM pg_temp.esperar('el turno no volvió al titular',
      (SELECT asistente_id FROM turnos_guardia WHERE id = v_turno.id) = c_titular);
  EXCEPTION WHEN OTHERS THEN
    PERFORM pg_temp.esperar('el turno no pudo volver al titular: ' || SQLERRM, false);
  END;
  RESET ROLE;

  -- Se aprueba la matrícula renovada.
  UPDATE documentos_asistente SET fecha_vencimiento = v_hoy + 300
   WHERE asistente_id = c_titular AND tipo_documento_id = v_documento;
  PERFORM pg_temp.trabajo(c_prestadora);
  PERFORM * FROM revisar_suspensiones_por_documentos();
  PERFORM pg_temp.esperar('no terminó al aprobarse la matrícula',
    (SELECT fecha_vuelta_real IS NOT NULL AND fecha_fin IS NOT NULL FROM ausencias WHERE id = v_ausencia));
  RESET ROLE;

  -- La misma historia sin que nadie llegue a reemplazarlo: no queda registrada.
  UPDATE documentos_asistente SET fecha_vencimiento = v_hoy - 5
   WHERE asistente_id = c_titular AND tipo_documento_id = v_documento;
  PERFORM pg_temp.trabajo(c_prestadora);
  SELECT ausencia_id INTO v_nuevo FROM revisar_suspensiones_por_documentos();
  PERFORM pg_temp.esperar('no se abrió la segunda vez', v_nuevo IS NOT NULL);
  RESET ROLE;
  UPDATE documentos_asistente SET fecha_vencimiento = v_hoy + 300
   WHERE asistente_id = c_titular AND tipo_documento_id = v_documento;
  PERFORM pg_temp.trabajo(c_prestadora);
  PERFORM * FROM revisar_suspensiones_por_documentos();
  PERFORM pg_temp.esperar('quedó registrada sin reemplazo', NOT EXISTS (SELECT 1 FROM ausencias WHERE id = v_nuevo));
  RESET ROLE;

  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM * FROM revisar_suspensiones_por_documentos();
    PERFORM pg_temp.esperar('una persona con sesión pudo pedirla', false);
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
END;
$prueba$;

SELECT 'RESULTADO:' || coalesce(string_agg(que, ' | '), '') FROM fallas;
ROLLBACK;
`;

let salida;
try {
  salida = execFileSync('docker', ['exec', '-i', `supabase_db_${proyecto}`, 'psql', '-U', 'supabase_admin', '-d', 'postgres',
    '-At', '-q', '-v', 'ON_ERROR_STOP=1'], { input: SQL, encoding: 'utf8', timeout: 60_000, stdio: ['pipe', 'pipe', 'pipe'] });
} catch (error) {
  console.error('La prueba no pudo correr:', error.stderr || error.message);
  process.exit(1);
}
const resultado = salida.match(/RESULTADO:(.*)/)?.[1];
if (resultado !== '') {
  console.error('FALLA:', resultado ?? 'no devolvió resultado');
  process.exit(1);
}
console.log('La matrícula vencida no deja ningún turno descubierto: el Asistente sigue hasta que otro lo reemplaza, y vuelve cuando se aprueba la renovada.');
