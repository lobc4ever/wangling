"""Create a separate, pinned Windows editor for the Yanjin release builds."""
import argparse
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

ARCHIVE = 'a592d6aa7890da5e4efcb650222ead3f3b4c2704d5ae6b2301a4c840b7ed12d2'
ENGINE = Path('resources/resources/3d/engine')
OUTPUTS = {
    'cocos/serialization/ccon.ts': '630a8336322b299eba529871a2dca3db1de0fb13e7ced5a3316173228174f38f',
    'cocos/rendering/custom/define.ts': 'fe6e5a0c138baf30a1e21a18e916b0a44728478374f20d60357dcbf34ffccfb1',
    'cocos/rendering/custom/web-pipeline-types.ts': '5bc0c75dae1ac6d02d0c8aeb8adb9ba7b238a9751db5f9c0bb57ff2be3f7871a',
    'pal/pacer/pacer-web.ts': '88af79d8d96fb54029d616922cae9ee4b35947a7acc779a60a546453e502766e',
    'pal/pacer/pacer-minigame.ts': '9ce85b29c428ab36783675cf9eff88dcc78d3719c2444751844572170a846b03',
}


def prepare(archive, destination, stock_sources=None):
    with archive.open('rb') as src:
        if hashlib.file_digest(src, 'sha256').hexdigest() != ARCHIVE:
            raise ValueError('Expected CocosCreator-v3.8.7-win-080718.zip (see README)')
    with tempfile.TemporaryDirectory() as work, zipfile.ZipFile(archive) as z:
        if stock_sources:
            stock_sources.mkdir(parents=True, exist_ok=False)
        # Never apply to an installed engine or a shared git tree. Apply LF
        # hunks to the extracted sources and verify exact output bytes.
        for name in OUTPUTS:
            dest = Path(work) / name
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(z.read((ENGINE / name).as_posix()).replace(b'\r\n', b'\n'))
            if stock_sources:
                plain = stock_sources / name
                plain.parent.mkdir(parents=True, exist_ok=True)
                plain.write_bytes(dest.read_bytes())
        patch = Path(__file__).with_name('engine.patch').read_bytes().replace(b'\r\n', b'\n')
        subprocess.run(['git', 'apply', '--no-index', '-'], cwd=work, input=patch, check=True)
        changed = {}
        for name, digest in OUTPUTS.items():
            data = (Path(work) / name).read_text('utf8').replace('\n', '\r\n').encode('utf8')
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError('Unexpected patched contents for ' + name)
            changed[name] = data
            print(digest, name)
        if destination:
            # The bundled compiler has dependencies deeper than MAX_PATH
            # in Windows workspace checkouts. Never alter global OS policy.
            dest = destination.resolve()
            if os.name == 'nt' and not str(dest).startswith('\\\\?\\'):
                path = str(dest)
                dest = Path('\\\\?\\UNC\\' + path[2:] if path.startswith('\\\\') else '\\\\?\\' + path)
            dest.mkdir(parents=True, exist_ok=False)
            z.extractall(dest)
            for name, data in changed.items():
                (dest / ENGINE / name).write_bytes(data)
            print(destination / 'CocosCreator.exe')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('archive', type=Path)
    parser.add_argument('destination', nargs='?', type=Path, help='New directory. Omit for verification only.')
    parser.add_argument('--stock-sources', type=Path, help='New directory for stock comparison with verify.mjs.')
    args = parser.parse_args()
    prepare(args.archive, args.destination, args.stock_sources)
