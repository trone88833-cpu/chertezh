# Обзор записи мотора: громкость и основной тон (частота вспышек в цилиндрах) по времени.
# Нужен, чтобы найти в длинной записи кусок «холостые → предел → обратно».
#   py -I -X utf8 tools/audio-scan.py <файл.wav> [шаг_с]
import sys
import numpy as np
from scipy.io import wavfile

path = sys.argv[1]
step = float(sys.argv[2]) if len(sys.argv) > 2 else 0.5
sr, x = wavfile.read(path)
x = x.astype(np.float32)
if x.ndim > 1:
    x = x.mean(axis=1)
x /= max(1e-9, np.abs(x).max())

def pitch(seg, fmin=18, fmax=260):
    seg = seg - seg.mean()
    if np.sqrt((seg ** 2).mean()) < 1e-3:
        return 0.0, 0.0
    n = len(seg)
    f = np.fft.rfft(seg * np.hanning(n), 2 * n)
    ac = np.fft.irfft(np.abs(f) ** 2)[:n]
    ac /= ac[0] + 1e-9
    lo, hi = int(sr / fmax), int(sr / fmin)
    k = lo + int(np.argmax(ac[lo:hi]))
    return sr / k, float(ac[k])

win = int(0.12 * sr)
t = 0.0
rows = []
while t * sr + win < len(x):
    s = x[int(t * sr): int(t * sr) + win]
    rms = 20 * np.log10(np.sqrt((s ** 2).mean()) + 1e-9)
    f0, conf = pitch(s)
    rows.append((t, rms, f0, conf))
    t += step
for t, rms, f0, conf in rows:
    bar = '#' * int(max(0, (rms + 40)) / 2)
    print(f"{t:7.2f}s {rms:6.1f} дБ  тон {f0:6.1f} Гц  ({conf:4.2f})  {bar}")
