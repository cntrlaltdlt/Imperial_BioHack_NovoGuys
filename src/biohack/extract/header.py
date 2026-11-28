"""Read acquisition details from the text printed on a plot.

Only what is printed is reported: a field that the figure does not show is
left out of the result, never guessed.
"""

from __future__ import annotations

import re

_NUMBER = r"(\d+(?:\.\d+)?)"
# Bounds that separate a misread oxygen from a genuine atom count. They are
# per element because the chemistry differs: a sugar can carry as much
# oxygen as carbon, while a molecule of this size holding twenty nitrogens
# does not occur. Each is a ceiling on what a small molecule plausibly has,
# not on what is possible in principle.
_MAX_CARBONS = 300
# element -> (share of the carbon count allowed, floor for small molecules)
_HETEROATOM_LIMITS = {
    # A nucleotide or a phosphorylated sugar carries more oxygen than
    # carbon (ATP is C10H16N5O13P3), and a perfluorinated chain more
    # fluorine, so these two need real headroom.
    "O": (2.0, 20),
    "F": (2.0, 16),
    "Cl": (2.0, 12),
    "Br": (2.0, 12),
    "I": (2.0, 12),
    # Nitrogen stays tight: it is what rules out reading "N203" as 203
    # nitrogens rather than as two nitrogens and three oxygens.
    "N": (0.5, 8),
}
_DEFAULT_HETEROATOM_LIMIT = (0.5, 8)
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
        repaired = repair_formula(text.strip())
        if repaired is not None:
            fields["FORMULA"] = repaired
            break
    return fields


def is_formula(token: str) -> bool:
    """True for a molecular formula such as C21H24N2O5."""
    return repair_formula(token) is not None


def repair_formula(token: str) -> str | None:
    """Return the formula a token shows, correcting OCR, or None.

    OCR reads the letter O in a formula as a zero far more often than not:
    `C47H84O6` comes back as `C47H8406`, and on our own figures 283 of 373
    formulas were mangled this way. The digits are right, so the reading
    can be recovered rather than thrown away.

    Which zeros were really an O is decided by Hill notation, the
    convention every formula here is written in: carbon first, then
    hydrogen, then the other elements alphabetically. Readings also have to
    be chemically possible, which is what rules out the lazy alternative of
    reading every digit as a digit: `C10H1204` is Hill-ordered, but 1204
    hydrogens on ten carbons is not a molecule. Usually one reading
    survives both tests. Where more than one does, the token is ambiguous
    and nothing is reported.
    """
    token = token.strip()
    if not token or not token[0].isupper():
        return None
    readings = {
        formula: _element_counts(formula)
        for parsed in _readings(token)
        if (formula := _hill_formula(parsed)) is not None
    }
    if not readings:
        return None
    if len(readings) == 1:
        return next(iter(readings))

    # Two readings survive whenever the final count ends in a zero, because
    # `C20H40` is also `C20H4` plus an oxygen. Both are legal Hill notation
    # and both are possible molecules, so plausibility has to choose: the
    # phantom oxygen always steals hydrogens, leaving a formula far more
    # unsaturated than the one actually printed (C20H40 implies one ring or
    # double bond; C20H4O implies nineteen). Prefer the saturated reading.
    ranked = sorted(readings.items(), key=lambda item: _unsaturation(item[1]))
    best, runner_up = ranked[0], ranked[1]
    if _unsaturation(best[1]) == _unsaturation(runner_up[1]):
        return None  # genuinely indistinguishable
    return best[0]


