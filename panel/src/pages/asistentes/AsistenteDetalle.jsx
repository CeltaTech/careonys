// La dirección /asistentes/:id abre el mismo Padrón, con la ficha del Asistente a la derecha.
// Es el mismo componente, no uno que lo envuelve: así, al pasar de la lista a una ficha, la lista
// no se vuelve a armar y conserva sus filtros.
export { Asistentes as AsistenteDetalle } from '../Asistentes';
