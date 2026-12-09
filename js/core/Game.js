/**************************************
GAME CLASS SINGLETON:
Handles the DOM, loading, init, update & render loops.

This file is runtime infrastructure. Scene/gameplay content remains unchanged.
**************************************/

(function (exports) {
  "use strict";

  var Game = {};
  exports.Game = Game;

  Game.width = 960;
  Game.height = 540;
  Game.stats = true;
  Game.paused = false;
  Game.soundMuted = false;
  Game.assetError = null;
  Game.audioWarnings = [];
  Game.assetsReady = false;
  Game.assetTimeoutMs = 30000;
  Game.fontTimeoutMs = 10000;
  Game.clock = new WBWWBFixedStepClock({ stepMs: 1000 / 60, maxSteps: 8 });
  Game.seed = null;
  Game.randomSource = null;
  Game.ledger = new WBWWBEditorialLedger();
  Game.scenarios = null;
  Game._animationFrame = null;
  Game._nextPeepId = 1;

  Game.readDate = function () {
    try {
      var requested = new URLSearchParams(window.location.search).get("date");
      if (requested && /^\d{4}-\d{2}-\d{2}$/.test(requested)) {
        var parts = requested.split("-").map(Number);
        var parsed = new Date(parts[0], parts[1] - 1, parts[2], 12);
        if (parsed.getFullYear() === parts[0] && parsed.getMonth() === parts[1] - 1 && parsed.getDate() === parts[2]) return parsed;
      }
    } catch (_) {}
    return new Date();
  };

  Game.readSeed = function () {
    try {
      var requested = new URLSearchParams(window.location.search).get("seed");
      if (requested) return requested;
    } catch (_) {}

    // Random by default, named when requested. That keeps ordinary play lively
    // while giving bug reports a fingerprint we can actually follow.
    if (window.crypto && window.crypto.getRandomValues) {
      var values = new Uint32Array(2);
      window.crypto.getRandomValues(values);
      return values[0].toString(36) + values[1].toString(36);
    }
    return String(Date.now());
  };

  Game.setSeed = function (seed) {
    Game.seed = String(seed);
    Game.randomSource = new WBWWBRandom(Game.seed);
    document.documentElement.dataset.seed = Game.seed;
    return Game.seed;
  };

  Game.random = function () {
    if (!Game.randomSource) Game.setSeed(Game.readSeed());
    return Game.randomSource.next();
  };

  Game.resetRun = function () {
    // I keep the seed and date, but yesterday's newsroom doesn't get a vote.
    Game.setSeed(Game.seed || Game.readSeed());
    Game._nextPeepId = 1;
    Game.ledger = new WBWWBEditorialLedger();
    var readout = document.getElementById("scenario-readout");
    if (readout) {
      readout.dataset.active = "false";
      readout.textContent = "";
    }
    Game.scenarios = new WBWWBScenarioManager();
    Game.scenarios.start();
  };

  // One page owns one renderer. Replay resets the run, not the browser runtime.
  var initPromise = null;
  Game.init = function (HACK) {
    if (!initPromise) initPromise = initialize(HACK);
    return initPromise;
  };

  async function initialize(HACK) {
    if (document.fonts && document.fonts.load) {
      var fontTimer;
      try {
        await Promise.race([
          Promise.all([400, 700].map(function (weight) {
            return document.fonts.load(weight + " 32px Cairo", "AaĞğŞşİıéñ0123456789 فارسی");
          })),
          new Promise(function (_, reject) {
            fontTimer = setTimeout(function () { reject(new Error("Font loading timed out")); }, Game.fontTimeoutMs);
          })
        ]);
      } catch (error) {
        // A missing optional font must not masquerade as a WebGL error.
        console.warn("Font loading failed; using the available fallback:", error);
      } finally {
        clearTimeout(fontTimer);
      }
    }
    Game.setSeed(Game.readSeed());
    Game.date = Game.readDate();
    Game.dateString = [Game.date.getFullYear(), String(Game.date.getMonth() + 1).padStart(2, "0"),
      String(Game.date.getDate()).padStart(2, "0")].join("-");
    if (Game.seasonalUI) Game.seasonalUI.destroy();
    Game.seasonalUI = new SeasonalUI();
    Game.seasonalUI.init();
    Game._nextPeepId = 1;
    Game.ledger = new WBWWBEditorialLedger();
    Game.scenarios = new WBWWBScenarioManager();
    Game.scenarios.start();
    // PixiJS v8 requires asynchronous renderer initialization.
    Game.renderer = new PIXI.WebGLRenderer();
    await Game.renderer.init({
      width: Game.width,
      height: Game.height,
      preference: "webgl",
      antialias: false,
      resolution: 1
    });

    var stageElement = document.querySelector("#stage");
    if (!stageElement) throw new Error("Missing #stage element");

    stageElement.appendChild(Game.renderer.canvas);

    Game.stage = new PIXI.Container();
    Game.stage.interactive = true;
    WBWWBEnableStageInteraction(Game.stage, Game.width, Game.height);

    // Developer-only FPS diagnostics. Disabled by default in index.html.
    if (Game.stats) {
      Game.stats = new Stats();
      Game.stats.showPanel(0);
      document.body.appendChild(Game.stats.dom);
    }

    Game.scene = null;
    Game.sceneManager = new SceneManager();

    var startScene = HACK || "Preloader";

    await new Promise(function (resolve, reject) {
      Game.loadAssets(function () {
        if (!HACK || startScene === "Preloader") {
          Game.sceneManager.gotoScene(startScene);
          resolve();
          return;
        }
        Game.loadAssets(function () {
          Game.sceneManager.gotoScene(startScene);
          resolve();
        }, function () {}, false, reject);
      }, function () {}, true, reject);
    });

    Game.clock.reset();
    Game._animationFrame = requestAnimationFrame(Game.animate);
  }

  Game.update = function (stepMs) {
    if (Game.paused) return;

    if (typeof Tween !== "undefined" && Tween.tick) {
      Tween.tick(stepMs || (1000 / 60));
    }

    Game.sceneManager.update();
    Game.scenarios.update(stepMs || (1000 / 60));
  };

  Game.render = function () {
    if (Game.stats) Game.stats.begin();

    if (!Game.paused && Game.renderer && Game.stage) {
      Game.renderer.render(Game.stage);
    }

    if (Game.stats) Game.stats.end();
  };

  Game.animate = function (timestamp) {
    if (!Game.paused) {
      Game.clock.tick(timestamp, Game.update, Game.render);
    } else {
      Game.clock.reset();
    }
    Game._animationFrame = requestAnimationFrame(Game.animate);
  };

  Game.stop = function () {
    if (Game._animationFrame !== null) cancelAnimationFrame(Game._animationFrame);
    Game._animationFrame = null;
    Game.clock.reset();
  };

  var modal_shade = document.getElementById("modal_shade");
  var paused = document.getElementById("paused");

  window.addEventListener("blur", function () {
    // Nothing can be paused until the first scene exists.
    if (!Game.scene || Game.scene.UNPAUSEABLE) return;

    modal_shade.style.display = "block";
    paused.style.display = "block";
    Game.paused = true;
    Game.clock.reset();
    Howler.mute(true);
  });

  modal_shade.onclick = paused.onclick = function () {
    modal_shade.style.display = "none";
    paused.style.display = "none";
    Game.paused = false;
    Game.clock.reset();
    Howler.mute(Game.soundMuted);
  };

  Game.manifest = {};
  Game.manifest2 = {};
  Game.sounds = {};

  Game.showAssetError = function (error) {
    Game.assetError = error;

    var warning = document.getElementById("warning");
    if (!warning) return;

    var message = error && error.message ? error.message : String(error || "Unknown asset error");
    warning.innerHTML =
      "<div>ASSET LOADING ERROR</div>" +
      "<div>A required game asset could not be loaded.</div>" +
      "<div style=\"font-size:12px;word-break:break-word;max-width:90%;margin-top:12px;\">" +
      message.replace(/[&<>\"]/g, function (character) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[character];
      }) +
      "</div>" +
      "<div style=\"margin-top:12px;\">Please refresh the page and try again.</div>";
    warning.style.display = "block";
  };

  Game.loadAssets = function (completeCallback, progressCallback, PRELOADER, errorCallback) {
    var manifest = PRELOADER ? Game.manifest2 : Game.manifest;
    if (!PRELOADER) Game.assetsReady = false;
    progressCallback = progressCallback || function () {};
    errorCallback = errorCallback || Game.showAssetError;

    var entries = Object.keys(manifest);
    if (!entries.length) {
      progressCallback(1);
      if (!PRELOADER) Game.assetsReady = true;
      completeCallback();
      return;
    }

    var total = entries.length;
    var completed = 0;

    function progress() {
      completed += 1;
      progressCallback(completed / total);
    }

    var soundPromises = [];
    var imageEntries = [];

    entries.forEach(function (key) {
      var src = manifest[key];

      if (/\.mp3(?:\?|#|$)/i.test(src)) {
        var base = src.replace(/\.mp3(?:[?#].*)?$/i, "");
        var sound = new Howl({
          src: [base + ".opus", base + ".m4a", src],
          preload: true
        });

        Game.sounds[key] = sound;

        soundPromises.push(new Promise(function (resolve) {
          var settled = false;
          function finish(error) {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            sound.off("load", loaded);
            sound.off("loaderror", failed);
            if (error) {
              sound.unload();
              // A failed Howl must not queue future commands forever.
              // Existing scenes still expect every manifest cue to be callable.
              var silent = {};
              ["stop", "pause", "fade", "once", "on", "off", "unload"].forEach(function (name) {
                silent[name] = function () { return silent; };
              });
              silent.play = function () { return null; };
              silent.state = function () { return "unloaded"; };
              silent.playing = function () { return false; };
              silent.duration = function () { return 0; };
              silent.volume = silent.rate = silent.seek = function (value) {
                return typeof value === "number" ? silent : 0;
              };
              silent.loop = silent.mute = function (value) {
                return typeof value === "boolean" ? silent : false;
              };
              Game.sounds[key] = silent;
              console.warn("Audio failed to load; continuing silently:", src, error);
              Game.audioWarnings.push({ src: src, error: String(error) });
            }
            progress();
            resolve();
          }
          function loaded() { finish(); }
          function failed(_id, error) { finish(error || "Audio load failed"); }
          var timeout = setTimeout(function () { finish("Audio loading timed out"); }, Game.assetTimeoutMs);
          sound.once("load", loaded);
          sound.once("loaderror", failed);
          if (sound.state() === "loaded") loaded();
        }));
      } else {
        imageEntries.push({ key: key, src: src });
      }
    });

    var loader = PIXI.loader;
    imageEntries.forEach(function (item) {
      loader.add(item.key, item.src);
    });

    var imagePromise = loader.load().then(function () {
      imageEntries.forEach(function () {
        progress();
      });
    });

    Promise.all([imagePromise].concat(soundPromises))
      .then(function () {
        if (!PRELOADER) Game.assetsReady = true;
        completeCallback();
      })
      .catch(function (error) {
        console.error("Asset loading failed:", error);

        // IMPORTANT: a required asset failure is fatal for this scene load.
        // Never call completeCallback(), otherwise Scene_Preloader continues
        // with an incomplete resource table and fails later with misleading
        // errors such as "Missing image resource: blackout".
        errorCallback(error);
      });
  };

  Game.addToManifest = function (keyValues, PRELOADER) {
    var manifest = PRELOADER ? Game.manifest2 : Game.manifest;

    for (var key in keyValues) {
      if (Object.prototype.hasOwnProperty.call(keyValues, key)) {
        manifest[key] = keyValues[key];
      }
    }
  };
})(window);
