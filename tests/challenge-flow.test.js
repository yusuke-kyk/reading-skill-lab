import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {STORAGE_KEY} from '../progress.js';
import {TIMEOUT_KEY} from '../challenge.js';
const bank=JSON.parse(readFileSync(new URL('../data/questions.json',import.meta.url)));
const escape=v=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
test('通常・時間制限・期限直前確定・期限到達・結果集計・画面離脱・全削除',async()=>{
  let html='',feedback='',now=0,serial=0;
  const els=new Map(),store=new Map(),jobs=new Map(),listeners=new Map();
  const el=k=>{if(!els.has(k))els.set(k,{focus(){},classList:{toggle(name,value){this[name]=value}},dataset:{}});return els.get(k)};
  const controls=[{disabled:false},{disabled:false}];
  const answer={elements:{answer:{value:''}},querySelectorAll:selector=>selector==='input,button'?controls:[]};
  const setup={elements:{count:{value:'3'},prioritize:{checked:true},pace:{value:'normal'}}};
  const app={set innerHTML(v){html=v;feedback='';answer.elements.answer.value='';controls.forEach(c=>c.disabled=false)},focus(){},querySelectorAll(selector){
    if(selector==='[data-mode]')return ['random','review'].map(mode=>Object.assign(el(mode),{dataset:{mode}}));
    if(selector==='[data-category]')return bank.categories.map(c=>Object.assign(el(c.id),{dataset:{category:c.id}}));
    return [];
  }};
  const feed={set innerHTML(v){feedback=v},querySelector:()=>({focus(){}})};
  const keys=['document','window','fetch','localStorage','confirm','setInterval','clearInterval'];
  const descriptors=Object.fromEntries(keys.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)])),oldNow=Date.now;
  const tick=()=>{for(const job of [...jobs.values()])job()};
  const current=()=>bank.questions.find(q=>html.includes(escape(q.question))&&q.options.every(o=>html.includes(escape(o.text))));
  const submit=value=>{answer.elements.answer.value=value;answer.onchange();answer.onsubmit({preventDefault(){}})};
  const begin=(mode='random',pace='normal',count='3')=>{el(mode).onclick();setup.elements.pace.value=pace;setup.elements.count.value=count;setup.onsubmit({preventDefault(){}})};
  try {
    Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
    globalThis.document={querySelector:k=>k==='#app'?app:k==='#answer-form'?answer:k==='#setup-form'?setup:k==='#feedback'?feed:el(k),addEventListener:(name,cb)=>listeners.set(name,cb)};
    globalThis.window={scrollTo(){},addEventListener:(name,cb)=>listeners.set(name,cb)};
    globalThis.fetch=async()=>({ok:true,json:async()=>bank});globalThis.confirm=()=>true;
    Date.now=()=>now;globalThis.setInterval=cb=>{jobs.set(++serial,cb);return serial};globalThis.clearInterval=id=>jobs.delete(id);
    await import('../app.js');await new Promise(r=>setImmediate(r));
    el('random').onclick();assert.match(html,/value="normal" checked/);assert.match(html,/上級チャレンジ/);
    begin();assert.doesNotMatch(html,/id="time-bar"/);now+=120000;tick();submit(current().answer);assert.match(feedback,/○ 正解/);assert.equal(jobs.size,0);
    el('#quit').onclick();const oldHistory=store.get(STORAGE_KEY);
    begin('DEP','timed');assert.match(html,/id="time-bar"/);assert.equal(el('#time-bar').value,60);
    now+=59999;submit(current().answer);assert.match(feedback,/○ 正解/);assert.equal(jobs.size,0);
    now+=100000;tick();assert.equal(store.has(TIMEOUT_KEY),false);
    el('#next').onclick();assert.equal(el('#time-bar').value,60);
    now+=50000;tick();assert.equal(el('#remaining').textContent,'残り10秒');assert.equal(el('#time-bar').classList.urgent,true);
    const beforeTimeout=store.get(STORAGE_KEY);now+=10000;
    // intervalがまだ発火していなくても、期限ちょうどの解答は時間切れ。
    submit(current().answer);assert.match(feedback,/時間切れ（無回答）/);assert.match(feedback,/正解：/);assert.ok(controls.every(c=>c.disabled));
    assert.equal(store.get(STORAGE_KEY),beforeTimeout);answer.onsubmit({preventDefault(){}});tick();assert.equal(JSON.parse(store.get(TIMEOUT_KEY)).length,1);
    el('#next').onclick();assert.equal(el('#time-bar').value,60);
    const q=current();submit(q.options.find(o=>o.id!==q.answer).id);assert.match(feedback,/× 不正解/);
    el('#next').onclick();assert.match(html,/正解数 1問 ／ 不正解数 1問 ／ 時間切れ数 1問/);assert.match(html,/50%/);
    assert.deepEqual(JSON.parse(store.get(STORAGE_KEY)).slice(0,1),JSON.parse(oldHistory));
    el('#home').onclick();begin('random','timed','1');const beforeLeave=store.get(TIMEOUT_KEY);el('#quit').onclick();now+=70000;tick();assert.equal(store.get(TIMEOUT_KEY),beforeLeave);assert.equal(jobs.size,0);
    begin('random','timed','1');now+=70000;listeners.get('visibilitychange')();assert.match(feedback,/時間切れ/);assert.equal(jobs.size,0);el('#next').onclick();assert.match(html,/正答率（時間切れを除く） <b>—/);
    el('#home').onclick();begin('review','timed','1');assert.doesNotMatch(html,/id="time-bar"/);assert.equal(jobs.size,0);el('#quit').onclick();
    el('#check').onclick();el('#start-check').onclick();assert.doesNotMatch(html,/id="time-bar"/);assert.equal(jobs.size,0);el('#quit').onclick();
    const beforeCancel=store.get(TIMEOUT_KEY);globalThis.confirm=()=>false;el('#reset').onclick();assert.equal(store.get(TIMEOUT_KEY),beforeCancel);
    globalThis.confirm=()=>true;el('#reset').onclick();assert.equal(store.has(TIMEOUT_KEY),false);assert.equal(store.has(STORAGE_KEY),false);
  } finally {
    Date.now=oldNow;for(const k of keys){if(descriptors[k])Object.defineProperty(globalThis,k,descriptors[k]);else delete globalThis[k]}
  }
});
