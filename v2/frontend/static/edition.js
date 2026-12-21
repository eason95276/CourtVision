/* Public matchday, archive and paired results. All times use the Beijing calendar. */
const editionState = { page: "home", day: 0, search: "", season: "regular_season", stage: "all", mounted: false };
const editionViews = {home:"比赛日", archive:"比赛档案", results:"预测表现"};
const gameURL = g => "#game/" + encodeURIComponent(g.id);
const outcomeOf = g => state.data.edition?.[g.id]?.outcome;
const publishedStage = g => state.currentAnalyses.get(g.id)?.stage;
const stageName = g => ({FINAL_PREGAME:"临场版", EARLY_PREVIEW:"赛前初稿"})[publishedStage(g)] || "已发布";
const gameDate = g => chinaDateKey(g.tipoff).slice(5).replace("-", "/");
const isFavorite = g => [g.home.id, g.away.id].includes(state.favoriteTeamId);
const fixtures = () => state.data.games.filter(g => gameInHomeCollection(g, "published") ||
    (editionState.page !== "home" && g.game_type==="preseason" &&
      (state.currentAnalyses.has(g.id) || g.postgame?.version_id)))
  .sort((a,b) => Date.parse(b.tipoff) - Date.parse(a.tipoff));

function editionMount() {
  editionState.mounted = true;
  document.body.classList.add("court-site");
  mountPressReader();
  const nav = document.createElement("nav");
  nav.id = "court-nav";
  nav.setAttribute("aria-label","栏目");
  for (const [key,label] of Object.entries(editionViews)) {
    const a = text("a",label);
    a.href = "#" + key;
    nav.append(a);
  }
  document.querySelector(".nav-current").remove();
  document.querySelector(".topbar-actions").before(nav);
  byId("court-season").value = editionState.season;
  byId("court-search").oninput = event => {
    editionState.search = event.target.value.trim().toLowerCase();
    renderArchive();
  };
  for (const name of ["season","stage"]) byId("court-"+name).onchange = event => {
    editionState[name] = event.target.value;
    renderArchive();
  };
  byId("court-clear").onclick = () => {
    byId("court-search").value = editionState.search = "";
    byId("court-stage").value = editionState.stage = "all";
    byId("court-season").value = editionState.season = "regular_season";
    renderArchive();
  };
}

function renderEdition() {
  if (!editionState.mounted) editionMount();
  byId("home-view").hidden = true;
  byId("edition").hidden = !!state.activeGame;
  const routeKey = location.hash.slice(1);
  if (routeKey.startsWith("game/")) return;
  const view = Object.hasOwn(editionViews,routeKey) ? routeKey : "home";
  if (view !== editionState.page) {
    state.homeScroll = 0;
    editionState.page = view;
  }
  for (const a of byId("court-nav").children) {
    if (a.hash === "#" + view) a.setAttribute("aria-current","page");
    else a.removeAttribute("aria-current");
  }
  const home = view === "home";
  byId("court-today").hidden = !home;
  byId("court-filters").hidden = home;
  byId("court-reports").hidden = home;
  byId("court-metrics").hidden = view !== "results";
  byId("court-heading").textContent = editionViews[view];
  if (!state.activeGame) document.title = editionViews[view] + " · 第25秒";
  if (home) {
    const day = state.data.schedule_window;
    if (editionState.today && editionState.today !== day.today) editionState.day = 0;
    editionState.today = day.today;
    state.todayDate = day.today;
    state.tomorrowDate = day.tomorrow;
    byId("court-sync").textContent = day.status === "ready" ?
      (state.data.schedule_updated ? "赛程更新于 "+displayDate(state.data.schedule_updated) : "") : "赛程待同步 · 可查阅历史比赛";
    drawSchedule();
  } else renderArchive();
}

function fixtureLink(game, cls) {
  const a = text("a","",cls);
  a.href = gameURL(game);
  a.dataset.gameId = game.id;
  return a;
}

