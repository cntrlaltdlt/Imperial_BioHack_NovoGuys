# Matching binders to proteins, and docking them

Notes on `src/biohack/bind/`. What it does, why it is built this way, and where
it is weak.

## The problem

Five proteins, each bound by one molecule hidden somewhere in the spectrum pile.
We are handed the binding sites — `data/proteins/pockets.csv` gives a centre and
a box size for each target — so there is no pocket finding to do. The job is to
take the molecules the identification step produced, work out which one goes
with which protein, and put it in the right place in the right orientation.

Worth 10% for the matching and 5% for the pose.

## Why we wrote the docking engine

The obvious move is AutoDock Vina or smina. We did not, for a boring reason that
turned out to matter: PyPI's `vina` package ships wheels for linux x86-64 only,
and building it from source needs Boost and SWIG and fails against a current
Boost anyway, because the build forces `-std=c++11` and Boost 1.92 needs newer.
smina is not on PyPI at all.

The organisers run our pipeline themselves. A dependency that installs on some
machines is a dependency that fails on theirs, and "download a binary at run
time" is both fragile and against the offline rule. So the scoring function and
the search are ours, in NumPy, with RDKit for chemistry and SciPy for the
optimiser and the spatial queries. It installs wherever `uv sync` works.

The scoring function itself is not ours: it is Vina's, re-implemented. That is a
deliberate choice over inventing one. It is published, it is simple enough to
write down in twenty lines, and it has been validated against thousands of
complexes by people with more than a weekend.

## How it works

### Receptors (`receptor.py`)

The PDB is parsed by column — that is all the format guarantees — keeping one
altloc and dropping hydrogens. Two decisions:

**What to keep.** Protein always. Waters and crystallisation additives
(glycerol, formate, sulfate, chloride) are dropped: they are artefacts of how
the crystal was grown. Cofactors and metals are kept. NADPH fills half of target
1's cleft and the ligand has to dock around it; deleting it would invent space
that does not exist. We checked the cost of this before committing to it — the
cofactors remove between 1% and 5% of the free volume inside each box, so they
narrow the site without blocking it.

**Typing without hydrogens.** Crystal structures have no hydrogens, so
donor/acceptor character is inferred: all nitrogens donate and accept, oxygens
accept and also donate if they are a serine, threonine or tyrosine hydroxyl, and
a carbon is hydrophobic unless it has an N or O within bonding distance. That
last rule is geometric rather than a lookup table, so it works on cofactors too.

### The scoring function (`scoring.py`)

Vina's five terms, over heavy-atom pairs, as a function of surface distance
`s = r_ij - R_i - R_j`: two gaussians, a repulsion, a hydrophobic contact term
and a hydrogen-bond term, summed and then divided by `1 + 0.0586 * N_rot`.

Because the receptor is rigid, all of its contribution can be precomputed. We
build one grid per ligand atom type — twelve of them, fixed up front so the maps
are built once per target and reused — holding the energy a single atom of that
type would feel at each point. Scoring a pose is then a trilinear interpolation
per atom instead of a neighbour search, which is the difference between this
being feasible in Python and not.

The grid is checked against the pairwise sum it stands in for, and the error is
checked to fall as the fourth power of the spacing, which is the signature of
correct trilinear interpolation. A map built with the wrong radius would pass a
tolerance test and fail that one.

### The search (`search.py`, `torsions.py`)

Two stages.

**Rigid.** RDKit generates conformers; each is searched over position and
orientation only. Six variables, well conditioned, cheap. Each conformer gets a
Metropolis chain where every trial move ends in an L-BFGS-B minimisation, and a
quarter of the trial moves are a fresh random placement rather than a nudge.
Those restarts matter more than anything else in the search: without them a
large ligand random-walks and never finds the far side of the box. On our
hardest validation case the chain reached −8.1 without restarts and −26.9 with
them, for the same budget.

**Flexible.** The best few placements are then re-minimised with the rotatable
bonds free. This exists because rigid-conformer docking has a specific failure
mode we measured rather than guessed: redocking a cofactor from its crystal
conformer recovers the pose to 0.2 Å, but the closest generated conformer — only
1.0 Å away in shape — lands 7 Å away, because in a tight site 1 Å of shape error
is a clash that no amount of sliding and rotating will relieve. The flexible
stage adds Vina's intramolecular term so a molecule cannot win by folding
through itself.

