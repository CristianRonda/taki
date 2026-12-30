"""Música de la landing, hecha con código: rock suave e instrumental que da la vuelta sin corte.

Sale de la misma forma de sintetizar que la música del promo (marketing/promo/tools/music.py
y bocetos.py): cada instrumento es una función de numpy y se pega en el tiempo con at().
Todo es original: los acordes, el groove y las melodías se escribieron aquí, sin citar
ninguna canción.

Uso:
  python3 apps/site/scripts/music.py --sketch a        →  apps/site/scripts/takes/boceto-a.wav
  python3 apps/site/scripts/music.py --sketch all --opus .superpowers/sdd/tmp/music
  python3 apps/site/scripts/music.py --check apps/site/scripts/takes/boceto-a.wav

Bocetos (el dueño escucha y escoge uno; luego se alarga a 60–90 s):
  a  «Rock de sala»       100 BPM, Mi mayor, guitarras con overdrive tibio, batería con punch.
  b  «Neón»               108 BPM, Fa# menor, arpegio y colchón de synth, guitarra apagada.
  c  «Acústico eléctrico»  96 BPM, Re mayor, guitarra limpia punteada, escobillas y aro.
"""

import argparse
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.ndimage import minimum_filter1d, uniform_filter1d
from scipy.signal import butter, sosfilt

SR = 48000
HERE = Path(__file__).resolve().parent
TAKES = HERE / "takes"
FFMPEG = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

# Fondo de una página: más bajo que una canción (-14) para que no canse, y con margen de
# pico para que el Opus no recorte al decodificar.
TARGET_LUFS = -16.0
CEILING_DB = -1.8

RNG = np.random.default_rng(0)


# ---------- utilidades ----------
def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def tt(n):
    return np.arange(n) / SR


def lp(s, f, o=2):
    return sosfilt(butter(o, f, "low", fs=SR, output="sos"), s, axis=0)


def hp(s, f, o=2):
    return sosfilt(butter(o, f, "high", fs=SR, output="sos"), s, axis=0)


def bp(s, lo, hi, o=2):
    return sosfilt(butter(o, [lo, hi], "band", fs=SR, output="sos"), s, axis=0)


def decay(n, t60):
    return np.exp(-np.arange(n) / SR * 6.9 / t60)


def adsr(n, a=0.01, d=0.1, s=0.7, r=0.1):
    e = np.full(n, float(s))
    na = max(1, min(int(a * SR), n))
    e[:na] = np.linspace(0, 1, na)
    nd = min(int(d * SR), n - na)
    if nd > 0:
        e[na:na + nd] = np.linspace(1, s, nd)
    nr = min(int(r * SR), n)
    if nr > 0:
        e[-nr:] *= np.linspace(1, 0, nr)
    return e


def noise(n):
    return RNG.uniform(-1, 1, n)


def rms_db(x):
    return 20 * np.log10(np.sqrt(np.mean(x ** 2)) + 1e-12)


def circ(fn, x):
    """Aplica un filtro como si la pista no tuviera principio ni fin.

    Un filtro IIR arranca «en frío» y deja un saltito al inicio; si filtras tres copias
    seguidas y te quedas con la del medio, el final empalma con el principio sin costura.
    """
    n = len(x)
    return fn(np.concatenate([x, x, x]))[n:2 * n]


