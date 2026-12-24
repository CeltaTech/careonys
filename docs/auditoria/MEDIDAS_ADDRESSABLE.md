# Medidas «Addressable» de la norma de seguridad de la HIPAA

Estado del código y de la base en vivo al 23 de diciembre de 2026.

Este documento es una evaluación propia. No es una certificación: la HIPAA no tiene certificaciones oficiales.

## Qué exige la norma

Texto leído: 45 CFR parte 164, subparte C, en [ecfr.gov](https://www.ecfr.gov/current/title-45/subtitle-A/subchapter-C/part-164/subpart-C), versión del 22 de diciembre de 2026.

«Addressable» no quiere decir optativa. Según 164.306(d)(3), por cada medida hay que evaluar si es razonable y apropiada para el entorno propio. Si lo es, se aplica. Si no lo es, se deja escrito el motivo y se aplica una medida equivalente, cuando ésta sea razonable y apropiada.

La norma marca 22 medidas de esta clase: nueve en 164.308(a)(3) a (a)(5), dos en 164.308(a)(7), seis en 164.310 y cinco en 164.312.

## Cómo se lee cada medida

- **Se aplica:** el producto cumple la medida y se cita la prueba.
- **Se aplica en parte:** se cita la prueba de la parte que se cumple y se nombra la parte que falta.
- **No es del producto:** le corresponde a una oficina, a su personal o a un proveedor, y se dice a quién.
- **Falta decidir:** no hay un motivo escrito ni una medida equivalente adoptada.

Las pruebas son de dos clases: archivo y renglón del código, o consulta de lectura a la base en vivo.

## Resumen

| Artículo | Medida | Estado |
|---|---|---|
| 164.308(a)(3)(ii)(A) | Autorización y supervisión del personal | Se aplica en parte |
| 164.308(a)(3)(ii)(B) | Verificación de antecedentes del personal | No es del producto. Falta decidir en CeltaTech |
| 164.308(a)(3)(ii)(C) | Fin del acceso | Se aplica |
| 164.308(a)(4)(ii)(B) | Autorización del acceso | Se aplica |
| 164.308(a)(4)(ii)(C) | Alta y modificación del acceso | Se aplica en parte |
| 164.308(a)(5)(ii)(A) | Recordatorios de seguridad | Falta decidir |
| 164.308(a)(5)(ii)(B) | Protección contra programas maliciosos | Se aplica en parte |
| 164.308(a)(5)(ii)(C) | Seguimiento de las entradas | Se aplica en parte |
| 164.308(a)(5)(ii)(D) | Gestión de contraseñas | Se aplica |
| 164.308(a)(7)(ii)(D) | Prueba y revisión de los planes de contingencia | Se aplica en parte |
| 164.308(a)(7)(ii)(E) | Análisis de aplicaciones y datos críticos | Falta decidir |
| 164.310(a)(2)(i) | Entrada al edificio durante una contingencia | No es del producto |
| 164.310(a)(2)(ii) | Plan de seguridad del edificio | No es del producto |
| 164.310(a)(2)(iii) | Control de entrada de personas al edificio | No es del producto |
| 164.310(a)(2)(iv) | Registro de reparaciones del edificio | No es del producto |
| 164.310(d)(2)(iii) | Registro de movimientos de equipos | No es del producto |
| 164.310(d)(2)(iv) | Copia de los datos antes de mover un equipo | No es del producto. Hay medida equivalente |
| 164.312(a)(2)(iii) | Cierre automático de la sesión | Se aplica |
| 164.312(a)(2)(iv) | Cifrado de los datos guardados | Se aplica en parte |
| 164.312(c)(2) | Comprobación de que los datos no fueron alterados | Se aplica |
| 164.312(e)(2)(i) | Integridad de los datos durante el envío | Se aplica |
| 164.312(e)(2)(ii) | Cifrado de los datos durante el envío | Se aplica |

## Medidas administrativas

### 164.308(a)(3)(ii)(A) — Autorización y supervisión del personal

**Se aplica en parte.**

- El Backend controla el rol en cada pedido y rechaza las cuentas desactivadas: `backend/src/middleware/requiereRolPanel.js:104`, `requiereRolAsistente.js:30` y `requiereRolCliente.js:29`, en la misma carpeta.
- La base controla qué filas ve cada persona. Las 265 tablas del esquema público tienen activada la protección por fila y ninguna quedó sin ella. Consulta: tablas de `pg_class` en `public` sin `relrowsecurity`, resultado 0.
- Una vez por día se cuentan los accesos a la información de salud que son inusuales: `backend/src/utils/revisionDelRegistroDeAccesos.js:14`. La base tiene 40 informes, del 17 de noviembre al 23 de diciembre de 2026.
- La Prestadora puede dejar constancia de que revisó el registro: `backend/src/routes/panelAuditoria.js:372`.

**Falta decidir** quién supervisa en CeltaTech y con qué frecuencia. En cada Prestadora, la supervisión del personal le corresponde a su administración.

### 164.308(a)(3)(ii)(B) — Verificación de antecedentes del personal

**No es del producto.** Cada Prestadora decide a quién le da acceso. CeltaTech decide sobre las personas con acceso técnico.

**Falta decidir** el procedimiento escrito de CeltaTech.

### 164.308(a)(3)(ii)(C) — Fin del acceso

**Se aplica.** La función `desactivar_la_cuenta`, leída en la base en vivo, hace todo en una sola operación:

- Bloquea la cuenta de ingreso.
- Cierra las sesiones abiertas.
- Anula los enlaces, los códigos y los equipos conocidos.
- Guarda la fecha y el motivo.

La llama `backend/src/utils/cuentasPanel.js:165`. La desactivación queda anotada desde `backend/src/routes/panelUsuarios.js:382` y `:424`.

La base no deja desactivar una cuenta con turnos de guardia sin terminar. Primero se reasignan o se cierran esos turnos. El procedimiento de cada Prestadora debe preverlo cuando el acceso tenga que terminar de inmediato.

### 164.308(a)(4)(ii)(B) — Autorización del acceso

**Se aplica.**

- Hay un control por rol en `backend/src/middleware/exigirAdministracion.js:26` y `:60`, y un control por permiso en `backend/src/utils/permisos.js:59`.
- La base tiene 1046 reglas de acceso en el esquema público. Consulta: `pg_policies`.
- El personal de CeltaTech necesita un permiso abierto para una sola Prestadora, que se corta a los cinco minutos sin actividad: `backend/src/middleware/requiereRolPanel.js:24` y `:138`.

### 164.308(a)(4)(ii)(C) — Alta y modificación del acceso

**Se aplica en parte.**

- Sólo la administración crea, modifica y desactiva cuentas del Panel: `backend/src/routes/panelUsuarios.js:229`, `:292` y `:343`.
- El alta y la modificación se anotan: `backend/src/routes/panelUsuarios.js:280` y `:334`. En la base todavía no hay anotaciones de esas dos clases, así que la prueba es el código.
- El cambio de permisos de una Prestadora también se anota. La base tiene tres anotaciones, del 29 de septiembre de 2026.

**Falta decidir** cada cuánto se revisa la lista de personas con acceso y quién la revisa. La norma pide también revisar el derecho de acceso.

### 164.308(a)(5)(ii)(A) — Recordatorios de seguridad

**Falta decidir.** El producto avisa a la persona sobre hechos de su propia cuenta, como la entrada desde un equipo nuevo o el cambio de teléfono: `backend/src/utils/avisoDeSeguridad.js:24-28`. Esos avisos no reemplazan los recordatorios periódicos al personal.

Los recordatorios le corresponden a cada Prestadora para su personal y a CeltaTech para el suyo.

### 164.308(a)(5)(ii)(B) — Protección contra programas maliciosos

**Se aplica en parte.**

- El backend comprueba que el contenido de cada archivo sea del tipo que declara (`backend/src/utils/archivosSubidos.js`).
- Cada depósito limita el tamaño y los tipos de archivo que acepta, también para los archivos que no pasan por el backend (`supabase/migrations/20270601008700_los_depositos_de_archivos_tienen_limite.sql`).
- Las páginas y el backend responden con encabezados de seguridad (`panel/public/_headers`, `backend/src/middleware/cabecerasDeSeguridad.js`).

**Falta decidir** si los archivos se revisan además con un programa contra software malicioso, y quién mantiene la medida.

La protección de las computadoras y los teléfonos le corresponde a cada Prestadora y a CeltaTech, cada una con sus equipos.

### 164.308(a)(5)(ii)(C) — Seguimiento de las entradas

**Se aplica en parte.**

- La entrada al Panel queda anotada: `backend/src/utils/registroDeActividad.js:131`. La base tiene 252 anotaciones desde el 1 de octubre de 2026.
- La entrada desde un equipo nuevo se anota y se avisa a la persona: `backend/src/routes/cuentaSegura.js:283` y `:314`. La base tiene 179 anotaciones desde el 1 de octubre de 2026.
- El fin de la sesión se anota con su causa: `backend/src/utils/registroDeActividad.js:164`. La base tiene 42 anotaciones desde el 21 de noviembre de 2026.

El producto no registra los intentos fallidos de entrada. No se verificó qué conserva el servicio de autenticación.

**Falta decidir** el procedimiento de seguimiento de las diferencias: qué se revisa, quién lo revisa y cada cuánto.

### 164.308(a)(5)(ii)(D) — Gestión de contraseñas

**Se aplica.**

- La contraseña lleva ocho caracteres como mínimo: `backend/src/config/reglaDeClave.js:15`. Un control automático compara ese número con la configuración del proyecto: `.github/workflows/verificar-regla-de-clave.yml`.
- Los pedidos de contraseña nueva tienen un tope de cinco por hora y por cuenta: `backend/src/utils/topeDePedidosDeClave.js:24`.
- La persona puede cerrar la sesión en todos los equipos: `backend/src/utils/equiposConocidos.js:102`.

La entrada no pide un segundo factor. La norma no lo nombra entre estas medidas. Se deja constancia de las medidas equivalentes vigentes: aviso de entrada desde un equipo nuevo, cierre por inactividad y registro de entradas.

### 164.308(a)(7)(ii)(D) — Prueba y revisión de los planes de contingencia

**Se aplica en parte.**

- Una prueba automática arma un respaldo, lo restaura y revisa el resultado cada vez que cambia la base o el código del respaldo: `.github/workflows/restauracion-de-los-respaldos.yml:64-69`. La última corrida consultada terminó bien.
- La prueba usa una base armada para ese fin. No restaura un respaldo real de producción.

**Falta decidir** el plan escrito de contingencia, el modo de trabajo durante una emergencia y la frecuencia de su revisión.

### 164.308(a)(7)(ii)(E) — Análisis de aplicaciones y datos críticos

**Falta decidir.** No se encontró un análisis escrito que ordene las aplicaciones y los datos según su importancia. Lo escribe CeltaTech para el producto. Cada Prestadora lo hace para su operación.

## Medidas físicas

El producto no tiene edificio ni equipos propios. Funciona en los centros de datos de sus proveedores: Supabase para la base y los archivos, Railway para el Backend, Cloudflare para las interfaces y los respaldos, y Backblaze para el segundo depósito de respaldos.

La responsabilidad se reparte así:

- **Proveedores:** sus centros de datos. CeltaTech debe obtener de cada uno el contrato que pide 164.308(b) y conservar la constancia. Esos contratos están pendientes.
- **CeltaTech:** sus oficinas y las computadoras con acceso técnico.
- **Cada Prestadora:** sus oficinas, sus computadoras y sus teléfonos.

| Artículo | Medida | Responsable | Situación |
|---|---|---|---|
| 164.310(a)(2)(i) | Entrar al edificio para recuperar los datos durante una emergencia | Proveedores y cada Prestadora | Falta decidir el procedimiento de CeltaTech |
| 164.310(a)(2)(ii) | Proteger el edificio y los equipos contra entradas, alteraciones y robos | Proveedores, CeltaTech y cada Prestadora | Falta decidir el plan de CeltaTech |
| 164.310(a)(2)(iii) | Controlar la entrada de personas según su función, incluidas las visitas | Proveedores, CeltaTech y cada Prestadora | Falta decidir el procedimiento de CeltaTech |
| 164.310(a)(2)(iv) | Anotar reparaciones de cerraduras, puertas y paredes | Proveedores, CeltaTech y cada Prestadora | Falta decidir el registro de CeltaTech |
| 164.310(d)(2)(iii) | Anotar los movimientos de equipos y quién responde por ellos | Proveedores, CeltaTech y cada Prestadora | Falta decidir el inventario de CeltaTech |
| 164.310(d)(2)(iv) | Hacer una copia exacta de los datos antes de mover un equipo | Proveedores | Medida equivalente: respaldo diario |

**Motivo y medida equivalente de 164.310(d)(2)(iv).** CeltaTech no mueve los equipos donde están los datos, porque son de los proveedores. En su lugar, el Backend hace un respaldo cifrado de cada Prestadora una vez por día en dos depósitos distintos: `backend/src/server.js:428-446`.

## Medidas técnicas

### 164.312(a)(2)(iii) — Cierre automático de la sesión

**Se aplica.**

- Panel: `panel/src/hooks/useCierrePorInactividad.js:53`.
- Aplicación de los Asistentes: `pwa-asistentes/src/components/Layout.jsx:72`.
- Aplicación de los Clientes: `pwa-clientes/src/components/Layout.jsx:59`.
- El plazo se elige entre 5 y 120 minutos: `panel/src/lib/cierrePorInactividad.js:13`.
- La base trae el cierre encendido, con 15 minutos. Consulta: valores iniciales de `cierre_por_inactividad_activo` y `cierre_por_inactividad_minutos` en `prestadoras`. Las dos Prestadoras cargadas lo tienen encendido con 15 minutos.

La Prestadora elige el plazo y puede apagar el cierre. Si lo apaga, le corresponde a ella escribir el motivo y la medida equivalente.

### 164.312(a)(2)(iv) — Cifrado de los datos guardados

**Se aplica en parte.**

- Los respaldos se cifran con un par de claves propio de cada Prestadora: `backend/src/utils/cifradoDeLosRespaldos.js:51`. Sin esas claves, el respaldo no se hace: renglón 26 del mismo archivo.
- Los accesos a servicios de terceros se cifran con AES-256-GCM: `backend/src/utils/secretosDeTerceros.js:37` y `:128`.
- Supabase declara que cifra con AES-256 todos los datos guardados de sus clientes: [supabase.com/security](https://supabase.com/security).
- Cloudflare declara lo mismo de su depósito de archivos: [seguridad de los datos en R2](https://developers.cloudflare.com/r2/reference/data-security/).

La declaración de un proveedor no es una prueba sobre este proyecto. **Falta** obtener la constancia por contrato y **falta decidir** si algún dato de salud lleva además un cifrado propio dentro de la base.

### 164.312(c)(2) — Comprobación de que los datos no fueron alterados

**Se aplica.** Los controles siguientes están activos en la base. Consulta: `pg_trigger` y `pg_proc`.

- El historial del registro clínico no se edita. Sólo se borra dentro de un borrado autorizado: función `el_historial_clinico_no_se_toca`.
- Los cambios en la información de salud, las indicaciones de medicación, los rangos de signos vitales, las alertas, las hospitalizaciones, los domicilios temporales, los informes a la obra social y los consentimientos de medicación guardan la versión anterior: control `trg_versiones_del_registro_clinico`.
- El registro de accesos a la información de salud está encadenado. Cada renglón lleva un identificador de verificación propio y el del renglón anterior, de modo que una alteración se detecta: función `encadenar_consulta_a_hce`.
- El registro de actividad no se edita ni se borra: función `el_registro_de_actividad_no_se_toca`.

### 164.312(e)(2)(i) — Integridad de los datos durante el envío

**Se aplica.**

- Los datos viajan por conexiones cifradas, que detectan alteraciones en el camino. La base exige TLS 1.2 como mínimo. Consulta: `pg_settings`, `ssl` y `ssl_min_protocol_version`.
- Cada respaldo se abre y se compara antes de subirlo. Después se baja y se vuelve a comparar: `backend/src/utils/respaldoDeLosDatos.js:69-99`.

### 164.312(e)(2)(ii) — Cifrado de los datos durante el envío

**Se aplica.**

- El Backend y el sitio público pasan toda dirección sin cifrar a la dirección cifrada. Se comprobó con un pedido a cada uno y la respuesta fue 301 hacia `https`.
- La base tiene activadas las conexiones cifradas, con TLS 1.2 como mínimo.

## Conservación de seis años — 164.316(b)(2)(i)

Esta medida es obligatoria, no «Addressable». La documentación que exige la norma se conserva seis años desde su creación o desde la última fecha en que estuvo vigente, la que sea posterior. Alcanza a las políticas, los procedimientos y las constancias de las acciones, actividades y evaluaciones que la norma manda documentar.

| Documentación | Situación actual | ¿Llega a seis años? |
|---|---|---|
| Políticas escritas en el repositorio | El historial conserva todas las versiones desde el 7 de julio de 2026 | Sí, mientras se conserve el repositorio. Falta decidir la regla que lo garantice |
| Registro de actividad | No se edita ni se borra | Sí, mientras se conserve la base |
| Incidentes de seguridad | No se borran: función `el_incidente_de_seguridad_no_se_borra` | Sí, mientras se conserve la base |
| Registro de accesos a la información de salud | Se borra a los 36 meses en los ocho países cargados. Consulta: `reglas_de_conservacion` | No. Falta decidir |
| Constancia de la prueba de restauración | Se guarda 90 días: `.github/workflows/restauracion-de-los-respaldos.yml:71-78` | No. Falta decidir |
| Respaldos | 30 días los diarios y 12 meses los mensuales: `backend/src/utils/retencionDeRespaldos.js:18-19` | No sirven como archivo de seis años |

Estados Unidos no tiene ninguna regla cargada en `reglas_de_conservacion`. El artículo no nombra el registro de accesos. **Falta decidir**, con asesoramiento legal, si ese registro integra la documentación de seis años y qué plazo se carga para Estados Unidos.

## Decisiones pendientes

1. Supervisión y verificación de antecedentes del personal de CeltaTech.
2. Revisión periódica de las personas con acceso.
3. Recordatorios de seguridad al personal.
4. Protección contra programas maliciosos.
5. Procedimiento de seguimiento de las entradas.
6. Plan escrito de contingencia y modo de trabajo durante una emergencia.
7. Análisis de aplicaciones y datos críticos.
8. Medidas físicas de las oficinas y los equipos de CeltaTech.
9. Contratos con los proveedores y constancia del cifrado de los datos guardados.
10. Plazo del registro de accesos y de la constancia de restauración.

Según 164.306(e) y 164.316(b)(2)(iii), esta evaluación se revisa periódicamente y cada vez que cambie el producto o su entorno.
