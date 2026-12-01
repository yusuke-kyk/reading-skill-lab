import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JB_MESSAGES,JB_IMAGE,selectJBMessage,attachJBImageFallback} from '../jb.js';
import {questionKey} from '../quiz.js';
const bank=JSON.parse(readFileSync(new URL('../data/questions.json',import.meta.url)));
const record=(q,isCorrect=true)=>({questionKey:questionKey(q),category:q.category,selected:q.answer,isCorrect,answeredAt:new Date().toISOString(),sessionId:'test'});
const select=(n,extra={})=>selectJBMessage({questions:bank.questions,attempts:bank.questions.slice(0,n).map(q=>record(q)),...extra},()=>0);
test('JBの画像パスと7種類のセリフ、初回と通常利用の切り替え',()=>{
  assert.equal(JB_IMAGE.src,'./assets/jb.png');assert.equal(Object.keys(JB_MESSAGES).length,7);
  assert.equal(select(0),JB_MESSAGES.welcome);assert.equal(select(1),JB_MESSAGES.steady);
  assert.equal(selectJBMessage({questions:bank.questions,attempts:[record(bank.questions[0])]},()=>0.9),JB_MESSAGES.careful);
  assert.notEqual(select(0,{timeoutCount:1}),JB_MESSAGES.welcome);
  assert.notEqual(select(0,{checkCount:1}),JB_MESSAGES.welcome);
  assert.deepEqual([...readFileSync(new URL('../assets/jb.png',import.meta.url)).subarray(0,8)],[137,80,78,71,13,10,26,10]);
});
test('進捗50%・80%・全問の境界でセリフを変更',()=>{
  assert.equal(select(34),JB_MESSAGES.steady);assert.equal(select(35),JB_MESSAGES.progress);
  assert.equal(select(55),JB_MESSAGES.progress);assert.equal(select(56),JB_MESSAGES.advanced);
  assert.equal(select(69),JB_MESSAGES.advanced);assert.equal(select(70),JB_MESSAGES.complete);
});
test('復習待ちを優先し、旧版と繰り返し解答で進捗を増やさない',()=>{
  const q=bank.questions[0],wrong=record(q,false);
  assert.equal(select(70,{attempts:[...bank.questions.map(q=>record(q)),wrong]}),JB_MESSAGES.review);
  assert.equal(select(1,{attempts:[wrong,record(q)]}),JB_MESSAGES.steady);
  assert.equal(select(0,{attempts:[{...wrong,questionKey:q.id+'@0'}]}),JB_MESSAGES.steady);
  assert.equal(select(0,{attempts:Array(70).fill(record(q))}),JB_MESSAGES.steady);
});
test('メッセージ集計は問題・履歴・入力を変更しない',()=>{
  const input={questions:bank.questions,attempts:bank.questions.slice(0,40).map(q=>record(q)),timeoutCount:3,checkCount:2};
  const before=JSON.stringify(input);for(let i=0;i<3;i++)selectJBMessage(input);
  assert.equal(JSON.stringify(input),before);
});
test('画像エラーとキャッシュ済み失敗を安全な文字プレースホルダーで扱う',()=>{
  let listener;const fallback={hidden:true};
  const image={hidden:false,complete:false,naturalWidth:0,addEventListener(name,callback){assert.equal(name,'error');listener=callback}};
  attachJBImageFallback(image,fallback);assert.equal(fallback.hidden,true);listener();assert.equal(image.hidden,true);assert.equal(fallback.hidden,false);
  const cached={hidden:false,complete:true,naturalWidth:0,addEventListener(){}};const second={hidden:true};
  attachJBImageFallback(cached,second);assert.equal(second.hidden,false);
  assert.doesNotThrow(()=>attachJBImageFallback(null,null));
});
