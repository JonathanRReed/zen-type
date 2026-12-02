// A 1200x630 PNG of a finished quote, drawn on a canvas over a still of the
// scene on screen, in the theme's colours and the site's own typefaces. Saved
// straight from the browser; nothing is uploaded.

import { splitSource } from './quotes';
import { getSettings } from './storage';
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
/** Washi's frame: wide enough that its sun lands on the card's right edge. */
const WASHI_FRAME_WIDTH = 1500;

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
const LABEL_FONT = `400 19px ${SANS}`;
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

  const items = cardFigures(input).map(f => {
    ctx.font = f.quiet ? LABEL_FONT : VALUE_FONT;
    const valueWidth = ctx.measureText(f.value).width;
    ctx.font = LABEL_FONT;
    return { ...f, valueWidth, labelWidth: ctx.measureText(f.label).width };
  });
  const figuresWidth = items.reduce((sum, f, i) => sum + f.valueWidth + 7 + f.labelWidth + (i ? 34 : 0), 0);

  const text = cardSentence(input);
  const room = WIDTH - MARGIN * 2 - figuresWidth - 40;
  let size = 30;
  for (const candidate of [30, 27, 24, 22]) {
    size = candidate;
    ctx.font = `400 ${candidate}px ${SERIF}`;
    if (ctx.measureText(text).width <= room) break;
  }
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

/** The ink's contrast against the ground under the type, at the 1st, 5th and 50th percentile. */
function contrastUnder(ctx: CanvasRenderingContext2D, boxes: Box[], ink: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(ink.trim())?.[1] ?? 'f1ece2';
  const n = parseInt(hex, 16);
  const inkL = luminance((n >> 16) & 255, (n >> 8) & 255, n & 255);
  const { data, width, height } = ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
  const spans = boxes.map(b => ({
    x0: Math.max(0, Math.floor(b.x)),
    x1: Math.min(width, Math.ceil(b.x + b.w)),
    y0: Math.max(0, Math.floor(b.y)),
    y1: Math.min(height, Math.ceil(b.y + b.h)),
  }));
  const values = new Float64Array(spans.reduce((sum, r) => sum + Math.max(0, r.x1 - r.x0) * Math.max(0, r.y1 - r.y0), 0));
  let i = 0;
  for (const { x0, x1, y0, y1 } of spans) {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const k = (y * width + x) * 4;
        const l = luminance(data[k] ?? 0, data[k + 1] ?? 0, data[k + 2] ?? 0);
        values[i++] = (Math.max(l, inkL) + 0.05) / (Math.min(l, inkL) + 0.05);
      }
    }
  }
  values.sort();
  const at = (q: number) => values[Math.min(values.length - 1, Math.floor(values.length * q))] ?? 21;
  return [at(0.01), at(0.05), at(0.5)];
}

/**
 * The lightest veil over this frame of the scene at which the type reads at
 * least as well as on today's plain ground, judged under the type itself on
 * a copy at the card's own size (any smaller and the sparks and petals under
 * the type are averaged away before they are counted). Null when none does.
 */
function veilFor(card: HTMLCanvasElement, layout: Layout, c: Colors): readonly [number, number, number] | null {
  const copy = (draw: (ctx: CanvasRenderingContext2D) => void): CanvasRenderingContext2D | null => {
    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    draw(ctx);
    return ctx;
  };
  const plain = copy(ctx => paintPlainGround(ctx, c));
  if (!plain) return null;
  const target = contrastUnder(plain, layout.boxes, c.ink);
  for (const step of VEIL_STEPS) {
    const trial = copy(ctx => {
      ctx.drawImage(card, 0, 0, WIDTH, HEIGHT);
      ctx.fillStyle = veilGradient(ctx, c, step);
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    });
    if (!trial) return null;
    const got = contrastUnder(trial, layout.boxes, c.ink);
    if (got.every((value, i) => value >= (target[i] ?? 0) * CONTRAST_MARGIN)) return step;
  }
  return null;
}

/**
 * The scene on screen, drawn fresh for the card. False when there is none to
 * use: no WebGL, low-power mode (which promises not to spend the GPU), a lost
 * context, or a frame that came back blank.
 */
function drawScene(ctx: CanvasRenderingContext2D, scale: number): boolean {
  let theme = '';
  try {
    const settings = getSettings();
    if (settings.performanceMode) return false;
    theme = settings.theme;
  } catch { /* storage blocked: the setting is off */ }
  const scene = activeScene();
  if (!scene) return false;
  // Washi's red sun is stamped at four fifths of the frame's width, which on
  // a card puts it under the address and into the first line. Frame it wider
  // and keep the left part, so the sun is pressed into the right edge.
  const frameWidth = theme === 'Washi' ? WASHI_FRAME_WIDTH : WIDTH;
  if (!scene.drawStill(ctx, 0, 0, frameWidth, HEIGHT, frameWidth * scale, HEIGHT * scale)) return false;
  // A context that failed quietly draws black or nothing. Look before trusting it.
  try {
    let brightest = 0;
    for (const fx of [0.2, 0.5, 0.8]) {
      for (const fy of [0.2, 0.5, 0.8]) {
        const [r = 0, g = 0, b = 0, a = 0] = ctx.getImageData(Math.floor(WIDTH * scale * fx), Math.floor(HEIGHT * scale * fy), 1, 1).data;
        if (a < 255) return false;
        brightest = Math.max(brightest, r, g, b);
      }
    }
    return brightest > 6;
  } catch {
    // A tainted canvas cannot be read back, and could not be saved either.
    return false;
  }
}

/** The scene under the lightest veil the type allows. False to keep today's ground. */
function paintSceneGround(ctx: CanvasRenderingContext2D, scale: number, layout: Layout, c: Colors): boolean {
  if (!drawScene(ctx, scale)) return false;
  let step: readonly [number, number, number] | null;
  try {
    step = veilFor(ctx.canvas, layout, c);
  } catch {
    step = null;
  }
  if (!step) return false;
  ctx.fillStyle = veilGradient(ctx, c, step);
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  return true;
}

function renderShareCard(input: ShareCardInput): HTMLCanvasElement {
  const scale = 2;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * scale;
  canvas.height = HEIGHT * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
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
  // well as on the plain card; or, without a scene, the plain card itself.
  if (!paintSceneGround(ctx, scale, layout, c)) paintPlainGround(ctx, c);

  ctx.textBaseline = 'alphabetic';

  // Wordmark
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
    ctx.fillStyle = f.quiet ? mix(52) : c.ink;
    ctx.fillText(f.value, fx, ROW_Y);
    fx += f.valueWidth + 7;
    ctx.font = LABEL_FONT;
    ctx.fillStyle = mix(52);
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
    ]);
  } catch {
    // Draw with whatever is available.
  }
}

export async function downloadShareCard(input: ShareCardInput): Promise<void> {
  await fontsReady();
  const canvas = renderShareCard(input);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/png');
  a.download = `zen-typer-${stamp}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
