
    // ─── Tab "Paket baru": usulan dari RKA ───────────────────────────────────
    // Semua peran bisa melihat dan mengunduh usulannya. PPK mengisi dan menyimpan sebagai Draft;
    // KPA mengisi, lalu menyimpannya lewat revisi satu ke banyak atau menitipkan berkasnya ke PPK.
    const JADWAL_KOSONG = () => ({ jadwalPemilihan: { awal: '', akhir: '' }, jadwalKontrak: { awal: '', akhir: '' }, jadwalPemanfaatan: { awal: '', akhir: '' } });
    Object.assign(sync, {
        nw: null, nwLoading: false, nwErr: '', nwProgress: '', nwBusy: false, nwBuka: '', nwYakin: false, nwMsg: '', nwBad: false,
        nwCara: new Map(), nwBerkas: null, nwIsi: new Map(), nwKunci: new Set(), nwJadi: [], nwJadwal: JADWAL_KOSONG(), nwCari: '', nwInduk: null, nwIndukJadi: ''
    });

    function nwTahunSalah() {
        if (!state.rka) return 'Pilih file RKA-K/L atau FA Detail dulu: paket baru disusun dari file itu.';
        const ta = fileTahun();
        if (ta && ta !== ctx.tahun) return `File RKA bertanda TA ${ta}, sedangkan TA yang dipilih ${ctx.tahun}. Samakan dulu pilihan TA di atas.`;
        if (!ta && !state.yearConfirmed) return `Tahun file RKA tidak terbaca. Pastikan dulu bahwa file ini TA ${ctx.tahun} (tombol di panel kanan).`;
        return '';
    }

    const nwSegar = () => !!(sync.nw && sync.nw.tahun === ctx.tahun && sync.nw.rka === state.rka && sync.nw.lain === state.lain);

    // Hitung ulang usulan dari paket yang sudah dimuat (tanpa permintaan baru).
    function nwHitung() {
        const n = sync.nw;
        const pk = state.rup.concat(state.belum, n.draf);
        n.rup = state.rup; n.belum = state.belum;
        n.hasil = cariPaketBaru(state.rka, analyze(state.rka, pk), pk, sync.nwCara);
        n.hasil.takTerlihat = n.acuan ? paguTakTerlihat(n.acuan, pk) : new Map();
        n.hasil.luar = [];
        if (n.acuan && jenisPeran(ctx.role) === 'PPK') {
            const milik = new Set(n.acuan.komponen.map(k => String(k.kode || '').trim()));
            const di = (x) => milik.has(x.key.split('.').slice(0, 5).join('.'));
            n.hasil.luar = n.hasil.usulan.filter(u => !di(u));
            n.hasil.usulan = n.hasil.usulan.filter(di);
            n.hasil.cek = n.hasil.cek.filter(di);
            n.hasil.total = n.hasil.usulan.reduce((t, u) => t + u.pagu, 0);
            n.hasil.totalCek = n.hasil.cek.reduce((t, c) => t + c.pagu, 0);
        }
        if (sync.nwBuka && !n.hasil.usulan.some(u => u.id === sync.nwBuka)) { sync.nwBuka = ''; sync.nwYakin = false; }
    }

    async function loadNw(force) {
        if (nwTahunSalah() || state.rupLoading) { sync.nwErr = ''; renderSync(); return; }
        if (sync.nwLoading) return;
        if (!force && nwSegar()) { if (sync.nw.rup !== state.rup || sync.nw.belum !== state.belum) nwHitung(); renderSync(); return; }
        if (sync.nw && sync.nw.rka !== state.rka) { sync.nwIsi.clear(); sync.nwCara.clear(); sync.nwBuka = ''; sync.nwBerkas = null; sync.nwInduk = null; sync.nwIndukJadi = ''; }
        const lain = state.lain, rka = state.rka, tahun = ctx.tahun;
        sync.nwLoading = true; sync.nwErr = ''; sync.nwMsg = ''; sync.nwBad = false; sync.nwYakin = false;
        sync.nwProgress = lain.length ? `Membaca ${lain.length} paket Draft supaya tidak diusulkan lagi…` : 'Menyusun usulan…';
        renderSync();
        try {
            const [draf, { tutup, titip }] = await Promise.all([muatDraf(), aksesBuat(tahun)]);
            const nw = { tahun, rka, lain, draf, tutup, titip, acuan: null, hasil: null };
            if (!tutup) nw.acuan = await muatAcuan(tahun);
            if (rka === state.rka && tahun === ctx.tahun && lain === state.lain) { sync.nw = nw; nwHitung(); }
        } catch (e) { sync.nwErr = e.message; }
        sync.nwLoading = false; sync.nwProgress = '';
        // File, tahun, atau daftar paket berganti selagi dibaca: ulangi dengan yang baru.
        if (!sync.nwErr && !nwSegar() && sync.open && sync.tab === 'nw') { loadNw(true); return; }
        renderSync();
    }

    // Daftar paket di SiRUP dibaca ulang dari awal; setelah itu kunci paket yang hasilnya tidak pasti dibuka.
    function nwBacaUlang() {
        sync.nw = null; acuanCache = null; sync.nwKunci.clear(); sync.nwInduk = null; sync.nwIndukJadi = ''; sync.nwBuka = ''; sync.nwYakin = false; sync.nwMsg = '';
        renderSync();
        loadRupFor(ctx.tahun);
    }

    async function nwBukaIsian(id) {
        const n = sync.nw, u = n && n.hasil.usulan.find(x => x.id === id);
        if (!u || n.tutup) return;
        sync.nwYakin = false; sync.nwMsg = ''; sync.nwBad = false;
        if (sync.nwBuka === id) { sync.nwBuka = ''; renderSync(); return; }
        sync.nwBuka = id;
        renderSync();
        if (!sync.nwIsi.has(id)) {
            try {
                const c = await cariContoh(u.key);
                if (!sync.nwIsi.has(id)) sync.nwIsi.set(id, isianBaru(u, n.acuan, c, sync.nwJadwal));
            } catch (e) { if (sync.nwBuka === id) { sync.nwMsg = e.message; sync.nwBad = true; } }
            if (sync.nwBuka === id) renderSync();
        }
        const el = $(`#srx-sync [data-nw-form]`);
        if (el) { el.scrollIntoView({ block: 'nearest' }); const f = el.querySelector('input,textarea,select'); if (f) f.focus({ preventScroll: true }); }
    }

    const nwOpsi = (list, v) => `<option value="">pilih…</option>` + list.map(x => `<option value="${esc(x.id)}"${x.id === v ? ' selected' : ''}>${esc(x.name)}</option>`).join('');

    // Pilihan bulan: tahun sebelumnya (tender dini) sampai setahun sesudah tahun anggaran.
    const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const namaBulan = (ym) => YM.test(ym) ? `${BULAN[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}` : ym;
    function nwBulan(v) {
        let h = '<option value="">bulan…</option>';
        for (let y = Number(ctx.tahun) - 1; y <= Number(ctx.tahun) + 1; y++) {
            h += `<optgroup label="${y}">` + BULAN.map((b, i) => { const ym = `${y}-${String(i + 1).padStart(2, '0')}`; return `<option value="${ym}"${ym === v ? ' selected' : ''}>${b} ${y}</option>`; }).join('') + '</optgroup>';
        }
        return h;
    }

    const nwKomponen = (x) => [x.nama, x.sumber ? (/^INTEGRASI$/i.test(x.sumber) ? 'Integrasi' : /^MANUAL$/i.test(x.sumber) ? 'Manual' : x.sumber) : '', `dipakai ${x.n} paket`, x.sisa == null ? '' : 'sisa pagu ' + rpTxt(x.sisa), 'id ' + x.id].filter(Boolean).join(' · ');

    function nwFormHtml(u, f, a) {
        const t = (k, label, v, extra) => `<label class="nw-f${extra && extra.lebar ? ' lebar' : extra && extra.dua ? ' dua' : ''}"><span>${label}</span>` +
            (extra && extra.baris ? `<textarea data-nw="${k}" rows="${extra.baris}">${esc(v)}</textarea>` : `<input type="text" data-nw="${k}" value="${esc(v)}"${extra && extra.maks ? ` maxlength="${extra.maks}"` : ''}>`) + '</label>';
        const s = (k, label, opsi) => `<label class="nw-f"><span>${label}</span><select data-nw="${k}">${opsi}</select></label>`;
        const c = (k, label, v) => `<label class="nw-c"><input type="checkbox" data-nw="${k}"${v ? ' checked' : ''}> ${label}</label>`;
        const lok = f.lokasiPekerjaan[0];
        const kom = komponenBaru(a, u.key).opsi || [];
        const met = f.pengadaanDikecualikan ? 'x' : f.rencanaMetodePemilihan;
        const bln = (k, b, n) => `<select data-nw="${k}.${b}" aria-label="${n}: bulan ${b}">${nwBulan(f[k][b])}</select>`;
        const j = JADWAL.map(([k, n]) => `<div class="nw-f"><span>${n}</span><div class="nw-bln">${bln(k, 'awal', n)}<i>s.d.</i>${bln(k, 'akhir', n)}</div></div>`).join('');
        return '<div class="nw-grid">' +
            t('namaPaket', 'Nama paket', f.namaPaket, { lebar: true }) +
            s('jenis', 'Jenis pengadaan', nwOpsi(a.jenis, f.jenisPengadaan[0].jenisPengadaan)) +
            s('metode', 'Metode pemilihan', nwOpsi(a.metode.concat([{ id: 'x', name: 'Dikecualikan' }]), met)) +
            s('asalDana', 'Asal dana (APBN)', nwOpsi(a.dana, f.sumberDana[0].asalDana)) +
            (kom.length > 1 ? `<label class="nw-f lebar"><span>Komponen PKKR (kode ini punya ${kom.length} catatan di SiRUP)</span><select data-nw="komponen">` +
                nwOpsi(kom.map(x => ({ id: x.id, name: nwKomponen(x) })), f.sumberDana[0].komponen) + '</select></label>' : '') +
            t('volumePekerjaan', 'Volume', f.volumePekerjaan, { maks: MAKS_TEKS }) +
            (lok ? t('detailLokasi', `Lokasi: ${esc(lok.kabupaten.name)}, ${esc(lok.provinsi.name)}`, lok.detailLokasi, { dua: true }) : '') +
            t('uraianPekerjaan', 'Uraian pekerjaan', f.uraianPekerjaan, { lebar: true, baris: Math.min(6, Math.max(2, u.items.length + 1)) }) +
            t('spesifikasiPekerjaan', 'Spesifikasi', f.spesifikasiPekerjaan, { lebar: true, baris: 2 }) +
            j +
            (a.blu && !f.pengadaanDikecualikan ? t('alasanMenggunakanAturanPbjp', 'Alasan memakai aturan PBJP (BLU)', f.alasanMenggunakanAturanPbjp, { lebar: true, maks: MAKS_TEKS }) : '') +
            '<div class="nw-cs lebar">' + c('produkDalamNegeri', 'Produk dalam negeri', f.produkDalamNegeri) + c('usahaKecilKoperasi', 'Usaha kecil/koperasi', f.usahaKecilKoperasi) +
            c('isPraDipa', 'Pra-DIPA', f.isPraDipa) + '</div>' +
            (f.usahaKecilKoperasi ? '' : t('alasanUsahaKecil', 'Alasan bukan usaha kecil/koperasi', f.alasanUsahaKecil, { lebar: true, maks: MAKS_TEKS })) + '</div>' +
            `<p class="sy-note">${f._berkas ? 'Isian ini dari berkas KPA; pagu dan MAK-nya dari file RKA.' : `Lokasi dicontoh dari paket ${esc(f._contoh)}.`} Jadwal yang Anda isi dipakai juga sebagai isian awal paket berikutnya. ` +
            'Aspek pengadaan berkelanjutan tidak dicentang; ubah di SiRUP bila perlu.</p>';
    }

    function nwYakinHtml(u, f, a) {
        const nm = (list, id) => (list.find(x => x.id === id) || {}).name || '-';
        const b = (k, v) => `<tr><th scope="row">${k}</th><td>${esc(v)}</td></tr>`;
        const lok = f.lokasiPekerjaan[0];
        const kom = komponenBaru(a, u.key).opsi || [];
        const k = kom.find(x => x.id === f.sumberDana[0].komponen) || {};
        return '<table class="nw-yakin"><tbody>' + b('Paket baru', f.namaPaket) + b('MAK', u.key) + (kom.length > 1 ? b('Komponen PKKR', nwKomponen(k)) : '') + b('Pagu', rpTxt(u.pagu)) +
            b('Jenis · metode', `${nm(a.jenis, f.jenisPengadaan[0].jenisPengadaan)} · ${f.pengadaanDikecualikan ? 'Dikecualikan' : nm(a.metode, f.rencanaMetodePemilihan)}`) +
            b('Sumber dana', 'APBN, ' + nm(a.dana, f.sumberDana[0].asalDana)) + b('Volume', f.volumePekerjaan) +
            b('Lokasi', `${lok.detailLokasi}, ${lok.kabupaten.name}, ${lok.provinsi.name}`) +
            JADWAL.map(([j, n]) => b(n, f[j].awal === f[j].akhir ? namaBulan(f[j].awal) : `${namaBulan(f[j].awal)} s.d. ${namaBulan(f[j].akhir)}`)).join('') +
            b('Tanda', [f.produkDalamNegeri ? 'produk dalam negeri' : 'bukan produk dalam negeri', f.usahaKecilKoperasi ? 'usaha kecil/koperasi' : 'bukan usaha kecil/koperasi', f.isPraDipa ? 'pra-DIPA' : ''].filter(Boolean).join(', ')) +
            '</tbody></table>' +
            (k.sisa != null && k.sisa < u.pagu
                ? `<p class="sy-warn">Sisa pagu komponen ini di PKKR SiRUP ${rpTxt(k.sisa)}, lebih kecil dari pagu paket. SiRUP bisa menolaknya; sesuaikan dulu lewat tab PKKR.</p>` : '') +
            `<p class="sy-warn">Simpan paket ini ke SiRUP sebagai Draft atas nama akun yang sedang login${ctx.role ? ' (' + esc(namaPeran(ctx.role)) + ')' : ''}? Draft belum diumumkan dan masih bisa diubah atau dihapus di SiRUP.</p>`;
    }

    function nwKakiForm(u) {
        const f = sync.nwIsi.get(u.id);
        if (sync.nwYakin) {
            return `<button type="button" class="srx-btn primary" data-sync="nw-save"${sync.nwBusy ? ' disabled' : ''}>${sync.nwBusy ? 'Menyimpan…' : 'Simpan ke SiRUP'}</button>` +
                `<button type="button" class="srx-btn" data-sync="nw-back"${sync.nwBusy ? ' disabled' : ''}>Kembali</button>`;
        }
        const kurang = kurangnya(f), h = halangan(u, f);
        if (sync.nw.titip) {
            return `<button type="button" class="srx-btn primary" data-sync="nw-open" data-id="${esc(u.id)}">Selesai</button>` +
                `<span class="nw-kurang${h ? ' bad' : ''}">${esc(h || (kurang.length ? 'Belum lengkap: ' + kurang.join(', ') : 'Lengkap'))}</span>`;
        }
        return `<button type="button" class="srx-btn primary" data-sync="nw-apply"${kurang.length || h ? ' disabled' : ''}>Terapkan</button>` +
            `<span class="nw-kurang${h ? ' bad' : ''}">${esc(h || (kurang.length ? 'Belum lengkap: ' + kurang.join(', ') : 'Lengkap'))}</span>`;
    }

    function nwBarisHtml(u, n) {
        const buka = sync.nwBuka === u.id, kunci = sync.nwKunci.has(u.id), f = sync.nwIsi.get(u.id);
        const ket = [u.items.length > 1 ? `${u.items.length} item` : '', u.sisaAkun ? 'sisa akun yang belum berpaket' : ''].filter(Boolean).map(esc);
        if (u.cara === 'item' ? n.hasil.usulan.filter(x => x.key === u.key && x.akun === u.akun).length > 1 : u.bisaPecah) {
            ket.push(`<button type="button" class="srx-link" data-sync="nw-cara" data-key="${esc(u.key)}" data-cara="${u.cara === 'item' ? 'akun' : 'item'}">${u.cara === 'item' ? 'gabung satu akun' : 'jadikan per item'}</button>`);
        }
        if (f && n.titip && !kurangnya(f).length) ket.push('siap');
        if (f && f._berkas) ket.push('diisi dari berkas KPA');
        const tahan = u.tunda.length ? `Kerjakan dulu revisi paket ${u.tunda.slice(0, 3).join(', ')} di akun ini; sebelum itu akunnya lewat pagu.` : kunci ? 'Hasil penyimpanan terakhir tidak pasti. Tekan "Baca ulang" sebelum mencoba lagi.' : '';
        let h = `<tr class="nw-r${buka ? ' is-on' : ''}" data-nwkey="${esc(u.key)}"><td class="nm" title="${esc(u.uraian)}"><b>${esc(f ? f.namaPaket : u.nama)}</b>${ket.length ? `<div class="nw-ket">${ket.join(' · ')}</div>` : ''}` +
            `${tahan ? `<div class="nw-tahan">${esc(tahan)}</div>` : ''}</td><td class="code" title="${esc(u.key)}">${esc(shortMak(u.key))}${u.dana ? `<div class="nw-ket">${esc(u.dana)}</div>` : ''}</td><td>${rpTxt(u.pagu)}</td>` +
            (n.tutup ? '' : `<td><button type="button" class="srx-act${buka ? '' : ' is-rec'}" data-sync="nw-open" data-id="${esc(u.id)}" aria-expanded="${buka}"${tahan || sync.nwBusy ? ' disabled' : ''}>${buka ? 'Tutup' : n.titip ? 'Isi' : 'Isi &amp; simpan'}</button></td>`) + '</tr>';
        if (buka && !n.tutup) {
            h += `<tr class="nw-isi"><td colspan="4"><div data-nw-form="1">` + (!f ? (sync.nwMsg ? '' : '<p class="sy-status">Menyiapkan isian…</p>')
                : (sync.nwYakin ? nwYakinHtml(u, f, n.acuan) : nwFormHtml(u, f, n.acuan))) +
                (sync.nwMsg ? `<p class="sy-msg${sync.nwBad ? ' bad' : ''}" role="status">${esc(sync.nwMsg)}</p>` : '') +
                (f ? `<div class="sy-foot nw-kaki">${nwKakiForm(u)}</div>` : '') + '</div></td></tr>';
        }
        return h;
    }

    function nwHtml() {
        const prob = nwTahunSalah();
        if (prob) return `<p class="sy-status">${esc(prob)}</p>`;
        if (state.rupLoading) return '<p class="sy-status">Tunggu daftar paket selesai dimuat.</p>';
        if (sync.nwLoading) return `<p class="sy-status">${esc(sync.nwProgress || 'Menyusun usulan…')}</p>`;
        if (sync.nwErr) return `<p class="sy-status bad">${esc(sync.nwErr)}</p><div class="sy-foot"><button type="button" class="srx-btn" data-sync="nw-reload">Coba lagi</button></div>`;
        const n = sync.nw;
        if (!n || !n.hasil) return '';
        const H = n.hasil;
        if (state.lainGagal) return `<p class="sy-block">Daftar publik paket satker, termasuk milik PPK lain, gagal dibaca (${esc(state.lainGagal)}). Usulan ditahan supaya paket yang sudah ada tidak diusulkan lagi.</p>` +
            '<div class="sy-foot"><button type="button" class="srx-btn" data-sync="nw-reload">Baca ulang</button></div>';
        if (n.acuan && !n.acuan.komponen.length) return `<p class="sy-block">Belum ada komponen PKKR TA ${n.tahun} ${n.titip ? 'untuk satker ini' : 'yang didelegasikan ke akun ini'}, jadi SiRUP belum bisa menerima paket baru. ` +
            `${n.titip ? 'Lengkapi dulu PKKR-nya lewat tab PKKR, lalu delegasikan komponennya ke PPK di SiRUP.' : 'KPA perlu melengkapi PKKR tahun itu dan mendelegasikan komponennya ke PPK ini dulu.'}</p>` +
            '<div class="sy-foot"><button type="button" class="srx-btn" data-sync="nw-reload">Baca ulang</button></div>';
        if (n.titip && sync.nwInduk) return indukHtml();
        const lain = state.idLain.size;
        const hitung = [`${state.rup.length} terumumkan${lain ? ` (${lain} ${ketLain().hitung})` : ''}`, state.belum.length ? `${state.belum.length} Final Draft` : '', n.draf.length ? `${n.draf.length} Draft atau sedang direvisi` : ''].filter(Boolean).join(', ');
        let h = sync.nwJadi.length ? `<p class="sy-ok">${sync.nwJadi.length} paket baru tersimpan sebagai Draft: ${sync.nwJadi.map(x => `${esc(x.nama)} (${esc(x.id)})`).join('; ')}.</p>` : '';
        if (sync.nwIndukJadi) h += `<p class="sy-ok" role="status">${esc(sync.nwIndukJadi)}</p>`;
        h += `<p>Belanja pengadaan di file RKA TA ${n.tahun} yang belum punya paket di SiRUP. Paket yang sudah ada dihitung semua: ${hitung}.</p>`;
        if (n.tutup) h += `<p class="sy-block">${esc(n.tutup)}</p>`;
        if (n.titip) h += '<p class="sy-block">Akun ini KPA, dan SiRUP tidak membuka "Buat Paket" untuk KPA. Isi dulu usulannya, lalu pilih: simpan sendiri lewat revisi satu ke banyak dari satu paket terumumkan, atau unduh berkasnya untuk disimpan PPK sebagai paket baru.</p>';
        if (sync.nwBerkas) h += `<p class="${sync.nwBerkas.bad ? 'sy-warn' : 'sy-ok'}" role="status">${esc(sync.nwBerkas.msg)}</p>`;
        if (H.gagal.length) h += `<p class="sy-warn">Rincian paket ${esc(H.gagal.slice(0, 5).join(', '))} gagal dibaca, jadi usulan di bawah bisa ganda dengan paket itu.</p>`;
        const gelap = Array.from(new Set(H.usulan.map(u => u.key.split('.').slice(0, 5).join('.')))).filter(k => H.takTerlihat.has(k));
        if (gelap.length) h += `<p class="sy-warn">SiRUP mencatat paket yang tidak terlihat akun ini, mungkin Draft PPK lain: ${gelap.map(k => `${rpTxt(H.takTerlihat.get(k))} yang tidak terlihat di komponen ${esc(k)}`).join('; ')}. Tanyakan dulu ke PPK lain sebelum menyimpan usulan di komponen itu, supaya paketnya tidak ganda.</p>`;
        if (!H.usulan.length) h += '<p class="sy-ok">Tidak ada akun pengadaan yang jelas belum punya paket.</p>';
        else {
            h += `<p><b>${H.usulan.length} usulan paket baru, ${rpTxt(H.total)}</b></p><div class="sy-scroll nw-scroll"><table class="sy-table nw-table"><thead><tr><th scope="col">Nama paket</th><th scope="col">MAK</th><th scope="col">Pagu</th>` +
                (n.tutup ? '' : '<th scope="col"></th>') + `</tr></thead><tbody>${H.usulan.map(u => nwBarisHtml(u, n)).join('')}</tbody></table></div>`;
        }
        if (H.luar.length) {
            h += `<details class="sy-info nw-luar"><summary>${H.luar.length} usulan lain, ${rpTxt(H.luar.reduce((t, u) => t + u.pagu, 0))}, ada di komponen yang belum didelegasikan ke akun ini</summary><ul>` +
                H.luar.map(u => `<li><span class="code" title="${esc(u.key)}">${esc(shortMak(u.key))}</span> ${esc(clip(u.nama, 80))}, ${rpTxt(u.pagu)}</li>`).join('') + '</ul></details>';
        }
        if (H.cek.length) {
            h += `<details class="sy-info nw-cek"${sync.nwCek ? ' open' : ''}><summary>${H.cek.length} akun perlu dicek dulu, ${rpTxt(H.totalCek)} (tidak diusulkan)</summary><ul>` +
                H.cek.map(c => `<li><span class="code" title="${esc(c.key)}">${esc(shortMak(c.key))}</span> ${esc(bersihNama(c.akun.uraian))}, ${rpTxt(c.pagu)}: ${esc(c.sebab)}` +
                    (c.items.length ? `<div class="nw-ket">${c.items.slice(0, 4).map(r => esc(clip(bersihNama(r.uraian), 60)) + ' ' + rpTxt(r.pagu)).join(' · ')}${c.items.length > 4 ? ` · dan ${c.items.length - 4} item lain` : ''}</div>` : '') + '</li>').join('') + '</ul></details>';
        }
        const siap = n.titip ? nwSiapTitip().length : 0;
        return h + '<div class="sy-foot">' + (n.titip ? `<button type="button" class="srx-btn primary" data-sync="nw-induk"${siap ? '' : ' disabled'}>Simpan ${siap || ''} usulan lewat revisi satu ke banyak…</button>` +
                `<button type="button" class="srx-btn" data-sync="nw-berkas"${siap ? '' : ' disabled'}>Unduh ${siap || ''} usulan untuk PPK</button>` : '') +
            (!n.tutup && !n.titip ? `<button type="button" class="srx-btn" data-sync="nw-buka-berkas"${sync.nwBusy ? ' disabled' : ''}>Buka berkas dari KPA…</button>` : '') +
            `<button type="button" class="srx-btn" data-sync="nw-xlsx"${H.usulan.length || H.cek.length ? '' : ' disabled'}>Unduh daftar (.xlsx)</button>` +
            `<button type="button" class="srx-btn" data-sync="nw-reload"${sync.nwBusy ? ' disabled' : ''}>Baca ulang</button></div>`;
    }

    // Isian formulir → objek isian. Kolom yang menampilkan/menyembunyikan kolom lain digambar ulang.
    function onSyncInput(e) {
        const el = e.target, k = el.dataset ? el.dataset.nw : '';
        if (el.dataset && el.dataset.induk) { onIndukInput(el); return; }
        const f = k && sync.nwIsi.get(sync.nwBuka);
        if (!f || sync.nwBusy) return;
        const v = el.type === 'checkbox' ? el.checked : el.value;
        let ulang = false;
        if (k === 'jenis') f.jenisPengadaan[0].jenisPengadaan = v;
        else if (k === 'metode') { ulang = f.pengadaanDikecualikan !== (v === 'x'); f.pengadaanDikecualikan = v === 'x'; f.rencanaMetodePemilihan = v === 'x' ? '' : v; }
        else if (k === 'asalDana') f.sumberDana[0].asalDana = v;
        else if (k === 'komponen') f.sumberDana[0].komponen = v;
        else if (k === 'detailLokasi') f.lokasiPekerjaan[0].detailLokasi = v;
        else if (/^jadwal/.test(k)) { const [a, b] = k.split('.'); f[a][b] = v; sync.nwJadwal[a][b] = v; }
        else { f[k] = v; ulang = k === 'usahaKecilKoperasi'; }
        const u = sync.nw.hasil.usulan.find(x => x.id === sync.nwBuka);
        if (ulang) {
            renderSync();
            const n = $(`#srx-sync [data-nw="${k}"]`);
            if (n) n.focus({ preventScroll: true });
        } else {
            const kaki = $('#srx-sync .nw-kaki');
            if (kaki && u) kaki.innerHTML = nwKakiForm(u);
        }
    }

    async function onNwClick(what, b, e) {
        if (what === 'nw-reload') { if (sync.nwErr) loadNw(true); else nwBacaUlang(); return; }
        if (what === 'nw-xlsx') { exportBaru(b); return; }
        if (what === 'nw-berkas') { unduhTitipan(); return; }
        if (what === 'nw-buka-berkas') { pilihTitipan(); return; }
        if (/^nw-induk/.test(what)) { onIndukClick(what, e); return; }
        if (what === 'nw-open') { nwBukaIsian(b.dataset.id); return; }
        if (what === 'nw-cara') { sync.nwCara.set(b.dataset.key, b.dataset.cara); nwHitung(); renderSync(); return; }
        if (what === 'nw-back') { sync.nwYakin = false; sync.nwMsg = ''; renderSync(); return; }
        const u = sync.nw && sync.nw.hasil.usulan.find(x => x.id === sync.nwBuka);
        const f = u && sync.nwIsi.get(u.id);
        if (!f || sync.nw.titip) return;
        if (what === 'nw-apply') { if (!kurangnya(f).length && !halangan(u, f)) { sync.nwYakin = true; sync.nwMsg = ''; renderSync(); } return; }
        if (what !== 'nw-save' || sync.nwBusy || sync.nwKunci.has(u.id)) return;
        if (!nwSegar() || sync.nw.rup !== state.rup || sync.nw.belum !== state.belum) { sync.nwMsg = 'Daftar paket sudah berubah. Tekan "Baca ulang".'; sync.nwBad = true; renderSync(); return; }
        sync.nwBusy = true; sync.nwMsg = 'Memeriksa daftar paket terbaru, lalu menyimpan…'; sync.nwBad = false;
        renderSync();
        const nw = sync.nw;
        try {
            const r = await buatPaket(u, f, e);
            sync.nwJadi.push({ id: r.id, nama: f.namaPaket });
            sync.nwIsi.delete(u.id); sync.nwBuka = ''; sync.nwYakin = false; sync.nwMsg = '';
            toast(r.msg);
            // Dibaca balik dari SiRUP; bila gagal, isian yang baru dikirim dipakai supaya tidak diusulkan lagi.
            let p = null;
            try { p = await bacaPaket({ jenis: 'PENYEDIA', tahun: nw.tahun, kegiatan: '', tipe: '', waktu: '' }, r.id); } catch (x) { /* pakai isian */ }
            nw.draf.push(p || Object.assign(susunPaket({ id: r.id, nama: f.namaPaket }, 'PENYEDIA',
                { nama: f.namaPaket, uraian: f.uraianPekerjaan, totalPagu: u.pagu, anggaran: [{ mak: u.key, pagu: u.pagu }] }, nw.tahun), { belum: true, draf: true }));
            if (sync.nw === nw) nwHitung();
        } catch (err) {
            if (!err.pasti) sync.nwKunci.add(u.id);
            sync.nwMsg = err.message; sync.nwBad = true; sync.nwYakin = false;
            toast(err.message, true);
        }
        sync.nwBusy = false;
        renderSync();
    }

    // Daftar usulan untuk diserahkan ke PPK atau diperiksa di luar SiRUP.
    async function exportBaru(btn) {
        const n = sync.nw;
        if (!n || !n.hasil) return;
        btn.disabled = true;
        try {
            const wb = new ExcelJS.Workbook();
            wb.creator = APP_TITLE + ' v' + APP_VERSION;
            lembarBaru(wb, n.hasil);
            await unduhBuku(wb, `Paket_Baru_${ctx.satkerKode}_TA${ctx.tahun}`);
        } catch (e) {
            console.error(e);
            toast('Gagal menyusun file: ' + e.message, true);
        } finally { btn.disabled = false; }
    }

    function lembarBaru(wb, H) {
        const buat = (nama, judul, kolom, baris, uang) => {
            const ws = wb.addWorksheet(nama, { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
            ws.getCell('A1').value = `${judul}: ${ctx.satkerKode} ${ctx.satkerName}, TA ${ctx.tahun}`;
            ws.getCell('A1').font = { bold: true, size: 13 };
            ws.getCell('A2').value = `RKA: ${state.file ? state.file.name : '-'} · Paket SiRUP per ${new Date().toLocaleString('id-ID')} · Usulan hasil tool, periksa sebelum dibuat di SiRUP.`;
            kolom.forEach(([h, w], i) => {
                const c = ws.getRow(4).getCell(i + 1);
                c.value = h; c.font = { bold: true, color: { argb: 'FFFFFFFF' } };
                c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F497D' } }; c.alignment = { wrapText: true, vertical: 'middle' };
                ws.getColumn(i + 1).width = w;
            });
            baris.forEach((v, i) => { const r = ws.getRow(5 + i); r.values = v; r.alignment = { vertical: 'top', wrapText: true }; r.getCell(uang).numFmt = '#,##0'; });
            const akhir = 4 + baris.length;
            if (baris.length) {
                const r = ws.getRow(akhir + 1);
                r.getCell(2).value = 'Jumlah'; r.getCell(uang).value = { formula: `SUM(${r.getCell(uang)._column.letter}5:${r.getCell(uang)._column.letter}${akhir})`, result: baris.reduce((t, v) => t + v[uang - 1], 0) };
                r.getCell(uang).numFmt = '#,##0'; r.font = { bold: true };
                ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: akhir, column: kolom.length } };
            }
        };
        buat('Paket baru', 'Usulan paket baru', [['No', 5], ['Nama paket', 46], ['MAK', 32], ['Sumber dana', 9], ['Pagu', 16], ['Volume', 14], ['Uraian', 60], ['Jenis (usulan)', 14], ['Metode (usulan)', 18], ['Catatan', 40]],
            H.usulan.map((u, i) => { const f = sync.nwIsi.get(u.id); return [i + 1, f ? f.namaPaket : u.nama, u.key, u.dana, u.pagu, f ? f.volumePekerjaan : u.volume, f ? f.uraianPekerjaan : u.uraian, jenisUsulan(u) || 'ditentukan PPK', metodeUsulan(u) || 'ditentukan PPK',
                u.tunda.length ? `Setelah revisi paket ${u.tunda.join(', ')}` : u.sisaAkun ? 'Sisa akun yang belum berpaket' : '']; }), 5);
        buat('Perlu dicek', 'Belum bisa diusulkan', [['No', 5], ['Akun', 40], ['MAK', 32], ['Pagu', 18], ['Item', 60], ['Yang perlu dicek', 60]],
            H.cek.map((c, i) => [i + 1, bersihNama(c.akun.uraian), c.key, Math.round(c.pagu), c.items.map(r => `${bersihNama(r.uraian)} (${rpTxt(r.pagu)})`).join('\n'), c.sebab]), 4);
    }
