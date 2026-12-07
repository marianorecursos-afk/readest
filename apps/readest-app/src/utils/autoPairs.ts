// App my Reader: closes brackets and quotes while writing a comment.
// Typing `[` twice gives `[[|]]`, which opens the note suggestions.

export const PAIRS: Record<string, string> = {
  '[': ']',
  '(': ')',
  '{': '}',
  '"': '"',
  '«': '»',
  '“': '”',
};

const CLOSERS = new Set(Object.values(PAIRS));

export interface EditState {
  value: string;
  start: number;
  end: number;
}

/**
 * What typing `key` does to the text, or null when the key should be typed as
 * usual. `key` is the key pressed: a character, or 'Backspace'.
 */
export const autoPair = ({ value, start, end }: EditState, key: string): EditState | null => {
  const prev = value[start - 1] ?? '';
  const next = value[end] ?? '';

  if (key === 'Backspace') {
    if (start !== end || !prev || PAIRS[prev] !== next) return null;
    return {
      value: value.slice(0, start - 1) + value.slice(end + 1),
      start: start - 1,
      end: start - 1,
    };
  }

  const close = PAIRS[key];
  // Type over a closer that is already there.
  if (start === end && CLOSERS.has(key) && next === key) {
    if (!close || close === key) return { value, start: start + 1, end: start + 1 };
  }
  if (!close) return null;

  if (start !== end) {
    // Wrap the selection.
    const wrapped = key + value.slice(start, end) + close;
    return {
      value: value.slice(0, start) + wrapped + value.slice(end),
      start: start + 1,
      end: end + 1,
    };
  }
  // A straight quote inside a word is an apostrophe-like mark: leave it be.
  if (key === close && /[\p{L}\p{N}]/u.test(prev)) return null;
  return {
    value: value.slice(0, start) + key + close + value.slice(end),
    start: start + 1,
    end: start + 1,
  };
};

/**
 * Which key turned `prev` into `now`: one character typed over the selection,
 * or a Backspace. Works after the fact, so it also catches what Android soft
 * keyboards type, which arrives without a usable keydown.
 */
export const inferKey = (prev: EditState, now: EditState): string | null => {
  const before = prev.value.slice(0, prev.start);
  const after = prev.value.slice(prev.end);
  if (
    now.start === now.end &&
    now.start === prev.start + 1 &&
    now.value.length === before.length + 1 + after.length
  ) {
    if (now.value.startsWith(before) && now.value.endsWith(after)) {
      const ch = now.value[prev.start]!;
      return ch;
    }
  }
  if (
    prev.start === prev.end &&
    prev.start > 0 &&
    now.start === prev.start - 1 &&
    now.value === prev.value.slice(0, prev.start - 1) + after
  ) {
    return 'Backspace';
  }
  return null;
};
