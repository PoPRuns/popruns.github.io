/**
 * PoPRuns Shared Navbar Component
 * Single-file reusable navbar for all pages across the repository.
 */
(function () {
    // Links and assets resolve against the origin that served this script, so that sibling
    // sites (such as /pop-mobile-browser/) can load the navbar from here, even in a local preview.
    const ORIGIN = (() => {
        try { return new URL(document.currentScript.src).origin; } catch (e) { return ''; }
    })();
    const site = (path) => ORIGIN + path;

    const MARATHON_REGISTRY = [
        { year: 2026, status: 'archive', label: '2026', title: 'PoPRuns 11: "Ported to PC" (2026)', available: true },
        { year: 2025, status: 'archive', label: '2025', title: 'PoPRuns 10: "The End" (2025)', available: true },
        { year: 2024, status: 'archive', label: '2024', title: 'PoPRuns 9: "Not a Setup but a Placebo" (2024)', available: true },
        { year: 2023, status: 'archive', label: '2023', title: 'PoPRuns 8: "Neutral Edition" (2023)', available: true },
        { year: 2022, status: 'archive', label: '2022', title: 'PoPRuns 7: "PonPRus" (2022)', available: true },
        { year: 2021, status: 'archive', label: '2021', title: 'PoPRuns 6: "Faster Than the Remaster" (2021)', available: true },
        { year: 2020, status: 'archive', label: '2020', title: 'PoPRuns 5: "What’s This Pop You’re All Taking About?" (2020)', available: true },
        { year: 2019, status: 'archive', label: '2019', title: 'PoPRuns 4: "Cheers, mate!" (2019)', available: true },
        { year: 2018, status: 'archive', label: '2018', title: 'PoPRuns 3: "The Year of Segmented" (2018)', available: true },
        { year: 2017, status: 'archive', label: '2017', title: 'PoPRuns 2: "Is this Sub Uyama?" (2017)', available: true },
        { year: 2016, status: 'archive', label: '2016', title: 'PoPRuns (2016)', available: true }
    ];

    function getActiveMarathonYear() {
        try {
            const path = window.location.pathname;
            const match = path.match(/\/marathons\/(\d{4})\/?/i);
            if (match) {
                return parseInt(match[1], 10);
            }
        } catch (e) {}
        return null;
    }

    function buildMarathonsDropdown() {
        const activeYear = getActiveMarathonYear();
        const toggleText = activeYear ? String(activeYear) : 'Marathons';
        const isToggleActive = Boolean(activeYear);

        const container = document.createElement('div');
        container.className = 'nav-dropdown';
        container.setAttribute('slot', 'left');

        const toggleBtn = document.createElement('button');
        toggleBtn.type = 'button';
        toggleBtn.className = `nav-link nav-dropdown-toggle${isToggleActive ? ' active' : ''}`;
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.setAttribute('title', activeYear ? `Marathon ${activeYear}` : 'Select Marathon Year');
        toggleBtn.innerHTML = `
            <i class="fa fa-calendar-alt"></i>
            <span class="nav-link-text">${toggleText}</span>
            <i class="fa fa-chevron-down nav-chevron"></i>
        `;
        container.appendChild(toggleBtn);

        const menu = document.createElement('div');
        menu.className = 'nav-dropdown-menu';

        const header = document.createElement('div');
        header.className = 'nav-dropdown-header';
        header.textContent = 'PoP Marathons';
        menu.appendChild(header);

        // Current
        const currentList = MARATHON_REGISTRY.filter(m => m.status === 'current');
        currentList.forEach(item => {
            if (item.available) {
                const a = document.createElement('a');
                a.href = site(`/marathons/${item.year}/`);
                a.className = `nav-dropdown-item${activeYear === item.year ? ' active' : ''}`;
                a.setAttribute('title', item.title);
                a.innerHTML = `
                    <span class="year-label"><i class="fa fa-circle-play" style="color: #2ecc71;"></i> ${item.year}</span>
                    <span class="year-badge">Current</span>
                `;
                menu.appendChild(a);
            }
        });

        // Only separate the sections when there is a current marathon
        if (currentList.length) {
            const divider = document.createElement('div');
            divider.className = 'nav-dropdown-divider';
            menu.appendChild(divider);
        }

        // Archives
        const archiveList = MARATHON_REGISTRY.filter(m => m.status === 'archive');
        const archiveYears = archiveList.map(m => m.year);

        const subheader = document.createElement('div');
        subheader.className = 'nav-dropdown-subheader';
        subheader.textContent = `Archives (${Math.min(...archiveYears)} - ${Math.max(...archiveYears)})`;
        menu.appendChild(subheader);

        archiveList.forEach(item => {
            if (item.available) {
                const a = document.createElement('a');
                a.href = site(`/marathons/${item.year}/`);
                a.className = `nav-dropdown-item${activeYear === item.year ? ' active' : ''}`;
                a.setAttribute('title', item.title);
                a.innerHTML = `
                    <span class="year-label">${item.year}</span>
                    <span class="year-status">Archive</span>
                `;
                menu.appendChild(a);
            } else {
                const span = document.createElement('span');
                span.className = 'nav-dropdown-item disabled';
                span.setAttribute('title', 'Archive coming soon');
                span.innerHTML = `
                    <span class="year-label">${item.year}</span>
                    <span class="year-status">Archive</span>
                `;
                menu.appendChild(span);
            }
        });

        container.appendChild(menu);
        return container;
    }

    // Pages link the stylesheet in their <head>; this covers any page that does not
    function injectStyles() {
        if (document.querySelector('link[href$="/static/components.css"]')) return;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = site('/static/components.css');
        document.head.appendChild(link);
    }

    function renderNavbar(element) {
        if (element.dataset.poprunsRendered === 'true') return;

        const tagline = element.getAttribute('tagline') || element.getAttribute('title') || '';
        const showHomeLink = element.getAttribute('home-link') !== 'false';
        const defaultTabsAlign = element.getAttribute('tabs-align') || element.getAttribute('align-tabs') || '';

        // Extract existing children to place them properly
        const childNodes = Array.from(element.childNodes);

        element.innerHTML = '';
        element.classList.add('header-nav');
        element.dataset.poprunsRendered = 'true';

        // 1. Nav Start (Brand + Left-aligned tabs)
        const navStart = document.createElement('div');
        navStart.className = 'nav-start';

        const brandLink = document.createElement('a');
        brandLink.href = site('/');
        brandLink.className = 'nav-brand';
        brandLink.title = 'PoPRuns';
        brandLink.setAttribute('aria-label', 'PoPRuns Home');

        const logoImg = document.createElement('img');
        logoImg.src = site('/static/images/popruns_logo.webp');
        logoImg.alt = 'PoPRuns Logo';
        brandLink.appendChild(logoImg);
        navStart.appendChild(brandLink);

        if (tagline) {
            const taglineSpan = document.createElement('span');
            taglineSpan.className = 'nav-tagline';
            taglineSpan.textContent = tagline;
            navStart.appendChild(taglineSpan);
        }

        const navLeftActions = document.createElement('div');
        navLeftActions.className = 'nav-left-actions';
        navStart.appendChild(navLeftActions);
        element.appendChild(navStart);

        // 2. Nav Actions section (Right side)
        const navActions = document.createElement('div');
        navActions.className = 'nav-actions';

        if (showHomeLink) {
            const homeLink = document.createElement('a');
            homeLink.href = site('/');
            homeLink.className = 'nav-link';
            homeLink.title = 'Return to PoPRuns Home';
            homeLink.innerHTML = `
                <i class="fa fa-arrow-left"></i>
                <span class="nav-link-text">PoPRuns Home</span>
            `;
            navActions.appendChild(homeLink);
        }

        // Process child elements
        childNodes.forEach(child => {
            if (child.nodeType === Node.TEXT_NODE && !child.textContent.trim()) {
                return;
            }

            const isLeftSlot = child.getAttribute && (
                child.getAttribute('slot') === 'left' ||
                child.classList.contains('nav-left') ||
                child.classList.contains('nav-tabs') ||
                child.getAttribute('data-align') === 'left'
            );

            const isMarathonDropdown = child.classList && (
                child.classList.contains('nav-dropdown') ||
                child.classList.contains('marathons-dropdown') ||
                child.hasAttribute('data-marathons-dropdown')
            );

            if (isLeftSlot) {
                if (isMarathonDropdown) {
                    navLeftActions.appendChild(buildMarathonsDropdown());
                } else if (child.tagName === 'DIV' || child.tagName === 'SPAN' || child.tagName === 'NAV') {
                    // If it's a wrapper container with child elements, unwrap children into navLeftActions
                    Array.from(child.childNodes).forEach(innerChild => {
                        if (innerChild.nodeType === Node.TEXT_NODE && !innerChild.textContent.trim()) return;
                        if (innerChild.classList && (innerChild.classList.contains('nav-dropdown') || innerChild.classList.contains('marathons-dropdown'))) {
                            navLeftActions.appendChild(buildMarathonsDropdown());
                        } else {
                            navLeftActions.appendChild(innerChild);
                        }
                    });
                } else {
                    navLeftActions.appendChild(child);
                }
            } else if (isMarathonDropdown) {
                navActions.appendChild(buildMarathonsDropdown());
            } else if (defaultTabsAlign === 'left' && child.classList && (child.classList.contains('nav-link') || child.classList.contains('nav-tab'))) {
                navLeftActions.appendChild(child);
            } else {
                navActions.appendChild(child);
            }
        });

        // If no left actions exist, remove the empty container to keep DOM clean
        if (!navLeftActions.hasChildNodes()) {
            navLeftActions.remove();
        } else {
            // Add automatic click listener to left tab links to manage the active state
            navLeftActions.addEventListener('click', (e) => {
                const link = e.target.closest('.nav-link');
                if (link && navLeftActions.contains(link)) {
                    if (link.classList.contains('nav-dropdown-toggle')) return;
                    navLeftActions.querySelectorAll('.nav-link:not(.nav-dropdown-toggle)').forEach(el => el.classList.remove('active'));
                    link.classList.add('active');
                }
            });
        }

        element.appendChild(navActions);
        setupDropdowns(element);
    }

    function setupDropdowns(root = document) {
        const dropdowns = root.querySelectorAll ? root.querySelectorAll('.nav-dropdown') : [];
        dropdowns.forEach(dropdown => {
            if (dropdown.dataset.dropdownReady === 'true') return;
            dropdown.dataset.dropdownReady = 'true';

            let closeTimer = null;
            const toggle = dropdown.querySelector('.nav-dropdown-toggle');

            const openMenu = () => {
                if (closeTimer) {
                    clearTimeout(closeTimer);
                    closeTimer = null;
                }
                document.querySelectorAll('.nav-dropdown.open').forEach(d => {
                    if (d !== dropdown) {
                        d.classList.remove('open');
                        const otherToggle = d.querySelector('.nav-dropdown-toggle');
                        if (otherToggle) otherToggle.setAttribute('aria-expanded', 'false');
                    }
                });
                dropdown.classList.add('open');
                if (toggle) toggle.setAttribute('aria-expanded', 'true');
            };

            const closeMenu = (immediate = false) => {
                if (closeTimer) {
                    clearTimeout(closeTimer);
                    closeTimer = null;
                }
                if (immediate) {
                    dropdown.classList.remove('open');
                    if (toggle) toggle.setAttribute('aria-expanded', 'false');
                } else {
                    closeTimer = setTimeout(() => {
                        dropdown.classList.remove('open');
                        if (toggle) toggle.setAttribute('aria-expanded', 'false');
                        closeTimer = null;
                    }, 280);
                }
            };

            dropdown.addEventListener('mouseenter', () => openMenu());
            dropdown.addEventListener('mouseleave', () => closeMenu(false));

            dropdown.addEventListener('focusin', () => openMenu());
            dropdown.addEventListener('focusout', (e) => {
                if (!dropdown.contains(e.relatedTarget)) {
                    closeMenu(true);
                }
            });

            if (toggle) {
                toggle.addEventListener('click', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (dropdown.classList.contains('open')) {
                        closeMenu(true);
                    } else {
                        openMenu();
                    }
                });
            }

            dropdown.querySelectorAll('.nav-dropdown-item').forEach(item => {
                item.addEventListener('click', () => {
                    closeMenu(true);
                });
            });
        });
    }

    let globalListenersAttached = false;
    function attachGlobalListeners() {
        if (globalListenersAttached) return;
        globalListenersAttached = true;

        document.addEventListener('click', (e) => {
            if (!e.target.closest('.nav-dropdown')) {
                document.querySelectorAll('.nav-dropdown.open').forEach(d => {
                    d.classList.remove('open');
                    const toggle = d.querySelector('.nav-dropdown-toggle');
                    if (toggle) toggle.setAttribute('aria-expanded', 'false');
                });
            }
        });

        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') {
                document.querySelectorAll('.nav-dropdown.open').forEach(d => {
                    d.classList.remove('open');
                    const toggle = d.querySelector('.nav-dropdown-toggle');
                    if (toggle) toggle.setAttribute('aria-expanded', 'false');
                });
            }
        });
    }

    // Global helper to switch active tab by data-tab or text
    window.setPoprunsActiveTab = function (tabId) {
        document.querySelectorAll('popruns-navbar, .header-nav').forEach(nav => {
            const tabs = nav.querySelectorAll('.nav-link[data-tab], .nav-left-actions .nav-link');
            tabs.forEach(tab => {
                const match = (tab.getAttribute('data-tab') === tabId) ||
                              (tab.textContent.trim().toLowerCase() === tabId.toLowerCase());
                if (match) {
                    tab.classList.add('active');
                } else {
                    tab.classList.remove('active');
                }
            });
        });
    };

    function injectFontAwesome() {
        if (document.querySelector('link[href*="font-awesome"]')) return;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css';
        link.integrity = 'sha512-iecdLmaskl7CVkqkXNQ/ZH/XLlvWZOJyj7Yy7tcenmpD1ypASozpmT/E0iPtmFIB46ZmdtAc9eNBvH0H/ZpiBw==';
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
    }

    function initNavbar() {
        injectStyles();
        injectFontAwesome();
        attachGlobalListeners();

        const customNavs = document.querySelectorAll('popruns-navbar');
        customNavs.forEach(navEl => {
            renderNavbar(navEl);
        });
        setupDropdowns(document);
    }

    // Define Web Component if supported
    if (typeof customElements !== 'undefined' && !customElements.get('popruns-navbar')) {
        class PoprunsNavbar extends HTMLElement {
            connectedCallback() {
                injectStyles();
                injectFontAwesome();
                setTimeout(() => {
                    renderNavbar(this);
                }, 0);
            }
        }
        customElements.define('popruns-navbar', PoprunsNavbar);
    }

    // Auto-initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initNavbar);
    } else {
        initNavbar();
    }
})();
