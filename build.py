import datetime
import http.server
import os
import os.path
import re
import shutil
import subprocess
import sys

from xml.dom import minidom
from xml.etree.ElementTree import Element, SubElement, tostring

PORT = 8080
DEFAULT_BASE_URL = "https://popruns.github.io"
BLAZOR_PAGES_PATH = "blazor/PoprunsBlazorPages"
EXCLUDED_FOLDERS_FOR_STATIC = {"__blazor", "_framework", "blazor", ".github"}

def collect_routes():
    routes = []

    print("Collecting Blazor routes...")
    for root, dirs, files in os.walk(path(BLAZOR_PAGES_PATH)):
        razor = next((file for file in files if file.endswith(".razor")), None)
        if razor:
            with open(os.path.join(root, razor), "r", encoding="utf-8") as f:
                for line in f.readlines():
                    match = re.search(r"\s*@page\s+\"([^\"]*)\s*", line)
                    if match != None:
                        routes.append(match.group(1))

    print("Collecting Static HTML routes...")
    for root, dirs, files in os.walk(path("."), topdown=True):
        dirs[:] = [d for d in dirs if d not in EXCLUDED_FOLDERS_FOR_STATIC]
        if "index.html" in files:
            routes.append(root.lstrip(".").replace("\\", "/"))

    return sorted(set(routes))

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

def build(env):
    if env == "local":
        # in a live deployment, we don't need to remove these as we are already in a fresh environment
        print("Removing existing published data...")
        shutil.rmtree(path("_framework"), ignore_errors=True)
        shutil.rmtree(path("__blazor"), ignore_errors=True)

    print("Publishing PoprunsBlazorPages...")
    process_resp = subprocess.run(["dotnet", "publish", path("blazor/PoprunsBlazorPages"), "-c", "Release", "-o", path("blazor/publish")])
    if process_resp.returncode != 0:
        print("Dotnet build failed...")
        return False

    print("Moving published data...")
    # we do not remove anything from the blazor/publish directory so that for a local build,
    #   dotnet can use caching to drastically speed up the publishing process
    shutil.copytree(path("blazor/publish/wwwroot"), path("__blazor/wwwroot"))
    shutil.move(path("__blazor/wwwroot/_framework"), path("_framework"))

    if env == "deploy":
        print("Removing blazor directory...")
        shutil.rmtree(path("blazor"))
    
    print("Build done.")
    return True

def path(p):
    return os.path.normpath(p)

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
    routes = collect_routes()
    generate_sitemap_xml(routes)
    generate_sitemap_html(routes)

    env = get_env(sys.argv)
    build_resp = build(env)
    if not build_resp:
        sys.exit(1)
    if env == "local":
        run_web_server()