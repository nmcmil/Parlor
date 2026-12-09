// Builds src/skin/*.css from skin-src/ (expanding %name to Discord's classes), plus the Figtree font CSS for both
// the skin (data URIs: the Discord page cannot load our files) and the chrome, and the chrome's Lucide icons.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(ROOT, 'skin-src'), OUT = path.join(ROOT, 'src', 'skin'), CHROME = path.join(ROOT, 'src', 'chrome');
const A = f => path.join(ROOT, 'assets', f);
fs.mkdirSync(OUT, { recursive: true });

const PARLOR_ICON = encodeURIComponent(fs.readFileSync(A('parlor.svg'), 'utf8').replace(/\s+/g, ' '));
const sel = JSON.parse(fs.readFileSync(path.join(SRC, 'selectors.json'), 'utf8'));
const expand = css => css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/%([A-Za-z]+)/g, (m, k) => {
  if (k === 'ParlorIcon') return PARLOR_ICON;
  const v = sel[k]; if (!v) throw new Error(`unknown part %${k}`);
  if (v._raw) return v._raw;
  const parts = [v.cls && `.${v.cls.replace(/([^\w-])/g, '\\$1')}`, v.prefix && `[class^="${v.prefix}"]`, v.prefix && `[class*=" ${v.prefix}"]`].filter(Boolean);
  return parts.length === 1 ? parts[0] : `:is(${parts.join(', ')})`;
});
/* Inside :has(), class-substring tests ([class*=], [class^=], %name's prefix fallback) make Chromium restyle the whole
   page on every class change anywhere (~10 ms per rule on an ARM laptop). There they become exact classes: the hashed
   name itself, or skin-src/classes.json. */
const cls = JSON.parse(fs.readFileSync(path.join(SRC, 'classes.json'), 'utf8'));
const dot = c => '.' + c.replace(/([^\w-])/g, '\\$1');
const exact = (p, where) => {
  if (/_[A-Za-z0-9-]{6}$/.test(p)) return dot(p);
  const l = cls[p]; if (!l?.length) throw new Error(`${where}: no exact class for [class*="${p}"] inside :has(); add it to classes.json`);
  return l.length === 1 ? dot(l[0]) : `:is(${l.map(dot).join(', ')})`;
};
const fastHas = (css, where) => {
  let out = '', i = 0;
  for (;;) {
    const j = css.indexOf(':has(', i); if (j < 0) return out + css.slice(i);
    let d = 0, k = j + 4;
    for (; k < css.length; k++) { if (css[k] === '(') d++; else if (css[k] === ')' && --d === 0) break; }
    const arg = css.slice(j + 5, k).replace(/%([A-Za-z]+)/g, (m, n) => { const v = sel[n]; if (!v?.cls || v._raw) throw new Error(`${where}: %${n} inside :has() needs an exact cls`); return dot(v.cls); })
      .replace(/\[class[*^]="([^"]+)"\]/g, (m, p) => exact(p, where));
    if (/\[class/.test(arg)) throw new Error(`${where}: class test left inside :has(${arg})`);
    out += css.slice(i, j) + ':has(' + arg + ')'; i = k + 1;
  }
};
/* Chromium files a rule under the rightmost part of its selector. A class-substring test there lands in the "class
   attribute" bucket that every new element is checked against, so menus, tooltips and Settings were slow to open
   (~35 ms extra per insert on an ARM laptop). In each selector's rightmost compound one substring test becomes exact
   classes from classes.json (a list is split into one selector per class), and a rightmost :is() list is split.
   Ancestors get exact single classes where there is one, so the ancestor filter can reject early. Prefixes never seen
   in Discord's loaded code keep the substring. */
const BUCKET_MAX = 60;
const splitTop = (s, ch) => { const o = []; let d = 0, q = '', b = 0, st = 0;
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (q) { if (c === q && s[i - 1] !== '\\') q = ''; continue; }
    if (c === '"' || c === "'") q = c; else if (c === '(') d++; else if (c === ')') d--; else if (c === '[') b++; else if (c === ']') b--;
    else if (c === ch && !d && !b) { o.push(s.slice(st, i)); st = i + 1; } }
  o.push(s.slice(st)); return o; };
