// ============================================================
// CUP FORMATS (Cup > Setup, and the knockout rounds everywhere)
//   league     everyone plays everyone, then the table decides or the top
//              teams play knockouts
//   groups     a league in each group, the best of each go to the knockouts
//   knockout   lose and you are out, from the first match
// The format is saved in tournaments.format (migrations/schema-tournament.sql
// describes it). The database adds each knockout match when its two teams are
// known (migrations/schema-knockouts.sql); this file only shows them.
// ============================================================
const KO_STAGES=[['r32','First round'],['r16','Round of 16'],['quarter','Quarter-final'],['semi','Semi-final'],['third','3rd place play-off'],['final','Final']];
const KO_BY_SIZE={2:'final',4:'semi',8:'quarter',16:'r16',32:'r32'};
const MAX_GROUPS=6;
const stageLabel=s=>(KO_STAGES.find(([k])=>k===s)||['','Knockout'])[1];
const range=n=>Array.from({length:n},(_,i)=>i+1);
const teamIds=n=>IDS.slice(0,n);

// ---- The format of the cup on screen ----
// Whatever is saved, only known kinds, group numbers and slots get through.
let _fmt=null;
function readFormat(cup){
  const f=(cup&&cup.format)||{},type=['groups','knockout'].includes(f.type)?f.type:'league';
  const slot=s=>/^([1-9]\d?\.[1-9]|[A-T])$/.test(s)?s:null;
  const groups={};
  teamIds(cup.num_teams).forEach(id=>{
    const g=type==='groups'?parseInt((f.groups||{})[id],10):1;
    groups[id]=g>=1&&g<=MAX_GROUPS?g:1;
  });
  return {type,groups,count:Math.max(...Object.values(groups)),
    bracket:(Array.isArray(f.bracket)?f.bracket.slice(0,32):['1.1','2.1']).map(slot),
    third:f.third===undefined?['3.1','4.1']:Array.isArray(f.third)?f.third.map(slot):f.third===true,
    through:parseInt(f.through,10)||2,order:Array.isArray(f.order)?f.order.map(slot):[]};
}
function cupGroups(){return _fmt.count;}
function groupOf(id){return _fmt.groups[id]||1;}
function groupTeams(groups,g){return Object.keys(groups).filter(id=>groups[id]===g);}
// How many places in the table lead to the knockouts.
function placesThrough(){return Math.max(0,..._fmt.bracket.filter(s=>s&&s.includes('.')).map(s=>parseInt(s,10)));}

// ---- Fixtures ----
// Every pair of these teams once, round by round: [[['A','D'],['B','C']],…]
function roundRobin(ids){
  const a=ids.slice(),rounds=[];
  if(a.length%2===1)a.push(null);
  const sz=a.length;
  for(let r=0;r<sz-1;r++){
    const pairs=[];
    for(let i=0;i<sz/2;i++){const h=a[i],aw=a[sz-1-i];if(h!==null&&aw!==null)pairs.push([h,aw]);}
    rounds.push(pairs);
    a.splice(1,0,a.pop());
  }
  return rounds;
}
// All league or group matches in playing order; the groups take turns.
function fixturePairs(f){
  if(f.type==='knockout')return [];
  const all=range(f.count).map(g=>roundRobin(groupTeams(f.groups,g))),pairs=[];
  for(let r=0;r<Math.max(...all.map(x=>x.length));r++)all.forEach(x=>pairs.push(...(x[r]||[])));
  return pairs;
}

// ---- Brackets ----
// Where the 1st, 2nd, 3rd… best team starts, so the best meet as late as
// possible: 8 teams give 1,8,4,5,2,7,3,6 and neighbours play each other.
function seedOrder(size){
  let a=[1];
  while(a.length<size){const n=a.length*2+1;a=a.flatMap(x=>[x,n-x]);}
  return a;
}
function bracketSize(n){let s=1;while(s<n)s*=2;return s;}
// Best first. The places left over (null) go to the first in the list, who
// skip the first round.
function toBracket(list){return seedOrder(bracketSize(list.length)).map(s=>list[s-1]||null);}
// Group winners first. The others are lined up so that teams from one group
// meet again as late as possible.
function groupBracket(count,through){
  const list=range(count).map(g=>'1.'+g);
  const at=seedOrder(bracketSize(count*through));
  const orders=l=>l.length<2?[l]:l.flatMap((x,i)=>orders([...l.slice(0,i),...l.slice(i+1)]).map(r=>[x,...r]));
  const all=orders(range(count));
  const cost=l=>{
    let sum=0;
    l.forEach((a,i)=>l.slice(0,i).forEach((b,j)=>{
      if(a.split('.')[1]!==b.split('.')[1])return;
      let x=at.indexOf(i+1),y=at.indexOf(j+1),round=0;
      while(x!==y){x>>=1;y>>=1;round++;}
      sum+=Math.pow(8,-round);
    }));
    return sum;
  };
  for(let p=2;p<=through;p++){
    let best=null,low=Infinity;
    all.forEach(o=>{const l=list.concat(o.map(g=>p+'.'+g)),c=cost(l);if(c<low-1e-12){low=c;best=l;}});
    list.splice(0,list.length,...best);
  }
  return toBracket(list);
}

