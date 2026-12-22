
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
