import argparse
import shutil
import subprocess
from pathlib import Path


def find_soffice() -> str | None:
    """Locates the LibreOffice soffice executable on PATH or standard Windows install paths."""
    found = shutil.which("soffice")
    if found:
        return found
    candidates = [
        Path(r"C:\Program Files\LibreOffice\program\soffice.exe"),
        Path(r"C:\Program Files (x86)\LibreOffice\program\soffice.exe"),
    ]
    for candidate in candidates:
        if candidate.exists():
            return str(candidate)
    return None


def convert_directory(source_dir: Path, output_dir: Path | None) -> int:
    """Batch-converts legacy .doc files inside source_dir to .docx using headless LibreOffice."""
    soffice = find_soffice()
    if not soffice:
        raise RuntimeError(
            "LibreOffice (soffice) was not found. Install LibreOffice: "
            "winget install --id TheDocumentFoundation.LibreOffice"
        )
    doc_files = [p for p in source_dir.rglob("*.doc") if p.suffix.lower() == ".doc"]
    if not doc_files:
        print(f"No legacy .doc files found under {source_dir}")
        return 0

    converted = 0
    for doc_path in doc_files:
        target_dir = output_dir if output_dir else doc_path.parent
        target_dir.mkdir(parents=True, exist_ok=True)
        expected = target_dir / f"{doc_path.stem}.docx"
        if expected.exists():
            print(f"Skipping existing: {expected}")
            continue
        cmd = [
            soffice,
            "--headless",
            "--convert-to",
            "docx",
            "--outdir",
            str(target_dir),
            str(doc_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True, check=False)
        if res.returncode != 0:
            print(f"Failed: {doc_path} -> {res.stderr.strip()}")
        else:
            converted += 1
            print(f"Converted: {doc_path.name} -> {expected.name}")
    return converted


def main() -> None:
    """CLI entry point for one-time legacy .doc to .docx corpus conversion."""
    parser = argparse.ArgumentParser(
        description="Convert legacy .doc legal files to .docx using LibreOffice headless."
    )
    parser.add_argument("source", type=Path, help="Folder containing legacy .doc files")
    parser.add_argument(
        "--outdir",
        type=Path,
        default=None,
        help="Optional output directory (defaults to alongside each source .doc)",
    )
    args = parser.parse_args()
    count = convert_directory(args.source, args.outdir)
    print(f"Done. Converted {count} file(s).")


if __name__ == "__main__":
    main()
