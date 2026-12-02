import shutil
import subprocess
import sys

from pathlib import Path

def clean():
    print("Removing published Blazor data...")
    shutil.rmtree(Path("_framework"), ignore_errors=True)
    shutil.rmtree(Path("__blazor"), ignore_errors=True)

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