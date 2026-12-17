"""Bake approved Yanjin 2.2.0 stage meshes/atlases into a private Creator copy."""
import hashlib
import io
import json
from pathlib import Path
import shutil
import struct
import sys
import uuid
import zipfile
import zlib

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
# Geometry selections refer to the 2.2.0 node layout. Refuse unrelated revisions.
DIGESTS = [
    '5870abf8d81eb41eeddef2d4f377314a951efce5f4d83acc5056541951b95f33',
    '5f7e48aea14dafde604521254516b230d7e6a0c042fce5318c90e93a3a15c6f2',
    '7f7a5c70b5d69e0b34dc549845a05db1f791c5e6b16de0def4903a2e1ddafe3d',
    '6ea02841669087a7a4431ea24de3a5445825bc82ea90df05e1b07717e8ed1b3c',
    '60540c9dde1e767d8fe94e3c10de4c5a68c4551ed1c0315332f2eb055a90f7d2',
]


def identity(name):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, 'yanjin/inkstages/v1/' + name))


def save(path, doc):
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf8')


def read(path):
    return json.loads(path.read_bytes())


class Source:
    def __init__(self, data, index):
        if hashlib.sha256(data).hexdigest() != DIGESTS[index - 1]:
            raise ValueError('Expected the approved Stage%02d.glb v2.2.0' % index)
        n = struct.unpack_from('<I', data, 12)[0]
        self.doc = json.loads(data[20:20+n])
        self.blob = memoryview(data)[28+n:]
        self.atlas = Image.open(io.BytesIO(self.view(self.doc['images'][0]['bufferView']))).convert('L')
        self.pixels = np.asarray(self.atlas)
        self.parts = {}
        for node in self.doc['nodes']:
            if 'mesh' not in node:
                continue
            mesh = self.doc['meshes'][node['mesh']]
            p = mesh['primitives'][0]
            xyz = self.array(p['attributes']['POSITION']) + np.asarray(node['translation'])
            uv = self.array(p['attributes']['TEXCOORD_0'])
            tris = self.array(p['indices']).reshape(-1, 3)
            self.parts[mesh['name']] = xyz, uv, tris

    def view(self, i):
        v = self.doc['bufferViews'][i]
        start = v.get('byteOffset', 0)
        return self.blob[start:start + v['byteLength']]

    def array(self, i):
        a = self.doc['accessors'][i]
        dtype = {5126: '<f4', 5123: '<u2', 5125: '<u4'}[a['componentType']]
        return np.frombuffer(self.view(a['bufferView']), dtype, offset=a.get('byteOffset', 0)).reshape(a['count'], -1)

    def part(self, name, box, step, center=(0, 0, 0)):
        points, uv, triangles = self.parts[name]
        x, y, z = points[triangles].mean(axis=1).T
        l, r, n, s, low, high = box
        selected = triangles[(x >= l) & (x <= r) & (z >= n) & (z <= s) & (y >= low) & (y <= high)]
        ids, remap = np.unique(selected.ravel(), return_inverse=True)
        p = points[ids] - center
        i, j = np.floor(uv[ids] * 2048).astype(int).T
        value = self.pixels[j, i]
        # Weld nearby vertices, preserving washed albedo across the UV seams.
        grid = np.round(p / step).astype(int)
        _, keys = np.unique(grid, axis=0, return_inverse=True)
        keys = keys.ravel()
        count = np.bincount(keys)
        v = np.stack([np.bincount(keys, weights=a) / count for a in (*p.T, value)], axis=1)
        faces = keys[remap].reshape(-1, 3)
        faces.sort(axis=1)  # Material is two sided.
        faces = np.unique(faces[(faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2])], axis=0)
        used, local = np.unique(faces.ravel(), return_inverse=True)
        if not 0 < len(used) < 65536 or len(faces) > 65535:
            raise ValueError(name)
        result = np.empty(len(used), dtype=[('xyz', '<i2', 3), ('grey', 'u1')])
        result['xyz'] = np.round(v[used, :3] * 512)
        result['grey'] = np.round(v[used, 3])
        return (struct.pack('<HH', len(used), len(faces)) + result.tobytes()
                + local.astype('<u2').tobytes())

    def sheet(self):
        out = Image.new('L', (640, 1280))
        for source, height, y in [((4, 4, 1020, 1454), 920, 0), ((4, 1464, 1020, 2044), 360, 920)]:
            layer = self.atlas.crop(source).resize((640, height), Image.Resampling.LANCZOS)
            out.paste(layer, (0, y))
        return out.convert('RGBA')


