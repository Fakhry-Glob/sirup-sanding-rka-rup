
    // ═════════════════════════════════════════════════════════════════ GAYA ══
    // Disusun bersama ulasan GPT-6.3 Astra (20 Des 2026).
    const CSS = `
/* ============================================================
   SYNC RKA
   Jendela melayang di atas SiRUP
   ============================================================ */

/* ---------- Launcher ---------- */

#srx-fab {
  position: fixed;
  right: 18px;
  bottom: 18px;
  z-index: 2147482000;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 11px 17px;
  border: 0;
  border-radius: 8px;
  background: #174b83;
  color: #fff;
  cursor: pointer;
  font: 600 13px/1.3 system-ui, -apple-system, "Segoe UI", sans-serif;
  box-shadow: 0 3px 10px rgba(15, 35, 60, .22);
}

#srx-fab:hover {
  background: #103a68;
}

#srx-fab:focus-visible {
  outline: 3px solid #60a5fa;
  outline-offset: 3px;
}

#srx-fab[hidden] {
  display: none !important;
}


/* ---------- Foundation and design tokens ---------- */

#srx-ws {
  --bg: #edf1f6;
  --surface: #ffffff;
  --subtle: #f7f9fc;
  --line: #d8e0eb;
  --line-soft: #e8edf4;

  --ink: #18283d;
  --muted: #465971;
  --quiet: #586b82;

  --nav: #163c66;
  --blue: #1758a6;
  --blue-dark: #104681;
  --blue-soft: #e8f2ff;
  --blue-pale: #f1f7ff;
  --blue-line: #a7c8ef;

  --ok: #12623c;
  --ok-bg: #e7f6ed;

  --warn: #874600;
  --warn-bg: #fff4d8;
  --warn-line: #e6c272;

  --bad: #a52222;
  --bad-bg: #fdefee;
  --bad-line: #eeb8b5;

  --manual: #6040a4;
  --manual-bg: #f0ebff;

  --mono: ui-monospace, "Cascadia Mono", Consolas, monospace;

  --radius: 7px;
  --gap: 10px;
  --control-h: 32px;

  position: relative;
  width: min(1320px, calc(100vw - 48px));
  height: min(860px, calc(100vh - 48px));
  border-radius: 12px;
  box-shadow: 0 24px 64px rgba(10, 25, 45, .35), 0 2px 8px rgba(10, 25, 45, .12);
  transform: scale(.04);
  opacity: 0;
  transition: transform .3s cubic-bezier(.2, .9, .25, 1), opacity .18s ease;

  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;

  overflow: hidden;
  background: var(--bg);
  color: var(--ink);

  font: 400 13px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif;
  font-variant-numeric: tabular-nums;
  text-align: left;
  letter-spacing: normal;
  color-scheme: light;
}

#srx-scrim {
  position: fixed;
  inset: 0;
  z-index: 2147483000;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(15, 28, 46, 0);
  transition: background-color .24s ease;
}

#srx-scrim.is-open {
  background: rgba(15, 28, 46, .32);
}

#srx-scrim.is-open #srx-ws {
  transform: none;
  opacity: 1;
}

#srx-scrim.is-closing #srx-ws {
  transition: transform .22s cubic-bezier(.5, 0, .75, 0), opacity .2s ease .04s;
}

@media (prefers-reduced-motion: reduce) {
  #srx-scrim,
  #srx-ws {
    transition: none !important;
  }
}

#srx-ws .srx-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font-size: 14px;
  line-height: 1;
  cursor: pointer;
}

#srx-ws .srx-x:hover {
  background: rgba(127, 145, 170, .22);
}

#srx-ws .srx-x:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 1px;
}

#srx-ws,
#srx-ws *,
#srx-ws *::before,
#srx-ws *::after {
  box-sizing: border-box;
}

#srx-ws button,
#srx-ws input,
#srx-ws select {
  margin: 0;
  font: inherit;
  letter-spacing: normal;
  color: inherit;
}

#srx-ws button {
  text-transform: none;
}

#srx-ws table {
  margin: 0;
  color: inherit;
  border-color: var(--line);
  text-indent: 0;
}

#srx-ws code {
  padding: 0;
  background: none;
  color: inherit;
  font-family: var(--mono);
}

#srx-ws b,
#srx-ws strong {
  font-weight: 650;
}

#srx-ws :where(button, input, select, [tabindex]):focus-visible {
  outline: 3px solid #4389dd;
  outline-offset: 2px;
}

#srx-ws input[type="checkbox"] {
  flex: 0 0 auto;
  width: 15px;
  height: 15px;
  accent-color: var(--blue);
  cursor: pointer;
}

#srx-ws [hidden],
#srx-ws .hid {
  display: none !important;
}


/* ---------- Shared controls ---------- */

#srx-ws .srx-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;

  min-height: var(--control-h);
  padding: 5px 11px;
  margin: 0;

  border: 1px solid #becbdc;
  border-radius: 6px;
  background: var(--surface);
  color: #263e5d;

  font-size: 12.5px;
  font-weight: 550;
  line-height: 1.3;
  text-align: center;
  text-decoration: none;
  white-space: nowrap;

  cursor: pointer;
  user-select: none;
}

#srx-ws .srx-btn:hover:not(:disabled) {
  background: #edf4fc;
  border-color: #91add0;
  color: var(--blue-dark);
}

#srx-ws .srx-btn.primary {
  background: var(--blue);
  border-color: var(--blue);
  color: #fff;
  font-weight: 650;
}

#srx-ws .srx-btn.primary:hover:not(:disabled) {
  background: var(--blue-dark);
  border-color: var(--blue-dark);
  color: #fff;
}

#srx-ws .srx-btn.danger {
  background: #fff;
  border-color: var(--bad-line);
  color: var(--bad);
}

#srx-ws .srx-btn.danger:hover:not(:disabled) {
  background: var(--bad-bg);
  border-color: #ce7771;
  color: #851c1c;
}

#srx-ws .srx-btn.danger-solid {
  background: var(--bad);
  border-color: var(--bad);
  color: #fff;
}

#srx-ws .srx-btn.danger-solid:hover:not(:disabled) {
  background: #861d1d;
  border-color: #861d1d;
  color: #fff;
}

#srx-ws .srx-btn:disabled,
#srx-ws .srx-btn[disabled] {
  background: #eef1f5;
  border-color: #dbe2eb;
  color: #66778d;
  cursor: not-allowed;
  opacity: 1;
}

#srx-ws kbd {
  display: inline-block;
  padding: 1px 5px;
  border: 1px solid #c5d2e3;
  border-radius: 4px;
  background: #fff;
  color: #435975;
  font: 550 11px/1.35 var(--mono);
}


/* ---------- Top bar ---------- */

#srx-ws .srx-top {
  display: flex;
  align-items: center;
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 8px;

  padding: 9px 14px;
  background: var(--nav);
  color: #fff;
}

#srx-ws .srx-brand {
  flex: 0 0 auto;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 750;
  letter-spacing: -.2px;
}

#srx-ws .srx-ver {
  margin-left: 5px;
  color: #c4d6eb;
  font-size: 11px;
  font-weight: 450;
  letter-spacing: normal;
}

#srx-ws .srx-satker {
  flex: 1 1 220px;
  min-width: 110px;
  max-width: 520px;
  padding-left: 12px;

  overflow: hidden;
  border-left: 1px solid rgba(255, 255, 255, .25);

  color: #e0ecfa;
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#srx-ws .srx-spacer {
  flex: 1 1 12px;
}

#srx-ws .srx-top .srx-lbl {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 650;
  color: #e6effb;
}

#srx-ws .srx-top select {
  min-height: var(--control-h);
  min-width: 72px;
  padding: 4px 7px;
  border: 1px solid #c9d9eb;
  border-radius: 6px;
  background: #fff;
  color: var(--nav);
  font-weight: 700;
  cursor: pointer;
}

#srx-ws .srx-top select:disabled {
  background: #dce6f3;
  color: #526b87;
  cursor: not-allowed;
}

#srx-ws .srx-top .srx-btn {
  border-color: rgba(255, 255, 255, .36);
  background: rgba(255, 255, 255, .08);
  color: #fff;
}

#srx-ws .srx-top .srx-btn:hover:not(:disabled) {
  border-color: rgba(255, 255, 255, .65);
  background: rgba(255, 255, 255, .17);
  color: #fff;
}

#srx-ws .srx-top .srx-btn:disabled {
  border-color: rgba(255, 255, 255, .16);
  background: transparent;
  color: #a6bfdc;
}

#srx-ws .srx-top #srx-export:not(:disabled) {
  border-color: #fff;
  background: #fff;
  color: var(--nav);
}

#srx-ws .srx-top #srx-export:hover:not(:disabled) {
  background: #e4effd;
}

#srx-ws .srx-top #srx-close {
  margin-left: 2px;
  background: transparent;
}

#srx-ws .srx-top :focus-visible {
  outline-color: #b6dcff;
}


/* ---------- File status ---------- */

#srx-ws .srx-filestat {
  flex: 0 0 auto;
  padding: 5px 14px;
  border-bottom: 1px solid var(--line);
  background: #fff;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

#srx-ws .srx-filestat:empty {
  display: none;
}

#srx-ws .srx-filestat.ok {
  border-bottom-color: #c5e5d3;
  background: #eff9f3;
  color: var(--ok);
}

#srx-ws .srx-filestat.warn {
  border-bottom-color: #ebd5a5;
  background: #fff8e9;
  color: var(--warn);
}

#srx-ws .srx-filestat.bad {
  border-bottom-color: var(--bad-line);
  background: var(--bad-bg);
  color: var(--bad);
}

#srx-ws .srx-filestat.ok::before {
  content: "✓ ";
  font-weight: 750;
}

#srx-ws .srx-filestat.warn::before {
  content: "! ";
  font-weight: 800;
}

#srx-ws .srx-filestat.bad::before {
  content: "× ";
  font-weight: 800;
}


/* ---------- Workspace layout ---------- */

#srx-ws .srx-panes {
  display: grid;
  grid-template-columns: minmax(0, 1.48fr) minmax(480px, 1fr);
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  gap: var(--gap);
  padding: var(--gap);
}

#srx-ws .srx-pane {
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;

  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: var(--radius);
  background: var(--surface);
}

#srx-ws .srx-phead {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;

  min-width: 0;
  padding: 9px 10px;
  border-bottom: 1px solid var(--line);
  background: #fff;
}

#srx-ws .srx-phead input[type="search"] {
  flex: 1 1 190px;
  min-width: 155px;
  min-height: var(--control-h);
  padding: 5px 10px;
  border: 1px solid #bdccdf;
  border-radius: 6px;
  background: #fff;
  color: var(--ink);
}

#srx-ws .srx-phead input[type="search"]::placeholder {
  color: #65778e;
  opacity: 1;
}

#srx-ws .srx-phead input[type="search"]:focus {
  border-color: var(--blue);
}

#srx-ws .srx-phead label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
  color: var(--muted);
  font-size: 12px;
  cursor: pointer;
}

#srx-ws .srx-pbody {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-color: #aab9cb transparent;
}

#srx-ws #srx-left {
  background: #fff;
}

#srx-ws #srx-right {
  padding: 1px 0 8px;
  background: #f3f6fa;
}

#srx-ws #srx-rhead {
  display: block;
  max-height: min(40vh, 350px);
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}

#srx-ws .srx-foot {
  flex: 0 0 auto;
  padding: 0 14px 7px;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.4;
}


/* ---------- Empty upload state ---------- */

#srx-ws .srx-drop {
  max-width: 720px;
  margin: clamp(20px, 7vh, 80px) auto 20px;
  padding: 32px 24px;

  border: 2px dashed #b5c8e0;
  border-radius: 10px;
  background: #f8fbff;
  color: var(--muted);

  text-align: center;
}

#srx-ws .srx-drop.over {
  border-color: var(--blue);
  background: #e5f1ff;
}

#srx-ws .srx-drop b {
  color: var(--ink);
}

#srx-ws .srx-drop-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  margin-bottom: 10px;
  border-radius: 12px;
  background: #e2efff;
  color: var(--blue);
}

#srx-ws .srx-drop-title {
  margin: 0 0 6px;
  color: var(--ink);
  font-size: 19px;
  line-height: 1.3;
  font-weight: 700;
}

#srx-ws .srx-drop-desc {
  max-width: 470px;
  margin: 0 auto;
  font-size: 13px;
  line-height: 1.6;
}

#srx-ws .srx-drop-actions {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 18px 0 14px;
}

#srx-ws .srx-drop .srx-btn {
  min-height: 36px;
  padding: 7px 15px;
}

#srx-ws .srx-drop-note {
  max-width: 490px;
  margin: 8px auto 0;
  color: var(--quiet);
  font-size: 12px;
  line-height: 1.5;
}


/* ---------- Budget table ---------- */

#srx-ws table.srx-rka {
  width: 100%;
  min-width: 760px;
  border-spacing: 0;
  border-collapse: separate;
  table-layout: auto;
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  line-height: 1.38;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka th {
  position: sticky;
  top: 0;
  z-index: 2;

  padding: 8px 7px;
  border: 0;
  border-bottom: 1px solid #c6d3e3;
  background: #edf2f8;
  color: #344a66;

  font-size: 12px;
  line-height: 1.3;
  font-weight: 650;
  text-align: left;
  white-space: nowrap;
}

#srx-ws .srx-rka td {
  padding: 4px 7px;
  border: 0;
  border-bottom: 1px solid var(--line-soft);
  background: #fff;
  color: var(--ink);
  vertical-align: top;
}

#srx-ws .srx-rka th:first-child,
#srx-ws .srx-rka td:first-child {
  padding-left: 10px;
}

#srx-ws .srx-rka th:last-child,
#srx-ws .srx-rka td:last-child {
  padding-right: 9px;
}

#srx-ws .srx-rka th:nth-child(1) {
  width: 1%;
}

#srx-ws .srx-rka th:nth-child(2) {
  width: auto;
}

#srx-ws .srx-rka th:nth-child(3),
#srx-ws .srx-rka th:nth-child(4),
#srx-ws .srx-rka th:nth-child(5),
#srx-ws .srx-rka th:nth-child(6) {
  width: 1%;
}

#srx-ws .srx-rka td.code {
  color: var(--muted);
  white-space: nowrap;
  font: 500 11.5px/1.5 var(--mono);
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka td.ur {
  min-width: 185px;
  overflow-wrap: anywhere;
}

#srx-ws .srx-rka .srx-indent {
  display: block;
  padding-left: calc(var(--depth, 0) * 9px);
}

#srx-ws .srx-rka td.vol {
  color: var(--muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka td.num,
#srx-ws .srx-rka th.num,
#srx-ws .srx-rka td.rup {
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-rka td:nth-child(4) {
  color: var(--muted);
}

#srx-ws .srx-rka td:nth-child(5) {
  font-weight: 550;
}

#srx-ws .srx-rka th:nth-child(5),
#srx-ws .srx-rka td:nth-child(5) {
  border-left: 1px solid #e0e7f0;
}

#srx-ws .srx-rka th:nth-child(6),
#srx-ws .srx-rka td:nth-child(6) {
  border-left: 1px solid #e0e7f0;
}

#srx-ws .srx-rka th:nth-child(5),
#srx-ws .srx-rka th:nth-child(6) {
  background: #e4edf8;
  color: #1a416e;
}

#srx-ws .srx-rka td.rup {
  color: #344b67;
}

#srx-ws .srx-rka tbody tr[data-i] {
  cursor: default;
}


/* ---------- Budget hierarchy ---------- */

#srx-ws .srx-rka tr.k-program td {
  padding-top: 6px;
  padding-bottom: 6px;
  border-bottom-color: #c3d3e7;
  background: #dfe9f7;
  color: #17395e;
  font-weight: 750;
}

#srx-ws .srx-rka tr.k-kegiatan td {
  border-bottom-color: #d3deeb;
  background: #ebf1f9;
  color: #203e62;
  font-weight: 650;
}

#srx-ws .srx-rka tr.k-kro td,
#srx-ws .srx-rka tr.k-ro td {
  background: #f2f5fa;
  font-weight: 600;
}

#srx-ws .srx-rka tr.k-komponen td,
#srx-ws .srx-rka tr.k-sub td {
  background: #fafbfd;
  color: #354963;
  font-weight: 600;
}

#srx-ws .srx-rka tr.k-akun td {
  border-top: 1px solid #ccdaeb;
  border-bottom-color: #dce5f0;
  background: #f2f7fe;
  color: #1d456e;
  font-weight: 650;
}

#srx-ws .srx-rka tr.k-akun td.code {
  color: #154b84;
  font-weight: 700;
}

#srx-ws .srx-rka tr.k-judul td.ur {
  color: #465b75;
  font-style: italic;
  font-weight: 550;
}

#srx-ws .srx-rka tr.k-item td.ur {
  color: #26394f;
}

#srx-ws .srx-rka tr.blk td.ur {
  color: var(--bad);
  font-weight: 600;
}


/* ---------- Budget amounts and status ---------- */

#srx-ws .srx-rupval {
  display: grid;
  grid-template-columns: 15px minmax(0, 1fr) 26px;
  align-items: center;
  justify-items: end;
  column-gap: 4px;
}

#srx-ws .srx-rupamt {
  grid-column: 2;
  min-width: 0;
  text-align: right;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-mark {
  grid-column: 1;
  justify-self: center;
  font-size: 13px;
  font-weight: 800;
  line-height: 1;
}

#srx-ws .srx-cnt {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  grid-column: 3;

  min-width: 21px;
  height: 17px;
  padding: 0 4px;
  border-radius: 5px;

  background: #e1eaf7;
  color: #244d7d;
  font-size: 11px;
  font-weight: 650;
  line-height: 1;
  text-align: center;
}

#srx-ws .srx-pair {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-height: 18px;
  padding: 1px 6px;
  border: 1px solid #c2d9f7;
  border-radius: 5px;
  background: #ecf4ff;
  color: #1d518f;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.25;
}

#srx-ws .srx-rka tr.st-ok td.rup,
#srx-ws .srx-legend .ok {
  color: var(--ok);
}

#srx-ws .srx-rka tr.st-warn td.rup,
#srx-ws .srx-legend .warn {
  color: var(--warn);
}

#srx-ws .srx-rka tr.st-bad td.rup,
#srx-ws .srx-legend .bad {
  color: var(--bad);
}

#srx-ws .srx-rka tr.st-bad td.rup,
#srx-ws .srx-rka tr.st-warn td.rup {
  font-weight: 700;
}

#srx-ws .srx-rka tr.st-bad td.rup {
  background: #fff4f3;
}

#srx-ws .srx-rka tr.st-warn td.rup {
  background: #fff9e9;
}


/* ---------- Hover, current context, locked focus ---------- */

#srx-ws .srx-rka tbody tr[data-i]:hover td {
  background: #edf5ff;
}


#srx-ws .srx-rka tbody tr.is-ctx td {
  background: #e9f2fe;
}


#srx-ws .srx-rka tbody tr.is-focus td {
  background: #d6eaff;
  border-bottom-color: #9cbfe5;
}


#srx-ws .srx-rka tbody tr.is-focus td.ur,
#srx-ws .srx-rka tbody tr.is-focus td:nth-child(5) {
  font-weight: 700;
}

#srx-ws .srx-rka tbody tr.is-focus:hover td {
  background: #d6eaff;
}


/* ---------- Budget legend ---------- */

#srx-ws .srx-legend {
  display: flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: flex-start;
  flex-wrap: wrap;
  gap: 5px 14px;

  padding: 6px 10px;
  border-top: 1px solid var(--line);
  background: #f8fafc;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.35;
}

#srx-ws .srx-legend > span {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}

#srx-ws .srx-legend b {
  font-weight: 800;
}

#srx-ws .srx-legend .pair {
  color: var(--blue);
}


/* ---------- Right panel / all packages ---------- */

#srx-ws .srx-fh {
  width: 100%;
  min-width: 0;
}

#srx-ws .srx-fh .row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  margin: 0;
}

#srx-ws .srx-summary {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 12px;
  margin-bottom: 8px;
}

#srx-ws .srx-summary-title {
  color: var(--ink);
  font-size: 14px;
  font-weight: 700;
}

#srx-ws .srx-summary-total {
  color: #1c456f;
  font-size: 14px;
  font-weight: 700;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

#srx-ws .srx-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;

  min-height: 27px;
  padding: 3px 9px;
  border: 1px solid #c9d5e4;
  border-radius: 6px;

  background: #fff;
  color: #354a65;

  font-size: 12px;
  font-weight: 500;
  line-height: 1.3;
  white-space: nowrap;
  cursor: pointer;
}

#srx-ws .srx-chip:hover {
  background: #eff5fd;
  border-color: #9eb9db;
}

#srx-ws .srx-chip.on {
  background: #214e80;
  border-color: #214e80;
  color: #fff;
  font-weight: 650;
}

#srx-ws .srx-chip-count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-hint {
  margin-top: 8px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f0f6fd;
  color: #365677;
  font-size: 12px;
  line-height: 1.45;
}


/* ---------- Right panel / active filter ---------- */

#srx-ws .srx-focushead .srx-lockbar {
  position: sticky;
  top: -9px;
  z-index: 2;

  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  margin: -2px 0 7px;
  padding: 5px 7px;

  border: 1px solid var(--blue-line);
  border-radius: 6px;
  background: var(--blue-soft);
}

#srx-ws .srx-locklabel {
  color: var(--blue-dark);
  font-size: 12px;
  font-weight: 700;
}

#srx-ws .srx-lockbar .srx-btn {
  flex: 0 0 auto;
  min-height: 27px;
  padding: 3px 8px;
  border-color: #a9c2e3;
  color: #174a82;
  font-size: 12px;
}

#srx-ws .srx-fh .k {
  color: var(--muted);
  font: 500 11.5px/1.45 var(--mono);
  overflow-wrap: anywhere;
}

#srx-ws .srx-fh .t {
  margin: 2px 0 7px;
  color: var(--ink);
  font-size: 14px;
  line-height: 1.35;
  font-weight: 700;
  overflow-wrap: anywhere;
}

#srx-ws .srx-metrics {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0;

  margin: 7px 0;
  border: 1px solid #d5e0ed;
  border-radius: 6px;
  background: #f6f9fd;
}

#srx-ws .srx-metric {
  min-width: 0;
  padding: 7px 8px;
  text-align: right;
}

#srx-ws .srx-metric + .srx-metric {
  border-left: 1px solid #d5e0ed;
}

#srx-ws .srx-metric-label {
  display: block;
  margin-bottom: 3px;
  color: var(--muted);
  font-size: 11.5px;
  line-height: 1.3;
  font-weight: 500;
}

#srx-ws .srx-metric-value {
  display: block;
  color: var(--ink);
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
}

#srx-ws .srx-metric.is-negative {
  background: var(--bad-bg);
}

#srx-ws .srx-metric.is-negative .srx-metric-label,
#srx-ws .srx-metric.is-negative .srx-metric-value {
  color: var(--bad);
}

#srx-ws .srx-fh .n {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.45;
}

#srx-ws .srx-fh .n b {
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-fh .it {
  margin-top: 7px;
  padding: 7px 9px;

  border-radius: 6px;
  background: var(--blue-pale);
  color: #274766;

  font-size: 12px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}

#srx-ws .srx-fh .it .it-name {
  display: block;
  margin: 2px 0;
  color: var(--ink);
  font-weight: 650;
}

#srx-ws .srx-fh .it .it-amount {
  display: inline-block;
  color: #184779;
  font-weight: 700;
  white-space: nowrap;
}

#srx-ws .srx-fh .it .it-pair {
  margin-top: 4px;
  color: #284e79;
}

#srx-ws .srx-fh .nt {
  margin-top: 5px;
  color: var(--quiet);
  font-size: 11.5px;
  line-height: 1.45;
}

#srx-ws .srx-blocked {
  color: var(--bad);
  font-weight: 700;
}


/* ---------- Year verification ---------- */

#srx-ws .srx-yearwarn {
  margin: 8px 0 0;
  padding: 8px 9px;

  border: 1px solid var(--warn-line);
  border-radius: 6px;

  background: var(--warn-bg);
  color: #744000;
  font-size: 12px;
  line-height: 1.5;
}

#srx-ws .srx-yearwarn::before {
  content: "Periksa tahun anggaran. ";
  font-weight: 750;
}

#srx-ws .srx-yearwarn .srx-btn {
  min-height: 27px;
  margin: 3px 0 0 4px;
  padding: 3px 8px;
  border-color: #b98935;
  color: #704000;
  background: #fff;
  font-size: 12px;
  font-weight: 650;
}

#srx-ws .srx-yearwarn .srx-btn:hover:not(:disabled) {
  border-color: #956115;
  background: #fff9eb;
  color: #633700;
}


/* ---------- Loading, error and empty package messages ---------- */

#srx-ws .srx-status {
  padding: 13px 14px;
  color: var(--muted);
  font-size: 12.5px;
  overflow-wrap: anywhere;
}

#srx-ws .srx-status.bad {
  margin: 9px;
  border: 1px solid var(--bad-line);
  border-radius: 6px;
  background: var(--bad-bg);
  color: var(--bad);
}

#srx-ws .srx-empty {
  margin: 16px 10px;
  padding: 26px 18px;
  border: 1px dashed #c4d1e0;
  border-radius: 7px;
  background: #fff;
  color: var(--muted);
  text-align: center;
  font-size: 13px;
}


/* ---------- Package cards ---------- */

#srx-ws .srx-card {
  min-width: 0;
  margin: 8px 10px 0;
  padding: 10px 12px 8px;
  border: 1px solid #dde4ee;
  border-radius: 8px;
  background: #fff;
  color: var(--ink);
  overflow-wrap: anywhere;
}

#srx-ws .srx-card:last-child {
  margin-bottom: 10px;
}

#srx-ws .srx-card:hover {
  border-color: #c3d0e0;
}

#srx-ws .srx-card .c-row {
  display: flex;
  align-items: baseline;
  gap: 12px;
}

#srx-ws .srx-card .c-name {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  color: #162c45;
  font-size: 13.5px;
  font-weight: 650;
  line-height: 1.35;
}

#srx-ws .srx-card .c-total {
  flex: 0 0 auto;
  color: #183f6b;
  font-size: 13px;
  font-weight: 650;
  white-space: nowrap;
}

#srx-ws .srx-card .c-sub {
  align-items: center;
  gap: 6px;
  margin-top: 3px;
}

#srx-ws .srx-card .c-meta {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  color: var(--quiet);
  font-size: 12px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

#srx-ws .srx-tag {
  flex: 0 0 auto;
  padding: 0 8px;
  border-radius: 999px;
  background: #eef2f7;
  color: #40536b;
  font-size: 11px;
  font-weight: 600;
  line-height: 19px;
  white-space: nowrap;
}

#srx-ws .srx-tag.rec-BATAL { background: #fdecea; color: #a52222; }
#srx-ws .srx-tag.rec-REVISI,
#srx-ws .srx-tag.rec-PECAH { background: #fff3d6; color: #7a4300; }
#srx-ws .srx-tag.rec-CEK { background: #f0ebff; color: #59399d; }
#srx-ws .srx-tag.rec-TETAP { background: #e7f6ed; color: #135c38; }
#srx-ws .srx-tag.pair { background: #e8f2ff; color: #164f91; }
#srx-ws .srx-yearwarn.srx-belum::before { content: none; }

#srx-ws .srx-card .c-sum {
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  margin-top: 5px;
  color: #36475c;
  font-size: 12px;
  line-height: 1.4;
}

#srx-ws .srx-card .c-act {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px;
  margin-top: 6px;
}

#srx-ws .srx-act {
  min-height: 26px;
  padding: 3px 9px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--blue);
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
  cursor: pointer;
}

#srx-ws .srx-act:hover:not(:disabled),
#srx-ws .srx-act[aria-expanded="true"] {
  background: var(--blue-soft);
}

#srx-ws .srx-act.is-rec {
  background: var(--blue);
  color: #fff;
}

#srx-ws .srx-act.is-rec:hover:not(:disabled),
#srx-ws .srx-act.is-rec[aria-expanded="true"] {
  background: var(--blue-dark);
}

#srx-ws .srx-act.danger {
  color: var(--bad);
}

#srx-ws .srx-act.danger:hover:not(:disabled),
#srx-ws .srx-act.danger[aria-expanded="true"] {
  background: var(--bad-bg);
}

#srx-ws .srx-act:disabled {
  color: #9aa8b8;
  cursor: not-allowed;
}

#srx-ws .srx-act:focus-visible {
  outline: 2px solid #60a5fa;
  outline-offset: 1px;
}


/* ---------- Pop-up aksi ---------- */

#srx-ws .srx-pop {
  position: absolute;
  z-index: 20;
  display: flex;
  flex-direction: column;
  width: min(390px, calc(100% - 16px));
  max-height: min(76%, 560px);
  overflow: hidden;
  border: 1px solid #cfd9e6;
  border-radius: 10px;
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  box-shadow: 0 12px 32px rgba(16, 32, 56, .22);
  animation: srx-pop-in .14s ease-out;
}

#srx-ws .srx-pop[hidden] {
  display: none;
}

@keyframes srx-pop-in {
  from { opacity: 0; transform: translateY(-4px) scale(.98); }
  to { opacity: 1; transform: none; }
}

#srx-ws .srx-pop .pop-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 4px 12px;
}

#srx-ws .srx-pop .pop-head b {
  font-size: 13px;
}

#srx-ws .srx-pop .pop-head span {
  color: var(--quiet);
  font-size: 12px;
}

#srx-ws .srx-pop .pop-head .srx-x {
  margin-left: auto;
  color: var(--quiet);
}

#srx-ws .srx-pop .pop-head,
#srx-ws .srx-pop .pop-foot {
  flex: none;
}

#srx-ws .srx-pop .pop-body {
  flex: 1 1 auto;
  min-height: 0;
  overflow: auto;
  padding: 0 12px 8px;
}

#srx-ws .srx-pop .pop-body p {
  margin: 0 0 6px;
  line-height: 1.45;
}

#srx-ws .srx-pop .pop-diff {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-pop .pop-diff tr + tr {
  border-top: 1px solid #edf1f6;
}

#srx-ws .srx-pop .pop-diff th {
  padding: 4px 8px 4px 0;
  color: var(--muted);
  font-weight: 500;
  text-align: left;
  white-space: nowrap;
}

#srx-ws .srx-pop .pop-diff td {
  padding: 4px 0;
  text-align: right;
  white-space: nowrap;
}

#srx-ws .srx-pop .pop-diff td.arr {
  padding: 4px 6px;
  color: var(--quiet);
  text-align: center;
}

#srx-ws .srx-pop .pop-diff td.new {
  color: #103a68;
  font-weight: 650;
}

#srx-ws .srx-pop ul {
  margin: 6px 0 0;
  padding-left: 18px;
  color: #36475c;
}

#srx-ws .srx-pop li {
  margin: 2px 0;
  line-height: 1.4;
}

#srx-ws .srx-pop .pop-split {
  margin: 4px 0 0;
  padding-left: 20px;
}

#srx-ws .srx-pop .pop-split b {
  float: right;
  margin-left: 10px;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-pop .pop-block,
#srx-ws .srx-pop .pop-msg {
  margin-top: 6px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f0f6fd;
  color: #284a6e;
}

#srx-ws .srx-pop .pop-block {
  background: var(--warn-bg);
  color: #744000;
}

#srx-ws .srx-pop .pop-msg.bad {
  background: var(--bad-bg);
  color: var(--bad);
}

#srx-ws .srx-pop .pop-foot {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 12px;
  border-top: 1px solid #edf1f6;
}

#srx-ws .srx-sheet .srx-link,
#srx-ws .srx-pop .srx-link {
  margin-left: auto;
  padding: 4px 2px;
  border: 0;
  background: none;
  color: var(--blue);
  font-size: 12px;
  cursor: pointer;
}

#srx-ws .srx-sheet .srx-link:hover,
#srx-ws .srx-pop .srx-link:hover {
  text-decoration: underline;
}

#srx-ws .srx-pop .pop-note {
  padding: 0 12px 9px;
  color: var(--quiet);
  font-size: 11.5px;
}


/* ---------- Tanda pengadaan / non-pengadaan ---------- */

#srx-ws .srx-kls {
  display: inline-block;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: #eef0f3;
  color: #5b6676;
  font-size: 10.5px;
  font-weight: 600;
  line-height: 16px;
  vertical-align: 1px;
}

#srx-ws .srx-kls.cek {
  background: #f0ebff;
  color: #59399d;
}

#srx-ws .srx-rka tbody tr.np td {
  color: #7d8a9a;
}

/* ---------- Compact laptops ---------- */

@media (max-width: 1450px) {
  #srx-ws {
    --gap: 7px;
    --control-h: 30px;
  }

  #srx-ws .srx-top {
    gap: 7px;
    padding: 7px 10px;
  }

  #srx-ws .srx-brand {
    font-size: 14px;
  }

  #srx-ws .srx-satker {
    flex-basis: 165px;
    min-width: 95px;
    padding-left: 9px;
    font-size: 11.5px;
  }

  #srx-ws .srx-top .srx-btn {
    padding: 4px 8px;
    font-size: 12px;
  }

  #srx-ws .srx-panes {
    grid-template-columns: minmax(0, 1.5fr) minmax(480px, 1fr);
  }

  #srx-ws .srx-phead {
    gap: 7px 9px;
    padding: 7px 8px;
  }

  #srx-ws .srx-phead label {
    font-size: 11.5px;
  }

  #srx-ws table.srx-rka {
    min-width: 730px;
    font-size: 12px;
  }

  #srx-ws .srx-rka th {
    padding: 7px 5px;
    font-size: 11.5px;
  }

  #srx-ws .srx-rka td {
    padding: 3px 5px;
  }

  #srx-ws .srx-rka td.code {
    font-size: 11px;
  }

  #srx-ws .srx-rka td.ur {
    min-width: 165px;
  }

  #srx-ws .srx-rka .srx-indent {
    padding-left: calc(var(--depth, 0) * 7px);
  }

  #srx-ws .srx-rupval {
    grid-template-columns: 12px minmax(0, 1fr) 24px;
    column-gap: 3px;
  }

  #srx-ws .srx-card {
    margin: 7px 8px 0;
    padding: 8px 10px 7px;
  }

  #srx-ws .srx-card .c-name {
    font-size: 13px;
  }

  #srx-ws .srx-card .c-lines {
    font-size: 12px;
  }

  #srx-ws .srx-card .c-act {
    gap: 4px;
  }

  #srx-ws .srx-card .c-act .srx-btn {
    min-height: 28px;
    padding: 4px 7px;
    font-size: 11.5px;
  }

  #srx-ws .srx-chip {
    padding: 3px 7px;
    font-size: 11.5px;
  }

  #srx-ws .srx-metric {
    padding: 6px;
  }

  #srx-ws .srx-metric-value {
    font-size: 12px;
  }

  #srx-ws .srx-card .c-adj {
    padding: 9px;
  }

  #srx-ws .srx-card .c-adj td,
  #srx-ws .srx-card .c-adj th {
    padding: 5px 6px;
  }

  #srx-ws .srx-focushead .srx-lockbar {
    top: -7px;
  }

  #srx-ws .srx-drop {
    margin-right: 18px;
    margin-left: 18px;
  }
}


/* ---------- Short screens, including 1366 × 768 ---------- */

@media (max-height: 800px) {
  #srx-ws {
    --gap: 7px;
  }

  #srx-ws .srx-filestat {
    padding: 4px 10px;
    font-size: 11.5px;
  }

  #srx-ws .srx-foot {
    padding: 0 10px 5px;
    font-size: 11.5px;
  }

  #srx-ws .srx-legend {
    gap: 4px 12px;
    padding: 5px 8px;
  }

  #srx-ws #srx-rhead {
    max-height: 38vh;
  }

  #srx-ws .srx-hint {
    margin-top: 6px;
    padding: 5px 7px;
  }

  #srx-ws .srx-yearwarn {
    margin-top: 6px;
    padding: 6px 8px;
  }

  #srx-ws .srx-drop {
    margin-top: 25px;
    padding: 24px 20px;
  }
}


/* ---------- Narrow windows and browser zoom ---------- */

@media (max-width: 1150px) {
  #srx-ws .srx-panes {
    grid-template-columns: minmax(0, 1.35fr) minmax(420px, 1fr);
  }

  #srx-ws .srx-satker {
    max-width: 240px;
  }

  #srx-ws .srx-spacer {
    display: none;
  }

  #srx-ws .srx-card .c-act [data-act="PEMBATALAN"] {
    margin-left: 0;
  }

  #srx-ws .srx-metrics {
    grid-template-columns: 1fr;
  }

  #srx-ws .srx-metric {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    padding: 5px 8px;
  }

  #srx-ws .srx-metric + .srx-metric {
    border-top: 1px solid #d5e0ed;
    border-left: 0;
  }

  #srx-ws .srx-metric-label {
    margin: 0;
  }
}

@media (max-width: 850px) {
  #srx-ws .srx-panes {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) minmax(0, 1fr);
  }

  #srx-ws #srx-rhead {
    max-height: 22vh;
  }

  #srx-ws .srx-top {
    max-height: 25vh;
    overflow: auto;
  }

  #srx-ws .srx-satker {
    flex: 1 1 130px;
  }

  #srx-ws .srx-foot {
    font-size: 11px;
  }
}


/* ---------- Windows high-contrast mode ---------- */

@media (forced-colors: active) {
  #srx-ws .srx-rka tbody tr.is-focus td {
    outline: 1px solid Highlight;
  }

  #srx-ws .srx-act[aria-expanded="true"] {
    outline: 2px solid Highlight;
  }

  #srx-ws .srx-chip.on {
    outline: 2px solid Highlight;
  }

  #srx-ws .srx-badge,
  #srx-ws .srx-mark,
  #srx-ws .srx-pair {
    forced-color-adjust: auto;
  }
}


/* ---------- Tambahan lokal ---------- */
#srx-ws .srx-yearwarn.is-mismatch { border-color: var(--bad-line); border-left-color: var(--bad); background: var(--bad-bg); color: var(--bad); }
#srx-ws .srx-yearwarn.is-mismatch::before { content: "Tahun tidak sama. "; }
#srx-ws .srx-card .ln .pr .how { color: var(--quiet); }
#srx-ws .srx-rupval { grid-template-columns: 15px minmax(max-content, 1fr) 26px; }
@media (max-height: 800px) { #srx-ws .srx-focushead .nt { display: none; } }
@media (max-width: 1450px) { #srx-ws .srx-rupval { grid-template-columns: 12px minmax(max-content, 1fr) 24px; } }

/* ---------- Isian revisi 1→1 di pop-up ---------- */

#srx-ws .srx-pop.is-edit {
  width: min(470px, calc(100% - 16px));
  max-height: min(82%, 560px);
  overscroll-behavior: contain;
}

#srx-ws .srx-pop .pop-edit {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-pop .pop-edit th,
#srx-ws .srx-pop .pop-edit td {
  padding: 4px 6px 4px 0;
  border-top: 1px solid #edf1f6;
  text-align: right;
  white-space: nowrap;
}

#srx-ws .srx-pop .pop-edit thead th {
  border-top: 0;
  color: var(--quiet);
  font-size: 11.5px;
  font-weight: 500;
}

#srx-ws .srx-pop .pop-edit th:first-child {
  width: 100%;
  font-weight: 500;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;
}

#srx-ws .srx-pop .pop-edit tfoot th,
#srx-ws .srx-pop .pop-edit tfoot td {
  border-top-color: #cfd9e6;
  font-weight: 600;
}

#srx-ws .srx-pop .pop-edit tfoot b {
  padding-right: 8px;
}

#srx-ws .srx-pop .pop-edit input {
  box-sizing: border-box;
  width: 124px;
  height: 28px;
  padding: 2px 7px;
  border: 1px solid #b9c7d8;
  border-radius: 6px;
  background: #fff;
  color: var(--ink);
  font: inherit;
  font-variant-numeric: tabular-nums;
  text-align: right;
}

#srx-ws .srx-pop .pop-edit input:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 1px;
}

#srx-ws .srx-pop .pop-edit .is-changed input {
  border-color: var(--blue);
  background: #f0f6fd;
  color: #103a68;
  font-weight: 650;
}

#srx-ws .srx-pop .pop-edit .is-off th,
#srx-ws .srx-pop .pop-edit .is-off td {
  color: var(--quiet);
}

#srx-ws .srx-pop .pop-edit .is-off th,
#srx-ws .srx-pop .pop-edit .is-off td:nth-child(2) {
  text-decoration: line-through;
}

#srx-ws .srx-pop .pop-edit .pe-x {
  padding-right: 0;
}

#srx-ws .srx-pop .pop-edit .pe-mak {
  color: var(--muted);
  font-size: 11.5px;
  text-decoration: none;
}

#srx-ws .srx-pop .pop-edit .pe-mak .srx-link {
  margin-left: 0;
  text-align: left;
  padding: 0;
  font-size: 11.5px;
}

#srx-ws .srx-pop .pe-akun {
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: 12px;
}

#srx-ws .srx-pop .pe-akun .bad {
  color: var(--bad);
  font-weight: 600;
}

#srx-ws .srx-pop .pe-note {
  margin: 6px 0 0;
  color: var(--muted);
  font-size: 12px;
}

#srx-ws .srx-pop [hidden] {
  display: none;
}

/* ---------- Simpan ke SiRUP: konfirmasi di pop-up ---------- */

#srx-ws .srx-pop .pop-field {
  display: block;
  margin: 8px 0 3px;
  color: var(--muted);
  font-weight: 600;
}

#srx-ws .srx-pop .pop-field span {
  color: var(--quiet);
  font-weight: 400;
}

#srx-ws .srx-pop textarea {
  box-sizing: border-box;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid #b9c7d8;
  border-radius: 6px;
  color: var(--ink);
  font: inherit;
  resize: vertical;
}

#srx-ws .srx-pop textarea:focus-visible {
  outline: 2px solid var(--blue);
  outline-offset: 1px;
}

#srx-ws .srx-pop .pop-warn,
#srx-ws .srx-sheet .sy-warn {
  margin: 8px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: var(--warn-bg);
  color: #744000;
  line-height: 1.45;
}

#srx-ws .srx-btn.primary.danger {
  border-color: var(--bad);
  background: var(--bad);
}

#srx-ws .srx-btn.primary.danger:hover:not(:disabled) {
  background: #8a1b1b;
}

/* ---------- Pilihan PPK: listrik, telepon, air ---------- */

#srx-ws .srx-ppk {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 14px;
  padding: 5px 12px;
  border-bottom: 1px solid var(--line);
  background: var(--subtle);
  color: var(--muted);
  font-size: 12px;
}

#srx-ws .srx-ppk[hidden] { display: none; }
#srx-ws .srx-ppk .ppk-t { font-weight: 600; cursor: help; }
#srx-ws .srx-ppk label { display: inline-flex; align-items: center; gap: 5px; color: var(--ink); cursor: pointer; }
#srx-ws .srx-ppk label span { color: var(--quiet); font-variant-numeric: tabular-nums; }

/* ---------- Panel PKKR & Struktur Anggaran ---------- */

#srx-ws .srx-sheet {
  position: absolute;
  z-index: 30;
  top: 64px;
  left: 50%;
  display: flex;
  flex-direction: column;
  width: min(980px, calc(100% - 32px));
  max-height: calc(100% - 96px);
  transform: translateX(-50%);
  border: 1px solid #cfd9e6;
  border-radius: 12px;
  background: #fff;
  color: var(--ink);
  font-size: 12.5px;
  box-shadow: 0 18px 48px rgba(16, 32, 56, .28);
  animation: srx-pop-in .16s ease-out;
}

#srx-ws .srx-sheet[hidden] { display: none; }

#srx-ws .srx-sheet .sy-head {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 10px 6px 16px;
}

#srx-ws .srx-sheet .sy-head b { font-size: 14px; }
#srx-ws .srx-sheet .sy-head span { color: var(--quiet); }
#srx-ws .srx-sheet .sy-head .srx-x { margin-left: auto; color: var(--quiet); }

#srx-ws .srx-sheet .sy-tabs {
  display: flex;
  gap: 4px;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
}

#srx-ws .srx-sheet .sy-tab {
  margin-bottom: -1px;
  padding: 6px 12px;
  border: 1px solid transparent;
  border-radius: 6px 6px 0 0;
  background: none;
  color: var(--muted);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

#srx-ws .srx-sheet .sy-tab.is-on {
  border-color: var(--line);
  border-bottom-color: #fff;
  background: #fff;
  color: var(--blue-dark);
}

#srx-ws .srx-sheet .sy-body {
  overflow: auto;
  padding: 12px 16px 14px;
}

#srx-ws .srx-sheet .sy-body > p { margin: 0 0 8px; line-height: 1.5; }

#srx-ws .srx-sheet .sy-table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}

#srx-ws .srx-sheet .sy-table th,
#srx-ws .srx-sheet .sy-table td {
  padding: 5px 8px;
  border-bottom: 1px solid var(--line-soft);
  text-align: right;
  white-space: nowrap;
}

#srx-ws .srx-sheet .sy-table thead th {
  position: sticky;
  top: 0;
  background: var(--subtle);
  color: var(--muted);
  font-weight: 600;
}

#srx-ws .srx-sheet .sy-table th[scope="row"],
#srx-ws .srx-sheet .sy-table thead th:first-child { text-align: left; font-weight: 500; }
#srx-ws .srx-sheet .sy-table td.new { color: #103a68; font-weight: 650; }
#srx-ws .srx-sheet .sy-table td.chg { color: var(--warn); }
#srx-ws .srx-sheet .sy-table td.same { color: var(--quiet); }
#srx-ws .srx-sheet .sy-table td.ref { color: var(--quiet); }
#srx-ws .srx-sheet .sy-table tr.tot th,
#srx-ws .srx-sheet .sy-table tr.tot td { border-top: 2px solid var(--line); font-weight: 700; }

#srx-ws .srx-sheet .sy-steps td { text-align: left; }
#srx-ws .srx-sheet .sy-steps td.st .warn { color: #9a5b00; font-weight: 600; white-space: nowrap; }
#srx-ws .srx-sheet .sy-steps td:nth-child(1),
#srx-ws .srx-sheet .sy-steps td:nth-child(6),
#srx-ws .srx-sheet .sy-steps td:nth-child(7) { text-align: right; }
#srx-ws .srx-sheet .sy-steps td.nm { max-width: 260px; overflow: hidden; text-overflow: ellipsis; }
#srx-ws .srx-sheet .code { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; }
#srx-ws .srx-sheet .sy-steps tr.ok td.st { color: var(--ok); }
#srx-ws .srx-sheet .sy-steps tr.fail td { background: var(--bad-bg); }
#srx-ws .srx-sheet .sy-steps tr.fail td.st { color: var(--bad); font-weight: 700; }
#srx-ws .srx-sheet .sy-steps tr.run td { background: var(--blue-pale); }

#srx-ws .srx-sheet .sy-scroll {
  max-height: 340px;
  overflow: auto;
  border: 1px solid var(--line-soft);
  border-radius: 6px;
}

#srx-ws .srx-sheet .sy-status { color: var(--muted); }
#srx-ws .srx-sheet .sy-status.bad,
#srx-ws .srx-sheet .sy-msg.bad { color: var(--bad); }
#srx-ws .srx-sheet .sy-note { color: var(--quiet); }
#srx-ws .srx-sheet .sy-ok { color: var(--ok); font-weight: 600; }

#srx-ws .srx-sheet .sy-block,
#srx-ws .srx-sheet .sy-msg {
  margin: 8px 0 0;
  padding: 6px 8px;
  border-radius: 6px;
  background: #f0f6fd;
  color: #284a6e;
}

#srx-ws .srx-sheet .sy-block { background: var(--warn-bg); color: #744000; }
#srx-ws .srx-sheet .sy-msg.bad { background: var(--bad-bg); }

#srx-ws .srx-sheet .sy-info { margin-top: 10px; color: var(--muted); }
#srx-ws .srx-sheet .sy-info summary { cursor: pointer; font-weight: 600; }
#srx-ws .srx-sheet .sy-info ul { max-height: 160px; overflow: auto; margin: 6px 0 0; padding-left: 18px; }

#srx-ws .srx-sheet .nw-scroll { max-height: none; }
#srx-ws .srx-sheet .nw-table th,
#srx-ws .srx-sheet .nw-table td { text-align: left; vertical-align: top; }
#srx-ws .srx-sheet .nw-table th:nth-child(3),
#srx-ws .srx-sheet .nw-table .nw-r td:nth-child(3) { text-align: right; }
#srx-ws .srx-sheet .nw-table td.nm { white-space: normal; min-width: 220px; }
#srx-ws .srx-sheet .nw-table td.nm b { font-weight: 600; }
#srx-ws .srx-sheet .nw-table tr.is-on td { background: var(--blue-pale); border-bottom-color: transparent; }
#srx-ws .srx-sheet .nw-table tr.is-cari td:first-child { box-shadow: inset 3px 0 0 var(--blue); }
#srx-ws .srx-sheet .nw-table tr.nw-isi > td { padding: 10px 12px 12px; background: var(--blue-pale); white-space: normal; }
#srx-ws .srx-sheet .nw-ket { margin-top: 2px; color: var(--quiet); font-size: 11.5px; font-family: inherit; }
#srx-ws .srx-sheet .nw-tahan { margin-top: 2px; color: var(--warn); }

#srx-ws .srx-sheet .nw-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px 12px;
}

#srx-ws .srx-sheet .nw-grid .lebar { grid-column: 1 / -1; }
#srx-ws .srx-sheet .nw-grid .dua { grid-column: span 2; }
#srx-ws .srx-sheet .nw-f { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
#srx-ws .srx-sheet .nw-f > span { color: var(--muted); font-weight: 600; }

#srx-ws .srx-sheet .nw-grid input[type="text"],
#srx-ws .srx-sheet .nw-grid select,
#srx-ws .srx-sheet .nw-grid textarea {
  box-sizing: border-box;
  width: 100%;
  min-height: 30px;
  padding: 5px 8px;
  border: 1px solid #b9c7d8;
  border-radius: 6px;
  background: #fff;
  color: var(--ink);
  font: inherit;
}

#srx-ws .srx-sheet .nw-grid textarea { resize: vertical; }
#srx-ws .srx-sheet .nw-grid :focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
#srx-ws .srx-sheet .nw-bln { display: flex; align-items: center; gap: 5px; }
#srx-ws .srx-sheet .nw-bln select { flex: 1 1 0; min-width: 0; }
#srx-ws .srx-sheet .nw-bln i { color: var(--quiet); font-style: normal; white-space: nowrap; }
#srx-ws .srx-sheet .nw-cs { display: flex; flex-wrap: wrap; gap: 6px 18px; }
#srx-ws .srx-sheet .nw-c { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
#srx-ws .srx-sheet .nw-isi .sy-note { margin: 8px 0 0; }
#srx-ws .srx-sheet .nw-kaki { align-items: center; }
#srx-ws .srx-sheet .nw-kurang { color: var(--muted); }
#srx-ws .srx-sheet .nw-tanpainduk { flex-basis: 100%; margin: 4px 0 0; }
#srx-ws .srx-sheet .nw-kurang.bad { color: var(--bad); }
#srx-ws .srx-sheet .nw-yakin { border-collapse: collapse; }
#srx-ws .srx-sheet .nw-yakin th { padding: 3px 14px 3px 0; border: 0; background: none; color: var(--muted); font-weight: 600; white-space: nowrap; }
#srx-ws .srx-sheet .nw-yakin td { padding: 3px 0; border: 0; white-space: normal; }
#srx-ws .srx-sheet .nw-sama { margin: 10px 0 12px; border: 1px solid #cfd9e6; border-radius: 10px; background: #f7f9fc; }
#srx-ws .srx-sheet .nw-sama-k { display: flex; align-items: center; gap: 4px 12px; min-width: 0; padding-right: 14px; }
#srx-ws .srx-sheet .nw-lipat { flex: none; padding: 9px 4px 9px 14px; border: 0; background: none; color: inherit; font: inherit; font-size: 14px; font-weight: 600; cursor: pointer; }
#srx-ws .srx-sheet .nw-lipat::before { content: '▸'; display: inline-block; width: 18px; color: var(--blue); font-size: 16px; line-height: 1; }
#srx-ws .srx-sheet .nw-lipat[aria-expanded="true"]::before { content: '▾'; }
#srx-ws .srx-sheet .nw-lipat:hover { text-decoration: underline; }
#srx-ws .srx-sheet .nw-lipat:focus-visible { outline: 2px solid var(--blue); outline-offset: -2px; border-radius: 8px; }
#srx-ws .srx-sheet .nw-sama [data-nw-samastat] { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#srx-ws .srx-sheet .nw-sama.is-buka [data-nw-samastat] { white-space: normal; }
#srx-ws .srx-sheet .nw-lipat2 { flex: none; }
#srx-ws .srx-sheet .nw-ringkas { margin-left: 8px; color: var(--muted); }
#srx-ws .srx-sheet .nw-sama fieldset { min-width: 0; margin: 0; padding: 0 14px 12px; border: 0; }
#srx-ws .srx-sheet .nw-sama fieldset[hidden] { display: none; }
#srx-ws .srx-sheet .nw-sama .nw-ket { margin: 0 0 8px; }
#srx-ws .srx-sheet .nw-siap { color: #1a6b3a; font-weight: 600; }
#srx-ws .srx-sheet .nw-stat { margin-top: 3px; font-size: 12px; }
#srx-ws .srx-sheet .nw-nama { display: flex; align-items: flex-start; gap: 7px; cursor: pointer; }
#srx-ws .srx-sheet .nw-nama input { flex: none; margin: 2px 0 0; }
#srx-ws .srx-sheet .nw-nama ~ .nw-ket,
#srx-ws .srx-sheet .nw-nama ~ .nw-stat { margin-left: 20px; }
#srx-ws .srx-sheet .nw-atas { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 12px; margin: 10px 0 6px; }
#srx-ws .srx-sheet .nw-jalan { position: sticky; top: -12px; z-index: 2; display: flex; align-items: center; justify-content: space-between; gap: 12px; }
#srx-ws .srx-sheet .nw-beda { color: var(--warn); }
#srx-ws .srx-sheet .nw-pecah .nw-ket,
#srx-ws .srx-sheet .nw-pecah .nw-tahan { margin-left: 20px; }
#srx-ws .srx-sheet .nw-pecah tr.is-on td { background: var(--blue-pale); }
#srx-ws .srx-sheet .nw-massal { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin: 8px 0; }
#srx-ws .srx-sheet .nw-massal .nw-ket { margin: 0 0 0 8px; }
#srx-ws .srx-sheet .nw-massal select,
#srx-ws .srx-sheet .nw-table [data-tag] { padding: 5px 6px; border: 1px solid #b9c6d6; border-radius: 6px; background: #fff; color: inherit; font: inherit; }
#srx-ws .srx-sheet .nw-table [data-tag="jenis"] { width: 128px; }
#srx-ws .srx-sheet .nw-table [data-tag="metode"] { width: 158px; }
#srx-ws .srx-sheet .nw-massal select:focus-visible,
#srx-ws .srx-sheet .nw-table [data-tag]:focus-visible { outline: 2px solid var(--blue); outline-offset: 1px; }
#srx-ws .srx-sheet .nw-aksi { white-space: nowrap; }
#srx-ws .srx-sheet .nw-aksi .srx-act { display: block; width: 100%; margin: 0 0 4px; text-align: center; }
#srx-ws .srx-sheet .nw-khusus .nw-grid { margin-top: 8px; }
#srx-ws .srx-sheet .nw-cek li { margin-bottom: 5px; }
#srx-ws .srx-sheet .nw-cek ul { max-height: 260px; }
#srx-ws .srx-sheet .nw-judul { margin: 0 0 4px; font-size: 14px; font-weight: 600; }
#srx-ws .srx-sheet .nw-induk { margin: 8px 0 4px; }
#srx-ws .srx-sheet .nw-induk .nw-c { align-items: flex-start; }
#srx-ws .srx-sheet .nw-pecah th,
#srx-ws .srx-sheet .nw-pecah td { text-align: left; vertical-align: top; }
#srx-ws .srx-sheet .nw-pecah td:first-child { white-space: normal; min-width: 260px; }
#srx-ws .srx-sheet .nw-pecah th:last-child,
#srx-ws .srx-sheet .nw-pecah td.rp { text-align: right; }

#srx-ws .srx-sheet .sy-foot {
  display: flex;
  gap: 6px;
  margin-top: 12px;
}

/* ---------- Pemberitahuan hasil simpan ---------- */

#srx-ws .srx-toast {
  position: absolute;
  z-index: 40;
  right: 16px;
  bottom: 40px;
  max-width: min(520px, calc(100% - 32px));
  padding: 9px 12px;
  border: 1px solid #a9d8bd;
  border-radius: 8px;
  background: var(--ok-bg);
  color: var(--ok);
  font-size: 12.5px;
  line-height: 1.45;
  box-shadow: 0 8px 24px rgba(16, 32, 56, .18);
  cursor: pointer;
}

#srx-ws .srx-toast.bad { border-color: var(--bad-line); background: var(--bad-bg); color: var(--bad); }
#srx-ws .srx-toast[hidden] { display: none; }
`;
