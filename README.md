# NovaGuys — Needles in a Haystack

Which spectrum contains the molecule that binds each protein? For the Novogaia track at Imperial BioHack × Anthropic, we built a local pipeline that reads tandem mass spectra (MS/MS) from images, proposes molecular structures, and ranks candidate binders for five protein targets.

The saved submission contains **2,000 spectra**, structure assignments for **1,989** of them, and **three ranked candidates per target**. The browser lets you follow a prediction from its measured peaks to its proposed structure and docked pose.

## Open the website

If you already have the repository, run these commands from its root. Each teammate starts a local server on their own computer. The first launch uses `uv` to set up the Python 3.12 environment. [Install uv](https://docs.astral.sh/uv/getting-started/installation/)

```bash
git switch main
git pull --ff-only
uv run biohack-web
```

Keep the terminal open and visit the [NovaGuys workspace](http://127.0.0.1:8000/). The saved results and presentation example are included in the checkout. If port 8000 is busy, run `uv run biohack-web --port 8001` and use the address printed in the terminal. Press Ctrl+C to stop the server.

**Try one prediction.** On **Overview**, select spectrum `0222`, the first-ranked candidate for Target 1. Choose **Inspect** to see its peaks, molecular structure and metadata. Open **Protein targets → Target 01** to rotate its predicted ligand pose. **Export results** downloads the spectra, assignments, rankings and available poses together.

To browse another run, pass `--submission <folder>` to `biohack-web`. Pass `--images <folder>` if the original spectrum images are stored elsewhere.

## Present the two-minute demo

Choose **Present project** on the overview or open the [presentation directly](http://127.0.0.1:8000/#present). Use **Next** or the arrow keys to move through the five chapters. [Two-minute script and click-by-click cues](docs/frontend_demo.md)

In **Read the image**, click **Run extractor** on the synthetic three-panel figure and select `0004b` to show the middle panel’s recovered peaks. This step needs Tesseract. The following chapters use a structure and pose from the saved submission, then explain how we would investigate a molecule with no reference entry.

### Tesseract for image extraction

Install Tesseract 5 on the machine running the live extraction or the full pipeline. Browsing saved results requires only the Python environment.

| Platform | Install command |
| --- | --- |
| macOS with Homebrew | `brew install tesseract` |
| Debian or Ubuntu | `sudo apt-get install tesseract-ocr` |
| Windows with WinGet | `winget install UB-Mannheim.TesseractOCR` |

Run `tesseract --version` to see which build is on your path. If the extractor cannot find it, set `TESSERACT_CMD` to the full path of the executable. The OCR build can affect the masses recovered from printed labels.

## Reproduce the submission

**Try one image from a clean checkout.** The worked example exercises the same extractor used for the challenge. From a Bash shell, run the following and look for `TITLE=0004a`, `TITLE=0004b` and `TITLE=0004c` in `outputs/example.mgf`.

```bash
mkdir -p outputs
uv run biohack-extract submission_files/example_submission_files/example_spectra/0004.png --output outputs/example.mgf
```

**Rebuild all results.** Place the organiser-provided `data/` directory in the repository root with the following inputs. The pipeline runs locally after the dependencies and data are in place.

| Stage | Inputs under `data/` | Command | Output under `submission_files/` |
| --- | --- | --- | --- |
| Extract peaks | `spectra_images/` | `uv run biohack-extract` | `spectra.mgf` |
| Identify structures | `ms_database/library.mgf`, `candidates/candidates.csv` | `uv run biohack-identify` | `structures.csv` |
| Rank binders | `proteins/target_1.pdb` through `target_5.pdb`, `proteins/pockets.csv` | `uv run biohack-bind run` | `targets.csv`, `poses/target_<n>.sdf` |

Run the three stages in order, or use the Bash script below. It syncs dependencies, runs the unit tests, rebuilds the files in `submission_files/`, and checks their format. Stage logs go to `outputs/`. Restart the web server to load regenerated results.

```bash
./run_submission.sh
```

In a shell without Bash, run `uv run python -m biohack all` for the three pipeline stages, followed by `uv run biohack-check`.

Spectrum IDs connect the stages. For example, `0578.png` gives ID `0578` for a single plot or `0578a`, `0578b`, … for panels read from top to bottom. These IDs retain their leading zeros in the MGF titles and both CSV files. [Submission formats and worked examples](submission_files/README.md)

## Methods and validation

- **Extraction.** The reader splits stacked panels, calibrates the mass axis from tick labels, measures stick heights, and uses OCR for printed masses and metadata. On 400 synthetic figures with known peaks, it recovered 83.6% of distinct peaks. [Validation report](docs/validation.md) · [Accuracy on library-matched spectra](docs/extraction_accuracy.md)
- **Identification.** The pipeline compares extracted peaks with the reference library. For weak matches it predicts fragments from candidate structures and scores how well they explain the observed peaks. Run `uv run biohack-identify --evaluate` for the held-out evaluation.
- **Docking.** The engine scores poses in the supplied pockets and combines affinity with selectivity across targets. In two cofactor tests, rigid redocking from the crystal conformer reached 0.15 and 0.16 Å RMSD. Rebuilding the conformers gave 13.3 and 6.9 Å. [Docking method and evaluation](docs/docking_design.md)

Run `uv run pytest` for the unit tests or `uv run biohack-check` to validate the submission files. The plan for a molecule with no library spectrum or database entry is in the [structure elucidation proposal](submission_files/proposal.md).

## Data and attribution

Keep the challenge inputs, cached library data and derived working files in the ignored `data/`, `cache/` and `outputs/` directories. Use the invented figures in the worked example for public demos and recordings. [Dataset credits and redistribution terms](LICENCE.md) · [Example figures](submission_files/example_submission_files/example_spectra/)
