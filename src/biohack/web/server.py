"""Serve the submission and its local, read-only research workspace."""

from __future__ import annotations

import argparse
import csv
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import mimetypes
from pathlib import Path
import re
from threading import Lock
from urllib.parse import urlsplit
import zipfile

from rdkit import Chem
from rdkit.Chem import Descriptors, rdMolDescriptors
from rdkit.Chem.Draw import rdMolDraw2D

from biohack.validate.mgf import read_mgf


ASSETS = Path(__file__).with_name("assets")


def csv_rows(path):
    if not path.is_file():
        return []
    with path.open(encoding="utf-8-sig", newline="") as handle:
        return list(csv.DictReader(handle))


class Workspace:
    def __init__(self, directory: Path, images: Path | None = None):
        self.directory = directory
        examples = directory if directory.name == "example_submission_files" else directory / "example_submission_files"
        self.demo_image = examples / "example_spectra/0004.png"
        self.spectra = {s.title: s for s in read_mgf(directory / "spectra.mgf")}
        self.structures = {r["spectrum_id"]: r for r in csv_rows(directory / "structures.csv")}
        if images is None:
            examples = directory / "example_spectra"
            images = examples if examples.is_dir() else directory.parent / "data/spectra_images"
        self.images = {
            p.stem: p for p in sorted(images.iterdir())
            if p.is_file() and p.suffix.lower() in {".png", ".jpg", ".jpeg"}
        } if images.is_dir() else {}
        self.extract_lock = Lock()
        self.targets = {}
        for row in csv_rows(directory / "targets.csv"):
            target = int(row["target_id"])
            self.targets.setdefault(target, []).append({
                "spectrum": row["spectrum_id"], "rank": int(row["rank"])
            })
        self.files = {p: directory / p for p in ("spectra.mgf", "structures.csv", "targets.csv")
                      if (directory / p).is_file()}
        for target in self.targets:
            name = f"poses/target_{target}.sdf"
            if (directory / name).is_file():
                self.files[name] = directory / name
        self.index = self.make_index()

    def make_index(self):
        spectra = []
        for sid, spectrum in self.spectra.items():
            structure = self.structures.get(sid, {})
            key = structure.get("inchikey14", "")
            spectra.append({
                "id": sid, "peaks": len(spectrum.peaks), "key": key,
                "assigned": bool(key or structure.get("smiles")),
                "precursor": spectrum.metadata.get("PEPMASS", ""),
            })
        targets = [{
            "id": number, "matches": sorted(matches, key=lambda m: m["rank"]),
            "pose": f"poses/target_{number}.sdf" in self.files,
        } for number, matches in sorted(self.targets.items())]
        return {"spectra": spectra, "targets": targets, "demoImage": self.demo_image.is_file()}

    @lru_cache(maxsize=128)
    def detail(self, sid):
        spectrum = self.spectra[sid]
        structure = self.structures.get(sid, {})
        smiles = structure.get("smiles", "")
        molecule = Chem.MolFromSmiles(smiles) if smiles else None
        return {
            "id": sid, "metadata": spectrum.metadata, "peaks": spectrum.peaks,
            "smiles": smiles, "key": structure.get("inchikey14", ""),
            "formula": rdMolDescriptors.CalcMolFormula(molecule) if molecule else None,
            "mass": round(Descriptors.ExactMolWt(molecule), 4) if molecule else None,
            "image": self.source_image(sid).name if self.source_image(sid) else None,
        }

    def source_image(self, sid):
        if sid not in self.spectra:
            raise KeyError(sid)
        stem = re.sub(r"(?<=\d)[a-z]$", "", sid)
        return self.images.get(sid) or self.images.get(stem)

    def extract(self, image, *, preview=False):
        from biohack.extract.mgf import format_spectrum
        from biohack.extract.pipeline import extract_image
        from biohack.extract.text import require_tesseract

        try:
            require_tesseract()
        except SystemExit as error:
            raise RuntimeError(str(error)) from error
        spectra = extract_image(image)
        if preview:
            return {"panels": [{"id": s.spectrum_id, "peaks": s.peaks} for s in spectra]}
        return {
            "panels": [{"id": s.spectrum_id, "count": len(s.peaks)} for s in spectra],
            "mgf": "\n\n".join(format_spectrum(s) for s in spectra) + "\n",
        }

    @lru_cache(maxsize=128)
    def diagram(self, sid):
        smiles = self.structures.get(sid, {}).get("smiles", "")
        mol = Chem.MolFromSmiles(smiles) if smiles else None
        if mol is None:
            raise KeyError(sid)
        drawer = rdMolDraw2D.MolDraw2DCairo(720, 330)
        drawer.drawOptions().clearBackground = False
        drawer.drawOptions().padding = 0.10
        rdMolDraw2D.PrepareAndDrawMolecule(drawer, mol)
        drawer.FinishDrawing()
        return drawer.GetDrawingText()

    @lru_cache(maxsize=16)
    def pose(self, target):
        path = self.files[f"poses/target_{int(target)}.sdf"]
        mol = Chem.MolFromMolFile(str(path), sanitize=False, removeHs=False)
        if mol is None or not mol.GetNumConformers():
            raise ValueError("Could not read the saved pose")
        positions = mol.GetConformer().GetPositions().tolist()
        return {
            "atoms": [[a.GetSymbol(), *pos] for a, pos in zip(mol.GetAtoms(), positions)],
            "bonds": [[b.GetBeginAtomIdx(), b.GetEndAtomIdx()] for b in mol.GetBonds()],
        }

    def archive(self):
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w", compression=zipfile.ZIP_DEFLATED) as archive:
            for name, path in self.files.items():
                archive.write(path, f"submission_files/{name}")
        return buffer.getvalue()


