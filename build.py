import datetime
import http.server
import os
import sys

from xml.dom import minidom
from xml.etree.ElementTree import Element, SubElement, tostring

# A __pycache__ folder would otherwise be deployed along with the site
sys.dont_write_bytecode = True
import build_blazor

PORT = 8080
DEFAULT_BASE_URL = "https://popruns.github.io"
EXCLUDED_FOLDERS_FOR_STATIC = {"__blazor", "_framework", "blazor"}

def walk_site():
    for root, dirs, files in os.walk("."):
        # Hidden folders (.git, .github, .claude...) are not part of the site
        dirs[:] = [d for d in dirs if d not in EXCLUDED_FOLDERS_FOR_STATIC and not d.startswith(".")]
        yield root, files

def collect_static_routes():
    print("Collecting Static HTML routes...")
    return [root.lstrip(".").replace("\\", "/") for root, files in walk_site() if "index.html" in files]

def generate_sitemap_xml(routes, output="sitemap.xml", base_url=DEFAULT_BASE_URL):
    print("Generating sitemap.xml...")
    urlset = Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")

    for route in routes:
        url = SubElement(urlset, "url")
        loc = SubElement(url, "loc")
        loc.text = f"{base_url}{route}"
        lastmod = SubElement(url, "lastmod")
        lastmod.text = datetime.date.today().isoformat()
        changefreq = SubElement(url, "changefreq")
        changefreq.text = "weekly"
        priority = SubElement(url, "priority")
        priority.text = "0.8"

    xml_str = minidom.parseString(tostring(urlset)).toprettyxml(indent="  ")
    with open(output, "w", encoding="utf-8") as f:
        f.write(xml_str)

def generate_sitemap_html(routes, output="sitemap.html"):
    print("Generating sitemap.html...")
    html = Element("html", attrib={"lang": "en"})
    head = SubElement(html, "head")
    SubElement(head, "meta", charset="UTF-8")
    SubElement(head, "meta", name="viewport", content="width=device-width, initial-scale=1.0")
    SubElement(head, "title").text = "Site Map"

    script_nav = SubElement(head, "script", src="/static/js/navbar.js", defer="defer")
    script_nav.text = ""

    SubElement(head, "link", rel="stylesheet", href="/static/components.css")

    style = SubElement(head, "style")
    style.text = """
        body { font-family: sans-serif; margin: 0; }
        .sitemap-content { padding: 20px 40px; }
        ul { line-height: 1.8; }
    """

    body = SubElement(html, "body")
    nav = SubElement(body, "popruns-navbar", tagline="Sitemap")
    nav.text = ""
    content_div = SubElement(body, "div", attrib={"class": "sitemap-content"})
    SubElement(content_div, "h1").text = "Site Map"
    ul = SubElement(content_div, "ul")

    for route in routes:
        path = route or "/"
        li = SubElement(ul, "li")
        a = SubElement(li, "a", href=path)
        a.text = path

    footer_script = SubElement(body, "script", src="/static/js/footer.js", defer="defer")
    footer_script.text = ""

    doc_type = "<!DOCTYPE html>\n"
    pretty_html = minidom.parseString(tostring(html, encoding="utf-8")).toprettyxml(indent="  ")
    pretty_html = pretty_html.replace('<script src="/static/js/navbar.js" defer="defer"/>', '<script src="/static/js/navbar.js" defer="defer"></script>')
    pretty_html = pretty_html.replace('<script src="/static/js/footer.js" defer="defer"/>', '<script src="/static/js/footer.js" defer="defer"></script>')
    pretty_html = pretty_html.replace('<popruns-navbar tagline="Sitemap"/>', '<popruns-navbar tagline="Sitemap"></popruns-navbar>')

    with open(output, "w", encoding="utf-8") as f:
        f.write(doc_type + pretty_html)

def get_env(args):
    if len(args) >= 2 and args[1] == "deploy":
        env = "deploy"
    else:
        env = "local"
    print(f"environment: {env}")
    return env

def run_web_server():
    try:
        # Listen on loopback only: this serves the whole working directory, including .git and ignored files
        with http.server.ThreadingHTTPServer(("127.0.0.1", PORT), http.server.SimpleHTTPRequestHandler) as httpd:
            with open("404.html") as html_file:
                # The server %-formats this string, so literal percent signs have to be escaped
                httpd.RequestHandlerClass.error_message_format = html_file.read().replace("%", "%%")
            print(f"Serving at http://127.0.0.1:{PORT}/ (Ctrl+C to stop)")
            httpd.serve_forever()
    except KeyboardInterrupt:
        print("Keyboard interrupt detected")

if __name__ == "__main__":
    build_blazor.remove_generated_pages(walk_site())
    blazor_routes = build_blazor.collect_routes()
    problems = build_blazor.check_routes(blazor_routes)
    if problems:
        sys.exit("\n".join(["Cannot generate the Blazor pages:", *problems]))

    routes = sorted(set(blazor_routes + collect_static_routes()))
    generate_sitemap_xml(routes)
    generate_sitemap_html(routes)

    env = get_env(sys.argv)
    if not build_blazor.build(env, blazor_routes):
        sys.exit(1)
    if env == "local":
        run_web_server()