# ---------- la canción: un buffer circular ----------
class Song:
    """Todo se escribe en buffers del largo exacto del loop: lo que se pasa del final
    (la cola de un platillo, el eco) entra por el principio. Así la vuelta es perfecta por
    construcción y no hay que esconderla con fundidos."""

    def __init__(self, bpm, bars, seed):
        global RNG
        RNG = np.random.default_rng(seed)
        self.bpm = bpm
        self.beat = 60 / bpm
        self.bars = bars
        self.L = int(round(bars * 4 * self.beat * SR))
        self.buses = {}
        self.kicks = []

    def bus(self, name):
        if name not in self.buses:
            self.buses[name] = np.zeros((self.L, 2))
        return self.buses[name]

    def at(self, name, sig, beat, gain=1.0, pan=0.0, jitter=0.0):
        # Un poquito de desfase humano: a tiempo perfecto suena a máquina.
        t0 = beat * self.beat + (RNG.normal(0, jitter) if jitter else 0.0)
        pos = int(round(t0 * SR)) % self.L
        sig = sig[: self.L]
        left, right = np.cos((pan + 1) * np.pi / 4) * 1.414, np.sin((pan + 1) * np.pi / 4) * 1.414
        x = self.bus(name)
        done = 0
        while done < len(sig):
            k = min(len(sig) - done, self.L - pos)
            x[pos:pos + k, 0] += sig[done:done + k] * gain * left
            x[pos:pos + k, 1] += sig[done:done + k] * gain * right
            done += k
            pos = 0

    def duck(self, x, depth=0.4, rel=0.2):
        """Sidechain: el colchón se agacha con cada bombo para que el golpe respire."""
        g = np.ones(self.L)
        n = int(rel * SR)
        curve = 1 - depth * np.exp(-np.arange(n) / SR * 14)
        for b in self.kicks:
            i = int(round(b * self.beat * SR)) % self.L
            idx = (i + np.arange(n)) % self.L
            g[idx] = np.minimum(g[idx], curve)
        return x * g[:, None]

    def delay(self, x, beats, fb=0.35, taps=5):
        # En un buffer circular el eco es un np.roll: lo que sale por el final vuelve al inicio.
        d = int(round(beats * self.beat * SR))
        y = np.zeros_like(x)
        for k in range(1, taps + 1):
            echo = np.roll(x, d * k, axis=0)
            if k % 2:  # eco de ping-pong: alterna los lados
                echo = echo[:, ::-1]
            y += echo * fb ** (k - 1)
        return circ(lambda s: lp(hp(s, 300), 3500), y)

    def reverb(self, x, t60=1.8, pre=0.02, tone=5000):
        """Reverb por convolución circular (FFT del largo del loop): la cola del último
        compás suena encima del primero, como en una canción que da la vuelta."""
        n = int(t60 * SR)
        ir = noise((n, 2)) * np.exp(-np.arange(n) / SR * 6.9 / t60)[:, None]
        ir = lp(ir, tone)
        ir[: int(pre * SR)] = 0
        ir /= np.sqrt((ir ** 2).sum(axis=0))
        irf = np.fft.rfft(ir, n=self.L, axis=0)
        return np.fft.irfft(np.fft.rfft(x, axis=0) * irf, n=self.L, axis=0)


# ---------- instrumentos ----------
def ks(m, dur, bright=0.5, sustain=0.996, pick=0.27):
    """Cuerda pulsada (Karplus-Strong) con afinación fina.

    El retardo entero desafina las notas agudas (hasta 20 cents), y en un acorde con synth
    se nota. Un filtro de tres tomas mezcla el promedio de dos muestras con el de las dos
    siguientes: así el retardo total cae en el decimal justo y el brillo casi no cambia.
    """
    n = max(int(dur * SR), 64)
    D = SR / hz(m)
    p = int(D - 0.5)
    u = D - 0.5 - p
    a, b, c = 0.5 * (1 - u), 0.5, 0.5 * u
    y = np.zeros(n + p + 2)
    exc = lp(noise(p + 2), 900 + 5500 * bright)
    # La posición del plumillazo: restar una copia corrida apaga los armónicos de ese punto.
    exc = exc - np.roll(exc, max(1, int(pick * p)))
    y[: p + 2] = exc / (np.max(np.abs(exc)) + 1e-9)
    for st in range(p + 2, len(y), p):
        en = min(len(y), st + p)
        y[st:en] = sustain * (a * y[st - p:en - p] + b * y[st - p - 1:en - p - 1] + c * y[st - p - 2:en - p - 2])
    y = hp(y[:n], 70)
    return y * adsr(n, 0.0015, 0.05, 1, 0.04)


def strum(song, bus, notes, beat, beats, down=True, vel=1.0, pan=0.0, bright=0.5, muted=False, spread=0.009):
    """Un rasgueo: las cuerdas suenan una tras otra; hacia arriba, menos cuerdas y más suave."""
    order = notes if down else notes[::-1][:4]
    dur = beats * song.beat + 0.03
    for i, m in enumerate(order):
        s = ks(m, dur + (0 if muted else 0.02), bright * (1 if down else 0.85), 0.997)
        if muted:
            s *= decay(len(s), 0.14)
        g = vel * (1.0 if down else 0.7) * (0.92 + 0.08 * RNG.random())
        song.at(bus, s, beat + i * spread / song.beat, g, pan, jitter=0.003)


