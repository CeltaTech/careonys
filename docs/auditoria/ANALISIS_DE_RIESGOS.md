# Análisis de riesgos de seguridad de Careonys

Estado del código y de la base en vivo al 23 de diciembre de 2026. Este documento no afirma ninguna certificación ni reemplaza el asesoramiento legal.

## Para qué sirve

Este análisis identifica qué puede dañar los datos que guarda Careonys, qué medidas los protegen hoy y qué falta. Responde a dos normas:

- **45 CFR 164.308(a)(1)(ii)(A)**, de los Estados Unidos. Exige una evaluación precisa y completa de los riesgos y vulnerabilidades que alcanzan a la confidencialidad, la integridad y la disponibilidad de la información de salud electrónica. La guía oficial NIST SP 800-66r2 la recoge en su apartado 5.1.1.
- **Artículo 32 del GDPR**, de la Unión Europea. Exige medidas adecuadas al riesgo. Nombra el cifrado, la confidencialidad, la integridad, la disponibilidad, la capacidad de restaurar los datos y la comprobación regular de las medidas. Pide considerar la destrucción, la pérdida, la alteración y la divulgación o el acceso no autorizados.

Si una de estas normas alcanza a una Prestadora depende del país donde trabaja. Este documento no lo decide.

## Alcance

El análisis abarca el Panel, la aplicación de los Clientes, la aplicación de los Asistentes, el backend, la base de datos, los depósitos de archivos, los respaldos y los servicios de terceros que reciben datos.

Quedan afuera los equipos y las redes de cada Prestadora, los teléfonos de las personas y la seguridad interna de los proveedores.

Las palabras se usan con el sentido del glosario de los productos Careonys. La **Prestadora** es la empresa que contrata Careonys para prestar servicios de cuidado. El **Paciente** es quien recibe el cuidado. El **Asistente** es quien lo cuida. El **Cliente** es todo lo que la Prestadora atiende en una contratación: el Contratante, el Paciente, el Responsable de pagos y las Personas autorizadas.

## Activos

| Activo | Qué contiene | Qué se pierde si falla |
|---|---|---|
| Información de salud | Reportes, medicación, signos vitales, alertas, emergencias, internaciones, historia anterior | Privacidad del Paciente y continuidad de su cuidado |
| Archivos | Fotos de reportes, prescripciones, certificados médicos, documentos de los Asistentes, fotos de identidad, poderes | Privacidad de Pacientes y Asistentes |
| Datos personales | Nombre, documento, domicilio, teléfono, ubicación durante el turno de guardia | Privacidad y seguridad física |
| Operación | Guardias, turnos de guardia, Servicios, facturas | Que un Paciente quede sin Asistente |
| Accesos | Cuentas, contraseñas, claves de terceros, claves de los respaldos | Todo lo anterior |
| Registros | Consultas a la historia clínica, actividad, accesos de CeltaTech | La posibilidad de saber qué pasó |

## Dónde viven los datos de salud y por dónde viajan

1. **Base de datos y depósitos de archivos.** Están en Supabase, en la región de San Pablo, Brasil. Hay 16 depósitos. Quince son privados y uno es público: el de los logos de las Prestadoras (consulta «Depósitos de archivos»).
2. **Backend.** Corre en Railway (`.github/workflows/deploy-backend.yml:82`). Recibe los pedidos y habla con la base. El país donde corre no se verificó.
3. **Panel y aplicaciones.** Se publican en Cloudflare Pages (`.github/workflows/publicar-pantallas.yml:141`). El navegador lee la base con la sesión de la persona, o le pide al backend.
4. **Respaldos.** Salen cifrados hacia Cloudflare R2 y Backblaze B2 (`backend/src/utils/copiaDeLosArchivos.js:82`).
5. **Inteligencia artificial.** Anthropic recibe el texto que escribe el Asistente (`backend/src/utils/reporteIA.js:53`), los reportes con las patologías y la medicación habitual (`backend/src/utils/alertasIA.js:58`) y las planillas importadas, que traen nombres y documentos (`backend/src/utils/importacionIA.js:240`).
6. **Mensajes.** WhatsApp (`backend/src/utils/whatsapp.js:59`), el correo de Resend (`backend/src/utils/email.js:36`) y los avisos al teléfono (`backend/src/utils/push.js:87`) llevan textos dirigidos a personas.
7. **Direcciones.** El servicio público argentino Georef recibe domicilios para ubicarlos en el mapa (`backend/src/geocodificacion/georefAr.js:18`).

