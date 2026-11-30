# Explicando el CLAUDE.md de Careonys

Este documento acompaña a `CLAUDE.md`. Mientras que `CLAUDE.md` contiene las reglas directas y operativas que deben cumplirse sin ambigüedades, aquí se explica **el porqué detrás de cada decisión**, junto con ejemplos prácticos, contexto arquitectónico y definiciones clave del Desarrollador.

---

## 1. Por qué la seguridad y el aislamiento viven en la base de datos

### La regla de oro: no confiar en los filtros de aplicación
En un sistema multiempresa (multi-tenant) donde conviven datos sensibles de salud de distintas organizaciones, depender de que cada consulta en el backend o en el frontend recuerde agregar un `WHERE prestadora_id = ...` es un riesgo innecesario. Un solo olvido expondría datos de otra empresa.

Por eso, **el aislamiento lo hace cumplir la base de datos** mediante políticas de seguridad por fila (RLS). El código de aplicación nunca pide datos con privilegios globales:
- Si la acción la inicia una persona con sesión activa, el backend usa su propia credencial (`clienteDelPedido(req)`).
- Si la acción la ejecuta un proceso automático o una tarea interna sin sesión de usuario, el backend utiliza `enLaPrestadora`, que abre una sesión específica para **una sola Prestadora por vez** mediante una cuenta automática cuyo pase arma la propia base (`interno.armar_el_pase`).

### Por qué está prohibida `SUPABASE_SERVICE_ROLE_KEY`
La clave de servicio de Supabase omite todas las políticas de seguridad por fila. Si estuviera disponible en el repositorio, cualquier error de programación podría leer o modificar registros de todas las Prestadoras a la vez. Por eso fue eliminada y apagada en Supabase, y no se admite ninguna solución que vuelva a introducir una llave maestra.

### Respaldos cifrados por cliente
Incluso en las copias de seguridad nocturnas se mantiene la separación: el rol `copia_de_respaldo` extrae los datos de a una Prestadora por vez (`paraCadaPrestadora`) y los cifra inmediatamente usando la clave pública propia de esa Prestadora. El par de claves lo fabrica el sistema y lo guarda la caja de secretos de la base, y sólo la cuenta de la copia de esa misma Prestadora puede pedirlo: ninguna cuenta alcanza la clave de otra Prestadora, y cada entrega queda anotada.

### Esquema `interno` vs. `public` y el cuidado con los disparadores (triggers)
En Supabase, todo lo que está en el esquema `public` queda potencialmente expuesto como punto de entrada en la API web. Para evitarlo:
- Las funciones auxiliares que usan las políticas de seguridad viven en el esquema `interno`, que está excluido de la exposición web en `supabase/config.toml`.
- Los disparadores (`triggers`) se ejecutan por defecto con los permisos del usuario que realiza la operación. Si un disparador llama a una función cerrada, PostgreSQL devuelve `42501 permission denied for function`.
- **La trampa que hay que evitar:** marcar el disparador como `SECURITY DEFINER` resolvería el error de permisos, pero haría que todo el código interno del disparador corra con privilegios de administrador de base de datos, saltándose las políticas RLS. La solución correcta es mantener el disparador normal y ubicar la función auxiliar dentro de `interno` con los permisos adecuados.
- Asimismo, dentro de los disparadores se usa `interno.usuario_de_la_sesion()` en lugar de `auth.uid()`, porque los procesos automáticos por Prestadora no pasan por el esquema `auth` de Supabase.

### Historia clínica electrónica (HCE) y auditoría de accesos
Los datos médicos requieren trazabilidad total. Las diez tablas definidas en `interno.tablas_de_salud()` bloquean cualquier consulta directa desde el cliente o el backend estándar; la única puerta de entrada es `backend/src/db/informacionDeSalud.js`, que obliga a registrar en `consultas_a_hce` quién leyó qué información y cuándo.

Cuando vence el plazo legal de conservación de un año calendario en un país (`reglas_de_conservacion`), los registros no desaparecen en silencio:
1. El sistema envía un preaviso y luego una notificación por correo a la Prestadora.
2. Durante esa ventana, la administración puede revisar y descargar el archivo histórico del año desde Auditoría.
3. Al ejecutarse el borrado del año completo, se guarda un registro de corte en `cortes_de_consultas_a_hce` para demostrar que la cadena de auditoría permanece íntegra.

---

## 2. Fronteras claras entre CeltaTech y Careonys

Una de las decisiones de diseño más importantes del proyecto es que **CeltaTech (la plataforma comercial y administrativa global) no se mezcla con la operación interna de Careonys**.

Como lo definió el Desarrollador:
> *«Solo CeltaTech puede dar alta a una prestadora, lo hace y te informa los datos que requieras para que ingrese. Cuando le da el alta también te informa a qué tiene acceso y a qué no lo tiene.»*
> *«Careonys nada tiene que hacer metiendo la nariz donde no la llaman.»*

### Cómo se traduce esto en la práctica
- **Dos tipos de datos de una Prestadora:** como en cualquier software B2B maduro por suscripción, los datos legales del contrato (razón social, número fiscal y país) los define CeltaTech y no se editan desde Careonys; si cambian, es porque cambió el contrato. En cambio, la identidad comercial con la que la empresa se muestra a sus clientes y asistentes (nombre de fantasía y logotipo) la gestiona su propio Administrador desde Configuración.
  - *Ejemplo:* una empresa puede tener como razón social contractual **«Cuidados Integrales del Sur S. A.»**, pero operar comercialmente bajo el nombre de fantasía **«Cuidar del Sur»** con su propio logo.
