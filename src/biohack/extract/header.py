"""Read acquisition details from the text printed on a plot.

Only what is printed is reported: a field that the figure does not show is
left out of the result, never guessed.
"""

from __future__ import annotations

import itertools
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
        formula = read_formula(text.strip())
        if formula:
            fields["FORMULA"] = formula
            break
    return fields


def read_formula(token: str) -> str | None:
    """Return the molecular formula a text token shows, or None.

    OCR cannot tell the letter O from the digit 0, and in a formula both are
    common: "C8H8O3" comes back as "C8H803". So every O and 0 in the token
    is tried both ways, and the reading kept is the one that is a possible
    molecule. That is nearly always unique, because the wrong readings need
    far more hydrogens than the carbons could hold (H803) or name an element
    twice. Among several possible readings the one closest to the OCR text
    wins.
    """
    if not 3 <= len(token) <= 40:
        return None
    positions = [i for i, character in enumerate(token) if character in "O0"]
    if len(positions) > 10:
        return None
    best = None
    for choice in itertools.product("O0", repeat=len(positions)):
        characters = list(token)
        for position, character in zip(positions, choice):
            characters[position] = character
        reading = "".join(characters)
        if not _plausible_formula(reading):
            continue
        changes = sum(a != b for a, b in zip(reading, token))
        if best is None or changes < best[0]:
            best = (changes, reading)
    return best[1] if best else None


def _plausible_formula(token: str) -> bool:
    """True for a formula that could be a real molecule."""
    if not is_formula(token):
        return False
    counts: dict[str, int] = {}
    for element, digits in re.findall(r"([A-Z][a-z]?)(\d*)", token):
        if element in counts or digits.startswith("0"):
            return False  # an element named twice, or a count like "08"
        counts[element] = int(digits or 1)
    # A molecule cannot hold more hydrogens than its skeleton has free
    # valences: 2C + 2 for a saturated chain, one more per N or P.
    carbons = counts.get("C", 0)
    limit = 2 * carbons + counts.get("N", 0) + counts.get("P", 0) + counts.get("Si", 0) * 2 + 3
    return counts.get("H", 0) <= limit and all(count <= 200 for count in counts.values())


def is_formula(token: str) -> bool:
    """True for a molecular formula such as C21H24N2O5."""
    if not _FORMULA.match(token) or not any(character.isdigit() for character in token):
        return False
    elements = re.findall(r"[A-Z][a-z]?", token)
    return "C" in elements and all(element in _ELEMENTS for element in elements)
