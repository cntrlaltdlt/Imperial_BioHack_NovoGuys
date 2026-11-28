"""Tests for reading a figure: formula repair and axis detection.

The figures here are drawn by hand rather than taken from the challenge set,
so the expected answer is known and no data is needed to run them.
"""

from __future__ import annotations

import numpy as np

from biohack.extract.geometry import find_panels
from biohack.extract.header import parse_header, read_formula


class TestReadFormula:
    """OCR cannot tell the letter O from the digit 0; the reader puts it back."""

    def test_restores_an_oxygen_read_as_a_zero(self):
        assert read_formula("C8H803") == "C8H8O3"
        assert read_formula("C17H1604") == "C17H16O4"
        assert read_formula("C19H25N504") == "C19H25N5O4"

    def test_restores_a_zero_read_as_an_oxygen(self):
        assert read_formula("C1OH12O5") == "C10H12O5"

    def test_leaves_a_formula_that_is_already_right(self):
        for formula in ("C40H77NO9", "C43H80NO7P", "C6H6", "CO2"):
            assert read_formula(formula) == formula

    def test_rejects_text_that_is_not_a_formula(self):
        for text in ("S4", "F24-4", "Peak 23", "Cpd. 21", "409.1715", "100", ""):
            assert read_formula(text) is None

    def test_rejects_a_reading_no_molecule_could_have(self):
        # More hydrogens than the carbons can hold, and an element named twice.
        assert read_formula("C2H90") is None
        assert read_formula("C2SH27CIN402") is None

    def test_a_panel_s_text_yields_the_repaired_formula(self):
        assert parse_header(["S4", "C20H16010"])["FORMULA"] == "C20H16O10"


def _crowded_figure() -> np.ndarray:
    """A plot whose sticks are packed tightly enough to touch each other.

    Below a certain spacing the sticks merge near the axis into rows of
    unbroken ink that are long enough to pass for part of the axis line, but
    stop short of its ends. Reading the axis from those rows puts its ends in
    the wrong place, which is what this figure is for.
    """
    darkness = np.zeros((300, 400), dtype=np.float32)
    axis_left, axis_right, baseline = 20, 380, 200
    darkness[baseline : baseline + 2, axis_left : axis_right + 1] = 1.0  # x-axis
    darkness[40 : baseline + 2, axis_left : axis_left + 2] = 1.0  # y-axis
    for tick in range(axis_left, axis_right + 1, 60):
        darkness[baseline + 2 : baseline + 7, tick : tick + 2] = 1.0
    rng = np.random.default_rng(0)
    for column in range(80, 301, 3):  # sticks, every third column
        height = int(rng.integers(5, 150))
        darkness[baseline - height : baseline, column : column + 2] = 1.0
    darkness[baseline - 4 : baseline, 80:302] = 1.0  # where they touch
    return darkness


class TestFindPanels:
    def test_touching_sticks_do_not_become_part_of_the_axis(self):
        panels = find_panels(_crowded_figure())
        assert len(panels) == 1
        panel = panels[0]
        # The axis line is two rows, not the six that the sticks make with it.
        assert panel.baseline_top == 200
        assert panel.baseline_bottom == 201
        # Its ends are the axis's, not the narrower span of the sticks.
        assert panel.left < 50
        assert panel.right > 301

    def test_a_plain_figure_is_still_read(self):
        darkness = np.zeros((300, 400), dtype=np.float32)
        darkness[200:202, 20:381] = 1.0
        for tick in range(20, 381, 60):
            darkness[202:207, tick : tick + 2] = 1.0
        for column, height in ((100, 80), (200, 150), (300, 40)):
            darkness[200 - height : 200, column : column + 2] = 1.0
        panels = find_panels(darkness)
        assert len(panels) == 1
        assert panels[0].baseline_top == 200
