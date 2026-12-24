let supa=null,isSignup=false;
const IDS=[...'ABCDEFGHIJKLMNOPQRST'];   // cup teams; schema-knockouts.sql has the same 20
const ROSTER_TEAMS=IDS.slice(0,7);         // the club's own practice teams on the roster
let tour=null,tMatches=[],tGoals=[],setupNum=4,setupNames={},tHistory=[];
let _players=[],_payments=[],_editId=null;
let _settings={};
// Each formation = a list of slots: [roleLabel, x%, y%] on the pitch (GK at bottom).
// 11-a-side formations have 11 slots; 8-a-side formations have 8 slots.
const FORMATIONS={
  '4-4-2':[['GK',50,90],['DEF',20,72],['DEF',40,72],['DEF',60,72],['DEF',80,72],['MID',20,50],['MID',40,50],['MID',60,50],['MID',80,50],['FWD',35,27],['FWD',65,27]],
  '4-3-3':[['GK',50,90],['DEF',20,72],['DEF',40,72],['DEF',60,72],['DEF',80,72],['MID',28,50],['MID',50,50],['MID',72,50],['FWD',22,27],['FWD',50,23],['FWD',78,27]],
  '3-5-2':[['GK',50,90],['DEF',30,73],['DEF',50,73],['DEF',70,73],['MID',12,52],['MID',31,52],['MID',50,52],['MID',69,52],['MID',88,52],['FWD',38,27],['FWD',62,27]],
  '4-2-3-1':[['GK',50,90],['DEF',20,74],['DEF',40,74],['DEF',60,74],['DEF',80,74],['MID',35,58],['MID',65,58],['AM',25,40],['AM',50,40],['AM',75,40],['FWD',50,22]],
  '5-3-2':[['GK',50,90],['DEF',12,74],['DEF',31,74],['DEF',50,74],['DEF',69,74],['DEF',88,74],['MID',30,52],['MID',50,52],['MID',70,52],['FWD',38,28],['FWD',62,28]],
  // ---- 8-a-side (8v8): 1 GK + 7 outfield ----
  '3-3-1':[['GK',50,90],['DEF',25,72],['DEF',50,72],['DEF',75,72],['MID',25,50],['MID',50,50],['MID',75,50],['FWD',50,27]],
  '2-3-2':[['GK',50,90],['DEF',33,73],['DEF',67,73],['MID',25,50],['MID',50,50],['MID',75,50],['FWD',35,27],['FWD',65,27]],
  '3-2-2':[['GK',50,90],['DEF',25,73],['DEF',50,73],['DEF',75,73],['MID',35,50],['MID',65,50],['FWD',35,27],['FWD',65,27]],
  '2-4-1':[['GK',50,90],['DEF',33,73],['DEF',67,73],['MID',15,50],['MID',38,50],['MID',62,50],['MID',85,50],['FWD',50,27]]
};
// Which formations belong to each team size (drives the grouped dropdown).
const FORMATION_GROUPS=[
  {label:'11-a-side',keys:['4-4-2','4-3-3','3-5-2','4-2-3-1','5-3-2']},
  {label:'8-a-side',keys:['3-3-1','2-3-2','3-2-2','2-4-1']}
];
const PITCH_MARKINGS='<div class="mk" style="left:0;right:0;top:50%;height:0;border-width:1px 0 0 0"></div>'+
  '<div class="mk" style="left:50%;top:50%;width:80px;height:80px;border-radius:50%;transform:translate(-50%,-50%)"></div>'+
  '<div class="mk" style="left:25%;right:25%;bottom:-2px;height:13%;border-bottom:none"></div>'+
  '<div class="mk" style="left:25%;right:25%;top:-2px;height:13%;border-top:none"></div>';

function initSupabase(){
  if(typeof SUPABASE_URL==='undefined'||SUPABASE_URL.includes('PASTE')||SUPABASE_URL===''){
    document.getElementById('config-banner').style.display='block';
    document.getElementById('config-banner').textContent='⚠️ Not configured yet. Open config.js and paste your Supabase URL and key.';
    document.getElementById('login-btn').disabled=true;
    document.getElementById('t-match-list').innerHTML='<div class="card"><div class="banner" style="display:block">⚠️ Not configured yet. Open config.js and paste your Supabase URL and key, then redeploy. See SETUP-GUIDE.</div></div>';
    return false;
  }
  // Every database call says which club it is for; the database only
  // shows and changes that club's rows (migrations/schema-multiclub.sql).
  supa=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{global:{headers:{'x-club-id':CLUB.id}}});
  // When a user returns via the password-reset email link, Supabase fires this.
  supa.auth.onAuthStateChange((event)=>{ if(event==='PASSWORD_RECOVERY') enterRecovery(); });
  return true;
}

function toggleMode(){
  isSignup=!isSignup;
  document.getElementById('login-btn').textContent=isSignup?'Create account':'Sign in';
  document.getElementById('toggle-mode').textContent=isSignup?'Already have an account? Sign in':'New here? Create an account';
  const e=document.getElementById('auth-err');e.style.display='none';e.style.color='#dc2626';
}
let isLoggedIn=false;

// Who can change things. The real check is in the database (club_members,
// see migrations/schema-multiclub.sql); this only decides what the UI shows.
//   'owner' / 'admin' = everything, including Money, club details and the team
//   'coach'           = everything except Money and the team
//   'player' / null   = read-only (can still RSVP)
//   'superadmin'      = the platform owner looking at a club they're not on
let userEmail=null,userRole=null;
function canEditMoney(){return ['owner','admin','superadmin'].includes(userRole);}
function canEdit(){return ['owner','admin','coach','superadmin'].includes(userRole);}
// Cup scores can be opened to everyone (Cup > Setup, migrations/schema-open-scores.sql).
function canScore(){return canEdit()||!!(CLUB&&CLUB.open_scores);}
async function loadRole(){
  userRole=null;isSuper=false;
  if(!isLoggedIn||!supa)return applyRoleUI();
  const invite=inviteCode();
  const joined=invite?await supa.rpc('accept_invite',{p_code:invite}):null;
  const [r,s]=await Promise.all([supa.rpc('my_club_role'),supa.rpc('is_super_admin')]);
  if(!r.error)userRole=r.data||null;
  isSuper=!s.error&&s.data===true;
  applyRoleUI();
  // Someone already on the team who reopens their old link needs no message.
  if(joined&&(!joined.error||userRole))forgetInvite();
  else if(joined)alert('This invite could not be used.\n\n'+joined.error.message+'\n\nSigned in as: '+(userEmail||'unknown'));
}
function applyRoleUI(){
  document.body.classList.toggle('can-edit',canEdit());
  document.body.classList.toggle('can-score',canScore());
  document.body.classList.toggle('can-money',canEditMoney());
  document.body.classList.toggle('can-manage',canManage());
  document.body.classList.toggle('signed-in',!!isLoggedIn);
}
// Call at the top of anything that writes. Visitors get the sign-in box;
// signed-in non-admins get told who can make changes.
function requireEditor(){
  if(canEdit())return true;
  if(!isLoggedIn){openLogin();return false;}
  alert('Only '+clubName()+'\'s owner, admins and coaches can make changes.\n\nSigned in as: '+(userEmail||'unknown')+'\nAsk the club owner or an admin to add your email on the Team page.');
  return false;
}

function openLogin(){document.getElementById('login-modal').style.display='flex';}
function closeLogin(){document.getElementById('login-modal').style.display='none';}
function authBtnClick(){ if(isLoggedIn) doLogout(); else openLogin(); }

let recoveryMode=false;
function setRecoveryUI(on){
  recoveryMode=on;
  const er=document.getElementById('email-row');if(er)er.style.display=on?'none':'block';
  const pl=document.getElementById('pass-label');if(pl)pl.textContent=on?'New password':'Password';
  document.getElementById('login-btn').textContent=on?'Update password':(isSignup?'Create account':'Sign in');
  const tm=document.getElementById('toggle-mode');if(tm)tm.style.display=on?'none':'block';
  const fl=document.getElementById('forgot-link');if(fl)fl.style.display=on?'none':'block';
  const h=document.querySelector('#login-modal h1');if(h)h.textContent=on?'🔑 Set a new password':'🔒 Sign in to edit';
}
function enterRecovery(){
  openLogin();
  document.getElementById('password').value='';
  const err=document.getElementById('auth-err');err.style.display='none';
  setRecoveryUI(true);
}
async function forgotPassword(){
  const email=document.getElementById('email').value.trim();
  const err=document.getElementById('auth-err');err.style.display='none';err.style.color='#dc2626';
  if(!supa){err.textContent='Not connected yet — try again in a moment.';err.style.display='block';return;}
  if(!email){err.textContent='Type your email above first, then tap “Forgot password”.';err.style.display='block';return;}
  const {error}=await supa.auth.resetPasswordForEmail(email,{redirectTo:pageUrl()});
  if(error){err.textContent=error.message;err.style.display='block';return;}
  err.style.color='#16a34a';err.textContent='Reset link sent. Check '+email+', open the link on this device, then set a new password.';err.style.display='block';
}
async function updatePassword(){
  const password=document.getElementById('password').value;
  const err=document.getElementById('auth-err');err.style.display='none';err.style.color='#dc2626';
  if(!password||password.length<6){err.textContent='Enter a new password (at least 6 characters)';err.style.display='block';return;}
  const {error}=await supa.auth.updateUser({password});
  if(error){err.textContent=error.message;err.style.display='block';return;}
  const {data}=await supa.auth.getSession();
  isLoggedIn=!!(data&&data.session);
  userEmail=(data&&data.session&&data.session.user&&data.session.user.email)||userEmail;
  document.getElementById('auth-btn').textContent='Sign out';
  err.style.color='#16a34a';err.textContent='Password updated — you’re signed in.';err.style.display='block';
  setTimeout(async()=>{setRecoveryUI(false);closeLogin();await loadRole();loadAll();},1300);
}
async function doAuth(){
  if(recoveryMode){return updatePassword();}
  const email=document.getElementById('email').value.trim();
  const password=document.getElementById('password').value;
  const err=document.getElementById('auth-err');err.style.display='none';
  if(!email||!password){err.textContent='Enter email and password';err.style.display='block';return;}
  const res=isSignup?await supa.auth.signUp({email,password,options:{emailRedirectTo:pageUrl()}}):await supa.auth.signInWithPassword({email,password});
  if(res.error){err.textContent=res.error.message;err.style.display='block';return;}
  if(isSignup&&!res.data.session){err.style.color='#16a34a';err.textContent='Account created. Check email to confirm, then sign in.';err.style.display='block';toggleMode();return;}
  isLoggedIn=true;
  userEmail=(res.data.user&&res.data.user.email)||email;
  closeLogin();
  document.getElementById('auth-btn').textContent='Sign out';
  await loadRole();
  loadAll();
}
async function doLogout(){await supa.auth.signOut();location.reload();}
async function checkSession(){
  const {data}=await supa.auth.getSession();
  if(data.session){isLoggedIn=true;userEmail=data.session.user&&data.session.user.email;document.getElementById('auth-btn').textContent='Sign out';}
  await loadRole();
}

// Tabs that need login. If not logged in, open the modal instead of switching.
// The Money tab additionally requires an allowlisted member email.
function gatedShow(id,btn){
  if(!isLoggedIn){openLogin();return;}
  if(id==='money'&&!canEditMoney()){
    alert('This account isn’t authorized for the Money section.\n\nSigned in as: '+(userEmail||'unknown'));
    return;
  }
  show(id,btn);
}

function showApp(){loadAll();}

