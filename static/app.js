const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const bootstrapData = window.__INITIAL_DATA__ || {};
const requestCache = new Map();

let priceChart = null;
let heroSparkChart = null;
let selectedCrypto = { id: "bitcoin", name: "Bitcoin", symbol: "BTC" };
let currentDays = 7;
let searchTimeout = null;

// Full dataset for panning/zoom
let fullLabels = [];
let fullData = [];
let viewStart = 0;
let viewEnd = 0;
const MIN_VIEW_POINTS = 20;
let yPadding = 0.05; // 5% extra margin on Y axis

// Drag lines state
let dragLines = []; // [{value, el}]
let activeDrag = null;
let revealObserver = null;

async function fetchJsonCached(url, ttlMs = 15000) {
    const now = Date.now();
    const cached = requestCache.get(url);
    if (cached && cached.expiresAt > now) return cached.data;

    const res = await fetch(url);
    const data = await res.json();
    requestCache.set(url, { data, expiresAt: now + ttlMs });
    return data;
}

// ── INIT ──
document.addEventListener("DOMContentLoaded", async () => {
    setupRevealAnimations();
    setupSearch();
    setupTimeTabs();
    setupThresholds();
    setupModal();
    setupChartInteraction();
    $("#currency").addEventListener("change", loadChart);

    hydrateInitialState();

    await Promise.all([
        loadHeroPrices(),
        loadMarket(),
        loadChart(),
    ]);
});

function setupRevealAnimations() {
    const nodes = [
        ".hero-content",
        ".hero-visual",
        ".section-header",
        ".chart-panel",
        ".step-card",
        ".advantage-card",
        ".footer",
    ];

    const items = document.querySelectorAll(nodes.join(", "));
    items.forEach((el, idx) => {
        el.classList.add("reveal");
        if (idx % 3 === 1) el.classList.add("reveal-delay-1");
        if (idx % 3 === 2) el.classList.add("reveal-delay-2");
    });

    const supportsObserver = "IntersectionObserver" in window;
    if (!supportsObserver) {
        items.forEach((el) => el.classList.add("reveal-visible"));
        return;
    }

    revealObserver = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add("reveal-visible");
            revealObserver.unobserve(entry.target);
        });
    }, { threshold: 0.14 });

    items.forEach((el) => revealObserver.observe(el));
}

function hydrateInitialState() {
    selectedCrypto.symbol = $("#crypto-symbol").value || selectedCrypto.symbol || "";

    if (bootstrapData.market?.length) {
        updateHeroPrices(bootstrapData.market);
        renderMarket(bootstrapData.market);
    }

    if (bootstrapData.chart?.prices?.length) {
        renderBootstrappedChart("usd", bootstrapData.chart);
    }

    if (bootstrapData.prices?.bitcoin != null) {
        $("#chart-price").textContent = `USD ${formatNum(bootstrapData.prices.bitcoin)}`;
    }
}

async function loadHeroPrices() {
    try {
        const coins = await Promise.all([
            fetchJsonCached("/api/price?crypto_id=bitcoin&currency=usd&symbol=BTC", 5000),
            fetchJsonCached("/api/price?crypto_id=ethereum&currency=usd&symbol=ETH", 5000),
            fetchJsonCached("/api/price?crypto_id=binancecoin&currency=usd&symbol=BNB", 5000),
        ]);

        updateHeroPrices([
            { id: "bitcoin", current_price: coins[0]?.price, price_change_percentage_24h: 0 },
            { id: "ethereum", current_price: coins[1]?.price, price_change_percentage_24h: 0 },
            { id: "binancecoin", current_price: coins[2]?.price, price_change_percentage_24h: 0 },
        ]);
    } catch (e) {
        console.error("Error loading hero prices:", e);
    }
}

// ── HERO PRICES ──
function updateHeroPrices(coins) {
    const mapping = { bitcoin: "hero-btc", ethereum: "hero-eth", binancecoin: "hero-bnb" };
    for (const c of coins) {
        const elId = mapping[c.id];
        if (!elId) continue;
        const el = $(`#${elId} .stat-value`);
        if (!el) continue;
        const change = c.price_change_percentage_24h || 0;
        el.textContent = `$${formatNum(c.current_price)}`;
        el.style.color = change >= 0 ? "var(--success)" : "var(--danger)";
    }
    $("#hero-price-state").textContent = "En vivo";
}

