import type { AppService } from '@/types/system';
import { parseTemplate, type Ficha, type FuenteTemplate } from './fuente';

// App my Reader: where the vault, its templates and each book's ficha live.

const parentOf = (path: string) => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '');

/** The vault root: the nearest folder up from the notes folder that holds `.obsidian`. */
export const findVaultRoot = async (appService: AppService, folder: string) => {
  let dir = folder.replace(/[\\/]+$/, '');
  for (let i = 0; i < 8 && dir; i++) {
    if (await appService.exists(`${dir}/.obsidian`, 'None')) return dir;
    const up = parentOf(dir);
    if (!up || up === dir) break;
    dir = up;
  }
  return folder;
};

/** Numbered templates (`1 - Libro.md`) inside a `Plantillas` folder of the vault. */
const templatePaths = async (appService: AppService, root: string) =>
  (await appService.readDirectory(root, 'None', ['md']))
    .map(({ path }) => path.replace(/\\/g, '/'))
    .filter((path) => /(^|\/)Plantillas\//i.test(path) && /(^|\/)1\s*-\s*[^/]+\.md$/i.test(path))
    .filter((path) => !/(^|\/)\.(obsidian|trash)\//.test(path));

export const loadTemplates = async (
  appService: AppService,
  folder: string,
): Promise<FuenteTemplate[]> => {
  const root = await findVaultRoot(appService, folder);
  const out: FuenteTemplate[] = [];
  for (const path of await templatePaths(appService, root)) {
    try {
      const text = (await appService.readFile(`${root}/${path}`, 'None', 'text')) as string;
      const template = parseTemplate(path.split('/').pop()!, text);
      if (template) out.push(template);
    } catch (error) {
      console.warn('Ficha: could not read template', path, error);
    }
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
};

/** The raw text of `1 - Autor.md`, for creating an author's note. */
export const loadAuthorTemplate = async (appService: AppService, folder: string) => {
  const root = await findVaultRoot(appService, folder);
  const path = (await templatePaths(appService, root)).find((p) => /1\s*-\s*Autor\.md$/i.test(p));
  if (!path) return null;
  return (await appService.readFile(`${root}/${path}`, 'None', 'text')) as string;
};

/** Creates an author's note from the template, next to the other author notes. */
export const createAuthorNote = async (
  appService: AppService,
  folder: string,
  name: string,
  authorFolder: string,
) => {
  const template = (await loadAuthorTemplate(appService, folder)) ?? '---\nCategoría: Autor\n---\n';
  const root = await findVaultRoot(appService, folder);
  const dir = authorFolder ? `${root}/${authorFolder}` : root;
  const file = `${dir}/${name.replace(/[\\/:*?"<>|[\]#^]/g, '').trim()}.md`;
  if (await appService.exists(file, 'None')) return;
  const text = template
    .replace(/<%[-_]?\s*tp\.file\.title\s*[-_]?%>/g, name)
    .replace(/<%[\s\S]*?%>/g, '');
  await appService.createDir(dir, 'None');
  await appService.writeFile(file, 'None', text);
};

const fichaPath = (bookHash: string) => `obsidian/fichas/${bookHash}.json`;

export const readFicha = async (
  appService: AppService,
  bookHash: string,
): Promise<Ficha | null> => {
  try {
    return JSON.parse(
      (await appService.readFile(fichaPath(bookHash), 'Settings', 'text')) as string,
    );
  } catch {
    return null;
  }
};

export const writeFicha = async (appService: AppService, bookHash: string, ficha: Ficha) => {
  await appService.createDir('obsidian/fichas', 'Settings');
  await appService.writeFile(fichaPath(bookHash), 'Settings', JSON.stringify(ficha));
};
