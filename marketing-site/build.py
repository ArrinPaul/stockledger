import io
# Links have no .html: vercel.json turns on cleanUrls. Preview locally with: npx serve marketing-site
NAV=[("/","Home"),("features","Features"),("about","About"),("contact","Contact")]
import json as _json
LEGAL=_json.load(open(__import__("os").path.join(__import__("os").path.dirname(__file__),"..","frontend","src","legal","documents.json"),encoding="utf8"))
import os
# Where the site lives, e.g. https://www.example.com. Search engines need full addresses: without MARKETING_URL no
# canonical address and no sitemap are written.
SITE=os.environ.get("MARKETING_URL","").rstrip("/")
PAGES=[]
LEGAL_NAV=[(d["slug"],d["short"]) for d in LEGAL["documents"]]
def page(fname,title,body,desc):
    slug="" if fname=="index.html" else fname[:-5]
    listed=fname!="404.html"
    if listed: PAGES.append(slug)
    canonical=f'<link rel="canonical" href="{SITE}/{slug}"><meta property="og:url" content="{SITE}/{slug}"><meta property="og:image" content="{SITE}/img/hero.jpg">' if SITE and listed else ""
    robots="" if listed else '<meta name="robots" content="noindex">'
    nav="".join(f'<a href="{h}"{" aria-current=\"page\"" if h==("/" if fname=="index.html" else fname[:-5]) else ""}>{t}</a>' for h,t in NAV)
    html=f'''<!doctype html>
<html lang="en"><head><meta charset="utf-8"><script>try{{var t=localStorage.getItem('sl_theme')||(matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');document.documentElement.dataset.theme=t}}catch(e){{}}</script><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><meta name="description" content="{desc}"><meta property="og:type" content="website"><meta property="og:site_name" content="Stockwell"><meta property="og:title" content="{title}"><meta property="og:description" content="{desc}">{canonical}{robots}<link rel="icon" href="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2032%2032'%3E%3Crect%20width='32'%20height='32'%20rx='7'%20fill='%231d1a14'/%3E%3Cpath%20d='M23.2%208.6H9.6v6.8h12.8v6.8H8.8'%20fill='none'%20stroke='%23f2b84b'%20stroke-width='3.6'%20stroke-linecap='square'%20stroke-linejoin='miter'/%3E%3C/svg%3E"><link rel="stylesheet" href="/site.css"></head>
<body>
<a class="skip" href="#main">Skip to content</a>
<div class="topbar"><div class="wrap"><header class="nav"><a class="brand" href="/"><svg class="mark" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true"><path d="M18 5.5H6.5v6.5h11v6.5H6"/></svg><span>Stockwell</span></a><nav aria-label="Main">{nav}<button class="theme-toggle" type="button" aria-label="Toggle dark mode" title="Toggle dark mode">◐</button></nav></header></div></div>
<main id="main">{body}</main>
<footer><div class="wrap"><span>Stockwell · inventory and warehouse software for small operators</span>
<span>{"".join(f'<a href="{h}">{t}</a>' for h,t in NAV)}</span>
<span class="legal">{"".join(f'<a href="{h}" data-policy>{t}</a>' for h,t in LEGAL_NAV)}</span>
<span class="fine">No tracking cookies. This site stores only your light or dark choice.</span></div></footer>
<script src="/site.js"></script></body></html>'''
    io.open(fname,"w",encoding="utf8").write(html)

