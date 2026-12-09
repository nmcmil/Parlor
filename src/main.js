'use strict';
/* Parlor: Discord's own web client in a LumaUI window.

   Safety boundary: the Discord page is loaded exactly as Discord serves it. Nothing here runs
   script in it, preloads into it, intercepts its requests or rewrites its traffic. The look is a user
   stylesheet (insertCSS). The window chrome is our own pages in separate views laid over the top bar. The
   shell only listens to what Chromium reports by itself: the page title, in-page navigation, notifications. */

const { app, BaseWindow, WebContentsView, nativeTheme, nativeImage, Tray, Menu, session, desktopCapturer, ipcMain, shell, screen } = require('electron');
const fs = require('fs');
const path = require('path');

const APP_ID = 'com.simplyluma.Parlor';
const START_URL = 'https://discord.com/app';
const TITLE_H = 46;            /* LumaUI .tbar height */
const PHONE_W = 560;           /* LumaUI: under 560 the room is a phone */
const WIN_R = 20;              /* LumaUI --r-win */
const LEFT_W = 132, RIGHT_W = 104;
const DEV = process.env.PARLOR_DEV === '1';
const PROBE = process.env.PARLOR_PROBE || '';   /* dev only: write a read-only DOM/style report to this file */

app.setName('Parlor');
migrateFromDiskord();
app.commandLine.appendSwitch('enable-features', 'WebRTCPipeWireCapturer');
/* Wayland input methods (text-input-v3): the on-screen keyboard on a phone, IMEs on a desktop */
app.commandLine.appendSwitch('enable-wayland-ime');
app.commandLine.appendSwitch('wayland-text-input-version', '3');
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }

const ROOT = path.join(__dirname, '..');
const SKIN = (DEV && process.env.PARLOR_SKIN_DIR) || path.join(__dirname, 'skin');   /* dev: hot-reload from a writable copy */
const ICON_PNG = path.join(ROOT, 'assets', 'parlor-256.png');
const TRAY_PNG = path.join(ROOT, 'assets', 'parlor-tray.png');

