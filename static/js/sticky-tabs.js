/**
 * Keeps a row of tabs in view below the navbar while its content scrolls.
 * The row needs `position: sticky`; it gets the class "stuck" while it is held in place.
 */

export function createStickyTabs(row) {
    const navbar = document.querySelector('popruns-navbar');

    function update() {
        // The navbar's height differs between pages and screen sizes
        const navbarHeight = navbar?.offsetHeight ?? 0;
        row.style.top = `${navbarHeight}px`;
        row.classList.toggle('stuck', window.scrollY > 0 && row.getBoundingClientRect().top <= navbarHeight);
    }

    // When scrolled down the content, switching tabs starts from the top of the new one
    function scrollToStart() {
        if (row.classList.contains('stuck')) {
            const distance = row.nextElementSibling.getBoundingClientRect().top - row.getBoundingClientRect().bottom;
            window.scrollBy({ top: distance, behavior: 'instant' });
        }
        update();
    }

    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    if (navbar) new ResizeObserver(update).observe(navbar);

    return { scrollToStart };
}
