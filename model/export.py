"""Convert the pinned Whisper tiny q8 encoder into a short-utterance audio feature extractor."""
import hashlib
import sys
from pathlib import Path

import numpy as np
import onnx
from onnx import helper, numpy_helper as nh

source = Path(sys.argv[1])
if hashlib.sha256(source.read_bytes()).hexdigest() != 'fd9d995b9dcb0520f0dbf6cf68651af639fc385f594d9d876e69ca2802dc438e':
    raise ValueError('Unexpected encoder checksum')
model = onnx.load(source)
graph = model.graph
# Omit the last block, final norm, attention maps, and all text-decoding components.
outputs = ['/layers.1/Add_1_output_0', '/layers.2/Add_1_output_0']
keep = set(outputs)
nodes = []
for n in reversed(graph.node):
    if keep.intersection(n.output):
        nodes.append(n)
        keep.update(n.input)
weights = [w for w in graph.initializer if w.name in keep]
for idx, n in enumerate(nodes):
    if 'embed_positions.weight' in n.input:
        # Slice the learned positions down to the actual number of 20ms frames.
        pos = next(w for w in weights if w.name == 'embed_positions.weight')
        pos.CopyFrom(nh.from_array(nh.to_array(pos)[:640].copy(),pos.name))
        weights.extend([nh.from_array(np.array([i],dtype=np.int64),name) for i,name in enumerate(['zero','one'])])
        n.input[1]='positions'
        nodes[idx+1:idx+1]=[
            helper.make_node('Slice',['embed_positions.weight','zero','frames','zero'],['positions']),
            helper.make_node('Gather',['shape','one'],['frames'],axis=0),
            helper.make_node('Shape',[n.input[0]],['shape'])
        ]
        break
graph.CopyFrom(helper.make_graph(list(reversed(nodes)),'slime-encoder',list(graph.input),
    [helper.make_tensor_value_info(key,onnx.TensorProto.FLOAT,[1,'frames',384]) for key in outputs],weights))
onnx.checker.check_model(model)
onnx.save(model,'public/models/encoder.onnx')
