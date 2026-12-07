import clsx from 'clsx';
import React, { useMemo, useRef, useState } from 'react';

import TextEditor, { type TextEditorRef } from '@/components/TextEditor';
import { useSettingsStore } from '@/store/settingsStore';
import { autoPair, inferKey, type EditState } from '@/utils/autoPairs';
import {
  applySuggestion,
  findTrigger,
  isNewNote,
  suggestNotes,
  suggestTags,
  type Suggestion,
  type Trigger,
} from '@/services/obsidian/vaultIndex';
import { useVaultIndex } from '../../hooks/useVaultIndex';

// App my Reader: the highlight comment editor. While typing `[[` it suggests
// notes of the vault, and after `#` its tags; it closes brackets and quotes.

type Props = Omit<React.ComponentProps<typeof TextEditor>, 'onKeyDownExtra' | 'onSelect'>;

const CommentEditor: React.FC<Props> = ({ value, onChange, className, ...rest }) => {
  const editor = useRef<TextEditorRef>(null);
  const index = useVaultIndex();
  const autoPairsOn = useSettingsStore((s) => s.settings.obsidian?.autoPairs ?? true);
  const last = useRef<EditState>({ value, start: value.length, end: value.length });
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);

  const suggestions = useMemo((): Suggestion[] => {
    if (!index || !trigger) return [];
    const found =
      trigger.kind === 'note'
        ? suggestNotes(index, trigger.query)
        : suggestTags(index, trigger.query);
    const query = trigger.query.trim();
    const exists =
      trigger.kind === 'note'
        ? !isNewNote(index, query)
        : found.some((s) => s.value.toLowerCase() === query.toLowerCase());
    if (query && !exists) {
      found.push({ kind: trigger.kind, value: query, detail: 'nuevo', count: 0 });
    }
    return found;
  }, [index, trigger]);

  const element = () => editor.current?.getElement() ?? null;

  const track = (state: EditState) => {
    last.current = state;
    const next = findTrigger(state.value, state.start);
    setTrigger(state.start === state.end ? next : null);
    setActive(0);
  };

  const setState = (state: EditState) => {
    const el = element();
    if (el) {
      el.value = state.value;
      el.setSelectionRange(state.start, state.end);
    }
    onChange(state.value);
    track(state);
  };

  const handleChange = (text: string) => {
    const el = element();
    let state: EditState = {
      value: text,
      start: el?.selectionStart ?? text.length,
      end: el?.selectionEnd ?? text.length,
    };
    const key = autoPairsOn ? inferKey(last.current, state) : null;
    const paired = key ? autoPair(last.current, key) : null;
    if (paired && el) {
      el.value = paired.value;
      el.setSelectionRange(paired.start, paired.end);
      state = paired;
    }
    onChange(state.value);
    track(state);
  };

  const pick = (suggestion: Suggestion) => {
    const el = element();
    if (!trigger || !el) return;
    const caret = el.selectionStart;
    const result = applySuggestion(el.value, caret, trigger, suggestion.value);
    setState({ value: result.text, start: result.caret, end: result.caret });
    el.focus();
    setTrigger(null);
  };

  const handleKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (!suggestions.length) return false;
    if (e.key === 'ArrowDown') {
      setActive((i) => (i + 1) % suggestions.length);
      return true;
    }
    if (e.key === 'ArrowUp') {
      setActive((i) => (i - 1 + suggestions.length) % suggestions.length);
      return true;
    }
    if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === 'Tab') {
      pick(suggestions[active]!);
      return true;
    }
    if (e.key === 'Escape') {
      setTrigger(null);
      return true;
    }
    return false;
  };

  return (
    <div className={clsx('flex min-h-0 flex-col', className)}>
      <TextEditor
        ref={editor}
        value={value}
        onChange={handleChange}
        onSelect={(start, end) => {
          if (last.current.start !== start || last.current.end !== end) {
            track({ value: element()?.value ?? last.current.value, start, end });
          }
        }}
        onKeyDownExtra={handleKey}
        className='min-h-0 flex-1 overflow-y-auto'
        {...rest}
      />
      {suggestions.length > 0 && (
        <ul
          data-testid='comment-suggestions'
          className='border-base-content/40 mt-2 max-h-48 shrink-0 overflow-y-auto border-t pt-1'
        >
          {suggestions.map((s, i) => (
            <li key={`${s.kind}-${s.value}-${i}`}>
              <button
                type='button'
                // Keep the focus (and the keyboard) in the text area.
                onPointerDown={(e) => e.preventDefault()}
                onClick={() => pick(s)}
                className={clsx(
                  'flex w-full items-baseline gap-2 px-2 py-1 text-left',
                  i === active && 'bg-base-content/10 font-semibold',
                )}
              >
                <span className='truncate'>
                  {s.kind === 'note' ? `[[${s.value}]]` : `#${s.value}`}
                </span>
                <span className='text-base-content/60 truncate text-sm'>
                  {s.kind === 'tag' && s.count ? `${s.count}` : s.detail}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

export default CommentEditor;
