import test from 'node:test';
import assert from 'node:assert/strict';
import {QuestionTimer,TimeoutRepository,TIMEOUT_KEY} from '../challenge.js';
import {ProgressRepository,STORAGE_KEY} from '../progress.js';
import {analyzeLearning} from '../analytics.js';
const q={id:'DEP-001',version:1,category:'DEP'};
function clock() {
  let now=0, callback, ticks=[],expirations=0,cancels=0,timer;
  timer=new QuestionTimer({now:()=>now,schedule:cb=>{callback=cb;return 1},cancel:()=>cancels++,onTick:r=>ticks.push(r),onExpire:()=>{expirations++;timer.claim()}});
  return {timer,advance:n=>now=n,tick:()=>callback(),get ticks(){return ticks},get expirations(){return expirations},get cancels(){return cancels}};
}
test('期限との差分で60秒から減少し、バックグラウンド遅延後も1回だけ期限処理',()=>{
  const c=clock();assert.equal(c.ticks[0],60000);c.advance(50000);c.tick();assert.equal(c.ticks.at(-1),10000);
  c.advance(90000);c.tick();c.tick();assert.equal(c.ticks.at(-1),0);assert.equal(c.expirations,1);assert.equal(c.timer.claim(),null);
});
test('回答直前の境界判定：59999msは解答、60000ms以降は時間切れ',()=>{
  for(const [time,expected] of [[59999,'answer'],[60000,'timeout'],[60001,'timeout']]) {
    const c=clock();c.advance(time);assert.equal(c.timer.claim(),expected);assert.equal(c.timer.claim(),null);
    c.advance(120000);c.tick();assert.equal(c.expirations,0);assert.equal(c.cancels,1);
  }
});
test('停止後は画面更新・時間切れなし、次問は新しい60秒',()=>{
  const c=clock();c.timer.stop();c.advance(90000);c.tick();assert.equal(c.expirations,0);assert.equal(c.ticks.length,1);
  const next=clock();assert.equal(next.timer.remaining(),60000);
});
test('時間切れの別保存と再読込・二重処理防止、通常履歴と初回最新率を保持',()=>{
  const map=new Map(),store={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const history=new ProgressRepository(()=>store);
  history.recordAttempt({questionKey:'DEP-001@1',category:'DEP',selected:'A',isCorrect:true,answeredAt:new Date().toISOString(),sessionId:'old'});
  const before=map.get(STORAGE_KEY),repo=new TimeoutRepository(()=>store);
  const event={questionKey:'DEP-001@1',category:'DEP',sessionId:'timed',timedOutAt:new Date().toISOString()};
  assert.equal(repo.record(event),true);assert.equal(repo.record(event),false);assert.notEqual(TIMEOUT_KEY,STORAGE_KEY);
  assert.equal(map.get(STORAGE_KEY),before);assert.deepEqual(new TimeoutRepository(()=>store).getEvents(),[event]);
  assert.deepEqual(analyzeLearning([q],[{id:'DEP'}],new ProgressRepository(()=>store).getAttempts()).overall,{total:1,answered:1,firstCorrect:1,latestCorrect:1});
  repo.reset();assert.equal(map.has(TIMEOUT_KEY),false);assert.equal(map.get(STORAGE_KEY),before);
});
test('破損・保存不能を警告し一時記録、削除失敗では保持',()=>{
  const event={questionKey:'DEP-001@1',category:'DEP',sessionId:'s',timedOutAt:new Date().toISOString()};
  for(const provider of [()=>{throw Error('blocked')},()=>({getItem:()=>'{broken',setItem:()=>assert.fail('上書き禁止')}),()=>({getItem:()=>null,setItem:()=>{throw Error('quota')}})]) {
    const repo=new TimeoutRepository(provider);repo.record(event);assert.ok(repo.warning);assert.equal(repo.getEvents().length,1);
    assert.equal(repo.reset(),false);assert.equal(repo.getEvents().length,1);
  }
});

test('既定のブラウザータイマーAPIをglobalThisを受信先にして呼び、停止は1回のみ',()=>{
  const schedule=globalThis.setInterval,cancel=globalThis.clearInterval;let cancelled=0;
  try {
    globalThis.setInterval=function(){assert.equal(this,globalThis);return 42};
    globalThis.clearInterval=function(handle){assert.equal(this,globalThis);assert.equal(handle,42);cancelled++};
    const timer=new QuestionTimer({onTick(){},onExpire(){}});
    timer.claim();timer.stop();timer.refresh();assert.equal(cancelled,1);
  } finally {globalThis.setInterval=schedule;globalThis.clearInterval=cancel}
});
