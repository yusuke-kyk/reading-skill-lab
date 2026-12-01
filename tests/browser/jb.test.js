import {before,after,test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {JB_MESSAGES} from '../../jb.js';
import {questionKey} from '../../quiz.js';
import {createCheckPlan,completeCheck,CHECK_KEY} from '../../check.js';
import {STORAGE_KEY} from '../../progress.js';
import {TIMEOUT_KEY} from '../../challenge.js';
const root=new URL('../../',import.meta.url),bank=JSON.parse(await readFile(new URL('data/questions.json',root),'utf8'));
let server,browser,base;
before(async()=>{
  server=createServer(async(req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path==='/favicon.ico'){res.writeHead(204).end();return}
    const name=path.replace(/^\/reading-skill-lab\//,'')||'index.html';
    if(!/^(?:index\.html|styles\.css|[a-z]+\.js|data\/questions\.json|assets\/jb\.png)$/.test(name)){res.writeHead(404).end();return}
    try {const body=await readFile(new URL(name,root));const mime=name.endsWith('.png')?'image/png':name.endsWith('.js')?'text/javascript':name.endsWith('.json')?'application/json':name.endsWith('.css')?'text/css':'text/html';res.writeHead(200,{'Content-Type':mime});res.end(body)}catch{res.writeHead(404).end()}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));base=`http://127.0.0.1:${server.address().port}/reading-skill-lab/`;
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,headless:true});
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve))});
const attempts=n=>bank.questions.slice(0,n).map(q=>({questionKey:questionKey(q),category:q.category,selected:q.answer,isCorrect:true,answeredAt:new Date().toISOString(),sessionId:'existing'}));
const plan=createCheckPlan(bank.questions,bank.categories,[]);
const completed=completeCheck({id:'existing-check',...plan,answers:plan.questions.map(q=>({q,selected:q.answer,isCorrect:true}))},bank.categories);
const events=[{questionKey:questionKey(bank.questions[0]),category:bank.questions[0].category,sessionId:'existing-timeout',timedOutAt:new Date().toISOString()}];
for(const [profile,options] of [['PC',{viewport:{width:1280,height:900}}],['iPhone相当',devices['iPhone 13']]]) {
  async function run(t,callback,{broken=false}={}) {
    const context=await browser.newContext(options),page=await context.newPage(),errors=[],requests=[];
    page.on('pageerror',error=>errors.push(error.message));page.on('console',message=>{if(message.type()==='error' && !(broken && message.location().url.endsWith('/assets/jb.png')))errors.push(message.text())});
    page.on('request',request=>requests.push(request.url()));page.on('dialog',dialog=>dialog.accept());
    t.after(async()=>{await context.close();assert.deepEqual(errors,[]);assert.ok(requests.every(url=>url.startsWith(base)||url.endsWith('/favicon.ico')),'外部API通信なし')});
    if(broken)await page.route('**/assets/jb.png',route=>route.fulfill({status:200,contentType:'image/png',body:'invalid image'}));
    await page.goto(base);await page.locator('.jb-guide').waitFor();await callback(page);
  }
  test(`${profile}: オリジナル画像の読込、PC横並び・スマホ縦並び、320〜1280pxで横スクロールなし`,async t=>run(t,async page=>{
    await page.locator('#jb-image').evaluate(img=>img.decode());assert.equal(await page.locator('#jb-image').getAttribute('src'),'./assets/jb.png');
    assert.equal(await page.locator('#jb-image').evaluate(img=>img.naturalWidth),1024);
    assert.equal(await page.locator('.jb-message').innerText(),`読解力ラボの案内役 · JB先生\n\n${JB_MESSAGES.welcome}`);
    for(const width of [320,360,390,540,768,1280]) {
      await page.setViewportSize({width,height:900});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const image=await page.locator('.jb-portrait').boundingBox(),bubble=await page.locator('.jb-message').boundingBox();
      assert.ok(image.width<=144);if(width>540)assert.ok(image.x+image.width<bubble.x);else assert.ok(image.y+image.height<bubble.y);
    }
  }));
  test(`${profile}: 画像の復号失敗と再読込でも代替表示・ホーム操作が継続`,async t=>run(t,async page=>{
    await page.locator('#jb-fallback').waitFor({state:'visible'});assert.equal(await page.locator('#jb-image').isVisible(),false);
    assert.match(await page.locator('#jb-fallback').innerText(),/JB先生/);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('[data-category="DEP"]').click();assert.equal(await page.locator('.jb-guide').count(),0);
    await page.locator('#home').click();await page.locator('#jb-fallback').waitFor({state:'visible'});
    await page.route('**/assets/jb.png',route=>route.fulfill({status:404,body:'not found'}));
    await page.reload();await page.locator('#jb-fallback').waitFor({state:'visible'});await page.locator('[data-mode="random"]').click();assert.match(await page.locator('h1').innerText(),/ランダム/);
  },{broken:true}));
  test(`${profile}: 学習条件別のセリフ・3種類の保存データを変更しない`,async t=>run(t,async page=>{
    for(const [n,message] of [[1,null],[35,JB_MESSAGES.progress],[56,JB_MESSAGES.advanced],[70,JB_MESSAGES.complete]]) {
      const values={[STORAGE_KEY]:JSON.stringify(attempts(n)),[CHECK_KEY]:JSON.stringify([completed]),[TIMEOUT_KEY]:JSON.stringify(events)};
      await page.evaluate(values=>{for(const [k,v] of Object.entries(values))localStorage.setItem(k,v)},values);await page.reload();await page.locator('.jb-guide').waitFor();
      const actual=await page.locator('.jb-message > p:last-child').innerText();assert.ok(message?actual===message:[JB_MESSAGES.steady,JB_MESSAGES.careful].includes(actual));
      const stored=await page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),Object.keys(values));assert.deepEqual(stored,values);
    }
    const wrong=attempts(1);wrong[0].isCorrect=false;
    await page.evaluate(([key,value])=>localStorage.setItem(key,value),[STORAGE_KEY,JSON.stringify(wrong)]);await page.reload();
    await page.locator('.jb-guide').waitFor();assert.equal(await page.locator('.jb-message > p:last-child').innerText(),JB_MESSAGES.review);
  }));
  test(`${profile}: 全演習への遷移、問題・診断・チャレンジ・レポートはJB非表示`,async t=>run(t,async page=>{
    // 復習待ちを用意。操作前後に既存データが維持されることも確認する。
    const old=attempts(1);old[0].isCorrect=false;
    const values={[STORAGE_KEY]:JSON.stringify(old),[CHECK_KEY]:JSON.stringify([completed]),[TIMEOUT_KEY]:JSON.stringify(events)};
    await page.evaluate(values=>{for(const [k,v] of Object.entries(values))localStorage.setItem(k,v)},values);await page.reload();await page.locator('.jb-guide').waitFor();
    for(const [selector,timed] of [['[data-category="DEP"]',false],['[data-mode="random"]',false],['[data-mode="review"]',false],['[data-category="REP"]',true]]) {
      await page.locator(selector).click();assert.equal(await page.locator('.jb-guide').count(),0);
      if(timed)await page.locator('[name="pace"][value="timed"]').check();await page.locator('#setup-form .primary').click();
      await page.locator('#answer-form').waitFor();assert.equal(await page.locator('.jb-guide').count(),0);assert.equal(await page.locator('#time-bar').count(),timed?1:0);
      await page.locator('#quit').click();await page.locator('.jb-guide').waitFor();
    }
    await page.locator('#check').click();assert.equal(await page.locator('.jb-guide').count(),0);await page.locator('#start-check').click();await page.locator('#answer-form').waitFor();assert.equal(await page.locator('.jb-guide').count(),0);await page.locator('#quit').click();
    await page.locator('#report').click();assert.equal(await page.locator('.jb-guide').count(),0);await page.locator('#home').click();await page.locator('.jb-guide').waitFor();
    assert.deepEqual(await page.evaluate(keys=>Object.fromEntries(keys.map(k=>[k,localStorage.getItem(k)])),Object.keys(values)),values);
  }));
}
