// Functions that the Blazor app calls through Pages/JsUtils.cs

function removeTempNavbar() { document.querySelector('#temp-popruns-navbar')?.remove(); }

function setFavicon(href) { document.getElementById("favicon").href = href; }
