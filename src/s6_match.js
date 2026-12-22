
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
