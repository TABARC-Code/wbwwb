/* Author: TABARC-Code */
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {waitForGameAssets} from './support/browser-startup.mjs';

const browser=await chromium.launch({headless:true});
try {
  const page=await browser.newPage();
  await page.addInitScript(()=>{
    // I hold font completion briefly and leave audio decoding stalled, as a cold browser can.
    const load=document.fonts.load.bind(document.fonts);
    document.fonts.load=async(...args)=>{
      const fonts=await load(...args);
      await new Promise(resolve=>setTimeout(resolve,3000));
      return fonts;
    };
    for(const Type of new Set([window.AudioContext,window.webkitAudioContext])) {
      if(Type) Type.prototype.decodeAudioData=()=>new Promise(()=>{});
    }
  });
  const target=process.env.WBWWB_TEST_URL || 'http://127.0.0.1:4173/';
  await page.goto(target,{waitUntil:'networkidle',timeout:60000});
  // I retain the old deadline here to prove this fixture crosses it.
  const oldDeadline=page.waitForFunction(()=>window.Game?.assetsReady || window.Game?.assetError,
    null,{timeout:30000}).then(()=>false,error=>{
      if(error.name!=='TimeoutError') throw error;
      return true;
    });
  await waitForGameAssets(page,'Stalled audio');
  assert.equal(await oldDeadline,true,'Slow-start fixture did not cross the old deadline');
  const state=await page.evaluate(()=>({ready:Game.assetsReady,warnings:Game.audioWarnings,error:Game.assetError}));
  assert.equal(state.ready,true);
  assert.equal(state.error,null);
  assert.ok(state.warnings.some(item=>item.error==='Audio loading timed out'));
  await page.close();

  const broken=await browser.newPage();
  await broken.route('**/sprites/cam/cam.png',route=>route.fulfill({status:404,body:'Missing image'}));
  await broken.goto(target,{waitUntil:'networkidle',timeout:60000});
  await assert.rejects(waitForGameAssets(broken,'Missing required image'),error=>{
    assert.match(error.message,/cam\/cam\.png/);
    assert.match(error.message,/assetError/);
    assert.doesNotMatch(error.message,/Timeout 60000ms exceeded/);
    return true;
  });
  await broken.close();
  const missingScript=await browser.newPage();
  await missingScript.route('**/js/lib/pixi-compat.js',route=>route.fulfill({status:404,body:'Missing script'}));
  await missingScript.goto(target,{waitUntil:'load',timeout:60000});
  await assert.rejects(waitForGameAssets(missingScript,'Missing runtime script'),error=>{
    assert.match(error.message,/Script failed to load:.*pixi-compat\.js/);
    assert.doesNotMatch(error.message,/Timeout 60000ms exceeded/);
    return true;
  });
  assert.equal(await missingScript.locator('#warning').isVisible(),true);
  assert.equal(await missingScript.evaluate(()=>!!window.Game?.scene),false);
  await missingScript.close();
  console.log('Loading checks passed: delayed silent fallback, required-image and missing-script diagnostics.');
} finally {
  await browser.close();
}