const ordinal=n=>n+(['th','st','nd','rd'][n]||'th');
function slotLabel(slot,rows){
  if(!slot.includes('.'))return teamName(slot);
  const [place,g]=slot.split('.').map(Number);
  if(_fmt.type==='groups')return `${ordinal(place)} in Group ${g}`;
  return rows[place-1]&&rows.some(r=>r.p>0)?teamName(rows[place-1].id):`${ordinal(place)} in the table`;
}
// Every knockout match of this cup in playing order, also those whose teams
// aren't known yet: [{stage,title,m,home,away}], m = the match once it exists.
function knockoutPlan(){
  const find=(stage,slot)=>tMatches.find(m=>m.stage===stage&&(m.slot||1)===slot);
  const rows=_fmt.type==='league'?computeStandings():[];
  const plan=[],losers=[];
  const add=(stage,m,title,home,away)=>plan.push({stage,m,title,home:m?teamName(m.home_team):home,away:m?teamName(m.away_team):away});
  let cur=_fmt.bracket.map(s=>s&&slotLabel(s,rows));
  while(cur.length>1){
    const stage=KO_BY_SIZE[cur.length],next=[];
    if(!stage)return [];
    if(stage==='final'){
      const two=Array.isArray(_fmt.third)?(teamIds(tour.num_teams).length>=4?_fmt.third.map(s=>s&&slotLabel(s,rows)):[]):_fmt.third?losers:[];
      const m=find('third',1);
      if(m||(two.length===2&&two.every(Boolean)))add('third',m,stageLabel('third'),two[0],two[1]);
    }
    const real=range(cur.length/2).filter(i=>cur[i*2-2]&&cur[i*2-1]).length;
    let no=0;
    for(let i=1;i<=cur.length/2;i++){
      const a=cur[i*2-2],b=cur[i*2-1];
      if(!a||!b){next.push(a||b);continue;}
      const m=find(stage,i),title=stageLabel(stage)+(real>1?(stage==='r16'||stage==='r32'?', match ':' ')+(++no):''),w=m&&knockoutWinner(m);
      add(stage,m,title,a,b);
      next.push(w?teamName(w):'Winner of '+title);
      if(stage==='semi')losers.push(w?teamName(w===m.home_team?m.away_team:m.home_team):'Loser of '+title);
    }
    cur=next;
  }
  return plan;
}
function koTitle(m){const x=knockoutPlan().find(k=>k.m===m);return x?x.title:stageLabel(m.stage);}

// Read-only list of the knockout rounds, on the Table tab.
function knockoutHTML(){
  const plan=knockoutPlan();
  if(!plan.length)return '';
  const line=x=>{
    const m=x.m,done=m&&isPlayed(m),w=m&&knockoutWinner(m);
    const side=(id,label)=>`<span class="ko-team ${w&&w===id?'won':''}">${m?teamLink(id):esc(label)}</span>`;
    const pens=done&&m.pens_home!=null&&m.pens_away!=null&&m.home_goals===m.away_goals?`<small>pens ${esc(m.pens_home)}–${esc(m.pens_away)}</small>`:'';
    return `<div class="ko-row"><div class="player-meta">${esc(x.title)}</div><div class="ko-line">${side(m&&m.home_team,x.home)}
      <b class="ko-score">${done?`${esc(m.home_goals)} – ${esc(m.away_goals)}`:'v'}${pens}</b>${side(m&&m.away_team,x.away)}</div></div>`;
  };
  const fin=tMatches.find(m=>m.stage==='final'),w=fin&&knockoutWinner(fin);
  const level=tMatches.some(m=>isKnockout(m)&&isPlayed(m)&&!knockoutWinner(m));
  return `<div class="card"><div class="card-hd">🏆 Knockout</div>${plan.map(line).join('')}
    ${w?`<div class="card-hd" style="margin:16px 0 0">🏆 Champion: ${esc(teamName(w))}${fin.home_goals===fin.away_goals?' <span class="pen-tag">(on pens)</span>':''}</div>`
      :`<div class="muted" style="margin-top:10px">${level?'A match ended level: a coach or admin enters the penalty shootout on the Scores tab.'
        :'Enter knockout scores on the Scores tab. Each match opens there once both teams are known.'}</div>`}</div>`;
}

