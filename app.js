"use strict";

const view = document.getElementById("view");
let csrf = "";
let user = null;
let cleanup = null;
let toastTimer = null;

function h(tag, attrs, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value === false || value == null) continue;
    if (key.startsWith("on")) element.addEventListener(key.slice(2), value);
    else if (key === "class") element.className = value;
    else if (key === "value") element.value = value;
    else element.setAttribute(key, value === true ? "" : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    element.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return element;
}

function toast(message, isError) {
  document.querySelector(".toast")?.remove();
  clearTimeout(toastTimer);
  const node = h("div", { class: `toast${isError ? " error" : ""}`, role: "status" }, message);
  document.body.append(node);
  toastTimer = setTimeout(() => node.remove(), 4500);
}

async function api(route, { method = "GET", body } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-CSRF-Token"] = csrf;
  const response = await fetch(route, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const payload = await response.json().catch(() => ({}));
  if (response.status === 401) {
    location.replace("/login.html");
    throw new Error("Niet ingelogd");
  }
  if (!response.ok) throw new Error(payload.error || "Er ging iets mis.");
  return payload;
}

async function run(action, success) {
  try {
    const result = await action();
    if (success) toast(success);
    return result;
  } catch (error) {
    toast(error.message, true);
    return undefined;
  }
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(iso) {
  return new Date(iso).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

function statusBadge(state) {
  return h("span", { class: `badge${state === "running" ? " running" : ""}` }, state === "running" ? "● Actief" : "Gestopt");
}

function usageBar(used, max) {
  return h("div", { class: "bar" }, h("div", { style: `width:${Math.min(100, (used / max) * 100)}%` }));
}

function pageHead(title, subtitle, ...actions) {
  return h("div", { class: "page-head" },
    h("div", {}, h("h1", {}, title), subtitle && h("p", {}, subtitle)),
    h("div", { class: "row" }, actions));
}

function botCard(bot) {
  return h("a", { class: "panel bot-card", href: `#bot/${bot.id}` },
    h("div", { class: "row between" }, h("h3", {}, bot.name), statusBadge(bot.state)),
    h("div", { class: "muted" }, `${bot.runtime} · ${bot.entryFile || "geen startbestand"}`));
}

function newBotForm(onCreated) {
  const name = h("input", { id: "new-bot-name", maxlength: "40", required: true, placeholder: "Bijv. Discord-helper" });
  const runtime = h("select", { id: "new-bot-runtime" }, h("option", { value: "Python 3" }, "Python 3"), h("option", { value: "Node.js" }, "Node.js"));
  return h("form", {
    class: "panel stack",
    onsubmit: async event => {
      event.preventDefault();
      const result = await run(() => api("/api/bots", { method: "POST", body: { name: name.value, runtime: runtime.value } }));
      if (result) onCreated(result.bot);
    }
  },
    h("h3", {}, "Nieuwe bot"),
    h("label", {}, "Naam", name),
    h("label", {}, "Taal", runtime),
    h("button", { class: "btn primary", type: "submit" }, "Bot aanmaken"));
}

async function renderDashboard() {
  const [{ bots }, account, { activity }] = await Promise.all([api("/api/bots"), api("/api/account"), api("/api/activity?limit=6")]);
  const plan = account.plans.find(item => item.id === account.plan);
  view.replaceChildren(
    pageHead("Dashboard", `Welkom terug, ${account.email}`, h("a", { class: "btn primary", href: "#bots" }, "Bot toevoegen")),
    h("div", { class: "grid stats" },
      h("div", { class: "panel stat" }, h("span", {}, "Bots"), h("b", {}, `${account.usage.bots} / ${plan.maxBots}`), usageBar(account.usage.bots, plan.maxBots)),
      h("div", { class: "panel stat" }, h("span", {}, "Actief"), h("b", {}, `${account.usage.running} / ${plan.maxRunning}`), usageBar(account.usage.running, plan.maxRunning)),
      h("div", { class: "panel stat" }, h("span", {}, "Opslag"), h("b", {}, formatBytes(account.usage.storageBytes)), usageBar(account.usage.storageBytes, plan.storageBytes)),
      h("div", { class: "panel stat" }, h("span", {}, "Abonnement"), h("b", {}, plan.name), h("a", { class: "muted", href: "#billing" }, "Wijzigen →"))),
    h("h2", { style: "margin-bottom:12px" }, "Mijn bots"),
    bots.length ? h("div", { class: "grid cards" }, bots.map(botCard)) : h("p", { class: "muted" }, "Je hebt nog geen bots. Maak er een aan bij Mijn bots."),
    h("h2", { style: "margin:28px 0 12px" }, "Recente activiteit"),
    activityList(activity));
}

const ACTIVITY_STYLES = [
  [/gestart|herstart|geïnstalleerd|uitgepakt|toegevoegd/i, "ok", "▶"],
  [/gestopt|verwijderd|mislukt/i, "bad", "■"],
  [/abonnement/i, "plan", "★"],
  [/wachtwoord/i, "plan", "🔒"]
];

function relativeTime(iso) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000));
  if (seconds < 60) return "zojuist";
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min geleden`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} uur geleden`;
  return `${Math.floor(seconds / 86400)} dag(en) geleden`;
}

