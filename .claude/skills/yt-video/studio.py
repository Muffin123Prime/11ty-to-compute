#!/usr/bin/env python3
"""studio.py - baut aus einem Storyboard (JSON) ein fertiges Video: Sprache, Animationen,
Untertitel, Soundeffekte, Musik. Quer für lange Videos, hochkant für Shorts.

  python3 studio.py build storyboard.json -o out/            # langes Video (1920x1080)
  python3 studio.py build storyboard.json -o out/ --format short --scenes 2-4   # Short (1080x1920)
  python3 studio.py thumb storyboard.json -o out/thumb.jpg   # Thumbnail 1280x720
  python3 studio.py check storyboard.json                    # prüfen und Länge schätzen, nichts rendern
  python3 studio.py voices                                   # welche Stimme wird benutzt?

Braucht: Python 3 mit numpy, ffmpeg, Node mit Playwright/Chromium.
Aufbau des Storyboards: siehe SKILL.md und examples/demo.json.
"""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import audio  # noqa: E402

SR = audio.SR
FPS = 30
VOICE_START = 0.35          # Sprache beginnt kurz nach dem Szenenwechsel
TAIL = 0.55                 # Luft nach dem letzten Wort
MIN_DUR = {"title": 3.0, "bullets": 4.0, "stat": 3.5, "quote": 4.0, "compare": 5.0,
           "bars": 4.5, "image": 3.5, "outro": 4.0, "post": 4.5, "globe": 4.5}
TYPES = set(MIN_DUR) | {"clip"}
FORMATS = {"long": (1920, 1080), "short": (1080, 1920)}
ENV_FILES = [Path.home() / ".claude" / "youtube" / ".env", Path.cwd() / "youtube" / ".env",
             Path(__file__).resolve().parents[3] / "youtube" / ".env"]


def die(msg):
    sys.exit(f"studio.py: {msg}")


def run(cmd, **kw):
    r = subprocess.run(cmd, capture_output=True, text=True, **kw)
    if r.returncode:
        die(f"{cmd[0]} ist fehlgeschlagen:\n{(r.stderr or r.stdout).strip()[-1500:]}")
    return r


def load_env():
    for p in ENV_FILES:
        if p.exists():
            for line in p.read_text(encoding="utf-8").splitlines():
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, _, v = line.partition("=")
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


# ── Sprache ───────────────────────────────────────────────────────────────────

def pick_backend(wanted, lang):
    if wanted and wanted != "auto":
        return wanted
    if os.environ.get("ELEVENLABS_API_KEY"):
        return "elevenlabs"
    if os.environ.get("OPENAI_API_KEY"):
        return "openai"
    if os.environ.get("PIPER_MODEL") and Path(os.environ["PIPER_MODEL"]).exists():
        return "piper"
    if shutil.which("espeak-ng"):
        return "espeak"
    if lang.startswith("en") and has_flite():
        return "flite"
    return "silent"


def has_flite():
    r = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True)
    return " flite " in r.stdout


def _post(url, headers, body):
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            return resp.read()
    except urllib.error.HTTPError as e:
        die(f"Sprachdienst {url.split('/')[2]} antwortet mit {e.code}: {e.read()[:300].decode(errors='replace')}")
    except urllib.error.URLError as e:
        die(f"Sprachdienst {url.split('/')[2]} nicht erreichbar: {e.reason}")


def to_wav(src, dst):
    run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-ac", "1", "-ar", str(SR), "-c:a", "pcm_s16le", str(dst)])


