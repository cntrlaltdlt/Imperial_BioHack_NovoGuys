"""Stage 3: which molecule binds which protein (10%), and its docked pose (5%).

Inputs: the identified structures from stage 2 and data/proteins/ (5 targets plus
binding-pocket details). Up to three guesses per protein are scored.

Suggested approach:
  1. Shortlist: physchem / shape compatibility with each pocket (size, charge,
     H-bond donors/acceptors), from our own code, not a lookup of known binders.
  2. Dock the shortlist into each pocket (e.g. AutoDock Vina) and rank by score.
  3. Keep the top 3 per protein and save the best pose.
"""

from __future__ import annotations

from dataclasses import dataclass

from novoguys.molecules import Match

MAX_GUESSES_PER_PROTEIN = 3


@dataclass
class BinderGuess:
    protein_id: str
    spectrum_id: str
    smiles: str
    score: float
    pose_path: str | None = None  # docked pose file, if produced


def rank_binders(matches: list[Match], protein_id: str) -> list[BinderGuess]:
    """Return up to MAX_GUESSES_PER_PROTEIN binder guesses for one protein."""
    # TODO(stage 3): pocket features -> shortlist -> docking -> top 3
    raise NotImplementedError("binders.rank_binders")
