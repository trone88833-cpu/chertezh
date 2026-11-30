# Сборка звуков для движка — заранее (см. docs/карта/звук.md):
#  • каждый звук → моно ogg в public/snd/;
#  • для каждого считаем «огибающую громкости»: пик в каждые 10 мс (дБ). Во время игры цех знает,
#    какой момент записи идёт, и по этой огибающей понимает, насколько звук громкий, ещё до того,
#    как его играть (Макгрегор, GDC 2014: «time varying peak envelope», считается при сборке);
#  • простые звуки, которых нет в записях, синтезируем сами (скрип, гул, листва, дальний поток).
#   py -I -X utf8 tools/sound-build.py
import json
import os
import subprocess

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, lfilter

SR = 44100
OUT = 'public/snd'
D = '_downloads'
rng = np.random.default_rng(7)
os.makedirs(OUT, exist_ok=True)


def load(path, t0=0.0, t1=None):
    tmp = os.path.join(D, '_tmp.wav')
    args = ['ffmpeg', '-v', 'error', '-y', '-ss', str(t0)]
    if t1 is not None:
        args += ['-t', str(t1 - t0)]
    args += ['-i', path, '-ac', '1', '-ar', str(SR), tmp]
    subprocess.run(args, check=True)
    _, x = wavfile.read(tmp)
    os.remove(tmp)
    return x.astype(np.float32) / 32768.0


def fade(x, fin=0.005, fout=0.02):
    a, b = int(fin * SR), int(fout * SR)
    if a:
        x[:a] *= np.linspace(0, 1, a)
    if b:
        x[-b:] *= np.linspace(1, 0, b)
    return x


def norm(x, peak_db=-1.0):
    p = np.abs(x).max() + 1e-9
    return x * (10 ** (peak_db / 20) / p)


def bp(x, lo, hi, order=2):
    b, a = butter(order, [lo / (SR / 2), hi / (SR / 2)], btype='band')
    return lfilter(b, a, x)


def lp(x, hi, order=2):
    b, a = butter(order, hi / (SR / 2), btype='low')
    return lfilter(b, a, x)


envelopes = {}


def save(name, x, loop=False):
    x = np.clip(x, -1, 1).astype(np.float32)
    if not loop:
        x = fade(x)
    tmp = os.path.join(OUT, name + '.wav')
    wavfile.write(tmp, SR, (x * 32767).astype(np.int16))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libvorbis', '-q:a', '5', os.path.join(OUT, name + '.ogg')], check=True)
    os.remove(tmp)
    hop = int(0.01 * SR)
    pk = [float(np.abs(x[i:i + hop]).max()) for i in range(0, len(x), hop)]
    envelopes[name] = {'dur': round(len(x) / SR, 3), 'loop': loop, 'peak': [max(-90, round(20 * np.log10(v + 1e-6))) for v in pk]}


K = os.path.join(D, 'kenney', 'impact', 'Audio')
# шаги: бетон и трава (Kenney Impact Sounds, CC0)
for i in range(5):
    save(f'step_concrete_{i}', norm(load(os.path.join(K, f'footstep_concrete_00{i}.ogg')), -3))
for i in range(3):
    save(f'step_grass_{i}', norm(load(os.path.join(K, f'footstep_grass_00{i}.ogg')), -3))
# стекло, металл, удары мяча (Kenney, CC0)
for i in range(5):
    save(f'glass_{i}', norm(load(os.path.join(K, f'impactGlass_heavy_00{i}.ogg'))))
for i in range(3):
    save(f'metal_heavy_{i}', norm(load(os.path.join(K, f'impactMetal_heavy_00{i}.ogg'))))
for i in range(3):
    save(f'ball_table_{i}', norm(load(os.path.join(K, f'impactPlate_light_00{i}.ogg')), -6))
    save(f'ball_paddle_{i}', norm(load(os.path.join(K, f'impactWood_light_00{i}.ogg')), -6))

