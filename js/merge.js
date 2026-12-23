// ============================================================
// Three-way merge for the club's shared settings document.
//   base   = the document as this page last saw it
//   mine   = the same document with this person's changes
//   theirs = what is in the database now
// Returns theirs with my changes added, so two people editing
// different things at the same time both keep their work. When both
// changed the very same field, the one saving last (mine) wins.
// ============================================================
const mgSame=(a,b)=>mgKey(a)===mgKey(b);
// JSON with sorted keys: the database doesn't keep the key order.
function mgKey(v){
  if(Array.isArray(v))return '['+v.map(mgKey).join()+']';
  if(v&&typeof v==='object')return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+mgKey(v[k])).join()+'}';
  return JSON.stringify(v===undefined?null:v);
}
const mgObj=v=>!!v&&typeof v==='object'&&!Array.isArray(v);

function merge3(base,mine,theirs,name){
  if(mgSame(mine,base))return theirs;
  if(mgSame(theirs,base)||mgSame(mine,theirs))return mine;
  if(mgObj(mine)&&mgObj(theirs)){
    const b=mgObj(base)?base:{},out={};
    new Set([...Object.keys(theirs),...Object.keys(mine)]).forEach(k=>{
      const v=merge3(b[k],mine[k],theirs[k],k);
      if(v!==undefined)out[k]=v;
    });
    return out;
  }
  if(Array.isArray(mine)&&Array.isArray(theirs)){
    const b=Array.isArray(base)?base:[];
    // The Starting XI: every place in the list is a position on the pitch.
    if(name==='picks')return mgByPlace(b,mine,theirs);
    return mgList(b,mine,theirs);
  }
  return mine;
}
function mgByPlace(b,m,t){
  return Array.from({length:Math.max(m.length,t.length)},(_,i)=>{const v=merge3(b[i],m[i],t[i]);return v===undefined?null:v;});
}
// For each item of a: its place in b, or -1 (longest common subsequence).
function mgMatch(a,b){
  const x=a.map(mgKey),y=b.map(mgKey);
  const L=x.map(()=>new Array(y.length+1).fill(0));L.push(new Array(y.length+1).fill(0));
  for(let i=x.length-1;i>=0;i--)for(let j=y.length-1;j>=0;j--)
    L[i][j]=x[i]===y[j]?L[i+1][j+1]+1:Math.max(L[i+1][j],L[i][j+1]);
  const at=x.map(()=>-1);
  for(let i=0,j=0;i<x.length&&j<y.length;){
    if(x[i]===y[j]){at[i++]=j++;}
    else if(L[i+1][j]>=L[i][j+1])i++;else j++;
  }
  return at;
}
function mgList(b,m,t){
  const inM=mgMatch(b,m),inT=mgMatch(b,t),out=[];
  let i=0,j=0,k=0;                       // how far b, m and t are used up
  for(let n=0;n<=b.length;n++){
    // Stop at items nobody touched; merge what lies between two of them.
    if(n<b.length&&(inM[n]<0||inT[n]<0))continue;
    const me=n<b.length?inM[n]:m.length,te=n<b.length?inT[n]:t.length;
    out.push(...mgPart(b.slice(i,n),m.slice(j,me),t.slice(k,te)));
    if(n<b.length)out.push(b[n]);
    i=n+1;j=me+1;k=te+1;
  }
  return out;
}
function mgPart(b,m,t){
  if(mgSame(m,b))return t;
  if(mgSame(t,b)||mgSame(m,t))return m;
  if(b.length){
    if(b.length===m.length&&b.length===t.length)return mgByPlace(b,m,t);
    // One side only added items around what the other side changed.
    const find=l=>l.findIndex((_,s)=>s+b.length<=l.length&&mgSame(l.slice(s,s+b.length),b));
    let s=find(t);if(s>=0)return [...t.slice(0,s),...m,...t.slice(s+b.length)];
    s=find(m);if(s>=0)return [...m.slice(0,s),...t,...m.slice(s+b.length)];
  }
  // Both added or rewrote: keep the other person's new items, then mine.
  const known=new Set([...b,...m].map(mgKey));
  return [...t.filter(v=>!known.has(mgKey(v))),...m];
}
if(typeof module!=='undefined')module.exports={merge3};
