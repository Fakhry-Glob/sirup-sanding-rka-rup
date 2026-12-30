// ==UserScript==
// @name         SiRUP Baru — Sanding RKA ↔ RUP (dua panel)
// @namespace    https://github.com/Fakhry-Glob/sirup-sanding-rka-rup
// @version      4.8.0
// @description  SYNC RKA untuk SiRUP baru (pengadaan.inaproc.id/sirup): jendela melayang berisi file RKA-K/L atau FA Detail SAKTI (Excel atau PDF) di kiri dan paket terumumkan di kanan. Arahkan kursor ke baris anggaran untuk menyaring paket terkait; tiap paket punya pop-up Adjust / Revisi 1→1 / 1→banyak / Batal; pagu per baris anggaran bisa diisi langsung di pop-up. Belanja RKA yang belum berpaket diusulkan sebagai paket baru: PPK menyimpannya sebagai Draft, KPA lewat revisi satu ke banyak atau menitipkan berkasnya ke PPK. Item non-pengadaan ditandai; listrik, telepon, dan air menurut pilihan PPK. Perubahan (batal, revisi, paket baru, PKKR, Struktur Anggaran) disimpan ke SiRUP hanya saat pengguna menekan Simpan ke SiRUP setelah memeriksa perubahan sebelum → sesudah.
// @author       Fakhry-Glob
// @match        https://pengadaan.inaproc.id/sirup
// @match        https://pengadaan.inaproc.id/sirup/*
// @require      https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.3.0/exceljs.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js
// @require      https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js
// @homepageURL  https://github.com/Fakhry-Glob/sirup-sanding-rka-rup
// @updateURL    https://cdn.jsdelivr.net/gh/Fakhry-Glob/sirup-sanding-rka-rup@master/sirup_baru_sanding.user.js
// @downloadURL  https://cdn.jsdelivr.net/gh/Fakhry-Glob/sirup-sanding-rka-rup@master/sirup_baru_sanding.user.js
// @grant        none
// @noframes
// @run-at       document-idle
// ==/UserScript==

// Tampermonkey menjalankan @require dan skrip ini di dalam satu fungsi pembungkus. ExcelJS
// mengisi regeneratorRuntime dalam mode strict; tanpa deklarasi di bawah ia beralih ke
// Function(...), yang ditolak CSP SiRUP baru (tanpa 'unsafe-eval'), dan seluruh skrip berhenti.
// Deklarasi var ini terangkat ke awal fungsi pembungkus itu, jadi ExcelJS memakainya.
var regeneratorRuntime; // eslint-disable-line no-unused-vars

(function() {
    'use strict';

    // ═════════════════════════════════════════════════════════ KONFIGURASI ══
    const APP_TITLE = 'SYNC RKA';
    const APP_VERSION = '4.8.0';

    // SiRUP baru (Next.js) mengambil seluruh datanya dari satu endpoint GraphQL.
    // Script membaca lewat QUERY. Data baru berubah ketika pengguna sendiri menekan
    // "Simpan ke SiRUP" setelah memeriksa perubahan sebelum → sesudah.
    const GQL_URL = '/sirup/graphql';
    const PER_PAGE_PAKET = 500;   // batas server: "perPage maksimal 500"
    const CONCURRENCY = 5;        // detail paket ditarik paralel, jangan berlebihan
    const HOVER_DELAY = 140;      // ms; kursor yang sekadar lewat tidak mengganti filter

    const ctx = {
        tahun: new Date().getFullYear(),
        tahunHalaman: null,       // tahun yang sedang dipilih di menu "Pilih Tahun" SiRUP
        tahunAktif: [],
        idSatker: '',
        satkerKode: '',
        satkerName: '',
        role: '',
        ppk: { listrik: 'P', telepon: 'P', air: 'P' }   // pilihan PPK per satker, lihat muatPilihanPpk
    };

    // Keadaan tampilan dua panel.
    const state = {
        rka: null,                // hasil parse file (lihat buildRka)
        file: null,
        fileNote: '',
        yearConfirmed: false,     // tahun file tak terbaca, tetapi pengguna sudah memastikan
        rup: [],                  // paket terumumkan + baris anggarannya
        belum: [],                // paket Final Draft: aktif, tetapi belum diumumkan
        idLain: new Set(),        // id paket terumumkan satker yang tidak ada di daftar kelola akun ini
        lainGagal: '',            // daftar publik paket satker gagal dibaca
        lain: [],                 // baris daftar paket Draft / sedang direvisi (tanpa rincian)
        idAda: new Set(),         // semua id paket yang ada saat daftar dimuat
        rupTahun: null,
        rupLoading: false,
        rupError: '',
        rupToken: 0,
        analysis: null,           // hasil analyze(rka, rup)
        focus: -1,                // indeks baris kiri yang sedang jadi filter
        recFilter: '',            // filter kartu menurut jenis usulan (mode semua paket)
        pilihan: new Map(),       // id paket -> hasil rupPilihanRevisiPaket*
    };
