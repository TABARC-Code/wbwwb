/* Check the packaged runtime without network access, then exercise real touch input. */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {waitForGameAssets} from './support/browser-startup.mjs';

const target = new URL(process.env.WBWWB_TEST_URL || 'http://127.0.0.1:4173/');
target.search = new URLSearchParams({lang:'fa', seed:'integration', date:'2026-12-20'}).toString();
const browser = await chromium.launch({headless:true});
try {
  const page = await browser.newPage({hasTouch:true, isMobile:true, viewport:{width:320,height:568}});
  const external = [], errors = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (['http:', 'https:'].includes(url.protocol) && url.origin !== target.origin) {
      external.push(url.href);
      return route.abort();
    }
    return route.continue();
  });
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(target.href,{waitUntil:'networkidle',timeout:60000});
  await waitForGameAssets(page,'Offline mobile package',errors);
  assert.deepEqual(external,[],'Local package attempted external network requests');
  assert.equal(await page.evaluate(()=>WBWWB_LOCALE),'fa');
  assert.equal(await page.locator('#seasonal-indicator').getAttribute('class'),'seasonal-winter');
  await page.evaluate(()=>{Game.stop(); Game.paused=false; Game.sceneManager.gotoScene('Game');});
  for (const viewport of [{width:320,height:568},{width:812,height:375},{width:375,height:667}]) {
    await page.setViewportSize(viewport);
    await page.evaluate(()=>{
      Game.sceneManager.gotoScene('Game');
      for(let i=0;i<90;i++) Game.update(1000/60);
      Game.render();
      // Observe the actual stage event without depending on the authored story selected.
      const camera = Game.scene.camera;
      camera.takePhoto = function() { this.captureCount = (this.captureCount || 0) + 1; this.updatePosition(); };
      Game.scene.director.takePhoto = function() {};
    });
    const bounds=await page.locator('#stage canvas').boundingBox();
    assert.ok(bounds && bounds.width > 0 && bounds.height > 0);
    assert.ok(Math.abs(bounds.width/bounds.height-16/9)<0.02);
    assert.ok(bounds.x>=-1 && bounds.y>=-1 && bounds.x+bounds.width<=viewport.width+1 && bounds.y+bounds.height<=viewport.height+1);
    await page.touchscreen.tap(bounds.x+bounds.width*0.25,bounds.y+bounds.height*0.43);
    const result=await page.evaluate(()=>({
      count:Game.scene.camera.captureCount,
      x:Game.scene.camera.x, y:Game.scene.camera.y
    }));
    assert.equal(result.count,1,'A touch must capture once');
    assert.ok(Math.abs(result.x-240)<5 && Math.abs(result.y-232.2)<5,JSON.stringify(result));
    await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    const coversControls=await page.evaluate(()=>{
      const r=document.getElementById('sound-toggle').getBoundingClientRect();
      const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
      return hit?.id==='modal_shade' || !!hit?.closest('#paused');
    });
    assert.ok(coversControls,'Paused game leaked input to settings');
    await page.locator('#paused').click();
    assert.equal(await page.evaluate(()=>Game.paused),false);
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(external,[]);
  console.log('Offline package, Persian selection, seasonal date, resized touch and pause isolation passed.');
} finally { await browser.close(); }
