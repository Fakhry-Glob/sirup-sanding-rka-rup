// ==UserScript==
// @name         SiRUP Baru — Sanding RKA ↔ RUP (dua panel)
// @namespace    https://github.com/Fakhry-Glob/sirup-sanding-rka-rup
// @version      4.8.0
// @description  SYNC RKA untuk SiRUP baru (pengadaan.inaproc.id/sirup): jendela melayang berisi file RKA-K/L atau FA Detail SAKTI (Excel atau PDF) di kiri dan paket terumumkan di kanan. Arahkan kursor ke baris anggaran untuk menyaring paket terkait; tiap paket punya pop-up Adjust / Revisi 1→1 / 1→banyak / Batal; pagu per baris anggaran bisa diisi langsung di pop-up. Belanja RKA yang belum berpaket diusulkan sebagai paket baru: PPK menyimpannya sebagai Draft, KPA lewat revisi satu ke banyak atau menitipkan berkasnya ke PPK. Item non-pengadaan ditandai; listrik, telepon, dan air menurut pilihan PPK. Perubahan (batal, revisi, paket baru, PKKR, Struktur Anggaran) disimpan ke SiRUP hanya saat pengguna menekan Simpan ke SiRUP setelah memeriksa perubahan sebelum → sesudah.
// @author       Fakhry-Glob
// @match        https://pengadaan.inaproc.id/sirup
// @match        https://pengadaan.inaproc.id/sirup/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.3.0/exceljs.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js
// @homepageURL  https://github.com/Fakhry-Glob/sirup-sanding-rka-rup
// @updateURL    https://cdn.jsdelivr.net/gh/Fakhry-Glob/sirup-sanding-rka-rup@master/sirup_baru_sanding.user.js
// @downloadURL  https://cdn.jsdelivr.net/gh/Fakhry-Glob/sirup-sanding-rka-rup@master/sirup_baru_sanding.user.js
// @grant        none
// @noframes
// @run-at       document-idle
// ==/UserScript==

// Tampermonkey menjalankan @require dan skrip ini di dalam satu fungsi pembungkus. ExcelJS
// mengisi regeneratorRuntime dalam mode strict; tanpa deklarasi di bawah ia beralih ke
// Function(...), yang ditolak CSP SiRUP baru (tanpa 'unsafe-eval'), dan seluruh skrip berhenti.
// Deklarasi var ini terangkat ke awal fungsi pembungkus itu, jadi ExcelJS memakainya.
var regeneratorRuntime; // eslint-disable-line no-unused-vars

