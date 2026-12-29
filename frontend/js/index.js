(() => {
    const localApiFallback = ['localhost', '127.0.0.1'].includes(window.location.hostname) || window.location.protocol === 'file:'
        ? 'http://127.0.0.1:8000'
        : '';
    const apiBase = String(window.TRADING_DIARY_API_URL || localApiFallback).replace(/\/$/, '');
    const nativeFetch = window.fetch.bind(window);
    const appScript = new URL('./app.js?v=trade-strategy-actions-20261226-7', document.currentScript.src).href;
    const AUTH_USER_HINT_KEY = 'tradelog_auth_user_hint_v1';
    if ('serviceWorker' in navigator && (window.location.protocol === 'https:' || window.location.hostname === 'localhost')) {
        navigator.serviceWorker.register(new URL('sw.js', window.location.href).href).catch(() => {});
    }
    let activeUser = null;
    let authResolver;
    const authReady = new Promise((resolve) => { authResolver = resolve; });
    const text = {
        en: {
            title: 'Welcome to TradeLog', subtitle: 'Create an account to keep your trading journal private and synced.',
            login: 'Sign in', register: 'Create account', email: 'Email', password: 'Password',
            passwordHint: 'At least 12 characters', submitLogin: 'Sign in', submitRegister: 'Create account',
            switchLogin: 'Already have an account? Sign in', switchRegister: 'New to TradeLog? Create an account',
            logout: 'Sign out', accountMenu: 'Account menu', network: 'Could not reach the server. Try again.', invalid: 'Email or password is incorrect.',
            generic: 'Something went wrong. Please try again.', footerTagline: 'A focused journal for reviewing your trades and improving your process.',
            product: 'Product', account: 'Account', getStarted: 'Get started', about: 'About TradeLog', dashboard: 'Dashboard',
            tradeHistory: 'Trade History', analytics: 'Analytics', settings: 'Settings', importCsv: 'Import CSV', plans: 'Plans',
            privacy: 'Privacy Policy', terms: 'Terms of Use', feedback: 'Feedback',
            footerNote: 'Your trading journal, organized around your process.', faqTitle: 'Frequently asked questions',
            faq: [
                ['Is CSV import available on the Free plan?', 'Yes. You can import trades with a CSV file on any plan. Use the template in the Import Trades section to prepare your file.'],
                ['What exchange data syncs on Free and Pro?', 'Free syncs open positions from Binance or Bybit. OKX API sync is a Pro option. Pro also adds closed trade sync, extended Bybit history, account balance snapshots, and advanced analytics.'],
                ['Can TradeLog place trades or withdraw funds?', 'No. Create an exchange API key with read-only permissions only. Keep trading and withdrawals disabled.'],
                ['How do I connect an exchange?', 'Open Import Trades, choose Connect via API, select Binance, Bybit, or OKX, then enter your API key and secret with read-only permissions.']
            ]
        },
        ru: {
            title: 'Добро пожаловать в TradeLog', subtitle: 'Создайте аккаунт, чтобы журнал сделок был доступен только вам.',
            login: 'Войти', register: 'Создать аккаунт', email: 'Электронная почта', password: 'Пароль',
            passwordHint: 'Не менее 12 символов', submitLogin: 'Войти', submitRegister: 'Создать аккаунт',
            switchLogin: 'Уже есть аккаунт? Войти', switchRegister: 'Впервые в TradeLog? Создать аккаунт',
            logout: 'Выйти', accountMenu: 'Меню аккаунта', network: 'Не удалось связаться с сервером. Попробуйте ещё раз.', invalid: 'Неверная почта или пароль.',
            generic: 'Что-то пошло не так. Попробуйте ещё раз.', footerTagline: 'Удобный журнал для анализа сделок и улучшения торгового процесса.',
            product: 'Продукт', account: 'Аккаунт', getStarted: 'Начать', about: 'О TradeLog', dashboard: 'Панель',
            tradeHistory: 'История сделок', analytics: 'Аналитика', settings: 'Настройки', importCsv: 'Импорт CSV', plans: 'Тарифы',
            privacy: 'Политика конфиденциальности', terms: 'Условия использования', feedback: 'Обратная связь',
            footerNote: 'Торговый журнал, который помогает держать процесс под контролем.', faqTitle: 'Частые вопросы',
            faq: [
                ['Импорт CSV доступен на бесплатном тарифе?', 'Да. CSV-файл со сделками можно импортировать на любом тарифе. Шаблон можно скачать в разделе импорта сделок.'],
                ['Какие данные биржи синхронизируются на Free и Pro?', 'На Free синхронизируются открытые позиции Binance или Bybit. Подключение OKX через API доступно в Pro. Также Pro добавляет закрытые сделки, расширенную историю Bybit, снимки баланса и продвинутую аналитику.'],
                ['Может ли TradeLog совершать сделки или выводить средства?', 'Нет. Создавайте API-ключ только с правами чтения. Торговля и вывод средств должны быть отключены.'],
                ['Как подключить биржу?', 'Откройте импорт сделок, выберите подключение через API, укажите Binance, Bybit или OKX и введите API-ключ и секрет с правами только на чтение.']
            ]
        }
    };

    const originalStorage = {
        localGet: Storage.prototype.getItem,
        localSet: Storage.prototype.setItem,
        localRemove: Storage.prototype.removeItem,
        sessionGet: Storage.prototype.getItem,
        sessionSet: Storage.prototype.setItem,
        sessionRemove: Storage.prototype.removeItem
    };

    function readUserHint() {
        try {
            const raw = originalStorage.localGet.call(localStorage, AUTH_USER_HINT_KEY);
            const user = raw ? JSON.parse(raw) : null;
            return user && user.id && user.email ? user : null;
        } catch { return null; }
    }

    function writeUserHint(user) {
        const hint = {
            id: user.id,
            email: user.email,
            plan: user.plan || 'free',
            plan_expires_at: user.plan_expires_at || null,
            is_pro: Boolean(user.is_pro)
        };
        try { originalStorage.localSet.call(localStorage, AUTH_USER_HINT_KEY, JSON.stringify(hint)); } catch {}
    }

    function clearUserHint() {
        try { originalStorage.localRemove.call(localStorage, AUTH_USER_HINT_KEY); } catch {}
    }

    function warmNavigationTarget(event) {
        const link = event.target.closest?.('a[href]');
        if (!link || link.target || link.hasAttribute('download')) return;
        let target;
        try { target = new URL(link.href, window.location.href); } catch { return; }
        if (target.origin !== window.location.origin || target.pathname === window.location.pathname) return;
        if (!/\.html?$/i.test(target.pathname)) return;
        const href = target.href;
        if (document.querySelector(`link[rel="prefetch"][href="${CSS.escape(href)}"]`)) return;
        const prefetch = document.createElement('link');
        prefetch.rel = 'prefetch';
        prefetch.as = 'document';
        prefetch.href = href;
        document.head.appendChild(prefetch);
    }

    document.addEventListener('pointerover', warmNavigationTarget, { passive: true });
    document.addEventListener('focusin', warmNavigationTarget, { passive: true });

    function scopeStorage(user) {
        const prefix = `tradelog:user:${user.id}:`;
        const proto = Storage.prototype;
        proto.getItem = function (key) { return originalStorage.localGet.call(this, prefix + String(key)); };
        proto.setItem = function (key, value) { return originalStorage.localSet.call(this, prefix + String(key), value); };
        proto.removeItem = function (key) { return originalStorage.localRemove.call(this, prefix + String(key)); };
        activeUser = user;
        window.currentUser = user;
    }

    function locale() {
        try {
            const saved = activeUser && originalStorage.localGet.call(localStorage, `tradelog:user:${activeUser.id}:tradelog_user_prefs`);
            return JSON.parse(saved || '{}').language === 'ru' ? 'ru' : 'en';
        } catch { return 'en'; }
    }

    function showGate(message = '') {
        document.body.classList.add('auth-pending');
        let root = document.getElementById('auth-root');
        if (!root) {
            root = document.createElement('div');
            root.id = 'auth-root';
            root.innerHTML = `
                <style>
                    body.auth-pending > :not(#auth-root) { visibility: hidden !important; }
                    #auth-root { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; padding: 22px; background: rgba(8,12,15,.97); color: #eef3f6; font-family: inherit; }
                    #auth-root * { box-sizing: border-box; }
                    .auth-card { width: min(100%, 440px); padding: 34px; border: 1px solid #29343a; border-radius: 20px; background: #11181d; box-shadow: 0 24px 80px #0008; }
                    .auth-brand { margin: 0 0 24px; color: #5ce1a6; font-size: 15px; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
                    .auth-card h1 { margin: 0 0 10px; font-size: clamp(24px, 5vw, 30px); }
                    .auth-card p { color: #9eacb8; line-height: 1.55; }
                    .auth-card form { display: grid; gap: 16px; margin-top: 24px; }
                    .auth-card label { display: grid; gap: 7px; color: #b7c3cc; font-size: 13px; }
                    .auth-card input { width: 100%; padding: 13px 14px; border: 1px solid #2a353d; border-radius: 10px; background: #0c1216; color: #f4f7f9; font: inherit; }
                    .auth-card input:focus { outline: 2px solid #5ce1a655; border-color: #5ce1a6; }
                    .auth-submit { min-height: 48px; border: 0; border-radius: 10px; background: #5ce1a6; color: #07130e; font: inherit; font-weight: 750; cursor: pointer; }
                    .auth-switch { padding: 8px; border: 0; background: transparent; color: #5ce1a6; font: inherit; cursor: pointer; }
                    .auth-error { min-height: 18px; margin: 0; color: #ff777d !important; font-size: 13px; }
                    @media (max-width: 520px) { .auth-card { padding: 26px 22px; } }
                </style>
                <section class="auth-card" role="dialog" aria-modal="true" aria-labelledby="auth-title">
                    <div class="auth-brand">TradeLog</div>
                    <h1 id="auth-title"></h1><p class="auth-subtitle"></p>
                    <form autocomplete="on">
                        <label><span data-copy="email"></span><input name="email" type="email" autocomplete="email" required maxlength="320"></label>
                        <label><span data-copy="password"></span><input name="password" type="password" autocomplete="current-password" required minlength="12"></label>
                        <p class="auth-error" role="alert"></p>
                        <button class="auth-submit" type="submit"></button>
                        <button class="auth-switch" type="button"></button>
                    </form>
                </section>`;
            document.head.appendChild(root.querySelector('style'));
            document.body.appendChild(root);
        }
        const lang = locale();
        const copy = text[lang];
        const card = root.querySelector('.auth-card');
        const form = root.querySelector('form');
        if (!form.dataset.bound) {
            form.dataset.mode = 'login';
            form.dataset.bound = 'true';
            form.addEventListener('submit', async (event) => {
                event.preventDefault();
                const mode = form.dataset.mode;
                const submit = form.querySelector('.auth-submit');
                const error = form.querySelector('.auth-error');
                const payload = Object.fromEntries(new FormData(form).entries());
                submit.disabled = true;
                error.textContent = '';
                try {
                    const response = await nativeFetch(`${apiBase}/api/auth/${mode === 'register' ? 'register' : 'login'}`, {
                        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload)
                    });
                    const data = await response.json().catch(() => ({}));
                    if (!response.ok) throw new Error(data.detail || copy.generic);
                    acceptUser(data);
                } catch (err) {
                    error.textContent = err instanceof TypeError ? copy.network : err.message || copy.generic;
                } finally { submit.disabled = false; }
            });
            form.querySelector('.auth-switch').addEventListener('click', () => {
                form.dataset.mode = form.dataset.mode === 'login' ? 'register' : 'login';
                form.querySelector('[name="password"]').autocomplete = form.dataset.mode === 'register' ? 'new-password' : 'current-password';
                renderCopy();
            });
        }
        function renderCopy() {
            const register = form.dataset.mode === 'register';
            card.querySelector('#auth-title').textContent = register ? copy.register : copy.login;
            card.querySelector('.auth-subtitle').textContent = copy.subtitle;
            root.querySelectorAll('[data-copy]').forEach((el) => { el.textContent = copy[el.dataset.copy]; });
            const pw = form.querySelector('[name="password"]');
            pw.placeholder = register ? copy.passwordHint : '';
            pw.minLength = register ? 12 : 1;
            form.querySelector('.auth-submit').textContent = register ? copy.submitRegister : copy.submitLogin;
            form.querySelector('.auth-switch').textContent = register ? copy.switchLogin : copy.switchRegister;
            form.querySelector('.auth-error').textContent = message;
        }
        renderCopy();
    }

    function acceptUser(user) {
        const appAlreadyLoaded = window.currentUser?.id === user.id && document.querySelector('script[data-tradelog-app]');
        const appLoadedForAnotherUser = Boolean(document.querySelector('script[data-tradelog-app]')) && window.currentUser?.id !== user.id;
        writeUserHint(user);
        if (appLoadedForAnotherUser) {
            window.location.reload();
            return;
        }
        scopeStorage(user);
        const root = document.getElementById('auth-root');
        if (root) root.remove();
        document.body.classList.remove('auth-pending');
        authResolver(user);
        if (appAlreadyLoaded) {
            window.setProStatus?.(user);
            return;
        }
        const profile = document.querySelector('.navigation > .user');
        const oldToggle = profile?.querySelector(':scope > a');
        oldToggle?.remove();
        const avatar = profile?.querySelector(':scope > .user-initials');
        if (profile && avatar) {
            const trigger = document.createElement('button');
            trigger.type = 'button';
            trigger.className = 'user-initials user-menu-trigger';
            trigger.textContent = avatar.textContent;
            trigger.setAttribute('aria-label', text[locale()].accountMenu);
            trigger.setAttribute('aria-haspopup', 'true');
            trigger.setAttribute('aria-expanded', 'false');
            avatar.replaceWith(trigger);

            const menu = document.createElement('div');
            menu.className = 'sidebar-account-menu';
            menu.hidden = true;
            menu.setAttribute('aria-label', text[locale()].accountMenu);
            const displayEmail = new URLSearchParams(window.location.search).get('demo') === '1'
                && /(?:^|\/)index\.html$/i.test(window.location.pathname)
                ? 'alex.morgan@example.com'
                : user.email;
            const email = document.createElement('span');
            email.className = 'sidebar-account-email';
            email.textContent = displayEmail;
            const signout = createSignoutButton('sidebar-signout');
            signout.textContent = text[locale()].logout;
            menu.append(email, signout);
            profile.append(menu);

            trigger.addEventListener('click', (event) => {
                event.stopPropagation();
                const isOpening = menu.hidden;
                menu.hidden = !isOpening;
                trigger.setAttribute('aria-expanded', String(isOpening));
                if (isOpening) positionAccountMenu(trigger, menu);
            });
            document.addEventListener('click', (event) => {
                if (!menu.hidden && !menu.contains(event.target) && event.target !== trigger) {
                    menu.hidden = true;
                    trigger.setAttribute('aria-expanded', 'false');
                }
            });
            document.addEventListener('keydown', (event) => {
                if (event.key === 'Escape' && !menu.hidden) {
                    menu.hidden = true;
                    trigger.setAttribute('aria-expanded', 'false');
                    trigger.focus();
                }
            });
            window.addEventListener('resize', () => positionAccountMenu(trigger, menu));
        }
        const sidebarUserData = profile?.querySelector('.user-data');
        if (sidebarUserData) {
            sidebarUserData.querySelector('.sidebar-account-email, .sidebar-signout')?.remove();
        }
        const settingsUserData = document.querySelector('#user-settings .user-data');
        if (settingsUserData) {
            const email = document.getElementById('settings-account-email');
            if (email) email.textContent = user.email;
            const signout = document.getElementById('settings-signout');
            if (signout) {
                signout.textContent = text[locale()].logout;
                signout.hidden = false;
                signout.addEventListener('click', logout);
            }
        }
        mountSiteFooter();
        const script = document.createElement('script');
        script.dataset.tradelogApp = 'true';
        script.src = appScript;
        script.defer = false;
        script.addEventListener('load', () => {
            window.migrateLegacyStrategyAssignments?.();
            document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
            window.dispatchEvent(new Event('load'));
        }, { once: true });
        document.body.appendChild(script);
    }

    function positionAccountMenu(trigger, menu) {
        if (menu.hidden) return;
        const rect = trigger.getBoundingClientRect();
        const width = menu.offsetWidth;
        const height = menu.offsetHeight;
        const isMobile = window.matchMedia('(max-width: 600px)').matches;
        const left = isMobile
            ? Math.max(12, Math.min(rect.right - width, window.innerWidth - width - 12))
            : Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
        const top = isMobile
            ? Math.max(12, Math.min(rect.bottom + 8, window.innerHeight - height - 12))
            : Math.max(12, Math.min(rect.top - height - 8, window.innerHeight - height - 12));
        menu.style.left = `${left}px`;
        menu.style.top = `${top}px`;
    }

    function mountSiteFooter() {
        const main = document.querySelector('.dashboard-container > .main');
        if (!main || main.querySelector('.site-footer')) return;
        const copy = text[locale()];
        const footer = document.createElement('footer');
        footer.className = 'site-footer';
        footer.setAttribute('aria-label', text[locale()].product);

        const faq = document.createElement('section');
        faq.className = 'site-footer-faq';
        const faqTitle = document.createElement('h2');
        faqTitle.textContent = copy.faqTitle;
        const faqGrid = document.createElement('div');
        faqGrid.className = 'site-footer-faq-grid';
        copy.faq.forEach(([question, answer]) => {
            const item = document.createElement('details');
            item.className = 'site-footer-faq-item';
            const summary = document.createElement('summary');
            summary.textContent = question;
            const content = document.createElement('p');
            content.textContent = answer;
            item.append(summary, content);
            faqGrid.append(item);
        });
        faq.append(faqTitle, faqGrid);
        const brand = document.createElement('div');
        brand.className = 'site-footer-brand';
        brand.innerHTML = '<a class="brand-link" href="index.html" aria-label="TradeLog home"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><span class="brand-name">Trade<span>Log</span></span></a>';
        const tagline = document.createElement('p');
        tagline.textContent = copy.footerTagline;
        brand.append(tagline);

        const makeColumn = (title, items) => {
            const column = document.createElement('div');
            column.className = 'site-footer-column';
            const heading = document.createElement('h2');
            heading.textContent = title;
            column.append(heading);
            const list = document.createElement('ul');
            items.forEach(item => {
                const li = document.createElement('li');
                if (item.plans) {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.dataset.openPlans = '';
                    button.textContent = item.label;
                    li.append(button);
                } else {
                    const link = document.createElement('a');
                    link.href = item.href;
                    link.textContent = item.label;
                    li.append(link);
                }
                list.append(li);
            });
            column.append(list);
            return column;
        };

        footer.append(
            brand,
            makeColumn(copy.product, [
                { label: copy.about, href: '../about.html' },
                { label: copy.dashboard, href: 'index.html' },
                { label: copy.tradeHistory, href: 'trade-history.html' },
                { label: copy.analytics, href: 'analitics.html' }
            ]),
            makeColumn(copy.account, [
                { label: copy.settings, href: 'settings.html' },
                { label: copy.importCsv, href: 'log-new-trade.html#csv-import' },
                { label: copy.privacy, href: '../privacy.html' },
                { label: copy.terms, href: '../terms.html' },
                { label: copy.feedback, href: 'mailto:tradelogdiary@gmail.com' }
            ]),
            makeColumn(copy.getStarted, [
                { label: copy.plans, plans: true },
                { label: locale() === 'ru' ? 'Добавить сделку' : 'Log a trade', href: 'log-new-trade.html' }
            ])
        );
        footer.append(faq);

        const bottom = document.createElement('div');
        bottom.className = 'site-footer-bottom';
        const note = document.createElement('span');
        note.textContent = copy.footerNote;
        const copyright = document.createElement('span');
        copyright.textContent = `© ${new Date().getFullYear()} TradeLog`;
        bottom.append(note, copyright);
        footer.append(bottom);
        main.append(footer);
    }

    function logout() {
        clearUserHint();
        nativeFetch(`${apiBase}/api/auth/logout`, { method: 'POST', credentials: 'include' }).catch(() => {}).finally(() => window.location.reload());
    }

    function createSignoutButton(className) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className;
        button.textContent = text[locale()].logout;
        button.addEventListener('click', logout);
        return button;
    }

    window.fetch = async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input?.url || '';
        if (url.includes('/api/auth/')) return nativeFetch(input, { ...init, credentials: 'include' });
        await authReady;
        return nativeFetch(input, { ...init, credentials: 'include' });
    };

    const userHint = readUserHint();
    if (userHint) {
        acceptUser(userHint);
        // The cached identity lets the app start API requests immediately while
        // /auth/me validates the session in parallel on a cold backend.
        authResolver(userHint);
    }

    (async () => {
        try {
            const response = await nativeFetch(`${apiBase}/api/auth/me`, { credentials: 'include' });
            if (response.ok) {
                acceptUser(await response.json());
                return;
            }
            if (response.status === 401) {
                clearUserHint();
                showGate();
            } else if (!userHint) {
                showGate();
            }
        } catch {
            if (!userHint) showGate();
        }
    })();
})();
