import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const read = path => readFileSync(new URL('../'+path, import.meta.url),'utf8');
const origin = 'https://nationalparkfinder.info';
const keys = ['favoritedParks','visitedParks','hiddenParks'];
const lists = {favoritedParks:['Yosemite','Zion'],visitedParks:['Grand Canyon'],hiddenParks:['Denali']};
function load(url, saved = {}, accept=true, blocked=false) {
  const dom = new JSDOM('<head><script></script></head><body><main></main></body>',{url,runScripts:'outside-only'});
  const w = dom.window;
  w.eval(read('data/parks-summary.js'));
  for (const [k,v] of Object.entries(saved)) w.localStorage.setItem(k,JSON.stringify(v));
  if (blocked) Object.defineProperty(w,'localStorage',{get(){throw new Error('blocked');}});
  let prompts=0;w.confirm=()=>{prompts++;return accept;};
  w.eval(read('legacy-migration.js'));
  return {dom,w,prompts:()=>prompts};
}
function migrationUrl(payload, route='/joshua-tree?month=3&compare=zion,yosemite&utm_source=email') {
  return origin+route+'#npf-migrate-v1='+encodeURIComponent(JSON.stringify(payload));
}
function stored(w,key) {return JSON.parse(w.localStorage.getItem(key)||'[]');}

test('source displays migration notice without changing or deleting saved collections',()=>{
 const {dom,w}=load('https://nikag-ai.github.io/national-parks/november.html?month=3#section',lists);
 assert.match(w.document.body.textContent,/Copy parks and continue/);
 assert.equal(w.location.pathname,'/national-parks/november.html');
 for(const k of keys) assert.deepEqual(stored(w,k),lists[k]);
 w.document.querySelectorAll('aside button')[1].click();
 assert.equal(w.document.querySelector('aside'),null);
 dom.window.close();
});
test('source remains usable without collections or when storage is blocked',()=>{
 for(const blocked of [false,true]) {
  const {dom,w}=load('https://nikag-ai.github.io/national-parks/',{},true,blocked);
  assert.match(w.document.body.textContent,/Continue to the new site/);
  assert.equal(w.location.origin,'https://nikag-ai.github.io');
  dom.window.close();
 }
});
test('destination unions each collection, preserves query and original fragment, suppresses analytics',()=>{
 const {dom,w,prompts}=load(migrationUrl({version:1,lists,hash:'#ratings'}),{
  favoritedParks:['Zion','Bryce Canyon'],visitedParks:['Acadia'],hiddenParks:[]
 });
 assert.equal(prompts(),1);
 assert.deepEqual(stored(w,'favoritedParks'),['Zion','Bryce Canyon','Yosemite']);
 assert.deepEqual(stored(w,'visitedParks'),['Acadia','Grand Canyon']);
 assert.deepEqual(stored(w,'hiddenParks'),['Denali']);
 assert.equal(w.location.pathname,'/joshua-tree');
 assert.equal(w.location.search,'?month=3&compare=zion,yosemite&utm_source=email');
 assert.equal(w.location.hash,'#ratings');
 assert.equal(w.npfMigrationNavigation,true);
 w.eval(read('analytics.js'));
 assert.equal(w.gtag,undefined);
 assert.match(w.document.body.textContent,/copied/);
 dom.window.close();
});
test('declined transfer preserves destination state, removes payload, and does not count as planning',()=>{
 const {dom,w,prompts}=load(migrationUrl({version:1,lists,hash:''}),{favoritedParks:['Acadia']},false);
 assert.equal(prompts(),1);
 assert.deepEqual(stored(w,'favoritedParks'),['Acadia']);
 assert.equal(w.location.hash,'');
 assert.equal(w.npfMigrationNavigation,true);
 dom.window.close();
});
test('rejects malformed, oversized, or invalid park values and never prompts or changes collections',()=>{
 for(const data of [{version:2,lists,hash:''},{version:1,lists:{...lists,hiddenParks:['unknown park']},hash:''},{version:1,lists,hash:'not a fragment'}]){
  const {dom,w,prompts}=load(migrationUrl(data),{favoritedParks:['Acadia']});
  assert.equal(prompts(),0);
  assert.deepEqual(stored(w,'favoritedParks'),['Acadia']);
  assert.equal(w.location.hash,'');
  dom.window.close();
 }
});
test('blocked destination storage leaves source untouched and displays a warning',()=>{
 const {dom,w}=load(migrationUrl({version:1,lists,hash:''}),{},true,true);
 assert.match(w.document.body.textContent,/could not copy/);
 assert.equal(w.location.hash,'');
 dom.window.close();
});
test('unrelated preview and normal destination URLs have no migration prompt',()=>{
 for(const url of ['https://nationalparkfinder.info/november','https://nikag-ai.github.io/other/','https://preview.example.com/']){
  const {dom,w,prompts}=load(url);
  assert.equal(w.document.querySelector('aside'),null);
  assert.equal(prompts(),0);
  dom.window.close();
 }
});
test('About uses the resolved extensionless canonical in page and sitemap',()=>{
 assert.match(read('about.html'),/rel="canonical" href="https:\/\/nationalparkfinder.info\/about"/);
 assert.match(read('sitemap.xml'),/<loc>https:\/\/nationalparkfinder.info\/about<\/loc>/);
 assert.doesNotMatch(read('sitemap.xml'),/\/about\.html/);
});

test('legacy navigation preserves deep links, Unicode, campaign and comparison parameters, and latest saved collections', async()=>{
 const {runInNewContext}=await import('node:vm');
 const dom=new JSDOM('<body></body>',{url:'https://nikag-ai.github.io/national-parks/haleakal%C4%81.html?month=3&compare=zion,yosemite&utm_source=rich#details',runScripts:'outside-only'});
 const w=dom.window;w.eval(read('data/parks-summary.js'));
 let nextUrl;
 const fakeWindow={PARKS_SUMMARY:w.PARKS_SUMMARY,location:{href:w.location.href,assign:u=>{nextUrl=u;}},localStorage:w.localStorage,confirm:()=>true};
 runInNewContext(read('legacy-migration.js'),{window:fakeWindow,document:w.document,URL,localStorage:w.localStorage});
 w.localStorage.setItem('favoritedParks',JSON.stringify(['Yosemite']));
 w.document.querySelector('aside button').click();
 const target=new URL(nextUrl);
 assert.equal(target.origin,origin);
 assert.equal(target.pathname,'/haleakal%C4%81');
 assert.equal(target.search,'?month=3&compare=zion,yosemite&utm_source=rich');
 const data=JSON.parse(decodeURIComponent(target.hash.slice('#npf-migrate-v1='.length)));
 assert.equal(data.hash,'#details');
 assert.deepEqual(data.lists.favoritedParks,['Yosemite']);
 assert.deepEqual(stored(w,'favoritedParks'),['Yosemite']);
 dom.window.close();
});
