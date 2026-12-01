import {before, after, test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {chromium, devices} from 'playwright';
import {STORAGE_KEY} from '../../progress.js';
import {TIMEOUT_KEY} from '../../challenge.js';

// 本物のDOM・ネイティブsetInterval/clearIntervalを使い、時計だけを制御する。
const root = new URL('../../',import.meta.url);
const bank = JSON.parse(await readFile(new URL('data/questions.json',root),'utf8'));
let server, browser, base;
before(async()=>{
  server=createServer(async(req,res)=>{
    const pathname=new URL(req.url,'http://localhost').pathname;
    if(pathname==='/favicon.ico'){res.writeHead(204).end();return}
    const name=pathname.replace(/^\/reading-skill-lab\//,'')||'index.html';
    if(!/^(?:index\.html|styles\.css|[a-z]+\.js|data\/questions\.json|assets\/jb\.png)$/.test(name)){res.writeHead(404).end();return}
    try {
      const body=await readFile(new URL(name,root));
      const type=name.endsWith('.png')?'image/png':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':name.endsWith('.json')?'application/json':'text/html';
      res.writeHead(200,{'Content-Type':`${type}; charset=utf-8`});res.end(body);
    } catch {res.writeHead(404).end()}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  base=`http://127.0.0.1:${server.address().port}/reading-skill-lab/`;
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||undefined,headless:true});
});
after(async()=>{await browser?.close();await new Promise(resolve=>server?.close(resolve))});

const profiles=[['PC',{viewport:{width:1280,height:900}}],['iPhone相当のChromium',devices['iPhone 13']]];
for(const [profile,options] of profiles) {
  async function run(t,callback,{clock=true}={}) {
    const context=await browser.newContext(options),page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('console',message=>{if(message.type()==='error')errors.push(message.text())});
    page.on('dialog',dialog=>dialog.accept());
    t.after(async()=>{await context.close();assert.deepEqual(errors,[],'未処理例外・コンソールエラーがないこと')});
    if(clock){await page.clock.install({time:new Date('2026-11-30T00:00:00Z')});await page.clock.pauseAt(new Date('2026-11-30T00:00:00Z'))}
    await page.goto(base);await page.locator('[data-category="DEP"]').waitFor();
    await callback(page);
  }
  async function start(page,{timed=true,category='DEP'}={}) {
    if(category)await page.locator(`[data-category="${category}"]`).click();else await page.locator('[data-mode="random"]').click();
    if(timed)await page.locator('[name="pace"][value="timed"]').check();
    await page.getByRole('button',{name:'開始する',exact:false}).click();
    await page.locator('[name="answer"]').first().waitFor();
  }
  async function choose(page,correct=true) {
    const text=await page.locator('.question-title').innerText();
    const passage=await page.locator('.passage').count()?await page.locator('.passage').innerText():'';
    const q=bank.questions.find(q=>q.question===text&&q.passage===passage);
    assert.ok(q);await page.locator(`[name="answer"][value="${correct?q.answer:q.options.find(o=>o.id!==q.answer).id}"]`).check();
  }
  async function quit(page) {
    await page.locator('#quit').click();await page.locator('[data-category="DEP"]').waitFor();
  }
  async function count(page,key) {return page.evaluate(key=>JSON.parse(localStorage.getItem(key)||'[]').length,key)}

  test(`${profile}: ネイティブタイマーで解答・解説・次問・ホームへ戻る`,async t=>run(t,async page=>{
    await start(page);await choose(page);await page.locator('#submit').click();
    assert.match(await page.locator('#feedback').innerText(),/○ 正解/);assert.match(await page.locator('#feedback').innerText(),/着眼点/);
    assert.equal(await page.locator('#next').count(),1);assert.equal(await page.locator('input[name="answer"]:disabled').count(),4);
    assert.equal(await page.locator('#submit').isDisabled(),true);assert.equal(await count(page,STORAGE_KEY),1);
    await page.locator('#next').click();assert.equal(await page.locator('#remaining').innerText(),'残り60秒');
    await quit(page);
    await start(page);await choose(page,false);await page.locator('#submit').click();await quit(page);
  },{clock:false}));

  test(`${profile}: 解答前・解答後・時間切れ後にホームへ戻り、旧タイマーを停止`,async t=>run(t,async page=>{
    await start(page);await quit(page);await page.clock.fastForward(70_000);assert.equal(await count(page,TIMEOUT_KEY),0);
    await start(page);await choose(page);await page.locator('#submit').click();const frozen=await page.locator('#remaining').innerText();
    await page.clock.fastForward(90_000);assert.equal(await page.locator('#remaining').innerText(),frozen);assert.equal(await count(page,TIMEOUT_KEY),0);await quit(page);
    await start(page);await page.clock.fastForward(60_000);assert.match(await page.locator('#feedback').innerText(),/時間切れ（無回答）/);
    assert.equal(await page.locator('input[name="answer"]:disabled').count(),4);assert.equal(await page.locator('#submit').isDisabled(),true);
    await quit(page);await page.clock.fastForward(70_000);assert.equal(await count(page,TIMEOUT_KEY),1);
  }));

  test(`${profile}: 期限直前の確定・期限同時のクリック・二重処理防止・次問リセット`,async t=>run(t,async page=>{
    await start(page);await choose(page);await page.clock.fastForward(59_999);await page.locator('#submit').click();
    assert.match(await page.locator('#feedback').innerText(),/○ 正解/);assert.equal(await count(page,STORAGE_KEY),1);
    await page.clock.fastForward(90_000);assert.equal(await count(page,TIMEOUT_KEY),0);
    await page.locator('#next').click();assert.equal(await page.locator('#remaining').innerText(),'残り60秒');await choose(page);
    const current=await page.evaluate(()=>Date.now());await page.clock.setSystemTime(current+60_000);
    // setSystemTimeはintervalを走らせない。解答ボタン側が期限を再判定する。
    await page.locator('#submit').click();assert.match(await page.locator('#feedback').innerText(),/時間切れ/);
    await page.evaluate(()=>{document.querySelector('#answer-form').requestSubmit();document.dispatchEvent(new Event('visibilitychange'))});
    await page.clock.fastForward(70_000);assert.equal(await count(page,STORAGE_KEY),1);assert.equal(await count(page,TIMEOUT_KEY),1);
    await page.locator('#next').click();assert.equal(await page.locator('#remaining').innerText(),'残り60秒');
    await page.clock.fastForward(50_000);assert.equal(await page.locator('#remaining').innerText(),'残り10秒');
    assert.equal(await page.locator('#time-bar').evaluate(el=>el.classList.contains('urgent')),true);
    const before=await page.evaluate(()=>localStorage.getItem('reading-skill-lab:progress:v1'));
    await page.clock.setSystemTime((await page.evaluate(()=>Date.now()))+20_000);
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    assert.match(await page.locator('#feedback').innerText(),/時間切れ/);assert.equal(await page.evaluate(()=>localStorage.getItem('reading-skill-lab:progress:v1')),before);
    await quit(page);
  }));

  test(`${profile}: 通常演習・21問チェック・復習と保存形式を維持`,async t=>run(t,async page=>{
    await start(page,{timed:false,category:null});assert.equal(await page.locator('#time-bar').count(),0);
    await page.clock.fastForward(120_000);await choose(page,false);await page.locator('#submit').click();assert.match(await page.locator('#feedback').innerText(),/× 不正解/);
    const history=await page.evaluate(()=>JSON.parse(localStorage.getItem('reading-skill-lab:progress:v1')));
    assert.deepEqual(Object.keys(history[0]).sort(),['questionKey','category','selected','isCorrect','answeredAt','sessionId'].sort());
    await quit(page);await page.locator('[data-mode="review"]').click();await page.getByRole('button',{name:'開始する',exact:false}).click();
    assert.equal(await page.locator('#time-bar').count(),0);await quit(page);
    await page.locator('#check').click();await page.locator('#start-check').click();assert.equal(await page.locator('#time-bar').count(),0);
    await choose(page);await page.locator('#submit').click();assert.match(await page.locator('#feedback').innerText(),/正誤・解説は最後に表示/);await quit(page);
    await page.locator('#report').click();assert.match(await page.locator('main').innerText(),/学習レポート/);
  }));

  test(`${profile}: 表問題の実DOM・バー配置・横スクロールなし`,async t=>run(t,async page=>{
    await start(page,{category:'REP'});assert.equal(await page.locator('table').count(),1);assert.equal(await page.locator('#time-bar').isVisible(),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    const timer=await page.locator('.question-timer').boundingBox(),question=await page.locator('.question-title').boundingBox();assert.ok(timer.y+timer.height<=question.y);
    await page.setViewportSize({width:360,height:780});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
    await choose(page);await page.locator('#submit').click();assert.equal(await page.locator('#next').isVisible(),true);await quit(page);
  }));
}
