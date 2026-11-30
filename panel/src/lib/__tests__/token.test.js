import { describe, expect, it, vi } from 'vitest';
import {
  ESTADO_DEL_TOKEN,
  confirmarNumero,
  descartarAlta,
  esNumeroCompleto,
  estadoDelToken,
  limpiarNumero,
  prepararAlta,
  quitarLosDemas,
  tokenConfigurado,
} from '../token';

// El servicio de acceso, de mentira. Datos inventados.
function mfaFalso({ nivel = { currentLevel: 'aal1', nextLevel: 'aal1' }, tokens = [], alta, verificacion } = {}) {
  return {
    getAuthenticatorAssuranceLevel: vi.fn(async () => (nivel instanceof Error ? { data: null, error: nivel } : { data: nivel, error: null })),
    listFactors: vi.fn(async () => ({ data: { all: tokens }, error: null })),
    enroll: vi.fn(async () => alta ?? {
      data: { id: 'nuevo', totp: { qr_code: 'data:image/svg+xml;utf8,<svg/>', secret: 'CLAVEINVENTADA' } },
      error: null,
    }),
    unenroll: vi.fn(async () => ({ data: {}, error: null })),
    challengeAndVerify: vi.fn(async () => verificacion ?? { data: {}, error: null }),
  };
}

describe('qué le falta a la sesión', () => {
  it('con el token escrito, nada', async () => {
    expect(await estadoDelToken(mfaFalso({ nivel: { currentLevel: 'aal2', nextLevel: 'aal2' } }))).toBe(ESTADO_DEL_TOKEN.OK);
  });

  it('con un token configurado y sin escribir, el número', async () => {
    expect(await estadoDelToken(mfaFalso({ nivel: { currentLevel: 'aal1', nextLevel: 'aal2' } }))).toBe(ESTADO_DEL_TOKEN.REQUIERE_NUMERO);
  });

  it('sin ningún token configurado, configurarlo', async () => {
    expect(await estadoDelToken(mfaFalso({ nivel: { currentLevel: 'aal1', nextLevel: 'aal1' } }))).toBe(ESTADO_DEL_TOKEN.REQUIERE_ALTA);
  });

  it('lo que no se entiende es un error, nunca un pase', async () => {
    for (const nivel of [new Error('caído'), { currentLevel: null, nextLevel: null }, { currentLevel: 'aal1' }, { currentLevel: 'aal3', nextLevel: 'aal3' }]) {
      expect(await estadoDelToken(mfaFalso({ nivel }))).toBe(ESTADO_DEL_TOKEN.ERROR);
    }
    const queLanza = { getAuthenticatorAssuranceLevel: vi.fn(async () => { throw new Error('sin red'); }) };
    expect(await estadoDelToken(queLanza)).toBe(ESTADO_DEL_TOKEN.ERROR);
  });
});

describe('configurar un token', () => {
  it('borra los que quedaron a medias, crea uno con el nombre del producto y devuelve el QR y la clave', async () => {
    const mfa = mfaFalso({
      tokens: [
        { id: 'viejo', factor_type: 'totp', status: 'verified' },
        { id: 'a-medias', factor_type: 'totp', status: 'unverified' },
      ],
    });
    const alta = await prepararAlta(mfa, 'Producto Inventado');
    expect(mfa.unenroll).toHaveBeenCalledTimes(1);
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'a-medias' });
    expect(mfa.enroll).toHaveBeenCalledWith({ factorType: 'totp', issuer: 'Producto Inventado' });
    expect(alta).toEqual({ tokenId: 'nuevo', qr: 'data:image/svg+xml;utf8,<svg/>', clave: 'CLAVEINVENTADA' });
  });

  it('una respuesta incompleta o con error no se da por buena', async () => {
    await expect(prepararAlta(mfaFalso({ alta: { data: { id: 'x', totp: {} }, error: null } }), 'P')).rejects.toThrow();
    await expect(prepararAlta(mfaFalso({ alta: { data: null, error: new Error('no') } }), 'P')).rejects.toThrow();
  });

  it('el token configurado es el verificado', async () => {
    const mfa = mfaFalso({ tokens: [{ id: 'a-medias', factor_type: 'totp', status: 'unverified' }, { id: 'bueno', factor_type: 'totp', status: 'verified' }] });
    expect((await tokenConfigurado(mfa)).id).toBe('bueno');
    expect(await tokenConfigurado(mfaFalso())).toBeNull();
  });
});

describe('confirmar el número', () => {
  it('el número correcto pasa', async () => {
    const mfa = mfaFalso();
    expect(await confirmarNumero(mfa, 'nuevo', '123456')).toEqual({ ok: true });
    expect(mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'nuevo', code: '123456' });
  });

  it('separa «ese número no es» de «no se pudo preguntar»', async () => {
    const equivocado = await confirmarNumero(mfaFalso({ verificacion: { error: { code: 'mfa_verification_failed' } } }), 'n', '000000');
    expect(equivocado).toMatchObject({ ok: false, incorrecto: true });
    const caido = await confirmarNumero(mfaFalso({ verificacion: { error: { code: 'unexpected_failure' } } }), 'n', '000000');
    expect(caido).toMatchObject({ ok: false, incorrecto: false });
    const sinRed = { challengeAndVerify: vi.fn(async () => { throw new Error('sin red'); }) };
    expect(await confirmarNumero(sinRed, 'n', '000000')).toMatchObject({ ok: false, incorrecto: false });
  });
});

describe('cambiar de teléfono', () => {
  it('con el nuevo confirmado se borran todos los demás, y el nuevo queda', async () => {
    const mfa = mfaFalso({
      tokens: [
        { id: 'viejo', factor_type: 'totp', status: 'verified' },
        { id: 'nuevo', factor_type: 'totp', status: 'verified' },
      ],
    });
    await quitarLosDemas(mfa, 'nuevo');
    expect(mfa.unenroll).toHaveBeenCalledTimes(1);
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'viejo' });
  });

  it('arrepentirse borra el token a medias y nunca lanza', async () => {
    const mfa = mfaFalso();
    await descartarAlta(mfa, 'nuevo');
    expect(mfa.unenroll).toHaveBeenCalledWith({ factorId: 'nuevo' });
    const queLanza = { unenroll: vi.fn(async () => { throw new Error('sin red'); }) };
    await expect(descartarAlta(queLanza, 'nuevo')).resolves.toBeUndefined();
  });
});

describe('la casilla', () => {
  it('deja sólo cifras y nunca más de seis', () => {
    expect(limpiarNumero(' 12a 34-5678')).toBe('123456');
    expect(limpiarNumero(null)).toBe('');
  });

  it('el número está completo con seis cifras exactas', () => {
    expect(esNumeroCompleto('123456')).toBe(true);
    expect(esNumeroCompleto('12345')).toBe(false);
    expect(esNumeroCompleto('12345a')).toBe(false);
  });
});
