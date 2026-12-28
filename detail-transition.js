// Popup open/close (2026-12-28, Yamashita): the tapped artwork no
// longer grows into the popup (「タップするとその画像が大きくなって
// みたいな仕様だけど、それやめてふわっとポップアップ立ち上がって
// いいよ」). The whole sheet — paper, border, shadow, cover and
// text — rises/fades as one piece, so no white frame outlives the
// contents (v19 rule kept).
// v21 (2026-12-28 09:35): closing a little faster
// (「戻る時のスピードもう少し速くていい」560→440ms), and opening
// must not outrun the paint (「開く時早すぎて追いついてないから
// そこはスムーズに出るように」): the sheet is held invisible
// (artwork-preparing) while layout settles, the cover decodes and
// two frames pass, so the rise starts from a painted first frame
// instead of dropping it. Easing is gentler (less front-loaded)
// and the rise slightly longer, 480→540ms.
const detailArtworkTransition=(()=>{
 'use strict';
 const reduced=matchMedia('(prefers-reduced-motion: reduce)');
 const OPEN_MS=540,CLOSE_MS=440;
 const OPEN_EASE='cubic-bezier(.25,.8,.25,1)',CLOSE_EASE='cubic-bezier(.4,0,.2,1)';
 let active=null;
 function sheetOf(dialog){return dialog.querySelector('.detail-sheet')||dialog;}
 function clear(session){
  session.phase='done';
  for(const animation of session.animations)animation.cancel();
  session.animations=[];
  session.dialog.classList.remove('artwork-detail','artwork-opening','artwork-closing','artwork-preparing');
  if(active===session)active=null;
 }
 function animate(session,element,keyframes,options){
  const animation=element.animate(keyframes,{fill:'both',...options});
  animation.finished.catch(()=>{});
  session.animations.push(animation);
  return animation;
 }
 function open(dialog,button,reveal){
  if(active)clear(active);
  const position={top:scrollY,left:scrollX};
  dialog.classList.add('artwork-detail','artwork-opening','artwork-preparing');
  reveal();
  // Focus/scroll resets inside showModal must not move the page behind.
  if(Math.abs(scrollY-position.top)>1||Math.abs(scrollX-position.left)>1)scrollTo({...position,behavior:'instant'});
  const sheet=sheetOf(dialog);
  if(reduced.matches||typeof sheet.animate!=='function'){
   dialog.classList.remove('artwork-detail','artwork-opening','artwork-preparing');
   return;
  }
  const session={dialog,phase:'preparing',animations:[],started:performance.now(),position,closing:null,complete:null};
  active=session;
  // Settle layout and decode the cover before the first animated
  // frame; starting WAAPI in the showModal frame made the browser
  // spend the opening frames on layout/paint, so the rise jumped.
  void sheet.offsetHeight;
  const cover=dialog.querySelector('.detail-visual img');
  const decoded=cover&&typeof cover.decode==='function'
   ?Promise.race([cover.decode().catch(()=>{}),new Promise(done=>setTimeout(done,120))])
   :Promise.resolve();
  const begin=()=>{
   if(active!==session||session.phase!=='preparing')return;
   session.phase='opening';
   session.started=performance.now();
   dialog.classList.remove('artwork-preparing');
   const rise=animate(session,sheet,[
    {opacity:0,transform:'translateY(20px) scale(.985)'},
    {opacity:1,transform:'translateY(0) scale(1)'}
   ],{duration:OPEN_MS,easing:OPEN_EASE});
   const finish=()=>{
    if(active!==session||session.phase!=='opening')return;
    session.phase='open';
    dialog.classList.remove('artwork-opening');
    for(const animation of session.animations)animation.cancel();
    session.animations=[];
   };
   rise.finished.then(finish,finish);
  };
  // Two frames: the first paints the prepared (invisible) sheet,
  // the second starts the rise from that painted state.
  requestAnimationFrame(()=>requestAnimationFrame(()=>decoded.then(begin)));
 }
 function leave(dialog,finish){
  const session=active;
  if(!session||session.dialog!==dialog)return null;
  if(session.phase==='closing')return session.closing;
  const sheet=sheetOf(dialog);
  if(session.phase==='preparing'){clear(session);finish();return Promise.resolve();}
  if(reduced.matches||typeof sheet.animate!=='function'){clear(session);return null;}
  const wasOpening=session.phase==='opening';
  const elapsed=performance.now()-session.started;
  // Closing mid-rise reverses from the current pose, proportionally.
  const duration=wasOpening?Math.max(220,Math.min(CLOSE_MS,elapsed*1.15)):CLOSE_MS;
  const style=getComputedStyle(sheet);
  const from={opacity:style.opacity,transform:style.transform==='none'?'translateY(0) scale(1)':style.transform};
  session.phase='closing';
  for(const animation of session.animations)animation.cancel();
  session.animations=[];
  dialog.classList.remove('artwork-opening','artwork-preparing');
  dialog.classList.add('artwork-closing');
  let complete;
  session.closing=new Promise(resolve=>{
   complete=()=>{
    if(session.phase==='done')return;
    clear(session);finish();
    if(Math.abs(scrollY-session.position.top)>1||Math.abs(scrollX-session.position.left)>1)scrollTo({...session.position,behavior:'instant'});
    resolve();
   };
  });
  session.complete=complete;
  try{
   const fade=animate(session,sheet,[
    from,
    {opacity:0,transform:'translateY(14px) scale(.982)'}
   ],{duration,easing:CLOSE_EASE});
   fade.finished.then(complete,complete);
  }catch{complete();}
  return session.closing;
 }
 function cancel(dialog){
  if(active?.dialog!==dialog)return;
  if(active.phase==='closing')active.complete();
  else clear(active);
 }
 function finishImmediately(){
  if(!active)return;
  if(active.phase==='closing')active.complete();
  else if(active.phase==='opening'||active.phase==='preparing'){
   active.phase='open';
   active.dialog.classList.remove('artwork-opening','artwork-preparing');
   for(const animation of active.animations)animation.cancel();
   active.animations=[];
  }
 }
 reduced.addEventListener('change',()=>{if(reduced.matches)finishImmediately();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)finishImmediately();});
 return {open,leave,cancel};
})();
