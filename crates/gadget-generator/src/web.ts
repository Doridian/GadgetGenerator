// The browser build's storage and start form (docs/web.md), for
// src/web.rs (build.rs compiles it to web.js beside it). The files are
// kept in one IndexedDB database:
//
// - "cd": the game's CD image the player picked, as the Blob the file
//   input gave (key "image": { blob, name, size }). IndexedDB keeps
//   Blobs without reading them into memory, in every browser and on the
//   page's own thread.
// - "files": the port's own files, the widgets the player saves
//   (*.WGT), WIDGET.INI and settings.ini, by their path below the
//   storage's mount point, as Uint8Arrays.
//
// and three small marks beside it: localStorage "widget-workshop-lang",
// the packs' language picked last; localStorage "widget-workshop-no-cd",
// that the player chose to play without the CD; sessionStorage
// "widget-workshop-change-cd", that the next start shows the form
// (Settings ▸ Change CD...).
//
// Nothing is fetched or sent anywhere: the files come from the player.

// (Named before the port was renamed; kept so stored CD images survive.)
const DB = "widget-workshop";
let opened: Promise<IDBDatabase> | null = null;

// The database's two object stores.
type StoreName = "cd" | "files";

// The stored CD image ("cd", key "image").
interface StoredCd {
  blob: Blob;
  name: string;
  size: number;
}

