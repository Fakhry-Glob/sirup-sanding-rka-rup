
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
