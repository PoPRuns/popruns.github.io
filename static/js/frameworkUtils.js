function updateNavbarIfChanged(expectedOuterNavbarId) {
    const outerNavbar = document.querySelector('.outer-popruns-navbar');
    if (outerNavbar === null || outerNavbar.id !== expectedOuterNavbarId) {
        const innerNavbarTemplate = document.getElementById("popruns-navbar-template");
        const innerNavbarContainer = document.getElementById("popruns-navbar-container");
        if (innerNavbarTemplate === null || innerNavbarContainer === null)
            return;
        outerNavbar?.remove();
        innerNavbarContainer.appendChild(innerNavbarTemplate.content);
    }
}

function setBackgroundImage(path) { document.body.style.backgroundImage = path; }

function setFavicon(href) { document.getElementById("favicon").href = href; }