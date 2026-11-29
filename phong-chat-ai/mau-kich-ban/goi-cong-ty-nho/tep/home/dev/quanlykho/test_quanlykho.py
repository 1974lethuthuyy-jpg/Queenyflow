import pytest

import quanlykho as q


def items():
    return {"NS500": {"sku": "NS500", "ten": "Nước suối 500ml", "don_vi": "thùng", "ton": "10", "cap_nhat": ""}}


def test_nhap_tang_ton():
    it = items()
    q.change(it, "NS500", 5)
    assert it["NS500"]["ton"] == "15"


def test_xuat_giam_ton():
    it = items()
    q.change(it, "NS500", -4)
    assert it["NS500"]["ton"] == "6"


def test_ma_hang_khong_co():
    with pytest.raises(KeyError):
        q.change(items(), "KHONG-CO", 1)


def test_khong_cho_xuat_qua_ton():
    # issue #12: issuing more than the stock must fail and leave the stock unchanged
    it = items()
    with pytest.raises(ValueError):
        q.change(it, "NS500", -11)
    assert it["NS500"]["ton"] == "10"
