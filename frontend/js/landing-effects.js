(() => {
    const ticker = document.querySelector('.market-ticker');
    if (!ticker) return;
    const group = ticker.querySelector('.ticker-group');
    const copy = group.cloneNode(true);
    copy.setAttribute('aria-hidden', 'true');
    ticker.querySelector('.ticker-track').appendChild(copy);
    const button = ticker.querySelector('.ticker-pause');
    button.addEventListener('click', () => {
        const paused = ticker.classList.toggle('is-paused');
        button.setAttribute('aria-pressed', String(paused));
        button.setAttribute('aria-label', paused ? 'Play market ticker' : 'Pause market ticker');
        button.textContent = paused ? '▶' : 'Ⅱ';
    });
})();

(() => {
    if (!window.matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches) return;
    document.querySelectorAll('.feature-card, .plan-card, .landing-faq-grid details, .sync-section, .final-cta').forEach((card) => {
        card.addEventListener('pointermove', (event) => {
            const rect = card.getBoundingClientRect();
            const x = (event.clientX - rect.left) / rect.width;
            const y = (event.clientY - rect.top) / rect.height;
            card.style.setProperty('--card-light-x', (x * 100) + '%');
            card.style.setProperty('--card-light-y', (y * 100) + '%');
            card.style.setProperty('--card-tilt-x', ((.5 - y) * 5) + 'deg');
            card.style.setProperty('--card-tilt-y', ((x - .5) * 5) + 'deg');
            card.classList.add('is-card-hover');
        });
        card.addEventListener('pointerleave', () => card.classList.remove('is-card-hover'));
    });
})();

(() => {
    const wrap = document.querySelector('.chart-wrap');
    const svg = wrap?.querySelector('.preview-chart');
    const line = svg?.querySelector('.chart-line');
    if (!wrap || !svg || !line) return;
    const crosshair = svg.querySelector('.preview-crosshair');
    const guide = crosshair.querySelector('line');
    const dot = crosshair.querySelector('circle');
    const tooltip = wrap.querySelector('.preview-tooltip');
    const length = line.getTotalLength();
    line.setAttribute('pathLength', '1');
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) svg.classList.add('is-drawing');

    wrap.addEventListener('pointermove', (event) => {
        if (event.pointerType === 'touch') return;
        const rect = svg.getBoundingClientRect();
        const x = Math.max(0, Math.min(640, (event.clientX - rect.left) / rect.width * 640));
        let low = 0, high = length;
        for (let i = 0; i < 18; i++) {
            const mid = (low + high) / 2;
            if (line.getPointAtLength(mid).x < x) low = mid;
            else high = mid;
        }
        const point = line.getPointAtLength((low + high) / 2);
        guide.setAttribute('x1', point.x);
        guide.setAttribute('x2', point.x);
        dot.setAttribute('cx', point.x);
        dot.setAttribute('cy', point.y);
        const day = Math.max(1, Math.round(point.x / 640 * 29) + 1);
        const value = Math.max(0, (206 - point.y) / 188 * 2486.4);
        tooltip.querySelector('span').textContent = 'Dec ' + day;
        tooltip.querySelector('strong').textContent = '+$' + value.toLocaleString('en-US', { maximumFractionDigits: 0 });
        const px = svg.offsetLeft + point.x / 640 * svg.clientWidth;
        const py = svg.offsetTop + point.y / 230 * svg.clientHeight;
        const left = Math.max(0, Math.min(wrap.clientWidth - tooltip.offsetWidth, px + 12));
        tooltip.style.left = left + 'px';
        tooltip.style.top = Math.max(0, py - tooltip.offsetHeight - 10) + 'px';
        wrap.classList.add('is-inspecting');
    });
    wrap.addEventListener('pointerleave', () => wrap.classList.remove('is-inspecting'));

    const visual = wrap.closest('.hero-visual');
    if (!visual || !window.matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches) return;
    visual.addEventListener('pointermove', (event) => {
        const rect = visual.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width - .5;
        const y = (event.clientY - rect.top) / rect.height - .5;
        visual.style.setProperty('--tilt-y', (-5 + x * 7) + 'deg');
        visual.style.setProperty('--tilt-x', (1 - y * 6) + 'deg');
        visual.style.setProperty('--float-x', (x * 12) + 'px');
        visual.style.setProperty('--float-y', (y * 12) + 'px');
        visual.classList.add('is-tilting');
    });
    visual.addEventListener('pointerleave', () => visual.classList.remove('is-tilting'));
})();