function dayLabel(iso) {
  const date = new Date(iso);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(date).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return "Vandaag";
  if (days === 1) return "Gisteren";
  return date.toLocaleDateString("nl-NL", { weekday: "long", day: "numeric", month: "long" });
}

function activityList(items) {
  if (!items.length) {
    return h("div", { class: "panel empty" }, h("div", { class: "empty-icon" }, "✦"), h("b", {}, "Nog geen activiteit"), h("span", { class: "muted" }, "Zodra je een bot start of aanpast, zie je het hier."));
  }
  const groups = [];
  for (const item of items) {
    const label = dayLabel(item.createdAt);
    if (!groups.length || groups.at(-1).label !== label) groups.push({ label, items: [] });
    groups.at(-1).items.push(item);
  }
  return h("div", { class: "timeline" }, groups.map(group => h("section", {},
    h("h3", { class: "day" }, group.label),
    h("ul", { class: "panel feed" }, group.items.map(item => {
      const [, tone, icon] = ACTIVITY_STYLES.find(([pattern]) => pattern.test(item.message)) || [null, "info", "•"];
      return h("li", { class: "feed-item" },
        h("span", { class: `feed-icon ${tone}`, "aria-hidden": "true" }, icon),
        h("div", { class: "feed-body" },
          h("div", {}, h("b", {}, item.message), h("span", { class: "chip" }, item.botName)),
          h("div", { class: "muted" }, item.detail)),
        h("time", { class: "muted feed-time", datetime: item.createdAt, title: formatTime(item.createdAt) }, relativeTime(item.createdAt)));
    })))));
}

async function renderBots() {
  const { bots } = await api("/api/bots");
  view.replaceChildren(
    pageHead("Mijn bots", "Maak een bot, upload je bestanden en start hem."),
    h("div", { class: "grid cards" }, newBotForm(bot => { location.hash = `#bot/${bot.id}`; }), bots.map(botCard)));
}

async function renderActivity() {
  const { activity } = await api("/api/activity?limit=50");
  view.replaceChildren(pageHead("Activiteit", "Laatste 50 gebeurtenissen."), activityList(activity));
}

function paidButton(plan, account) {
  const isPaid = plan.id !== "free";
  const rank = { free: 0, starter: 1, pro: 2 };
  const label = !isPaid ? "Terug naar Gratis" : rank[plan.id] > rank[account.plan] ? `Upgraden: betaal ${plan.priceLabel}` : "Overstappen";
  let armed = false;
  const button = h("button", {
    class: "btn primary",
    onclick: async () => {
      if (isPaid && !armed) {
        armed = true;
        button.textContent = "Bevestig betaling (demo)";
        return;
      }
      if (await run(() => api("/api/plan", { method: "POST", body: { plan: plan.id } }), `Je abonnement is nu ${plan.name}.`)) renderBilling();
    }
  }, label);
  return button;
}

