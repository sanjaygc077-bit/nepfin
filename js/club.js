// ============================================================
// club.js — which club this page is for, its look, and the
// "Team & club" screen (invites, roles, club details).
//
// One app serves many clubs. The club comes from the address:
//   <club>.APP_DOMAIN      (once a domain is set in config.js)
//   ?club=<club>           (works anywhere, e.g. GitHub Pages)
//   neither                -> the product page (js/landing.js)
// Every database call then carries an "x-club-id" header; the
// database only shows and changes that club's rows
// (see migrations/schema-multiclub.sql).
// ============================================================
let CLUB=null;                 // the clubs row for this page
let isSuper=false;             // platform admin (sees every club)
const CLUB_SLUG_RE=/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const ROLE_LABEL={owner:'Owner',admin:'Admin',coach:'Coach',player:'Player',superadmin:'Platform admin'};
const ROLE_HELP={
  admin:'Everything, including Money, club details and inviting people',
  coach:'Edit matches, cup, Starting XI, roster, snaps and RSVPs (not Money)',
  player:'On the team list; can view and RSVP'
};

function hEsc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
function appName(){return (typeof APP_NAME!=='undefined'&&APP_NAME)||'SquadNest';}
function appShort(){return (typeof APP_SHORT!=='undefined'&&APP_SHORT)||'';}
function appDomain(){return (typeof APP_DOMAIN!=='undefined'&&APP_DOMAIN)||'';}

function currentClubSlug(){
  const q=new URLSearchParams(location.search).get('club');
  if(q)return q.trim().toLowerCase();
  const d=appDomain().toLowerCase(),h=location.hostname.toLowerCase();
  if(d&&h.endsWith('.'+d)){const sub=h.slice(0,-(d.length+1));if(sub&&sub!=='www'&&!sub.includes('.'))return sub;}
  return '';
}
function legacyClub(){return (typeof LEGACY_CLUB!=='undefined'&&LEGACY_CLUB)||'';}
// Address of the product page (the bare address, or the bare domain).
function productUrl(params){
  const d=appDomain();let base;
  if(d&&location.hostname.toLowerCase().endsWith(d.toLowerCase()))base='https://'+d+'/';
  else base=location.origin+location.pathname;
  return params?base+'?'+params:base;
}
// The secret in a personal invite link (?club=…&invite=…).
function inviteCode(){return new URLSearchParams(location.search).get('invite')||'';}
function forgetInvite(){const u=new URL(location.href);u.searchParams.delete('invite');history.replaceState(null,'',u.toString());}
// Add ?key=value to an address.
function withParam(url,k,v){const u=new URL(url);u.searchParams.set(k,v);return u.toString();}
// The last club opened on this device, so the bare address can send people back to it.
function rememberClub(slug){try{localStorage.setItem('cs_last_club',slug);}catch(e){}}
function rememberedClub(){try{const s=localStorage.getItem('cs_last_club')||'';return CLUB_SLUG_RE.test(s)?s:'';}catch(e){return '';}}
// Web address of a club's site.
function clubUrl(slug){
  const d=appDomain();
  if(d&&location.hostname.toLowerCase().endsWith(d.toLowerCase()))return 'https://'+slug+'.'+d+'/';
  return location.origin+location.pathname+'?club='+encodeURIComponent(slug);
}
// This page's address without the #tab part (used for email links).
function pageUrl(){return location.origin+location.pathname+location.search;}

// Fetch the club row before the Supabase client exists (the client needs its id).
async function loadClub(){
  const slug=currentClubSlug();
  if(!CLUB_SLUG_RE.test(slug))return null;
  try{
    const r=await fetch(SUPABASE_URL+'/rest/v1/clubs?select=*&slug=eq.'+encodeURIComponent(slug),
      {headers:{apikey:SUPABASE_ANON_KEY,Accept:'application/json'}});
    if(!r.ok)return null;
    const rows=await r.json();
    return rows[0]||null;
  }catch(e){console.error(e);return null;}
}
async function refreshClub(){const c=await loadClub();if(c){CLUB=c;applyClubBranding();}}

