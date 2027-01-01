// Browser smoke test: the built release (_site) in a real Chromium.
// The other checks run index.html's functions in a vm (app-runtime.test.js) or
// read the built files (check-site.js); this one loads the page the way a
// phone does. Two passes:
//  - the signed-in fixture from preview-audit.js (fake data, no Firebase):
//    Today renders, every page opens without an error, Note this reaches the
//    note on About you, search opens, and a phone-width Today does not scroll
//    sideways;
//  - the release as it ships, signed out: the service worker installs with
//    this release's cache, takes over the page, and serves it offline.
// Nothing leaves the machine except, at most, the service worker's own
// Firebase messaging import, which it already tolerates failing.
// Run: npm run test:browser (builds _site first).
import {test, before, after} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import path from 'node:path';
import {auditServer} from './preview-audit.js';

const root = path.resolve(import.meta.dirname, '..');
const site = path.join(root, '_site');
// Playwright is already a dependency of flights/ (installed by install:all).
const {chromium} = createRequire(path.join(root, 'flights', 'package.json'))('playwright');
const cacheName = /CACHE_NAME = '([^']+)'/.exec(readFileSync(path.join(site, 'sw.js'), 'utf8'))[1];
const version = JSON.parse(readFileSync(path.join(site, 'version.json'), 'utf8')).version;

let browser, fixture, release, fixtureBase, releaseBase;

function listen(server) {
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port)));
}
// CI installs Playwright's own Chromium; on a desktop without it, the
// installed Chrome or Edge does. SMOKE_BROWSER_CHANNEL picks one outright.
async function launch() {
  const tries = process.env.SMOKE_BROWSER_CHANNEL ? [{channel: process.env.SMOKE_BROWSER_CHANNEL}] : [{}, {channel: 'chrome'}, {channel: 'msedge'}];
  let last;
  for (const options of tries) {
    try { return await chromium.launch({headless: true, ...options}); } catch (error) { last = error; }
  }
  throw last;
}
// Uncaught exceptions and console errors, except requests this test blocks
// on purpose (anything not served from the local server).
function watchErrors(page) {
  const errors = [];
  page.on('pageerror', error => errors.push('pageerror: ' + error.message));
  page.on('console', message => {
    if (message.type() !== 'error') return;
    const text = message.text(), where = message.location() && message.location().url || '';
    if (/net::ERR_FAILED|ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(text) && !where.startsWith('http://127.0.0.1')) return;
    errors.push('console: ' + text + (where ? ' (' + where + ')' : ''));
  });
  return errors;
}
async function localOnly(context, base) {
  await context.route(url => !url.href.startsWith(base), route => route.abort());
}

before(async () => {
  browser = await launch();
  fixture = auditServer({fixture: true}); fixtureBase = await listen(fixture);
  release = auditServer({fixture: false}); releaseBase = await listen(release);
});
after(async () => {
  if (browser) await browser.close();
  fixture && fixture.close(); release && release.close();
});

test('Library finds complete reports, reopens old evidence and isolates the reader', {timeout: 60000}, async t => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  t.after(() => context.close());
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  page.setDefaultTimeout(15000);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(() => {
    window.fixtureReports = Array.from({length:51},(_,i)=>({
      id:'sample'+i, format:'md', saved:1000-i, title:'Sample '+i, tags:['Ports'], dek:'Shipping review',
      md:'## Summary\n\n'+(i === 50 ? 'Last page Leyte' : 'Port opening')
    }));
    fixtureReports[0] = {id:'sample0',format:'html',title:'Imported',tags:[],html:
      '<html><body><h1>Imported findings</h1><form><button>Submit</button></form><a href="https://example.org">Source</a></body></html>'};
    window.fbLoadReportPage = async cursor => cursor ? {reports:fixtureReports.slice(50),cursor:null} : {reports:fixtureReports.slice(0,50),cursor:'next'};
    window.fbLoadReportById = async id => fixtureReports.find(r=>r.id===id);
    window.fbLoadReports = async () => fixtureReports.slice(0,50);
    switchPage('research',document.querySelector('[data-page="research"]'));
  });
  const input = page.locator('#research-search'), grid = page.locator('#research-out');
  await page.getByRole('button',{name:'Load older reports'}).waitFor();
  assert.equal(await grid.locator('.hist-card').count(),51);
  await input.fill('PHIVOLCS');
  assert.equal(await grid.locator('.hist-card').count(),1);
  await input.fill('rapid evidence collection');
  assert.match(await grid.innerText(),/rapid evidence collection/i);
  await grid.locator('[data-report-tag="PHIVOLCS"]').click();
  await input.fill('');
  assert.equal(await grid.locator('.hist-card').count(),1);
  await page.locator('#research-clear').click();
  await page.evaluate(async () => {
    evidenceSetState.data = {sets:[{id:'q',items:[{source:'Research',key:'k',ref:'sample50'}]}]};
    await openEvidenceItem('q','k');
  });
  const frame = page.frameLocator('#research-frame');
  await frame.getByText('Last page Leyte').waitFor();
  assert.equal(await frame.locator('#print-report').evaluate(b=>typeof b.onclick),'function');
  assert.equal(await page.locator('#return-evidence').isVisible(),true);
  assert.equal(await page.locator('#research-frame').evaluate(f=>f.contentDocument===null),true);
  await page.getByRole('button',{name:'All reports'}).click();
  await input.fill('leyte');
  await page.getByRole('button',{name:'Load older reports'}).click();
  await grid.getByText('Sample 50',{exact:true}).waitFor();
  await page.locator('#research-clear').click();
  await grid.getByRole('button',{name:'Imported',exact:true}).press('Enter');
  await frame.getByText('Imported findings').waitFor();
  assert.equal(await frame.locator('form').count(),0);
  assert.equal(await frame.getByText('Print / Save PDF').evaluate(b=>typeof b.onclick),'function');
  assert.equal(await frame.locator('a').getAttribute('rel'),'noopener noreferrer');
  await page.locator('#research-expand').click();
  assert.equal(await page.locator('#research-expand').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#research-frame').evaluate(f=>f.contentDocument===null),true);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#research-expand').getAttribute('aria-pressed'),'false');
  await page.getByRole('button',{name:'All reports'}).click();
  await page.evaluate(()=>openReport('deleted',true));
  await frame.getByText(/saved excerpt remains/).waitFor();
  await page.getByRole('button',{name:'All reports'}).click();
  await page.evaluate(async () => {
    fbLoadReportPage=async()=>{throw Error('fixture offline');};
    await loadReportPage(false);
  });
  assert.equal(await grid.locator('.hist-card').count(),52);
  assert.match(await page.locator('#research-loading').innerText(),/Retry/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors,[]);
});

test('Library on mobile: save, export and reopen two exact sections of one bundled report', {timeout:60000}, async t=>{
  const context = await browser.newContext({viewport:{width:390,height:844}});
  t.after(()=>context.close());
  await localOnly(context,fixtureBase);
  const page=await context.newPage(), errors=watchErrors(page);
  page.setDefaultTimeout(10000);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(()=>switchPage('research'));
  await page.locator('#research-search').fill('rapid evidence collection');
  await page.locator('.report-hit').filter({hasText:'Rapid evidence collection protocol'}).click();
  const selected = ()=>page.locator('#report-section option:checked').innerText();
  const frame=page.frameLocator('#research-frame');
  assert.match(await selected(),/Rapid evidence collection protocol/);
  await frame.getByText('Rapid evidence collection protocol',{exact:true}).waitFor();
  await page.locator('#report-save-section').click();
  assert.match(await page.locator('#report-picker-preview').innerText(),/first 48 hours/);
  await page.locator('#report-picker-note').fill('Request the inventory records.');
  await page.locator('#report-picker-url').fill('https://example.org/log');
  await page.locator('#evidence-picker-name').fill('Claims review');
  await page.locator('#evidence-picker-name').press('Enter');
  await page.locator('#evidence-picker-overlay').waitFor({state:'hidden'});
  const other=await page.locator('#report-section option').filter({hasText:'Documentation templates'}).getAttribute('value');
  await page.locator('#report-section').selectOption(other);
  await page.waitForFunction(()=>document.querySelector('#report-section option:checked').textContent.includes('Documentation templates'));
  await page.locator('#report-save-section').click();
  assert.match(await page.locator('#report-picker-preview').innerText(),/within 24 hours/);
  await page.locator('.evidence-picker-row').filter({hasText:'Claims review'}).click();
  const result=await page.evaluate(async()=>{
    await evidenceSetState.saveChain;
    const state=EvidenceSetsCore.normalize(await fbLoadEvidenceSets());
    return {items:state.sets[0].items,note:EvidenceSetsCore.researchNote(state,state.sets[0].id)};
  });
  assert.equal(result.items.length,2);
  assert.equal(result.items[0].ref,result.items[1].ref);
  assert.notEqual(result.items[0].sectionId,result.items[1].sectionId);
  assert.match(result.note,/My note: Request the inventory records/);
  assert.match(result.note,/Link: https:\/\/example.org\/log/);
  assert.match(result.note,/Documentation templates/);
  assert.match(result.note,/Rapid evidence collection/);
  const searchSection=await page.evaluate(async()=>{
    await loadIntelligenceSearchData();
    runIntelligenceSearch('rapid evidence collection');
    const item=intelligenceSearchState.results.find(r=>r.source==='Research');
    return resolveResearchResult(item).sectionId;
  });
  assert.equal(searchSection,result.items[1].sectionId);
  await page.evaluate(()=>switchPage('evidence'));
  for (const label of ['Documentation templates','Rapid evidence collection protocol']) {
    await page.locator('.evidence-item').filter({hasText:label}).getByRole('button',{name:'Open source'}).click();
    await frame.getByText(label,{exact:true}).waitFor();
    assert.ok((await selected()).includes(label));
    const position = await frame.getByText(label,{exact:true}).evaluate(async el=>{
      for(let i=0;i<90;i++) {
        if (el.style.outline && el.getBoundingClientRect().top>=0 && el.getBoundingClientRect().top<innerHeight) return 'in view';
        await new Promise(requestAnimationFrame);
      }
      return {top:el.getBoundingClientRect().top,height:innerHeight,highlight:el.style.outline,actual:document.querySelector('[style*="outline"]')?.textContent};
    });
    assert.equal(position,'in view',JSON.stringify({position,errors}));
    assert.equal(await page.locator('#research-frame').evaluate(f=>f.contentDocument===null),true);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await page.locator('#return-evidence').click();
  }
  assert.deepEqual(errors,[]);
});