// ---- Setup ----
// What is chosen in Setup but not saved yet.
//   decide  league: 1 = the table, 2 = a final, 4 = semi-finals, 8 = quarter-finals
//   order   straight knockout: best first; the first ones may skip a round
let setupF={type:'league',count:2,through:2,decide:2,third:true,groups:{},order:[],picked:false};
function loadSetupFormat(){
  setupF={type:_fmt.type,count:Math.max(2,_fmt.count),through:_fmt.through,decide:_fmt.type==='league'?_fmt.bracket.length:2,
    third:!!_fmt.third,groups:_fmt.type==='groups'?{..._fmt.groups}:{},order:_fmt.order.filter(Boolean),
    picked:!!(tour.format&&tour.format.type)};
  fitSetup();
}
function maxGroups(){return Math.min(MAX_GROUPS,Math.floor(setupNum/3));}
// From each group: not everyone, and no more than 16 in all.
function maxThrough(){return Math.min(4,Math.floor(setupNum/setupF.count)-1,Math.floor(16/setupF.count));}
// Makes the choices fit the number of teams.
function fitSetup(){
  const f=setupF,ids=teamIds(setupNum),limit=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  if(f.type==='groups'&&maxGroups()<2)f.type='league';
  f.count=limit(f.count,2,Math.max(2,maxGroups()));
  f.through=limit(f.through,1,Math.max(1,maxThrough()));
  while(f.decide>1&&f.decide>=setupNum)f.decide/=2;
  // Teams without a group join the smallest one.
  const old=f.groups;f.groups={};
  const size=g=>ids.filter(id=>f.groups[id]===g).length;
  ids.forEach(id=>{if(old[id]<=f.count)f.groups[id]=old[id];});
  ids.forEach(id=>{if(!f.groups[id])f.groups[id]=range(f.count).sort((a,b)=>size(a)-size(b)||a-b)[0];});
  f.order=[...new Set(f.order.concat(ids))].filter(id=>ids.includes(id));
}
function setSetupCount(n){
  setupNum=n;
  // Until someone picks a format: groups once a full league gets too long.
  if(!setupF.picked){setupF.type=n>=8?'groups':'league';setupF.count=n>=16?4:2;setupF.through=2;setupF.groups={};}
  fitSetup();renderSetup();
}
function setSetupType(t){setupF.type=t;setupF.picked=true;fitSetup();renderSetup();}
function setSetupField(k,v){
  setupF[k]=v;setupF.picked=true;
  if(k==='count')setupF.groups={};
  fitSetup();renderSetup();
}
function setSetupGroup(id,g){setupF.groups[id]=g;setupF.picked=true;renderSetup();}
function drawSetup(){
  const ids=shuffled(teamIds(setupNum));
  if(setupF.type==='groups')ids.forEach((id,i)=>{setupF.groups[id]=i%setupF.count+1;});else setupF.order=ids;
  renderSetup();
}
// Putting a team somewhere moves the team that was there to its old place.
function setSetupOrder(i,id){
  const o=setupF.order,at=o.indexOf(id);
  o[at]=o[i];o[i]=id;
  renderSetup();
}
// The format as it is saved with the fixtures.
function setupFormat(){
  const f=setupF;
  if(f.type==='knockout')return {type:f.type,order:f.order,bracket:toBracket(f.order),third:f.third||null};
  if(f.type==='groups'){
    const bracket=groupBracket(f.count,f.through);
    return {type:f.type,groups:f.groups,through:f.through,bracket,third:!f.third?null:bracket.length===2?['2.1','2.2']:true};
  }
  const third=!f.third||f.decide===1?null:f.decide===2?(setupNum>=4?['3.1','4.1']:null):true;
  return {type:f.type,bracket:f.decide===1?[]:toBracket(range(f.decide).map(p=>p+'.1')),third};
}
function setupProblem(){
  if(setupF.type!=='groups')return '';
  const need=Math.max(2,setupF.through);
  const g=range(setupF.count).find(g=>groupTeams(setupF.groups,g).length<need);
  return g?`Group ${g} needs at least ${need} teams.`:'';
}
function setupTeamName(id){return (setupNames[id]||'').trim()||'Team '+id;}
function plural(n,one,many){return n+' '+(n===1?one:many||one+'s');}

