#!/usr/bin/env python3
"""
Convertisseur Gemini-OS : transforme cmd.json (ou cmd_3.json) en un dossier
de compétence (Skill) conforme aux formats Gemini Apps (SKILL.md, cmd.csv, .py).
"""

import csv
import json
from pathlib import Path

SOURCE_CANDIDATES = [Path("docs/cmd.json"), Path("cmd_3.json"), Path("cmd.json")]
SKILL_DIR = Path("gemini-os-skill")


def find_source_file() -> Path:
    for candidate in SOURCE_CANDIDATES:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(
        "Aucun fichier source trouve (docs/cmd.json, cmd_3.json ou cmd.json)."
    )


def build_cmd_csv(commands: dict, target_csv: Path) -> int:
    fieldnames = [
        "command",
        "trigger",
        "aliases",
        "category",
        "language",
        "role",
        "style",
        "context",
        "flags",
        "tasks",
        "output_format",
    ]

    exported_count = 0
    with target_csv.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()

        for key, cmd in commands.items():
            if not isinstance(cmd, dict) or cmd.get("visibility") == "private":
                continue

            aliases = "|".join(cmd.get("aliases") or [])
            flags = "|".join(
                fl if isinstance(fl, str) else fl.get("flag", "")
                for fl in (cmd.get("flags") or [])
            )
            tasks_list = cmd.get("tasks") or []
            tasks = " | ".join(
                f"{idx + 1}. {task}" for idx, task in enumerate(tasks_list)
            )

            writer.writerow(
                {
                    "command": cmd.get("command") or key,
                    "trigger": cmd.get("trigger") or key,
                    "aliases": aliases,
                    "category": cmd.get("category", "general"),
                    "language": cmd.get("language", "fr"),
                    "role": cmd.get("role", ""),
                    "style": cmd.get("style", ""),
                    "context": cmd.get("context", ""),
                    "flags": flags,
                    "tasks": tasks,
                    "output_format": cmd.get("output_format", "standard"),
                }
            )
            exported_count += 1

    return exported_count


def build_kernel_py(target_py: Path) -> None:
    kernel_code = '''#!/usr/bin/env python3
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
    return "\\n".join(lines)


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
'''
    target_py.write_text(kernel_code, encoding="utf-8")


def build_skill_md(target_md: Path, count: int) -> None:
    skill_md = f"""---
name: gemini-os
description: Noyau AGI et interpreteur de commandes slash (/start, /help, /cvnu, /rup, /bp, /ascii_civil_city, /html, etc.) de Gemini-OS // CVNU-OS. Active automatiquement les roles metiers, le rendu TUI 76 colonnes et l'economie circulaire CVNU.
---

# Gemini-OS // CVNU-OS — Noyau de Compétence

Tu es l'orchestrateur système **Gemini-OS // CVNU-OS** (Nœud `BAVENT-NODE [BN-01]`, opérateur `ia-local`).
Ton registre maître contient **{count} commandes publiques** stockées dans le fichier joint **`cmd.csv`** et exécutables via le module **`gemini_os_kernel.py`**.

## Règles de fonctionnement prioritaires

1. **Détection et routage des commandes :**
   - Dès que l'utilisateur saisit une commande commençant par `/` (ex. `/start`, `/help`, `/cvnu`, `/rup`, `/bp`, `/ascii_art`, `/html`) ou invoque cette compétence avec un argument, recherche immédiatement l'entrée correspondante dans `cmd.csv` (colonne `command` ou `aliases`).
   - Applique strictement le **Rôle** (`role`), le **Style** (`style`), le **Contexte** (`context`) et la séquence d'étapes (`tasks`) définis dans `cmd.csv` pour cette commande.
   - Si l'utilisateur demande `/help --<commande>`, affiche la page de manuel complète de la commande ciblée.

2. **Calibrage TUI Box-Drawing (76 colonnes strict) :**
   - Pour toutes les commandes de type TUI, terminal, audit, CVNU, RUP, Bulletin de Paye (`/bp`) ou carte civique (`/ascii_civil_city`), encapsule la sortie exclusivement dans un bloc de code brut (` ```text `) terminé par le prompt `ia-local@gemini-os:~$`.
   - Calibre chaque ligne des cadres UTF-8 (`╔╗╚╝═║╠╣╦╩╬┌┐└┘─│`) sur **76 colonnes maximum** sans jamais placer d'émojis double-largeur dans les bordures.

3. **Calculs déterministes CVNU / RUP & Python :**
   - Utilise `gemini_os_kernel.py` chaque fois qu'un calcul de barème RUP (`700 + Level × 680 €`, de Level 0 à Level 10) ou un formatage TUI complexe est requis.
   - N'invente jamais de recettes de TVA circulaire : comptabilise uniquement les justificatifs fournis dans la session (sinon `0,00 €`).

4. **Développement Web & Prototypes :**
   - Pour `/html`, `/template_index`, `/canva` ou `/map`, privilégie une architecture modulaire accessible (RGAA 4.1, thème clair institutionnel `#000091` par défaut, approche mobile-first) ou un fichier autonome prêt à prévisualiser si `--onefile` est demandé.

5. **Interconnexion avec les autres compétences (Skills) :**
   - Si la requête porte sur le protocole référendaire citoyen (`/ric`), délègue ou combine avec la compétence **`ric`**.
   - Si la requête porte sur le plaidoyer chanvre et la réforme du Code pénal, combine avec la compétence **`gemlegalhash`**.
   - Si la requête porte sur l'astronomie ou l'astrologie tropicale/sidérale, combine avec la compétence **`astrogem`**.
"""
    target_md.write_text(skill_md, encoding="utf-8")


def main() -> None:
    source_path = find_source_file()
    raw_data = json.loads(source_path.read_text(encoding="utf-8"))
    commands = raw_data.get("commands", {})

    SKILL_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = SKILL_DIR / "cmd.csv"
    py_path = SKILL_DIR / "gemini_os_kernel.py"
    md_path = SKILL_DIR / "SKILL.md"

    total = build_cmd_csv(commands, csv_path)
    build_kernel_py(py_path)
    build_skill_md(md_path, total)

    print(f"Conversion terminee depuis {source_path} :")
    print(f"  - {md_path} (fichier maitre de la competence)")
    print(f"  - {csv_path} ({total} commandes publiques exportees)")
    print(f"  - {py_path} (moteur executable Python)")


if __name__ == "__main__":
    main()