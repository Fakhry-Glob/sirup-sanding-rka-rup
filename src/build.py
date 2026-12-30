"""Menyusun sirup_baru_sanding.user.js dari bagian-bagian di folder src/.

Pakai: python src/build.py          -> tulis file jadi di akar repo
       python src/build.py --cek    -> hanya periksa: file jadi sama dengan src/, dan versinya seragam
"""
import re
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent
OUT = SRC.parent / 'sirup_baru_sanding.user.js'
PARTS = ['s1_header', 's2_util', 's3_net', 's4_rka', 's4a_pdf', 's4b_classify', 's5_rup', 's6_match', 's6b_baru',
         's7b_write', 's7c_buat', 's7_css', 's8_ui', 's8b_sync', 's8c_baru', 's8d_titip', 's8e_induk', 's8f_semua', 's9_init']

data = b''.join((SRC / f'{p}.js').read_bytes() for p in PARTS)
teks = data.decode('utf-8')
meta = re.search(r'^// @version\s+(\S+)', teks, re.M).group(1)
app = re.search(r"const APP_VERSION = '([^']+)'", teks).group(1)
if meta != app:
    sys.exit(f'@version {meta} tidak sama dengan APP_VERSION {app}')
if '--cek' in sys.argv:
    if OUT.read_bytes().replace(b'\r\n', b'\n') != data.replace(b'\r\n', b'\n'):
        sys.exit('sirup_baru_sanding.user.js belum disusun ulang dari src/. Jalankan: python src/build.py')
    print('OK', meta)
else:
    OUT.write_bytes(data)
    print(meta, len(data), OUT.name)
