# NovoGuys

Team **NovoGuys**' entry for the **Novogaia track, "Needles in a Haystack"**, at Imperial BioHack × Anthropic: discovering new antibiotics from nature.

## The challenge

A natural extract has bioactive compounds that bind five known proteins. Its mass spectra came back as a pile of ~1,500 images. Our job:

1. **Read the images**: extract the peaks (m/z, intensity) and any header details shown in each MS/MS spectrum figure.
2. **Identify the molecules**: match each spectrum to a structure, using the spectral reference library (`ms_database/`) or, where no library spectrum exists, the structure-only candidates (`candidates/`).
3. **Find the binders**: work out which molecule binds each of the 5 target proteins (up to 3 guesses per protein) and dock it into the binding pocket.

## How we're scored (round 1)

| Part | Weight |
|---|---|
| Peaks and header details read off the images | 35% |
| Molecules identified (right structure per spectrum) | 25% |
| Binders matched to proteins | 10% |
| Docked pose (RMSD to the true pose) | 5% |
| Approach, presentation, code quality, reproducibility (repo + video) | 25% |

The top three teams go through to a live 3-minute pitch with a demo.

## Repository layout

```
NovoGuys/
├── data/                  # NOT committed to git, see "Getting the data"
│   ├── spectra_images/    # ~1,500 pictures of MS/MS spectra
│   ├── ms_database/       # reference library 1: spectra + structures
│   ├── candidates/        # reference library 2: structures with no spectra
│   └── proteins/          # the 5 target proteins + binding pocket details
├── src/                   # our code
└── submission_files/      # our answers (match the example format exactly)
```

## Getting started

1. Install [uv](https://docs.astral.sh/uv/): `curl -LsSf https://astral.sh/uv/install.sh | sh`
2. Clone the repo:
   ```bash
   git clone https://github.com/cntrlaltdlt/NovoGuys.git
   cd NovoGuys
   ```
3. Install dependencies: `uv sync`
4. Get the data (next section).

## Getting the data

The data is **not** stored in this repo: the organisers asked that it not be uploaded to GitHub. Download the template (203 MB) from the [Google Drive link in the brief](https://drive.google.com/file/d/1mkWUo-6qizJMRn6Y8lBW-JnF_KLcmox7/view?usp=sharing) and copy its `data/` folder into the root of your clone.

## Rules to keep in mind

- **Never commit `data/`.** Keep it in `.gitignore`.
- **No internet lookups at run time.** No database queries, no web search, no handing an image to a general-purpose model or agent. Remote compute (e.g. Modal) is fine.
- **No shortcuts.** Don't look up the public library the spectra came from, or known binders for the proteins. The judges read our code and re-run the pipeline; answers it can't reproduce don't count.
- **Commit `uv.lock`** so the judges get the same environment.

## Submission: deadline 12:00, Sunday 29 November

- [ ] Whole repository zipped, including `uv.lock`: code, answers and all
- [ ] Answers in `submission_files/`, matching the example formats exactly
- [ ] 2-minute video: how we tackled images, molecules and binders, and what we'd do if no spectral or molecular database existed
- [ ] Pipeline runs end to end on a few spectra from a clean clone

## Team

| Name | Focus |
|---|---|
|  | Images → peaks extraction |
|  | Spectra → molecule identification |
|  | Binders and docking |
|  | Video and pitch |
