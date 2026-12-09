/**************************************

THE DIRECTOR: SINGLETON

When you click to take a photo, the Director...
- gets what's inside the camera's bounds
- makes the camera take the texture shot
- controls the movement of the camera & viewport
- decides what the chyron should say
- decides which TV to put it in
- decides what other events should happen around the world

**************************************/

Game.addToManifest({
	crickets: "sounds/crickets.mp3",
	breaking_news: "sounds/breaking_news.mp3"
});

function Director(scene){

	var self = this;

	// Scene
	self.scene = scene;

	// Stages
	self.callbacks = {};
	self.callback = function(callbackName){
		var cb = self.callbacks[callbackName];
		if(cb) cb(self);
	};

	// TAKE PHOTO
	self.photoData = null;
	self.photoTexture = null;
	self.isWatchingTV = false;
	self.takePhoto = function(camera){

		// I close the last story's offer before framing a different one.
		if(scene.agencyPanel) scene.agencyPanel.dismiss();
		if(scene.audio) scene.audio.end();

		// Get a photo texture at Camera's position
		self.photoTexture = camera.photoTexture;

		// Which tv...
		self.tv = scene.tv;

		// Animation!
		Tween_get(self).wait(_s(0.25)) // flash
			.call(_anim.movePhoto).wait(_s(BEAT)) // tween takes 1 sec
			.call(_anim.cutToTV).wait(_s(BEAT*1.5)) // stay on TV for 1.5 secs
			.call(_anim.zoomOut1).wait(_s(BEAT*2)) // tween takes 2 secs
			.wait(_s(BEAT*1.5)) // see viewers (or lack thereof) for 1.5 sec
			.call(_anim.zoomOut2).wait(_s(BEAT*2)) // tween takes 2 secs
			.call(_anim.reset);

		// CALLBACK
		self.chyron = "[NO CHYRON]";
		self.photoData = {};
		self.photoData.audience = 0;
		self.callback("takePhoto");

	};

	// ANIM CONSTANTS
	Director.ZOOM_OUT_1_TIME = 2;
	Director.SEE_VIEWERS_TIME = 1.5 + 0.5; // hack.
	Director.ZOOM_OUT_2_TIME = 2;



	/////////////////////////////////
	///// AUDIENCE & TV HELPERS /////
	/////////////////////////////////

	self.audience_movePhoto = function(){
		var data = self.photoData;
		if(self.noSounds) return;
		if(scene.audio) scene.audio.begin(data);
		if(data.forceChyron || data.audience>0 || data.audienceCircles>0 || data.audienceSquares>0){
            Game.sounds.breaking_news.play();
        }
	};

	self.audience_cutToTV = function(doSomethingElse, filterAudience){
        var seated = 0;

        // AUDIENCE?
        var data = self.photoData;
        var circlesLeft = data.audience;
        var squaresLeft = data.audience;
        if(data.HIJACK){
        	circlesLeft = data.audienceCircles;
        	squaresLeft = data.audienceSquares;
        	data.audience = data.audienceCircles+data.audienceSquares;
        }else{
        	data.audienceCircles = data.audience;
        	data.audienceSquares = data.audience;
        }
        var peeps = self.scene.world.peeps.slice(0); // clone

        // GET OUT THE WAY (AGAIN)
        for(var i=0;i<peeps.length;i++){
        	var p = peeps[i];
        	if(p._CLASS_!="NormalPeep") continue;
        	p.getOuttaTV();
        }

        // ANY AUDIENCE, AT ALL?????
        if(data.audience>0){

        	// Who to watch TV, now?
	        if(filterAudience) peeps=peeps.filter(filterAudience); // filter
	        // A random comparator isn't a shuffle; some engines barely move the
	        // list at all. Seeded Fisher-Yates gives every peep a fair turn and
	        // lets a reported run be replayed exactly.
	        Game.randomSource.shuffle(peeps);
	        for(var i=0;i<peeps.length;i++){

	            var p = peeps[i];
	            if(p._CLASS_!="NormalPeep") continue;

	            // Circles on the left, Squares to the right, and here I am!
	            var flip, offset;
	            var watchTV = false;
	            if(p.type=="circle" && circlesLeft>0){
	            	flip = 1;
	            	offset = 60 + (data.audienceCircles-circlesLeft)*40;
	            	watchTV = true;
	            	circlesLeft--;
	            }
	            if(p.type=="square" && squaresLeft>0){
	            	flip = -1;
	            	offset = 60 + (data.audienceSquares-squaresLeft)*40;
	            	watchTV = true;
	            	squaresLeft--;
	            }

	            // Watch the TV? Otherwise move, get out the way.
	            if(watchTV){
                    seated++;
	                p.x = self.tv.x;
	                p.x -= flip*offset;
	                p.y = self.tv.y+Game.random(); // tiny offset to avoid glitchy depth-sort
	                if(doSomethingElse){
	                	doSomethingElse(p);
	                }else{
	                	p.watchTV();
	                }
	            }

	        }

	    }

        if(scene.audio && !self.noSounds) scene.audio.audience(data, seated);
        // Did anyone watch?
        return seated > 0;

	};




	////////////////////////////////
	///// CAM BOUNDS ///////////////
	////////////////////////////////

	// EVEN BETTER DECLARATIVE HELPER
	self.tryChyron = function(catchemFunc){

		// Did it catch 'em?
		var caught = catchemFunc(self);

		// "otherwise" chaining
		// if caught something, DO NO MORE. else, keep trying!
		if(caught){
			var blankChain = {
				otherwise: function(){ return blankChain; }
			};
			return blankChain;
		}else{
			return {
				otherwise: self.tryChyron
			};
		}

	};
	self.tryCut2TV = self.tryChyron; // SAME DAMN THING.

	// Declarative Helper or whatever
	// LIKE THIS:
	/*******
	var caught = d.caught({
		peeps: {_CLASS_:"NormalPeep"},
		shocked: {_CLASS_:"NormalPeep", shocked:true}
		crazy: {_CLASS_:"CrazyPeep"},
		tv: {_CLASS_:"TV"}
	});
	*******/
	self.caught = function(catchem){

		var caught = {};

		for(var selector in catchem){

			var properties = catchem[selector];
			var returnAll = properties["returnAll"];

			var caughtProps = self.getPropsInCamera(function(prop){

				// It fits all the properties...
				var isSelected = true;
				for(var key in properties){

					// Forget this one
					if(key=="returnAll") continue;

					// Test all keys
					var value = properties[key];
					if(prop[key]!=value){
						isSelected = false;
					}

				}
				return isSelected;

            });

			caught[selector] = returnAll ? caughtProps : caughtProps[0]; // return all or one?

		}

		return caught;

	};

	// Get everything that's at least 33% inside the camera frame
	self.getPropsInCamera = function(filterFunc){

		var caught = WBWWBCaptureAnalysis
			.analyse(scene.world.props, scene.camera, 0.33)
			.map(function(result){ return result.prop; });

		// Filter?...
		if(filterFunc){
			caught = caught.filter(filterFunc);
		}

		return caught;

	};




	////////////////////////////////
	///// ANIMATION ////////////////
	////////////////////////////////

	var _anim = {};
	_anim.movePhoto = function(){

		var cam = scene.camera;

		// Pan: Center
		Tween_get(cam.graphics)
			.to({ x:Game.width/2, y:Game.height/2 }, _s(BEAT), Ease.circInOut);

		// Scale: fullscreen
		var scale = Game.width/cam.width;
		Tween_get(cam.graphics.scale)
			.to({ x:scale, y:scale }, _s(BEAT), Ease.circInOut);

		// CALLBACK
		self.callback("movePhoto");

	};
	_anim.cutToTV = function(){

		// YUP, WATCHING TV.
		self.isWatchingTV = true;

		// Hide Camera
		scene.camera.hide();

        // SOUND?
		var data = self.photoData;
		// Freeze the observed event before any outlet gets to frame it. The centre,
		// left and right sets may argue over meaning; they share the photograph.
		if(typeof WBWWBCaptureNarrativeEngine !== "undefined"){
			data.story = WBWWBCaptureNarrativeEngine.infer(data, self.chyron);
		}
		var fail = false;
		var nothing = data.ITS_NOTHING;

		var peeps = self.scene.world.peeps;
		var angryCount = peeps.filter(function(peep){ return peep._CLASS_ === "AngryPeep"; }).length;
		var ledgerEntry = Game.ledger.record({
			headline: self.chyron,
			audience: data.audience || (data.audienceCircles || 0) + (data.audienceSquares || 0),
			circleAudience: data.audienceCircles,
			squareAudience: data.audienceSquares,
			angryRatio: peeps.length ? angryCount / peeps.length : 0,
			emptyFrame: Boolean(data.ITS_NOTHING),
			seed: Game.seed,
			simulationDate: Game.date ? Game.date.toISOString().slice(0,10) : null
		});
		if(Game.scenarios){
			Game.scenarios.broadcast({
				director: self,
				scene: scene,
				data: data,
				entry: ledgerEntry
			});
		}
		if(!data.forceChyron){
			if(data.audience==0 && !data.audienceCircles && !data.audienceSquares){

	            Game.sounds.crickets.play();
	            fail = true;

	            // SHOW CRICKET
	            var cricket = new Cricket(scene);
		        cricket.watchTV();
		        scene.world.addProp(cricket);

		        // OR... MULTIPLE CRICKETS!
		        if(data.CAUGHT_A_CRICKET){

		        	var cricket = new Cricket(scene);
			        cricket.watchTV();
			        cricket.x += 30;
			        cricket.hopAwayTimeout += 15;
			        scene.world.addProp(cricket);

			        var cricket = new Cricket(scene);
			        cricket.watchTV();
			        cricket.x += 60;
			        cricket.hopAwayTimeout += 30;
			        scene.world.addProp(cricket);

		        }

	        }
	    }

		// Add photo texture to the TV
		var text = self.chyron;
		var tv = self.tv;
		tv.placePhoto({
			photo: self.photoTexture,
			text: text,
			fail: fail,
			nothing: nothing
		});

		// The shadow set receives the same broadcast, but no Pixi texture. It's a
		// headless record for later counterfactual framing work, not a TV hidden
		// at x=-9999 and quietly wasting renderer memory.
		if(scene.shadowTV){
			var shadowFrame = scene.shadowTV.receiveBroadcast({
				scene: scene,
				headline: text,
				photo: self.photoTexture,
				fail: fail,
				nothing: nothing,
				scene: scene,
				story: data.story || null,
				data: data,
				entry: ledgerEntry
			});
			if(scene.agency && scene.agencyPanel && WBWWBPlayerAgency.shouldOffer(data.story)){
				var opportunity = scene.agency.observe({
					story: data.story || null,
					audience: ledgerEntry.audience,
					angryRatio: ledgerEntry.angryRatio,
					targetSide: shadowFrame.scandal ? shadowFrame.scandal.targetSide : null
				});
				scene.agencyPanel.offer(opportunity);
			}
		}

		// Where to cut viewport to
		self.cutViewportTo({
	    	x: tv.x + tv.offset.x,
	    	y: tv.y + tv.offset.y,
	    	scale: tv.offset.scale
	    });

	    // GET OUT THE WAY
	    var peeps = self.scene.world.peeps.slice(0);
        for(var i=0;i<peeps.length;i++){
        	var p = peeps[i];
        	if(p._CLASS_!="NormalPeep") continue;
        	p.getOuttaTV();
        }

	};
	_anim.zoomOut1 = function(){

		// Zoom out to see viewer(s)
		var tv = self.tv;
		var x = (tv.x*3 + Game.width/2)/4;
		var y = tv.y + tv.offset.y*3/4;
		self.tweenViewportTo({
			x: x,
			y: y,
			scale: 2.5
		}, _s(BEAT*2), Ease.cubicInOut);

		// CALLBACK - HACK. WHATEVER.
		self.callback("cutToTV");

		// CALLBACK
		self.callback("zoomOut1");

	};

	_anim.zoomOut2 = function(){

		// NOPE, NO LONGER WATCHING TV.
		self.isWatchingTV = false;
		if(scene.audio) scene.audio.end();

		// Zoom out to the whole game
		self.tweenViewportTo({
			x: Game.width/2,
			y: Game.height/2,
			scale: 1
		}, _s(BEAT*2), Ease.cubicInOut);

		// CALLBACK
		self.callback("zoomOut2");

	};
	_anim.reset = function(){

		// Reset Camera
		scene.camera.reset();

		// World
		self.cutViewportTo({
			x: Game.width/2,
			y: Game.height/2,
			scale: 1
		});

		// CALLBACK
		self.callback("reset");

	};

	// VIEW PORT
	self.cutViewportTo = function(view){
		var g = scene.world.graphics;
		g.pivot.x = view.x;
		g.pivot.y = view.y;
		g.scale.x = g.scale.y = view.scale;
	};
	self.tweenViewportTo = function(view, time, easing){

		var sl, st, sr, sb; // (S)tarting left, top, right, bottom
		var el, et, er, eb; // (E)nding left, top, right, bottom

		// Get the starting numbers
		var g = scene.world.graphics;
		sl = g.pivot.x - ((Game.width/2)/g.scale.x);
		sr = g.pivot.x + ((Game.width/2)/g.scale.x);
		st = g.pivot.y - ((Game.height/2)/g.scale.y);
		sb = g.pivot.y + ((Game.height/2)/g.scale.y);

		// Get the destination numbers
		el = view.x - ((Game.width/2)/view.scale);
		er = view.x + ((Game.width/2)/view.scale);
		et = view.y - ((Game.height/2)/view.scale);
		eb = view.y + ((Game.height/2)/view.scale);

		// TWEEN PARAMETRIC
		var tween = {t:0};
		Tween_get(tween)
			.to({t:1}, time, easing)
			.call(function(){
				self.update = function(){};
			});

		// MANUAL TWEEN
		self.update = function(){

			// Parametric
			var t = tween.t;
			t = t*t; // coz geometric

			// (D)eltas of left, top, right, bottom
			var dl = el-sl;
			var dt = et-st;
			var dr = er-sr;
			var db = eb-sb;

			// (P)arametric left, top, right, bottom
			var pl = sl + dl*t;
			var pt = st + dt*t;
			var pr = sr + dr*t;
			var pb = sb + db*t;

			// Convert to pivot & scale
			var x = (pl + pr)/2; // middle of left & right
			var y = (pt + pb)/2; // middle of top & bottom
			var s = Game.width/(pr-pl); // Game.width % current width

			// Container
			var g = scene.world.graphics;
			g.scale.x = g.scale.y = s;
    		g.pivot.x = x;
    		g.pivot.y = y;

		};

	};
	
	// Goof.
	self.update = function(){};

}