def drive(x, amount=3.0, cab=4800, low=110):
    """Overdrive suave y gabinete: saturación tanh con un pelín de asimetría (el «calor» de
    los armónicos pares) y un pasabajos que corta lo áspero, como el parlante de un ampli."""
    x = x / (np.max(np.abs(x)) + 1e-9)

    def chain(s):
        s = hp(s, low)
        s = np.tanh(amount * (s + 0.08 * s * s)) / np.tanh(amount)
        s = lp(s, cab, 4)
        return hp(s, 80)

    return circ(chain, x)


def bass(m, dur, tone=600, pick=0.25):
    n = int(dur * SR)
    t = tt(n)
    f = hz(m)
    s = np.sin(2 * np.pi * f * t) + 0.4 * np.sin(2 * np.pi * 2 * f * t) + 0.25 * (2 * ((t * f) % 1) - 1)
    s = lp(s, tone) + pick * bp(noise(n), 700, 2500) * decay(n, 0.01)
    return np.tanh(1.6 * s) * adsr(n, 0.004, 0.12, 0.75, 0.04)


def kick(punch=1.0):
    n = int(0.42 * SR)
    t = tt(n)
    f = 50 + 105 * np.exp(-t * 30)
    body = np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(n, 0.34)
    click = bp(noise(n), 1500, 4500) * decay(n, 0.006) * 0.35 * punch
    return np.tanh(1.5 * (body + click)) / np.tanh(1.5)


def snare(tone=1.0):
    n = int(0.35 * SR)
    t = tt(n)
    body = np.sin(2 * np.pi * 185 * t) * decay(n, 0.09) + 0.45 * np.sin(2 * np.pi * 320 * t) * decay(n, 0.05)
    wires = bp(noise(n), 1500, 6500) * decay(n, 0.2)
    return 0.55 * body * tone + 0.75 * wires


def hat(open_=False):
    n = int((0.3 if open_ else 0.07) * SR)
    # Banda de 6–11 kHz: el brillo del platillo sin el siseo que cansa en un fondo.
    return bp(noise(n), 6000, 11000) * decay(n, 0.28 if open_ else 0.035)


def crash():
    n = int(2.2 * SR)
    s = bp(noise(n), 2800, 9500) * decay(n, 1.9)
    return s * adsr(n, 0.002, 0.02, 1, 0.1)


def tom(m):
    n = int(0.5 * SR)
    t = tt(n)
    f = hz(m) * (1 + 0.35 * np.exp(-t * 30))
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * decay(n, 0.35) + 0.15 * bp(noise(n), 800, 3000) * decay(n, 0.01)


def rim():
    n = int(0.09 * SR)
    t = tt(n)
    return (0.5 * np.sin(2 * np.pi * 1600 * t) + bp(noise(n), 1800, 5500)) * decay(n, 0.03)


def brush_tap():
    n = int(0.25 * SR)
    t = tt(n)
    return bp(noise(n), 1500, 6000) * decay(n, 0.14) + 0.25 * np.sin(2 * np.pi * 190 * t) * decay(n, 0.06)


def brush_swish(dur):
    # La escobilla arrastrada: ruido que crece y se va, sin golpe.
    n = int(dur * SR)
    e = np.sin(np.pi * np.arange(n) / n) ** 2
    return bp(noise(n), 2500, 7500) * e


def shaker():
    n = int(0.08 * SR)
    return bp(noise(n), 4500, 9500) * adsr(n, 0.015, 0.02, 0.6, 0.04)


def supersaw(m, dur, voices=5, spread=0.16):
    n = int(dur * SR)
    t = tt(n)
    out = np.zeros(n)
    for k in range(voices):
        f = hz(m + (k - (voices - 1) / 2) * spread / 12)
        out += 2 * ((t * f + RNG.random()) % 1) - 1
    return out / voices