function drawSchedule() {
  const bar = byId("court-days");
  const list = byId("court-list");
  const dates = [state.todayDate, state.tomorrowDate];
  const groups = dates.map(date => state.data.games.filter(g => gameInHomeCollection(g,date))
    .sort((a,b) => compareHomeGames(a,b,date)));
  bar.replaceChildren();
  dates.forEach((date,index) => {
    const btn = text("button","");
    btn.type = "button";
    btn.setAttribute("aria-pressed",String(editionState.day===index));
    btn.setAttribute("aria-controls","court-list");
    const label = displayDate(date+"T12:00:00+08:00",false).replace("日周","日 周");
    btn.append(text("b",index?"明天":"今天"),text("span",label),text("small",groups[index].length+" 场"));
    btn.onclick = () => {
      editionState.day = index;
      drawSchedule();
      bar.children[index].focus({preventScroll:true});
    };
    bar.append(btn);
  });
  const games=groups[editionState.day];
  document.getElementById("matchday-rewind")?.remove();
  const featured=state.data.games.find(g=>reviewedCopy(g)?.history);
  if (featured) {
    const link=fixtureLink(featured,"rewind-teaser");
    link.id="matchday-rewind";
    link.append(text("b","比赛回放"),text("span","黄蜂赢 4.5 分？开赛前，判断变了"),text("small","初稿 → 临场 → 复盘"),text("strong","↗"));
    bar.after(link);
  }
  list.replaceChildren();
  if (!games.length) list.append(text("p",state.data.schedule_window.status === "ready" ?
    "这一天暂无比赛" : "赛程尚未同步，请稍后再试","court-quiet"));
  for (const game of games) list.append(scheduleMatch(game));
}

function scheduleMatch(game) {
  const a = fixtureLink(game,"schedule-match");
  const scored = hasVisibleScore(game);
  const stage = publishedStage(game);
  const status = statusLabel(game);
  const head = text("div","","schedule-meta");
  const clock = text("time",displayClock(game.archive_entry?.observed_tipoff || game.tipoff));
  clock.dateTime = game.archive_entry?.observed_tipoff || game.tipoff;
  const label = game.postgame?.status==="available" ? "赛后复盘" : stage ? stageName(game) : "";
  head.append(clock,text("span",scored?"终场":status,"match-status"));
  if (status==="进行中") a.classList.add("playing");
  if (isFavorite(game)) a.classList.add("favorite-game");
  head.append(text("span",label || (scored ? "比分" : "赛程"),label ? "match-label" : "schedule-only"));
  const arrow=text("span","›","match-arrow");
  arrow.setAttribute("aria-hidden","true");
  head.append(arrow);
  a.append(head);
  for (const side of ["away","home"]) {
    const t=game[side], row=text("div","","match-team");
    row.append(logo(t),text("b",t.name_zh),text("small",t.abbreviation),text("span",side==="away"?"客":"主","match-side"));
    if (scored) {
      if (Number(t.score)>Number(game[side==="home"?"away":"home"].score)) row.classList.add("won");
      row.append(text("strong",scoreText(t.score)));
    }
    a.append(row);
  }
  return a;
}

function scoreNote(game) {
  return hasVisibleScore(game) ? state.data.edition?.[game.id]?.line : null;
}

function quarterName(i) {
  return i < 4 ? ["首节","次节","三节","末节"][i] : "加时"+(i-3);
}

function leadChart(game,line,compact=false) {
  const svg = (tag, attrs) => {
    const el = document.createElementNS("http://www.w3.org/2000/svg",tag);
    for (const [key,value] of Object.entries(attrs)) el.setAttribute(key,value);
    return el;
  };
  const margins = [];
  let diff = 0;
  line.away.forEach((points,i) => {
    diff += points-line.home[i];
    margins.push(diff);
  });
  const describe = (value,i) => quarterName(i)+"结束，"+(value===0 ? "打平" :
    (value>0 ? game.away : game.home).name_zh+"领先"+Math.abs(value)+"分");
  const height = compact?44:160;
  const width = compact?114:350;
  const edge = compact?4:21;
  const mid = height/2;
  const max = Math.max(4,...margins.map(Math.abs));
  const chart = svg("svg",{viewBox:"0 0 "+width+" "+(compact?height:height+18),role:"img","aria-label":margins.map(describe).join("。")});
  chart.classList.add(compact?"mini-flow":"score-flow");
  const chartTitle=svg("title",{});
  chartTitle.textContent=margins.map(describe).join("。");
  chart.append(chartTitle);
  const points = margins.map((value,i)=>({
    x:edge+(width-2*edge)*i/(margins.length-1),y:mid-value/max*(mid-(compact?5:29)),value
  }));
  chart.append(svg("line",{x1:0,x2:width,y1:mid,y2:mid,stroke:"#747578","stroke-dasharray":"3 4"}));
  if (!compact) {
    for(const {x} of points) chart.append(svg("line",{x1:x,x2:x,y1:16,y2:height-16,stroke:"#343638"}));
  }
  chart.append(svg("polyline",{fill:"none",stroke:compact?"#999c9f":"#f0e9d6","stroke-width":compact?1.6:2.5,
    points:points.map(p=>p.x+","+p.y).join(" ")}));
  points.forEach(({x,y,value},i)=>{
    const color=value>0?"#ffc15b":value<0?"#73c6da":"#eeede8";
    const dot=svg("circle",{cx:x,cy:y,r:compact?3:5,fill:color,stroke:"#171819"});
    const title=svg("title",{});title.textContent=describe(value,i);
    dot.append(title);
    chart.append(dot);
    if (!compact) {
      const tag=svg("text",{x,y:y+(value<0?24:-12),fill:color,"text-anchor":"middle","font-size":17,"font-weight":700});
      tag.textContent=value>0?"+"+value:String(value);
      chart.append(tag);
      const period=svg("text",{x,y:height+11,fill:"#aaaead","text-anchor":"middle","font-size":12});
      period.textContent=quarterName(i);
      chart.append(period);
    }
  });
  return chart;
}