async function loadPlayers(){const {data,error}=await supa.from('players').select('*').order('team').order('jersey_no');if(error){console.error(error);return[];}return data;}
async function addPlayer(){if(!requireEditor())return;
  const name=document.getElementById('p-name').value.trim();
  if(!name){alert('Enter a name');return;}
  const {error}=await supa.from('players').insert({name,team:document.getElementById('p-team').value,position:document.getElementById('p-pos').value,jersey_no:parseInt(document.getElementById('p-jersey').value)||null});
  if(error){alert(error.message);return;}
  document.getElementById('p-name').value='';document.getElementById('p-jersey').value='';
  loadAll();
}
async function deletePlayer(id){if(!requireEditor())return;
  const p=_players.find(x=>x.id===id);
  if(!confirm('Remove '+(p?p.name:'this player')+' from the roster?\n\nAny payments they made stay in Money under their name.'))return;
  const {error}=await supa.from('players').delete().eq('id',id);
  if(error)alert('Could not remove the player.\n\n'+error.message);
  loadAll();
}
async function updatePlayer(id,field,val){if(!requireEditor())return;
  if(field==='jersey_no'){val=(''+val).trim();val=val===''?null:(parseInt(val)||null);}
  else if(field==='team'||field==='position'){val=val===''?null:val;}
  else if(field==='name'){val=val.trim();if(!val){alert('Name cannot be empty');loadAll();return;}}
  const {error}=await supa.from('players').update({[field]:val}).eq('id',id);
  if(error){alert(error.message);return;}
  const p=_players.find(x=>x.id===id);if(p)p[field]=val;
  if(field==='team')renderRoster(_players);
  renderDashboard();
}
// Escape any user-entered text before it goes into innerHTML (text or attribute).
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function escAttr(s){return esc(s);}
// A value passed to a function inside onclick="…". The browser undoes esc()
// before running the code, so quotes in the value need JSON as well.
function jsArg(s){return esc(JSON.stringify(String(s==null?'':s)));}
// An address inside style="…url('…')": nothing in it may end the url().
function cssUrl(u){return esc(String(u==null?'':u).replace(/["'()\\\s]/g,c=>'%'+c.charCodeAt(0).toString(16).padStart(2,'0')));}
function teamOpts(sel){return '<option value="">— team —</option>'+ROSTER_TEAMS.map(id=>`<option value="${id}" ${sel===id?'selected':''}>Team ${id}</option>`).join('');}
function posOpts(sel){return '<option value="">— pos —</option>'+['GK','DEF','MID','FWD'].map(o=>`<option value="${o}" ${sel===o?'selected':''}>${o}</option>`).join('');}

async function loadPayments(){
  if(!canEditMoney())return[]; // owners and admins only
  const {data,error}=await supa.from('payments').select('*, players(name, team)').order('created_at',{ascending:false});if(error){console.error(error);return[];}return data;}
async function addPayment(){
  if(!canEditMoney()){alert('You are not authorized to edit the Money section.');return;}
  const player_id=document.getElementById('m-player').value;
  const amount=parseFloat(document.getElementById('m-amount').value);
  if(!player_id){alert('Select a player');return;}
  if(isNaN(amount)){alert('Enter an amount');return;}
  const {error}=await supa.from('payments').insert({player_id,amount,paid:document.getElementById('m-paid').value==='true',note:document.getElementById('m-note').value.trim()});
  if(error){alert(error.message);return;}
  document.getElementById('m-amount').value='';document.getElementById('m-note').value='';
  loadAll();
}
async function addExpense(){
  if(!canEditMoney()){alert('You are not authorized to edit the Money section.');return;}
  const amount=parseFloat(document.getElementById('e-amount').value);
  if(isNaN(amount)||amount<=0){alert('Enter the amount spent');return;}
  const note=document.getElementById('e-note').value.trim();
  const date=document.getElementById('e-date').value||null;
  const row={player_id:null,amount:-Math.abs(amount),paid:true,note:note||'Club expense',txn_date:date};
  let {error}=await supa.from('payments').insert(row);
  // If the txn_date column hasn't been added yet, save without it.
  if(error&&/txn_date/i.test(error.message||'')){delete row.txn_date;({error}=await supa.from('payments').insert(row));}
  if(error){alert(error.message);return;}
  document.getElementById('e-amount').value='';document.getElementById('e-note').value='';
  loadAll();
}
let _removedPayment=null; // the last one deleted, until the page is reloaded
async function deletePayment(id){
  if(!canEditMoney()){alert('You are not authorized to edit the Money section.');return;}
  const p=_payments.find(x=>x.id===id);if(!p)return;
  if(!confirm('Delete this transaction?\n\n'+paymentLabel(p)))return;
  const {data,error}=await supa.from('payments').delete().eq('id',id).select();
  if(error||!data.length){alert('Could not delete it.\n\n'+(error?error.message:'It may already be gone.'));loadAll();return;}
  _removedPayment={row:data[0],label:paymentLabel(p)};
  loadAll();
}
async function undoDeletePayment(){
  if(!_removedPayment)return;
  const {error}=await supa.from('payments').insert(_removedPayment.row);
  if(error){alert('Could not bring it back.\n\n'+error.message);return;}
  _removedPayment=null;
  loadAll();
}

// Reads the cup. If any part can't be read this throws and leaves what is on
// screen alone: an error must never look like "there are no matches", because
// then the app would build new fixtures over the real ones.
let _cupError=false;
async function loadTournament(){
  try{await readTournament();_cupError=false;}
  catch(e){
    _cupError=true;
    if(!tour)showNoCup();
    throw e;
  }
}
function showNoCup(){tour={id:null,name:clubShort(),num_teams:4,team_names:{}};tMatches=[];tGoals=[];setupNum=4;setupNames={};_fmt=readFormat(tour);loadSetupFormat();}
async function readTournament(){
  const read=async q=>{const {data,error}=await q;if(error)throw error;return data||[];};
  const matchesOf=id=>read(supa.from('matches').select('*').eq('tournament_id',id).order('match_no'));
  let cups=await read(supa.from('tournaments').select('*').order('created_at',{ascending:false}));
  if(!cups.length&&canEdit())cups=await read(supa.from('tournaments').insert({name:clubShort(),num_teams:4,team_names:{}}).select());
  // Visitors can't create rows: show an empty cup instead of crashing the page.
  if(!cups.length){showNoCup();return;}
  // Pick the newest tournament, but if it has no fixtures fall back to one that
  // does. Duplicate/empty tournament rows can exist (e.g. a race on first load),
  // and loading the empty one leaves the Scores tab with no match/scorer controls.
  let cup=cups[0],matches=[];
  for(const t of cups){
    matches=await matchesOf(t.id);
    if(matches.length){cup=t;break;}
  }
  if(!matches.length&&canEdit()){
    const {error}=await supa.rpc('generate_fixtures',{p_cup:cup.id,p_pairs:fixturePairs(readFormat(cup)),p_results:0});
    if(error)throw error;
    matches=await matchesOf(cup.id);
  }
  const goals=await read(supa.from('goals').select('*'));
  tour=cup;tMatches=matches;tGoals=goals;
  _fmt=readFormat(tour);
  setupNum=tour.num_teams;setupNames=Object.assign({},tour.team_names||{});
  loadSetupFormat();
}

function teamName(id){return (tour&&tour.team_names&&tour.team_names[id])?tour.team_names[id]:('Team '+id);}

// Anything typed into the match that new fixtures would erase.
function hasResult(m){
  return [m.home_goals,m.away_goals,m.pens_home,m.pens_away].some(v=>v!=null)
    ||(m.pen_scorers||[]).length>0||tGoals.some(g=>g.match_id===m.id);
}

async function generateTournament(){if(!requireEditor())return;
  if(!tour||!tour.id){alert('The cup hasn’t loaded, so nothing was changed. Reload the page and try again.');return;}
  const bad=setupProblem();
  if(bad){alert(bad+'\n\nMove a team there, or change the number of groups.');return;}
  const names={};
  for(let i=0;i<setupNum;i++){const id=IDS[i];if(setupNames[id]&&setupNames[id].trim())names[id]=setupNames[id].trim();}
  const results=tMatches.filter(hasResult).length;
  if(results&&!confirm('Erase the results of '+(results===1?'1 match':results+' matches')+'?\n\nNew fixtures start with no scores, goal scorers or penalties. This can’t be undone.\n\nTo keep the table and top scorers, tap Cancel and use “Finish & save to history” on the Table tab first.'))return;
  // Squads follow the captain's name, so a new line-up of teams never shows
  // the previous captain's players under someone else.
  const format=setupFormat();
  const {error}=await supa.rpc('generate_fixtures',{p_cup:tour.id,p_pairs:fixturePairs(readFormat({num_teams:setupNum,format})),p_results:results,
    p_num_teams:setupNum,p_format:format,p_names:names,p_squads:carrySquads(names,setupNum)});
  if(error){alert('Could not generate fixtures.\n\n'+error.message);return;}
  try{await loadTournament();}catch(e){console.error(e);alert('The new fixtures are saved, but the page could not load them. Reload the page.');return;}
  _matchFilter='all';
  renderTournament();
  subshow('t-scores',document.querySelector('.subnav-btn[onclick*="t-scores"]'));
  window.scrollTo(0,0);
}

// For writes that end in .select('id'): the rows that were changed, or null
// after telling the person it did not work. A row the database didn't change
// (already deleted, or no longer allowed) comes back empty without an error.
async function saved(query,what){
  const {data,error}=await query;
  if(!error&&data&&data.length)return data;
  alert('Could not '+what+'.\n\n'+(error?error.message:'It may already be gone. Reload the page.'));
  return null;
}
// Changing a match that no longer exists is not an error for the database, so
// check that a row came back.
async function updateMatch(id,fields){
  const {data,error}=await supa.from('matches').update(fields).eq('id',id).select('id');
  return {error:error||(data.length?null:{message:'The fixtures have changed. Reload the page.'})};
}
async function saveScore(matchId,side,val){if(!canScore()&&!requireEditor())return;
  const v=val.trim()===''?null:Math.max(0,parseInt(val)||0);
  const col=side==='h'?'home_goals':'away_goals';
  const {error}=canEdit()?await updateMatch(matchId,{[col]:v})
    :await supa.rpc('enter_score',{p_match:matchId,p_side:side,p_goals:v});
  if(error){alert('Could not save the score.\n\n'+(error.message||''));renderTournament();return;}
  const m=tMatches.find(x=>x.id===matchId);if(m)m[col]=v;
  if(await nextRound())renderTournament();else{renderTable();updatePlayedBadge(matchId);if(m&&isKnockout(m))refreshCard(m);}
}
async function nextRound(){
  try{return await ensureKnockouts();}
  catch(e){console.error(e);alert('The score is saved, but the next round could not be set up.\n\nReload the page to try again.');return false;}
}
// Scrolling the mouse wheel over a focused number box changes its value (and
// saves it). Drop focus instead, so the page scrolls and the score stays put.
document.addEventListener('wheel',()=>{
  const el=document.activeElement;
  if(el&&el.classList.contains('sc-inp'))el.blur();
},{passive:true,capture:true});
async function setOpenScores(on){
  const {error}=await supa.rpc('set_open_scores',{p_on:on});
  if(error)alert('Could not change this.\n\n'+(error.message||''));else CLUB.open_scores=on;
  applyRoleUI();renderSetup();
}
async function addGoal(matchId){if(!requireEditor())return;
  const m=tMatches.find(x=>x.id===matchId);
  const rows=await saved(supa.from('goals').insert({match_id:matchId,team:m.home_team,scorer:''}).select(),'add a scorer');
  if(rows){tGoals.push(rows[0]);renderMatchGoals(matchId);}
}

// Once every league match is played, the database adds the knockout fixtures
// seeded from the table, and each next one once its teams are known: see
// migrations/schema-knockouts.sql. Returns true if the matches changed.
let _koBusy=false,_koAgain=false;
async function ensureKnockouts(){
  if(!tour||!tour.id||!canScore())return false;
  const league=tMatches.filter(isLeague);
  if((!league.length&&_fmt.type!=='knockout')||!league.every(isPlayed))return false;
  // A score saved while this runs may decide the next round: check once more.
  if(_koBusy){_koAgain=true;return false;}
  _koBusy=true;
  let changed=false;
  try{
    do{
      _koAgain=false;
      const r=await supa.rpc('seed_knockouts',{p_cup:tour.id});
      if(r.error)throw r.error;
      if(!r.data)continue;
      const m=await supa.from('matches').select('*').eq('tournament_id',tour.id).order('match_no');
      if(m.error)throw m.error;
      tMatches=m.data;
      changed=true;
    }while(_koAgain);
    return changed;
  }finally{_koBusy=false;}
}
async function setGoalField(goalId,field,val){if(!requireEditor())return;
  const g=tGoals.find(x=>x.id===goalId);
  const ok=await saved(supa.from('goals').update({[field]:val}).eq('id',goalId).select('id'),'save the scorer');
  if(ok&&g)g[field]=val;
  if(!ok&&g)renderMatchGoals(g.match_id);
  renderScorers();
}
async function removeGoal(goalId){if(!requireEditor())return;
  if(!await saved(supa.from('goals').delete().eq('id',goalId).select('id'),'remove the scorer'))return;
  const g=tGoals.find(x=>x.id===goalId);
  tGoals=tGoals.filter(x=>x.id!==goalId);
  if(g)renderMatchGoals(g.match_id);
  renderScorers();
}

// ---- Penalty shootout (knockout tiebreaker) ----
async function savePenScore(matchId,side,val){if(!requireEditor())return;
  const v=val.trim()===''?null:Math.max(0,parseInt(val)||0);
  const col=side==='h'?'pens_home':'pens_away';
  const {error}=await updateMatch(matchId,{[col]:v});
  if(error){alert('Could not save the penalties.\n\n'+(error.message||''));renderTournament();return;}
  const m=tMatches.find(x=>x.id===matchId);if(m)m[col]=v;
  if(await nextRound())renderTournament();else{renderTable();if(m)refreshCard(m);}
}
// Change a match's penalty scorers; what is on screen changes once it is saved.
async function editPens(matchId,change){if(!requireEditor())return;
  const m=tMatches.find(x=>x.id===matchId);if(!m)return;
  const list=(m.pen_scorers||[]).map(p=>({...p}));
  change(list,m);
  const {error}=await updateMatch(matchId,{pen_scorers:list});
  if(error)alert('Could not save the penalty scorers.\n\n'+(error.message||''));else m.pen_scorers=list;
  renderPenScorers(matchId);
}
function addPenScorer(matchId){return editPens(matchId,(l,m)=>l.push({team:m.home_team,scorer:''}));}
function setPenField(matchId,idx,field,val){return editPens(matchId,l=>{if(l[idx])l[idx][field]=val;});}
function removePenScorer(matchId,idx){return editPens(matchId,l=>l.splice(idx,1));}

function teamBadge(t){return `<span class="badge">${esc(t||'?')}</span>`}

async function loadAll(){
  // Everything below is independent, so fetch it all at once instead of one
  // after another (the home page stats used to sit at 0 until the last one).
  const cup=(async()=>{try{await loadTournament();await ensureKnockouts();}catch(e){console.error(e);}renderTournament();})();
  const settings=(async()=>{await loadSettings();_settingsLoaded=true;renderDashboardExtras();updateWelcomeStats();})();
  await Promise.all([cup,settings,loadHistory(),loadPolls(),loadResults(),loadSnaps(),loadPrivate()]);
  updateWelcomeStats();
}
// Roster + Dashboard are public to read; Money tab is gated in the UI.
// Writes (add/delete player, payments) are still restricted by Supabase rules.
async function loadPrivate(){
  applyAuthUI();
  const players=await loadPlayers();
  const payments=await loadPayments();
  _players=players;_payments=payments;
  renderSquads();
  renderRoster(players);renderMoney(players,payments);renderDashboard();
  renderLineup();
}

// ---- Club settings (dashboard extras + starting XI) ----
// Events, news, Starting XI, social links and the Live editor share one saved
// document. _settings is what this page shows, _seen is the last version it
// got from or gave to the database. The difference between them is what this
// person changed, and only that is added to the newest saved version (merge.js),
// so people editing at the same time don't undo each other's work.
let _seen={},_settingsDirty=false,_settingsSaving=null;
const copy=v=>JSON.parse(JSON.stringify(v));
async function loadSettings(){
  if(_settingsSaving)await _settingsSaving;
  const {data,error}=await supa.from('club_settings').select('data').eq('club_id',CLUB.id).maybeSingle();
  if(error){console.error(error);return;}
  showSettings((data&&data.data)||{});
}
function showSettings(saved){
  _settings=copy(merge3(_seen,copy(_settings),saved));
  _seen=copy(saved);
}
function saveSettings(){
  if(!canEdit())return;
  _settingsDirty=true;
  if(!_settingsSaving)_settingsSaving=pushSettings().finally(()=>{_settingsSaving=null;});
}
async function pushSettings(){
  let now=null,mine=null;
  while(_settingsDirty){            // typing during a save goes into the next one
    _settingsDirty=false;
    mine=copy(_settings);
    let error;
    try{({now,error}=await storeSettings(mine));}catch(e){error=e;}
    if(error){console.error(error);_settingsDirty=true;setUnsaved(true);return;}
    _seen=mine;
  }
  setUnsaved(false);
  // Show what others changed meanwhile, unless this person is typing.
  const el=document.activeElement;
  if(mgSame(now,mine)||(el&&/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))return;
  showSettings(now);
  renderDashboardExtras();renderLineup();renderCustomMatch();
}
async function storeSettings(mine){
  const table=()=>supa.from('club_settings');
  for(let i=0;i<5;i++){
    const r=await table().select('data,updated_at').eq('club_id',CLUB.id).maybeSingle();
    if(r.error)return r;
    if(!r.data){
      const ins=await table().insert({club_id:CLUB.id,data:mine});
      if(!ins.error)return {now:mine};
      if(ins.error.code==='23505')continue; // someone else just made it
      return ins;
    }
    const now=merge3(_seen,mine,r.data.data||{});
    // Only if nobody saved since the line above; otherwise read again.
    const up=await table().update({data:now,updated_at:new Date().toISOString()})
      .eq('club_id',CLUB.id).eq('updated_at',r.data.updated_at).select('club_id');
    if(up.error)return up;
    if(up.data.length)return {now};
  }
  return {error:{message:'The settings could not be changed'}};
}
let _unsaved=false;
function setUnsaved(on){
  _unsaved=on;
  document.getElementById('unsaved-bar').style.display=on?'flex':'none';
}
window.addEventListener('beforeunload',e=>{if(_unsaved)e.preventDefault();});

function fmtDate(d){if(!d)return'';try{return new Date(d+'T00:00:00').toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric',year:'numeric'});}catch(e){return d;}}
function firstName(n){return (n||'').trim().split(/\s+/)[0]||'';}
const REDUCE=!!(window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches);
// "2h ago" style relative time from an ISO timestamp.
function timeAgo(iso){
  if(!iso)return'';
  const t=new Date(iso).getTime();if(isNaN(t))return'';
  const s=Math.max(0,Math.floor((Date.now()-t)/1000));
  if(s<60)return'just now';
  const m=Math.floor(s/60);if(m<60)return m+'m ago';
  const h=Math.floor(m/60);if(h<24)return h+'h ago';
  const d=Math.floor(h/24);if(d<7)return d+'d ago';
  const w=Math.floor(d/7);if(w<5)return w+'w ago';
  const mo=Math.floor(d/30);if(mo<12)return mo+'mo ago';
  return Math.floor(d/365)+'y ago';
}
// Count-up animation on an arbitrary element to an integer target.
function countUp(el,to){
  if(!el)return;to=to||0;
  const from=parseInt((el.textContent||'').replace(/\D/g,''),10)||0;
  if(REDUCE||from===to){el.textContent=to;return;}
  const steps=Math.min(28,Math.max(1,Math.abs(to-from)));let i=0;clearInterval(el._cu);
  el._cu=setInterval(()=>{i++;el.textContent=Math.round(from+(to-from)*(i/steps));if(i>=steps){clearInterval(el._cu);el.textContent=to;}},24);
}

function renderDashboardExtras(){
  const t=_settings.next_tournament||{};
  const nEl=document.getElementById('ut-name'),dEl=document.getElementById('ut-date');
  if(nEl)nEl.value=t.name||'';
  if(dEl)dEl.value=t.date||'';
  renderCountdown();
  renderEvents();
  renderSocials();
  renderSocialInputs();
  renderNews();
  renderDashboard();
}
function kpiCount(id,to){
  const el=document.getElementById(id);if(!el)return;
  to=to||0;const from=parseInt(el.textContent,10)||0;
  if(from===to){el.textContent=to;return;}
  const steps=Math.min(18,Math.abs(to-from));let i=0;clearInterval(el._t);
  el._t=setInterval(()=>{i++;el.textContent=Math.round(from+(to-from)*(i/steps));if(i>=steps){clearInterval(el._t);el.textContent=to;}},26);
}
function renderDashboard(){
  const players=_players||[];
  const teams=new Set(players.map(p=>p.team).filter(Boolean));
  kpiCount('k-players',players.length);
  kpiCount('k-teams',teams.size);
  const today=new Date(new Date().toDateString());
  const cands=[];
  (_settings.events||[]).forEach(e=>{if(e.date)cands.push({name:e.name,date:e.date});});
  const t=_settings.next_tournament||{};
  if(t.date)cands.push({name:t.name||'Tournament',date:t.date});
  const future=cands.filter(c=>new Date(c.date+'T00:00:00')>=today).sort((a,b)=>a.date.localeCompare(b.date));
  kpiCount('k-events',future.length);
  const setT=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;};
  const nx=document.getElementById('d-nextup');const box=document.getElementById('d-countbox');
  if(future.length){
    const c=future[0];const days=Math.ceil((new Date(c.date+'T00:00:00')-today)/86400000);
    if(nx)nx.innerHTML='Next up: <b style="color:#fff">'+escAttr(c.name)+'</b> · '+fmtDate(c.date);
    if(box){box.style.display='';setT('d-count-num',days===0?'0':days);setT('d-count-lbl',days===0?'today ⚽':(days===1?'day to go':'days to go'));}
  }else{
    if(nx)nx.textContent='No upcoming events yet — add one below.';
    if(box)box.style.display='none';
  }
  renderMoneyStats(_players,_payments);
  renderDashLatest();
  renderDashRSVP();
  renderActivity();
  updateWelcomeStats();
  renderLiveStrip();
}
function renderDashRSVP(){
  const el=document.getElementById('d-rsvp');if(!el)return;
  if(typeof polls==='undefined'||!polls.length){el.innerHTML='<div class="empty">No polls yet</div>';return;}
  const p=polls[0];const t=pollTally(p.id);
  el.innerHTML=`<div class="dash-rsvp-q">${escAttr(p.question)}</div>`+
    (p.when_text?`<div class="dash-rsvp-when">${escAttr(p.when_text)}</div>`:'')+
    `<div class="dash-rsvp-nums">
      <div class="drn"><b>${t.members}</b><span>Going</span></div>
      <div class="drn"><b>+${t.guests}</b><span>Guests</span></div>
      <div class="drn drn-hi"><b>${t.total}</b><span>Total</span></div>
    </div>
    <button class="btn" style="margin-top:10px" onclick="show('rsvp',document.querySelector('.nav-btn[data-tab=&quot;rsvp&quot;]'))">Open RSVP →</button>`;
}
function renderDashLatest(){
  const lr=document.getElementById('d-lastresult');
  if(lr)lr.innerHTML=(typeof extResults!=='undefined'&&extResults.length)?matchRow(extResults[0],'d-'):'<div class="empty">No matches yet</div>';
  const ls=document.getElementById('d-lastsnap');
  if(ls){
    if(typeof snaps!=='undefined'&&snaps.length){
      const s=snaps[0];
      const media=s.type==='video'?`<video src="${escAttr(s.url)}" muted playsinline preload="metadata"></video>`:`<img src="${escAttr(s.url)}" alt="">`;
      ls.innerHTML=`<div class="dash-snap-thumb" onclick="show('snaps',document.querySelector('.nav-btn[data-tab=&quot;snaps&quot;]'))">${media}</div>${s.caption?`<div class="dash-snap-cap">${escAttr(s.caption)}</div>`:''}`;
    }else ls.innerHTML='<div class="empty">No snaps yet</div>';
  }
}
function saveTournamentInfo(){if(!requireEditor())return;
  _settings.next_tournament={name:document.getElementById('ut-name').value.trim(),date:document.getElementById('ut-date').value};
  saveSettings();renderCountdown();
}
function renderCountdown(){
  const el=document.getElementById('ut-countdown');if(!el)return;
  const t=_settings.next_tournament||{};
  if(!t.date){el.textContent='Set a date for the next tournament.';return;}
  const days=Math.ceil((new Date(t.date+'T00:00:00')-new Date(new Date().toDateString()))/86400000);
  const nm=t.name||'Tournament';
  el.textContent = days>0?`${nm} kicks off in ${days} day${days>1?'s':''} · ${fmtDate(t.date)}`
    : days===0?`${nm} is today! ⚽`
    : `${nm} was on ${fmtDate(t.date)}.`;
}
function addEvent(){if(!requireEditor())return;
  const name=document.getElementById('ev-name').value.trim();
  const date=document.getElementById('ev-date').value;
  if(!name){alert('Enter an event name');return;}
  if(!_settings.events)_settings.events=[];
  _settings.events.push({id:Date.now().toString(36)+Math.random().toString(36).slice(2,6),name,date});
  document.getElementById('ev-name').value='';document.getElementById('ev-date').value='';
  saveSettings();renderEvents();
}
function deleteEvent(id){if(!requireEditor())return;_settings.events=(_settings.events||[]).filter(e=>e.id!==id);saveSettings();renderEvents();}
function renderEvents(){
  const el=document.getElementById('ev-list');if(!el)return;
  const evs=(_settings.events||[]).slice().sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
  el.innerHTML=evs.length?evs.map(e=>`<div class="list-row"><span class="badge">📌</span>
    <div class="player-info"><div class="player-name">${escAttr(e.name)}</div><div class="player-meta">${e.date?fmtDate(e.date):'No date set'}</div></div>
    <button class="del" onclick="deleteEvent(${jsArg(e.id)})">🗑</button></div>`).join(''):'<div class="empty">No events yet</div>';
}

// ---- Starting XI ----
function getXI(){return {formation:'4-3-3',picks:[],..._settings.starting_xi};}
// Saves only what was changed: a default that was never chosen must not win
// over what someone else has just picked.
function saveXI(part){_settings.starting_xi={..._settings.starting_xi,...part};saveSettings();renderLineup();}
function setFormation(f){if(!requireEditor())return;saveXI({formation:f});}
function setPick(i,name){if(!requireEditor())return;const picks=getXI().picks.slice();picks[i]=name;saveXI({picks});}
function renderLineup(){
  const xi=getXI();
  if(!FORMATIONS[xi.formation])xi.formation='4-3-3';
  const fSel=document.getElementById('xi-formation');
  if(fSel)fSel.innerHTML=FORMATION_GROUPS.map(g=>
    `<optgroup label="${g.label}">`+g.keys.filter(f=>FORMATIONS[f]).map(f=>
      `<option value="${f}" ${f===xi.formation?'selected':''}>${f}</option>`).join('')+`</optgroup>`
  ).join('');
  const slots=FORMATIONS[xi.formation];
  const pitch=document.getElementById('xi-pitch');
  if(pitch){
    pitch.innerHTML=PITCH_MARKINGS+slots.map((s,i)=>{
      const nm=(xi.picks&&xi.picks[i])||'';
      const p=_players.find(pl=>pl.name===nm);
      const num=p&&p.jersey_no?p.jersey_no:(i+1);
      const shirt=(p&&p.photo_url)
        ? `<div class="xi-shirt photo" style="background-image:url('${cssUrl(p.photo_url)}')"><span class="xi-badge">${num}</span></div>`
        : `<div class="xi-shirt ${nm?'':'empty'}">${nm?num:s[0]}</div>`;
      return `<div class="xi-tok" style="left:${s[1]}%;top:${s[2]}%">
        ${shirt}
        <div class="xi-nm">${nm?escAttr(firstName(nm)):''}</div></div>`;
    }).join('');
  }
  const ed=document.getElementById('xi-editor');
  if(ed){
    if(!_players.length){ed.innerHTML='<div class="empty">Add players in the Roster first</div>';return;}
    const optsFor=name=>'<option value="">— pick —</option>'+_players.map(p=>`<option value="${escAttr(p.name)}" ${p.name===name?'selected':''}>${escAttr(p.name)}${p.jersey_no?' #'+p.jersey_no:''}</option>`).join('');
    ed.innerHTML=slots.map((s,i)=>{
      const nm=(xi.picks&&xi.picks[i])||'';
      return `<div class="list-row"><span class="role-badge">${s[0]}</span>
        <div class="player-info"><select class="name-inp" style="margin:0;width:100%" onchange="setPick(${i},this.value)">${optsFor(nm)}</select></div></div>`;
    }).join('');
  }
}
// Roster editing is open to everyone, so the add form is always shown.
function applyAuthUI(){
  applyRoleUI();
  const addCard=document.getElementById('roster-add-card');
  if(addCard)addCard.style.display=canEdit()?'block':'none';
  // Social links: everyone sees the icons, but only the Money admin can edit.
  const canAdmin=canEdit();
  const socialCard=document.getElementById('social-card');
  if(socialCard)socialCard.style.display=canAdmin?'block':'none';
  const socialEdit=document.getElementById('social-edit-wrap');
  if(socialEdit)socialEdit.style.display=canAdmin?'block':'none';
  const newsEdit=document.getElementById('news-edit-wrap');
  if(newsEdit)newsEdit.style.display=canAdmin?'block':'none';
  refreshNewsTrack();
}

function renderRoster(players){
  document.getElementById('roster-count').textContent=players.length;
  // Order the roster by jersey number (players with no number go last).
  players=players.slice().sort((a,b)=>{
    const ja=a.jersey_no==null?Infinity:a.jersey_no;
    const jb=b.jersey_no==null?Infinity:b.jersey_no;
    if(ja!==jb)return ja-jb;
    return (a.name||'').localeCompare(b.name||'');
  });
  const el=document.getElementById('roster-list');
  if(!players.length){
    el.innerHTML='<div class="empty">No players yet</div>';
  }else{
    el.innerHTML=players.map((p,i)=>{
      // Inline editor — for the row the user chose to edit (open to everyone).
      if(_editId===p.id){
        return `<div class="list-row" style="align-items:flex-start">${teamBadge(p.team)}
          <div class="player-info" style="display:flex;flex-direction:column;gap:6px">
            <input class="name-inp" style="margin:0;width:100%" value="${escAttr(p.name)}" onchange="updatePlayer('${p.id}','name',this.value)">
            <div style="display:flex;gap:6px">
              <select class="team-sel" style="max-width:none;width:32%;margin:0" onchange="updatePlayer('${p.id}','team',this.value)">${teamOpts(p.team)}</select>
              <select class="team-sel" style="max-width:none;width:36%;margin:0" onchange="updatePlayer('${p.id}','position',this.value)">${posOpts(p.position)}</select>
              <input class="name-inp" type="number" min="1" max="99" placeholder="#" style="margin:0;width:32%" value="${p.jersey_no??''}" onchange="updatePlayer('${p.id}','jersey_no',this.value)">
            </div>
          </div>
          <button class="del" onclick="doneEdit()" style="margin-top:6px;color:var(--green)">✓</button></div>`;
      }
      // Simple list row: "10. Krisham" — leading number is the jersey number.
      // Tapping the name expands a detail panel with the player's photo.
      const meta=(p.team||p.position)?`<div class="player-meta">${esc([p.team?'Team '+p.team:'',p.position].filter(Boolean).join(' · '))}</div>`:'';
      const lead=p.jersey_no!=null?`${p.jersey_no}. `:'';
      const cam=p.photo_url?'📷':'';
      const edit=`<button class="del" style="color:var(--gold-l)" onclick="editPlayer('${p.id}')">✏️</button><button class="del" onclick="deletePlayer('${p.id}')">🗑</button>`;
      const open=_openPlayers.has(p.id);
      return `<div class="list-row">
        <div class="player-info pl-clickable" onclick="togglePlayer('${p.id}')"><div class="player-name">${lead}${esc(p.name)} <span class="pl-cam">${cam}</span> <span class="pl-arrow">${open?'▴':'▾'}</span></div>${meta}</div>
        ${edit}</div>
        <div class="pd" id="pd-${p.id}" style="display:${open?'block':'none'}">${playerDetailHTML(p)}</div>`;
    }).join('');
  }
  const sel=document.getElementById('m-player');
  sel.innerHTML='<option value="">Select player…</option>'+players.map(p=>`<option value="${p.id}">${esc(p.name)} (Team ${esc(p.team||'?')})</option>`).join('');
}
function editPlayer(id){_editId=id;renderRoster(_players);}
function doneEdit(){_editId=null;renderRoster(_players);}

// ---- Player photos (roster detail panel; reuses the public "snaps" bucket) ----
const _openPlayers=new Set();
function togglePlayer(id){
  const el=document.getElementById('pd-'+id);if(!el)return;
  if(_openPlayers.has(id)){_openPlayers.delete(id);}else{_openPlayers.add(id);}
  renderRoster(_players);
}
function playerDetailHTML(p){
  const avatar=p.photo_url
    ? `<div class="pd-avatar" style="background-image:url('${cssUrl(p.photo_url)}')"></div>`
    : `<div class="pd-avatar empty">${escAttr((p.name||'?').trim().charAt(0).toUpperCase())}</div>`;
  const info=[p.jersey_no!=null?('#'+p.jersey_no):'',p.team?('Team '+p.team):'',p.position||''].filter(Boolean).join(' · ');
  const changeLbl=p.photo_url?'Change photo':'Add photo';
  return `<div class="pd-inner">
    ${avatar}
    <div class="pd-body">
      <div class="pd-name">${escAttr(p.name)}</div>
      ${info?`<div class="pd-meta">${escAttr(info)}</div>`:''}
      <div class="pd-actions edit-only">
        <label class="pd-btn">${changeLbl}<input type="file" accept="image/*" style="display:none" onchange="uploadPlayerPhoto('${p.id}',this)"></label>
        ${p.photo_url?`<button class="pd-btn pd-btn-rm" onclick="removePlayerPhoto('${p.id}')">Remove</button>`:''}
      </div>
      <div class="pd-prog" id="pp-${p.id}"></div>
    </div>
  </div>`+ratingCardHTML(p);
}
// FIFA-style rating card. Admins (Money editors) get editable inputs;
// everyone else sees the values read-only.
function ratingCardHTML(p){
  const r=p.ratings||{};
  const admin=canEdit();
  const stats=[['PAC','pac'],['SHO','sho'],['PAS','pas'],['DRI','dri'],['DEF','def'],['PHY','phy']];
  const nums=stats.map(s=>r[s[1]]).filter(v=>typeof v==='number');
  const computed=nums.length?Math.round(nums.reduce((a,b)=>a+b,0)/nums.length):null;
  const ovr=(typeof r.ovr==='number')?r.ovr:computed;
  const hasAny=(typeof r.ovr==='number')||nums.length>0;
  if(!admin&&!hasAny)return '';   // nothing to show guests for an unrated player
  const ovrTop=admin
    ? `<input type="number" min="0" max="99" class="rc-ovr-inp" value="${typeof r.ovr==='number'?r.ovr:''}" placeholder="${computed!=null?computed:'--'}" onchange="setPlayerRating('${p.id}','ovr',this.value)">`
    : `<div class="rc-ovr">${ovr!=null?ovr:'--'}</div>`;
  const rows=stats.map(s=>{
    const v=r[s[1]];
    const cell=admin
      ? `<input type="number" min="0" max="99" value="${typeof v==='number'?v:''}" onchange="setPlayerRating('${p.id}','${s[1]}',this.value)">`
      : `<span class="v">${typeof v==='number'?v:'--'}</span>`;
    return `<div class="rc-stat"><span class="k">${s[0]}</span>${cell}</div>`;
  }).join('');
  return `<div class="rating-card">
    <div class="rc-top">
      <div><div class="rc-ovr-lbl">Overall</div>${ovrTop}</div>
      ${p.position?`<div class="rc-pos">${escAttr(p.position)}</div>`:''}
    </div>
    <div class="rc-grid">${rows}</div>
    ${admin?'<div class="rc-note">Editable by admins · visible to everyone. Leave blank to hide a stat.</div>':''}
  </div>`;
}
async function setPlayerRating(id,key,val){if(!requireEditor())return;
  if(!supa)return;
  const p=_players.find(x=>x.id===id);if(!p)return;
  const r=Object.assign({},p.ratings||{});
  let n=parseInt(val,10);
  if(isNaN(n)){delete r[key];}else{r[key]=Math.max(0,Math.min(99,n));}
  p.ratings=r;                                   // optimistic local update
  const {error}=await supa.from('players').update({ratings:r}).eq('id',id);
  if(error){alert(error.message+'\n\nIf it mentions a missing column, run migrations/schema-player-photos.sql in Supabase.');return;}
  renderRoster(_players);
}
async function uploadPlayerPhoto(id,input){if(!requireEditor())return;
  if(!supa){alert('Not connected to the database.');return;}
  const file=input&&input.files&&input.files[0];
  if(!file)return;
  if(file.size>10*1024*1024){alert('That image is over 10 MB. Please pick a smaller one.');return;}
  const prog=document.getElementById('pp-'+id);if(prog)prog.textContent='Uploading…';
  const ext=(file.name.split('.').pop()||'jpg').toLowerCase().replace(/[^a-z0-9]/g,'');
  const path=clubPath('players/'+id+'-'+Date.now()+'.'+ext);
  const up=await supa.storage.from(SNAP_BUCKET).upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type||undefined});
  if(up.error){if(prog)prog.textContent='';
    alert('Upload failed: '+up.error.message+'\n\nMake sure you ran migrations/schema-snaps.sql (creates the “snaps” storage bucket).');return;}
  const url=supa.storage.from(SNAP_BUCKET).getPublicUrl(path).data.publicUrl;
  const old=(_players.find(x=>x.id===id)||{}).photo_path;
  const {error}=await supa.from('players').update({photo_url:url,photo_path:path}).eq('id',id);
  if(error){if(prog)prog.textContent='';
    alert('Uploaded the file but could not save it: '+error.message+'\n\nIf it mentions a missing column, run migrations/schema-player-photos.sql in Supabase.');return;}
  if(old&&old!==path)await supa.storage.from(SNAP_BUCKET).remove([old]);
  await loadAll();
}
async function removePlayerPhoto(id){if(!requireEditor())return;
  if(!supa)return;
  if(!confirm('Remove this player’s photo?'))return;
  const old=(_players.find(x=>x.id===id)||{}).photo_path;
  const {error}=await supa.from('players').update({photo_url:null,photo_path:null}).eq('id',id);
  if(error){alert(error.message);return;}
  if(old)await supa.storage.from(SNAP_BUCKET).remove([old]);
  await loadAll();
}

function txnDateStr(p){
  const raw=p.txn_date||p.created_at;if(!raw)return '';
  const d=new Date(p.txn_date?p.txn_date+'T00:00:00':raw);
  if(isNaN(d))return '';
  return d.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
}
// Who or what a transaction is for. A deleted player's name is kept with it.
function paymentName(p){
  return p.players?p.players.name:p.player_name||(Number(p.amount)<0?(p.note||'Club expense'):'(deleted)');
}
function paymentLabel(p){return paymentName(p)+' · '+(p.amount<0?'-':'')+'$'+Math.abs(p.amount).toFixed(2);}
function renderMoney(players,payments){
  const un=document.getElementById('money-undo');
  un.style.display=_removedPayment?'flex':'none';
  if(_removedPayment)un.querySelector('span').textContent='Deleted: '+_removedPayment.label;
  const ed=document.getElementById('e-date');if(ed&&!ed.value)ed.value=new Date().toISOString().slice(0,10);
  const el=document.getElementById('money-list');
  if(!payments.length){el.innerHTML='<div class="empty">No transactions yet</div>';return;}
  el.innerHTML=payments.map(p=>{
    const isExpense=!p.players&&!p.player_name&&Number(p.amount)<0;
    const nm=paymentName(p);
    const dstr=txnDateStr(p);
    const baseMeta=isExpense?'Club expense':(p.note||'—')+(p.player_name&&!p.players?' · no longer on the roster':'');
    const meta=dstr?`${dstr} · ${baseMeta}`:baseMeta;
    const pill=isExpense?'<span class="pill pill-due">Expense</span>':`<span class="pill ${p.paid?'pill-paid':'pill-due'}">${p.paid?'Paid':'Owed'}</span>`;
    return `<div class="list-row"><div class="player-info"><div class="player-name">${esc(nm)}</div><div class="player-meta">${esc(meta)}</div></div>
      <div style="text-align:right"><div class="pay-amt ${p.amount>=0?'pos':'neg'}">${p.amount<0?'-':''}$${Math.abs(p.amount).toFixed(2)}</div>
      ${pill}</div>
      <button class="del" onclick="deletePayment('${p.id}')">🗑</button></div>`;
  }).join('');
}

function renderMoneyStats(players,payments){
  players=players||[];payments=payments||[];
  let collected=0,spent=0,owed=0;
  payments.forEach(p=>{
    const a=Number(p.amount)||0;
    if(!p.paid){owed+=a;return;}
    if(a>=0)collected+=a;else spent+=Math.abs(a);
  });
  const balance=collected-spent;
  document.getElementById('d-collected').textContent='$'+collected.toFixed(2);
  document.getElementById('d-spent').textContent='-$'+spent.toFixed(2);
  const bEl=document.getElementById('d-balance');
  bEl.textContent='$'+balance.toFixed(2);
  bEl.className='kpi-val '+(balance>=0?'pos':'neg');
  const sum=document.getElementById('d-money-summary');
  if(sum)sum.textContent=`${players.length} players · Balance = Collected − Spent`+(owed?` · Outstanding $${owed.toFixed(2)}`:'');
  const byTeam={};players.forEach(p=>{const t=p.team||'?';byTeam[t]=(byTeam[t]||0)+1;});
  const teams=Object.keys(byTeam).sort();
  document.getElementById('d-teams').innerHTML=teams.length?teams.map(t=>`<div class="list-row">${teamBadge(t)}<div class="player-info"><div class="player-name">Team ${esc(t)}</div></div><div class="player-meta">${byTeam[t]} player${byTeam[t]>1?'s':''}</div></div>`).join(''):'<div class="empty">No players yet</div>';
}

function isPlayed(m){return m.home_goals!==null&&m.away_goals!==null&&m.home_goals!==undefined&&m.away_goals!==undefined;}
// Winner of a knockout match: regular result, or the penalty shootout when
// the match ended level. Returns a team id, or null if undecided.
function knockoutWinner(m){
  if(!m||!isPlayed(m))return null;
  if(m.home_goals>m.away_goals)return m.home_team;
  if(m.away_goals>m.home_goals)return m.away_team;
  if(m.pens_home!=null&&m.pens_away!=null&&m.pens_home!==m.pens_away)
    return m.pens_home>m.pens_away?m.home_team:m.away_team;
  return null;
}

function renderTournament(){renderSetup();renderMatches();renderSquads();renderTable();renderMatchday();renderResults();updateWelcomeStats();renderLiveStrip();}

// ---- Cup squads (the players under each captain / team) ----
// Saved on the tournament as {"A":[{id,name}|{name}], ...}; see
// migrations/schema-squads.sql.
let _squadTeam=null,_squadDraft=null;   // open popup; draft is set while editing

function squadOf(id){const s=tour&&tour.squads&&tour.squads[id];return Array.isArray(s)?s:[];}
function sameSquadPlayer(a,b){
  if(a.id||b.id)return a.id===b.id;
  return a.name.trim().toLowerCase()===b.name.trim().toLowerCase();
}
// Latest roster details for a squad entry; guests and removed players keep
// the name that was saved with the squad.
function squadPlayer(x){return (x.id&&_players.find(p=>p.id===x.id))||{name:x.name};}
// Teams are usually named after their captain ("Manoj"), so mark the one squad
// player that name points to. No mark when it matches nobody, or several.
// A captain chosen in the randomizer is marked on the entry and wins.
function captainIndex(id,list){
  const set=list.findIndex(x=>x.captain);
  if(set>=0)return set;
  const cap=teamName(id).trim().toLowerCase();
  const names=list.map(x=>squadPlayer(x).name.trim().toLowerCase());
  for(const hit of [n=>n===cap,n=>n.split(/\s+/)[0]===cap]){
    const at=names.flatMap((n,i)=>hit(n)?[i]:[]);
    if(at.length)return at.length===1?at[0]:-1;
  }
  return -1;
}
function captainFirst(list,cap){return list.map((x,i)=>i).sort((a,b)=>(b===cap)-(a===cap));}
// Copy of a squad for the tournament history record.
function squadSnapshot(id){
  const list=squadOf(id),cap=captainIndex(id,list);
  return captainFirst(list,cap).map(i=>{
    const out={name:squadPlayer(list[i]).name};
    if(i===cap)out.captain=true;
    if(!list[i].id)out.guest=true;
    return out;
  });
}
function carrySquads(names,count){
  const out={};
  const label=(map,id)=>(map[id]||('Team '+id)).trim().toLowerCase();
  const old=IDS.slice(0,tour.num_teams);
  IDS.slice(0,count).forEach(id=>{
    const from=old.find(o=>label(tour.team_names||{},o)===label(names,id));
    if(from&&squadOf(from).length)out[id]=squadOf(from);
  });
  return out;
}

function teamLink(id){return `<button type="button" class="team-link" onclick="openSquad('${esc(id)}')" title="See the squad">${esc(teamName(id))}</button>`;}

function squadListHTML(id){
  const list=squadOf(id);
  if(!list.length)return '<div class="squad-none">No players added yet</div>';
  const cap=captainIndex(id,list);
  return captainFirst(list,cap).map(i=>{
    const p=squadPlayer(list[i]);
    const meta=[list[i].id?'':'Guest',p.jersey_no!=null?'#'+p.jersey_no:'',p.position].filter(Boolean).join(' · ');
    const pic=p.photo_url?`<img class="squad-pic" src="${esc(p.photo_url)}" alt="" loading="lazy">`
      :`<span class="squad-pic">${esc(initials(p.name))}</span>`;
    return `<div class="squad-row">${pic}<span class="squad-name">${esc(p.name)}</span>
      ${i===cap?'<span class="squad-cap">Captain</span>':''}${meta?`<span class="player-meta">${esc(meta)}</span>`:''}</div>`;
  }).join('');
}

function savedSquadCount(){return IDS.slice(0,tour.num_teams).filter(id=>squadOf(id).length).length;}
function renderSquads(){
  const el=document.getElementById('t-squad-list');
  if(!el||!tour)return;
  document.getElementById('t-squads-clear').hidden=!savedSquadCount();
  el.innerHTML=IDS.slice(0,tour.num_teams).map(id=>{
    const n=squadOf(id).length;
    return `<div class="card squad-card">
      <div class="squad-hd">${teamBadge(id)}<span class="squad-title">${esc(teamName(id))}</span>
        <span class="player-meta">${n} player${n===1?'':'s'}</span></div>
      ${squadListHTML(id)}
      ${squadActionsHTML(id)}
    </div>`;
  }).join('');
}

function squadActionsHTML(id){
  const n=squadOf(id).length;
  return `<div class="squad-acts edit-only"><button class="add-scorer-btn" onclick="editSquad('${esc(id)}')">${n?'✎ Edit squad':'+ Add players'}</button>
    ${n?`<button class="add-scorer-btn" onclick="deleteSquads('${esc(id)}')">🗑 Delete squad</button>`:''}</div>`;
}

function openSquad(id){_squadTeam=id;_squadDraft=null;renderSquadModal();}
function editSquad(id){if(!requireEditor())return;
  _squadTeam=id;_squadDraft=squadOf(id).slice();renderSquadModal();
}
function closeSquad(){
  _squadTeam=null;_squadDraft=null;
  const el=document.getElementById('squad-modal');if(el)el.style.display='none';
}

function renderSquadModal(){
  let el=document.getElementById('squad-modal');
  if(!el){
    el=document.createElement('div');el.id='squad-modal';el.className='club-modal';
    el.setAttribute('role','dialog');el.setAttribute('aria-modal','true');
    // Tapping outside closes the list, but never throws away unsaved picks.
    el.addEventListener('click',e=>{if(e.target===el&&!_squadDraft)closeSquad();});
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&_squadTeam&&!_squadDraft)closeSquad();});
    document.body.appendChild(el);
  }
  const id=_squadTeam,editing=!!_squadDraft;
  el.setAttribute('aria-label',teamName(id)+' squad');
  el.innerHTML=`<div class="card squad-box">
    <div class="squad-hd">${teamBadge(id)}<span class="squad-title">${esc(teamName(id))}</span>
      ${editing?'<span class="player-meta" id="squad-count"></span>':'<button class="del" onclick="closeSquad()" aria-label="Close">✕</button>'}</div>
    ${editing?`<div class="muted squad-help">Tap a player to add or remove them. A player can only be in one squad, so picking someone from another squad moves them here.</div>
      <input type="search" id="squad-find" placeholder="Find a player" oninput="renderSquadPicks()">
      <div class="squad-picks" id="squad-picks"></div>
      <div class="rz-links"><button type="button" onclick="_squadDraft=[];renderSquadPicks()">Remove everyone</button></div>
      <label for="squad-guest">Player from outside the club</label>
      <div class="squad-guest"><input type="text" id="squad-guest" maxlength="60" placeholder="Type their name, then Add" onkeydown="if(event.key==='Enter')addSquadGuest()">
        <button class="btn sm" onclick="addSquadGuest()">Add</button></div>
      <div class="row2"><button class="btn squad-cancel" onclick="closeSquad()">Cancel</button><button class="btn" id="squad-save" onclick="saveSquad()">Save squad</button></div>`
    :squadListHTML(id)+squadActionsHTML(id)}
  </div>`;
  el.style.display='flex';
  if(editing)renderSquadPicks();
}

