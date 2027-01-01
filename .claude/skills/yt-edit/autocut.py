#!/usr/bin/env python3
"""autocut.py - schneidet eine echte Aufnahme automatisch: Pausen raus, Zoom-Schnitte,
Musik unter der Sprache, Soundeffekt an den Schnitten, Lautstärke auf YouTube-Niveau.

  python3 autocut.py aufnahme.mp4 -o geschnitten.mp4
  python3 autocut.py aufnahme.mp4 -o geschnitten.mp4 --music chill --zoom 1.12 --sfx
  python3 autocut.py aufnahme.mp4 --plan              # nur zeigen, was geschnitten würde
  python3 autocut.py aufnahme.mp4 -o x.mp4 --remove 12.5-18,95-101.2   # zusätzlich diese Stellen raus
  python3 autocut.py aufnahme.mp4 -o x.mp4 --srt untertitel.srt        # Untertitel einbrennen (bereits passend zum Schnitt)

Stille wird mit ffmpeg gemessen (--noise, --min-silence). Braucht ffmpeg, Python 3 und numpy.
"""
import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "yt-video"))
import audio  # noqa: E402

SR = audio.SR


def die(msg):
    sys.exit(f"autocut.py: {msg}")


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode:
        die(f"{cmd[0]} ist fehlgeschlagen:\n{r.stderr.strip()[-1200:]}")
    return r


def probe(path):
    r = run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
             "stream=width,height:format=duration", "-of", "csv=p=0", str(path)])
    nums = [x for x in re.split(r"[,\n]", r.stdout.strip()) if x]
    if len(nums) < 3:
        die(f"{path} hat keine Videospur")
    w, h, dur = int(nums[0]), int(nums[1]), float(nums[2])
    a = run(["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type",
             "-of", "csv=p=0", str(path)]).stdout.strip()
    if not a:
        die(f"{path} hat keine Tonspur; ohne Ton lassen sich keine Pausen finden")
    return w, h, dur


def silences(path, noise, min_sil):
    r = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(path), "-vn", "-af",
                        f"silencedetect=noise={noise}dB:d={min_sil}", "-f", "null", "-"],
                       capture_output=True, text=True)
    if r.returncode:
        die(f"ffmpeg konnte {path} nicht lesen:\n{r.stderr.strip()[-600:]}")
    starts = [float(x) for x in re.findall(r"silence_start: (-?[\d.]+)", r.stderr)]
    ends = [float(x) for x in re.findall(r"silence_end: (-?[\d.]+)", r.stderr)]
    return list(zip(starts, ends + [None] * (len(starts) - len(ends))))


def parse_ranges(spec):
    out = []
    for part in filter(None, (spec or "").split(",")):
        m = re.fullmatch(r"\s*([\d.]+)\s*-\s*([\d.]+)\s*", part)
        if not m or float(m.group(2)) <= float(m.group(1)):
            die(f"--remove versteht {part!r} nicht (Beispiel: 12.5-18,95-101.2, in Sekunden)")
        out.append((float(m.group(1)), float(m.group(2))))
    return out


def keep_segments(dur, cuts, pad, min_keep):
    cuts = sorted((max(0.0, a), min(dur, b if b is not None else dur)) for a, b in cuts)
    segs, pos = [], 0.0
    for a, b in cuts:
        a2, b2 = a + pad, b - pad                 # etwas Luft um die Sprache lassen
        if b2 <= a2:
            continue
        if a2 > pos:
            segs.append((pos, a2))
        pos = max(pos, b2)
    if pos < dur:
        segs.append((pos, dur))
    return [(a, b) for a, b in segs if b - a >= min_keep]


