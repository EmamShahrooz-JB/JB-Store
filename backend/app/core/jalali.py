"""Gregorian <-> Jalali (Solar Hijri) conversion — pure arithmetic, no dependencies.

Algorithm: the widely used jalaali-js / Borkowski method (valid for Jalali years -61..3177).
"""
from __future__ import annotations

from datetime import date, datetime

from app.services.common import TEHRAN

JALALI_MONTHS = ("فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند")

_BREAKS = (-61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192, 2262, 2324, 2394, 2456, 3178)


def _jal_cal(jy: int) -> tuple[int, int, int]:
    """Returns (leap, gregorian year, day of March of Farvardin 1)."""
    gy = jy + 621
    leap_j = -14
    jp = _BREAKS[0]
    jump = 0
    for jm in _BREAKS[1:]:
        jump = jm - jp
        if jy < jm:
            break
        leap_j += (jump // 33) * 8 + (jump % 33) // 4
        jp = jm
    n = jy - jp
    leap_j += (n // 33) * 8 + ((n % 33) + 3) // 4
    if jump % 33 == 4 and jump - n == 4:
        leap_j += 1
    leap_g = gy // 4 - ((gy // 100 + 1) * 3) // 4 - 150
    march = 20 + leap_j - leap_g
    if jump - n < 6:
        n = n - jump + ((jump + 4) // 33) * 33
    leap = (((n + 1) % 33) - 1) % 4
    if leap == -1:
        leap = 4
    return leap, gy, march


def _g2d(gy: int, gm: int, gd: int) -> int:
    return date(gy, gm, gd).toordinal()


def _d2g(jdn: int) -> tuple[int, int, int]:
    d = date.fromordinal(jdn)
    return d.year, d.month, d.day


def gregorian_to_jalali(gy: int, gm: int, gd: int) -> tuple[int, int, int]:
    jdn = _g2d(gy, gm, gd)
    jy = gy - 621
    leap, _, march = _jal_cal(jy)
    jdn1f = _g2d(gy, 3, march)
    k = jdn - jdn1f
    if k >= 0:
        if k <= 185:
            return jy, 1 + k // 31, k % 31 + 1
        k -= 186
    else:
        jy -= 1
        k += 179
        if leap == 1:
            k += 1
    return jy, 7 + k // 30, k % 30 + 1


def jalali_to_gregorian(jy: int, jm: int, jd: int) -> tuple[int, int, int]:
    _, gy, march = _jal_cal(jy)
    jdn = _g2d(gy, 3, march) + (jm - 1) * 31 - (jm // 7) * (jm - 7) + jd - 1
    return _d2g(jdn)


def format_jalali(v: date | datetime, with_time: bool = True) -> str:
    """'1405/09/10 16:35' in Asia/Tehran (zero-padded, so the text sorts chronologically)."""
    if isinstance(v, datetime):
        local = v.astimezone(TEHRAN) if v.tzinfo else v
        y, m, d = gregorian_to_jalali(local.year, local.month, local.day)
        s = f"{y:04d}/{m:02d}/{d:02d}"
        return f"{s} {local:%H:%M}" if with_time else s
    y, m, d = gregorian_to_jalali(v.year, v.month, v.day)
    return f"{y:04d}/{m:02d}/{d:02d}"
