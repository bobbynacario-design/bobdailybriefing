import {test} from 'node:test';
import assert from 'node:assert/strict';
import {marketBars} from './market-bars.js';
test('scoped credential is isolated and preserves pagination',async()=>{
  const input={RADAR_BARS_TOKEN:'scoped',APCA_API_KEY_ID:'do-not-send',APCA_API_SECRET_KEY:'secret'};
  const page=await marketBars(['SPY'],'start','next',input,async(url,opts)=>{
    assert.equal(url,'https://folio-desk.bobbynacario.workers.dev/radar-bars');
    assert.equal(opts.redirect,'error');assert.equal(opts.headers.Authorization,'Bearer scoped');
    assert.equal(JSON.parse(opts.body).token,'next');
    assert.doesNotMatch(JSON.stringify(opts),/do-not-send|secret/);
    return Response.json({bars:{SPY:[{c:10}]},next_page_token:'last'});
  });
  assert.equal(page.next_page_token,'last');
  await assert.rejects(marketBars(['SPY'],'start',null,input,async()=>new Response('private',{status:401})),/HTTP 401/);
});
