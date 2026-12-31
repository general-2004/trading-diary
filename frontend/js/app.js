// === ЕДИНЫЙ БЛОК PRO-ЗАМКОВ И ОВЕРЛЕЯ ===
const localApiFallback = ['localhost', '127.0.0.1'].includes(window.location.hostname) || window.location.protocol === 'file:'
    ? 'http://127.0.0.1:8000'
    : '';
const API_BASE_URL = String(window.TRADING_DIARY_API_URL || localApiFallback).replace(/\/$/, '');
const USE_MOCK_SYNC = false;
const DEMO_DASHBOARD_MODE = new URLSearchParams(window.location.search).get('demo') === '1'
    && /(?:^|\/)index\.html$/i.test(window.location.pathname);
const EMPTY_DEMO_SESSION_KEY = 'tradelog_empty_demo_session_v1';
const EMPTY_DEMO_REQUESTED = new URLSearchParams(window.location.search).get('demo') === 'empty';
if (EMPTY_DEMO_REQUESTED) {
    try { sessionStorage.setItem(EMPTY_DEMO_SESSION_KEY, 'true'); } catch {}
}
let EMPTY_DEMO_MODE = EMPTY_DEMO_REQUESTED;
try { EMPTY_DEMO_MODE ||= sessionStorage.getItem(EMPTY_DEMO_SESSION_KEY) === 'true'; } catch {}

if (EMPTY_DEMO_MODE) {
    const appFetch = window.fetch.bind(window);
    window.fetch = async (input, init = {}) => {
        const requestUrl = new URL(typeof input === 'string' ? input : input?.url || '', window.location.href);
        const method = String(init.method || input?.method || 'GET').toUpperCase();
        const path = requestUrl.pathname.replace(/\/$/, '');
        if (method === 'GET') {
            let emptyPayload = null;
            if (path.endsWith('/api/trades')) emptyPayload = [];
            else if (path.endsWith('/api/stats')) emptyPayload = { total_pnl: 0, win_rate: 0, profit_factor: 0, total_trades: 0, pnl_change_pct: 0, pf_change_pct: 0, trades_change_pct: 0 };
            else if (path.endsWith('/api/pnl-chart')) emptyPayload = { labels: [], values: [] };
            else if (path.endsWith('/api/chart-data')) emptyPayload = { total_trades: 0, win_rate: 0, total_pnl: 0, labels: [], values: [] };
            else if (path.endsWith('/api/exchanges/balance-history')) emptyPayload = [];
            if (emptyPayload !== null) {
                return new Response(JSON.stringify(emptyPayload), {
                    status: 200,
                    headers: { 'Content-Type': 'application/json' }
                });
            }
        }

        const response = await appFetch(input, init);
        if (method === 'POST' && path.endsWith('/api/trades/import') && response.ok) {
            EMPTY_DEMO_MODE = false;
            try { sessionStorage.removeItem(EMPTY_DEMO_SESSION_KEY); } catch {}
            window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
        }
        return response;
    };

    const banner = document.createElement('div');
    banner.setAttribute('role', 'status');
    banner.style.cssText = 'position:fixed;z-index:10000;top:12px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:14px;max-width:calc(100vw - 24px);padding:10px 14px;border:1px solid #2a5144;border-radius:12px;background:#111a19;color:#dce7e4;font:13px/1.4 system-ui,sans-serif;box-shadow:0 8px 24px #0008';
    banner.innerHTML = '<span>Empty demo mode · trades are hidden in this tab</span><button type="button" style="border:0;border-radius:8px;padding:7px 10px;background:#55dda4;color:#07130e;font:600 12px system-ui,sans-serif;cursor:pointer">Exit demo</button>';
    banner.querySelector('button').addEventListener('click', () => {
        try { sessionStorage.removeItem(EMPTY_DEMO_SESSION_KEY); } catch {}
        window.location.assign(`${window.location.pathname}${window.location.hash}`);
    });
    document.body.appendChild(banner);
}
const DEMO_DASHBOARD_TRADES = [
    { id: 'demo-btc-1', external_id: 'demo-btc-1', pair: 'BTCUSDT', direction: 'LONG', entry_price: 64200, exit_price: 65150, pnl: 47.5, strategy: 'FVG', exchange: 'demo', date: new Date(Date.now() - 2 * 86400000).toISOString() },
    { id: 'demo-eth-1', external_id: 'demo-eth-1', pair: 'ETHUSDT', direction: 'SHORT', entry_price: 3380, exit_price: 3315, pnl: 32.5, strategy: 'Liquidity Sweep', exchange: 'demo', date: new Date(Date.now() - 4 * 86400000).toISOString() },
    { id: 'demo-sol-1', external_id: 'demo-sol-1', pair: 'SOLUSDT', direction: 'LONG', entry_price: 148, exit_price: 145, pnl: -18, strategy: 'SMC', exchange: 'demo', date: new Date(Date.now() - 6 * 86400000).toISOString() },
    { id: 'demo-xrp-1', external_id: 'demo-xrp-1', pair: 'XRPUSDT', direction: 'SHORT', entry_price: 0.62, exit_price: 0.59, pnl: 24, strategy: 'Breakout', exchange: 'demo', date: new Date(Date.now() - 8 * 86400000).toISOString() },
    { id: 'demo-bnb-1', external_id: 'demo-bnb-1', pair: 'BNBUSDT', direction: 'LONG', entry_price: 585, exit_price: 578, pnl: -14, strategy: 'Support & Resistance', exchange: 'demo', date: new Date(Date.now() - 10 * 86400000).toISOString() }
];
if (DEMO_DASHBOARD_MODE) {
    window.apiExchangeTrades = DEMO_DASHBOARD_TRADES;
    window.activeTradeSource = 'api';
    window.hasActiveApiTrades = true;
}

function migrateLegacyBybitTradeDirections(trades) {
    return trades.map((trade) => {
        const id = String(trade.external_id || '');
        if (String(trade.exchange || '').toLowerCase() !== 'bybit' || !/^bybit_(?!linear_|inverse_|legacy_)/.test(id)) {
            return trade;
        }
        return {
            ...trade,
            external_id: id.replace(/^bybit_/, 'bybit_legacy_'),
            direction: String(trade.direction || '').toUpperCase() === 'LONG' ? 'SHORT' : 'LONG'
        };
    });
}

const CURRENT_POSITIONS_STORAGE_KEY = 'tradelog_current_positions_v1';
const ACTIVE_TRADE_SOURCE_STORAGE_KEY = 'tradelog_active_trade_source_v1';
function saveActiveTradeSource(source) {
    const active = source === 'api' ? 'api' : 'csv';
    try { localStorage.setItem(ACTIVE_TRADE_SOURCE_STORAGE_KEY, active); } catch {}
    window.activeTradeSource = active;
    window.hasActiveApiTrades = active === 'api';
    return active;
}
let currentPositionsSnapshot = null;
let currentPositionPrices = {};
let currentPositionPriceUpdatedAt = null;
let currentPositionPriceRequestActive = false;
let currentPositionsSnapshotRequestActive = false;

function escapePositionText(value) {
    return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
}

function formatPositionPrice(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0
        ? number.toLocaleString('en-US', { maximumFractionDigits: 8 })
        : '—';
}