## Escala

**Probabilidad.** Baja: exige que fallen varias medidas o un atacante muy preparado. Media: alcanza con un error corriente o con un ataque común. Alta: se espera que ocurra.

**Impacto.** Bajo: molestia sin datos personales expuestos. Medio: datos de pocas personas, o interrupción corta. Alto: datos de salud expuestos, datos perdidos o un Paciente sin atención.

| | Impacto bajo | Impacto medio | Impacto alto |
|---|---|---|---|
| **Probabilidad alta** | Bajo | Medio | Alto |
| **Probabilidad media** | Bajo | Medio | Medio |
| **Probabilidad baja** | Bajo | Bajo | Bajo |

La escala es propia. Sigue la forma de cruzar probabilidad e impacto que propone NIST SP 800-66r2. La probabilidad, el impacto y el nivel se estiman **con las medidas de hoy funcionando**. Por eso el nivel es el del riesgo que queda. Un nivel bajo con impacto alto se vigila igual: si la medida falla, el daño es grave.

## Resumen

| Riesgo | Probabilidad | Impacto | Nivel |
|---|---|---|---|
| Una Prestadora accede a los datos de otra | Baja | Alto | Bajo, con vigilancia permanente |
| Datos borrados que siguen al alcance de alguien | Baja | Alto | Bajo |
| Una persona de la Prestadora ve más de lo que le corresponde | Media | Alto | Medio |
| Robo o adivinación de una contraseña | Media | Alto | Medio |
| Uso indebido de una cuenta automática | Baja | Alto | Bajo |
| Acceso indebido desde CeltaTech | Baja | Alto | Bajo |
| Datos de salud en manos de terceros | Media | Alto | Medio |
| Archivos expuestos | Baja | Alto | Bajo |
| Pérdida o alteración de los datos | Baja | Alto | Bajo |
| Interrupción del servicio | Media | Alto | Medio |
| Datos en mensajes de error y registros técnicos | Media | Medio | Medio |
| Teléfono o computadora perdidos | Media | Medio | Medio |
| Un cambio de programa debilita una protección | Media | Alto | Medio |
| No detectar un incidente a tiempo | Media | Alto | Medio |

## Una Prestadora accede a los datos de otra

**Es la amenaza principal.** Todas las Prestadoras comparten el mismo programa y la misma base. El Apéndice C de NIST SP 800-66r2, Tabla 31, la enumera en tres eventos de amenaza:

| Evento, con su nombre en la publicación | Qué significa en Careonys |
|---|---|
| «Exploit multi-tenancy in a cloud environment» | Alguien aprovecha que varias Prestadoras comparten el mismo entorno para observar datos ajenos o perjudicar su trabajo |
| «Violate isolation in a multi-tenant environment» | Alguien burla la separación entre Prestadoras para ver, alterar o bloquear datos ajenos |
| «Exploit insecure or incomplete data deletion in a multi-tenant environment» | Alguien obtiene datos de otra Prestadora que se borraron mal o a medias |

El tercer evento se trata en el riesgo siguiente.

**Vulnerabilidades posibles.** Una tabla nueva sin protección. Una regla mal escrita. Una función que se saltea las reglas y no comprueba la Prestadora. Una cuenta que alcance a todas.

**Probabilidad:** baja. **Impacto:** alto. **Nivel:** bajo, con vigilancia permanente.

**Medidas que existen y su prueba:**

- **Protección por fila en todas las tablas.** Son 265 tablas y ninguna está sin protección (consulta «Tablas sin protección»).
- **La Prestadora se deduce de la cuenta, nunca del pedido.** Cuando la cuenta no tiene Prestadora, la base no devuelve ninguna, y la comparación niega el acceso (consulta «Cómo se resuelve la Prestadora»).
- **El backend trabaja con la sesión de cada persona.** Comprueba quién emitió la sesión y que sea de una persona (`backend/src/db/connection.js:267`, `:283`, `:284`). Sin sesión, se detiene (`:303`).
- **El trabajo automático corre de a una Prestadora.** No hay conexión sin nombrar la Prestadora (`backend/src/db/connection.js:167`, `:181`).
- **Ninguna función que se saltea la protección está al alcance de quien no inició sesión** (consulta «Funciones abiertas»).
- **Los archivos se separan por carpeta de Prestadora** (consulta «Reglas de los archivos»).
- **Una prueba automática intenta cruzar los datos.** Entra con cuentas de dos Prestadoras y lee sin filtro las tablas que llevan Prestadora (`scripts/probar_aislamiento_en_la_base.mjs:94`, `:131`). Corre con cada cambio de la base (`.github/workflows/probar-aislamiento-en-la-base.yml:11`, `:48`).

