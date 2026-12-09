const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

function load(context, path) { vm.runInNewContext(fs.readFileSync(path, 'utf8'), context); }
function loaderWith(loadAsset) {
  class Container {}
  const context = { setTimeout, clearTimeout, PIXI: {
    Container, Assets: { load: loadAsset }, RenderTexture: {}, Text: class {}
  } };
  context.window = context;
  load(context, 'js/lib/pixi-compat.js');
  return context.PIXI.loader;
}

test('asset loading overlaps requests, stays bounded and waits for every resource', async () => {
  let active = 0, maximum = 0;
  const loader = loaderWith(async src => {
    maximum = Math.max(maximum, ++active);
    await new Promise(resolve => setTimeout(resolve, 5));
    active--;
    return { src };
  });
  for (let i = 0; i < 9; i++) loader.add('image' + i, 'image' + i + '.png');
  await loader.load();
  assert.equal(maximum, 4);
  assert.equal(Object.keys(loader.resources).length, 9);
  assert.equal(active, 0);
});

test('a stalled required image rejects with its URL and never completes successfully', async () => {
  const loader = loaderWith(() => new Promise(() => {}));
  loader.timeoutMs = 10;
  loader.add('broken', 'broken.png');
  let completed = false;
  await assert.rejects(loader.load(() => { completed = true; }), /timed out: broken.png/);
  assert.equal(completed, false);
});

function gameWithAudio(mode) {
  const context = { setTimeout, clearTimeout, console: { warn() {}, error() {} },
    document: { getElementById: () => ({ style: {} }) }, addEventListener() {},
    WBWWBFixedStepClock: class {}, WBWWBEditorialLedger: class {},
    PIXI: { loader: { add() {}, load: () => Promise.resolve() } },
    Howl: class {
      constructor() { this.events = {}; this.unloaded = false; }
      state() { return mode === 'cached' ? 'loaded' : 'loading'; }
      once(name, fn) { this.events[name] = fn; }
      off(name) { delete this.events[name]; }
      unload() { this.unloaded = true; }
    }
  };
  context.window = context;
  load(context, 'js/core/Game.js');
  context.Game.assetTimeoutMs = 10;
  context.Game.manifest = { music: 'music.mp3' };
  return context.Game;
}

test('audio that never settles falls back to ready silent play and removes listeners', async () => {
  const game = gameWithAudio('stalled');
  let original;
  const completed = new Promise(resolve => {
    game.loadAssets(resolve);
    original = game.sounds.music;
  });
  await completed;
  assert.equal(game.assetsReady, true);
  assert.equal(game.audioWarnings.length, 1);
  assert.equal(original.unloaded, true);
  assert.equal(Object.keys(original.events).length, 0);
  assert.notEqual(game.sounds.music, original);
  const cue = game.sounds.music;
  assert.equal(cue.state(), 'unloaded');
  assert.equal(cue.play(), null);
  assert.equal(cue.playing(), false);
  assert.doesNotThrow(() => cue.loop(true).volume(0.5).fade(0, 1, 100).stop());
});

test('already-loaded audio does not wait for a load event that has already fired', async () => {
  const game = gameWithAudio('cached');
  await new Promise(resolve => game.loadAssets(resolve));
  assert.equal(game.assetsReady, true);
  assert.equal(game.audioWarnings.length, 0);
});