test('Library compares figures and links locally and captures a selection from plain HTML', {timeout:45000},async t=>{
  const context=await browser.newContext();
  t.after(()=>context.close());
  await localOnly(context,fixtureBase);
  const page=await context.newPage(), errors=watchErrors(page);
  page.setDefaultTimeout(10000);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(async()=>{
    window.fbLoadReportPage=async()=>({reports:[
      {id:'new',format:'md',title:'Ports December',dateLabel:'December',tags:['Ports'],md:'## Rates\n\nCosts reached 80 units in Leyte.',citations:[{title:'December record',url:'https://example.org/dec',context:'Costs reached 80 units'}]},
      {id:'old',format:'md',title:'Ports November',tags:['Ports'],md:'## Rates\n\nCosts reached 50 units. [November](https://example.org/nov)'},
      {id:'html',format:'html',title:'Manual report',tags:[],html:'<p>Storage charges were revised.</p>'}
    ],cursor:null});
    await switchPage('research');
  });
  await page.locator('[data-report="new"] .hist-date').click();
  await page.locator('#report-section').selectOption({index:1});
  await page.locator('#report-sources').click();
  assert.equal(await page.locator('#report-panel a').getAttribute('href'),'https://example.org/dec');
  await page.locator('#report-compare').click();
  await page.locator('#report-panel select').selectOption({index:1});
  const diff=await page.locator('#report-panel').innerText();
  assert.match(diff,/50 units/);
  assert.match(diff,/80 units/);
  assert.match(diff,/Links added · 1 .* Links removed · 1/);
  await page.locator('#report-compare').click();
  await page.locator('#report-save-section').click();
  assert.equal(await page.locator('#report-picker-url').inputValue(),'https://example.org/dec');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'All reports'}).click();
  await page.locator('[data-report="html"] .hist-date').click();
  await page.frameLocator('#research-frame').getByText('Storage charges were revised.').evaluate(el=>{
    const range=new Range();range.selectNodeContents(el);
    const selection=window.getSelection();
    selection.removeAllRanges();selection.addRange(range);
  });
  await page.locator('#report-save-selection').click();
  assert.equal(await page.locator('#report-picker-preview').innerText(),'Storage charges were revised.');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'Save to Evidence',exact:true}).click();
  assert.equal(await page.evaluate(()=>evidenceSetState.pendingItem.id),'report:html');
  await page.keyboard.press('Escape');
  await page.getByRole('button',{name:'View timeline',exact:true}).click();
  assert.equal(await page.locator('#timeline-query').inputValue(),'Manual report');
  assert.deepEqual(errors,[]);
});

test('Ask my Library on mobile restricts a paid request to selected IDs and opens the cited section', {timeout:60000},async t=>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  t.after(()=>context.close());
  await localOnly(context,fixtureBase);
  const page=await context.newPage(),errors=watchErrors(page);
  page.setDefaultTimeout(10000);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(async()=>{
    const reports=['Ports December','Ports November','Other report'].map((title,i)=>({
      id:'r'+i,title,format:'md',tags:[],md:'## Storage costs\n\nPort rates were '+(80-i*10)+' units.'
    }));
    window.fbLoadReportPage=async()=>({reports,cursor:null});
    window.paidCalls=[];
    window.fbAskResearchLibrary=async(question,ids)=>{
      paidCalls.push({question,ids});
      return {id:'answer1',answer:{question,answer:'Port rates reached 80 units. [S1]',generatedAt:'2026-12-31T10:00:00Z',
        sources:[{ref:'S1',source:'Research',page:'research',appRef:'r0',sectionId:'storage-costs-1',excerpt:'Port rates were 80 units.',title:'Storage costs'}],
        libraryReports:ids.map(id=>({id,title:getReportById(id).title})),looked_up:2}};
    };
    await switchPage('research');
  });
  await page.locator('#library-launch').click();
  await page.locator('[data-report="r0"] .library-add').click();
  await page.locator('#research-search').fill('November');
  await page.locator('[data-report="r1"] .library-add').click();
  await page.locator('#library-query').fill('How did rates change?');
  await page.locator('#library-preview').click();
  assert.match(await page.locator('#library-picked').innerText(),/2 of 5/);
  assert.equal(await page.locator('#library-results details').count(),2);
  assert.doesNotMatch(await page.locator('#library-results').textContent(),/Other report|60 units/);
  page.once('dialog',d=>d.dismiss());
  await page.locator('#library-answer').click();
  assert.equal(await page.evaluate(()=>paidCalls.length),0);
  page.once('dialog',d=>d.accept());
  await page.locator('#library-answer').click();
  await page.locator('#library-results .ask-text').waitFor();
  assert.deepEqual(await page.evaluate(()=>paidCalls),[{question:'How did rates change?',ids:['r0','r1']}]);
  const history = await page.evaluate(()=>{
    showAskAnswer('answer1');
    return [document.querySelector('#ask-out .ask-sources').textContent,askAnswerText(_askAnswers.answer1),_askThread.length];
  });
  assert.match(history[0],/Port rates were 80 units/);
  assert.match(history[1],/\[S1\][\s\S]*Port rates were 80 units/);
  assert.equal(history[2],0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.locator('#library-results .library-excerpt button').click();
  await page.frameLocator('#research-frame').locator('article').getByText('Port rates were 80 units.').waitFor();
  assert.equal(await page.locator('#report-section').inputValue(),'storage-costs-1');
  await page.getByRole('button',{name:'All reports'}).click();
  await page.locator('#library-results').getByRole('button',{name:'Save answer to Evidence'}).click();
  assert.match(await page.locator('#evidence-picker-target').innerText(),/How did rates change/);
  const snapshot=await page.evaluate(()=>{
    const sets=EvidenceSetsCore.createSet({},'Charges',Date.now(),'rates').state;
    const saved=EvidenceSetsCore.addItem(sets,'rates',evidenceSetState.pendingItem).state;
    return saved.sets[0].items[0].reportRefs[0];
  });
  assert.equal(snapshot.appRef,'r0');
  assert.equal(snapshot.sectionId,'storage-costs-1');
  assert.equal(snapshot.excerpt,'Port rates were 80 units.');
  await page.keyboard.press('Escape');
  await page.evaluate(()=>{
    window.fbAskResearchLibrary=()=>new Promise(resolve=>{window.finishLibraryAnswer=resolve;});
    window.confirm=()=>true;
    window.pending=LibraryWorkspace.answer();
    resetReportSession();
    finishLibraryAnswer({id:'stale',answer:{question:'private'}});
    return pending;
  });
  assert.equal(await page.locator('#library-results').textContent(),'');
  assert.equal(await page.locator('#library-query').inputValue(),'');
  assert.equal(await page.evaluate(()=>!!_askAnswers.stale),false);
  assert.deepEqual(errors,[]);
});

test('Library reviews retain favourites and link to a previous edition outside the current page', {timeout:45000},async t=>{
  const context=await browser.newContext();
  t.after(()=>context.close());
  await localOnly(context,fixtureBase);
  const page=await context.newPage(), errors=watchErrors(page);
  page.setDefaultTimeout(10000);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(async()=>{
    const a={id:'new',title:'December',tags:[],format:'md',md:'## Rates\n\nCharges reached 80 units.'};
    const b={id:'old',title:'November',tags:[],format:'md',md:'## Rates\n\nCharges reached 70 units.'};
    window.savedReviews={};
    fbLoadLibraryReviews=async()=>savedReviews;
    fbSaveLibraryReview=async(id,review)=>{savedReviews[id]=review;};
    fbLoadReportPage=async()=>({reports:[a,b],cursor:null});
    fbLoadReportById=async id=>id==='old'?b:null;
    await switchPage('research');
  });
  await page.locator('[data-report="new"] .hist-date').click();
  await page.locator('#report-review-toggle').click();
  const form=page.locator('#report-review');
  await form.locator('input[name=favourite]').check();
  await form.locator('select[name=status]').selectOption('revised');
  await form.locator('input[name=due]').fill('2025-01-01');
  await form.locator('textarea').fill('Revisit storage charges');
  await form.locator('select[name=previousId]').selectOption('old');
  await form.getByRole('button',{name:'Save review'}).click();
  await form.getByText('Review saved.').waitFor();
  assert.equal(await page.evaluate(()=>savedReviews.new.conclusion),'Revisit storage charges');
  await page.getByRole('button',{name:'All reports'}).click();
  for(const mode of ['due','favourite','revised']){
    await page.locator('#library-filter').selectOption(mode);
    assert.equal(await page.locator('#research-out .hist-card').count(),1);
  }
  await page.evaluate(async()=>{
    const latest=getReportById('new');
    resetReportSession();
    fbLoadReportPage=async()=>({reports:[latest],cursor:null});
    await renderResearchList();
  });
  await page.locator('[data-report="new"] .hist-date').click();
  await page.locator('#report-compare').click();
  await page.getByRole('button',{name:/Compare with previous/}).click();
  const output=await page.locator('#report-panel').innerText();
  assert.match(output,/70 units/);
  assert.match(output,/80 units/);
  assert.deepEqual(errors,[]);
});

