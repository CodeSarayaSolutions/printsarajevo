"""Map the badge shell to a full, front-facing disc. Reuse the licensed mesh buffer."""
import json
import struct
from pathlib import Path

folder = Path(__file__).resolve().parents[1] / 'public/gift/models/badge'
scene = json.loads((folder / 'scene.gltf').read_text())
raw = (folder / 'scene.bin').read_bytes()
uv = bytearray()
for mesh_index, mesh in enumerate(scene['meshes']):
    for primitive in mesh['primitives']:
        attrs = primitive['attributes']
        positions = scene['accessors'][attrs['POSITION']]
        view = scene['bufferViews'][positions['bufferView']]
        offset = view.get('byteOffset', 0) + positions.get('byteOffset', 0)
        start = len(uv)
        for i in range(positions['count']):
            x, _, z = struct.unpack_from('<3f', raw, offset + i * view.get('byteStride', 12))
            # After facing the camera, +X points right and +Z points down.
            # Reserve a blank corner for the rear plate and pin.
            coords = (.5 + .47*x, .5 + .47*z) if mesh_index == 0 else (.005, .005)
            uv.extend(struct.pack('<2f', *coords))
        attrs['TEXCOORD_0'] = len(scene['accessors'])
        scene['accessors'].append(dict(bufferView=len(scene['bufferViews']), componentType=5126,
                                       count=positions['count'], type='VEC2'))
        scene['bufferViews'].append(dict(buffer=1, byteOffset=start, byteLength=len(uv)-start, target=34962))
scene['buffers'].append(dict(uri='face-uv.bin', byteLength=len(uv)))
# Retain the inner +90 degree rotation so the print face opens toward the user.
del scene['nodes'][0]['matrix']
(folder / 'face-uv.bin').write_bytes(uv)
(folder / 'face.gltf').write_text(json.dumps(scene, separators=(',', ':')))