function renderCurrentTrades(snapshot) {
    const root = document.getElementById('current-trades-content');
    const countEl = document.getElementById('current-trades-count');
    const statusEl = document.getElementById('current-trades-status');
    if (!root) return;
    currentPositionsSnapshot = snapshot || null;
    const positions = Array.isArray(snapshot?.positions) ? snapshot.positions : [];
    const updatedAt = snapshot?.updatedAt ? new Date(snapshot.updatedAt) : null;
    const liveAt = currentPositionPriceUpdatedAt ? new Date(currentPositionPriceUpdatedAt) : null;
    const russian = getUserPrefs().language === 'ru';
    const timeLabel = liveAt && !Number.isNaN(liveAt.getTime())
        ? `${russian ? ' · онлайн ' : ' · live '}${liveAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : updatedAt && !Number.isNaN(updatedAt.getTime())
            ? `${russian ? ' · синхр. ' : ' · synced '}${updatedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : '';
    if (countEl) {
        const mod100 = positions.length % 100;
        const mod10 = positions.length % 10;
        const russianPositionWord = mod100 >= 11 && mod100 <= 14 ? 'открытых позиций' : mod10 === 1 ? 'открытая позиция' : mod10 >= 2 && mod10 <= 4 ? 'открытые позиции' : 'открытых позиций';
        const countLabel = russian
            ? `${positions.length} ${russianPositionWord}`
            : `${positions.length} open ${positions.length === 1 ? 'position' : 'positions'}`;
        countEl.textContent = `${countLabel}${timeLabel}`;
    }
    if (statusEl) {
        statusEl.hidden = !snapshot?.refreshError;
        statusEl.textContent = snapshot?.refreshError || '';
    }
    if (!positions.length) {
        const message = snapshot
            ? (russian ? 'Последняя синхронизация не обнаружила открытых позиций.' : 'The last exchange sync found no open positions.')
            : (russian ? 'Позиции ещё не загружены. Подключите Binance или Bybit и запустите синхронизацию.' : 'No position snapshot yet. Connect Binance or Bybit and run Sync again to load open positions.');
        root.innerHTML = `<div class="current-trades-empty"><i class="fi fi-rr-chart-line-up" aria-hidden="true"></i><span>${message}</span>${snapshot ? '' : `<a href="log-new-trade.html">${russian ? 'Подключить биржу' : 'Connect exchange'}</a>`}</div>`;
        return;
    }

    root.innerHTML = positions.map((position) => {
        const pair = escapePositionText(position.pair || 'Unknown pair');
        const symbol = String(position.pair || '').toUpperCase();
        const direction = String(position.direction || '').toUpperCase() === 'SHORT' ? 'SHORT' : 'LONG';
        const isLong = direction === 'LONG';
        const liveMark = Number(currentPositionPrices[symbol]);
        const mark = Number.isFinite(liveMark) && liveMark > 0 ? liveMark : Number(position.mark_price);
        const entry = Number(position.entry_price);
        const positionSize = Number(position.size);
        const hasLiveInputs = Number.isFinite(mark) && mark > 0 && Number.isFinite(entry) && entry > 0 && Number.isFinite(positionSize) && positionSize > 0;
        const pnl = hasLiveInputs
            ? (isLong ? 1 : -1) * (mark - entry) * positionSize
            : Number(position.unrealized_pnl) || 0;
        const markColor = Number.isFinite(mark) && Number.isFinite(entry) ? ((isLong ? mark >= entry : mark <= entry) ? 'positive' : 'negative') : 'neutral';
        const levels = [
            ['stop', russian ? 'Стоп-лосс' : 'Stop loss', Number(position.stop_loss)],
            ['entry', russian ? 'Вход' : 'Entry', entry],
            ['mark', russian ? 'Цена маркировки' : 'Mark price', mark],
            ['target', russian ? 'Тейк-профит' : 'Take profit', Number(position.take_profit)]
        ];
        const valid = levels.map(([, , value]) => value).filter((value) => Number.isFinite(value) && value > 0);
        const low = valid.length ? Math.min(...valid) : 0;
        const high = valid.length ? Math.max(...valid) : 0;
        const pad = high > low ? (high - low) * .1 : high * .01;
        const rangeLow = Math.max(0, low - pad);
        const rangeHigh = high + pad || 1;
        const markers = levels.filter(([, , value]) => Number.isFinite(value) && value > 0).map(([type, label, value]) => {
            const left = Math.min(100, Math.max(0, (value - rangeLow) / (rangeHigh - rangeLow) * 100));
            return `<span class="position-marker ${type}" style="left:${left}%" title="${label}: ${formatPositionPrice(value)}" aria-label="${label}: ${formatPositionPrice(value)}"></span>`;
        }).join('');
        const levelLabels = levels.map(([type, label, value]) => `<div class="position-level ${type}"><span>${label}</span><strong>${formatPositionPrice(value)}</strong></div>`).join('');
        const size = formatPositionPrice(position.size);
        const leverage = Number(position.leverage) > 0 ? ` · ${escapePositionText(position.leverage)}×` : '';
        return `<article class="current-position-row">
            <div class="current-position-heading">
                <div class="current-position-asset"><strong>${pair}</strong><span class="position-side ${isLong ? 'long' : 'short'}">${direction}</span><span class="position-size">${size}${leverage}</span></div>
                <div class="position-upl ${pnl < 0 ? 'negative' : 'positive'}"><span>Unrealized PnL</span><strong>${pnl >= 0 ? '+' : '−'}${formatMoneyByCurrency(Math.abs(pnl), getUserPrefs().currency)}</strong></div>
            </div>
            <div class="position-price-track ${markColor}"><span class="position-track-line"></span>${markers}</div>
            <div class="position-levels">${levelLabels}</div>
        </article>`;
    }).join('');
}

window.setCurrentPositions = (positions, exchange) => {
    if (String(currentPositionsSnapshot?.exchange || '').toLowerCase() !== String(exchange || '').toLowerCase()) {
        currentPositionPrices = {};
        currentPositionPriceUpdatedAt = null;
    }
    const snapshot = { exchange: String(exchange || ''), updatedAt: new Date().toISOString(), refreshError: '', positions: Array.isArray(positions) ? positions : [] };
    try { localStorage.setItem(CURRENT_POSITIONS_STORAGE_KEY, JSON.stringify(snapshot)); } catch {}
    renderCurrentTrades(snapshot);
    refreshCurrentPositionPrices();
};

window.setCurrentPositionsError = (error, exchange) => {
    let previous = null;
    try { previous = JSON.parse(localStorage.getItem(CURRENT_POSITIONS_STORAGE_KEY) || 'null'); } catch {}
    const detail = String(error || 'Unknown error');
    const message = /404|not found/i.test(detail)
        ? 'Open-position endpoint is missing from the running backend. Restart the backend, then sync again.'
        : `Open positions were not refreshed: ${detail}`;
    const snapshot = { ...(previous || {}), exchange: String(exchange || previous?.exchange || ''), refreshError: message };
    try { localStorage.setItem(CURRENT_POSITIONS_STORAGE_KEY, JSON.stringify(snapshot)); } catch {}
    renderCurrentTrades(snapshot);
};

window.addEventListener('load', () => {
    let snapshot = null;
    if (EMPTY_DEMO_MODE) {
        snapshot = { positions: [], updatedAt: new Date().toISOString() };
    } else {
        try { snapshot = JSON.parse(localStorage.getItem(CURRENT_POSITIONS_STORAGE_KEY) || 'null'); } catch {}
    }
    renderCurrentTrades(snapshot);
    if (!EMPTY_DEMO_MODE) {
        refreshCurrentPositionPrices();
        refreshCurrentPositionsSnapshot();
    }
    if (!EMPTY_DEMO_MODE && document.getElementById('current-trades-content')) {
        window.setInterval(refreshCurrentPositionPrices, 5000);
        window.setInterval(refreshCurrentPositionsSnapshot, 20000);
    }
    if (document.getElementById('balanceChart')) {
        window.setInterval(() => {
            if (document.querySelector('[data-chart-mode="balance"].is-active')) loadBalanceChart();
        }, 5 * 60 * 1000);
    }
});

async function refreshCurrentPositionsSnapshot() {
    const root = document.getElementById('current-trades-content');
    const exchange = String(currentPositionsSnapshot?.exchange || '').toLowerCase();
    if (!root || currentPositionsSnapshotRequestActive || !['binance', 'bybit'].includes(exchange)) return;
    currentPositionsSnapshotRequestActive = true;
    try {
        const response = await fetch(`${API_BASE_URL}/api/exchanges/current-positions?exchange=${encodeURIComponent(exchange)}`);
        if (!response.ok) return;
        const positions = await response.json();
        if (!Array.isArray(positions)) return;
        window.setCurrentPositions(positions, exchange);
    } catch (error) {
        console.debug('Current position snapshot is temporarily unavailable:', error.message);
    } finally {
        currentPositionsSnapshotRequestActive = false;
    }
}

async function refreshCurrentPositionPrices() {
    const snapshot = currentPositionsSnapshot;
    const positions = Array.isArray(snapshot?.positions) ? snapshot.positions : [];
    const exchange = String(snapshot?.exchange || '').toLowerCase();
    if (currentPositionPriceRequestActive || !positions.length || !['binance', 'bybit'].includes(exchange)) return;
    const symbols = [...new Set(positions.map(position => String(position.pair || '').toUpperCase()).filter(Boolean))];
    if (!symbols.length) return;

    currentPositionPriceRequestActive = true;
    try {
        const query = new URLSearchParams({ exchange, symbols: symbols.join(',') });
        const response = await fetch(`${API_BASE_URL}/api/market/prices?${query.toString()}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data?.detail || `HTTP ${response.status}`);
        const nextPrices = data?.prices && typeof data.prices === 'object' ? data.prices : {};
        if (Object.keys(nextPrices).length) {
            currentPositionPrices = { ...currentPositionPrices, ...nextPrices };
            currentPositionPriceUpdatedAt = data.updated_at || new Date().toISOString();
            renderCurrentTrades(currentPositionsSnapshot);
        }
    } catch (error) {
        console.debug('Live position prices are temporarily unavailable:', error.message);
    } finally {
        currentPositionPriceRequestActive = false;
    }
}

(() => {
    const STORAGE_KEY = 'tradelog_api_exchange_trades_v1';
    const STRATEGY_RESET_KEY = 'tradelog_strategy_reset_2026_12_02_v1';
    let saved = [];
    try {
        if (localStorage.getItem(STRATEGY_RESET_KEY) !== 'true') {
            const existing = JSON.parse(localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY) || '[]');
            if (Array.isArray(existing)) {
                const resetTrades = existing.map(({ strategy, strategy_id, ...trade }) => trade);
                localStorage.setItem(STORAGE_KEY, JSON.stringify(resetTrades));
                saved = resetTrades;
            }
            localStorage.removeItem('tradelog_strategy_library_v1');
            localStorage.removeItem('tradelog_active_strategy_v1');
            localStorage.setItem(STRATEGY_RESET_KEY, 'true');
        }
        const raw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed) && parsed.length > 0) saved = dedupeApiTrades(migrateLegacyBybitTradeDirections(parsed));
        if (saved.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {}

    window.apiExchangeTrades = saved;
    let activeSource = '';
    try { activeSource = localStorage.getItem(ACTIVE_TRADE_SOURCE_STORAGE_KEY) || ''; } catch {}
    if (!['api', 'csv'].includes(activeSource)) activeSource = saved.length ? 'api' : 'csv';
    saveActiveTradeSource(activeSource);
})();

// Keep the signed-in account's browser cache intact while the temporary empty
// demo view is active. The server data is untouched until a CSV import succeeds.
if (EMPTY_DEMO_MODE) {
    window.apiExchangeTrades = [];
    window.activeTradeSource = 'csv';
    window.hasActiveApiTrades = false;
}

const DEFAULT_PRO_STATUS = false;
const PRO_STATUS_STORAGE_KEY = 'tradelog_demo_pro_status_v2';
function readProStatus() {
    const account = window.currentUser || {};
    const expiresAt = account.plan_expires_at ? new Date(account.plan_expires_at).getTime() : null;
    const expired = account.plan === 'expired' || (Number.isFinite(expiresAt) && expiresAt <= Date.now());
    return {
        isPro: Boolean(account.is_pro) && !expired,
        plan: expired ? 'expired' : (account.plan || 'free'),
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : null,
        expired
    };
}
const PRO_STATE = readProStatus();
let appliedPromoCode = '';
function enforceApiTradePlanAccess() {
    if (!DEMO_DASHBOARD_MODE && !PRO_STATE.isPro && window.activeTradeSource === 'api') saveActiveTradeSource('csv');
}
enforceApiTradePlanAccess();

const DATE_RANGE_OPTIONS = [
    { key: '7d', label: 'Last 7 Days' },
    { key: '30d', label: 'Last 30 Days' },
    { key: '90d', label: 'Last 90 Days' },
    { key: 'all', label: 'All Time' }
];

function apiTradeKey(trade) {
    const fallback = `${trade.exchange || ''}|${trade.pair || ''}|${trade.date || ''}|${trade.direction || ''}|${trade.entry_price ?? ''}|${trade.exit_price ?? ''}|${trade.pnl || 0}`;
    return trade.external_id || trade.id || trade.trade_id || fallback;
}

function legacyApiTradeKey(trade) {
    return `${trade.exchange || ''}|${trade.pair || ''}|${trade.date || ''}|${trade.direction || ''}|${trade.pnl || 0}`;
}

function dedupeApiTrades(trades) {
    const unique = new Map();
    (Array.isArray(trades) ? trades : []).forEach((trade) => {
        const key = String(apiTradeKey(trade));
        const previous = unique.get(key);
        if (!previous) {
            unique.set(key, trade);
            return;
        }
        const hasClear = trade.strategy_cleared === true || previous.strategy_cleared === true;
        const preferNew = trade.strategy_cleared === true || (!previous.strategy_cleared && Boolean(trade.strategy));
        const preferred = hasClear
            ? (trade.strategy_cleared === true ? trade : previous)
            : (preferNew ? trade : previous);
        const other = preferred === trade ? previous : trade;
        const cleared = hasClear;
        unique.set(key, {
            ...other,
            ...preferred,
            strategy: cleared ? '' : (preferred.strategy || other.strategy || ''),
            strategy_id: cleared ? '' : (preferred.strategy_id || other.strategy_id || ''),
            strategy_image: cleared ? '' : (preferred.strategy_image || other.strategy_image || ''),
            strategy_cleared: cleared
        });
    });
    return Array.from(unique.values());
}

function getDefaultDateRange() {
    return PRO_STATE.isPro ? 'all' : '90d';
}

function getAvailableDateRanges() {
    // All Time filters trades already present in the journal and is available
    // on every plan. Pro still controls the calendar's day-by-day drilldown.
    return DATE_RANGE_OPTIONS;
}

function getExchangeSyncDays(exchange) {
    if (!PRO_STATE.isPro) return 90;
    // Pro All Time chart is backed by one year of freshly synced exchange data.
    // Binance's endpoint is intentionally capped to 90 days by the backend.
    return String(exchange).toLowerCase() === 'binance' ? 90 : 365;
}

function cumulativeTrendSegmentColor(context) {
    const from = Number(context.p0?.parsed?.y);
    const to = Number(context.p1?.parsed?.y);
    const theme = getPnlChartTheme();
    const up = theme.up;
    const down = theme.down;
    if (!Number.isFinite(from) || !Number.isFinite(to)) return up;
    return to >= from ? up : down;
}

const OVERLAY_TRANSITION_MS = 240;

function showOverlayElement(overlay, activeClass = 'is-visible') {
    if (!overlay) return;
    overlay.hidden = false;
    overlay.style.display = 'flex';
    // Flush the hidden state so the entering transition also runs on first open.
    void overlay.offsetWidth;
    overlay.classList.add('is-visible');
    if (activeClass !== 'is-visible') overlay.classList.add(activeClass);
}

function hideOverlayElement(overlay, activeClass = 'is-visible', onClosed) {
    if (!overlay) {
        onClosed?.();
        return;
    }
    overlay.classList.remove(activeClass, 'is-visible');
    window.setTimeout(() => {
        if (!overlay.classList.contains(activeClass) && !overlay.classList.contains('is-visible')) {
            overlay.hidden = true;
            overlay.style.display = '';
            onClosed?.();
        }
    }, OVERLAY_TRANSITION_MS);
}

function openApiModal() {
    const overlay = document.querySelector('.api-overlay');
    if (!overlay) return;
    showOverlayElement(overlay);
}

function closeModal() {
    const overlay = document.querySelector('.api-overlay');
    if (!overlay) return;
    hideOverlayElement(overlay);
}

(() => {
    let selectedExchange = 'binance';

    const getOverlay = () => document.querySelector('.api-overlay');
    const getGuideOverlay = () => document.querySelector('.api-guide-overlay');

    window.openApiModal = function openApiModal() {
        const overlay = getOverlay();
        if (!overlay) return;

        showOverlayElement(overlay);
        selectExchange(selectedExchange);
    };

    window.closeModal = function closeModal() {
        const overlay = getOverlay();
        if (!overlay) return;

        hideOverlayElement(overlay);
    };

    function selectExchange(exchangeName) {
        const normalized = (exchangeName || 'binance').toLowerCase().trim();
        selectedExchange = normalized;

        const buttons = document.querySelectorAll('.exchange-buttons button');
        buttons.forEach((btn) => {
            const btnEx = (btn.dataset.exchange || btn.textContent || '').toLowerCase().trim();
            btn.classList.toggle('is-active', btnEx === normalized);
        });

        const nameInput = document.getElementById('connection-name-input');
        if (nameInput && !nameInput.value.trim()) {
            const label = normalized.charAt(0).toUpperCase() + normalized.slice(1);
            nameInput.placeholder = `My ${label} account`;
        }
    }

    function setSyncStatus(message, isError = false) {
        let statusEl = document.getElementById('exchange-sync-status');
        if (!statusEl) {
            const footer = document.querySelector('.api-modal-footer');
            if (!footer) return;

            statusEl = document.createElement('div');
            statusEl.id = 'exchange-sync-status';
            statusEl.style.fontSize = '12px';
            statusEl.style.marginTop = '8px';
            statusEl.style.lineHeight = '1.4';
            footer.parentElement.insertBefore(statusEl, footer);
        }

        statusEl.textContent = message || '';
        statusEl.style.color = isError ? '#f87171' : '#5CE1A6';
    }

    async function handleTestConnection() {
    const submitBtn = document.getElementById('test-connection-btn');
    const apiKeyInput = document.getElementById('api-key');
    const apiSecretInput = document.getElementById('api-secret');
    const connNameInput = document.getElementById('connection-name-input');

    const apiKey = apiKeyInput ? apiKeyInput.value.trim() : '';
    const apiSecret = apiSecretInput ? apiSecretInput.value.trim() : '';
    const connectionName = connNameInput ? connNameInput.value.trim() : '';

    if (!apiKey || !apiSecret) {
        setSyncStatus('Enter both API Key and API Secret.', true);
        return;
    }
    if (!PRO_STATE.isPro && selectedExchange === 'okx') {
        setSyncStatus(getUserPrefs().language === 'ru'
            ? 'Синхронизация OKX доступна в Pro. Для открытых позиций выбери Binance или Bybit.'
            : 'OKX API sync is available on Pro. Choose Binance or Bybit for open positions.', true);
        return;
    }

    const originalText = submitBtn ? submitBtn.textContent : 'Test connection →';
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Syncing...';
    }
    setSyncStatus('');

    try {
        let trades = [];
        let currentPositions = [];
        let positionsRefreshed = USE_MOCK_SYNC;
        let balanceSnapshotSaved = false;
        let balanceSnapshotError = '';

        if (USE_MOCK_SYNC) {
            await new Promise((r) => setTimeout(r, 500));
            trades = PRO_STATE.isPro ? [
                {
                    external_id: `mock_${selectedExchange}_${Date.now()}_1`,
                    exchange: selectedExchange,
                    pair: 'BTCUSDT',
                    direction: 'LONG',
                    pnl: 42.5,
                    date: new Date().toISOString()
                },
                {
                    external_id: `mock_${selectedExchange}_${Date.now()}_2`,
                    exchange: selectedExchange,
                    pair: 'SOLUSDT',
                    direction: 'SHORT',
                    pnl: -14.2,
                    date: new Date().toISOString()
                }
            ] : [];
        } else {
            const syncDays = PRO_STATE.isPro ? getExchangeSyncDays(selectedExchange) : 90;
            const syncPayload = {
                exchange: selectedExchange,
                connection_name: connectionName || null,
                api_key: apiKey,
                api_secret: apiSecret,
                days: selectedExchange === 'binance' ? Math.min(syncDays, 90) : syncDays
            };
            if (PRO_STATE.isPro) {
                const tradesResponse = await fetch(`${API_BASE_URL}/api/exchanges/sync`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(syncPayload)
                });

                const tradesText = await tradesResponse.text();
                let tradesData = null;
                try {
                    tradesData = tradesText ? JSON.parse(tradesText) : null;
                } catch {
                    throw new Error(`Invalid server response (${tradesResponse.status}): ${tradesText || 'empty body'}`);
                }

                if (!tradesResponse.ok) {
                    throw new Error((tradesData && tradesData.detail) || `Sync failed (${tradesResponse.status})`);
                }
                trades = Array.isArray(tradesData) ? tradesData : [];
            }

            try {
                const positionsResponse = await fetch(`${API_BASE_URL}/api/exchanges/positions`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ exchange: selectedExchange, connection_name: connectionName || null, api_key: apiKey, api_secret: apiSecret })
                });
                const positionsText = await positionsResponse.text();
                let positionsData = [];
                if (positionsText) {
                    try {
                        positionsData = JSON.parse(positionsText);
                    } catch {
                        const message = positionsText.trim().slice(0, 180) || `HTTP ${positionsResponse.status}`;
                        throw new Error(`Open positions request failed (HTTP ${positionsResponse.status}): ${message}`);
                    }
                }
                if (!positionsResponse.ok) throw new Error(positionsData?.detail || `HTTP ${positionsResponse.status}`);
                currentPositions = Array.isArray(positionsData) ? positionsData : [];
                positionsRefreshed = true;
                window.setCurrentPositions(currentPositions, selectedExchange);
            } catch (positionsError) {
                console.warn('Unable to refresh open exchange positions:', positionsError);
                window.setCurrentPositionsError(positionsError.message, selectedExchange);
            }

            if (PRO_STATE.isPro) {
                try {
                    const balanceResponse = await fetch(`${API_BASE_URL}/api/exchanges/balance-snapshot`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify(syncPayload)
                    });
                    const balanceText = await balanceResponse.text();
                    const balanceData = balanceText ? JSON.parse(balanceText) : {};
                    if (!balanceResponse.ok) throw new Error(balanceData?.detail || `HTTP ${balanceResponse.status}`);
                    balanceSnapshotSaved = true;
                    try { localStorage.setItem('tradelog_balance_exchange_v1', selectedExchange); } catch {}
                    if (document.querySelector('[data-chart-mode="balance"].is-active')) loadBalanceChart();
                } catch (balanceError) {
                    balanceSnapshotError = balanceError.message || 'Account balance was not recorded.';
                    console.warn('Unable to save exchange account balance:', balanceError);
                }
            }
        }

        if (USE_MOCK_SYNC) window.setCurrentPositions(currentPositions, selectedExchange);

        if (PRO_STATE.isPro && typeof window.replaceWithApiTrades === 'function') {
            window.replaceWithApiTrades(trades, selectedExchange);
        }

        const russian = getUserPrefs().language === 'ru';
        const syncSummary = PRO_STATE.isPro
            ? (russian ? `Импортировано сделок: ${trades.length}. Загружено открытых позиций: ${currentPositions.length}.` : `${trades.length} trades imported; ${currentPositions.length} open positions loaded.`)
            : (russian ? `Загружено открытых позиций: ${currentPositions.length}. Синхронизация закрытых сделок доступна в Pro.` : `${currentPositions.length} open positions loaded. Closed trade sync is available on Pro.`);
        const balanceStatus = !PRO_STATE.isPro ? '' : balanceSnapshotSaved
            ? (russian ? ' Баланс аккаунта сохранён.' : ' Account balance snapshot saved.')
            : (russian
                ? ` Баланс аккаунта не записан${balanceSnapshotError ? `: ${balanceSnapshotError}` : '.'}`
                : ` Account balance was not recorded${balanceSnapshotError ? `: ${balanceSnapshotError}` : '.'}`);
        setSyncStatus(russian
            ? `Синхронизация завершена. ${syncSummary}${positionsRefreshed ? '' : ' Открытые позиции не удалось обновить.'} Закройте окно, когда будете готовы.`
            : `Sync complete. ${syncSummary}${positionsRefreshed ? '' : ' Open positions could not be refreshed.'}${balanceStatus} Close this window when you are ready.`);
        showImportSuccess(
            russian ? 'Синхронизация завершена' : 'API sync complete',
            russian
                ? `${syncSummary}${PRO_STATE.isPro ? ' Данные API выбраны для журнала; сделки из CSV сохранены отдельно.' : ''}${balanceStatus}`
                : `${syncSummary}${PRO_STATE.isPro ? ' API data is active in the journal; CSV trades remain saved separately.' : ''}${balanceStatus}`
        );
    } catch (err) {
        setSyncStatus(err.message || 'Connection error', true);
        window.closeModal();
        showImportError(err.message || (getUserPrefs().language === 'ru' ? 'Ошибка подключения. Попробуйте ещё раз.' : 'Connection error. Please try again.'), 'api');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = originalText;
        }
    }
}

    document.addEventListener('click', (e) => {
        const overlay = getOverlay();
        const guideOverlay = getGuideOverlay();

        if (e.target.closest('.api-modal-button') || e.target.closest('#join-with-api-block')) {
            e.preventDefault();
            window.openApiModal();
            return;
        }

        const exchangeBtn = e.target.closest('.exchange-buttons button');
        if (exchangeBtn) {
            const ex = exchangeBtn.dataset.exchange || exchangeBtn.textContent;
            selectExchange(ex.toLowerCase().trim());
            return;
        }

        const guideBtn = e.target.closest('.api-guide-button');
        if (guideBtn && guideOverlay) {
            e.preventDefault();
            guideOverlay.hidden = false;
            guideOverlay.style.display = '';
            guideOverlay.classList.toggle('is-open');
            return;
        }

        if (e.target.closest('[data-close-api-guide]') && guideOverlay) {
            guideOverlay.classList.remove('is-open');
            return;
        }

        if (e.target.closest('#test-connection-btn')) {
            e.preventDefault();
            handleTestConnection();
        }
    });

    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            window.closeModal();
        }
    });
})();
const PRO_MODALS = {
    'cumulative-pnl': {
        title: 'Cumulative PnL (Pro)',
        desc: 'Detailed cumulative trade PnL analytics are available on the Pro plan.'
    },
    'risk-control': {
        title: 'Risk Control Analytics (Pro)',
        desc: 'Drawdown, average move per trade and risk discipline score are available on the Pro plan.'
    },
    'join-with-api': {
        title: 'Automatic API Sync',
        desc: 'Free: open Binance/Bybit positions. Pro: closed trades, balance history, and analytics.'
    },
    'all-time': {
        title: 'Calendar day-by-day view (Pro)',
        desc: 'Choose a specific trading day and review its activity with the Pro plan.'
    },
    'account-balance': {
        title: 'Exchange account balance (Pro)',
        desc: 'Track your real account equity history across syncs, including changes in total exchange balance.'
    },
    plans: {
        title: 'Choose your plan',
        desc: 'Start free or choose a Pro subscription. Plan selection is in demo mode for now.'
    },
    'subscription-expired': {
        title: 'Your Pro plan has ended',
        desc: 'Choose a plan to restore Pro features, or continue with Free.'
    }
};

function applyProLocks() {
    const russian = getUserPrefs().language === 'ru';
    document.querySelectorAll('.user-data p').forEach((label) => {
        label.textContent = DEMO_DASHBOARD_MODE
            ? (russian ? 'Демо аккаунт' : 'Demo account')
            : PRO_STATE.isPro
            ? (russian ? 'Pro аккаунт' : 'Pro account')
            : (russian ? 'Бесплатный аккаунт' : 'Free account');
    });
    const balanceButton = document.querySelector('[data-chart-mode="balance"]');
    if (balanceButton) {
        balanceButton.classList.toggle('is-pro-locked', !PRO_STATE.isPro);
        balanceButton.setAttribute('aria-label', PRO_STATE.isPro ? 'Account balance history' : 'Account balance history, Pro feature. Click for details.');
        const lock = balanceButton.querySelector('.balance-pro-lock');
        if (lock) lock.hidden = PRO_STATE.isPro;
    }

    document.querySelectorAll('[data-placeholder-overlay="true"]').forEach((card) => {
        const isApiCard = card.id === 'join-with-api-block' || card.dataset.overlayKey === 'join-with-api';

        if (isApiCard) {
            const apiBadge = card.querySelector('[data-api-lock-badge]');
            card.classList.remove('is-pro-locked');
            if (apiBadge) apiBadge.hidden = true;
            return;
        }

        const lockBox = card.querySelector('.pro-lock-placeholder');
        const placeholder = card.querySelector('.block-placeholder-content');
        const balanceEmptyState = card.querySelector('.balance-chart-empty');
        if (placeholder) placeholder.classList.add('is-hidden');

        if (!PRO_STATE.isPro) {
            card.classList.add('is-pro-locked');
            if (balanceEmptyState) balanceEmptyState.hidden = true;
            if (lockBox) {
                lockBox.hidden = false;
                lockBox.innerHTML = `
                    <div class="lock-icon-badge"><i class="fi fi-rr-lock"></i></div>
                    <p class="lock-title">Pro feature</p>
                    <span class="lock-subtext">Click for details</span>
                `;
            }
        } else {
            card.classList.remove('is-pro-locked');
            if (lockBox) lockBox.hidden = true;
        }
    });
}

window.setProStatus = async (account = null) => {
    const previousStatus = PRO_STATE.isPro;
    try {
        if (!account) {
            const response = await fetch(`${API_BASE_URL}/api/auth/me`);
            if (!response.ok) return false;
            account = await response.json();
        }
        window.currentUser = account;
        Object.assign(PRO_STATE, readProStatus());
        enforceApiTradePlanAccess();
    } catch { return false; }
    applyProLocks();
    updateProPlanCards();
    scheduleProExpiration();
    if (typeof window.refreshStrategyManagerUI === 'function') window.refreshStrategyManagerUI();
    if (typeof window.refreshCalendarRangeControl === 'function') window.refreshCalendarRangeControl();
    if (previousStatus !== PRO_STATE.isPro && typeof window.applyPlanDateRange === 'function') {
        window.applyPlanDateRange();
    }
    return true;
};

let proExpirationTimer = null;
function scheduleProExpiration() {
    if (proExpirationTimer) clearTimeout(proExpirationTimer);
    if (!PRO_STATE.isPro || !PRO_STATE.expiresAt) return;
    const delay = PRO_STATE.expiresAt - Date.now();
    if (delay <= 0) {
        expireProSubscription();
        return;
    }
    proExpirationTimer = setTimeout(() => {
        expireProSubscription();
    }, delay);
}

function expireProSubscription() {
    PRO_STATE.isPro = false;
    PRO_STATE.plan = 'expired';
    PRO_STATE.expired = true;
    PRO_STATE.expiresAt = Date.now();
    enforceApiTradePlanAccess();
    applyProLocks();
    if (typeof window.refreshStrategyManagerUI === 'function') window.refreshStrategyManagerUI();
    if (typeof window.refreshCalendarRangeControl === 'function') window.refreshCalendarRangeControl();
    if (typeof window.applyPlanDateRange === 'function') window.applyPlanDateRange();
    openProModal('subscription-expired');
}

function openProModal(key) {
    let modal = document.getElementById('pro-feature-overlay');
    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'pro-feature-overlay';
        modal.className = 'pro-modal-backdrop';
        modal.hidden = true;
        modal.innerHTML = `<div class="pro-modal-card" role="dialog" aria-modal="true"><button type="button" class="pro-modal-close" data-overlay-close aria-label="Close">&times;</button><div class="lock-icon-badge"><i class="fi fi-rr-lock"></i></div><h3 data-overlay-title>Choose your plan</h3><p data-overlay-desc>Start free or choose a Pro subscription. Plan selection is in demo mode for now.</p><div class="pro-plan-options"><button type="button" class="pro-plan-card" data-choose-plan="free"><span class="pro-plan-name" data-plan-name="free">Free</span><strong>$0</strong><span class="pro-plan-period" data-plan-period="free">forever</span><span class="pro-plan-perks"><span>Manual journal and CSV import</span><span>Sync open positions</span><span>90 days of trade history</span></span><span class="pro-plan-action" data-plan-action="free">Continue with Free</span></button><button type="button" class="pro-plan-card pro-plan-card-featured" data-choose-plan="monthly"><span class="pro-plan-name" data-plan-name="monthly">Pro · Monthly</span><strong>$9.99</strong><span class="pro-plan-period" data-plan-period="monthly">per month</span><span class="pro-plan-perks"><span>Everything in Free</span><span>Sync closed trades</span><span>Full, unlimited trade history</span><span>Balance history and advanced analytics</span></span><span class="pro-plan-action" data-plan-action="monthly">Choose monthly</span></button><button type="button" class="pro-plan-card" data-choose-plan="yearly"><span class="pro-plan-savings">Save 25%</span><span class="pro-plan-name" data-plan-name="yearly">Pro · Yearly</span><strong>$89.99</strong><span class="pro-plan-period" data-plan-period="yearly">per year</span><span class="pro-plan-perks"><span>Everything in Free</span><span>Sync closed trades</span><span>Full, unlimited trade history</span><span>Balance history and advanced analytics</span></span><span class="pro-plan-action" data-plan-action="yearly">Choose yearly</span></button></div><p class="pro-billing-note" data-billing-note>Demo plan switch only. Payment processing is not connected yet.</p><div class="pro-modal-actions"><button type="button" class="pro-modal-secondary" data-overlay-close>Close</button></div></div>`;
        document.body.appendChild(modal);
    }

    const info = PRO_MODALS[key] || {
        title: 'Pro feature',
        desc: 'Upgrade to Pro to unlock this feature.'
    };

    const titleEl = modal.querySelector('[data-overlay-title]');
    const descEl = modal.querySelector('[data-overlay-desc]');
    if (titleEl) titleEl.textContent = info.title;
    if (descEl) descEl.textContent = info.desc;
    if (getUserPrefs().language === 'ru') {
        const translations = SETTINGS_TRANSLATIONS.ru;
        if (titleEl) titleEl.textContent = translations[info.title] || info.title;
        if (descEl) descEl.textContent = translations[info.desc] || info.desc;
    }
    updateProPlanCards();

    showOverlayElement(modal);
}
window.openProModal = openProModal;

function updateProPlanCards() {
    const russian = getUserPrefs().language === 'ru';
    const labels = {
        free: { name: russian ? 'Бесплатный' : 'Free', period: russian ? 'навсегда' : 'forever', action: russian ? 'Остаться на Free' : 'Continue with Free' },
        monthly: { name: russian ? 'Pro · месяц' : 'Pro · Monthly', period: russian ? 'в месяц' : 'per month', action: russian ? 'Выбрать месяц' : 'Choose monthly' },
        yearly: { name: russian ? 'Pro · год' : 'Pro · Yearly', period: russian ? 'в год' : 'per year', action: russian ? 'Выбрать год' : 'Choose yearly' }
    };
    const perks = {
        free: russian
            ? ['Ручной журнал и импорт CSV', 'Синхронизация открытых позиций', 'История за последние 90 дней']
            : ['Manual journal and CSV import', 'Sync open positions', '90 days of trade history'],
        pro: russian
            ? ['Всё из бесплатного тарифа', 'Синхронизация закрытых сделок', 'Полная история без ограничений', 'История баланса и расширенная аналитика']
            : ['Everything in Free', 'Sync closed trades', 'Full, unlimited trade history', 'Balance history and advanced analytics']
    };
    document.querySelectorAll('[data-choose-plan]').forEach((button) => {
        const key = button.dataset.choosePlan;
        const selected = key === PRO_STATE.plan;
        const content = labels[key];
        if (!content) return;
        button.classList.toggle('is-current', selected);
        const action = button.querySelector('[data-plan-action]');
        const period = button.querySelector('[data-plan-period]');
        const name = button.querySelector('[data-plan-name]');
        if (name && content) name.textContent = content.name;
        if (period && content) period.textContent = content.period;
        if (action && content) action.textContent = selected ? (russian ? 'Текущий план' : 'Current plan') : content.action;
        let perkList = button.querySelector('.pro-plan-perks');
        if (!perkList) {
            perkList = document.createElement('span');
            perkList.className = 'pro-plan-perks';
            button.insertBefore(perkList, action || null);
        }
        const planPerks = key === 'free' ? perks.free : perks.pro;
        perkList.replaceChildren(...planPerks.map((perk) => {
            const item = document.createElement('span');
            item.textContent = perk;
            return item;
        }));
        let savings = button.querySelector('.pro-plan-savings');
        if (key === 'yearly') {
            if (!savings) {
                savings = document.createElement('span');
                savings.className = 'pro-plan-savings';
                button.insertBefore(savings, name || button.firstChild);
            }
            savings.textContent = russian ? 'Экономия 25%' : 'Save 25%';
        } else if (savings) {
            savings.remove();
        }
    });
    const note = document.querySelector('[data-billing-note]');
    if (note) note.textContent = russian
        ? 'Промокод даёт скидку 20% на подписку.'
        : 'A valid promo code gives 20% off your subscription.';
    ensurePromoCodeControls();
}

function closeProModal() {
    const modal = document.getElementById('pro-feature-overlay');
    if (modal) hideOverlayElement(modal);
}

function ensurePromoCodeControls() {
    const modal = document.getElementById('pro-feature-overlay');
    const note = modal?.querySelector('[data-billing-note]');
    if (!modal || !note) return;
    let form = modal.querySelector('.pro-promo-code');
    const isRussian = () => getUserPrefs().language === 'ru';
    if (!form) {
        form = document.createElement('div');
        form.className = 'pro-promo-code';
        form.innerHTML = '<label class="pro-promo-label" for="pro-promo-input"></label><div class="pro-promo-controls"><input id="pro-promo-input" class="pro-promo-input" type="text" maxlength="32" autocomplete="off" autocapitalize="characters" spellcheck="false"><button class="pro-promo-apply" type="button"></button></div><span class="pro-promo-status" role="status" aria-live="polite"></span>';
        note.parentNode.insertBefore(form, note);
    const input = form.querySelector('.pro-promo-input');
    const button = form.querySelector('.pro-promo-apply');
    const status = form.querySelector('.pro-promo-status');
    input.addEventListener('input', () => {
        if (input.value.trim().toUpperCase() === appliedPromoCode) return;
        appliedPromoCode = '';
        status.textContent = '';
        status.classList.remove('is-error', 'is-success');
        updateProPlanCards();
    });
    button.addEventListener('click', async () => {
        const code = input.value.trim().toUpperCase();
        if (!code) {
            appliedPromoCode = '';
            status.classList.remove('is-error', 'is-success');
            status.textContent = isRussian() ? 'Введи промокод.' : 'Enter a promo code.';
            return;
        }
        button.disabled = true;
        status.classList.remove('is-error', 'is-success');
        status.textContent = isRussian() ? 'Проверяем код…' : 'Checking code…';
        try {
            const response = await fetch(`${API_BASE_URL}/api/billing/promo/validate`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code })
            });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.detail || (isRussian() ? 'Промокод недействителен.' : 'Promo code is invalid.'));
            appliedPromoCode = data.code;
            input.value = appliedPromoCode;
            updateProPlanCards();
            status.classList.add('is-success');
            status.textContent = isRussian() ? `Промокод применён: скидка ${data.discount_label}.` : `Code applied: ${data.discount_label}.`;
        } catch (error) {
            appliedPromoCode = '';
            updateProPlanCards();
            status.classList.add('is-error');
            status.textContent = error.message || (isRussian() ? 'Не удалось проверить промокод.' : 'Could not validate promo code.');
        } finally {
            button.disabled = false;
        }
    });
    }
    const russian = isRussian();
    form.querySelector('.pro-promo-label').textContent = russian ? 'Промокод' : 'Promo code';
    form.querySelector('.pro-promo-input').placeholder = russian ? 'Введите код' : 'Enter code';
    form.querySelector('.pro-promo-apply').textContent = russian ? 'Применить' : 'Apply';
}

document.addEventListener('click', (e) => {
    if (e.target.closest('[data-onboarding-dismiss]')) {
        const welcome = document.getElementById('first-import-welcome');
        if (welcome) hideOverlayElement(welcome);
        try { localStorage.setItem('tradelog_onboarding_dismissed_v1', 'true'); } catch {}
        return;
    }
    const planButton = e.target.closest('[data-choose-plan]');
    if (planButton) {
        const plan = planButton.dataset.choosePlan;
        if (plan === 'free') {
            closeProModal();
            return;
        }
        planButton.disabled = true;
        const note = document.querySelector('[data-billing-note]');
        if (note) note.textContent = getUserPrefs().language === 'ru' ? 'Подключаем PayPal…' : 'Connecting to PayPal…';
        fetch(`${API_BASE_URL}/api/billing/checkout`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan, promo_code: appliedPromoCode || null })
        }).then(async (response) => {
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.detail || 'PayPal checkout is unavailable');
            if (!data.approval_url) throw new Error('PayPal did not provide an approval link');
            window.location.assign(data.approval_url);
        }).catch((error) => {
            if (note) note.textContent = error.message;
        }).finally(() => { planButton.disabled = false; });
        return;
    }
    if (e.target.closest('[data-open-plans]')) {
        openProModal('plans');
        return;
    }
    if (e.target.closest('[data-overlay-close]')) {
        closeProModal();
        return;
    }

    const lockedBalanceButton = e.target.closest('[data-chart-mode="balance"].is-pro-locked');
    if (lockedBalanceButton) {
        e.preventDefault();
        e.stopPropagation();
        openProModal('account-balance');
        return;
    }

    const lockedCard = e.target.closest('[data-placeholder-overlay="true"].is-pro-locked');
    if (lockedCard) {
        e.preventDefault();
        e.stopPropagation();
        openProModal(lockedCard.dataset.overlayKey || 'unknown');
    }
}, true);

const USER_PREFS_KEY = 'tradelog_user_prefs';

const COMMON_TIMEZONES = [
    { value: 'UTC-08:00', en: 'US West Coast, Canada', ru: 'запад США, Канада' },
    { value: 'UTC-05:00', en: 'US East Coast, Canada', ru: 'восток США, Канада' },
    { value: 'UTC-03:00', en: 'Argentina, Brazil', ru: 'Аргентина, Бразилия' },
    { value: 'UTC+00:00', en: 'UK, Iceland, Ghana', ru: 'Великобритания, Исландия, Гана' },
    { value: 'UTC+01:00', en: 'Netherlands, Germany, France', ru: 'Нидерланды, Германия, Франция' },
    { value: 'UTC+02:00', en: 'Ukraine, Finland, South Africa', ru: 'Украина, Финляндия, ЮАР' },
    { value: 'UTC+03:00', en: 'Türkiye, Saudi Arabia, Moscow', ru: 'Турция, Саудовская Аравия, Москва' },
    { value: 'UTC+04:00', en: 'UAE, Oman', ru: 'ОАЭ, Оман' },
    { value: 'UTC+05:00', en: 'Pakistan, Uzbekistan', ru: 'Пакистан, Узбекистан' },
    { value: 'UTC+05:30', en: 'India, Sri Lanka', ru: 'Индия, Шри-Ланка' },
    { value: 'UTC+07:00', en: 'Thailand, Vietnam', ru: 'Таиланд, Вьетнам' },
    { value: 'UTC+08:00', en: 'China, Singapore, Malaysia', ru: 'Китай, Сингапур, Малайзия' },
    { value: 'UTC+09:00', en: 'Japan, South Korea', ru: 'Япония, Южная Корея' },
    { value: 'UTC+10:00', en: 'Eastern Australia', ru: 'восток Австралии' },
    { value: 'UTC+12:00', en: 'New Zealand, Fiji', ru: 'Новая Зеландия, Фиджи' }
];

function getTimezoneDisplayLabel(value, language = 'en') {
    const zone = COMMON_TIMEZONES.find(item => item.value === value);
    return zone ? `${zone.value} · ${zone[language === 'ru' ? 'ru' : 'en']}` : value;
}

function populateTimezoneOptions(select, selectedValue, language) {
    if (!select) return;
    select.innerHTML = COMMON_TIMEZONES.map(zone =>
        `<option value="${zone.value}">${getTimezoneDisplayLabel(zone.value, language)}</option>`
    ).join('');
    select.value = COMMON_TIMEZONES.some(zone => zone.value === selectedValue)
        ? selectedValue
        : 'UTC+01:00';
}

function getUserPrefs() {
    try {
        const saved = JSON.parse(localStorage.getItem(USER_PREFS_KEY) || 'null');
        return {
            username: saved?.username || 'Kirill Melnikov',
            currency: saved?.currency || 'USD',
            timezone: saved?.timezone || 'UTC+01:00',
            language: saved?.language === 'ru' ? 'ru' : 'en'
        };
    } catch {
        return {
            username: 'Kirill Melnikov',
            currency: 'USD',
            timezone: 'UTC+01:00',
            language: 'en'
        };
    }
}

function renderUserPrefs() {
    const prefs = getUserPrefs();
    const displayName = DEMO_DASHBOARD_MODE ? 'Alex Morgan' : prefs.username;
    const currencySelect = document.getElementById('edit-currency');
    const timeSelect = document.getElementById('edit-time');
    const languageSelect = document.getElementById('edit-language');
    if (currencySelect) currencySelect.value = prefs.currency;
    populateTimezoneOptions(timeSelect, prefs.timezone, prefs.language);
    if (languageSelect) languageSelect.value = prefs.language;
    const welcomeEl = document.getElementById('welcome-title');
if (welcomeEl) {
    const firstName = displayName.trim().split(/\s+/)[0] || 'Alex';
    welcomeEl.textContent = prefs.language === 'ru' ? `С возвращением, ${firstName}` : `Welcome back, ${firstName}`;
}
    updateDashboardPeriodSubtitle();

    document.querySelectorAll('.user-data h3').forEach((el) => {
        el.textContent = displayName;
    });

    const parts = displayName.trim().split(/\s+/).filter(Boolean);
    const initials = parts.length > 1
        ? (parts[0][0] + parts[1][0]).toUpperCase()
        : displayName.slice(0, 2).toUpperCase();

    document.querySelectorAll('.user-initials').forEach((el) => {
        el.textContent = initials || 'KM';
    });

    const currencyValue = document.getElementById('currency-value');
    const timezoneValue = document.getElementById('timezone-value');
    const languageValue = document.getElementById('language-value');
    if (currencyValue) currencyValue.textContent = prefs.currency;
    if (timezoneValue) timezoneValue.textContent = getTimezoneDisplayLabel(prefs.timezone, prefs.language);
    if (languageValue) languageValue.textContent = prefs.language === 'ru' ? 'Русский' : 'English';
    applySettingsLanguage(prefs.language);
    applyProLocks();
    if (DEMO_DASHBOARD_MODE) {
        document.querySelectorAll('.sidebar-account-email').forEach((el) => { el.textContent = 'alex.morgan@example.com'; });
        document.querySelectorAll('.user-data p').forEach((el) => { el.textContent = prefs.language === 'ru' ? 'Демо аккаунт' : 'Demo account'; });
    }
    updateProPlanCards();
}

const SETTINGS_TRANSLATIONS = {
    ru: {
        'Settings': 'Настройки', 'Manage your account, trading preferences, and integrations.': 'Управляйте аккаунтом, торговыми настройками и подключениями.',
        'WORKSPACE': 'РАБОЧЕЕ ПРОСТРАНСТВО', 'Dashboard': 'Главная', 'Trade History': 'История сделок', 'Analytics': 'Аналитика',
        'Auto-sync-trades': 'Автосинхронизация сделок', 'Connect your exchange to keep your journal up to date': 'Подключите биржу, чтобы дневник сделок всегда был актуален.',
        'Connect exchange': 'Подключить биржу', 'Pro account': 'Pro аккаунт', 'Free account': 'Бесплатный аккаунт', 'Profile': 'ПРОФИЛЬ', 'Personal information': 'Личная информация',
        'Edit profile': 'Изменить профиль', 'Preferences': 'НАСТРОЙКИ', 'Trading journal': 'Торговый журнал', 'Base currency': 'Основная валюта',
        'Currency used across your dashboard': 'Валюта для отображения данных на панели', 'Timezone': 'Часовой пояс',
        'Used to group trades by trading day': 'Используется для группировки сделок по торговому дню', 'Language': 'Язык',
        'Choose the language used in the app': 'Выберите язык приложения', 'Integrations': 'ИНТЕГРАЦИИ', 'Connected exchanges': 'Подключенные биржи',
        'No exchange connected': 'Нет подключенных бирж', 'Connect an exchange to automatically sync your trades.': 'Подключите биржу для автоматической синхронизации сделок.',
        'Log new trade': 'Добавить сделку', 'Cancel': 'Отмена', 'Save': 'Сохранить', 'Username': 'Имя пользователя', 'Time zone': 'Часовой пояс',
        'Here’s your trading performance for the last 30 days.': 'Результаты торговли за последние 30 дней.', 'Total PnL': 'Общий PnL',
        'vs. previous period': 'по сравнению с прошлым периодом', 'Win Rate': 'Винрейт', 'trades summary': 'сводка сделок',
        'Profit Factor': 'Фактор прибыли', 'performance': 'результат', 'Total Trades': 'Всего сделок', 'Cumulative PnL': 'Накопительный PnL',
        'PnL': 'PnL', 'Balance': 'Баланс', 'TRADING JOURNAL': 'ТОРГОВЫЙ ЖУРНАЛ', 'Recent Trades': 'Последние сделки',
        'View all trades >': 'Все сделки >', 'Trade History': 'История сделок', 'Review and analyze every trade in your journal.': 'Просматривайте и анализируйте сделки в журнале.',
        'Total trades': 'Всего сделок', 'Winning trades': 'Прибыльные сделки', 'Losing trades': 'Убыточные сделки', 'Average PnL': 'Средний PnL',
        'Search by symbol': 'Поиск по инструменту', 'Filters': 'Фильтры', 'Export': 'Экспорт', 'All Trades': 'Все сделки',
        'Winners': 'Прибыльные', 'Losers': 'Убыточные', 'Long': 'Лонг', 'Short': 'Шорт', 'Previous': 'Назад', 'Next': 'Далее',
        'Date': 'Дата', 'Asset / Symbol': 'Актив / тикер', 'Side': 'Направление', 'Entry Price': 'Цена входа',
        'Exit Price': 'Цена выхода', 'Net PnL': 'Чистый PnL', 'Strategy Tag': 'Стратегия', 'Actions': 'Действия',
        'DATE': 'ДАТА', 'ASSET / SYMBOL': 'АКТИВ / ТИКЕР', 'SIDE': 'НАПРАВЛЕНИЕ', 'ENTRY PRICE': 'ЦЕНА ВХОДА',
        'EXIT PRICE': 'ЦЕНА ВЫХОДА', 'NET PNL': 'ЧИСТЫЙ PNL', 'STRATEGY TAG': 'СТРАТЕГИЯ', 'ACTIONS': 'ДЕЙСТВИЯ',
        'LONG': 'ЛОНГ', 'SHORT': 'ШОРТ', 'Perpetual': 'Бессрочный контракт', 'Add Strategy': 'Добавить стратегию',
        '+ Add Strategy': '+ Добавить стратегию', 'View all trades >': 'Все сделки >', 'No API trades': 'Нет сделок',
        'No API trades match the filter': 'Нет сделок по выбранным фильтрам', 'Loading trades...': 'Загружаем сделки…',
        'From date': 'Дата с', 'To date': 'Дата по', 'Strategy': 'Стратегия', 'All strategies': 'Все стратегии',
        'No strategy assigned': 'Без стратегии', 'Min. PnL (≥)': 'Мин. PnL (≥)', 'Max. PnL (≤)': 'Макс. PnL (≤)',
        'Min. return % (≥)': 'Мин. доходность % (≥)', 'Max. return % (≤)': 'Макс. доходность % (≤)', 'No minimum': 'Без минимума',
        'No maximum': 'Без максимума', 'Reset': 'Сбросить', 'Apply filters': 'Применить фильтры',
        'Current Trades': 'Текущие сделки', 'LIVE POSITIONS': 'ОТКРЫТЫЕ ПОЗИЦИИ', 'Stop loss': 'Стоп-лосс',
        'Entry': 'Вход', 'Mark price': 'Цена маркировки', 'Take profit': 'Тейк-профит',
        'Total PnL': 'Общий PnL', 'Win Rate': 'Винрейт', 'Profit Factor': 'Фактор прибыли', 'Total Trades': 'Всего сделок',
        'vs. previous period': 'к предыдущему периоду', 'trades summary': 'сводка сделок', 'performance': 'результат',
        'Cumulative PnL': 'Накопительный PnL', 'Account Balance': 'Баланс аккаунта', 'Balance': 'Баланс',
        'PERFORMANCE': 'РЕЗУЛЬТАТЫ', 'STRATEGY PERFORMANCE': 'ЭФФЕКТИВНОСТЬ СТРАТЕГИЙ', 'Win / Loss by Setup': 'Прибыль / убыток по стратегиям',
        'Wins': 'Прибыльные', 'Losses': 'Убыточные', 'Best win rate': 'Лучший винрейт',
        'Sync your exchange to start tracking account balance.': 'Синхронизируйте биржу, чтобы начать отслеживать баланс.',
        'Best performance on Saturdays': 'Лучший результат по субботам', 'EDGE AI': 'АНАЛИТИКА',
        'No setup data yet': 'Пока нет данных по стратегиям', 'No pair data yet': 'Пока нет данных по парам',
        'Not enough data for this period': 'Недостаточно данных за этот период',
        'Log or sync trades in the selected date range to see performance patterns.': 'Добавьте или синхронизируйте сделки за выбранный период, чтобы увидеть закономерности.',
        'Collecting stats by day of week and setup.': 'Собираем статистику по дням недели и стратегиям.',
        'Account Balance': 'Баланс аккаунта', 'Exchange Balance': 'Баланс биржи', 'ACCOUNT EQUITY': 'БАЛАНС СЧЁТА',
        'Effectiveness': 'Эффективность', 'Win / Loss': 'Прибыль / убыток', 'Win rate': 'Винрейт',
        'Winners': 'Прибыльные', 'Losers': 'Убыточные', 'By instruments': 'По инструментам', 'Best pairs': 'Лучшие пары',
        'Discipline': 'Дисциплина', 'Risk control': 'Контроль риска', 'Score for the selected period': 'Оценка за выбранный период',
        'Average risk / trade': 'Средний риск / сделку', 'Max. drawdown': 'Макс. просадка', 'Stop-loss compliance': 'Соблюдение стоп-лосса',
        'No data': 'Нет данных', 'Excellent': 'Отлично', 'Moderate': 'Средне', 'High risk': 'Высокий риск',
        'No balance snapshots yet. Connect an exchange and sync to start tracking account equity.': 'Нет данных о балансе. Подключите биржу и выполните синхронизацию, чтобы начать отслеживание.',
        'Exchange balance history is a Pro feature': 'История баланса биржи доступна в Pro', 'Click to open details overlay': 'Нажмите, чтобы узнать подробнее',
        'Click for details': 'Нажмите, чтобы узнать подробнее', 'Pro feature': 'Функция Pro', 'Available on Pro plan.': 'Доступно в подписке Pro.',
        'STRATEGY OVERVIEW': 'О СТРАТЕГИИ', 'Strategy Overview': 'Обзор стратегии', 'Win rate': 'Винрейт',
        'Avg PnL': 'Средний PnL', 'Net PnL': 'Чистый PnL', 'Trades': 'Сделки',
        'vs previous day': 'к предыдущему дню', 'vs previous week': 'к предыдущей неделе',
        'vs previous month': 'к предыдущему месяцу', 'vs previous 90 days': 'к предыдущим 90 дням',
        'No position snapshot yet. Connect Binance or Bybit and run Sync again to load open positions.': 'Позиции ещё не загружены. Подключите Binance или Bybit и запустите синхронизацию.',
        'The last exchange sync found no open positions.': 'Последняя синхронизация не обнаружила открытых позиций.',
        'Unrealized PnL': 'Нереализованный PnL', 'Unknown pair': 'Неизвестная пара',
        'The last exchange sync found no open positions.': 'Последняя синхронизация не обнаружила открытых позиций.',
        '0 open positions': '0 открытых позиций', 'Open positions': 'Открытые позиции',
        'Previous month': 'Предыдущий месяц', 'Next month': 'Следующий месяц', 'Available with Pro': 'Доступно с Pro',
        'Pro calendar': 'Календарь Pro', 'Unlock Pro calendar': 'Разблокировать календарь Pro',
        'Select a day to view its trades': 'Выберите день, чтобы посмотреть сделки', 'View all trades >': 'Все сделки >',
        'Failed to load strategy stats': 'Не удалось загрузить статистику стратегий',
        'Best performance on': 'Лучший результат:', 'Avg PnL on that day:': 'Средний PnL за этот день:', 'Top combo:': 'Лучшая комбинация:',
        'STRATEGY PERFORMANCE': 'ЭФФЕКТИВНОСТЬ СТРАТЕГИЙ', 'Win / Loss by Setup': 'Прибыль / убыток по стратегиям',
        'Best win rate': 'Лучший винрейт', 'Recent Trades': 'Последние сделки', 'TRADING JOURNAL': 'ТОРГОВЫЙ ЖУРНАЛ',
        'Analytics': 'Аналитика', 'Find patterns and improve your strategy.': 'Находите закономерности и улучшайте стратегию.',
        'Profitability': 'Доходность', 'Effectiveness': 'Эффективность', 'Win / Loss': 'Прибыль / убыток', 'By instruments': 'По инструментам',
        'Best pairs': 'Лучшие пары', 'Discipline': 'Дисциплина', 'Risk control': 'Контроль риска', 'Importing Deals': 'Импорт сделок',
        'Add your trading history and get the analytics within a few minutes.': 'Добавьте историю торговли и получите аналитику за несколько минут.',
        'CHOOSE A WAY': 'ВЫБЕРИТЕ СПОСОБ', 'Where do you want to import your deals from?': 'Откуда импортировать сделки?',
        'Download CSV': 'Загрузить CSV', 'Supported by multiple exchanges': 'Поддерживаются выгрузки с разных бирж', 'Connect via API': 'Подключить через API',
        'Automatic trade sync': 'Автоматическая синхронизация сделок', 'Drag the CSV file here': 'Перетащите CSV-файл сюда',
        'or click to choose a file from your computer': 'или нажмите, чтобы выбрать файл на компьютере', 'How to get your file ready': 'Как подготовить файл',
        'Open your deal history': 'Откройте историю сделок', 'On your exchange or on a website': 'На бирже или на сайте', 'Choose a period': 'Выберите период',
        'And export the data in CSV format': 'Экспортируйте данные в формате CSV', 'Import the file here': 'Загрузите файл сюда',
        'We will track the file on our own': 'Мы сами распознаем нужные столбцы', 'Acceptable exchanges': 'Поддерживаемые биржи',
        'Your data is encrypted and is not shared with third parties': 'Ваши данные зашифрованы и не передаются третьим лицам',
        'Download the CSV template': 'Скачайте CSV-шаблон', 'Start by downloading this file.': 'Сначала скачайте этот файл.',
        'Download template': 'Скачать шаблон',
        'One trade per row. Pair and PnL are required. Date: YYYY-MM-DD or MM-DD-YYYY. Other fields are optional.': 'Одна сделка в строке. Обязательны Pair и PnL. Дата: ГГГГ-ММ-ДД или ММ-ДД-ГГГГ. Остальные поля можно оставить пустыми.',
        'Fill in your trades': 'Заполните свои сделки',
        'Export your table as CSV': 'Сохраните таблицу в CSV',
        'Save your completed sheet as a CSV file, then import it here.': 'Сохраните заполненную таблицу в формате CSV и загрузите её сюда.',
        'Last 7 Days': 'Последние 7 дней', 'Last 30 Days': 'Последние 30 дней', 'Last 90 Days': 'Последние 90 дней', 'All Time': 'За всё время',
        'Plans': 'Тарифы', 'YOUR TRADING JOURNAL': 'ВАШ ТОРГОВЫЙ ЖУРНАЛ', 'Turn every trade into a clearer strategy.': 'Превратите каждую сделку в понятную стратегию.',
        'Import your history to see your performance, spot patterns, and build better habits.': 'Импортируйте историю, чтобы увидеть результаты, найти закономерности и улучшить торговые привычки.',
        'Get started with CSV': 'Начать с CSV', 'Explore without importing': 'Пока посмотреть без импорта', 'Your trades stay yours': 'Ваши сделки остаются только у вас',
        'Choose your plan': 'Выберите тариф', 'Unlock this feature with Pro, or keep using the Free plan.': 'Откройте эту функцию с Pro или продолжайте пользоваться бесплатным тарифом.',
        'Start free or choose a Pro subscription. Plan selection is in demo mode for now.': 'Начните бесплатно или выберите Pro. Выбор тарифа пока работает в демо-режиме.',
        'Your Pro plan has ended': 'Подписка Pro закончилась', 'Choose a plan to restore Pro features, or continue with Free.': 'Выберите тариф, чтобы вернуть функции Pro, или продолжайте пользоваться бесплатным.',
        'Detailed cumulative trade PnL analytics are available on the Pro plan.': 'Подробная аналитика накопительного PnL доступна в Pro.',
        'Drawdown, average move per trade and risk discipline score are available on the Pro plan.': 'Просадка, среднее движение сделки и оценка дисциплины доступны в Pro.',
        'Connect your exchange via API to sync open positions on Free and closed trades on Pro. CSV import is available on all plans.': 'Подключите биржу через API: открытые позиции синхронизируются на Free, закрытые сделки — в Pro. Импорт CSV доступен на всех тарифах.',
        'Free: open Binance/Bybit positions. Pro: closed trades, balance history, and analytics.': 'Free: открытые позиции Binance/Bybit. Pro: закрытые сделки, история баланса и аналитика.',
        'Sync recent closed trades and open positions from Binance or Bybit for free. Pro adds longer Bybit history, account balance snapshots, and advanced analytics.': 'Бесплатно синхронизируются только открытые позиции Binance или Bybit. В Pro доступны закрытые сделки, расширенная история Bybit, снимки баланса и продвинутая аналитика.',
        'Automatic API Sync': 'Автоматическая синхронизация через API',
        'Free syncs open positions from Binance or Bybit. Pro also syncs closed trades, longer Bybit history, account balance snapshots, and advanced analytics.': 'Бесплатно синхронизируются открытые позиции Binance или Bybit. В Pro доступны закрытые сделки, расширенная история Bybit, снимки баланса и продвинутая аналитика.',
        'Sync closed trades and open positions from Binance or Bybit. Free: last 90 days; Pro: longer Bybit history and account balance.': 'Бесплатно синхронизируются только открытые позиции Binance или Bybit. Закрытые сделки, расширенная история Bybit и баланс доступны в Pro.',
        'Calendar day-by-day view (Pro)': 'Просмотр календаря по дням (Pro)',
        'Choose a specific trading day and review its activity with the Pro plan.': 'Выбирайте конкретный торговый день и просматривайте сделки за него с Pro.',
        'Track your real account equity history across syncs, including changes in total exchange balance.': 'Отслеживайте реальную историю баланса биржи и изменения капитала между синхронизациями.',
        'Select a day to view its trades': 'Выберите день, чтобы посмотреть сделки', 'Best win rate': 'Лучший винрейт', 'No pair data yet': 'Пока нет данных по парам',
        'Loading': 'Загрузка', 'Analyzing your trades...': 'Анализируем ваши сделки…', '✦ EDGE AI': '✦ ИИ-АНАЛИТИКА',
        'Free': 'Бесплатный', 'forever': 'навсегда', 'Manual journal and CSV import': 'Ручной журнал и импорт CSV',
        'Sync open positions': 'Синхронизация открытых позиций', '90 days of trade history': 'История сделок за 90 дней',
        'Continue with Free': 'Продолжить бесплатно', 'Pro · Monthly': 'Pro · на месяц', 'per month': 'в месяц',
        'Everything in Free': 'Все возможности бесплатного тарифа', 'Sync closed trades': 'Синхронизация закрытых сделок',
        'Full, unlimited trade history': 'Полная история сделок без ограничений', 'Balance history and advanced analytics': 'История баланса и расширенная аналитика',
        'Choose monthly': 'Выбрать месячный', 'Save 25%': 'Экономия 25%', 'Pro · Yearly': 'Pro · на год',
        'per year': 'в год', 'Choose yearly': 'Выбрать годовой',
        'Demo plan switch only. Payment processing is not connected yet.': 'Смена тарифа пока работает только в демо-режиме. Приём платежей ещё не подключён.',
        'Close': 'Закрыть', 'TradeLog home': 'На главную TradeLog', 'Chart view': 'Вид графика',
        'Pro: account balance history': 'Pro: история баланса аккаунта', '✦ Best win rate': '✦ Лучший винрейт',
        'Add strategy': 'Добавить стратегию', 'Change strategy': 'Сменить стратегию', 'Remove strategy': 'Удалить стратегию',
        'Choose a setup and optionally attach a TradingView screenshot.': 'Выберите стратегию и при желании добавьте скриншот из TradingView.',
        'Strategy templates': 'Шаблоны стратегий', 'Breakout': 'Пробой', 'Retest': 'Ретест', 'Liquidity Sweep': 'Снятие ликвидности',
        'Trend Reversal': 'Разворот тренда', 'Support & Resistance': 'Поддержка и сопротивление', 'Add TradingView image': 'Добавить изображение из TradingView',
        'Optional · saved on this device': 'Необязательно · хранится на этом устройстве', 'Remove image': 'Удалить изображение',
        'Save strategy': 'Сохранить стратегию', 'Pair': 'Пара', 'Type': 'Тип', 'Exit': 'Выход', 'Page 1 из 1': 'Страница 1 из 1',
        'API connection': 'Подключение API', 'Your trades, automatically in sync. Your funds stay yours.': 'Сделки синхронизируются автоматически. Средства остаются у вас.',
        'Exchange': 'Биржа', 'Binance': 'Binance', 'Bybit': 'Bybit', 'Connection name (optional)': 'Название подключения (необязательно)',
        'My Binance account': 'Мой аккаунт Binance', 'Enter your API key': 'Введите API-ключ', 'Enter your API secret': 'Введите секретный ключ API',
        'API Key': 'API-ключ', 'API Secret': 'Секретный ключ API', 'Read-only access only': 'Только доступ для чтения',
        'Enable read permissions. Keep trading and withdrawals disabled.': 'Включите права на чтение. Не включайте торговлю и вывод средств.',
        'Use read-only permissions only. TradeLog only reads exchange data; it does not need trading or withdrawal access.': 'Используйте только права на чтение. TradeLog только получает данные биржи; права на торговлю и вывод средств ему не нужны.',
        'How to create an API key >': 'Как создать API-ключ >',
        'Open, "your exchange name" api → Create an API key → Create API(new key). Select read-only access and disable trading and withdrawals.': 'Откройте раздел API вашей биржи → создайте новый API-ключ. Выберите права только на чтение и отключите торговлю и вывод средств.',
        'Credentials are sent to the TradeLog server for this sync and are not saved. Use read-only permissions; keep trading and withdrawals disabled.': 'Данные передаются на сервер TradeLog только для синхронизации и не сохраняются. Используйте права только на чтение, отключив торговлю и вывод средств.',
        'Test connection →': 'Проверить подключение →', 'Selected': 'Выбрано', 'Pro': 'Pro', 'CSV files up to 10 MB': 'CSV-файлы размером до 10 МБ',
        'Import complete': 'Импорт завершён', 'Your trades are ready in the journal.': 'Сделки добавлены в журнал.', 'Return to journal': 'Вернуться в журнал',
        'Could not import this file': 'Не удалось импортировать файл', 'Check that it is a supported CSV file and try again.': 'Проверьте, что это поддерживаемый CSV-файл, и попробуйте ещё раз.',
        'Try again': 'Попробовать ещё раз', 'Sign out': 'Выйти', 'English': 'Английский', 'Русский': 'Русский',
        'Your trading journal, organized around your process.': 'Торговый журнал, который помогает держать процесс под контролем.',
        'Frequently asked questions': 'Частые вопросы', 'A focused journal for reviewing your trades and improving your process.': 'Удобный журнал для анализа сделок и улучшения торгового процесса.',
        'Product': 'Продукт', 'Account': 'Аккаунт', 'Get started': 'Начать', 'About TradeLog': 'О TradeLog', 'Settings': 'Настройки',
        'Import CSV': 'Импорт CSV', 'Log a trade': 'Добавить сделку', 'Is CSV import available on the Free plan?': 'Импорт CSV доступен на бесплатном тарифе?',
        'Yes. You can import trades with a CSV file on any plan. Use the template in the Import Trades section to prepare your file.': 'Да. CSV-файл со сделками можно импортировать на любом тарифе. Шаблон можно скачать в разделе импорта сделок.',
        'What exchange data syncs on Free and Pro?': 'Какие данные биржи синхронизируются на Free и Pro?',
        'Free syncs open positions from Binance or Bybit. OKX API sync is a Pro option. Pro also adds closed trade sync, extended Bybit history, account balance snapshots, and advanced analytics.': 'На Free синхронизируются открытые позиции Binance или Bybit. Подключение OKX через API доступно в Pro. Также Pro добавляет синхронизацию закрытых сделок, расширенную историю Bybit, снимки баланса и продвинутую аналитику.',
        'Can TradeLog place trades or withdraw funds?': 'Может ли TradeLog совершать сделки или выводить средства?',
        'No. Create an exchange API key with read-only permissions only. Keep trading and withdrawals disabled.': 'Нет. Создавайте API-ключ только с правами чтения. Торговля и вывод средств должны быть отключены.',
        'How do I connect an exchange?': 'Как подключить биржу?',
        'Open Import Trades, choose Connect via API, select Binance, Bybit, or OKX, then enter your API key and secret with read-only permissions.': 'Откройте импорт сделок, выберите подключение через API, укажите Binance, Bybit или OKX и введите API-ключ и секрет с правами только на чтение.',
        'TradeLog · Dashboard': 'TradeLog · Главная', 'TradeLog · Trade History': 'TradeLog · История сделок',
        'TradeLog · Analytics': 'TradeLog · Аналитика', 'TradeLog · Settings': 'TradeLog · Настройки', 'TradeLog · Import Trades': 'TradeLog · Импорт сделок',
        'Importing Deals': 'Импорт сделок', 'Account menu': 'Меню аккаунта',
        'Line': 'Линия', 'Candles': 'Свечи',
        'Current plan': 'Текущий план', 'Choose monthly': 'Выбрать месяц', 'Choose yearly': 'Выбрать год',
        'Pro · Monthly': 'Pro · месяц', 'Pro · Yearly': 'Pro · год', 'Keep using Free': 'Остаться на Free',
        'Add alert': 'Добавить', 'Coin': 'Монета', 'Price': 'Цена', 'Direction': 'Направление', 'Step': 'Шаг',
        'Above': 'Выше', 'Below': 'Ниже', 'Next:': 'Следующий уровень:', 'step': 'шаг', 'above': 'выше', 'below': 'ниже',
        'Loading notifications…': 'Загружаем уведомления…', 'Notifications': 'Уведомления', 'Clear all': 'Очистить всё',
        'Mark all read': 'Прочитать все', 'Price alerts': 'Ценовые оповещения', 'No notifications yet.': 'Пока нет уведомлений.',
        'No price alerts added yet.': 'Ценовые оповещения ещё не добавлены.', 'Delete alert': 'Удалить оповещение', 'Remove alert': 'Удалить оповещение',
        'Delete notification': 'Удалить уведомление', 'Delete notification?': 'Удалить уведомление?',
        'Clear all notifications?': 'Очистить все уведомления?', 'All notifications will be permanently removed.': 'Все уведомления будут удалены.',
        'This notification will be permanently removed.': 'Это уведомление будет удалено.', 'Delete': 'Удалить', 'Cancel': 'Отмена',
        'Could not load notifications. Reopen the bell to retry.': 'Не удалось загрузить уведомления. Откройте колокольчик ещё раз.',
        'Account sync failed. Check your connection and try again.': 'Не удалось синхронизировать с аккаунтом. Проверь интернет и попробуй снова.',
        'Connection error. Please try again.': 'Ошибка подключения. Попробуйте ещё раз.',
        'OKX API sync is available on Pro. Choose Binance or Bybit for open positions.': 'Синхронизация OKX доступна в Pro. Для открытых позиций выбери Binance или Bybit.',
        'This price alert already exists.': 'Такой алерт уже добавлен.', 'Approx. price': 'Примерная цена',
        'Could not check market prices:': 'Не удалось проверить цены:', 'No live price returned for:': 'Биржа не вернула цену для:',
        'CSV import complete': 'CSV импортирован', 'API sync complete': 'Синхронизация завершена', 'Import could not be completed': 'Не удалось импортировать',
        'The file could not be processed. Check its format and try again.': 'Не удалось обработать файл. Проверьте формат и попробуйте ещё раз.',
        'Check the CSV format and try again.': 'Проверьте формат CSV и попробуйте ещё раз.',
        'Enter a valid number, including a minus sign if needed.': 'Введите корректное число. Для убытка укажите знак минус.',
        'Maximum must be greater than or equal to minimum. For losses, enter a range such as −10 to −1.': 'Максимум должен быть не меньше минимума. Для убытка укажите, например, от −10 до −1.',
        'PayPal checkout will be available after merchant setup.': 'Оплата через PayPal появится после настройки аккаунта продавца.',
        'Connecting to PayPal…': 'Подключаем PayPal…', 'Account balance snapshot saved.': 'Баланс аккаунта сохранён.',
        'Demo account': 'Демо аккаунт'
    }
};

let settingsLanguageObserver = null;

function applySettingsLanguage(language) {
    const lang = language === 'ru' ? 'ru' : 'en';
    document.documentElement.lang = lang;
    const dictionary = SETTINGS_TRANSLATIONS[lang] || {};
    if (document.__tradelogOriginalTitle === undefined) document.__tradelogOriginalTitle = document.title;
    document.title = lang === 'ru'
        ? (dictionary[document.__tradelogOriginalTitle] || document.__tradelogOriginalTitle)
        : document.__tradelogOriginalTitle;
    const englishDictionary = lang === 'en'
        ? Object.entries(SETTINGS_TRANSLATIONS.ru).reduce((translations, [english, russian]) => {
            if (!(russian in translations)) translations[russian] = english;
            return translations;
        }, {})
        : null;
    const root = document.body;
    if (root) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
            acceptNode(node) {
                const parentTag = node.parentElement?.tagName;
                return ['SCRIPT', 'STYLE', 'OPTION', 'TEXTAREA'].includes(parentTag) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT;
            }
        });
        let textNode;
        while ((textNode = walker.nextNode())) {
            if (textNode.__tradelogOriginalText === undefined) textNode.__tradelogOriginalText = textNode.nodeValue;
            const original = textNode.__tradelogOriginalText;
            const trimmed = original.trim().replace(/\s+/g, ' ');
            const translated = lang === 'ru' ? dictionary[trimmed] : englishDictionary?.[trimmed];
            let nextValue = original;
            if (translated) {
                const leading = original.match(/^\s*/)?.[0] || '';
                const trailing = original.match(/\s*$/)?.[0] || '';
                nextValue = `${leading}${translated}${trailing}`;
            }
            if (textNode.nodeValue !== nextValue) textNode.nodeValue = nextValue;
        }
        root.querySelectorAll('input[placeholder], [aria-label], [title]').forEach(el => {
            ['placeholder', 'aria-label', 'title'].forEach(attr => {
                const value = el.getAttribute(attr);
                if (!value) return;
                const cacheKey = `tradelogOriginal${attr.replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`;
                if (el.dataset[cacheKey] === undefined) el.dataset[cacheKey] = value;
                const original = el.dataset[cacheKey];
                const nextValue = lang === 'ru' ? (dictionary[original] || original) : (englishDictionary?.[original] || original);
                if (value !== nextValue) el.setAttribute(attr, nextValue);
            });
        });
        root.querySelectorAll('option').forEach(option => {
            if (option.closest('#edit-time')) return;
            if (option.dataset.tradelogOriginalText === undefined) option.dataset.tradelogOriginalText = option.textContent;
            const original = option.dataset.tradelogOriginalText;
            const translated = lang === 'ru' ? dictionary[original.trim()] : englishDictionary?.[original.trim()];
            const nextValue = translated || original;
            if (option.textContent !== nextValue) option.textContent = nextValue;
        });
        if (!settingsLanguageObserver) {
            let updatePending = false;
            settingsLanguageObserver = new MutationObserver(records => {
                if (!records.some(record => record.addedNodes.length || record.type === 'attributes')) return;
                if (updatePending) return;
                updatePending = true;
                requestAnimationFrame(() => {
                    updatePending = false;
                    applySettingsLanguage(getUserPrefs().language);
                });
            });
            settingsLanguageObserver.observe(root, {
                childList: true,
                subtree: true,
                attributes: true,
                attributeFilter: ['placeholder', 'aria-label', 'title']
            });
        }
    }
    if (location.pathname.toLowerCase().endsWith('/settings.html')) {
        document.querySelectorAll('.main .header h1').forEach(el => { el.textContent = lang === 'ru' ? 'Настройки' : 'Settings'; });
    }
}

function openEditProfile() {
    const formOverlay = document.querySelector('.form-overlay');
    if (!formOverlay) return;

    const prefs = getUserPrefs();
    const nameInput = document.getElementById('name');
    const currencySelect = document.getElementById('edit-currency');
    const timeSelect = document.getElementById('edit-time');
    const languageSelect = document.getElementById('edit-language');

    if (nameInput) nameInput.value = prefs.username;
    if (currencySelect) currencySelect.value = prefs.currency;
    populateTimezoneOptions(timeSelect, prefs.timezone, prefs.language);
    if (languageSelect) languageSelect.value = prefs.language;

    showOverlayElement(formOverlay);
    
}

function closeEditProfile() {
    const formOverlay = document.querySelector('.form-overlay');
    if (!formOverlay) return;
    hideOverlayElement(formOverlay);
}

function saveEditProfile(e) {
    if (e) e.preventDefault();

    const nameInput = document.getElementById('name');
    const currencySelect = document.getElementById('edit-currency');
    const timeSelect = document.getElementById('edit-time');

    const nextPrefs = {
        username: (nameInput?.value || '').trim() || 'Kirill Melnikov',
        currency: currencySelect?.value || 'USD',
        timezone: timeSelect?.value || 'UTC+01:00',
        language: document.getElementById('edit-language')?.value || getUserPrefs().language
    };

    localStorage.setItem(USER_PREFS_KEY, JSON.stringify(nextPrefs));
    renderUserPrefs();
    allTradesCache = [];
    filteredTradesCache = [];
    if (typeof loadStats === 'function') loadStats();
    if (typeof loadPnlChart === 'function') loadPnlChart();
    if (typeof loadBalanceChart === 'function') loadBalanceChart();
    if (typeof loadTrades === 'function') loadTrades();
    if (typeof loadTradeHistoryStats === 'function') loadTradeHistoryStats();
    if (typeof initAnalyticsPage === 'function') initAnalyticsPage();
    closeEditProfile();
}

document.addEventListener('DOMContentLoaded', () => {
    renderUserPrefs();

    const editBtn = document.querySelector('.edit-profile-button, .edit-profile-btn, #edit-profile-btn');
    if (editBtn) {
        editBtn.addEventListener('click', openEditProfile);
    }

    const saveBtn = document.querySelector('.form-btn-save');
    if (saveBtn) {
        saveBtn.addEventListener('click', saveEditProfile);
    }

    const overlay = document.querySelector('.form-overlay');
}); 

function formatMoneyByCurrency(amountUsd, currencyCode) {
    const cfg = CURRENCY_RATES[currencyCode] || CURRENCY_RATES.USD;
    const num = Number(amountUsd);
    if (Number.isNaN(num)) return '';

    const converted = num * cfg.rate;
    const sign = converted < 0 ? '-' : '';
    const absFormatted = Math.abs(converted).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    if (cfg.code === 'USDT') {
        return `${sign}${absFormatted} USDT`;
    }
    return `${sign}${cfg.symbol}${absFormatted}`;
}

function formatSignedMoney(amountUsd, currencyCode) {
    const num = Number(amountUsd) || 0;
    const sign = num >= 0 ? '+' : '-';
    return `${sign}${formatMoneyByCurrency(Math.abs(num), currencyCode)}`;
}

const CURRENCY_RATES = {
    USD: { symbol: '$', rate: 1, code: 'USD' },
    EUR: { symbol: '€', rate: 0.92, code: 'EUR' },
    RUB: { symbol: '₽', rate: 95, code: 'RUB' },
    USDT: { symbol: 'USDT ', rate: 1, code: 'USDT' }
};

function parseTimezoneOffsetHours(tzString) {
    // Ожидает формат вида "UTC+02:00" или "UTC-05:00"
    const match = String(tzString || '').match(/^UTC([+-])(\d{2}):(\d{2})$/);
    if (!match) return 0;
    const sign = match[1] === '-' ? -1 : 1;
    const hours = parseInt(match[2], 10);
    const minutes = parseInt(match[3], 10);
    return sign * (hours + minutes / 60);
}

function formatMoneyByCurrency(amountUsd, currencyCode) {
    const cfg = CURRENCY_RATES[currencyCode] || CURRENCY_RATES.USD;
    const num = Number(amountUsd);
    if (Number.isNaN(num)) return '';

    const converted = num * cfg.rate;
    const sign = converted < 0 ? '-' : '';
    const absFormatted = Math.abs(converted).toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });

    if (cfg.code === 'USDT') {
        return `${sign}${absFormatted} USDT`;
    }
    return `${sign}${cfg.symbol}${absFormatted}`;
}

function formatDateByTimezone(isoUtcString, tzString) {
    const date = new Date(isoUtcString);
    if (Number.isNaN(date.getTime())) return isoUtcString;

    const offsetHours = parseTimezoneOffsetHours(tzString);
    const shifted = new Date(date.getTime() + offsetHours * 60 * 60 * 1000);

    const yyyy = shifted.getUTCFullYear();
    const mm = String(shifted.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(shifted.getUTCDate()).padStart(2, '0');
    const hh = String(shifted.getUTCHours()).padStart(2, '0');
    const min = String(shifted.getUTCMinutes()).padStart(2, '0');

    return `${yyyy}-${mm}-${dd} ${hh}:${min} (${tzString})`;
}

function applyGlobalFormatting() {
    const prefs = getUserPrefs();

    document.querySelectorAll('[data-amount-usd]').forEach((el) => {
        const rawUsd = el.getAttribute('data-amount-usd');
        el.textContent = formatMoneyByCurrency(rawUsd, prefs.currency);
    });

    document.querySelectorAll('[data-utc-date]').forEach((el) => {
        const rawUtc = el.getAttribute('data-utc-date');
        el.textContent = formatDateByTimezone(rawUtc, prefs.timezone);
    });
}
// === ОСНОВНАЯ ИНИЦИАЛИЗАЦИЯ ===
document.addEventListener('DOMContentLoaded', () => {
    applyProLocks();
    scheduleProExpiration();
    if (PRO_STATE.expired) setTimeout(() => openProModal('subscription-expired'), 250);
    initStrategyManager();
    loadStrategyPerformance();
    initAnalyticsPage();
    initTradeAdvancedTools();
    initWelcomeOnboarding();

    const searchInput = document.querySelector('input[placeholder="Search by symbol"]');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            searchQuery = e.target.value.trim();
            applyFilters();
        });
    }

    document.querySelectorAll('.filter-buttons button').forEach((btn) => {
        btn.addEventListener('click', (e) => {
            document.querySelectorAll('.filter-buttons button').forEach((b) => b.classList.remove('active'));
            e.currentTarget.classList.add('active');

            const text = e.currentTarget.textContent.toLowerCase();
            const key = e.currentTarget.dataset.filter;
            if (key) currentFilter = key;
            else if (text.includes('winner') || text.includes('прибыл')) currentFilter = 'winners';
            else if (text.includes('loser') || text.includes('убыт')) currentFilter = 'losers';
            else if (text.includes('long') || text.includes('лонг')) currentFilter = 'long';
            else if (text.includes('short') || text.includes('шорт')) currentFilter = 'short';
            else currentFilter = 'all';

            applyFilters();
        });
    });

    const currentPath = window.location.pathname.split('/').pop() || 'index.html';
    document.querySelectorAll('.sidebar a, nav a').forEach((link) => {
        if (link.getAttribute('href') === currentPath) {
            link.classList.add('is-active');
        } else {
            link.classList.remove('is-active');
        }
    });

    const dropzone = document.querySelector('.import-dropzone');
    const fileInput = document.getElementById('hiddenFileInput');
    if (dropzone && fileInput) {
        dropzone.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', handleFileSelect);
    }
    document.getElementById('download-csv-template')?.addEventListener('click', () => {
        const headers = ['Date', 'Pair', 'Direction', 'Entry Price', 'Exit Price', 'PnL', 'Strategy'];
        const blankRow = headers.map(() => '""').join(',');
        const csv = `\uFEFF${headers.join(',')}\r\n${Array.from({ length: 5 }, () => blankRow).join('\r\n')}`;
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'tradelog-csv-template.csv';
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    });

    if (document.getElementById('total-pnl') || document.querySelector('.trade-data')) {
        loadStats();
    }

    if (document.getElementById('trades-table-body')) {
        loadTrades();
    }

    if (document.getElementById('pnlChart')) {
        loadPnlChart();
    }

    if (document.getElementById('balanceChart') && !document.querySelector('[data-chart-mode]')) {
        loadBalanceChart();
    }

    const loaderOverlay = document.getElementById('page-loader');
    if (loaderOverlay) {
        if (document.documentElement.classList.contains('skip-page-loader')) {
            loaderOverlay.style.display = 'none';
            return;
        }
        if (!document.documentElement.classList.contains('show-page-loader')) {
            loaderOverlay.style.display = 'none';
            return;
        }

        const circle = document.getElementById('loader-progress-circle');
        const percentText = document.getElementById('loader-percent');
        const radius = 48;
        const circumference = 2 * Math.PI * radius;
        circle?.setAttribute('stroke-dasharray', String(circumference));
        circle?.setAttribute('stroke-dashoffset', String(circumference));
        let currentPercent = 0;

        const loadingInterval = setInterval(() => {
            currentPercent += Math.floor(Math.random() * 8) + 3;
            if (currentPercent >= 100) {
                currentPercent = 100;
                clearInterval(loadingInterval);
                setTimeout(() => {
                    loaderOverlay.classList.add('hidden');
                }, 300);
            }

            if (percentText && circle) {
                percentText.textContent = `${currentPercent}%`;
                circle.style.strokeDashoffset = circumference - (currentPercent / 100) * circumference;
            }
        }, 40);
    }
});

async function initWelcomeOnboarding() {
    const overlay = document.getElementById('first-import-welcome');
    let dismissed = false;
    try { dismissed = localStorage.getItem('tradelog_onboarding_dismissed_v1') === 'true'; } catch {}
    if (!overlay || dismissed) return;
    if (Array.isArray(window.apiExchangeTrades) && window.apiExchangeTrades.length) return;
    try {
        const response = await fetch(`${API_BASE_URL}/api/trades`);
        if (response.ok) {
            const data = await response.json();
            const trades = Array.isArray(data) ? data : (data.trades || data.items || []);
            if (trades.length) return;
        }
    } catch {}
    showOverlayElement(overlay);
}

// === АНАЛИТИКА И СТРАТЕГИИ ===
function updateWinLossRing(trades) {
    let wins = 0;
    let losses = 0;

    for (const t of trades) {
        const pnl = Number(t.pnl) || 0;
        if (pnl > 0) wins++;
        else if (pnl < 0) losses++;
    }

    const total = wins + losses;
    const winRate = total > 0 ? (wins / total) * 100 : 0;
    const color = winRate >= 50 ? '#5CE1A6' : '#f87171';

    const ringEl = document.getElementById('win-loss-donut');
    const rateEl = document.getElementById('analytics-win-rate');
    const winsEl = document.getElementById('analytics-wins-count');
    const lossesEl = document.getElementById('analytics-losses-count');

    if (ringEl) {
        ringEl.style.setProperty('--pct', winRate.toFixed(1));
        ringEl.style.setProperty('--ring-color', color);
    }
    if (rateEl) rateEl.textContent = `${winRate.toFixed(1)}%`;
    if (winsEl) winsEl.textContent = String(wins);
    if (lossesEl) lossesEl.textContent = String(losses);
}

function updateRiskControlRing(trades) {
    const ringEl = document.getElementById('risk-score-donut');
    const scoreEl = document.getElementById('risk-score-value');
    const statusEl = document.getElementById('risk-score-status');
    const avgMoveEl = document.getElementById('risk-avg-trade');
    const maxDdEl = document.getElementById('risk-max-drawdown');
    const winRatioEl = document.getElementById('risk-win-ratio');

    if (!Array.isArray(trades) || trades.length === 0) {
        if (ringEl) ringEl.style.setProperty('--pct', 0);
        if (scoreEl) scoreEl.textContent = '0';
        if (statusEl) statusEl.textContent = getUserPrefs().language === 'ru' ? 'Нет данных' : 'No data';
        return;
    }

    let wins = 0;
    let losses = 0;
    let winSum = 0;
    let lossSum = 0;
    let cumPnl = 0;
    let peakPnl = 0;
    let maxDrawdown = 0;
    let movePctSum = 0;
    let movePctCount = 0;

    for (const t of trades) {
        const pnl = Number(t.pnl) || 0;
        cumPnl += pnl;
        if (cumPnl > peakPnl) peakPnl = cumPnl;
        const dd = peakPnl - cumPnl;
        if (dd > maxDrawdown) maxDrawdown = dd;

        if (pnl > 0) {
            wins++;
            winSum += pnl;
        } else if (pnl < 0) {
            losses++;
            lossSum += Math.abs(pnl);
        }

        const entry = Number(t.entry_price) || 0;
        const exit = Number(t.exit_price) || 0;
        if (entry > 0 && exit > 0) {
            movePctSum += Math.abs((exit - entry) / entry) * 100;
            movePctCount++;
        }
    }

    const total = trades.length;
    const winRate = (wins / total) * 100;
    const avgWin = wins > 0 ? winSum / wins : 0;
    const avgLoss = losses > 0 ? lossSum / losses : 0;
    const payoff = avgLoss > 0 ? avgWin / avgLoss : (avgWin > 0 ? 2 : 0);

    const payoffComponent = Math.min(1, payoff / 2) * 30;
    const ddPenalty = peakPnl > 0 ? Math.min(20, (maxDrawdown / peakPnl) * 20) : (maxDrawdown > 0 ? 15 : 0);
    const rawScore = Math.round(Math.max(0, Math.min(100, (winRate * 0.5) + payoffComponent - ddPenalty)));

    const color = rawScore >= 70 ? '#5CE1A6' : (rawScore >= 45 ? '#f59e0b' : '#f87171');
    const russian = getUserPrefs().language === 'ru';
    const statusText = rawScore >= 70
        ? (russian ? 'Отлично' : 'Excellent')
        : (rawScore >= 45 ? (russian ? 'Средне' : 'Moderate') : (russian ? 'Высокий риск' : 'High risk'));

    if (ringEl) {
        ringEl.style.setProperty('--pct', rawScore);
        ringEl.style.setProperty('--ring-color', color);
    }
    if (scoreEl) scoreEl.textContent = String(rawScore);
    if (statusEl) {
        statusEl.textContent = statusText;
        statusEl.style.color = color;
    }

    if (avgMoveEl) avgMoveEl.textContent = `${(movePctCount ? movePctSum / movePctCount : 0).toFixed(1)}%`;
    if (maxDdEl) maxDdEl.textContent = formatMoneyByCurrency(maxDrawdown, getUserPrefs().currency);
    if (winRatioEl) winRatioEl.textContent = `${winRate.toFixed(0)}%`;
}

function buildStrategyStatsFromTrades(trades) {
    if (!Array.isArray(trades)) return [];
    const map = new Map();

    for (const trade of trades) {
        const name = String(trade.strategy ?? '').trim();
        if (!name) continue;
        const pnl = Number(trade.pnl) || 0;

        if (!map.has(name)) {
            map.set(name, { name, wins: 0, losses: 0 });
        }

        const entry = map.get(name);
        if (pnl > 0) entry.wins += 1;
        else if (pnl < 0) entry.losses += 1;
    }

    return Array.from(map.values());
}

function formatTradeCount(count, language = getUserPrefs().language) {
    const value = Number(count) || 0;
    if (language !== 'ru') return `${value} ${value === 1 ? 'trade' : 'trades'}`;
    const mod100 = value % 100;
    const mod10 = value % 10;
    const word = mod100 >= 11 && mod100 <= 14 ? 'сделок' : mod10 === 1 ? 'сделка' : mod10 >= 2 && mod10 <= 4 ? 'сделки' : 'сделок';
    return `${value} ${word}`;
}

function renderStrategyPerformance(setups) {
    const listEl = document.getElementById('setup-list');
    const bestMetaEl = document.getElementById('best-setup-meta');
    if (!listEl) return;

    if (!Array.isArray(setups) || setups.length === 0) {
        listEl.innerHTML = `<p style="color:#6b7280;font-size:13px;padding-left:0;">No setup data yet</p>`;
        if (bestMetaEl) bestMetaEl.textContent = '—';
        return;
    }

    const sorted = [...setups].sort((a, b) => (b.wins + b.losses) - (a.wins + a.losses));

    listEl.innerHTML = sorted.map((item) => {
        const wins = Number(item.wins) || 0;
        const losses = Number(item.losses) || 0;
        const total = wins + losses;
        const winRate = total > 0 ? Math.round((wins / total) * 100) : 0;
        const winPct = total > 0 ? (wins / total) * 100 : 0;

        return `
            <div class="setup-row">
                <div class="setup-name" title="${item.name}">${item.name}</div>
                <div class="setup-trades">${formatTradeCount(total)}</div>
                <div class="setup-bar-track${total > 0 ? ' has-data' : ''}" style="--win-pct:${winPct}%"></div>
                <div class="setup-wr ${winRate === 50 ? 'is-neutral' : winRate < 50 ? 'is-negative' : 'is-positive'}">${winRate}%</div>
            </div>
        `;
    }).join('');

    const best = sorted
        .filter((item) => (item.wins + item.losses) > 0)
        .reduce((currentBest, item) => {
            if (!currentBest) return item;
            const itemWinRate = item.wins / (item.wins + item.losses);
            const bestWinRate = currentBest.wins / (currentBest.wins + currentBest.losses);
            return itemWinRate > bestWinRate ? item : currentBest;
        }, null);

    if (best && bestMetaEl) {
        const bestTotal = best.wins + best.losses;
        const bestWr = bestTotal > 0 ? Math.round((best.wins / bestTotal) * 100) : 0;
        bestMetaEl.textContent = `${best.name} · ${bestWr}% WR`;
    }
}

const STRATEGY_LIBRARY_KEY = 'tradelog_strategy_library_v1';
const TRADE_STRATEGY_OVERRIDES_KEY = 'tradelog_trade_strategy_overrides_v1';

function readTradeStrategyOverrides() {
    try {
        const value = JSON.parse(localStorage.getItem(TRADE_STRATEGY_OVERRIDES_KEY) || '{}');
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    } catch { return {}; }
}

function applyTradeStrategyOverrides(trades) {
    const overrides = readTradeStrategyOverrides();
    const list = Array.isArray(trades) ? trades : [];
    const legacyCounts = new Map();
    list.forEach((trade) => {
        const key = legacyApiTradeKey(trade);
        legacyCounts.set(key, (legacyCounts.get(key) || 0) + 1);
    });
    return list.map((trade) => {
        const stableKey = String(apiTradeKey(trade));
        const legacyKey = legacyApiTradeKey(trade);
        const override = overrides[stableKey] || (legacyCounts.get(legacyKey) === 1 ? overrides[legacyKey] : null);
        return override ? { ...trade, ...override } : trade;
    });
}

function readStrategyLibrary() {
    try {
        const value = JSON.parse(localStorage.getItem(STRATEGY_LIBRARY_KEY) || '[]');
        if (!Array.isArray(value)) return [];
        const seen = new Set();
        return value.filter((item) => {
            const name = String(item?.name || '').trim();
            const normalized = name.toLocaleLowerCase();
            if (!name || seen.has(normalized)) return false;
            seen.add(normalized);
            return true;
        });
    } catch { return []; }
}

function refreshVisibleTradeStrategy(tradeKey, strategyName = '') {
    const normalizeKey = (value) => {
        const key = String(value ?? '');
        try { return decodeURIComponent(key); } catch { return key; }
    };
    const targetKey = normalizeKey(tradeKey);
    document.querySelectorAll('[data-add-strategy-for-trade], [data-view-strategy]').forEach((existingButton) => {
        const cell = existingButton.closest('td');
        const row = existingButton.closest('tr');
        const existingKey = existingButton?.dataset.addStrategyForTrade || existingButton?.dataset.strategyTrade;
        if (!cell || !row || normalizeKey(existingKey) !== targetKey) return;
        const rowKey = encodeURIComponent(targetKey);

        const strategyButton = document.createElement('button');
        if (strategyName) {
            strategyButton.className = 'trade-strategy-tag';
            strategyButton.type = 'button';
            strategyButton.dataset.viewStrategy = encodeURIComponent(strategyName);
            strategyButton.dataset.strategyTrade = rowKey;
            strategyButton.textContent = strategyName;
        } else {
            strategyButton.className = 'trade-strategy-button';
            strategyButton.type = 'button';
            strategyButton.dataset.addStrategyForTrade = rowKey;
            strategyButton.textContent = '+ Add Strategy';
        }
        cell.replaceChildren(strategyButton);

        const actionCell = row.querySelector('.trade-action-cell');
        if (actionCell) {
            actionCell.replaceChildren();
            if (strategyName) {
                const actionButton = document.createElement('button');
                actionButton.className = 'trade-action-button';
                actionButton.type = 'button';
                actionButton.setAttribute('aria-label', 'Strategy actions');
                actionButton.setAttribute('aria-haspopup', 'menu');
                actionButton.dataset.editStrategyForTrade = rowKey;
                actionButton.textContent = '•••';
                actionCell.append(actionButton);
            }
        }
    });
}

function resolveStrategyTradeKey(tradeKey) {
    const requested = String(tradeKey || '');
    const apiTrades = Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : [];
    const allTrades = [...apiTrades, ...(Array.isArray(allTradesCache) ? allTradesCache : [])];
    const exact = allTrades.find((trade) => String(apiTradeKey(trade)) === requested);
    if (exact) return String(apiTradeKey(exact));

    const legacyMatches = new Map();
    allTrades.forEach((trade) => {
        const candidate = String(apiTradeKey(trade));
        if (legacyApiTradeKey(trade) === requested) legacyMatches.set(candidate, trade);
    });
    return legacyMatches.size === 1 ? legacyMatches.keys().next().value : requested;
}

function findStoredTradeByStrategyKey(tradeKey) {
    const targetKey = String(tradeKey || '');
    return (Array.isArray(allTradesCache) ? allTradesCache : []).find((trade) =>
        !trade.external_id && trade.id !== undefined && String(apiTradeKey(trade)) === targetKey
    ) || null;
}

async function persistStoredTradeStrategy(trade, strategyName) {
    const response = await fetch(`${API_BASE_URL}/api/trades/${encodeURIComponent(String(trade.id))}/strategy`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ strategy: strategyName || '' })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.detail || `Could not save strategy (HTTP ${response.status})`);
    return data;
}

async function assignStrategyToTrade(tradeKey, strategy, image) {
    if (!strategy || !tradeKey) return false;
    const resolvedTradeKey = resolveStrategyTradeKey(tradeKey);
    const apiTrades = Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : [];
    const apiIndex = apiTrades.findIndex((trade) => String(apiTradeKey(trade)) === resolvedTradeKey);
    const storedTrade = apiIndex < 0 ? findStoredTradeByStrategyKey(resolvedTradeKey) : null;
    if (storedTrade) {
        try {
            await persistStoredTradeStrategy(storedTrade, strategy.name);
        } catch (error) {
            console.error('Could not persist imported trade strategy:', error);
            return false;
        }
    }

    const overrides = readTradeStrategyOverrides();
    const existing = overrides[resolvedTradeKey] || {};
    overrides[resolvedTradeKey] = {
        ...existing,
        strategy: strategy.name,
        strategy_id: strategy.id,
        strategy_cleared: false,
        ...(image === undefined ? {} : { strategy_image: image })
    };
    // Keep an alias for the key used by the rendered row. Older cached API
    // trade rows can still carry a legacy key until the next successful sync.
    if (resolvedTradeKey !== String(tradeKey)) overrides[String(tradeKey)] = overrides[resolvedTradeKey];
    let overrideSaved = Boolean(storedTrade);
    try {
        localStorage.setItem(TRADE_STRATEGY_OVERRIDES_KEY, JSON.stringify(overrides));
        overrideSaved = true;
    } catch {}

    if (window.hasActiveApiTrades) {
        if (apiIndex < 0) {
            // The row may have been rendered from a stale cached API response.
            // Keep the override and update that row now instead of reporting a
            // failed save that only appears successful after a page reload.
            refreshVisibleTradeStrategy(tradeKey, strategy.name);
            return overrideSaved;
        }
        const updated = [...apiTrades];
        updated[apiIndex] = { ...updated[apiIndex], ...overrides[resolvedTradeKey] };
        window.apiExchangeTrades = updated;
        try {
            localStorage.setItem('tradelog_api_exchange_trades_v1', JSON.stringify(updated));
            overrideSaved = true;
        } catch {}
        saveActiveTradeSource('api');
        if (typeof window.renderApiTradesForRange === 'function') window.renderApiTradesForRange();
        else if (typeof window.renderApiTradesTable === 'function') window.renderApiTradesTable();
        refreshVisibleTradeStrategy(tradeKey, strategy.name);
        if (resolvedTradeKey !== String(tradeKey)) refreshVisibleTradeStrategy(resolvedTradeKey, strategy.name);
        return overrideSaved;
    }

    const hasTrade = allTradesCache.some((trade) => String(apiTradeKey(trade)) === resolvedTradeKey);
    if (!hasTrade) {
        try { localStorage.setItem(TRADE_STRATEGY_OVERRIDES_KEY, JSON.stringify(overrides)); } catch {}
        refreshVisibleTradeStrategy(tradeKey, strategy.name);
        return overrideSaved;
    }
    allTradesCache = allTradesCache.map((trade) => String(apiTradeKey(trade)) === resolvedTradeKey
        ? { ...trade, ...overrides[resolvedTradeKey] }
        : trade);
    filteredTradesCache = filteredTradesCache.map((trade) => String(apiTradeKey(trade)) === resolvedTradeKey
        ? { ...trade, ...overrides[resolvedTradeKey] }
        : trade);
    loadTrades();
    if (typeof loadStats === 'function') loadStats();
    refreshVisibleTradeStrategy(tradeKey, strategy.name);
    if (resolvedTradeKey !== String(tradeKey)) refreshVisibleTradeStrategy(resolvedTradeKey, strategy.name);
    return overrideSaved;
}

async function clearStrategyFromTrade(tradeKey) {
    if (!tradeKey) return;
    const resolvedTradeKey = resolveStrategyTradeKey(tradeKey);
    const apiTrades = Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : [];
    const apiIndex = apiTrades.findIndex((trade) => String(apiTradeKey(trade)) === resolvedTradeKey);
    const storedTrade = apiIndex < 0 ? findStoredTradeByStrategyKey(resolvedTradeKey) : null;
    if (storedTrade) {
        try {
            await persistStoredTradeStrategy(storedTrade, '');
        } catch (error) {
            console.error('Could not clear imported trade strategy:', error);
            return false;
        }
    }

    const overrides = readTradeStrategyOverrides();
    overrides[resolvedTradeKey] = { ...(overrides[resolvedTradeKey] || {}), strategy: '', strategy_id: '', strategy_image: '', strategy_cleared: true };
    if (resolvedTradeKey !== String(tradeKey)) overrides[String(tradeKey)] = overrides[resolvedTradeKey];
    try { localStorage.setItem(TRADE_STRATEGY_OVERRIDES_KEY, JSON.stringify(overrides)); } catch {}

    if (window.hasActiveApiTrades && apiIndex < 0) {
        refreshVisibleTradeStrategy(tradeKey);
        return true;
    }
    if (window.hasActiveApiTrades) {
        const updated = [...apiTrades];
        updated[apiIndex] = { ...updated[apiIndex], ...overrides[resolvedTradeKey] };
        window.apiExchangeTrades = updated;
        try { localStorage.setItem('tradelog_api_exchange_trades_v1', JSON.stringify(updated)); } catch {}
        saveActiveTradeSource('api');
        if (typeof window.renderApiTradesForRange === 'function') window.renderApiTradesForRange();
        else if (typeof window.renderApiTradesTable === 'function') window.renderApiTradesTable();
        refreshVisibleTradeStrategy(tradeKey);
        if (resolvedTradeKey !== String(tradeKey)) refreshVisibleTradeStrategy(resolvedTradeKey);
        return true;
    }

    allTradesCache = allTradesCache.map((trade) => String(apiTradeKey(trade)) === resolvedTradeKey
        ? { ...trade, ...overrides[resolvedTradeKey] }
        : trade);
    filteredTradesCache = filteredTradesCache.map((trade) => String(apiTradeKey(trade)) === resolvedTradeKey
        ? { ...trade, ...overrides[resolvedTradeKey] }
        : trade);
    loadTrades();
    if (typeof loadStats === 'function') loadStats();
    refreshVisibleTradeStrategy(tradeKey);
    if (resolvedTradeKey !== String(tradeKey)) refreshVisibleTradeStrategy(resolvedTradeKey);
    return true;
}

window.migrateLegacyStrategyAssignments = () => {
    const trades = Array.isArray(window.apiExchangeTrades) ? dedupeApiTrades(window.apiExchangeTrades) : [];
    const overrides = readTradeStrategyOverrides();
    const groups = new Map();
    trades.forEach((trade, index) => {
        const key = legacyApiTradeKey(trade);
        const rows = groups.get(key) || [];
        rows.push({ trade, index, stableKey: String(apiTradeKey(trade)) });
        groups.set(key, rows);
    });

    let changed = trades.length !== (Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades.length : 0);
    for (const [legacyKey, rows] of groups) {
        const legacyOverride = overrides[legacyKey];
        if (rows.length < 2 || !legacyOverride) continue;
        const hasStableOverride = rows.some(({ stableKey }) => stableKey !== legacyKey && Object.prototype.hasOwnProperty.call(overrides, stableKey));
        const target = hasStableOverride
            ? rows.find(({ stableKey }) => stableKey !== legacyKey && Object.prototype.hasOwnProperty.call(overrides, stableKey))
            : rows[0];

        if (!hasStableOverride && target) overrides[target.stableKey] = legacyOverride;
        rows.forEach(({ trade, index, stableKey }) => {
            if (stableKey === target?.stableKey) {
                trades[index] = { ...trade, ...overrides[stableKey] };
                return;
            }
            if (!legacyOverride.strategy || trade.strategy !== legacyOverride.strategy) return;
            const cleared = { strategy: '', strategy_id: '', strategy_image: '', strategy_cleared: true };
            overrides[stableKey] = cleared;
            trades[index] = { ...trade, ...cleared };
            changed = true;
        });
        if (target?.stableKey !== legacyKey) delete overrides[legacyKey];
        changed = true;
    }

    if (changed) {
        window.apiExchangeTrades = trades;
        try {
            localStorage.setItem(TRADE_STRATEGY_OVERRIDES_KEY, JSON.stringify(overrides));
            localStorage.setItem('tradelog_api_exchange_trades_v1', JSON.stringify(trades));
        } catch {}
    }
};

function compressStrategyImage(file) {
    return new Promise((resolve, reject) => {
        if (!file || !file.type.startsWith('image/')) return reject(new Error('Choose an image file.'));
        if (file.size > 12 * 1024 * 1024) return reject(new Error('Image must be 12 MB or smaller.'));
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('Could not read the image.'));
        reader.onload = () => {
            const image = new Image();
            image.onerror = () => reject(new Error('Could not open the image.'));
            image.onload = () => {
                const scale = Math.min(1, 1400 / Math.max(image.naturalWidth, image.naturalHeight));
                const canvas = document.createElement('canvas');
                canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
                canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
                canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
                resolve(canvas.toDataURL('image/jpeg', 0.78));
            };
            image.src = String(reader.result);
        };
        reader.readAsDataURL(file);
    });
}

function showStrategyOverview(strategyName, tradeKey) {
    let overlay = document.getElementById('strategy-overview-overlay');
    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'strategy-overview-overlay';
        overlay.className = 'strategy-overview-overlay';
        overlay.hidden = true;
        overlay.innerHTML = '<section class="strategy-overview-card" role="dialog" aria-modal="true" aria-labelledby="strategy-overview-title"><button type="button" class="strategy-manager-close" data-close-strategy-overview aria-label="Close">&times;</button><p class="strategy-manager-eyebrow">STRATEGY OVERVIEW</p><h2 id="strategy-overview-title"></h2><div class="strategy-overview-image"></div><div class="strategy-overview-metrics"></div><div class="strategy-overview-actions"><button type="button" class="strategy-cancel-button" data-overview-edit-strategy>Change strategy</button><button type="button" class="strategy-overview-remove" data-overview-remove-strategy>Remove strategy</button></div></section>';
        document.body.append(overlay);
        overlay.addEventListener('click', (event) => {
            if (event.target.closest('[data-close-strategy-overview]')) hideOverlayElement(overlay);
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !overlay.hidden) hideOverlayElement(overlay);
        });
    }

    const apiTrades = window.hasActiveApiTrades ? (window.apiExchangeTrades || []) : [];
    const sourceTrades = apiTrades.length ? apiTrades : allTradesCache;
    const trades = sourceTrades.filter((trade) => trade.strategy === strategyName);
    const selectedTrade = trades.find((trade) => String(apiTradeKey(trade)) === tradeKey)
        || sourceTrades.find((trade) => String(apiTradeKey(trade)) === tradeKey);
    const wins = trades.filter((trade) => Number(trade.pnl) > 0).length;
    const losses = trades.filter((trade) => Number(trade.pnl) < 0).length;
    const totalPnl = trades.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
    const total = wins + losses;

    overlay.querySelector('#strategy-overview-title').textContent = strategyName;
    const overviewEdit = overlay.querySelector('[data-overview-edit-strategy]');
    const overviewRemove = overlay.querySelector('[data-overview-remove-strategy]');
    const russian = getUserPrefs().language === 'ru';
    if (overviewEdit) {
        overviewEdit.dataset.overviewEditStrategy = encodeURIComponent(tradeKey);
        overviewEdit.textContent = russian ? 'Сменить стратегию' : 'Change strategy';
    }
    if (overviewRemove) {
        overviewRemove.dataset.overviewRemoveStrategy = encodeURIComponent(tradeKey);
        overviewRemove.textContent = russian ? 'Удалить стратегию' : 'Remove strategy';
    }
    const imageHost = overlay.querySelector('.strategy-overview-image');
    imageHost.replaceChildren();
    if (selectedTrade?.strategy_image) {
        const image = document.createElement('img');
        image.src = selectedTrade.strategy_image;
        image.alt = `${strategyName} screenshot for this trade`;
        imageHost.append(image);
    } else {
        const empty = document.createElement('p');
        empty.textContent = 'No TradingView screenshot attached to this trade.';
        imageHost.append(empty);
    }

    const metrics = overlay.querySelector('.strategy-overview-metrics');
    metrics.replaceChildren();
    const items = [
        ['Win rate', `${total ? Math.round((wins / total) * 100) : 0}%`],
        ['Trades', String(trades.length)],
        ['Wins / losses', `${wins} / ${losses}`],
        ['Total PnL', formatMoneyByCurrency(totalPnl, getUserPrefs().currency)]
    ];
    items.forEach(([label, value]) => {
        const item = document.createElement('div');
        item.className = 'strategy-overview-metric';
        const labelEl = document.createElement('span');
        labelEl.textContent = label;
        const valueEl = document.createElement('strong');
        valueEl.textContent = value;
        item.append(labelEl, valueEl);
        metrics.append(item);
    });
    showOverlayElement(overlay);
}

function initStrategyManager() {
    const overlay = document.getElementById('strategy-manager-overlay');
    if (!overlay) return;
    if (window.__tradelogStrategyManagerInitialized || overlay.dataset.initialized === 'true') return;
    window.__tradelogStrategyManagerInitialized = true;
    overlay.dataset.initialized = 'true';
    let selectedPreset = 'SMC';
    let selectedImage = '';
    let imageTouched = false;
    let editingTrade = false;
    let closeAfterSaveTimer = null;
    const imageInput = document.getElementById('strategy-chart-image');
    const imagePreview = document.getElementById('strategy-image-preview');
    const removeImageButton = document.getElementById('strategy-image-remove');
    const status = document.getElementById('strategy-manager-status');
    const saveButton = document.getElementById('save-strategy-button');
    let targetTradeKey = '';
    let activeStrategyActionKey = '';
    let strategyActionsMenu = document.getElementById('trade-strategy-actions-menu');
    if (!strategyActionsMenu) {
        strategyActionsMenu = document.createElement('div');
        strategyActionsMenu.id = 'trade-strategy-actions-menu';
        strategyActionsMenu.className = 'trade-strategy-actions-menu';
        strategyActionsMenu.setAttribute('role', 'menu');
        strategyActionsMenu.hidden = true;
        strategyActionsMenu.innerHTML = '<button type="button" role="menuitem" data-strategy-menu-action="edit">Edit strategy</button><button type="button" role="menuitem" data-strategy-menu-action="remove">Remove strategy</button>';
        document.body.append(strategyActionsMenu);
    }
    const closeStrategyActionsMenu = () => {
        strategyActionsMenu.hidden = true;
        activeStrategyActionKey = '';
    };
    const openStrategyActionsMenu = (button, tradeKey) => {
        if (!button || !tradeKey) return;
        const rect = button.getBoundingClientRect();
        activeStrategyActionKey = tradeKey;
        strategyActionsMenu.hidden = false;
        strategyActionsMenu.style.top = `${Math.max(8, Math.min(rect.bottom + 6, window.innerHeight - strategyActionsMenu.offsetHeight - 8))}px`;
        strategyActionsMenu.style.left = `${Math.max(8, Math.min(rect.right - strategyActionsMenu.offsetWidth, window.innerWidth - strategyActionsMenu.offsetWidth - 8))}px`;
    };

    const setStatus = (message, isError = false) => {
        if (!status) return;
        status.textContent = message;
        status.style.color = isError ? '#f87171' : '#98a5af';
    };
    const renderSelectedImage = () => {
        if (imagePreview) {
            imagePreview.replaceChildren();
            if (selectedImage) {
                const image = document.createElement('img');
                image.src = selectedImage;
                image.alt = `${selectedPreset} TradingView reference`;
                imagePreview.append(image);
                if (removeImageButton) imagePreview.append(removeImageButton);
            }
            imagePreview.hidden = !selectedImage;
        }
        if (removeImageButton) removeImageButton.hidden = !selectedImage;
    };
    const close = () => {
        if (closeAfterSaveTimer) {
            clearTimeout(closeAfterSaveTimer);
            closeAfterSaveTimer = null;
        }
        if (saveButton) saveButton.disabled = false;
        hideOverlayElement(overlay);
        setStatus('');
    };
    const closeAfterSave = (message) => {
        setStatus(message);
        if (saveButton) saveButton.disabled = true;
        closeAfterSaveTimer = setTimeout(close, 650);
    };
    const open = (tradeKey = '', edit = false) => {
        if (closeAfterSaveTimer) {
            clearTimeout(closeAfterSaveTimer);
            closeAfterSaveTimer = null;
        }
        targetTradeKey = tradeKey;
        const targetTrade = (window.apiExchangeTrades || []).find((trade) => String(apiTradeKey(trade)) === tradeKey)
            || allTradesCache.find((trade) => String(apiTradeKey(trade)) === tradeKey);
        editingTrade = edit;
        selectedPreset = edit && targetTrade?.strategy ? targetTrade.strategy : 'SMC';
        selectedImage = targetTrade?.strategy_image || '';
        imageTouched = false;
        if (saveButton) saveButton.disabled = false;
        const title = document.getElementById('strategy-manager-title');
        if (saveButton) saveButton.textContent = edit ? 'Save changes' : 'Save strategy';
        if (title) title.textContent = edit ? 'Edit strategy' : 'Add strategy';
        if (imageInput) imageInput.value = '';
        renderSelectedImage();
        showOverlayElement(overlay);
        overlay.querySelectorAll('[data-strategy-preset]').forEach((chip) => {
            chip.classList.toggle('is-selected', chip.dataset.strategyPreset === selectedPreset);
        });
        setStatus('');
    };

    window.refreshStrategyManagerUI = () => {
        // Per-trade strategy controls are rendered on every synced trade row.
    };
    window.refreshStrategyManagerUI();

    document.addEventListener('click', (event) => {
        const menuAction = event.target.closest('[data-strategy-menu-action]');
        if (menuAction && strategyActionsMenu.contains(menuAction)) {
            event.preventDefault();
            const tradeKey = activeStrategyActionKey;
            const action = menuAction.dataset.strategyMenuAction;
            closeStrategyActionsMenu();
            if (action === 'edit' && tradeKey) open(tradeKey, true);
            if (action === 'remove' && tradeKey) {
                clearStrategyFromTrade(tradeKey).then((cleared) => {
                    if (cleared === false) {
                        open(tradeKey, true);
                        setStatus('Could not remove the strategy. Please try again.', true);
                    }
                });
            }
            return;
        }
        const overviewEdit = event.target.closest('[data-overview-edit-strategy]');
        if (overviewEdit) {
            event.preventDefault();
            const tradeKey = decodeURIComponent(overviewEdit.dataset.overviewEditStrategy || '');
            hideOverlayElement(document.getElementById('strategy-overview-overlay'));
            if (tradeKey) open(tradeKey, true);
            return;
        }
        const overviewRemove = event.target.closest('[data-overview-remove-strategy]');
        if (overviewRemove) {
            event.preventDefault();
            const tradeKey = decodeURIComponent(overviewRemove.dataset.overviewRemoveStrategy || '');
            hideOverlayElement(document.getElementById('strategy-overview-overlay'));
            if (tradeKey) {
                clearStrategyFromTrade(tradeKey).then((cleared) => {
                    if (cleared === false) {
                        open(tradeKey, true);
                        setStatus('Could not remove the strategy. Please try again.', true);
                    }
                });
            }
            return;
        }
        const strategyActionsButton = event.target.closest('[data-edit-strategy-for-trade]');
        if (strategyActionsButton) {
            event.preventDefault();
            event.stopPropagation();
            const tradeKey = decodeURIComponent(strategyActionsButton.dataset.editStrategyForTrade || '');
            if (strategyActionsMenu.hidden || activeStrategyActionKey !== tradeKey) {
                openStrategyActionsMenu(strategyActionsButton, tradeKey);
            } else {
                closeStrategyActionsMenu();
            }
            return;
        }
        if (!strategyActionsMenu.hidden && !strategyActionsMenu.contains(event.target)) closeStrategyActionsMenu();
        const viewStrategyButton = event.target.closest('[data-view-strategy]');
        if (viewStrategyButton) {
            event.preventDefault();
            showStrategyOverview(
                decodeURIComponent(viewStrategyButton.dataset.viewStrategy || ''),
                decodeURIComponent(viewStrategyButton.dataset.strategyTrade || '')
            );
            return;
        }
        const tradeStrategyButton = event.target.closest('[data-add-strategy-for-trade]');
        if (tradeStrategyButton) {
            event.preventDefault();
            open(decodeURIComponent(tradeStrategyButton.dataset.addStrategyForTrade || ''));
            return;
        }
        if (event.target.closest('[data-close-strategy-manager]')) {
            close();
            return;
        }
        const presetChip = event.target.closest('[data-strategy-preset]');
        if (presetChip && overlay.contains(presetChip)) {
            const preset = presetChip.dataset.strategyPreset;
            // In add mode a preset must always remain selected; toggling the
            // default SMC chip off made Save treat a new assignment as removal.
            selectedPreset = editingTrade && selectedPreset === preset ? '' : preset;
            overlay.querySelectorAll('[data-strategy-preset]').forEach((chip) => {
                chip.classList.toggle('is-selected', chip.dataset.strategyPreset === selectedPreset);
            });
            setStatus('');
            return;
        }
    });

    imageInput?.addEventListener('change', async () => {
        const file = imageInput.files?.[0];
        if (!file) return;
        setStatus('Preparing image…');
        try {
            selectedImage = await compressStrategyImage(file);
            imageTouched = true;
            renderSelectedImage();
            setStatus('TradingView image attached.');
        } catch (error) {
            setStatus(error.message || 'Could not attach the image.', true);
        }
    });

    removeImageButton?.addEventListener('click', () => {
        selectedImage = '';
        imageTouched = true;
        if (imageInput) imageInput.value = '';
        renderSelectedImage();
        setStatus('Image removed. Save to apply the change.');
    });

    saveButton?.addEventListener('click', async (event) => {
        if (saveButton.disabled) return;
        event.stopImmediatePropagation();
        saveButton.disabled = true;
        if (!targetTradeKey) {
            setStatus('Could not identify the selected trade. Close this window and open Add Strategy from that trade again.', true);
            saveButton.disabled = false;
            return;
        }
        if (!selectedPreset) {
            const cleared = await clearStrategyFromTrade(targetTradeKey);
            if (cleared === false) {
                setStatus('Could not remove the strategy. Please try again.', true);
                saveButton.disabled = false;
                return;
            }
            closeAfterSave('Strategy removed from this trade.');
            return;
        }
        const library = readStrategyLibrary();
        const duplicate = library.find((item) => String(item.name || '').toLowerCase() === selectedPreset.toLowerCase());
        const strategy = duplicate || { id: `strategy_${Date.now()}`, name: selectedPreset, createdAt: new Date().toISOString() };
        if (!duplicate) {
            library.push(strategy);
            try { localStorage.setItem(STRATEGY_LIBRARY_KEY, JSON.stringify(library)); } catch (error) {
                // Applying a preset to a trade does not depend on the optional
                // strategy library cache being writable.
                console.warn('Could not update the strategy library cache:', error);
            }
        }
        const assigned = await assignStrategyToTrade(targetTradeKey, strategy, imageTouched ? selectedImage : undefined);
        if (!assigned) {
            setStatus('Could not save the strategy for this trade. Reload the page and try again.', true);
            saveButton.disabled = false;
            return;
        }
        closeAfterSave(editingTrade ? `${strategy.name} updated for this trade.` : `${strategy.name} applied to this trade.`);
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !overlay.hidden) close();
    });
}

let analyticsPnlChartInstance = null;

async function renderAnalyticsPnlChart() {
    const canvas = document.getElementById('analytics-pnl-chart');
    if (!canvas || typeof Chart === 'undefined') return;

    try {
        const res = await fetch(`${API_BASE_URL}/api/pnl-chart`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();

        const chartTheme = getPnlChartTheme();
        const labels = (data.labels || data.dates || []).map((label) => formatChartDate(label));
        const values = data.values || data.pnl || [];
        const totalPnl = Number(data.total_pnl ?? values[values.length - 1] ?? 0);

        const badge = document.getElementById('analytics-pnl-badge');
        if (badge) {
            const isPos = totalPnl >= 0;
            const formatted = Math.abs(totalPnl).toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2
            });
            badge.textContent = `${isPos ? '+$' : '-$'}${formatted}`;
            badge.style.color = isPos ? chartTheme.up : chartTheme.down;
            badge.classList.toggle('negative', !isPos);
        }

        if (analyticsPnlChartInstance) {
            analyticsPnlChartInstance.destroy();
        }

        const ctx = canvas.getContext('2d');
        analyticsPnlChartInstance = new Chart(ctx, {
            type: 'line',
            data: {
                labels,
                datasets: [{
                    label: 'Cumulative PnL',
                    data: values,
                    borderColor: totalPnl < 0 ? chartTheme.down : chartTheme.up,
                    segment: { borderColor: cumulativeTrendSegmentColor },
                    borderWidth: 2.5,
                    tension: 0.45,
                    fill: false,
                    pointRadius: 0,
                    pointHoverRadius: 5,
                    pointBackgroundColor: '#0b111e',
                    pointBorderColor: totalPnl < 0 ? chartTheme.down : chartTheme.up,
                    pointBorderWidth: 2
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                layout: { padding: { left: 10, right: 6 } },
                plugins: { legend: { display: false } },
                scales: {
                    x: {
                        grid: { display: false },
                        border: { display: false },
                        offset: true,
                        ticks: { color: chartTheme.axis, font: { size: 11 }, maxTicksLimit: 6, maxRotation: 0, minRotation: 0, padding: 12 }
                    },
                    y: {
                        border: { display: false },
                        grid: { color: chartTheme.grid },
                        ticks: {
                            color: chartTheme.axis,
                            font: { size: 11 },
                            maxTicksLimit: 4,
                            callback: (val) => formatCompactUsd(val)
                        }
                    }
                }
            }
        });
    } catch (err) {
        console.error('renderAnalyticsPnlChart error:', err);
    }
}

function renderAnalyticsWinLoss(trades) {
    let wins = 0;
    let losses = 0;

    for (const t of trades) {
        const pnl = Number(t.pnl) || 0;
        if (pnl > 0) wins++;
        else if (pnl < 0) losses++;
    }

    const total = wins + losses;
    const winRate = total > 0 ? ((wins / total) * 100).toFixed(1) : '0.0';

    const winRateEl = document.getElementById('analytics-win-rate');
    const winsEl = document.getElementById('analytics-wins-count');
    const lossesEl = document.getElementById('analytics-losses-count');
    const donutEl = document.getElementById('win-loss-donut');

    if (winRateEl) winRateEl.textContent = `${winRate}%`;
    if (winsEl) winsEl.textContent = String(wins);
    if (lossesEl) lossesEl.textContent = String(losses);

    if (donutEl) {
        const winDeg = total > 0 ? (wins / total) * 360 : 0;
        donutEl.style.setProperty('--pct', String(total ? (wins / total) * 100 : 0));
        donutEl.style.setProperty('--ring-color', '#5CE1A6');
        donutEl.style.background = `conic-gradient(#5CE1A6 0deg ${winDeg}deg, #253039 ${winDeg}deg 360deg)`;
    }
}

const COIN_ICON_ALIASES = new Map([
    ['XBT', 'BTC'], ['WBTC', 'BTC'], ['WETH', 'ETH'], ['POL', 'MATIC'], ['BCC', 'BCH']
]);

function getBaseAsset(pair) {
    const raw = String(pair || '').toUpperCase().split(/[\/_-]/)[0].replace(/\d+$/, '');
    if (raw !== String(pair || '').toUpperCase()) return normalizeCoinIconSymbol(raw);
    const symbol = String(pair || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const quotes = ['USDT', 'USDC', 'BUSD', 'FDUSD', 'USDE', 'USD', 'PERP', 'BTC', 'ETH'];
    const quote = quotes.find(suffix => symbol.endsWith(suffix) && symbol.length > suffix.length);
    return normalizeCoinIconSymbol(quote ? symbol.slice(0, -quote.length) : symbol);
}

function normalizeCoinIconSymbol(symbol) {
    const base = String(symbol || '').replace(/^(?:1000000|10000|1000)(?=[A-Z])/, '');
    return COIN_ICON_ALIASES.get(base) || base;
}

const coinLogoBoundsCache = new Map();

function centerCoinLogoArtwork(image) {
    const container = image?.parentElement;
    if (!container) return;
    const finish = (offset) => {
        if (offset) {
            image.style.setProperty('--coin-art-offset-x', `${offset.x}px`);
            image.style.setProperty('--coin-art-offset-y', `${offset.y}px`);
        }
        container.classList.add('has-logo');
    };

    const source = image.currentSrc || image.src;
    if (coinLogoBoundsCache.has(source)) {
        finish(coinLogoBoundsCache.get(source));
        return;
    }

    try {
        const size = 64;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        if (!context) return finish(null);
        const naturalWidth = image.naturalWidth || size;
        const naturalHeight = image.naturalHeight || size;
        const scale = Math.min(size / naturalWidth, size / naturalHeight);
        const drawWidth = naturalWidth * scale;
        const drawHeight = naturalHeight * scale;
        context.drawImage(image, (size - drawWidth) / 2, (size - drawHeight) / 2, drawWidth, drawHeight);

        const pixels = context.getImageData(0, 0, size, size).data;
        let minX = size, minY = size, maxX = -1, maxY = -1;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                if (pixels[(y * size + x) * 4 + 3] < 16) continue;
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
        }
        const offset = maxX < 0 ? null : {
            x: ((size - 1) / 2 - (minX + maxX) / 2) * ((image.clientWidth || 40) / size),
            y: ((size - 1) / 2 - (minY + maxY) / 2) * ((image.clientHeight || 40) / size)
        };
        coinLogoBoundsCache.set(source, offset);
        finish(offset);
    } catch {
        // Keep the asset usable in browsers that block canvas inspection.
        finish(null);
    }
}
window.centerCoinLogoArtwork = centerCoinLogoArtwork;

function formatTradingPair(pair) {
    const text = String(pair || '').toUpperCase();
    const parts = text.split(/[\/_-]/).filter(Boolean);
    if (parts.length > 1) return `${parts[0]} / ${parts[1]}`;
    const symbol = text.replace(/[^A-Z0-9]/g, '');
    const quote = ['USDT', 'USDC', 'BUSD', 'FDUSD', 'USD', 'BTC', 'ETH'].find(suffix => symbol.endsWith(suffix) && symbol.length > suffix.length);
    return quote ? `${symbol.slice(0, -quote.length)} / ${quote}` : text;
}

function coinIconMarkup(pair, extraClass = '') {
    const asset = getBaseAsset(pair);
    const fallback = asset.match(/[A-Z]/)?.[0] || '?';
    const hasReviewedLocalLogo = ['BRETT', 'FARTCOIN', 'INIT'].includes(asset);
    const logoUrl = hasReviewedLocalLogo
        ? `../img/coins/monochrome/${asset.toLowerCase()}.png`
        : `../img/coins/catalogue/${asset}.svg`;
    const image = `<img src="${logoUrl}" alt="${asset} logo" loading="lazy" onload="window.centerCoinLogoArtwork(this)" onerror="this.onerror=null;this.parentElement.classList.remove('has-logo');this.remove()">`;
    const logoClass = ['NEAR', 'SUI', 'GRAM', 'PEPE', 'AIN', 'BRETT'].includes(asset) ? ` coin-icon--${asset.toLowerCase()}` : '';
    return `<span class="coin-icon ${extraClass}${logoClass}" title="${asset}">${image}<span class="coin-icon-fallback">${fallback}</span></span>`;
}

function formatChartDate(value, includeYear = activeDateRange === 'all') {
    const date = value instanceof Date ? value : new Date(value);
    const locale = getUserPrefs().language === 'ru' ? 'ru-RU' : 'en-GB';
    return Number.isNaN(date.getTime()) ? '—' : new Intl.DateTimeFormat(locale, {
        day: 'numeric', month: 'short', ...(includeYear ? { year: 'numeric' } : {})
    }).format(date);
}

function formatBalanceAxisDate(value, timezone, includeYear = false) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const shifted = new Date(date.getTime() + parseTimezoneOffsetHours(timezone) * 3600000);
    const locale = getUserPrefs().language === 'ru' ? 'ru-RU' : 'en-GB';
    return new Intl.DateTimeFormat(locale, {
        day: 'numeric', month: 'short', ...(includeYear ? { year: 'numeric' } : {}), timeZone: 'UTC'
    }).format(shifted);
}

function formatBalanceAxisTime(value, timezone) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const shifted = new Date(date.getTime() + parseTimezoneOffsetHours(timezone) * 3600000);
    return new Intl.DateTimeFormat('en-GB', {
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'UTC'
    }).format(shifted);
}

function formatBalanceAxisDateTime(value, timezone) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const shifted = new Date(date.getTime() + parseTimezoneOffsetHours(timezone) * 3600000);
    const locale = getUserPrefs().language === 'ru' ? 'ru-RU' : 'en-GB';
    const datePart = new Intl.DateTimeFormat(locale, {
        day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
    }).format(shifted);
    return `${datePart}, ${formatBalanceAxisTime(value, timezone)}`;
}

function formatCompactTradeDate(value, timezone = 'UTC+01:00') {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '—';
    const shifted = new Date(date.getTime() + parseTimezoneOffsetHours(timezone) * 3600000);
    const locale = getUserPrefs().language === 'ru' ? 'ru-RU' : 'en-GB';
    const formatted = new Intl.DateTimeFormat(locale, {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
        hourCycle: 'h23', timeZone: 'UTC'
    }).format(shifted);
    return formatted;
}

function getTradePnlPercent(trade) {
    const entry = Number(trade.entry_price) || 0;
    const exit = Number(trade.exit_price) || 0;
    if (entry <= 0 || exit <= 0) return null;
    let pct = ((exit - entry) / entry) * 100;
    if (String(trade.direction || '').toUpperCase() === 'SHORT') pct *= -1;
    if ((Number(trade.pnl) || 0) < 0 && pct > 0) pct *= -1;
    return pct;
}

function renderTopPairs(trades) {
    const container = document.getElementById('top-pairs-list');
    if (!container) return;

    if (!trades.length) {
        container.innerHTML = `<p style="color:#6b7280;font-size:13px;">No pair data yet</p>`;
        return;
    }

    const pairMap = new Map();
    for (const t of trades) {
        const pair = String(t.pair || 'UNKNOWN').toUpperCase();
        const pnl = Number(t.pnl) || 0;
        const cur = pairMap.get(pair) || { pair, count: 0, pnl: 0 };
        cur.count += 1;
        cur.pnl += pnl;
        pairMap.set(pair, cur);
    }

    const topPairs = Array.from(pairMap.values())
        .sort((a, b) => b.pnl - a.pnl)
        .slice(0, 4);

    const maxAbs = Math.max(...topPairs.map(p => Math.abs(p.pnl)), 1);
    const { currency } = getUserPrefs();

    container.innerHTML = topPairs.map((p) => {
        const isPos = p.pnl >= 0;
        const color = isPos ? '#5CE1A6' : '#f87171';
        const pnlText = formatSignedMoney(p.pnl, currency);
        const widthPct = Math.max(8, Math.round((Math.abs(p.pnl) / maxAbs) * 100));

        return `
            <div class="top-pair-row" style="margin-bottom: 24px;">
                <div style="display:flex;justify-content:space-between;gap:12px;font-size:13px;margin-bottom:6px;">
                <strong style="color:#fff;display:flex;align-items:center;gap:9px;">${coinIconMarkup(p.pair)}<span>${formatTradingPair(p.pair)}</span></strong>
                    <span style="color:#6b7280;">${formatTradeCount(p.count)}</span>
                    <span style="color:${color};font-weight:600;white-space:nowrap;">${pnlText}</span>
                </div>
                <div style="height:6px;background:rgba(255,255,255,0.08);border-radius:999px;overflow:hidden;">
                    <div style="width:${widthPct}%;height:100%;background:${color};border-radius:999px;"></div>
                </div>
            </div>
        `;
    }).join('');
}

function setHeaderPopoverButtonState(button, isOpen) {
    if (!button) return;
    button.classList.toggle('is-popover-open', Boolean(isOpen));
    button.setAttribute('aria-expanded', String(Boolean(isOpen)));
    if (!isOpen && document.activeElement === button) button.blur();
}

function initHeaderControls(onRangeChange) {
    const bellBtn = document.querySelector('.notification-button');
    const calBtn = document.querySelector('.calendar-button');
    let bellPopover = null;

    if (bellBtn) {
        setHeaderPopoverButtonState(bellBtn, false);
        document.addEventListener('click', (e) => {
            if (bellPopover && !bellPopover.hidden && !bellPopover.contains(e.target) && e.target !== bellBtn) {
                bellPopover.hidden = true;
                setHeaderPopoverButtonState(bellBtn, false);
            }
        });
    }

    // 2. Календарик / фильтр периода (.calendar-button)
    let calPopover = null;
    let activeRange = activeDateRange;

    let calendarMonth = new Date();
    const selectedDay = () => activeRange.startsWith('day:') ? activeRange.slice(4) : '';
    const localDateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const tradeDateKey = (trade) => {
        const date = new Date(trade.date || trade.close_time || trade.timestamp || trade.closed_at || '');
        return Number.isNaN(date.getTime()) ? '' : localDateKey(date);
    };
    const calendarTrades = () => window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)
        ? window.apiExchangeTrades
        : (Array.isArray(allTradesCache) ? allTradesCache : []);
    const rangeLabel = (key) => {
        const locale = getUserPrefs().language === 'ru' ? 'ru-RU' : 'en-GB';
        if (key.startsWith('day:')) {
            const date = new Date(`${key.slice(4)}T12:00:00`);
            return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(date);
        }
        const label = DATE_RANGE_OPTIONS.find((range) => range.key === key)?.label || 'Last 30 Days';
        return getUserPrefs().language === 'ru' ? (SETTINGS_TRANSLATIONS.ru[label] || label) : label;
    };

    const renderCalendarPopover = () => {
        if (!calPopover) return;
        const year = calendarMonth.getFullYear();
        const month = calendarMonth.getMonth();
        const today = new Date();
        const atCurrentMonth = year * 12 + month >= today.getFullYear() * 12 + today.getMonth();
        const russian = getUserPrefs().language === 'ru';
        const locale = russian ? 'ru-RU' : 'en-GB';
        const monthName = new Intl.DateTimeFormat(locale, { month: 'long' }).format(calendarMonth);
        const weekdays = russian ? ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] : ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
        const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7;
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const tradeCounts = new Map();
        const dailyPnl = new Map();
        calendarTrades().forEach((trade) => {
            const key = tradeDateKey(trade);
            if (key) {
                tradeCounts.set(key, (tradeCounts.get(key) || 0) + 1);
                dailyPnl.set(key, (dailyPnl.get(key) || 0) + (Number(trade.pnl) || 0));
            }
        });
        const dayCells = Array.from({ length: firstWeekday }, () => '<span class="trade-calendar-empty"></span>');
        for (let day = 1; day <= daysInMonth; day++) {
            const key = localDateKey(new Date(year, month, day));
            const count = tradeCounts.get(key) || 0;
            const dayDate = new Date(year, month, day);
            const freePlanLocked = !PRO_STATE.isPro && dayDate < new Date(Date.now() - 90 * 86400000);
            const isFuture = dayDate > new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate());
            const dayLocked = freePlanLocked;
            const countLabel = count ? formatTradeCount(count, getUserPrefs().language) : '';
            const pnl = dailyPnl.get(key) || 0;
            const currency = getUserPrefs().currency;
            const config = CURRENCY_RATES[currency] || CURRENCY_RATES.USD;
            const converted = pnl * config.rate;
            const magnitude = Math.abs(converted);
            const unit = config.code === 'USDT' ? ' USDT' : config.symbol;
            const number = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(magnitude >= 1000 ? magnitude / 1000 : magnitude);
            const amount = `${pnl > 0 ? '+' : pnl < 0 ? '−' : ''}${config.code === 'USDT' ? number + unit : unit + number}${magnitude >= 1000 ? 'k' : ''}`;
            dayCells.push(`<button type="button" class="trade-calendar-day${selectedDay() === key ? ' is-selected' : ''}${count ? ' has-trades' : ''}${pnl > 0 ? ' is-profit' : pnl < 0 ? ' is-loss' : ''}${dayLocked ? ' is-unavailable' : ''}" ${dayLocked ? '' : `data-day="${key}"`} ${dayLocked || isFuture ? 'disabled' : ''} aria-label="${key}${count ? `, ${countLabel}, ${amount}` : ''}" title="${count ? countLabel : dayLocked ? (russian ? 'Доступно с Pro' : 'Available with Pro') : ''}"><span>${day}</span>${count ? `<strong>${amount}</strong>` : ''}</button>`);
        }
        const selectedDateKey = selectedDay();
        const selectedCount = selectedDateKey ? tradeCounts.get(selectedDateKey) || 0 : null;
        const selectedDateLabel = selectedDateKey
            ? new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${selectedDateKey}T12:00:00`))
            : '';
        const calendarHint = selectedDateKey
            ? (russian ? `${formatTradeCount(selectedCount, 'ru')} за ${selectedDateLabel}` : `${formatTradeCount(selectedCount, 'en')} on ${selectedDateLabel}`)
            : (russian ? 'Выберите день, чтобы посмотреть сделки' : 'Select a day to view its trades');
        const presets = DATE_RANGE_OPTIONS.filter((range) => range.key !== 'all').map((range) => `
            <button type="button" class="header-popover-option ${range.key === activeRange ? 'is-active' : ''}" data-range="${range.key}">${russian ? (SETTINGS_TRANSLATIONS.ru[range.label] || range.label) : range.label}</button>
        `).join('');
        const allTime = `<button type="button" class="header-popover-option ${activeRange === 'all' ? 'is-active' : ''}" data-range="all">${russian ? 'За всё время' : 'All Time'}</button>`;
        calPopover.innerHTML = `
            <div class="trade-calendar-range-list">${presets}${allTime}</div>
            <div class="trade-calendar">
                <div class="trade-calendar-preview">
                    <div class="trade-calendar-content">
                        <div class="trade-calendar-header"><button type="button" data-month-step="-1" aria-label="Previous month"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 18-6-6 6-6"/></svg></button><strong>${monthName} <span>${year}</span></strong><button type="button" data-month-step="1" aria-label="Next month" ${atCurrentMonth ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 18 6-6-6-6"/></svg></button></div>
                        <div class="trade-calendar-weekdays">${weekdays.map(day => `<span>${day}</span>`).join('')}</div>
                        <div class="trade-calendar-days">${dayCells.join('')}</div>
                        <p class="trade-calendar-hint">${calendarHint}</p>
                    </div>
                </div>
            </div>`;
    };

    window.refreshCalendarRangeControl = () => {
        activeRange = activeDateRange;
        const selected = rangeLabel(activeRange);
        if (calBtn) calBtn.innerHTML = `<i class="fi fi-tr-calendar-clock"></i> ${selected}`;
        renderCalendarPopover();
    };

    if (calBtn) {
        setHeaderPopoverButtonState(calBtn, false);
        window.refreshCalendarRangeControl();
        calBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            if (bellPopover) bellPopover.hidden = true;

            if (!calPopover) {
                calPopover = document.createElement('div');
                calPopover.className = 'header-popover trade-calendar-popover';
                calPopover.hidden = true;
                renderCalendarPopover();

                calPopover.addEventListener('click', (ev) => {
                    ev.stopPropagation();
                    if (ev.target.closest('[data-pro-calendar]')) { openProModal('all-time'); return; }
                    const monthStep = ev.target.closest('[data-month-step]');
                    if (monthStep) {
                        calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + Number(monthStep.dataset.monthStep), 1);
                        renderCalendarPopover();
                        return;
                    }
                    const day = ev.target.closest('[data-day]');
                    const opt = ev.target.closest('[data-range]');
                    if (!day && !opt) return;
                    activeRange = day ? `day:${day.dataset.day}` : opt.dataset.range;
                    if (day) calendarMonth = new Date(`${day.dataset.day}T12:00:00`);
                    calBtn.innerHTML = `<i class="fi fi-tr-calendar-clock"></i> ${rangeLabel(activeRange)}`;
                    try { localStorage.setItem(DATE_RANGE_STORAGE_KEY, activeRange); } catch {}
                    if (typeof onRangeChange === 'function') onRangeChange(activeRange);
                    calPopover.hidden = true;
                    setHeaderPopoverButtonState(calBtn, false);
                });

                document.body.appendChild(calPopover);
            }

            const isOpen = !calPopover.hidden;
            calPopover.hidden = isOpen;
            setHeaderPopoverButtonState(calBtn, !isOpen);
            if (!isOpen) {
                calendarMonth = selectedDay() ? new Date(`${selectedDay()}T12:00:00`) : new Date();
                renderCalendarPopover();
                const rect = calBtn.getBoundingClientRect();
                const popoverHeight = calPopover.offsetHeight;
                const below = rect.bottom + popoverHeight + 20 <= window.innerHeight;
                const top = below ? rect.bottom + window.scrollY + 8 : rect.top + window.scrollY - popoverHeight - 8;
                const left = Math.min(window.scrollX + window.innerWidth - calPopover.offsetWidth - 12, Math.max(window.scrollX + 12, rect.right + window.scrollX - calPopover.offsetWidth));
                calPopover.style.top = `${Math.max(window.scrollY + 12, top)}px`;
                calPopover.style.left = `${left}px`;
            }
        });

        document.addEventListener('click', (e) => {
            if (calPopover && !calPopover.hidden && !calPopover.contains(e.target) && e.target !== calBtn) {
                calPopover.hidden = true;
                setHeaderPopoverButtonState(calBtn, false);
            }
        });
    }
}

const APP_NOTIFICATIONS_KEY = 'tradelog_notifications_v1';
const PRICE_ALERTS_KEY = 'tradelog_price_alerts_v1';
const MAX_PRICE_ALERTS = 6;
const ACCOUNT_UI_QUEUE_KEY = 'tradelog_account_ui_queue_v1';
let accountUiSyncPromise = null;
let accountUiSnapshotReady = false;
let accountUiQueueFlushPromise = null;
let accountUiSyncError = '';
let priceAlertPollError = '';
let accountUiMutationVersion = 0;

function readLocalList(key) {
    try {
        const value = JSON.parse(localStorage.getItem(key) || '[]');
        return Array.isArray(value) ? value : [];
    } catch { return []; }
}

function saveLocalList(key, items) {
    try { localStorage.setItem(key, JSON.stringify(Array.isArray(items) ? items : [])); } catch {}
}

function accountUiItemsMatch(left, right, fields) {
    const normalize = (items) => items.map(item => fields.map(field => {
        const value = item[field];
        return field === 'createdAt' ? new Date(value || 0).getTime() : value;
    })).sort((a, b) => String(a[0]).localeCompare(String(b[0])));
    return JSON.stringify(normalize(left)) === JSON.stringify(normalize(right));
}

async function flushAccountUiQueue() {
    if (accountUiQueueFlushPromise) return accountUiQueueFlushPromise;
    accountUiQueueFlushPromise = (async () => {
        while (true) {
            const queue = readLocalList(ACCOUNT_UI_QUEUE_KEY);
            if (!queue.length) break;
            const action = queue[0];
            const response = await fetch(`${API_BASE_URL}${action.path}`, {
                method: action.method,
                headers: action.body ? { 'Content-Type': 'application/json' } : undefined,
                body: action.body ? JSON.stringify(action.body) : undefined
            });
            if (!response.ok && !(response.status === 404 && action.method === 'PATCH')) {
                throw new Error(`Account sync failed (HTTP ${response.status})`);
            }
            if (response.ok && action.method === 'POST' && action.path === '/api/price-alerts') {
                const savedAlert = await response.json().catch(() => null);
                if (savedAlert && savedAlert.id) {
                    const alerts = readLocalList(PRICE_ALERTS_KEY);
                    const submittedId = String(action.body?.id || '');
                    const hasSubmittedAlert = alerts.some(item => item.id === submittedId);
                    const normalizeSymbol = value => String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(USDT|USD)$/, '') + 'USDT';
                    if (hasSubmittedAlert) {
                        const reconciled = alerts.filter(item => {
                            const sameAlert = normalizeSymbol(item.symbol) === normalizeSymbol(savedAlert.symbol)
                                && item.direction === savedAlert.direction
                                && String(item.exchange || 'bybit').toLowerCase() === String(savedAlert.exchange || 'bybit').toLowerCase()
                                && Math.abs(Number(item.nextPrice) - Number(savedAlert.nextPrice)) < Math.max(Number(savedAlert.nextPrice) * 1e-9, 1e-10)
                                && Math.abs(Number(item.step) - Number(savedAlert.step)) < Math.max(Number(savedAlert.step) * 1e-9, 1e-10);
                            return item.id !== submittedId && !sameAlert;
                        });
                        reconciled.push(savedAlert);
                        saveLocalList(PRICE_ALERTS_KEY, reconciled);
                        window.dispatchEvent(new CustomEvent('tradelog:notifications-updated'));
                    }
                }
            }
            // A new change may have been queued while the request was in flight.
            // Remove only the completed action from the latest stored queue.
            const latestQueue = readLocalList(ACCOUNT_UI_QUEUE_KEY);
            saveLocalList(ACCOUNT_UI_QUEUE_KEY, latestQueue.filter(item => item.id !== action.id));
        }
    })().finally(() => { accountUiQueueFlushPromise = null; });
    return accountUiQueueFlushPromise;
}

function persistAccountUiChange(method, path, body) {
    accountUiMutationVersion += 1;
    const queue = readLocalList(ACCOUNT_UI_QUEUE_KEY);
    queue.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, method, path, body: body || null });
    saveLocalList(ACCOUNT_UI_QUEUE_KEY, queue);
    flushAccountUiQueue().catch(error => {
        accountUiSyncError = error.message;
        window.dispatchEvent(new CustomEvent('tradelog:account-ui-sync-error', { detail: error.message }));
        console.debug('Account notification sync is queued:', error.message);
    });
}

function synchronizeAccountUiState() {
    if (accountUiSyncPromise) return accountUiSyncPromise;
    const syncStartedAtVersion = accountUiMutationVersion;
    let rerunAfterSync = false;
    accountUiSyncPromise = (async () => {
      try {
        await flushAccountUiQueue();
        const [notificationsResponse, alertsResponse] = await Promise.all([
            fetch(`${API_BASE_URL}/api/notifications`, { cache: 'no-store' }),
            fetch(`${API_BASE_URL}/api/price-alerts`, { cache: 'no-store' })
        ]);
        if (!notificationsResponse.ok || !alertsResponse.ok) throw new Error('Could not load account notifications');
        const [notifications, alerts] = await Promise.all([
            notificationsResponse.json(),
            alertsResponse.json()
        ]);

        // The account is authoritative. Never import an old browser cache here:
        // on a second device that cache can contain items already deleted elsewhere.
        // Also discard a snapshot if the user changed anything while it was loading.
        if (accountUiMutationVersion !== syncStartedAtVersion) {
            rerunAfterSync = true;
            return;
        }
        const notificationsChanged = !accountUiItemsMatch(readLocalList(APP_NOTIFICATIONS_KEY), notifications,
            ['id', 'title', 'detail', 'type', 'read', 'createdAt']);
        const alertsVisibleChanged = !accountUiItemsMatch(readLocalList(PRICE_ALERTS_KEY), alerts,
            ['id', 'symbol', 'direction', 'nextPrice', 'step', 'exchange']);
        const hadSyncError = Boolean(accountUiSyncError);
        saveLocalList(APP_NOTIFICATIONS_KEY, notifications);
        saveLocalList(PRICE_ALERTS_KEY, alerts);
        accountUiSnapshotReady = true;
        accountUiSyncError = '';
        if (notificationsChanged) refreshNotificationBell();
        if (notificationsChanged || alertsVisibleChanged || hadSyncError) window.dispatchEvent(new CustomEvent('tradelog:notifications-updated'));
      } catch (error) {
        accountUiSyncError = error.message;
        window.dispatchEvent(new CustomEvent('tradelog:account-ui-sync-error', { detail: error.message }));
        console.debug('Account notifications are temporarily unavailable:', error.message);
      } finally {
        accountUiSyncPromise = null;
        if (rerunAfterSync) window.setTimeout(() => synchronizeAccountUiState(), 0);
      }
    })();
    return accountUiSyncPromise;
}

function readAppNotifications() {
    const stored = readLocalList(APP_NOTIFICATIONS_KEY);
    const seenPriceNotifications = new Map();
    const current = stored.filter(item => {
        const created = new Date(item.createdAt || 0);
        if (Number.isNaN(created.getTime())) return false;
        if (item.type === 'price') {
            const previous = seenPriceNotifications.get(item.title);
            if (Number.isFinite(previous) && Math.abs(previous - created.getTime()) < 180_000) return false;
            seenPriceNotifications.set(item.title, created.getTime());
        }
        return true;
    });
    return current;
}

function refreshNotificationBell() {
    const unread = readAppNotifications().filter(item => !item.read).length;
    document.querySelectorAll('.notification-button').forEach(button => {
        let badge = button.querySelector('.notification-badge');
        if (unread && !badge) {
            badge = document.createElement('span');
            badge.className = 'notification-badge';
            button.appendChild(badge);
        }
        if (badge) {
            badge.textContent = unread > 99 ? '99+' : String(unread);
            badge.hidden = unread === 0;
        }
        button.classList.toggle('has-unread-notifications', unread > 0);
        button.setAttribute('aria-label', unread
            ? `${getUserPrefs().language === 'ru' ? 'Уведомления' : 'Notifications'} (${unread})`
            : (getUserPrefs().language === 'ru' ? 'Уведомления' : 'Notifications'));
    });
}

function addAppNotification(title, detail, type = 'info', notificationId = '', deferUiRefresh = false) {
    const items = readAppNotifications();
    if (type === 'price') {
        const duplicate = items.some(item => item.type === 'price'
            && item.title === title
            && Date.now() - new Date(item.createdAt || 0).getTime() < 180_000);
        if (duplicate) return false;
    }
    const item = { id: notificationId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, title, detail, type, createdAt: new Date().toISOString(), read: false };
    items.unshift(item);
    try { localStorage.setItem(APP_NOTIFICATIONS_KEY, JSON.stringify(items.slice(0, 60))); } catch {}
    persistAccountUiChange('POST', '/api/notifications', { ...item, created_at: item.createdAt });
    if (!deferUiRefresh) {
        refreshNotificationBell();
        window.dispatchEvent(new CustomEvent('tradelog:notifications-updated'));
    }
    return true;
}

function priceAlertStep(symbol) {
    const base = String(symbol || '').toUpperCase().replace(/USDT$/, '').replace(/USD$/, '');
    if (base === 'BTC') return 1000;
    if (base === 'ETH') return 100;
    if (['SOL', 'BNB'].includes(base)) return 10;
    if (['LINK', 'AVAX'].includes(base)) return 1;
    if (['XRP', 'ADA', 'SUI'].includes(base)) return 0.1;
    if (base === 'DOGE') return 0.01;
    return 1;
}

function setupBellButton() {
    let bellPopover = null;
    let activeBellButton = null;
    let priceAlertPollActive = false;
    let deleteConfirmOverlay = null;
    const priceSuggestionCache = new Map();
    let priceAlertFormNotice = '';

    function markNotificationsRead() {
        const notifications = readAppNotifications();
        if (!notifications.some(item => !item.read)) return;
        const updated = notifications.map(item => ({ ...item, read: true }));
        try { localStorage.setItem(APP_NOTIFICATIONS_KEY, JSON.stringify(updated)); } catch {}
        persistAccountUiChange('PATCH', '/api/notifications/read');
        refreshNotificationBell();
    }

    function positionBellPopover(btn) {
        if (!bellPopover || !btn) return;
        const rect = btn.getBoundingClientRect();
        const width = Math.min(420, window.innerWidth - 24);
        bellPopover.style.width = `${width}px`;
        bellPopover.style.top = `${rect.bottom + 8}px`;
        bellPopover.style.left = `${Math.max(12, Math.min(window.innerWidth - width - 12, rect.left + rect.width / 2 - width / 2))}px`;
    }

    function renderBellPopover() {
        if (!bellPopover) return;
        const oldPriceForm = bellPopover.querySelector('.price-alert-form');
        const oldPriceInput = oldPriceForm?.querySelector('[name="target"]');
        const priceFormDraft = oldPriceForm ? {
            symbol: oldPriceForm.querySelector('[name="symbol"]')?.value || 'BTC',
            target: oldPriceInput?.value || '',
            targetEdited: oldPriceInput?.dataset.userEdited === 'true',
            step: oldPriceForm.querySelector('[name="step"]')?.value || '1000',
            direction: oldPriceForm.querySelector('[name="direction"]')?.value || 'below'
        } : null;
        const russian = getUserPrefs().language === 'ru';
        const notifications = accountUiSnapshotReady ? readAppNotifications() : [];
        const alerts = accountUiSnapshotReady ? readLocalList(PRICE_ALERTS_KEY) : [];
        const notificationRows = !accountUiSnapshotReady
            ? `<p class="notification-empty">${accountUiSyncError ? (russian ? 'Не удалось загрузить уведомления. Откройте колокольчик ещё раз.' : 'Could not load notifications. Reopen the bell to retry.') : (russian ? 'Загружаем уведомления…' : 'Loading notifications…')}</p>`
            : notifications.length ? notifications.slice(0, 12).map(item => `
            <article class="notification-entry${item.read ? '' : ' is-new'}">
                <span class="notification-entry-dot" aria-hidden="true"></span>
                <div><strong>${escapePositionText(item.title)}</strong><p>${escapePositionText(item.detail || '')}</p><time>${new Date(item.createdAt).toLocaleString(russian ? 'ru-RU' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' })}</time></div>
                <button type="button" class="notification-delete" data-delete-notification="${escapePositionText(item.id)}" aria-label="${russian ? 'Удалить уведомление' : 'Delete notification'}" title="${russian ? 'Удалить уведомление' : 'Delete notification'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5"/></svg></button>
            </article>`).join('') : `<p class="notification-empty">${russian ? 'Пока нет уведомлений.' : 'No notifications yet.'}</p>`;
        const alertRows = alerts.length ? alerts.map(alert => `
            <div class="price-alert-row"><div><strong>${escapePositionText(alert.symbol)}</strong><span>${russian ? 'Следующий уровень:' : 'Next:'} ${alert.direction === 'below' ? (russian ? 'ниже' : 'below') : (russian ? 'выше' : 'above')} ${formatPositionPrice(alert.nextPrice)} · ${russian ? 'шаг' : 'step'} ${formatPositionPrice(alert.step)}</span></div><button type="button" data-remove-price-alert="${escapePositionText(alert.id)}" aria-label="${russian ? 'Удалить оповещение' : 'Remove alert'}">×</button></div>`).join('') : `<p class="notification-empty">${russian ? 'Ценовые оповещения ещё не добавлены.' : 'No price alerts added yet.'}</p>`;
        bellPopover.innerHTML = `
            <div class="notification-popover-header"><strong>${russian ? 'Уведомления' : 'Notifications'}</strong><div class="notification-header-actions"><button type="button" data-clear-all-notifications${notifications.length ? '' : ' disabled'}>${russian ? 'Очистить все' : 'Clear all'}</button><button type="button" data-mark-notifications-read${accountUiSnapshotReady ? '' : ' disabled'}>${russian ? 'Прочитать все' : 'Mark all read'}</button></div></div>
            <div class="notification-list">${notificationRows}</div>
            <section class="price-alerts-section">
                <div class="price-alerts-heading"><strong>${russian ? 'Ценовые оповещения' : 'Price alerts'}</strong><span>${alerts.length}/${MAX_PRICE_ALERTS}</span></div>
                <form class="price-alert-form">
                    <label>${russian ? 'Монета' : 'Coin'}<input name="symbol" required value="BTC" maxlength="16" placeholder="BTC"></label>
                    <label>${russian ? 'Цена' : 'Price'}<input name="target" type="number" min="0" step="any" required placeholder="${russian ? 'Примерная цена' : 'Approx. price'}"></label>
                    <label>${russian ? 'Направление' : 'Direction'}<select name="direction"><option value="below">${russian ? 'Ниже' : 'Below'}</option><option value="above">${russian ? 'Выше' : 'Above'}</option></select></label>
                    <label>${russian ? 'Шаг' : 'Step'}<input name="step" type="number" min="0.00000001" step="any" required value="1000"></label>
                    <button type="submit"${alerts.length >= MAX_PRICE_ALERTS ? ' disabled' : ''}>${russian ? 'Добавить' : 'Add alert'}</button>
                </form>
                ${alerts.length >= MAX_PRICE_ALERTS ? `<p class="price-alert-status">${russian ? `Можно создать не больше ${MAX_PRICE_ALERTS} алертов. Удали один, чтобы добавить новый.` : `You can create up to ${MAX_PRICE_ALERTS} alerts. Remove one to add another.`}</p>` : ''}
                ${priceAlertFormNotice ? `<p class="price-alert-status" role="status">${escapePositionText(priceAlertFormNotice)}</p>` : ''}
                ${accountUiSyncError ? `<p class="price-alert-status is-error" data-price-alert-status role="status">${russian ? 'Не удалось синхронизировать с аккаунтом. Проверь интернет и попробуй снова.' : 'Account sync failed. Check your connection and try again.'}</p>` : ''}
                ${priceAlertPollError ? `<p class="price-alert-status is-error" data-price-alert-status role="status">${escapePositionText(priceAlertPollError)}</p>` : ''}
                <div class="price-alert-list">${alertRows}</div>
            </section>`;
        const symbolInput = bellPopover.querySelector('[name="symbol"]');
        const stepInput = bellPopover.querySelector('[name="step"]');
        const targetInput = bellPopover.querySelector('[name="target"]');
        const directionInput = bellPopover.querySelector('[name="direction"]');
        if (priceFormDraft) {
            symbolInput.value = priceFormDraft.symbol;
            targetInput.value = priceFormDraft.target;
            targetInput.dataset.userEdited = String(priceFormDraft.targetEdited);
            stepInput.value = priceFormDraft.step;
            directionInput.value = priceFormDraft.direction;
        }
        let suggestionRequest = 0;
        let suggestionTimer;
        const updatePriceSuggestion = async () => {
            const request = ++suggestionRequest;
            const base = String(symbolInput?.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(USDT|USD)$/, '');
            if (!base || !targetInput || targetInput.value || targetInput.dataset.userEdited === 'true') return;
            const symbol = `${base}USDT`;
            const cached = priceSuggestionCache.get(symbol);
            if (cached && Date.now() - cached.at < 60_000) {
                if (cached.price) targetInput.placeholder = String(cached.price);
                return;
            }
            try {
                const query = new URLSearchParams({ exchange: 'bybit', symbols: symbol });
                const response = await fetch(`${API_BASE_URL}/api/market/prices?${query}`);
                if (!response.ok) throw new Error(`HTTP ${response.status}`);
                const data = await response.json();
                const price = Number(data?.prices?.[symbol]);
                if (request !== suggestionRequest || targetInput.dataset.userEdited === 'true'
                    || targetInput.value
                    || `${String(symbolInput?.value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(USDT|USD)$/, '')}USDT` !== symbol) return;
                if (!(price > 0) || !Number.isFinite(price)) throw new Error('No market price');
                const step = Math.max(Number(stepInput?.value) || priceAlertStep(base), Number.EPSILON);
                const rounded = Math.max(step, Math.round(price / step) * step);
                const suggestion = String(Number(rounded.toPrecision(10)));
                priceSuggestionCache.set(symbol, { price: suggestion, at: Date.now() });
                targetInput.placeholder = suggestion;
            } catch (error) {
                if (request !== suggestionRequest) return;
                priceSuggestionCache.set(symbol, { price: null, at: Date.now() });
                console.debug('Price suggestion is temporarily unavailable:', error.message);
            }
        };
        targetInput?.addEventListener('input', () => {
            targetInput.dataset.userEdited = 'true';
        });
        symbolInput?.addEventListener('input', () => {
            if (stepInput) stepInput.value = String(priceAlertStep(symbolInput.value));
            if (targetInput) {
                targetInput.value = '';
                targetInput.dataset.userEdited = 'false';
            }
            window.clearTimeout(suggestionTimer);
            suggestionTimer = window.setTimeout(updatePriceSuggestion, 350);
        });
        updatePriceSuggestion();
    }

    function confirmDeleteNotification(id, clearAll = false) {
        if (deleteConfirmOverlay) return;
        if (clearAll && readAppNotifications().length === 0) return;
        const russian = getUserPrefs().language === 'ru';
        const title = clearAll
            ? (russian ? 'Очистить все уведомления?' : 'Clear all notifications?')
            : (russian ? 'Удалить уведомление?' : 'Delete notification?');
        const description = clearAll
            ? (russian ? 'Все уведомления будут удалены.' : 'All notifications will be permanently removed.')
            : (russian ? 'Это уведомление будет удалено.' : 'This notification will be permanently removed.');
        deleteConfirmOverlay = document.createElement('div');
        deleteConfirmOverlay.className = 'notification-confirm-overlay';
        deleteConfirmOverlay.innerHTML = `
            <section class="notification-confirm-card" role="dialog" aria-modal="true" aria-labelledby="notification-confirm-title">
                <span class="notification-confirm-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3m3 0-.8 13H6.8L6 7m4 4v5m4-5v5"/></svg></span>
                <h2 id="notification-confirm-title">${title}</h2>
                <p>${description}</p>
                <div class="notification-confirm-actions">
                    <button type="button" data-cancel-delete>${russian ? 'Отмена' : 'Cancel'}</button>
                    <button type="button" data-confirm-delete>${clearAll ? (russian ? 'Очистить всё' : 'Clear all') : (russian ? 'Удалить' : 'Delete')}</button>
                </div>
            </section>`;
        document.body.appendChild(deleteConfirmOverlay);
        const close = () => {
            deleteConfirmOverlay?.remove();
            deleteConfirmOverlay = null;
        };
        deleteConfirmOverlay.addEventListener('click', event => {
            event.stopPropagation();
            if (event.target.closest('[data-cancel-delete]')) {
                close();
                return;
            }
            if (!event.target.closest('[data-confirm-delete]')) return;
            const remaining = clearAll ? [] : readAppNotifications().filter(item => item.id !== id);
            try { localStorage.setItem(APP_NOTIFICATIONS_KEY, JSON.stringify(remaining)); } catch {}
            persistAccountUiChange('DELETE', clearAll ? '/api/notifications' : `/api/notifications/${encodeURIComponent(id)}`);
            refreshNotificationBell();
            close();
            if (bellPopover && !bellPopover.hidden) renderBellPopover();
        });
        deleteConfirmOverlay.querySelector('[data-cancel-delete]')?.focus();
    }

    async function pollPriceAlerts() {
        if (priceAlertPollActive || !accountUiSnapshotReady) return;
        const alerts = readLocalList(PRICE_ALERTS_KEY);
        const groups = new Map();
        alerts.forEach(alert => {
            const exchange = alert.exchange || 'bybit';
            if (!groups.has(exchange)) groups.set(exchange, new Set());
            groups.get(exchange).add(alert.symbol);
        });
        if (!groups.size) return;
        priceAlertPollActive = true;
        let shouldRender = false;
        const previousPollError = priceAlertPollError;
        try {
            for (const [exchange, symbols] of groups) {
                const query = new URLSearchParams({ exchange, symbols: [...symbols].join(',') });
                const response = await fetch(`${API_BASE_URL}/api/market/prices?${query}`);
                const data = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(data.detail || `Market price request failed (HTTP ${response.status})`);
                const prices = data?.prices || {};
                let changed = false;
                const missingSymbols = [];
                // A different open app tab may have crossed this same level
                // while this request was in flight; always advance the latest
                // persisted alert state before evaluating thresholds.
                const currentAlerts = readLocalList(PRICE_ALERTS_KEY);
                for (const alert of currentAlerts) {
                    if ((alert.exchange || 'bybit') !== exchange) continue;
                    const price = Number(prices[alert.symbol]);
                    if (!(price > 0)) {
                        missingSymbols.push(alert.symbol);
                        continue;
                    }
                    const previous = Number(alert.lastPrice);
                    let threshold = Number(alert.nextPrice);
                    let crossings = 0;
                    const hasPreviousPrice = Number.isFinite(previous) && previous > 0;
                    const falling = alert.direction === 'below';
                    if (!hasPreviousPrice) {
                        // If the target was already met when the alert was
                        // created, notify once for that target and skip any
                        // further levels already passed by the current price.
                        const alreadyTriggered = falling ? price <= threshold : price >= threshold;
                        if (alreadyTriggered) {
                            const russian = getUserPrefs().language === 'ru';
                            if (addAppNotification(
                                russian ? `${alert.symbol}: цена ${falling ? 'ниже' : 'выше'} ${formatPositionPrice(threshold)}` : `${alert.symbol} price ${falling ? 'below' : 'above'} ${formatPositionPrice(threshold)}`,
                                russian ? `Текущая цена: ${formatPositionPrice(price)}. Шаг оповещения: ${formatPositionPrice(alert.step)}.` : `Current price: ${formatPositionPrice(price)}. Alert step: ${formatPositionPrice(alert.step)}.`,
                                'price',
                                `price-${alert.id}-${threshold}`,
                                true
                            )) shouldRender = true;
                            const step = Number(alert.step);
                            const skippedLevels = Math.floor(Math.abs(price - threshold) / step) + 1;
                            alert.nextPrice = Math.max(0, threshold + (falling ? -1 : 1) * skippedLevels * step);
                        }
                        alert.lastPrice = price;
                        changed = true;
                        continue;
                    }
                    const crossed = falling
                        ? (level) => hasPreviousPrice ? previous > level && price <= level : price <= level
                        : (level) => hasPreviousPrice ? previous < level && price >= level : price >= level;
                    while (crossings < 20 && crossed(threshold)) {
                        const russian = getUserPrefs().language === 'ru';
                        if (addAppNotification(
                            russian ? `${alert.symbol}: цена ${falling ? 'ниже' : 'выше'} ${formatPositionPrice(threshold)}` : `${alert.symbol} price ${falling ? 'below' : 'above'} ${formatPositionPrice(threshold)}`,
                            russian ? `Текущая цена: ${formatPositionPrice(price)}. Шаг оповещения: ${formatPositionPrice(alert.step)}.` : `Current price: ${formatPositionPrice(price)}. Alert step: ${formatPositionPrice(alert.step)}.`,
                            'price',
                            `price-${alert.id}-${threshold}`,
                            true
                        )) shouldRender = true;
                        threshold = Math.max(0, threshold + (falling ? -1 : 1) * Number(alert.step));
                        crossings += 1;
                    }
                    if (crossings) alert.nextPrice = threshold;
                    alert.lastPrice = price;
                    changed = true;
                }
                priceAlertPollError = missingSymbols.length
                    ? `${getUserPrefs().language === 'ru' ? 'Биржа не вернула цену для:' : 'No live price returned for:'} ${[...new Set(missingSymbols)].join(', ')}`
                    : '';
                if (changed) {
                    try { localStorage.setItem(PRICE_ALERTS_KEY, JSON.stringify(currentAlerts)); } catch {}
                    currentAlerts.filter(alert => (alert.exchange || 'bybit') === exchange && Number.isFinite(Number(alert.lastPrice))).forEach(alert => {
                        persistAccountUiChange('PATCH', `/api/price-alerts/${encodeURIComponent(alert.id)}`, {
                            next_price: alert.nextPrice,
                            last_price: alert.lastPrice
                        });
                    });
                }
            }
        } catch (error) {
            priceAlertPollError = `${getUserPrefs().language === 'ru' ? 'Не удалось проверить цены:' : 'Could not check market prices:'} ${error.message}`;
            console.debug('Price alerts are temporarily unavailable:', error.message);
        } finally {
            priceAlertPollActive = false;
            if (shouldRender) {
                if (bellPopover && !bellPopover.hidden) markNotificationsRead();
                else refreshNotificationBell();
            }
            if (bellPopover && !bellPopover.hidden && (shouldRender || previousPollError !== priceAlertPollError)) renderBellPopover();
        }
    }

    refreshNotificationBell();
    synchronizeAccountUiState();
    window.addEventListener('focus', synchronizeAccountUiState);
    window.setInterval(synchronizeAccountUiState, 30_000);
    window.addEventListener('tradelog:account-ui-sync-error', () => {
        if (bellPopover && !bellPopover.hidden) renderBellPopover();
    });
    document.addEventListener('click', event => {
        if (!bellPopover || bellPopover.hidden) return;
        if (bellPopover.contains(event.target) || event.target.closest?.('.notification-button')) return;
        const popoverTop = bellPopover.getBoundingClientRect().top;
        // The header area above the panel dismisses it; clicks beside or below
        // the panel leave it open so its notification and price alert controls work.
        if (event.clientY < popoverTop) {
            bellPopover.hidden = true;
            setHeaderPopoverButtonState(activeBellButton, false);
        }
    });
    document.addEventListener('click', (e) => {
        const btn = e.target.closest('.notification-button');
        if (btn) {
            e.preventDefault();
            e.stopPropagation();
            if (!bellPopover) {
                bellPopover = document.createElement('div');
                bellPopover.className = 'header-popover notification-popover';
                bellPopover.hidden = true;
                document.body.appendChild(bellPopover);
                bellPopover.addEventListener('click', event => {
                    event.stopPropagation();
                    const deleteNotification = event.target.closest('[data-delete-notification]');
                    if (deleteNotification) {
                        confirmDeleteNotification(deleteNotification.dataset.deleteNotification);
                        return;
                    }
                    if (event.target.closest('[data-clear-all-notifications]')) {
                        confirmDeleteNotification('', true);
                        return;
                    }
                    if (event.target.closest('[data-mark-notifications-read]')) {
                        markNotificationsRead();
                        renderBellPopover();
                    }
                    const remove = event.target.closest('[data-remove-price-alert]');
                    if (remove) {
                        const next = readLocalList(PRICE_ALERTS_KEY).filter(alert => alert.id !== remove.dataset.removePriceAlert);
                        try { localStorage.setItem(PRICE_ALERTS_KEY, JSON.stringify(next)); } catch {}
                        persistAccountUiChange('DELETE', `/api/price-alerts/${encodeURIComponent(remove.dataset.removePriceAlert)}`);
                        renderBellPopover();
                    }
                });
                bellPopover.addEventListener('submit', event => {
                    if (!event.target.matches('.price-alert-form')) return;
                    event.preventDefault();
                    const form = event.target;
                    const values = new FormData(form);
                    const base = String(values.get('symbol') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(USDT|USD)$/, '');
                    const target = Number(values.get('target'));
                    const step = Number(values.get('step'));
                    if (!base || !(target > 0) || !(step > 0)) return;
                    const next = readLocalList(PRICE_ALERTS_KEY);
                    const symbol = `${base}USDT`;
                    const direction = values.get('direction') === 'above' ? 'above' : 'below';
                    const duplicate = next.some(alert => {
                        const existingSymbol = String(alert.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(USDT|USD)$/, '') + 'USDT';
                        return existingSymbol === symbol
                            && alert.direction === direction
                            && Math.abs(Number(alert.nextPrice) - target) < Math.max(target * 1e-9, 1e-10)
                            && Math.abs(Number(alert.step) - step) < Math.max(step * 1e-9, 1e-10)
                            && String(alert.exchange || 'bybit').toLowerCase() === 'bybit';
                    });
                    if (duplicate) {
                        priceAlertFormNotice = getUserPrefs().language === 'ru'
                            ? 'Такой алерт уже добавлен.'
                            : 'This price alert already exists.';
                        renderBellPopover();
                        return;
                    }
                    priceAlertFormNotice = '';
                    if (next.length >= MAX_PRICE_ALERTS) {
                        renderBellPopover();
                        return;
                    }
                    const alert = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, symbol, direction, nextPrice: target, step, exchange: 'bybit', lastPrice: null };
                    next.push(alert);
                    saveLocalList(PRICE_ALERTS_KEY, next);
                    persistAccountUiChange('POST', '/api/price-alerts', {
                        id: alert.id, symbol: alert.symbol, direction: alert.direction,
                        next_price: alert.nextPrice, step: alert.step, exchange: alert.exchange,
                        last_price: alert.lastPrice
                    });
                    renderBellPopover();
                    pollPriceAlerts();
                });
            }
            activeBellButton = btn;
            const willOpen = bellPopover.hidden;
            bellPopover.hidden = !willOpen;
            setHeaderPopoverButtonState(btn, willOpen);
            if (willOpen) {
                renderBellPopover();
                positionBellPopover(btn);
                synchronizeAccountUiState().then(() => {
                    if (bellPopover.hidden) return;
                    if (accountUiSnapshotReady) markNotificationsRead();
                    renderBellPopover();
                    positionBellPopover(btn);
                    pollPriceAlerts();
                });
                pollPriceAlerts();
            }
            return;
        }
    });
    window.addEventListener('resize', () => { if (bellPopover && !bellPopover.hidden) positionBellPopover(activeBellButton); });
    window.addEventListener('scroll', () => { if (bellPopover && !bellPopover.hidden) positionBellPopover(activeBellButton); }, true);
    window.addEventListener('load', () => {
        pollPriceAlerts();
        // Check often enough to catch short-lived moves across a price level.
        window.setInterval(pollPriceAlerts, 15_000);
    });
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden) pollPriceAlerts();
    });
    window.addEventListener('tradelog:notifications-updated', () => {
        if (bellPopover && !bellPopover.hidden) markNotificationsRead();
        if (bellPopover && !bellPopover.hidden) renderBellPopover();
    });
    window.addEventListener('load', () => window.setInterval(() => {
        readAppNotifications();
        refreshNotificationBell();
        if (bellPopover && !bellPopover.hidden) renderBellPopover();
    }, 60_000));
}

setupBellButton();

document.addEventListener('DOMContentLoaded', () => {
    initHeaderControls((rangeKey) => {
        applyAnalyticsRange(rangeKey);
    });
});

function filterTradesByRange(trades, rangeKey) {
    if (!Array.isArray(trades)) return [];
    const effectiveRange = ['7d', '30d', '90d', 'all'].includes(rangeKey) || /^day:\d{4}-\d{2}-\d{2}$/.test(rangeKey || '') ? rangeKey : getDefaultDateRange();
    if (effectiveRange === 'all') return trades;
    if (effectiveRange.startsWith('day:')) {
        const [year, month, day] = effectiveRange.slice(4).split('-').map(Number);
        const start = new Date(year, month - 1, day).getTime();
        const end = start + 86400000;
        return trades.filter((trade) => {
            const ts = new Date(trade.date || trade.close_time || trade.timestamp || trade.closed_at || '').getTime();
            return Number.isFinite(ts) && ts >= start && ts < end;
        });
    }
    const daysMap = { '7d': 7, '30d': 30, '90d': 90 };
    const days = daysMap[effectiveRange] ?? 90;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;

    return trades.filter((t) => {
        const rawDate = t.date || t.close_time || t.timestamp || t.closed_at;
        if (!rawDate) return false;
        const ts = new Date(rawDate).getTime();
        return Number.isFinite(ts) && ts >= cutoff;
    });
}

function setupCalendarButton(onRangeChange) {
    const calBtn = document.querySelector('.calendar-button');
    if (!calBtn) return;

    const ranges = [
        { key: '7d', label: 'Last 7 Days' },
        { key: '30d', label: 'Last 30 Days' },
        { key: '90d', label: 'Last 90 Days' },
        { key: 'all', label: 'All Time' }
    ];
    let activeRange = '30d';
    let popover = null;

    function positionPopover() {
        if (!popover) return;
        const rect = calBtn.getBoundingClientRect();
        popover.style.top = `${rect.bottom + window.scrollY + 8}px`;
        popover.style.left = `${Math.max(12, rect.right + window.scrollX - popover.offsetWidth)}px`;
    }

    calBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (!popover) {
            popover = document.createElement('div');
            popover.className = 'header-popover';
            popover.hidden = true;
            popover.innerHTML = ranges.map(r => `
                <button type="button" class="header-popover-option ${r.key === activeRange ? 'is-active' : ''}" data-range="${r.key}">
                    ${r.label}
                </button>
            `).join('');

            popover.addEventListener('click', (ev) => {
                ev.stopPropagation();
                const opt = ev.target.closest('[data-range]');
                if (!opt) return;

                activeRange = opt.dataset.range;
                const chosen = ranges.find(x => x.key === activeRange);
                if (chosen) {
                    calBtn.innerHTML = `<i class="fi fi-tr-calendar-clock"></i> ${chosen.label}`;
                }

                popover.querySelectorAll('[data-range]').forEach(el => {
                    el.classList.toggle('is-active', el.dataset.range === activeRange);
                });

                popover.hidden = true;
                if (typeof onRangeChange === 'function') {
                    onRangeChange(activeRange);
                }
            });

            document.body.appendChild(popover);
        }

        const willOpen = popover.hidden;
        popover.hidden = !willOpen;
        if (willOpen) {
            positionPopover();
        }
    });

    document.addEventListener('click', (e) => {
        if (popover && !popover.hidden && !popover.contains(e.target) && !calBtn.contains(e.target)) {
            popover.hidden = true;
        }
    });
}

const DATE_RANGE_STORAGE_KEY = 'tradelog_active_date_range_v2';
function readSavedDateRange() {
    try {
        const saved = localStorage.getItem(DATE_RANGE_STORAGE_KEY);
        const isCustomDay = /^day:\d{4}-\d{2}-\d{2}$/.test(saved || '');
        const customDayIsAvailable = isCustomDay && (PRO_STATE.isPro || new Date(`${saved.slice(4)}T12:00:00`) >= new Date(Date.now() - 90 * 86400000));
        if ((['7d', '30d', '90d'].includes(saved) || saved === 'all' || customDayIsAvailable)) return saved;
    } catch {}
    return getDefaultDateRange();
}
let activeDateRange = readSavedDateRange();

window.applyPlanDateRange = () => {
    activeDateRange = getDefaultDateRange();
    try { localStorage.setItem(DATE_RANGE_STORAGE_KEY, activeDateRange); } catch {}
    if (typeof window.refreshCalendarRangeControl === 'function') window.refreshCalendarRangeControl();
    return applyAnalyticsRange(activeDateRange);
};

function summarizePeriodTrades(trades) {
    let pnl = 0, wins = 0, losses = 0, grossWin = 0, grossLoss = 0;
    for (const trade of trades) {
        const value = Number(trade.pnl) || 0;
        pnl += value;
        if (value > 0) { wins++; grossWin += value; }
        else if (value < 0) { losses++; grossLoss += Math.abs(value); }
    }
    return { pnl, wins, losses, grossWin, grossLoss, count: trades.length,
        winRate: wins + losses ? wins / (wins + losses) * 100 : 0,
        profitFactor: grossLoss ? grossWin / grossLoss : grossWin };
}

function periodChange(current, previous) {
    if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
    if (previous === 0) return current === 0 ? 0 : current > 0 ? 100 : -100;
    return (current - previous) / Math.abs(previous) * 100;
}

function comparisonLabel(rangeKey) {
    if (rangeKey.startsWith('day:')) return 'vs previous day';
    return ({ '7d': 'vs previous week', '30d': 'vs previous month', '90d': 'vs previous 90 days', all: 'vs previous period' })[rangeKey] || 'vs previous period';
}

function updateDashboardPeriodSubtitle() {
    const subtitle = document.getElementById('dashboard-period-subtitle');
    if (!subtitle) return;
    const russian = getUserPrefs().language === 'ru';
    const range = activeDateRange;
    if (range.startsWith('day:')) {
        const [year, month, day] = range.slice(4).split('-').map(Number);
        const date = new Date(year, month - 1, day, 12);
        const formatted = date.toLocaleDateString(russian ? 'ru-RU' : 'en-GB', {
            day: 'numeric', month: 'long', year: 'numeric'
        });
        subtitle.textContent = russian
            ? `Результаты торговли за ${formatted}.`
            : `Here’s your trading performance for ${formatted}.`;
        return;
    }

    const periods = {
        '7d': ['последние 7 дней', 'the last 7 days'],
        '30d': ['последние 30 дней', 'the last 30 days'],
        '90d': ['последние 90 дней', 'the last 90 days'],
        all: ['всё время', 'all time']
    };
    const period = periods[range] || periods['30d'];
    subtitle.textContent = russian
        ? `Результаты торговли за ${period[0]}.`
        : `Here’s your trading performance for ${period[1]}.`;
}

function updateDashboardComparisonLabels(rangeKey) {
    const label = comparisonLabel(rangeKey);
    ['pnl-sub', 'winrate-sub', 'pf-sub', 'trades-sub'].forEach((id) => {
        const metric = document.getElementById(id)?.closest('.data-block');
        const text = metric?.querySelector('.bottom-data p');
        if (text) text.textContent = label;
    });
}

function setChangeLabel(id, value) {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = value === null ? '—' : `${value > 0 ? '+' : ''}${value.toFixed(1)}%`;
    el.style.color = value === null ? '#82909d' : value < 0 ? '#f87171' : '#5CE1A6';
}

let dashboardRangeChart = null;
let dashboardPnlTrades = [];
const PNL_CHART_STYLE_KEY = 'tradelog_pnl_chart_style_v1';
function getPnlChartTheme() {
    return { up: '#5CE1A6', down: '#f87171', grid: 'rgba(255,255,255,.065)', axis: '#9ca3af' };
}
let pnlChartStyle = (() => {
    try { return localStorage.getItem(PNL_CHART_STYLE_KEY) === 'candles' ? 'candles' : 'line'; }
    catch { return 'line'; }
})();

const cumulativePnlCandlestickPlugin = {
    id: 'cumulativePnlCandlesticks',
    afterDatasetsDraw(chart) {
        if (chart.canvas?.id !== 'pnlChart') return;
        const ctx = chart.ctx;
        ctx.save();
        if (chart.config.type === 'bar') {
            const candles = chart.config.data.datasets[0]?.tradePnlCandles || [];
            const meta = chart.getDatasetMeta(0);
            const y = chart.scales.y;
            if (y) candles.forEach((candle, index) => {
                const element = meta.data[index];
                if (!element) return;
                const x = element.x;
                const slotWidth = chart.chartArea ? chart.chartArea.width / Math.max(candles.length, 1) : 14;
                const width = Math.max(6, Math.min(14, slotWidth * .72));
                const color = candle.close >= candle.open ? getPnlChartTheme().up : getPnlChartTheme().down;
                const openY = y.getPixelForValue(candle.open);
                const closeY = y.getPixelForValue(candle.close);
                ctx.strokeStyle = color;
                ctx.fillStyle = color;
                ctx.lineWidth = 1.8;
                ctx.beginPath();
                ctx.moveTo(x, y.getPixelForValue(candle.high));
                ctx.lineTo(x, y.getPixelForValue(candle.low));
                ctx.stroke();
                ctx.fillRect(x - width / 2, Math.min(openY, closeY), width, Math.max(3, Math.abs(closeY - openY)));
            });
        }
        const active = chart.tooltip?.getActiveElements?.()[0];
        if (active && chart.chartArea) {
            ctx.strokeStyle = 'rgba(190, 205, 215, .62)';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 4]);
            ctx.beginPath();
            ctx.moveTo(active.element.x, chart.chartArea.top);
            ctx.lineTo(active.element.x, chart.chartArea.bottom);
            ctx.stroke();
        }
        ctx.restore();
    }
};

function enablePnlCandleInteractions(chart) {
    const canvas = chart.canvas;
    const previous = canvas.__pnlCandleHandlers;
    if (previous) {
        canvas.removeEventListener('dblclick', previous.reset);
        canvas.removeEventListener('pointerdown', previous.pointerDown);
        canvas.removeEventListener('pointermove', previous.pointerMove);
        canvas.removeEventListener('pointerup', previous.pointerEnd);
        canvas.removeEventListener('pointercancel', previous.pointerEnd);
    }
    let drag = null;
    const reset = () => {
        drag = null;
        delete chart.options.scales.y.min;
        delete chart.options.scales.y.max;
        chart.update('none');
    };
    const pointerDown = event => {
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const area = chart.chartArea;
        if (!area || x < area.left || x > area.right || y < area.top || y > area.bottom) return;
        event.preventDefault();
        const yScale = chart.scales.y;
        drag = {
            mode: 'pan-y', pointerId: event.pointerId, startY: y,
            yMin: yScale.min, yMax: yScale.max
        };
        canvas.style.cursor = 'grabbing';
        canvas.setPointerCapture?.(event.pointerId);
    };
    const pointerMove = event => {
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const area = chart.chartArea;
        if (!drag) {
            canvas.style.cursor = area && x >= area.left && x <= area.right && y >= area.top && y <= area.bottom ? 'grab' : 'crosshair';
            return;
        }
        if (event.pointerId !== drag.pointerId) return;
        event.preventDefault();
        const yShift = (y - drag.startY) / area.height * (drag.yMax - drag.yMin) * 1.5;
        chart.options.scales.y.min = drag.yMin + yShift;
        chart.options.scales.y.max = drag.yMax + yShift;
        chart.update('none');
    };
    const pointerEnd = event => {
        if (!drag || (event.pointerId !== undefined && event.pointerId !== drag.pointerId)) return;
        drag = null;
        canvas.style.cursor = 'crosshair';
        if (event.pointerId !== undefined && canvas.hasPointerCapture?.(event.pointerId)) {
            canvas.releasePointerCapture(event.pointerId);
        }
    };
    canvas.addEventListener('dblclick', reset);
    canvas.addEventListener('pointerdown', pointerDown);
    canvas.addEventListener('pointermove', pointerMove);
    canvas.addEventListener('pointerup', pointerEnd);
    canvas.addEventListener('pointercancel', pointerEnd);
    canvas.__pnlCandleHandlers = { reset, pointerDown, pointerMove, pointerEnd };
    canvas.style.touchAction = 'none';
    canvas.style.cursor = 'crosshair';
}

function buildDailyCumulativePnlCandles(trades, rate, timezone) {
    let cumulative = 0;
    const groups = new Map();
    for (const trade of trades) {
        const date = parseTradeFilterDate(trade);
        if (!date) continue;
        const shifted = new Date(date.getTime() + parseTimezoneOffsetHours(timezone) * 3600000);
        const key = shifted.toISOString().slice(0, 10);
        const pnl = Number(trade.pnl) || 0;
        const open = Number((cumulative * rate).toFixed(4));
        cumulative += pnl;
        const close = Number((cumulative * rate).toFixed(4));
        let candle = groups.get(key);
        if (!candle) {
            candle = { key, date, label: formatBalanceAxisDate(date.getTime(), timezone, true), open, high: Math.max(open, close), low: Math.min(open, close), close };
            groups.set(key, candle);
        } else {
            candle.high = Math.max(candle.high, close);
            candle.low = Math.min(candle.low, close);
            candle.close = close;
        }
    }
    return [...groups.values()];
}

function getPreviousComparisonTrades(allTrades, rangeKey) {
    let previousTrades = [];
    if (rangeKey === 'all') {
        const sorted = [...allTrades].sort((a,b) => new Date(a.date || a.close_time || a.timestamp || a.closed_at || 0) - new Date(b.date || b.close_time || b.timestamp || b.closed_at || 0));
        const midpoint = Math.floor(sorted.length / 2);
        return sorted.slice(0, midpoint);
    } else if (rangeKey.startsWith('day:')) {
        const [year, month, day] = rangeKey.slice(4).split('-').map(Number);
        const previousStart = new Date(year, month - 1, day - 1).getTime();
        const currentStart = new Date(year, month - 1, day).getTime();
        previousTrades = allTrades.filter(t => {
            const ts = new Date(t.date || t.close_time || t.timestamp || t.closed_at || '').getTime();
            return Number.isFinite(ts) && ts >= previousStart && ts < currentStart;
        });
    } else {
        const days = ({'7d':7,'30d':30,'90d':90})[rangeKey] || 30;
        const end = Date.now() - days * 86400000;
        previousTrades = allTrades.filter(t => {
            const ts = new Date(t.date || t.close_time || t.timestamp || t.closed_at || '').getTime();
            return Number.isFinite(ts) && ts >= end - days * 86400000 && ts < end;
        });
    }
    return previousTrades;
}

function renderDashboardMetrics(trades, allTrades, rangeKey) {
    updateDashboardComparisonLabels(rangeKey);
    const current = summarizePeriodTrades(trades);
    const previousTrades = getPreviousComparisonTrades(allTrades, rangeKey);
    const previous = summarizePeriodTrades(previousTrades);
    const { currency } = getUserPrefs();
    const pnlEl = document.getElementById('total-pnl');
    if (pnlEl) {
        const sign = current.pnl > 0 ? '+' : current.pnl < 0 ? '−' : '';
        pnlEl.textContent = `${sign}${formatMoneyByCurrency(Math.abs(current.pnl), currency)}`;
        pnlEl.style.color = current.pnl > 0 ? '#5CE1A6' : current.pnl < 0 ? '#f87171' : '#edf3f4';
    }
    const wallet = document.querySelector('.fi-br-wallet');
    if (wallet) { wallet.style.color = current.pnl < 0 ? '#f87171' : current.pnl > 0 ? '#5CE1A6' : '#9ca3af'; wallet.style.backgroundColor = current.pnl < 0 ? 'rgba(248,113,113,.16)' : 'rgba(92,225,166,.14)'; }
    const put = (id, value) => { const el = document.getElementById(id); if (el) el.textContent = value; };
    put('win-rate', `${current.winRate.toFixed(1)}%`);
    put('profit-factor', current.profitFactor.toFixed(2));
    put('total-trades', String(current.count));
    put('winning-trades', String(current.wins));
    put('losing-trades', String(current.losses));
    setChangeLabel('pnl-sub', periodChange(current.pnl, previous.pnl));
    setChangeLabel('winrate-sub', periodChange(current.winRate, previous.winRate));
    setChangeLabel('pf-sub', periodChange(current.profitFactor, previous.profitFactor));
    setChangeLabel('trades-sub', periodChange(current.count, previous.count));
}

function getSelectedDayChartBounds(timezone) {
    const match = String(activeDateRange).match(/^day:(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const [, year, month, day] = match;
    const localDayStart = Date.UTC(Number(year), Number(month) - 1, Number(day));
    const utcStart = localDayStart - parseTimezoneOffsetHours(timezone) * 3600000;
    return { min: utcStart, max: utcStart + 24 * 3600000 };
}

function getTradePnlChartXAxis(timezone, categoryLabels, axisColor = '#9ca3af') {
    const bounds = getSelectedDayChartBounds(timezone);
    if (!bounds) {
        return {
            type: 'linear', min: -.5, max: Math.max(.5, categoryLabels.length - .5), grid: { display: false },
            ticks: {
                color: axisColor, autoSkip: true, maxTicksLimit: 6, maxRotation: 0, minRotation: 0, padding: 12,
                callback: value => categoryLabels[Math.round(value)] || ''
            }
        };
    }
    return {
        type: 'linear', min: bounds.min, max: bounds.max, grid: { display: false },
        ticks: {
            color: axisColor, autoSkip: true, maxTicksLimit: 6, maxRotation: 0, minRotation: 0, padding: 12,
            callback: (value, index) => index === 0
                ? formatBalanceAxisDate(bounds.min, timezone, true)
                : formatBalanceAxisTime(value, timezone)
        }
    };
}

function buildCumulativePnlSeries(trades, rate) {
    let cumulative = 0;
    return trades.map(trade => {
        const pnl = Number(trade.pnl) || 0;
        cumulative += pnl;
        const date = parseTradeFilterDate(trade);
        return {
            x: date?.getTime() ?? NaN,
            y: Number(cumulative.toFixed(4)) * rate,
            pnl
        };
    });
}

function formatCompactChartMoney(value, currency) {
    const config = CURRENCY_RATES[currency] || CURRENCY_RATES.USD;
    const converted = Number(value) || 0;
    const abs = Math.abs(converted);
    const sign = converted < 0 ? '-' : '';
    const unit = config.code === 'USDT' ? ' USDT' : config.symbol;
    const compact = amount => new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(amount);
    if (abs === 0) return config.code === 'USDT' ? '0 USDT' : `${config.symbol}0`;
    if (abs >= 1000000) return `${sign}${unit}${compact(abs / 1000000)}m`;
    if (abs >= 1000) return `${sign}${unit}${compact(abs / 1000)}k`;
    return formatMoneyByCurrency(converted / (config.rate || 1), currency);
}

function renderDashboardPnlChart(trades) {
    const canvas = document.getElementById('pnlChart');
    if (!canvas || typeof Chart === 'undefined') return;
    dashboardPnlTrades = Array.isArray(trades) ? [...trades] : [];
    const chartTheme = getPnlChartTheme();
    const sorted = [...trades].sort((a,b) => new Date(a.date || a.close_time || 0) - new Date(b.date || b.close_time || 0));
    const { currency, timezone } = getUserPrefs();
    const rate = CURRENCY_RATES[currency]?.rate ?? 1;
    const series = buildCumulativePnlSeries(sorted, rate);
    const acc = sorted.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
    const intraday = activeDateRange.startsWith('day:');
    const values = series.map(point => point.y);
    const labels = sorted.map(t => formatChartDate(t.date || t.close_time || '', activeDateRange === 'all'));
    const color = acc < 0 ? chartTheme.down : chartTheme.up;
    const badge = document.getElementById('total-pnl-badge');
    if (badge) { badge.textContent = formatSignedMoney(acc, currency); badge.style.color = color; badge.classList.toggle('negative', acc < 0); }
    if (dashboardRangeChart) dashboardRangeChart.destroy();
    const old = Chart.getChart(canvas); if (old) old.destroy();
    if (pnlChartStyle === 'candles') {
        const candles = buildDailyCumulativePnlCandles(sorted, rate, timezone);
        const candleLabels = candles.map(candle => candle.label);
        dashboardRangeChart = new Chart(canvas.getContext('2d'), {
            type: 'bar',
            data: { labels: candleLabels, datasets: [{ data: candles.map((candle, index) => ({ x: index, y: [candle.low, candle.high] })), tradePnlCandles: candles, backgroundColor: 'rgba(0,0,0,0)', borderWidth: 0, barPercentage: .72, categoryPercentage: .78 }] },
            options: {
                responsive: true, maintainAspectRatio: false, animation: false,
                interaction: { mode: 'index', axis: 'x', intersect: false },
                layout: { padding: { left: 10, right: 6 } },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: 'index', axis: 'x', intersect: false,
                        backgroundColor: 'rgba(10, 15, 19, .97)',
                        titleColor: '#eaf0f3',
                        bodyColor: '#c4cdd2',
                        borderColor: chartTheme.grid, borderWidth: 1,
                        displayColors: false, padding: 10,
                        callbacks: {
                            title: items => candleLabels[Math.round(items[0]?.parsed.x)] || '',
                            label: context => {
                                const candle = candles[context.dataIndex];
                                if (!candle) return '';
                                const isPositive = candle.close >= candle.open;
                                return [
                                    `Open  ${formatMoneyByCurrency(candle.open, currency)}`,
                                    `${isPositive ? 'High' : 'Low'}   ${formatMoneyByCurrency(isPositive ? candle.high : candle.low, currency)}`
                                ];
                            }
                        }
                    }
                },
                scales: {
                    x: { type: 'linear', min: -.5, max: Math.max(.5, candles.length - .5), grid: { display: false }, border: { display: false }, ticks: { color: chartTheme.axis, autoSkip: true, maxTicksLimit: 6, maxRotation: 0, minRotation: 0, padding: 12, callback: value => candleLabels[Math.round(value)] || '' } },
                    y: { position: 'left', grid: { color: chartTheme.grid, drawTicks: false }, border: { display: false }, ticks: { color: chartTheme.axis, font: { size: 10 }, padding: 9, maxTicksLimit: 7, callback: value => formatCompactChartMoney(value, currency) } }
                }
            },
            plugins: [cumulativePnlCandlestickPlugin]
        });
        enablePnlCandleInteractions(dashboardRangeChart);
    } else {
        dashboardRangeChart = new Chart(canvas.getContext('2d'), {
            type: 'line',
            data: {
                labels: intraday ? undefined : labels,
                datasets: [{
                    label: 'Cumulative PnL',
                    data: intraday ? series : values.map((y, x) => ({ x, y })),
                    borderColor: color,
                    segment: { borderColor: cumulativeTrendSegmentColor },
                    borderWidth: 3,
                    tension: .45,
                    cubicInterpolationMode: 'monotone',
                    fill: true,
                    backgroundColor: 'rgba(92,225,166,.045)',
                    pointRadius: intraday ? (series.length === 1 ? 4 : 2) : 0,
                    pointHoverRadius: 5,
                    pointBackgroundColor: intraday ? series.map(point => point.pnl >= 0 ? chartTheme.up : chartTheme.down) : '#0b111e',
                    pointBorderColor: intraday ? series.map(point => point.pnl >= 0 ? chartTheme.up : chartTheme.down) : color,
                    pointBorderWidth: intraday ? 2 : 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                animation: false,
                interaction: { mode: 'index', axis: 'x', intersect: false },
                layout: { padding: { left: 10, right: 6 } },
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        mode: 'index', axis: 'x', intersect: false,
                        callbacks: intraday
                            ? { title: items => { const point = items[0]?.raw; return point ? formatBalanceAxisDateTime(point.x, timezone) : ''; } }
                            : { title: items => labels[Math.round(items[0]?.parsed.x)] || '' }
                    }
                },
                scales: {
                    x: getTradePnlChartXAxis(timezone, labels, chartTheme.axis),
                    y: { grid: { color: 'rgba(255,255,255,.075)', borderDash: [3, 5] }, ticks: { color: chartTheme.axis, callback: value => formatCompactChartMoney(value, currency) } }
                }
            },
            plugins: [cumulativePnlCandlestickPlugin]
        });
        enablePnlCandleInteractions(dashboardRangeChart);
    }
}

async function applyAnalyticsRange(rangeKey) {
    const validRange = ['7d', '30d', '90d', 'all'].includes(rangeKey) || /^day:\d{4}-\d{2}-\d{2}$/.test(rangeKey || '');
    activeDateRange = validRange && (rangeKey === 'all' || PRO_STATE.isPro || !rangeKey.startsWith('day:') || new Date(`${rangeKey.slice(4)}T12:00:00`) >= new Date(Date.now() - 90 * 86400000))
        ? rangeKey
        : getDefaultDateRange();
    updateDashboardPeriodSubtitle();
    try { localStorage.setItem(DATE_RANGE_STORAGE_KEY, activeDateRange); } catch {}

    if (window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)) {
        if (typeof window.renderApiTradesForRange === 'function') {
            window.renderApiTradesForRange();
        }
        const apiTrades = filterTradesByRange(window.apiExchangeTrades, activeDateRange);
        if (document.getElementById('total-pnl')) {
            renderDashboardMetrics(apiTrades, window.apiExchangeTrades, activeDateRange);
            renderDashboardPnlChart(apiTrades);
            if (document.getElementById('setup-list')) {
                renderStrategyPerformance(buildStrategyStatsFromTrades(apiTrades));
            }
        }
        if (document.getElementById('balanceChart') && document.querySelector('[data-chart-mode="balance"].is-active')) {
            await loadBalanceChart();
        }
        if (document.getElementById('analytics-pnl-chart')) await loadAnalyticsBalanceChart();
        if (document.getElementById('win-loss-donut')) {
            renderAnalyticsWinLoss(apiTrades);
            renderTopPairs(apiTrades);
            renderAnalyticsEdgeAi(apiTrades);
            renderAnalyticsRiskControl(apiTrades);
            updateRiskControlRing(apiTrades);
        }
        return;
    }

    if (!allTradesCache.length) {
        try {
            const response = await fetch(`${API_BASE_URL}/api/trades`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            allTradesCache = Array.isArray(data) ? data : (data.trades || data.items || []);
        } catch (error) {
            console.error('Unable to load trades for the selected period:', error);
            return;
        }
    }

    const periodTrades = filterTradesByRange(allTradesCache, activeDateRange);
    if (document.getElementById('balanceChart') && document.querySelector('[data-chart-mode="balance"].is-active')) {
        await loadBalanceChart();
    }
    if (document.getElementById('analytics-pnl-chart')) await loadAnalyticsBalanceChart();
    if (document.getElementById('total-pnl')) {
        renderDashboardMetrics(periodTrades, allTradesCache, activeDateRange);
        renderDashboardPnlChart(periodTrades);
        if (document.getElementById('setup-list')) {
            renderStrategyPerformance(buildStrategyStatsFromTrades(periodTrades));
        }
    }

    if (document.getElementById('trades-table-body')) {
        applyFilters();
    }

    if (document.getElementById('win-loss-donut')) {
        renderAnalyticsWinLoss(periodTrades);
        renderTopPairs(periodTrades);
        renderAnalyticsEdgeAi(periodTrades);
        renderAnalyticsRiskControl(periodTrades);
    }
}

function renderAnalyticsPnlChartFromTrades(trades) {
    const canvas = document.getElementById('pnlChart') || document.getElementById('balanceChart') || document.getElementById('analytics-pnl-chart');
    if (!canvas || typeof Chart === 'undefined') return;
    const sorted = [...trades].sort((a,b) => new Date(a.date || a.close_time || 0) - new Date(b.date || b.close_time || 0));
    const { currency, timezone } = getUserPrefs();
    const rate = CURRENCY_RATES[currency]?.rate ?? 1;
    const series = buildCumulativePnlSeries(sorted, rate);
    const balance = sorted.reduce((sum, trade) => sum + (Number(trade.pnl) || 0), 0);
    const intraday = activeDateRange.startsWith('day:');
    const values = series.map(point => point.y);
    const labels = sorted.map(t => formatChartDate(t.date || t.close_time || '', activeDateRange === 'all'));
    const chartTheme = getPnlChartTheme();
    const color = balance < 0 ? chartTheme.down : chartTheme.up;
    const badge = document.getElementById('analytics-pnl-badge');
    if (badge) { badge.textContent = formatSignedMoney(balance, currency); badge.style.color = color; badge.classList.toggle('negative', balance < 0); }
    if (analyticsPnlChartInstance) analyticsPnlChartInstance.destroy();
    const old = Chart.getChart(canvas); if (old) old.destroy();
    analyticsPnlChartInstance = new Chart(canvas.getContext('2d'), {type:'line',data:{labels:intraday ? undefined : labels,datasets:[{label:'Cumulative PnL',data:intraday ? series : values,borderColor:color,segment:{borderColor:cumulativeTrendSegmentColor},borderWidth:2.5,tension:.4,fill:false,pointRadius:intraday ? (series.length === 1 ? 4 : 2) : 0,pointHoverRadius:5,pointBackgroundColor:intraday ? series.map(point => point.pnl >= 0 ? chartTheme.up : chartTheme.down) : '#0b111e',pointBorderColor:intraday ? series.map(point => point.pnl >= 0 ? chartTheme.up : chartTheme.down) : color,pointBorderWidth:intraday ? 2 : 0}]},options:{responsive:true,maintainAspectRatio:false,animation:false,layout:{padding:{left:10,right:6}},plugins:{legend:{display:false},tooltip:intraday ? {callbacks:{title:items => { const point = items[0]?.raw; return point ? formatBalanceAxisDateTime(point.x, timezone) : ''; }}} : {}},scales:{x:getTradePnlChartXAxis(timezone,labels,chartTheme.axis),y:{grid:{color:chartTheme.grid},ticks:{color:chartTheme.axis}}}}});
}

function renderAnalyticsEdgeAi(trades) {
    const titleEl = document.getElementById('edge-ai-title');
    const descEl = document.getElementById('edge-ai-desc');
    if (!titleEl || !descEl) return;
    const russian = getUserPrefs().language === 'ru';
    if (!trades.length) {
        titleEl.textContent = russian ? 'Недостаточно данных за этот период' : 'Not enough data for this period';
        descEl.textContent = russian ? 'Добавьте или синхронизируйте сделки за выбранный период, чтобы увидеть закономерности.' : 'Log or sync trades in the selected date range to see performance patterns.';
        return;
    }

    const days = russian
        ? ['воскресеньям', 'понедельникам', 'вторникам', 'средам', 'четвергам', 'пятницам', 'субботам']
        : ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
    const dayMap = new Map();
    const comboMap = new Map();

    for (const t of trades) {
        const pnl = Number(t.pnl) || 0;
        const d = t.date ? new Date(t.date) : null;
        if (d && !Number.isNaN(d.getTime())) {
            const idx = d.getDay();
            const cur = dayMap.get(idx) || { sum: 0, count: 0 };
            cur.sum += pnl;
            cur.count += 1;
            dayMap.set(idx, cur);
        }

        const key = `${String(t.pair || 'BTCUSDT').toUpperCase()} · ${String(t.direction || 'LONG').toUpperCase()}`;
        const cCur = comboMap.get(key) || { sum: 0, count: 0 };
        cCur.sum += pnl;
        cCur.count += 1;
        comboMap.set(key, cCur);
    }

    let bestDayIdx = 4;
    let bestDayAvg = -Infinity;
    for (const [idx, st] of dayMap.entries()) {
        const avg = st.sum / st.count;
        if (avg > bestDayAvg) {
            bestDayAvg = avg;
            bestDayIdx = idx;
        }
    }

    let bestCombo = 'BTCUSDT · LONG';
    let bestComboPnl = -Infinity;
    for (const [key, st] of comboMap.entries()) {
        if (st.sum > bestComboPnl) {
            bestComboPnl = st.sum;
            bestCombo = key;
        }
    }

    const { currency } = getUserPrefs();
    titleEl.textContent = russian ? `Лучший результат по ${days[bestDayIdx]}` : `Best performance on ${days[bestDayIdx]}`;
    descEl.textContent = russian
        ? `Средний PnL за этот день: ${formatSignedMoney(bestDayAvg, currency)}. Лучшая комбинация: ${bestCombo} (${formatSignedMoney(bestComboPnl, currency)}).`
        : `Avg PnL on that day: ${formatSignedMoney(bestDayAvg, currency)}. Top combo: ${bestCombo} (${formatSignedMoney(bestComboPnl, currency)}).`;
}

function renderAnalyticsRiskControl(trades) {
    if (!trades.length) {
        const avg = document.getElementById('risk-avg-trade');
        const drawdown = document.getElementById('risk-max-drawdown');
        const ratio = document.getElementById('risk-win-ratio');
        if (avg) avg.textContent = '0.0%';
        if (drawdown) drawdown.textContent = '$0.00';
        if (ratio) ratio.textContent = '0%';
        return;
    }

    let pctSum = 0;
    let pctCount = 0;
    let wins = 0;
    let peak = 0;
    let cum = 0;
    let maxDd = 0;

    for (const t of trades) {
        const pnl = Number(t.pnl) || 0;
        if (pnl > 0) wins++;

        cum += pnl;
        if (cum > peak) peak = cum;
        const dd = peak - cum;
        if (dd > maxDd) maxDd = dd;

        const entry = Number(t.entry_price) || 0;
        const exit = Number(t.exit_price) || 0;
        if (entry > 0 && exit > 0) {
            pctSum += Math.abs((exit - entry) / entry) * 100;
            pctCount++;
        }
    }

    const avgMoveEl = document.getElementById('risk-avg-trade');
    const maxDdEl = document.getElementById('risk-max-drawdown');
    const winRatioEl = document.getElementById('risk-win-ratio');

    if (avgMoveEl) avgMoveEl.textContent = `${(pctCount ? pctSum / pctCount : 0).toFixed(1)}%`;
    if (maxDdEl) maxDdEl.textContent = formatMoneyByCurrency(maxDd, getUserPrefs().currency);
    if (winRatioEl) winRatioEl.textContent = `${((wins / trades.length) * 100).toFixed(0)}%`;
}

async function initAnalyticsPage() {
    const isAnalytics =
        document.getElementById('analytics-pnl-chart') ||
        document.getElementById('top-pairs-list') ||
        document.getElementById('win-loss-donut');
    if (!isAnalytics) return;

    if (window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)) {
        const trades = filterTradesByRange(window.apiExchangeTrades, activeDateRange);
        await loadAnalyticsBalanceChart();
        renderAnalyticsWinLoss(trades);
        renderTopPairs(trades);
        renderAnalyticsEdgeAi(trades);
        renderAnalyticsRiskControl(trades);
        updateRiskControlRing(trades);
        return;
    }

    try {
        const res = await fetch(`${API_BASE_URL}/api/trades`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const trades = Array.isArray(data) ? data : (data.trades || data.items || []);
        allTradesCache = trades;
        const periodTrades = filterTradesByRange(trades, activeDateRange);

        renderAnalyticsWinLoss(periodTrades);
        renderTopPairs(periodTrades);
        renderAnalyticsEdgeAi(periodTrades);
        renderAnalyticsRiskControl(periodTrades);
        updateRiskControlRing(periodTrades);
        await loadAnalyticsBalanceChart();
    } catch (err) {
        console.error('initAnalyticsPage error:', err);
    }
}

async function loadStrategyPerformance() {
    if (window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)) {
    if (typeof window.replaceWithApiTrades === 'function') {
        window.replaceWithApiTrades(window.apiExchangeTrades);
    }
    return;
}
    const listEl = document.getElementById('setup-list');
    const bestMetaEl = document.getElementById('best-setup-meta');

    try {
        const res = await fetch(`${API_BASE_URL}/api/trades`);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const trades = Array.isArray(data) ? data : (data.trades || data.items || []);
        allTradesCache = trades;
        const setups = buildStrategyStatsFromTrades(filterTradesByRange(trades, activeDateRange));
        renderStrategyPerformance(setups);
    } catch (err) {
        console.error('loadStrategyPerformance error:', err);
        if (listEl) {
            listEl.innerHTML = `<p style="color:#6b7280;font-size:13px;padding-left:0;">Failed to load strategy stats</p>`;
        }
        if (bestMetaEl) bestMetaEl.textContent = '—';
    }
}

// === ДАШБОРД, ИСТОРИЯ СДЕЛОК И ИМПОРТ ===
function formatSignedPct(val) {
    const num = Number(val) || 0;
    const sign = num > 0 ? '+' : '';
    return `${sign}${num.toFixed(1)}%`;
}

async function loadStats() {
    if (window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)) {
    if (typeof window.replaceWithApiTrades === 'function') {
        window.replaceWithApiTrades(window.apiExchangeTrades);
    }
    return;
}
    try {
        const response = await fetch(`${API_BASE_URL}/api/trades`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const data = await response.json();
        allTradesCache = Array.isArray(data) ? data : (data.trades || data.items || []);
        await applyAnalyticsRange(activeDateRange);
    } catch (error) {
        console.error('Ошибка загрузки статистики дашборда:', error);
    }
}

let pnlChartInstance = null;

function formatCompactUsd(val) {
    const num = Number(val) || 0;
    const sign = num < 0 ? '-' : '';
    const abs = Math.abs(num);
    if (abs >= 1000) {
        const k = (abs / 1000).toFixed(1).replace(/\.0$/, '');
        return `${sign}$${k}k`;
    }
    return `${sign}$${abs.toFixed(0)}`;
}

async function loadPnlChart() {
    const existingChart = Chart.getChart('pnlChart');
    if (existingChart) existingChart.destroy();
    if (window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)) {
    if (typeof window.replaceWithApiTrades === 'function') {
        window.replaceWithApiTrades(window.apiExchangeTrades);
    }
    return;
}
    const canvas = document.getElementById('pnlChart');
    if (!canvas) return;

    try {
        if (!allTradesCache.length) {
            const response = await fetch(`${API_BASE_URL}/api/trades`);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            allTradesCache = Array.isArray(data) ? data : (data.trades || data.items || []);
        }
        renderDashboardPnlChart(filterTradesByRange(allTradesCache, activeDateRange));
    } catch (err) {
        console.error('loadPnlChart error:', err);
    }
}



async function loadBalanceChart() {
    return loadAccountBalanceHistory({
        canvasId: 'balanceChart',
        emptyId: 'balance-chart-empty',
        badgeId: 'total-pnl-badge',
        showProModal: true
    });
}

async function loadAnalyticsBalanceChart() {
    return loadAccountBalanceHistory({
        canvasId: 'analytics-pnl-chart',
        emptyId: 'analytics-balance-empty',
        badgeId: 'analytics-balance-badge',
        showProModal: false
    });
}

async function loadAccountBalanceHistory({ canvasId, emptyId, badgeId, showProModal }) {
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === 'undefined') return;
    if (!PRO_STATE.isPro && showProModal) {
        openProModal('account-balance');
        return;
    }

    const emptyState = document.getElementById(emptyId);
    if (!PRO_STATE.isPro) {
        if (emptyState) emptyState.hidden = true;
        return;
    }
    const badge = document.getElementById(badgeId);
    let exchange = '';
    try {
        exchange = localStorage.getItem('tradelog_balance_exchange_v1') || '';
        if (!exchange) {
            const positionsSnapshot = JSON.parse(localStorage.getItem(CURRENT_POSITIONS_STORAGE_KEY) || 'null');
            exchange = positionsSnapshot?.exchange || '';
        }
    } catch {}

    try {
        if (!exchange) {
            renderAccountBalanceChart([], emptyState, badge, canvas);
            return;
        }
        const query = new URLSearchParams({
            exchange,
            limit: '100000',
            granularity: activeDateRange.startsWith('day:') ? 'intraday' : 'daily'
        });
        const selectedDay = activeDateRange.match(/^day:(\d{4})-(\d{2})-(\d{2})$/);
        if (selectedDay) {
            const localMidnightUtc = Date.UTC(Number(selectedDay[1]), Number(selectedDay[2]) - 1, Number(selectedDay[3]))
                - parseTimezoneOffsetHours(getUserPrefs().timezone) * 3600000;
            query.set('start', new Date(localMidnightUtc).toISOString());
            query.set('end', new Date(localMidnightUtc + 86400000).toISOString());
        }
        const response = await fetch(`${API_BASE_URL}/api/exchanges/balance-history?${query.toString()}`);
        const data = await response.json();
        if (!response.ok) throw new Error(data?.detail || `HTTP ${response.status}`);
        const snapshots = Array.isArray(data) ? data : [];
        renderAccountBalanceChart(filterTradesByRange(snapshots, activeDateRange), emptyState, badge, canvas);
    } catch (error) {
        console.error('Unable to load exchange account balance history:', error);
        renderAccountBalanceChart([], emptyState, badge, canvas);
        if (emptyState) emptyState.textContent = 'Could not load balance history. Restart the backend and sync the exchange again.';
    }
}

function aggregateBalanceSnapshotsByPeriod(snapshots, rangeKey) {
    const intraday = String(rangeKey || '').startsWith('day:');
    if (intraday) return snapshots;

    const now = new Date();
    const todayKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
    const buckets = new Map();
    const todayPoints = [];
    for (const point of snapshots) {
        const date = new Date(point.date);
        if (Number.isNaN(date.getTime())) continue;
        const bucket = `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
        if (bucket === todayKey) {
            todayPoints.push(point);
            continue;
        }
        // Points are chronological, so the final snapshot is that period's closing equity.
        buckets.set(bucket, point);
    }
    return [...buckets.values(), ...todayPoints].sort((a, b) => new Date(a.date) - new Date(b.date));
}

