import { describe, expect, it } from 'vitest';
import { textoDelMotivo } from '../textoDelMotivo';

const TEXTOS = { motivo_documentos_vencidos: 'Vencido desde el {fecha}', motivo_ocupado: 'Ocupado de {desde} a {hasta}' };

describe('el texto de un motivo', () => {
  it('escribe la fecha como la escribe el idioma, no como la guarda la base', () => {
    const texto = textoDelMotivo(TEXTOS, { clave: 'motivo_documentos_vencidos', valores: { fecha: '2026-09-10' } }, 'es-AR');
    expect(texto).toBe('Vencido desde el 10/9/2026');
  });

  it('deja los demás valores como vienen', () => {
    const texto = textoDelMotivo(TEXTOS, { clave: 'motivo_ocupado', valores: { desde: '08:00', hasta: '16:00' } }, 'es-AR');
    expect(texto).toBe('Ocupado de 08:00 a 16:00');
  });

  it('sin texto para el motivo no inventa una frase', () => {
    expect(textoDelMotivo(TEXTOS, { clave: 'motivo_inexistente', valores: {} }, 'es-AR')).toBeNull();
  });
});
