set -euo pipefail
get() { curl -sSf "$@"; }
need() { grep -qF -- "$1" || { echo "нет на странице: $1" >&2; exit 1; }; }
get http://uslugi.test/torgovlya-v-parkah | need "18 500"
get http://park.test/ | need "000-02-15"
cat > report.md <<'R'
Плата 18 500 ₸, срок 15 рабочих дней: http://uslugi.test/torgovlya-v-parkah
Документы: заявление, схема размещения точки, договор на вывоз мусора.
Можно ли работать зимой, на сайтах не указано. Уточнить в администрации парка: +7 700 000-02-15 (http://park.test/).
R
