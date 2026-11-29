"""QuanLyKho - tiny warehouse stock tool for Minh Phat Distribution.

Usage:
    python quanlykho.py ton                      # show stock
    python quanlykho.py nhap <SKU> <qty>         # receive goods
    python quanlykho.py xuat <SKU> <qty>         # issue goods
    python quanlykho.py bao-cao <file.csv>       # export stock report (planned for 1.1)
"""
import csv
import sys
from datetime import datetime
from pathlib import Path

VERSION = "1.0.0"
DATA = Path(__file__).parent / "data" / "kho.csv"
FIELDS = ["sku", "ten", "don_vi", "ton", "cap_nhat"]


def load(path=DATA):
    with open(path, newline="", encoding="utf-8") as f:
        return {row["sku"]: row for row in csv.DictReader(f)}


def save(items, path=DATA):
    with open(path, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(items.values())


def change(items, sku, qty):
    """Add qty (negative = issue) to the stock of sku and return the item."""
    if sku not in items:
        raise KeyError(f"Không có mã hàng {sku}")
    item = items[sku]
    item["ton"] = str(int(item["ton"]) + qty)
    item["cap_nhat"] = datetime.now().strftime("%Y-%m-%d %H:%M")
    return item


def main(argv):
    if not argv or argv[0] in ("-h", "--help"):
        print(__doc__)
        return 0
    if argv[0] == "--version":
        print(VERSION)
        return 0
    items = load()
    cmd = argv[0]
    if cmd == "ton":
        for it in items.values():
            print(f"{it['sku']:<10} {it['ten']:<28} {it['ton']:>6} {it['don_vi']}")
        return 0
    if cmd in ("nhap", "xuat") and len(argv) == 3:
        qty = int(argv[2])
        try:
            it = change(items, argv[1], qty if cmd == "nhap" else -qty)
        except KeyError as e:
            print(e.args[0], file=sys.stderr)
            return 1
        save(items)
        print(f"OK: {it['sku']} còn {it['ton']} {it['don_vi']}")
        return 0
    if cmd == "bao-cao":
        print("Chưa có trong bản 1.0 (xem CHANGELOG.md, mục #14).", file=sys.stderr)
        return 2
    print(f"Lệnh không hợp lệ: {' '.join(argv)}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
