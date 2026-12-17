/* Local reading edition. All basketball data comes from the frozen public record. */
function quarterDesk(game, line) {
  const desk = text("section", "", "quarter-desk");
  desk.setAttribute("aria-label", "逐节比分回看");
  const scores = text("div", "", "desk-scores");
  const labels = text("div", "", "desk-labels");
  const buttons = text("div", "", "desk-periods");
  const chart = leadChart(game, line, true);
  const result = text("div", "", "desk-result");
  result.setAttribute("aria-live", "polite");
  for (const side of ["away","home"]) {
    const team = text("div", "");
    team.append(logo(game[side]), text("b", game[side].name_zh));
    labels.append(team);
  }
  const totals = [0,0];
  const periods = line.away.map((n,i) => {
    totals[0] += n;
    totals[1] += line.home[i];
    const btn = text("button", "");
    btn.type = "button";
    btn.append(text("span", quarterName(i)), text("b", String(n)), text("b", String(line.home[i])));
    btn.setAttribute("aria-label", quarterName(i)+"得分 "+game.away.name_zh+n+" 比 "+game.home.name_zh+line.home[i]+"，查看节末比分");
    btn.onclick = () => show(i);
    buttons.append(btn);
    return [...totals];
  });
  const final = text("button","","desk-total");
  final.type="button";
  final.append(text("span","全场"),text("b",String(totals[0])),text("b",String(totals[1])));
  final.onclick = () => show(periods.length);
  buttons.append(final);
  function show(index) {
    const end = index===periods.length;
    const [away,home] = end ? totals : periods[index];
    [...buttons.children].forEach((btn,i)=>btn.setAttribute("aria-pressed",String(index===i)));
    [...chart.querySelectorAll("circle")].forEach((c,i)=>c.setAttribute("r",!end&&i===index?5:2.8));
    const diff = away-home;
    const label = (end ? "终场" : quarterName(index)+"结束");
    const side = diff>0 ? game.away : game.home;
    const caption = !diff ? "双方战平" : side.name_zh+(end ? "赢" : "领先")+Math.abs(diff)+"分";
    result.replaceChildren(text("small",label), text("strong",away+" – "+home), text("span",caption));
  }
  scores.append(labels, buttons);
  desk.append(scores,chart,result);
  show(periods.length);
  return desk;
}

function scoringBreakdown(game,points) {
  const figure=text("figure","","point-split");
  const away=game.away.score>game.home.score;
  const [winner,loser]=away?["away","home"]:["home","away"];
  const labels=["两分球","三分球","罚球"];
  const diff=points[winner].map((v,i)=>v-points[loser][i]);
  const margin=game[winner].score-game[loser].score;
  const caption=text("figcaption",game[winner].name_zh+"赢的"+margin+"分，差在哪儿？");
  figure.append(caption);
  const grid=text("div","","point-grid");
  grid.append(text("span","得分来源"),text("span",game[winner].name_zh),text("span",game[loser].name_zh),text("span","分差"));
  const max=Math.max(...diff.map(Math.abs),1);
  labels.forEach((label,i)=>{
    const gap=text("b",(diff[i]>0?"+":"")+diff[i]);
    gap.className=diff[i]>0?"plus":diff[i]<0?"minus":"even";
    const bar=text("i","","");
    bar.style.width=Math.abs(diff[i])*29/max+"%";
    gap.append(bar);
    grid.append(text("span",label),text("span",String(points[winner][i])),text("span",String(points[loser][i])),gap);
  });
  figure.append(grid);
  return figure;
}

function readerProgress() {
  const section=document.querySelector(".analysis-sheet");
  const article=section.querySelector("#sheet-content article");
  const meter=byId("read-progress");
  if (!meter) return;
  const bottom=article?.getBoundingClientRect().bottom;
  const left=bottom==null ? 0 : Math.max(0,bottom-section.getBoundingClientRect().bottom);
  const fraction=section.scrollTop / Math.max(1, section.scrollTop+left);
  meter.style.transform="scaleX("+fraction+")";
}