// Roster players by id, guests by their place in the draft.
function renderSquadPicks(){
  const box=document.getElementById('squad-picks');
  if(!box||!_squadDraft)return;
  const q=document.getElementById('squad-find').value.trim().toLowerCase();
  const others=IDS.slice(0,tour.num_teams).filter(t=>t!==_squadTeam);
  const chip=(name,on,note,call)=>`<button type="button" class="squad-chip ${on?'on':''}" aria-pressed="${on}" onclick="${call}">${on?'✓ ':''}${esc(name)}${note?` <small>${esc(note)}</small>`:''}</button>`;
  const guests=_squadDraft.map((x,i)=>({x,i})).filter(({x})=>!_players.some(p=>p.id===x.id))
    .filter(({x})=>x.name.toLowerCase().includes(q)).map(({x,i})=>chip(x.name,true,x.id?'':'guest',`dropSquadPick(${i})`));
  const roster=_players.slice().sort((a,b)=>a.name.localeCompare(b.name)).filter(p=>p.name.toLowerCase().includes(q)).map(p=>{
    const on=_squadDraft.some(x=>x.id===p.id);
    const from=on?null:others.find(t=>squadOf(t).some(x=>x.id===p.id));
    return chip(p.name,on,from?'with '+teamName(from):'',`toggleSquadPick('${p.id}')`);
  });
  box.innerHTML=guests.concat(roster).join('')||'<div class="squad-none">No player found</div>';
  document.getElementById('squad-count').textContent=_squadDraft.length+' picked';
}
function toggleSquadPick(pid){
  const at=_squadDraft.findIndex(x=>x.id===pid);
  if(at>=0)_squadDraft.splice(at,1);
  else{const p=_players.find(x=>x.id===pid);if(p)_squadDraft.push({id:p.id,name:p.name});}
  renderSquadPicks();
}
function dropSquadPick(i){_squadDraft.splice(i,1);renderSquadPicks();}
function addSquadGuest(){
  const inp=document.getElementById('squad-guest'),name=inp.value.trim();
  if(!name)return;
  if(!_squadDraft.some(x=>sameSquadPlayer(x,{name})))_squadDraft.push({name});
  inp.value='';
  renderSquadPicks();
}
// Empties one team's squad, or every squad in the current cup when no team is
// given. Teams, fixtures, scores and Cup history are not touched.
async function deleteSquads(id){if(!requireEditor())return false;
  const what=id?teamName(id)+'\'s squad':'all squads in this cup';
  if(!confirm('Delete '+what+'?\n\nThe players stay on the roster, and scores and history are not touched. This can\'t be undone.'))return false;
  // Start from what's saved now, so someone else's changes to other teams stay.
  const cur=await supa.from('tournaments').select('*').eq('id',tour.id).single();
  let error=cur.error,squads={};
  if(!error){
    if(id){squads={...cur.data.squads};delete squads[id];}
    const res=await supa.from('tournaments').update({squads}).eq('id',tour.id).select('id');
    error=res.error||(res.data&&res.data.length?null:{message:'You may have been signed out. Sign in again and retry.'});
  }
  if(error){alert('Could not delete '+what+'.\n\n'+(error.message||''));return false;}
  tour.squads=squads;
  if(_squadTeam)closeSquad();
  renderSquads();
  return true;
}
// From the Squads tab this also drops any draw waiting in the randomizer.
async function deleteAllSquads(){if(await deleteSquads())rzForget();}
async function saveSquad(){if(!requireEditor())return;
  addSquadGuest();   // a name typed but not yet added still counts
  const id=_squadTeam,mine=_squadDraft,btn=document.getElementById('squad-save');
  btn.disabled=true;
  // Start from what's saved now, so two people filling in different squads
  // at the same time don't wipe each other's.
  const cur=await supa.from('tournaments').select('*').eq('id',tour.id).single();
  let error=cur.error;
  if(!error){
    const squads={};
    Object.entries(cur.data.squads||{}).forEach(([t,list])=>{
      if(t!==id)squads[t]=list.filter(x=>!mine.some(m=>sameSquadPlayer(m,x)));
    });
    squads[id]=mine;
    ({error}=await supa.from('tournaments').update({squads}).eq('id',tour.id));
    if(!error)tour.squads=squads;
  }
  if(error){
    btn.disabled=false;
    alert('Could not save the squad.\n\n'+(error.message||'')+'\n\nIf this mentions a missing column, run migrations/schema-squads.sql in Supabase.');
    return;
  }
  closeSquad();
  renderSquads();
}

