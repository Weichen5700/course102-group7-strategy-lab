import re
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parents[2]
GOOGLE_DIR = BASE_DIR / "Google"
SITE_DIR = GOOGLE_DIR / "site"


def main():
    html = (SITE_DIR / "index.html").read_text(encoding="utf-8")
    css = (SITE_DIR / "styles.css").read_text(encoding="utf-8")
    data_js = (SITE_DIR / "data.js").read_text(encoding="utf-8")
    life_data_js = (SITE_DIR / "life_data.js").read_text(encoding="utf-8")
    engine_js = (SITE_DIR / "engine.js").read_text(encoding="utf-8")
    charts_js = (SITE_DIR / "charts.js").read_text(encoding="utf-8")
    app_js = (SITE_DIR / "app.js").read_text(encoding="utf-8")
    life_js = (SITE_DIR / "life.js").read_text(encoding="utf-8")

    # 1. Cross-check all $('id') references in app.js & life.js against index.html static IDs
    referenced_ids = set(re.findall(r"\$\('([a-zA-Z0-9_]+)'\)", app_js + "\n" + life_js))
    html_ids = set(re.findall(r'id="([a-zA-Z0-9_]+)"', html))
    missing = referenced_ids - html_ids
    assert not missing, f"Missing DOM IDs in index.html: {missing}"
    print(f"[PASS] All {len(referenced_ids)} static DOM IDs referenced in app.js & life.js exist in index.html!")

    # 2. Generate root index.html for GitHub Pages (referencing site/* with cache-busting version query)
    ver = "20261220v19"
    root_html = (
        html.replace('href="styles.css"', f'href="site/styles.css?v={ver}"')
        .replace('src="data.js"', f'src="site/data.js?v={ver}"')
        .replace('src="life_data.js"', f'src="site/life_data.js?v={ver}"')
        .replace('src="engine.js"', f'src="site/engine.js?v={ver}"')
        .replace('src="charts.js"', f'src="site/charts.js?v={ver}"')
        .replace('src="app.js"', f'src="site/app.js?v={ver}"')
        .replace('src="life.js"', f'src="site/life.js?v={ver}"')
    )
    (GOOGLE_DIR / "index.html").write_text(root_html, encoding="utf-8")
    print(f"[PASS] Synced root index.html for GitHub Pages (cache-buster ?v={ver}).")

    # 3. Bundle single-file portable HTML for classroom offline presentation
    bundled = html.replace('<link rel="stylesheet" href="styles.css">', f"<style>\n{css}\n</style>")
    bundled = bundled.replace('<script src="data.js"></script>', f"<script>\n{data_js}\n</script>")
    bundled = bundled.replace('<script src="life_data.js"></script>', f"<script>\n{life_data_js}\n</script>")
    bundled = bundled.replace('<script src="engine.js"></script>', f"<script>\n{engine_js}\n</script>")
    bundled = bundled.replace('<script src="charts.js"></script>', f"<script>\n{charts_js}\n</script>")
    bundled = bundled.replace('<script src="app.js"></script>', f"<script>\n{app_js}\n</script>")
    bundled = bundled.replace('<script src="life.js"></script>', f"<script>\n{life_js}\n</script>")

    out_single = GOOGLE_DIR / "102課程_全組PK戰情與簡報系統_單檔離線版.html"
    out_single.write_text(bundled, encoding="utf-8")
    print(f"[PASS] Bundled portable single-file HTML: {out_single} ({out_single.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