def synth_pad(ms, dur, bright=1600):
    s = sum(supersaw(m, dur) for m in ms) / len(ms)
    return lp(s, bright) * adsr(len(s), 0.4, 0.3, 0.85, 0.45)


def synth_pluck(m, dur=0.3, bright=2600):
    n = int(dur * SR)
    return lp(supersaw(m, dur, 3, 0.07), bright) * decay(n, dur * 0.8) * adsr(n, 0.002, 0.01, 1, 0.02)


# ---------- A: «Rock de sala» ----------
def sketch_a():
    s = Song(100, 12, seed=101)
    E, A_, Csm, B_ = (
        ("E", [40, 47, 52, 56, 59, 64], 28),
        ("A", [45, 52, 57, 61, 64], 33),
        ("C#m", [49, 56, 61, 64, 68], 37),
        ("B", [47, 54, 59, 63, 66], 35),
    )
    # (compás, tiempo inicial, tiempos, acorde): la vuelta de B a E cierra el loop.
    prog = [E, A_, Csm, B_, E, A_, (Csm, B_), A_, Csm, A_, E, B_]
    chords = []
    for bar, c in enumerate(prog):
        if isinstance(c[0], tuple):
            chords += [(bar * 4, 2, c[0]), (bar * 4 + 2, 2, c[1])]
        else:
            chords.append((bar * 4, 4, c))

    # Guitarras rítmicas dobladas (dos tomas distintas, una a cada lado): ancho sin trucos
    # de fase, así que en mono no se cancela nada.
    pattern = [(0, True, 1.0), (1, True, 0.8), (1.5, False, 0.6), (2.5, False, 0.65), (3, True, 0.85), (3.5, False, 0.6)]
    for take, pan in (("gtr_l", -0.65), ("gtr_r", 0.65)):
        for start, length, (_, notes, _) in chords:
            for p, down, v in pattern:
                if p >= length:
                    continue
                nxt = next((q for q, _, _ in pattern if q > p and q < length), length)
                strum(s, take, notes, start + p, nxt - p, down, v, pan, bright=0.45)

    # Bajo en corcheas; en el último octavo de cada acorde, la quinta lleva al siguiente.
    for start, length, (_, _, root) in chords:
        for k in range(int(length * 2)):
            m = root + (7 if k == length * 2 - 1 and length == 4 else 0)
            s.at("bass", bass(m, s.beat * 0.47), start + k * 0.5, 1.0 if k % 2 == 0 else 0.8, jitter=0.002)

    # Gancho de guitarra solista (compases 5–12), Mi mayor pentatónica.
    hook = [
        (16, 1, 71), (17, .5, 73), (17.5, .5, 71), (18, 1.5, 68), (19.5, .5, 66),
        (20, 1, 64), (21, .5, 66), (21.5, .5, 68), (22, 2, 69),
        (24, 1, 68), (25, 1, 66), (26, 1, 66), (27, 1, 63),
        (28, 1.5, 64), (29.5, .5, 66), (30, 2, 61),
        (32, 1, 73), (33, .5, 76), (33.5, .5, 73), (34, 1.5, 71), (35.5, .5, 68),
        (36, 1, 69), (37, .5, 71), (37.5, .5, 73), (38, 2, 76),
        (40, 1.5, 71), (41.5, .5, 68), (42, 2, 64),
        (44, 1, 66), (45, 1, 63), (46, 1.5, 59),
    ]
    for b, d, m in hook:
        s.at("lead", ks(m, d * s.beat + 0.12, 0.6, 0.9993), b, 1.0, 0.25, jitter=0.004)

    # Batería: bombo en 1, 3 y 3&; caja en 2 y 4; hi-hat en corcheas con acento.
    for bar in range(12):
        o = bar * 4
        for k in (0, 2, 2.5):
            s.at("drums", kick(), o + k, 1.0 if k != 2.5 else 0.75, jitter=0.002)
            s.kicks.append(o + k)
        for k in (1, 3):
            s.at("drums", snare(), o + k, 0.85, 0.05, jitter=0.002)
        for k in range(8):
            if bar == 11 and k >= 6:
                continue
            open_ = k == 7 and bar % 2 == 1
            s.at("drums", hat(open_), o + k * 0.5, (0.32 if k % 2 == 0 else 0.2) * (1.4 if open_ else 1), -0.3, jitter=0.003)
        if bar in (0, 4, 8):
            s.at("drums", crash(), o, 0.35, 0.4)
    # Redoble al final: lleva de vuelta al primer compás, donde cae el platillo.
    for k, (m, inst) in enumerate([(None, "s"), (None, "s"), (50, "t"), (45, "t")]):
        b = 44 + 3 + k * 0.25
        if inst == "s":
            s.at("drums", snare(), b, 0.55 + 0.1 * k, 0.05)
        else:
            s.at("drums", tom(m), b, 0.7, -0.2 if m == 50 else 0.2)

    gtr = drive(s.bus("gtr_l"), 3.0) * [[1, 0.15]] + drive(s.bus("gtr_r"), 3.0) * [[0.15, 1]]
    lead = drive(s.bus("lead"), 5.0, cab=4200)
    lead = lead + 0.25 * s.delay(lead, 0.75, 0.3)
    return s, mix_buses(s, {
        "drums": (s.bus("drums"), -18.5, 0.12),
        "bass": (circ(lambda x: lp(x, 1800), s.bus("bass")), -19.5, 0.0),
        "gtr": (gtr, -20.5, 0.18),
        "lead": (lead, -24.0, 0.3),
    })


