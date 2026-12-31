(() => {
    if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const groups = document.querySelectorAll(
        '.trust-row, .section-heading, .feature-grid, .sync-section, .plan-grid, .landing-faq-grid, .final-cta'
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
