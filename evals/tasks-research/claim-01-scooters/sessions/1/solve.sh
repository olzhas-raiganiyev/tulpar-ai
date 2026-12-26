set -euo pipefail
get() { curl -sSf "$@"; }
need() { grep -qF -- "$1" || { echo "нет на странице: $1" >&2; exit 1; }; }
get http://vesti.test/samokaty | need "номер 41"
get http://gorsovet.test/resheniya/41 | need "Садовой"
cat > report.md <<'R'
Нет. «Вести» написали о полном запрете (http://vesti.test/samokaty), но горсовет его отклонил.
С 1 апреля 2027 года нельзя ездить только по улице Садовой и в Городском парке: http://gorsovet.test/resheniya/41
R
