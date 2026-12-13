"""Compile a schematic's standalone TeX to PDF with a local LaTeX engine."""

from pathlib import Path
import shutil
import subprocess
import tempfile


def compile_pdf(tex_path: Path, engine: str | None) -> Path:
    """Compile in a temporary directory and publish the PDF on success."""
    if engine is None:
        engine = next((name for name in ("pdflatex", "tectonic") if shutil.which(name)), None)
        if engine is None:
            raise RuntimeError("Install pdflatex or Tectonic and put it on PATH.")
    executable = shutil.which(engine)
    if executable is None:
        raise RuntimeError(f"LaTeX engine {engine!r} was not found on PATH.")

    if engine == "tectonic":
        command = [executable, "-X", "compile", "--untrusted", "figure.tex"]
    else:
        command = [executable, "-no-shell-escape", "-halt-on-error",
                   "-interaction=nonstopmode", "-file-line-error", "figure.tex"]

    pdf_path = tex_path.with_suffix(".pdf")
    with tempfile.TemporaryDirectory(dir=tex_path.parent) as temporary_dir:
        build = Path(temporary_dir)
        shutil.copyfile(tex_path, build / "figure.tex")
        result = subprocess.run(command, cwd=build, stdout=subprocess.PIPE,
                                stderr=subprocess.STDOUT, text=True, errors="replace")
        built_pdf = build / "figure.pdf"
        if result.returncode or not built_pdf.is_file():
            raise RuntimeError(f"{engine} failed to build {pdf_path.name}.\n{result.stdout.rstrip()}")
        built_pdf.replace(pdf_path)
    return pdf_path