const rightmostStart = s => { let d = 0, q = '', b = 0, last = 0;
  for (let i = 0; i < s.length; i++) { const c = s[i];
    if (q) { if (c === q && s[i - 1] !== '\\') q = ''; continue; }
    if (c === '"' || c === "'") q = c; else if (c === '(') d++; else if (c === ')') d--; else if (c === '[') b++; else if (c === ']') b--;
    else if (!d && !b && (c === ' ' || c === '>' || c === '+' || c === '~')) last = i + 1; }
  return last; };
const stats = { exact: 0, split: 0, kept: 0, anc: 0 };
const NAME_IS = /:is\((\.[\w\\-]+), \[class\^="[^"]+"\], \[class\*=" [^"]+"\]\)/g;
const exactList = p => /_[A-Za-z0-9-]{6}$/.test(p) ? [p] : cls[p];
const depthAt = (str, off) => { let d = 0; for (let i = 0; i < off; i++) { if (str[i] === '(') d++; else if (str[i] === ')') d--; } return d; };
const topLevel = t => t.replace(/\([^()]*(\([^()]*(\([^()]*\))*[^()]*\))*[^()]*\)/g, '()');
/* ancestors: an exact single class (not a substring or an :is list) lets Chromium's ancestor filter skip the rule */
const tighten = part => part.replace(NAME_IS, '$1').replace(/\[class[*^]="\s?([^"]+)"\]/g, (m, p, off, str) => {
  if (depthAt(str, off)) return m; const l = exactList(p); if (l?.length === 1) { stats.anc++; return dot(l[0]); } return m; });
