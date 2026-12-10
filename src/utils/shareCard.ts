// A 1200x630 PNG of a finished quote, drawn on a canvas over a still of the
// scene on screen, in the theme's colours and the site's own typefaces. Saved
// straight from the browser; nothing is uploaded.

import { splitSource } from './quotes';
import { getSettings, THEME_NAMES } from './storage';
import { mistakesSentence } from './typingEngine';
import { activeScene } from '../lib/ambient/still';

export interface ShareCardInput {
  timeSec: number;
  wpm: number;
  accuracy: number;
  streak?: number;
  quote: string;
  author?: string;
  source?: string;
  bestWpm?: boolean;
  /** "2 wrong keys, 1 early space", or empty for a clean run. */
  mistakes?: string;
}

const WIDTH = 1200;
const HEIGHT = 630;
const MARGIN = 84;
/** Where the passage starts, under the wordmark. */
const PASSAGE_TOP = 150;
/** The hairline over the bottom row, and the row's baseline. */
export const RULE_Y = 506;
const ROW_Y = 562;
const CREDIT_HEIGHT = 56;

const SERIF = "'Newsreader', 'Iowan Old Style', Palatino, Georgia, serif";
/**
 * How much of the theme's own gradient lies over the scene, at the top, the
 * middle and the bottom. The card takes the lightest step at which the type
 * reads at least as well as on the plain card. When none does, the scene
 * would be all but hidden anyway, and the card is the plain one.
 */
const VEIL_STEPS: ReadonlyArray<readonly [number, number, number]> = [
  [0.3, 0.4, 0.55],
  [0.4, 0.5, 0.65],
  [0.5, 0.62, 0.72],
  [0.6, 0.7, 0.8],
  [0.72, 0.8, 0.88],
  [0.86, 0.9, 0.94],
];
/**
 * The veil is judged a little above today's contrast, so a check on text
 * boxes agrees with one on the glyphs themselves.
 */
const CONTRAST_MARGIN = 1.03;
/** Where the scene's frame lies on the card, in card units; drawn at one pixel per unit. */
interface Frame { x: number; y: number; w: number; h: number }
const FULL_FRAME: Frame = { x: 0, y: 0, w: WIDTH, h: HEIGHT };
/**
 * Washi's red sun is its signature. The shader stamps it at four fifths of
 * the frame's width and 0.19 of its height from the top, with an edge at
 * 0.064 of the height. This frame, wider than the card and cropped to its
 * right part, sets the whole disc in the open band between the wordmark and
 * the address, upper right of the passage as on the page, and clear of the
 * first line at every size.
 */
const WASHI_FRAME: Frame = { x: -800, y: -49, w: 2000, h: 680 };
const sunOf = (f: Frame) => ({ x: f.x + 0.8 * f.w, y: f.y + 0.19 * f.h, inner: 0.058 * f.h, outer: 0.078 * f.h });
/** Samples taken under the type when judging the veil: enough for its percentiles, few enough to stay quick. */
const CONTRAST_SAMPLES = 40_000;

const SANS = "'Hanken Grotesk', 'Avenir Next', 'Segoe UI', system-ui, sans-serif";

const cssVar = (name: string, fallback: string): string => {
  if (typeof document === 'undefined') return fallback;
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
};

/**
 * A colour at reduced opacity. Canvas does not take color-mix() everywhere,
 * and the theme colours are plain hex, so this does the arithmetic itself.
 */
