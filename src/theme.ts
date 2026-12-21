// Tema dell'app: segue il sistema oppure la scelta salvata (chiaro/scuro).

export type ThemeChoice = "system" | "light" | "dark";

const KEY = "pm.theme";

export function getTheme(): ThemeChoice {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark") return v;
  } catch {
    /* storage non disponibile */
  }
  return "system";
}

export function applyTheme(choice: ThemeChoice): void {
  const root = document.documentElement;
  if (choice === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", choice);
  current = choice;
  syncMode();
  try {
    if (choice === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* ignora */
  }
}

/** Tema effettivo in questo momento (per l'icona del pulsante). */
export function isDark(choice: ThemeChoice): boolean {
  if (choice === "dark") return true;
  if (choice === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

// data-mode = tema effettivo ("light" | "dark"), anche quando si segue il
// sistema: serve al CSS per le decorazioni del tema chiaro "Acquerello".
let current: ThemeChoice = "system";
let listening = false;
function syncMode() {
  document.documentElement.setAttribute("data-mode", guild || isDark(current) ? "dark" : "light");
  if (!listening && window.matchMedia) {
    listening = true;
    window
      .matchMedia("(prefers-color-scheme: dark)")
      .addEventListener?.("change", () => syncMode());
  }
}

// --- Temi di gilda (solo admin) -------------------------------------------
// Ogni gilda è un tema scuro con colori e illustrazione propri (kit creato da
// Luciano con Copilot, adattato in guildThemes.css). Attivo = attributo
// data-guild su <html>; la modalità resta "dark" finché c'è una gilda.

export type GuildId =
  | "azorius"
  | "dimir"
  | "rakdos"
  | "gruul"
  | "selesnya"
  | "orzhov"
  | "izzet"
  | "golgari"
  | "boros"
  | "simic";

export const GUILDS: { id: GuildId; name: string; subtitle: string; colors: [string, string] }[] = [
  { id: "azorius", name: "Azorius", subtitle: "Ordine e giustizia", colors: ["#2864A0", "#DCEAF5"] },
  { id: "dimir", name: "Dimir", subtitle: "Ombre e segreti", colors: ["#5265B7", "#A8BBEB"] },
  { id: "rakdos", name: "Rakdos", subtitle: "Teatro e fiamme", colors: ["#D64132", "#FFBD95"] },
  { id: "gruul", name: "Gruul", subtitle: "Rovine selvagge", colors: ["#A95A3B", "#B6C982"] },
  { id: "selesnya", name: "Selesnya", subtitle: "Armonia naturale", colors: ["#4B8358", "#E7E6C8"] },
  { id: "orzhov", name: "Orzhov", subtitle: "Oro e potere", colors: ["#C6A66B", "#F2DEB6"] },
  { id: "izzet", name: "Izzet", subtitle: "Scienza arcana", colors: ["#3A75D5", "#F07B55"] },
  { id: "golgari", name: "Golgari", subtitle: "Vita sotterranea", colors: ["#91A64F", "#DADE9F"] },
  { id: "boros", name: "Boros", subtitle: "Coraggio e luce", colors: ["#C44937", "#F5D7A5"] },
  { id: "simic", name: "Simic", subtitle: "Evoluzione acquatica", colors: ["#0C9DAB", "#A8EBE4"] },
];

const GUILD_KEY = "mm.guild";
let guild: GuildId | null = null;

export function getGuild(): GuildId | null {
  try {
    const v = localStorage.getItem(GUILD_KEY);
    return GUILDS.some((g) => g.id === v) ? (v as GuildId) : null;
  } catch {
    return null;
  }
}

/** Attiva (o toglie, con null) il tema di gilda. */
export function applyGuild(id: GuildId | null): void {
  guild = id;
  const root = document.documentElement;
  if (id) root.setAttribute("data-guild", id);
  else root.removeAttribute("data-guild");
  syncMode();
  try {
    if (id) localStorage.setItem(GUILD_KEY, id);
    else localStorage.removeItem(GUILD_KEY);
  } catch {
    /* ignora */
  }
}
