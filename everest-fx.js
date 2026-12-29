/* Everest FX: snow + stars canvas, card tilt, count-up altitude.
   Pure decoration: reads nothing, writes no data, respects reduced motion. */
(function(){
  'use strict';
  var reduced=window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* --- Snow / starfield --- */
  if(!reduced){
    var c=document.createElement('canvas');c.id='evSnow';c.setAttribute('aria-hidden','true');
    document.body.appendChild(c);
    var ctx=c.getContext('2d'),W,H,flakes=[],stars=[],run=true;
    function size(){W=c.width=innerWidth;H=c.height=innerHeight;
      flakes=Array.from({length:Math.min(110,W/9)},function(){return{x:Math.random()*W,y:Math.random()*H,r:.8+Math.random()*2.2,s:.25+Math.random()*.8,ph:Math.random()*6.28};});
      stars=Array.from({length:90},function(){return{x:Math.random()*W,y:Math.random()*H*.55,r:Math.random()*1.3+.3,ph:Math.random()*6.28};});
    }
    size();addEventListener('resize',size);
    document.addEventListener('visibilitychange',function(){run=!document.hidden;if(run)requestAnimationFrame(tick);});
    var t=0;
    function tick(){if(!run)return;t+=.016;ctx.clearRect(0,0,W,H);
      stars.forEach(function(s){ctx.globalAlpha=.25+.55*Math.abs(Math.sin(t+s.ph));ctx.fillStyle='#ffeec2';ctx.beginPath();ctx.arc(s.x,s.y,s.r,0,6.28);ctx.fill();});
      ctx.fillStyle='#fff';
      flakes.forEach(function(f){f.y+=f.s;f.x+=Math.sin(t+f.ph)*.35;if(f.y>H+4){f.y=-4;f.x=Math.random()*W;}
        ctx.globalAlpha=.35+.4*Math.sin(t*2+f.ph);ctx.beginPath();ctx.arc(f.x,f.y,f.r,0,6.28);ctx.fill();});
      ctx.globalAlpha=1;requestAnimationFrame(tick);}
    requestAnimationFrame(tick);
  }
  /* --- Card tilt + shine tracking (fine pointers only) --- */
  if(!reduced&&window.matchMedia('(hover:hover) and (pointer:fine)').matches){
    document.addEventListener('pointermove',function(e){
      var card=e.target.closest&&e.target.closest('.stat-card,.panel,.personal-metric,.personal-module,.insight-card,.bank-card,.mt-trail');
      document.querySelectorAll('.ev-tilt').forEach(function(el){if(el!==card){el.classList.remove('ev-tilt');el.style.transform='';}});
      if(!card)return;
      var r=card.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;
      card.classList.add('ev-tilt');
      card.style.setProperty('--mx',(x*100)+'%');card.style.setProperty('--my',(y*100)+'%');
      card.style.transform='perspective(900px) rotateX('+((.5-y)*4)+'deg) rotateY('+((x-.5)*5)+'deg) translateY(-3px)';
    },{passive:true});
  }
  /* --- Count-up the altitude when it changes --- */
  function countUp(el){
    var raw=(el.textContent||'').replace(/[^\d.\-]/g,''),target=parseFloat(raw);
    if(!isFinite(target)||target===0||reduced)return;
    el.dataset.evCounting='1';var neg=target<0,abs=Math.abs(target),start=performance.now(),dur=900;
    function frame(now){var p=Math.min(1,(now-start)/dur),ease=1-Math.pow(1-p,3);
      var v=Math.round(abs*ease);
      el.textContent=(neg?'−':'')+'₪'+v.toLocaleString('he-IL');
      if(p<1)requestAnimationFrame(frame);else{delete el.dataset.evCounting;seen.set(el,el.textContent);}}
    requestAnimationFrame(frame);
  }
  var seen=new WeakMap();
  function watch(){
    document.querySelectorAll('.personal-balance-value').forEach(function(el){
      if(el.dataset.evCounting||seen.get(el)===el.textContent)return;seen.set(el,el.textContent);countUp(el);});
  }
  new MutationObserver(function(){clearTimeout(watch._t);watch._t=setTimeout(watch,60);})
    .observe(document.body,{childList:true,subtree:true,characterData:true});
  setTimeout(watch,400);
})();
