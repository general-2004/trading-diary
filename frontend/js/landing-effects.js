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
