"""Pack the approved private MP3 bank without changing any samples or animation frames."""
from pathlib import Path
import hashlib, json, shutil, struct, zlib

ROOT = Path(__file__).resolve().parents[1]
TRACKS = json.loads((ROOT / 'tools/audio-v1.2.0.json').read_bytes())


def verify(root):
    for name, expected in TRACKS.items():
        src = root/name
        if not src.is_file() or hashlib.sha256(src.read_bytes()).hexdigest() != expected:
            raise ValueError('Missing or different v1.2.0 recording: '+name)


def sync(project):
    bank = project/'pipeline'
    local = ROOT/'preview/public'
    if (local/'audio').exists():
        verify(local)
        for name in TRACKS:
            (bank/name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(local/name, bank/name)
    if (bank/'audio').exists():
        verify(bank)
        dest = project/'assets/Courtyard/game/audio-mode.ts'
        dest.write_text('export const recordings: boolean = true;\n', encoding='utf8')


def package(project, dst, groups):
    bank = project/'pipeline'
    if not (bank/'audio').exists():
        return
    verify(bank)
    wx = dst/'WeChat'
    for platform in ('WeChat','Web'):
        if b'YJZ1' not in (dst/platform/'cocos-js/cc.js').read_bytes():
            raise ValueError('Actor decompression requires the isolated MUT-317 engine patch')
    frames = {}
    for f in sorted((wx/'assets').glob('act*/import/*/*.bin')):
        raw = f.read_bytes()
        if raw[:8] != b'CCON\x02\0\0\0' or not 16 <= len(raw) <= 1_048_576:
            raise ValueError('Unexpected animation format: '+str(f))
        packed = b'YJZ1'+struct.pack('<I',len(raw))+zlib.compress(raw,9)
        if len(packed) >= len(raw):
            continue
        if zlib.decompress(packed[8:]) != raw:
            raise ValueError('Animation round trip failed: '+str(f))
        frames[f.relative_to(wx).as_posix()] = hashlib.sha256(raw).hexdigest()
        f.write_bytes(packed)
    if not frames:
        raise ValueError('No local actor tracks were found')
    (dst/'animation-checksums.json').write_text(json.dumps(frames,indent=2),encoding='utf8')
    folders = set()
    for name in TRACKS:
        src = bank/name
        web = dst/'Web'/name
        web.parent.mkdir(exist_ok=True,parents=True)
        shutil.copy2(src,web)
        folder = src.stem if src.parent.name == 'bgm' else 'sfx'
        folders.add(folder)
        target = wx/'audio'/folder
        target.mkdir(exist_ok=True,parents=True)
        shutil.copy2(src,target/src.name)
    verify(dst/'Web')
    for folder in sorted(folders):
        name = 'snd_'+folder
        root = 'audio/'+folder+'/'
        (wx/root/'game.js').write_text('// '+name+'\n',encoding='ascii')
        groups.append(dict(name=name,root=root))
    print('Audio tracks:',len(TRACKS),'lossless actor tracks:',len(frames))
