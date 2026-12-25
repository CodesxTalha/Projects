#!/usr/bin/env python3
# Recovers ./assets from the built ../caption-studio.html, so it can be rebuilt after editing the sources.
import base64, gzip, os, re
H=os.path.dirname(os.path.abspath(__file__)); os.makedirs(H+'/assets',exist_ok=True)
F={'font':'jn_1024.woff2','model':'cavaalign.onnx','wasm':'ort-wasm-simd-threaded.wasm','ort':'ort.wasm.bundle.min.mjs',
   'glue':'ort-wasm-simd-threaded.mjs','mb':'mediabunny.min.mjs','aac':'aac-encoder.min.mjs'}
s=open(H+'/../caption-studio.html',encoding='ascii').read()
for name,file in F.items():
    b=base64.b64decode(re.search(r'\b%s:"([A-Za-z0-9+/=]*)"'%name,s).group(1))
    open(H+'/assets/'+file,'wb').write(b if name=='font' else gzip.decompress(b)); print(file)