- Se revisaron en la base en vivo las 65 funciones que se saltean la protección por fila y que puede usar quien inició sesión. En 59, el texto de la función usa la Prestadora o la persona de la sesión: se comprobó por el texto, sin leerlas una por una. Las otras 6 se leyeron enteras, y delegan el control en tres funciones internas, también leídas, que miran la Prestadora de la sesión.

**Riesgo que queda.** Un error nuevo en una regla o en una función. La base y el programa son compartidos, así que un error de ese tipo podría alcanzar a todas las Prestadoras.

**Qué falta:**

- Correr la prueba también cuando cambia el backend. Hoy sólo la disparan los cambios de la base y de los programas de prueba.
- Extender la prueba automática a los archivos de los depósitos.
- Encargar una prueba de intrusión a un tercero independiente. No se encontró constancia de ninguna.

## Datos borrados que siguen al alcance de alguien

**Amenaza.** Una historia clínica borrada reaparece, o sus archivos quedan en un depósito. Corresponde al tercer evento de NIST citado arriba.

**Probabilidad:** baja. **Impacto:** alto. **Nivel:** bajo.

**Medidas que existen y su prueba:**

- El borrado de historias vencidas lo hace sólo la administración de la Prestadora (`backend/src/routes/panelConservacion.js:63`).
- Los archivos se sacan de los depósitos y quedan anotados hasta que se comprueba que ya no están (`backend/src/utils/archivosDeHistoriasBorradas.js`, encabezado).
- Si un respaldo restaurado trae de vuelta una historia borrada, el sistema la borra otra vez, cada hora (`backend/src/server.js:405`).
- Los respaldos viejos se eliminan. Se guardan 30 días de copias diarias y 12 meses de copias mensuales, salvo configuración distinta (`backend/src/utils/retencionDeRespaldos.js:18`, `:19`).

**Riesgo que queda.** Un dato borrado puede seguir, cifrado, en un respaldo mensual hasta que ese respaldo vence. Los proveedores conservan copias propias por plazos que Careonys no controla.

**Qué falta.** Informar ese plazo a las Prestadoras. Pedir a cada proveedor su constancia de borrado al terminar el contrato. Escribir y probar la baja completa de una Prestadora, con todos sus datos y respaldos.

## Una persona de la Prestadora ve más de lo que le corresponde

**Amenaza.** Un Coordinador, un Asistente o un Cliente mira información de salud de un Paciente que no atiende.

**Probabilidad:** media, porque la persona ya tiene una cuenta válida. **Impacto:** alto. **Nivel:** medio.

**Medidas que existen y su prueba:**

- La información de salud la alcanzan quien atiende al Paciente, la administración de su Prestadora y quien abrió un acceso de emergencia. La restricción rige hoy en las dos Prestadoras cargadas (consulta «Quién alcanza la información de salud»).
- Cada lectura de una persona pasa por funciones que la anotan (`backend/src/db/informacionDeSalud.js:22`, `:250`). La base niega la lectura directa que no quedó anotada (consulta «Reglas restrictivas»).
- El registro de consultas no se puede modificar, borrar ni vaciar por las vías comunes (consulta «Registros que no se tocan»).
- El sistema informa todos los días los accesos fuera de lo normal (`backend/src/server.js:422`).

**Riesgo que queda.** Quien tiene permiso puede mirar sin necesidad o contar afuera el contenido. El registro permite saberlo después, pero no lo impide.

**Qué falta.** Que cada Prestadora revise sus accesos con regularidad, capacite a su personal y quite las cuentas de quien se va. Es responsabilidad de la Prestadora, y el producto le da las herramientas.

## Robo o adivinación de una contraseña

