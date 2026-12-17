"""Tonspuren der drei TikTok-Ads: Sounds synthetisieren, Musik auf den Takt legen, mischen und mastern.

Ohne Sprecherstimme: Musik und Sounds tragen den Ton. Ziele (ITU-R BS.1770): Musik-Stem -17 LUFS, Sounds -21 LUFS,
fertiger Mix -14 LUFS integriert, True Peak höchstens -1,5 dBTP.
Alle Zeiten kommen aus assets/cues.js (Taktschläge), dieselben Formeln wie in den Kompositionen.

    python3 -I tools/audio.py [helfer wiki nummer]    # schreibt audio/<ad>.wav, audio/<ad>.m4a, audio/loudness.json

Braucht numpy, scipy, soundfile, pyloudnorm und ffmpeg.
"""
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import urllib.request

import numpy as np
import pyloudnorm as pyln
import soundfile as sf
from scipy import signal

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SR = 48000
_cues = open(os.path.join(ROOT, 'assets/cues.js'), encoding='utf-8').read()
Q = json.loads(_cues[_cues.index('{'):_cues.rindex('}') + 1])
B = Q['beat']
CM = Q['common']
TOTAL = Q['total'] * B
N = int(round(TOTAL * SR))


def t(k):
    return k * B


TARGET_MUSIC = -17.0
TARGET_SFX = -21.0
TARGET_MIX = -14.0
CEILING_DBTP = -1.5
MUSIC_FILE = os.path.join(ROOT, 'audio/music/shiny-tech_kevin-macleod.mp3')
# „Shiny Tech“ von Kevin MacLeod (incompetech.com), CC BY 4.0; Spiegel auf GitHub, fester Commit und Prüfsumme
MUSIC_URL = 'https://raw.githubusercontent.com/noobsandnerdsgroup/audio/24a545705ba6277d03c2c2d736048a72ff12d681/Shiny%20Tech.mp3'
MUSIC_SHA256 = '1889779e953b392ae07c57219066e2a14407e796eaa5a167da5cea6fc622d357'
MUSIC_DROP = 7.012  # erster Takt nach dem Intro im Track
MUSIC_END_HIT = 215.504  # letzter Schlag des Tracks

rng = np.random.default_rng(20271217)


# ---------------------------------------------------------------- Bausteine (wie videos/pulsedeck-spot/tools/audio.py)
def t_axis(dur):
    return np.arange(int(dur * SR)) / SR


def env_ad(n, attack, decay, curve=4.0):
    a = int(attack * SR)
    e = np.ones(n)
    if a > 0:
        e[:a] = np.linspace(0, 1, a) ** 2
    rest = n - a
    e[a:] = np.exp(-curve * np.linspace(0, 1, rest) * (rest / SR) / max(decay, 1e-3))
    return e


def glide(f0, f1, dur):
    tt = t_axis(dur)
    f = f0 * (f1 / f0) ** (tt / dur)
    return np.sin(2 * np.pi * np.cumsum(f) / SR)


def noise(dur):
    return rng.standard_normal(int(dur * SR))


def bp(x, lo, hi, order=2):
    return signal.sosfilt(signal.butter(order, [lo, hi], 'bandpass', fs=SR, output='sos'), x)


def lp(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, 'lowpass', fs=SR, output='sos'), x)


def hp(x, f, order=2):
    return signal.sosfilt(signal.butter(order, f, 'highpass', fs=SR, output='sos'), x)


def sweep_filter(x, f_start, f_end, kind='bandpass', q=1.2, blocks=64):
    out = np.zeros_like(x)
    edges = np.linspace(0, len(x), blocks + 1).astype(int)
    zi = None
    for i in range(blocks):
        f = f_start * (f_end / f_start) ** (i / (blocks - 1))
        if kind == 'bandpass':
            lo, hi = f / (1 + 1 / (2 * q)), f * (1 + 1 / (2 * q))
            sos = signal.butter(2, [max(lo, 20), min(hi, SR / 2 - 100)], 'bandpass', fs=SR, output='sos')
        else:
            sos = signal.butter(2, min(f, SR / 2 - 100), kind, fs=SR, output='sos')
        if zi is None or zi.shape != (sos.shape[0], 2):
            zi = np.zeros((sos.shape[0], 2))
        out[edges[i]:edges[i + 1]], zi = signal.sosfilt(sos, x[edges[i]:edges[i + 1]], zi=zi)
    return out


