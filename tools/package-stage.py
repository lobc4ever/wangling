"""Creator 3.8.7 only. Never modify editor output or the approved actor inputs."""
import sys, json, os, shutil, subprocess, struct, re
from pathlib import Path
from PIL import Image, ImageChops
from importlib.util import spec_from_file_location, module_from_spec

project,actors,dst=map(lambda s:Path(s).resolve(),sys.argv[1:4])
if not __debug__: raise RuntimeError('Run with assertions enabled')
tools=Path(__file__).resolve().parent
sys.dont_write_bytecode=True
spec=spec_from_file_location('actor_pack',actors/'pipeline/pack.py')
pack=module_from_spec(spec)
spec.loader.exec_module(pack)
load,save=pack.load,pack.save
assert not dst.exists()
dst.mkdir(parents=True)
assert all(not os.environ.get(k) for k in ['YANJIN_APPID','YANJIN_ALL','YANJIN_REVIVE']), 'Use tourist build for delivery'
manifest=load(project/'character-manifest.json')['characters']
sources={}
layouts=[]
# CCON v2 stores animation hashes as MessagePack positive uint32. Validate the
# format and use the actual imported content, not source filenames or UUIDs.
for group in [('soldier','general','shield'),('captain',),('lord',)]:
    contents=[]
    pixels=0
    for role in group:
        record=manifest[role]
        f=project/'assets/Actors'/record['subpackage']/(record['loadPath']+'.glb.meta')
        clips=[]
        skeleton=None
        for sub in load(f)['subMetas'].values():
            uuid=sub['uuid']
            p=project/'library'/uuid[:2]/uuid
            if sub['importer']=='gltf-animation':
                raw=p.with_suffix('.bin').read_bytes()
                assert raw[:8]==b'CCON\x02\x00\x00\x00'
                clips.append(struct.unpack('>I',raw.split(b'\xa5_hash\xce',1)[1][:4])[0])
            if sub['importer']=='gltf-skeleton':
                skeleton=load(p.with_suffix('.json'))['_hash']
        assert skeleton and len(clips)==len(record['clips']) and 0 not in clips
        contents.append(dict(skeleton=skeleton,clips=clips))
        pixels+=record['joints']*3*(1+sum(1+round(v['seconds']*60) for v in record['clips'].values()))
    side=next(i for i in range(120,505,12) if i*i>=pixels)
    layouts.append(dict(textureLength=side,contents=contents))

for role,record in manifest.items():
    f=project/'assets/Actors'/record['subpackage']/(record['loadPath']+'.glb.meta')
    for sub in load(f)['subMetas'].values():
        uuid=sub['uuid']
        p=project/'library'/uuid[:2]/uuid
        if sub['importer']=='gltf-embeded-image':
            sources[uuid]=(role, next(p.with_suffix(ext) for ext in ['.jpg','.png','.jpeg'] if p.with_suffix(ext).is_file()))
        if role in ('long','short') and sub['importer']=='gltf-mesh':
            morph=load(p.with_suffix('.json'))['_struct'].get('morph')
            if morph:assert all(not x or x['attributes']==['a_position'] for x in morph['subMeshMorphs'])