**Amenaza.** Alguien obtiene la contraseña por engaño, por reutilización en otro sitio o por adivinación.

**Probabilidad:** media. **Impacto:** alto. **Nivel:** medio.

**Medidas que existen y su prueba:**

- El servidor comprueba el largo mínimo de la contraseña (`backend/src/config/reglaDeClave.js:15`, `:22`).
- El ingreso responde igual exista o no la cuenta (`backend/src/routes/ingreso.js:17`).
- Los códigos de un solo uso tienen un tope de pedidos por minuto (`backend/src/middleware/topeDePedidos.js:36`).
- El Panel se cierra por inactividad. Está encendido, a los 15 minutos, en las dos Prestadoras (consulta «Cierre por inactividad»).
- Una contraseña robada alcanza sólo los datos de esa cuenta en su Prestadora.

**Riesgo que queda.** Una contraseña robada sirve hasta que se la cambia o se desactiva la cuenta. El daño es mayor si es de la administración.

**Qué falta.** Evaluar mejoras que no agreguen pasos a la persona, como el rechazo de contraseñas ya filtradas y el aviso ante un ingreso inusual.

## Uso indebido de una cuenta automática

**Amenaza.** Alguien obtiene el acceso que usa el backend para su trabajo sin persona.

**Probabilidad:** baja. **Impacto:** alto. **Nivel:** bajo.

**Medidas que existen y su prueba:**

- Cada cuenta automática sirve para una sola Prestadora. La base decide el rol y la Prestadora al emitir el acceso, y vigila la cantidad de entradas (consulta «Emisión del acceso»).
- El rol del trabajo automático no puede saltearse la protección por fila (consulta «Roles»).
- Los accesos de terceros de cada Prestadora se guardan cifrados (`backend/src/utils/secretosDeTerceros.js:37`, `:128`).

**Riesgo que queda.** Quien controle el servidor del backend podría actuar como el trabajo automático de cada Prestadora, de a una. Los roles propios de la plataforma, que administra el proveedor de la base, sí se saltean la protección.

**Qué falta.** Un procedimiento escrito y ensayado para cambiar todos los accesos después de un incidente.

## Acceso indebido desde CeltaTech

**Amenaza.** Una persona de CeltaTech mira datos de una Prestadora sin motivo, o alguien usa su cuenta.

**Probabilidad:** baja. **Impacto:** alto. **Nivel:** bajo.

**Medidas que existen y su prueba:**

- Hace falta un permiso abierto para una sola Prestadora. Se corta a los 5 minutos sin actividad y tiene un tope de 60 (`backend/src/middleware/requiereRolPanel.js:19`, `:24`, `:135`, `:138`).
- La base aplica el mismo control por su cuenta (consulta «Cómo se resuelve la Prestadora»).
- El uso del permiso queda en un registro que ninguna persona puede escribir desde el producto (`backend/src/middleware/requiereRolPanel.js:42`; consulta «Registros que no se tocan»).

**Riesgo que queda.** Quien administra la cuenta del proveedor de la base puede llegar a los datos por fuera del producto. Ese camino no pasa por el permiso.

**Qué falta.** Limitar y revisar periódicamente quién tiene acceso a las cuentas de los proveedores. Dejar por escrito cuándo se usa ese camino.

## Datos de salud en manos de terceros

**Amenaza.** Un proveedor sufre un incidente, conserva los datos más de lo necesario o los usa para otro fin. Los datos cruzan fronteras.

**Probabilidad:** media, porque son varios proveedores. **Impacto:** alto. **Nivel:** medio.

**Medidas que existen y su prueba:**

- Una comprobación impide publicar el backend si el programa entrena un modelo con datos (`.github/workflows/deploy-backend.yml:38`).
- El análisis de alertas arma su envío con patologías, medicación habitual y reportes, sin un campo para el nombre del Paciente (`backend/src/utils/alertasIA.js:58`).
- Los respaldos llegan cifrados a los dos depósitos externos, con una clave distinta por Prestadora (`backend/src/utils/cifradoDeLosRespaldos.js:51`; `backend/src/utils/respaldoDeLosDatos.js:123`; `backend/src/utils/copiaDeLosArchivos.js:118`).

**Riesgo que queda.** El texto libre de un reporte puede contener nombres. Las planillas importadas los contienen siempre. Esos datos salen del país de la Prestadora.

