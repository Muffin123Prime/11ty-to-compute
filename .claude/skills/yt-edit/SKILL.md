---
name: yt-edit
description: >-
  Edit a raw recording: find dead air, filler and retakes from the
  transcript, then cut the file itself - pauses out, punch-in zooms, music
  under the voice, sound effects on the cuts. Use for "edit this", "schneide
  das", "cut the dead space", "tighten this video", "I rambled", or any
  request to shorten or polish footage.
---

# yt-edit

Two tools. `deadair.py` reads a transcript and prints what to cut. `autocut.py` cuts the file.

```bash
python3 autocut.py aufnahme.mp4 --plan                                   # show the cuts, change nothing
python3 autocut.py aufnahme.mp4 -o geschnitten.mp4 --music chill --sfx   # cut, zoom, music, effects
python3 autocut.py aufnahme.mp4 -o geschnitten.mp4 --remove 12.5-18,95-101.2 --zoom 1
```

`autocut.py` finds silence in the audio (`--noise`, `--min-silence`), keeps a breath on both sides
of speech, zooms in on every second segment so the jump reads as a cut, ducks the music under the
voice and sets the loudness to YouTube's level. Retakes and filler that `deadair.py` finds go in
as `--remove` ranges in seconds. Always run `--plan` first and check the new length; if it cuts
into words, lower `--noise` (for example `-42`).

## deadair.py

```bash
python3 deadair.py transcript.srt              # srt, vtt or whisper json
python3 deadair.py transcript.srt --floor 0.35 --json
```

No transcript yet? If the video is already on YouTube, even unlisted, pull its caption track:

```bash
python3 ../yt-fetch/transcript.py "$URL" --srt -o transcript.srt
```

Otherwise `whisper` or `faster-whisper` over the file works the same way. Do not guess at timings.

## What it finds

- **DEAD** - gaps longer than the floor, trimmed from the MIDDLE so both sides keep a breath.
  Cutting flush against speech is what makes a tightened take sound gasping.
- **FILLER** - cues that are nothing but "um", "so yeah", "basically".
- **REPEAT** - a sentence restarted. Compared against the last cue that was actually speech, not
  the literal previous cue, because most retakes have an "um" between the two attempts.

## What it will not do

`deadair.py` does not touch media. It has no opinion about your B-roll. A 40% cut on the report is a 40% cut
of SPEECH, and if the video has a long silent demo in it that number is wrong - check the report
against the footage before you trust the runtime at the bottom.

## The gate

This skill never publishes. Every output ends in a block the user copies, and the last line of
every run is the question: **ship it, or change it?**

If they want it on the channel, `/yt-publish` is the only skill in this pack that touches YouTube,
it uploads private unless they say otherwise, and it asks again before it does anything.