function alpha(color: string, opacity: number): string {
  const hex = /^#([0-9a-f]{6})$/i.exec(color.trim())?.[1];
  if (!hex) return opacity > 0.5 ? color : 'rgba(128, 128, 128, 0.5)';
  const n = parseInt(hex, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${opacity})`;
}

const formatTime = (sec: number): string => {
  const total = Math.max(0, Math.round(sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const test = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(test).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** The largest type size at which the quote fits the space above the bottom row. */
export function fitQuote(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxHeight: number): { size: number; lines: string[] } {
  for (const size of [64, 58, 52, 46, 40, 35, 30, 26]) {
    ctx.font = `400 ${size}px ${SERIF}`;
    const lines = wrap(ctx, text, maxWidth);
    if (lines.length * size * 1.3 <= maxHeight) return { size, lines };
  }
  ctx.font = `400 24px ${SERIF}`;
  const lines = wrap(ctx, text, maxWidth);
  const max = Math.max(1, Math.floor(maxHeight / (24 * 1.3)));
  if (lines.length > max) {
    lines.length = max;
    lines[max - 1] = `${(lines[max - 1] ?? '').replace(/\s+\S*$/, '')}…`;
  }
  return { size: 24, lines };
}

function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number, caret: string): void {
  const rect = (rx: number, ry: number, w: number, h: number, r: number, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x + rx * scale, y + ry * scale, w * scale, h * scale, r * scale);
    ctx.fill();
  };
  rect(1, 5, 11, 5, 1.6, '#7a7c9c');
  rect(20, 5, 11, 5, 1.6, '#a678e6');
  rect(1, 16, 11, 5, 1.6, '#e0527f');
  rect(20, 16, 11, 5, 1.6, '#f0b24d');
  rect(15.1, 1, 1.8, 24, 0.9, caret);
}

/** The space the passage may fill, from the wordmark down to the credit. */
export function passageHeight(hasCredit: boolean): number {
  return RULE_Y - PASSAGE_TOP - (hasCredit ? CREDIT_HEIGHT : 0) - 36;
}

/**
 * The one sentence the card says about this sitting, in the result screen's
 * own words: a personal best if it was one, otherwise how the keys went.
 */
export function cardSentence(input: Pick<ShareCardInput, 'bestWpm' | 'mistakes'>): string {
  return input.bestWpm ? 'My fastest yet.' : mistakesSentence(input.mistakes ?? '');
}

/** The figures, in reading order. The day streak is the quietest of them. */
export function cardFigures(input: Pick<ShareCardInput, 'timeSec' | 'wpm' | 'accuracy' | 'streak'>): Array<{ value: string; label: string; quiet?: boolean }> {
  const figures: Array<{ value: string; label: string; quiet?: boolean }> = [
    { value: formatTime(input.timeSec), label: 'time' },
    { value: String(Math.round(input.wpm)), label: 'wpm' },
    { value: `${Math.round(input.accuracy)}%`, label: 'accuracy' },
  ];
  if (input.streak && input.streak > 1) figures.push({ value: String(input.streak), label: 'days in a row', quiet: true });
  return figures;
}

/** The least room between the sentence and the figures. */
export const ROW_GAP = 40;
const SENTENCE_SIZES = [30, 27, 24, 22] as const;

/** The figures as they will be set, and the width of the whole line. */
export function measureFigures(ctx: CanvasRenderingContext2D, input: Pick<ShareCardInput, 'timeSec' | 'wpm' | 'accuracy' | 'streak'>): { items: Figure[]; width: number } {
  const items = cardFigures(input).map(f => {
    ctx.font = f.quiet ? LABEL_FONT : VALUE_FONT;
    const valueWidth = ctx.measureText(f.value).width;
    ctx.font = LABEL_FONT;
    return { ...f, valueWidth, labelWidth: ctx.measureText(f.label).width };
  });
  return { items, width: items.reduce((sum, f, i) => sum + f.valueWidth + 7 + f.labelWidth + (i ? 34 : 0), 0) };
}

/**
 * The sentence at the largest size that fits beside the figures. Past the
 * smallest size it is cut at a word, with an ellipsis, so it never runs
 * under them.
 */
export function fitSentence(ctx: CanvasRenderingContext2D, text: string, room: number): { text: string; size: number } {
  const fits = (t: string) => ctx.measureText(t).width <= room;
  for (const size of SENTENCE_SIZES) {
    ctx.font = `400 ${size}px ${SERIF}`;
    if (fits(text)) return { text, size };
  }
  const size = SENTENCE_SIZES[SENTENCE_SIZES.length - 1] ?? 22;
  ctx.font = `400 ${size}px ${SERIF}`;
  // Whole clauses first ("12 wrong keys, 3 early spaces…"), then words.
  const clauses = text.replace(/\.$/, '').split(', ');
  for (let n = clauses.length - 1; n > 0; n--) {
    const cut = `${clauses.slice(0, n).join(', ')}…`;
    if (fits(cut)) return { text: cut, size };
  }
  const words = text.split(' ');
  for (let n = words.length - 1; n > 0; n--) {
    const cut = `${words.slice(0, n).join(' ').replace(/[\s,.;:]+$/, '')}…`;
    if (fits(cut)) return { text: cut, size };
  }
  let cut = text;
  while (cut.length > 0 && !fits(`${cut}…`)) cut = cut.slice(0, -1);
  return { text: cut ? `${cut}…` : '', size };
}

interface Box { x: number; y: number; w: number; h: number }

interface Colors { floor: string; base: string; ink: string; accent: string; gold: string }

interface Figure { value: string; label: string; quiet?: boolean; valueWidth: number; labelWidth: number }

interface Layout {
  address: { width: number };
  passage: { size: number; lines: string[]; width: number };
  credit: { author: string; title: string; detail: string; y: number; width: number };
  figures: { items: Figure[]; width: number };
  sentence: { text: string; size: number; width: number };
  /** Where the type sits, for judging the veil over the scene. */
  boxes: Box[];
}

const ADDRESS = 'zentype.jonathanrreed.com';
const VALUE_FONT = `400 30px ${SERIF}`;
/** The figures' labels and the streak: still the quietest type, but legible on a phone. */
const LABEL_FONT = `400 22px ${SANS}`;
const LABEL_INK = 68;
const CREDIT_FONTS = [`400 24px ${SERIF}`, `italic 400 24px ${SERIF}`, `400 24px ${SERIF}`] as const;

/** Measure everything before anything is drawn, so the ground knows where the type goes. */
function layoutCard(ctx: CanvasRenderingContext2D, input: ShareCardInput): Layout {
  ctx.font = `400 19px ${SANS}`;
  const address = { width: ctx.measureText(ADDRESS).width };

  const hasCredit = !!(input.author || input.source);
  const fitted = fitQuote(ctx, input.quote, WIDTH - MARGIN * 2, passageHeight(hasCredit));
  ctx.font = `400 ${fitted.size}px ${SERIF}`;
  const passageWidth = Math.max(0, ...fitted.lines.map(line => ctx.measureText(line).width));

  const lastBaseline = PASSAGE_TOP + fitted.size + (fitted.lines.length - 1) * fitted.size * 1.3;
  const creditY = lastBaseline + fitted.size * 1.3 + 10;

  const source = splitSource(input.source);
  const author = input.author && input.author !== 'Proverb' ? input.author : '';
  const parts = [author, source.title, source.detail];
  let creditWidth = 0;
  parts.forEach((text, i) => {
    if (!text) return;
    ctx.font = CREDIT_FONTS[i] ?? CREDIT_FONTS[0];
    creditWidth += ctx.measureText(text).width + 16;
  });

  const { items, width: figuresWidth } = measureFigures(ctx, input);

  const room = WIDTH - MARGIN * 2 - figuresWidth - ROW_GAP;
  const { text, size } = fitSentence(ctx, cardSentence(input), room);
  ctx.font = `400 ${size}px ${SERIF}`;
  const sentenceWidth = ctx.measureText(text).width;

  const boxes: Box[] = [
    { x: MARGIN, y: 60, w: 180, h: 36 },
    { x: WIDTH - MARGIN - address.width, y: 68, w: address.width, h: 24 },
    {
      x: MARGIN,
      y: PASSAGE_TOP + fitted.size * 0.2,
      w: Math.max(passageWidth, creditWidth),
      h: (hasCredit ? creditY + 8 : lastBaseline + fitted.size * 0.3) - (PASSAGE_TOP + fitted.size * 0.2),
    },
    { x: MARGIN, y: ROW_Y - 26, w: sentenceWidth, h: 34 },
    { x: WIDTH - MARGIN - figuresWidth, y: ROW_Y - 26, w: figuresWidth, h: 34 },
  ];

  return {
    address,
    passage: { size: fitted.size, lines: fitted.lines, width: passageWidth },
    credit: { author, title: source.title, detail: source.detail, y: creditY, width: creditWidth },
    figures: { items, width: figuresWidth },
    sentence: { text, size, width: sentenceWidth },
    boxes,
  };
}

/** Today's ground, and the card's whole ground when there is no scene: the floor rising to the base, one soft light. */
function paintPlainGround(ctx: CanvasRenderingContext2D, c: Colors): void {
  const ground = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  ground.addColorStop(0, c.base);
  ground.addColorStop(1, c.floor);
  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const light = ctx.createRadialGradient(WIDTH * 0.24, -40, 0, WIDTH * 0.24, -40, 760);
  light.addColorStop(0, alpha(c.accent, 0.3));
  light.addColorStop(1, alpha(c.accent, 0));
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

function veilGradient(ctx: CanvasRenderingContext2D, c: Colors, stops: readonly [number, number, number]): CanvasGradient {
  const g = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  g.addColorStop(0, alpha(c.base, stops[0]));
  g.addColorStop(0.45, alpha(c.base, stops[1]));
  g.addColorStop(1, alpha(c.floor, stops[2]));
  return g;
}

/** sRGB channel to linear light, once per value rather than once per pixel. */
const LINEAR = Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const luminance = (r: number, g: number, b: number): number =>
  0.2126 * (LINEAR[r] ?? 0) + 0.7152 * (LINEAR[g] ?? 0) + 0.0722 * (LINEAR[b] ?? 0);

/** Points under the type, spread evenly and bounded in number, as pixel offsets on a card-sized canvas. */
function samplePoints(boxes: Box[]): Uint32Array {
  const spans = boxes.map(b => ({
    x0: Math.max(0, Math.floor(b.x)),
    x1: Math.min(WIDTH, Math.ceil(b.x + b.w)),
    y0: Math.max(0, Math.floor(b.y)),
    y1: Math.min(HEIGHT, Math.ceil(b.y + b.h)),
  }));
  const area = spans.reduce((sum, r) => sum + Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0), 0);
  const step = Math.max(1, Math.ceil(Math.sqrt(area / CONTRAST_SAMPLES)));
  const points: number[] = [];
  for (const { x0, x1, y0, y1 } of spans) {
    for (let y = y0; y < y1; y += step) {
      for (let x = x0; x < x1; x += step) points.push(y * WIDTH + x);
    }
  }
  return Uint32Array.from(points);
}

/** The 1st, 5th and 50th percentile of the ink's contrast over these colours (r, g, b per point). */
function contrastOf(rgb: Float32Array, ink: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(ink.trim())?.[1] ?? 'f1ece2';
  const n = parseInt(hex, 16);
  const inkL = luminance((n >> 16) & 255, (n >> 8) & 255, n & 255);
  const values = new Float64Array(rgb.length / 3);
  for (let i = 0; i < values.length; i++) {
    const l = luminance(Math.round(rgb[i * 3] ?? 0), Math.round(rgb[i * 3 + 1] ?? 0), Math.round(rgb[i * 3 + 2] ?? 0));
    values[i] = (Math.max(l, inkL) + 0.05) / (Math.min(l, inkL) + 0.05);
  }
  values.sort();
  const at = (q: number) => values[Math.min(values.length - 1, Math.floor(values.length * q))] ?? 21;
  return [at(0.01), at(0.05), at(0.5)];
}

/** The colours at these points, as r, g, b. */
function readPoints(ctx: CanvasRenderingContext2D, points: Uint32Array): Float32Array {
  const { data } = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  const out = new Float32Array(points.length * 3);
  points.forEach((p, i) => {
    out[i * 3] = data[p * 4] ?? 0;
    out[i * 3 + 1] = data[p * 4 + 1] ?? 0;
    out[i * 3 + 2] = data[p * 4 + 2] ?? 0;
  });
  return out;
}

/**
 * The scene behind the page, ready to be laid under the card: drawn onto a
 * scratch canvas at one pixel per card unit, read back to prove it is there,
 * and the lightest veil found at which the type reads at least as well as on
 * today's plain ground. Nothing touches the card until all of that holds, so
 * a failed or unreadable still can never spoil the saved image. Null keeps
 * today's ground.
 */
function prepareScene(layout: Layout, c: Colors, theme: string): { still: HTMLCanvasElement; frame: Frame; veil: readonly [number, number, number] } | null {
  try {
    if (getSettings().performanceMode) return null;
  } catch { /* storage blocked: the setting is off */ }
  const scene = activeScene();
  if (!scene) return null;
  const still = document.createElement('canvas');
  still.width = WIDTH;
  still.height = HEIGHT;
  const ctx = still.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const points = samplePoints(layout.boxes);

  // Each veil alone, one column each, read in a single pass: the veil
  // varies only from top to bottom.
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  VEIL_STEPS.forEach((step, i) => {
    ctx.fillStyle = veilGradient(ctx, c, step);
    ctx.fillRect(i, 0, 1, HEIGHT);
  });
  const veils = ctx.getImageData(0, 0, VEIL_STEPS.length, HEIGHT).data;

  // Today's ground under the type: the contrast to keep.
  paintPlainGround(ctx, c);
  const target = contrastOf(readPoints(ctx, points), c.ink);

  // The scene itself. A context that failed quietly draws black or nothing,
  // and a tainted one cannot be read at all: look before trusting it.
  const frame = theme === 'Washi' ? WASHI_FRAME : FULL_FRAME;
  ctx.clearRect(0, 0, WIDTH, HEIGHT);
  if (!scene.drawStill(ctx, frame.x, frame.y, frame.w, frame.h, frame.w, frame.h, theme)) return null;
  let brightest = 0;
  for (const fx of [0.2, 0.5, 0.8]) {
    for (const fy of [0.2, 0.5, 0.8]) {
      const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(Math.floor(WIDTH * fx), Math.floor(HEIGHT * fy), 1, 1).data;
      if (a < 255) return null;
      brightest = Math.max(brightest, r, g, b);
    }
  }
  if (brightest <= 6) return null;
  const ground = readPoints(ctx, points);

  // Each veil over the scene, worked out per point the way the canvas lays
  // one colour over another, lightest first.
  const veiled = new Float32Array(ground.length);
  for (let s = 0; s < VEIL_STEPS.length; s++) {
    points.forEach((p, i) => {
      const k = (Math.floor(p / WIDTH) * VEIL_STEPS.length + s) * 4;
      const a = (veils[k + 3] ?? 0) / 255;
      for (let ch = 0; ch < 3; ch++) veiled[i * 3 + ch] = (ground[i * 3 + ch] ?? 0) * (1 - a) + (veils[k + ch] ?? 0) * a;
    });
    const got = contrastOf(veiled, c.ink);
    const step = VEIL_STEPS[s];
    if (step && got.every((value, i) => value >= (target[i] ?? 0) * CONTRAST_MARGIN)) return { still, frame, veil: step };
  }
  return null;
}

/**
 * Lay the prepared scene under the card. Washi's sun is laid again over the
 * veil, in the page's own red, fading into the veiled paper just past its
 * edge so no ring shows where one meets the other.
 */
function paintSceneGround(ctx: CanvasRenderingContext2D, scene: { still: HTMLCanvasElement; frame: Frame; veil: readonly [number, number, number] }, c: Colors): void {
  ctx.drawImage(scene.still, 0, 0, WIDTH, HEIGHT);
  ctx.fillStyle = veilGradient(ctx, c, scene.veil);
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  if (scene.frame === FULL_FRAME) return;
  const sun = sunOf(scene.frame);
  const size = Math.ceil(sun.outer * 2);
  const patch = document.createElement('canvas');
  patch.width = size;
  patch.height = size;
  const p = patch.getContext('2d');
  if (!p) return;
  const left = sun.x - size / 2;
  const top = sun.y - size / 2;
  p.drawImage(scene.still, left, top, size, size, 0, 0, size, size);
  const mask = p.createRadialGradient(size / 2, size / 2, sun.inner, size / 2, size / 2, sun.outer);
  mask.addColorStop(0, 'rgba(0, 0, 0, 1)');
  mask.addColorStop(1, 'rgba(0, 0, 0, 0)');
  p.globalCompositeOperation = 'destination-in';
  p.fillStyle = mask;
  p.fillRect(0, 0, size, size);
  ctx.drawImage(patch, left, top, size, size);
}

/** The theme on the page now, from the class on the root that the card's colours come from. Null mid-change. */
function appliedTheme(): string | null {
  const root = document.documentElement;
  if (root.hasAttribute('data-transition-theme')) return null;
  return THEME_NAMES.find(name => root.classList.contains(`theme-${name.toLowerCase()}`)) ?? null;
}

function renderShareCard(input: ShareCardInput): HTMLCanvasElement {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * scale;
  canvas.height = HEIGHT * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is unavailable');
  ctx.scale(scale, scale);

  const c: Colors = {
    floor: cssVar('--scene-floor', '#05040a'),
    base: cssVar('--rp-base', '#191724'),
    ink: cssVar('--rp-text', '#f1ece2'),
    accent: cssVar('--theme-accent', '#c4a7e7'),
    gold: cssVar('--rp-gold', '#f6c177'),
  };
  const mix = (percent: number) => alpha(c.ink, percent / 100);
  const layout = layoutCard(ctx, input);

  // Ground: the scene behind the page, veiled so the type reads at least as
  // well as on the plain card; or, without a usable scene, the plain card.
  // Any failure on the way ends at the plain card too.
  const theme = appliedTheme();
  let scene: ReturnType<typeof prepareScene> = null;
  try {
    scene = theme ? prepareScene(layout, c, theme) : null;
  } catch {
    scene = null;
  }
  try {
    if (scene) paintSceneGround(ctx, scene, c);
    else paintPlainGround(ctx, c);
  } catch {
    ctx.clearRect(0, 0, WIDTH, HEIGHT);
    paintPlainGround(ctx, c);
  }

  ctx.textBaseline = 'alphabetic';

  drawMark(ctx, MARGIN, 62, 1.15, c.ink);
  ctx.fillStyle = c.ink;
  ctx.font = `500 28px ${SERIF}`;
  ctx.fillText('Zen Typer', MARGIN + 50, 86);
  ctx.textAlign = 'right';
  ctx.fillStyle = mix(52);
  ctx.font = `400 19px ${SANS}`;
  ctx.fillText(ADDRESS, WIDTH - MARGIN, 85);
  ctx.textAlign = 'left';

  // The passage, as large as the space allows, with its credit.
  const { size, lines } = layout.passage;
  ctx.fillStyle = c.ink;
  ctx.font = `400 ${size}px ${SERIF}`;
  lines.forEach((line, i) => ctx.fillText(line, MARGIN, PASSAGE_TOP + size + i * size * 1.3));

  const credit = layout.credit;
  let cx = MARGIN;
  const fills = [c.ink, mix(76), mix(52)];
  [credit.author, credit.title, credit.detail].forEach((text, i) => {
    if (!text) return;
    ctx.font = CREDIT_FONTS[i] ?? CREDIT_FONTS[0];
    ctx.fillStyle = fills[i] ?? c.ink;
    ctx.fillText(text, cx, credit.y);
    cx += ctx.measureText(text).width + 16;
  });

  // The bottom row, under a hairline: one sentence at the left, the figures
  // as one quiet line at the right.
  ctx.fillStyle = mix(14);
  ctx.fillRect(MARGIN, RULE_Y, WIDTH - MARGIN * 2, 1);

  const sentence = layout.sentence;
  ctx.font = `400 ${sentence.size}px ${SERIF}`;
  ctx.fillStyle = input.bestWpm ? c.gold : c.ink;
  ctx.fillText(sentence.text, MARGIN, ROW_Y);

  let fx = WIDTH - MARGIN - layout.figures.width;
  for (const f of layout.figures.items) {
    ctx.font = f.quiet ? LABEL_FONT : VALUE_FONT;
    ctx.fillStyle = f.quiet ? mix(LABEL_INK) : c.ink;
    ctx.fillText(f.value, fx, ROW_Y);
    fx += f.valueWidth + 7;
    ctx.font = LABEL_FONT;
    ctx.fillStyle = mix(LABEL_INK);
    ctx.fillText(f.label, fx, ROW_Y);
    fx += f.labelWidth + 34;
  }

  return canvas;
}

/** Fonts are fetched on demand; make sure the ones the card uses are in. */
async function fontsReady(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load(`400 40px 'Newsreader'`),
      document.fonts.load(`500 28px 'Newsreader'`),
      document.fonts.load(`italic 400 24px 'Newsreader'`),
      document.fonts.load(`400 19px 'Hanken Grotesk'`),
      document.fonts.load(`400 22px 'Hanken Grotesk'`),
    ]);
  } catch {
    // Draw with whatever is available.
  }
}

export const SHARE_CARD_TIMEOUT_MS = 8000;

export async function downloadShareCard(input: ShareCardInput, signal: AbortSignal): Promise<void> {
  const deadline = performance.now() + SHARE_CARD_TIMEOUT_MS;
  await fontsReady();
  signal.throwIfAborted();
  const canvas = renderShareCard(input);
  const png = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob);
      else reject(new Error('PNG encoding failed'));
    }, 'image/png');
  });
  signal.throwIfAborted();
  if (performance.now() >= deadline) throw new Error('PNG generation timed out');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const a = document.createElement('a');
  const url = URL.createObjectURL(png);
  a.href = url;
  a.download = `zen-typer-${stamp}.png`;
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
