import {readFileSync,existsSync,writeFileSync} from 'node:fs';
import {initializeApp,cert,applicationDefault} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {AREAS,CAP,crawl,dedupe,benchmarks,trackHistory,savedIds,toCheck,checkListing,watchShortlist,watchSummary} from './rentals.js';
import {recordRunHealth} from '../lib/feed-health.js';
const dry=process.argv.includes('--dry-run'),started=Date.now(),checkedAt=new Date().toISOString();
// --watch-only: follow the shortlists against the saved feed, without a crawl.
const watchOnly=process.argv.includes('--watch-only');
const out=(process.argv.find(a=>a.startsWith('--out=')) || '').slice(6);
let db;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
// Every account's shortlist, followed into rentals-watch-<uid> (rentals.js).
async function watchShortlists(feed,history){
  const C=db.collection('briefings-bob'),rows=[];
  const prefs=(await C.where('kind','==','rentals-prefs').get()).docs.filter(d=>{const v=d.data();return v.uid && d.id==='rentals-prefs-'+v.uid;});
  for(const d of prefs){
    const uid=d.data().uid,saved=savedIds(d.data()),ref=C.doc('rentals-watch-'+uid);
    const prior=await ref.get().then(s=>s.exists?s.data().items || {}:{});
    const checks={};
    for(const id of toCheck(saved,feed.items,prior)){checks[id]=await checkListing(prior[id].url,id,prior[id].source);await sleep(700);}
    const items=watchShortlist({saved,items:feed.items,history,prior,checks,checkedAt});
    if(!dry)await ref.set(JSON.parse(JSON.stringify({uid,kind:'rentals-watch',updatedAt:checkedAt,items})));
    rows.push({checked:Object.keys(checks).length,summary:watchSummary(items),states:Object.values(items).map(x=>x.state)});
  }
  return rows;
}
async function main(){
  let prior=null,priorHistory=null;
  if(!dry || watchOnly){
    const key=new URL('../radar/serviceAccountKey.json',import.meta.url);
    initializeApp({projectId:'pokerhq-a67e4',credential:existsSync(key)?cert(JSON.parse(readFileSync(key,'utf8'))):applicationDefault()});db=getFirestore();
    const [latest,history]=await Promise.all(['rentals-latest','rentals-history'].map(d=>db.collection('briefings-bob').doc(d).get()));
    prior=latest.exists?latest.data():null;priorHistory=history.exists?history.data():null;
  }
  if(watchOnly){
    if(!prior)throw Error('No rentals feed saved yet; nothing to watch against.');
    console.log(JSON.stringify({watch:await watchShortlists(prior,priorHistory),dryRun:dry}));
    return;
  }
  const run=await crawl({checkedAt,prior,detailCap:dry?Number(process.env.RENTALS_DETAILS || 10):120,log:r=>console.error(r.site,r.loc,r.status,r.count)});
  const unique=dedupe(run.items),tracked=trackHistory(unique,priorHistory,checkedAt);
  const items=tracked.items.sort((a,b)=>a.price-b.price);
  const feed={kind:'rentals-feed',generatedAt:checkedAt,cap:CAP,areas:AREAS.map(({id,name})=>({id,name})),items,benchmarks:benchmarks(items),
    sources:run.sources,trackingSince:tracked.history.since,details:{read:run.detailRead,carried:run.detailCarried,failed:run.detailFailed},modelCalls:0,
    coverage:'Studio and 1-bedroom condos for rent up to ₱'+CAP.toLocaleString('en-PH')+' a month in Cubao, Ortigas, Makati CBD, BGC, the NAIA area (Newport/Villamor and Tambo), the Clark area (Clark Freeport and Anunas/Friendship), and Entertainment City (Aseana/Baclaran, Tambo and MOA/Bay Area). DotProperty and Hoppler where available; Clark uses DotProperty. Areas are search neighbourhoods, not verified distances or travel times. Not every listing site: Lamudi, Rentpad, MyProperty and OnePropertee refuse automated reads.'};
  // Firestore refuses undefined values; a JSON round trip drops them.
  const doc=JSON.parse(JSON.stringify(feed)),bytes=Buffer.byteLength(JSON.stringify(doc));
  console.log(JSON.stringify({items:items.length,raw:run.items.length,details:feed.details,bytes,sources:run.sources.map(s=>s.site+' '+s.loc+' '+s.status+' '+s.count),benchmarks:feed.benchmarks,modelCalls:0}));
  if(out)writeFileSync(out,JSON.stringify(doc,null,1));
  if(dry)return;
  if(run.sources.every(s=>s.status==='unavailable'))throw Error('All rental sources unavailable; previous feed preserved.');
  if(bytes>850000)throw Error('Rentals feed exceeds size budget; previous feed preserved.');
  const batch=db.batch();batch.set(db.collection('briefings-bob').doc('rentals-latest'),doc);batch.set(db.collection('briefings-bob').doc('rentals-history'),tracked.history);await batch.commit();
  // The feed is saved first; a shortlist that cannot be followed today does not undo it.
  let watched='';
  try{const rows=await watchShortlists(doc,tracked.history);watched=rows.map(r=>r.summary).join('; ');console.log(JSON.stringify({watch:rows}));}
  catch(e){watched='shortlist not followed today ('+e.message+')';console.error(e.message);}
  const down=run.sources.filter(s=>s.status==='unavailable').length;
  await recordRunHealth(db,'rentals',{status:'ok',durationMs:Date.now()-started,asOf:checkedAt.slice(0,10),message:items.length+' condos for rent read'+(down?', '+down+' of '+run.sources.length+' pages unavailable':'')+(watched?'; '+watched:'')+'; no AI calls.'});
}
main().catch(async e=>{console.error(e.message);if(db && !watchOnly)await recordRunHealth(db,'rentals',{status:'failed',durationMs:Date.now()-started,message:e.message});process.exitCode=1;});