function periodPanel(game,line) {
  const panel=text("div","","period-panel");
  panel.append(text("div",game.away.name_zh+"每节结束时的分差","period-heading"),leadChart(game,line));
  const table=document.createElement("table");
  table.setAttribute("aria-label","各节得分");
  const head=table.createTHead().insertRow();
  for (const title of ["球队", ...line.home.map((_,i)=>quarterName(i)), "全场"])
    head.append(text("th",title));
  const body=table.createTBody();
  for (const side of ["away","home"]) {
    const tr=body.insertRow();
    tr.append(text("th",game[side].name_zh));
    for(const points of [...line[side],game[side].score]) tr.append(text("td",String(points)));
  }
  panel.append(table);
  return panel;
}

function metricTile(label,value) {
  const node = text("div","");
  node.append(text("span",label),text("strong",value));
  return node;
}
function renderArchive() {
  const {page,stage,search,season} = editionState;
  let rows = fixtures().filter(g=>(stage==="all" || publishedStage(g)===stage) &&
    (season==="all" || g.game_type===season) &&
    [g.away,g.home].some(t=>[t.name_zh,t.name,t.abbreviation].join(" ").toLowerCase().includes(search)));
  const msg = byId("court-message");
  if (page==="results") {
    const eligible = rows.filter(g=>outcomeOf(g));
    const count = eligible.length;
    const hits = eligible.filter(g=>outcomeOf(g).correct).length;
    const average = key => count ? (eligible.reduce((sum,g)=>sum+outcomeOf(g)[key],0)/count).toFixed(1)+" 分" : "—";
    byId("court-metrics").replaceChildren(
      metricTile("有赛前预测",count+" / "+rows.length),
      metricTile("胜负命中", count ? hits+" / "+count+" · "+Math.round(hits/count*100)+"%" : "—"),
      metricTile("分差平均绝对误差",average("margin_error")),
      metricTile("总分平均绝对误差",average("total_error"))
    );
    const chart = text("div","","court-trend");
    if (count) {
      chart.append(text("p","按时间从早到晚排列，点击查看比赛"));
      const strip = text("div","");
      for (const g of eligible.slice().reverse()) {
        const a = fixtureLink(g,"court-mark");
        const m = outcomeOf(g);
        a.dataset.hit = m.correct;
        a.title = gameDate(g)+" "+g.away.name_zh+" "+g.away.score+" : "+g.home.score+" "+g.home.name_zh+(m.correct?" · 命中":" · 未中");
        a.setAttribute("aria-label",a.title);
        a.textContent = m.correct?"✓":"×";
        strip.append(a);
      }
      chart.append(strip);
      byId("court-metrics").append(chart);
    }
    const excluded=rows.length-eligible.length;
    msg.textContent = "仅统计公开档案中开赛前已发布预测、且有终场比分的比赛。按比赛选取最后有效的赛前版本，初稿与临场不是同一组对照。分差按主队得分减客队得分计算。"+
      (excluded ? " 本次筛选另有 "+excluded+" 场未计入，包括赛后收录的初稿或缺少可用预测的比赛。" : "");
    rows = eligible;
  } else msg.textContent = "共 "+rows.length+" 场 · 按北京时间倒序";
  const grid = byId("court-grid");
  grid.replaceChildren();
  if (!rows.length) grid.append(text("p","没有符合条件的比赛","court-quiet"));
  for (const g of rows) {
    const card = fixtureLink(g,"court-story");
    const outcome = outcomeOf(g);
    const label = page==="results" ? (outcome.correct?"命中":"未中") : (g.postgame?.summary?"复盘":stageName(g));
    const head = text("div","","court-lineup");
    head.append(text("span",gameDate(g)),text("b",label));
    if (g.archive_entry && page==="archive") {
      card.classList.add("archived-draft");
      card.href = gameURL(g)+"/draft";
    }
    card.append(head);
    const pair = text("div","","score-pair");
    card.append(pair);
    for (const side of ["away","home"]) {
      const t=g[side];
      const row = text("div","","court-row");
      row.append(logo(t),text("strong",t.name_zh),text("small",t.abbreviation));
      if (hasVisibleScore(g)) row.append(text("b",String(t.score), Number(t.score)>Number(g[side==="home"?"away":"home"].score)?"won":""));
      pair.append(row);
    }
    const summary = page==="results" ?
      stageName(g)+" · 分差误差 "+outcome.margin_error+" 分 · 总分误差 "+outcome.total_error+" 分" :
      (g.postgame?.summary || savedStory(g)?.statement || "查看比赛详情");
    const note=scoreNote(g);
    card.append(text("p",page==="results"?summary:reviewedCopy(g)?.headline || note?.headline || summary));
    if (note) card.append(leadChart(g,note,true));
    else if(g.archive_entry) card.append(text("span","阅读初稿 ›","archive-read"));
    grid.append(card);
  }
}