"Rotatable" means single, acyclic, not an amide, with at least two heavy atoms
on each side. The last condition drops methyls and hydroxyls, which only move
hydrogens the scoring function cannot see.

Gradients are finite differences, but all the nudged poses are scored in a
single batched interpolation, so a gradient costs one pass rather than one per
variable.

### Ranking (`report.py`)

Sorting by docking score would get two things wrong.

**Size bias.** Vina's affinity grows with heavy atom count, so the biggest
molecule tends to win every pocket. We therefore score a molecule on a target
using both its affinity and its *preference* for that target over its own
average — which is closer to the question being asked, since every one of these
molecules binds something.

**One binder each.** The brief says five molecules, one per protein, so the
rank-1 answers should be a one-to-one matching. We solve for the best matching
over all five targets at once with the Hungarian algorithm rather than letting
one promiscuous molecule take every first place. The task asks us to sanity-check
that the five targets do not all pick the same molecule; this makes that
impossible by construction, and the check is still there as a test.

Ranks 2 and 3 are free — a wrong guess costs nothing and three is the cap — so
they are always filled. They prefer molecules not already spoken for by another
target. The exception is a molecule identified from several spectra: if we
cannot tell which picture it came from, those alternatives are far better guesses
than the next molecule down, and they take the free slots first.

## Validation

There is no answer key, so the only ground truth available locally is the
cofactors already bound in two of the PDB files. We remove one, dock it back,
and measure the symmetry-corrected RMSD from where crystallography put it.
`biohack-bind redock` runs this.

Rigid mode starts from the crystal conformer and tests the scoring function and
the placement search. Full mode throws the crystal geometry away and rebuilds
from SMILES, exactly as a real run does, and is harder.

Measured on this machine (`uv run biohack-bind redock`, seed 20261129):

| Cofactor | Target | Mode | RMSD | Score |
| --- | --- | --- | --- | --- |
| NDP | 1 | rigid | **0.33 A** | -13.97 |
| NDP | 1 | full | 8.87 A | -10.42 |
| HH2 | 2 | rigid | 6.63 A | +4.92 |
| HH2 | 2 | full | 3.01 A | -10.28 |

Only one of the four lands where crystallography put it, and that is worth
stating plainly rather than rounding up.

NDP rigid is the case that works, and it is the one that tests what rigid mode
is meant to test: given the right conformer, the energy landscape and the
optimiser find the right place in the box. HH2 rigid fails with a *positive*
score, which is a different kind of failure -- the crystal conformer clashes
with the rigid receptor as we have typed it, so no placement of it scores well.
That points at receptor preparation for that site, not at the search.

Both validation cases are nucleotide cofactors with twelve or more rotatable
bonds, which is the worst case for this approach and well outside what we
actually have to dock: the candidate set tops out at 13 torsions with a median
of 5, and at 48 heavy atoms with a median of 22. So these numbers are a floor
rather than an expectation. They are still the only honest evidence we have, and
what they support is ranking molecules against each other -- which is what
`targets.csv` needs -- rather than the submitted poses being close to the truth.

## Known weaknesses

- **The receptor is rigid.** No induced fit. Standard for docking at this speed,
  and wrong whenever the real site reorganises around the ligand.
- **Scoring is not affinity.** Vina's function ranks well and predicts badly.
  Treat the numbers as an ordering, not as binding constants.
- **No protonation or tautomer handling.** Molecules are docked as the SMILES
  writes them. A carboxylic acid that is really a carboxylate is typed as the
  acid.
- **Conformers are generated once, in vacuum.** A bound conformation that ETKDG
  does not produce can only be reached if the flexible stage can bend into it
  from something nearby.
- **Very flexible molecules degrade.** Cost grows with the torsion count and so
  does the chance of missing the global minimum.

## What we would do with another week

Rescore the top poses with something better than the function used to find them —
even a simple consensus over several scoring functions is a known improvement on
any single one. Dock the same molecule from independent seeds and keep the ones
that agree, since reproducibility across runs correlates with being right. And
use the assay itself: we are told the extract binds all five proteins, so the
answer is a consistent assignment of five molecules to five proteins, which is
more information than five independent rankings.