def synth(text, backend, voice, lang, out_wav, work):
    """Text zu Sprache. Liefert eine Mono-WAV bei 44,1 kHz."""
    raw = work / (out_wav.stem + ".raw")
    if backend == "elevenlabs":
        vid = voice or os.environ.get("ELEVENLABS_VOICE_ID") or die("ELEVENLABS_VOICE_ID fehlt")
        data = _post(f"https://api.elevenlabs.io/v1/text-to-speech/{vid}",
                     {"xi-api-key": os.environ.get("ELEVENLABS_API_KEY", "ueber-proxy"), "Content-Type": "application/json",
                      "Accept": "audio/mpeg"},
                     {"text": text, "model_id": os.environ.get("ELEVENLABS_MODEL", "eleven_multilingual_v2")})
        raw.write_bytes(data)
    elif backend == "openai":
        data = _post("https://api.openai.com/v1/audio/speech",
                     {"Authorization": "Bearer " + os.environ.get("OPENAI_API_KEY", "ueber-proxy"), "Content-Type": "application/json"},
                     {"model": os.environ.get("OPENAI_TTS_MODEL", "gpt-4o-mini-tts"), "voice": voice or "onyx",
                      "input": text, "response_format": "mp3"})
        raw.write_bytes(data)
    elif backend == "piper":
        model = os.environ.get("PIPER_MODEL") or die("PIPER_MODEL fehlt (Pfad zur .onnx-Stimme)")
        r = subprocess.run([sys.executable, "-m", "piper", "-m", model, "-f", str(raw)],
                           input=text, capture_output=True, text=True)
        if r.returncode:
            die(f"piper ist fehlgeschlagen: {r.stderr.strip()[-400:]}")
    elif backend == "espeak":
        run(["espeak-ng", "-v", voice or lang[:2], "-s", "165", "-w", str(raw), text])
    elif backend == "flite":
        txt = work / (out_wav.stem + ".txt")
        txt.write_text(text, encoding="utf-8")
        esc = str(txt).replace("\\", "/").replace(":", "\\:")
        run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"flite=textfile='{esc}':voice={voice or 'slt'}",
             "-c:a", "pcm_s16le", str(raw) + ".wav"])
        raw = Path(str(raw) + ".wav")
    else:
        die(f"unbekannte Stimme/Backend: {backend}")
    to_wav(raw, out_wav)


def spoken(text):
    return re.sub(r"\*([^*]+)\*", r"\1", text or "").strip()


def voice_for(scene, idx, cfg, work, base):
    """Gibt (samples oder None, Sprechdauer in s) zurück."""
    say = spoken(scene.get("say"))
    if scene.get("audio"):
        src = (base / scene["audio"]).resolve()
        if not src.exists():
            die(f"Szene {idx + 1}: Audiodatei fehlt: {src}")
        wav = work / f"voice-{idx:02d}-file.wav"
        to_wav(src, wav)
        x = audio.read_wav(wav)
        return x, len(x) / SR
    if not say:
        return None, 0.0
    if cfg["backend"] == "silent":
        return None, max(1.2, len(say.split()) / 2.5)
    key = hashlib.sha1(f"{cfg['backend']}|{cfg['voice']}|{cfg['lang']}|{say}".encode()).hexdigest()[:12]
    wav = work / f"voice-{key}.wav"
    if not wav.exists():
        synth(say, cfg["backend"], cfg["voice"], cfg["lang"], wav, work)
    x = audio.read_wav(wav)
    # Stille am Anfang und Ende abschneiden
    loud = np.where(np.abs(x) > 0.01)[0]
    if len(loud):
        x = x[max(0, loud[0] - 400):min(len(x), loud[-1] + 2000)]
    return x, len(x) / SR


# ── Untertitel ────────────────────────────────────────────────────────────────

def caption_groups(text, t0, t1, per_group):
    """Verteilt die Wörter über die Sprechzeit (geschätzt nach Wortlänge, kein echtes Alignment)."""
    ws = spoken(text).split()
    if not ws or t1 <= t0:
        return []
    weight = [len(w) + 1.5 + (4 if w[-1] in ".!?" else 2 if w[-1] in ",;:" else 0) for w in ws]
    scale = (t1 - t0) / sum(weight)
    timed, t = [], t0
    for w, g in zip(ws, weight):
        timed.append({"w": w, "t0": round(t, 3), "t1": round(t + g * scale, 3)})
        t += g * scale
    groups, cur = [], []
    for item in timed:
        cur.append(item)
        if len(cur) >= per_group or item["w"][-1] in ".!?,;:":
            groups.append(cur)
            cur = []
    if cur:
        groups.append(cur)
    merged = []
    for g in groups:                                  # kein einzelnes Wort allein stehen lassen
        if merged and len(g) == 1 and len(merged[-1]) <= per_group:
            merged[-1] = merged[-1] + g
        else:
            merged.append(g)
    groups = merged
    return [{"t0": g[0]["t0"], "t1": g[-1]["t1"], "words": g} for g in groups]


