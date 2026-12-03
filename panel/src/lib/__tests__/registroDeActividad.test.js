import { describe, expect, it } from 'vitest';
import { nombreDeLaAccion, queCambio } from '../registroDeActividad.js';
import { T as translations } from '../../i18n/translations.js';

// El borrado del registro de accesos y sus dos avisos por correo se leen en Auditoría con su
// nombre, en los tres idiomas, y dicen de qué año eran.
const ACCIONES = ['borrado_por_vencimiento', 'preaviso_de_borrado', 'notificacion_de_borrado'];

describe('el borrado del registro de accesos en Auditoría', () => {
  for (const idioma of Object.keys(translations)) {
    const t = translations[idioma];
    for (const accion of ACCIONES) {
      it(`${accion} tiene nombre en ${idioma} y dice el año`, () => {
        const fila = { accion, detalle: { anio: 2023 } };
        expect(nombreDeLaAccion(fila, t)).not.toBe(t.auditoria.accion_desconocida);
        expect(queCambio(fila, t)).toBe('2023');
      });
    }
  }
});

// Las acciones que se anotan en el registro de actividad por la cuenta, el teléfono, los datos
// bancarios, los contactos de emergencia, Match y la conservación de las historias clínicas. Cada
// una tiene nombre en los tres idiomas: sin él, Auditoría dice «Acción sin nombre».
const ACCIONES_CON_NOMBRE = [
  'baja_de_cuenta_del_panel',
  'verificacion_de_telefono',
  'cambio_de_telefono',
  'entrada_desde_un_equipo_nuevo',
  'recuperacion_de_clave',
  'habilitacion_de_cambio_de_clave',
  'confirmacion_de_telefono_por_la_prestadora',
  'cierre_de_sesion_de_todos_los_equipos',
  'cambio_de_datos_bancarios_del_asistente',
  'cambio_de_email',
  'aviso_de_acceso_de_match',
  'cambio_de_contactos_de_emergencia',
  'cambio_de_fecha_de_fallecimiento',
  'borrado_de_historia_clinica',
  'alta_de_congelamiento',
  'levantamiento_de_congelamiento',
  'aviso_de_historias_clinicas_vencidas',
  'borrado_de_historia_clinica_reaplicado',
];

describe('las acciones del registro de actividad tienen nombre en Auditoría', () => {
  for (const idioma of Object.keys(translations)) {
    const t = translations[idioma];
    for (const accion of ACCIONES_CON_NOMBRE) {
      it(`${accion} tiene nombre en ${idioma}`, () => {
        const nombre = nombreDeLaAccion({ accion, detalle: {} }, t);
        expect(nombre).toBeTruthy();
        expect(nombre).not.toBe(t.auditoria.accion_desconocida);
      });
    }
  }
});
