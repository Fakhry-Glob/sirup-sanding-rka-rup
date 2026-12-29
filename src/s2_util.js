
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
