(function(){
  var d=document,h=d.documentElement;
  h.classList.add('js');
  var tb=d.querySelector('.topbar');
  function onScroll(){tb&&tb.classList.toggle('scrolled',window.scrollY>8)}
  onScroll();window.addEventListener('scroll',onScroll,{passive:true});
  // Product screenshots follow the theme: img/x.jpg in light, img/x-dark.jpg in dark.
  var shots=[].slice.call(d.querySelectorAll('.frame img,.pan img'));
  function themeImages(){var dark=h.dataset.theme==='dark';shots.forEach(function(i){var l=i.dataset.light||(i.dataset.light=i.getAttribute('src'));i.src=dark?l.replace(/\.jpg$/,'-dark.jpg'):l})}
  themeImages();
  var t=d.querySelector('.theme-toggle');
  if(t)t.addEventListener('click',function(){
    var n=h.dataset.theme==='dark'?'light':'dark';h.dataset.theme=n;
    try{localStorage.setItem('sl_theme',n)}catch(e){}
    themeImages();
  });
  var tl=d.querySelector('.tabs');
  if(tl){
    var tabs=[].slice.call(tl.querySelectorAll('[role=tab]'));
    var pick=function(t,focus){tabs.forEach(function(x){var on=x===t;x.setAttribute('aria-selected',on);x.tabIndex=on?0:-1;var p=d.getElementById(x.getAttribute('aria-controls'));if(p)p.hidden=!on});if(focus)t.focus()};
    tabs.forEach(function(t,i){
      t.addEventListener('click',function(){pick(t,false)});
      t.addEventListener('mouseenter',function(){pick(t,false)});
      t.addEventListener('keydown',function(e){var k=e.key,n=k==='ArrowRight'?i+1:k==='ArrowLeft'?i-1:k==='Home'?0:k==='End'?tabs.length-1:-1;if(n<0)return;e.preventDefault();pick(tabs[(n+tabs.length)%tabs.length],true)});
    });
  }
  // Policies open as a pop-up over the page. Without scripts, or if loading fails, the link opens the policy's own page.
  d.addEventListener('click',function(e){
    var a=e.target.closest&&e.target.closest('a[data-policy]');
    if(!a||!window.HTMLDialogElement||e.ctrlKey||e.metaKey||e.shiftKey)return;
    e.preventDefault();
    fetch(a.href).then(function(r){if(!r.ok)throw new Error(r.status);return r.text()}).then(function(t){
      var doc=new DOMParser().parseFromString(t,'text/html').querySelector('.legal-doc article');
      if(!doc)throw new Error('no policy');
      var box=d.createElement('dialog'),x=d.createElement('button'),h1=doc.querySelector('h1');
      box.className='policy legal-doc';h1.id='policy-title';box.setAttribute('aria-labelledby','policy-title');
      x.type='button';x.className='policy-close';x.setAttribute('aria-label','Close');x.textContent='×';
      x.addEventListener('click',function(){box.close()});
      box.addEventListener('click',function(ev){if(ev.target===box)box.close()});
      box.addEventListener('close',function(){box.remove();d.body.style.overflow='';a.focus()});
      box.append(x,d.importNode(doc,true));d.body.append(box);d.body.style.overflow='hidden';box.showModal();
    }).catch(function(){location.href=a.href});
  });
  var els=d.querySelectorAll('.rv,.feat,.split>*,.who>div,.also>div');
  if(!('IntersectionObserver' in window)){els.forEach(function(e){e.classList.add('in')});return;}
  var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.12,rootMargin:'0px 0px -40px 0px'});
  els.forEach(function(e,i){e.style.transitionDelay=(i%4)*60+'ms';io.observe(e)});
})();
