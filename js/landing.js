// ============================================================
// landing.js — the product page, shown when the address names no
// club (no ?club= and no club subdomain).
//
//   * What the app does, with "Create your club".
//   * The setup wizard: club name + web address, colours, crest and
//     banner, then an account. The person who creates a club is its
//     owner (create_club() in migrations/schema-multiclub.sql).
//   * "Find my club": search clubs by name, or sign in to list yours.
//
// Old links: before this page existed the bare address was the
// LEGACY_CLUB site (config.js). So a bare address is sent on to a club
// when it is an old tab link (…/#rsvp), or this device has opened a club
// before. ?home (or ?start=1) always shows this page.
// ============================================================
const SETUP_KEY='cs_setup';      // wizard answers kept while an email is confirmed
const CLUB_TABS=['dash','dashboard','cup','tournament','xi','lineup','roster','money','rsvp','live','matchday','team','matches','snaps'];
const RESERVED_SLUGS=['www','app','api','admin','mail','static','assets','help','support','billing'];
const COLOUR_PRESETS=[['#1d4ed8','#f59e0b'],['#c0392b','#f1c40f'],['#047857','#ffffff'],['#111827','#e5e7eb'],['#7c3aed','#facc15'],['#0ea5e9','#0f172a'],['#be123c','#1e3a8a'],['#ea580c','#111827']];
let csRedirecting=false;

function readSetup(){
  try{
    const s=JSON.parse(localStorage.getItem(SETUP_KEY)||'null');
    if(s&&Date.now()-(s.t||0)<7*864e5)return s;
  }catch(e){}
  return null;
}
function saveSetup(s){try{localStorage.setItem(SETUP_KEY,JSON.stringify(Object.assign({},s,{t:Date.now()})));}catch(e){}}
function clearSetup(){try{localStorage.removeItem(SETUP_KEY);}catch(e){}}

