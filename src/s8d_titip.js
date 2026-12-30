
    // ─── Berkas usulan KPA → PPK ─────────────────────────────────────────────
    // SiRUP tidak membuka "Buat Paket" untuk KPA. Isiannya bisa disimpan sebagai berkas .json, dibuka PPK
    // di tool ini, diperiksa, lalu disimpan dengan akun PPK. Berkas hanya membawa isian
    // formulir: pagu dan MAK selalu dari file RKA, dan pilihan yang tidak ada di SiRUP dibuang.
    const TITIP_JENIS = 'SYNC RKA - usulan paket baru';
    const TITIP_TEKS = ['namaPaket', 'volumePekerjaan', 'uraianPekerjaan', 'spesifikasiPekerjaan', 'alasanUsahaKecil', 'alasanMenggunakanAturanPbjp'];
    const TITIP_TANDA = ['produkDalamNegeri', 'usahaKecilKoperasi', 'isPraDipa', 'pengadaanDikecualikan'];

    function nwSiapTitip() {
        const n = sync.nw;
        return n && n.hasil ? n.hasil.usulan.filter(u => { const f = sync.nwIsi.get(u.id); return f && !nwTahan(u) && !kurangnya(f).length && !halangan(u, f); }) : [];
    }

    function unduhTitipan() {
        const paket = nwSiapTitip().map(u => {
            const f = sync.nwIsi.get(u.id), isian = {};
            TITIP_TEKS.concat(TITIP_TANDA).forEach(k => { isian[k] = f[k]; });
            JADWAL.forEach(([k]) => { isian[k] = { ...f[k] }; });
            Object.assign(isian, { jenis: f.jenisPengadaan[0].jenisPengadaan, metode: f.rencanaMetodePemilihan, asalDana: f.sumberDana[0].asalDana,
                                   komponen: f.sumberDana[0].komponen, lokasi: f.lokasiPekerjaan[0] });
            return { key: u.key, dana: u.dana, pagu: u.pagu, cara: u.cara, nama: u.nama, isian };
        });
        if (!paket.length) return;
        const isi = { jenis: TITIP_JENIS, versi: 1, satker: ctx.satkerKode, tahun: ctx.tahun, rka: state.file ? state.file.name : '', dibuat: new Date().toISOString(), paket };
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([JSON.stringify(isi, null, 1)], { type: 'application/json' }));
        a.download = `Usulan_Paket_${ctx.satkerKode}_TA${ctx.tahun}_${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
        toast(`${paket.length} usulan diunduh. Serahkan berkasnya ke PPK bersama file RKA yang sama.`);
    }

    function pilihTitipan() {
        const i = document.createElement('input');
        i.type = 'file'; i.accept = '.json';
        i.addEventListener('change', async () => {
            const f = i.files && i.files[0];
            if (!f) return;
            try {
                const { pasang, lewat, luar } = pasangTitipan(f.size > 2097152 ? '' : await f.text());
                sync.nwBerkas = { bad: !!lewat || !pasang, msg: `${pasang} usulan dari berkas KPA terpasang.${pasang ? ' Periksa isiannya satu per satu, lalu simpan.' : ''}` +
                    (luar ? ` ${luar} usulan berada di komponen yang belum didelegasikan ke akun ini; serahkan ke PPK komponen itu.` : '') +
                    (lewat ? ` ${lewat} usulan tidak dipasang karena tidak cocok dengan usulan dari file RKA ini (MAK, sumber dana, atau pagunya berbeda, atau paketnya sudah ada).` : '') };
            } catch (e) { sync.nwBerkas = { bad: true, msg: e.message }; }
            renderSync();
        });
        i.click();
    }

    function pasangTitipan(teks) {
        let d = null;
        try { d = JSON.parse(teks); } catch (e) { /* ditolak di bawah */ }
        if (!d || d.jenis !== TITIP_JENIS || d.versi !== 1 || !Array.isArray(d.paket)) throw new Error('Berkas ini tidak dikenali sebagai usulan paket dari SYNC RKA.');
        if (String(d.satker) !== ctx.satkerKode) throw new Error(`Berkas ini untuk satker ${String(d.satker).slice(0, 12)}, sedangkan yang login satker ${ctx.satkerKode}.`);
        if (Number(d.tahun) !== Number(ctx.tahun)) throw new Error(`Berkas ini untuk TA ${Number(d.tahun) || '?'}, sedangkan yang dibuka TA ${ctx.tahun}.`);
        const n = sync.nw, paket = d.paket.slice(0, 500).filter(p => p && p.isian && typeof p.isian === 'object');
        paket.forEach(p => { if (p.cara === 'item' || p.cara === 'akun') sync.nwCara.set(String(p.key), p.cara); });
        nwHitung();
        const dipakai = new Set();
        let luar = 0;
        const sama = (p) => (u) => !dipakai.has(u.id) && u.key === p.key && u.dana === p.dana && u.pagu === p.pagu;
        for (const p of paket) {
            const calon = n.hasil.usulan.filter(sama(p));
            const u = calon.find(x => x.nama === p.nama) || (calon.length === 1 ? calon[0] : null);
            if (!u) { if (n.hasil.luar.some(sama(p))) luar++; continue; }
            dipakai.add(u.id);
            sync.nwIsi.set(u.id, isianTitipan(u, p.isian, n.acuan));
        }
        return { pasang: dipakai.size, luar, lewat: d.paket.length - dipakai.size - luar };
    }

    function isianTitipan(u, x, acuan) {
        const f = isianBaru(u, acuan);
        const ada = (list, v) => (list.some(q => q.id === String(v)) ? String(v) : '');
        TITIP_TEKS.forEach(k => { if (typeof x[k] === 'string') f[k] = x[k].slice(0, 4000); });
        TITIP_TANDA.forEach(k => { if (typeof x[k] === 'boolean') f[k] = x[k]; });
        JADWAL.forEach(([k]) => ['awal', 'akhir'].forEach(b => { const v = x[k] && x[k][b]; f[k][b] = typeof v === 'string' && YM.test(v) ? v : ''; }));
        f.jenisPengadaan[0].jenisPengadaan = ada(acuan.jenis, x.jenis);
        f.rencanaMetodePemilihan = f.pengadaanDikecualikan ? '' : ada(acuan.metode, x.metode);
        f.sumberDana[0].asalDana = ada(acuan.dana, x.asalDana);
        f.sumberDana[0].komponen = ada(komponenBaru(acuan, u.key).opsi || [], x.komponen) || f.sumberDana[0].komponen;
        const w = (q) => (q && /^\d{1,9}$/.test(String(q.id)) ? { id: String(q.id), name: String(q.name || '').slice(0, 100) } : null);
        const prov = w(x.lokasi && x.lokasi.provinsi), kab = w(x.lokasi && x.lokasi.kabupaten);
        if (prov && kab) { pasangLokasi(f, { provinsi: prov, kabupaten: kab, detailLokasi: String(x.lokasi.detailLokasi || '').slice(0, MAKS_TEKS) }); f._ubah.add('lokasi'); }
        // Yang sudah diisi KPA tidak ditimpa isian bersama; yang kosong mengikutinya.
        JADWAL.forEach(([k]) => { if (f[k].awal || f[k].akhir) f._ubah.add(k); });
        if (f.sumberDana[0].asalDana) f._ubah.add('asalDana');
        if (f.sumberDana[0].komponen) f._ubah.add('komponen');
        if (f.alasanMenggunakanAturanPbjp) f._ubah.add('alasanMenggunakanAturanPbjp');
        ikutBersama(u, f, acuan, sync.nwSama);
        f._berkas = true;
        return f;
    }