def srt_time(t):
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02d}:{ms // 60000 % 60:02d}:{ms // 1000 % 60:02d},{ms % 1000:03d}"


# ── Storyboard ────────────────────────────────────────────────────────────────

def load_board(path):
    p = Path(path)
    if not p.exists():
        die(f"Storyboard nicht gefunden: {p}")
    try:
        sb = json.loads(p.read_text(encoding="utf-8"))
    except json.JSONDecodeError as e:
        die(f"{p} ist kein gültiges JSON: {e}")
    scenes = sb.get("scenes")
    if not isinstance(scenes, list) or not scenes:
        die("das Storyboard braucht eine Liste 'scenes' mit mindestens einer Szene")
    for i, s in enumerate(scenes):
        if s.get("type") not in TYPES:
            die(f"Szene {i + 1}: unbekannter Typ {s.get('type')!r} (es gibt: {', '.join(sorted(TYPES))})")
        if s["type"] == "clip" and not s.get("src"):
            die(f"Szene {i + 1}: ein clip braucht 'src'")
        if s["type"] == "image" and not s.get("src"):
            die(f"Szene {i + 1}: ein image braucht 'src'")
    return sb, p.resolve().parent


def pick_scenes(scenes, spec):
    if not spec:
        return list(range(len(scenes)))
    out = []
    for part in spec.split(","):
        a, _, b = part.partition("-")
        try:
            a, b = int(a), int(b or a)
        except ValueError:
            die(f"--scenes versteht {spec!r} nicht (Beispiel: 2-4 oder 1,3,5)")
        out += list(range(a - 1, b))
    bad = [i + 1 for i in out if i < 0 or i >= len(scenes)]
    if bad:
        die(f"--scenes: Szene {bad[0]} gibt es nicht (das Storyboard hat {len(scenes)})")
    return out


def get_ort(sb, s, i):
    """Ort einer Szene: {"name","lat","lon","land"}, ein Ländername oder ein Kürzel aus sb["orte"]."""
    o = s.get("ort")
    if not o:
        if s["type"] == "globe":
            die(f"Szene {i}: globe braucht 'ort'")
        return None
    o = (sb.get("orte") or {}).get(o, o) if isinstance(o, str) else o
    laender = json.loads((HERE / "karte" / "laender.json").read_text(encoding="utf-8"))
    find = {k.lower(): (n, v) for n, v in laender.items() for k in (n, v["en"], v["iso"]) if k}
    if isinstance(o, str):
        if o.lower() not in find:
            die(f"Szene {i}: Land {o!r} nicht gefunden. Städte brauchen name, lat, lon und land.")
        n, v = find[o.lower()]
        return {"name": n, "land": n, "lon": v["mitte"][0], "lat": v["mitte"][1]}
    try:
        lat, lon = float(o["lat"]), float(o["lon"])
    except (KeyError, TypeError, ValueError):
        die(f"Szene {i}: ort braucht name, lat und lon")
    if not (-90 <= lat <= 90 and -180 <= lon <= 180) or not o.get("name"):
        die(f"Szene {i}: ort ist ungültig: {o}")
    if o.get("land") and o["land"].lower() not in find:
        die(f"Szene {i}: Land {o['land']!r} nicht gefunden (siehe karte/laender.json)")
    return {"name": o["name"], "lat": lat, "lon": lon, "land": o.get("land", "")}


def reveal_count(s):
    t = s["type"]
    if t == "bullets":
        return len(s.get("items", []))
    if t == "bars":
        return len(s.get("data", []))
    if t == "compare":
        return 2
    if t in ("stat", "quote", "outro", "image", "post"):
        return 1
    return 0


def plan(sb, base, work, fmt, only, cfg):
    """Rechnet Dauer, Einblendzeiten, Untertitel und Soundeffekte jeder Szene aus."""
    W, H = FORMATS[fmt]
    short = fmt == "short"
    per_group = 3 if short else 5
    want_caps = sb.get("captions", True)
    plans, offset = [], 0.0
    idxs = pick_scenes(sb["scenes"], only)
    for n, i in enumerate(idxs):
        s = dict(sb["scenes"][i])
        s["ort"] = get_ort(sb, s, i + 1)
        voice, vlen = voice_for(s, i, cfg, work, base)
        if s["type"] == "clip":
            src = (base / s["src"]).resolve()
            if not src.exists():
                die(f"Szene {i + 1}: Clip fehlt: {src}")
            full = float(run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                              str(src)]).stdout.strip() or 0)
            a = float(s.get("start", 0))
            b = float(s.get("end", full))
            dur = max(0.5, min(b, full) - a)
            s["_src"], s["_start"] = str(src), a
        else:
            dur = max(MIN_DUR[s["type"]], VOICE_START + vlen + TAIL) if vlen else MIN_DUR[s["type"]]
            dur = float(s.get("duration", dur))
        dur = round(dur * FPS) / FPS
        k = reveal_count(s)
        if s["type"] in ("stat", "quote", "outro", "image", "post"):
            at = [0.7 if s["type"] in ("image", "post") else min(1.7, dur * 0.4)]
        elif s["type"] == "globe":
            at = [1.6]
        elif k:
            span = max(1.0, dur - 1.6)
            at = [round(0.7 + j * span / k, 2) for j in range(k)]
        else:
            at = []
        caps = caption_groups(s.get("say"), VOICE_START, VOICE_START + vlen, per_group) \
            if (want_caps and s.get("captions", True) and vlen) else []
        # Soundeffekte: Übergang, Einblendungen, Akzente
        events = []
        if s.get("sfx", True) is not False and sb.get("sfx", True):
            if n == 0:
                events.append((0.0, "impact", 0.8))
            else:
                events.append((-0.28, "whoosh", 0.7))
            if s["type"] == "globe":
                events.append((0.3, "swish", 0.5))
            for tt in at:
                events.append((tt, "pop", 0.5))
            if s["type"] == "stat":
                events.append((0.35 + float(s.get("countTime", 1.3)), "ding", 0.6))
                events.append((0.3, "riser", 0.35))
            if s["type"] == "outro":
                events.append((at[0] + 0.1, "success", 0.55))
            if isinstance(s.get("sfx"), str):
                events.append((0.1, s["sfx"], 0.7))
        for k2 in ("bgImage", "src"):
            if s.get(k2) and s["type"] != "clip":
                pth = (base / s[k2]).resolve()
                if not pth.exists():
                    die(f"Szene {i + 1}: Bild fehlt: {pth}")
                s[k2] = str(pth)
        plans.append({"i": i, "scene": s, "dur": dur, "offset": offset, "at": at, "caps": caps,
                      "voice": voice, "vlen": vlen, "events": events})
        offset += dur
    return plans, offset, (W, H), short


