# Continuum Memory System (CMS) — `Gemini-OS`

Gestionnaire de mémoire hiérarchique multi-échelles inspiré des travaux **Nested Learning** et de l'architecture **Hope** (Google Research), conçu pour l'environnement local `ia-local@gemini-os` (`BN-01`, port `3222`).

---

## 1. Principe et architecture multi-fréquences

Le CMS remplace une mémoire plate ou volatile par trois niveaux de fréquence d'actualisation distincts afin de concilier réactivité au contexte immédiat et stabilité à long terme :

| Niveau | Cadence & Rôle | Décroissance base ($d_{\text{base}}$) | Règle de promotion / éviction | Fichiers Store |
| :--- | :--- | :---: | :--- | :--- |
| **`L1_SESSION`** | **Haute fréquence** : contexte immédiat, commandes actives et traces de session. | `0.35` | Éviction si `score < 0.25` (hors `pinned`) ; promotion vers `L2` si `hits >= 3`. | `l1-session.json` / `.csv` |
| **`L2_PROJECT`** | **Moyenne fréquence** : jalons techniques, versions et règles par projet. | `0.08` | Promotion vers `L3` si `hits >= 8` et `confidence >= 0.90`. | `l2-projects.json` / `.csv` |
| **`L3_PROFILE`** | **Basse fréquence** : invariants durables, normes (`DSFR`/`RGAA`) et préférences. | `0.01` | Rétention longue durée ou infinie si `pinned: true`. | `l3-profile.json` / `.csv` |

---

## 2. Modèle mathématique de rétention adaptative

Chaque entrée mémorisée possède une décroissance effective ($d_{\text{eff}}$) modulée à la baisse par sa fréquence d'accès (`hits`) et à la hausse par son indice de surprise (`surprise` $\in [0, 1]$) :

$$d_{\text{eff}} = \operatorname{clip}\!\Big(d_{\text{base}} \cdot e^{-\alpha_h \ln(1 + \text{hits})} + \alpha_s \cdot \text{surprise},\; d_{\min},\; d_{\max}\Big)$$

Le **score de rétention** utilisé lors de la consolidation s'écrit :

$$\text{score} = \begin{cases} \infty & \text{si } \text{pinned} = \text{true} \\ \text{confidence} \times \big(1 + \ln(1 + \text{hits})\big) \times \big(1 + 0{,}5 \times \text{surprise}\big) \times \big(1 - d_{\text{eff}}\big) & \text{sinon} \end{cases}$$

---

## 3. Arborescence du module (`memory-cms/`)

```text
memory-cms/
├── cms-router.mjs          # Lecture multi-niveaux & écriture rapide L1
├── cms-consolidator.mjs    # Calcul de rétention, promotion L1 -> L2 -> L3 & éviction
├── cms-cli.mjs             # Interface de commande /cms
├── cms-loop.mjs            # Boucle fermée Logs -> Audit -> CMS -> Évaluation
├── logs-bridge.mjs         # Ingestion soup.md et références externes (/logs)
├── gemini-os-cms-tui.mjs   # Rendu TUI monospace calibré 76c (desktop) / 48c (mobile)
├── schemas/
│   └── memory-entry.schema.json
└── store/
    ├── l1-session.json     # Mémoire rapide de session
    ├── l1-session.csv
    ├── l2-projects.json    # Mémoire intermédiaire de projet
    ├── l2-projects.csv
    ├── l3-profile.json     # Mémoire lente de profil
    ├── l3-profile.csv
    └── cms-memory.csv      # Registre tabulaire unifié (L1 + L2 + L3)
```

---

## 4. Schéma des données

Chaque entrée (JSON et CSV) partage la structure normalisée suivante :

```csv
id,tier,project,key,value,confidence,decay_rate,hits,pinned,updated_at
```

```json
{
  "id": "l1-001",
  "tier": "L1_SESSION",
  "project": "Gemini-OS",
  "key": "current_focus",
  "value": "Architecture mémoire CMS Node.js + JSON",
  "confidence": 0.9,
  "decay_rate": 0.35,
  "surprise": 0.1,
  "hits": 2,
  "pinned": false,
  "updated_at": "2026-12-01T19:33:00+01:00"
}
```

---

## 5. Commandes TUI (`Gemini-OS`)

### `/cms` (alias `/memory_cms`)
* `/cms` ou `/cms status` : affiche le tableau de bord TUI des niveaux `L1`, `L2` et `L3` (`76` colonnes par défaut, `48` colonnes avec `--mobile`).
* `/cms pin <id_ou_clé>` : épingle une entrée (`pinned: true`, rétention infinie).
* `/cms unpin <id_ou_clé>` : réactive la décroissance adaptative normale.
* `/cms purge` : vide les entrées non épinglées de `L1_SESSION`.
* `/cms consolidate` : exécute la promotion hiérarchique `L1 -> L2 -> L3` et évince les signaux à faible rétention.
* `/cms --json` : retourne l'état complet des trois niveaux au format JSON RFC 8259.

### `/logs` (liaison `runLearningCycle`)
* `/logs --soup <fichier> --ref <source> --cycle` : ingère les journaux de session (`soup.md`) et les références externes, exécute l'audit de conformité, met à jour `L1`/`L2`/`L3` et évalue la non-régression.