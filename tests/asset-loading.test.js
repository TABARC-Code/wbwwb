const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {EventEmitter} = require('node:events');

function runtime(mode){
  class Loader extends EventEmitter {
    add(key, src){this.src=src;}
    load(){
      if(mode==='image-error') this.emit('error',new Error('missing image'),this,{url:this.src});
      else this.emit('complete');
    }
  }
  class Sound extends EventEmitter {
    state(){return mode==='cached'?'loaded':'loading';}
    unload(){this.unloaded=true;}
  }
  const elements={};
  const context={setTimeout,clearTimeout,console:{error(){}},
    document:{getElementById(id){return elements[id] ||= {style:{}};}},
    PIXI:{loader:new Loader()},Howl:Sound};
  context.window=context;
  vm.runInNewContext(fs.readFileSync('js/core/Game.js','utf8'),context);
  context.Game.assetTimeoutMs=15;
  return {game:context.Game,loader:context.PIXI.loader,elements};
}

test('missing audio settles and preserves a callable silent cue',async()=>{
  const {game,loader}=runtime('stalled');
  game.manifest={music:'music.mp3',image:'image.png'};
  let completions=0;
  const progress=[];
  await game.loadAssets(()=>completions++,n=>progress.push(n),false);
  assert.equal(completions,1);
  assert.equal(game.audioWarnings.length,1);
  assert.equal(progress.at(-1),1);
  assert.doesNotThrow(()=>game.sounds.music.play());
  assert.equal(loader.listenerCount('error'),0);
});

test('cached audio and an empty visual queue do not block startup',async()=>{
  const {game}=runtime('cached');
  game.manifest={music:'music.mp3'};
  let completions=0;
  await game.loadAssets(()=>completions++,()=>{},false);
  assert.equal(completions,1);
  assert.equal(game.audioWarnings.length,0);
});

test('required image failure is visible and does not enter the next scene',async()=>{
  const {game,elements}=runtime('image-error');
  game.manifest={image:'missing.png'};
  let completions=0;
  await game.loadAssets(()=>completions++,()=>{},false);
  assert.equal(completions,0);
  assert.match(game.assetError.message,/missing.png/);
  assert.equal(elements.warning.style.display,'block');
});

test('an empty manifest completes exactly once',async()=>{
  const {game}=runtime('cached');
  let completions=0;
  await game.loadAssets(()=>completions++,()=>{},false);
  assert.equal(completions,1);
});
