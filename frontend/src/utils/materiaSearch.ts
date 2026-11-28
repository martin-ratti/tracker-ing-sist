import type { Materia } from '../types/plan';

export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const MATERIA_ALIASES: Record<number, string[]> = {
  1: ['am1', 'am 1', 'ami', 'am i', 'analisis 1', 'analisis i'],
  2: ['aga', 'algebra', 'algebra lineal', 'geometria'],
  3: ['fisica 1', 'fisica i', 'f1'],
  4: ['ingles 1', 'ingles i', 'ing 1'],
  5: ['logica', 'discreta', 'estructuras discretas', 'led'],
  6: ['algoritmos', 'aed', 'algo', 'estructuras de datos'],
  7: ['arquitectura', 'arq', 'orga', 'computadoras', 'hardware'],
  8: ['spn', 'sistemas y procesos', 'procesos de negocio'],
  9: ['am2', 'am 2', 'amii', 'am ii', 'analisis 2', 'analisis ii'],
  10: ['fisica 2', 'fisica ii', 'f2'],
  11: ['ingenieria y sociedad', 'sociedad', 'iys'],
  12: ['ingles 2', 'ingles ii', 'ing 2'],
  13: ['sintaxis', 'ssl', 'lenguajes', 'gramaticas', 'automatas'],
  14: ['paradigmas', 'pdp', 'funcional', 'objetos', 'logico'],
  15: ['sistemas operativos', 'so', 's o', 'linux'],
  16: ['analisis de sistemas', 'adesi', 'ads', 'analisis de sistemas de informacion'],
  17: ['probabilidad', 'estadistica', 'proba', 'pye'],
  18: ['economia'],
  19: ['base de datos', 'bases de datos', 'bd', 'bdd', 'sql'],
  20: ['desarrollo de software', 'dds', 'desarrollo'],
  21: ['comunicacion de datos', 'com datos', 'comunicaciones', 'cdd'],
  22: ['analisis numerico', 'numerico', 'an'],
  23: ['diseno de sistemas', 'dsi', 'diseno de sistemas de informacion'],
  24: ['legislacion', 'leyes', 'derecho'],
  25: ['ingenieria de calidad', 'calidad', 'ics'],
  26: ['redes', 'redes de datos', 'networking'],
  27: ['investigacion operativa', 'inv operativa', 'io'],
  28: ['simulacion', 'sim'],
  29: ['automatizacion', 'control'],
  30: ['administracion de sistemas', 'asi', 'administracion'],
  31: ['inteligencia artificial', 'ia', 'ai'],
  32: ['ciencia de datos', 'cd', 'data science'],
  33: ['sistemas de gestion', 'gestion', 'sg'],
  34: ['gestion gerencial', 'gerencial', 'gg'],
  35: ['seguridad', 'seguridad informatica', 'ciberseguridad', 'seg'],
  36: ['proyecto final', 'pf', 'tesis', 'tesina']
};

export function matchesMateriaSearch(m: Pick<Materia, 'id' | 'nombre' | 'nombreCompleto'>, rawQuery: string): boolean {
  const cleanQuery = normalizeText(rawQuery);
  if (!cleanQuery) return true;

  const queryWords = cleanQuery.split(' ').filter(Boolean);
  const normNombre = normalizeText(m.nombre);
  const normCompleto = normalizeText(m.nombreCompleto || '');
  const idStr = String(m.id);
  const aliases = MATERIA_ALIASES[m.id] || [];

  if (cleanQuery === idStr || cleanQuery === ` ${idStr}`) return true;

  if (aliases.some(alias => normalizeText(alias).includes(cleanQuery) || cleanQuery.includes(normalizeText(alias)))) {
    return true;
  }

  return queryWords.every(word => normNombre.includes(word) || normCompleto.includes(word));
}