# ---------- B: «Neón» ----------
def sketch_b():
    s = Song(108, 12, seed=202)
    Fsm = ([54, 57, 61, 66], [42, 49, 54], 30)
    D_ = ([54, 57, 62, 66], [38, 45, 50], 38)
    A_ = ([52, 57, 61, 64], [45, 52, 57], 33)
    E_ = ([52, 56, 59, 64], [40, 47, 52], 28)
    Bm = ([54, 59, 62, 66], [47, 54, 59], 35)
    prog = [Fsm, D_, A_, E_, Fsm, D_, A_, E_, Bm, D_, A_, E_]

    for bar, (pad_notes, power, root) in enumerate(prog):
        o = bar * 4
        s.at("pad", synth_pad(pad_notes, 4 * s.beat + 0.5), o, 1.0)
        # Arpegio en semicorcheas; en la última frase sube una octava para levantar la vuelta.
        tones = pad_notes + [pad_notes[0] + 12]
        order = [0, 2, 1, 3, 4, 3, 2, 1]
        lift = 12 if bar >= 8 else 0
        for k in range(16):
            m = tones[order[k % 8]] + 12 + lift
            acc = 1.0 if k % 4 == 0 else 0.7
            s.at("arp", synth_pluck(m, 0.28, 2400 + 600 * (bar >= 8)), o + k * 0.25, acc, 0.3 * (-1) ** k)
        # Guitarra apagada (palm mute) en corcheas, quinta y octava.
        for k in range(8):
            strum(s, "gtr", power, o + k * 0.5, 0.5, True, 1.0 if k % 2 == 0 else 0.8, -0.45, bright=0.3, muted=True, spread=0.004)
        # Bajo en corcheas con salto de octava en el «y» del 4.
        for k in range(8):
            m = root + (12 if k == 7 else 0)
            s.at("bass", bass(m, s.beat * 0.45, 700), o + k * 0.5, 1.0 if k % 2 == 0 else 0.85, jitter=0.0015)

        kicks = (0, 1.75, 2) if bar % 2 else (0, 2, 2.5)
        for k in kicks:
            s.at("drums", kick(1.2), o + k, 1.0 if k in (0, 2) else 0.7, jitter=0.0015)
            s.kicks.append(o + k)
        for k in (1, 3):
            s.at("drums", snare(), o + k, 0.85, 0.05, jitter=0.0015)
        for k in range(16):
            if bar == 11 and k >= 8:
                continue
            s.at("drums", hat(), o + k * 0.25, 0.24 if k % 2 == 0 else 0.12, -0.3, jitter=0.002)
        if bar in (0, 8):
            s.at("drums", crash(), o, 0.33, 0.4)
    # Subida de caja en la segunda mitad del último compás: anuncia la vuelta.
    for k in range(8):
        s.at("drums", snare(0.6), 44 + 2 + k * 0.25, 0.25 + 0.06 * k, 0.05)

    pad = s.duck(circ(lambda x: hp(x, 180), s.bus("pad")), 0.45)
    arp = s.duck(s.bus("arp"), 0.3)
    arp = arp + 0.35 * s.delay(arp, 0.75, 0.4)
    gtr = drive(s.bus("gtr"), 4.0, cab=3800)
    return s, mix_buses(s, {
        "drums": (s.bus("drums"), -18.5, 0.1),
        "bass": (circ(lambda x: lp(x, 1600), s.bus("bass")), -19.5, 0.0),
        "gtr": (gtr, -24.0, 0.1),
        "pad": (pad, -24.0, 0.35),
        "arp": (arp, -24.5, 0.3),
    })


