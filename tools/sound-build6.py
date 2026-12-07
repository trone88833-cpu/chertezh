# Звуки этапа 5, переделка 07.12 (хлопок — настоящий выстрел, лай во дворах слышнее):
#   • clap — настоящий выстрел вместо синтеза: «Gunshots 8» (Wikimedia Commons, aradlaw, общественное достояние),
#     первый выстрел записи (0,14–0,62 с) — удар и естественный хвост на улице;
#   • dog_far_0…3 — лай во дворах целыми лаями с хвостом (0,6–0,9 с) из той же записи «Barking dog in Rome»
#     (Commons, Nicholas Gemini, CC BY-SA 3.0). Раньше резались по порогу −8 дБ от пика — оставались обрывки
#     по 0,06–0,14 с, на слух щелчок, а не лай.
# Остальные звуки этапа 5 не трогает. Огибающие дописывает в public/snd/envelopes.json.
#   py -I -X utf8 tools/sound-build6.py
import json
import os
import subprocess

import numpy as np
from scipy.io import wavfile
from scipy.signal import butter, lfilter

SR = 44100
OUT = 'public/snd'
D = '_downloads'
ENV = os.path.join(OUT, 'envelopes.json')
envelopes = json.load(open(ENV, encoding='utf-8'))


def load(path, t0=0.0, t1=None):
    tmp = os.path.join(D, '_tmp6.wav')
    args = ['ffmpeg', '-v', 'error', '-y', '-ss', str(t0)]
    if t1 is not None:
        args += ['-t', str(t1 - t0)]
    args += ['-i', path, '-ac', '1', '-ar', str(SR), tmp]
    subprocess.run(args, check=True)
    _, x = wavfile.read(tmp)
    os.remove(tmp)
    return x.astype(np.float32) / 32768.0


def fade(x, fin=0.002, fout=0.06):
    a, b = int(fin * SR), int(fout * SR)
    if a:
        x[:a] *= np.linspace(0, 1, a)
    if b:
        x[-b:] *= np.linspace(1, 0, b)
    return x


def norm(x, peak_db):
    return x * (10 ** (peak_db / 20) / (np.abs(x).max() + 1e-9))


def hp(x, lo, order=2):
    b, a = butter(order, lo / (SR / 2), btype='high')
    return lfilter(b, a, x)


def save(name, x):
    x = fade(np.clip(x, -1, 1).astype(np.float32))
    tmp = os.path.join(OUT, name + '.wav')
    wavfile.write(tmp, SR, (x * 32767).astype(np.int16))
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tmp, '-c:a', 'libvorbis', '-q:a', '5', os.path.join(OUT, name + '.ogg')], check=True)
    os.remove(tmp)
    m = np.abs(x)
    hop = int(0.01 * SR)
    pk = [float(m[i:i + hop].max()) for i in range(0, len(m), hop)]
    envelopes[name] = {'dur': round(len(m) / SR, 3), 'loop': False, 'peak': [max(-90, round(20 * np.log10(v + 1e-6))) for v in pk]}
    print(name, envelopes[name]['dur'], 'с')


# выстрел (хлопок «как выстрелом»)
save('clap', norm(load(os.path.join(D, 'shot', 'Gunshots_8.ogg'), 0.14, 0.62), -1))

# лай во дворах: целые лаи с хвостом
R = os.path.join(D, 'nature2', 'Barking_dog_in_Rome.ogg')
for j, (a, b) in enumerate([(1.70, 2.30), (3.40, 4.12), (6.90, 7.82), (13.12, 13.72)]):
    save(f'dog_far_{j}', norm(hp(load(R, a, b), 200), -3))

json.dump(envelopes, open(ENV, 'w', encoding='utf-8'), ensure_ascii=False)