def reverb(x, length=0.9, mix=0.25, damp=3500):
    n = int(length * SR)
    tt = np.arange(n) / SR
    irs = []
    for _ in range(2):
        ir = lp(rng.standard_normal(n), damp) * np.exp(-6.5 * tt / length)
        irs.append(ir / np.sqrt(np.sum(ir ** 2)))
    wet = np.stack([signal.fftconvolve(x, ir) for ir in irs], axis=1)
    dry = np.zeros((len(x) + n - 1, 2))
    dry[: len(x)] = x[:, None]
    return dry * (1 - mix) + wet * mix


def pan(x, p=0.0):
    a = (p + 1) * np.pi / 4
    if x.ndim == 1:
        return np.stack([x * np.cos(a), x * np.sin(a)], axis=1)
    return x * np.array([np.cos(a), np.sin(a)]) * np.sqrt(2)


def norm(x, peak_db=-1.0):
    return x / (np.max(np.abs(x)) + 1e-12) * 10 ** (peak_db / 20)


# ---------------------------------------------------------------- Sounds
def sfx_pop(pitch=1.0):
    d = 0.12
    x = glide(640 * pitch, 380 * pitch, d) * env_ad(int(d * SR), 0.002, 0.05)
    x[: int(0.004 * SR)] += hp(noise(0.004), 3000) * 0.3
    return reverb(x, 0.35, 0.12)


def sfx_ping():
    d = 1.1
    tt = t_axis(d)
    out = np.zeros(len(tt))
    for f, delay, amp in ((1568, 0.0, 1.0), (2349, 0.075, 0.8)):
        k = int(delay * SR)
        ts = tt[: len(tt) - k]
        mod = np.sin(2 * np.pi * f * 1.4 * ts) * 2.2 * np.exp(-ts * 9)
        out[k:] += amp * np.sin(2 * np.pi * f * ts + mod) * np.exp(-ts * 5.5)
    return reverb(out * env_ad(len(out), 0.002, 2), 0.8, 0.22)


def sfx_thud():
    d = 0.45
    x = glide(110, 42, d) * env_ad(int(d * SR), 0.003, 0.16)
    x += lp(noise(d), 180) * env_ad(int(d * SR), 0.001, 0.05) * 0.8
    x = np.tanh(x * 2.2) / np.tanh(2.2)
    return reverb(x, 0.6, 0.15, 2000)


def sfx_pen(dur):
    x = bp(noise(dur), 1800, 6000)
    strokes = np.abs(lp(noise(dur), 9, 1))
    strokes = strokes / (strokes.max() + 1e-9)
    e = np.minimum(1, np.minimum(np.arange(len(x)) / (0.03 * SR), (len(x) - np.arange(len(x))) / (0.06 * SR)))
    return pan(x * (0.35 + strokes) * e * 0.6, 0.1)


def sfx_whoosh(dur=0.5, f0=250, f1=3200, f2=700, p0=-0.6, p1=0.6):
    n = int(dur * SR)
    half = n // 2
    x = noise(dur)
    y = np.concatenate([sweep_filter(x[:half], f0, f1, q=0.9), sweep_filter(x[half:], f1, f2, q=0.9)]) * np.sin(np.linspace(0, np.pi, n)) ** 1.6
    ang = (np.linspace(p0, p1, n) + 1) * np.pi / 4
    return np.stack([y * np.cos(ang), y * np.sin(ang)], axis=1)


def sfx_riser(dur):
    n = int(dur * SR)
    x = sweep_filter(noise(dur), 300, 9000, kind='highpass', blocks=96) * 0.7
    x += glide(140, 880, dur) * 0.25
    return reverb(x * np.linspace(0, 1, n) ** 2.4, 0.9, 0.3)


