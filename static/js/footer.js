/**
 * PoPRuns Shared Footer Component
 * Single-file reusable footer for all pages across the repository.
 */
(function () {
    // Links and assets resolve against the origin that served this script, so that sibling
    // sites (such as /pop-mobile-browser/) can load the footer from here, even in a local preview.
    const ORIGIN = (() => {
        try { return new URL(document.currentScript.src).origin; } catch (e) { return ''; }
    })();
    const site = (path) => ORIGIN + path;

    // Pages link the stylesheet in their <head>; this covers any page that does not
    function injectStyles() {
        if (document.querySelector('link[href$="/static/components.css"]')) return;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = site('/static/components.css');
        document.head.appendChild(link);
    }

    function injectFontAwesome() {
        if (document.querySelector('link[href*="font-awesome"]')) return;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = 'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css';
        link.integrity = 'sha512-iecdLmaskl7CVkqkXNQ/ZH/XLlvWZOJyj7Yy7tcenmpD1ypASozpmT/E0iPtmFIB46ZmdtAc9eNBvH0H/ZpiBw==';
        link.crossOrigin = 'anonymous';
        document.head.appendChild(link);
    }

    function generateFooterHTML() {
        return `
            <div class="footer-content">
                <div class="footer-brand">
                    <a href="${site('/')}">
                        <img src="${site('/static/images/popruns_logo.webp')}" alt="PoPRuns Logo" height="32">
                    </a>
                    <p>PoPRuns - Home of Prince of Persia speedruns, challenge runs, and tool-assisted exploration.</p>
                </div>

                <div class="footer-links">
                    <a href="${site('/')}">
                        <i class="fa fa-home"></i>
                        PoPRuns Home
                    </a>
                    <a href="${site('/marathons/')}">
                        <i class="fa fa-calendar-alt"></i>
                        Marathons
                    </a>
                    <a href="${site('/tool-assisted-runs/')}">
                        <i class="fa fa-bolt"></i>
                        Tool-Assisted Runs
                    </a>
                    <a href="${site('/pop-mobile-browser/')}">
                        <i class="fa fa-mobile-screen"></i>
                        Mobile Archive
                    </a>
                </div>
            </div>
        `;
    }

    // Fills a <popruns-footer> that has no content of its own. A page can still add extra
    // content below the links by giving children slot="extra"; they are kept and moved in.
    function populateCustomFooter(el) {
        const extras = Array.from(el.children).filter(child => child.getAttribute('slot') === 'extra');
        if (el.hasChildNodes() && !extras.length) return;
        el.innerHTML = generateFooterHTML();
        const content = el.querySelector('.footer-content');
        extras.forEach(extra => content.appendChild(extra));
    }

    function initFooter() {
        injectStyles();
        injectFontAwesome();

        // 1. If <popruns-footer> custom elements exist, populate them
        const customFooters = document.querySelectorAll('popruns-footer');
        if (customFooters.length > 0) {
            customFooters.forEach(populateCustomFooter);
            return;
        }

        // 2. If <footer class="site-footer"> already exists, populate it
        const existingFooters = document.querySelectorAll('footer.site-footer');
        if (existingFooters.length > 0) {
            existingFooters.forEach(el => {
                el.innerHTML = generateFooterHTML();
            });
            return;
        }

        // 3. Otherwise, append a <footer class="site-footer"> to document.body
        const footer = document.createElement('footer');
        footer.className = 'site-footer';
        footer.innerHTML = generateFooterHTML();
        document.body.appendChild(footer);
    }

    // Define Web Component if supported
    if (typeof customElements !== 'undefined' && !customElements.get('popruns-footer')) {
        class PoprunsFooter extends HTMLElement {
            connectedCallback() {
                injectStyles();
                populateCustomFooter(this);
            }
        }
        customElements.define('popruns-footer', PoprunsFooter);
    }

    // Auto-initialize when DOM is ready
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initFooter);
    } else {
        initFooter();
    }
})();
