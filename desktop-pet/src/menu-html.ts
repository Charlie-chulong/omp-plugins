export const PET_MENU_HTML = String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-omp-pet-menu'; base-uri 'none'; form-action 'none'">
<style>
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent;user-select:none}
body{padding:10px;font:13px/1.4 'Segoe UI',sans-serif}
body.context{padding:6px}
main{width:100%;max-height:100%;overflow:auto;scrollbar-width:thin;scrollbar-color:var(--control) transparent;
 padding:5px;border:1px solid var(--border);border-radius:10px;background:var(--surface);color:var(--foreground);
 box-shadow:0 3px 9px #0003}
main.measuring{width:max-content;min-width:192px;max-width:360px;max-height:none}
.context main.measuring{min-width:236px}
hr{height:1px;border:none;background:var(--border);margin:3px 7px}
button{display:flex;align-items:center;gap:12px;width:100%;min-height:32px;padding:6px 10px;border:0;
 border-radius:7px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.context button{min-height:28px;padding:4px 10px}
button span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button.session{gap:7px}
button.session i{flex:none;width:8px;height:8px;border-radius:50%;box-shadow:inset 0 0 0 1px #10162b24}
button.session small{flex:none;max-width:46%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;
 padding:2px 6px;background:var(--control);border-radius:8px;font-size:11px;font-variant-numeric:tabular-nums}
main>button[aria-checked=true]::after{content:'';width:5px;height:10px;border:solid var(--accent);border-width:0 2px 2px 0;transform:translateY(-1px) rotate(45deg)}
button.danger{color:var(--danger)}
button:hover,button:focus-visible{background:var(--raised)}
button:focus-visible{outline:1px solid var(--accent);outline-offset:-1px}
button:active{background:var(--control)}
.seg{display:grid;grid-template-columns:40px minmax(0,1fr);gap:4px;align-items:center;min-height:32px}
.seg-label{padding-left:8px;white-space:nowrap;color:var(--foregroundMuted)}
.seg-track{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);gap:2px;
 padding:2px;border-radius:99px;background:var(--raised)}
.seg-track button{min-height:24px;padding:2px 4px;border-radius:99px;text-align:center}
.seg-track button:hover{background:var(--control)}
.seg-track button[aria-checked=true]{background:color-mix(in srgb,var(--accent) 18%,var(--surface));
 box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 65%,transparent);font-weight:600}
.seg-track button:active{transform:scale(.97)}
</style></head><body><main role="menu"></main>
<script nonce="omp-pet-menu">
document.addEventListener('DOMContentLoaded',()=>{
 'use strict';
 const bridge=window.petMenu, menu=document.querySelector('main');
 let revision, sessionVisit, buttons=[];
 bridge.onState(state=>{
   const {theme,fontFamily,groups}=state;
   document.documentElement.style.colorScheme=theme.mode;
   for(const key of ['surface','raised','control','border','foreground','foregroundMuted','accent','danger']){
     menu.style.setProperty('--'+key,theme[key]);
   }
   document.body.style.fontFamily=fontFamily?fontFamily+', "Segoe UI", sans-serif':'';
   if(revision!==state.revision){
     const refresh=state.sessionVisit&&sessionVisit===state.sessionVisit;
     const focused=refresh&&document.activeElement?.dataset.id, scroll=refresh?menu.scrollTop:0;
     sessionVisit=state.sessionVisit;
     document.body.classList.toggle('context',!sessionVisit);
     revision=state.revision;
     menu.replaceChildren();
     buttons=[];
     groups.forEach((group,index)=>{
       if(index)menu.append(document.createElement('hr'));
       let segment, track;
       for(const item of group){
         if(item.segment&&item.segment!==segment){
           const row=document.createElement('div'), heading=document.createElement('span');
           row.className='seg';
           row.setAttribute('role','radiogroup');
           row.setAttribute('aria-label',item.segment);
           heading.className='seg-label';
           heading.textContent=item.segment;
           track=document.createElement('div');
           track.className='seg-track';
           row.append(heading,track);
           menu.append(row);
         }
         segment=item.segment;
         const button=document.createElement('button'), label=document.createElement('span');
         button.tabIndex=-1;
         button.dataset.id=item.id;
         button.setAttribute('role',segment||item.radio?'menuitemradio':item.checked===undefined?'menuitem':'menuitemcheckbox');
         if(segment||item.checked!==undefined)button.setAttribute('aria-checked',String(!!item.checked));
         if(segment)button.setAttribute('aria-label',item.label);
         if(item.danger)button.className='danger';
         label.textContent=segment&&item.shortLabel||item.label;
         button.title=!segment&&item.detail?item.label+' · '+item.detail:item.label;
         if(item.dot){
           button.classList.add('session');
           const dot=document.createElement('i');
           dot.style.backgroundColor=item.dot;
           button.append(dot);
         }
         button.append(label);
         if(item.detail){
           const detail=document.createElement('small');
           detail.textContent=item.detail;
           button.append(detail);
         }
         button.onclick=()=>bridge.send('select',item.id,state.revision);
         (segment?track:menu).append(button);
         buttons.push(button);
       }
     });
     menu.scrollTop=scroll;
     if(focused)buttons.find(b=>b.dataset.id===focused)?.focus();
   }
   const scrollTop=menu.scrollTop;
   menu.classList.add('measuring');
   const rect=menu.getBoundingClientRect();
   menu.classList.remove('measuring');
   menu.scrollTop=scrollTop;
   bridge.send('size',Math.ceil(rect.width+2*rect.x),Math.ceil(rect.height+2*rect.y),revision);
 });
 document.addEventListener('keydown',event=>{
   if(event.key==='Escape'||event.key==='Tab'){
     event.preventDefault();
     bridge.send('hide',revision);
     return;
   }
   const index=buttons.indexOf(document.activeElement), count=buttons.length;
   if(!count)return;
   let next;
   switch(event.key){
     case 'Home':next=0;break;
     case 'End':next=count-1;break;
     case 'ArrowRight':
     case 'ArrowDown':next=(index+1)%count;break;
     case 'ArrowLeft':
     case 'ArrowUp':next=index<=0?count-1:index-1;break;
     default:return;
   }
   event.preventDefault();
   buttons[next].focus();
 });
 document.addEventListener('pointerdown',event=>{if(!menu.contains(event.target))bridge.send('hide',revision)});
 document.addEventListener('contextmenu',event=>event.preventDefault());
 bridge.send('ready');
},{once:true});
</script></body></html>`;