function clubName(){return (CLUB&&CLUB.name)||appName();}
function clubShort(){return (CLUB&&(CLUB.short_name||CLUB.name))||appName();}
function clubColors(){
  const t=(CLUB&&CLUB.theme)||{};
  return {primary:/^#[0-9a-f]{6}$/i.test(t.primary||'')?t.primary:'#1d4ed8',accent:/^#[0-9a-f]{6}$/i.test(t.accent||'')?t.accent:'#f59e0b'};
}
// Storage path inside this club's folder.
function clubPath(sub){return 'clubs/'+CLUB.id+'/'+sub;}

function shade(hex,amt){ // amt -1..1: darken / lighten
  const n=parseInt(hex.slice(1),16);let r=n>>16,g=(n>>8)&255,b=n&255;
  const f=v=>Math.round(amt<0?v*(1+amt):v+(255-v)*amt);
  return '#'+[f(r),f(g),f(b)].map(v=>Math.max(0,Math.min(255,v)).toString(16).padStart(2,'0')).join('');
}
function initials(name){
  const w=String(name||'').replace(/\b(fc|sc|cf|afc|club)\b/ig,'').trim().split(/\s+/).filter(Boolean);
  return ((w[0]||'C')[0]+(w[1]?w[1][0]:'')).toUpperCase();
}
// A simple shield in the club colours, used until a crest is uploaded.
function crestSvg(name,primary,accent){
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 116"><path d="M50 3l44 14v38c0 29-20 50-44 58C26 105 6 84 6 55V17z" fill="${primary}" stroke="${accent}" stroke-width="6"/><text x="50" y="70" font-family="Arial Black,Arial,sans-serif" font-size="38" font-weight="900" fill="#fff" text-anchor="middle">${hEsc(initials(name))}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
}
function defaultCrest(){const {primary,accent}=clubColors();return crestSvg(clubName(),primary,accent);}
function crestUrl(){return (CLUB&&CLUB.crest_url)||defaultCrest();}
function bannerUrl(){return (CLUB&&CLUB.banner_url)||'';}

function applyClubBranding(){
  if(!CLUB)return;
  const c=CLUB,name=c.name;
  document.title=name;
  document.querySelectorAll('[data-club-meta="name"]').forEach(m=>m.setAttribute('content',name));
  const md=document.querySelector('meta[name="description"]');
  if(md)md.setAttribute('content',name+(c.motto?' — '+c.motto:'')+(c.founded?' Est. '+c.founded+'.':'')+' Fixtures, roster, matchday live, RSVP and more.');
  document.querySelectorAll('[data-club="name"]').forEach(e=>e.textContent=name);
  document.querySelectorAll('[data-club="tagline"]').forEach(e=>e.textContent=c.tagline||('Welcome to '+name+' — live scores, the squad, matchday graphics, attendance and more.'));
  document.querySelectorAll('[data-club="footer"]').forEach(e=>e.textContent=c.footer||'');
  document.querySelectorAll('[data-club-ph="name"]').forEach(e=>e.placeholder=name);
  document.querySelectorAll('[data-club-ph="cup"]').forEach(e=>e.placeholder=clubShort()+' Cup');
  const crest=crestUrl();
  document.querySelectorAll('img[data-club-img="crest"]').forEach(i=>{i.src=crest;i.alt=name+' crest';});
  const est=document.getElementById('est-line');
  if(est){est.textContent=c.founded?'Est. '+c.founded:'';est.style.display=c.founded?'':'none';}
  // Hero lettering
  const hero=c.hero||{};
  const lines=(Array.isArray(hero.lines)&&hero.lines.filter(Boolean).length?hero.lines:(c.motto?c.motto.split(/(?<=\.)\s+/):[name])).slice(0,4);
  const cls=hero.style==='flag'?'flagfill':hero.style==='plain'?'plainfill':'clubfill';
  const ht=document.getElementById('hero-title');
  if(ht)ht.innerHTML=lines.map(l=>`<span class="${cls}">${hEsc(l)}</span>`).join('<br>');
  // Sponsor bar (first sponsor; none = hidden)
  const sp=Array.isArray(c.sponsors)?c.sponsors.find(x=>x&&x.name):null;
  const bar=document.getElementById('sponsor-bar');
  if(bar){
    if(sp){
      bar.style.display='';
      bar.href=/^https?:\/\//i.test(sp.url||'')?sp.url:'#';
      document.getElementById('sponsor-name').textContent=sp.name;
      document.getElementById('sponsor-label').textContent=sp.label||'Official Partner';
      document.getElementById('sponsor-cta').textContent=sp.cta||'Visit →';
    }else bar.style.display='none';
  }
  // Colours
  const {primary,accent}=clubColors(),rs=document.documentElement.style;
  rs.setProperty('--crimson',primary);rs.setProperty('--crimson-l',shade(primary,.14));rs.setProperty('--crimson-d',shade(primary,-.2));
  rs.setProperty('--gold',accent);rs.setProperty('--gold-l',shade(accent,.3));rs.setProperty('--gold-d',shade(accent,-.35));
  rs.setProperty('--club-hero-bg',`radial-gradient(ellipse at 70% 30%,${shade(primary,-.1)} 0%,${shade(primary,-.55)} 55%,#0e0f16 100%)`);
  if(typeof renderHeroBg==='function')try{renderHeroBg();}catch(e){}
}

// Shown when the address names a club that doesn't exist.
function showClubMissing(slug){
  document.getElementById('welcome').style.display='none';
  const el=document.getElementById('club-missing');
  el.style.display='flex';
  el.innerHTML=`<div class="login-card" style="max-width:420px;width:100%;text-align:center">
    <h1 style="font-size:20px;margin-bottom:8px">No club at this address</h1>
    <p class="muted" style="margin-bottom:16px">${slug?'There is no club called “'+hEsc(slug)+'” yet.':'This address doesn’t name a club.'}</p>
    <a class="btn" href="${hEsc(productUrl('home#find'))}" style="display:inline-block;text-decoration:none">Find your club</a>
    <a class="btn light" href="${hEsc(productUrl('start=1'))}" style="display:inline-block;text-decoration:none;margin-left:6px">Start a club site</a>
  </div>`;
}

// ---- My clubs / start a new club ------------------------------------------
function openClubsModal(){document.getElementById('clubs-modal').style.display='flex';renderClubsModal();}
function closeClubsModal(){document.getElementById('clubs-modal').style.display='none';}
function slugify(s){return String(s||'').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40);}
async function renderClubsModal(){
  const body=document.getElementById('clubs-modal-body');
  if(!supa){body.innerHTML='<div class="muted">Not connected.</div>';return;}
  if(!isLoggedIn){
    body.innerHTML=`<p class="muted" style="margin-bottom:14px">Sign in to see the clubs you help run, or start your own club’s site — you’ll be its owner and can invite your admins, coaches and players.</p>
      <button class="btn" onclick="closeClubsModal();openLogin()">Sign in</button>
      <a class="btn light" href="${hEsc(productUrl('start=1'))}" style="display:inline-block;text-decoration:none;margin-left:6px">Start a club site</a>`;
    return;
  }
  body.innerHTML='<div class="muted">Loading…</div>';
  const {data,error}=await supa.rpc('my_clubs');
  const mine=error?[]:(data||[]);
  const list=mine.length?'<div class="club-list">'+mine.map(c=>`<a class="club-row" href="${hEsc(clubUrl(c.slug))}"><b>${hEsc(c.name)}</b><span class="role-pill">${hEsc(ROLE_LABEL[c.role]||c.role)}</span></a>`).join('')+'</div>'
    :'<div class="muted" style="margin-bottom:10px">You’re not on any club’s team yet.</div>';
  body.innerHTML=`<div class="card-hd" style="margin-bottom:8px">Your clubs</div>${list}
    <div class="card-hd" style="margin:18px 0 8px">Start a new club site</div>
    <p class="muted" style="margin-bottom:10px">Takes about two minutes: name, colours and crest. You’ll be the owner.</p>
    <a class="btn" href="${hEsc(productUrl('start=1'))}" style="display:inline-block;text-decoration:none">Start a club site</a>`;
}

