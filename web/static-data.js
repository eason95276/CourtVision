/* Maps the local reader's API calls to published JSON; writes stay disabled. */
(() => {
  const nativeFetch = window.fetch.bind(window);
  const root = new URL('.', document.currentScript.src);
  const cache = new Map();
  let indexValue = null, indexReadAt = 0;
  let scheduleValue = null, scheduleReadAt = 0;
  window.COURTVISION_PUBLIC = true;

  async function json(path, expected) {
    if (!cache.has(path)) {
      const flight = nativeFetch(new URL(path, root), {cache:'no-cache'}).then(async r => {
        if (!r.ok) throw new Error('已发布资料暂不可用');
        const data = await r.json();
        if (data.public_sha256 !== expected.public_sha256 || data.game?.id !== expected.game_id)
          throw new Error('发布版本尚在更新，请稍后重试');
        return data;
      }).catch(error => {
        if (cache.get(path) === flight) cache.delete(path);
        throw error;
      });
      cache.set(path, flight);
    }
    return cache.get(path);
  }

  async function all() {
    const index = await catalog();
    return Promise.all(index.games.map(row => json('public_data/' + row.file, row)));
  }

  let catalogFlight, scheduleFlight;
  function catalog() {
    if (!catalogFlight) catalogFlight = readCatalog().finally(() => {catalogFlight = null;});
    return catalogFlight;
  }
  async function readCatalog() {
    if (!indexValue || performance.now() - indexReadAt > 30000) {
      const response = await nativeFetch(
        new URL('public_data/index.json', root), {cache:'no-cache'}
      );
      if (!response.ok) throw new Error('已发布资料暂不可用');
      const next = await response.json();
      if (!Array.isArray(next.games)) throw new Error("比赛档案加载失败");
      if (indexValue) {
        const hashes = new Map(next.games.map(row=>[row.file,row.public_sha256]));
        for (const old of indexValue.games) {
          if (hashes.get(old.file) !== old.public_sha256) {
            cache.delete('public_data/' + old.file);
          }
        }
      }
      indexValue = next;
      indexReadAt = performance.now();
    }
    return indexValue;
  }

  const response = (data, status = 200) => new Response(
    JSON.stringify(data), {status, headers:{'Content-Type':'application/json'}}
  );

  function schedule() {
    if (!scheduleFlight) scheduleFlight = readSchedule().finally(() => {scheduleFlight = null;});
    return scheduleFlight;
  }
  async function readSchedule() {
    if (!scheduleReadAt || performance.now() - scheduleReadAt > 30000) {
      scheduleReadAt = performance.now();
      try {
        const result = await nativeFetch(new URL('public_data/schedule.json', root), {cache:'no-cache'});
        if (result.ok) {
          const next = await result.json();
          if (Array.isArray(next.games) && Array.isArray(next.coverage_dates)) scheduleValue = next;
        }
      } catch (_) { /* Retain the last successfully read facts during a network interruption. */ }
    }
    return scheduleValue;
  }

  const chinaDay = at => new Intl.DateTimeFormat('en-CA', {
    timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'
  }).format(at);

  function withFacts(record, fact) {
    if (!fact) return record;
    const old = record || {};
    let prediction = old.prediction || {status:fact.report_selected && !['failed','preview_failed'].includes(fact.report_generation_status)?'pending':'unavailable',
      game_id:fact.id,version_id:null,version:null,state_revision:0};
    const frozenTip = prediction.version?.game_identity?.scheduled_tipoff || old.game?.tipoff;
    // Keep the frozen schedule for a verified archived draft. This exception
    // applies only to the recorded final game, never an upcoming reschedule.
    const entry = old.game?.archive_entry;
    if (entry?.kind === 'pregame_draft' && entry.observed_tipoff &&
        old.game.id === fact.id && fact.id === 'espn:' + entry.provider_event_id &&
        prediction.version?.stage === 'EARLY_PREVIEW' && entry.version_id === prediction.version_id &&
        prediction.version_id === prediction.version.version_id &&
        old.game.status === 'final' && fact.status === 'final' &&
        ['home','away'].every(side => fact[side].id === old.game[side].id &&
          Number.isFinite(fact[side].score) && fact[side].score === old.game[side].score) &&
        Date.parse(fact.tipoff) === Date.parse(entry.observed_tipoff) &&
        Date.parse(frozenTip) === Date.parse(old.game.tipoff) &&
        Date.parse(fact.tipoff) > Date.parse(frozenTip) &&
        Date.parse(fact.tipoff) - Date.parse(frozenTip) <= 1800000 &&
        Date.parse(entry.first_play) >= Date.parse(fact.tipoff) &&
        Date.parse(entry.first_play) - Date.parse(fact.tipoff) < 60000) {
      fact = {...fact,tipoff:frozenTip};
    }
    if (old.game && (Date.parse(frozenTip) !== Date.parse(fact.tipoff) ||
        old.game.home.id !== fact.home.id || old.game.away.id !== fact.away.id)) {
      return { ...withFacts(null, fact), prediction: {status:'schedule_changed',game_id:fact.id,version_id:null,version:null} };
    }
    return {...old,game:{...old.game,...fact,
      technical:old.game?.technical || {source_label:'尚无正式报告',prediction_method:null,model_version:null},
      previous_season_team_stats:old.game?.previous_season_team_stats || {status:'unavailable',teams:{}},
      registered_game:old.game?.registered_game || false,
      postgame:old.game?.postgame || fact.postgame},prediction,
      postgame:old.postgame || {status:'unavailable',postgame:null},
      market:old.market || {status:'unavailable',public_market_reference:null}};
  }

  window.fetch = async (input, options = {}) => {
    const url = new URL(input.url || input, root);
    const path = url.pathname;
    const method = options.method || (typeof input !== 'string' ? input.method : 'GET') || 'GET';
    if (method !== 'GET' && method !== 'HEAD') {
      return response({status:'unavailable',message:'公开网站只展示已发布内容。'}, 405);
    }
    if (url.origin === root.origin && (path.startsWith('/api/') || path === '/app_data.json')) {
      const [index, board] = await Promise.all([catalog(), schedule()]);
      const light = index.games.every(row => row.home_record);
      const rows = light ? index.games.map(row => row.home_record) : await all();
      const facts = board?.games || [];
      const merged = new Map(rows.map(row => [row.game.id,row]));
      for (const fact of facts) merged.set(fact.id,withFacts(merged.get(fact.id),fact));
      const id = url.searchParams.get('game_id');
      let row = merged.get(id);
      if (['/api/game','/api/postgame','/api/market-reference'].includes(path) && row) {
        const entry = index.games.find(item => item.game_id === id);
        if (entry) {
          row = await json('public_data/' + entry.file, entry);
          if (row.public_sha256 !== entry.public_sha256) {
            throw new Error('发布版本尚在更新，请稍后重试');
          }
          row = withFacts(row,facts.find(f => f.id === id));
        }
      }
      if (path === '/api/current-analyses') {
        const selections = await Promise.all(index.games.map(async (entry, i) => {
          const loaded = cache.get('public_data/' + entry.file);
          const record = loaded ? await loaded : rows[i];
          return [entry.game_id,withFacts(record,facts.find(f => f.id===entry.game_id)).prediction];
        }));
        for (const fact of facts) if (!index.games.some(e => e.game_id===fact.id)) {
          selections.push([fact.id,withFacts(null,fact).prediction]);
        }
        return response({status:'success',predictions:Object.fromEntries(selections)});
      }
      if (path === '/api/game') {
        return row
          ? response({status:'success',game:row.game,prediction:row.prediction})
          : response({status:'not_found'}, 404);
      }
      if (path === '/api/postgame') {
        return response(row?.postgame || {status:'unavailable',postgame:null});
      }
      if (path === '/api/market-reference') {
        return response(row?.market || {status:'unavailable',public_market_reference:null});
      }
      if (path === '/api/schedule-window' || path === '/app_data.json') {
        const games = [...merged.values()].map(x => x.game);
        const teams = [...new Map(
          games.flatMap(g => [g.home,g.away]).map(t => [t.id,t])
        ).values()];
        const dates = [...new Set(games.map(g => chinaDay(new Date(g.tipoff))))].sort().reverse();
        const today = chinaDay(new Date());
        const tomorrow = chinaDay(new Date(Date.parse(`${today}T12:00:00+08:00`) + 86400000));
        return response({
          games,teams,public_archive:true,public_revision:[index.published_at,board?.generated_at,today].join('|'),
          schedule_updated:board?.generated_at,
          edition:Object.fromEntries(index.games.map(entry => {
            const {game:g, prediction} = merged.get(entry.game_id);
            const old = entry.home_record?.game;
            const matches = old && g.home.id === old.home.id && g.away.id === old.away.id &&
              Date.parse(g.tipoff) === Date.parse(old.tipoff) &&
              g.home.score === old.home.score && g.away.score === old.away.score &&
              g.status === old.status && g.postgame?.version_id === old.postgame?.version_id;
            if (!matches) return [entry.game_id, {}];
            const line = g.postgame?.version_id && entry.linescore?.version === g.postgame.version_id
              ? entry.linescore : undefined;
            // A rescheduled tip invalidates the forecast, not a separately verified final score.
            if (prediction?.status === 'schedule_changed') return [entry.game_id, {line, rescheduled:true}];
            const edit = entry.reading;
            const reading = edit && edit.source === entry.public_sha256 &&
              edit.base === prediction?.version_id && edit.post === g.postgame?.version_id ? edit : undefined;
            return [entry.game_id, {outcome:entry.outcome,title:entry.review_title,line,reading}];
          })),
          published_dates:dates,
          schedule_window:{today,tomorrow,status:board?.complete && board.coverage_dates.includes(today) && board.coverage_dates.includes(tomorrow)?'ready':'stale',
            today_count:games.filter(g=>chinaDay(new Date(g.tipoff))===today).length,
            tomorrow_count:games.filter(g=>chinaDay(new Date(g.tipoff))===tomorrow).length}
        });
      }
      return response({status:'unavailable'}, 404);
    }
    return nativeFetch(input, options);
  };
})();