def sfx_heartbeat():
    def thump(f0, f1, d, amp):
        x = glide(f0, f1, d) * env_ad(int(d * SR), 0.004, d * 0.45)
        x = np.tanh(x * 2.6) / np.tanh(2.6)
        x += lp(noise(d), 300) * env_ad(int(d * SR), 0.001, 0.02) * 0.4
        return x * amp
    lub = thump(78, 46, 0.32, 1.0)
    dub = thump(70, 44, 0.26, 0.8)
    k = int(0.23 * SR)
    out = np.zeros(k + len(dub))
    out[: len(lub)] += lub
    out[k:] += dub
    return reverb(out, 0.7, 0.18, 1500)


def sfx_shimmer(dur=1.6):
    tt = t_axis(dur)
    out = np.zeros(len(tt))
    for i, f in enumerate((1760, 2217.5, 2637, 3520, 4186)):
        k = int(i * 0.06 * SR)
        ts = tt[: len(tt) - k]
        out[k:] += np.sin(2 * np.pi * f * ts) * np.exp(-ts * 2.6) * (0.9 - i * 0.12) * (1 + 0.3 * np.sin(2 * np.pi * 7 * ts))
    return reverb(out * env_ad(len(out), 0.01, 3), 1.6, 0.45)


def sfx_click(bright=1.0):
    d = 0.03
    x = hp(noise(d), 2500) * env_ad(int(d * SR), 0.0005, 0.006)
    x += np.sin(2 * np.pi * 1900 * bright * t_axis(d)) * env_ad(int(d * SR), 0.0005, 0.008) * 0.6
    return reverb(x, 0.25, 0.1)


def sfx_tick(pitch=1.0):
    d = 0.05
    return pan(np.sin(2 * np.pi * 3100 * pitch * t_axis(d)) * env_ad(int(d * SR), 0.0005, 0.012), 0)


def sfx_chime(notes, gap=0.09, dur=0.9):
    out = np.zeros(int((gap * len(notes) + dur) * SR))
    for i, f in enumerate(notes):
        tt = t_axis(dur)
        x = (np.sin(2 * np.pi * f * tt) + 0.35 * np.sin(2 * np.pi * 2 * f * tt) + 0.1 * np.sin(2 * np.pi * 3.01 * f * tt)) * np.exp(-tt * 5)
        k = int(i * gap * SR)
        out[k:k + len(x)] += x * env_ad(len(x), 0.003, 3)
    return reverb(out, 0.9, 0.28)


def sfx_stamp():
    x = sfx_thud()[:, 0]
    c = sfx_click(0.7)[:, 0]
    x[: len(c)] += c * 0.6
    return reverb(x, 0.5, 0.12, 2500)


def sfx_typing(n_keys, span, seed=3):
    r = np.random.default_rng(seed)
    times = np.linspace(0, span, n_keys) + r.uniform(-0.01, 0.01, n_keys)
    out = np.zeros(int((span + 0.15) * SR))
    for t0 in times:
        c = sfx_click(r.uniform(0.8, 1.3))[:, 0] * r.uniform(0.5, 1)
        k = max(0, int(t0 * SR))
        out[k:k + len(c)] += c[: len(out) - k]
    return pan(out, 0.2)


def sfx_ratchet(dur=0.9, n=18):
    out = np.zeros(int((dur + 0.1) * SR))
    for i in range(n):
        u = i / (n - 1)
        c = sfx_tick(1.0 + 0.3 * u)[:, 0]
        k = int(dur * (1 - np.sqrt(1 - u)) * SR)
        out[k:k + len(c)] += c
    return pan(out, 0)


def sfx_metal():
    """Schlüssel dreht im Schloss: zwei kurze, metallische Klicks."""
    out = np.zeros(int(0.35 * SR))
    for k0, f in ((0.0, 2600), (0.11, 3300)):
        d = 0.08
        x = (np.sin(2 * np.pi * f * t_axis(d)) + 0.5 * np.sin(2 * np.pi * f * 2.7 * t_axis(d))) * env_ad(int(d * SR), 0.0005, 0.02)
        x += hp(noise(d), 4000) * env_ad(int(d * SR), 0.0005, 0.005) * 0.5
        k = int(k0 * SR)
        out[k:k + len(x)] += x
    return reverb(out, 0.4, 0.15)


