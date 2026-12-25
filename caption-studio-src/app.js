'use strict';
// ===================================================================================
//  Caption Studio - app logic (single file, offline). Aligner core = CapCore (capcore.js)
// ===================================================================================
const $=id=>document.getElementById(id);
let W=1080,H=1920; const FPS=30;
const FONT='JNstudio';
// ---------- layout calibrated against the old ffmpeg/ASS videos (libass scales the font by upem/(winAsc+winDesc)) ----------
const LAY={capEm:64.9,headEm:99.1,credEm:30.7,asc:2570/2048,desc:900/2048,IX:110,IW:860,radius:26,
  capBold:1.2,headBold:1.7,capWS:-9,headWS:-25,credWS:-5,fadeIn:0.18,fadeOut:0.14,rise:12};
// video formats: size + where the image box sits by default (9:16 is the original calibrated layout)
const FORMATS={'9x16':{w:1080,h:1920,imgW:860,imgH:599,imgY:570},'4x5':{w:1080,h:1350,imgW:860,imgH:599,imgY:300},
  '1x1':{w:1080,h:1080,imgW:860,imgH:520,imgY:230},'16x9':{w:1920,h:1080,imgW:1100,imgH:580,imgY:220}};
const maxLineW=()=>W-220;
const num=(id,d)=>{const v=parseFloat($(id).value);return isNaN(v)?d:v};
const THEMES={lilac:{bg:'#e5deef',head:'#5b2a86',ink:'#150f2a',cred:'#4a4066',imgH:599,imgY:570},
              beige:{bg:'#e1d9bb',head:'#9a3a2a',ink:'#3a2e26',cred:'#3a2e26',imgH:500,imgY:635}};
const S={audio:null,x16:null,buf:null,img:null,lines:[],sel:0,emis:null,an:null,t0:0,t1:8,drag:null,aligned:false,fontOK:false,bgKey:'',marks:{},cuts:[],onset:null,cutTool:false}; // cuts: {s,e,on,manual} in audio seconds; onset: first sound // marks: {line text: {word index: colour}}
const cfg=()=>({heading:$('heading').value,credit:$('credit').value,trim:Math.max(0,parseFloat($('trim').value)||0),
  imgH:Math.max(100,num('imgH',599)),imgY:num('imgY',0)+num('yAll',0),anim:$('capAnim').value,imgW:Math.max(100,num('imgW',860)),
  cropX:num('cropX',50)/100,cropY:num('cropY',37)/100,zoom:num('zoom',100)/100,
  sHead:num('sHead',100)/100,sCap:num('sCap',100)/100,sCred:num('sCred',100)/100,yHead:num('yHead',0),yCap:num('yCap',0),yCred:num('yCred',0),
  aHead:$('aHead').value,aCap:$('aCap').value,aCred:$('aCred').value,oCred:num('oCred',50)/100,
  cBg:$('cBg').value,cHead:$('cHead').value,cInk:$('cInk').value,cCred:$('cCred').value});
const fmt=t=>t.toFixed(3);
function status(msg,cls){const e=$('status');e.textContent=msg;e.style.color=cls==='bad'?'var(--bad)':cls==='ok'?'var(--ok)':'';}
function hex2rgb(h){return [parseInt(h.slice(1,3),16),parseInt(h.slice(3,5),16),parseInt(h.slice(5,7),16)]}

