#!/usr/bin/env python3
"""audio.py - Soundeffekte und Musik selbst erzeugen (keine Fremddateien, keine Lizenzen).

  python3 audio.py list                      # alle Effekte und Musikstile
  python3 audio.py sfx whoosh -o whoosh.wav  # einen Effekt als WAV
  python3 audio.py music drive -s 30 -o m.wav

Alles wird mit numpy berechnet. studio.py und autocut.py benutzen dieses Modul direkt.
"""
import argparse
import sys
import wave

import numpy as np

SR = 44100


# ── Hilfen ────────────────────────────────────────────────────────────────────

def _t(sec):
    return np.arange(int(SR * sec)) / SR


def _noise(n, seed):
    return np.random.default_rng(seed).uniform(-1, 1, n)


def _bandpass_sweep(x, f0, f1, q=2.5):
    """Rauschen durch einen wandernden Bandpass (State-Variable-Filter)."""
    n = len(x)
    freqs = f0 * (f1 / f0) ** (np.arange(n) / max(1, n - 1))
    fc = 2 * np.sin(np.pi * np.minimum(freqs, SR / 6.5) / SR)
    low = band = 0.0
    out = np.empty(n)
    damp = 1.0 / q
    for i in range(n):
        low += fc[i] * band
        high = x[i] - low - damp * band
        band += fc[i] * high
        out[i] = band
    return out


def _smooth(x, ms):
    k = max(1, int(SR * ms / 1000))
    # Gleitender Mittelwert über eine laufende Summe: gleich schnell bei jeder Fensterbreite
    c = np.concatenate(([0.0], np.cumsum(x, dtype=np.float64)))
    i = np.arange(len(x)) + (k - 1) // 2 + 1
    return (c[np.minimum(i, len(x))] - c[np.clip(i - k, 0, len(x))]) / k


def _norm(x, peak=0.9):
    m = np.max(np.abs(x)) or 1.0
    return x * (peak / m)


def _fade(x, a_ms=3, r_ms=20):
    a, r = int(SR * a_ms / 1000), int(SR * r_ms / 1000)
    x = x.copy()
    if a:
        x[:a] *= np.linspace(0, 1, a)
    if r:
        x[-r:] *= np.linspace(1, 0, r)
    return x


# ── Soundeffekte ──────────────────────────────────────────────────────────────

def whoosh(dur=0.55, seed=1):
    t = _t(dur)
    body = _bandpass_sweep(_noise(len(t), seed), 300, 5200)
    env = np.sin(np.pi * t / dur) ** 2
    return _fade(_norm(body * env, 0.8))


def swish(seed=2):
    return whoosh(0.28, seed)


def pop():
    t = _t(0.09)
    f = 620 * np.exp(-t * 18) + 180
    return _fade(_norm(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 45), 0.75), 1, 10)


def click():
    t = _t(0.03)
    x = np.sin(2 * np.pi * 2100 * t) * np.exp(-t * 220) + 0.4 * _noise(len(t), 3) * np.exp(-t * 600)
    return _fade(_norm(x, 0.6), 0, 5)


def tick():
    t = _t(0.02)
    return _fade(_norm(np.sin(2 * np.pi * 3200 * t) * np.exp(-t * 300), 0.35), 0, 4)


def impact():
    t = _t(0.9)
    f = 42 + 95 * np.exp(-t * 14)
    sub = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 5.5)
    thump = _smooth(_noise(len(t), 4), 1.2) * np.exp(-t * 28) * 1.6
    return _fade(_norm(np.tanh(1.8 * (sub + thump)), 0.95), 1, 60)


def riser(dur=1.2):
    t = _t(dur)
    p = t / dur
    f = 180 * (12 ** p)
    tone = np.sin(2 * np.pi * np.cumsum(f) / SR) * 0.35
    air = _bandpass_sweep(_noise(len(t), 5), 500, 7000, 1.6) * 0.5
    return _fade(_norm((tone + air) * p ** 2, 0.7), 5, 12)


def ding():
    t = _t(1.1)
    x = sum(a * np.sin(2 * np.pi * 1046.5 * m * t) * np.exp(-t * d)
            for m, a, d in ((1, 1.0, 4.5), (2.76, 0.45, 7), (5.4, 0.2, 11)))
    return _fade(_norm(x, 0.55), 2, 80)


def success():
    a, b = ding(), ding()
    t = _t(1.3)
    out = np.zeros(len(t))
    out[:len(a)] += a * 0.8
    shifted = np.interp(np.arange(0, len(b), 1.26), np.arange(len(b)), b)  # eine Terz höher
    off = int(SR * 0.13)
    out[off:off + len(shifted)] += shifted[:len(out) - off] * 0.8
    return _fade(_norm(out, 0.6), 2, 80)


SFX = {"whoosh": whoosh, "swish": swish, "pop": pop, "click": click, "tick": tick,
       "impact": impact, "riser": riser, "ding": ding, "success": success}

_cache = {}


def sfx(name):
    if name not in SFX:
        raise KeyError(f"unbekannter Soundeffekt: {name} (es gibt: {', '.join(SFX)})")
    if name not in _cache:
        _cache[name] = SFX[name]().astype(np.float32)
    return _cache[name]


# ── Musik ─────────────────────────────────────────────────────────────────────

def _hz(midi):
    return 440.0 * 2 ** ((midi - 69) / 12)


CHORDS = [(57, 60, 64, 69), (53, 57, 60, 65), (48, 55, 60, 64), (55, 59, 62, 67)]  # Am F C G


