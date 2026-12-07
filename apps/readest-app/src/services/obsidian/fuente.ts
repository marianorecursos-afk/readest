// App my Reader: the "ficha" of a source. Before a book's highlights reach the
// vault, the reader fills in the source's properties in a form built from his
// own templates (`1 - *.md` with `Categoría: Fuente`). The note is created from
// the chosen template; later the app changes a property only when it is
// corrected in the ficha, never what was edited in Obsidian.

export type FieldValue = string | boolean | string[];

export interface FichaField {
  key: string;
  /** link = one [[note]]; links = a list of [[notes]]; list = plain list. */
  kind: 'text' | 'bool' | 'link' | 'links' | 'list' | 'tags';
  value: FieldValue;
}

export interface FuenteTemplate {
  /** File name, e.g. `1 - Libro.md`. */
  file: string;
  /** Shown name, e.g. `Libro`. */
  name: string;
  /** The template's frontmatter, in order (Categoría and Subcategoría included). */
  fields: FichaField[];
  body: string;
}

export interface Ficha {
  /** Template file the source was filed with. */
  template: string;
  /** The note's file name, without `.md`. */
  title: string;
  values: Record<string, FieldValue>;
  /** What the note was last written with: a property changes only when the ficha changes it. */
  applied?: Record<string, FieldValue>;
}

/** Keys the form never shows: they come with the template. */
export const FIXED_KEYS = ['Categoría', 'Subcategoría'];

const TEMPLATER = /<%[\s\S]*?%>/g;

const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2');

const splitFrontmatter = (text: string) => {
  const match = /^---\n([\s\S]*?)\n?---(?:\n|$)/.exec(text);
  return match
    ? { frontmatter: match[1]!, body: text.slice(match[0].length) }
    : { frontmatter: '', body: text };
};

