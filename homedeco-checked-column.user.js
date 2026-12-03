// ==UserScript==
// @name         HomeDeco – kolumna "Checked?"
// @namespace    beliani.homedeco
// @version      1.0.1
// @description  Dodaje do listy zamówień HomeDeco kolumnę z checkboxem, który zapamiętuje lokalnie datę i godzinę zaznaczenia.
// @author       kimrioter
// @updateURL    https://raw.githubusercontent.com/kimcichon-beliani/prologistics-tampermonkey-scripts/main/homedeco-checked-column.user.js
// @downloadURL  https://raw.githubusercontent.com/kimcichon-beliani/prologistics-tampermonkey-scripts/main/homedeco-checked-column.user.js
// @match        https://homedeco.nl/winkels/beliani-nederland/admin/order-overview/*
// @match        https://www.homedeco.nl/winkels/beliani-nederland/admin/order-overview/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const STORAGE_KEY = 'homedeco_checked_orders';   // { [order_id]: { ts: ISO, nr: '#2646...' } }
    const COL_CLASS   = 'hd-checked-col';

    // ---------- storage ----------
    function load() {
        try { return JSON.parse(GM_getValue(STORAGE_KEY, '{}')) || {}; }
        catch (e) { return {}; }
    }
    function save(data) {
        GM_setValue(STORAGE_KEY, JSON.stringify(data));
    }

    // ---------- helpers ----------
    function fmt(iso) {
        const d = new Date(iso);
        const p = n => String(n).padStart(2, '0');
        return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
    }

    function getOrderInfo(row) {
        // order_id z linku /checkout/admin/order/453577/
        const link = row.querySelector('a[href*="/checkout/admin/order/"]');
        if (!link) return null;
        const m = link.getAttribute('href').match(/\/order\/(\d+)\//);
        if (!m) return null;
        return { id: m[1], nr: link.textContent.trim() };
    }

    // ---------- styles ----------
    const style = document.createElement('style');
    style.textContent = `
        .${COL_CLASS} { vertical-align: middle !important; text-align: center; white-space: nowrap; min-width: 95px; }
        .${COL_CLASS} input[type=checkbox] { width: 18px; height: 18px; cursor: pointer; }
        .${COL_CLASS} .hd-ts { display: block; font-size: 0.75em; color: #2e7d32; margin-top: 3px; }
        tr.hd-row-checked > td { background-color: #e8f5e9 !important; }
    `;
    document.head.appendChild(style);

    // ---------- main ----------
    function enhance(table) {
        const data = load();

        // nagłówek
        const headRow = table.querySelector('thead tr');
        if (headRow && !headRow.querySelector('.' + COL_CLASS)) {
            const th = document.createElement('th');
            th.className = COL_CLASS;
            th.textContent = 'Checked?';
            headRow.insertBefore(th, headRow.firstElementChild);
        }

        // wiersze
        table.querySelectorAll('tbody > tr').forEach(row => {
            if (row.querySelector('.' + COL_CLASS)) return;
            const info = getOrderInfo(row);

            const td = document.createElement('td');
            td.className = COL_CLASS;
            row.insertBefore(td, row.firstElementChild);
            if (!info) return;

            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.title = 'Oznacz jako sprawdzone';
            const ts = document.createElement('span');
            ts.className = 'hd-ts';

            function render(entry) {
                cb.checked = !!entry;
                ts.textContent = entry ? fmt(entry.ts) : '';
                cb.title = entry ? `Zaznaczono: ${fmt(entry.ts)}` : 'Oznacz jako sprawdzone';
                row.classList.toggle('hd-row-checked', !!entry);
            }

            cb.addEventListener('change', () => {
                const store = load();               // świeży odczyt (inne karty)
                if (cb.checked) {
                    store[info.id] = { ts: new Date().toISOString(), nr: info.nr };
                } else {
                    delete store[info.id];
                }
                save(store);
                render(store[info.id]);
            });

            render(data[info.id]);
            td.appendChild(cb);
            td.appendChild(ts);
        });
    }

    function run() {
        document.querySelectorAll('table.admin').forEach(enhance);
    }

    run();

    // na wypadek dynamicznego przeładowania tabeli
    let timer;
    new MutationObserver(() => {
        clearTimeout(timer);
        timer = setTimeout(run, 200);
    }).observe(document.body, { childList: true, subtree: true });
})();
