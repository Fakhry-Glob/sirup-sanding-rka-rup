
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
