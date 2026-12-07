'use client';

import clsx from 'clsx';
import { useEffect, useMemo, useState } from 'react';

import Dialog from '@/components/Dialog';
import { useEnv } from '@/context/EnvContext';
import { useBookDataStore } from '@/store/bookDataStore';
import { useSettingsStore } from '@/store/settingsStore';
import { eventDispatcher } from '@/utils/event';
import {
  FIXED_KEYS,
  suggestFromBook,
  type Ficha,
  type FichaField,
  type FieldValue,
  type FuenteTemplate,
} from '@/services/obsidian/fuente';
import {
  createAuthorNote,
  loadTemplates,
  readFicha,
  writeFicha,
} from '@/services/obsidian/vaultFiles';
import {
  isNewNote,
  notesOfCategory,
  suggestNotes,
  suggestTags,
  type VaultIndex,
} from '@/services/obsidian/vaultIndex';
import { useVaultIndex } from '../../hooks/useVaultIndex';

// App my Reader: the ficha of the source. Nothing of the book reaches the vault
// until it is saved here. Suggestions from the EPUB show in grey; the
// subcategory (the template) is always the reader's own choice.

interface FichaDialogProps {
  bookKey: string;
  onClose: () => void;
}

const isAuthorKey = (key: string) => /^autor(es)?$/i.test(key);

const asText = (field: FichaField, value: FieldValue | undefined): string => {
  if (value === undefined) return '';
  if (Array.isArray(value)) return value.join(', ');
  return field.kind === 'bool' ? '' : String(value);
};