test('an old agency result cannot hide a new offer or retain a departed scene listener', () => {
  const handlers = new Set(), timers = new Map(); let timerId = 0;
  const root = { hidden: true, querySelector() {}, addEventListener(_, fn) { handlers.add(fn); },
    removeEventListener(_, fn) { handlers.delete(fn); } };
  const elements = { 'agency-panel': root, 'agency-views': { appendChild() {} }, 'agency-status': {} };
  const context = { document: { getElementById: id => elements[id], createElement: () => ({}) },
    setTimeout(fn) { timers.set(++timerId, fn); return timerId; }, clearTimeout(id) { timers.delete(id); } };
  context.window = context;
  load(context, 'js/ui/AgencyPanel.js');
  const panel = new context.WBWWBAgencyPanel({ snapshot: () => ({}) });
  panel.renderResult({ summary: 'First story' });
  assert.equal(timers.size, 1);
  panel.offer({ views: ['Next story'] });
  assert.equal(timers.size, 0);
  assert.equal(root.hidden, false);
  panel.renderResult({ summary: 'Next result' });
  panel.dispose();
  assert.equal(timers.size, 0);
  assert.equal(handlers.size, 0);
  assert.equal(root.hidden, true);
});

test('a camera click captures its own coordinates without a preceding move', () => {
  function Container() { this.scale = {}; this.children = []; this.addChild = x => this.children.push(x); }
  function Sprite() { this.scale = {}; this.anchor = {}; }
  let destroyed = 0, dispose;
  const context = { Game: { width: 960, height: 540, stage: {}, addToManifest() {}, sounds: {} },
    PIXI: { Container, Sprite, RenderTexture: function () { this.destroy = () => { destroyed++; }; }, loader: { resources: { cam_frame: {}, cam_flash: {} } } } };
  load(context, 'js/game/Camera.js');
  const scene = { graphics: new Container(), director: { takePhoto() {} }, onDispose(fn) { dispose = fn; } };
  const camera = new context.Camera(scene, { noIntro: true });
  camera.noSounds = true;
  let captured;
  camera.takePhoto = () => { captured = [camera.x, camera.y]; };
  context.Game.stage.mousedown({ data: { global: { x: 240, y: 180 } } });
  assert.deepEqual(captured, [240, 180]);
  dispose();
  assert.equal(destroyed, 2);
});

test('scene changes cancel old tweens before destroying their display targets', () => {
  const order = [];
  const context = { Game: { scene: { kill() { order.push('kill'); }, dispose() { order.push('dispose'); } },
    stage: { removeAllListeners() {}, removeChildren() { return [{ destroy() { order.push('destroy'); } }]; } } },
    Tween: { removeAllTweens() { order.push('cancel tweens'); } },
    Scene_Next: function () { order.push('new scene'); } };
  context.window = context;
  load(context, 'js/core/SceneManager.js');
  const manager = new context.SceneManager();
  assert.throws(() => manager.gotoScene('Missing'), /Unknown scene/);
  assert.equal(order.length, 0);
  manager.gotoScene('Next');
  assert.deepEqual(order, ['kill', 'dispose', 'cancel tweens', 'destroy', 'new scene']);
});

test('resuming after focus loss preserves the player mute choice', () => {
  const elements = { modal_shade: { style: {} }, paused: { style: {} } };
  let mute;
  const context = { document: { getElementById: id => elements[id] }, addEventListener() {},
    WBWWBFixedStepClock: class { reset() {} }, WBWWBEditorialLedger: class {},
    Howler: { mute(value) { mute = value; } } };
  context.window = context;
  load(context, 'js/core/Game.js');
  context.Game.soundMuted = true;
  elements.paused.onclick();
  assert.equal(mute, true);
  context.Game.soundMuted = false;
  elements.paused.onclick();
  assert.equal(mute, false);
});

