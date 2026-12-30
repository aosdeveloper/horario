const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const { init, shouldDeferReload, updateUrl, mayAutoReload } = require("../assets/js/horario-update.js");
const URL_BASE = "https://example.github.io/horario/";
const {version: CURRENT} = require("../version.json");

function page(remote, target = null, href = URL_BASE) {
  const elements = new Map(), listeners = {}, intervals = new Map(), replacements = [], requests = [], registrations = [];
  const element = id => {
    if (!elements.has(id)) elements.set(id, {hidden:true,textContent:"",listeners:{},addEventListener(n,fn){this.listeners[n]=fn;}});
    return elements.get(id);
  };
  const values = new Map();
  if (target) values.set("horario.timer.v1",JSON.stringify({target,mode:"duration"}));
  const doc = {hidden:false, querySelector:()=>({content:String(CURRENT)}),getElementById:element,addEventListener(n,fn){listeners[n]=fn;}};
  const win = {
    location:{href,replace(url){replacements.push(url);}},
    fetch:async(url,opts)=>{requests.push({url,opts});return {ok:true,json:async()=>({version:remote})};},
    localStorage:{getItem:k=>values.get(k)||null},
    navigator:{serviceWorker:{addEventListener(n,fn){listeners[n]=fn;},async register(url,opts){registrations.push({url,opts}); return {async update(){}};}}},
    setInterval:(fn,ms)=>intervals.set(ms,fn),addEventListener(n,fn){listeners[n]=fn;}
  };
  return {win,doc,element,values,intervals,replacements,requests,registrations,listeners};
}
const flush = () => new Promise(setImmediate);

test("una instalación consulta versión remota sin caché y se actualiza si está inactiva", async () => {
  const p = page(CURRENT+1);
  init(p.win,p.doc);
  await flush();
  assert.equal(p.requests[0].opts.cache,"no-store");
  assert.ok(p.requests[0].url.includes("/horario/version.json?t="));
  assert.deepEqual(p.registrations,[{url:"./sw.js",opts:{updateViaCache:"none"}}]);
  assert.equal(p.replacements.length,1);
  assert.equal(new URL(p.replacements[0]).searchParams.get("v"),String(CURRENT+1));
  assert.equal(new URL(p.replacements[0]).pathname,"/horario/");
});

test("no reinicia automáticamente cuando hay un temporizador programado o esperando detenerlo", async () => {
  const p = page(CURRENT+1,Date.now()-10000);
  init(p.win,p.doc);
  await flush();
  assert.equal(p.replacements.length,0);
  assert.match(p.element("app-update-status").textContent,/detener la alarma/);
  p.element("refreshAppBtn").listeners.click();
  assert.equal(p.replacements.length,0);
  p.values.delete("horario.timer.v1");
  p.element("timer-stop").hidden = false;
  p.intervals.get(2000)();
  assert.equal(p.replacements.length,0);
  p.element("timer-stop").hidden = true;
  p.intervals.get(2000)();
  assert.equal(p.replacements.length,1);
});

test("no recarga una versión ya actualizada, el control permite comprobarla", async () => {
  const p = page(CURRENT);
  init(p.win,p.doc);
  await flush();
  p.element("refreshAppBtn").listeners.click();
  await flush();
  assert.equal(p.replacements.length,0);
  assert.match(p.element("app-update-status").textContent,new RegExp("v"+CURRENT));
});

test("la recarga evita un bucle si todavía llega HTML antiguo", async () => {
  const href = updateUrl(URL_BASE+"?other=1",CURRENT+1,Date.now());
  assert.equal(new URL(href).searchParams.get("other"),"1");
  assert.equal(mayAutoReload(href,CURRENT+1),false);
  assert.equal(mayAutoReload(href,CURRENT+2),true);
  const p = page(CURRENT+1,null,href);
  init(p.win,p.doc);
  await flush();
  assert.equal(p.replacements.length,0);
  assert.match(p.element("app-update-status").textContent,/pendiente/);
  p.element("refreshAppBtn").listeners.click();
  assert.equal(p.replacements.length,1);
});

test("la versión declarada y todos los recursos locales se publican juntos", () => {
  const html=fs.readFileSync(require.resolve("../index.html"),"utf8");
  const sw=fs.readFileSync(require.resolve("../sw.js"),"utf8");
  const {version}=require("../version.json");
  assert.ok(html.includes('name="horario-version" content="'+version+'"'));
  assert.ok(sw.includes('horario-pwa-v'+version));
  const assets = [...html.matchAll(/(?:src|href)="(\.\/[^"]+\?v=\d+)"/g)].map(m=>m[1]);
  assert.equal(assets.length,5);
  for (const asset of assets) {
    assert.ok(asset.endsWith("?v="+version),asset);
    assert.ok(sw.includes(JSON.stringify(asset)),asset);
  }
});

test("el service worker actualiza los recursos, conserva cachés ajenas y navega sin caché HTTP", async () => {
  const handlers={}, deleted=[], added=[], fetched=[];
  let skipped=false,claimed=false,failNetwork=false;
  const cachedIndex={name:"offline-index"};
  const cache={async addAll(items){added.push(...items);},async match(key){return key==="./index.html"?cachedIndex:null;},async put(){}};
  const ctx={
    self:{location:{origin:"https://example.github.io"},addEventListener:(n,f)=>handlers[n]=f,async skipWaiting(){skipped=true;},clients:{async claim(){claimed=true;}}},
    caches:{async open(){return cache;},async keys(){return ["other-app","horario-pwa-v"+(CURRENT-1),"horario-pwa-v"+CURRENT];},async delete(k){deleted.push(k);}},
    Request:class {constructor(path,options){this.path=path;this.options=options;}},
    Response:{error:()=>({error:true})},
    URL,
    fetch:async(req,opts)=>{fetched.push({req,opts});if(failNetwork)throw Error("offline");return {ok:true};}
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../sw.js"),"utf8"),ctx);
  let task;
  handlers.install({waitUntil(p){task=p;}});
  await task;
  assert.ok(skipped);
  assert.ok(added.every(r=>r.options.cache==="reload"));
  handlers.activate({waitUntil(p){task=p;}});
  await task;
  assert.ok(claimed);
  assert.deepEqual(deleted,["horario-pwa-v"+(CURRENT-1)]);
  const request={method:"GET",url:URL_BASE,mode:"navigate"};
  handlers.fetch({request,respondWith(p){task=p;}});
  assert.equal((await task).ok,true);
  assert.equal(fetched.at(-1).opts.cache,"no-store");
  failNetwork=true;
  handlers.fetch({request,respondWith(p){task=p;}});
  assert.equal(await task,cachedIndex);
  handlers.fetch({request:{method:"GET",url:URL_BASE+"version.json?t=1",mode:"cors"},respondWith(p){task=p;}});
  await assert.rejects(task);
  assert.equal(fetched.at(-1).opts.cache,"no-store");
});
