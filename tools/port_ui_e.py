#!/usr/bin/env python3
"""One-off porter: brings the "Clay Aurora" UI (variant E, Vite/react-router) back into the
real Next.js frontend. Only presentation changes are taken; routing adapters are converted back
to next/link + next/navigation, "use client" directives are preserved from our originals, and the
offline demo backend (lib/demo.ts, api.ts fallback) is never imported.
Files listed in MANUAL are ported by hand (server components / layouts / logo / css)."""
import re
import sys
from pathlib import Path

E = Path.home() / "JB-Store-UIs-src/x/modern-claymorphism-website-redesign/src"
F = Path.home() / "JB-Store/frontend/src"

MANUAL = {
    "index.css", "App.tsx", "main.tsx", "vite-env.d.ts", "utils/cn.ts", "lib/nav.tsx", "lib/demo.ts",
    "lib/api.ts", "lib/useApi.ts", "components/Logo.tsx", "components/providers.tsx",
    "pages/not-found.tsx", "pages/store/not-found.tsx", "pages/store/page.tsx", "pages/store/layout.tsx",
    "pages/store/products/page.tsx", "pages/store/product/_slug/page.tsx", "pages/store/category/_slug/page.tsx",
    "pages/store/contact/page.tsx", "pages/store/_page/page.tsx", "pages/store/account/layout.tsx",
}


def target(rel: str) -> str:
    if not rel.startswith("pages/"):
        return rel
    p = rel[len("pages/"):]
    p = re.sub(r"/_([a-z]+)(?=/)", r"/[\1]", "/" + p)[1:]
    if p.startswith("store/"):
        p = "app/(store)/" + p[len("store/"):]
    elif p.startswith("admin/"):
        p = "app/jb-console/" + p[len("admin/"):]
    elif p == "admin/page.tsx":
        p = "app/jb-console/page.tsx"
    return p


def convert(src: str, had_client: bool) -> str:
    out = src
    out = out.replace('import Link from "@/lib/nav";', 'import Link from "next/link";')

    def nav_imp(m: re.Match) -> str:
        names = [n.strip() for n in m.group(1).split(",") if n.strip()]
        assert "useTitle" not in names, "useTitle in auto file"
        return "import { " + ", ".join(names) + ' } from "next/navigation";'

    out = re.sub(r'import \{([^}]*)\} from "@/lib/nav";', nav_imp, out)
    for bad in ("@/lib/nav", "react-router", "@/lib/demo", "import.meta", "@/pages/"):
        assert bad not in out, f"leftover {bad}"
    if had_client and not out.lstrip().startswith('"use client"'):
        out = '"use client";\n' + out
    return out


def main(apply: bool) -> None:
    changed = []
    for f in sorted(E.rglob("*")):
        if not f.is_file() or f.suffix not in (".ts", ".tsx"):
            continue
        rel = f.relative_to(E).as_posix()
        if rel in MANUAL:
            continue
        dst = F / target(rel)
        if not dst.exists():
            if rel == "components/motion.tsx":
                dst.parent.mkdir(parents=True, exist_ok=True)
                new = '"use client";\n' + f.read_text()
                if apply:
                    dst.write_text(new)
                changed.append(("NEW", rel, str(dst)))
                continue
            print("SKIP (no target):", rel, "->", dst)
            continue
        old = dst.read_text()
        had_client = old.lstrip().startswith('"use client"')
        new = convert(f.read_text(), had_client)
        if new != old:
            changed.append(("UPD", rel, str(dst)))
            if apply:
                dst.write_text(new)
    for c in changed:
        print(*c)
    print(len(changed), "files", "written" if apply else "(dry run)")


if __name__ == "__main__":
    main("--apply" in sys.argv)