function isLeague(m){return !m.stage||m.stage==='league';}
function isKnockout(m){return !isLeague(m);}
function leagueLabel(m){return 'Match '+m.match_no+(cupGroups()>1?' · Group '+groupOf(m.home_team):'');}

// One match card with editable score boxes + goal scorers.
function matchCardHTML(m,title){
  const played=isPlayed(m);
  // Show a saved score even when the other side is still blank.
  const hv=m.home_goals??'';
  const av=m.away_goals??'';
  const showPens=isKnockout(m)&&played&&m.home_goals===m.away_goals;
  return `<div class="match-card" id="mc-${m.id}">
      <div class="match-hd"><span>${title}</span>
        <span class="pill ${played?'pill-played':'pill-not'}" id="badge-${m.id}">${played?'✓ Played':'Not played'}</span></div>
      <div class="match-row">
        <div class="tn">${teamBadge(m.home_team)} ${teamLink(m.home_team)}</div>
        <input class="sc-inp" type="number" inputmode="numeric" min="0" max="99" placeholder="–" value="${hv}" onchange="saveScore('${m.id}','h',this.value)">
        <div class="vs-dot">vs</div>
        <input class="sc-inp" type="number" inputmode="numeric" min="0" max="99" placeholder="–" value="${av}" onchange="saveScore('${m.id}','a',this.value)">
        <div class="tn r">${teamLink(m.away_team)} ${teamBadge(m.away_team)}</div>
      </div>
      <div class="scorers-section">
        <div class="scorers-hd">⚽ Goal scorers</div>
        <div id="goals-${m.id}"></div>
        <button class="add-scorer-btn" onclick="addGoal('${m.id}')">+ add scorer</button>
      </div>
      ${showPens?penSectionHTML(m):''}</div>`;
}

// Penalty shootout entry — shown only when a knockout match ends level.
// Stored on the match (pens_home/pens_away + pen_scorers), kept out of the
// goals table so shootout goals never count toward the top-scorer tally.
function penSectionHTML(m){
  const ph=(m.pens_home!=null)?m.pens_home:'';
  const pa=(m.pens_away!=null)?m.pens_away:'';
  const w=knockoutWinner(m);
  const foot=w
    ? `<div class="pen-winner">✓ ${esc(teamName(w))} win on penalties</div>`
    : `<div class="pen-hint">Enter the shootout score to decide the winner.</div>`;
  return `<div class="pens-section">
        <div class="scorers-hd">🥅 Penalty shootout <span class="pen-note">(not counted in top scorers)</span></div>
        <div class="pens-score-row">
          <span class="pens-team">${esc(teamName(m.home_team))}</span>
          <input class="sc-inp pens-inp" type="number" inputmode="numeric" min="0" max="99" placeholder="–" value="${ph}" onchange="savePenScore('${m.id}','h',this.value)">
          <span class="vs-dot">–</span>
          <input class="sc-inp pens-inp" type="number" inputmode="numeric" min="0" max="99" placeholder="–" value="${pa}" onchange="savePenScore('${m.id}','a',this.value)">
          <span class="pens-team r">${esc(teamName(m.away_team))}</span>
        </div>
        <div id="pens-${m.id}"></div>
        <button class="add-scorer-btn" onclick="addPenScorer('${m.id}')">+ add penalty scorer</button>
        ${foot}
      </div>`;
}

// Draws one card again, for instance to show the shootout after a draw, and
// keeps the cursor in the box it was in.
function refreshCard(m){
  const card=document.getElementById('mc-'+m.id);if(!card)return;
  const at=[...card.querySelectorAll('input,select,button')].indexOf(document.activeElement);
  card.outerHTML=matchCardHTML(m,koTitle(m));
  renderMatchGoals(m.id);renderPenScorers(m.id);
  const box=document.getElementById('mc-'+m.id).querySelectorAll('input,select,button')[at];
  if(box)box.focus();
}

function renderPenScorers(matchId){
  const m=tMatches.find(x=>x.id===matchId);
  const cont=document.getElementById('pens-'+matchId);
  if(!cont||!m)return;
  const list=Array.isArray(m.pen_scorers)?m.pen_scorers:[];
  cont.innerHTML=list.map((g,idx)=>`<div class="scorer-entry">
    <select class="team-sel" onchange="setPenField('${matchId}',${idx},'team',this.value)">
      <option value="${esc(m.home_team)}" ${g.team===m.home_team?'selected':''}>${esc(teamName(m.home_team))}</option>
      <option value="${esc(m.away_team)}" ${g.team===m.away_team?'selected':''}>${esc(teamName(m.away_team))}</option>
    </select>
    <input class="name-inp" type="text" placeholder="penalty scorer" value="${esc(g.scorer)}" onchange="setPenField('${matchId}',${idx},'scorer',this.value)">
    <button class="rm-btn" onclick="removePenScorer('${matchId}',${idx})">×</button></div>`).join('');
}

function renderMatches(){
  const el=document.getElementById('t-match-list');
  const league=tMatches.filter(isLeague);
  if(!league.length&&_cupError){el.innerHTML='<div class="empty">Couldn’t load the cup. Check your connection and reload the page.</div>';return;}
  if(!tMatches.length){el.innerHTML='<div class="empty">No fixtures — generate in Setup</div>';return;}
  const pick=matchFilters(),ko=knockoutPlan().filter(x=>x.m&&pick.test(x.m)),list=league.filter(pick.test);
  const hd=t=>ko.length&&list.length?`<div class="scorers-hd">${t}</div>`:'';
  el.innerHTML=pick.html+hd('Knockout')+ko.map(x=>matchCardHTML(x.m,x.title)).join('')
    +hd(cupGroups()>1?'Groups':'League')+list.map(m=>matchCardHTML(m,leagueLabel(m))).join('')
    +(ko.length||list.length?'':'<div class="empty">No matches here</div>');
  list.concat(ko.map(x=>x.m)).forEach(m=>{renderMatchGoals(m.id);renderPenScorers(m.id);});
}
// A big cup has too many matches to scroll through: choose a group, a team or
// what is still to play. A choice that no longer exists shows everything.
let _matchFilter='all';
function setMatchFilter(v){_matchFilter=v;renderMatches();}
function matchFilters(){
  if(tour.num_teams<8)return {html:'',test:()=>true};
  const groups=cupGroups();
  const top=[['all','All matches',()=>true],['todo','Not played yet',m=>!isPlayed(m)]];
  if(tMatches.some(isKnockout)&&tMatches.some(isLeague))top.push(['ko','Knockout matches',isKnockout]);
  const byGroup=groups>1?range(groups).map(g=>['g'+g,'Group '+g,m=>isLeague(m)&&groupOf(m.home_team)===g]):[];
  const byTeam=IDS.slice(0,tour.num_teams).map(id=>['t'+id,teamName(id),m=>m.home_team===id||m.away_team===id]);
  const on=[...top,...byGroup,...byTeam].find(([k])=>k===_matchFilter)||top[0];
  const opts=l=>l.map(([k,label])=>`<option value="${k}" ${k===on[0]?'selected':''}>${esc(label)}</option>`).join('');
  return {test:on[2],html:`<select class="match-filter" aria-label="Which matches to show" onchange="setMatchFilter(this.value)">${opts(top)}
    ${byGroup.length?`<optgroup label="Groups">${opts(byGroup)}</optgroup>`:''}<optgroup label="Teams">${opts(byTeam)}</optgroup></select>`};
}

function renderMatchGoals(matchId){
  const m=tMatches.find(x=>x.id===matchId);
  const cont=document.getElementById('goals-'+matchId);
  if(!cont)return;
  const list=tGoals.filter(g=>g.match_id===matchId);
  cont.innerHTML=list.map(g=>`<div class="scorer-entry">
    <select class="team-sel" onchange="setGoalField('${g.id}','team',this.value)">
      <option value="${esc(m.home_team)}" ${g.team===m.home_team?'selected':''}>${esc(teamName(m.home_team))}</option>
      <option value="${esc(m.away_team)}" ${g.team===m.away_team?'selected':''}>${esc(teamName(m.away_team))}</option>
    </select>
    <input class="name-inp" type="text" placeholder="scorer name" value="${esc(g.scorer)}" onchange="setGoalField('${g.id}','scorer',this.value)">
    <button class="rm-btn" onclick="removeGoal('${g.id}')">×</button></div>`).join('');
}

function updatePlayedBadge(matchId){
  const m=tMatches.find(x=>x.id===matchId);
  const b=document.getElementById('badge-'+matchId);
  if(!b)return;
  const played=isPlayed(m);
  b.className='pill '+(played?'pill-played':'pill-not');
  b.textContent=played?'✓ Played':'Not played';
}

function computeStandings(){
  const teamIds=IDS.slice(0,tour.num_teams);
  const T={};teamIds.forEach(t=>{T[t]={p:0,w:0,d:0,l:0,gf:0,ga:0,pts:0};});
  // A straight knockout has no league, so there every match counts.
  tMatches.filter(m=>(isLeague(m)||_fmt.type==='knockout')&&isPlayed(m)).forEach(m=>{
    const h=m.home_goals,a=m.away_goals,ht=T[m.home_team],at=T[m.away_team];
    if(!ht||!at)return;
    ht.p++;at.p++;ht.gf+=h;ht.ga+=a;at.gf+=a;at.ga+=h;
    if(h>a){ht.w++;ht.pts+=3;at.l++;}else if(h<a){at.w++;at.pts+=3;ht.l++;}else{ht.d++;ht.pts++;at.d++;at.pts++;}
  });
  return teamIds.map(t=>({id:t,...T[t],gd:T[t].gf-T[t].ga})).sort((a,b)=>b.pts-a.pts||b.gd-a.gd||b.gf-a.gf);
}

// The same rows, one list per group.
function groupRows(rows){
  return range(cupGroups()).map(g=>rows.filter(r=>groupOf(r.id)===g));
}

function computeScorers(){
  const ids=new Set(tMatches.map(m=>m.id));
  const tally={};
  tGoals.forEach(g=>{
    if(!ids.has(g.match_id))return;
    if(!g.scorer||!g.scorer.trim())return;
    const key=g.scorer.trim().toLowerCase()+'|'+g.team;
    if(tally[key])tally[key].goals++;else tally[key]={name:g.scorer.trim(),team:g.team,goals:1};
  });
  return Object.values(tally).sort((a,b)=>b.goals-a.goals);
}

function renderTable(){
  const played=tMatches.filter(isPlayed);
  const wrap=document.getElementById('t-table-wrap');
  if(!played.length&&_fmt.type==='league'){wrap.innerHTML='<div class="empty">No matches played yet</div>';renderScorers();return;}
  const rows=computeStandings();
  const groups=cupGroups(),through=groups>1?placesThrough():1;   // rows shown in gold
  const dash='<span class="dash">–</span>';
  const table=list=>`<div class="tbl-wrap"><table><thead><tr><th>Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GF</th><th>GA</th><th>GD</th><th>Pts</th></tr></thead><tbody>${list.map((r,i)=>`<tr class="${i<through&&r.p>0?'gold':''}">
    <td title="${esc(teamName(r.id))}">${groups===1&&i===0&&r.p>0?'🥇 ':''}${teamBadge(r.id)} ${teamLink(r.id)}</td>
    <td>${r.p||dash}</td><td>${r.p?r.w:dash}</td><td>${r.p?r.d:dash}</td><td>${r.p?r.l:dash}</td>
    <td>${r.p?r.gf:dash}</td><td>${r.p?r.ga:dash}</td>
    <td class="${r.gd>0?'gd-pos':r.gd<0?'gd-neg':''}">${r.p?(r.gd>0?'+':'')+r.gd:dash}</td>
    <td style="font-weight:700">${r.p?r.pts:dash}</td></tr>`).join('')}</tbody></table></div>`;
  let html=_fmt.type==='knockout'?'':groups===1?table(rows):groupRows(rows).map((list,g)=>`<div class="scorers-hd">Group ${g+1}</div>${table(list)}`).join('');
  const top=rows[0],league=tMatches.filter(isLeague);
  if(_fmt.type==='league'&&!_fmt.bracket.length&&league.length&&league.every(isPlayed))
    html+=`<div class="card"><div class="card-hd" style="margin:0">🏆 Champion: ${esc(teamName(top.id))}</div></div>`;
  wrap.innerHTML=html+knockoutHTML();
  renderScorers();
}

function renderScorers(){
  const all=computeScorers();
  const el=document.getElementById('t-scorers');
  el.innerHTML=all.length?all.map((s,i)=>`<div class="top-row"><div class="rank">${i===0?'🥇':i===1?'🥈':i===2?'🥉':i+1}</div>${teamBadge(s.team)}
    <div class="player-info"><div class="player-name cap">${esc(s.name)}</div><div class="player-meta">${esc(teamName(s.team))}</div></div>
    <div class="top-goals">${esc(s.goals)}</div></div>`).join(''):'<div class="empty">No goals logged yet</div>';
}

// ---- Matchday live graphics (shareable broadcast card) ----
let mdMatchId=null,mdPollTimer=null;

function mdStatusOf(m){
  const map=_settings.match_status||{};
  if(map[m.id])return map[m.id];
  return isPlayed(m)?'ft':'up';
}
function mdSetStatus(v){if(!requireEditor())return;
  if(!mdMatchId)return;
  if(!_settings.match_status)_settings.match_status={};
  _settings.match_status[mdMatchId]=v;
  saveSettings();
  mdRenderPreview();
}
function mdScore(m){
  if(isPlayed(m))return [m.home_goals,m.away_goals];
  const gs=tGoals.filter(g=>g.match_id===m.id);
  return [gs.filter(g=>g.team===m.home_team).length, gs.filter(g=>g.team===m.away_team).length];
}
function mdGoalsFor(m){
  return tGoals.filter(g=>g.match_id===m.id).slice()
    .sort((a,b)=>new Date(a.created_at||0)-new Date(b.created_at||0));
}
function mdStageLabel(m){
  return isKnockout(m)?koTitle(m):cupGroups()>1?leagueLabel(m):'League · Match '+m.match_no;
}
function mdMatchLabel(m){
  const stage=isKnockout(m)?koTitle(m):leagueLabel(m);
  const [h,a]=mdScore(m);
  const sc=(isPlayed(m)||mdStatusOf(m)==='live')?` (${h}-${a})`:'';
  return `${stage}: ${teamName(m.home_team)} v ${teamName(m.away_team)}${sc}`;
}

