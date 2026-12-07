import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import VersionHistory from '../VersionHistory';
import { computeTextMetrics } from '../../../lib/textMetrics';
import type { DraftSnapshot } from '../../../lib/draftStore';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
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

const makeSnapshots = (bodies: string[], prefix = 'snap'): DraftSnapshot[] =>
  bodies.map((body, i) => ({ id: `${prefix}_${i}`, body, ts: 1700000000000 + i * 1000 }));

const renderHistory = (isOpen: boolean, items: DraftSnapshot[]) => {
  act(() => {
    root.render(
      <VersionHistory
        isOpen={isOpen}
        onClose={() => {}}
        snapshots={items}
        currentBody=""
        onRestore={() => {}}
      />
    );
  });
};

const renderedWordCounts = () =>
  Array.from(host.querySelectorAll('.history-meta'))
    .map((p) => /^([\d,]+) words?\b/.exec(p.textContent ?? ''))
    .map((match) => Number(match?.[1]?.replaceAll(',', '')));

// The list shows snapshots newest first.
const editorWordCounts = (items: DraftSnapshot[]) =>
  [...items].reverse().map((snapshot) => computeTextMetrics(snapshot.body).words);

it('shows current word counts after reopening with changed snapshots', () => {
  const items = makeSnapshots(['alpha beta']);
  renderHistory(true, items);
  expect(renderedWordCounts()).toEqual([2]);

  renderHistory(false, items);
  const updated = makeSnapshots(['alpha beta', '', 'alpha beta gamma']);
  renderHistory(false, updated);
  renderHistory(true, updated);
  expect(renderedWordCounts()).toEqual(editorWordCounts(updated));
  expect(renderedWordCounts()).toEqual([3, 0, 2]);
});