function db(): Promise<IDBDatabase> {
  if (!opened) {
    opened = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore("cd");
        req.result.createObjectStore("files");
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return opened;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await db()).transaction(name, mode).objectStore(name);
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// The changes to "files", one after the other in the order the game
// made them.
let queue: Promise<void> = Promise.resolve();

function change(f: (s: IDBObjectStore) => void): void {
  queue = queue
    .then(async () => {
      const s = await store("files", "readwrite");
      f(s);
      await done(s.transaction);
    })
    .catch((e) => console.error("storage:", e));
}

export function putFile(path: string, data: Uint8Array): void {
  // `data` is a view of the module's memory: copy it now.
  const copy = new Uint8Array(data);
  change((s) => s.put(copy, path));
}

export function deleteFile(path: string): void {
  change((s) => s.delete(path));
}

export async function storedFiles(): Promise<[string, Uint8Array][]> {
  await queue;
  const s = await store("files", "readonly");
  // (putFile stores Uint8Arrays only)
  const [keys, values] = await Promise.all([request(s.getAllKeys()), request(s.getAll() as IDBRequest<Uint8Array[]>)]);
  return keys.map((k, i): [string, Uint8Array] => [String(k), new Uint8Array(values[i])]);
}

export async function readBlob(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  return new Uint8Array(await blob.slice(start, end).arrayBuffer());
}

export async function forgetCd(): Promise<void> {
  const s = await store("cd", "readwrite");
  s.delete("image");
  await done(s.transaction);
}

function size(n: number): string {
  return (n / (1024 * 1024)).toFixed(0) + " MB";
}

// The session's mark that the next start shows the form even with an
// image stored (Settings > Change CD...).
const CHANGE = "widget-workshop-change-cd";

// The mark that the player chose to play without the CD (Settings ▸ Play
// without the CD, or the start form's link), kept until a CD is started.
const NO_CD = "widget-workshop-no-cd";

// The language picked last: the start form's list or Settings ▸ Language.
const LANG = "widget-workshop-lang";

function storage<T>(f: () => T): T | null {
  try {
    return f();
  } catch (e) {
    console.error("storage:", e);
    return null;
  }
}

// The page's query without `open` and `lang=`: the player's other
// options, which the reloads here keep, as they keep the widget link.
function options(): string {
  return location.search.replace(/[?&](open|lang=[^&]*)(?=&|$)/g, "").replace(/^&/, "?");
}

// The page's query to play without the CD, in `lang` if given, the
// player's other options kept.
function withoutCd(lang: string | null): string {
  const q = options();
  return `${q && q !== "?" ? q + "&open" : "?open"}${lang ? `&lang=${lang}` : ""}`;
}

// A visit after playing without the CD goes on without it, in the
// language it names, else the one picked last: the address gets `open`
// and `lang=` before the game reads it.
if (storage(() => localStorage.getItem(NO_CD)) !== null && !/[?&]open(&|$)/.test(location.search)) {
  const asked = /[?&]lang=([^&]*)/.exec(location.search);
  const lang = asked ? asked[1] : storage(() => localStorage.getItem(LANG));
  history.replaceState(null, "", `${withoutCd(lang)}${location.hash}`);
}

// The start form's words in Swedish and French, for a browser in either.
// French puts a no-break space ( ) before ":".
// A form's words by the id of the element that shows each.
type Words = Record<string, string>;
const SV: Words = {
  "t-cd": "Spelets skivavbildning (.iso)",
  "t-kept": "Sparad sedan förra gången:",
  "t-kept2": ". Välj en annan för att byta.",
  "t-note":
    "Widget Workshop: A Mad Scientist's Laboratory (Mac/PC-skivan), den svenska utgåvan " +
    "Uppfinnarverkstan eller den franska, Eurêka, le Laboratoire du savant fou. Avbildningen sparas " +
    "i den här webbläsaren och skickas ingenstans, precis som uppfinningarna du sparar. Uppfinningar " +
    "som dras till spelet öppnas, och Arkiv ▸ Spara för nedladdning och Ladda ner en uppfinning ger " +
    "dig dem igen. Arkiv ▸ Kopiera länk till uppfinningen gör en länk som öppnar uppfinningen för " +
    "alla som har skivan.",
  "play-open": "Spela utan skivan",
  start: "Starta",
  "t-open-note": "Utan skivan använder spelet Gadget Generators egna bilder, ljud, texter och pussel, på",
  "t-cd-lang": "Med skivan talar det skivans språk.",
  "t-enhanced": "Förbättringar",
  "t-enhanced-note":
    "Några ändringar som gör spelet lättare att använda än originalet: lådan visar en hel flik på en " +
    "gång, och fönstren flyttas hela när de dras. Kryssa ur rutan för att få allt precis som i " +
    "originalet; Alternativ ▸ Inställningar slår också på och av det senare.",
};
const FR: Words = {
  "t-cd": "L'image du CD du jeu (.iso)",
  "t-kept": "Gardée depuis la dernière fois :",
  "t-kept2": ". Choisis-en une autre pour la remplacer.",
  "t-note":
    "Widget Workshop: A Mad Scientist's Laboratory (le CD Mac/PC), sa version suédoise, " +
    "Uppfinnarverkstan, ou sa version française, Eurêka, le Laboratoire du savant fou. L'image " +
    "reste dans ce navigateur et n'est envoyée nulle part, tout comme les Eurêkas que tu " +
    "enregistres. Les Eurêkas glissés sur le jeu s'ouvrent, et Fichier ▸ Enregistrer pour " +
    "téléchargement et Télécharger un Eurêka te les rendent. Fichier ▸ Copier le lien vers " +
    "l'Eurêka crée un lien qui ouvre l'Eurêka pour tous ceux qui ont le CD.",
  "play-open": "Jouer sans le CD",
  start: "Démarrer",
  "t-open-note": "Sans le CD, le jeu utilise les images, sons, textes et problèmes de Gadget Generator, en",
  "t-cd-lang": "Avec le CD, il parle la langue du CD.",
  "t-enhanced": "Améliorations",
  "t-enhanced-note":
    "Quelques changements qui rendent le jeu plus facile à utiliser que l'original : la fenêtre à " +
    "outils montre un dossier entier d'un coup, et les fenêtres se déplacent en entier quand tu les " +
    "fais glisser. Décoche la case pour que tout soit exactement comme dans l'original ; " +
    "Options ▸ Paramètres le change aussi plus tard.",
};
const WORDS: Partial<Record<string, Words>> = { sv: SV, fr: FR };

// The page's own words outside the form, in every language.
// The languages the page has its own words in.
type Lang = "en" | "sv" | "fr";
const TURN: Record<Lang, string> = {
  en: "Turn the phone sideways for a bigger workshop.",
  sv: "Vänd telefonen på sidan för en större verkstad.",
  fr: "Tourne le téléphone sur le côté pour un atelier plus grand.",
};
const LANGUAGE: Record<Lang, string> = { en: "Language", sv: "Språk", fr: "Langue" };

function isLang(code: string): code is Lang {
  return Object.hasOwn(TURN, code);
}

// The page's element `id` if it's a `type` (an <input>, a <select>...),
// else null.
function element<T extends HTMLElement>(id: string, type: { new (): T; prototype: T }): T | null {
  const el = document.getElementById(id);
  return el instanceof type ? el : null;
}

// The page's element `id`, which the start form has: a `type`.
function need<T extends HTMLElement>(id: string, type: { new (): T; prototype: T }): T {
  const el = element(id, type);
  if (!el) throw new Error(`the page has no #${id}`);
  return el;
}

// Puts the page in the language `code`: its `lang` (which the touch
// screen's text box follows, platform::web) and the words outside the
// form. The form's language first, the game's once it starts.
export function pageLanguage(code: string): void {
  if (!isLang(code)) return;
  document.documentElement.lang = code;
  const turn = document.getElementById("turn");
  if (turn) turn.textContent = TURN[code];
  const lang = document.getElementById("lang");
  if (lang) lang.setAttribute("aria-label", LANGUAGE[code]);
}

// The form in the browser's language, and its language list, which
// "Play without the CD" follows (`?open&lang=`): the one picked last
// time, else the browser's.
function formLanguage(): void {
  const browser = (navigator.language || "").toLowerCase().slice(0, 2);
  const words = WORDS[browser];
  if (words) {
    for (const [id, text] of Object.entries(words)) {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    }
  }
  pageLanguage(words ? browser : "en");
  const lang = element("lang", HTMLSelectElement);
  const open = element("play-open", HTMLAnchorElement);
  if (!lang || !open) return;
  const picked = storage(() => localStorage.getItem(LANG));
  lang.value = picked || (words ? browser : "en");
  open.onclick = () => storage(() => localStorage.setItem(NO_CD, "1"));
  const follow = () => {
    // The page's own options and widget link stay, the language changed.
    open.href = `${withoutCd(lang.value)}${location.hash}`;
    storage(() => localStorage.setItem(LANG, lang.value));
  };
  lang.onchange = follow;
  follow();
}

// The game switched to the language `code` without the CD (Settings ▸
// Language), with no reload: it's kept for the start form's list and
// later visits, the address becomes `?open&lang=code` (the query's other
// options and the hash, a widget link, kept) so that a reload or a
// bookmark plays in it, and the page's own words follow.
export function changeLang(code: string): void {
  storage(() => localStorage.setItem(LANG, code));
  history.replaceState(history.state, "", `${withoutCd(code)}${location.hash}`);
  pageLanguage(code);
}

// Settings ▸ Play without the CD: the page again without it, and so on
// later visits until a CD is started; the stored image is kept.
export function playWithoutCd(): void {
  storage(() => localStorage.setItem(NO_CD, "1"));
  location.search = withoutCd(storage(() => localStorage.getItem(LANG)));
}

// Reloads the page into the start form, the stored image kept: Start
// without picking another goes on with it. The player's options and the
// widget link stay; playing without the CD doesn't.
export function changeCd(): void {
  storage(() => sessionStorage.setItem(CHANGE, "1"));
  storage(() => localStorage.removeItem(NO_CD));
  location.search = options();
}

// Resolves to the CD image: the stored one at once, else (or after
// changeCd) once the player presses Start in the start form (#setup)
// with one. A newly picked image is stored first. `error` says why the
// last one didn't do. The form's Enhancements box starts as `enhanced`
// and calls `onEnhanced` with each change, at once: Play without the CD
// leaves the page. The game's sound starts with the first click or
// key either way (platform::audio::resume).
export async function chooseCd(
  error: string,
  enhanced: boolean,
  onEnhanced: (enhanced: boolean) => void,
): Promise<Blob> {
  formLanguage();
  let stored: StoredCd | undefined;
  try {
    stored = await request((await store("cd", "readonly")).get("image") as IDBRequest<StoredCd | undefined>);
  } catch (e) {
    console.error("storage:", e);
  }
  let change = false;
  try {
    change = sessionStorage.getItem(CHANGE) !== null;
    sessionStorage.removeItem(CHANGE);
  } catch (e) {
    console.error("storage:", e);
  }
  if (stored && !change && !error) return stored.blob;
  const setup = need("setup", HTMLElement);
  const enhancedBox = need("enhanced", HTMLInputElement);
  const setupError = need("setup-error", HTMLElement);
  const start = need("start", HTMLButtonElement);
  setup.hidden = false;
  enhancedBox.checked = enhanced;
  enhancedBox.onchange = () => onEnhanced(enhancedBox.checked);
  setupError.textContent = error || "";
  setupError.hidden = !error;
  need("cd-stored", HTMLElement).hidden = !stored;
  if (stored) need("cd-name", HTMLElement).textContent = `${stored.name} (${size(stored.size)})`;
  const cd = need("cd-file", HTMLInputElement);
  cd.value = "";
  const update = () => (start.disabled = !(stored || cd.files?.length));
  cd.onchange = update;
  update();
  start.focus();
  return new Promise<Blob>((resolve) => {
    start.onclick = async () => {
      const file = cd.files?.[0];
      const blob = file ?? stored?.blob;
      // (Start is disabled without one)
      if (!blob) return;
      start.disabled = true;
      storage(() => localStorage.removeItem(NO_CD));
      const note: string[] = [];
      if (file) {
        try {
          const s = await store("cd", "readwrite");
          const image: StoredCd = { blob: file, name: file.name, size: file.size };
          s.put(image, "image");
          await done(s.transaction);
        } catch (e) {
          console.error("storage:", e);
          note.push("The browser didn't keep the CD image; it asks again next time.");
        }
      }
      // Asks the browser not to clear the storage when space runs low.
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
      for (const n of note) console.warn(n);
      setup.hidden = true;
      resolve(blob);
    };
  });
}