def _pad(chord, sec, detune):
    t = _t(sec)
    x = np.zeros(len(t))
    for m in chord:
        f = _hz(m) * detune
        x += np.sin(2 * np.pi * f * t) + 0.35 * np.sin(2 * np.pi * 2 * f * t + 0.5) \
            + 0.12 * np.sin(2 * np.pi * 3 * f * t)
    a = min(0.45 * sec, 0.9)
    env = np.minimum(1, t / a) * np.minimum(1, (sec - t) / a)
    return x * env / len(chord)


def _loop(style):
    bpm = {"ambient": 80, "drive": 104, "chill": 90}[style]
    beat = 60 / bpm
    bar = 4 * beat
    n_bar = int(SR * bar)
    total = n_bar * len(CHORDS) * 2
    L, R = np.zeros(total), np.zeros(total)
    for i in range(len(CHORDS) * 2):
        ch = CHORDS[i % len(CHORDS)]
        for buf, det in ((L, 0.997), (R, 1.003)):
            p = _pad(ch, bar + 0.5, det) * 0.5
            a = i * n_bar
            end = min(total, a + len(p))
            buf[a:end] += p[:end - a]
            if end - a < len(p):                      # Ausklang läuft in den Loop-Anfang
                buf[:len(p) - (end - a)] += p[end - a:]
        if style in ("drive", "chill"):
            root = _hz(ch[0] - 12)
            for e in range(8):                         # Bass in Achteln
                if style == "chill" and e % 2:
                    continue
                t = _t(beat / 2)
                note = (np.sin(2 * np.pi * root * t) + 0.3 * np.sin(2 * np.pi * 2 * root * t)) \
                    * np.exp(-t * 7) * 0.32
                a = i * n_bar + int(e * beat / 2 * SR)
                L[a:a + len(note)] += note[:total - a]
                R[a:a + len(note)] += note[:total - a]
            for b in range(4):                         # Kick und Hi-Hat
                t = _t(0.28)
                kick = np.sin(2 * np.pi * np.cumsum(45 + 90 * np.exp(-t * 30)) / SR) * np.exp(-t * 11) * 0.55
                a = i * n_bar + int(b * beat * SR)
                if style == "drive" or b % 2 == 0:
                    L[a:a + len(kick)] += kick[:total - a]
                    R[a:a + len(kick)] += kick[:total - a]
                th = _t(0.05)
                hat = np.diff(_noise(len(th) + 1, 100 + b)) * np.exp(-th * 90) * 0.09
                a2 = a + int(beat / 2 * SR)
                if a2 + len(hat) <= total:
                    L[a2:a2 + len(hat)] += hat * 0.8
                    R[a2:a2 + len(hat)] += hat
    peak = max(np.max(np.abs(L)), np.max(np.abs(R))) or 1.0
    return np.stack([L, R], axis=1) * (0.8 / peak)


MUSIC = ("ambient", "chill", "drive")


def music(style, seconds):
    """Stereo-Musikbett in der gewünschten Länge, mit Ein- und Ausblende."""
    if style not in MUSIC:
        raise KeyError(f"unbekannter Musikstil: {style} (es gibt: {', '.join(MUSIC)}, none)")
    loop = _loop(style)
    n = int(SR * seconds)
    reps = -(-n // len(loop))
    out = np.tile(loop, (reps, 1))[:n].copy()
    fi, fo = min(n // 4, SR), min(n // 3, int(SR * 2.5))
    out[:fi] *= np.linspace(0, 1, fi)[:, None]
    out[-fo:] *= np.linspace(1, 0, fo)[:, None]
    return out.astype(np.float32)


def duck(music_st, voice_mono, depth=0.72):
    """Musik leiser machen, solange gesprochen wird."""
    env = _smooth(np.abs(voice_mono), 60)
    env = _smooth((env > 0.02).astype(float), 350)
    gain = 1.0 - depth * np.clip(env * 1.4, 0, 1)
    n = min(len(music_st), len(gain))               # Längen können um ein Sample abweichen
    return music_st[:n] * gain[:n, None]


# ── WAV ───────────────────────────────────────────────────────────────────────

def write_wav(path, data):
    data = np.asarray(data)
    if data.ndim == 1:
        data = data[:, None]
    pcm = (np.clip(data, -1, 1) * 32767).astype("<i2")
    with wave.open(str(path), "wb") as w:
        w.setnchannels(data.shape[1])
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def read_wav(path):
    """Mono float32 bei 44,1 kHz. Erwartet 16-Bit-PCM (studio.py wandelt vorher mit ffmpeg um)."""
    with wave.open(str(path), "rb") as w:
        if w.getsampwidth() != 2 or w.getframerate() != SR:
            raise ValueError(f"{path}: erwartet 16 Bit / {SR} Hz")
        raw = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2").astype(np.float32) / 32768
        if w.getnchannels() > 1:
            raw = raw.reshape(-1, w.getnchannels()).mean(axis=1)
    return raw


def main():
    ap = argparse.ArgumentParser(description="Soundeffekte und Musik erzeugen.")
    sub = ap.add_subparsers(dest="cmd")
    sub.add_parser("list")
    s = sub.add_parser("sfx"); s.add_argument("name"); s.add_argument("-o", "--out", required=True)
    m = sub.add_parser("music"); m.add_argument("style"); m.add_argument("-s", "--seconds", type=float, default=30)
    m.add_argument("-o", "--out", required=True)
    a = ap.parse_args()
    try:
        if a.cmd == "list":
            print("Soundeffekte:", ", ".join(SFX))
            print("Musik:", ", ".join(MUSIC) + ", none")
        elif a.cmd == "sfx":
            write_wav(a.out, sfx(a.name)); print(a.out)
        elif a.cmd == "music":
            write_wav(a.out, music(a.style, a.seconds)); print(a.out)
        else:
            print(__doc__.strip())
    except KeyError as e:
        sys.exit(str(e.args[0]))


if __name__ == "__main__":
    main()