test('Library decision retains its original passage and opens the linked comparison on mobile', {timeout:60000}, async t=>{
  const context=await browser.newContext({viewport:{width:390,height:844}});
  t.after(()=>context.close());
  await localOnly(context,fixtureBase);
  const page=await context.newPage(),errors=watchErrors(page);
  page.setDefaultTimeout(9000);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(async()=>{
    const old={id:'old',title:'Port report',dateLabel:'Nov 2026',tags:[],format:'md',md:'## Rates\n\nStorage was 70 units on 12 Nov 2026.'};
    const latest={...old,id:'latest',dateLabel:'Dec 2026',md:'## Rates\n\nStorage is 80 units on 15 Dec 2026.'};
    window.calls=[];
    fbLoadDecisions=async()=>calls;
    fbSaveDecision=async d=>calls.push({...d,id:'d1'});
    fbLoadReportPage=async()=>({reports:[latest,old],cursor:null});
    fbLoadLibraryReviews=async()=>({old:{conclusion:'Check tariffs',due:'2030-12-01'},
      latest:{previousId:'old',conclusion:'Updated terms',status:'revised'}});
    await switchPage('research');
  });
  await page.locator('[data-report="old"] .hist-date').click();
  await page.locator('#report-section').selectOption('rates-1');
  await page.locator('#report-review-toggle').click();
  await page.locator('#report-draft').click();
  assert.equal(await page.evaluate(()=>calls.length),0);
  assert.equal(await page.locator('#decision-review-date').inputValue(),'2030-12-01');
  assert.match(await page.locator('#decision-reason').inputValue(),/Check tariffs/);
  await page.locator('#decision-reason').fill('Retain contract');
  await page.getByRole('button',{name:'Save decision'}).click();
  const trail=page.locator('.decision-research').first();
  await trail.locator('summary').click();
  assert.match(await trail.innerText(),/Storage was 70 units/);
  await page.evaluate(()=>{
    const archived=getReportById('old');
    window._reportFeed=[getReportById('latest')];
    fbLoadReportById=async id=>id==='old'?archived:null;
    reportsChanged();
  });
  await trail.locator('button').click();
  await page.locator('#report-compare').waitFor();
  assert.equal(await page.locator('#report-section').inputValue(),'rates-1');
  await page.locator('#report-compare').click();
  await page.getByRole('button',{name:/Open next edition/}).click();
  await page.locator('.report-values').waitFor();
  const panel=page.locator('#report-panel');
  assert.match(await panel.innerText(),/Check tariffs/);
  assert.match(await panel.innerText(),/Updated terms/);
  assert.match(await panel.locator('.report-values').innerText(),/12 Nov 2026[\s\S]*15 Dec 2026/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await panel.getByText('Go to section',{exact:true}).click();
  assert.equal(await page.locator('#report-section').inputValue(),'rates-1');
  assert.equal(await page.locator('#report-panel').isVisible(),false);
  await page.evaluate(async()=>{
    fbLoadReportById=async()=>null;
    await switchPage('decisions');
  });
  await trail.locator('summary').click();
  await trail.locator('button').click();
  await page.frameLocator('#research-frame').getByText(/excerpt remains in the decision journal/).waitFor();
  assert.match(await page.evaluate(()=>calls[0].linkedSignal.reportRefs[0].excerpt),/Storage was 70 units/);
  assert.deepEqual(errors,[]);
});

test('Library new edition is an editable draft, requires confirmation and links the resulting report', {timeout:45000},async t=>{
  const context=await browser.newContext();
  t.after(()=>context.close());
  await localOnly(context,fixtureBase);
  const page=await context.newPage(),errors=watchErrors(page);
  page.setDefaultTimeout(9000);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(async()=>{
    const reports=[{id:'old',title:'Old ports',requestTopic:'Original topic for ports',tags:[],format:'md',md:'## Fees\n\n70 units.'}];
    window.paidCalls=[];
    fbLoadReportPage=async()=>({reports,cursor:null});
    fbLoadLibraryReviews=async()=>({});
    fbGenerateDeepResearch=async(topic,premium,previousId)=>{
      paidCalls.push({topic,premium,previousId});
      reports.unshift({...reports[0],id:'latest',title:'New ports',md:'## Fees\n\n90 units.'});
      return {docId:'latest',previousId};
    };
    await switchPage('research');
  });
  await page.locator('[data-report="old"] .hist-date').click();
  await page.locator('#report-update').click();
  assert.equal(await page.locator('#gen-topic').inputValue(),'Original topic for ports');
  await page.locator('#gen-topic').fill('Current monthly port fees');
  page.once('dialog',d=>d.dismiss());
  await page.locator('#gen-start').click();
  assert.equal(await page.evaluate(()=>paidCalls.length),0);
  page.once('dialog',d=>d.accept());
  await page.locator('#gen-start').click();
  await page.locator('[data-report="latest"] .hist-date').click();
  assert.deepEqual(await page.evaluate(()=>paidCalls),[{topic:'Current monthly port fees',previousId:'old',premium:false}]);
  await page.locator('#report-compare').click();
  await page.getByRole('button',{name:/Compare with previous · Old ports/}).click();
  assert.match(await page.locator('.report-values').innerText(),/70 units[\s\S]*90 units/);
  await page.locator('#report-update').click();
  await page.evaluate(()=>resetReportSession());
  assert.equal(await page.locator('#gen-topic').inputValue(),'');
  assert.equal(await page.locator('#gen-edition').isVisible(),false);
  assert.deepEqual(errors,[]);
});

test('Library ignores stale requests and polls only pending reports', {timeout: 30000}, async t => {
  const context = await browser.newContext();
  t.after(() => context.close());
  await localOnly(context, fixtureBase);
  const page = await context.newPage();
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  const result = await page.evaluate(async()=>{
    const old = {id:'old',title:'Old',tags:[],format:'md',md:'test'};
    const pending = {id:'pending',title:'Work',tags:[],status:'generating'};
    const reads = [];
    fbLoadReportPage = async()=>({reports:[old,pending],cursor:null});
    fbLoadReportById = async id=>{reads.push(id); return {...pending,status:'ready',title:'Ready'};};
    await loadReportPage(false);
    await refreshPendingReports();
    const title = getReportById('pending').title;
    let finish;
    mdToReportHtml = ()=>new Promise(resolve=>{finish=resolve;});
    const opening = openReport('old');
    closeReport();
    finish('<p>late</p>');
    await opening;
    const closed = !document.getElementById('research-frame').hasAttribute('srcdoc');
    fbLoadReportPage = ()=>new Promise(resolve=>{finish=resolve;});
    const loading = loadReportPage(false);
    resetReportSession();
    finish({reports:[old],cursor:null});
    await loading;
    return {title,reads,closed,size:window._reportFeed.length};
  });
  assert.deepEqual(result,{title:'Ready',reads:['pending'],closed:true,size:0});
});

test('owner on mobile: personalise, review, reload and retry a partial feed', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.addInitScript(() => { window.fbIsDaybookOwner = () => true; });
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').click();
  await page.locator('[data-move="changes"][data-delta="-1"]').click();
  await page.locator('[data-section="opportunities"]').uncheck();
  await page.locator('[data-pin="scout"]').check();
  await page.locator('#dash-done').click();
  await page.reload();
  await page.locator('#dash-edit').waitFor();
  assert.equal(await page.locator('#today-layout > :first-child').getAttribute('id'),'today-changes');
  assert.ok(await page.locator('#today-opportunities.dash-off').count());
  assert.ok(await page.locator('#dash-links [data-page-link="scout"]').isVisible());
  await page.evaluate(() => {
    window.mockSignals = [{id:'radar-TEST',source:'Radar',title:'Test stock',urgency:'monitor'}];
    TodayDashboard.priorities(window.mockSignals);
  });
  await page.locator('#today-changes [data-read]').first().click();
  await page.evaluate(() => TodayDashboard.priorities(window.mockSignals));
  assert.doesNotMatch(await page.locator('#today-changes').innerText(), /Test stock/);
  await page.evaluate(() => {
    TodayDashboard.priorities([{...window.mockSignals[0],title:'Test stock confirmed'}]);
    window.fbRetryNumbers = async () => ({count:1});
    renderFeedHealth({feeds:{grounding:{status:'partial',lastOkAt:new Date().toISOString(),
      checks:[{title:'Test gazette',error:'Connection timeout',failures:3}]}}});
  });
  assert.match(await page.locator('#today-changes').innerText(), /Test stock confirmed/);
  assert.match(await page.locator('.feed-health-why').innerText(),/Numbers partially refreshed/);
  await page.locator('#feed-details > summary').click();
  await page.locator('#retry-numbers').click();
  assert.match(await page.locator('#retry-status').innerText(),/Retry requested/);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('owner: ✓ settles Needs your attention; What’s changed skips it, Markets moves and games, and taps count', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.addInitScript(() => { window.fbIsDaybookOwner = () => true; });
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  const text = id => page.locator('#'+id).innerText();
  // The fixture's own Morning 5 is the baseline, so these arrive as new.
  await page.evaluate(() => {
    window._usage.counts = {};
    window.mockItems = (setup, move) => [
      {id:'radar-TEST', source:'Radar', title:'TEST / '+setup, urgency:'act'},
      {id:'market-TEST', source:'Markets', title:'Test question', detail:move+' pts / 30% implied', urgency:'monitor'},
      {id:'sports-TEST', source:'Sports', title:'Test game', urgency:'monitor'}];
    TodayDashboard.priorities(mockItems('confirmed setup', '+0.5'));
  });
  assert.match(await text('today-attention'), /TEST \/ confirmed setup/);
  const changes = await text('today-changes');
  assert.match(changes, /Test question/);
  assert.doesNotMatch(changes, /TEST \/ confirmed setup|Test game/);
  await page.locator('#today-changes [data-all]').click();
  await page.evaluate(() => TodayDashboard.priorities(mockItems('confirmed setup', '-2.0')));
  assert.doesNotMatch(await text('today-changes'), /Test question/);
  await page.locator('#today-attention [data-read]').click();
  assert.equal(await page.locator('#today-attention').isHidden(), true);
  await page.evaluate(() => TodayDashboard.priorities(mockItems('confirmed setup', '-2.0')));
  assert.equal(await page.locator('#today-attention').isHidden(), true);
  assert.doesNotMatch(await text('today-changes'), /TEST/);
  await page.evaluate(() => TodayDashboard.priorities(mockItems('forming setup', '-2.0')));
  assert.match(await text('today-attention'), /TEST \/ forming setup/);
  await page.locator('#dash-links [data-page-link="sports"]').click();
  const counts = await page.evaluate(() => window._usage.counts);
  for (const key of ['dash_change_all', 'dash_attention_read', 'dash_pin_sports']) assert.equal(counts[key], 1, key);
  assert.deepEqual(errors, []);
  await context.close();
});

test('owner: Needs your attention counts what it folds, leaves games out, and hiding it keeps the live cards', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.addInitScript(() => { window.fbIsDaybookOwner = () => true; });
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  const box = page.locator('#today-attention'), changes = page.locator('#today-changes');
  await page.evaluate(() => {
    window._usage.counts = {};
    window.mockUrgent = n => [{id:'sports-TEST', source:'Sports', title:'Test game', urgency:'act'}].concat(
      Array.from({length:n}, (_, i) => ({id:'radar-T'+(i+1), source:'Radar', title:'T'+(i+1)+' / confirmed setup', urgency:'act'})));
    TodayDashboard.priorities(mockUrgent(5));
    const trip = document.getElementById('today-packing');
    trip.hidden = false; trip.textContent = 'Test trip preparation';
  });
  assert.match(await box.innerText(), /Needs your attention · 5/i);
  assert.doesNotMatch(await box.innerText(), /Test game/);
  assert.equal(await box.locator('.dash-line').count(), 3);
  assert.doesNotMatch(await changes.innerText(), /confirmed setup/);
  await box.locator('[data-expand]', {hasText:'Show 2 more'}).click();
  assert.equal(await box.locator('.dash-line').count(), 5);
  // ✓ on a row past the third settles that row, not one of the first three.
  await box.locator('[data-read]').nth(4).click();
  assert.match(await box.innerText(), /Needs your attention · 4/i);
  assert.doesNotMatch(await box.innerText(), /T5 \/ confirmed setup/);
  await box.locator('[data-expand]', {hasText:'Show less'}).click();
  assert.equal(await box.locator('.dash-line').count(), 3);
  assert.equal(await page.evaluate(() => window._usage.counts.dash_attention_more), 2);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await page.locator('#dash-edit').click();
  await page.locator('[data-section="attention"]').uncheck();
  assert.equal(await box.isHidden(), true);
  assert.equal(await page.locator('#today-packing').isVisible(), true);
  assert.match(await changes.innerText(), /What’s changed · 4/i);
  await page.locator('[data-section="attention"]').check();
  assert.equal(await box.isVisible(), true);
  assert.doesNotMatch(await changes.innerText(), /confirmed setup/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signed in, phone width: the loss-date lookup reads the release, checks a billed rate and copies', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  const sha = text => createHash('sha256').update(text).digest('hex');
  const rate = (key, value, to) => ({recordId:'ausgrid@'+key+'#r1', seriesId:'ausgrid', observationKey:key, revision:1, lifecycle:'superseded', value, range:null,
    effectiveFrom:key, effectiveTo:to, kind:'regulated_fee', title:'Ausgrid field worker labour rate', unitCode:'aud_per_hour', basisCode:'x', scope:{jurisdiction:'NSW'},
    publishedAt:key, evidence:[{role:'release', url:'https://example.org/rates', publisher:'Ausgrid'}]});
  const wages = {...rate('2026-Q2', 3.9, null), recordId:'wpi@2026-Q2#r1', seriesId:'wpi', effectiveFrom:null, kind:'index', title:'Wage Price Index', unitCode:'pct', scope:{jurisdiction:'AU'}, publishedAt:'2026-08-19'};
  const diesel = {...wages, recordId:'diesel@2026-10-02#r1', seriesId:'diesel', observationKey:'2026-10-02', title:'Diesel, Sydney', unitCode:'aud_cents_per_litre', scope:{jurisdiction:'NSW'}, publishedAt:'2026-10-02'};
  const facts = JSON.stringify([rate('2025-07-01', 204.17, '2026-06-30'), rate('2026-07-01', 213.5, '2027-06-30'), wages, diesel]);
  const manifest = JSON.stringify({files:[{name:'facts.json', sha256:sha(facts)}]});
  let served = facts;
  const asked = [];
  await page.route('https://raw.githubusercontent.com/**', route => {
    asked.push(route.request().url());
    return route.fulfill({headers:{'access-control-allow-origin':'*'}, contentType:'application/json', body:route.request().url().endsWith('manifest.json') ? manifest : served});
  });
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  const setUp = digest => page.evaluate(digest => {
    window._usage.counts = {};
    window._firebaseUid = window._firebaseUid || 'audit-fixture';
    window.fbLoadGrounding = async () => ({schema:'daybook-grounding-mirror/1', sequence:7, manifestSha256:digest, releaseUrl:'https://raw.githubusercontent.com/x/y/grounding-data/grounding/latest.json', facts:[], watch:[]});
    window.fbLoadBriefingsBetween = async () => [{saved:1, data:{date:'Sunday, June 21, 2026', sections:{interruptions:[{headline:'Sydney storm cuts power <b>', body:'', source:'ABC', url:'https://example.org/storm', grounded:true}]}}}];
    window.copyCardText = text => { window.copiedText = text; };
    switchPage('evidence', document.querySelector('.ntab[data-page="evidence"]'));
  }, digest);
  const look = async (day, work = '') => {
    await page.locator('#loss-date').fill(day);
    await page.locator('#loss-work').fill(work);
    await page.locator('#loss-state').selectOption('NSW');
    await page.locator('#lossdate-panel button[type=submit]').click();
    await page.locator('#loss-out .gn-group').last().waitFor();
    return page.locator('#loss-out').innerText();
  };
  await setUp(sha(manifest));
  const june = await look('2026-06-20');
  assert.match(june, /\$204\.17\/hour/);
  assert.doesNotMatch(june, /213\.50/);
  assert.match(june, /Sydney storm cuts power <b>/);
  assert.match(june, /Published 19 Aug 2026, after the loss date/);
  assert.equal(await page.locator('#loss-out .loss-late').count(), 1);
  await page.locator('#loss-billed').fill('213.50');
  assert.match(await page.locator('#loss-verdict').innerText(), /\$9\.33 above the published \$204\.17 \(4\.6%\)\. It equals the later rate/);
  await page.locator('#loss-out .loss-head button').click();
  const copied = await page.evaluate(() => window.copiedText);
  for (const part of [/^Published figures for New South Wales on /, /204\.17/, /Billed rate check:/, /4\.6%/, /Source: https:\/\/example\.org\/storm/,
    /Wage Price Index.*\n  Published after 20 June 2026, the loss date\.\n/, /\nLimits:\n/, /Not on file for this date: Diesel, Sydney, on file from 2 October 2026\./, /regulated maximum rates/, /not proof of what caused a loss/]) assert.match(copied, part);
  assert.doesNotMatch(copied, /[–—’]/);
  assert.match(await look('2026-07-01'), /\$213\.50\/hour/);
  assert.equal(await page.locator('#loss-verdict').innerText(), '');
  const counts = await page.evaluate(() => window._usage.counts);
  assert.deepEqual([counts.loss_lookup, counts.loss_rate_check, counts.loss_copy_all], [2, 1, 1]);
  // Work done in the next rate year: the labour rate moves, the rest does not.
  const split = await look('2026-06-20', '2026-07-10');
  assert.match(split, /\$213\.50\/hour/);
  assert.match(split, /work done 10 Jul 2026/i);
  assert.match(split, /Wage Price Index/);
  await page.locator('#loss-out .loss-head button').click();
  assert.match(await page.evaluate(() => window.copiedText), /on 20 June 2026 \(labour and award wages on 10 July 2026, the day the work was done\):/);
  await page.locator('#loss-work').fill('2026-06-19');
  await page.locator('#lossdate-panel button[type=submit]').click();
  assert.match(await page.locator('#loss-status').innerText(), /work date is before the loss date/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // The date and state stay on the device: only the two published files are asked for, once.
  assert.deepEqual(asked.map(url => url.split('/releases/')[1]), ['000007/manifest.json', '000007/facts.json']);
  // A file that does not match its digest is not used.
  served = facts.replace('204.17', '999.99');
  await page.evaluate(() => resetLossDate());
  assert.equal(await page.locator('#loss-out').innerText(), '');
  assert.equal(await page.locator('#loss-work').inputValue(), '');
  const bad = await look('2026-06-20');
  assert.match(bad, /Only the latest figures could be read/);
  assert.doesNotMatch(bad, /999\.99/);
  await page.locator('#loss-date').fill('2099-01-01');
  await page.locator('#lossdate-panel button[type=submit]').click();
  assert.match(await page.locator('#loss-status').innerText(), /has not happened yet/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signed in, phone width: a Victorian loss names the networks with no rate on file and what AusNet’s rate is', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  const sha = text => createHash('sha256').update(text).digest('hex');
  const manual = new URL('../grounding/manual/', import.meta.url);
  const captured = readdirSync(manual).filter(f => /^(powercor|citipower|united_energy|jemena|ausnet)_/.test(f)).flatMap(f => JSON.parse(readFileSync(new URL(f, manual), 'utf8')));
  assert.equal(captured.length, 14);
  const facts = JSON.stringify(captured.map(r => ({...r, recordId:r.seriesId+'@'+r.observationKey+'#r1', revision:1, lifecycle:'current'})));
  const manifest = JSON.stringify({files:[{name:'facts.json', sha256:sha(facts)}]});
  await page.route('https://raw.githubusercontent.com/**', route => route.fulfill({headers:{'access-control-allow-origin':'*'}, contentType:'application/json', body:route.request().url().endsWith('manifest.json') ? manifest : facts}));
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(digest => {
    window._firebaseUid = window._firebaseUid || 'audit-fixture';
    window.fbLoadGrounding = async () => ({schema:'daybook-grounding-mirror/1', sequence:7, manifestSha256:digest, releaseUrl:'https://raw.githubusercontent.com/x/y/grounding-data/grounding/latest.json', facts:[], watch:[]});
    window.fbLoadBriefingsBetween = async () => [];
    window.copyCardText = text => { window.copiedText = text; };
    switchPage('evidence', document.querySelector('.ntab[data-page="evidence"]'));
  }, sha(manifest));
  const look = async (day, work = '') => {
    await page.locator('#loss-date').fill(day);
    await page.locator('#loss-work').fill(work);
    await page.locator('#loss-state').selectOption('VIC');
    await page.locator('#lossdate-panel button[type=submit]').click();
    await page.locator('#loss-out .gn-group').last().waitFor();
    return page.locator('#loss-out').innerText();
  };
  const now = await look('2026-12-10');
  assert.equal(await page.locator('#loss-out .loss-row').count(), 10);
  assert.doesNotMatch(now, /No rate on file/);
  assert.match(now, /AusNet overhead construction labour rate, business hours/);
  assert.match(now, /AusNet publishes no general field worker rate/);
  await page.locator('#loss-billed').fill('169.97');
  assert.match(await page.locator('#loss-against option').first().innerText(), /^CitiPower Field labour rate, business hours/);
  await page.locator('#loss-against').selectOption({label:'AusNet overhead construction labour rate, business hours · $154.52/hour'});
  assert.match(await page.locator('#loss-verdict').innerText(), /does not say whether that rate includes GST/);
  // Last year: two networks answer, three are named in the open, not only in the folded list.
  const last = await look('2026-03-10');
  assert.equal(await page.locator('#loss-out .loss-row').count(), 4);
  assert.match(last, /No rate on file for this day from CitiPower, Powercor or United Energy \(on file from 1 Jul 2026\)\./);
  await page.locator('#loss-out .loss-head button').click();
  const copied = await page.evaluate(() => window.copiedText);
  for (const part of [/Jemena Field Worker labour rate, business hours \(quoted services, excl GST\): \$192\.38\/hour, effective 1 July 2025 to 30 June 2026 \(Jemena, published 19 June 2025\)\./, /AusNet overhead construction .*GST not stated\): \$148\.48/,
    /Not on file for this date: .*CitiPower Field labour rate/, /AusNet publishes no general field worker rate/]) assert.match(copied, part);
  // Repaired in the new rate year: every network answers for the work date.
  const split = await look('2026-06-20', '2026-07-10');
  assert.equal(await page.locator('#loss-out .loss-row').count(), 10);
  assert.doesNotMatch(split, /No rate on file/);
  // Before any of it is on file, the group is still there and says so.
  const none = await look('2024-05-01');
  assert.match(none, /network labour[\s\S]*No rate on file for this day from AusNet or Jemena \(on file from 1 Jul 2025\); CitiPower, Powercor or United Energy \(on file from 1 Jul 2026\)\./i);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors, []);
  await context.close();
});

test('owner, phone width: a saved item that got cheaper is on Today until Clothing has shown it', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 390, height: 844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.goto(fixtureBase + '/');
  await page.locator('#dash-edit').waitFor();
  await page.evaluate(async () => {
    const at = new Date().toISOString(), day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10), savedAt = '2026-12-03T01:00:00.000Z';
    const shoe = {id: 'shoe', name: 'Pegasus <i>42</i> · Running', brand: 'Nike', category: 'Footwear', price: 5000, originalPrice: 8000, url: 'https://www.nike.com/ph/t/pegasus/IQ-1', checkedAt: savedAt, savedAt, sizeSystem: 'US men', availableSizes: ['8.5']};
    const row = (price, fell) => ({updatedAt: at, items: {shoe: {state: 'page', savedAt, now: {price, originalPrice: 8000, checkedAt: at}, mark: fell ? {price, day} : {price: 5000}}}});
    let prefsReads = 0;
    window.fbIsDaybookOwner = () => true;
    window.fbLoadShopping = async () => ({generatedAt: at, items: [], sources: [], promos: [], campaigns: []});
    window.fbLoadShoppingPrefs = async () => { prefsReads++; return {saved: ['shoe'], savedDeals: [shoe]}; };
    window.fbLoadShoppingStylist = async () => null;
    window.fbLoadShoppingWatch = async () => window.__watch;
    window.__steady = async () => { window.__watch = row(5000, false); const n = prefsReads; await renderTodayGlance(); return prefsReads - n; };
    window.__back = async () => { window.__watch = {updatedAt: at, items: {shoe: {state: 'page', savedAt, now: {price: 5200, originalPrice: 8000, checkedAt: at, availableSizes: ['8.5'], sizeSystem: 'US men'}, mark: {price: 5000}, size: {state: 'in', mine: ShoppingCore.savedSize(shoe, {availableSizes: []}, {}).mine, day, back: day}}}}; await renderTodayGlance(); };
    window.__fall = async price => { window.__watch = row(price, true); await renderTodayGlance(); };
  });
  const line = page.locator('#today-opportunities [data-track="glance_saved"]');
  assert.equal(await page.evaluate(() => window.__steady()), 0, 'no fall: his profile is not read for this line');
  assert.equal(await line.count(), 0);
  await page.evaluate(() => window.__fall(3999));
  await line.waitFor();
  assert.match(await line.textContent(), /Saved Nike Pegasus <i>42<\/i> now ₱3,999, was ₱5,000 · check your size/);
  await line.click();
  const list = page.locator('#shopping-drops');
  await list.locator('li').waitFor();
  assert.match(await list.textContent(), /Cheaper since you saved it · 1.*₱3,999 ₱5,000 ₱1,001 less than when you saved it \(20%\).*Check that your size is in stock.*Open at Nike/s);
  assert.equal(await list.locator('a').getAttribute('data-track'), 'drop_open');
  await page.waitForFunction(() => { const h = document.querySelector('#shopping-drops h3').getBoundingClientRect(); return h.top > 0 && document.elementFromPoint(h.left + 5, h.top + 5)?.closest('#shopping-drops'); });
  const fits = await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
  assert.ok(fits, 'no sideways scroll');
  await page.evaluate(() => { switchPage('today', null); return renderTodayGlance(); });
  await page.waitForTimeout(300);
  assert.equal(await line.count(), 0, 'Clothing has shown it, so Today stops');
  // The same pair back in his size, dearer than when he saved it.
  const back = page.locator('#today-opportunities [data-track="glance_back"]');
  await page.evaluate(() => window.__back());
  await back.waitFor();
  assert.match(await back.textContent(), /Saved Nike Pegasus <i>42<\/i> is back in your size · ₱5,200, ₱200 more than when you saved it/);
  await back.click();
  await page.waitForFunction(() => /Back in your size · 1/.test(document.getElementById('shopping-drops').textContent));
  assert.match(await list.textContent(), /Your size \(US men 8\.5\) was in stock.*Open at Nike/s);
  assert.equal(await list.locator('a').getAttribute('data-track'), 'back_open');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no sideways scroll');
  await page.evaluate(() => { switchPage('today', null); return renderTodayGlance(); });
  await page.waitForTimeout(300);
  assert.equal(await back.count(), 0, 'told once');
  await page.evaluate(() => window.__fall(3999));
  await page.evaluate(() => { switchPage('shopping', null); return renderShopping(); });
  await page.evaluate(() => { document.getElementById('shopping-saved').checked = true; renderShoppingDeals(); });
  assert.match(await page.locator('#shopping-results').textContent(), /Price changed since saving.*Saved ₱5,000.*Latest observed ₱3,999 · down ₱1,001 since saving/s);
  await page.evaluate(() => resetShopping());
  assert.equal(await list.innerHTML(), '', 'cleared on sign-out');
  assert.deepEqual(errors, []);
  await context.close();
});