# ---------- HOME ----------
home='''
<div class="wrap"><section class="hero">
 <div><span class="eyebrow">Inventory software for small warehouses</span>
 <h1>Know what is on every shelf, before you promise it.</h1>
 <p class="lead">Stockwell is for small operators with one or a few stockrooms. Every unit in, out or moved is written down once, and nothing leaves a bay that cannot hold it.</p>
 <div class="actions"><a class="btn" href="contact">Request early access</a><a class="link" href="features">See what it does</a></div>
 <p class="facts">English and Hindi · eleven ready setups · counts on a phone</p></div>
 <div class="hero-visual"><div class="sheet hero-sheet"><h4>Bay B · today</h4>
  <div class="row"><span>Receive · pallet 114</span><b>+240</b></div>
  <div class="row"><span>Pick · order SO-2031</span><b class="neg">−60</b></div>
  <div class="row"><span>Count adjust · approved</span><b class="neg">−3</b></div>
  <div class="row"><span>On hand</span><b>177</b></div></div>
  <div class="frame"><div class="dots" aria-hidden="true"><i></i><i></i><i></i></div><img src="img/hero.jpg" width="1180" height="760" alt="The Stockwell dashboard with warehouse capacity, item status and stock charts"></div></div>
</section></div>

<div class="wrap"><section class="show"><span class="eyebrow">The real app</span><h2>Set it up like your own.</h2>
 <p class="lead">Pick a ready setup for your kind of stockroom, switch off what you do not use, add your logo and colour, and arrange the dashboard by dragging. No code.</p>
 <div class="tabs" role="tablist" aria-label="Product tour"><button role="tab" id="tab-dashboard" aria-controls="pan-dashboard" aria-selected="true" tabindex="0" type="button">Dashboard</button><button role="tab" id="tab-customize" aria-controls="pan-customize" aria-selected="false" tabindex="-1" type="button">Make it yours</button><button role="tab" id="tab-templates" aria-controls="pan-templates" aria-selected="false" tabindex="-1" type="button">Ready setups</button><button role="tab" id="tab-branding" aria-controls="pan-branding" aria-selected="false" tabindex="-1" type="button">Your brand</button></div>
 <div class="stage"><figure role="tabpanel" id="pan-dashboard" aria-labelledby="tab-dashboard" class="pan"><img src="img/dashboard.jpg" width="1360" height="820" alt="The Stockwell dashboard with warehouse capacity, item status and stock charts"><figcaption>One screen for every shelf: capacity, what is on hand, what is running low.</figcaption></figure><figure role="tabpanel" id="pan-customize" aria-labelledby="tab-customize" class="pan" hidden><img src="img/customize.jpg" width="1360" height="820" loading="lazy" alt="Dashboard in edit mode with the add-widget panel open and a widget colour chosen"><figcaption>Drag widgets, add from fourteen, give one a colour, undo any step.</figcaption></figure><figure role="tabpanel" id="pan-templates" aria-labelledby="tab-templates" class="pan" hidden><img src="img/templates.jpg" width="1360" height="820" loading="lazy" alt="The Templates screen with eleven ready setups for different kinds of stockroom"><figcaption>Eleven ready setups, from a general warehouse to a pharmacy. Preview what each changes, apply it, undo it.</figcaption></figure><figure role="tabpanel" id="pan-branding" aria-labelledby="tab-branding" class="pan" hidden><img src="img/branding.jpg" width="1360" height="820" loading="lazy" alt="The Branding screen with a logo slot, ready colours and a default theme"><figcaption>Your logo and colour on buttons and highlights, light or dark.</figcaption></figure></div>
</section></div>

<section class="band"><div class="wrap"><div class="split">
 <div><span class="eyebrow">The idea</span><h2>Written down once.</h2>
 <p class="lead">A spreadsheet lets anyone overwrite last week. A ledger does not. Stockwell keeps stock as a list of movements, so the number on screen can always be explained.</p></div>
 <ol class="notes">
  <li><strong>Every movement is a line.</strong>Received, picked, moved or adjusted, with who did it and when.</li>
  <li><strong>Mistakes are corrected, not erased.</strong>A fix is a new line beside the old one, so the history stays honest.</li>
  <li><strong>On hand is just the sum.</strong>No hidden total to drift away from reality.</li>
 </ol></div></div></section>

<div class="wrap"><section>
 <span class="eyebrow">Three things it will not let you do</span>
 <h2>Say no early, while it is still cheap.</h2>
 <div class="split" style="margin-top:46px"><div><h3>Overbook a bay.</h3><p>Capacity is checked when stock is allocated. If the bay cannot take it, the allocation is refused with the reason, before a pallet is on the forklift.</p></div>
 <div class="sheet"><h4>Allocate 60 units to Bay B</h4>
  <div class="meter full" aria-label="Bay B is 100% full"><i style="width:100%"></i></div>
  <div class="cap"><span>240 of 240 used</span><span>0 free</span></div>
  <div class="row" style="margin-top:12px"><span class="neg"><b>Refused</b> · Bay B has 0 units free</span></div></div></div>

 <div class="split flip" style="margin-top:70px"><div><h3>Ship a lot that was recalled.</h3><p>Lots and serial numbers are tracked from receipt to shipment. Search one lot and see every bay it sits in and every open order that includes it.</p></div>
 <div class="sheet"><h4>Trace · Lot 8841 · Recalled</h4>
  <div class="row"><span>Bay B · bin B-02</span><b>120</b></div>
  <div class="row"><span>Bay C · bin C-07</span><b>48</b></div>
  <div class="row"><span>Cold room</span><b>12</b></div>
  <div class="row"><span>Open orders</span><b class="neg">2</b></div></div></div>

 <div class="split" style="margin-top:70px"><div><h3>Fix a count without a second pair of eyes.</h3><p>A cycle count produces a proposed adjustment. A manager reviews it before stock changes, and the approval is recorded in the audit log.</p></div>
 <div class="sheet"><h4>Cycle count · Bin C-07</h4>
  <div class="row"><span>Expected</span><b>51</b></div>
  <div class="row"><span>Counted</span><b>48</b></div>
  <div class="row"><span>Variance</span><b class="neg">−3</b></div>
  <div class="row"><span>Status</span><b>Waiting for a manager</b></div></div></div>
</section></div>

<div class="wrap"><section style="padding-top:20px">
 <span class="eyebrow">Who it is for</span><h2>Built for stockrooms that outgrew the spreadsheet.</h2>
 <div class="who" style="margin-top:34px">
  <div><h3>One-warehouse distributors</h3><p>Receive, store, pick and ship with reservations, pick lists and purchase orders in one place.</p></div>
  <div><h3>Food and cold storage</h3><p>Expiry dates, first-expired-first-out valuation and lot recall for goods that cannot sit forever.</p></div>
  <div><h3>Parts and light production</h3><p>Bills of materials and work orders turn components into finished stock, and show how many units you can still make.</p></div>
  <div><h3>Teams that work in two languages</h3><p>The whole app is available in English and Hindi, and each person picks their own.</p></div>
 </div>
</section></div>

<div class="wrap"><section class="day"><span class="eyebrow">A day in the stockroom</span><h2>Four moments, one set of numbers.</h2>
<ol class="daylist">
<li class="rv"><b>08:10</b><h3>A pallet arrives</h3><p>Receive it against the purchase order. The bay it goes to is checked for room first.</p></li>
<li class="rv"><b>10:30</b><h3>An order is reserved</h3><p>Stock is set aside, so two orders cannot claim the same units.</p></li>
<li class="rv"><b>14:00</b><h3>Someone counts a bin</h3><p>The variance is shown. A manager approves it, and the fix lands as a new line.</p></li>
<li class="rv"><b>17:45</b><h3>The day closes</h3><p>Every change has a name and a time. Ask the audit log, not the room.</p></li>
</ol></section></div>
<section class="band cta-band"><div class="wrap"><span class="eyebrow">Early access</span><h2>Tell us about your stockroom.</h2>
<p class="lead" style="margin-bottom:30px">A few lines about what you store and how you track it now is enough to start.</p>
<a class="btn" href="contact">Request early access</a></div></section>
'''
page("index.html","Stockwell — inventory software for small warehouses",home,"Stockwell keeps stock as a ledger of movements and refuses allocations a bay cannot hold. For small warehouse operators.")

