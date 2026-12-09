// Assembles dist/parlor-<ver>-linux-<arch>/: Electron's own dist (from the electron npm package, or
// ELECTRON_ZIP for another arch) with our app as resources/app.asar. The RPM spec takes this tree as-is.
// ASAR_ONLY=1 writes just dist/app.asar (the Flatpak brings Electron itself). The app ships only what runs:
// src/ (skin CSS has the fonts and icons baked in) and the three icons the window and tray show.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createPackageWithOptions } from '@electron/asar';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const arch = process.env.ARCH || ({ x64: 'x64', arm64: 'arm64' })[process.arch];
const asarOnly = process.env.ASAR_ONLY === '1';
const out = asarOnly ? path.join(ROOT, 'dist') : path.join(ROOT, 'dist', `parlor-${pkg.version}-linux-${arch}`);
if (!asarOnly) {
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(out, { recursive: true });
  const zip = process.env.ELECTRON_ZIP;
  if (zip) execFileSync('unzip', ['-q', zip, '-d', out]);
  else fs.cpSync(path.join(ROOT, 'node_modules', 'electron', 'dist'), out, { recursive: true });
  fs.renameSync(path.join(out, 'electron'), path.join(out, 'parlor'));
  fs.rmSync(path.join(out, 'resources', 'default_app.asar'), { force: true });
} else fs.mkdirSync(out, { recursive: true });

const stage = path.join(ROOT, 'dist', 'app-stage');
fs.rmSync(stage, { recursive: true, force: true }); fs.mkdirSync(stage, { recursive: true });
const keep = { name: pkg.name, productName: pkg.productName, version: pkg.version, main: pkg.main, desktopName: pkg.desktopName, license: pkg.license };
fs.writeFileSync(path.join(stage, 'package.json'), JSON.stringify(keep, null, 2));
fs.cpSync(path.join(ROOT, 'src'), path.join(stage, 'src'), { recursive: true });
fs.mkdirSync(path.join(stage, 'assets'));
for (const f of ['parlor-64.png', 'parlor-256.png', 'parlor-tray.png']) fs.copyFileSync(path.join(ROOT, 'assets', f), path.join(stage, 'assets', f));
const asar = asarOnly ? path.join(out, 'app.asar') : path.join(out, 'resources', 'app.asar');
await createPackageWithOptions(stage, asar, {});
fs.rmSync(stage, { recursive: true, force: true });
console.log(asarOnly ? asar : out);