test('signed in: Today renders and every page opens without an error', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.goto(fixtureBase + '/');
  await page.waitForFunction(() => document.querySelectorAll('#page-today .card .card-hl').length >= 3);
  assert.equal(await page.getAttribute('meta[name="app-version"]', 'content'), version, 'the build under test');
  // Every page, including those reached other than from the menu (History,
  // Journal, PSE, Timeline…).
  const pages = await page.evaluate(() => [...document.querySelectorAll('.page[id^="page-"]')].map(view => view.id.slice(5)));
  assert.ok(pages.length >= 14 && pages.includes('about') && pages.includes('help'), 'found the pages: ' + pages.join(', '));
  for (const id of pages) {
    await page.evaluate(id => switchPage(id, document.querySelector('.ntab[data-page="' + id + '"]')), id);
    assert.equal(await page.evaluate(() => document.querySelector('.page.active') && document.querySelector('.page.active').id), 'page-' + id, id + ' opens');
  }
  await page.waitForTimeout(300);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signed in: Note this on a briefing card takes you to the note on About you', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.goto(fixtureBase + '/');
  const card = page.locator('#page-today .card', {hasText: 'Insurance outage investigation'});
  await card.getByRole('button', {name: /Note this/}).click();
  await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'boost-note');
  assert.equal(await page.evaluate(() => document.querySelector('.page.active').id), 'page-about');
  assert.match(await page.inputValue('#boost-note'), /^On “Insurance outage investigation” \(Fixture\): $/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signed in, phone width: following a story marks its next report, asks about a doubtful one, and stops', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.goto(fixtureBase+'/');
  await page.locator('#dash-edit').waitFor();
  // Two briefings: 9 December with the story, 17 December with what came next.
  await page.evaluate(() => {
    const words = i => 'q'+String.fromCharCode(97+i%26)+String.fromCharCode(97+Math.floor(i/26)), story = (headline, body, url) => ({headline, body, source:'ABC', url:url || '', grounded:true, relevance:'r', relevance_level:'med'});
    const day = (date, insurance) => ({date, markets:{}, sections:{insurance}});
    const filler = Array.from({length:70}, (_, i) => story('Report '+words(i)+'one '+words(i)+'two', 'Analysts at '+words(i)+'three expect higher prices.'));
    window.days = {old:day('2026-12-01', filler), first:day('2026-12-09', [story('Woolworths shuts online shopping after further cyber incident', 'The retailer took its website down. A spokesperson for Woolworths said orders would be refunded.')]),
      next:day('2026-12-17', [story('Update: Woolworths says online shopping stays shut until 2027 <b>', 'The outage at Woolworths has cost $180 million, and online orders stay off.', 'https://example.org/2027'),
        story('Directors face cover questions once Woolworths reopens', 'Lawyers expect shareholder suits against the retailer over refunded orders. Policies written before June may exclude governance failures, and brokers want wording tested. Premiums for large companies could climb again next renewal season.'),
        story('Perth storm cuts power to thousands', 'Crews worked overnight to repair lines after lightning.')])};
    window._usage.counts = {}; window.saved = {}; window.writes = 0;
    window.fbLoadFollows = async () => structuredClone(window.saved);
    window.fbUpdateFollows = async change => { window.writes++; window.saved = structuredClone(change(structuredClone(window.saved))); return structuredClone(window.saved); };
    window.open_ = (key, history) => { window._briefingHistory = history.map(k => ({key:k, saved:1, data:window.days[k]})); document.getElementById('raw-input').value = JSON.stringify(window.days[key]); renderBriefing({readOnly:true}); };
    resetStoryFollows();
    open_('first', ['old', 'first']);
  });
  const card = text => page.locator('#today-out .card', {hasText:text}), follow = text => card(text).locator('[data-card-act="follow"]');
  await page.waitForFunction(() => document.querySelector('#today-out [data-card-act="follow"]'));
  assert.equal(await page.locator('#follow-panel').count(), 0);
  await follow('Woolworths shuts').click();
  await page.locator('#follow-panel').waitFor();
  assert.equal(await follow('Woolworths shuts').getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#follow-panel summary').first().innerText(), /1 · nothing new in this briefing/);
  // The next briefing: the clear one joins, the doubtful one asks, the storm is left alone.
  await page.evaluate(() => open_('next', ['old', 'first', 'next']));
  await card('stays shut until 2027').locator('.follow-line').waitFor();
  assert.match(await card('stays shut until 2027').locator('.follow-line').innerText(), /From a story you follow: .*Woolworths shuts online shopping[^]*New figures since 9 Dec: \$180 million/);
  assert.match(await card('Directors face').locator('.follow-line').innerText(), /Part of a story you follow\?/);
  assert.equal(await card('Perth storm').locator('.follow-line').count(), 0);
  assert.match(await page.locator('#follow-list > summary').innerText(), /1 new report in this briefing/);
  assert.match(await page.locator('#follow-panel .follow-last').innerText(), /New: Woolworths says online shopping stays shut until 2027 <b> ↓/);
  await card('Directors face').getByRole('button', {name:'Yes, add it'}).click();
  await page.waitForFunction(() => /2 new reports/.test(document.querySelector('#follow-list > summary').textContent));
  await card('Directors face').getByRole('button', {name:'Not this story'}).click();
  await page.waitForFunction(() => /1 new report in/.test(document.querySelector('#follow-list > summary').textContent));
  assert.equal(await card('Directors face').locator('.follow-line').count(), 0, 'a refused report is not asked about again');
  await page.locator('#follow-panel .follow-time summary').click();
  assert.deepEqual(await page.locator('#follow-panel .follow-day').allInnerTexts(), ['17 Dec', '9 Dec']);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  // Generated again the same day: a story the build labelled is asked about,
  // though it shares no wording with the one he follows.
  await page.evaluate(() => { const id = Object.keys(window.saved)[0], again = structuredClone(window.days.next); again.sections.insurance[2].follows = id;
    window.days.next = again; open_('next', ['old', 'first', 'next']); });
  await card('Perth storm').locator('.follow-line').waitFor();
  assert.match(await card('Perth storm').locator('.follow-line').innerText(), /Part of a story you follow\? .*Woolworths shuts online shopping/);
  await page.locator('#follow-panel .follow-time summary').click(); // a new briefing starts with it shut
  // Drawing the page again finds nothing new, so nothing more is written.
  const writes = await page.evaluate(async () => { const n = window.writes; applyStoryRuns(); applyStoryRuns(); await new Promise(r => setTimeout(r, 50)); return [n, window.writes]; });
  assert.deepEqual(writes, [4, 4]);
  // A failed save says so and changes nothing.
  await page.evaluate(() => { window.good = window.fbUpdateFollows; window.fbUpdateFollows = async () => { throw new Error('offline'); }; });
  await page.locator('#follow-panel').getByRole('button', {name:'Stop following'}).click(); // the timeline is still open
  await page.waitForFunction(() => /Could not save/.test(document.body.innerText));
  assert.equal(await page.locator('#follow-panel .follow-row').count(), 1);
  await page.evaluate(() => { window.fbUpdateFollows = window.good; });
  await page.locator('#follow-panel').getByRole('button', {name:'Stop following'}).click();
  await page.locator('#follow-panel').waitFor({state:'detached'});
  assert.deepEqual(await page.evaluate(() => Object.keys(window.saved)), []);
  const counts = await page.evaluate(() => window._usage.counts);
  assert.deepEqual([counts.card_follow, counts.follow_add, counts.follow_not, counts.follow_timeline, counts.follow_stop], [1, 1, 1, 2, 2]);
  // Nine followed: the quietest is shown last, and said to be left out of the searches.
  await page.evaluate(() => { window.saved = Object.fromEntries(Array.from({length:9}, (_, i) => ['f'+i, {headline:'Followed story '+i, body:'', day:'2026-12-0'+(i+1), at:i, updates:[], not:[]}])); resetStoryFollows(); applyStoryFollows(); });
  await page.locator('#follow-list > summary').click();
  const rows = page.locator('#follow-list > .follow-row');
  assert.equal(await rows.count(), 10);
  assert.match(await rows.nth(8).innerText(), /Followed story 0[^]*Not searched for now\. Still marked if news on it turns up\./);
  assert.equal(await page.getByText('Not searched for now').locator('visible=true').count(), 1);
  assert.match(await rows.nth(9).innerText(), /searches for the 8 stories with the latest reports/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  assert.deepEqual(errors.filter(e => !/offline/.test(e)), []);
  await context.close();
});

test('signed in: stories are badged New, Day 2 or Seen, with the seen-before line', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.goto(fixtureBase + '/');
  await page.waitForFunction(() => document.querySelectorAll('#page-today .card .run-badge').length >= 3);
  const card = name => page.locator('#page-today .card', {hasText: name});
  assert.equal(await card('Insurance outage investigation').locator('.run-badge').textContent(), 'New');
  assert.equal(await card('Medium relevance context').locator('.run-badge').textContent(), 'Day 2');
  assert.match(await card('Claims review update').locator('.run-badge').textContent(), /^Seen \d{1,2} [A-Z][a-z]{2}$/);
  // A story from an earlier briefing gets the line; a new one does not.
  assert.equal(await page.locator('#page-today .run-line').count(), 2);
  assert.equal(await card('Insurance outage investigation').locator('.run-line').count(), 0);
  assert.match(await card('Medium relevance context').locator('.run-line').textContent(),
    /^In your briefing [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}, with the same headline\. No new figures since then\.$/);
  assert.match(await card('Claims review update').locator('.run-line').textContent(),
    /^In your briefing [A-Z][a-z]{2} \d{1,2} [A-Z][a-z]{2}: Claims review opens for insurers\. No new figures since then\.$/);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signed in: Ctrl+K opens search and Escape closes it', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 1280, height: 900}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.goto(fixtureBase + '/');
  await page.waitForFunction(() => document.querySelectorAll('#page-today .card .card-hl').length >= 3);
  await page.keyboard.press('Control+k');
  await page.waitForFunction(() => !document.getElementById('intel-search-overlay').hidden);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => document.getElementById('intel-search-overlay').hidden);
  assert.deepEqual(errors, []);
  await context.close();
});