# ---------- FEATURES ----------
def feat(n,title,text,items,sheet):
    li="".join(f"<li>{i}</li>" for i in items)
    cls = "feat alt" if int(n) % 2 == 0 else "feat"
    return f'<div class="{cls}"><div class="no">{n}</div><div><h3>{title}</h3><p>{text}</p><ul>{li}</ul></div>{sheet}</div>'
features='''
<div class="wrap"><div class="pagehead"><span class="eyebrow">Features</span>
<h1>What is in the ledger.</h1>
<p class="lead">Six working areas, one set of numbers. Each one writes to the same stock ledger, so they never disagree.</p></div>
'''+feat("01","A capacity gate on every bay","Warehouses and storage bins have a capacity. Allocating stock checks it first and refuses what does not fit.",["Warehouse and bin capacity, with zones","Allocations that fail say why","A heatmap of how full each facility is"],
'<div class="sheet"><h4>Capacity</h4><div class="row"><span>Bay A</span><b>62%</b></div><div class="row"><span>Bay B</span><b class="neg">100%</b></div><div class="row"><span>Cold room</span><b>38%</b></div></div>')+\
feat("02","A ledger of every movement","Receipts, picks, transfers and adjustments are recorded as movements with a user and a time.",["On-hand stock is derived from the movements","Corrections are new lines, not edits","Every change also lands in an audit log you can export"],
'<div class="sheet"><h4>Movements</h4><div class="row"><span>Receive</span><b>+240</b></div><div class="row"><span>Pick</span><b class="neg">−60</b></div><div class="row"><span>Adjust</span><b class="neg">−3</b></div></div>')+\
feat("03","Lots, serials and recall","Give stock a lot number, expiry and serial numbers, then put a lot on QA hold or recall it.",["Trace a lot or serial to bins and open orders","Expiry-aware picking and valuation","Lot status: active, QA hold, recalled, expired"],
'<div class="sheet"><h4>Lot 8841</h4><div class="row"><span>Status</span><b class="neg">Recalled</b></div><div class="row"><span>Bins</span><b>3</b></div><div class="row"><span>Open orders</span><b>2</b></div></div>')+\
feat("04","Orders, in and out","Sales orders move from draft to reserved, picked and shipped, with a pick list. Purchase orders receive stock, including partial deliveries.",["Reservations stop two orders claiming the same units","Reorder suggestions when stock falls below a minimum","Supplier price history"],
'<div class="sheet"><h4>SO-2031</h4><div class="row"><span>Draft</span><b>✓</b></div><div class="row"><span>Reserved</span><b>✓</b></div><div class="row"><span>Picked</span><b>✓</b></div><div class="row"><span>Shipped</span><b>—</b></div></div>')+\
feat("05","Counts and light production","Cycle counts propose adjustments that a manager approves. Work orders use a bill of materials to turn components into finished goods.",["Variance shown before anything changes","See how many units the components allow","Production output is booked back into stock"],
'<div class="sheet"><h4>Work order WO-014</h4><div class="row"><span>Target</span><b>20</b></div><div class="row"><span>Components allow</span><b>12</b></div><div class="row"><span>Status</span><b>Blocked</b></div></div>')+\
feat("06","Teams, roles and separate workspaces","Invite people by email and give them a role. Each organization sees only its own data.",["Admin, Manager and Operator roles","Per-warehouse permissions","Invitations people accept themselves"],
'<div class="sheet"><h4>Team</h4><div class="row"><span>Admin</span><b>2</b></div><div class="row"><span>Manager</span><b>3</b></div><div class="row"><span>Operator</span><b>9</b></div></div>')+'''
<section><span class="eyebrow">Also in the box</span><h2>The smaller things that save an afternoon.</h2>
<div class="also" style="margin-top:30px">
 <div><b>Custom fields</b><span>Add your own fields to items, lots, orders and suppliers.</span></div>
 <div><b>Industry presets</b><span>Rename things to match your trade.</span></div>
 <div><b>Import and export</b><span>CSV in, CSV and Excel out.</span></div>
 <div><b>Valuation</b><span>First in first out, first expired first out, or weighted average.</span></div>
 <div><b>English and Hindi</b><span>Each person chooses their language.</span></div>
 <div><b>API keys and webhooks</b><span>Connect other tools when you need to.</span></div>
 <div><b>Forecasts, plainly</b><span>Simple statistics with the rules written down. No machine learning claims.</span></div>
 <div><b>Audit log</b><span>Who changed what, and when.</span></div>
</div></section></div>
<section class="band cta-band"><div class="wrap"><h2>See it with your own stock.</h2><a class="btn" href="contact">Request early access</a></div></section>
'''
page("features.html","Features — Stockwell",features,"Capacity checks, a movement ledger, lots and recall, orders, counts, work orders and team roles.")

