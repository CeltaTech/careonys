-- Cada Prestadora tiene un solo Administrador en actividad. Los desactivados no cuentan, así que
-- CeltaTech puede nombrar a otro después de desactivar al anterior. No toca filas que ya existan.
BEGIN;

CREATE UNIQUE INDEX "usuarios_un_solo_administrador_por_prestadora" ON "public"."usuarios" USING "btree" ("prestadora_id") WHERE (("rol" = 'admin_prestadora'::"text") AND ("desactivada_en" IS NULL));

NOTIFY pgrst, 'reload schema';

COMMIT;
