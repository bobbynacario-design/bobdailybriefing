import {fetchRetry} from '../lib/http.js';

// The scoped credential authorizes only daily bars for the research universe.
// Never forward either credential to the other service or follow a redirect.
export async function marketBars(symbols,start,token,env=process.env,request=fetchRetry){
  let response;
  if(env.RADAR_BARS_TOKEN){
    response=await request('https://folio-desk.bobbynacario.workers.dev/radar-bars',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json','User-Agent':'FolioRadar/1.0',Authorization:'Bearer '+env.RADAR_BARS_TOKEN},
      body:JSON.stringify({symbols,start,token})
    },'Radar daily bars');
  }else{
    const key=env.APCA_API_KEY_ID||env.ALPACA_KEY_ID,secret=env.APCA_API_SECRET_KEY||env.ALPACA_SECRET_KEY;
    if(!key||!secret)throw Error('Configure RADAR_BARS_TOKEN for daily equity data.');
    const params=new URLSearchParams({symbols:symbols.join(','),start,timeframe:'1Day',adjustment:'split',feed:'iex',limit:10000});
    if(token)params.set('page_token',token);
    response=await request('https://data.alpaca.markets/v2/stocks/bars?'+params,{
      redirect:'error',headers:{'APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':secret}
    },'Alpaca');
  }
  if(!response.ok)throw Error('Daily market bars unavailable (HTTP '+response.status+').');
  const page=await response.json();
  if(!page?.bars||Object.keys(page.bars).some(s=>!symbols.includes(s)||!Array.isArray(page.bars[s]))||
     (page.next_page_token&&page.next_page_token===token))throw Error('Invalid daily bars response.');
  return page;
}
