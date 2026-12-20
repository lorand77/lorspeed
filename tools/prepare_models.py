"""Makes web-ready copies of models: python3 tools/prepare_models.py (or npm run models).

Reads each source GLB in assets/source/ (cars/, models/) and writes the same path under assets/:
- removes parts by node name (car badges, number plates: no real brands in the game),
- shrinks the textures and re-encodes them (JPEG, or PNG when the alpha channel is used),
- drops whatever is then unused (meshes, materials, textures, extra UV sets) and repacks the file.

The paint colour is set from code (src/render/carView.ts), so the body material stays as it is.
Development tool only (Python + Pillow); the game never runs it.
"""

import io
import json
import re
import struct
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / 'assets/source'
OUTPUT = ROOT / 'assets'

# Per model: parts to remove (regex on node names, or None) and the largest texture size per
# texture, matched by regex on the image's name in the file (first match wins).
MODELS = {
    'cars/asti-stradale-89.glb': {
        'remove': r'Badges|Numberplates',
        'sizes': [
            (r'UCB_BOTTOM_baseColor', 1024),  # underbody, grille, suspension: rarely seen
            (r'UCB_BOTTOM', 512),
            (r'Interiors_2_baseColor', 1024),
            (r'Interiors_2', 512),
            (r'Lights_and_Glass', 1024),
            (r'Tire_1k_baseColor', 1024),
            (r'Tire_1k', 512),
            (r'.', 1024),
        ],
    },
    # Seen from the road at 10 m and more, hundreds of times: a small texture is plenty.
    'models/olive-tree.glb': {'remove': None, 'sizes': [(r'.', 512)]},
}

JPEG_QUALITY = 88
TEXTURE_KEYS = re.compile(r'Texture$')  # baseColorTexture, normalTexture, specularTexture, ...
COMPONENT_SIZE = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
COMPONENTS = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT2': 4, 'MAT3': 9, 'MAT4': 16}


def read_glb(path):
    data = path.read_bytes()
    magic, version, _ = struct.unpack_from('<III', data, 0)
    if magic != 0x46546C67 or version != 2:
        raise SystemExit(f'{path}: not a glTF 2 binary file')
    json_len, _ = struct.unpack_from('<II', data, 12)
    gltf = json.loads(data[20:20 + json_len])
    bin_len, _ = struct.unpack_from('<II', data, 20 + json_len)
    return gltf, data[28 + json_len:28 + json_len + bin_len]


def write_glb(path, gltf, binary):
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    binary += b'\0' * (-len(binary) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    path.write_bytes(
        struct.pack('<III', 0x46546C67, 2, total)
        + struct.pack('<II', len(js), 0x4E4F534A) + js
        + struct.pack('<II', len(binary), 0x004E4942) + binary
    )


def texture_infos(obj):
    """Every textureInfo ({"index": n, ...}) inside a material, at any depth (extensions too)."""
    if isinstance(obj, dict):
        for key, value in obj.items():
            if TEXTURE_KEYS.search(key) and isinstance(value, dict) and 'index' in value:
                yield value
            yield from texture_infos(value)
    elif isinstance(obj, list):
        for value in obj:
            yield from texture_infos(value)


def compact(items, used):
    """Keeps the used items in order; returns them and an old-index → new-index map."""
    keep = sorted(used)
    return [items[i] for i in keep], {old: new for new, old in enumerate(keep)}


def remove_nodes(gltf, pattern):
    nodes = gltf['nodes']
    removed = set()

    def drop(i):
        removed.add(i)
        for c in nodes[i].get('children', []):
            drop(c)

    for i, node in enumerate(nodes):
        if re.search(pattern, node.get('name', '')):
            drop(i)
    used = set(range(len(nodes))) - removed
    gltf['nodes'], remap = compact(nodes, used)
    for node in gltf['nodes']:
        if 'children' in node:
            node['children'] = [remap[c] for c in node['children'] if c in remap]
    for scene in gltf['scenes']:
        scene['nodes'] = [remap[n] for n in scene['nodes'] if n in remap]
    return len(removed)


def prune(gltf):
    """Drops meshes, materials, textures, images, samplers and accessors nothing uses any more."""
    used_meshes = {n['mesh'] for n in gltf['nodes'] if 'mesh' in n}
    gltf['meshes'], remap = compact(gltf['meshes'], used_meshes)
    for n in gltf['nodes']:
        if 'mesh' in n:
            n['mesh'] = remap[n['mesh']]

    prims = [p for m in gltf['meshes'] for p in m['primitives']]
    used_materials = {p['material'] for p in prims if 'material' in p}
    gltf['materials'], remap = compact(gltf['materials'], used_materials)
    for p in prims:
        if 'material' in p:
            p['material'] = remap[p['material']]

    infos = list(texture_infos(gltf['materials']))
    gltf['textures'], remap = compact(gltf['textures'], {t['index'] for t in infos})
    for t in infos:
        t['index'] = remap[t['index']]

    gltf['images'], remap = compact(gltf['images'], {t['source'] for t in gltf['textures']})
    for t in gltf['textures']:
        t['source'] = remap[t['source']]

    if 'samplers' in gltf:
        gltf['samplers'], remap = compact(gltf['samplers'], {t['sampler'] for t in gltf['textures'] if 'sampler' in t})
        for t in gltf['textures']:
            if 'sampler' in t:
                t['sampler'] = remap[t['sampler']]

    # UV sets no texture reads (here TEXCOORD_1 and _2, left over from the original export).
    used_uv = {f'TEXCOORD_{t.get("texCoord", 0)}' for t in infos}
    for p in prims:
        for name in [a for a in p['attributes'] if a.startswith('TEXCOORD_') and a not in used_uv]:
            del p['attributes'][name]

    used_accessors = set()
    for p in prims:
        used_accessors.update(p['attributes'].values())
        if 'indices' in p:
            used_accessors.add(p['indices'])
        for target in p.get('targets', []):
            used_accessors.update(target.values())
    gltf['accessors'], remap = compact(gltf['accessors'], used_accessors)
    for p in prims:
        p['attributes'] = {k: remap[v] for k, v in p['attributes'].items()}
        if 'indices' in p:
            p['indices'] = remap[p['indices']]
        if 'targets' in p:
            p['targets'] = [{k: remap[v] for k, v in t.items()} for t in p['targets']]


def image_name(gltf, image):
    return image.get('name') or gltf['bufferViews'][image['bufferView']].get('name', '')


def shrink_image(raw, max_size):
    """Returns (bytes, mime type): resized to fit max_size, JPEG unless the alpha channel matters."""
    img = Image.open(io.BytesIO(raw))
    img.load()
    if img.mode == 'P':
        img = img.convert('RGBA' if 'transparency' in img.info else 'RGB')
    has_alpha = img.mode in ('LA', 'RGBA') and img.getchannel('A').getextrema()[0] < 255
    if max(img.size) > max_size:
        scale = max_size / max(img.size)
        img = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)
    out = io.BytesIO()
    if has_alpha:
        img.save(out, 'PNG', optimize=True)
        return out.getvalue(), 'image/png'
    img.convert('RGB').save(out, 'JPEG', quality=JPEG_QUALITY, optimize=True)
    return out.getvalue(), 'image/jpeg'


