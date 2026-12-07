import { describe, expect, it } from 'vitest';
import { autoPair } from '@/utils/autoPairs';

const at = (value: string, start: number, end = start) => ({ value, start, end });

describe('autoPair', () => {
  it('closes what it opens, and [[ becomes [[]]', () => {
    expect(autoPair(at('', 0), '[')).toEqual(at('[]', 1));
    expect(autoPair(at('[]', 1), '[')).toEqual(at('[[]]', 2));
    expect(autoPair(at('x ', 2), '«')).toEqual(at('x «»', 3));
  });
  it('types over a closer, deletes an empty pair, wraps a selection', () => {
    expect(autoPair(at('[[a]]', 3), ']')).toEqual(at('[[a]]', 4));
    expect(autoPair(at('()', 1), 'Backspace')).toEqual(at('', 0));
    expect(autoPair(at('a b', 2, 3), '(')).toEqual(at('a (b)', 3, 4));
  });
  it('leaves other keys and quotes inside words alone', () => {
    expect(autoPair(at('a', 1), 'b')).toBeNull();
    expect(autoPair(at('a', 1), '"')).toBeNull();
    expect(autoPair(at('a ', 2), '"')).toEqual(at('a ""', 3));
  });
});

import { inferKey } from '@/utils/autoPairs';
describe('inferKey', () => {
  it('tells a typed character, a typed-over selection and a backspace', () => {
    expect(inferKey(at('ab', 1), at('a[b', 2))).toBe('[');
    expect(inferKey(at('a xy b', 2, 4), at('a ( b', 3))).toBe('(');
    expect(inferKey(at('a()', 2), at('a)', 1))).toBe('Backspace');
    expect(inferKey(at('ab', 2), at('abcd', 4))).toBeNull();
  });
});