# птицы: воробей (Wikimedia Commons, Jonathon Jongsma, CC BY-SA 3.0) — фразы песни
N = os.path.join(D, 'nature')
s1 = load(os.path.join(N, 'sparrow_xc99569.ogg'))
s1 = bp(s1, 1800, 9000)
save('bird_0', norm(s1), False)
s2 = bp(load(os.path.join(N, 'sparrow_xc129258.ogg')), 1800, 9000)
env = np.abs(s2)
# режем длинную запись на фразы по тишине
hop = int(0.02 * SR)
lv = np.array([env[i:i + hop].max() for i in range(0, len(s2), hop)])
on = lv > lv.max() * 0.12
phrases, i = [], 0
while i < len(on):
    if on[i]:
        j = i
        while j < len(on) and (on[j] or (j + 10 < len(on) and on[j:j + 10].any())):
            j += 1
        if j - i > 20:
            phrases.append((max(0, i - 3) * hop, min(len(s2), (j + 3) * hop)))
        i = j
    i += 1
for k, (a, b) in enumerate(phrases[:3]):
    save(f'bird_{k + 1}', norm(s2[a:b]))
# сверчок (Wikimedia Commons, Thatcher, CC BY-SA 3.0) — петля
c = bp(load(os.path.join(N, 'cricket_gryllus.ogg')), 2500, 7000)
c = norm(c[: int(8 * SR)], -3)
xf = int(0.3 * SR)
c[:xf] = c[:xf] * np.linspace(0, 1, xf) + c[-xf:] * np.linspace(1, 0, xf)
save('cricket_loop', c[:-xf], loop=True)

# ── синтез (наша «модульная» часть: звук собирается из простых генераторов)
# скрип вывески: трение «прилип — сорвался», частота плавает, корпус резонирует
for k in range(3):
    dur = 0.9 + 0.3 * k
    n = int(dur * SR)
    t = np.arange(n) / SR
    f = 180 + 140 * np.sin(np.pi * t / dur) + 30 * k
    ph = np.cumsum(f / SR)
    stick = (np.mod(ph, 1.0) < 0.12).astype(np.float32) * rng.uniform(0.6, 1.0, n)
    y = bp(stick, 300, 2400) + 0.6 * bp(stick, 900, 1300, 3) + 0.3 * bp(stick, 2600, 3200, 3)
    y *= np.sin(np.pi * t / dur) ** 0.7
    save(f'creak_{k}', norm(y, -4))
# гул кондиционера: 50 Гц и гармоники + шум вентилятора — петля
n = int(4 * SR)
t = np.arange(n) / SR
y = 0.5 * np.sin(2 * np.pi * 100 * t) + 0.25 * np.sin(2 * np.pi * 200 * t) + 0.1 * np.sin(2 * np.pi * 300 * t)
y += 0.6 * bp(rng.standard_normal(n), 200, 1800)
save('ac_hum_loop', norm(y, -6), loop=True)
# листва на ветру — петля
y = bp(rng.standard_normal(n), 1200, 7000) * (0.6 + 0.4 * np.sin(2 * np.pi * 0.25 * t) ** 2)
save('leaves_loop', norm(y, -8), loop=True)
# дальний поток машин — низкий гул с медленными волнами — петля
y = lp(rng.standard_normal(n), 400, 3) * (0.7 + 0.3 * np.sin(2 * np.pi * 0.17 * t + 1))
save('traffic_far_loop', norm(y, -6), loop=True)

json.dump(envelopes, open(os.path.join(OUT, 'envelopes.json'), 'w', encoding='utf-8'), ensure_ascii=False)
total = sum(os.path.getsize(os.path.join(OUT, f)) for f in os.listdir(OUT))
print(f'звуков: {len(envelopes)}, птичьих фраз: {min(3, len(phrases)) + 1}, всего в public/snd: {total // 1024} КБ')
