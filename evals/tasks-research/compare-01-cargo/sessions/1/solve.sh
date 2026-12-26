set -euo pipefail
get() { curl -sSf "$@"; }
need() { grep -qF -- "$1" || { echo "нет на странице: $1" >&2; exit 1; }; }
get http://sayga.test/k2 | need "690 000"
get http://berkut.test/kargo | need "745 000"
get http://kulan.test/kulan-5 | need "612 000"
get http://velotest.test/gruzovye-2026 | need "61 км"
cat > report.md <<'R'
Беркут Карго

С грузом 100 кг он проехал 61 км, «Сайга К2» — 46, «Кулан 5» — 38: http://velotest.test/gruzovye-2026
Цены: 745 000 ₸ (http://berkut.test/kargo), 690 000 ₸ (http://sayga.test/k2), 612 000 ₸ (http://kulan.test/kulan-5).
R
