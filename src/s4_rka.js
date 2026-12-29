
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