const fromText = (field: FichaField, text: string): FieldValue => {
  if (field.kind === 'links' || field.kind === 'list' || field.kind === 'tags') {
    return text
      .split(',')
      .map((v) => v.trim().replace(field.kind === 'tags' ? /^#/ : /^$/, ''))
      .filter(Boolean);
  }
  return text;
};

/** A text field that suggests notes or tags for its last comma-separated item. */
const SuggestInput = ({
  value,
  placeholder,
  onChange,
  suggest,
}: {
  value: string;
  placeholder?: string;
  onChange: (value: string) => void;
  suggest?: (query: string) => { value: string; detail: string }[];
}) => {
  const [focused, setFocused] = useState(false);
  const parts = value.split(',');
  const query = parts.at(-1)!.trim();
  const options = focused && suggest && query ? suggest(query).slice(0, 6) : [];
  const pick = (v: string) => {
    parts[parts.length - 1] = parts.length > 1 ? ` ${v}` : v;
    onChange(parts.join(','));
  };
  return (
    <div className='relative'>
      <input
        className='input input-bordered placeholder:text-base-content/40 w-full'
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
      {options.length > 0 && (
        <ul className='bg-base-100 border-base-content/30 absolute z-10 mt-1 w-full border'>
          {options.map((o) => (
            <li key={o.value}>
              <button
                type='button'
                className='flex w-full gap-2 px-3 py-2 text-left'
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => pick(o.value)}
              >
                <span className='truncate'>{o.value}</span>
                <span className='text-base-content/60 truncate text-sm'>{o.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

const FichaDialog = ({ bookKey, onClose }: FichaDialogProps) => {
  const { envConfig } = useEnv();
  const folder = useSettingsStore((s) => s.settings.obsidian?.folder ?? '');
  const book = useBookDataStore((s) => s.getBookData(bookKey)?.book);
  const index = useVaultIndex();

  const [templates, setTemplates] = useState<FuenteTemplate[] | null>(null);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [templateFile, setTemplateFile] = useState('');
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [createAuthor, setCreateAuthor] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!book || !folder) return;
    (async () => {
      try {
        const appService = await envConfig.getAppService();
        const [list, saved] = await Promise.all([
          loadTemplates(appService, folder),
          readFicha(appService, book.hash),
        ]);
        setTemplates(list);
        if (saved) {
          const template = list.find((t) => t.file === saved.template);
          setFicha(saved);
          setTemplateFile(saved.template);
          setTitle(saved.title);
          if (template) setValues(toForm(template, saved.values));
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setTemplates([]);
      }
    })();
  }, [book, envConfig, folder]);

  const template = templates?.find((t) => t.file === templateFile);
  const fields = template?.fields.filter((f) => !FIXED_KEYS.includes(f.key)) ?? [];
  const suggested = useMemo(
    () => (template && book ? suggestFromBook(template, book) : {}),
    [template, book],
  );

  const toForm = (t: FuenteTemplate, saved: Record<string, FieldValue>) => {
    const form: Record<string, string | boolean> = {};
    for (const field of t.fields) {
      const v = saved[field.key] ?? field.value;
      form[field.key] = field.kind === 'bool' ? v === true : asText(field, v);
    }
    return form;
  };

  const chooseTemplate = (t: FuenteTemplate) => {
    setTemplateFile(t.file);
    setValues((prev) => ({ ...toForm(t, {}), ...prev }));
  };

  const acceptSuggestions = () => {
    if (!title && book) setTitle(book.title);
    setValues((prev) => {
      const next = { ...prev };
      for (const field of fields) {
        const s = suggested[field.key];
        if (s !== undefined && !next[field.key]) next[field.key] = asText(field, s);
      }
      return next;
    });
  };

  const authorField = fields.find((f) => isAuthorKey(f.key));
  const authorName = authorField ? String(values[authorField.key] ?? '').trim() : '';
  const authorIsNew = !!(index && authorName && isNewNote(index, authorName));

  const suggesterFor = (field: FichaField) => {
    if (!index) return undefined;
    if (field.kind === 'tags') {
      return (q: string) =>
        suggestTags(index, q).map((s) => ({ value: s.value, detail: `${s.count}` }));
    }
    if (isAuthorKey(field.key)) return (q: string) => authorSuggestions(index, q);
    if (field.kind === 'link' || field.kind === 'links')
      return (q: string) => suggestNotes(index, q);
    return undefined;
  };

  const save = async () => {
    if (!book || !template) return;
    const name = title.trim();
    if (!name) {
      setError('Falta el título de la nota.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const appService = await envConfig.getAppService();
      const out: Record<string, FieldValue> = {};
      for (const field of fields) {
        const v = values[field.key];
        out[field.key] = field.kind === 'bool' ? v === true : fromText(field, String(v ?? ''));
      }
      const next: Ficha = {
        template: template.file,
        title: name,
        values: out,
        applied: ficha?.applied,
      };
      await writeFicha(appService, book.hash, next);
      if (authorIsNew && createAuthor && index) {
        await createAuthorNote(appService, folder, authorName, authorFolder(index));
      }
      eventDispatcher.dispatch('obsidian-push-all', { bookKey });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      id='ficha-fuente-dialog'
      isOpen
      dismissible={!busy}
      title='Ficha de la fuente'
      onClose={onClose}
      boxClassName='sm:h-[85%] sm:min-w-[560px] sm:max-w-[680px]'
      contentClassName='px-6! sm:px-8!'
      useOverlayScroll
    >
      <div className='flex flex-col gap-4 pb-6 pt-2'>
        <p className='text-base-content/70 text-sm'>
          Los subrayados de este libro llegan a Obsidian después de guardar la ficha. Lo que sugiere
          el libro aparece en gris.
        </p>

        {templates === null && <p>Leyendo plantillas…</p>}
        {templates?.length === 0 && (
          <p className='text-error'>
            No encontré plantillas de Fuente (archivos “1 - ….md” con Categoría: Fuente en una
            carpeta Plantillas de la bóveda).
          </p>
        )}

        {!!templates?.length && (
          <div>
            <div className='mb-2 font-semibold'>Subcategoría</div>
            <div className='flex flex-wrap gap-2'>
              {templates.map((t) => (
                <button
                  key={t.file}
                  type='button'
                  onClick={() => chooseTemplate(t)}
                  className={clsx(
                    'btn btn-sm',
                    t.file === templateFile ? 'btn-neutral' : 'btn-outline',
                  )}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {template && (
          <>
            <label className='flex flex-col gap-1'>
              <span className='font-semibold'>Título de la nota</span>
              <input
                className='input input-bordered placeholder:text-base-content/40'
                value={title}
                placeholder={book?.title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>

            {fields.map((field) => {
              const s = suggested[field.key];
              if (field.kind === 'bool') {
                return (
                  <label key={field.key} className='flex items-center gap-3'>
                    <input
                      type='checkbox'
                      className='checkbox'
                      checked={values[field.key] === true}
                      onChange={(e) => setValues({ ...values, [field.key]: e.target.checked })}
                    />
                    <span>{field.key}</span>
                  </label>
                );
              }
              return (
                <div key={field.key} className='flex flex-col gap-1'>
                  <span className='font-semibold'>{field.key}</span>
                  <SuggestInput
                    value={String(values[field.key] ?? '')}
                    placeholder={s !== undefined ? asText(field, s) : undefined}
                    onChange={(v) => setValues({ ...values, [field.key]: v })}
                    suggest={suggesterFor(field)}
                  />
                  {isAuthorKey(field.key) && authorIsNew && (
                    <label className='flex items-center gap-2 text-sm'>
                      <input
                        type='checkbox'
                        className='checkbox checkbox-sm'
                        checked={createAuthor}
                        onChange={(e) => setCreateAuthor(e.target.checked)}
                      />
                      <span>“{authorName}” es nuevo: crear su nota con la plantilla 1 - Autor</span>
                    </label>
                  )}
                </div>
              );
            })}

            <button
              type='button'
              className='btn btn-ghost btn-sm self-start'
              onClick={acceptSuggestions}
            >
              Usar las sugerencias en gris
            </button>
          </>
        )}

        {error && <p className='text-error text-sm'>{error}</p>}

        <div className='flex justify-end gap-3'>
          <button type='button' className='btn btn-ghost' onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button
            type='button'
            className='btn btn-neutral'
            onClick={save}
            disabled={busy || !template}
          >
            Guardar ficha
          </button>
        </div>
      </div>
    </Dialog>
  );
};

/** Author notes first, then any note. */
const authorSuggestions = (index: VaultIndex, query: string) => {
  const authors = new Set(notesOfCategory(index, 'Autor').map((n) => n.name));
  return suggestNotes(index, query, 20)
    .sort((a, b) => Number(authors.has(b.value)) - Number(authors.has(a.value)))
    .map((s) => ({ value: s.value, detail: authors.has(s.value) ? 'Autor' : s.detail }));
};

/** The folder most author notes are in. */
const authorFolder = (index: VaultIndex) => {
  const counts = new Map<string, number>();
  for (const note of notesOfCategory(index, 'Autor')) {
    counts.set(note.folder, (counts.get(note.folder) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
};

export default FichaDialog;