function renderSetup(){
  const os=document.getElementById('t-open-scores');if(os)os.checked=!!(CLUB&&CLUB.open_scores);
  const f=setupF,btn=(on,call,label)=>`<button type="button" class="count-btn ${on?'on':''}" aria-pressed="${on}" onclick="${call}">${label}</button>`;
  document.getElementById('t-count-grid').innerHTML=range(IDS.length).filter(n=>n>=3).map(n=>btn(n===setupNum,`setSetupCount(${n})`,n)).join('');
  const types=[['league','Everyone plays everyone','One table. Best for small cups.'],
    ['groups','Groups, then knockouts','A small table in each group. The best go on.'],
    ['knockout','Straight knockout','Lose and you are out. The fewest matches.']];
  document.getElementById('t-format').innerHTML=types.filter(([t])=>t!=='groups'||maxGroups()>=2)
    .map(([t,name,note])=>btn(t===f.type,`setSetupType('${t}')`,`<b>${name}</b><span>${note}</span>`)).join('');
  const pick=(label,k,opts)=>`<div><label for="t-f-${k}">${label}</label><select id="t-f-${k}" onchange="setSetupField('${k}',Number(this.value))">
    ${opts.map(([v,t])=>`<option value="${v}" ${v===f[k]?'selected':''}>${t}</option>`).join('')}</select></div>`;
  const decide=[[1,'The table'],[2,'Final between the top 2'],[4,'Top 4 play semi-finals'],[8,'Top 8 play quarter-finals']].filter(([v])=>v<setupNum);
  document.getElementById('t-format-more').innerHTML=(f.type==='groups'?`<div class="row2">${pick('Number of groups','count',range(maxGroups()).slice(1).map(g=>[g,g]))}
      ${pick('Who goes on','through',range(maxThrough()).map(t=>[t,t===1?'The winner':'The top '+t]))}</div>`
    :f.type==='league'?pick('What decides the champion','decide',decide):'')
    +(f.type==='league'&&(f.decide===1||setupNum<4)?'':`<label class="check-row"><input type="checkbox" ${f.third?'checked':''} onchange="setSetupField('third',this.checked)"> Play for 3rd place</label>`);
  const name=id=>`<div class="tname-row">${teamBadge(id)}<input type="text" style="margin:0" aria-label="Name of team ${id}" value="${esc(setupNames[id]!==undefined?setupNames[id]:'Team '+id)}" oninput="setupNames['${id}']=this.value;renderSetupMatches()">
    ${f.type==='groups'?`<select class="tname-pick" aria-label="Group of team ${id}" onchange="setSetupGroup('${id}',Number(this.value))">${range(f.count).map(g=>`<option value="${g}" ${g===f.groups[id]?'selected':''}>Group ${g}</option>`).join('')}</select>`:''}</div>`;
  document.getElementById('t-team-names').innerHTML=f.type==='groups'
    ?range(f.count).map(g=>{const ids=groupTeams(f.groups,g);return `<div class="scorers-hd tname-group">Group ${g} · ${plural(ids.length,'team')}</div>${ids.map(name).join('')}`;}).join('')
    :teamIds(setupNum).map(name).join('');
  document.getElementById('t-draw-groups').hidden=f.type!=='groups';
  renderSetupMatches();
}
// Who meets whom first in a straight knockout, and how many matches it makes.
function renderSetupMatches(){
  const f=setupF,card=document.getElementById('t-first-card');
  card.hidden=f.type!=='knockout';
  if(f.type==='knockout'){
    const b=toBracket(f.order);
    const pick=id=>`<select aria-label="Team" onchange="setSetupOrder(${f.order.indexOf(id)},this.value)">${teamIds(setupNum).map(t=>`<option value="${t}" ${t===id?'selected':''}>${esc(setupTeamName(t))}</option>`).join('')}</select>`;
    const pairs=range(b.length/2).map(i=>[b[i*2-2],b[i*2-1]]);
    const skip=pairs.filter(p=>!p[1]);
    document.getElementById('t-first').innerHTML=pairs.filter(p=>p[1]).map(p=>`<div class="ko-pick">${pick(p[0])}<span class="vs-dot">v</span>${pick(p[1])}</div>`).join('')
      +(skip.length?`<div class="scorers-hd tname-group">Straight to the next round</div><div class="ko-skip">${skip.map(p=>pick(p[0])).join('')}</div>`:'');
  }
  const save=setupFormat(),first=fixturePairs({type:f.type,groups:f.type==='groups'?f.groups:Object.fromEntries(teamIds(setupNum).map(id=>[id,1])),count:f.type==='groups'?f.count:1}).length;
  const inKo=save.bracket.filter(Boolean).length,ko=Math.max(0,inKo-1)+(Array.isArray(save.third)||(save.third&&inKo>=4)?1:0);
  const bad=setupProblem();
  document.getElementById('t-format-sum').innerHTML=bad?`<b class="t-bad">${bad}</b>`
    :`<b>${plural(first+ko,'match','matches')}</b>${first&&ko?`: ${first} in the ${f.type==='groups'?'groups':'league'}, ${ko} in the knockouts`:''}.${f.type!=='knockout'&&inKo&&inKo<save.bracket.length?` ${plural(save.bracket.length-inKo,'team')} skip${save.bracket.length-inKo===1?'s':''} the first knockout round.`:''}`;
}
