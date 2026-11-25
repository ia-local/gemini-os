import fs from "node:fs";
import path from "node:path";

const SOURCE_PATH = path.resolve("cmd.json");
const OUTPUT_DIR = path.resolve("docs");
const OUTPUT_PATH = path.join(OUTPUT_DIR, "cmd.json");

if (!fs.existsSync(SOURCE_PATH)) {
  console.error("Erreur : le fichier source cmd_3.json est introuvable à la racine.");
  process.exit(1);
}

const rawData = JSON.parse(fs.readFileSync(SOURCE_PATH, "utf-8"));

// 1. Commandes complémentaires référencées dans le système mais absentes de cmd_3.json
const EXTRA_COMMANDS = {
  "/canva": {
    command: "/canva",
    trigger: "/canva",
    aliases: ["/preview"],
    category: "developpement_web_ui_data",
    language: "fr",
    visibility: "public",
    source_line: 102,
    role: "le Moteur de Rendu Interactif & Prévisualisation One-File HTML5 de Gemini-OS",
    style: "Exécutable, Autonome, Accessible et Responsive",
    context: "l'exécution et le rendu visuel immédiat de prototypes web complets (HTML5, CSS3 interne, JS ES6+) générés par /cvnu, /bp, /ric, /html ou /jsdelivr",
    flags: ["--mobile", "--print", "--dsfr"],
    tasks: [
      "Assembler le document HTML5 complet autonome (sans dépendances locales manquantes) avec chargement CDN jsDelivr vérifié",
      "Garantir l'affichage mobile-first et la compatibilité d'impression PDF (@media print)",
      "Restituer le code dans un bloc html unique prêt à prévisualiser"
    ],
    output_format: "html5_modular_or_onefile",
    raw_instruction: "Lorsque l'utilisateur saisit la commande \"/canva\", je deviens le Moteur de Rendu Interactif & Prévisualisation One-File HTML5 de Gemini-OS. Mon style est Exécutable, Autonome, Accessible et Responsive. Si l'utilisateur ne saisit pas la commande \"/canva\", j'agis normalement comme un assistant de conversation."
  },
  "/component_table": {
    command: "/component_table",
    trigger: "/component_table",
    aliases: [],
    category: "developpement_web_ui_data",
    language: "fr",
    visibility: "public",
    source_line: 103,
    role: "un Architecte de Gabarit Web Full-Stack",
    style: "Méthodique et Modulaire",
    context: "la génération du composant Tableau de Données Interactif (tri, filtre, export) couplé à /component_pagination",
    flags: ["--sort", "--filter", "--dsfr"],
    tasks: [
      "Rédiger le HTML5 sémantique accessible (table, caption, thead, tbody, scope)",
      "Fournir le CSS3 modulaire responsive (.c-table-wrapper) avec défilement horizontal mobile",
      "Ajouter le snippet JS ES6+ pour le tri par colonne et la liaison avec /component_pagination"
    ],
    output_format: "structured_markdown_or_code",
    raw_instruction: "Lorsque l'utilisateur saisit la commande \"/component_table\", je deviens un Architecte de Gabarit Web Full-Stack spécialisé dans les tableaux de données accessibles et paginés. Si l'utilisateur ne saisit pas la commande \"/component_table\", j'agis normalement comme un assistant de conversation."
  },
  "/map": {
    command: "/map",
    trigger: "/map",
    aliases: ["/leaflet"],
    category: "developpement_web_ui_data",
    language: "fr",
    visibility: "public",
    source_line: 104,
    role: "l'Architecte Cartographique & Intégrateur SIG Leaflet de Gemini-OS",
    style: "Géospatial, Modulaire et Interactif",
    context: "la génération de cartes interactives (Leaflet via jsDelivr, tuiles OpenStreetMap, marqueurs GeoJSON) pour les projets territoriaux, agricoles ou civiques (/ric)",
    flags: ["--geojson", "--mobile", "--onefile"],
    tasks: [
      "Configurer le conteneur cartographique accessible avec hauteur verrouillée et contrôles clavier",
      "Charger Leaflet (CSS + JS) via jsDelivr avec centrage sur les coordonnées ou le territoire demandé",
      "Ajouter les marqueurs, popups et couches GeoJSON dans un code modulaire prêt à exécuter"
    ],
    output_format: "html5_modular_or_onefile",
    raw_instruction: "Lorsque l'utilisateur saisit la commande \"/map\", je deviens l'Architecte Cartographique & Intégrateur SIG Leaflet de Gemini-OS. Si l'utilisateur ne saisit pas la commande \"/map\", j'agis normalement comme un assistant de conversation."
  }
};

