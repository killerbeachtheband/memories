'use strict';
const collectionDate=e=>Object.prototype.hasOwnProperty.call(e,'sortDate')?(e.sortDate||''):(e.experiencedDate||e.releaseDate||'');
const registeredEntries=ARCHIVE.entries.map(e=>({...e,pageTitle:e.title,title:e.category==='映画'?(e.originalTitle?.trim()||e.title):e.title}));
// Search text is normalized once, not rebuilt for every entry on each render/keystroke.
for(const e of registeredEntries)e._search=[e.title,e.pageTitle,e.originalTitle,e.creator,e.category,e.label,e.note,e.member,...(e.tags||[])].join(' ').normalize('NFKC').toLocaleLowerCase('ja');
const entries=[...registeredEntries].sort((a,b)=>collectionDate(b).slice(0,10).localeCompare(collectionDate(a).slice(0,10))),entryNumbers=new Map(entries.map((e,i)=>[e.id,i+1])),grid=document.querySelector('#collection-grid'),search=document.querySelector('#search'),filters=document.querySelector('#category-filters'),detailDialog=document.querySelector('#detail-dialog'),aboutDialog=document.querySelector('#about-dialog');
// The grid opens in a fresh shuffle on every visit; Newest lists the latest registrations first.
const shuffled=list=>{const a=[...list];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;};
let sortMode='shuffle';
let displayEntries=shuffled(registeredEntries);
function updateSortButtons(){
 document.querySelectorAll('[data-sort]').forEach(b=>{const s=b.dataset.sort===sortMode;b.classList.toggle('active',s);b.setAttribute('aria-pressed',String(s));});
 const pill=document.querySelector('#sort-order');
 if(pill)pill.setAttribute('aria-label',sortMode==='shuffle'?'Sort: Shuffle — tap to switch to Newest':'Sort: Newest — tap to switch to Shuffle');
}
function applySort(mode){
 sortMode=mode;
 displayEntries=mode==='newest'?[...registeredEntries].reverse():shuffled(registeredEntries);
 displayLimit=12;updateSortButtons();render();
}
const activeFilters=new Set();
let activeMember='all';
const activeRatings=new Set();
let collectionScope='both';
const filterHelp={collection:'All records except the Formative picks.',formative:'The records that influenced us most.',both:'All records, including the Formative picks.'};
let displayLimit=12;
// Formative is an explicit checkbox in the log sheet, independent of all dates.
function isFormative(e){
 return e.formative===true;
}
function matchesCollectionFilter(e,selected=activeFilters,scope=collectionScope){
 return (scope==='both'||isFormative(e)===(scope==='formative'))&&(!selected.size||selected.has(e.category));
}
function matchesRating(e,selected=activeRatings){
 if(!selected.size)return typeof e.rating==='number';
 if(typeof e.rating!=='number')return selected.has('unrated');
 return typeof e.rating==='number'&&selected.has(`score-${e.rating}`);
}
function updateRatingButtons(){
 const panel=document.querySelector('#rating-filters');if(!panel)return;
 panel.querySelectorAll('[data-rating]').forEach(b=>{
  const selected=activeRatings.has(b.dataset.rating);b.classList.toggle('active',selected);b.setAttribute('aria-pressed',String(selected));
 });
 const summary=panel.querySelector('#rating-summary');
 if(summary)summary.textContent=activeRatings.size?[...activeRatings].map(v=>v==='unrated'?'Unrated':v.slice(6)).join(', '):'Rated';
 const clear=panel.querySelector('#rating-clear');if(clear)clear.hidden=!activeRatings.size;
}
function initRatingFilters(){
 const panel=document.querySelector('#rating-filters');if(!panel)return;
 panel.querySelector('[data-rating-group="score"] .rating-options').innerHTML=Array.from({length:11},(_,i)=>10-i).map(n=>`<button class="rating-filter" data-rating="score-${n}" aria-pressed="false" aria-label="${n} out of 10">${n}</button>`).join('');
 panel.addEventListener('click',event=>{
  if(event.target.closest('#rating-clear')){activeRatings.clear();displayLimit=12;updateFilterButtons();updateRatingButtons();render();return;}
  const button=event.target.closest('[data-rating]');if(!button)return;
  const value=button.dataset.rating;if(activeRatings.has(value))activeRatings.delete(value);else activeRatings.add(value);
  displayLimit=12;updateFilterButtons();updateRatingButtons();render();
 });
 updateRatingButtons();
}
let autoMoreObserver=null,autoMoreFrame=0;
const escapeHTML=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const isJapanese=v=>/[\u3040-\u30ff\u3400-\u9fff]/.test(v);
const jaLang=v=>v&&isJapanese(v)?' lang="ja"':'';
const pad=v=>String(v).padStart(2,'0');
const MONTH_NAMES=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const formatDate=v=>{if(!v)return 'UNDATED';const p=v.slice(0,10).split('-');if(p.length!==3)return v.slice(0,10);const month=MONTH_NAMES[Number(p[1])-1];return month?`${month} ${Number(p[2])}, ${p[0]}`:v.slice(0,10);};
const categoryNames={'all':'All media','映画':'Cinema','音楽':'Music','アート':'Art','舞台・ライブ':'Live','建築':'Architecture','ゲーム':'Games','本':'Books','その他':'Other'};
const ratingText=e=>typeof e.rating==='number'?`${e.rating} / 10`:'Unrated';
const safeURL=v=>{try{const u=new URL(v);return ['https:','http:'].includes(u.protocol)?u.href:'';}catch{return '';}};
// The object edition uses short panel transitions; other editions keep native dialogs.
const floatingEdition=document.documentElement.dataset.edition==='floating';
const dialogClosures=new WeakMap(),dialogOpeners=new WeakMap();
// The bottom bar rises above the detail popup: while the popup is open
// the bar element itself moves into the dialog (top layer), so its
// glass pill stays exactly where it was, only its contents crossfade
// from hamburger/Shuffle/Sort to prev / position / next. On close it
// moves back and crossfades to the normal controls in place.
let detailBarHome=null,detailBarSaved=null,detailLocked=false,detailBarTimer=0;
function easeDetailBarWidth(nav){
 nav.classList.add('detail-returning');
 clearTimeout(detailBarTimer);
 detailBarTimer=setTimeout(()=>nav.classList.remove('detail-returning'),320);
}
function enterDetailBarMode(){
 const nav=document.querySelector('.central-nav');
 if(!nav||nav.classList.contains('detail-mode'))return;
 detailBarHome={parent:nav.parentNode,next:nav.nextSibling};
 detailBarSaved={width:nav.style.width,navIn:nav.style.getPropertyValue('--nav-in'),collapsed:nav.classList.contains('nav-collapsed')};
 easeDetailBarWidth(nav);void nav.offsetWidth;
 nav.style.width=(innerWidth>=1200?Math.min(innerWidth*.60,880):innerWidth>=840?Math.min(innerWidth*.76,780):innerWidth>=700?Math.min(innerWidth*.80,700):Math.min(innerWidth*.94,440))+'px';
 nav.style.setProperty('--nav-in','1');
 nav.classList.remove('nav-collapsed');
 detailDialog.append(nav);
 requestAnimationFrame(()=>nav.classList.add('detail-mode'));
}
// The bar return starts with the closing flight, not after it:
// contents crossfade back (and the pill width eases, when the
// popup was opened from the hero pill) while the nav is still
// inside the dialog; only the reparent waits for dialog.close(),
// at identical geometry so that frame shows no jump.
function beginDetailBarReturn(){
 const nav=document.querySelector('.central-nav');
 if(!nav||!nav.classList.contains('detail-mode')||nav.classList.contains('detail-leaving'))return;
 easeDetailBarWidth(nav);
 nav.classList.add('detail-leaving');
 if(detailBarSaved&&detailBarSaved.collapsed){
  nav.style.width=detailBarSaved.width;
  if(detailBarSaved.navIn)nav.style.setProperty('--nav-in',detailBarSaved.navIn);
 }
}
function finishDetailBarReturn(){
 const nav=document.querySelector('.central-nav');
 if(!nav)return;
 if(detailBarHome){detailBarHome.parent.insertBefore(nav,detailBarHome.next);detailBarHome=null;}
 nav.classList.remove('detail-mode','detail-leaving');
 if(detailBarSaved){
  if(!detailBarSaved.collapsed){nav.style.width='';nav.style.setProperty('--nav-in','1');}
  nav.classList.toggle('nav-collapsed',detailBarSaved.collapsed);
  detailBarSaved=null;
 }
}
function openArchiveDialog(dialog,opener=document.activeElement){
 if(dialog.open)return;
 dialogOpeners.set(dialog,opener||document.activeElement);
 dialog.classList.remove('is-closing');
 if(dialog===detailDialog&&!detailLocked){detailLocked=true;
  // Freeze the scroll-edge veils/grabber at their pre-open
  // opacity (2026-12-28 Yamashita: 「ポップアップ出ると裏の
  // 上下の画面端までなるようにしてるとこが見えなくなって
  // 閉じると出てくるから違和感」). Their opacity is driven
  // by a scroll(root) timeline; the scroll lock fixes the body
  // and collapses scrollY to 0, so the timeline rewound and
  // the veils vanished behind the popup, then popped back on
  // close. Capture the computed opacity before locking; the
  // .detail-open rules in floating.css hold it (under the
  // scrim, dimmed with the rest of the background).
  try{document.body.style.setProperty('--edge-veil-frozen',getComputedStyle(document.body,'::before').opacity);}catch(_){}
  document.documentElement.classList.add('detail-open');document.body.classList.add('detail-open');if(window.__lockScroll)window.__lockScroll();}
 if(dialog===detailDialog)enterDetailBarMode();dialog.showModal();dialog.scrollTop=0;
 if(dialog===detailDialog){const nav=document.querySelector('.central-nav');if(nav)nav.style.width=dialog.getBoundingClientRect().width+'px';}
}
function closeArchiveDialog(dialog){
 if(dialogClosures.has(dialog))return dialogClosures.get(dialog);
 if(!dialog.open)return Promise.resolve();
 if(dialog===detailDialog){cancelDetailSlide();beginDetailBarReturn();}
 const finish=()=>{
  // Unlock and restore the background scroll synchronously,
  // while the dialog still covers the page, then close it: the
  // first revealed frame is already the pre-open screen. The
  // old next-frame unlock let one painted frame show the page
  // at the locked position (hero / shifted collection) before
  // the restore landed (2026-12-28 Yamashita: 「ポップアップ
  // 閉じると、最初の画面が出てきたり、スクロールの画面が
  // ぐらついたりしてる」).
  if(dialog===detailDialog&&detailLocked){detailLocked=false;document.documentElement.classList.remove('detail-open');document.body.classList.remove('detail-open');if(window.__unlockScroll)window.__unlockScroll();document.body.style.removeProperty('--edge-veil-frozen');}
  dialog.close();dialog.classList.remove('is-closing');if(dialog===detailDialog)finishDetailBarReturn();
  const opener=dialogOpeners.get(dialog);if(opener?.isConnected)opener.focus({preventScroll:true});
 };
 if(!floatingEdition||matchMedia('(prefers-reduced-motion: reduce)').matches){if(typeof detailArtworkTransition!=='undefined')detailArtworkTransition.cancel(dialog);finish();return Promise.resolve();}
 if(typeof detailArtworkTransition!=='undefined'){
  const flight=detailArtworkTransition.leave(dialog,finish);
  if(flight){dialogClosures.set(dialog,flight);flight.finally(()=>dialogClosures.delete(dialog));return flight;}
 }
 const closing=new Promise(resolve=>{
  dialog.classList.add('is-closing');
  setTimeout(()=>{finish();dialogClosures.delete(dialog);resolve();},260);
 });
 dialogClosures.set(dialog,closing);return closing;
}
const palettes={'映画':'cinema','音楽':'music','アート':'art','建築':'architecture','舞台・ライブ':'live','ゲーム':'game','本':'book','その他':'other'};
function coverMarkup(e,eager=false){
 const n=pad(entryNumbers.get(e.id));
 // Cover dimensions are injected at package time (coverWidth/
 // coverHeight) so the exact display box is reserved before the
 // image loads: no size change or row shift while scrolling
 // (2026-12-28, Yamashita: 「大きさはもっと前段階から調整して
 // おいて表示してる時はぐらつかないように」).
 const dims=e.coverWidth>0&&e.coverHeight>0?` class="has-ratio" width="${e.coverWidth}" height="${e.coverHeight}" style="--ar:${e.coverWidth}/${e.coverHeight}"`:'';
 if(e.cover)return `<div class="cover cover-photo ${e.source==='music'?'is-album':''}" data-creator="${escapeHTML(e.creator||'')}" data-label="${escapeHTML(e.label||'')}" data-palette="${palettes[e.category]||'other'}"><img${dims} src="${escapeHTML(e.cover)}" alt="${escapeHTML(e.title)} — cover artwork" ${eager?'fetchpriority="high"':'loading="lazy" fetchpriority="low"'} decoding="async"><span class="photo-number" aria-hidden="true">M / ${n}</span></div>`;
 return `<div class="cover cover-typographic palette-${palettes[e.category]||'other'}" aria-hidden="true"><span class="cover-index">${escapeHTML(e.label||'')} · M / ${n}</span><span class="real-cover-title${isJapanese(e.title)?' japanese':''}${e.title.length>28?' long-title':''}">${escapeHTML(e.title)}</span><span class="cover-creator">${escapeHTML(e.creator||'')}</span></div>`;
}
function inlineMarkdown(text){
 return text.split(/(\[[^\]]+\]\(https?:\/\/[^\s]+\)|\*\*[^*]+\*\*|`[^`]+`)/g).map(part=>{
  const link=part.match(/^\[([^\]]+)\]\((https?:\/\/[^\s]+)\)$/);
  if(link){const u=safeURL(link[2]);return u?`<a href="${escapeHTML(u)}" target="_blank" rel="noopener noreferrer">${escapeHTML(link[1])} ↗</a>`:escapeHTML(link[1]);}
  if(part.startsWith('**')&&part.endsWith('**'))return `<strong>${escapeHTML(part.slice(2,-2))}</strong>`;
  if(part.startsWith('`')&&part.endsWith('`'))return `<code>${escapeHTML(part.slice(1,-1))}</code>`;
  return escapeHTML(part);
 }).join('');
}
// Hide unfilled template sections, preserving written content and the source snapshot.
function omitEmptySections(markdown){
 const optional=new Set(['感想','印象に残ったところ','感じたこと・考えたこと','好きだった点 / いまいちだった点','お気に入りの曲','メモ','お気に入りの一節・シーン','次に観たい・読みたいもの','批評家スコア']);
 const lines=markdown.replaceAll('\r','').split('\n').filter(line=>!/^\s*(?:[-*+]\s+|\d+\.\s+)?(?:Pitchfork|Metacritic)\s*[:：]\s*$/i.test(line.replace(/\*\*/g,'')));
 const heading=line=>line.match(/^(#{1,6})\s+(.+)$/);
 const hasContent=line=>{
  const text=line.trim().replace(/^>\s*/,'').replace(/^(?:[-*+]\s*|\d+\.\s*)/,'').replace(/^\[[ xX]\]\s*/,'').replace(/\*\*/g,'').trim();
  return !!text&&!/^[-*_]+$/.test(text)&&!heading(text)&&!/^(?:好き|いまいち)\s*[:：]\s*$/.test(text);
 };
 for(let i=lines.length-1;i>=0;i--){
  const h=heading(lines[i]);if(!h||!optional.has(h[2].trim().replace(/\s*[／/]\s*/g,' / ')))continue;
  let end=i+1;while(end<lines.length){const next=heading(lines[end]);if(next&&next[1].length<=h[1].length)break;end++;}
  if(!lines.slice(i+1,end).some(hasContent))lines.splice(i,end-i);
 }
 return lines.join('\n');
}
// Escape source content before rendering. Notion HTML is never executed.
function renderMarkdown(markdown){
 let html='',paragraph=[],list=null,section='';
 const flush=()=>{if(paragraph.length){html+=`<p${section==='synopsis'?' class="synopsis-text"':''}>${paragraph.map(inlineMarkdown).join('<br>')}</p>`;paragraph=[];}};
 const closeList=()=>{if(list){html+=`</${list}>`;list=null;}};
 const lines=omitEmptySections(markdown).split('\n');
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  const trackHeading=line.match(/^(#{1,6})\s+(?:トラックリスト|track\s*list)\s*$/i);
  if(trackHeading){
   flush();closeList();let end=i+1;
   while(end<lines.length){const next=lines[end].match(/^(#{1,6})\s+/);if(next&&next[1].length<=trackHeading[1].length)break;end++;}
   const content=lines.slice(i+1,end);
   const count=content.filter(l=>/^\s*(?:\d+\.\s+|[-*+]\s+)\S/.test(l)).length;
   html+=`<details class="tracklist"><summary>Tracklist · ${count} ${count===1?'track':'tracks'}</summary>${renderMarkdown(content.join('\n'))}</details>`;
   i=end-1;continue;
  }
  if(!line.trim()){flush();closeList();continue;}
  const h=line.match(/^(#{1,6})\s+(.+)$/);
  if(h){flush();closeList();section=h[2].trim()==='概要'?'synopsis':'';const n=h[1].length<=2?3:4;html+=`<h${n}${section==='synopsis'?' class="synopsis-heading"':''}>${inlineMarkdown(h[2])}</h${n}>`;continue;}
  if(/^---+$/.test(line.trim())){flush();closeList();html+='<hr>';continue;}
  const item=line.match(/^\s*(?:([-*])\s+|\d+\.\s+)(.*)$/);
  if(item){flush();const kind=item[1]?'ul':'ol';if(list!==kind){closeList();html+=`<${kind}>`;list=kind;}html+=`<li>${inlineMarkdown(item[2])}</li>`;continue;}
  if(/^>/.test(line)){flush();closeList();const q=line.replace(/^>\s?/,'');if(q.trim())html+=`<blockquote>${inlineMarkdown(q)}</blockquote>`;continue;}
  closeList();paragraph.push(line);
 }
 flush();closeList();return html;
}
function initFilters(){
 const order=['all','映画','音楽','アート','舞台・ライブ','建築','ゲーム','本','その他'];
 filters.innerHTML=order.filter(c=>c==='all'||entries.some(e=>e.category===c)).map(c=>`<button class="filter" data-filter="${escapeHTML(c)}" aria-pressed="false">${categoryNames[c]} <sup></sup></button>`).join('');
 const front=document.querySelector('#category-filters');if(front)front.innerHTML=filters.innerHTML;
 document.querySelector('#collection-scope')?.addEventListener('click',event=>{
  const button=event.target.closest('[data-scope]');if(!button)return;
  collectionScope=button.dataset.scope;displayLimit=12;updateFilterButtons();render();
 });
 const sortPill=document.querySelector('#sort-order');
 sortPill?.addEventListener('click',()=>applySort(sortMode==='shuffle'?'newest':'shuffle'));
 sortPill?.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();applySort(sortMode==='shuffle'?'newest':'shuffle');}});
 updateSortButtons();
 updateFilterButtons();
}
function resetCollectionFilters(){
 search.value='';activeFilters.clear();activeRatings.clear();collectionScope='both';activeMember='all';updateMemberButtons();
 displayLimit=12;sortMode='shuffle';displayEntries=shuffled(registeredEntries);updateSortButtons();updateFilterButtons();updateRatingButtons();render();
}
function updateFilterButtons(){
 document.querySelectorAll('[data-scope]').forEach(button=>{
  const selected=button.dataset.scope===collectionScope;button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));
  const count=entries.filter(e=>matchesRating(e)&&matchesCollectionFilter(e,activeFilters,button.dataset.scope)).length;
  button.querySelector('sup').textContent=pad(count);
 });
 const help=document.querySelector('#scope-help');if(help&&help.textContent!==filterHelp[collectionScope])help.textContent=filterHelp[collectionScope];
 [...filters.querySelectorAll('[data-filter]'),...(document.querySelector('#category-filters')?.querySelectorAll?.('[data-filter]')||[])].forEach(button=>{
  const key=button.dataset.filter,selected=key==='all'?activeFilters.size===0:activeFilters.has(key);
  button.classList.toggle('active',selected);button.setAttribute('aria-pressed',String(selected));
  const count=entries.filter(e=>matchesRating(e)&&matchesCollectionFilter(e,key==='all'?new Set():new Set([key]))).length;
  button.querySelector('sup').textContent=pad(count);
 });
}
function cardMarkup(e){
 const date=collectionDate(e);
 if(document.documentElement.dataset.edition==='floating')return `<article class="object-card"><button class="object-open" data-entry="${e.id}" aria-label="Read the note: ${escapeHTML(e.title)}"><span class="object-index">${pad(entryNumbers.get(e.id))}</span>${coverMarkup(e)}<span class="object-caption"><span class="object-title"${isJapanese(e.title)?' lang="ja"':''}>${escapeHTML(e.title)}</span><span class="object-label">${e.label}${e.member?` · ${escapeHTML(e.member)}`:''}</span><span class="object-rating">${escapeHTML(ratingText(e))}</span></span><span class="hover-label" aria-hidden="true">Open ↗</span></button></article>`;
 return `<article class="object-card"><button class="object-open" data-entry="${e.id}" aria-label="Read the note: ${escapeHTML(e.title)}">${coverMarkup(e)}<div class="card-content"><div class="object-meta"><span>${e.label}</span><span>${date?`${(e.dateLabel||'').replace(/ ON$/,'')||(e.source==='music'?'RELEASED':'EXPERIENCED')} ${formatDate(date)}`:'UNDATED'}</span></div><h3 class="object-title${isJapanese(e.title)?' jp':''}"${isJapanese(e.title)?' lang="ja"':''}>${escapeHTML(e.title)}</h3><p class="object-creator">${escapeHTML(e.creator||'Creator unrecorded')}</p><p class="card-excerpt${e.note?'':' is-empty'}"${isJapanese(e.note)?' lang="ja"':''}>${escapeHTML(e.note||'No note.')}</p><div class="object-bottom"><span class="card-rating">${escapeHTML(ratingText(e))}</span><span class="card-read">Read note <span class="card-arrow" aria-hidden="true">↗</span></span></div></div></button></article>`;
}
function render(append=false,focusAdded=false){
 if(!append)document.querySelector('#load-status').textContent='';
 const q=search.value.trim().normalize('NFKC').toLocaleLowerCase('ja');
 let visible=displayEntries.filter(e=>matchesCollectionFilter(e)&&matchesRating(e)&&(activeMember==='all'||e.member===activeMember)&&(e._search??'').includes(q));
 const shown=visible.slice(0,displayLimit);
 const previousCount=append?grid.children.length:0;
 // Keep existing DOM, image state, reveal state and scroll position when extending.
 if(append)grid.insertAdjacentHTML('beforeend',shown.slice(previousCount).map(cardMarkup).join(''));
 else grid.innerHTML=shown.map(cardMarkup).join('');
 if(!append&&floatingEdition)document.querySelector('#collection-viewport')?.scrollTo({top:0,behavior:'instant'});
 document.querySelector('#result-count').textContent=`${pad(visible.length)} ${visible.length===1?'OBJECT':'OBJECTS'} / ${collectionScope==='both'?'ALL':collectionScope==='formative'?'FORMATIVE':'COLLECTION'}${q||activeFilters.size||activeRatings.size?' / FILTERED':''}`;
 document.querySelector('#empty-state').hidden=visible.length>0;
 const more=document.querySelector('#load-more');more.hidden=shown.length>=visible.length;more.innerHTML=`Load more <span class="remaining-count">${visible.length-shown.length} remaining</span><span aria-hidden="true">↓</span>`;
 document.querySelector('#shown-count').textContent=visible.length?`${shown.length} / ${visible.length} RECORDS`:'';
 if(append){
  document.querySelector('#load-status').textContent=`${shown.length-previousCount} more records added. Showing ${shown.length} of ${visible.length}.`;
  // Continue keyboard reading at the newly inserted content without scrolling.
  if(focusAdded)grid.children[previousCount]?.querySelector('button').focus({preventScroll:true});
 }
 if(autoMoreObserver)queueAutoMore();
}
function loadNextRecords(focusAdded=false){
 if(document.querySelector('#load-more').hidden)return;
 displayLimit+=12;render(true,focusAdded);
}
function queueAutoMore(){
 if(autoMoreFrame)return;
 autoMoreFrame=requestAnimationFrame(()=>{
  autoMoreFrame=0;
  if(document.hidden||document.querySelector('dialog[open]')||document.querySelector('#load-more').hidden)return;
  const bounds=document.querySelector('.load-more-wrap').getBoundingClientRect();
  if(bounds.top<=innerHeight+900&&bounds.bottom>=0)loadNextRecords();
 });
}
function detailSources(e){
 const links=Object.entries(e.links).filter(([,u])=>safeURL(u));
 const scores=new Map(),extraFacts=[];
 const scoreText=(label,value)=>{
  const text=String(value??'').trim();if(!text)return '';
  const n=text.match(/^(\d+(?:\.\d+)?)(?:\s*(%|\/\s*\d+))?(.*)$/);
  if(!n)return text;
  const unit=n[2]||(label.startsWith('Rotten Tomatoes')?'%':label==='Metacritic'?'/ 100':'/ 10');
  return `${n[1]}${unit==='%'?'%':' '+unit}${n[3]}`;
 };
 for(const[label,value]of Object.entries(e.scores||{})){const text=scoreText(label,value);if(text)scores.set(label,text);}
 const body=[],review=[];let sectionLevel=0;
 for(const line of (e.body||'').replaceAll('\r','').split('\n')){
  const heading=line.match(/^(#{1,6})\s+(.+)$/);
  if(heading&&sectionLevel&&heading[1].length<=sectionLevel)sectionLevel=0;
  if(heading&&heading[2].trim()==='批評家スコア'){sectionLevel=heading[1].length;continue;}
  (sectionLevel?review:body).push(line);
 }
 for(const line of review){
  for(const[,label,url]of line.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s]+)\)/g)){
   if(!safeURL(url))continue;
   const host=new URL(url).hostname.replace(/^www\./,'');
   const name=host==='pitchfork.com'?'Pitchfork':host==='metacritic.com'?'Metacritic':host==='rottentomatoes.com'?'Rotten Tomatoes':label;
   if(!links.some(([,u])=>safeURL(u)===safeURL(url)))links.push([name,url]);
  }
  const text=line.replace(/^\s*(?:[-*]\s+|>\s*)/,'').replace(/\[([^\]]+)\]\(https?:\/\/[^\s]+\)/g,'$1').replace(/\*\*/g,'').trim();
  if(!text||/^[-*_]+$/.test(text)||/^出典\s*[:：]/.test(text))continue;
  const score=text.match(/^(Pitchfork|Metacritic|Rotten Tomatoes)([^:：]*)[:：]\s*(.*)$/);
  if(score){
   const name=score[1]==='Rotten Tomatoes'&&/オーディエンス|audience/i.test(score[2])?'Rotten Tomatoes / Audience':score[1];
   const value=scoreText(name,score[3]);if(value)scores.set(name,value);continue;
  }
  const fact=text.match(/^([^:：]+)[:：]\s*(.+)$/);
  if(fact)extraFacts.push([fact[1]==='参照日'?'SCORES CHECKED ON':fact[1]==='プラットフォーム'?'PLATFORM':fact[1],fact[2]]);
  else if(!/^#/.test(text))extraFacts.push(['REVIEW NOTE',text]);
 }
 return {links,body:body.join('\n'),reviewFacts:[...scores,...extraFacts]};
}

function workKey(e){return `${e.category}|${String(e.title||'').trim().replace(/^(?:\(\S{1,8}\)|（[^）]{1,8}）)\s*/,'').toLowerCase()}`}
const MEMBER_COLORS={Naoki:'#FF4D00',Toshi:'#2563EB',Ryota:'#0E9F6E',Ryusei:'#7C3AED'};
const memberColor=m=>MEMBER_COLORS[m]||'#6B7280';
function ratingBarMarkup(r){
 if(typeof r.rating!=='number')return '';
 const pct=Math.max(0,Math.min(100,r.rating*10));
 return `<span class="rating-bar" role="img" aria-label="Rating ${escapeHTML(ratingText(r))}"><span class="rating-fill" style="width:${pct}%;background:${memberColor(r.member)}"></span><span class="rating-grid"></span></span>`;
}
function sameWorkReviews(e){
 const group=entries.filter(item=>workKey(item)===workKey(e));
 if(group.length<2)return null;
 const rank=m=>{const i=['Naoki','Toshi','Ryota','Ryusei'].indexOf(m);return i<0?99:i};
 return [e,...group.filter(item=>item.id!==e.id).sort((a,b)=>rank(a.member)-rank(b.member))];
}
function memberReviewMarkup(r){
 const {body}=detailSources(r);
 return `<article class="member-review"><header class="member-review-head"><span class="member-review-name">${escapeHTML(r.member||'Unknown member')}</span><span class="member-review-rating">${escapeHTML(ratingText(r))}${isFormative(r)?'<span class="formative-badge">Formative</span>':''}</span></header>${typeof r.rating==='number'?`<div class="rating-row">${ratingBarMarkup(r)}</div>`:''}<p class="detail-note${r.note?'':' note-empty'}"${jaLang(r.note)}>${r.note?escapeHTML(r.note):'No note has been recorded yet.'}</p>${r.registeredDate?`<p class="detail-registered">Registered ${escapeHTML(formatDate(r.registeredDate))}</p>`:''}${body?`<div class="member-review-body"${jaLang(body)}>${renderMarkdown(body)}</div>`:''}</article>`;
}
let currentDetailId=null;
function renderDetail(e){
 currentDetailId=e.id;
 const reviews=sameWorkReviews(e)||[e];
 const facts=[[e.dateLabel||(e.source==='music'?'RELEASED ON':'EXPERIENCED ON'),formatDate(collectionDate(e))]];
 if(e.format)facts.push(['FORMAT',e.format]);
 const {links,body,reviewFacts}=detailSources(e);
 const checkedOn=reviewFacts.filter(([k])=>k==='SCORES CHECKED ON').map(([,v])=>v);
 facts.push(...reviewFacts.filter(([k])=>k!=='SCORES CHECKED ON'));
 const scoreContext=checkedOn.length?`<span class="score-context">Checked ${checkedOn.map(v=>escapeHTML(formatDate(v))).join(', ')}. Scores may change.</span>`:'';
 document.querySelector('#detail-content').innerHTML=`<div class="detail-layout"><div class="detail-visual">${coverMarkup(e,true)}</div><div class="detail-body"><h2 id="detail-title" class="${isJapanese(e.title)?'jp':''}"${jaLang(e.title)}>${escapeHTML(e.title)}</h2>${e.originalTitle?.trim() && e.originalTitle.trim()!==e.title?`<p class="original-title"${jaLang(e.originalTitle)}>${escapeHTML(e.originalTitle)}</p>`:''}<p class="detail-creator"${jaLang(e.creator)}>${escapeHTML(e.creator||'Creator unrecorded')}</p><div class="detail-tags">${e.tags.map(t=>`<span>${escapeHTML(t)}</span>`).join('')}</div><dl class="detail-facts">${facts.map(([k,v])=>`<div><dt>${escapeHTML(k)}</dt><dd>${escapeHTML(v)}</dd></div>`).join('')}</dl><div class="source-links">${links.map(([k,u])=>`<a href="${escapeHTML(safeURL(u))}" target="_blank" rel="noopener noreferrer">${k==='リンク'?'Listen online':escapeHTML(k)} ↗</a>`).join('')}</div></div></div>${`<section class="member-reviews"><h3 class="member-reviews-heading">MEMBER REVIEWS</h3>${reviews.map(memberReviewMarkup).join('')}</section>`}${scoreContext?`<p class="detail-disclaimer">${scoreContext}</p>`:''}`;
 updateDetailNav(e);
 // Every work starts at the top of the popup, on open and on
 // paging alike (2026-12-28). A cancelled drag re-renders the
 // same work and restores its scroll after this reset.
 document.querySelector('#detail-content').scrollTop=0;
}
function showEntry(id,button=null){
 if(detailDialog.open)return;
 const e=entries.find(item=>item.id===id);if(!e)return;
 renderDetail(e);
 const reveal=()=>openArchiveDialog(detailDialog,button);
 if(floatingEdition&&typeof detailArtworkTransition!=='undefined')detailArtworkTransition.open(detailDialog,button,reveal);
 else reveal();
}
// A horizontal swipe steps through the collection in the order currently
// on screen: the open detail slides out and the next one slides in.
// Transform only, never opacity: fading the content out exposed the
// popup's empty paper ground and read as the background flashing white.
function detailNavList(){
 const q=search.value.trim().normalize('NFKC').toLocaleLowerCase('ja');
 const seen=new Set(),list=[];
 for(const e of displayEntries){
  if(!matchesCollectionFilter(e)||!matchesRating(e)||(activeMember!=='all'&&e.member!==activeMember))continue;
  if(!(e._search??'').includes(q))continue;
  const key=workKey(e);if(seen.has(key))continue;seen.add(key);list.push(e);
 }
 return list;
}
// Bare chevrons at the popup's left/right edges (no frame, matching
// the bare close glyph) plus a quiet position readout below the
// popup: paging is visible at a glance, swipe still works.
// First/last work: that side's chevron dims and disables (no wrap,
// as before).
function updateDetailNav(e){
 const prev=document.querySelector('.detail-step-prev');
 const next=document.querySelector('.detail-step-next');
 const pos=document.querySelector('.detail-position');
 if(!prev||!next||!pos)return;
 const list=detailNavList(),index=list.findIndex(item=>item.id===e.id);
 const show=index>=0&&list.length>1;
 prev.hidden=next.hidden=pos.hidden=!show;
 if(!show)return;
 prev.disabled=index<=0;
 next.disabled=index>=list.length-1;
 pos.textContent=`${index+1} / ${list.length}`;
 // Warm the neighbours' covers so a slide never waits on decode.
 for(const item of [list[index-1],list[index+1]]){
  if(item?.cover){const img=new Image();img.decoding='async';img.src=item.cover;}
 }
}
// Stepping lights the chevron on the side moved toward, briefly, in orange.
let glowTimer=0;
function glowSwipeHint(dir){
 detailDialog.classList.remove('glow-l','glow-r');
 void detailDialog.offsetWidth;
 detailDialog.classList.add(dir>0?'glow-r':'glow-l');
 clearTimeout(glowTimer);glowTimer=setTimeout(()=>detailDialog.classList.remove('glow-l','glow-r'),360);
}
// Whole-popup slide paging: the sheet (frame + content) slides
// as one piece. The outgoing sheet is cloned as a visual-only
// layer, the real sheet renders the incoming work and slides in
// beside it, following the finger during a drag. The backdrop
// scrim and the bottom bar never move. Cancelling a drag
// re-renders the original work and restores its scroll.
const SLIDE_GAP=24,SLIDE_EASE='cubic-bezier(.22,1,.36,1)';
let detailStepping=false,detailSlide=null;
function detailSheet(){return detailDialog.querySelector('.detail-sheet:not(.detail-sheet-outgoing)');}
function slideReduced(){return matchMedia('(prefers-reduced-motion: reduce)').matches;}
function setupDetailSlide(dir){
 const list=detailNavList(),index=list.findIndex(e=>e.id===currentDetailId);
 if(index<0)return null;
 const next=list[index+dir];if(!next)return null;
 const sheet=detailSheet(),content=document.querySelector('#detail-content');
 const prevEntry=list[index],prevScroll=content.scrollTop;
 const clone=sheet.cloneNode(true);
 clone.classList.add('detail-sheet-outgoing');
 clone.setAttribute('aria-hidden','true');clone.inert=true;
 const cloneContent=clone.querySelector('#detail-content');
 clone.querySelectorAll('[id]').forEach(node=>node.removeAttribute('id'));
 if(cloneContent)cloneContent.scrollTop=prevScroll;
 detailDialog.insertBefore(clone,sheet);
 renderDetail(next);content.scrollTop=0;
 const width=sheet.getBoundingClientRect().width;
 const slide={dir,clone,sheet,width,prevEntry,prevScroll,dx:0,animations:[]};
 detailSlide=slide;detailStepping=true;
 positionDetailSlide(0);
 return slide;
}
function positionDetailSlide(dx){
 const slide=detailSlide;if(!slide)return;
 slide.dx=dx;
 const span=slide.width+SLIDE_GAP;
 slide.clone.style.transform=`translateX(${dx}px)`;
 slide.sheet.style.transform=`translateX(${dx+slide.dir*span}px)`;
}
function teardownDetailSlide(commit){
 const slide=detailSlide;if(!slide)return;
 slide.animations.forEach(a=>a.cancel());
 slide.clone.remove();
 slide.sheet.style.transform='';
 slide.sheet.classList.remove('detail-dragging');
 if(!commit){
  renderDetail(slide.prevEntry);
  document.querySelector('#detail-content').scrollTop=slide.prevScroll;
 }
 detailSlide=null;detailStepping=false;
}
function cancelDetailSlide(){if(detailSlide)teardownDetailSlide(true);}
function animateDetailSlide(commit,velocity=0){
 const slide=detailSlide;if(!slide)return Promise.resolve();
 const span=slide.width+SLIDE_GAP;
 const fromOut=slide.dx,fromIn=slide.dx+slide.dir*span;
 const toOut=commit?-slide.dir*span:0,toIn=commit?0:slide.dir*span;
 const distance=Math.abs(toOut-fromOut);
 const duration=Math.max(180,Math.min(340,Math.round(distance/Math.max(1.6,Math.abs(velocity)||1.6))));
 const options={duration,easing:SLIDE_EASE,fill:'forwards'};
 const a=slide.clone.animate([{transform:`translateX(${fromOut}px)`},{transform:`translateX(${toOut}px)`}],options);
 const b=slide.sheet.animate([{transform:`translateX(${fromIn}px)`},{transform:`translateX(${toIn}px)`}],options);
 slide.animations=[a,b];
 return Promise.allSettled([a.finished,b.finished]).then(()=>{
  if(detailSlide===slide)teardownDetailSlide(commit);
 });
}
function stepDetail(dir){
 if(!detailDialog.open||!currentDetailId||detailStepping)return;
 const list=detailNavList(),index=list.findIndex(e=>e.id===currentDetailId);
 if(index<0||!list[index+dir])return;
 glowSwipeHint(dir);
 if(slideReduced()||!detailSheet()?.animate){
  renderDetail(list[index+dir]);
  document.querySelector('#detail-content').scrollTop=0;
  return;
 }
 if(setupDetailSlide(dir))animateDetailSlide(true);
}
if(detailDialog){
 document.querySelector('.detail-step-prev')?.addEventListener('click',()=>stepDetail(-1));
 document.querySelector('.detail-step-next')?.addEventListener('click',()=>stepDetail(1));
 // Drag: horizontal intent locks the slide; vertical keeps
 // scrolling the content natively (touch-action: pan-y).
 let drag=null,suppressClick=false;
 detailDialog.addEventListener('pointerdown',event=>{
  if(detailStepping||event.button>0&&event.pointerType==='mouse')return;
  const sheet=detailSheet();
  if(!sheet||!sheet.contains(event.target))return;
  if(event.target.closest('a,button,input,select,textarea,summary'))return;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY,locked:false,dir:0,edge:false,moves:[{t:event.timeStamp,x:event.clientX}]};
 },{passive:true});
 detailDialog.addEventListener('pointermove',event=>{
  if(!drag||event.pointerId!==drag.id)return;
  const dx=event.clientX-drag.x,dy=event.clientY-drag.y;
  drag.moves.push({t:event.timeStamp,x:event.clientX});
  if(drag.moves.length>6)drag.moves.shift();
  if(!drag.locked){
   if(Math.abs(dx)<10||Math.abs(dx)<Math.abs(dy)*1.2){
    if(Math.abs(dy)>14)drag=null;
    return;
   }
   drag.locked=true;drag.dir=dx<0?1:-1;
   if(slideReduced()){drag=null;return;}
   const list=detailNavList(),index=list.findIndex(e=>e.id===currentDetailId);
   drag.edge=!list[index+drag.dir];
   if(!drag.edge&&!setupDetailSlide(drag.dir)){drag=null;return;}
   detailSheet()?.classList.add('detail-dragging');
   try{detailDialog.setPointerCapture(event.pointerId);}catch{}
  }
  if(drag.edge){
   // First/last work: rubber-band resistance, no incoming sheet.
   const sheet=detailSheet();
   if(sheet)sheet.style.transform=`translateX(${dx*.32}px)`;
  }else{
   // Dragging back past the start point resists instead of
   // revealing the other side.
   const clamped=drag.dir>0?Math.min(0,dx):Math.max(0,dx);
   const resisted=clamped+(dx-clamped)*.25;
   positionDetailSlide(resisted);
  }
 },{passive:true});
 const endDrag=(event,cancelled)=>{
  if(!drag||event.pointerId!==drag.id)return;
  const wasLocked=drag.locked,dir=drag.dir,edge=drag.edge;
  const dx=event.clientX-drag.x;
  const moves=drag.moves,last=moves[moves.length-1],first=moves[0];
  const velocity=last&&first&&last.t>first.t?(last.x-first.x)/(last.t-first.t):0;
  drag=null;
  if(!wasLocked)return;
  suppressClick=true;setTimeout(()=>{suppressClick=false;},350);
  detailSheet()?.classList.remove('detail-dragging');
  if(edge){
   const sheet=detailSheet();
   if(sheet?.animate){
    const from=dx*.32;
    const a=sheet.animate([{transform:`translateX(${from}px)`},{transform:'translateX(0px)'}],{duration:260,easing:SLIDE_EASE});
    a.finished.finally(()=>{sheet.style.transform='';});
   }else if(sheet)sheet.style.transform='';
   return;
  }
  const commit=!cancelled&&(Math.abs(dx)>=64||Math.abs(velocity)>=.45&&Math.sign(velocity)===-dir);
  if(commit)glowSwipeHint(dir);
  animateDetailSlide(commit,velocity);
 };
 detailDialog.addEventListener('pointerup',event=>endDrag(event,false));
 detailDialog.addEventListener('pointercancel',event=>endDrag(event,true));
 detailDialog.addEventListener('click',event=>{
  if(suppressClick){event.preventDefault();event.stopPropagation();}
 },true);
 detailDialog.addEventListener('dragstart',event=>event.preventDefault());
 detailDialog.addEventListener('wheel',event=>{
  const content=document.querySelector('#detail-content');
  if(!content||!content.contains(event.target)){event.preventDefault();return;}
  const atTop=content.scrollTop<=0,atBottom=content.scrollTop>=content.scrollHeight-content.clientHeight-1;
  if((event.deltaY<0&&atTop)||(event.deltaY>0&&atBottom))event.preventDefault();
 },{passive:false});
 detailDialog.addEventListener('touchmove',event=>{
  const content=document.querySelector('#detail-content');
  if(!content||!content.contains(event.target))event.preventDefault();
 },{passive:false});
 detailDialog.addEventListener('keydown',event=>{
  if(event.key==='ArrowRight')stepDetail(1);
  else if(event.key==='ArrowLeft')stepDetail(-1);
 });
}
function renderFavorites(){
}
function onFilterClick(event){
 const b=event.target.closest('[data-filter]');if(!b)return;
 const key=b.dataset.filter;
 if(key==='all'){activeFilters.clear();}
 else if(activeFilters.has(key))activeFilters.delete(key);
 else activeFilters.add(key);
 displayLimit=12;updateFilterButtons();updateRatingButtons();render();
}
filters.addEventListener('click',onFilterClick);
search.addEventListener('input',()=>{displayLimit=12;render();});
document.querySelector('#load-more').addEventListener('click',()=>loadNextRecords(true));
document.addEventListener('click',event=>{const b=event.target.closest('[data-entry]');if(b)showEntry(b.dataset.entry,b);});
document.querySelector('#reset-search').addEventListener('click',()=>{resetCollectionFilters();const menu=document.querySelector('#menu-dialog');if(menu&&!menu.open)openArchiveDialog(menu);search.focus();});
for(const id of ['about-open','credits-open'])document.getElementById(id)?.addEventListener('click',()=>{if(floatingEdition&&id==='about-open')return;openArchiveDialog(aboutDialog);});
document.querySelectorAll('dialog').forEach(dialog=>{
 dialog.querySelector('.dialog-close').addEventListener('click',()=>closeArchiveDialog(dialog));
 let backdropStart=false;
 const outside=event=>{const r=dialog.getBoundingClientRect();return event.target===dialog&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom);};
 dialog.addEventListener('pointerdown',event=>{backdropStart=dialog!==detailDialog&&outside(event);});
 dialog.addEventListener('click',event=>{if(backdropStart&&outside(event))closeArchiveDialog(dialog);backdropStart=false;});
 dialog.addEventListener('cancel',event=>{if(floatingEdition){event.preventDefault();closeArchiveDialog(dialog);}});
 dialog.addEventListener('close',()=>{if(typeof detailArtworkTransition!=='undefined')detailArtworkTransition.cancel(dialog);if(!document.querySelector('dialog[open]'))document.body.style.overflow='';});
 new MutationObserver(()=>{if(dialog.open)document.body.style.overflow='hidden';}).observe(dialog,{attributes:true,attributeFilter:['open']});
});
document.addEventListener('keydown',event=>{if(event.key==='/'&&!document.querySelector('dialog[open]')&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)){event.preventDefault();search.focus();search.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}});
document.addEventListener('error',event=>{const img=event.target;if(img.tagName!=='IMG'||!img.closest('.cover-photo'))return;const card=img.closest('.cover-photo');card.classList.add('image-unavailable','cover-typographic',`palette-${card.dataset.palette||'other'}`);card.classList.remove('cover-photo');img.remove();const eyebrow=document.createElement('span');eyebrow.className='cover-index';eyebrow.textContent=card.dataset.label||'';const label=document.createElement('span');label.className='real-cover-title';label.textContent=img.alt.replace(/ — cover artwork$/,'');const creator=document.createElement('span');creator.className='cover-creator';creator.textContent=card.dataset.creator||'';card.append(eyebrow,label,creator);},true);
function updateMemberButtons(){
 document.querySelectorAll('[data-member]').forEach(b=>{const s=b.dataset.member===activeMember;b.classList.toggle('active',s);b.setAttribute('aria-pressed',String(s));});
}
function initMemberFilters(){
 const box=document.querySelector('#member-filters');if(!box)return;
 const members=[...new Set(['Naoki','Toshi','Ryota','Ryusei',...entries.map(e=>e.member).filter(Boolean)])];
 box.innerHTML=['all',...members].map(m=>`<button class="filter" data-member="${escapeHTML(m)}" aria-pressed="false">${m==='all'?'All members':escapeHTML(m)}</button>`).join('');
 box.addEventListener('click',event=>{const b=event.target.closest('[data-member]');if(!b)return;activeMember=b.dataset.member;displayLimit=12;updateMemberButtons();render();});
 updateMemberButtons();
}
initFilters();initRatingFilters();initMemberFilters();renderFavorites();render();
if('IntersectionObserver' in window){
 document.documentElement.classList.add('auto-load-ready');
 autoMoreObserver=new IntersectionObserver(items=>{if(items.some(item=>item.isIntersecting))queueAutoMore();},{rootMargin:'0px 0px 900px 0px'});
 autoMoreObserver.observe(document.querySelector('.load-more-wrap'));
 document.querySelector('#collection-viewport')?.addEventListener('scroll',queueAutoMore,{passive:true});
 document.querySelectorAll('dialog').forEach(dialog=>dialog.addEventListener('close',queueAutoMore));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)queueAutoMore();});
}
// A small back-to-top button appears once the end of the collection is
// reached with everything shown.
const topButton=document.querySelector('#collection-top');
if(topButton){
 const vp=document.querySelector('#collection-viewport');
 const syncTopButton=()=>topButton.classList.toggle('show',vp.scrollTop>=vp.scrollHeight-vp.clientHeight-2&&document.querySelector('#load-more').hidden);
 vp.addEventListener('scroll',syncTopButton,{passive:true});
 new MutationObserver(syncTopButton).observe(document.querySelector('#load-more'),{attributes:true,attributeFilter:['hidden']});
 topButton.addEventListener('click',()=>{
  if(document.querySelector('.collection-windowed'))vp.scrollTo({top:0,behavior:'smooth'});
  else document.querySelector('#collection').scrollIntoView({behavior:'smooth'});
 });
}
document.querySelectorAll('[data-snapshot-date]').forEach(item=>item.textContent=ARCHIVE.snapshotDate);
if(document.querySelector('#archive-total'))document.querySelector('#archive-total').textContent=`${pad(entries.length)} OBJECTS / 02 COLLECTIONS`;

// site menu (hamburger)
(()=>{const btn=document.querySelector('#site-menu-open'),drawer=document.querySelector('#site-menu-dialog'),bd=document.querySelector('#site-menu-backdrop');if(!btn||!drawer||!bd)return;
const open=()=>{bd.hidden=false;requestAnimationFrame(()=>{drawer.classList.add('open');bd.classList.add('open');});drawer.setAttribute('aria-hidden','false');btn.setAttribute('aria-expanded','true');document.body.classList.add('menu-open');if(window.__lockScroll)window.__lockScroll();};
const close=()=>{drawer.classList.remove('open');bd.classList.remove('open');drawer.setAttribute('aria-hidden','true');btn.setAttribute('aria-expanded','false');document.body.classList.remove('menu-open');if(window.__unlockScroll)window.__unlockScroll();setTimeout(()=>{bd.hidden=true;},350);};
window.__closeSiteMenu=close;
btn.addEventListener('click',open);
drawer.querySelector('.dialog-close').addEventListener('click',close);
bd.addEventListener('click',close);
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&drawer.classList.contains('open'))close();});})();

// request list (anonymous form responses, published sheet)
(()=>{const boxes=[document.querySelector('#request-list'),document.querySelector('#drawer-request-list')].filter(Boolean);if(!boxes.length)return;const box={set innerHTML(v){boxes.forEach(b=>b.innerHTML=v);}};
const SHEET_ID='16Rh2NrxfmdW1OxxpOysF7tJ8h5jXgdgT7ClIRESi43A';
window.__loadRequests=()=>fetch(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:json&t=${Date.now()}`)
.then(r=>r.text()).then(txt=>{
 const json=JSON.parse(txt.slice(txt.indexOf('{'),txt.lastIndexOf('}')+1));
 const rows=(json.table.rows||[]).map(r=>(r.c||[]).map(c=>c?(c.f||c.v||''):'')).filter(r=>r[1]&&r[1]!=='作品名');
 if(!rows.length){box.innerHTML='<p class="request-empty">No requests yet.</p>';return;}
 box.innerHTML=rows.reverse().map(r=>`<article class="request-card"><div class="object-meta"><span>${escapeHTML(r[3]||'Request')}</span><span>${escapeHTML(String(r[0]).slice(0,10))}</span></div><h4>${escapeHTML(r[1])}</h4>${r[2]?`<p class="request-creator">${escapeHTML(r[2])}</p>`:''}${r[4]?`<p class="request-note">${escapeHTML(r[4])}</p>`:''}</article>`).join('');
}).catch(()=>{box.innerHTML='<p class="request-empty">Could not load requests.</p>';});window.__loadRequests();})();

