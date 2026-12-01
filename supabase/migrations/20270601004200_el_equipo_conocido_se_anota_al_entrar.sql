-- Al entrar, el sistema anota el equipo desde el que entró cada persona, con la fecha de su
-- última entrada. Lo anota la cuenta automática de cada Prestadora.
--
-- Esa cuenta tiene que poder leer la fecha de la última entrada. Al anotar un equipo que ya
-- conocía, la base compara la fila nueva con la que ya existe, y para eso lee esa columna.
-- Sin ese permiso, la base rechaza la anotación entera.
--
-- Se da sólo ese permiso de lectura, sobre esa sola columna. Las políticas de la tabla ya
-- limitan la cuenta automática a las filas de su propia Prestadora.

grant select (ultima_entrada_en) on public.equipos_conocidos to trabajo_sin_persona;

NOTIFY pgrst, 'reload schema';
