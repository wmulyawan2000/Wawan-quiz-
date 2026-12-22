// Aturan permainan Wawan Quiz. Dipakai server (Node) dan mode demo (browser).
(function (root) {
  const READY_MS = 4000, MAX_PLAYERS = 500;
  const text = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

  // Memeriksa kuis dari luar; melempar Error berbahasa Indonesia bila tidak sah.
  function cleanQuiz(q) {
    const title = text(q && q.title, 100) || 'Kuis tanpa judul';
    const list = Array.isArray(q && q.questions) ? q.questions.slice(0, 100) : [];
    if (!list.length) throw new Error('Kuis belum punya soal.');
    const questions = list.map((x, i) => {
      const no = 'Soal ' + (i + 1);
      const options = [];
      let correct = -1;
      (Array.isArray(x.options) ? x.options.slice(0, 5) : []).forEach((o, k) => {
        const t = text(o, 200);
        if (!t) return;
        if (k === x.correct) correct = options.length;
        options.push(t);
      });
      const t = text(x.text, 600);
      if (!t) throw new Error(no + ' belum ada pertanyaannya.');
      if (options.length < 2) throw new Error(no + ' perlu minimal 2 pilihan jawaban.');
      if (correct < 0) throw new Error(no + ' belum ditandai jawaban benarnya.');
      return { text: t, options, correct, time: Math.min(300, Math.max(5, Number(x.time) || 20)), note: text(x.note, 1000) };
    });
    return { title, questions };
  }

  function createGame(rawQuiz, onChange) {
    const quiz = cleanQuiz(rawQuiz);
    const players = new Map();
    let phase = 'lobby', qi = -1, endAt = 0, startAt = 0, timer = null, seq = 0;

    const go = (p, ms, next) => {
      clearTimeout(timer);
      phase = p;
      endAt = ms ? Date.now() + ms : 0;
      if (ms) timer = setTimeout(next, ms);
      onChange();
    };
    const ranked = () => [...players.values()].sort((a, b) => b.score - a.score || a.seq - b.seq);
    const reveal = () => {
      const q = quiz.questions[qi];
      for (const p of players.values()) {
        const a = p.answers[qi];
        p.gain = a && a.choice === q.correct ? Math.round(1000 * (1 - a.ms / (q.time * 1000) / 2)) : 0;
        p.score += p.gain;
        if (p.gain) p.right++;
      }
      go('reveal');
    };
    const ask = () => { startAt = Date.now(); const s = quiz.questions[qi].time; go('question', s * 1000, reveal); };
    const answered = () => { let n = 0; for (const p of players.values()) if (p.answers[qi]) n++; return n; };

    return {
      join(name) {
        name = text(name, 20);
        if (!name) throw new Error('Isi nama dulu.');
        if (phase === 'end') throw new Error('Kuis ini sudah selesai.');
        if (players.size >= MAX_PLAYERS) throw new Error('Ruang kuis sudah penuh.');
        const used = new Set([...players.values()].map(p => p.name.toLowerCase()));
        if (used.has(name.toLowerCase())) throw new Error('Nama itu sudah dipakai. Coba nama lain.');
        const id = 'p' + (++seq);
        players.set(id, { id, seq, name, score: 0, gain: 0, right: 0, answers: [] });
        onChange();
        return id;
      },
      has: id => players.has(id),
      host(type, id) {
        if (type === 'next') {
          if (phase === 'lobby' && !players.size) throw new Error('Belum ada peserta.');
          if (phase === 'reveal') go(qi + 1 < quiz.questions.length ? 'board' : 'end');
          else if (phase === 'lobby' || phase === 'board') { qi++; go('ready', READY_MS, ask); }
          else if (phase === 'question') { clearTimeout(timer); reveal(); }
        } else if (type === 'kick' && phase === 'lobby') { players.delete(id); onChange(); }
        else if (type === 'end' && phase !== 'end') {
          if (phase === 'question') { clearTimeout(timer); reveal(); }
          go('end');
        }
      },
      answer(id, choice, question) {
        const p = players.get(id);
        if (!p || phase !== 'question' || question !== qi || p.answers[qi]) return;
        if (!Number.isInteger(choice) || choice < 0 || choice >= quiz.questions[qi].options.length) return;
        p.answers[qi] = { choice, ms: Math.min(Date.now() - startAt, quiz.questions[qi].time * 1000) };
        if (answered() === players.size) { clearTimeout(timer); reveal(); } else onChange();
      },
      // id kosong = tampilan host. Kunci jawaban baru dikirim setelah waktu habis.
      view(id) {
        const q = quiz.questions[qi], shown = phase === 'reveal';
        const v = { phase, title: quiz.title, count: players.size, qi, total: quiz.questions.length, left: endAt ? Math.max(0, endAt - Date.now()) : 0 };
        if (q && ['ready', 'question', 'reveal'].includes(phase)) {
          v.q = { text: q.text, time: q.time };
          if (phase !== 'ready') v.q.options = q.options;
          if (shown) { v.q.correct = q.correct; v.q.note = q.note; }
        }
        if (id) {
          const p = players.get(id);
          if (!p) return { phase: 'gone' };
          const a = p.answers[qi];
          v.me = { name: p.name, score: p.score, gain: p.gain, right: p.right, choice: a ? a.choice : null };
          if (['reveal', 'board', 'end'].includes(phase)) v.me.rank = ranked().indexOf(p) + 1;
        } else {
          v.answered = q ? answered() : 0;
          const slim = p => ({ id: p.id, name: p.name, score: p.score, gain: p.gain, right: p.right });
          if (phase === 'lobby') v.players = [...players.values()].map(p => ({ id: p.id, name: p.name }));
          if (phase === 'board') v.top = ranked().slice(0, 5).map(slim);
          if (phase === 'end') {
            v.results = ranked().map(slim);
            v.stats = quiz.questions.map((x, i) => {
              const all = [...players.values()].filter(p => p.answers[i]);
              return { text: x.text, right: all.filter(p => p.answers[i].choice === x.correct).length, n: players.size, played: i <= qi && (i < qi || all.length > 0) };
            }).filter(x => x.played);
          }
          if (shown) v.tally = q.options.map((_, i) => [...players.values()].filter(p => p.answers[qi] && p.answers[qi].choice === i).length);
        }
        return v;
      },
      stop() { clearTimeout(timer); }
    };
  }
  const api = { createGame, cleanQuiz };
  if (typeof module !== 'undefined') module.exports = api; else root.WQ = api;
})(typeof self !== 'undefined' ? self : this);
