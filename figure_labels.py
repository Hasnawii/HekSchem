"""Friendly label syntax and its canvas and TeX representations."""

import re

PLAIN = "plain"
SIMPLE = "simple"
LATEX = "latex"
STYLES = (SIMPLE, PLAIN, LATEX)

ESCAPES = {"\\": r"\textbackslash{}", "{": r"\{", "}": r"\}", "&": r"\&", "%": r"\%",
           "$": r"\$", "#": r"\#", "_": r"\_", "~": r"\textasciitilde{}",
           "^": r"\textasciicircum{}", "µ": r"\ensuremath{\mu}", "μ": r"\ensuremath{\mu}",
           "Ω": r"\ensuremath{\Omega}", "±": r"\ensuremath{\pm}", "°": r"\ensuremath{^\circ}"}
MATH_SYMBOLS = dict(zip(
    ("alpha", "beta", "gamma", "delta", "Delta", "epsilon", "theta", "lambda", "mu", "pi", "rho",
     "sigma", "tau", "phi", "omega", "Omega", "pm", "times", "cdot", "rightarrow"),
    "αβγδΔεθλμπρστφωΩ±×·→",
))
GREEK_TEX = {symbol: "\\" + command + "{}" for command, symbol in MATH_SYMBOLS.items()}
GREEK_TEX["µ"] = r"\mu{}"
MICRO_UNIT = r"(Hz|[ACFHSVWmgsΩ])(?![A-Za-z])"
COMPACT_MICRO = re.compile(r"\\mu" + MICRO_UNIT)
ASCII_MICRO = re.compile(r"(?<=\d)\s*(?:u|[µμ]|\\mu\s*)" + MICRO_UNIT)
SIMPLE_SCRIPT = re.compile(r"([_^])(?:\{([^{}]+)\}|([^\W_]+))")
LATEX_SCRIPT = re.compile(r"([_^])(?:\{([^{}]*)\}|([^{}]))")


def script_runs(text: str, pattern: re.Pattern) -> list[tuple[str, int]]:
    runs = []
    start = 0
    for match in pattern.finditer(text):
        if match.start() > start:
            runs.append((text[start:match.start()], 0))
        script = match[2] if match[2] is not None else match[3]
        if script:
            runs.append((script, 1 if match[1] == "_" else -1))
        start = match.end()
    if start < len(text):
        runs.append((text[start:], 0))
    return runs


def normalize_simple(text: str) -> str:
    text = ASCII_MICRO.sub(r" µ\1", text)
    return COMPACT_MICRO.sub(r"µ\1", text)


def normalize_latex(text: str) -> str:
    text = COMPACT_MICRO.sub(lambda m: micro_tex(m[1]), text)
    return text.replace("µ", r"\mu{}").replace("μ", r"\mu{}")


def preview_runs(text: str, style: str) -> list[tuple[str, int]]:
    if style == PLAIN:
        return [(text, 0)] if text else []
    if style == SIMPLE:
        text = re.sub(r"\s*=\s*", " = ", normalize_simple(text))
        return script_runs(text, SIMPLE_SCRIPT)
    text = normalize_latex(text)
    text = re.sub(r"\\([A-Za-z]+)", lambda m: MATH_SYMBOLS.get(m[1], m[0]), text)
    text = re.sub(r"\\(?:mathrm|text|mathit|mathbf)\{([^{}]*)\}", r"\1", text)
    text = re.sub(r"\\[,;: ]", " ", text)
    text = re.sub(r"\s*=\s*", " = ", text)
    return [(value.replace("{", "").replace("}", ""), shift)
            for value, shift in script_runs(text, LATEX_SCRIPT)]


def place_runs(runs, line_height, at, anchor):
    """Place measured text runs using the same anchors in the canvas and PNG."""
    rows = []
    for value, shift, typeface, span, height in runs:
        top = (line_height - height) / 2 + shift * line_height * 0.27
        rows.append((value, typeface, span, top, top + height))
    if not rows:
        return
    x, y = at
    width = sum(row[2] for row in rows)
    min_y = min(row[3] for row in rows)
    max_y = max(row[4] for row in rows)
    x -= 0 if anchor.endswith("w") else width if anchor.endswith("e") else width / 2
    y -= max_y if anchor.startswith("s") else min_y if anchor.startswith("n") else (min_y + max_y) / 2
    for value, typeface, span, top, _ in rows:
        yield (x, y + top), value, typeface
        x += span


def display_text(text: str, style: str) -> str:
    return "".join(("_" if shift == 1 else "^" if shift == -1 else "") + value
                   for value, shift in preview_runs(text, style))


def text_tex(text: str) -> str:
    return "".join(ESCAPES.get(c, c) for c in text)


def micro_tex(unit: str) -> str:
    if unit == "Ω":
        return r"\mu\Omega{}"
    return r"\mu\mathrm{" + unit + "}" if unit else r"\mu{}"


def simple_tex(text: str) -> str:
    def token_tex(token, upright):
        if token.isspace():
            return r"\," if " " in token else r"\ "
        if token[0] in "µμ":
            return micro_tex(token[1:])
        if token.isascii() and token.isalpha() and (upright or len(token) > 1):
            return r"\mathrm{" + token + "}"
        return "".join(GREEK_TEX.get(c, ESCAPES.get(c, c)) for c in token)

    parts = []
    scripts = set()
    text = re.sub(r"\s*=\s*", "=", normalize_simple(text))
    for value, shift in script_runs(text, SIMPLE_SCRIPT):
        tokens = re.findall(r"[µμ](?:[A-Za-z]+|Ω)?|[A-Za-z]+|\s+|.", value)
        content = "".join(token_tex(token, shift != 0) for token in tokens)
        if shift:
            if shift in scripts:
                parts.append("{}")
                scripts.clear()
            parts.append(("_" if shift == 1 else "^") + "{" + content + "}")
            scripts.add(shift)
        else:
            parts.append(content)
            scripts.clear()
    return "".join(parts)


def label_tex(text: str, style: str) -> str:
    if style == PLAIN:
        return text_tex(text)
    return r"\(" + (simple_tex(text) if style == SIMPLE else normalize_latex(text)) + r"\)"
