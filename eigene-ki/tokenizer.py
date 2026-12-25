"""
Eigener Tokenizer (Byte-Level-BPE), komplett selbst geschrieben.

Was macht ein Tokenizer?
  Die KI rechnet nur mit Zahlen. Der Tokenizer zerlegt Text in Stücke
  ("Tokens") und gibt jedem Stück eine Nummer.

Wie lernt er?
  1. Am Anfang ist jedes Byte (0-255) ein eigenes Token. Damit kann man
     JEDEN Text darstellen, auch Umlaute, Emojis und Code.
  2. Dann zählt er, welche zwei Tokens am häufigsten nebeneinander stehen
     (z. B. "d" + "e"), und macht daraus ein neues Token "de".
  3. Das wiederholt er, bis der Wortschatz (vocab_size) voll ist.
  Häufige Wörter wie " def" oder " return" werden so zu einem einzigen Token.
"""

import heapq
import json
import re
from collections import Counter, defaultdict

# Text wird vorher grob in Wörter / Zahlen / Satzzeichen / Leerraum zerlegt.
# BPE verschmilzt nur innerhalb dieser Stücke, nie darüber hinweg.
VORZERLEGUNG = re.compile(
    r"""'(?:s|t|re|ve|m|ll|d)| ?[A-Za-zÀ-ÖØ-öø-ÿ_]+| ?[0-9]{1,3}| ?[^\sA-Za-zÀ-ÖØ-öø-ÿ_0-9]+|\s+(?!\S)|\s+"""
)

# Feste Sonder-Tokens. <|werkzeug|> und <|ergebnis|> sind für Werkzeuge
# (z. B. später PC- oder Browser-Steuerung). Die reservierten Plätze halten
# Raum für künftige Funktionen frei, ohne dass der Tokenizer neu gelernt
# und die KI neu trainiert werden muss.
SONDER_TOKENS = ["<|ende|>", "<|nutzer|>", "<|ki|>", "<|system|>", "<|werkzeug|>", "<|ergebnis|>"] + [
    f"<|reserviert_{i}|>" for i in range(10)]


