document.addEventListener("DOMContentLoaded", () => {
  const outputEl = document.getElementById("terminal-output");
  const formEl = document.getElementById("terminal-form");
  const inputEl = document.getElementById("terminal-input");
  const hintEl = document.getElementById("autocomplete-hint");
  const versionEl = document.getElementById("sys-version");
  const nodeEl = document.getElementById("sys-node");
  const clearBtn = document.getElementById("clear-term-btn");
  const copyBtn = document.getElementById("copy-last-prompt-btn");
  const quickChipsEl = document.getElementById("quick-chips");

  const TUI_WIDTH = 76;
  const INNER_WIDTH = TUI_WIDTH - 4; // 72 caractères utiles entre "║ " et " ║"

  let registry = null;
  let commandsMap = {};
  let aliasMap = {};
  let commandHistory = [];
  let historyIndex = -1;
  let lastFormattedPrompt = "@gemini-os /start";

  // Utilitaires TUI Box-Drawing calibrés 76 colonnes
  function padRight(str, len) {
    const clean = String(str);
    if (clean.length >= len) return clean.slice(0, len);
    return clean + " ".repeat(len - clean.length);
  }

  function wrapLines(text, maxLen = INNER_WIDTH) {
    const words = String(text || "").split(/\s+/);
    const lines = [];
    let current = "";
    for (const word of words) {
      if (!word) continue;
      if ((current + (current ? " " : "") + word).length <= maxLen) {
        current += (current ? " " : "") + word;
      } else {
        if (current) lines.push(current);
        current = word.length > maxLen ? word.slice(0, maxLen) : word;
      }
    }
    if (current) lines.push(current);
    return lines.length ? lines : [""];
  }

  function tuiTop() {
    return "╔" + "═".repeat(TUI_WIDTH - 2) + "╗";
  }

  function tuiSep() {
    return "╠" + "═".repeat(TUI_WIDTH - 2) + "╣";
  }

  function tuiBottom() {
    return "╚" + "═".repeat(TUI_WIDTH - 2) + "╝";
  }

  function tuiLine(text = "") {
    return "║ " + padRight(text, INNER_WIDTH) + " ║";
  }

  function tuiBlock(text) {
    return wrapLines(text, INNER_WIDTH).map((l) => tuiLine(l)).join("\n");
  }

  function appendOutput(cmdEcho, bodyText, variant = "term-tui") {
    const block = document.createElement("div");
    block.className = "term-entry";

    if (cmdEcho) {
      const echoDiv = document.createElement("div");
      echoDiv.className = "term-cmd-echo";
      echoDiv.textContent = `ia-local@gemini-os:~$ ${cmdEcho}`;
      block.appendChild(echoDiv);
    }

    const bodyDiv = document.createElement("div");
    bodyDiv.className = variant;
    bodyDiv.textContent = bodyText;
    block.appendChild(bodyDiv);

    outputEl.appendChild(block);
    outputEl.scrollTop = outputEl.scrollHeight;
  }

  async function bootSystem() {
    try {
      const res = await fetch("cmd.json", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      registry = await res.json();

      if (registry.version) versionEl.textContent = `v${registry.version}`;
      if (registry.node) nodeEl.textContent = registry.node;

      const rawCommands = Array.isArray(registry.commands)
        ? registry.commands
        : Object.values(registry.commands || {});

      rawCommands.forEach((cmd) => {
        if (!cmd || cmd.visibility === "private") return;
        const primary = (cmd.command || cmd.name).toLowerCase();
        commandsMap[primary] = cmd;
        if (Array.isArray(cmd.aliases)) {
          cmd.aliases.forEach((alias) => {
            aliasMap[alias.toLowerCase()] = primary;
          });
        }
      });

      renderBootBanner();
    } catch (err) {
      appendOutput(
        null,
        `[ERREUR NOYAU] Impossible de charger docs/cmd.json : ${err.message}`,
        "term-err"
      );
    }
  }

  function renderBootBanner() {
    const count = Object.keys(commandsMap).length;
    const catCount = Object.keys(registry.categories || {}).length;
    const banner = [
      tuiTop(),
      tuiLine(`GEMINI-OS // CVNU-OS — TERMINAL SIMULATEUR (${registry.version || "v2.6.12"})`),
      tuiLine(`NOEUD : ${registry.node || "BAVENT-NODE [BN-01]"} | OPERATEUR : ${registry.operator || "ia-local"}`),
      tuiSep(),
      tuiLine(`ETAT NOYAU   : [ONLINE] ${count} commandes publiques / ${catCount} domaines`),
      tuiLine(`INVOCATION   : @gemini-os /commande [--flag] (ou /commande directement)`),
      tuiLine(`NAVIGATION   : /start | /help | /help --<cmd> | /list | clear`),
      tuiBottom(),
      "ia-local@gemini-os:~$"
    ].join("\n");

    appendOutput(null, banner, "term-tui");
  }

  function resolveCommand(token) {
    const clean = token.toLowerCase();
    if (commandsMap[clean]) return commandsMap[clean];
    if (aliasMap[clean]) return commandsMap[aliasMap[clean]];
    return null;
  }

  function handleBuiltinStart() {
    const count = Object.keys(commandsMap).length;
    return [
      tuiTop(),
      tuiLine("INITIALISATION SESSION GEMINI-OS // CVNU-OS"),
      tuiSep(),
      tuiLine(`Systeme       : ${registry.system || "Gemini-OS // CVNU-OS"}`),
      tuiLine(`Version       : ${registry.version || "2.6.12"}`),
      tuiLine(`Registre      : docs/cmd.json (${count} commandes actives)`),
      tuiLine(`Mode TUI      : Box-Drawing UTF-8 strict (76 colonnes)`),
      tuiSep(),
      tuiLine("Entrez /help pour afficher le catalogue par domaine."),
      tuiBottom(),
      "ia-local@gemini-os:~$"
    ].join("\n");
  }

  function handleBuiltinHelp(flags) {
    const targetFlag = flags.find((f) => f.startsWith("--"));
    if (targetFlag) {
      const targetCmdName = "/" + targetFlag.slice(2).toLowerCase();
      const targetCmd = resolveCommand(targetCmdName);
      if (!targetCmd) {
        return `[MAN] Commande introuvable pour l'option ${targetFlag}. Essayez /help.`;
      }
      return renderManPage(targetCmd);
    }

    const lines = [
      tuiTop(),
      tuiLine("MANUEL SYSTEME GEMINI-OS — COMMANDES DISPONIBLES PAR DOMAINE"),
      tuiSep()
    ];

    const categories = registry.categories || {};
    for (const [catName, list] of Object.entries(categories)) {
      const validList = list.filter((c) => commandsMap[c.toLowerCase()]);
      if (!validList.length) continue;
      lines.push(tuiLine(`[${catName.toUpperCase()}] (${validList.length})`));
      lines.push(tuiBlock("  " + validList.join("  ")));
    }

    lines.push(tuiSep());
    lines.push(tuiLine("Usage : /help --<commande> (ex. /help --cvnu) | /<commande> [flags]"));
    lines.push(tuiBottom());
    lines.push("ia-local@gemini-os:~$");
    return lines.join("\n");
  }

  function renderManPage(cmd) {
    const name = cmd.command || cmd.name;
    const aliases = (cmd.aliases || []).length ? cmd.aliases.join(", ") : "Aucun";
    const flags = (cmd.flags || []).length ? cmd.flags.join("  ") : "Aucun flag optionnel";
    const tasks = Array.isArray(cmd.tasks) ? cmd.tasks : [];

    const lines = [
      tuiTop(),
      tuiLine(`MAN PAGE : ${name.toUpperCase()}  |  LANGUE : ${(cmd.language || "fr").toUpperCase()}`),
      tuiSep(),
      tuiLine(`Categorie : ${cmd.category}`),
      tuiLine(`Alias     : ${aliases}`),
      tuiLine(`Flags     : ${flags}`),
      tuiLine(`Sortie    : ${cmd.output_format || "standard"}`),
      tuiSep(),
      tuiBlock(`Role : ${cmd.role || "Non specifie"}`),
      tuiBlock(`Contexte : ${cmd.context || ""}`),
      tuiSep(),
      tuiLine("PROTOCOLE D'EXECUTION :")
    ];

    tasks.forEach((task, idx) => {
      lines.push(tuiBlock(`${idx + 1}. ${task}`));
    });

    lines.push(tuiSep());
    lines.push(tuiLine(`Prompt Gem : @gemini-os ${name} ${(cmd.flags && cmd.flags[0]) || ""}`.trim()));
    lines.push(tuiBottom());
    lines.push("ia-local@gemini-os:~$");
    return lines.join("\n");
  }

  function simulateCommandExecution(cmd, flags, freeArgs) {
    const name = cmd.command || cmd.name;
    const knownFlags = Array.isArray(cmd.flags) ? cmd.flags : [];
    const unknownFlags = flags.filter((f) => !knownFlags.includes(f));
    const activeFlagsText = flags.length ? flags.join(" ") : "(aucun)";
    const payloadText = freeArgs.length ? freeArgs.join(" ") : "(contexte session actif)";

    // Simulation dédiée pour /ascii_civil_city --lite
    if (name === "/ascii_civil_city") {
      return [
        tuiTop(),
        tuiLine("SIMULATION CIVIQUE CVNU — BAVENT-NODE [DISTRICT 01] (MODE LITE)"),
        tuiSep(),
        tuiLine("┌─────┬─────┬─────┬─────┬─────┐   TELEMETRIE CITOYENNE :"),
        tuiLine("│ [A] │ [H] │ [E] │ [AG]│ [ED]│   Level CVNU : 07 / 10"),
        tuiLine("├─────┼─────┼─────┼─────┼─────┤   RUP Mensuel: 5 460,00 EUR"),
        tuiLine("│ [B] │ [C] │ [IN]│ [AR]│ [SA]│   Fonds TVA  : EXCEDENTAIRE"),
        tuiLine("├─────┼─────┼─────┼─────┼─────┤   Integrite  : 99.4 % [OK]"),
        tuiLine("│ [G] │ [TR]│ [JU]│ [EV]│ [A] │"),
        tuiLine("└─────┴─────┴─────┴─────┴─────┘"),
        tuiSep(),
        tuiLine(`Flags actifs : ${activeFlagsText}`),
        tuiBottom(),
        "ia-local@gemini-os:~$"
      ].join("\n");
    }

    const lines = [
      tuiTop(),
      tuiLine(`EXECUTION SIMULEE : ${name.toUpperCase()}`),
      tuiSep(),
      tuiBlock(`Role active : ${cmd.role || "Agent Gemini-OS"}`),
      tuiLine(`Style       : ${cmd.style || "Structuré"}`),
      tuiLine(`Flags       : ${activeFlagsText}`),
      tuiBlock(`Parametres  : ${payloadText}`),
      tuiSep(),
      tuiLine("PIPELINE DES TACHES :")
    ];

    (cmd.tasks || []).forEach((task, i) => {
      lines.push(tuiBlock(`[OK ${i + 1}] ${task}`));
    });

    if (unknownFlags.length > 0) {
      lines.push(tuiSep());
      lines.push(tuiBlock(`[AVERTISSEMENT] Flag(s) non standard : ${unknownFlags.join(", ")}`));
    }

    lines.push(tuiSep());
    lines.push(tuiLine(`Pret pour Gemini : ${lastFormattedPrompt}`));
    lines.push(tuiBottom());
    lines.push("ia-local@gemini-os:~$");
    return lines.join("\n");
  }

  function processInput(rawInput) {
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    commandHistory.unshift(trimmed);
    historyIndex = -1;

    if (trimmed === "clear" || trimmed === "/clear" || trimmed === "reset") {
      outputEl.innerHTML = "";
      return;
    }

    // Retire le préfixe optionnel @gemini-os
    const withoutPrefix = trimmed.replace(/^@gemini-os\s+/i, "");
    const tokens = withoutPrefix.split(/\s+/);
    const cmdToken = tokens[0].startsWith("/") ? tokens[0] : "/" + tokens[0];
    const restTokens = tokens.slice(1);

    const flags = restTokens.filter((t) => t.startsWith("--"));
    const freeArgs = restTokens.filter((t) => !t.startsWith("--"));

    lastFormattedPrompt = `@gemini-os ${cmdToken}${restTokens.length ? " " + restTokens.join(" ") : ""}`;

    if (cmdToken.toLowerCase() === "/start") {
      appendOutput(trimmed, handleBuiltinStart(), "term-tui");
      return;
    }

    if (cmdToken.toLowerCase() === "/help" || cmdToken.toLowerCase() === "/list") {
      appendOutput(trimmed, handleBuiltinHelp(flags), "term-tui");
      return;
    }

    const cmdObj = resolveCommand(cmdToken);
    if (!cmdObj) {
      appendOutput(
        trimmed,
        `[404] Commande inconnue : "${cmdToken}". Tapez /help pour voir les ${Object.keys(commandsMap).length} commandes actives.`,
        "term-err"
      );
      return;
    }

    const rendered = simulateCommandExecution(cmdObj, flags, freeArgs);
    appendOutput(trimmed, rendered, "term-tui");
  }

  // Autocomplétion dynamique & Tab
  function updateAutocompleteHint() {
    const val = inputEl.value.trim().replace(/^@gemini-os\s+/i, "");
    if (!val.startsWith("/")) {
      hintEl.innerHTML = `Astuce : saisissez <code>/</code> puis <kbd>Tab</kbd> pour compléter une commande.`;
      return;
    }
    const parts = val.split(/\s+/);
    const prefix = parts[0].toLowerCase();
    const matches = Object.keys(commandsMap).filter((c) => c.startsWith(prefix));

    if (matches.length === 0) {
      hintEl.textContent = `Aucune correspondance pour "${prefix}".`;
    } else if (matches.length === 1 && parts.length === 1) {
      const cmd = commandsMap[matches[0]];
      const flagsPreview = (cmd.flags || []).join(" ");
      hintEl.innerHTML = `Match : <strong>${matches[0]}</strong> — Flags : <code>${flagsPreview || "aucun"}</code>`;
    } else {
      hintEl.textContent = `Suggestions (${matches.length}) : ${matches.slice(0, 8).join("  ")}`;
    }
  }

  inputEl.addEventListener("keydown", (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const raw = inputEl.value;
      const hasAt = /^@gemini-os\s+/i.test(raw);
      const clean = raw.trim().replace(/^@gemini-os\s+/i, "");
      const parts = clean.split(/\s+/);

      if (parts.length === 1 && parts[0].startsWith("/")) {
        const matches = Object.keys(commandsMap).filter((c) =>
          c.startsWith(parts[0].toLowerCase())
        );
        if (matches.length === 1) {
          inputEl.value = `${hasAt ? "@gemini-os " : ""}${matches[0]} `;
          updateAutocompleteHint();
        }
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (historyIndex + 1 < commandHistory.length) {
        historyIndex++;
        inputEl.value = commandHistory[historyIndex];
      }
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      if (historyIndex > 0) {
        historyIndex--;
        inputEl.value = commandHistory[historyIndex];
      } else {
        historyIndex = -1;
        inputEl.value = "";
      }
    }
  });

  inputEl.addEventListener("input", updateAutocompleteHint);

  formEl.addEventListener("submit", (e) => {
    e.preventDefault();
    const val = inputEl.value;
    inputEl.value = "";
    updateAutocompleteHint();
    processInput(val);
  });

  quickChipsEl.querySelectorAll(".chip-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const cmd = btn.getAttribute("data-cmd");
      processInput(cmd);
      inputEl.focus();
    });
  });

  clearBtn.addEventListener("click", () => {
    outputEl.innerHTML = "";
    inputEl.focus();
  });

  copyBtn.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(lastFormattedPrompt);
      copyBtn.textContent = "Copié !";
      setTimeout(() => {
        copyBtn.textContent = "Copier @gemini-os";
      }, 1500);
    } catch {
      copyBtn.textContent = "Erreur";
    }
  });

  bootSystem();
});