**Qué falta:**

- Reunir el contrato de tratamiento de datos de cada proveedor. No se verificó que estén firmados.
- Definir el fundamento legal de cada envío de datos a otro país.
- Evaluar que los nombres y documentos se quiten antes de enviar un texto a la inteligencia artificial.
- Revisar que ningún aviso al teléfono, correo o mensaje lleve información de salud. No se verificó mensaje por mensaje.

## Archivos expuestos

**Amenaza.** Un enlace a una foto o a una prescripción llega a quien no corresponde.

**Probabilidad:** baja. **Impacto:** alto. **Nivel:** bajo.

**Medidas que existen y su prueba:**

- Los depósitos son privados, salvo el de los logos (consulta «Depósitos de archivos»).
- Los archivos se abren con un enlace temporal. El plazo común es de 60 segundos, y el de ciertas fotos es de 10 minutos (`backend/src/utils/enlaceTemporal.js:15`, `:21`).
- La carga de documentos limita el tamaño y el tipo de archivo (`backend/src/utils/cargaDeDocumento.js:24`, `:26`).
- El backend comprueba que el contenido de cada archivo sea del tipo que declara (`backend/src/utils/archivosSubidos.js`).
- Cada depósito limita el tamaño y los tipos de archivo que acepta, también para los archivos que no pasan por el backend (`supabase/migrations/20270601008700_los_depositos_de_archivos_tienen_limite.sql`).
- Las páginas y el backend responden con encabezados de seguridad (`panel/public/_headers`, `backend/src/middleware/cabecerasDeSeguridad.js`).

**Riesgo que queda.** Quien abre un archivo puede guardarlo y reenviarlo. Un enlace reenviado sirve hasta que vence.

**Qué falta.** Incluir los depósitos en la prueba automática de aislamiento.

## Pérdida o alteración de los datos

**Amenaza.** Un borrado por error, un ataque que cifra los datos o una falla del proveedor.

**Probabilidad:** baja. **Impacto:** alto. **Nivel:** bajo.

**Medidas que existen y su prueba:**

- Hay un respaldo diario (`.github/workflows/backup-diario.yml:14`, `:49`). Las cinco últimas corridas miradas para este análisis terminaron bien.
- Cada respaldo va a dos proveedores (`backend/src/utils/copiaDeLosArchivos.js:95`).
- Antes de subirlo se comprueba que se abre y que coincide. Después se baja y se compara (`backend/src/utils/respaldoDeLosDatos.js:79`, `:93`).
- Una prueba automática genera un respaldo de ensayo, lo restaura y lo revisa cuando cambia la base (`.github/workflows/restauracion-de-los-respaldos.yml:25`, `:66`).

**Riesgo que queda.** Se puede perder hasta un día de trabajo, el tiempo entre dos respaldos.

**Qué falta.** Ensayar con regularidad la recuperación completa a partir de los respaldos externos, también para el caso de perder el proyecto entero de la base. Fijar por escrito cuánto trabajo se acepta perder y en cuánto tiempo se vuelve a operar.

## Interrupción del servicio

**Amenaza.** Cae la base, el backend, la red o un servicio de mensajes. La Prestadora no ve sus turnos de guardia y un aviso urgente no llega.

**Probabilidad:** media. **Impacto:** alto, porque puede quedar un Paciente sin atención. **Nivel:** medio.

**Medidas que existen y su prueba:**

- Una emergencia que nadie toma se vuelve a revisar cada minuto (`backend/src/server.js:325`).
- Los turnos de guardia sin cubrir se revisan cada cinco minutos (`backend/src/server.js:354`).
- Hay topes que frenan el abuso en la entrada pública de postulaciones (`backend/src/routes/postulacionPublica.js:177`).

**Riesgo que queda.** La base, el backend y las aplicaciones dependen de un proveedor cada uno, sin reemplazo inmediato.

**Qué falta.** Un plan de contingencia escrito, con la forma de trabajar sin sistema. Un aviso automático de caída dirigido a CeltaTech; no se verificó que exista.

## Datos en mensajes de error y registros técnicos

**Amenaza.** Un mensaje de error muestra datos o cómo está hecha la base. Un registro técnico guarda información personal.

**Probabilidad:** media. **Impacto:** medio. **Nivel:** medio.

