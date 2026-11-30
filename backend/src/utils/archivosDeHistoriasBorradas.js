// LOS ARCHIVOS DE UNA HISTORIA CLÍNICA YA BORRADA: fotos de reportes, prescripciones y la historia
// anterior que se subió al dar de alta al Paciente. La base borra los renglones y deja anotados los
// archivos; acá se los saca de los depósitos, con la sesión de la administración, y se anota cada
// depósito al terminar.
//
// La base sólo da por borrado el archivo que de verdad ya no está en el depósito. Si alguno no se
// pudo sacar, queda anotado y se vuelve a probar la próxima vez que la administración abre la lista
// de historias vencidas o borra otra.

/**
 * Saca de los depósitos los archivos anotados para borrar y los da por borrados en la base.
 * `archivos` es una lista de `{ deposito, ruta }`. Devuelve cuántos quedan sin borrar.
 */
export async function borrarArchivosDeHistorias(db, archivos) {
  const porDeposito = new Map();
  for (const { deposito, ruta } of archivos ?? []) {
    if (!deposito || !ruta) continue;
    if (!porDeposito.has(deposito)) porDeposito.set(deposito, []);
    porDeposito.get(deposito).push(ruta);
  }

  let quedan = 0;
  for (const [deposito, rutas] of porDeposito) {
    const { error } = await db.storage.from(deposito).remove(rutas);
    if (error) {
      console.error('archivosDeHistoriasBorradas: no se pudieron sacar del depósito:', error.message);
      quedan += rutas.length;
      continue;
    }
    const anotado = await db.rpc('anotar_archivos_borrados', { p_deposito: deposito, p_rutas: rutas });
    if (anotado.error) {
      console.error('archivosDeHistoriasBorradas: no se pudieron anotar:', anotado.error.message);
      quedan += rutas.length;
      continue;
    }
    quedan += rutas.length - Number(anotado.data ?? 0);
  }
  return quedan;
}

/** Vuelve a probar con los archivos que quedaron anotados de un borrado anterior. Nunca falla. */
export async function reintentarArchivosDeHistorias(db, prestadoraId) {
  try {
    const { data, error } = await db
      .from('archivos_por_borrar')
      .select('deposito, ruta')
      .eq('prestadora_id', prestadoraId);
    if (error) throw new Error(error.message);
    if (!data?.length) return 0;
    return await borrarArchivosDeHistorias(db, data);
  } catch (e) {
    console.error('archivosDeHistoriasBorradas: no se pudo reintentar:', e.message);
    return null;
  }
}
