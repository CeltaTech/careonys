import { enLaPrestadora } from '../db/connection.js';

// LOS BORRADOS DE HISTORIAS CLÍNICAS SE VUELVEN A APLICAR SOLOS.
//
// Un respaldo restaurado trae de vuelta la historia clínica que la administración ya había borrado:
// el respaldo se hizo antes del borrado y no se edita. El registro de los borrados no viaja en los
// respaldos, así que la base sigue sabiendo qué se borró y hasta cuándo. La base hace todo
// (`reaplicar_borrados_de_historia_clinica`): vuelve a borrar lo que volvió, deja lo escrito después
// del borrado y, si borró algo, lo anota en el registro de actividad. Acá sólo se la llama, de a una
// Prestadora por vez y con la cuenta del trabajo de esa Prestadora: la base no deja llamarla a nadie
// más.
//
// Sin respaldo restaurado no vuelve nada, y la vuelta no borra nada. Una vuelta que falla no deja
// nada a medias —la función corre entera o no corre— y lo que no se borró ahora se borra en la
// vuelta siguiente.
export async function reaplicarLosBorradosDeHistoriasClinicas(prestadoraId) {
  if (!prestadoraId) return { renglones: 0 };

  const { data, error } = await enLaPrestadora(prestadoraId, 'reaplicar los borrados de historias clínicas', (db) =>
    db.rpc('reaplicar_borrados_de_historia_clinica'));

  if (error) {
    console.error(`No se pudieron reaplicar los borrados de historias clínicas (prestadora ${prestadoraId}):`, error.message);
    return { renglones: 0 };
  }
  return { renglones: Number(data ?? 0) };
}
