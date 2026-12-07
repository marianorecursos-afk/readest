import { describe, expect, it } from 'vitest';
import {
  applyFichaChanges,
  parseTemplate,
  renderFuenteNote,
  suggestFromBook,
  type Ficha,
} from '@/services/obsidian/fuente';

const LIBRO = `---
Categoría: Fuente
Subcategoría: Libro
Autor: "[[<% tp.file.cursor() %>]]"
Edición:
Conseguido: false
Leído: false
Fichado: false
tags:
  - teología
Enlaces:
Importancia:
---
# <% tp.file.title %>

# Indice
`;

describe('parseTemplate', () => {
  it('reads a Fuente template and guesses each field kind', () => {
    const t = parseTemplate('1 - Libro.md', LIBRO)!;
    expect(t.name).toBe('Libro');
    expect(t.fields.map((f) => `${f.key}:${f.kind}`)).toEqual([
      'Categoría:text',
      'Subcategoría:text',
      'Autor:link',
      'Edición:text',
      'Conseguido:bool',
      'Leído:bool',
      'Fichado:bool',
      'tags:tags',
      'Enlaces:links',
      'Importancia:text',
    ]);
    expect(t.fields.find((f) => f.key === 'Autor')!.value).toBe('');
    expect(t.fields.find((f) => f.key === 'tags')!.value).toEqual(['teología']);
  });
  it('ignores templates that are not sources', () => {
    expect(parseTemplate('2 - Tema.md', '---\nCategoría: Tema\n---\n')).toBeNull();
  });
});

describe('notes from the ficha', () => {
  const t = parseTemplate('1 - Libro.md', LIBRO)!;
  const ficha: Ficha = {
    template: t.file,
    title: 'Confesiones',
    values: {
      Autor: 'Agustín de Hipona',
      Conseguido: true,
      tags: ['teología', 'espiritualidad'],
      Enlaces: ['Oración'],
      Edición: 'Gredos, 2010',
    },
  };

  it('creates the note with the template order and body', () => {
    expect(renderFuenteNote(t, ficha, 'bh1')).toBe(`---
Categoría: Fuente
Subcategoría: Libro
Autor: "[[Agustín de Hipona]]"
Edición: Gredos, 2010
Conseguido: true
Leído: false
Fichado: false
tags:
  - teología
  - espiritualidad
Enlaces:
  - "[[Oración]]"
Importancia:
readest_book_id: bh1
---

# Confesiones

# Indice
`);
  });

  it('changes only what the ficha changed, keeping what was edited in Obsidian', () => {
    const note =
      renderFuenteNote(t, ficha, 'bh1').replace('Leído: false', 'Leído: true') + '\n- cita\n';
    const fixed: Ficha = {
      ...ficha,
      applied: { ...ficha.values },
      values: { ...ficha.values, Autor: 'San Agustín', tags: ['filosofía'] },
    };
    const { text, changed } = applyFichaChanges(note, t, fixed);
    expect(changed).toEqual(['Autor', 'tags']);
    expect(text).toContain('Autor: "[[San Agustín]]"\nEdición');
    expect(text).toContain('tags:\n  - filosofía\nEnlaces:');
    expect(text).toContain('Leído: true');
    expect(text.endsWith('- cita\n')).toBe(true);
    expect(applyFichaChanges(text, t, { ...fixed, applied: fixed.values }).changed).toEqual([]);
  });

  it('suggests the author from the book', () => {
    expect(suggestFromBook(t, { title: 'X', author: 'Ana' })).toEqual({ Autor: 'Ana' });
  });
});