test('signed in, phone width: Today fits the screen and the briefing renders', {timeout: 60000}, async () => {
  const context = await browser.newContext({viewport: {width: 375, height: 812}, isMobile: true, hasTouch: true, deviceScaleFactor: 2});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.goto(fixtureBase + '/');
  await page.waitForFunction(() => document.querySelectorAll('#page-today .card .card-hl').length >= 3);
  const widths = await page.evaluate(() => ({page: document.documentElement.scrollWidth, screen: window.innerWidth}));
  assert.ok(widths.page <= widths.screen + 1, 'no sideways scroll: ' + JSON.stringify(widths));
  assert.deepEqual(errors, []);
  await context.close();
});

// 25 Dec 2026: opened from its icon, the installed app on an iPhone is raised by a
// push tap but told nothing. The real worker shows the push here; the phone's list
// of notifications is stood in for, since a headless browser has none.
test('signed in, as on the iPhone: a tapped push opens the Morning 5 and counts once; one left unread does neither', {timeout: 60000}, async () => {
  const context = await browser.newContext({serviceWorkers: 'allow', viewport: {width: 390, height: 844}});
  await localOnly(context, fixtureBase);
  const page = await context.newPage(), errors = watchErrors(page);
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', {value: true});
    window.phoneList = [];
    ServiceWorkerRegistration.prototype.getNotifications = async () => window.phoneList.map(tag => ({tag}));
    // The fixture leaves the worker out; this test needs it, registered as the app does.
    window.addEventListener('load', () => window.registerBriefingServiceWorker && registerBriefingServiceWorker());
  });
  await page.goto(fixtureBase + '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => window._firebaseUid && navigator.serviceWorker.controller && document.querySelector('#page-today .card'));
  const push = tag => context.serviceWorkers()[0].evaluate(async tag => {
    Object.defineProperty(self.registration, 'showNotification', {value: async () => {}, configurable: true});
    await showPush({title: 'Your Morning 5 is ready', signature: tag, url: './#command'});
  }, tag);
  const front = () => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const state = () => page.evaluate(() => ({taps: _usage.counts.push_open || 0, page: document.querySelector('.page.active').id}));
  await page.evaluate(() => { switchPage('help'); _usage.counts = {}; phoneList = ['morning-1']; });
  await push('morning-1'); await front(); await page.waitForTimeout(1300);
  assert.deepEqual(await state(), {taps: 0, page: 'page-help'}, 'opened from the icon with the push unread');
  // Tapped: Daybook comes to the front, and the list drops the push a moment later.
  await front(); await page.waitForTimeout(400); await page.evaluate(() => { phoneList = []; });
  await page.waitForFunction(() => _usage.counts.push_open);
  await front(); await page.waitForTimeout(1300);
  assert.deepEqual(await state(), {taps: 1, page: 'page-today'}, 'counted once, on the Morning 5');
  assert.deepEqual(errors, []);
  await context.close();
});