test('the final zoom stops updating graphics after its scene is destroyed', () => {
  let shakeUpdates = 0;
  const noOp = function () {};
  const context = {
    PIXI: {Container: class { constructor(){this.scale={x:1,y:1};} }},
    Game: {stage:{addChild:noOp,removeChild:noOp},width:960,height:540},
    Scene: function(){this.onDispose=noOp;},
    World: function(){this.peeps=[];this.addProp=noOp;this.update=noOp;},
    Camera: function(){this.update=noOp;}, Director: function(){this.update=noOp;},
    TV: function(){}, ShadowTV: function(){this.attachDisplays=noOp;this.update=noOp;},
    WBWWBSceneAudio: function(){this.update=noOp;this.dispose=noOp;},
    WBWWBSeasonalContext: ()=>({meteorologicalSeason:'winter'}),
    WBWWBIdeologicalAudienceModel: function(){this.seed=noOp;this.update=noOp;},
    WBWWBPlayerAgency:{Model:function(){}}, WBWWBAgencyPanel:function(){},
    ScreenShake:function(){this.update=()=>shakeUpdates++;},
    ScreenZoomOut:function(scene){
      this.timer=this.fullTimer=1; this.fixLaptop=noOp;
      this.update=()=>{if(this.finish){scene.graphics.destroyed=true;scene.graphics.scale=null;context.Game.scene={};}};
    },
    MakeSprite:()=>({}), Tween_get:()=>({to(){return this;},call(){return this;}}),
    _s:x=>x, BEAT:1, Ease:{quadInOut:noOp}, Stage_Start:noOp, Stage_Hat:noOp
  };
  load(context,'js/scenes/Scene_Game.js');
  const scene = new context.Scene_Game();
  context.Game.scene=scene;
  scene.update();
  assert.equal(shakeUpdates,1);
  scene.zoomer.finish=true;
  assert.doesNotThrow(()=>scene.update());
  assert.equal(shakeUpdates,1);
  assert.notEqual(context.Game.scene,scene);
});

test('legacy font declarations reach the pinned Pixi TextStyle with their size and family intact', () => {
  const { TextStyle } = require('pixi.js');
  class Text {
    constructor(options) { this.style = new TextStyle(options.style); }
  }
  const context = { setTimeout, clearTimeout, PIXI: {
    Container: class {}, Assets: {}, RenderTexture: {}, Text
  } };
  context.window = context;
  load(context, 'js/lib/pixi-compat.js');
  const original = { font: 'bold 50px Cairo', fill: '#fff', align: 'right' };
  const headline = new context.PIXI.Text('Headline', original);
  assert.equal(headline.style.fontFamily, 'Cairo');
  assert.equal(headline.style.fontSize, 50);
  assert.equal(headline.style.fontWeight, 'bold');
  assert.equal(headline.style.align, 'right');
  assert.equal(original.font, 'bold 50px Cairo');
  const quote = new context.PIXI.Text('Quote', {font:'65px Cairo'});
  assert.equal(quote.style.fontSize, 65);
  assert.equal(quote.style.fontWeight, 'normal');
  const explicit = new context.PIXI.Text('Text', {font:'40px Cairo',fontSize:32});
  assert.equal(explicit.style.fontSize, 32);
});

test('startup waits for regular and bold multilingual fonts before creating the renderer', async () => {
  const loads = [], releases = [];
  let rendererCreated = false;
  const context = {
    document: {getElementById: () => ({}), documentElement: {dataset: {}},
      fonts: {load(style, text) { loads.push({style, text}); return new Promise(resolve => releases.push(resolve)); }}},
    addEventListener() {}, setTimeout, clearTimeout, URLSearchParams, location: {search: '?seed=font-check'},
    WBWWBFixedStepClock: class {}, WBWWBEditorialLedger: class {}, WBWWBRandom: class {},
    SeasonalUI: class { init() {} }, WBWWBScenarioManager: class { start() {} },
    PIXI: {WebGLRenderer: class { constructor() { rendererCreated = true; } init() { throw new Error('renderer reached'); } }}
  };
  context.window = context;
  load(context, 'js/core/Game.js');
  context.Game.readDate = () => new Date('2026-12-20T12:00:00Z');
  const started = context.Game.init();
  await Promise.resolve();
  assert.equal(rendererCreated, false);
  assert.deepEqual(loads.map(item => item.style), ['400 32px Cairo', '700 32px Cairo']);
  assert.ok(loads.every(item => item.text.includes('0123456789') && item.text.includes('فارسی')));
  releases.forEach(resolve => resolve([]));
  await assert.rejects(started, /renderer reached/);
  assert.equal(rendererCreated, true);
});