function renderAccountBalanceChart(snapshots, emptyState, badge, canvas) {
    const existing = Chart.getChart(canvas);
    if (existing) existing.destroy();
    const points = [...snapshots].sort((a, b) => new Date(a.date) - new Date(b.date));
    if (!points.length) {
        if (badge) { badge.textContent = '—'; badge.style.color = '#82909d'; badge.classList.remove('negative'); }
        if (emptyState) emptyState.hidden = false;
        return;
    }

    if (emptyState) emptyState.hidden = true;
    const { currency, timezone } = getUserPrefs();
    const rate = CURRENCY_RATES[currency]?.rate ?? 1;
    const periodPoints = aggregateBalanceSnapshotsByPeriod(points, activeDateRange);
    // Keep the entire date span while limiting plotted samples for a responsive chart.
    const chartPoints = periodPoints.length > 3000
        ? Array.from({ length: 3000 }, (_, index) => periodPoints[Math.round(index * (periodPoints.length - 1) / 2999)])
        : periodPoints;
    const values = chartPoints.map(point => Number(point.balance_usd) * rate);
    const shiftedDates = chartPoints.map(point => {
        const date = new Date(point.date);
        return Number.isNaN(date.getTime()) ? null : new Date(date.getTime() + parseTimezoneOffsetHours(timezone) * 3600000);
    });
    const firstValidDate = shiftedDates.find(Boolean);
    const lastValidDate = [...shiftedDates].reverse().find(Boolean);
    const sameLocalDay = Boolean(firstValidDate && lastValidDate &&
        firstValidDate.getUTCFullYear() === lastValidDate.getUTCFullYear() &&
        firstValidDate.getUTCMonth() === lastValidDate.getUTCMonth() &&
        firstValidDate.getUTCDate() === lastValidDate.getUTCDate());
    const shortRange = activeDateRange.startsWith('day:') || sameLocalDay ||
        Boolean(firstValidDate && lastValidDate && lastValidDate - firstValidDate <= 24 * 3600000);
    const labels = chartPoints.map((point, index) => shortRange && index > 0
        ? formatBalanceAxisTime(point.date, timezone)
        : formatBalanceAxisDate(point.date, timezone, activeDateRange === 'all' && !shortRange));
    const balance = Number(points[points.length - 1].balance_usd) || 0;
    const chartTheme = getPnlChartTheme();
    const trendColor = values[values.length - 1] >= values[0] ? chartTheme.up : chartTheme.down;
    if (badge) {
        badge.textContent = formatMoneyByCurrency(balance, currency);
        badge.style.color = trendColor;
        badge.classList.toggle('negative', values[values.length - 1] < values[0]);
    }

    new Chart(canvas.getContext('2d'), {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: 'Exchange account balance',
                data: values,
                borderColor: trendColor,
                segment: { borderColor: context => context.p1.parsed.y >= context.p0.parsed.y ? chartTheme.up : chartTheme.down },
                borderWidth: 2.5,
                tension: .25,
                fill: false,
                pointRadius: chartPoints.length === 1 ? 3 : 0,
                pointHoverRadius: 4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            animation: false,
            layout: { padding: { left: 10, right: 6, top: 28 } },
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { display: false } },
            scales: {
                x: { offset: true, grid: { display: false }, ticks: { color: chartTheme.axis, autoSkip: true, maxTicksLimit: 6, maxRotation: 0, minRotation: 0, padding: 12 } },
                y: { grid: { color: chartTheme.grid }, ticks: { color: chartTheme.axis, callback: value => formatMoneyByCurrency(Number(value) / rate, currency) } }
            }
        }
    });
}
async function loadTradeHistoryStats() {
    if (window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)) {
    if (typeof window.replaceWithApiTrades === 'function') {
        window.replaceWithApiTrades(window.apiExchangeTrades);
    }
    return;
}
    try {
        const response = await fetch(`${API_BASE_URL}/api/chart-data`);
        if (!response.ok) return;
        const data = await response.json();

        const { currency } = getUserPrefs();
        const totalTrades = data.total_trades || 0;
        const winRate = data.win_rate || 0;
        const winningTrades = Math.round((totalTrades * winRate) / 100);
        const losingTrades = totalTrades - winningTrades;

        const avgPnl = totalTrades > 0 ? data.total_pnl / totalTrades : 0;
        const pnlColor = avgPnl >= 0 ? '#5CE1A6' : '#f87171';

        const totalTradesEl = document.getElementById('total-trades');
        if (totalTradesEl) totalTradesEl.textContent = totalTrades;

        const winningTradesEl = document.getElementById('winning-trades');
        if (winningTradesEl) winningTradesEl.textContent = winningTrades;

        const losingTradesEl = document.getElementById('losing-trades');
        if (losingTradesEl) losingTradesEl.textContent = losingTrades;

        const avgPnlEl = document.getElementById('avg-pnl');
        if (avgPnlEl) {
            avgPnlEl.textContent = formatSignedMoney(avgPnl, currency);
            avgPnlEl.style.color = pnlColor;
        }
    } catch (error) {
        console.error('Ошибка загрузки статистики истории сделок:', error);
    }
}

