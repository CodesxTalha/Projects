#!/usr/bin/env python3
# Builds caption-studio.html: template + app.js + capcore.js + binary assets (gzip + base64, pure ASCII so any server charset works; run unpack.py first)
import base64, gzip, os, re, sys
A=os.path.join(os.path.dirname(os.path.abspath(__file__)),'assets')+'/'
HERE=os.path.dirname(os.path.abspath(__file__))
OUT=sys.argv[1] if len(sys.argv)>1 else os.path.join(HERE,'..','caption-studio.html')
ASSETS=[ # name, path, gzip?
 ('font', A+'jn_1024.woff2', False),
 ('model',A+'cavaalign.onnx', True),
 ('wasm', A+'ort-wasm-simd-threaded.wasm', True),
 ('ort',  A+'ort.wasm.bundle.min.mjs', True),
 ('glue', A+'ort-wasm-simd-threaded.mjs', True),
 ('mb',   A+'mediabunny.min.mjs', True),
 ('aac',  A+'aac-encoder.min.mjs', True),
]
def js_ascii(js:str)->str:
    return re.sub(r'[^\x00-\x7f]',lambda m:'\\u%04x'%ord(m.group()) if ord(m.group())<0x10000 else ''.join('\\u%04x'%c for c in divmod(ord(m.group())-0x10000,0x400)) ,js)
parts=[];raw=[];tot=0
for name,path,gz in ASSETS:
    b=open(path,'rb').read()
    if name=='glue': # loaded from a data: URL inside a worker -> import.meta.url is not a valid base URL; give it a fixed dummy one
        b=b.replace(b'import.meta.url',b'"file:///ort/ort-wasm-simd-threaded.mjs"')
    if gz: b=gzip.compress(b,9,mtime=0)
    else: raw.append(name)
    tot+=len(b); parts.append('%s:"%s"'%(name,base64.b64encode(b).decode())); print(name,len(b))
bin_js='const BIN={'+',\n'.join(parts)+'};\nconst BIN_RAW='+str(raw).replace("'",'"')+';'
tpl=open(HERE+'/template.html',encoding='utf-8').read()
assert tpl.isascii(), 'template must be ASCII (use entities)'
app=js_ascii(open(HERE+'/app.js',encoding='utf-8').read())
core=js_ascii(open(HERE+'/capcore.js',encoding='utf-8').read())
html=tpl.replace('/*@CAPCORE@*/',core).replace('/*@APP@*/',app)
head,tail=html.split('/*@BIN@*/')
data=(head+bin_js+tail).encode('ascii')
open(OUT,'wb').write(data)
print('payload',tot,'html',len(data))
