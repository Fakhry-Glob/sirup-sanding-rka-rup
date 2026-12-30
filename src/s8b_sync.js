
    // ─── Panel PKKR & Struktur Anggaran ─────────────────────────────────────
    // Dua bagian, masing-masing dengan pratinjau sebelum → sesudah dan satu
    // tombol "Simpan ke SiRUP". Tidak ada yang tersimpan sebelum tombol itu diklik.
    const sync = {
        open: false, tab: 'sa',
        sa: null, saLoading: false, saErr: '', saMsg: '', saBad: false, saConfirm: false, saBusy: false,
        pk: null, pkLoading: false, pkErr: '', pkMsg: '', pkBad: false, pkConfirm: false, pkBusy: false, pkProgress: '', pkStatus: []
    };

    function openSync(tab, cari) {
        closePop();
        sync.open = true;
        if (tab) sync.tab = tab;
        sync.nwCari = cari || '';
        renderSync();
        if (sync.tab === 'sa') loadSa(); else if (sync.tab === 'nw') loadNw(); else loadPk();
        const el = $('#srx-sync');
        const first = el && el.querySelector('button[data-sync="tab"]');
        if (first) first.focus({ preventScroll: true });
    }

    // Selagi menyimpan, panel tidak ditutup dan datanya tidak diganti: penyimpanan yang berjalan tanpa
    // terlihat tidak bisa diawasi atau dihentikan.
    function sedangSimpan() {
        if (!sync.saBusy && !sync.pkBusy && !sync.nwBusy) return false;
        toast(sync.nwSemua && sync.nwSemua.jalan ? 'Masih menyimpan ke SiRUP. Tekan Hentikan bila ingin berhenti.' : 'Masih menyimpan ke SiRUP. Tunggu sampai selesai.', true);
        return true;
    }

    function closeSync() {
        if (sedangSimpan()) return;
        sync.open = false;
        const el = $('#srx-sync');
        if (el) { el.hidden = true; el.innerHTML = ''; }
        const b = $(sync.tab === 'nw' ? '#srx-baru-open' : '#srx-sync-open');
        if (b) b.focus({ preventScroll: true });
    }

    async function loadSa(force) {
        if (state.rupLoading) { sync.saErr = ''; renderSync(); return; }
        if (!force && sync.sa && sync.sa.tahun === ctx.tahun && sync.sa.rupTahun === state.rupTahun && sync.sa.rup === state.rup) return;
        sync.saLoading = true; sync.saErr = ''; sync.saConfirm = false;
        sync.saMsg = ''; sync.saBad = false;
        renderSync();
        try {
            const cur = await loadStruktur(ctx.tahun);
            sync.sa = { tahun: ctx.tahun, rupTahun: state.rupTahun, rup: state.rup, cur, target: strukturFromRup(state.rup) };
        } catch (e) { sync.saErr = e.message; }
        sync.saLoading = false;
        renderSync();
    }

    function pkYearProblem() {
        if (!state.rka) return 'Pilih file RKA-K/L atau FA Detail dulu: PKKR disesuaikan dengan file itu.';
        const ta = fileTahun();
        if (ta && ta !== ctx.tahun) return `File RKA bertanda TA ${ta}, sedangkan TA yang dipilih ${ctx.tahun}. Samakan dulu pilihan TA di atas.`;
        if (!ta && !state.yearConfirmed) return `Tahun file RKA tidak terbaca. Pastikan dulu bahwa file ini TA ${ctx.tahun} (tombol di panel kanan).`;
        return '';
    }

    // PKKR dan Struktur Anggaran milik KPA. PPK hanya melihat komponen yang didelegasikan, jadi
    // sisa pohon PKKR akan tampak belum ada dan diusulkan sebagai node baru (ganda).
    const bukanKpa = () => jenisPeran(ctx.role) !== 'KPA';

    async function loadPk(force) {
        if (bukanKpa()) { sync.pk = null; sync.pkErr = ''; renderSync(); return; }
        const prob = pkYearProblem();
        if (prob) { sync.pkErr = ''; renderSync(); return; }
        if (!force && sync.pk && sync.pk.tahun === ctx.tahun && sync.pk.rka === state.rka) return;
        sync.pkLoading = true; sync.pkErr = ''; sync.pkConfirm = false; sync.pkStatus = [];
        sync.pkMsg = ''; sync.pkBad = false; sync.pkDone = false;
        sync.pkProgress = 'Membaca PKKR…';
        renderSync();
        try {
            const nodes = await crawlPkkr(ctx.tahun, state.rka, (m) => { sync.pkProgress = m; renderSync(); });
            sync.pk = { tahun: ctx.tahun, rka: state.rka, plan: planPkkr(state.rka, nodes), nNodes: nodes.size };
        } catch (e) { sync.pkErr = e.message; }
        sync.pkLoading = false; sync.pkProgress = '';
        renderSync();
    }

    function saRkaPengadaan() {
        if (!state.rka || pkYearProblem()) return null;
        const out = { _all: 0 };
        SA_GROUPS.forEach(g => { out[g.key] = 0; });
        for (const r of state.rka.rows) {
            if (r.kind !== 'akun') continue;
            const g = SA_GROUPS.find(x => x.test(String(r.code || '')));
            if (g) { out[g.key] += Number(r.paguPengadaan) || 0; out._all += Number(r.pagu) || 0; }
        }
        return out;
    }

    function saHtml() {
        if (state.rupLoading) return '<p class="sy-status">Tunggu daftar paket terumumkan selesai dimuat.</p>';
        if (sync.saLoading) return '<p class="sy-status">Membaca Struktur Anggaran di SiRUP…</p>';
        if (sync.saErr) return `<p class="sy-status bad">${esc(sync.saErr)}</p><div class="sy-foot"><button type="button" class="srx-btn" data-sync="sa-reload">Coba lagi</button></div>`;
        const s = sync.sa;
        if (!s) return '';
        const rka = saRkaPengadaan();
        const diffAny = SA_GROUPS.some(g => Math.abs((s.target[g.key] || 0) - (s.cur.cur[g.key] || 0)) > 1);
        const totCur = SA_GROUPS.reduce((t, g) => t + (s.cur.cur[g.key] || 0), 0);
        const totNew = SA_GROUPS.reduce((t, g) => t + (s.target[g.key] || 0), 0);
        const totRka = rka ? SA_GROUPS.reduce((t, g) => t + (rka[g.key] || 0), 0) : 0;
        const row = (label, a, b, c, cls) => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row">${esc(label)}</th><td>${rpTxt(a)}</td>` +
            `<td class="new">${rpTxt(b)}</td><td class="${Math.abs(b - a) > 1 ? 'chg' : 'same'}">${Math.abs(b - a) > 1 ? signedNum(b - a) : 'sama'}</td>` +
            (rka ? `<td class="ref">${rpTxt(c)}</td>` : '') + '</tr>';
        const list = ids => ids.slice(0, 6).join(', ') + (ids.length > 6 ? ', …' : '');
        const overAll = !!rka && totNew > rka._all + 1;
        const blocked = state.lainGagal
            ? `Daftar publik paket satker gagal dibaca (${state.lainGagal}), jadi jumlah paket terumumkan di atas bisa kurang. Tekan "Baca ulang"; Struktur Anggaran belum bisa disimpan.`
            : overAll
            ? `Paket terumumkan (Rp ${numTxt(totNew)}) melebihi seluruh pagu belanja akun 52–58 di file RKA (Rp ${numTxt(rka._all)}), jadi pasti ada paket ganda ` +
              'atau paket yang seharusnya dibatalkan. Selesaikan usulan Batal/Revisi di panel kanan dulu; Struktur Anggaran belum bisa disimpan.'
            : s.target.unread > 0
            ? `Rp ${numTxt(s.target.unread)} pagu paket belum bisa digolongkan per jenis belanja, jadi Struktur Anggaran belum disimpan. ` +
              (s.target.makPkgs.length ? `MAK paket ${list(s.target.makPkgs)} tidak sampai ke akun (6 digit): perbaiki MAK-nya dulu, misalnya lewat usulan Revisi 1→1 di kartunya. ` : '') +
              (s.target.failPkgs.length ? `Rincian anggaran paket ${list(s.target.failPkgs)} gagal dibaca: muat ulang daftar paket.` : '')
            : '';
        const nPk = state.rup.length;
        let html = `<p>Struktur Anggaran TA ${s.tahun} di SiRUP dibandingkan dengan jumlah pagu <b>${nPk} paket terumumkan</b> ` +
            `(penyedia dan swakelola) per jenis belanja, menurut akun di MAK paketnya.${s.cur.lastUpdated ? ` Terakhir diubah di SiRUP ${esc(String(s.cur.lastUpdated).slice(0, 10))}.` : ''}</p>` +
            '<table class="sy-table"><thead><tr><th scope="col">Jenis belanja</th><th scope="col">Di SiRUP sekarang</th><th scope="col">Paket terumumkan</th>' +
            `<th scope="col">Selisih</th>${rka ? '<th scope="col" title="Pagu akun di file RKA setelah item non-pengadaan dikeluarkan">RKA (pengadaan)</th>' : ''}</tr></thead><tbody>` +
            SA_GROUPS.map(g => row(g.label, s.cur.cur[g.key] || 0, s.target[g.key] || 0, rka ? rka[g.key] : 0)).join('') +
            row('Total belanja pengadaan', totCur, totNew, totRka, 'tot') + '</tbody></table>';
        if (totCur > 0) html += `<p class="sy-note">Dari angka di tabel, pengisian RUP ≈ ${(totNew / totCur * 100).toFixed(2).replace('.', ',')}% ` +
            '(paket terumumkan ÷ Struktur Anggaran sekarang). data.inaproc.id menghitung dari salinan datanya sendiri, jadi angkanya bisa berbeda. ' +
            'Setelah disimpan, Struktur Anggaran sama dengan jumlah paket terumumkan saat ini.</p>';
        if (rka && !overAll && totNew > totRka + 1) {
            html += `<p class="sy-warn">Paket terumumkan (Rp ${numTxt(totNew)}) melebihi pagu pengadaan di file RKA (Rp ${numTxt(totRka)}) ` +
                `sebesar Rp ${numTxt(totNew - totRka)}. Periksa dulu paket ganda atau paket yang seharusnya dibatalkan (usulan Batal/Revisi di panel kanan); ` +
                'bila selisihnya karena item yang tool anggap non-pengadaan, Struktur Anggaran tetap boleh disimpan.</p>';
        }
        if (blocked) html += `<p class="sy-block">${esc(blocked)}</p>`;
        else if (!diffAny) html += '<p class="sy-ok">Struktur Anggaran sudah sama dengan paket terumumkan.</p>';
        if (sync.saConfirm && !blocked && diffAny) {
            html += `<p class="sy-warn">Simpan Struktur Anggaran TA ${s.tahun} sesuai kolom "Paket terumumkan"? Langsung tersimpan di SiRUP atas nama akun yang sedang login${ctx.role ? ' (' + esc(namaPeran(ctx.role)) + ')' : ''}.</p>`;
        }
        if (bukanKpa()) return html + '<p class="sy-block">Struktur Anggaran hanya bisa diperbarui oleh akun KPA. Tabel ini untuk dilihat saja.</p><div class="sy-foot"><button type="button" class="srx-btn" data-sync="sa-reload">Baca ulang</button></div>';
        if (sync.saMsg) html += `<p class="sy-msg${sync.saBad ? ' bad' : ''}" role="status">${esc(sync.saMsg)}</p>`;
        html += '<div class="sy-foot">';
        if (sync.saConfirm && !blocked && diffAny) {
            html += `<button type="button" class="srx-btn primary" data-sync="sa-save"${sync.saBusy ? ' disabled' : ''}>${sync.saBusy ? 'Menyimpan…' : 'Simpan ke SiRUP'}</button>` +
                `<button type="button" class="srx-btn" data-sync="sa-back"${sync.saBusy ? ' disabled' : ''}>Kembali</button>`;
        } else {
            html += `<button type="button" class="srx-btn primary" data-sync="sa-apply"${blocked || !diffAny ? ' disabled' : ''}>Terapkan</button>` +
                '<button type="button" class="srx-btn" data-sync="sa-reload">Baca ulang</button>';
        }
        return html + '</div>';
    }

    function pkHtml() {
        if (bukanKpa()) return `<p class="sy-block">PKKR hanya bisa disesuaikan lewat akun KPA. Akun ini (${esc(namaPeran(ctx.role) || 'peran tidak terbaca')}) hanya melihat sebagian PKKR, jadi perbandingannya dengan file RKA tidak lengkap.</p>`;
        const prob = pkYearProblem();
        if (prob) return `<p class="sy-status">${esc(prob)}</p>`;
        if (sync.pkLoading) return `<p class="sy-status">${esc(sync.pkProgress || 'Membaca PKKR…')}</p>`;
        if (sync.pkErr) return `<p class="sy-status bad">${esc(sync.pkErr)}</p><div class="sy-foot"><button type="button" class="srx-btn" data-sync="pk-reload">Coba lagi</button></div>`;
        const k = sync.pk;
        if (!k) return '';
        const steps = k.plan.steps;
        const nUp = steps.filter(s => s.op === 'update').length, nNew = steps.length - nUp;
        // Paket terumumkan di bawah node yang pagunya akan turun: SiRUP bisa menolak bila jumlahnya melebihi pagu baru.
        const pkgUnder = new Map();
        if (state.rupTahun === k.tahun && Array.isArray(state.rup)) {
            const want = new Set(steps.filter(s => s.op === 'update' && s.pagu < s.from).map(s => s.d.key));
            for (const p of state.rup) for (const l of (p.lines || [])) {
                if (l.pkkrSumber === 'INTEGRASI') continue;      // paket di node Integrasi tidak membebani node Manual
                for (let i = 1; i <= Math.min(6, (l.segs || []).length); i++) {
                    const key = l.segs.slice(0, i).join('.');
                    if (want.has(key)) pkgUnder.set(key, (pkgUnder.get(key) || 0) + (+l.pagu || 0));
                }
            }
        }
        const over = steps.filter(s => s.op === 'update' && s.pagu < s.from && (pkgUnder.get(s.d.key) || 0) > s.pagu + TOL_PK);
        let html = `<p>PKKR Manual TA ${k.tahun} dibandingkan dengan file RKA (${k.nNodes} node PKKR terbaca). Node <b>Integrasi</b> terkunci dan tidak diubah. ` +
            'Node Manual diberi pagu sesuai RKA; salinan Manual dari node Integrasi diberi pagu sebesar jumlah cabang Manual di bawahnya. ' +
            'Sub komponen berisi pengadaan yang belum ada di PKKR dibuatkan rantai Manual.</p>';
        if (!steps.length) html += '<p class="sy-ok">PKKR Manual sudah sesuai RKA. Tidak ada yang perlu diubah.</p>';
        else {
            html += `<p><b>${steps.length} langkah</b>: ${nUp} ubah pagu, ${nNew} node baru. Urutan: pagu yang turun dikerjakan dari level terdalam, ` +
                'lalu pagu yang naik dan node baru dari level teratas, supaya jumlah pagu anak tidak pernah melebihi induknya.</p>' +
                (over.length ? `<p class="sy-warn">${over.length} langkah menurunkan pagu node Manual di bawah jumlah paket terumumkan yang tercatat di node itu ` +
                    '(ditandai ⚠ di kolom Status), artinya RUP di node itu melebihi RKA. Belum diketahui apakah SiRUP menolak langkah seperti ini; ' +
                    'bila ditolak, proses berhenti di langkah itu dan langkah sebelumnya tetap tersimpan. Sebaiknya selesaikan dulu usulan Batal/Revisi paketnya di panel kanan.</p>' : '') +
                '<div class="sy-scroll"><table class="sy-table sy-steps"><thead><tr><th scope="col">#</th><th scope="col">Langkah</th><th scope="col">Level</th>' +
                '<th scope="col">Kode</th><th scope="col">Nama</th><th scope="col">Pagu sekarang</th><th scope="col">Pagu baru</th><th scope="col">Status</th></tr></thead><tbody>' +
                steps.map((s, i) => {
                    const st = sync.pkStatus[i] || {};
                    const name = s.d.existing ? s.d.existing.nama : s.d.nama;
                    return `<tr class="${st.s || ''}"><td>${i + 1}</td><td>${s.op === 'create' ? (s.d.salinan ? 'Buat salinan Manual' : 'Buat node Manual') : 'Ubah pagu'}</td>` +
                        `<td>${esc(PK_LABEL[PK_LEVELS[s.d.lvl]])}</td><td class="code">${esc(s.d.key)}</td><td class="nm" title="${esc(name)}">${esc(name)}</td>` +
                        `<td>${s.op === 'create' ? '—' : rpTxt(s.from)}</td><td class="new">${rpTxt(s.pagu)}</td>` +
                        `<td class="st" title="${esc(st.m || '')}">${st.s === 'ok' ? '✓ tersimpan' : st.s === 'fail' ? '× gagal' : st.s === 'run' ? '…' :
                            over.includes(s) ? `<span class="warn" title="Paket terumumkan di node ini Rp ${numTxt(pkgUnder.get(s.d.key))}">⚠ paket ${rpTxt(pkgUnder.get(s.d.key))}</span>` : ''}</td></tr>`;
                }).join('') + '</tbody></table></div>';
        }
        if (k.plan.info.length) {
            html += `<details class="sy-info"><summary>${k.plan.info.length} catatan (tidak diubah)</summary><ul>` +
                k.plan.info.map(x => `<li><span class="code">${esc(x.key)}</span> ${esc(x.nama || '')}: ${esc(x.note)}, pagu ${rpTxt(x.pagu)}` +
                    (x.rka != null ? `, RKA ${rpTxt(x.rka)}` : '') + '</li>').join('') + '</ul></details>';
        }
        if (sync.pkConfirm && steps.length) {
            html += `<p class="sy-warn">Jalankan ${steps.length} langkah di atas berurutan? Setiap langkah langsung tersimpan di SiRUP atas nama akun yang sedang login` +
                `${ctx.role ? ' (' + esc(namaPeran(ctx.role)) + ')' : ''}, dengan alasan revisi "Penambahan Anggaran" atau "Pengurangan Anggaran". Proses berhenti di langkah pertama yang ditolak.</p>`;
        }
        if (sync.pkMsg) html += `<p class="sy-msg${sync.pkBad ? ' bad' : ''}" role="status">${esc(sync.pkMsg)}</p>`;
        html += '<div class="sy-foot">';
        if (sync.pkConfirm && steps.length) {
            html += `<button type="button" class="srx-btn primary" data-sync="pk-save"${sync.pkBusy ? ' disabled' : ''}>${sync.pkBusy ? 'Menyimpan…' : 'Simpan ke SiRUP'}</button>` +
                `<button type="button" class="srx-btn" data-sync="pk-back"${sync.pkBusy ? ' disabled' : ''}>Kembali</button>`;
        } else {
            html += `<button type="button" class="srx-btn primary" data-sync="pk-apply"${!steps.length || sync.pkDone ? ' disabled' : ''}>Terapkan</button>` +
                '<button type="button" class="srx-btn" data-sync="pk-reload">Baca ulang PKKR</button>';
        }
        return html + '</div>';
    }

    function renderSync() {
        const el = $('#srx-sync');
        if (!el || !sync.open) return;
        const keepScroll = el.querySelector('.sy-scroll');
        const top = keepScroll ? keepScroll.scrollTop : 0;
        const badan = el.querySelector('.sy-body');
        const topBadan = badan && badan.dataset.tab === sync.tab ? badan.scrollTop : 0;
        const cek = el.querySelector('.nw-cek');
        if (cek) sync.nwCek = cek.open;
        const khusus = el.querySelector('.nw-khusus');
        if (khusus) sync.nwKhusus = khusus.open;
        const tab = (id, label) => `<button type="button" role="tab" class="sy-tab${sync.tab === id ? ' is-on' : ''}" data-sync="tab" data-tab="${id}" ` +
            `aria-selected="${sync.tab === id}">${label}</button>`;
        el.innerHTML = `<div class="sy-head"><b>${sync.tab === 'nw' ? 'Paket baru dari RKA' : 'PKKR &amp; Struktur Anggaran'}</b>` +
            `<span>TA ${ctx.tahun}${ctx.satkerKode ? ' · ' + esc(ctx.satkerKode) : ''}</span>` +
            '<button type="button" class="srx-x" data-sync="close" aria-label="Tutup">✕</button></div>' +
            `<div class="sy-tabs" role="tablist">${tab('nw', 'Paket baru')}${tab('sa', 'Struktur Anggaran')}${tab('pk', 'PKKR')}</div>` +
            `<div class="sy-body" role="tabpanel" data-tab="${sync.tab}">${sync.tab === 'nw' ? nwHtml() : sync.tab === 'sa' ? saHtml() : pkHtml()}</div>`;
        el.hidden = false;
        el.querySelector('.sy-body').scrollTop = topBadan;
        const sc = el.querySelector('.sy-scroll');
        if (sc) sc.scrollTop = top;
        if (sync.tab === 'nw' && sync.nwCari && sync.nw && sync.nw.hasil) {
            // Dibuka dari baris RKA: usulan di bawah baris itu langsung diperlihatkan.
            const kena = Array.from(el.querySelectorAll('tr[data-nwkey]')).filter(tr => (tr.dataset.nwkey + '.').startsWith(sync.nwCari + '.'));
            kena.forEach(tr => tr.classList.add('is-cari'));
            if (kena[0]) kena[0].scrollIntoView({ block: 'nearest' });
        }
    }

    function onSyncChange(e) { if (e.target.matches('select,input[type="checkbox"]')) onSyncInput(e); }

    async function onSyncClick(e) {
        const b = e.target.closest('button[data-sync]');
        if (!b || b.disabled) return;
        const what = b.dataset.sync;
        if (what === 'close') { closeSync(); return; }
        if (what === 'tab') {
            if (sync.saBusy || sync.pkBusy || sync.nwBusy) return;
            sync.tab = b.dataset.tab;
            sync.nwCari = '';
            renderSync();
            if (sync.tab === 'sa') loadSa(); else if (sync.tab === 'nw') loadNw(); else loadPk();
            return;
        }
        if (/^nw-/.test(what)) { onNwClick(what, b, e); return; }
        if (what === 'sa-reload') { if (state.lainGagal) loadRupFor(ctx.tahun); else loadSa(true); return; }
        if (what === 'pk-reload') { sync.pkDone = false; loadPk(true); return; }
        if (what === 'sa-apply') { sync.saConfirm = true; sync.saMsg = ''; renderSync(); return; }
        if (what === 'sa-back') { sync.saConfirm = false; renderSync(); return; }
        if (what === 'pk-apply') { sync.pkConfirm = true; sync.pkMsg = ''; renderSync(); return; }
        if (what === 'pk-back') { sync.pkConfirm = false; renderSync(); return; }
        if (what === 'sa-save') {
            const s = sync.sa;
            if (!s || s.tahun !== ctx.tahun) return;
            sync.saBusy = true; sync.saMsg = 'Menyimpan Struktur Anggaran…'; sync.saBad = false;
            renderSync();
            try {
                const msg = await applyStruktur(s.tahun, s.target, e);
                sync.saMsg = msg; sync.saBad = false;
                toast(`Struktur Anggaran TA ${s.tahun}: ${msg}`);
                sync.saBusy = false; sync.saConfirm = false;
                await loadSa(true);
                sync.saMsg = msg;
            } catch (err) {
                sync.saMsg = err.message; sync.saBad = true; sync.saBusy = false;
            }
            renderSync();
            return;
        }
        if (what === 'pk-save') {
            const k = sync.pk;
            if (!k || k.tahun !== ctx.tahun || k.rka !== state.rka) { sync.pkMsg = 'Rencana sudah usang. Baca ulang PKKR.'; sync.pkBad = true; renderSync(); return; }
            sync.pkBusy = true; sync.pkMsg = 'Menyimpan langkah demi langkah…'; sync.pkBad = false; sync.pkStatus = [];
            renderSync();
            let ok = 0;
            try {
                await applyPkkrPlan(k.tahun, k.plan, e, (i, s, m) => {
                    sync.pkStatus[i] = { s, m };
                    if (s === 'ok') ok++;
                    renderSync();
                });
                sync.pkMsg = `${ok} langkah tersimpan. Tekan "Baca ulang PKKR" untuk memeriksa hasilnya.`;
                sync.pkBad = false;
                toast(`PKKR TA ${k.tahun}: ${ok} langkah tersimpan.`);
            } catch (err) {
                sync.pkMsg = `${ok} langkah tersimpan, lalu berhenti. ${err.message}`;
                sync.pkBad = true;
                toast(`PKKR TA ${k.tahun}: berhenti setelah ${ok} langkah. ${err.message}`, true);
            }
            sync.pkBusy = false; sync.pkConfirm = false; sync.pkDone = true;
            renderSync();
        }
    }
