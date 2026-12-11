import { describe, expect, it } from 'vitest';
import { decodeSpending, encodeSpending } from './spending';

describe('spending plan', () => {
  it('round-trips items and drops empty ones', () => {
    const lines = [
      { label: 'Cat food, 45 kg', credits: 32_000_000_000n },
      { label: '  ', credits: 5n },
      { label: 'Nothing', credits: 0n },
      { label: 'Vet\tvisits\n', credits: 9_000_000_000n },
    ];
    const text = encodeSpending(lines);
    expect(text).toBe('32000000000\tCat food, 45 kg\n9000000000\tVet visits');
    expect(decodeSpending(text)).toEqual([
      { label: 'Cat food, 45 kg', credits: 32_000_000_000n },
      { label: 'Vet visits', credits: 9_000_000_000n },
    ]);
  });

  it('ignores lines that are not items', () => {
    expect(decodeSpending('hello\n12\n\tno amount\n5\tok')).toEqual([{ label: 'ok', credits: 5n }]);
    expect(decodeSpending(undefined)).toEqual([]);
  });
});