// request page open/close
(()=>{const page=document.querySelector('#request-page');if(!page)return;
const open=()=>{if(window.__closeSiteMenu)window.__closeSiteMenu();page.hidden=false;document.body.classList.add('request-open');if(window.__lockScroll)window.__lockScroll();};
const close=()=>{page.hidden=true;document.body.classList.remove('request-open');if(window.__unlockScroll)window.__unlockScroll();};
document.querySelector('#request-link')?.addEventListener('click',open);
document.querySelector('#request-top')?.addEventListener('click',open);
document.querySelector('#request-back')?.addEventListener('click',close);
page.addEventListener('click',e=>{if(e.target===page)close();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!page.hidden)close();});})();

// scroll lock + inline request form
(()=>{let locked=0,savedY=0;
window.__lockScroll=()=>{if(locked++>0)return;savedY=window.scrollY;document.body.style.position='fixed';document.body.style.top=`-${savedY}px`;document.body.style.left='0';document.body.style.right='0';document.body.style.width='100%';};
window.__unlockScroll=()=>{if(--locked>0)return;locked=0;document.body.style.position='';document.body.style.top='';document.body.style.left='';document.body.style.right='';document.body.style.width='';const y=savedY;const de=document.documentElement;const prev=de.style.scrollBehavior;de.style.scrollBehavior='auto';window.scrollTo(0,y);requestAnimationFrame(()=>{if(Math.abs(window.scrollY-y)>1)window.scrollTo(0,y);de.style.scrollBehavior=prev;});};
const block=e=>{if(!e.target.closest('.request-card-wrap,.site-menu-drawer'))e.preventDefault();};
document.addEventListener('touchmove',e=>{if(document.body.classList.contains('menu-open')||document.body.classList.contains('request-open'))block(e);},{passive:false});
document.addEventListener('wheel',e=>{if(document.body.classList.contains('menu-open')||document.body.classList.contains('request-open'))block(e);},{passive:false});})();
(()=>{const form=document.querySelector('#request-form');if(!form)return;
form.addEventListener('submit',async e=>{e.preventDefault();
const status=document.querySelector('#request-form-status');const btn=form.querySelector('button[type=submit]');
const fd=new FormData();
fd.append('entry.1020203456',form.title.value.trim());
if(form.creator.value.trim())fd.append('entry.1866488749',form.creator.value.trim());
if(form.category.value)fd.append('entry.1774727169',form.category.value);
if(form.note.value.trim())fd.append('entry.1210298231',form.note.value.trim());
btn.disabled=true;status.textContent='Sending…';
try{await fetch('https://docs.google.com/forms/d/e/1FAIpQLScU4OlqkGbWOySv8Ej7GceVBOC5BraHeIrUTpXQIrKdsQzEgA/formResponse',{method:'POST',mode:'no-cors',body:fd});
status.textContent='Thank you. Your request has been received.';form.reset();
setTimeout(()=>{if(window.__loadRequests)window.__loadRequests();},4000);
}catch(_){status.textContent='Could not send. Please try again.';}
btn.disabled=false;});})();
