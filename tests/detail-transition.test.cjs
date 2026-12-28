const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require('node:path').join(__dirname,'../detail-transition.js'),'utf8');
// v21 (2026-12-28): no artwork flight. The sheet is prepared
// invisibly (layout/decode/two frames), then rises softly
// (540ms); closing fades the whole sheet as one piece (440ms).
function setup(options={}){
 let now=0;const events={},animations=[],frames=[];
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
 const context={document,innerWidth:390,innerHeight:844,scrollY:844,scrollX:0,performance:{now:()=>now},matchMedia:()=>reduced,addEventListener:on,requestAnimationFrame:cb=>frames.push(cb),setTimeout,clearTimeout,getComputedStyle:node=>({opacity:'1',transform:'none',...node.style})};
 context.scrollTo=position=>{context.scrollY=position.top;context.scrollX=position.left;};
 const api=vm.runInNewContext(source+';detailArtworkTransition',context);
 const reveal=()=>{dialog.open=true;if(options.focusJump)context.scrollY=478;};
 return {api,dialog,sheet,button,animations,context,open:()=>api.open(dialog,button,reveal),advance(ms){now+=ms;},async settle(){for(let i=0;i<4;i++){frames.splice(0).forEach(cb=>cb());await flush();}}};
}
const flush=async()=>{await Promise.resolve();await Promise.resolve();};
test('opening prepares invisibly, then rises the whole sheet softly',async()=>{
 const t=setup();t.open();assert(t.dialog.open);
 // No animation until layout/decode/frames settle: the first
 // animated frame must be a painted frame, not a dropped one.
 assert.equal(t.animations.length,0);
 assert(t.dialog.classList.contains('artwork-preparing'));
 await t.settle();
 assert(!t.dialog.classList.contains('artwork-preparing'));
 assert.equal(t.animations.length,1);
 const rise=t.animations[0];
 assert.equal(rise.element,t.sheet);assert.equal(rise.settings.duration,540);
 assert.equal(rise.frames[0].opacity,0);assert(rise.frames[0].transform.includes('translateY(20px)'));
 assert.equal(rise.frames[1].opacity,1);assert(rise.frames[1].transform.includes('translateY(0)'));
 assert(t.dialog.classList.contains('artwork-opening'));
 rise.finish();await flush();
 assert(!t.dialog.classList.contains('artwork-opening'));
});
test('closing fades the whole sheet slowly as one piece and cleans up once',async()=>{
 const t=setup();t.open();await t.settle();t.animations[0].finish();await flush();
 let finishes=0;
 const promise=t.api.leave(t.dialog,()=>finishes++);
 assert.equal(promise,t.api.leave(t.dialog,()=>finishes++));
 const fade=t.animations.at(-1);
 assert.equal(fade.element,t.sheet);assert.equal(fade.settings.duration,440);
 assert.equal(fade.frames[1].opacity,0);assert(fade.frames[1].transform.includes('translateY(14px)'));
 assert(t.dialog.classList.contains('artwork-closing'));
 fade.finish();await promise;await flush();
 assert.equal(finishes,1);
 assert(!t.dialog.classList.contains('artwork-closing'));
 assert(!t.dialog.classList.contains('artwork-detail'));
});
test('closing during the rise reverses from the current pose, proportionally',async()=>{
 const t=setup();t.open();await t.settle();const rise=t.animations[0];t.advance(200);
 let finishes=0;const closing=t.api.leave(t.dialog,()=>finishes++);await flush();
 assert(rise.cancelled);
 const fade=t.animations.at(-1);
 assert(fade.settings.duration>=220&&fade.settings.duration<440);
 fade.finish();await closing;assert.equal(finishes,1);
});
test('reduced motion keeps the plain dialog with no animation',()=>{
 const t=setup({reduced:true});t.open();assert(t.dialog.open);
 assert.equal(t.animations.length,0);
 assert(!t.dialog.classList.contains('artwork-detail'));
 assert.equal(t.api.leave(t.dialog,()=>{}),null);
});
test('closing during preparation finishes at once, no rise',async()=>{
 const t=setup();t.open();let finishes=0;
 await t.api.leave(t.dialog,()=>finishes++);
 assert.equal(finishes,1);assert.equal(t.animations.length,0);
 await t.settle();assert.equal(t.animations.length,0);
});
test('cancel during opening drops the rise without closing',async()=>{
 const t=setup();t.open();await t.settle();t.api.cancel(t.dialog);await flush();
 assert(t.animations[0].cancelled);
 assert(!t.dialog.classList.contains('artwork-opening'));
 assert.equal(t.api.leave(t.dialog,()=>{}),null);
});
test('native focus restoration cannot move the page behind the popup',async()=>{
 const t=setup({focusJump:true});t.open();assert.equal(t.context.scrollY,844);
 await t.settle();t.animations[0].finish();await flush();
 const close=t.api.leave(t.dialog,()=>{t.context.scrollY=478;});
 t.animations.at(-1).finish();await close;
 assert.equal(t.context.scrollY,844);
});
test('scroll-edge veils are JS-driven real elements, frozen behind the popup (v24)',()=>{
 const css=fs.readFileSync(require('node:path').join(__dirname,'../floating.css'),'utf8');
 const floating=fs.readFileSync(require('node:path').join(__dirname,'../floating.js'),'utf8');
 const archive=fs.readFileSync(require('node:path').join(__dirname,'../archive.js'),'utf8');
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 // No scroll-driven animation and no computed-style capture:
 // both failed to hold the veils on iPhone Safari (v22).
 assert(!css.includes('animation-timeline:scroll'));
 assert(!archive.includes('--edge-veil-frozen'));
 // Veils and grabber read the JS-driven variable.
 // v24: veils are real fixed elements, not body pseudo-elements.
 // On Yamashita's iPhone the grabber (real element, same variable)
 // stayed visible behind the popup while the body::before/::after
 // veils vanished under the fixed-body scroll lock and popped
 // back on close; desktop Chrome did not reproduce it.
 assert(!/(^|[}\n])body::(before|after)[{,]/.test(css));
 assert.match(css,/\.edge-veil\{[\s\S]*?position:fixed;[\s\S]*?opacity:var\(--edge-veil,0\)\}/);
 assert.match(css,/\.edge-veil-top\{top:0;/);
 assert.match(css,/\.edge-veil-bottom\{bottom:0;/);
 assert(html.includes('class="edge-veil edge-veil-top"'));
 assert(html.includes('class="edge-veil edge-veil-bottom"'));
 assert.match(css,/\.top-grabber\{[\s\S]*?opacity:var\(--edge-veil,0\);visibility:hidden;/);
 assert.match(css,/html\.edge-veils-on \.top-grabber\{visibility:visible\}/);
 // floating.js drives the variable from scroll position and
 // stops updating it while any scroll lock is on, so the
 // pre-open value persists behind the popup by construction.
 assert.match(floating,/setProperty\('--edge-veil'/);
 assert.match(floating,/classList\.contains\('detail-open'\)\|\|document\.body\?\.classList\.contains\('menu-open'\)/);
 const freeze=floating.indexOf("contains('detail-open')");
 const drive=floating.indexOf("setProperty('--edge-veil'");
 assert(freeze>0&&drive>freeze);
});
test('veils drawn above the scrim inside the dialog; top veil clears text (v25)',()=>{
 const css=fs.readFileSync(require('node:path').join(__dirname,'../floating.css'),'utf8');
 const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
 // v22-v24 kept the paper veils under the dialog scrim; the
 // scrim darkens paper background and paper veil equally, so
 // contrast is zero and they read as vanished on iPhone.
 // v25 draws the same gradients inside the dialog, above the
 // backdrop and under the sheet, synced to open/close timings.
 assert(html.includes('class="dialog-edge-veil dialog-edge-veil-top"'));
 assert(html.includes('class="dialog-edge-veil dialog-edge-veil-bottom"'));
 assert(html.indexOf('dialog-edge-veil-top')>html.indexOf('id="detail-dialog"'));
 assert(html.indexOf('dialog-edge-veil-top')<html.indexOf('class="detail-sheet"'));
 assert.match(css,/\.dialog-edge-veil\{[\s\S]*?position:fixed;[\s\S]*?pointer-events:none;[\s\S]*?opacity:calc\(var\(--edge-veil,0\)\*\.85\)\}/);
 assert.match(css,/#detail-dialog\.artwork-opening:not\(\.artwork-preparing\) \.dialog-edge-veil\{\s*animation:dialog-veil-in 540ms/);
 assert.match(css,/#detail-dialog\.artwork-closing \.dialog-edge-veil\{\s*animation:dialog-veil-out 440ms/);
 assert.match(css,/#detail-dialog\.artwork-preparing \.dialog-edge-veil\{opacity:0\}/);
 // Top veil ends just below the safe area so it never washes
 // over the Collection heading text; no dark shadow layer.
 const topVeil=css.slice(css.lastIndexOf('.edge-veil-top{'));
 assert.match(topVeil,/height:calc\(14px \+ env\(safe-area-inset-top,0px\)\)/);
 assert(!topVeil.slice(0,400).includes('rgba(26,23,19'));
});
test('hero posters stand straight, no lean (v23)',()=>{
 const css=fs.readFileSync(require('node:path').join(__dirname,'../floating.css'),'utf8');
 const floating=fs.readFileSync(require('node:path').join(__dirname,'../floating.js'),'utf8');
 assert.match(floating,/roll:0,yaw:0,pitch:0/);
 assert.match(floating,/pitch:0,\s*roll:\(m\.disc\?flourish\.turn:0\)/);
 assert(!floating.includes('m.roll+tilt'));
 assert.match(css,/\.stage-object\{--r:0deg\}/);
 assert(!css.includes('skewY'));
});
