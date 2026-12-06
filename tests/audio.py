#!/usr/bin/env python3
"""Audit original embedded PCM files. Measurements are digital, before playback."""
import base64
import io
import math
import re
import struct
import sys
import wave
from pathlib import Path

path = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[1] / 'CPT_revised.html'
clips = re.findall(r"(one|two): '([A-Za-z0-9+/=]+)'", path.read_text(encoding='utf-8'))
assert {name for name, _ in clips} == {'one', 'two'}


def rms(samples):
    return math.sqrt(sum(x*x for x in samples)/len(samples))


for name, encoded in clips:
    with wave.open(io.BytesIO(base64.b64decode(encoded))) as sound:
        assert sound.getnchannels() == 1 and sound.getsampwidth() == 2
        sample_rate = sound.getframerate()
        samples = [value/32768 for value, in struct.iter_unpack('<h', sound.readframes(sound.getnframes()))]
    window = round(sample_rate/100)
    onset = next(i for i in range(0,len(samples),window) if rms(samples[i:i+window]) >= .01)
    print(f'{name}: {sample_rate} Hz, {len(samples)} samples, {1000*len(samples)/sample_rate:.3f} ms, '
          f'first 10 ms window with RMS >= -40 dBFS at {1000*onset/sample_rate:.3f} ms, '
          f'peak {20*math.log10(max(map(abs,samples))):.3f} dBFS, RMS {20*math.log10(rms(samples)):.3f} dBFS')