# ---------- ABOUT ----------
about='''
<div class="wrap"><div class="pagehead"><span class="eyebrow">About</span>
<h1>Small stockrooms deserve real controls.</h1></div>
<section class="about-top" style="padding-top:30px"><p class="quote">Most inventory software is built for companies with a department to run it. Most small operators get a spreadsheet. Stockwell is the middle: the discipline of a ledger, without the setup project.</p>
<div class="sheet tilt"><h4>How a mistake is fixed</h4>
 <div class="row"><span>Receive · Pallet 114</span><b>+420</b></div>
 <div class="row"><span>Correction · typo, meant 240</span><b class="neg">−180</b></div>
 <div class="row"><span>On hand</span><b>240</b></div>
 <p class="note">The wrong line stays. The fix sits next to it, with a reason.</p></div></section>
<section class="principles" style="padding-top:30px"><span class="eyebrow">What we hold to</span>
<ol class="notes">
 <li><strong>Say no early.</strong>A refused allocation at the desk is cheaper than an overfull bay at the dock.</li>
 <li><strong>Write it down once.</strong>History is added to, never rewritten. Anyone can ask why a number is what it is.</li>
 <li><strong>Plain words.</strong>Your trade has its own names for things, so the app lets you use them, in English or Hindi.</li>
 <li><strong>Honest numbers.</strong>The forecasts are simple statistics and we say so, with the rules written down. They are a prompt to look, not an oracle.</li>
 <li><strong>Your workspace is yours.</strong>Each organization is isolated from every other, and people only join by accepting an invitation.</li>
</ol></section></div>
<section class="band cta-band"><div class="wrap"><h2>Run a stockroom? Tell us how you do it today.</h2><a class="btn" href="contact">Talk to us</a></div></section>
'''
page("about.html","About — Stockwell",about,"Why Stockwell exists and the principles behind it.")