def geometry(src, index):
    # Local origins sit at the base of each prop. The camera-facing bank has
    # its own physical scale. World-space props are placed from Stage bounds.
    records = {}

    def add(key, node, xz, step, pivot=(0, 0), heights=(-1, 16)):
        records[key] = src.part(node, (*xz, *heights), step, (pivot[0], 0, pivot[1]))

    add('bank', 'Gatehouse', (-25, 25, -35, -13), [0, .065, .094, .088, .14, .105][index], (0, -24))
    if index == 1:
        add('tree', 'Perimeter', (-23, -7, -28, -12), .107, (-15, -19))
        add('rock', 'Perimeter', (9, 20, -16, -6), .11, (15, -10))
        add('reed', 'StoneLanterns', (9, 18, -18, 16), .079, (12, 0))
    if index == 2:
        add('rail', 'Perimeter', (-20, 20, -29, -23), .128, (0, -24))
        add('post', 'StoneLanterns', (6, 11, -21, -17), .053, (8.14, -19.15))
        add('lamp', 'StoneLanterns', (10, 15, -7, -1), .068, (12.58, -4))
    if index == 3:
        add('cane', 'WestBamboo', (-24, 0, -28, -22), .058, (-9.22, -25))
        add('rock', 'Perimeter', (6, 19, -23, -14), .1, (13, -18.63))
        add('rail', 'SideGallery', (11, 14, -22, 19), .065, (12.22, 0))
    if index == 4:
        add('tree', 'StoneLanterns', (-24, -8, -28, -17), .108, (-15.79, -21.65))
        add('rock', 'Perimeter', (10, 20, -19, -10), .115, (15.26, -14.19))
        add('reed', 'StoneLanterns', (9, 19, -18, 16), .07, (13, 0))
    if index == 5:
        add('tower', 'Perimeter', (-21, 21, -30, -23.5), .14, (0, -24))
        add('lamp', 'StoneLanterns', (9, 13, 4, 10), .066, (10.76, 7))
        add('seal', 'PairedGeese', (-7, 7, -16, -2), .024, (0, -8.6))
        add('post', 'StoneLanterns', (9, 13, -12, -8), .064, (11.44, -9.64))
    return b'YJS1' + b''.join(bytes([len(k)]) + k.encode('ascii') + v for k, v in records.items())


def fallback(im):
    # Keep 40 grey steps in a truecolour, 8-bit, four-component PNG. Never
    # send Creator's palette-optimised PNG to the high performance path.
    layer = im.convert('L').resize((416, 832), Image.Resampling.LANCZOS)
    return layer.point([round(round(i * 39 / 255) * 255 / 39) for i in range(256)]).convert('RGBA')


def encode_png(sheet):
    # Filter 0 preserves runs of identical quantised pixels for deflate.
    im = fallback(sheet)
    rows = np.asarray(im).reshape(im.height, -1)
    raw = np.pad(rows, ((0, 0), (1, 0))).tobytes()

    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))

    header = struct.pack('>2I5B', im.width, im.height, 8, 6, 0, 0, 0)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header)
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))


def bake(archive, project):
    dest = project / 'assets/InkStages'
    config = read(project / 'settings/v2/packages/builder.json')
    opts = config['textureCompressConfig']['userPreset']['mob']['options']['miniGame']
    if not {'astc_8x8', 'png'} <= opts.keys():
        raise ValueError('Expected 3.8.7 mob ASTC 8x8 + PNG preset')
    if dest.resolve().is_relative_to(ROOT):
        raise ValueError('Keep private assets outside the public repository')
    if dest.exists() and read(dest.with_suffix('.meta'))['uuid'] != read(ROOT / 'assets/InkStages.meta')['uuid']:
        raise ValueError('Different asset bundle already present')
    shutil.copytree(ROOT / 'assets/InkStages', dest, dirs_exist_ok=True)
    shutil.copy2(ROOT / 'assets/InkStages.meta', dest.parent)
    with zipfile.ZipFile(archive) as z:
        for i in range(1, 6):
            name = 'Stage%02d' % i
            src = Source(z.read('Yanjin/assets/Models/' + name + '.glb'), i)
            model = geometry(src, i)
            (dest / (name + '.bin')).write_bytes(model)
            save(dest / (name + '.bin.meta'), dict(ver='1.0.3', importer='buffer', imported=True,
                 uuid=identity(name+'.bin'), files=['.json', '.bin'], subMetas={}, userData={}))
            sheet = src.sheet()
            sheet.save(dest / (name + '.png'), optimize=True)
            meta = json.loads(z.read('Yanjin/assets/resources/wash.png.meta'))
            uid = identity(name + '.png')
            meta['uuid'] = uid
            meta['userData'].update(redirect=uid+'@6c48a', compressSettings=dict(useCompressTexture=True, presetId='mob'))
            tex = meta['subMetas']['6c48a']
            tex.update(uuid=uid+'@6c48a', displayName=name)
            tex['userData'].update(imageUuidOrDatabaseUri=uid, wrapModeS='clamp-to-edge', wrapModeT='clamp-to-edge')
            save(dest / (name + '.png.meta'), meta)
            print(name, 'geometry', len(model), 'RGBA8', len(encode_png(sheet)), 'ASTC', 204816)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('bake.py <v2.2.0 Creator ZIP> <private Creator project>')
    bake(*map(Path, sys.argv[1:]))