# ---------------------------------------------------------------- Platzierung je Ad
class Track:
    def __init__(self):
        self.x = np.zeros((N + SR * 3, 2))

    def put(self, x, time, db=0.0, p=None):
        if x.ndim == 1:
            x = pan(x, p or 0)
        elif p is not None:
            x = pan(x, p)
        k = int(round(time * SR))
        if k < 0:
            x, k = x[-k:], 0
        self.x[k:k + len(x)] += x * 10 ** (db / 20)


W = sfx_whoosh


def common(tr, scribble_from):
    """Wendepunkt, Übergänge und Abschluss (gleich in allen Ads)."""
    t_imp = t(CM['implode'])
    t_drop = t(Q['drop'])
    tr.put(norm(sfx_pen(t_imp - t(scribble_from))), t(scribble_from), -31)
    tr.put(norm(sfx_riser(1.5)), t_imp - 1.4, -17)
    tr.put(norm(W(0.5, 5000, 400, 120, 0.5, -0.5))[::-1], t_imp - 0.1, -16)
    tr.put(norm(sfx_heartbeat()), t_drop - 0.26, -8)
    tr.put(norm(sfx_shimmer()), t_drop + 0.3, -20)
    tr.put(norm(W(0.6, 300, 2500, 800, -0.3, 0.3)), t_drop + 0.4, -25)
    tr.put(norm(W(0.55, 400, 3000, 700, 0.3, -0.3)), t(CM['logoOut']) - 0.05, -22)
    tr.put(norm(W(0.7, 250, 4500, 600, -0.9, 0.9)), t(CM['s4']) - 0.15, -17)
    # Abschluss
    t0 = t(CM['end'])
    tr.put(norm(W(0.5, 4000, 300, 120, 0.4, -0.4))[::-1], t0 - 0.35, -20)
    tr.put(norm(sfx_heartbeat()), t0 - 0.2, -13)
    tr.put(norm(sfx_shimmer()), t0 - 0.05, -21)
    tr.put(norm(sfx_pen(0.45)), t(CM['e1']), -27)
    tr.put(norm(sfx_pop(1.0)), t(CM['btn']), -16)
    tr.put(norm(sfx_tick(1.1)), t(CM['url']), -21)
    tr.put(norm(sfx_heartbeat()), t(Q['hit']), -9)


def tap(tr, time, chime=None):
    tr.put(norm(sfx_click()), time, -12, 0.1)
    if chime:
        tr.put(norm(sfx_chime(chime)), time + 0.12, -18)


