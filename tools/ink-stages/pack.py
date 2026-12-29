"""Package an isolated 3.8.7 preview or integrated build using the rc.1 actor packer."""
from collections import Counter
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from PIL import Image, ImageChops

from bake import ROOT, encode_png, fallback, identity, read, save

NAME = 'mountains'
BASE = 26_360_309


def verify_texture(src, built, name):
    uid = identity(name+'.png')
    image = built / 'native' / uid[:2] / (uid + '.png')
    astc = image.with_suffix('.astc')
    meta = read(built / 'import' / uid[:2] / (uid + '.json'))
    if meta[5][0]['fmt'] != '7@96_0':
        raise ValueError('Expected ASTC 8x8 then PNG for ' + name)
    header = astc.read_bytes()[:16]
    dims = [int.from_bytes(header[j:j+3], 'little') for j in (7, 10, 13)]
    if header[:7] != b'\x13\xab\xa1\x5c\x08\x08\x01' or dims != [640, 1280, 1]:
        raise ValueError('Bad ASTC header ' + name)
    if astc.stat().st_size != 16 + 80 * 160 * 16:
        raise ValueError('Bad ASTC payload')
    # Creator pngquant can return an indexed image. Rebuild from the exact
    # input atlas in the delivery copy, leaving Creator build/ untouched.
    with Image.open(src / (name+'.png')) as original:
        image.write_bytes(encode_png(original))
        with Image.open(image) as check:
            if (check.mode != 'RGBA' or check.size != (416, 832) or image.read_bytes()[24:26] != b'\x08\x06'
                    or check.getchannel('A').getextrema() != (255, 255)
                    or ImageChops.difference(check, fallback(original)).getbbox(alpha_only=False)):
                raise ValueError('Failed RGBA8 roundtrip ' + name)
    gid = identity(name+'.bin')
    model = built / 'native' / gid[:2] / (gid + '.bin')
    if model.read_bytes() != (src / (name+'.bin')).read_bytes():
        raise ValueError('Geometry mismatch ' + name)
    files = [model.stat().st_size, astc.stat().st_size, image.stat().st_size]
    return dict(name=name, geometry=files[0], astc=files[1], png=files[2], total=sum(files),
                astcSize=dims, fallback='RGBA8 416x832', fmt='7@96_0', image=uid, mesh=gid)


def audit(out, groups):
    sizes = Counter()
    for f in out.rglob('*'):
        if not f.is_file():
            continue
        path = f.relative_to(out).as_posix()
        if f.suffix.lower() in {'.wasm', '.webp', '.jpg', '.jpeg', '.pvr', '.pkm', '.glb', '.map', '.ts', '.meta'}:
            raise ValueError(path)
        if f.suffix == '.png' and f.read_bytes()[24:26] != b'\x08\x06':
            raise ValueError('Non-RGBA8 ' + path)
        roots = [g['name'] for g in groups if path.startswith(g['root'])]
        if len(roots) > 1:
            raise ValueError('Overlapping packages for ' + path)
        sizes[roots[0] if roots else 'main'] += f.stat().st_size
    return dict(sizes)


def verify_battle_entry(project):
    # The compiled JS can contain CourtyardEntry even when Creator dropped
    # the component from the scene. Inspect the two scene bundles themselves.
    scene = read(project / 'assets/01_CourtyardBattle.scene')
    entry, = [part['__type__'] for part in scene if 'ink' in part]
    for bundle in ('courtyard/assets/main', 'wechatgame/assets/start-scene'):
        imports = project / 'build' / bundle / 'import'
        scenes = [raw for file in imports.rglob('*.json')
                  if '"Main Camera"' in (raw := file.read_text(encoding='utf-8'))]
        if len(scenes) != 1 or f'"{entry}"' not in scenes[0] or '"ink"' not in scenes[0]:
            raise ValueError(f'{bundle}: missing battle entry on Main Camera, rebuild this target')