# ── Bild ──────────────────────────────────────────────────────────────────────

def figur(sb):
    """Das Maskottchen gehört zum hellen Stil; "maskottchen": false schaltet es ab."""
    return bool(sb.get("maskottchen", sb.get("style", "hell") not in ("bunt", "dunkel", "schlicht")))


def render_video(sb, plans, total, size, short, work, workers, stills=None):
    W, H = size
    jobs, parts = [], []
    for n, p in enumerate(plans):
        out = work / f"scene-{n:02d}.mp4"
        parts.append(out)
        s = p["scene"]
        prev = plans[n - 1]["scene"] if n else None
        if stills and s["type"] == "clip":
            continue
        if s["type"] == "clip":
            # Echtes Material: einpassen, unscharfer Hintergrund füllt die Ränder
            white = sb.get("style", "hell") not in ("bunt", "dunkel", "schlicht")
            vf = (f"[0:v]scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2:white,"
                  f"fade=t=in:d=0.3:color=white,fade=t=out:st={max(0, p['dur'] - 0.3):.3f}:d=0.3:color=white,"
                  f"fps={FPS},format=yuv420p[v]") if white else (f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=30:4,eq=brightness=-0.25[b];"
                  f"[0:v]scale={W}:{H}:force_original_aspect_ratio=decrease[f];[b][f]overlay=(W-w)/2:(H-h)/2,"
                  f"fps={FPS},format=yuv420p[v]")
            run(["ffmpeg", "-v", "error", "-y", "-ss", f"{s['_start']:.3f}", "-t", f"{p['dur']:.3f}", "-i", s["_src"],
                 "-filter_complex", vf, "-map", "[v]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18",
                 "-r", str(FPS), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
                 "-video_track_timescale", "15360", str(out)])
            continue
        data = {k: v for k, v in s.items() if not k.startswith("_") and k not in ("say", "audio", "sfx")}
        data.update({"W": W, "H": H, "fps": FPS, "dur": p["dur"], "offset": p["offset"], "total": total,
                     "short": short, "first": n == 0, "last": n == len(plans) - 1, "at": p["at"],
                     "captions": p["caps"], "theme": sb.get("theme", {}), "channel": sb.get("channel"),
                     "locale": sb.get("locale", "de-DE"), "style": sb.get("style", "hell"),
                     "nr": n, "figur": figur(sb), "vonOrt": prev and prev["ort"],
                     "vorKugel": bool(prev and prev["type"] == "globe"),
                     "nachKugel": n + 1 < len(plans) and plans[n + 1]["scene"]["type"] == "globe",
                     "vonMini": bool(prev and prev["ort"] == s["ort"] and prev["type"] not in ("globe", "clip"))})
        if stills:
            jobs.append({"scene": data, "still": f"{stills}-{p['i'] + 1:02d}.jpg", "t": p["dur"] * 0.75})
        else:
            jobs.append({"scene": data, "out": str(out)})
    if jobs:
        jf = work / "jobs.json"
        jf.write_text(json.dumps(jobs), encoding="utf-8")
        r = subprocess.run(["node", str(HERE / "render.cjs"), str(jf), "--workers", str(workers)])
        if r.returncode:
            die("das Rendern der Animationen ist fehlgeschlagen (siehe Meldung oben)")
    if stills:
        return None
    lst = work / "concat.txt"
    lst.write_text("".join(f"file '{p.as_posix()}'\n" for p in parts), encoding="utf-8")
    video = work / "video.mp4"
    run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", str(video)])
    return video


