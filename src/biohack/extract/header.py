"""Read acquisition details from the text printed on a plot.

Only what is printed is reported: a field that the figure does not show is
left out of the result, never guessed.
"""

from __future__ import annotations

import re

_NUMBER = r"(\d+(?:\.\d+)?)"
_FORMULA = re.compile(r"^(?:[A-Z][a-z]?\d*){2,}$")
_ELEMENTS = {
    "C", "H", "N", "O", "P", "S", "F", "Cl", "Br", "I", "Na", "K", "Si", "B", "Se",
}


def parse_header(texts: list[str]) -> dict[str, str]:
    """Extract MGF header fields from the non-label text of one panel."""
    fields: dict[str, str] = {}
    joined = " ".join(texts)

    polarity = None
    precursor = None

    # "<file>.d: +MS2(533.3100), 40.0eV, 15.68min #1856"
    match = re.search(rf"([+-])\s*MS2?\s*\(\s*{_NUMBER}\s*\)", joined)
    if match:
        polarity, precursor = match.group(1), match.group(2)
    # "+ESI Product Ion (388.0937) CE 35"
    match = re.search(rf"([+-])\s*ESI.*?\(\s*{_NUMBER}\s*\)", joined)
    if match:
        polarity, precursor = match.group(1), match.group(2)
    # "MS2 919.3200 ES+ CE20"
    match = re.search(rf"MS2\s+{_NUMBER}", joined)
    if match and precursor is None:
        precursor = match.group(1)
    match = re.search(r"\bES([+-])", joined)
    if match and polarity is None:
        polarity = match.group(1)

    if precursor is not None:
        fields["PEPMASS"] = precursor
    if polarity is not None:
        fields["IONMODE"] = "positive" if polarity == "+" else "negative"
        fields["CHARGE"] = f"1{polarity}"

    match = re.search(rf"{_NUMBER}\s*eV\b", joined) or re.search(rf"\bCE\s*{_NUMBER}", joined)
    if match:
        fields["COLLISION_ENERGY"] = match.group(1)
    match = re.search(rf"{_NUMBER}\s*min\b", joined)
    if match:
        fields["RTINSECONDS"] = f"{float(match.group(1)) * 60:.1f}"
    match = re.search(r"#\s*(\d+)", joined)
    if match:
        fields["SCANS"] = match.group(1)

    for text in texts:
        token = text.strip()
        if is_formula(token):
            fields["FORMULA"] = token
            break
    return fields


def is_formula(token: str) -> bool:
    """True for a molecular formula such as C21H24N2O5."""
    if not _FORMULA.match(token) or not any(character.isdigit() for character in token):
        return False
    elements = re.findall(r"[A-Z][a-z]?", token)
    return "C" in elements and all(element in _ELEMENTS for element in elements)
