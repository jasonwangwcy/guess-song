{
  const LIMIT = 15;            // 每題秒數
  const MAX = 1000, MIN = 400; // 答對的分數，依速度遞減
  const STREAK = 100;          // 連對加分（每多連一題）
  const START_WAIT = 3500;     // 等多久沒聲音就顯示播放按鈕
  const RETRY_WAIT = 1200;     // 按過播放按鈕還是沒聲音，就打開唱盤露出影片
  const AD_MAX = 100;          // 比這短（秒）的是 YouTube 廣告，不是歌
  const BUFFER_WAIT = 12000;   // 正在緩衝時多等一下
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem("guess-song:" + k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem("guess-song:" + k, JSON.stringify(v)); } catch {} },
  };
  const shuffle = (a) => {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };

  const broken = new Set();    // 這次開啟期間播不出來的影片
  let count = store.get("count", 10);
  let list = window.LISTS.find((l) => l.key === store.get("list", "jay")) || window.LISTS[0];
  let mode = store.get("mode", "title"); // title 猜歌名、lyric 猜歌詞
  const lyric = () => mode === "lyric";
  let durs = store.get("lens", {});      // 影片實際長度，播過一次就記得，下次直接挑對的歌詞時間
  const fits = (id, d) => !durs[id] || Math.abs(durs[id] - d) <= 2;
  const inList = (l) => window.SONGS.filter((s) => l.match(s) && (!lyric() || window.LYRIC_IDS[s.id]?.some((c) => fits(s.id, c[1]))));
  const songs = () => inList(list);
  const bestKey = () => (lyric() ? "lyric-" : "") + `${list.key}-${count}`;
  let player, state = -1;
  let queue = [], spare = [], log = [], n = 0, score = 0, streak = 0;
  let q = null;                // 目前這題 { song, elapsed, done, started, loadedAt }

  function screen(name) { body.dataset.screen = name; }

  function showHome() {
    body.dataset.mode = mode;
    document.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === mode));
    document.querySelectorAll("[data-list] small").forEach((e, i) => (e.textContent = `${inList(window.LISTS[i]).length} 首`));
    $("lead").textContent = lyric() ? "歌唱到一半突然停住，三句歌詞選出下一句。" : "唱針落下，四張唱片選一張。越快認出來，分數越高。";
    $("retry").textContent = lyric() ? "播放歌曲" : "播放前奏";
    document.querySelectorAll("[data-n]").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.n === count));
    document.querySelectorAll("[data-list]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.list === list.key));
    const best = store.get("best", {})[bestKey()];
    $("best").textContent = best ? `${list.name} ${count} 題最高分：${best}` : "";
  }

  // 四個選項：盡量放一首同歌手的歌，其餘找年代接近的，才不會太好猜
  function options(song) {
    const others = shuffle(songs().filter((s) => s.title !== song.title));
    const same = others.find((s) => s.artist === song.artist);
    const near = others.filter((s) => s !== same).sort((a, b) =>
      (Math.abs(a.year - song.year) > 6) - (Math.abs(b.year - song.year) > 6));
    return shuffle([song, ...(same ? [same] : []), ...near].slice(0, 4));
  }

  // 猜歌詞：從 LRCLIB 讀歌詞時間，接好一題。讀不到就回傳 null
  const plans = new Map();
  function plan(song) {
    if (!plans.has(song.id)) plans.set(song.id, (async () => {
      const cands = (await Promise.all(window.LYRIC_IDS[song.id].filter((c) => fits(song.id, c[1])).map(async ([id, d]) => {
        const stop = new AbortController(), t = setTimeout(() => stop.abort(), 8000);
        try {
          const j = await (await fetch(`https://lrclib.net/api/get/${id}`, { signal: stop.signal })).json();
          return { d, lines: window.LYRIC.parse(j.syncedLyrics || "", song.title) };
        } catch { return null; } finally { clearTimeout(t); }
      }))).filter((c) => c && c.lines.length);
      const cand = cands[0], quiz = cand && window.LYRIC.quiz(cand.lines);
      if (!quiz) plans.delete(song.id);
      return quiz ? { cands, cand, quiz } : null;
    })());
    return plans.get(song.id);
  }

  // 先洗好牌、載好第一首：按下「開始」時直接播放，手機瀏覽器比較不會擋
  let cued = null, up = false, turn = 0, miss = 0;
  function startButton(text, on) { $("start").textContent = text; $("start").disabled = !on; }
  async function prepare() {
    const mine = ++turn;
    const deck = shuffle(songs().filter((s) => !broken.has(s.id) && !(lyric() && broken.has("lyric:" + s.id))));
    queue = deck.slice(0, count);
    spare = deck.slice(count);
    cued = null; miss = 0;
    if (!up) return;
    let from = queue[0]?.start || 0;
    if (lyric()) {
      startButton("歌詞載入中…", false);
      plans.clear();
      let p = null;
      for (let k = 0; k < 4 && queue.length && !p; k++) {
        p = await plan(queue[0]);
        if (mine !== turn) return;
        if (!p) { const sub = spare.pop(); if (sub) queue[0] = sub; else queue.shift(); }
      }
      if (!p) { startButton("歌詞讀不到，按這裡重試", true); return; }
      from = p.quiz.from;
    }
    startButton("開始", true);
    cued = queue[0]?.id;
    if (cued) player.cueVideoById({ videoId: cued, startSeconds: from });
  }

  function startGame() {
    if (!cued) { prepare(); return; }
    log = []; n = 0; score = 0; streak = 0;
    screen("play");
    ask();
  }

  function ask() {
    const song = queue[n];
    q = { song, elapsed: 0, done: false, started: false, tries: 0, loadedAt: performance.now() };
    body.classList.remove("answered", "reveal", "spin", "stuck", "asked");
    $("sheet").replaceChildren();
    $("msg").textContent = lyric() ? "歌曲準備中…" : "前奏準備中…";
    if (lyric()) show(["？", "？", "？"].map((t) => [t, t]));
    else { q.right = song.id; show(options(song).map((s) => [s.title, s.id])); }
    hud();
    drawTimer();
    const first = cued === song.id;
    cued = null;
    if (!lyric()) {
      // 要在點擊事件裡直接呼叫，手機瀏覽器才肯出聲
      if (first) player.playVideo(); else player.loadVideoById({ videoId: song.id, startSeconds: song.start || 0 });
      return;
    }
    const me = q;
    if (first) player.playVideo(); else player.pauseVideo();
    me.loadedAt = Infinity; // 還在讀歌詞時不算播放被擋
    plan(song).then((p) => {
      if (q !== me) return;
      if (!p) { if (++miss >= 4) giveUp("歌詞讀不到，請檢查網路後再試一次。"); else swap("lyric:"); return; }
      miss = 0;
      me.plan = p;
      me.loadedAt = performance.now();
      if (!first) player.loadVideoById({ videoId: song.id, startSeconds: p.quiz.from });
      if (queue[n + 1]) plan(queue[n + 1]); // 先讀下一題
    });
  }

  // 把選項排出來，先鎖住。封面圖案隨機，不會透露答案
  function show(items) {
    const art = shuffle(lyric() ? [1, 2, 3, 4, 7] : [0, 1, 2, 3, 4, 5, 6, 7]);
    $("choices").replaceChildren(...items.map(([text, value], i) => {
      const b = document.createElement("button");
      b.className = "sleeve a" + art[i];
      b.dataset.key = i + 1;
      b.textContent = text;
      b.dataset.id = value;
      b.onclick = () => answer(value);
      return b;
    }));
    lock(true);
  }

  const lock = (on) => $("choices").querySelectorAll("button").forEach((b) => (b.disabled = on));
  function hud() {
    $("count").textContent = `${n + 1}／${queue.length} 題`;
    $("score").textContent = score;
    $("dots").replaceChildren(...queue.map((_, i) => {
      const d = document.createElement("i");
      d.className = log[i] ? (log[i].ok ? "ok" : "no") : i === n ? "now" : "";
      return d;
    }));
  }

  // 剩餘秒數、燈條，還有慢慢往唱片中心走的唱針
  function drawTimer(playing) {
    const used = q ? Math.min(1, q.elapsed / LIMIT) : 0;
    $("timer").firstElementChild.style.transform = `scaleX(${1 - used})`;
    $("sec").textContent = Math.ceil(LIMIT * (1 - used));
    body.classList.toggle("hurry", used > 2 / 3);
    body.style.setProperty("--arm", (playing ? 29 + 20 * used : 4) + "deg");
  }

  function confetti() {
    if (matchMedia("(prefers-reduced-motion:reduce)").matches) return;
    const colors = ["#ffc53a", "#fff1d6", "#0f7f7a", "#1c0d0a", "#f07a2b"];
    $("fx").replaceChildren(...Array.from({ length: 28 }, (_, i) => {
      const d = document.createElement("i"), t = Math.random() * 6.283, far = 120 + Math.random() * 240;
      d.style.cssText = `--c:${colors[i % 5]};--r:${i % 2 ? "50%" : "2px"};--x:${Math.cos(t) * far}px;--y:${Math.sin(t) * far + 120}px;--t:${Math.random() * 720}deg`;
      return d;
    }));
    setTimeout(() => $("fx").replaceChildren(), 1200);
  }

  function answer(choice) {
    if (!q || q.done || !q.started || (lyric() && !q.asked)) return;
    q.done = true;
    const ok = choice === q.right;
    let gain = 0;
    if (ok) {
      gain = Math.round(MAX - (MAX - MIN) * Math.min(1, q.elapsed / LIMIT)) + streak * STREAK;
      streak++;
    } else streak = 0;
    score += gain;
    log.push({ song: q.song, ok, gain, sec: q.elapsed });
    $("choices").querySelectorAll("button").forEach((b) => {
      if (b.dataset.id === q.right) b.classList.add("right");
      else if (b.dataset.id === choice) b.classList.add("wrong");
    });
    lock(true);
    const bonus = ok && streak > 1 ? `，連對 ${streak} 題` : "";
    $("msg").textContent = `${ok ? `答對了 +${gain}${bonus}` : choice ? "答錯了" : "時間到"}：${q.song.artist}〈${q.song.title}〉`;
    $("next").textContent = n + 1 < queue.length ? "下一題" : "看成績";
    body.classList.add("answered", "reveal");
    body.classList.remove("spin");
    hud();
    $("score").classList.remove("pop");
    if (ok) { void $("score").offsetWidth; $("score").classList.add("pop"); confetti(); }
    body.classList.remove("asked");
    if (lyric()) { // 接著唱，直接聽到答案
      if (q.replay) player.seekTo(q.plan.quiz.stop, true);
      player.playVideo();
    }
    $("next").focus({ preventScroll: true });
  }

  function next() {
    if (!q?.done) return;
    n++;
    if (n < queue.length) ask(); else finish();
  }

  function finish() {
    q = null;
    player.stopVideo();
    screen("end");
    body.classList.remove("answered", "reveal", "spin", "asked");
    $("sheet").replaceChildren();
    const all = store.get("best", {}), old = all[bestKey()] || 0;
    // 題目被迫減少時不列入最高分
    const full = log.length === count;
    if (full && score > old) store.set("best", { ...all, [bestKey()]: score });
    const rate = log.filter((r) => r.ok).length / log.length;
    const [tier, rank] = rate === 1 ? ["platinum", "白金唱片"] : rate >= 0.8 ? ["gold", "金唱片"] : rate >= 0.5 ? ["silver", "銀唱片"] : rate >= 0.2 ? ["bronze", "銅唱片"] : ["demo", "試聽帶"];
    drawTimer();
    $("end").dataset.tier = tier;
    $("rank").textContent = rank;
    $("share").textContent = "複製成績";
    scrollTo(0, 0);
    $("total").textContent = score;
    $("summary").textContent = `答對 ${log.filter((r) => r.ok).length}／${log.length} 題` + (full && score > old ? "，新的最高分！" : "");
    $("log").replaceChildren(...log.map((r) => {
      const li = document.createElement("li"), mark = document.createElement("span"), mid = document.createElement("span"),
        a = document.createElement("a"), small = document.createElement("small"), pts = document.createElement("b");
      li.className = r.ok ? "" : "miss";
      mark.className = "mark"; mark.role = "img"; mark.ariaLabel = r.ok ? "答對" : "答錯";
      a.href = "https://www.youtube.com/watch?v=" + r.song.id; a.target = "_blank"; a.rel = "noopener";
      a.textContent = r.song.title;
      small.textContent = `${r.song.artist}・${r.song.year}` + (r.ok ? `・${r.sec.toFixed(1)} 秒` : "");
      mid.append(a, small);
      pts.textContent = "+" + r.gain;
      li.append(mark, mid, pts);
      return li;
    }));
  }

  // 沒自動播出來時的按鈕：再按一次通常就會播；還是不行就露出影片讓玩家直接點
  function retry() {
    if (!q || q.started) return;
    q.tries++;
    q.loadedAt = performance.now();
    body.classList.remove("stuck");
    $("msg").textContent = lyric() ? "歌曲準備中…" : "前奏準備中…";
    player.playVideo();
  }

  function onError(e) {
    // 首頁預先載入的那首就壞了：換一副牌
    if (!q && cued && body.dataset.screen === "home" && e.data !== 153) { broken.add(cued); prepare(); return; }
    if (!q || q.done) return;
    console.warn("影片無法播放", q.song.title, q.song.id, "錯誤碼", e.data);
    if (e.data === 153) { $("msg").textContent = "YouTube 不接受直接開檔案，請照 README 用網址開啟。"; return; }
    swap();
  }

  function swap(kind = "") {
    broken.add(kind + q.song.id);
    const sub = spare.pop();
    if (sub) queue[n] = sub; else queue.splice(n, 1);
    if (n < queue.length) ask(); else giveUp("影片都播不出來，請檢查網路後重新整理。");
  }

  function giveUp(why) {
    if (log.length) { finish(); return; }
    player.stopVideo();
    $("sheet").replaceChildren();
    q = null; showHome(); screen("home"); prepare();
    $("best").textContent = why;
  }

  // 顯示前一句、正在唱的這句和下一句；停住時最後留一格空白給答案
  function sheet(quiz, t) {
    const lines = [...quiz.heard.map((l) => l.text), "＿＿＿＿＿＿"];
    const at = t >= quiz.stop ? lines.length - 1 : Math.max(0, quiz.heard.filter((l) => l.t <= t + 0.15).length - 1);
    const from = Math.max(0, Math.min(at - 1, lines.length - 3)), key = from + "/" + at;
    if ($("sheet").dataset.key === key && $("sheet").firstChild) return;
    $("sheet").dataset.key = key;
    $("sheet").replaceChildren(...lines.slice(from, from + 3).map((text, i) => {
      const p = document.createElement("p");
      p.textContent = text;
      if (from + i === at) p.className = "on";
      return p;
    }));
  }

  // 再聽一次：重播同一段，這段時間不倒數，聽到一半也可以直接作答
  function replay() {
    if (!q || q.done || !q.asked) return;
    q.replay = true; q.placed = false; q.run = 0; q.ct = null;
    player.seekTo(q.plan.quiz.from, true);
    player.playVideo();
  }

  // 猜歌詞的進度：核對影片長度 → 播到指定的那一句 → 停住出題
  function lyricTick(now, playing, dt) {
    const p = q.plan, id = q.song.id;
    if (!p) return;
    if (playing && !q.started) {
      const d = player.getDuration();
      if (!d) return;
      // 廣告播完後，影片有時會從頭開始，要自己跳到出題的位置
      const early = player.getCurrentTime() < p.quiz.from - 3;
      q.settle = (q.settle || 0) + dt;
      if (early) { if (q.settle > 1.5) { q.settle = 0; player.seekTo(p.quiz.from, true); } return; }
      const cand = p.cands.find((c) => Math.abs(c.d - d) <= 2);
      if (!cand && q.settle < 1) return;
      if (!cand) { console.warn("歌詞時間對不上", q.song.title, d); swap("lyric:"); return; }
      durs = { ...durs, [id]: d };
      store.set("lens", durs);
      if (cand !== p.cand) {
        const quiz = window.LYRIC.quiz(cand.lines);
        if (!quiz) { swap("lyric:"); return; }
        p.cand = cand; p.quiz = quiz;
        player.seekTo(quiz.from, true);
      }
      q.started = heard = true;
      q.right = p.quiz.answer;
      q.run = 0;
      body.classList.remove("reveal", "stuck");
      $("msg").textContent = `${q.song.artist}〈${q.song.title}〉，仔細聽…`;
    }
    if (q.started && (!q.asked || q.replay) && playing) {
      q.run += dt;
      const c = player.getCurrentTime();
      if (c !== q.ct) { q.ct = c; q.ctAt = now; }
      const t = c + Math.min(1, (now - q.ctAt) / 1000); // 播放器的時間更新比較慢，中間自己補
      if (Math.abs(t - p.quiz.from) < 3 || q.run > 3) q.placed = true; // 跳轉完成
      if (q.placed) sheet(p.quiz, t);
      if (q.placed && t >= p.quiz.stop) {
        player.pauseVideo();
        body.classList.remove("spin");
        if (q.replay) { q.replay = false; return; }
        q.asked = true;
        body.classList.add("asked");
        $("msg").textContent = `${q.song.artist}〈${q.song.title}〉，下一句是？`;
        show(p.quiz.options.map((x) => [x, x]));
        lock(false);
      }
    }
  }

  // 歌還沒開始：是廣告就打開唱盤，讓玩家看得到、按得到「略過」
  let heard = false; // 這次開啟期間播成功過，代表瀏覽器沒有擋自動播放
  function waiting(now, ad) {
    if (ad) {
      body.classList.add("reveal");
      body.classList.remove("stuck");
      $("msg").textContent = "YouTube 正在播廣告，看完或按「略過」就會開始。";
      return;
    }
    const wait = state === 3 ? BUFFER_WAIT : q.tries ? RETRY_WAIT : START_WAIT;
    if (body.classList.contains("stuck") || now - q.loadedAt < wait) return;
    body.classList.add("stuck");
    // 猜歌名的第一首先不露出影片，免得直接看到歌名
    const open = q.tries || heard || lyric();
    body.classList.toggle("reveal", !!open);
    $("msg").textContent = open ? "可能在播廣告，看完或按「略過」就會開始。沒動靜就點一下影片。" : "歌還沒出來，按一下就會開始。";
  }

  // 只有真的在出聲時才扣時間，緩衝和暫停都不算
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = Math.min(1.2, (now - last) / 1000);
    last = now;
    if (!q || q.done) return;
    const current = player.getVideoData?.()?.video_id === q.song.id;
    // 播放中但長度太短：是廣告，不能計時，也不能當成歌
    const len = current && state === 1 ? player.getDuration() || 0 : 0;
    const ad = len > 0 && len < AD_MAX, playing = len >= AD_MAX;
    body.classList.toggle("spin", playing);
    if (lyric()) {
      lyricTick(now, playing, dt);
      if (!q || q.done) return;
      if (q.asked) {
        if (!q.replay) q.elapsed += dt;
        drawTimer(true);
        if (q.elapsed >= LIMIT) answer(null);
        return;
      }
      if (playing) { drawTimer(true); return; }
    }
    if (playing) {
      if (!q.started) { q.started = heard = true; lock(false); body.classList.remove("reveal", "stuck"); $("msg").textContent = "這是哪首歌？"; }
      else q.elapsed += dt;
      drawTimer(true);
      if (q.elapsed >= LIMIT) answer(null);
    } else if (!q.started) waiting(now, ad);
  }, 100);

  $("lists").replaceChildren(...window.LISTS.map((l, i) => {
    const b = document.createElement("button");
    b.dataset.list = l.key;
    b.className = "sleeve a" + [0, 3, 5, 6][i % 4];
    const small = document.createElement("small");
    b.append(l.name, small);
    b.onclick = () => { list = l; store.set("list", l.key); showHome(); prepare(); };
    return b;
  }));
  document.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { count = +b.dataset.n; store.set("count", count); showHome(); prepare(); }));
  document.querySelectorAll("[data-m]").forEach((b) => (b.onclick = () => { mode = b.dataset.m; store.set("mode", mode); showHome(); prepare(); }));
  $("start").onclick = startGame;
  $("next").onclick = next;
  $("quit").onclick = () => { q = null; player.stopVideo(); body.classList.remove("answered", "reveal", "spin", "stuck", "asked"); $("sheet").replaceChildren(); drawTimer(); showHome(); screen("home"); prepare(); };
  $("retry").onclick = retry;
  $("replay").onclick = replay;
  $("skip").onclick = () => { if (q && !q.started) swap(); };
  $("share").onclick = async () => {
    const text = `我在「前奏猜歌」${lyric() ? "猜歌詞" : "猜歌名"}，${list.name}歌單拿到${$("rank").textContent}：${score} 分，答對 ${log.filter((r) => r.ok).length}／${log.length} 題\n${location.href}`;
    try { await navigator.clipboard.writeText(text); $("share").textContent = "已複製"; } catch { $("share").textContent = "複製失敗"; }
  };
  $("again").onclick = () => { showHome(); screen("home"); prepare(); };
  addEventListener("keydown", (e) => {
    if (body.dataset.screen === "play" && /^[1-4]$/.test(e.key)) $("choices").children[e.key - 1]?.click();
  });
  // 唱片的溝槽
  for (const [id, c, from, to] of [["grooves", [170, 150], 50, 128], ["grooves2", [150, 150], 82, 144]])
    $(id).innerHTML = Array.from({ length: Math.floor((to - from) / 4) }, (_, i) => `<circle cx="${c[0]}" cy="${c[1]}" r="${from + i * 4}"/>`).join("");
  showHome();

  if (location.protocol === "file:") {
    $("start").textContent = "請照 README 用網址開啟";
  } else {
    window.onYouTubeIframeAPIReady = () => {
      player = new YT.Player("player", {
        width: "100%", height: "100%",
        playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady() { up = true; prepare(); },
          onStateChange(e) { state = e.data; },
          onError,
        },
      });
    };
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => ($("start").textContent = "連不上 YouTube，請重新整理");
    document.head.append(s);
  }
}
