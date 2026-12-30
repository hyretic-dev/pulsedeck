// Erzeugt die Vorschaubilder (1200×630) der Blogbeiträge unter public/og/blog/<slug>.png aus Titel, Thema und Format,
// dazu das Standardbild public/og/pulsedeck.png (Startseite und alle Seiten ohne eigenes Bild).
// Nur Beiträge ohne vorhandenes Bild; mit --alle werden alle neu erzeugt. Braucht Playwright mit Chromium:
//   npx -y playwright@1 install chromium   (einmalig)
//   node scripts/og-bilder.mjs [--alle]
// PLAYWRIGHT_MODULE kann auf eine vorhandene Installation zeigen (z. B. /opt/node-tools/node_modules/playwright/index.mjs),
// CHROMIUM_PFAD auf ein installiertes Chromium (z. B. /usr/bin/chromium), wenn Playwright keinen eigenen Browser mitbringt.
// Schriften kommen aus node_modules (dieselben wie auf der Website) und werden eingebettet.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const wurzel = join(import.meta.dirname, '..');
const quelle = join(wurzel, 'src/content/blog');
const ziel = join(wurzel, 'public/og/blog');
const alle = process.argv.includes('--alle');

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const feld = (kopf, name) => new RegExp(`^${name}:\\s*"?(.*?)"?\\s*$`, 'm').exec(kopf)?.[1];
const schrift = (pfad) => readFileSync(join(wurzel, 'node_modules', pfad)).toString('base64');
const inter = schrift('@fontsource-variable/inter/files/inter-latin-opsz-normal.woff2');
const mono = schrift('@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2');

// Verläufe wie in src/styles/global.css; Themen wie in src/blog.ts
const VERLAUF = {
  rot: 'linear-gradient(135deg,#ff8a5c 0%,#ff4757 45%,#ff5fa2 100%)',
  violett: 'linear-gradient(135deg,#ff5fa2 0%,#b25bdc 50%,#4f6bed 100%)',
  teal: 'linear-gradient(135deg,#14bfa6 0%,#3aa6ee 55%,#4f6bed 100%)',
  sonne: 'linear-gradient(135deg,#ffd166 0%,#ff8a5c 55%,#ff5fa2 100%)',
};
const THEMA_VERLAUF = { Helferplanung: 'rot', Vereinsführung: 'violett', 'Software & Kommunikation': 'teal', 'Recht & Datenschutz': 'sonne', Neuigkeiten: 'rot' };
// Bildmarke wie src/components/Logo.astro (Höhe 44 px: Name 0,68 h = 30 px, Abstand 0,3 h)
const LOGO = '<svg height="44" width="70.46" viewBox="-1 0.4 45.8 28.6"><defs><linearGradient id="lv" gradientUnits="userSpaceOnUse" x1="-1" y1="0" x2="44.8" y2="0"><stop offset="0" stop-color="#ff8a5c"/><stop offset="0.5" stop-color="#ff4757"/><stop offset="1" stop-color="#ff5fa2"/></linearGradient></defs><path d="M1 19.6H3.6A3.2 3.2 0 0 0 6.8 16.4V13A3.2 3.2 0 0 1 13.2 13V16.4A3.2 3.2 0 0 0 19.6 16.4V9.6A3.2 3.2 0 0 1 26 9.6V16.4A3.2 3.2 0 0 0 32.4 16.4V5.6A3.2 3.2 0 0 1 35.6 2.4H35.8A7 7 0 0 1 35.8 16.4H32.4V27" fill="none" stroke="url(#lv)" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function html(titel, { label, fuss, verlauf = 'rot' }) {
  const groesse = titel.length > 75 ? 56 : titel.length > 50 ? 64 : 76;
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{font-family:'Inter';src:url(data:font/woff2;base64,${inter}) format('woff2');font-weight:100 900}
@font-face{font-family:'Geist Mono';src:url(data:font/woff2;base64,${mono}) format('woff2');font-weight:100 900}
body{margin:0;width:1200px;height:630px;background:#f6f5f3;font-family:'Inter',Arial,sans-serif;color:#181a1f;overflow:hidden;font-optical-sizing:auto}
.blatt{position:absolute;inset:36px;background:#fff;border-radius:40px;padding:56px 64px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between}
.k{display:flex;align-items:center;justify-content:space-between}
.logo{display:flex;align-items:center;gap:13.2px;font-size:29.9px;font-weight:700;letter-spacing:-.025em;line-height:1}
.mono{font-family:'Geist Mono',monospace;font-size:19px;font-weight:500;letter-spacing:2px;text-transform:uppercase;color:#5c5f66}
h1{font-size:${groesse}px;line-height:1.04;margin:0;font-weight:600;letter-spacing:-.035em;max-width:820px;text-wrap:balance}
.v{background:${VERLAUF.rot};-webkit-background-clip:text;background-clip:text;color:transparent;background-image:linear-gradient(90deg,#ff4757,#ff5fa2 50%,#b25bdc)}
.f{display:flex;align-items:flex-end;justify-content:space-between}
.punkt{width:150px;height:150px;border-radius:50%;background:${VERLAUF[verlauf]};position:absolute;right:64px;bottom:56px}
</style></head><body><div class="blatt">
<div class="k"><div class="logo">${LOGO}PulseDeck</div><div class="mono">${esc(label)}</div></div>
<h1>${titel}</h1>
<div class="f"><div class="mono">${esc(fuss)}</div></div>
<div class="punkt"></div>
</div></body></html>`;
}

const browser = await chromium.launch(process.env.CHROMIUM_PFAD ? { executablePath: process.env.CHROMIUM_PFAD } : {});
const seite = await browser.newPage({ viewport: { width: 1200, height: 630 } });
for (const datei of readdirSync(quelle).filter((f) => f.endsWith('.md'))) {
  const slug = datei.replace(/\.md$/, '');
  const pfad = join(ziel, `${slug}.png`);
  if (!alle && existsSync(pfad)) continue;
  const kopf = /^---\n([\s\S]*?)\n---/.exec(readFileSync(join(quelle, datei), 'utf8'))?.[1] ?? '';
  const titel = feld(kopf, 'title') ?? slug;
  const thema = feld(kopf, 'kategorie') ?? '';
  const format = feld(kopf, 'format') ?? '';
  await seite.setContent(html(esc(titel), { label: `Ratgeber${thema ? ' · ' + thema : ''}`, fuss: format, verlauf: THEMA_VERLAUF[thema] ?? 'rot' }));
  await seite.evaluate(() => document.fonts.ready);
  await seite.screenshot({ path: pfad });
  console.log(`erstellt: public/og/blog/${slug}.png`);
}

const standard = join(wurzel, 'public/og/pulsedeck.png');
if (alle || !existsSync(standard)) {
  await seite.setContent(
    html('Das Schwarze Brett, das euren Verein <span class="v">mobilisiert</span>', {
      label: 'Die App für Vereine',
      fuss: 'Bündeln · Mobilisieren · Organisieren',
      verlauf: 'violett',
    })
  );
  await seite.evaluate(() => document.fonts.ready);
  await seite.screenshot({ path: standard });
  console.log('erstellt: public/og/pulsedeck.png');
}
await browser.close();
