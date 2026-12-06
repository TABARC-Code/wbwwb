/**************************************

GAME CLASS SINGLETON:
Handles the DOM, load, init, update & render loops

**************************************/

(function(exports){

// Singleton
var Game = {};
exports.Game = Game;

// PROPERTIES
Game.width = 960;
Game.height = 540;
Game.stats = true;

// INIT
Game.init = function(HACK){

	// Set up PIXI
	Game.renderer = new PIXI.WebGLRenderer(Game.width, Game.height);
	document.querySelector("#stage").appendChild(Game.renderer.view);
	Game.stage = new PIXI.Container();
	Game.stage.interactive = true;

	// Mr Doob Stats
	if(Game.stats){
		Game.stats = new Stats();
		Game.stats.showPanel(0); // 0: fps, 1: ms, 2: mb, 3+: custom
		document.body.appendChild(Game.stats.dom);
	}

	// Scene Manager
	Game.scene = null;
	Game.sceneManager = new SceneManager();

	// Initialize Seasonal UI (cleanup previous instance if it exists)
	if(Game.seasonalUI){
		Game.seasonalUI.destroy();
	}
	Game.seasonalUI = new SeasonalUI();
	Game.seasonalUI.init();

	if(HACK){
		// NOT preloader - jump direct to a scene
		Game.loadAssets(function(){ // well, also get preloader assets...
			Game.loadAssets(function(){
				Game.sceneManager.gotoScene(HACK);
				setInterval(Game.update,1000/60);
				Game.animate();
			}, function(){}, false);
		}, function(){}, true);
	}else{
		// Preloader
		Game.loadAssets(function(){
			Game.sceneManager.gotoScene("Preloader");
			setInterval(Game.update,1000/60);
			Game.animate();
		}, function(){}, true);
	}

};

// UPDATE & ANIMATE

Game.paused = false;

Game.update = function(){
	if(Game.paused) return;
	Tween.tick();
	Game.sceneManager.update();
};

Game.animate = function(){
	if(Game.stats) Game.stats.begin();
	if(!Game.paused){
    	Game.renderer.render(Game.stage);
    }
    if(Game.stats) Game.stats.end();
    requestAnimationFrame(Game.animate);
};

// GAME PAUSED?
// ON BLUR & PAUSE

var modal_shade = document.getElementById("modal_shade");
var paused = document.getElementById("paused");
window.onblur = function(){
	if(Game.scene && Game.scene.UNPAUSEABLE) return;
	modal_shade.style.display = "block";
	paused.style.display = "block";
	Game.paused = true;
	Howler.mute(true);
}
modal_shade.onclick = paused.onclick = function(){
	modal_shade.style.display = "none";
	paused.style.display = "none";
	Game.paused = false;
	Howler.mute(false);
};

// LOADING, and ADDING TO MANIFEST.
// TO DO: Progress, too

Game.manifest = {};
Game.manifest2 = {}; // FOR PRELOADER
Game.sounds = {};

Game.assetTimeoutMs = 30000;
Game.assetError = null;
Game.audioWarnings = [];
Game.showAssetError = function(error){
	Game.assetError = error;
	console.error(error);
	var warning = document.getElementById("warning");
	warning.textContent = "Unable to load game assets. Please refresh. " + error.message;
	warning.style.display = "block";
};

Game.loadAssets = function(completeCallback, progressCallback, PRELOADER){
	var manifest = PRELOADER ? Game.manifest2 : Game.manifest;
	var keys = Object.keys(manifest);
	var completed = 0;
	var failed = false;
	var loader = PIXI.loader;
	var sounds = [];
	var images = [];
	progressCallback = progressCallback || function(){};
	function progress(){
		if(!failed) progressCallback(++completed / Math.max(1, keys.length));
	}
	keys.forEach(function(key){
		var src = manifest[key];
		if(/\.mp3$/i.test(src)){
			sounds.push({key:key,src:src});
		}else{
			images.push({key:key,src:src});
		}
	});
	var audio = sounds.map(function(item){
		return new Promise(function(resolve){
			var base = item.src.slice(0,-4);
			var sound = new Howl({src:[base+".opus",base+".m4a",item.src],preload:true});
			Game.sounds[item.key] = sound;
			var settled = false;
			var timer = setTimeout(function(){finish("Audio loading timed out");}, Game.assetTimeoutMs);
			function loaded(){finish();}
			function errored(id,error){finish(error || "Audio load failed");}
			function finish(error){
				if(settled) return;
				settled = true;
				clearTimeout(timer);
				sound.off("load",loaded);
				sound.off("loaderror",errored);
				if(error){
					sound.unload();
					Game.audioWarnings.push({src:item.src,error:String(error)});
					// Keep the old sound interface safe for scenes that expect every cue.
					var silent = {};
					["play","stop","pause","fade","volume","loop","rate","mute","once","on","off","unload"].forEach(function(method){
						silent[method] = function(){return silent;};
					});
					silent.state = function(){return "unloaded";};
					Game.sounds[item.key] = silent;
				}
				progress();
				resolve();
			}
			sound.once("load",loaded);
			sound.once("loaderror",errored);
			if(sound.state()==="loaded") loaded();
		});
	});
	var visuals = new Promise(function(resolve,reject){
		if(!images.length){resolve();return;}
		var settled = false;
		var timer = setTimeout(function(){finish(new Error("Image loading timed out"));}, Game.assetTimeoutMs);
		function error(err,unused,resource){
			finish(new Error("Image loading failed: " + ((resource && resource.url) || (err && err.message) || "unknown asset")));
		}
		function done(){
			progressCallback && images.forEach(progress);
			finish();
		}
		function finish(err){
			if(settled) return;
			settled = true;
			clearTimeout(timer);
			loader.off("error",error);
			loader.off("complete",done);
			if(err) reject(err); else resolve();
		}
		try{
			images.forEach(function(item){loader.add(item.key,item.src);});
			loader.on("error",error);
			loader.once("complete",done);
			loader.load();
		}catch(err){finish(err);}
	});
	return Promise.all([visuals].concat(audio)).then(function(){
		if(!keys.length) progressCallback(1);
		completeCallback();
	}).catch(function(error){
		failed = true;
		Game.showAssetError(error);
	});
};

// Add To Manifest
Game.addToManifest = function(keyValues, PRELOADER){
	var manifest = PRELOADER ? Game.manifest2 : Game.manifest;
	for(var key in keyValues){
		manifest[key] = keyValues[key];
	}
};

})(window);
