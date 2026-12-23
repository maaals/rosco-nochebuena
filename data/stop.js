// Letras jugables (sin las imposibles) y categorías del STOP.
export const STOP_LETRAS = 'ABCDEFGHIJLMNOPRSTV'.split('');

// Las 4 primeras salen siempre; el resto se sortea en cada partida.
export const STOP_FIJAS = ['Nombre propio', 'Animal', 'País o ciudad', 'Comida o bebida'];
export const STOP_EXTRA = [
  'Objeto', 'Profesión', 'Marca', 'Famoso o famosa', 'Película o serie',
  'Fruta o verdura', 'Parte del cuerpo', 'Deporte o juego', 'Prenda de ropa',
  'Cosa que hay en esta casa', 'Apellido', 'Verbo',
];