# ── Ton ───────────────────────────────────────────────────────────────────────

def clip_audio(p, work):
    s = p["scene"]
    wav = work / f"clip-{p['i']:02d}.wav"
    r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{s['_start']:.3f}", "-t", f"{p['dur']:.3f}",
                        "-i", s["_src"], "-vn", "-ac", "1", "-ar", str(SR), "-c:a", "pcm_s16le", str(wav)],
                       capture_output=True, text=True)
    return audio.read_wav(wav) if r.returncode == 0 and wav.exists() and wav.stat().st_size > 100 else None


def mix_audio(sb, plans, total, work):
    n = int(total * SR) + SR // 10
    voice = np.zeros(n, dtype=np.float32)
    fx = np.zeros(n, dtype=np.float32)

    def put(buf, x, t, gain=1.0):
        a = int(max(0, t) * SR)
        if a >= n:
            return
        x = x[:n - a]
        buf[a:a + len(x)] += x * gain

    for p in plans:
        if p["voice"] is not None:
            put(voice, p["voice"], p["offset"] + VOICE_START)
        if p["scene"]["type"] == "clip" and p["scene"].get("audio_on", True):
            ca = clip_audio(p, work)
            if ca is not None:
                put(voice, ca, p["offset"])
        for t, name, gain in p["events"]:
            put(fx, audio.sfx(name), p["offset"] + t, gain * float(sb.get("sfx_volume", 1.0 if sb.get("style") == "bunt" else 0.55)))

    peak = np.max(np.abs(voice))
    if peak > 0:
        voice *= 0.85 / peak
    out = np.stack([voice + fx, voice + fx], axis=1)
    style = sb.get("music", "chill" if sb.get("style") == "bunt" else "ambient")
    if style and style != "none":
        bed = audio.music(style, n / SR) * float(sb.get("music_volume", 0.22))
        bed = audio.duck(bed, voice)
        out[:len(bed)] += bed
    out = np.tanh(out * 1.05)                     # weicher Begrenzer
    wav = work / "audio.wav"
    audio.write_wav(wav, out)
    return wav