// ---- Team & club screen ----------------------------------------------------
function canManage(){return isSuper||['owner','admin','superadmin'].includes(userRole);}
let _team=[];
async function renderTeam(){
  const root=document.getElementById('team-root');if(!root)return;
  if(!canManage()){root.innerHTML='<div class="card"><div class="muted">Only the club owner and admins can see this page.</div></div>';return;}
  root.innerHTML='<div class="skel-list"><div class="skel"></div><div class="skel"></div></div>';
  const {data,error}=await supa.rpc('club_team');
  if(error){root.innerHTML='<div class="card"><div class="banner" style="display:block">'+hEsc(error.message)+'</div></div>';return;}
  _team=data||[];
  root.innerHTML=teamCardHtml()+clubDetailsHtml()+(userRole==='owner'||userRole==='superadmin'?ownerCardHtml():'')+(isSuper?'<div id="platform-card"></div>':'');
  fillClubForm();
  if(document.getElementById('platform-card'))renderPlatformCard();
}
function canChange(m){
  if(m.kind!=='member'||m.role==='owner')return false;
  if(userRole==='owner'||userRole==='superadmin')return true;
  return userRole==='admin'&&m.role!=='admin';
}
function teamCardHtml(){
  const members=_team.filter(m=>m.kind==='member'),invites=_team.filter(m=>m.kind==='invite');
  const roleSel=(m)=>`<select onchange="setRole('${m.user_id}',this.value)">${['admin','coach','player'].map(r=>`<option value="${r}"${r===m.role?' selected':''}>${ROLE_LABEL[r]}</option>`).join('')}</select>`;
  const rows=members.map(m=>{
    const me=m.email&&userEmail&&m.email===userEmail.toLowerCase();
    return `<div class="team-row"><div class="team-who"><b>${hEsc(m.email)}</b>${me?' <span class="muted">(you)</span>':''}</div>
      <div class="team-role">${canChange(m)?roleSel(m):`<span class="role-pill">${hEsc(ROLE_LABEL[m.role]||m.role)}</span>`}</div>
      <div class="team-act">${canChange(m)?`<button class="btn light sm" onclick="removeMember('${m.user_id}',${jsArg(m.email)})">Remove</button>`:''}</div></div>`;}).join('');
  const inv=invites.map(i=>`<div class="team-row pending"><div class="team-who">${hEsc(i.email)} <span class="muted">· invited</span></div>
      <div class="team-role"><span class="role-pill">${hEsc(ROLE_LABEL[i.role]||i.role)}</span></div>
      <div class="team-act"><button class="btn light sm" onclick="showInvite(${jsArg(i.email)})">Invite message</button>
        <button class="btn light sm" onclick="cancelInvite(${jsArg(i.email)})">Cancel</button></div></div>`).join('');
  return `<div class="card">
    <div class="card-hd">👥 Team</div>
    <div class="muted" style="margin-bottom:12px">People who can help run ${hEsc(clubName())}. Everyone else can still view the site and RSVP.</div>
    <div class="team-list">${rows}${inv}</div>
    <div class="card-hd" style="margin-top:18px">✉️ Invite someone</div>
    <div class="row2">
      <div><label>Their email</label><input id="inv-email" type="email" placeholder="name@example.com"></div>
      <div><label>Role</label><select id="inv-role" onchange="document.getElementById('inv-help').textContent=ROLE_HELP[this.value]">
        <option value="coach">Coach</option><option value="admin">Admin</option><option value="player">Player</option></select></div>
    </div>
    <div class="muted" id="inv-help" style="font-size:12px;margin:-4px 0 10px">${ROLE_HELP.coach}</div>
    <button class="btn" onclick="sendInvite()">Invite</button>
    <div class="err" id="inv-err"></div>
    <div class="invite-share" id="inv-share" style="display:none"></div>
  </div>`;
}
async function sendInvite(){
  const email=document.getElementById('inv-email').value.trim().toLowerCase();
  const role=document.getElementById('inv-role').value;
  const err=document.getElementById('inv-err');err.style.display='none';err.style.color='';
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){err.textContent='Type a valid email address.';err.style.display='block';return;}
  const {error}=await supa.rpc('invite_member',{p_email:email,p_role:role});
  if(error){err.textContent=error.message;err.style.display='block';return;}
  await renderTeam();
  showInvite(email);
}
// The invite only works through this link, signed in with the invited email.
function showInvite(email){
  const inv=_team.find(m=>m.kind==='invite'&&m.email===email);if(!inv)return;
  const share=document.getElementById('inv-share');
  const url=withParam(clubUrl(CLUB.slug),'invite',inv.code);
  const msg=`You're invited to ${clubName()} as ${ROLE_LABEL[inv.role].toLowerCase()}. Open your personal link: ${url} and create an account (or sign in) with ${email}. Please don't forward it.`;
  share.style.display='block';
  share.innerHTML=`<div class="muted" style="margin-bottom:6px"><b>${hEsc(email)}</b> is invited. They can only join with this personal link, so send them this message (WhatsApp, Viber, text…):</div>
    <textarea readonly rows="3" id="inv-msg">${hEsc(msg)}</textarea>
    <button class="btn light sm" onclick="copyInvite()">Copy message</button>`;
  share.scrollIntoView({block:'nearest'});
}
function copyInvite(){const t=document.getElementById('inv-msg');t.select();try{navigator.clipboard.writeText(t.value);}catch(e){document.execCommand('copy');}}
async function cancelInvite(email){
  if(!confirm('Cancel the invite for '+email+'?'))return;
  const {error}=await supa.rpc('cancel_invite',{p_email:email});
  if(error)alert(error.message);renderTeam();
}
async function setRole(uid,role){
  const {error}=await supa.rpc('set_member_role',{p_user:uid,p_role:role});
  if(error)alert(error.message);renderTeam();
}
async function removeMember(uid,email){
  if(!confirm('Remove '+email+' from the team? They will no longer be able to make changes.'))return;
  const {error}=await supa.rpc('remove_member',{p_user:uid});
  if(error)alert(error.message);renderTeam();
}
function ownerCardHtml(){
  const others=_team.filter(m=>m.kind==='member'&&m.role!=='owner');
  if(!others.length)return '';
  return `<div class="card"><div class="card-hd">👑 Hand over the club</div>
    <div class="muted" style="margin-bottom:10px">Make someone else the owner. You become an admin.</div>
    <select id="xfer-to">${others.map(m=>`<option value="${m.user_id}">${hEsc(m.email)} (${ROLE_LABEL[m.role]})</option>`).join('')}</select>
    <button class="btn light" onclick="transferOwner()">Make owner</button></div>`;
}
async function transferOwner(){
  const sel=document.getElementById('xfer-to');const label=sel.options[sel.selectedIndex].text;
  if(!confirm('Make '+label+' the owner of '+clubName()+'? Only they will be able to undo this.'))return;
  const {error}=await supa.rpc('transfer_ownership',{p_user:sel.value});
  if(error)return alert(error.message);
  await loadRole();renderTeam();
}

