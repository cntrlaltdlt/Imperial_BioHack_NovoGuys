"""Tests for reading header text off a figure.

The formula line has been the most error-prone thing on the plots: OCR
reads its letter O as a zero, and it drops characters off the end. Both
failures produce something that still looks like a formula, so they are
caught here rather than in the output.
"""

from __future__ import annotations

import pytest

from biohack.extract.header import formula_mass, parse_header, repair_formula


@pytest.mark.parametrize(
    "token, expected",
    [
        ("C40H78NO8P", "C40H78NO8P"),
        ("C15H10O7", "C15H10O7"),
        ("C20H16O10", "C20H16O10"),
        # Zeros OCR read in place of the letter O are put back.
        ("C47H8406", "C47H84O6"),
        ("C21H3005", "C21H30O5"),
    ],
)
def test_formula_is_read_or_repaired(token: str, expected: str) -> None:
    assert repair_formula(token) == expected


@pytest.mark.parametrize(
    "token",
    [
        "C18",  # an LC column, printed in the method line
        "S4",  # a sample label
        "Fraction",  # a word
        "",
        # Tails left when OCR loses the end of a token. Each is legal Hill
        # notation but far too unsaturated to be a molecule.
        "C34H",
        "C20H2",
        "C4O",
        "CO",
    ],
)
def test_non_formulas_are_rejected(token: str) -> None:
    assert repair_formula(token) is None


def test_fused_aromatics_are_still_accepted() -> None:
    """The unsaturation ceiling must not reject real, very unsaturated rings."""
    assert repair_formula("C24H12") == "C24H12"  # coronene
    assert repair_formula("C14H10") == "C14H10"  # anthracene


def test_formula_mass_is_monoisotopic() -> None:
    assert formula_mass("C40H78NO8P") == pytest.approx(731.547, abs=0.01)
    assert formula_mass("C8H10N4O2") == pytest.approx(194.080, abs=0.01)


def test_formula_lighter_than_its_own_fragments_is_dropped() -> None:
    """A fragment cannot outweigh the molecule, so such a reading is wrong."""
    assert parse_header(["C15H10O7"], max_peak_mz=998.8) == {}
    # Without the peaks there is nothing to contradict it.
    assert parse_header(["C15H10O7"])["FORMULA"] == "C15H10O7"


def test_a_good_formula_later_in_the_text_still_wins() -> None:
    """Rejecting one token must not stop the search at that token."""
    fields = parse_header(["Fraction 7", "C18", "C40H78NO8P"], max_peak_mz=730.6)
    assert fields["FORMULA"] == "C40H78NO8P"


def test_an_adduct_peak_above_the_neutral_mass_is_tolerated() -> None:
    """[M+K]+ sits 39 Da above the molecule; that must not drop the formula."""
    fields = parse_header(["C8H10N4O2"], max_peak_mz=formula_mass("C8H10N4O2") + 39)
    assert fields["FORMULA"] == "C8H10N4O2"


def test_printed_fields_are_read_and_absent_ones_left_out() -> None:
    fields = parse_header(["S4", "MS2 439.0640 ES+"])
    assert fields["PEPMASS"] == "439.0640"
    assert fields["IONMODE"] == "positive"
    assert fields["CHARGE"] == "1+"
    assert "COLLISION_ENERGY" not in fields
