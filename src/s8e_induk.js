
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
