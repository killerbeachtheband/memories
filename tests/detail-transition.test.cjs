const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../detail-transition.js'),'utf8');
// v20 (2026-12-28): no artwork flight. The whole sheet rises
// softly on open (480ms) and fades slowly on close (560ms).
function setup(options={}){
 let now=0;const events={},animations=[];
 const classes=()=>{const values=new Set();return {add(...v){v.forEach(x=>values.add(x));},remove(...v){v.forEach(x=>values.delete(x));},contains:v=>values.has(v)};};
 class Element{
  constructor(){this.style={};this.classList=classes();}
  animate(frames,settings){let resolve,reject;const result={element:this,frames,settings,cancelled:false,finished:new Promise((yes,no)=>{resolve=yes;reject=no;}),finish(){resolve();},cancel(){this.cancelled=true;reject(Error('cancelled'));}};animations.push(result);return result;}
 }
 const sheet=new Element(),dialog=new Element(),button=new Element();
 dialog.querySelector=selector=>selector==='.detail-sheet'?sheet:null;
 const reduced={matches:!!options.reduced,addEventListener(name,callback){this.changed=callback;}};
 const on=(name,callback)=>(events[name]??=[]).push(callback);
 const document={hidden:false,addEventListener:on};
 const context={document,innerWidth:390,innerHeight:844,scrollY:844,scrollX:0,performance:{now:()=>now},matchMedia:()=>reduced,addEventListener:on,getComputedStyle:node=>({opacity:'1',transform:'none',...node.style})};
 context.scrollTo=position=>{context.scrollY=position.top;context.scrollX=position.left;};
 const api=vm.runInNewContext(source+';detailArtworkTransition',context);
 const reveal=()=>{dialog.open=true;if(options.focusJump)context.scrollY=478;};
 return {api,dialog,sheet,button,animations,context,open:()=>api.open(dialog,button,reveal),advance(ms){now+=ms;}};
}
const flush=async()=>{await Promise.resolve();await Promise.resolve();};
test('opening rises the whole sheet softly with no artwork flight',async()=>{
 const t=setup();t.open();assert(t.dialog.open);
 assert.equal(t.animations.length,1);
 const rise=t.animations[0];
 assert.equal(rise.element,t.sheet);assert.equal(rise.settings.duration,480);
 assert.equal(rise.frames[0].opacity,0);assert(rise.frames[0].transform.includes('translateY(20px)'));
 assert.equal(rise.frames[1].opacity,1);assert(rise.frames[1].transform.includes('translateY(0)'));
 assert(t.dialog.classList.contains('artwork-opening'));
 rise.finish();await flush();
 assert(!t.dialog.classList.contains('artwork-opening'));
});
test('closing fades the whole sheet slowly as one piece and cleans up once',async()=>{
 const t=setup();t.open();t.animations[0].finish();await flush();
 let finishes=0;
 const promise=t.api.leave(t.dialog,()=>finishes++);
 assert.equal(promise,t.api.leave(t.dialog,()=>finishes++));
 const fade=t.animations.at(-1);
 assert.equal(fade.element,t.sheet);assert.equal(fade.settings.duration,560);
 assert.equal(fade.frames[1].opacity,0);assert(fade.frames[1].transform.includes('translateY(14px)'));
 assert(t.dialog.classList.contains('artwork-closing'));
 fade.finish();await promise;await flush();
 assert.equal(finishes,1);
 assert(!t.dialog.classList.contains('artwork-closing'));
 assert(!t.dialog.classList.contains('artwork-detail'));
});
test('closing during the rise reverses from the current pose, proportionally',async()=>{
 const t=setup();t.open();const rise=t.animations[0];t.advance(200);
 let finishes=0;const closing=t.api.leave(t.dialog,()=>finishes++);await flush();
 assert(rise.cancelled);
 const fade=t.animations.at(-1);
 assert(fade.settings.duration>=240&&fade.settings.duration<560);
 fade.finish();await closing;assert.equal(finishes,1);
});
test('reduced motion keeps the plain dialog with no animation',()=>{
 const t=setup({reduced:true});t.open();assert(t.dialog.open);
 assert.equal(t.animations.length,0);
 assert(!t.dialog.classList.contains('artwork-detail'));
 assert.equal(t.api.leave(t.dialog,()=>{}),null);
});
test('cancel during opening drops the rise without closing',async()=>{
 const t=setup();t.open();t.api.cancel(t.dialog);await flush();
 assert(t.animations[0].cancelled);
 assert(!t.dialog.classList.contains('artwork-opening'));
 assert.equal(t.api.leave(t.dialog,()=>{}),null);
});
test('native focus restoration cannot move the page behind the popup',async()=>{
 const t=setup({focusJump:true});t.open();assert.equal(t.context.scrollY,844);
 t.animations[0].finish();await flush();
 const close=t.api.leave(t.dialog,()=>{t.context.scrollY=478;});
 t.animations.at(-1).finish();await close;
 assert.equal(t.context.scrollY,844);
});