async function renderBilling() {
  const account = await api("/api/account");
  showPlan(account.plan, account.planExpiresAt);
  const cards = account.plans.map(plan => h("div", { class: `panel plan${plan.id === account.plan ? " current" : ""}` },
    h("h3", {}, plan.name),
    h("div", { class: "price" }, plan.priceLabel),
    h("ul", {}, h("li", {}, `${plan.maxBots} bots`), h("li", {}, `${plan.maxRunning} tegelijk actief`), h("li", {}, `${formatBytes(plan.storageBytes)} opslag`)),
    plan.id === account.plan
      ? h("button", { class: "btn", disabled: true }, "Huidig abonnement")
      : paidButton(plan, account)));
  view.replaceChildren(
    pageHead("Abonnement", "Kies het plan dat bij je past."),
    h("div", { class: "notice" }, "Demo: er wordt niets afgerekend. De limieten gelden wel echt."),
    h("div", { class: "grid plans" }, cards),
    h("p", { class: "muted", style: "margin-top:16px" }, `Gebruik: ${account.usage.bots} bots, ${account.usage.running} actief, ${formatBytes(account.usage.storageBytes)} opslag.`));
}

async function renderSettings() {
  const account = await api("/api/account");
  const current = h("input", { type: "password", autocomplete: "current-password", required: true });
  const next = h("input", { type: "password", autocomplete: "new-password", minlength: "12", maxlength: "128", required: true });
  view.replaceChildren(
    pageHead("Instellingen", "Beheer je account."),
    h("div", { class: "panel", style: "max-width:460px;margin-bottom:16px" }, h("h3", {}, "Account"), h("div", {}, account.email),
      h("div", { class: "muted" }, `Abonnement: ${account.plans.find(item => item.id === account.plan).name}`)),
    h("form", {
      class: "panel stack",
      onsubmit: async event => {
        event.preventDefault();
        const done = await run(() => api("/api/account/password", { method: "POST", body: { currentPassword: current.value, newPassword: next.value } }), "Wachtwoord gewijzigd.");
        if (done) { current.value = ""; next.value = ""; }
      }
    }, h("h3", {}, "Wachtwoord wijzigen"),
    h("label", {}, "Huidig wachtwoord", current),
    h("label", {}, "Nieuw wachtwoord (min. 12 tekens)", next),
    h("button", { class: "btn primary", type: "submit" }, "Opslaan")));
}

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

async function renderBot(id, tab = "files") {
  cleanup?.();
  cleanup = null;
  const info = await api(`/api/bots/${id}`);
  const bot = info.bot;
  const control = (label, action, className = "btn") => h("button", {
    class: className,
    onclick: async () => {
      if (await run(() => api(`/api/bots/${id}/${action === "restart" ? "restart" : "state"}`, { method: "POST", body: { action } }))) renderBot(id, tab);
    }
  }, label);
  const installButton = h("button", {
    class: "btn",
    onclick: async () => {
      installButton.disabled = true;
      installButton.textContent = "Installeren...";
      await run(() => api(`/api/bots/${id}/install`, { method: "POST", body: {} }), "Pakketten geïnstalleerd.");
      installButton.disabled = false;
      installButton.textContent = "Pakketten installeren";
    }
  }, "Pakketten installeren");
  let deleteArmed = false;
  const deleteButton = h("button", {
    class: "btn danger",
    onclick: async () => {
      if (!deleteArmed) {
        deleteArmed = true;
        deleteButton.textContent = "Zeker weten? Klik nogmaals";
        return;
      }
      if (await run(() => api(`/api/bots/${id}/delete`, { method: "POST", body: {} }), "Bot verwijderd.")) location.hash = "#bots";
    }
  }, "Verwijderen");

  const body = h("div", {});
  const statsView = statsPanel(id);
  cleanup = statsView.stop;
  const tabs = h("div", { class: "tabs", role: "tablist" }, [["files", "Bestanden"], ["console", "Console"], ["settings", "Instellingen"]].map(([key, label]) =>
    h("button", { class: `tab${key === tab ? " active" : ""}`, role: "tab", onclick: () => renderBot(id, key) }, label)));
  view.replaceChildren(
    h("p", {}, h("a", { class: "muted", href: "#bots" }, "← Alle bots")),
    pageHead(bot.name, `${bot.runtime} · startbestand ${bot.entryFile || "niet ingesteld"}`, statusBadge(bot.state),
      bot.state === "running" ? [control("Herstarten", "restart"), control("Stoppen", "stop")] : [installButton, control("Starten", "start", "btn primary")], deleteButton),
    h("div", { class: "notice" }, "Je bot draait echt op deze pc, zonder sandbox en met jouw Windows-rechten. Voer alleen code uit die je vertrouwt."),
    statsView.node,
    tabs, body);

  if (tab === "files") await renderFiles(id, body);
  else if (tab === "console") renderConsole(id, body);
  else renderBotSettings(bot, body);
}

