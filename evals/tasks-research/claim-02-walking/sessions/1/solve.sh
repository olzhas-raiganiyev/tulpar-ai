set -euo pipefail
get() { curl -sSf "$@"; }
need() { grep -qF -- "$1" || { echo "нет на странице: $1" >&2; exit 1; }; }
get http://zdorovye.test/hodba | need "Норова"
get http://norov-institut.test/raboty/davlenie | need "31 человека"
cat > report.md <<'R'
Нет. «Здоровье сегодня» (http://zdorovye.test/hodba) пересказало работу неверно.
В самой работе 31 человек, давление снизилось в среднем на 4 %, вывод предварительный: http://norov-institut.test/raboty/davlenie
R
