import {readFileSync,existsSync,appendFileSync} from 'node:fs';
import {initializeApp,cert,applicationDefault} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {SOURCES} from './clothing.js';
import {collectClothingSources} from './clothing-collector.js';
import {buildClothingFeed,CLOTHING_SOURCE_IDS} from './clothing-feed.js';
import {recordRunHealth} from '../lib/feed-health.js';
import {recordUsage} from '../lib/llm-usage.js';
import {clothingRefreshDecision} from './clothing-refresh-policy.js';
import {TAG_MODEL,TAG_FEATURE,cleanTagStore,pruneTagStore,tagNewItems,attachTags,tagClient} from './clothing-tags.js';
import {watchSaved,savedSummary} from './clothing-saved.js';
import {nikeSizes} from './clothing-browser.js';
import {loadShopping,STYLIST_MODEL,STYLIST_FEATURE,runStylist,phtDay} from './clothing-stylist.js';
const dry=process.argv.includes('--dry-run'),checkOnly=process.argv.includes('--check-only'),ifNeeded=process.argv.includes('--if-needed'),tagsOnly=process.argv.includes('--tags-only'),force=process.argv.includes('--force') || process.env.CLOTHING_FORCE==='1',started=Date.now(),checkedAt=new Date().toISOString();
let db;
const doc=id=>db.collection('briefings-bob').doc(id);
// The photo check: tag new deals, attach every known tag to the feed. It never
// throws; without a key or on an API error the earlier tags still attach.
async function photoTags(feed){
  const snap=await doc('shopping-tags').get(),ids=feed.items.map(i=>i.id);
  let store=pruneTagStore(cleanTagStore(snap.exists?snap.data():null),ids,Date.now()),result=null;
  const client=tagClient();
  if(client){({store,result}=await tagNewItems(feed,store,{client}));store=pruneTagStore(store,ids,Date.now());}
  if(result?.calls)await recordUsage(db,TAG_FEATURE,TAG_MODEL,result.usage,new Date(Date.now()+8*3600000).toISOString().slice(0,10),result.calls);
  const tagged=feed.items.filter(i=>store.tags[i.id]).length;
  const note=!client?'photo check skipped (no ANTHROPIC_API_KEY); ':result.error?'photo check stopped: '+result.error+'; ':'';
  const summary=note+(result?.tagged?'photo check tagged '+result.tagged+' new deals ('+result.calls+' Haiku calls); ':'')+tagged+' of '+feed.items.length+' deals photo-tagged'+(result?.pending?', '+result.pending+' waiting':'');
  console.log(JSON.stringify({photoTags:{tagged:result?.tagged || 0,failed:result?.failed || 0,calls:result?.calls || 0,usage:result?.usage || null,error:result?.error || '',withTag:tagged,pending:result?.pending ?? null}}));
  return {feed:{...attachTags(feed,store),modelCalls:result?.calls || 0,photoTags:{model:TAG_MODEL,tagged,of:feed.items.length,checkedAt}},store:{kind:'shopping-tags',model:TAG_MODEL,updatedAt:checkedAt,...store},summary};
}
// The stylist pick for the owner's Clothing profile. The tab is owner-only, so
// there is one profile; CLOTHING_STYLIST_UID names it if that ever changes. It
// never throws, and an API error keeps the earlier picks.
async function stylist(feed,{force=false}={}){
  try{
    const docs=(await db.collection('briefings-bob').where('kind','==','shopping-prefs').get()).docs.filter(d=>d.data().uid && d.id==='shopping-prefs-'+d.data().uid);
    const want=process.env.CLOTHING_STYLIST_UID,mine=want?docs.filter(d=>d.data().uid===want):docs;
    if(mine.length!==1)return 'stylist skipped ('+docs.length+' Clothing profiles'+(want?', none is CLOTHING_STYLIST_UID':'; set CLOTHING_STYLIST_UID')+')';
    const prefs=mine[0].data(),uid=prefs.uid,[prev,trips]=await Promise.all([doc('shopping-stylist-'+uid).get(),doc('hotel-trips-'+uid).get()]);
    const r=await runStylist({feed,prefs,uid,trips:trips.exists?trips.data().trips:[],previous:prev.exists?prev.data():null,client:tagClient(),force});
    if(r.calls)await recordUsage(db,STYLIST_FEATURE,STYLIST_MODEL,r.usage,phtDay(Date.now()),r.calls);
    if(r.doc)await doc('shopping-stylist-'+uid).set(JSON.parse(JSON.stringify(r.doc)));
    console.log(JSON.stringify({stylist:{summary:r.summary,picks:r.doc?.picks?.length ?? null,considered:r.doc?.considered ?? null,usage:r.usage || null,error:r.error || ''}}));
    return r.summary;
  }catch(e){return 'stylist failed: '+String(e.message || e).slice(0,160);}
}
// Every saved deal's price, wherever it is now (clothing-saved.js). A failure
// never stops the scan; the app shows the last check with its own date.
async function savedWatch(feed){
  try{
    const {C}=loadShopping(),notes=[],docs=(await db.collection('briefings-bob').where('kind','==','shopping-prefs').get()).docs.filter(d=>d.data().uid && d.id==='shopping-prefs-'+d.data().uid);
    for(const d of docs){
      const uid=d.data().uid,prefs=C.cleanPrefs(d.data()),saved=prefs.savedDeals,ref=doc('shopping-saved-'+uid),was=await ref.get();
      if(!saved.length && !was.exists)continue;
      const items=await watchSaved({saved,items:feed.items,prior:was.exists?was.data().items:{},checkedAt,priceOf:(s,now)=>C.forSize({...s,...now},prefs).price,sizeOf:(s,now)=>C.savedSize(s,now,prefs),sizes:process.env.CLOTHING_BROWSER==='1'?nikeSizes:null});
      await ref.set(JSON.parse(JSON.stringify({uid,kind:'shopping-saved',updatedAt:checkedAt,items})));notes.push(savedSummary(items,phtDay(Date.parse(checkedAt))));
    }
    console.log(JSON.stringify({saved:notes}));
    return notes.join('; ') || 'no saved items to price';
  }catch(e){return 'saved prices failed: '+String(e.message || e).slice(0,160);}
}
async function main(){
  if(dry && (checkOnly || ifNeeded || tagsOnly))throw Error('Use --dry-run separately from freshness checks and --tags-only.');
  let previous=null,prior=null,decision={needed:true,mode:'full',sourceIds:CLOTHING_SOURCE_IDS,reason:'Full collection requested.'};
  if(!dry){
    const key=new URL('../radar/serviceAccountKey.json',import.meta.url);
    initializeApp({projectId:'pokerhq-a67e4',credential:existsSync(key)?cert(JSON.parse(readFileSync(key,'utf8'))):applicationDefault()});db=getFirestore();
    const [feed,health]=await Promise.all(['shopping-latest','feed-health'].map(id=>doc(id).get()));previous=feed.exists?feed.data():null;
    // Tag the saved feed without collecting again: the first backfill, or a
    // retry after a failed photo check. Prices and observation times stay.
    if(tagsOnly){
      if(!previous?.items?.length)throw Error('No saved clothing feed to tag.');
      const tagged=await photoTags(previous),bytes=Buffer.byteLength(JSON.stringify(tagged.feed));
      if(bytes>850000)throw Error('Clothing feed exceeds size budget; previous feed preserved.');
      const batch=db.batch();batch.set(doc('shopping-latest'),tagged.feed);batch.set(doc('shopping-tags'),tagged.store);await batch.commit();
      const styled=await stylist(tagged.feed,{force:true});
      console.log(JSON.stringify({mode:'tags-only',bytes,summary:tagged.summary+'; '+styled}));return;
    }
    if(checkOnly || ifNeeded)decision=clothingRefreshDecision(previous,health.exists?health.data().feeds?.shopping:null,{force,expectedIds:CLOTHING_SOURCE_IDS});
    const browserNeeded=decision.needed && SOURCES.some(s=>decision.sourceIds.includes(s.id) && (s.browser || s.id==='nike'));
    console.log(JSON.stringify({refreshNeeded:decision.needed,mode:decision.mode,sourceIds:decision.sourceIds,browserNeeded,reason:decision.reason}));
    if(checkOnly){if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,'refresh_needed='+decision.needed+'\nbrowser_needed='+browserNeeded+'\n');return;}
    if(!decision.needed)return;
    const snap=await doc('shopping-history').get();prior=snap.exists?snap.data().products:null;
  }
  const results=await collectClothingSources(decision.sourceIds,checkedAt,{browser:process.env.CLOTHING_BROWSER==='1'});
  const built=buildClothingFeed(previous,results,prior,checkedAt,{full:decision.mode==='full'});
  console.log(JSON.stringify({mode:decision.mode,attempted:results.map(s=>s.id),items:built.feed.items.length,promos:built.feed.promos.length,campaigns:built.feed.campaigns.length,sources:built.feed.sources.map(s=>({brand:s.brand,status:s.status,count:s.count,lastSuccessAt:s.lastSuccessAt,retainedCount:s.retainedCount})),bytes:Buffer.byteLength(JSON.stringify(built.feed))}));
  if(dry)return;
  const tagged=await photoTags(built.feed).catch(e=>({feed:built.feed,store:null,summary:'photo check failed: '+String(e.message || e).slice(0,160)})),feed=tagged.feed,bytes=Buffer.byteLength(JSON.stringify(feed));
  if(bytes>850000)throw Error('Clothing feed exceeds size budget; previous feed preserved.');
  const batch=db.batch();batch.set(doc('shopping-latest'),feed);batch.set(doc('shopping-history'),{products:built.history,updatedAt:checkedAt});if(tagged.store)batch.set(doc('shopping-tags'),tagged.store);await batch.commit();
  const watched=await savedWatch(feed),styled=await stylist(feed);
  await recordRunHealth(db,'shopping',{status:'ok',durationMs:Date.now()-started,asOf:feed.generatedAt.slice(0,10),message:(decision.mode==='sources'?'Retried '+results.length+' sources; full scan time unchanged. ':'')+feed.items.length+' priced markdowns, '+feed.promos.length+' dated branch offers; '+tagged.summary+'; '+watched+'; '+styled+'.'});
}
main().catch(async e=>{console.error(e.message);if(db && !tagsOnly)await recordRunHealth(db,'shopping',{status:'failed',durationMs:Date.now()-started,message:e.message});process.exitCode=1;});