test('direct scene startup loads both manifests before constructing the scene', async () => {
  const order = [];
  const context = {
    document: {getElementById: () => ({}), documentElement: {dataset: {}},
      querySelector: () => ({appendChild() {}})},
    addEventListener() {}, URLSearchParams, location: {search: '?seed=direct'},
    WBWWBFixedStepClock: class {reset() {}}, WBWWBEditorialLedger: class {},
    WBWWBRandom: class {}, SeasonalUI: class {init() {}},
    WBWWBScenarioManager: class {start() {}},
    PIXI: {WebGLRenderer: class {async init() {}}, Container: class {}},
    WBWWBEnableStageInteraction() {}, requestAnimationFrame() {return 1;},
    SceneManager: class {gotoScene(name) {order.push(name);}}
  };
  context.window = context;
  load(context, 'js/core/Game.js');
  const game = context.Game;
  game.stats = false;
  game.loadAssets = (complete, progress, preloader) => {
    order.push(preloader ? 'preloader assets' : 'game assets');
    complete();
  };
  await game.init('Game');
  assert.deepEqual(order, ['preloader assets', 'game assets', 'Game']);
});

test('optional font failure or timeout still reaches renderer initialisation', async () => {
  for (const mode of ['reject', 'stall']) {
    let reached = false;
    const warnings = [];
    const context = {
      document: {getElementById: () => ({}), documentElement: {dataset: {}},
        fonts: {load() { return mode === 'reject' ? Promise.reject(new Error('font missing')) : new Promise(() => {}); }}},
      addEventListener() {}, setTimeout, clearTimeout,
      console: {warn(...args) { warnings.push(args); }},
      URLSearchParams, location: {search: '?seed=font-fallback'},
      WBWWBFixedStepClock: class {}, WBWWBEditorialLedger: class {}, WBWWBRandom: class {},
      SeasonalUI: class {init() {}}, WBWWBScenarioManager: class {start() {}},
      PIXI: {WebGLRenderer: class {init() { reached = true; throw new Error('renderer reached'); }}}
    };
    context.window = context;
    load(context, 'js/core/Game.js');
    context.Game.fontTimeoutMs = 5;
    await assert.rejects(context.Game.init(), /renderer reached/);
    assert.equal(reached, true);
    assert.equal(warnings.length, 1);
  }
});

test('concurrent and repeated startup share one renderer and animation loop', async () => {
  let renderers=0, canvases=0, loops=0, scenes=0;
  const releases=[];
  const context = {
    document:{getElementById:()=>({}),documentElement:{dataset:{}},
      querySelector:()=>({appendChild(){canvases++;}})},
    addEventListener(){}, URLSearchParams, location:{search:'?seed=double-init'},
    WBWWBFixedStepClock:class{reset(){}}, WBWWBEditorialLedger:class{}, WBWWBRandom:class{},
    SeasonalUI:class{init(){} destroy(){}}, WBWWBScenarioManager:class{start(){}},
    PIXI:{WebGLRenderer:class{constructor(){renderers++;} init(){return new Promise(resolve=>{releases.push(resolve);});}},Container:class{}},
    WBWWBEnableStageInteraction(){}, requestAnimationFrame(){return ++loops;},
    SceneManager:class{gotoScene(){scenes++;}}
  };
  context.window=context;
  load(context,'js/core/Game.js');
  const game=context.Game;
  game.stats=false;
  game.loadAssets=complete=>complete();
  const first=game.init(), second=game.init();
  releases.forEach(resolve=>resolve());
  await Promise.all([first,second]);
  assert.equal(second,first,'concurrent startup must return the same promise');
  assert.equal(game.init(),first,'completed startup must not initialise again');
  assert.deepEqual({renderers,canvases,loops,scenes},{renderers:1,canvases:1,loops:1,scenes:1});
});
