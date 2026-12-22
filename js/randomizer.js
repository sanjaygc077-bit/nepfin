// ============================================================
// CUP TEAM RANDOMIZER (Cup > Squads)
// Pick who is playing, then share them out between the captains:
//   whole pool      everyone is drawn at once
//   round by round  the captains agree on one player each of a similar
//                   level, the draw decides who goes where, and repeat
// Players drawn in a round stay with their captain: later rounds and
// randomizing "everyone left" only place the others. Moving them takes Undo,
// "Start over" or taking them out of the pool.
// Nothing reaches the cup squads until "Save squads". The draw is kept on this
// device, so closing the popup, a page reload or saving part-way doesn't lose it.
// Uses the squad helpers in js/app.js.
// ============================================================
// step: 'pool' | 'draw'      mode: 'whole' | 'rounds'
// caps: {A:entry}            pool: [entry]   (captains are not in the pool)
// draws: [{A:[entry],..}]    picks: [key]    (chosen for the next round)
//        rest:true on a draw that shuffled everyone left instead of a round
// saved: what the cup squads looked like when this draw was last saved
let _rz=null;

function rzTeamIds(){return IDS.slice(0,tour.num_teams);}
function rzKey(x){return x.id||'guest:'+x.name.trim().toLowerCase();}
function rzStoreKey(){return 'cs_randomizer_'+tour.id;}
function rzLineup(){return rzTeamIds().map(teamName).join('|');}
function rzStore(){try{localStorage.setItem(rzStoreKey(),JSON.stringify(_rz));}catch(e){}}
// Same players in the same teams? (ignores order and other details)
function rzSignature(squads){return IDS.map(id=>((squads||{})[id]||[]).map(rzKey).sort().join()).join('|');}
function rzForget(){try{localStorage.removeItem(rzStoreKey());}catch(e){}}

function rzFresh(){
  const roster=_players.map(p=>({id:p.id,name:p.name}));
  const caps={};
  rzTeamIds().forEach(id=>{
    const hit=[squadOf(id),roster].map(l=>l[captainIndex(id,l)]).find(Boolean);
    if(hit&&!Object.values(caps).some(c=>rzKey(c)===rzKey(hit)))caps[id]={...hit};
  });
  const capKeys=Object.values(caps).map(rzKey);
  const pool=rzTeamIds().flatMap(squadOf).filter(x=>!capKeys.includes(rzKey(x)))
    .map(({id,name})=>id?{id,name}:{name});
  return {lineup:rzLineup(),step:'pool',mode:null,caps,pool,draws:[],picks:[]};
}
function openRandomizer(){if(!requireEditor())return;
  _rz=null;
  try{_rz=JSON.parse(localStorage.getItem(rzStoreKey()));}catch(e){}
  // A draw made for other captains no longer fits this cup, and one that was
  // saved is out of date once somebody has edited the squads by hand.
  if(!_rz||_rz.lineup!==rzLineup()||(_rz.saved&&_rz.saved!==rzSignature(tour.squads)))_rz=rzFresh();
  renderRandomizer();
}
function closeRandomizer(){
  _rz=null;
  const el=document.getElementById('rz-modal');if(el)el.style.display='none';
}
// From a draw: back to the same players with nobody placed. From the player
// list: nobody picked either.
function rzStartOver(){
  const drawn=_rz.draws.length>0,inDraw=_rz.step==='draw';
  if((drawn||_rz.pool.length)&&!confirm(inDraw?'Clear this draw and start over with the same players?':'Start over with nobody picked?'+(drawn?' This also clears the draw.':'')))return;
  const pool=inDraw?_rz.pool:[],caps=inDraw?_rz.caps:null;
  _rz=rzFresh();_rz.pool=pool;
  if(caps)_rz.caps=caps;
  renderRandomizer();
  document.getElementById('rz-modal').scrollTop=0;
}
// Empties the squads saved in the cup; the draw on screen stays.
async function rzDeleteSaved(){
  if(!await deleteSquads()||!_rz)return;
  delete _rz.saved;
  renderRandomizer();
}

