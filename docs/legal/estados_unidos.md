# Legislación — Estados Unidos

Este documento cita, con artículo, las normas de Estados Unidos que alcanzan a Careonys —HIPAA,
HITECH y las leyes de los estados— y dice para cada una en qué estado está el sistema. Los tres
estados posibles («Cumple», «En obra», «No alcanza») y qué significa cada uno están explicados en
la introducción de `docs/CUMPLIMIENTO_NORMATIVO.md`.

## Protección de datos de salud

### HIPAA — 45 CFR Partes 160 y 164

| Artículo | Qué exige | Estado |
|---|---|---|
| **164.308(b)(1)** y **164.502(e)** | Contrato de business associate con cada proveedor que toque datos de salud, incluido el proveedor de nube | **En obra** — `docs/PLAN_DE_OTROS_PAISES.md`, «Estados Unidos». Exige nivel de servicio con acuerdo firmado en el proveedor de base de datos |
| **164.312(a)(2)(i)** «Required» | Identificación única de cada persona que accede | **Cumple**: cada persona entra con su propio usuario. Es «Required»: una cuenta compartida es incumplimiento sin evaluación de riesgo que valga |
| **164.312(a)(2)(ii)** «Required» | Procedimiento de acceso de emergencia | **Cumple**: acceso por un tiempo limitado, con motivo y constancia |
| **164.312(a)(2)(iii)** | Cierre de sesión automático | **Cumple**: cierre por inactividad en el Panel y en las dos aplicaciones |
| **164.312(a)(2)(iv)** y **164.312(e)(2)(ii)** | Cifrado en reposo y en tránsito, «Addressable» | **Cumple en tránsito** (TLS forzado). **En obra** el resto — `docs/PLAN_HASTA_PRODUCCION.md`, «Los pasos comenzados» |
| **164.306(d)(3)** | Lo «Addressable» que no se implementa se documenta por escrito | **Cumple en parte** — `docs/auditoria/MEDIDAS_ADDRESSABLE.md`. Las medidas que dicen «Falta decidir» las decide CeltaTech |
| **164.312(b)** | Registro que examine la actividad sobre los sistemas con datos de salud | **Cumple**: cada lectura de información de salud queda anotada en `consultas_a_hce`, con quién, cuándo y qué Paciente; las correcciones guardan su versión con su autor, y las acciones sensibles quedan en `registro_actividad` |
| **164.308(a)(1)(ii)(D)** «Required» | **Revisar** periódicamente los registros, con constancia | **Cumple**: cada revisión deja constancia de quién la hizo, cuándo y sobre qué período |
| **164.308(a)(1)(ii)(A)** | Análisis de riesgos | **Cumple** — `docs/auditoria/ANALISIS_DE_RIESGOS.md`, con el Apéndice C de NIST SP 800-66r2, que enumera el acceso entre clientes como amenaza |
| **164.306(a)(2)** | Protección frente a amenazas razonablemente anticipadas | **En obra** — sección «Los cimientos» de `docs/PLAN_HASTA_PRODUCCION.md` |
| **164.308(a)(7)(ii)(A)(B)(C)** «Required» | Copia exacta y recuperable, restauración, modo de emergencia | **Cumple** la copia exacta: cada respaldo nocturno se abre y se compara con los datos antes de subirlo, y se vuelve a bajar y comparar después (`docs/SECURITY.md`). **Cumple** la restauración: se prueba en una base aparte con cada cambio de la base o del código del respaldo. **No construido** el modo de emergencia |
| **164.308(a)(4)** y mínimo necesario **164.502(b)** | Acceso acotado a lo necesario | **En obra** — sección «Los cimientos» de `docs/PLAN_HASTA_PRODUCCION.md` |
| **164.312(d)** | Verificación de identidad de quien accede | **Cumple parcialmente**: entrada con usuario y contraseña, sin segundo factor. La entrada con token está guardada en el estante de CeltaTech (`Codigos-utiles`) |
| **164.410** | El business associate notifica la brecha al covered entity | **Cumple** el registro del aviso al responsable, con su fecha |
| **164.402(2)** | Presunción de brecha salvo evaluación de cuatro factores, con carga de la prueba de la empresa | **Cumple**: los cuatro factores, la conclusión y quién evaluó quedan guardados |
| **164.404(c)** | Contenido mínimo del aviso, cinco elementos | **Falta** la plantilla del aviso para este país |
| **164.316(b)(2)(i)** | Conservar la documentación seis años | **Cumple en parte** — el historial del repositorio conserva todas las versiones de los documentos. Los registros que no la alcanzan están en `docs/auditoria/MEDIDAS_ADDRESSABLE.md` |
| **164.504(e)(2)(ii)(J)** | Devolver o destruir los datos al terminar el contrato, alcanzando las copias | **En obra** — se construye con el panel de CeltaTech; `celtatech/docs/NOTAS_DE_CLAUDE_PARA_CELTATECH.md`, «Fin del contrato: entrega y borrado de los datos» |

**42 U.S.C. §17941 (HITECH).** El regulador debe considerar las prácticas de seguridad reconocidas
acreditadas **durante no menos de los doce meses anteriores** al incidente. No es puerto seguro y no
impide la sanción, pero es la única palanca real que existe, y lo adoptado después del incidente no
cuenta. **En curso** — `docs/auditoria/PRACTICAS_RECONOCIDAS.md` lleva la constancia. Los doce meses se
completan, como pronto, el 23 de diciembre de 2027.

**Estados.** Texas exige notificar dentro de los 30 días y avisar al Fiscal General cuando alcanza a
250 residentes. California permite reclamar 1.000 dólares nominales por persona sin probar daño, lo
que convierte cualquier brecha en litigio colectivo viable. El registro de incidentes
**cumple**; **falta** cargar los plazos de cada estado.

**Lo que HIPAA no exige, y por eso no se construye por esta vía:** segundo factor, prueba de
penetración, escaneo de vulnerabilidades, inventario de activos, auditoría anual —el 164.308(a)(8)
dice «periódica» sin definir plazo—, prueba de restauración, plazo o formato del registro de
accesos, ni localización de los datos. Varias de esas cosas están igual en el plan, pero por otras
normas o por el mercado. La ausencia de prescripción no es ausencia de obligación: el auditor juzga
la elección contra el propio análisis de riesgos.

**El proyecto de reglamento de enero de 2025 (90 FR 898) no es ley.** Está en acciones de largo
plazo con fecha proyectada en julio de 2027. No se construye contra él.

## Lo que no se verificó

- **El protocolo de auditoría del regulador estadounidense** no se leyó: la lista de evidencia sale
  del texto reglamentario, no del protocolo.
