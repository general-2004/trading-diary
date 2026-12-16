(() => {
    const STORAGE_KEY = 'tradelog_app_theme_v1';
    const themes = {
        classic: { up: '#5CE1A6', down: '#f87171', grid: 'rgba(255,255,255,.065)', axis: '#9ca3af' },
        studio: { up: '#72c8a9', down: '#d47c83', grid: 'rgba(190,205,195,.10)', axis: '#a5b1aa' },
        midnight: { up: '#50e2bb', down: '#fb6685', grid: 'rgba(153,177,215,.12)', axis: '#9aacc8' },
        paper: { up: '#16834f', down: '#cf4f5c', grid: 'rgba(39,66,51,.14)', axis: '#61736a' }
    };
    let activeTheme = 'classic';

    function readTheme() {
        try {
            const saved = localStorage.getItem(STORAGE_KEY);
            return Object.hasOwn(themes, saved) ? saved : 'classic';
        } catch { return 'classic'; }
    }

    function renderSelection() {
        document.querySelectorAll('[data-app-theme-choice]').forEach(button => {
            const selected = button.dataset.appThemeChoice === activeTheme;
            button.classList.toggle('is-selected', selected);
            button.setAttribute('aria-pressed', String(selected));
        });
    }

    function applyTheme(theme, save = true) {
        activeTheme = Object.hasOwn(themes, theme) ? theme : 'classic';
        document.documentElement.dataset.appTheme = activeTheme;
        renderSelection();
        if (save) {
            try { localStorage.setItem(STORAGE_KEY, activeTheme); } catch {}
        }
        window.dispatchEvent(new CustomEvent('tradelog-theme-change', { detail: { theme: activeTheme } }));
    }

    window.TradeLogTheme = {
        current: () => activeTheme,
        palette: () => themes[activeTheme],
        apply: theme => applyTheme(theme)
    };

    const initialize = () => {
        applyTheme(readTheme(), false);
        document.querySelectorAll('[data-app-theme-choice]').forEach(button => {
            button.addEventListener('click', () => applyTheme(button.dataset.appThemeChoice));
        });
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initialize, { once: true });
    else initialize();
})();