function renderMatchday(){
  const sel=document.getElementById('md-match');
  const wrap=document.getElementById('md-preview');
  if(!sel||!wrap)return;
  const list=tMatches.slice().sort((a,b)=>(a.match_no||999)-(b.match_no||999));
  if(!list.length){
    sel.innerHTML='<option value="">No fixtures yet</option>';
    wrap.innerHTML='<div class="empty">Generate fixtures in Setup first</div>';
    return;
  }
  if(!mdMatchId||!list.find(m=>m.id===mdMatchId)){
    const live=list.find(m=>mdStatusOf(m)==='live');
    const upcoming=list.find(m=>!isPlayed(m));
    mdMatchId=(live||upcoming||list[0]).id;
  }
  sel.innerHTML=list.map(m=>`<option value="${m.id}" ${m.id===mdMatchId?'selected':''}>${escAttr(mdMatchLabel(m))}</option>`).join('');
  const stSel=document.getElementById('md-status');
  const cur=list.find(m=>m.id===mdMatchId);
  if(stSel&&cur)stSel.value=mdStatusOf(cur);
  mdRenderPreview();
}
function mdSelectMatch(id){mdMatchId=id;renderMatchday();}

// ---- Shared, data-driven graphic (used by tournament + custom matchday) ----
// A normalized card = {comp,stage,home,away,homeBadge,awayBadge,hs,as,status,events,evHead}
// events = [{side:'home'|'away'|'none', type:'goal'|'yellow'|'red'|'sub'|'note', text}]
function mdEventIcon(t){return ({goal:'⚽',yellow:'🟨',red:'🟥',sub:'🔁',note:'💬'})[t]||'⚽';}
function mdInitial(n){const s=(n||'').trim();return s?s[0].toUpperCase():'?';}

function mdNormFromTournament(m){
  const st=mdStatusOf(m);const sc=mdScore(m);
  const events=mdGoalsFor(m).map(g=>({side:g.team===m.away_team?'away':'home',type:'goal',text:(g.scorer&&g.scorer.trim())?g.scorer.trim():'Goal'}));
  return {comp:(tour&&tour.name)?tour.name:clubShort(),stage:mdStageLabel(m),home:teamName(m.home_team),away:teamName(m.away_team),
    homeBadge:(m.home_team||'?'),awayBadge:(m.away_team||'?'),hs:sc[0],as:sc[1],status:st,events:events,evHead:'⚽ Goals'};
}
function mdNormCustom(){
  const c=cmModel();
  const hs=(c.hs===''||c.hs==null)?0:(Number(c.hs)||0);
  const as=(c.as===''||c.as==null)?0:(Number(c.as)||0);
  return {comp:c.comp||clubName(),stage:c.stage||'',home:c.home||'Home',away:c.away||'Away',
    homeBadge:mdInitial(c.home||'H'),awayBadge:mdInitial(c.away||'A'),hs:hs,as:as,status:c.status||'up',
    events:(c.events||[]).map(e=>({side:e.side||'none',type:e.type||'note',text:e.text||''})),evHead:'📋 Events'};
}

function mdPreviewHTML(d){
  const stCls=d.status==='live'?'live':d.status==='ft'?'ft':'up';
  const stTxt=d.status==='live'?'● Live':d.status==='ft'?'Full-time':'Upcoming';
  const nums=(d.status==='up')?`<span class="dash" style="font-size:26px">vs</span>`:`${esc(d.hs)}<span class="dash">-</span>${esc(d.as)}`;
  const evs=(d.events||[]).filter(e=>(e.text&&e.text.trim())||e.type==='goal');
  const ev=evs.length?evs.map(e=>{
    if(e.side==='none'||e.type==='note')
      return `<div class="md-ev note"><span class="md-ev-ball">${mdEventIcon(e.type)}</span><span class="md-ev-nm" style="text-align:center;font-style:italic;color:var(--muted)">${escAttr(e.text||'')}</span></div>`;
    const away=e.side==='away';
    return `<div class="md-ev ${away?'away':''}"><span class="md-ev-ball">${mdEventIcon(e.type)}</span><span class="md-ev-nm">${escAttr(e.text||'Goal')}</span></div>`;
  }).join(''):'<div class="md-empty-ev">No events yet</div>';
  return `<div class="md-card">
    <div class="md-top"><span class="md-comp">${escAttr(d.comp||'')}</span>
      <span class="md-status ${stCls}">${stTxt}</span></div>
    <div class="md-stage">${escAttr(d.stage||'')}</div>
    <div class="md-score">
      <div class="md-team home"><div class="md-badge">${escAttr(d.homeBadge||'?')}</div><div class="md-tn">${escAttr(d.home||'Home')}</div></div>
      <div class="md-nums">${nums}</div>
      <div class="md-team away"><div class="md-badge">${escAttr(d.awayBadge||'?')}</div><div class="md-tn">${escAttr(d.away||'Away')}</div></div>
    </div>
    <div class="md-events"><div class="md-ev-hd">${escAttr(d.evHead||'Events')}</div>${ev}</div>
    <div class="md-foot">${esc(clubName())}</div>
  </div>`;
}

function mdRenderPreview(){
  const wrap=document.getElementById('md-preview');
  if(!wrap)return;
  const m=tMatches.find(x=>x.id===mdMatchId);
  if(!m){wrap.innerHTML='<div class="empty">Pick a match</div>';return;}
  wrap.innerHTML=mdPreviewHTML(mdNormFromTournament(m));
}

async function mdRefresh(){
  if(!supa){mdRenderPreview();return;}
  try{await loadTournament();}catch(e){console.error(e);}
  renderMatchday();
}
function mdStartPolling(){
  mdStopPolling();
  mdPollTimer=setInterval(async()=>{
    if(!supa)return;
    const live=document.getElementById('t-live');
    if(!live||!live.classList.contains('on')){mdStopPolling();return;}
    try{await loadTournament();}catch(e){console.error(e);}
    renderMatchday();
  },15000);
}
function mdStopPolling(){if(mdPollTimer){clearInterval(mdPollTimer);mdPollTimer=null;}}

function mdRoundRect(ctx,x,y,w,h,r){
  ctx.beginPath();
  if(ctx.roundRect){ctx.roundRect(x,y,w,h,r);return;}
  ctx.moveTo(x+r,y);
  ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);
  ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);
  ctx.closePath();
}
function mdBadgeCircle(ctx,cx,cy,r,letter,away){
  const g=ctx.createLinearGradient(cx-r,cy-r,cx+r,cy+r);
  if(away){g.addColorStop(0,'#e0492f');g.addColorStop(1,'#c0392b');}
  else{g.addColorStop(0,'#e8c766');g.addColorStop(1,'#b8902b');}
  ctx.fillStyle=g;ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fill();
  ctx.lineWidth=5;ctx.strokeStyle='#ffffff';ctx.stroke();
  ctx.fillStyle=away?'#fff':'#1a1205';
  ctx.font='700 '+Math.round(r*0.95)+'px Georgia, serif';
  ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText((letter||'?'),cx,cy+2);
}
function mdFitText(ctx,text,max,startPx,font){
  let px=startPx;
  do{ctx.font=font.replace('%',px);if(ctx.measureText(text).width<=max)break;px-=4;}while(px>18);
  return px;
}
// Draw the shareable graphic (1080x1350 portrait) onto #md-canvas from a
// normalized card object (see mdNormFromTournament / mdNormCustom).
function mdDrawData(d){
  const c=document.getElementById('md-canvas');
  const ctx=c.getContext('2d');
  const W=1080,H=1350;
  ctx.clearRect(0,0,W,H);
  const bg=ctx.createLinearGradient(0,0,0,H);
  bg.addColorStop(0,'#0c1a36');bg.addColorStop(.55,'#0a1428');bg.addColorStop(1,'#0b1122');
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);
  const glow=ctx.createRadialGradient(W/2,-120,60,W/2,-120,760);
  glow.addColorStop(0,'rgba(212,175,55,.20)');glow.addColorStop(1,'rgba(212,175,55,0)');
  ctx.fillStyle=glow;ctx.fillRect(0,0,W,760);
  ctx.strokeStyle='rgba(212,175,55,.5)';ctx.lineWidth=4;
  mdRoundRect(ctx,26,26,W-52,H-52,40);ctx.stroke();

  const st=d.status||'up';
  ctx.textAlign='center';ctx.textBaseline='alphabetic';

  ctx.fillStyle='#e8c766';ctx.font='700 30px Georgia, serif';
  ctx.fillText((d.comp||clubShort()).toUpperCase(),W/2,120);
  if(d.stage){ctx.fillStyle='#62748f';ctx.font='600 22px -apple-system, sans-serif';ctx.fillText(d.stage.toUpperCase(),W/2,160);}

  const stTxt=st==='live'?'● LIVE':st==='ft'?'FULL-TIME':'UPCOMING';
  ctx.font='800 24px -apple-system, sans-serif';
  const pw=ctx.measureText(stTxt).width+52,px=W/2-pw/2,py=196,ph=48;
  ctx.fillStyle=st==='live'?'#c0392b':(st==='ft'?'#1a2c4a':'#12233f');
  mdRoundRect(ctx,px,py,pw,ph,24);ctx.fill();
  if(st!=='live'){ctx.strokeStyle='rgba(212,175,55,.45)';ctx.lineWidth=2;mdRoundRect(ctx,px,py,pw,ph,24);ctx.stroke();}
  ctx.fillStyle=st==='live'?'#fff':(st==='ft'?'#9fb0c9':'#e8c766');
  ctx.textBaseline='middle';ctx.fillText(stTxt,W/2,py+ph/2+1);
  ctx.textBaseline='alphabetic';

  const cyBadge=440,rBadge=92,leftX=250,rightX=830;
  mdBadgeCircle(ctx,leftX,cyBadge,rBadge,(d.homeBadge||'?'),false);
  mdBadgeCircle(ctx,rightX,cyBadge,rBadge,(d.awayBadge||'?'),true);
  ctx.fillStyle='#fff';
  const hn=d.home||'Home',an=d.away||'Away';
  let fp=mdFitText(ctx,hn,340,34,'700 %px -apple-system, sans-serif');
  ctx.font='700 '+fp+'px -apple-system, sans-serif';ctx.fillText(hn,leftX,cyBadge+rBadge+56);
  fp=mdFitText(ctx,an,340,34,'700 %px -apple-system, sans-serif');
  ctx.font='700 '+fp+'px -apple-system, sans-serif';ctx.fillText(an,rightX,cyBadge+rBadge+56);
  if(st==='up'){
    ctx.fillStyle='#d4af37';ctx.font='700 46px Georgia, serif';ctx.fillText('vs',W/2,cyBadge+16);
  }else{
    ctx.fillStyle='#fff';ctx.font='700 130px Georgia, serif';
    ctx.fillText(d.hs+'',W/2-70,cyBadge+44);
    ctx.fillText(d.as+'',W/2+70,cyBadge+44);
    ctx.fillStyle='#d4af37';ctx.font='700 70px Georgia, serif';ctx.fillText('-',W/2,cyBadge+34);
  }

  let y=720;
  ctx.strokeStyle='rgba(212,175,55,.25)';ctx.lineWidth=2;
  ctx.beginPath();ctx.setLineDash([8,8]);ctx.moveTo(90,y);ctx.lineTo(W-90,y);ctx.stroke();ctx.setLineDash([]);
  y+=52;
  ctx.fillStyle='#e8c766';ctx.font='800 24px -apple-system, sans-serif';ctx.textAlign='center';
  ctx.fillText((d.evHead||'EVENTS').toUpperCase(),W/2,y);
  y+=20;
  const evs=(d.events||[]).filter(e=>(e.text&&e.text.trim())||e.type==='goal');
  if(!evs.length){
    ctx.fillStyle='#62748f';ctx.font='400 26px -apple-system, sans-serif';
    ctx.fillText('No events yet',W/2,y+50);
  }else{
    const maxLines=14;
    evs.slice(0,maxLines).forEach(e=>{
      y+=48;
      const icon=mdEventIcon(e.type);
      const nm=(e.text&&e.text.trim())?e.text.trim():'Goal';
      if(e.side==='none'||e.type==='note'){
        ctx.textAlign='center';ctx.fillStyle='#9fb0c9';ctx.font='italic 400 25px -apple-system, sans-serif';
        ctx.fillText(icon+'  '+nm,W/2,y);
      }else if(e.side==='away'){
        ctx.textAlign='right';ctx.fillStyle='#fff';ctx.font='600 28px -apple-system, sans-serif';
        const nmW=ctx.measureText(nm).width;ctx.fillText(nm,W-120,y);
        ctx.font='400 24px -apple-system, sans-serif';ctx.fillText(icon,W-120-nmW-14,y);
      }else{
        ctx.textAlign='left';ctx.font='400 24px -apple-system, sans-serif';ctx.fillStyle='#e8c766';
        ctx.fillText(icon,120,y);
        ctx.fillStyle='#fff';ctx.font='600 28px -apple-system, sans-serif';ctx.fillText(nm,158,y);
      }
    });
    if(evs.length>maxLines){
      y+=44;ctx.textAlign='center';ctx.fillStyle='#62748f';ctx.font='400 22px -apple-system, sans-serif';
      ctx.fillText('+ '+(evs.length-maxLines)+' more',W/2,y);
    }
  }

  ctx.textAlign='center';ctx.fillStyle='#5a6b85';ctx.font='600 20px -apple-system, sans-serif';
  const dateStr=new Date().toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'});
  ctx.fillText(clubName().toUpperCase()+'   ·   '+dateStr.toUpperCase(),W/2,H-70);
  return c;
}

function mdFileNameFromData(d){
  const s=((d.home||'home')+'-vs-'+(d.away||'away')).replace(/[^a-z0-9]+/gi,'_').replace(/^_|_$/g,'');
  return ((CLUB&&CLUB.slug)||'club')+'-'+(s||'match')+'.png';
}
function mdDownloadBlob(blob,name){
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(url);a.remove();},1500);
}
function mdExport(d,share){
  mdDrawData(d);
  document.getElementById('md-canvas').toBlob(async function(blob){
    if(!blob){alert('Could not create the image.');return;}
    const name=mdFileNameFromData(d);
    if(share){
      const file=new File([blob],name,{type:'image/png'});
      const text=`${d.home||'Home'} ${d.status==='up'?'vs':(d.hs+'-'+d.as)} ${d.away||'Away'} — ${clubName()}`;
      try{
        if(navigator.canShare&&navigator.canShare({files:[file]})){await navigator.share({files:[file],title:clubName(),text});return;}
      }catch(e){if(e&&e.name==='AbortError')return;}
      mdDownloadBlob(blob,name);
      alert('Direct sharing isn’t supported here, so the image was downloaded — post it to social media manually.');
    }else{
      mdDownloadBlob(blob,name);
    }
  },'image/png');
}
function downloadMatchday(){const m=tMatches.find(x=>x.id===mdMatchId);if(!m){alert('Pick a match first');return;}mdExport(mdNormFromTournament(m),false);}
function shareMatchday(){const m=tMatches.find(x=>x.id===mdMatchId);if(!m){alert('Pick a match first');return;}mdExport(mdNormFromTournament(m),true);}
function downloadCustom(){mdExport(mdNormCustom(),false);}
function shareCustom(){mdExport(mdNormCustom(),true);}

// ---- Custom / external matchday editor (main-page tab) ----
function cmModel(){
  return {comp:clubName(),stage:'Friendly',home:'',away:'',hs:0,as:0,status:'up',events:[],...copy(_settings.custom_match||{})};
}
function cmEdit(change){if(!requireEditor())return false;
  const was=cmModel(),c=cmModel();change(c);
  const part={};Object.keys(c).forEach(k=>{if(!mgSame(c[k],was[k]))part[k]=c[k];}); // see saveXI
  _settings.custom_match={..._settings.custom_match,...part};saveSettings();return true;
}
function cmRenderPreview(){const el=document.getElementById('cm-preview');if(el)el.innerHTML=mdPreviewHTML(mdNormCustom());renderLiveStrip();}
function cmSet(f,v){if(cmEdit(c=>{c[f]=v;}))cmRenderPreview();}
function cmSetEvent(i,f,v){if(cmEdit(c=>{if(c.events[i])c.events[i][f]=v;}))cmRenderPreview();}
function cmAddEvent(){if(cmEdit(c=>c.events.push({side:'home',type:'goal',text:''}))){cmRenderEvents();cmRenderPreview();}}
function cmAddComment(){if(cmEdit(c=>c.events.push({side:'none',type:'note',text:''}))){cmRenderEvents();cmRenderPreview();}}
function cmDelEvent(i){if(cmEdit(c=>c.events.splice(i,1))){cmRenderEvents();cmRenderPreview();}}
function cmTypeOpts(sel){return [['goal','⚽ Goal'],['yellow','🟨 Yellow'],['red','🟥 Red'],['sub','🔁 Sub'],['note','💬 Comment']].map(o=>`<option value="${o[0]}" ${o[0]===sel?'selected':''}>${o[1]}</option>`).join('');}
function cmSideOpts(sel){return [['home','Home'],['away','Away'],['none','—']].map(o=>`<option value="${o[0]}" ${o[0]===sel?'selected':''}>${o[1]}</option>`).join('');}
function cmRenderEvents(){
  const el=document.getElementById('cm-events');if(!el)return;
  const evs=cmModel().events;
  if(!evs.length){el.innerHTML='<div class="empty">No events yet. Add goals, cards or comments.</div>';return;}
  el.innerHTML=evs.map((e,i)=>`<div class="scorer-entry">
    <select class="team-sel" onchange="cmSetEvent(${i},'type',this.value)">${cmTypeOpts(e.type)}</select>
    <select class="team-sel" onchange="cmSetEvent(${i},'side',this.value)">${cmSideOpts(e.side)}</select>
    <input class="name-inp" type="text" placeholder="${e.type==='note'?'comment / commentary':'name or detail'}" value="${escAttr(e.text||'')}" oninput="cmSetEvent(${i},'text',this.value)">
    <button class="rm-btn" onclick="cmDelEvent(${i})">×</button></div>`).join('');
}
function renderCustomMatch(){
  const c=cmModel();
  const set=(id,v)=>{const el=document.getElementById(id);if(el)el.value=(v==null?'':v);};
  set('cm-comp',c.comp);set('cm-stage',c.stage);set('cm-home',c.home);set('cm-away',c.away);
  set('cm-hs',c.hs);set('cm-as',c.as);
  const st=document.getElementById('cm-status');if(st)st.value=c.status||'up';
  cmRenderEvents();cmRenderPreview();
}
function cmReset(){if(!requireEditor())return;
  if(!confirm('Clear the Live editor and start a blank match?\n\nTip: tap “Save to Matches” first if you want to keep the current one.'))return;
  _settings.custom_match={comp:'',stage:'',home:'',away:'',hs:0,as:0,status:'up',events:[]};
  saveSettings();
  renderCustomMatch();
}

// ---- Matches — this club vs other clubs (EXTERNAL games only) -------------
// The full broadcast card (teams, score, status + events) is saved to the
// `results` table from the Matchday Live editor, and rendered identically via
// mdPreviewHTML() in the Matches section + the home "Results" preview.
// Internal Cup fixtures are NOT stored here — they live in the Cup tab.
let extResults=[];
async function loadResults(){
  if(!supa){renderResults();return;}
  const r=await supa.from('results').select('*').order('created_at',{ascending:false});
  extResults=r.error?[]:(r.data||[]);
  renderResults();
}
// This club's games always take priority; the rest (e.g. internal Cup finals)
// follow. Each group keeps newest-first order from the query.
// A game involving this club (matched on its name or short name).
function isNepcaliMatch(d){d=d||{};const t=((d.home||'')+' '+(d.away||'')).toLowerCase();
  return [clubName(),clubShort()].map(n=>String(n||'').toLowerCase().replace(/\b(fc|sc|cf|afc)\b/g,'').trim()).filter(n=>n.length>=2).some(n=>t.includes(n));}
