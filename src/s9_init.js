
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
