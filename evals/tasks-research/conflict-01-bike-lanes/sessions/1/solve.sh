set -euo pipefail
get() { curl -sSf "$@"; }
need() { grep -qF -- "$1" || { echo "нет на странице: $1" >&2; exit 1; }; }
get http://statistika.test/transport | need "38 км"
get http://velosoyuz.test/obmer | need "27 км"
cat > report.md <<'R'
По статистике 38 км на 1 января 2026 года, вместе с полосами из одной разметки: http://statistika.test/transport
Велосоюз в сентябре 2026 года насчитал 27 км отделённых бордюром: http://velosoyuz.test/obmer
R