// ---- The draw ----
// Players taken out of the pool after being drawn drop out of their team.
function rzTeams(){
  const inPool=new Set(_rz.pool.map(rzKey)),out={};
  rzTeamIds().forEach(id=>{
    out[id]=_rz.caps[id]?[{x:_rz.caps[id],round:0}]:[];
    _rz.draws.forEach((d,i)=>(d[id]||[]).forEach(x=>{if(inPool.has(rzKey(x)))out[id].push({x,round:i+1});}));
  });
  return out;
}
function rzLeft(){
  const placed=new Set(Object.values(rzTeams()).flat().map(({x})=>rzKey(x)));
  return _rz.pool.filter(x=>!placed.has(rzKey(x)));
}
// Shares players out at random. One each when there is exactly one per
// captain; otherwise the smallest team is always next, so sizes never differ
// by more than one and chance decides who gets the extra player.
function rzDeal(list,rest){
  const ids=rzTeamIds(),teams=rzTeams(),out={},size={};
  ids.forEach(id=>{out[id]=[];size[id]=teams[id].length;});
  const oneEach=list.length===ids.length;
  shuffled(list).forEach(x=>{
    const count=id=>oneEach?out[id].length:size[id];
    const least=Math.min(...ids.map(count));
    const id=shuffled(ids.filter(t=>count(t)===least))[0];
    out[id].push(x);size[id]++;
  });
  if(rest)out.rest=true;
  _rz.draws.push(out);_rz.picks=[];
}
function rzRoundCount(){return _rz.draws.filter(d=>!d.rest).length;}
// Everyone in one draw who is still playing.
function rzDrawn(d){
  const inPool=new Set(_rz.pool.map(rzKey));
  return rzTeamIds().flatMap(id=>d[id]||[]).filter(x=>inPool.has(rzKey(x)));
}
function rzRoundSize(){return Math.min(rzTeamIds().length,rzLeft().length);}

function rzStart(mode){
  rzAddGuest();   // a name typed but not yet added still counts
  if(_rz.pool.length<rzTeamIds().length)return;
  const keep=_rz.mode==='rounds'&&_rz.draws.length;   // rounds already drawn stay
  if(mode==='rounds'&&!keep&&_rz.draws.length&&!confirm('Start the rounds from scratch? This clears the whole-pool shuffle.'))return;
  if(!keep){_rz.draws=[];_rz.mode=mode;}
  _rz.step='draw';_rz.picks=[];
  const left=mode==='whole'?rzLeft():[];
  if(left.length)rzDeal(left,!!keep);
  renderRandomizer(!keep||left.length>0);
}
function rzReshuffle(){_rz.draws=[];rzDeal(_rz.pool);renderRandomizer(true);}
function rzDrawRound(){
  const left=rzLeft(),picked=left.filter(x=>_rz.picks.includes(rzKey(x)));
  if(!picked.length||picked.length!==rzRoundSize())return;
  rzDeal(picked);renderRandomizer(true);
}
function rzDrawRest(){rzDeal(rzLeft(),true);renderRandomizer(true);}
function rzRestAgain(){rzDeal(rzDrawn(_rz.draws.pop()),true);renderRandomizer(true);}
function rzUndo(){_rz.draws.pop();_rz.picks=[];renderRandomizer();}
function rzBack(){_rz.step='pool';renderRandomizer();}

// ---- Choosing who plays ----
function rzTogglePool(pid){
  const at=_rz.pool.findIndex(x=>x.id===pid);
  if(at>=0)_rz.pool.splice(at,1);
  else{const p=_players.find(x=>x.id===pid);if(p)_rz.pool.push({id:p.id,name:p.name});}
  rzPoolChips();
}
function rzDropPool(i){_rz.pool.splice(i,1);rzPoolChips();}
function rzPickAll(on){
  const capKeys=Object.values(_rz.caps).map(rzKey);
  const keep=_rz.pool.filter(x=>!_players.some(p=>p.id===x.id));   // guests stay
  _rz.pool=on?keep.concat(_players.filter(p=>!capKeys.includes(p.id)).map(p=>({id:p.id,name:p.name}))):[];
  rzPoolChips();
}
function rzAddGuest(){
  const inp=document.getElementById('rz-guest'),name=inp?inp.value.trim():'';
  if(!name)return;
  const x={name},known=_rz.pool.concat(Object.values(_rz.caps));
  if(!known.some(k=>rzKey(k)===rzKey(x)))_rz.pool.push(x);
  inp.value='';
  renderRandomizer();   // the captain lists offer guests too
  document.getElementById('rz-guest').focus();
}
function rzSetCaptain(id,key){
  const all=rzCaptainChoices(),next=all.find(x=>rzKey(x)===key),was=_rz.caps[id];
  if(was)_rz.pool.push(was);   // still playing, just not captain
  delete _rz.caps[id];
  if(next){
    Object.keys(_rz.caps).forEach(t=>{if(rzKey(_rz.caps[t])===key)delete _rz.caps[t];});
    _rz.pool=_rz.pool.filter(x=>rzKey(x)!==key);
    _rz.caps[id]=next;
  }
  renderRandomizer();
}
function rzCaptainChoices(){
  const guests=_rz.pool.concat(Object.values(_rz.caps)).filter(x=>!_players.some(p=>p.id===x.id));
  return _players.map(p=>({id:p.id,name:p.name})).concat(guests).sort((a,b)=>a.name.localeCompare(b.name));
}

