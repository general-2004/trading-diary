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