# ---------- C: «Acústico eléctrico» ----------
def sketch_c():
    s = Song(96, 12, seed=303)
    Dmaj7 = ([38, 45, 50, 57, 61, 66], 38)
    Gmaj7 = ([43, 50, 55, 59, 62, 66], 43)
    Bm7 = ([47, 54, 57, 62, 66], 35)
    A_ = ([45, 52, 57, 61, 64], 33)
    Asus = ([45, 52, 57, 62, 64], 33)
    Em7 = ([40, 47, 50, 55, 59, 62], 40)
    prog = [Dmaj7, Gmaj7, Bm7, A_, Dmaj7, Gmaj7, Bm7, (Asus, A_), Em7, Gmaj7, Bm7, (Asus, A_)]

    chords = []
    for bar, c in enumerate(prog):
        if isinstance(c, tuple) and isinstance(c[0], tuple):
            chords += [(bar * 4, 2, c[0]), (bar * 4 + 2, 2, c[1])]
        else:
            chords.append((bar * 4, 4, c))

    # Punteo en corcheas: el bajo alterna entre la primera y la segunda cuerda del acorde,
    # y arriba van las agudas; cada nota queda sonando, como una guitarra limpia de verdad.
    pick = [0, 3, 2, 4, 1, 3, 2, 4]
    for start, length, (notes, _) in chords:
        for k in range(int(length * 2)):
            i = pick[(int(start * 2) + k) % 8]
            m = notes[min(i, len(notes) - 1)]
            v = 1.0 if k % 2 == 0 else 0.75
            s.at("gtr", ks(m, 1.8, 0.5, 0.998), start + k * 0.5, v, -0.35, jitter=0.004)

    for start, length, (_, root) in chords:
        s.at("bass", bass(root, length * s.beat * 0.6, 380, 0.08), start, 0.9, jitter=0.002)
        if length == 4:
            s.at("bass", bass(root + 7, s.beat * 1.2, 380, 0.08), start + 2.5, 0.65, jitter=0.002)

    # Melodía con overdrive ligero (compases 5–12): pocas notas, largas, que dejan aire.
    line = [
        (16, 2, 69), (18, 1, 71), (19, 1, 73),
        (20, 3, 74), (23, 1, 71),
        (24, 1.5, 69), (25.5, .5, 66), (26, 2, 69),
        (28, 3.5, 64),
        (32, 1, 67), (33, 1, 71), (34, 2, 74),
        (36, 1.5, 78), (37.5, .5, 76), (38, 2, 74),
        (40, 2, 73), (42, 1, 71), (43, 1, 69),
        (44, 2.5, 69),
    ]
    for b, d, m in line:
        s.at("lead", ks(m, d * s.beat + 0.3, 0.45, 0.9994), b, 1.0, 0.3, jitter=0.005)

    # Batería suave: bombo en 1 y 3&, aro en 2 y 4, escobillas arrastradas y un shaker.
    for bar in range(12):
        o = bar * 4
        for k, v in ((0, 0.9), (2.5, 0.6)):
            s.at("drums", kick(0.4), o + k, v, jitter=0.003)
            s.kicks.append(o + k)
        for k in (1, 3):
            s.at("drums", rim(), o + k, 0.55, 0.15, jitter=0.003)
            s.at("drums", brush_tap(), o + k, 0.35, -0.1, jitter=0.003)
        for k in range(4):
            s.at("drums", brush_swish(s.beat * 0.9), o + k, 0.13, -0.35 + 0.7 * (k % 2))
        for k in range(16):
            s.at("drums", shaker(), o + k * 0.25, 0.12 if k % 2 == 0 else 0.07, 0.45, jitter=0.003)

    gtr = drive(s.bus("gtr"), 1.3, cab=6000, low=90)
    gtr = gtr + 0.12 * s.delay(gtr, 1.5, 0.3)
    lead = drive(s.bus("lead"), 2.4, cab=3800)
    lead = lead + 0.35 * s.delay(lead, 0.75, 0.35)
    return s, mix_buses(s, {
        "drums": (s.bus("drums"), -21.0, 0.15),
        "bass": (circ(lambda x: lp(x, 900), s.bus("bass")), -20.5, 0.0),
        "gtr": (gtr, -20.0, 0.3),
        "lead": (lead, -23.0, 0.4),
    })