// Runs as soon as this file loads, before anything is drawn.
(function routeBareAddress(){
  if(currentClubSlug()){document.documentElement.classList.remove('no-club');return;}
  const q=new URLSearchParams(location.search);
  if(q.has('home')||q.has('start'))return;
  const h=(location.hash||'').replace(/^#/,'');
  const authLink=/(^|&)(access_token|error_code|type)=/.test(h);   // a sign-up / reset email link
  if(authLink&&readSetup())return;                                   // they're finishing the wizard
  let seenLegacy=false;
  try{seenLegacy=!!(localStorage.getItem('nc_my_visits')||localStorage.getItem('nc_rsvp_name'));}catch(e){}
  const isTabLink=CLUB_TABS.includes(h.toLowerCase());
  const target=rememberedClub()||((seenLegacy||isTabLink||authLink)?legacyClub():'');
  if(target&&CLUB_SLUG_RE.test(target)){
    csRedirecting=true;
    location.replace(clubUrl(target)+location.hash);
  }
})();

// ---- Page ------------------------------------------------------------------
function lpIcon(d){return `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;}
const LP_FEATURES=[
  ['Your club, your look','Your crest, colours, banner and photos on your own web address. Change them any time.',lpIcon('<path d="M12 3l7 2.5V11c0 4.6-3 7.8-7 9.3-4-1.5-7-4.7-7-9.3V5.5z"/>')],
  ['Matchday Live','Run the score from your phone on the touchline. Fans follow along and share ready-made score graphics.',lpIcon('<circle cx="12" cy="12" r="2.5"/><path d="M6.5 6.5a8 8 0 000 11M17.5 6.5a8 8 0 010 11"/>')],
  ['Fixtures & results','Every match, score and scorer in one place, with your season stats on the home page.',lpIcon('<rect x="3" y="4.5" width="18" height="16" rx="2"/><path d="M3 9.5h18M8 3v3M16 3v3"/>')],
  ['Cups & tournaments','Run your own cup: group table, knockouts, penalty shootouts and a top-scorer board.',lpIcon('<path d="M7 4h10v4.5a5 5 0 01-10 0z"/><path d="M7 6H4.2v1.8A3.2 3.2 0 007 11M17 6h2.8v1.8A3.2 3.2 0 0117 11"/><path d="M9.5 20h5M12 13.5V20"/>')],
  ['RSVP in one link','Post one link in WhatsApp or Viber. Players tap “I’m in”, guests counted. No app to install.',lpIcon('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8.5 12l2.3 2.3L15.5 9.5"/>')],
  ['Squad & Starting XI','Your roster with photos, and a formation board to pick the lineup.',lpIcon('<circle cx="9" cy="8" r="3.2"/><path d="M3.6 20a5.4 5.4 0 0110.8 0"/><path d="M15.8 5.4a3.2 3.2 0 010 5.7M17.2 20a5.4 5.4 0 00-3-4.9"/>')],
  ['Club money','Fees, who has paid, balances and expenses. Only your owner and admins can see it.',lpIcon('<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18M16.5 14.5h1.5"/>')],
  ['Your team, your rules','Invite admins, coaches and players by email. Everyone else can look, only your team can change things.',lpIcon('<path d="M12 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM5 20a7 7 0 0114 0"/>')],
  ['Snaps','A photo and video gallery from your matchdays. Pick favourites for the home page.',lpIcon('<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9.5" r="1.8"/><path d="M20.5 16l-5-5-8.5 8.5"/>')]
];

function lpPhoneMock(){
  const crest=crestSvg('Riverside United','#1d4ed8','#f59e0b');
  return `<div class="lp-phone" aria-hidden="true"><div class="lp-phone-in">
    <div class="lp-m-nav"><img src="${crest}" alt=""><b>Riverside United</b></div>
    <div class="lp-m-hero"><span>Together.</span><span>Every week.</span><small>Live scores, the squad and RSVPs</small></div>
    <div class="lp-m-live"><span class="lp-dot">LIVE</span> RIV <b>2–1</b> OAK <em>67′</em></div>
    <div class="lp-m-stats"><div><b>24</b>Players</div><div><b>18</b>Matches</div><div><b>41</b>Goals</div></div>
    <div class="lp-m-rsvp"><div class="lp-m-rsvp-hd">Sunday 10am · Who’s in?</div>
      <div class="lp-m-row"><span>Sam K.</span><i class="y">In</i></div>
      <div class="lp-m-row"><span>Jordan +1</span><i class="y">In</i></div>
      <div class="lp-m-row"><span>Alex M.</span><i class="n">Out</i></div></div>
  </div></div>
  <div class="lp-graphic" aria-hidden="true"><div class="lp-g-tag">FULL TIME</div><div class="lp-g-score"><span>RIV</span><b>3 – 1</b><span>OAK</span></div><div class="lp-g-sub">Goals: Patel 2, Moreno</div></div>`;
}

function productHtml(){
  const n=hEsc(appName()),legacy=legacyClub();
  return `
  <div class="lp-legacy" id="lp-legacy" style="display:none"></div>
  <header class="lp-top">
    <a class="lp-brand" href="${hEsc(productUrl('home'))}"><span class="lp-logo" aria-hidden="true">${appShort()?`<b>${hEsc(appShort())}</b>`:lpIcon('<circle cx="12" cy="12" r="9"/><path d="M12 7.5l4 2.9-1.5 4.7h-5L8 10.4z"/>')}</span>${n}</a>
    <nav class="lp-links"><a href="#features">Features</a><a href="#how">How it works</a><a href="#find">Find my club</a></nav>
    <span class="lp-who" id="lp-who"></span>
    <button class="lp-btn sm" onclick="openWizard()">Create your club</button>
  </header>

  <section class="lp-hero">
    <div class="lp-hero-copy">
      <div class="lp-kicker">For grassroots & amateur football clubs</div>
      <h1>Your club’s own website, <span>ready in two minutes.</span></h1>
      <p>Live scores, fixtures, your squad, RSVPs, photos and club money, all in your club’s colours on its own web address. Run it from your phone; your players just open a link.</p>
      <div class="lp-cta-row">
        <button class="lp-btn big" onclick="openWizard()">Create your club →</button>
        ${legacy?`<a class="lp-btn ghost big" id="lp-example" href="${hEsc(clubUrl(legacy))}">See a real club</a>`:''}
      </div>
      <div class="lp-fine">No app to install · Works on any phone · Invite your coaches and admins</div>
    </div>
    <div class="lp-hero-art">${lpPhoneMock()}</div>
  </section>

  <section class="lp-sec" id="features">
    <h2>Everything a club needs on matchday and in between</h2>
    <div class="lp-grid">${LP_FEATURES.map(f=>`<div class="lp-feat"><div class="lp-feat-ic">${f[2]}</div><h3>${f[0]}</h3><p>${f[1]}</p></div>`).join('')}</div>
  </section>

  <section class="lp-sec alt" id="how">
    <h2>How it works</h2>
    <ol class="lp-steps">
      <li><b>Create your club</b><span>Pick a name and web address, your colours and crest. You’re the owner.</span></li>
      <li><b>Add your squad</b><span>Add players, fixtures and photos. Invite coaches and admins to help.</span></li>
      <li><b>Share the link</b><span>Drop it in the team chat. Players RSVP and follow matchday live.</span></li>
    </ol>
    <div class="lp-center"><button class="lp-btn big" onclick="openWizard()">Create your club →</button></div>
  </section>

  <section class="lp-sec" id="find">
    <h2>Find my club</h2>
    <div class="lp-find">
      <div class="lp-card">
        <h3>Search clubs</h3>
        <input id="lp-search" type="search" placeholder="Type your club’s name" autocomplete="off" oninput="lpSearchInput()">
        <div id="lp-results" class="lp-clubs"></div>
      </div>
      <div class="lp-card" id="lp-mine">
        <h3>Clubs I help run</h3>
        <div id="lp-mine-body"></div>
      </div>
    </div>
  </section>

  <section class="lp-band">
    <h2>Give your club a home online.</h2>
    <button class="lp-btn big light" onclick="openWizard()">Create your club →</button>
  </section>
  <footer class="lp-foot">© ${new Date().getFullYear()} ${n}${legacy?` · <a href="${hEsc(clubUrl(legacy))}">See a real club</a>`:''}</footer>

  <div class="lp-modal" id="wz" style="display:none" onclick="if(event.target===this)closeWizard()">
    <div class="lp-wz" role="dialog" aria-modal="true" aria-labelledby="wz-title">
      <div class="lp-wz-hd"><h2 id="wz-title">Create your club</h2><button class="lp-x" onclick="closeWizard()" aria-label="Close">×</button></div>
      <div class="lp-wz-steps" id="wz-steps"></div>
      <div id="wz-body"></div>
    </div>
  </div>`;
}

async function landingBoot(){
  if(csRedirecting)return;
  document.documentElement.classList.add('no-club');
  document.title=appName()+' — your football club’s website';
  document.querySelectorAll('[data-club-meta="name"]').forEach(m=>m.setAttribute('content',appName()));
  const root=document.getElementById('product');
  root.innerHTML=productHtml();root.style.display='block';
  if(typeof SUPABASE_URL==='undefined'||!SUPABASE_URL)return;
  supa=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY);
  lpLegacyStrip();
  let session=null;
  try{const {data}=await supa.auth.getSession();session=data&&data.session;}catch(e){console.error(e);}
  lpSetSession(session);
  supa.auth.onAuthStateChange((ev,s)=>{if(ev==='SIGNED_IN'||ev==='SIGNED_OUT')lpSetSession(s);});
  const q=new URLSearchParams(location.search),pending=readSetup();
  if(q.has('start')||pending){
    // Back from the confirmation email: jump to the last step with their answers.
    if(pending)Object.assign(WZ,pending,{slugTouched:true,slugState:'unknown',signup:false});
    openWizard(pending?4:1);
  }else if(location.hash==='#find')document.getElementById('find').scrollIntoView();
}

// "Looking for <old club>?" strip, so the old bare address still leads there.
async function lpLegacyStrip(){
  const slug=legacyClub();if(!slug)return;
  let name=slug;
  try{const {data}=await supa.from('clubs').select('name').eq('slug',slug).maybeSingle();if(data&&data.name)name=data.name;}catch(e){}
  const el=document.getElementById('lp-legacy');
  el.innerHTML=`Looking for <b>${hEsc(name)}</b>? <a href="${hEsc(clubUrl(slug))}">Go to the club site →</a>`;
  el.style.display='block';
  const ex=document.getElementById('lp-example');if(ex)ex.textContent='See '+name;
}

function lpSetSession(session){
  isLoggedIn=!!session;
  userEmail=session&&session.user&&session.user.email||null;
  const who=document.getElementById('lp-who');
  if(who)who.innerHTML=isLoggedIn?`<span>${hEsc(userEmail)}</span> <a onclick="lpSignOut()">Sign out</a>`:`<a onclick="lpShowSignIn()">Sign in</a>`;
  lpRenderMine();
  if(document.getElementById('wz').style.display!=='none'&&WZ.step===4)wzRender();
}
async function lpSignOut(){await supa.auth.signOut();lpSetSession(null);}
function lpShowSignIn(){document.getElementById('find').scrollIntoView({behavior:'smooth'});setTimeout(()=>{const e=document.getElementById('lp-in-email');if(e)e.focus();},400);}

// Shared email + password form (wizard step 4 and "Clubs I help run").
function lpAuthForm(prefix,signup){
  return `<div class="lp-auth">
    <label for="${prefix}-email">Email</label><input id="${prefix}-email" type="email" autocomplete="email" placeholder="you@example.com">
    <label for="${prefix}-pass">Password</label><input id="${prefix}-pass" type="password" autocomplete="${signup?'new-password':'current-password'}" placeholder="${signup?'at least 6 characters':''}">
  </div>`;
}
async function lpAuth(prefix,signup,redirect){
  const email=document.getElementById(prefix+'-email').value.trim();
  const password=document.getElementById(prefix+'-pass').value;
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return {error:'Type your email address.'};
  if(!password||(signup&&password.length<6))return {error:signup?'Pick a password of at least 6 characters.':'Type your password.'};
  const res=signup?await supa.auth.signUp({email,password,options:{emailRedirectTo:redirect}})
                  :await supa.auth.signInWithPassword({email,password});
  if(res.error)return {error:res.error.message};
  if(!res.data.session)return {confirm:email};
  lpSetSession(res.data.session);
  return {ok:true};
}

function lpClubRow(c,role){
  const t=c.theme||{},p=/^#[0-9a-f]{6}$/i.test(t.primary||'')?t.primary:'#1d4ed8',a=/^#[0-9a-f]{6}$/i.test(t.accent||'')?t.accent:'#f59e0b';
  const img=/^https:\/\//i.test(c.crest_url||'')?c.crest_url:crestSvg(c.name,p,a);
  return `<a class="lp-club" href="${hEsc(clubUrl(c.slug))}"><img src="${hEsc(img)}" alt=""><b>${hEsc(c.name)}</b>${role?`<span class="role-pill">${hEsc(ROLE_LABEL[role]||role)}</span>`:`<span class="lp-muted">${hEsc(c.slug)}</span>`}</a>`;
}
let lpSearchTimer=null,lpSearchSeq=0;
function lpSearchInput(){clearTimeout(lpSearchTimer);lpSearchTimer=setTimeout(lpSearch,300);}
async function lpSearch(){
  const out=document.getElementById('lp-results');
  // Only letters, numbers, spaces, dashes and apostrophes go into the query.
  const q=document.getElementById('lp-search').value.replace(/[^\p{L}\p{N} '-]/gu,'').trim();
  if(q.length<2){out.innerHTML='';return;}
  const seq=++lpSearchSeq;
  const {data,error}=await supa.from('clubs').select('slug,name,crest_url,theme')
    .or(`name.ilike.*${q}*,slug.ilike.*${slugify(q)||q}*`).neq('status','cancelled').order('name').limit(8);
  if(seq!==lpSearchSeq)return;
  if(error){out.innerHTML=`<div class="lp-muted">Couldn’t search right now.</div>`;return;}
  out.innerHTML=(data||[]).length?data.map(c=>lpClubRow(c)).join(''):`<div class="lp-muted">No club called “${hEsc(q)}” yet. <a onclick="openWizard()">Create it?</a></div>`;
}
async function lpRenderMine(){
  const el=document.getElementById('lp-mine-body');if(!el)return;
  if(!isLoggedIn){
    el.innerHTML=`<p class="lp-muted">Owners, admins and coaches: sign in to see your clubs.</p>${lpAuthForm('lp-in',false)}
      <button class="lp-btn" onclick="lpSignIn()">Sign in</button><div class="lp-err" id="lp-in-err"></div>
      <p class="lp-muted small">Forgot your password? Use “Forgot password?” on your club’s site.</p>`;
    return;
  }
  el.innerHTML='<div class="lp-muted">Loading…</div>';
  const {data,error}=await supa.rpc('my_clubs');
  const mine=error?[]:(data||[]);
  el.innerHTML=mine.length?`<div class="lp-clubs">${mine.map(c=>lpClubRow(c,c.role)).join('')}</div>`
    :`<p class="lp-muted">${hEsc(userEmail)} isn’t on a club’s team yet. If a club invited you, open the invite link they sent you.</p><button class="lp-btn" onclick="openWizard()">Create your club</button>`;
}
async function lpSignIn(){
  const err=document.getElementById('lp-in-err');err.style.display='none';
  const r=await lpAuth('lp-in',false);
  if(r.error){err.textContent=r.error;err.style.display='block';}
}

// ---- Setup wizard ------------------------------------------------------------
const WZ={step:1,name:'',slug:'',slugTouched:false,slugState:'',primary:'#1d4ed8',accent:'#f59e0b',crest:null,banner:null,signup:true,busy:false};
const WZ_STEPS=['Club','Colours','Crest','Account'];
function openWizard(step){
  WZ.step=step||1;
  document.getElementById('wz').style.display='flex';
  document.body.classList.add('lp-lock');
  wzRender();
}
function closeWizard(){if(WZ.busy)return;document.getElementById('wz').style.display='none';document.body.classList.remove('lp-lock');}
function wzGo(n){
  if(n>WZ.step&&!wzValid())return;
  WZ.step=n;wzRender();
}
function wzErr(m){const e=document.getElementById('wz-err');if(!e)return;e.textContent=m||'';e.style.display=m?'block':'none';}
function wzValid(){
  if(WZ.step===1){
    WZ.name=document.getElementById('wz-name').value.trim();
    WZ.slug=slugify(document.getElementById('wz-slug').value);
    if(WZ.name.length<2){wzErr('Type your club’s name.');return false;}
    if(!CLUB_SLUG_RE.test(WZ.slug)){wzErr('Web address: 3–40 letters, numbers or dashes.');return false;}
    if(RESERVED_SLUGS.includes(WZ.slug)||WZ.slugState==='taken'){wzErr('That web address is taken. Try another.');return false;}
  }
  return true;
}
function wzPreviewCrest(){return WZ.crest?WZ.crest.url:crestSvg(WZ.name||'Your Club',WZ.primary,WZ.accent);}
function wzPreviewHtml(){
  const bg=WZ.banner?`url('${WZ.banner.url}') center/cover`:`radial-gradient(ellipse at 70% 30%,${shade(WZ.primary,-.1)} 0%,${shade(WZ.primary,-.55)} 60%,#0e0f16 100%)`;
  return `<div class="lp-prev" style="background:${bg}"><div class="lp-prev-shade"></div>
    <div class="lp-prev-nav"><img src="${hEsc(wzPreviewCrest())}" alt=""><b>${hEsc(WZ.name||'Your Club')}</b></div>
    <div class="lp-prev-title" style="color:#fff;text-shadow:0 2px 0 ${WZ.accent}">${hEsc(WZ.name||'Your Club')}</div>
    <div class="lp-prev-btn" style="background:${WZ.primary};border-color:${WZ.accent}">Enter the club →</div></div>`;
}
function wzRender(){
  document.getElementById('wz-steps').innerHTML=WZ_STEPS.map((s,i)=>`<span class="${i+1===WZ.step?'on':i+1<WZ.step?'done':''}">${i+1}. ${s}</span>`).join('');
  const b=document.getElementById('wz-body');
  const nav=(back,next,label)=>`<div class="lp-err" id="wz-err"></div><div class="lp-wz-nav">${back?`<button class="lp-btn ghost" onclick="wzGo(${WZ.step-1})">← Back</button>`:'<span></span>'}${next?`<button class="lp-btn" onclick="wzGo(${WZ.step+1})">${label||'Next →'}</button>`:''}</div>`;
  if(WZ.step===1){
    b.innerHTML=`<label for="wz-name">Club name</label>
      <input id="wz-name" maxlength="60" placeholder="e.g. Riverside United" value="${hEsc(WZ.name)}" oninput="wzNameInput()">
      <label for="wz-slug">Web address</label>
      <div class="lp-slug"><input id="wz-slug" maxlength="40" placeholder="riverside-united" value="${hEsc(WZ.slug)}" oninput="WZ.slugTouched=true;wzSlugInput()"></div>
      <div class="lp-slug-state" id="wz-slug-state"></div>
      <p class="lp-muted small">This is the link your players will open. You can change the club name later, but not the address.</p>
      ${nav(false,true)}`;
    setTimeout(()=>{const n=document.getElementById('wz-name');if(n&&!WZ.name)n.focus();},50);
    if(WZ.slug)wzSlugInput();
  }else if(WZ.step===2){
    b.innerHTML=`<div class="lp-wz-cols"><div>
      <label>Pick a colour pair</label>
      <div class="lp-swatches">${COLOUR_PRESETS.map(([p,a])=>`<button class="lp-sw${p===WZ.primary&&a===WZ.accent?' on':''}" onclick="wzColours('${p}','${a}')" aria-label="Colours ${p} and ${a}"><i style="background:${p}"></i><i style="background:${a}"></i></button>`).join('')}</div>
      <div class="lp-row2"><div><label for="wz-primary">Main colour</label><input id="wz-primary" type="color" value="${WZ.primary}" oninput="wzColours(this.value,null)"></div>
      <div><label for="wz-accent">Accent colour</label><input id="wz-accent" type="color" value="${WZ.accent}" oninput="wzColours(null,this.value)"></div></div>
      </div><div id="wz-prev">${wzPreviewHtml()}</div></div>${nav(true,true)}`;
  }else if(WZ.step===3){
    b.innerHTML=`<div class="lp-wz-cols"><div>
      <label>Crest <span class="lp-muted">(optional)</span></label>
      <div class="lp-file"><img src="${hEsc(wzPreviewCrest())}" alt="" class="crest"><input type="file" accept="image/*" onchange="wzPick(this,'crest')"></div>
      <p class="lp-muted small">No crest yet? We’ll make a simple shield with your initials.</p>
      <label>Banner photo <span class="lp-muted">(optional)</span></label>
      <div class="lp-file">${WZ.banner?`<img src="${WZ.banner.url}" alt="" class="banner">`:''}<input type="file" accept="image/*" onchange="wzPick(this,'banner')"></div>
      <p class="lp-muted small">A team photo works well. It’s the big picture on your home page.</p>
      </div><div id="wz-prev">${wzPreviewHtml()}</div></div>${nav(true,true,WZ.crest||WZ.banner?'Next →':'Skip for now →')}`;
  }else{
    const summary=`<div class="lp-sum"><img src="${hEsc(wzPreviewCrest())}" alt=""><div><b>${hEsc(WZ.name)}</b><div class="lp-muted">${hEsc(clubUrl(WZ.slug))}</div></div></div>`;
    if(isLoggedIn){
      b.innerHTML=`${summary}<p>You’re signed in as <b>${hEsc(userEmail)}</b>. You’ll be the club’s owner.</p>
        <div class="lp-err" id="wz-err"></div><div class="lp-wz-nav"><button class="lp-btn ghost" onclick="wzGo(3)">← Back</button><button class="lp-btn" id="wz-go" onclick="wzCreate()">Create my club</button></div>
        <div class="lp-progress" id="wz-progress"></div>`;
    }else{
      b.innerHTML=`${summary}<div class="lp-tabs"><button class="${WZ.signup?'on':''}" onclick="WZ.signup=true;wzRender()">New account</button><button class="${WZ.signup?'':'on'}" onclick="WZ.signup=false;wzRender()">I have an account</button></div>
        <p class="lp-muted small">${WZ.signup?'Your account is how you’ll sign in to run the club.':'Sign in with the account you use for another club.'}</p>
        ${lpAuthForm('wz',WZ.signup)}
        <div class="lp-err" id="wz-err"></div><div class="lp-wz-nav"><button class="lp-btn ghost" onclick="wzGo(3)">← Back</button><button class="lp-btn" id="wz-go" onclick="wzAccount()">${WZ.signup?'Create account & club':'Sign in & create club'}</button></div>
        <div class="lp-progress" id="wz-progress"></div>`;
    }
  }
}
function wzNameInput(){
  WZ.name=document.getElementById('wz-name').value;
  if(!WZ.slugTouched){document.getElementById('wz-slug').value=slugify(WZ.name);wzSlugInput();}
}
let wzSlugTimer=null,wzSlugSeq=0;
function wzSlugInput(){
  const el=document.getElementById('wz-slug-state');
  const slug=slugify(document.getElementById('wz-slug').value);WZ.slug=slug;
  clearTimeout(wzSlugTimer);
  if(!slug){el.textContent='';WZ.slugState='';return;}
  if(!CLUB_SLUG_RE.test(slug)){el.className='lp-slug-state';el.textContent='3–40 letters, numbers or dashes';WZ.slugState='bad';return;}
  if(RESERVED_SLUGS.includes(slug)){el.className='lp-slug-state no';el.textContent='✗ Not available';WZ.slugState='taken';return;}
  el.className='lp-slug-state';el.textContent='Checking…';
  const seq=++wzSlugSeq;
  wzSlugTimer=setTimeout(async()=>{
    try{
      const {data,error}=await supa.from('clubs').select('id').eq('slug',slug).limit(1);
      if(seq!==wzSlugSeq)return;
      if(error)throw error;
      WZ.slugState=data.length?'taken':'free';
      el.className='lp-slug-state '+(data.length?'no':'ok');
      el.textContent=data.length?'✗ Already taken. Try another.':'✓ Available: '+clubUrl(slug);
    }catch(e){if(seq===wzSlugSeq){WZ.slugState='unknown';el.textContent='';}}
  },300);
}
function wzColours(p,a){
  if(p)WZ.primary=p;if(a)WZ.accent=a;
  const sp=document.getElementById('wz-primary'),sa=document.getElementById('wz-accent');
  if(sp)sp.value=WZ.primary;if(sa)sa.value=WZ.accent;
  document.querySelectorAll('.lp-sw').forEach((s,i)=>s.classList.toggle('on',COLOUR_PRESETS[i][0]===WZ.primary&&COLOUR_PRESETS[i][1]===WZ.accent));
  document.getElementById('wz-prev').innerHTML=wzPreviewHtml();
}
function wzPick(input,kind){
  const f=input.files&&input.files[0];if(!f)return;
  if(!/^image\//.test(f.type)){alert('Please pick a picture (JPG or PNG).');input.value='';return;}
  if(f.size>8*1024*1024){alert('That picture is over 8 MB. Please pick a smaller one.');input.value='';return;}
  if(WZ[kind])URL.revokeObjectURL(WZ[kind].url);
  WZ[kind]={file:f,url:URL.createObjectURL(f)};
  wzRender();
}
async function wzAccount(){
  wzErr('');
  const btn=document.getElementById('wz-go');btn.disabled=true;
  saveSetup({name:WZ.name,slug:WZ.slug,primary:WZ.primary,accent:WZ.accent});
  const r=await lpAuth('wz',WZ.signup,productUrl('start=1'));
  btn.disabled=false;
  if(r.error){wzErr(r.error);return;}
  if(r.confirm){
    document.getElementById('wz-body').innerHTML=`<div class="lp-mail">📬</div><h3>Check your email</h3>
      <p>We sent a link to <b>${hEsc(r.confirm)}</b>. Open it <b>on this device</b> and you’ll come straight back here to finish creating <b>${hEsc(WZ.name)}</b>.</p>
      ${WZ.crest||WZ.banner?'<p class="lp-muted small">You’ll need to add your crest and banner again afterwards, from the club’s Team & club page.</p>':''}
      <p class="lp-muted small">No email after a few minutes? Check spam.</p>`;
    return;
  }
  wzCreate();
}
function wzProgress(m){const e=document.getElementById('wz-progress');if(e)e.textContent=m;}
async function wzCreate(){
  if(WZ.busy)return;
  wzErr('');WZ.busy=true;
  const btn=document.getElementById('wz-go');if(btn)btn.disabled=true;
  wzProgress('Creating your club…');
  const {data:id,error}=await supa.rpc('create_club',{p_name:WZ.name.trim(),p_slug:WZ.slug});
  if(error){
    WZ.busy=false;if(btn)btn.disabled=false;wzProgress('');
    if(/taken/i.test(error.message)){WZ.slugState='taken';WZ.step=1;wzRender();wzErr('That web address was just taken. Pick another.');return;}
    if(/confirm/i.test(error.message)){wzErr('Please confirm your email first: open the link we emailed you, then come back.');return;}
    wzErr(error.message);return;
  }
  // The new club's own connection: the database uses x-club-id to know which club to change.
  const cs=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{global:{headers:{'x-club-id':id}}});
  const patch={theme:{primary:WZ.primary,accent:WZ.accent}};
  let failed=[];
  for(const kind of ['crest','banner']){
    if(!WZ[kind])continue;
    wzProgress('Uploading your '+kind+'…');
    const f=WZ[kind].file,ext=((f.name.split('.').pop()||'png').toLowerCase().replace(/[^a-z0-9]/g,''))||'png';
    const path='clubs/'+id+'/branding/'+kind+'-'+Date.now()+'.'+ext;
    const up=await cs.storage.from('snaps').upload(path,f,{cacheControl:'3600',upsert:false,contentType:f.type||undefined});
    if(up.error){console.warn(up.error);failed.push(kind);continue;}
    patch[kind+'_url']=cs.storage.from('snaps').getPublicUrl(path).data.publicUrl;
  }
  wzProgress('Adding your colours…');
  const u=await cs.rpc('update_club_profile',{p:patch});
  if(u.error){console.warn(u.error);failed.push('colours');}
  clearSetup();rememberClub(WZ.slug);
  try{if(failed.length)sessionStorage.setItem('cs_setup_failed',failed.join(','));}catch(e){}
  wzProgress('Done! Opening your club…');
  location.href=withParam(clubUrl(WZ.slug),'welcome','1');
}

// ---- First visit to a brand-new club --------------------------------------------
function showNewClubWelcome(){
  const u=new URL(location.href);u.searchParams.delete('welcome');history.replaceState(null,'',u.toString());
  if(!canManage())return;
  let failed='';try{failed=sessionStorage.getItem('cs_setup_failed')||'';sessionStorage.removeItem('cs_setup_failed');}catch(e){}
  const url=clubUrl(CLUB.slug);
  const el=document.createElement('div');el.className='lp-welcome';el.id='lp-welcome';
  el.innerHTML=`<button class="lp-x" onclick="this.parentNode.remove()" aria-label="Close">×</button>
    <h3>🎉 ${hEsc(clubName())} is live!</h3>
    <p>Your club’s address: <b>${hEsc(url)}</b> <button class="lp-btn sm ghost" data-url="${hEsc(url)}" onclick="lpCopy(this)">Copy</button></p>
    ${failed?`<p class="lp-warn">We couldn’t save your ${hEsc(failed.replace(/,/g,' and '))}. Add ${failed.includes(',')?'them':'it'} again on Team & club.</p>`:''}
    <ol><li>Add your players</li><li>Invite coaches and admins to help</li><li>Share the link in your team chat</li></ol>
    <div class="lp-cta-row"><button class="lp-btn" onclick="document.getElementById('lp-welcome').remove();enterApp('roster')">Add players</button>
    <button class="lp-btn ghost" onclick="document.getElementById('lp-welcome').remove();enterApp('team')">Invite my team</button></div>`;
  document.body.appendChild(el);
}

function lpCopy(b){try{navigator.clipboard.writeText(b.dataset.url);b.textContent='Copied';}catch(e){}}

// The in-club "Get your own club site" link points at the product page.
document.addEventListener('DOMContentLoaded',()=>{const a=document.getElementById('made-with');if(a)a.href=productUrl('home');});
