/* Author: TABARC-Code */
export async function waitForGameAssets(page, label = 'Game', browserErrors = []) {
  try {
    // I leave room for font setup and the game's 30-second silent-audio fallback.
    await page.waitForFunction(() => window.Game?.assetsReady || window.Game?.assetError || window.WBWWBBootError,
      null, {timeout:60000, polling:100});
    const failure = await page.evaluate(() => window.WBWWBBootError || window.Game?.assetError?.message || null);
    if (failure) throw new Error(failure);
  } catch (error) {
    const diagnostics = await page.evaluate(() => ({
      url: location.href,
      readyState: document.readyState,
      fontStatus: document.fonts?.status,
      scene: window.Game?.scene?.constructor?.name || null,
      assetsReady: window.Game?.assetsReady || false,
      assetError: window.Game?.assetError?.message || null,
      bootError: window.WBWWBBootError || null,
      warning: document.getElementById('warning')?.textContent?.trim(),
      audioWarnings: window.Game?.audioWarnings || [],
      pending: Object.entries(window.Game?.manifest || {}).filter(([key,src]) =>
        /\.mp3(?:\?|#|$)/i.test(src)
          ? window.Game.sounds[key]?.state?.() !== 'loaded'
          : !window.PIXI?.loader?.resources[key]
      ).map(([key,src]) => ({key,src,soundState:window.Game.sounds[key]?.state?.()}))
    })).catch(() => ({pageClosed:page.isClosed()}));
    diagnostics.browserErrors = browserErrors;
    throw new Error(`${label}: game startup failed: ${error.message}\n${JSON.stringify(diagnostics,null,2)}`,{cause:error});
  }
}