- **Gestión de contraseñas separada:** CeltaTech crea y administra la cuenta, la contraseña y la recuperación de clave del Administrador de cada Prestadora. Dentro de Careonys, ese Administrador crea y administra las cuentas de su propio equipo (Coordinadores, Asistentes y Clientes).
- **Sitios web independientes y API única de postulación:** Careonys no construye portales web separados dentro del producto para cada empresa; el Panel y las aplicaciones móviles son únicos y compartidos. Cada Prestadora puede tener su propio sitio web externo (creado con OctoBuilder o con cualquier otro diseñador) y conectarlo a la API única de postulaciones de Careonys, que entrega la estructura del formulario y recibe los datos de los postulantes.

### Por qué existen exactamente tres roles en el Panel
El Panel de Careonys está diseñado exclusivamente para la operación diaria del servicio de cuidado, por lo que no incluye roles comerciales de CeltaTech:
1. **Superadmin:** es un rol de soporte técnico de CeltaTech y no ingresa directamente por el Panel cotidiano. Cuando necesita revisar un caso en una Prestadora real, debe existir un permiso de acceso temporal abierto desde CeltaTech, con registro en `permisos_de_acceso` y `auditoria_de_accesos`, y con vencimiento automático controlado por la base de datos (`interno.prestadora_actual()`).
2. **Admin_prestadora:** existe **un único Administrador por Prestadora**, que coincide con el titular designado en el contrato. Como explicó el Desarrollador:
   > *«En cada prestadora hay un solo administrador, que es el que figura en el contrato y el que nombra CeltaTech; el resto de las personas en las que ese administrador delegue funciones que le corresponden a él, tendrá un nombre distinto.»*
   El sistema ofrece una configuración inicial prudente de permisos internos, pero el Administrador puede ajustarla libremente dentro del alcance contratado con CeltaTech.
3. **Coordinador:** gestiona la operación cotidiana de los servicios y turnos de un grupo asignado de Asistentes.

---

## 3. Criterios detrás de las reglas de negocio y datos

### Una sola ficha por persona (Contactos vs. Padrón)
En sistemas administrativos, duplicar nombres de personas o instituciones (obras sociales, prepagas, familiares) en distintas pantallas provoca errores tipográficos, homónimos confusos y datos desactualizados.
- Toda persona o entidad vinculada a los Clientes vive una sola vez en **Contactos**, identificada de manera obligatoria por su documento fiscal (como CUIL o CUIT en Argentina).
- Las fichas de servicio y contratos solo referencian ese registro; nunca copian el texto del nombre.
- Los Asistentes tienen su propio registro separado en el **Padrón**, con un Número de Legajo correlativo que arranca en 1 dentro de cada Prestadora.

### Por qué nunca se borran personas ni cuentas
Al igual que ocurre en una historia clínica electrónica, borrar registros destruye la trazabilidad legal y operativa. Un Paciente que hoy termina su servicio puede volver meses después como familiar responsable de pagos de otro Paciente. Por eso las bajas desactivan el servicio o la cuenta (dejando constancia obligatoria del motivo), pero conservan intacto todo el historial.

### Separación entre roles contractuales y permisos del sistema
En una contratación intervienen tres roles: **Contratante**, **Paciente** y **Responsable de pagos**. Aunque en la práctica una misma persona física suele cumplir los tres roles al mismo tiempo, el sistema los registra por separado porque esa coincidencia puede cambiar en el futuro (por ejemplo, si un hijo asume el pago de un servicio que antes pagaba el propio paciente). Tener un rol en un contrato describe una relación legal/comercial, pero nunca otorga por sí solo permisos de acceso en la aplicación.

### Por qué Careonys no emite facturas ni recalcula importes externos
Las normas fiscales, impuestos y requisitos de facturación electrónica varían profundamente en cada país. Intentar que Careonys actúe como software contable o fiscal generaría inconsistencias con los sistemas reales de cada empresa.
- Careonys informa al software de facturación qué prestaciones deben cobrarse y muestra tal cual llegan los comprobantes emitidos y los saldos adeudados.
- Si una Prestadora conecta un facturador externo, Careonys nunca recalcula ni corrige los números que vienen de afuera: tener dos cálculos distintos para una misma factura es peor que no tener ninguno.

---

## 4. El espíritu de las directrices de diseño y UX

Las pautas de diseño incorporadas en `CLAUDE.md` buscan que Careonys se sienta como un producto maduro, ágil y confiable en el uso diario:
- **Decisiones completas:** tanto el equipo humano como la IA deben evitar dejar flujos a mitad de camino o pantallas con mensajes provisionales. Si surge un detalle no especificado, se resuelve con criterio coherente y se deja funcionando.
- **Menos texto, más claridad:** en operaciones críticas como coordinar guardias o registrar cuidados, el exceso de texto distrae y fatiga. Cada etiqueta o mensaje debe usar exactamente la terminología aprobada en el glosario, sin explicaciones redundantes.
- **Menos clics y estándares conocidos:** el usuario no debería aprender gestos ni flujos inventados. Seguir las convenciones de **Material Design (Google)** y **Fluent Design (Microsoft)** garantiza que tablas, filtros, selectores con búsqueda y mensajes de error se comporten exactamente como cualquier usuario espera.