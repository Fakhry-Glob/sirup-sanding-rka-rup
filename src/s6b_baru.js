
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
