import { describe, expect, it } from 'vitest';
import { Written, withWritten, withWrittenApprovals, type ApprovalWrite } from './written';

interface Item {
  id: string;
  revision: number;
  title: string;
}

describe('withWritten', () => {
  it('keeps an edit when the read is one revision behind', () => {
    const written = new Written<Item>();
    written.set('a', { id: 'a', revision: 2, title: 'new' });
    expect(withWritten([{ id: 'a', revision: 1, title: 'old' }], written, () => true)).toEqual([{ id: 'a', revision: 2, title: 'new' }]);
  });

  it('trusts the read once it shows the write, and from then on', () => {
    const written = new Written<Item>();
    written.set('a', { id: 'a', revision: 2, title: 'mine' });
    expect(withWritten([{ id: 'a', revision: 2, title: 'chain' }], written, () => true)[0]!.title).toBe('chain');
    expect(withWritten([{ id: 'a', revision: 1, title: 'stale' }], written, () => true)[0]!.title).toBe('stale');
  });

  it('adds a new item the read does not have yet, only where it belongs', () => {
    const written = new Written<Item>();
    written.set('b', { id: 'b', revision: 1, title: 'created' });
    expect(withWritten([{ id: 'a', revision: 1, title: 'a' }], written, () => true).map((item) => item.id)).toEqual(['b', 'a']);
    expect(withWritten([{ id: 'a', revision: 1, title: 'a' }], written, () => false).map((item) => item.id)).toEqual(['a']);
  });

  it('hands out copies, so marking a result does not change what was written', () => {
    const written = new Written<Item>();
    written.set('a', { id: 'a', revision: 2, title: 'new' });
    withWritten([], written, () => true)[0]!.title = 'changed';
    expect(written.get('a')!.title).toBe('new');
  });

  it('forgets a write after two minutes', () => {
    let now = 0;
    const written = new Written<Item>(() => now);
    written.set('a', { id: 'a', revision: 2, title: 'new' });
    now = 121_000;
    expect(withWritten([{ id: 'a', revision: 1, title: 'old' }], written, () => true)[0]!.title).toBe('old');
    expect(written.live()).toEqual([]);
  });
});

describe('withWrittenApprovals', () => {
  type Approval = { documentId: string };
  const fresh = () => new Written<ApprovalWrite<Approval>>();

  it('adds an approval the read does not show yet', () => {
    const written = fresh();
    written.set('me:c1', { approval: { documentId: 'n' } });
    expect(withWrittenApprovals(new Map(), written, 'me').get('c1')).toEqual({ documentId: 'n' });
  });

  it('replaces the approval it superseded', () => {
    const written = fresh();
    written.set('me:c1', { approval: { documentId: 'n' } });
    expect(withWrittenApprovals(new Map([['c1', { documentId: 'old' }]]), written, 'me').get('c1')).toEqual({ documentId: 'n' });
  });

  it('hides a removed approval until the read stops showing it', () => {
    const written = fresh();
    written.set('me:c1', { removed: 'd' });
    expect(withWrittenApprovals(new Map([['c1', { documentId: 'd' }]]), written, 'me').has('c1')).toBe(false);
    expect(withWrittenApprovals(new Map(), written, 'me').has('c1')).toBe(false);
    expect(written.live()).toEqual([]);
  });

  it('does not apply one reviewer\'s writes to another reviewer\'s approvals', () => {
    const written = fresh();
    written.set('me:c1', { approval: { documentId: 'n' } });
    expect(withWrittenApprovals(new Map(), written, 'other').size).toBe(0);
  });

  it('settles once the read shows the written approval', () => {
    const written = fresh();
    written.set('me:c1', { approval: { documentId: 'n' } });
    withWrittenApprovals(new Map([['c1', { documentId: 'n' }]]), written, 'me');
    expect(written.live()).toEqual([]);
  });
});
