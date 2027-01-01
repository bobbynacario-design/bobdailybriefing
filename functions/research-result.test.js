"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {extractResponseText, researchResult} = require("./research-result");

test("new editions validate ownership before billing and commit the link with the new document", async () => {
  const source = require("node:fs").readFileSync(require.resolve("./index.js"),"utf8");
  const start = source.indexOf("exports.generateDeepResearchReport =");
  const end = source.indexOf("async function retrieveOpenAIResponse",start);
  assert.ok(start>0 && end>start);
  const writes = [], calls = [];
  let commits = 0;
  const db = {
    collection:collection=>({doc:(id="new")=>({collection,id,get:async()=>({
      exists:collection==="reports", data:()=>({uid:id==="old" ? "owner" : "other",md:"private earlier edition",format:"md"})
    })})}),
    batch:()=>({set:(...args)=>writes.push(args),commit:async()=>{commits++;}}),
    runTransaction:fn=>fn({get:async()=>({exists:false}),set:()=>{}})
  };
  const sandbox = {exports:{},onCall:(_,handler)=>handler,protectGeneration:(_,handler)=>handler,
    Library:require("./ask-library"),getFirestore:()=>db,OPENAI_API_KEY:{value:()=>"fixture"},
    DEEP_MODEL_DEFAULT:"default",DEEP_MODEL_PREMIUM:"premium",REPORTS_META:"meta",REPORTS_COLL:"reports",
    BRIEFINGS_COLL:"briefings",DEEP_RESEARCH_CAP:20,loadProfile:async()=>null,buildDeepResearchPrompt:topic=>topic,
    AbortSignal,fetch:async(_,options)=>{
      calls.push(options.body);
      return {ok:true,text:async()=>'{"id":"fixture-job"}'};
    }};
  require("node:vm").runInNewContext(source.slice(start,end),sandbox);
  const run=previousId=>sandbox.exports.generateDeepResearchReport({auth:{uid:"owner"},data:{topic:"Check current port costs",previousId}});
  await assert.rejects(run("foreign"),{code:"failed-precondition"});
  assert.equal(calls.length,0);
  assert.equal(writes.length,0);
  const result=await run("old");
  assert.equal(result.previousId,"old");
  assert.equal(result.docId,"new");
  assert.doesNotMatch(calls[0],/private earlier edition/);
  assert.equal(commits,1);
  assert.equal(writes[0][0].id,"new");
  assert.equal(writes[1][0].id,"library-reviews-owner");
  assert.equal(writes[1][1].items.new.previousId,"old");
  assert.equal(writes[1][2].merge,true);
  writes.length=0;
  await run(undefined);
  assert.equal(writes.length,1);
});

test("extracts output text from response items", () => {
  assert.equal(extractResponseText({output: [
    {content: [{type: "output_text", text: "hello "}]},
    {content: [{type: "text", text: "world"}]},
  ]}), "hello world");
});

test("maps a completed response to a ready report", () => {
  assert.deepEqual(researchResult({status: "completed", output_text: "# Report"}, 123), {
    terminal: true,
    update: {md: "# Report", status: "ready", completedAt: 123},
  });
});

test("maps terminal provider failures to a safe report error", () => {
  assert.deepEqual(researchResult({status: "failed", error: {message: "provider failed"}}, 456), {
    terminal: true,
    update: {status: "error", error: "provider failed", completedAt: 456},
  });
});

test("leaves queued work pending", () => {
  assert.deepEqual(researchResult({status: "in_progress"}, 789), {terminal: false, update: null});
});

test("keeps source titles and Markdown positions across split outputs, drops unsafe and duplicate links", () => {
  const heading = "## Costs\n\n";
  const text = "Port charges rose. [1]";
  const link = {type:"url_citation", url:"https://example.org/record", title:"Record", start_index:19, end_index:22};
  const result = researchResult({status:"completed",output:[
    {content:[{type:"output_text",text:heading}]},
    {content:[{type:"output_text",text,annotations:[link, link, {...link,url:"file:///untrusted"},
      {...link,type:"file_citation"},{...link,url:"https://example.org/other",end_index:900}]}]}
  ]},123);
  assert.equal(result.update.citations.length,2);
  const [first,second] = result.update.citations;
  assert.equal(first.context,"Port charges rose.");
  assert.equal(first.title,"Record");
  assert.equal(result.update.md.slice(first.start,first.end),"[1]");
  assert.equal(second.start,undefined);
});

test("stores parsed report fields on completion without changing the original Markdown", () => {
  const md = "---\r\ntitle: \"Port closures\"\r\ndate: 29 Dec 2026\r\ndek: Claims update.\r\ntags:\r\n  - Claims\r\n  - Leyte\r\n  - Claims\r\n---\r\n## Findings";
  assert.deepEqual(researchResult({status:"completed", output_text:md}, 123).update, {
    md, status:"ready", completedAt:123, title:"Port closures", dateLabel:"29 Dec 2026",
    dek:"Claims update.", tags:["Claims","Leyte"]
  });
});