// ---------- embedded binary assets (base64 strings, see build.py) ----------
function s2u8(s){const b=atob(s),n=b.length,u=new Uint8Array(n);for(let i=0;i<n;i++)u[i]=b.charCodeAt(i);return u}
async function gunzip(u8){const r=new Response(new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip')));return new Uint8Array(await r.arrayBuffer())}
const assetCache={};
async function asset(name){ if(!assetCache[name]){ assetCache[name]=(async()=>{ const raw=s2u8(BIN[name]); const u=BIN_RAW.includes(name)?raw:await gunzip(raw); return u})() } return assetCache[name] }
const dec=new TextDecoder();
async function assetText(name){return dec.decode(await asset(name))}

// ---------- font ----------
async function loadFont(){
  const u=await asset('font'); const f=new FontFace(FONT,u.buffer.slice(u.byteOffset,u.byteOffset+u.byteLength)); await f.load(); document.fonts.add(f); S.fontOK=true;
}

// ---------- canvas drawing ----------
const prev=$('prev'),pctx=prev.getContext('2d');
const staticC=document.createElement('canvas');staticC.width=W;staticC.height=H;const sctx=staticC.getContext('2d');
const layerC=document.createElement('canvas');const lctx=layerC.getContext('2d');
const maskC=document.createElement('canvas');const mctx=maskC.getContext('2d');
let noiseTex=null;
function makeNoise(){
  const n=W*H;noiseTex=new Float32Array(n);let s=0x9e3779b9>>>0;const rnd=()=>{s^=s<<13;s>>>=0;s^=s>>>17;s^=s<<5;s>>>=0;return s/4294967296};
  for(let i=0;i<n;i++)noiseTex[i]=(rnd()+rnd()+rnd()-1.5)*2*0.0235; // ~N(0, 0.0235): fine paper grain (std ~5/214 like the old texture)
  // soft low-frequency mottling
  const gs=64,gw=Math.ceil(W/gs)+2,gh=Math.ceil(H/gs)+2,g=new Float32Array(gw*gh);for(let i=0;i<g.length;i++)g[i]=(rnd()-.5)*0.0085*3.4;
  for(let y=0;y<H;y++){const gy=y/gs,y0=gy|0,fy=gy-y0;for(let x=0;x<W;x++){const gx=x/gs,x0=gx|0,fx=gx-x0;
    const a=g[y0*gw+x0],b=g[y0*gw+x0+1],c=g[(y0+1)*gw+x0],d=g[(y0+1)*gw+x0+1];noiseTex[y*W+x]+=a+(b-a)*fx+(c-a+(a-b-c+d)*fx)*fy}}
}
function rrect(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath()}
function buildStatic(){
  const c=cfg();
  const key=c.cBg+W+'x'+H; if(S.bgKey!==key){ if(!noiseTex||noiseTex.length!==W*H)makeNoise(); const [r,g,b]=hex2rgb(c.cBg);const id=sctx.createImageData(W,H),d=id.data;
    for(let i=0,p=0;i<W*H;i++,p+=4){const k=1+noiseTex[i];d[p]=Math.min(255,r*k+.5);d[p+1]=Math.min(255,g*k+.5);d[p+2]=Math.min(255,b*k+.5);d[p+3]=255}
    bgImage=id;S.bgKey=key}
  sctx.putImageData(bgImage,0,0);
  const IW=c.imgW,IH=c.imgH,IX=(W-IW)/2;
  sctx.save();rrect(sctx,IX,c.imgY,IW,IH,LAY.radius);
  if(S.img){ const iw=S.img.width,ih=S.img.height,k=Math.max(IW/iw,IH/ih)*c.zoom,vw=IW/k,vh=IH/k; // cover crop, never stretched
    sctx.clip();sctx.imageSmoothingQuality='high';sctx.drawImage(S.img,(iw-vw)*c.cropX,(ih-vh)*c.cropY,vw,vh,IX,c.imgY,IW,IH);
  } else { sctx.fillStyle='rgba(0,0,0,.08)';sctx.fill();sctx.fillStyle='rgba(0,0,0,.35)';sctx.font='36px system-ui';sctx.textAlign='center';sctx.fillText('choose an image',W/2,c.imgY+IH/2) }
  sctx.restore();
}
let bgImage=null;
function setFont(x,em,color,bold,ws){ x.font=em+'px '+FONT;x.direction='rtl';try{x.lang='ur'}catch(e){} x.textBaseline='alphabetic';
  x.fillStyle=color;x.strokeStyle=color;x.lineJoin='round';x.lineWidth=bold;try{x.wordSpacing=ws+'px'}catch(e){} }
function put(x,text,px,py){x.fillText(text,px,py);if(x.lineWidth>0)x.strokeText(text,px,py)}
// Coloured words: splitting the string would break Nastaleeq shaping, so the line is drawn whole and each painted run is
// cut out as (text up to the run's end) minus (text before the run), both right-aligned on the same edge, then tinted.
function textLayer(text,em,color,bold,ws,baseline,marks,align,boxW){
  lctx.clearRect(0,0,layerC.width,layerC.height);lctx.save();setFont(lctx,em,color,bold,ws);lctx.textAlign='center';
  const tw=lctx.measureText(text).width,cx=align==='left'?(W-boxW+tw)/2:align==='right'?(W+boxW-tw)/2:W/2; put(lctx,text,cx,baseline); // left/right = the image's edges
  if(marks){ const right=cx+tw/2,words=[...text.matchAll(/\S+/g)];
    for(let a=0;a<words.length;a++){ const col=marks[a]; if(!col)continue; let b=a; while(marks[b+1]===col&&b+1<words.length)b++;
      mctx.clearRect(0,0,maskC.width,maskC.height);mctx.save();setFont(mctx,em,col,bold,ws);mctx.textAlign='right';
      put(mctx,text.slice(0,words[b].index+words[b][0].length),right,baseline);
      if(a){mctx.globalCompositeOperation='destination-out';const pre=text.slice(0,words[a].index).trimEnd();put(mctx,pre,right,baseline);put(mctx,pre,right,baseline)}
      mctx.restore(); lctx.globalCompositeOperation='source-atop';lctx.drawImage(maskC,0,0);lctx.globalCompositeOperation='source-over'; a=b } }
  lctx.restore()
}
function drawTextAt(ctx,text,em,color,bold,ws,baseline,alpha,align,boxW){
  text=(text||'').trim(); if(!text||alpha<=0)return; const asc=Math.round(em*1.7),h=Math.ceil(em*3);
  if(layerC.width!==W||layerC.height<h){layerC.width=maskC.width=W;layerC.height=maskC.height=h}
  textLayer(text,em,color,bold,ws,asc,S.marks[text],align,boxW); ctx.globalAlpha=Math.min(1,alpha); ctx.drawImage(layerC,0,Math.round(baseline-asc)); ctx.globalAlpha=1
}
// heading sits above the image (a bigger one is lifted so it does not run into it), caption below it, credit at the bottom
function layout(c){return {headBase:c.imgY-165+LAY.asc*LAY.headEm-LAY.desc*LAY.headEm*Math.max(0,c.sHead-1)+c.yHead,
  capBase:c.imgY+c.imgH+23+LAY.asc*LAY.capEm*c.sCap+c.yCap,credBase:H-70-LAY.desc*LAY.credEm*c.sCred+c.yCred}}
const sentEnd=t=>/[\u06D4\u061F!?.]["'\u201D\u2019\u00BB)\s]*$/.test(t.trim());
function captionTimes(){ // worked out on the audio, returned in VIDEO time (after the start trim and removed pauses)
  const L=S.lines,dur=S.audio?S.audio.dur:0,segs=segments(),show=[],hide=[];
  for(let i=0;i<L.length;i++)show[i]=L[i].start-0.08;
  for(let i=0;i<L.length;i++){const nxt=i+1<L.length?show[i+1]:dur;
    let h=sentEnd(L[i].text)&&L[i].end!=null?Math.min(L[i].end+0.35,nxt):nxt; hide[i]=Math.max(h,show[i]+0.3)}
  return {show:show.map(v=>toVideo(v,segs)),hide:hide.map(v=>toVideo(v,segs))}
}
let CT=null;
function drawFrame(ctx,tV,opt){ // tV = video time in seconds
  opt=opt||{};const c=opt.cfg||cfg(),lay=layout(c),D=opt.D||videoDur();
  ctx.drawImage(staticC,0,0);
  let ha=1,ca=1;
  if(opt.fades){const hs=Math.max(0,0.4-c.trim),cs=Math.max(0,0.8-c.trim);
    ha=Math.max(0,Math.min(1,(tV-hs)/0.9,(D-1.2-tV)/0.9));ca=Math.max(0,Math.min(1,(tV-cs)/0.9,(D-1.2-tV)/0.9))*c.oCred}
  else ca=c.oCred;
  drawTextAt(ctx,c.heading,LAY.headEm*c.sHead,c.cHead,LAY.headBold*c.sHead,LAY.headWS*c.sHead,lay.headBase,ha,c.aHead,c.imgW);
  drawTextAt(ctx,c.credit,LAY.credEm*c.sCred,c.cCred,0,LAY.credWS*c.sCred,lay.credBase,ca,c.aCred,c.imgW);
  const cap=(t,a,dy)=>drawTextAt(ctx,t,LAY.capEm*c.sCap,c.cInk,LAY.capBold*c.sCap,LAY.capWS*c.sCap,lay.capBase+(dy||0),a,c.aCap,c.imgW);
  if(!opt.fades&&S.lines.some(l=>l.start==null)){ if(S.lines[S.sel])cap(S.lines[S.sel].text,1) } // not timed yet: preview the selected line
  else { const ct=CT||captionTimes();
    for(let i=0;i<S.lines.length;i++){ if(tV>=ct.show[i]&&tV<ct.hide[i]){
      const ease=v=>{v=Math.max(0,Math.min(1,v));return v*v*(3-2*v)},still=opt.still||c.anim==='none';
      const i0=still?1:ease((tV-ct.show[i])/LAY.fadeIn),o=still?1:ease((ct.hide[i]-tV)/LAY.fadeOut);
      cap(S.lines[i].text,i0*o,c.anim==='rise'&&!still?(1-i0)*LAY.rise:0); break } } }
  if(opt.fades){const fb=Math.max(0,1-tV/1.0,(tV-(D-1.2))/1.2); if(fb>0){ctx.fillStyle='rgba(0,0,0,'+Math.min(1,fb)+')';ctx.fillRect(0,0,W,H)}}
}
const videoDur=()=>window.__D||(S.audio?Math.max(1,segments().reduce((n,[a,b])=>n+b-a,0)):10); // (window.__D = test hook for short exports)

// ---------- removing long pauses ----------
const cutting=()=>$('cutOn').value==='on';
const shown=c=>c.manual||cutting(); // your own cuts always apply; detected pauses only when 'Remove' is on
function segments(){ // the parts of the audio that stay in the video, as [from,to] in audio seconds
  const dur=S.audio?S.audio.dur:0,out=[];let t=cfg().trim;
  if(cutting()&&S.onset!=null)t=Math.min(t,Math.max(0,S.onset-num('keepIn',1))); // the start trim never eats into the safe intro
  for(const c of [...S.cuts].sort((a,b)=>a.s-b.s)){ if(!c.on||!shown(c)||c.e<=t)continue; if(c.s>t)out.push([t,Math.min(c.s,dur)]); t=c.e }
  if(t<dur)out.push([t,dur]); return out }
function toVideo(tA,segs){ let v=0; for(const [a,b] of segs){ if(tA<a)return v; if(tA<=b)return v+tA-a; v+=b-a } return v }
function findPauses(){ // quiet stretches longer than the limit, keeping a little breathing room on both sides
  S.cuts=S.cuts.filter(c=>c.manual); S.onset=null; if(!S.x16)return;
  const min=Math.max(0.2,num('minPause',0.8)),pad=Math.max(0,num('keepPause',0.35))/2,x=S.x16,N=160,n=Math.floor(x.length/N),db=new Float32Array(n);
  for(let f=0;f<n;f++){let e=0;for(let i=f*N;i<f*N+N;i++)e+=x[i]*x[i];db[f]=10*Math.log10(e/N+1e-10)}
  const so=Float32Array.from(db).sort(),loud=so[Math.floor(n*0.95)],thr=Math.min(loud-25,Math.max(so[Math.floor(n*0.1)]+8,loud-38));
  const runs=[];for(let f=0;f<n;f++){ if(db[f]>=thr)continue; let g=f;while(g<n&&db[g]<thr)g++;
    const last=runs[runs.length-1]; if(last&&f-last[1]<8)last[1]=g; else runs.push([f,g]); f=g } // clicks under 80 ms do not split a pause
  const sec=f=>f*N/16000,dur=S.audio.dur,add=(s,e)=>{if(e-s>0.1)S.cuts.push({s,e,on:true})};
  S.onset=0;
  for(const [a,b] of runs){
    const head=a<8,tail=n-b<8; if(head&&tail)continue; // (a silent file: nothing to do)
    if(head){S.onset=sec(b);add(0,sec(b)-Math.max(0,num('keepIn',1)))}          // intro: keep a moment before the first sound
    else if(tail)add(sec(a)+Math.max(0,num('keepOut',1.5)),dur);                  // outro: keep a moment after the last one
    else if(sec(b-a)>=min&&sec(b-a)>2*pad+0.05)add(sec(a)+pad,sec(b)-pad) }
}
function pauseInfo(){
  const el=$('pauseInfo'),list=$('cutList'); list.innerHTML='';
  if(!S.audio){el.textContent='Add a voiceover first.';return}
  S.cuts.filter(c=>c.manual).sort((a,b)=>a.s-b.s).forEach(c=>{const d=document.createElement('div');d.className='colrow';
    const s=document.createElement('small');s.textContent='Your cut '+c.s.toFixed(1)+' \u2013 '+c.e.toFixed(1)+' s'+(c.on?'':' (kept)');
    const b=document.createElement('button');b.textContent='Remove';b.onclick=()=>{S.cuts=S.cuts.filter(x=>x!==c);cutsChanged()};d.append(s,b);list.appendChild(d)});
  const on=S.cuts.filter(c=>c.on&&shown(c)),now=segments().reduce((n,[a,b])=>n+b-a,0);
  el.textContent=on.length+' cut'+(on.length===1?'':'s')+' \u2014 video '+now.toFixed(1)+' s, '+(S.audio.dur-now).toFixed(1)+' s of the recording left out.' }

function measureLine(text){ const k=num('sCap',100)/100,x=lctx; x.save(); setFont(x,LAY.capEm*k,'#000',0,LAY.capWS*k); const m=x.measureText(text.trim()); const w=Math.max(m.width,(m.actualBoundingBoxLeft||0)+(m.actualBoundingBoxRight||0))+LAY.capBold*k; x.restore(); return w }

// ---------- redraw scheduling ----------
let needStatic=true,needFrame=true;
function invalidate(st){ if(st)needStatic=true; needFrame=true }
function loop(){
  if(!$('aud').paused){const t=$('aud').currentTime,c=S.cuts.find(c=>c.on&&shown(c)&&t>=c.s&&t<c.e-0.03);if(c)$('aud').currentTime=c.e} // skip removed pauses
  if(needStatic){ buildStatic(); needStatic=false; needFrame=true }
  const playing=!$('aud').paused;
  if(needFrame||playing){ CT=captionTimes(); const tA=S.audio?$('aud').currentTime:0; drawFrame(pctx,toVideo(tA,segments()),{still:!playing}); needFrame=false; drawWave(); $('tcur').textContent=tA.toFixed(3)+' s';
     if(playing){ const i=lineAt(tA); if(i>=0&&i!==S.sel&&$('aud').dataset.follow==='1'){ selectLine(i,false) } } }
  requestAnimationFrame(loop)
}
function lineAt(t){let r=-1;for(let i=0;i<S.lines.length;i++){if(S.lines[i].start<=t+0.02)r=i}return r}

// ---------- audio loading ----------
async function decodeFile(file){
  const ab=await file.arrayBuffer(); const octx=new OfflineAudioContext(2,1,48000);
  const buf=await octx.decodeAudioData(ab); return buf
}
async function toMono16k(buf){
  const n=Math.ceil(buf.duration*16000); const o=new OfflineAudioContext(1,n,16000); const s=o.createBufferSource(); s.buffer=buf; s.connect(o.destination); s.start();
  const r=await o.startRendering(); return r.getChannelData(0).slice()
}
async function loadAudio(file){
  $('audioName').textContent=file.name; status('Decoding audio...'); S.audio=null; S.emis=null; S.aligned=false; S.lines.forEach(l=>{l.start=null;l.end=null;l.manual=false;l.anch=false;l.conf=null;l.q=null});
  const buf=await decodeFile(file); S.buf=buf; S.x16=await toMono16k(buf);
  S.audio={name:file.name,size:file.size,dur:buf.duration,key:file.name+'|'+file.size+'|'+buf.length};
  const a=$('aud'); if(a.dataset.url)URL.revokeObjectURL(a.dataset.url); a.dataset.url=URL.createObjectURL(file); a.src=a.dataset.url;
  S.an=null; S.t0=0; S.t1=Math.min(8,buf.duration); S.cuts=[]; findPauses(); pauseInfo(); status('Audio ready: '+buf.duration.toFixed(2)+' s'); updateButtons(); invalidate(); renderAll();
}
async function loadImage(file){
  const bm=await createImageBitmap(file); S.img=bm; const c=cfg(); $('imgName').textContent=file.name; showPalettes();
  // box height: follow the chosen ratio; in 'free' keep it unless the whole image is shorter than the box
  if($('ratio').value==='free'){ const natural=Math.round(c.imgW*bm.height/bm.width); if(natural<c.imgH)$('imgH').value=natural } else applyRatio();
  invalidate(true); updateButtons()
}

// ---------- script / lines ----------
function parseScript(){
  const raw=$('script').value.split(/\r?\n/).map(s=>s.replace(/[\uFEFF\u200E\u200F\u202A-\u202E]/g,'').trim()).filter(s=>s.length);
  return raw
}
function syncLinesFromScript(){
  const texts=parseScript(),old=S.lines;
  const used=new Set(); // carry over already-timed lines by text (keeps hand nudges when lines are inserted/removed/reordered)
  S.lines=texts.map((t,i)=>{let o=old[i]&&old[i].text===t&&!used.has(old[i])?old[i]:old.find(x=>x.text===t&&!used.has(x)); if(o){used.add(o);return o} return {text:t,start:null,end:null,manual:false,anch:false,conf:null,q:null,weak:false,flags:[]}});
  measureAll(); S.sel=Math.min(S.sel,Math.max(0,S.lines.length-1));
}
function measureAll(){
  S.lines.forEach(l=>{l.width=S.fontOK?measureLine(l.text):0});
  const over=S.lines.filter(l=>l.width>maxLineW()).length; $('lncount').textContent=S.lines.length+' lines'+(over?' - '+over+' too wide!':''); $('lncount').style.color=over?'var(--bad)':'';
}
function lineStatus(i){
  const l=S.lines[i],r=[];let lvl=0;
  if(l.width>maxLineW()){r.push('Too wide: '+Math.round(l.width)+' px (max '+maxLineW()+'). Make the caption size smaller or cut this line into two yourself - nothing is re-cut automatically.');lvl=2}
  if(l.start==null)return {lvl:Math.max(lvl,3),badge:lvl?'too wide':'not timed',cls:lvl?'bad':'na',msgs:r.concat(['Not timed yet - press Auto-time captions.'])};
  if(/[0-9\u0660-\u0669\u06F0-\u06F9]/.test(l.text)){r.push('Contains digits - the aligner cannot hear numbers reliably (write them as words if possible). Check by ear.');lvl=Math.max(lvl,1)}
  if(S.aligned&&!l.manual){
    if(l.q!=null&&l.q<-2.2){r.push('Audio may not match this text here (match score '+l.q.toFixed(1)+').');lvl=2}
    if(l.conf!=null&&l.conf<0.5){r.push('Alignment is uncertain ('+Math.round(l.conf*100)+'%).');lvl=Math.max(lvl,2)}
    else if(l.conf!=null&&l.conf<0.85){r.push('Alignment is a bit uncertain ('+Math.round(l.conf*100)+'%).');lvl=Math.max(lvl,1)}
    if(!l.anch&&l.weak){r.push('Starts with a vowel/\u06C1 in the middle of speech - boundary can be off by 0.1-0.25 s. Check by ear.');lvl=Math.max(lvl,1)}
    if(i>0&&S.lines[i-1].start!=null&&l.start-S.lines[i-1].start<0.35){r.push('Very close to the previous line ('+(l.start-S.lines[i-1].start).toFixed(2)+' s).');lvl=Math.max(lvl,1)}
  }
  if(l.manual) return {lvl:Math.max(lvl,0),badge:lvl>=2?'check':'manual',cls:lvl>=2?'bad':'ok',msgs:r.concat(['Set by hand.'])};
  const badge=lvl>=2?'WARN':lvl===1?'check':(l.anch?'pause \u2713':'ok');
  const cls=lvl>=2?'bad':lvl===1?'chk':'ok';
  return {lvl,badge,cls,msgs:r.length?r:[l.anch?'Starts right after a pause (onset measured from the audio).':'Mid-speech boundary (no pause) - normally within ~0.05 s.']}
}
function renderLines(){
  const box=$('lines'); box.innerHTML=S.lines.length?'':'<div class="empty">Add your files, then paste the script in the Script tab. Captions appear here.</div>';
  S.lines.forEach((l,i)=>{ const st=lineStatus(i); const d=document.createElement('div'); d.className='ln'+(i===S.sel?' sel':'')+(l.manual?' man':''); d.dataset.i=i;
    d.innerHTML='<div class="n">'+(i+1)+'</div><div class="tm"><button data-a="m" title="-10 ms (Shift -50)">-</button><input value="'+(l.start==null?'':fmt(l.start))+'" data-a="t"><button data-a="p" title="+10 ms (Shift +50)">+</button></div><div class="bd '+st.cls+'">'+st.badge+'</div><div class="tx"></div>';
    const tx=d.querySelector('.tx'); tx.textContent=l.text; const sm=document.createElement('small'); sm.textContent=st.msgs.join(' '); sm.className='l'+Math.min(2,st.lvl); tx.appendChild(sm);
    box.appendChild(d)});
  summary();
}
function summary(){
  const e=$('summary'); const L=S.lines; if(!L.length||L.every(l=>l.start==null&&!(l.width>maxLineW()))){e.className='';return}
  let bad=0,chk=0,over=0,nt=0;L.forEach((l,i)=>{const s=lineStatus(i);if(l.width>maxLineW())over++;if(l.start==null)nt++;else if(s.lvl>=2)bad++;else if(s.lvl===1)chk++});
  const ok=L.length-bad-chk-nt;
  e.className=(bad||over||nt)?'bad':chk?'chk':'ok';
  e.innerHTML='<b>'+ok+' of '+L.length+' lines look solid</b>'+(chk?(' &middot; <b>'+chk+'</b> to check by ear'):'')+(bad?(' &middot; <b>'+bad+'</b> need attention'):'')+(nt?(' &middot; <b>'+nt+'</b> not timed yet'):'')+(over?(' &middot; <b>'+over+' too wide</b> (smaller caption size, or cut them yourself - nothing is re-cut automatically)'):'')+'.';
}
function renderAll(){ renderLines(); renderPaint(); invalidate() }
// ---------- colour words ----------
function renderPaint(){
  const box=$('paint');box.innerHTML='';
  [['Title',$('heading').value],['Caption (selected line)',S.lines[S.sel]?S.lines[S.sel].text:''],['Footer name',$('credit').value]].forEach(([name,t])=>{
    t=t.trim(); if(!t)return; const lb=document.createElement('label');lb.textContent=name; const d=document.createElement('div');d.className='words';
    (t.match(/\S+/g)||[]).forEach((w,i)=>{const b=document.createElement('button');b.textContent=w;const col=(S.marks[t]||{})[i];if(col){b.style.color=col;b.style.borderColor=col}
      b.onclick=()=>{const m=S.marks[t]||(S.marks[t]={});if(m[i]===$('cPaint').value)delete m[i];else m[i]=$('cPaint').value;if(!Object.keys(m).length)delete S.marks[t];save();renderPaint();invalidate()};d.appendChild(b)});
    box.append(lb,d)});
}
function selectLine(i,seek){
  if(i<0||i>=S.lines.length)return; S.sel=i; renderPaint(); document.querySelectorAll('.ln').forEach(e=>e.classList.toggle('sel',+e.dataset.i===i));
  const el=document.querySelector('.ln[data-i="'+i+'"]'); if(el){const r=el.getBoundingClientRect(); if(r.top<0||r.bottom>innerHeight)el.scrollIntoView({block:'nearest'})}
  const l=S.lines[i]; if(l.start!=null){ if(l.start<S.t0+0.3||l.start>S.t1-0.3){const w=S.t1-S.t0;S.t0=Math.max(0,l.start-w/2);S.t1=S.t0+w}
    if(seek&&S.audio){$('aud').currentTime=Math.max(0,l.start+0.02)} }
  invalidate()
}
function setStart(i,t,manual){
  const l=S.lines[i]; t=Math.max(0,Math.min(S.audio?S.audio.dur:1e9,t)); l.start=Math.round(t*1000)/1000; if(manual){l.manual=true}
  const row=document.querySelector('.ln[data-i="'+i+'"]'); if(row){const inp=row.querySelector('input');inp.value=fmt(l.start);row.classList.toggle('man',!!l.manual);const st=lineStatus(i);const bd=row.querySelector('.bd');bd.className='bd '+st.cls;bd.textContent=st.badge;const sm=row.querySelector('small');if(sm)sm.textContent=st.msgs.join(' ')}
  summary(); invalidate()
}
$('lines').addEventListener('click',e=>{ const row=e.target.closest('.ln'); if(!row)return; const i=+row.dataset.i; const a=e.target.dataset.a;
  if(a==='m'||a==='p'){ if(S.lines[i].start!=null) setStart(i,S.lines[i].start+(a==='m'?-1:1)*(e.shiftKey?0.05:0.01),true); selectLine(i,true); $('aud').currentTime=Math.max(0,S.lines[i].start-0.25); return }
  if(e.target.tagName!=='INPUT') selectLine(i,true) });
$('lines').addEventListener('change',e=>{ if(e.target.dataset.a==='t'){const row=e.target.closest('.ln');const v=parseFloat(e.target.value);if(!isNaN(v))setStart(+row.dataset.i,v,true)} });
$('lines').addEventListener('focusin',e=>{const row=e.target.closest('.ln');if(row&&+row.dataset.i!==S.sel)selectLine(+row.dataset.i,false)});

// ---------- waveform / timeline ----------
const wave=$('wave'),wctx=wave.getContext('2d');
function drawWave(){
  if(wave.clientWidth&&wave.width!==wave.clientWidth)wave.width=wave.clientWidth;
  const w=wave.width,h=wave.height;wctx.clearRect(0,0,w,h); wctx.fillStyle='#12101a';wctx.fillRect(0,0,w,h);
  if(!S.x16){wctx.fillStyle='#9a95b0';wctx.font='14px system-ui';wctx.fillText('Add a voiceover to see the waveform',14,h/2);return}
  const t0=S.t0,t1=S.t1,span=t1-t0,sr=16000,x=S.x16,mid=h/2+6,amp=(h-30)/2;
  const X=t=>(t-t0)/span*w;
  if(S.an){wctx.fillStyle='#1f1b2c';for(const p of S.an.pauses){if(p.e<t0||p.s>t1)continue;wctx.fillRect(X(Math.max(p.s,t0)),0,X(Math.min(p.e,t1))-X(Math.max(p.s,t0)),h)}}
  for(const c of S.cuts){ if(!shown(c)||c.e<t0||c.s>t1)continue; const l=X(c.s),r=X(c.e);
    if(c.on){wctx.fillStyle='rgba(248,113,113,.28)';wctx.fillRect(l,0,r-l,h);wctx.fillStyle='#f87171';wctx.fillRect(l,0,2,h);wctx.fillRect(r-2,0,2,h);if(r-l>34){wctx.font='11px system-ui';wctx.fillText('cut '+(c.e-c.s).toFixed(1)+'s',l+4,28)}}
    else{wctx.strokeStyle='#9a95b0';wctx.setLineDash([4,4]);wctx.strokeRect(l,16,r-l,h-30);wctx.setLineDash([])} }
  wctx.fillStyle='#7d6fb0';const spp=span*sr/w;
  for(let px=0;px<w;px++){const a=Math.floor((t0+px/w*span)*sr),b=Math.min(x.length,Math.max(a+1,Math.floor(a+spp)));let mn=0,mx=0;for(let k=a;k<b;k+=Math.max(1,(spp/8)|0)){const v=x[k];if(v<mn)mn=v;if(v>mx)mx=v}
    wctx.fillRect(px,mid-mx*amp,1,Math.max(1,(mx-mn)*amp))}
  // ticks
  wctx.fillStyle='#9a95b0';wctx.font='11px system-ui';const step=span>20?5:span>8?2:span>3?1:0.5;
  for(let t=Math.ceil(t0/step)*step;t<t1;t+=step){const px=X(t);wctx.fillRect(px,h-12,1,12);wctx.fillText(t.toFixed(step<1?1:0)+'s',px+3,h-2)}
  // markers
  S.lines.forEach((l,i)=>{ if(l.start==null||l.start<t0-0.01||l.start>t1+0.01)return; const px=X(l.start),st=lineStatus(i);
    wctx.strokeStyle=st.lvl>=2?'#cf3a3a':st.lvl===1?'#d98a0b':'#2e9e5b';wctx.lineWidth=i===S.sel?3:1.5;wctx.beginPath();wctx.moveTo(px,14);wctx.lineTo(px,h-12);wctx.stroke();
    wctx.fillStyle=wctx.strokeStyle;wctx.fillRect(px,0,18+(i>=9?6:0),14);wctx.fillStyle='#fff';wctx.font='bold 11px system-ui';wctx.fillText(String(i+1),px+3,11)});
  const ph=$('aud').currentTime; if(ph>=t0&&ph<=t1){wctx.strokeStyle='#fff';wctx.lineWidth=1;wctx.beginPath();wctx.moveTo(X(ph),0);wctx.lineTo(X(ph),h);wctx.stroke()}
  // follow playhead
  if(!$('aud').paused&&(ph>t1-0.4||ph<t0)){const w2=t1-t0;S.t0=Math.max(0,ph-0.5);S.t1=S.t0+w2}
}
function wavePos(e){const r=wave.getBoundingClientRect();return {px:(e.clientX-r.left)*wave.width/r.width,t:S.t0+(e.clientX-r.left)/r.width*(S.t1-S.t0)}}
function cutsChanged(){ pauseInfo(); invalidate() }
function setCutTool(v){ S.cutTool=v; $('btnCut').classList.toggle('pri',v); $('btnCut').textContent=v?'Drag on the timeline\u2026':'\u2702 Cut a part' }
$('btnCut').onclick=()=>setCutTool(!S.cutTool);
wave.addEventListener('pointerdown',e=>{ if(!S.x16)return; const p=wavePos(e),span=S.t1-S.t0,px=t=>(t-S.t0)/span*wave.width,y=e.clientY-wave.getBoundingClientRect().top;
  let best=-1,bd=9e9; S.lines.forEach((l,i)=>{if(l.start==null)return;const d=Math.abs(px(l.start)-p.px);if(d<bd){bd=d;best=i}});
  const marker=best>=0&&bd<=9; let edge=null;
  for(const c of S.cuts)if(shown(c))for(const k of ['s','e'])if(c.on&&Math.abs(px(c[k])-p.px)<=7)edge={c,k};
  const tol=4*span/wave.width,hit=S.cuts.find(c=>shown(c)&&p.t>=c.s-tol&&p.t<=c.e+tol);
  if(S.cutTool||e.shiftKey){const c={s:p.t,e:p.t,on:true,manual:true};setCutTool(false);S.cuts.push(c);S.drag={c,from:p.t}}
  else if(marker&&(y<18||!hit)){S.drag={i:best};selectLine(best,false)}
  else if(edge)S.drag={...edge,x0:p.px};
  else { if(hit){hit.on=!hit.on;cutsChanged()} $('aud').currentTime=Math.max(0,p.t);invalidate();return }
  wave.setPointerCapture(e.pointerId) });
wave.addEventListener('pointermove',e=>{ const g=S.drag; if(!g)return; if(g.x0!=null){ if(Math.abs(wavePos(e).px-g.x0)<3)return; g.x0=null } const t=Math.max(0,Math.min(S.audio.dur,wavePos(e).t));
  if(g.c){ if(g.from!=null){g.c.s=Math.min(g.from,t);g.c.e=Math.max(g.from,t)} else if(g.k==='s')g.c.s=Math.min(t,g.c.e-0.05); else g.c.e=Math.max(t,g.c.s+0.05); cutsChanged() }
  else setStart(g.i,t,true) });
wave.addEventListener('pointerup',()=>{ const g=S.drag; S.drag=null; if(!g)return; if(g.c){ if(g.x0!=null)g.c.on=false; // a click that did not drag = keep this pause
    S.cuts=S.cuts.filter(c=>c.e-c.s>=0.05);cutsChanged()} else {$('aud').currentTime=Math.max(0,S.lines[g.i].start-0.3);invalidate()} });
$('btnFit').onclick=()=>{ if(!S.audio)return; S.t0=0;S.t1=S.audio.dur;invalidate() };
// drag the preview with the mouse to move title + image + captions up or down
prev.addEventListener('pointerdown',e=>{ if(e.pointerType!=='mouse')return; const r=prev.getBoundingClientRect(),k=Math.min(r.width/W,r.height/H),y0=e.clientY,v0=num('yAll',0);
  prev.setPointerCapture(e.pointerId);
  prev.onpointermove=m=>{$('yAll').value=Math.round(v0+(m.clientY-y0)/k);$('yAll').dispatchEvent(new Event('input'))};
  prev.onpointerup=prev.onpointercancel=()=>{prev.onpointermove=null} });
wave.addEventListener('wheel',e=>{ if(!S.x16)return; e.preventDefault(); const p=wavePos(e); const span=S.t1-S.t0;
  if(e.shiftKey){const d=(e.deltaY>0?1:-1)*span*0.2;S.t0=Math.max(0,S.t0+d);S.t1=S.t0+span}
  else{const f=e.deltaY>0?1.25:0.8;const ns=Math.max(0.6,Math.min(S.audio.dur,span*f));const a=(p.t-S.t0)/span;S.t0=Math.max(0,p.t-a*ns);S.t1=Math.min(S.audio.dur,S.t0+ns);S.t0=Math.max(0,S.t1-ns)}
  invalidate() },{passive:false});
function snapOnset(i){ const l=S.lines[i]; if(!S.an||l.start==null)return; let best=null,bd=0.3;
  for(const p of S.an.pauses){const d=Math.abs(p.e-l.start);if(d<bd){bd=d;best=p.e}}
  if(best!==null){setStart(i,best,true)} else status('No sound onset within 0.3 s of this line start.') }
document.addEventListener('keydown',e=>{
  if(e.target&&['TEXTAREA','SELECT'].includes(e.target.tagName))return;
  if(e.target&&e.target.tagName==='INPUT'&&e.target.dataset.a!=='t'&&e.target.type!=='file')return;
  if(e.target&&e.target.tagName==='INPUT'&&e.target.dataset.a==='t'&&(e.key==='ArrowLeft'||e.key==='ArrowRight'))return;
  const l=S.lines[S.sel];
  if(e.key==='ArrowLeft'||e.key==='ArrowRight'){ if(!l||l.start==null)return; e.preventDefault(); const st=e.altKey?0.001:e.shiftKey?0.05:0.01; setStart(S.sel,l.start+(e.key==='ArrowLeft'?-st:st),true); $('aud').currentTime=Math.max(0,l.start-0.02);invalidate() }
  else if(e.key==='ArrowUp'){e.preventDefault();selectLine(Math.max(0,S.sel-1),true)}
  else if(e.key==='ArrowDown'){e.preventDefault();selectLine(Math.min(S.lines.length-1,S.sel+1),true)}
  else if(e.key===' '){e.preventDefault();togglePlay()}
  else if(e.key==='p'||e.key==='P'){ if(l&&l.start!=null){$('aud').currentTime=Math.max(0,l.start-0.4);$('aud').dataset.follow='0';$('aud').play()} }
  else if(e.key==='o'||e.key==='O'){snapOnset(S.sel)}
});
function togglePlay(){const a=$('aud');if(!S.audio)return;if(a.paused){a.dataset.follow='1';a.play()}else a.pause();$('btnPlay').textContent=a.paused?'\u25B6 Play':'\u275A\u275A Pause'}
$('btnPlay').onclick=()=>{togglePlay()};
$('btnPlaySel').onclick=()=>{const l=S.lines[S.sel];if(!l||l.start==null)return;const a=$('aud');a.currentTime=Math.max(0,l.start-0.4);a.dataset.follow='0';a.play();$('btnPlay').textContent='\u275A\u275A Pause'};
$('aud').addEventListener('pause',()=>{$('btnPlay').textContent='\u25B6 Play';invalidate()});
$('aud').addEventListener('play',()=>{$('btnPlay').textContent='\u275A\u275A Pause'});
$('aud').addEventListener('seeked',()=>invalidate());
$('aud').addEventListener('timeupdate',()=>{ if($('aud').dataset.follow==='0'){const l=S.lines[S.sel],nx=S.lines[S.sel+1];const stop=(nx&&nx.start!=null?nx.start:(l&&l.end!=null?l.end+0.4:1e9));if(!$('aud').paused&&$('aud').currentTime>stop+0.3)$('aud').pause()}});

// ---------- inference (CavaAlign CTC acoustic model through onnxruntime-web, in parallel workers) ----------
const WORKER_SRC=`
let ort=null,sess=null;
self.onmessage=async(e)=>{const m=e.data;
 try{
  if(m.t==='init'){
    ort=await import(m.ortUrl); ort.env.wasm.numThreads=1; ort.env.wasm.proxy=false; ort.env.wasm.wasmBinary=m.wasm; ort.env.wasm.wasmPaths={mjs:m.glueUrl};
    sess=await ort.InferenceSession.create(m.model,{executionProviders:['wasm'],graphOptimizationLevel:'all',enableCpuMemArena:false,enableMemPattern:false});
    postMessage({t:'ready'});
  } else if(m.t==='run'){
    const out=await sess.run({waveform:new ort.Tensor('float32',m.audio,[1,m.audio.length]),lengths:new ort.Tensor('int64',BigInt64Array.from([BigInt(m.audio.length)]),[1])});
    const lp=out.log_probs.data,n=Number(out.out_lengths.data[0]),f0=m.skip,f1=Math.min(n,m.skip+m.keep),V=29;
    const res=new Float32Array((f1-f0)*V);res.set(lp.subarray(f0*V,f1*V)); postMessage({t:'done',id:m.id,lp:res},[res.buffer]);
  }
 }catch(err){postMessage({t:'error',id:m.id,msg:String(err&&err.stack||err)})}
};`;
function u8b64(u8){let s='';for(let i=0;i<u8.length;i+=0x8000)s+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));return btoa(s)}
async function makeWorkers(n,onStatus){
  // NOTE: on file:// a worker cannot import() blob: URLs (origin is null) but data: URLs work -> ORT's two small JS files go in as data: URLs
  const [ortU,glueU,wasm,model]=await Promise.all([asset('ort'),asset('glue'),asset('wasm'),asset('model')]);
  const ortUrl='data:text/javascript;base64,'+u8b64(ortU),glueUrl='data:text/javascript;base64,'+u8b64(glueU);
  const url=URL.createObjectURL(new Blob([WORKER_SRC],{type:'text/javascript'})); const ws=[];
  await Promise.all(Array.from({length:n},(_,k)=>new Promise((res,rej)=>{
    const w=new Worker(url); w.onerror=e=>rej(new Error('worker failed: '+(e.message||'')));
    w.onmessage=ev=>{ if(ev.data.t==='ready'){w.onmessage=null;res()} else if(ev.data.t==='error')rej(new Error(ev.data.msg)) };
    ws.push(w); w.postMessage({t:'init',ortUrl,glueUrl,wasm:wasm.slice(),model:model.slice()}); })));
  delete assetCache.model; delete assetCache.wasm; // the workers own their copies now
  return ws;
}
async function inferEmissions(x,onProg){
  const CH=32*320,WIN=10,CTX=5,V=29; const jobs=[];
  for(let pos=0,id=0;pos<x.length;pos+=WIN*CH,id++){const st=Math.max(0,pos-CTX*CH);jobs.push({id,st,end:Math.min(x.length,pos+WIN*CH+80),skip:(pos-st)/320,keep:WIN*32})}
  const nW=Math.max(1,Math.min((navigator.hardwareConcurrency||4)>=16?3:2,Math.floor((navigator.hardwareConcurrency||4)/2),jobs.length) /* each worker holds its own copy of the model (~0.4 GB RAM): 2 keeps a normal laptop safe */);
  onProg(0,'Starting the speech model ('+nW+' workers)...');
  const t0=performance.now(); const workers=await makeWorkers(nW);
  onProg(0.03,'Model loaded in '+((performance.now()-t0)/1000).toFixed(1)+' s - listening to the audio...');
  const results=new Array(jobs.length);let next=0,done=0;
  await Promise.all(workers.map(w=>new Promise((res,rej)=>{
    const feed=()=>{ if(next>=jobs.length){res();return} const j=jobs[next++]; w.onmessage=ev=>{ if(ev.data.t==='error'){rej(new Error(ev.data.msg));return} results[ev.data.id]=ev.data.lp; done++; onProg(0.03+0.97*done/jobs.length,'Listening... '+done+'/'+jobs.length); feed() };
      const seg=x.slice(j.st,j.end); w.postMessage({t:'run',id:j.id,audio:seg,skip:j.skip,keep:j.keep},[seg.buffer]) };
    feed() })));
  workers.forEach(w=>w.terminate());
  let T=0;results.forEach(r=>T+=r.length/V);const lp=new Float32Array(T*V);let o=0;results.forEach(r=>{lp.set(r,o);o+=r.length});
  return {lp,T}
}

// ---------- auto-time ----------
async function doAlign(){
  if(!S.audio){status('Load the voiceover first.','bad');return}
  syncLinesFromScript(); if(!S.lines.length){status('Paste the script first (one caption per line).','bad');return}
  const btn=$('btnAlign');btn.disabled=true;$('bar').style.display='block';
  const prog=(f,m)=>{$('barf').style.width=Math.round(f*100)+'%';status(m)};
  try{
    if(!S.emis||S.emis.key!==S.audio.key){ const t0=performance.now(); const r=await inferEmissions(S.x16,prog); S.emis={key:S.audio.key,lp:r.lp,T:r.T}; console.log('inference ms',Math.round(performance.now()-t0)) }
    prog(1,'Aligning the script to the audio...'); await new Promise(r=>setTimeout(r,20));
    const t1=performance.now(); const R=CapCore.align(S.x16,S.emis.lp,S.emis.T,S.lines.map(l=>l.text)); console.log('align ms',Math.round(performance.now()-t1));
    S.an=R.an; S.R=R;
    S.lines.forEach((l,i)=>{ if(!l.manual){l.start=Math.round(R.start[i]*1000)/1000} l.end=R.end[i]; l.anch=R.anch[i]; l.conf=R.conf?R.conf[i]:null; l.q=R.q[i]; l.weak=R.weak[i]; l.width=measureLine(l.text) });
    S.aligned=true; renderAll(); selectLine(0,true); updateButtons();
    status('Done. '+S.lines.length+' lines timed. Check the orange/red ones, nudge if needed.','ok');
  }catch(e){console.error(e);status('Alignment failed: '+(e.message||e),'bad')}
  btn.disabled=false;setTimeout(()=>{$('bar').style.display='none'},1500)
}
$('btnAlign').onclick=doAlign;

// ---------- export (WebCodecs H.264 + AAC, muxed with Mediabunny) ----------
async function doExport(){
  const btn=$('btnExport'),pb=$('bar2'),pf=$('barf2'),st=$('status2'),left=$('left');
  const L=S.lines; if(!S.audio||L.some(l=>l.start==null)){st.textContent='Time all captions first.';return}
  btn.disabled=true;left.inert=$('right').inert=true;pb.style.display='block';pf.style.width='0'; // no setting changes mid-export
  st.textContent='Preparing encoder...';
  const t0=performance.now();
  try{
    const mbSrc=await assetText('mb'); const mbUrl=URL.createObjectURL(new Blob([mbSrc],{type:'text/javascript'})); const MB=await import(mbUrl);
    let aacNote='native AAC encoder';
    if(!(await MB.canEncodeAudio('aac'))){
      const aacSrc=(await assetText('aac')).replace(/from\s*["']mediabunny["']/g,'from "'+mbUrl+'"'); const aacUrl=URL.createObjectURL(new Blob([aacSrc],{type:'text/javascript'}));
      const AAC=await import(aacUrl); AAC.registerAacEncoder(); aacNote='built-in WASM AAC encoder (this browser has no native AAC encoder)';
    }
    const c=cfg(),D=videoDur(),N=Math.round(D*FPS); CT=captionTimes(); buildStatic();
    const canvas=new OffscreenCanvas(W,H),ctx=canvas.getContext('2d');
    const out=new MB.Output({format:new MB.Mp4OutputFormat({fastStart:'in-memory'}),target:new MB.BufferTarget()});
    const vs=new MB.CanvasSource(canvas,Object.assign({codec:'avc',bitrate:parseInt($('vq').value)||3e6,keyFrameInterval:2},window.__vopts||{}));
    out.addVideoTrack(vs,{frameRate:FPS});
    // audio: trim + fade-out 1 s
    const ab=S.buf,sr=ab.sampleRate,len=Math.round(D*sr),segs=segments(),ramp=Math.round(0.008*sr);
    const ob=new AudioBuffer({length:len,numberOfChannels:Math.min(2,ab.numberOfChannels),sampleRate:sr});
    for(let ch=0;ch<ob.numberOfChannels;ch++){const src=ab.getChannelData(ch),dst=ob.getChannelData(ch);let o=0;
      segs.forEach(([a,b],k)=>{const s0=Math.round(a*sr),m=Math.min(Math.round(b*sr)-s0,len-o,src.length-s0);
        for(let i=0;i<m;i++){let g=1;if(k>0&&i<ramp)g=i/ramp;if(k<segs.length-1&&m-i<ramp)g=Math.min(g,(m-i)/ramp);dst[o+i]=src[s0+i]*g} o+=Math.max(0,m)});
      const f=Math.round(1.0*sr);for(let i=0;i<f&&i<len;i++){dst[len-1-i]*=i/f}}
    const as=new MB.AudioBufferSource({codec:'aac',bitrate:192000}); out.addAudioTrack(as);
    await out.start(); await as.add(ob); as.close();
    st.textContent='Encoding video frames ('+aacNote+')...';
    for(let f=0;f<N;f++){ const tV=f/FPS; drawFrame(ctx,tV,{fades:true,cfg:c,D}); await vs.add(tV,1/FPS,f%(FPS*2)===0?{keyFrame:true}:undefined);
      if(f%10===0){pf.style.width=(100*f/N).toFixed(1)+'%';st.textContent='Encoding frame '+f+' / '+N+' ('+aacNote+')';await new Promise(r=>setTimeout(r,0))} }
    vs.close(); pf.style.width='100%'; st.textContent='Finishing file...'; await out.finalize();
    const blob=new Blob([out.target.buffer],{type:'video/mp4'}); const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download='captions_video.mp4';a.className='dl';a.textContent='Download captions_video.mp4 ('+(blob.size/1048576).toFixed(1)+' MB)';
    st.textContent='Done in '+((performance.now()-t0)/1000).toFixed(0)+' s. ';st.appendChild(a);a.click();
    window.__lastExport={size:blob.size,ms:Math.round(performance.now()-t0)};
  }catch(e){console.error(e);st.textContent='Export failed: '+(e&&e.message||e);window.__lastExport={error:String(e&&e.stack||e)}}
  btn.disabled=false;left.inert=$('right').inert=false;
}
$('btnExport').onclick=doExport;
function updateButtons(){ $('btnExport').disabled=!(S.audio&&S.lines.length&&S.lines.every(l=>l.start!=null)) }

// ---------- inputs ----------
$('audioFile').onchange=async e=>{const f=e.target.files[0];if(f){try{await loadAudio(f)}catch(err){status('Could not decode this audio file: '+err.message,'bad')}}};
$('imgFile').onchange=async e=>{const f=e.target.files[0];if(f){try{await loadImage(f)}catch(err){status('Could not open this image: '+err.message,'bad')}}};
const SAVED=['format','ratio','imgW','imgH','imgY','zoom','cropX','cropY','sHead','sCap','sCred','yHead','yCap','yCred','aHead','aCap','aCred','oCred','yAll','capAnim','cutOn','minPause','keepPause','keepIn','keepOut','cBg','cHead','cInk','cCred','cPaint','heading','credit','trim','vq'];
const STORE='captionStudio';
function save(){ try{localStorage.setItem(STORE,JSON.stringify({v:Object.fromEntries(SAVED.map(i=>[i,$(i).value])),marks:S.marks}))}catch(e){} }
function restore(){ try{const d=JSON.parse(localStorage.getItem(STORE));if(!d)return;SAVED.forEach(i=>{if(d.v[i]!=null)$(i).value=d.v[i]});S.marks=d.marks||{}}catch(e){} }
function showValues(){ syncSegs(); document.querySelectorAll('output[for]').forEach(o=>{const i=$(o.htmlFor);o.textContent=i.value+(i.dataset.unit||'')}) }
function applyRatio(){ const r=$('ratio').value; if(r==='free')return; let k; if(r==='orig'){if(!S.img)return;k=S.img.width/S.img.height}else{const [a,b]=r.split(':');k=a/b}
  $('imgH').value=Math.round(num('imgW',860)/k) }
function applyFormat(){ const f=FORMATS[$('format').value]||FORMATS['9x16']; W=f.w;H=f.h; prev.width=staticC.width=W;prev.height=staticC.height=H; S.bgKey='';
  prev.style.aspectRatio=W+'/'+H; document.body.classList.toggle('wide',W>H); $('btnExport').textContent='Export MP4 ('+W+'\u00D7'+H+')' }
SAVED.forEach(id=>$(id).addEventListener('input',()=>{
  if(id==='format'){const f=FORMATS[$('format').value];applyFormat();$('imgW').value=f.imgW;$('imgH').value=f.imgH;$('imgY').value=f.imgY;applyRatio()}
  if(id==='ratio'||id==='imgW')applyRatio();
  if(id==='imgH')$('ratio').value='free';
  if(id==='format'||id==='sCap'){measureAll();renderLines()}
  if(id==='heading'||id==='credit')renderPaint();
  if(['minPause','keepPause','keepIn','keepOut'].includes(id))findPauses();
  showValues(); pauseInfo(); invalidate(id!=='trim'); updateButtons(); save() }));
$('btnClearMarks').onclick=()=>{S.marks={};save();renderPaint();invalidate()};
$('btnReset').onclick=()=>{try{localStorage.removeItem(STORE)}catch(e){} location.reload()};
let scriptTimer=null;
$('script').addEventListener('input',()=>{ clearTimeout(scriptTimer); scriptTimer=setTimeout(()=>{syncLinesFromScript();renderAll();updateButtons()},250) });
function applyTheme(n){const t=THEMES[n];$('cBg').value=t.bg;$('cHead').value=t.head;$('cInk').value=t.ink;$('cCred').value=t.cred;
  if($('format').value==='9x16'){$('ratio').value='free';$('imgW').value=860;$('imgH').value=t.imgH;$('imgY').value=t.imgY} invalidate(true);showValues();save()}
$('presetLilac').onclick=()=>applyTheme('lilac');$('presetBeige').onclick=()=>applyTheme('beige');

// ---------- tabs + button groups (the hidden <select> stays the source of truth) ----------
document.querySelectorAll('nav button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('nav button').forEach(x=>x.classList.toggle('on',x===b));document.querySelectorAll('.panel').forEach(p=>p.hidden=p.dataset.tab!==b.dataset.go)});
document.querySelectorAll('.seg').forEach(g=>{const sel=$(g.dataset.for);[...sel.options].forEach(o=>{const b=document.createElement('button');b.textContent=o.text;b.dataset.v=o.value;
  b.onclick=()=>{sel.value=o.value;sel.dispatchEvent(new Event('input'))};g.appendChild(b)})});
function syncSegs(){document.querySelectorAll('.seg').forEach(g=>{const v=$(g.dataset.for).value;[...g.children].forEach(b=>b.classList.toggle('on',b.dataset.v===v))})}

// ---------- auto colour: palettes built from the picture, text forced to readable contrast ----------
function hsl(h,s,l){const a=s*Math.min(l,1-l),f=n=>{const k=(n+h/30)%12;return Math.round(255*(l-a*Math.max(-1,Math.min(k-3,9-k,1)))).toString(16).padStart(2,'0')};return '#'+f(0)+f(8)+f(4)}
const lum=c=>{const [r,g,b]=hex2rgb(c).map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*r+0.7152*g+0.0722*b};
const contrast=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)};
function readable(h,s,l,bg,min){const up=lum(bg)<0.18;let c=hsl(h,s,l);while(contrast(c,bg)<min&&l>0&&l<1){l=Math.max(0,Math.min(1,l+(up?0.02:-0.02)));c=hsl(h,s,l)}return c}
function imageHues(img){ // the two strongest hues in the picture, weighted by how colourful the pixels are
  const c=document.createElement('canvas');c.width=c.height=64;const x=c.getContext('2d');x.drawImage(img,0,0,64,64);const d=x.getImageData(0,0,64,64).data;
  const bins=Array.from({length:24},()=>({w:0,x:0,y:0,s:0}));let sat=0,n=0;
  for(let i=0;i<d.length;i+=4){ if(d[i+3]<128)continue; const r=d[i]/255,g=d[i+1]/255,b=d[i+2]/255,mx=Math.max(r,g,b),mn=Math.min(r,g,b),ch=mx-mn,l=(mx+mn)/2; n++; if(ch<0.04)continue;
    const h=60*(mx===r?((g-b)/ch+6)%6:mx===g?(b-r)/ch+2:(r-g)/ch+4),s=ch/(1-Math.abs(2*l-1)||1),w=ch,k=bins[(h/15|0)%24]; sat+=ch;
    k.w+=w;k.x+=w*Math.cos(h*Math.PI/180);k.y+=w*Math.sin(h*Math.PI/180);k.s+=w*Math.min(1,s) }
  const hue=k=>(Math.atan2(k.y,k.x)*180/Math.PI+360)%360,top=[...bins].sort((a,b)=>b.w-a.w),a=top[0];
  if(!a.w)return {h1:35,h2:35,s:0.06}; // black and white picture
  const h1=hue(a),far=top.find(k=>k.w>a.w*0.08&&Math.abs(((hue(k)-h1+540)%360)-180)>45);
  return {h1,h2:far?hue(far):(h1+35)%360,s:sat/n<0.05?0.12:Math.max(0.3,Math.min(0.75,a.s/a.w))} }
function palettes(img){ const {h1,h2,s}=imageHues(img);
  const make=(name,bg,hh,hl,il,is,cl)=>({name,bg,head:readable(hh,s,hl,bg,4.5),ink:readable(h1,s*is,il,bg,7),cred:readable(h1,s*0.5,cl,bg,4.5)});
  return [make('Soft',hsl(h1,s*0.6,0.91),h1,0.34,0.11,0.8,0.34),
          make('Tinted',hsl(h1,s*0.75,0.8),h2,0.28,0.1,0.9,0.26),
          make('Deep',hsl(h1,s*0.8,0.2),h2,0.76,0.95,0.35,0.76),
          make('Night',hsl(h1,s*0.5,0.07),h1,0.74,0.93,0.25,0.68)] }
function showPalettes(){
  const box=$('auto');box.innerHTML='<small>Colours from your image:</small>';box.hidden=false;
  const before=['cBg','cHead','cInk','cCred'].map(i=>$(i).value);
  const apply=(v,el)=>{['cBg','cHead','cInk','cCred'].forEach((id,i)=>$(id).value=v[i]);box.querySelectorAll('.pal').forEach(b=>b.classList.toggle('on',b===el));invalidate(true);save()};
  const add=(name,v)=>{const b=document.createElement('button');b.className='pal';b.style.background=v[0];
    b.innerHTML='<b style="color:'+v[1]+'">Aa</b><i style="color:'+v[2]+'">'+name+'</i>';b.onclick=()=>apply(v,b);box.appendChild(b)};
  palettes(S.img).forEach(p=>add(p.name,[p.bg,p.head,p.ink,p.cred])); add('Previous',before);
}

// drag & drop anywhere: audio / image / .txt script
addEventListener('dragover',e=>e.preventDefault());
addEventListener('drop',async e=>{e.preventDefault();for(const f of e.dataTransfer.files){try{
  if(/^audio\//.test(f.type)||/\.(wav|mp3|m4a|aac|ogg|flac|opus)$/i.test(f.name))await loadAudio(f);
  else if(/^image\//.test(f.type))await loadImage(f);
  else if(/\.txt$/i.test(f.name)||f.type==='text/plain'){$('script').value=await f.text();syncLinesFromScript();renderAll();updateButtons()}
  }catch(err){status('Could not open '+f.name+': '+err.message,'bad')}}});

// ---------- boot ----------
(async function boot(){
  $('heading').value='\u0631\u0627\u0626\u06D2 \u06CC\u0627 \u0636\u062F\u061F'; $('credit').value='\u0622\u0648\u0627\u0632: \u0645\u062D\u0645\u062F \u0627\u0646\u06CC\u0633';
  restore(); applyFormat(); showValues(); pauseInfo();
  try{ await loadFont(); }catch(e){ status('Font failed to load: '+e.message,'bad') }
  syncLinesFromScript(); renderAll(); requestAnimationFrame(loop);
  window.__ready=true;
})();