**Medidas que existen y su prueba:**

- Los errores no previstos salen con un código y sin detalle (`backend/src/server.js:507`).
- Una comprobación automática busca errores que muestren texto interno (`.github/workflows/verificar-textos.yml:57`).
- El registro de actividad rechaza datos que no están permitidos (consulta «Registros que no se tocan»).

**Riesgo que queda.** El detalle del error se guarda en el registro del servidor y podría incluir un dato personal.

**Qué falta.** Revisar qué guarda ese registro, por cuánto tiempo y quién lo lee.

## Teléfono o computadora perdidos

**Amenaza.** Alguien usa un equipo con la sesión abierta.

**Probabilidad:** media. **Impacto:** medio, porque alcanza lo que veía esa persona. **Nivel:** medio.

**Medidas que existen y su prueba:**

- El Panel se cierra por inactividad (`panel/src/context/AuthContext.jsx:42`, `:149`).
- El backend rechaza las cuentas desactivadas del Panel (`backend/src/middleware/requiereRolPanel.js:99`), y la base también (consulta «Cómo se resuelve la Prestadora»).

**Riesgo que queda.** Entre la pérdida y el aviso, la sesión abierta sirve. Los avisos pueden verse con el teléfono bloqueado.

**Qué falta.** Indicar en el manual qué hacer ante una pérdida: avisar, cerrar las sesiones y cambiar la contraseña.

## Un cambio de programa debilita una protección

**Amenaza.** Un cambio con un error, una pieza de terceros alterada o una cuenta de desarrollo robada llega a producción.

**Probabilidad:** media. **Impacto:** alto. **Nivel:** medio.

**Medidas que existen y su prueba:**

- Una comprobación automática revisa la protección por fila (`.github/workflows/verificar-proteccion-por-fila.yml:23`).
- Otra prueba el aislamiento cuando cambia la base (`.github/workflows/probar-aislamiento-en-la-base.yml:48`).
- Los accesos se leen de la configuración del entorno, no del programa (`backend/src/utils/copiaDeLosArchivos.js:85`).

**Riesgo que queda.** Las comprobaciones encuentran los errores que conocen, no todos.

**Qué falta.** Una segunda revisión de los cambios que tocan permisos o información de salud. Una vigilancia regular de las fallas conocidas en las piezas de terceros.

## No detectar un incidente a tiempo

**Amenaza.** Un acceso indebido pasa inadvertido, o se avisa fuera del plazo legal.

**Probabilidad:** media. **Impacto:** alto. **Nivel:** medio.

**Medidas que existen y su prueba:**

- El sistema informa todos los días los accesos fuera de lo normal (`backend/src/server.js:422`).
- La Prestadora tiene dónde cargar un incidente, con los Pacientes alcanzados, la cuenta regresiva y el texto del aviso de su país (`backend/src/routes/panelIncidentesDeSeguridad.js:12`).
- Los registros no se pueden alterar por las vías comunes (consulta «Registros que no se tocan»).

**Riesgo que queda.** La revisión diaria mira los accesos a la historia clínica. No abarca un ataque a la infraestructura.

**Qué falta.** El producto no registra los intentos fallidos de entrada, y no se verificó qué conserva el servicio de autenticación. Falta además un procedimiento de respuesta de CeltaTech, con responsables, forma de avisar a las Prestadoras y un ensayo.

## Orden sugerido de trabajo

1. Extender la prueba de aislamiento a los archivos y a los cambios del backend.
2. Ensayar la recuperación completa desde los respaldos externos.
3. Reunir los contratos de los proveedores y definir el fundamento de cada envío a otro país.
4. Escribir y ensayar la respuesta a incidentes y el plan de contingencia.
5. Encargar una prueba de intrusión independiente.

## Cuándo se revisa

El análisis se revisa al menos **una vez por año**. Ese plazo es una propuesta: las normas piden una revisión periódica y no fijan un número. Se revisa además, sin esperar, en estos casos:

- hay un incidente de seguridad;
- se suma un proveedor que recibe datos personales, o cambia el país donde se guardan;
- se vende en un país nuevo;
- cambia la forma de separar los datos entre Prestadoras, de entrar al sistema o de guardar los respaldos;
- se agrega una función que usa información de salud.

