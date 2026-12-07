"""Build the front-print cap GLB from the attributed, bundled cap geometry."""
import json
import math
import struct
from pathlib import Path

folder = Path(__file__).resolve().parents[1] / 'public/bsc/cap'
src = json.loads((folder / 'scene.gltf').read_text())
raw = (folder / 'scene.bin').read_bytes()
out = dict(asset=src['asset'], scene=0, scenes=[{'nodes': []}], nodes=[], meshes=[],
           buffers=[], bufferViews=[], accessors=[])
data = bytearray()

def values(index):
    a = src['accessors'][index]
    view = src['bufferViews'][a['bufferView']]
    fmt = '<' + {5123:'H', 5125:'I', 5126:'f'}[a['componentType']] * {'SCALAR':1,'VEC3':3}[a['type']]
    start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = view.get('byteStride', struct.calcsize(fmt))
    return [struct.unpack_from(fmt, raw, start + i * stride) for i in range(a['count'])]

def store(rows, kind, fmt, target):
    data.extend(bytes(-len(data) % 4))
    start = len(data)
    pack = struct.Struct('<' + fmt * len(rows[0])).pack
    for row in rows:
        data.extend(pack(*row))
    view = len(out['bufferViews'])
    out['bufferViews'].append(dict(buffer=0, byteOffset=start, byteLength=len(data)-start, target=target))
    out['accessors'].append(dict(bufferView=view, componentType=5126 if fmt=='f' else 5123,
                                 count=len(rows), type=kind, min=list(map(min,zip(*rows))), max=list(map(max,zip(*rows)))))
    return len(out['accessors'])-1

# The two scene-root axis conversions cancel. Retain each part's own transform.
for n in src['nodes']:
    children = n.get('children', [])
    if len(children)!=1 or 'mesh' not in src['nodes'][children[0]]:
        continue
    prim = src['meshes'][src['nodes'][children[0]]['mesh']]['primitives'][0]
    pos = values(prim['attributes']['POSITION'])
    uv=[]
    for x,y,z in pos:
        if n['name']=='mainCap' and z>0:
            # Use arc length across the crown and height above the brim.
            # The centered 6.0 x 2.8 panel maps to U .20-.80 and V .36-.64.
            u=.5 + .46 * math.atan2(x,z)
            v=.5 - .1 * (y-2.78)
            uv.append((min(.99,max(.01,u)), min(.99,max(.01,v))))
        else:
            uv.append((.99 if n['name']=='mainCap' and x>0 else .01, .01))
    normals = values(prim['attributes']['NORMAL'])
    indices = values(prim['indices'])
    # Keep every crown UV in its own quadrant, including its unused margins.
    uv = [(u*.5,v*.5) for u,v in uv]
    if n['name']=='bill':
        # Split the upper surface at triangle boundaries. The underside and
        # narrow rim retain the unprinted UV, even at a shared vertex.
        top = {}
        for start in range(0,len(indices),3):
            ids=[indices[start+i][0] for i in range(3)]
            if min(normals[i][1] for i in ids) < .45:
                continue
            for k,i in enumerate(ids):
                if i not in top:
                    x,_,z=pos[i]
                    top[i]=len(pos)
                    pos.append(pos[i])
                    normals.append(normals[i])
                    uv.append((max(.505,min(.995,.75+.07*x)),max(.505,min(.995,.75+.07*(z-6.2)))))
                indices[start+k]=(top[i],)
    mesh=len(out['meshes'])
    out['meshes'].append(dict(name=n['name'],primitives=[dict(attributes=dict(
        POSITION=store(pos,'VEC3','f',34962),
        NORMAL=store(normals,'VEC3','f',34962),
        TEXCOORD_0=store(uv,'VEC2','f',34962)),indices=store(indices,'SCALAR','H',34963))]))
    out['scenes'][0]['nodes'].append(mesh)
    out['nodes'].append(dict(name=n['name'],mesh=mesh,matrix=n['matrix']))

data.extend(bytes(-len(data)%4))
out['buffers']=[dict(byteLength=len(data))]
header=json.dumps(out,separators=(',',':')).encode()
header+=b' '*(-len(header)%4)
(folder/'front-print.glb').write_bytes(struct.pack('<4sIIII',b'glTF',2,28+len(header)+len(data),len(header),0x4e4f534a)+header+struct.pack('<II',len(data),0x004e4942)+data)


