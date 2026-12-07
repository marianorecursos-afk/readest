// App my Reader: one Markdown note per book in the Obsidian vault, in the
// format of Mariano's Zettelkasten (a Fuente note, quotes grouped by chapter).
//
// Each highlight is one list item, the quote on a single line that starts with
// the reader's stance (🟢 agree, 🟡 doubt, 🔴 disagree) and ends with a link
// back to the highlight in the app and an Obsidian block id (`^h-<noteId>`).
// Each line of the highlight's comment becomes a sub-item under it, so the
// [[topic]] links and #aspect tags sit on their own line, where the
// Buscador Contextual Pro plugin finds them.
//
// A highlight is found again by its block id wherever the user moved it. A
// block is rewritten or removed only while it still hashes to what this device
// last wrote (`written`); a block the user edited is left alone, and one the
// user deleted stays deleted. Everything outside the blocks belongs to the user
// and is never touched, the frontmatter included, once the note exists.

export interface VaultBook {
  hash: string;
  title: string;
  author: string;
  /** Reading progress in percent. Not written to the note. */
  progress: number | null;
  /** Not written to the note. */
  cover: string | null;
}

export interface VaultHighlight {
  id: string;
  text: string;
  note: string;
  color: string;
  chapter: string | null;
  url: string;
  /** When the highlight was made, in ms. */
  createdAt: number;
  deleted: boolean;
}

/** Note id → hash of the block this device last wrote for it. */
export type WrittenBlocks = Record<string, string>;

export const INDEX_HEADING = '# Indice';
const CHAPTER_PREFIX = '## ';

/** The reader's stance, from the highlight color. */
export const STANCE: Record<string, string> = {
  green: '🟢',
  yellow: '🟡',
  red: '🔴',
  blue: '🔵',
  violet: '🟣',
};

const hash = (value: string): string => {
  let result = 2166136261;
  for (let i = 0; i < value.length; i++) {
    result ^= value.charCodeAt(i);
    result = Math.imul(result, 16777619);
  }
  return (result >>> 0).toString(36);
};

export const blockId = (noteId: string) => `h-${noteId.replace(/[^A-Za-z0-9-]/g, '-')}`;

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

const chapterHeading = (chapter: string) => `${CHAPTER_PREFIX}${oneLine(chapter)}`;