def build_helfer():
    K = Q['ads']['helfer']
    tr = Track()
    tr.put(norm(sfx_thud()), 0.0, -14)
    for k, b in enumerate(K['bubbles']):
        tr.put(norm(sfx_pop(1.0 + 0.08 * ((k * 7) % 5))), t(b), -18 + 5 * k / len(K['bubbles']), 0.25 if k % 4 == 3 else -0.1)
    for b in (K['bubbles'][0], K['bubbles'][6], K['bubbles'][13]):
        tr.put(norm(sfx_ping()), t(b) + 0.02, -19, 0.45)
    tr.put(norm(W(0.5, 400, 4000, 900)), t(K['h2']) - 0.3, -25)
    tr.put(norm(sfx_thud()), t(K['h3']), -12)
    common(tr, K['scribble'])
    # Demo
    tr.put(norm(sfx_pop(1.1)), t(K['d1']), -20, -0.4)
    tr.put(norm(W(0.55, 300, 3000, 800, 0.6, -0.2)), t(K['d1']) + 0.05, -24)
    tr.put(norm(W(0.6, 250, 2000, 500, 0.2, 0.6)), t(K['d2']) + 0.05, -23)
    for i in range(4):
        tr.put(norm(sfx_tick(0.9 + 0.1 * i)), t(K['d2']) + 0.12 + i * 0.1, -24, -0.3 + 0.2 * i)
    t3 = t(K['d3'])
    fills = [t3 + 0.05 + k * 0.19 for k in range(6)] + [t3 + 0.15 + k * 0.26 for k in range(3)] + [t3 + 0.35, t3 + 0.45, t3 + 0.95]
    for i, ft in enumerate(sorted(fills)):
        tr.put(norm(sfx_pop(1.0 + 0.04 * i)), ft, -21, [-0.4, 0.4][i % 2])
    tr.put(norm(sfx_click(0.6)), t3 + 0.05 + 5 * 0.19 + 0.2, -20, -0.4)
    tr.put(norm(sfx_click(0.6)), t3 + 0.15 + 2 * 0.26 + 0.2, -20, 0.4)
    tap(tr, t(K['tap']), [784, 1175])
    tr.put(norm(sfx_stamp()), t(K['d4']) + 0.12, -16, 0.3)
    for i in range(2):
        tr.put(norm(sfx_tick(0.8)), t(K['d4']) + 0.25 + i * 0.36, -22, 0.3)
    # Link in die Gruppe
    for i, k in enumerate((K['link'] - 0.4, K['link'], K['r1'], K['r2'])):
        tr.put(norm(sfx_pop(1.2 + 0.08 * i)), t(k), -18, 0.3 if i < 2 else -0.3)
    tr.put(norm(sfx_thud()), t(K['c2']), -16)
    tr.put(norm(sfx_pen(0.32)), t(K['strike']), -15)
    return tr.x[:N]


def build_wiki():
    K = Q['ads']['wiki']
    tr = Track()
    tr.put(norm(sfx_thud()), 0.0, -14)
    tr.put(norm(sfx_pen(0.8)), 0.02, -18)
    tr.put(norm(sfx_pop(0.9)), t(K['q']), -18, 0.4)
    tr.put(norm(sfx_pen(0.6)), t(K['q']), -22, 0.4)
    tr.put(norm(W(0.6, 200, 1800, 400, 0.3, 0.0)), t(K['phone']) - 0.1, -21)
    tr.put(norm(sfx_typing(9, 0.63)), t(K['type']), -17)
    for i, k in enumerate(K['res']):
        tr.put(norm(sfx_pop(1.1 + 0.1 * i)), t(k), -18, -0.2)
    tr.put(norm(W(0.5, 400, 4000, 900)), t(K['h2']) - 0.3, -25)
    tr.put(norm(sfx_thud()), t(K['h2b']), -12)
    common(tr, K['scribble'])
    # Wiki
    tr.put(norm(W(0.6, 300, 3000, 800, 0.0, 0.0)), t(K['d1']) + 0.05, -22)
    for i in range(3):
        tr.put(norm(sfx_tick(0.9 + 0.12 * i)), t(K['d1']) + 0.35 + i * 0.08, -24, -0.4 + 0.3 * i)
    tr.put(norm(sfx_pop(1.3)), t(K['d1b']), -21)
    tr.put(norm(sfx_click(0.8)), t(K['art']) - 0.2, -19)
    tr.put(norm(W(0.45, 500, 3500, 900, -0.3, 0.3)), t(K['art']), -25)
    for i, k in enumerate(K['lines']):
        tr.put(norm(sfx_pop(1.0 + 0.1 * i)), t(k), -22, -0.3)
    tap(tr, t(K['open']))
    tr.put(norm(W(0.3, 800, 4000, 1500, 0.3, 0.5)), t(K['open']) + 0.05, -26)
    tap(tr, t(K['pick']), [880, 1319])
    tr.put(norm(sfx_stamp()), t(K['pick']) + 0.2, -16, 0.3)
    # Tür
    tr.put(norm(sfx_pen(0.8)), t(CM['s4']) + 0.05, -22)
    tr.put(norm(W(0.55, 300, 2500, 600, -0.8, 0.0)), t(K['keyIn']), -21)
    tr.put(norm(sfx_metal()), t(K['turnKey']), -12)
    tr.put(norm(W(0.9, 120, 900, 200, 0.0, 0.4)), t(K['door']), -17)
    tr.put(norm(sfx_shimmer(1.4)), t(K['door']) + 0.15, -19)
    return tr.x[:N]


