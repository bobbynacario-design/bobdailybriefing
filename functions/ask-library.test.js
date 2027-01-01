"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const Library = require("./ask-library");
const Questions = require("./report-questions");

test("library scope rejects broad, ambiguous or mixed requests",()=>{
  for (const reportIds of [[],null,["one","one"],["a/b"],["."],[123],["1","2","3","4","5","6"]]) {
    assert.throws(()=>Library.selection({reportIds}),{code:"invalid-argument"});
  }
  assert.throws(()=>Library.selection({reportIds:["r"],web:true}));
  assert.throws(()=>Library.selection({reportIds:["r"],thread:[{q:"another question"}]}));
});

test("deleted, foreign, empty and pending reports stop before any provider call",async()=>{
  let calls=0;
  for (const record of [null,{uid:"other",md:"private"},{uid:"owner",status:"generating"},{uid:"owner",html:"<script>text</script>"}]) {
    await assert.rejects(Library.answer({data:{reportIds:["id"],question:"What happened?"},uid:"owner",
      read:async()=>record,fetchImpl:async()=>{calls++;}}),{code:"failed-precondition"});
  }
  assert.equal(calls,0);
});

test("library questions include only chosen material, balance long documents, verify quotes and record billing",async()=>{
  const records={
    first:{uid:"u",title:"Previous",format:"md",md:"## Rates\n\n"+"Background text. ".repeat(2800)+"Port costs reached 80 units."},
    second:{uid:"u",title:"Latest",format:"html",html:"<h2>Rates</h2><script>hidden words</script><p>Port costs reached 90 units.</p>"},
    third:{uid:"u",title:"Not selected",html:"private account details"}
  };
  const reads=[],billing=[];
  const result=await Library.answer({data:{reportIds:["first","second"],question:"How did port costs change?",excerpts:["untrusted client content"]},uid:"u",
    read:async id=>{reads.push(id);return records[id];},onUsage:async (model,u)=>billing.push(u.inputTokens),
    fetchImpl:async (url,options)=>{
      const request=JSON.parse(options.body);
      assert.equal(request.tools,undefined);
      const {excerpts}=JSON.parse(request.messages[0].content);
      assert.doesNotMatch(options.body,/hidden words|private account details|untrusted client content/);
      const old=excerpts.find(r=>r.text.includes("80 units")), current=excerpts.find(r=>r.text.includes("90 units"));
      assert.ok(old && current && excerpts.length<=8);
      const findings=[{text:"Port costs rose from 80 to 90 units.",citations:[
        {ref:old.ref,quote:"Port costs reached 80 units."},{ref:current.ref,quote:"Port costs reached 90 units."}]},
      {text:"Wrong citation",citations:[{ref:"S99",quote:"Port costs reached 90 units."}]},
      {text:"Wrong quote",citations:[{ref:old.ref,quote:"A made up passage."}]}];
      return {ok:true,json:async()=>({usage:{input_tokens:250},content:[{type:"text",text:JSON.stringify({findings})}]})};
    }});
  assert.deepEqual(reads,["first","second"]);
  assert.deepEqual(billing,[250]);
  assert.match(result.answer,/80 to 90 units\. \[S1\] \[S2\]/);
  assert.doesNotMatch(result.answer,/Wrong/);
  assert.deepEqual(result.sources.map(s=>s.appRef),reads);
  assert.equal(result.sources[1].sectionId,"rates-1");
  assert.equal(result.sources[1].excerpt,"Port costs reached 90 units.");
  assert.equal(result.unverified.length,0);
  assert.match(result.not_found,/omitted/);
});

test("the bundled document maps to reader headings and needs no private reads",async()=>{
  const [report]=await Library.loadReports("u",["mindanao-eq-2026"],()=>{throw Error("unexpected DB read");});
  const rows=Questions.preview([report],"Rapid evidence collection",Library.readPassages);
  assert.equal(rows[0].sectionId,"rapid-evidence-collection-protocol-1");
  assert.match(rows[0].text,/48 hours/);
});

test("missing evidence does not create a source and unsupported figures are marked",()=>{
  const reports=[{id:"r",title:"One"}],rows=[{ref:"S1",title:"One",appRef:"r",sectionId:"rates-1",date:"",text:"Port rates increased."}];
  const none=Library.finish({findings:[{text:"No references",citations:[]}]},rows,reports);
  assert.equal(none.sources.length,0);
  assert.match(none.answer,/couldn't find/);
  const answer=Library.finish({findings:[{text:"The rate was 75%.",citations:[{ref:"S1",quote:rows[0].text}]}]},rows,reports);
  assert.ok(answer.unverified.some(s=>s.includes("75")));
});

test("review metadata is bounded, calendar dates are real and linked editions cannot loop",()=>{
  assert.equal(Questions.review({due:"2026-02-30",status:"bad"}).due,"");
  const v=Questions.review({status:"revised",favourite:true,due:"2027-01-01",conclusion:"x".repeat(900)});
  assert.equal(v.conclusion.length,800);
  assert.equal(v.status,"revised");
  assert.equal(v.due,"2027-01-01");
  assert.ok(Questions.linksBack({b:{previousId:"a"}},"a","b"));
  assert.equal(Questions.linksBack({b:{previousId:"c"}},"a","b"),false);
});