/** The highlight's block: the quote item and one sub-item per comment line. */
export const renderHighlight = (highlight: VaultHighlight): string => {
  const stance = STANCE[highlight.color.toLowerCase()] ?? '';
  const url = highlight.url.replace(
    /[()\s]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
  const quote = oneLine(highlight.text);
  const lines = [`- ${stance ? `${stance} ` : ''}${quote} [↗](${url}) ^${blockId(highlight.id)}`];
  for (const raw of highlight.note.replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim().replace(/^[-*+]\s+/, '');
    if (line) lines.push(`\t- ${line}`);
  }
  return lines.join('\n');
};

export const createVaultNote = (book: VaultBook): string =>
  [
    '---',
    'Categoría: Fuente',
    'Subcategoría: Libro',
    `Autor: ${book.author ? JSON.stringify(`[[${book.author.replace(/[[\]|]/g, '')}]]`) : ''}`,
    'Edición:',
    'Conseguido: true',
    'Leído: false',
    'Fichado: false',
    'tags:',
    'Enlaces:',
    'Importancia:',
    `readest_book_id: ${book.hash}`,
    '---',
    '',
    INDEX_HEADING,
    '',
  ].join('\n');

const splitFrontmatter = (text: string): { frontmatter: string; body: string } => {
  const match = /^---\n[\s\S]*?\n---(?:\n|$)/.exec(text);
  return match
    ? { frontmatter: match[0], body: text.slice(match[0].length) }
    : { frontmatter: '', body: text };
};

interface Unit {
  /** The quote line, which carries the block id. */
  start: number;
  /** One past the last sub-item line. */
  end: number;
  block: string;
}

const findUnit = (lines: string[], noteId: string): Unit | null => {
  const idText = ` ^${blockId(noteId)}`;
  const start = lines.findIndex((line) => line.trimEnd().endsWith(idText));
  if (start < 0) return null;
  let end = start + 1;
  while (end < lines.length && /^\s+\S/.test(lines[end]!)) end++;
  return { start, end, block: lines.slice(start, end).join('\n') };
};

const isHeading = (line: string | undefined) => !!line && /^#{1,6}\s/.test(line);

/** Where the section a heading opens ends: at the next heading of the same or a higher level. */
const sectionEnd = (lines: string[], heading: number) => {
  const level = /^#+/.exec(lines[heading]!)![0].length;
  for (let i = heading + 1; i < lines.length; i++) {
    const m = /^(#{1,6})\s/.exec(lines[i]!);
    if (m && m[1]!.length <= level) return i;
  }
  return lines.length;
};

export const mergeVaultNote = (
  existing: string,
  _book: VaultBook,
  highlights: VaultHighlight[],
  previous: WrittenBlocks,
): { text: string; written: WrittenBlocks; changed: number } => {
  const normalized = existing.replace(/\r\n?/g, '\n');
  const { frontmatter, body } = splitFrontmatter(normalized);
  const lines = body.replace(/\s+$/, '').split('\n');
  const written: WrittenBlocks = { ...previous };
  let changed = 0;
  const untouched = (noteId: string, unit: Unit) => written[noteId] === hash(unit.block);

  for (const highlight of highlights) {
    if (!highlight.deleted) continue;
    const unit = findUnit(lines, highlight.id);
    if (unit && untouched(highlight.id, unit)) {
      lines.splice(unit.start, unit.end - unit.start);
      changed++;
    }
    delete written[highlight.id];
  }

  const active = highlights.filter((highlight) => !highlight.deleted);
  const starts = active.map((h) => findUnit(lines, h.id)?.start ?? Infinity);
  const index = lines.findIndex((line) => line.trim() === INDEX_HEADING);
  let cursor = Math.min(...starts);
  if (cursor === Infinity) cursor = index >= 0 ? sectionEnd(lines, index) : lines.length;
  let cursorChapter: string | null | undefined = undefined;

  for (const highlight of active) {
    const unit = findUnit(lines, highlight.id);
    const rendered = renderHighlight(highlight);
    if (unit) {
      if (unit.block === rendered) {
        written[highlight.id] = hash(rendered);
        cursor = unit.end;
      } else if (untouched(highlight.id, unit)) {
        const replacement = rendered.split('\n');
        lines.splice(unit.start, unit.end - unit.start, ...replacement);
        written[highlight.id] = hash(rendered);
        cursor = unit.start + replacement.length;
        changed++;
      } else {
        cursor = unit.end;
      }
      cursorChapter = highlight.chapter;
      continue;
    }
    // A block this device wrote and can no longer find was deleted by the user.
    if (written[highlight.id]) continue;

    const insert = rendered.split('\n');
    if (highlight.chapter && highlight.chapter !== cursorChapter) {
      const heading = chapterHeading(highlight.chapter);
      const at = lines.findIndex((line) => line.trim() === heading);
      if (at >= 0) {
        // Its chapter already has a heading: go inside that section if we're not.
        const end = sectionEnd(lines, at);
        if (cursor <= at || cursor > end) {
          cursor = at + 1;
          while (cursor < end && !lines[cursor]!.trim()) cursor++;
        }
      } else {
        // A new chapter: its heading goes before any heading we stand right under.
        let back = cursor;
        while (back > 0 && !lines[back - 1]!.trim()) back--;
        if (back > 0 && isHeading(lines[back - 1]) && lines[back - 1]!.trim() !== INDEX_HEADING) {
          cursor = back - 1;
        }
        insert.unshift(heading, '');
        if (cursor > 0 && lines[cursor - 1]!.trim()) insert.unshift('');
        if (cursor < lines.length && isHeading(lines[cursor])) insert.push('');
      }
    }
    if (cursor > 0 && isHeading(lines[cursor - 1]) && insert[0] !== '') insert.unshift('');
    if (cursor < lines.length && isHeading(lines[cursor]) && insert.at(-1) !== '') insert.push('');
    lines.splice(cursor, 0, ...insert);
    cursor += insert.length;
    if (lines[cursor - 1] === '') cursor--;
    cursorChapter = highlight.chapter;
    written[highlight.id] = hash(rendered);
    changed++;
  }

  return { text: `${frontmatter}${lines.join('\n').replace(/\s+$/, '')}\n`, written, changed };
};