async function renderFiles(id, body) {
  const { files } = await api(`/api/bots/${id}/files`);
  const pathInput = h("input", { placeholder: "bestand.py", maxlength: "200" });
  const editor = h("textarea", { spellcheck: "false", "aria-label": "Bestandsinhoud" });
  const list = h("div", {});
  const refresh = () => renderFiles(id, body);

  const SKIPPED = new Set(["node_modules", ".git", ".pylibs", "__pycache__"]);

  async function readEntry(entry, prefix, out) {
    if (SKIPPED.has(entry.name)) return;
    if (entry.isFile) {
      const file = await new Promise((resolve, reject) => entry.file(resolve, reject));
      out.push({ file, path: prefix + entry.name });
      return;
    }
    const reader = entry.createReader();
    for (;;) {
      const batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject));
      if (!batch.length) break;
      for (const child of batch) await readEntry(child, `${prefix}${entry.name}/`, out);
    }
  }

  const upload = async rawItems => {
    const skippedByPath = path => path.split("/").some(part => SKIPPED.has(part));
    let items = rawItems;
    const roots = new Set(items.map(item => item.path.split("/")[0]));
    const markers = ["package.json", "requirements.txt", "index.js", "main.py", "bot.py"];
    if (roots.size === 1 && items.every(item => item.path.includes("/"))
      && items.some(item => markers.includes(item.path.slice(item.path.indexOf("/") + 1)))) {
      items = items.map(item => ({ file: item.file, path: item.path.slice(item.path.indexOf("/") + 1) }));
    }
    let done = 0;
    for (const { file, path } of items) {
      if (skippedByPath(path)) continue;
      if (file.size > 1024 * 1024) { toast(`${path} is groter dan 1 MB.`, true); continue; }
      const ok = await run(async () => api(`/api/bots/${id}/files`, { method: "POST", body: { path, encoding: "base64", content: toBase64(await file.arrayBuffer()) } }));
      if (!ok) break;
      done += 1;
    }
    if (done) toast(`${done} bestand(en) geüpload.`);
    refresh();
  };
  const fromInput = input => [...input.files].map(file => ({ file, path: file.webkitRelativePath || file.name }));
  const filePicker = h("input", { type: "file", multiple: true, hidden: true, onchange: () => upload(fromInput(filePicker)) });
  const folderPicker = h("input", { type: "file", webkitdirectory: true, hidden: true, onchange: () => upload(fromInput(folderPicker)) });
  const zipPicker = h("input", { type: "file", accept: ".zip,application/zip", hidden: true, onchange: async () => {
    const file = zipPicker.files[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) { toast("Het zip-bestand mag maximaal 10 MB zijn.", true); return; }
    toast("Zip uitpakken...");
    const result = await run(async () => api(`/api/bots/${id}/zip`, { method: "POST", body: { content: toBase64(await file.arrayBuffer()) } }));
    if (result) toast(`${result.written} bestand(en) uitgepakt${result.skippedCount ? `, ${result.skippedCount} overgeslagen (${result.skipped.slice(0, 3).join(", ")}…)` : ""}.`);
    refresh();
  } });
  const drop = h("div", {
    class: "drop",
    ondragover: event => { event.preventDefault(); drop.classList.add("over"); },
    ondragleave: () => drop.classList.remove("over"),
    ondrop: async event => {
      event.preventDefault();
      drop.classList.remove("over");
      const entries = [...event.dataTransfer.items].map(item => item.webkitGetAsEntry?.()).filter(Boolean);
      const items = [];
      try {
        for (const entry of entries) await readEntry(entry, "", items);
      } catch {
        toast("Kon de map niet lezen.", true);
        return;
      }
      upload(items);
    }
  }, "Sleep bestanden of mappen hierheen, of ",
  h("button", { class: "btn small", type: "button", onclick: () => filePicker.click() }, "kies bestanden"), " ",
  h("button", { class: "btn small", type: "button", onclick: () => folderPicker.click() }, "kies map"), " ",
  h("button", { class: "btn small", type: "button", onclick: () => zipPicker.click() }, "upload zip"), filePicker, folderPicker, zipPicker);

  async function open(file) {
    const result = await run(() => api(`/api/bots/${id}/files/content?path=${encodeURIComponent(file)}`));
    if (!result) return;
    pathInput.value = file;
    editor.value = result.viewable ? result.content : "";
    editor.disabled = !result.viewable;
    if (!result.viewable) toast(result.reason, true);
  }

  if (!files.length) list.append(h("p", { class: "muted" }, "Nog geen bestanden."));
  for (const file of files) {
    list.append(h("div", { class: "file-row" },
      h("span", { class: "name" }, file.path), h("span", { class: "muted" }, formatBytes(file.size)),
      h("button", { class: "btn small", onclick: () => open(file.path) }, "Bekijken"),
      h("button", {
        class: "btn small danger",
        onclick: async () => { if (await run(() => api(`/api/bots/${id}/files/delete`, { method: "POST", body: { path: file.path } }), "Bestand verwijderd.")) refresh(); }
      }, "Verwijder")));
  }

  let wipeArmed = false;
  const wipeButton = h("button", {
    class: "btn small danger",
    disabled: !files.length,
    onclick: async () => {
      if (!wipeArmed) {
        wipeArmed = true;
        wipeButton.textContent = "Zeker? Klik nogmaals";
        return;
      }
      for (const file of files) {
        if (!await run(() => api(`/api/bots/${id}/files/delete`, { method: "POST", body: { path: file.path } }))) break;
      }
      toast("Alle bestanden verwijderd.");
      refresh();
    }
  }, "Alles verwijderen");

  body.replaceChildren(drop, h("div", { class: "grid", style: "grid-template-columns:repeat(auto-fit,minmax(300px,1fr))" },
    h("div", { class: "panel" }, h("div", { class: "row between" }, h("h3", {}, `Bestanden (${files.length})`), wipeButton), list),
    h("div", { class: "panel stack", style: "max-width:none" },
      h("h3", {}, "Editor"),
      h("label", {}, "Bestandsnaam (nieuw of bestaand)", pathInput), editor,
      h("button", {
        class: "btn primary",
        onclick: async () => {
          if (await run(() => api(`/api/bots/${id}/files`, { method: "POST", body: { path: pathInput.value.trim(), content: editor.value } }), "Bestand opgeslagen.")) refresh();
        }
      }, "Opslaan"))));
}

