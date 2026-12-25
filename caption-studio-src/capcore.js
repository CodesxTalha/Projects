// capcore.js - caption alignment core (browser + Node). No dependencies.
// Pipeline: Urdu text -> slots of Latin letter sets -> CTC Viterbi/forward-backward over CavaAlign log-probs
//           -> acoustic (VAD/energy) mask + onset refinement -> per-line start + confidence.
(function(root){
'use strict';
const VOC=['<blank>','a','i','e','n','o','u','t','s','r','m','k','l','d','g','h','y','b','p','w','c','v','j','z','f',"'",'q','x','<unk>'];
const ID={};VOC.forEach((c,i)=>ID[c]=i);
// ---- Urdu orthography -> slots -------------------------------------------------
const CONS={'ب':[['b',0]],'پ':[['p',0]],'ت':[['t',0]],'ٹ':[['t',0]],'ث':[['s',0]],'ج':[['j',0]],'چ':[['c',0],['h',1]],
'ح':[['h',0]],'خ':[['kxc',0],['h',1]],'د':[['d',0]],'ڈ':[['d',0]],'ذ':[['zj',0]],'ر':[['r',0]],'ڑ':[['r',0]],'ز':[['zj',0]],'ژ':[['jz',0]],
'س':[['s',0]],'ش':[['s',0],['h',1]],'ص':[['s',0]],'ض':[['zd',0]],'ط':[['t',0]],'ظ':[['zj',0]],'ع':[['aeiou',1]],'غ':[['g',0],['h',1]],
'ف':[['f',0]],'ق':[['qk',0]],'ک':[['k',0]],'گ':[['g',0]],'ل':[['l',0]],'م':[['m',0]],'ن':[['n',0]],'ں':[['n',1]],'ھ':[['h',1]],'ء':[['aeiou',1]]};
const DIAC=/[\u064B-\u065F\u0670\u0640\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const OPT={initA:'aeiou',midA:'a',shortV:'aeiou'};
function normalizeWord(w){return w.replace(DIAC,'').replace(/ي/g,'ی').replace(/ك/g,'ک').replace(/ە/g,'ہ').replace(/ۀ/g,'ہ')}
function wordSlots(w,o){
  o=o||{};
  const chars=[...normalizeWord(w)].filter(c=>CONS[c]||'اآوؤیئےۓہۃ'.includes(c)||/[a-z]/i.test(c));
  const out=[],n=chars.length;
  for(let i=0;i<n;i++){const c=chars[i],nx=i+1<n?chars[i+1]:null;
    if(c==='ا') out.push([i===0?OPT.initA:OPT.midA,0]);
    else if(c==='آ') out.push(['a',0]);
    else if(c==='و'||c==='ؤ') out.push(['ouwv',0]);
    else if(c==='ی'||c==='ئ') out.push(['iey',0]);
    else if(c==='ے'||c==='ۓ') out.push(['e',0]);
    else if(c==='ہ'||c==='ۃ') out.push(nx===null?['hae',0]:['h',0]);
    else if(CONS[c]){ for(const s of CONS[c]) out.push([s[0],s[1]]);
      if(nx!==null&&CONS[nx]&&nx!=='ھ'&&nx!=='ں') out.push([OPT.shortV,1]);
      else if(nx==='ہ'||nx==='ۃ') {/* ہ treated as consonant h */ out.push([OPT.shortV,1]); }
    } else if(/[a-z]/i.test(c)) out.push([c.toLowerCase(),0]);
  }
  return out;
}
function buildSlots(lines,o){
  const tok=[],opt=[],lineOf=[],wordOf=[],firstSlot=[],words=[];
  lines.forEach((l,li)=>{
    firstSlot.push(tok.length);
    const ws=l.split(/\s+/).filter(w=>w&&/[\u0600-\u06FFa-zA-Z]/.test(w));
    ws.forEach((w,wi)=>{ words.push({line:li,text:w,slot0:tok.length});
      for(const [ch,op] of wordSlots(w,o)){tok.push([...ch].map(c=>ID[c]).filter(v=>v!==undefined));opt.push(op?1:0);lineOf.push(li);wordOf.push(words.length-1)}});
  });
  // drop empty slots
  return {tok,opt,lineOf,wordOf,firstSlot,words,J:tok.length};
}
// ---- CTC Viterbi with optional slots, silence mask ------------------------------
// lp: Float32Array T*V (log-probs); mask: Float32Array T (penalty added to non-blank emission, <=0)
function ctcViterbi(lp,T,V,sl,mask,o){
  o=o||{}; const optPen=o.optPen!==undefined?o.optPen:-2.0, skipPen=o.skipPen!==undefined?o.skipPen:-1.0, wbp=o.wbp||0;
  const J=sl.J,S=2*J+1,NEG=-1e30;
  const same=new Uint8Array(J); for(let j=1;j<J;j++){const a=sl.tok[j],b=sl.tok[j-1];let s=0;for(const x of a)if(b.includes(x))s=1;same[j]=s}
  const bw=new Uint8Array(J); for(let j=0;j+1<J;j++) bw[j]=sl.wordOf[j]===sl.wordOf[j+1]?1:0;
  let prev=new Float32Array(S).fill(NEG),cur=new Float32Array(S);
  const bp=new Uint8Array(T*S);
  const em=new Float32Array(J);
  for(let t=0;t<T;t++){
    const base=t*V,mk=mask?mask[t]:0;
    for(let j=0;j<J;j++){let m=-1e30;const tk=sl.tok[j];for(let k=0;k<tk.length;k++){const v=lp[base+tk[k]];if(v>m)m=v}em[j]=m+mk}
    const lb=lp[base];
    if(t===0){cur.fill(NEG);cur[0]=lb;cur[1]=em[0]; bp.fill(0,0,S)}
    else{
      cur[0]=prev[0]+lb; bp[t*S]=0;
      for(let j=0;j<J;j++){
        const sE=2*j+1,sB=2*j+2;
        // emitting state E_j
        let b=prev[sE],c=0,v;
        v=prev[sE-1]; if(v>b){b=v;c=1}                 // from B_{j-1}
        if(j>=1&&!same[j]){v=prev[sE-2]; if(v>b){b=v;c=2}}  // direct from E_{j-1}
        if(j>=2&&sl.opt[j-1]&&!same[j]&&sl.tk2!==0){v=prev[sE-4]+skipPen; if(v>b){b=v;c=3}} // skip optional j-1
        cur[sE]=b+em[j]; bp[t*S+sE]=c;
        // blank-after state B_j
        b=prev[sB];c=0; v=prev[sE]; if(v>b){b=v;c=1}
        cur[sB]=b+lb+(bw[j]?mk+wbp:0); bp[t*S+sB]=c;
      }
    }
    // epsilon closure: skip optional slot j: B_{j-1} -> B_j (same frame)
    for(let j=0;j<J;j++) if(sl.opt[j]){const a=cur[2*j],sB=2*j+2; if(a+optPen>cur[sB]){cur[sB]=a+optPen;bp[t*S+sB]=4}}
    const tmp=prev;prev=cur;cur=tmp;
  }
  // end state
  let s=S-1,best=prev[S-1]; if(prev[S-2]>best){best=prev[S-2];s=S-2}
  const first=new Int32Array(J).fill(-1),last=new Int32Array(J).fill(-1);
  for(let t=T-1;t>=0;t--){
    // follow epsilon moves at this frame
    let c=bp[t*S+s];
    while(c===4){s-=2;c=bp[t*S+s]}
    if(s>0&&(s&1)){const j=(s-1)>>1; first[j]=t; if(last[j]<0)last[j]=t}
    if(t===0)break;
    if(c===0){} else if(c===1)s-=1; else if(c===2)s-=2; else if(c===3)s-=4;
  }
  return {first,last,score:best};
}

// ---- acoustic analysis (energy, pauses, fine onsets) -----------------------------
function analyze(x,sr){
  sr=sr||16000; const hop=Math.round(sr*0.005),win=Math.round(sr*0.02);
  const n=Math.max(0,Math.floor((x.length-win)/hop)+1),db=new Float32Array(n);
  for(let i=0;i<n;i++){let s=0;const o=i*hop;for(let k=0;k<win;k++){const v=x[o+k];s+=v*v}db[i]=10*Math.log10(s/win+1e-10)}
  const srt=Array.from(db).sort((a,b)=>a-b); const ref=srt[Math.floor(0.95*(n-1))];
  const flo=srt[Math.floor(0.10*(n-1))]; const thr=Math.max(ref-38,flo+10), sp=new Uint8Array(n); for(let i=0;i<n;i++)sp[i]=db[i]>thr?1:0;
  let first=0;while(first<n&&!sp[first])first++; let last=n-1;while(last>0&&!sp[last])last--;
  const pauses=[]; const minP=Math.round(0.07/0.005);
  for(let i=first;i<=last;){ if(!sp[i]){let j=i;while(j<=last&&!sp[j])j++; if(j-i>=minP)pauses.push({a:i,b:j}); i=j} else i++}
  // fine RMS (2 ms) edges
  const fh=Math.round(sr*0.001),fw=Math.round(sr*0.002);
  function rmsDb(p){let s=0;const e=Math.min(x.length,p+fw);for(let k=p;k<e;k++)s+=x[k]*x[k];return 10*Math.log10(s/fw+1e-10)}
  function onsetNear(t,lvl,back,fwd){ // first position >lvl scanning forward from t-back; returns seconds
    const p0=Math.max(0,Math.round((t-back)*sr)),p1=Math.min(x.length-fw,Math.round((t+fwd)*sr));
    for(let p=p0;p<=p1;p+=fh) if(rmsDb(p)>lvl) return p/sr; return t}
  function offsetNear(t,lvl,back,fwd){ // last position >lvl scanning backward from t+fwd
    const p0=Math.max(0,Math.round((t-back)*sr)),p1=Math.min(x.length-fw,Math.round((t+fwd)*sr));
    for(let p=p1;p>=p0;p-=fh) if(rmsDb(p)>lvl) return (p+fw)/sr; return t}
  const lvlOn=Math.max(ref-30,flo+10), lvlOff=Math.max(ref-34,flo+10);
  const P=pauses.map(p=>{const s0=p.a*0.005+0.01,e0=p.b*0.005+0.01; return {s:offsetNear(s0,lvlOff,0.06,0.03),e:onsetNear(e0,lvlOn,0.05,0.04),a:p.a,b:p.b}});
  P.unshift({s:0,e:onsetNear(first*0.005+0.01,lvlOn,0.05,0.05),a:0,b:first});
  return {db,hop:0.005,ref,flo,thr,pauses:P,speech:[first*0.005,(last+1)*0.005],dur:x.length/sr};
}

// ---- forward-backward: posterior mass that line anchor slot sits near its Viterbi frame -------
function lse2(a,b){ if(a<b){const t=a;a=b;b=t} return b<-1e29?a:a+Math.log1p(Math.exp(b-a)) }
function ctcPosterior(lp,T,V,sl,mask,anchors,o){
  o=o||{}; const optPen=o.optPen!==undefined?o.optPen:-2.0, skipPen=o.skipPen!==undefined?o.skipPen:-1.0;
  const J=sl.J,S=2*J+1,NEG=-1e30,wbp=o.wbp||0;
  const same=new Uint8Array(J); for(let j=1;j<J;j++){const a=sl.tok[j],b=sl.tok[j-1];let s=0;for(const x of a)if(b.includes(x))s=1;same[j]=s}
  const bw=new Uint8Array(J); for(let j=0;j+1<J;j++) bw[j]=sl.wordOf[j]===sl.wordOf[j+1]?1:0;
  const em=new Float32Array(T*J);
  for(let t=0;t<T;t++){const base=t*V,mk=mask?mask[t]:0;for(let j=0;j<J;j++){let m=-1e30;const tk=sl.tok[j];for(let k=0;k<tk.length;k++){const v=lp[base+tk[k]];if(v>m)m=v}em[t*J+j]=m+mk}}
  const A=new Float32Array(T*S).fill(NEG);
  // forward
  {
    const cur=A.subarray(0,S); cur[0]=lp[0]; cur[1]=em[0];
    const eps=(row)=>{for(let j=0;j<J;j++) if(sl.opt[j]){const a=row[2*j],sB=2*j+2; row[sB]=lse2(row[sB],a+optPen)}};
    eps(cur);
    for(let t=1;t<T;t++){
      const pv=A.subarray((t-1)*S,t*S), cu=A.subarray(t*S,(t+1)*S), lb=lp[t*V], mk=mask?mask[t]:0;
      cu[0]=pv[0]+lb;
      for(let j=0;j<J;j++){
        const sE=2*j+1,sB=2*j+2;
        let a=lse2(pv[sE],pv[sE-1]);
        if(j>=1&&!same[j]) a=lse2(a,pv[sE-2]);
        if(j>=2&&sl.opt[j-1]&&!same[j]) a=lse2(a,pv[sE-4]+skipPen);
        cu[sE]=a+em[t*J+j];
        cu[sB]=lse2(pv[sB],pv[sE])+lb+(bw[j]?mk+wbp:0);
      }
      eps(cu);
    }
  }
  const last=A.subarray((T-1)*S,T*S); const logZ=lse2(last[S-1],last[S-2]);
  // backward with on-the-fly marginals for anchor states
  const post=anchors.map(()=>new Float32Array(T));
  const aIdx=anchors.map(j=>2*j+1);
  let nb=new Float32Array(S).fill(NEG), cb=new Float32Array(S).fill(NEG);
  // beta_T-1: end states
  cb[S-1]=0; cb[S-2]=0;
  // eps closure backward at last frame: B_j <- B_{j-1}? handled: beta(B_{j-1}) += beta(B_j)+optPen if opt[j]
  const epsB=(row)=>{for(let j=J-1;j>=0;j--) if(sl.opt[j]){const sB=2*j+2; row[2*j]=lse2(row[2*j],row[sB]+optPen)}};
  epsB(cb);
  for(let t=T-1;t>=0;t--){
    const ar=A.subarray(t*S,(t+1)*S);
    for(let k=0;k<aIdx.length;k++){const g=ar[aIdx[k]]+cb[aIdx[k]]-logZ; post[k][t]=g>-30?Math.exp(g):0}
    if(t===0)break;
    // compute beta_{t-1} from beta_t (cb): beta_{t-1}(s)=sum_{s'} trans(s->s') * emis_{s'}(t) * beta_t(s')   [emission folded: cb already includes emission of t? define cbE(s')=beta_t(s')+emit_t(s')]
    const lb=lp[t*V],mk=mask?mask[t]:0; nb.fill(NEG);
    // emission-weighted beta at t
    const bE=new Float32Array(S); bE[0]=cb[0]+lb;
    for(let j=0;j<J;j++){bE[2*j+1]=cb[2*j+1]+em[t*J+j]; bE[2*j+2]=cb[2*j+2]+lb+(bw[j]?mk+wbp:0)}
    nb[0]=bE[0]; // B_{-1} -> B_{-1}
    nb[0]=lse2(nb[0],bE[1]); // B_{-1}->E_0
    for(let j=0;j<J;j++){
      const sE=2*j+1,sB=2*j+2;
      // from E_j: stay E_j, ->B_j, ->E_{j+1} direct, ->E_{j+2} skip
      let v=bE[sE]; v=lse2(v,bE[sB]);
      if(j+1<J&&!same[j+1]) v=lse2(v,bE[2*(j+1)+1]);
      if(j+2<J&&sl.opt[j+1]&&!same[j+2]) v=lse2(v,bE[2*(j+2)+1]+skipPen);
      nb[sE]=v;
      // from B_j: stay B_j, ->E_{j+1}
      let w=bE[sB]; if(j+1<J) w=lse2(w,bE[2*(j+1)+1]);
      nb[sB]=w;
    }
    // B_{-1} (index 0) -> E_0 handled; B_{j} -> E_{j+1} handled
    epsB(nb);
    const tmp=cb;cb=nb;nb=tmp;
  }
  return {post,logZ};
}

function silenceMask(an,T,fr){ // fr = seconds per CTC frame (0.02)
  const m=new Float32Array(T);
  for(const p of an.pauses){const a=Math.ceil((p.s+0.03)/fr),b=Math.floor((p.e-0.03)/fr);for(let t=Math.max(0,a);t<=Math.min(T-1,b);t++)m[t]=-15}
  const f0=Math.floor((an.speech[0]-0.03)/fr),f1=Math.ceil((an.speech[1]+0.03)/fr);
  for(let t=0;t<Math.min(T,f0);t++)m[t]=-15; for(let t=Math.max(0,f1);t<T;t++)m[t]=-15;
  return m;
}
const LEAD={other:0.012,fric:0.055,glide:0.06,h:0.075};  // CTC onsets lag the true onset by a class-dependent amount (measured, see README)
function startClass(sl,k){const t=sl.tok[k].map(i=>VOC[i]).join('');
  if(t==='h'||t==='hae')return 'h'; if(['s','zj','jz','f','kxc'].includes(t))return 'fric'; if(t==='iey'||t==='ouwv')return 'glide'; return 'other'}
function align(x,lp,T,lines,o){
  o=Object.assign({fr:0.02,snapBack:0.15,snapFwd:0.05,post:true,wbp:-0.3},o||{});
  const V=29, an=analyze(x), sl=buildSlots(lines), mask=silenceMask(an,T,o.fr);
  const r=ctcViterbi(lp,T,V,sl,mask,o);
  const L=lines.length,start=new Array(L),ctc=new Array(L),anch=new Array(L).fill(false),anchorSlot=new Array(L),cls=new Array(L),pauseIdx=new Array(L).fill(-1);
  for(let li=0;li<L;li++){
    let k=sl.firstSlot[li]; while(k<sl.J&&sl.lineOf[k]===li&&(r.first[k]<0||sl.opt[k]))k++;
    if(k>=sl.J||sl.lineOf[k]!==li){k=sl.firstSlot[li];}
    anchorSlot[li]=k; cls[li]=k<sl.J?startClass(sl,k):'other';
    const tc=r.first[k]*o.fr; ctc[li]=tc; let s=tc-(o.bias!==undefined?o.bias:LEAD[cls[li]]);
    let best=-1;
    for(let pi=0;pi<an.pauses.length;pi++){const p=an.pauses[pi]; if(p.e<=tc+o.snapFwd && p.e>=tc-o.snapBack){ if(best<0||Math.abs(p.e-tc)<Math.abs(an.pauses[best].e-tc))best=pi } }
    if(best>=0){s=an.pauses[best].e;anch[li]=true;pauseIdx[li]=best}
    start[li]=Math.max(0,s);
  }
  // line end estimates: start of the pause that precedes the next line, else the next line start
  const end=new Array(L);
  for(let li=0;li<L;li++){
    if(li+1<L){ end[li]=(pauseIdx[li+1]>=0&&an.pauses[pauseIdx[li+1]].s>start[li]+0.1)?an.pauses[pauseIdx[li+1]].s:start[li+1]; }
    else end[li]=Math.max(start[li]+0.3,an.speech[1]);
  }
  // per-line emission quality on the Viterbi path
  const q=new Array(L).fill(0),qn=new Array(L).fill(0);
  for(let j=0;j<sl.J;j++){ if(sl.opt[j]||r.first[j]<0)continue; let m=-1e9;const t=r.first[j];for(const k of sl.tok[j])m=Math.max(m,lp[t*V+k]); q[sl.lineOf[j]]+=m;qn[sl.lineOf[j]]++}
  for(let li=0;li<L;li++)q[li]=qn[li]?q[li]/qn[li]:0;
  let conf=null;
  if(o.post && T*(2*sl.J+1)<80e6){
    const pr=ctcPosterior(lp,T,V,sl,mask,anchorSlot,o); conf=new Array(L);
    for(let li=0;li<L;li++){const f=Math.round(ctc[li]/o.fr);let m=0;for(let t=Math.max(0,f-3);t<=Math.min(T-1,f+3);t++)m+=pr.post[li][t];conf[li]=Math.min(1,m)}
  }
  const weak=lines.map(l=>{const w=l.replace(DIAC,'').trim().replace(/^[^\u0600-\u06FFa-zA-Z]+/,'')[0]||''; return 'اآعءہھحیو'.includes(w)&&w!=='' && !/[یو]/.test(w) });
  return {start,end,ctc,anch,an,sl,r,conf,q,cls,anchorSlot,weak};
}
const api={VOC,ID,buildSlots,wordSlots,ctcViterbi,ctcPosterior,analyze,silenceMask,align};
if(typeof module!=='undefined')module.exports=api; else root.CapCore=api;
})(typeof self!=='undefined'?self:this);