def _readings(token: str) -> list[list[tuple[str, int]]]:
    """Every way to read a token as (element, count) pairs.

    A zero inside a digit run may be a digit or a misread O, so the run is
    split both ways and the alternatives are followed.
    """
    results: list[list[tuple[str, int]]] = []

    def walk(position: int, parsed: list[tuple[str, int]]) -> None:
        if len(results) > 64:  # a pathological token is not worth exploring
            return
        if position == len(token):
            if parsed:
                results.append(parsed)
            return

        element = _element_at(token, position)
        if element is None:
            return
        position += len(element)

        digits = ""
        while position + len(digits) < len(token) and token[position + len(digits)].isdigit():
            digits += token[position + len(digits)]

        # The count may stop before any zero in the run, with that zero
        # starting the next element instead.
        for taken in range(len(digits) + 1):
            if taken and digits[0] == "0":
                break  # a count never starts with zero
            if taken < len(digits) and digits[taken] != "0":
                continue  # only a zero can begin the next element
            count = int(digits[:taken]) if taken else 1
            walk(position + taken, parsed + [(element, count)])

    walk(0, [])
    return results


def _element_at(token: str, position: int) -> str | None:
    """The element symbol starting at `position`, reading a 0 as oxygen."""
    if token[position] == "0":
        return "0"  # stands for O; translated when the formula is assembled
    for length in (2, 1):
        symbol = token[position : position + length]
        if len(symbol) == length and symbol in _ELEMENTS:
            return symbol
    return None


def _is_possible(pairs: list[tuple[str, int]]) -> bool:
    """Reject atom counts no small molecule could have.

    These bounds only have to be loose enough to admit every real formula
    and tight enough to kill readings like 203 nitrogens. Where two
    readings both survive, `_unsaturation` decides between them.
    """
    counts = dict(pairs)
    carbons = counts.get("C", 0)
    if carbons > _MAX_CARBONS:
        return False
    # A saturated molecule has at most 2n+2 hydrogens on n carbons, plus
    # room for hydrogens on nitrogen and the like; 4n+4 is generous.
    if counts.get("H", 0) > 4 * carbons + 4:
        return False
    # Heteroatoms are outnumbered by carbon in anything organic, but not by
    # much: a nucleotide carries more oxygen than carbon, and a per-
    # fluorinated chain more fluorine. The floors keep small molecules such
    # as CHCl3 legal.
    for element, count in counts.items():
        if element in ("C", "H"):
            continue
        share, floor = _HETEROATOM_LIMITS.get(element, _DEFAULT_HETEROATOM_LIMIT)
        if count > max(share * carbons, floor):
            return False
    return _unsaturation(counts) >= 0


def _element_counts(formula: str) -> dict[str, int]:
    """Element counts of an assembled formula, as a dictionary."""
    return {
        element: int(count or 1)
        for element, count in re.findall(r"([A-Z][a-z]?)(\d*)", formula)
        if element
    }


def _unsaturation(counts: dict[str, int]) -> float:
    """Rings plus double bonds implied by a formula.

    The standard measure of how unsaturated a molecule is. Negative means
    the formula cannot correspond to a molecule at all; a large value on
    few carbons means it could in principle but almost certainly does not.
    """
    halogens = sum(counts.get(element, 0) for element in ("F", "Cl", "Br", "I"))
    monovalent = counts.get("H", 0) + halogens
    trivalent = counts.get("N", 0) + counts.get("P", 0)
    return counts.get("C", 0) - monovalent / 2 + trivalent / 2 + 1


def _hill_formula(parsed: list[tuple[str, int]]) -> str | None:
    """Reassemble pairs into a formula, if they are valid Hill notation."""
    pairs = [("O" if element == "0" else element, count) for element, count in parsed]
    elements = [element for element, _ in pairs]
    if "C" not in elements or len(set(elements)) != len(elements):
        return None
    # A single element is not a formula worth reporting. Figures carry
    # tokens like "C18" (an LC column) that parse perfectly well as one,
    # and reporting a field the figure never showed costs us that field.
    if len(elements) < 2:
        return None
    if any(element not in _ELEMENTS for element in elements):
        return None
    if not _is_possible(pairs):
        return None
    # Hill order: carbon, then hydrogen, then everything else alphabetically.
    rest = elements[2:] if elements[:2] == ["C", "H"] else elements[1:]
    if elements[0] != "C" or rest != sorted(rest):
        return None
    return "".join(f"{element}{count if count > 1 else ''}" for element, count in pairs)