def repack(gltf, binary, sizes):
    """Builds a new binary chunk: one tightly packed view per accessor, then the new images."""
    views = gltf['bufferViews']
    out = bytearray()
    new_views = []

    def add(chunk, **view):
        out.extend(b'\0' * (-len(out) % 4))
        new_views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(chunk), **view})
        out.extend(chunk)
        return len(new_views) - 1

    targets = {}
    for m in gltf['meshes']:
        for p in m['primitives']:
            if 'indices' in p:
                targets[p['indices']] = 34963
            for a in p['attributes'].values():
                targets[a] = 34962

    for i, acc in enumerate(gltf['accessors']):
        if 'sparse' in acc or 'bufferView' not in acc:
            raise SystemExit('sparse or view-less accessors are not handled')
        view = views[acc['bufferView']]
        size = COMPONENT_SIZE[acc['componentType']] * COMPONENTS[acc['type']]
        stride = view.get('byteStride', size)
        start = view.get('byteOffset', 0) + acc.get('byteOffset', 0)
        if stride == size:
            chunk = binary[start:start + size * acc['count']]
        else:
            chunk = b''.join(binary[start + k * stride:start + k * stride + size] for k in range(acc['count']))
        extra = {'target': targets[i]} if targets.get(i) else {}
        acc['bufferView'] = add(chunk, **extra)
        acc.pop('byteOffset', None)

    report = []
    for image in gltf['images']:
        name = image_name(gltf, image)
        view = views[image['bufferView']]
        raw = binary[view.get('byteOffset', 0):view.get('byteOffset', 0) + view['byteLength']]
        max_size = next(s for pattern, s in sizes if re.search(pattern, name))
        data, mime = shrink_image(raw, max_size)
        if len(data) >= len(raw) and max(Image.open(io.BytesIO(raw)).size) <= max_size:
            data, mime = raw, image['mimeType']  # already small enough: keep it as it is
        stem = re.sub(r'\.(png|jpe?g)$', '', name)
        new_name = stem + ('.png' if mime == 'image/png' else '.jpg')
        image['bufferView'] = add(data, name=new_name)
        image['mimeType'] = mime
        report.append(f'  {name:45} {len(raw) // 1024:6} KB → {new_name:40} {len(data) // 1024:5} KB')

    gltf['bufferViews'] = new_views
    gltf['buffers'] = [{'byteLength': len(out)}]
    return bytes(out), report


def prepare(name, settings):
    source = SOURCE / name
    gltf, binary = read_glb(source)
    removed = remove_nodes(gltf, settings['remove']) if settings['remove'] else 0
    prune(gltf)
    binary, report = repack(gltf, binary, settings['sizes'])
    gltf['asset']['generator'] = f"{gltf['asset'].get('generator', '')} + LorSpeed prepare_models.py".lstrip(' +')
    target = OUTPUT / name
    write_glb(target, gltf, binary)
    triangles = sum(gltf['accessors'][p['indices']]['count'] // 3 for m in gltf['meshes'] for p in m['primitives'])
    print(f'{name}: removed {removed} nodes; {triangles} triangles; '
          f'{source.stat().st_size / 1e6:.1f} MB → {target.stat().st_size / 1e6:.1f} MB')
    print('\n'.join(report))


def main():
    names = sys.argv[1:] or list(MODELS)
    for name in names:
        prepare(name, MODELS[name])


if __name__ == '__main__':
    main()
