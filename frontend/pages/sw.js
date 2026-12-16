const SHELL_CACHE = 'tradelog-page-shell-v22';
const PAGE_PATHS = [
    '/pages/index.html',
    '/pages/trade-history.html',
    '/pages/analitics.html',
    '/pages/settings.html',
    '/pages/log-new-trade.html'
];

self.addEventListener('install', (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(SHELL_CACHE);
        await Promise.all(PAGE_PATHS.map(async (path) => {
            try {
                const response = await fetch(path, { cache: 'reload' });
                if (response.ok) await cache.put(path, response);
            } catch {}
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter((name) => name.startsWith('tradelog-page-shell-') && name !== SHELL_CACHE).map((name) => caches.delete(name)));
        await self.clients.claim();
    })());
});

self.addEventListener('fetch', (event) => {
    const request = event.request;
    if (request.method !== 'GET' || request.mode !== 'navigate') return;

    const url = new URL(request.url);
    if (url.origin !== self.location.origin || !PAGE_PATHS.includes(url.pathname)) return;

    const cachePromise = caches.open(SHELL_CACHE);
    const cachedPromise = cachePromise.then((cache) => cache.match(url.pathname));
    const networkUpdate = fetch(request).then(async (response) => {
        if (response.ok) await (await cachePromise).put(url.pathname, response.clone());
        return response;
    }).catch(() => null);
    event.waitUntil(networkUpdate.then(() => undefined));

    event.respondWith((async () => {
        const [cache, cached] = await Promise.all([cachePromise, cachedPromise]);
        if (!cached) return (await networkUpdate) || Response.error();

        const fastResponse = await Promise.race([
            networkUpdate,
            new Promise((resolve) => setTimeout(() => resolve(null), 250))
        ]);
        return fastResponse || cached;
    })());
});
