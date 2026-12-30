
    // ─── Tab "Paket baru": usulan dari RKA ───────────────────────────────────
    // Semua peran bisa melihat dan mengunduh usulannya. Lokasi, jadwal, dan dana diisi sekali untuk semua
    // paket; tiap paket tinggal ditandai jenis dan metodenya. PPK menyimpannya sebagai Draft, satu atau sekaligus;
    // KPA menyimpannya lewat revisi satu ke banyak atau menitipkan berkasnya ke PPK.
    Object.assign(sync, {
        nw: null, nwLoading: false, nwErr: '', nwProgress: '', nwBusy: false, nwBuka: '', nwYakin: false, nwMsg: '', nwBad: false,
        nwCara: new Map(), nwBerkas: null, nwIsi: new Map(), nwKunci: new Set(), nwJadi: [], nwSama: isianBersama(0), nwPilih: new Set(), nwKhusus: false, nwSamaBuka: true, nwSemua: null, nwMassal: { jenis: '', metode: '' }, nwCari: '', nwInduk: null, nwIndukJadi: ''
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
        if (n.acuan) n.hasil.usulan.forEach(u => {
            if (!sync.nwIsi.has(u.id)) sync.nwIsi.set(u.id, isianBaru(u, n.acuan));
            ikutBersama(u, sync.nwIsi.get(u.id), n.acuan, sync.nwSama);
        });
        sync.nwPilih.forEach(id => { if (!n.hasil.usulan.some(u => u.id === id)) sync.nwPilih.delete(id); });
        if (sync.nwBuka && !n.hasil.usulan.some(u => u.id === sync.nwBuka)) { sync.nwBuka = ''; sync.nwYakin = false; }
    }

    async function loadNw(force) {
        if (nwTahunSalah() || state.rupLoading) { sync.nwErr = ''; renderSync(); return; }
        if (sync.nwLoading) return;
        if (!force && nwSegar()) { if (sync.nw.rup !== state.rup || sync.nw.belum !== state.belum) nwHitung(); nwSamaMulai(); renderSync(); return; }
        if (sync.nw && sync.nw.rka !== state.rka) { sync.nwIsi.clear(); sync.nwPilih.clear(); sync.nwCara.clear(); sync.nwBuka = ''; sync.nwBerkas = null; sync.nwInduk = null; sync.nwIndukJadi = ''; }
        const lain = state.lain, rka = state.rka, tahun = ctx.tahun;
        sync.nwLoading = true; sync.nwSemua = null; sync.nwErr = ''; sync.nwMsg = ''; sync.nwBad = false; sync.nwYakin = false;
        sync.nwProgress = lain.length ? `Membaca ${lain.length} paket Draft supaya tidak diusulkan lagi…` : 'Menyusun usulan…';
        renderSync();
        try {
            const [draf, { tutup, titip }] = await Promise.all([muatDraf(), aksesBuat(tahun)]);
            const nw = { tahun, rka, lain, draf, tutup, titip, acuan: null, hasil: null };
            if (!tutup) {
                if (sync.nwSama.tahun !== tahun) sync.nwSama = isianBersama(tahun);
                [nw.acuan] = await Promise.all([muatAcuan(tahun), muatProvinsi(), isiContoh(sync.nwSama, draf)]);
                await muatKabupaten(sync.nwSama.lok.provinsi.id);
            }
            if (rka === state.rka && tahun === ctx.tahun && lain === state.lain) { sync.nw = nw; nwHitung(); nwSamaMulai(); }
        } catch (e) { sync.nwErr = e.message; }
        sync.nwLoading = false; sync.nwProgress = '';
        // File, tahun, atau daftar paket berganti selagi dibaca: ulangi dengan yang baru.
        if (!sync.nwErr && !nwSegar() && sync.open && sync.tab === 'nw') { loadNw(true); return; }
        renderSync();
    }

    // Daftar paket di SiRUP dibaca ulang dari awal; setelah itu kunci paket yang hasilnya tidak pasti dibuka.
    function nwBacaUlang() {
        sync.nw = null; acuanCache = null; sync.nwKunci.clear(); sync.nwInduk = null; sync.nwSemua = null; sync.nwIndukJadi = ''; sync.nwBuka = ''; sync.nwYakin = false; sync.nwMsg = '';
        renderSync();
        loadRupFor(ctx.tahun);
    }

    // Isian awal lokasi dari paket satker yang sudah ada. Bukan syarat: gagal atau tidak ada = diisi sendiri.
    async function isiContoh(s, draf) {
        if (s.lok.provinsi.id || s.dari) return;
        let c = null;
        try { c = await cariContoh(draf); } catch (e) { return; }
        if (!c || s.lok.provinsi.id) return;
        const l = c.lokasi;
        if (l) s.lok = { provinsi: { id: String(l.idProvinsi), name: String(l.provinsi || '') }, kabupaten: { id: String(l.idKabupaten), name: String(l.kabupaten || '') }, detailLokasi: potong(l.detilLokasi, MAKS_TEKS) };
        if (!s.alasanBlu) s.alasanBlu = potong(c.alasanBlu, MAKS_TEKS);
        s.dari = l ? ` Lokasi diisi dari paket yang sudah ada (dipakai ${c.sama} dari ${c.dari} paket yang diperiksa); ubah bila berbeda.` : ' Lokasi paket yang sudah ada berbeda-beda, jadi pilih yang paling umum di sini.';
    }

    function nwBukaIsian(id, yakin) {
        const n = sync.nw, u = n && n.hasil.usulan.find(x => x.id === id);
        if (!u || n.tutup) return;
        sync.nwYakin = false; sync.nwMsg = ''; sync.nwBad = false;
        if (sync.nwBuka === id && !yakin) { sync.nwBuka = ''; renderSync(); return; }
        const f = sync.nwIsi.get(id);
        sync.nwBuka = id;
        sync.nwYakin = !!yakin && !n.titip && !kurangnya(f).length && !halangan(u, f);
        muatKabupaten(f._lok.provinsi.id).then(() => nwIsiKabupaten(f._lok.provinsi.id));
        renderSync();
        const el = $(`#srx-sync [data-nw-form]`);
        if (el) { el.scrollIntoView({ block: 'nearest' }); const q = el.querySelector(sync.nwYakin ? '[data-sync="nw-save"]' : 'input,textarea,select'); if (q) q.focus({ preventScroll: true }); }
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

    const nwJadwalHtml = (k, n, v, attr) => `<div class="nw-f"><span>${n}</span><div class="nw-bln">` +
        ['awal', 'akhir'].map(b => `<select ${attr}="${k}.${b}" aria-label="${n}: bulan ${b}">${nwBulan(v[b])}</select>`).join('<i>s.d.</i>') + '</div></div>';

    // Pilihan wilayah. Nilai yang sedang dipakai selalu ikut, juga selagi daftarnya belum terbaca.
    function opsiWilayah(list, v) {
        const isi = (list || []).slice();
        if (v.id && !isi.some(x => x.id === v.id)) isi.unshift(v);
        return `<option value="">${list ? 'pilih…' : 'membaca daftar…'}</option>` + isi.map(x => `<option value="${esc(x.id)}"${x.id === v.id ? ' selected' : ''}>${esc(x.name)}</option>`).join('');
    }
    const opsiKabupaten = (l) => (l.provinsi.id ? opsiWilayah(wilayah.kab.get(l.provinsi.id), l.kabupaten) : '<option value="">pilih provinsi dulu</option>');
    const nwLokasiHtml = (l, attr) => `<label class="nw-f"><span>Provinsi</span><select ${attr}="provinsi">${wilayah.prov || !wilayah.err ? opsiWilayah(wilayah.prov, l.provinsi) : `<option value="${esc(l.provinsi.id)}">${esc(l.provinsi.name || 'daftar gagal dibaca')}</option>`}</select></label>` +
        `<label class="nw-f"><span>Kabupaten/kota</span><select ${attr}="kabupaten" data-prov="${esc(l.provinsi.id)}">${opsiKabupaten(l)}</select></label>` +
        `<label class="nw-f"><span>Detail lokasi</span><input type="text" ${attr}="detailLokasi" value="${esc(l.detailLokasi)}" maxlength="${MAKS_TEKS}"></label>`;

    // Daftar kabupaten selesai dibaca: isi pilihannya saja, kolom lain (dan kursor) tidak disentuh.
    function nwIsiKabupaten(id) {
        const el = $('#srx-sync');
        if (!el || !sync.nw) return;
        el.querySelectorAll('select[data-prov]').forEach(x => {
            if (x.dataset.prov !== id) return;
            const f = x.dataset.nw ? sync.nwIsi.get(sync.nwBuka) : null;
            x.innerHTML = opsiKabupaten(x.dataset.nw ? f._lok : sync.nwSama.lok);
        });
        nwTambal();
    }

    // Komponen dengan beberapa catatan di PKKR yang tidak bisa dipastikan dari paket lain: ditanya sekali per kode.
    function komponenGanda(n) {
        const m = new Map();
        n.hasil.usulan.forEach(u => {
            const k = kode5(u.key), r = m.get(k) || Object.assign({ kode: k, n: 0 }, komponenBaru(n.acuan, u.key));
            r.n++; m.set(k, r);
        });
        return Array.from(m.values()).filter(r => r.opsi && r.opsi.length > 1 && !r.saran);
    }

    function nwSamaKurang(n) {
        const kurang = new Set();
        n.hasil.usulan.forEach(u => {
            const buntu = !!komponenBaru(n.acuan, u.key).err;            // komponennya belum ada di PKKR: bukan soal isian
            pisahKurang(sync.nwIsi.get(u.id)).bersama.forEach(x => { if (!buntu || x !== 'komponen PKKR') kurang.add(x); });
        });
        return Array.from(kurang);
    }
    const nwRentang = (j) => (!j.awal || !j.akhir ? '' : j.awal === j.akhir ? namaBulan(j.awal) : `${namaBulan(j.awal)} s.d. ${namaBulan(j.akhir)}`);

    function danaSingkat(n, id) {
        const nama = (n.acuan.dana.find(x => x.id === id) || {}).name || '';
        return (/\(([^()]+)\)\s*$/.exec(nama) || [])[1] || nama;
    }
    function nwRingkas(n) {
        const s = sync.nwSama;
        return [s.lok.kabupaten.id ? [s.lok.detailLokasi.trim(), s.lok.kabupaten.name].filter(Boolean).join(', ') : ''].concat(
            [['Pemilihan', s.jadwalPemilihan], ['Kontrak', s.jadwalKontrak], ['Pemanfaatan', s.jadwalPemanfaatan]].map(([k, j]) => (nwRentang(j) ? `${k} ${nwRentang(j)}` : '')), danaSingkat(n, s.asalDana)).filter(Boolean).join(' · ');
    }

    // Keterangan di kepala blok. Waktu dikecilkan, isinya diringkas supaya tetap bisa diperiksa sekilas.
    function nwSamaStat(n) {
        const kurang = nwSamaKurang(n);
        const stat = kurang.length ? `<span class="nw-kurang bad">Belum diisi: ${esc(kurang.join(', '))}</span>` : '<span class="nw-siap">✓ Lengkap</span>';
        if (sync.nwSamaBuka) return stat;
        const isi = nwRingkas(n);
        return stat + (isi ? ` <span class="nw-ringkas" title="${esc(isi)}">${esc(isi)}</span>` : '');
    }

    function nwSamaHtml(n) {
        const s = sync.nwSama, H = n.hasil, tanpaDana = H.usulan.filter(u => !sync.nwIsi.get(u.id)._danaRka).length, buka = sync.nwSamaBuka;
        return `<section class="nw-sama${buka ? ' is-buka' : ''}" aria-label="Isian untuk semua paket"><div class="nw-sama-k"><button type="button" class="nw-lipat" data-sync="nw-lipat" aria-expanded="${buka}" aria-controls="srx-nw-sama">Isian untuk semua paket</button>` +
            `<div data-nw-samastat="1" role="status">${nwSamaStat(n)}</div><button type="button" class="srx-link nw-lipat2" data-sync="nw-lipat" tabindex="-1" aria-hidden="true">${buka ? 'Kecilkan' : 'Buka'}</button></div>` +
            `<fieldset id="srx-nw-sama"${buka ? '' : ' hidden'}${sync.nwBusy ? ' disabled' : ''}><p class="nw-ket">Diisi sekali, dipakai semua paket di bawah.${esc(s.dari)} Paket yang lokasi atau jadwalnya lain diubah lewat Rincian.</p>` +
            `<div class="nw-grid">${nwLokasiHtml(s.lok, 'data-sama')}${JADWAL.map(([k, nm]) => nwJadwalHtml(k, nm, s[k], 'data-sama')).join('')}` +
            (tanpaDana ? `<label class="nw-f"><span>Asal dana (${tanpaDana} paket tanpa kode dana di file)</span><select data-sama="asalDana">${nwOpsi(n.acuan.dana, s.asalDana)}</select></label>` : '') +
            (n.acuan.blu ? `<label class="nw-f${tanpaDana ? ' dua' : ' lebar'}"><span>Alasan memakai aturan PBJP (BLU)</span><input type="text" data-sama="alasanBlu" value="${esc(s.alasanBlu)}" maxlength="${MAKS_TEKS}"></label>` : '') +
            komponenGanda(n).map(r => `<label class="nw-f lebar"><span>Komponen PKKR ${esc(r.kode)} (${r.opsi.length} catatan di SiRUP, dipakai ${r.n} usulan)</span><select data-sama="komponen" data-kode="${esc(r.kode)}">` +
                nwOpsi(r.opsi.map(x => ({ id: x.id, name: nwKomponen(x) })), s.komponen.get(r.kode) || '') + '</select></label>').join('') + '</div>' +
            (wilayah.err ? `<p class="sy-msg bad" role="status">Daftar wilayah gagal dibaca: ${esc(wilayah.err)} <button type="button" class="srx-link" data-sync="nw-wilayah">Coba lagi</button></p>` : '') + '</fieldset></section>';
    }

    // Hanya pengguna yang membuka/menutupnya selagi mengisi; panel yang baru dibuka tampil kecil bila sudah lengkap.
    function nwLipat() {
        sync.nwSamaBuka = !sync.nwSamaBuka;
        const el = $('#srx-sync .nw-sama'), b = $('#srx-sync [data-sync="nw-lipat"]'), isi = $('#srx-nw-sama');
        el.classList.toggle('is-buka', sync.nwSamaBuka);
        b.setAttribute('aria-expanded', String(sync.nwSamaBuka));
        isi.hidden = !sync.nwSamaBuka;
        el.querySelector('.nw-lipat2').textContent = sync.nwSamaBuka ? 'Kecilkan' : 'Buka';
        nwTambal();
    }
    const nwSamaMulai = () => { if (sync.nw && sync.nw.acuan) sync.nwSamaBuka = nwSamaKurang(sync.nw).length > 0; };

    const opsiMetode = (a) => a.metode.concat([{ id: 'x', name: 'Dikecualikan' }]);
    const metodeDipilih = (f) => (f.pengadaanDikecualikan ? 'x' : f.rencanaMetodePemilihan);
    function pilihMetode(f, v) { f.pengadaanDikecualikan = v === 'x'; f.rencanaMetodePemilihan = v === 'x' ? '' : v; }

    // Beberapa paket ditandai sekaligus.
    function nwMassalHtml(n) {
        const s = sync.nwMassal, bisa = n.hasil.usulan.filter(u => !nwTahan(u)), semua = bisa.length > 0 && bisa.every(u => sync.nwPilih.has(u.id));
        return `<div class="nw-massal"><label class="nw-c"><input type="checkbox" data-pilih="*"${semua ? ' checked' : ''}> Centang semua</label><span class="nw-ket">Tandai yang dicentang:</span>` +
            `<select data-massal="jenis" aria-label="Jenis untuk yang dicentang"><option value="">jenis tetap</option>${n.acuan.jenis.map(x => `<option value="${esc(x.id)}"${x.id === s.jenis ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` +
            `<select data-massal="metode" aria-label="Metode untuk yang dicentang"><option value="">metode tetap</option><option value="saran"${s.metode === 'saran' ? ' selected' : ''}>sesuai saran tool</option>${opsiMetode(n.acuan).map(x => `<option value="${esc(x.id)}"${x.id === s.metode ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` +
            `<button type="button" class="srx-btn" data-sync="nw-massal"${nwMassalSiap() ? '' : ' disabled'}>Tandai ${sync.nwPilih.size || ''} paket</button></div>`;
    }
    const nwMassalSiap = () => sync.nwPilih.size > 0 && !!(sync.nwMassal.jenis || sync.nwMassal.metode) && !sync.nwBusy;

    function nwTandaiMassal() {
        const n = sync.nw, s = sync.nwMassal;
        if (!nwMassalSiap()) return;
        let tanpaSaran = 0;
        n.hasil.usulan.filter(u => sync.nwPilih.has(u.id) && !nwTahan(u)).forEach(u => {
            const f = sync.nwIsi.get(u.id);
            if (s.jenis) f.jenisPengadaan[0].jenisPengadaan = s.jenis;
            if (s.metode === 'saran') { if (f._saran) pilihMetode(f, f._saran); else tanpaSaran++; } else if (s.metode) pilihMetode(f, s.metode);
        });
        toast(`${sync.nwPilih.size - tanpaSaran} paket ditandai.${tanpaSaran ? ` ${tanpaSaran} paket tidak punya saran metode; pilih sendiri.` : ''}`);
        sync.nwPilih.clear(); sync.nwMassal = { jenis: '', metode: '' };
        renderSync();
    }

    function nwFormHtml(u, f, a) {
        const t = (k, label, v, extra) => `<label class="nw-f${extra && extra.lebar ? ' lebar' : extra && extra.dua ? ' dua' : ''}"><span>${label}</span>` +
            (extra && extra.baris ? `<textarea data-nw="${k}" rows="${extra.baris}">${esc(v)}</textarea>` : `<input type="text" data-nw="${k}" value="${esc(v)}"${extra && extra.maks ? ` maxlength="${extra.maks}"` : ''}>`) + '</label>';
        const c = (k, label, v) => `<label class="nw-c"><input type="checkbox" data-nw="${k}"${v ? ' checked' : ''}> ${label}</label>`;
        const kom = komponenBaru(a, u.key).opsi || [], beda = f._ubah.size;
        return '<div class="nw-grid">' + t('namaPaket', 'Nama paket', f.namaPaket, { dua: true }) + t('volumePekerjaan', 'Volume', f.volumePekerjaan, { maks: MAKS_TEKS }) +
            t('uraianPekerjaan', 'Uraian pekerjaan', f.uraianPekerjaan, { lebar: true, baris: Math.min(6, Math.max(2, u.items.length + 1)) }) +
            t('spesifikasiPekerjaan', 'Spesifikasi', f.spesifikasiPekerjaan, { lebar: true, baris: 2 }) +
            '<div class="nw-cs lebar">' + c('produkDalamNegeri', 'Produk dalam negeri', f.produkDalamNegeri) + c('usahaKecilKoperasi', 'Usaha kecil/koperasi', f.usahaKecilKoperasi) +
            c('isPraDipa', 'Pra-DIPA', f.isPraDipa) + '</div>' +
            (f.usahaKecilKoperasi ? '' : t('alasanUsahaKecil', 'Alasan bukan usaha kecil/koperasi', f.alasanUsahaKecil, { lebar: true, maks: MAKS_TEKS })) + '</div>' +
            `<details class="sy-info nw-khusus"${beda || sync.nwKhusus ? ' open' : ''}><summary>Lokasi, jadwal, dan dana khusus paket ini${beda ? ' (berbeda dari isian bersama)' : ''}</summary><div class="nw-grid">` +
            nwLokasiHtml(f._lok, 'data-nw') + JADWAL.map(([k, nm]) => nwJadwalHtml(k, nm, f[k], 'data-nw')).join('') +
            `<label class="nw-f"><span>Asal dana (APBN)</span><select data-nw="asalDana">${nwOpsi(a.dana, f.sumberDana[0].asalDana)}</select></label>` +
            (a.blu && !f.pengadaanDikecualikan ? t('alasanMenggunakanAturanPbjp', 'Alasan memakai aturan PBJP (BLU)', f.alasanMenggunakanAturanPbjp, { dua: true, maks: MAKS_TEKS }) : '') +
            (kom.length > 1 ? `<label class="nw-f lebar"><span>Komponen PKKR (kode ini punya ${kom.length} catatan di SiRUP)</span><select data-nw="komponen">` +
                nwOpsi(kom.map(x => ({ id: x.id, name: nwKomponen(x) })), f.sumberDana[0].komponen) + '</select></label>' : '') + '</div>' +
            (beda ? '<p class="nw-ket"><button type="button" class="srx-link" data-sync="nw-ikut">Pakai lagi isian bersama</button></p>' : '') + '</details>' +
            `<p class="sy-note">${f._berkas ? 'Isian ini dari berkas KPA; pagu dan MAK-nya dari file RKA. ' : ''}Aspek pengadaan berkelanjutan tidak dicentang; ubah di SiRUP bila perlu.</p>`;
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

    const nwTahan = (u) => (u.tunda.length ? `Kerjakan dulu revisi paket ${u.tunda.slice(0, 3).join(', ')} di akun ini; sebelum itu akunnya lewat pagu.`
        : sync.nwKunci.has(u.id) ? 'Hasil penyimpanan terakhir tidak pasti. Tekan "Baca ulang" sebelum mencoba lagi.' : '');

    // Keadaan satu usulan: apa yang masih harus dipilih, atau siap.
    function nwStatus(u, n) {
        const f = sync.nwIsi.get(u.id), tahan = nwTahan(u);
        if (tahan) return `<span class="nw-tahan">${esc(tahan)}</span>`;
        if (!f) return '';
        const h = halangan(u, f);
        if (h) return `<span class="nw-tahan" title="${esc(h)}">${esc(komponenBaru(n.acuan, u.key).err ? 'Komponennya belum bisa dipakai di PKKR' : h)}</span>`;
        const { paket, bersama } = pisahKurang(f);
        if (paket.length) return `<span class="nw-kurang">Pilih ${esc(paket.join(', ').replace('jenis pengadaan', 'jenis').replace('metode pemilihan', 'metode'))}</span>`;
        if (bersama.length) return `<span class="nw-kurang">${f._ubah.size ? 'Belum lengkap: ' + esc(bersama.join(', ')) : 'Menunggu isian untuk semua paket'}</span>`;
        return `<span class="nw-siap">✓ Siap${n.titip ? '' : ' disimpan'}</span>`;
    }
    const nwSaran = (u, n) => {
        const f = sync.nwIsi.get(u.id);
        if (!f || !f._saran || metodeDipilih(f) || nwTahan(u)) return '';
        return `<button type="button" class="srx-link" data-sync="nw-saran" data-id="${esc(u.id)}">saran: ${esc((opsiMetode(n.acuan).find(x => x.id === f._saran) || {}).name || '')}</button>`;
    };
    function nwAksi(u, n) {
        const buka = sync.nwBuka === u.id, tahan = nwTahan(u), f = sync.nwIsi.get(u.id);
        const siap = !n.titip && !tahan && !buka && f && !kurangnya(f).length && !halangan(u, f);
        return (siap ? `<button type="button" class="srx-act is-rec" data-sync="nw-simpan" data-id="${esc(u.id)}"${sync.nwBusy ? ' disabled' : ''}>Simpan…</button>` : '') +
            `<button type="button" class="srx-act" data-sync="nw-open" data-id="${esc(u.id)}" aria-expanded="${buka}"${tahan || sync.nwBusy ? ' disabled' : ''}>${buka ? 'Tutup' : 'Rincian'}</button>`;
    }

    function nwBarisHtml(u, n) {
        const buka = sync.nwBuka === u.id, f = sync.nwIsi.get(u.id), tahan = nwTahan(u), mati = tahan || sync.nwBusy ? ' disabled' : '';
        const ket = [u.items.length > 1 ? `${u.items.length} item` : '', u.sisaAkun ? 'sisa akun yang belum berpaket' : ''].filter(Boolean).map(esc);
        if (u.cara === 'item' ? n.hasil.usulan.filter(x => x.key === u.key && x.akun === u.akun).length > 1 : u.bisaPecah) {
            ket.push(`<button type="button" class="srx-link" data-sync="nw-cara" data-key="${esc(u.key)}" data-cara="${u.cara === 'item' ? 'akun' : 'item'}">${u.cara === 'item' ? 'gabung satu akun' : 'jadikan per item'}</button>`);
        }
        if (f && f._berkas) ket.push('diisi dari berkas KPA');
        if (f && f._ubah.size && !f._berkas) ket.push('lokasi, jadwal, atau dananya khusus');
        const nama = `<b>${esc(f ? f.namaPaket : u.nama)}</b>`, tag = (k, list, v) => `<select data-tag="${k}" data-id="${esc(u.id)}" aria-label="${k === 'jenis' ? 'Jenis pengadaan' : 'Metode pemilihan'}: ${esc(clip(u.nama, 60))}"${mati}>${nwOpsi(list, v)}</select>`;
        let h = `<tr class="nw-r${buka ? ' is-on' : ''}" data-nwkey="${esc(u.key)}" data-id="${esc(u.id)}"><td class="nm" title="${esc(u.uraian)}">` +
            (f ? `<label class="nw-nama"><input type="checkbox" data-pilih="${esc(u.id)}"${sync.nwPilih.has(u.id) ? ' checked' : ''}${mati}>${nama}</label>` : nama) + (ket.length ? `<div class="nw-ket">${ket.join(' · ')}</div>` : '') +
            `<div class="nw-stat" data-nw-status="${esc(u.id)}">${nwStatus(u, n)}</div></td><td class="code" title="${esc(u.key)}">${esc(shortMak(u.key))}${u.dana ? `<div class="nw-ket">${esc(u.dana)}</div>` : ''}</td><td>${rpTxt(u.pagu)}</td>` +
            (n.tutup ? '' : `<td>${tag('jenis', n.acuan.jenis, f.jenisPengadaan[0].jenisPengadaan)}</td><td>${tag('metode', opsiMetode(n.acuan), metodeDipilih(f))}<div data-nw-saran="${esc(u.id)}">${nwSaran(u, n)}</div></td><td class="nw-aksi" data-nw-aksi="${esc(u.id)}">${nwAksi(u, n)}</td>`) + '</tr>';
        if (buka && !n.tutup) {
            h += '<tr class="nw-isi"><td colspan="6"><div data-nw-form="1">' + (sync.nwYakin ? nwYakinHtml(u, f, n.acuan) : nwFormHtml(u, f, n.acuan)) +
                (sync.nwMsg ? `<p class="sy-msg${sync.nwBad ? ' bad' : ''}" role="status">${esc(sync.nwMsg)}</p>` : '') +
                `<div class="sy-foot nw-kaki">${nwKakiForm(u)}</div></div></td></tr>`;
        }
        return h;
    }

    // Satu ke banyak merevisi paket yang sudah ada: tanpa paket terumumkan, KPA hanya bisa menitipkannya ke PPK.
    function tanpaInduk(n) { const c = n.titip ? calonInduk(n.hasil.usulan) : null; return !!c && !c.sama.length && !c.lain.length; }

    // Tombol simpan, ada di atas daftar dan di kakinya.
    function nwTombolUtama(n) {
        if (n.tutup) return '';
        if (n.titip) { const k = nwSiapTitip().length; return `<button type="button" class="srx-btn primary" data-sync="nw-induk"${k && !tanpaInduk(n) ? '' : ' disabled'}>Simpan ${k || ''} usulan lewat revisi satu ke banyak…</button>`; }
        const { dicentang, pakai } = siapDicentang();
        return `<button type="button" class="srx-btn primary" data-sync="nw-semua"${pakai.length && !sync.nwBusy ? '' : ' disabled'}>Simpan ${pakai.length ? pakai.length + ' ' : ''}paket ${dicentang.length ? 'yang dicentang' : 'siap'}…</button>`;
    }

    function nwKakiHtml(n) {
        const siap = n.titip ? nwSiapTitip().length : 0, H = n.hasil;
        return nwTombolUtama(n) + (n.titip ? `<button type="button" class="srx-btn" data-sync="nw-berkas"${siap ? '' : ' disabled'}>Unduh ${siap || ''} usulan untuk PPK</button>` : '') +
            (!n.tutup && !n.titip ? `<button type="button" class="srx-btn" data-sync="nw-buka-berkas"${sync.nwBusy ? ' disabled' : ''}>Buka berkas dari KPA…</button>` : '') +
            `<button type="button" class="srx-btn" data-sync="nw-xlsx"${H.usulan.length || H.cek.length ? '' : ' disabled'}>Unduh daftar (.xlsx)</button>` +
            `<button type="button" class="srx-btn" data-sync="nw-reload"${sync.nwBusy ? ' disabled' : ''}>Baca ulang</button>` +
            (tanpaInduk(n) ? `<p class="nw-kurang nw-tanpainduk">${state.rup.length ? 'Tidak ada paket terumumkan yang bisa jadi induk' : `Satker ini belum punya paket terumumkan TA ${n.tahun}`}, jadi revisi satu ke banyak belum bisa dipakai. ` +
                'Unduh usulannya untuk disimpan PPK sebagai paket baru.</p>' : '');
    }

    // Sesudah satu kolom berubah: perbarui keterangan dan tombol saja. Kolom isiannya tidak digambar
    // ulang, jadi kursor dan pilihan yang sedang dibuka tidak hilang.
    function nwTambal() {
        const el = $('#srx-sync'), n = sync.nw;
        if (!el || !n || !n.hasil || !n.acuan || sync.tab !== 'nw') return;
        const isi = (sel, h) => { const x = el.querySelector(sel); if (x && x.innerHTML !== h) x.innerHTML = h; };
        const u = new Map(n.hasil.usulan.map(x => [x.id, x]));
        [['nwStatus', nwStatus], ['nwSaran', nwSaran], ['nwAksi', nwAksi]].forEach(([k, buat]) => {
            el.querySelectorAll(`[data-${k.replace(/[A-Z]/g, x => '-' + x.toLowerCase())}]`).forEach(x => {
                const q = u.get(x.dataset[k]);
                if (!q) return;
                const h = buat(q, n);
                if (x.dataset.isi !== h) { x.innerHTML = h; x.dataset.isi = h; }
            });
        });
        isi('[data-nw-samastat]', nwSamaStat(n));
        isi('[data-nw-kaki]', nwKakiHtml(n));
        isi('[data-nw-atas]', nwTombolUtama(n));
        const b = el.querySelector('[data-sync="nw-massal"]'), q = u.get(sync.nwBuka);
        if (b) { b.disabled = !nwMassalSiap(); b.textContent = `Tandai ${sync.nwPilih.size || ''} paket`; }
        if (q) isi('.nw-kaki', nwKakiForm(q));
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
        if (!n.titip && sync.nwSemua) return semuaHtml(n);
        const lain = state.idLain.size;
        const hitung = [`${state.rup.length} terumumkan${lain ? ` (${lain} ${ketLain().hitung})` : ''}`, state.belum.length ? `${state.belum.length} Final Draft` : '', n.draf.length ? `${n.draf.length} Draft atau sedang direvisi` : ''].filter(Boolean).join(', ');
        const J = sync.nwJadi, tulis = (x) => `${esc(clip(x.nama, 80))} (${esc(x.id)})`;
        let h = !J.length ? '' : J.length <= 3 ? `<p class="sy-ok">${J.length} paket baru tersimpan sebagai Draft: ${J.map(tulis).join('; ')}. Periksa dan finalkan di SiRUP; setelah itu KPA yang mengumumkan.</p>`
            : `<div class="sy-ok">${J.length} paket baru tersimpan sebagai Draft. Periksa dan finalkan di SiRUP; setelah itu KPA yang mengumumkan.<details class="sy-info"><summary>Lihat daftarnya</summary><ul>${J.map(x => `<li>${tulis(x)}</li>`).join('')}</ul></details></div>`;
        if (sync.nwIndukJadi) h += `<p class="sy-ok" role="status">${esc(sync.nwIndukJadi)}</p>`;
        h += `<p>Belanja pengadaan di file RKA TA ${n.tahun} yang belum punya paket di SiRUP. Paket yang sudah ada dihitung semua: ${hitung}.</p>`;
        if (n.tutup) h += `<p class="sy-block">${esc(n.tutup)}</p>`;
        if (n.titip) h += '<p class="sy-block">Akun ini KPA, dan SiRUP tidak membuka "Buat Paket" untuk KPA. Tandai dulu paketnya, lalu pilih: simpan sendiri lewat revisi satu ke banyak dari satu paket terumumkan, atau unduh berkasnya untuk disimpan PPK sebagai paket baru.</p>';
        if (sync.nwBerkas) h += `<p class="${sync.nwBerkas.bad ? 'sy-warn' : 'sy-ok'}" role="status">${esc(sync.nwBerkas.msg)}</p>`;
        if (H.gagal.length) h += `<p class="sy-warn">Rincian paket ${esc(H.gagal.slice(0, 5).join(', '))} gagal dibaca, jadi usulan di bawah bisa ganda dengan paket itu.</p>`;
        const gelap = Array.from(new Set(H.usulan.map(u => u.key.split('.').slice(0, 5).join('.')))).filter(k => H.takTerlihat.has(k));
        if (gelap.length) {
            const rp = (k) => H.takTerlihat.get(k), kal = (k) => `${rpTxt(rp(k))} yang tidak terlihat di komponen ${esc(k)}`;
            gelap.sort((x, y) => rp(y) - rp(x));
            h += `<div class="sy-warn">SiRUP mencatat paket yang tidak terlihat akun ini, mungkin Draft PPK lain: ${gelap.slice(0, 3).map(kal).join('; ')}. Tanyakan dulu ke PPK lain sebelum menyimpan usulan di komponen itu, supaya paketnya tidak ganda.` +
                (gelap.length > 3 ? `<details class="sy-info"><summary>${gelap.length - 3} komponen lain</summary><ul>${gelap.slice(3).map(k => `<li>${kal(k)}</li>`).join('')}</ul></details>` : '') + '</div>';
        }
        if (!H.usulan.length) h += '<p class="sy-ok">Tidak ada akun pengadaan yang jelas belum punya paket.</p>';
        else {
            if (!n.tutup) {
                const buntu = H.usulan.map(u => [kode5(u.key), komponenBaru(n.acuan, u.key).err]).filter(x => x[1]), kode = Array.from(new Set(buntu.map(x => x[0])));
                if (buntu.length) h += `<p class="sy-warn">${buntu.length} usulan belum bisa disimpan karena komponennya tidak ada atau tidak bisa dipilih akun ini di PKKR: ${esc(kode.slice(0, 6).join(', '))}${kode.length > 6 ? `, dan ${kode.length - 6} lainnya` : ''}. Sinkronkan dulu lewat tab PKKR, atau periksa PPK yang tercatat di komponen itu.</p>`;
                h += nwSamaHtml(n);
            }
            h += `<div class="nw-atas"><b>${H.usulan.length} usulan paket baru, ${rpTxt(H.total)}</b><span data-nw-atas="1">${nwTombolUtama(n)}</span></div>${n.tutup ? '' : nwMassalHtml(n)}<div class="sy-scroll nw-scroll"><table class="sy-table nw-table"><thead><tr><th scope="col">Nama paket</th><th scope="col">MAK</th><th scope="col">Pagu</th>` +
                (n.tutup ? '' : '<th scope="col">Jenis</th><th scope="col">Metode</th><th scope="col"></th>') + `</tr></thead><tbody>${H.usulan.map(u => nwBarisHtml(u, n)).join('')}</tbody></table></div>`;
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
        return h + `<div class="sy-foot" data-nw-kaki="1">${nwKakiHtml(n)}</div>`;
    }

    // Satu kolom lokasi berubah. Hasil: lokasi baru; provinsi berganti = kabupatennya dipilih lagi.
    function ubahLokasi(l, k, el) {
        const nama = () => (el.value ? el.options[el.selectedIndex].text : '');
        const b = { provinsi: { ...l.provinsi }, kabupaten: { ...l.kabupaten }, detailLokasi: l.detailLokasi };
        if (k === 'detailLokasi') b.detailLokasi = el.value;
        else if (el.value !== l[k].id) { b[k] = { id: el.value, name: nama() }; if (k === 'provinsi') b.kabupaten = { id: '', name: '' }; }
        return b;
    }
    function nwGantiProvinsi(attr, l) {
        const x = $(`#srx-sync select[${attr}="kabupaten"]`);
        if (x) { x.dataset.prov = l.provinsi.id; x.innerHTML = opsiKabupaten(l); }
        muatKabupaten(l.provinsi.id).then(() => { if (wilayah.err) renderSync(); else nwIsiKabupaten(l.provinsi.id); });
        nwIsiKabupaten(l.provinsi.id);
    }
    const LOKASI = ['provinsi', 'kabupaten', 'detailLokasi'];

    function onSamaInput(el) {
        const s = sync.nwSama, k = el.dataset.sama, n = sync.nw;
        if (LOKASI.includes(k)) {
            const prov = s.lok.provinsi.id;
            s.lok = ubahLokasi(s.lok, k, el);
            if (k === 'provinsi' && s.lok.provinsi.id !== prov) nwGantiProvinsi('data-sama', s.lok);
        } else if (/^jadwal/.test(k)) { const [a, b] = k.split('.'); s[a][b] = el.value; }
        else if (k === 'komponen') s.komponen.set(el.dataset.kode, el.value);
        else s[k] = el.value;
        n.hasil.usulan.forEach(u => ikutBersama(u, sync.nwIsi.get(u.id), n.acuan, s));
        nwTambal();
        // Rincian yang sedang terbuka ikut memperlihatkan nilai barunya.
        const f = sync.nwIsi.get(sync.nwBuka);
        if (!f) return;
        if (sync.nwYakin) { renderSync(); const x = $(`#srx-sync [data-sama="${k}"]${el.dataset.kode ? `[data-kode="${CSS_ID(el.dataset.kode)}"]` : ''}`); if (x) { x.focus({ preventScroll: true }); if (x.type === 'text') x.setSelectionRange(el.selectionStart, el.selectionStart); } return; }
        const nilai = (x) => { const m = x.dataset.nw; return m === 'detailLokasi' ? f._lok.detailLokasi : m === 'provinsi' ? f._lok.provinsi.id : /^jadwal/.test(m) ? f[m.split('.')[0]][m.split('.')[1]] : m === 'asalDana' ? f.sumberDana[0].asalDana : m === 'komponen' ? f.sumberDana[0].komponen : m === 'alasanMenggunakanAturanPbjp' ? f[m] : null; };
        $('#srx-sync').querySelectorAll('.nw-khusus [data-nw]').forEach(x => {
            if (x.dataset.nw === 'kabupaten') { x.dataset.prov = f._lok.provinsi.id; x.innerHTML = opsiKabupaten(f._lok); return; }
            const v = nilai(x);
            if (v != null && x.value !== v) x.value = v;
        });
    }

    // Kolom isian → objek isian. Hanya kolom yang menampilkan/menyembunyikan kolom lain yang digambar ulang.
    function onSyncInput(e) {
        const el = e.target, d = el.dataset || {}, k = d.nw || '';
        if (d.induk) { onIndukInput(el); return; }
        if (sync.nwBusy || !sync.nw || !sync.nw.hasil) return;
        if (d.sama) { onSamaInput(el); return; }
        if (d.semua) { if (e.type === 'change') onSemuaInput(el); return; }
        if (d.massal) { sync.nwMassal[d.massal] = el.value; nwTambal(); return; }
        if (d.pilih) {
            if (e.type !== 'change') return;
            const kena = d.pilih === '*' ? sync.nw.hasil.usulan.filter(u => !nwTahan(u)).map(u => u.id) : [d.pilih];
            kena.forEach(id => { if (el.checked) sync.nwPilih.add(id); else sync.nwPilih.delete(id); });
            if (d.pilih === '*') $('#srx-sync').querySelectorAll('[data-pilih]').forEach(x => { if (!x.disabled) x.checked = el.checked; });
            else { const s = $('#srx-sync [data-pilih="*"]'); if (s) s.checked = sync.nw.hasil.usulan.every(u => nwTahan(u) || sync.nwPilih.has(u.id)); }
            nwTambal(); return;
        }
        if (d.tag) {
            const f = sync.nwIsi.get(d.id);
            if (!f) return;
            const dulu = f.pengadaanDikecualikan;
            if (d.tag === 'jenis') f.jenisPengadaan[0].jenisPengadaan = el.value; else pilihMetode(f, el.value);
            if (sync.nwBuka === d.id && (sync.nwYakin || dulu !== f.pengadaanDikecualikan)) { renderSync(); const x = $(`#srx-sync [data-tag="${d.tag}"][data-id="${CSS_ID(d.id)}"]`); if (x) x.focus({ preventScroll: true }); } else nwTambal();
            return;
        }
        const f = k && sync.nwIsi.get(sync.nwBuka);
        if (!f) return;
        const v = el.type === 'checkbox' ? el.checked : el.value, khusus = f._ubah.size;
        let ulang = false;
        if (LOKASI.includes(k)) {
            const prov = f._lok.provinsi.id, l = ubahLokasi(f._lok, k, el);
            if (JSON.stringify(l) !== JSON.stringify(f._lok)) { f._ubah.add('lokasi'); pasangLokasi(f, l); }
            if (l.provinsi.id !== prov) nwGantiProvinsi('data-nw', l);
        } else if (/^jadwal/.test(k)) { const [a, b] = k.split('.'); if (f[a][b] !== v) { f._ubah.add(a); f[a] = { ...f[a], [b]: v }; } }
        else if (k === 'asalDana' || k === 'komponen') { if (f.sumberDana[0][k] !== v) { f._ubah.add(k); f.sumberDana[0][k] = v; } }
        else { if (k === 'alasanMenggunakanAturanPbjp' && f[k] !== v) f._ubah.add(k); f[k] = v; ulang = k === 'usahaKecilKoperasi'; }
        if (ulang || (!khusus && f._ubah.size && el.tagName === 'SELECT')) {
            renderSync();
            const n = $(`#srx-sync [data-nw="${k}"]`);
            if (n) n.focus({ preventScroll: true });
        } else nwTambal();
    }

    // Kirim satu usulan, catat, lalu baca balik dari SiRUP. Bila bacaannya gagal, isian yang baru dikirim
    // dipakai supaya kebutuhan yang sama tidak diusulkan lagi.
    async function simpanUsulan(u, f, e, nw) {
        const r = await buatPaket(u, f, e);
        sync.nwJadi.push({ id: r.id, nama: f.namaPaket });
        sync.nwIsi.delete(u.id); sync.nwPilih.delete(u.id);
        let p = null;
        try { p = await bacaPaket({ jenis: 'PENYEDIA', tahun: nw.tahun, kegiatan: '', tipe: '', waktu: '' }, r.id); } catch (x) { /* pakai isian */ }
        nw.draf.push(p || Object.assign(susunPaket({ id: r.id, nama: f.namaPaket }, 'PENYEDIA',
            { nama: f.namaPaket, uraian: f.uraianPekerjaan, totalPagu: u.pagu, anggaran: [{ mak: u.key, pagu: u.pagu }] }, nw.tahun), { belum: true, draf: true }));
        return r;
    }

    async function onNwClick(what, b, e) {
        if (what === 'nw-reload') { if (sync.nwErr) loadNw(true); else nwBacaUlang(); return; }
        if (what === 'nw-xlsx') { exportBaru(b); return; }
        if (what === 'nw-berkas') { unduhTitipan(); return; }
        if (what === 'nw-buka-berkas') { pilihTitipan(); return; }
        if (/^nw-induk/.test(what)) { onIndukClick(what, e); return; }
        if (/^nw-semua/.test(what)) { onSemuaClick(what, e); return; }
        if (what === 'nw-open' || what === 'nw-simpan') { nwBukaIsian(b.dataset.id, what === 'nw-simpan'); return; }
        if (what === 'nw-massal') { nwTandaiMassal(); return; }
        if (what === 'nw-lipat') { nwLipat(); return; }
        if (what === 'nw-wilayah') { wilayah.err = ''; renderSync(); await Promise.all([muatProvinsi(), muatKabupaten(sync.nwSama.lok.provinsi.id)]); renderSync(); return; }
        if (what === 'nw-saran') {
            const f = sync.nwIsi.get(b.dataset.id);
            if (!f || sync.nwBusy) return;
            pilihMetode(f, f._saran); renderSync();
            const x = $(`#srx-sync [data-tag="metode"][data-id="${CSS_ID(b.dataset.id)}"]`);
            if (x) x.focus({ preventScroll: true });
            return;
        }
        if (what === 'nw-cara') { sync.nwCara.set(b.dataset.key, b.dataset.cara); nwHitung(); renderSync(); return; }
        if (what === 'nw-back') { sync.nwYakin = false; sync.nwMsg = ''; renderSync(); return; }
        const u = sync.nw && sync.nw.hasil.usulan.find(x => x.id === sync.nwBuka);
        const f = u && sync.nwIsi.get(u.id);
        if (f && what === 'nw-ikut' && !sync.nwBusy) { f._ubah.clear(); ikutBersama(u, f, sync.nw.acuan, sync.nwSama); renderSync(); return; }
        if (!f || sync.nw.titip) return;
        if (what === 'nw-apply') { if (!kurangnya(f).length && !halangan(u, f)) { sync.nwYakin = true; sync.nwMsg = ''; renderSync(); } return; }
        if (what !== 'nw-save' || sync.nwBusy || sync.nwKunci.has(u.id)) return;
        if (!nwSegar() || sync.nw.rup !== state.rup || sync.nw.belum !== state.belum) { sync.nwMsg = 'Daftar paket sudah berubah. Tekan "Baca ulang".'; sync.nwBad = true; renderSync(); return; }
        sync.nwBusy = true; sync.nwMsg = 'Memeriksa daftar paket terbaru, lalu menyimpan…'; sync.nwBad = false;
        renderSync();
        const nw = sync.nw;
        try {
            const r = await simpanUsulan(u, f, e, nw);
            sync.nwBuka = ''; sync.nwYakin = false; sync.nwMsg = '';
            toast(r.msg);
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
        const a = sync.nw && sync.nw.acuan, nm = (list, id) => (list.find(x => x.id === id) || {}).name;
        const jenisTxt = (u, f) => (f && a && nm(a.jenis, f.jenisPengadaan[0].jenisPengadaan)) || jenisUsulan(u) || 'ditentukan PPK';
        const metodeTxt = (u, f) => (f && a && metodeDipilih(f) && nm(opsiMetode(a), metodeDipilih(f))) || (metodeUsulan(u) ? metodeUsulan(u) + ' (saran)' : 'ditentukan PPK');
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
            H.usulan.map((u, i) => { const f = sync.nwIsi.get(u.id); return [i + 1, f ? f.namaPaket : u.nama, u.key, u.dana, u.pagu, f ? f.volumePekerjaan : u.volume, f ? f.uraianPekerjaan : u.uraian, jenisTxt(u, f), metodeTxt(u, f),
                u.tunda.length ? `Setelah revisi paket ${u.tunda.join(', ')}` : u.sisaAkun ? 'Sisa akun yang belum berpaket' : '']; }), 5);
        buat('Perlu dicek', 'Belum bisa diusulkan', [['No', 5], ['Akun', 40], ['MAK', 32], ['Pagu', 18], ['Item', 60], ['Yang perlu dicek', 60]],
            H.cek.map((c, i) => [i + 1, bersihNama(c.akun.uraian), c.key, Math.round(c.pagu), c.items.map(r => `${bersihNama(r.uraian)} (${rpTxt(r.pagu)})`).join('\n'), c.sebab]), 4);
    }