def build_nummer():
    K = Q['ads']['nummer']
    tr = Track()
    tr.put(norm(sfx_thud()), 0.0, -14)
    tr.put(norm(sfx_pop(0.9)), t(K['you']), -16)
    tr.put(norm(sfx_pen(0.55)), t(K['you']), -16)
    tr.put(norm(sfx_ratchet(t(CM['implode']) - t(K['h2']), 26)), t(K['h2']), -24)
    tr.put(norm(sfx_thud()), t(K['h2']) + 0.55, -14)
    common(tr, K['scribble'])
    # Anmeldung
    tr.put(norm(W(0.6, 300, 3000, 800, 0.0, 0.0)), t(K['d1']) + 0.05, -22)
    tr.put(norm(sfx_typing(18, 0.81, 5)), t(K['type']), -17)
    tap(tr, t(K['weiter']))
    tr.put(norm(W(0.45, 400, 3500, 900, -0.5, 0.5)), t(K['step2']) - 0.05, -24)
    tap(tr, t(K['linkbtn']))
    tr.put(norm(sfx_chime([1046.5, 1568], gap=0.07)), t(K['sent']) + 0.1, -18)
    tr.put(norm(sfx_ping()), t(K['mail']) + 0.1, -14, 0.3)
    tap(tr, t(K['mailtap']))
    tr.put(norm(W(0.6, 250, 3000, 700, 0.0, 0.0)), t(K['dash']), -21)
    for i in range(3):
        tr.put(norm(sfx_pop(1.0 + 0.1 * i)), t(K['dash']) + 0.1 + i * 0.12, -22, -0.3 + 0.3 * i)
    tap(tr, t(K['rsvp']), [784, 1175])
    # Vertrauen
    for i, k in enumerate((K['t1'], K['t2'], K['t3'])):
        tr.put(norm(sfx_stamp()), t(k), -14, [-0.3, 0.3, -0.3][i])
    return tr.x[:N]


BUILDERS = {'helfer': build_helfer, 'wiki': build_wiki, 'nummer': build_nummer}


# ---------------------------------------------------------------- Musik
def load_music():
    if not os.path.exists(MUSIC_FILE):
        os.makedirs(os.path.dirname(MUSIC_FILE), exist_ok=True)
        urllib.request.urlretrieve(MUSIC_URL, MUSIC_FILE)
    digest = hashlib.sha256(open(MUSIC_FILE, 'rb').read()).hexdigest()
    if digest != MUSIC_SHA256:
        sys.exit(f'Musikdatei weicht ab (sha256 {digest})')
    with tempfile.NamedTemporaryFile(suffix='.wav') as tmp:
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', MUSIC_FILE, '-ar', str(SR), '-ac', '2', tmp.name], check=True)
        y, _ = sf.read(tmp.name)
    return y


def build_music():
    """Drop des Tracks auf Schlag 9, Schlussschlag des Tracks auf Schlag 32 (Übergang acht Schläge vorher)."""
    y = load_music()
    t_drop = t(Q['drop'])
    start_track = t_drop - MUSIC_DROP  # Filmzeit, zu der der Track bei 0 s stünde (negativ: wir steigen mitten im Intro ein)
    src0 = int(round(-start_track * SR))
    hit_spot = t(Q['hit'])
    xfade_spot = hit_spot - 8 * B
    out = np.zeros((N, 2))
    main_len = int(round((xfade_spot + B) * SR))
    out[:main_len] = y[src0:src0 + main_len]
    tail = y[int(round((MUSIC_END_HIT - 8 * B) * SR)):]
    k = int(round(xfade_spot * SR))
    xf = int(B * SR)
    fade = np.linspace(0, 1, xf)[:, None]
    out[k:k + xf] *= 1 - fade
    out[k + xf:] = 0
    seg = tail[: N - k].copy()
    seg[:xf] *= fade[: len(seg[:xf])]
    out[k:k + len(seg)] += seg
    fi = int(0.04 * SR)
    out[:fi] *= np.linspace(0, 1, fi)[:, None]
    fo = int(0.9 * SR)
    out[-fo:] *= np.linspace(1, 0, fo)[:, None] ** 2
    # Ansaugen vor dem Drop: Tiefpass und Absenkung, auf dem Drop geht der Klang auf
    filt = np.stack([lp(out[:, c], 380, 4) for c in range(2)], axis=1)
    tt = np.arange(N) / SR
    a0, a1 = t(CM['implode']) - 0.35, t(CM['implode']) + 0.1
    e = (np.clip((tt - a0) / (a1 - a0), 0, 1) * (tt < t_drop - 0.02))[:, None]
    out = out * (1 - e) + filt * e * 0.55
    return out, {'start_track': round(start_track, 3), 'xfade_spot': round(xfade_spot, 3), 'hit_spot': round(hit_spot, 3)}


