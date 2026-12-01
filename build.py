import datetime
import http.server
import os
import subprocess
import sys
import shutil

from pathlib import Path
from xml.dom import minidom
from xml.etree.ElementTree import Element, SubElement, tostring

# A __pycache__ folder would otherwise be deployed along with the site
sys.dont_write_bytecode = True

PORT = 8080
DEFAULT_BASE_URL = "https://popruns.github.io"
EXCLUDED_FOLDERS = {"__blazor", "_framework", "blazor"}

def get_env(args):
    match args:
        case [_, "deploy"]: env = "deploy"
        case [_, "clean"]:  env = "clean"
        case _:             env = "local"
    print(f"Environment: {env}")
    return env

def walk_site():
    for root, dirs, files in os.walk("."):
        # Hidden folders (.git, .github, .claude...) are not part of the site
        dirs[:] = [d for d in dirs if d not in EXCLUDED_FOLDERS and not d.startswith(".")]
        yield root, dirs, files

def collect_routes(file_to_find="index.html"):
    for root, dirs, files in walk_site():
        if file_to_find in files:
            yield root, dirs, files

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

def build(env):
    blazor_routes = list(collect_routes(".poprunsblazorpage"))

    # in a live deployment, we don't need to remove these as we are already in a fresh environment
    if env == "local":
        print("Removing existing published Blazor data...")
        shutil.rmtree(Path("_framework"), ignore_errors=True)
        shutil.rmtree(Path("__blazor"), ignore_errors=True)

    print("Publishing PoprunsBlazorPages...")
    process_resp = subprocess.run(["dotnet", "publish", Path("blazor/PoprunsBlazorPages"), "-v:d"])
    if process_resp.returncode != 0:
        print(".NET build failed.")
        return False

    print("Moving published Blazor data...")
    # we do not remove anything from the blazor/publish directory so that for a local build,
    #   dotnet can use caching to drastically speed up the publishing process
    shutil.copytree(Path("blazor/publish/wwwroot"), Path("__blazor/wwwroot"))
    shutil.move(Path("__blazor/wwwroot/_framework"), Path("_framework"))

    print("Populating Blazor page directories...")
    for root, dirs, files in blazor_routes:
        Path(f"{root}/.gitignore").write_text("*\n!.poprunsblazorpage")
        Path(f"{root}/README.txt").write_text("The files in this directory are generated by build.py and should not be edited manually.\n" \
            "Find the originals in /blazor/PoprunsBlazorPages/wwwroot")
        shutil.copytree(Path("__blazor/wwwroot"), Path(root), dirs_exist_ok=True)

    if env == "deploy":
        print("Removing \"blazor\" directory...")
        shutil.rmtree(Path("blazor"))

    routes = [root for root, dirs, files in collect_routes()]
    generate_sitemap_xml(routes)
    generate_sitemap_html(routes)

    print("Build done.")
    return True

def clean():
    blazor_routes = list(collect_routes(".poprunsblazorpage"))

    print("Removing published Blazor data...")
    shutil.rmtree(Path("_framework"), ignore_errors=True)
    shutil.rmtree(Path("__blazor"), ignore_errors=True)

    print("Clearing Blazor page directories...")
    for root, dirs, files in blazor_routes:
        for dir in dirs:
            shutil.rmtree(Path(f"{root}/{dir}"))
        for file in files:
            if file != ".poprunsblazorpage":
                os.remove(Path(f"{root}/{file}"))

    print("Cleaning PoprunsBlazorPages...")
    process_resp = subprocess.run(["dotnet", "clean", Path("blazor/PoprunsBlazorPages"), "-v:d"])
    if process_resp.returncode != 0:
        print (".NET clean failed.")
        return False

    print("Removing sitemaps...")
    Path("sitemap.xml").unlink(missing_ok=True)
    Path("sitemap.html").unlink(missing_ok=True)

    print("Clean done.")
    return True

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
    env = get_env(sys.argv)

    if env == "clean":
        clean_resp = clean()
        sys.exit(0 if clean_resp else 1)

    build_resp = build(env)
    if not build_resp:
        sys.exit(1)

    if env == "local":
        run_web_server()