def main(project, dst, flags):
    if not __debug__:
        raise RuntimeError('Use Python with assertions enabled')
    if dst.exists() or dst.is_relative_to(project) or dst.is_relative_to(ROOT):
        raise ValueError('Use a new destination outside both Creator and the Git repository')
    if read(project/'courtyard-build.json')['scenes'][0]['url'].endswith('/01_CourtyardBattle.scene'):
        verify_battle_entry(project)
    dst.parent.mkdir(parents=True, exist_ok=True)
    # The unchanged actor packer validates exactly 13 character map pairs.
    # Keep those assertions and its soft budget intact on an isolated copy.
    wx = project / 'build/wechatgame/assets' / NAME
    if read(wx / 'config.json')['deps']:
        raise ValueError('Unexpected cross-bundle dependency')
    with tempfile.TemporaryDirectory(dir=dst.parent) as scratch:
        temp = Path(scratch)
        shutil.copy2(project / 'character-manifest.json', temp)
        for folder in ['assets/Actors', 'library', 'settings', 'build/courtyard']:
            shutil.copytree(project / folder, temp / folder)
        shutil.copytree(project / 'build/wechatgame', temp / 'build/wechatgame',
                        ignore=shutil.ignore_patterns(NAME))
        subprocess.run([sys.executable, ROOT/'tools/package-stage.py', temp, project, dst, *flags],
                       cwd=ROOT, check=True)
    out = dst / 'WeChat'
    built = out / 'assets' / NAME
    shutil.copytree(wx, built)
    rows = [verify_texture(project / 'assets/InkStages', built, 'Stage%02d' % i) for i in range(1, 6)]
    game = read(out / 'game.json')
    groups = game['subpackages']
    groups.append(dict(name=NAME, root='assets/'+NAME+'/native/'))
    entry = built / 'native/game.js'
    entry.write_bytes(b'// ink stages\n')
    sys.path.insert(0, str(ROOT/'tools'))
    import audio_bank
    audio_bank.package(project, dst, groups)
    save(out / 'game.json', game)
    sizes = audit(out, groups)
    total = sum(sizes.values())
    delta = total - BASE
    expected = 19 if (project/'pipeline/audio').exists() else 13
    assert len(groups) == expected and len(sizes) == expected+1 and sizes[NAME] == entry.stat().st_size + sum(r['total'] for r in rows)
    # The two generated splash PNGs live outside assets/ and have no ASTC.
    pairs = {f.with_suffix('.png') for f in out.rglob('*.astc')}
    assert len(pairs) == 18 and pairs == set((out/'assets').rglob('*.png'))
    if read(out/'src/settings.json')['launch']['launchScene'].endswith('InkStagePreview.scene'):
        assert delta <= 2_800_000
        # Creator registers keyboard events on the canvas, not the page.
        page = dst / 'Web/index.html'
        html = page.read_text('utf8').replace('<canvas id="GameCanvas"', '<canvas autofocus id="GameCanvas"')
        html = html.replace('Cocos Creator | courtyard', '雁津关 · 山河卷 | 1–5 换景 · R 转镜 · Q 画质')
        page.write_text(html, encoding='utf8')
    assert total <= 30_000_000 and max(sizes.values()) <= 4_000_000 and sizes[NAME] <= 2_800_000
    # Keep the stricter checks for the original pacer build and the current release.
    if read(project/'package.json')['version'] in ('0.10.0-rc.3', '0.11.0-rc.2', read(ROOT/'package.json')['version']):
        assert total <= 27_000_000 and sizes['main'] <= 3_000_000
        for folder in ('WeChat', 'Web'):
            engine = (dst/folder/'cocos-js/cc.js').read_bytes()
            if (b'yjUniformData' not in engine or (b'_lastRafStamp' in engine) != (folder == 'Web')
                    or (b'_yjPaired' in engine) != (folder == 'WeChat')):
                raise ValueError(f'{folder}: expected isolated 3.8.7 engine. See tools/creator387/prepare.py')
    report = dict(stages=rows, bytes=sizes, total=total, rc1=BASE, delta=delta,
                  extraOutsideNative=delta-sizes[NAME], headroom=30_000_000-total, method='local directory bytes')
    budget = read(dst/'budget.json')
    save(dst/'budget.json', {**budget, **report})
    save(dst/'ink-budget.json', report)
    save(dst/'textures.json', read(dst/'textures.json') + rows)
    print(sizes, 'total', total, 'vs rc.1', delta)
    subprocess.run(['node', ROOT/'tools/wechat-release/src/cli.js', 'size-report',
                    '--dir', out, '--out', dst/'size-report.json'], cwd=ROOT, check=True)


if __name__ == '__main__':
    if len(sys.argv) not in (3,4) or sys.argv[3:] not in ([], ['--high-performance']):
        sys.exit('pack.py <private Creator project> <new output folder> [--high-performance]')
    main(Path(sys.argv[1]).resolve(), Path(sys.argv[2]).resolve(), sys.argv[3:])
