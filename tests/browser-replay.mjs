/* Author: TABARC-Code */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const browser = await chromium.launch({headless:true});
const failures = [];
try {
  for (const mode of ['canonical', 'attention', 'cricket', 'influence']) {
    const page = await browser.newPage({viewport:{width:1280,height:720}});
    page.on('pageerror', error => failures.push(error.message));
    page.on('console', message => {if(message.type()==='error') failures.push(message.text());});
    const url = new URL(process.env.WBWWB_TEST_URL || 'http://127.0.0.1:4173/');
    url.search = new URLSearchParams({scenario:mode,lang:'en',seed:'replay-check',date:'2026-12-05'}).toString();
    await page.goto(url.href,{waitUntil:'networkidle',timeout:60000});
    await page.waitForFunction(()=>Game.assetsReady || Game.assetError,null,{timeout:60000});
    await page.evaluate(()=>{
      if(Game.assetError) throw Game.assetError;
      Game.stop();
      Game.sceneManager.gotoScene('Game');
      for(let i=0;i<90;i++) Game.update(1000/60);
      Game.scene.agencyPanel.offer(Game.scene.agency.observe({story:{topic:'apology'},audience:5}));
    });
    // I leave a choice unanswered, then photograph a different story through the canvas.
    const bounds = await page.locator('#stage canvas').boundingBox();
    await page.mouse.click(bounds.x+bounds.width*0.25,bounds.y+bounds.height*0.35);
    const stale = await page.evaluate(()=>({hidden:document.querySelector('#agency-panel').hidden,pending:Game.scene.agency.pending}));
    if(!stale.hidden || stale.pending) failures.push(`${mode}: previous story choice survived a new photograph`);
    await page.evaluate(()=>{
      Game.ledger.record({headline:'Previous run',audience:5});
      if(Game.scenarios.id==='cricket') {Game.scenarios.active.run=2;Game.scenarios.active.calmed=3;}
      Game.random();
      Game._nextPeepId=9999;
      Game.sceneManager.gotoScene('Post_Post_Credits');
      for(let i=0;i<180;i++) Game.update(1000/60);
      Game.render();
    });
    // I use the actual Replay button after its entrance delay.
    await page.mouse.click(bounds.x+bounds.width*(710/960),bounds.y+bounds.height*(300/540));
    const replay = await page.evaluate(()=>{
      const quote=Game.scene instanceof Scene_Quote;
      const summary=Game.ledger.summary();
      const cricket=Game.scenarios.id==='cricket' ? {run:Game.scenarios.active.run,calmed:Game.scenarios.active.calmed} : null;
      const nextId=Game._nextPeepId;
      for(let i=0;i<1400 && !(Game.scene instanceof Scene_Game);i++) Game.update(1000/60);
      for(let i=0;i<90;i++) Game.update(1000/60);
      return {quote,summary,cricket,nextId,game:Game.scene instanceof Scene_Game,money:Game.scene.agency.money,hidden:document.querySelector('#agency-panel').hidden};
    });
    if(!replay.quote || !replay.game) failures.push(`${mode}: Replay failed to restart the game`);
    if(replay.summary.broadcasts!==0 || replay.nextId!==1) failures.push(`${mode}: Replay retained the previous run record`);
    if(replay.cricket && (replay.cricket.run!==0 || replay.cricket.calmed!==0)) failures.push('cricket: Replay retained the previous counter-cycle');
    if(replay.money!==2 || !replay.hidden) failures.push(`${mode}: Replay retained player choices`);
    console.log(JSON.stringify({mode,replay}));
    await page.close();
  }
  assert.deepEqual(failures,[]);
} finally {
  await browser.close();
}
