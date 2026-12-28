// Runs an ego-browser style script on bareweb: node bw.mjs BINARY SCRIPT [flags]
import {spawn} from 'node:child_process';import {createInterface} from 'node:readline';import {pathToFileURL} from 'node:url';
const [bin,script,...flags]=process.argv.slice(2);const sleep=ms=>new Promise(r=>setTimeout(r,ms));
let c,wait=[],dead='';
const start=()=>{dead='';c=spawn(bin,['--headless','--agent','--profile','compat','--js-mem','1024','--js-timeout','30000','--timeout','30','--max-bytes','33554432',...flags],{stdio:['pipe','pipe','pipe']});let err='';c.stderr.on('data',d=>err=(err+d).slice(-500));const me=c;createInterface({input:c.stdout}).on('line',l=>{const w=wait.shift();if(w)w[0](JSON.parse(l))});c.on('exit',(a,b)=>{if(me!==c)return;dead=`bareweb exited ${a??b} ${err.split('\n').slice(-3).join(' ').slice(0,200)}`;for(const w of wait.splice(0))w[1](Error(dead))});c.stdin.on('error',()=>{})};start();
const call=async(method,params={})=>{if(dead)start();const r=await new Promise((ok,no)=>{wait.push([ok,no]);c.stdin.write(JSON.stringify({id:1,method,params})+'\n')});if(!r.ok)throw Error(`${r.error.code}: ${r.error.message}`);return r.result};
const no=n=>async()=>{throw Error('unsupported: '+n)};const src=(f,a)=>typeof f==='function'?`(${f})(${a===undefined?'':JSON.stringify(a)})`:String(f);
const target=async s=>{let m;if((m=/^(?:@|ref=)(\d+)$/.exec(s)))return{ref:+m[1]};
 let nth=null;if((m=/\s*>>\s*nth=(-?\d+)$/.exec(s))){nth=+m[1];s=s.slice(0,m.index)}
 if((m=/^text=(.*)$/.exec(s)))return{text:m[1].replace(/^"|"$/g,'')};if((m=/^loc=role:\w+\[name=['"](.*)['"]\]$/.exec(s)))return{text:m[1]};
 if((m=/^loc=href:(.*)$/.exec(s)))s=`a[href="${m[1]}"]`;s=s.replace(/^(loc=css:|css=)/,'');
 if(nth&&nth!==0){await p.evaluate(`(()=>{const e=[...document.querySelectorAll(${JSON.stringify(s)})].at(${nth});e&&e.setAttribute('data-bw','1')})()`);s='[data-bw="1"]'}return{selector:s}};
let last=null;
const p={label:'p1',goto:async u=>{const r=await call('navigate',{url:u});await call('wait_timers',{ms:1}).catch(()=>{});return r},
 evaluate:async(f,a)=>{const r=(await call('eval',{code:`JSON.stringify(${src(f,a)})`})).result;return r===undefined||r==='undefined'||r==='null'?undefined:JSON.parse(r)},
 waitForFunction:async(f,a,{timeout=30000}={})=>{const end=performance.now()+timeout;let e='';for(;;){try{if(await p.evaluate(`!!${src(f,a)}`))return true}catch(x){e=x.message;if(dead)throw x}if(performance.now()>end)throw Error('timed out '+e);await call('wait_timers',{ms:20}).catch(()=>{});await sleep(5)}},
 click:async s=>{const t=await target(s);await call('click',t);return{}},fill:async(s,v)=>{last=await target(s);await call('fill',{...last,value:String(v)})},selectOption:async(s,v)=>call('fill',{...await target(s),value:v}),
 snapshot:async()=>{const r=await call('snapshot',{format:'json'});return (r.elements||[]).map(e=>`${e.role||e.tag||e.kind} "${e.text||''}" ref=${e.ref??e.ref_id}`).join('\n')},
 text:async()=>(await call('extract_text')).text,url:async()=>(await call('stats')).url,title:()=>p.evaluate('document.title'),
 waitForURL:async(m,{timeout=30000}={})=>{const end=performance.now()+timeout;for(;;){const u=await p.url();if(m instanceof RegExp?m.test(u):u===m)return;if(performance.now()>end)throw Error('URL is still '+u);await call('wait_timers',{ms:50}).catch(()=>{});await sleep(20)}},
 screenshot:async({path})=>{await call('screenshot',{path});return path},cdp:no('cdp'),hover:no('hover'),dragAndDrop:no('drag and drop'),setInputFiles:no('file upload'),acceptDialog:no('dialogs'),
 waitForEvent:n=>{const x=Promise.reject(Error('unsupported: '+n));x.catch(()=>{});return x},mouse:{click:no('mouse')},keyboard:{type:no('keyboard'),press:async k=>{if(k!=='Enter'||!last)throw Error('unsupported: keyboard');await call('submit',last)}},close:async()=>{}};
Object.assign(globalThis,{BAREWEB:1,createTaskSpace:async()=>({page:()=>p,finish:async()=>{}})});
try{await import(pathToFileURL(script))}catch(e){console.log('SCRIPT',e.message)}
if(process.env.BW_STATS)try{const{execSync}=await import('node:child_process');console.log('STATS',execSync(process.env.BW_STATS).toString().trim())}catch(e){console.log('STATS failed')}
c.stdin.end();c.kill();process.exit(0);
