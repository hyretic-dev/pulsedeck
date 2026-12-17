// Zeitplan der drei TikTok-Ads, gezählt in Taktschlägen von „Shiny Tech“ (92,3 BPM, ein Schlag = 0,6502 s).
// Der Drop des Tracks liegt auf Schlag 9 (Wendepunkt: Pulslinie wird zur Marke), der Schlussschlag auf Schlag 32
// (Herzschlag im Abschluss). Alles nach dem Gleichheitszeichen ist reines JSON: tools/audio.py liest dieselbe Datei.
window.AD_CUES = {
  "beat": 0.6502,
  "total": 34,
  "drop": 9,
  "hit": 32,
  "common": { "implode": 8, "logoOut": 11.0, "s4": 22, "end": 27, "e1": 27.7, "e2": 28.1, "btn": 29, "url": 29.6, "ea": 30.2 },
  "ads": {
    "helfer": {
      "bubbles": [0.1, 0.55, 0.95, 1.4, 1.8, 2.2, 2.6, 2.95, 3.3, 3.65, 4.0, 4.3, 4.6, 4.9, 5.2, 5.5, 5.8, 6.1, 6.4, 6.7, 7.0, 7.3],
      "h2": 3.5, "h3": 5.0, "scribble": 1.5,
      "d1": 11.3, "d2": 13, "d3": 16, "tap": 18.3, "d4": 19.6,
      "c1": 22.2, "link": 22.5, "r1": 23.3, "r2": 23.9, "c2": 24.0, "strike": 24.7
    },
    "wiki": {
      "key": 0.15, "q": 1.9, "phone": 3.0, "type": 3.5, "res": [4.6, 5.2, 5.8], "h2": 4.4, "h2b": 6.1, "scribble": 2.5,
      "d1": 11.3, "d1b": 12.2, "art": 13, "lines": [13.5, 14.0, 14.5], "d2": 16, "open": 16.6, "pick": 18.0,
      "c1": 22.2, "c2": 23.2, "keyIn": 22.5, "turnKey": 24.0, "door": 24.7
    },
    "nummer": {
      "you": 1.8, "h2": 4.6, "scribble": 2.0,
      "d1": 11.3, "type": 11.7, "weiter": 13.2, "step2": 13.5, "d2": 14.2, "linkbtn": 14.8, "sent": 15.1,
      "mail": 16.4, "mailtap": 17.3, "dash": 17.6, "d3": 17.8, "rsvp": 19.8,
      "t1": 22.4, "t2": 23.4, "t3": 24.4
    }
  }
};
