/**
 * PoPRuns Shared Footer Component
 * Single-file reusable footer for all pages across the repository.
 */
(function () {
    // Pages link the stylesheet in their <head>; this covers any page that does not
    function injectStyles() {
        if (document.querySelector('link[href$="/static/components.css"]')) return;
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = '/static/components.css';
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
                    <a href="/">
                        <img src="/static/images/popruns_logo.webp" alt="PoPRuns Logo" height="32">
                    </a>
                    <p>PoPRuns - Home of Prince of Persia speedruns, challenge runs, and tool-assisted exploration.</p>
                </div>

                <div class="footer-links">
                    <a href="/">
                        <i class="fa fa-home"></i>
                        PoPRuns Home
                    </a>
                    <a href="/marathons/">
                        <i class="fa fa-calendar-alt"></i>
                        Marathons
                    </a>
                    <a href="/tool-assisted-runs/">
                        <i class="fa fa-bolt"></i>
                        Tool-Assisted Runs
                    </a>
                </div>
            </div>
        `;
    }

    function initFooter() {
        injectStyles();
        injectFontAwesome();

        // 1. If <popruns-footer> custom elements exist, populate them
        const customFooters = document.querySelectorAll('popruns-footer');
        if (customFooters.length > 0) {
            customFooters.forEach(el => {
                if (!el.hasChildNodes()) {
                    el.innerHTML = generateFooterHTML();
                }
            });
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
                if (!this.hasChildNodes()) {
                    this.innerHTML = generateFooterHTML();
                }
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
