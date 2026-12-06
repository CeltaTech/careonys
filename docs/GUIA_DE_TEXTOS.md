# Guía de textos de Careonys

Vale para todo texto que ve una persona: pantallas, ventanas, avisos, errores, correos y mensajes.
Las reglas de forma (signos, fechas, siglas, palabras prohibidas) siguen en el glosario y las revisa `scripts/verificar_texto_visible.mjs`. Esta guía cubre lo que ningún control automático puede ver: **si el texto suena natural, hace falta y se entiende**.

Quien lee es gente ocupada: administración, coordinación, Asistentes y familias. Nadie lee una pantalla: la recorre con la vista buscando qué hacer.

**Principio que manda sobre todo lo demás:** el texto tiene que comunicar claro, no confundir y no cansar. Si hay que hacer un esfuerzo para entenderlo, está mal, aunque sea correcto: se reescribe más corto y como lo diría cualquiera. Un sistema que cansa al leerlo es un sistema que nadie quiere usar. Toda frase se controla con dos cosas: las buenas prácticas de experiencia de usuario (`docs/Estándares de UX.md`) y las palabras que usa la gente del rubro en su trabajo diario.

## 1. Hablar como una persona
De usted, en frases cortas y en voz activa. Si nadie lo diría en voz alta, se reescribe.

| No | Sí |
|---|---|
| El turno de la guardia correspondiente a Ana del día 3 se halla sin cobertura. | El turno de guardia de Ana del 3 no tiene Asistente. |
| La alerta salió de leer 5 reportes del Paciente. | Basada en 5 reportes del Paciente. |
| Aire entre las filas | Espacio entre filas |

## 2. Decir qué hacer, no cómo «se hace»
| No | Sí |
|---|---|
| Se carga en Configuración. | Cárguelo en Configuración. |
| El texto se puede escribir a mano. | Escriba el texto. |

## 3. Nada de explicaciones
La pantalla se entiende por los nombres de sus botones y campos. Si algo necesita explicación, se cambia el nombre, no se agrega un texto.
- Prohibido: «Este botón es para…», «Desde acá puede…», «En esta pantalla se…».
- Prohibido el subtítulo que repite el título.
- Prohibido explicar lo obvio: «Sin Asistentes cargados no hay a quién asignarle un turno».

## 4. Largo máximo
| Tipo | Máximo |
|---|---|
| Botón | 3 palabras |
| Título, etiqueta, columna | 5 palabras |
| Error o aviso | 2 frases: qué pasó y qué hacer |
| Confirmación | Una pregunta con el verbo de la acción y, si hace falta, una frase con la consecuencia |

Las confirmaciones son sólo para lo que no se puede deshacer. Nunca «Presione Cancelar para…».

## 5. No inventar nombres
Una sección o un concepto se llama como lo diría quien trabaja en el rubro. Si hace falta un nombre nuevo, se propone al Desarrollador y se espera su respuesta.

| No | Sí |
|---|---|
| Continuidad de guardia | Ausencias y reemplazos |
| Alerta temprana | Posible ausencia |
| Convocatoria | Búsqueda de reemplazo |
| Pase de guardia | Fichar entrada / Fichar salida |

## 6. Una sola palabra para cada cosa
| Se dice | No se dice |
|---|---|
| contraseña | clave |
| correo | email, mail |
| dispositivo | aparato, equipo |
| registrar la llegada | check-in, checkpoint |
| horas adicionales | horas de más, horas extra |
| aprobar | conformar, dar conformidad |
| resumen de pago | liquidación |
| descargar | bajar |

Quién cubre a quién (cada palabra es una sola cosa):

| Palabra | Quién es |
|---|---|
| Franquero | El que cubre los francos del Asistente |
| Reemplazo | El que cubre una falta imprevista del Asistente |
| Relevo | El Asistente que toma el turno de guardia siguiente |
| Coordinador suplente | El que cubre al Coordinador en una ausencia prevista |
| Coordinador de respaldo | El que recibe los avisos cuando el Coordinador no responde |

## 7. Sin jerga del sistema ni inglés
Nada de: lote, mapeo, inbox, token visible para la persona, identificador interno, horizonte, serie. «Gracia» sola tampoco; «período de gracia» o «prorrogado» sí, según el contexto.

## 8. Concordancia
El género y el número siguen a la palabra: «turno abierto», «acceso guardado», «Asistentes retirados».

## 9. Que no se pueda entender de dos maneras
Cada frase dice de quién o de qué habla. Si se puede entender de dos maneras, se reescribe. En un sistema de salud, un texto mal entendido puede hacer que alguien no actúe a tiempo.
- Nombrar el sujeto: «la alerta», «el Asistente», «el turno de guardia». Evitar «esto», «lo», «la» o «que» cuando pueden referirse a dos cosas.
- Un mensaje que sirve para varias situaciones distintas dice menos y se entiende peor: cada situación lleva su propio texto.

| No | Sí |
|---|---|
| Alertas sobre cada Paciente que todavía nadie atendió. | Alertas que el Coordinador todavía no revisó. |
| Esto ya está cerrado. | Este resumen de pago ya está pagado. |

## 10. Pensar en castellano, no traducir
Se escribe como lo diría una persona de acá que trabaja en el rubro, no como la traducción de una frase en inglés. Cada palabra y cada artículo tienen que estar justificados en castellano, en ese contexto. No alcanza con que una palabra exista: tiene que ser la que se usa.
- Señales de traducción: palabras técnicas castellanizadas que nadie usa así (escalada, mapeo, horizonte, incidente), sustantivos donde iría un verbo y frases que nadie diría en voz alta.
- Los títulos, etiquetas, columnas y opciones van sin artículo, salvo que el castellano lo pida.
- Al cambiar un texto, el nuevo dice exactamente lo mismo que el anterior: ni más ni menos. Antes de proponerlo, se mira en la pantalla qué abarca.

| No | Sí |
|---|---|
| Horizonte de generación de turnos de guardia | Turnos de guardia generados por adelantado |
| Revisión del mapeo propuesto | Revise a qué dato va cada columna |
| La Prestadora (como título de sección) | Prestadora |

## Antes de escribir un texto nuevo
1. ¿Hace falta, o la pantalla se entiende sin él?
2. ¿Lo entendería alguien que nunca vio Careonys?
3. ¿Se puede decir con menos palabras?
4. ¿Usa las mismas palabras que el resto del producto?
5. ¿Se puede entender de una sola manera?
6. ¿Se entiende a la primera, sin esfuerzo?

Si una respuesta es no, el texto no va así.
