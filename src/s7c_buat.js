
    // ═══════════════════════════════════════ MEMBUAT PAKET BARU (DRAFT) ══
    // Isian mengikuti formulir "Buat Paket Penyedia" SiRUP: kolom wajib, urutan jadwal,
    // dan bentuk input yang sama. Hasilnya paket berstatus Draft yang masih bisa diubah
    // atau dihapus di SiRUP; pengumuman tetap dilakukan PPK di SiRUP.
    const Q_AKSES = 'query rupUserContext($input: Int!) { rupUserContext(tahunAnggaran: $input) { __typename ... on RupUserContext { realRole ' +
        'inputAccess { __typename ... on InputAccess { isLocked isSatkerIntegrasi } ' + GENERIC + ' } } ' + GENERIC + ' } }';
    const Q_KOMPONEN = 'query RupKomponenSubKegiatans($input: KomponenSubKegiatanListInput!) { rupKomponenSubKegiatans(input: $input) { ' +
        '__typename ... on KomponenSubKegiatanListResponse { pagination { lastPage total } items { id kode uraian selectable totalPagu sisaPagu } } ' + GENERIC + ' } }';
    const Q_DANA = 'query RupJenisDanaApbns($input: RupJenisDanaAPBNListInput!) { rupJenisDanaApbns(input: $input) { ' +
        '__typename ... on RupListResponse { items { id name } } ' + GENERIC + ' } }';
    const Q_SUMBER = 'query RupSumberDanas($input: RupSumberDanaListInput!) { rupSumberDanas(input: $input) { ' +
        '__typename ... on RupListResponse { items { id name } } ' + GENERIC + ' } }';
    const Q_METODE = 'query RupMetodePengadaan($input: RupLookupListInput) { rupMetodePengadaan(input: $input) { items { id name } } }';
    const Q_WILAYAH = (nama, ty) => `query ${nama}($input: ${ty}!) { ${nama[0].toLowerCase() + nama.slice(1)}(input: $input) { __typename ... on RupListResponse { items { id name } pagination { lastPage total } } ${GENERIC} } }`;
    const Q_PROVINSI = Q_WILAYAH('RupProvinsis', 'RupProvinsiListInput'), Q_KABUPATEN = Q_WILAYAH('RupLokasis', 'RupLokasiListInput');
    const BATAS_UMK = 15e9;                   // di atas ini SiRUP meminta persentase usaha kecil
    const MAKS_TEKS = 255;                    // batas volume dan alasan di formulir SiRUP

    // SiRUP membuka "Buat Paket" hanya untuk PPK dan Admin RUP, dan menutupnya bila input
    // tahun itu dikunci atau satkernya memakai RUP integrasi. tutup '' = boleh menyimpan.
    // KPA tidak mendapat "Buat Paket"; ia memakai revisi satu ke banyak atau menitipkan isiannya ke PPK (titip).
    async function aksesBuat(tahun) {
        const n = await gql(Q_AKSES, { input: Number(tahun) }, 'rupUserContext');
        const peran = jenisPeran(n.realRole);
        const ia = n.inputAccess || {};
        const tolak = (tutup) => ({ tutup, titip: false });
        if (peran === 'ADMIN_RUP') return tolak('Akun Admin RUP harus memilih PPK untuk setiap paket, dan pilihan itu hanya ada di formulir SiRUP. Unduh daftarnya, lalu buat paketnya di SiRUP.');
        if (peran !== 'PPK' && peran !== 'KPA') return tolak(`SiRUP hanya membuka pembuatan paket untuk PPK dan Admin RUP, sedangkan akun ini ${n.realRole || 'tidak terbaca perannya'}. Unduh daftarnya untuk PPK, atau minta PPK membuka tool ini dengan akunnya.`);
        if (ia.__typename !== 'InputAccess') return tolak('Izin input RUP tahun ini tidak terbaca dari SiRUP.');
        if (ia.isLocked) return tolak(`Input RUP TA ${tahun} sedang dikunci di SiRUP.`);
        if (ia.isSatkerIntegrasi) return tolak('Satker ini memakai RUP integrasi, jadi paket tidak dibuat manual di SiRUP.');
        return { tutup: '', titip: peran === 'KPA' };
    }

    let acuanCache = null;                    // { tahun, data }
    async function muatAcuan(tahun) {
        if (acuanCache && acuanCache.tahun === tahun) return acuanCache.data;
        const pg = { pagination: { page: 1, perPage: 100 } };
        const komponen = [];
        const ambilKomponen = async () => {
            for (let page = 1, last = 1; page <= last && page <= 50; page++) {
                const n = await gql(Q_KOMPONEN, { input: { filter: { tahunAnggaran: Number(tahun) }, pagination: { page, perPage: 100 } } }, 'rupKomponenSubKegiatans');
                komponen.push(...(n.items || []));
                last = Number(n.pagination && n.pagination.lastPage) || 1;
            }
        };
        const [jl, mt, dn, sd, blu] = await Promise.all([
            gql(Q_JENIS, { input: pg }, 'rupJenisPengadaans'), gql(Q_METODE, { input: pg }, 'rupMetodePengadaan'),
            gql(Q_DANA, { input: pg }, 'rupJenisDanaApbns'), gql(Q_SUMBER, { input: pg }, 'rupSumberDanas'),
            gql(Q_BLU, {}, 'rupIsSatkerBlu'), ambilKomponen()]);
        const rapi = (n) => (n.items || []).map(x => ({ id: String(x.id), name: String(x.name || '') }));
        const data = { jenis: rapi(jl), metode: rapi(mt), dana: rapi(dn), sumber: rapi(sd), blu: blu === true, komponen };
        const apbn = data.sumber.filter(x => /^APBN$/i.test(x.name.trim()));
        if (!data.jenis.length || !data.metode.length || !data.dana.length || apbn.length !== 1) throw new Error('Daftar pilihan formulir SiRUP tidak terbaca lengkap. Coba lagi.');
        data.apbn = apbn[0].id;
        acuanCache = { tahun, data };
        return data;
    }

    // Provinsi dan kabupaten/kota dari daftar SiRUP. Dibaca sampai halaman terakhir: daftar yang
    // terpotong akan membuat lokasi yang benar tidak bisa dipilih.
    async function semuaWilayah(query, field, filter) {
        const items = [];
        let total = 0;
        for (let page = 1, last = 1; page <= last && page <= 50; page++) {
            const n = await gql(query, { input: Object.assign(filter ? { filter } : {}, { pagination: { page, perPage: 100 } }) }, field);
            (n.items || []).forEach(x => items.push({ id: String(x.id), name: String(x.name || '') }));
            last = Number(n.pagination && n.pagination.lastPage) || 1;
            total = Number(n.pagination && n.pagination.total) || 0;
        }
        if (!items.length || items.length < total) throw new Error(`Daftar wilayah SiRUP baru terbaca ${items.length} dari ${total}.`);
        return items;
    }
    const wilayah = { prov: null, kab: new Map(), err: '' };        // kab: id provinsi → daftar; null = sedang dibaca
    async function muatProvinsi() {
        if (wilayah.prov) return;
        try { wilayah.prov = await semuaWilayah(Q_PROVINSI, 'rupProvinsis'); wilayah.err = ''; } catch (e) { wilayah.err = e.message; }
    }
    async function muatKabupaten(id) {
        if (!id || wilayah.kab.has(id)) return;
        wilayah.kab.set(id, null);
        try { wilayah.kab.set(id, await semuaWilayah(Q_KABUPATEN, 'rupLokasis', { provinsiId: id })); wilayah.err = ''; }
        catch (e) { wilayah.kab.delete(id); wilayah.err = e.message; }
    }

    // Pagu terpakai tiap komponen menurut SiRUP dikurangi paket yang terlihat oleh akun ini.
    // Lebih = ada paket yang tidak terlihat, misalnya Draft milik PPK lain. Hasil: Map kode → rupiah.
    function paguTakTerlihat(acuan, pk) {
        const kode5 = (x) => String(x.kode || '').trim();
        const nodeDi = new Map(), jumlah = new Map(), ragu = new Set(), hasil = new Map();
        const tambah = (id, rp) => jumlah.set(id, (jumlah.get(id) || 0) + rp);
        acuan.komponen.forEach(k => nodeDi.set(kode5(k), (nodeDi.get(kode5(k)) || []).concat(String(k.id))));
        pk.forEach(p => p.lines.forEach(l => {
            const k5 = l.segs.slice(0, 5).join('.'), node = nodeDi.get(k5) || [];
            if (l.pkkrId) tambah(l.pkkrId, l.pagu);
            else if (node.length === 1) tambah(node[0], l.pagu);
            else ragu.add(k5);
        }));
        for (const k of acuan.komponen) {
            if (k.totalPagu == null || k.sisaPagu == null || ragu.has(kode5(k))) continue;
            const rp = Number(k.totalPagu) - Number(k.sisaPagu) - (jumlah.get(String(k.id)) || 0);
            if (rp > 1) hasil.set(kode5(k), (hasil.get(kode5(k)) || 0) + rp);
        }
        return hasil;
    }

    // Kode sumber dana RKA (RM, PNP, BLU, …) → pilihan "Asal Dana" SiRUP; namanya memuat kode itu dalam kurung.
    function danaId(acuan, kode) {
        const k = String(kode || '').toUpperCase();
        const c = k ? acuan.dana.filter(x => x.name.toUpperCase().includes(`(${k})`)) : [];
        return c.length === 1 ? c[0].id : '';
    }

    // Node KOMPONEN PKKR untuk satu MAK. Satu kode bisa punya dua node (Integrasi dan Manual);
    // seperti di formulir SiRUP, PPK yang memilih. Yang dipakai ≥90% paket satker ini diisikan dulu.
    function komponenBaru(acuan, key) {
        const k5 = key.split('.').slice(0, 5).join('.');
        const di = acuan.komponen.filter(x => String(x.kode || '').trim() === k5);
        if (!di.length) return { err: `Komponen ${k5} tidak ada di daftar komponen PKKR untuk akun ini. Sinkronkan dulu lewat tab PKKR, atau periksa PPK yang tercatat di komponen itu.` };
        const bisa = di.filter(x => x.selectable !== false);
        if (!bisa.length) return { err: `Komponen ${k5} tidak bisa dipilih oleh akun ini di SiRUP. Periksa PPK pada PKKR-nya.` };
        const n = new Map(), sumber = new Map();
        state.rup.concat(state.belum).forEach(q => q.lines.forEach(l => {
            if (!l.pkkrId || l.segs.slice(0, 5).join('.') !== k5) return;
            n.set(l.pkkrId, (n.get(l.pkkrId) || 0) + 1);
            if (l.pkkrSumber) sumber.set(l.pkkrId, l.pkkrSumber);
        }));
        const opsi = bisa.map(x => ({ id: String(x.id), nama: String(x.uraian || ''), sisa: x.sisaPagu == null ? null : Number(x.sisaPagu), n: n.get(String(x.id)) || 0, sumber: sumber.get(String(x.id)) || '' }))
            .sort((a, b) => b.n - a.n);
        const semua = opsi.reduce((s, x) => s + x.n, 0);
        return { opsi, saran: opsi.length === 1 || (semua && opsi[0].n >= 0.9 * semua) ? opsi[0].id : '' };
    }

    // Isian awal lokasi (dan alasan BLU) dari beberapa paket terbaru satker ini, hanya bila lebih dari separuhnya
    // berlokasi sama; kalau berbeda-beda, pengguna yang ditanya. Milik akun ini dulu, draf juga boleh;
    // kekurangannya dari tahun sebelumnya. null = tidak ada paket yang bisa dicontoh.
    const CONTOH_MAKS = 5;
    async function cariContoh(draf) {
        const py = state.rup.concat(state.belum, draf || []).filter(p => p.jenis === 'PENYEDIA' && !p.detailError);
        const calon = py.filter(q => !q.milikLain).concat(py.filter(q => q.milikLain)).slice(0, CONTOH_MAKS).map(p => [String(p.id), p.tahun]);
        if (calon.length < CONTOH_MAKS) {
            const tahun = ctx.tahun - 1;
            const n = await gql(Q.listPenyedia, { input: { filter: { tahunAnggaran: tahun }, sort: { field: 'AUDITUPDATE', direction: 'DESCENDING' },
                pagination: { page: 1, perPage: 50 } } }, 'rupKelolaPaketPenyedia').catch(() => ({}));
            (n.items || []).filter(x => x.umumkan === true && x.aktif !== false).slice(0, CONTOH_MAKS - calon.length).forEach(x => calon.push([String(x.id), tahun]));
        }
        const baca = await Promise.all(calon.map(([id, tahun]) => gql(Q_FORM_DETAIL, { input: { id, tahunAnggaran: tahun } }, 'rupPaketPenyediaDetail').catch(() => null)));
        const ada = baca.filter(x => x && (x.lokasi || [])[0] && x.lokasi[0].idProvinsi && x.lokasi[0].idKabupaten);
        if (!ada.length) return null;
        const kode = (x) => (x.lokasi.length === 1 ? `${x.lokasi[0].idProvinsi}|${x.lokasi[0].idKabupaten}` : 'banyak ' + x.id), sering = (x) => ada.filter(q => kode(q) === kode(x)).length;
        const lazim = ada.reduce((a, b) => (sering(b) > sering(a) ? b : a));
        const blu = ada.find(x => !x.pengadaanDikecualikan && String(x.alasanPengadaanDikecualikan || '').trim());
        return { lokasi: lazim.lokasi.length === 1 && sering(lazim) > ada.length / 2 ? lazim.lokasi[0] : null, alasanBlu: blu ? blu.alasanPengadaanDikecualikan : '', sama: sering(lazim), dari: ada.length };
    }

    const potong = (s, n) => String(s || '').slice(0, n);

    // Isian awal satu paket dari file RKA. Metode hanya disarankan (_saran): paket baru siap disimpan
    // setelah metodenya dipilih pengguna. Lokasi, jadwal, dan dana menyusul dari isian bersama.
    function isianBaru(u, acuan) {
        const metode = metodeUsulan(u);
        const dana = danaId(acuan, u.dana);
        const jenis = acuan.jenis.find(x => x.name === jenisUsulan(u));
        return {
            tahunAnggaran: String(ctx.tahun), isMultiYear: false, isPpkRequired: false, namaPaket: u.nama,
            lokasiPekerjaan: [], volumePekerjaan: potong(u.volume, MAKS_TEKS), uraianPekerjaan: u.uraian, spesifikasiPekerjaan: u.uraian,
            isPraDipa: Number(ctx.tahun) > new Date().getFullYear(), noRenja: '',
            sumberDana: [{ sumberDana: acuan.apbn, asalDana: dana, mak: shortMakKL(u.key), komponen: '', pagu: u.pagu, _full: u.key }],
            jenisPengadaan: [{ jenisPengadaan: jenis ? jenis.id : '', jumlahPagu: u.pagu }],
            produkDalamNegeri: true, usahaKecilKoperasi: true, alasanUsahaKecil: '',
            aspekEkonomi: false, aspekSosial: false, aspekLingkungan: false,
            pengadaanDikecualikan: false, rencanaMetodePemilihan: '',
            isSatkerBlu: acuan.blu, alasanMenggunakanAturanPbjp: '', ...JADWAL_KOSONG(),
            _lok: LOKASI_KOSONG(), _saran: metode === 'Dikecualikan' ? 'x' : (acuan.metode.find(x => x.name === metode) || {}).id || '',
            _danaRka: !!dana, _ubah: new Set()
        };
    }

    // ─── Isian bersama: ditanya sekali, dipakai semua paket ──────────────────
    // Lokasi dan jadwal hampir selalu seragam dalam satu satker; asal dana hanya ditanya bila kodenya
    // tidak tertulis di file RKA, komponen hanya bila satu kode punya beberapa catatan di PKKR.
    // Kolom yang diubah khusus untuk satu paket dicatat di f._ubah dan tidak ditimpa lagi.
    const JADWAL_KOSONG = () => ({ jadwalPemilihan: { awal: '', akhir: '' }, jadwalKontrak: { awal: '', akhir: '' }, jadwalPemanfaatan: { awal: '', akhir: '' } });
    const LOKASI_KOSONG = () => ({ provinsi: { id: '', name: '' }, kabupaten: { id: '', name: '' }, detailLokasi: '' });
    const isianBersama = (tahun) => ({ tahun, lok: LOKASI_KOSONG(), dari: '', ...JADWAL_KOSONG(), asalDana: '', alasanBlu: '', komponen: new Map() });
    const kode5 = (key) => key.split('.').slice(0, 5).join('.');

    function pasangLokasi(f, l) {
        f._lok = { provinsi: { ...l.provinsi }, kabupaten: { ...l.kabupaten }, detailLokasi: l.detailLokasi };
        f.lokasiPekerjaan = l.provinsi.id && l.kabupaten.id ? [f._lok] : [];
    }

    function ikutBersama(u, f, acuan, s) {
        const ubah = f._ubah, sd = f.sumberDana[0];
        if (!ubah.has('lokasi')) pasangLokasi(f, s.lok);
        JADWAL.forEach(([k]) => { if (!ubah.has(k)) f[k] = { ...s[k] }; });
        if (!f._danaRka && !ubah.has('asalDana')) sd.asalDana = s.asalDana;
        if (acuan.blu && !ubah.has('alasanMenggunakanAturanPbjp')) f.alasanMenggunakanAturanPbjp = s.alasanBlu;
        const k = komponenBaru(acuan, u.key), ada = (id) => (k.opsi || []).some(x => x.id === id);
        if (ubah.has('komponen') && !ada(sd.komponen)) ubah.delete('komponen');      // komponennya sudah berganti di SiRUP
        if (!ubah.has('komponen')) sd.komponen = k.saran || (ada(s.komponen.get(kode5(u.key))) ? s.komponen.get(kode5(u.key)) : '');
    }

    // Aturan yang sama dengan formulir SiRUP. Hasil: daftar kalimat; kosong = siap.
    const YM = /^\d{4}-(0[1-9]|1[0-2])$/;
    const JADWAL = [['jadwalPemilihan', 'Pemilihan penyedia'], ['jadwalKontrak', 'Pelaksanaan kontrak'], ['jadwalPemanfaatan', 'Pemanfaatan']];
    function kurangnya(f) {
        const e = [];
        const isi = (v) => String(v || '').trim();
        if (!isi(f.namaPaket)) e.push('nama paket');
        if (!isi(f.volumePekerjaan)) e.push('volume');
        else if (f.volumePekerjaan.length > MAKS_TEKS) e.push(`volume paling panjang ${MAKS_TEKS} karakter`);
        if (!isi(f.uraianPekerjaan)) e.push('uraian');
        if (!isi(f.spesifikasiPekerjaan)) e.push('spesifikasi');
        const lok = f.lokasiPekerjaan[0];
        if (!lok || !lok.provinsi.id || !lok.kabupaten.id) e.push('lokasi');
        else if (!isi(lok.detailLokasi)) e.push('detail lokasi');
        if (f.jenisPengadaan.some(j => !j.jenisPengadaan)) e.push('jenis pengadaan');
        if (!f.pengadaanDikecualikan && !f.rencanaMetodePemilihan) e.push('metode pemilihan');
        if (!f.pengadaanDikecualikan && f.isSatkerBlu && !isi(f.alasanMenggunakanAturanPbjp)) e.push('alasan memakai aturan PBJP (satker BLU)');
        if (f.sumberDana.some(s => !s.asalDana)) e.push('asal dana');
        if (f.sumberDana.some(s => !s.komponen)) e.push('komponen PKKR');
        if (!f.usahaKecilKoperasi && !isi(f.alasanUsahaKecil)) e.push('alasan bukan usaha kecil/koperasi');
        for (const [k, n] of JADWAL) {
            const j = f[k];
            if (!YM.test(j.awal) || !YM.test(j.akhir)) e.push('jadwal ' + n.toLowerCase());
            else if (j.akhir < j.awal) e.push(`jadwal ${n.toLowerCase()}: bulan akhir sebelum bulan awal`);
        }
        if (YM.test(f.jadwalPemilihan.akhir) && YM.test(f.jadwalKontrak.awal) && f.jadwalKontrak.awal < f.jadwalPemilihan.akhir) e.push('kontrak tidak boleh mulai sebelum akhir pemilihan penyedia');
        if (YM.test(f.jadwalKontrak.awal) && YM.test(f.jadwalPemanfaatan.awal) && f.jadwalPemanfaatan.awal < f.jadwalKontrak.awal) e.push('pemanfaatan tidak boleh mulai sebelum awal kontrak');
        return e;
    }

    // Kekurangan yang diisi di baris atau rincian paket; sisanya dijawab di isian bersama.
    const KURANG_PAKET = /^(nama paket|volume|uraian|spesifikasi|jenis pengadaan|metode pemilihan|alasan bukan usaha kecil)/;
    const pisahKurang = (f) => { const k = kurangnya(f); return { paket: k.filter(x => KURANG_PAKET.test(x)), bersama: k.filter(x => !KURANG_PAKET.test(x)) }; };

    // Kenapa paket ini tidak bisa dibuat dari sini ('' = bisa).
    function halangan(u, f) {
        const s = f.sumberDana[0];
        const seg = parseMak(u.key);
        const k = acuanCache ? komponenBaru(acuanCache.data, u.key) : {};
        if (k.err) return k.err;
        if (!seg.complete || s.mak !== `${seg.segs[5]}.${seg.segs[6]}` || !/^[A-Za-z0-9]{2}\.\d{6}$/.test(s.mak)) return `MAK ${u.key} tidak bisa diubah ke bentuk pendek SiRUP dengan pasti. Buat paket ini di formulir SiRUP.`;
        if (!(s.pagu >= 1)) return 'Pagunya nol.';
        if (f.usahaKecilKoperasi && s.pagu > BATAS_UMK) return 'Paket di atas Rp 15 miliar memerlukan persentase usaha kecil: buat di formulir SiRUP.';
        return '';
    }

    const createInputFromForm = (f) => ({ tahunAnggaran: Number(f.tahunAnggaran), ...reviseInputFromForm(f) });

    // Daftar paket di SiRUP dibaca ulang tepat sebelum menyimpan. Paket yang belum dikenal
    // berarti ada yang menambah paket sejak daftar dimuat, dan kebutuhannya bisa jadi sama.
    async function pastikanDaftarSama() {
        const sort = { field: 'AUDITUPDATE', direction: 'DESCENDING' };
        const input = { filter: { tahunAnggaran: ctx.tahun }, sort };
        const [a, b, c] = await Promise.all([gqlAllPages(Q.listPenyedia, 'rupKelolaPaketPenyedia', input, PER_PAGE_PAKET),
                                             gqlAllPages(Q.listSwakelola, 'rupKelolaPaketSwakelola', input, PER_PAGE_PAKET),
                                             daftarPublik(ctx.tahun)]);
        const baru = a.concat(b, c.map(q => q.x)).filter(x => x.aktif !== false && !state.idAda.has(String(x.id)) && !state.idLain.has(String(x.id)));
        if (baru.length) throw new Error(`Ada ${baru.length} paket di SiRUP yang belum ada di daftar tool (${baru.slice(0, 3).map(x => x.id).join(', ')}). Belum ada yang disimpan. Tekan "Baca ulang" supaya tidak membuat paket ganda.`);
    }

    async function buatPaket(u, f, ev) {
        const belum = (m) => Object.assign(new Error(m), { pasti: true, umum: true });     // umum: bukan salah paketnya
        const kurang = kurangnya(f);
        if (kurang.length) throw belum('Lengkapi dulu: ' + kurang.join(', ') + '.');
        const h = halangan(u, f);
        if (h) throw belum(h);
        let input;
        try {
            await pastikanAkun();
            const akses = await aksesBuat(ctx.tahun);
            if (akses.tutup || akses.titip) throw new Error(akses.tutup || 'Akun KPA tidak bisa membuat paket di SiRUP. Unduh berkasnya untuk disimpan PPK.');
            await pastikanDaftarSama();
            const k = komponenBaru(await muatAcuan(ctx.tahun), u.key);
            if (k.err) throw new Error(k.err);
            if (!k.opsi.some(x => x.id === f.sumberDana[0].komponen)) throw new Error('Komponen PKKR yang dipilih tidak ada lagi di SiRUP. Tekan "Baca ulang".');
            input = createInputFromForm(f);
        } catch (e) { throw belum(e.message); }
        const res = await sendMutation('RupCreatePaketPenyedia', { input }, ev);
        const id = String(res.id);
        state.idAda.add(id);
        return { id, msg: `Tersimpan sebagai paket ${id}, pagu ${rpTxt(res.totalPagu != null ? res.totalPagu : u.pagu)}, status ${namaStatus(res.status)}. ` +
                          'Lanjutkan di SiRUP: periksa isinya dan finalkan; setelah itu KPA yang mengumumkan.' };
    }

    // ─── KPA: paket baru lewat revisi satu ke banyak ─────────────────────────
    // KPA tidak mendapat "Buat Paket", tetapi boleh merevisi satu paket terumumkan menjadi
    // beberapa paket, dan di formulir itu komponen, MAK, dan pagu tiap paket bebas diisi.
    // Paket pertama selalu paket induk tanpa perubahan (di SiRUP: "penerus identik");
    // usulan menjadi paket kedua dan seterusnya. Kode RUP induk berganti.
    const Q_REALISASI = 'query RupPaketRealization($input: PaketRealizationInput!) { rupPaketRealization(input: $input) { __typename ' +
        '... on PaketRealization { isValidationEnabled isAvailable unavailableMessage isUsed summary realizationValue } ' + GENERIC + ' } }';

    // Paket yang bisa jadi induk, komponen yang sama dengan usulan lebih dulu.
    function calonInduk(daftar) {
        const k5 = (segs) => segs.slice(0, 5).join('.');
        const mau = new Set(daftar.map(u => k5(u.key.split('.'))));
        const bisa = state.rup.filter(p => p.jenis === 'PENYEDIA' && !p.milikLain && !p.detailError && !sync.nwKunci.has('induk:' + p.id) && p.lines.length &&
            p.lines.every(l => l.pagu >= 1 && l.pkkrId && /\.[A-Za-z0-9]{2}\.\d{6}$/.test(String(l.mak || ''))));
        const rec = (p) => { const r = state.analysis && state.analysis.pkg.get(p.id); return r ? r.rec : ''; };
        const urut = (a, b) => (rec(a) === 'TETAP' ? 0 : 1) - (rec(b) === 'TETAP' ? 0 : 1) || a.total - b.total;
        const sama = bisa.filter(p => p.lines.some(l => mau.has(k5(l.segs)))).sort(urut);
        return { sama, lain: bisa.filter(p => !sama.includes(p)).sort(urut) };
    }

    // Boleh tidaknya paket ini jadi induk, ditanyakan langsung ke SiRUP. Hasil: isian induknya.
    async function periksaInduk(p) {
        state.pilihan.delete(p.id);
        const [pil, nyata, f] = await Promise.all([ensurePilihan(p),
            gql(Q_REALISASI, { input: { paketId: String(p.id), tahunAnggaran: Number(p.tahun), jenisPaket: 'PENYEDIA' } }, 'rupPaketRealization'), formTerbaru(p)]);
        const tutup = pil.canRevise === false ? pil.validationMessage || 'Paket ini tidak bisa direvisi di SiRUP.' : pil.isMultiYears ? 'Paket tahun jamak tidak bisa jadi induk.' : blockedReason(pil, 'SATU_KE_BANYAK');
        if (tutup) throw new Error(tutup);
        if (nyata.isUsed) throw new Error(`Paket ini sudah punya transaksi (${nyata.summary || 'realisasi ' + rpTxt(nyata.realizationValue)}). Pilih induk lain.`);
        periksaBaris(f.sumberDana);
        return f;
    }

    async function pecahInduk(p, daftar, alasan, ev) {
        const belum = (m) => Object.assign(new Error(m), { pasti: true });
        let input;
        try {
            if (!String(alasan || '').trim()) throw new Error('Alasan revisi wajib diisi.');
            if (!daftar.length) throw new Error('Pilih paling sedikit satu usulan.');
            for (const { u, f } of daftar) {
                const kurang = kurangnya(f), h = halangan(u, f);
                if (kurang.length || h) throw new Error(`${f.namaPaket}: ${h || 'lengkapi dulu ' + kurang.join(', ')}.`);
            }
            await pastikanAkun(true);
            const akses = await aksesBuat(ctx.tahun);
            if (akses.tutup || !akses.titip) throw new Error(akses.tutup || 'Jalur ini hanya untuk akun KPA.');
            await pastikanDaftarSama();
            const acuan = await muatAcuan(ctx.tahun);
            for (const { u, f } of daftar) {
                const k = komponenBaru(acuan, u.key);
                if (k.err || !k.opsi.some(x => x.id === f.sumberDana[0].komponen)) throw new Error(k.err || `${f.namaPaket}: komponen PKKR yang dipilih tidak ada lagi di SiRUP. Tekan "Baca ulang".`);
            }
            const induk = await periksaInduk(p);
            input = { paketId: String(p.id), tahunAnggaran: Number(p.tahun), alasan: String(alasan).trim(), pakets: [induk].concat(daftar.map(x => x.f)).map(reviseInputFromForm) };
        } catch (e) { throw belum(e.message); }
        const res = await sendMutation('RupRevisePaketPenyediaSatuKeBanyak', { input, withRealization: true }, ev);
        const hasil = res.pakets || [], ids = hasil.map(x => String((x && x.paketId) || ''));
        if (ids.length !== input.pakets.length || new Set(ids).size !== ids.length || ids.some(x => !x)) {
            throw new Error(`SiRUP menerima revisi paket ${p.id}, tetapi balasannya memuat ${ids.filter(Boolean).length} dari ${input.pakets.length} paket. Periksa di SiRUP, lalu tekan "Baca ulang" sebelum mencoba lagi.`);
        }
        ids.forEach(x => state.idAda.add(x));
        const ingat = typeof res.announceReminder === 'string' ? res.announceReminder.trim() : '';
        const semuaUmum = hasil.every(x => Number(x.status) === 3);
        return { ids, msg: `Tersimpan. Paket ${p.id} menjadi ${ids.length} paket: ${hasil.map(x => `${x.paketId} (${namaStatus(x.status)})`).join(', ')}.` +
            (semuaUmum ? '' : ` Umumkan ${ids.length} paket itu di SiRUP; sebelum itu belum ada yang terumumkan.`) + (ingat ? ' ' + ingat : '') };
    }

    // Paket Draft dan yang sedang direvisi: belum terumumkan, tetapi kebutuhannya sudah disiapkan.
    async function muatDraf() {
        const isi = await mapConcurrent(state.lain, CONCURRENCY, async ({ x, jenis }) => {
            const py = jenis === 'PENYEDIA';
            const d = await gql(py ? Q.detailPenyedia : Q.detailSwakelola, { input: { id: String(x.id), tahunAnggaran: ctx.tahun } }, py ? 'rupPaketPenyediaDetail' : 'rupPaketSwakelolaDetail');
            return Object.assign(susunPaket(x, jenis, d, ctx.tahun), { belum: true, draf: true });
        });
        if (isi.failures && isi.failures.length) throw new Error(`${isi.failures.length} paket Draft gagal dibaca, jadi usulannya bisa ganda. Coba lagi.`);
        return isi;
    }
