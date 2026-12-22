"""Pack the iOS Basic Pitch 0.4.0 Core ML graph into the browser's WASM module.

Run with Python 3.9+ and Zig 0.13.0. Only needed when regenerating the asset.
Usage: python3 Checks/BuildBasicPitch.py /path/to/Saaj-iOS --zig /path/to/zig
"""
from argparse import ArgumentParser
from hashlib import sha256
from pathlib import Path
from struct import unpack_from
import re
import shutil
import subprocess
import tempfile

parser = ArgumentParser(description=__doc__)
parser.add_argument('ios', type=Path)
parser.add_argument('--zig', default='zig')
args = parser.parse_args()
model = args.ios / 'Models' / 'BasicPitch.mlmodelc'
web = Path(__file__).resolve().parent.parent
out = web / 'vendor' / 'basic-pitch'
out.mkdir(parents=True, exist_ok=True)
graph = (model / 'model.mil').read_bytes()
weights = (model / 'weights' / 'weight.bin').read_bytes()
if sha256(graph).hexdigest() != '26c89e362f10ed89c9d70b95fe087a37217fe2f899e9071ed6d711ff228b2f9d':
    raise ValueError('The iOS graph changed. Verify operators and shapes before exporting.')
if sha256(weights).hexdigest() != '691a6b63c7ddcdde0ee131ff3986dcb1250df47cd738612efde966ba9b4c99cd':
    raise ValueError('Unexpected iOS weights. Check Git LFS and the model revision.')

# Read only tensor data. Keep compiler metadata and padding out of the browser build.
constants = {}
for line in graph.decode().splitlines():
    m = re.match(r'\s*tensor<fp32, \[.*?\]> (\w+) = const\(\).*val = tensor<fp32, \[.*?\]>\((.*)\)\];', line)
    if m:
        name, source = m.groups()
        if source.startswith('BLOBFILE'):
            address = int(re.search(r'offset = .*?\((\d+)\)', source)[1])
            magic, kind, size, start = unpack_from('<IIQQ', weights, address)
            assert magic == 0xdeadbeef and kind == 2 and size % 4 == 0
            values = unpack_from(f'<{size//4}f', weights, start)
        else:
            values = [float.fromhex(n) for n in source.strip('[]').split(',')]
        constants[name] = values

def tensor(name, key, shape=None):
    if key not in constants:
        key = 'StatefulPartitionedCall_model_1_' + key
    data = constants[key]
    if shape:
        # OIHW -> HWIO. The innermost eight output channels share one input load.
        oc, ic, height, width = shape
        assert len(data) == oc * ic * height * width
        data = [data[((o * ic + i) * height + h) * width + w]
                for h in range(height) for w in range(width)
                for i in range(ic) for o in range(oc)]
    return 'static const float ' + name + '[] = {' + ','.join(x.hex()+'f' for x in data) + '};\n'

cq = 'cq_t2010v2_1_'
bn = 'batch_normalization_'
assert not any(x for k, vs in constants.items() if 'Neg' in k and 'bias' in k for x in vs)
header = ''.join([
    tensor('norm', cq + 'Sqrt'),
    tensor('down', 'squeeze_0'),
    tensor('real', 'squeeze_1'),
    tensor('imag', cq+'Neg_weight_0'),
    tensor('gamma0', bn+'ReadVariableOp'),
    tensor('beta0', bn+'ReadVariableOp_1'),
    tensor('mean0', bn+'FusedBatchNormV3_ReadVariableOp'),
    tensor('variance0', bn+'FusedBatchNormV3_ReadVariableOp_1'),
    tensor('contour1', bn+'2_FusedBatchNormV3_nchw_weight_0', (8,8,3,39)),
    tensor('contour1b', bn+'2_FusedBatchNormV3_nchw_bias_0'),
    tensor('onset1', bn+'3_FusedBatchNormV3_nchw_weight_0', (32,8,5,5)),
    tensor('onset1b', bn+'3_FusedBatchNormV3_nchw_bias_0'),
    tensor('contour2', 'conv_0_weight_0', (1,8,5,5)),
    tensor('contour2b', 'conv_0_bias_0'),
    tensor('note1', 'transpose_61', (32,1,7,7)),
    tensor('note1b', 'const_47'),
    tensor('note2', 'transpose_63', (1,32,7,3)),
    tensor('note2b', 'const_48'),
    tensor('onset2', 'conv_1_weight_0', (1,33,3,3)),
    tensor('onset2b', 'conv_1_bias_0'),
])
with tempfile.TemporaryDirectory() as temp:
    (Path(temp) / 'weights.h').write_text(header)
    for option, name in (('-msimd128', 'pitch.wasm'), ('-mno-simd128', 'pitch-scalar.wasm')):
        subprocess.run([args.zig, 'cc', '-target', 'wasm32-freestanding', '-O3', '-ffp-contract=off',
                        option, '-nostdlib', '-fno-builtin', '-Wl,--no-entry', '-Wl,--strip-all',
                        '-Wl,--export-memory', '-I', temp,
                        str(web / 'Checks' / 'BasicPitch.c'), '-o', str(out / name)], check=True)
        (out / name).chmod(0o644)
shutil.copyfile(model.parent / 'BasicPitch-LICENSE.txt', out / 'LICENSE.txt')