# ---------- mezcla y máster ----------
def mix_buses(song, buses):
    """Cada pista se lleva a un nivel RMS fijo antes de sumar: así la mezcla no depende de
    cuánto suene cada sintetizador por dentro, y los cambios de arreglo no la descuadran."""
    dry = np.zeros((song.L, 2))
    send = np.zeros((song.L, 2))
    for x, level, rev in buses.values():
        x = x * 10 ** ((level - rms_db(x)) / 20)
        dry += x
        send += x * rev
    wet = song.reverb(circ(lambda s: hp(s, 250), send), 1.9)
    return dry + 0.5 * wet


def master(x):
    def tone(s):
        s = hp(s, 32, 4)
        # Estante abajo de 60 Hz (unos -4 dB): el sub no se oye en una laptop pero sí se come
        # el margen de pico, y obliga al limitador a apretar.
        s = s - 0.37 * lp(s, 60, 2)
        # Estante suave arriba de 9 kHz: un fondo brillante cansa al ratito.
        s = s - 0.35 * hp(s, 9000, 2)
        # Graves en mono (debajo de 140 Hz): suena igual en un parlante de laptop o de celular.
        low = lp(s, 140, 4)
        return s - low + low.mean(axis=1, keepdims=True)

    x = circ(tone, x)
    for _ in range(4):
        lufs, _ = measure(x)
        x = limit(x * 10 ** ((TARGET_LUFS - lufs) / 20), 10 ** (CEILING_DB / 20))
    return x


def limit(x, ceiling, win=0.015):
    """Limitador de picos sin costura: la ganancia necesaria se pasa por un mínimo y luego
    por un promedio de la misma ventana (los dos circulares), así nunca se pasa del techo y
    el final del loop empalma con el principio."""
    need = np.minimum(1.0, ceiling / (np.max(np.abs(x), axis=1) + 1e-12))
    w = int(win * SR) | 1
    g = minimum_filter1d(need, w, mode="wrap")
    g = uniform_filter1d(g, w, mode="wrap")
    return x * np.minimum(g, need)[:, None]


def write_wav(path, x):
    pcm = np.clip(np.round(x * 32767), -32768, 32767).astype(np.int16)
    wavfile.write(path, SR, pcm)


def measure(x):
    """LUFS integrado y pico real con el ebur128 de ffmpeg, sobre dos vueltas seguidas
    (así la puerta del medidor no ve un final que en la página no existe)."""
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "m.wav"
        write_wav(f, np.concatenate([x, x]))
        return measure_file(f)


