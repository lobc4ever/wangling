"""Create a separate preview scene without changing the four integration surfaces."""
import shutil
import sys
from pathlib import Path
from bake import ROOT, identity, read, save


def compressed(uid):
    raw = uid.replace('-', '')
    return raw[:5] + ''.join('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'[
        int(raw[i:i+3], 16) >> j & 63] for i in range(5, 32, 3) for j in (6, 0))


def setup(project):
    a = project / 'assets'
    if project.resolve().is_relative_to(ROOT):
        raise ValueError('Use an isolated copy of the private Creator project')
    src = ROOT / 'creator/InkStageRenderer.ts'
    text = src.read_text('utf8').replace("from '../game/", "from './game/").replace(".ts'", "'")
    (a / 'Courtyard/InkStageRenderer.ts').write_text(text, encoding='utf8')
    shutil.copy2(Path(__file__).with_name('InkStagePreview.ts'), a)
    script = read(a / 'Courtyard/CourtyardEntry.ts.meta')
    script['uuid'] = identity('InkStagePreview.ts')
    save(a / 'InkStagePreview.ts.meta', script)
    scene = read(a / '01_CourtyardBattle.scene')
    uid = identity('InkStagePreview.scene')
    scene[0]['_name'] = scene[1]['_name'] = 'InkStagePreview'
    scene[1]['_id'] = uid
    assert scene[7]['node']['__id__'] == 5 and 'ink' in scene[7]
    scene[7]['__type__'] = compressed(script['uuid'])
    save(a / 'InkStagePreview.scene', scene)
    save(a / 'InkStagePreview.scene.meta', dict(read(a / '01_CourtyardBattle.scene.meta'), uuid=uid))
    for platform in ['courtyard', 'wechat']:
        cfg = read(project / (platform + '-build.json'))
        cfg.update(startScene=uid, scenes=[dict(uuid=uid, url='db://assets/InkStagePreview.scene')])
        save(project / (platform + '-preview.json'), cfg)


if __name__ == '__main__':
    setup(Path(sys.argv[1]))