/* ── settings: one small JSON file, no settings window ── */
const settingsFile = () => path.join(app.getPath('userData'), 'parlor.json');
let settings = { closeToTray: true, bounds: null };
function loadSettings() { try { settings = { ...settings, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch {} }
function saveSettings() { try { fs.writeFileSync(settingsFile(), JSON.stringify(settings, null, 2)); } catch {} }

let win, dc, left, right, share, tray;
let quitting = false, unread = 0, phone = false, handheld = false, phoneState = 'list', lastPath = '', pending = [];
const cssKeys = new Map(), cssTexts = new Map();

/* A plain Chrome UA: the same string Chrome on Linux sends (and Vesktop), without the Electron/app tokens. */
const chromeUA = () => `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split('.')[0]}.0.0.0 Safari/537.36`;

/* ── the skin: CSS files inserted as a user stylesheet ── */
const read = f => { try { return fs.readFileSync(path.join(SKIN, f), 'utf8'); } catch { return ''; } };
/* One swap at a time per slot: two overlapping swaps would both remove the same old sheet and leave one of the new ones behind for good. */
/* Sheets belong to one document. Discord replaces its document while starting (login, reloads): an insert that lands on
   a document that is gone is dropped, a failed insert never stops the other slots, and the next dom-ready (or the
   did-finish-load check below) inserts again. */
let cssQueue = new Map();
let doc = 0, docReady = false;   /* insertCSS before dom-ready does not stick: until then nothing is inserted (dom-ready applies it all) */
function setCss(slot, text) {
  const swap = async () => {
    if (!dc || !docReady) return;
    if (cssTexts.get(slot) === text && (cssKeys.has(slot) || !text)) return;   /* unchanged: no swap, no restyle */
    const wc = dc.webContents, gen = doc, old = cssKeys.get(slot), t0 = DEV ? performance.now() : 0;
    let key = null;
    try { if (text) key = await wc.insertCSS(text, { cssOrigin: 'author' }); } catch { return; }
    if (DEV) console.log(`[css] ${slot} ${text.length} B insert ${Math.round(performance.now() - t0)} ms`);   /* dev only: swap timing */
    if (gen !== doc) return;
    if (key) cssKeys.set(slot, key); else cssKeys.delete(slot);
    cssTexts.set(slot, text);
    /* the phone's list/page sheet: the new one already wins, so the old one goes once the screen has settled (its
       removal restyles the page too, and should not land in the middle of opening a channel) */
    if (old && slot === 'state' && key) setTimeout(() => { if (gen === doc) wc.removeInsertedCSS(old).catch(() => {}); }, 1200);
    else if (old) await wc.removeInsertedCSS(old).catch(() => {});
  };
  const next = (cssQueue.get(slot) || Promise.resolve()).then(swap, swap).catch(() => {});
  cssQueue.set(slot, next);
  return next;
}
const mode = () => nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
async function applySkin() {
  await setCss('fonts', read('fonts.css'));
  await setCss('theme', read(`${mode()}.css`));
  await setCss('base', read('base.css'));
  await setCss('icons', read('icons.css'));
  await applyPhone();
}
/* The phone layout is three slots so a list/page change swaps only a small sheet: 'phone' and 'device' stay put, and
   'state' holds the list or page rules. Each state sheet sets every layout property the other one sets, so the new
   sheet (inserted last) wins at once and removing the old one changes nothing: no blank or shifting frame. */
async function applyPhone() {
  await setCss('phone', phone ? read('phone.css') : '');
  await setCss('device', handheld ? read('handheld.css') : '');   /* a phone's own window: no title strip, no outline */
  placeLeft();
  await setCss('state', phone ? read(`phone-${phoneState}.css`) + '\n' + (handheld ? read(`handheld-${phoneState}.css`) : '') : '');
  send('state', { phone, handheld, phoneState, mode: mode(), max: win?.isMaximized(), pending });
}

/* ── layout: Discord fills the window; our parts float over its top bar ── */
function layout() {
  if (!win) return;
  const { width: W, height: H } = win.getContentBounds();
  const wasPhone = phone; phone = W < PHONE_W;
  const r = handheld || win.isMaximized() || win.isFullScreen() ? 0 : WIN_R;   /* a handheld's window is the screen: square */
  dc.setBounds({ x: 0, y: 0, width: W, height: H }); dc.setBorderRadius(r);
  placeLeft();
  right.setBounds({ x: W - RIGHT_W, y: 0, width: RIGHT_W, height: TITLE_H }); right.setVisible(!handheld);   /* no window buttons on a handheld */
  const sw = pending.length ? Math.min(W - 2 * Math.max(LEFT_W, RIGHT_W) - 16, 170 + pending.length * 176) : 0;   /* cards + the hint, centred */
  share.setVisible(sw > 0);
  if (sw > 0) share.setBounds({ x: Math.round((W - sw) / 2), y: 0, width: sw, height: TITLE_H });
  if (wasPhone !== phone) { phoneState = 'list'; applyPhone(); } else send('state', { phone, handheld, phoneState, mode: mode(), max: win.isMaximized(), pending });
}
/* the left chrome part: the app's mark and name on a desktop; on a phone only Back, inside the conversation's header row */
function placeLeft() {
  if (!left) return;
  if (!handheld) return left.setBounds({ x: 0, y: 0, width: LEFT_W, height: TITLE_H });
  left.setVisible(phoneState === 'page');
  left.setBounds({ x: 4, y: 6, width: 44, height: 44 });
}
function send(ch, v) { for (const p of [left, right, share]) p?.webContents.send(ch, v); }

function chromeView(part) {
  const v = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'chrome', 'preload.js'), contextIsolation: true, sandbox: true } });
  v.setBackgroundColor('#00000000');
  v.webContents.loadFile(path.join(__dirname, 'chrome', 'chrome.html'), { query: { part } });
  return v;
}

/* A handheld (phone, small tablet): the shell owns the window, so the app fills the screen and draws no window buttons.
   Known from the device's chassis (device tree or machine-info, what hostnamed reports) or, failing that, from a
   screen no desktop has: shortest side under 600 logical px. */