const bucketSel = sel => {
  const s0 = sel.trim(), at = rightmostStart(s0), head = tighten(s0.slice(0, at));
  let tail = s0.slice(at).replace(NAME_IS, '$1');
  if (/[.#]/.test(topLevel(tail))) return [head + tail];                 /* class or id bucket */
  /* a rightmost :is(a, b) of simple parts: one selector per part, each indexed on its own */
  const im = [...tail.matchAll(/:is\(/g)].find(m => !depthAt(tail, m.index));
  if (im) { let d = 0, k = im.index + 3; for (; k < tail.length; k++) { if (tail[k] === '(') d++; else if (tail[k] === ')' && --d === 0) break; }
    const args = splitTop(tail.slice(im.index + 4, k), ',').map(x => x.trim()), pre = tail.slice(0, im.index), post = tail.slice(k + 1);
    if (args.every(x => !/[\s>+~]/.test(topLevel(x)))) {
      const out = [];
      for (const x of args) { const tagX = /^[a-z]/i.test(x), tagP = /^[a-z]/i.test(pre);
        if (tagX && tagP) return [head + tail];
        out.push(...bucketSel(head + (tagX ? x + pre : pre + x) + post)); }
      stats.split++; return out; } }
  const tests = [...tail.matchAll(/\[class[*^]="\s?([^"]+)"\]/g)].filter(m => !depthAt(tail, m.index));
  let best = null;
  for (const m of tests) { const l = exactList(m[1]); if (l?.length && l.length <= BUCKET_MAX && (!best || l.length < best.l.length)) best = { m, l }; }
  if (!best) { if (tests.length) stats.kept++; return [head + tail]; }
  const pre = tail.slice(0, best.m.index), post = tail.slice(best.m.index + best.m[0].length);
  if (best.l.length === 1) stats.exact++; else stats.split++;
  return best.l.map(c => head + pre + dot(c) + post);
};
const bucket = css => { let out = '', i = 0, depth = 0, stack = [];
  /* walk blocks; transform style-rule preludes (not at-rules, not keyframe steps) */
  for (;;) {
    const open = css.indexOf('{', i), close = css.indexOf('}', i);
    if (open < 0 && close < 0) return out + css.slice(i);
    if (close >= 0 && (open < 0 || close < open)) { out += css.slice(i, close + 1); i = close + 1; stack.pop(); continue; }
    const prelude = css.slice(i, open), lead = prelude.match(/^\s*/)[0], body = prelude.trim();
    const inKeyframes = stack.includes('kf');
    if (body.startsWith('@')) stack.push(/^@(-webkit-)?keyframes/.test(body) ? 'kf' : 'at');
    else stack.push('rule');
    const sel = body.startsWith('@') || inKeyframes ? body : splitTop(body, ',').flatMap(bucketSel).join(', ');
    out += lead + sel + ' {'; i = open + 1;
  }
};
for (const f of ['base.css', 'dark.css', 'light.css', 'phone.css', 'phone-list.css', 'phone-page.css', 'handheld.css', 'handheld-list.css', 'handheld-page.css'])
  fs.writeFileSync(path.join(OUT, f), `/* generated from skin-src/${f}; edit there */\n` + bucket(expand(fastHas(fs.readFileSync(path.join(SRC, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), f))));

// Figtree (SIL OFL), latin + latin-ext, normal + italic.
const ranges = { latin: 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
  'latin-ext': 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C0, U+2113, U+2C60-2C7F, U+A720-A7FF' };
const face = (style, sub, src) => `@font-face { font-family: Figtree; font-style: ${style}; font-weight: 300 900; font-display: block; src: local('Figtree'), ${src} format('woff2'); unicode-range: ${ranges[sub]}; }`;
const files = [['normal', 'latin', 'figtree-latin.woff2'], ['normal', 'latin-ext', 'figtree-latin-ext.woff2'], ['italic', 'latin', 'figtree-italic-latin.woff2'], ['italic', 'latin-ext', 'figtree-italic-latin-ext.woff2']];
fs.writeFileSync(path.join(OUT, 'fonts.css'), '/* generated: Figtree (SIL OFL 1.1) */\n' + files.map(([s, r, f]) => face(s, r, `url(data:font/woff2;base64,${fs.readFileSync(A(f)).toString('base64')})`)).join('\n'));
fs.writeFileSync(path.join(CHROME, 'fonts.css'), '/* generated: Figtree (SIL OFL 1.1) */\n' + files.map(([s, r, f]) => face(s, r, `url(../../assets/${f})`)).join('\n'));

// Lucide (ISC): masks for Discord's chrome buttons, inline SVG for ours. Stroke 1.6 per LumaUI.
const lucide = spec => { const [n, w = '1.6'] = spec.split('@'); return fs.readFileSync(A(`lucide/${n}.svg`), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/\s+/g, ' ').replace(/stroke-width="[\d.]+"/, `stroke-width="${w}"`).trim(); };   /* name@width for a heavier stroke */
const icons = JSON.parse(fs.readFileSync(path.join(SRC, 'icons.json'), 'utf8'));
let css = '/* generated from skin-src/icons.json: Lucide (ISC) on Discord\'s chrome buttons, keyed by aria-label */\n';
for (const [sel, n] of Object.entries(icons._sel || {})) {
  const uri = `url("data:image/svg+xml;utf8,${encodeURIComponent(lucide(n).replace('stroke="currentColor"', 'stroke="black"'))}")`;
  css += `${sel} { -webkit-mask: ${uri} center / 100% no-repeat !important; background-color: currentColor !important; }\n${sel} > * { visibility: hidden; }\n`;
}
for (const [label, n] of Object.entries(icons)) {
  if (label === '_' || label === '_sel') continue;
  const uri = `url("data:image/svg+xml;utf8,${encodeURIComponent(lucide(n).replace('stroke="currentColor"', 'stroke="black"'))}")`;
  const s = `[aria-label="${label}"]:is(button, a, [role="button"], [role="switch"], [role="link"], [role="treeitem"]) svg:not([class*="mask"]):not(:has(foreignObject))`;
  css += `${s} { -webkit-mask: ${uri} center / 100% no-repeat; background-color: currentColor; }\n${s} > * { visibility: hidden; }\n`;
}
fs.writeFileSync(path.join(OUT, 'icons.css'), css);
const chromeIcons = ['chevron-left', 'minus', 'maximize-2', 'minimize-2', 'x', 'file'];
fs.writeFileSync(path.join(CHROME, 'icons.js'), '/* generated: Lucide (ISC) */\nwindow.LUCIDE = ' + JSON.stringify(Object.fromEntries(chromeIcons.map(n => [n, lucide(n).replace('<svg', '<svg class="i" aria-hidden="true"').replace(/ width="24"| height="24"/g, '')]))) + ';\n');
console.log("skin built:", fs.readdirSync(OUT).join(" "), JSON.stringify(stats));