def handler_for(workspace):
    assets = {"/" + p.name: p for p in ASSETS.iterdir() if p.is_file()}
    assets["/"] = assets["/index.html"]

    class Handler(BaseHTTPRequestHandler):
        def send_content(self, body, mime, filename=None, status=200):
            self.send_response(status)
            self.send_header("Content-Type", mime)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-cache")
            self.send_header("X-Content-Type-Options", "nosniff")
            if filename:
                self.send_header("Content-Disposition", f'attachment; filename="{filename}"')
            self.end_headers()
            self.wfile.write(body)

        def json(self, obj, status=200):
            self.send_content(json.dumps(obj, separators=(",", ":")).encode(), "application/json", status=status)

        def do_POST(self):
            path = urlsplit(self.path).path
            demo = path == "/api/demo/extract"
            if not demo and not path.startswith("/api/extract/"):
                return self.send_error(404)
            if self.headers.get("X-NovaGuys") != "extract":
                return self.send_error(403)
            try:
                image = workspace.demo_image if demo else workspace.source_image(path.removeprefix("/api/extract/"))
            except KeyError:
                image = None
            if image is None or not image.is_file():
                return self.json({"error": "The source image is unavailable."}, 404)
            if not workspace.extract_lock.acquire(blocking=False):
                return self.json({"error": "Another extraction is running. Try again when it finishes."}, 429)
            try:
                result = workspace.extract(image, preview=demo)
            except Exception as error:
                self.log_error("Extraction failed: %s", error)
                return self.json({"error": str(error) or "Could not extract this image."}, 422)
            finally:
                workspace.extract_lock.release()
            self.json(result)

        def do_GET(self):
            path = urlsplit(self.path).path
            try:
                if path in assets:
                    asset = assets[path]
                    mime = mimetypes.guess_type(asset.name)[0] or "application/octet-stream"
                    self.send_content(asset.read_bytes(), mime)
                elif path == "/api/workspace":
                    self.json(workspace.index)
                elif path == "/api/demo/figure":
                    self.send_content(workspace.demo_image.read_bytes(), "image/png")
                elif path.startswith("/api/spectra/"):
                    self.json(workspace.detail(path.removeprefix("/api/spectra/")))
                elif path.startswith("/api/diagrams/"):
                    self.send_content(workspace.diagram(path.removeprefix("/api/diagrams/")), "image/png")
                elif path.startswith("/api/poses/"):
                    self.json(workspace.pose(path.removeprefix("/api/poses/")))
                elif path.startswith("/api/images/"):
                    image = workspace.source_image(path.removeprefix("/api/images/"))
                    if not image:
                        raise KeyError(path)
                    self.send_content(image.read_bytes(), mimetypes.guess_type(image.name)[0])
                elif path == "/download/results.zip":
                    self.send_content(workspace.archive(), "application/zip", "novaguys-results.zip")
                elif path.startswith("/download/"):
                    file = workspace.files[path.removeprefix("/download/")]
                    self.send_content(file.read_bytes(), "application/octet-stream", file.name)
                else:
                    self.send_error(404)
            except (KeyError, FileNotFoundError):
                self.send_error(404)
            except ValueError as error:
                self.send_error(400, explain=str(error))
            except (BrokenPipeError, ConnectionResetError):
                pass

    return Handler


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--submission", type=Path, default=Path("submission_files"))
    parser.add_argument("--images", type=Path, help="directory containing the original spectrum images")
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    try:
        workspace = Workspace(args.submission, args.images)
        server = ThreadingHTTPServer(("127.0.0.1", args.port), handler_for(workspace))
    except (OSError, ValueError, KeyError) as error:
        parser.exit(1, f"Cannot open workspace: {error}\n")
    print(f"NovaGuys is running at http://127.0.0.1:{server.server_port}", flush=True)
    with server:
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
