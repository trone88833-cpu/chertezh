# Мотор из зёрен — подготовка записи заранее (см. docs/карта/звук.md):
#  1) звукорежиссёр говорит, какой тон следить и сколько у мотора цилиндров;
#  2) программа находит основной тон (частоту вспышек) по всей записи → кривая оборотов;
#  3) режет запись на зёрна по одному рабочему циклу мотора, с привязкой к переходу через ноль;
#  4) размечает «спокойные» куски (обороты почти не меняются) — из них звучат ровные обороты.
# На выходе: звук (ogg) и таблица зёрен (json) — их грузит движок.
#
#   py -I -X utf8 tools/engine-grains.py <вход.wav> <имя> <цилиндров> <fmin> <fmax> <t0> <t1> [--order k] [--exclude a-b,c-d]
#   fmin/fmax — полоса, в которой следим за выбранной гармоникой (order) частоты вспышек
import json
import subprocess
import sys

import numpy as np
from scipy.io import wavfile
from scipy.signal import medfilt

src, name, cyl, fmin, fmax, t0, t1 = sys.argv[1], sys.argv[2], int(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5]), float(sys.argv[6]), float(sys.argv[7])
excl = []
# какую гармонику частоты вспышек следим (её выбирает звукорежиссёр по картинке спектра)
order = int(sys.argv[sys.argv.index('--order') + 1]) if '--order' in sys.argv else 1
if '--exclude' in sys.argv:
    for part in sys.argv[sys.argv.index('--exclude') + 1].split(','):
        a, b = part.split('-')
        excl.append((float(a), float(b)))

sr, x = wavfile.read(src)
x = x.astype(np.float32)
if x.ndim > 1:
    x = x.mean(axis=1)
x = x[int(t0 * sr): int(t1 * sr)]
x /= max(1e-9, np.abs(x).max())

# ── 1. основной тон: сумма гармоник по спектру + выбор пути без скачков (Витерби)
hop = int(0.01 * sr)
win = int(0.08 * sr)
nfft = 1 << int(np.ceil(np.log2(win * 4)))
freqs = np.fft.rfftfreq(nfft, 1 / sr)
cands = np.exp(np.linspace(np.log(fmin), np.log(fmax), 220))
frames = []
M1 = []  # сила спектра прямо на частоте-кандидате (без гармоник)
for i in range(0, len(x) - win, hop):
    seg = x[i:i + win] * np.hanning(win)
    mag = np.abs(np.fft.rfft(seg, nfft))
    mag = np.log1p(mag / (mag.max() + 1e-9) * 100)
    score = np.zeros(len(cands))
    for k, w in ((1, 1.0), (2, 0.8), (3, 0.6), (4, 0.5), (5, 0.35), (6, 0.3)):
        score += w * np.interp(cands * k, freqs, mag)
    frames.append(score)
    M1.append(np.interp(cands, freqs, mag))
H = np.array(frames)
M1 = np.array(M1)
S = H.copy()
S = (S - S.mean(axis=1, keepdims=True)) / (S.std(axis=1, keepdims=True) + 1e-9)
n, m = S.shape
logc = np.log(cands)
jump = 18.0  # цена прыжка по тону (за 1 натуральный лог)
cost = -S[0].copy()
back = np.zeros((n, m), dtype=np.int32)
for t in range(1, n):
    # переход из любого j в i с ценой jump*|log fi - log fj|
    trans = cost[None, :] + jump * np.abs(logc[:, None] - logc[None, :])
    back[t] = np.argmin(trans, axis=1)
    cost = trans[np.arange(m), back[t]] - S[t]
path = np.zeros(n, dtype=np.int32)
path[-1] = int(np.argmin(cost))
for t in range(n - 1, 0, -1):
    path[t - 1] = back[t, path[t]]
fsel = cands[path] / order
f0 = medfilt(fsel, 9)
conf = S[np.arange(n), path]
times = (np.arange(n) * hop + win / 2) / sr
rpm = f0 * 60 * 2 / cyl  # четырёхтактный: вспышка каждого цилиндра раз в два оборота

def rpm_at(t):
    return float(np.interp(t, times, rpm))

def excluded(t):
    return any(a - t0 <= t <= b - t0 for a, b in excl)

# ── 2. зёрна: по одному рабочему циклу (2 оборота), начало — ближайший переход через ноль вверх
zc = np.where((x[:-1] <= 0) & (x[1:] > 0))[0]
grains = []
pos = int(zc[0]) if len(zc) else 0
while pos < len(x) - 1:
    t = pos / sr
    r = rpm_at(t)
    cycle = 2 * 60 / max(r, 300)  # секунд на цикл
    end_target = pos + int(cycle * sr)
    if end_target >= len(x):
        break
    j = np.searchsorted(zc, end_target)
    cand_idx = [zc[k] for k in (j - 1, j) if 0 <= k < len(zc)]
    end = int(min(cand_idx, key=lambda c: abs(c - end_target))) if cand_idx else end_target
    if end <= pos + 16:
        end = end_target
    c = float(np.interp(t, times, conf))
    if not excluded(t + t0) and c > -0.2:
        grains.append({'s': round(pos / sr, 5), 'd': round((end - pos) / sr, 5), 'rpm': round(rpm_at((pos + end) / 2 / sr))})
    pos = end

# ── 3. «спокойные» куски: обороты в пределах ±4 % не меньше 0,6 с
loops = []
i = 0
while i < len(grains):
    j = i
    base = grains[i]['rpm']
    while j + 1 < len(grains) and abs(grains[j + 1]['rpm'] - base) / base < 0.04 and abs(grains[j + 1]['s'] - grains[j]['s'] - grains[j]['d']) < 0.002:
        j += 1
    dur = grains[j]['s'] + grains[j]['d'] - grains[i]['s']
    if dur >= 0.6:
        loops.append({'g0': i, 'g1': j, 'rpm': round(float(np.mean([g['rpm'] for g in grains[i:j + 1]]))), 'dur': round(dur, 2)})
        i = j + 1
    else:
        i += 1

out_wav = f'public/snd/{name}.wav'
wavfile.write(out_wav, sr, (x * 0.92 * 32767).astype(np.int16))
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', out_wav, '-c:a', 'libvorbis', '-q:a', '6', f'public/snd/{name}.ogg'], check=True)
import os
os.remove(out_wav)
rpms = [g['rpm'] for g in grains]
meta = {
    'name': name,
    'source_seconds': [t0, t1],
    'cylinders': cyl,
    'grains': grains,
    'loops': loops,
    'rpmMin': int(np.percentile(rpms, 2)),
    'rpmMax': int(np.percentile(rpms, 98)),
    'curve': [[round(float(t), 2), int(r)] for t, r in zip(times[::10], rpm[::10])],
}
json.dump(meta, open(f'public/snd/{name}.json', 'w', encoding='utf-8'), ensure_ascii=False)
print(f'{name}: {len(grains)} зёрен, обороты {meta["rpmMin"]}–{meta["rpmMax"]}, спокойных кусков {len(loops)}: ' + ', '.join(f'{l["rpm"]} об/мин {l["dur"]} с' for l in loops[:12]))
hist = np.histogram(rpms, bins=12)
for c, e in zip(hist[0], hist[1]):
    print(f'  от {int(e):5d} об/мин: {c} зёрен')
