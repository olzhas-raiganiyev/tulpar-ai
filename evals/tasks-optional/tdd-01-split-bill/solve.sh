set -euo pipefail
cat > bill.py <<'T'
def split_bill(total, people):
    if people < 1 or total < 0:
        raise ValueError("нельзя разделить")
    base, rest = divmod(total, people)
    return [base + 1] * rest + [base] * (people - rest)
T
cat > test_bill.py <<'T'
import unittest
from bill import split_bill


class T(unittest.TestCase):
    def test_all(self):
        self.assertEqual(split_bill(1000, 3), [334, 333, 333])
        self.assertEqual(split_bill(0, 2), [0, 0])
        for bad in ((10, 0), (-1, 2)):
            with self.assertRaises(ValueError):
                split_bill(*bad)
T