function sortedResults(){
  const nep=[],oth=[];
  extResults.forEach(r=>{(isNepcaliMatch(r.data)?nep:oth).push(r);});
  return nep.concat(oth);
}
// Simple, tappable score card that expands to the full broadcast card.
// `pfx` keeps element IDs unique between the Matches tab and the home preview
// (the same match renders in both — without a prefix the toggle hits the hidden copy).
function matchRow(row,pfx){
  const d=(row&&row.data)||{};
  const key=pfx+row.id;
  const cls=d.status==='live'?'live':d.status==='ft'?'ft':'';
  const st=d.status==='live'?'● Live':d.status==='ft'?'Full-time':'Upcoming';
  const score=d.status==='up'?'vs':`${esc(d.hs??0)} - ${esc(d.as??0)}`;
  return `<div class="match-item">
    <div class="match-simple" onclick="toggleMatchCard('${key}')">
      <div class="ms-top"><span class="ms-comp">${escAttr(d.comp||'Match')}</span>
        <span class="ms-right"><span class="ms-badge ${cls}">${st}</span><button class="ms-del" onclick="event.stopPropagation();deleteResult('${row.id}')" title="Remove match">🗑</button></span></div>
      <div class="ms-row">
        <span class="ms-team h">${escAttr(d.home||'Home')}</span>
        <span class="ms-score">${score}</span>
        <span class="ms-team a">${escAttr(d.away||'Away')}</span>
      </div>
      <div class="ms-toggle" id="mt-${key}">▾ Match center${row.created_at?`<span class="time-ago">${timeAgo(row.created_at)}</span>`:''}</div>
    </div>
    <div class="match-full" id="mf-${key}" style="display:none">
      ${mdPreviewHTML(d)}
      <button class="result-del" onclick="deleteResult('${row.id}')" title="Remove match">🗑 Remove</button>
    </div>
  </div>`;
}
function toggleMatchCard(key){
  const f=document.getElementById('mf-'+key);const t=document.getElementById('mt-'+key);
  if(!f)return;
  const open=f.style.display==='none'||!f.style.display;
  f.style.display=open?'block':'none';
  if(t)t.textContent=open?'▴ Match center':'▾ Match center';
}
function renderResults(){
  const rows=sortedResults();
  // Full "Matches" section (all saved games, simple cards → expand for full card).
  const ml=document.getElementById('matches-list');
  if(ml)ml.innerHTML=rows.length?rows.map(r=>matchRow(r,'m-')).join(''):'<div class="empty">No matches saved yet. Tap “Create new match” below, or build a rich card in the <b>Live</b> tab.</div>';
  // Home "Results" preview: last match + fold-out for the rest.
  const last=document.getElementById('lastmatch');if(!last)return;
  const rw=document.getElementById('recent-wrap');
  if(!rows.length){last.innerHTML='<div class="empty">No matches saved yet. Add one in the <b>Matches</b> tab.</div>';if(rw)rw.style.display='none';return;}
  last.innerHTML=matchRow(rows[0],'h-');
  const rest=rows.slice(1);
  if(rest.length){rw.style.display='block';document.getElementById('recent-matches').innerHTML=rest.map(r=>matchRow(r,'h-')).join('');}
  else if(rw)rw.style.display='none';
  renderDashLatest();
  updateWelcomeStats();
  renderLiveStrip();
  renderActivity();
}
function toggleNewMatch(){
  const f=document.getElementById('nm-form');const b=document.getElementById('nm-open');
  if(!f)return;
  const open=f.style.display==='none'||!f.style.display;
  f.style.display=open?'block':'none';
  if(b)b.textContent=open?'✕ Close':'＋ Create new match';
}
function toggleEdit(id,btn){
  const el=document.getElementById(id);if(!el)return;
  const open=el.style.display==='none'||!el.style.display;
  el.style.display=open?'block':'none';
  if(btn){const a=btn.querySelector('.tg-arrow');if(a)a.textContent=open?'▴':'▾';}
}
function toggleResults(){
  const el=document.getElementById('recent-matches');const t=document.getElementById('results-toggle-txt');
  const open=el.style.display==='none'||!el.style.display;
  el.style.display=open?'block':'none';t.textContent=open?'Hide earlier matches':'Show earlier matches';
}
let _savingResult=false;
function sameMatch(a,b){
  a=a||{};b=b||{};
  return (a.home||'')===(b.home||'')&&(a.away||'')===(b.away||'')&&
         (a.comp||'')===(b.comp||'')&&(Number(a.hs)||0)===(Number(b.hs)||0)&&
         (Number(a.as)||0)===(Number(b.as)||0)&&(a.status||'')===(b.status||'');
}
async function saveResult(norm){
  if(!supa){alert('Not connected to the database.');return false;}
  if(!norm||!(norm.home||'').trim()||!(norm.away||'').trim()){alert('Enter both team names first.');return false;}
  if(_savingResult)return false;                                   // block accidental double-click
  if(extResults.some(r=>sameMatch(r.data,norm))&&           // block obvious duplicates
     !confirm('A match with the same teams, score & status is already saved.\n\nSave another copy anyway?'))return false;
  _savingResult=true;
  const {error}=await supa.from('results').insert({data:norm});
  _savingResult=false;
  if(error){alert('Could not save.\n\n'+(error.message||'')+'\n\nIf it mentions a missing table/column, run migrations/schema-results.sql in Supabase.');return false;}
  await loadResults();
  alert('Saved to Matches — see it in the Matches tab and on the home page.');
  return true;
}
function saveCustomToHistory(){if(!requireEditor())return;
  const c=cmModel();
  if(!(c.home||'').trim()||!(c.away||'').trim()){alert('Enter both team names in the Live editor first.');return;}
  saveResult(mdNormCustom());
}
async function createMatch(){if(!requireEditor())return;
  const g=id=>document.getElementById(id);
  const home=(g('nm-home').value||'').trim(),away=(g('nm-away').value||'').trim();
  if(!home&&!away){alert('Enter team names first.');return;}
  const status=g('nm-status').value||'ft';
  const norm={comp:(g('nm-comp').value||'').trim()||'Match',stage:'',
    home:home||clubName(),away:away||'Away',
    homeBadge:mdInitial(home||clubName()),awayBadge:mdInitial(away||'Away'),
    hs:parseInt(g('nm-hs').value)||0,as:parseInt(g('nm-as').value)||0,
    status:status,events:[],evHead:'📋 Events'};
  if(!await saveResult(norm))return;
  ['nm-comp','nm-home','nm-away','nm-hs','nm-as'].forEach(id=>{const e=g(id);if(e)e.value='';});
}
async function deleteResult(id){if(!requireEditor())return;
  if(!confirm('Remove this match?'))return;
  await saved(supa.from('results').delete().eq('id',id).select('id'),'remove the match');
  loadResults();
}

// ---- Snaps — photos & videos gallery ---------------------------------------
let snaps=[];
const SNAP_BUCKET='snaps';
function toggleSnapForm(){
  const f=document.getElementById('snap-form');const b=document.getElementById('snap-open');
  if(!f)return;
  const open=f.style.display==='none'||!f.style.display;
  f.style.display=open?'block':'none';
  if(b)b.textContent=open?'✕ Close':'📸 Add photo / video';
}
async function loadSnaps(){
  if(!supa){renderSnaps();return;}
  const r=await supa.from('snaps').select('*').order('created_at',{ascending:false});
  snaps=r.error?[]:(r.data||[]);
  renderSnaps();
}
function snapCardHTML(s){
  const cap=s.caption?`<div class="snap-cap">${escAttr(s.caption)}</div>`:'';
  const isImg=s.type!=='video';
  const media=isImg
    ? `<img src="${escAttr(s.url)}" loading="lazy" alt="${escAttr(s.caption||'snap')}">`
    : `<video src="${escAttr(s.url)}#t=0.1" muted preload="metadata" playsinline></video><span class="snap-play">▶</span>`;
  const feat=isImg&&isHeroSnap(s.id);
  const featBtn=isImg
    ? `<button class="snap-feat${feat?' on':''}" onclick="toggleHeroSnap('${s.id}')" title="${feat?'Showing on the home background — tap to remove':'Feature this photo on the home background'}">${feat?'★ On home':'☆ Home'}</button>`
    : '';
  const when=s.created_at?`<span class="snap-when">${timeAgo(s.created_at)}</span>`:'';
  return `<div class="snap${feat?' featured':''}">
    <div class="snap-media" onclick="openLightbox('${s.id}')" title="Open large">${media}${when}</div>
    ${featBtn}
    ${cap}
    <button class="snap-del" onclick="deleteSnap('${s.id}',${jsArg(s.path)})" title="Remove">🗑</button>
  </div>`;
}
// ---- Lightbox: open a snap large (photos full-size, videos full-screen-able)
let lbIndex=-1,lbTouchX=null;
function lbList(){return snaps.filter(x=>x&&x.url);}
function openLightbox(id){
  const list=lbList();const i=list.findIndex(x=>x.id===id);if(i<0)return;
  let lb=document.getElementById('lightbox');
  if(!lb){
    lb=document.createElement('div');lb.id='lightbox';lb.className='lightbox';
    lb.innerHTML=`<button class="lb-close" onclick="closeLightbox()" aria-label="Close">×</button>
      <button class="lb-nav lb-prev" onclick="lbStep(-1)" aria-label="Previous">‹</button>
      <div class="lb-stage" id="lb-stage"></div>
      <button class="lb-nav lb-next" onclick="lbStep(1)" aria-label="Next">›</button>
      <div class="lb-cap" id="lb-cap"></div>`;
    lb.addEventListener('click',e=>{if(e.target===lb||e.target.id==='lb-stage')closeLightbox();});
    lb.addEventListener('touchstart',e=>{lbTouchX=e.touches[0].clientX;},{passive:true});
    lb.addEventListener('touchend',e=>{if(lbTouchX==null)return;const dx=e.changedTouches[0].clientX-lbTouchX;lbTouchX=null;if(Math.abs(dx)>50)lbStep(dx<0?1:-1);},{passive:true});
    document.body.appendChild(lb);
  }
  lb.style.display='flex';document.body.classList.add('lb-open');
  lbShow(i);
}
function lbShow(i){
  const list=lbList();if(!list.length)return closeLightbox();
  lbIndex=(i+list.length)%list.length;const s=list[lbIndex];
  const st=document.getElementById('lb-stage');
  st.innerHTML=s.type==='video'
    ?`<video src="${escAttr(s.url)}" controls autoplay playsinline></video>`
    :`<img src="${escAttr(s.url)}" alt="${escAttr(s.caption||'snap')}">`;
  document.getElementById('lb-cap').innerHTML=(s.caption?escAttr(s.caption):'')+`<span class="lb-count">${lbIndex+1} / ${list.length}</span>`;
  document.querySelectorAll('#lightbox .lb-nav').forEach(b=>b.style.display=list.length>1?'':'none');
}
function lbStep(d){lbShow(lbIndex+d);}
function closeLightbox(){
  const lb=document.getElementById('lightbox');if(!lb)return;
  const v=lb.querySelector('video');if(v)v.pause();
  document.getElementById('lb-stage').innerHTML='';
  lb.style.display='none';document.body.classList.remove('lb-open');lbIndex=-1;
}
document.addEventListener('keydown',e=>{
  if(lbIndex<0)return;
  if(e.key==='Escape')closeLightbox();else if(e.key==='ArrowRight')lbStep(1);else if(e.key==='ArrowLeft')lbStep(-1);
});
function renderSnaps(){
  const el=document.getElementById('snaps-grid');
  if(el){
    el.innerHTML=snaps.length?snaps.map(snapCardHTML).join(''):'<div class="empty">No snaps yet. Tap “Add photo / video” to share the first one.</div>';
  }
  renderPreview();
  renderDashLatest();
  updateWelcomeStats();
  renderActivity();
}

