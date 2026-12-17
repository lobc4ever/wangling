"""Optional software decode of all five shipped ASTCs using Creator's astcenc."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import numpy as np
from PIL import Image

exe, art, build, dest = map(Path, sys.argv[1:])
summary = json.loads((build / 'ink-budget.json').read_bytes())
rows = []
with tempfile.TemporaryDirectory(dir=dest.parent) as scratch:
    for row in summary['stages']:
        key = row['image']
        name = row['name']
        file = build / 'WeChat/assets/mountains/native' / key[:2] / (key + '.astc')
        decoded = Path(scratch) / (name+'.png')
        subprocess.run([exe, '-dl', file, decoded, '-silent'], check=True)
        loaded = Image.open(decoded)
        assert loaded.size == (640, 1280)
        actual = np.asarray(loaded.convert('RGBA'))
        assert actual[:, :, 3].min() == 255
        difference = actual[:, :, 0].astype(float) - np.asarray(Image.open(art/(name+'.png')).getchannel('R'))
        psnr = float(10 * np.log10(255 ** 2 / (difference ** 2).mean()))
        rows.append(dict(model=name, width=loaded.width, height=loaded.height, redPSNR=round(psnr, 2),
                         minAlpha=int(actual[:, :, 3].min())))
        assert psnr > 24, name
dest.write_text(json.dumps(rows, indent=2) + '\n', encoding='utf8')
print(rows)
