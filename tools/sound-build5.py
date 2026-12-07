# Звуки этапа 5 (город и музыка) — так же, как tools/sound-build.py: моно ogg (музыка — стерео)
# 07.12: clap и dog_far_* пересобирает tools/sound-build6.py (настоящий выстрел, целые лаи) — запускать его после этого файла.
# и огибающая громкости каждые 10 мс в public/snd/envelopes.json (дописывается).
#   py -I -X utf8 tools/sound-build5.py
# Источники и лицензии — в CREDITS.md.
import json
import os
import subprocess

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, lfilter

SR = 44100
OUT = 'public/snd'
D = '_downloads'
rng = np.random.default_rng(55)
ENV = os.path.join(OUT, 'envelopes.json')
envelopes = json.load(open(ENV, encoding='utf-8'))


def load(path, t0=0.0, t1=None, ch=1):
    tmp = os.path.join(D, '_tmp5.wav')
    args = ['ffmpeg', '-v', 'error', '-y', '-ss', str(t0)]
    if t1 is not None:
        args += ['-t', str(t1 - t0)]
    args += ['-i', path, '-ac', str(ch), '-ar', str(SR), tmp]
    subprocess.run(args, check=True)
    _, x = wavfile.read(tmp)
    os.remove(tmp)
    return x.astype(np.float32) / 32768.0


def fade(x, fin=0.005, fout=0.03):
    a, b = int(fin * SR), int(fout * SR)
    if a:
        x[:a] = (x[:a].T * np.linspace(0, 1, a)).T
    if b:
        x[-b:] = (x[-b:].T * np.linspace(1, 0, b)).T
    return x


def norm(x, peak_db=-1.0):
    return x * (10 ** (peak_db / 20) / (np.abs(x).max() + 1e-9))


def bp(x, lo, hi, order=2):
    b, a = butter(order, [lo / (SR / 2), hi / (SR / 2)], btype='band')
    return lfilter(b, a, x, axis=0)


def hp(x, lo, order=2):
    b, a = butter(order, lo / (SR / 2), btype='high')
    return lfilter(b, a, x, axis=0)


def loopify(x, xf=0.4):
    n = int(xf * SR)
    w = np.linspace(0, 1, n)
    if x.ndim == 2:
        w = w[:, None]
    head = x[:n] * w + x[-n:] * (1 - w)
    return np.concatenate([head, x[n:-n]])


def save(name, x, loop=False, q=5):
    x = np.clip(x, -1, 1).astype(np.float32)
    if not loop:
        x = fade(x)
    tmp = os.path.join(OUT, name + '.wav')
    wavfile.write(tmp, SR, (x * 32767).astype(np.int16))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libvorbis', '-q:a', str(q), os.path.join(OUT, name + '.ogg')], check=True)
    os.remove(tmp)
    m = np.abs(x) if x.ndim == 1 else np.abs(x).max(axis=1)
    hop = int(0.01 * SR)
    pk = [float(m[i:i + hop].max()) for i in range(0, len(m), hop)]
    envelopes[name] = {'dur': round(len(m) / SR, 3), 'loop': loop, 'peak': [max(-90, round(20 * np.log10(v + 1e-6))) for v in pk]}


def phrases(x, thr=0.15, gap=0.12, minlen=0.25):
    """нарезать запись на отдельные звуки по тишине"""
    hop = int(0.01 * SR)
    lv = np.array([np.abs(x[i:i + hop]).max() for i in range(0, len(x), hop)])
    on = lv > lv.max() * thr
    out, i, g = [], 0, int(gap * 100)
    while i < len(on):
        if on[i]:
            j = i
            while j < len(on) and on[j:j + g].any():
                j += 1
            if (j - i) / 100 >= minlen:
                out.append((max(0, i - 3) * hop, min(len(x), (j + 4) * hop)))
            i = j
        i += 1
    return out


N = os.path.join(D, 'nature2')
# собака (Wikimedia Commons, Amada44, CC BY-SA 3.0): отдельные лаи
k = 0
for f in ['Barking_of_a_dog.ogg', 'Barking_of_a_dog_2.ogg']:
    x = hp(load(os.path.join(N, f)), 150)
    for a, b in phrases(x, 0.2, 0.05, 0.08)[:3]:
        save(f'dog_{k}', norm(x[a:b], -2))
        k += 1
