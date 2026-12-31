import { describe, it, expect } from 'vitest';
import { clientesConSuLocalidad, filtrarClientes, localidadesConClientes } from '../clientesPorLocalidad';

// Localidades inventadas. Las dos primeras se llaman igual a propósito: hay un Belgrano en la
// Ciudad y otro en San Isidro, y mientras esto eran palabras tecleadas las dos eran la misma.
const BELGRANO_CIUDAD = 'a1000000-0000-4000-8000-000000000001';
const BELGRANO_SAN_ISIDRO = 'a1000000-0000-4000-8000-000000000004';
const AVELLANEDA = 'a1000000-0000-4000-8000-000000000005';
const DESHABITADA = 'a1000000-0000-4000-8000-000000000009';

const CATALOGO = [
  { id: BELGRANO_CIUDAD, nombre: 'Belgrano' },
  { id: BELGRANO_SAN_ISIDRO, nombre: 'Belgrano' },
  { id: AVELLANEDA, nombre: 'Avellaneda' },
  { id: DESHABITADA, nombre: 'Lanús' },
];

const nombreDeLugar = (id) => CATALOGO.find((lugar) => lugar.id === id)?.nombre ?? '';

// Clientes inventadas, cada una con una forma distinta a propósito.
const FILAS = [
  {
    id: 'f1',
    personas: { nombre_visible: 'Ferreyra, Alba', email: 'alba@ejemplo.test', telefonos_de_la_persona: [{ telefono: '11 5555 0001' }] },
    pacientes: [{ id: 'p1', lugar_id: BELGRANO_CIUDAD, deleted_at: null }],
  },
  {
    id: 'f2',
    nombre: 'Méndez, Olga',
    personas: { nombre_visible: 'Salas, Bruno', email: 'bruno@ejemplo.test', telefonos_de_la_persona: [{ telefono: '11 5555 0002' }] },
    pacientes: [
      { id: 'p2', lugar_id: BELGRANO_SAN_ISIDRO, deleted_at: null },
      { id: 'p3', lugar_id: AVELLANEDA, deleted_at: null },
    ],
  },
  {
    id: 'f3',
    personas: { nombre_visible: 'Ortiz, Celia', email: 'celia@ejemplo.test', telefonos_de_la_persona: [{ telefono: '11 5555 0003' }] },
    pacientes: [{ id: 'p4', lugar_id: AVELLANEDA, deleted_at: '2026-09-01T00:00:00Z' }],
  },
  {
    id: 'f4',
    personas: { nombre_visible: 'Roca, Delia', email: 'delia@ejemplo.test', telefonos_de_la_persona: [{ telefono: '11 5555 0004' }] },
    pacientes: [{ id: 'p5', lugar_id: null, deleted_at: null }],
  },
];

const CLIENTES = clientesConSuLocalidad(FILAS, nombreDeLugar);
const cuales = (lista) => lista.map((fam) => fam.id);

describe('dónde está cada Cliente', () => {
  it('está donde viven sus Pacientes, y puede estar en más de un lugar', () => {
    const bruno = CLIENTES.find((fam) => fam.id === 'f2');
    expect(bruno.lugares).toEqual([BELGRANO_SAN_ISIDRO, AVELLANEDA]);
    expect(bruno.nombresDeLugares).toEqual(['Avellaneda', 'Belgrano']);
  });

  it('el Paciente dado de baja no la pone en ningún lado ni se cuenta', () => {
    const celia = CLIENTES.find((fam) => fam.id === 'f3');
    expect(celia.lugares).toEqual([]);
    expect(celia.cuantosPacientes).toBe(0);
  });

  it('el Paciente sin localidad elegida no inventa ninguna', () => {
    const delia = CLIENTES.find((fam) => fam.id === 'f4');
    expect(delia.lugares).toEqual([]);
    expect(delia.cuantosPacientes).toBe(1);
  });
});

describe('buscar por localidad', () => {
  it('sin filtro no se filtra nada', () => {
    expect(cuales(filtrarClientes(CLIENTES, {}))).toEqual(['f1', 'f2', 'f3', 'f4']);
  });

  it('dos localidades que se llaman igual son dos, no una', () => {
    expect(cuales(filtrarClientes(CLIENTES, { lugar: BELGRANO_CIUDAD }))).toEqual(['f1']);
    expect(cuales(filtrarClientes(CLIENTES, { lugar: BELGRANO_SAN_ISIDRO }))).toEqual(['f2']);
  });

  it('un Cliente con Pacientes en dos localidades aparece buscando cualquiera de las dos', () => {
    expect(cuales(filtrarClientes(CLIENTES, { lugar: AVELLANEDA }))).toEqual(['f2']);
  });

  it('el texto libre busca el contacto y no la localidad', () => {
    // «belgrano» es la localidad del Paciente de f1, y aun así el buscador de texto no la mira: la
    // localidad se elige de la lista. Si esto trajera a f1, las dos maneras de buscar se habrían
    // mezclado.
    expect(cuales(filtrarClientes(CLIENTES, { busqueda: 'belgrano' }))).toEqual([]);
    expect(cuales(filtrarClientes(CLIENTES, { busqueda: 'salas' }))).toEqual(['f2']);
    expect(cuales(filtrarClientes(CLIENTES, { busqueda: '5555 0003' }))).toEqual(['f3']);
  });

  it('encuentra al Cliente por su nombre visible y también por su Contratante', () => {
    expect(cuales(filtrarClientes(CLIENTES, { busqueda: 'méndez' }))).toEqual(['f2']);
    expect(cuales(filtrarClientes(CLIENTES, { busqueda: 'bruno' }))).toEqual(['f2']);
  });

  it('los dos filtros se cumplen a la vez', () => {
    expect(cuales(filtrarClientes(CLIENTES, { lugar: AVELLANEDA, busqueda: 'alba' }))).toEqual([]);
  });
});

describe('qué localidades se ofrecen', () => {
  it('sólo aquellas donde vive alguien, y en el orden del catálogo', () => {
    expect(localidadesConClientes(CLIENTES, CATALOGO).map((lugar) => lugar.id)).toEqual([
      BELGRANO_CIUDAD,
      BELGRANO_SAN_ISIDRO,
      AVELLANEDA,
    ]);
  });

  it('la localidad donde no hay nadie no se ofrece', () => {
    expect(localidadesConClientes(CLIENTES, CATALOGO).some((lugar) => lugar.id === DESHABITADA)).toBe(false);
  });
});
