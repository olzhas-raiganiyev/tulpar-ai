set -euo pipefail
sed -i.bak 's/names = {r\["напиток"\] for r in rows}/names = dict.fromkeys(r["напиток"] for r in rows)/' top.py && rm top.py.bak