class Tokenizer:
    def __init__(self):
        self.merges = {}          # (a, b) -> neue_id
        self.vocab = {i: bytes([i]) for i in range(256)}
        self.sonder = {}          # "<|ende|>" -> id
        self._cache = {}

    # ------------------------------------------------------------------ Lernen
    def lernen(self, text, vocab_size, ausgabe=True):
        assert vocab_size > 256 + len(SONDER_TOKENS)
        anzahl_merges = vocab_size - 256 - len(SONDER_TOKENS)

        # Jedes Stück nur einmal speichern, mit seiner Häufigkeit
        stuecke = Counter(VORZERLEGUNG.findall(text))
        woerter = [list(s.encode("utf-8")) for s in stuecke]
        haeufigkeit = list(stuecke.values())

        # Paare zählen und merken, in welchen Wörtern sie vorkommen
        paare = Counter()
        wo = defaultdict(set)
        for wi, w in enumerate(woerter):
            for a, b in zip(w, w[1:]):
                paare[(a, b)] += haeufigkeit[wi]
                wo[(a, b)].add(wi)

        # Heap: schnell das häufigste Paar finden. Veraltete Einträge werden
        # beim Herausnehmen übersprungen.
        heap = [(-n, p) for p, n in paare.items()]
        heapq.heapify(heap)

        for i in range(anzahl_merges):
            bestes = None
            while heap:
                n, p = heapq.heappop(heap)
                if paare.get(p, 0) == -n and -n > 0:
                    bestes = p
                    break
            if bestes is None or paare[bestes] < 2:
                break
            neue_id = 256 + i
            self.merges[bestes] = neue_id
            self.vocab[neue_id] = self.vocab[bestes[0]] + self.vocab[bestes[1]]

            # Nur die Wörter aktualisieren, die das Paar enthalten
            geaendert = set()
            for wi in list(wo[bestes]):
                w = woerter[wi]
                h = haeufigkeit[wi]
                for a, b in zip(w, w[1:]):
                    paare[(a, b)] -= h
                    if paare[(a, b)] <= 0:
                        del paare[(a, b)]
                    wo[(a, b)].discard(wi)
                    geaendert.add((a, b))
                neu = []
                j = 0
                while j < len(w):
                    if j < len(w) - 1 and (w[j], w[j + 1]) == bestes:
                        neu.append(neue_id)
                        j += 2
                    else:
                        neu.append(w[j])
                        j += 1
                woerter[wi] = neu
                for a, b in zip(neu, neu[1:]):
                    paare[(a, b)] += h
                    wo[(a, b)].add(wi)
                    geaendert.add((a, b))
            wo.pop(bestes, None)
            paare.pop(bestes, None)
            for p in geaendert:
                if p in paare:
                    heapq.heappush(heap, (-paare[p], p))

            if ausgabe and (i + 1) % 1000 == 0:
                print(f"  Tokenizer: {i + 1}/{anzahl_merges} Verschmelzungen")

        start = 256 + len(self.merges)
        self.sonder = {t: start + k for k, t in enumerate(SONDER_TOKENS)}
        for t, k in self.sonder.items():
            self.vocab[k] = t.encode("utf-8")
        self._cache = {}

    @property
    def vocab_size(self):
        return 256 + len(self.merges) + len(self.sonder)

    # ------------------------------------------------------------ Kodieren
    def _stueck_kodieren(self, stueck):
        if stueck in self._cache:
            return self._cache[stueck]
        ids = list(stueck.encode("utf-8"))
        while len(ids) >= 2:
            # Das Paar mit der frühesten (wichtigsten) Verschmelzung zuerst
            paar = min(zip(ids, ids[1:]), key=lambda p: self.merges.get(p, float("inf")))
            if paar not in self.merges:
                break
            neue_id = self.merges[paar]
            neu, j = [], 0
            while j < len(ids):
                if j < len(ids) - 1 and (ids[j], ids[j + 1]) == paar:
                    neu.append(neue_id)
                    j += 2
                else:
                    neu.append(ids[j])
                    j += 1
            ids = neu
        if len(self._cache) < 500_000:
            self._cache[stueck] = ids
        return ids

    def kodieren(self, text, sonder_erlauben=False):
        """Text -> Liste von Zahlen."""
        if sonder_erlauben and self.sonder:
            muster = "(" + "|".join(re.escape(t) for t in self.sonder) + ")"
            teile = re.split(muster, text)
        else:
            teile = [text]
        ids = []
        for teil in teile:
            if teil in self.sonder and sonder_erlauben:
                ids.append(self.sonder[teil])
                continue
            for stueck in VORZERLEGUNG.findall(teil):
                ids.extend(self._stueck_kodieren(stueck))
        return ids

    def dekodieren(self, ids):
        """Liste von Zahlen -> Text."""
        roh = b"".join(self.vocab.get(i, b"") for i in ids)
        return roh.decode("utf-8", errors="replace")

    # ---------------------------------------------------- Speichern / Laden
    def speichern(self, pfad):
        daten = {
            "merges": [[a, b, i] for (a, b), i in self.merges.items()],
            "sonder": self.sonder,
        }
        with open(pfad, "w", encoding="utf-8") as f:
            json.dump(daten, f)

    @classmethod
    def laden(cls, pfad):
        t = cls()
        with open(pfad, encoding="utf-8") as f:
            daten = json.load(f)
        for a, b, i in sorted(daten["merges"], key=lambda m: m[2]):
            t.merges[(a, b)] = i
            t.vocab[i] = t.vocab[a] + t.vocab[b]
        t.sonder = daten["sonder"]
        for tok, i in t.sonder.items():
            t.vocab[i] = tok.encode("utf-8")
        return t
