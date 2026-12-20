/* ============================================================
   db.js — SEMUA akses data aplikasi ada di file ini.  (versi 2)
   Mode Firebase : jika firebase-config.js sudah diisi.
   Mode Demo     : jika belum (data disimpan di browser ini saja).

   Struktur Realtime Database (versi 2 — dipecah agar ringan):
     guru                       identitas guru
     admins/{uid}: true         akun yang boleh jadi guru (diisi manual di konsol)
     students/{id}              {id, nama}
     tasks/{id}                 ringkasan tugas (judul, mapel, durasi, n, npg, aktif, at)  — guru
     tasksoal/{id}              isi soal lengkap                                            — guru
     active/{id}                ringkasan tugas yang diaktifkan                             — siswa
     activesoal/{id}            isi soal tugas yang diaktifkan                              — siswa
     hasil/{sid}/{tid}          RINGKASAN hasil (skor, status, waktu) — kecil
     jawaban/{sid}/{tid}        isi jawaban siswa + skor per soal (hanya guru yang membaca)

   Data versi 1 (soal & jawaban menyatu) dimigrasi otomatis
   saat guru membuka dasbor untuk pertama kali.
   ============================================================ */
const DB = (() => {
  const cfg  = window.FIREBASE_CONFIG || {};
  const live = !!cfg.apiKey && !/^ISI/.test(cfg.apiKey) && typeof firebase !== 'undefined';

  /* ---------- alat bantu ---------- */
  const list   = o => o ? Object.values(o) : [];
  const clean  = x => x == null ? null : JSON.parse(JSON.stringify(x)); // buang undefined
  const byNama = (a, b) => String(a.nama).localeCompare(b.nama);
  const byTs   = (a, b) => (a.ts || 0) - (b.ts || 0);
  const isPg   = q => (q.t || 'pg') === 'pg';
  const toArr  = o => {                     // Firebase kadang mengembalikan array sebagai objek
    if (Array.isArray(o)) return o;
    if (!o) return [];
    const ks = Object.keys(o).map(Number).filter(k => k >= 0);
    return Array.from({ length: ks.length ? Math.max(...ks) + 1 : 0 }, (_, i) => o[i] ?? '');
  };
  const normSoal = s => {
    s = Array.isArray(s) ? s : list(s);
    s.forEach(q => { if (q.o && !Array.isArray(q.o)) q.o = list(q.o); });
    return s;
  };
  const SC = {};                            // cache soal (juga menampung data versi 1)
  const stripSoal = t => { const { soal, ...m } = t; return m; };
  const withCount = (t, soal) => ({ ...stripSoal(t), n: soal.length, npg: soal.filter(isPg).length });
  const fixMeta = t => {                    // pastikan ringkasan tugas selalu punya n & npg
    if (t.soal != null) { const s = normSoal(t.soal); SC[t.id] = s; t.n = s.length; t.npg = s.filter(isPg).length; delete t.soal; }
    t.n = t.n || 0; if (t.npg == null) t.npg = t.n;
    return t;
  };
  const ringkas = r => { const { jw, kor, ...s } = r; return s; };

  /* ---------- penyimpanan: st.get / st.set / st.upd ---------- */
  let st, auth, ready = Promise.resolve(), isGuruSess = false;

  if (live) {
    firebase.initializeApp(cfg);
    auth = firebase.auth();
    const db = firebase.database();
    // tunggu Firebase selesai memulihkan sesi login yang tersimpan
    ready = new Promise(r => { const off = auth.onAuthStateChanged(() => { off(); r(); }); });
    st = {
      get: async p => (await db.ref(p).get()).val(),
      set: (p, v) => db.ref(p).set(clean(v)),
      upd: o => db.ref().update(clean(o))        // o = {"jalur/a": nilai, "jalur/b": null}
    };
  } else {
    const K = 'rb_demo';
    const seed = () => {
      const id = () => Math.random().toString(36).slice(2, 9);
      const T = { students: {}, tasks: {}, tasksoal: {}, active: {}, activesoal: {}, hasil: {}, jawaban: {}, guru: {}, gpw: 'guru123' };
      ['Ahmad Fauzi', 'Bunga Lestari', 'Citra Dewi', 'Dimas Pratama'].forEach(n => { const i = id(); T.students[i] = { id: i, nama: n }; });
      const mk = () => [
        { judul: 'Daur Air', mapel: 'IPAS', durasi: 10, soal: [
          { q: 'Penguapan air laut disebabkan oleh…', o: ['Angin', 'Panas matahari', 'Bulan', 'Awan'], k: 1 },
          { q: 'Uap air yang mendingin menjadi…', o: ['Hujan', 'Embun', 'Awan', 'Es'], k: 2 },
          { t: 'is', q: 'Air yang berubah menjadi uap disebut…', k: 'menguap' },
          { t: 'ur', q: 'Jelaskan proses terjadinya hujan!', k: 'Penguapan, kondensasi, presipitasi' }] },
        { judul: 'Pecahan', mapel: 'Matematika', durasi: 10, soal: [
          { q: '1/2 + 1/4 = …', o: ['2/6', '3/4', '1/6', '2/4'], k: 1 }] }];
      mk().forEach((t, k) => {
        const i = id(), m = { ...withCount(t, t.soal), id: i, aktif: true, ts: k, at: Date.now() };
        T.tasks[i] = m; T.tasksoal[i] = t.soal; T.active[i] = m; T.activesoal[i] = t.soal;
      });
      return T;
    };
    let T = JSON.parse(localStorage.getItem(K) || 'null') || seed();
    const save = () => localStorage.setItem(K, JSON.stringify(T));
    const put = (p, v) => {
      const k = p.split('/').filter(Boolean); let n = T;
      for (const x of k.slice(0, -1)) { if (n[x] == null) { if (v == null) return; n[x] = {}; } n = n[x]; }
      const l = k[k.length - 1]; v == null ? delete n[l] : n[l] = clean(v);
    };
    st = {
      get: async p => { let n = T; for (const x of p.split('/').filter(Boolean)) n = n?.[x]; return clean(n) ?? null; },
      set: async (p, v) => { put(p, v); save(); },
      upd: async o => { for (const p in o) put(p, o[p]); save(); }
    };
    st.demoPw = { get: () => T.gpw || 'guru123', set: v => { T.gpw = v; save(); } };
  }

  /* ---------- sesi ---------- */
  // Siswa memakai login anonim (tanpa password); guru memakai email + password.
  const asSiswa = async () => {
    if (!live) return;
    await ready; isGuruSess = false;
    if (!auth.currentUser || !auth.currentUser.isAnonymous) { await auth.signOut(); await auth.signInAnonymously(); }
  };

  /* ---------- antrean kirim hasil (aman saat sinyal putus) ---------- */
  // Satu entri antrean = { s: ringkasan hasil, j: jawaban, t: waktu masuk antrean }
  const QK = 'rb_q', timeout = (p, ms) => Promise.race([p, new Promise((_, j) => setTimeout(() => j(new Error('timeout')), ms))]);
  const kirim = e => st.upd({
    [`hasil/${e.s.sid}/${e.s.tid}`]:   e.s,
    [`jawaban/${e.s.sid}/${e.s.tid}`]: { jw: e.j }
  });
  let flushing = null;
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      let q = []; try { q = JSON.parse(localStorage.getItem(QK) || '[]'); } catch (e) {}
      const sisa = [];
      for (let e of q) {
        if (!e.s) { const { jw, kor, ...s } = e; e = { s, j: jw, t: Date.now() }; }   // format antrean versi 1
        try { await timeout(kirim(e), 8000); }
        catch (err) {
          if (err.code === 'PERMISSION_DENIED') {
            // DITOLAK bisa berarti "sudah pernah terkirim" ATAU "tugas sudah ditutup guru".
            let ada = false;
            try { ada = (await timeout(st.get(`hasil/${e.s.sid}/${e.s.tid}`), 6000)) != null; } catch (x) {}
            if (ada) continue;                                  // memang sudah terkirim
            if (Date.now() - (e.t || 0) > 14 * 864e5) continue; // terlalu lama menunggu → dibuang
          }
          sisa.push(e);                                         // belum terkirim → coba lagi nanti
        }
      }
      localStorage.setItem(QK, JSON.stringify(sisa));
      return !sisa.length;
    })().finally(() => { flushing = null; });
    return flushing;
  }

  /* ---------- migrasi data versi 1 → versi 2 (dijalankan guru, otomatis) ---------- */
  async function migrasi(legT, legH) {
    const o = {};
    legT.forEach(t => {
      const soal = normSoal(t.soal), m = withCount(t, soal);
      m.at = t.at || (t.ts > 1e12 ? t.ts : Date.now());
      o['tasks/' + t.id] = m; o['tasksoal/' + t.id] = soal;
      if (t.aktif) { o['active/' + t.id] = m; o['activesoal/' + t.id] = soal; }
    });
    legH.forEach(r => {
      o[`hasil/${r.sid}/${r.tid}`]   = ringkas(r);
      o[`jawaban/${r.sid}/${r.tid}`] = { jw: toArr(r.jw), kor: r.kor && Object.keys(r.kor).length ? r.kor : null };
    });
    const ks = Object.keys(o);
    for (let i = 0; i < ks.length; i += 60) {
      const part = {}; ks.slice(i, i + 60).forEach(k => part[k] = o[k]);
      await st.upd(part);
    }
    return legT.length + legH.length;
  }

  /* ---------- API yang dipakai app.js ---------- */
  return {
    live,
    isGuru: () => isGuruSess,
    flush,

    // ===== Siswa =====
    async loadPublic() {                       // daftar siswa + ringkasan tugas aktif (ringan)
      await asSiswa();
      const [a, b] = await Promise.all([st.get('students'), st.get('active')]);
      return { students: list(a).sort(byNama), tasks: list(b).map(fixMeta).sort(byTs), results: [], guru: {} };
    },
    async tasksAktif()      { return list(await st.get('active')).map(fixMeta).sort(byTs); },
    async hasilSiswa(sid)   { return list(await st.get('hasil/' + sid)).map(ringkas); },
    async soalAktif(id) {                      // soal diunduh hanya saat siswa menekan "Kerjakan"
      const s = await st.get('activesoal/' + id);
      return s ? normSoal(s) : (SC[id] || null);
    },
    async submit(r, jw) {                      // simpan hasil; true jika sudah terkirim
      let q = []; try { q = JSON.parse(localStorage.getItem(QK) || '[]'); } catch (e) {}
      q.push({ s: r, j: jw, t: Date.now() });
      localStorage.setItem(QK, JSON.stringify(q));
      return flush();
    },

    // ===== Guru: sesi =====
    async guruLogin(email, pass) {             // true | false | 'bukan-guru'
      if (!live) return pass === st.demoPw.get() && (isGuruSess = true);
      try {
        await ready;
        const c = await auth.signInWithEmailAndPassword(email, pass);
        if (await st.get('admins/' + c.user.uid) !== true) { await auth.signOut(); return 'bukan-guru'; }
        return isGuruSess = true;
      } catch (e) { return false; }
    },
    async logout() { isGuruSess = false; if (live) await auth.signOut(); },
    async gantiPw(lama, baru) {
      try {
        if (!live) { if (lama !== st.demoPw.get()) return false; st.demoPw.set(baru); return true; }
        const u = auth.currentUser;
        await u.reauthenticateWithCredential(firebase.auth.EmailAuthProvider.credential(u.email, lama));
        await u.updatePassword(baru); return true;
      } catch (e) { return false; }
    },
    async test() {
      try {
        const t = Date.now(); await ready;
        if (live && !auth.currentUser) await asSiswa();
        await st.get('students'); return { ok: true, ms: Date.now() - t };
      } catch (e) { return { ok: false, err: e.code || e.message }; }
    },

    // ===== Guru: data =====
    async loadAll() {                          // hanya ringkasan: tidak ada isi soal & jawaban
      const [a, b, c, d] = await Promise.all([st.get('students'), st.get('tasks'), st.get('hasil'), st.get('guru')]);
      const rawT = list(b), rawH = [];
      list(c).forEach(x => list(x).forEach(r => rawH.push(r)));
      let migrated = 0;
      const legT = rawT.filter(t => t.soal != null), legH = rawH.filter(r => r.jw != null);
      if (legT.length || legH.length) { try { migrated = await migrasi(legT, legH); } catch (e) { console.warn('Migrasi gagal', e); } }
      return {
        students: list(a).sort(byNama), tasks: rawT.map(fixMeta).sort(byTs), results: rawH.map(ringkas), migrated,
        guru: { nama: '', nip: '', jabatan: '', ...(d || {}) }
      };
    },
    async soalGuru(id, segar) {                // isi soal satu tugas (diunduh saat diperlukan)
      if (!segar && SC[id]) return SC[id];
      const s = await st.get('tasksoal/' + id);
      return s ? (SC[id] = normSoal(s)) : (SC[id] || []);
    },
    async jawaban(sid, tid) {                  // isi jawaban satu siswa untuk satu tugas
      let x = await st.get(`jawaban/${sid}/${tid}`);
      if (!x) { const h = await st.get(`hasil/${sid}/${tid}`); if (h && h.jw != null) x = { jw: h.jw, kor: h.kor }; } // data versi 1
      x = x || {};
      return { jw: toArr(x.jw), kor: x.kor || {} };
    },
    saveGuru:     g => st.set('guru', g),
    saveStudent:  s => st.set('students/' + s.id, s),
    saveStudents: a => st.upd(Object.fromEntries(a.map(s => ['students/' + s.id, s]))),
    deleteStudent: id => st.upd({ ['students/' + id]: null, ['hasil/' + id]: null, ['jawaban/' + id]: null }),
    saveTask(t, soal) {                        // simpan tugas baru / hasil edit
      SC[t.id] = soal;
      const m = withCount(t, soal), o = { ['tasks/' + t.id]: m, ['tasksoal/' + t.id]: soal };
      if (t.aktif) { o['active/' + t.id] = m; o['activesoal/' + t.id] = soal; }
      else { o['active/' + t.id] = null; o['activesoal/' + t.id] = null; }
      return st.upd(o);
    },
    async setAktif(t, on) {                    // aktif / nonaktifkan tanpa mengirim ulang soal bila tidak perlu
      if (!on) return st.upd({ ['tasks/' + t.id + '/aktif']: false, ['active/' + t.id]: null, ['activesoal/' + t.id]: null });
      const soal = await this.soalGuru(t.id, true);
      if (!soal.length) throw new Error('soal tidak ditemukan');
      const m = { ...withCount(t, soal), aktif: true, at: t.at || Date.now() };
      return st.upd({ ['tasks/' + t.id]: m, ['active/' + t.id]: m, ['activesoal/' + t.id]: soal });
    },
    nonaktifkan(ids) {
      const o = {}; ids.forEach(i => { o[`tasks/${i}/aktif`] = false; o['active/' + i] = null; o['activesoal/' + i] = null; });
      return st.upd(o);
    },
    deleteTask(id, sids) {
      delete SC[id];
      const o = { ['tasks/' + id]: null, ['tasksoal/' + id]: null, ['active/' + id]: null, ['activesoal/' + id]: null };
      sids.forEach(s => { o[`hasil/${s}/${id}`] = null; o[`jawaban/${s}/${id}`] = null; }); return st.upd(o);
    },
    clearTask(id, sids) {
      const o = {}; sids.forEach(s => { o[`hasil/${s}/${id}`] = null; o[`jawaban/${s}/${id}`] = null; }); return st.upd(o);
    },
    resetAll(ids) {
      const o = { hasil: null, jawaban: null };
      ids.forEach(i => { o[`tasks/${i}/aktif`] = false; o['active/' + i] = null; o['activesoal/' + i] = null; }); return st.upd(o);
    },
    saveHasil(r, jw, kor) {                    // dipakai saat guru mengoreksi
      const s = ringkas(r);
      return st.upd({
        [`hasil/${s.sid}/${s.tid}`]:   s,
        [`jawaban/${s.sid}/${s.tid}`]: { jw, kor: kor && Object.keys(kor).length ? kor : null }
      });
    }
  };
})();
