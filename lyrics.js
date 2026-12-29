// 接歌詞模式：解析歌詞時間、出三選一題目。這裡不存任何歌詞，玩的時候才從 LRCLIB 讀取。
(function (root) {
  // 作詞、作曲這類說明行，不能拿來出題
  const CREDIT = /[:：]|作詞|作词|作曲|編曲|编曲|製作|制作|監製|监制|錄音|录音|混音|和聲|和声|出品|發行|发行|版權|版权|music|lyric|歌詞|歌词|纯音乐|純音樂|instrumental/i;
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

  function parse(lrc, title = "") {
    const out = [];
    for (const row of lrc.split(/\r?\n/)) {
      const stamps = [...row.matchAll(/\[(\d+):(\d+(?:\.\d+)?)\]/g)];
      if (!stamps.length) continue;
      const text = row.replace(/\[[^\]]*\]|<[^>]*>/g, "").replace(/[(（【][^)）】]*[)）】]/g, " ").replace(/\s+/g, " ").trim();
      for (const m of stamps) out.push({ t: +m[1] * 60 + +m[2], text, key: norm(text) });
    }
    out.sort((a, b) => a.t - b.t);
    return out.filter((l) => !CREDIT.test(l.text) && !(l.t < 5 && / [-–] /.test(l.text)) && !(l.t < 12 && title && l.key.startsWith(norm(title)) && l.key.length > norm(title).length));
  }

  // 兩句像不像（共用的字佔多少），太像的不能同時當選項
  function alike(a, b) {
    if (a.includes(b) || b.includes(a)) return 1;
    const rest = [...b];
    let same = 0;
    for (const c of a) { const i = rest.indexOf(c); if (i >= 0) { same++; rest.splice(i, 1); } }
    return same / Math.max(a.length, b.length);
  }

  function shuffle(a, rnd) {
    a = [...a];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // 回傳 { from, stop, heard, answer, options }：從 from 秒播到 stop 秒停住，三選一選下一句
  function quiz(lines, rnd = Math.random) {
    const adlib = /^(?:[ow]*h*o+h*|w?h?o+a+h*|y(?:ea|e|a)+h*|h+[aeo]+h*|a+h+|la|na|w?h?o+)+$/; // 只有 oh、yeah 的不出題
    const good = (l) => !adlib.test(l.key) && l.key.length >= 4 && l.key.length <= 18;
    for (const i of shuffle([...lines.keys()].slice(2), rnd)) {
      const line = lines[i], prev = lines[i - 1];
      if (!good(line) || !prev.key || line.t - prev.t < 1.2 || line.t - prev.t > 9) continue;
      let j = i - 1;
      while (j > 0 && line.t - lines[j].t < 11 && line.t - lines[j - 1].t <= 20) j--;
      if (line.t - lines[j].t < 6) continue;
      const heard = lines.slice(j, i).map((l) => l.key);
      if (heard.some((k) => k && alike(k, line.key) > 0.75)) continue;
      const picks = [];
      const pool = shuffle(lines.filter((l, k) => good(l) && lines[k - 1]?.key !== prev.key && !heard.includes(l.key)), rnd)
        .sort((a, b) => (Math.abs(a.key.length - line.key.length) > 2) - (Math.abs(b.key.length - line.key.length) > 2));
      for (const l of pool) {
        if (Math.abs(l.key.length - line.key.length) > 6) continue;
        if ([line, ...picks].every((p) => alike(p.key, l.key) < 0.55)) picks.push(l);
        if (picks.length === 2) break;
      }
      if (picks.length < 2) continue;
      // 提早一點點停，才不會唱出答案的第一個字
      return { from: Math.max(0, lines[j].t - 0.4), stop: line.t - 0.45, heard: lines.slice(j, i).filter((l) => l.key), answer: line.text, options: shuffle([line, ...picks].map((l) => l.text), rnd) };
    }
    return null;
  }

  const api = { parse, quiz, alike, norm };
  if (typeof module !== "undefined") module.exports = api; else root.LYRIC = api;
})(this);
