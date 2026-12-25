"""
Das Gehirn der KI: ein Transformer, selbst geschrieben.

Gleiche Grundbauart wie moderne Sprachmodelle:
  - Token-Einbettung   : jede Token-Nummer wird zu einem Zahlenvektor
  - N Blöcke, jeder mit
      * Aufmerksamkeit (Attention): jedes Token schaut auf alle Tokens davor
      * Feed-Forward-Netz (SwiGLU): verarbeitet, was es gesehen hat
  - RMSNorm            : hält die Zahlen stabil
  - RoPE               : sagt dem Modell, an welcher Position ein Token steht
  - Ausgabe            : Wahrscheinlichkeit für jedes mögliche nächste Token

Das Modell lernt genau eine Sache: das nächste Token vorhersagen.
Aus dieser einfachen Aufgabe entsteht alles andere (Code, Sätze, Antworten).
"""

import math
from dataclasses import dataclass, asdict

import torch
import torch.nn as nn
import torch.nn.functional as F


@dataclass
class Konfig:
    vocab_size: int = 16384
    kontext: int = 512        # wie viele Tokens das Modell gleichzeitig sieht
    schichten: int = 8
    koepfe: int = 8
    breite: int = 512         # Größe der Zahlenvektoren
    dropout: float = 0.0

    def als_dict(self):
        return asdict(self)


# Größen-Vorlagen. Wähle passend zu deiner Grafikkarte (siehe README).
GROESSEN = {
    "test":   dict(kontext=256,  schichten=4,  koepfe=4,  breite=128),   # ~3 Mio., läuft auf CPU
    "klein":  dict(kontext=512,  schichten=8,  koepfe=8,  breite=512),   # ~33 Mio., ab 6-8 GB
    "mittel": dict(kontext=1024, schichten=12, koepfe=12, breite=768),   # ~95 Mio., ab 12 GB
    "gross":  dict(kontext=1024, schichten=24, koepfe=16, breite=1024),  # ~320 Mio., ab 24 GB
    "riesig": dict(kontext=2048, schichten=24, koepfe=16, breite=1536),  # ~700 Mio., 2x24 GB / 48 GB
}


class RMSNorm(nn.Module):
    def __init__(self, dim, eps=1e-6):
        super().__init__()
        self.eps = eps
        self.gewicht = nn.Parameter(torch.ones(dim))

    def forward(self, x):
        return x * torch.rsqrt(x.float().pow(2).mean(-1, keepdim=True) + self.eps).type_as(x) * self.gewicht


def rope_vorbereiten(kopf_dim, laenge, basis=10000.0):
    freq = 1.0 / (basis ** (torch.arange(0, kopf_dim, 2).float() / kopf_dim))
    t = torch.arange(laenge).float()
    winkel = torch.outer(t, freq)
    return torch.cos(winkel), torch.sin(winkel)


def rope_anwenden(x, cos, sin):
    # x: (B, Köpfe, T, kopf_dim). Paare von Zahlen werden um einen Winkel gedreht,
    # der von der Position abhängt.
    x1, x2 = x[..., ::2], x[..., 1::2]
    cos, sin = cos[None, None], sin[None, None]
    gedreht = torch.stack((x1 * cos - x2 * sin, x1 * sin + x2 * cos), dim=-1)
    return gedreht.flatten(-2).type_as(x)


class Aufmerksamkeit(nn.Module):
    def __init__(self, k: Konfig):
        super().__init__()
        assert k.breite % k.koepfe == 0
        self.koepfe = k.koepfe
        self.kopf_dim = k.breite // k.koepfe
        self.qkv = nn.Linear(k.breite, 3 * k.breite, bias=False)
        self.aus = nn.Linear(k.breite, k.breite, bias=False)
        self.dropout = k.dropout

    def forward(self, x, cos, sin):
        B, T, C = x.shape
        q, kk, v = self.qkv(x).split(C, dim=2)
        q = q.view(B, T, self.koepfe, self.kopf_dim).transpose(1, 2)
        kk = kk.view(B, T, self.koepfe, self.kopf_dim).transpose(1, 2)
        v = v.view(B, T, self.koepfe, self.kopf_dim).transpose(1, 2)
        q, kk = rope_anwenden(q, cos, sin), rope_anwenden(kk, cos, sin)
        # is_causal=True: ein Token darf nur nach links (in die Vergangenheit) schauen
        y = F.scaled_dot_product_attention(
            q, kk, v, is_causal=True, dropout_p=self.dropout if self.training else 0.0
        )
        y = y.transpose(1, 2).contiguous().view(B, T, C)
        return self.aus(y)


