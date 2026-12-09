/* Liest die Leuchtziffern eines Laufband-Displays direkt im Handy (ohne Server).
   Ablauf: hellste weiße Zeile im Foto finden -> in Zahlenblöcke teilen -> jeden Block
   mit Tesseract (Modell für Segment-Ziffern) lesen -> Werte nach Position zuordnen. */
(function(){
const BASE=(document.currentScript&&document.currentScript.src||location.href).replace(/[^/]*$/,'');
let workerP=null;
function loadScript(src){return new Promise((res,rej)=>{const s=document.createElement('script');s.src=src;s.onload=res;s.onerror=()=>rej(new Error('script'));document.head.append(s)})}
async function getWorker(onStatus){
  if(!workerP)workerP=(async()=>{
    if(!window.Tesseract)await loadScript(BASE+'tesseract.min.js');
    const w=await Tesseract.createWorker('ssd',1,{workerPath:BASE+'worker.min.js',corePath:BASE,langPath:BASE,gzip:true,
      logger:m=>{if(onStatus&&m&&m.status&&/load|init/i.test(m.status))onStatus('Lade Texterkennung… (nur beim ersten Mal)')}});
    await w.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:'0123456789'});
    return w})().catch(e=>{workerP=null;throw e});
  return workerP}

function loadImg(file){return new Promise((res,rej)=>{const u=URL.createObjectURL(file),i=new Image();i.onload=()=>{res(i);setTimeout(()=>URL.revokeObjectURL(u),1000)};i.onerror=()=>{URL.revokeObjectURL(u);rej(new Error('img'))};i.src=u})}

function segment(img){
  const k=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight)),W=Math.round(img.naturalWidth*k),H=Math.round(img.naturalHeight*k);
  const c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(img,0,0,W,H);
  const d=x.getImageData(0,0,W,H).data,g=new Uint8Array(W*H),hist=new Uint32Array(256);
  for(let i=0,j=0;j<g.length;i+=4,j++){const v=Math.min(d[i],d[i+1],d[i+2]);g[j]=v;hist[v]++}
  let acc=0,p99=255;for(let v=255;v>=0;v--){acc+=hist[v];if(acc>=g.length*0.01){p99=v;break}}
  const T=Math.max(170,p99*0.85);
  const cnt=new Float32Array(H);for(let y=0;y<H;y++){let n=0;for(let xx=0;xx<W;xx++)if(g[y*W+xx]>T)n++;cnt[y]=n}
  const win=Math.max(3,Math.floor(H/150)),sm=new Float32Array(H);
  for(let y=0;y<H;y++){let s=0,n=0;for(let t=y-(win>>1);t<=y+(win>>1);t++)if(t>=0&&t<H){s+=cnt[t];n++}sm[y]=s/n}
  let pk=0;for(let y=1;y<H;y++)if(sm[y]>sm[pk])pk=y;
  const lim=sm[pk]*0.2;let y0=pk,y1=pk;while(y0>0&&sm[y0-1]>lim)y0--;while(y1<H-1&&sm[y1+1]>lim)y1++;
  const h=y1-y0+1;if(h<8)return{groups:[],W,H,g,T};
  const colOn=[];for(let xx=0;xx<W;xx++){let n=0;for(let y=y0;y<=y1;y++)if(g[y*W+xx]>T*0.85)n++;colOn.push(n>1)}
  const gap=Math.max(6,Math.floor(h*0.7)),groups=[];let s=-1,p=-1;
  for(let xx=0;xx<W;xx++)if(colOn[xx]){if(s<0)s=xx;else if(xx-p>gap){groups.push([s,p]);s=xx}p=xx}
  if(s>=0)groups.push([s,p]);
  return{groups:groups.filter(([a,b])=>b-a>h*0.25),y0,y1,h,W,H,g,T}}

function groupCanvas(S,a,b){
  const {W,H,g,T,y0,y1,h}=S,pad=Math.floor(h*0.5),X0=Math.max(0,a-pad),X1=Math.min(W-1,b+pad),Y0=Math.max(0,y0-pad),Y1=Math.min(H-1,y1+pad);
  const w=X1-X0+1,hh=Y1-Y0+1,bin=new Uint8Array(w*hh);
  for(let y=0;y<hh;y++)for(let xx=0;xx<w;xx++)bin[y*w+xx]=g[(Y0+y)*W+X0+xx]>T*0.8?1:0;
  // größten zusammenhängenden Zeilenblock behalten (entfernt Beschriftung und Störungen)
  const rows=[];for(let y=0;y<hh;y++){let n=0;for(let xx=0;xx<w;xx++)n+=bin[y*w+xx];if(n>w*0.02)rows.push(y)}
  if(!rows.length)return null;
  let best=[rows[0],rows[0]],cs=rows[0],cp=rows[0];
  for(const r of rows.slice(1)){if(r-cp>1){if(cp-cs>best[1]-best[0])best=[cs,cp];cs=r}cp=r}
  if(cp-cs>best[1]-best[0])best=[cs,cp];
  const [ra,rb]=best,rh=rb-ra+1;if(rh<h*0.4)return null;
  const top=Math.max(0,ra-Math.floor(rh/3)),bot=Math.min(hh-1,rb+Math.floor(rh/3)),P=15,sc=2;
  const out=document.createElement('canvas');out.width=(w+2*P)*sc;out.height=(bot-top+1+2*P)*sc;
  const o=out.getContext('2d');o.fillStyle='#fff';o.fillRect(0,0,out.width,out.height);o.fillStyle='#000';
  for(let y=Math.max(top,ra);y<=Math.min(bot,rb);y++)for(let xx=0;xx<w;xx++)if(bin[y*w+xx])o.fillRect((xx+P)*sc,(y-top+P)*sc,sc,sc);
  return out}

// Reihenfolge am Laufband: Kalorien, Entfernung, Steigung, Zeit, Geschwindigkeit, Tempo
function mapTreadmill(raw){
  let a=[];for(const t of raw){if(!t)continue;if(t.length>=5)a.push(t.slice(0,t.length-4),t.slice(-4));else a.push(t)}
  if(a.length<5)return null;
  const n=s=>parseInt(s,10),v={};
  v.kcal=n(a[0]);
  v.km=a[1].length>=2?n(a[1])/100:null;
  v.grade=n(a[2])/10;
  const t=a[3].padStart(4,'0'),mm=n(t.slice(0,-2)),ss=n(t.slice(-2));v.time=ss<60?{m:mm,s:ss}:null;
  v.speed=n(a[4])/10;
  if(!(v.km>0&&v.km<60))v.km=null;if(!(v.grade>=0&&v.grade<=25))v.grade=null;if(!(v.speed>0&&v.speed<=30))v.speed=null;if(!(v.kcal>=0&&v.kcal<5000))v.kcal=null;
  return v}

window.displayOcr=async function(file,onStatus){
  const img=await loadImg(file),S=segment(img);
  if(!S.groups.length)return{raw:[],values:null};
  const w=await getWorker(onStatus);onStatus&&onStatus('Lese die Zahlen…');
  const raw=[];for(const [a,b] of S.groups){const cv=groupCanvas(S,a,b);if(!cv)continue;const r=await w.recognize(cv);raw.push((r.data.text||'').replace(/\D/g,''))}
  const clean=raw.filter(Boolean);return{raw:clean,values:mapTreadmill(clean)}};
})();