let currentPage = 1;
const pageSize = 4;
let allTradesCache = [];
let filteredTradesCache = [];
let currentFilter = 'all';
let searchQuery = '';
let advancedTradeFilters = { from: '', to: '', pnlMin: '', pnlMax: '', percentMin: '', percentMax: '', strategy: '' };

function parseTradeFilterDate(trade) {
    const raw = trade?.date ?? trade?.closed_at ?? trade?.close_time ?? trade?.timestamp ?? trade?.created_at;
    if (raw === null || raw === undefined || raw === '') return null;
    if (typeof raw === 'number' || /^\d{10,13}$/.test(String(raw))) {
        const numeric = Number(raw);
        const timestamp = numeric < 1e12 ? numeric * 1000 : numeric;
        const date = new Date(timestamp);
        return Number.isNaN(date.getTime()) ? null : date;
    }
    const date = new Date(raw);
    return Number.isNaN(date.getTime()) ? null : date;
}

function parseSignedFilterNumber(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return null;
    const normalized = text.replace(/[−–—]/g, '-').replace(',', '.');
    if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(normalized)) return NaN;
    const value = Number(normalized);
    return Number.isFinite(value) ? value : NaN;
}

function matchesAdvancedTradeFilters(trade) {
    const { from, to, pnlMin, pnlMax, percentMin, percentMax, strategy } = advancedTradeFilters;
    const date = parseTradeFilterDate(trade);
    if ((from || to) && !date) return false;
    if (from && date < new Date(`${from}T00:00:00`)) return false;
    if (to && date > new Date(`${to}T23:59:59.999`)) return false;

    const pnl = Number(trade?.pnl) || 0;
    if (pnlMin !== '' && pnl < Number(pnlMin)) return false;
    if (pnlMax !== '' && pnl > Number(pnlMax)) return false;

    if (percentMin !== '' || percentMax !== '') {
        const percent = getTradePnlPercent(trade);
        if (percent === null) return false;
        if (percentMin !== '' && percent < Number(percentMin)) return false;
        if (percentMax !== '' && percent > Number(percentMax)) return false;
    }

    if (strategy === '__none__' && String(trade?.strategy || '').trim()) return false;
    if (strategy && strategy !== '__none__' && String(trade?.strategy || '').trim() !== strategy) return false;
    return true;
}

