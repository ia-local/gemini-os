#!/usr/bin/env python3
"""
Noyau executable Python pour la competence Gemini-OS // CVNU-OS.
Lit le registre cmd.csv, formate les sorties TUI sur 76 colonnes et
calcule les allocations RUP / CVNU de maniere deterministe.
"""

import csv
import sys
import textwrap
from pathlib import Path

TUI_WIDTH = 76
INNER_WIDTH = TUI_WIDTH - 4
CSV_PATH = Path(__file__).parent / "cmd.csv"


def load_registry(csv_path: Path = CSV_PATH) -> dict:
    registry = {}
    if not csv_path.exists():
        return registry
    with csv_path.open("r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        for row in reader:
            cmd_name = row["command"].strip().lower()
            registry[cmd_name] = row
            for alias in row.get("aliases", "").split("|"):
                alias_clean = alias.strip().lower()
                if alias_clean:
                    registry[alias_clean] = row
    return registry


def tui_box(title: str, sections: list[list[str]]) -> str:
    top = "╔" + "═" * (TUI_WIDTH - 2) + "╗"
    sep = "╠" + "═" * (TUI_WIDTH - 2) + "╣"
    bot = "╚" + "═" * (TUI_WIDTH - 2) + "╝"

    def fmt_line(text: str) -> str:
        clean = text[:INNER_WIDTH]
        return f"║ {clean:<{INNER_WIDTH}} ║"

    lines = [top, fmt_line(title), sep]
    for idx, section in enumerate(sections):
        for raw_line in section:
            wrapped = textwrap.wrap(raw_line, width=INNER_WIDTH) or [""]
            for w_line in wrapped:
                lines.append(fmt_line(w_line))
        if idx < len(sections) - 1:
            lines.append(sep)
    lines.append(bot)
    lines.append("ia-local@gemini-os:~$")
    return "\n".join(lines)


def compute_rup(level: int, vat_collected: float = 0.0) -> dict:
    lvl = max(0, min(10, int(level)))
    base_rup = 700.0 + (lvl * 680.0)
    circular_bonus = round(vat_collected * 0.20, 2)
    net_total = round(base_rup + circular_bonus, 2)
    return {
        "level": lvl,
        "base_rup": base_rup,
        "vat_collected": round(vat_collected, 2),
        "circular_bonus": circular_bonus,
        "net_total": net_total,
    }


def render_man_page(cmd_name: str) -> str:
    registry = load_registry()
    entry = registry.get(cmd_name.lower())
    if not entry:
        return tui_box(
            "ERREUR KERNEL [404]",
            [[f"Commande introuvable dans cmd.csv : {cmd_name}"]],
        )

    sections = [
        [
            f"Commande  : {entry['command']} (Alias : {entry['aliases'] or 'aucun'})",
            f"Categorie : {entry['category']} | Langue : {entry['language'].upper()}",
            f"Flags     : {entry['flags'].replace('|', ' ') or 'aucun'}",
            f"Sortie    : {entry['output_format']}",
        ],
        [
            f"Role      : {entry['role']}",
            f"Contexte  : {entry['context']}",
        ],
        [
            "Protocole :",
            *[t.strip() for t in entry["tasks"].split("|") if t.strip()],
        ],
    ]
    return tui_box(f"MAN PAGE — {entry['command'].upper()}", sections)


if __name__ == "__main__":
    arg = sys.argv[1] if len(sys.argv) > 1 else "/help"
    print(render_man_page(arg))