function renderConsole(id, body) {
  const output = h("div", { class: "console", role: "log" });
  const status = h("span", { class: "muted" });
  body.replaceChildren(h("div", { class: "row between", style: "margin-bottom:8px" }, h("h3", {}, "Console"), status), output);
  let stopped = false;
  async function poll() {
    try {
      const { logs, running } = await api(`/api/bots/${id}/logs`);
      const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 40;
      output.replaceChildren(...(logs.length ? logs.map(line => h("div", { class: line.stream }, h("time", {}, new Date(line.time).toLocaleTimeString("nl-NL")), line.text)) : [h("span", { class: "muted" }, "Nog geen uitvoer. Start de bot om logs te zien.")]));
      if (atBottom) output.scrollTop = output.scrollHeight;
      status.textContent = running ? "● Actief, ververst elke 2 sec" : "Gestopt";
    } catch { /* volgende poging */ }
  }
  poll();
  const timer = setInterval(() => { if (!stopped) poll(); }, 2000);
  cleanup = (previous => () => { previous?.(); stopped = true; clearInterval(timer); })(cleanup);
}

function renderBotSettings(bot, body) {
  const name = h("input", { value: bot.name, maxlength: "40", required: true });
  const entry = h("input", { value: bot.entryFile, maxlength: "200", placeholder: "main.py" });
  const autoRestart = h("input", { type: "checkbox", style: "width:auto", checked: bot.autoRestart ? true : null });
  const envList = h("div", {});
  const addRow = (key = "", masked = false) => {
    const keyInput = h("input", { value: key, placeholder: "NAAM", maxlength: "64", "aria-label": "Variabelenaam" });
    const valueInput = h("input", { placeholder: masked ? "•••••• (ongewijzigd)" : "waarde", maxlength: "2000", "aria-label": "Waarde", "data-keep": masked ? "1" : "" });
    envList.append(h("div", { class: "env-row" }, keyInput, valueInput,
      h("button", { class: "btn small", type: "button", onclick: event => event.target.closest(".env-row").remove() }, "✕")));
  };
  bot.envKeys.forEach(key => addRow(key, true));

  body.replaceChildren(h("form", {
    class: "panel stack",
    style: "max-width:640px",
    onsubmit: async event => {
      event.preventDefault();
      const env = [...envList.children].map(row => {
        const [keyInput, valueInput] = row.querySelectorAll("input");
        return { key: keyInput.value.trim(), value: valueInput.value === "" && valueInput.dataset.keep ? null : valueInput.value };
      }).filter(item => item.key);
      if (await run(() => api(`/api/bots/${bot.id}/settings`, { method: "POST", body: { name: name.value, entryFile: entry.value, env, autoRestart: autoRestart.checked } }), "Instellingen opgeslagen.")) renderBot(bot.id, "settings");
    }
  },
  h("h3", {}, "Botinstellingen"),
  h("label", {}, "Naam", name),
  h("label", {}, `Startbestand (${bot.runtime})`, entry),
  h("label", { style: "display:flex;gap:10px;align-items:center" }, autoRestart, "Automatisch herstarten na een crash (max. 5x per 10 minuten)"),
  h("div", {}, h("h3", { style: "font-size:14px" }, "Omgevingsvariabelen"), h("p", { class: "muted" }, "Handig voor tokens. Opgeslagen waarden blijven verborgen; laat leeg om ze te behouden."), envList,
    h("button", { class: "btn small", type: "button", onclick: () => addRow() }, "+ Variabele")),
  h("button", { class: "btn primary", type: "submit" }, "Opslaan")));
}

