# Constancia de prácticas de seguridad reconocidas

Estado del código y de la base en vivo al 23 de diciembre de 2026.

Esta constancia es una evaluación propia. No es una certificación: la HIPAA no tiene certificaciones oficiales.

## Conclusión

**Ninguna práctica llega hoy a los doce meses.** El repositorio empieza el 7 de julio de 2026. La primera fecha en que una práctica puede cumplir doce meses es el 8 de julio de 2027.

## Qué dice la ley

Texto leído: 42 U.S.C. §17941, en [govinfo.gov](https://www.govinfo.gov/), ediciones 2023 y 2024 del Código de los Estados Unidos, y la ley 116-321, del 5 de enero de 2021.

- La autoridad debe considerar si la entidad demostró de manera adecuada que tuvo prácticas de seguridad reconocidas **durante no menos de los doce meses anteriores**.
- Esa demostración puede reducir multas, terminar antes y de manera favorable una auditoría, y reducir otras medidas acordadas.
- No tener estas prácticas no aumenta las multas.
- La ley no reemplaza la norma de seguridad de la HIPAA. Las obligaciones de esa norma siguen vigentes completas.

## Marco elegido

La ley admite tres orígenes:

1. Las normas, guías y buenas prácticas elaboradas según la sección 2(c)(15) de la ley del NIST, el Instituto Nacional de Normas y Tecnología de los Estados Unidos.
2. Las prácticas promulgadas según la sección 405(d) de la ley de ciberseguridad de 2015.
3. Otros programas de ciberseguridad reconocidos por ley o reglamento.

**Se elige el primero, con el Marco de Ciberseguridad del NIST, versión 2.0**, del 26 de febrero de 2024: [NIST CSWP 29](https://nvlpubs.nist.gov/nistpubs/CSWP/NIST.CSWP.29.pdf). La sección 2(c)(15), publicada en 15 U.S.C. §272(c)(15), encarga al NIST ese conjunto voluntario de normas y buenas prácticas. El marco sirve para organizaciones de cualquier tamaño y cubre desde el gobierno de la seguridad hasta la recuperación.

## Cómo se fijó cada fecha

- **«Rige desde»** es la fecha en que el archivo que aplica la práctica entró al repositorio, según `git log`. En los controles de la base es la fecha en que el control apareció por primera vez en el historial. Su vigencia actual se comprobó en la base en vivo.
- Es la fecha más antigua posible. La práctica pudo empezar a funcionar después, al publicarse la versión.
- Si la práctica cambió, hay que acreditar que se mantuvo sin interrupción.
- **«Cumple doce meses»** es la primera fecha posible si la práctica no se interrumpe.

## Prácticas que el producto cumple hoy

| Código | Práctica | Prueba | Rige desde | Cumple doce meses |
|---|---|---|---|---|
| PR.AA-05 | El Backend controla el rol en cada pedido al Panel | `backend/src/middleware/requiereRolPanel.js:104` | 08/07/2026 | 08/07/2027 |
| PR.AA-05 | El Backend controla el rol en las aplicaciones de Asistentes y Clientes | `backend/src/middleware/requiereRolAsistente.js:30` y `requiereRolCliente.js:29` | 20/07/2026 | 20/07/2027 |
| PR.AA-05 | Cada acción reservada exige un permiso | `backend/src/utils/permisos.js:59` | 19/07/2026 | 19/07/2027 |
| PR.AA-05 | La base limita las filas que ve cada persona. Las 265 tablas públicas tienen la protección activada | Consulta a `pg_class` | 28/07/2026 | 28/07/2027 |
| PR.AA-05 | El personal de CeltaTech entra a una Prestadora sólo con un permiso que vence | `backend/src/middleware/requiereRolPanel.js:24` y `:138` | 27/09/2026 | 27/09/2027 |
| PR.AA-01 | La contraseña tiene una regla única y comprobada | `backend/src/config/reglaDeClave.js:15` | 18/09/2026 | 18/09/2027 |
| PR.AA-01 | Los pedidos de contraseña nueva tienen un tope | `backend/src/utils/topeDePedidosDeClave.js:24` | 19/09/2026 | 19/09/2027 |
| PR.AA-01 | La desactivación bloquea la cuenta y cierra sus sesiones | Función `desactivar_la_cuenta` en la base | 19/10/2026 | 19/10/2027 |
| PR.AA-03 | La sesión del Panel se cierra por inactividad | `panel/src/hooks/useCierrePorInactividad.js:53` | 11/10/2026 | 11/10/2027 |
| PR.AA-03 | La sesión de las aplicaciones se cierra por inactividad | `pwa-asistentes/src/components/Layout.jsx:72` y `pwa-clientes/src/components/Layout.jsx:59` | 17/11/2026 | 17/11/2027 |
| PR.DS-01 | Los accesos a servicios de terceros se guardan cifrados | `backend/src/utils/secretosDeTerceros.js:37` | 17/11/2026 | 17/11/2027 |
| PR.DS-01 | El historial del registro clínico no se edita | Función `el_historial_clinico_no_se_toca` en la base | 29/09/2026 | 29/09/2027 |
| PR.DS-11 | El código se copia todos los días en dos depósitos | `.github/workflows/backup-diario.yml:14`. Las corridas del 22 y del 23 de diciembre terminaron bien | 11/07/2026 | 11/07/2027 |
| PR.DS-11 | Los datos de cada Prestadora se copian cifrados una vez por día | `backend/src/server.js:428-446` y `backend/src/utils/respaldoDeLosDatos.js:69-99` | 11/11/2026 | 11/11/2027 |
| PR.DS-11 | La restauración de un respaldo se prueba de manera automática | `.github/workflows/restauracion-de-los-respaldos.yml:64-69` | 03/12/2026 | 03/12/2027 |
| PR.PS-04 | Las acciones sensibles quedan en un registro que no se edita ni se borra | `backend/src/utils/registroDeActividad.js:23-39` y función `el_registro_de_actividad_no_se_toca` en la base | 19/09/2026 | 19/09/2027 |
| PR.PS-04 | El registro de accesos a la información de salud está encadenado para detectar alteraciones | Función `encadenar_consulta_a_hce` en la base | 27/10/2026 | 27/10/2027 |
| PR.PS-06 | Los mensajes de error se controlan antes de publicar | `.github/workflows/verificar-textos.yml:57` | 10/09/2026 | 10/09/2027 |
| PR.PS-06 | La separación entre Prestadoras se prueba con cada cambio alcanzado | `.github/workflows/probar-aislamiento-en-la-base.yml:48` | 11/11/2026 | 11/11/2027 |
| PR.PS-06 | La protección por fila se comprueba con cada cambio | `.github/workflows/verificar-proteccion-por-fila.yml:23` | 11/11/2026 | 11/11/2027 |
| DE.CM-03 | La entrada desde un equipo nuevo se anota y se avisa | `backend/src/routes/cuentaSegura.js:283` y `:314` | 19/09/2026 | 19/09/2027 |
| DE.CM-03 | Los accesos inusuales a la información de salud se informan cada día | `backend/src/utils/revisionDelRegistroDeAccesos.js:14`. La base tiene 40 informes | 17/11/2026 | 17/11/2027 |
| RS.MA y RS.CO | Los incidentes de seguridad se cargan, se evalúan y se marcan como notificados, y no se borran | `backend/src/routes/panelIncidentesDeSeguridad.js:121`, `:274` y `:306` | 17/11/2026 | 17/11/2027 |
| PR.DS | El contenido de cada archivo subido se comprueba contra el tipo que declara, y cada depósito limita tamaño y tipos | `backend/src/utils/archivosSubidos.js` y `supabase/migrations/20270601008700_los_depositos_de_archivos_tienen_limite.sql` | 23/12/2026 | 23/12/2027 |
| PR.PS | Las páginas y el backend responden con encabezados de seguridad | `panel/public/_headers` y `backend/src/middleware/cabecerasDeSeguridad.js` | 23/12/2026 | 23/12/2027 |

La asignación de cada práctica a un código del marco es una evaluación propia. El NIST no la revisó.

## Prácticas que no llegan a doce meses

**No llega ninguna de las 25 prácticas de la tabla.** La más antigua tiene menos de seis meses. Las más nuevas, el control de los archivos subidos y los encabezados de seguridad, son del 23 de diciembre de 2026.

Si se quiere acreditar la lista completa, y no una parte, la primera fecha posible es el 23 de diciembre de 2027.

## Partes del marco sin práctica acreditada

Estas partes no tienen una constancia escrita que se haya podido comprobar. **Falta decidir** cada una:

- **Gobierno de la seguridad (GV):** política aprobada, responsables y estrategia de riesgos.
- **Proveedores (GV.SC):** contratos y constancias de seguridad.
- **Inventario (ID.AM):** inventario de equipos, servicios y datos. La evaluación de riesgos (ID.RA) está escrita en `docs/auditoria/ANALISIS_DE_RIESGOS.md` y todavía no tiene revisiones que mostrar.
- **Capacitación (PR.AT):** capacitación del personal en seguridad.
- **Entrada física (PR.AA-06):** oficinas y equipos de CeltaTech.
- **Recuperación (RC.RP):** plan escrito. La prueba automática de restauración no lo reemplaza.

## Qué se conserva para acreditar los doce meses

1. El historial completo del repositorio, sin reescribirlo.
2. Los resultados de las pruebas automáticas. La constancia de restauración se borra hoy a los 90 días: `.github/workflows/restauracion-de-los-respaldos.yml:71-78`. **Falta decidir** dónde se guarda por más tiempo.
3. Los registros de actividad y los informes diarios de la base.
4. Una revisión periódica de esta tabla, con su fecha. **Falta decidir** la frecuencia y el responsable.
