(function(){
'use strict';
var Q=260,M=520,W=640,TAU=Math.PI*2;
var $=function(id){return document.getElementById(id)};
function cv(w,h){var c=document.createElement('canvas');c.width=w;c.height=h;return c}
function clamp(v,a,b){return v<a?a:v>b?b:v}
function lerp(a,b,t){return a+(b-a)*t}
function easeIO(t){return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2}
function easeBack(t){var c=1.4;return 1+(c+1)*Math.pow(t-1,3)+c*Math.pow(t-1,2)}
function rng(seed){return function(){seed|=0;seed=seed+0x6D2B79F5|0;var t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
var reduce=window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- paper ---------- */
var tex=(function(){
  var c=cv(M,M),x=c.getContext('2d');x.fillStyle='#f5f2ea';x.fillRect(0,0,M,M);
  var id=x.getImageData(0,0,M,M),d=id.data,i,n;
  for(i=0;i<d.length;i+=4){n=(Math.random()-.5)*13;d[i]+=n;d[i+1]+=n;d[i+2]+=n*1.15}
  x.putImageData(id,0,0);
  x.globalAlpha=.07;x.strokeStyle='#8a7f6a';x.lineWidth=1;
  for(i=0;i<300;i++){var px=Math.random()*M,py=Math.random()*M,a=Math.random()*TAU,l=6+Math.random()*20;
    x.beginPath();x.moveTo(px,py);x.quadraticCurveTo(px+Math.cos(a)*l/2+Math.random()*5,py+Math.sin(a)*l/2+Math.random()*5,px+Math.cos(a)*l,py+Math.sin(a)*l);x.stroke()}
  return c})();
var mask=cv(M,M),mx=mask.getContext('2d');
var pc=cv(M,M),pcx=pc.getContext('2d');
var topC=cv(2*M,M),fullC=cv(2*M,2*M);
var undo=[],area=1;

function resetMask(){mx.globalCompositeOperation='source-over';mx.clearRect(0,0,M,M);mx.fillStyle='#fff';mx.fillRect(0,0,M,M);undo=[];area=1;renderPiece();$('bUndo').disabled=true}
function renderPiece(){
  var x=pcx,g;x.globalCompositeOperation='source-over';x.clearRect(0,0,M,M);x.drawImage(tex,0,0);
  g=x.createLinearGradient(0,0,M,M);g.addColorStop(0,'rgba(255,255,255,.20)');g.addColorStop(1,'rgba(40,45,80,.10)');x.fillStyle=g;x.fillRect(0,0,M,M);
  g=x.createLinearGradient(M-80,0,M,0);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(.78,'rgba(70,60,40,.10)');g.addColorStop(.95,'rgba(255,255,255,.45)');g.addColorStop(1,'rgba(120,110,90,.25)');x.fillStyle=g;x.fillRect(0,0,M,M);
  g=x.createLinearGradient(0,M-80,0,M);g.addColorStop(0,'rgba(0,0,0,0)');g.addColorStop(.78,'rgba(70,60,40,.10)');g.addColorStop(.95,'rgba(255,255,255,.45)');g.addColorStop(1,'rgba(120,110,90,.25)');x.fillStyle=g;x.fillRect(0,0,M,M);
  x.globalCompositeOperation='destination-in';x.drawImage(mask,0,0);x.globalCompositeOperation='source-over';
}
/* keep only the biggest piece: anything snipped loose falls away */
function keepLargest(m,mctx){
  var n=130,c=cv(n,n),x=c.getContext('2d',{willReadFrequently:true});x.drawImage(m,0,0,n,n);
  var d=x.getImageData(0,0,n,n).data,lab=new Int32Array(n*n),st=[],cur=0,best=0,bestSize=0,i,p,size,px,py;
  function t(q){if(!lab[q]&&d[q*4+3]>=128){lab[q]=cur;st.push(q)}}
  for(i=0;i<n*n;i++){
    if(lab[i]||d[i*4+3]<128)continue;
    cur++;size=0;lab[i]=cur;st.push(i);
    while(st.length){p=st.pop();size++;px=p%n;py=(p/n)|0;if(px>0)t(p-1);if(px<n-1)t(p+1);if(py>0)t(p-n);if(py<n-1)t(p+n)}
    if(size>bestSize){bestSize=size;best=cur}
  }
  var a=bestSize/(n*n);
  if(cur>1){
    var r=cv(n,n),rx=r.getContext('2d'),id=rx.createImageData(n,n);
    for(i=0;i<n*n;i++)if(lab[i]&&lab[i]!==best)id.data[i*4+3]=255;
    rx.putImageData(id,0,0);
    mctx.save();mctx.globalCompositeOperation='destination-out';mctx.imageSmoothingEnabled=false;
    [[0,0],[3,0],[-3,0],[0,3],[0,-3]].forEach(function(o){mctx.drawImage(r,o[0],o[1],M,M)});
    mctx.restore();
  }
  return a;
}
function cutPoly(mctx,pts){
  mctx.save();mctx.globalCompositeOperation='destination-out';mctx.beginPath();
  mctx.moveTo(pts[0][0],pts[0][1]);for(var i=1;i<pts.length;i++)mctx.lineTo(pts[i][0],pts[i][1]);
  mctx.closePath();mctx.fillStyle='#000';mctx.fill();mctx.lineWidth=2;mctx.lineJoin='round';mctx.stroke();mctx.restore();
}
/* unfold a quarter (centre at its bottom-right corner) into a whole sheet */
function unfoldInto(dst,src,size){
  var x=dst.getContext('2d');x.clearRect(0,0,dst.width,dst.height);
  [[1,1],[-1,1],[1,-1],[-1,-1]].forEach(function(s){x.save();x.translate(size,size);x.scale(s[0],s[1]);x.drawImage(src,-size,-size,size,size);x.restore()});
}
function spriteFrom(m){var s=cv(192,192);unfoldInto(s,m,96);return s}

/* ---------- falling snow ---------- */
var snow=$('snow'),sx=snow?snow.getContext('2d'):null,flakes=[],sprites=[],SW=0,SH=0,sdpr=1;
function sizeSnow(){if(!snow)return;sdpr=Math.min(2,window.devicePixelRatio||1);var box=snow.getBoundingClientRect();SW=box.width||window.innerWidth;SH=box.height||window.innerHeight;snow.width=Math.max(1,SW*sdpr);snow.height=Math.max(1,SH*sdpr)}
window.addEventListener('resize',sizeSnow);sizeSnow();
function addFlake(img,o){
  o=o||{};var depth=Math.random();
  flakes.push({img:img,x:o.x!=null?o.x:Math.random()*SW,y:o.y!=null?o.y:-Math.random()*SH*1.1-40,
    size:o.size||20+depth*44,vy:(o.size?26:12+depth*26),ph:Math.random()*TAU,sw:8+Math.random()*26,
    rot:o.rot||Math.random()*TAU,vr:(Math.random()-.5)*.7,fl:.5+Math.random()*1.1,a:o.a||.22+depth*.5,glow:o.glow||0});
  var sky=window.innerWidth<760?20:40;
  while(flakes.length>sky)flakes.shift();
}
function seedSprites(){
  for(var s=1;s<=10;s++){
    var r=rng(s*7919),m=cv(M,M),c=m.getContext('2d');c.fillStyle='#fff';c.fillRect(0,0,M,M);
    var cuts=5+Math.floor(r()*4),i;
    cutPoly(c,[[0,0],[M*(.25+r()*.4),0],[0,M*(.25+r()*.4)]]);
    for(i=0;i<cuts;i++){
      var e=Math.floor(r()*4),p=M*(.12+r()*.76),w=M*(.05+r()*.09),dp=M*(.14+r()*.3),k=(r()-.5)*M*.2,pts;
      if(e===0)pts=[[p-w,0],[p+w,0],[p+k,dp]];
      else if(e===1)pts=[[0,p-w],[0,p+w],[dp,p+k]];
      else if(e===2)pts=[[p-w,M],[p+w,M],[p+k,M-dp]];
      else pts=[[M,p-w],[M,p+w],[M-dp,p+k]];
      cutPoly(c,pts);
    }
    if(r()>.5)cutPoly(c,[[M,M],[M-M*.12,M],[M,M-M*.12]]);
    keepLargest(m,c);sprites.push(spriteFrom(m));
  }
  var count=window.innerWidth<760?8:16;
  for(var j=0;j<count;j++)addFlake(sprites[j%sprites.length]);
}
var seen={};
function snowApi(){
  if(window.__SNOW_API)return window.__SNOW_API;
  var q=new URLSearchParams(location.search).get('api');
  if(q)return q;
  if(location.protocol==='file:'||location.hostname==='localhost'||location.hostname==='127.0.0.1')return 'http://localhost:3010/api/store/the-game-lodge/snowflakes';
  return '/api/store/the-game-lodge/snowflakes';
}
function makerId(){
  if(window.__SNOW_MAKER)return window.__SNOW_MAKER;
  try{var id=localStorage.getItem('lodge-snow-maker');if(!id){id=Math.random().toString(36).slice(2)+Date.now().toString(36);localStorage.setItem('lodge-snow-maker',id)}return id}catch(e){return 'guest'}
}
function showShared(url){
  if(!url||seen[url])return;
  seen[url]=1;
  var im=new Image();
  im.onload=function(){addFlake(im)};
  im.src=url;
}
function loadShared(){
  fetch(snowApi()).then(function(r){return r.json()}).then(function(body){
    var list=body.flakes||[];
    var cap=window.innerWidth<760?20:40;
    if(list.length>cap)list=list.slice(list.length-cap);
    list.forEach(function(flake){showShared(flake.image)});
  }).catch(function(){});
}
function saveMine(sprite){
  var url=sprite.toDataURL('image/png');
  seen[url]=1;
  fetch(snowApi(),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({image:url,maker:makerId()})}).then(function(r){
    if(r.status===429)say("You've cut enough snowflakes for today.");
    else if(!r.ok)say('Your snowflake is falling here, but the Lodge did not keep it yet.');
  }).catch(function(){say('Your snowflake is falling here, but the Lodge did not keep it yet.')});
}
function drawSnow(t,dt){
  if(!sx)return;
  sx.setTransform(sdpr,0,0,sdpr,0,0);sx.clearRect(0,0,SW,SH);
  var snowToggle=$('snowOn');
  if(snowToggle&&!snowToggle.checked)return;
  for(var i=0;i<flakes.length;i++){var f=flakes[i];
    if(!reduce){f.y+=f.vy*dt;f.rot+=f.vr*dt}
    if(f.glow>0)f.glow=Math.max(0,f.glow-dt*.25);
    if(f.y>SH+f.size){f.y=-f.size;f.x=Math.random()*SW}
    var x=f.x+(reduce?0:Math.sin(t*.6+f.ph)*f.sw),flip=reduce?1:.35+.65*Math.abs(Math.cos(t*f.fl+f.ph));
    sx.save();sx.translate(x,f.y);sx.rotate(f.rot);sx.scale(flip,1);sx.globalAlpha=Math.min(1,f.a+f.glow);
    if(f.glow>0){sx.shadowColor='rgba(180,220,255,'+f.glow+')';sx.shadowBlur=24}
    sx.drawImage(f.img,-f.size/2,-f.size/2,f.size,f.size);sx.restore();
  }
}

/* ---------- stage ---------- */
var stage=$('stage'),ctx=stage.getContext('2d'),dpr=1;
function sizeStage(){dpr=Math.min(2,window.devicePixelRatio||1);stage.width=stage.height=W*dpr}
window.addEventListener('resize',sizeStage);sizeStage();
var canFilter=typeof ctx.filter==='string';
function bright(b){if(canFilter)ctx.filter=b>=.999?'none':'brightness('+b.toFixed(3)+')'}

var phase='cut',t0=0,tool=false,cutting=false,path=[],ptr={x:320,y:320,in:false},ang=-.7,scraps=[],sparks=[],fly=null;
var CUT={s:2.26,c:620},OPEN={s:1,c:320};
function view(){ // current scale + centre of the sheet on the stage
  if(phase==='cut')return CUT;
  if(phase==='unfold1'){var p=easeIO(clamp((performance.now()-t0)/700,0,1));return{s:lerp(CUT.s,1,p),c:lerp(CUT.c,320,p)}}
  return OPEN;
}
function toMask(px,py){var v=view();return[((px-v.c)/v.s+Q)*M/Q,((py-v.c)/v.s+Q)*M/Q]}
function say(s){$('msg').textContent=s}
function setTool(on){tool=on;$('bScissors').classList.toggle('on',on);$('bScissors').setAttribute('aria-pressed',on);stage.classList.toggle('cutting',on&&phase==='cut');
  if(on)say('Hold and drag to cut. Let go to snip the piece out.')}
function busy(b){['bScissors','bClear','bDone'].forEach(function(id){$(id).disabled=b});$('bUndo').disabled=b||!undo.length}

function pos(e){var r=stage.getBoundingClientRect();return{x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*W/r.height}}
stage.addEventListener('pointerdown',function(e){
  if(phase!=='cut'||e.button>0)return;var p=pos(e);ptr.x=p.x;ptr.y=p.y;ptr.in=true;
  if(!tool){var b=$('bScissors');b.classList.remove('nudge');void b.offsetWidth;b.classList.add('nudge');say('Pick up the scissors first.');return}
  cutting=true;path=[[p.x,p.y]];try{stage.setPointerCapture(e.pointerId)}catch(_){ }e.preventDefault();
});
stage.addEventListener('pointermove',function(e){
  var p=pos(e),dx=p.x-ptr.x,dy=p.y-ptr.y;
  if(dx*dx+dy*dy>9){var a=Math.atan2(dy,dx),d=Math.atan2(Math.sin(a-ang),Math.cos(a-ang));ang+=d*.35}
  ptr.x=p.x;ptr.y=p.y;ptr.in=true;
  if(cutting){var l=path[path.length-1];if((p.x-l[0])*(p.x-l[0])+(p.y-l[1])*(p.y-l[1])>6)path.push([p.x,p.y])}
});
stage.addEventListener('pointerleave',function(){if(!cutting)ptr.in=false});
function endCut(){
  if(!cutting)return;cutting=false;
  if(path.length<4){path=[];return}
  var pts=path.map(function(p){return toMask(p[0],p[1])});
  undo.push(mx.getImageData(0,0,M,M));if(undo.length>12)undo.shift();
  var before=area;cutPoly(mx,pts);area=keepLargest(mask,mx);renderPiece();$('bUndo').disabled=false;
  if(before-area>.002){var cx=0,cy=0;path.forEach(function(p){cx+=p[0];cy+=p[1]});cx/=path.length;cy/=path.length;
    for(var i=0;i<7;i++)scraps.push({x:cx+(Math.random()-.5)*40,y:cy+(Math.random()-.5)*40,vx:(Math.random()-.5)*90,vy:-40-Math.random()*60,r:Math.random()*TAU,vr:(Math.random()-.5)*9,s:5+Math.random()*9,life:1.4});
    say(area<.12?'Careful, there is not much paper left.':'Nice. Keep cutting, or unfold it.')}
  else{undo.pop();$('bUndo').disabled=!undo.length;say('That cut missed the paper. Drag across it.')}
  path=[];
}
stage.addEventListener('pointerup',endCut);stage.addEventListener('pointercancel',endCut);

$('bScissors').onclick=function(){setTool(!tool)};
$('bUndo').onclick=function(){if(!undo.length||phase!=='cut')return;mx.putImageData(undo.pop(),0,0);area=keepLargest(mask,mx);renderPiece();this.disabled=!undo.length;say('Cut undone.')};
$('bClear').onclick=function(){if(phase!=='cut')return;resetMask();say('Fresh sheet. Pick up the scissors and cut.')};
$('bDone').onclick=function(){
  if(phase!=='cut')return;
  if(area>.985){say('Make at least one cut first.');return}
  if(area<.05){say('There is almost no paper left. Start over and try again.');return}
  setTool(false);busy(true);
  var tx=topC.getContext('2d');tx.clearRect(0,0,2*M,M);tx.drawImage(pc,0,0);tx.save();tx.translate(2*M,0);tx.scale(-1,1);tx.drawImage(pc,0,0);tx.restore();
  unfoldInto(fullC,pc,M);
  phase='unfold1';t0=performance.now();say('Unfolding…');
};

function drawScissors(x,y,a,open){
  ctx.save();ctx.translate(x,y);ctx.rotate(a);ctx.shadowColor='rgba(0,0,0,.45)';ctx.shadowBlur=6;ctx.shadowOffsetY=3;
  [-1,1].forEach(function(s){ctx.save();ctx.translate(-30,0);ctx.rotate(s*open);
    ctx.beginPath();ctx.moveTo(-2,-s*1);ctx.lineTo(31,0);ctx.lineTo(-2,s*6);ctx.closePath();ctx.fillStyle=s<0?'#e4e8f0':'#c9cfdb';ctx.fill();ctx.strokeStyle='#5d6375';ctx.lineWidth=1;ctx.stroke();
    ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-15,-s*8);ctx.lineWidth=4.5;ctx.lineCap='round';ctx.strokeStyle='#F2913D';ctx.stroke();
    ctx.beginPath();ctx.ellipse(-24,-s*12,9,6.5,s*.5,0,TAU);ctx.lineWidth=3.6;ctx.stroke();ctx.restore()});
  ctx.beginPath();ctx.arc(-30,0,2.2,0,TAU);ctx.fillStyle='#5d6375';ctx.fill();ctx.restore();
}
function foldLabels(alpha){
  ctx.save();ctx.globalAlpha=alpha;ctx.strokeStyle='rgba(90,78,62,.55)';ctx.fillStyle='#5c5346';ctx.lineWidth=1.1;ctx.setLineDash([5,4]);
  ctx.beginPath();ctx.moveTo(-Q+18,-10);ctx.lineTo(-16,-10);ctx.moveTo(-10,-Q+18);ctx.lineTo(-10,-16);ctx.stroke();
  ctx.setLineDash([]);ctx.font='700 13px "DM Sans",system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';
  ctx.fillText('FOLD',-Q/2,-22);
  ctx.save();ctx.translate(-22,-Q/2);ctx.rotate(-Math.PI/2);ctx.fillText('FOLD',0,0);ctx.restore();
  ctx.restore();
}
function shadowOn(k){ctx.shadowColor='rgba(0,0,0,'+(.5*k)+')';ctx.shadowBlur=22;ctx.shadowOffsetY=10}

var last=performance.now();
var generation=(window.__snowGeneration=(window.__snowGeneration||0)+1);
function frame(now){
  if(window.__snowGeneration!==generation)return;
  var dt=Math.min(.05,(now-last)/1000);last=now;var t=now/1000,e=(now-t0)/1000,v=view(),i;
  drawSnow(t,dt);
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,W);

  if(phase==='cut'||phase==='unfold1'||phase==='unfold2'){
    ctx.save();ctx.translate(v.c,v.c);ctx.scale(v.s,v.s);
    if(phase==='cut'){
      for(i=3;i>=1;i--){ctx.save();if(i===3)shadowOn(1);bright(1-i*.075);ctx.drawImage(pc,-Q-i*1.5,-Q-i*1.5,Q,Q);ctx.restore()}
      bright(1);ctx.drawImage(pc,-Q,-Q,Q,Q);
      foldLabels(1);
    }else if(phase==='unfold1'){
      var k=easeBack(clamp(e/.7,0,1));foldLabels(Math.max(0,1-e*4));
      ctx.save();shadowOn(1);ctx.drawImage(pc,-Q,-Q,Q,Q);ctx.restore();
      ctx.save();ctx.scale(-Math.max(.001,k),1);shadowOn(.6);bright(clamp(.68+.32*k,0,1));ctx.drawImage(pc,-Q,-Q,Q,Q);ctx.restore();bright(1);
      if(e>=.78){phase='unfold2';t0=now}
    }else{
      var k2=easeBack(clamp(e/.7,0,1));
      ctx.save();shadowOn(1);ctx.drawImage(topC,-Q,-Q,2*Q,Q);ctx.restore();
      ctx.save();ctx.scale(1,-Math.max(.001,k2));shadowOn(.6);bright(clamp(.68+.32*k2,0,1));ctx.drawImage(topC,-Q,-Q,2*Q,Q);ctx.restore();bright(1);
      if(e>=.8){phase='glow';t0=now;say('There it is.');
        for(i=0;i<36;i++){var a=Math.random()*TAU,sp=60+Math.random()*190;sparks.push({x:320,y:320,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,life:.9+Math.random()*.8,s:1.5+Math.random()*2.5})}}
    }
    ctx.restore();
  }else if(phase==='glow'){
    var g=Math.sin(clamp(e/1.5,0,1)*Math.PI),pop=1+.06*Math.sin(clamp(e/.5,0,1)*Math.PI);
    ctx.save();ctx.translate(320,320);ctx.scale(pop,pop);ctx.rotate(reduce?0:e*.12);
    ctx.shadowColor='rgba(175,220,255,'+(.8*g)+')';ctx.shadowBlur=12+34*g;ctx.drawImage(fullC,-Q,-Q,2*Q,2*Q);
    
    ctx.restore();
    if(e>=1.6){phase='fly';t0=now;fly={x:120+Math.random()*400,rot:e*.12};say('Off it goes…')}
  }else if(phase==='fly'){
    var p=easeIO(clamp(e/1.0,0,1)),sc=lerp(1,.11,p),fx=lerp(320,fly.x,p),fy=lerp(320,-20,p)-Math.sin(p*Math.PI)*40,fr=fly.rot+p*2.2;
    ctx.save();ctx.translate(fx,fy);ctx.rotate(fr);ctx.scale(sc,sc);ctx.shadowColor='rgba(175,220,255,.9)';ctx.shadowBlur=30;ctx.globalAlpha=lerp(1,.85,p);ctx.drawImage(fullC,-Q,-Q,2*Q,2*Q);ctx.restore();
    if(e>=1.0){
      var r=stage.getBoundingClientRect(),snowBox=snow?snow.getBoundingClientRect():{left:0,top:0},sprite=spriteFrom(mask),sz=Math.max(46,2*Q*sc*r.width/W);
      addFlake(sprite,{x:r.left-snowBox.left+fx*r.width/W,y:r.top-snowBox.top+fy*r.height/W,size:sz,rot:fr,a:.9,glow:.9});
      addFlake(sprite);saveMine(sprite);
      resetMask();phase='cut';busy(false);say('Your snowflake is falling with the rest. Cut another?');
    }
  }

  /* scraps of cut paper */
  for(i=scraps.length-1;i>=0;i--){var s=scraps[i];s.life-=dt;if(s.life<=0){scraps.splice(i,1);continue}
    s.vy+=420*dt;s.x+=s.vx*dt;s.y+=s.vy*dt;s.r+=s.vr*dt;
    ctx.save();ctx.translate(s.x,s.y);ctx.rotate(s.r);ctx.scale(1,Math.cos(s.r*1.7));ctx.globalAlpha=Math.min(1,s.life*1.5);ctx.fillStyle='#efeadf';
    ctx.beginPath();ctx.moveTo(-s.s/2,-s.s/3);ctx.lineTo(s.s/2,-s.s/4);ctx.lineTo(s.s/5,s.s/2);ctx.closePath();ctx.fill();ctx.restore()}
  for(i=sparks.length-1;i>=0;i--){var q=sparks[i];q.life-=dt;if(q.life<=0){sparks.splice(i,1);continue}
    q.x+=q.vx*dt;q.y+=q.vy*dt;q.vx*=.97;q.vy*=.97;
    ctx.save();ctx.globalAlpha=Math.min(1,q.life);ctx.fillStyle='#fff';ctx.shadowColor='rgba(190,225,255,1)';ctx.shadowBlur=10;ctx.beginPath();ctx.arc(q.x,q.y,q.s,0,TAU);ctx.fill();ctx.restore()}

  /* cut line + scissors */
  if(phase==='cut'&&tool){
    if(cutting&&path.length>1){
      ctx.save();ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();ctx.moveTo(path[0][0],path[0][1]);for(i=1;i<path.length;i++)ctx.lineTo(path[i][0],path[i][1]);
      ctx.strokeStyle='rgba(20,22,34,.85)';ctx.lineWidth=2.2;ctx.stroke();
      ctx.setLineDash([5,6]);ctx.beginPath();ctx.moveTo(path[path.length-1][0],path[path.length-1][1]);ctx.lineTo(path[0][0],path[0][1]);ctx.strokeStyle='rgba(242,145,61,.9)';ctx.lineWidth=1.6;ctx.stroke();ctx.restore();
    }
    if(ptr.in)drawScissors(ptr.x,ptr.y,ang,cutting?.08+.2*Math.abs(Math.sin(t*14)):.3);
  }
  requestAnimationFrame(frame);
}

resetMask();seedSprites();loadShared();setInterval(loadShared,8000);requestAnimationFrame(frame);
window.__snow={flakes:flakes,get phase(){return phase},get area(){return area}};
})();