test('as shipped: the service worker installs this release and serves it offline', {timeout: 60000}, async () => {
  const context = await browser.newContext({serviceWorkers: 'allow'});
  await localOnly(context, releaseBase);
  const page = await context.newPage();
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  await page.goto(releaseBase + '/');
  const keys = await page.evaluate(async () => { await navigator.serviceWorker.ready; return caches.keys(); });
  assert.ok(keys.includes(cacheName), cacheName + ' in ' + keys.join(', '));
  const cached = await page.evaluate(async name => (await (await caches.open(name)).keys()).map(request => new URL(request.url).pathname), cacheName);
  ['/', '/index.html', '/offline.html', '/manifest.webmanifest'].forEach(file => assert.ok(cached.includes(file), file + ' is precached'));
  await page.reload();
  assert.equal(await page.evaluate(() => !!navigator.serviceWorker.controller), true, 'the worker controls the page after a reload');
  await context.setOffline(true);
  await page.reload();
  assert.equal(await page.getAttribute('meta[name="app-version"]', 'content'), version, 'offline, the cached release opens');
  assert.ok(await page.locator('#page-today').count(), 'with Today in it');
  await page.goto(releaseBase + '/no-such-page.html');
  assert.equal(await page.title(), 'Daybook · Offline', 'an uncached page offline gets offline.html');
  await context.setOffline(false);
  assert.deepEqual(failures, [], 'no uncaught errors in the shipped page');
  await context.close();
});

test('Practice on mobile saves solo progress and hands signed work to Enclave', {timeout:60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    await localOnly(context,fixtureBase);
    const page = await context.newPage(), errors = watchErrors(page);
    page.setDefaultTimeout(5000);
    await page.goto(fixtureBase+'/#practice');
    const body = page.locator('#practice-body');
    const tab = async key => {
      await page.locator('#practice-menu [data-key="'+key+'"]').click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),key+' fits mobile');
    };
    assert.equal(await body.locator('a[href*="/forensic-bi-strategy/"]').count(),0);
    assert.equal(await body.getByText('Praxis').count(),0);
    await tab('roadmap');
    await body.locator('#pr-A1').check();
    await tab('pipeline');
    await body.locator('#practice-prospect [name="name"]').fill('Test <firm>');
    await body.locator('#practice-prospect [name="stage"]').selectOption('proposal');
    await body.locator('#practice-prospect [type="submit"]').click();
    await body.getByText('Test <firm>').waitFor();
    await tab('overview');
    await body.locator('.practice-focus').waitFor();
    assert.equal(await body.getByRole('progressbar').getAttribute('aria-valuenow'),'25');
    await body.locator('[data-do="phase"][data-key="C"]').click();
    await body.locator('#pr-C1').waitFor();
    assert.equal(await body.locator('[aria-current="step"]').getAttribute('data-key'),'A','browsing another phase preserves the current phase');
    await body.locator('[data-do="phase"][data-key="A"]').click();
    await body.getByText('Milestones',{exact:true}).click();
    await body.locator('#pr-m1').check();
    await body.locator('#pr-m1:checked').waitFor();
    assert.ok(await body.locator('#pr-m1').isVisible(),'the checklist stays open after saving');
    await body.locator('[data-do="edit-phase"]').click();
    await body.getByLabel('What Scout should look for').fill('Sample events to find');
    await body.locator('#practice-phase [type="submit"]').click();
    await body.locator('#practice-phase').waitFor({state:'detached'});
    assert.equal(await page.evaluate(async()=>(await fbLoadPracticePlan()).plan.phases[0].scout),'Sample events to find');
    assert.ok(await body.locator('#practice-events').count()===0);
    await page.evaluate(()=>{window.scoutForPractice=async()=>[{title:'Sample <event>',url:'https://example.com/e',when:'Fri 5 Feb',where:'Online',organizer:'Sample body',going:true}];});
    await tab('overview');
    await body.locator('#practice-events').getByText('Sample <event>').waitFor();
    assert.match(await body.locator('#practice-events').textContent(),/Fri 5 Feb · Sample body · Online.*Going/);
    await body.locator('.practice-delivery summary').click();
    await body.locator('#practice-link [name="projectId"]').fill('Overview_12');
    await body.locator('#practice-link [type="submit"]').click();
    await body.locator('.practice-delivery a[href$="projectId=Overview_12"]').waitFor();
    await tab('roadmap');
    assert.ok(await body.locator('#pr-A1').isChecked());
    await body.locator('#pr-A2').check();
    await tab('track');
    assert.ok(await body.locator('#pr-t1a').isDisabled());
    await tab('pipeline');
    await body.locator('[data-do="edit"]').click();
    await body.locator('[name="stage"]').selectOption('won');
    await body.locator('[name="projectId"]').fill('Example_42');
    await body.locator('[type="submit"]').click();
    assert.equal(await body.getByText('Open project in Enclave',{exact:false}).getAttribute('href'),
      'https://bobbynacario-design.github.io/enclave/?page=projects&projectId=Example_42');
    await tab('money');
    await body.locator('[name="savings"]').fill('90000');
    await body.locator('[name="rent"]').fill('30000');
    await body.locator('[type="submit"]').click();
    await body.getByText('3 mo',{exact:true}).waitFor();
    await tab('review');
    assert.equal(await body.locator('textarea').count(),1,'the weekly review is one question');
    await body.getByLabel('Who will you contact this week?').fill('Two firms');
    await body.locator('[type="submit"]').click();
    await tab('resources');
    await tab('overview');
    await page.evaluate(()=>switchPage('today'));
    // Low runway alone waits under More on Today.
    assert.match(await page.locator('#today-more-body #practice-today').textContent(),/Runway below six months/);
    await page.locator('#today-more>summary').click();
    await page.locator('#practice-today button').click();
    await page.evaluate(async()=>{const {state,revision}=await fbLoadPractice();
      await fbSavePractice('audit-fixture',revision,{...state,reviews:{'2026-01-05':{date:'2026-01-06',answers:{contact:'An earlier firm'}},...state.reviews}});
      Practice.reset();return Practice.load();});
    await tab('roadmap');
    assert.ok(await body.locator('#pr-A2').isChecked());
    await tab('review');
    const answer = body.locator('[name="contact"]');
    assert.equal(await answer.inputValue(),'Two firms');
    const kept = await body.locator('details').allTextContents();
    assert.equal(kept.length,1);
    assert.match(kept[0],/5 Jan 2026[\s\S]*Who will you contact this week\?[\s\S]*An earlier firm/,'earlier weeks stay below');
    await page.evaluate(()=>{window.fbSavePractice=async()=>{throw Object.assign(Error('Conflict'),{code:'practice-conflict'});};});
    await answer.fill('Keep this draft');
    await body.locator('[type="submit"]').click();
    await page.locator('#practice-status [data-do="reload"]').waitFor();
    assert.equal(await answer.inputValue(),'Keep this draft');
    await page.locator('#practice-status [data-do="reload"]').click();
    await body.locator('.practice-draft').waitFor();
    assert.equal(await answer.inputValue(),'Keep this draft','reloading keeps what was typed');
    await page.evaluate(()=>{window.daybookMember=true;Practice.reset();return switchPage('practice');});
    assert.equal(await body.textContent(),'');
    assert.equal(await page.locator('.page.active').getAttribute('id'),'page-today');
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});