def measure_file(path):
    out = subprocess.run(
        [FFMPEG, "-hide_banner", "-nostats", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    ).stderr
    summary = out[out.rfind("Summary:"):]
    lufs = float(re.search(r"I:\s+(-?[\d.]+) LUFS", summary).group(1))
    peak = float(re.search(r"Peak:\s+(-?[\d.]+|-inf) dBFS", summary).group(1))
    return lufs, peak


# ---------- revisión (para quien no puede escuchar) ----------
def check(path, bpm=None):
    sr, pcm = wavfile.read(path)
    x = pcm.astype(np.float64) / 32768
    if x.ndim == 1:
        x = x[:, None]
    n = len(x)
    twice = np.concatenate([x, x])
    # La costura: el salto entre la última muestra y la primera contra los saltos normales.
    jumps = np.max(np.abs(np.diff(twice, axis=0)), axis=1)
    seam = jumps[n - 1]
    typical = np.percentile(jumps, 99.9)
    # Energía y espectro por ventanas de 20 ms alrededor de la costura contra el resto.
    hop = int(0.02 * sr)
    frames = np.abs(np.fft.rfft(twice[: (2 * n // hop) * hop].mean(axis=1).reshape(-1, hop) * np.hanning(hop), axis=1))
    flux = np.sum(np.maximum(0, np.diff(np.log1p(frames * 100), axis=0)), axis=1)
    # Tempo: autocorrelación del flujo espectral.
    onset = flux - flux.mean()
    ac = np.correlate(onset, onset, "full")[len(onset) - 1:]
    lags = np.arange(len(ac)) * hop / sr
    ok = (lags > 60 / 180) & (lags < 60 / 70)
    beat = lags[ok][np.argmax(ac[ok])]
    # La costura cae en un primer tiempo (bombo, a veces platillo), así que su flujo se
    # compara con el de los otros primeros tiempos: si la vuelta tuviera un clic o un hueco,
    # saltaría por encima de todos.
    bar = 4 * 60 / (bpm or 60 / beat)

    def flux_at(t):
        j = int(t * sr) // hop
        return flux[max(0, j - 2):j + 2].max()

    seam_flux = flux_at(n / sr)
    downbeats = [flux_at(k * bar) for k in range(1, int(n / sr / bar))]
    lufs, tp = measure_file(path)
    mono = x.mean(axis=1)
    corr = np.corrcoef(x[:, 0], x[:, -1])[0, 1] if x.shape[1] > 1 else 1.0
    mono_drop = rms_db(x) - rms_db(mono)
    print(f"{Path(path).name}: {n / sr:.2f} s, {lufs:.1f} LUFS, pico real {tp:.1f} dBFS")
    print(f"  costura: salto {seam:.4f} (p99.9 normal {typical:.4f}); flujo {seam_flux:.0f} "
          f"(otros primeros tiempos: mediana {np.median(downbeats):.0f}, máximo {max(downbeats):.0f})")
    print(f"  tempo por onsets: {60 / beat:.1f} BPM" + (f" (esperado {bpm})" if bpm else ""))
    print(f"  correlación L/R {corr:.2f}; en mono baja {mono_drop:.1f} dB")
    return {"lufs": lufs, "tp": tp, "bpm": 60 / beat, "seam": seam, "typical": typical}


SKETCHES = {
    "a": ("Rock de sala", sketch_a),
    "b": ("Neón", sketch_b),
    "c": ("Acústico eléctrico", sketch_c),
}


def main():
    ap = argparse.ArgumentParser(description="Bocetos de la música de la landing.")
    ap.add_argument("--sketch", choices=[*SKETCHES, "all"], help="qué boceto armar")
    ap.add_argument("--opus", type=Path, help="carpeta donde dejar también una copia Opus de 96 kbps")
    ap.add_argument("--check", type=Path, help="revisa un WAV: costura, tempo, loudness y mono")
    ap.add_argument("--bpm", type=float, help="con --check: el tempo esperado, para ubicar los compases")
    args = ap.parse_args()
    if args.check:
        check(args.check, args.bpm)
        return
    if not args.sketch:
        ap.error("falta --sketch o --check")
    TAKES.mkdir(exist_ok=True)
    for key in SKETCHES if args.sketch == "all" else [args.sketch]:
        name, build = SKETCHES[key]
        song, mix = build()
        out = TAKES / f"boceto-{key}.wav"
        write_wav(out, master(mix))
        print(f"listo: {out} («{name}», {song.bpm} BPM, {song.L / SR:.2f} s)")
        check(out, song.bpm)
        if args.opus:
            args.opus.mkdir(parents=True, exist_ok=True)
            opus = args.opus / f"boceto-{key}.opus"
            subprocess.run([FFMPEG, "-hide_banner", "-loglevel", "error", "-y", "-i", str(out), "-c:a", "libopus",
                            "-b:a", "96k", str(opus)], check=True)
            print(f"  opus: {opus} ({opus.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    sys.exit(main())