// Club details (name, colours, crest, banner, hero text, sponsor)
function clubDetailsHtml(){
  return `<div class="card">
    <div class="card-hd">🎨 Club details</div>
    <div class="muted" style="margin-bottom:12px">How the club’s site looks. Changes show for everyone straight away.</div>
    <div class="row2">
      <div><label>Club name</label><input id="cd-name" maxlength="60"></div>
      <div><label>Short name (cup, graphics)</label><input id="cd-short" maxlength="30"></div>
    </div>
    <div class="row2">
      <div><label>Founded (year)</label><input id="cd-founded" maxlength="20" placeholder="2015"></div>
      <div><label>Footer line</label><input id="cd-footer" maxlength="120" placeholder="Play hard · Have fun"></div>
    </div>
    <label>Big home-page words (one per line, up to 4)</label>
    <textarea id="cd-hero" rows="3" placeholder="Pride.\nRoots.\nHeritage."></textarea>
    <div class="row2">
      <div><label>Lettering style</label><select id="cd-style"><option value="club">Club colours</option><option value="plain">Plain white</option><option value="flag">Nepal / USA flag</option></select></div>
      <div><label>Motto</label><input id="cd-motto" maxlength="120"></div>
    </div>
    <label>Welcome text under the big words</label>
    <textarea id="cd-tagline" rows="2" maxlength="300"></textarea>
    <div class="row2">
      <div><label>Main colour</label><input id="cd-primary" type="color"></div>
      <div><label>Accent colour</label><input id="cd-accent" type="color"></div>
    </div>
    <div class="row2">
      <div><label>Crest</label><div class="cd-img"><img id="cd-crest-img" alt=""><input type="file" accept="image/*" onchange="uploadBrandImage(this,'crest')"></div></div>
      <div><label>Banner photo (first home-page slide)</label><div class="cd-img"><img id="cd-banner-img" alt=""><input type="file" accept="image/*" onchange="uploadBrandImage(this,'banner')"></div>
        <button class="btn light sm" id="cd-banner-clear" onclick="clearBanner()">Remove banner</button></div>
    </div>
    <div class="muted" style="font-size:12px;margin:-2px 0 12px">More home-page background photos: open <b>Snaps</b> and tap <b>☆ Home</b> on any photo.</div>
    <div class="card-hd" style="margin-top:8px">🤝 Sponsor</div>
    <div class="row2">
      <div><label>Sponsor name (blank = no sponsor bar)</label><input id="cd-sp-name" maxlength="40"></div>
      <div><label>Link</label><input id="cd-sp-url" placeholder="https://…"></div>
    </div>
    <div class="row2">
      <div><label>Label</label><input id="cd-sp-label" maxlength="30" placeholder="Official Partner"></div>
      <div><label>Button text</label><input id="cd-sp-cta" maxlength="30" placeholder="Visit →"></div>
    </div>
    <button class="btn" onclick="saveClubDetails()">Save club details</button>
    <div class="err" id="cd-err"></div>
  </div>`;
}
function fillClubForm(){
  const c=CLUB,v=(id,x)=>{const e=document.getElementById(id);if(e)e.value=x==null?'':x;};
  v('cd-name',c.name);v('cd-short',c.short_name);v('cd-founded',c.founded);v('cd-footer',c.footer);
  v('cd-motto',c.motto);v('cd-tagline',c.tagline);
  v('cd-hero',((c.hero&&c.hero.lines)||[]).join('\n'));v('cd-style',(c.hero&&c.hero.style)||'club');
  const {primary,accent}=clubColors();v('cd-primary',primary);v('cd-accent',accent);
  const sp=(Array.isArray(c.sponsors)&&c.sponsors[0])||{};
  v('cd-sp-name',sp.name);v('cd-sp-url',sp.url);v('cd-sp-label',sp.label);v('cd-sp-cta',sp.cta);
  document.getElementById('cd-crest-img').src=crestUrl();
  const b=document.getElementById('cd-banner-img');b.src=bannerUrl()||'data:,';b.style.display=bannerUrl()?'':'none';
  document.getElementById('cd-banner-clear').style.display=bannerUrl()?'':'none';
}
async function saveClubProfile(patch){
  const {error}=await supa.rpc('update_club_profile',{p:patch});
  if(error)throw error;
  await refreshClub();
}
async function saveClubDetails(){
  const g=id=>document.getElementById(id).value.trim();
  const err=document.getElementById('cd-err');err.style.display='none';err.style.color='';
  const spName=g('cd-sp-name');
  let spUrl=g('cd-sp-url');if(spUrl&&!/^https?:\/\//i.test(spUrl))spUrl='https://'+spUrl;
  const patch={name:g('cd-name'),short_name:g('cd-short'),founded:g('cd-founded'),footer:g('cd-footer'),
    motto:g('cd-motto'),tagline:g('cd-tagline'),
    hero:{lines:g('cd-hero').split('\n').map(s=>s.trim()).filter(Boolean).slice(0,4),style:g('cd-style')},
    theme:{primary:g('cd-primary'),accent:g('cd-accent')},
    sponsors:spName?[{name:spName,url:spUrl,label:g('cd-sp-label'),cta:g('cd-sp-cta')}]:[]};
  if(patch.name.length<2){err.textContent='Type the club name.';err.style.display='block';return;}
  try{await saveClubProfile(patch);err.style.color='#16a34a';err.textContent='Saved.';err.style.display='block';}
  catch(e){err.textContent=e.message;err.style.display='block';}
}
async function uploadBrandImage(input,kind){
  const file=input&&input.files&&input.files[0];if(!file)return;
  if(file.size>8*1024*1024){alert('That image is over 8 MB. Please pick a smaller one.');return;}
  const ext=(file.name.split('.').pop()||'png').toLowerCase().replace(/[^a-z0-9]/g,'')||'png';
  const path=clubPath('branding/'+kind+'-'+Date.now()+'.'+ext);
  const up=await supa.storage.from('snaps').upload(path,file,{cacheControl:'3600',upsert:false,contentType:file.type||undefined});
  if(up.error){alert('Upload failed: '+up.error.message);return;}
  const url=supa.storage.from('snaps').getPublicUrl(path).data.publicUrl;
  try{await saveClubProfile(kind==='crest'?{crest_url:url}:{banner_url:url});fillClubForm();}
  catch(e){alert(e.message);}
}
async function clearBanner(){
  if(!confirm('Remove the banner photo? The home page will use your featured snaps, or your club colours.'))return;
  try{await saveClubProfile({banner_url:''});fillClubForm();}catch(e){alert(e.message);}
}

// Platform admin: every club.
async function renderPlatformCard(){
  const el=document.getElementById('platform-card');if(!el)return;
  const {data,error}=await supa.rpc('platform_clubs');
  if(error){el.innerHTML='';return;}
  el.innerHTML=`<div class="card"><div class="card-hd">🛰 All clubs (platform admin)</div>
    <div class="team-list">${(data||[]).map(c=>`<div class="team-row"><div class="team-who"><a href="${hEsc(clubUrl(c.slug))}"><b>${hEsc(c.name)}</b></a> <span class="muted">· ${hEsc(c.slug)} · ${hEsc(c.owner_email||'no owner')} · ${c.members} team · ${c.players} players</span></div>
      <div class="team-role"><select onchange="setClubStatus('${c.id}',this.value)">${['active','read_only','cancelled'].map(s=>`<option value="${s}"${s===c.status?' selected':''}>${s.replace('_',' ')}</option>`).join('')}</select></div></div>`).join('')}</div></div>`;
}
async function setClubStatus(id,status){
  const {error}=await supa.rpc('platform_set_club_status',{p_club:id,p_status:status});
  if(error)alert(error.message);renderPlatformCard();
}