test('Practice on mobile: the plan is edited, skipped and dated, unsaved text survives, and Today shows it only when due', {timeout:60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    await localOnly(context,fixtureBase);
    const page = await context.newPage(), errors = watchErrors(page);
    page.setDefaultTimeout(5000);
    await page.goto(fixtureBase+'/#practice');
    const body = page.locator('#practice-body'), form = body.locator('#practice-item');
    const tab = key => page.locator('#practice-menu [data-key="'+key+'"]').click();
    const edit = id => body.locator('[data-do="edit-item"][data-key="'+id+'"]').click();
    const saved = () => page.evaluate(async()=>(await fbLoadPracticePlan()).plan);
    const place = () => page.evaluate(()=>{switchPage('today');const el=document.getElementById('practice-today');return el.hidden?'hidden':el.parentNode.id;});
    const back = () => page.evaluate(()=>switchPage('practice'));

    // Nothing typed is lost by looking at another tab, on any form.
    await tab('review');
    await body.locator('[name="contact"]').fill('Half a thought');
    await tab('money');
    await body.locator('[name="savings"]').fill('500000');
    await tab('pipeline');
    await body.locator('#practice-prospect [name="name"]').fill('A person');
    await body.locator('#practice-prospect [name="stage"]').selectOption('meeting');
    await tab('roadmap');
    await edit('A2');
    await form.locator('[name="text"]').fill('Reworded action');
    await body.locator('#pr-A1').check();
    await body.locator('#pr-A1:checked').waitFor();
    assert.equal(await form.locator('[name="text"]').inputValue(),'Reworded action','ticking another action keeps the open edit');
    await tab('review');
    assert.equal(await body.locator('[name="contact"]').inputValue(),'Half a thought');
    await body.locator('[data-do="discard"]').click();
    assert.equal(await body.locator('[name="contact"]').inputValue(),'');
    // A saved answer that is emptied leaves no blank week behind.
    const reviews = () => page.evaluate(async()=>Object.values((await fbLoadPractice()).state.reviews).map(r=>r.answers));
    for (const [value,after] of [['One firm',[{contact:'One firm'}]],[' ',[]]]) {
      await body.locator('[name="contact"]').fill(value);
      await body.locator('[type="submit"]').click();
      await body.locator('.practice-draft').waitFor({state:'detached'});
      assert.deepEqual(await reviews(),after);
    }
    await tab('money');
    assert.equal(await body.locator('[name="savings"]').inputValue(),'500000');
    await tab('pipeline');
    assert.ok(await body.locator('#practice-prospect [name="name"]').isVisible(),'the form with unsaved text is open');
    assert.equal(await body.locator('#practice-prospect [name="stage"]').inputValue(),'meeting');
    await body.locator('#practice-prospect [type="submit"]').click();
    await body.getByText('Meeting · 1',{exact:true}).waitFor();
    assert.equal(await body.locator('.practice-draft').count(),0,'saving clears the draft');
    assert.equal(await place(),'today-more-body','an open action alone does not claim Today');
    await back();

    // Edit with a due date: it leads the page and claims its place on Today.
    await tab('roadmap');
    assert.equal(await form.locator('[name="text"]').inputValue(),'Reworded action');
    await form.locator('[name="due"]').fill(await page.evaluate(()=>WeeklyReviewCore.today()));
    await form.locator('[type="submit"]').click();
    await body.getByText('Reworded action').waitFor();
    assert.equal(await form.count(),0);
    assert.match(await body.locator('.practice-due').innerText(),/Due today/);
    assert.equal(await place(),'today-cards');
    assert.match(await page.locator('#practice-today').innerText(),/Reworded action[\s\S]*1 action due/);
    await back();
    await body.locator('#pr-A2').check();
    await body.locator('#pr-A2:checked').waitFor();
    assert.equal(await place(),'today-more-body','done, so it steps back');
    await back();

    // Skip, restore, add and delete.
    await edit('A3');
    await body.locator('[data-do="skip-item"]').click();
    await body.getByText('Skipped · 1').click();
    assert.equal(await body.locator('#pr-A3').count(),0);
    assert.match(await body.locator('.practice-phase-head').innerText(),/2 of 3 actions/);
    await body.locator('[data-do="restore-item"]').click();
    await body.locator('#pr-A3').waitFor();
    await body.locator('[data-do="add-item"][data-where="A"]').click();
    await form.locator('[name="text"]').fill('<b>My own</b>');
    await form.locator('[type="submit"]').click();
    await body.getByText('<b>My own</b>').waitFor();
    const own = (await saved()).phases[0].tasks.at(-1);
    assert.deepEqual([own.text,own.priority,own.added],['<b>My own</b>','Should',true]);
    await edit(own.id);
    page.once('dialog',d=>d.accept());
    await body.locator('[data-do="remove-item"]').click();
    await form.waitFor({state:'detached'});
    assert.equal((await saved()).phases[0].tasks.length,4);
    await edit('gA2');
    assert.equal(await form.locator('[name="due"]').count(),0);
    await body.locator('[data-do="skip-item"]').click();
    await form.waitFor({state:'detached'});

    // The end of a phase leads to the next one.
    for (const id of ['A3','A4','gA1']) { await body.locator('#pr-'+id).check(); await body.locator('#pr-'+id+':checked').waitFor(); }
    await body.locator('[data-do="edit-phase"]').click();
    await body.locator('#practice-phase [name="title"]').fill('Renamed');
    await body.locator('#practice-phase [type="submit"]').click();
    await body.getByRole('heading',{name:'Renamed'}).waitFor();
    await tab('overview');
    await body.getByRole('button',{name:'Start phase B · Outreach'}).click();
    await body.getByText('Current phase B',{exact:false}).waitFor();
    for (const key of ['overview','roadmap','track','resources']) {
      if (key!=='overview') await tab(key);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),key+' fits mobile');
    }

    // Overview and Today name the same action, and Overview can finish or date it.
    await tab('overview');
    const next = body.locator('.practice-next'), named = () => next.locator('strong').innerText();
    const today = async () => (await place(),page.locator('#practice-today').innerText());
    const first = await named();
    await next.getByRole('button',{name:'Done'}).click();
    await page.getByRole('button',{name:'Undo'}).waitFor();
    assert.notEqual(await named(),first);
    await page.getByRole('button',{name:'Undo'}).click();
    await page.waitForFunction(text=>document.querySelector('.practice-next strong')?.textContent===text,first);
    await next.getByRole('button',{name:/date/}).click();
    await body.locator('#practice-date [name="due"]').fill('2099-01-05');
    await tab('money');
    await tab('overview');
    assert.equal(await body.locator('#practice-date [name="due"]').inputValue(),'2099-01-05','an unsaved date survives a change of tab');
    await body.locator('#practice-date [type="submit"]').click();
    await next.getByText('Due 5 Jan 2099').waitFor();
    await page.evaluate(async()=>{const doc=await fbLoadPracticePlan();const plan=JSON.parse(JSON.stringify(doc.plan));
      plan.phases[2].tasks[1].due='2026-01-02';plan.track.phases[0].tasks[0].due='2026-01-01';
      await fbSavePracticePlan('audit-fixture',doc.revision,plan);Practice.reset();return Practice.load();});
    assert.equal(await named(),'Sample action C2','overdue in another phase comes first; the locked track waits');
    assert.match(await next.innerText(),/Delivery[\s\S]*Overdue · 2 Jan 2026/i);
    assert.match(await today(),/Sample action C2[\s\S]*1 action due/);
    await back();
    await next.getByRole('button',{name:'Done'}).click();
    await page.getByRole('button',{name:'Undo'}).waitFor();
    assert.equal(await named(),first);

    // A change made elsewhere is never overwritten, and the edit survives it.
    await tab('roadmap');
    await edit('B1');
    await form.locator('[name="text"]').fill('Typed here');
    await page.evaluate(async()=>{const doc=await fbLoadPracticePlan();const plan=JSON.parse(JSON.stringify(doc.plan));plan.phases[1].tasks[1].text='Changed elsewhere';await fbSavePracticePlan('audit-fixture',doc.revision,plan);});
    await form.locator('[type="submit"]').click();
    await page.locator('#practice-status [data-do="reload"]').click();
    await body.getByText('Changed elsewhere').waitFor();
    assert.equal(await form.locator('[name="text"]').inputValue(),'Typed here');
    await form.locator('[type="submit"]').click();
    await body.getByText('Typed here').waitFor();
    assert.equal((await saved()).phases[1].tasks[1].text,'Changed elsewhere');

    // Signing out forgets it all; an account with no plan still opens.
    await edit('B1');
    await form.locator('[name="text"]').fill('Unsaved at sign-out');
    await page.evaluate(()=>{Practice.reset();return Practice.load();});
    await tab('roadmap');
    assert.equal(await form.count(),0);
    await edit('B1');
    assert.equal(await form.locator('[name="text"]').inputValue(),'Typed here');
    await page.evaluate(()=>{Practice.reset();window.fbLoadPracticePlan=async()=>({uid:'audit-fixture'});return Practice.load();});
    await body.getByText('No plan saved for this account').waitFor();
    assert.equal(await page.locator('#practice-menu [data-key="track"]').count(),0);
    for (const key of ['roadmap','pipeline','money','resources','review']) await tab(key);
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});

