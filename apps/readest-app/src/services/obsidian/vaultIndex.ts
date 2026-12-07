// App my Reader: an index of the Obsidian vault, for suggesting [[notes]] and
// #tags while the reader writes a highlight's comment.
//
// The index keeps, for every note, its name, folder, aliases and tags, and
// counts how often each tag is used. It is updated incrementally: a file whose
// size is unchanged since the last scan is not read again.

export interface IndexedNote {
  /** File name without `.md`: what a [[link]] uses. */
  name: string;
  /** Folder inside the vault, '' at the root. */
  folder: string;
  aliases: string[];
  tags: string[];
  /** Frontmatter `Categoría`, if any (Fuente, Autor, Tema...). */
  category: string;
}

export interface VaultIndex {
  /** Vault-relative path → its note and the size it had when read. */
  files: Record<string, { size: number; note: IndexedNote }>;
}

export interface Suggestion {
  kind: 'note' | 'tag';
  /** What gets inserted: the note name, or the tag without `#`. */
  value: string;
  /** Shown beside it: the folder, or the alias that matched. */
  detail: string;
  /** How many notes use the tag. */
  count: number;
}

const SKIPPED_DIRS = ['.obsidian', '.trash', 'Anexos'];

/** Lowercase, without accents: búsqueda == BUSQUEDA. */
export const fold = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const isIndexedPath = (path: string) => {
  const parts = path.replace(/\\/g, '/').split('/');
  return path.toLowerCase().endsWith('.md') && !parts.some((part) => SKIPPED_DIRS.includes(part));
};