(function() {
    'use strict';

    // ═════════════════════════════════════════════════════════ KONFIGURASI ══
    const APP_TITLE = 'SYNC RKA';
    const APP_VERSION = '4.8.0';

    // SiRUP baru (Next.js) mengambil seluruh datanya dari satu endpoint GraphQL.
    // Script membaca lewat QUERY. Data baru berubah ketika pengguna sendiri menekan
    // "Simpan ke SiRUP" setelah memeriksa perubahan sebelum → sesudah.
    const GQL_URL = '/sirup/graphql';
    const PER_PAGE_PAKET = 500;   // batas server: "perPage maksimal 500"
    const CONCURRENCY = 5;        // detail paket ditarik paralel, jangan berlebihan
    const HOVER_DELAY = 140;      // ms; kursor yang sekadar lewat tidak mengganti filter

    const ctx = {
        tahun: new Date().getFullYear(),
        tahunHalaman: null,       // tahun yang sedang dipilih di menu "Pilih Tahun" SiRUP
        tahunAktif: [],
        idSatker: '',
        satkerKode: '',
        satkerName: '',
        role: '',
        ppk: { listrik: 'P', telepon: 'P', air: 'P' }   // pilihan PPK per satker, lihat muatPilihanPpk
    };

    // Keadaan tampilan dua panel.
    const state = {
        rka: null,                // hasil parse file (lihat buildRka)
        file: null,
        fileNote: '',
        yearConfirmed: false,     // tahun file tak terbaca, tetapi pengguna sudah memastikan
        rup: [],                  // paket terumumkan + baris anggarannya
        belum: [],                // paket Final Draft: aktif, tetapi belum diumumkan
        idLain: new Set(),        // id paket terumumkan satker yang tidak ada di daftar kelola akun ini
        lainGagal: '',            // daftar publik paket satker gagal dibaca
        lain: [],                 // baris daftar paket Draft / sedang direvisi (tanpa rincian)
        idAda: new Set(),         // semua id paket yang ada saat daftar dimuat
        rupTahun: null,
        rupLoading: false,
        rupError: '',
        rupToken: 0,
        analysis: null,           // hasil analyze(rka, rup)
        focus: -1,                // indeks baris kiri yang sedang jadi filter
        recFilter: '',            // filter kartu menurut jenis usulan (mode semua paket)
        pilihan: new Map(),       // id paket -> hasil rupPilihanRevisiPaket*
    };

    // ════════════════════════════════════════════════════════════ UTILITAS ══
    function esc(v) {
        return String(v == null ? '' : v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // SiRUP selalu menulis kode sub komponen dua karakter ("0A"), sedangkan RKAKL
    // sebagian satker satu huruf ("A"). Keduanya sub komponen yang sama.
    const padSub = (s) => { const t = String(s == null ? '' : s).trim(); return t.length === 1 ? '0' + t : t; };

    function rpTxt(n) {
        return 'Rp ' + Math.round(Number(n) || 0).toLocaleString('id-ID');
    }

    function numTxt(n) {
        return (typeof n === 'number' && isFinite(n)) ? Math.round(n).toLocaleString('id-ID') : '';
    }

    function signedRp(n) {
        const v = Math.round(Number(n) || 0);
        return (v > 0 ? '+' : v < 0 ? '−' : '') + 'Rp ' + Math.abs(v).toLocaleString('id-ID');
    }

    function fmtBytes(n) {
        return n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
    }

    // Nama file unduhan per satker diawali kode satker: "123456 - NAMA SATKER ... .xlsx" (atau .pdf).
    function kodeFromName(name) {
        const m = String(name || '').match(/(?:^|[\\/])\s*(\d{6})(?=\D|$)/);
        return m ? m[1] : '';
    }

    // Tahun anggaran hanya tercantum di nama folder/file ("RKAKL_TA2027_per_satker").
    function tahunFromPath(p) {
        const m = String(p || '').match(/TA[\s_-]?(20\d{2})/i);
        return m ? parseInt(m[1], 10) : null;
    }

    async function mapConcurrent(items, concurrency, fn) {
        const results = new Array(items.length);
        const failures = [];
        let next = 0;
        async function worker() {
            while (next < items.length) {
                const i = next++;
                try {
                    results[i] = await fn(items[i], i);
                } catch (err) {
                    results[i] = null;
                    failures.push({ index: i, item: items[i], err });
                }
            }
        }
        const n = Math.max(1, Math.min(concurrency, items.length));
        await Promise.all(Array.from({ length: n }, worker));
        results.failures = failures;
        return results;
    }

    async function copyText(t) {
        try {
            await navigator.clipboard.writeText(String(t));
            return true;
        } catch (e) {
            try {
                const ta = document.createElement('textarea');
                ta.value = String(t);
                ta.style.cssText = 'position:fixed;left:-9999px;top:0';
                document.body.appendChild(ta);
                ta.select();
                const ok = document.execCommand('copy');
                ta.remove();
                return ok;
            } catch (e2) { return false; }
        }
    }

    // ════════════════════════════════════════════════════════════ JARINGAN ══
    // Semua permintaan memakai cookie sesi halaman SiRUP yang sedang terbuka.
    // Bentuk query mengikuti dokumen GraphQL milik aplikasi SiRUP sendiri.
    // Tidak ada satu pun "mutation" di daftar ini.
    const ERR_SESSION = 'Sesi login SiRUP sudah habis atau tidak sah. Muat ulang halaman SiRUP ' +
                        '(login ulang bila diminta), lalu buka panel ini lagi.';

    const GENERIC = '... on GenericError { code message reqId }';
    const Q = {
        userContext:
            'query rupUserContext($input: Int!) { rupUserContext(tahunAnggaran: $input) { __typename ' +
            '... on RupUserContext { idSatker jenisInstansi kodeKldi tahunAnggaran realRole ' +
            'tahunAktifSatker { ... on RupTahunAktifSatker { status tahunAktif tahunDefault } } } ' + GENERIC + ' } }',
        rkaInfo:
            'query rupGenerateRkaInfo($input: RupGenerateRkaInfoInput!) { rupGenerateRkaInfo(input: $input) { __typename ' +
            '... on RupGenerateRkaInfoResponse { info { kodeSatker namaSatker status sourceSystem lastSyncSuksesAt } } ' +
            GENERIC + ' } }',
        listPenyedia:
            'query RupKelolaPaketPenyedia($input: RupKelolaPaketPenyediaListInput!) { rupKelolaPaketPenyedia(input: $input) { ' +
            '__typename ... on RupKelolaPaketPenyediaListResponse { currentPage lastPage perPage total items { id nama ' +
            'kegiatan pagu waktu sumberDana aktif isFinal umumkan status } } ' + GENERIC + ' } }',
        listSwakelola:
            'query RupKelolaPaketSwakelola($input: RupKelolaPaketSwakelolaListInput!) { rupKelolaPaketSwakelola(input: $input) { ' +
            '__typename ... on RupKelolaPaketSwakelolaListResponse { currentPage lastPage perPage total items { id nama ' +
            'kegiatan pagu waktu sumberDana aktif isFinal umumkan status tipe } } ' + GENERIC + ' } }',
        detailPenyedia:
            'query RupPaketPenyediaDetail($input: PaketPenyediaDetailInput!) { rupPaketPenyediaDetail(input: $input) { ' +
            '__typename ... on PaketPenyediaDetail { id status isAktif isFinalDraft isDiumumkan nama uraian totalPagu tahunAnggaran ' +
            'isPradipa metode { name } anggaran { mak pagu sumberDana { name } komponen { id sumberData } } } ' + GENERIC + ' } }',
        detailSwakelola:
            'query RupPaketSwakelolaDetail($input: PaketSwakelolaDetailInput!) { rupPaketSwakelolaDetail(input: $input) { ' +
            '__typename ... on PaketSwakelolaDetail { id status isAktif isFinalDraft isDiumumkan nama totalPagu tahunAnggaran ' +
            'tipe anggaran { mak pagu sumberDana { name } } } ' + GENERIC + ' } }',
        institusi:
            'query getInstitutionByID($id: String!) { getInstitutionByID(id: $id) { __typename ... on Institution { satker { kodeSatker namaSatker } } ' + GENERIC + ' } }',
        // Daftar publik SiRUP (menu Cari Paket): paket terumumkan seluruh satker, tanpa melihat pemiliknya.
        publikPenyedia:
            'query RupPaketPenyedia($input: PaketPenyediaListInput!) { rupPaketPenyedia(input: $input) { __typename ' +
            '... on PaketPenyediaListResponse { items { id name pagu } total perPage currentPage lastPage } ' + GENERIC + ' } }',
        publikSwakelola:
            'query RupPaketSwakelola($input: PaketSwakelolaListInput!) { rupPaketSwakelola(input: $input) { __typename ' +
            '... on PaketSwakelolaListResponse { items { id name pagu } total perPage currentPage lastPage } ' + GENERIC + ' } }',
        // Opsi revisi yang diizinkan server untuk satu paket (dipakai SiRUP untuk
        // modal "Revisi Paket"): PEMBATALAN, SATU_KE_SATU, SATU_KE_BANYAK, ...
        pilihanPenyedia:
            'query RupPilihanRevisiPaketPenyedia($input: PilihanRevisiPaketPenyediaInput!, $withRealization: Boolean! = false) { ' +
            'rupPilihanRevisiPaketPenyedia(input: $input) { __typename ... on PilihanRevisiPaketPenyediaResponse { data { ' +
            'aktif allowedOptions canRevise id isMultiYears isPpk nama status statusLabel tahunAnggaran umumkan ' +
            'validationMessage cancelBlockedMessage @include(if: $withRealization) } } ' + GENERIC + ' } }',
        pilihanSwakelola:
            'query RupPilihanRevisiPaketSwakelola($input: PilihanRevisiPaketSwakelolaInput!, $withRealization: Boolean! = false) { ' +
            'rupPilihanRevisiPaketSwakelola(input: $input) { __typename ... on PilihanRevisiPaketSwakelolaResponse { data { ' +
            'aktif allowedOptions id isPpk nama status statusLabel tahunAnggaran umumkan ' +
            'cancelBlockedMessage @include(if: $withRealization) } } ' + GENERIC + ' } }'
    };

    // Peran akun yang login. Di K/L, SiRUP menulis "PPK" untuk PPK dan "KPAKL" untuk KPA.
    // PPK membuat dan memfinalkan paket; KPA mengumumkannya.
    function jenisPeran(r) {
        const s = String(r || '').toUpperCase();
        return /^PPK/.test(s) ? 'PPK' : /^KPA/.test(s) ? 'KPA' : /^PA(KL|PD)?$/.test(s) ? 'PA' : /^ADMIN_?RUP/.test(s) ? 'ADMIN_RUP' : '';
    }
    const namaPeran = (r) => ({ PPK: 'PPK', KPA: 'KPA', PA: 'PA', ADMIN_RUP: 'Admin RUP' })[jenisPeran(r)] || String(r || '');

    // Cookie login dipakai bersama oleh semua tab. Bila pengguna berganti akun di tab lain selagi
    // panel terbuka, daftar di panel masih milik akun lama, jadi tidak boleh ada yang disimpan.
    async function pastikanAkun(hanyaKpa) {
        const uc = await gql(Q.userContext, { input: ctx.tahunHalaman || new Date().getFullYear() }, 'rupUserContext');
        if (String(uc.realRole || '') !== ctx.role || String(uc.idSatker || '') !== ctx.idSatker) {
            throw tolak(`Akun yang login sudah berganti (panel ini dibuka sebagai ${namaPeran(ctx.role)}, sekarang ${namaPeran(uc.realRole)}). Belum ada yang disimpan. Muat ulang halaman SiRUP, lalu buka panel ini lagi.`);
        }
        if (hanyaKpa && jenisPeran(ctx.role) !== 'KPA') throw tolak('Hanya akun KPA yang bisa menyimpan bagian ini. Belum ada yang disimpan.');
    }

    // SiRUP (Cloudflare) membalas HTTP 429 bila permintaan terlalu rapat, dengan jeda di
    // Retry-After. Semua permintaan baca berhenti sampai jedanya lewat, lalu dilanjutkan.
    // Balasannya halaman HTML, jadi jangan sampai terbaca sebagai sesi login habis.
    const ERR_LIMIT = 'SiRUP sedang membatasi jumlah permintaan (HTTP 429). Tunggu satu-dua menit, lalu ulangi.';
    let tahanSampai = 0;
    function catat429(res) {
        const dt = Math.min(120, Math.max(3, Number(res.headers.get('retry-after')) || 60));
        const baru = Date.now() + dt * 1000;
        if (baru > tahanSampai + 2000) toast(`SiRUP membatasi jumlah permintaan. Dilanjutkan otomatis dalam ${dt} detik.`);
        tahanSampai = Math.max(tahanSampai, baru);
    }
    async function tungguGiliran() {
        for (let ms; (ms = tahanSampai - Date.now()) > 0;) await new Promise(r => setTimeout(r, Math.min(ms, 1000)));
    }

    // Mengembalikan data[field]. GenericError dilempar, kecuali opts.allowGeneric.
    async function gql(query, variables, field, opts) {
        const allowGeneric = !!(opts && opts.allowGeneric);
        let res;
        for (let coba = 0; ; coba++) {
            await tungguGiliran();
            try {
                res = await fetch(GQL_URL, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: {
                        'content-type': 'application/json',
                        'accept': 'application/graphql-response+json, application/json'
                    },
                    body: JSON.stringify({ query, variables: variables || {} })
                });
            } catch (e) {
                throw new Error('Tidak bisa menghubungi server SiRUP (' + e.message + '). Periksa koneksi lalu ulangi.');
            }
            if (res.status !== 429) break;
            if (coba >= 2) throw new Error(ERR_LIMIT);
            catat429(res);
        }
        if (res.status === 401 || res.status === 403) throw new Error(ERR_SESSION);
        const text = await res.text();
        let json;
        try {
            json = JSON.parse(text);
        } catch (e) {
            if (/<!doctype|<html/i.test(text.slice(0, 400))) throw new Error(ERR_SESSION);
            throw new Error('Balasan SiRUP untuk ' + field + ' bukan JSON (HTTP ' + res.status + ').');
        }
        const node = json && json.data ? json.data[field] : null;
        if (node == null) {
            const msg = ((json && json.errors) || []).map(e => e.message).join('; ') || ('HTTP ' + res.status);
            if (/unauthori[sz]ed|unauthenticated|token|expired|login/i.test(msg)) throw new Error(ERR_SESSION + ' (' + msg + ')');
            throw new Error('SiRUP menolak query ' + field + ': ' + msg);
        }
        if (node.__typename === 'GenericError') {
            if (allowGeneric) return node;
            if (/unauthori[sz]ed|unauthenticated|token|sesi/i.test(node.message || '')) {
                throw new Error(ERR_SESSION + ' (' + node.message + ')');
            }
            throw new Error(field + ': ' + node.message + (node.code ? ' [' + node.code + ']' : ''));
        }
        return node;
    }

    // Tarik daftar berhalaman sampai habis, lalu cocokkan jumlahnya dengan total.
    async function gqlAllPages(query, field, input, perPage) {
        const items = [];
        let page = 1, lastPage = 1, total = null;
        do {
            const node = await gql(query, { input: Object.assign({}, input, { pagination: { page, perPage } }) }, field);
            const got = node.items || [];
            items.push(...got);
            lastPage = Number(node.lastPage) || 1;
            if (node.total != null) total = Number(node.total);
            page++;
            if (got.length === 0) break;
        } while (page <= lastPage && page <= 400);
        if (total != null && items.length < total) {
            throw new Error(field + ': baru ' + items.length + ' dari ' + total + ' baris yang terbaca.');
        }
        return items;
    }

    // ══════════════════════════════════════════════════════ DETEKSI KONTEKS ══
    function selectedYearFromPage() {
        try {
            const raw = sessionStorage.getItem('selected-year-storage');
            const st = raw ? JSON.parse(raw) : null;
            const y = st && st.state ? st.state.selectedYear : null;
            if (/^20\d{2}$/.test(String(y || ''))) return parseInt(y, 10);
        } catch (e) { /* format penyimpanan berubah — jatuh ke teks halaman */ }
        const m = ((document.body && document.body.innerText) || '').match(/Pilih Tahun\s*\n?\s*(20\d{2})/);
        return m ? parseInt(m[1], 10) : null;
    }

    // Id institusi akun yang login, dari data sesi yang ditanam SiRUP di halamannya. Hanya id itu
    // yang diambil; token di data yang sama tidak dibaca.
    function idInstitusi() {
        for (const s of document.querySelectorAll('script:not([src])')) {
            const m = /institutionId\\*"\s*:\s*\\*"([0-9A-Z]{26})\b/.exec(s.textContent || '');
            if (m) return m[1];
        }
        return '';
    }

    async function detectContext() {
        ctx.tahunHalaman = selectedYearFromPage();
        const uc = await gql(Q.userContext, { input: ctx.tahunHalaman || new Date().getFullYear() }, 'rupUserContext');
        ctx.idSatker = String(uc.idSatker || '');
        ctx.role = uc.realRole || '';
        const ta = uc.tahunAktifSatker || {};
        ctx.tahunAktif = (Array.isArray(ta.tahunAktif) ? ta.tahunAktif.slice() : [])
            .map(Number).filter(Boolean).sort((a, b) => b - a);
        ctx.tahun = ctx.tahunHalaman || ta.tahunDefault || new Date().getFullYear();
        // Kode & nama satker datang dari info RKA; untuk tahun tanpa RKA kadang
        // kosong, jadi coba tahun lain sampai ketemu.
        const coba = [ctx.tahun].concat(ctx.tahunAktif.filter(y => y !== ctx.tahun)).slice(0, 4);
        for (const y of coba) {
            try {
                const node = await gql(Q.rkaInfo, { input: { tahunAnggaran: y } }, 'rupGenerateRkaInfo');
                const info = node.info || {};
                if (info.kodeSatker) {
                    ctx.satkerKode = String(info.kodeSatker);
                    ctx.satkerName = info.namaSatker || '';
                    break;
                }
            } catch (e) {
                if (/kewenangan|Forbidden/i.test(e.message)) break;            // akun PPK: ditolak untuk semua tahun
            }
        }
        // SiRUP tidak membuka info RKA untuk PPK; kode satkernya ada di data institusi.
        const inst = ctx.satkerKode ? '' : idInstitusi();
        if (inst) {
            try {
                const st = (await gql(Q.institusi, { id: inst }, 'getInstitutionByID')).satker || {};
                if (/^\d{6}$/.test(String(st.kodeSatker || ''))) { ctx.satkerKode = String(st.kodeSatker); ctx.satkerName = st.namaSatker || ''; }
            } catch (e) { console.warn('[SYNC RKA] kode satker tidak terbaca:', e.message); }
        }
    }

    // ══════════════════════════════════════════════════ FILE RKAKL (KIRI) ══
    // Format yang dikenali: "RKA-K/L per satker" (RKK multiyear) dari SAKTI yang
    // sudah dikonversi ke Excel, satu sheet:
    //   A kode | D uraian, atau penanda "  - " (item) / "> " (subjudul) | E uraian item
    //   G volume + satuan | H harga satuan | J jumlah | K penanda U/P, *, RK | L sumber dana
    // Hasil konversi dari PDF kadang menggeser kolom pada halaman tertentu: jumlah
    // pindah ke K dan sumber dana ke N. Nilai diambil dari J lalu K, dan penanda
    // dicari di K..N. Diuji pada 42 file RKAKL TA 2027 per satker: total setiap
    // file sama persis dengan daftar pagu, tanpa selisih di tingkat akun,
    // komponen, maupun program.
    //   *  = blokir (di kolom penanda, atau menempel di satuan: "600.0 *OJ")
    //   >  = subjudul; nilainya jumlah item di bawahnya, tidak dihitung dua kali
    const RX = {
        prog: /^\d{3}\.\d{2}\.([A-Z]{2,3})$/,      // 032.12.DL
        keg: /^\d{4}$/,                             // 2378
        kro: /^\d{4}\.([A-Z0-9]{3})$/,             // 2378.EBA
        ro: /^\d{4}\.[A-Z0-9]{3}\.([A-Z0-9]{3})$/, // 2378.EBA.994
        akun: /^\d{6}$/,                            // 521211
        komp: /^[A-Z0-9]{3}$/,                      // 002, 401, ZZ1
        sub: /^[A-Z0-9]{1,2}$/                      // AE, VA, A, 2
    };

    function blankRow(level, code, desc, pagu) {
        return { level, code, desc, pagu };
    }

    function excelCellValue(cell) {
        // Sel anak dari rentang gabungan mengembalikan nilai induknya di ExcelJS;
        // tanpa disaring, uraian terbaca dua-tiga kali di kolom sebelahnya.
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) return null;
        const v = cell.value;
        if (v == null) return null;
        if (typeof v === 'object') {
            if (v instanceof Date) return v;
            if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
            if ('result' in v) return v.result;
            if ('text' in v) return v.text;
            return null;
        }
        return v;
    }

    async function readExcelSheet(file) {
        if (typeof ExcelJS === 'undefined') throw new Error('Pustaka ExcelJS belum termuat. Muat ulang halaman SiRUP.');
        const wb = new ExcelJS.Workbook();
        try {
            await wb.xlsx.load(await file.arrayBuffer());
        } catch (e) {
            throw new Error(`File "${file.name}" tidak bisa dibaca sebagai .xlsx (${e.message}).`);
        }
        const ws = wb.worksheets.find(s => s.state !== 'hidden') || wb.worksheets[0];
        if (!ws) throw new Error(`File "${file.name}" tidak berisi sheet.`);
        const rows = [];
        ws.eachRow({ includeEmpty: false }, (row, n) => {
            const c = [];
            for (let i = 1; i <= 32; i++) c.push(excelCellValue(row.getCell(i)));   // FA Detail memakai kolom sampai AF
            rows.push({ n, c });
        });
        return { rows, sheet: ws.name };
    }

    const numOf = (v) => (typeof v === 'number' && isFinite(v)) ? v : null;
    const strOf = (v) => (v == null ? '' : String(v)).trim();

    // Kenali format sebelum mengurai, supaya file lain ditolak dengan pesan yang
    // jelas, bukan menghasilkan panel kosong.
    function detectFormat(rows) {
        let prog = 0, akun = 0, item = 0;
        for (const { c } of rows.slice(0, 12)) {
            const a = strOf(c[0]);
            if (/LAPORAN KETERSEDIAAN DANA DETAIL|^Per Program;\s*Kegiatan;\s*Output/i.test(a)) return 'FA';
        }
        for (const { c } of rows) {
            const a = strOf(c[0]);
            if (RX.prog.test(a)) prog++;
            else if (RX.akun.test(a)) akun++;
            else if (!a && /^-$/.test(strOf(c[3]))) item++;
        }
        if (prog > 0 && akun > 0 && item > 0) return 'RKAKL';
        return null;
    }

    // ── FA Detail 16 Segmen (Excel) ─────────────────────────────────────────
    // "Laporan Ketersediaan Dana Detail" SAKTI yang diekspor ke Excel. Kode tiap
    // level ada di kolom tetap (indeks 0): B program "DL" / kegiatan "DL.2375",
    // C KRO "AAH" / RO "AAH.111", E komponen "101", F sub-komponen "101.JA",
    // H akun "521211", N item "000002. Bahan Komputer". Uraian ada di kolom
    // sesudah kodenya; Pagu Revisi di Q, Lock Pagu di S. Kepala halaman dan
    // catatan kaki "*Lock Pagu …" berulang tiap halaman dan dilewati.
    // Diuji pada satu FA Detail TA 2026 (1.241 baris).
    const FA = { PAGU: 16, LOCK: 18 };
    function faName(c, from) {
        for (let i = from; i < FA.PAGU; i++) {
            const s = strOf(c[i]);
            if (s && numOf(c[i]) === null) return s.replace(/\s*\[[^\]]*\]\s*/g, ' ').replace(/\s+/g, ' ').trim();
        }
        return '';
    }

    function parseFaRows(rows) {
        const meta = { jenis: 'FA', satker: '', kl: '', unit: '', ta: null, periode: '' };
        const rkaData = [];
        const iss = { tidakDikenal: [], yatim: 0, nilaiDiK: 0, akunSelisih: [], kompSelisih: [], progSelisih: [],
                      blokirBaris: 0, blokirPagu: 0, tanpaSub: 0, lockBaris: 0, lockPagu: 0 };
        let prog = null, keg = null, kro = null, ro = null, komp = null, sub = null, akun = null, kodeTadi = '';
        function sambungNama(s) {
            if (!s) return;
            const gabung = (x, k) => { x[k] = `${x[k]} ${s}`.trim(); };
            if (komp) { const r = komp.rows[komp.rows.length - 1]; gabung(r, 'desc'); if (r.level === 0) gabung(komp, 'name'); }
            else if (ro || kro || keg) gabung(ro || kro || keg, 'name');
            else if (prog) { gabung(prog, 'name'); gabung(prog, 'text'); }
        }

        function tutupAkun() {
            if (akun && komp) {
                const ap = akun.row.pagu;
                if (!akun.adaDetail && typeof ap === 'number' && ap !== 0) {
                    const d = blankRow(3, '', '(akun tanpa rincian detail di file)', ap);
                    d.synthetic = true;
                    komp.rows.push(d);
                } else if (akun.adaDetail && typeof ap === 'number' && Math.abs(akun.detailSum - ap) > 1) {
                    iss.akunSelisih.push(`${komp.key}.${sub ? sub.code : ''}.${akun.row.code} (detail ${rpTxt(akun.detailSum)} vs akun ${rpTxt(ap)})`);
                }
            }
            akun = null;
        }
        function tutupKomp() {
            tutupAkun();
            if (komp) {
                const sumAkun = komp.rows.filter(r => r.level === 2 && typeof r.pagu === 'number').reduce((t, r) => t + r.pagu, 0);
                if (Math.abs(sumAkun - komp.pagu) > 1) iss.kompSelisih.push(`${komp.key} (akun ${rpTxt(sumAkun)} vs komponen ${rpTxt(komp.pagu)})`);
            }
            komp = null; sub = null;
        }

        for (const { c } of rows) {
            const head = strOf(c[0]);
            if (head) {
                if (!meta.ta) { const m = head.match(/\bTA\s*(20\d{2})\b/i); if (m) meta.ta = parseInt(m[1], 10); }
                if (/^Satuan Kerja/i.test(head)) { meta.satker = strOf(c[14]) || (head.match(/\d{6}/) || [''])[0]; continue; }
                if (/^Kementerian/i.test(head)) { meta.kl = strOf(c[14]); continue; }
                if (/^Unit Organisasi/i.test(head)) { meta.unit = strOf(c[14]); continue; }
                if (/^Periode/i.test(head)) { meta.periode = head; continue; }
            }
            const pagu = numOf(c[FA.PAGU]);
            const b = strOf(c[1]), cc = strOf(c[2]), e = strOf(c[4]), f = strOf(c[5]), h = strOf(c[7]), it = strOf(c[13]);
            // Uraian yang terpotong pergantian halaman: kodenya diulang tanpa pagu. Sambung ke baris tadi.
            const kode = /^\*/.test(b) ? '' : [b, cc, e, f, h].join('|');
            if (kode && kode === kodeTadi && pagu === null) { sambungNama(faName(c, h ? 8 : f ? 6 : e ? 5 : cc ? 3 : 2)); continue; }
            if (kode && !/^\|+$/.test(kode)) kodeTadi = kode;
            let m;
            if (b && (m = b.match(/^([A-Z]{2,3})$/))) {
                tutupKomp();
                const name = faName(c, 2);
                const full = meta.kl && meta.unit ? `${meta.kl}.${meta.unit}.${m[1]}` : m[1];
                prog = { full, text: `[${m[1]}] ${name}`, name, code: m[1], paguFile: pagu, kegiatans: [] };
                rkaData.push(prog);
                keg = kro = ro = null;
            } else if (b && (m = b.match(/^([A-Z]{2,3})\.(\d{4})$/))) {
                tutupKomp();
                if (!prog || prog.code !== m[1]) { iss.yatim++; keg = null; continue; }
                keg = { name: faName(c, 2), code: m[2], outputs: [] };
                prog.kegiatans.push(keg);
                kro = ro = null;
            } else if (cc && (m = cc.match(/^([A-Z0-9]{3})$/))) {
                tutupKomp();
                if (!keg) { iss.yatim++; continue; }
                kro = { name: faName(c, 3), code: m[1], full: `${keg.code}.${m[1]}`, suboutputs: [] };
                keg.outputs.push(kro);
                ro = null;
            } else if (cc && (m = cc.match(/^([A-Z0-9]{3})\.([A-Z0-9]{3})$/))) {
                tutupKomp();
                if (!kro || kro.code !== m[1]) { iss.yatim++; ro = null; continue; }
                ro = { name: faName(c, 3), code: m[2], full: `${keg.code}.${m[1]}.${m[2]}`, komponens: [] };
                kro.suboutputs.push(ro);
            } else if (e && /^[A-Z0-9]{3}$/.test(e)) {
                tutupKomp();
                if (!ro) { iss.yatim++; continue; }
                komp = { name: faName(c, 5), code: e, pagu: pagu || 0, rows: [],
                         key: `${prog.code}.${keg.code}.${kro.code}.${ro.code}.${e}` };
                komp.rows.push(blankRow(0, e, komp.name, komp.pagu));
                ro.komponens.push(komp);
            } else if (f && (m = f.match(/^([A-Z0-9]{3})\.([A-Z0-9]{1,2})$/))) {
                tutupAkun();
                if (!komp || komp.code !== m[1]) { iss.yatim++; continue; }
                sub = { code: m[2] };
                komp.rows.push(blankRow(1, m[2], faName(c, 6), pagu == null ? '-' : pagu));
            } else if (h && /^\d{6}$/.test(h)) {
                tutupAkun();
                if (!komp) { iss.yatim++; continue; }
                if (!sub) iss.tanpaSub++;
                const row = blankRow(2, h, faName(c, 8), pagu == null ? '-' : pagu);
                row.sumberDana = '';
                komp.rows.push(row);
                akun = { row, detailSum: 0, adaDetail: false };
            } else if (it && pagu !== null) {
                if (!akun) { iss.yatim++; continue; }
                // Uraian item yang terpotong pergantian halaman muncul lagi tanpa nomor
                // item dan dengan nilai yang sama: itu sambungan, bukan item baru.
                const last = komp.rows[komp.rows.length - 1];
                if (!/^\d{6}\./.test(it) && last && last.level === 3 && !last.synthetic && Math.abs(last.pagu - pagu) < 1) {
                    last.desc = `${last.desc} ${it}`.replace(/\s+/g, ' ').trim();
                    continue;
                }
                const row = blankRow(3, '', it.replace(/^\d{6}\.\s*/, ''), pagu);
                const lock = numOf(c[FA.LOCK]) || 0;
                if (lock) { row.lock = lock; iss.lockBaris++; iss.lockPagu += lock; }
                komp.rows.push(row);
                akun.detailSum += pagu;
                akun.adaDetail = true;
            }
        }
        tutupKomp();
        for (const p of rkaData) {
            let s = 0;
            p.kegiatans.forEach(k => k.outputs.forEach(o => o.suboutputs.forEach(r => r.komponens.forEach(km => { s += km.pagu; }))));
            if (typeof p.paguFile === 'number' && Math.abs(s - p.paguFile) > 1) {
                iss.progSelisih.push(`${p.text.slice(0, 60)} (komponen ${rpTxt(s)} vs program ${rpTxt(p.paguFile)})`);
            }
        }
        return { rkaData, iss, meta };
    }

    function parseRkaExcelRows(rows) {
        const rkaData = [];
        const iss = { tidakDikenal: [], yatim: 0, nilaiDiK: 0, akunSelisih: [], kompSelisih: [], progSelisih: [],
                      blokirBaris: 0, blokirPagu: 0, tanpaSub: 0 };
        let prog = null, keg = null, kro = null, ro = null, komp = null, sub = null, akun = null, judul = null;

        const markers = (c) => [c[10], c[11], c[12], c[13]].map(strOf).filter(Boolean);
        const amount = (c) => {
            const j = numOf(c[9]);
            if (j !== null) return j;
            const k = numOf(c[10]);
            if (k !== null) { iss.nilaiDiK++; return k; }
            return null;
        };

        function tutupJudul() {
            // Subjudul tanpa item di bawahnya: nilainya sendiri yang jadi baris detail.
            if (judul && judul.items === 0 && typeof judul.nilai === 'number' && akun) {
                judul.row.pagu = judul.nilai;
                akun.detailSum += judul.nilai;
                akun.adaDetail = true;
            }
            judul = null;
        }
        function tutupAkun() {
            tutupJudul();
            if (akun && komp) {
                const ap = akun.row.pagu;
                if (!akun.adaDetail && typeof ap === 'number' && ap !== 0) {
                    const d = blankRow(3, '', '(akun tanpa rincian detail di file)', ap);
                    d.synthetic = true;
                    komp.rows.push(d);
                } else if (akun.adaDetail && typeof ap === 'number' && Math.abs(akun.detailSum - ap) > 1) {
                    iss.akunSelisih.push(`${komp.key}.${sub ? sub.code : ''}.${akun.row.code} (detail ${rpTxt(akun.detailSum)} vs akun ${rpTxt(ap)})`);
                }
            }
            akun = null;
        }
        function tutupKomp() {
            tutupAkun();
            if (komp) {
                const sumAkun = komp.rows.filter(r => r.level === 2 && typeof r.pagu === 'number')
                                         .reduce((t, r) => t + r.pagu, 0);
                if (Math.abs(sumAkun - komp.pagu) > 1) {
                    iss.kompSelisih.push(`${komp.key} (akun ${rpTxt(sumAkun)} vs komponen ${rpTxt(komp.pagu)})`);
                }
            }
            komp = null; sub = null;
        }

        for (const { n, c } of rows) {
            const a = strOf(c[0]);
            const d = strOf(c[3]);
            const mk = markers(c);

            if (a) {
                let m;
                if ((m = a.match(RX.prog))) {
                    tutupKomp();
                    prog = { full: a, text: `[${m[1]}] ${d}`, name: d, code: m[1], paguFile: amount(c), kegiatans: [] };
                    rkaData.push(prog);
                    keg = kro = ro = null;
                } else if (RX.keg.test(a)) {
                    tutupKomp();
                    if (!prog) { iss.yatim++; continue; }
                    keg = { name: d, code: a, outputs: [] };
                    prog.kegiatans.push(keg);
                    kro = ro = null;
                } else if ((m = a.match(RX.kro))) {
                    tutupKomp();
                    if (!keg) { iss.yatim++; continue; }
                    kro = { name: d.replace(/\s*\[[^\]]*\]\s*$/, ''), code: m[1], full: a, suboutputs: [] };
                    keg.outputs.push(kro);
                    ro = null;
                } else if ((m = a.match(RX.ro))) {
                    tutupKomp();
                    if (!kro) { iss.yatim++; continue; }
                    ro = { name: d, code: m[1], full: a, komponens: [] };
                    kro.suboutputs.push(ro);
                } else if (RX.akun.test(a)) {
                    tutupAkun();
                    if (!komp) { iss.yatim++; continue; }
                    if (!sub) iss.tanpaSub++;
                    const v = amount(c);
                    const row = blankRow(2, a, d, v == null ? '-' : v);
                    row.sumberDana = mk.find(x => /^(RM|PNP|BLU|SBSN|PLN|HLN|PDN|HDN|RMP|PHLN|PHDN)$/.test(x)) || '';
                    komp.rows.push(row);
                    akun = { row, detailSum: 0, adaDetail: false };
                } else if (RX.komp.test(a)) {
                    tutupKomp();
                    if (!ro) { iss.yatim++; continue; }
                    const pagu = amount(c) || 0;
                    komp = { name: d, code: a, pagu, rows: [],
                             key: `${prog.code}.${keg.code}.${kro.code}.${ro.code}.${a}` };
                    komp.rows.push(blankRow(0, a, d, pagu));
                    ro.komponens.push(komp);
                } else if (RX.sub.test(a)) {
                    tutupAkun();
                    if (!komp) { iss.yatim++; continue; }
                    sub = { code: a };
                    const v = amount(c);
                    komp.rows.push(blankRow(1, a, d, v == null ? '-' : v));
                } else {
                    iss.tidakDikenal.push(`baris ${n}: "${a}"`);
                }
                continue;
            }

            // Baris tanpa kode: item ("  - "), subjudul ("> "), atau Lokasi/KPPN/
            // catatan kaki/tanda tangan yang memang dilewati.
            const isItem = /^-$/.test(d), isJudul = /^>$/.test(d);
            if (!isItem && !isJudul) continue;
            if (!akun) { iss.yatim++; continue; }
            const uraian = strOf(c[4]);
            const vol = strOf(c[6]);
            const nilai = amount(c);
            const blokir = mk.includes('*') || /\*/.test(vol);
            if (isJudul) {
                tutupJudul();
                const row = blankRow(3, '', uraian, '-');
                row.isJudul = true;
                row.nilaiJudul = nilai;
                komp.rows.push(row);
                judul = { row, nilai, items: 0 };
                continue;
            }
            const row = blankRow(3, '', uraian, nilai == null ? '-' : nilai);
            row.vol = vol;
            row.harga = numOf(c[7]);
            row.blokir = blokir;
            komp.rows.push(row);
            if (judul) judul.items++;
            if (nilai != null) {
                akun.detailSum += nilai;
                akun.adaDetail = true;
                if (blokir) { iss.blokirBaris++; iss.blokirPagu += nilai; }
            }
        }
        tutupKomp();

        for (const p of rkaData) {
            let s = 0;
            p.kegiatans.forEach(k => k.outputs.forEach(o => o.suboutputs.forEach(r => r.komponens.forEach(km => { s += km.pagu; }))));
            if (typeof p.paguFile === 'number' && Math.abs(s - p.paguFile) > 1) {
                iss.progSelisih.push(`${p.text.slice(0, 60)} (komponen ${rpTxt(s)} vs program ${rpTxt(p.paguFile)})`);
            }
        }
        return { rkaData, iss };
    }

    // Ratakan pohon RKA jadi baris-baris panel kiri. Setiap baris membawa
    // "key" berbentuk MAK SiRUP baru (program.kegiatan.KRO.RO.komponen.sub.akun,
    // mis. WA.2378.EBA.994.002.AF.522119) supaya bisa dicocokkan dengan
    // anggaran paket. Baris detail memakai key akun induknya.
    function buildRka(rkaData) {
        const rows = [];
        const byKey = new Map();
        const itemsByAkun = new Map();
        const push = (r) => { r.i = rows.length; rows.push(r); if (r.key && !byKey.has(r.key) && r.kind !== 'item' && r.kind !== 'judul') byKey.set(r.key, r); return r; };
        const sumKomp = (ks) => ks.reduce((t, k) => t + (Number(k.pagu) || 0), 0);
        let total = 0;
        for (const p of rkaData) {
            const pPagu = p.kegiatans.reduce((t, k) => t + k.outputs.reduce((t2, o) => t2 + o.suboutputs.reduce((t3, r) => t3 + sumKomp(r.komponens), 0), 0), 0);
            total += pPagu;
            const pr = push({ lvl: 0, kind: 'program', code: p.full, key: p.code, uraian: p.name, pagu: pPagu, parentI: -1 });
            for (const keg of p.kegiatans) {
                const kPagu = keg.outputs.reduce((t, o) => t + o.suboutputs.reduce((t2, r) => t2 + sumKomp(r.komponens), 0), 0);
                const kr = push({ lvl: 1, kind: 'kegiatan', code: keg.code, key: `${p.code}.${keg.code}`, uraian: keg.name, pagu: kPagu, parentI: pr.i });
                for (const kro of keg.outputs) {
                    const kroKey = `${kr.key}.${kro.code}`;
                    const oPagu = kro.suboutputs.reduce((t, r) => t + sumKomp(r.komponens), 0);
                    const or = push({ lvl: 2, kind: 'kro', code: kro.full || kro.code, key: kroKey, uraian: kro.name, pagu: oPagu, parentI: kr.i });
                    for (const ro of kro.suboutputs) {
                        const rr = push({ lvl: 3, kind: 'ro', code: ro.full || ro.code, key: `${kroKey}.${ro.code}`, uraian: ro.name, pagu: sumKomp(ro.komponens), parentI: or.i });
                        for (const komp of ro.komponens) {
                            const kmKey = `${rr.key}.${komp.code}`;
                            let kmRow = null, subRow = null, akunRow = null, judulRow = null;
                            for (const r of komp.rows) {
                                if (r.level === 0) {
                                    kmRow = push({ lvl: 4, kind: 'komponen', code: komp.code, key: kmKey, uraian: komp.name, pagu: komp.pagu, parentI: rr.i });
                                } else if (r.level === 1) {
                                    subRow = push({ lvl: 5, kind: 'sub', code: r.code, key: `${kmKey}.${padSub(r.code)}`, uraian: r.desc,
                                                    pagu: typeof r.pagu === 'number' ? r.pagu : null, parentI: kmRow.i });
                                    akunRow = null; judulRow = null;
                                } else if (r.level === 2) {
                                    const par = subRow || kmRow;
                                    akunRow = push({ lvl: 6, kind: 'akun', code: r.code, key: `${par.key}.${r.code}`, uraian: r.desc,
                                                     pagu: typeof r.pagu === 'number' ? r.pagu : null, sumberDana: r.sumberDana || '', parentI: par.i });
                                    itemsByAkun.set(akunRow.key, itemsByAkun.get(akunRow.key) || []);
                                    judulRow = null;
                                } else if (r.level === 3 && akunRow) {
                                    if (r.isJudul) {
                                        judulRow = push({ lvl: 7, kind: 'judul', code: '', key: akunRow.key, uraian: r.desc,
                                                          pagu: typeof r.pagu === 'number' ? r.pagu : null,
                                                          nilaiJudul: typeof r.nilaiJudul === 'number' ? r.nilaiJudul : null,
                                                          akunI: akunRow.i, parentI: akunRow.i, children: [] });
                                        itemsByAkun.get(akunRow.key).push(judulRow);
                                    } else {
                                        const it = push({ lvl: judulRow ? 8 : 7, kind: 'item', code: '', key: akunRow.key, uraian: r.desc,
                                                          vol: r.vol || '', harga: r.harga, pagu: typeof r.pagu === 'number' ? r.pagu : null,
                                                          blokir: !!r.blokir, lock: r.lock || 0, synthetic: !!r.synthetic, akunI: akunRow.i,
                                                          judulI: judulRow ? judulRow.i : -1, parentI: judulRow ? judulRow.i : akunRow.i });
                                        if (judulRow) judulRow.children.push(it.i);
                                        itemsByAkun.get(akunRow.key).push(it);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        return { rows, byKey, itemsByAkun, total };
    }

    // Dari pilihan pengguna (satu file, beberapa file, atau satu folder utuh)
    // ambil RKA-K/L atau FA Detail (Excel atau PDF) milik satker yang sedang login.
    function chooseFile(files) {
        const xlsx = files.filter(f => /\.(xlsx|pdf)$/i.test(f.name) && !/^~\$/.test(f.name));
        const kode = ctx.satkerKode;
        const nama = (f) => f.webkitRelativePath || f.name;
        const cocok = kode ? xlsx.filter(f => kodeFromName(f.name) === kode) : [];
        // Nama file SAKTI memuat versi DIPA dan tanggal unduh; urutan menurun
        // menaruh revisi/tanggal terbaru di depan.
        // Dokumen yang sama dalam dua bentuk (folder "Excel" dan "PDF"): Excel didahulukan.
        const dok = (f) => nama(f).replace(/\.(xlsx|pdf)$/i, '').replace(/(^|\/)(excel|pdf)(?=\/)/gi, '$1');
        cocok.sort((a, b) => dok(b).localeCompare(dok(a), 'id', { numeric: true }) || /\.pdf$/i.test(a.name) - /\.pdf$/i.test(b.name));
        if (xlsx.length === 0) return { error: 'Tidak ada file .xlsx atau .pdf di pilihan ini.' };
        if (cocok.length > 0) return { file: cocok[0], lain: cocok.slice(1) };
        if (xlsx.length === 1 && !kodeFromName(xlsx[0].name)) return { file: xlsx[0], unverified: true };
        const lainKode = Array.from(new Set(xlsx.map(f => kodeFromName(f.name)).filter(Boolean)));
        return {
            error: kode
                ? `Tidak ada file untuk satker ${kode}. File yang dipilih milik satker ` +
                  `${lainKode.slice(0, 6).join(', ')}${lainKode.length > 6 ? ', …' : ''}. Paket di panel kanan selalu ` +
                  'milik satker yang login, jadi RKA satker lain tidak bisa disandingkan.'
                : 'Kode satker login belum terbaca, jadi file tidak bisa dicocokkan.'
        };
    }

    async function loadRkaFile(file) {
        const pdf = /\.pdf$/i.test(file.name) ? await bacaPdf(file) : null;
        const rows = pdf ? pdf.rows : (await readExcelSheet(file)).rows;
        const fmt = pdf ? pdf.fmt : detectFormat(rows);
        if (!fmt) {
            throw new Error(`Format "${file.name}" belum dikenali. Yang dikenali: RKA-K/L per satker ("Rincian Kertas Kerja ` +
                            'Satker") dan Laporan FA Detail 16 Segmen ("Laporan Ketersediaan Dana Detail") dari SAKTI, ' +
                            'dalam bentuk Excel (.xlsx) atau PDF.');
        }
        const { rkaData, iss, meta } = fmt === 'FA' ? parseFaRows(rows) : Object.assign(parseRkaExcelRows(rows), { meta: { jenis: 'RKAKL' } });
        if (pdf && fmt === 'RKAKL') Object.assign(meta, { satker: pdf.kontrol.satker, ta: pdf.kontrol.ta });
        if (meta.satker && ctx.satkerKode && meta.satker !== ctx.satkerKode) {
            throw new Error(`"${file.name}" adalah ${fmt === 'FA' ? 'FA Detail' : 'RKA-K/L'} satker ${meta.satker}, sedangkan yang login satker ${ctx.satkerKode}. ` +
                            'Paket di panel kanan selalu milik satker yang login.');
        }
        const rka = buildRka(rkaData);
        if (!rka.rows.some(r => r.kind === 'komponen')) {
            throw new Error(`Tidak ada komponen yang terbaca dari "${file.name}".`);
        }
        if (pdf && Math.abs(rka.total - pdf.kontrol.total) > 1) {
            throw new Error(`Jumlah yang terbaca dari "${file.name}" (${rpTxt(rka.total)}) tidak sama dengan jumlah di kepala dokumennya ` +
                            `(${rpTxt(pdf.kontrol.total)}), jadi file ini tidak dipakai.` + PDF_TOLAK);
        }
        // Total saja tidak menangkap halaman yang hilang; rincian tiap akun, komponen, dan program harus genap juga.
        const ganjil = pdf ? [].concat(iss.akunSelisih, iss.kompSelisih, iss.progSelisih, iss.tidakDikenal, iss.yatim ? [`${iss.yatim} baris tanpa induk`] : []) : [];
        if (ganjil.length) {
            throw new Error(`Rincian di "${file.name}" tidak genap di ${ganjil.length} tempat (${ganjil[0]}). Mungkin ada halaman yang kurang.` + PDF_TOLAK);
        }
        rka.meta = meta;
        classifyRka(rka);
        const warn = [];
        if (iss.lockBaris) warn.push(`${iss.lockBaris} item sedang dalam usulan revisi DIPA/POK (Lock Pagu ${rpTxt(iss.lockPagu)})`);
        if (iss.akunSelisih.length) warn.push(`${iss.akunSelisih.length} akun jumlah detailnya tidak sama dengan nilai akun`);
        if (iss.kompSelisih.length) warn.push(`${iss.kompSelisih.length} komponen jumlah akunnya tidak sama dengan nilai komponen`);
        if (iss.progSelisih.length) warn.push(`${iss.progSelisih.length} program jumlah komponennya tidak sama`);
        if (iss.tidakDikenal.length) warn.push(`${iss.tidakDikenal.length} kode di kolom A tidak dikenali (${iss.tidakDikenal.slice(0, 3).join(', ')})`);
        if (iss.yatim) warn.push(`${iss.yatim} baris tanpa induk dilewati`);
        rka.warn = warn;
        rka.blokir = { baris: iss.blokirBaris, pagu: iss.blokirPagu };
        return rka;
    }

    // ══════════════════════════════════════════════════════════ PDF SAKTI ══
    // PDF RKA-K/L ("Rincian Kertas Kerja Satker") dan Laporan FA Detail dicetak SAKTI
    // dengan letak kolom yang tetap. Teksnya diambil pdf.js, lalu disusun kembali menurut
    // letaknya menjadi baris berbentuk sama dengan hasil baca Excel, sehingga pengurai
    // Excel di atas dipakai apa adanya. Angka yang tidak jelas barisnya tidak ditebak:
    // filenya ditolak dan pengguna diarahkan ke versi Excel.
    const PDF_TOLAK = ' Pakai versi Excel (.xlsx) dari SAKTI untuk file ini.';
    const angkaPdf = (s) => /^-?\d{1,3}(,\d{3})*(\.\d+)?$/.test(s) ? Number(s.replace(/,/g, '')) : null;

    async function teksPdf(file) {
        const L = globalThis.pdfjsLib || globalThis['pdfjs-dist/build/pdf'];
        if (!L || !L.getDocument) throw new Error('Pustaka pembaca PDF belum termuat. Muat ulang halaman SiRUP, atau pakai versi Excel (.xlsx).');
        let doc;
        try {
            // Tanpa eval (ditolak CSP SiRUP) dan tanpa memuat huruf: hanya teks yang dibaca.
            doc = await L.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 }).promise;
        } catch (e) {
            throw new Error(e && e.name === 'PasswordException' ? `"${file.name}" terkunci kata sandi.` : `File "${file.name}" tidak bisa dibaca sebagai PDF (${(e && e.message) || e}).`);
        }
        const hal = [];
        try {
            for (let i = 1; i <= doc.numPages; i++) {
                const p = await doc.getPage(i);
                const v = p.getViewport({ scale: 1 });
                const t = [];
                for (const x of (await p.getTextContent()).items) {
                    const s = (x.str || '').trim();
                    if (!s) continue;
                    const m = L.Util.transform(v.transform, x.transform);
                    const kiri = x.str.length - x.str.trimStart().length;      // spasi di depan tidak ikut dihitung sebagai letak
                    const x0 = m[4] + (kiri ? x.width * kiri / x.str.length : 0);
                    t.push({ x: x0, r: m[4] + x.width, y: m[5], s });
                }
                hal.push(t);
                p.cleanup();
            }
        } finally { doc.destroy(); }
        return hal;
    }

    // "Wakatobi-" + "Jakarta" dipenggal pada tanda hubungnya, jadi disambung tanpa spasi.
    const sambungTeks = (a, b) => a ? a + (/\S-$/.test(a) ? '' : ' ') + b : b;
    // Sambungan di halaman berikutnya. Uraian satu baris dicetak ulang utuh, jadi tidak ditambahkan lagi.
    const sambungHal = (a, b) => (String(a || '').endsWith(b) ? a : sambungTeks(a, b));

    // Baris tabel dicetak satu per satu, jadi teks yang berurutan di dalam PDF, di kolom yang
    // sama, dan berjarak ≤ renggang adalah satu alinea { x, y0, y1, s }. Jarak saja tidak
    // cukup: baris terakhir satu item bisa serapat baris pertama item berikutnya. null = pemisah;
    // tengah = teksnya rata tengah (kolom volume), jadi awal barisnya tidak sejajar.
    function alineaPdf(ts, renggang, tengah) {
        const out = [];
        let a = null;
        for (const t of ts) {
            if (!t) { a = null; continue; }
            if (a && Math.abs(t.y - a.y1) < 1.2 && t.x >= a.r - 1) { a.s += (t.x - a.r > 1 ? ' ' : '') + t.s; a.r = t.r; continue; }
            if (a && (tengah || Math.abs(t.x - a.x) < 3) && t.y - a.y1 > 0 && t.y - a.y1 <= renggang) {
                // Kata yang lebih panjang dari kolomnya dipenggal di tengah: satu baris penuh tanpa spasi.
                a.s = !/\s/.test(a.s) && a.r - a.x > 160 ? a.s + t.s : sambungTeks(a.s, t.s);
                a.y1 = t.y; a.r = t.r; continue;
            }
            a = { x: t.x, r: t.r, y0: t.y, y1: t.y, s: t.s };
            out.push(a);
        }
        return out;
    }

    // Jangkar (kode, tanda "-", atau pagu) yang letaknya paling dekat dengan y, dalam batas alineanya.
    function jangkarDi(jk, y, longgar) {
        let best = null, jarak = Infinity;
        for (const j of jk) {
            if (y < j.y0 - longgar || y > j.y1 + longgar) continue;
            const d = Math.abs(j.y - y);
            if (d < jarak) { best = j; jarak = d; }
        }
        return best;
    }

    function barisRkaPdf(hal) {
        const rows = [], kontrol = { satker: '', ta: null, total: null }, lepas = [];
        hal.forEach((t, h) => {
            if (h === 0) {
                for (const x of t) {
                    let m;
                    if ((m = x.s.match(/^\((\d{6})\)$/))) kontrol.satker = m[1];
                    if ((m = x.s.match(/KERTAS KERJA SATKER\s+T\.?A\.?\s*(20\d{2})/i))) kontrol.ta = Number(m[1]);
                }
                const al = t.find(x => x.s === 'ALOKASI');
                const nl = al && t.find(x => Math.abs(x.y - al.y) < 2 && angkaPdf(x.s) !== null);
                if (nl) kontrol.total = angkaPdf(nl.s);
            }
            const kepala = t.find(x => x.s === '(2)');
            if (!kepala) return;                                               // halaman lampiran tanpa tabel
            const kaki = t.find(x => x.x < 45 && /^Catatan\s*:/i.test(x.s));      // keterangan dan tanda tangan di halaman terakhir
            const isi = t.filter(x => x.y > kepala.y + 2 && !(kaki && x.y >= kaki.y - 1));
            const jk = [], teks = [], vol = [], angka = [];
            for (const x of isi) {
                const tengah = (x.x + x.r) / 2;
                const uraian = x.x >= 80 && x.x < 278 && !(x.x < 95 && /^(-|>+)$/.test(x.s));
                const isiVol = x.x > 278 && Math.abs(tengah - 310.5) < 4;
                if (!uraian) teks.push(null);
                if (!isiVol) vol.push(null);
                if (x.x < 45) jk.push({ kode: x.s, y: x.y, y0: x.y, y1: x.y, c: new Array(32).fill(null), tanda: 10 });
                else if (x.x < 95 && /^(-|>+)$/.test(x.s)) jk.push({ tanda0: x.s, y: x.y, y0: x.y, y1: x.y, c: new Array(32).fill(null), tanda: 10 });
                else if (x.x >= 525) angka.push({ k: 'tanda', x });
                else if (isiVol) vol.push(x);
                else if (Math.abs(x.r - 415) < 3 && angkaPdf(x.s) !== null) angka.push({ k: 7, x });
                else if (x.r > 516 && x.r < 527 && angkaPdf(x.s) !== null) angka.push({ k: 9, x });
                else if (uraian) teks.push(x);
            }
            // Teks di puncak halaman, sebelum baris pertama, adalah sambungan baris terakhir halaman sebelumnya.
            const sambung = (a, kolom) => {
                const r = rows[rows.length - 1], k = kolom();
                const cocok = r && h > 0 && jk.every(q => a.y1 < q.y) && (k === 6 || (k === 4) === /^(-|>+)$/.test(r.c[3] || ''));
                if (cocok) r.c[k] = sambungHal(r.c[k], a.s); else lepas.push(`halaman ${h + 1}: ${a.s.slice(0, 40)}`);
            };
            // Uraian ke barisnya: letaknya rata tengah terhadap kode, atau terhadap volume yang lebih tinggi.
            const pasang = (as) => as.filter(a => {
                const item = a.x > 96, k = item ? 4 : 3;
                const j = jangkarDi(jk.filter(q => !!q.tanda0 === item && !q.c[k] && q.y0 <= a.y1 + 4 && q.y1 >= a.y0 - 4), (a.y0 + a.y1) / 2, 40);
                if (!j) return true;
                j.c[k] = a.s; j.y0 = Math.min(j.y0, a.y0); j.y1 = Math.max(j.y1, a.y1);
                return false;
            });
            const sisa = pasang(alineaPdf(teks, 9).filter(a => !/^(Lokasi\s*:|\(KPPN|null$)/i.test(a.s)));
            for (const a of alineaPdf(vol, 9, true)) {
                const j = jangkarDi(jk.filter(q => !q.c[6] && q.y0 <= a.y1 + 4 && q.y1 >= a.y0 - 4), (a.y0 + a.y1) / 2, 40);
                if (!j) { sambung(a, () => 6); continue; }
                j.c[6] = a.s; j.y0 = Math.min(j.y0, a.y0); j.y1 = Math.max(j.y1, a.y1);
            }
            pasang(sisa).forEach(a => sambung(a, () => (a.x > 96 ? 4 : 3)));
            for (const j of jk) if (j.tanda0) j.c[3] = j.tanda0; else j.c[0] = j.kode;
            angka.sort((a, b) => a.x.y - b.x.y);
            for (const { k, x } of angka) {
                const j = jangkarDi(jk, x.y, 4);
                if (!j) { if (k !== 'tanda' && angkaPdf(x.s) !== 0) lepas.push(`halaman ${h + 1}: ${x.s}`); continue; }
                if (k === 'tanda') j.c[j.tanda++] = x.s;
                else if (j.c[k] !== null) lepas.push(`halaman ${h + 1}: ${x.s}`);
                else j.c[k] = angkaPdf(x.s);
            }
            jk.sort((a, b) => a.y - b.y).forEach(j => rows.push({ n: `hal. ${h + 1}`, c: j.c }));
        });
        return { rows, kontrol, lepas };
    }

    // Kode tiap level FA Detail menjorok sendiri: [letak, kolom kode Excel, kolom uraian, bentuk kode].
    const FA_PDF = [[20, 1, 3, /^(?:[A-Z]{2,3}\.\d{4}|[A-Z]{2,3}?(?=\s|$|[A-Z][a-z]))/], [30, 2, 6, /^[A-Z0-9]{3}(\.[A-Z0-9]{3})?/], [37, 4, 9, /^[A-Z0-9]{3}/],
                    [45, 5, 11, /^[A-Z0-9]{3}\.[A-Z0-9]{1,2}/], [50, 7, 12, /^\d{6}/]];

    function barisFaPdf(hal) {
        const rows = [], kontrol = { satker: '', ta: null, total: null }, lepas = [];
        const kosong = () => new Array(32).fill(null);
        hal.forEach((t, h) => {
            if (h === 0) {
                for (const x of t) if (/^LAPORAN KETERSEDIAAN DANA DETAIL|^Periode \S+ 20\d{2}$/i.test(x.s)) { const c = kosong(); c[0] = x.s; rows.push({ n: 'kepala', c }); }
                for (const k of ['Kementerian', 'Unit Organisasi', 'Satuan Kerja']) {
                    const a = t.find(x => x.s === k), b = a && t.find(x => Math.abs(x.y - a.y) < 2 && x.x > a.x && /^\d{2,6}$/.test(x.s));
                    if (!b) continue;
                    const c = kosong(); c[0] = k; c[14] = b.s; rows.push({ n: 'kepala', c });
                    if (k === 'Satuan Kerja') kontrol.satker = b.s;
                }
            }
            const kepala = t.find(x => /^Periode Lalu$/i.test(x.s));
            if (!kepala) return;
            const isi = t.filter(x => x.y > kepala.y + 3 && !/^\*Lock Pagu/i.test(x.s));
            const jk = isi.filter(x => Math.abs(x.r - 413) < 2 && x.x > 300 && angkaPdf(x.s) !== null)
                .map(x => ({ y: x.y, y0: x.y, y1: x.y, pagu: angkaPdf(x.s), c: kosong() })).sort((a, b) => a.y - b.y);
            const nama = [], item = [], kode = [];
            for (const x of isi) {
                if (x.x > 340) { nama.push(null); item.push(null); continue; }
                const lv = FA_PDF.find(q => Math.abs(q[0] - x.x) < 2.5);
                const m = lv && x.s.match(lv[3]);
                if (m) {
                    nama.push(null);
                    kode.push({ lv, y: x.y, s: m[0] });
                    const sisa = x.s.slice(m[0].length).trim();
                    if (sisa) nama.push({ x: 60, r: x.r, y: x.y, s: sisa });
                } else if ((x.x > 95 && x.x < 101) || (item.length && item[item.length - 1] && Math.abs(item[item.length - 1].y - x.y) < 1.2)) item.push(x);
                else nama.push(x);
            }
            const sambung = (a, kolom) => {                                    // uraian yang terpotong pergantian halaman
                const r = rows[rows.length - 1], k = r ? kolom(r) : 0;
                if (k && h > 0 && jk.every(q => a.y1 < q.y)) r.c[k] = sambungHal(r.c[k], a.s);
                else lepas.push(`halaman ${h + 1}: ${a.s.slice(0, 40)}`);
            };
            for (const a of alineaPdf(item, 10.5)) {
                const j = jangkarDi(jk.filter(q => q.y >= a.y0 - 7 && q.y <= a.y1 + 7 && !q.c[13]), (a.y0 + a.y1) / 2, 400);
                if (j) j.c[13] = a.s; else sambung(a, r => r.c[13] ? 13 : 0);
            }
            for (const k of kode) {
                const j = jangkarDi(jk, k.y, 7), r = rows[rows.length - 1];
                // Kode yang diulang tanpa pagu di puncak halaman: sambungan uraian baris terakhir.
                if (!j && h > 0 && r && r.nama && r.c[k.lv[1]] === k.s && jk.every(q => k.y < q.y)) continue;
                if (!j || j.lv || j.c[13]) { lepas.push(`halaman ${h + 1}: ${k.s}`); continue; }
                j.lv = k.lv; j.c[k.lv[1]] = k.s;
            }
            for (const a of alineaPdf(nama, 10.5)) {
                const j = jangkarDi(jk.filter(q => q.y >= a.y0 - 7 && q.y <= a.y1 + 7), (a.y0 + a.y1) / 2, 400);
                if (j && j.lv) j.c[j.lv[2]] = sambungTeks(j.c[j.lv[2]], a.s);
                else if (j && /^JUMLAH SELURUHNYA$/i.test(a.s)) { kontrol.total = j.pagu; j.jumlah = true; }
                else sambung(a, r => r.nama || 0);
            }
            for (const x of isi) {
                if (Math.abs(x.r - 488) >= 2 || angkaPdf(x.s) === null) continue;
                const j = jangkarDi(jk, x.y, 7);
                if (j) j.c[FA.LOCK] = angkaPdf(x.s); else lepas.push(`halaman ${h + 1}: ${x.s}`);
            }
            for (const j of jk) {
                if (j.jumlah) continue;
                if (!j.lv && !j.c[13]) { lepas.push(`halaman ${h + 1}: ${rpTxt(j.pagu)}`); continue; }
                j.c[FA.PAGU] = j.pagu;
                rows.push({ n: `hal. ${h + 1}`, c: j.c, nama: j.lv ? j.lv[2] : 0 });
            }
        });
        return { rows, kontrol, lepas };
    }

    async function bacaPdf(file) {
        const hal = await teksPdf(file);
        const banyak = hal.reduce((n, t) => n + t.length, 0);
        if (banyak < 20 * hal.length) throw new Error(`"${file.name}" tampaknya hasil pindai (gambar), jadi tidak ada teks yang bisa dibaca.` + PDF_TOLAK);
        const judul = hal[0].map(x => x.s).join(' ');
        const fmt = /KETERSEDIAAN DANA DETAIL/i.test(judul) ? 'FA' : /RINCIAN KERTAS KERJA SATKER/i.test(judul) ? 'RKAKL' : null;
        if (!fmt) return { rows: [], fmt: null, kontrol: {} };
        const b = fmt === 'FA' ? barisFaPdf(hal) : barisRkaPdf(hal);
        if (b.lepas.length) throw new Error(`${b.lepas.length} isian di "${file.name}" tidak jelas masuk ke baris mana (${b.lepas.slice(0, 2).join('; ')}).` + PDF_TOLAK);
        if (typeof b.kontrol.total !== 'number') throw new Error(`Jumlah seluruhnya di kepala "${file.name}" tidak terbaca, jadi hasilnya tidak bisa dipastikan.` + PDF_TOLAK);
        return { rows: b.rows, fmt, kontrol: b.kontrol };
    }

    // ═══════════════════════════════════════════ PENGADAAN / NON-PENGADAAN ══
    // Aturan diambil apa adanya dari sirup-sanding-dipa v1.4.5 (src/classify.js),
    // yang disusun dari akun + kata kunci uraian item dan keputusan pengguna:
    // PJLP = pengadaan; honor PPNPN beserta iuran BPJS = non-pengadaan.
    // Hasilnya P (pengadaan), NP (non-pengadaan) atau CEK (perlu dicek).
    // v4.4.0: diuji ulang dengan RKAKL seluruh satker BPPSDM. Isi item dinilai
    // lebih dulu; judul "> ..." di atasnya hanya dipakai bila isi item tidak jelas,
    // karena file tidak menandai di mana satu judul berakhir.
    const Classify = (() => {
        const has = (re, ...s) => s.some(x => re.test(x || ''));
        const RE = {
            pjlp: /\bpjlp\b|jasa lainnya perorangan|penyedia jasa (lainnya )?perorangan|cleaning ?service|tenaga (kebersihan|keamanan|satpam|pramubakti|pengemudi|teknisi)|petugas (kebersihan|keamanan|pengamanan|taman|layanan informasi)|\bsatpam\b|satuan pengaman|pramubakti|outsourc/i,
            bpjs: /\bbpjs\b|iuran jaminan|jaminan (kesehatan|ketenagakerjaan|kecelakaan|kematian|hari tua|pensiun|sosial)|\bjkk\b|\bjkm\b|\bjht\b/i,
            ppnpn: /ppnpn|pppn|pegawai pemerintah non pegawai negeri|pegawai non asn|tenaga honorer|paruh waktu|tenaga kontrak|\bthr\b|tunjangan hari raya/i,
            honor: /honor|insentif|narasumber|narsum|\bpembahas\b|moderator|rohaniawan|\btunjangan\b|uang lembur|\blembur\b/i,
            uang: /uang (saku|harian|representasi|transport|makan (pns|pppk|lembur))|transport(asi)? lokal|lumpsum|lump sum|biaya transport(asi)? (peserta|narasumber)/i,
            pungutan: /\bpajak\b|\bpbb\b|\bstnk\b|retribusi|bea (materai|meterai)|biaya tol|\btol\b|e-?toll|\bparkir\b|biaya administrasi bank/i,
            natura: /makan (taruna|siswa|peserta didik|mahasiswa|kadet)|konsumsi (taruna|siswa|peserta didik)|ransum|(seragam|pakaian( dinas)?|perlengkapan) (taruna|siswa|peserta didik)/i,
            bantuan: /beasiswa|biaya pendidikan|\bspp\b|uang kuliah|tugas belajar|izin belajar|bantuan (pemerintah|biaya|uang|dana|sosial|langsung)|\bbanpem\b|hadiah (uang|lomba)/i,
            meeting: /paket meeting|full ?board|full ?day|half ?day|fullboard|fullday|halfday|sewa (ruang|gedung|hall|aula)|ruang (rapat|pertemuan)|akomodasi|penginapan|\bhotel\b|\bkamar\b|paket (kegiatan|pertemuan)/i,
            eo: /hiburan|\bmc\b|master of ceremony|pembawa acara|dekorasi|sound ?system|dokumentasi|event organi[sz]er|\beo\b|panggung|lighting|backdrop/i,
            pengelolaan: /pengelolaan kegiatan|manajemen proyek|biaya umum/i,
            rapatBlu: /paket (meeting|full|half|rapat|pertemuan)|full ?board|full ?day|half ?day/i,
            pjlpTegas: /\bpjlp\b|jasa lainnya perorangan|penyedia jasa (lainnya )?perorangan|outsourc/i,
            paruhWaktu: /paruh waktu|\bpppk\b|\bp3k\b|ppnpn/i,
            thr: /\bthr\b|tunjangan hari raya/i,
            // Barang/jasa yang jelas bukan pembayaran ke orang: judul honor, BPJS atau
            // lembur di atasnya tidak berlaku untuk item seperti ini.
            barang: /langganan|aplikasi|lisensi|internet|\bzoom\b|air ?time|pengiriman|keperluan (sehari|perkantoran|kantor)|penyelenggaraan perkantoran|\batk\b|alat tulis|penggandaan|foto ?cop|pencetakan|\bcetak\b|spanduk|baliho|banner|\bsewa\b|pemeliharaan|perbaikan|suku cadang|bahan bakar|\bbbm\b|pakaian (dinas|kerja)|seragam pegawai|jamuan|(konsumsi|makan|snack) rapat|peralatan|inventaris|obat|event organi[sz]er|jasa pengujian/i,
            // Baris pagu yang ditahan, bukan kebutuhan yang bisa dibuatkan paket.
            ditahan: /^[\s>*-]*(efisiensi|blokir)\b|\b(anggaran|pagu|dana) (yang )?di ?blokir\b/i,
            // Nama paket yang jelas menyebut pengadaan (dipakai sebelum menyarankan batal).
            namaPaket: /paket meeting|\bmeeting\b|full ?board|full ?day|half ?day|event organi[sz]er|\bpjlp\b|outsourc/i,
            bop: /\bbop\b|biaya operasional penyuluh/i,
            transportBantuan: /\bbantuan\b[^\n]*transport|dukungan pkl[^\n]*transport/i
        };
        // Isi item saja sudah menunjukkan pembayaran ke orang atau pungutan.
        const orang = (t) => has(RE.bpjs, t) || has(RE.thr, t) || has(RE.honor, t) || has(RE.uang, t) || has(RE.pungutan, t) || has(RE.bantuan, t);

        // Listrik, telepon, dan air: PPK yang menentukan pengadaan atau bukan (keputusan
        // pengguna 22 Des 2026). Dikenali dari akunnya; di akun jasa BLU dari uraiannya.
        // Langganan internet yang ditaruh di akun listrik bukan listrik.
        const LAYANAN = { 522111: 'listrik', 522112: 'telepon', 522113: 'air' };
        function layanan(akun, isi) {
            const s = isi || '';
            if (/i?internet|indihome|bandwi/i.test(s)) return '';
            if (LAYANAN[akun]) return LAYANAN[akun];
            if (!/^(521111|525113)$/.test(akun || '')) return '';
            const m = /^[\s>*-]*(?:biaya |belanja |pembayaran )?(?:langganan |rekening |tagihan )(?:daya )?(listrik|telepon|telpon|air|pdam)\b/i.exec(s);
            return m ? { listrik: 'listrik', telepon: 'telepon', telpon: 'telepon', air: 'air', pdam: 'air' }[m[1].toLowerCase()] : '';
        }

        // adaPjlp: akun yang sama memuat PJLP. ppk: pilihan PPK { listrik, telepon, air }.
        function item(akun, uraian, grup, adaPjlp, ppk) {
            const A = akun || '';
            const isi = uraian || '';
            const barang = has(RE.barang, isi) && !orang(isi);
            const u = barang ? isi : `${grup || ''} ${isi}`;
            if (/^51/.test(A)) return { kelas: 'NP', alasan: 'Belanja pegawai (gaji/tunjangan)' };
            if (has(RE.ditahan, isi)) return { kelas: 'CEK', alasan: 'Anggaran efisiensi/blokir: belum bisa dibuatkan paket' };
            const jasa = layanan(A, isi);
            if (jasa && ppk && ppk[jasa] === 'NP') return { kelas: 'NP', alasan: `${jasa.charAt(0).toUpperCase() + jasa.slice(1)}: non-pengadaan menurut pilihan PPK`, layanan: jasa };
            if (jasa) return { kelas: 'P', alasan: 'Belanja barang/jasa', layanan: jasa };
            const paruh = has(RE.paruhWaktu, isi);
            if (!barang && paruh && /pjlp/i.test(isi)) return { kelas: 'CEK', alasan: 'Campuran PJLP dan PPPK paruh waktu: hanya bagian PJLP yang pengadaan' };
            // BPJS dan THR mengikuti orangnya. Milik PPPK paruh waktu bukan pengadaan, tetapi
            // milik PJLP biasanya masuk nilai kontraknya: 11 satker mengumumkannya begitu.
            if (!barang && !paruh && (has(RE.bpjs, isi) || has(RE.thr, isi)) &&
                (has(RE.pjlp, isi) || (!has(RE.paruhWaktu, grup) && (adaPjlp || has(RE.pjlpTegas, grup))))) {
                return { kelas: 'CEK', alasan: 'BPJS/THR untuk PJLP: ikut pengadaan bila termasuk nilai kontrak PJLP', opsional: true };
            }
            if (has(RE.bpjs, u)) return { kelas: 'NP', alasan: 'Iuran BPJS / jaminan sosial' };
            // "Honorarium ... (PJLP)" tetap PJLP walaupun judul di atasnya PPPK paruh waktu.
            if (!barang && has(RE.pjlpTegas, isi) && !has(RE.paruhWaktu, isi) && !has(RE.thr, isi)) return { kelas: 'P', alasan: 'PJLP / jasa lainnya perorangan (pengadaan)' };
            if (!barang && has(RE.ppnpn, u)) return { kelas: 'NP', alasan: 'Honor PPNPN' };
            if (has(RE.pjlp, u)) return { kelas: 'P', alasan: 'PJLP / jasa lainnya perorangan (pengadaan)' };
            // Uang harian selalu dibayar ke orangnya, juga pada rapat fullboard.
            if (/^5241|^525115$/.test(A) && /uang harian/i.test(isi)) return { kelas: 'NP', alasan: 'Uang harian perjalanan / rapat' };
            if (/^5241/.test(A)) {
                if (/^52411[49]$/.test(A) && has(RE.meeting, u)) return { kelas: 'P', alasan: 'Paket meeting / penginapan hotel (pengadaan, metode Dikecualikan)' };
                if (/^52411[49]$/.test(A) && has(RE.eo, u)) return { kelas: 'P', alasan: 'Komponen EO pada paket meeting' };
                return { kelas: 'NP', alasan: 'Perjalanan dinas' };
            }
            if (A === '525115') {
                return has(RE.rapatBlu, isi) && !orang(isi) ? { kelas: 'P', alasan: 'Paket meeting (pengadaan, metode Dikecualikan)' }
                    : { kelas: 'NP', alasan: 'Perjalanan dinas BLU' };
            }
            if (A === '525111' || /^52517/.test(A)) return { kelas: 'NP', alasan: 'Gaji / imbalan kerja pegawai BLU' };
            if (['521115', '521213', '521214'].includes(A)) return { kelas: 'NP', alasan: 'Honorarium' };
            if (has(RE.honor, u)) return { kelas: 'NP', alasan: 'Honor / insentif' };
            if (has(RE.uang, u)) return { kelas: 'NP', alasan: 'Uang saku / uang harian / transport' };
            if (has(RE.pungutan, u)) return { kelas: 'NP', alasan: 'Pajak / retribusi / tol' };
            if (has(RE.bop, isi)) return { kelas: 'CEK', alasan: 'Biaya operasional penyuluh: pengadaan hanya bila dibelanjakan lewat penyedia, bukan uang ke penyuluh' };
            if (has(RE.transportBantuan, isi)) return { kelas: 'CEK', alasan: 'Bantuan transport: pengadaan hanya bila memakai penyedia angkutan' };
            if (has(RE.natura, u)) return { kelas: 'CEK', alasan: 'Bantuan natura taruna/peserta (makan/seragam): pengadaan bila lewat kontrak katering/penyedia' };
            if (has(RE.bantuan, u)) return { kelas: 'NP', alasan: 'Bantuan / beasiswa / biaya pendidikan' };
            if (A === '522151') return { kelas: 'CEK', alasan: 'Jasa profesi selain honor: cek apakah dikontrakkan' };
            if (/^526/.test(A)) return { kelas: 'CEK', alasan: 'Belanja barang untuk diserahkan: pengadaan bila berupa barang' };
            if (/^5[678]/.test(A) || /^5[45]/.test(A)) return { kelas: 'CEK', alasan: 'Bansos/hibah/lainnya: pengadaan hanya bila berupa barang/jasa' };
            if (/^53/.test(A) && has(RE.pengelolaan, u)) return { kelas: 'CEK', alasan: 'Biaya pengelolaan kegiatan pada belanja modal (umumnya honor/perjalanan)' };
            if (/^5[23]/.test(A)) return { kelas: 'P', alasan: /^53/.test(A) ? 'Belanja modal' : 'Belanja barang/jasa' };
            return { kelas: 'CEK', alasan: 'Akun tidak dikenali' };
        }
        // Item ini orang PJLP (bukan BPJS/THR-nya, bukan PPPK paruh waktu).
        const orangPjlp = (isi) => has(RE.pjlp, isi) && !has(RE.paruhWaktu, isi) && !has(RE.bpjs, isi) && !has(RE.thr, isi);
        // Nama paketnya sendiri menyebut pengadaan, bukan pembayaran ke orang.
        const namaPengadaan = (nama) => has(RE.namaPaket, nama) && !has(RE.paruhWaktu, nama) && !orang(nama);
        return { item, orangPjlp, namaPengadaan };
    })();

    // Pilihan PPK untuk listrik, telepon, dan air: 'P' (pengadaan, perlu paket di RUP) atau
    // 'NP'. Disimpan per satker di browser ini; bawaannya pengadaan.
    const LAYANAN_NAMA = { listrik: 'Listrik', telepon: 'Telepon', air: 'Air' };
    const kunciPpk = () => 'srx-ppk-' + (ctx.satkerKode || ctx.idSatker || 'umum');
    function muatPilihanPpk() {
        let s = {};
        try { s = JSON.parse(localStorage.getItem(kunciPpk()) || '{}') || {}; } catch (e) { /* pakai bawaan */ }
        for (const k of Object.keys(LAYANAN_NAMA)) ctx.ppk[k] = s[k] === 'NP' ? 'NP' : 'P';
    }
    function simpanPilihanPpk() {
        try { localStorage.setItem(kunciPpk(), JSON.stringify(ctx.ppk)); return true; } catch (e) { return false; }
    }

    // Tandai setiap item RKA, lalu jumlahkan per akun: akun.paguPengadaan adalah
    // pagu akun dikurangi item non-pengadaan, dan dipakai sebagai batas paket.
    function classifyRka(rka) {
        const rows = rka.rows;
        const tot = { P: 0, NP: 0, CEK: 0 };
        const akunSum = new Map();
        const pjlp = new Set();
        rka.layanan = {};
        for (const r of rows) if (r.kind === 'item' && r.pagu && Classify.orangPjlp(r.uraian)) pjlp.add(r.akunI);
        for (const r of rows) {
            if (r.kind !== 'item') continue;
            const ak = rows[r.akunI];
            if (!ak) continue;
            const grup = r.judulI >= 0 ? rows[r.judulI].uraian : '';
            const c = r.synthetic ? Classify.item(ak.code, ak.uraian, '', false, ctx.ppk) : Classify.item(ak.code, r.uraian, grup, pjlp.has(ak.i), ctx.ppk);
            r.kelas = c.kelas;
            r.alasan = c.alasan;
            r.layanan = c.layanan || '';
            r.opsional = !!c.opsional;
            if (c.layanan && typeof r.pagu === 'number') rka.layanan[c.layanan] = (rka.layanan[c.layanan] || 0) + r.pagu;
            if (typeof r.pagu !== 'number') continue;
            const s = akunSum.get(ak.i) || { P: 0, NP: 0, CEK: 0, alasanNP: new Set() };
            s[c.kelas] += r.pagu;
            if (c.kelas === 'NP') s.alasanNP.add(c.alasan);
            akunSum.set(ak.i, s);
            tot[c.kelas] += r.pagu;
        }
        for (const r of rows) {
            if (r.kind === 'judul') {
                const kids = r.children.map(i => rows[i]);
                const k = new Set(kids.map(x => x.kelas));
                r.kelas = k.size === 1 ? kids[0].kelas : k.size ? 'MIX' : '';
            } else if (r.kind === 'akun') {
                const s = akunSum.get(r.i) || { P: 0, NP: 0, CEK: 0, alasanNP: new Set() };
                r.sumKelas = s;
                r.kelas = s.NP > 0 && !s.P && !s.CEK ? 'NP' : !s.NP && !s.CEK ? 'P' : 'MIX';
                r.alasanNP = Array.from(s.alasanNP).join('; ');
                r.paguPengadaan = Math.max(0, (Number(r.pagu) || 0) - s.NP);
            }
        }
        rka.kelasTotal = tot;
        // Satu akun bisa muncul dua kali di sub komponen yang sama bila sumber dananya dua
        // (RM dan PNBP/BLU). MAK paketnya sama, jadi batasnya jumlah kedua baris itu.
        const perKey = new Map();
        for (const r of rows) if (r.kind === 'akun') { if (!perKey.has(r.key)) perKey.set(r.key, []); perKey.get(r.key).push(r); }
        rka.kembar = new Map();
        for (const [key, rs] of perKey) {
            if (rs.length < 2) continue;
            const jml = (f) => rs.reduce((t, r) => t + (Number(f(r)) || 0), 0);
            const s = { P: jml(r => r.sumKelas.P), NP: jml(r => r.sumKelas.NP), CEK: jml(r => r.sumKelas.CEK) };
            rka.kembar.set(key, Object.assign({}, rs[0], {
                pagu: jml(r => r.pagu), paguPengadaan: jml(r => r.paguPengadaan), sumKelas: s,
                kelas: s.NP > 0 && !s.P && !s.CEK ? 'NP' : !s.NP && !s.CEK ? 'P' : 'MIX',
                alasanNP: Array.from(new Set(rs.map(r => r.alasanNP).filter(Boolean))).join('; ')
            }));
        }
        return rka;
    }
    // Baris akun menurut MAK, dengan pagu gabungan bila akun itu punya dua sumber dana.
    const akunRka = (rka, key) => (rka.kembar && rka.kembar.get(key)) || rka.byKey.get(key);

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

    // ═════════════════════════════════════════════════════ SANDING & USULAN ══
    // Paket dicocokkan ke RKA lewat MAK (tingkat akun). Di dalam satu akun,
    // tiap baris anggaran paket dipasangkan ke item detail RKA yang namanya
    // paling mirip dan/atau nilainya sama persis. Pasangan itu yang menjadi dasar
    // usulan; tidak ada pembagian selisih otomatis bila satu akun dipakai
    // beberapa paket tanpa pasangan nama yang jelas.
    const STOP = new Set(('dan untuk yang dengan pada dari atas bagi ke di dalam oleh serta atau ini itu tersebut ' +
        'sebagai belanja pengadaan paket kegiatan lainnya lain tahun anggaran bulan kali orang unit buah the of ' +
        'per sbm keperluan kebutuhan').split(' '));

    // Sinonim yang lazim di nama paket vs uraian RKA (penyedia jasa, dsb.).
    const SYN = {
        kebersihan: 'cleaning', clening: 'cleaning', cleaning: 'cleaning', pramubakti: 'cleaning',
        pengamanan: 'satpam', keamanan: 'satpam', security: 'satpam', satpam: 'satpam',
        bandwitch: 'internet', bandwidth: 'internet', bandwith: 'internet',
        meubeler: 'meubelair', mebel: 'meubelair', mebeler: 'meubelair', mebelair: 'meubelair',
        laptop: 'komputer', notebook: 'komputer', pemeliharan: 'pemeliharaan', perawatan: 'pemeliharaan',
        konsumsi: 'makan', mamin: 'makan', snack: 'makan', kudapan: 'makan'
    };

    const PHRASE = [
        [/\[[^\]]*\]/g, ' '],                                   // "[8 BULAN x 1 PKT]" = volume, bukan nama
        [/\b(clea?ning|clening)\s+service\b|\b(tenaga|petugas|jasa)\s+kebersihan\b/g, ' cleaning '],
        [/\bsatuan\s+pengamanan\b|\b(tenaga|petugas)\s+(keamanan|pengamanan)\b/g, ' satpam ']
    ];

    const PENDEK = new Set(['ac', 'pc', 'tv']);       // dua huruf, tetapi memang nama barang

    function tokenize(s) {
        const out = new Set();
        let txt = String(s || '').toLowerCase();
        for (const [re, to] of PHRASE) txt = txt.replace(re, to);
        txt.replace(/[^a-z0-9]+/g, ' ').split(' ').forEach(t => {
            if ((t.length >= 3 || PENDEK.has(t)) && !/^\d+$/.test(t) && !STOP.has(t)) out.add(SYN[t] || t);
        });
        out.tanda = tandaNama(s);
        return out;
    }

    // Penanda yang membedakan dua kebutuhan bernama hampir sama: "Roda 4" dan "Roda 6",
    // "Kelompok I" dan "II", "Genset 50 KVA" dan "104 KVA", makan dan snack.
    // Hasil: kata sebelum angka (atau satuannya) -> himpunan nilainya.
    const ROMAWI = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12' };
    const UKURAN = new Set('kva kw pk gt inch inchi mm cm m2 m3 liter ltr watt'.split(' '));
    const KATA_SATUAN = new Set('org orang pegawai peg siswa taruna peserta mhs dosen dsn bln bulan thn hari jam kali keg kegiatan kgt pkt paket unit set buah lbr lembar rim stel pcs eks exp titik sks kelas'.split(' '));
    const SATUAN_VOLUME = /\b\d+([.,]\d+)?\s*(x\b|%|(org|orang|or|oh|ok|oj|ob|pegawai|peg|siswa|taruna|peserta|mhs|dosen|dsn|bln|bulan|thn|tahun|hr|hari|jam|kali|keg|kegiatan|kgt|pkt|paket|unit|set|buah|bh|lbr|lembar|rim|stel|pcs|eks|exp|titik|ls|sks|mk|kelas)\b)/g;
    function tandaNama(s) {
        const m = new Map();
        const add = (k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
        const t = String(s || '').toLowerCase().replace(/\[[^\]]*\]/g, ' ').replace(SATUAN_VOLUME, ' ').replace(/\btk\b\.?/g, 'tingkat');
        const k = t.replace(/[^a-z0-9]+/g, ' ').trim().split(' ');
        let kata = '';
        for (let j = 0; j < k.length; j++) {
            const x = k[j];
            const hurufLepas = /^[a-h]$/.test(x) && !(k[j - 1] || '--').match(/^[a-z]$/) && !(k[j + 1] || '--').match(/^[a-z]$/);
            const nilai = /^\d{1,3}$/.test(x) ? String(Number(x)) : ROMAWI[x] || (hurufLepas ? x : '');
            if (nilai) {
                if (UKURAN.has(k[j + 1])) add(k[j + 1], nilai);
                else if (kata) add(kata, nilai);
            } else if (x !== 'dan' && x !== 'atau') {
                kata = /^[a-z]{3,}$/.test(x) ? x : '';
            }
        }
        if (/\bmakan(an)?\b/.test(t)) add('=saji', 'makan');
        if (/\bsnack\b|\bkudapan\b/.test(t)) add('=saji', 'snack');
        return m;
    }
    // Penanda yang sama-sama disebut tetapi nilainya tidak ada yang sama: bukan barang yang sama.
    function bedaTanda(a, b) {
        if (!a.tanda || !b.tanda) return false;
        for (const [k, v] of a.tanda) {
            const o = b.tanda.get(k);
            if (o && !Array.from(v).some(x => o.has(x))) return true;
        }
        return false;
    }

    // Kata umum yang muncul di banyak nama paket tetapi jarang membedakan
    // kebutuhan (jenis jasa, nama unit/lokasi): bobotnya dikecilkan.
    const GENERIC_WORDS = new Set(('jasa biaya gedung kantor operasional sekretariat perkantoran layanan penyelenggaraan ' +
        'penyediaan umum satker bppsdm kkp pusat balai politeknik sekolah akademi kampus badan kelautan perikanan ' +
        'kementerian pendidikan pelatihan penyuluhan').split(' '));

    function buildIdf(rka) {
        const df = new Map();
        let n = 0;
        for (const r of rka.rows) {
            if (r.kind !== 'item' && r.kind !== 'judul') continue;
            n++;
            for (const t of tokenize(r.uraian)) df.set(t, (df.get(t) || 0) + 1);
        }
        const N = Math.max(1, n);
        const w = (t) => Math.log(1 + N / ((df.get(t) || 0) + 1)) * (GENERIC_WORDS.has(t) ? 0.35 : 1);
        w.seen = (t) => df.has(t);
        return w;
    }

    // Kemiripan berbobot (token jarang = lebih berarti): rata-rata Dice dan
    // koefisien overlap. Token yang berbagi awalan ≥5 huruf dihitung 0,8.
    function sim(a, b, w) {
        if (!a.size || !b.size || bedaTanda(a, b)) return 0;
        // a = nama paket. Kata yang tidak pernah muncul di RKA (nama satker,
        // lokasi, "TA 2027") tidak bisa cocok dengan apa pun, jadi tidak dihitung.
        let wa = 0, wb = 0, inter = 0;
        for (const t of a) if (!w.seen || w.seen(t)) wa += w(t);
        if (!wa) return 0;
        for (const t of b) {
            const x = w(t);
            wb += x;
            if (a.has(t)) { inter += x; continue; }
            if (t.length >= 5) {
                for (const u of a) {
                    if (u.length >= 5 && (u.startsWith(t.slice(0, 5)) && (u.startsWith(t) || t.startsWith(u)))) { inter += 0.8 * x; break; }
                }
            }
        }
        const dice = (2 * inter) / (wa + wb);
        const over = inter / Math.min(wa, wb);
        return Math.min(1, 0.5 * dice + 0.5 * over);
    }

    // Satuan yang bisa dipasangkan ke baris anggaran paket: item bernilai, atau
    // satu subjudul ("> ...") beserta seluruh itemnya bila subjudul itu punya
    // lebih dari satu item.
    function unitsOf(rka, itemRows) {
        const units = [];
        for (const r of itemRows) {
            if (r.kelas === 'NP') continue;      // non-pengadaan tidak boleh jadi pasangan paket
            if (r.kind === 'item' && typeof r.pagu === 'number' && r.pagu !== 0) {
                const head = r.judulI >= 0 ? rka.rows[r.judulI].uraian : '';
                units.push({ kind: 'item', rows: [r], pagu: r.pagu, akunKey: r.key, tok: tokenize(r.uraian + ' ' + head) });
            } else if (r.kind === 'judul') {
                const kids = r.children.map(i => rka.rows[i]).filter(x => typeof x.pagu === 'number' && x.pagu !== 0 && x.kelas !== 'NP');
                if (kids.length > 1) {
                    units.push({ kind: 'judul', head: r, rows: kids, pagu: kids.reduce((t, x) => t + x.pagu, 0),
                                 akunKey: r.key, tok: tokenize(r.uraian) });
                } else if (!r.children.length && typeof r.pagu === 'number' && r.pagu !== 0) {
                    units.push({ kind: 'item', rows: [r], pagu: r.pagu, akunKey: r.key, tok: tokenize(r.uraian) });
                }
            }
        }
        return units;
    }

    // Pasangkan baris paket ke satuan RKA. taken: Set indeks baris RKA yang
    // sudah dipakai paket lain (berlaku lintas grup). Urutannya:
    //  1) satu-ke-satu menurut skor (nama mirip dan/atau nilai sama persis);
    //  2) satu baris paket = gabungan 2-3 item yang jumlahnya sama persis;
    //  3) baris yang tersisa boleh "menumpang" item yang sudah berpasangan bila
    //     namanya jelas mirip — satu item RKA memang sering dipakai beberapa paket.
    // Kata yang sama harus ada yang menunjuk barangnya. Kata dari nama akun ("pemeliharaan"
    // di 523121) dan kata umum dimiliki hampir semua item di akun itu.
    function samaBarang(L, u) {
        if (!L.akunTok) return true;
        for (const t of L.tok) {
            if (L.akunTok.has(t) || GENERIC_WORDS.has(t)) continue;
            if (u.tok.has(t)) return true;
            if (t.length >= 5) for (const x of u.tok) if (x.length >= 5 && !L.akunTok.has(x) && (x.startsWith(t) || t.startsWith(x))) return true;
        }
        return false;
    }
    const persis = (L, u) => namaInti((u.head || u.rows[0]).uraian) === namaInti(L.pkg.nama);
    function pairLines(lines, units, w, taken, minSim) {
        const MIN = minSim || 0.45;
        // Nama saja tidak cukup bila namanya umum, atau paketnya memuat beberapa item
        // sedangkan pasangannya hanya satu item.
        const satuItem = units.filter(u => u.kind === 'item').length === 1;
        const bolehNama = (L, u) => persis(L, u) || satuItem || (!L.umum && !(L.banyak && u.kind === 'item') && samaBarang(L, u));
        const free = (u) => u.rows.every(r => !taken.has(r.i)) && !(u.head && taken.has(u.head.i));
        const take = (u, L) => {
            u.rows.forEach(r => taken.add(r.i));
            if (u.head) taken.add(u.head.i);
            (u.lines = u.lines || []).push(L);
        };
        const amountCount = new Map();
        units.forEach(u => { const k = Math.round(u.pagu); amountCount.set(k, (amountCount.get(k) || 0) + 1); });
        const lineAmount = new Map();
        lines.forEach(l => { const k = Math.round(l.line.pagu); lineAmount.set(k, (lineAmount.get(k) || 0) + 1); });
        const cand = [];
        for (const L of lines) {
            for (const u of units) {
                if (!free(u) || bedaTanda(L.tok, u.tok)) continue;
                const s = sim(L.tok, u.tok, w);
                const eq = Math.abs(u.pagu - L.line.pagu) <= 1;
                const unik = eq && amountCount.get(Math.round(u.pagu)) === 1 && lineAmount.get(Math.round(L.line.pagu)) === 1;
                if ((s >= MIN && bolehNama(L, u)) || (eq && s >= 0.2) || unik) {
                    cand.push({ L, u, s, eq, score: s + (eq ? 0.6 : 0) + (u.kind === 'judul' ? 0.02 : 0) });
                }
            }
        }
        cand.sort((a, b) => b.score - a.score);
        for (const c of cand) {
            if (c.L.pair || !free(c.u)) continue;
            c.L.pair = { units: [c.u], s: c.s, how: c.eq ? (c.s >= 0.2 ? 'nama & nilai' : 'nilai sama persis') : 'kemiripan nama' };
            take(c.u, c.L);
        }
        for (const L of lines) {
            if (L.pair) continue;
            const pool = units.filter(u => u.kind === 'item' && free(u))
                .map(u => ({ u, s: sim(L.tok, u.tok, w) })).filter(x => x.s >= 0.15)
                .sort((a, b) => b.s - a.s).slice(0, 24);
            let best = null;
            const target = L.line.pagu;
            for (let i = 0; i < pool.length; i++) {
                for (let j = i + 1; j < pool.length; j++) {
                    const s2 = pool[i].u.pagu + pool[j].u.pagu;
                    if (Math.abs(s2 - target) <= 1) {
                        const avg = (pool[i].s + pool[j].s) / 2;
                        if (!best || avg > best.avg) best = { set: [pool[i], pool[j]], avg };
                    }
                    for (let k = j + 1; k < pool.length; k++) {
                        if (Math.abs(s2 + pool[k].u.pagu - target) <= 1) {
                            const avg = (pool[i].s + pool[j].s + pool[k].s) / 3;
                            if (!best || avg > best.avg) best = { set: [pool[i], pool[j], pool[k]], avg };
                        }
                    }
                }
            }
            if (best && best.avg >= 0.2) {
                L.pair = { units: best.set.map(x => x.u), s: best.avg, how: 'jumlah beberapa item sama persis' };
                best.set.forEach(x => take(x.u, L));
            }
        }
        for (const L of lines) {
            if (L.pair) continue;
            let best = null;
            for (const u of units) {
                if (!u.lines || !u.lines.length || !bolehNama(L, u)) continue;
                const s = sim(L.tok, u.tok, w);
                if (s >= MIN && (!best || s > best.s)) best = { u, s };
            }
            if (best) {
                L.pair = { units: [best.u], s: best.s, how: 'item dipakai bersama', shared: true };
                best.u.lines.push(L);
            }
        }
    }

    // Status baris yang sudah berpasangan, dilihat dari sisi item: item yang
    // dipakai beberapa paket dibandingkan dengan jumlah paket-paket itu.
    // muat: berapa rupiah paket di akun ini masih boleh naik sebelum melewati pagu akun.
    function judgePairs(lines, hasUnpaired, muat) {
        for (const L of lines) {
            if (!L.pair) continue;
            const units = L.pair.units;
            const rp = units.reduce((t, u) => t + u.pagu, 0);
            L.rkaPagu = rp;
            const sharers = units.length === 1 ? (units[0].lines || []) : [L];
            if (sharers.length > 1) {
                const tot = sharers.reduce((t, x) => t + x.line.pagu, 0);
                L.sharedWith = sharers.filter(x => x !== L);
                L.sharedSum = tot;
                L.status = Math.abs(tot - rp) <= 1 ? 'COCOK' : 'BERBAGI';
            } else if (Math.abs(rp - L.line.pagu) <= 1) {
                L.status = 'COCOK';
            } else if (L.pair.how === 'kemiripan nama' && L.pair.s < 0.8 && !persis(L, units[0]) &&
                       (rp < 0.4 * L.line.pagu || rp > 2.5 * L.line.pagu)) {
                // Namanya hanya agak mirip dan nilainya jauh berbeda: mungkin barang lain.
                L.status = 'MIRIP_RAGU';
            } else if (rp > L.line.pagu && hasUnpaired &&
                       !(muat != null && rp - L.line.pagu <= muat + 1 && (L.pair.how === 'sama dengan uraian paket' || (units.length === 1 && persis(L, units[0]))))) {
                // Item lebih besar dari paket, tetapi akun yang sama memuat paket lain
                // tanpa pasangan: kelebihannya bisa jadi milik paket-paket itu.
                L.status = 'SELISIH_RAGU';
            } else {
                L.status = 'SELISIH';
            }
        }
    }

    // Uraian paket penyedia berisi daftar item bernomor dari RKA saat paket dibuat:
    // "1. Bahan Komputer ( 2, pkt, @ 458500 ); 2. Makan Rapat ( 100, OK, @ 57000 );"
    // Yang diketik tangan juga dibaca: "(18 OK, @ 57.000)", atau tanpa nomor urut.
    function itemUraian(uraian) {
        const out = [];
        const uang = (s) => Number(/^\d{1,3}([.,]\d{3})+$/.test(s || '') ? s.replace(/[.,]/g, '') : s);
        String(uraian || '').split(/\n|;\s*(?=\d+\.\s)/).forEach(t => {
            const m = /^\s*\d+\.\s*(.+?)(?:\s*\(\s*([\d.]+)\s*,?[^,()@]*,?\s*@\s*([\d.,]*\d)\s*\))?\s*;?\s*$/.exec(t) ||
                /^\s*([^\d\s].*?)\s*\(\s*([\d.]+)\s*,?[^,()@]*,?\s*@\s*([\d.,]*\d)\s*\)\s*;?\s*$/.exec(t);
            if (!m) return;
            const vol = Number(m[2]), harga = uang(m[3]);
            out.push({ nama: m[1].trim(), vol: vol || 0, nilai: vol > 0 && harga > 0 ? vol * harga : null });
        });
        return out;
    }

    // Nama tiap baris anggaran paket. Urutan baris di SiRUP tidak sama dengan urutan
    // uraian, jadi pasangannya dicari dari nilai (volume x harga, harga satuannya
    // dibulatkan SiRUP); sisanya hanya bila tinggal satu baris dan satu item.
    function namaBaris(lines, uraian) {
        const L = lines.slice(), I = itemUraian(uraian);
        if (L.length < 2 || !I.length) return;
        const pas = (l, it) => it.nilai != null && Math.abs(it.nilai - l.line.pagu) <= Math.max(1, it.vol);
        for (let lagi = true; lagi;) {
            lagi = false;
            for (const l of L.slice()) {
                const c = I.filter(it => pas(l, it));
                if (c.length !== 1 || L.filter(x => pas(x, c[0])).length !== 1) continue;
                l.nama = c[0].nama;
                L.splice(L.indexOf(l), 1);
                I.splice(I.indexOf(c[0]), 1);
                lagi = true;
            }
        }
        if (L.length === 1 && I.length === 1) L[0].nama = I[0].nama;
        // Beberapa baris bernilai sama di MAK yang sama: siapa memakai nama yang mana
        // tidak berpengaruh, asalkan jumlah barisnya sama dengan jumlah itemnya.
        for (const l of L.slice()) {
            if (l.nama) continue;
            const kembar = L.filter(x => !x.nama && x.line.key === l.line.key && Math.abs(x.line.pagu - l.line.pagu) <= 1);
            const c = I.filter(it => pas(l, it));
            if (kembar.length < 2 || kembar.length !== c.length || L.some(x => !kembar.includes(x) && c.some(it => pas(x, it)))) continue;
            kembar.forEach((x, i) => { x.nama = c[i].nama; I.splice(I.indexOf(c[i]), 1); });
        }
    }
    const samaNama = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    // Nama item tanpa volumenya: "Snack Rapat [71 ORG x 2 KALI]" = "Snack Rapat".
    const namaInti = (s) => samaNama(String(s || '').replace(/\[[^\]]*\]/g, ' ').replace(/\bsbm\b/gi, ' '));

    // Item RKA yang dicakup tiap baris menurut uraian paketnya. Uraian hanya dipercaya
    // bila jumlah volume x harganya masih sama dengan pagu paket sekarang; uraian yang
    // tidak ikut diperbarui saat revisi terdahulu tidak dipakai.
    function isiBaris(lines, uraian) {
        const I = itemUraian(uraian);
        if (!lines.length || !I.length) return;
        if (lines.length === 1 && I.length > 1) lines[0].banyak = true;
        lines.forEach(l => { l.daftar = I.map(i => i.nama); });
        if (I.some(i => i.nilai == null)) return;
        const tol = Math.max(1, I.reduce((t, i) => t + i.vol, 0));
        if (Math.abs(I.reduce((t, i) => t + i.nilai, 0) - lines.reduce((t, l) => t + l.line.pagu, 0)) > tol) return;
        if (lines.length === 1) lines[0].isi = I.map(i => i.nama);
        else lines.forEach(l => { if (l.nama) l.isi = [l.nama]; });
    }

    // Pasangkan baris dengan semua item yang disebut uraian paketnya. Hanya bila setiap
    // nama ada tepat satu di akun itu dan tidak disebut baris lain.
    function pasangkanIsi(lines, units, taken) {
        const byName = new Map();
        for (const u of units) {
            if (u.kind !== 'item') continue;
            const k = namaInti(u.rows[0].uraian);
            byName.set(k, byName.has(k) ? null : u);
        }
        const klaim = new Map();
        const calon = [];
        for (const L of lines) {
            if (L.pair || !L.isi) continue;
            const us = L.isi.map(n => byName.get(namaInti(n)));
            const ada = Array.from(new Set(us.filter(u => u && u.rows.every(r => !taken.has(r.i)))));
            ada.forEach(u => klaim.set(u, (klaim.get(u) || 0) + 1));
            if (ada.length === us.length) calon.push([L, ada]);
        }
        for (const [L, us] of calon) {
            if (us.some(u => klaim.get(u) > 1)) continue;
            L.pair = { units: us, s: 1, how: 'sama dengan uraian paket' };
            us.forEach(u => { u.rows.forEach(r => taken.add(r.i)); u.lines = [L]; });
        }
    }

    // Nama paket yang isinya hanya nama akun ("Belanja Bahan", "Belanja Jasa Lainnya")
    // tidak menunjuk item mana pun, jadi tidak dipasangkan lewat kemiripan nama.
    function namaUmum(tok, akunUraian, w) {
        const ak = tokenize(akunUraian);
        return Array.from(tok).every(t => ak.has(t) || GENERIC_WORDS.has(t) || (w.seen && !w.seen(t)));
    }

    // Satu paket memakai satu akun sendirian lewat beberapa baris. Diusulkan hanya bila
    // semua baris punya nama, tiap item RKA punya satu baris bernama sama persis, dan
    // jumlah akhirnya sama dengan pagu akun. Baris yang itemnya sudah hilang dari RKA
    // dikeluarkan. Kalau satu syarat saja gagal: false, dan paketnya dicek manual.
    function pasangkanPaketTunggal(lines, units, akunPagu, taken) {
        const items = units.filter(u => u.kind === 'item');
        if (!items.length || lines.some(L => !L.nama)) return false;
        const byName = new Map();
        for (const u of items) {
            const k = samaNama(u.rows[0].uraian);
            if (!k || byName.has(k)) return false;
            byName.set(k, u);
        }
        const nl = lines.map(L => samaNama(L.nama));
        if (new Set(nl).size !== nl.length || !Array.from(byName.keys()).every(k => nl.includes(k))) return false;
        if (Math.abs(items.reduce((t, u) => t + u.pagu, 0) - akunPagu) > 1) return false;
        lines.forEach((L, i) => {
            const u = byName.get(nl[i]);
            if (!u) { L.status = 'ITEM_HILANG'; L.rkaPagu = 0; return; }
            L.pair = { units: [u], s: 1, how: 'nama sama persis' };
            u.lines = [L];
            u.rows.forEach(r => taken.add(r.i));
            L.rkaPagu = u.pagu;
            L.status = Math.abs(u.pagu - L.line.pagu) <= 1 ? 'COCOK' : 'SELISIH';
        });
        return true;
    }

    // Paket yang tampak tetap, tetapi item yang disebut di uraiannya kini bernilai lain di
    // RKA atau sudah tidak ada. Mengembalikan alasannya, atau '' bila tidak ada masalah.
    function isiBerubah(rka, semua, akun) {
        // Akun yang total paketnya sudah sama dengan pagu akun tidak perlu diperiksa.
        const pas = (L) => { const i = akun.get(L.line.key); return i && Math.abs(i.sisa) <= 1; };
        const L0 = semua[0];
        const aktif = semua.some(pas) ? [] : semua;
        if (!L0 || !L0.daftar || L0.daftar.length < 2 || !aktif.some(L => L.status === 'TANPA_PASANGAN')) return '';
        const items = [];
        for (const k of new Set(aktif.map(L => L.line.key))) {
            for (const r of rka.itemsByAkun.get(k) || []) if (r.kind === 'item' && r.kelas !== 'NP' && r.pagu) items.push(r);
        }
        const nama = Array.from(new Set(L0.daftar.map(namaInti)));
        const cocok = nama.map(n => items.filter(r => namaInti(r.uraian) === n));
        if (cocok.some(c => c.length > 1)) return '';
        const ada = cocok.filter(c => c.length === 1).map(c => c[0]);
        const total = aktif.reduce((t, L) => t + L.line.pagu, 0);
        const jumlah = ada.reduce((t, r) => t + r.pagu, 0);
        if (ada.length === nama.length) {
            return Math.abs(jumlah - total) <= 1 ? '' : `${nama.length} item yang disebut di uraian paket kini berjumlah ${rpTxt(jumlah)} di RKA, sedangkan paketnya ${rpTxt(total)}`;
        }
        if (!ada.length) return '';
        return `${nama.length - ada.length} dari ${nama.length} item yang disebut di uraian paket tidak ada lagi di RKA dengan nama itu`;
    }

    const REC = {
        BATAL:  { label: 'Potensi batal', act: 'PEMBATALAN', order: 0 },
        PECAH:  { label: 'Pecah (satu ke banyak)', act: 'SATU_KE_BANYAK', order: 1 },
        REVISI: { label: 'Revisi satu ke satu', act: 'SATU_KE_SATU', order: 2 },
        CEK:    { label: 'Cek manual', act: null, order: 3 },
        TETAP:  { label: 'Tetap', act: null, order: 4 },
        NONE:   { label: 'Belum disanding', act: null, order: 5 }
    };

    const adaDi = (L) => {
        const r = L.tempatLain.row;
        return `"${r.uraian.replace(/^[\s>-]+/, '')}" di ${r.key.split('.').slice(-3).join('.')} (${rpTxt(r.pagu)}) ${L.tempatLain.nilai ? 'nilainya sama' : 'namanya cocok'}`;
    };

    // Pindah MAK baru pasti bila namanya sama. Nilai yang kebetulan sama tanpa nama yang mirip,
    // atau untuk paket yang namanya hanya nama akun, tetap dugaan.
    function pastiPindah(L) {
        return /^(nama sama persis|sama dengan uraian paket)/.test(L.pair.how) || (/^nama & nilai/.test(L.pair.how) && !L.umum);
    }

    // Item opsional (BPJS/THR PJLP) yang jumlahnya tepat sama dengan selisih; [] bila tidak ada.
    function tanpaOpsional(items, selisih) {
        const o = items.filter(r => r.kind === 'item' && r.opsional && r.pagu > 0);
        if (selisih <= 1 || !o.length || o.length > 12) return [];
        for (let m = 1; m < (1 << o.length); m++) {
            let t = 0;
            for (let i = 0; i < o.length; i++) if (m & (1 << i)) t += o[i].pagu;
            if (Math.abs(t - selisih) <= 1) return o.filter((r, i) => m & (1 << i));
        }
        return [];
    }

    // Kebutuhan yang sama kadang pindah ke kode akun lain saat revisi (522191 -> 521111,
    // 523111 -> 532111). Sebelum paket disarankan batal, itemnya dicari di seluruh RKA:
    //  - nama dan nilainya sama persis, tepat satu, belum dipakai paket lain -> usulan pindah MAK;
    //  - hanya nama, atau nilai dengan sebagian nama, yang sama -> petunjuk untuk diperiksa.
    function cariDiAkunLain(rka, A, LR, taken, w) {
        const hilang = Array.from(LR.values()).filter(L => !L.pair && !L.rebutan && ['MAK_TIDAK_ADA', 'AKUN_NP', 'AKUN_KOSONG'].includes(L.status));
        if (!hilang.length) return;
        const penuh = (key) => { const i = A.akun.get(key); return !!i && i.sisa != null && i.sisa <= 1; };   // akunnya sudah habis oleh paket lain
        const calon = unitsOf(rka, rka.rows.filter(r => r.kind === 'item')).filter(u => u.pagu > 0 && !taken.has(u.rows[0].i));
        const nilaiKe = new Map();
        for (const u of calon) {
            const ak = tokenize((rka.byKey.get(u.akunKey) || {}).uraian || '');
            u.inti = namaInti(u.rows[0].uraian);
            const kata = Array.from(tokenize(u.rows[0].uraian)).filter(t => !GENERIC_WORDS.has(t) && !KATA_SATUAN.has(t));
            u.khas = kata.filter(t => !ak.has(t));
            u.kata = u.khas.length ? u.khas : kata;      // "Langganan Listrik" di akun Belanja Langganan Listrik
            const n = Math.round(u.pagu);
            nilaiKe.set(n, (nilaiKe.get(n) || 0) + 1);
        }
        const klaim = new Map();
        for (const L of hilang) {
            const nama = L.isi || (L.nama ? [L.nama] : [L.pkg.nama]);
            const tok = tokenize(nama.concat(L.daftar || [], L.pkg.nama).join(' '));
            const sub = L.line.segs.slice(0, 6).join('.') + '.';
            const teks = ' ' + namaInti(L.pkg.uraian) + ' ';
            const beda = (u) => u.akunKey !== L.line.key;
            const nilaiSama = (u) => Math.abs(u.pagu - L.line.pagu) <= 1;
            const sama = nama.map(n => calon.filter(u => beda(u) && u.khas.length && u.inti === namaInti(n)));
            const semua = sama.every(d => d.length === 1) ? Array.from(new Set(sama.map(d => d[0]))) : [];
            if (semua.length && L.status === 'MAK_TIDAK_ADA' && !L.umum && new Set(semua.map(u => u.akunKey)).size === 1 &&
                Math.abs(semua.reduce((t, u) => t + u.pagu, 0) - L.line.pagu) <= 1) {
                L.lain = semua;
                semua.forEach(u => klaim.set(u, (klaim.get(u) || 0) + 1));
                continue;
            }
            const skor = (u) => {
                if (bedaTanda(tokenize(nama[0]), tokenize(u.rows[0].uraian))) return 0;
                const kena = u.kata.filter(t => tok.has(t)).length;
                const persis = !!u.khas.length && (nama.some(n => namaInti(n) === u.inti) || (u.khas.length > 1 && teks.includes(' ' + u.inti + ' ')));
                const penuhNama = kena === u.khas.length && kena >= 2;
                // Akun yang sudah habis oleh paket lain hanya disebut bila nama itemnya jelas sama.
                if (penuh(u.akunKey) && !persis && !(penuhNama && kena >= 3)) return 0;
                // Nilai yang sama saja cukup bila tidak bulat dan hanya satu, atau di sub komponen yang sama.
                const n = Math.round(u.pagu);
                const khusus = nilaiSama(u) && nilaiKe.get(n) === 1 && (n % 100000 !== 0 || u.akunKey.startsWith(sub));
                const sebanding = u.pagu <= 3 * L.line.pagu && L.line.pagu <= 3 * u.pagu;
                return (persis ? 4 : penuhNama && (kena >= 3 || sebanding) ? 2 : 0) + (nilaiSama(u) && kena ? 3 : khusus ? 1 : 0);
            };
            const c = calon.filter(beda).map(u => ({ u, s: skor(u) })).filter(x => x.s).sort((a, b) => b.s - a.s || Math.abs(a.u.pagu - L.line.pagu) - Math.abs(b.u.pagu - L.line.pagu))[0];
            if (c) L.tempatLain = { row: c.u.rows[0], nilai: nilaiSama(c.u) };
        }
        for (const L of hilang) {
            if (!L.lain) continue;
            if (L.lain.some(u => klaim.get(u) > 1)) { L.tempatLain = { row: L.lain[0].rows[0], nilai: true }; continue; }
            L.pair = { units: L.lain, s: 1, how: 'nama & nilai sama di akun lain' };
            L.lain.forEach(u => { u.rows.forEach(r => taken.add(r.i)); u.lines = [L]; });
            L.status = 'PINDAH_MAK';
            L.rkaPagu = L.line.pagu;
            L.target = L.lain[0].akunKey;
        }
    }

    function analyze(rka, pkgs) {
        const A = { rupByPrefix: new Map(), pkg: new Map(), itemPair: new Map(), akun: new Map(), counts: {} };
        for (const p of pkgs) {
            for (const l of p.lines) {
                for (let k = 1; k <= l.segs.length; k++) {
                    const key = l.segs.slice(0, k).join('.');
                    const e = A.rupByPrefix.get(key) || { sum: 0, ids: new Set() };
                    e.sum += l.pagu; e.ids.add(p.id);
                    A.rupByPrefix.set(key, e);
                }
            }
        }
        if (!rka) {
            pkgs.forEach(p => A.pkg.set(p.id, { rec: 'NONE', label: REC.NONE.label, lines: p.lines.map(l => ({ line: l, status: 'NONE' })), changes: [] }));
            A.counts.NONE = pkgs.length;
            return A;
        }
        const w = buildIdf(rka);
        const taken = new Set();
        const LR = new Map();                    // `${pkgId}:${li}` -> hasil baris
        const groups = new Map();                // akunKey -> [L]
        const prefixGroups = new Map();          // prefiks MAK tak lengkap -> [L]
        const lost = [];                         // MAK lengkap yang akunnya tidak ada di file
        for (const p of pkgs) {
            const tok = tokenize(p.nama);
            for (const l of p.lines) {
                const L = { pkg: p, line: l, tok, pair: null, status: '', note: '' };
                LR.set(p.id + ':' + l.li, L);
                if (!(l.pagu > 0)) { L.status = 'NOL'; continue; }
                const node = rka.byKey.get(l.key);
                if (l.complete && node && node.kind === 'akun') {
                    if (!groups.has(l.key)) groups.set(l.key, []);
                    groups.get(l.key).push(L);
                } else if (!l.complete) {
                    if (l.segs.length >= 4 && node) {
                        if (!prefixGroups.has(l.key)) prefixGroups.set(l.key, []);
                        prefixGroups.get(l.key).push(L);
                    } else {
                        L.status = 'MAK_TIDAK_LENGKAP';
                        L.note = l.segs.length < 4 ? 'MAK terlalu pendek untuk dicocokkan' : 'Prefiks MAK tidak ada di file';
                    }
                } else {
                    lost.push(L);
                }
            }
            const isi = p.lines.map(l => LR.get(p.id + ':' + l.li)).filter(L => L.line.pagu > 0);
            namaBaris(isi, p.uraian);
            isiBaris(isi, p.uraian);
        }
        const rincianLengkap = pkgs.every(p => !p.detailError);
        // 1) Per akun.
        for (const [key, lines] of groups) {
            const akunRow = akunRka(rka, key);
            const isiAkun = rka.itemsByAkun.get(key) || [];
            const rupSum = lines.reduce((t, L) => t + L.line.pagu, 0);
            // Batas paket = pagu akun dikurangi item non-pengadaan (lihat classifyRka).
            let akunPagu = akunRow.paguPengadaan != null ? akunRow.paguPengadaan : (Number(akunRow.pagu) || 0);
            // BPJS/THR milik PJLP boleh ikut paket, boleh tidak. Bila total paket pas dengan
            // pagu akun tanpa sebagian item itu, satker memang tidak memasukkannya.
            const luar = tanpaOpsional(isiAkun, akunPagu - rupSum);
            akunPagu -= luar.reduce((t, r) => t + r.pagu, 0);
            const units = unitsOf(rka, luar.length ? isiAkun.filter(r => !luar.includes(r)) : isiAkun);
            const info = { key, akunRow, rupSum, akunPagu, paguTotal: Number(akunRow.pagu) || 0, np: akunRow.sumKelas ? akunRow.sumKelas.NP : 0,
                           sisa: akunPagu - rupSum, over: rupSum > akunPagu + 1, lines, status: 'ok' };
            A.akun.set(key, info);
            if (akunRow.kelas === 'NP') {
                // Seluruh isi akun non-pengadaan: paket di akun ini tidak perlu ada.
                lines.forEach(L => { L.status = 'AKUN_NP'; L.rkaPagu = 0; L.note = akunRow.alasanNP; });
                info.status = 'bad';
                continue;
            }
            const single = lines.length === 1 ? lines[0] : null;
            if (single && akunPagu > 0 && Math.abs(single.line.pagu - akunPagu) <= 1) {
                // Satu paket memakai seluruh pagu akun: cocok, apa pun rincian itemnya.
                const all = units.filter(u => u.kind === 'item' && u.rows.every(r => !taken.has(r.i)));
                single.pair = { units: all, s: 1, how: 'sama dengan pagu akun', whole: true };
                all.forEach(u => { u.rows.forEach(r => taken.add(r.i)); u.lines = [single]; });
                single.rkaPagu = akunPagu;
                single.status = 'COCOK';
                continue;
            }
            info.sendiri = lines.length > 1 && lines.every(L => L.pkg === lines[0].pkg);
            if (info.sendiri && rincianLengkap && akunPagu > 0 && Math.abs(rupSum - akunPagu) > 1 &&
                !Array.from(prefixGroups.keys()).some(k => key.startsWith(k + '.')) &&
                pasangkanPaketTunggal(lines, units, akunPagu, taken)) {
                info.status = info.over ? 'bad' : 'warn';
                continue;
            }
            const akunTok = tokenize(akunRow.uraian);
            lines.forEach(L => { L.akunTok = akunTok; L.umum = namaUmum(L.tok, akunRow.uraian, w); });
            pasangkanIsi(lines, units, taken);
            pairLines(lines.filter(L => !L.pair), units, w, taken);
            judgePairs(lines, lines.some(L => !L.pair), akunPagu - rupSum);
            for (const L of lines) {
                if (L.pair) {
                    if (L.status === 'SELISIH' && L.rkaPagu < L.line.pagu && L.pair.units.length === 1) {
                        // RKA memecah kebutuhan paket ini ke item lain yang namanya mirip?
                        const extra = units.filter(u => u.kind === 'item' && !(u.lines && u.lines.length) &&
                            u.rows.every(r => !taken.has(r.i)) && sim(L.tok, u.tok, w) >= 0.45);
                        const ex = extra.reduce((t, u) => t + u.pagu, 0);
                        if (extra.length && Math.abs(L.rkaPagu + ex - L.line.pagu) <= 1) L.split = extra;
                    }
                } else if (akunPagu <= 0) {
                    L.status = 'AKUN_KOSONG';
                } else if (info.over) {
                    L.status = 'AKUN_KURANG';
                } else {
                    L.status = 'TANPA_PASANGAN';
                }
            }
            // Itemnya sudah pasti (dari uraian atau namanya sama persis): pakai pagu item itu.
            const pasti = single && single.pair && single.pair.units.length && single.rkaPagu <= akunPagu + 1 &&
                (single.pair.how === 'sama dengan uraian paket' ||
                 (single.pair.units.length === 1 && persis(single, single.pair.units[0])));
            if (single && !pasti && akunPagu > 0 && single.line.pagu > akunPagu + 1) {
                // Paket lebih besar dari seluruh akun: batas atasnya pagu akun. Item
                // bernama mirip (bila ada) tetap ditampilkan sebagai petunjuk.
                single.status = 'MELEBIHI_AKUN';
                single.rkaPagu = akunPagu;
                single.split = null;
            } else if (!single && Math.abs(rupSum - akunPagu) <= 1) {
                // Total paket di akun sama dengan pagu akun: pembagian antarpaket
                // berbeda dengan rincian item, tetapi tidak ada yang perlu diubah.
                lines.forEach(L => { if (['SELISIH', 'SELISIH_RAGU', 'MIRIP_RAGU', 'BERBAGI'].includes(L.status)) { L.status = 'COCOK_AKUN'; L.split = null; } });
            }
            if (info.over) info.status = 'bad';
            else if (lines.some(L => !['COCOK', 'COCOK_AKUN', 'TANPA_PASANGAN'].includes(L.status))) info.status = 'warn';
        }
        // 2) MAK tak lengkap: pasangkan dengan item di bawah prefiksnya.
        for (const [key, lines] of prefixGroups) {
            const items = [];
            for (const [ak, rows] of rka.itemsByAkun) if (ak.startsWith(key + '.')) items.push(...rows);
            // Satu komponen memuat ratusan item; ambang kemiripan dinaikkan.
            pairLines(lines, unitsOf(rka, items), w, taken, 0.5);
            judgePairs(lines, false);
            for (const L of lines) {
                const shared = L.status === 'BERBAGI';
                L.status = 'MAK_TIDAK_LENGKAP';
                if (L.pair) {
                    if (shared) L.berbagi = true;
                    const keys = Array.from(new Set(L.pair.units.map(u => u.akunKey)));
                    L.target = keys.length === 1 ? keys[0] : '';
                    L.note = L.target ? `MAK lengkap yang cocok: ${L.target}` : 'Item pasangannya tersebar di beberapa akun';
                } else {
                    L.note = 'Tidak ada item bernama mirip di bawah prefiks ini';
                }
            }
        }
        // 3) Akun paket tidak ada di file: cari akun yang sama di komponen lain.
        const diduga = new Set();            // item yang baru diduga milik satu paket
        for (const L of lost) {
            const segs = L.line.segs;
            const cands = rka.rows.filter(r => r.kind === 'akun' && r.code === segs[6]).map(r => {
                const rs = r.key.split('.');
                let c = 0; while (c < rs.length && rs[c] === segs[c]) c++;
                return { r, c };
            }).sort((a, b) => b.c - a.c || (b.r.pagu || 0) - (a.r.pagu || 0)).slice(0, 3);
            L.cands = cands.map(x => x.r);
            L.umum = cands.length > 0 && namaUmum(L.tok, cands[0].r.uraian, w);
            L.akunTok = cands.length ? tokenize(cands[0].r.uraian) : null;
            // Nama item di uraian paket dicari dulu di semua akun berkode sama: bila tepat
            // satu, itulah tempat barunya.
            const cari = L.isi || (L.nama ? [L.nama] : null);
            if (cari) {
                const semua = [];
                for (const [ak, rows] of rka.itemsByAkun) if (ak.endsWith('.' + segs[6])) semua.push(...rows);
                const us = unitsOf(rka, semua).filter(u => u.kind === 'item' && u.rows.every(r => !taken.has(r.i)));
                const dapat = cari.map(n => us.filter(u => namaInti(u.rows[0].uraian) === namaInti(n)));
                if (dapat.every(d => d.length === 1) && new Set(dapat.map(d => d[0].akunKey)).size === 1) {
                    const pakai = Array.from(new Set(dapat.map(d => d[0])));
                    L.pair = { units: pakai, s: 1, how: 'sama dengan uraian paket' };
                    pakai.forEach(u => { u.rows.forEach(r => taken.add(r.i)); u.lines = [L]; });
                }
            }
            if (!L.pair && cands.length) {
                const items = [];
                cands.forEach(x => items.push(...(rka.itemsByAkun.get(x.r.key) || [])));
                pairLines([L], unitsOf(rka, items), w, taken);
            }
            if (L.pair) {
                L.status = 'PINDAH_MAK';
                L.rkaPagu = L.pair.units.reduce((t, u) => t + u.pagu, 0);
                L.target = L.pair.units[0].akunKey;
                if (!pastiPindah(L)) L.pair.units.forEach(u => u.rows.forEach(r => diduga.add(r.i)));
            } else {
                L.status = 'MAK_TIDAK_ADA';
            }
        }
        // Dugaan tidak menghabiskan item: paket lain yang sama miripnya jangan sampai disarankan Batal.
        const lepas = new Set(Array.from(taken).filter(i => !diduga.has(i)));
        for (const L of lost) {
            if (L.pair || !L.cands.length) continue;
            const items = [];
            L.cands.forEach(r => items.push(...(rka.itemsByAkun.get(r.key) || [])));
            pairLines([L], unitsOf(rka, items), w, new Set(lepas));
            if (L.pair) { L.rebutan = L.pair.units[0].rows[0]; L.pair = null; }
        }
        cariDiAkunLain(rka, A, LR, taken, w);
        // Peta item RKA -> paket (untuk panel kiri).
        for (const L of LR.values()) {
            if (!L.pair) continue;
            for (const u of L.pair.units) {
                for (const r of u.rows.concat(u.head ? [u.head] : [])) {
                    if (!A.itemPair.has(r.i)) A.itemPair.set(r.i, []);
                    A.itemPair.get(r.i).push({ pkgId: L.pkg.id, li: L.line.li });
                }
            }
        }
        // Usulan per paket.
        for (const p of pkgs) {
            const lr = p.lines.map(l => LR.get(p.id + ':' + l.li));
            const res = { lines: lr, changes: [], dugaan: [], rec: 'TETAP', reasons: [] };
            const aktif = lr.filter(L => L.status !== 'NOL');
            if (p.detailError) {
                res.rec = 'CEK'; res.reasons.push(p.detailError);
            } else if (!aktif.length) {
                res.rec = 'CEK'; res.reasons.push('Paket tidak memuat baris anggaran bernilai');
            } else if (aktif.every(L => L.status === 'MAK_TIDAK_ADA' && L.umum && !L.isi && !L.nama && L.cands.length)) {
                res.rec = 'CEK';
                res.reasons.push('Akun paket tidak ada lagi di RKA, dan nama paket terlalu umum untuk mencari pindahannya. Cari akun yang sama di komponen lain sebelum membatalkan');
            } else if (aktif.some(L => L.rebutan) && aktif.every(L => ['MAK_TIDAK_ADA', 'AKUN_KOSONG', 'AKUN_NP'].includes(L.status))) {
                const r = aktif.find(L => L.rebutan).rebutan;
                res.rec = 'CEK';
                res.reasons.push(`Akun paket tidak ada lagi di RKA. Item "${r.uraian.replace(/^[\s>-]+/, '')}" di ${r.key.split('.').slice(-3).join('.')} (${rpTxt(r.pagu)}) namanya mirip, tetapi juga mirip paket lain. Pastikan item itu milik paket yang mana sebelum membatalkan`);
            } else if (aktif.some(L => L.tempatLain) && aktif.every(L => ['MAK_TIDAK_ADA', 'AKUN_KOSONG', 'AKUN_NP'].includes(L.status))) {
                const L = aktif.find(x => x.tempatLain);
                res.rec = 'CEK';
                res.reasons.push((L.status === 'AKUN_NP' ? `Akun paket berisi belanja non-pengadaan (${L.note || 'tidak perlu RUP'}), tetapi ` : 'Akun paket tidak ada lagi di RKA, tetapi ') + adaDi(L) +
                    '. Pastikan kebutuhannya bukan sekadar pindah akun sebelum membatalkan');
            } else if (aktif.every(L => L.status === 'AKUN_NP') && Classify.namaPengadaan(p.nama)) {
                res.rec = 'CEK';
                res.reasons.push(`Akun paket di RKA berisi belanja non-pengadaan (${aktif[0].note || 'tidak perlu RUP'}), tetapi nama paketnya menyebut pengadaan. Periksa apakah akun paketnya yang keliru sebelum membatalkan`);
            } else if (aktif.every(L => ['MAK_TIDAK_ADA', 'AKUN_KOSONG', 'AKUN_NP'].includes(L.status))) {
                res.rec = 'BATAL';
                const np = aktif.find(L => L.status === 'AKUN_NP');
                res.reasons.push(np ? `Akun paket berisi belanja non-pengadaan (${np.note || 'tidak perlu RUP'})`
                    : aktif.some(L => L.status === 'AKUN_KOSONG')
                    ? 'Akun paket ada di RKA tetapi pagunya nol'
                    : 'Akun paket tidak ada lagi di RKA, dan tidak ada item dengan nama atau nilai yang cocok di akun lain');
            } else {
                for (const L of lr) {
                    const old = L.line.pagu;
                    if (L.status === 'SELISIH' || L.status === 'MELEBIHI_AKUN') {
                        res.changes.push({ L, mak: L.line.mak, newMak: L.line.mak, old, neu: L.rkaPagu });
                    } else if (L.status === 'PINDAH_MAK' || (L.status === 'MAK_TIDAK_LENGKAP' && L.pair && L.target && !L.berbagi)) {
                        // Pindah MAK yang nilainya tidak sama dengan item RKA hanya dugaan: nama item
                        // mirip nama paket, dan pasangannya bisa berbeda bila ada paket lain bernama sama.
                        const pasti = pastiPindah(L);
                        (pasti ? res.changes : res.dugaan).push({ L, mak: L.line.mak, newMak: L.target, old, neu: L.rkaPagu });
                        if (pasti && L.lain) res.reasons.push(`"${L.lain[0].rows[0].uraian.replace(/^[\s>-]+/, '')}" pindah akun: ${L.line.segs.slice(-2).join('.')} menjadi ${L.target.split('.').slice(-2).join('.')}, nama dan nilainya sama`);
                    } else if (L.status === 'MAK_TIDAK_ADA' || L.status === 'AKUN_KOSONG' || L.status === 'AKUN_NP') {
                        res.changes.push({ L, mak: L.line.mak, newMak: '', old, neu: 0, hapus: true, np: L.status === 'AKUN_NP' });
                        if (L.status === 'AKUN_NP') res.reasons.push(`Baris ${L.line.mak} non-pengadaan (${L.note || 'tidak perlu RUP'}): dikeluarkan dari paket`);
                    } else if (L.status === 'ITEM_HILANG') {
                        res.changes.push({ L, mak: L.line.mak, newMak: '', old, neu: 0, hapus: true });
                        res.reasons.push(`"${L.nama}" tidak ada lagi di RKA: barisnya dikeluarkan dari paket`);
                    }
                }
                res.changes.concat(res.dugaan).forEach(c => { c.nama = c.L.nama || ''; });
                res.dugaan.forEach(c => res.reasons.push((c.L.status === 'MAK_TIDAK_LENGKAP' ? 'MAK paket tidak lengkap sampai akun.' : `MAK ${c.L.line.segs.slice(-2).join('.')} tidak ada di RKA.`) + ' Mungkin menjadi "' +
                    c.L.pair.units.map(u => (u.head || u.rows[0]).uraian.replace(/^[\s>-]+/, '')).join(' + ') +
                    `" di ${c.newMak.split('.').slice(-3).join('.')} (${rpTxt(c.neu)}): dugaan karena ${/^kemiripan|bersama/.test(c.L.pair.how) ? 'namanya mirip nama paket' : 'nilainya sama'}, periksa dulu`));
                const splitL = lr.find(L => L.split);
                if (splitL) {
                    res.rec = 'PECAH';
                    res.reasons.push(`RKA kini membagi kebutuhan paket ini ke ${splitL.split.length + 1} item (` +
                        [splitL.pair.units[0]].concat(splitL.split).map(u => `"${u.rows[0].uraian}" ${rpTxt(u.pagu)}`).join(', ') + ')');
                } else if (res.changes.length) {
                    res.rec = 'REVISI';
                    // Sebagian baris punya angka baru, tetapi baris lain di akun yang sama tidak
                    // jelas pasangannya: total barunya belum tentu benar, jadi diperiksa dulu.
                    const ubah = new Set(res.changes.filter(c => c.L.status === 'SELISIH').map(c => c.L.line.key));
                    const gantung = aktif.filter(L => ubah.has(L.line.key) && ['AKUN_KURANG', 'BERBAGI', 'SELISIH_RAGU', 'MIRIP_RAGU'].includes(L.status));
                    if (gantung.length) {
                        res.rec = 'CEK';
                        res.reasons.push(`${gantung.length} baris lain di akun yang sama belum jelas pasangan itemnya, jadi total barunya belum pasti`);
                    }
                    const pindah = aktif.find(L => L.tempatLain);
                    if (pindah) {
                        res.rec = 'CEK';
                        res.reasons.push(`Baris ${pindah.line.segs.slice(-2).join('.')} diusulkan keluar, tetapi ${adaDi(pindah)}. Pastikan kebutuhannya bukan sekadar pindah akun`);
                    }
                } else if (res.dugaan.length) {
                    res.rec = 'CEK';
                } else if (aktif.some(L => ['AKUN_KURANG', 'MAK_TIDAK_LENGKAP', 'BERBAGI', 'SELISIH_RAGU', 'MIRIP_RAGU'].includes(L.status))) {
                    res.rec = 'CEK';
                    // Akun yang hanya dipakai paket ini: sebutkan angkanya, bukan "beberapa paket".
                    const sendiri = new Set();
                    for (const L of aktif) {
                        const info = A.akun.get(L.line.key);
                        if (info && info.sendiri && ['AKUN_KURANG', 'BERBAGI', 'SELISIH_RAGU', 'MIRIP_RAGU'].includes(L.status)) sendiri.add(info);
                    }
                    sendiri.forEach(i => res.reasons.push(`Akun ${i.key.split('.').slice(-2).join('.')} hanya dipakai paket ini: ${i.lines.length} baris berjumlah ` +
                        `${rpTxt(i.rupSum)}, pagu akun ${rpTxt(i.akunPagu)}. Barisnya tidak bisa dipasangkan satu per satu dengan item RKA`));
                    const lain = aktif.filter(L => !sendiri.has(A.akun.get(L.line.key)));
                    if (lain.some(L => L.status === 'AKUN_KURANG')) res.reasons.push('Total paket di akun ini melebihi pagu akun, sedangkan pasangan item per paket tidak jelas — selisihnya tidak dibagi otomatis');
                    if (lain.some(L => L.status === 'BERBAGI')) res.reasons.push('Satu item RKA dipakai beberapa paket dan jumlahnya tidak sama — selisihnya tidak dibagi otomatis');
                    if (lain.some(L => L.status === 'SELISIH_RAGU')) res.reasons.push('Item RKA lebih besar dari paket, tetapi akun ini juga memuat paket lain tanpa pasangan — kelebihannya bisa jadi milik paket lain');
                    lain.filter(L => L.status === 'MIRIP_RAGU').forEach(L => res.reasons.push(`Item yang namanya paling mirip, "${L.pair.units[0].rows[0].uraian.replace(/^[\s>-]+/, '')}", bernilai ${rpTxt(L.rkaPagu)}: jauh berbeda dari paket, jadi bisa saja barang lain`));
                    if (aktif.some(L => L.status === 'MAK_TIDAK_LENGKAP')) res.reasons.push('MAK paket tidak lengkap sampai akun');
                }
            }
            if (res.rec === 'TETAP') {
                const beda = isiBerubah(rka, aktif, A.akun);
                if (beda) { res.rec = 'CEK'; res.reasons.push(beda); }
            }
            res.label = REC[res.rec].label;
            res.newTotal = p.lines.reduce((t, l) => {
                const c = res.changes.find(x => x.L.line.li === l.li);
                return t + (c ? c.neu : l.pagu);
            }, 0);
            A.pkg.set(p.id, res);
            A.counts[res.rec] = (A.counts[res.rec] || 0) + 1;
        }
        return A;
    }

    const LINE_TEXT = {
        COCOK: 'cocok dengan RKA',
        COCOK_AKUN: 'total paket di akun ini sama dengan pagu akun',
        SELISIH: 'nilai berbeda dengan item RKA',
        TANPA_PASANGAN: 'tidak ada item bernama mirip; masih dalam pagu akun',
        AKUN_KURANG: 'tidak ada item bernama mirip; total paket di akun melebihi pagu akun',
        MELEBIHI_AKUN: 'melebihi pagu akun',
        ITEM_HILANG: 'itemnya tidak ada lagi di RKA',
        AKUN_KOSONG: 'pagu akun di RKA nol',
        AKUN_NP: 'akun non-pengadaan (tidak perlu RUP)',
        MAK_TIDAK_ADA: 'akun ini tidak ada di RKA',
        PINDAH_MAK: 'item pasangannya kini di MAK lain',
        MAK_TIDAK_LENGKAP: 'MAK tidak lengkap sampai akun',
        BERBAGI: 'item RKA dipakai beberapa baris atau paket; jumlahnya tidak sama',
        SELISIH_RAGU: 'item RKA lebih besar; akun juga memuat paket lain tanpa pasangan',
        MIRIP_RAGU: 'nama item hanya agak mirip dan nilainya jauh berbeda',
        NOL: 'baris anggaran bernilai 0',
        NONE: ''
    };

    // ═══════════════════════════════════════════════ PAKET BARU DARI RKA ══
    // Akun yang berisi item pengadaan tetapi belum punya paket (terumumkan, Final Draft,
    // Draft, atau sedang direvisi) diusulkan menjadi paket baru. Di akun yang sudah
    // berpaket, sisanya hanya diusulkan bila item yang belum berpasangan jumlahnya tepat
    // sama dengan sisa itu; selebihnya masuk daftar "perlu dicek", bukan ditebak.
    const bersihNama = (s) => String(s || '').replace(/\[[^\]]*\]/g, ' ').replace(/^[\s>*-]+/, '').replace(/\s+/g, ' ').trim();

    // "10.0 ok" → { n: 10, sat: 'ok' }
    function pecahVolume(v) {
        const m = /^\s*(\d+(?:[.,]\d+)?)\s*([^\d(),@;]*)$/.exec(String(v || ''));
        return m ? { n: Number(m[1].replace(',', '.')), sat: m[2].trim() } : null;
    }

    // Uraian paket ditulis seperti uraian bawaan SiRUP, supaya bisa dibaca lagi oleh sanding:
    // "1. ATK ( 2, paket, @ 350000 );"
    function uraianPaket(items) {
        return items.map((r, i) => {
            const v = pecahVolume(r.vol);
            const pas = v && v.n > 0 && r.harga > 0 && Math.abs(v.n * r.harga - r.pagu) <= Math.max(1, v.n);
            return `${i + 1}. ${bersihNama(r.uraian).replace(/[;\n]+/g, ',')} ( ${pas ? v.n : 1}, ${(pas && v.sat) || 'paket'}, @ ${Math.round(pas ? r.harga : r.pagu)} );`;
        }).join('\n');
    }

    // Kebiasaan satker ini pada akun berisi beberapa item: satu paket untuk seluruh akun,
    // atau satu paket per item. Bawaannya satu paket per akun (paling lazim di BPPSDM).
    function kebiasaanPaket(rka, A) {
        let utuh = 0, perItem = 0;
        for (const info of A.akun.values()) {
            const n = (rka.itemsByAkun.get(info.key) || []).filter(r => r.kind === 'item' && r.pagu > 0 && r.kelas !== 'NP').length;
            if (n < 2 || Math.abs(info.sisa) > 1) continue;
            const paket = new Set(info.lines.map(L => L.pkg.id)).size;
            if (paket === 1) utuh++;
            else if (paket === n) perItem++;
        }
        return perItem >= 3 && perItem >= 0.7 * (utuh + perItem) ? 'item' : 'akun';
    }

    // cara: Map kunci akun → 'akun' | 'item' (pilihan pengguna). pkgs dan A harus sudah
    // memuat paket Draft juga, supaya kebutuhan yang sudah disiapkan tidak diusulkan lagi.
    function cariPaketBaru(rka, A, pkgs, cara) {
        const nanti = new Map();             // akun → rupiah paket setelah usulan revisinya dikerjakan
        const kini = new Map();              // akun → rupiah paket di SiRUP saat ini
        const turun = new Map();             // akun → id paket yang masih harus direvisi turun
        const paketDi = new Map();           // akun → id paket
        const tunggu = new Map();            // akun → id paket yang mungkin pindah ke sini
        const tambah = (key, rp, id) => {
            nanti.set(key, (nanti.get(key) || 0) + rp);
            if (!paketDi.has(key)) paketDi.set(key, new Set());
            paketDi.get(key).add(id);
        };
        const tahan = (key, id) => { if (!tunggu.has(key)) tunggu.set(key, new Set()); tunggu.get(key).add(id); };
        const prefiks = [];
        for (const p of pkgs) {
            const r = A.pkg.get(p.id) || { rec: 'NONE', changes: [], dugaan: [], lines: [] };
            for (const L of r.lines) {
                const l = L.line;
                const c = r.changes.find(x => x.L === L);
                if (l.complete) kini.set(l.key, (kini.get(l.key) || 0) + l.pagu);
                if (c && l.complete && (c.hapus || c.neu < l.pagu || parseMak(c.newMak || c.mak).key !== l.key)) {
                    if (!turun.has(l.key)) turun.set(l.key, new Set());
                    turun.get(l.key).add(p.id);
                }
                if (c && c.hapus) continue;
                if (c) { tambah(parseMak(c.newMak || c.mak).key, c.neu, p.id); continue; }
                if (l.complete) tambah(l.key, l.pagu, p.id);
                else if (l.pagu > 0) prefiks.push({ key: l.key, id: p.id });
                const d = (r.dugaan || []).find(x => x.L === L);
                if (d && d.newMak) tahan(d.newMak, p.id);
                if (L.tempatLain) tahan(L.tempatLain.row.key, p.id);
                if (L.rebutan) tahan(L.rebutan.key, p.id);
            }
            if (p.detailError) prefiks.push({ key: '', id: p.id });
        }
        const gagal = pkgs.filter(p => p.detailError).map(p => p.id);

        const akunRows = new Map();          // kunci → baris akun (dua baris bila sumber dananya dua)
        for (const r of rka.rows) if (r.kind === 'akun') { if (!akunRows.has(r.key)) akunRows.set(r.key, []); akunRows.get(r.key).push(r); }
        const itemsDi = new Map();           // indeks baris akun → item bernilai
        for (const r of rka.rows) {
            if (r.kind !== 'item' || !(r.pagu > 0)) continue;
            if (!itemsDi.has(r.akunI)) itemsDi.set(r.akunI, []);
            itemsDi.get(r.akunI).push(r);
        }
        const bawaan = kebiasaanPaket(rka, A);
        const usulan = [], cek = [];
        const jml = (rs) => rs.reduce((t, r) => t + r.pagu, 0);
        const induk = (key) => (rka.byKey.get(key.split('.').slice(0, -1).join('.')) || {}).uraian || '';
        const catatCek = (key, akun, rp, items, sebab) => cek.push({ key, akun, pagu: rp, items, sebab });

        for (const [key, rs] of akunRows) {
            const items = [].concat(...rs.map(r => itemsDi.get(r.i) || []));
            const P = items.filter(r => r.kelas === 'P' && !r.blokir);
            const ragu = items.filter(r => r.kelas === 'CEK' || (r.kelas === 'P' && r.blokir));
            if (!P.length && !ragu.length) continue;
            const ada = nanti.get(key) || 0;
            const ids = Array.from(paketDi.get(key) || []);
            // Item yang perlu dicek, bila belum tertampung paket di akun ini.
            const sisaSemua = jml(P) + jml(ragu) - ada;
            const raguLepas = ada > 1 ? ragu.filter(r => !A.itemPair.has(r.i)) : ragu;
            if (raguLepas.length && sisaSemua > 1) {
                const per = new Map();
                raguLepas.forEach(r => { const s = r.blokir ? 'Diblokir di RKA: tunggu blokirnya dibuka' : r.alasan; if (!per.has(s)) per.set(s, []); per.get(s).push(r); });
                for (const [s, x] of per) catatCek(key, rs[0], jml(x), x, s);
            }
            if (!P.length) continue;
            const sisa = jml(P) - ada;
            if (sisa <= 1) continue;
            const pindah = tunggu.get(key);
            const terpotong = prefiks.filter(x => x.key && key.startsWith(x.key + '.')).map(x => x.id);
            if (pindah || terpotong.length) {
                const id = pindah ? Array.from(pindah) : Array.from(new Set(terpotong));
                catatCek(key, rs[0], sisa, P, `Paket ${id.slice(0, 3).join(', ')}${id.length > 3 ? ', …' : ''} ${pindah ? 'mungkin pindah ke akun ini' : 'MAK-nya tidak lengkap dan bisa jadi untuk akun ini'}: selesaikan dulu di panel kanan`);
                continue;
            }
            let pakai = P;
            if (ada > 1) {
                pakai = P.filter(r => !A.itemPair.has(r.i));
                if (!pakai.length || Math.abs(jml(pakai) - sisa) > 1) {
                    if (sisa > 1000) catatCek(key, rs[0], sisa, pakai, pakai.length ? `Akun ini sudah punya ${ids.length} paket, dan tidak bisa dipastikan item mana yang belum masuk`
                        : 'Paket di akun ini lebih kecil dari item RKA-nya: naikkan pagunya lewat revisi di panel kanan');
                    continue;
                }
            }
            // Selama paket lama di akun ini belum direvisi turun, paket baru membuat akunnya lewat pagu.
            const tunda = (kini.get(key) || 0) + jml(pakai) > jml(P) + jml(ragu) + 1 ? Array.from(turun.get(key) || []) : [];
            for (const ak of rs) {
                const it = pakai.filter(r => r.akunI === ak.i);
                if (!it.length) continue;
                const pilih = (cara && cara.get(key)) || bawaan;
                const grup = pilih === 'item' ? it.map(r => [r]) : [it];
                grup.forEach(g => {
                    const nama = g.length === 1 ? bersihNama(g[0].uraian) : [bersihNama(ak.uraian), bersihNama(induk(key))].filter(Boolean).join(' - ');
                    const v = g.length === 1 ? pecahVolume(g[0].vol) : null;
                    usulan.push({ id: `${key}|${ak.sumberDana || ''}|${g.map(r => r.i).join(',')}`, key, akun: ak, items: g, pagu: Math.round(jml(g)),
                                  dana: ak.sumberDana || '', cara: pilih, bisaPecah: it.length > 1, sisaAkun: ada > 1, tunda,
                                  nama: nama || bersihNama(ak.uraian) || 'Paket ' + ak.code,
                                  volume: v && v.n > 0 && v.sat ? `${String(v.n).replace('.', ',')} ${v.sat}` : '1 Paket', uraian: uraianPaket(g) });
                });
            }
        }
        usulan.sort((a, b) => a.key.localeCompare(b.key) || b.pagu - a.pagu);
        cek.sort((a, b) => b.pagu - a.pagu);
        return { usulan, cek, gagal, bawaan, total: usulan.reduce((t, u) => t + u.pagu, 0), totalCek: cek.reduce((t, c) => t + c.pagu, 0) };
    }

    // Jenis pengadaan yang hampir selalu sama untuk akunnya (≥95% dari 1.978 paket BPPSDM,
    // Des 2026). Akun lain dibiarkan kosong supaya PPK yang memilih.
    const JENIS_AKUN = { 521211: 'Barang', 521811: 'Barang', 521832: 'Barang', 521252: 'Barang', 525112: 'Barang', 525129: 'Barang', 532111: 'Barang' };
    const jenisUsulan = (u) => JENIS_AKUN[u.akun.code] || '';
    // Metode hanya diusulkan bila nilainya jelas di bawah batas Pengadaan Langsung barang/jasa.
    const metodeUsulan = (u) => (u.items.every(r => /Dikecualikan/.test(r.alasan || '')) ? 'Dikecualikan'
        : u.pagu <= 200e6 && !u.items.some(r => r.layanan) ? 'Pengadaan Langsung' : '');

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

    // ═════════════════════════════════════════════════════════════════ GAYA ══
    // Disusun bersama ulasan GPT-6.3 Astra (20 Des 2026).
    const CSS = `
/* ============================================================
   SYNC RKA
   Jendela melayang di atas SiRUP
   ============================================================ */

/* ---------- Launcher ---------- */

#srx-fab {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 2147482000;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 11px 17px;
  border: 0;
  border-radius: 8px;
  background: #174b83;
  color: #fff;
  cursor: pointer;
  font: 600 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
  box-shadow: 0 3px 10px rgba(15, 35, 60, .22);
}

#srx-fab:hover {
  background: #103a68;
}

#srx-fab:focus-visible {
  outline: 3px solid #60a5fa;
  outline-offset: 3px;
}

#srx-fab[hidden] {
  display: none !important;
}


/* ---------- Foundation and design tokens ---------- */

#srx-ws {
  --bg: #edf1f6;
  --surface: #ffffff;
  --subtle: #f7f9fc;
  --line: #d8e0eb;
  --line-soft: #e8edf4;

  --ink: #18283d;
  --muted: #465971;
  --quiet: #586b82;

  --nav: #163c66;
  --blue: #1758a6;
  --blue-dark: #104681;
  --blue-soft: #e8f2ff;
  --blue-pale: #f1f7ff;
  --blue-line: #a7c8ef;

  --ok: #12623c;
  --ok-bg: #e7f6ed;

  --warn: #874600;
  --warn-bg: #fff4d8;
  --warn-line: #e6c272;

  --bad: #a52222;
  --bad-bg: #fdefee;
  --bad-line: #eeb8b5;

  --manual: #6040a4;
  --manual-bg: #f0ebff;

  --mono: ui-monospace, "Cascadia Mono", Consolas, monospace;

  --radius: 7px;
  --gap: 10px;
  --control-h: 32px;

  position: relative;
  width: min(1320px, calc(100vw - 48px));
  height: min(860px, calc(100vh - 48px));
  border-radius: 12px;
  box-shadow: 0 24px 64px rgba(10, 25, 45, .35), 0 2px 8px rgba(10, 25, 45, .12);
  transform: scale(.04);
  opacity: 0;
  transition: transform .3s cubic-bezier(.2, .9, .25, 1), opacity .18s ease;

  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;

  overflow: hidden;
  background: var(--bg);
  color: var(--ink);

  font: 400 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  font-variant-numeric: tabular-nums;
  text-align: left;
  letter-spacing: normal;
  color-scheme: light;
}

#srx-scrim {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 28, 46, 0);
  transition: background-color .24s ease;
}

#srx-scrim.is-open {
  background: rgba(15, 28, 46, .32);
}

#srx-scrim.is-open #srx-ws {
  transform: none;
  opacity: 1;
}

#srx-scrim.is-closing #srx-ws {
  transition: transform .22s cubic-bezier(.5, 0, .75, 0), opacity .2s ease .04s;
}

@media (prefers-reduced-motion: reduce) {
  #srx-scrim,
  #srx-ws {
    transition: none !important;
  }
}

#srx-ws .srx-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

#srx-ws .srx-x:hover {
  background: rgba(127, 145, 170, .22);
}

#srx-ws .srx-x:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 1px;
}

#srx-ws,
#srx-ws *,
#srx-ws *::before,
#srx-ws *::after {
  box-sizing: border-box;
}

#srx-ws button,
#srx-ws input,
#srx-ws select {
  margin: 0;
  font: inherit;
  letter-spacing: normal;
  color: inherit;
}

#srx-ws button {
  text-transform: none;
}

#srx-ws table {
  margin: 0;
  color: inherit;
  border-color: var(--line);
  text-indent: 0;
}

#srx-ws code {
  padding: 0;
  background: none;
  color: inherit;
  font-family: var(--mono);
}

#srx-ws b,
#srx-ws strong {
  font-weight: 650;
}

#srx-ws :where(button, input, select, [tabindex]):focus-visible {
  outline: 3px solid #4389dd;
  outline-offset: 2px;
}

#srx-ws input[type="checkbox"] {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  accent-color: var(--blue);
  cursor: pointer;
}

#srx-ws [hidden],
#srx-ws .hid {
  display: none !important;
}


/* ---------- Shared controls ---------- */

#srx-ws .srx-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;

  min-height: var(--control-h);
  padding: 5px 11px;
  margin: 0;

  border: 1px solid #becbdc;
  border-radius: 6px;
  background: var(--surface);
  color: #263e5d;

  font-size: 12.5px;
  font-weight: 550;
  line-height: 1.3;
  text-align: center;
  text-decoration: none;
  white-space: nowrap;

  cursor: pointer;
  user-select: none;
}

#srx-ws .srx-btn:hover:not(:disabled) {
  background: #edf4fc;
  border-color: #91add0;
  color: var(--blue-dark);
}

#srx-ws .srx-btn.primary {
  background: var(--blue);
  border-color: var(--blue);
  color: #fff;
  font-weight: 650;
}

#srx-ws .srx-btn.primary:hover:not(:disabled) {
  background: var(--blue-dark);
  border-color: var(--blue-dark);
  color: #fff;
}

#srx-ws .srx-btn.danger {
  background: #fff;
  border-color: var(--bad-line);
  color: var(--bad);
}

#srx-ws .srx-btn.danger:hover:not(:disabled) {
  background: var(--bad-bg);
  border-color: #ce7771;
  color: #851c1c;
}

#srx-ws .srx-btn.danger-solid {
  background: var(--bad);
  border-color: var(--bad);
  color: #fff;
}

#srx-ws .srx-btn.danger-solid:hover:not(:disabled) {
  background: #861d1d;
  border-color: #861d1d;
  color: #fff;
}

#srx-ws .srx-btn:disabled,
#srx-ws .srx-btn[disabled] {
  background: #eef1f5;
  border-color: #dbe2eb;
  color: #66778d;
  cursor: not-allowed;
  opacity: 1;
}

#srx-ws kbd {
  display: inline-block;
  padding: 1px 5px;
  border: 1px solid #c5d2e3;
  border-radius: 4px;
  background: #fff;
  color: #435975;
  font: 550 11px/1.35 var(--mono);
}


/* ---------- Top bar ---------- */

#srx-ws .srx-top {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 8px;

  padding: 9px 14px;
  background: var(--nav);
  color: #fff;
}

#srx-ws .srx-brand {
  flex: 0 0 auto;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 750;
  letter-spacing: -.2px;
}

#srx-ws .srx-ver {
  margin-left: 5px;
  color: #c4d6eb;
  font-size: 11px;
  font-weight: 450;
  letter-spacing: normal;
}

#srx-ws .srx-satker {
  flex: 1 1 220px;
  min-width: 110px;
  max-width: 520px;
  padding-left: 12px;

  overflow: hidden;
  border-left: 1px solid rgba(255, 255, 255, .25);

  color: #e0ecfa;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#srx-ws .srx-spacer {
  flex: 1 1 12px;
}

#srx-ws .srx-top .srx-lbl {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 650;
  color: #e6effb;
}

#srx-ws .srx-top select {
  min-height: var(--control-h);
  min-width: 72px;
  padding: 4px 7px;
  border: 1px solid #c9d9eb;
  border-radius: 6px;
  background: #fff;
  color: var(--nav);
  font-weight: 700;
  cursor: pointer;
}

#srx-ws .srx-top select:disabled {
  background: #dce6f3;
  color: #526b87;
  cursor: not-allowed;
}

#srx-ws .srx-top .srx-btn {
  border-color: rgba(255, 255, 255, .36);
  background: rgba(255, 255, 255, .08);
  color: #fff;
}

#srx-ws .srx-top .srx-btn:hover:not(:disabled) {
  border-color: rgba(255, 255, 255, .65);
  background: rgba(255, 255, 255, .17);
  color: #fff;
}

#srx-ws .srx-top .srx-btn:disabled {
  border-color: rgba(255, 255, 255, .16);
  background: transparent;
  color: #a6bfdc;
}

#srx-ws .srx-top #srx-export:not(:disabled) {
  border-color: #fff;
  background: #fff;
  color: var(--nav);
}

#srx-ws .srx-top #srx-export:hover:not(:disabled) {
  background: #e4effd;
}

#srx-ws .srx-top #srx-close {
  margin-left: 2px;
  background: transparent;
}

#srx-ws .srx-top :focus-visible {
  outline-color: #b6dcff;
}


/* ---------- File status ---------- */

#srx-ws .srx-filestat {
  flex: 0 0 auto;
  padding: 5px 14px;
  border-bottom: 1px solid var(--line);
  background: #fff;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

#srx-ws .srx-filestat:empty {
  display: none;
}

#srx-ws .srx-filestat.ok {
  border-bottom-color: #c5e5d3;
  background: #eff9f3;
  color: var(--ok);
}

#srx-ws .srx-filestat.warn {
  border-bottom-color: #ebd5a5;
  background: #fff8e9;
  color: var(--warn);
}

#srx-ws .srx-filestat.bad {
  border-bottom-color: var(--bad-line);
  background: var(--bad-bg);
  color: var(--bad);
}

#srx-ws .srx-filestat.ok::before {
  content: "✓ ";
  font-weight: 750;
}

#srx-ws .srx-filestat.warn::before {
  content: "! ";
  font-weight: 800;
}

#srx-ws .srx-filestat.bad::before {
  content: "× ";
  font-weight: 800;
}


/* ---------- Workspace layout ---------- */

#srx-ws .srx-panes {
  display: grid;
  grid-template-columns: minmax(0, 1.48fr) minmax(480px, 1fr);
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  gap: var(--gap);
  padding: var(--gap);
}

#srx-ws .srx-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;

  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

#srx-ws .srx-phead {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;

  min-width: 0;
  padding: 9px 10px;
  border-bottom: 1px solid var(--line);
  background: #fff;
}

#srx-ws .srx-phead input[type="search"] {
  flex: 1 1 190px;
  min-width: 155px;
  min-height: var(--control-h);
  padding: 5px 10px;
  border: 1px solid #bdccdf;
  border-radius: 6px;
  background: #fff;
  color: var(--ink);
}

#srx-ws .srx-phead input[type="search"]::placeholder {
  color: #65778e;
  opacity: 1;
}

#srx-ws .srx-phead input[type="search"]:focus {
  border-color: var(--blue);
}

#srx-ws .srx-phead label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
}

#srx-ws .srx-pbody {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-color: #aab9cb transparent;
}

#srx-ws #srx-left {
  background: #fff;
}

#srx-ws #srx-right {
  padding: 1px 0 8px;
  background: #f3f6fa;
}

#srx-ws #srx-rhead {
  display: block;
  max-height: min(40vh, 350px);
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

#srx-ws .srx-foot {
  flex: 0 0 auto;
  padding: 0 14px 7px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
}


/* ---------- Empty upload state ---------- */

#srx-ws .srx-drop {
  max-width: 720px;
  margin: clamp(20px, 7vh, 80px) auto 20px;
  padding: 32px 24px;

  border: 2px dashed #b5c8e0;
  border-radius: 10px;
  background: #f8fbff;
  color: var(--muted);

  text-align: center;
}

#srx-ws .srx-drop.over {
  border-color: var(--blue);
  background: #e5f1ff;
}

#srx-ws .srx-drop b {
  color: var(--ink);
}

#srx-ws .srx-drop-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  margin-bottom: 10px;
  border-radius: 12px;
  background: #e2efff;
  color: var(--blue);
}

#srx-ws .srx-drop-title {
  margin: 0 0 6px;
  color: var(--ink);
  font-size: 19px;
  line-height: 1.3;
  font-weight: 700;
}

#srx-ws .srx-drop-desc {
  max-width: 470px;
  margin: 0 auto;
  font-size: 13px;
  line-height: 1.6;
}

#srx-ws .srx-drop-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 18px 0 14px;
}

#srx-ws .srx-drop .srx-btn {
  min-height: 36px;
  padding: 7px 15px;
}

#srx-ws .srx-drop-note {
  max-width: 490px;
  margin: 8px auto 0;
  color: var(--quiet);
  font-size: 12px;
  line-height: 1.5;
}


/* ---------- Budget table ---------- */

#srx-ws table.srx-rka {
  width: 100%;
  min-width: 760px;
  border-spacing: 0;
  border-collapse: separate;
  table-layout: auto;
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  line-height: 1.38;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka th {
  position: sticky;
  top: 0;
  z-index: 2;

  padding: 8px 7px;
  border: 0;
  border-bottom: 1px solid #c6d3e3;
  background: #edf2f8;
  color: #344a66;

  font-size: 12px;
  line-height: 1.3;
  font-weight: 650;
  text-align: left;
  white-space: nowrap;
}

#srx-ws .srx-rka td {
  padding: 4px 7px;
  border: 0;
  border-bottom: 1px solid var(--line-soft);
  background: #fff;
  color: var(--ink);
  vertical-align: top;
}

#srx-ws .srx-rka th:first-child,
#srx-ws .srx-rka td:first-child {
  padding-left: 10px;
}

#srx-ws .srx-rka th:last-child,
#srx-ws .srx-rka td:last-child {
  padding-right: 9px;
}

#srx-ws .srx-rka th:nth-child(1) {
  width: 1%;
}

#srx-ws .srx-rka th:nth-child(2) {
  width: auto;
}

#srx-ws .srx-rka th:nth-child(3),
#srx-ws .srx-rka th:nth-child(4),
#srx-ws .srx-rka th:nth-child(5),
#srx-ws .srx-rka th:nth-child(6) {
  width: 1%;
}

#srx-ws .srx-rka td.code {
  color: var(--muted);
  white-space: nowrap;
  font: 500 11.5px/1.5 var(--mono);
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka td.ur {
  min-width: 185px;
  overflow-wrap: anywhere;
}

#srx-ws .srx-rka .srx-indent {
  display: block;
  padding-left: calc(var(--depth, 0) * 9px);
}

#srx-ws .srx-rka td.vol {
  color: var(--muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka td.num,
#srx-ws .srx-rka th.num,
#srx-ws .srx-rka td.rup {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka td:nth-child(4) {
  color: var(--muted);
}

#srx-ws .srx-rka td:nth-child(5) {
  font-weight: 550;
}

#srx-ws .srx-rka th:nth-child(5),
#srx-ws .srx-rka td:nth-child(5) {
  border-left: 1px solid #e0e7f0;
}

#srx-ws .srx-rka th:nth-child(6),
#srx-ws .srx-rka td:nth-child(6) {
  border-left: 1px solid #e0e7f0;
}

#srx-ws .srx-rka th:nth-child(5),
#srx-ws .srx-rka th:nth-child(6) {
  background: #e4edf8;
  color: #1a416e;
}

#srx-ws .srx-rka td.rup {
  color: #344b67;
}

#srx-ws .srx-rka tbody tr[data-i] {
  cursor: default;
}


/* ---------- Budget hierarchy ---------- */

#srx-ws .srx-rka tr.k-program td {
  padding-top: 6px;
  padding-bottom: 6px;
  border-bottom-color: #c3d3e7;
  background: #dfe9f7;
  color: #17395e;
  font-weight: 750;
}

#srx-ws .srx-rka tr.k-kegiatan td {
  border-bottom-color: #d3deeb;
  background: #ebf1f9;
  color: #203e62;
  font-weight: 650;
}

#srx-ws .srx-rka tr.k-kro td,
#srx-ws .srx-rka tr.k-ro td {
  background: #f2f5fa;
  font-weight: 600;
}

#srx-ws .srx-rka tr.k-komponen td,
#srx-ws .srx-rka tr.k-sub td {
  background: #fafbfd;
  color: #354963;
  font-weight: 600;
}

#srx-ws .srx-rka tr.k-akun td {
  border-top: 1px solid #ccdaeb;
  border-bottom-color: #dce5f0;
  background: #f2f7fe;
  color: #1d456e;
  font-weight: 650;
}

#srx-ws .srx-rka tr.k-akun td.code {
  color: #154b84;
  font-weight: 700;
}

#srx-ws .srx-rka tr.k-judul td.ur {
  color: #465b75;
  font-style: italic;
  font-weight: 550;
}

#srx-ws .srx-rka tr.k-item td.ur {
  color: #26394f;
}

#srx-ws .srx-rka tr.blk td.ur {
  color: var(--bad);
  font-weight: 600;
}


/* ---------- Budget amounts and status ---------- */

#srx-ws .srx-rupval {
  display: grid;
  grid-template-columns: 15px minmax(0, 1fr) 26px;
  align-items: center;
  justify-items: end;
  column-gap: 4px;
}

#srx-ws .srx-rupamt {
  grid-column: 2;
  min-width: 0;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-mark {
  grid-column: 1;
  justify-self: center;
  font-size: 13px;
  font-weight: 800;
  line-height: 1;
}

#srx-ws .srx-cnt {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  grid-column: 3;

  min-width: 21px;
  height: 17px;
  padding: 0 4px;
  border-radius: 5px;

  background: #e1eaf7;
  color: #244d7d;
  font-size: 11px;
  font-weight: 650;
  line-height: 1;
  text-align: center;
}

#srx-ws .srx-pair {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 18px;
  padding: 1px 6px;
  border: 1px solid #c2d9f7;
  border-radius: 5px;
  background: #ecf4ff;
  color: #1d518f;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.25;
}

#srx-ws .srx-rka tr.st-ok td.rup,
#srx-ws .srx-legend .ok {
  color: var(--ok);
}

#srx-ws .srx-rka tr.st-warn td.rup,
#srx-ws .srx-legend .warn {
  color: var(--warn);
}

#srx-ws .srx-rka tr.st-bad td.rup,
#srx-ws .srx-legend .bad {
  color: var(--bad);
}

#srx-ws .srx-rka tr.st-bad td.rup,
#srx-ws .srx-rka tr.st-warn td.rup {
  font-weight: 700;
}

#srx-ws .srx-rka tr.st-bad td.rup {
  background: #fff4f3;
}

#srx-ws .srx-rka tr.st-warn td.rup {
  background: #fff9e9;
}


/* ---------- Hover, current context, locked focus ---------- */

#srx-ws .srx-rka tbody tr[data-i]:hover td {
  background: #edf5ff;
}


#srx-ws .srx-rka tbody tr.is-ctx td {
  background: #e9f2fe;
}


#srx-ws .srx-rka tbody tr.is-focus td {
  background: #d6eaff;
  border-bottom-color: #9cbfe5;
}


#srx-ws .srx-rka tbody tr.is-focus td.ur,
#srx-ws .srx-rka tbody tr.is-focus td:nth-child(5) {
  font-weight: 700;
}

#srx-ws .srx-rka tbody tr.is-focus:hover td {
  background: #d6eaff;
}


/* ---------- Budget legend ---------- */

#srx-ws .srx-legend {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 5px 14px;

  padding: 6px 10px;
  border-top: 1px solid var(--line);
  background: #f8fafc;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.35;
}

#srx-ws .srx-legend > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

#srx-ws .srx-legend b {
  font-weight: 800;
}

#srx-ws .srx-legend .pair {
  color: var(--blue);
}


/* ---------- Right panel / all packages ---------- */

#srx-ws .srx-fh {
  width: 100%;
  min-width: 0;
}

#srx-ws .srx-fh .row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  margin: 0;
}

#srx-ws .srx-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 8px;
}

#srx-ws .srx-summary-title {
  color: var(--ink);
  font-size: 14px;
  font-weight: 700;
}

#srx-ws .srx-summary-total {
  color: #1c456f;
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

#srx-ws .srx-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;

  min-height: 27px;
  padding: 3px 9px;
  border: 1px solid #c9d5e4;
  border-radius: 6px;

  background: #fff;
  color: #354a65;

  font-size: 12px;
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
  cursor: pointer;
}

#srx-ws .srx-chip:hover {
  background: #eff5fd;
  border-color: #9eb9db;
}

#srx-ws .srx-chip.on {
  background: #214e80;
  border-color: #214e80;
  color: #fff;
  font-weight: 650;
}

#srx-ws .srx-chip-count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-hint {
  margin-top: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f0f6fd;
  color: #365677;
  font-size: 12px;
  line-height: 1.45;
}


/* ---------- Right panel / active filter ---------- */

#srx-ws .srx-focushead .srx-lockbar {
  position: sticky;
  top: -9px;
  z-index: 2;

  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  margin: -2px 0 7px;
  padding: 5px 7px;

  border: 1px solid var(--blue-line);
  border-radius: 6px;
  background: var(--blue-soft);
}

#srx-ws .srx-locklabel {
  color: var(--blue-dark);
  font-size: 12px;
  font-weight: 700;
}

#srx-ws .srx-lockbar .srx-btn {
  flex: 0 0 auto;
  min-height: 27px;
  padding: 3px 8px;
  border-color: #a9c2e3;
  color: #174a82;
  font-size: 12px;
}

#srx-ws .srx-fh .k {
  color: var(--muted);
  font: 500 11.5px/1.45 var(--mono);
  overflow-wrap: anywhere;
}

#srx-ws .srx-fh .t {
  margin: 2px 0 7px;
  color: var(--ink);
  font-size: 14px;
  line-height: 1.35;
  font-weight: 700;
  overflow-wrap: anywhere;
}

#srx-ws .srx-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;

  margin: 7px 0;
  border: 1px solid #d5e0ed;
  border-radius: 6px;
  background: #f6f9fd;
}

#srx-ws .srx-metric {
  min-width: 0;
  padding: 7px 8px;
  text-align: right;
}

#srx-ws .srx-metric + .srx-metric {
  border-left: 1px solid #d5e0ed;
}

#srx-ws .srx-metric-label {
  display: block;
  margin-bottom: 3px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.3;
  font-weight: 500;
}

#srx-ws .srx-metric-value {
  display: block;
  color: var(--ink);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

#srx-ws .srx-metric.is-negative {
  background: var(--bad-bg);
}

#srx-ws .srx-metric.is-negative .srx-metric-label,
#srx-ws .srx-metric.is-negative .srx-metric-value {
  color: var(--bad);
}

#srx-ws .srx-fh .n {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
}

#srx-ws .srx-fh .n b {
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-fh .it {
  margin-top: 7px;
  padding: 7px 9px;

  border-radius: 6px;
  background: var(--blue-pale);
  color: #274766;

  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

#srx-ws .srx-fh .it .it-name {
  display: block;
  margin: 2px 0;
  color: var(--ink);
  font-weight: 650;
}

#srx-ws .srx-fh .it .it-amount {
  display: inline-block;
  color: #184779;
  font-weight: 700;
  white-space: nowrap;
}

#srx-ws .srx-fh .it .it-pair {
  margin-top: 4px;
  color: #284e79;
}

#srx-ws .srx-fh .nt {
  margin-top: 5px;
  color: var(--quiet);
  font-size: 11.5px;
  line-height: 1.45;
}

#srx-ws .srx-blocked {
  color: var(--bad);
  font-weight: 700;
}


/* ---------- Year verification ---------- */

#srx-ws .srx-yearwarn {
  margin: 8px 0 0;
  padding: 8px 9px;

  border: 1px solid var(--warn-line);
  border-radius: 6px;

  background: var(--warn-bg);
  color: #744000;
  font-size: 12px;
  line-height: 1.5;
}

#srx-ws .srx-yearwarn::before {
  content: "Periksa tahun anggaran. ";
  font-weight: 750;
}

#srx-ws .srx-yearwarn .srx-btn {
  min-height: 27px;
  margin: 3px 0 0 4px;
  padding: 3px 8px;
  border-color: #b98935;
  color: #704000;
  background: #fff;
  font-size: 12px;
  font-weight: 650;
}

#srx-ws .srx-yearwarn .srx-btn:hover:not(:disabled) {
  border-color: #956115;
  background: #fff9eb;
  color: #633700;
}


/* ---------- Loading, error and empty package messages ---------- */

#srx-ws .srx-status {
  padding: 13px 14px;
  color: var(--muted);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

#srx-ws .srx-status.bad {
  margin: 9px;
  border: 1px solid var(--bad-line);
  border-radius: 6px;
  background: var(--bad-bg);
  color: var(--bad);
}

#srx-ws .srx-empty {
  margin: 16px 10px;
  padding: 26px 18px;
  border: 1px dashed #c4d1e0;
  border-radius: 7px;
  background: #fff;
  color: var(--muted);
  text-align: center;
  font-size: 13px;
}


/* ---------- Package cards ---------- */

#srx-ws .srx-card {
  min-width: 0;
  margin: 8px 10px 0;
  padding: 10px 12px 8px;
  border: 1px solid #dde4ee;
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  overflow-wrap: anywhere;
}

#srx-ws .srx-card:last-child {
  margin-bottom: 10px;
}

#srx-ws .srx-card:hover {
  border-color: #c3d0e0;
}

#srx-ws .srx-card .c-row {
  display: flex;
  align-items: baseline;
  gap: 12px;
}

#srx-ws .srx-card .c-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  color: #162c45;
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.35;
}

#srx-ws .srx-card .c-total {
  flex: 0 0 auto;
  color: #183f6b;
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
}

#srx-ws .srx-card .c-sub {
  align-items: center;
  gap: 6px;
  margin-top: 3px;
}

#srx-ws .srx-card .c-meta {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--quiet);
  font-size: 12px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

#srx-ws .srx-tag {
  flex: 0 0 auto;
  padding: 0 8px;
  border-radius: 999px;
  background: #eef2f7;
  color: #40536b;
  font-size: 11px;
  font-weight: 600;
  line-height: 19px;
  white-space: nowrap;
}

#srx-ws .srx-tag.rec-BATAL { background: #fdecea; color: #a52222; }
#srx-ws .srx-tag.rec-REVISI,
#srx-ws .srx-tag.rec-PECAH { background: #fff3d6; color: #7a4300; }
#srx-ws .srx-tag.rec-CEK { background: #f0ebff; color: #59399d; }
#srx-ws .srx-tag.rec-TETAP { background: #e7f6ed; color: #135c38; }
#srx-ws .srx-tag.pair { background: #e8f2ff; color: #164f91; }
#srx-ws .srx-yearwarn.srx-belum::before { content: none; }

#srx-ws .srx-card .c-sum {
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  margin-top: 5px;
  color: #36475c;
  font-size: 12px;
  line-height: 1.4;
}

#srx-ws .srx-card .c-act {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px;
  margin-top: 6px;
}

#srx-ws .srx-act {
  min-height: 26px;
  padding: 3px 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--blue);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
}

#srx-ws .srx-act:hover:not(:disabled),
#srx-ws .srx-act[aria-expanded="true"] {
  background: var(--blue-soft);
}

#srx-ws .srx-act.is-rec {
  background: var(--blue);
  color: #fff;
}

#srx-ws .srx-act.is-rec:hover:not(:disabled),
#srx-ws .srx-act.is-rec[aria-expanded="true"] {
  background: var(--blue-dark);
}

#srx-ws .srx-act.danger {
  color: var(--bad);
}

#srx-ws .srx-act.danger:hover:not(:disabled),
#srx-ws .srx-act.danger[aria-expanded="true"] {
  background: var(--bad-bg);
}

#srx-ws .srx-act:disabled {
  color: #9aa8b8;
  cursor: not-allowed;
}

#srx-ws .srx-act:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 1px;
}


/* ---------- Pop-up aksi ---------- */

#srx-ws .srx-pop {
  position: absolute;
  z-index: 20;
  display: flex;
  flex-direction: column;
  width: min(390px, calc(100% - 16px));
  max-height: min(76%, 560px);
  overflow: hidden;
  border: 1px solid #cfd9e6;
  border-radius: 10px;
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  box-shadow: 0 12px 32px rgba(16, 32, 56, .22);
  animation: srx-pop-in .14s ease-out;
}

#srx-ws .srx-pop[hidden] {
  display: none;
}

@keyframes srx-pop-in {
  from { opacity: 0; transform: translateY(-4px) scale(.98); }
  to { opacity: 1; transform: none; }
}

#srx-ws .srx-pop .pop-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 4px 12px;
}

#srx-ws .srx-pop .pop-head b {
  font-size: 13px;
}

#srx-ws .srx-pop .pop-head span {
  color: var(--quiet);
  font-size: 12px;
}

#srx-ws .srx-pop .pop-head .srx-x {
  margin-left: auto;
  color: var(--quiet);
}

#srx-ws .srx-pop .pop-head,
#srx-ws .srx-pop .pop-foot {
  flex: none;
}

#srx-ws .srx-pop .pop-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 0 12px 8px;
}

#srx-ws .srx-pop .pop-body p {
  margin: 0 0 6px;
  line-height: 1.45;
}

#srx-ws .srx-pop .pop-diff {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-pop .pop-diff tr + tr {
  border-top: 1px solid #edf1f6;
}

#srx-ws .srx-pop .pop-diff th {
  padding: 4px 8px 4px 0;
  color: var(--muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

#srx-ws .srx-pop .pop-diff td {
  padding: 4px 0;
  text-align: right;
  white-space: nowrap;
}

#srx-ws .srx-pop .pop-diff td.arr {
  padding: 4px 6px;
  color: var(--quiet);
  text-align: center;
}

#srx-ws .srx-pop .pop-diff td.new {
  color: #103a68;
  font-weight: 650;
}

#srx-ws .srx-pop ul {
  margin: 6px 0 0;
  padding-left: 18px;
  color: #36475c;
}

#srx-ws .srx-pop li {
  margin: 2px 0;
  line-height: 1.4;
}

#srx-ws .srx-pop .pop-split {
  margin: 4px 0 0;
  padding-left: 20px;
}

#srx-ws .srx-pop .pop-split b {
  float: right;
  margin-left: 10px;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-pop .pop-block,
#srx-ws .srx-pop .pop-msg {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f0f6fd;
  color: #284a6e;
}

#srx-ws .srx-pop .pop-block {
  background: var(--warn-bg);
  color: #744000;
}

#srx-ws .srx-pop .pop-msg.bad {
  background: var(--bad-bg);
  color: var(--bad);
}

#srx-ws .srx-pop .pop-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-top: 1px solid #edf1f6;
}

#srx-ws .srx-sheet .srx-link,
#srx-ws .srx-pop .srx-link {
  margin-left: auto;
  padding: 4px 2px;
  border: 0;
  background: none;
  color: var(--blue);
  font-size: 12px;
  cursor: pointer;
}

#srx-ws .srx-sheet .srx-link:hover,
#srx-ws .srx-pop .srx-link:hover {
  text-decoration: underline;
}

#srx-ws .srx-pop .pop-note {
  padding: 0 12px 9px;
  color: var(--quiet);
  font-size: 11.5px;
}


/* ---------- Tanda pengadaan / non-pengadaan ---------- */

#srx-ws .srx-kls {
  display: inline-block;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: #eef0f3;
  color: #5b6676;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 16px;
  vertical-align: 1px;
}

#srx-ws .srx-kls.cek {
  background: #f0ebff;
  color: #59399d;
}

#srx-ws .srx-rka tbody tr.np td {
  color: #7d8a9a;
}

/* ---------- Compact laptops ---------- */

@media (max-width: 1450px) {
  #srx-ws {
    --gap: 7px;
    --control-h: 30px;
  }

  #srx-ws .srx-top {
    gap: 7px;
    padding: 7px 10px;
  }

  #srx-ws .srx-brand {
    font-size: 14px;
  }

  #srx-ws .srx-satker {
    flex-basis: 165px;
    min-width: 95px;
    padding-left: 9px;
    font-size: 11.5px;
  }

  #srx-ws .srx-top .srx-btn {
    padding: 4px 8px;
    font-size: 12px;
  }

  #srx-ws .srx-panes {
    grid-template-columns: minmax(0, 1.5fr) minmax(480px, 1fr);
  }

  #srx-ws .srx-phead {
    gap: 7px 9px;
    padding: 7px 8px;
  }

  #srx-ws .srx-phead label {
    font-size: 11.5px;
  }

  #srx-ws table.srx-rka {
    min-width: 730px;
    font-size: 12px;
  }

  #srx-ws .srx-rka th {
    padding: 7px 5px;
    font-size: 11.5px;
  }

  #srx-ws .srx-rka td {
    padding: 3px 5px;
  }

  #srx-ws .srx-rka td.code {
    font-size: 11px;
  }

  #srx-ws .srx-rka td.ur {
    min-width: 165px;
  }

  #srx-ws .srx-rka .srx-indent {
    padding-left: calc(var(--depth, 0) * 7px);
  }

  #srx-ws .srx-rupval {
    grid-template-columns: 12px minmax(0, 1fr) 24px;
    column-gap: 3px;
  }

  #srx-ws .srx-card {
    margin: 7px 8px 0;
    padding: 8px 10px 7px;
  }

  #srx-ws .srx-card .c-name {
    font-size: 13px;
  }

  #srx-ws .srx-card .c-lines {
    font-size: 12px;
  }

  #srx-ws .srx-card .c-act {
    gap: 4px;
  }

  #srx-ws .srx-card .c-act .srx-btn {
    min-height: 28px;
    padding: 4px 7px;
    font-size: 11.5px;
  }

  #srx-ws .srx-chip {
    padding: 3px 7px;
    font-size: 11.5px;
  }

  #srx-ws .srx-metric {
    padding: 6px;
  }

  #srx-ws .srx-metric-value {
    font-size: 12px;
  }

  #srx-ws .srx-card .c-adj {
    padding: 9px;
  }

  #srx-ws .srx-card .c-adj td,
  #srx-ws .srx-card .c-adj th {
    padding: 5px 6px;
  }

  #srx-ws .srx-focushead .srx-lockbar {
    top: -7px;
  }

  #srx-ws .srx-drop {
    margin-right: 18px;
    margin-left: 18px;
  }
}


/* ---------- Short screens, including 1366 × 768 ---------- */

@media (max-height: 800px) {
  #srx-ws {
    --gap: 7px;
  }

  #srx-ws .srx-filestat {
    padding: 4px 10px;
    font-size: 11.5px;
  }

  #srx-ws .srx-foot {
    padding: 0 10px 5px;
    font-size: 11.5px;
  }

  #srx-ws .srx-legend {
    gap: 4px 12px;
    padding: 5px 8px;
  }

  #srx-ws #srx-rhead {
    max-height: 38vh;
  }

  #srx-ws .srx-hint {
    margin-top: 6px;
    padding: 5px 7px;
  }

  #srx-ws .srx-yearwarn {
    margin-top: 6px;
    padding: 6px 8px;
  }

  #srx-ws .srx-drop {
    margin-top: 25px;
    padding: 24px 20px;
  }
}


/* ---------- Narrow windows and browser zoom ---------- */

@media (max-width: 1150px) {
  #srx-ws .srx-panes {
    grid-template-columns: minmax(0, 1.35fr) minmax(420px, 1fr);
  }

  #srx-ws .srx-satker {
    max-width: 240px;
  }

  #srx-ws .srx-spacer {
    display: none;
  }

  #srx-ws .srx-card .c-act [data-act="PEMBATALAN"] {
    margin-left: 0;
  }

  #srx-ws .srx-metrics {
    grid-template-columns: 1fr;
  }

  #srx-ws .srx-metric {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 8px;
  }

  #srx-ws .srx-metric + .srx-metric {
    border-top: 1px solid #d5e0ed;
    border-left: 0;
  }

  #srx-ws .srx-metric-label {
    margin: 0;
  }
}

@media (max-width: 850px) {
  #srx-ws .srx-panes {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  }

  #srx-ws #srx-rhead {
    max-height: 22vh;
  }

  #srx-ws .srx-top {
    max-height: 25vh;
    overflow: auto;
  }

  #srx-ws .srx-satker {
    flex: 1 1 130px;
  }

  #srx-ws .srx-foot {
    font-size: 11px;
  }
}


/* ---------- Windows high-contrast mode ---------- */

@media (forced-colors: active) {
  #srx-ws .srx-rka tbody tr.is-focus td {
    outline: 1px solid Highlight;
  }

  #srx-ws .srx-act[aria-expanded="true"] {
    outline: 2px solid Highlight;
  }

  #srx-ws .srx-chip.on {
    outline: 2px solid Highlight;
  }

  #srx-ws .srx-badge,
  #srx-ws .srx-mark,
  #srx-ws .srx-pair {
    forced-color-adjust: auto;
  }
}


/* ---------- Tambahan lokal ---------- */
#srx-ws .srx-yearwarn.is-mismatch { border-color: var(--bad-line); border-left-color: var(--bad); background: var(--bad-bg); color: var(--bad); }
#srx-ws .srx-yearwarn.is-mismatch::before { content: "Tahun tidak sama. "; }
#srx-ws .srx-card .ln .pr .how { color: var(--quiet); }
#srx-ws .srx-rupval { grid-template-columns: 15px minmax(max-content, 1fr) 26px; }
@media (max-height: 800px) { #srx-ws .srx-focushead .nt { display: none; } }
@media (max-width: 1450px) { #srx-ws .srx-rupval { grid-template-columns: 12px minmax(max-content, 1fr) 24px; } }

/* ---------- Isian revisi 1→1 di pop-up ---------- */

#srx-ws .srx-pop.is-edit {
  width: min(470px, calc(100% - 16px));
  max-height: min(82%, 560px);
  overscroll-behavior: contain;
}

#srx-ws .srx-pop .pop-edit {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-pop .pop-edit th,
#srx-ws .srx-pop .pop-edit td {
  padding: 4px 6px 4px 0;
  border-top: 1px solid #edf1f6;
  text-align: right;
  white-space: nowrap;
}

#srx-ws .srx-pop .pop-edit thead th {
  border-top: 0;
  color: var(--quiet);
  font-size: 11.5px;
  font-weight: 500;
}

#srx-ws .srx-pop .pop-edit th:first-child {
  width: 100%;
  font-weight: 500;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}

#srx-ws .srx-pop .pop-edit tfoot th,
#srx-ws .srx-pop .pop-edit tfoot td {
  border-top-color: #cfd9e6;
  font-weight: 600;
}

#srx-ws .srx-pop .pop-edit tfoot b {
  padding-right: 8px;
}

#srx-ws .srx-pop .pop-edit input {
  box-sizing: border-box;
  width: 124px;
  height: 28px;
  padding: 2px 7px;
  border: 1px solid #b9c7d8;
  border-radius: 6px;
  background: #fff;
  color: var(--ink);
  font: inherit;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

#srx-ws .srx-pop .pop-edit input:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 1px;
}

#srx-ws .srx-pop .pop-edit .is-changed input {
  border-color: var(--blue);
  background: #f0f6fd;
  color: #103a68;
  font-weight: 650;
}

#srx-ws .srx-pop .pop-edit .is-off th,
#srx-ws .srx-pop .pop-edit .is-off td {
  color: var(--quiet);
}

#srx-ws .srx-pop .pop-edit .is-off th,
#srx-ws .srx-pop .pop-edit .is-off td:nth-child(2) {
  text-decoration: line-through;
}

#srx-ws .srx-pop .pop-edit .pe-x {
  padding-right: 0;
}

#srx-ws .srx-pop .pop-edit .pe-mak {
  color: var(--muted);
  font-size: 11.5px;
  text-decoration: none;
}

#srx-ws .srx-pop .pop-edit .pe-mak .srx-link {
  margin-left: 0;
  text-align: left;
  padding: 0;
  font-size: 11.5px;
}

#srx-ws .srx-pop .pe-akun {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: 12px;
}

#srx-ws .srx-pop .pe-akun .bad {
  color: var(--bad);
  font-weight: 600;
}

#srx-ws .srx-pop .pe-note {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 12px;
}

#srx-ws .srx-pop [hidden] {
  display: none;
}

/* ---------- Simpan ke SiRUP: konfirmasi di pop-up ---------- */

#srx-ws .srx-pop .pop-field {
  display: block;
  margin: 8px 0 3px;
  color: var(--muted);
  font-weight: 600;
}

#srx-ws .srx-pop .pop-field span {
  color: var(--quiet);
  font-weight: 400;
}

#srx-ws .srx-pop textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid #b9c7d8;
  border-radius: 6px;
  color: var(--ink);
  font: inherit;
  resize: vertical;
}

#srx-ws .srx-pop textarea:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 1px;
}

#srx-ws .srx-pop .pop-warn,
#srx-ws .srx-sheet .sy-warn {
  margin: 8px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--warn-bg);
  color: #744000;
  line-height: 1.45;
}

#srx-ws .srx-btn.primary.danger {
  border-color: var(--bad);
  background: var(--bad);
}

#srx-ws .srx-btn.primary.danger:hover:not(:disabled) {
  background: #8a1b1b;
}

/* ---------- Pilihan PPK: listrik, telepon, air ---------- */

#srx-ws .srx-ppk {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
  padding: 5px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--subtle);
  color: var(--muted);
  font-size: 12px;
}

#srx-ws .srx-ppk[hidden] { display: none; }
#srx-ws .srx-ppk .ppk-t { font-weight: 600; cursor: help; }
#srx-ws .srx-ppk label { display: inline-flex; align-items: center; gap: 5px; color: var(--ink); cursor: pointer; }
#srx-ws .srx-ppk label span { color: var(--quiet); font-variant-numeric: tabular-nums; }

/* ---------- Panel PKKR & Struktur Anggaran ---------- */

#srx-ws .srx-sheet {
  position: absolute;
  z-index: 30;
  top: 64px;
  left: 50%;
  display: flex;
  flex-direction: column;
  width: min(980px, calc(100% - 32px));
  max-height: calc(100% - 96px);
  transform: translateX(-50%);
  border: 1px solid #cfd9e6;
  border-radius: 12px;
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  box-shadow: 0 18px 48px rgba(16, 32, 56, .28);
  animation: srx-pop-in .16s ease-out;
}

#srx-ws .srx-sheet[hidden] { display: none; }

#srx-ws .srx-sheet .sy-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 10px 6px 16px;
}

#srx-ws .srx-sheet .sy-head b { font-size: 14px; }
#srx-ws .srx-sheet .sy-head span { color: var(--quiet); }
#srx-ws .srx-sheet .sy-head .srx-x { margin-left: auto; color: var(--quiet); }

#srx-ws .srx-sheet .sy-tabs {
  display: flex;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
}

#srx-ws .srx-sheet .sy-tab {
  margin-bottom: -1px;
  padding: 6px 12px;
  border: 1px solid transparent;
  border-radius: 6px 6px 0 0;
  background: none;
  color: var(--muted);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

#srx-ws .srx-sheet .sy-tab.is-on {
  border-color: var(--line);
  border-bottom-color: #fff;
  background: #fff;
  color: var(--blue-dark);
}

#srx-ws .srx-sheet .sy-body {
  overflow: auto;
  padding: 12px 16px 14px;
}

#srx-ws .srx-sheet .sy-body > p { margin: 0 0 8px; line-height: 1.5; }

#srx-ws .srx-sheet .sy-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-sheet .sy-table th,
#srx-ws .srx-sheet .sy-table td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--line-soft);
  text-align: right;
  white-space: nowrap;
}

#srx-ws .srx-sheet .sy-table thead th {
  position: sticky;
  top: 0;
  background: var(--subtle);
  color: var(--muted);
  font-weight: 600;
}

#srx-ws .srx-sheet .sy-table th[scope="row"],
#srx-ws .srx-sheet .sy-table thead th:first-child { text-align: left; font-weight: 500; }
#srx-ws .srx-sheet .sy-table td.new { color: #103a68; font-weight: 650; }
#srx-ws .srx-sheet .sy-table td.chg { color: var(--warn); }
#srx-ws .srx-sheet .sy-table td.same { color: var(--quiet); }
#srx-ws .srx-sheet .sy-table td.ref { color: var(--quiet); }
#srx-ws .srx-sheet .sy-table tr.tot th,
#srx-ws .srx-sheet .sy-table tr.tot td { border-top: 2px solid var(--line); font-weight: 700; }

#srx-ws .srx-sheet .sy-steps td { text-align: left; }
#srx-ws .srx-sheet .sy-steps td.st .warn { color: #9a5b00; font-weight: 600; white-space: nowrap; }
#srx-ws .srx-sheet .sy-steps td:nth-child(1),
#srx-ws .srx-sheet .sy-steps td:nth-child(6),
#srx-ws .srx-sheet .sy-steps td:nth-child(7) { text-align: right; }
#srx-ws .srx-sheet .sy-steps td.nm { max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
#srx-ws .srx-sheet .code { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; }
#srx-ws .srx-sheet .sy-steps tr.ok td.st { color: var(--ok); }
#srx-ws .srx-sheet .sy-steps tr.fail td { background: var(--bad-bg); }
#srx-ws .srx-sheet .sy-steps tr.fail td.st { color: var(--bad); font-weight: 700; }
#srx-ws .srx-sheet .sy-steps tr.run td { background: var(--blue-pale); }

#srx-ws .srx-sheet .sy-scroll {
  max-height: 340px;
  overflow: auto;
  border: 1px solid var(--line-soft);
  border-radius: 6px;
}

#srx-ws .srx-sheet .sy-status { color: var(--muted); }
#srx-ws .srx-sheet .sy-status.bad,
#srx-ws .srx-sheet .sy-msg.bad { color: var(--bad); }
#srx-ws .srx-sheet .sy-note { color: var(--quiet); }
#srx-ws .srx-sheet .sy-ok { color: var(--ok); font-weight: 600; }

#srx-ws .srx-sheet .sy-block,
#srx-ws .srx-sheet .sy-msg {
  margin: 8px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f0f6fd;
  color: #284a6e;
}

#srx-ws .srx-sheet .sy-block { background: var(--warn-bg); color: #744000; }
#srx-ws .srx-sheet .sy-msg.bad { background: var(--bad-bg); }

#srx-ws .srx-sheet .sy-info { margin-top: 10px; color: var(--muted); }
#srx-ws .srx-sheet .sy-info summary { cursor: pointer; font-weight: 600; }
#srx-ws .srx-sheet .sy-info ul { max-height: 160px; overflow: auto; margin: 6px 0 0; padding-left: 18px; }

#srx-ws .srx-sheet .nw-scroll { max-height: none; }
#srx-ws .srx-sheet .nw-table th,
#srx-ws .srx-sheet .nw-table td { text-align: left; vertical-align: top; }
#srx-ws .srx-sheet .nw-table th:nth-child(3),
#srx-ws .srx-sheet .nw-table .nw-r td:nth-child(3) { text-align: right; }
#srx-ws .srx-sheet .nw-table td.nm { white-space: normal; min-width: 220px; }
#srx-ws .srx-sheet .nw-table td.nm b { font-weight: 600; }
#srx-ws .srx-sheet .nw-table tr.is-on td { background: var(--blue-pale); border-bottom-color: transparent; }
#srx-ws .srx-sheet .nw-table tr.is-cari td:first-child { box-shadow: inset 3px 0 0 var(--blue); }
#srx-ws .srx-sheet .nw-table tr.nw-isi > td { padding: 10px 12px 12px; background: var(--blue-pale); white-space: normal; }
#srx-ws .srx-sheet .nw-ket { margin-top: 2px; color: var(--quiet); font-size: 11.5px; font-family: inherit; }
#srx-ws .srx-sheet .nw-tahan { margin-top: 2px; color: var(--warn); }

#srx-ws .srx-sheet .nw-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 12px;
}

#srx-ws .srx-sheet .nw-grid .lebar { grid-column: 1 / -1; }
#srx-ws .srx-sheet .nw-grid .dua { grid-column: span 2; }
#srx-ws .srx-sheet .nw-f { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
#srx-ws .srx-sheet .nw-f > span { color: var(--muted); font-weight: 600; }

#srx-ws .srx-sheet .nw-grid input[type="text"],
#srx-ws .srx-sheet .nw-grid select,
#srx-ws .srx-sheet .nw-grid textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 30px;
  padding: 5px 8px;
  border: 1px solid #b9c7d8;
  border-radius: 6px;
  background: #fff;
  color: var(--ink);
  font: inherit;
}

#srx-ws .srx-sheet .nw-grid textarea { resize: vertical; }
#srx-ws .srx-sheet .nw-grid :focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
#srx-ws .srx-sheet .nw-bln { display: flex; align-items: center; gap: 5px; }
#srx-ws .srx-sheet .nw-bln select { flex: 1 1 0; min-width: 0; }
#srx-ws .srx-sheet .nw-bln i { color: var(--quiet); font-style: normal; white-space: nowrap; }
#srx-ws .srx-sheet .nw-cs { display: flex; flex-wrap: wrap; gap: 6px 18px; }
#srx-ws .srx-sheet .nw-c { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
#srx-ws .srx-sheet .nw-isi .sy-note { margin: 8px 0 0; }
#srx-ws .srx-sheet .nw-kaki { align-items: center; }
#srx-ws .srx-sheet .nw-kurang { color: var(--muted); }
#srx-ws .srx-sheet .nw-tanpainduk { flex-basis: 100%; margin: 4px 0 0; }
#srx-ws .srx-sheet .nw-kurang.bad { color: var(--bad); }
#srx-ws .srx-sheet .nw-yakin { border-collapse: collapse; }
#srx-ws .srx-sheet .nw-yakin th { padding: 3px 14px 3px 0; border: 0; background: none; color: var(--muted); font-weight: 600; white-space: nowrap; }
#srx-ws .srx-sheet .nw-yakin td { padding: 3px 0; border: 0; white-space: normal; }
#srx-ws .srx-sheet .nw-sama { margin: 10px 0 12px; border: 1px solid #cfd9e6; border-radius: 10px; background: #f7f9fc; }
#srx-ws .srx-sheet .nw-sama-k { display: flex; align-items: center; gap: 4px 12px; min-width: 0; padding-right: 14px; }
#srx-ws .srx-sheet .nw-lipat { flex: none; padding: 9px 4px 9px 14px; border: 0; background: none; color: inherit; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
#srx-ws .srx-sheet .nw-lipat::before { content: '▸'; display: inline-block; width: 18px; color: var(--blue); font-size: 16px; line-height: 1; }
#srx-ws .srx-sheet .nw-lipat[aria-expanded="true"]::before { content: '▾'; }
#srx-ws .srx-sheet .nw-lipat:hover { text-decoration: underline; }
#srx-ws .srx-sheet .nw-lipat:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; border-radius: 8px; }
#srx-ws .srx-sheet .nw-sama [data-nw-samastat] { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#srx-ws .srx-sheet .nw-sama.is-buka [data-nw-samastat] { white-space: normal; }
#srx-ws .srx-sheet .nw-lipat2 { flex: none; }
#srx-ws .srx-sheet .nw-ringkas { margin-left: 8px; color: var(--muted); }
#srx-ws .srx-sheet .nw-sama fieldset { min-width: 0; margin: 0; padding: 0 14px 12px; border: 0; }
#srx-ws .srx-sheet .nw-sama fieldset[hidden] { display: none; }
#srx-ws .srx-sheet .nw-sama .nw-ket { margin: 0 0 8px; }
#srx-ws .srx-sheet .nw-siap { color: #1a6b3a; font-weight: 600; }
#srx-ws .srx-sheet .nw-stat { margin-top: 3px; font-size: 12px; }
#srx-ws .srx-sheet .nw-nama { display: flex; align-items: flex-start; gap: 7px; cursor: pointer; }
#srx-ws .srx-sheet .nw-nama input { flex: none; margin: 2px 0 0; }
#srx-ws .srx-sheet .nw-nama ~ .nw-ket,
#srx-ws .srx-sheet .nw-nama ~ .nw-stat { margin-left: 20px; }
#srx-ws .srx-sheet .nw-atas { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin: 10px 0 6px; }
#srx-ws .srx-sheet .nw-jalan { position: sticky; top: -12px; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
#srx-ws .srx-sheet .nw-beda { color: var(--warn); }
#srx-ws .srx-sheet .nw-pecah .nw-ket,
#srx-ws .srx-sheet .nw-pecah .nw-tahan { margin-left: 20px; }
#srx-ws .srx-sheet .nw-pecah tr.is-on td { background: var(--blue-pale); }
#srx-ws .srx-sheet .nw-massal { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 8px 0; }
#srx-ws .srx-sheet .nw-massal .nw-ket { margin: 0 0 0 8px; }
#srx-ws .srx-sheet .nw-massal select,
#srx-ws .srx-sheet .nw-table [data-tag] { padding: 5px 6px; border: 1px solid #b9c6d6; border-radius: 6px; background: #fff; color: inherit; font: inherit; }
#srx-ws .srx-sheet .nw-table [data-tag="jenis"] { width: 128px; }
#srx-ws .srx-sheet .nw-table [data-tag="metode"] { width: 158px; }
#srx-ws .srx-sheet .nw-massal select:focus-visible,
#srx-ws .srx-sheet .nw-table [data-tag]:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
#srx-ws .srx-sheet .nw-aksi { white-space: nowrap; }
#srx-ws .srx-sheet .nw-aksi .srx-act { display: block; width: 100%; margin: 0 0 4px; text-align: center; }
#srx-ws .srx-sheet .nw-khusus .nw-grid { margin-top: 8px; }
#srx-ws .srx-sheet .nw-cek li { margin-bottom: 5px; }
#srx-ws .srx-sheet .nw-cek ul { max-height: 260px; }
#srx-ws .srx-sheet .nw-judul { margin: 0 0 4px; font-size: 14px; font-weight: 600; }
#srx-ws .srx-sheet .nw-induk { margin: 8px 0 4px; }
#srx-ws .srx-sheet .nw-induk .nw-c { align-items: flex-start; }
#srx-ws .srx-sheet .nw-pecah th,
#srx-ws .srx-sheet .nw-pecah td { text-align: left; vertical-align: top; }
#srx-ws .srx-sheet .nw-pecah td:first-child { white-space: normal; min-width: 260px; }
#srx-ws .srx-sheet .nw-pecah th:last-child,
#srx-ws .srx-sheet .nw-pecah td.rp { text-align: right; }

#srx-ws .srx-sheet .sy-foot {
  display: flex;
  gap: 6px;
  margin-top: 12px;
}

/* ---------- Pemberitahuan hasil simpan ---------- */

#srx-ws .srx-toast {
  position: absolute;
  z-index: 40;
  right: 16px;
  bottom: 40px;
  max-width: min(520px, calc(100% - 32px));
  padding: 9px 12px;
  border: 1px solid #a9d8bd;
  border-radius: 8px;
  background: var(--ok-bg);
  color: var(--ok);
  font-size: 12.5px;
  line-height: 1.45;
  box-shadow: 0 8px 24px rgba(16, 32, 56, .18);
  cursor: pointer;
}

#srx-ws .srx-toast.bad { border-color: var(--bad-line); background: var(--bad-bg); color: var(--bad); }
#srx-ws .srx-toast[hidden] { display: none; }
`;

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

    // ─── KPA: simpan usulan lewat revisi satu ke banyak ──────────────────────
    // Satu layar sebelum → sesudah: pilih paket induk, usulan yang ikut, alasan, lalu simpan.
    const INDUK_ALASAN = () => `Menambah paket dari RKA-K/L/DIPA TA ${ctx.tahun} yang belum tercantum di RUP.`;
    const indukPaket = () => { const s = sync.nwInduk; return s && s.id ? state.rup.find(p => p.id === s.id) || null : null; };
    const indukIkut = () => nwSiapTitip().filter(u => !sync.nwInduk.lepas.has(u.id));

    function indukKurang() {
        const s = sync.nwInduk;
        if (!indukPaket()) return 'Pilih paket induk.';
        if (s.cek) return 'Memeriksa paket induk di SiRUP…';
        if (s.err) return s.err;
        if (!indukIkut().length) return 'Centang paling sedikit satu usulan.';
        if (!s.alasan.trim()) return 'Alasan revisi wajib diisi.';
        if (!s.yakin) return 'Pastikan dulu paket induk belum dipakai.';
        return '';
    }

    // Komponen yang sisa pagunya di PKKR lebih kecil dari jumlah usulan yang ikut.
    function indukLewatPagu(ikut) {
        const butuh = new Map();
        ikut.forEach(u => { const id = sync.nwIsi.get(u.id).sumberDana[0].komponen; butuh.set(id, (butuh.get(id) || 0) + u.pagu); });
        return sync.nw.acuan.komponen.filter(k => butuh.has(String(k.id)) && k.sisaPagu != null && Number(k.sisaPagu) < butuh.get(String(k.id)))
            .map(k => `${String(k.kode).trim()} (sisa ${rpTxt(k.sisaPagu)}, perlu ${rpTxt(butuh.get(String(k.id)))})`);
    }

    function indukHtml() {
        const s = sync.nwInduk, semua = nwSiapTitip(), ikut = indukIkut(), p = indukPaket(), mati = sync.nwBusy ? ' disabled' : '';
        const { sama, lain } = calonInduk(semua), a = sync.nw.acuan, nama = (list, id) => (list.find(x => x.id === id) || {}).name || '-';
        const opsi = (list) => list.map(q => { const r = state.analysis && state.analysis.pkg.get(q.id);
            return `<option value="${esc(q.id)}"${q.id === s.id ? ' selected' : ''}>${esc(`${q.id} · ${clip(q.nama, 70)} · ${rpTxt(q.total)}${r && ['BATAL', 'PECAH', 'REVISI', 'CEK'].includes(r.rec) ? ' · usulan tool: ' + REC[r.rec].label.toLowerCase() : ''}`)}</option>`; }).join('');
        const grup = (label, list) => (list.length ? `<optgroup label="${label}">${opsi(list)}</optgroup>` : '');
        const total = ikut.reduce((t, u) => t + u.pagu, 0);
        const baris = semua.map(u => { const f = sync.nwIsi.get(u.id), on = !s.lepas.has(u.id);
            return `<tr><td><label class="nw-c"><input type="checkbox" data-induk="usulan" data-id="${esc(u.id)}"${on ? ' checked' : ''}${mati}> <span>${esc(f.namaPaket)}</span></label></td><td class="code" title="${esc(u.key)}">${esc(shortMak(u.key))}</td><td>${on ? 'paket baru' : 'tidak ikut'}<div class="nw-ket">${esc(`${nama(a.jenis, f.jenisPengadaan[0].jenisPengadaan)} · ${f.pengadaanDikecualikan ? 'Dikecualikan' : nama(a.metode, f.rencanaMetodePemilihan)} · pemilihan ${namaBulan(f.jadwalPemilihan.awal)}`)}</div></td><td class="rp">${rpTxt(u.pagu)}</td></tr>`; }).join('');
        const kurang = indukKurang(), lewat = indukLewatPagu(ikut);
        return '<h4 class="nw-judul">Simpan lewat revisi satu ke banyak</h4>' +
            '<p>Satu paket terumumkan direvisi menjadi beberapa paket. Paket pertama sama persis dengan paket induk; usulan di bawah menjadi paket kedua dan seterusnya.</p>' +
            `<div class="nw-grid nw-induk"><label class="nw-f lebar"><span>Paket induk (utamakan yang komponennya sama)</span><select data-induk="id"${mati}><option value="">pilih…</option>` +
                grup('Komponen yang sama dengan usulan', sama) + grup('Paket lain', lain) + '</select></label></div>' +
            `<p class="nw-ket" data-induk-status="1" role="status">${esc(!p ? '' : s.cek ? 'Memeriksa paket induk di SiRUP…' : s.err || 'Paket ini bisa dipakai menurut SiRUP.')}</p>` +
            '<div class="sy-scroll"><table class="sy-table nw-pecah"><thead><tr><th scope="col">Paket</th><th scope="col">MAK</th><th scope="col">Keterangan</th><th scope="col">Pagu</th></tr></thead><tbody>' +
                (p ? `<tr><td>${esc(p.id)} · ${esc(p.nama)}</td><td class="code">${esc(Array.from(new Set(p.lines.map(l => shortMak(l.key)))).slice(0, 2).join(', '))}</td><td>isi tetap, kode RUP baru</td><td class="rp">${rpTxt(p.total)}</td></tr>` : '') + baris + '</tbody></table></div>' +
            (p ? `<p>Sebelum: 1 paket, ${rpTxt(p.total)}. Sesudah: <b>${ikut.length + 1} paket, ${rpTxt(p.total + total)}</b>.</p>` : '') +
            (lewat.length ? `<p class="sy-warn">Sisa pagu komponen di PKKR SiRUP lebih kecil dari usulan: ${esc(lewat.join('; '))}. SiRUP bisa menolaknya; sesuaikan dulu lewat tab PKKR.</p>` : '') +
            `<div class="nw-grid nw-induk"><label class="nw-f lebar"><span>Alasan revisi (wajib, tercatat di SiRUP)</span><textarea data-induk="alasan" rows="2" maxlength="500"${mati}>${esc(s.alasan)}</textarea></label>` +
            `<label class="nw-c lebar"><input type="checkbox" data-induk="yakin"${s.yakin ? ' checked' : ''}${mati}> <span>Paket induk belum dipakai di SPSE, e-Katalog, atau kontrak. SiRUP tidak selalu memeriksanya, dan kode RUP-nya berganti setelah direvisi.</span></label></div>` +
            (p ? `<p class="sy-warn">Langsung tersimpan di SiRUP atas nama akun yang sedang login (${esc(namaPeran(ctx.role))}). Paket ${esc(p.id)} tidak terumumkan lagi, dan semua paket hasilnya berstatus Final Draft. Umumkan semuanya di SiRUP; sebelum itu pagu terumumkan berkurang ${rpTxt(p.total)}.</p>` : '') +
            (sync.nwMsg ? `<p class="sy-msg${sync.nwBad ? ' bad' : ''}" role="status">${esc(sync.nwMsg)}</p>` : '') +
            `<div class="sy-foot"><button type="button" class="srx-btn primary" data-sync="nw-induk-save"${kurang || sync.nwBusy ? ' disabled' : ''}>${sync.nwBusy ? 'Menyimpan…' : 'Simpan ke SiRUP'}</button>` +
            `<button type="button" class="srx-btn" data-sync="nw-induk-back"${mati}>Kembali</button><span class="nw-kurang" data-induk-kurang="1">${esc(sync.nwBusy || s.err ? '' : kurang)}</span></div>`;
    }

    async function cekInduk() {
        const s = sync.nwInduk, p = indukPaket(), no = ++s.no;
        s.err = ''; s.cek = !!p; s.yakin = false; sync.nwMsg = '';
        renderSync();
        if (!p) return;
        let err = '';
        try { await periksaInduk(p); } catch (e) { err = e.message; }
        if (sync.nwInduk !== s || s.no !== no) return;                   // pilihannya sudah berganti
        s.cek = false; s.err = err;
        renderSync();
    }

    function onIndukInput(el) {
        const s = sync.nwInduk, k = el.dataset.induk;
        if (!s || sync.nwBusy) return;
        if (k === 'id') { if (el.value !== s.id) { s.id = el.value; cekInduk(); } return; }
        if (k === 'usulan') { if (el.checked) s.lepas.delete(el.dataset.id); else s.lepas.add(el.dataset.id); renderSync(); const n = $(`#srx-sync [data-induk="usulan"][data-id="${CSS_ID(el.dataset.id)}"]`); if (n) n.focus({ preventScroll: true }); return; }
        if (k === 'yakin') s.yakin = el.checked; else s.alasan = el.value;
        const kurang = indukKurang(), b = $('#srx-sync [data-sync="nw-induk-save"]'), t = $('#srx-sync [data-induk-kurang]');
        if (b) b.disabled = !!kurang;
        if (t) t.textContent = s.err ? '' : kurang;
    }

    async function onIndukClick(what, e) {
        const n = sync.nw;
        if (!n || !n.titip || sync.nwBusy) return;
        if (what === 'nw-induk') { if (nwSiapTitip().length) { sync.nwInduk = { id: '', no: 0, cek: false, err: '', lepas: new Set(), alasan: INDUK_ALASAN(), yakin: false }; sync.nwBuka = ''; sync.nwMsg = ''; sync.nwIndukJadi = ''; renderSync(); } return; }
        const s = sync.nwInduk;
        if (what === 'nw-induk-back') { sync.nwInduk = null; sync.nwMsg = ''; renderSync(); return; }
        const p = indukPaket();
        if (what !== 'nw-induk-save' || !s || !p || indukKurang()) return;
        if (!nwSegar() || n.rup !== state.rup || n.belum !== state.belum) { sync.nwMsg = 'Daftar paket sudah berubah. Tekan "Kembali", lalu "Baca ulang".'; sync.nwBad = true; renderSync(); return; }
        const daftar = indukIkut().map(u => ({ u, f: sync.nwIsi.get(u.id) }));
        sync.nwBusy = true; sync.nwMsg = 'Memeriksa daftar paket terbaru, lalu menyimpan…'; sync.nwBad = false;
        renderSync();
        let segar = true;
        try {
            const r = await pecahInduk(p, daftar, s.alasan, e);
            daftar.forEach(x => sync.nwIsi.delete(x.u.id));
            sync.nwInduk = null; sync.nwMsg = ''; sync.nwIndukJadi = r.msg;
            toast(r.msg);
            segar = await segarkanPaket(p, r).catch(() => false);
        } catch (err) {
            if (!err.pasti) { daftar.forEach(x => sync.nwKunci.add(x.u.id)); sync.nwKunci.add('induk:' + p.id); s.id = ''; s.yakin = false; }
            sync.nwMsg = err.message; sync.nwBad = true;
            toast(err.message, true);
        }
        sync.nwBusy = false;
        if (!segar) { loadRupFor(ctx.tahun); return; }
        if (sync.nw === n && nwSegar()) nwHitung();
        renderSync();
    }

    // ─── PPK: simpan beberapa paket sekaligus ────────────────────────────────
    // SiRUP hanya menerima satu paket per kiriman, jadi paket yang dicentang dikirim berurutan dengan
    // pemeriksaan yang sama seperti simpan satu paket. Berhenti pada penolakan pertama, jawaban yang tidak
    // pasti, daftar yang berubah, atau tombol Hentikan. Tidak ada yang dicoba ulang sendiri.
    function siapDicentang() {
        const siap = nwSiapTitip(), dicentang = siap.filter(u => sync.nwPilih.has(u.id));
        return { siap, dicentang, pakai: dicentang.length ? dicentang : siap };
    }
    const semuaIkut = () => nwSiapTitip().filter(u => !sync.nwSemua.lepas.has(u.id));
    const tanyaKeluar = (e) => { e.preventDefault(); e.returnValue = ''; };

    // Isian satu paket yang tidak sama dengan isian bersama.
    function bedaBersama(f, n) {
        const s = sync.nwSama, b = [];
        if (JSON.stringify(f._lok) !== JSON.stringify(s.lok)) b.push(`Lokasi ${[f._lok.detailLokasi.trim(), f._lok.kabupaten.name].filter(Boolean).join(', ')}`);
        [['Pemilihan', 'jadwalPemilihan'], ['Kontrak', 'jadwalKontrak'], ['Pemanfaatan', 'jadwalPemanfaatan']].forEach(([nm, k]) => {
            if (f[k].awal !== s[k].awal || f[k].akhir !== s[k].akhir) b.push(`${nm} ${nwRentang(f[k])}`);
        });
        if (n.acuan.blu && !f.pengadaanDikecualikan && f.alasanMenggunakanAturanPbjp !== s.alasanBlu) b.push('Alasan BLU: ' + f.alasanMenggunakanAturanPbjp);
        if (!f.produkDalamNegeri) b.push('bukan produk dalam negeri');
        if (!f.usahaKecilKoperasi) b.push('bukan usaha kecil/koperasi');
        if (f.isPraDipa) b.push('pra-DIPA');
        return b;
    }

    function semuaHtml(n) {
        const s = sync.nwSemua, a = n.acuan, nm = (list, id) => (list.find(x => x.id === id) || {}).name || '-';
        const baris = s.jalan ? s.daftar : nwSiapTitip().map(u => ({ u, f: sync.nwIsi.get(u.id), st: '' }));
        const ikut = s.jalan ? baris : baris.filter(x => !s.lepas.has(x.u.id)), total = ikut.reduce((t, x) => t + x.u.pagu, 0);
        const keadaan = { tunggu: 'Menunggu', kirim: 'Menyimpan…', ok: '✓ Tersimpan', gagal: 'Gagal' };
        const isi = baris.map(({ u, f, st }) => {
            const beda = bedaBersama(f, n), salah = s.salah.get(u.id);
            return `<tr${st === 'kirim' ? ' class="is-on"' : ''}><td><label class="nw-c"><input type="checkbox" data-semua="paket" data-id="${esc(u.id)}"${s.jalan || !s.lepas.has(u.id) ? ' checked' : ''}${s.jalan ? ' disabled' : ''}> <span>${esc(f.namaPaket)}</span></label>` +
                `<div class="nw-ket">${esc([nm(a.jenis, f.jenisPengadaan[0].jenisPengadaan), nm(opsiMetode(a), metodeDipilih(f)), danaSingkat(n, f.sumberDana[0].asalDana), f.volumePekerjaan].join(' · '))}</div>` +
                (beda.length ? `<div class="nw-ket nw-beda">${esc(beda.join(' · '))}</div>` : '') + (salah ? `<div class="nw-tahan">Ditolak: ${esc(salah)}</div>` : '') +
                `</td><td class="code" title="${esc(u.key)}">${esc(shortMak(u.key))}</td>${s.jalan ? `<td>${st === 'ok' ? '<span class="nw-siap">✓ Tersimpan</span>' : keadaan[st]}</td>` : ''}<td class="rp">${rpTxt(u.pagu)}</td></tr>`;
        }).join('');
        const lewat = s.jalan ? [] : indukLewatPagu(ikut.map(x => x.u));
        const gelap = s.jalan ? 0 : ikut.filter(x => n.hasil.takTerlihat.has(kode5(x.u.key))).length;
        const samaTxt = nwRingkas(n);
        return '<h4 class="nw-judul">Simpan sekaligus sebagai Draft</h4>' +
            (samaTxt ? `<p>Dipakai semua paket, kecuali yang disebut di barisnya: ${esc(samaTxt)}, produk dalam negeri, usaha kecil/koperasi.</p>` : '') +
            (s.jalan ? `<div class="sy-msg nw-jalan"><span role="status">${s.stop ? 'Menghentikan setelah paket ini selesai…' : `Menyimpan ${s.ke} dari ${baris.length}. Jangan tutup tab ini.`}</span>` +
                `<button type="button" class="srx-btn" data-sync="nw-semua-stop"${s.stop ? ' disabled' : ''}>Hentikan</button></div>`
                : (sync.nwMsg ? `<p class="sy-msg${sync.nwBad ? ' bad' : ''}" role="status">${esc(sync.nwMsg)}</p>` : '') + `<p class="nw-atas"><label class="nw-c"><input type="checkbox" data-semua="*"${baris.length && ikut.length === baris.length ? ' checked' : ''}> Centang semua</label> <b>${ikut.length} paket, ${rpTxt(total)}</b></p>`) +
            `<div class="sy-scroll nw-scroll"><table class="sy-table nw-pecah"><thead><tr><th scope="col">Paket</th><th scope="col">MAK</th>${s.jalan ? '<th scope="col">Keadaan</th>' : ''}<th scope="col">Pagu</th></tr></thead><tbody>${isi}</tbody></table></div>` +
            (lewat.length ? `<p class="sy-warn">Sisa pagu komponen di PKKR SiRUP lebih kecil dari paket yang dicentang: ${esc(lewat.join('; '))}. SiRUP bisa menolaknya; sesuaikan dulu lewat tab PKKR.</p>` : '') +
            (gelap ? `<p class="sy-warn">${gelap} paket ada di komponen yang memuat paket lain yang tidak terlihat akun ini, mungkin Draft PPK lain. Pastikan dulu tidak ganda.</p>` : '') +
            (s.jalan || !ikut.length ? '' : `<p class="sy-warn">Simpan ${ikut.length} paket ini ke SiRUP sebagai Draft atas nama akun yang sedang login${ctx.role ? ' (' + esc(namaPeran(ctx.role)) + ')' : ''}? Paket dikirim satu per satu dari atas, dan berhenti begitu ada yang ditolak atau jawaban SiRUP tidak jelas. Draft belum diumumkan dan masih bisa diubah atau dihapus di SiRUP.` +
                `${!sync.nwJadi.length && ikut.length > 1 ? ' Baru pertama kali menyimpan lewat tool ini? Centang satu paket dulu, lalu periksa hasilnya di SiRUP.' : ''}</p>`) +
            (s.jalan ? '' : `<div class="sy-foot"><button type="button" class="srx-btn primary" data-sync="nw-semua-save"${ikut.length && !s.ragu ? '' : ' disabled'}>Simpan ke SiRUP</button><button type="button" class="srx-btn" data-sync="nw-semua-back">Kembali</button></div>`);
    }

    function onSemuaInput(el) {
        const s = sync.nwSemua, k = el.dataset.semua;
        if (!s || s.jalan) return;
        (k === '*' ? nwSiapTitip().map(u => u.id) : [el.dataset.id]).forEach(id => { if (el.checked) s.lepas.delete(id); else s.lepas.add(id); });
        renderSync();
        const x = $(`#srx-sync [data-semua="${k}"]${k === '*' ? '' : `[data-id="${CSS_ID(el.dataset.id)}"]`}`);
        if (x) x.focus({ preventScroll: true });
    }

    function onSemuaClick(what, e) {
        const n = sync.nw, s = sync.nwSemua;
        if (!n || !n.hasil || n.titip || n.tutup) return;
        if (what === 'nw-semua-stop') { if (s && s.jalan) { s.stop = true; renderSync(); } return; }
        if (sync.nwBusy) return;
        if (what === 'nw-semua') {
            const { siap, dicentang } = siapDicentang();
            if (!siap.length) return;
            sync.nwSemua = { lepas: new Set(dicentang.length ? siap.filter(u => !dicentang.includes(u)).map(u => u.id) : []), salah: new Map(), jalan: false, stop: false, ragu: false, daftar: null, ke: 0 };
            sync.nwBuka = ''; sync.nwYakin = false; sync.nwMsg = '';
            renderSync();
            const b = $('#srx-sync .sy-body');
            if (b) b.scrollTop = 0;
            return;
        }
        if (what === 'nw-semua-back') { sync.nwSemua = null; sync.nwMsg = ''; renderSync(); return; }
        if (what === 'nw-semua-save' && s && !s.ragu) simpanSemua(e);
    }

    async function simpanSemua(e) {
        const n = sync.nw, s = sync.nwSemua;
        if (!e || e.isTrusted !== true) return;                          // hanya klik pengguna
        const daftar = semuaIkut().map(u => ({ u, f: sync.nwIsi.get(u.id), st: 'tunggu' }));
        if (!daftar.length) return;
        Object.assign(s, { jalan: true, stop: false, daftar, ke: 0, salah: new Map() });
        sync.nwBusy = true; sync.nwMsg = ''; sync.nwBad = false;
        window.addEventListener('beforeunload', tanyaKeluar);
        let ok = 0, kena = 0, sebab = '';
        try {
            for (const x of daftar) {
                if (s.stop) { sebab = 'Dihentikan sesuai permintaan Anda.'; break; }
                if (sync.nw !== n || !nwSegar() || n.rup !== state.rup || n.belum !== state.belum) { s.ragu = true; sebab = 'Daftar paket di panel sudah berubah. Tekan "Kembali", lalu "Baca ulang".'; break; }
                s.ke++; x.st = 'kirim';
                renderSync();
                const tr = $('#srx-sync .nw-pecah tr.is-on');
                if (tr) tr.scrollIntoView({ block: 'center' });
                try {
                    await simpanUsulan(x.u, x.f, e, n);
                    x.st = 'ok'; ok++;
                } catch (err) {
                    x.st = 'gagal';
                    sebab = `Berhenti di "${clip(x.f.namaPaket, 70)}": ${/[.!?]$/.test(err.message) ? err.message : err.message + '.'}`;
                    if (!err.pasti) { sync.nwKunci.add(x.u.id); s.ragu = true; kena = 1; sebab += ' Hasil paket ini tidak pasti. Tekan "Kembali", lalu "Baca ulang" sebelum melanjutkan.'; }
                    else if (!err.umum) { s.lepas.add(x.u.id); s.salah.set(x.u.id, err.message); kena = 1; }
                    break;
                }
            }
        } finally {
            window.removeEventListener('beforeunload', tanyaKeluar);
            sync.nwBusy = false; s.jalan = false; s.daftar = null;
            if (sync.nw === n) nwHitung();
        }
        if (ok === daftar.length) {
            sync.nwSemua = null;
            toast(`${ok} paket tersimpan sebagai Draft. Lanjutkan di SiRUP: periksa isinya dan finalkan; setelah itu KPA yang mengumumkan.`);
        } else {
            const sisa = daftar.length - ok - kena;
            sync.nwMsg = `${ok} dari ${daftar.length} paket tersimpan. ${sebab}${sisa ? ` ${sisa} paket belum dikirim.` : ''}`; sync.nwBad = true;
            toast(`${ok} dari ${daftar.length} paket tersimpan, lalu berhenti. Lihat keterangannya di panel.`, true);
        }
        renderSync();
        const b = $('#srx-sync .sy-body');
        if (b) b.scrollTop = 0;
    }

    // ═════════════════════════════════════════════════════════════════ INIT ══
    // SiRUP baru adalah aplikasi satu halaman (Next.js): body bisa di-render
    // ulang saat berpindah menu, jadi tombol dipasang ulang bila hilang.
    function init() {
        injectStyles();
        injectButton();
        const obs = new MutationObserver(pasangUlang);
        obs.observe(document.body, { childList: true });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(init, 800));
    } else {
        setTimeout(init, 800);
    }
})();