# ---------------------------------------------------------------- Lautheit
METER = pyln.Meter(SR)


def lufs(x):
    return METER.integrated_loudness(x) if np.max(np.abs(x)) > 0 else float('-inf')


def to_lufs(x, target):
    return x * 10 ** ((target - lufs(x)) / 20)


def true_peak_limit(x, ceiling_db, lookahead=0.0015, release=0.08):
    """Vorausschauender Limiter auf 4-fach überabgetasteten Spitzen (True Peak nach BS.1770)."""
    from collections import deque
    up = signal.resample_poly(x, 4, 1, axis=0)
    peak = np.max(np.abs(up), axis=1).reshape(-1, 4).max(axis=1)[: len(x)]
    need = np.minimum(1.0, 10 ** (ceiling_db / 20) / np.maximum(peak, 1e-9))
    w = int(lookahead * SR)
    n = len(need)
    win = np.empty(n)
    dq = deque()
    j = 0
    for i in range(n):
        while j < n and j <= i + w:
            while dq and need[dq[-1]] >= need[j]:
                dq.pop()
            dq.append(j)
            j += 1
        while dq[0] < i:
            dq.popleft()
        win[i] = need[dq[0]]
    g = np.empty(n)
    rel = np.exp(-1 / (release * SR))
    cur = 1.0
    for i, v in enumerate(win):
        cur = v if v < cur else v + (cur - v) * rel
        g[i] = cur
    return x * g[:, None]


def true_peak_db(x):
    return 20 * np.log10(np.max(np.abs(signal.resample_poly(x, 4, 1, axis=0))) + 1e-12)


def master(mix):
    out = mix * 10 ** ((TARGET_MIX - lufs(mix)) / 20)
    for _ in range(8):
        out = true_peak_limit(out, CEILING_DBTP)
        cur = lufs(out)
        if abs(cur - TARGET_MIX) < 0.02:
            break
        out *= 10 ** ((TARGET_MIX - cur) / 20)
    return true_peak_limit(out, CEILING_DBTP)


def main(ads):
    music, info = build_music()
    music = to_lufs(music, TARGET_MUSIC)
    path = os.path.join(ROOT, 'audio/loudness.json')
    report = json.load(open(path)) if os.path.exists(path) else {}
    report['musik'] = info
    for ad in ads:
        sfx = to_lufs(BUILDERS[ad](), TARGET_SFX)
        mix = master(music + sfx)
        wav = os.path.join(ROOT, f'audio/{ad}.wav')
        sf.write(wav, mix.astype(np.float32), SR, subtype='PCM_24')
        # Kompakte Fassung für die Vorschau in der Komposition; für die Auslieferung kommt die WAV direkt ins MP4
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '256k', os.path.join(ROOT, f'audio/{ad}.m4a')], check=True)
        report[ad] = {'mix_lufs': round(float(lufs(mix)), 2), 'mix_true_peak_dbtp': round(float(true_peak_db(mix)), 2), 'sfx_stem_lufs': TARGET_SFX, 'musik_stem_lufs': TARGET_MUSIC}
        print(ad, report[ad])
    json.dump(report, open(path, 'w'), indent=2, ensure_ascii=False)


if __name__ == '__main__':
    main(sys.argv[1:] or list(BUILDERS))
