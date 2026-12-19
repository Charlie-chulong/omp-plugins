import { createPetBubbleController } from "./bubble.js";
import { PET_STATUS_COLORS } from "./session-model.js";
import { stageTransform } from "./stage-geometry.js";
import { createWorkChatter } from "./work-chatter.js";

// Static document. All activity, including permission prompts, enters as text via the isolated bridge.
export const PET_STAGE_HTML = String.raw`<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-omp-pet-stage'; connect-src 'none'; object-src 'none'; base-uri 'none'; frame-src 'none'; form-action 'none'">
<style>
:root{--out:cubic-bezier(.23,1,.32,1)}
*{box-sizing:border-box;scrollbar-width:thin;scrollbar-color:var(--foregroundMuted) transparent}
[hidden]{display:none!important}
html,body{margin:0;overflow:hidden;background:transparent;user-select:none;font:12px/1.45 'Segoe UI',sans-serif;color:var(--foreground)}
html,body,main,#actors,.actor,.sprite{touch-action:none}
main{position:absolute;right:0;transform-origin:top right;pointer-events:none}
button{font:inherit;color:inherit;background:var(--control);border:1px solid var(--border);border-radius:9px;min-width:0;padding:5px 8px;pointer-events:auto;cursor:pointer;white-space:nowrap;transition:background-color 150ms ease,transform 120ms var(--out)}
button:active:not(:disabled){transform:scale(.97)}
button:disabled{opacity:.48;cursor:default}
@media(hover:hover) and (pointer:fine){button:hover:not(:disabled){border-color:var(--accent);box-shadow:inset 0 0 0 1px var(--accent)}}
:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
small{font-size:11px;color:var(--foregroundMuted)}
.glass{pointer-events:auto;border:1px solid var(--border);border-radius:14px;background:var(--surface);box-shadow:0 3px 10px #0002}
.row{display:flex;align-items:center;gap:5px}.grow{flex:1;min-width:0}.clip{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ok{color:var(--accentForeground);background-color:var(--accent);border-color:var(--accent)}
.danger{color:var(--danger);background-color:color-mix(in srgb,var(--danger) 9%,var(--surface))}.warm{color:var(--foreground)}
#approval{position:absolute;left:7px;right:7px;z-index:6;top:4px;height:71px;padding:5px 9px;border-color:var(--accent)}
#request{max-height:56px;overflow:auto;user-select:text;overflow-wrap:anywhere;white-space:pre-wrap}
#choices{max-width:54%;display:flex;gap:4px;overflow:auto;padding-block:4px}#choices button{max-width:155px;flex:none;white-space:normal;overflow-wrap:anywhere;max-height:50px;overflow:auto}
#links,#actors,#fx{position:absolute;inset:0}
#fx{pointer-events:none;z-index:3}
.actor{position:absolute;text-align:center;pointer-events:auto}.sprite{position:relative;display:block;cursor:grab;pointer-events:auto}
.dragging :is(.sprite,.deck,.ground,.halo){cursor:grabbing}
.locked :is(.sprite,.deck,.ground,.halo){cursor:pointer}
.deck,.ring,.ground,.halo{position:absolute;border-radius:50%;left:50%;transform:translateX(-50%)}
.deck,.ground,.halo{pointer-events:auto;touch-action:none;cursor:grab}
.deck{bottom:-10px;width:104%;height:25%;min-height:20px;background:linear-gradient(160deg,#ffffff99,var(--glow) 55%,#303956ab);border:1px solid #ffffffad;box-shadow:0 4px 0 var(--glow),0 9px 12px #0913274f,inset 0 0 9px #ffffff77;transform:translateX(-50%) rotate(var(--tilt))}
.ring{inset:10% 5%;transform:none;border:2px solid var(--status);box-shadow:0 0 7px var(--status)}
.ground{width:68%;height:12%;bottom:1%;background:radial-gradient(ellipse,#080c29ad,transparent 70%)}
.halo{width:115%;height:110%;bottom:0;background:radial-gradient(ellipse,#ffe69d66,transparent 68%)}
.lead .deck{box-shadow:0 4px 0 #c1884cad,0 8px 0 #ffce7580,0 11px 18px #e99b4647,inset 0 0 9px #fffbce}
.name,.pin{position:absolute;left:50%;translate:-50% 0}
.name{top:calc(100% + 6px);padding:3px 8px 3px 4px;border-color:var(--member);border-radius:15px;font-weight:600;background:var(--surface)}
.name span{flex:none;max-width:calc(100% - 12px);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:10px;background:var(--control);padding:2px 6px;font-size:10px}
.name:has(b) span{max-width:60%}
.name i{flex:none;width:7px;height:7px;border-radius:50%;background:var(--status);box-shadow:0 0 0 1px var(--border)}
.pin{width:23px;height:23px;top:3%;left:87%;padding:3px;background:var(--raised);border-radius:10px;border:1px solid var(--member);color:var(--foreground);box-shadow:0 2px 8px #19233b50}
.lead .pin{top:-11px;left:50%;width:30px;height:24px;border:0;color:var(--accentForeground);background:var(--accent);rotate:-7deg}
.voice{pointer-events:auto;cursor:default;transition:opacity 210ms var(--out),transform 210ms var(--out)}
.voice.leaving{pointer-events:none;opacity:0}
.balloon,.micro{position:absolute;z-index:4;bottom:calc(100% + var(--gap));width:max-content}
.balloon{min-width:46px;color:var(--bubble-foreground);font-weight:600;text-align:center;white-space:normal;overflow-wrap:anywhere;transform-origin:var(--tip) bottom}
.contour{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none;stroke:var(--bubble-border);fill:var(--bubble-background);stroke-linejoin:round}
.line{position:relative;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;text-overflow:ellipsis}
.capsule{backdrop-filter:blur(10px);border-radius:var(--radius)}
.capsule .contour{fill:color-mix(in srgb,var(--bubble-background) 87%,transparent);filter:drop-shadow(0 2px 3px #11182b33) drop-shadow(0 0 3px color-mix(in srgb,var(--bubble-border) 35%,transparent))}
.comic{display:grid;min-width:84px;padding:6px 10px 2px;font:700 12px/13px 'Microsoft YaHei','Segoe UI',sans-serif;text-align:left}
.comic .contour{fill:rgb(from var(--bubble-background) r g b / 1);stroke-width:2;filter:drop-shadow(2px 3px 0 var(--bubble-border))}
.comic .speaker{position:absolute;top:-4px;left:6px;max-width:calc(100% - 12px);padding:0 6px;border-radius:4px 4px 4px 0;color:white;background:color-mix(in srgb,var(--bubble-border) 55%,#171027);font:700 10px/10px 'Microsoft YaHei','Segoe UI',sans-serif}
/* The complete line sizes the panel once; revealing glyphs never moves its tip. */
.comic .line{position:absolute;inset:6px 10px 2px}
.comic::before{content:attr(data-text);visibility:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.typing::after{content:'';display:inline-block;width:2px;height:.85em;background:currentColor;vertical-align:-1px}
.micro{left:50%;translate:-50% 0;display:flex;justify-content:center;align-items:center;min-width:22px;height:22px;padding:0 6px;gap:1px;background:color-mix(in srgb,var(--raised) 90%,transparent);color:var(--foreground);border:1px solid var(--member);border-radius:12px;box-shadow:0 2px 5px #12182b30;font:700 14px/1 'Segoe UI',sans-serif}
.micro[data-status=petted]{color:#ff6092}.micro i{font-style:normal}
#subtitles{position:absolute;z-index:4;left:6px;right:6px;bottom:calc(var(--session-height) + 5px);display:flex;justify-content:center;gap:5px}
#subtitles.single{top:2px;bottom:auto;flex-direction:column;align-items:center;gap:1px}
.subtitle{display:flex;align-items:center;gap:5px;height:22px;min-width:0;max-width:min(100%,420px);padding:0 9px;border-radius:12px;color:var(--foreground);background:color-mix(in srgb,var(--surface) 86%,transparent);backdrop-filter:blur(10px);box-shadow:inset 0 0 0 1px #ffffff30,0 2px 4px #11182b22}
.subtitle i{flex:none;width:6px;height:6px;border-radius:50%;background:var(--member)}
.subtitle b{flex:none;max-width:38%;color:color-mix(in srgb,var(--member) 55%,var(--foreground))}
#subtitles.single:has(> :nth-child(2)) .subtitle{height:16px;font-size:11px}
main[data-bubble-style=subtitle] .lead .pin{top:-7px}
#sessions{position:absolute;z-index:5;left:50%;translate:-50% 0;width:max-content;max-width:calc(100% - 8px);
 font-size:11px;font-variant-numeric:tabular-nums;height:28px;bottom:calc((var(--session-height) - 28px)/2);
 gap:2px;padding:2px;pointer-events:auto;border:1px solid color-mix(in srgb,var(--foreground) 16%,transparent);
 background:color-mix(in srgb,var(--surface) 87%,transparent);backdrop-filter:blur(12px);border-radius:16px;box-shadow:0 2px 5px #11182b26}
#sessions button{flex:none;height:22px;padding:0 6px;border-radius:14px}
#sessions #sessionPicker{flex:1 1 auto;gap:5px;border:0;background:transparent}
#sessionPicker i{flex:none;width:7px;height:7px;border-radius:50%;background:var(--status);box-shadow:inset 0 0 0 1px #10162b24}
#sessionTitle{max-width:164px;font-weight:600}
#sessionBadge{order:3;flex:none;font-size:10px;font-weight:600;border-radius:8px;padding:0 4px;background:var(--control)}
#sessionBadge.pending{color:#422704;background:#ffcd65}
#sessionPicker::after{content:'';order:1;flex:none;width:5px;height:5px;margin:0 2px 3px 0;border:solid currentColor;border-width:0 1.5px 1.5px 0;rotate:45deg}
#expand{color:var(--accentForeground);background:var(--accent);border-color:transparent}
#sessionStatus{order:2;flex:none;color:var(--foregroundMuted);font-size:10px;max-width:95px}
#sessions.single button{padding:0 4px}
#sessions.single #sessionPicker{gap:3px}
#sessions.single #sessionStatus{max-width:34px}
#toast{position:absolute;top:46%;left:50%;translate:-50% -50%;padding:8px 12px;max-width:92%;width:max-content;overflow-wrap:anywhere;background:var(--raised);border:1px solid var(--border);border-radius:12px;z-index:9}
@media(prefers-reduced-motion:no-preference){
 .voice.leaving{transform:translateY(-2px)}
 .capsule:not([data-entry=none]) :is(.contour,.line){animation:breathe 3600ms ease-in-out infinite}
 .micro i{animation:wave 950ms ease-in-out infinite}
 .micro i:nth-child(2){animation-delay:130ms}.micro i:nth-child(3){animation-delay:260ms}
 .typing::after{animation:blink 620ms steps(2,end) infinite}
 .typing i{display:inline-block;font-style:normal;animation:ink 125ms var(--out)}
 #toast{transition:opacity 160ms var(--out),transform 160ms var(--out)}
 @starting-style{.voice:not([data-entry=none]),#toast{opacity:0}.balloon[data-entry=pop],#toast{transform:scale(.95)}}
 @keyframes breathe{50%{translate:0 -1.5px}}
 @keyframes wave{0%,60%,100%{transform:translateY(1px)}30%{transform:translateY(-2px)}}
 @keyframes blink{50%{opacity:0}}
 @keyframes ink{from{opacity:.3;transform:translateY(2px) scale(.92)}}
}
#roster{position:absolute;right:6px;z-index:3;padding:3px 6px;border-radius:12px}
</style></head><body><main>
<canvas id="links"></canvas><div id="actors"></div><canvas id="fx"></canvas>
<button class="glass" id="roster" hidden></button>
<div id="subtitles" aria-live="polite"></div>
<div id="sessions" class="row" hidden>
 <button id="sessionPicker" class="row" aria-haspopup="menu"><i></i><span id="sessionTitle" class="clip"></span><span id="sessionStatus" class="clip"></span><span id="sessionBadge" hidden></span></button>
 <button id="sessionOpen">打开</button><button id="expand" hidden></button>
</div>
<section id="approval" class="glass row" hidden></section>
<div role="status" id="toast" hidden></div>
</main><script nonce="omp-pet-stage">
document.addEventListener('DOMContentLoaded',()=>{
'use strict';
const bridge=window.ompPetStage, root=document.querySelector('main'), $=id=>document.getElementById(id);
const approval=$('approval');
const subtitles=$('subtitles'), expand=$('expand'), links=$('links'), ink=links.getContext('2d');
const sessions=$('sessions'),picker=$('sessionPicker'),sessionOpen=$('sessionOpen'),badge=$('sessionBadge');
const transformStage=(${stageTransform.toString()});
const fx=$('fx'),paint=fx.getContext('2d');
const motion=matchMedia('(prefers-reduced-motion: reduce)');
const createBubble=(${createPetBubbleController.toString()});
const createWorkChatterForActor=(${createWorkChatter.toString()});
const glyphs=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const assets=new Map(), actors=new Map();
const pick=lines=>lines[Math.floor(Math.random()*lines.length)];
let state,team,teamCycle,stage,lead,latest=0,page=0,flights=[];
let rosterPage=0,approvalKey='';
let bubbleStyle,previewSeq=0,reply,layoutSpeech=false;
const responding=new Set();
let pressed,interactive,pointer={x:-1,y:-1},toastTimer;
function node(tag,cls,text){
 const el=document.createElement(tag);el.className=cls;
 if(text!=null)el.textContent=text;
 return el;
}
function button(text,action,disabled=false,cls=''){
 const el=node('button',cls,text);el.onclick=action;el.disabled=disabled;return el;
}
function toast(message){
 const el=$('toast');el.textContent=message;el.hidden=false;
 clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,3200);
}
function fail(err){toast(String(err));bridge.reportError(String(err))}
function renderApproval(){
 approval.hidden=!stage||!state.settings.showInlineApprovals||!team.approvals.length;
 if(approval.hidden){approvalKey='';return}
 const requests=team.approvals;page=Math.min(page,requests.length-1);
 const req=requests[page],id=JSON.stringify([req.serverId,req.agentId,req.requestId]);
 const disabled=!team.canApprove||responding.has(id);
 const key=JSON.stringify([req,page,requests.length,disabled]);
 if(key===approvalKey)return;
 approvalKey=key;
 const info=node('div','grow'),choices=node('div','');info.id='request';choices.id='choices';
 info.append(node('b','warm',req.memberName+' · '+req.title),node('div','',req.summary));
 if(req.detail&&req.detail!==req.summary)info.append(node('small','',req.detail));
 const respond=(allow,optionId)=>async ()=>{
  const {serverId,leadId}=team;
  responding.add(id);renderApproval();
  try{
   const result=await bridge.teamCommand({kind:'agent.respondPermission',serverId,agentId:req.agentId,requestId:req.requestId,allow,optionId});
   if(result?.message&&team?.leadId===leadId&&team.serverId===serverId)toast(result.message);
  }catch(error){toast(String(error))}
  finally{responding.delete(id);renderApproval()}
 };
 for(const option of req.options||[])choices.append(button(option.label,respond(true,option.id),disabled,'ok'));
 if(!req.options?.length&&req.kind!=='question')choices.append(button('允许',respond(true),disabled,'ok'));
 choices.append(button('拒绝',respond(false),disabled,'danger'));
 approval.replaceChildren(info,choices,button('去对话',()=>bridge.openAgent(req.serverId,req.agentId).catch(fail)));
 if(requests.length>1){
  const turn=delta=>{page=(page+delta+requests.length)%requests.length;renderApproval()};
  approval.append(button('‹',()=>turn(-1)),node('small','',(page+1)+'/'+requests.length),button('›',()=>turn(1)));
 }
}
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape')return;
 bridge.hideMenu();
 if(pressed)release();
});
expand.onclick=()=>bridge.setStageCollapsed(stage);
picker.onclick=()=>{
 const {x,y,width,height}=picker.getBoundingClientRect();
 bridge.showSessionMenu({x,y,width,height});
};
sessionOpen.onclick=()=>{
 const {serverId,agentId}=state.overview.current;
 bridge.openAgent(serverId,agentId).catch(fail);
};
function renderSessions(){
 const view=state.overview;
 sessions.hidden=!view;
 if(!view)return;
 const {current,compact,others,pending}=view;
 sessions.classList.toggle('single',!stage);
 picker.style.setProperty('--status',colors[current.status]);
 $('sessionTitle').textContent=current.title;
 $('sessionStatus').textContent=compact;
 sessionOpen.title='打开 '+current.title;
 badge.hidden=!others;
 badge.textContent='+'+others;
 badge.classList.toggle('pending',pending>0);
 picker.title='会话总览 · '+current.title+' · '+current.summary+
  (others?' · 另有 '+others+' 个会话':'')+(pending?'，其中 '+pending+' 个待确认':'');
 picker.setAttribute('aria-label',picker.title);
 expand.hidden=!team;
 if(expand.hidden)return;
 const working=team.members.filter(m=>m.petStatus==='running').length,count=working||team.members.length;
 expand.textContent=stage?'收起':'展开 '+count+'人';
 expand.title=stage?'收起团队舞台':'展开团队 · '+count+(working?'人干活':'人');
 expand.setAttribute('aria-label',expand.title);
}

// Keep each sprite's pose clock and backing store across activity snapshots.
const pins={
 crown:'M2 5l5 5 5-8 5 8 5-5-3 13H5z M6 21h12',
 shield:'M12 2l9 4v6q-2 7-9 10-7-3-9-10V6z M8 12l3 3 5-6',
 gear:'M5 5l14 14M12 2v20M2 12h20M5 19L19 5 M5 12a7 7 0 1 0 14 0 7 7 0 1 0-14 0',
 spark:'M12 2l2 8 8 2-8 2-2 8-2-8-8-2 8-2z',
 star:'M12 2l3 7 7 1-5 5 1 7-6-4-6 4 1-7-5-5 7-1z',
 orbit:'M3 18C-3 12 18 0 21 6S6 24 3 18z M10 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
 wave:'M2 10q5-7 10 0t10 0M2 16q5-7 10 0t10 0'
};
const colors=${JSON.stringify(PET_STATUS_COLORS)};
function createActor(id){
 const box=node('div','actor'),canvas=node('canvas','sprite'),ctx=canvas.getContext('2d',{willReadFrequently:true});
 const actor={id,box,canvas,ctx,pat:-Infinity,pose:'',start:0,until:0};
 if(stage){
  const halo=node('div','halo'),deck=node('div','deck'),pin=node('div','pin');
  deck.append(node('i','ring'));
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','2');
  svg.append(path);pin.append(svg);
  const name=button('',()=>bridge.openAgent(team.serverId,actor.member.id).catch(fail),false,'name row');
  box.append(halo,deck,node('div','ground'),canvas,pin,name);
  Object.assign(actor,{halo,pin,path,name});
 }else box.append(canvas);
 const speech=node('div','voice balloon'+(stage?' speech':'')),micro=node('div','voice micro');
 if(!stage)speech.id='bubble';
 speech.hidden=micro.hidden=true;
 const contour=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const outline=document.createElementNS(contour.namespaceURI,'path');
 contour.setAttribute('class','contour');contour.append(outline);
 const line=node('span','line'),speaker=node('b','speaker clip');
 speech.append(contour,speaker,line);
 box.append(speech,micro);
 Object.assign(actor,{speech,line,speaker,outline,micro});
 $('actors').append(box);actors.set(id,actor);return actor;
}
function layout(){
 const {width,height,slotWidth,slotHeight:rowHeight,columns,rows}=state.metrics;
 const {scale,top:origin}=transformStage(state.metrics,innerWidth,innerHeight,state.workHeight);
 root.style.width=width+'px';root.style.height=height+'px';root.style.transform='scale('+scale+')';
 root.style.top=origin+'px';root.style.setProperty('--session-height',state.metrics.sessionHeight+'px');
 const ratio=devicePixelRatio;
 const {actorTop:top}=state.metrics;
 for(const layer of [links,fx]){
  if(layer.width!==Math.round(width*ratio)||layer.height!==Math.round(height*ratio)){
   layer.width=Math.round(width*ratio);layer.height=Math.round(height*ratio);
  }
  layer.style.width=width+'px';layer.style.height=height+'px';
  layer.getContext('2d').setTransform(ratio,0,0,ratio,0,0);
 }
 // Geometry caps the visible grid at twelve; keep the commander on every page.
 let members=stage?[...team.members]:[null];
 const roster=$('roster');
 roster.hidden=true;
 if(stage){
  const index=members.findIndex(m=>m.role==='lead');
  const commander=index>=0?members.splice(index,1)[0]:null;
  const capacity=columns*rows-(commander?1:0);
  const pages=Math.ceil(members.length/Math.max(1,capacity));
  if(pages>1){
   rosterPage=Math.min(rosterPage,pages-1);
   members=members.slice(rosterPage*capacity,(rosterPage+1)*capacity);
   roster.hidden=false;roster.style.top=(top-28)+'px';
   roster.textContent='第 '+(rosterPage+1)+'/'+pages+' 页 · 共 '+team.members.length+' 人 ›';
   roster.onclick=()=>{rosterPage=(rosterPage+1)%pages;update(state)};
  }else rosterPage=0;
  if(commander)members.splice(Math.floor((columns-1)/2),0,commander);
 }
 const kept=new Set();lead=null;
 members.forEach((member,i)=>{
  const id=member?.id??null,actor=actors.get(id)||createActor(id);
  if(actor.reviewMode&&member?.role!=='reviewer')resetReview(actor);
  kept.add(id);actor.member=member;
  const style=actor.style=member?state.styles[id]:null;
  const asset=assets.get(style?.descriptorId??state.petId);
  if(actor.asset!==asset){
   actor.asset=asset;actor.pose='';
   if(!stage){
    actor.profile=asset?.bubble?createBubble(asset.bubble):null;
    actor.chatter=!asset?.bubble&&asset?.builtIn&&asset.id==='iris'?createWorkChatterForActor():null;
    actor.status=undefined;
    clearSpeech();
   }
  }
  const row=Math.floor(i/columns),count=row===0?columns:Math.min(columns,members.length-row*columns);
  const offset=i%columns-(count-1)/2,isLead=member?.role==='lead';
  const lift=isLead?17:Math.abs(offset)*3;
  const y=stage?top+rowHeight*(row+1)-36-lift:state.metrics.actorBottom;
  const {headroom}=state.metrics;
  const clearance=rows===3&&!isLead?Math.max(26,headroom-10):headroom;
  const size=stage?Math.min(state.metrics.spriteSize*style.scale,slotWidth-20,rowHeight-36-lift-clearance):slotWidth;
  const x=width/2+offset*slotWidth;
  Object.assign(actor,{x,y,size,row});
  const {box,canvas}=actor;
  Object.assign(box.style,{left:(x-size/2)+'px',top:(y-size)+'px',width:size+'px',height:size+'px'});
  if(canvas.width!==Math.round(size*ratio))canvas.width=canvas.height=Math.round(size*ratio);
  canvas.style.width=canvas.style.height=size+'px';
  box.style.setProperty('--member',style?.accent||asset?.bubble?.appearance.border||'var(--accent)');
  actor.micro.style.setProperty('--gap',isLead?'10px':'2px');
  if(!stage)return;
  if(isLead)lead=actor;
  actor.halo.hidden=!isLead;box.classList.toggle('lead',isLead);
  box.style.setProperty('--glow',style.glow);
  box.style.setProperty('--status',colors[member.petStatus]);box.style.setProperty('--tilt',(-offset*3)+'deg');
  actor.pin.hidden=!pins[style.accessory];actor.path.setAttribute('d',pins[style.accessory]||'');
  actor.name.style.maxWidth=Math.min(slotWidth-9,2*(Math.min(x,width-x)-6))+'px';
  actor.name.title=(member.name||style.badgeText)+' · '+state.labels[member.petStatus];
  actor.name.replaceChildren(node('span','',style.badgeText),node('i',''));
  if(member.name&&member.name!==style.badgeText)actor.name.append(node('b','clip',member.name));
 });
 for(const [id,a] of actors)if(!kept.has(id)){resetReview(a);a.box.remove();actors.delete(id)}
 reviewTargets=[];
 let latestWorker;
 for(const a of actors.values()){
  if(a.member?.role!=='worker'||!a.asset?.cowerPose)continue;
  if(['running','blocked','failed'].includes(a.member.phase))reviewTargets.push(a);
  if(!latestWorker||a.member.updatedAt>=latestWorker.member.updatedAt)latestWorker=a;
 }
 if(!reviewTargets.length&&latestWorker)reviewTargets.push(latestWorker);
 renderSessions();
 subtitles.classList.toggle('single',!stage);
 layoutSpeech=true;
}
function clearSpeech(){
 reply=null;
 subtitles.replaceChildren();
 for(const a of actors.values()){
  a.speech.hidden=true;a.micro.hidden=true;a.typing=null;a.kind=null;a.until=0;
 }
}
function speakerName(a){
 if(a.member)return a.member.teamName||a.style?.badgeText||a.member.name;
 if(team)return team.members.find(m=>m.role==='lead')?.teamName||'领队';
 return a.asset?.name||'小Iris';
}
function speak(a,text,now,kind='message'){
 if(!text)return;
 const profile=a.asset?.bubble,comic=bubbleStyle==='comic';
 let chars,duration=4200;
 if(comic){
  chars=[];
  for(const {segment} of glyphs.segment(text)){
   chars.push(segment);
   // Beyond two visible lines, reveal the remainder together and leave time to read.
   if(chars.length===96)break;
  }
  const pauses=text.match(/[，。！？、…,.!?]/g)?.length||0;
  duration=Math.min(6000,Math.max(3200,2450+chars.length*86+pauses*170));
 }
 a.kind=kind;
 if(kind==='preview')a.until=now+4500;
 else if(kind==='profile'&&bubbleStyle==='capsule')a.until=a.profile.nextAt;
 else if(kind==='work'&&bubbleStyle==='capsule')a.until=now+5000;
 else a.until=now+duration;
 if(bubbleStyle==='subtitle'){
  const row=node('div','voice subtitle');
  row.style.setProperty('--member',a.style?.accent||profile?.appearance.border||'var(--accent)');
  row.title=speakerName(a)+' · '+text;row.until=a.until;
  row.append(node('i',''),node('b','clip',speakerName(a)),node('span','clip',text));
  if(subtitles.childElementCount===2)subtitles.firstElementChild.remove();
  subtitles.append(row);
  return;
 }
 const {speech,line,speaker}=a;
 speech.hidden=false;speech.title=text;speech.setAttribute('aria-label',speakerName(a)+' · '+text);
 speech.classList.remove('capsule','comic','leaving');
 speech.classList.add(bubbleStyle);
 speech.dataset.entry=comic?'none':profile?.appearance.animation||'pop';
 speaker.hidden=!comic;speaker.textContent=comic?speakerName(a):'';
 if(comic)speech.dataset.text=text;
 else delete speech.dataset.text;
 a.typing=comic&&!motion.matches?{chars,start:now,count:0}:null;
 line.classList.toggle('typing',!!a.typing);
 if(!a.typing)line.textContent=text;
 layoutSpeech=true;
}
function tickSpeech(a,now){
 if(a.speech.hidden)return;
 if(now>=a.until+210){
  a.speech.hidden=true;a.typing=null;layoutSpeech=true;
  if(a.kind==='preview'&&a.profile?.line&&bubbleStyle==='capsule')speak(a,a.profile.line,now,'profile');
  return;
 }
 if(now>=a.until)a.speech.classList.add('leaving');
 const typing=a.typing;
 if(!typing)return;
 const {chars,start}=typing;
 const count=motion.matches?chars.length:1+Math.floor((now-start)/38);
 if(count===typing.count)return;
 if(count>=chars.length){
  a.line.classList.remove('typing');a.line.textContent=a.speech.title;a.typing=null;
 }else{
  typing.count=count;
  a.line.replaceChildren(chars.slice(0,count-1).join(''),node('i','',chars[count-1]));
 }
}
function tickMicro(a,now){
 const el=a.micro,status=now-a.pat<850?'petted':a.member?.petStatus||state.tasks[0]?.status||'idle';
 if(status==='idle'){
  if(!el.hidden&&!el.classList.contains('leaving')){el.classList.add('leaving');el.until=now+210}
  if(now>=el.until)el.hidden=true;
  return;
 }
 if(!el.hidden&&el.dataset.status===status&&!el.classList.contains('leaving'))return;
 el.hidden=false;el.classList.remove('leaving');el.dataset.status=status;
 el.title=speakerName(a)+' · '+(state.labels[status]||'♥');
 if(status==='running')el.replaceChildren(node('i','','•'),node('i','','•'),node('i','','•'));
 else el.textContent={needs_input:'?',blocked:'!',ready:'✓',petted:'♥'}[status];
}
// One closed contour for the panel and pointer avoids a seam on translucent fills.
function outlineSpeech(a,w,h,tip,shape,radius){
 const comic=bubbleStyle==='comic',d=comic?1:.5,right=w-d,b=h-d;
 const r=Math.min(radius,h/2-d,tip-9,w-tip-9),start=d+r,end=right-r;
 let tail='';
 if(comic)tail='H'+(tip+9)+' L'+tip+' '+(b+7)+' L'+(tip-3)+' '+b;
 else if(shape==='speech')tail='H'+(tip+6)+' Q'+(tip+3)+' '+b+' '+tip+' '+(b+7)+' Q'+(tip-3)+' '+b+' '+(tip-6)+' '+b;
 const dot=(x,y,r)=>'M'+(x-r)+' '+y+'a'+r+' '+r+' 0 1 0 '+(2*r)+' 0a'+r+' '+r+' 0 1 0 '+(-2*r)+' 0';
 const cloud=shape==='thought'?dot(tip-3,b+4,2.5)+dot(tip,b+9,1.3):'';
 a.outline.setAttribute('d','M'+start+' '+d+'H'+end+'Q'+right+' '+d+' '+right+' '+start+
  'V'+(b-r)+'Q'+right+' '+b+' '+end+' '+b+tail+'H'+start+'Q'+d+' '+b+' '+d+' '+(b-r)+
  'V'+start+'Q'+d+' '+d+' '+start+' '+d+'Z'+cloud);
}
function positionSpeech(){
 layoutSpeech=false;
 const {width}=state.metrics,comic=bubbleStyle==='comic';
 const visible=[...actors.values()].filter(a=>!a.speech.hidden);
 for(const a of visible){
  // Share space at the midpoint only when two neighbours actually speak.
  let left=6,right=width-6;
  for(const other of visible){
   if(a.row!==other.row||a===other)continue;
   const mid=(a.x+other.x)/2;
   if(other.x<a.x)left=Math.max(left,mid+4);else right=Math.min(right,mid-4);
  }
  const s=a.asset?.bubble?.appearance,el=a.speech,css=el.style;
  const shape=comic?'speech':s?.shape||'speech',radius=comic?7:shape==='thought'?99:s?.borderRadius??99;
  const gap=(a===lead?13:0)+(shape==='thought'?12:shape==='rounded'?5:9);
  el.dataset.shape=shape;
  css.setProperty('--gap',gap+'px');css.setProperty('--radius',radius+'px');
  css.setProperty('--bubble-border',s?.border||'var(--member)');
  css.setProperty('--bubble-background',s?.background||(comic?'var(--surface)':'var(--raised)'));
  css.setProperty('--bubble-foreground',s?.foreground||'var(--foreground)');
  css.maxWidth=Math.min(right-left,width-16,s?.maxWidth||236)+'px';
  if(comic){
   css.padding=css.fontSize=css.fontWeight=css.lineHeight='';
  }else{
   const headroom=stage?a.y-a.size-state.metrics.actorTop-a.row*state.metrics.slotHeight:state.metrics.headroom;
   const room=headroom-gap-5;
   const font=Math.min(s?.fontSize||12,Math.floor(room/2)-2),line=font+2;
   const pad=Math.max(1,Math.min(s?.padding||5,Math.floor((room-line*2)/2)));
   css.fontSize=font+'px';css.lineHeight=line+'px';css.fontWeight=s?.fontWeight||'600';
   css.padding=pad+'px '+(s?.padding||11)+'px';
  }
  const w=el.offsetWidth,h=el.offsetHeight;
  if(!w||!h)continue;
  const x=Math.max(left,Math.min(a.x-w/2,right-w)),tip=a.x-x;
  css.left=(x-a.x+a.size/2)+'px';
  css.setProperty('--tip',tip+'px');
  outlineSpeech(a,w,h,tip,shape,radius);
 }
}
function previewLine(a,now){
 const lines=a.style?.workLines||a.asset?.bubble?.states.petted.messages;
 speak(a,lines?.length?pick(lines):'准备好了，今天一起加油吧！',now,'preview');
}
function preview(now){
 clearSpeech();
 const first=lead||actors.values().next().value;
 if(!first)return;
 previewLine(first,now);
 const partner=[...actors.values()].find(a=>a!==first);
 if(partner)reply={actor:partner,at:now+400};
}
function singleSpeech(a,now){
 const dragging=pressed?.actor===a&&pressed.moved,petting=now-a.pat<850;
 if(a.profile){
  const changed=a.profile.update(state,now,{dragging,petting});
  if(!changed){
   if(a.profile.line&&a.kind==='profile'&&bubbleStyle==='capsule')a.until=a.profile.nextAt;
   return;
  }
  if(a.kind==='preview'&&now<a.until&&!dragging&&!petting)return;
  if(a.profile.line)speak(a,a.profile.line,now,'profile');
  else if(bubbleStyle==='capsule'&&a.kind==='profile')a.until=now;
  return;
 }
 const task=state.connected?state.tasks[0]:null,status=state.connected?task?.status||'idle':'offline';
 if(a.status!==status||a.serverId!==task?.serverId||a.agentId!==task?.agentId){
  const announce=!!task||a.status!==undefined&&!(a.status==='offline'&&status==='idle');
  a.status=status;a.serverId=task?.serverId;a.agentId=task?.agentId;
  if(announce){
   const count=state.tasks.length>1?' · '+state.labels.taskCount.replace('{{count}}',String(state.tasks.length)):'';
   speak(a,state.labels[status]+count,now);
  }
 }
 if(a.chatter?.update(state,now,!dragging&&!petting)&&a.chatter.line&&now>=a.until)speak(a,a.chatter.line.text,now,'work');
}
function messages(reset){
 if(!team)return;
 const now=performance.now();
 const fresh=team.messages.filter(msg=>msg.seq>latest);
 if(fresh.length)latest=Math.max(latest,...fresh.map(msg=>msg.seq));
 if(!stage||!state.settings.showTeamMessages){flights=[];return}
 if(reset||!lead)return;
 for(const msg of fresh){
  const from=actors.get(msg.senderId)||lead;
  const targets=msg.to==='all'?actors.values():[actors.get(msg.to)||lead];
  speak(from,actors.has(msg.senderId)?msg.text:msg.senderName+' · '+msg.text,now);
  for(const to of targets)if(to!==from)flights.push({from,to,now,color:msg.urgent?'#ffc363':'#fff'});
 }
}
function beam(from,to,t,color,orb){
 const x=from.x,y=from.y-4,dx=to.x-x,dy=to.y-y;
 const arch=Math.min(110,Math.abs(dx)*.27+30);
 if(!orb){
  ink.strokeStyle=color;ink.globalAlpha=.58;ink.lineWidth=2;
  ink.beginPath();ink.moveTo(x,y);ink.quadraticCurveTo(x+dx/2,y+dy/2-arch,x+dx,y+dy);ink.stroke();
 }
 ink.globalAlpha=1;ink.fillStyle=color;
 ink.beginPath();ink.arc(x+dx*t,y+dy*t-2*arch*t*(1-t),orb?5:2.8,0,Math.PI*2);ink.fill();
}
let reviewTargets=[];
// 160px atlas landmarks. Eyes: blocked outer corners [left, right, y]. Hands:
// [needs_input frame, palm pixel x, y] in swing order. Faces repeat in that
// same order: [mouth x/y, left brow x/y, right brow x/y].
const reviewArt={
 iris:{
  eyes:[58,91,68],skin:'#fce8d8',hands:[[0,41,93],[3,36,88],[1,37,85],[2,41,93]],
  faces:[[66.5,77,53,59,77,55],[67.5,76.5,55,59,78,55],[67.5,76.5,55,59,78,55],[66.5,77,53,59,77,55]]
 },
 'persona-reviewer':{
  eyes:[49.5,83.5,69],skin:'#fbe8d3',hands:[[0,35,84],[1,34,71],[2,36,69],[3,35,74]],
  faces:[[68.5,77.5,56.5,56.5,80,56],[69.5,77,58,54,82,55],[72.5,74,62,52,85,54],[71,77,60,54,83,55]]
 },
 'persona-claude':{
  eyes:[55,91,69.5],skin:'#feebdd',hands:[[0,31,74],[1,31,73],[3,31,73],[2,31,74]],
  faces:[[74,75.5,60,57,87,54]]
 },
 'persona-gemini':{
  eyes:[56,92,78],skin:'#feeada',hands:[[0,101,98],[1,101,98],[2,101,98],[3,101,98]],
  faces:[[73,83.5,59,69,86,64]]
 },
 'persona-deepseek':{
  eyes:[59,94.5,78],skin:'#fcebe2',hands:[[1,114,85],[0,114,83],[2,114,83],[3,114,85]],
  faces:[[74.5,83,61,67,87,64]]
 },
 // Codex tucks the hand away entirely in frames 1 and 3.
 'persona-codex':{
  eyes:[60,100,77.5],skin:'#fce6df',hands:[[2,101,96],[0,103,87]],
  faces:[[82.5,81,71,63,95,66],[74,81.5,62,66,87,62]]
 }
};
function smirk(ctx,skin,[x,y,lx,ly,rx,ry]){
 ctx.lineCap='round';ctx.lineJoin='round';
 ctx.beginPath();ctx.moveTo(lx-5,ly-1);ctx.quadraticCurveTo(lx,ly-1,lx+5,ly+2.5);
 ctx.moveTo(rx-5,ry+2);ctx.quadraticCurveTo(rx+1,ry-4,rx+5,ry-1);
 ctx.lineWidth=1.8;ctx.strokeStyle='#50243c';ctx.stroke();
 ctx.translate(x,y);
 ctx.beginPath();ctx.ellipse(0,0,6,4.6,0,0,2*Math.PI);ctx.fillStyle=skin;ctx.fill();
 ctx.beginPath();ctx.moveTo(-6,-.7);ctx.quadraticCurveTo(0,1.5,6.5,-3.2);
 ctx.bezierCurveTo(5.5,2.5,0,5.8,-6,-.7);
 ctx.fillStyle='#ac3f63';ctx.fill();ctx.lineWidth=1.2;ctx.strokeStyle='#63253d';ctx.stroke();
 ctx.beginPath();ctx.moveTo(0,.1);ctx.lineTo(4.4,-1.2);ctx.lineTo(2.7,2.4);
 ctx.fillStyle='#fff';ctx.fill();
}
function tear(ctx,x,y,scale,angle){
 ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);
 ctx.beginPath();ctx.moveTo(0,-3.5);ctx.bezierCurveTo(-1,-2,-5,1,-2.5,3.7);
 ctx.bezierCurveTo(1,7,6,2,0,-3.5);
 ctx.fillStyle='#63ccf8';ctx.fill();ctx.strokeStyle='#d6fbff';ctx.lineWidth=1.1;ctx.stroke();
 ctx.beginPath();ctx.ellipse(-.8,.8,1,1.45,.5,0,2*Math.PI);ctx.fillStyle='#fff';ctx.fill();
 ctx.restore();
}
function tearyEyes(ctx,[left,right,y],now){
 const quiver=motion.matches?0:Math.sin(now/75)*.5;
 for(let side=-1;side<=1;side+=2){
  const x=side<0?left:right;
  ctx.fillStyle='rgba(255,80,128,.18)';
  for(let r=7;r>=3;r-=2){
   ctx.beginPath();ctx.ellipse(x-side*2,y+3.5,r,r*.48,0,0,2*Math.PI);ctx.fill();
  }
  tear(ctx,x+quiver,y+1.6+side*quiver,1,side*-.19);
 }
}
function resetReview(a){
 a.canvas.style.transform='';
 a.flinch?.cancel();a.flinch=null;a.reviewMode=null;a.whip=null;
}
function sparkle(x,y,r,color){
 paint.beginPath();
 for(let i=0;i<16;i++){
  const radius=i%2?r*.36:r,angle=i*Math.PI/8;
  paint.lineTo(x+radius*Math.cos(angle),y+radius*Math.sin(angle));
 }
 paint.closePath();paint.fillStyle=color;paint.fill();
 paint.strokeStyle='#fff';paint.lineWidth=1.3;paint.stroke();
}
function reviewTag(text,x,y,color){
 paint.font='900 16px "Segoe UI","Microsoft YaHei",sans-serif';paint.textAlign='center';paint.textBaseline='middle';
 paint.lineJoin='round';paint.lineWidth=5;paint.strokeStyle='#fff';paint.strokeText(text,x,y);
 paint.fillStyle=color;paint.fillText(text,x,y);
}
function strike(target,tx,ty,edge,impact,blocked,cycle){
 const hot=blocked?'#ff5219':'#ffb600',burst=1-impact*impact;
 paint.globalAlpha=burst;
 paint.beginPath();paint.arc(tx,ty,10+impact*37,0,2*Math.PI);
 paint.lineWidth=3*burst;paint.strokeStyle=hot;paint.stroke();
 for(let i=0;i<6;i++){
  const angle=i*Math.PI/3+.21,r=16+impact*22;
  paint.save();paint.translate(tx,ty);paint.rotate(angle);
  paint.beginPath();paint.moveTo(r,-2);paint.lineTo(r+11+(i%2)*9,0);paint.lineTo(r,2);
  paint.fillStyle=i%2?hot:'#ffe778';paint.fill();paint.restore();
 }
 sparkle(tx,ty,24-10*impact,hot);sparkle(tx,ty,13-6*impact,'#fff');
 if(!motion.matches){
  const eyes=target.asset.art?.eyes,unit=target.size*.94/160,away=-edge;
  const x=target.x+(eyes?eyes[away<0?0:1]-80:away*22)*unit;
  const y=target.y-target.size*.03-((160-(eyes?.[2]??72))*unit);
  for(let i=-1;i<=1;i++){
   // Start outside the eye in a small fan, separate from the two resting tears.
   const dx=(.25+.75*impact)*(50+16*i),dy=4-9*i+impact*(48-14*i)-40*impact*impact;
   tear(paint,x+away*dx,y-dy,i===0?1.15:.85,away*(.6+i*.35));
  }
 }
 const text=blocked?(cycle%2?'返工!':'快改!'):(cycle%2?'督工!':'啪!');
 const pop=1+.28*Math.sin(impact*9)*(1-impact);
 paint.translate(Math.max(34,Math.min(state.metrics.width-34,tx+edge*25)),Math.max(state.metrics.actorTop+21,ty-31-21*impact));
 paint.rotate(-.22*edge);paint.scale(pop,pop);
 reviewTag(text,0,0,blocked?'#b22b0d':'#9d165a');
}
function sweep(x,y,tx,ty,bow,rise,blocked,alpha){
 const gradient=paint.createLinearGradient(x,y,tx,ty);
 gradient.addColorStop(0,blocked?'#ff3912':'#ffb812');
 gradient.addColorStop(.45,blocked?'#ff8020':'#ffeb77');
 gradient.addColorStop(1,blocked?'#fff15b':'#ff1787');
 paint.save();paint.globalAlpha=alpha;
 const mx=(x+tx)/2,my=(y+ty)/2;
 paint.beginPath();paint.moveTo(x,y);
 paint.quadraticCurveTo(mx+bow*2,my-rise*2,tx,ty);
 paint.quadraticCurveTo(mx+bow*1.4,my-rise*1.45,x,y);
 paint.fillStyle=gradient;paint.fill();
 paint.strokeStyle='#fffbd6';paint.lineWidth=1.4;paint.stroke();
 paint.beginPath();paint.moveTo(x,y);paint.quadraticCurveTo(mx+bow*2.2,my-rise*2-16,tx,ty);
 paint.strokeStyle=gradient;paint.lineWidth=2;paint.stroke();paint.restore();
}
function drawWhip(a,dx,dy){
 const {target,side,progress,impact,blocked,cycle}=a.whip;
 const edge=a.x===target.x?side:-side;
 const tx=target.x+edge*target.size*.34,ty=target.y-target.size*.55;
 const smooth=t=>t<=0?0:t>=1?1:t*t*(3-2*t);
 const wind=smooth(progress/.28),swing=smooth((progress-.28)/.20),back=smooth((progress-.70)/.30);
 const load=wind*(1-swing),reach=swing*(1-back);
 // Apply the sprite's CSS transform about its center, then translate in stage space.
 const lean=motion.matches?0:side*(-8*load+10*reach),lift=motion.matches?0:-4*load;
 if(!motion.matches)a.canvas.style.transform='translateY('+lift+'px) rotate('+lean+'deg)';
 const radians=lean*Math.PI/180,c=Math.cos(radians),s=Math.sin(radians);
 const x=a.x+c*dx-s*dy,y=a.y-a.size/2+lift+s*dx+c*dy;
 const angle=-.82-load*1.15+reach*.64,grip=Math.max(.72,Math.min(1.2,a.size/160));
 const hx=x+side*23*grip*Math.cos(angle),hy=y+23*grip*Math.sin(angle);
 const bow=side*Math.max(0,64-Math.abs(tx-hx)*.35);
 const rise=Math.min(78,(hy+ty)/2-state.metrics.actorTop-16);
 const arc=motion.matches?.72:swing*(1-smooth(impact*2));
 paint.save();paint.lineCap='round';paint.lineJoin='round';
 const raised=Math.sqrt(load),tipHeight=23-raised*89;
 // The travelling wave vanishes at both ends, keeping the grip and strike point anchored.
 const wave=motion.matches?0:Math.sin(Math.PI*swing),recoil=Math.sin(Math.PI*back);
 if(arc>0){
  const tipX=hx-side*load*56*(1-reach)+(tx-hx)*reach;
  const tipY=hy+tipHeight*(1-reach)+(ty-hy)*reach-52*wave;
  const headroom=(hy+tipY)/2-state.metrics.actorTop-16;
  sweep(hx,hy,tipX,tipY,bow,Math.min(rise,headroom),blocked,arc);
 }
 let px=hx,py=hy;
 for(let i=1;i<=22;i++){
  const t=i/22,span=Math.sin(Math.PI*t),curl=Math.sin(2*Math.PI*t);
  const ripple=Math.sin(3*Math.PI*t-8*swing)*wave*span;
  const coilX=side*((15+load*17)*curl-load*56*t+recoil*34*span);
  const coilY=t*tipHeight+span*(25-60*raised)+recoil*25*curl;
  const hook=t>.81?Math.sin((t-.81)*Math.PI/.19)*reach:0;
  const nx=hx+coilX*(1-reach)+(tx-hx)*t*reach+bow*span*reach+side*(ripple*13+hook*16);
  const ny=hy+coilY*(1-reach)+(ty-hy)*t*reach-rise*span*reach-52*wave*t+ripple*25+hook*13;
  const width=5.5-4.3*t;
  paint.beginPath();paint.moveTo(px,py);paint.lineTo(nx,ny);
  paint.lineWidth=width+1.6;paint.strokeStyle='#321730';paint.stroke();
  paint.lineWidth=width;paint.strokeStyle=t>.85?'#ffb51a':'#954228';paint.stroke();
  paint.beginPath();paint.moveTo(px,py-width*.28);paint.lineTo(nx,ny-width*.28);
  paint.lineWidth=width*.24;paint.strokeStyle='#ffe4a1';paint.stroke();
  px=nx;py=ny;
 }
 sparkle(px,py,5,'#ffdc4c');
 paint.save();paint.translate(x,y);paint.scale(side*grip,grip);paint.rotate(angle);
 paint.beginPath();paint.moveTo(-9,0);paint.lineTo(23,0);
 paint.strokeStyle='#351724';paint.lineWidth=10;paint.stroke();
 paint.strokeStyle='#b05d2f';paint.lineWidth=7;paint.stroke();
 paint.fillStyle='#ffdea0';paint.fillRect(-9,-2,31,1);
 for(const ring of [-9,17,21]){
  paint.fillStyle='#ffb21a';paint.fillRect(ring,-5,3,10);
  paint.fillStyle='#fff4b0';paint.fillRect(ring,-4,3,3);
 }
 // Fingers overlap the shaft; the thumb hooks back over the knuckles.
 paint.beginPath();paint.moveTo(-5,1);paint.bezierCurveTo(-6,-6,-3,-6,0,-5);
 paint.bezierCurveTo(6,-6,7,1,4,4);paint.bezierCurveTo(2,7,-5,6,-5,1);
 paint.fillStyle='#ffe2cb';paint.fill();paint.strokeStyle='#763e46';paint.lineWidth=1.3;paint.stroke();
 paint.beginPath();paint.moveTo(4,4);paint.quadraticCurveTo(-4,1,1,-2);
 paint.strokeStyle='#cd8270';paint.stroke();
 paint.restore();
 if(target.cowering&&impact>=0&&impact<1)strike(target,tx,ty,edge,impact,blocked,cycle);
 paint.restore();
}
function syncReview(a,now){
 const {phase,reviewVerdict}=a.member;
 const blocked=reviewVerdict==='block'||phase==='blocked';
 const mode=reviewVerdict==='pass'?'pass':
  a.petting||a.dragging||!reviewTargets.length||!a.asset?.reviewPose?'idle':
  blocked?'block':phase==='running'||phase==='starting'?'review':'idle';
 if(a.reviewMode!==mode||a.reduced!==motion.matches){
  resetReview(a);
  a.reviewMode=mode;a.reduced=motion.matches;a.reviewStart=now;a.crack=-1;
  if(mode==='review'||mode==='block')a.whip={blocked};
 }
 if(mode==='idle')return;
 const elapsed=now-a.reviewStart;
 if(mode==='pass'){
  if(!a.speech.hidden||!a.micro.hidden)return;
  const t=motion.matches?1:Math.min(1,elapsed/500);
  const x=a.x,y=Math.max(state.metrics.actorTop+12,a.y-a.size-1);
  paint.save();
  reviewTag('PASS ✓',x,y,'#087752');
  for(const side of [-1,1])sparkle(x+side*(35+12*t),y+side*4,8-3*t,'#39db93');
  paint.restore();return;
 }
 const period=blocked?1200:1800,cycle=motion.matches?0:Math.floor(elapsed/period);
 const target=reviewTargets[cycle%reviewTargets.length];
 const progress=motion.matches?.48:elapsed%period/period,impact=(progress-.48)/.22;
 const side=target.x===a.x?(a.x>state.metrics.width/2?-1:1):Math.sign(target.x-a.x);
 target.cowering=!target.petting&&!target.dragging;
 if(!target.cowering||a.whip.target!==target){a.flinch?.cancel();a.flinch=null}
 a.whip.target=target;a.whip.side=side;a.whip.cycle=cycle;a.whip.progress=progress;a.whip.impact=impact;
 if(target.cowering&&!motion.matches&&impact>=0&&impact<1&&a.crack!==cycle){
  a.crack=cycle;
  a.flinch?.cancel();
  const away=target.x===a.x?-side:side;
  a.flinch=target.canvas.animate([
   {transform:'none'},{transform:'translate('+(away*5)+'px,6%) scale(.94,.87)'},
   {transform:'translate('+(away*2)+'px,3%) scale(.93,.95)'},
   {transform:'translate('+(away*4)+'px,2%) scale(.97,.96)'},{transform:'none'}
  ],{duration:period*.22,delay:-impact*period*.22,easing:'cubic-bezier(.23,1,.32,1)'});
 }
}
function drawLinks(now){
 ink.clearRect(0,0,state.metrics.width,state.metrics.height);
 if(state.settings.showTeamLinks&&lead){
  for(const a of actors.values()){
   if(a===lead)continue;
   const origin=actors.get(a.member.parentWorkerId)||lead;
   const reviewing=a.member.role==='reviewer';
   const t=motion.matches?.5:(now/2150+a.member.slotIndex*.21)%1;
   beam(origin,a,reviewing?1-t:t,reviewing?'#bda7ff':a.style.accent,false);
  }
 }
 flights=flights.filter(f=>now-f.now<950&&actors.has(f.from.id)&&actors.has(f.to.id));
 if(!motion.matches)for(const f of flights)beam(f.from,f.to,(now-f.now)/950,f.color,true);
}
function drawSprite(a,now){
 const {asset,ctx,canvas,whip,petting,dragging,cowering}=a;
 ctx.clearRect(0,0,canvas.width,canvas.height);
 if(!asset?.image.naturalWidth)return;
 const age=now-a.pat;
 let pose=whip?asset.reviewPose:cowering?asset.cowerPose:a.member?.petStatus||state.tasks[0]?.status||'idle';
 if(petting)pose='ready';
 if(dragging&&asset.animations.dragging)pose='dragging';
 if(a.pose!==pose){a.pose=pose;a.start=now}
 const {row,frames,fps}=asset.animations[pose];
 const {frameWidth:w,frameHeight:h}=asset,k=canvas.width/Math.max(w,h)*.94;
 let frame,flipX=1,palmX,palmY,face;
 if(whip){
  // Wind up and return to the striking pose at contact, not on the idle pose clock.
  const count=asset.art?.hands.length||frames;
  const step=whip.progress>=.48?0:Math.floor(whip.progress/.48*count);
  const hand=asset.art?.hands[step];
  if(hand)face=asset.art.faces[step%asset.art.faces.length];
  frame=hand?hand[0]:step;
  palmX=hand?hand[1]+.5:w*.24;palmY=hand?hand[2]+.5:h*.55;
  const rawHandSide=palmX<w/2?-1:1;
  flipX=whip.side*rawHandSide;
 }else{
  const duration=frames*1000/fps,hold={idle:6000,ready:7000,needs_input:6000,blocked:9000}[pose]||0;
  const elapsed=(now-a.start)%(duration+hold);
  frame=motion.matches?0:petting?Math.floor(age*frames/850):elapsed>=duration?0:Math.floor(elapsed*fps/1000);
 }
 const bounce=motion.matches||!petting?0:Math.sin(Math.min(1,age/425)*Math.PI);
 const anchorY=.97-.065*bounce;
 ctx.save();ctx.translate(canvas.width/2,canvas.height*anchorY);
 const breath=motion.matches?0:Math.sin(now*Math.PI/2100+a.x);
 const sx=flipX*(1-breath*.004),sy=1+breath*.008-bounce*.04;
 if(!whip&&!motion.matches)ctx.rotate(Math.sin(now*Math.PI/3450+a.x)*.009);
 ctx.scale(sx,sy);
 ctx.drawImage(asset.image,frame*w,row*h,w,h,-w*k/2,-h*k,w*k,h*k);
 if(face||cowering&&asset.art){
  ctx.translate(-w*k/2,-h*k);ctx.scale(k,k);
  if(face)smirk(ctx,asset.art.skin,face);
  else tearyEyes(ctx,asset.art.eyes,now);
 }
 ctx.restore();
 if(whip){
  const scale=k*a.size/canvas.width;
  drawWhip(a,(palmX-w/2)*scale*sx,(anchorY-.5)*a.size+(palmY-h)*scale*sy);
 }
 if(petting){
  const t=age/850;
  ctx.save();ctx.scale(canvas.width/100,canvas.height/100);ctx.fillStyle='#ff608f';ctx.globalAlpha=1-t*t;
  for(const x of [14,80,91]){
   const y=motion.matches?22:45-(x===80?36:27)*t;
   ctx.beginPath();ctx.moveTo(x,y);ctx.bezierCurveTo(x-12,y-8,x-4,y-13,x,y-8);ctx.bezierCurveTo(x+4,y-13,x+12,y-8,x,y);ctx.fill();
  }
  ctx.restore();
 }
}
function hit(x,y,touch=false){
 const el=document.elementFromPoint(x,y);
 if(el?.closest('.voice'))return {el};
 const box=el?.closest('.actor');
 let actor;
 if(box)for(const a of actors.values())if(a.box===box){actor=a;break}
 if(actor&&(!stage||touch)&&!el.closest('button'))return {actor,el};
 if(el===actor?.canvas&&actor){
  const rect=el.getBoundingClientRect();
  if(!(rect.width>0&&rect.height>0&&el.width&&el.height))return {};
  const px=Math.max(0,Math.min(el.width-1,Math.floor((x-rect.left)*el.width/rect.width)));
  const py=Math.max(0,Math.min(el.height-1,Math.floor((y-rect.top)*el.height/rect.height)));
  if(actor.ctx.getImageData(px,py,1,1).data[3]<=16){
   // The sprite can cover the base even where its pixels are transparent.
   if(!stage||!document.elementsFromPoint(x,y).some(layer=>box.contains(layer)&&layer.matches('.deck,.ground,.halo')))return {};
  }
  return {actor,el};
 }
 return el?.closest('.glass,button,#sessions,.deck,.ground,.halo')?{actor,el}:{};
}
function track(point){
 pointer=point;
 const {el}=pressed?{}:hit(point.x,point.y);
 const active=!!(pressed||el||!state?.settings.clickThroughEmpty);
 if(active!==interactive){bridge.setInteractive(active);interactive=active}
}
function pet(actor){
 actor.pat=performance.now();
 if(stage)speak(actor,pick(actor.style.pettedLines),actor.pat);
 else if(!actor.profile)speak(actor,'谢谢摸摸头！',actor.pat);
 draw();
}
document.addEventListener('pointerdown',e=>{if(!picker.contains(e.target))bridge.hideMenu()},true);
document.addEventListener('pointerdown',e=>{
 if(pressed||(e.button!==0&&e.pointerType!=='touch'&&e.pointerType!=='pen'))return;
 const {actor,el}=hit(e.clientX,e.clientY,e.pointerType==='touch');
 if(!actor||!el.closest('.sprite,.deck,.ground,.halo'))return;
 pressed={id:e.pointerId,pointerType:e.pointerType,screenX:e.screenX,screenY:e.screenY,clientX:e.clientX,clientY:e.clientY,actor,moved:false};
 try{actor.canvas.setPointerCapture(e.pointerId)}catch{}
 track({x:e.clientX,y:e.clientY});
});
document.addEventListener('pointermove',e=>{
 if(pressed&&pressed.id===e.pointerId){
  if(pressed.pointerType==='mouse'&&(e.buttons&1)===0)return release(e);
  const {screenX,screenY,clientX,clientY}=e;
  if(!pressed.moved&&!state.settings.positionLocked&&(
   Math.hypot(screenX-pressed.screenX,screenY-pressed.screenY)>=4||
   Math.hypot(clientX-pressed.clientX,clientY-pressed.clientY)>=4)){
   pressed.moved=true;root.classList.add('dragging');
   bridge.beginDrag({screenX,screenY,clientX,clientY,pointerType:e.pointerType});
   if(!stage&&!pressed.actor.profile)speak(pressed.actor,'要带我去哪儿呀？',performance.now());
   draw();
  }
  if(pressed.moved)bridge.dragMove({screenX,screenY,clientX,clientY});
 }
 track({x:e.clientX,y:e.clientY});
});
function release(e){
 if(!pressed)return;
 const {actor,moved}=pressed;pressed=null;
 if(moved){root.classList.remove('dragging');bridge.endDrag()}
 else if(e?.type==='pointerup'&&actors.get(actor.id)===actor)pet(actor);
 track(e?{x:e.clientX,y:e.clientY}:pointer);
}
for(const type of ['pointerup','pointercancel'])window.addEventListener(type,e=>{
 if(pressed?.id===e.pointerId)release(e);
});
window.addEventListener('mouseup',e=>{
 if(pressed?.pointerType==='mouse'&&e.button===0)release(e);
});
document.addEventListener('contextmenu',e=>{
 e.preventDefault();
 bridge.showMenu();
});
let workAt=0,timer;
function draw(){
 clearTimeout(timer);
 if(!state)return;
 const now=performance.now();
 paint.clearRect(0,0,state.metrics.width,state.metrics.height);
 if(stage){
  if(now>=workAt){
   const working=[...actors.values()].filter(a=>a.member.petStatus==='running'&&now>=a.until);
   if(state.settings.showTeamMessages&&working.length){
    const a=pick(working);speak(a,pick(a.style.workLines),now);
   }
   workAt=now+30000+Math.random()*30000;
  }
 }else{
  ink.clearRect(0,0,state.metrics.width,state.metrics.height);
  singleSpeech(actors.get(null),now);
 }
 if(state.bubblePreviewSeq>previewSeq){
  previewSeq=state.bubblePreviewSeq;preview(now);
 }
 if(reply&&now>=reply.at){
  if(actors.get(reply.actor.id)===reply.actor)previewLine(reply.actor,now);
  reply=null;
 }
 for(let row=subtitles.lastElementChild,previous;row;row=previous){
  previous=row.previousElementSibling;
  if(now>=row.until+210)row.remove();
  else if(now>=row.until)row.classList.add('leaving');
 }
 for(const a of actors.values()){
  if(bubbleStyle==='subtitle')tickMicro(a,now);
  else tickSpeech(a,now);
  a.petting=now-a.pat<850;a.dragging=pressed?.actor===a&&pressed.moved;
  a.cowering=false;
 }
 // A worker can precede its reviewer in the roster. Resolve both poses before painting either.
 if(stage)for(const a of actors.values())if(a.member.role==='reviewer')syncReview(a,now);
 for(const a of actors.values())drawSprite(a,now);
 if(layoutSpeech)positionSpeech();
 if(stage)drawLinks(now);
 track(pointer);
 timer=setTimeout(draw,motion.matches?150:34);
}
function update(next){
 const reset=team?.leadId!==next.team?.leadId||team?.serverId!==next.team?.serverId;
 const nextStage=!!next.team&&!next.collapsed;
 const newCycle=reset||teamCycle!==next.team?.cycleNumber;
 if(newCycle){
  teamCycle=next.team?.cycleNumber;
  latest=0;flights=[];
 }
 if(newCycle||stage!==nextStage||bubbleStyle!==next.settings.bubbleStyle||
    stage&&state.settings.showTeamMessages&&!next.settings.showTeamMessages)clearSpeech();
 bubbleStyle=next.settings.bubbleStyle;
 root.dataset.bubbleStyle=bubbleStyle;
 state=next;team=state.team;stage=nextStage;
 if(pressed&&state.settings.positionLocked)release();
 root.classList.toggle('locked',state.settings.positionLocked);
 const css=document.documentElement.style;
 css.colorScheme=state.theme.mode;
 for(const [key,value] of Object.entries(state.theme))if(key!=='mode')css.setProperty('--'+key,value);
 if(reset){
  rosterPage=page=0;
  for(const a of actors.values())resetReview(a);
  actors.clear();$('actors').replaceChildren();
 }
 document.body.style.fontFamily=state.fontFamily+', \"Segoe UI\", sans-serif';
 if(reset||!stage||!actors.size)workAt=performance.now()+30000;
 renderApproval();layout();messages(reset);
 draw();
}
bridge.onAssets(list=>{
 for(const descriptor of list){
  const image=new Image(),asset={...descriptor,image};
  const poses=asset.animations;
  // Imported skins may share a single row across all poses. Never drop the interaction.
  const running=poses.running?.row,ready=poses.ready?.row;
  asset.reviewPose=['needs_input','ready','idle'].find(p=>poses[p]&&poses[p].row!==running)
   ??['needs_input','idle','ready','running'].find(p=>poses[p]);
  asset.cowerPose=['blocked','idle','needs_input'].find(p=>poses[p]&&poses[p].row!==running&&poses[p].row!==ready)
   ??['blocked','idle','needs_input','running'].find(p=>poses[p]&&poses[p].row!==ready)
   ??['blocked','idle','needs_input','running','ready'].find(p=>poses[p]);
  if(asset.builtIn)asset.art=reviewArt[asset.id];
  assets.set(asset.id,asset);
  image.onload=()=>{if(state&&assets.get(asset.id)===asset){layout();draw()}};
  image.onerror=()=>fail('无法加载桌宠图集：'+asset.name);
  image.src=asset.spriteUrl;
 }
});
bridge.onState(update);bridge.onPointer(track);bridge.onToast(toast);
addEventListener('resize',()=>{if(state){layout();draw()}});
bridge.ready().catch(fail);
},{once:true});
</script></body></html>`;
