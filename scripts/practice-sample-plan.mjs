// A made-up plan for the Practice tests and the local preview. The real plan is
// a private account document (briefings-bob/practice-plan-<uid>): this
// repository is public, so never paste any of its text here.
const actions = (id, n, must) => Array.from({length:n},(_,i) => ({id:id+(i+1),text:'Sample action '+id+(i+1),priority:i<must?'Must':'Should'}));
const checks = (id, n) => Array.from({length:n},(_,i) => ({id:id+(i+1),text:'Sample check '+id+(i+1)}));
const phase = (id, title, n, must) => ({id,label:'Phase '+id,title,timeframe:'Month '+id,context:'What the '+title+' phase is for.',
  gate:{label:'Gate '+id,criteria:checks('g'+id,2)},tasks:actions(id,n,must)});

export const samplePlan = {
  phases:[phase('A','Groundwork',4,2),phase('B','Outreach',3,1),phase('C','Delivery',3,2)],
  track:{title:'Second track',opensAfter:'B',phases:[
    {id:'t1',title:'Study',timeframe:'Month 1',context:'Read first.',tasks:[{id:'t1a',text:'Sample step one'},{id:'t1b',text:'Sample step two'}]},
    {id:'t2',title:'Use',timeframe:'Month 2',context:'Then try it.',tasks:[{id:'t2a',text:'Sample step three'}]}]},
  milestones:[{id:'m1',text:'Sample milestone one'},{id:'m2',text:'Sample milestone two'}],
  pricingServices:[{title:'Sample service',desc:'What it covers.',tiers:[{tier:'Small',scope:'One source',php:'₱1',usd:'USD 1',note:'Sample.'}]}],
  clients:[{name:'Sample client type',why:'A reason.',credential:'Sample'}],
  trainingResources:[{category:'Sample courses',items:[{name:'A course',org:'A school',url:'https://example.com',note:'Sample.'}]}],
  risks:[{label:'Sample risk',note:'What to watch.'}],
  mindsetPillars:[{title:'Sample habit',subtitle:'Why it helps',practices:['Do it once.']}],
  aiWorkflows:[{title:'Sample workflow',subtitle:'When to use it',usecases:[{label:'Sample prompt',when:'Before a task',prompt:'Check this.'}]}],
  decisionQuestions:['Sample decision question?','Second decision question?'],
  reflectionQuestions:['Sample reflection question?']
};