# ── Befehle ───────────────────────────────────────────────────────────────────

def voice_cfg(sb, args):
    lang = sb.get("lang", "de")
    v = sb.get("voice", {}) if isinstance(sb.get("voice"), dict) else {}
    backend = pick_backend(getattr(args, "tts", None) or v.get("backend"), lang)
    return {"backend": backend, "voice": v.get("id") or v.get("name"), "lang": lang}


def need_tools():
    for t in ("ffmpeg", "ffprobe", "node"):
        if not shutil.which(t):
            die(f"{t} fehlt. ffmpeg und Node.js müssen installiert sein.")


def cmd_build(args):
    need_tools()
    load_env()
    sb, base = load_board(args.storyboard)
    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    work = out_dir / ".work"
    work.mkdir(exist_ok=True)
    fmt = args.format or sb.get("format", "long")
    if fmt not in FORMATS:
        die(f"unbekanntes Format {fmt!r} (long oder short)")
    cfg = voice_cfg(sb, args)
    plans, total, size, short = plan(sb, base, work, fmt, args.scenes, cfg)
    mute = [p["i"] + 1 for p in plans if spoken(p["scene"].get("say")) and p["voice"] is None]
    files = sum(1 for p in plans if p["scene"].get("audio") and p["scene"]["type"] != "clip")
    voice_name = cfg["backend"] if cfg["backend"] != "silent" else ("dateien" if files and not mute else "silent")
    print(f"Stimme: {voice_name}" + (f", {files} Szenen aus Audiodateien" if files else ""))
    print(f"{len(plans)} Szenen, {total:.1f} s, {size[0]}x{size[1]}")
    if short and total > 180:
        print(f"ACHTUNG: {total:.0f} s ist für einen Short zu lang (YouTube erlaubt höchstens 3 Minuten).")
    if args.bilder:
        render_video(sb, plans, total, size, short, work, args.workers, out_dir / ("bild-short" if short else "bild"))
        print(f"FERTIG Einzelbilder in {out_dir}")
        return
    video = render_video(sb, plans, total, size, short, work, args.workers)
    wav = mix_audio(sb, plans, total, work)
    name = args.name or (("short" if short else "video") + ("-" + args.scenes.replace(",", "_") if args.scenes else ""))
    final = out_dir / f"{name}.mp4"
    run(["ffmpeg", "-v", "error", "-y", "-i", str(video), "-i", str(wav), "-map", "0:v", "-map", "1:a",
         "-c:v", "copy", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
         "-movflags", "+faststart", "-shortest", str(final)])
    # Untertiteldatei und Bericht
    srt, k = [], 1
    for p in plans:
        for g in p["caps"]:
            srt.append(f"{k}\n{srt_time(p['offset'] + g['t0'])} --> {srt_time(p['offset'] + g['t1'])}\n"
                       f"{' '.join(w['w'] for w in g['words'])}\n")
            k += 1
    (out_dir / f"{name}.srt").write_text("\n".join(srt), encoding="utf-8")
    report = {"file": str(final), "seconds": round(total, 2), "size": list(size), "voice": voice_name, "stumme_szenen": mute,
              "scenes": [{"n": p["i"] + 1, "type": p["scene"]["type"], "start": round(p["offset"], 2),
                          "seconds": round(p["dur"], 2), "spoken": round(p["vlen"], 2)} for p in plans]}
    (out_dir / f"{name}.json").write_text(json.dumps(report, indent=2, ensure_ascii=False), encoding="utf-8")
    if not args.keep:
        for f in work.glob("scene-*.mp4"):
            f.unlink()
    print(f"FERTIG {final}  ({total:.1f} s, {final.stat().st_size / 1e6:.1f} MB)")
    if mute:
        print(f"ACHTUNG: {len(mute)} Szenen mit Text haben KEINE Sprecherstimme (Szenen {', '.join(map(str, mute[:12]))}"
              f"{' ...' if len(mute) > 12 else ''}). Stimme einrichten, siehe SKILL.md, Abschnitt Stimme.")