def main():
    ap = argparse.ArgumentParser(description="Aufnahme automatisch schneiden.")
    ap.add_argument("video")
    ap.add_argument("-o", "--out")
    ap.add_argument("--plan", action="store_true", help="nur den Schnittplan zeigen")
    ap.add_argument("--noise", type=float, default=-34, help="ab hier gilt es als Stille, in dB (Standard -34)")
    ap.add_argument("--min-silence", type=float, default=0.5, help="kürzere Pausen bleiben (Standard 0,5 s)")
    ap.add_argument("--pad", type=float, default=0.09, help="Luft vor und nach der Sprache (Standard 0,09 s)")
    ap.add_argument("--remove", help="zusätzliche Stellen entfernen: start-ende,start-ende")
    ap.add_argument("--zoom", type=float, default=1.1, help="jeder zweite Schnitt wird herangezoomt (1 = aus)")
    ap.add_argument("--music", default="none", help="ambient, chill, drive oder none")
    ap.add_argument("--music-volume", type=float, default=0.18)
    ap.add_argument("--sfx", action="store_true", help="leiser Soundeffekt an jedem Schnitt")
    ap.add_argument("--srt", help="Untertitel einbrennen")
    args = ap.parse_args()

    for t in ("ffmpeg", "ffprobe"):
        if not shutil.which(t):
            die(f"{t} fehlt")
    src = Path(args.video)
    if not src.exists():
        die(f"Datei nicht gefunden: {src}")
    if not args.plan and not args.out:
        die("-o DATEI fehlt (oder --plan benutzen)")
    if args.music != "none" and args.music not in audio.MUSIC:
        die(f"unbekannte Musik {args.music!r} (es gibt: {', '.join(audio.MUSIC)}, none)")
    if args.srt and not Path(args.srt).exists():
        die(f"Untertiteldatei nicht gefunden: {args.srt}")

    w, h, dur = probe(src)
    sil = silences(src, args.noise, args.min_silence)
    segs = keep_segments(dur, sil + parse_ranges(args.remove), args.pad, 0.2)
    if not segs:
        die("es bliebe nichts übrig; --noise niedriger stellen (z. B. -45)")
    kept = sum(b - a for a, b in segs)
    print(f"{src.name}: {dur:.1f} s, {len(sil)} Pausen gefunden, {len(segs)} Teile bleiben, "
          f"neu {kept:.1f} s ({100 * (1 - kept / dur):.0f} % kürzer)")
    if args.plan:
        for i, (a, b) in enumerate(segs, 1):
            print(f"{i:>4}  {a:8.2f} - {b:8.2f}  ({b - a:.2f} s)")
        return

    out = Path(args.out).resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="autocut-"))
    try:
        parts = []
        for i, (a, b) in enumerate(segs):
            z = args.zoom if (args.zoom > 1 and i % 2 == 1) else 1.0
            v = f"[0:v]trim={a:.3f}:{b:.3f},setpts=PTS-STARTPTS"
            if z > 1:
                v += f",crop=trunc(iw/{z}/2)*2:trunc(ih/{z}/2)*2,scale={w}:{h}"
            v += f",setsar=1[v{i}]"
            d = b - a
            au = (f"[0:a]atrim={a:.3f}:{b:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.012,"
                  f"afade=t=out:st={max(0, d - 0.012):.3f}:d=0.012[a{i}]")
            parts += [v, au]
        n = len(segs)
        parts.append("".join(f"[v{i}][a{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[vc][ac]")
        last = "[vc]"
        if args.srt:
            esc = str(Path(args.srt).resolve()).replace("\\", "/").replace(":", "\\:").replace("'", "\\'")
            parts.append(f"{last}subtitles='{esc}':force_style='Fontname=Inter,Fontsize=22,Bold=1,Outline=3,"
                         f"MarginV=40'[vs]")
            last = "[vs]"
        graph = tmp / "graph.txt"
        graph.write_text(";\n".join(parts), encoding="utf-8")
        cut = tmp / "cut.mp4"
        run(["ffmpeg", "-v", "error", "-y", "-i", str(src), "-filter_complex_script", str(graph),
             "-map", last, "-map", "[ac]", "-c:v", "libx264", "-preset", "medium", "-crf", "19",
             "-pix_fmt", "yuv420p", "-c:a", "pcm_s16le", "-ar", str(SR), "-ac", "1", str(cut.with_suffix(".mkv"))])
        cut = cut.with_suffix(".mkv")

        wav = tmp / "voice.wav"
        run(["ffmpeg", "-v", "error", "-y", "-i", str(cut), "-vn", "-c:a", "pcm_s16le", str(wav)])
        voice = audio.read_wav(wav)
        peak = float(np.max(np.abs(voice))) or 1.0
        voice = voice * (0.85 / peak)
        mix = np.stack([voice, voice], axis=1)
        if args.sfx:
            fx = np.zeros(len(voice), dtype=np.float32)
            t = 0.0
            for a, b in segs[:-1]:
                t += b - a
                s = audio.sfx("swish") * 0.22
                i0 = max(0, int(t * SR) - len(s) // 2)
                s = s[:len(fx) - i0]
                fx[i0:i0 + len(s)] += s
            mix += fx[:, None]
        if args.music != "none":
            bed = audio.music(args.music, len(voice) / SR)[:len(voice)] * args.music_volume
            bed = audio.duck(bed, voice)
            mix[:len(bed)] += bed
        mixed = tmp / "mix.wav"
        audio.write_wav(mixed, np.tanh(mix * 1.05))
        run(["ffmpeg", "-v", "error", "-y", "-i", str(cut), "-i", str(mixed), "-map", "0:v", "-map", "1:a",
             "-c:v", "copy", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
             "-movflags", "+faststart", "-shortest", str(out)])
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print(f"FERTIG {out}  ({kept:.1f} s)")


if __name__ == "__main__":
    main()