// ---- Drawing the popup ----
// Two roster players can share a name, so add what tells them apart.
function rzNote(x){
  if(!x.id)return 'guest';
  const p=squadPlayer(x),same=_players.filter(q=>q.name.trim().toLowerCase()===p.name.trim().toLowerCase());
  return same.length>1?(p.jersey_no!=null?'#'+p.jersey_no:p.position||''):'';
}
function rzChip(x,on,call,off){
  const note=rzNote(x);
  return `<button type="button" class="squad-chip ${on?'on':''}" aria-pressed="${on}" ${off?'disabled':''} onclick="${call}">${on?'✓ ':''}${esc(squadPlayer(x).name)}${note?` <small>${esc(note)}</small>`:''}</button>`;
}
function rzPlural(n,word){return n+' '+word+(n===1?'':'s');}

function renderRandomizer(fresh){
  let el=document.getElementById('rz-modal');
  if(!el){
    el=document.createElement('div');el.id='rz-modal';el.className='club-modal';
    el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');el.setAttribute('aria-label','Team randomizer');
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&_rz)closeRandomizer();});
    document.body.appendChild(el);
  }
  rzStore();
  const body=_rz.step==='pool'?rzPoolHTML():_rz.mode==='whole'?rzWholeHTML():rzRoundsHTML(fresh);
  el.innerHTML=`<div class="card rz-box ${fresh?'rz-fresh':''}">
    <div class="squad-hd"><span class="squad-title">🎲 Team randomizer</span><button type="button" class="rz-over" onclick="rzStartOver()">↻ Start over</button><button class="del" onclick="closeRandomizer()" aria-label="Close">✕</button></div>
    ${body}
    ${savedSquadCount()?'<div class="rz-links rz-end"><button type="button" onclick="rzDeleteSaved()">🗑 Delete the squads saved in the cup</button></div>':''}</div>`;
  el.style.display='flex';
  if(fresh)el.scrollTop=0;
  if(_rz.step==='pool')rzPoolChips();
  else if(_rz.mode==='rounds')rzRoundChips();
}

