/**
 * Build-time light theme.
 *
 * The stylesheets were drawn for a dark canvas and carry hundreds of literal
 * colours. Rather than fork every rule, this PostCSS plugin rewrites each
 * literal colour in a colour-bearing declaration to a custom property:
 *
 *   color: #81818d   ->   color: var(--lt-81818dff)
 *
 * and appends one block per stylesheet that defines each property twice:
 * its original value on `:root`, and a light counterpart on
 * `:root[data-color-mode="light"]`. Selectors, specificity and the cascade
 * are untouched, so a rule that wins in dark mode still wins in light mode.
 *
 * The light value comes from remapping lightness in OKLCH: dark surfaces turn
 * pale, light text turns dark, accents darken enough to read on white and keep
 * their hue. Translucent dark shadows stay dark but lighter, because a shadow
 * inverted to white would vanish.
 *
 * Text colours use their own `--ltc-*` properties so dim gray copy can be
 * lifted a little in dark mode (readableText) without touching surfaces.
 *
 * Bare HSL channel triplets (`--background: 240 10% 4%`, the shadcn
 * convention) get the same treatment through `--lth-*` properties.
 *
 * Colours the plugin cannot see (inline styles, canvas, SVG attributes in
 * TSX) must use the CSS variables directly.
 */

const LIGHT_ROOT = ':root[data-color-mode="light"]';

// Declarations whose value may carry a colour. Masks are left alone: they
// read alpha, not colour, and remapping would only add noise.
const COLOR_PROP =
  /^(color|background(-color|-image)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-color)?|outline(-color)?|box-shadow|text-shadow|filter|-webkit-filter|fill|stroke|stop-color|caret-color|accent-color|scrollbar-color|column-rule(-color)?|text-decoration(-color)?|text-emphasis(-color)?|-webkit-text-fill-color|-webkit-text-stroke(-color)?|--.+)$/;
const SHADOW_PROP = /^(box-shadow|text-shadow|filter|-webkit-filter)$/;
const TEXT_PROP = /^(color|-webkit-text-fill-color)$/;

const NAMED = {
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
};

const TOKEN =
  /#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?)\([^()]*\)|(?<![\w-])(?:black|white|red)(?![\w-])/g;
const TRIPLET = /^\s*(-?[\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%\s*$/;

// ---------------------------------------------------------------- parsing

function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

function parseHex(hex) {
  let h = hex.slice(1);
  if (h.length === 3 || h.length === 4) h = [...h].map((c) => c + c).join("");
  if (h.length !== 6 && h.length !== 8) return null;
  const n = (i) => parseInt(h.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
}

function channel(raw, scale) {
  const s = raw.trim();
  if (s.endsWith("%")) return (parseFloat(s) / 100) * scale;
  return parseFloat(s);
}

function alpha(raw) {
  if (raw === undefined) return 1;
  const s = raw.trim();
  return s.endsWith("%") ? parseFloat(s) / 100 : parseFloat(s);
}

function hslToRgb(h, s, l) {
  const hue = (((h % 360) + 360) % 360) / 360;
  const f = (n) => {
    const k = (n + hue * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function rgbToHsl(r, g, b) {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h * 60, s, l];
}

/** Parses one colour token to [r, g, b, a] (0–255, alpha 0–1), or null. */
function parseColor(token) {
  const t = token.toLowerCase();
  if (t.startsWith("#")) return parseHex(t);
  if (NAMED[t]) return NAMED[t];
  const fn = /^(rgba?|hsla?)\((.*)\)$/.exec(t);
  if (!fn) return null;
  const [, name, body] = fn;
  // Both `rgba(1, 2, 3, .5)` and `rgb(1 2 3 / .5)`.
  const [main, slashAlpha] = body.split("/");
  const parts = main.split(/[\s,]+/).filter(Boolean);
  if (parts.length < 3) return null;
  const a = alpha(slashAlpha ?? parts[3]);
  if (name.startsWith("rgb")) {
    return [channel(parts[0], 255), channel(parts[1], 255), channel(parts[2], 255), a];
  }
  const [r, g, b] = hslToRgb(parseFloat(parts[0]), parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100);
  return [r, g, b, a];
}

// ---------------------------------------------------------------- OKLCH

const toLinear = (c) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

function rgbToOklch([r, g, b]) {
  const [lr, lg, lb] = [toLinear(r), toLinear(g), toLinear(b)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

function oklchToLinear([L, C, H]) {
  const A = C * Math.cos(H);
  const B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/** Back to sRGB, shedding chroma until the colour is in gamut. */
function oklchToRgb([L, C, H]) {
  const inGamut = (rgb) => rgb.every((v) => v >= -0.0005 && v <= 1.0005);
  let lin = oklchToLinear([L, C, H]);
  if (!inGamut(lin)) {
    let lo = 0;
    let hi = C;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinear([L, mid, H]))) lo = mid;
      else hi = mid;
    }
    lin = oklchToLinear([L, lo, H]);
  }
  return lin.map((v) => clamp(fromLinear(clamp(v, 0, 1)), 0, 255));
}

function curve(points, x) {
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i];
    const [x0, y0] = points[i - 1];
    if (x <= x1) return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
  }
  return points[points.length - 1][1];
}

// Lightness in -> lightness out. Neutrals invert around the middle; the
// middle band (muted text) lands dark enough to keep ~4.5:1 on white.
const NEUTRAL = [
  [0, 1],
  [0.14, 0.992],
  [0.18, 0.975],
  [0.22, 0.955],
  [0.27, 0.925],
  [0.32, 0.885],
  [0.4, 0.79],
  [0.5, 0.6],
  [0.6, 0.5],
  [0.7, 0.43],
  [0.8, 0.34],
  [0.9, 0.26],
  [1, 0.18],
];
// Accents: deep tinted surfaces turn to pale tints; bright accents darken so
// they still read as text on white.
const CHROMATIC = [
  [0, 0.99],
  [0.2, 0.965],
  [0.3, 0.925],
  [0.45, 0.8],
  [0.55, 0.64],
  [0.65, 0.56],
  [0.75, 0.52],
  [0.85, 0.47],
  [1, 0.4],
];

/** The light-mode counterpart of one colour. */
export function lightColor([r, g, b, a], shadow = false) {
  if (a === 0) return [r, g, b, a];
  const [L, C, H] = rgbToOklch([r, g, b]);
  // A translucent shadow keeps its colour; dark ones fade, light highlights
  // simply disappear against the light surface.
  if (shadow && a < 1) {
    if (C < 0.04) return [r, g, b, L < 0.5 ? a * 0.4 : a];
    const [nr, ng, nb] = oklchToRgb([curve(CHROMATIC, L), C, H]);
    return [nr, ng, nb, a * 0.6];
  }
  const w = clamp((C - 0.02) / 0.04, 0, 1);
  const L2 = curve(NEUTRAL, L) * (1 - w) + curve(CHROMATIC, L) * w;
  const C2 = L2 > 0.9 ? C * 0.55 : C;
  const [nr, ng, nb] = oklchToRgb([L2, C2, H]);
  return [nr, ng, nb, a < 1 ? Math.min(1, a * 1.1) : a];
}

/**
 * Dark-mode readability floor for text. The reference design set a lot of
 * small copy in grays that sit too close to the near-black canvas; mid grays
 * move a third of the way toward a comfortable reading gray. Only text gets
 * this, so a surface that happens to share the hex keeps its depth.
 */
export function readableText([r, g, b, a]) {
  const [L, C, H] = rgbToOklch([r, g, b]);
  if (C >= 0.04 || L < 0.3 || L >= 0.68) return [r, g, b, a];
  const [nr, ng, nb] = oklchToRgb([L + (0.68 - L) * 0.33, C, H]);
  return [nr, ng, nb, a];
}

// ---------------------------------------------------------------- output

const hex2 = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0");
const round = (v, d = 3) => Number(v.toFixed(d));

function format([r, g, b, a]) {
  if (a >= 1) return `#${hex2(r)}${hex2(g)}${hex2(b)}`;
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${round(a)})`;
}

function key([r, g, b, a]) {
  return `${hex2(r)}${hex2(g)}${hex2(b)}${hex2(a * 255)}`;
}

function formatTriplet([r, g, b]) {
  const [h, s, l] = rgbToHsl(r, g, b);
  return `${round(h, 1)} ${round(s * 100, 1)}% ${round(l * 100, 1)}%`;
}

// Strings and url() payloads may hold `#` or colour words that are not colours.
function maskOpaque(value) {
  const held = [];
  const masked = value.replace(/url\([^)]*\)|"[^"]*"|'[^']*'/g, (m) => {
    held.push(m);
    return `\u0000${held.length - 1}\u0000`;
  });
  return { masked, restore: (s) => s.replace(/\u0000(\d+)\u0000/g, (_, i) => held[Number(i)]) };
}

