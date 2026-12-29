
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