function mountPressReader() {
  const node=document.querySelector(".analysis-sheet");
  const header=node.querySelector("header");
  const controls=text("div","","read-tools");
  const control=(id,label,description)=>{
    const btn=text("button",label);
    btn.id=id;
    btn.type="button";
    btn.title=description;
    btn.setAttribute("aria-label",description);
    controls.append(btn);
    return btn;
  };
  const change=control("read-other","","切换文章");
  const size=control("read-size","大字","大字阅读");
  const paper=control("read-paper","浅色","浅色阅读");
  const progress=text("i","");
  progress.id="read-progress";
  header.insertBefore(controls,byId("close-sheet"));
  header.append(progress);
  function preference(btn,key,on) {
    node.classList.toggle(key,on);
    btn.setAttribute("aria-pressed",String(on));
    requestAnimationFrame(readerProgress);
  }
  for (const [btn,key] of [[paper,"print-light"],[size,"print-large"]]) {
    let stored=false;
    try { stored=localStorage.getItem("court-"+key)==="1"; } catch {}
    preference(btn,key,stored);
    btn.onclick=()=>{
      const next=!node.classList.contains(key);
      preference(btn,key,next);
      try {localStorage.setItem("court-"+key,next?"1":"0");} catch {}
    };
  }
  change.onclick=()=>{
    if (state.aiPending || byId("sheet-content").getAttribute("aria-busy")==="true") return;
    const toPost=node.dataset.readerMode!=="postgame";
    node.scrollTop=0;
    byId("sheet-content").className="sheet-content";
    readingHeader(state.activeGame,{mode:toPost?"postgame":"pregame"});
    if (toPost) byId("postgame-entry").querySelector("button").click();
    else requestAiAnalysis(false);
  };
  const updatePending=()=>change.disabled=byId("sheet-content").getAttribute("aria-busy")==="true";
  new MutationObserver(updatePending).observe(byId("sheet-content"),{attributes:true,attributeFilter:["aria-busy"]});
  node.addEventListener("scroll",readerProgress,{passive:true});
  new ResizeObserver(readerProgress).observe(byId("sheet-content"));
}

function syncPressHeader(game,mode) {
  const button=byId("read-other");
  if (!button) return;
  const post=mode==="postgame";
  button.hidden=post?!state.currentAnalyses.get(game.id)?.version_id:game.postgame?.status!=="available";
  button.title=button.textContent=post?"回看赛前":"阅读复盘";
  button.setAttribute("aria-label",button.title);
}

function layoutReading(game,mode) {
  const post=mode==="postgame";
  const content=byId("sheet-content");
  const article=content.querySelector("article");
  if (!article) return;
  const body=[...article.querySelectorAll("p:not(.line-edit,.postgame-article-kicker)")];
  if(!body.length) return;
  const chars=body.reduce((sum,p)=>sum+p.textContent.replace(/\s+/g,"").length,0);
  const heading=post?article.querySelector("h1"):content.querySelector(".reader-title");
  const header=post?text("div","","reader-cover"):content.querySelector(".reader-cover");
  if (!heading || !header) return;
  if (post) {
    article.querySelector(".postgame-article-kicker")?.remove();
    header.append(heading);
    content.prepend(header);
  } else header.querySelector(".reader-kicker")?.remove();
  const kicker=text("div","","issue-line");
  kicker.append(text("strong",post?"赛后复盘":publishedStage(game)==="EARLY_PREVIEW"?"赛前初稿":"赛前分析"),
    text("span",game.away.name_zh+"  /  "+game.home.name_zh),
    text("span",displayDate(game.tipoff,false)), text("span","约 "+Math.ceil(chars/400)+" 分钟"));
  header.prepend(kicker);
  if (!post && game.archive_entry) {
    const version = state.currentAnalyses.get(game.id);
    header.append(text("p","北京时间 "+displayDate(version.generated_at)+" 生成 · 赛后收录，未作临场更新","archive-timing"));
  }
  content.classList.add("print-story");
  if (!post) {
    const verdict=content.querySelector(".analyst-verdict");
    const judgment=byId("hero-market-source").querySelector(".market-judgment");
    if (judgment && verdict) verdict.append(judgment.cloneNode(true));
  }
  body[0].classList.add("opening-line");
  const footer=text("div","","end-mark");
  footer.append(text("span","第25秒"),text("span","看见比分之外"));
  article.append(footer);
  const rail=content.querySelector(".postgame-reader-rail");
  const score=post && scoreNote(game);
  if (score && rail) {
    if (score.points && body.length>2) body[1].after(scoringBreakdown(game,score.points));
    const edit=article.querySelector(".line-edit");
    if (edit) footer.before(edit);
    const frame=periodPanel(game,score);
    const title=rail.querySelector(".postgame-score-title");
    title.replaceChildren(text("span",game.away.name_zh),text("strong",game.away.score+" – "+game.home.score),text("span",game.home.name_zh));
    title.classList.add("rail-score");
    title.after(frame);
    const summary=rail.querySelector(".postgame-short-review:last-child");
    if (summary) {
      const summaryDetails=document.createElement("details");
      summaryDetails.className="rail-note";
      summaryDetails.append(text("summary","赛后短评"),summary);
      rail.append(summaryDetails);
    }
  }
  requestAnimationFrame(readerProgress);
}
