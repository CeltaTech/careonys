-- El trabajo automático puede anotar un aviso de cobro de un acceso y guardar la información de salud
-- de un Paciente, y de una ausencia sólo escribe las marcas de sus avisos: la fecha de fin la cambia
-- una persona, y queda anotado quién.
BEGIN;

GRANT SELECT ON TABLE "public"."catalogo_acciones_registradas" TO "trabajo_sin_persona";
CREATE POLICY "catalogo_acciones_registradas_lo_lee_el_trabajo" ON "public"."catalogo_acciones_registradas" FOR SELECT TO "trabajo_sin_persona" USING (true);

GRANT ALL ON FUNCTION "interno"."la_carga_queda_pendiente"("p_paciente" "uuid") TO "trabajo_sin_persona";
GRANT ALL ON FUNCTION "interno"."coordina_al_paciente"("p_paciente" "uuid") TO "trabajo_sin_persona";

REVOKE UPDATE ON TABLE "public"."ausencias" FROM "trabajo_sin_persona";
GRANT UPDATE("aviso_ausencia_at"),UPDATE("aviso_ausencia_veces"),UPDATE("aviso_ausencia_clase"),UPDATE("pregunta_vuelta_at"),UPDATE("pregunta_vuelta_veces") ON TABLE "public"."ausencias" TO "trabajo_sin_persona";

COMMIT;

NOTIFY pgrst, 'reload schema';
