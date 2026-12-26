export const HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Browser hand-off</title>
<style>
:root{color-scheme:light dark;--bg:#f4f4f2;--card:#fff;--ink:#1b1b1a;--dim:#6d6d68;--line:#d9d9d4;--go:#176b3a}
@media(prefers-color-scheme:dark){:root{--bg:#161615;--card:#232321;--ink:#eeeeea;--dim:#a2a29b;--line:#3a3a37;--go:#2f9a5a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.4 system-ui,sans-serif}
header{position:sticky;top:0;z-index:2;background:var(--bg);padding:8px;display:grid;grid-template-columns:minmax(0,1fr);gap:8px;border-bottom:1px solid var(--line)}
.row{display:flex;gap:8px;align-items:center}button,input,select{font:inherit;color:inherit;background:var(--card);border:1px solid var(--line);border-radius:8px;min-height:44px;padding:0 12px}
input,select{flex:1;min-width:0}button.go{background:var(--go);border-color:var(--go);color:#fff;font-weight:600}
#view{display:block;width:100%;touch-action:pan-y pinch-zoom;background:var(--card);user-select:none;-webkit-user-select:none}
#keys{overflow-x:auto}#keys button{flex:none}#note{padding:16px;color:var(--dim)}
dialog{border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--ink);width:min(92vw,420px);padding:16px}
#list button{display:block;width:100%;text-align:left;margin-top:6px}#list button[aria-current]{border-color:var(--go)}
</style>
<header>
<div class="row"><button id="back" aria-label="Back">←</button><button id="reload" aria-label="Reload">↻</button><input id="url" aria-label="Address" inputmode="url" autocapitalize="off" autocomplete="off" spellcheck="false"><button id="done" class="go">Done</button></div>
<select id="tabs" aria-label="Tab" hidden></select>
<div class="row"><input id="text" type="text" placeholder="Tap a field below, type here" aria-label="Text to type" autocapitalize="off" autocomplete="off" spellcheck="false"><button id="hide" aria-pressed="false">Hide</button><button id="send">Type</button></div>
<div class="row" id="keys"><button data-k="Enter">Enter</button><button data-k="Tab">Tab</button><button data-k="Backspace">⌫</button><button data-k="Escape">Esc</button><button data-s="500">Scroll ↓</button><button data-s="-500">Scroll ↑</button></div>
</header>
<img id="view" alt="The browser page" draggable="false"><p id="note" role="status">Connecting…</p>
<dialog id="menu"><div id="list"></div></dialog>
<dialog id="ask"><p id="msg"></p><div class="row"><input id="answer" aria-label="Answer" hidden></div><div class="row" style="margin-top:12px"><button id="no">Cancel</button><button id="yes" class="go">OK</button></div></dialog>
<script>
const $=id=>document.getElementById(id),key=location.hash.slice(1),head={'x-view':key};let st={width:1280,height:800},seq=-1,over=false,last,mid=[640,400];
const say=t=>{$('note').textContent=t;$('note').hidden=!t};
const act=async o=>{const r=await fetch('/do',{method:'POST',headers:head,body:JSON.stringify(o)});if(!r.ok){say(await r.text());return{}}return r.json()};
const end=t=>{over=true;$('view').hidden=true;document.querySelector('header').hidden=true;document.querySelector('header').style.display='none';for(const d of document.querySelectorAll('dialog[open]'))d.close();say(t)};
const ask=d=>{if(!d){if($('ask').open)$('ask').close();return}if($('ask').open)return;$('msg').textContent=d.message||d.type;$('no').hidden=d.type==='alert';$('answer').hidden=d.type!=='prompt';$('answer').value=d.defaultValue||'';$('ask').showModal()};
// On a phone the page is laid out for the phone, until control goes back.
const fit=()=>{if(innerWidth<700)return act({do:'size',width:innerWidth,height:Math.max(320,innerHeight-document.querySelector('header').offsetHeight)})};
(async()=>{await fit()?.catch?.(()=>{});while(!over){try{const r=await fetch('/frame?after='+seq,{headers:head});if(over)return;if(r.status===403)return end('This link has ended. The agent has control again.');if(!r.ok)throw 0;
seq=+r.headers.get('x-seq');st=JSON.parse(decodeURIComponent(r.headers.get('x-state')));const b=await r.blob();if(last)URL.revokeObjectURL(last);$('view').src=last=URL.createObjectURL(b);say('');document.title=st.name;
if(document.activeElement!==$('url'))$('url').value=st.url;$('tabs').hidden=st.pages.length<2;$('tabs').replaceChildren(...st.pages.map(p=>new Option(p.label+' · '+p.title.slice(0,60),p.label,false,p.label===st.label)));ask(st.dialog)}
catch{say('Connection lost. Trying again…');await new Promise(r=>setTimeout(r,1500))}}})();
$('view').onclick=async e=>{const b=$('view').getBoundingClientRect(),x=(e.clientX-b.left)/b.width*st.width,y=(e.clientY-b.top)/b.height*st.height;mid=[x,y];const r=await act({do:'tap',x,y});
if(r.select){$('list').replaceChildren(...r.select.map(o=>{const n=document.createElement('button');n.textContent=o.label;n.disabled=o.disabled;if(o.selected)n.setAttribute('aria-current','true');n.onclick=()=>{$('menu').close();act({do:'choose',x,y,index:o.i})};return n}));$('menu').showModal()}};
$('view').addEventListener('wheel',e=>{e.preventDefault();act({do:'scroll',x:mid[0],y:mid[1],dx:e.deltaX,dy:e.deltaY})},{passive:false});
$('menu').onclick=e=>{if(e.target===$('menu'))$('menu').close()};
const type=async()=>{const t=$('text').value;$('text').value='';if(t)await act({do:'text',text:t})};
$('send').onclick=type;$('text').onkeydown=async e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();await type();act({do:'key',key:'Enter'})}};
$('hide').onclick=()=>{const h=$('text').type==='text';$('text').type=h?'password':'text';$('hide').setAttribute('aria-pressed',h);$('hide').textContent=h?'Show':'Hide'};
$('keys').onclick=e=>{const d=e.target.dataset;if(d.k)act({do:'key',key:d.k});if(d.s)act({do:'scroll',x:mid[0],y:mid[1],dx:0,dy:+d.s})};
$('url').onkeydown=e=>{if(e.key==='Enter'){act({do:'go',url:$('url').value});$('url').blur()}};
screen.orientation?.addEventListener('change',()=>setTimeout(fit,300));
$('back').onclick=()=>act({do:'back'});$('reload').onclick=()=>act({do:'reload'});$('tabs').onchange=()=>act({do:'page',label:$('tabs').value});
$('yes').onclick=()=>{act({do:'dialog',accept:true,text:$('answer').hidden?undefined:$('answer').value});$('ask').close()};$('no').onclick=()=>{act({do:'dialog',accept:false});$('ask').close()};$('ask').oncancel=e=>e.preventDefault();
$('done').onclick=async()=>{await act({do:'done'});end('Done. The agent has control again; tell it to continue.')};
</script></html>`;