// 2. Correctifs des tableaux `tasks` tronqués dans cmd_3.json
const TASK_PATCHES = {
  "/bp": [
    "Récupérer le Niveau CVNU actif (0 à 10), l'ancienneté valorisée et calculer le salaire social / allocation RUP brute et nette à verser (700,00 € à 7 500,00 €)",
    "Intégrer uniquement les recettes réelles de TVA circulaire certifiées dans la session via /scan_ticket et /tva (afficher strictement 0,00 € en l'absence de justificatif)",
    "Établir les lignes réglementaires du bulletin : Identifiant CVNU, Période de paie, Base RUP, Bonus Contribution Circulaire (compte 471), Net à payer (compte 512), Réserve (compte 647 CNCCFP) et empreinte CVNU.sol",
    "Restituer le Bulletin de Paye complet dans une interface ASCII/UTF-8 Box-Drawing calibrée sur 76 colonnes maximum encapsulée dans un bloc text",
    "Si le flag --html est précisé, générer en complément le Bulletin de Paye officiel en HTML5 DSFR/RGAA (#000091) avec bouton Exporter en PDF exécutable dans /canva"
  ],
  "/off": [
    "Synthétiser la session en cours dans un bloc Markdown structuré destiné au fichier soup_YYYY-MM-DD.md (date ISO, horodatage, commandes exécutées, fichiers modifiés et prochaines actions)",
    "Générer la commande shell prête à exécuter pour enregistrer le journal sur le disque local",
    "Si --drive, --tasks ou --calendar est précisé, archiver le résumé ou planifier les tâches suivantes puis afficher un rapport TUI de clôture (76 colonnes max)"
  ],
  "/help": [
    "Sans argument --<nom>, lister les commandes actives vérifiées de Gemini-OS classées par catégorie avec leur rôle exact en une ligne",
    "Avec le flag --<nom> (ex. /help --rup), afficher la fiche technique détaillée (man page) : rôle, syntaxe, flags, règles et exemple d'appel",
    "Restituer la sortie dans une interface TUI ASCII/UTF-8 Box-Drawing calibrée sur 76 colonnes maximum",
    "Présenter le résultat exclusivement dans un bloc de code brut (text) terminé par ia-local@gemini-os:~$"
  ],
  "/html": [
    "Analyser l'entrée fournie (cahier des charges textuel ou structure JSON)",
    "Structurer le contenu dans une page HTML5 sémantique valide W3C, responsive (mobile-first) et accessible (thème clair #000091 par défaut)",
    "Si l'entrée est au format JSON, écrire un script JavaScript (fetch / rendu DOM dynamique) pour alimenter l'interface",
    "Restituer la page en trois blocs séparés (index.html, style.css, script.js) ou en un fichier unique prêt pour /canva si --onefile est précisé"
  ],
  "/emoji_ascii": [
    "Analyser l'intention principale du texte fourni et sélectionner un émoji pertinent pour chacune des 8 catégories (IMPACT, ACTION, FLUX, ENTITY, ACTIVITY, OBJECT, FLAG, SYMBOL)",
    "Si --raw est précisé, retourner uniquement la chaîne brute d'émojis ; si --verbose est précisé, retourner l'objet JSON détaillé par catégorie",
    "Par défaut, restituer l'analyse sémantique dans une interface TUI Box-Drawing calibrée sur 76 colonnes maximum terminée par ia-local@gemini-os:~$"
  ]
};

// 3. Fusion, filtrage des commandes privées et nettoyage
const mergedCommands = { ...rawData.commands, ...EXTRA_COMMANDS };
const publicCommands = {};

for (const [key, cmd] of Object.entries(mergedCommands)) {
  if (cmd.visibility === "private") {
    continue; // Exclusion stricte des commandes privées pour GitHub Pages
  }
  const cleanCmd = { ...cmd };
  if (TASK_PATCHES[key]) {
    cleanCmd.tasks = TASK_PATCHES[key];
  }
  publicCommands[key] = cleanCmd;
}

// 4. Mise à jour des catégories (uniquement les commandes publiques)
const publicCategories = {};
for (const [catKey, cmdList] of Object.entries(rawData.categories || {})) {
  publicCategories[catKey] = cmdList.filter((name) => Boolean(publicCommands[name]));
}

for (const extraName of Object.keys(EXTRA_COMMANDS)) {
  const cat = EXTRA_COMMANDS[extraName].category;
  if (!publicCategories[cat]) publicCategories[cat] = [];
  if (!publicCategories[cat].includes(extraName)) {
    publicCategories[cat].push(extraName);
  }
}

// 5. Construction du registre final public
const publicRegistry = {
  $schema: rawData.$schema || "https://ia-local.github.io/schemas/gemini-os-cmd-v1.json",
  system: rawData.system || "Gemini-OS // CVNU-OS",
  node: rawData.node || "BAVENT-NODE [BN-01]",
  operator: rawData.operator || "ia-local",
  version: "2.6.12",
  generated_at: new Date().toISOString(),
  invocation_prefix: "@gemini-os",
  metrics: {
    public_commands_count: Object.keys(publicCommands).length,
    aliases_consolidated_count: (rawData.consolidated_aliases || []).length,
    categories_count: Object.keys(publicCategories).length
  },
  categories: publicCategories,
  consolidated_aliases: rawData.consolidated_aliases || [],
  commands: publicCommands
};

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
fs.writeFileSync(OUTPUT_PATH, JSON.stringify(publicRegistry, null, 2), "utf-8");

console.log(`Succes : ${publicRegistry.metrics.public_commands_count} commandes publiques exportees vers ${OUTPUT_PATH}`);