/** The frontmatter as ordered key → raw value or list. */
const parseYaml = (frontmatter: string): { key: string; value: string | string[] }[] => {
  const out: { key: string; value: string | string[] }[] = [];
  for (const line of frontmatter.split('\n')) {
    const item = /^\s+-\s*(.*)$/.exec(line);
    if (item && out.length) {
      const last = out.at(-1)!;
      if (!Array.isArray(last.value)) last.value = last.value.trim() ? [last.value] : [];
      const v = unquote(item[1]!);
      if (v) last.value.push(v);
      continue;
    }
    const kv = /^([^\s:#][^:]*):[ \t]*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = kv[2]!.trim();
    if (raw.startsWith('[') && !raw.startsWith('[[')) {
      out.push({
        key: kv[1]!.trim(),
        value: raw
          .replace(/^\[|\]$/g, '')
          .split(',')
          .map(unquote)
          .filter(Boolean),
      });
    } else {
      out.push({ key: kv[1]!.trim(), value: unquote(raw) });
    }
  }
  return out;
};

const fieldOf = (key: string, raw: string | string[]): FichaField => {
  const clean = (v: string) => v.replace(TEMPLATER, '').trim();
  if (/^tags?$/i.test(key)) {
    const list = Array.isArray(raw) ? raw : raw ? raw.split(/[,\s]+/) : [];
    return {
      key,
      kind: 'tags',
      value: list
        .map(clean)
        .map((t) => t.replace(/^#/, ''))
        .filter(Boolean),
    };
  }
  if (Array.isArray(raw)) {
    const list = raw.map(clean).filter(Boolean);
    const linky = /^enlaces?$/i.test(key) || list.some((v) => /^\[\[.*\]\]$/.test(v));
    return { key, kind: linky ? 'links' : 'list', value: list.map(stripLink) };
  }
  const value = clean(raw);
  if (/^(true|false)$/i.test(value)) return { key, kind: 'bool', value: /^true$/i.test(value) };
  if (/^enlaces?$/i.test(key))
    return { key, kind: 'links', value: value ? [stripLink(value)] : [] };
  if (/^autor(es)?$/i.test(key) || /^\[\[.*\]\]$/.test(value)) {
    return { key, kind: 'link', value: stripLink(value) };
  }
  return { key, kind: 'text', value };
};

export const stripLink = (value: string) => value.replace(/^\[\[|\]\]$/g, '').trim();

export const parseTemplate = (file: string, text: string): FuenteTemplate | null => {
  const { frontmatter, body } = splitFrontmatter(text.replace(/\r\n?/g, '\n'));
  const fields = parseYaml(frontmatter).map(({ key, value }) => fieldOf(key, value));
  const category = fields.find((f) => /^categor[ií]a$/i.test(f.key));
  if (!category || stripLink(String(category.value)).toLowerCase() !== 'fuente') return null;
  return {
    file,
    name: file.replace(/\.md$/i, '').replace(/^\d+\s*-\s*/, ''),
    fields,
    body,
  };
};

/** A form value as a YAML property (key line plus list lines). */
export const renderProperty = (field: FichaField, value: FieldValue): string[] => {
  const q = (v: string) =>
    /^[\w\sáéíóúüñÁÉÍÓÚÜÑ.,'-]*$/.test(v) && !/^\s|\s$/.test(v) ? v : JSON.stringify(v);
  switch (field.kind) {
    case 'bool':
      return [`${field.key}: ${value === true ? 'true' : 'false'}`];
    case 'link': {
      const v = String(value).trim();
      return [v ? `${field.key}: ${JSON.stringify(`[[${stripLink(v)}]]`)}` : `${field.key}:`];
    }
    case 'links':
    case 'list':
    case 'tags': {
      const list = (Array.isArray(value) ? value : String(value).split(','))
        .map((v) => v.trim())
        .filter(Boolean);
      if (!list.length) return [`${field.key}:`];
      const item = (v: string) =>
        field.kind === 'links'
          ? JSON.stringify(`[[${stripLink(v)}]]`)
          : field.kind === 'tags'
            ? v.replace(/^#/, '')
            : q(v);
      return [`${field.key}:`, ...list.map((v) => `  - ${item(v)}`)];
    }
    default: {
      const v = String(value ?? '').trim();
      return [v ? `${field.key}: ${q(v)}` : `${field.key}:`];
    }
  }
};

const valueFor = (field: FichaField, ficha: Ficha) =>
  FIXED_KEYS.includes(field.key) || !(field.key in ficha.values)
    ? field.value
    : ficha.values[field.key]!;

/** A new note for the source, from its template and ficha. */
export const renderFuenteNote = (
  template: FuenteTemplate,
  ficha: Ficha,
  bookHash: string,
): string => {
  const lines = ['---'];
  for (const field of template.fields) lines.push(...renderProperty(field, valueFor(field, ficha)));
  lines.push(`readest_book_id: ${bookHash}`, '---');
  let body = template.body
    .replace(/<%[-_]?\s*tp\.file\.title\s*[-_]?%>/g, ficha.title)
    .replace(TEMPLATER, '')
    .replace(/^\n+/, '')
    .replace(/\s+$/, '');
  if (!/^# Indice\s*$/m.test(body)) body = body ? `${body}\n\n# Indice` : '# Indice';
  return `${lines.join('\n')}\n\n${body}\n`;
};

const same = (a: FieldValue | undefined, b: FieldValue | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/**
 * Writes into an existing note only the properties the ficha changed since it
 * was last applied. Everything else in the note stays as the user left it.
 */
export const applyFichaChanges = (
  text: string,
  template: FuenteTemplate,
  ficha: Ficha,
): { text: string; changed: string[] } => {
  const normalized = text.replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---(?:\n|$)/.exec(normalized);
  if (!match) return { text, changed: [] };
  let lines = match[1]!.split('\n');
  const changed: string[] = [];
  for (const field of template.fields) {
    if (FIXED_KEYS.includes(field.key) || !(field.key in ficha.values)) continue;
    const value = ficha.values[field.key]!;
    if (same(value, ficha.applied?.[field.key])) continue;
    const rendered = renderProperty(field, value);
    const at = lines.findIndex((l) => l.startsWith(`${field.key}:`));
    if (at < 0) {
      const anchor = lines.findIndex((l) => l.startsWith('readest_book_id:'));
      lines.splice(anchor >= 0 ? anchor : lines.length, 0, ...rendered);
    } else {
      let end = at + 1;
      while (end < lines.length && /^\s+-/.test(lines[end]!)) end++;
      lines = [...lines.slice(0, at), ...rendered, ...lines.slice(end)];
    }
    changed.push(field.key);
  }
  if (!changed.length) return { text, changed };
  return {
    text: `---\n${lines.join('\n')}\n---\n${normalized.slice(match[0].length)}`,
    changed,
  };
};

/** What the EPUB suggests for the form, shown in grey until accepted. */
export const suggestFromBook = (
  template: FuenteTemplate,
  book: { title: string; author: string },
): Record<string, FieldValue> => {
  const out: Record<string, FieldValue> = {};
  for (const field of template.fields) {
    if (/^autor(es)?$/i.test(field.key) && book.author) {
      out[field.key] =
        field.kind === 'links' || field.kind === 'list' ? [book.author] : book.author;
    }
  }
  return out;
};