// Exercise the real summary document and its parent, substituting only the
// Firebase imports. No project mutations or task reads exist in this fixture.
test('Practice shows only active Enclave memberships and forgets them on exit', {timeout:60000},async()=>{
  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    await localOnly(context,fixtureBase);
    const page=await context.newPage(), errors=watchErrors(page);
    page.setDefaultTimeout(6000);
    const stub=(path,body)=>page.route(path,route=>route.fulfill({
      status:200,contentType:'text/javascript',headers:{'access-control-allow-origin':'*'},body
    }));
    await stub('**/enclave/firebase.js',`
      export const auth={currentUser:{uid:'enclave-user',email:'Owner@example.org',emailVerified:true}};
      export const db={};
    `);
    await stub('**/firebase-auth.js',`
      export function onAuthStateChanged(auth,listener){
        window.account=user=>{auth.currentUser=user;listener(user)};
        queueMicrotask(()=>listener(auth.currentUser));
        return ()=>parent.stopped.push('auth');
      }
    `);
    await stub('**/firebase-firestore.js',`
      export const doc=(db,...parts)=>parts.join('/');
      export const collection=doc, where=(...args)=>args,query=(name,filters)=>({name,filters});
      export function onSnapshot(ref,opts,next,fail){
        parent.reads.push(ref);
        if (typeof ref==='string'){
          window.allow=ok=>next({exists:()=>ok,metadata:{fromCache:false}});
          queueMicrotask(()=>allow(true));
          return ()=>parent.stopped.push('allowlist');
        }
        window.send=(rows,cached=false)=>next({metadata:{fromCache:cached},forEach:fn=>rows.forEach(p=>
          fn({id:p.id,data:()=>({memberIds:['enclave-user'],...p,updatedAt:{toMillis:()=>p.time||0}})}))});
        window.deny=()=>fail({code:'permission-denied'});
        queueMicrotask(()=>send([
          {id:'P1',name:'Example <firm>',status:'active',taskDone:2,taskTotal:3,time:8,description:'Never forward'},
          {id:'P2',name:'Planning',time:3},
          {id:'P3',name:'Held',status:'on-hold'},
          {id:'P4',name:'Finished',status:'completed'},
          {id:'P5',name:'Other team',memberIds:['another-user']}
        ]));
        return ()=>parent.stopped.push('projects');
      }
    `);
    await page.addInitScript(()=>{
      window._firebaseUser={uid:'audit-fixture',emailVerified:true,email:'owner@example.org'};
      window.reads=[];window.stopped=[];
    });
    await page.goto(fixtureBase+'/');
    const box=page.locator('#practice-enclave');
    const open=()=>page.evaluate(()=>switchPage('practice'));
    await page.locator('#practice-link').waitFor({state:'attached'});
    assert.equal(await page.locator('#page-practice iframe').count(),0);
    await open();
    await box.getByText('67%').waitFor();
    assert.equal(await box.locator('li').count(),2);
    assert.equal(await box.locator('a').first().innerText(),'Example <firm> ↗');
    assert.equal(await box.locator('a').first().getAttribute('href'),'https://bobbynacario-design.github.io/enclave/?page=projects&projectId=P1');
    assert.match(await box.innerText(),/2 active projects · 2 of 3 tasks done · 1 open/);
    assert.equal(await box.locator('li:visible').count(),1,'only projects with open tasks are listed');
    await box.getByText('1 more with no open tasks').click();
    await box.getByText('No tasks yet').waitFor();
    // Saving on Overview neither reloads the list nor closes the fold.
    const before = await page.evaluate(()=>reads.length);
    assert.equal(await page.evaluate(()=>fbLoadPractice()),null,'reading Enclave saves nothing');
    await page.locator('[data-do="done"]').click();
    await page.locator('[data-do="undo"]').waitFor();
    assert.ok(await box.getByText('No tasks yet').isVisible());
    assert.equal(await page.evaluate(()=>reads.length),before);
    assert.doesNotMatch(await box.innerText(),/Held|Finished|Other team|Never forward/);
    assert.equal(await box.locator('button,input,textarea,form').count(),0);
    assert.deepEqual(await page.evaluate(()=>reads),['allowlist/owner@example.org',{name:'projects',filters:['memberIds','array-contains','enclave-user']}]);
    const frame=()=>page.frames().find(f=>f.url().includes('enclave-summary.html'));
    await frame().evaluate(()=>send([{id:'P1',name:'Example',taskDone:3,taskTotal:3}]));
    await box.getByText('100%').waitFor();
    assert.equal(await box.locator('li').count(),1);
    assert.match(await box.innerText(),/1 with no open tasks/);
    await frame().evaluate(()=>send([{id:'P1',name:'Example',taskDone:4,taskTotal:3}]));
    await box.getByText('Progress unavailable').waitFor();
    await frame().evaluate(()=>send([{id:'P1',name:'Cached'}],true));
    assert.doesNotMatch(await box.innerText(),/Cached|Example/);
    await frame().evaluate(()=>send([]));
    await box.getByText('No active projects',{exact:false}).waitFor();
    await frame().evaluate(()=>allow(false));
    await box.getByText('Enclave access is unavailable',{exact:false}).waitFor();
    await frame().evaluate(()=>allow(true));
    await box.getByText('67%').waitFor();
    await frame().evaluate(()=>account({uid:'other',email:'other@example.org',emailVerified:true}));
    await box.getByText('same verified email',{exact:false}).waitFor();
    await frame().evaluate(()=>account(null));
    await box.getByText('Sign in to Enclave in this browser',{exact:false}).waitFor();
    await page.locator('[data-do="refresh-projects"]').click();
    await box.getByText('67%').waitFor();
    await frame().evaluate(()=>deny());
    await box.getByText('Enclave access is unavailable',{exact:false}).waitFor();
    await page.locator('#practice-menu [data-key="money"]').click();
    assert.equal(await page.locator('#page-practice iframe').count(),0);
    await page.locator('#practice-menu [data-key="overview"]').click();
    await box.getByText('67%').waitFor();
    await page.evaluate(()=>switchPage('today'));
    assert.equal(await page.locator('#page-practice iframe').count(),0);
    assert.equal(await box.textContent(),'');
    assert.ok(await page.evaluate(()=>['projects','allowlist','auth'].every(s=>stopped.includes(s))));
    await open();
    await box.getByText('67%').waitFor();
    await page.evaluate(()=>{window.daybookMember=true;Practice.reset();});
    assert.equal(await page.locator('#page-practice iframe').count(),0);
    assert.equal(await page.evaluate(async()=>(await fbLoadPractice()).revision),1,'only the tick above was saved');
    assert.deepEqual(errors,[]);
  } finally {await context.close();}
});
test('About you on mobile: the daily step is done, passed over, counted and ticked, and the older parts unfold', {timeout:60000}, async () => {
  const context = await browser.newContext({viewport:{width:390,height:844}});
  try {
    await localOnly(context,fixtureBase);
    const page = await context.newPage(), errors = watchErrors(page);
    page.setDefaultTimeout(5000);
    await page.goto(fixtureBase+'/#about');
    const step = page.locator('#step-body'), text = step.locator('.step-text');
    const act = name => step.locator('[data-do="step-'+name+'"]').click();
    const kind = key => step.locator('[data-key="'+key+'"]').click();
    const did = () => page.evaluate(async()=>((await fbLoadPractice())?.state.did || []).map(r=>r.id));
    const top = await page.evaluate(()=>['about-boost','about-profile'].map(id=>document.getElementById(id).getBoundingClientRect().top));
    assert.ok(top[0]<top[1],'above the profile');
    assert.ok(!await page.locator('#boost-panel').isVisible(),'the general sparks are folded');

    await kind('step');
    assert.equal(await text.innerText(),'Sample action A1');
    await act('swap');
    assert.equal(await text.innerText(),'Sample small step one');
    assert.match(await step.innerText(),/step 1 of 2[\s\S]*Towards: Sample action A2/i);
    await page.reload();
    await step.locator('.step-card').waitFor();
    assert.equal(await text.innerText(),'Sample small step one','the choice survives a reload');
    await act('done');
    await step.locator('.is-done').waitFor();
    assert.match(await step.innerText(),/✓ Sample small step one[\s\S]*1 this week · 1 in 20\d\d/);
    assert.deepEqual(await did(),['A2-1']);
    await act('undo');
    await step.locator('.is-done').waitFor({state:'detached'});
    assert.deepEqual(await did(),[]);

    // The last small step offers to tick the action itself.
    for (const words of ['Sample small step one','Sample small step two']) {
      await kind('step');
      for (let i=0; i<4 && await text.innerText()!==words; i++) await act('swap');
      assert.equal(await text.innerText(),words);
      await act('done');
      await step.getByText('✓ '+words).waitFor();
    }
    await act('tick');
    await step.locator('[data-do="step-tick"]').waitFor({state:'detached'});
    assert.equal(await page.evaluate(async()=>(await fbLoadPractice()).state.completed.A2),true);

    // A prompt is read and copied; a refused copy leaves it selected.
    await act('again');
    await kind('prompt');
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window._copied=t;}}}));
    await act('copy');
    await page.getByText('Prompt copied.').waitFor();
    assert.equal(await page.evaluate(()=>window._copied),'Sample prompt, ready to paste');
    await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('no');};});
    await act('copy');
    await page.getByText(/Copy did not go through/).waitFor();
    assert.ok(await step.locator('#step-prompt textarea').isVisible());

    // A save that fails says so here and keeps the step.
    await page.evaluate(()=>{window._save=window.fbSavePractice;window.fbSavePractice=async()=>{throw Error('offline');};});
    await act('done');
    await page.locator('#step-status.practice-error').waitFor();
    assert.equal(await step.locator('.is-done').count(),0);
    await page.evaluate(()=>{window.fbSavePractice=window._save;});

    await act('other');
    await page.locator('#boost-panel').waitFor();
    await page.locator('#boost-fold>summary').click();
    assert.ok(!await page.locator('#boost-panel').isVisible());
    await page.evaluate(()=>document.activeElement.blur());
    await page.keyboard.press('d');
    assert.equal(await page.evaluate(()=>document.getElementById('boost-done').getAttribute('aria-pressed')),'false','D leaves a folded spark alone');
    await page.keyboard.press('n');
    await page.waitForFunction(()=>document.activeElement?.id==='boost-note');
    assert.ok(await page.locator('#boost-note').isVisible(),'N opens the fold');

    // Small steps are edited one a line on the roadmap.
    await kind('step');
    await act('open');
    const body = page.locator('#practice-body');
    await body.locator('[data-do="edit-item"][data-key="A4"]').click();
    await body.locator('#practice-item [name="steps"]').fill('First <piece>\nSecond piece');
    await body.locator('#practice-item [type="submit"]').click();
    await body.locator('#practice-item').waitFor({state:'detached'});
    assert.deepEqual(await page.evaluate(async()=>(await fbLoadPracticePlan()).plan.phases[0].tasks[3].steps.map(x=>x.text)),['First <piece>','Second piece']);
    await page.evaluate(()=>switchPage('about'));
    await kind('step');
    for (let i=0; i<4 && await text.innerText()!=='First <piece>'; i++) await act('swap');
    assert.equal(await text.innerText(),'First <piece>');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'nothing runs off the side');
    await page.evaluate(()=>{window._firebaseUid=null;Practice.reset();});
    assert.equal(await step.innerText(),'','signing out clears it');
    assert.deepEqual(errors,[]);
  } finally { await context.close(); }
});
