const test = require("node:test");
const assert = require("node:assert/strict");
const SceneAudio = require("../js/game/SceneAudio.js");
const Random = require("../js/core/Random.js");
function setup(season="winter"){
    const events=[];
    const sounds=new Proxy({}, {get(_,name){return {
        play(){events.push(["play",name]);}, stop(){events.push(["stop",name]);},
        loop(){}, volume(){}
    };}});
    const audio=new SceneAudio(sounds,season);
    return {audio,events,played:()=>events.filter(e=>e[0]==="play").map(e=>e[1])};
}
test("delayed audio uses simulation time and does not advance while paused",()=>{
    const {audio,played}=setup();
    audio.begin({audience:3});
    audio.update(499,false);
    audio.update(9000,true);
    assert.deepEqual(played(),[]);
    audio.update(1,false);
    assert.deepEqual(played(),["news_voice"]);
});
test("a new photograph cancels old commentary and zero viewers do not create a crowd",()=>{
    const {audio,played}=setup();
    const old={audience:4};
    audio.begin(old);
    const empty={audience:0};
    audio.begin(empty);
    audio.audience(old,4);
    audio.audience(empty,0);
    audio.update(1000,false);
    assert.deepEqual(played(),[]);
});
test("sport and seasonal toy stories use appropriate cues without changing gameplay RNG",()=>{
    const {audio,played}=setup("winter");
    const a=new Random("same"), b=new Random("same");
    const sport={audience:4,story:{event:"influencer",topic:"sport"}};
    audio.begin(sport);
    audio.update(800,false);
    audio.audience(sport,3);
    audio.end();
    audio.begin({audience:4,story:{event:"toy-panic"}});
    assert.deepEqual(played(),["goal_horn","sports_commentary","tv_static","crowd_murmur","crowd_cheer","ad_winter"]);
    assert.equal(a.next(),b.next());
});
test("panic cancels commentary, ignores later stories and stops every cue on disposal",()=>{
    const {audio,played,events}=setup();
    audio.begin({audience:4});
    audio.panic();
    audio.begin({audience:5});
    audio.update(4000,true);
    assert.deepEqual(played(),["police_siren","crowd_panic"]);
    audio.update(4000,false);
    assert.deepEqual(played(),["police_siren","crowd_panic","ambulance_siren"]);
    audio.dispose();
    audio.dispose();
    audio.update(50000,false);
    assert.deepEqual(events.filter(e=>e[0]==="stop").map(e=>e[1]),["police_siren","crowd_panic","ambulance_siren"]);
});
test("missing optional cues do not block gameplay",()=>{
    const audio=new SceneAudio({},"summer");
    const data={audience:4,story:{event:"toy-panic"}};
    assert.doesNotThrow(()=>{audio.begin(data);audio.audience(data,4);audio.update(1000,false);audio.panic();audio.dispose();});
});
