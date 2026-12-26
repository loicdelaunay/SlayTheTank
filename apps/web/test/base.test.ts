import { describe, expect, it } from 'vitest';
import { baseOf, inner } from '../src/base.ts';

describe('dossier où le jeu est servi', () => {
  it('se lit dans l’adresse du code construit', () => {
    expect(baseOf('https://exemple.fr/build/index-1a2b.js')).toBe('');
    expect(baseOf('https://exemple.fr/slaythetank/build/index-1a2b.js')).toBe('/slaythetank');
  });
  it('est retiré des adresses internes, et seulement lui', () => {
    expect(inner('/jeu/j/ABC234', '/jeu')).toBe('/j/ABC234');
    expect([inner('/jeu', '/jeu'), inner('/jeu/', '/jeu')]).toEqual(['/', '/']);
    expect(inner('/jeux/coop', '/jeu')).toBe('/jeux/coop');
    expect(inner('/coop', '')).toBe('/coop');
  });
});
