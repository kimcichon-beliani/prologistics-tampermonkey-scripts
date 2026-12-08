// ==UserScript==
// @name         Total Cycle Time – Source Seller & Fulfillment Number
// @namespace    https://www.prologistics.info/
// @version      1.0.0
// @description  Dodaje kolumnę "Source Seller / FF Number" do tabeli na total_cycle_time.php – dane pobierane z każdego zamówienia (auction.php)
// @author       kimrioter
// @match        https://www.prologistics.info/total_cycle_time.php*
// @match        https://prologistics.info/total_cycle_time.php*
// @updateURL    https://raw.githubusercontent.com/kimcichon-beliani/prologistics-tampermonkey-scripts/main/total-cycle-time-source-seller.user.js
// @downloadURL  https://raw.githubusercontent.com/kimcichon-beliani/prologistics-tampermonkey-scripts/main/total-cycle-time-source-seller.user.js
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
    'use strict';

    const LOG = '[TM script by kimrioter]';
    const BRAND = '#750000';
    const CONCURRENCY = 4;                 // ile zamówień pobieramy naraz
    const CACHE_KEY = 'tm_tct_source_seller_v1';
    const CACHE_TTL = 6 * 60 * 60 * 1000;  // 6 godzin – Source Seller może się zmienić, więc nie trzymamy w nieskończoność
    const CELL_CLASS = 'tm-src-seller-cell';

    // ---------- Cache (localStorage) ----------
    function loadCache() {
        try {
            return JSON.parse(localStorage.getItem(CACHE_KEY)) || {};
        } catch (e) {
            return {};
        }
    }
    function saveCache(cache) {
        try {
            // czyszczenie przeterminowanych wpisów, żeby localStorage nie puchł
            const now = Date.now();
            for (const k of Object.keys(cache)) {
                if (now - cache[k].t > CACHE_TTL) delete cache[k];
            }
            localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
        } catch (e) {
            console.warn(LOG, 'Nie udało się zapisać cache', e);
        }
    }
    let cache = loadCache();

    // ---------- Style ----------
    const style = document.createElement('style');
    style.textContent = `
        .${CELL_CLASS} { min-width: 150px; vertical-align: top; }
        .${CELL_CLASS} .tm-ss-name { font-weight: bold; color: ${BRAND}; white-space: nowrap; }
        .${CELL_CLASS} .tm-ss-ff {
            font-family: monospace; font-size: 11px; color: #333; cursor: pointer;
            white-space: nowrap; margin-top: 2px;
        }
        .${CELL_CLASS} .tm-ss-ff:hover { text-decoration: underline; }
        .${CELL_CLASS} .tm-ss-muted { color: #999; font-style: italic; }
        .${CELL_CLASS} .tm-ss-error { color: #c00; cursor: pointer; }
        .tm-ss-refresh {
            cursor: pointer; margin-left: 6px; color: ${BRAND}; font-weight: bold;
        }
        .tm-ss-copied { background: #d4f7d4 !important; }
    `;
    document.head.appendChild(style);

    // ---------- Wyszukanie tabeli i kolumny Seller ----------
    const table = document.querySelector('table.total-cycle-time-table');
    if (!table) {
        console.log(LOG, 'Brak tabeli total-cycle-time-table – koniec.');
        return;
    }

    const headerRow = table.querySelector('tr.sticky') || table.querySelector('tr');
    const sellerLink = headerRow && headerRow.querySelector('a[href*="order=seller_name"]');
    const sellerHeader = sellerLink && sellerLink.closest('td, th');
    if (!sellerHeader) {
        console.warn(LOG, 'Nie znaleziono nagłówka kolumny Seller.');
        return;
    }

    // Nagłówek – klonujemy komórkę Seller (zachowuje sticky / frozen-top), podmieniamy treść
    const newHeader = sellerHeader.cloneNode(false);
    newHeader.classList.add('tm-ss-header');
    newHeader.title = 'Source Seller i Fulfillment Number pobrane z zamówienia (cache 6h)';
    newHeader.innerHTML = 'Source Seller /<br>FF Number';
    const refreshBtn = document.createElement('span');
    refreshBtn.className = 'tm-ss-refresh';
    refreshBtn.textContent = '↻';
    refreshBtn.title = 'Wyczyść cache i pobierz dane ponownie';
    newHeader.appendChild(refreshBtn);
    sellerHeader.after(newHeader);

    // Wiersze TOTAL mają pierwszą komórkę z colspan obejmującym kolumnę Seller – poszerzamy o 1
    table.querySelectorAll('tr').forEach(tr => {
        if (tr === headerRow || tr.classList.contains('order-row')) return;
        const first = tr.querySelector('td[colspan]');
        if (first && /TOTAL/i.test(first.textContent)) {
            first.colSpan = (parseInt(first.getAttribute('colspan'), 10) || 1) + 1;
        }
    });

    // ---------- Komórki w wierszach zamówień ----------
    const jobs = [];
    table.querySelectorAll('tr.order-row').forEach(tr => {
        const link = tr.querySelector('a[href*="auction.php?number="]');
        if (!link) return;
        const auftragTd = link.closest('td');
        // układ: Auftrag# -> WWO -> Seller; nową komórkę wstawiamy za Seller
        const sellerTd = auftragTd.nextElementSibling && auftragTd.nextElementSibling.nextElementSibling;
        if (!sellerTd) return;

        const td = document.createElement('td');
        td.className = CELL_CLASS;
        sellerTd.after(td);

        const url = new URL(link.getAttribute('href'), location.origin).href;
        const key = link.textContent.trim(); // np. 16542799/3
        jobs.push({ td, url, key });
    });

    console.log(LOG, `Znaleziono ${jobs.length} zamówień.`);

    // ---------- Render ----------
    function render(job, data) {
        const { td } = job;
        td.innerHTML = '';

        const name = document.createElement('div');
        name.className = 'tm-ss-name';
        if (data.source) {
            name.textContent = data.source;
        } else {
            name.textContent = 'brak';
            name.classList.add('tm-ss-muted');
        }
        td.appendChild(name);

        const ff = document.createElement('div');
        ff.className = 'tm-ss-ff';
        if (data.ff) {
            ff.textContent = data.ff;
            ff.title = 'Kliknij, aby skopiować';
            ff.addEventListener('click', () => copy(data.ff, ff));
        } else {
            ff.textContent = 'brak FF';
            ff.classList.add('tm-ss-muted');
            ff.style.cursor = 'default';
        }
        td.appendChild(ff);
    }

    function renderLoading(job) {
        job.td.innerHTML = '<span class="tm-ss-muted">ładowanie…</span>';
    }

    function renderError(job) {
        job.td.innerHTML = '';
        const err = document.createElement('span');
        err.className = 'tm-ss-error';
        err.textContent = 'błąd ↻';
        err.title = 'Nie udało się pobrać – kliknij, aby spróbować ponownie';
        err.addEventListener('click', () => runQueue([job]));
        job.td.appendChild(err);
    }

    function copy(text, el) {
        navigator.clipboard.writeText(text).then(() => {
            el.classList.add('tm-ss-copied');
            setTimeout(() => el.classList.remove('tm-ss-copied'), 700);
        }).catch(e => console.warn(LOG, 'Kopiowanie nie powiodło się', e));
    }

    // ---------- Pobieranie danych z auction.php ----------
    async function fetchOrder(url) {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const html = await res.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');

        // Source Seller – zaznaczona opcja w selekcie
        let source = '';
        const select = doc.querySelector('select#source_seller_id, select[name="source_seller_id"]');
        if (select) {
            const opt = select.querySelector('option[selected]');
            if (opt) {
                source = opt.textContent.trim();
            } else {
                // fallback: wartość z ukrytego inputa
                const hidden = doc.querySelector('#source_seller_id_value');
                const val = hidden && hidden.value;
                const byVal = val && select.querySelector(`option[value="${CSS.escape(val)}"]`);
                if (byVal) source = byVal.textContent.trim();
            }
        }

        // Fulfillment Number
        const ffInput = doc.querySelector('input[name="ff_number"]');
        const ff = ffInput ? (ffInput.value || '').trim() : '';

        return { source, ff };
    }

    async function runQueue(list) {
        const queue = list.slice();
        list.forEach(renderLoading);

        async function worker() {
            while (queue.length) {
                const job = queue.shift();
                try {
                    const data = await fetchOrder(job.url);
                    cache[job.key] = { ...data, t: Date.now() };
                    render(job, data);
                } catch (e) {
                    console.warn(LOG, 'Błąd pobierania', job.key, e);
                    renderError(job);
                }
            }
        }

        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, queue.length) }, worker));
        saveCache(cache);
        console.log(LOG, `Pobrano dane dla ${list.length} zamówień.`);
    }

    function start(forceRefresh) {
        const now = Date.now();
        const toFetch = [];
        jobs.forEach(job => {
            const c = cache[job.key];
            if (!forceRefresh && c && now - c.t < CACHE_TTL) {
                render(job, c);
            } else {
                toFetch.push(job);
            }
        });
        if (toFetch.length) runQueue(toFetch);
    }

    refreshBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        jobs.forEach(j => delete cache[j.key]);
        saveCache(cache);
        start(true);
    });

    start(false);
})();
