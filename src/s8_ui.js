
    // ═══════════════════════════════════════════════════════ TAMPILAN DUA PANEL ══
    const ACT_LABEL = { PEMBATALAN: 'Pembatalan', SATU_KE_SATU: 'Revisi Satu ke Satu', SATU_KE_BANYAK: 'Revisi Satu ke Banyak' };
    const KIND_LABEL = { program: 'Program', kegiatan: 'Kegiatan', kro: 'KRO', ro: 'RO', komponen: 'Komponen', sub: 'Sub komponen',
                         akun: 'Akun', judul: 'Subjudul detail', item: 'Item detail' };
    const LINE_CLASS = { COCOK: 'ok', COCOK_AKUN: 'ok', TANPA_PASANGAN: '', NOL: '', NONE: '',
                         SELISIH: 'warn', MELEBIHI_AKUN: 'warn', PINDAH_MAK: 'warn', MAK_TIDAK_LENGKAP: 'warn',
                         SELISIH_RAGU: 'warn', MIRIP_RAGU: 'warn', BERBAGI: 'warn', ITEM_HILANG: 'warn', AKUN_KURANG: 'bad', AKUN_KOSONG: 'bad', MAK_TIDAK_ADA: 'bad', AKUN_NP: 'bad' };
    const STATUS_UI = { ok: { symbol: '✓', label: 'Sesuai' }, warn: { symbol: '!', label: 'Perlu dicek' }, bad: { symbol: '×', label: 'Melebihi pagu akun' } };
    const CHIP_LABEL = { BATAL: 'Potensi batal', PECAH: 'Revisi 1→banyak', REVISI: 'Revisi 1→1', CEK: 'Cek manual', TETAP: 'Tetap' };
    const TAG_LABEL = { BATAL: 'Batal', PECAH: '1→banyak', REVISI: 'Revisi 1→1', CEK: 'Cek', TETAP: 'Sesuai', NONE: '' };
    // Menyimpan ke SiRUP diizinkan pengguna per klik: Terapkan → periksa
    // sebelum → sesudah + alasan → "Simpan ke SiRUP" (lihat s7b_write).
    const WRITE_ENABLED = true;
    let hoverTimer = null;
    let io = null;
    let prevOverflow = '';
    const $ = (sel) => document.querySelector('#srx-ws ' + sel);

    function injectStyles() {
        if (document.getElementById('srx-style')) return;
        const el = document.createElement('style');
        el.id = 'srx-style';
        el.textContent = CSS;
        (document.head || document.documentElement).appendChild(el);
    }

    function injectButton() {
        if (document.getElementById('srx-fab') || !document.body) return;
        const b = document.createElement('button');
        b.id = 'srx-fab';
        b.type = 'button';
        b.title = APP_TITLE + ' v' + APP_VERSION + ': sanding RKA-K/L / FA Detail dengan paket terumumkan';
        b.textContent = '⇆ ' + APP_TITLE;
        b.addEventListener('click', openWorkspace);
        document.body.appendChild(b);
    }

    // ─── Membuka SiRUP di tab baru dengan tahun yang benar ───────────────────
    // Formulir revisi SiRUP memuat paket menurut "Pilih Tahun" yang tersimpan di
    // sessionStorage tab. Tab yang dibuka lewat window.open mendapat salinan
    // sessionStorage tab ini, jadi tahun paket dipasang sebentar sebelum tab
    // dibuka, lalu nilai asli dikembalikan supaya tab ini tidak berubah.
    let yearRestore = null;                 // { orig, timer } selama tahun asli belum dikembalikan
    function restoreYear() {
        if (!yearRestore) return;
        clearTimeout(yearRestore.timer);
        try {
            if (yearRestore.orig == null) sessionStorage.removeItem('selected-year-storage');
            else sessionStorage.setItem('selected-year-storage', yearRestore.orig);
        } catch (e) { /* abaikan */ }
        yearRestore = null;
    }
    function openSirup(path, tahun) {
        const KEY = 'selected-year-storage';
        try {
            // Tahun asli dicatat sekali saja: tombol kedua yang ditekan sebelum
            // pemulihan tidak boleh menganggap tahun sementara sebagai aslinya.
            const orig = yearRestore ? yearRestore.orig : sessionStorage.getItem(KEY);
            if (yearRestore) clearTimeout(yearRestore.timer);
            yearRestore = { orig, timer: 0 };
            const st = orig ? JSON.parse(orig) : { state: {}, version: 0 };
            st.state = Object.assign({}, st.state, { selectedYear: String(tahun) });
            sessionStorage.setItem(KEY, JSON.stringify(st));
        } catch (e) { /* tanpa sessionStorage: tab baru memakai tahun bawaan */ }
        let w = null;
        try { w = window.open(location.origin + path, '_blank'); } catch (e) { w = null; }
        if (!w) { restoreYear(); return null; }
        if (yearRestore) yearRestore.timer = setTimeout(restoreYear, 1500);
        return w;
    }
    const POPUP_BLOCKED = 'Browser memblokir tab baru (pop-up). Izinkan pop-up untuk pengadaan.inaproc.id ' +
                          '(ikon di ujung kanan kolom alamat), lalu tekan tombolnya lagi.';

    function revisionPath(p, act, pil) {
        if (p.jenis === 'PENYEDIA') {
            if (pil && pil.isMultiYears) return null;          // tahun jamak punya formulir tersendiri
            return `/sirup/rup/penyedia/${encodeURIComponent(p.id)}/revision?revisi=${act}`;
        }
        if (act === 'SATU_KE_SATU') return `/sirup/rup/swakelola/${encodeURIComponent(p.id)}/revision`;
        return null;
    }

    function listPath(p) {
        return p.jenis === 'PENYEDIA' ? '/sirup/rup/penyedia' : '/sirup/rup/swakelola';
    }

    // Pengumuman tetap dilakukan pengguna di daftar paket SiRUP; tool hanya membuka paketnya.
    function bukaUmumkan(p) {
        return openSirup(`${listPath(p)}?search=${encodeURIComponent(p.id)}&page=1`, p.tahun);
    }

    // Paket satker yang tidak ada di daftar kelola akun ini: bagi PPK berarti milik PPK lain;
    // bagi KPA, SiRUP tidak menampilkannya dan sebabnya tidak diketahui.
    const ketLain = () => (jenisPeran(ctx.role) === 'PPK'
        ? { tag: 'PPK lain', sendiri: 'milik akun ini', hitung: 'milik PPK lain', tip: 'Paket ini hanya bisa direvisi atau dibatalkan oleh PPK pemiliknya' }
        : { tag: 'Hanya di daftar publik', sendiri: 'ada di daftar akun ini', hitung: 'hanya ada di daftar publik satker', tip: 'Paket satker ini sudah terumumkan, tetapi SiRUP tidak menampilkannya di daftar kelola akun ini' });

    async function ensurePilihan(p) {
        if (state.pilihan.has(p.id)) return state.pilihan.get(p.id);
        const q = p.jenis === 'PENYEDIA' ? Q.pilihanPenyedia : Q.pilihanSwakelola;
        const f = p.jenis === 'PENYEDIA' ? 'rupPilihanRevisiPaketPenyedia' : 'rupPilihanRevisiPaketSwakelola';
        const node = await gql(q, { input: { id: p.id, tahunAnggaran: p.tahun }, withRealization: true }, f);
        const data = node.data || {};
        state.pilihan.set(p.id, data);
        return data;
    }

    // Antrean pemeriksaan opsi revisi untuk kartu yang terlihat.
    const pilQueue = [];
    let pilRunning = 0;
    function queuePilihan(id) {
        if (state.pilihan.has(id) || pilQueue.includes(id)) { updateCardButtons(id); return; }
        pilQueue.push(id);
        pumpPilihan();
    }
    function pumpPilihan() {
        while (pilRunning < 3 && pilQueue.length) {
            const id = pilQueue.shift();
            const p = state.rup.find(x => x.id === id);
            if (!p || p.milikLain) continue;
            pilRunning++;
            ensurePilihan(p).catch(() => null).then(() => {
                pilRunning--;
                updateCardButtons(id);
                pumpPilihan();
            });
        }
    }

    function blockedReason(pil, act) {
        if (!pil || !ACT_LABEL[act]) return '';
        const allowed = pil.allowedOptions || [];
        if (!allowed.includes(act)) return `${ACT_LABEL[act]} tidak tersedia untuk paket ini di SiRUP` + (pil.validationMessage ? ` (${pil.validationMessage})` : '');
        if (act === 'PEMBATALAN' && pil.cancelBlockedMessage) return pil.cancelBlockedMessage;
        return '';
    }

    function updateCardButtons(id) {
        const pil = state.pilihan.get(id);
        if (!pil) return;
        document.querySelectorAll(`#srx-ws .srx-card[data-id="${CSS_ID(id)}"]`).forEach(card => {
            card.querySelectorAll('button[data-act]').forEach(b => {
                const off = blockedReason(pil, b.dataset.act);
                b.disabled = !!off;
                b.title = off || b.dataset.tip || '';
            });
        });
        if (pop && pop.id === id) renderPop();
    }
    const signedNum = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + numTxt(Math.abs(v));
    const CSS_ID = (s) => String(s).replace(/["\\]/g, '\\$&');

    // ─── Kerangka ────────────────────────────────────────────────────────────
    let scrimAktif = null;                   // panel yang sedang terbuka

    // SiRUP (Next.js) bisa menggambar ulang isi body, terutama saat halaman lambat dimuat,
    // dan ikut membuang tombol serta panel yang terbuka. Elemen yang sama dipasang kembali,
    // jadi file dan isian di dalamnya tidak hilang.
    function pasangUlang() {
        injectStyles();
        if (scrimAktif && !scrimAktif.isConnected) document.body.appendChild(scrimAktif);
        if (!document.getElementById('srx-fab')) {
            injectButton();
            const fab = document.getElementById('srx-fab');
            if (fab && scrimAktif) fab.hidden = true;
        }
    }

    async function openWorkspace() {
        if (document.getElementById('srx-ws')) return;
        injectStyles();
        // Jendela melayang di atas SiRUP (tidak layar penuh). Ia membesar dari
        // tombol pembuka dan mengecil kembali ke tombol itu saat ditutup.
        const scrim = document.createElement('div');
        scrim.id = 'srx-scrim';
        const ws = document.createElement('div');
        ws.id = 'srx-ws';
        ws.setAttribute('role', 'dialog');
        ws.setAttribute('aria-modal', 'true');
        ws.setAttribute('aria-label', APP_TITLE);
        ws.innerHTML = `
<div class="srx-top">
  <span class="srx-brand">${esc(APP_TITLE)}<span class="srx-ver">v${APP_VERSION}</span></span>
  <span class="srx-satker" id="srx-satker">Membaca konteks login SiRUP…</span>
  <label class="srx-lbl">TA <select id="srx-year" aria-label="Tahun anggaran" disabled></select></label>
  <button type="button" class="srx-btn" data-srx-pick="srx-file" title="RKA-K/L per satker atau Laporan FA Detail (16 Segmen) dari SAKTI, Excel atau PDF">Pilih file…</button>
  <input type="file" id="srx-file" accept=".xlsx,.pdf" multiple hidden>
  <button type="button" class="srx-btn" data-srx-pick="srx-dir" title="Folder berisi file semua satker: file satker login dipilih otomatis">Pilih folder…</button>
  <input type="file" id="srx-dir" webkitdirectory hidden>
  <span class="srx-spacer"></span>
  <button type="button" class="srx-btn" id="srx-baru-open" title="Usulan paket baru dari akun RKA yang belum punya paket">Paket baru</button>
  <button type="button" class="srx-btn" id="srx-sync-open" title="Sesuaikan PKKR dengan RKA dan Struktur Anggaran dengan paket terumumkan">PKKR &amp; Struktur Anggaran</button>
  <button type="button" class="srx-btn" id="srx-export" disabled title="Unduh usulan per paket (.xlsx)">Unduh usulan</button>
  <button type="button" class="srx-x" id="srx-close" title="Tutup (Esc)" aria-label="Tutup">✕</button>
</div>
<div class="srx-filestat" id="srx-filestat" role="status"></div>
<div class="srx-panes">
  <section class="srx-pane" aria-label="Anggaran RKA-K/L">
    <div class="srx-phead">
      <input type="search" id="srx-q" aria-label="Cari kode atau uraian" placeholder="Cari kode atau uraian…">
      <label title="Sembunyikan akun dan item yang tidak perlu RUP (gaji, honor, perjalanan dinas, BPJS PPNPN, pajak, dst.)"><input type="checkbox" id="srx-hidenp" checked> Hanya pengadaan</label>
      <label><input type="checkbox" id="srx-hidedet"> Sampai akun</label>
      <label><input type="checkbox" id="srx-onlyrup"> Ada paket</label>
    </div>
    <div class="srx-ppk" id="srx-ppk" role="group" aria-label="Pilihan PPK untuk listrik, telepon, dan air" hidden></div>
    <div class="srx-pbody" id="srx-left"></div>
    <div class="srx-legend" id="srx-legend" hidden aria-label="Keterangan kolom Terumumkan">
      <span class="ok"><b>✓</b> Sesuai</span><span class="warn"><b>!</b> Perlu dicek</span><span class="bad"><b>×</b> Melebihi pagu</span>
      <span><b class="srx-cnt">3</b> Jumlah paket</span><span class="pair"><b>↔</b> Dugaan pasangan</span><span><b class="srx-kls">NP</b> Non-pengadaan</span>
    </div>
  </section>
  <section class="srx-pane" aria-label="Paket terumumkan di SiRUP">
    <div class="srx-phead" id="srx-rhead"></div>
    <div class="srx-pbody" id="srx-right"><div class="srx-status">Membaca konteks login SiRUP…</div></div>
  </section>
</div>
<div class="srx-pop" id="srx-pop" role="dialog" aria-modal="false" hidden></div>
<div class="srx-sheet" id="srx-sync" role="dialog" aria-modal="true" aria-label="Paket baru, Struktur Anggaran, dan PKKR" hidden></div>
<div class="srx-toast" id="srx-toast" role="status" hidden></div>
<div class="srx-foot">SiRUP hanya berubah lewat tombol "Simpan ke SiRUP", satu revisi, satu bagian, atau satu daftar paket per klik, setelah isinya Anda periksa.</div>`;
        scrim.appendChild(ws);
        document.body.appendChild(scrim);
        scrimAktif = scrim;
        const fab = document.getElementById('srx-fab');
        if (fab) {
            const f = fab.getBoundingClientRect();
            ws.style.transformOrigin = `${f.left + f.width / 2 - ws.offsetLeft}px ${f.top + f.height / 2 - ws.offsetTop}px`;
            fab.hidden = true;
        }
        void ws.offsetWidth;                        // pastikan keadaan awal (kecil) ter-render dulu
        requestAnimationFrame(() => scrim.classList.add('is-open'));
        prevOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = 'hidden';
        wireWorkspace(ws);
        scrim.addEventListener('mousedown', (e) => { if (e.target === scrim) closeWorkspace(); });
        renderLeft();
        if (ctx.satkerKode && state.rupTahun) {          // dibuka ulang: data masih ada
            renderTop();
            if (state.fileNote) setFileStatus(state.fileNote, state.rka && state.rka.warn.length ? 'warn' : 'ok');
            renderRight();
            return;
        }
        try {
            await detectContext();
        } catch (e) {
            $('#srx-satker').textContent = 'Konteks login tidak terbaca';
            $('#srx-right').innerHTML = `<div class="srx-status bad">${esc(e.message)}</div>`;
            return;
        }
        muatPilihanPpk();
        if (state.rka) classifyRka(state.rka);       // file dipilih sebelum satker terbaca
        renderTop();
        loadRupFor(ctx.tahun);
    }

    function closeWorkspace() {
        const scrim = document.getElementById('srx-scrim');
        if (!scrim || scrim.classList.contains('is-closing') || sedangSimpan()) return;
        closePop();
        scrimAktif = null;
        scrim.classList.add('is-closing');
        scrim.classList.remove('is-open');
        const done = () => {
            scrim.remove();
            const fab = document.getElementById('srx-fab');
            if (fab) fab.hidden = false;
        };
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduce) done(); else setTimeout(done, 260);
        document.documentElement.style.overflow = prevOverflow;
        document.removeEventListener('keydown', onKey, true);
        document.removeEventListener('mousedown', onDocDown, true);
        if (io) { io.disconnect(); io = null; }
        clearTimeout(hoverTimer);
    }

    function onKey(e) {
        if (e.key !== 'Escape' || !document.getElementById('srx-ws')) return;
        e.stopPropagation();
        if (pop && pop.busy) return;                       // tunggu jawaban SiRUP dulu
        if (pop) closePop(true);
        else if (sync.open) closeSync();
        else if (state.focus >= 0) setFocus(-1);
        else closeWorkspace();
    }

    // Klik di luar pop-up menutupnya.
    function onDocDown(e) {
        if (!pop || pop.busy) return;
        const el = document.getElementById('srx-pop');
        if (el && el.contains(e.target)) return;
        if (e.target.closest && e.target.closest('.srx-card button[data-act]')) return;
        closePop();
    }

    function wireWorkspace(ws) {
        $('#srx-close').addEventListener('click', closeWorkspace);
        ws.addEventListener('click', (e) => {
            const btn = e.target.closest && e.target.closest('button[data-srx-pick]');
            if (!btn) return;
            const input = ws.querySelector('#' + btn.dataset.srxPick);
            if (input && !input.disabled) input.click();
        });
        document.addEventListener('keydown', onKey, true);
        document.addEventListener('mousedown', onDocDown, true);
        $('#srx-file').addEventListener('change', (e) => { onFiles(e.target.files); e.target.value = ''; });
        $('#srx-dir').addEventListener('change', (e) => { onFiles(e.target.files); e.target.value = ''; });
        $('#srx-year').addEventListener('change', (e) => {
            const y = parseInt(e.target.value, 10);
            if (!y || y === ctx.tahun) return;
            if (sedangSimpan()) { e.target.value = String(ctx.tahun); return; }
            ctx.tahun = y;
            state.yearConfirmed = true;          // pengguna memilih tahun sendiri
            checkFileYear();
            loadRupFor(y);
        });
        $('#srx-export').addEventListener('click', exportXlsx);
        $('#srx-q').addEventListener('input', () => applyLeftFilter());
        $('#srx-hidedet').addEventListener('change', () => applyLeftFilter());
        $('#srx-hidenp').addEventListener('change', () => applyLeftFilter());
        $('#srx-onlyrup').addEventListener('change', () => applyLeftFilter());
        $('#srx-ppk').addEventListener('change', (e) => {
            const k = e.target.dataset ? e.target.dataset.ppk : '';
            if (k) gantiPilihanPpk(k, e.target.checked ? 'P' : 'NP');
        });

        const left = $('#srx-left');
        // Hover hanya dihitung bila kursor benar-benar bergerak. Saat popup menutup atau
        // daftar dimuat ulang, browser juga mengirim mouseover ke baris di bawah kursor
        // yang diam; itu jangan sampai memasang saringan.
        let lastMoveTs = 0;
        document.addEventListener('mousemove', () => { lastMoveTs = performance.now(); }, { capture: true, passive: true });
        left.addEventListener('mouseover', (e) => {
            const tr = e.target.closest && e.target.closest('tr[data-i]');
            if (!tr) return;
            if (performance.now() - lastMoveTs > 250) return;
            const i = parseInt(tr.dataset.i, 10);
            clearTimeout(hoverTimer);
            if (i === state.focus) return;
            // Selama pop-up terbuka daftar kanan tidak diganti, supaya isian tidak hilang.
            if (pop) return;
            hoverTimer = setTimeout(() => { if (!pop) setFocus(i); }, HOVER_DELAY);
        });
        // Kursor keluar dari panel kiri: filter terakhir dipertahankan.
        left.addEventListener('mouseleave', () => clearTimeout(hoverTimer));
        left.addEventListener('dragover', (e) => { e.preventDefault(); const d = left.querySelector('.srx-drop'); if (d) d.classList.add('over'); });
        left.addEventListener('dragleave', () => { const d = left.querySelector('.srx-drop'); if (d) d.classList.remove('over'); });
        left.addEventListener('drop', (e) => {
            e.preventDefault();
            const d = left.querySelector('.srx-drop'); if (d) d.classList.remove('over');
            if (e.dataTransfer && e.dataTransfer.files) onFiles(e.dataTransfer.files);
        });

        $('#srx-rhead').addEventListener('click', (e) => {
            const b = e.target.closest('[data-act]');
            if (!b) return;
            if (b.dataset.act === 'clear') setFocus(-1);
            if (b.dataset.act === 'yearok') { state.yearConfirmed = true; renderRight(); }
            if (b.dataset.act === 'rec') { state.recFilter = b.dataset.rec || ''; renderRight(); }
        });
        $('#srx-right').addEventListener('click', onCardClick);
        // Menggulir daftar menutup pop-up, kecuali hasil/proses simpan. Daftar yang digambar
        // ulang juga bergeser sendiri; itu bukan pengguna yang menggulir.
        $('#srx-right').addEventListener('scroll', () => {
            if (!pop || pop.busy || pop.done) return;
            if (performance.now() - gambarUlangTs < 400) renderPop(); else closePop();
        }, { passive: true });
        $('#srx-pop').addEventListener('click', onPopClick);
        $('#srx-pop').addEventListener('input', onPopInput);
        $('#srx-pop').addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' || !e.target.matches('input[data-li]')) return;
            e.preventDefault();
            const b = document.querySelector('#srx-pop [data-pop="apply"]');
            if (b && !b.disabled) b.click();
        });
        $('#srx-sync-open').addEventListener('click', () => openSync(sync.tab === 'nw' ? 'sa' : sync.tab));
        $('#srx-baru-open').addEventListener('click', () => openSync('nw'));
        $('#srx-sync').addEventListener('click', onSyncClick);
        $('#srx-sync').addEventListener('change', onSyncChange);
        $('#srx-sync').addEventListener('input', onSyncInput);
        $('#srx-toast').addEventListener('click', () => { $('#srx-toast').hidden = true; });
    }

    function renderTop() {
        $('#srx-satker').textContent = (ctx.satkerKode ? ctx.satkerKode + ' · ' : '') + (ctx.satkerName || '(satker tidak terbaca)') +
                                        (ctx.role ? ' · ' + namaPeran(ctx.role) : '');
        $('#srx-satker').title = $('#srx-satker').textContent;
        const sel = $('#srx-year');
        const years = ctx.tahunAktif.length ? ctx.tahunAktif : [ctx.tahun];
        if (!years.includes(ctx.tahun)) years.unshift(ctx.tahun);
        sel.innerHTML = years.map(y => `<option value="${y}"${y === ctx.tahun ? ' selected' : ''}>${y}</option>`).join('');
        sel.disabled = false;
    }

    function setFileStatus(text, cls) {
        const el = $('#srx-filestat');
        if (!el) return;
        el.className = 'srx-filestat' + (cls ? ' ' + cls : '');
        el.textContent = text || '';
    }

    // ─── File ────────────────────────────────────────────────────────────────
    async function onFiles(fileList) {
        const files = Array.from(fileList || []).filter(f => f && f.size > 0);
        if (files.length && sedangSimpan()) return;
        if (!files.length) {
            if (fileList && fileList.length) setFileStatus('File yang dipilih kosong (0 byte). Bila tersimpan di OneDrive, buka dulu file itu supaya terunduh, lalu pilih lagi.', 'bad');
            return;
        }
        if (!ctx.satkerKode) { setFileStatus('Kode satker akun ini belum terbaca dari SiRUP. Tunggu sebentar lalu pilih file lagi; bila tetap begini, muat ulang halaman SiRUP.', 'bad'); return; }
        const pick = chooseFile(files);
        if (pick.error) { setFileStatus(pick.error, 'bad'); return; }
        setFileStatus(`Membaca ${pick.file.name} (${fmtBytes(pick.file.size)})…`);
        try {
            const rka = await loadRkaFile(pick.file);
            state.rka = rka;
            state.file = pick.file;
            state.yearConfirmed = false;
            state.focus = -1;
            const parts = [`${pick.file.name}`, `${rka.rows.length} baris`, `total pagu ${rpTxt(rka.total)}`];
            const kel = rka.kelasTotal;
            if (rka.meta && rka.meta.jenis === 'FA') parts.push(`FA Detail satker ${rka.meta.satker}${rka.meta.ta ? ' TA ' + rka.meta.ta : ''}`);
            else if (pick.unverified) parts.push('kode satker tidak ada di nama file, jadi kepemilikannya tidak bisa dicek');
            if (kel && kel.NP) parts.push(`non-pengadaan ${rpTxt(kel.NP)}${kel.CEK ? ', perlu dicek ' + rpTxt(kel.CEK) : ''}`);
            if (pick.lain && pick.lain.length) parts.push(`${pick.lain.length} file lain untuk satker ini diabaikan (dipakai yang terbaru menurut nama)`);
            if (rka.blokir.baris) parts.push(`${rka.blokir.baris} baris blokir (${rpTxt(rka.blokir.pagu)}) ditandai merah`);
            if (rka.warn.length) parts.push('PERINGATAN: ' + rka.warn.join('; '));
            state.fileNote = parts.join(' · ');
            setFileStatus(state.fileNote, rka.warn.length ? 'warn' : 'ok');
            if (checkFileYear(true)) return;                  // tahun diganti → paket dimuat ulang
            reanalyze();
        } catch (e) {
            console.error(e);
            setFileStatus(e.message, 'bad');
        }
    }

    // FA Detail menulis tahunnya di judul ("… DETAIL TA 2026"); RKAKL hanya di nama folder/file.
    function fileTahun() {
        if (state.rka && state.rka.meta && state.rka.meta.ta) return state.rka.meta.ta;
        return state.file ? tahunFromPath(state.file.webkitRelativePath || state.file.name) : null;
    }

    // Folder unduhan SAKTI bernama "..._TA2027_...". Bila beda dengan tahun yang
    // sedang dimuat, tahun diganti otomatis (kalau tersedia) atau diperingatkan.
    function checkFileYear(autoSwitch) {
        if (!state.file) return false;
        const ta = fileTahun();
        if (!ta) {
            setFileStatus(state.fileNote + ` · Tahun anggaran tidak tertulis di nama file/folder: file dibandingkan dengan paket TA ${ctx.tahun}.`, 'warn');
            return false;
        }
        if (ta === ctx.tahun) { if (state.fileNote) setFileStatus(state.fileNote, state.rka && state.rka.warn.length ? 'warn' : 'ok'); return false; }
        if (autoSwitch && ctx.tahunAktif.includes(ta)) {
            ctx.tahun = ta;
            const sel = $('#srx-year'); if (sel) sel.value = String(ta);
            setFileStatus(state.fileNote + ` · Tahun diganti ke ${ta} mengikuti nama folder/file.`, 'ok');
            loadRupFor(ta);
            return true;
        }
        setFileStatus(state.fileNote + ` · PERHATIAN: file bertanda TA ${ta}, paket yang dimuat TA ${ctx.tahun}.`, 'warn');
        return false;
    }

    // ─── Paket ───────────────────────────────────────────────────────────────
    async function loadRupFor(tahun) {
        const token = ++state.rupToken;
        state.rupLoading = true;
        state.rup = [];
        state.belum = [];
        state.lain = [];
        state.idAda = new Set();
        state.idLain = new Set();
        state.lainGagal = '';
        state.rupError = '';
        state.pilihan.clear();
        state.focus = -1;
        state.analysis = null;
        $('#srx-export').disabled = true;
        renderRight('Membaca paket terumumkan TA ' + tahun + '…');
        try {
            const pk = await loadRup(tahun, (msg) => { if (token === state.rupToken) renderRight(msg); });
            if (token !== state.rupToken) return;
            state.rup = pk;
            state.belum = pk.belum || [];
            state.lain = pk.lain || [];
            state.idAda = pk.idAda || new Set();
            state.idLain = pk.idLain || new Set();
            state.lainGagal = pk.lainGagal || '';
            state.rupTahun = tahun;
            if (pk.failures.length) state.rupError = `${pk.failures.length} paket gagal dibaca rincian anggarannya (ditandai "Cek manual").`;
            if (state.lainGagal) state.rupError += `${state.rupError ? ' ' : ''}Daftar publik paket satker gagal dibaca (${state.lainGagal}), jadi belanja yang sudah dipaketkan di luar daftar akun ini tampak belum berpaket.`;
        } catch (e) {
            console.error(e);
            if (token === state.rupToken) state.rupError = e.message;
        } finally {
            if (token === state.rupToken) {
                state.rupLoading = false;
                reanalyze();
                if (sync.open) { if (sync.tab === 'sa') loadSa(); else if (sync.tab === 'nw') loadNw(); else renderSync(); }
            }
        }
    }

    // Sesudah satu paket disimpan cukup paket itu yang dibaca ulang; memuat ulang
    // seluruh daftar menutup pop-up lain dan cepat menghabiskan batas permintaan SiRUP.
    // false = tidak bisa dipastikan, daftar harus dimuat ulang.
    async function segarkanPaket(p, hasil) {
        const token = state.rupToken;
        let baru = [];
        if (!hasil.hilang) {
            const ids = hasil.ids || (hasil.id ? [hasil.id] : []);
            if (!ids.length) return false;
            baru = await Promise.all(ids.map(id => bacaPaket(p, id)));
            if (baru.some(x => !x)) return false;
            ids.forEach(id => state.idAda.add(String(id)));
        }
        const umum = baru.filter(x => !x.belum), belum = baru.filter(x => x.belum);
        if (token !== state.rupToken || state.rupLoading) return true;       // daftar sudah/sedang diganti
        const i = state.rup.findIndex(x => x.id === p.id);
        if (i < 0) return false;
        const next = state.rup.slice();
        next.failures = state.rup.failures || [];
        next.splice(i, 1, ...umum);
        state.rup = next;
        if (belum.length) state.belum = belum.concat(state.belum.filter(x => !belum.some(y => y.id === x.id)));
        state.pilihan.delete(p.id);
        reanalyze();
        if (pop && !pop.busy && !pop.done) renderPop();                      // tombolnya ikut pindah
        if (sync.open && sync.tab === 'sa') loadSa();
        return true;
    }

    // Paket Final Draft ikut disanding supaya item RKA-nya tidak ditawarkan ke paket lain,
    // tetapi tidak ikut dihitung sebagai paket terumumkan.
    function sanding() {
        const A = analyze(state.rka, state.rup.concat(state.belum));
        for (const p of state.belum.concat(state.rup.filter(x => x.milikLain))) {      // usulan yang bisa dikerjakan akun ini saja
            const r = A.pkg.get(p.id);
            if (r && A.counts && A.counts[r.rec]) A.counts[r.rec]--;
        }
        return A;
    }

    function reanalyze() {
        if (state.rupLoading) { renderLeft(); return; }
        state.analysis = sanding();
        $('#srx-export').disabled = !(state.rka && state.rup.length);
        renderLeft();
        renderRight();
    }

    // ─── Pilihan PPK: listrik, telepon, air ──────────────────────────────────
    function renderPpk() {
        const el = $('#srx-ppk');
        if (!el) return;
        const ada = state.rka && state.rka.layanan ? Object.keys(LAYANAN_NAMA).filter(k => state.rka.layanan[k] > 0) : [];
        el.hidden = !ada.length;
        const isi = !ada.length ? '' : '<span class="ppk-t" title="PPK yang menentukan. Dicentang: pengadaan, perlu paket di RUP. Tidak dicentang: non-pengadaan. ' +
            `Pilihan disimpan di browser ini untuk satker ${esc(ctx.satkerKode || '')}.">Pengadaan menurut PPK:</span>` +
            ada.map(k => `<label><input type="checkbox" data-ppk="${k}"${ctx.ppk[k] === 'NP' ? '' : ' checked'}> ${LAYANAN_NAMA[k]} <span>${rpTxt(state.rka.layanan[k])}</span></label>`).join('');
        const fokus = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.ppk : '';
        el.innerHTML = isi;
        const c = fokus && el.querySelector(`input[data-ppk="${fokus}"]`);
        if (c) c.focus({ preventScroll: true });
    }

    function gantiPilihanPpk(k, nilai) {
        if (!(k in LAYANAN_NAMA) || !state.rka || ctx.ppk[k] === nilai) return;
        if ((pop && pop.busy) || sync.saBusy || sync.pkBusy || sync.nwBusy || state.rupLoading) {
            renderPpk();
            const c = $(`#srx-ppk input[data-ppk="${k}"]`);
            if (c) c.checked = ctx.ppk[k] !== 'NP';
            toast('Tunggu proses yang sedang berjalan selesai, lalu ubah pilihannya.', true);
            return;
        }
        const ringkas = () => new Map(Array.from(state.analysis ? state.analysis.pkg : []).map(([id, r]) => [id, `${r.rec}|${Math.round(r.newTotal || 0)}`]));
        const lama = ringkas();
        ctx.ppk[k] = nilai;
        const tersimpan = simpanPilihanPpk();
        closePop();
        classifyRka(state.rka);
        sync.pk = null; sync.pkConfirm = false; sync.saConfirm = false; sync.nw = null;
        reanalyze();
        // Isian pop-up yang dibuat dari usulan lama tidak dipakai lagi.
        let n = 0;
        for (const [id, x] of ringkas()) if (lama.get(id) !== x) { n++; edits.delete(id); }
        toast(`${LAYANAN_NAMA[k]} sekarang dihitung ${nilai === 'NP' ? 'non-pengadaan' : 'pengadaan'}. ${n ? n + ' paket berubah usulannya.' : 'Tidak ada usulan paket yang berubah.'}` +
              (tersimpan ? '' : ' Pilihan ini tidak bisa disimpan di browser, jadi berlaku sampai halaman dimuat ulang.'));
    }

    // ─── Panel kiri ──────────────────────────────────────────────────────────
    function renderLeft() {
        const left = $('#srx-left');
        if (!left) return;
        renderPpk();
        const legend = $('#srx-legend');
        if (legend) legend.hidden = !state.rka || !state.analysis;
        if (!state.rka) {
            left.innerHTML = `
<div class="srx-drop">
  <div class="srx-drop-icon" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
    <path d="M14 2v6h6"/><path d="M12 18v-7"/><path d="m9 14 3-3 3 3"/></svg></div>
  <h2 class="srx-drop-title">Mulai dengan RKA-K/L atau FA Detail</h2>
  <p class="srx-drop-desc">Seret <b>RKA-K/L per satker</b> atau <b>Laporan FA Detail (16 Segmen)</b> dari SAKTI ke sini, bentuk Excel atau PDF.</p>
  <div class="srx-drop-actions">
    <button type="button" class="srx-btn primary" data-srx-pick="srx-file">Pilih file…</button>
    <button type="button" class="srx-btn" data-srx-pick="srx-dir">Pilih folder…</button>
  </div>
  <p class="srx-drop-note">Folder berisi file semua satker: file satker <b>${esc(ctx.satkerKode || '…')}</b> dipilih otomatis.</p>
</div>`;
            return;
        }
        const A = state.analysis;
        const rows = state.rka.rows;
        const out = [];
        for (const r of rows) {
            const cls = ['k-' + r.kind];
            let rup = '';
            if (A) {
                if (r.kind === 'item' || r.kind === 'judul') {
                    const pr = A.itemPair.get(r.i);
                    if (pr && pr.length) {
                        const n = new Set(pr.map(x => x.pkgId)).size;
                        rup = `<span class="srx-pair" title="Dugaan pasangan paket (dari kemiripan nama/nilai)">↔ ${n}</span>`;
                    }
                } else {
                    const e = A.rupByPrefix.get(r.key);
                    let st = null;
                    if (r.kind === 'akun') {
                        const info = A.akun.get(r.key);
                        if (info) { cls.push('st-' + info.status); st = STATUS_UI[info.status] || null; }
                    }
                    if (e || st) {
                        const mark = st ? `<span class="srx-mark" role="img" title="${st.label}" aria-label="${st.label}">${st.symbol}</span>`
                                        : '<span class="srx-mark" aria-hidden="true"></span>';
                        const cnt = e ? `<span class="srx-cnt" title="${e.ids.size} paket terumumkan">${e.ids.size}</span>` : '<span></span>';
                        rup = `<span class="srx-rupval">${mark}<span class="srx-rupamt">${e ? numTxt(e.sum) : ''}</span>${cnt}</span>`;
                    }
                }
            }
            if (r.blokir) cls.push('blk');
            if (r.kelas === 'NP') cls.push('np');
            const ur = (r.kind === 'judul' ? '› ' : r.kind === 'item' ? '– ' : '') + (r.blokir ? '[BLOKIR] ' : '') + r.uraian;
            const kls = r.kelas === 'NP' && (r.kind === 'akun' || r.kind === 'item')
                ? `<span class="srx-kls" title="${esc(r.alasan || r.alasanNP || 'Non-pengadaan')}">NP</span>`
                : r.kelas === 'CEK' ? `<span class="srx-kls cek" title="${esc(r.alasan || '')}">cek</span>`
                : r.lock ? `<span class="srx-kls cek" title="Sedang dalam usulan revisi DIPA/POK">lock ${numTxt(r.lock)}</span>` : '';
            const code = r.kind === 'item' || r.kind === 'judul' ? '' : r.code;
            const jml = r.kind === 'judul' ? (r.nilaiJudul != null ? numTxt(r.nilaiJudul) : '') : numTxt(r.pagu);
            out.push(`<tr data-i="${r.i}" class="${cls.join(' ')}"><td class="code">${esc(code)}</td>` +
                     `<td class="ur"><span class="srx-indent" style="--depth:${Math.max(0, r.lvl | 0)}">${esc(ur)}${kls}</span></td>` +
                     `<td class="vol">${esc(r.vol || '')}</td><td class="num">${r.harga != null ? numTxt(r.harga) : ''}</td>` +
                     `<td class="num">${jml}</td><td class="rup">${rup}</td></tr>`);
        }
        left.innerHTML = `<table class="srx-rka" aria-label="Rincian anggaran RKA-K/L"><thead><tr><th scope="col">Kode</th><th scope="col">Uraian</th>` +
            `<th scope="col">Volume</th><th scope="col" class="num">Harga satuan</th><th scope="col" class="num" title="Pagu RKA (Rp)">Jumlah (Rp)</th>` +
            `<th scope="col" class="num" title="Pagu paket terumumkan per MAK (Rp), termasuk paket Final Draft yang belum diumumkan; angka dalam kotak = jumlah paket">Terumumkan (Rp)</th></tr></thead>` +
            `<tbody>${out.join('')}</tbody></table>`;
        applyLeftFilter();
        if (state.focus >= 0) markFocus();
    }

    function applyLeftFilter() {
        const left = $('#srx-left');
        if (!left || !state.rka) return;
        const rows = state.rka.rows;
        const q = ($('#srx-q').value || '').trim().toLowerCase();
        const hideDet = $('#srx-hidedet').checked;
        const hideNp = $('#srx-hidenp').checked;
        const onlyRup = $('#srx-onlyrup').checked;
        const A = state.analysis;
        const show = new Uint8Array(rows.length);
        for (const r of rows) {
            let ok = true;
            if (hideDet && (r.kind === 'item' || r.kind === 'judul')) ok = false;
            if (ok && hideNp && r.kelas === 'NP' && !(A && A.rupByPrefix.has(r.key) && r.kind === 'akun')) ok = false;
            if (ok && onlyRup) ok = !!(A && A.rupByPrefix.has(r.key));
            if (ok && q) ok = (r.uraian + ' ' + r.code + ' ' + r.key).toLowerCase().includes(q);
            if (ok) {
                show[r.i] = 1;
                if (q) for (let p = r.parentI; p >= 0; p = rows[p].parentI) show[p] = 1;   // induk ikut tampil
            }
        }
        if (hideNp) {
            // Komponen/sub-komponen yang isinya non-pengadaan semua ikut disembunyikan.
            const kid = new Uint8Array(rows.length);
            for (let i = rows.length - 1; i >= 0; i--) {
                const r = rows[i];
                if (r.kind !== 'item' && r.kind !== 'judul' && r.kind !== 'akun' && !kid[i]) show[i] = 0;
                if (show[i] && r.parentI >= 0) kid[r.parentI] = 1;
            }
        }
        left.querySelectorAll('tbody tr').forEach(tr => {
            tr.classList.toggle('hid', !show[+tr.dataset.i]);
        });
    }

    function markFocus() {
        const left = $('#srx-left');
        if (!left) return;
        left.querySelectorAll('tr.is-focus, tr.is-ctx').forEach(tr => tr.classList.remove('is-focus', 'is-ctx'));
        if (state.focus < 0 || !state.rka) return;
        const r = state.rka.rows[state.focus];
        const tr = left.querySelector(`tr[data-i="${r.i}"]`);
        if (tr) tr.classList.add('is-focus');
        if (r.akunI != null && r.akunI >= 0) {
            const ta = left.querySelector(`tr[data-i="${r.akunI}"]`);
            if (ta) ta.classList.add('is-ctx');
        }
    }

    function setFocus(i) {
        state.focus = i;
        markFocus();
        renderRight();
    }

    // ─── Panel kanan ─────────────────────────────────────────────────────────
    function relatedPkgs(row) {
        const segs = row.key.split('.');
        return state.belum.concat(state.rup).filter(p => p.lines.some(l => l.segs.length && (isPrefixOf(segs, l.segs) || isPrefixOf(l.segs, segs))));
    }

    let gambarUlangTs = -1e9;                 // kapan daftar kanan terakhir digambar ulang

    function renderRight(statusMsg) {
        const head = $('#srx-rhead'), body = $('#srx-right');
        if (!head || !body) return;
        gambarUlangTs = performance.now();
        if (io) { io.disconnect(); io = null; }
        if (state.rupLoading) {
            head.innerHTML = `<b>Paket terumumkan TA ${ctx.tahun}</b>`;
            body.innerHTML = `<div class="srx-status">${esc(statusMsg || 'Memuat…')}</div>`;
            return;
        }
        const A = state.analysis || sanding();
        const err = state.rupError ? `<div class="srx-status bad">${esc(state.rupError)}</div>` : '';
        let pkgs, pairIds = new Set();
        const row = state.focus >= 0 && state.rka ? state.rka.rows[state.focus] : null;
        if (row) {
            pkgs = relatedPkgs(row);
            const pr = A.itemPair.get(row.i);
            if (pr) pr.forEach(x => pairIds.add(x.pkgId));
            head.innerHTML = focusHeadHtml(row, A, pkgs, pairIds);
        } else {
            pkgs = state.rup.slice();
            head.innerHTML = allHeadHtml(A, pkgs);
            pkgs = state.recFilter ? pkgs.filter(p => !p.milikLain && (A.pkg.get(p.id) || {}).rec === state.recFilter) : state.belum.concat(pkgs);
        }
        const taFile = state.file ? fileTahun() : 0;
        if (taFile && taFile !== ctx.tahun) {
            head.insertAdjacentHTML('beforeend', `<div class="srx-yearwarn is-mismatch">File RKA bertanda TA ${taFile}, paket yang dimuat TA ${ctx.tahun}: ` +
                'usulan di bawah membandingkan tahun yang berbeda, jadi jangan dikerjakan. Ganti pilihan TA di atas.</div>');
        } else if (state.file && !taFile && !state.yearConfirmed) {
            head.insertAdjacentHTML('beforeend', `<div class="srx-yearwarn">Tahun anggaran file RKA tidak terbaca dari nama file/folder, ` +
                `jadi file ini dibandingkan dengan paket <b>TA ${ctx.tahun}</b>. Kalau file ini untuk tahun lain, ganti pilihan TA di atas.` +
                ` <button type="button" class="srx-btn" data-act="yearok">Ya, file ini TA ${ctx.tahun}</button></div>`);
        }
        pkgs.sort((a, b) => {
            const pa = pairIds.has(a.id) ? 0 : 1, pb = pairIds.has(b.id) ? 0 : 1;
            if (pa !== pb) return pa - pb;
            if (!a.belum !== !b.belum) return a.belum ? -1 : 1;
            if (!a.milikLain !== !b.milikLain) return a.milikLain ? 1 : -1;
            const ra = REC[(A.pkg.get(a.id) || {}).rec || 'NONE'].order, rb = REC[(A.pkg.get(b.id) || {}).rec || 'NONE'].order;
            return ra - rb || b.total - a.total;
        });
        const segs = row ? row.key.split('.') : null;
        if (!pkgs.length) {
            body.innerHTML = err + `<div class="srx-empty">${row ? 'Tidak ada paket terumumkan yang memakai MAK ini.' :
                (state.rup.length ? 'Tidak ada paket untuk filter ini.' : `Tidak ada paket terumumkan untuk TA ${ctx.tahun}.`)}` +
                (state.rka && (!row || (row.kelas !== 'NP' && row.pagu > 0)) && !state.recFilter ? '<br><button type="button" class="srx-btn" data-act="baru">Lihat usulan paket baru</button>' : '') + '</div>';
            return;
        }
        body.innerHTML = err + pkgs.map(p => cardHtml(p, A, segs, pairIds.has(p.id))).join('');
        if ('IntersectionObserver' in window) {
            io = new IntersectionObserver((entries) => {
                entries.forEach(en => {
                    if (!en.isIntersecting) return;
                    io.unobserve(en.target);
                    queuePilihan(en.target.dataset.id);
                });
            }, { root: body, rootMargin: '150px' });
            body.querySelectorAll('.srx-card').forEach(c => io.observe(c));
        }
        state.pilihan.forEach((v, id) => updateCardButtons(id));
    }

    function allHeadHtml(A, pkgs) {
        const c = A.counts || {};
        const chip = (rec, label, n) => `<button type="button" class="srx-chip${state.recFilter === rec ? ' on' : ''}" data-act="rec" data-rec="${rec}"` +
            ` aria-pressed="${state.recFilter === rec}">${esc(label)} <span class="srx-chip-count">${n}</span></button>`;
        const parts = [chip('', 'Semua', pkgs.length)];
        if (state.rka) for (const k of ['BATAL', 'PECAH', 'REVISI', 'CEK', 'TETAP']) if (c[k]) parts.push(chip(k, CHIP_LABEL[k], c[k]));
        const tot = pkgs.reduce((t, p) => t + p.total, 0);
        const lain = pkgs.filter(p => p.milikLain).length;
        return `<div class="srx-fh"><div class="srx-summary"><span class="srx-summary-title">${pkgs.length} paket terumumkan · TA ${esc(String(ctx.tahun))}</span>` +
            `<span class="srx-summary-total">${rpTxt(tot)}</span></div>` +
            (state.rka ? `<div class="srx-chips" aria-label="Saring menurut usulan">${parts.join('')}</div>` : '') +
            (lain ? `<div class="srx-hint">${pkgs.length - lain} ${ketLain().sendiri}, ${lain} ${ketLain().hitung} (hanya dibaca, supaya belanjanya tidak dikira belum berpaket).</div>` : '') +
            (state.belum.length ? `<div class="srx-yearwarn srx-belum">${state.belum.length} paket Final Draft (${rpTxt(state.belum.reduce((t, p) => t + p.total, 0))}) ` +
                'belum diumumkan, jadi tidak termasuk hitungan di atas. Paketnya ada di urutan teratas.</div>' : '') +
            `<div class="srx-hint">${state.rka
                ? 'Arahkan kursor ke baris RKA di kiri untuk menyaring paket. Saringan tetap aktif saat kursor pindah ke kanan.'
                : 'Paket sudah dimuat dari SiRUP. Pilih file RKA-K/L di kiri untuk melihat usulan per paket.'}</div></div>`;
    }

    function focusHeadHtml(row, A, pkgs, pairIds) {
        const e = A.rupByPrefix.get(row.key);
        const info = A.akun.get(row.key);
        const isItem = row.kind === 'item' || row.kind === 'judul';
        const ak = isItem ? state.rka.rows[row.akunI] : null;
        const pagu = info ? info.akunPagu : isItem ? (ak ? ak.pagu : null) : row.pagu;
        const rupSum = info ? info.rupSum : e ? e.sum : 0;
        const sisa = info ? info.sisa : pagu != null ? pagu - rupSum : null;
        const label = isItem ? 'Akun' : KIND_LABEL[row.kind];
        const title = isItem ? (ak ? ak.uraian : row.uraian) : row.uraian;
        const rsegs = row.key.split('.');
        const partial = pkgs.filter(p => !p.lines.some(l => l.segs.length && isPrefixOf(rsegs, l.segs))).length;
        const metric = (name, value, cls) => `<div class="srx-metric ${cls || ''}"><span class="srx-metric-label">${esc(name)}</span>` +
                                             `<span class="srx-metric-value">${value}</span></div>`;
        let it = '';
        if (isItem) {
            const val = row.kind === 'judul' ? row.nilaiJudul : row.pagu;
            const names = Array.from(pairIds).map(id => (state.rup.concat(state.belum).find(p => p.id === id) || {}).nama).filter(Boolean);
            it = `<div class="it" title="MAK paket hanya sampai akun, jadi pasangan item–paket diperkirakan dari kemiripan nama atau nilai."><span>${esc(KIND_LABEL[row.kind])} yang ditunjuk</span>` +
                 `<span class="it-name">${esc(row.uraian)}${row.blokir ? ' <span class="srx-blocked">[BLOKIR]</span>' : ''}</span>` +
                 (val != null ? `<span class="it-amount">${rpTxt(val)}</span>` : '') +
                 `<div class="it-pair">${names.length ? '↔ Dugaan pasangan: ' + names.map(esc).join('; ') : 'Belum ada paket dengan nama atau nilai yang mirip.'}</div></div>` +
                 `<div class="nt">Daftar di bawah berisi semua paket pada akun ${esc(ak ? ak.code : '')}. MAK paket hanya sampai akun, ` +
                 'jadi pasangan item–paket diperkirakan dari kemiripan nama atau nilai.</div>';
        }
        return `<div class="srx-fh srx-focushead"><div class="srx-lockbar"><span class="srx-locklabel">Saringan aktif · ${esc(label)}</span>` +
            `<button type="button" class="srx-btn" data-act="clear" title="Tampilkan semua paket (Esc)" aria-keyshortcuts="Escape">Semua paket <kbd>Esc</kbd></button></div>` +
            `<div class="k">${esc(row.key)}</div><div class="t">${esc(title || '')}</div>` +
            `<div class="srx-metrics">${metric(info && info.np ? 'Pagu pengadaan' : isItem || info ? 'Pagu akun' : 'Pagu RKA', pagu != null ? rpTxt(pagu) : '—')}` +
            `${metric('Terumumkan', rpTxt(rupSum))}${metric('Sisa', sisa != null ? signedRp(sisa) : '—', sisa != null && sisa < 0 ? 'is-negative' : '')}</div>` +
            `<div class="n"><b>${pkgs.length} paket terkait</b>${partial ? ` · ${partial} di antaranya MAK-nya belum sampai level ini` : ''}</div>${it}</div>`;
    }

    function pairText(L) {
        if (!L.pair) return '';
        if (L.pair.whole) return 'Mencakup seluruh akun';
        const us = L.pair.units.map(u => `“${esc(u.head ? u.head.uraian : u.rows[0].uraian)}” ${rpTxt(u.pagu)}`).join(' + ');
        return `↔ ${us} <span class="how">(${esc(L.pair.how)})</span>`;
    }

    // ─── Kartu paket ─────────────────────────────────────────────────────────
    // Kartu sengaja ringkas: nama, pagu, satu baris keterangan, dan satu kalimat
    // usulan. Rincian (baris anggaran, nilai lama → baru) ada di pop-up tombolnya.
    const shortMak = (m) => { const s = String(m || '').split('.'); return s.length > 3 ? '…' + s.slice(-3).join('.') : String(m || ''); };

    function cardSummary(r) {
        if (!r || r.rec === 'NONE' || r.rec === 'TETAP') return '';
        if (r.rec === 'BATAL' || r.rec === 'PECAH' || r.rec === 'CEK' || !r.changes.length) return r.reasons[0] || '';
        const c = r.changes[0];
        const more = r.changes.length > 1 ? ` · +${r.changes.length - 1} baris lain` : '';
        if (c.hapus) return `Keluarkan baris ${shortMak(c.mak)}${c.np ? ' (non-pengadaan)' : ''}${more}`;
        if (c.newMak && c.newMak !== c.mak) return `Pindah ke MAK ${shortMak(c.newMak)}, pagu ${rpTxt(c.neu)}${more}`;
        return `Pagu ${rpTxt(c.old)} → ${rpTxt(c.neu)}${more}`;
    }

    function cardHtml(p, A, segs, isPair) {
        const r = A.pkg.get(p.id) || { rec: 'NONE', changes: [], reasons: [] };
        const meta = [p.id, p.jenis === 'PENYEDIA' ? p.metode : 'Swakelola' + (p.tipe ? ' tipe ' + p.tipe : ''), p.waktu, p.pradipa ? 'Pra-DIPA' : '']
            .filter(Boolean).map(esc).join(' · ');
        const maks = p.lines.map(l => `${l.mak || '(tanpa MAK)'}  ${rpTxt(l.pagu)}`).join('\n');
        if (p.belum) {
            return `<div class="srx-card" data-id="${esc(p.id)}">` +
                `<div class="c-row"><div class="c-name">${esc(p.nama)}</div><div class="c-total">${rpTxt(p.total)}</div></div>` +
                `<div class="c-row c-sub"><span class="c-meta" title="${esc(maks)}">${meta}</span><span class="srx-tag rec-REVISI">Belum diumumkan</span></div>` +
                (jenisPeran(ctx.role) === 'PPK' ? '<div class="c-sum">Menunggu diumumkan KPA di SiRUP.</div></div>'
                    : '<div class="c-act"><button type="button" class="srx-act is-rec" data-act="UMUMKAN" title="Buka paket ini di daftar SiRUP, lalu centang Umumkan Paket">Umumkan di SiRUP ↗</button></div></div>');
        }
        if (p.milikLain) {
            return `<div class="srx-card" data-id="${esc(p.id)}">` +
                `<div class="c-row"><div class="c-name">${esc(p.nama)}</div><div class="c-total">${rpTxt(p.total)}</div></div>` +
                `<div class="c-row c-sub"><span class="c-meta" title="${esc(maks)}">${meta}</span>` +
                (isPair ? '<span class="srx-tag pair" title="Nama atau nilainya mirip item RKA yang ditunjuk">↔ pasangan</span>' : '') +
                '<span class="srx-tag rec-TETAP" title="' + esc(ketLain().tip) + '">' + esc(ketLain().tag) + '</span></div></div>';
        }
        const sum = cardSummary(r);
        const tag = TAG_LABEL[r.rec] ? `<span class="srx-tag rec-${r.rec}">${esc(TAG_LABEL[r.rec])}</span>` : '';
        const hasRec = !!(REC[r.rec] && REC[r.rec].act);
        const btn = (act, label, tip, extra) => `<button type="button" class="srx-act${extra || ''}" data-act="${act}" data-tip="${esc(tip)}"` +
            ` title="${esc(tip)}" aria-haspopup="dialog" aria-expanded="false">${label}</button>`;
        return `<div class="srx-card" data-id="${esc(p.id)}">` +
            `<div class="c-row"><div class="c-name">${esc(p.nama)}</div><div class="c-total">${rpTxt(p.total)}</div></div>` +
            `<div class="c-row c-sub"><span class="c-meta" title="${esc(maks)}">${meta}</span>` +
            (isPair ? '<span class="srx-tag pair" title="Nama atau nilainya mirip item RKA yang ditunjuk">↔ pasangan</span>' : '') + `${tag}</div>` +
            (sum ? `<div class="c-sum">${esc(sum)}</div>` : '') +
            '<div class="c-act">' +
            (state.rka ? btn('ADJUST', 'Adjust', 'Usulan tool untuk paket ini', hasRec ? ' is-rec' : '') : '') +
            btn('SATU_KE_SATU', 'Revisi 1→1', 'Ubah pagu atau MAK paket ini') +
            btn('SATU_KE_BANYAK', '1→banyak', 'Pecah paket ini menjadi beberapa paket') +
            btn('PEMBATALAN', 'Batal', 'Batalkan paket ini', ' danger') +
            '</div></div>';
    }

    function changesText(p, r) {
        const out = [`Paket ${p.id} — ${p.nama}`, `Usulan: ${r.label}`];
        r.changes.forEach(c => {
            out.push(c.hapus ? `- Hapus baris ${c.mak} (${rpTxt(c.old)})`
                : `- ${c.mak}${c.newMak && c.newMak !== c.mak ? ' → MAK ' + c.newMak : ''}: ${rpTxt(c.old)} → ${rpTxt(c.neu)}`);
        });
        if (r.changes.length) out.push(`Total pagu: ${rpTxt(p.total)} → ${rpTxt(r.newTotal)}`);
        r.reasons.forEach(x => out.push('Catatan: ' + x));
        return out.join('\n');
    }

    // ─── Pop-up aksi ─────────────────────────────────────────────────────────
    // Satu pop-up kecil di dekat tombol: apa yang akan berubah (lama → baru),
    // tanpa membuka paket. Tombol Terapkan baru aktif bila WRITE_ENABLED.
    let pop = null;                           // { id, act, btn, msg, bad, confirm, plan, ... }
    const POP_TITLE = { ADJUST: 'Usulan tool', SATU_KE_SATU: 'Revisi 1→1', SATU_KE_BANYAK: 'Revisi 1→banyak', PEMBATALAN: 'Batalkan paket' };

    function openPop(btn, id, act) {
        if (pop && pop.id === id && pop.act === act) { closePop(); return; }
        if (pop && pop.btn) pop.btn.setAttribute('aria-expanded', 'false');
        clearTimeout(hoverTimer);
        pop = { id, act, btn, msg: '', bad: false };
        renderPop();
        const p = state.rup.find(x => x.id === id);
        if (p && !state.pilihan.has(id)) {
            ensurePilihan(p).then(() => { if (pop && pop.id === id) renderPop(); },
                                  (e) => { if (pop && pop.id === id) { pop.msg = e.message; pop.bad = true; renderPop(); } });
        }
        const el = document.getElementById('srx-pop');
        const first = el && el.querySelector('button:not([disabled])');
        if (first) first.focus({ preventScroll: true });
    }

    function closePop(refocus) {
        const el = document.getElementById('srx-pop');
        if (el) { el.hidden = true; el.innerHTML = ''; }
        if (pop && pop.btn) {
            pop.btn.setAttribute('aria-expanded', 'false');
            if (refocus && document.contains(pop.btn)) pop.btn.focus({ preventScroll: true });
        }
        pop = null;
    }

    function popRows(p, r) {
        const rows = [];
        for (const c of r.changes) {
            if (c.newMak && c.newMak !== c.mak && !c.hapus) rows.push(['MAK', shortMak(c.mak), shortMak(c.newMak), c.mak + ' → ' + c.newMak]);
            const nm = c.nama ? clip(c.nama, 34) : '';
            rows.push(c.hapus ? [nm || `Baris ${shortMak(c.mak)}`, rpTxt(c.old), c.np ? 'dikeluarkan (NP)' : 'dikeluarkan', (c.nama ? c.nama + ' · ' : '') + c.mak]
                              : [nm || `Pagu ${shortMak(c.newMak || c.mak)}`, rpTxt(c.old), rpTxt(c.neu), (c.nama ? c.nama + ' · ' : '') + (c.newMak || c.mak)]);
        }
        if (r.changes.length) rows.push(['Total paket', rpTxt(p.total), rpTxt(r.newTotal), '']);
        return rows;
    }

    const clip = (s, n) => { const t = String(s || '').trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t; };

    // ─── Isian revisi 1→1 ────────────────────────────────────────────────────
    // Pagu tiap baris anggaran bisa diketik langsung di pop-up. Isian disimpan
    // per paket, jadi pop-up yang tertutup tidak menghapusnya; isian dibuang
    // bila anggaran paketnya sudah berubah di SiRUP.
    const edits = new Map();                  // id paket -> { sig, dirty, rows }

    const barisSig = (p) => p.lines.map(l => `${l.mak}|${Math.round(l.pagu)}|${l.pkkrId}`).join(';');

    function editFor(p, r) {
        const sig = barisSig(p);
        const had = edits.get(p.id);
        if (had && had.sig === sig && had.dirty) return had;
        const saran = r && r.rec !== 'PECAH' && r.rec !== 'BATAL' ? r.changes || [] : [];
        const duga = r && r.rec !== 'PECAH' && r.rec !== 'BATAL' ? r.dugaan || [] : [];
        const baris = (l) => (x) => x.L && x.L.line && x.L.line.li === l.li;
        const rows = p.lines.filter(l => l.pagu >= 1).map(l => {
            // Dugaan pindah MAK tidak diisikan; pengguna yang memilih "pindahkan".
            const cd = duga.find(baris(l)), dugaan = !!cd;
            const c = cd || saran.find(baris(l));
            const L = r && r.lines ? r.lines.find(x => x && x.line && x.line.li === l.li) : null;
            const pr = L && L.pair && !L.pair.whole ? L.pair : null;
            const pindah = !!(c && pindahMak(c));
            const isi = c && !c.hapus && !dugaan;
            return { li: l.li, line: l, nama: (L && L.nama) || '', old: Math.round(l.pagu),
                     neu: isi ? Math.round(c.neu) : Math.round(l.pagu),
                     newMak: isi && c.newMak ? c.newMak : l.mak,
                     saranMak: pindah ? c.newMak : '', saranNeu: pindah ? Math.round(c.neu) : 0, dugaan,
                     mirip: !!(pr && isi && pr.how === 'kemiripan nama' && pr.s < 0.995),
                     item: pr && c && !c.hapus ? pr.units.map(q => (q.head || q.rows[0]).uraian.replace(/^[\s>-]+/, '')).join(' + ') : '',
                     hapus: !!(c && c.hapus), np: !!(c && c.np) };
        });
        const ed = { sig, dirty: false, saran: rows.some(x => x.hapus || x.neu !== x.old || x.newMak !== x.line.mak),
                     dugaan: rows.some(x => x.dugaan), mirip: rows.some(x => x.mirip), rows };
        edits.set(p.id, ed);
        return ed;
    }

    // Isian → bentuk yang sama dengan usulan tool ({ changes, newTotal }), ditambah
    // err bila belum boleh diterapkan. Konfirmasi dan penyimpanan memakai objek ini.
    function planOf(p, ed, r) {
        const kept = ed.rows.filter(x => !x.hapus);
        const changes = ed.rows.filter(x => x.hapus || x.neu !== x.old || x.newMak !== x.line.mak).map(x => (
            { L: { line: x.line }, mak: x.line.mak, newMak: x.hapus ? '' : x.newMak, old: x.old, neu: x.hapus ? 0 : x.neu,
              hapus: x.hapus, np: x.np, nama: x.nama }));
        const plan = { rec: 'REVISI', label: ACT_LABEL.SATU_KE_SATU, changes, reasons: (r && r.reasons) || [], err: '', nol: 0,
                       newTotal: kept.reduce((t, x) => t + (x.neu || 0), 0) };
        if (!kept.length) plan.err = 'Semua baris dikeluarkan. Untuk membatalkan paket, gunakan Batal.';
        else if (kept.some(x => !(x.neu >= 1))) plan.err = 'Ada pagu yang kosong atau Rp 0. Isi pagunya, atau keluarkan barisnya.';
        // Formulir SiRUP menolak baris berpagu 0, jadi baris seperti itu ikut dikeluarkan.
        if (changes.length) {
            p.lines.filter(l => !(l.pagu >= 1)).forEach(l => {
                changes.push({ L: { line: l }, mak: l.mak, newMak: '', old: 0, neu: 0, hapus: true, nol: true });
                plan.nol++;
            });
        }
        return plan;
    }

    // Sisa pagu tiap akun RKA bila isian ini diterapkan.
    function akunEfek(p, ed) {
        const A = state.analysis;
        if (!state.rka || !A) return [];
        const keys = new Map();
        const add = (k, a, b) => { const e = keys.get(k) || { lama: 0, baru: 0 }; e.lama += a; e.baru += b; keys.set(k, e); };
        ed.rows.forEach(x => {
            add(x.line.key, x.old, 0);
            if (!x.hapus) add(parseMak(x.newMak).key, 0, x.neu || 0);
        });
        return Array.from(keys).map(([key, e]) => {
            const node = akunRka(state.rka, key);
            const ada = !!(node && node.kind === 'akun');
            const batas = ada ? (node.paguPengadaan != null ? node.paguPengadaan : Number(node.pagu) || 0) : 0;
            const lain = ((A.rupByPrefix.get(key) || {}).sum || 0) - e.lama;
            return { key, ada, batas, lain, baru: e.baru, sisa: batas - lain - e.baru };
        }).filter(x => x.baru > 0 || x.ada);
    }

    function efekHtml(p, ed) {
        return akunEfek(p, ed).slice(0, 4).map(x => {
            const nm = `<span title="${esc(x.key)}">${esc(shortMak(x.key))}</span>`;
            if (!x.ada) return `<li class="bad">${nm}: akun ini tidak ada di RKA</li>`;
            const lain = x.lain > 0 ? `, paket lain ${rpTxt(x.lain)}` : '';
            return x.sisa < -1 ? `<li class="bad">${nm}: melebihi pagu akun ${rpTxt(-x.sisa)} (pagu ${rpTxt(x.batas)}${lain})</li>`
                               : `<li>${nm}: sisa ${rpTxt(Math.max(0, x.sisa))} dari pagu ${rpTxt(x.batas)}${lain}</li>`;
        }).join('');
    }

    function editHtml(p, ed, plan) {
        const row = (x) => {
            const label = x.nama ? clip(x.nama, 40) : shortMak(x.line.mak);
            const item = x.item && !x.hapus && samaNama(x.item) !== samaNama(x.nama)
                ? `<div class="pe-mak" title="${esc(x.item)}">↔ item RKA: ${esc(clip(x.item, 48))}</div>` : '';
            const pindah = item + (x.saranMak && !x.hapus
                ? `<div class="pe-mak">${x.newMak !== x.line.mak ? `MAK → <b title="${esc(x.newMak)}">${esc(shortMak(x.newMak))}</b>` : `MAK ini tidak cocok dengan RKA.`} ` +
                  `<button type="button" class="srx-link" data-pop="mak" data-li="${x.li}" title="${esc(x.saranMak)}">${x.newMak !== x.line.mak ? 'jangan pindah'
                      : `pindahkan ke ${esc(shortMak(x.saranMak))}, ${rpTxt(x.saranNeu)}`}</button></div>` : '');
            return `<tr class="${x.hapus ? 'is-off' : x.neu !== x.old || x.newMak !== x.line.mak ? 'is-changed' : ''}" data-row="${x.li}">` +
                `<th scope="row" title="${esc((x.nama ? x.nama + ' · ' : '') + x.line.mak)}">${esc(label)}${pindah}</th>` +
                `<td>${numTxt(x.old)}</td>` +
                `<td class="pe-in">${x.hapus ? '<span>dikeluarkan</span>'
                    : `<input type="text" inputmode="numeric" autocomplete="off" id="srx-pg-${x.li}" data-li="${x.li}" value="${x.neu == null ? '' : numTxt(x.neu)}" aria-label="Pagu baru ${esc(label)}">`}</td>` +
                `<td class="pe-x"><button type="button" class="srx-x" data-pop="row" data-li="${x.li}" title="${x.hapus ? 'Pakai lagi baris ini' : 'Keluarkan baris ini dari paket'}"` +
                ` aria-label="${x.hapus ? 'Pakai lagi' : 'Keluarkan'} ${esc(label)}">${x.hapus ? '↺' : '✕'}</button></td></tr>`;
        };
        const ef = efekHtml(p, ed);
        return '<table class="pop-edit"><thead><tr><th scope="col">Baris anggaran</th><th scope="col">Sekarang</th><th scope="col">Jadi (Rp)</th><th></th></tr></thead><tbody>' +
            ed.rows.map(row).join('') + '</tbody><tfoot><tr><th scope="row">Total paket</th>' +
            `<td>${numTxt(p.total)}</td><td class="pe-in"><b id="srx-pe-total">${numTxt(plan.newTotal)}</b></td><td></td></tr></tfoot></table>` +
            `<ul class="pe-akun" id="srx-pe-akun"${ef ? '' : ' hidden'}>${ef}</ul>`;
    }

    // Angka rupiah yang diketik atau ditempel; null bila kosong.
    function parseRp(s) {
        let t = String(s == null ? '' : s).replace(/[^\d.,]/g, '');
        t = /^\d{1,3}(,\d{3})+(\.\d*)?$/.test(t) ? t.replace(/\.\d*$/, '') : t.replace(/,\d*$/, '');
        const d = t.replace(/\D/g, '').slice(0, 15);
        return d ? Number(d) : null;
    }

    function popEdit() {                      // { p, r, ed } pop-up yang sedang terbuka
        const p = pop && state.rup.find(x => x.id === pop.id);
        if (!p) return null;
        const r = (state.analysis && state.analysis.pkg.get(p.id)) || { rec: 'NONE', changes: [], reasons: [], lines: [] };
        return { p, r, ed: editFor(p, r) };
    }

    // Mengetik tidak menggambar ulang pop-up: hanya total, sisa akun, dan tombol yang diperbarui.
    function onPopInput(e) {
        if (!pop) return;
        if (e.target.id === 'srx-alasan') { pop.alasan = e.target.value; return; }
        if (!e.target.matches('input[data-li]') || pop.confirm) return;
        const c = popEdit();
        const x = c && c.ed.rows.find(q => q.li === Number(e.target.dataset.li));
        if (!x) return;
        const inp = e.target;
        const kanan = inp.value.slice(inp.selectionEnd).replace(/\D/g, '').length;   // jumlah angka di kanan kursor
        x.neu = parseRp(inp.value);
        c.ed.dirty = true;
        inp.value = x.neu == null ? '' : numTxt(x.neu);
        let at = inp.value.length;
        for (let n = kanan; at > 0 && n > 0; at--) if (/\d/.test(inp.value[at - 1])) n--;
        inp.setSelectionRange(at, at);
        const plan = planOf(c.p, c.ed, c.r);
        const tr = inp.closest('tr');
        if (tr) tr.className = x.neu !== x.old || x.newMak !== x.line.mak ? 'is-changed' : '';
        const tot = document.getElementById('srx-pe-total'), ak = document.getElementById('srx-pe-akun');
        if (tot) tot.textContent = numTxt(plan.newTotal);
        if (ak) { ak.innerHTML = efekHtml(c.p, c.ed); ak.hidden = !ak.innerHTML; }
        const why = plan.err || writeBlockReason(c.p, 'SATU_KE_SATU', plan);
        const b = document.querySelector('#srx-pop [data-pop="apply"]');
        if (b) { b.disabled = !WRITE_ENABLED || !!why; b.title = why || TIP_TERAPKAN; }
        const er = document.getElementById('srx-pe-err');
        if (er) { er.textContent = plan.changes.length ? why : ''; er.hidden = !er.textContent; }
        const rs = document.querySelector('#srx-pop [data-pop="reset"]');
        if (rs) rs.hidden = false;
        const m = document.querySelector('#srx-pop .pop-msg');
        if (m) { m.remove(); pop.msg = ''; }
    }
    const TIP_TERAPKAN = 'Periksa perubahan lalu simpan ke SiRUP';

    // Rincian pecahan: item RKA pasangan paket ini lalu item-item tambahannya.
    function splitRows(r) {
        const sl = (r.lines || []).find(L => L && L.split && L.pair);
        if (!sl) return [];
        return [sl.pair.units[0]].concat(sl.split)
            .map((u, i) => [`Paket ${i + 1}`, '', rpTxt(u.pagu), u.head ? u.head.uraian : u.rows[0].uraian]);
    }

    function popHtml(p) {
        const act = pop.act;
        const A = state.analysis;
        const r = (A && A.pkg.get(p.id)) || { rec: 'NONE', changes: [], reasons: [], lines: [] };
        const pil = state.pilihan.get(p.id);
        let target = act === 'ADJUST' ? (REC[r.rec] || {}).act || null : act;
        if (act === 'ADJUST' && state.rka && r.rec === 'CEK') target = 'SATU_KE_SATU';
        let intro = '', rows = [], list = [], canApply = false;
        // Revisi 1→1 paket penyedia: pagu bisa diisi langsung di sini.
        if (target === 'SATU_KE_SATU' && p.jenis === 'PENYEDIA' && !p.detailError && p.lines.some(l => l.pagu >= 1) &&
            !blockedReason(pil, target) && !(pil && pil.isMultiYears)) return popEditHtml(p, r, act, target);
        if (act === 'ADJUST') {
            if (!state.rka) intro = 'Pilih file RKA-K/L atau FA Detail dulu.';
            else if (r.rec === 'TETAP') intro = 'Sesuai dengan RKA. Tidak ada yang perlu diubah.';
            else if (r.rec === 'CEK' || r.rec === 'NONE') { intro = 'Perlu dicek manual:'; list = r.reasons; }
            else if (r.rec === 'PECAH') {
                rows = splitRows(r);
                intro = `${ACT_LABEL[target]}: paket dipecah menjadi ${rows.length} paket.`;
                canApply = rows.length > 0;
            } else if (r.rec === 'BATAL') {
                intro = `${ACT_LABEL[target]}. Pagu ${rpTxt(p.total)} dilepas dari MAK-nya.`;
                list = r.reasons;
                canApply = true;
            } else {
                intro = `${ACT_LABEL[target]}. Satu klik mengubah:`;
                rows = popRows(p, r);
                list = r.reasons;
                canApply = true;
            }
        } else if (act === 'SATU_KE_SATU') {
            if (r.changes.length && r.rec !== 'PECAH') { intro = 'Satu klik mengubah:'; rows = popRows(p, r); canApply = true; }
            else intro = state.rka ? 'Tool tidak mengusulkan perubahan pagu atau MAK untuk paket ini.' : 'Pilih file RKA-K/L atau FA Detail dulu untuk melihat usulan.';
        } else if (act === 'SATU_KE_BANYAK') {
            rows = splitRows(r);
            if (rows.length) {
                intro = `Paket dipecah menjadi ${rows.length} paket:`;
                canApply = true;
            } else intro = state.rka ? 'Tool tidak menemukan item RKA untuk memecah paket ini.' : 'Pilih file RKA-K/L atau FA Detail dulu untuk melihat usulan.';
        } else if (act === 'PEMBATALAN') {
            intro = `Paket berstatus batal; pagu ${rpTxt(p.total)} dilepas dari MAK-nya.`;
            if (r.rec === 'BATAL') list = r.reasons;
            canApply = true;
        }
        const blocked = target ? blockedReason(pil, target) : '';
        if (blocked) canApply = false;
        pop.target = target;
        pop.plan = null;
        const wb = canApply && target ? writeBlockReason(p, target, r) : '';
        if (pop.confirm && canApply && !wb) return confirmHtml(p, target, r, rows);
        const rowHtml = rows.map(([k, a, b, t]) => `<tr${t ? ` title="${esc(t)}"` : ''}><th scope="row">${esc(k)}</th><td>${esc(a)}</td>` +
            `<td class="arr" aria-hidden="true">${a ? '→' : ''}</td><td class="new">${esc(b)}</td></tr>`).join('');
        const nameRows = rows.length && rows[0][0] === 'Paket 1';
        const applyTip = blocked || wb || TIP_TERAPKAN;
        return `<div class="pop-head"><b>${esc(POP_TITLE[act])}</b><span>${esc(p.id)}</span>` +
            `<button type="button" class="srx-x" data-pop="close" aria-label="Tutup">✕</button></div>` +
            `<div class="pop-body"><p>${esc(intro)}</p>` +
            (rows.length ? (nameRows
                ? `<ol class="pop-split">${rows.map(([k, a, b, t]) => `<li><span>${esc(t)}</span><b>${esc(b)}</b></li>`).join('')}</ol>`
                : `<table class="pop-diff">${rowHtml}</table>`) : '') +
            (list.length ? `<ul>${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '') +
            (blocked ? `<p class="pop-block">${esc(blocked)}</p>` : '') +
            (!blocked && wb ? `<p class="pop-block">${esc(wb)}</p>` : '') +
            (pop.msg ? `<p class="pop-msg${pop.bad ? ' bad' : ''}" role="status">${esc(pop.msg)}</p>` : '') + '</div>' +
            '<div class="pop-foot">' +
            (canApply || act !== 'ADJUST' ? `<button type="button" class="srx-btn primary" data-pop="apply"${!WRITE_ENABLED || !canApply || wb || pop.done ? ' disabled' : ''}` +
                ` title="${esc(applyTip)}">Terapkan</button>` : '') +
            (r.changes.length || r.reasons.length ? '<button type="button" class="srx-btn" data-pop="copy">Salin</button>' : '') +
            (target ? `<button type="button" class="srx-link" data-pop="open" data-target="${target}">Buka di SiRUP ↗</button>` : '') +
            '</div>';
    }

    // Pop-up revisi 1→1 dengan isian per baris anggaran.
    function popEditHtml(p, r, act, target) {
        pop.target = target;
        // Setelah Terapkan, konfirmasi dan penyimpanan memakai salinan yang sama.
        if (pop.confirm && pop.plan) return confirmHtml(p, target, pop.plan, popRows(p, pop.plan));
        pop.confirm = false;
        const ed = editFor(p, r);
        const plan = planOf(p, ed, r);
        const wb = plan.err || writeBlockReason(p, target, plan);
        const ragu = r.rec === 'CEK';
        const intro = ed.dirty ? 'Isian Anda:'
            : ed.dugaan ? 'MAK paket ini tidak cocok dengan RKA. Penggantinya hanya dugaan, karena nama itemnya mirip nama paket: periksa dulu, lalu pilih "pindahkan" bila benar.'
            : ed.mirip ? 'Usulan tool sudah diisikan dari item RKA yang namanya mirip nama paket, bukan sama persis. Cocokkan dulu dengan "↔ item RKA", lalu Terapkan.'
            : ed.saran ? 'Usulan tool sudah diisikan. Ubah bila perlu, lalu Terapkan.'
            : ragu ? 'Tool tidak bisa memastikan angkanya. Isi pagu yang benar, lalu Terapkan.'
            : 'Isi pagu yang benar, lalu Terapkan.';
        const list = r.rec === 'PECAH' || r.rec === 'BATAL' || ed.dugaan ? [] : r.reasons;
        const nol = p.lines.filter(l => !(l.pagu >= 1)).length;
        return `<div class="pop-head"><b>${esc(POP_TITLE[act])}</b><span>${esc(p.id)}</span>` +
            `<button type="button" class="srx-x" data-pop="close" aria-label="Tutup">✕</button></div>` +
            `<div class="pop-body"><p>${esc(intro)}</p>` + editHtml(p, ed, plan) +
            (nol ? `<p class="pe-note">${nol} baris bernilai Rp 0 di paket ini ikut dikeluarkan saat disimpan, karena formulir SiRUP menolak pagu 0.</p>` : '') +
            (list.length ? `<ul>${list.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : '') +
            `<p class="pop-block" id="srx-pe-err"${plan.changes.length && wb ? '' : ' hidden'}>${plan.changes.length ? esc(wb) : ''}</p>` +
            (pop.msg ? `<p class="pop-msg${pop.bad ? ' bad' : ''}" role="status">${esc(pop.msg)}</p>` : '') + '</div>' +
            '<div class="pop-foot">' +
            `<button type="button" class="srx-btn primary" data-pop="apply"${!WRITE_ENABLED || wb || pop.done ? ' disabled' : ''} title="${esc(wb || TIP_TERAPKAN)}">Terapkan</button>` +
            `<button type="button" class="srx-btn" data-pop="reset"${ed.dirty ? '' : ' hidden'} title="Buang isian dan kembali ke ${ed.saran ? 'usulan tool' : 'pagu sekarang'}">Ulangi</button>` +
            `<button type="button" class="srx-btn" data-pop="copy">Salin</button>` +
            `<button type="button" class="srx-link" data-pop="open" data-target="${target}" title="Hanya bila isian lain (lokasi, jadwal, uraian) juga perlu diubah">Buka di SiRUP ↗</button></div>`;
    }

    function defaultAlasan(p, target, r) {
        // Catatan dugaan/cek tool tidak ikut ke alasan resmi; hanya sebab batal yang pasti.
        const why = r && r.rec === 'BATAL' && r.reasons && r.reasons[0] ? ` (${r.reasons[0]})` : '';
        const t = target === 'PEMBATALAN' ? `Pembatalan paket karena tidak sesuai RKA-K/L/DIPA TA ${p.tahun}${why}.`
                                          : `Penyesuaian pagu paket dengan RKA-K/L/DIPA TA ${p.tahun}.`;
        return t.slice(0, 300);
    }

    // Langkah kedua Terapkan: ringkasan, alasan (wajib), lalu Simpan ke SiRUP.
    function confirmHtml(p, target, r, rows) {
        const batal = target === 'PEMBATALAN';
        if (pop.alasan == null) pop.alasan = defaultAlasan(p, target, r);
        const rowHtml = rows.map(([k, a, b, t]) => `<tr${t ? ` title="${esc(t)}"` : ''}><th scope="row">${esc(k)}</th><td>${esc(a)}</td>` +
            `<td class="arr" aria-hidden="true">${a ? '→' : ''}</td><td class="new">${esc(b)}</td></tr>`).join('');
        return `<div class="pop-head"><b>Simpan ke SiRUP?</b><span>${esc(p.id)}</span>` +
            `<button type="button" class="srx-x" data-pop="close" aria-label="Tutup">✕</button></div>` +
            '<div class="pop-body">' +
            `<p>${batal ? `Paket <b>${esc(p.nama)}</b> dibatalkan; pagu ${esc(rpTxt(p.total))} dilepas dari MAK-nya.`
                        : `Revisi 1→1 paket <b>${esc(p.nama)}</b>:`}</p>` +
            (!batal && rows.length ? `<table class="pop-diff">${rowHtml}</table>` : '') +
            `<label class="pop-field" for="srx-alasan">Alasan revisi <span>(wajib, tercatat di SiRUP)</span></label>` +
            `<textarea id="srx-alasan" rows="3" maxlength="500"${pop.busy || pop.done ? ' disabled' : ''}>${esc(pop.alasan)}</textarea>` +
            `<p class="pop-warn">Langsung tersimpan di SiRUP atas nama akun yang sedang login${ctx.role ? ' (' + esc(namaPeran(ctx.role)) + ')' : ''}. ` +
            (batal ? 'Paket yang sudah batal hanya bisa diaktifkan kembali dengan persetujuan PA/KPA.'
                   : 'Paket lama langsung diganti paket baru berstatus Final Draft, dan paket baru itu masih harus Anda umumkan di SiRUP. Hanya anggaran di atas yang berubah; lokasi, jadwal, metode, dan isian lainnya tetap.' +
                     (/@\s*\d/.test(p.uraian || '') ? ' Rincian item di uraian dan spesifikasi pekerjaan juga tetap seperti sekarang, jadi bisa tidak sama lagi dengan pagu baru.' : '')) + '</p>' +
            (pop.msg ? `<p class="pop-msg${pop.bad ? ' bad' : ''}" role="status">${esc(pop.msg)}</p>` : '') + '</div>' +
            '<div class="pop-foot">' +
            (pop.done ? '' : `<button type="button" class="srx-btn primary${batal ? ' danger' : ''}" data-pop="save"${pop.busy ? ' disabled' : ''}>` +
                `${pop.busy ? 'Menyimpan…' : 'Simpan ke SiRUP'}</button>`) +
            (pop.done && pop.umum ? '<button type="button" class="srx-btn primary" data-pop="umumkan">Umumkan di SiRUP ↗</button>' : '') +
            `<button type="button" class="srx-btn" data-pop="back"${pop.busy ? ' disabled' : ''}>${pop.done ? 'Tutup' : 'Kembali'}</button>` +
            '</div>';
    }

    function toast(text, bad) {
        const el = $('#srx-toast');
        if (!el) return;
        el.textContent = text;
        el.className = 'srx-toast' + (bad ? ' bad' : '');
        el.hidden = false;
        clearTimeout(toast.t);
        toast.t = setTimeout(() => { el.hidden = true; }, 20000);
    }

    function renderPop() {
        const el = document.getElementById('srx-pop');
        const ws = document.getElementById('srx-ws');
        if (!el || !ws || !pop) return;
        const p = state.rup.find(x => x.id === pop.id);
        if (p && !document.contains(pop.btn)) {       // kartu digambar ulang: pakai tombol barunya
            pop.btn = document.querySelector(`#srx-right .srx-card[data-id="${CSS_ID(pop.id)}"] button[data-act="${pop.act}"]`) || pop.btn;
        }
        if (!p || !document.contains(pop.btn)) { if (!pop.done) closePop(); return; }
        const fo = el.contains(document.activeElement) && document.activeElement.id ? document.activeElement : null;
        const keep = fo && { id: fo.id, a: fo.selectionStart, b: fo.selectionEnd };
        const gulir = el.querySelector('.pop-body') ? el.querySelector('.pop-body').scrollTop : 0;
        el.innerHTML = popHtml(p);
        el.hidden = false;
        const isi = el.querySelector('.pop-body');
        if (isi) isi.scrollTop = pop.msg ? isi.scrollHeight : gulir;      // pesan ada di bawah: tampilkan
        el.classList.toggle('is-edit', !!el.querySelector('.pop-edit'));
        const back = keep && document.getElementById(keep.id);
        if (back) {
            back.focus({ preventScroll: true });
            if (keep.a != null && back.setSelectionRange) back.setSelectionRange(keep.a, keep.b);
        }
        el.setAttribute('aria-label', `${POP_TITLE[pop.act]} paket ${p.id}`);
        pop.btn.setAttribute('aria-expanded', 'true');
        const wr = ws.getBoundingClientRect(), br = pop.btn.getBoundingClientRect();
        const w = el.offsetWidth, h = el.offsetHeight;
        const left = Math.max(8, Math.min(br.right - wr.left - w, wr.width - w - 8));
        let top = br.bottom - wr.top + 6;
        if (top + h > wr.height - 8) top = br.top - wr.top - h - 6;
        top = Math.max(8, Math.min(top, wr.height - h - 8));
        el.style.left = left + 'px';
        el.style.top = top + 'px';
    }

    function popSay(text, bad) {
        if (!pop) return;
        pop.msg = text;
        pop.bad = !!bad;
        renderPop();
    }

    async function onPopClick(e) {
        const b = e.target.closest('button[data-pop]');
        if (!b || b.disabled || !pop) return;
        const what = b.dataset.pop;
        // Paket yang baru direvisi mendapat id baru, jadi Tutup tidak boleh menunggu paketnya ditemukan.
        if (what === 'close' || (what === 'back' && pop.done)) { closePop(true); return; }
        if (what === 'umumkan') { if (pop.umum && !bukaUmumkan(pop.umum)) toast(POPUP_BLOCKED, true); return; }
        const p = state.rup.find(x => x.id === pop.id);
        if (!p) return;
        const isian = document.querySelector('#srx-pop .pop-edit') ? popEdit() : null;
        if (what === 'row' || what === 'mak' || what === 'reset') {
            if (!isian) return;
            pop.msg = '';
            if (what === 'reset') edits.delete(p.id);
            else {
                const x = isian.ed.rows.find(q => q.li === Number(b.dataset.li));
                if (!x) return;
                isian.ed.dirty = true;
                if (what === 'mak') {
                    const balik = x.newMak !== x.line.mak;
                    x.newMak = balik ? x.line.mak : x.saranMak;
                    x.neu = balik ? x.old : x.saranNeu;
                }
                else { x.hapus = !x.hapus; x.np = false; if (!x.hapus && !(x.neu >= 1)) x.neu = x.old; }
            }
            renderPop();
            const nx = document.querySelector(what === 'reset' ? '#srx-pop [data-pop="close"]' : `#srx-pop [data-pop="${what}"][data-li="${b.dataset.li}"]`);
            if (nx) nx.focus({ preventScroll: true });
            return;
        }
        if (what === 'copy') {
            const r = isian ? planOf(p, isian.ed, isian.r) : state.analysis && state.analysis.pkg.get(p.id);
            popSay(r && (await copyText(changesText(p, r))) ? 'Usulan disalin.' : 'Clipboard tidak bisa diakses browser.', !r);
            return;
        }
        if (what === 'open') {
            b.disabled = true;
            try { await doAction(p, b.dataset.target, popSay, isian ? planOf(p, isian.ed, isian.r) : null); } finally { b.disabled = false; }
            return;
        }
        if (what === 'apply') {
            if (isian) {
                const plan = planOf(p, isian.ed, isian.r);
                const why = plan.err || writeBlockReason(p, 'SATU_KE_SATU', plan);
                if (why) { popSay(why, true); return; }
                pop.plan = plan;
            }
            pop.confirm = true; pop.msg = ''; pop.bad = false;
            renderPop();
            const ta = document.getElementById('srx-alasan');
            if (ta) ta.focus({ preventScroll: true });
            return;
        }
        if (what === 'back') {
            pop.confirm = false; pop.plan = null; pop.msg = ''; renderPop();
            return;
        }
        if (what === 'save') {
            const ta = document.getElementById('srx-alasan');
            const alasan = ta ? ta.value : (pop.alasan || '');
            pop.alasan = alasan;
            const target = pop.target;
            const r = pop.plan || (state.analysis && state.analysis.pkg.get(p.id)) || { changes: [], reasons: [] };
            if (!alasan.trim()) { popSay('Alasan revisi wajib diisi.', true); return; }
            pop.busy = true; pop.msg = 'Menyimpan ke SiRUP…'; pop.bad = false;
            renderPop();
            const mine = pop;
            try {
                const hasil = await applyPaket(p, target, r, alasan, e);
                const msg = hasil.msg;
                mine.busy = false; mine.done = true; mine.msg = msg; mine.bad = false;
                mine.umum = hasil.umum ? { id: hasil.umum, jenis: p.jenis, tahun: p.tahun } : null;
                edits.delete(p.id);
                if (pop === mine) renderPop();
                toast(msg);
                const segar = await segarkanPaket(p, hasil).catch(() => false);
                if (!segar) setTimeout(() => loadRupFor(ctx.tahun), 1200);
            } catch (err) {
                mine.busy = false; mine.msg = err.message; mine.bad = true;
                if (pop === mine) renderPop(); else toast(`Paket ${p.id}: ${err.message}`, true);
            }
        }
    }

    function onCardClick(e) {
        const b = e.target.closest('button[data-act]');
        if (!b || b.disabled) return;
        if (b.dataset.act === 'baru') {
            const row = state.focus >= 0 && state.rka ? state.rka.rows[state.focus] : null;
            openSync('nw', row ? row.key : '');
            return;
        }
        const card = b.closest('.srx-card');
        const fd = card && b.dataset.act === 'UMUMKAN' && state.belum.find(x => x.id === card.dataset.id);
        if (fd) { if (!bukaUmumkan(fd)) toast(POPUP_BLOCKED, true); return; }
        if (!card || !state.rup.some(x => x.id === card.dataset.id)) return;
        openPop(b, card.dataset.id, b.dataset.act);
    }

    // Cadangan: buka formulir atau daftar paket SiRUP di tab baru.
    async function doAction(p, act, say, plan) {
        say('Memeriksa opsi revisi paket ini di SiRUP…');
        let pil;
        try {
            pil = await ensurePilihan(p);
        } catch (err) {
            say(err.message, true);
            return;
        }
        const blocked = blockedReason(pil, act);
        if (blocked) { say(blocked, true); return; }
        const jenis = p.jenis === 'PENYEDIA' ? 'penyedia' : 'swakelola';
        const path = act === 'PEMBATALAN' ? null : revisionPath(p, act, pil);
        if (!path) {
            const ok = await copyText(p.nama);
            if (!openSirup(listPath(p), p.tahun)) { say(POPUP_BLOCKED, true); return; }
            say(`Daftar paket ${jenis} TA ${p.tahun} dibuka di tab baru${ok ? ' dan nama paketnya sudah disalin' : ''}. ` +
                `Cari paket ${p.id}, tekan "Revisi Paket" di kolom Aksi, lalu pilih ${act === 'PEMBATALAN' ? 'pembatalan' : ACT_LABEL[act].replace('Revisi ', '')}.`);
            return;
        }
        const r = plan || (state.analysis && state.analysis.pkg.get(p.id));
        let copied = '';
        if (r && r.changes.length && act === 'SATU_KE_SATU') {
            const one = r.changes.length === 1 && !r.changes[0].hapus;
            if (await copyText(one ? String(Math.round(r.changes[0].neu)) : changesText(p, r))) {
                copied = one ? ` Pagu usulan ${rpTxt(r.changes[0].neu)} sudah disalin.` : ' Ringkasan usulan sudah disalin.';
            }
        }
        if (!openSirup(path, p.tahun)) { say(POPUP_BLOCKED, true); return; }
        say(`Formulir ${ACT_LABEL[act]} paket ${p.id} dibuka di tab baru.${copied}`);
    }

    // ─── Unduh usulan ────────────────────────────────────────────────────────
    async function unduhBuku(wb, nama) {
        const buf = await wb.xlsx.writeBuffer();
        const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
        const a = document.createElement('a');
        const d = new Date();
        const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
        a.href = URL.createObjectURL(blob);
        a.download = `${nama}_${stamp}.xlsx`;
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 3000);
    }

    async function exportXlsx() {
        const A = state.analysis;
        if (!A || !state.rka) return;
        const btn = $('#srx-export');
        btn.disabled = true;
        try {
            const wb = new ExcelJS.Workbook();
            wb.creator = APP_TITLE + ' v' + APP_VERSION;
            const ws = wb.addWorksheet('Usulan per paket', { views: [{ state: 'frozen', ySplit: 4 }] });
            ws.getCell('A1').value = `${APP_TITLE} — ${ctx.satkerKode} ${ctx.satkerName} — TA ${ctx.tahun}`;
            ws.getCell('A1').font = { bold: true, size: 13 };
            ws.getCell('A2').value = `RKA: ${state.file ? state.file.name : '-'} · Paket terumumkan per ${new Date().toLocaleString('id-ID')} · Usulan hasil tool, periksa sebelum dikerjakan di SiRUP.` +
                (Object.values(ctx.ppk).includes('NP') ? ` · Non-pengadaan menurut pilihan PPK: ${Object.keys(LAYANAN_NAMA).filter(k => ctx.ppk[k] === 'NP').map(k => LAYANAN_NAMA[k].toLowerCase()).join(', ')}.` : '');
            const head = ['Kode RUP', 'Jenis', 'Nama paket', 'Pagu paket', 'MAK', 'Pagu baris', 'Status baris', 'Pasangan item RKA',
                          'Nilai RKA pasangan', 'Pagu akun RKA', 'Total paket di akun', 'Usulan paket', 'Usulan baris', 'Total usulan', 'Catatan'];
            const hr = ws.getRow(4);
            head.forEach((h, i) => { const c = hr.getCell(i + 1); c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F497D' } }; c.alignment = { wrapText: true, vertical: 'middle' }; });
            const widths = [11, 10, 42, 16, 32, 16, 34, 40, 16, 16, 16, 22, 34, 16, 50];
            widths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });
            let rn = 5;
            const pk = state.rup.slice().sort((a, b) => REC[(A.pkg.get(a.id) || {}).rec || 'NONE'].order - REC[(A.pkg.get(b.id) || {}).rec || 'NONE'].order || b.total - a.total);
            for (const p of pk) {
                const r = A.pkg.get(p.id);
                const lines = r.lines.length ? r.lines : [{ line: { mak: '', pagu: 0, key: '' }, status: '' }];
                for (const L of lines) {
                    const info = A.akun.get(L.line.key);
                    const ch = r.changes.find(c => c.L === L);
                    const pr = L.pair ? (L.pair.whole ? '(seluruh akun)' : L.pair.units.map(u => u.head ? u.head.uraian : u.rows[0].uraian).join(' + ')) : '';
                    const row = ws.getRow(rn++);
                    row.values = [p.id, p.jenis === 'PENYEDIA' ? 'Penyedia' : 'Swakelola', p.nama, p.total, L.line.mak, L.line.pagu,
                                  LINE_TEXT[L.status] || L.status, pr, L.rkaPagu != null ? L.rkaPagu : null,
                                  info ? info.akunPagu : null, info ? info.rupSum : null, r.label,
                                  ch ? (ch.hapus ? 'hapus baris' : (ch.newMak && ch.newMak !== ch.mak ? 'MAK ' + ch.newMak + '; ' : '') + 'pagu ' + Math.round(ch.neu).toLocaleString('id-ID')) : '',
                                  r.changes.length ? r.newTotal : null, (p.milikLain ? [ketLain().tag] : []).concat(r.reasons).join(' | ')];
                    [4, 6, 9, 10, 11, 14].forEach(c => { row.getCell(c).numFmt = '#,##0'; });
                    row.alignment = { vertical: 'top', wrapText: true };
                }
            }
            ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: Math.max(4, rn - 1), column: head.length } };

            const ws2 = wb.addWorksheet('Sisa per akun', { views: [{ state: 'frozen', ySplit: 1 }] });
            ws2.columns = [{ header: 'MAK akun', width: 34 }, { header: 'Uraian akun', width: 44 }, { header: 'Pagu akun RKA', width: 18 },
                           { header: 'Paket terumumkan', width: 18 }, { header: 'Sisa', width: 18 }, { header: 'Jumlah paket', width: 12 }];
            ws2.getRow(1).font = { bold: true };
            for (const r of state.rka.rows) {
                if (r.kind !== 'akun' || /^51/.test(r.code)) continue;
                const e = A.rupByPrefix.get(r.key);
                const sum = e ? e.sum : 0;
                const row = ws2.addRow([r.key, r.uraian, r.pagu || 0, sum, (r.pagu || 0) - sum, e ? e.ids.size : 0]);
                [3, 4, 5].forEach(c => { row.getCell(c).numFmt = '#,##0'; });
            }
            await unduhBuku(wb, `Usulan_RUP_${ctx.satkerKode}_TA${ctx.tahun}`);
        } catch (e) {
            console.error(e);
            setFileStatus('Gagal menyusun file usulan: ' + e.message, 'bad');
        } finally {
            btn.disabled = false;
        }
    }