def cmd_check(args):
    load_env()
    sb, _ = load_board(args.storyboard)
    cfg = voice_cfg(sb, args)
    total = 0.0
    for i, s in enumerate(sb["scenes"]):
        get_ort(sb, s, i + 1)
        words = len(spoken(s.get("say")).split())
        est = max(MIN_DUR.get(s["type"], 3.0), VOICE_START + words / 2.5 + TAIL) if words else MIN_DUR.get(s["type"], 3.0)
        if s["type"] == "clip":
            est = float(s.get("end", 0)) - float(s.get("start", 0)) or 5.0
        est = float(s.get("duration", est))
        total += est
        print(f"{i + 1:>3}  {s['type']:<8} ~{est:5.1f} s  {words:>3} Wörter")
    print(f"Geschätzt {total:.0f} s ({total / 60:.1f} min), Stimme: {cfg['backend']}")
    if cfg["backend"] == "silent":
        print("ACHTUNG: keine Sprecherstimme eingerichtet.")


def cmd_thumb(args):
    need_tools()
    sb, base = load_board(args.storyboard)
    t = dict(sb.get("thumbnail") or {})
    if not t.get("text"):
        die("im Storyboard fehlt 'thumbnail': {\"text\": \"HÖCHSTENS VIER WÖRTER\"}")
    if t.get("image"):
        img = (base / t["image"]).resolve()
        if not img.exists():
            die(f"Thumbnail-Bild fehlt: {img}")
        t["image"] = str(img)
    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    t.update({"type": "thumb", "W": 1280, "H": 720, "dur": 5, "fps": FPS, "short": False,
              "theme": sb.get("theme", {}), "style": sb.get("style", "hell"),
              "figur": figur(sb), "ort": get_ort(sb, {**t, "type": "thumb"}, "Thumbnail")})
    jf = out.parent / ".thumb-job.json"
    jf.write_text(json.dumps([{"scene": t, "still": str(out)}]), encoding="utf-8")
    r = subprocess.run(["node", str(HERE / "render.cjs"), str(jf)])
    jf.unlink(missing_ok=True)
    if r.returncode or not out.exists():
        die("das Thumbnail konnte nicht gerendert werden")
    kb = out.stat().st_size / 1024
    print(f"FERTIG {out}  1280x720, {kb:.0f} KB" + ("  (ACHTUNG: über 2 MB)" if kb > 2048 else ""))


def cmd_voices(args):
    load_env()
    b = pick_backend(None, args.lang)
    print(f"Für Sprache '{args.lang}' wird benutzt: {b}")
    print("Reihenfolge: ELEVENLABS_API_KEY > OPENAI_API_KEY > PIPER_MODEL > espeak-ng > flite (nur Englisch) > silent")


def main():
    ap = argparse.ArgumentParser(description="Video aus Storyboard bauen.")
    sub = ap.add_subparsers(dest="cmd")
    b = sub.add_parser("build")
    b.add_argument("storyboard")
    b.add_argument("-o", "--out", default="out")
    b.add_argument("--format", choices=sorted(FORMATS))
    b.add_argument("--scenes", help="nur diese Szenen, z. B. 2-4 oder 1,3")
    b.add_argument("--name", help="Dateiname ohne Endung")
    b.add_argument("--tts", help="auto, elevenlabs, openai, piper, espeak, flite, silent")
    b.add_argument("--workers", type=int, default=3)
    b.add_argument("--bilder", action="store_true", help="nur ein Prüfbild je Szene, in Sekunden fertig")
    b.add_argument("--keep", action="store_true", help="Zwischendateien behalten")
    c = sub.add_parser("check"); c.add_argument("storyboard"); c.add_argument("--tts")
    t = sub.add_parser("thumb"); t.add_argument("storyboard"); t.add_argument("-o", "--out", default="out/thumb.jpg")
    v = sub.add_parser("voices"); v.add_argument("--lang", default="de")
    args = ap.parse_args()
    if args.cmd == "build":
        cmd_build(args)
    elif args.cmd == "check":
        cmd_check(args)
    elif args.cmd == "thumb":
        cmd_thumb(args)
    elif args.cmd == "voices":
        cmd_voices(args)
    else:
        print(__doc__.strip())


if __name__ == "__main__":
    main()