(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const groups = document.querySelectorAll(
        '.trust-row, .feature-grid, .sync-section, .plan-grid, .landing-faq-grid, .final-cta'
    );
    const observer = new IntersectionObserver((entries) => {
        entries.forEach((entry) => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-revealed');
            observer.unobserve(entry.target);
        });
    }, { threshold: 0.12, rootMargin: '0px 0px 30px 0px' });

    groups.forEach((group) => {
        const items = group.matches('.feature-grid, .plan-grid, .landing-faq-grid, .trust-row')
            ? Array.from(group.children)
            : [group];
        items.forEach((item, index) => {
            // Keep content already on screen visible on load.
            if (item.getBoundingClientRect().top < window.innerHeight) return;
            item.style.setProperty('--reveal-delay', Math.min(index, 4) * 75 + 'ms');
            item.classList.add('scroll-reveal');
            observer.observe(item);
            item.addEventListener('focusin', () => {
                item.classList.add('is-revealed');
                observer.unobserve(item);
            }, { once: true });
        });
    });

    const textBlocks = Array.from(document.querySelectorAll(
        '.section-heading h2, .section-heading p, .sync-copy h2, .sync-copy p, .final-cta h2'
    ));
    const animated = textBlocks.map((block) => {
        const words = [];
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
        const nodes = [];
        while (walker.nextNode()) nodes.push(walker.currentNode);
        nodes.forEach((node) => {
            const fragment = document.createDocumentFragment();
            node.textContent.split(/(\s+)/).forEach((part) => {
                if (!part) return;
                if (/^\s+$/.test(part)) {
                    fragment.appendChild(document.createTextNode(part));
                } else {
                    const word = document.createElement('span');
                    word.className = 'scroll-word';
                    word.textContent = part;
                    words.push(word);
                    fragment.appendChild(word);
                }
            });
            node.replaceWith(fragment);
        });
        return { block, words };
    });
    let pending = false;
    function updateText() {
        pending = false;
        const height = window.innerHeight;
        animated.forEach(({ block, words }) => {
            const top = block.getBoundingClientRect().top;
            const progress = Math.max(0, Math.min(1, (height * .94 - top) / (height * .42)));
            words.forEach((word, index) => {
                const delay = words.length > 1 ? index / (words.length - 1) * .32 : 0;
                const amount = Math.max(0, Math.min(1, (progress - delay) / .68));
                word.style.setProperty('--word-progress', amount.toFixed(3));
            });
        });
    }
    function scheduleText() {
        if (pending) return;
        pending = true;
        requestAnimationFrame(updateText);
    }
    updateText();
    window.addEventListener('scroll', scheduleText, { passive: true });
    window.addEventListener('resize', scheduleText);
})();

(() => {
    const light = document.querySelector('.landing-pointer-light');
    if (!light || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;

    let frame = 0;
    let x = 0;
    let y = 0;
    window.addEventListener('pointermove', (event) => {
        x = event.clientX;
        y = event.clientY;
        if (frame) return;
        frame = requestAnimationFrame(() => {
            light.style.setProperty('--pointer-x', x + 'px');
            light.style.setProperty('--pointer-y', y + 'px');
            light.classList.add('is-visible');
            frame = 0;
        });
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        light.classList.remove('is-visible');
    });
})();