# ---------- CONTACT ----------
contact='''
<div class="wrap"><div class="pagehead"><span class="eyebrow">Early access</span><h1>Tell us about your stockroom.</h1>
<p class="lead">A few lines is plenty. We would like to know what you store and what goes wrong with it now.</p></div>
<div class="contact">
<form id="contact-form" method="post" novalidate>
 <label for="name">Your name</label><input id="name" name="name" autocomplete="name" required maxlength="100" pattern=".*\\S.*" title="Please enter your name">
 <label for="email">Email</label><input id="email" name="email" type="email" autocomplete="email" required maxlength="200">
 <label for="kind">What do you store?</label>
 <select id="kind" name="kind"><option>General goods</option><option>Food or cold storage</option><option>Parts and components</option><option>Something else</option></select>
 <label for="msg">How do you track it today?</label><textarea id="msg" name="message" required minlength="10" maxlength="4000"></textarea>
 <div class="hp" aria-hidden="true"><label for="website">Leave this empty</label><input id="website" name="website" tabindex="-1" autocomplete="off"></div>
 <p class="fine">We use what you send only to reply to you. See the <a href="privacy-policy" data-policy>Privacy Policy</a>.</p>
 <button class="btn" type="submit">Send request</button>
 <p class="form-status" id="form-status" role="status" aria-live="polite"></p>
</form>
<script>
(function(){
 var f=document.getElementById('contact-form'),st=document.getElementById('form-status'),url="__CONTACT_ENDPOINT__";
 f.addEventListener('submit',function(e){
  e.preventDefault();
  var m=f.message;m.setCustomValidity(m.value.trim().length<10?'Please tell us a little more':'');
  if(!f.checkValidity()){f.reportValidity();return}
  if(!url){st.className='form-status err';st.textContent='The form is not connected yet. Please try again later.';return}
  var b=f.querySelector('button');b.disabled=true;st.className='form-status';st.textContent='Sending…';
  var d={};new FormData(f).forEach(function(v,k){d[k]=v});
  var ac=new AbortController(),to=setTimeout(function(){ac.abort()},10000);
  fetch(url,{method:'POST',signal:ac.signal,headers:{'Content-Type':'application/json'},body:JSON.stringify(d)})
   .then(function(r){return r.json().catch(function(){return {}}).then(function(j){return {ok:r.ok,j:j}})})
   .then(function(x){
     if(x.ok){f.reset();st.className='form-status ok';st.textContent='Thank you. We will reply by email soon.'}
     else{st.className='form-status err';st.textContent=x.j.error||'Something went wrong. Please try again.'}
   })
   .catch(function(){st.className='form-status err';st.textContent='Could not reach the server. Please try again.'})
   .then(function(){clearTimeout(to);b.disabled=false});
 });
})();
</script>
<div><span class="eyebrow">What happens next</span>
<ol class="steps">
 <li><b>01</b>You tell us about your stockroom.</li>
 <li><b>02</b>We reply by email with questions about your setup.</li>
 <li><b>03</b>We set up a workspace with you and import what you have.</li>
</ol>
<div class="sheet small" style="margin-top:36px"><h4>Useful to mention</h4>
<ul class="ask"><li>What you store, and roughly how many items</li><li>How many bays, shelves or rooms</li><li>How you count and track stock today</li><li>What goes wrong most often</li></ul></div></div></div></div>
<div class="wrap"><section class="faq"><span class="eyebrow">Questions people ask</span><h2>Short answers.</h2>
<details><summary>Do I need to install anything?</summary><p>No. Stockwell is a web app. Open it in a browser on a desk computer, a tablet or a phone.</p></details>
<details><summary>Can I bring my existing spreadsheet?</summary><p>Yes. You can import items from CSV or Excel, and export them again whenever you want.</p></details>
<details><summary>Who can see my stock?</summary><p>Only the people in your organization. Each organization is kept apart from every other, and people join by accepting an invitation.</p></details>
<details><summary>Does it work in Hindi?</summary><p>Yes. The app is available in English and Hindi, and each person picks their own language.</p></details>
<details><summary>What does it cost?</summary><p>Pricing is not set yet. We will talk about it with you during early access.</p></details>
</section></div>
'''
# The form posts to the Convex HTTP route /contact. The endpoint is derived from the
# app's VITE_CONVEX_URL (.convex.cloud -> .convex.site) or CONTACT_ENDPOINT; empty means "not connected".
import os, re
def _endpoint():
    if os.environ.get("CONTACT_ENDPOINT"): return os.environ["CONTACT_ENDPOINT"]
    try:
        env=open(os.path.join(os.path.dirname(__file__),"..","frontend",".env.local"),encoding="utf8").read()
        m=re.search(r"^VITE_CONVEX_URL=(\S+)",env,re.M)
        if m and m.group(1).endswith(".convex.cloud"): return m.group(1)[:-len(".convex.cloud")]+".convex.site/contact"
    except OSError: pass
    return ""