function rzPoolHTML(){
  const choices=rzCaptainChoices(),going=_rz.mode==='rounds'&&_rz.draws.length>0;
  const caps=rzTeamIds().map(id=>{
    const cur=_rz.caps[id]?rzKey(_rz.caps[id]):'';
    return `<div class="rz-cap">${teamBadge(id)}<span class="rz-cap-team">${esc(teamName(id))}</span>
      <select aria-label="Captain of ${esc(teamName(id))}" onchange="rzSetCaptain('${id}',this.value)"><option value="">No captain</option>
      ${choices.map(x=>{const k=rzKey(x),n=rzNote(x);return `<option value="${esc(k)}" ${k===cur?'selected':''}>${esc(squadPlayer(x).name)}${n?` (${esc(n)})`:''}</option>`;}).join('')}</select></div>`;
  }).join('');
  return `<div class="rz-label">Captains</div>
    <div class="rz-caps">${caps}</div>
    <div class="muted rz-help">Captains stay with their own team. To change the number of teams, use Setup.</div>
    <div class="rz-label">Who is playing? <span id="rz-count"></span></div>
    <input type="search" id="rz-find" aria-label="Find a player" placeholder="Find a player" oninput="rzPoolChips()">
    <div class="rz-links"><button type="button" onclick="rzPickAll(true)">Select everyone</button><button type="button" onclick="rzPickAll(false)">Clear</button></div>
    <div class="squad-picks" id="rz-picks"></div>
    <label for="rz-guest">Player from outside the club</label>
    <div class="squad-guest"><input type="text" id="rz-guest" maxlength="60" placeholder="Type their name, then Add" onkeydown="if(event.key==='Enter')rzAddGuest()">
      <button class="btn sm" onclick="rzAddGuest()">Add</button></div>
    <div class="muted rz-help" id="rz-ready"></div>
    <div class="rz-modes">
      <button class="rz-mode" onclick="rzStart('whole')"><b>${going?'Randomize everyone left':'Whole pool'}</b><span>${going?'Players already drawn stay with their captain. The others are shared out on top.':'Everyone is shared out at random in one go.'}</span></button>
      <button class="rz-mode" onclick="rzStart('rounds')"><b>${going?'Continue the rounds':'Round by round'}</b><span>Captains choose ${rzTeamIds().length} players of a similar level, the draw gives one to each, then repeat.</span></button>
    </div>`;
}
function rzPoolChips(){
  rzStore();
  const q=document.getElementById('rz-find').value.trim().toLowerCase();
  const hit=x=>squadPlayer(x).name.toLowerCase().includes(q);
  const capKeys=Object.values(_rz.caps).map(rzKey);
  const guests=_rz.pool.map((x,i)=>({x,i})).filter(({x})=>!_players.some(p=>p.id===x.id)&&hit(x))
    .map(({x,i})=>rzChip(x,true,`rzDropPool(${i})`));
  const roster=_players.filter(p=>!capKeys.includes(p.id)&&hit(p)).sort((a,b)=>a.name.localeCompare(b.name))
    .map(p=>rzChip(p,_rz.pool.some(x=>x.id===p.id),`rzTogglePool('${p.id}')`));
  document.getElementById('rz-picks').innerHTML=guests.concat(roster).join('')||'<div class="squad-none">No player found</div>';
  const n=_rz.pool.length,t=rzTeamIds().length,total=n+capKeys.length,low=Math.floor(total/t);
  document.getElementById('rz-count').textContent=n+' picked';
  document.getElementById('rz-ready').textContent=n<t?`Pick at least ${t} players to start.`
    :`${rzPlural(n,'player')}${capKeys.length?' and '+rzPlural(capKeys.length,'captain'):''}: ${total%t?low+' or '+(low+1):low} in each team.`;
  document.querySelectorAll('.rz-mode').forEach(b=>b.disabled=n<t);
}

function rzTeamsHTML(){
  const teams=rzTeams(),last=_rz.draws.length;
  let r=0;const tags=_rz.draws.map(d=>d.rest?'':'R'+(++r));
  return `<div class="rz-teams ${rzTeamIds().length===4?'rz-four':''}">${rzTeamIds().map(id=>`<div class="rz-team">
    <div class="rz-team-hd">${teamBadge(id)}<b>${esc(teamName(id))}</b><span class="player-meta">${teams[id].length}</span></div>
    ${teams[id].map(({x,round},i)=>`<div class="rz-row ${round===last&&round?'rz-new':''}" style="--i:${i}"><span>${esc(squadPlayer(x).name)}${rzNote(x)?` <small>${esc(rzNote(x))}</small>`:''}</span>
      ${round===0?'<span class="squad-cap">Captain</span>':_rz.mode==='rounds'?`<small>${tags[round-1]}</small>`:''}</div>`).join('')||'<div class="squad-none">No players yet</div>'}
  </div>`).join('')}</div>`;
}
function rzSaveHTML(){return `<button class="btn" id="rz-save" onclick="rzSave()">Save squads</button>`;}

function rzWholeHTML(){
  return `<div class="muted rz-help">Shuffle as often as you like. Nothing changes in the cup until you save.</div>
    ${rzTeamsHTML()}
    <div class="row2"><button class="btn squad-cancel" onclick="rzReshuffle()">Shuffle again</button>${rzSaveHTML()}</div>
    ${rzEndLinks()}`;
}
function rzEndLinks(){return '<div class="rz-links rz-end"><button type="button" onclick="rzBack()">Change players</button></div>';}