# собака вдалеке, во дворах (Commons, Nicholas Gemini, CC BY-SA 3.0)
x = hp(load(os.path.join(N, 'Barking_dog_in_Rome.ogg')), 200)
for j, (a, b) in enumerate(phrases(x, 0.4, 0.05, 0.06)[:4]):
    save(f'dog_far_{j}', norm(x[a:b], -3))
# сова ночью (Commons, Vianney Bajart, CC BY-SA 4.0)
x = hp(load(os.path.join(N, 'owl.oga')), 200)
for j, (a, b) in enumerate(phrases(x, 0.2, 0.4, 0.5)[:2]):
    save(f'owl_{j}', norm(x[a:b], -3))
# дождь (Commons, ezwa, общественное достояние) — петля 20 с
x = load(os.path.join(N, 'Rain_(1).ogg'), 5, 26.5)
save('rain_loop', norm(loopify(x), -4), loop=True)
# вода в трубе (Commons, TwoWings, CC BY 3.0) — петля
x = load(os.path.join(N, 'Brook_sound.ogg'), 0.5, 15.8)
save('water_loop', norm(loopify(x), -4), loop=True)
# телефон (Commons, CianMcCann, CC BY-SA 3.0): два звонка
x = load(os.path.join(N, 'Model_500_Telephone_British_ring.ogg'), 0.2, 6.4)
save('phone_ring', norm(x, -3))
# разговор: Чехов, «Предложение», чтение по ролям LibriVox (общественное достояние) — 76,3…115,1 с
x = load(os.path.join(D, 'speech', 'predlozhenie_0-150.wav'), 76.3, 115.1)
save('talk', norm(hp(x, 90), -2))

# ── синтез
# хлопок (как выстрел в тишине): несколько коротких всплесков шума, корпус ладоней ~1 кГц
n = int(0.35 * SR)
t = np.arange(n) / SR
y = np.zeros(n)
for d in (0.0, 0.006, 0.013):
    i = int(d * SR)
    m = n - i
    y[i:] += rng.standard_normal(m) * np.exp(-t[:m] / 0.012)
y = bp(y, 700, 3500) + 0.3 * bp(y, 1000, 1300, 3)
save('clap', norm(y, -1))
# гул железного контейнера: моды коробки 6×2,4×2,6 м, низкие и длинные + звон листа
for v in range(2):
    n = int(3.2 * SR)
    t = np.arange(n) / SR
    modes = [(41, 2.4), (58, 1.9), (83, 1.6), (117, 1.2), (164, 0.9), (231, 0.6), (390, 0.35), (612, 0.25)]
    y = sum(rng.uniform(0.4, 1.0) * np.sin(2 * np.pi * f * (1 + 0.01 * v) * t + rng.uniform(0, 6)) * np.exp(-t / tau) for f, tau in modes)
    y *= 1 - np.exp(-t / 0.004)
    save(f'container_{v}', norm(y, -2))

# ── музыка миссии: 6 дорожек в одной тональности (OpenGameArt, VividReality, «Tension Based Loops», CC BY 3.0)
L = os.path.join(D, 'music', 'tension', 'Loops')
for f, name in [('Picked Noise 1', 'mus_noise'), ('Picked Pulse 1', 'mus_pulse1'), ('Picked Pulse 2', 'mus_pulse2'), ('Picked Saw 1', 'mus_saw1'), ('Picked Saw 2', 'mus_saw2'), ('Picked Saw 3', 'mus_saw3')]:
    x = load(os.path.join(L, f + '.wav'), ch=2)
    save(name, x * 0.9, loop=True, q=4)
# радио: «Midnight Cruiser», Zane Little Music (OpenGameArt, CC0) — 75 с
x = load(os.path.join(D, 'music', 'midnight_cruiser.mp3'), 20, 95, ch=2)
save('radio_loop', norm(loopify(x, 1.0), -2), loop=True, q=4)

json.dump(envelopes, open(ENV, 'w', encoding='utf-8'), ensure_ascii=False)
new = [k for k in envelopes if k.startswith(('dog', 'owl', 'rain', 'water', 'phone', 'talk', 'clap', 'container', 'mus_', 'radio'))]
print('звуков этапа 5:', len(new), ', '.join(f'{k} {envelopes[k]["dur"]} с' for k in new))