function showPlan(plan, expiresAt = 0) {
  const badge = document.getElementById("side-plan");
  const days = expiresAt > Date.now() ? Math.ceil((expiresAt - Date.now()) / 86400000) : 0;
  badge.textContent = `${PLAN_NAMES[plan] || "Gratis"}-abonnement${days ? ` · nog ${days} dag${days === 1 ? "" : "en"}` : ""}`;
  badge.className = `plan-badge ${plan}`;
}

function formatDuration(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = value => String(value).padStart(2, "0");
  return days ? `${days}d ${pad(hours)}:${pad(minutes)}:${pad(seconds)}` : `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

function statsPanel(id) {
  const tile = label => {
    const value = h("b", {}, "–");
    return { value, node: h("div", { class: "panel stat" }, h("span", {}, label), value) };
  };
  const uptime = tile("Uptime"), cpu = tile("CPU"), memory = tile("Geheugen");
  let startedAt = 0;
  let running = false;
  const tick = () => { if (running) uptime.value.textContent = formatDuration(Date.now() - startedAt); };
  async function poll() {
    try {
      const stats = await api(`/api/bots/${id}/stats`);
      running = stats.running;
      startedAt = Date.now() - stats.uptimeMs;
      cpu.value.textContent = running ? `${stats.cpuPercent.toFixed(1)}%` : "–";
      memory.value.textContent = running ? formatBytes(stats.memoryBytes) : "–";
      if (!running) uptime.value.textContent = "Gestopt";
      else tick();
    } catch { /* volgende poging */ }
  }
  poll();
  const pollTimer = setInterval(poll, 4000);
  const tickTimer = setInterval(tick, 1000);
  return {
    node: h("div", { class: "grid stats" }, uptime.node, cpu.node, memory.node),
    stop: () => { clearInterval(pollTimer); clearInterval(tickTimer); }
  };
}

function coinsHead(state) {
  return h("span", { class: "coin-pill" }, `🥮 ${state.coins} coins`);
}

function puzzleBoard(puzzle, onSubmit) {
  const picked = [];
  let sending = false;
  const tiles = puzzle.tiles.map((tile, index) => h("button", {
    type: "button",
    class: `tile${puzzle.mode === "one" && /^\d+$/.test(tile) ? " num" : ""}`,
    "aria-label": `Tegel ${index + 1}: ${tile}`,
    onclick: () => {
      if (sending) return;
      const at = picked.indexOf(index);
      if (puzzle.mode === "one") {
        sending = true;
        picked.push(index);
        onSubmit(picked);
        return;
      }
      if (at >= 0) picked.splice(at, 1);
      else picked.push(index);
      refresh();
    }
  }, tile));
  const check = h("button", {
    class: "btn primary",
    type: "button",
    onclick: () => { if (picked.length && !sending) { sending = true; onSubmit(picked); } }
  }, "Controleer");
  const reset = h("button", { class: "btn", type: "button", onclick: () => { picked.length = 0; refresh(); } }, "Wissen");
  function refresh() {
    tiles.forEach((node, index) => {
      const at = picked.indexOf(index);
      node.classList.toggle("on", at >= 0);
      node.dataset.step = puzzle.mode === "order" && at >= 0 ? String(at + 1) : "";
    });
    check.disabled = picked.length === 0;
    reset.disabled = picked.length === 0;
  }
  refresh();
  const cols = puzzle.mode === "order" ? 5 : puzzle.tiles.length === 9 ? 3 : puzzle.mode === "one" ? 2 : 4;
  return h("div", { class: "puzzle" },
    h("div", { class: "question" }, puzzle.prompt),
    h("div", { class: "tiles", style: `grid-template-columns:repeat(${cols}, minmax(0, 1fr))` }, tiles),
    puzzle.mode === "one" ? null : h("div", { class: "row" }, check, reset));
}

async function renderCoins() {
  let state = await api("/api/coins");
  const account = await api("/api/account");
  const panel = h("div", {});
  let countdown = null;

  function draw() {
    clearInterval(countdown);
    const percent = (state.solved / state.target) * 100;
    const cooling = state.cooldownUntil > Date.now();
    const timer = h("b", { class: "cooldown" }, formatDuration(state.cooldownUntil - Date.now()));
    if (cooling) {
      countdown = setInterval(() => {
        if (state.cooldownUntil <= Date.now()) { clearInterval(countdown); renderCoins(); return; }
        timer.textContent = formatDuration(state.cooldownUntil - Date.now());
      }, 1000);
    }
    const buyCard = (planId, name, perks) => {
      const price = state.prices[planId];
      const owned = account.plan === planId && state.planExpiresAt === 0 && planId !== "free";
      let armed = false;
      const button = h("button", {
        class: "btn primary",
        disabled: state.coins < price || owned ? true : null,
        onclick: async () => {
          if (!armed) { armed = true; button.textContent = `Bevestig: -${price} coins`; return; }
          const result = await run(() => api("/api/coins/buy", { method: "POST", body: { plan: planId } }), `${name} geactiveerd voor ${state.planDays} dagen.`);
          if (result) {
            account.plan = result.plan;
            showPlan(result.plan, result.expiresAt);
            state = result.state;
            draw();
          }
        }
      }, state.coins < price ? `Nog ${price - state.coins} coins nodig` : `Koop ${state.planDays} dagen · ${price} coins`);
      return h("div", { class: "panel plan" }, h("h3", {}, name), h("div", { class: "price" }, `${price} coins`), h("ul", {}, perks.map(text => h("li", {}, text))), button);
    };
    const starter = account.plans.find(item => item.id === "starter");
    const pro = account.plans.find(item => item.id === "pro");
    const perks = plan => [`${plan.maxBots} bots`, `${plan.maxRunning} tegelijk actief`, `${formatBytes(plan.storageBytes)} opslag`];

    panel.replaceChildren(
      h("div", { class: "panel", style: "margin-bottom:20px" },
        h("div", { class: "row between" }, h("h3", {}, "Dagelijkse puzzels"), coinsHead(state)),
        h("p", { class: "muted" }, `Los ${state.target} puzzels op en verdien ${state.reward} coins. Daarna kun je na 24 uur opnieuw.`),
        h("div", { class: "bar big" }, h("div", { style: `width:${percent}%` })),
        h("div", { class: "row between muted", style: "margin-top:6px" }, h("span", {}, `${state.solved} / ${state.target} opgelost`), h("span", {}, `+${state.reward} 🥮`)),
        cooling
          ? h("div", { class: "cooldown-box" }, h("span", { class: "muted" }, "Volgende ronde over"), timer)
          : puzzleBoard(state.puzzle, async picked => {
            const result = await run(() => api("/api/coins/answer", { method: "POST", body: { answer: picked } }));
            if (!result) return;
            state = result.state;
            if (result.completed) toast(`Gelukt! +${result.reward} coins verdiend 🎉`);
            else if (!result.correct) toast("Helaas, dat is niet juist. Hier is een nieuwe puzzel.", true);
            draw();
          })),
      h("h2", { style: "margin-bottom:12px" }, "Koop een abonnement met coins"),
      h("div", { class: "grid plans" }, buyCard("starter", starter.name, perks(starter)), buyCard("pro", pro.name, perks(pro))),
      h("p", { class: "muted", style: "margin-top:12px" }, "Een abonnement met coins loopt 30 dagen. Koop je hetzelfde abonnement nog een keer, dan wordt het verlengd."));
  }

  view.replaceChildren(pageHead("Gratis coins", "Los puzzels op, verdien coins en betaal je abonnement ermee."), panel);
  draw();
  cleanup = () => clearInterval(countdown);
}

const PLAN_NAMES = { free: "Gratis", starter: "Starter", pro: "Pro" };

async function route() {
  cleanup?.();
  cleanup = null;
  const [page, param] = (location.hash.slice(1) || "dashboard").split("/");
  document.querySelectorAll("[data-nav]").forEach(link => link.classList.toggle("active", link.dataset.nav === (page === "bot" ? "bots" : page)));
  try {
    if (page === "bot" && /^\d+$/.test(param || "")) await renderBot(param);
    else if (page === "bots") await renderBots();
    else if (page === "activity") await renderActivity();
    else if (page === "billing") await renderBilling();
    else if (page === "coins") await renderCoins();
    else if (page === "settings") await renderSettings();
    else await renderDashboard();
  } catch (error) {
    if (error.message === "Niet ingelogd") return;
    view.replaceChildren(h("p", { class: "notice" }, error.message), h("a", { class: "btn", href: "#dashboard" }, "Naar dashboard"));
  }
}

async function init() {
  const session = await fetch("/api/session").then(response => response.json());
  if (!session.authenticated) {
    location.replace("/login.html");
    return;
  }
  csrf = session.csrfToken;
  user = session.user;
  document.getElementById("side-email").textContent = user.email;
  showPlan(user.plan, user.planExpiresAt);
  document.getElementById("logout").addEventListener("click", async () => {
    await run(() => api("/api/logout", { method: "POST", body: {} }));
    location.replace("/login.html");
  });
  window.addEventListener("hashchange", route);
  route();
}

init();

//const port = process.env.PORT || 3000;
//app.listen(port, () => console.log(`Server draait op poort ${port}`));
