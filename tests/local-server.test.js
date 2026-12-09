const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { createServer } = require("../tools/serve.js");

test("local entry serves pinned dependencies with matching SRI and only public assets", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wbwwb-local-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.copyFileSync("index.html", path.join(root, "index.html"));
  for (const [name, version, file] of [["pixi.js","8.19.0","pixi.min.js"], ["howler","2.2.4","howler.min.js"]]) {
    const dir = path.join(root,"node_modules",name);
    fs.mkdirSync(path.join(dir,"dist"),{recursive:true});
    fs.writeFileSync(path.join(dir,"package.json"),JSON.stringify({version}));
    fs.writeFileSync(path.join(dir,"dist",file),"/* " + name + " fixture */");
  }
  fs.mkdirSync(path.join(root,"sounds"));
  fs.writeFileSync(path.join(root,"sounds","cue.mp3"),"0123456789");
  fs.writeFileSync(path.join(root,".env"),"private");
  const server = createServer(root);
  await new Promise(resolve => server.listen(0,"127.0.0.1",resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const html = await (await fetch(base + "/")).text();
  for (const file of ["pixi.min.js","howler.min.js"]) {
    const response = await fetch(base + "/vendor/" + file);
    assert.equal(response.status,200);
    const digest = crypto.createHash("sha384").update(Buffer.from(await response.arrayBuffer())).digest("base64");
    assert.ok(html.includes('src="./vendor/' + file + '" integrity="sha384-' + digest + '"'));
  }
  assert.ok(!html.includes("cdn.jsdelivr.net/npm/"));
  for (const forbidden of ["/.env","/node_modules/pixi.js/package.json","/sounds/%2e%2e/.env","/js/","/vendor/unknown.js"]) {
    assert.equal((await fetch(base + forbidden)).status,404,forbidden);
  }
  const head = await fetch(base + "/sounds/cue.mp3",{method:"HEAD"});
  assert.equal(head.headers.get("content-length"),"10");
  assert.equal(await head.text(),"");
  const part = await fetch(base + "/sounds/cue.mp3",{headers:{Range:"bytes=2-4"}});
  assert.equal(part.status,206);
  assert.equal(await part.text(),"234");
  assert.equal((await fetch(base + "/sounds/cue.mp3",{headers:{Range:"bytes=99-100"}})).status,416);
});