assert len(sources)==13
def image_pair(file):
    role,source=sources[file.stem]
    block=8 if role in ('soldier','spear','bow','shield') else 6
    header=file.with_suffix('.astc').read_bytes()[:16]
    assert header[:7]==b'\x13\xab\xa1\x5c'+bytes([block,block,1])
    astc=[int.from_bytes(header[n:n+3],'little') for n in (7,10)]
    meta=file.parents[2]/'import'/file.parent.name/(file.stem+'.json')
    info=load(meta)[5][0]
    assert info['fmt']==('7@93_0' if block==6 else '7@96_0'),info
    # Creator's pngquant may emit indexed PNGs. Re-encode the fallback from
    # the original with a real fourth component at the rc.1 dimensions.
    im=Image.open(source).convert('RGBA')
    assert list(im.size)==astc
    cap=640 if block==6 else 448
    if role=='hero':cap=768
    im.thumbnail((cap,cap),Image.Resampling.LANCZOS)
    # Preserve the hero and every ASTC. Round only enemy fallback RGB,
    # retaining alpha exactly, including silhouettes used for depth testing.
    ramp=[min(255,8*((i+4)//8)) for i in range(256)]
    fallback=im if role=='hero' else im.point(ramp*3+list(range(256)))
    fallback.save(file,optimize=True)
    with Image.open(file) as decoded:
        assert decoded.mode=='RGBA' and decoded.size==im.size
        error=[hi for lo,hi in ImageChops.difference(im,decoded).getextrema()]
        assert error[3]==0 and max(error)<=(0 if role=='hero' else 4)
    assert file.read_bytes()[25]==6
    return dict(role=role,id=file.stem,block=block,astc=astc,rgba=im.size,fmt=info['fmt'],maxError=error)
for platform,folder in [('courtyard','Web'),('wechatgame','WeChat')]:
    wx=platform=='wechatgame'
    out=dst/folder
    shutil.copytree(project/'build'/platform,out)
    settings=load(out/'src/settings.json')
    assert settings['CocosEngine']=='3.8.7' and not list(out.rglob('*.wasm'))
    assert settings['engine']['platform']==('wechatgame' if wx else 'web-mobile')
    settings['animation']['customJointTextureLayouts']=layouts
    settings['engine']['macros'].update(load(project/'settings/v2/packages/engine.json')['macros'])
    save(out/'src/settings.json',settings)
    audit={}
    for name in pack.GROUPS:
        a=out/'assets'/name
        assert set(load(a/'config.json')['deps'])<={'internal','act01'}
        audit[name]=pack.compress_folder(a)
    assert sum(len(v) for v in audit.values())==43
    save(dst/(folder+'-meshes.json'),audit)
    if not wx:
        shutil.copy2(tools/'serve.mjs',out)
        (out/'Play.cmd').write_bytes(b'@echo off\r\ncd /d "%~dp0"\r\nnode serve.mjs --open\r\npause\r\n')
        page=out/'index.html'
        page.write_text(page.read_text('utf8').replace('<head>','<head>\n<link rel="icon" href="data:,">'),'utf8')
        continue
    textures=[image_pair(f) for f in sorted((out/'assets').rglob('*.png'))]
    assert {'bundle':'start-scene'} in settings['assets']['preloadBundles']
    effects=[f.read_bytes() for f in (out/'assets/act01/import').rglob('*.json')]
    assert any(b'"glsl3"' in effect and b'"glsl1"' in effect for effect in effects), 'Check the WeChat WebGL 2 build override'
    assert len(textures)==len(list(out.rglob('*.astc')))==13
    assert not [f for f in out.rglob('*') if f.suffix.lower() in ('.jpg','.jpeg','.webp','.pvr','.pkm','.map','.ts','.meta','.glb')]
    assert all(f.read_bytes()[25]==6 for f in out.rglob('*.png'))
    save(dst/'textures.json',textures)
    subprocess.run(['node',tools/'wechat.mjs',out,'--paired'],cwd=tools.parent,check=True)
    game=load(out/'game.json')
    assert game['deviceOrientation']=='portrait' and game['openDataContext']=='yanjin-board'
    assert not settings['assets']['subpackages']
    game['networkTimeout']['downloadFile']=15000
    if '--high-performance' in sys.argv:
        game.update({'iOSHighPerformance':True,'iOSHighPerformance+':True})
    cfg=load(out/'project.config.json')
    assert cfg['appid']=='touristappid'
    # Keep the test matrix repeatable. This only selects a DevTools library.
    cfg['libVersion']='3.10.0'
    cfg['setting'].update(es6=True,urlCheck=True)
    save(out/'project.config.json',cfg)
    groups=game['subpackages']=[]
    for i,name in enumerate(pack.GROUPS):
        for key,folder in [(name,'import'),('ink'+str(i),'native')]:
            path='assets/'+name+'/'+folder+'/'
            groups.append(dict(name=key,root=path))
            with (out/path/'game.js').open('x',encoding='utf8') as fp:fp.write('// '+key+'\n')
    save(out/'game.json',game)
    sizes=pack.report_counts(out,groups)
    total=sum(sizes.values())
    print(sizes,total,flush=True)
    save(dst/'budget.json',dict(bytes=dict(sizes),total=total,layouts=layouts,method='local files'))
    assert total<=27_000_000 and sizes['main']<=3_000_000 and max(sizes.values())<=4_000_000
