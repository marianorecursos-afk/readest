import { describe, expect, it } from 'vitest';
import {
  applySuggestion,
  findTrigger,
  isNewNote,
  notesOfCategory,
  parseNote,
  suggestNotes,
  suggestTags,
  updateIndex,
  type VaultIndex,
} from '@/services/obsidian/vaultIndex';

const vault: Record<string, string> = {
  'Temas/Oración.md':
    '---\nCategoría: Tema\naliases: [Plegaria, rezo]\ntags:\n  - teología\n  - espiritualidad\n---\nTexto #medios y #frutos.',
  'Autores/Agustín de Hipona.md': '---\nCategoría: "[[Autor]]"\ntags: [filosofía]\n---\n',
  'Temas/Orden.md': 'Algo #esencia `#nocodigo`',
  '.obsidian/x.md': '#oculto',
  'Anexos/y.md': '#oculto',
  'Libros/Confesiones.md': 'cita\n\t- [[Oración]] #medios',
};
const reader = (files: Record<string, string>, reads: string[] = []) => ({
  list: async () => Object.entries(files).map(([path, text]) => ({ path, size: text.length })),
  read: async (path: string) => {
    reads.push(path);
    return files[path]!;
  },
});

describe('parseNote', () => {
  it('reads name, folder, aliases, frontmatter and inline tags, category', () => {
    expect(parseNote('Temas/Oración.md', vault['Temas/Oración.md']!)).toEqual({
      name: 'Oración',
      folder: 'Temas',
      aliases: ['Plegaria', 'rezo'],
      tags: ['teología', 'espiritualidad', 'medios', 'frutos'],
      category: 'Tema',
    });
    expect(
      parseNote('Autores/Agustín de Hipona.md', vault['Autores/Agustín de Hipona.md']!).category,
    ).toBe('Autor');
    expect(parseNote('Temas/Orden.md', vault['Temas/Orden.md']!).tags).toEqual(['esencia']);
  });
});

describe('index and suggestions', () => {
  it('skips .obsidian and Anexos, and reads only changed files the second time', async () => {
    const index = await updateIndex({ files: {} }, reader(vault));
    expect(Object.keys(index.files).sort()).toEqual([
      'Autores/Agustín de Hipona.md',
      'Libros/Confesiones.md',
      'Temas/Oración.md',
      'Temas/Orden.md',
    ]);
    const reads: string[] = [];
    const changed = { ...vault, 'Temas/Orden.md': 'otro #tema' };
    const again = await updateIndex(index, reader(changed, reads));
    expect(reads).toEqual(['Temas/Orden.md']);
    expect(again.files['Temas/Orden.md']!.note.tags).toEqual(['tema']);
  });

  it('suggests notes ignoring accents and case, by alias too', async () => {
    const index: VaultIndex = await updateIndex({ files: {} }, reader(vault));
    expect(suggestNotes(index, 'ORAC').map((s) => s.value)).toEqual(['Oración']);
    expect(suggestNotes(index, 'or').map((s) => s.value)).toEqual(['Orden', 'Oración']);
    expect(suggestNotes(index, 'pleg')[0]).toMatchObject({
      value: 'Oración',
      detail: 'Plegaria · Temas',
    });
    expect(suggestNotes(index, 'hipona')[0]!.value).toBe('Agustín de Hipona');
    expect(isNewNote(index, 'oracion')).toBe(false);
    expect(isNewNote(index, 'gracia')).toBe(true);
    expect(notesOfCategory(index, 'autor').map((n) => n.name)).toEqual(['Agustín de Hipona']);
  });

  it('suggests tags by how often they are used', async () => {
    const index = await updateIndex({ files: {} }, reader(vault));
    expect(suggestTags(index, '')[0]).toMatchObject({ value: 'medios', count: 2 });
    expect(suggestTags(index, 'TEOLO').map((s) => s.value)).toEqual(['teología']);
  });
});

describe('typing', () => {
  it('finds an open link or a tag being typed', () => {
    expect(findTrigger('ver [[ora', 9)).toEqual({ kind: 'note', start: 6, query: 'ora' });
    expect(findTrigger('ver [[ora]] y #me', 17)).toEqual({ kind: 'tag', start: 15, query: 'me' });
    expect(findTrigger('ver [[ora]] ', 12)).toBeNull();
    expect(findTrigger('a#b', 3)).toBeNull();
  });

  it('inserts the picked note and closes the link', () => {
    expect(
      applySuggestion('ver [[ora', 9, { kind: 'note', start: 6, query: 'ora' }, 'Oración'),
    ).toEqual({ text: 'ver [[Oración]]', caret: 15 });
    expect(
      applySuggestion('[[ora]] x', 5, { kind: 'note', start: 2, query: 'ora' }, 'Oración'),
    ).toEqual({ text: '[[Oración]] x', caret: 11 });
    expect(applySuggestion('#me y', 3, { kind: 'tag', start: 1, query: 'me' }, 'medios')).toEqual({
      text: '#medios y',
      caret: 8,
    });
  });
});
