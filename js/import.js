// ============================================================
// ROSTER IMPORT (Roster tab, editors only)
// Turns a pasted list, a CSV / Excel file or a photo of a list into players.
// Whatever the source, it goes: source -> rows of cells -> players -> a review
// list the editor corrects. Nothing is saved until "Add players".
// Everything is read on this device, photos included: no file is uploaded.
// The Excel and photo readers are only downloaded when somebody needs them.
// ============================================================
const RI_XLSX={src:'https://cdn.jsdelivr.net/npm/read-excel-file@9.3.32/bundle/read-excel-file.min.js',
  sri:'sha384-GmSnioUHKlhBBGNHvC8fLZRgn/7RkHezxajtackuxzWioX1Tz0tKG1pcSwFA6UKR'};
const RI_OCR={src:'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js',
  sri:'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM'};
const RI_MAX=300;   // players in one import

// step: 'source' | 'busy' | 'review' | 'done'
// sheets: [{name,rows}]   sheet: index of the one shown
// list: [{on,name,jersey,position,team,low}]   low: the photo was hard to read
// numbered: the list had a plain 1, 2, 3… column; useNumbers: treat it as jerseys
let _ri=null;
class RiError extends Error{}   // a message written for the person importing

// ---- Text -> cells ----
function riPlain(s){return String(s==null?'':s).normalize('NFKC').replace(/[\u200b-\u200f\u2060\ufeff]/g,'').replace(/\s+/g,' ').trim();}
function riKey(s){return riPlain(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();}

// CSV with quotes, for any one-character separator.
function riSplit(text,sep){
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){
      if(c==='"'&&text[i+1]==='"'){cell+='"';i++;}
      else if(c==='"')quoted=false;
      else cell+=c;
    }else if(c==='"'&&!cell.trim()){quoted=true;cell='';}
    else if(c===sep){row.push(cell);cell='';}
    else if(c==='\n'){row.push(cell);rows.push(row);row=[];cell='';}
    else cell+=c;
  }
  row.push(cell);rows.push(row);
  return rows;
}
function riTextRows(text){
  text=text.replace(/^\ufeff/,'').replace(/\r\n?/g,'\n');
  const lines=text.split('\n').filter(l=>l.trim());
  if(!lines.length)return [];
  const sep=['\t',';','|',','].find(s=>lines.filter(l=>l.includes(s)).length>=lines.length/2);
  if(!sep)return lines.map(l=>[l]);
  // "Thapa, Ram" on every line is one person per line, surname first.
  if(sep===','&&lines.length>1&&lines.every(l=>/^\s*[\p{L}\p{M}'’-]+, [\p{L}\p{M}'’ -]+$/u.test(l)&&!riPosition(l.split(',')[1])&&!riColumn(l.split(',')[1])))return lines.map(l=>[l]);
  const rows=riSplit(text,sep).map(r=>r.map(riPlain)).filter(r=>r.some(Boolean));
  // "Ram, Shyam, Hari": every piece is a name, so one player each.
  const cells=rows.flat().filter(Boolean);
  const wide=rows.some(r=>r.length>2)||rows.length===1;
  if(sep!=='\t'&&wide&&!rows.some(r=>r.some(riColumn))&&cells.every(c=>riLine(c).name&&!riPosition(c)))return cells.map(c=>[c]);
  return rows;
}