function renderScoreComparison(g) {
  renderRelated(g);
  const splits=byId("court-splits");
  renderRewind(g,splits);
  const note=scoreNote(g);
  splits.hidden=!note;
  splits.replaceChildren();
  if(note) splits.append(periodPanel(g,note));
  const panel = byId("court-compare");
  const result = outcomeOf(g);
  const showPost = g.postgame?.status==="available";
  if (g.archive_entry && publishedStage(g)==="EARLY_PREVIEW") {
    byId("ai-analysis").querySelector("strong").textContent="阅读赛前初稿";
    byId("ai-analysis").querySelector("small").textContent="赛后收录 · 未作临场更新";
  }
  const recapButton = byId("cover-recap");
  recapButton.hidden = !showPost || !(note || reviewedCopy(g));
  recapButton.onclick = () => byId("postgame-entry").querySelector("button").click();
  if (!recapButton.hidden) byId("ai-analysis").querySelector("strong").textContent="回看赛前分析";
  panel.hidden = !result && !showPost;
  panel.replaceChildren();
  byId("back-home").href = "#"+editionState.page;
  byId("back-home").lastChild.textContent = "返回"+editionViews[editionState.page];
  if (result) {
    const expected = result.predicted_margin;
    const predicted = expected === 0 ? "持平" : (expected>0?g.home:g.away).name_zh+" 赢 "+Math.abs(expected)+" 分";
    panel.append(metricTile("赛前判断 · "+stageName(g),predicted),
      metricTile("胜负方向",result.correct?"命中":"未中"),
      metricTile("分差误差",result.margin_error+" 分"),
      metricTile("总分误差",result.total_error+" 分"));
    byId("postgame-preview").textContent = [predicted+"（赛前）",
      "实际 "+(Number(g.home.score)>Number(g.away.score)?g.home:g.away).name_zh+" 赢 "+Math.abs(g.home.score-g.away.score)+" 分",
      "总分 "+result.predicted_total+" → "+(Number(g.home.score)+Number(g.away.score)),
      g.postgame?.market_summary].filter(Boolean).join("　·　");
  }
  if (showPost && recapButton.hidden) {
    const read = text("button","阅读赛后复盘","court-open");
    read.onclick = () => byId("postgame-entry").querySelector("button").click();
    panel.append(read);
  }
}

