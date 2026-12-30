
    // ════════════════════════════════════════════════════ MENYIMPAN KE SIRUP ══
    // Mutasi hanya dikirim dari tombol "Simpan ke SiRUP" yang diklik pengguna
    // sendiri setelah melihat perubahan sebelum → sesudah. Satu klik = satu
    // rangkaian mutasi, tanpa pengulangan otomatis. Bentuk input meniru kode
    // halaman SiRUP sendiri (formulir revisi paket, PKKR, Struktur Anggaran).
    const MUT_URL = GQL_URL;
    const REAL_ERR = 'fragment SrxRealErr on RealizationValidationError { reqId errorCode: code message action violations ' +
        'realization { minimumPagu unavailableMessage isUsed realizationValue summary } }';
    const MUT = {
        RupRevisePaketPenyedia:
            'mutation RupRevisePaketPenyedia($input: RevisePaketPenyediaInput!, $withRealization: Boolean! = false) { ' +
            'rupRevisePaketPenyedia(input: $input) { __typename ... on RevisePaketPenyediaResponse { paketId kodeRup nama status ' +
            'sourcePaketId sourceStatus totalPagu message announceReminder @include(if: $withRealization) } ' +
            '...SrxRealErr @include(if: $withRealization) ... on GenericError { code message reqId } } } ' + REAL_ERR,
        RupInisiasiRevisiPaketBatal:
            'mutation RupInisiasiRevisiPaketBatal($input: InisiasiRevisiPaketBatalInput!, $withRealization: Boolean! = false) { ' +
            'rupInisiasiRevisiPaketBatal(input: $input) { __typename ... on InisiasiRevisiPaketBatalResponse { paketId namaPaket ' +
            'jenisRevisi status pdsIds } ...SrxRealErr @include(if: $withRealization) ... on GenericError { code message reqId } } } ' + REAL_ERR,
        RupUpdateManualStrukturAnggaran:
            'mutation RupUpdateManualStrukturAnggaran($input: RupUpdateManualStrukturAnggaranInput!) { ' +
            'rupUpdateManualStrukturAnggaran(input: $input) { __typename ... on RupUpdateManualStrukturAnggaranResponse { success message ' +
            'data { __typename ... on RekapStrukturAnggaranPusat { belanjaBarjas belanjaModal belanjaSosial belanjaHibah belanjaLainnya ' +
            'totalBelanjaPengadaan lastUpdated isEditable } } } ... on GenericError { code message reqId } } }',
        RupCreatePaketPenyedia:
            'mutation RupCreatePaketPenyedia($input: CreatePaketPenyediaInput!) { rupCreatePaketPenyedia(input: $input) { __typename ' +
            '... on CreatePaketPenyediaResponse { id kodeRup nama status sumber totalPagu } ... on GenericError { code message reqId } } }',
        RupCreateProgram: 'mutation RupCreateProgram($input: ProgramInput!) { rupCreateProgram(input: $input) { __typename ... on Program { id } ... on GenericError { code message reqId } } }',
        RupUpdateProgram: 'mutation RupUpdateProgram($input: ProgramUpdateInput!) { rupUpdateProgram(input: $input) { __typename ... on Program { id } ... on GenericError { code message reqId } } }',
        RupRevisePaketPenyediaSatuKeBanyak: 'mutation RupRevisePaketPenyediaSatuKeBanyak($input: RevisePaketPenyediaSatuKeBanyakInput!, $withRealization: Boolean! = false) { ' +
            'rupRevisePaketPenyediaSatuKeBanyak(input: $input) { __typename ... on RevisePaketPenyediaSatuKeBanyakResponse { pakets { paketId kodeRup nama status totalPagu } ' +
            'sourcePaketId sourceStatus message announceReminder @include(if: $withRealization) } ' +
            '... on RealizationValidationError { reqId code message action violations realization { minimumPagu unavailableMessage isUsed summary } } ... on GenericError { code message reqId } } }',
        RupCreateKegiatan: 'mutation RupCreateKegiatan($input: KegiatanInput!) { rupCreateKegiatan(input: $input) { __typename ... on Kegiatan { id } ... on GenericError { code message reqId } } }',
        RupUpdateKegiatan: 'mutation RupUpdateKegiatan($input: KegiatanUpdateInput!) { rupUpdateKegiatan(input: $input) { __typename ... on Kegiatan { id } ... on GenericError { code message reqId } } }',
        RupCreateNodeKL: 'mutation RupCreateNodeKL($input: NodeKLInput!) { rupCreateNodeKL(input: $input) { __typename ... on NodeKL { id } ... on GenericError { code message reqId } } }',
        RupUpdateNodeKL: 'mutation RupUpdateNodeKL($input: NodeKLUpdateInput!) { rupUpdateNodeKL(input: $input) { __typename ... on NodeKL { id } ... on GenericError { code message reqId } } }'
    };
    const MUT_FIELD = name => name.charAt(0).toLowerCase() + name.slice(1);
    // Jenis balasan sukses per mutasi (sama dengan yang diminta halaman SiRUP).
    const MUT_OK = {
        RupRevisePaketPenyedia: 'RevisePaketPenyediaResponse', RupInisiasiRevisiPaketBatal: 'InisiasiRevisiPaketBatalResponse',
        RupUpdateManualStrukturAnggaran: 'RupUpdateManualStrukturAnggaranResponse', RupCreatePaketPenyedia: 'CreatePaketPenyediaResponse',
        RupRevisePaketPenyediaSatuKeBanyak: 'RevisePaketPenyediaSatuKeBanyakResponse',
        RupCreateProgram: 'Program', RupUpdateProgram: 'Program', RupCreateKegiatan: 'Kegiatan', RupUpdateKegiatan: 'Kegiatan',
        RupCreateNodeKL: 'NodeKL', RupUpdateNodeKL: 'NodeKL'
    };

    // Penolakan yang jelas terjadi sebelum apa pun tersimpan; galat lain berarti hasilnya tidak diketahui.
    const tolak = (msg) => Object.assign(new Error(msg), { pasti: true });

    // Hanya klik asli pengguna (event.isTrusted) yang boleh mengirim mutasi.
    async function sendMutation(name, variables, ev) {
        if (!ev || ev.isTrusted !== true) throw tolak('Penyimpanan hanya bisa dari klik tombol oleh pengguna.');
        const query = MUT[name];
        if (!query) throw new Error('Mutasi ' + name + ' tidak dikenal skrip ini.');
        const field = MUT_FIELD(name);
        let res;
        try {
            res = await fetch(MUT_URL, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json', 'accept': 'application/graphql-response+json, application/json' },
                body: JSON.stringify({ operationName: name, query, variables })
            });
        } catch (e) {
            throw new Error('Tidak tersambung ke SiRUP (' + e.message + '). Status penyimpanan tidak diketahui: periksa di SiRUP sebelum mengulang.');
        }
        if (res.status === 401 || res.status === 403) throw Object.assign(tolak(ERR_SESSION), { umum: true });
        // Mutasi tidak pernah diulang otomatis; 429 ditolak sebelum diproses SiRUP.
        if (res.status === 429) {
            catat429(res);
            throw Object.assign(tolak('Belum tersimpan: SiRUP sedang membatasi jumlah permintaan (HTTP 429). Tunggu satu-dua menit, lalu tekan Simpan ke SiRUP lagi.'), { umum: true });
        }
        const text = await res.text();
        let json;
        try { json = JSON.parse(text); } catch (e) {
            throw new Error(`Balasan SiRUP bukan JSON (HTTP ${res.status}). Periksa di SiRUP apakah perubahan tersimpan.`);
        }
        const node = json && json.data ? json.data[field] : null;
        if (!node) {
            const msg = ((json && json.errors) || []).map(e => e.message).join('; ') || ('HTTP ' + res.status);
            throw new Error('SiRUP menolak: ' + msg);
        }
        if (node.__typename === 'GenericError') throw tolak(node.message + (node.code ? ` [${node.code}]` : ''));
        if (node.__typename === 'RealizationValidationError') {
            const r = node.realization || {};
            const extra = [r.unavailableMessage, r.minimumPagu != null ? 'pagu minimal ' + rpTxt(r.minimumPagu) : '',
                           (node.violations || []).join('; ')].filter(Boolean).join(' · ');
            throw tolak((node.message || 'Ditolak oleh pemeriksaan realisasi') + (extra ? ' (' + extra + ')' : ''));
        }
        if (node.__typename !== MUT_OK[name]) {
            throw new Error(`Balasan SiRUP tidak dikenali (${node.__typename || 'tanpa jenis'}). Periksa di SiRUP apakah perubahan tersimpan sebelum mengulang.`);
        }
        if (name === 'RupUpdateManualStrukturAnggaran' && node.success !== true) throw new Error('SiRUP menolak: ' + (node.message || 'tanpa keterangan'));
        if (name === 'RupCreatePaketPenyedia' && !node.id) throw new Error('SiRUP tidak mengembalikan kode paket baru. Periksa daftar Draft di SiRUP sebelum mengulang.');
        if (/^RupCreate/.test(name) && !node.id) throw new Error('SiRUP tidak mengembalikan id node baru. Periksa PKKR di SiRUP sebelum mengulang.');
        if (/^RupUpdate(Program|Kegiatan|NodeKL)$/.test(name) && !node.id) throw new Error('Balasan SiRUP tanpa id node. Periksa PKKR di SiRUP sebelum mengulang.');
        return node;
    }

    // ─── Paket: batal & revisi 1→1 ──────────────────────────────────────────
    const Q_FORM_DETAIL =
        'query RupPaketPenyediaFormDetail($input: PaketPenyediaDetailInput!) { rupPaketPenyediaDetail(input: $input) { ' +
        '__typename ... on PaketPenyediaDetail { id nama tahunAnggaran volume uraian spesifikasi isPdn isUmk alasanBukanUmkm ' +
        'intervalUmkm isPradipa noRenja sppEkonomi sppSosial sppLingkungan pengadaanDikecualikan alasanPengadaanDikecualikan ' +
        'jadwalKebutuhanMulai jadwalKebutuhanAkhir jadwalMulai jadwalAkhir jadwalPemilihanMulai jadwalPemilihanAkhir ' +
        'kodeRupTahunPertama nomorKontrak izinTahunJamak tahunPertama satuanKerja { name } metode { id } ' +
        'lokasi { idProvinsi provinsi idKabupaten kabupaten detilLokasi } ' +
        'anggaran { id mak pagu tahunAnggaranDana komponen { id name sumberData } sumberDana { id } danaApbn { id name } } ' +
        'jenisPengadaan { jenis pagu } } ' + GENERIC + ' } }';
    const Q_JENIS = 'query RupJenisPengadaans($input: RupJenisPengadaanListInput!) { rupJenisPengadaans(input: $input) { ' +
        '__typename ... on RupListResponse { items { id name } } ' + GENERIC + ' } }';
    const Q_BLU = 'query RupIsSatkerBlu { rupIsSatkerBlu }';
    let jenisIdCache = null, bluCache = null;

    // MAK pendek K/L seperti formulir SiRUP: 8 karakter alfanumerik terakhir
    // → "XX.NNNNNN" (sub komponen + akun).
    function shortMakKL(full) {
        const a = String(full || '');
        let n = a.length, t = 0;
        while (n > 0 && t < 8) { n -= 1; if (/[a-zA-Z0-9]/.test(a.charAt(n))) t += 1; }
        const s = a.slice(n).replace(/[^a-zA-Z0-9]/g, '');
        const head = s.slice(0, 2), tail = s.slice(2).replace(/\D/g, '').slice(0, 6);
        return tail ? `${head}.${tail}` : head;
    }
    const ym = v => (v ? String(v).slice(0, 7) : '');

    // Salinan transform halaman revisi: detail paket → nilai formulir.
    function formFromDetail(d, jenisId) {
        const metode = d.metode && d.metode.id && d.metode.id !== '0' ? d.metode.id : '';
        return {
            tahunAnggaran: String(d.tahunAnggaran), isMultiYear: false, isPpkRequired: false, idPpk: '',
            namaPaket: d.nama, izinTahunJamak: d.izinTahunJamak ?? '',
            lokasiPekerjaan: (d.lokasi || []).map(l => ({ provinsi: { id: String(l.idProvinsi), name: l.provinsi },
                kabupaten: { id: String(l.idKabupaten), name: l.kabupaten }, detailLokasi: l.detilLokasi ?? '' })),
            volumePekerjaan: d.volume, uraianPekerjaan: d.uraian, spesifikasiPekerjaan: d.spesifikasi,
            isPraDipa: d.isPradipa, noRenja: d.noRenja ?? '',
            sumberDana: (d.anggaran || []).map(a => ({ sumberDana: a.sumberDana && a.sumberDana.id, asalDana: (a.danaApbn && a.danaApbn.id) ?? '',
                mak: shortMakKL(a.mak ?? ''), komponen: (a.komponen && a.komponen.id) ?? '', pagu: a.pagu, _full: a.mak || '' })),
            jenisPengadaan: (d.jenisPengadaan || []).map(j => ({ jenisPengadaan: jenisId[j.jenis] ?? '', jumlahPagu: j.pagu, _nama: j.jenis })),
            produkDalamNegeri: d.isPdn, usahaKecilKoperasi: d.isUmk, alasanUsahaKecil: d.isUmk ? '' : d.alasanBukanUmkm ?? '',
            perkiraanPersentaseUsahaKecil: d.intervalUmkm != null ? String(d.intervalUmkm) : '',
            aspekEkonomi: d.sppEkonomi, aspekSosial: d.sppSosial, aspekLingkungan: d.sppLingkungan,
            pengadaanDikecualikan: d.pengadaanDikecualikan ?? (!metode && undefined),
            rencanaMetodePemilihan: metode, isSatkerBlu: false,
            alasanMenggunakanAturanPbjp: d.pengadaanDikecualikan ? '' : d.alasanPengadaanDikecualikan ?? '',
            jadwalPemanfaatan: { awal: ym(d.jadwalKebutuhanMulai), akhir: ym(d.jadwalKebutuhanAkhir) },
            jadwalKontrak: { awal: ym(d.jadwalMulai), akhir: ym(d.jadwalAkhir) },
            jadwalPemilihan: { awal: ym(d.jadwalPemilihanMulai), akhir: ym(d.jadwalPemilihanAkhir) }
        };
    }

    // Salinan transform formulir → input mutasi, lalu kolom yang dibuang
    // halaman sebelum rupRevisePaketPenyedia.
    function reviseInputFromForm(a) {
        const n = a.usahaKecilKoperasi, s = a.pengadaanDikecualikan;
        const out = {
            nama: a.namaPaket,
            volumePekerjaan: a.volumePekerjaan, uraianPekerjaan: a.uraianPekerjaan, spesifikasiPekerjaan: a.spesifikasiPekerjaan,
            praDipaDpa: a.isPraDipa,
            ...(a.isPraDipa && a.noRenja ? { noRenja: a.noRenja } : {}),
            lokasi: a.lokasiPekerjaan.map(l => ({ provinsiId: l.provinsi.id, kabupatenKotaId: l.kabupaten.id, detailLokasi: l.detailLokasi })),
            anggaran: a.sumberDana.map(e => ({ jenisSumberDanaId: e.sumberDana, ...(e.asalDana ? { asalDanaId: e.asalDana } : {}),
                komponenSubKegiatanId: e.komponen, mak: e.mak, pagu: e.pagu })),
            jenisPengadaan: a.jenisPengadaan.map(j => ({ jenisPengadaanId: j.jenisPengadaan, jumlahPagu: j.jumlahPagu })),
            produkDalamNegeri: a.produkDalamNegeri, usahaKecilKoperasi: n,
            ...(!n ? { alasanTidakUsahaKecilKoperasi: a.alasanUsahaKecil } : {}),
            sustainableProcurement: { ekonomi: a.aspekEkonomi, sosial: a.aspekSosial, lingkungan: a.aspekLingkungan },
            pengadaanDikecualikan: s,
            ...(!s ? { metodePemilihanId: a.rencanaMetodePemilihan } : {}),
            ...(!s && a.isSatkerBlu ? { alasanMenggunakanAturanPbjp: a.alasanMenggunakanAturanPbjp } : {}),
            jadwalPemanfaatan: a.jadwalPemanfaatan, jadwalPelaksanaanKontrak: a.jadwalKontrak, jadwalPemilihanPenyedia: a.jadwalPemilihan
        };
        return out;
    }

    // Id komponen PKKR untuk MAK tujuan. MAK yang masih di komponen yang sama
    // memakai id barisnya sendiri; pindah komponen hanya bila paket lain yang
    // terumumkan sudah memakai komponen itu dan idnya cuma satu.
    function komponenUntuk(newMak, line) {
        const seg = parseMak(newMak);
        if (!seg.complete || !line) return '';
        const k5 = seg.segs.slice(0, 5).join('.');
        if ((line.segs || []).slice(0, 5).join('.') === k5) return line.pkkrId || '';
        const ids = new Set();
        state.rup.forEach(q => q.lines.forEach(l => { if (l.pkkrId && l.segs.slice(0, 5).join('.') === k5) ids.add(l.pkkrId); }));
        return ids.size === 1 ? Array.from(ids)[0] : '';
    }
    const pindahMak = (c) => !!(c.newMak && c.newMak !== c.mak && !c.hapus);

    // Kenapa Terapkan tidak bisa langsung untuk usulan ini ('' = bisa).
    function writeBlockReason(p, act, r) {
        if (act === 'PEMBATALAN') return '';
        if (act !== 'SATU_KE_SATU') return 'Revisi 1→banyak belum bisa disimpan dari sini: lakukan di SiRUP.';
        if (p.jenis !== 'PENYEDIA') return 'Revisi paket swakelola belum bisa disimpan dari sini: lakukan di SiRUP.';
        if (!r || !r.changes.length) return 'Belum ada yang diubah.';
        // Sub komponen satu huruf ("A") tidak punya bentuk pendek yang pasti ("XX.NNNNNN").
        const keluar = new Set(r.changes.filter(c => c.hapus && c.L && c.L.line).map(c => c.L.line));
        const satu = p.lines.find(l => !keluar.has(l) && /\.[A-Za-z0-9]\.\d{6}$/.test(String(l.mak || '')));
        if (satu) return `MAK ${satu.mak} memakai kode sub komponen satu huruf, jadi tidak bisa dikirim dengan pasti dari sini. Revisi lewat formulir SiRUP.`;
        const mk = r.changes.find(c => pindahMak(c) && !komponenUntuk(c.newMak, c.L && c.L.line));
        if (mk) return `Komponen untuk MAK ${mk.newMak} belum dipakai paket lain, jadi idnya tidak diketahui tool. Batalkan pindah MAK, atau pilih komponennya di formulir SiRUP.`;
        if (r.newTotal <= 0) return 'Pagu baru nol: gunakan Batal.';
        return '';
    }

    // Isian paket menurut SiRUP saat ini, dalam bentuk formulir. Ditolak bila anggarannya
    // sudah berbeda dari yang ditampilkan panel.
    async function formTerbaru(p) {
        const [d, jl, blu] = await Promise.all([
            gql(Q_FORM_DETAIL, { input: { id: p.id, tahunAnggaran: p.tahun } }, 'rupPaketPenyediaDetail'),
            jenisIdCache ? Promise.resolve(null) : gql(Q_JENIS, { input: { pagination: { page: 1, perPage: 100 } } }, 'rupJenisPengadaans'),
            bluCache !== null ? Promise.resolve(null) : gql(Q_BLU, {}, 'rupIsSatkerBlu').catch(() => null)
        ]);
        if (jl) jenisIdCache = Object.fromEntries((jl.items || []).map(x => [x.name, x.id]));
        if (bluCache === null) bluCache = blu === true;
        if (d.izinTahunJamak || (d.tahunPertama && Number(d.tahunPertama) !== Number(d.tahunAnggaran))) {
            throw new Error('Paket tahun jamak: revisi lewat formulir SiRUP.');
        }
        // Paket di SiRUP harus sama dengan yang ditampilkan saat usulan dibuat.
        const now = (d.anggaran || []).map(a => `${a.mak}|${Math.round(+a.pagu || 0)}`).sort().join(';');
        const was = p.lines.map(l => `${l.mak}|${Math.round(+l.pagu || 0)}`).sort().join(';');
        if (now !== was) throw new Error('Anggaran paket ini di SiRUP sudah berubah sejak daftar dimuat. Muat ulang daftar paket, lalu periksa usulannya lagi.');
        const f = formFromDetail(d, jenisIdCache || {});
        if (f.jenisPengadaan.some(j => !j.jenisPengadaan)) throw new Error('Jenis pengadaan paket tidak dikenali. Revisi lewat formulir SiRUP.');
        f.isSatkerBlu = f.pengadaanDikecualikan === false ? bluCache : false;
        return f;
    }

    // Syarat formulir SiRUP untuk setiap baris anggaran yang dikirim.
    function periksaBaris(list) {
        for (const x of list) {
            if (!(+x.pagu >= 1)) throw new Error(`Baris ${x._full} bernilai Rp 0. SiRUP menolak pagu 0: isi pagunya atau keluarkan barisnya.`);
            const ps = parseMak(x._full);
            const expect = ps.complete ? `${ps.segs[5]}.${ps.segs[6]}` : '';
            if (!/^[A-Za-z0-9]{2}\.\d{6}$/.test(x.mak) || (expect && expect !== x.mak)) {
                throw new Error(`MAK ${x._full} tidak bisa diubah ke bentuk pendek SiRUP dengan pasti. Revisi lewat formulir SiRUP.`);
            }
            if (!x.komponen) throw new Error(`Baris ${x._full} tidak punya komponen PKKR. Revisi lewat formulir SiRUP.`);
        }
    }

    // Susun input revisi 1→1 dari data SiRUP terbaru + usulan tool.
    async function buildRevise(p, r, alasan) {
        const f = await formTerbaru(p);
        // Terapkan usulan pada baris anggaran (dicocokkan per MAK + pagu lama).
        const rows = f.sumberDana.map(x => Object.assign({}, x, { _hapus: false }));
        for (const c of r.changes) {
            const line = c.L && c.L.line;
            const sama = (x) => !x._used && x._full === (line ? line.mak : c.mak) &&
                Math.round(+x.pagu || 0) === Math.round(+(line ? line.pagu : c.old) || 0);
            let i = line && line.pkkrId ? rows.findIndex(x => sama(x) && String(x.komponen) === line.pkkrId) : -1;
            if (i < 0) i = rows.findIndex(sama);
            if (i < 0) throw new Error(`Baris ${c.mak} tidak ditemukan di paket SiRUP.`);
            rows[i]._used = true;
            if (c.hapus) { rows[i]._hapus = true; continue; }
            rows[i].pagu = Math.round(+c.neu);
            if (pindahMak(c)) {
                const kid = komponenUntuk(c.newMak, line);
                if (!kid) throw new Error(`Komponen untuk MAK ${c.newMak} tidak diketahui. Revisi lewat formulir SiRUP.`);
                rows[i].komponen = kid;
                rows[i].mak = shortMakKL(c.newMak);
                rows[i]._full = c.newMak;
            }
        }
        f.sumberDana = rows.filter(x => !x._hapus);
        if (!f.sumberDana.length) throw new Error('Semua baris anggaran dikeluarkan: gunakan Batal.');
        periksaBaris(f.sumberDana);
        const total = f.sumberDana.reduce((t, x) => t + (+x.pagu || 0), 0);
        if (Math.abs(total - r.newTotal) > 1) throw new Error('Jumlah pagu hasil susunan tidak sama dengan usulan. Revisi lewat formulir SiRUP.');
        const totalJenis = f.jenisPengadaan.reduce((t, j) => t + (+j.jumlahPagu || 0), 0);
        if (Math.abs(totalJenis - total) > 1) {
            if (f.jenisPengadaan.length !== 1) throw new Error('Paket punya lebih dari satu jenis pengadaan: pembagian pagu per jenis harus diisi di formulir SiRUP.');
            f.jenisPengadaan[0].jumlahPagu = total;
        }
        return { paketId: String(p.id), tahunAnggaran: Number(p.tahun), alasan: String(alasan || '').trim(), paket: reviseInputFromForm(f) };
    }

    // SiRUP mengirim status paket sebagai angka.
    const STATUS_PAKET = { 2: 'Final Draft', 3: 'Terumumkan', 11: 'Draft', 12: 'Draft', 31: 'Inisiasi Revisi', 41: 'Inisiasi Revisi',
                           42: 'Inisiasi Revisi', 43: 'Inisiasi Revisi', 51: 'Dibatalkan' };
    const namaStatus = (s) => STATUS_PAKET[s] || (s == null || s === '' ? 'tidak dikirim' : String(s));

    async function applyPaket(p, act, r, alasan, ev) {
        if (!String(alasan || '').trim()) throw new Error('Alasan revisi wajib diisi.');
        state.pilihan.delete(p.id);
        const pil = await ensurePilihan(p);
        const blocked = blockedReason(pil, act);
        if (blocked) throw new Error(blocked);
        await pastikanAkun();
        if (act === 'PEMBATALAN') {
            const input = { tahunAnggaran: Number(p.tahun), jenisPaket: p.jenis === 'PENYEDIA' ? 'PENYEDIA' : 'SWAKELOLA', paketId: String(p.id), alasan: String(alasan).trim() };
            const res = await sendMutation('RupInisiasiRevisiPaketBatal', { input, withRealization: true }, ev);
            const st = namaStatus(res.status);
            if (/batal/i.test(st)) return { msg: `Paket ${p.id} dibatalkan.`, hilang: true };
            if (/revisi|menunggu|approval|persetujuan/i.test(st)) return { msg: `Inisiasi pembatalan paket ${p.id} tercatat (status ${st}). Menunggu persetujuan PA/KPA.` };
            return { msg: `Pembatalan paket ${p.id} diterima SiRUP dengan status ${st}. Periksa di SiRUP apakah paketnya sudah batal.` };
        }
        const why = writeBlockReason(p, act, r);
        if (why) throw new Error(why);
        const input = await buildRevise(p, r, alasan);
        const res = await sendMutation('RupRevisePaketPenyedia', { input, withRealization: true }, ev);
        const ingat = typeof res.announceReminder === 'string' ? res.announceReminder.trim() : '';
        const id = res.paketId ? String(res.paketId) : '';
        const umum = Number(res.status) === 3;
        const inisiasi = /^Inisiasi/.test(namaStatus(res.status));          // revisi oleh PPK menunggu KPA
        return { id, umum: umum || inisiasi || !id ? '' : id,
                 msg: `Tersimpan. Paket ${p.id} menjadi ${id || '-'}, pagu ${rpTxt(res.totalPagu)}, status ${namaStatus(res.status)}.` +
                      (umum ? '' : inisiasi ? ' Revisi ini masih menunggu persetujuan KPA di SiRUP.' : ' Paket baru ini BELUM DIUMUMKAN: buka di SiRUP, centang "Umumkan Paket", lalu klik "Umumkan Paket Penyedia".') +
                      (ingat ? ' ' + ingat : '') };
    }

    // ─── Struktur Anggaran ──────────────────────────────────────────────────
    const SA_GROUPS = [
        { key: 'BARJAS', field: 'belanjaBarjas', label: 'Belanja Barang/Jasa (52)', test: a => /^52/.test(a) },
        { key: 'MODAL', field: 'belanjaModal', label: 'Belanja Modal (53)', test: a => /^53/.test(a) },
        { key: 'BANSOS', field: 'belanjaSosial', label: 'Bantuan Sosial (57)', test: a => /^57/.test(a) },
        { key: 'HIBAH', field: 'belanjaHibah', label: 'Hibah (56)', test: a => /^56/.test(a) },
        { key: 'LAINNYA', field: 'belanjaLainnya', label: 'Lainnya (54, 55, 58)', test: a => /^5[458]/.test(a) }
    ];
    const Q_REKAP_SA = 'query RupRekapStrukturAnggaran($input: RupRekapStrukturAnggaranInput!) { rupRekapStrukturAnggaran(input: $input) { ' +
        '__typename ... on RupRekapStrukturAnggaranResponse { data { __typename ... on RekapStrukturAnggaranPusat { ' +
        'tree { key amount children { key amount } } lastUpdated } } } ' + GENERIC + ' } }';

    async function loadStruktur(tahun) {
        const node = await gql(Q_REKAP_SA, { input: { tahunAnggaran: tahun, jenisRekap: 'PUSAT' } }, 'rupRekapStrukturAnggaran');
        const d = node.data || {};
        if (d.__typename !== 'RekapStrukturAnggaranPusat' || !d.tree) throw new Error('Struktur Anggaran K/L (pusat) tidak terbaca untuk TA ' + tahun + '.');
        const cur = {};
        for (const g of SA_GROUPS) {
            const c = (d.tree.children || []).find(x => x.key === g.key);
            cur[g.key] = c ? Number(c.amount) || 0 : 0;
        }
        return { cur, total: Number(d.tree.amount) || 0, lastUpdated: d.lastUpdated || null };
    }

    // Target = total pagu paket terumumkan per jenis belanja (akun MAK).
    function strukturFromRup(rup) {
        const out = { unread: 0, unreadPkgs: [], failPkgs: [], makPkgs: [] };
        SA_GROUPS.forEach(g => { out[g.key] = 0; });
        for (const p of rup) {
            if (p.detailError) { out.unread += p.total; out.unreadPkgs.push(p.id); out.failPkgs.push(p.id); continue; }
            for (const l of p.lines) {
                const akun = l.complete ? l.segs[6] : (l.segs.find(s => /^\d{6}$/.test(s)) || '');
                const g = SA_GROUPS.find(x => x.test(akun));
                if (g) out[g.key] += +l.pagu || 0;
                else {
                    out.unread += +l.pagu || 0;
                    if (!out.unreadPkgs.includes(p.id)) out.unreadPkgs.push(p.id);
                    if (!out.makPkgs.includes(p.id)) out.makPkgs.push(p.id);
                }
            }
        }
        return out;
    }

    async function applyStruktur(tahun, target, ev) {
        if (!target || target.unread > 0) throw new Error('Sebagian pagu paket belum bisa digolongkan per jenis belanja; Struktur Anggaran tidak disimpan.');
        const pusat = {};
        SA_GROUPS.forEach(g => { pusat[g.field] = Math.round(target[g.key] || 0); });
        await pastikanAkun(true);
        const res = await sendMutation('RupUpdateManualStrukturAnggaran', { input: { tahunAnggaran: Number(tahun), pusat } }, ev);
        if (res.success === false) throw new Error(res.message || 'Struktur Anggaran gagal diperbarui.');
        return res.message || 'Struktur Anggaran berhasil diperbarui.';
    }

    // ─── PKKR ───────────────────────────────────────────────────────────────
    // Level K/L: Program › Kegiatan › KRO › RO › Komponen › Sub komponen.
    // Node Integrasi (SAKTI) terkunci; yang disesuaikan hanya node Manual.
    const PK_LEVELS = ['program', 'kegiatan', 'KRO', 'RINCIAN_OUTPUT', 'KOMPONEN', 'SUB_KOMPONEN'];
    const PK_LABEL = { program: 'Program', kegiatan: 'Kegiatan', KRO: 'KRO', RINCIAN_OUTPUT: 'RO', KOMPONEN: 'Komponen', SUB_KOMPONEN: 'Sub komponen' };
    const PK_PERS = 'ppk { id name } adminRup { id name }';
    const Q_PK = {
        program: 'query RupPrograms($input: ProgramListInput!) { rupPrograms(input: $input) { __typename ... on ProgramListResponse { ' +
            'items { id tahunAnggaran nama kode pagu sumberData } total perPage currentPage lastPage } ' + GENERIC + ' } }',
        kegiatan: 'query RupKegiatans($input: KegiatanListInput!) { rupKegiatans(input: $input) { __typename ... on KegiatanListResponse { ' +
            `items { id idProgram tahunAnggaran nama kode pagu sumberData ${PK_PERS} } total perPage currentPage lastPage } ` + GENERIC + ' } }',
        node: 'query RupNodeKLs($input: NodeKLListInput!) { rupNodeKLs(input: $input) { __typename ... on NodeKLListResponse { ' +
            `items { id level idInduk tahunAnggaran nama kode kodeKomplit pagu sumberData ${PK_PERS} } total perPage currentPage lastPage } ` + GENERIC + ' } }'
    };
    const PK_SORT = { field: 'AUDIT_UPDATE', direction: 'DESCENDING' };
    const TOL_PK = 1000;

    // Baca PKKR, hanya cabang yang kodenya ada di RKA (cabang lain cukup dicatat).
    async function crawlPkkr(tahun, rka, onProgress) {
        const nodes = new Map();             // key -> { manual, integrasi }
        const put = (key, n) => {
            const slot = nodes.get(key) || { manual: null, integrasi: null };
            if (n.sumberData === 'INTEGRASI') slot.integrasi = n; else slot.manual = n;
            nodes.set(key, slot);
        };
        const wrap = (it, lvlIdx, parentKey, parent) => ({
            id: String(it.id), kode: String(it.kode || '').trim(), nama: it.nama || '', pagu: +it.pagu || 0, sumberData: it.sumberData,
            level: PK_LEVELS[lvlIdx], lvl: lvlIdx, key: parentKey ? `${parentKey}.${lvlIdx === 5 ? padSub(it.kode) : String(it.kode || '').trim()}` : String(it.kode || '').trim(),
            parentId: parent ? parent.id : null, parentDelegasi: parent ? parent.delegasiId : null,
            delegasiId: (it.ppk || it.adminRup) ? String((it.ppk || it.adminRup).id) : null
        });
        let calls = 0;
        const list = async (lvlIdx, parent) => {
            calls++;
            if (onProgress && calls % 5 === 0) onProgress(`Membaca PKKR… (${calls} daftar)`);
            const filter = { tahunAnggaran: tahun };
            let q, field;
            if (lvlIdx === 0) { q = Q_PK.program; field = 'rupPrograms'; }
            else if (lvlIdx === 1) { q = Q_PK.kegiatan; field = 'rupKegiatans'; filter.idProgram = parent.id; }
            else { q = Q_PK.node; field = 'rupNodeKLs'; filter.level = PK_LEVELS[lvlIdx]; filter.idInduk = parent.id; }
            const items = await gqlAllPages(q, field, { filter, sort: PK_SORT }, 100);
            return items.map(it => wrap(it, lvlIdx, parent ? parent.key : '', parent));
        };
        let frontier = await list(0, null);
        for (let lvl = 0; lvl < PK_LEVELS.length; lvl++) {
            frontier.forEach(n => put(n.key, n));
            if (lvl === PK_LEVELS.length - 1) break;
            const go = frontier.filter(n => rka.byKey.has(n.key));
            const kids = await mapConcurrent(go, 4, n => list(lvl + 1, n));
            if (kids.failures && kids.failures.length) throw new Error(`${kids.failures.length} daftar PKKR gagal dibaca. Ulangi.`);
            frontier = [].concat(...kids.filter(Boolean));
        }
        return nodes;
    }

    // Rencana: node Manual yang pagunya beda dari RKA diubah; sub komponen
    // berisi pengadaan yang belum ada di PKKR dibuatkan rantai Manual (salinan
    // node Integrasi di atasnya bila perlu, seperti "Program DL (Manual)").
    function planPkkr(rka, nodes) {
        const LV = { program: 0, kegiatan: 1, kro: 2, ro: 3, komponen: 4, sub: 5 };
        const rkaNode = new Map();           // key -> { lvl, pagu, uraian, pengadaan }
        for (const r of rka.rows) {
            if (!(r.kind in LV)) continue;
            rkaNode.set(r.key, { key: r.key, lvl: LV[r.kind], pagu: Number(r.pagu) || 0, uraian: r.uraian || '', pengadaan: 0 });
        }
        // pagu sub komponen = jumlah akun di bawahnya bila kosong; pengadaan = jumlah paguPengadaan akun
        const akunSum = new Map();
        for (const r of rka.rows) {
            if (r.kind !== 'akun') continue;
            const pk = r.key.split('.').slice(0, -1).join('.');
            const s = rkaNode.get(pk);
            if (!s) continue;
            akunSum.set(pk, (akunSum.get(pk) || 0) + (Number(r.pagu) || 0));
            s.pengadaan += Number(r.paguPengadaan) || 0;
        }
        for (const s of rkaNode.values()) if (s.lvl === 5 && !s.pagu && akunSum.get(s.key)) s.pagu = akunSum.get(s.key);

        // Pohon Manual yang diinginkan = Manual yang ada + yang akan dibuat.
        const desired = new Map();           // key -> { key, lvl, existing, create, salinan, integrasi, kode, nama }
        for (const [key, slot] of nodes) {
            if (slot.manual) desired.set(key, { key, lvl: slot.manual.lvl, existing: slot.manual, create: false,
                salinan: !!slot.integrasi, integrasi: slot.integrasi });
        }
        const creates = [];
        for (const s of rkaNode.values()) {
            if (s.lvl !== 5 || s.pengadaan <= 0) continue;
            const slot = nodes.get(s.key);
            if (slot && (slot.manual || slot.integrasi)) continue;
            const parts = s.key.split('.');
            for (let i = 1; i <= parts.length; i++) {
                const k = parts.slice(0, i).join('.');
                if (desired.has(k)) continue;
                const sl = nodes.get(k) || {};
                const rn = rkaNode.get(k) || {};
                const integ = sl.integrasi || null;
                const baseNama = String((integ && integ.nama) || rn.uraian || k).replace(/\s*\(Manual\)\s*$/i, '').trim();
                const d = { key: k, lvl: i - 1, existing: null, create: true, salinan: !!integ, integrasi: integ,
                    kode: parts[i - 1], nama: integ && i <= 2 ? baseNama + ' (Manual)' : baseNama };
                desired.set(k, d);
                creates.push(d);
            }
        }
        const childrenOf = k => [...desired.values()].filter(d => d.lvl === k.split('.').length && d.key.startsWith(k + '.'));
        const memo = new Map();
        const target = d => {
            if (memo.has(d.key)) return memo.get(d.key);
            const rn = rkaNode.get(d.key);
            const kids = childrenOf(d.key);
            let v;
            if (d.salinan && kids.length) {
                v = 0;
                for (const c of kids) { const t = target(c); v += t != null ? t : (c.existing ? c.existing.pagu : 0); }
            } else if (d.salinan && d.lvl < 5 && !kids.length) v = d.existing ? d.existing.pagu : null;  // rantai belum lengkap
            else v = rn ? rn.pagu : null;
            memo.set(d.key, v);
            return v;
        };
        const steps = [], info = [];
        for (const d of desired.values()) {
            const t = target(d);
            if (d.create) { if (t != null && t > 0) steps.push({ op: 'create', d, pagu: t }); continue; }
            if (t == null) { info.push({ key: d.key, lvl: d.lvl, nama: d.existing.nama, pagu: d.existing.pagu, note: 'Node Manual tidak ada di RKA (dibiarkan)' }); continue; }
            if (Math.abs(d.existing.pagu - t) > TOL_PK) steps.push({ op: 'update', d, from: d.existing.pagu, pagu: t });
        }
        for (const [key, slot] of nodes) {
            if (!slot.integrasi || !rkaNode.has(key)) continue;
            const t = rkaNode.get(key).pagu;
            if (Math.abs(slot.integrasi.pagu - t) > TOL_PK) info.push({ key, lvl: slot.integrasi.lvl, nama: slot.integrasi.nama, pagu: slot.integrasi.pagu, rka: t, note: 'Integrasi (terkunci) beda dari RKA' });
        }
        // Turunkan dulu dari yang terdalam, lalu naikkan/buat dari yang teratas.
        const down = steps.filter(s => s.op === 'update' && s.pagu < s.from).sort((a, b) => b.d.lvl - a.d.lvl || a.d.key.localeCompare(b.d.key));
        const up = steps.filter(s => !(s.op === 'update' && s.pagu < s.from)).sort((a, b) => a.d.lvl - b.d.lvl || a.d.key.localeCompare(b.d.key));
        info.sort((a, b) => a.key.localeCompare(b.key));
        const manualIds = new Map(), manualDeleg = new Map();
        for (const [key, slot] of nodes) if (slot.manual) { manualIds.set(key, slot.manual.id); manualDeleg.set(key, slot.manual.delegasiId); }
        return { steps: down.concat(up), info, manualIds, manualDeleg, creates: creates.length };
    }

    // Jalankan rencana satu per satu; berhenti di kesalahan pertama.
    async function applyPkkrPlan(tahun, plan, ev, onStep) {
        await pastikanAkun(true);
        const idOf = new Map();               // key -> id node Manual (lama & baru)
        const delegOf = new Map();
        for (const s of plan.steps) {
            if (!s.d.existing) continue;
            idOf.set(s.d.key, s.d.existing.id);
            delegOf.set(s.d.key, s.d.existing.delegasiId);
        }
        const parentKey = k => k.split('.').slice(0, -1).join('.');
        const findId = k => idOf.get(k) || (plan.manualIds && plan.manualIds.get(k)) || null;
        const findDeleg = k => (delegOf.has(k) ? delegOf.get(k) : plan.manualDeleg && plan.manualDeleg.get(k)) || null;
        for (let i = 0; i < plan.steps.length; i++) {
            const s = plan.steps[i], d = s.d;
            onStep && onStep(i, 'run');
            const base = { kode: String(d.existing ? d.existing.kode : d.kode).trim(), nama: String(d.existing ? d.existing.nama : d.nama).trim(),
                           pagu: Math.round(s.pagu), tahunAnggaran: Number(tahun) };
            const pk = parentKey(d.key);
            const parentId = d.lvl > 0 ? findId(pk) : null;
            if (d.lvl > 0 && !parentId) throw new Error(`Induk ${pk} belum ada di PKKR Manual.`);
            const parentDeleg = d.lvl > 1 ? findDeleg(pk) : null;
            let name, input;
            if (s.op === 'update') {
                const alasanRevisi = { id: s.pagu > s.from ? '2' : '1' };
                if (d.lvl === 0) { name = 'RupUpdateProgram'; input = { ...base, id: d.existing.id, alasanRevisi }; }
                else {
                    const delegasi = { idPengguna: parentDeleg || d.existing.delegasiId || null };
                    if (d.lvl === 1) { name = 'RupUpdateKegiatan'; input = { ...base, id: d.existing.id, idProgram: parentId, alasanRevisi, delegasi }; }
                    else { name = 'RupUpdateNodeKL'; input = { ...base, id: d.existing.id, idInduk: parentId, level: PK_LEVELS[d.lvl], alasanRevisi, delegasi }; }
                }
            } else {
                const idPpk = parentDeleg || undefined;
                if (d.lvl === 0) { name = 'RupCreateProgram'; input = base; }
                else if (d.lvl === 1) { name = 'RupCreateKegiatan'; input = { ...base, idProgram: parentId, ...(idPpk ? { idPpk } : {}) }; }
                else { name = 'RupCreateNodeKL'; input = { ...base, idInduk: parentId, level: PK_LEVELS[d.lvl], ...(idPpk ? { idPpk } : {}) }; }
            }
            let res;
            try { res = await sendMutation(name, { input }, ev); }
            catch (e) { onStep && onStep(i, 'fail', e.message); throw new Error(`Langkah ${i + 1} (${PK_LABEL[PK_LEVELS[d.lvl]]} ${d.key}): ${e.message}`); }
            if (s.op === 'create') {
                if (!res.id) { onStep && onStep(i, 'fail', 'SiRUP tidak mengembalikan id'); throw new Error(`Langkah ${i + 1}: SiRUP tidak mengembalikan id node baru.`); }
                idOf.set(d.key, String(res.id));
                delegOf.set(d.key, parentDeleg || null);
            }
            onStep && onStep(i, 'ok');
        }
    }