class FeedForward(nn.Module):
    def __init__(self, k: Konfig):
        super().__init__()
        versteckt = int(8 * k.breite / 3)
        versteckt = 64 * ((versteckt + 63) // 64)
        self.w1 = nn.Linear(k.breite, versteckt, bias=False)
        self.w3 = nn.Linear(k.breite, versteckt, bias=False)
        self.w2 = nn.Linear(versteckt, k.breite, bias=False)
        self.drop = nn.Dropout(k.dropout)

    def forward(self, x):
        return self.drop(self.w2(F.silu(self.w1(x)) * self.w3(x)))


class Block(nn.Module):
    def __init__(self, k: Konfig):
        super().__init__()
        self.norm1 = RMSNorm(k.breite)
        self.attn = Aufmerksamkeit(k)
        self.norm2 = RMSNorm(k.breite)
        self.ff = FeedForward(k)

    def forward(self, x, cos, sin):
        x = x + self.attn(self.norm1(x), cos, sin)
        x = x + self.ff(self.norm2(x))
        return x


class SprachModell(nn.Module):
    def __init__(self, k: Konfig):
        super().__init__()
        self.k = k
        self.einbettung = nn.Embedding(k.vocab_size, k.breite)
        self.drop = nn.Dropout(k.dropout)
        self.bloecke = nn.ModuleList([Block(k) for _ in range(k.schichten)])
        self.norm = RMSNorm(k.breite)
        self.kopf = nn.Linear(k.breite, k.vocab_size, bias=False)
        self.kopf.weight = self.einbettung.weight  # Gewichte teilen spart Speicher

        cos, sin = rope_vorbereiten(k.breite // k.koepfe, k.kontext)
        self.register_buffer("rope_cos", cos, persistent=False)
        self.register_buffer("rope_sin", sin, persistent=False)

        self.apply(self._init)
        for name, p in self.named_parameters():
            if name.endswith("aus.weight") or name.endswith("w2.weight"):
                nn.init.normal_(p, mean=0.0, std=0.02 / math.sqrt(2 * k.schichten))

    @staticmethod
    def _init(m):
        if isinstance(m, nn.Linear):
            nn.init.normal_(m.weight, mean=0.0, std=0.02)
        elif isinstance(m, nn.Embedding):
            nn.init.normal_(m.weight, mean=0.0, std=0.02)

    def anzahl_parameter(self):
        return sum(p.numel() for p in self.parameters())

    def forward(self, idx, ziele=None, maske=None):
        B, T = idx.shape
        assert T <= self.k.kontext, f"Text zu lang ({T} > {self.k.kontext})"
        x = self.drop(self.einbettung(idx))
        cos, sin = self.rope_cos[:T], self.rope_sin[:T]
        for b in self.bloecke:
            x = b(x, cos, sin)
        logits = self.kopf(self.norm(x))
        if ziele is None:
            return logits, None
        verlust = F.cross_entropy(
            logits.view(-1, logits.size(-1)).float(), ziele.view(-1), reduction="none"
        )
        if maske is not None:
            m = maske.view(-1).float()
            verlust = (verlust * m).sum() / m.sum().clamp(min=1.0)
        else:
            verlust = verlust.mean()
        return logits, verlust

    @torch.no_grad()
    def erzeugen(self, idx, max_neu=200, temperatur=0.8, top_k=50, top_p=0.95,
                 stopp_ids=(), wiederholungs_strafe=1.1):
        """Schreibt Token für Token weiter."""
        for _ in range(max_neu):
            kontext = idx[:, -self.k.kontext:]
            logits, _ = self(kontext)
            logits = logits[:, -1, :].float()
            if wiederholungs_strafe != 1.0:
                gesehen = torch.unique(kontext[0, -256:])
                werte = logits[0, gesehen]
                logits[0, gesehen] = torch.where(werte > 0, werte / wiederholungs_strafe,
                                                 werte * wiederholungs_strafe)
            if temperatur <= 0:
                naechstes = logits.argmax(-1, keepdim=True)
            else:
                logits = logits / temperatur
                if top_k:
                    v, _ = torch.topk(logits, min(top_k, logits.size(-1)))
                    logits[logits < v[:, [-1]]] = -float("inf")
                wahrsch = F.softmax(logits, dim=-1)
                if top_p and top_p < 1.0:
                    sortiert, reihenfolge = torch.sort(wahrsch, descending=True)
                    kumuliert = sortiert.cumsum(-1)
                    sortiert[kumuliert - sortiert > top_p] = 0
                    sortiert /= sortiert.sum(-1, keepdim=True)
                    wahl = torch.multinomial(sortiert, 1)
                    naechstes = reihenfolge.gather(-1, wahl)
                else:
                    naechstes = torch.multinomial(wahrsch, 1)
            idx = torch.cat([idx, naechstes], dim=1)
            yield naechstes.item()
            if naechstes.item() in stopp_ids:
                break
