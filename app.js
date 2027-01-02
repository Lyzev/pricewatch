(() => {
  "use strict";

  const $ = (selector, root = document) => root.querySelector(selector);
  const currency = new Intl.NumberFormat("de-AT", {
    style: "currency",
    currency: "EUR",
  });
  const dateFmt = new Intl.DateTimeFormat("de-AT", {
    timeZone: "Europe/Vienna",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dateTimeFmt = new Intl.DateTimeFormat("de-AT", {
    timeZone: "Europe/Vienna",
    dateStyle: "medium",
    timeStyle: "short",
  });
  const numberFmt = new Intl.NumberFormat("de-AT");
  const FLAG_LABELS = {
    inAngebot: "Angebot",
    hasAktionsPrice: "Aktionspreis",
    hasAppVoucher: "App-Gutschein",
    immerBillig: "Immer billig",
    mengenRabatt: "Mengenrabatt",
    prozentRabatt: "Prozentrabatt",
    isPreisGesenkt: "Preis gesenkt",
  };
  const AVAILABILITY_LABELS = {
    AVAILABLE: "Available",
    UNAVAILABLE: "Unavailable",
    NOINFO: "No info",
    UNKNOWN: "Unknown",
  };

  const state = {
    meta: null,
    products: [],
    byId: new Map(),
    query: "",
    showInactive: false,
    categories: [],
    category: "",
    selectedId: null,
    storeId: null,
    eventsByStore: new Map(),
    shardCache: new Map(),
  };

  const esc = (value) =>
    String(value ?? "").replace(/[&<>"']/g, (char) => {
      switch (char) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        default:
          return "&#39;";
      }
    });

  function fmtEuro(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    return currency.format(value).replace(/\u00a0/g, " ");
  }

  function fmtDate(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return esc(iso ?? "");
    return dateFmt.format(date);
  }

  function fmtDateTime(iso) {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return esc(iso ?? "");
    return dateTimeFmt.format(date);
  }

  function fmtSignedEuro(value) {
    const sign = value > 0 ? "+" : value < 0 ? "-" : "";
    return `${sign}${fmtEuro(Math.abs(value))}`;
  }

  async function fetchJson(url) {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Could not load ${url} (HTTP ${response.status})`);
    }
    return response.json();
  }

  function productImage(template, size) {
    if (!template) return null;
    return template
      .replaceAll("{size}", String(size))
      .replaceAll("{ext}", "jpg");
  }

  function productHash(id) {
    return `#p=${encodeURIComponent(id)}`;
  }

  function parseHash() {
    const match = /(?:^#|&)p=([^&]+)/.exec(window.location.hash);
    return match ? decodeURIComponent(match[1]) : null;
  }

  async function loadEventProducts(storeId, shard) {
    const key = `${storeId}/${shard}`;
    if (state.shardCache.has(key)) return state.shardCache.get(key);
    let products = {};
    const url = `data/events/${encodeURIComponent(storeId)}/${shard}.json`;
    const response = await fetch(url);
    if (response.ok) {
      const data = await response.json();
      products = data.products || {};
    } else if (response.status !== 404) {
      throw new Error(`Could not load ${url} (HTTP ${response.status})`);
    }
    state.shardCache.set(key, products);
    return products;
  }

  // ---------------------------------------------------------------------
  // Meta, search and product list
  // ---------------------------------------------------------------------

  function renderMeta() {
    const { meta, products } = state;
    const parts = [];
    if (meta.catalog) {
      parts.push(`Catalog checked ${fmtDate(meta.catalog.finishedAt)}`);
    }
    const multipleStores = (meta.stores || []).length > 1;
    for (const store of meta.stores || []) {
      if (!store.latestSweep) continue;
      const prefix = multipleStores ? `${esc(store.label)} checked` : "Prices checked";
      parts.push(`${prefix} ${fmtDate(store.latestSweep.finishedAt)}`);
    }
    if (parts.length === 0 && products.length > 0) {
      parts.push("No price sweep completed yet");
    }
    $("#meta").textContent = parts.join(" · ");

    const sourceNote = $("#source-note");
    if (sourceNote) {
      const name = meta.sourceName;
      const url = meta.sourceUrl;
      if (name) {
        const link =
          url && /^https?:\/\//.test(url)
            ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(name)}</a>`
            : esc(name);
        sourceNote.innerHTML = `Data from ${link}. Prices in EUR.`;
      } else {
        sourceNote.textContent = "Prices in EUR.";
      }
    }
  }

  function renderCategories() {
    const filter = $("#category-filter");
    const select = $("#category");
    if (!filter || !select) return;
    if (state.categories.length === 0) {
      filter.hidden = true;
      return;
    }
    filter.hidden = false;
    select.innerHTML =
      `<option value="">All categories</option>` +
      state.categories
        .map(
          (path, index) =>
            `<option value="${index}">${esc(path.join(" › "))}</option>`,
        )
        .join("");
    select.value = state.category;
  }

  function productCategory(product) {
    if (product.categoryIndex === null) return null;
    return state.categories[product.categoryIndex] ?? null;
  }

  function filteredProducts() {
    const query = state.query.trim().toLowerCase();
    const selected =
      state.category === "" ? null : (state.categories[Number(state.category)] ?? null);
    return state.products.filter((product) => {
      if (!state.showInactive && !product.active) return false;
      if (selected !== null) {
        const path = productCategory(product);
        if (!path || selected.length > path.length) return false;
        if (selected.some((part, index) => path[index] !== part)) return false;
      }
      if (!query) return true;
      return (
        product.id.toLowerCase().includes(query) ||
        product.label.toLowerCase().includes(query)
      );
    });
  }

  function renderResults() {
    const matches = filteredProducts();
    const limit = 120;
    const shown = matches.slice(0, limit);
    const countEl = $("#result-count");
    if (state.products.length === 0) {
      countEl.textContent = "No products published yet";
    } else {
      const suffix =
        matches.length > limit ? ` (showing first ${numberFmt.format(limit)})` : "";
      countEl.textContent = `${numberFmt.format(matches.length)} product${matches.length === 1 ? "" : "s"}${suffix}`;
    }

    $("#product-list").innerHTML = shown
      .map((product) => {
        const thumb = productImage(product.imageUrl, 50);
        return `
        <li>
          <button type="button" class="product-item${product.id === state.selectedId ? " is-selected" : ""}" data-id="${esc(product.id)}">
            <span class="product-row">
              ${thumb ? `<img class="product-thumb" src="${esc(thumb)}" alt="" width="40" height="40" loading="lazy" decoding="async" onerror="this.hidden=true">` : ""}
              <span class="product-text">
                <span class="product-label">${esc(product.label)}</span>
                <span class="product-id">ID ${esc(product.id)}${product.active ? "" : " · inactive"}</span>
              </span>
            </span>
          </button>
        </li>`;
      })
      .join("");
  }

  // ---------------------------------------------------------------------
  // Detail rendering
  // ---------------------------------------------------------------------

  function renderIntro() {
    const detail = $("#detail");
    if (state.products.length === 0) {
      detail.innerHTML = `
        <h2>No data yet</h2>
        <p>The first catalog and price sweep has not completed.</p>`;
      return;
    }
    detail.innerHTML = `
      <h2>Select a product</h2>
      <p>Search or choose a product to see its price history.</p>`;
  }

  function renderNotFound(id) {
    $("#detail").innerHTML = `
      <h2>Product not found</h2>
      <p>No product with ID <code>${esc(id)}</code> exists in the catalog.</p>`;
  }

  function productHeader(product, store) {
    const image = productImage(product.imageUrl, 500);
    const meta = [];
    if (product.brand) meta.push(`Brand: ${esc(product.brand)}`);
    meta.push(`ID <code>${esc(product.id)}</code>`);
    const category = productCategory(product);
    if (category) meta.push(`Category: ${esc(category.join(" › "))}`);
    if (!product.active) meta.push("inactive");
    if (store) meta.push(esc(store.label));
    return `
      <div class="product-head">
        ${image ? `<img class="product-image" src="${esc(image)}" alt="" width="140" height="140" decoding="async" onerror="this.hidden=true">` : ""}
        <div>
          <h2>${esc(product.label)}</h2>
          <p class="product-meta">${meta.join(" · ")}</p>
        </div>
      </div>`;
  }

  function renderDetailLoading(product) {
    const detail = $("#detail");
    detail.setAttribute("aria-busy", "true");
    const stores = state.meta.stores || [];
    const store = stores.find((item) => item.storeId === state.storeId) || stores[0];
    detail.innerHTML = `${productHeader(product, store)}
      <p class="loading">Loading price history…</p>`;
  }

  function renderError(error) {
    const detail = $("#detail");
    detail.setAttribute("aria-busy", "false");
    detail.innerHTML = `
      <h2>Could not load the data</h2>
      <p class="error-box">${esc(error && error.message ? error.message : String(error))}</p>`;
  }

  function eventFlags(event) {
    const parts = [];
    for (const flag of event.fl || []) {
      parts.push(FLAG_LABELS[flag] || flag);
    }
    if (event.pb) parts.push(event.pb);
    return parts;
  }

  function referenceParts(event) {
    const parts = [];
    if (typeof event.b === "number") parts.push(`base ${fmtEuro(event.b)}`);
    if (typeof event.st === "number") parts.push(`statt ${fmtEuro(event.st)}`);
    if (typeof event.om === "number") parts.push(`vorher ${fmtEuro(event.om)}`);
    if (Array.isArray(event.cp) && event.cp.length === 3) {
      parts.push(`${fmtEuro(event.cp[0])} / ${event.cp[1]} ${event.cp[2]}`);
    }
    return parts;
  }

  function buildChart(events) {
    const priced = events
      .map((event) => ({ event, time: Date.parse(event.t) }))
      .filter(
        (item) => typeof item.event.p === "number" && !Number.isNaN(item.time),
      );
    if (priced.length === 0) {
      return `<div class="chart-empty">No priced observations to chart.</div>`;
    }

    const W = 840;
    const H = 300;
    const padL = 64;
    const padR = 24;
    const padT = 24;
    const padB = 44;
    const minT = Math.min(...priced.map((item) => item.time));
    const maxT = Math.max(...priced.map((item) => item.time));
    const values = priced.map((item) => item.event.p);
    let minV = Math.min(...values);
    let maxV = Math.max(...values);
    if (minV === maxV) {
      minV = Math.max(0, minV * 0.9);
      maxV = maxV === 0 ? 1 : maxV * 1.1;
    }
    const padV = (maxV - minV) * 0.15;
    minV = Math.max(0, minV - padV);
    maxV += padV;

    const x = (time) =>
      maxT === minT
        ? padL + (W - padL - padR) / 2
        : padL + ((time - minT) / (maxT - minT)) * (W - padL - padR);
    const y = (value) =>
      padT + (1 - (value - minV) / (maxV - minV)) * (H - padT - padB);

    let grid = "";
    for (let step = 0; step <= 3; step += 1) {
      const value = minV + ((maxV - minV) * step) / 3;
      const gy = y(value);
      grid += `<line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" class="grid-line"/>`;
      grid += `<text x="${padL - 10}" y="${(gy + 4).toFixed(1)}" text-anchor="end" class="axis-label">${esc(fmtEuro(value))}</text>`;
    }

    let path = "";
    let started = false;
    let previous = null;
    for (const event of events) {
      const time = Date.parse(event.t);
      if (Number.isNaN(time)) continue;
      if (typeof event.p !== "number") {
        started = false;
        previous = null;
        continue;
      }
      const px = x(time);
      const py = y(event.p);
      if (!started) {
        path += `M ${px.toFixed(1)} ${py.toFixed(1)}`;
        started = true;
      } else if (previous) {
        path += ` L ${px.toFixed(1)} ${previous.py.toFixed(1)} L ${px.toFixed(1)} ${py.toFixed(1)}`;
      }
      previous = { px, py };
    }

    const dots = priced
      .map(({ event, time }) => {
        const cx = x(time);
        const cy = y(event.p);
        return `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" class="dot"><title>${esc(fmtDate(event.t))}: ${esc(fmtEuro(event.p))}</title></circle>`;
      })
      .join("");

    const tickTimes =
      maxT === minT ? [minT] : [minT, minT + (maxT - minT) / 2, maxT];
    const xLabels = tickTimes
      .map((time, index) => {
        const anchor =
          tickTimes.length === 1
            ? "middle"
            : index === 0
              ? "start"
              : index === tickTimes.length - 1
                ? "end"
                : "middle";
        return `<text x="${x(time).toFixed(1)}" y="${H - 14}" text-anchor="${anchor}" class="axis-label">${esc(fmtDate(new Date(time).toISOString()))}</text>`;
      })
      .join("");

    return `<div class="chart-wrap"><svg viewBox="0 0 ${W} ${H}" class="price-chart" role="img" aria-label="Price history chart">${grid}<path d="${path}" class="price-line"/>${dots}${xLabels}</svg></div>`;
  }

  function buildHistoryTable(events) {
    let previousPrice = null;
    const computed = events.map((event) => {
      let change = null;
      if (typeof event.p === "number") {
        if (previousPrice !== null) {
          const delta = Math.round((event.p - previousPrice) * 100) / 100;
          change = {
            delta,
            percent:
              previousPrice === 0
                ? null
                : Math.round((delta / previousPrice) * 10000) / 100,
          };
        }
        previousPrice = event.p;
      }
      return { event, change };
    });

    const rows = computed
      .slice()
      .reverse()
      .map(({ event, change }) => {
        let changeHtml = `<span class="muted">—</span>`;
        if (typeof event.p === "number") {
          if (change === null) {
            changeHtml = `<span class="muted">first price</span>`;
          } else if (change.delta === 0) {
            changeHtml = `<span class="muted">unchanged</span>`;
          } else {
            const cls = change.delta > 0 ? "up" : "down";
            const percent =
              change.percent === null
                ? ""
                : ` (${change.percent > 0 ? "+" : ""}${numberFmt.format(change.percent)}%)`;
            changeHtml = `<span class="${cls}">${esc(fmtSignedEuro(change.delta))}${esc(percent)}</span>`;
          }
        }

        const detailParts = eventFlags(event).map(esc);
        for (const ref of referenceParts(event)) detailParts.push(esc(ref));
        if (event.av) {
          const label = AVAILABILITY_LABELS[event.av.s] || event.av.s;
          const stock =
            typeof event.av.k === "number" ? `, stock ${event.av.k}` : "";
          detailParts.push(esc(`${label}${stock}`));
        }
        if (event.sc && event.sc !== "NATIONAL") detailParts.push(esc(event.sc));

        const priced = typeof event.p === "number";
        return `
          <tr>
            <td class="nowrap">
              <div>${esc(event.f || fmtDate(event.t))}</div>
              <div class="muted">${esc(fmtDateTime(event.t))}</div>
            </td>
            <td class="price-cell">${priced ? esc(fmtEuro(event.p)) : '<span class="muted">not priced</span>'}</td>
            <td class="nowrap">${changeHtml}</td>
            <td>${detailParts.join("; ") || '<span class="muted">—</span>'}</td>
          </tr>`;
      })
      .join("");

    return `
      <div class="table-wrap">
        <table>
          <thead>
            <tr><th>Date</th><th>Price</th><th>Change</th><th>Details</th></tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }

  function renderDetail() {
    const detail = $("#detail");
    detail.setAttribute("aria-busy", "false");
    const product = state.byId.get(state.selectedId);
    if (!product) return;
    const stores = state.meta.stores || [];
    const store = stores.find((item) => item.storeId === state.storeId) || stores[0];
    const events = (state.eventsByStore.get(store?.storeId)?.events || [])
      .slice()
      .sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));

    const storeTabs =
      stores.length > 1
        ? `<div class="store-tabs" id="store-tabs">${stores
            .map((item) => {
              const count = (state.eventsByStore.get(item.storeId)?.events || []).length;
              return `<button type="button" class="store-tab${item.storeId === store?.storeId ? " is-active" : ""}" data-store="${esc(item.storeId)}">${esc(item.label)} (${count})</button>`;
            })
            .join("")}</div>`
        : "";

    const header = productHeader(product, store);

    if (events.length === 0) {
      detail.innerHTML = `${header}${storeTabs}<p class="loading">No observations recorded yet.</p>`;
      attachStoreTabs();
      return;
    }

    const latest = events[events.length - 1];
    let previousPrice = null;
    if (typeof latest.p === "number") {
      for (let index = events.length - 2; index >= 0; index -= 1) {
        if (typeof events[index].p === "number") {
          previousPrice = events[index].p;
          break;
        }
      }
    }

    let changeValue = "—";
    let changeSub = "";
    let changeClass = "";
    if (typeof latest.p === "number" && previousPrice !== null) {
      const delta = Math.round((latest.p - previousPrice) * 100) / 100;
      if (delta === 0) {
        changeValue = "Unchanged";
      } else {
        const percent =
          previousPrice === 0
            ? null
            : Math.round((delta / previousPrice) * 10000) / 100;
        changeValue = fmtSignedEuro(delta);
        changeSub = `from ${fmtEuro(previousPrice)}${percent === null ? "" : ` (${percent > 0 ? "+" : ""}${numberFmt.format(percent)}%)`}`;
        changeClass = delta > 0 ? "up" : "down";
      }
    } else if (typeof latest.p === "number") {
      changeValue = "First price";
    }

    const latestPrice =
      typeof latest.p === "number"
        ? `<span class="price">${esc(fmtEuro(latest.p))}</span>`
        : "Not priced";
    const flags = eventFlags(latest);
    const availability =
      latest.av || events.some((event) => event.av)
        ? `<div><dt>Availability</dt><dd>${latest.av ? esc(AVAILABILITY_LABELS[latest.av.s] || latest.av.s) : "—"}${latest.av && typeof latest.av.k === "number" ? `<span class="sub">stock ${esc(latest.av.k)}</span>` : ""}</dd></div>`
        : "";

    detail.innerHTML = `
      ${header}
      ${storeTabs}
      <dl class="facts">
        <div>
          <dt>Current price</dt>
          <dd>${latestPrice}</dd>
        </div>
        <div>
          <dt>Last change</dt>
          <dd class="${changeClass}">${esc(changeValue)}${changeSub ? `<span class="sub">${esc(changeSub)}</span>` : ""}</dd>
        </div>
        <div>
          <dt>Last observed</dt>
          <dd>${esc(fmtDate(latest.t))}<span class="sub">${esc(fmtDateTime(latest.t))}</span></dd>
        </div>
        <div>
          <dt>Price date</dt>
          <dd>${esc(latest.f || "—")}${latest.sc ? `<span class="sub">${esc(latest.sc)}</span>` : ""}</dd>
        </div>
        ${availability}
      </dl>
      ${flags.length > 0 ? `<p class="flags">${flags.map(esc).join("; ")}</p>` : ""}
      <h3>Price history</h3>
      ${buildChart(events)}
      <h3>Observations</h3>
      ${buildHistoryTable(events)}`;

    attachStoreTabs();
  }

  function attachStoreTabs() {
    const tabs = $("#store-tabs");
    if (!tabs) return;
    tabs.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-store]");
      if (!button) return;
      state.storeId = button.dataset.store;
      renderDetail();
    });
  }

  async function selectProduct(id, updateHash = true) {
    const product = state.byId.get(id);
    if (!product) {
      state.selectedId = null;
      renderNotFound(id);
      return;
    }

    state.selectedId = id;
    if (updateHash) {
      const hash = productHash(id);
      if (window.location.hash !== hash) {
        window.history.replaceState(null, "", hash);
      }
    }
    renderResults();
    renderDetailLoading(product);

    try {
      const eventsByStore = new Map();
      await Promise.all(
        (state.meta.stores || []).map(async (store) => {
          const shardProducts = await loadEventProducts(store.storeId, product.shard);
          eventsByStore.set(store.storeId, {
            productId: product.id,
            events: shardProducts[product.id] || [],
          });
        }),
      );
      if (state.selectedId !== id) return;

      const stores = state.meta.stores || [];
      const hasEvents = (storeId) => (eventsByStore.get(storeId)?.events?.length || 0) > 0;
      let storeId = stores.some((store) => store.storeId === state.storeId)
        ? state.storeId
        : null;
      if (!storeId || !hasEvents(storeId)) {
        const firstWithEvents = stores.find((store) => hasEvents(store.storeId));
        storeId = (firstWithEvents || stores[0])?.storeId || null;
      }

      state.eventsByStore = eventsByStore;
      state.storeId = storeId;
      renderDetail();
    } catch (error) {
      if (state.selectedId === id) renderError(error);
    }
  }

  // ---------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------

  async function init() {
    $("#search").addEventListener("input", (event) => {
      state.query = event.target.value;
      renderResults();
    });
    $("#show-inactive").addEventListener("change", (event) => {
      state.showInactive = event.target.checked;
      renderResults();
    });
    $("#category").addEventListener("change", (event) => {
      state.category = event.target.value;
      renderResults();
    });
    $("#product-list").addEventListener("click", (event) => {
      const button = event.target.closest("button[data-id]");
      if (!button) return;
      selectProduct(button.dataset.id, true);
    });
    window.addEventListener("hashchange", () => {
      const id = parseHash();
      if (id && id !== state.selectedId) selectProduct(id, false);
    });

    $("#detail").innerHTML = `<p class="loading">Loading price history data…</p>`;
    try {
      const [meta, rawProducts, rawCategories] = await Promise.all([
        fetchJson("data/meta.json"),
        fetchJson("data/products.json"),
        fetchJson("data/categories.json"),
      ]);
      state.meta = meta;
      state.categories = Array.isArray(rawCategories)
        ? rawCategories.map((path) =>
            Array.isArray(path) ? path.map(String) : [],
          )
        : [];
      state.products = (rawProducts || []).map(
        ([id, label, slug, active, shard, brand, imageUrl, category]) => ({
          id: String(id),
          label: String(label),
          slug: slug || null,
          active: active === 1 || active === true,
          shard: String(shard),
          brand: brand || null,
          imageUrl: imageUrl || null,
          categoryIndex: typeof category === "number" ? category : null,
        }),
      );
      state.byId = new Map(state.products.map((product) => [product.id, product]));
      renderMeta();
      renderCategories();
      renderResults();

      const initial = parseHash();
      if (initial) {
        await selectProduct(initial, false);
      } else {
        renderIntro();
      }
    } catch (error) {
      renderError(error);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
