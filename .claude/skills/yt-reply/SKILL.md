---
name: yt-reply
description: >-
  Reads the comments on the user's YouTube videos (through the YouTube Data
  API, or in YouTube Studio through Chrome) and replies to each in the
  user's voice. Posts after the user says yes, or on its own when
  youtube/kanal.json sets autopilot. Use for "reply to my comments", "answer
  my YouTube comments", "antworte auf die Kommentare", "what are people saying".
---

# Reply to your comments

## Autopilot

Steht in `youtube/kanal.json` im Projekt `"autopilot": true`, hat der Kanalinhaber dauerhaft
zugestimmt. Dann entfällt die Nachfrage in diesem Skill, und es gelten die Regeln aus
`/yt-autopilot`. Ohne diese Einstellung gilt alles unten unverändert.

## Through the API (no browser needed)

```bash
python3 ../yt-publish/ytapi.py comments --unanswered --json      # open comments, newest first
python3 ../yt-publish/ytapi.py reply KOMMENTAR_ID "Antwort" --dry-run
python3 ../yt-publish/ytapi.py reply KOMMENTAR_ID "Antwort"
```

Use this when `YT_REFRESH_TOKEN` is set. Sort the comments the way `/yt-comment` says (questions,
corrections, praise, bait), reply to at most `kommentare.max_pro_lauf` per run, and skip bait and
spam. Each reply costs API quota, so do not answer the same comment twice: `--unanswered` already
leaves out threads the channel has replied to. Hearts and pins are not available through the API.

## Chrome

This needs Claude connected to the user's Chrome: in Claude, **Customize,
then Connectors, then Chrome**, with the user signed in to YouTube there.
If it isn't connected, say how and stop. Never ask for a password.

## Read

Open **studio.youtube.com**, then **Comments** (left menu), tab **Published**,
filtered to comments you haven't replied to. Read them at a person's pace.
Group them: questions, thanks, disagreements, ideas for videos, spam.

## Draft

One reply each, in the user's voice (`~/.claude/youtube/voice.md`), short,
and never the same wording twice. Answer the actual question. Questions you
can't answer from the video: say so and leave them for the user. Note any
comment that asks for a video (that goes to `/yt-ideas`).

Show all drafts in one list. **Only after the user says yes**, post them one
by one in Studio, and heart the ones the user picks. Never delete, hide,
report or block anything yourself: point those out instead.
