/* Scene-owned, simulation-time audio. No wall-clock timers or gameplay RNG. */
(function(global){
    "use strict";
    var cues = ["news_voice","crowd_gasp","crowd_murmur","tv_static","goal_horn",
        "crowd_cheer","sports_commentary","ad_winter","ad_spring","ad_summer","ad_autumn",
        "police_siren","ambulance_siren","fire_siren","crowd_panic","radio_static"];
    if (global.Game) {
        var manifest = {};
        cues.forEach(function(name){ manifest[name] = "sounds/" + name + ".mp3"; });
        global.Game.addToManifest(manifest);
    }

    function SceneAudio(sounds, season) {
        var self = this;
        var pending = [], active = new Set(), current = null, phase = "idle", elapsed = 0;
        var panicAt = 0, panicIndex = 0, disposed = false;

        function play(name, volume, loop) {
            if (disposed) return;
            var cue = sounds[name];
            if (!cue) return;
            cue.loop(Boolean(loop));
            cue.volume(volume);
            cue.play();
            active.add(name);
        }
        function stopAll() {
            active.forEach(function(name){ if (sounds[name]) sounds[name].stop(); });
            active.clear();
            pending = [];
        }
        function later(name, delay, volume) {
            pending.push({name:name, at:elapsed+delay, volume:volume});
        }
        function kind(data) {
            var story = data && data.story || {};
            if (story.event === "influencer" && story.topic === "sport") return "sport";
            if (story.event === "toy-panic") return "advert";
            return "news";
        }
        self.begin = function(data) {
            if (disposed || phase === "panic" || !data) return;
            stopAll();
            current = data;
            phase = "broadcast";
            if (data.forceChyron || !(data.audience>0 || data.audienceCircles>0 || data.audienceSquares>0)) return;
            var type = kind(data);
            if (type === "sport") {
                play("goal_horn",0.6);
                later("sports_commentary",800,0.5);
            } else if (type === "advert") {
                if (["winter","spring","summer","autumn"].indexOf(season)>=0) play("ad_"+season,0.6);
            } else {
                later("news_voice",500,0.45);
            }
        };
        self.audience = function(data, seated) {
            if (disposed || phase !== "broadcast" || current !== data || seated <= 0) return;
            play("tv_static",0.25);
            play("crowd_murmur",0.2,true);
            if (seated>2) play(kind(data)==="sport"?"crowd_cheer":"crowd_gasp",0.45);
        };
        self.end = function() {
            if (disposed || phase === "panic") return;
            stopAll();
            phase = "idle";
            current = null;
        };
        self.panic = function() {
            if (disposed || phase === "panic") return;
            stopAll();
            phase = "panic";
            current = null;
            play("police_siren",0.6);
            play("crowd_panic",0.35,true);
            panicAt = elapsed+4000;
            panicIndex = 0;
        };
        self.update = function(ms, paused) {
            if (disposed || paused || !Number.isFinite(ms) || ms<=0) return;
            elapsed += ms;
            var due = pending.filter(function(item){return item.at<=elapsed;});
            pending = pending.filter(function(item){return item.at>elapsed;});
            due.forEach(function(item){ play(item.name,item.volume); });
            if (phase==="panic" && elapsed>=panicAt) {
                var emergency = ["ambulance_siren","radio_static","fire_siren"];
                play(emergency[panicIndex++ % emergency.length],0.4);
                panicAt = elapsed+4000;
            }
        };
        self.dispose = function() {
            if (disposed) return;
            stopAll();
            disposed = true;
            current = null;
            phase = "disposed";
        };
    }
    global.WBWWBSceneAudio = SceneAudio;
    if (typeof module !== "undefined" && module.exports) module.exports = SceneAudio;
})(typeof window !== "undefined" ? window : globalThis);
