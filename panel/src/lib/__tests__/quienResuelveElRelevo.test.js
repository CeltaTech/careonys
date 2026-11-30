import { describe, it, expect } from 'vitest';
import { quienPuedeResolverElRelevo, RESOLVER_EL_RELEVO } from '../quienResuelveElRelevo.js';

const YO = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTRA = 'aaaaaaaa-0000-4000-8000-000000000002';
const SERVICIO = 'bbbbbbbb-0000-4000-8000-000000000001';
const OTRO_SERVICIO = 'bbbbbbbb-0000-4000-8000-000000000002';

const base = { usuarioId: YO, rol: 'coordinador', servicioId: SERVICIO, serviciosQueCoordino: [], toma: null };

describe('quién puede resolver un pedido de relevo', () => {
  it('sin persona, nadie', () => {
    expect(quienPuedeResolverElRelevo({ ...base, usuarioId: null, rol: 'admin_prestadora' })).toBe(RESOLVER_EL_RELEVO.SIN_PERMISO);
    expect(quienPuedeResolverElRelevo()).toBe(RESOLVER_EL_RELEVO.SIN_PERMISO);
  });

  it('si otra persona tomó la alarma, ni la administración ni quien coordina', () => {
    const toma = { tomada_por: OTRA };
    expect(quienPuedeResolverElRelevo({ ...base, rol: 'admin_prestadora', toma })).toBe(RESOLVER_EL_RELEVO.TOMADA_POR_OTRA_PERSONA);
    expect(quienPuedeResolverElRelevo({ ...base, serviciosQueCoordino: [SERVICIO], toma })).toBe(RESOLVER_EL_RELEVO.TOMADA_POR_OTRA_PERSONA);
  });

  it('la administración puede', () => {
    expect(quienPuedeResolverElRelevo({ ...base, rol: 'admin_prestadora' })).toBe(RESOLVER_EL_RELEVO.PUEDE);
  });

  it('quien coordina el Servicio puede; quien coordina otro, no', () => {
    expect(quienPuedeResolverElRelevo({ ...base, serviciosQueCoordino: [SERVICIO] })).toBe(RESOLVER_EL_RELEVO.PUEDE);
    expect(quienPuedeResolverElRelevo({ ...base, serviciosQueCoordino: [OTRO_SERVICIO] })).toBe(RESOLVER_EL_RELEVO.SIN_PERMISO);
  });

  it('un turno sin Servicio no lo abre la lista de Servicios', () => {
    expect(quienPuedeResolverElRelevo({ ...base, servicioId: null, serviciosQueCoordino: [null] })).toBe(RESOLVER_EL_RELEVO.SIN_PERMISO);
  });

  it('quien tomó la alarma puede', () => {
    expect(quienPuedeResolverElRelevo({ ...base, toma: { tomada_por: YO } })).toBe(RESOLVER_EL_RELEVO.PUEDE);
  });

  it('una toma sin dueño falla cerrado', () => {
    expect(quienPuedeResolverElRelevo({ ...base, toma: {} })).toBe(RESOLVER_EL_RELEVO.TOMADA_POR_OTRA_PERSONA);
  });

  it('un Coordinador cualquiera, no', () => {
    expect(quienPuedeResolverElRelevo(base)).toBe(RESOLVER_EL_RELEVO.SIN_PERMISO);
    expect(quienPuedeResolverElRelevo({ ...base, rol: 'desconocido' })).toBe(RESOLVER_EL_RELEVO.SIN_PERMISO);
  });
});