function inLightRule(node) {
  for (let p = node.parent; p; p = p.parent) {
    if (p.type === "rule" && /data-color-mode=["']?light/.test(p.selector)) return true;
  }
  return false;
}

/** @type {import("postcss").PluginCreator<void>} */
export default function lightTheme() {
  return {
    postcssPlugin: "meantime-light-theme",
    prepare() {
      const dark = new Map();
      const light = new Map();
      return {
        Declaration(decl) {
          if (!COLOR_PROP.test(decl.prop)) return;
          if (decl.value.includes("var(--lt")) return;
          // A rule written for light mode already holds light colours;
          // remapping them again turned pale values dark.
          if (inLightRule(decl)) return;
          const isCustom = decl.prop.startsWith("--");

          const triplet = isCustom ? TRIPLET.exec(decl.value) : null;
          if (triplet) {
            const [h, s, l] = triplet.slice(1).map(Number);
            const rgb = hslToRgb(h, s / 100, l / 100);
            const name = `--lth-${key([...rgb, 1])}`;
            dark.set(name, decl.value.trim());
            light.set(name, formatTriplet(lightColor([...rgb, 1])));
            decl.value = `var(${name})`;
            return;
          }

          const shadow = SHADOW_PROP.test(decl.prop);
          const text = TEXT_PROP.test(decl.prop);
          const { masked, restore } = maskOpaque(decl.value);
          let changed = false;
          const next = masked.replace(TOKEN, (token) => {
            const rgba = parseColor(token);
            if (!rgba || rgba.some((v) => Number.isNaN(v)) || rgba[3] === 0) return token;
            const name = `--lt${shadow ? "s" : text ? "c" : ""}-${key(rgba)}`;
            dark.set(name, format(text ? readableText(rgba) : rgba));
            light.set(name, format(lightColor(rgba, shadow)));
            changed = true;
            return `var(${name})`;
          });
          if (changed) decl.value = restore(next);
        },
        OnceExit(root, { Rule }) {
          if (dark.size === 0) return;
          // Generated nodes borrow the stylesheet's source; without one Vite
          // warns that a plugin parsed CSS without a `from` file.
          const source = root.source;
          const block = (selector, map) => {
            const rule = new Rule({ selector, source });
            for (const [prop, value] of map) rule.append({ prop, value, source });
            return rule;
          };
          root.append(block(":root", dark), block(LIGHT_ROOT, light));
        },
      };
    },
  };
}
lightTheme.postcss = true;
