// The ambient scene behind every page: one fragment shader, ten themes.
// Everything is procedural (value noise, fbm, hashed particle grids), so the
// whole scene is a few kilobytes and needs no textures.

export const THEME_INDEX = {
  Void: 0,
  Cosmic: 1,
  Aurora: 2,
  Ocean: 3,
  Glacier: 4,
  Forest: 5,
  Ember: 6,
  Sakura: 7,
  Washi: 8,
  Clay: 9,
} as const;

export const VERT = `#version 300 es
precision highp float;
const vec2 verts[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(verts[gl_VertexID], 0.0, 1.0);
}`;

export const FRAG = `#version 300 es
precision highp float;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uCursor;    // 0..1, y up
uniform float uEnergy;   // 0..1, typing activity
uniform int uTheme;
uniform vec3 uBase;
uniform vec3 uAccent;
uniform vec3 uAccent2;
uniform vec3 uText;
// Up to four ripples, the scene answering what the person just did (see
// src/utils/feel.ts). Each: x, y (0..1, y up), age in seconds, strength (0 =
// unused). The meta slot holds the tint (0 accent, 1 second accent, 2 pale
// light), ring speed, a seed for the motes, and the echo effect (0 for a word).
uniform vec4 uRipple[4];
uniform vec4 uRippleMeta[4];

// ---------------------------------------------------------------- utilities

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    v += a * vnoise(p);
    p = r * p * 2.02 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return v;
}

vec2 rot(vec2 p, float a) {
  float c = cos(a), s = sin(a);
  return mat2(c, -s, s, c) * p;
}

// Distances to the nearest two drifting cell centres. Where they tie is a
// bright seam: the look of light through moving water, or cracks in ice.
vec2 voronoi(vec2 p, float t) {
  vec2 n = floor(p);
  vec2 f = fract(p);
  float f1 = 8.0;
  float f2 = 8.0;
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 h = hash22(n + g);
      vec2 o = g + 0.5 + 0.38 * sin(t * (0.25 + 0.4 * h) + 6.2831 * h);
      float d = length(o - f);
      if (d < f1) { f2 = f1; f1 = d; }
      else if (d < f2) { f2 = d; }
    }
  }
  return vec2(f1, f2);
}

// Sparse points of light. thresh: how many cells stay empty (0..1).
float stars(vec2 uv, float scale, float thresh, float t) {
  vec2 g = uv * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float r = hash12(id + 7.3);
  if (r < thresh) return 0.0;
  vec2 pos = 0.15 + 0.7 * hash22(id);
  float d = length(f - pos);
  float size = mix(0.018, 0.05, hash12(id + 3.1));
  float tw = 0.6 + 0.4 * sin(t * (0.8 + 2.0 * hash12(id + 5.5)) + 6.2831 * hash12(id + 9.9));
  return smoothstep(size, 0.0, d) * tw * (0.45 + 0.55 * r);
}

// Bright stars with a four-point glint.
float glints(vec2 uv, float scale, float thresh, float t) {
  vec2 g = uv * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float r = hash12(id + 11.7);
  if (r < thresh) return 0.0;
  vec2 pos = 0.2 + 0.6 * hash22(id + 4.0);
  vec2 d = f - pos;
  float dist = length(d);
  float tw = 0.7 + 0.3 * sin(t * (1.0 + hash12(id)) * 1.7 + 6.2831 * hash12(id + 2.0));
  float core = smoothstep(0.035, 0.0, dist);
  float cross = (smoothstep(0.004, 0.0, abs(d.x)) * smoothstep(0.16, 0.0, abs(d.y)) +
                 smoothstep(0.004, 0.0, abs(d.y)) * smoothstep(0.16, 0.0, abs(d.x))) * 0.5;
  return (core + cross * 0.6) * tw;
}

// A field of soft particles that drift across their cells with their own speed.
// dir: +1 up, -1 down. sway: horizontal wobble. fill: fraction of cells used.
float particles(vec2 uv, float scale, float t, float dir, float speed, float sway, float size, float fill) {
  vec2 g = uv * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float acc = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 cid = id + o;
      if (hash12(cid + 2.2) > fill) continue;
      vec2 h = hash22(cid);
      float sp = speed * (0.6 + 0.8 * h.x);
      float py = fract(h.y + dir * t * sp);
      float px = h.x + sway * sin(t * (0.5 + h.y) * 1.3 + 6.2831 * h.x);
      vec2 p = o + vec2(px, py);
      float d = length(f - p);
      float sz = size * (0.6 + 0.8 * hash12(cid + 4.4));
      float tw = 0.7 + 0.3 * sin(t * (1.5 + 2.0 * h.x) + 6.2831 * h.y);
      acc += smoothstep(sz, sz * 0.15, d) * tw;
    }
  }
  return acc;
}

// Thin rings rising: bubbles.
float bubbles(vec2 uv, float scale, float t, float speed, float fill) {
  vec2 g = uv * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float acc = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 cid = id + o;
      if (hash12(cid + 8.8) > fill) continue;
      vec2 h = hash22(cid + 1.5);
      float sp = speed * (0.5 + h.x);
      float py = fract(h.y + t * sp);
      float px = 0.5 + 0.3 * sin(t * (0.6 + h.y) + 6.2831 * h.x) + (h.x - 0.5) * 0.4;
      vec2 p = o + vec2(px, py);
      float d = length(f - p);
      float r = 0.05 + 0.08 * hash12(cid + 3.3);
      float ring = smoothstep(0.012, 0.0, abs(d - r));
      float fade = smoothstep(0.0, 0.1, py) * smoothstep(1.0, 0.85, py);
      acc += ring * fade * 0.8 + smoothstep(r, 0.0, d) * 0.08;
    }
  }
  return acc;
}

// Rotating petals falling with a sway. Returns coverage and a hue mix in .y.
vec2 petals(vec2 uv, float scale, float t, float speed, float fill) {
  vec2 g = uv * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float acc = 0.0;
  float hue = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 cid = id + o;
      if (hash12(cid + 5.5) > fill) continue;
      vec2 h = hash22(cid + 2.7);
      float sp = speed * (0.6 + 0.8 * h.x);
      float py = 1.0 - fract(h.y + t * sp);
      float px = h.x + 0.22 * sin(t * (0.7 + h.y) + 6.2831 * h.x);
      vec2 p = o + vec2(px, py);
      vec2 local = rot(f - p, t * (0.8 + h.y) + 6.2831 * h.x);
      float d = length(local * vec2(1.0, 1.6));
      float sz = 0.062 * (0.7 + 0.6 * hash12(cid + 9.1));
      float c = smoothstep(sz, sz * 0.3, d);
      acc += c;
      hue += c * h.x;
    }
  }
  return vec2(acc, hue);
}

// Wandering, pulsing points: fireflies.
float fireflies(vec2 uv, float scale, float t, float fill) {
  vec2 g = uv * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float acc = 0.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y));
      vec2 cid = id + o;
      if (hash12(cid + 6.6) > fill) continue;
      vec2 h = hash22(cid + 3.9);
      vec2 p = o + 0.5 + 0.34 * vec2(sin(t * (0.25 + 0.3 * h.x) + 6.2831 * h.y), sin(t * (0.2 + 0.3 * h.y) + 6.2831 * h.x));
      float d = length(f - p);
      float pulse = pow(0.5 + 0.5 * sin(t * (1.2 + 1.5 * h.x) + 6.2831 * h.y), 3.0);
      acc += smoothstep(0.06, 0.0, d) * pulse + smoothstep(0.16, 0.0, d) * pulse * 0.15;
    }
  }
  return acc;
}

// The words sit on these skies. Where a backdrop runs bright, hush() presses its
// highlights down so the ink keeps its contrast, more firmly toward the top and
// bottom where the small print is. Each dark scene calls it before it draws its
// stars, petals and fireflies, so those stay as bright as ever.
vec3 hush(vec3 col, vec2 uv) {
  float rim = smoothstep(0.2, 0.5, abs(uv.y - 0.5));
  float knee = mix(0.16, 0.09, rim);
  float room = mix(0.1, 0.06, rim);
  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  if (luma <= knee) return col;
  return col * (knee + room * (1.0 - exp(-(luma - knee) / room))) / luma;
}

// ------------------------------------------------------------------ scenes
// p: aspect-corrected, centred, y up (|y| <= 0.5). uv: 0..1.

vec3 sceneVoid(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 col = mix(uBase * 0.72, uBase * 1.18, uv.y);
  vec2 q = p * vec2(1.0, 1.7) + vec2(t * 0.018, 0.0);
  float band = fbm(q * 1.6 + vec2(0.0, t * 0.04));
  float centre = 0.14 + 0.16 * sin(p.x * 1.3 + t * 0.09);
  float ribbon = smoothstep(0.38, 0.8, band) * smoothstep(0.34, 0.08, abs(p.y - centre));
  vec3 rc = mix(uAccent, uAccent2, smoothstep(-0.6, 0.6, p.x + 0.3 * sin(t * 0.06)));
  rc = mix(rc, vec3(0.95, 0.55, 0.62), 0.35 * smoothstep(0.55, 0.85, band));
  col += rc * rc * ribbon * (0.5 + 0.2 * uEnergy);
  col += uAccent * 0.035 * fbm(q * 0.8 + 3.0);
  col = hush(col, uv);
  col += uText * stars(p + par * 0.4, 9.0, 0.84, t) * 0.85;
  col += uText * stars(p * 1.3 + par * 0.9 + 3.0, 19.0, 0.9, t * 1.3) * 0.45;
  col += uAccent * particles(p + par * 0.2, 6.0, t, 1.0, 0.025, 0.12, 0.06, 0.3) * 0.28;
  return col;
}

vec3 sceneCosmic(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 col = uBase * 0.55;
  vec2 q = (p + par * 0.15) * 1.15;
  vec2 w = vec2(fbm(q + t * 0.02), fbm(q + vec2(5.2, 1.3) - t * 0.015));
  float n = fbm(q + 1.8 * w + vec2(t * 0.01, 0.0));
  vec3 neb = mix(uAccent, uAccent2, smoothstep(0.3, 0.85, fbm(q * 0.7 + w + 2.0)));
  float shape = smoothstep(0.34, 0.86, n);
  col += neb * shape * (0.5 + 0.28 * uEnergy) * (0.65 + 0.35 * (1.0 - length(p)));
  col += uAccent * 0.08 * fbm(q * 0.5 - w);
  col = hush(col, uv);
  col += uText * stars(p + par * 0.3, 14.0, 0.8, t) * 0.7;
  col += uText * stars(p * 1.6 + par * 0.8 + 5.0, 26.0, 0.86, t * 1.2) * 0.4;
  col += uText * glints(p + par * 0.5 + 1.0, 5.0, 0.9, t) * 0.9;
  // A shooting star every fourteen seconds, along a different line each time.
  float cycle = 14.0;
  float idx = floor(t / cycle);
  float ct = t - idx * cycle;
  vec2 hs = hash22(vec2(idx, 3.0));
  vec2 a = vec2(-0.9, 0.25 + 0.3 * hs.x);
  vec2 b = vec2(0.5 + 0.4 * hs.y, -0.15 + 0.2 * hs.x);
  float k = clamp((ct - 2.0) / 1.1, 0.0, 1.0);
  vec2 head = mix(a, b, k);
  vec2 dv = normalize(b - a);
  vec2 rel = p - head;
  float along = dot(rel, dv);
  float perp = abs(dot(rel, vec2(-dv.y, dv.x)));
  float alive = step(2.0, ct) * step(ct, 3.1);
  float streak = smoothstep(-0.28, 0.0, along) * step(along, 0.0) * smoothstep(0.005, 0.0, perp) * alive * (1.0 - k * 0.6);
  col += uText * streak * 1.1;
  return col;
}

vec3 sceneAurora(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 col = mix(uBase * 0.65, uBase * 1.15, uv.y);
  float x = p.x * 1.4 + par.x * 0.2 + 0.15 * sin(t * 0.05);
  float ray = fbm(vec2(x * 3.0 + t * 0.03, t * 0.02));
  float ray2 = vnoise(vec2(x * 14.0 - t * 0.09, 3.0));
  float centre = 0.16 + 0.1 * sin(p.x * 1.5 + t * 0.07);
  float band = exp(-pow((p.y - centre) * 3.2, 2.0));
  float curtain = band * (0.55 * ray + 0.6 * ray * ray2);
  float hang = smoothstep(0.35, -0.3, p.y - centre) * ray2 * ray * 0.55 * smoothstep(-0.55, 0.1, p.y);
  vec3 ac = mix(uAccent, uAccent2, smoothstep(-0.05, 0.42, p.y));
  col += ac * (curtain * 1.15 + hang) * (0.7 + 0.35 * uEnergy);
  col = hush(col, uv);
  col += uText * stars(p + par * 0.4, 12.0, 0.87, t) * 0.5;
  col += uText * particles(p + par * 0.15, 8.0, t, -1.0, 0.03, 0.15, 0.05, 0.3) * 0.35;
  return col;
}

vec3 sceneOcean(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 deepBlue = mix(uBase, vec3(0.05, 0.22, 0.34), 0.5);
  vec3 col = mix(uBase * 0.35, deepBlue, pow(uv.y, 1.5));
  // Caustics: two drifting cell networks, seams lit, fading with depth.
  vec2 q = (p + par * 0.1) * vec2(1.0, 1.35);
  vec2 v1 = voronoi(q * 5.5 + vec2(0.0, -t * 0.05), t);
  vec2 v2 = voronoi(q * 9.5 + vec2(2.7, t * 0.04), t * 1.3);
  float caus = pow(smoothstep(0.3, 0.0, v1.y - v1.x), 2.0) * 0.45 + pow(smoothstep(0.22, 0.0, v2.y - v2.x), 2.0) * 0.25;
  // Patchy, like light through a moving surface, and fading with depth.
  caus *= smoothstep(-0.5, 0.45, p.y) * smoothstep(0.25, 0.75, fbm(q * 1.6 + t * 0.04));
  vec2 r = vec2(p.x + p.y * 0.35, p.y);
  float rays = pow(vnoise(vec2(r.x * 6.0 + t * 0.03, 1.0)), 2.2) * smoothstep(-0.2, 0.55, p.y);
  col += mix(uAccent, vec3(0.75, 0.95, 1.0), 0.3) * caus * (0.3 + 0.15 * uEnergy) + uAccent * rays * 0.16;
  col = hush(col, uv);
  col += uText * bubbles(p + par * 0.2, 5.0, t, 0.05, 0.35) * 0.32;
  col += uAccent2 * particles(p + par * 0.35, 10.0, t, 1.0, 0.02, 0.1, 0.04, 0.3) * 0.25;
  return col;
}

vec3 sceneGlacier(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 col = mix(uBase * 0.85, mix(uBase, uAccent, 0.55), pow(uv.y, 1.3));
  col += uAccent * 0.07 * fbm((p + par * 0.1) * 4.0);
  float sweep = mod(t * 0.045, 2.8) - 1.4;
  float sheen = exp(-pow((p.x * 0.7 - p.y * 0.5 - sweep) * 3.2, 2.0)) * 0.22;
  col += mix(uAccent, vec3(1.0), 0.4) * sheen * (1.0 + 0.5 * uEnergy);
  float g = glints(p + par * 0.3, 7.0, 0.86, t);
  col += vec3(1.0) * pow(g, 1.6) * 0.7;
  // Cracks in the ice: faint, slow, only near the bottom.
  vec2 vc = voronoi((p + par * 0.05) * 3.0, t * 0.15);
  col += uAccent * smoothstep(0.05, 0.0, vc.y - vc.x) * 0.08 * smoothstep(0.3, -0.5, p.y);
  col = hush(col, uv);
  col += uText * particles(p + par * 0.2, 7.0, t, -1.0, 0.035, 0.18, 0.05, 0.4) * 0.45;
  col += uText * particles(p + par * 0.5 + 2.0, 13.0, t, -1.0, 0.06, 0.1, 0.03, 0.35) * 0.25;
  return col;
}

vec3 sceneForest(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 canopy = mix(uBase, uAccent, 0.38);
  vec3 col = mix(uBase * 0.6, canopy, pow(uv.y, 1.3));
  col += uAccent * 0.1 * fbm((p + par * 0.05) * 2.5 + vec2(0.0, t * 0.01));
  vec2 r = rot(p + par * 0.1, 0.32);
  float shaft = pow(vnoise(vec2(r.x * 5.0 + t * 0.02, 0.0)), 2.2) * (0.45 + 0.55 * vnoise(vec2(r.x * 2.0 - t * 0.05, 1.0)));
  shaft *= smoothstep(-0.35, 0.55, p.y);
  vec3 amber = mix(uAccent2, vec3(0.95, 0.82, 0.55), 0.5);
  col += amber * shaft * (0.6 + 0.25 * uEnergy);
  col += uAccent * 0.14 * exp(-pow((p.y + 0.5) * 2.0, 2.0)) * (0.8 + 0.2 * fbm(p * 3.0 + t * 0.03));
  col = hush(col, uv);
  float ff = fireflies(p + par * 0.25, 5.0, t, 0.42);
  col += mix(vec3(0.96, 0.76, 0.46), uAccent, 0.3) * ff * 0.9;
  col += uAccent2 * particles(p + par * 0.4, 12.0, t, 1.0, 0.02, 0.12, 0.03, 0.3) * 0.22;
  return col;
}

vec3 sceneEmber(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 col = mix(vec3(0.03, 0.015, 0.01), mix(uBase, uAccent, 0.35), pow(1.0 - uv.y, 2.6));
  float glow = exp(-pow((p.y + 0.66) * 2.4, 2.0)) * (0.7 + 0.3 * fbm((p + par * 0.1) * 3.0 + vec2(0.0, -t * 0.25)));
  col += mix(uAccent, uAccent2, 0.3) * glow * (0.28 + 0.18 * uEnergy);
  float smoke = fbm(vec2(p.x * 2.0 + par.x * 0.2, p.y * 2.0 - t * 0.07)) * smoothstep(0.6, -0.3, p.y);
  col += vec3(0.5, 0.42, 0.4) * smoke * 0.06;
  col = hush(col, uv);
  vec2 turb = vec2(0.12 * (vnoise(vec2(p.y * 3.0 + t * 0.4, p.x * 2.0)) - 0.5), 0.0);
  float e1 = particles(p + turb + par * 0.2, 9.0, t, 1.0, 0.09, 0.2, 0.035, 0.4);
  float e2 = particles(p + turb * 0.5 + par * 0.4 + 3.0, 16.0, t, 1.0, 0.13, 0.15, 0.022, 0.35);
  col += mix(uAccent, uAccent2, 0.35) * e1 * 0.9 + uAccent * e2 * 0.5;
  return col;
}

vec3 sceneSakura(vec2 p, vec2 uv, float t, vec2 par) {
  vec3 col = mix(uBase * 0.85, mix(uBase, uAccent, 0.33), pow(uv.y, 1.2));
  col += uAccent * 0.16 * exp(-length((p - vec2(-0.42, 0.26) + par * 0.05) * vec2(1.0, 1.4)) * 2.2);
  col += uAccent2 * 0.12 * exp(-length(p - vec2(0.48, -0.12) + par * 0.05) * 2.0);
  col = hush(col, uv);
  vec2 pt = petals(p + par * 0.2, 5.0, t, 0.04, 0.35);
  vec2 pt2 = petals(p + par * 0.5 + 4.0, 9.0, t, 0.06, 0.3);
  vec3 pink = mix(uAccent, vec3(1.0, 0.82, 0.88), 0.35);
  col += mix(pink, uAccent2, clamp(pt.y / max(pt.x, 0.001), 0.0, 1.0) * 0.4) * pt.x * 0.55;
  col += pink * pt2.x * 0.3;
  return col;
}

// Paper, two ranges of hills in diluted ink, and a red sun.
vec3 sceneWashi(vec2 p, vec2 uv, float t, vec2 par) {
  float aspect = uRes.x / uRes.y;
  // Paper: long fibres lying two ways, and a slow mottle.
  float fibre = 0.6 * vnoise(rot(p, 0.35) * vec2(120.0, 14.0)) + 0.4 * vnoise(rot(p, -1.1) * vec2(96.0, 11.0) + 4.0);
  vec3 col = uBase * (0.972 + 0.034 * fibre) * (0.975 + 0.05 * fbm(p * 2.4 + 3.0));

  vec2 q = p + par * 0.1;
  // The sun is stamped rather than drawn: slightly uneven at the edge.
  vec2 sc = vec2(0.3 * aspect, 0.31) + par * 0.25;
  float sd = length(q - sc) + 0.006 * vnoise(q * 38.0);
  float sun = smoothstep(0.064, 0.056, sd);
  col = mix(col, uAccent2, sun * (0.72 + 0.1 * fibre));

  // Each range is darkest along its ridge and washes out below it, the way
  // a loaded brush empties.
  for (int i = 0; i < 2; i++) {
    float fi = float(i);
    float drift = t * (0.004 + 0.003 * fi);
    float ridge = -0.12 - 0.17 * fi
      + 0.16 * (fbm(vec2(q.x * (1.1 + 0.7 * fi) + drift + 7.0 * fi, 2.0 + fi)) - 0.5)
      + 0.02 * vnoise(vec2(q.x * 9.0 + 3.0 * fi, 5.0));
    float below = smoothstep(ridge + 0.01, ridge - 0.01 - 0.02 * fbm(q * 6.0 + fi), q.y);
    float wash = smoothstep(ridge - (0.3 + 0.1 * fi), ridge, q.y);
    float ink = below * (0.12 + 0.62 * wash * wash) * (0.5 + 0.5 * fbm(q * vec2(3.0, 5.0) + fi * 9.0 + drift));
    col = mix(col, uText, ink * (0.2 + 0.13 * fi) * (1.0 + 0.25 * uEnergy));
  }
  // Mist lying in the valley between them.
  float mist = smoothstep(0.35, 0.8, fbm(vec2(q.x * 1.3 - t * 0.01, q.y * 4.0 + 2.0)))
    * smoothstep(0.1, -0.2, q.y) * smoothstep(-0.5, -0.25, q.y);
  col = mix(col, uBase, mist * 0.5);
  // A few motes of dust in the light.
  col = mix(col, uText, particles(p + par * 0.3, 7.0, t, 1.0, 0.012, 0.1, 0.022, 0.22) * 0.09);
  return col;
}

vec3 sceneClay(vec2 p, float t, vec2 par) {
  float aspect = uRes.x / uRes.y;
  vec2 q = p + par * 0.12;
  float paper = 0.55 * vnoise(rot(q, 0.45) * vec2(245.0, 105.0))
    + 0.45 * vnoise(q * 320.0 + 17.0);
  vec3 col = mix(uBase, vec3(1.0, 0.986, 0.958), smoothstep(-0.48, 0.44, q.y) * 0.65);
  col += (paper - 0.5) * 0.018;

  // A soft rectangle of window light with one shadow from the sash.
  vec2 drift = vec2(sin(t * 0.045), cos(t * 0.033)) * 0.055;
  vec2 pane = rot(q - vec2(aspect * 0.21, 0.19) - drift, 0.39);
  vec2 edge = abs(pane) / vec2(0.46 + aspect * 0.1, 0.35);
  float light = (1.0 - smoothstep(0.59, 1.09, edge.x))
    * (1.0 - smoothstep(0.59, 1.16, edge.y));
  float sash = 1.0 - smoothstep(0.009, 0.066, abs(pane.x + 0.15));
  light *= 1.0 - sash * 0.43;
  col = mix(col, vec3(1.0, 0.943, 0.792), light * 0.53);
  col = mix(col, uAccent2, smoothstep(0.08, 0.64, -q.x + 0.13 - q.y * 0.3) * 0.048);

  // A low, elliptical wheel. The irregular grooves turn with the clay.
  vec2 wheel = (q - vec2(aspect * 0.22, -0.51)) * vec2(1.0, 2.65);
  float radius = length(wheel);
  float wetClay = 1.0 - smoothstep(0.08, 0.52, radius);
  vec2 turned = rot(wheel, t * 0.033);
  float groove = radius * 86.0 + vnoise(turned * 9.0) * 2.4;
  float ridges = smoothstep(0.2, 0.97, cos(groove));
  float rim = 1.0 - smoothstep(0.004, 0.022, abs(radius - 0.48));
  col = mix(col, uAccent, wetClay * (0.085 + 0.13 * ridges) + rim * 0.085);
  col = mix(col, vec3(1.0, 0.964, 0.878), wetClay * smoothstep(0.35, 1.0, -sin(groove)) * 0.22);

  float dust = particles(q - drift * 0.4, 17.0, t * 0.44, 1.0, 0.04, 0.15, 0.027, 0.2);
  return mix(col, uAccent, light * dust * 0.32);
}

void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float t = uTime;
  vec2 par = (uCursor - 0.5) * 0.06;

  // Each ripple is the scene answering what the person just did, where they
  // did it, in the scene's own material. Every theme bends the scene like
  // water and leaves a ring; then the dark skies flare like a star, Ocean
  // rings twice, Glacier rings thin and six-sided like ice, Aurora sends up a
  // pillar of light, Forest lets out fireflies, Ember throws sparks, Sakura
  // drops petals, and the paper themes take a blot of ink.
  vec2 warp = vec2(0.0);
  vec3 glow = vec3(0.0);
  float ink = 0.0;
  float aspect = uRes.x / uRes.y;
  bool paper = uTheme == 8 || uTheme == 9;
  for (int i = 0; i < 4; i++) {
    vec4 r = uRipple[i];
    if (r.w <= 0.0) continue;
    vec2 d = p - (r.xy - 0.5) * vec2(aspect, 1.0);
    float dist = length(d);
    float age = r.z;
    float seed = uRippleMeta[i].z;
    float effect = uRippleMeta[i].w;
    float echoFade = effect > 0.0 ? 1.0 - smoothstep(0.35, 1.0, age) : 0.0;
    if (effect == 1.0) {
      if (dist < 0.15) {
        vec2 moon = d - vec2(0.052, 0.085) * (1.0 - exp(-age * 4.0));
        float disk = 1.0 - smoothstep(0.019, 0.022, length(moon));
        float cut = smoothstep(0.018, 0.022, length(moon - vec2(0.009, 0.007)));
        float halo = exp(-dot(moon, moon) * 410.0);
        glow += mix(uAccent, uText, 0.7) * echoFade * (0.52 * disk * cut + 0.15 * halo);
      }
      continue;
    }
    if (effect == 2.0) {
      if (dist < 0.18) {
        float flakes = 0.0;
        for (int k = 0; k < 7; k++) {
          float fk = float(k);
          vec2 at = vec2((fk - 3.0) * 0.026, 0.06 + 0.023 * cos(fk * 2.3 + seed));
          at *= min(1.0, age * 3.8);
          at += vec2(sin(age * 3.0 + fk) * 0.007, -age * age * 0.105);
          vec2 q = d - at;
          flakes += exp(-dot(q, q) * (26000.0 + fk * 1900.0));
        }
        glow += mix(uAccent2, uText, 0.7) * min(1.0, flakes) * echoFade * 0.75 * smoothstep(0.0, 0.12, age);
      }
      continue;
    }
    float radius = age * uRippleMeta[i].y;
    float width = 0.014 + age * 0.045;
    if (uTheme == 4) {
      // Ice: a thin ring with six faint facets.
      radius *= 1.0 + 0.045 * cos(6.0 * atan(d.y, d.x) + seed * 6.28);
      width *= 0.5;
    }
    float band = (dist - radius) / width;
    float ring = exp(-band * band);
    if (uTheme == 3) {
      float band2 = (dist - radius * 0.62) / width;
      ring += 0.6 * exp(-band2 * band2);
    }
    float fade = exp(-age * 2.2);
    vec2 dir = dist > 0.0001 ? d / dist : vec2(0.0);
    float bend = uTheme == 3 ? 0.02 : paper ? 0.004 : 0.012;
    warp -= dir * band * ring * fade * r.w * bend;
    vec3 tint = uRippleMeta[i].x < 0.5 ? uAccent : uRippleMeta[i].x < 1.5 ? uAccent2 : mix(uAccent, uText, 0.6);

    if (paper) {
      // A blot that spreads into the fibres and gathers at its edge as it dries.
      bool inkEcho = effect == 3.0;
      float reach = 0.035 + (inkEcho ? 0.085 : 0.075) * (1.0 - exp(-age * 2.6)) * min(r.w, 1.6);
      // Outside the blot only the faint ring can contribute.
      if (dist > reach + 0.06) {
        ink += r.w * ring * 0.08 * (inkEcho ? echoFade : exp(-age * 1.5));
        continue;
      }
      float edge = dist + (vnoise(d * 40.0 + seed * 17.0) - 0.5) * (inkEcho ? 0.04 : 0.028);
      float blot = 1.0 - smoothstep(reach * 0.45, reach, edge);
      float tide = (edge - reach * 0.9) / 0.009;
      ink += r.w * (blot * 0.22 + exp(-tide * tide) * 0.2 + ring * 0.08) * (inkEcho ? echoFade : exp(-age * 1.5));
      continue;
    }

    float ringAmt = (uTheme == 5 || uTheme == 6 || uTheme == 7) ? 0.07 : uTheme == 3 ? 0.32 : 0.2;
    // Ocean's rings are foam, paler than its deep accent.
    if (uTheme == 3) tint = mix(tint, vec3(0.82, 0.95, 1.0), 0.55);
    float spark = exp(-dist * dist * 600.0) * exp(-age * 8.0);
    float afterglow = effect == 4.0 ? exp(-dist * dist * 280.0) * echoFade * 0.18 : 0.0;
    glow += tint * r.w * (ring * fade * ringAmt + spark * 0.45 + afterglow);

    if (uTheme <= 1) {
      // A four-point flare at the origin, like a star catching.
      float flare = exp(-abs(d.x) * 260.0 - d.y * d.y * 2600.0) + exp(-abs(d.y) * 260.0 - d.x * d.x * 2600.0);
      glow += mix(tint, uText, 0.5) * r.w * flare * exp(-age * 5.0) * 0.5;
    } else if (uTheme == 2) {
      // A pillar of light that climbs and thins.
      float w = 0.01 + age * 0.03;
      float top = age * 0.5;
      float pillar = exp(-d.x * d.x / (w * w)) * smoothstep(-0.01, 0.02, d.y) * (1.0 - smoothstep(top - 0.06, top, d.y));
      glow += mix(uAccent2, uAccent, clamp(d.y * 3.0, 0.0, 1.0)) * r.w * pillar * fade * 0.28;
    } else if (uTheme >= 5 && uTheme <= 7 && dist < (uTheme == 6 ? 0.6 : 0.23)) {
      // Seven motes thrown from the origin: sparks rise and fall, petals
      // drift down turning, fireflies wander up and blink.
      float motes = 0.0;
      for (int k = 0; k < 7; k++) {
        float fk = float(k);
        vec2 h = hash22(vec2(seed * 91.7 + fk * 13.1, fk * 7.3 + seed * 3.1));
        vec2 at;
        vec2 q;
        float size;
        if (uTheme == 6) {
          float a = 1.5708 + (h.x - 0.5) * 2.2;
          at = vec2(cos(a), sin(a)) * (0.22 + h.y * 0.32) * age + vec2(0.0, -0.42 * age * age);
          q = d - at;
          size = 9000.0;
        } else if (uTheme == 7) {
          float a = h.x * 6.2832;
          at = vec2(cos(a), sin(a)) * (0.04 + 0.08 * h.y) * (1.0 - exp(-age * 3.0)) + vec2(sin(age * 2.4 + fk) * 0.016, -0.055 * age);
          q = rot(d - at, age * 1.8 + fk) * vec2(1.0, 2.3);
          size = 5200.0;
        } else {
          float a = h.x * 6.2832;
          at = vec2(cos(a), sin(a)) * (0.03 + 0.07 * h.y) * (1.0 - exp(-age * 2.0)) + vec2(sin(age * 1.7 + fk * 2.0) * 0.022, 0.06 * age);
          q = d - at;
          size = 7000.0;
        }
        float b = exp(-dot(q, q) * size);
        if (uTheme == 5) b *= 0.55 + 0.45 * sin(age * 9.0 + fk * 2.3);
        motes += b;
      }
      vec3 moteTint = uTheme == 6 ? mix(uAccent, vec3(1.0, 0.78, 0.38), 0.55)
        : uTheme == 7 ? mix(uAccent, vec3(1.0, 0.88, 0.92), 0.45)
        : mix(uAccent2, vec3(0.92, 1.0, 0.55), 0.45);
      glow += moteTint * r.w * motes * exp(-age * 1.4) * 0.75;
    }
  }
  p += warp;

  vec3 col;
  if (uTheme == 0) col = sceneVoid(p, uv, t, par);
  else if (uTheme == 1) col = sceneCosmic(p, uv, t, par);
  else if (uTheme == 2) col = sceneAurora(p, uv, t, par);
  else if (uTheme == 3) col = sceneOcean(p, uv, t, par);
  else if (uTheme == 4) col = sceneGlacier(p, uv, t, par);
  else if (uTheme == 5) col = sceneForest(p, uv, t, par);
  else if (uTheme == 6) col = sceneEmber(p, uv, t, par);
  else if (uTheme == 7) col = sceneSakura(p, uv, t, par);
  else if (uTheme == 9) col = sceneClay(p, t, par);
  else col = sceneWashi(p, uv, t, par);

  vec2 cp = (uCursor - 0.5) * vec2(uRes.x / uRes.y, 1.0);
  if (uTheme == 8 || uTheme == 9) {
    // Paper takes light differently: the cursor lifts it a little and the
    // edges age, but nothing is added on top.
    col = mix(col, vec3(1.0), 0.06 * exp(-5.0 * length(p - cp)));
    col *= 1.0 - 0.1 * smoothstep(0.3, 1.0, length(uv - 0.5) * 1.25);
    // On paper a ripple is ink: sumi on Washi, red slip on Clay.
    vec3 inkColor = uTheme == 9 ? mix(uAccent, uText, 0.3) : mix(uText, uAccent, 0.12);
    col = mix(col, inkColor, clamp(ink, 0.0, 0.42));
  } else {
    // Cursor light, vignette, typing energy.
    col += uAccent * 0.07 * exp(-5.0 * length(p - cp));
    col *= 1.0 - 0.42 * smoothstep(0.3, 1.0, length(uv - 0.5) * 1.25);
    col *= 1.0 + 0.07 * uEnergy;
    col += glow;
  }
  // A dither against banding.
  col += (hash12(gl_FragCoord.xy + fract(t)) - 0.5) * (1.6 / 255.0);
  fragColor = vec4(max(col, 0.0), 1.0);
}`;
