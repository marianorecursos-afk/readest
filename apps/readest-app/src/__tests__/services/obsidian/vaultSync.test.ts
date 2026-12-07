// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { syncBookToVault, toVaultHighlights } from '@/services/obsidian/vaultSync';
import type { VaultHighlight } from '@/services/obsidian/vaultNote';
import type { Book, BookNote } from '@/types/book';
import type { AppService } from '@/types/system';

const FOLDER = '/vault/Readest';
const book = { hash: 'h1', title: 'Dune', author: 'Frank Herbert' } as Book;

const highlight = (id: string, patch: Partial<VaultHighlight> = {}): VaultHighlight => ({
  id,
  text: `${id} text`,
  note: '',
  color: 'yellow',
  chapter: null,
  url: `https://example.com/${id}`,
  createdAt: 0,
  deleted: false,
  ...patch,
});

const memoryAppService = () => {
  const files = new Map<string, string>();
  const key = (path: string, base: string) => `${base}:${path}`;
  return {
    exists: async (path: string, base: string) => files.has(key(path, base)),
    readFile: async (path: string, base: string) => {
      const text = files.get(key(path, base));
      if (text === undefined) throw new Error(`missing ${path}`);
      return text;
    },
    writeFile: async (path: string, base: string, text: string) => {
      files.set(key(path, base), text);
    },
    readDirectory: async (dir: string) =>
      [...files.keys()]
        .filter((k) => k.startsWith(`None:${dir}/`))
        .map((k) => ({ path: k.slice(`None:${dir}/`.length), size: files.get(k)!.length })),
    createDir: async () => {},
    copyFile: async () => {},
  } as unknown as AppService;
};

const TEMPLATE =
  '---\nCategoría: Fuente\nSubcategoría: Libro\nAutor:\nLeído: false\n---\n# Indice\n';

const withFicha = async (appService: AppService) => {
  await appService.writeFile(`${FOLDER}/Plantillas/1 - Libro.md`, 'None', TEMPLATE);
  await appService.writeFile(
    'obsidian/fichas/h1.json',
    'Settings',
    JSON.stringify({ template: '1 - Libro.md', title: 'Dune', values: { Autor: 'Frank Herbert' } }),
  );
};

describe('syncBookToVault', () => {
  it('waits for the ficha before writing anything', async () => {
    const appService = memoryAppService();
    expect(await syncBookToVault(appService, FOLDER, book, undefined, [highlight('a1')])).toBe(
      'needs-ficha',
    );
    await withFicha(appService);
    expect(await syncBookToVault(appService, FOLDER, book, undefined, [highlight('a1')])).toBe(1);
    const note = await appService.readFile(`${FOLDER}/Dune.md`, 'None', 'text');
    expect(note).toContain('Autor: "[[Frank Herbert]]"\nLeído: false\nreadest_book_id: h1');
    expect(note).toContain('# Indice\n\n- 🟡 a1 text [↗](https://example.com/a1) ^h-a1');
  });

  it('reports how many highlights it changed in the vault', async () => {
    const appService = memoryAppService();
    await withFicha(appService);

    expect(
      await syncBookToVault(appService, FOLDER, book, undefined, [
        highlight('a1'),
        highlight('a2'),
      ]),
    ).toBe(2);
    expect(
      await syncBookToVault(appService, FOLDER, book, undefined, [
        highlight('a1'),
        highlight('a2'),
      ]),
    ).toBe(0);
  });

  it('reports nothing for a book with no highlights', async () => {
    expect(await syncBookToVault(memoryAppService(), FOLDER, book, undefined, [])).toBe(0);
  });
});

describe('toVaultHighlights', () => {
  it('carries when each highlight was made', () => {
    const createdAt = new Date(2026, 10, 4, 9, 15).getTime();
    const note = {
      id: 'n1',
      type: 'annotation',
      cfi: 'epubcfi(/6/4!/4/2,/1:0,/1:5)',
      text: 'quoted',
      note: '',
      createdAt,
      updatedAt: createdAt,
    } as BookNote;
    expect(toVaultHighlights('h1', [note], () => null)[0]!.createdAt).toBe(createdAt);
  });
});
