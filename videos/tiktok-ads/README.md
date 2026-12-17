# PulseDeck-TikTok-Ads (3 × 22 s, 9:16, HyperFrames)

Drei Motion-Graphics-Ads ohne Sprecher und ohne Person vor der Kamera. Text, nachgebaute App-Oberfläche und die
Pulslinie der Marke tragen die Geschichte, dazu Musik und eigene Sounds. Gleiche Welt wie der 62-s-Spot in
`videos/pulsedeck-spot/` (Inter, Rot auf Tiefschwarz, Original-Logo), aber hochkant und auf TikTok-Länge.

| Datei | Thema | Hook | Abschluss |
|-------|-------|------|-----------|
| `helfer.html` | Helferplanung | „Wer kann Samstag?“ Der Chat läuft voll, niemand trägt sich ein | „Probier's beim nächsten Fest.“ |
| `wiki.html` | Vereinswissen | „Wo ist eigentlich der Schlüssel?“ Die Chatsuche findet nur Bruchstücke | „Schreib heute auf, was nur du weißt.“ |
| `nummer.html` | Anmeldung ohne Telefonnummer | „Jeder hier hat deine Handynummer.“ Die Gruppeninfo zeigt alle Nummern | „Schick das eurem Vorstand.“ |

## Ablauf (gleich in allen drei, Taktschläge von „Shiny Tech“)

| Zeit | Schlag | Was passiert |
|------|--------|--------------|
| 0–5,2 s | 0–8 | Hook: das Problem, Kritzellinie wächst durchs Bild |
| 5,2–7,2 s | 8–11 | Alles fällt zusammen, die Linie schlägt als Puls aus (Drop auf Schlag 9) und mündet ins P der Marke |
| 7,2–14,3 s | 11–22 | Demo in nachgebauter App-Oberfläche, drei bis vier Zeilen Text |
| 14,3–17,6 s | 22–27 | Pointe: Chat mit Link (helfer), Tür mit Schlüssel (wiki), drei Vertrauenskacheln (nummer) |
| 17,6–22,1 s | 27–34 | Logo, Claim, „Kostenlos starten“, pulsedeck.de, „Im Early Access kostenlos“, Herzschlag auf Schlag 32 |

Alle Zeitpunkte stehen in `assets/cues.js`; Kompositionen und `tools/audio.py` lesen dieselbe Datei.

## Belege

Keine Zahlen, keine Kundenstimmen, nur Funktionen, die es gibt:

- Termine, Schichten mit Uhrzeit und Plätzen, Selbsteintragung: `website/src/data/funktionen.ts`, Kalender in `app/src/app/features/dashboard/calendar/`
- Wiki mit Sichtbarkeit „Öffentlich (Alle)“, „Nur Mitglieder“, „Nur Vorstand“, „Nur Admin“: `app/src/app/features/dashboard/wiki/wiki.ts`
- Anmeldung per E-Mail mit „Login-Link per E-Mail“: `app/src/app/features/auth/login.component.ts`, Betreff „Dein Anmelde-Link für PulseDeck“ aus den Mail-Vorlagen im Backend
- Dashboard „Helfer gesucht!“: `app/src/app/features/dashboard/dashboard-home/dashboard-home.html`
- Server in Nürnberg, keine Telefonnummern nötig, Open Source (AGPLv3): `website/src/data/vertrauen.ts`
- „Im Early Access kostenlos“: `website/src/pages/index.astro`, `website/src/pages/preise.astro` (danach ist noch offen, daher „kostenlos“ nie ohne „im Early Access“)

Namen, Nachrichten, Mitglieder und Nummern in den Ads sind erfunden und als Beispiel erkennbar
(TSV Musterstadt e. V., katrin@beispiel.de, Nummern unscharf).

## Ton

Kein Sprecher: Für eine Stimme fehlt ein ElevenLabs-Schlüssel mit kommerzieller Lizenz (das kostenlose Konto darf nicht
für Werbung genutzt werden). Die Ads funktionieren deshalb auch stumm, was auf TikTok oft der Fall ist.
Mit Stimme: Text pro Szene sprechen lassen, in `tools/audio.py` als dritten Stem auf -16 LUFS dazumischen und die Musik
unter der Stimme absenken (wie im Spot).

- **Musik**: „Shiny Tech“ von Kevin MacLeod (incompetech.com), Lizenz CC BY 4.0. Der Hinweis steht im Abschlussbild
  und muss bei jeder Veröffentlichung sichtbar bleiben (oder zusätzlich in die Beschreibung). Die Datei wird beim ersten
  Lauf geladen und per SHA-256 geprüft (`audio/music/`, nicht im Repo).
- **Sounds**: alle synthetisiert in `tools/audio.py` (Pops, Klicks, Tippen, Stift, Whooshes, Herzschlag, Glocken, Stempel).
- **Pegel**: Musik -17 LUFS, Sounds -21 LUFS, Mix -14 LUFS integriert, True Peak höchstens -1,5 dBTP. Messwerte in `audio/loudness.json`.

## Erzeugen

```bash
bash tools/preview.sh helfer                 # Vorschau im Studio (npm run dev zeigt helfer)
python3 -I tools/audio.py                    # audio/<ad>.wav + .m4a (braucht numpy, scipy, soundfile, pyloudnorm, ffmpeg)
bash tools/render.sh                         # renders/pulsedeck-<ad>.mp4, 1080×1920, 30 fps, Ton AAC 320k
bash tools/snap.sh helfer 0.3,5.9,12 out/    # Standbilder zu bestimmten Zeiten
```

`hyperframes lint` meldet pro Ad drei Warnungen (verschachtelte Szenen statt Unterkompositionen). Sie betreffen nur die
Timeline-Ansicht im Studio, nicht das Rendering.

## Vor dem Hochladen

- **Kein Wahlkampf, keine Ortsverbände**: TikTok erlaubt keine politische Werbung. Die Ads zeigen Sport- und Festvereine.
- **Kein TikTok-Pixel**: Die Website verspricht „Keine Tracking-Cookies“ (`vertrauen.ts`). Erfolg über einen eigenen
  UTM-Link pro Ad messen, z. B. `pulsedeck.de/?utm_source=tiktok&utm_campaign=helfer`.
- **Sicherer Bereich**: Text und Oberfläche liegen zwischen 170 px oben und 1440 px unten und links von 940 px,
  also frei von TikToks Beschriftung und Buttons.
