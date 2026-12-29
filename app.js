{
  const LIMIT = 15;            // 每題秒數
  const MAX = 1000, MIN = 400; // 答對的分數，依速度遞減
  const STREAK = 100;          // 連對加分（每多連一題）
  const START_WAIT = 3500;     // 等多久沒聲音就顯示播放按鈕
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
  const songs = () => window.SONGS.filter(list.match);
  const bestKey = () => `${list.key}-${count}`;
  let player, state = -1;
  let queue = [], spare = [], log = [], n = 0, score = 0, streak = 0;
  let q = null;                // 目前這題 { song, elapsed, done, started, loadedAt }

  function screen(name) { body.dataset.screen = name; }

  function showHome() {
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

  // 先洗好牌、載好第一首：按下「開始」時直接播放，手機瀏覽器比較不會擋
  let cued = null;
  function prepare() {
    const deck = shuffle(songs().filter((s) => !broken.has(s.id)));
    queue = deck.slice(0, count);
    spare = deck.slice(count);
    cued = queue[0]?.id;
    if (cued && player?.cueVideoById) player.cueVideoById({ videoId: cued, startSeconds: queue[0].start || 0 });
  }

  function startGame() {
    if (!queue.length) return;
    log = []; n = 0; score = 0; streak = 0;
    screen("play");
    ask();
  }

  function ask() {
    const song = queue[n];
    q = { song, elapsed: 0, done: false, started: false, tries: 0, loadedAt: performance.now() };
    body.classList.remove("answered", "reveal", "spin", "stuck");
    $("msg").textContent = "前奏準備中…";
    $("choices").replaceChildren(...options(song).map((s, i) => {
      const b = document.createElement("button");
      b.dataset.key = i + 1;
      b.textContent = s.title;
      b.dataset.id = s.id;
      b.onclick = () => answer(s);
      return b;
    }));
    lock(true);
    hud();
    drawTimer();
    // 要在點擊事件裡直接呼叫，手機瀏覽器才肯出聲
    if (cued === song.id) player.playVideo();
    else player.loadVideoById({ videoId: song.id, startSeconds: song.start || 0 });
    cued = null;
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

  function drawTimer(playing) {
    used = q ? Math.min(1, q.elapsed / LIMIT) : 0;
    $("sec").textContent = playing ? Math.ceil(LIMIT * (1 - used)) : "";
    body.classList.toggle("hurry", used > 2 / 3);
  }

  // 環形頻譜。YouTube 不提供聲音資料，所以跳動是模擬的，不是真的分析歌曲
  let used = 0, level = 0;
  const calm = matchMedia("(prefers-reduced-motion:reduce)");
  function viz(ms) {
    requestAnimationFrame(viz);
    if (body.dataset.screen === "end" || body.classList.contains("reveal")) return;
    const c = $("viz"), w = c.clientWidth, h = c.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const g = c.getContext("2d"), t = calm.matches ? 0 : ms / 1000, on = body.classList.contains("spin");
    level += ((on ? 1 : 0.32) - level) * 0.06;
    const beat = Math.pow(1 - ((t * 1.7) % 1), 3), R = h * 0.27, N = 108;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.translate(w / 2, h / 2);
    // 向外擴散的細圓
    g.lineWidth = 1;
    for (let i = 0; i < 4; i++) {
      const k = (t * 0.14 + i / 4) % 1;
      g.strokeStyle = `rgba(200,255,46,${0.22 * (1 - k) * level})`;
      g.beginPath(); g.arc(0, 0, R + k * w * 0.42, 0, 6.2832); g.stroke();
    }
    g.lineCap = "round";
    g.lineWidth = Math.max(2, R * 0.034);
    for (let i = 0; i < N; i++) {
      const m = Math.abs(i / N - 0.5) * 2, a = (i / N) * 6.2832 + Math.PI / 2;
      const wave = 0.5 + 0.5 * Math.sin(m * 17 + t * 3.1) * Math.sin(m * 7 - t * 2.3 + 1);
      const tick = 0.5 + 0.5 * Math.sin(i * 12.9 + t * (4 + (i % 5)));
      const len = 3 + h * 0.19 * level * (0.12 + 0.5 * wave * tick + 0.38 * beat * (1 - m) * tick);
      const x = Math.cos(a), y = Math.sin(a);
      g.strokeStyle = body.classList.contains("hurry") ? "#ff5a4e" : `hsl(${76 + 92 * m} 100% ${58 + 6 * m}%)`;
      g.beginPath(); g.moveTo(x * R * 1.14, y * R * 1.14); g.lineTo(x * (R * 1.14 + len), y * (R * 1.14 + len)); g.stroke();
    }
    // 倒數環
    g.lineWidth = 4;
    g.strokeStyle = "#23272c"; g.beginPath(); g.arc(0, 0, R, 0, 6.2832); g.stroke();
    if (used < 1) {
      g.strokeStyle = body.classList.contains("hurry") ? "#ff5a4e" : "#f4f7f2";
      g.beginPath(); g.arc(0, 0, R, -Math.PI / 2 + used * 6.2832, Math.PI * 1.5); g.stroke();
    }
    if (!on) { // 還沒出聲：中間放波形標誌
      g.strokeStyle = "#c8ff2e"; g.lineWidth = R * 0.11;
      [0.22, 0.55, 0.36, 0.7, 0.22].forEach((v, i) => {
        const x = (i - 2) * R * 0.24, y = R * v * (0.8 + 0.2 * Math.sin(t * 2.4 + i));
        g.beginPath(); g.moveTo(x, -y); g.lineTo(x, y); g.stroke();
      });
    }
  }

  function confetti() {
    if (matchMedia("(prefers-reduced-motion:reduce)").matches) return;
    const colors = ["#c8ff2e", "#f4f7f2", "#3dffcf", "#c8ff2e", "#7d868c"];
    $("fx").replaceChildren(...Array.from({ length: 28 }, (_, i) => {
      const d = document.createElement("i"), t = Math.random() * 6.283, far = 120 + Math.random() * 240;
      d.style.cssText = `--c:${colors[i % 5]};--r:${i % 2 ? "50%" : "2px"};--x:${Math.cos(t) * far}px;--y:${Math.sin(t) * far + 120}px;--t:${Math.random() * 720}deg`;
      return d;
    }));
    setTimeout(() => $("fx").replaceChildren(), 1200);
  }

  function answer(choice) {
    if (!q || q.done || !q.started) return;
    q.done = true;
    const ok = choice?.id === q.song.id;
    let gain = 0;
    if (ok) {
      gain = Math.round(MAX - (MAX - MIN) * Math.min(1, q.elapsed / LIMIT)) + streak * STREAK;
      streak++;
    } else streak = 0;
    score += gain;
    log.push({ song: q.song, ok, gain, sec: q.elapsed });
    $("choices").querySelectorAll("button").forEach((b) => {
      if (b.dataset.id === q.song.id) b.classList.add("right");
      else if (b.dataset.id === choice?.id) b.classList.add("wrong");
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
    body.classList.remove("answered", "reveal", "spin");
    const all = store.get("best", {}), old = all[bestKey()] || 0;
    // 題目被迫減少時不列入最高分
    const full = log.length === count;
    if (full && score > old) store.set("best", { ...all, [bestKey()]: score });
    const rate = log.filter((r) => r.ok).length / log.length;
    const [tier, rank] = rate === 1 ? ["S", "絕對音感"] : rate >= 0.8 ? ["A", "前奏達人"] : rate >= 0.5 ? ["B", "穩定發揮"] : rate >= 0.2 ? ["C", "暖身完成"] : ["D", "重新校準"];
    drawTimer();
    $("arc").style.strokeDasharray = `${rate * 100} 100`;
    $("end").dataset.tier = tier;
    $("rank").textContent = `${tier} 級　${rank}`;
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
    $("msg").textContent = "前奏準備中…";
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

  function swap() {
    broken.add(q.song.id);
    const sub = spare.pop();
    if (sub) queue[n] = sub; else queue.splice(n, 1);
    if (n < queue.length) ask();
    else if (log.length) finish();
    else { screen("home"); q = null; $("best").textContent = "影片都播不出來，請檢查網路後重新整理。"; }
  }

  // 只有真的在出聲時才扣時間，緩衝和暫停都不算
  let last = performance.now();
  setInterval(() => {
    const now = performance.now(), dt = Math.min(1.2, (now - last) / 1000);
    last = now;
    if (!q || q.done) return;
    const current = player.getVideoData?.()?.video_id === q.song.id;
    const playing = state === 1 && current;
    body.classList.toggle("spin", playing);
    if (playing) {
      if (!q.started) { q.started = true; lock(false); body.classList.remove("reveal", "stuck"); $("msg").textContent = "這是哪首歌？"; }
      else q.elapsed += dt;
      drawTimer(true);
      if (q.elapsed >= LIMIT) answer(null);
    } else if (!q.started && !body.classList.contains("stuck") && now - q.loadedAt > (state === 3 ? BUFFER_WAIT : START_WAIT)) {
      body.classList.add("stuck");
      if (q.tries) body.classList.add("reveal");
      $("msg").textContent = q.tries ? "還是播不出來，請直接點上面的影片，或換一首。" : "瀏覽器擋住了自動播放，按一下就會開始。";
    }
  }, 100);

  $("lists").replaceChildren(...window.LISTS.map((l) => {
    const b = document.createElement("button");
    b.dataset.list = l.key;
    const small = document.createElement("small");
    small.textContent = `${window.SONGS.filter(l.match).length} 首`;
    b.append(l.name, small);
    b.onclick = () => { list = l; store.set("list", l.key); showHome(); prepare(); };
    return b;
  }));
  document.querySelectorAll("[data-n]").forEach((b) => (b.onclick = () => { count = +b.dataset.n; store.set("count", count); showHome(); prepare(); }));
  $("start").onclick = startGame;
  $("next").onclick = next;
  $("quit").onclick = () => { q = null; player.stopVideo(); body.classList.remove("answered", "reveal", "spin", "stuck"); drawTimer(); showHome(); screen("home"); prepare(); };
  $("retry").onclick = retry;
  $("skip").onclick = () => { if (q && !q.started) swap(); };
  $("share").onclick = async () => {
    const text = `我在「前奏猜歌」${list.name}歌單拿到${$("rank").textContent}：${score} 分，答對 ${log.filter((r) => r.ok).length}／${log.length} 題\n${location.href}`;
    try { await navigator.clipboard.writeText(text); $("share").textContent = "已複製"; } catch { $("share").textContent = "複製失敗"; }
  };
  $("again").onclick = () => { showHome(); screen("home"); prepare(); };
  addEventListener("keydown", (e) => {
    if (body.dataset.screen === "play" && /^[1-4]$/.test(e.key)) $("choices").children[e.key - 1]?.click();
  });
  requestAnimationFrame(viz);
  showHome();

  if (location.protocol === "file:") {
    $("start").textContent = "請照 README 用網址開啟";
  } else {
    window.onYouTubeIframeAPIReady = () => {
      player = new YT.Player("player", {
        width: "100%", height: "100%",
        playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady() { prepare(); $("start").disabled = false; $("start").textContent = "開始"; },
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