// ── SEARCH ──
function setupSearch() {
    const input = $("#crypto-search");
    input.addEventListener("input", () => {
        clearTimeout(searchTimeout);
        const q = input.value.trim();
        if (q.length < 2) { $("#search-results").classList.add("hidden"); return; }
        searchTimeout = setTimeout(async () => {
            const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`);
            const coins = await res.json();
            renderSearch(coins);
        }, 350);
    });

    document.addEventListener("click", (e) => {
        if (!e.target.closest(".search-wrapper")) $("#search-results").classList.add("hidden");
    });
}

function renderSearch(coins) {
    const dd = $("#search-results");
    if (!coins.length) { dd.classList.add("hidden"); return; }
    dd.innerHTML = coins.map(c =>
        `<div class="search-item" data-id="${c.id}" data-name="${c.name}" data-symbol="${c.symbol}">
            <img src="${c.thumb}" alt=""><span>${c.name}</span><span class="sym">${c.symbol}</span>
        </div>`
    ).join("");
    dd.classList.remove("hidden");
    dd.querySelectorAll(".search-item").forEach(el => {
        el.addEventListener("click", () => {
            selectedCrypto = { id: el.dataset.id, name: el.dataset.name, symbol: el.dataset.symbol || "" };
            $("#crypto-id").value = el.dataset.id;
            $("#crypto-name").value = el.dataset.name;
            $("#crypto-symbol").value = el.dataset.symbol || "";
            $("#crypto-search").value = "";
            dd.classList.add("hidden");
            $("#price-above").value = "";
            $("#price-below").value = "";
            clearDragLines();
            loadChart();
        });
    });
}

// ── TIME TABS ──
function setupTimeTabs() {
    $$(".time-tab").forEach(btn => {
        btn.addEventListener("click", () => {
            $$(".time-tab").forEach(b => b.classList.remove("active"));
            btn.classList.add("active");
            currentDays = parseInt(btn.dataset.days);
            clearDragLines();
            loadChart();
        });
    });
}

// ── CHART ──
async function loadChart() {
    const currency = $("#currency").value;
    const cryptoId = selectedCrypto.id;
    const symbol = selectedCrypto.symbol || $("#crypto-symbol").value || "";
    $("#chart-crypto-name").textContent = selectedCrypto.name;
    $("#chart-price").textContent = "Cargando...";

    try {
        const [chartData, priceData] = await Promise.all([
            fetchJsonCached(`/api/market_chart?crypto_id=${cryptoId}&currency=${currency}&days=${currentDays}&symbol=${encodeURIComponent(symbol)}`, 15000),
            fetchJsonCached(`/api/price?crypto_id=${cryptoId}&currency=${currency}&symbol=${encodeURIComponent(symbol)}`, 5000),
        ]);

        if (priceData.price != null) {
            $("#chart-price").textContent = `${currency.toUpperCase()} ${formatNum(priceData.price)}`;
        } else {
            $("#chart-price").textContent = "--";
        }

        const prices = chartData.prices || [];
        fullLabels = prices.map(p => formatDateLabel(p[0], currentDays));
        fullData = prices.map(p => p[1]);
        viewStart = 0;
        viewEnd = fullData.length;
        yPadding = 0.05;

        renderChartView(currency);
        renderHeroSparkline(currency, fullData);
        $("#hero-currency").textContent = currency.toUpperCase();
        $("#hero-selected").textContent = selectedCrypto.name;
        $("#hero-price-state").textContent = "En vivo";
        $("#hero-chart-price").textContent = `${currency.toUpperCase()} ${formatNum(priceData.price)}`;
    } catch (e) {
        console.error("Error loading chart:", e);
        $("#chart-price").textContent = "Error al cargar datos";
    }
}

function renderBootstrappedChart(currency, chartData) {
    const prices = chartData.prices || [];
    if (!prices.length) return;

    fullLabels = prices.map(p => formatDateLabel(p[0], currentDays));
    fullData = prices.map(p => p[1]);
    viewStart = 0;
    viewEnd = fullData.length;
    yPadding = 0.05;

    $("#chart-crypto-name").textContent = selectedCrypto.name;
    $("#hero-selected").textContent = selectedCrypto.name;
    $("#hero-currency").textContent = currency.toUpperCase();
    renderChartView(currency);
    renderHeroSparkline(currency, fullData);
    $("#hero-chart-price").textContent = `${currency.toUpperCase()} ${formatNum(fullData[fullData.length - 1])}`;
}

function renderHeroSparkline(currency, data) {
    const canvas = $("#hero-sparkline");
    if (!canvas || !data?.length) return;

    if (heroSparkChart) heroSparkChart.destroy();

    const colorUp = "#0f8a5f";
    const colorDown = "#b54848";
    const first = data[0] || 0;
    const last = data[data.length - 1] || 0;
    const color = last >= first ? colorUp : colorDown;

    heroSparkChart = new Chart(canvas, {
        type: "line",
        data: {
            labels: data.map((_, i) => i),
            datasets: [{
                data,
                borderColor: color,
                backgroundColor: last >= first ? "rgba(15,138,95,0.14)" : "rgba(181,72,72,0.14)",
                borderWidth: 2,
                pointRadius: 0,
                tension: 0.35,
                fill: true,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    enabled: true,
                    backgroundColor: "#111827",
                    borderColor: "#d7d2c8",
                    borderWidth: 1,
                    titleColor: "#9ca3af",
                    bodyColor: "#ffffff",
                    displayColors: false,
                    callbacks: {
                        label: (item) => `${currency.toUpperCase()} ${formatNum(item.parsed.y)}`,
                    },
                },
            },
            scales: {
                x: { display: false },
                y: { display: false },
            },
            elements: {
                line: { capBezierPoints: true },
            },
        },
    });
}

function formatDateLabel(ts, days) {
    const d = new Date(ts);
    if (days <= 1) return d.toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
    if (days <= 30) return d.toLocaleDateString("es-CO", { month: "short", day: "numeric" });
    return d.toLocaleDateString("es-CO", { month: "short", year: "2-digit" });
}

function renderChartView(currency) {
    const ctx = $("#price-chart");
    if (priceChart) priceChart.destroy();

    const labels = fullLabels.slice(viewStart, viewEnd);
    const data = fullData.slice(viewStart, viewEnd);

    if (!data.length) {
        $("#chart-price").textContent = "Sin datos disponibles";
        return;
    }

    const firstPrice = data[0] || 0;
    const lastPrice = data[data.length - 1] || 0;
    const lineColor = lastPrice >= firstPrice ? "#0f8a5f" : "#b54848";
    const fillColor = lastPrice >= firstPrice ? "rgba(15,138,95,0.75)" : "rgba(181,72,72,0.75)";

    // Compute Y range with padding so drag-lines have room
    let dataMin = Math.min(...data);
    let dataMax = Math.max(...data);
    dragLines.forEach(l => {
        dataMin = Math.min(dataMin, l.value);
        dataMax = Math.max(dataMax, l.value);
    });
    const range = dataMax - dataMin || dataMax * 0.1 || 1;
    const yMin = dataMin - range * yPadding;
    const yMax = dataMax + range * yPadding;

    priceChart = new Chart(ctx, {
        type: "bar",
        data: {
            labels,
            datasets: [{
                data,
                borderColor: lineColor,
                backgroundColor: fillColor,
                borderWidth: 0,
                borderRadius: 6,
                borderSkipped: false,
                barPercentage: 1.0,
                categoryPercentage: 1.0,
                maxBarThickness: 12,
            }],
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: { duration: 0 },
            interaction: { intersect: false, mode: "index" },
            plugins: {
                legend: { display: false },
                annotation: { annotations: {} },
                tooltip: {
                    backgroundColor: "#111827",
                    borderColor: "#d7d2c8",
                    borderWidth: 1,
                    titleColor: "#9ca3af",
                    bodyColor: "#ffffff",
                    bodyFont: { weight: "600" },
                    displayColors: false,
                    callbacks: {
                        title: (items) => labels[items[0].dataIndex] || "",
                        label: (item) => `${currency.toUpperCase()} ${formatNum(item.parsed.y)}`,
                    },
                },
            },
            scales: {
                x: {
                    display: true,
                    grid: { color: "rgba(215,210,200,0.55)", drawBorder: false },
                    ticks: { color: "#5e6673", maxTicksLimit: 8, maxRotation: 0 },
                },
                y: {
                    display: true,
                    min: yMin,
                    max: yMax,
                    grid: { color: "rgba(215,210,200,0.55)", drawBorder: false },
                    ticks: { color: "#5e6673", callback: (v) => formatNum(v) },
                },
            },
        },
    });

    // Reposition existing drag lines
    repositionDragLines();
}

// ── CHART INTERACTION: drag lines + horizontal pan ──
function setupChartInteraction() {
    const overlay = $("#chart-overlay");
    let panStartX = null;
    let panViewStart = 0;

    // Scroll to zoom: up = zoom out (more time + more Y margin), down = zoom in
    overlay.addEventListener("wheel", (e) => {
        e.preventDefault();
        if (!priceChart) return;

        const zoomIn = e.deltaY < 0;
        const viewSize = viewEnd - viewStart;

        // --- Horizontal zoom ---
        const zoomFactor = 0.15;
        const delta = Math.round(viewSize * zoomFactor);

        if (zoomIn) {
            // Zoom in: shrink visible range
            if (viewSize <= MIN_VIEW_POINTS) return;
            const shrink = Math.max(1, Math.floor(delta / 2));
            viewStart = Math.min(viewStart + shrink, viewEnd - MIN_VIEW_POINTS);
            viewEnd = Math.max(viewEnd - shrink, viewStart + MIN_VIEW_POINTS);
        } else {
            // Zoom out: expand visible range
            const grow = Math.max(1, Math.floor(delta / 2));
            viewStart = Math.max(0, viewStart - grow);
            viewEnd = Math.min(fullData.length, viewEnd + grow);
        }

        // --- Y margin grows as you zoom out ---
        const ratio = (viewEnd - viewStart) / fullData.length;
        yPadding = 0.05 + ratio * 0.25; // 5%–30% depending on zoom level

        renderChartView($("#currency").value);
    }, { passive: false });

    // Double-click to add a threshold line
    overlay.addEventListener("dblclick", (e) => {
        if (!priceChart) return;
        if (dragLines.length >= 2) return;

        const price = getYValueFromEvent(e);
        if (price == null) return;

        addDragLine(price);
        syncLinesToInputs();
        hideHint();
    });

    // Horizontal pan (drag to scroll through time)
    overlay.addEventListener("mousedown", (e) => {
        if (activeDrag) return; // dragging a line, don't pan
        if (e.target.closest(".drag-line")) return;
        panStartX = e.clientX;
        panViewStart = viewStart;
        overlay.classList.add("grabbing");
    });

    document.addEventListener("mousemove", (e) => {
        // Drag line vertically
        if (activeDrag) {
            const price = getYValueFromEvent(e);
            if (price == null) return;
            activeDrag.value = price;
            positionDragLine(activeDrag);
            syncLinesToInputs();
            return;
        }
        // Pan horizontally
        if (panStartX == null) return;
        const dx = e.clientX - panStartX;
        const chartArea = priceChart.chartArea;
        if (!chartArea) return;
        const pxPerPoint = (chartArea.right - chartArea.left) / (viewEnd - viewStart);
        const pointShift = Math.round(-dx / pxPerPoint);
        const viewSize = viewEnd - viewStart;

        let newStart = panViewStart + pointShift;
        newStart = Math.max(0, Math.min(newStart, fullData.length - viewSize));
        viewStart = newStart;
        viewEnd = newStart + viewSize;

        renderChartView($("#currency").value);
    });

    document.addEventListener("mouseup", () => {
        if (activeDrag) {
            activeDrag = null;
            document.body.style.cursor = "";
        }
        if (panStartX != null) {
            panStartX = null;
            overlay.classList.remove("grabbing");
        }
    });

    // Touch support for mobile
    overlay.addEventListener("touchstart", (e) => {
        if (e.target.closest(".drag-line")) return;
        if (e.touches.length !== 1) return;
        panStartX = e.touches[0].clientX;
        panViewStart = viewStart;
    }, { passive: true });

    overlay.addEventListener("touchmove", (e) => {
        if (activeDrag) {
            const touch = e.touches[0];
            const price = getYValueFromTouchEvent(touch);
            if (price == null) return;
            activeDrag.value = price;
            positionDragLine(activeDrag);
            syncLinesToInputs();
            e.preventDefault();
            return;
        }
        if (panStartX == null) return;
        const dx = e.touches[0].clientX - panStartX;
        const chartArea = priceChart.chartArea;
        if (!chartArea) return;
        const pxPerPoint = (chartArea.right - chartArea.left) / (viewEnd - viewStart);
        const pointShift = Math.round(-dx / pxPerPoint);
        const viewSize = viewEnd - viewStart;
        let newStart = panViewStart + pointShift;
        newStart = Math.max(0, Math.min(newStart, fullData.length - viewSize));
        viewStart = newStart;
        viewEnd = newStart + viewSize;
        renderChartView($("#currency").value);
    }, { passive: false });

    overlay.addEventListener("touchend", () => {
        activeDrag = null;
        panStartX = null;
    });
}

function getYValueFromEvent(e) {
    if (!priceChart) return null;
    const canvas = $("#price-chart");
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const chartArea = priceChart.chartArea;
    if (!chartArea || y < chartArea.top || y > chartArea.bottom) return null;
    return priceChart.scales.y.getValueForPixel(y);
}

function getYValueFromTouchEvent(touch) {
    if (!priceChart) return null;
    const canvas = $("#price-chart");
    const rect = canvas.getBoundingClientRect();
    const y = touch.clientY - rect.top;
    const chartArea = priceChart.chartArea;
    if (!chartArea || y < chartArea.top || y > chartArea.bottom) return null;
    return priceChart.scales.y.getValueForPixel(y);
}

// ── DRAG LINES ──
function addDragLine(value) {
    const overlay = $("#chart-overlay");
    const el = document.createElement("div");
    el.className = "drag-line drag-line-above";
    el.innerHTML = `
        <div class="drag-handle"><svg viewBox="0 0 12 8"><path d="M1 3h10M1 5h10" stroke="#0b0e11" stroke-width="1.5"/></svg></div>
        <span class="drag-line-label"></span>
    `;
    overlay.appendChild(el);

    const lineObj = { value, el };
    dragLines.push(lineObj);
    positionDragLine(lineObj);

    // Drag start on the line
    const startDrag = (e) => {
        e.stopPropagation();
        e.preventDefault();
        activeDrag = lineObj;
        document.body.style.cursor = "ns-resize";
    };
    el.addEventListener("mousedown", startDrag);
    el.addEventListener("touchstart", (e) => {
        e.stopPropagation();
        activeDrag = lineObj;
    }, { passive: true });

    // Right-click to remove
    el.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        removeDragLine(lineObj);
        syncLinesToInputs();
    });

    updateLineStyles();
}

function removeDragLine(lineObj) {
    lineObj.el.remove();
    dragLines = dragLines.filter(l => l !== lineObj);
    updateLineStyles();
}

function clearDragLines() {
    dragLines.forEach(l => l.el.remove());
    dragLines = [];
}

function positionDragLine(lineObj) {
    if (!priceChart) return;
    const chartArea = priceChart.chartArea;
    if (!chartArea) return;
    const py = priceChart.scales.y.getPixelForValue(lineObj.value);
    const canvas = $("#price-chart");
    const overlay = $("#chart-overlay");
    const canvasRect = canvas.getBoundingClientRect();
    const overlayRect = overlay.getBoundingClientRect();
    const top = py + canvasRect.top - overlayRect.top;
    lineObj.el.style.top = `${top}px`;

    // Update label
    const label = lineObj.el.querySelector(".drag-line-label");
    const currency = $("#currency").value.toUpperCase();
    label.textContent = `${currency} ${formatNum(lineObj.value)}`;
}

function repositionDragLines() {
    dragLines.forEach(l => positionDragLine(l));
}

function updateLineStyles() {
    if (dragLines.length === 0) return;

    if (dragLines.length === 1) {
        // Single line: determine by comparing to current visible data midpoint
        const visibleData = fullData.slice(viewStart, viewEnd);
        const mid = visibleData.reduce((a, b) => a + b, 0) / visibleData.length;
        const isAbove = dragLines[0].value >= mid;
        setLineClass(dragLines[0], isAbove ? "above" : "below");
    } else {
        // Two lines: higher = above, lower = below
        const sorted = [...dragLines].sort((a, b) => b.value - a.value);
        setLineClass(sorted[0], "above");
        setLineClass(sorted[1], "below");
    }
}

function setLineClass(lineObj, type) {
    lineObj.el.classList.remove("drag-line-above", "drag-line-below");
    lineObj.el.classList.add(`drag-line-${type}`);
}

function syncLinesToInputs() {
    updateLineStyles();

    let aboveVal = null;
    let belowVal = null;

    if (dragLines.length === 1) {
        const visibleData = fullData.slice(viewStart, viewEnd);
        const mid = visibleData.reduce((a, b) => a + b, 0) / visibleData.length;
        if (dragLines[0].value >= mid) {
            aboveVal = dragLines[0].value;
        } else {
            belowVal = dragLines[0].value;
        }
    } else if (dragLines.length === 2) {
        const sorted = [...dragLines].sort((a, b) => b.value - a.value);
        aboveVal = sorted[0].value;
        belowVal = sorted[1].value;
    }

    $("#price-above").value = aboveVal != null ? aboveVal.toFixed(2) : "";
    $("#price-below").value = belowVal != null ? belowVal.toFixed(2) : "";
}

function hideHint() {
    const hint = $("#chart-hint");
    if (hint) hint.style.opacity = "0";
}

// ── THRESHOLDS ──
function setupThresholds() {
    $("#btn-set-above").addEventListener("click", () => {
        const val = parseFloat($("#price-above").value);
        if (!val || !priceChart) return;
        // Remove existing above line
        const existing = dragLines.find(l => l.el.classList.contains("drag-line-above"));
        if (existing) removeDragLine(existing);
        addDragLine(val);
        syncLinesToInputs();
    });
    $("#btn-set-below").addEventListener("click", () => {
        const val = parseFloat($("#price-below").value);
        if (!val || !priceChart) return;
        const existing = dragLines.find(l => l.el.classList.contains("drag-line-below"));
        if (existing) removeDragLine(existing);
        addDragLine(val);
        syncLinesToInputs();
    });
}

// ── MARKET CARDS ──
async function loadMarket() {
    try {
        const coins = await fetchJsonCached("/api/top_coins?currency=usd&count=10", 30000);
        updateHeroPrices(coins);
        renderMarket(coins);
    } catch (e) {
        console.error("Error loading market:", e);
        $("#market-grid").innerHTML = '<div class="loading-text">Error cargando datos del mercado</div>';
    }
}

function renderMarket(coins) {
    const grid = $("#market-grid");
    grid.innerHTML = coins.map((c, i) => `
        <div class="market-card reveal" data-id="${c.id}" data-name="${c.name}" data-symbol="${c.symbol}">
            <div class="market-card-header">
                <img src="${c.image}" alt="${c.name}">
                <span class="name">${c.name}</span>
                <span class="symbol">${c.symbol}</span>
            </div>
            <div class="market-card-chart">
                <canvas id="spark-${i}"></canvas>
            </div>
            <div class="market-card-footer">
                <span class="market-card-price">$${formatNum(c.current_price)}</span>
                <span class="market-card-change ${c.price_change_percentage_24h >= 0 ? "change-up" : "change-down"}">
                    ${c.price_change_percentage_24h >= 0 ? "+" : ""}${(c.price_change_percentage_24h || 0).toFixed(2)}%
                </span>
            </div>
        </div>
    `).join("");

    grid.querySelectorAll(".market-card").forEach((card, index) => {
        card.classList.add(`reveal-delay-${Math.min((index % 3) + 1, 3)}`);
        requestAnimationFrame(() => card.classList.add("reveal-visible"));
    });

    // Render sparklines
    coins.forEach((c, i) => {
        const canvas = $(`#spark-${i}`);
        if (!canvas || !c.sparkline.length) return;
        const color = c.price_change_percentage_24h >= 0 ? "#0f8a5f" : "#b54848";
        new Chart(canvas, {
            type: "line",
            data: {
                labels: c.sparkline.map((_, j) => j),
                datasets: [{
                    data: c.sparkline,
                    borderColor: color,
                    borderWidth: 1.2,
                    pointRadius: 0,
                    fill: false,
                    tension: 0.2,
                }],
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { enabled: false } },
                scales: { x: { display: false }, y: { display: false } },
                animation: false,
            },
        });
    });

    // Click to select
    grid.querySelectorAll(".market-card").forEach(card => {
        card.addEventListener("click", () => {
            selectedCrypto = { id: card.dataset.id, name: card.dataset.name, symbol: card.dataset.symbol || "" };
            $("#crypto-id").value = card.dataset.id;
            $("#crypto-name").value = card.dataset.name;
            $("#crypto-symbol").value = card.dataset.symbol || "";
            $("#price-above").value = "";
            $("#price-below").value = "";
            clearDragLines();
            loadChart();
            document.getElementById("chart-section").scrollIntoView({ behavior: "smooth" });
        });
    });
}

// ── MODAL ──
function setupModal() {
    const overlay = $("#modal-overlay");
    const open = () => {
        const above = $("#price-above").value;
        const below = $("#price-below").value;
        if (!above && !below) {
            alert("Ingresa al menos un tope de precio antes de activar la notificacion.");
            return;
        }
        const currency = $("#currency").value.toUpperCase();
        let summary = `Alerta para ${selectedCrypto.name}:`;
        if (above) summary += ` Tope alto ${currency} ${formatNum(parseFloat(above))}.`;
        if (below) summary += ` Tope bajo ${currency} ${formatNum(parseFloat(below))}.`;
        $("#modal-summary").textContent = summary;
        overlay.classList.remove("hidden");
    };

    $("#btn-open-modal").addEventListener("click", open);
    $("#modal-close").addEventListener("click", () => overlay.classList.add("hidden"));
    $("#modal-cancel").addEventListener("click", () => overlay.classList.add("hidden"));
    overlay.addEventListener("click", (e) => { if (e.target === overlay) overlay.classList.add("hidden"); });

    $("#modal-confirm").addEventListener("click", async () => {
        const email = $("#email").value.trim();
        if (!email) { alert("Ingresa un correo valido."); return; }

        const body = {
            crypto_id: selectedCrypto.id,
            crypto_name: selectedCrypto.name,
            currency: $("#currency").value,
            price_above: parseFloat($("#price-above").value) || null,
            price_below: parseFloat($("#price-below").value) || null,
            email,
        };

        try {
            const res = await fetch("/api/alerts", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (res.ok) {
                overlay.classList.add("hidden");
                $("#email").value = "";
                $("#price-above").value = "";
                $("#price-below").value = "";
                clearDragLines();
                renderChartView($("#currency").value);
                showToast("Alerta creada correctamente");
            } else {
                const err = await res.json();
                alert(err.error || "Error creando alerta");
            }
        } catch {
            alert("Error de conexion");
        }
    });
}

// ── TOAST ──
function showToast(msg) {
    const toast = document.createElement("div");
    toast.textContent = msg;
    Object.assign(toast.style, {
        position: "fixed",
        bottom: "32px",
        left: "50%",
        transform: "translateX(-50%)",
        background: "#111827",
        border: "1px solid #0f766e",
        color: "#ffffff",
        padding: "12px 24px",
        borderRadius: "999px",
        fontSize: "0.9rem",
        fontWeight: "600",
        zIndex: "600",
    });
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3000);
}

// ── UTILS ──
function formatNum(n) {
    if (n == null) return "--";
    if (n >= 1) return n.toLocaleString("es-CO", { maximumFractionDigits: 2 });
    return n.toLocaleString("es-CO", { maximumFractionDigits: 8 });
}