const unquote = (value: string) =>
  value
    .trim()
    .replace(/^(["'])(.*)\1$/, '$2')
    .trim();

/** A YAML value that is a list, inline (`[a, b]`) or in `- item` lines. */
const yamlList = (frontmatter: string, key: string): string[] => {
  const re = new RegExp(`^${key}:[ \\t]*(.*)$`, 'mi');
  const match = re.exec(frontmatter);
  if (!match) return [];
  const inline = match[1]!.trim();
  if (inline.startsWith('[')) {
    return inline
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map(unquote)
      .filter(Boolean);
  }
  if (inline)
    return inline
      .split(/[,\s]+/)
      .map(unquote)
      .filter(Boolean);
  const items: string[] = [];
  const after = frontmatter.slice(match.index + match[0].length).split('\n');
  for (const line of after.slice(1)) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (!item) {
      if (line.trim()) break;
      continue;
    }
    const value = unquote(item[1]!);
    if (value) items.push(value);
  }
  return items;
};

const TAG = /(?:^|[\s(,])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

export const parseNote = (path: string, text: string): IndexedNote => {
  const normalized = text.replace(/\r\n?/g, '\n');
  const parts = path.replace(/\\/g, '/').split('/');
  const name = parts.pop()!.replace(/\.md$/i, '');
  const fm = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  const frontmatter = fm ? fm[1]! : '';
  const body = fm ? normalized.slice(fm[0].length) : normalized;
  const tags = new Set<string>();
  for (const tag of [...yamlList(frontmatter, 'tags'), ...yamlList(frontmatter, 'tag')]) {
    tags.add(tag.replace(/^#/, ''));
  }
  // Inline tags, outside code.
  const prose = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  for (const match of prose.matchAll(TAG)) tags.add(match[1]!.replace(/\/+$/, ''));
  const category = /^Categor[ií]a:[ \t]*(.*)$/im.exec(frontmatter)?.[1] ?? '';
  return {
    name,
    folder: parts.join('/'),
    aliases: [...yamlList(frontmatter, 'aliases'), ...yamlList(frontmatter, 'alias')],
    tags: [...tags].filter(Boolean),
    category: unquote(category).replace(/^\[\[|\]\]$/g, ''),
  };
};

export interface VaultReader {
  list(): Promise<{ path: string; size: number }[]>;
  read(path: string): Promise<string>;
}

/** Brings the index up to date with the vault, reading only new or changed files. */
export const updateIndex = async (index: VaultIndex, reader: VaultReader): Promise<VaultIndex> => {
  const files: VaultIndex['files'] = {};
  for (const { path, size } of await reader.list()) {
    const key = path.replace(/\\/g, '/');
    if (!isIndexedPath(key)) continue;
    const known = index.files[key];
    if (known && known.size === size) {
      files[key] = known;
      continue;
    }
    try {
      files[key] = { size, note: parseNote(key, await reader.read(path)) };
    } catch (error) {
      console.warn('Vault index: could not read', path, error);
    }
  }
  return { files };
};

/** 0 = starts with the query, 1 = a word starts with it, 2 = contains it, -1 = no match. */
const rank = (candidate: string, query: string) => {
  const folded = fold(candidate);
  if (folded.startsWith(query)) return 0;
  if (new RegExp(`[\\s/_-]${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(folded)) return 1;
  return folded.includes(query) ? 2 : -1;
};

export const suggestNotes = (index: VaultIndex, query: string, limit = 8): Suggestion[] => {
  const q = fold(query.trim());
  const scored: { s: Suggestion; score: number }[] = [];
  const seen = new Set<string>();
  for (const { note } of Object.values(index.files)) {
    if (seen.has(note.name)) continue;
    let best = rank(note.name, q);
    let alias = '';
    for (const a of note.aliases) {
      const r = rank(a, q);
      if (r >= 0 && (best < 0 || r < best)) {
        best = r;
        alias = a;
      }
    }
    if (best < 0) continue;
    seen.add(note.name);
    scored.push({
      s: {
        kind: 'note',
        value: note.name,
        detail: alias ? `${alias} · ${note.folder}` : note.folder,
        count: 0,
      },
      score: best * 1000 + note.name.length,
    });
  }
  return scored
    .sort((a, b) => a.score - b.score || a.s.value.localeCompare(b.s.value))
    .slice(0, limit)
    .map(({ s }) => s);
};

export const tagCounts = (index: VaultIndex): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const { note } of Object.values(index.files)) {
    for (const tag of note.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return counts;
};

export const suggestTags = (index: VaultIndex, query: string, limit = 8): Suggestion[] => {
  const q = fold(query.trim());
  const scored: { s: Suggestion; score: number }[] = [];
  for (const [tag, count] of tagCounts(index)) {
    const r = rank(tag, q);
    if (r < 0) continue;
    scored.push({ s: { kind: 'tag', value: tag, detail: '', count }, score: r });
  }
  return scored
    .sort(
      (a, b) => a.score - b.score || b.s.count - a.s.count || a.s.value.localeCompare(b.s.value),
    )
    .slice(0, limit)
    .map(({ s }) => s);
};

/** Notes of one category (e.g. Autor), for the Fuente form. */
export const notesOfCategory = (index: VaultIndex, category: string): IndexedNote[] =>
  Object.values(index.files)
    .map(({ note }) => note)
    .filter((note) => fold(note.category) === fold(category));

export interface Trigger {
  kind: 'note' | 'tag';
  /** Where the query starts (after `[[` or `#`). */
  start: number;
  query: string;
}

/** Whether the caret sits in an open `[[...` or a `#tag` being typed. */
export const findTrigger = (text: string, caret: number): Trigger | null => {
  const before = text.slice(0, caret);
  const link = /\[\[([^\]\n|]*)$/.exec(before);
  if (link) return { kind: 'note', start: caret - link[1]!.length, query: link[1]! };
  const tag = /(?:^|[\s(,])#([\p{L}\p{N}_/-]*)$/u.exec(before);
  if (tag) return { kind: 'tag', start: caret - tag[1]!.length, query: tag[1]! };
  return null;
};

/** The text after picking a suggestion, and where the caret goes. */
export const applySuggestion = (
  text: string,
  caret: number,
  trigger: Trigger,
  value: string,
): { text: string; caret: number } => {
  let end = caret;
  if (trigger.kind === 'note') {
    // Replace up to an existing `]]` (or `|alias]]`) right after the caret.
    const rest = /^[^\]\n|]*/.exec(text.slice(caret))![0];
    end = caret + rest.length;
    const closed = text.slice(end).startsWith(']]') || text.slice(end).startsWith('|');
    const insert = closed ? value : `${value}]]`;
    const next = text.slice(0, trigger.start) + insert + text.slice(end);
    const after = trigger.start + value.length + (closed ? 0 : 2);
    const closeAt = next.indexOf(']]', trigger.start + value.length);
    return { text: next, caret: closed && closeAt >= 0 ? closeAt + 2 : after };
  }
  end = caret + /^[\p{L}\p{N}_/-]*/u.exec(text.slice(caret))![0].length;
  const next = `${text.slice(0, trigger.start)}${value} ${text.slice(end).replace(/^ /, '')}`;
  return { text: next, caret: trigger.start + value.length + 1 };
};

/** Marks a suggestion list with what doesn't exist yet. */
export const isNewNote = (index: VaultIndex, name: string) =>
  !Object.values(index.files).some(
    ({ note }) =>
      fold(note.name) === fold(name) || note.aliases.some((a) => fold(a) === fold(name)),
  );
