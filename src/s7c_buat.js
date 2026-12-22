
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
    const BATAS_UMK = 15e9;                   // di atas ini SiRUP meminta persentase usaha kecil
    const MAKS_TEKS = 255;                    // batas volume dan alasan di formulir SiRUP

    // SiRUP membuka "Buat Paket" hanya untuk PPK dan Admin RUP, dan menutupnya bila input
    // tahun itu dikunci atau satkernya memakai RUP integrasi. '' = boleh.
    async function aksesBuat(tahun) {
        const n = await gql(Q_AKSES, { input: Number(tahun) }, 'rupUserContext');
        const peran = String(n.realRole || '');
        const ia = n.inputAccess || {};
        if (/^ADMIN_?RUP/i.test(peran)) return 'Akun Admin RUP harus memilih PPK untuk setiap paket, dan pilihan itu hanya ada di formulir SiRUP. Unduh daftarnya, lalu buat paketnya di SiRUP.';
        if (!/^PPK/i.test(peran)) return `SiRUP hanya membuka pembuatan paket untuk PPK dan Admin RUP, sedangkan akun ini ${peran || 'tidak terbaca perannya'}. Unduh daftarnya untuk PPK, atau minta PPK membuka tool ini dengan akunnya.`;
        if (ia.__typename !== 'InputAccess') return 'Izin input RUP tahun ini tidak terbaca dari SiRUP.';
        if (ia.isLocked) return `Input RUP TA ${tahun} sedang dikunci di SiRUP.`;
        if (ia.isSatkerIntegrasi) return 'Satker ini memakai RUP integrasi, jadi paket tidak dibuat manual di SiRUP.';
        return '';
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

    // Lokasi, asal dana, dan alasan BLU dicontoh dari paket satker ini sendiri: MAK yang sama,
    // lalu akun yang sama, lalu paket apa saja; bila tahun ini masih kosong, dari tahun sebelumnya.
    const contohCache = new Map();
    let contohLama = null;
    async function cariContoh(key) {
        const akun = key.split('.')[6];
        const py = state.rup.filter(p => p.jenis === 'PENYEDIA' && !p.detailError);
        const p = py.find(q => q.lines.some(l => l.key === key)) || py.find(q => q.lines.some(l => l.segs[6] === akun)) || py[0];
        let id = p ? p.id : '', tahun = p ? p.tahun : 0;
        if (!id) {
            if (!contohLama) {
                const n = await gql(Q.listPenyedia, { input: { filter: { tahunAnggaran: ctx.tahun - 1 }, sort: { field: 'AUDITUPDATE', direction: 'DESCENDING' },
                    pagination: { page: 1, perPage: 50 } } }, 'rupKelolaPaketPenyedia');
                contohLama = (n.items || []).find(x => x.umumkan === true && x.aktif !== false) || {};
            }
            if (!contohLama.id) throw new Error('Belum ada paket satker ini yang bisa dicontoh lokasinya. Buat paket pertama di formulir SiRUP.');
            id = String(contohLama.id); tahun = ctx.tahun - 1;
        }
        if (!contohCache.has(id)) {
            const d = await gql(Q_FORM_DETAIL, { input: { id, tahunAnggaran: tahun } }, 'rupPaketPenyediaDetail');
            contohCache.set(id, Object.assign({ tahun }, d));
        }
        return contohCache.get(id);
    }

    const potong = (s, n) => String(s || '').slice(0, n);

    // Isian awal satu paket. Yang tidak bisa dipastikan dibiarkan kosong untuk diisi PPK.
    function isianBaru(u, acuan, contoh, jadwal) {
        const metode = metodeUsulan(u);
        const dari = (contoh.anggaran || []).find(a => parseMak(a.mak).key === u.key);
        const dana = danaId(acuan, u.dana) || (!u.dana && dari && dari.danaApbn ? String(dari.danaApbn.id) : '');
        const jenis = acuan.jenis.find(x => x.name === jenisUsulan(u));
        return {
            tahunAnggaran: String(ctx.tahun), isMultiYear: false, isPpkRequired: false, namaPaket: u.nama,
            lokasiPekerjaan: (contoh.lokasi || []).slice(0, 1).map(l => ({ provinsi: { id: String(l.idProvinsi), name: l.provinsi },
                kabupaten: { id: String(l.idKabupaten), name: l.kabupaten }, detailLokasi: l.detilLokasi ?? '' })),
            volumePekerjaan: potong(u.volume, MAKS_TEKS), uraianPekerjaan: u.uraian, spesifikasiPekerjaan: u.uraian,
            isPraDipa: Number(ctx.tahun) > new Date().getFullYear(), noRenja: '',
            sumberDana: [{ sumberDana: acuan.apbn, asalDana: dana, mak: shortMakKL(u.key), komponen: komponenBaru(acuan, u.key).saran || '', pagu: u.pagu, _full: u.key }],
            jenisPengadaan: [{ jenisPengadaan: jenis ? jenis.id : '', jumlahPagu: u.pagu }],
            produkDalamNegeri: true, usahaKecilKoperasi: true, alasanUsahaKecil: '',
            aspekEkonomi: false, aspekSosial: false, aspekLingkungan: false,
            pengadaanDikecualikan: metode === 'Dikecualikan',
            rencanaMetodePemilihan: (acuan.metode.find(x => x.name === metode) || {}).id || '',
            isSatkerBlu: acuan.blu, alasanMenggunakanAturanPbjp: acuan.blu && !contoh.pengadaanDikecualikan ? potong(contoh.alasanPengadaanDikecualikan, MAKS_TEKS) : '',
            jadwalPemilihan: { ...jadwal.jadwalPemilihan }, jadwalKontrak: { ...jadwal.jadwalKontrak }, jadwalPemanfaatan: { ...jadwal.jadwalPemanfaatan },
            _contoh: contoh.id
        };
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
        const [a, b] = await Promise.all([gqlAllPages(Q.listPenyedia, 'rupKelolaPaketPenyedia', input, PER_PAGE_PAKET),
                                          gqlAllPages(Q.listSwakelola, 'rupKelolaPaketSwakelola', input, PER_PAGE_PAKET)]);
        const baru = a.concat(b).filter(x => x.aktif !== false && !state.idAda.has(String(x.id)));
        if (baru.length) throw new Error(`Ada ${baru.length} paket di SiRUP yang belum ada di daftar tool (${baru.slice(0, 3).map(x => x.id).join(', ')}). Belum ada yang disimpan. Tekan "Baca ulang" supaya tidak membuat paket ganda.`);
    }

    async function buatPaket(u, f, ev) {
        const belum = (m) => Object.assign(new Error(m), { pasti: true });
        const kurang = kurangnya(f);
        if (kurang.length) throw belum('Lengkapi dulu: ' + kurang.join(', ') + '.');
        const h = halangan(u, f);
        if (h) throw belum(h);
        let input;
        try {
            const tutup = await aksesBuat(ctx.tahun);
            if (tutup) throw new Error(tutup);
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
                          'Lanjutkan di SiRUP: periksa isinya, finalkan, lalu umumkan.' };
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