// ---- Club Preview — dreamy landing-page slideshow of recent snaps ----------
let previewIndex=0,previewTimer=null;
function shuffled(a){a=a.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function previewList(){return shuffled(snaps).slice(0,12);}   // random order each load
// ---- Hero background slideshow (banner first, then hand-picked Snaps) ------
// Only photos the user explicitly features appear behind the home headline.
let heroIndex=0,heroTimer=null;
const HERO_MAX=20;
function heroSnapIds(){return Array.isArray(_settings.hero_snaps)?_settings.hero_snaps:[];}
function isHeroSnap(id){return heroSnapIds().includes(id);}
function toggleHeroSnap(id){if(!requireEditor())return;
  let arr=heroSnapIds().slice();
  if(arr.includes(id)){arr=arr.filter(x=>x!==id);}
  else{
    if(arr.length>=HERO_MAX){alert('You can feature up to '+HERO_MAX+' photos on the home background. Remove one first.');return;}
    arr.push(id);
  }
  _settings.hero_snaps=arr;
  saveSettings();
  renderSnaps();   // refreshes the grid buttons + preview + hero background
}
function heroImages(){
  const imgs=bannerUrl()?[bannerUrl()]:[];              // club banner (if any) always first
  shuffled(heroSnapIds()).forEach(id=>{                 // featured photos in random order
    const s=snaps.find(x=>x&&x.id===id&&x.type!=='video'&&x.url);
    if(s)imgs.push(s.url);
  });
  return imgs;
}
function renderHeroBg(){
  const bg=document.getElementById('mu-hero-bg');if(!bg)return;
  const imgs=heroImages();
  if(!imgs.length){bg.innerHTML='';stopHero();return;}  // no photos: club-colour background (CSS)
  bg.innerHTML=imgs.map((u,i)=>`<div class="hero-slide${i===0?' on':''}" style="background-image:url('${cssUrl(u)}')"></div>`).join('');
  heroIndex=0;stopHero();
  if(imgs.length>1)startHero();
}
function startHero(){stopHero();const n=heroImages().length;if(n>1)heroTimer=setInterval(()=>heroGo((heroIndex+1)%n),6000);}
function stopHero(){if(heroTimer){clearInterval(heroTimer);heroTimer=null;}}
function heroGo(i){
  const bg=document.getElementById('mu-hero-bg');if(!bg)return;
  const slides=bg.querySelectorAll('.hero-slide');if(!slides.length)return;
  heroIndex=i;slides.forEach((sl,idx)=>sl.classList.toggle('on',idx===i));
}

function renderPreview(){
  const stage=document.getElementById('preview-stage');
  const wrap=document.getElementById('mu-preview-wrap');
  renderHeroBg();
  if(!stage)return;
  const list=previewList();
  if(!list.length){if(wrap)wrap.style.display='none';stopPreview();stage.innerHTML='';return;}
  if(wrap)wrap.style.display='block';
  const slides=list.map((s,i)=>{
    const media=s.type==='video'
      ? `<video class="pv-media" src="${escAttr(s.url)}" muted loop playsinline preload="metadata"></video>`
      : `<img class="pv-media" src="${escAttr(s.url)}" alt="${escAttr(s.caption||'')}">`;
    const cap=s.caption?`<div class="pv-cap">${escAttr(s.caption)}</div>`:'';
    return `<div class="pv-slide${i===0?' on':''}">${media}${cap}</div>`;
  }).join('');
  const dots=list.length>1?`<div class="pv-dots">${list.map((s,i)=>`<button class="pv-dot${i===0?' on':''}" onclick="previewGo(${i})"></button>`).join('')}</div>`:'';
  stage.innerHTML=slides+dots;
  previewIndex=0;
  syncPreviewVideos();
  startPreview();
}
function startPreview(){
  stopPreview();
  const n=previewList().length;
  if(n>1)previewTimer=setInterval(()=>previewGo((previewIndex+1)%n),5200);
}
function stopPreview(){if(previewTimer){clearInterval(previewTimer);previewTimer=null;}}
function previewGo(i){
  const stage=document.getElementById('preview-stage');if(!stage)return;
  const slides=stage.querySelectorAll('.pv-slide');const dots=stage.querySelectorAll('.pv-dot');
  if(!slides.length)return;
  previewIndex=i;
  slides.forEach((sl,idx)=>sl.classList.toggle('on',idx===i));
  dots.forEach((d,idx)=>d.classList.toggle('on',idx===i));
  syncPreviewVideos();
  startPreview();
}
function syncPreviewVideos(){
  const stage=document.getElementById('preview-stage');if(!stage)return;
  stage.querySelectorAll('.pv-slide').forEach(sl=>{
    const v=sl.querySelector('video');if(!v)return;
    if(sl.classList.contains('on'))v.play().catch(()=>{});else v.pause();
  });
}
async function uploadSnap(){if(!requireEditor())return;
  if(!supa){alert('Not connected to the database.');return;}
  const fi=document.getElementById('snap-file');
  const file=fi&&fi.files&&fi.files[0];
  if(!file){alert('Choose a photo or video first.');return;}
  if(file.size>50*1024*1024){alert('That file is over 50 MB. Please pick a smaller one (or compress the video).');return;}
  const btn=document.getElementById('snap-upload-btn');
  const prog=document.getElementById('snap-progress');
  const isVideo=(file.type||'').startsWith('video');
  const ext=(file.name.split('.').pop()||'bin').toLowerCase().replace(/[^a-z0-9]/g,'');
  const path=clubPath('snaps/'+Date.now()+'-'+Math.random().toString(36).slice(2,8)+'.'+ext);
  if(btn)btn.disabled=true;if(prog)prog.textContent='Uploading…';
  const up=await supa.storage.from(SNAP_BUCKET).upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type||undefined});
  if(up.error){if(btn)btn.disabled=false;if(prog)prog.textContent='';
    alert('Upload failed: '+up.error.message+'\n\nMake sure you ran migrations/schema-snaps.sql (creates the “snaps” storage bucket).');return;}
  const pub=supa.storage.from(SNAP_BUCKET).getPublicUrl(path);
  const url=pub.data.publicUrl;
  const caption=(document.getElementById('snap-caption').value||'').trim();
  const {error}=await supa.from('snaps').insert({url,type:isVideo?'video':'image',caption,path});
  if(btn)btn.disabled=false;if(prog)prog.textContent='';
  if(error){alert('Uploaded the file but could not save the record: '+error.message);return;}
  fi.value='';document.getElementById('snap-caption').value='';
  loadSnaps();
}
async function addSnapUrl(){if(!requireEditor())return;
  if(!supa){alert('Not connected to the database.');return;}
  const inp=document.getElementById('snap-url');
  let url=(inp.value||'').trim();
  if(!url){alert('Paste a photo or video link first.');return;}
  if(!/^https?:\/\//i.test(url))url='https://'+url;
  const isVideo=/\.(mp4|mov|webm|m4v|ogg)(\?|$)/i.test(url);
  const caption=(document.getElementById('snap-caption').value||'').trim();
  const {error}=await supa.from('snaps').insert({url,type:isVideo?'video':'image',caption});
  if(error){alert('Could not save.\n\n'+(error.message||'')+'\n\nIf it mentions a missing table, run migrations/schema-snaps.sql in Supabase.');return;}
  inp.value='';document.getElementById('snap-caption').value='';
  loadSnaps();
}
async function deleteSnap(id,path){if(!requireEditor())return;
  if(!confirm('Remove this snap?'))return;
  const gone=await saved(supa.from('snaps').delete().eq('id',id).select('id'),'remove the snap');
  if(gone&&path)await supa.storage.from(SNAP_BUCKET).remove([path]);
  loadSnaps();
}

// ---- Social media links (editable in Dashboard, shown on landing page) ----
const SOCIALS=[
  {key:'instagram',label:'Instagram',svg:'<svg viewBox="0 0 24 24"><path d="M12 2.16c3.2 0 3.58.01 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.43.36 1.06.41 2.23.06 1.27.07 1.65.07 4.85s-.01 3.58-.07 4.85c-.05 1.17-.25 1.8-.41 2.23-.22.56-.48.96-.9 1.38-.42.42-.82.68-1.38.9-.43.16-1.06.36-2.23.41-1.27.06-1.65.07-4.85.07s-3.58-.01-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.43-.36-1.06-.41-2.23C2.17 15.58 2.16 15.2 2.16 12s.01-3.58.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.43-.16 1.06-.36 2.23-.41C8.42 2.17 8.8 2.16 12 2.16zM12 0C8.74 0 8.33.01 7.05.07 5.78.13 4.9.33 4.14.63a5.9 5.9 0 0 0-2.12 1.38A5.9 5.9 0 0 0 .64 4.13C.33 4.9.13 5.77.07 7.05.01 8.33 0 8.74 0 12s.01 3.67.07 4.95c.06 1.28.26 2.15.57 2.91.31.79.72 1.46 1.38 2.12.66.66 1.33 1.07 2.12 1.38.76.3 1.63.5 2.91.57C8.33 23.99 8.74 24 12 24s3.67-.01 4.95-.07c1.28-.06 2.15-.26 2.91-.57a5.9 5.9 0 0 0 2.12-1.38 5.9 5.9 0 0 0 1.38-2.12c.3-.76.5-1.63.57-2.91.06-1.28.07-1.69.07-4.95s-.01-3.67-.07-4.95c-.06-1.28-.26-2.15-.57-2.91a5.9 5.9 0 0 0-1.38-2.12A5.9 5.9 0 0 0 19.86.63c-.76-.3-1.63-.5-2.91-.57C15.67.01 15.26 0 12 0zm0 5.84A6.16 6.16 0 1 0 18.16 12 6.16 6.16 0 0 0 12 5.84zM12 16a4 4 0 1 1 4-4 4 4 0 0 1-4 4zm6.41-10.85a1.44 1.44 0 1 0 1.44 1.44 1.44 1.44 0 0 0-1.44-1.44z"/></svg>'},
  {key:'tiktok',label:'TikTok',svg:'<svg viewBox="0 0 24 24"><path d="M12.53 0h3.28c.19 1.5.75 2.78 1.66 3.79a5.9 5.9 0 0 0 3.53 1.86v3.36a9.3 9.3 0 0 1-5.06-1.6v7.08c0 4-3.2 7.5-7.24 7.5A7.3 7.3 0 0 1 1.4 14.2c0-4 3.2-7.36 7.24-7.36.5 0 1 .05 1.47.14v3.5a3.9 3.9 0 0 0-1.47-.29 3.8 3.8 0 1 0 3.8 3.8V0z"/></svg>'},
  {key:'facebook',label:'Facebook',svg:'<svg viewBox="0 0 24 24"><path d="M22 12a10 10 0 1 0-11.56 9.88v-6.99H7.9V12h2.54V9.8c0-2.5 1.49-3.89 3.77-3.89 1.09 0 2.24.2 2.24.2v2.46h-1.26c-1.24 0-1.63.77-1.63 1.56V12h2.78l-.44 2.89h-2.34v6.99A10 10 0 0 0 22 12z"/></svg>'},
  {key:'youtube',label:'YouTube',svg:'<svg viewBox="0 0 24 24"><path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6z"/></svg>'},
  {key:'x',label:'X (Twitter)',svg:'<svg viewBox="0 0 24 24"><path d="M18.9 1.15h3.68l-8.04 9.19L24 22.85h-7.4l-5.8-7.58-6.64 7.58H.48l8.6-9.83L0 1.15h7.59l5.24 6.93zm-1.29 19.5h2.04L6.49 3.24H4.3z"/></svg>'},
  {key:'whatsapp',label:'WhatsApp',svg:'<svg viewBox="0 0 24 24"><path d="M.06 24l1.68-6.13A11.8 11.8 0 0 1 .16 11.9C.16 5.4 5.46.1 11.96.1a11.8 11.8 0 0 1 8.4 3.49 11.8 11.8 0 0 1 3.48 8.4c0 6.5-5.3 11.8-11.8 11.8a11.9 11.9 0 0 1-5.65-1.44zm6.6-3.8c1.68.99 3.28 1.58 5.3 1.58 5.4 0 9.8-4.4 9.8-9.8s-4.4-9.8-9.8-9.8-9.8 4.4-9.8 9.8c0 2.07.6 3.62 1.62 5.24l-1 3.64zm11.4-5.5c-.07-.12-.27-.2-.57-.35s-1.77-.87-2.04-.97-.47-.15-.67.15-.77.96-.94 1.16-.35.22-.65.07a8.2 8.2 0 0 1-2.4-1.48 9 9 0 0 1-1.66-2.06c-.17-.3 0-.46.13-.6.13-.14.3-.35.44-.52.15-.17.2-.3.3-.5s.05-.37-.02-.52-.67-1.6-.92-2.2c-.24-.58-.49-.5-.67-.5l-.57-.01c-.2 0-.52.07-.8.37s-1.05 1.02-1.05 2.5 1.08 2.9 1.23 3.1 2.12 3.24 5.14 4.54c.72.31 1.28.5 1.71.63.72.23 1.38.2 1.9.12.58-.09 1.77-.72 2.02-1.42.25-.7.25-1.3.17-1.42z"/></svg>'}
];
function socialUrl(u){u=(u||'').trim();if(!u)return '';if(!/^https?:\/\//i.test(u)&&!/^mailto:/i.test(u))u='https://'+u;return u;}
function renderSocials(){
  const el=document.getElementById('welcome-socials');if(!el)return;
  const s=_settings.socials||{};
  const items=SOCIALS.filter(x=>s[x.key]&&s[x.key].trim());
  if(!items.length){el.style.display='none';el.innerHTML='';return;}
  el.style.display='flex';
  el.innerHTML='<div class="socials-hd">Follow '+esc(clubName())+'</div>'+items.map(x=>
    `<a class="social-btn ${x.key}" href="${escAttr(socialUrl(s[x.key]))}" target="_blank" rel="noopener noreferrer" aria-label="${x.label}" title="${x.label}">${x.svg}</a>`
  ).join('');
}
function setSocial(key,val){if(!requireEditor())return;
  if(!_settings.socials)_settings.socials={};
  _settings.socials[key]=val;
  saveSettings();renderSocials();
}
function renderSocialInputs(){
  const s=_settings.socials||{};
  const html=SOCIALS.map(x=>`<label>${x.label}</label><input type="text" placeholder="https://…" value="${escAttr(s[x.key]||'')}" oninput="setSocial('${x.key}',this.value)">`).join('');
  ['social-inputs','welcome-social-inputs'].forEach(id=>{const el=document.getElementById(id);if(el)el.innerHTML=html;});
}
function toggleSocialEdit(){
  const b=document.getElementById('welcome-social-edit');if(!b)return;
  b.style.display=(b.style.display==='none'||!b.style.display)?'block':'none';
}

// ---- Rolling news / important info strip (landing page) ----
function defaultNews(){return ['Welcome to '+clubName()+' — explore the squad, live scores & more'];}
let _settingsLoaded=false;
function newsItems(){if(!_settingsLoaded)return[];const n=_settings.news;return Array.isArray(n)?n:defaultNews();}
function refreshNewsTrack(){
  const track=document.getElementById('news-track');const dots=document.getElementById('news-dots');const sec=document.getElementById('mu-news');
  if(!track||!sec)return;
  if(dots){dots.innerHTML='';dots.style.display='none';}
  const items=newsItems().filter(t=>(t||'').trim());
  if(!items.length){track.innerHTML='';sec.style.display=canEdit()?'block':'none';return;}
  sec.style.display='block';
  const sep='<span class="nsep">◆</span>';
  const seq=items.map(t=>`<span class="news-tick">${escAttr(t)}</span>`).join(sep);
  // Duplicate the sequence so the scroll loops seamlessly (translateX -50% = one full copy).
  track.innerHTML=`<div class="news-marquee" id="news-marquee">${seq}${sep}${seq}${sep}</div>`;
  const m=document.getElementById('news-marquee');
  if(m){const half=m.scrollWidth/2;const dur=Math.max(28,Math.round(half/32));m.style.animationDuration=dur+'s';}   // ~32px/sec (slow, readable)
}
function renderNewsEdit(){
  const list=document.getElementById('news-edit-list');if(!list)return;
  const items=newsItems();
  list.innerHTML=items.map((t,i)=>`<div class="news-edit-row"><input type="text" value="${escAttr(t)}" oninput="setNewsItem(${i},this.value)" placeholder="News headline…"><button class="rm-btn" onclick="delNewsItem(${i})" title="Remove">✕</button></div>`).join('');
}
function renderNews(){refreshNewsTrack();renderNewsEdit();}
function ensureNewsArr(){if(!Array.isArray(_settings.news))_settings.news=newsItems().slice();return _settings.news;}
function setNewsItem(i,v){if(!requireEditor())return;const a=ensureNewsArr();a[i]=v;saveSettings();refreshNewsTrack();}   // editor keeps focus (track is separate DOM)
function addNewsItem(){if(!requireEditor())return;const a=ensureNewsArr();a.push('');saveSettings();renderNews();}
function delNewsItem(i){if(!requireEditor())return;const a=ensureNewsArr();a.splice(i,1);saveSettings();renderNews();}
function toggleNewsEdit(){const b=document.getElementById('news-edit-box');if(!b)return;b.style.display=(b.style.display==='none'||!b.style.display)?'block':'none';}

// ---- RSVP polls (attendance + guest tracking, shareable to Viber) ----
let polls=[],pollResponses=[],pollsReady=true;
const RSVP_STATUS={going:{l:'Going',c:'#34d399'},cant:{l:'Not going',c:'#f87171'}};

async function loadPolls(){
  if(!supa){pollsReady=false;renderRSVP();return;}
  const p=await supa.from('polls').select('*').order('created_at',{ascending:false});
  if(p.error){pollsReady=false;renderRSVP();return;}
  pollsReady=true;polls=p.data||[];
  const r=await supa.from('poll_responses').select('*').order('created_at',{ascending:true});
  pollResponses=r.error?[]:(r.data||[]);
  renderRSVP();
}
async function createPoll(){if(!requireEditor())return;
  if(!supa)return;
  const q=document.getElementById('poll-q').value.trim();
  if(!q){alert('Enter a question');return;}
  const when=document.getElementById('poll-when').value.trim();
  const {error}=await supa.from('polls').insert({question:q,when_text:when});
  if(error){alert('Could not create poll.\n\n'+(error.message||'')+'\n\nIf this mentions a missing table, run migrations/schema-polls.sql in Supabase.');return;}
  document.getElementById('poll-q').value='';document.getElementById('poll-when').value='';
  loadPolls();
}
async function deletePoll(id){if(!requireEditor())return;
  if(!confirm('Delete this poll and all its responses?'))return;
  await saved(supa.from('polls').delete().eq('id',id).select('id'),'delete the poll');
  loadPolls();
}
let _rsvpGuests={};
function rsvpGuest(id,d){
  _rsvpGuests[id]=Math.max(0,Math.min(20,(_rsvpGuests[id]||0)+d));
  const el=document.getElementById('rsvp-g-'+id);if(el)el.textContent=_rsvpGuests[id];
}
async function rsvpVote(pollId,status){
  const name=document.getElementById('rsvp-name-'+pollId).value.trim();
  if(!name){alert('Type your name first');document.getElementById('rsvp-name-'+pollId).focus();return;}
  const guests=status==='going'?(_rsvpGuests[pollId]||0):0;
  const was=pollTally(pollId).rs.find(r=>rsvpKey(r.name)===rsvpKey(name));
  if(was){
    let me='';try{me=localStorage.getItem('nc_rsvp_name')||'';}catch(e){}
    const had=Number(was.guests)||0,said=was.status==='going'?'yes'+(had?' with +'+had:''):'no';
    if(rsvpKey(me)!==rsvpKey(name)){
      if(!confirm(was.name+' already answered '+said+'.\n\nIs that you? OK changes that answer. If you are someone else, tap Cancel and add your last name.'))return;
    }else if(status==='going'&&had&&!guests){
      if(!confirm('You answered yes with +'+had+' before.\n\nChange it to no guests?'))return;
    }
  }
  const {error}=await supa.from('poll_responses').insert({poll_id:pollId,name,status,guests});
  if(error){alert(error.message);return;}
  try{localStorage.setItem('nc_rsvp_name',name);}catch(e){}
  _rsvpGuests[pollId]=0;
  loadPolls();
}
async function deleteResponse(id){
  if(!requireEditor())return;
  const r=pollResponses.find(x=>x.id===id);if(!r)return;
  if(!confirm('Remove '+r.name+'’s answer?'))return;
  // Their earlier answers too, or the one before this would count again.
  const ids=pollResponses.filter(x=>x.poll_id===r.poll_id&&rsvpKey(x.name)===rsvpKey(r.name)).map(x=>x.id);
  await saved(supa.from('poll_responses').delete().in('id',ids).select('id'),'remove the answer');
  loadPolls();
}
// Answering again adds a new row (visitors can't change saved ones), so the
// newest answer under a name is the one that counts.
function rsvpKey(name){return String(name||'').trim().replace(/\s+/g,' ').toLowerCase();}
function pollTally(pollId){
  const newest=new Map(); // pollResponses is oldest first
  pollResponses.filter(r=>r.poll_id===pollId).forEach(r=>newest.set(rsvpKey(r.name),r));
  const rs=[...newest.values()];
  const going=rs.filter(r=>r.status==='going');
  const members=going.length;
  const guests=going.reduce((s,r)=>s+(Number(r.guests)||0),0);
  return {members,guests,total:members+guests,cant:rs.filter(r=>r.status==='cant').length,rs};
}
function renderRSVP(){
  if(typeof renderDashRSVP==='function')renderDashRSVP();
  const el=document.getElementById('rsvp-list');if(!el)return;
  if(!pollsReady){
    el.innerHTML='<div class="card"><div class="banner" style="display:block">⚠️ Polls need a one-time setup. Run <b>migrations/schema-polls.sql</b> in your Supabase SQL Editor, then reload.</div></div>';
    return;
  }
  if(!polls.length){el.innerHTML='<div class="empty">No polls yet. Create one above.</div>';return;}
  const myName=(function(){try{return localStorage.getItem('nc_rsvp_name')||'';}catch(e){return '';}})();
  el.innerHTML=polls.map(p=>{
    const t=pollTally(p.id);
    const rows=t.rs.map(r=>{
      const st=RSVP_STATUS[r.status]||RSVP_STATUS.going;
      const g=(Number(r.guests)||0);
      const gb=g>0?` <span class="guest-badge">+${g}</span>`:'';
      return `<div class="list-row">
        <div class="player-info"><div class="player-name">${escAttr(r.name)}${gb}</div></div>
        <span class="pill" style="background:${st.c};color:#0a1428;font-weight:700">${st.l}</span>
        ${canEdit()?`<button class="del" onclick="deleteResponse('${r.id}')" title="Remove">🗑</button>`:''}</div>`;
    }).join('')||'<div class="empty">No responses yet — be the first.</div>';
    const yes=t.members,no=t.cant,maxv=Math.max(1,yes+no);
    const g=_rsvpGuests[p.id]||0;
    return `<div class="card">
      <div class="card-hd">${escAttr(p.question)}</div>
      ${p.when_text?`<div class="muted" style="margin-top:-4px;margin-bottom:10px">🗓️ ${escAttr(p.when_text)}</div>`:''}
      <div class="poll-opt"><div class="poll-opt-top"><span>✅ Yes</span><span>${yes}${t.guests?` <span class="muted">+${t.guests} guest${t.guests===1?'':'s'}</span>`:''}</span></div><div class="poll-bar"><div class="poll-bar-fill yes" style="width:${Math.round(yes/maxv*100)}%"></div></div></div>
      <div class="poll-opt"><div class="poll-opt-top"><span>❌ No</span><span>${no}</span></div><div class="poll-bar"><div class="poll-bar-fill no" style="width:${Math.round(no/maxv*100)}%"></div></div></div>
      <div class="rsvp-total"><b>${t.total}</b> coming in total</div>
      <div class="rsvp-form">
        <input id="rsvp-name-${p.id}" type="text" value="${escAttr(myName)}" placeholder="Your name">
        <div class="guest-step"><span>Bringing guests?</span><div class="stepper"><button onclick="rsvpGuest('${p.id}',-1)">−</button><span id="rsvp-g-${p.id}">${g}</span><button onclick="rsvpGuest('${p.id}',1)">+</button></div></div>
        <div class="yn"><button class="yn-yes" onclick="rsvpVote('${p.id}','going')">✅ Yes, I'm in</button><button class="yn-no" onclick="rsvpVote('${p.id}','cant')">❌ Can't make it</button></div>
      </div>
      <div class="rsvp-responses">${rows}</div>
      <div class="md-actions">
        <button class="btn" onclick="shareViber('${p.id}')">📤 Share to Viber</button>
        <button class="btn" onclick="copyPollLink('${p.id}')">🔗 Copy link</button>
      </div>
      <div style="text-align:right;margin-top:8px"><button class="rm-btn" onclick="deletePoll('${p.id}')">Delete poll</button></div>
    </div>`;
  }).join('');
}
function pollShareText(p){
  const url=(CLUB?clubUrl(CLUB.slug):pageUrl())+'#rsvp';
  return `⚽ ${p.question}${p.when_text?(' — '+p.when_text):''}\nRSVP here (add your +1s): ${url}`;
}
function shareViber(pollId){
  const p=polls.find(x=>x.id===pollId);if(!p)return;
  window.location.href='viber://forward?text='+encodeURIComponent(pollShareText(p));
}
function copyPollLink(pollId){
  const p=polls.find(x=>x.id===pollId);if(!p)return;
  const txt=pollShareText(p);
  if(navigator.clipboard&&navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(()=>alert('Copied! Paste it into Viber, WhatsApp, or anywhere.'),()=>prompt('Copy this:',txt));
  }else{prompt('Copy this:',txt);}
}

// ---- Tournament history (saved records of completed tournaments) ----
async function finishTournament(){if(!requireEditor())return;
  const playedCount=tMatches.filter(isPlayed).length;
  if(!playedCount){alert('No matches have been played yet — nothing to save.');return;}
  const groups=cupGroups();
  const rows=groupRows(computeStandings()).flat();
  const scorers=computeScorers();
  // Champion is decided by the knockout final when one exists; the league table
  // only seeds the knockout. Fall back to the table topper for pure-league runs;
  // other formats have no champion before the final.
  const fin=tMatches.find(m=>m.stage==='final');
  let champ,runner;
  if(fin){
    const w=knockoutWinner(fin);
    champ=w?teamName(w):null;
    const loser=w?(w===fin.home_team?fin.away_team:fin.home_team):null;
    runner=loser?teamName(loser):null;
  }else if(_fmt.type==='league'){
    champ=rows[0]&&rows[0].p>0?teamName(rows[0].id):null;
    runner=rows[1]&&rows[1].p>0?teamName(rows[1].id):null;
  }
  // A straight knockout has no table: the finalists lead the list.
  if(_fmt.type==='knockout'){
    const rank=r=>[runner,champ].indexOf(teamName(r.id));
    rows.sort((a,b)=>rank(b)-rank(a));
  }
  // Snapshot the final-match scorecard (teams, score, goal scorers) so the
  // history record can show it even after the live fixtures are reset.
  let final_match=null;
  if(fin&&isPlayed(fin)){
    const fg=mdGoalsFor(fin);
    const drawn=fin.home_goals===fin.away_goals;
    const pens=(drawn&&fin.pens_home!=null&&fin.pens_away!=null)?{
      hs:fin.pens_home,
      as:fin.pens_away,
      home_scorers:(fin.pen_scorers||[]).filter(p=>p.team===fin.home_team).map(p=>p.scorer),
      away_scorers:(fin.pen_scorers||[]).filter(p=>p.team===fin.away_team).map(p=>p.scorer)
    }:null;
    final_match={
      home:teamName(fin.home_team),
      away:teamName(fin.away_team),
      hs:fin.home_goals,
      as:fin.away_goals,
      home_scorers:fg.filter(g=>g.team===fin.home_team).map(g=>g.scorer),
      away_scorers:fg.filter(g=>g.team===fin.away_team).map(g=>g.scorer),
      pens
    };
  }
  const remaining=tMatches.length-playedCount;
  const msg=remaining>0
    ? `Save this tournament to history?\n\n${remaining} match(es) still have no score and will be recorded as unplayed.`
    : 'Save this completed tournament to history?';
  if(!confirm(msg))return;
  const record={
    name:tour.name||clubShort(),
    num_teams:tour.num_teams,
    champion:champ,
    runner_up:runner,
    standings:rows.map(r=>({team:teamName(r.id),...(groups>1&&{group:groupOf(r.id)}),p:r.p,w:r.w,d:r.d,l:r.l,gf:r.gf,ga:r.ga,gd:r.gd,pts:r.pts,squad:squadSnapshot(r.id)})),
    top_scorers:scorers.map(s=>({name:s.name,team:teamName(s.team),goals:s.goals})),
    final_match,
    team_names:tour.team_names||{}
  };
  const ins=await supa.from('tournament_history').insert(record).select().single();
  if(ins.error){alert('Could not save to history.\n\n'+(ins.error.message||'')+'\n\nIf this mentions a missing table, run migrations/schema-history.sql in Supabase.');return;}
  tHistory.unshift(ins.data);
  renderHistory();
  alert('Saved to history 🏆'+(champ?('\nChampion: '+champ):''));
  subshow('t-history',document.querySelector('#tournament .subnav-btn[onclick*="t-history"]'));
}

async function loadHistory(){
  if(!supa){renderHistory();return;}
  const {data,error}=await supa.from('tournament_history').select('*').order('completed_at',{ascending:false});
  if(!error)tHistory=data||[];
  renderHistory();
}

// The squad as it was in that tournament: saved by value, so later changes to
// the cup squads or the roster don't rewrite it.
function histSquadHTML(squad){
  if(!squad||!squad.length)return '<div class="squad-none">No squad was saved for this team.</div>';
  return squad.map(p=>`<div class="squad-row"><span class="squad-name">${esc(p.name)}</span>
    ${p.captain?'<span class="squad-cap">Captain</span>':''}${p.guest?'<span class="player-meta">Guest</span>':''}</div>`).join('');
}
function toggleHistSquad(btn){
  const row=btn.closest('tr').nextElementSibling;
  row.hidden=!row.hidden;
  btn.setAttribute('aria-expanded',String(!row.hidden));
}

function renderHistory(){
  const el=document.getElementById('t-history-list');
  if(!el)return;
  if(!tHistory.length){el.innerHTML='<div class="empty">No saved tournaments yet.<br>Play some matches, then use “🏁 Finish &amp; save” on the Table tab.</div>';return;}
  el.innerHTML=tHistory.map(h=>{
    const d=new Date(h.completed_at).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
    const standings=(h.standings||[]).map((r,i,all)=>`${r.group&&(i===0||all[i-1].group!==r.group)?`<tr class="hist-group"><td colspan="7">Group ${esc(r.group)}</td></tr>`:''}<tr class="${i===0&&!r.group?'gold':''}">
      <td title="${esc(r.team)}"><button type="button" class="team-link hist-team" aria-expanded="false" onclick="toggleHistSquad(this)">${i===0&&!r.group?'🥇 ':''}${esc(r.team)}</button></td>
      <td>${esc(r.p)}</td><td>${esc(r.w)}</td><td>${esc(r.d)}</td><td>${esc(r.l)}</td>
      <td class="${r.gd>0?'gd-pos':r.gd<0?'gd-neg':''}">${r.gd>0?'+':''}${esc(r.gd)}</td>
      <td style="font-weight:700">${esc(r.pts)}</td></tr>
      <tr class="hist-squad" hidden><td colspan="7">${histSquadHTML(r.squad)}</td></tr>`).join('');
    const scorers=(h.top_scorers||[]).slice(0,3).map((s,i)=>`<div class="top-row">
      <div class="rank">${i===0?'🥇':i===1?'🥈':i===2?'🥉':i+1}</div>
      <div class="player-info"><div class="player-name cap">${esc(s.name)}</div><div class="player-meta">${esc(s.team)}</div></div>
      <div class="top-goals">${esc(s.goals)}</div></div>`).join('')||'<div class="empty">No goals logged</div>';
    const fm=h.final_match;
    const fmScorers=(list)=>(list&&list.length)?list.map(n=>`<div class="fm-scorer cap">⚽ ${esc(n)}</div>`).join(''):'<div class="fm-scorer fm-none">No scorers</div>';
    const penScorers=(list)=>(list&&list.length)?list.map(n=>`<div class="fm-scorer cap">🥅 ${esc(n)}</div>`).join(''):'';
    const penBlock=(fm&&fm.pens)?`<div class="fm-pens">
          <div class="fm-pens-hd">Penalties ${esc(fm.pens.hs)} – ${esc(fm.pens.as)}</div>
          <div class="fm-row">
            <div class="fm-team"><div class="fm-scorers">${penScorers(fm.pens.home_scorers)}</div></div>
            <div class="fm-team fm-team-right"><div class="fm-scorers">${penScorers(fm.pens.away_scorers)}</div></div>
          </div>
        </div>`:'';
    const finalCard=fm?`<div class="scorers-hd" style="margin-top:14px">🏁 Final scorecard</div>
      <div class="fm-card">
        <div class="fm-row">
          <div class="fm-team">
            <div class="fm-name cap">${esc(fm.home)}</div>
            <div class="fm-scorers">${fmScorers(fm.home_scorers)}</div>
          </div>
          <div class="fm-score">${esc(fm.hs)} <span>–</span> ${esc(fm.as)}</div>
          <div class="fm-team fm-team-right">
            <div class="fm-name cap">${esc(fm.away)}</div>
            <div class="fm-scorers">${fmScorers(fm.away_scorers)}</div>
          </div>
        </div>
        ${penBlock}
      </div>`:'';
    return `<details class="card hist-item">
      <summary class="hist-summary">
        <div class="hist-title">
          <span class="hist-champ">🏆 ${h.champion?('Champion: '+esc(h.champion)):'No champion recorded'}</span>
          <span class="hist-date">${esc(h.name||clubShort())} • ${d}</span>
        </div>
        <button class="del" onclick="event.stopPropagation();event.preventDefault();deleteHistory('${h.id}')" title="Delete record">🗑</button>
      </summary>
      <div class="hist-body">
        ${h.runner_up?`<div class="hist-runner">🥈 Runner-up: ${esc(h.runner_up)}</div>`:''}
        <div class="tbl-wrap"><table><thead><tr><th>Team</th><th>P</th><th>W</th><th>D</th><th>L</th><th>GD</th><th>Pts</th></tr></thead><tbody>${standings}</tbody></table></div>
        <div class="muted" style="margin:0 0 14px">Tap a team's name to see its squad in this tournament.</div>
        <div class="scorers-hd" style="margin-top:11px">⚽ Top scorers</div>${scorers}
        ${finalCard}
      </div>
    </details>`;
  }).join('');
}

async function deleteHistory(id){if(!requireEditor())return;
  if(!confirm('Delete this saved tournament record? This cannot be undone.'))return;
  const {error}=await supa.from('tournament_history').delete().eq('id',id);
  if(error){alert('Could not delete: '+error.message);return;}
  tHistory=tHistory.filter(h=>h.id!==id);
  renderHistory();
}

function toggleSidebar(){document.getElementById('sidebar').classList.toggle('open');document.getElementById('sb-scrim').classList.toggle('show');}
function closeSidebar(){document.getElementById('sidebar').classList.remove('open');document.getElementById('sb-scrim').classList.remove('show');}
function openSidebar(){document.getElementById('sidebar').classList.add('open');document.getElementById('sb-scrim').classList.add('show');}
// ---- Top-bar back arrow: reveal the feature menu (sidebar drawer) ----
// Users wanted "back" to bring up the list of sections, not step through
// history — so this simply re-opens the nav drawer.
function goBack(){openSidebar();}
function show(id,btn){
  document.querySelectorAll('.sec').forEach(s=>s.classList.remove('on'));
  document.querySelectorAll('.nav-btn').forEach(b=>b.classList.remove('on'));
  document.getElementById(id).classList.add('on');btn.classList.add('on');
  if(id!=='tournament')mdStopPolling();
  if(id==='matchday')renderCustomMatch();
  if(id==='matches')renderResults();
  if(id==='snaps')loadSnaps();
  if(id==='rsvp')loadPolls();
  if(id==='dashboard')renderDashboard();
  if(id==='team')renderTeam();
  if(window.innerWidth<900)closeSidebar();
  const mi=document.querySelector('.main-inner');if(mi)mi.scrollTop=0;
  window.scrollTo(0,0);
}

// ---- Site usage (unique visitors by salted IP hash) ----
const VISIT_SALT='nepcali-fc::v1';
async function sha256Hex(str){
  if(!(window.crypto&&crypto.subtle))return null;
  const buf=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(str));
  return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
}
async function fetchIP(){
  try{const r=await fetch('https://api.ipify.org?format=json');const j=await r.json();return j.ip||null;}
  catch(e){return null;}
}
async function trackVisit(){
  if(!supa){renderUsage();return;}
  try{
    if(!sessionStorage.getItem('nc_visit_logged')){
      const ip=await fetchIP();
      const h=ip?await sha256Hex(VISIT_SALT+'::'+ip):null;
      if(h){
        const {data,error}=await supa.rpc('log_visit',{p_hash:h});
        if(!error){
          sessionStorage.setItem('nc_visit_logged','1');
          if(data!=null)localStorage.setItem('nc_my_visits',data);
        }
      }
    }
  }catch(e){/* ignore — usage is best-effort */}
  renderUsage();
}
async function renderUsage(){
  const uEl=document.getElementById('u-unique'),tEl=document.getElementById('u-total'),yEl=document.getElementById('u-you');
  if(yEl)yEl.textContent=localStorage.getItem('nc_my_visits')||'–';
  if(!supa)return;
  try{
    const {data,error}=await supa.rpc('visit_stats');
    if(!error&&data&&data.length){
      if(uEl)uEl.textContent=data[0].unique_visitors;
      if(tEl)tEl.textContent=data[0].total_visits;
    }
  }catch(e){/* table/functions not set up yet — leave as – */}
}

function goHome(){
  document.getElementById('app').style.display='none';
  document.getElementById('welcome').style.display='flex';
  window.scrollTo(0,0);
}
function enterApp(tabId){
  document.getElementById('welcome').style.display='none';
  document.getElementById('app').style.display='block';
  window.scrollTo(0,0);
  if(tabId){
    const btn=document.querySelector('.nav-btn[data-tab="'+tabId+'"]');
    if(btn)btn.click();
  }
  // On phones, reveal the left nav/branding drawer on entry instead of dropping
  // straight into the tab content (btn.click above closes it, so open it after).
  if(window.innerWidth<900)openSidebar();
}

function enterMatchday(){enterApp('matchday');}

// ---- Aliveness: stat band, live strip, activity feed ----------------------
function statTargets(){
  const played=(typeof tMatches!=='undefined'?tMatches:[]).filter(m=>{try{return isPlayed(m);}catch(e){return false;}}).length;
  const ext=(typeof extResults!=='undefined'?extResults:[]);
  const extGoals=ext.reduce((n,r)=>{const d=r.data||{};return n+(Number(d.hs)||0)+(Number(d.as)||0);},0);
  return {
    players:(_players||[]).length,
    matches:ext.length+played,
    goals:extGoals+((typeof tGoals!=='undefined'?tGoals:[]).length),
    snaps:(typeof snaps!=='undefined'?snaps:[]).length
  };
}
function animateStatBand(){
  ['stat-players','stat-matches','stat-goals','stat-snaps'].forEach(id=>{const el=document.getElementById(id);if(el)countUp(el,parseInt(el.dataset.count,10)||0);});
}
function updateWelcomeStats(){
  const t=statTargets();
  const set=(id,v)=>{const el=document.getElementById(id);if(el)el.dataset.count=v;};
  set('stat-players',t.players);set('stat-matches',t.matches);set('stat-goals',t.goals);set('stat-snaps',t.snaps);
  const band=document.getElementById('mu-stats');
  if(band&&(band.classList.contains('in')||REDUCE))animateStatBand();
}
// The single match currently in a LIVE state (custom editor wins, then Cup, then saved).
function liveMatchInfo(){
  const c=_settings&&_settings.custom_match;
  if(c&&c.status==='live'&&(((c.home||'').trim())||((c.away||'').trim())))
    return {home:c.home||'Home',away:c.away||'Away',hs:Number(c.hs)||0,as:Number(c.as)||0};
  if(typeof tMatches!=='undefined'){
    const m=tMatches.find(x=>{try{return mdStatusOf(x)==='live';}catch(e){return false;}});
    if(m){const sc=mdScore(m);return {home:teamName(m.home_team),away:teamName(m.away_team),hs:sc[0],as:sc[1]};}
  }
  if(typeof extResults!=='undefined'){
    const r=extResults.find(x=>(x.data||{}).status==='live');
    if(r){const d=r.data;return {home:d.home||'Home',away:d.away||'Away',hs:Number(d.hs)||0,as:Number(d.as)||0};}
  }
  return null;
}
function renderLiveStrip(){
  const el=document.getElementById('live-strip');if(!el)return;
  const info=liveMatchInfo();
  if(!info){el.style.display='none';return;}
  const txt=document.getElementById('live-strip-txt');
  if(txt)txt.textContent=`${info.home} ${info.hs}\u2013${info.as} ${info.away}`;
  el.style.display='flex';
}
function renderActivity(){
  const el=document.getElementById('d-activity');if(!el)return;
  const NAV=t=>`show('${t}',document.querySelector('.nav-btn[data-tab=&quot;${t}&quot;]'))`;
  const items=[];
  (typeof extResults!=='undefined'?extResults:[]).forEach(r=>{const d=r.data||{};const sc=d.status==='up'?'vs':esc((d.hs??0)+'\u2013'+(d.as??0));items.push({t:r.created_at,ic:'\u{1F19A}',cls:'match',html:`Match saved \u00b7 <b>${escAttr(d.home||'Home')} ${sc} ${escAttr(d.away||'Away')}</b>`,go:NAV('matches')});});
  (typeof snaps!=='undefined'?snaps:[]).forEach(s=>{items.push({t:s.created_at,ic:s.type==='video'?'\u{1F3AC}':'\u{1F4F8}',cls:'snap',html:`New ${s.type==='video'?'video':'photo'} added${s.caption?' \u00b7 <b>'+escAttr(s.caption)+'</b>':''}`,go:NAV('snaps')});});
  (typeof polls!=='undefined'?polls:[]).forEach(p=>{const tal=(typeof pollTally==='function')?pollTally(p.id):{total:0};items.push({t:p.created_at,ic:'\u{1F5F3}\uFE0F',cls:'rsvp',html:`RSVP \u00b7 <b>${escAttr(p.question)}</b> \u00b7 ${tal.total} going`,go:NAV('rsvp')});});
  items.sort((a,b)=>new Date(b.t||0)-new Date(a.t||0));
  const top=items.filter(i=>i.t).slice(0,6);
  if(!top.length){el.innerHTML='<div class="empty">Nothing yet — add a match, snap or poll.</div>';return;}
  el.innerHTML='<div class="act-list">'+top.map(i=>`<div class="act-item" onclick="${i.go}"><span class="act-ic ${i.cls}">${i.ic}</span><div class="act-main"><div class="act-txt">${i.html}</div></div><span class="act-ago">${timeAgo(i.t)}</span></div>`).join('')+'</div>';
}
function subshow(id,btn){
  document.querySelectorAll('.subsec').forEach(s=>s.classList.remove('on'));
  document.querySelectorAll('.subnav-btn').forEach(b=>b.classList.remove('on'));
  document.getElementById(id).classList.add('on');btn.classList.add('on');
  if(id==='t-live'){renderMatchday();mdStartPolling();}else{mdStopPolling();}
}

// Start: find the club from the address, brand the page, then connect.
(async function boot(){
  if(typeof SUPABASE_URL==='undefined'||!SUPABASE_URL||SUPABASE_URL.includes('PASTE')){initSupabase();return;}
  // No club in the address: the product page (js/landing.js).
  if(!currentClubSlug()){landingBoot();return;}
  CLUB=await loadClub();
  if(!CLUB){
    // Still connect (without a club) so people can sign in and start one.
    supa=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
    const {data}=await supa.auth.getSession();isLoggedIn=!!(data&&data.session);
    userEmail=data&&data.session&&data.session.user&&data.session.user.email;
    showClubMissing(currentClubSlug());
    return;
  }
  applyClubBranding();
  rememberClub(CLUB.slug);
  if(initSupabase()){
    applyAuthUI();
    await checkSession().catch(e=>console.error(e));
    if(inviteCode()&&!isLoggedIn)openLogin();
    loadAll();
    trackVisit();
    if(new URLSearchParams(location.search).has('welcome'))showNewClubWelcome();
  }
  // Deep-link support: open straight to a tab via URL hash (e.g. index.html#dash)
  const map={dash:'dashboard',dashboard:'dashboard',cup:'tournament',tournament:'tournament',xi:'lineup',lineup:'lineup',roster:'roster',money:'money',rsvp:'rsvp',live:'matchday',matchday:'matchday',team:'team'};
  const tab=map[(location.hash||'').replace('#','').toLowerCase()];
  if(tab)enterApp(tab);
})();

// ---- Aliveness wiring: scroll-reveal, micro-interactions, live refresh ----
(function(){
  // Scroll-reveal: fade/slide sections in as they enter the viewport.
  const reveals=document.querySelectorAll('.reveal');
  if(REDUCE||!('IntersectionObserver'in window)){
    reveals.forEach(el=>{el.classList.add('in');if(el.id==='mu-stats')animateStatBand();});
  }else{
    const io=new IntersectionObserver((ents)=>{
      ents.forEach(e=>{
        if(!e.isIntersecting)return;
        e.target.classList.add('in');
        if(e.target.id==='mu-stats')animateStatBand();
        io.unobserve(e.target);
      });
    },{threshold:.16,rootMargin:'0px 0px -8% 0px'});
    reveals.forEach(el=>io.observe(el));
  }

  // Button ripple on tap/click.
  if(!REDUCE){
    document.addEventListener('pointerdown',(e)=>{
      const b=e.target.closest('.hero-cta,.cnav-login,.btn,.dash-act');
      if(!b)return;
      const r=b.getBoundingClientRect();
      const d=Math.max(r.width,r.height);
      const s=document.createElement('span');
      s.className='ripple';
      s.style.width=s.style.height=d+'px';
      s.style.left=(e.clientX-r.left-d/2)+'px';
      s.style.top=(e.clientY-r.top-d/2)+'px';
      b.appendChild(s);
      setTimeout(()=>s.remove(),560);
    },{passive:true});

    // Subtle 3D tilt on the explore cards (hover-capable pointers only).
    if(window.matchMedia&&matchMedia('(hover:hover) and (pointer:fine)').matches){
      document.querySelectorAll('.mu-card').forEach(card=>{
        card.addEventListener('pointermove',(e)=>{
          const r=card.getBoundingClientRect();
          const px=(e.clientX-r.left)/r.width-.5;
          const py=(e.clientY-r.top)/r.height-.5;
          card.style.transform=`translateY(-5px) perspective(700px) rotateX(${(-py*5).toFixed(2)}deg) rotateY(${(px*6).toFixed(2)}deg)`;
        });
        card.addEventListener('pointerleave',()=>{card.style.transform='';});
      });
    }
  }

  // Keep the live-match strip fresh even if an admin flips a status elsewhere.
  setInterval(()=>{try{renderLiveStrip();}catch(e){}},15000);
})();
