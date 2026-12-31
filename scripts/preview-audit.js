// Local-only visual regression fixture. Never contacts Firebase or OpenAI.
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {samplePlan} from './practice-sample-plan.mjs';
const root=path.resolve(import.meta.dirname,'../_site');
const fake = `<script>
window.addEventListener('DOMContentLoaded',function() {
  var date = new Date().toISOString().slice(0,10);
  var briefing = {date:date,grounding:null,markets:{psei:'6,105.99',psei_move:'+0.37% (previous close)',asx:'8,920.80',asx_move:'-1.00%',sp500:'7,673.52',sp500_move:'-0.58%'},peso:{usdphp:'62.625 (previous close, sample source)',usdphp_move:'+0.039 (sample movement)'},weather:{temp_c:'26–31°C',summary:'Cloudy with scattered thunderstorms. This is a local test fixture.',rain_chance:'70–80%; scattered rainfall'},sections:{global:[{headline:'Medium relevance context',body:'Background information for the daily briefing.',relevance:'Economic background',relevance_level:'med',source:'Fixture'}],insurance:[{headline:'Insurance outage investigation',body:'A provider-backed event with implications for business interruption review.',relevance:'Review the outage evidence and restoration timeline.',relevance_level:'high',source:'Fixture'},{headline:'Claims review update',body:'A second fixture to check reading order and source navigation.',relevance:'A relevant claims review.',relevance_level:'high',source:'Fixture',url:'https://example.com',grounded:true}]}};
  briefing.aha = {kind:'connection',title:'A delay can change what needs documenting',insight:'This preview illustrates how an insight connects to evidence and a small check.',chain:['Check the restoration timeline.','Compare the supporting record.'],links:['Claims review update'],wrong_if:'The original source reports no delay'};
  var prefs = null, evidence = {version:1,sets:[]}, boost = {}, mirrors = {};
  window.fbLoadDailyBoost = async function() { return boost; };
  window.fbSaveDailyBoost = async function(uid, entries) { boost = window.DailyBoostCore.merge(entries,boost).records; return boost; };
  window.fbLoadDailyBoostArchive = async function() { return {}; };
  window.fbLoadWeeklyMirror = async function() { return mirrors; };
  window.fbGenerateWeeklyMirror = async function() {
    var key = window.DailyBoostCore.dateKey();
    var result = {weekKey:key,generatedAt:new Date().toISOString(),stats:{days:1,notes:1},confidence:'thin',week_in_a_line:'A local preview of your weekly read-back.',themes:[{title:'A useful question',detail:'One recorded question to revisit.',days:[key]}],energy:{gave:[],drained:[]},try_next:{action:'Try one clearer question before starting a task.',why:'A preview suggestion.'},question:'What made the next step clearer?'};
    mirrors[key] = result; return {mirror:result};
  };
  window._firebaseUid = 'audit-fixture'; window._sessionUid = 'audit-fixture';
  window.fbIsDaybookOwner = () => true;
  let practice = null, practicePlan = {revision:1,plan:${JSON.stringify(samplePlan)}};
  window.fbLoadPractice = async () => practice;
  window.fbLoadPracticePlan = async () => practicePlan;
  window.fbSavePracticePlan = async (uid, revision, plan) => {
    if (revision !== (practicePlan?.revision || 0)) throw Object.assign(Error('Conflict'),{code:'practice-conflict'});
    practicePlan = {plan, revision:revision+1};
    return practicePlan.revision;
  };
  window.fbSavePractice = async (uid, revision, state) => {
    if (revision !== (practice?.revision || 0)) throw Object.assign(Error('Conflict'),{code:'practice-conflict'});
    practice = {state, revision:revision+1};
    return practice.revision;
  };
  window._fixtureWrites = 0;
  window.fbSaveBriefing = async function() { window._fixtureWrites++; };
  window.fbSignOut = async function() { window._firebaseUid = null; };
  // Two earlier briefings: yesterday's carries the context story (Day 2), and
  // one three days back carries the claims review (Seen, with the line).
  var daysBack = function(n) { return new Date(Date.parse(date) - n * 86400000).toISOString().slice(0,10); };
  var yesterday = {date:daysBack(1),sections:{global:[{headline:'Medium relevance context',body:'Background information.',relevance_level:'med',source:'Fixture'}]}};
  var earlier = {date:daysBack(3),sections:{insurance:[{headline:'Claims review opens for insurers',body:'Reviewers looked at 120 claims.',relevance_level:'high',source:'Fixture'}]}};
  window.fbLoadHistory = async function() {
    window._briefingHistory = [{key:date,data:briefing,saved:Date.now()-3600000},{key:yesterday.date,data:yesterday,saved:Date.now()-86400000},{key:earlier.date,data:earlier,saved:Date.now()-3*86400000}];
    window.renderHistory(); if (window.applyStoryRuns) window.applyStoryRuns();
  };
  window.fbLoadSearchBriefings = async function() { return [{key:date,data:briefing,saved:Date.now()-3600000}]; };
  ['Radar','Miro','Sports','News','FeedHealth','DecisionDrift'].forEach(function(name) { window['fbLoad'+name] = async function() { if (name === 'Radar' && location.search.includes('partial')) throw Error('Fixture network failure'); return null; }; });
  window.fbLoadReports = window.fbLoadDecisions = async function() { return []; };
  window.fbLoadReportPage = async function() { return {reports:[],cursor:null}; };
  window.fbLoadPsePaper = async function() { return {picks:[]}; };
  window.fbLoadCommandPrefs = async function() { return prefs; };
  window.fbSaveCommandPrefs = async function(value) { prefs = value; return value; };
  window.fbLoadEvidenceSets = async function() { return evidence; };
  window.fbSaveEvidenceSets = async function(value) { evidence = value; return value; };
  window.fbAcceptEvidenceBase = function() {};
  window.onSignedIn();
});
</script>`;
const TYPES={'.js':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.html':'text/html; charset=utf-8','.webmanifest':'application/manifest+json'};
// fixture: true serves index.html with the fake signed-in account above and no
// service worker; false serves the built release as it ships (scripts/browser-smoke.test.mjs
// uses both).
export function auditServer({fixture=true}={}) {
  return createServer((req,res) => {
    const url=new URL(req.url,'http://localhost');
    if (fixture && (url.pathname === '/' || url.pathname === '/index.html')) {
      // Every window.fb… function the real Firebase module defines gets a stub
      // that resolves to null (nothing saved yet), so pages added after this
      // fixture was written still open; the fakes above replace the ones it uses.
      const source=readFileSync(path.join(root,'index.html'),'utf8'), module=/<script type="module">([\s\S]*?)<\/script>/.exec(source);
      const names=module ? [...new Set([...module[1].matchAll(/window\.(fb[A-Za-z0-9_]+)\s*=/g)].map(match => match[1]))] : [];
      const stubs='<script>'+names.map(name => 'window.'+name+'=async function(){return null;};').join('')+'</script>';
      let html=source.replace(/<script type="module">[\s\S]*?<\/script>/,() => stubs+fake);
      html=html.replace('registerBriefingServiceWorker();','/* Disabled in isolated preview. */');
      res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store');res.end(html);return;
    }
    const target=path.resolve(root,'.'+decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname));
    if (!target.startsWith(root+path.sep)) { res.writeHead(403);res.end();return; }
    try { const bytes=readFileSync(target); res.setHeader('Content-Type',TYPES[path.extname(target)] || 'application/octet-stream');res.setHeader('Cache-Control','no-cache');res.end(bytes); }
    catch { res.writeHead(404);res.end('Not found'); }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  auditServer().listen(4173,'127.0.0.1',() => console.log('Isolated audit fixture at http://127.0.0.1:4173; add ?partial for a failed Radar source.'));
}
