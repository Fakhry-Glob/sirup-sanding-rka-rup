
    // ══════════════════════════════════════════════ PAKET TERUMUMKAN (KANAN) ══
    // MAK paket di SiRUP baru berbentuk 7 segmen tanpa kode K/L & satker:
    // "WA.2378.EBA.994.002.AF.522119". Bentuk lama yang masih diawali kode K/L
    // (032.12.) atau kode satker ikut diterima. MAK yang terpotong
    // ("WA.2378.EBA.994.002.") disimpan sebagai prefiks dan ditandai.
    function parseMak(mak) {
        let segs = String(mak || '').split('.').map(s => s.trim()).filter(Boolean);
        if (segs.length > 7 && /^\d{6}$/.test(segs[0])) segs = segs.slice(1);
        if (segs.length >= 3 && /^\d{3}$/.test(segs[0]) && /^\d{2}$/.test(segs[1]) && /^[A-Z]{2,3}$/.test(segs[2])) segs = segs.slice(2);
        if (segs.length >= 6) segs[5] = padSub(segs[5]);
        const complete = segs.length === 7 && /^\d{6}$/.test(segs[6]);
        return { segs, key: segs.join('.'), complete };
    }

    function isPrefixOf(a, b) {          // a, b: array segmen
        if (a.length > b.length) return false;
        for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
        return true;
    }

    // Baris daftar SiRUP (x) + rincian paket (d) → paket yang dipakai panel kanan.
    function susunPaket(x, jenis, d, tahun) {
        const lines = d ? (d.anggaran || []).map((a, li) => Object.assign(
            { li, mak: a.mak || '', pagu: Number(a.pagu) || 0, sumberDana: a.sumberDana ? a.sumberDana.name : '',
              pkkrId: a.komponen ? String(a.komponen.id || '') : '', pkkrSumber: a.komponen ? String(a.komponen.sumberData || '') : '' },
            parseMak(a.mak))) : [];
        return {
            id: String(x.id),
            jenis,
            tahun,
            nama: (d && d.nama) || x.nama || '',
            uraian: (d && d.uraian) || '',
            kegiatan: x.kegiatan || '',
            paguList: Number(x.pagu) || 0,
            total: d && d.totalPagu != null ? Number(d.totalPagu) : (Number(x.pagu) || 0),
            metode: d && d.metode ? d.metode.name : '',
            tipe: (d && d.tipe) || x.tipe || '',
            waktu: x.waktu || '',
            pradipa: !!(d && d.isPradipa),
            lines,
            detailError: d ? '' : 'Rincian anggaran paket gagal dibaca'
        };
    }

    // Satu paket saja, dipakai sesudah revisi disimpan (paket baru mendapat id baru).
    async function bacaPaket(lama, id) {
        const py = lama.jenis === 'PENYEDIA';
        const d = await gql(py ? Q.detailPenyedia : Q.detailSwakelola, { input: { id: String(id), tahunAnggaran: lama.tahun } },
                            py ? 'rupPaketPenyediaDetail' : 'rupPaketSwakelolaDetail');
        if (d.isAktif === false) return null;
        const q = susunPaket({ id, kegiatan: lama.kegiatan, tipe: lama.tipe, waktu: lama.waktu }, lama.jenis, d, lama.tahun);
        q.belum = d.isDiumumkan !== true;      // hasil revisi berstatus Final Draft sampai diumumkan
        return q;
    }

    // Daftar kelola tidak selalu memuat semua paket satker: PPK hanya melihat paketnya sendiri, dan
    // daftar KPA juga bisa kurang (terlihat langsung 29 Des 2026). File RKA memuat
    // belanja seluruh satker, jadi sisanya diambil dari daftar publik supaya kebutuhannya tidak
    // dikira belum berpaket. Draft milik PPK lain tidak ada di sana (lihat paguTakTerlihat).
    async function daftarPublik(tahun) {
        const id = Number(ctx.idSatker);
        if (!id) throw new Error('id satker tidak terbaca');
        const f = { idSatkers: [id], tahunAnggaran: Number(tahun) };
        const [a, b] = await Promise.all([gqlAllPages(Q.publikPenyedia, 'rupPaketPenyedia', { filter: { ...f, pds: false } }, 100),
                                          gqlAllPages(Q.publikSwakelola, 'rupPaketSwakelola', { filter: f }, 100)]);
        const ubah = (jenis) => (x) => ({ x: { id: x.id, nama: x.name, pagu: x.pagu, umumkan: true }, jenis, milikLain: true });
        return a.map(ubah('PENYEDIA')).concat(b.map(ubah('SWAKELOLA')));
    }

    async function loadRup(tahun, onProgress) {
        const sort = { field: 'AUDITUPDATE', direction: 'DESCENDING' };
        const input = { filter: { tahunAnggaran: tahun }, sort };
        onProgress && onProgress('Membaca daftar paket penyedia & swakelola…');
        const [lp, ls] = await Promise.all([
            gqlAllPages(Q.listPenyedia, 'rupKelolaPaketPenyedia', input, PER_PAGE_PAKET),
            gqlAllPages(Q.listSwakelola, 'rupKelolaPaketSwakelola', input, PER_PAGE_PAKET)
        ]);
        // "Sedang terumumkan" = aktif dan diumumkan (kolom A dan U di daftar paket).
        // Final Draft (status 2) ikut dibaca: MAK-nya sudah terpakai walau belum diumumkan.
        const semua = lp.map(x => ({ x, jenis: 'PENYEDIA' })).concat(ls.map(x => ({ x, jenis: 'SWAKELOLA' }))).filter(({ x }) => x.aktif !== false);
        const list = semua.filter(({ x }) => x.umumkan === true)
            .concat(semua.filter(({ x }) => x.umumkan !== true && Number(x.status) === 2));
        let lainGagal = '';
        const idLain = new Set();
        try {
            const punya = new Set(lp.concat(ls).map(x => String(x.id)));
            (await daftarPublik(tahun)).forEach(q => { if (!punya.has(String(q.x.id))) { idLain.add(String(q.x.id)); list.push(q); } });
        } catch (e) { lainGagal = e.message; }
        let done = 0;
        const res = await mapConcurrent(list, CONCURRENCY, async ({ x, jenis }) => {
            const q = jenis === 'PENYEDIA' ? Q.detailPenyedia : Q.detailSwakelola;
            const f = jenis === 'PENYEDIA' ? 'rupPaketPenyediaDetail' : 'rupPaketSwakelolaDetail';
            const d = await gql(q, { input: { id: String(x.id), tahunAnggaran: tahun } }, f);
            done++;
            if (onProgress && (done % 10 === 0 || done === list.length)) onProgress(`Membaca anggaran paket ${done}/${list.length}…`);
            return d;
        });
        const isi = list.map(({ x, jenis, milikLain }, i) => Object.assign(susunPaket(x, jenis, res[i], tahun), { belum: x.umumkan !== true, milikLain: !!milikLain }));
        const pkgs = isi.filter(p => !p.belum);
        pkgs.belum = isi.filter(p => p.belum);
        pkgs.failures = res.failures || [];
        // Draft dan yang sedang direvisi: rinciannya baru dibaca bila paket baru dibuka.
        pkgs.lain = semua.filter(({ x }) => x.umumkan !== true && Number(x.status) !== 2);
        pkgs.idAda = new Set(lp.concat(ls).map(x => String(x.id)));
        pkgs.idLain = idLain;
        pkgs.lainGagal = lainGagal;
        return pkgs;
    }