En cada revisión se repiten las consultas del final y se comprueba cada renglón citado. Cada medida pendiente recibe un responsable y una fecha.

Este documento se guarda en un lugar público. Una debilidad que todavía se pueda aprovechar no se escribe acá: se informa en privado a quien dirige el producto.

## Consultas que muestran las medidas de la base

Son de sólo lectura y no devuelven datos de personas.

**Tablas sin protección.** Resultado: 0 de 265.

```sql
select count(*) filter (where not c.relrowsecurity) as sin_proteccion, count(*) as total
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r', 'p');
```

**Cómo se resuelve la Prestadora.** Resultado: exige un permiso de acceso vigente, o una cuenta no desactivada, o el acceso de una cuenta automática.

```sql
select pg_get_functiondef('interno.prestadora_actual()'::regprocedure);
```

**Funciones abiertas.** Resultado: 0 para quien no inició sesión y 65 para quien la inició.

```sql
select count(*) filter (where has_function_privilege('anon', p.oid, 'execute')) as sin_sesion,
       count(*) filter (where has_function_privilege('authenticated', p.oid, 'execute')) as con_sesion
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prosecdef;
```

**Depósitos de archivos.** Resultado: 16 depósitos y un solo público, `marca-prestadoras`.

```sql
select id, public from storage.buckets order by id;
```

**Reglas de los archivos.** Resultado: las reglas comparan la primera carpeta con la Prestadora de la sesión. Las excepciones son la lectura pública de los logos, los archivos de contenidos, que siguen a la publicación que la persona puede ver, la lista de depósitos que usa la copia de respaldo y la regla que limita la lectura durante la suspensión.

```sql
select policyname, cmd, roles, permissive, qual, with_check
from pg_policies where schemaname = 'storage' order by policyname;
```

**Quién alcanza la información de salud.**

```sql
select p.proname, p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'interno'
  and p.proname in ('alcanza_la_informacion_de_salud', 'rige_la_restriccion_de_hce');
```

**Reglas restrictivas.** Resultado: 260 reglas en 231 tablas.

```sql
select count(*) as reglas, count(distinct tablename) as tablas
from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE';
```

**Registros que no se tocan.** Resultado: las personas con sesión no pueden modificar ni borrar ninguno de los tres registros. En el de accesos de CeltaTech y en el de actividad, tampoco pueden agregar. Dos de ellos, el de consultas y el de actividad, rechazan además los cambios con un control propio de la base.

```sql
select table_name, grantee, string_agg(privilege_type, ', ') as permisos
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('consultas_a_hce', 'registro_actividad', 'auditoria_de_accesos')
  and grantee in ('anon', 'authenticated', 'trabajo_sin_persona')
group by table_name, grantee;

select c.relname, t.tgname from pg_trigger t join pg_class c on c.oid = t.tgrelid
where not t.tgisinternal
  and c.relname in ('consultas_a_hce', 'registro_actividad', 'auditoria_de_accesos');
```

**Cierre por inactividad.** Resultado: encendido, a los 15 minutos, en las dos Prestadoras.

```sql
select cierre_por_inactividad_activo, cierre_por_inactividad_minutos, count(*)
from prestadoras group by 1, 2;
```

**Emisión del acceso.**

```sql
select p.prosrc from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'interno' and p.proname = 'armar_el_pase';
```

**Roles.** Resultado: ninguno de los cinco se saltea la protección por fila.

```sql
select rolname, rolbypassrls from pg_roles
where rolname in ('anon', 'authenticated', 'trabajo_sin_persona', 'copia_de_respaldo', 'exportacion');
```

## Fuentes

- NIST SP 800-66r2, *Implementing the Health Insurance Portability and Accountability Act (HIPAA) Security Rule*, apartado 5.1.1 y Apéndice C, Tabla 31: <https://nvlpubs.nist.gov/nistpubs/SpecialPublications/NIST.SP.800-66r2.pdf>. **Confirmado en la publicación oficial.**
- Reglamento (UE) 2016/679, artículo 32: <https://eur-lex.europa.eu/eli/reg/2016/679/oj>. **Confirmado en la publicación oficial.**
- 45 CFR 164.308(a)(1)(ii)(A). **Confirmado a través de la publicación oficial de NIST, que lo recoge. No confirmado en el sitio oficial del código federal**, que no se pudo leer.