function isHandheld() {
  const rd = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
  const chassis = (rd('/etc/machine-info').match(/^CHASSIS=["']?(\w+)/m) || [])[1] || rd('/sys/firmware/devicetree/base/chassis-type').replace(/\0/g, '').trim();
  if (chassis) return chassis === 'handset' || chassis === 'tablet';
  const { width, height } = screen.getPrimaryDisplay().size;
  return Math.min(width, height) < 600;
}

function createWindow() {
  handheld = isHandheld();
  const b = handheld ? screen.getPrimaryDisplay().workArea : settings.bounds || { width: 1180, height: 740 };
  win = new BaseWindow({ ...b, minWidth: handheld ? 0 : 360, minHeight: handheld ? 0 : 480, frame: false, transparent: true, backgroundColor: '#00000000',
    title: 'Parlor', icon: fs.existsSync(ICON_PNG) ? ICON_PNG : undefined, show: false });

  dc = new WebContentsView({ webPreferences: { partition: 'persist:parlor', contextIsolation: true, sandbox: true, spellcheck: true } });
  dc.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#202124' : '#eceef1');
  left = chromeView('left'); right = chromeView('right'); share = chromeView('share');
  for (const v of [dc, left, right, share]) win.contentView.addChildView(v);

  const wc = dc.webContents;
  wc.setUserAgent(chromeUA());
  wc.on('did-navigate', () => { doc++; docReady = false; cssKeys.clear(); cssTexts.clear(); cssQueue = new Map(); });   /* a new document has none of our sheets */
  wc.on('dom-ready', () => { docReady = true; applySkin(); });
  wc.on('did-finish-load', () => { if (!['fonts', 'theme', 'base', 'icons'].every(k => cssKeys.has(k))) applySkin(); });
  wc.on('page-title-updated', (_e, t) => { const m = /^\((\d+)\)/.exec(t); setUnread(m ? +m[1] : (/^[•·]/.test(t) ? -1 : 0)); });
  wc.on('did-navigate-in-page', (_e, url, main) => { if (main) onPath(new URL(url).pathname); });
  wc.on('did-navigate', (_e, url) => onPath(new URL(url).pathname));
  wc.setWindowOpenHandler(({ url }) => { openOutside(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!isDiscord(url)) { e.preventDefault(); openOutside(url); } });
  wc.loadURL(START_URL);
  if (DEV && process.env.PARLOR_SKIN_DIR) watchSkin();   /* only a writable skin folder can be watched (not the asar) */
  if (PROBE) wc.on('did-stop-loading', () => setTimeout(() => probe(false), 6000));   /* after a load: read-only report, never replayed steps */

  win.on('resize', layout); win.on('maximize', layout); win.on('unmaximize', layout);
  win.on('enter-full-screen', layout); win.on('leave-full-screen', layout);
  win.on('close', e => {
    if (!win.isMaximized() && !phone && !handheld) { settings.bounds = win.getBounds(); saveSettings(); }
    if (!quitting && settings.closeToTray && tray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
  win.on('focus', () => dc?.webContents.focus());
  nativeTheme.on('updated', async () => { dc.setBackgroundColor(mode() === 'dark' ? '#202124' : '#eceef1'); await applySkin(); });
  layout();
  win.show();
  if (handheld) { win.maximize(); setTimeout(() => win?.maximize(), 400); setTimeout(() => win?.maximize(), 1500); }   /* Wayland drops a maximize sent before the window is mapped */
  setTimeout(devSize, 600); setTimeout(devSize, 2500);
}

const isDiscord = u => { try { const h = new URL(u).hostname; return h === 'discord.com' || h.endsWith('.discord.com'); } catch { return false; } };
const openOutside = u => { if (/^https?:/.test(u) && !/^https:\/\/(\w+\.)?discord\.com\/app/.test(u)) shell.openExternal(u); };

/* Phone: the list first; a channel opened inside the same server shows the page. Switching servers stays on the list. */
function onPath(p) {
  const prev = lastPath; lastPath = p;
  if (!phone) return;
  const a = prev.split('/'), b = p.split('/');   /* /channels/<guild>/<channel> */
  /* a channel picked in the same place opens as a page; so does tapping the channel that is already open (Discord pushes its path again) */
  if (b[1] === 'channels' && b[3] && (a[2] === b[2] || b[2] === '@me') && (a[3] !== b[3] || phoneState === 'list')) { phoneState = 'page'; applyPhone(); }
}

function setUnread(n) {
  if (n === unread) return; unread = n;
  app.setBadgeCount(Math.max(0, n));
  tray?.setToolTip(n > 0 ? `Parlor, ${n} unread` : 'Parlor');
}

function showWindow() { if (!win) createWindow(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }

function createTray() {
  if (!fs.existsSync(TRAY_PNG)) return;
  tray = new Tray(nativeImage.createFromPath(TRAY_PNG));
  tray.setToolTip('Parlor');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Show Parlor', click: showWindow },
    { label: 'Keep running when closed', type: 'checkbox', checked: settings.closeToTray, click: i => { settings.closeToTray = i.checked; saveSettings(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', showWindow);
}

/* Share target: files handed to us (argv or a second launch) wait as cards in the title row. The user drags a card
   into a conversation; Discord's own uploader takes it from there. Nothing is sent by us. */
function takeFiles(argv) {
  const files = argv.filter(a => !a.startsWith('-') && path.isAbsolute(a) && fs.existsSync(a) && fs.statSync(a).isFile());
  if (!files.length) return;
  for (const f of files) if (!pending.some(p => p.path === f)) pending.push({ path: f, name: path.basename(f), size: fs.statSync(f).size });
  layout();
}

/* ── chrome IPC (our own pages only) ── */
ipcMain.on('win', (e, what) => {
  if (!win) return;
  if (what === 'min') win.minimize();
  else if (what === 'max') win.isMaximized() ? win.unmaximize() : win.maximize();
  else if (what === 'close') win.close();
  else if (what === 'back') { phoneState = 'list'; applyPhone(); }
});
ipcMain.on('share-drag', (e, file) => {
  if (!pending.some(p => p.path === file)) return;
  e.sender.startDrag({ file, icon: nativeImage.createFromPath(ICON_PNG).resize({ width: 32, height: 32 }) });
});
ipcMain.on('share-clear', (_e, file) => { pending = file ? pending.filter(p => p.path !== file) : []; layout(); });
ipcMain.handle('state', () => ({ phone, handheld, phoneState, mode: mode(), max: win?.isMaximized(), pending }));

/* ── dev helpers: never active in a normal start ── */
function watchSkin() {
  let t = 0;
  try { fs.watch(SKIN, () => { clearTimeout(t); t = setTimeout(async () => { await applySkin(); if (PROBE) setTimeout(() => probe(true), 1500); }, 120); }); } catch (e) { console.warn('skin watch off:', e.message); }
}
let stepsRun = Date.now();   /* a probe.js left from an earlier run is stale */
async function probe(fresh) {
  /* Report (dev only): which skin selectors match, computed styles and boxes.
     A probe.js in the dev skin dir may carry test steps (clicks); it runs once, right after it is written, and is never
     replayed on a later load or skin edit. Every other probe uses the read-only tools/probe.js and sends no input. */
  const dir = process.env.PARLOR_SKIN_DIR, own = dir && path.join(dir, 'probe.js'), m = own && fs.existsSync(own) ? fs.statSync(own).mtimeMs : 0;
  const steps = fresh && m > stepsRun; if (steps) stepsRun = m; else if (fresh) return;   /* a skin edit without new steps: nothing to report */
  const f = steps ? own : path.join(ROOT, 'tools', 'probe.js');
  if (!fs.existsSync(f)) return;   /* a release build carries no probe */
  let sel = {}; try { sel = JSON.parse(fs.readFileSync(path.join(ROOT, 'skin-src', 'selectors.json'), 'utf8')); } catch {}
  const js = `(${fs.readFileSync(f, 'utf8')})(${JSON.stringify(sel)})`;
  try { const r = await dc.webContents.executeJavaScript(js); if (r && typeof r === 'object') { r.gpu = app.getGPUFeatureStatus(); r.win = { max: win.isMaximized(), handheld, bounds: win.getBounds() }; } fs.writeFileSync(PROBE, JSON.stringify(r, null, 1));
    if (steps && r?.clickAt) { const [x, y] = r.clickAt, ev = type => dc.webContents.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 });
      win.focus(); dc.webContents.focus(); ev('mouseMove'); setTimeout(() => ev('mouseDown'), 80); setTimeout(() => ev('mouseUp'), 160); } }   /* dev only: a real click for the next probe */ catch (e) { fs.writeFileSync(PROBE, String(e)); }
  if (process.env.PARLOR_SHOT) dc.webContents.capturePage().then(i => fs.writeFileSync(process.env.PARLOR_SHOT, i.toPNG())).catch(() => {});   /* dev only: page snapshot */
}

app.on('second-instance', (_e, argv) => { takeFiles(argv.slice(1)); showWindow(); });
app.on('before-quit', () => { quitting = true; });
/* a session logout or `kill` sends SIGTERM: quit the normal way (Chromium's teardown on a raw signal trapped) */
for (const sig of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(sig, () => { quitting = true; app.quit(); });
app.on('window-all-closed', () => { if (!tray) app.quit(); });

/* dev only: PARLOR_SIZE=WxH forces the window size after launch (phone-size checks on a real desktop) */
function devSize() { const v = DEV && process.env.PARLOR_SIZE || '', m = /^(\d+)x(\d+)$/.exec(v); if (!win) return; if (v === 'max') return win.maximize(); if (!m) return; win.unmaximize(); win.setSize(+m[1], +m[2]); }
app.whenReady().then(() => {
  loadSettings();
  const ses = session.fromPartition('persist:parlor');
  const allowed = new Set(['notifications', 'media', 'display-capture', 'clipboard-sanitized-write', 'fullscreen', 'pointerLock', 'speaker-selection']);
  ses.setPermissionRequestHandler((wc, perm, cb, d) => cb(allowed.has(perm) && isDiscord(d.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((wc, perm, origin) => allowed.has(perm) && isDiscord(origin));
  /* Screen share: Chromium asks the desktop portal (PipeWire) to pick; we hand back what the user chose. Video only. */
  ses.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen', 'window'] }).then(s => cb(s[0] ? { video: s[0] } : {})).catch(() => cb({}));
  });
  createTray();
  createWindow();
  takeFiles(process.argv.slice(app.isPackaged ? 1 : 2));
});

/* Parlor was called Diskord before its first release: move that profile (settings and the signed-in session) over once.
   Electron may already have created an empty Parlor folder by the time this runs, so the move goes item by item into it
   whenever Parlor has no session of its own yet. Nothing has opened the session at this point. */
function migrateFromDiskord() {
  try {
    const now = app.getPath('userData'), old = path.join(path.dirname(now), 'Diskord');
    const session = d => fs.existsSync(path.join(d, 'Partitions', 'parlor')) || fs.existsSync(path.join(d, 'Partitions', 'diskord'));
    if (!fs.existsSync(old) || !session(old) || (fs.existsSync(now) && session(now))) return;
    fs.mkdirSync(now, { recursive: true });
    for (const name of fs.readdirSync(old)) {
      if (/^Singleton/.test(name) || fs.existsSync(path.join(now, name))) continue;
      fs.renameSync(path.join(old, name), path.join(now, name));
    }
    const rename = (a, b) => { if (fs.existsSync(path.join(now, a)) && !fs.existsSync(path.join(now, b))) fs.renameSync(path.join(now, a), path.join(now, b)); };
    rename('diskord.json', 'parlor.json');
    rename(path.join('Partitions', 'diskord'), path.join('Partitions', 'parlor'));
  } catch (e) { console.warn('profile move from Diskord failed:', e.message); }
}