function rzRoundsHTML(fresh){
  const left=rzLeft(),n=rzRoundCount(),t=rzTeamIds().length,size=rzRoundSize();
  const last=_rz.draws[_rz.draws.length-1];
  const result=last&&fresh?`<div class="rz-result"><div class="rz-label">${last.rest?'Everyone else':`Round ${n} result`}</div>
    ${rzTeamIds().map((id,i)=>`<div class="rz-row rz-new" style="--i:${i}"><span>${esc(teamName(id))}</span><b>${last[id].map(x=>esc(squadPlayer(x).name)).join(', ')||'No player this time'}</b></div>`).join('')}</div>`:'';
  const pick=left.length?`<div class="rz-label">Round ${n+1} <span id="rz-count"></span></div>
    <div class="muted rz-help">${left.length>=t?`Captains: agree on ${t} players of a similar level. The draw gives one to each of you.`
      :`Only ${rzPlural(left.length,'player')} left, so not every team gets one this round. The smallest teams go first and the draw decides the rest.`}</div>
    <div class="squad-picks" id="rz-picks"></div>
    <button class="btn" id="rz-draw" onclick="rzDrawRound()">🎲 Draw round ${n+1}</button>
    ${left.length>size?`<button class="btn squad-cancel rz-rest" onclick="rzDrawRest()">🎲 Randomize everyone left (${left.length})</button>
      ${n?'<div class="muted rz-help">Players already drawn stay with their captain. The others are added on top.</div>':''}`:''}`
    :`<div class="rz-done">Everyone has a team.</div>
      ${last&&last.rest?`<button class="btn squad-cancel rz-rest" onclick="rzRestAgain()">Randomize the rest again</button>
        <div class="muted rz-help">${n?`Players from the ${n===1?'round':n+' rounds'} stay with their captain.`:'Only this shuffle changes.'}</div>`:''}`;
  return `${result}${pick}
    <div class="rz-label">Teams so far</div>
    ${rzTeamsHTML()}
    ${left.length&&last?`<div class="muted rz-help">${rzPlural(left.length,'player')} not in a team yet.</div>`:''}
    ${last?`<div class="row2"><button class="btn squad-cancel" onclick="rzUndo()">Undo ${last.rest?'randomize':'round '+n}</button>${rzSaveHTML()}</div>`:''}
    ${rzEndLinks()}`;
}
function rzRoundChips(){
  const box=document.getElementById('rz-picks');if(!box)return;
  rzStore();
  const left=rzLeft(),size=rzRoundSize();
  if(left.length===size)_rz.picks=left.map(rzKey);   // nothing to choose between
  const full=_rz.picks.length>=size;
  box.innerHTML=left.map((x,i)=>({x,i})).sort((a,b)=>squadPlayer(a.x).name.localeCompare(squadPlayer(b.x).name))
    .map(({x,i})=>{const on=_rz.picks.includes(rzKey(x));return rzChip(x,on,`rzTogglePick(${i})`,full&&!on);}).join('');
  document.getElementById('rz-count').textContent=`${_rz.picks.length} of ${size} chosen`;
  document.getElementById('rz-draw').disabled=!full;
}
function rzTogglePick(i){
  const k=rzKey(rzLeft()[i]),at=_rz.picks.indexOf(k);
  if(at>=0)_rz.picks.splice(at,1);else _rz.picks.push(k);
  rzRoundChips();
}

async function rzSave(){if(!requireEditor())return;
  const left=rzLeft().length,btn=document.getElementById('rz-save');
  const squads={};
  Object.entries(rzTeams()).forEach(([id,list])=>{
    squads[id]=list.map(({x,round})=>{
      const out=x.id?{id:x.id,name:squadPlayer(x).name}:{name:x.name};
      if(round===0)out.captain=true;
      return out;
    });
  });
  btn.disabled=true;
  // Check what is saved now, not what this page loaded earlier.
  const cur=await supa.from('tournaments').select('*').eq('id',tour.id).single();
  let error=cur.error;
  if(!error){
    // No need to ask when all that's there is this same draw, saved earlier.
    const had=_rz.saved&&_rz.saved===rzSignature(cur.data.squads)?0:Object.values(cur.data.squads||{}).flat().length;
    const ask=[left?rzPlural(left,'player')+' will be left without a team.':'',had?'This replaces the cup squads saved now ('+rzPlural(had,'player')+').':''].filter(Boolean);
    if(ask.length&&!confirm(ask.join('\n')+'\n\nSave these squads?')){btn.disabled=false;return;}
    const res=await supa.from('tournaments').update({squads}).eq('id',tour.id).select('id');
    error=res.error||(res.data&&res.data.length?null:{message:'You may have been signed out. Sign in again and retry; your draw is kept.'});
  }
  if(error){
    btn.disabled=false;
    alert('Could not save the squads.\n\n'+(error.message||''));
    return;
  }
  tour.squads=squads;
  _rz.saved=rzSignature(squads);rzStore();   // reopening carries on from here
  closeRandomizer();
  renderSquads();
}
