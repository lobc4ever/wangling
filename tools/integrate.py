"""Build an isolated Creator project from the two approved, locally unpacked inputs."""
import json, re, shutil, subprocess, sys
import audio_bank
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
def read(p): return json.loads(p.read_bytes())
def save(p,v): p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

def prepare(base,actors,editor,out):
    assert read(base/'package.json')['version']=='0.9.0-rc.2'
    out.mkdir(parents=True)
    for f in ('settings','package.json','tsconfig.json','courtyard-build.json','wechat-build.json','.gitignore'):
        if (base/f).is_dir(): shutil.copytree(base/f,out/f)
        else: shutil.copy2(base/f,out/f)
    save(out/'package.json',{**read(out/'package.json'),'version':read(ROOT/'package.json')['version']})
    wx=read(out/'wechat-build.json')
    wx['overwriteProjectSettings']={'includeModules':{'gfx-webgl2':'on'}}
    wx['startSceneAssetBundle']=True
    save(out/'wechat-build.json',wx)
    settings=out/'settings/v2/packages'
    engine=read(editor/'resources/templates/empty-2d/settings/v2/packages/engine.json')
    engine['__version__']='1.0.12'
    cfg=engine['modules']['configs']['defaultConfig']
    modules='base gfx-webgl gfx-webgl2 2d ui affine-transform 3d primitive animation skeletal-animation custom-pipeline custom-pipeline-builtin-scripts'.split()
    cfg['includeModules']=modules
    for k in set(cfg['cache'])|set(modules)|{'procedural-animation','spine-3.8','spine-4.2','physics-2d-box2d-wasm'}:
        if k!='render-pipeline':cfg['cache'].setdefault(k,{})['_value']=k in modules
    engine['macros']={'CLEANUP_IMAGE_CACHE':True,'ENABLE_WEBGL_ANTIALIAS':False,'ENABLE_TRANSPARENT_CANVAS':False,'MAX_LABEL_CANVAS_POOL_SIZE':64}
    save(settings/'engine.json',engine)
    b=read(settings/'builder.json')
    b['textureCompressConfig']={'genMipmaps':False,'userPreset':{
        key:{'name':key,'options':{'miniGame':{f'astc_{n}x{n}':{'quality':'medium'},'png':{'quality':90}}}}
        for key,n in [('hero-boss-ui',6),('mob',8)]}}
    save(settings/'builder.json',b)
    subprocess.run([sys.executable,actors/'pipeline/stage.py',actors/'Creator',out.resolve()],check=True)
    a=out/'assets'
    for f in (a/'Actors').rglob('*.glb.meta'):
        m=read(f)
        if 'Flag.' in f.name or 'Guard.glb' in f.name:m['userData']['morphNormals']=1
        preset='mob' if f.name.split('.')[0] in ('Guzu','Guard','ShieldGuard','Archer') else 'hero-boss-ui'
        for x in m['subMetas'].values():
            if x['importer']=='gltf-embeded-image':
                x['userData']['compressSettings']={'useCompressTexture':True,'presetId':preset}
        save(f,m)
    shutil.copy2(actors/'character-manifest.json',out)
    (out/'pipeline').mkdir()
    for helper in ['pack.py','build.ps1']:
        shutil.copy2(actors/'pipeline'/helper,out/'pipeline')
    src=base/'assets'
    for f in ['01_CourtyardBattle.scene.meta','Courtyard.meta','Courtyard/CourtyardEntry.ts.meta']:
        (a/f).parent.mkdir(exist_ok=True)
        shutil.copy2(src/f,a/f)
    name='01_CourtyardBattle.scene'
    scene=read(src/name)
    assert [scene[r['__id__']]['_name'] for r in scene[1]['_children']]==['Main Light','Main Camera','Skull','Sentinel','Marshal']
    scene[1]['_children']=scene[1]['_children'][:2]
    scene[7]['ink']={'__uuid__':read(ROOT/'creator/VFX/Ink.effect.meta')['uuid'],'__expectedType__':'cc.EffectAsset'}
    # Retain only references reachable from the current scene (including globals).
    dest=[]; ids={}
    def visit(o):
        if isinstance(o,list): return list(map(visit,o))
        if not isinstance(o,dict):return o
        if '__id__' not in o:return {k:visit(v) for k,v in o.items()}
        i=o['__id__']
        if i not in ids:
            ids[i]=len(dest);dest.append(None)
            dest[ids[i]]=visit(scene[i])
        return {'__id__':ids[i]}
    visit({'__id__':0})
    save(a/name,dest)

def sync(out,rig=None):
    a=out/'assets'
    save(out/'package.json',{**read(out/'package.json'),'version':read(ROOT/'package.json')['version']})
    shutil.copytree(ROOT/'creator/VFX',a/'VFX',dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns('RigData.*ts','.checks','*.md'))
    shutil.copytree(ROOT/'assets/InkStages',a/'InkStages',dirs_exist_ok=True)
    shutil.copy2(ROOT/'assets/InkStages.meta',a)
    if rig:shutil.copy2(rig,a/'VFX/RigData.ts')
    if not (a/'VFX/RigData.ts').is_file():
        sys.exit('Missing private RigData.ts from the approved VFX package')
    shutil.copy2(ROOT/'creator/VFX.meta',a)
    for sub in ['creator','creator/qa','game','enemy-atlas/assets/Atlas']:
        folder=a/('Atlas' if sub.endswith('Atlas') else 'Courtyard' if sub=='creator' else 'Courtyard/'+Path(sub).name)
        folder.mkdir(parents=True,exist_ok=True)
        for f in (ROOT/sub).glob('*.ts'):
            s=f.read_text(encoding='utf8')
            if sub=='creator':
                s=s.replace("from '../game/","from './game/").replace("from './VFX/","from '../VFX/")
            s=s.replace("from '../enemy-atlas/assets/Atlas/","from '../../Atlas/")
            s=re.sub(r"(from '[^']+)\.ts'",r"\1'",s)
            (folder/f.name).write_text(s,encoding='utf8')
    audio_bank.sync(out)
    shutil.copy2(ROOT/'MODLOG.md',out)
    # Optional local UI sheet. Never copy private art back into the source tree.
    sheet=out/'pipeline/ink-sheet.txt'
    if sheet.is_file():
        url=sheet.read_text('ascii').strip()
        if len(url)>204000 or not re.fullmatch(r'data:image/jpeg;base64,[A-Za-z0-9+/]+=*',url):
            raise ValueError('Invalid or oversized ink UI atlas')
        (a/'Courtyard/game/ink-source.ts').write_text(
            'export const inkSource: string = '+json.dumps(url)+';\n',encoding='ascii')
    shutil.copy2(ROOT/'docs/MUT-318.md',out/'README.md')
    (out/'docs').mkdir(exist_ok=True)
    for doc in ['MUT-260.md','MUT-308.md','MUT-311.md','MUT-317.md','MUT-318.md']:
        shutil.copy2(ROOT/'docs'/doc,out/'docs'/doc)

if __name__=='__main__':
    if len(sys.argv)==6:
        base,actors,editor,rig,out=map(Path,sys.argv[1:])
        if not rig.is_file():sys.exit('Expected MUT-253 VFX/assets/VFX/RigData.ts')
        prepare(base,actors,editor,out)
        sync(out,rig)
    elif len(sys.argv)==2:sync(Path(sys.argv[1]))
    else:sys.exit('integrate.py <rc2-Creator> <MUT-252 root with pipeline> <editor folder> <RigData.ts> <new project> | <existing project>')