function renderRelated(game) {
  const section = byId("court-related");
  section.replaceChildren();
  const report = state.currentAnalyses.get(game.id);
  section.hidden = Boolean(report);
  document.getElementById("detail-view").classList.toggle("court-facts-only",!report);
  if (report) return;
  const archive = fixtures().filter(g => hasVisibleScore(g) && g.game_type===game.game_type &&
    Date.parse(g.tipoff)<Date.parse(game.tipoff));
  const heading = text("h2","双方过往比赛");
  const caption = text("p","仅列本网站已发布的同类赛事，按北京时间倒序。");
  const columns = text("div","","court-related-grid");
  for (const team of [game.away,game.home]) {
    const group = text("div","");
    group.append(text("h3",team.name_zh));
    const games = archive.filter(g=>g.home.id===team.id || g.away.id===team.id).slice(0,3);
    if (!games.length) group.append(text("small","暂无相关档案"));
    for (const g of games) {
      const link = fixtureLink(g,"court-previous");
      link.append(text("span",gameDate(g)),text("b",g.away.name_zh+" "+g.away.score+" : "+g.home.score+" "+g.home.name_zh),text("span","↗"));
      group.append(link);
    }
    columns.append(group);
  }
  section.append(heading,caption,columns);
}

function reviewedCopy(game) {
  const record=state.data?.edition?.[game?.id]?.reading;
  return record && record.post===game.postgame?.version_id &&
    record.base===state.predictionStates.get(game.id)?.version_id ? record : null;
}

function renderRewind(game,anchor) {
  document.getElementById("match-rewind")?.remove();
  const revision=reviewedCopy(game);
  const panel=text("section","","rewind");
  panel.id="match-rewind";
  if(!revision?.history) {
    if(!state.currentAnalyses.has(game.id)) {
      const featured=state.data.games.find(g=>reviewedCopy(g)?.history);
      if(featured) {
        const link=fixtureLink(featured,"rewind-teaser");
        link.append(text("b","完整案例"),text("span","回看开拓者对黄蜂的两次赛前判断"),text("strong","↗"));
        panel.append(link);
        anchor.before(panel);
      }
    }
    return;
  }
  const [first,last]=revision.history;
  const stages=[first,last,{at:revision.reviewed,commit:revision.recapCommit}];
  const controls=text("div","","rewind-steps");
  const detail=text("div","","rewind-body");
  detail.setAttribute("aria-live","polite");
  const label=["赛前初稿","临场调整","终场复盘"];
  panel.setAttribute("aria-label","这场球的判断是怎么变的");
  panel.append(text("h2","为什么临场改看开拓者？"),controls,detail);
  const times=stages.map((s,i)=>{
    const b=text("button","");
    b.type="button";
    const margin=i===2?game.away.score-game.home.score:s.margin;
    const team=i===2?game.away:game[s.side];
    b.append(text("small",displayClock(s.at)+"  ·  "+label[i]),text("strong",team.name_zh+"赢 "+margin+" 分"),
      text("span",i===2?"总分 "+(game.away.score+game.home.score)+" · 加时":"胜率 "+Math.round(s.prob*100)+"% · 总分 "+s.total));
    b.onclick=()=>pick(i);
    controls.append(b);
    return b;
  });
  function pick(i) {
    times.forEach((el,j)=>el.setAttribute("aria-pressed",String(i===j)));
    const s=stages[i];
    const line=[
      "霍勒迪出战存疑。我更看好黄蜂靠轮换深度取胜。初稿也记了一条可能改变判断的消息，霍勒迪如果能正常出场，黄蜂的优势就会缩小。",
      "临场稿按霍勒迪回归的情形重估后场防守和持球，黄蜂又是背靠背。胜负判断从黄蜂换到开拓者，预计总分从 222 降到 216。首发和出场负荷仍是预计。",
      "常规时间 106 平，加时开拓者打了个 13 比 2。临场选对了胜方，但比赛没有按预想在下半场拉开。总分算上加时才超过临场参考线。"
    ][i];
    const stamp=i===2?"记录时间为复盘生成时间":"资料截止 "+displayClock(s.cutoff)+" · 开赛 "+displayClock(game.tipoff);
    detail.replaceChildren(text("p",line),text("small",stamp+" · 北京时间"));
    if(/^[0-9a-f]{40}$/.test(s.commit)){
      const link=text("a","核对存档 ↗");
      link.href="https://github.com/eason95276/CourtVision/blob/"+s.commit+"/public_data/games/"+game.id.replace(":","_")+".json";
      link.target="_blank";link.rel="noopener noreferrer";detail.append(link);
    }
  }
  anchor.before(panel);pick(1);
}