// ---- What a cell means ----
const RI_POS={
  GK:/^(gk|g|goal ?keepers?|goalies?|keepers?)$/,
  DEF:/^(def|d|df|defen[cs]e|defenders?|(cent(re|er)|left|right|full|wing) ?backs?|[clr]b|[lr]?wb|[lr]cb|sw|sweeper)$/,
  MID:/^(mid|m|mf|midfield|midfielders?|(attacking|defensive|central|cent(re|er)) mid(field(er)?)?|[clr]m|c?[ad]m|[lr]cm)$/,
  FWD:/^(fwd|f|fw|forwards?|strikers?|attack(ers?)?|att|wingers?|(left|right) wing(er)?|cent(re|er) forward|st|cf|ss|[lr]w|[lr]f)$/
};
// single: also accept one letter (D, M…), which elsewhere may be a team or initial
function riPosition(s,single){
  const k=riKey(String(s||'').split(/[\/,&+]|\bor\b/)[0]);   // "GK/DEF": the first one
  if(k.length<2&&!single)return '';
  return Object.keys(RI_POS).find(p=>RI_POS[p].test(k))||'';
}
function riJersey(s){const m=/^#?\s*(\d{1,2})(\.0+)?$/.exec(riPlain(s));const n=m?+m[1]:0;return n>=1?n:null;}
function riTeam(s){const m=/^(?:team|group|squad)?\s*([a-g])$/i.exec(riPlain(s));return m?m[1].toUpperCase():'';}
// Column heading -> what the column holds
function riColumn(s){
  const k=riKey(s);
  if(/^(first|given|fore) ?names?$/.test(k))return 'first';
  if(/^(last|family|sur) ?names?$|^surname$/.test(k))return 'last';
  if(/^((full|player|players|member|team member) ?)?names?$|^(players?|members?)$|^name of (the )?players?$/.test(k))return 'name';
  if(/^(s|sr|sl|serial) ?(n|no|num|number)?$/.test(k)&&k!=='s')return 'serial';
  if(/^((jersey|shirt|kit|squad|player|uniform) ?)(no|num|number|n)?$/.test(k)&&!/^(squad|player)$/.test(k))return 'jersey';
  if(/^(no|num|number|nr)$/.test(k)||/^\s*#\s*$/.test(String(s)))return 'number';
  if(/^(pos|positions?|role|playing position)$/.test(k))return 'position';
  if(/^(team|group|squad)( name)?$/.test(k))return 'team';
  return '';
}
function riName(s){
  s=riPlain(s).replace(/[^\p{L}\p{M}\p{N}'’.,\- ]+/gu,' ').replace(/\s+/g,' ').replace(/^[\s.,'’-]+|[\s,'’-]+$/g,'');
  const flip=/^([^,]+), ?([^,]+)$/.exec(s);
  if(flip)s=flip[2]+' '+flip[1];
  s=s.replace(/,/g,' ').replace(/\s+/g,' ').trim();
  // RAM THAPA -> Ram Thapa, but KC, GC and DJ stay as they are
  if(s.length>3&&s===s.toUpperCase()&&s!==s.toLowerCase())s=s.toLowerCase().replace(/(^|[\s'’.-])(\p{L})/gu,(m,a,b)=>a+b.toUpperCase()).replace(/\b[^\W\daeiouy_]{2}\b/gi,x=>x.toUpperCase());
  s=s.slice(0,60).trim();
  return (s.match(/\p{L}/gu)||[]).length>=2?s:'';
}
// One line holding everything: "1. Ram Thapa (GK) #10"
function riLine(s){
  const out={name:'',jersey:null,position:'',team:'',lead:null};
  s=riPlain(s).replace(/^(?:[-*•·–—>▪●✅☑✔]\s*|\[[ x]?\]\s*)+/i,'');
  let m=/^(\d{1,3})\s*[.):\-–]\s*(?=\D)/.exec(s);            // "1." numbers the list
  if(m){out.lead=+m[1];s=s.slice(m[0].length);}
  m=/(?:#|\b(?:no|jersey|number)\.?\s*)(\d{1,2})\b/i.exec(s); // "#10" is a jersey
  if(m){out.jersey=riJersey(m[1]);s=s.replace(m[0],' ');}
  m=/[(\[]([^)\]]*)[)\]]/.exec(s);                            // "(GK)", "(Team A)"
  if(m){out.position=riPosition(m[1],true);out.team=/^team/i.test(m[1])?riTeam(m[1]):'';if(out.jersey==null)out.jersey=riJersey(m[1]);s=s.replace(m[0],' ');}
  if(!out.position){
    // try the last one or two words, longest first
    const words=riPlain(s).split(' ');
    for(let n=Math.min(2,words.length-1);n>0&&!out.position;n--){
      const p=riPosition(words.slice(-n).join(' ').replace(/^[-–:,]\s*/,''));
      if(p){out.position=p;s=words.slice(0,-n).join(' ');}
    }
  }
  if(out.jersey==null&&(m=/^(\d{1,2})\s+(?=\D)|[\s(\-–,](\d{1,2})\)?\s*$/.exec(s))){out.jersey=riJersey(m[1]||m[2]);s=s.replace(m[0],' ');}
  out.name=riName(s.replace(/[\s\-–:,]+$/,''));
  return out;
}
// Lines that label the list instead of naming somebody.
const RI_LABEL=/^(the )?(our )?(team|squad|roster|players?|player list|team list|name list|names?|line ?up|starting (xi|11|eleven|line ?up)|subs?|substitutes?|bench|reserves?|total.*|coach(es)?|manager|date.*|page \d+.*)( list)?$/;

// ---- Cells -> players ----
function riPlayers(rows){
  rows=rows.map(r=>r.map(riCell)).filter(r=>r.some(c=>c.t));
  let head=-1,cols=null;
  for(let i=0;i<Math.min(rows.length,15)&&head<0;i++){
    const c=rows[i].map(x=>riColumn(x.t));
    const named=c.includes('name')||c.includes('first')||c.includes('last');
    if(named&&(c.filter(Boolean).length>1||rows[i].filter(x=>x.t).length===1)){head=i;cols=c;}
  }
  const width=Math.max(0,...rows.map(r=>r.length));
  if(!cols&&width>1)cols=riGuess(rows,width);
  if(cols&&!cols.includes('name')&&!cols.includes('first')&&!cols.includes('last'))cols=null;
  // "No." next to a real jersey column only counts the rows.
  if(cols&&cols.includes('jersey'))cols=cols.map(c=>c==='number'?'serial':c);
  const at=k=>cols?cols.indexOf(k):-1;
  let section={position:'',team:''};
  const list=[];
  rows.forEach((r,i)=>{
    if(i<=head)return;
    const filled=r.filter(c=>c.t);
    if(filled.length===1){
      const t=filled[0].t.replace(/[:\-–\s]+$/,''),pos=riPosition(t),team=/^(team|group|squad)\s/i.test(t)?riTeam(t):'';
      if(pos){section={...section,position:pos};return;}
      if(team){section={position:'',team};return;}
      if(RI_LABEL.test(riKey(t))||(/:$/.test(filled[0].t)&&width===1))return;
    }
    const get=k=>at(k)>=0&&r[at(k)]?r[at(k)].t:'';
    let p;
    if(cols){
      const raw=at('name')>=0?get('name'):[get('first'),get('last')].filter(Boolean).join(' ');
      if(!raw||RI_LABEL.test(riKey(raw)))return;
      const line=riLine(raw);
      p={name:line.name,jersey:riJersey(get('jersey'))||line.jersey,lead:line.lead??riJersey(get('number')),
        position:riPosition(get('position'),true)||line.position,team:riTeam(get('team'))||line.team};
    }else p=riLine(filled.map(c=>c.t).join(' '));
    if(!p.name)return;
    list.push({on:true,name:p.name,jersey:p.jersey,lead:p.lead,position:p.position||section.position,team:p.team||section.team,low:r.some(c=>c.low)});
  });
  // Plain numbers that run 1, 2, 3… count the list; anything else is a jersey.
  const leads=list.map(p=>p.lead).filter(n=>n!=null);
  const counts=leads.length>1&&leads.every((n,i)=>n===leads[0]+i)&&leads[0]<=1;
  if(!counts)list.forEach(p=>{if(p.jersey==null&&p.lead>=1&&p.lead<=99)p.jersey=p.lead;});
  return {list,numbered:counts&&list.some(p=>p.jersey==null&&p.lead!=null)};
}
function riCell(c){return c&&typeof c==='object'&&'t' in c?{t:riPlain(c.t),low:c.low}:{t:riPlain(c),low:false};}
// No headings: work out each column from what is in it.
function riGuess(rows,width){
  const cols=[];
  for(let i=0;i<width;i++){
    const v=rows.map(r=>r[i]?r[i].t:'').filter(Boolean);
    const most=f=>v.length>0&&v.filter(f).length>=v.length*.6;
    cols.push(most(x=>riJersey(x)!=null)?'number':most(x=>riPosition(x,true))&&v.some(x=>riPosition(x))?'position':most(riTeam)?'team':most(riName)?'text':'');
  }
  // Two number columns: the first counts the rows.
  if(cols.filter(c=>c==='number').length>1){cols[cols.indexOf('number')]='serial';cols[cols.indexOf('number')]='jersey';}
  const text=cols.map((c,i)=>c==='text'?i:-1).filter(i=>i>=0);
  if(!text.length)return null;
  // Two neighbouring columns of single words are first name + surname.
  const single=i=>rows.every(r=>!r[i]||!/\s/.test(r[i].t));
  if(text.length>1&&text[1]===text[0]+1&&single(text[0])&&single(text[1])){cols[text[0]]='first';cols[text[1]]='last';}
  else cols[text[0]]='name';
  return cols;
}

// ---- Files ----
function riScript({src,sri}){
  return new Promise((ok,fail)=>{
    if(document.querySelector(`script[src="${src}"]`))return ok();
    const s=document.createElement('script');
    s.src=src;s.integrity=sri;s.crossOrigin='anonymous';
    s.onload=()=>ok();
    s.onerror=()=>{s.remove();fail(new RiError('Could not download the reader. Check your internet connection and try again.'));};
    document.head.appendChild(s);
  });
}
async function riDecode(file){
  const buf=new Uint8Array(await file.arrayBuffer());
  if(buf[0]===0xff&&buf[1]===0xfe)return new TextDecoder('utf-16le').decode(buf);
  if(buf[0]===0xfe&&buf[1]===0xff)return new TextDecoder('utf-16be').decode(buf);
  try{return new TextDecoder('utf-8',{fatal:true}).decode(buf);}
  catch(e){return new TextDecoder('windows-1252').decode(buf);}   // Excel's older CSV format
}
async function riReadFile(file){
  if(!file||!requireEditor())return;
  const name=file.name||'',ext=(/\.([a-z0-9]+)$/i.exec(name)||[])[1]||'',is=re=>re.test(ext);
  const run=_ri={step:'busy',busy:'Reading '+(name||'the picture')+'…'};
  riRender();
  try{
    let sheets,photo=null;
    if(file.size>25*1024*1024)throw new RiError('That file is over 25 MB. Try a smaller one.');
    if(file.type.startsWith('image/')||is(/^(jpe?g|png|webp|gif|bmp|heic|heif)$/i)){
      const res=await riReadPhoto(file,run);
      sheets=[{name:'',rows:res.rows}];photo=res.url;
    }else if(is(/^(xlsx|xlsm)$/i)){
      await riScript(RI_XLSX);
      const book=await readXlsxFile(file);
      sheets=book.map(s=>({name:s.sheet,rows:s.data}));
    }else if(is(/^(csv|tsv|txt)$/i)||file.type.startsWith('text/')){
      sheets=[{name:'',rows:riTextRows(await riDecode(file))}];
    }else throw new RiError(is(/^(xls|ods|numbers)$/i)
      ?'This kind of spreadsheet can\'t be read. Open it, save or export it as .xlsx or .csv, and choose that file. You can also copy the cells and paste them here.'
      :'This kind of file can\'t be read. Use a photo, .xlsx or .csv, or copy the names and paste them here.');
    if(_ri!==run){if(photo)URL.revokeObjectURL(photo);return;}   // closed meanwhile
    riReview(sheets,photo);
  }catch(e){
    if(!(e instanceof RiError))console.error(e);
    if(_ri!==run)return;
    _ri={step:'source',error:e instanceof RiError?e.message:'That file could not be read. It may be damaged or protected by a password.'};
    riRender();
  }
}

// ---- Photos ----
async function riReadPhoto(file,run){
  let bmp;
  try{bmp=await createImageBitmap(file);}
  catch(e){throw new RiError('This browser can\'t open that picture. Take a screenshot of it, or save it as JPG, and try again.');}
  // Text reads best at a moderate size: enlarge small screenshots, shrink big photos.
  const k=Math.min(3,2400/Math.max(bmp.width,bmp.height),Math.max(1,1600/bmp.width));
  const cv=document.createElement('canvas');
  cv.width=Math.round(bmp.width*k);cv.height=Math.round(bmp.height*k);
  const cx=cv.getContext('2d',{willReadFrequently:true});
  cx.fillStyle='#fff';cx.fillRect(0,0,cv.width,cv.height);
  cx.imageSmoothingQuality='high';cx.drawImage(bmp,0,0,cv.width,cv.height);
  bmp.close();
  riClean(cv);
  await riScript(RI_OCR);
  const say=t=>{if(_ri!==run)return;run.busy=t;const el=document.getElementById('ri-busy');if(el)el.textContent=t;};
  say('Getting the photo reader ready. The first time takes a little longer…');
  let worker;
  try{
    worker=await Tesseract.createWorker('eng',1,{logger:m=>{if(m.status==='recognizing text')say('Reading the names… '+Math.round(m.progress*100)+'%');}});
  }catch(e){throw new RiError('Could not download the photo reader. Check your internet connection and try again.');}
  try{
    await worker.setParameters({tessedit_pageseg_mode:'6',preserve_interword_spaces:'1'});
    const {data}=await worker.recognize(cv,{},{blocks:true,text:false});
    return {rows:riPhotoRows(data.blocks||[]),url:URL.createObjectURL(file)};
  }finally{worker.terminate();}
}
// Evens out shadows, straightens a tilted photo and wipes ruled table lines,
// which otherwise stop the reader from seeing the text between them.
function riClean(cv){
  const w=cv.width,h=cv.height,cx=cv.getContext('2d',{willReadFrequently:true});
  const lum=()=>{
    const d=cx.getImageData(0,0,w,h).data,g=new Uint8Array(w*h);
    for(let i=0;i<g.length;i++)g[i]=(d[i*4]*77+d[i*4+1]*150+d[i*4+2]*29)>>8;
    return g;
  };
  // Dark pixels compared with their surroundings (box average via running sums).
  const ink=g=>{
    const r=Math.round(w/40),W=w+1,sum=new Float64Array(W*(h+1)),out=new Uint8Array(w*h);
    for(let y=0;y<h;y++)for(let x=0,run=0;x<w;x++){run+=g[y*w+x];sum[(y+1)*W+x+1]=sum[y*W+x+1]+run;}
    for(let y=0;y<h;y++){
      const y0=Math.max(0,y-r),y1=Math.min(h,y+r+1);
      for(let x=0;x<w;x++){
        const x0=Math.max(0,x-r),x1=Math.min(w,x+r+1);
        const avg=(sum[y1*W+x1]-sum[y0*W+x1]-sum[y1*W+x0]+sum[y0*W+x0])/((y1-y0)*(x1-x0));
        out[y*w+x]=g[y*w+x]<avg*.82-4?1:0;
      }
    }
    return out;
  };
  let g=lum(),mean=0;
  for(let i=0;i<g.length;i+=97)mean+=g[i];
  if(mean/(g.length/97)<100){   // light text on a dark screen
    cx.globalCompositeOperation='difference';cx.fillStyle='#fff';cx.fillRect(0,0,w,h);cx.globalCompositeOperation='source-over';
    g=lum();
  }
  let b=ink(g);
  // Tilt: the angle at which the ink falls into the sharpest rows.
  const pts=[];
  for(let y=0;y<h;y+=2)for(let x=0;x<w;x+=5)if(b[y*w+x])pts.push(x-w/2,y);
  let tilt=0,best=0;
  for(let a=-8;a<=8;a+=.25){
    const t=Math.tan(a*Math.PI/180),bins=new Uint32Array((h>>2)+Math.ceil(w/4)+2),off=w/8;
    for(let i=0;i<pts.length;i+=2)bins[Math.max(0,Math.round((pts[i+1]-pts[i]*t)/4+off))]++;
    let s=0;for(const n of bins)s+=n*n;
    if(s>best*1.01||(s>best&&Math.abs(a)<Math.abs(tilt))){best=s;tilt=a;}
  }
  if(Math.abs(tilt)>=.5){
    const copy=document.createElement('canvas');copy.width=w;copy.height=h;copy.getContext('2d').drawImage(cv,0,0);
    cx.fillStyle='#fff';cx.fillRect(0,0,w,h);
    cx.save();cx.translate(w/2,h/2);cx.rotate(-tilt*Math.PI/180);cx.drawImage(copy,-w/2,-h/2);cx.restore();
    g=lum();b=ink(g);
  }
  // Ruled lines are far longer than any stroke of a letter.
  const long=Math.max(70,Math.round(w/28)),line=new Uint8Array(w*h),rowHas=new Uint8Array(h),colHas=new Uint8Array(w);
  const sweep=(n,m,at,has)=>{
    for(let j=0;j<n;j++)for(let i=0,from=0;i<=m;i++)if(i===m||!b[at(i,j)]){
      if(i-from>=long){for(let k=from;k<i;k++)line[at(k,j)]=1;for(let k=Math.max(0,j-3);k<=Math.min(n-1,j+3);k++)has[k]=1;}
      from=i+1;
    }
  };
  sweep(h,w,(i,j)=>j*w+i,rowHas);sweep(w,h,(i,j)=>i*w+j,colHas);
  for(let i=0;i<b.length;i++)if(line[i])b[i]=0;
  // What is left of a broken line: thin scraps lying along one.
  const seen=new Uint8Array(w*h);
  for(let s=0;s<b.length;s++){
    if(!b[s]||seen[s])continue;
    const part=[s];seen[s]=1;
    let x0=w,x1=0,y0=h,y1=0;
    for(let n=0;n<part.length;n++){
      const i=part[n],x=i%w,y=(i-x)/w;
      if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const X=x+dx,Y=y+dy,k=Y*w+X;
        if(X>=0&&X<w&&Y>=0&&Y<h&&b[k]&&!seen[k]){seen[k]=1;part.push(k);}
      }
    }
    const scrap=part.length<4||(y1-y0<5&&rowHas[y0]&&rowHas[y1])||(x1-x0<5&&colHas[x0]&&colHas[x1]);
    if(scrap)for(const i of part)b[i]=0;
  }
  const img=cx.createImageData(w,h),d=img.data;
  for(let i=0;i<b.length;i++){d[i*4]=d[i*4+1]=d[i*4+2]=b[i]?0:255;d[i*4+3]=255;}
  cx.putImageData(img,0,0);
  return cv;
}
// Words with positions -> rows and columns, so a photographed table keeps its shape.
function riPhotoRows(blocks){
  const lines=blocks.flatMap(b=>b.paragraphs).flatMap(p=>p.lines).map(l=>{
    const words=l.words.filter(w=>/[\p{L}\p{N}#]/u.test(w.text)&&w.confidence>25);
    const hs=words.map(w=>w.bbox.y1-w.bbox.y0).sort((a,b)=>a-b),h=hs[hs.length>>1]||1;
    const cells=[];
    words.forEach(w=>{
      const last=cells[cells.length-1];
      if(last&&w.bbox.x0-last.x1<h*1.4){last.t+=' '+w.text;last.x1=w.bbox.x1;last.low=last.low||w.confidence<70;}
      else cells.push({t:w.text,x0:w.bbox.x0,x1:w.bbox.x1,low:w.confidence<70});
    });
    return cells;
  }).filter(l=>l.length);
  // Columns are the horizontal stretches covered by cells of the multi-cell lines.
  const table=lines.filter(l=>l.length>1);
  if(table.length<lines.length/2)return lines.map(l=>[{t:l.map(c=>c.t).join(' '),low:l.some(c=>c.low)}]);
  const cols=[];
  table.flat().sort((a,b)=>a.x0-b.x0).forEach(c=>{
    const last=cols[cols.length-1];
    if(last&&c.x0<last.x1)last.x1=Math.max(last.x1,c.x1);else cols.push({x0:c.x0,x1:c.x1});
  });
  return lines.map(l=>{
    const row=cols.map(()=>({t:'',low:false}));
    l.forEach(c=>{
      const mid=(c.x0+c.x1)/2;
      const dist=k=>Math.max(k.x0-mid,mid-k.x1,0);
      const i=cols.reduce((best,k,j)=>dist(k)<dist(cols[best])?j:best,0);
      row[i].t=(row[i].t+' '+c.t).trim();row[i].low=row[i].low||c.low;
    });
    return row;
  });
}

// ---- Review ----
function riReview(sheets,photo){
  sheets=sheets.map(s=>({...s,...riPlayers(s.rows)}));
  const best=sheets.reduce((b,s,i)=>s.list.length>sheets[b].list.length?i:b,0);
  if(!sheets.length||!sheets[best].list.length){
    if(photo)URL.revokeObjectURL(photo);
    _ri={step:'source',error:photo?'No names could be read in that photo. Try a sharper, straight-on photo in good light. Handwriting often can\'t be read.':'No names were found there. Each player needs their own line or row.'};
    riRender();return;
  }
  _ri={step:'review',sheets:sheets.filter(s=>s.list.length),photo,sheet:0};
  riSheet(_ri.sheets.indexOf(sheets[best]));
}
function riSheet(i){
  const s=_ri.sheets[i];
  Object.assign(_ri,{sheet:i,list:s.list.slice(0,RI_MAX),cut:s.list.length>RI_MAX,numbered:s.numbered,useNumbers:false});
  _ri.list.forEach((p,j)=>{p.on=!riTwin(j);});
  riRender();
}
function riTwin(i){
  const k=riKey(_ri.list[i].name);
  if(_players.some(p=>riKey(p.name)===k))return 'Already on the roster';
  return _ri.list.some((p,j)=>j<i&&riKey(p.name)===k)?'Twice in this list':'';
}
// One letter apart from somebody on the roster: often the same person.
function riNear(a,b){
  if(a===b||Math.min(a.length,b.length)<5||Math.abs(a.length-b.length)>1)return false;
  let i=0;while(a[i]===b[i]&&i<a.length)i++;
  return a.slice(i+1)===b.slice(i+1)||a.slice(i)===b.slice(i+1)||a.slice(i+1)===b.slice(i);
}
function riNote(i){
  const p=_ri.list[i],twin=riTwin(i);
  if(!riName(p.name))return 'Needs a name';
  if(twin)return twin;
  const near=_players.find(q=>riNear(riKey(p.name),riKey(q.name)));
  if(near)return 'Same person as '+near.name+'?';
  return p.low?'Check the spelling':'';
}
function riEdit(i,field,val){
  const p=_ri.list[i];
  if(field==='name'){p.name=val;p.low=false;p.on=!!riName(val)&&!riTwin(i);}
  else if(field==='jersey')p.jersey=riJersey(val);
  else p[field]=val;
  riMarks();
}
function riAll(on){_ri.list.forEach((p,i)=>{p.on=on&&!!riName(p.name)&&!riTwin(i);});riMarks();}
function riTeamAll(team){_ri.list.forEach(p=>{p.team=team;});riRender();}
function riNumbers(use){
  _ri.useNumbers=use;
  _ri.list.forEach(p=>{
    if(use&&p.jersey==null&&p.lead>=1&&p.lead<=99){p.jersey=p.lead;p.led=true;}
    else if(!use&&p.led){p.jersey=null;p.led=false;}
  });
  riRender();
}
// Refresh ticks, notes and the count without redrawing the fields being typed in.
function riMarks(){
  _ri.list.forEach((p,i)=>{
    const row=document.getElementById('ri-'+i),note=riNote(i);
    row.classList.toggle('ri-off',!p.on);
    row.querySelector('input[type=checkbox]').checked=p.on;
    const el=row.querySelector('.ri-note');el.textContent=note;el.hidden=!note;
  });
  const n=_ri.list.filter(p=>p.on).length,skip=_ri.list.length-n,btn=document.getElementById('ri-save');
  btn.textContent=n?`Add ${n} player${n===1?'':'s'}`:'Nobody ticked';btn.disabled=!n;
  document.getElementById('ri-count').textContent=n+' to add'+(skip?', '+skip+' left out':'');
}

async function riSave(){
  if(!requireEditor())return;
  const run=_ri,pick=run.list.filter(p=>p.on),btn=document.getElementById('ri-save');
  if(pick.some(p=>!riName(p.name))){alert('Every ticked player needs a name.');return;}
  const rows=pick.map(p=>({name:riPlain(p.name).slice(0,60),team:p.team||null,position:p.position||null,jersey_no:p.jersey}));
  btn.disabled=true;btn.textContent='Adding…';
  const {data,error}=await supa.from('players').insert(rows).select('id');
  if(error||!data||!data.length){
    alert('Could not add the players. Nothing was saved.\n\n'+((error&&error.message)||'You may have been signed out. Sign in again and retry.'));
    if(_ri===run)riMarks();
    return;
  }
  if(_ri===run){
    riDropPhoto();
    _ri={step:'done',ids:data.map(p=>p.id)};
    riRender();
  }
  loadAll();
}
async function riUndo(){
  if(!requireEditor())return;
  const ids=_ri.ids,btn=document.getElementById('ri-undo');
  btn.disabled=true;
  const {error}=await supa.from('players').delete().in('id',ids);
  if(error){alert('Could not undo.\n\n'+error.message);btn.disabled=false;return;}
  closeImport();loadAll();
}

// ---- Drawing the popup ----
function openImport(){if(!requireEditor())return;_ri={step:'source'};riRender();}
function riDropPhoto(){if(_ri&&_ri.photo)URL.revokeObjectURL(_ri.photo);}
function closeImport(ask){
  if(ask&&_ri&&_ri.step==='review'&&!confirm('Close without adding these players?'))return;
  riDropPhoto();_ri=null;
  const el=document.getElementById('ri-modal');if(el)el.style.display='none';
}
function riBack(){riDropPhoto();_ri={step:'source'};riRender();}
function riPaste(){
  const text=document.getElementById('ri-text').value;
  if(!text.trim()){_ri.error='Paste or type some names first.';riRender();return;}
  const rows=riTextRows(text);
  riReview([{name:'',rows}],null);
  if(_ri.step==='source')document.getElementById('ri-text').value=text;
}
function riPasteImage(e){
  const f=[...((e.clipboardData||{}).files||[])].find(x=>x.type.startsWith('image/'));
  if(f&&!e.clipboardData.getData('text/plain')){e.preventDefault();riReadFile(f);}
}
function riRender(){
  let el=document.getElementById('ri-modal');
  if(!el){
    el=document.createElement('div');el.id='ri-modal';el.className='club-modal';
    el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Import players');
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&_ri)closeImport(true);});
    document.body.appendChild(el);
  }
  const body={source:riSourceHTML,busy:riBusyHTML,review:riReviewHTML,done:riDoneHTML}[_ri.step]();
  el.innerHTML=`<div class="card ri-box">
    <div class="squad-hd"><span class="squad-title">Import players</span><button class="del" onclick="closeImport(true)" aria-label="Close">✕</button></div>
    ${body}</div>`;
  el.style.display='flex';
  if(_ri.step==='review')riMarks();
}
function riSourceHTML(){
  return `${_ri.error?`<div class="ri-error" role="alert">${esc(_ri.error)}</div>`:''}
    <label class="ri-drop" ondragover="event.preventDefault()" ondrop="event.preventDefault();riReadFile(event.dataTransfer.files[0])">
      <input type="file" id="ri-file" accept=".csv,.tsv,.txt,.xlsx,.xlsm,image/*" onchange="riReadFile(this.files[0])">
      <b>Choose a file or photo</b><span>Excel, CSV, or a picture of the list (JPG, PNG, screenshot)</span></label>
    <label for="ri-text">Or paste the list</label>
    <textarea id="ri-text" rows="7" onpaste="riPasteImage(event)" placeholder="Ram Thapa, 10, FWD&#10;Hari Gurung, 1, GK&#10;Suman Rai"></textarea>
    <button class="btn" onclick="riPaste()">Read the list</button>
    <div class="muted">You can copy from Viber, WhatsApp, Excel or Google Sheets. You check everything before it is added. Photos are read on your device and are not uploaded; printed text works best.</div>`;
}
function riBusyHTML(){return `<div class="ri-busy" id="ri-busy" role="status">${esc(_ri.busy)}</div>`;}
function riReviewHTML(){
  const s=_ri.sheets;
  return `${s.length>1?`<label for="ri-sheet">Sheet</label><select id="ri-sheet" onchange="riSheet(+this.value)">${s.map((x,i)=>`<option value="${i}" ${i===_ri.sheet?'selected':''}>${esc(x.name)} (${x.list.length})</option>`).join('')}</select>`:''}
    ${_ri.photo?`<div class="ri-photo"><img src="${_ri.photo}" alt="The photo you chose"></div><div class="muted ri-help">Compare with the photo and fix anything that was misread.</div>`
      :'<div class="muted ri-help">Check the list and fix anything that is wrong. Untick anyone you don\'t want.</div>'}
    ${_ri.cut?`<div class="ri-error">Only the first ${RI_MAX} players are shown. Import the rest separately.</div>`:''}
    ${_ri.numbered?`<label class="ri-check"><input type="checkbox" ${_ri.useNumbers?'checked':''} onchange="riNumbers(this.checked)"> The numbers 1, 2, 3… in the list are jersey numbers</label>`:''}
    <div class="ri-tools"><span id="ri-count" role="status"></span>
      <button type="button" onclick="riAll(true)">Tick all new</button><button type="button" onclick="riAll(false)">Untick all</button>
      <select aria-label="Team for everyone" onchange="riTeamAll(this.value)"><option value="" selected disabled>Team for all</option><option value="">No team</option>${ROSTER_TEAMS.map(t=>`<option value="${t}">Team ${t}</option>`).join('')}</select></div>
    <div class="ri-list">${_ri.list.map((p,i)=>`<div class="ri-row" id="ri-${i}">
      <input type="checkbox" aria-label="Add ${esc(p.name)}" onchange="riEdit(${i},'on',this.checked)">
      <input type="text" class="ri-name" aria-label="Name" maxlength="60" value="${esc(p.name)}" oninput="riEdit(${i},'name',this.value)">
      <input type="text" class="ri-num" inputmode="numeric" maxlength="2" aria-label="Jersey number" placeholder="#" value="${p.jersey??''}" oninput="riEdit(${i},'jersey',this.value)">
      <select aria-label="Position" onchange="riEdit(${i},'position',this.value)">${posOpts(p.position)}</select>
      <select aria-label="Team" onchange="riEdit(${i},'team',this.value)">${teamOpts(p.team)}</select>
      <span class="ri-note" hidden></span></div>`).join('')}</div>
    <div class="row2 ri-foot"><button class="btn squad-cancel" onclick="riBack()">Back</button><button class="btn" id="ri-save" onclick="riSave()"></button></div>`;
}
function riDoneHTML(){
  const n=_ri.ids.length;
  return `<div class="ri-busy ri-ok" role="status">${n} player${n===1?'':'s'} added to the roster.</div>
    <div class="row2"><button class="btn squad-cancel" id="ri-undo" onclick="riUndo()">Undo</button><button class="btn" onclick="closeImport()">Done</button></div>`;
}
