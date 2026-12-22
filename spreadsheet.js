// Membaca soal dari .xlsx, .csv, atau sel yang ditempel. Semua diproses di browser, file tidak diunggah.
(function (root) {
  const MAX = 100, clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

  async function unzip(buf) {
    const d = new DataView(buf), u = new Uint8Array(buf), out = {};
    let e = u.length - 22;
    while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('File Excel ini tidak bisa dibaca.');
    let p = d.getUint32(e + 16, true);
    for (let n = d.getUint16(e + 10, true); n--;) {
      const method = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), off = d.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl));
      const start = off + 30 + d.getUint16(off + 26, true) + d.getUint16(off + 28, true), data = u.subarray(start, start + size);
      out[name.replace(/^\//, '')] = async () => {
        if (!method) return new TextDecoder().decode(data);
        if (typeof DecompressionStream === 'undefined') throw new Error('Browser ini terlalu lama untuk file Excel. Simpan sebagai CSV, atau perbarui browser.');
        return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      };
      p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return out;
  }
  const xml = s => new DOMParser().parseFromString(s, 'application/xml');
  const all = (n, t) => [...n.getElementsByTagNameNS('*', t)];
  // Teks sel, tanpa panduan fonetik
  const textOf = n => all(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');

  async function xlsxSheets(buf) {
    const z = await unzip(buf);
    if (!z['xl/workbook.xml']) throw new Error('File Excel ini tidak bisa dibaca.');
    const shared = z['xl/sharedStrings.xml'] ? all(xml(await z['xl/sharedStrings.xml']()), 'si').map(textOf) : [];
    const rel = {};
    for (const r of all(xml(await z['xl/_rels/workbook.xml.rels']()), 'Relationship')) rel[r.getAttribute('Id')] = r.getAttribute('Target');
    const sheets = [];
    for (const s of all(xml(await z['xl/workbook.xml']()), 'sheet')) {
      const id = [...s.attributes].find(a => a.localName === 'id' && a.prefix), t = id && rel[id.value];
      const f = t && z[t.startsWith('/') ? t.slice(1) : 'xl/' + t];
      if (!f) continue;
      const rows = [];
      for (const r of all(xml(await f()), 'row')) {
        const cells = [];
        for (const c of all(r, 'c')) {
          let k = 0;
          for (const ch of (c.getAttribute('r') || '').replace(/\d/g, '')) k = k * 26 + ch.charCodeAt(0) - 64;
          k = k ? k - 1 : cells.length;
          const type = c.getAttribute('t'), v = all(c, 'v')[0]?.textContent ?? '';
          cells[k] = type === 's' ? shared[+v] : type === 'inlineStr' ? textOf(c) : type === 'b' ? (v === '1' ? 'Benar' : 'Salah') : type === 'e' ? '' : type === 'str' || v === '' ? v : String(+(+v).toPrecision(15));
        }
        rows.push({ no: +r.getAttribute('r') || rows.length + 1, cells });
      }
      sheets.push(rows);
    }
    return sheets;
  }

  function delimited(t) {
    t = t.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    let sep, m;
    if (m = /^sep=(.)\n/.exec(t)) { sep = m[1]; t = t.slice(m[0].length); }
    else { const l = t.split('\n').find(x => /soal|pertanyaan|question/i.test(x)) || t.split('\n')[0]; sep = ['\t', ';', ','].sort((a, b) => l.split(b).length - l.split(a).length)[0]; }
    const rows = []; let row = [], cell = '', q = false;
    const endRow = () => { row.push(cell); rows.push({ no: rows.length + 1, cells: row }); row = []; cell = ''; };
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += c; i++; } else q = false; } else cell += c; }
      else if (c === '"' && !cell) q = true;
      else if (c === sep) { row.push(cell); cell = ''; }
      else if (c === '\n') endRow();
      else cell += c;
    }
    if (cell || row.length) endRow();
    return rows;
  }

  const HEAD = [
    ['text', /^(pertanyaan|soal|question|teks soal|isi soal)$/], ['answer', /^(jawaban|jawaban benar|kunci|kunci jawaban|answer|correct answer|correct)$/],
    ['time', /^(waktu|durasi|time|time limit)\b/], ['note', /^(pembahasan|penjelasan|explanation)$/]
  ];
  function columns(cells) {
    const col = { options: [] };
    Array.from(cells, clean).forEach((h, i) => {
      h = h.toLowerCase().replace(/\s+[-–—]\s.*$/, '').replace('(s)', '').replace(/[.:*]+$/, ''); // termasuk judul kolom template Kahoot
      const o = /^(?:pilihan|opsi|option|jawaban|answer)?\s*([a-f1-6])$/.exec(h);
      if (o) { const k = /\d/.test(o[1]) ? o[1] - 1 : o[1].charCodeAt(0) - 97; col.options[k] ??= i; return; }
      for (const [k, re] of HEAD) if (col[k] == null && re.test(h)) { col[k] = i; break; }
    });
    return col.text != null && col.answer != null ? col : null;
  }

  // Hasil: { questions, errors: [pesan per baris] }. Baris bermasalah tidak pernah ditebak.
  function toQuestions(rows) {
    let at = -1, col = null;
    for (let i = 0; i < Math.min(rows.length, 15) && !col; i++) if (col = columns(rows[i].cells)) at = i;
    if (!col) return null;
    const questions = [], errors = [];
    for (const { no, cells } of rows.slice(at + 1)) {
      const get = k => k == null ? '' : clean(cells[k]);
      const text = get(col.text), key = get(col.answer), raw = Array.from({ length: 6 }, (_, k) => get(col.options[k]));
      if (!text && !key && !raw.some(Boolean)) continue;
      const bad = m => errors.push('Baris ' + no + ': ' + m);
      if (!text) { bad('pertanyaan kosong.'); continue; }
      if (raw[5]) { bad('pilihan lebih dari lima, maksimal sampai E.'); continue; }
      let options = raw.slice(0, 5);
      if (!options.some(Boolean) && /^(benar|salah|true|false)$/i.test(key)) options = ['Benar', 'Salah'];
      const tf = options[0] === 'Benar' && options[1] === 'Salah' && !raw.some(Boolean);
      if (options.filter(Boolean).length < 2) { bad('pilihan jawaban kurang dari dua.'); continue; }
      if (!key) { bad('jawaban benar kosong.'); continue; }
      const low = key.toLowerCase();
      let correct = -1;
      if (tf) correct = /^(benar|true)$/.test(low) ? 0 : 1;
      else {
        const same = options.map((o, i) => o.toLowerCase() === low ? i : -1).filter(i => i >= 0);
        const letter = /^([a-e])[.)]?$/.exec(low);
        if (letter) correct = letter[1].charCodeAt(0) - 97;
        else if (same.length) correct = same.length === 1 ? same[0] : -1;
        else if (/^[1-5]$/.test(low)) correct = low - 1;
      }
      if (!tf && /^[1-5]\s*[,;]\s*[1-5]/.test(low)) { bad('jawaban benar lebih dari satu, hanya satu yang didukung.'); continue; }
      if (correct < 0 || !options[correct]) { bad('jawaban "' + key.slice(0, 40) + '" tidak cocok dengan pilihan mana pun.'); continue; }
      if (text.length > 600) { bad('pertanyaan lebih dari 600 karakter.'); continue; }
      if (options.some(o => o.length > 200)) { bad('ada pilihan lebih dari 200 karakter.'); continue; }
      if (questions.length >= MAX) { errors.push('Mulai baris ' + no + ' tidak dimasukkan karena maksimal ' + MAX + ' soal per kuis.'); break; }
      const note = get(col.note);
      if (note.length > 1000) errors.push('Baris ' + no + ': pembahasan dipotong menjadi 1.000 karakter.');
      while (options.length > 2 && !options[options.length - 1]) options.pop();
      const secs = parseInt(get(col.time), 10);
      questions.push({ text, options, correct, time: secs ? Math.min(300, Math.max(5, secs)) : 20, note: note.slice(0, 1000) });
    }
    return { questions, errors };
  }
  const NOHEAD = 'Judul kolom tidak ditemukan. Baris pertama perlu memuat: Pertanyaan, A, B, C, D, E, Jawaban.';

  async function readFile(file) {
    if (file.size > 5e6) throw new Error('File terlalu besar, maksimal 5 MB.');
    const buf = await file.arrayBuffer(), b = new Uint8Array(buf);
    if (b[0] === 0xD0 && b[1] === 0xCF) throw new Error('Format .xls lama atau file berkata sandi belum bisa dibaca. Simpan ulang sebagai .xlsx tanpa kata sandi.');
    let sheets;
    if (b[0] === 0x50 && b[1] === 0x4B) sheets = await xlsxSheets(buf);
    else { let t; try { t = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { t = new TextDecoder('windows-1252').decode(b); } sheets = [delimited(t)]; }
    for (const s of sheets) { const r = toQuestions(s); if (r) return r; }
    throw new Error(NOHEAD);
  }
  const readText = t => { const r = toQuestions(delimited(t)); if (!r) throw new Error(NOHEAD); return r; };
  root.WQSheet = { readFile, readText };
})(self);
