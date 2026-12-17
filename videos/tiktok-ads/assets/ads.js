// PulseDeck TikTok-Ads: gemeinsame Bausteine für alle drei Kompositionen (1080 x 1920).
// Eine pausierte GSAP-Timeline je Ad, alle Zeiten aus assets/cues.js (Taktschläge der Musik).
// Nur Eigenschafts-Tweens, keine Callbacks: der Renderer seekt mit unterdrückten Events.
(function () {
  const Q = window.AD_CUES;
  const C = Q.common;
  const B = Q.beat;
  const t = (k) => k * B;
  const $ = (q, r) => (r || document).querySelector(q);
  const $$ = (q, r) => Array.from((r || document).querySelectorAll(q));
  const r1 = (n) => Math.round(n * 10) / 10;
  const TAU = Math.PI * 2;
  const CY = 900; // Mittellinie des Pulses, Mitte des sicheren Bereichs

  // ---------- Marke (Pfad und viewBox wie app/src/app/shared/components/pulse-logo.component.ts) ----------
  const MARKE_D = 'M1 19.6H3.6A3.2 3.2 0 0 0 6.8 16.4V13A3.2 3.2 0 0 1 13.2 13V16.4A3.2 3.2 0 0 0 19.6 16.4V9.6A3.2 3.2 0 0 1 26 9.6V16.4A3.2 3.2 0 0 0 32.4 16.4V5.6A3.2 3.2 0 0 1 35.6 2.4H35.8A7 7 0 0 1 35.8 16.4H32.4V27';
  const MARKE_BOX = { x: -1, y: 0.4, h: 28.6 };
  let gradN = 0;
  function markSvg(pathId) {
    const id = `lg-m${++gradN}`;
    return `<svg viewBox="-1 0.4 45.8 28.6"><defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="-1" y1="0" x2="44.8" y2="0"><stop offset="0" stop-color="#ff8a5c"/><stop offset="0.5" stop-color="#ff4757"/><stop offset="1" stop-color="#ff5fa2"/></linearGradient></defs><path${pathId ? ` id="${pathId}"` : ''} d="${MARKE_D}" fill="none" stroke="url(#${id})" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  }

  // ---------- Pulslinie: Zustände mit gleicher Punktzahl, damit GSAP die Pfade direkt interpoliert ----------
  const N = 200;
  const EKG = [[88, 272], [176, 272], [212, 168], [268, 360], [312, 216], [340, 272], [424, 272]];
  const BIG_K = 2.4;
  const BIG = [[-60, CY], ...EKG.map((p) => [540 + (p[0] - 256) * BIG_K, CY + (p[1] - 272) * BIG_K]), [1140, CY]];
  function resample(poly, n) {
    const seg = poly.slice(1).map((p, i) => Math.hypot(p[0] - poly[i][0], p[1] - poly[i][1]));
    const total = seg.reduce((a, b) => a + b, 0);
    const counts = seg.map((l) => Math.max(1, Math.round(((n - poly.length) * l) / total)));
    let diff = n - poly.length - counts.reduce((a, b) => a + b, 0);
    for (let i = 0; diff !== 0; i = (i + 1) % counts.length) {
      if (diff > 0) { counts[i] += 1; diff -= 1; } else if (counts[i] > 1) { counts[i] -= 1; diff += 1; }
    }
    const out = [];
    poly.slice(1).forEach((b, i) => {
      const a = poly[i];
      const k = counts[i] + 1;
      for (let j = 0; j < k; j++) out.push([a[0] + ((b[0] - a[0]) * j) / k, a[1] + ((b[1] - a[1]) * j) / k]);
    });
    out.push(poly[poly.length - 1]);
    return out;
  }
  const bigPts = resample(BIG, N);
  const flatPts = bigPts.map((p) => [p[0], CY]);
  // Chaos: verknotete Linie, die sich trotzdem von links nach rechts bewegt (deterministisch)
  const scribblePts = flatPts.map((_, i) => {
    const u = i / (N - 1);
    const x = -60 + 1200 * u + 150 * Math.sin(u * TAU * 7.3 + 0.6) + 60 * Math.sin(u * TAU * 16.1 + 2.1);
    const y = CY + 330 * Math.sin(u * TAU * 4.1 + 1.2) + 170 * Math.cos(u * TAU * 10.7 + 0.3) + 70 * Math.sin(u * TAU * 21.0);
    return [x, y];
  });
  const toD = (pts) => 'M' + pts.map((p) => `${r1(p[0])} ${r1(p[1])}`).join(' L');
  const WIPE = resample([[-60, CY], [380, CY], [440, CY - 90], [520, CY + 150], [580, CY - 40], [620, CY], [1140, CY]], 120);

  function markenPunkte(box) {
    const pfad = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    pfad.setAttribute('d', MARKE_D);
    $('#pulse-svg').appendChild(pfad);
    const laenge = pfad.getTotalLength();
    const k = box.h / MARKE_BOX.h;
    const pts = Array.from({ length: N }, (_, i) => {
      const q = pfad.getPointAtLength((laenge * i) / (N - 1));
      return [box.x + (q.x - MARKE_BOX.x) * k, box.y + (q.y - MARKE_BOX.y) * k];
    });
    pfad.remove();
    return { pts, k };
  }

  // ---------- Text ----------
  // Schlagzeilen in Wörter zerlegen (auch in verschachtelten Spans), damit sie Wort für Wort kommen.
  // Leerzeichen als Textknoten gehen im Renderer zwischen Inline-Blöcken teils verloren: der Abstand ist daher ein
  // Rand am vorigen Wort (.sp), dazwischen bleibt ein unsichtbarer Umbruchpunkt (U+200B) für den Zeilenumbruch.
  function splitWords(el) {
    let last = null;
    const walk = (node) => {
      Array.from(node.childNodes).forEach((ch) => {
        if (ch.nodeType === 3) {
          const frag = document.createDocumentFragment();
          ch.textContent.split(/(\s+)/).forEach((p) => {
            if (!p) return;
            if (/^\s+$/.test(p)) {
              if (last) last.classList.add('sp');
              frag.appendChild(document.createTextNode('\u200B'));
            } else {
              const s = document.createElement('span');
              s.className = 'word';
              s.textContent = p;
              frag.appendChild(s);
              last = s;
            }
          });
          node.replaceChild(frag, ch);
        } else if (ch.nodeType === 1 && !ch.classList.contains('word') && ch.namespaceURI === 'http://www.w3.org/1999/xhtml') walk(ch);
      });
    };
    walk(el);
  }

  // ---------- Aufbau des gemeinsamen DOM ----------
  function mount() {
    const root = $('#root');
    root.insertAdjacentHTML('afterbegin', `
      <div id="bg" class="layer"><div id="glow-red" class="glow"></div><div id="glow-teal" class="glow"></div><div id="grid" class="layer"></div></div>
      <svg id="pulse-svg" class="layer" viewBox="0 0 1080 1920">
        <defs><linearGradient id="lg-puls" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1080" y2="0"><stop offset="0" stop-color="#ff8a5c"/><stop offset="0.5" stop-color="#ff4757"/><stop offset="1" stop-color="#ff5fa2"/></linearGradient></defs>
        <path id="scribble-path" d="M0 0"/><path id="pulse-glow" d="M0 0"/><path id="pulse-path" d="M0 0"/><path id="pulse-verlauf" d="M0 0"/>
      </svg>`);
    root.insertAdjacentHTML('beforeend', `
      <svg id="wipe-svg" class="layer" viewBox="0 0 1080 1920"><path id="wipe-path" d="M0 0"/></svg>
      <svg id="grain" class="layer" viewBox="0 0 1080 1920" preserveAspectRatio="none"><filter id="noise"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" stitchTiles="stitch"/><feColorMatrix type="saturate" values="0"/></filter><rect width="1080" height="1920" filter="url(#noise)"/></svg>
      <div id="vignette" class="layer"></div>
      <div id="flash" class="layer"></div>`);

    const turn = $('#s-turn');
    turn.innerHTML = `<div id="turn-logo" class="logo"><div id="turn-mark" class="logo-mark">${markSvg('turn-icon-line')}</div><div class="logo-word-mask"><div id="turn-word" class="logo-word">PulseDeck</div></div></div><div id="turn-sub">${turn.dataset.sub}</div>`;

    const end = $('#s-end');
    end.innerHTML = `<div id="end-cam" class="cam">
      <svg id="end-ecg" class="layer" viewBox="0 0 1080 1920"><path id="end-ecg-path" d="M0 0"/></svg>
      <div id="end-logo" class="logo"><div class="logo-mark">${markSvg('end-icon-line')}</div><div class="logo-word" id="end-word">PulseDeck</div></div>
      <div id="end-claim"><div class="line-mask"><div class="display" id="end-l1">${end.dataset.l1}</div></div><div class="line-mask"><div class="display grad" id="end-l2">${end.dataset.l2}</div></div></div>
      <div id="end-btn-row"><div class="btn-cta" id="end-btn">Kostenlos starten <i class="pi pi-arrow-right"></i></div></div>
      <div id="end-url">pulsedeck.de</div>
      <div id="end-ea"><div class="ea"><i></i>Im Early Access kostenlos</div></div>
      <div id="end-credit">Musik: „Shiny Tech“ von Kevin MacLeod (incompetech.com), Lizenz CC BY 4.0</div>
    </div>`;

    $$('[data-mark]').forEach((el) => { el.innerHTML = markSvg(); });
    $$('.hl').forEach(splitWords);
    $('#scribble-path').setAttribute('d', toD(scribblePts));
    $('#wipe-path').setAttribute('d', toD(WIPE));
  }

  // Lage eines Elements relativ zu einem Vorfahren (ohne Transforms)
  function offsetIn(el, anc) {
    let x = 0;
    let y = 0;
    for (let e = el; e && e !== anc; e = e.offsetParent) { x += e.offsetLeft; y += e.offsetTop; }
    return { x, y, w: el.offsetWidth, h: el.offsetHeight, cx: x + el.offsetWidth / 2, cy: y + el.offsetHeight / 2 };
  }
  // Der Runtime blendet inaktive Szenen aus; zum Messen kurz ins Layout holen, ohne sie zu zeigen
  function measure(fn) {
    const scenes = $$('section.scene');
    const saved = scenes.map((el) => [el.style.getPropertyValue('display'), el.style.getPropertyPriority('display'), el.style.getPropertyValue('visibility'), el.style.getPropertyPriority('visibility')]);
    scenes.forEach((el) => { el.style.setProperty('display', 'block', 'important'); el.style.setProperty('visibility', 'hidden', 'important'); });
    const out = fn();
    scenes.forEach((el, i) => {
      const [d, dp, v, vp] = saved[i];
      if (d) el.style.setProperty('display', d, dp); else el.style.removeProperty('display');
      if (v) el.style.setProperty('visibility', v, vp); else el.style.removeProperty('visibility');
    });
    return out;
  }

  // Breiten aller Präfixe eines Texts (für das Tippen), gemessen mit der geladenen Schrift
  function prefixWidths(el) {
    const cs = getComputedStyle(el);
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const s = el.textContent;
    return Array.from(s).map((_, i) => Math.ceil(ctx.measureText(s.slice(0, i + 1)).width) + 2);
  }

  // ---------- Timeline ----------
  function timeline() {
    gsap.registerPlugin(CustomEase, DrawSVGPlugin);
    // Jede Kamera bekommt eine innere Drift-Ebene: langsames Atmen statt Standbild
    $$('.cam').forEach((cam) => {
      const drift = document.createElement('div');
      drift.className = 'drift';
      while (cam.firstChild) drift.appendChild(cam.firstChild);
      cam.appendChild(drift);
    });
    const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });
    $$('section.scene').forEach((sec, i) => {
      const d = $('.drift', sec);
      if (d) tl.fromTo(d, { scale: 1, x: 0 }, { scale: 1.035, x: i % 2 ? -8 : 8, duration: parseFloat(sec.dataset.duration), ease: 'none' }, parseFloat(sec.dataset.start));
    });
    const end = t(Q.total);
    tl.fromTo('#glow-red', { opacity: 0.6, scale: 1 }, { opacity: 1, scale: 1.15, duration: t(C.implode), ease: 'sine.in' }, 0);
    tl.to('#glow-red', { opacity: 0.2, duration: 0.6, ease: 'power2.out' }, t(C.implode));
    tl.to('#glow-red', { opacity: 0.9, scale: 1, duration: 1.0, ease: 'power2.out' }, t(Q.drop) - 0.05);
    tl.fromTo('#glow-red', { x: 0, y: 0 }, { x: 120, y: 160, duration: end, ease: 'sine.inOut' }, 0);
    tl.fromTo('#glow-teal', { x: 0, y: 0, opacity: 0.5 }, { x: -120, y: -200, opacity: 1, duration: end, ease: 'sine.inOut' }, 0);
    tl.fromTo('#grid', { opacity: 0 }, { opacity: 0.7, duration: 1.2 }, t(C.logoOut));
    tl.to('#grid', { backgroundPosition: '0px -180px', duration: end - t(C.logoOut), ease: 'none' }, t(C.logoOut));
    tl.set('#wipe-path', { drawSVG: '0% 0%' }, 0);
    return tl;
  }

  // Übergang: die Pulslinie zieht einmal durchs Bild
  function wipe(tl, time) {
    tl.fromTo('#wipe-path', { drawSVG: '0% 0%', opacity: 1 }, { drawSVG: '0% 100%', duration: 0.34, ease: 'power2.in', immediateRender: false }, time);
    tl.to('#wipe-path', { drawSVG: '100% 100%', duration: 0.4, ease: 'power2.out' }, time + 0.34);
  }

  // Schlagzeile Wort für Wort einblenden (optional nur ein Teil der Wörter) und wieder ausblenden
  function words(tl, sel, time, from, to) {
    const w = $$(`${sel} .word`).slice(from || 0, to);
    tl.fromTo(w, { yPercent: 70, opacity: 0, filter: 'blur(8px)' }, { yPercent: 0, opacity: 1, filter: 'blur(0px)', duration: 0.5, ease: 'expo.out', stagger: 0.055 }, time);
  }
  function out(tl, sel, time) {
    tl.to(sel, { opacity: 0, y: -36, filter: 'blur(8px)', duration: 0.28, ease: 'power2.in' }, time);
  }
  function kicker(tl, sel, time) {
    tl.fromTo(sel, { opacity: 0, x: -30 }, { opacity: 1, x: 0, duration: 0.5 }, time);
  }

  // Fingertipp: Kreis und Welle in der Drift-Ebene einer Szene (bewegen sich mit der Kamera)
  function touch(sceneSel) {
    const d = $(`${sceneSel} .drift`);
    const f = document.createElement('div');
    f.className = 'touch';
    const r = document.createElement('div');
    r.className = 'ripple';
    d.appendChild(r);
    d.appendChild(f);
    return { f, r, last: null };
  }
  function tap(tl, T, p, time, from) {
    const start = T.last || from || { x: p.x + 160, y: p.y + 260 };
    if (!T.last) tl.fromTo(T.f, { x: start.x, y: start.y, opacity: 0, scale: 1.3 }, { x: p.x, y: p.y, opacity: 1, scale: 1, duration: 0.45, ease: 'power3.out', immediateRender: false }, time - 0.5);
    else {
      tl.to(T.f, { opacity: 1, scale: 1, duration: 0.2 }, time - 0.5);
      tl.to(T.f, { x: p.x, y: p.y, duration: 0.45, ease: 'power3.inOut' }, time - 0.5);
    }
    tl.to(T.f, { scale: 0.8, duration: 0.08, yoyo: true, repeat: 1, ease: 'none' }, time);
    tl.fromTo(T.r, { x: p.x, y: p.y, scale: 0.2, opacity: 0.9 }, { scale: 1.2, opacity: 0, duration: 0.5, ease: 'power2.out', immediateRender: false }, time + 0.02);
    tl.to(T.f, { opacity: 0, scale: 1.2, duration: 0.3 }, time + 0.32);
    T.last = p;
  }

  // Tippen in ein Feld: Breite in Zeichenschritten, der Cursor folgt
  function type(tl, el, time, perChar) {
    const w = prefixWidths(el);
    tl.set(el, { width: 0 }, 0);
    w.forEach((px, i) => tl.set(el, { width: px }, time + i * perChar));
    return time + w.length * perChar;
  }

  // ---------- Wendepunkt: Chaos-Linie -> Puls -> Marke ----------
  function turnScene(tl, scribbleFrom, implodeSel) {
    const tImp = t(C.implode);
    const tDrop = t(Q.drop);
    const turnMark = measure(() => offsetIn($('#turn-mark'), $('#s-turn')));
    tl.fromTo('#scribble-path', { drawSVG: '0% 0%' }, { drawSVG: '0% 100%', duration: tImp - t(scribbleFrom), ease: 'power1.in' }, t(scribbleFrom));
    tl.set('#scribble-path', { opacity: 0 }, tImp + 0.05);

    // Alles zieht sich zusammen, nur die Linie bleibt
    tl.to(implodeSel, { scale: 0.72, opacity: 0, filter: 'blur(12px)', duration: 0.5, ease: 'power3.in', stagger: 0.03 }, tImp - 0.1);

    tl.set('#pulse-path, #pulse-glow', { opacity: 0, attr: { d: toD(scribblePts) } }, 0);
    tl.set('#pulse-path', { opacity: 1 }, tImp + 0.05);
    tl.set('#pulse-glow', { opacity: 0.6 }, tImp + 0.05);
    tl.fromTo('#pulse-path', { strokeWidth: 5 }, { strokeWidth: 10, duration: 0.6, ease: 'power2.inOut', immediateRender: false }, tImp + 0.05);
    tl.to('#pulse-path, #pulse-glow', { attr: { d: toD(flatPts) }, duration: 0.5, ease: 'power3.inOut' }, tImp + 0.07);
    // Herzschlag auf dem Drop
    tl.to('#pulse-path, #pulse-glow', { attr: { d: toD(bigPts) }, duration: 0.3, ease: 'expo.out' }, tDrop - 0.26);
    tl.fromTo('#flash', { opacity: 0 }, { opacity: 0.12, duration: 0.06, yoyo: true, repeat: 1, ease: 'none' }, tDrop - 0.04);
    // Der Puls zieht sich zusammen und mündet ins P; eine deckungsgleiche Linie blendet den Verlauf der Marke ein
    const { pts: iconPts, k: markK } = markenPunkte(turnMark);
    $('#lg-puls').setAttribute('x1', r1(turnMark.x));
    $('#lg-puls').setAttribute('x2', r1(turnMark.x + 45.8 * markK));
    tl.set('#pulse-verlauf', { opacity: 0, attr: { d: toD(bigPts) } }, 0);
    tl.to('#pulse-path, #pulse-glow, #pulse-verlauf', { attr: { d: toD(iconPts) }, duration: 0.6, ease: 'power3.inOut' }, tDrop + 0.12);
    tl.to('#pulse-path', { stroke: '#ff4757', strokeWidth: 4 * markK, duration: 0.5, ease: 'power2.inOut' }, tDrop + 0.18);
    tl.fromTo('#pulse-verlauf', { opacity: 0, strokeWidth: 10 }, { opacity: 1, strokeWidth: 4 * markK, duration: 0.5, ease: 'power2.inOut', immediateRender: false }, tDrop + 0.18);
    tl.to('#pulse-glow', { opacity: 0, duration: 0.4 }, tDrop + 0.28);
    tl.set('#turn-icon-line', { opacity: 0 }, 0);
    tl.set('#turn-icon-line', { opacity: 1 }, tDrop + 0.76);
    tl.set('#pulse-path, #pulse-verlauf', { opacity: 0 }, tDrop + 0.76);
    tl.fromTo('#turn-word', { xPercent: -105 }, { xPercent: 0, duration: 0.7, ease: 'expo.out' }, tDrop + 0.42);
    tl.fromTo('#turn-sub', { opacity: 0, y: 26 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' }, tDrop + 0.5);
    tl.to(['#turn-logo', '#turn-sub'], { y: -70, scale: 0.88, opacity: 0, duration: 0.42, ease: 'power3.in', stagger: 0.04 }, t(C.logoOut));
  }

  // ---------- Abschluss: Marke zeichnet sich, Claim, Button, zwei Herzschläge auf dem Schlussschlag ----------
  function endScene(tl) {
    const t0 = t(C.end);
    const tHit = t(Q.hit);
    tl.fromTo('#end-logo .logo-mark', { scale: 0.86, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.6, ease: 'back.out(1.6)' }, t0 - 0.1);
    tl.fromTo('#end-icon-line', { drawSVG: '0% 0%' }, { drawSVG: '0% 100%', duration: 0.8, ease: 'power2.inOut' }, t0 - 0.1);
    tl.fromTo('#end-word', { opacity: 0, x: -40, clipPath: 'inset(0% 100% 0% 0%)' }, { opacity: 1, x: 0, clipPath: 'inset(0% 0% 0% 0%)', duration: 0.75, ease: 'expo.out' }, t0 + 0.3);
    tl.fromTo('#end-l1', { yPercent: 115 }, { yPercent: 0, duration: 0.65, ease: 'expo.out' }, t(C.e1));
    tl.fromTo('#end-l2', { yPercent: 115 }, { yPercent: 0, duration: 0.65, ease: 'expo.out' }, t(C.e2));
    tl.fromTo('#end-btn', { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.55, ease: 'back.out(2)' }, t(C.btn));
    tl.fromTo('#end-url', { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.5, ease: 'expo.out' }, t(C.url));
    tl.fromTo('#end-ea', { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.5 }, t(C.ea));
    tl.fromTo('#end-credit', { opacity: 0 }, { opacity: 1, duration: 0.6 }, t(C.ea) + 0.3);
    // EKG-Linie unter dem Button, ihr Ausschlag trifft den Herzschlag
    const y = 1296;
    $('#end-ecg-path').setAttribute('d', toD(resample([[-60, y], [440, y], [480, y - 44], [526, y + 54], [566, y - 26], [592, y], [1140, y]], 120)));
    tl.set('#end-ecg-path', { drawSVG: '0% 0%' }, 0);
    tl.fromTo('#end-ecg-path', { drawSVG: '0% 0%' }, { drawSVG: '0% 18%', duration: 0.5, ease: 'none', immediateRender: false }, t0 + 0.3);
    tl.to('#end-ecg-path', { drawSVG: '82% 100%', duration: 1.6, ease: 'none' }, t0 + 0.8);
    tl.to('#end-ecg-path', { drawSVG: '100% 100%', duration: 0.4, ease: 'none' }, t0 + 2.4);
    tl.fromTo('#end-ecg-path', { drawSVG: '0% 0%' }, { drawSVG: '34% 52%', duration: 0.9, ease: 'none', immediateRender: false }, tHit - 0.9);
    tl.to('#end-ecg-path', { drawSVG: '100% 100%', duration: 1.0, ease: 'none' }, tHit);
    tl.to('#end-logo .logo-mark', { scale: 1.09, duration: 0.11, yoyo: true, repeat: 1, ease: 'power2.out' }, tHit);
    tl.to('#end-logo .logo-mark', { scale: 1.06, duration: 0.11, yoyo: true, repeat: 1, ease: 'power2.out' }, tHit + 0.3);
    tl.to('#end-btn', { boxShadow: '0 24px 90px rgba(255,0,0,0.6)', scale: 1.04, duration: 0.2, yoyo: true, repeat: 1 }, tHit);
  }

  window.Ads = { Q, C, B, t, $, $$, mount, timeline, measure, offsetIn, wipe, words, out, kicker, touch, tap, type, turnScene, endScene };
})();
