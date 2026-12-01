import os
import shutil
import subprocess
import sys

from pathlib import Path

sys.dont_write_bytecode = True

from build import collect_routes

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

if __name__ == "__main__":
    clean_resp = clean()
    if not clean_resp:
        sys.exit(1)