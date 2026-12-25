/**
 * Tabs of the homepage. Each tab can be linked to directly, e.g. /#additional-games
 */
(() => {
    const tabs = [...document.querySelectorAll('.home-tabs [role="tab"]')];

    function selectTab(tab) {
        tabs.forEach(other => {
            const selected = other === tab;
            other.setAttribute('aria-selected', selected);
            other.tabIndex = selected ? 0 : -1;
            document.getElementById(other.getAttribute('aria-controls')).hidden = !selected;
        });
    }

    function selectTabFromUrl() {
        selectTab(tabs.find(tab => tab.dataset.hash === location.hash.slice(1)) || tabs[0]);
    }

    function openTab(tab) {
        selectTab(tab);
        // The first tab is the plain homepage, so it needs no hash
        history.replaceState(null, '', tab === tabs[0] ? location.pathname + location.search : `#${tab.dataset.hash}`);
    }

    tabs.forEach((tab, index) => {
        tab.addEventListener('click', () => openTab(tab));
        tab.addEventListener('keydown', event => {
            const target = {
                ArrowLeft: tabs[(index + tabs.length - 1) % tabs.length],
                ArrowRight: tabs[(index + 1) % tabs.length],
                Home: tabs[0],
                End: tabs[tabs.length - 1]
            }[event.key];
            if (!target) return;
            event.preventDefault();
            openTab(target);
            target.focus();
        });
    });

    window.addEventListener('hashchange', selectTabFromUrl);
    selectTabFromUrl();
})();
