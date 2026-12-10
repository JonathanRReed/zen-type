import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { diffLines } from 'diff';
import VersionHistory from '../VersionHistory';
import type { DraftSnapshot } from '../../../lib/draftStore';

// Spy on the real implementation so call counts also verify the rendered diffs.
vi.mock('diff', { spy: true });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const snapshots: [DraftSnapshot, DraftSnapshot] = [
  { id: 'snap_1', body: 'Line 1\nLine 2', ts: 1700000000000 },
  { id: 'snap_2', body: 'Line 1\nLine 2\nLine 3', ts: 1700000100000 },
];

const updatedSnapshots: [DraftSnapshot, DraftSnapshot, DraftSnapshot] = [
  ...snapshots,
  { id: 'snap_3', body: 'Line 1\nLine 2\nLine 3\nLine 4\nLine 5', ts: 1700000200000 },
];

const renderHistory = (isOpen: boolean, items: DraftSnapshot[] = snapshots) => {
  act(() => {
    root.render(
      <VersionHistory
        isOpen={isOpen}
        onClose={() => {}}
        snapshots={items}
        onRestore={() => {}}
      />
    );
  });
};

it('recomputes adjacent diffs and displays new snapshots while open', () => {
  renderHistory(true);
  expect(diffLines).toHaveBeenCalledTimes(1);

  renderHistory(true, updatedSnapshots);
  expect(diffLines).toHaveBeenCalledTimes(3);
  expect(diffLines).toHaveBeenNthCalledWith(2, snapshots[1].body, updatedSnapshots[2].body, { ignoreNewlineAtEof: true });
  expect(diffLines).toHaveBeenNthCalledWith(3, snapshots[0].body, snapshots[1].body, { ignoreNewlineAtEof: true });
  expect(host.textContent).toContain('Line 5');
  expect(Array.from(host.querySelectorAll('button')).filter(button => button.textContent === 'Restore')).toHaveLength(3);
  expect(updatedSnapshots.map(snapshot => snapshot.id)).toEqual(['snap_1', 'snap_2', 'snap_3']);
});

it('renders nothing when closed', () => {
  act(() => {
    root.render(
      <VersionHistory
        isOpen={false}
        onClose={() => {}}
        snapshots={snapshots}
        onRestore={() => {}}
      />
    );
  });
  expect(host.children.length).toBe(0);
});

it('keeps history open on a failed restore and closes it after a retry succeeds', async () => {
  const onRestore = vi.fn<(id: string) => Promise<void>>();
  let fail: (error: Error) => void = () => {};
  onRestore.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
  onRestore.mockResolvedValueOnce();
  const onClose = vi.fn();
  act(() => {
    root.render(<VersionHistory isOpen onClose={onClose} snapshots={snapshots} onRestore={onRestore} />);
  });
  const button = Array.from(host.querySelectorAll('button')).find(item => item.textContent === 'Restore')!;
  act(() => button.click());
  expect(button.textContent).toBe('Restoring…');
  expect(button.disabled).toBe(true);
  expect(diffLines).toHaveBeenCalledTimes(1);
  await act(async () => fail(new Error('Storage unavailable')));
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Could not restore');
  expect(button.textContent).toBe('Retry');
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => button.click());
  expect(onRestore).toHaveBeenCalledWith('snap_2');
  expect(onClose).toHaveBeenCalledOnce();
});

it('counts the lines in a multi-line change, not the changed blocks', () => {
  const items = [
    { id: 'old', body: 'keep\nold one\nold two\n', ts: 1700000000000 },
    { id: 'new', body: 'keep\nnew one\nnew two\nnew three\n', ts: 1700000100000 },
  ];
  renderHistory(true, items);
  expect(host.textContent).toContain('3 lines added');
  expect(host.textContent).toContain('2 lines removed');
  expect(items.map(item => item.id)).toEqual(['old', 'new']);
});