contact=contact.replace("__CONTACT_ENDPOINT__",_endpoint())
page("contact.html","Contact — Stockwell",contact,"Request early access to Stockwell.")

# ---------- LEGAL (same text as the app's /privacy-policy etc., from frontend/src/legal/documents.json) ----------
import html as _h
def _t(x):
    x=_h.escape(re.sub(r"\{\{(\w+)\}\}",lambda m:LEGAL["entity"].get(m.group(1),"["+m.group(1)+"]"),x))
    return re.sub(r"(\[[^\]]+\])",r'<mark>\1</mark>',x)
for d in LEGAL["documents"]:
    out=['<div class="wrap legal-doc"><article>']
    out.append(f'<h1>{_h.escape(d["title"])}</h1><p class="lead">{_h.escape(d["summary"])}</p><p class="fine">Last updated {LEGAL["updated"]}</p>')
    if not LEGAL["reviewed"]: out.append('<p class="draft">Draft. This text has not yet been reviewed by a lawyer, and details in brackets still need to be filled in.</p>')
    for sec in d["sections"]:
        out.append(f'<h2>{_h.escape(sec["h"])}</h2>')
        if sec.get("table"):
            head,*rows=sec["table"]
            out.append('<div class="table"><table><thead><tr>'+"".join(f"<th>{_t(c)}</th>" for c in head)+"</tr></thead><tbody>"+"".join("<tr>"+"".join(f"<td>{_t(c)}</td>" for c in r)+"</tr>" for r in rows)+"</tbody></table></div>")
        for para in sec.get("p",[]): out.append(f"<p>{_t(para)}</p>")
        if sec.get("ul"): out.append("<ul>"+"".join(f"<li>{_t(li)}</li>" for li in sec["ul"])+"</ul>")
    out.append("</article></div>")
    page(d["slug"]+".html",f'{d["title"]} — Stockwell',"".join(out),d["summary"])

# ---------- UNKNOWN ADDRESS, ROBOTS, SITEMAP ----------
page("404.html","Page not found — Stockwell",'''
<div class="wrap"><div class="pagehead"><span class="eyebrow">404</span><h1>There is nothing at this address.</h1>
<p class="lead">Check the link, or start from the home page.</p><p><a class="btn" href="/">Go to the home page</a></p></div></div>
''',"This page does not exist.")
io.open("robots.txt","w",encoding="utf8").write("User-agent: *\nAllow: /\n"+(f"Sitemap: {SITE}/sitemap.xml\n" if SITE else ""))
if SITE:
    io.open("sitemap.xml","w",encoding="utf8").write('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+"".join(f"<url><loc>{SITE}/{p}</loc></url>\n" for p in PAGES)+"</urlset>\n")
