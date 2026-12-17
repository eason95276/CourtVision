const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let now=Date.parse('2026-10-21T15:59:00Z');
let tick=10;
class ClockDate extends Date {constructor(...args){super(...(args.length?args:[now]));}static now(){return now;}}
const game=(id,tip,selected=false)=>({id,tipoff:tip,status:'scheduled',source:{},missing:[],report_selected:selected,home:{id:1},away:{id:2}});
const published={game:game('published','2026-10-21T01:30:00Z'),prediction:{version_id:'v1',version:{version_id:'v1',payload_sha256:'frozen',game_identity:{scheduled_tipoff:'2026-10-21T01:30:00Z'}}},public_sha256:'public-hash'};
const original=JSON.stringify(published);
const index={published_at:'now',games:[{game_id:'published',file:'games/published.json',public_sha256:'public-hash',home_record:published}]};
const schedule={complete:true,coverage_dates:['2026-10-21','2026-10-22','2026-10-23'],games:[published.game,
  game('selected','2026-10-21T23:00:00Z',true),game('unselected','2026-10-22T01:00:00Z'),game('next-day','2026-10-22T23:00:00Z')]};
let failDetail = true;
const fakeFetch=async input=>{
  const path=new URL(input).pathname;
  if (path.endsWith('/games/published.json') && failDetail) {
    failDetail=false;
    return new Response('unavailable',{status:503});
  }
  return new Response(JSON.stringify(path.endsWith('index.json')?index:path.endsWith('schedule.json')?schedule:published));
};
const context=vm.createContext({URL,Intl,Date:ClockDate,Map,Set,Response,console,performance:{now:()=>tick},
  document:{currentScript:{src:'https://example.test/static-data.js'}},window:{fetch:fakeFetch}});
vm.runInContext(fs.readFileSync(process.argv[2],'utf8'),context);
const call=async path=>(await context.window.fetch('https://example.test'+path)).json();
(async()=>{
  let result=await call('/api/schedule-window');
  assert.equal(result.schedule_window.today,'2026-10-21');assert.equal(result.schedule_window.tomorrow,'2026-10-22');
  assert.equal(result.schedule_window.tomorrow_count,2);
  let detail=await call('/api/game?game_id=unselected');assert.equal(detail.status,'success');assert.equal(detail.prediction.version,null);assert.equal(detail.prediction.status,'unavailable');assert.equal(detail.game.technical.source_label,'尚无正式报告');assert.equal(detail.game.previous_season_team_stats.status,'unavailable');
  const appCode=fs.readFileSync(process.argv[3],'utf8');
  const scoreCode=appCode.slice(appCode.indexOf('function hasVisibleScore('),appCode.indexOf('function scoreText('));
  const scoreContext=vm.createContext({Number});
  vm.runInContext(scoreCode,scoreContext);
  assert.equal(scoreContext.hasVisibleScore({status:'in_progress',home:{score:88},away:{score:91}}),false);
  assert.equal(scoreContext.hasVisibleScore({status:'final',home:{score:102},away:{score:99}}),true);
  const technicalCode=appCode.slice(appCode.indexOf('function renderTechnical('),appCode.indexOf('function renderPredictionDisplay('));
  let renderedRows=0;
  const technicalContext=vm.createContext({
    state:{currentAnalyses:new Map(),predictionStates:new Map()},
    byId:()=>({replaceChildren(){},append(){renderedRows++;}}),
    document:{createElement:()=>({append(){}})},text:()=>({}),formatCutoffForDisplay:()=> '未记录'});
  vm.runInContext(technicalCode,technicalContext);
  technicalContext.renderTechnical(detail.game);
  assert.ok(renderedRows>=6,'facts-only detail must finish rendering without a Prediction Version');
  detail=await call('/api/game?game_id=selected');assert.equal(detail.prediction.status,'pending');assert.equal(detail.prediction.version,null);
  await assert.rejects(call('/api/game?game_id=published'));
  detail=await call('/api/game?game_id=published');assert.equal(detail.prediction.version.payload_sha256,'frozen');
  const revision=result.public_revision;
  now=Date.parse('2026-10-21T16:01:00Z');result=await call('/api/schedule-window');
  assert.equal(result.schedule_window.today,'2026-10-22');assert.equal(result.schedule_window.tomorrow,'2026-10-23');
  assert.equal(result.schedule_window.today_count,2);assert.equal(result.schedule_window.tomorrow_count,1);
  assert.notEqual(result.public_revision,revision);
  schedule.generated_at='2026-10-21T16:02:00Z';
  tick+=31000;
  assert.notEqual((await call('/api/schedule-window')).public_revision,result.public_revision);
  assert.equal((await context.window.fetch('https://example.test/api/generate',{method:'POST'})).status,405);
  assert.equal(JSON.stringify(published),original);
  schedule.games[0]={...published.game,tipoff:'2026-10-22T01:30:00Z'};
  tick+=31000;
  detail=await call('/api/game?game_id=published');assert.equal(detail.prediction.status,'schedule_changed');assert.equal(detail.prediction.version,null);
  const finalGame={...game('corrected','2026-10-21T01:50:00Z'),status:'final',
    home:{id:1,score:100},away:{id:2,score:109},postgame:{version_id:'recap'}};
  index.games.push({game_id:'corrected',home_record:{game:finalGame,prediction:{status:'schedule_changed'}},
    linescore:{version:'recap'},outcome:{correct:true}});
  tick+=31000;
  const archive=(await call('/api/schedule-window')).edition.corrected;
  assert.equal(archive.line.version,'recap');
  assert.equal(archive.outcome,undefined);
  schedule.games.push({...finalGame, tipoff:'2026-10-21T02:00:00Z'});
  tick+=31000;
  assert.equal((await call('/api/schedule-window')).edition.corrected.line,undefined);
  const id='espn:1234', originalStart='2026-10-21T01:30:00Z', start='2026-10-21T01:47:00Z';
  const archived={...finalGame,id,tipoff:originalStart,archive_entry:{
    kind:'pregame_draft',version_id:'draft',provider_event_id:'1234',
    observed_tipoff:start,first_play:'2026-10-21T01:47:38Z'}};
  const v={stage:'EARLY_PREVIEW',version_id:'draft',game_identity:{scheduled_tipoff:originalStart}};
  index.games.push({game_id:id,home_record:{game:archived,prediction:{version_id:'draft',version:v}}});
  const finalFact={...finalGame,id,tipoff:start};
  schedule.games.push(finalFact);
  async function mergedFact(fact) {
    schedule.games[schedule.games.length-1]=fact;
    tick+=31000;
    return (await call('/api/current-analyses')).predictions[id];
  }
  assert.equal((await mergedFact(finalFact)).version_id,'draft');
  for (const override of [{status:'scheduled'}, {home:{id:3,score:100}},
    {away:{id:2,score:111}}, {tipoff:'2026-10-21T01:48:00Z'}]) {
    assert.equal((await mergedFact({...finalFact,...override})).status,'schedule_changed');
  }
  assert.equal(archived.tipoff,originalStart);
  console.log('Public schedule: Beijing rollover, all fixtures, selected-only pending, immutable reports and no writes passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