function populateTradeStrategyFilter(select) {
    if (!select) return;
    const trades = window.hasActiveApiTrades
        ? (Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : [])
        : (Array.isArray(allTradesCache) ? allTradesCache : []);
    const strategies = [...new Set(trades.map(trade => String(trade.strategy || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
    const current = advancedTradeFilters.strategy;
    select.innerHTML = '<option value="">All strategies</option><option value="__none__">No strategy assigned</option>' +
        strategies.map(name => `<option value="${name.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}">${name.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</option>`).join('');
    select.value = current;
}

function initTradeAdvancedTools() {
    const panel = document.getElementById('trade-advanced-filters');
    const toggle = document.getElementById('trade-filters-toggle');
    const exportButton = document.getElementById('trade-export-button');
    if (!panel || !toggle) return;

    const fields = ['from', 'to', 'pnlMin', 'pnlMax', 'percentMin', 'percentMax', 'strategy'];
    const readForm = () => Object.fromEntries(fields.map(key => [key, panel.elements.namedItem(key)?.value || '']));
    const syncForm = () => fields.forEach(key => { if (panel.elements.namedItem(key)) panel.elements.namedItem(key).value = advancedTradeFilters[key]; });
    const numberFields = ['pnlMin', 'pnlMax', 'percentMin', 'percentMax'];
    numberFields.forEach(key => {
        const input = panel.elements.namedItem(key);
        input?.addEventListener('input', () => input.setCustomValidity(''));
    });

    toggle.addEventListener('click', () => {
        const opening = panel.hidden;
        panel.hidden = !opening;
        toggle.setAttribute('aria-expanded', String(opening));
        if (opening) {
            populateTradeStrategyFilter(panel.elements.namedItem('strategy'));
            syncForm();
        }
    });

    panel.addEventListener('submit', event => {
        event.preventDefault();
        const nextFilters = readForm();
        for (const key of numberFields) {
            const input = panel.elements.namedItem(key);
            const parsed = parseSignedFilterNumber(nextFilters[key]);
            if (Number.isNaN(parsed)) {
                input?.setCustomValidity(getUserPrefs().language === 'ru'
                    ? 'Введите корректное число. Для убытка укажите знак минус.'
                    : 'Enter a valid number, including a minus sign if needed.');
                input?.reportValidity();
                return;
            }
            nextFilters[key] = parsed === null ? '' : String(parsed);
        }
        for (const [minKey, maxKey] of [['pnlMin', 'pnlMax'], ['percentMin', 'percentMax']]) {
            if (nextFilters[minKey] !== '' && nextFilters[maxKey] !== '' && Number(nextFilters[minKey]) > Number(nextFilters[maxKey])) {
                const maxInput = panel.elements.namedItem(maxKey);
                maxInput?.setCustomValidity(getUserPrefs().language === 'ru'
                    ? 'Максимум должен быть не меньше минимума. Для убытка укажите, например, от −10 до −1.'
                    : 'Maximum must be greater than or equal to minimum. For losses, enter a range such as −10 to −1.');
                maxInput?.reportValidity();
                return;
            }
        }
        advancedTradeFilters = nextFilters;
        syncForm();
        currentPage = 1;
        window.resetApiTradesPage?.();
        if (typeof loadTrades === 'function') loadTrades();
        panel.hidden = true;
        toggle.setAttribute('aria-expanded', 'false');
    });

    document.getElementById('trade-filters-reset')?.addEventListener('click', () => {
        advancedTradeFilters = { from: '', to: '', pnlMin: '', pnlMax: '', percentMin: '', percentMax: '', strategy: '' };
        panel.reset();
        numberFields.forEach(key => panel.elements.namedItem(key)?.setCustomValidity(''));
        currentPage = 1;
        window.resetApiTradesPage?.();
        if (typeof loadTrades === 'function') loadTrades();
    });

    exportButton?.addEventListener('click', () => {
        const rows = window.hasActiveApiTrades && typeof window.getFilteredApiTrades === 'function'
            ? window.getFilteredApiTrades()
            : filteredTradesCache;
        const columns = [
            ['Date', trade => trade.date || trade.closed_at || trade.timestamp || ''],
            ['Pair', trade => trade.pair || ''],
            ['Direction', trade => trade.direction || ''],
            ['Entry', trade => trade.entry_price ?? ''],
            ['Exit', trade => trade.exit_price ?? ''],
            ['PnL', trade => trade.pnl ?? ''],
            ['PnL %', trade => getTradePnlPercent(trade) ?? ''],
            ['Strategy', trade => trade.strategy || ''],
            ['Exchange', trade => trade.exchange || '']
        ];
        const csvEscape = value => `"${String(value ?? '').replace(/"/g, '""')}"`;
        const csv = [columns.map(([label]) => csvEscape(label)).join(','), ...rows.map(trade => columns.map(([, getValue]) => csvEscape(getValue(trade))).join(','))].join('\r\n');
        const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `tradelog-trades-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    });
}

function applyFilters() {
    filteredTradesCache = filterTradesByRange(allTradesCache, activeDateRange).filter((trade) => {
        const pair = (trade.pair || '').toLowerCase();
        const query = searchQuery.toLowerCase();
        const matchesSearch = pair.includes(query);

        const pnl = Number(trade.pnl) || 0;
        const direction = (trade.direction || 'LONG').toUpperCase();

        let matchesTab = true;
        if (currentFilter === 'winners') matchesTab = pnl > 0;
        else if (currentFilter === 'losers') matchesTab = pnl < 0;
        else if (currentFilter === 'long') matchesTab = direction === 'LONG';
        else if (currentFilter === 'short') matchesTab = direction === 'SHORT';

        return matchesSearch && matchesTab && matchesAdvancedTradeFilters(trade);
    });

    currentPage = 1;
    loadTrades();
}

async function loadTrades() {
    if (window.hasActiveApiTrades && typeof window.renderApiTradesTable === 'function') {
    window.renderApiTradesTable();
    return;
}
    if (window.hasActiveApiTrades && Array.isArray(window.apiExchangeTrades)) {
    if (typeof window.replaceWithApiTrades === 'function') {
        window.replaceWithApiTrades(window.apiExchangeTrades);
    }
    return;
}
    try {
        if (allTradesCache.length === 0) {
            const response = await fetch(`${API_BASE_URL}/api/trades`);
            if (!response.ok) throw new Error('Error loading trades');
            allTradesCache = applyTradeStrategyOverrides(await response.json());
            filteredTradesCache = filterTradesByRange(allTradesCache, activeDateRange).filter(trade => {
                const pair = String(trade.pair || '').toLowerCase();
                const pnl = Number(trade.pnl) || 0;
                const direction = String(trade.direction || 'LONG').toUpperCase();
                const matchesTab = currentFilter === 'winners' ? pnl > 0
                    : currentFilter === 'losers' ? pnl < 0
                        : currentFilter === 'long' ? direction === 'LONG'
                            : currentFilter === 'short' ? direction === 'SHORT' : true;
                return pair.includes(searchQuery.toLowerCase()) && matchesTab && matchesAdvancedTradeFilters(trade);
            });
        }
        const { currency, timezone } = getUserPrefs();

        const tbody = document.getElementById('trades-table-body');
        if (!tbody) return;
        tbody.innerHTML = '';

        const startIndex = (currentPage - 1) * pageSize;
        const tradesToDisplay = filteredTradesCache.slice(startIndex, startIndex + pageSize);

        if (tradesToDisplay.length === 0 && currentPage > 1) {
            currentPage--;
            loadTrades();
            return;
        }

        const pagePath = window.location.pathname.toLowerCase();
        const isDashboardPage = pagePath.endsWith('/index.html') || pagePath === 'index.html';
        const hasStrategyActions = isDashboardPage || pagePath.endsWith('/trade-history.html') || pagePath === 'trade-history.html';
        tradesToDisplay.forEach((trade) => {
            const row = document.createElement('tr');
            row.style.borderBottom = '1px solid rgba(255, 255, 255, 0.05)';

            const rawPnl = parseFloat(trade.pnl) || 0;
            const isPositive = rawPnl >= 0;
            const pnlColor = isPositive ? '#5CE1A6' : '#f87171';
            const formattedDate = trade.date ? formatCompactTradeDate(trade.date, timezone) : '—';

            let pnlPercentage = 0;
            const entry = Number(trade.entry_price) || 0;
            const exit = Number(trade.exit_price) || 0;

            if (entry > 0) {
                if ((trade.direction || '').toUpperCase() === 'SHORT') {
                    pnlPercentage = ((entry - exit) / entry) * 100;
                } else {
                    pnlPercentage = ((exit - entry) / entry) * 100;
                }
            }
            if (!isPositive && pnlPercentage > 0) {
                pnlPercentage = -pnlPercentage;
            }

            const percentSign = pnlPercentage >= 0 ? '+' : '';
            const formattedPercent = `${percentSign}${pnlPercentage.toFixed(2)}%`;

            const isLong = (trade.direction || 'LONG').toUpperCase() === 'LONG';
            const badgeBg = isLong ? 'rgba(92, 225, 166, 0.15)' : 'rgba(239, 68, 68, 0.15)';
            const badgeColor = isLong ? '#5CE1A6' : '#f87171';

            row.innerHTML = `
                <td style="padding: 16px 12px; color: #9ca3af; font-size: 14px; white-space: nowrap;">${formattedDate}</td>
                <td style="padding: 16px 12px;">
                    <div style="display: flex; align-items: center; gap: 12px;">
                        ${coinIconMarkup(trade.pair || 'BTCUSDT')}
                        <div>
                            <div style="font-weight: 600; color: #fff; font-size: 14px; letter-spacing: 0.3px;">${trade.pair || 'BTCUSDT'}</div>
                            <div style="font-size: 12px; color: #6b7280; margin-top: 2px;">Perpetual</div>
                        </div>
                    </div>
                </td>
                <td style="padding: 16px 12px;">
                    <span style="background: ${badgeBg}; color: ${badgeColor}; padding: 5px 10px; border-radius: 6px; font-size: 11px; font-weight: 700; letter-spacing: 0.5px;">
                        ${(trade.direction || 'LONG').toUpperCase()}
                    </span>
                </td>
                <td style="padding: 16px 12px; color: #e5e7eb; font-size: 14px; font-weight: 500;">${formatMoneyByCurrency(entry, currency)}</td>
                <td style="padding: 16px 12px; color: #e5e7eb; font-size: 14px; font-weight: 500;">${formatMoneyByCurrency(exit, currency)}</td>
                <td style="padding: 16px 12px;">
                    <div style="color: ${pnlColor}; font-weight: 600; font-size: 14px;">
                        ${formatSignedMoney(rawPnl, currency)}
                    </div>
                    <div style="font-size: 12px; color: ${pnlColor}; margin-top: 2px; font-weight: 500;">
                        ${formattedPercent}
                    </div>
                </td>
                <td style="padding: 16px 12px;">
                    ${trade.strategy
                        ? `<button class="trade-strategy-tag" type="button" data-view-strategy="${encodeURIComponent(String(trade.strategy))}" data-strategy-trade="${encodeURIComponent(String(apiTradeKey(trade)))}">${trade.strategy}</button>`
                        : `<button class="trade-strategy-button" type="button" data-add-strategy-for-trade="${encodeURIComponent(String(apiTradeKey(trade)))}">+ Add Strategy</button>`}
                </td>
                ${hasStrategyActions ? `<td class="trade-action-cell">${trade.strategy ? `<button class="trade-action-button" type="button" aria-label="Strategy actions" aria-haspopup="menu" data-edit-strategy-for-trade="${encodeURIComponent(String(apiTradeKey(trade)))}">•••</button>` : ''}</td>` : ''}
            `;
            tbody.appendChild(row);
        });

        const statsSource = filteredTradesCache.length > 0 ? filteredTradesCache : allTradesCache;
        updateTradeHistoryStats(statsSource);
        updatePaginationUI();
    } catch (error) {
        console.error('Error loading trading history:', error);
    }
}

function nextPage() {
    const maxPage = Math.ceil(filteredTradesCache.length / pageSize) || 1;
    if (currentPage < maxPage) {
        currentPage++;
        loadTrades();
    }
}

function prevPage() {
    if (currentPage > 1) {
        currentPage--;
        loadTrades();
    }
}

function updateTradeHistoryStats(trades) {
    const { currency } = getUserPrefs();
    const list = Array.isArray(trades) ? trades : [];
    const totalEl = document.getElementById('total-trades');
    const winsEl = document.getElementById('winning-trades');
    const lossesEl = document.getElementById('losing-trades');
    const avgEl = document.getElementById('avg-pnl');

    let wins = 0;
    let losses = 0;
    let sumPnl = 0;

    for (const t of list) {
        const pnl = Number(t.pnl) || 0;
        sumPnl += pnl;
        if (pnl > 0) wins++;
        else if (pnl < 0) losses++;
    }

    const avg = list.length > 0 ? sumPnl / list.length : 0;

    if (totalEl) totalEl.textContent = String(list.length);
    if (winsEl) winsEl.textContent = String(wins);
    if (lossesEl) lossesEl.textContent = String(losses);
    if (avgEl) {
        avgEl.textContent = formatSignedMoney(avg, currency);
        avgEl.style.color = avg >= 0 ? '#5CE1A6' : '#f87171';
    }
}

function updatePaginationUI() {
    const pageInfo = document.getElementById('page-info');
    if (pageInfo) {
        const maxPage = Math.ceil(filteredTradesCache.length / pageSize) || 1;
        pageInfo.textContent = getUserPrefs().language === 'ru' ? `Страница ${currentPage} из ${maxPage}` : `Page ${currentPage} of ${maxPage}`;
    }
}

async function handleFileSelect(event) {
    if (event) {
        event.preventDefault();
        event.stopPropagation();
    }

    const input = event && event.target ? event.target : document.getElementById('hiddenFileInput');
    if (!input || !input.files || input.files.length === 0) return;

    const file = input.files[0];
    const formData = new FormData();
    formData.append('file', file);

    try {
        const response = await fetch(`${API_BASE_URL}/api/trades/import`, {
            method: 'POST',
            body: formData
        });

        const data = await response.json();

        if (!response.ok) {
            console.log('Ошибка от сервера:', data.detail);
            showImportError(data.detail || (getUserPrefs().language === 'ru' ? 'Проверьте формат CSV и попробуйте ещё раз.' : 'Check the CSV format and try again.'), 'csv');
            return;
        }

        saveActiveTradeSource('csv');
        allTradesCache = [];
        currentPage = 1;
        const russian = getUserPrefs().language === 'ru';
        const importedCount = Number(data.imported_count) || Number(String(data.message || '').match(/\d+/)?.[0]) || 0;
        const importDescription = russian
            ? (data.message || `Импортировано сделок: ${importedCount}`)
            : importedCount
                ? `${importedCount} trades imported. CSV data is now active in the journal.`
                : 'CSV trades are now active in the journal.';
        showImportSuccess(
            russian ? 'CSV импортирован' : 'CSV import complete',
            importDescription
        );
        try {
            await Promise.all([loadStats(), loadTradeHistoryStats(), loadTrades()]);
        } catch (refreshError) {
            console.warn('CSV import succeeded, but the journal refresh failed:', refreshError);
        }
    } catch (error) {
        console.error('Ошибка сети или скрипта:', error);
        showImportError(getUserPrefs().language === 'ru' ? 'Не удалось обработать файл. Проверьте формат и попробуйте ещё раз.' : 'The file could not be processed. Check its format and try again.', 'csv');
    } finally {
        if (input) input.value = '';
    }
}

function showImportSuccess(title, description) {
    const overlay = document.querySelector('.overlay-success');
    if (!overlay) return;
    const importTitle = String(title || '').toLowerCase();
    if (importTitle.includes('csv') || importTitle.includes('api') || importTitle.includes('синхронизац')) {
        const russian = getUserPrefs().language === 'ru';
        const isApi = importTitle.includes('api') || importTitle.includes('синхронизац');
        addAppNotification(
            russian ? (isApi ? 'Синхронизация API завершена' : 'Импорт CSV завершён') : (isApi ? 'API sync complete' : 'CSV import complete'),
            String(description || ''),
            'import'
        );
    }
    const russian = getUserPrefs().language === 'ru';
    const titleEl = overlay.querySelector('[data-import-success-title]');
    const descEl = overlay.querySelector('[data-import-success-description]');
    if (titleEl) titleEl.textContent = title;
    if (descEl) descEl.textContent = description;
    const returnButton = overlay.querySelector('.return-home-button');
    const closeButton = overlay.querySelector('[data-import-success-close]');
    if (returnButton) returnButton.textContent = russian ? 'Вернуться в журнал' : 'Return to journal';
    if (closeButton) closeButton.textContent = russian ? 'Закрыть' : 'Close';
    // Keep the success dialog open until its own close button is used. Do not
    // route it through transient notifications or any auto-dismiss timer.
    overlay.hidden = false;
    overlay.style.display = 'flex';
    void overlay.offsetWidth;
    overlay.classList.add('active', 'is-visible');
    overlay.setAttribute('aria-hidden', 'false');
}

function showImportError(message, retrySource = 'csv') {
    const overlay = document.querySelector('.overlay-non-success');
    if (!overlay) return;
    const russian = getUserPrefs().language === 'ru';
    const titleEl = overlay.querySelector('[data-import-error-title]');
    const descEl = overlay.querySelector('[data-import-error-description]');
    const retryButton = overlay.querySelector('[data-import-retry]');
    if (titleEl) titleEl.textContent = russian ? 'Не удалось импортировать' : 'Import could not be completed';
    if (descEl) descEl.textContent = message;
    if (retryButton) retryButton.textContent = russian ? 'Попробовать ещё раз' : 'Try again';
    const closeButton = overlay.querySelector('[data-import-error-close]');
    if (closeButton) closeButton.textContent = russian ? 'Закрыть' : 'Close';
    overlay.dataset.retrySource = retrySource;
    showOverlayElement(overlay, 'active');
}

function retryImport() {
    const overlay = document.querySelector('.overlay-non-success');
    const source = overlay?.dataset.retrySource || 'csv';
    hideOverlay();
    if (source === 'api') {
        setTimeout(() => window.openApiModal?.(), 100);
    } else {
        setTimeout(() => document.getElementById('hiddenFileInput')?.click(), 100);
    }
}

const returnHome = () => {
    const overlaySuccess = document.querySelector('.overlay-success');
    if (!overlaySuccess) {
        window.closeModal?.();
        window.location.href = 'index.html';
        return;
    }
    hideOverlayElement(overlaySuccess, 'active', () => {
        window.closeModal?.();
        window.location.href = 'index.html';
    });
};

const hideOverlay = () => {
    const overlayNonSuccess = document.querySelector('.overlay-non-success');
    if (overlayNonSuccess) hideOverlayElement(overlayNonSuccess, 'active');
};

document.addEventListener('click', (event) => {
    if (event.target.closest('[data-import-success-close]')) {
        event.preventDefault();
        event.stopPropagation();
        const overlay = document.querySelector('.overlay-success');
        hideOverlayElement(overlay, 'active');
        overlay?.setAttribute('aria-hidden', 'true');
        window.closeModal?.();
    }
    if (event.target.closest('[data-import-error-close]')) {
        event.preventDefault();
        event.stopPropagation();
        hideOverlay();
    }
});



(() => {
    const STORAGE_KEY = 'tradelog_api_exchange_trades_v1';

    function getTrades() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY) || sessionStorage.getItem(STORAGE_KEY);
            const arr = raw ? JSON.parse(raw) : [];
            const unique = dedupeApiTrades(arr);
            if (Array.isArray(arr) && arr.length) localStorage.setItem(STORAGE_KEY, JSON.stringify(unique));
            return unique;
        } catch {
            return [];
        }
    }

    function fmtNum(v) {
        return formatMoneyByCurrency(Number(v) || 0, getUserPrefs().currency);
    }

    function fmtSigned(v) {
        const n = Number(v) || 0;
        const sign = n >= 0 ? '+' : '-';
        return `${sign}${formatMoneyByCurrency(Math.abs(n), getUserPrefs().currency)}`;
    }

    function summarizeTrades(trades) {
        let pnl = 0;
        let wins = 0;
        let losses = 0;
        let grossWin = 0;
        let grossLoss = 0;

        for (const trade of trades) {
            const value = Number(trade.pnl) || 0;
            pnl += value;
            if (value > 0) {
                wins++;
                grossWin += value;
            } else if (value < 0) {
                losses++;
                grossLoss += Math.abs(value);
            }
        }

        return {
            pnl,
            winRate: wins + losses ? (wins / (wins + losses)) * 100 : 0,
            profitFactor: grossLoss ? grossWin / grossLoss : grossWin,
            count: trades.length
        };
    }

    function renderAllApiData(trades, updateSource = true) {
        const incoming = Array.isArray(trades) ? trades : [];
        if (updateSource) {
            window.apiExchangeTrades = incoming;
            window.hasActiveApiTrades = window.activeTradeSource === 'api';
        }
        const list = filterTradesByRange(Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : incoming, activeDateRange);
        updateDashboardComparisonLabels(activeDateRange);
        if (typeof window.renderApiTradesTable === 'function') {
            window.renderApiTradesTable();
        }

        let totalPnl = 0;
        let wins = 0;
        let losses = 0;
        let grossWin = 0;
        let grossLoss = 0;

        for (const t of list) {
            const pnl = Number(t.pnl) || 0;
            totalPnl += pnl;
            if (pnl > 0) {
                wins++;
                grossWin += pnl;
            } else if (pnl < 0) {
                losses++;
                grossLoss += Math.abs(pnl);
            }
        }

        const total = list.length;
        const decided = wins + losses;
        const winRate = decided > 0 ? ((wins / decided) * 100).toFixed(1) : '0.0';
        const pf = grossLoss > 0 ? (grossWin / grossLoss).toFixed(2) : (grossWin > 0 ? grossWin.toFixed(2) : '0.00');
        const avgPnl = total > 0 ? totalPnl / total : 0;

        const setTxt = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };

        const pnlSign = totalPnl > 0 ? '+' : totalPnl < 0 ? '−' : '';
        setTxt('total-pnl', `${pnlSign}${formatMoneyByCurrency(Math.abs(totalPnl), getUserPrefs().currency)}`);
        setTxt('win-rate', `${winRate}%`);
        setTxt('profit-factor', pf);
        setTxt('total-trades', String(total));
        setTxt('winning-trades', String(wins));
        setTxt('losing-trades', String(losses));
        setTxt('avg-pnl', fmtSigned(avgPnl));

        const comparisonSource = Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : incoming;
        const currentComparison = summarizePeriodTrades(list);
        const previousComparison = summarizePeriodTrades(getPreviousComparisonTrades(comparisonSource, activeDateRange));
        setChangeLabel('pnl-sub', periodChange(currentComparison.pnl, previousComparison.pnl));
        setChangeLabel('winrate-sub', periodChange(currentComparison.winRate, previousComparison.winRate));
        setChangeLabel('pf-sub', periodChange(currentComparison.profitFactor, previousComparison.profitFactor));
        setChangeLabel('trades-sub', periodChange(currentComparison.count, previousComparison.count));
        const pnlEl = document.getElementById('total-pnl');
        if (pnlEl) pnlEl.style.color = totalPnl > 0 ? '#5CE1A6' : totalPnl < 0 ? '#f87171' : '#edf3f4';
        const wallet = document.querySelector('.fi-br-wallet');
        if (wallet) {
            wallet.style.color = totalPnl < 0 ? '#f87171' : totalPnl > 0 ? '#5CE1A6' : '#9ca3af';
            wallet.style.backgroundColor = totalPnl < 0 ? 'rgba(248,113,113,.16)' : 'rgba(92,225,166,.14)';
        }

        const setupList = document.getElementById('setup-list');
        if (setupList) {
            const taggedTrades = list.filter((trade) => String(trade.strategy || '').trim());
            renderStrategyPerformance(buildStrategyStatsFromTrades(taggedTrades));
        }

        renderDashboardPnlChart(list);
    }

    window.replaceWithApiTrades = (rawTrades) => {
        if (DEMO_DASHBOARD_MODE) {
            window.apiExchangeTrades = DEMO_DASHBOARD_TRADES;
            window.activeTradeSource = 'api';
            window.hasActiveApiTrades = true;
            renderAllApiData(DEMO_DASHBOARD_TRADES);
            return DEMO_DASHBOARD_TRADES;
        }
        const incoming = dedupeApiTrades(migrateLegacyBybitTradeDirections(Array.isArray(rawTrades) ? rawTrades : []));
        const previous = dedupeApiTrades(migrateLegacyBybitTradeDirections(Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : []));
        const keyFor = apiTradeKey;
        const overrides = readTradeStrategyOverrides();
        const incomingLegacyCounts = new Map();
        incoming.forEach((trade) => {
            const legacyKey = legacyApiTradeKey(trade);
            incomingLegacyCounts.set(legacyKey, (incomingLegacyCounts.get(legacyKey) || 0) + 1);
        });
        const previousByLegacy = new Map();
        previous.forEach((trade) => {
            const legacyKey = legacyApiTradeKey(trade);
            const matches = previousByLegacy.get(legacyKey) || [];
            matches.push(trade);
            previousByLegacy.set(legacyKey, matches);
        });
        const byId = new Map(previous.map((trade) => [String(keyFor(trade)), trade]));
        incoming.forEach((trade) => {
            const key = String(keyFor(trade));
            let prior = byId.get(key);
            let priorKey = key;
            const legacyKey = legacyApiTradeKey(trade);
            if (!prior && incomingLegacyCounts.get(legacyKey) === 1) {
                const legacyMatches = previousByLegacy.get(legacyKey) || [];
                if (legacyMatches.length === 1) {
                    prior = legacyMatches[0];
                    priorKey = String(keyFor(prior));
                    if (priorKey !== key) byId.delete(priorKey);
                }
            }
            const override = overrides[key] || (incomingLegacyCounts.get(legacyKey) === 1 ? overrides[legacyKey] : null);
            const source = override ? { ...trade, ...override } : trade;
            const isCleared = Object.prototype.hasOwnProperty.call(source, 'strategy_cleared')
                ? source.strategy_cleared === true
                : prior?.strategy_cleared === true;
            const withStrategy = isCleared
                ? { ...source, strategy: '', strategy_id: '', strategy_image: '', strategy_cleared: true }
                : source.strategy
                    ? { ...source, strategy_image: source.strategy_image ?? prior?.strategy_image }
                    : prior?.strategy
                        ? { ...source, strategy: prior.strategy, strategy_id: prior.strategy_id, strategy_image: source.strategy_image ?? prior.strategy_image, strategy_cleared: prior.strategy_cleared === true }
                        : source.strategy_image == null && prior?.strategy_image
                            ? { ...source, strategy_image: prior.strategy_image }
                            : source;
            byId.set(key, withStrategy);
        });
        const list = Array.from(byId.values());
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch {}
        window.apiExchangeTrades = list;
        saveActiveTradeSource('api');
        renderAllApiData(list);
        return list;
    };

    window.renderApiTradesForRange = () => renderAllApiData(window.apiExchangeTrades, false);

    // Запускаем после того, как все старые load* уже отработали
    window.addEventListener('load', () => {
        const saved = getTrades();
        if (!DEMO_DASHBOARD_MODE && saved.length > 0 && window.activeTradeSource === 'api') {
            setTimeout(() => renderAllApiData(saved), 50);
        }
    });
})();

(() => {
    const API_PAGE_SIZE = 6;
    let apiPage = 1;
    let apiFilter = 'all';
    let apiSearch = '';

    function getFilteredApiTrades() {
        const list = applyTradeStrategyOverrides(Array.isArray(window.apiExchangeTrades) ? window.apiExchangeTrades : []);
        window.apiExchangeTrades = list;
        const q = apiSearch.trim().toLowerCase();

        return filterTradesByRange(list, activeDateRange).filter((t) => {
            const pair = String(t.pair || '').toLowerCase();
            const ex = String(t.exchange || '').toLowerCase();
            const matchesSearch = !q || pair.includes(q) || ex.includes(q);

            const pnl = Number(t.pnl) || 0;
            const dir = String(t.direction || 'LONG').toUpperCase();

            let matchesFilter = true;
            if (apiFilter === 'winners') matchesFilter = pnl > 0;
            else if (apiFilter === 'losers') matchesFilter = pnl < 0;
            else if (apiFilter === 'long') matchesFilter = dir === 'LONG';
            else if (apiFilter === 'short') matchesFilter = dir === 'SHORT';

            return matchesSearch && matchesFilter && matchesAdvancedTradeFilters(t);
        });
    }

    window.getFilteredApiTrades = getFilteredApiTrades;
    window.resetApiTradesPage = () => { apiPage = 1; };

    function fmtPrice(val) {
        if (val === null || val === undefined || val === '') return '—';
        const num = Number(val);
        if (Number.isNaN(num)) return '—';
        return formatMoneyByCurrency(num, getUserPrefs().currency);
    }

    function fmtPnl(val) {
        const num = Number(val) || 0;
        const sign = num >= 0 ? '+' : '-';
        return `${sign}${formatMoneyByCurrency(Math.abs(num), getUserPrefs().currency)}`;
    }

    window.renderApiTradesTable = function renderApiTradesTable() {
        const tbody = document.getElementById('trades-table-body');
        if (!tbody) return false;

        if (!window.hasActiveApiTrades || !Array.isArray(window.apiExchangeTrades) || !window.apiExchangeTrades.length) {
            const pagePath = window.location.pathname.toLowerCase();
            const hasStrategyActions = pagePath.endsWith('/index.html') || pagePath.endsWith('/trade-history.html') || pagePath === 'index.html' || pagePath === 'trade-history.html';
            tbody.innerHTML = `<tr><td colspan="${hasStrategyActions ? 8 : 7}" style="padding:20px;text-align:center;color:#9ca3af;">No API trades</td></tr>`;
            return true;
        }

        const filtered = getFilteredApiTrades();
        const pagePath = window.location.pathname.toLowerCase();
        const isDashboard = pagePath.includes('index.html');
        const hasStrategyActions = isDashboard || pagePath.endsWith('/trade-history.html') || pagePath === 'trade-history.html';

        let rows;
        let totalPages = 1;

        if (isDashboard) {
            rows = filtered.slice(0, API_PAGE_SIZE);
        } else {
            totalPages = Math.max(1, Math.ceil(filtered.length / API_PAGE_SIZE));
            if (apiPage > totalPages) apiPage = totalPages;
            const start = (apiPage - 1) * API_PAGE_SIZE;
            rows = filtered.slice(start, start + API_PAGE_SIZE);
        }

        if (!rows.length) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="${hasStrategyActions ? 8 : 7}" style="padding:20px;text-align:center;color:#9ca3af;">No API trades match the filter</td>
                </tr>
            `;
        } else {
            tbody.innerHTML = rows.map((t) => {
                const pnl = Number(t.pnl) || 0;
                const pnlColor = pnl > 0 ? '#5CE1A6' : pnl < 0 ? '#f87171' : '#9ca3af';
                const dir = String(t.direction || 'LONG').toUpperCase();
                const isLong = dir === 'LONG';
                const parsedDate = t.date ? new Date(t.date) : null;
                const dt = parsedDate && !Number.isNaN(parsedDate.getTime()) ? formatCompactTradeDate(parsedDate, getUserPrefs().timezone) : '—';

                return `
                    <tr style="border-bottom:1px solid rgba(255,255,255,0.05);">
                <td style="padding:14px 12px;color:#9ca3af;font-size:13px;">${dt}</td>
                        <td style="padding:14px 12px;font-weight:600;color:#fff;">
                            <span class="trade-pair-cell">${coinIconMarkup(t.pair || 'BTCUSDT')}<span>${t.pair || 'PAIR'} <small>(${t.exchange || 'bybit'})</small></span></span>
                        </td>
                        <td style="padding:14px 12px;">
                            <span style="padding:4px 8px;border-radius:6px;font-size:11px;font-weight:700;background:${isLong ? 'rgba(92,225,166,0.15)' : 'rgba(239,68,68,0.15)'};color:${isLong ? '#5CE1A6' : '#f87171'};">
                                ${dir}
                            </span>
                        </td>
                        <td style="padding:14px 12px;color:#d1d5db;">${fmtPrice(t.entry_price)}</td>
                        <td style="padding:14px 12px;color:#d1d5db;">${fmtPrice(t.exit_price)}</td>
                        <td class="trade-pnl-cell" style="padding:14px 12px;font-weight:600;color:${pnlColor};">
                            <span class="trade-pnl-amount" style="color:${pnlColor};">${fmtPnl(pnl)}</span>${getTradePnlPercent(t) === null ? '' : `<div class="trade-pnl-percent" style="color:${pnlColor}">${getTradePnlPercent(t) > 0 ? '+' : ''}${getTradePnlPercent(t).toFixed(2)}%</div>`}
                        </td>
                        <td class="trade-strategy-cell">
                            ${t.strategy ? `<button class="trade-strategy-tag" type="button" data-view-strategy="${encodeURIComponent(String(t.strategy))}" data-strategy-trade="${encodeURIComponent(String(apiTradeKey(t)))}">${t.strategy}</button>` : `<button class="trade-strategy-button" type="button" data-add-strategy-for-trade="${encodeURIComponent(String(apiTradeKey(t)))}">+ Add Strategy</button>`}
                        </td>
                        ${hasStrategyActions ? `<td class="trade-action-cell">${t.strategy ? `<button class="trade-action-button" type="button" aria-label="Strategy actions" aria-haspopup="menu" data-edit-strategy-for-trade="${encodeURIComponent(String(apiTradeKey(t)))}">•••</button>` : ''}</td>` : ''}
                    </tr>
                `;
            }).join('');
        }

        // Счётчики на trade-history.html (если есть элементы)
        const wins = filtered.filter((t) => (Number(t.pnl) || 0) > 0).length;
        const losses = filtered.filter((t) => (Number(t.pnl) || 0) < 0).length;
        const sumPnl = filtered.reduce((acc, t) => acc + (Number(t.pnl) || 0), 0);
        const avgPnl = filtered.length ? sumPnl / filtered.length : 0;

        const setText = (id, val) => {
            const el = document.getElementById(id);
            if (el) el.textContent = val;
        };
        setText('total-trades', String(filtered.length));
        setText('winning-trades', String(wins));
        setText('losing-trades', String(losses));
        setText('avg-pnl', fmtPnl(avgPnl));
        const averagePnlEl = document.getElementById('avg-pnl');
        if (averagePnlEl) averagePnlEl.style.color = avgPnl > 0 ? '#5CE1A6' : avgPnl < 0 ? '#f87171' : '#9ca3af';

        // Индикатор страницы (если есть на trade-history.html)
        const pageInfo = document.getElementById('page-info') || document.querySelector('[data-page-info]');
        if (pageInfo && !isDashboard) {
            pageInfo.textContent = getUserPrefs().language === 'ru' ? `Страница ${apiPage} из ${totalPages}` : `Page ${apiPage} of ${totalPages}`;
        }

        return true;
    };

    document.addEventListener('DOMContentLoaded', () => {
        // Фильтры (All Trades / Winners / Losers / Long / Short)
        document.querySelectorAll('.filter-buttons button, [data-filter]').forEach((btn) => {
            btn.addEventListener('click', () => {
                if (!window.hasActiveApiTrades) return;
                const raw = (btn.dataset.filter || btn.textContent || 'all').trim().toLowerCase();
                if (raw.includes('winner')) apiFilter = 'winners';
                else if (raw.includes('loser')) apiFilter = 'losers';
                else if (raw.includes('long')) apiFilter = 'long';
                else if (raw.includes('short')) apiFilter = 'short';
                else apiFilter = 'all';

                apiPage = 1;
                window.renderApiTradesTable();
            });
        });

        // Поиск по символу
        const searchInput = document.getElementById('symbol-search') || document.querySelector('input[type="search"], input[placeholder*="symbol" i]');
        if (searchInput) {
            searchInput.addEventListener('input', (e) => {
                if (!window.hasActiveApiTrades) return;
                apiSearch = e.target.value || '';
                apiPage = 1;
                window.renderApiTradesTable();
            });
        }

        // Кнопки Previous / Next
        document.querySelectorAll('button').forEach((btn) => {
            const txt = btn.textContent.trim().toLowerCase();
            if (txt === 'next') {
                btn.addEventListener('click', () => {
                    if (!window.hasActiveApiTrades) return;
                    const totalPages = Math.max(1, Math.ceil(getFilteredApiTrades().length / API_PAGE_SIZE));
                    if (apiPage < totalPages) {
                        apiPage++;
                        window.renderApiTradesTable();
                    }
                });
            } else if (txt === 'previous' || txt === 'prev') {
                btn.addEventListener('click', () => {
                    if (!window.hasActiveApiTrades) return;
                    if (apiPage > 1) {
                        apiPage--;
                        window.renderApiTradesTable();
                    }
                });
            }
        });

        if (window.hasActiveApiTrades) {
            window.renderApiTradesTable();
        }
    });
})();

document.addEventListener('DOMContentLoaded', () => {
    const chart = document.querySelector('.chart');
    const modeButtons = document.querySelectorAll('[data-chart-mode]');
    if (!chart || !modeButtons.length) return;

    const chartViews = chart.querySelectorAll('.pnl-chart-box');
    const chartTitle = chart.querySelector('.chart-header-data h2');
    const styleTabs = chart.querySelector('.chart-style-tabs');
    const styleButtons = chart.querySelectorAll('[data-pnl-chart-style]');
    const updateStyleTabs = (showBalance) => {
        if (styleTabs) styleTabs.hidden = showBalance;
        styleButtons.forEach(button => {
            const active = button.dataset.pnlChartStyle === pnlChartStyle;
            button.classList.toggle('is-active', active);
            button.setAttribute('aria-pressed', String(active));
        });
    };
    updateStyleTabs(false);

    styleButtons.forEach(button => {
        button.addEventListener('click', () => {
            pnlChartStyle = button.dataset.pnlChartStyle === 'candles' ? 'candles' : 'line';
            try { localStorage.setItem(PNL_CHART_STYLE_KEY, pnlChartStyle); } catch {}
            updateStyleTabs(false);
            renderDashboardPnlChart(dashboardPnlTrades);
        });
    });

    modeButtons.forEach((button) => {
        button.addEventListener('click', () => {
            const showBalance = button.dataset.chartMode === 'balance';
            modeButtons.forEach((item) => {
                const active = item === button;
                item.classList.toggle('is-active', active);
                item.setAttribute('aria-pressed', String(active));
            });
            chartViews.forEach((view, index) => {
                view.hidden = showBalance ? index === 0 : index !== 0;
            });
            updateStyleTabs(showBalance);
            if (chartTitle) chartTitle.textContent = showBalance ? 'Account Balance' : 'Cumulative PnL';
            if (showBalance) loadBalanceChart();
            else loadPnlChart();
        });
    });
});
