-- Borra los cinco registros que dejaron las pruebas de importar planillas:
-- tres Asistentes, un Cliente y un Paciente, todos con nombre «Import …»,
-- junto con sus accesos, teléfonos, datos de salud y avisos.
-- Lo ordenó el Desarrollador. Los bloqueos que impiden borrar personas y
-- pacientes se apagan sólo dentro de esta migración y se vuelven a encender.
-- Los registros existen sólo en la base en vivo: en una base armada desde cero
-- esa Prestadora no está y la migración no hace nada.

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.prestadoras WHERE id = '4e84b0e7-1729-4d07-9e70-56fdbd54cd89') THEN
    INSERT INTO interno.borrados_en_curso (prestadora_id, paciente_id, txid)
    VALUES ('4e84b0e7-1729-4d07-9e70-56fdbd54cd89', '29ad741e-095d-416c-9aa3-b3ed90e8419d', txid_current());

    ALTER TABLE public.pacientes DISABLE TRIGGER el_paciente_no_se_borra;
    ALTER TABLE public.personas DISABLE TRIGGER la_persona_no_se_borra;

    DELETE FROM public.informacion_de_salud_del_paciente WHERE paciente_id = '29ad741e-095d-416c-9aa3-b3ed90e8419d';
    DELETE FROM public.pacientes WHERE id = '29ad741e-095d-416c-9aa3-b3ed90e8419d';

    DELETE FROM public.plazos_de_ubicacion_avisados
     WHERE asistente_id IN ('8e99979c-4545-4d6d-9d60-ecbdb3965639','26fd3473-bdae-4e14-8b64-4aea3e6aca2f','c9322bfc-579c-4f39-91a6-496efa05b963');

    -- Borrar la cuenta arrastra al Asistente o al Cliente, sus relaciones y sus enlaces de activación.
    DELETE FROM public.usuarios
     WHERE id IN ('8e99979c-4545-4d6d-9d60-ecbdb3965639','26fd3473-bdae-4e14-8b64-4aea3e6aca2f','c9322bfc-579c-4f39-91a6-496efa05b963','07f1d7e4-d452-432e-805f-5030540197b9');
    DELETE FROM public.clientes WHERE id = '07f1d7e4-d452-432e-805f-5030540197b9';
    DELETE FROM public.asistentes
     WHERE id IN ('8e99979c-4545-4d6d-9d60-ecbdb3965639','26fd3473-bdae-4e14-8b64-4aea3e6aca2f','c9322bfc-579c-4f39-91a6-496efa05b963');
    DELETE FROM auth.users
     WHERE id IN ('8e99979c-4545-4d6d-9d60-ecbdb3965639','26fd3473-bdae-4e14-8b64-4aea3e6aca2f','c9322bfc-579c-4f39-91a6-496efa05b963','07f1d7e4-d452-432e-805f-5030540197b9');

    DELETE FROM public.telefonos_de_la_persona
     WHERE persona_id IN ('0b76e38b-9623-4f47-a0f3-6b00f0413b32','e7c576e6-d11d-4008-a498-137772c47efe');
    DELETE FROM public.personas
     WHERE id IN ('0b76e38b-9623-4f47-a0f3-6b00f0413b32','e7c576e6-d11d-4008-a498-137772c47efe');

    ALTER TABLE public.pacientes ENABLE TRIGGER el_paciente_no_se_borra;
    ALTER TABLE public.personas ENABLE TRIGGER la_persona_no_se_borra;

    DELETE FROM interno.borrados_en_curso WHERE txid = txid_current();
  END IF;
END
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
