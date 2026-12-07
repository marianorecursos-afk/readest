import { describe, expect, it } from 'vitest';
import {
  createVaultNote,
  mergeVaultNote,
  renderHighlight,
  type VaultBook,
  type VaultHighlight,
} from '@/services/obsidian/vaultNote';

const book: VaultBook = {
  hash: 'bh1',
  title: 'El Libro',
  author: 'Ana Autora',
  progress: 12,
  cover: null,
};

const hl = (id: string, patch: Partial<VaultHighlight> = {}): VaultHighlight => ({
  id,
  text: `texto ${id}`,
  note: '',
  color: 'yellow',
  chapter: 'Cap 1',
  url: `https://web.readest.com/o/book/bh1/annotation/${id}`,
  createdAt: 0,
  deleted: false,
  ...patch,
});

const link = (id: string) => `[↗](https://web.readest.com/o/book/bh1/annotation/${id})`;

const sync = (existing: string, highlights: VaultHighlight[], written = {}) =>
  mergeVaultNote(existing, book, highlights, written);

const body = (text: string) => text.slice(text.indexOf('# Indice'));

describe('createVaultNote', () => {
  it('writes a Fuente note with a linked author and an index heading', () => {
    const text = createVaultNote(book);
    expect(text).toContain('Categoría: Fuente\nSubcategoría: Libro\nAutor: "[[Ana Autora]]"');
    expect(text).toContain('readest_book_id: bh1');
    expect(text.endsWith('---\n\n# Indice\n')).toBe(true);
  });
});

describe('renderHighlight', () => {
  it('puts the stance first, the quote on one line, and each comment line in a sub-item', () => {
    expect(
      renderHighlight(
        hl('a1', {
          color: 'green',
          text: 'uno\n\ndos',
          note: '[[oración]] #medios\n- [[fe]] #esencia',
        }),
      ),
    ).toBe(
      [`- 🟢 uno dos ${link('a1')} ^h-a1`, '\t- [[oración]] #medios', '\t- [[fe]] #esencia'].join(
        '\n',
      ),
    );
  });

  it('marks doubt in yellow and disagreement in red', () => {
    expect(renderHighlight(hl('a', { color: 'yellow' }))).toMatch(/^- 🟡 /);
    expect(renderHighlight(hl('a', { color: 'red' }))).toMatch(/^- 🔴 /);
  });
});

describe('mergeVaultNote', () => {
  it('groups highlights under chapter headings, in reading order', () => {
    const { text, changed } = sync(createVaultNote(book), [
      hl('a'),
      hl('b'),
      hl('c', { chapter: 'Cap 2' }),
    ]);
    expect(changed).toBe(3);
    expect(body(text)).toBe(
      [
        '# Indice',
        '',
        '## Cap 1',
        '',
        `- 🟡 texto a ${link('a')} ^h-a`,
        `- 🟡 texto b ${link('b')} ^h-b`,
        '',
        '## Cap 2',
        '',
        `- 🟡 texto c ${link('c')} ^h-c`,
        '',
      ].join('\n'),
    );
  });

  it('adds new highlights in place: before everything, between chapters, after the user text', () => {
    const first = sync(createVaultNote(book), [hl('b'), hl('d', { chapter: 'Cap 3' })]);
    const edited = first.text.replace('## Cap 3', '## Cap 3\n\nMi comentario.');
    const { text } = sync(
      edited,
      [
        hl('a', { chapter: 'Cap 0' }),
        hl('b'),
        hl('c', { chapter: 'Cap 2' }),
        hl('d', { chapter: 'Cap 3' }),
        hl('e', { chapter: 'Cap 3' }),
      ],
      first.written,
    );
    expect(body(text)).toBe(
      [
        '# Indice',
        '',
        '## Cap 0',
        '',
        `- 🟡 texto a ${link('a')} ^h-a`,
        '',
        '## Cap 1',
        '',
        `- 🟡 texto b ${link('b')} ^h-b`,
        '',
        '## Cap 2',
        '',
        `- 🟡 texto c ${link('c')} ^h-c`,
        '',
        '## Cap 3',
        '',
        'Mi comentario.',
        '',
        `- 🟡 texto d ${link('d')} ^h-d`,
        `- 🟡 texto e ${link('e')} ^h-e`,
        '',
      ].join('\n'),
    );
  });

  it('rewrites and removes only the blocks the user left alone', () => {
    const first = sync(createVaultNote(book), [hl('a'), hl('b'), hl('c')]);
    const edited = first.text.replace('texto a', 'texto a EDITADO');
    const { text, changed } = sync(
      edited,
      [hl('a', { color: 'red' }), hl('b', { color: 'green' }), hl('c', { deleted: true })],
      first.written,
    );
    expect(changed).toBe(2);
    expect(text).toContain(`- 🟡 texto a EDITADO ${link('a')} ^h-a`);
    expect(text).toContain(`- 🟢 texto b ${link('b')} ^h-b`);
    expect(text).not.toContain('^h-c');
  });

  it('keeps a block the user deleted deleted', () => {
    const first = sync(createVaultNote(book), [hl('a'), hl('b')]);
    const edited = first.text.replace(`- 🟡 texto a ${link('a')} ^h-a\n`, '');
    const { text, changed } = sync(edited, [hl('a'), hl('b')], first.written);
    expect(changed).toBe(0);
    expect(text).not.toContain('^h-a');
  });

  it('finds a block the user moved, and never touches the frontmatter', () => {
    const first = sync(createVaultNote(book), [hl('a')]);
    const moved = first.text
      .replace('Leído: false', 'Leído: true')
      .replace(/\n- 🟡 texto a.*\n/, '\n')
      .concat(`\n# Mis notas\n\n- 🟡 texto a ${link('a')} ^h-a\n`);
    const { text, changed } = sync(moved, [hl('a', { note: '[[tema]]' })], first.written);
    expect(changed).toBe(1);
    expect(text).toContain('Leído: true');
    expect(text).toContain(`# Mis notas\n\n- 🟡 texto a ${link('a')} ^h-a\n\t- [[tema]]`);
  });

  it('changes nothing when nothing changed', () => {
    const first = sync(createVaultNote(book), [hl('a'), hl('b', { chapter: 'Cap 2' })]);
    const again = sync(first.text, [hl('a'), hl('b', { chapter: 'Cap 2' })], first.written);
    expect(again.text).toBe(first.text);
    expect(again.changed).toBe(0);
  });
});
