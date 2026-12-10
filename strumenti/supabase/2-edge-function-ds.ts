// DANOVA — Edge Function "ds" su Supabase (stessa struttura della funzione "pd" di Pan.door.a).
// Un solo database e una sola dashboard per più siti: Danova Stand, Danova Costruzioni, Danova Tech.
// Ogni sito manda il suo nome ("si") con ogni segnale; la dashboard sceglie il sito con ?sito=.
//   /functions/v1/ds/s         → statistiche visite (riceve i segnali di /assets/js/ds-live.js)
//   /functions/v1/ds/richiesta → copia nel database delle richieste inviate dai moduli del sito
//                                + email di avviso a info@danova-tech.com (8/12/2026: al posto di FormSubmit, che non funziona piu')
//   /functions/v1/ds/admin     → dashboard danovastand.com/private_area/: live, storico, persone, richieste, clienti & lavori,
//                                Bing, Google e il loro rendimento (10/12/2026: email il lunedì e quando c'è un problema nuovo)
//
// Segreti da impostare in Supabase (Edge Functions → Secrets):
//   ADMIN_PASSWORD  password per entrare in danovastand.com/private_area/
//   DS_SEGRETO      una frase lunga a caso (non cambiarla dopo l'avvio)
//   SMTP_PASSWORD   password della casella info@danova-tech.com (Aruba): serve a spedire l'email di ogni richiesta
//   SMTP_UTENTE, SMTP_SERVER, MAIL_A  facoltativi: altra casella che spedisce, altro server, altro destinatario
//   REND_MAIL_A     facoltativo: chi riceve le email di Google e Bing (se manca MAIL_A, poi info@danova-tech.com)
//   IPINFO_TOKEN    facoltativo: posizione dei visitatori più precisa (ipinfo.io, piano gratuito)
// SUPABASE_DB_URL è già fornito da Supabase.

import postgres from "npm:postgres@3.4.4";
import nodemailer from "npm:nodemailer@6.9.16";

/* ======================= impostazioni ======================= */
/* i siti collegati: nome breve → dominio */
const SITI: Record<string, string> = { stand: "danovastand.com", costruzioni: "danovacostruzioni.it", tech: "danova-tech.com", newstand: "newstandsallestimenti.com" };
function sitoDi(x: unknown, req?: Request) {
  const s = String(x ?? "");
  if (SITI[s]) return s;
  try { // ripiego: dal dominio della pagina che manda il segnale
    const h = new URL(req?.headers.get("origin") || req?.headers.get("referer") || "").hostname.replace(/^www\./, "");
    for (const [k, d] of Object.entries(SITI)) if (h === d) return k;
  } catch { /* */ }
  return "stand";
}
const CFG = {
  origini: (Deno.env.get("DS_ORIGINI") || "https://danovastand.com,https://www.danovastand.com,https://danovacostruzioni.it,https://www.danovacostruzioni.it,https://danova-tech.com,https://www.danova-tech.com,https://newstandsallestimenti.com,https://www.newstandsallestimenti.com").split(",").map((s) => s.trim()),
  contatto: "info@danova-tech.com",
  segreto: Deno.env.get("DS_SEGRETO") || "",
  admin_password: Deno.env.get("ADMIN_PASSWORD") || "",
  admin_ore: 12,
  live_secondi: 45,
  conserva_mesi: 25,
};

/* ======================= database ======================= */
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, {
  prepare: false,
  max: 3,
  idle_timeout: 20,
  types: {
    int8: { to: 20, from: [20], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
    num: { to: 1700, from: [1700], serialize: (x: unknown) => String(x), parse: (x: string) => Number(x) },
  },
});
// le query sono scritte con "?" come nei PHP originali: le convertiamo in $1, $2…
function pg(q: string) { let i = 0; return q.replace(/\?/g, () => "$" + (++i)); }
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
async function righe(q: string, p: unknown[] = []): Promise<Row[]> { return await sql.unsafe(pg(q), p as never[]) as unknown as Row[]; }
async function riga(q: string, p: unknown[] = []): Promise<Row | null> { const r = await righe(q, p); return r[0] || null; }
async function val(q: string, p: unknown[] = []) { const r = await righe(q, p); if (!r[0]) return null; return Object.values(r[0])[0]; }
async function esegui(q: string, p: unknown[] = []) { const r = await sql.unsafe(pg(q), p as never[]); return r.count; }

/* ======================= utilità ======================= */
class Risposta { constructor(public dati: unknown, public codice = 200, public extra: Record<string, string> = {}) {} }
const json = (d: unknown, c = 200): never => { throw new Risposta(d, c); };
const errore = (msg: string, c = 400, campo = ""): never => json({ ok: false, errore: msg, campo }, c);
const ora = () => Math.floor(Date.now() / 1000);
function t(s: unknown, max = 200) {
  const x = String(s ?? "").replace(/[\x00-\x1F\x7F]+/g, " ").trim();
  return Array.from(x).slice(0, max).join("");
}
function h(s: unknown) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}
const email_ok = (e: string) => e.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
const pw_ok = (p: unknown) => typeof p === "string" && p.length >= 8 && p.length <= 200;
const isNum = (x: unknown) => x !== null && x !== "" && !isNaN(Number(x));
const num = (x: unknown) => isNum(x) ? Math.round(Number(x) * 100) / 100 : 0;
const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
async function sha256(s: string) { return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function hmac(chiave: string, s: string) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chiave), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(s)));
}
function token_nuovo() { const a = new Uint8Array(32); crypto.getRandomValues(a); return hex(a.buffer); }
function uguali(a: string, b: string) { if (a.length !== b.length) return false; let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i); return r === 0; }

/* date nel fuso di Roma */
function roma(ts: number) {
  const f = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", weekday: "short", hourCycle: "h23" });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ts * 1000))) p[x.type] = x.value;
  return p;
}
const giornoDi = (ts: number) => { const p = roma(ts); return `${p.year}-${p.month}-${p.day}`; };
const oraDi = (ts: number) => Number(roma(ts).hour);
const dowDi = (ts: number) => ({ Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 } as Record<string, number>)[roma(ts).weekday];
const dataOra = (ts: number) => { const p = roma(ts); return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`; };
const hhmm = (ts: number) => { const p = roma(ts); return `${p.hour}:${p.minute}`; };
const hhmmss = (ts: number) => { const p = roma(ts); return `${p.hour}:${p.minute}:${p.second}`; };
/* mezzanotte di Roma di un giorno "AAAA-MM-GG", in secondi */
function mezzanotte(g: string) {
  const [y, m, d] = g.split("-").map(Number);
  const u = Date.UTC(y, m - 1, d) / 1000;
  const p = roma(u);
  const off = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) / 1000 - u;
  return u - off;
}
function piuGiorni(g: string, n: number) {
  const [y, m, d] = g.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const diffGiorni = (a: string, b: string) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

function ipDi(req: Request) {
  const x = req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip") || "";
  return x.split(",")[0].trim();
}

/* massimo `max` azioni dello stesso tipo in `sec` secondi */
async function limite(tipo: string, chiave: string | number, max: number, sec: number) {
  const k = await sha256(tipo + "|" + chiave);
  if (Math.random() < 0.02) await esegui("DELETE FROM limiti_c WHERE ts < ?", [ora() - 86400]);
  const n = Number(await val("SELECT COUNT(*) FROM limiti_c WHERE k = ? AND ts > ?", [k, ora() - sec]));
  if (n >= max) return false;
  await esegui("INSERT INTO limiti_c (k, ts) VALUES (?, ?)", [k, ora()]);
  return true;
}

/* come limite(), ma conta senza registrare: il tentativo si registra con limite_segna() solo quando va a buon fine,
   così chi sbaglia qualche campo non resta bloccato */
async function limite_ok(tipo: string, chiave: string | number, max: number, sec: number) {
  if (String(chiave) === "") return true;
  const k = await sha256(tipo + "|" + chiave);
  return Number(await val("SELECT COUNT(*) FROM limiti_c WHERE k = ? AND ts > ?", [k, ora() - sec])) < max;
}
async function limite_segna(tipo: string, chiave: string | number) {
  if (String(chiave) === "") return;
  await esegui("INSERT INTO limiti_c (k, ts) VALUES (?, ?)", [await sha256(tipo + "|" + chiave), ora()]);
}
/* lavoro lento (email) dopo aver già risposto al cliente */
function in_background(p: Promise<unknown>) {
  const q = p.catch((e) => console.error("background: " + ((e as Error)?.message || e)));
  const er = (globalThis as unknown as { EdgeRuntime?: { waitUntil?: (x: Promise<unknown>) => void } }).EdgeRuntime;
  if (er && typeof er.waitUntil === "function") { er.waitUntil(q); return Promise.resolve(); }
  return q;
}
/* il CAP è obbligatorio per l'Italia; per i Paesi senza codice postale (es. Emirati) è facoltativo */
async function identifica(pdv: unknown, d: { email?: string; nome?: string; telefono?: string; cliente_id?: number | null; fonte: string }) {
  try {
    if (!/^[a-z0-9]{12,40}$/.test(String(pdv ?? "")) || (!d.email && !d.telefono)) return;
    const vid = await anonimo("v" + pdv), adesso = ora();
    await esegui(`INSERT INTO visitatori (id, primo, ultimo, sessioni, email, nome, telefono, cliente_id, fonte, identificato) VALUES (?,?,?,0,?,?,?,?,?,?)
      ON CONFLICT (id) DO UPDATE SET email = COALESCE(NULLIF(EXCLUDED.email, ''), visitatori.email), nome = COALESCE(NULLIF(EXCLUDED.nome, ''), visitatori.nome),
        telefono = COALESCE(NULLIF(EXCLUDED.telefono, ''), visitatori.telefono), cliente_id = COALESCE(EXCLUDED.cliente_id, visitatori.cliente_id),
        fonte = COALESCE(visitatori.fonte, EXCLUDED.fonte), identificato = COALESCE(visitatori.identificato, EXCLUDED.identificato)`,
      [vid, adesso, adesso, t(d.email, 190).toLowerCase() || null, t(d.nome, 160), t(d.telefono, 40), d.cliente_id ?? null, d.fonte, adesso]);
    await esegui("UPDATE sessioni SET visitatore_noto = 1 WHERE visitatore = ?", [vid]);
  } catch (e) { console.error("identifica: " + (e as Error).message); }
}

const rif_ok = (x: unknown) => { const r = String(x ?? "").toUpperCase().replace(/[^A-Z0-9]/g, ""); return /^[A-Z0-9]{4,8}$/.test(r) ? r : ""; };

function e_robot(ua: string) {
  return ua === "" || /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|phantom|selenium|puppeteer|playwright|python|curl|wget|httpclient|monitor|uptime|facebookexternalhit|bingpreview|gtmetrix/i.test(ua);
}
function dispositivo(ua: string, w: number): [string, string, string] {
  let d: string, b: string, o: string;
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) d = "Tablet";
  else if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone|Opera Mini/i.test(ua)) d = "Mobile";
  else d = (w > 0 && w < 768) ? "Mobile" : "Desktop";
  if (/Edg\//.test(ua)) b = "Edge"; else if (/OPR\/|Opera/.test(ua)) b = "Opera"; else if (/SamsungBrowser/.test(ua)) b = "Samsung Internet";
  else if (/Firefox|FxiOS/.test(ua)) b = "Firefox"; else if (/Chrome|CriOS/.test(ua)) b = "Chrome"; else if (/Safari/.test(ua)) b = "Safari"; else b = "Altro";
  if (/iPhone|iPad|iPod/.test(ua)) o = "iOS"; else if (/Android/.test(ua)) o = "Android"; else if (/Windows/.test(ua)) o = "Windows";
  else if (/Mac OS X|Macintosh/.test(ua)) o = "macOS"; else if (/CrOS/.test(ua)) o = "ChromeOS"; else if (/Linux/.test(ua)) o = "Linux"; else o = "Altro";
  return [d, b, o];
}
const ucfirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function provenienza(ref: string, utm: Row): [string, string, string] {
  let host = "";
  try { host = ref ? new URL(ref).hostname.toLowerCase() : ""; } catch { host = ""; }
  host = host.replace(/^(www\.|m\.|l\.|lm\.)/, "");
  const src = String(utm.s || "").toLowerCase(), med = String(utm.m || "").toLowerCase();
  if (utm.g) return ["Pubblicità", "Google Ads", host];
  if (utm.f) return ["Social", "Facebook / Instagram", host];
  if (med && /cpc|ppc|paid|ads/.test(med)) return ["Pubblicità", src ? ucfirst(src) : "Annunci", host];
  if (med === "email" || src === "newsletter") return ["Email", src ? ucfirst(src) : "Email", host];
  const mappa: Record<string, Record<string, string>> = {
    Ricerca: { "google.": "Google", "bing.": "Bing", "duckduckgo.": "DuckDuckGo", "yahoo.": "Yahoo", "ecosia.": "Ecosia", "yandex.": "Yandex", "baidu.": "Baidu",
      "qwant.": "Qwant", "seznam.": "Seznam", "naver.": "Naver", "brave.": "Brave Search", "startpage.": "Startpage" },
    AI: { "chatgpt.": "ChatGPT", "openai.": "ChatGPT", "perplexity.": "Perplexity", "claude.ai": "Claude", "gemini.google": "Gemini", "copilot.": "Copilot",
      "you.com": "You.com", "deepseek.": "DeepSeek", "mistral.ai": "Mistral", "grok.": "Grok", "meta.ai": "Meta AI" },
    Social: { "facebook.": "Facebook", "fb.": "Facebook", "instagram.": "Instagram", "linkedin.": "LinkedIn", "lnkd.in": "LinkedIn", "t.co": "X / Twitter",
      "twitter.": "X / Twitter", "x.com": "X / Twitter", "youtube.": "YouTube", "tiktok.": "TikTok", "pinterest.": "Pinterest", "reddit.": "Reddit",
      "whatsapp.": "WhatsApp", "telegram.": "Telegram", "threads.": "Threads" },
  };
  const rt = (k: string) => k.replace(/\.$/, "");
  if (src) for (const [c, m] of Object.entries(mappa)) for (const [k, n] of Object.entries(m)) if (src.includes(rt(k))) return [c, n, host];
  if (host === "") return src ? ["Campagne", ucfirst(src), ""] : ["Diretto", "Diretto", ""];
  for (const [c, m] of Object.entries(mappa)) for (const [k, n] of Object.entries(m)) {
    if (host.startsWith(k) || host.includes("." + k) || host === rt(k)) return [c, n, host];
  }
  if (/mail\.|outlook\.|webmail/.test(host)) return ["Email", host, host];
  return ["Altri siti", host, host];
}
const anonimo = (id: string) => hmac(CFG.segreto || "ds", id).then((x) => x.slice(0, 32));
const NOMI_PAESI = new Intl.DisplayNames(["it"], { type: "region" });

/* posizione approssimata dall'IP: più servizi in cascata, si tiene il risultato più preciso (città + CAP).
   L'IP non viene salvato: solo città, CAP, regione, paese, coordinate e provider. */
const geoCache = new Map<string, { t: number; g: Row }>();
const GEO_VUOTO: Row = { cc: "", paese: "", regione: "", citta: "", cap: "", lat: null, lon: null, isp: "", fonte: "" };
const numGeo = (x: unknown) => { const n = parseFloat(String(x ?? "")); return isFinite(n) && n !== 0 ? Math.round(n * 10000) / 10000 : null; };
type FonteGeo = { nome: string; url: (ip: string) => string; leggi: (d: any) => Row | null };
const IPINFO_TOKEN = Deno.env.get("IPINFO_TOKEN") || "";
const FONTI_GEO: FonteGeo[] = [
  ...(IPINFO_TOKEN ? [{ nome: "ipinfo", url: (ip: string) => `https://ipinfo.io/${ip}/json?token=${IPINFO_TOKEN}`,
    leggi: (d: any) => { if (!d || d.bogon || !d.country) return null; const [la, lo] = String(d.loc || "").split(",");
      return { cc: d.country, regione: d.region, citta: d.city, cap: d.postal, lat: numGeo(la), lon: numGeo(lo), isp: String(d.org || "").replace(/^AS\d+\s+/, "") }; } }] : []),
  { nome: "geojs", url: (ip) => `https://get.geojs.io/v1/ip/geo/${ip}.json`,
    leggi: (d) => d && d.country_code ? { cc: d.country_code, regione: d.region, citta: d.city, cap: "", lat: numGeo(d.latitude), lon: numGeo(d.longitude), isp: d.organization_name || d.organization } : null },
  { nome: "ipwho", url: (ip) => `https://ipwho.is/${ip}?lang=it`,
    leggi: (d) => d && d.success !== false && d.country_code ? { cc: d.country_code, regione: d.region, citta: d.city, cap: d.postal, lat: numGeo(d.latitude), lon: numGeo(d.longitude), isp: d.connection?.isp || d.connection?.org } : null },
  { nome: "freeipapi", url: (ip) => `https://freeipapi.com/api/json/${ip}`,
    leggi: (d) => d && d.countryCode && d.countryCode !== "-" ? { cc: d.countryCode, regione: d.regionName, citta: d.cityName, cap: d.zipCode, lat: numGeo(d.latitude), lon: numGeo(d.longitude), isp: d.asnOrganization || "" } : null },
  { nome: "ipapi", url: (ip) => `https://ipapi.co/${ip}/json/`,
    leggi: (d) => d && !d.error && d.country_code ? { cc: d.country_code, regione: d.region, citta: d.city, cap: d.postal, lat: numGeo(d.latitude), lon: numGeo(d.longitude), isp: d.org } : null },
];
const pulisciGeo = (x: unknown, n: number) => { const s = t(x, n); return s === "-" || /^(unknown|null|undefined)$/i.test(s) ? "" : s; };
async function chiediGeo(f: FonteGeo, ip: string): Promise<Row | null> {
  try {
    const r = await fetch(f.url(encodeURIComponent(ip)), { signal: AbortSignal.timeout(1800), headers: { accept: "application/json" } });
    if (!r.ok) return null;
    const g = f.leggi(await r.json()); if (!g) return null;
    return { cc: String(g.cc || "").toUpperCase().slice(0, 2), regione: pulisciGeo(g.regione, 80), citta: pulisciGeo(g.citta, 80),
      cap: pulisciGeo(g.cap, 12), lat: g.lat ?? null, lon: g.lon ?? null, isp: pulisciGeo(g.isp, 120), fonte: f.nome };
  } catch { return null; }
}
const puntiGeo = (g: Row | null) => !g ? -1 : (g.citta ? 4 : 0) + (g.cap ? 2 : 0) + (g.regione ? 1 : 0) + (g.lat != null ? 1 : 0);
async function geo(ip: string, req: Request): Promise<Row> {
  if (!ip || /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|::1|fc|fd)/i.test(ip)) return { ...GEO_VUOTO };
  const c = geoCache.get(ip);
  if (c && Date.now() - c.t < 6 * 3600e3) return c.g;
  // primo giro: la fonte principale; se manca la città (tipico degli IP mobili) chiediamo in parallelo alle altre
  let migliore: Row | null = await chiediGeo(FONTI_GEO[0], ip);
  if (!migliore || !migliore.citta || !migliore.cap) {
    const altri = await Promise.all(FONTI_GEO.slice(1).map((f) => chiediGeo(f, ip)));
    const tutti = [migliore, ...altri].filter((x): x is Row => !!x);
    // se più servizi concordano sulla stessa città, quella vince
    const voti = new Map<string, number>(); for (const x of tutti) if (x.citta) voti.set(x.citta.toLowerCase(), (voti.get(x.citta.toLowerCase()) || 0) + 1);
    tutti.sort((a, b) => (puntiGeo(b) + (voti.get(String(b.citta).toLowerCase()) || 0) * 3) - (puntiGeo(a) + (voti.get(String(a.citta).toLowerCase()) || 0) * 3));
    migliore = tutti[0] || null;
    if (migliore) { // completa i campi mancanti con quelli degli altri servizi che danno la stessa città/paese
      for (const x of tutti) {
        if (x === migliore || x.cc !== migliore.cc) continue;
        const stessa = !migliore.citta || !x.citta || x.citta.toLowerCase() === String(migliore.citta).toLowerCase();
        if (!stessa) continue;
        for (const k of ["citta", "cap", "regione", "isp"]) if (!migliore[k] && x[k]) migliore[k] = x[k];
        if (migliore.lat == null && x.lat != null) { migliore.lat = x.lat; migliore.lon = x.lon; }
      }
    }
  }
  const g: Row = { ...GEO_VUOTO, ...(migliore || {}) };
  if (!g.cc) g.cc = (req.headers.get("cf-ipcountry") || req.headers.get("x-country-code") || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 2);
  if (g.cc) { try { g.paese = NOMI_PAESI.of(g.cc) || g.cc; } catch { g.paese = g.cc; } }
  if (geoCache.size > 2000) geoCache.clear();
  geoCache.set(ip, { t: Date.now(), g });
  return g;
}
/* colonne nuove (CAP e fonte della posizione): aggiunte da sole al primo avvio */
let colonneGeoOk = false;
async function colonneGeo() {
  if (colonneGeoOk) return;
  try { await esegui(`ALTER TABLE sessioni ADD COLUMN IF NOT EXISTS cap text, ADD COLUMN IF NOT EXISTS geo_fonte text,
      ADD COLUMN IF NOT EXISTS gps_lat double precision, ADD COLUMN IF NOT EXISTS gps_lon double precision, ADD COLUMN IF NOT EXISTS gps_acc int,
      ADD COLUMN IF NOT EXISTS gps_indirizzo text, ADD COLUMN IF NOT EXISTS gps_citta text, ADD COLUMN IF NOT EXISTS gps_cap text, ADD COLUMN IF NOT EXISTS gps_ts bigint, ADD COLUMN IF NOT EXISTS consenso int, ADD COLUMN IF NOT EXISTS sito text`);
    await esegui("ALTER TABLE eventi ADD COLUMN IF NOT EXISTS sito text");
    await esegui("UPDATE sessioni SET sito = 'stand' WHERE sito IS NULL");
    await esegui("UPDATE eventi SET sito = 'stand' WHERE sito IS NULL");
    await esegui("CREATE INDEX IF NOT EXISTS i_s_sito ON sessioni (sito, giorno)");
    await esegui("CREATE INDEX IF NOT EXISTS i_e_sito ON eventi (sito, giorno)");
    colonneGeoOk = true; } catch (e) { console.error("colonne geo", e); }
}
/* da coordinate GPS a indirizzo (OpenStreetMap / Nominatim) */
async function indirizzoDa(lat: number, lon: number): Promise<Row> {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lon}&accept-language=it`,
      { signal: AbortSignal.timeout(3000), headers: { "User-Agent": "DanovaStandStatistiche/1.0 (info@danova-tech.com)", accept: "application/json" } });
    if (!r.ok) return {};
    const a = ((await r.json()) || {}).address || {};
    const citta = a.city || a.town || a.village || a.municipality || a.suburb || "";
    const prov = String(a["ISO3166-2-lvl6"] || "").split("-").pop() || "";
    const via = [a.road || a.pedestrian || a.hamlet || "", a.house_number || ""].filter(Boolean).join(" ");
    const zona = [a.postcode || "", citta].filter(Boolean).join(" ") + (prov && prov.length <= 3 ? ` (${prov})` : "");
    return { indirizzo: t([via, zona, a.country_code && a.country_code !== "it" ? String(a.country || "") : ""].filter(Boolean).join(", "), 200),
      citta: t(citta, 80), cap: t(a.postcode, 12), regione: t(a.state, 80), cc: String(a.country_code || "").toUpperCase().slice(0, 2) };
  } catch { return {}; }
}
/* statistiche dettagliate: arrivano solo da chi ha accettato il banner cookie (ds-live.js manda c: 1) */
const TIPI_DETTAGLIO = ["clic", "scelta", "sezione", "modulo", "carrello_tolto"];
const FUORI_ELENCHI = "('clic','scelta','sezione')"; // troppo numerosi per gli elenchi "ultime azioni": si vedono nella scheda persona
const TIPI_EVENTO = ["richiesta", "render", "whatsapp", "telefono", "email", "carrello", "checkout", "ordine", "registrazione", "iscrizione", "preventivo", "download", "esterno", "ricerca", "copia", "preferito", "aiuto", "consenso"];
const intOk = (x: unknown, max: number) => { const n = parseInt(String(x)); return isFinite(n) && n >= 0 ? Math.min(n, max) : null; };

async function statistiche(req: Request) {
  if (req.method !== "POST") return new Risposta(null, 405);
  const ua = req.headers.get("user-agent") || "";
  if (e_robot(ua)) return new Risposta(null, 204);
  let inp: Row;
  try { inp = JSON.parse((await req.text()).slice(0, 8192)); } catch { return new Risposta(null, 204); }
  if (!inp || typeof inp !== "object") return new Risposta(null, 204);
  const e = inp.e;
  if (!["pv", "hb", "bye", "ev", "pos"].includes(e)) return new Risposta(null, 204);
  if (!/^[a-z0-9]{12,40}$/.test(String(inp.v ?? "")) || !/^[a-z0-9]{12,40}$/.test(String(inp.s ?? ""))) return new Risposta(null, 204);
  const sid = await anonimo("s" + inp.s), vid = await anonimo("v" + inp.v);
  const adesso = ora();
  let percorso = t(inp.p ?? "/", 250); if (percorso === "" || percorso[0] !== "/") percorso = "/";
  const titolo = t(inp.t, 200);
  const sito = sitoDi(inp.si, req);
  await colonneGeo();
  try {
    if (e === "pos") { // posizione GPS concessa dal visitatore
      const la = parseFloat(inp.la), lo = parseFloat(inp.lo), ac = parseFloat(inp.ac);
      if (!isFinite(la) || !isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 || (la === 0 && lo === 0)) return new Risposta(null, 204);
      await colonneGeo();
      if (Math.random() < 0.02) await esegui("UPDATE sessioni SET gps_lat = NULL, gps_lon = NULL, gps_acc = NULL, gps_indirizzo = NULL WHERE gps_ts < ?", [adesso - 730 * 86400]); // si conservano 24 mesi
      const prima = await riga("SELECT gps_lat FROM sessioni WHERE id = ?", [sid]);
      if (!prima) return new Risposta(null, 204);
      const ind = await indirizzoDa(la, lo);
      const acc = isFinite(ac) ? Math.min(Math.round(ac), 100000) : null;
      await esegui("UPDATE sessioni SET gps_lat = ?, gps_lon = ?, gps_acc = ?, gps_indirizzo = ?, gps_citta = ?, gps_cap = ?, gps_ts = ? WHERE id = ?",
        [Math.round(la * 1e5) / 1e5, Math.round(lo * 1e5) / 1e5, acc, ind.indirizzo || null, ind.citta || null, ind.cap || null, adesso, sid]);
      if (prima.gps_lat == null) {
        const modo = inp.m === "modulo" ? "dal modulo indirizzo" : inp.m === "auto" ? "già autorizzata" : "dall'avviso";
        await esegui("INSERT INTO eventi (sessione, visitatore, ts, giorno, ora, tipo, dettaglio, percorso, titolo, sito) VALUES (?,?,?,?,?,?,?,?,?,?)",
          [sid, vid, adesso, giornoDi(adesso), oraDi(adesso), "posizione", t((ind.indirizzo || `${la}, ${lo}`) + (acc != null ? ` (± ${acc} m, ${modo})` : ""), 200), percorso, titolo, sito]);
        await esegui("UPDATE sessioni SET azioni = COALESCE(azioni,0) + 1 WHERE id = ?", [sid]);
      }
      return new Risposta(null, 204);
    }
    if (e === "ev") { // azione: clic WhatsApp, telefono, email, carrello…
      const tipo = String(inp.k || "");
      const dettagliato = TIPI_DETTAGLIO.includes(tipo);
      if (!TIPI_EVENTO.includes(tipo) && !dettagliato) return new Risposta(null, 204);
      if (dettagliato && inp.c !== 1) return new Risposta(null, 204); // senza consenso non si salva
      if (dettagliato && !await val("SELECT id FROM sessioni WHERE id = ?", [sid])) return new Risposta(null, 204);
      await esegui("INSERT INTO eventi (sessione, visitatore, ts, giorno, ora, tipo, dettaglio, percorso, titolo, sito) VALUES (?,?,?,?,?,?,?,?,?,?)",
        [sid, vid, adesso, giornoDi(adesso), oraDi(adesso), tipo, t(inp.x, 200), percorso, titolo, sito]);
      if (dettagliato) { await colonneGeo(); await esegui("UPDATE sessioni SET ultimo = ?, consenso = 1 WHERE id = ?", [adesso, sid]); }
      else await esegui("UPDATE sessioni SET azioni = COALESCE(azioni,0) + 1, ultimo = ? WHERE id = ?", [adesso, sid]);
      return new Risposta(null, 204);
    }
    if (e === "hb" || e === "bye") {
      if (e === "hb") await esegui("UPDATE sessioni SET ultimo = ?, pagina = ?, titolo = ?, chiuso = 0 WHERE id = ?", [adesso, percorso, titolo, sid]);
      else await esegui("UPDATE sessioni SET ultimo = ?, chiuso = 1 WHERE id = ? AND pagina = ?", [adesso, sid, percorso]);
      const sc = intOk(inp.sc, 100);
      await esegui(`UPDATE visualizzazioni SET scroll = GREATEST(COALESCE(scroll,0), ?), tempo = GREATEST(COALESCE(tempo,0), ? - ts)
        WHERE id = (SELECT MAX(id) FROM visualizzazioni WHERE sessione = ? AND percorso = ?)`, [sc ?? 0, adesso, sid, percorso]);
      return new Risposta(null, 204);
    }
    if (!await val("SELECT id FROM sessioni WHERE id = ?", [sid])) {
      const v = await riga("SELECT primo, sessioni FROM visitatori WHERE id = ?", [vid]);
      let n: number, ritorno: number;
      if (v) { n = Number(v.sessioni) + 1; await esegui("UPDATE visitatori SET ultimo = ?, sessioni = ? WHERE id = ?", [adesso, n, vid]); ritorno = 1; }
      else { n = Math.max(1, Math.min(9999, parseInt(inp.k) || 1)); await esegui("INSERT INTO visitatori (id, primo, ultimo, sessioni) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING", [vid, adesso, adesso, n]); ritorno = n > 1 ? 1 : 0; }
      const g = await geo(ipDi(req), req);
      await colonneGeo();
      const utm: Row = {}; if (inp.u && typeof inp.u === "object") for (const [k, x] of Object.entries(inp.u)) utm[k] = typeof x === "string" ? t(x, 80) : x;
      const rif = t(inp.r, 400);
      const [canale, sorgente, host] = provenienza(rif, utm);
      const [disp, browser, so] = dispositivo(ua, parseInt(inp.w) || 0);
      const lingua = String(inp.l ?? "").replace(/[^a-zA-Z-]/g, "").slice(0, 2).toLowerCase();
      const dim = (x: unknown) => /^\d{2,5}x\d{2,5}$/.test(String(x ?? "")) ? String(x) : "";
      const dpr = parseFloat(inp.dpr), mem = parseFloat(inp.mem);
      await esegui(`INSERT INTO sessioni (id, visitatore, inizio, ultimo, giorno, ora, dow, ritorno, n_visita, cc, paese, regione, citta, lat, lon,
        canale, sorgente, ref_host, campagna, ingresso, pagina, titolo, dispositivo, browser, so, lingua, pagine, chiuso,
        isp, fuso, schermo, finestra, dpr, touch, connessione, memoria, cpu, tema, lingue, riferimento, utm_sorgente, utm_mezzo, utm_termine, ua, azioni, modello, so_versione, visitatore_noto, cap, geo_fonte, sito)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,0,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,
          CASE WHEN EXISTS (SELECT 1 FROM visitatori WHERE id = ? AND identificato IS NOT NULL) THEN 1 ELSE 0 END, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
        [sid, vid, adesso, adesso, giornoDi(adesso), oraDi(adesso), dowDi(adesso), ritorno, n, g.cc, g.paese, g.regione, g.citta, g.lat, g.lon,
          canale, sorgente, host, t(utm.c, 120), percorso, percorso, titolo, disp, browser, so, lingua,
          g.isp, t(inp.tz, 60), dim(inp.sch), dim(inp.fin), isFinite(dpr) ? Math.min(dpr, 10) : null, inp.tc ? 1 : 0, t(inp.cn, 20),
          isFinite(mem) ? Math.min(mem, 64) : null, intOk(inp.cpu, 256), inp.dk ? "scuro" : "chiaro", t(inp.ls, 60), rif,
          t(utm.s, 80), t(utm.m, 80), t(utm.t, 120), t(ua, 300), t(inp.mo, 60), t(inp.ov, 30), vid, g.cap || null, g.fonte || null, sito]);
    }
    await esegui("INSERT INTO visualizzazioni (sessione, ts, giorno, ora, percorso, titolo, scroll, tempo) VALUES (?,?,?,?,?,?,0,0)", [sid, adesso, giornoDi(adesso), oraDi(adesso), percorso, titolo]);
    await esegui("UPDATE sessioni SET ultimo = ?, pagina = ?, titolo = ?, pagine = pagine + 1, chiuso = 0 WHERE id = ?", [adesso, percorso, titolo, sid]);
    if (CFG.conserva_mesi > 0 && Math.random() < 1 / 400) {
      const lim = piuGiorni(giornoDi(adesso), -Math.round(CFG.conserva_mesi * 30.44));
      await esegui("DELETE FROM visualizzazioni WHERE giorno < ?", [lim]);
      await esegui("DELETE FROM eventi WHERE giorno < ?", [lim]);
      await esegui("DELETE FROM sessioni WHERE giorno < ?", [lim]);
      await esegui("DELETE FROM visitatori WHERE ultimo < ?", [mezzanotte(lim)]);
    }
  } catch (x) { console.error("live: " + (x as Error).message); }
  return new Risposta(null, 204);
}

/* ======================= /admin : dashboard ======================= */
async function firma(scad: number) { return scad + "." + await hmac(CFG.segreto || "ds", "area|" + scad); }
async function autorizzato(req: Request) {
  const tk = req.headers.get("x-area-token") || new URL(req.url).searchParams.get("t") || "";
  const m = /^(\d+)\.([a-f0-9]{64})$/.exec(tk.trim());
  if (!m || Number(m[1]) < ora() || !CFG.segreto) return false;
  return uguali(await firma(Number(m[1])), tk.trim());
}
function csv(nome: string, intest: string[], dati: unknown[][]) {
  const cella = (v: unknown) => { const s = String(v ?? ""); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const corpo = "﻿" + [intest, ...dati].map((r) => r.map(cella).join(";")).join("\r\n") + "\r\n";
  return new Risposta(corpo, 200, { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${nome}"` });
}
const vir = (x: unknown) => (Number(x) || 0).toFixed(2).replace(".", ",");

async function admin(req: Request) {
  const url = new URL(req.url);
  const G = url.searchParams;
  const a = G.get("a") || "live";
  let inp: Row = {};
  if (req.method === "POST") { try { inp = JSON.parse(await req.text()) || {}; } catch { inp = {}; } }
  const ip = ipDi(req);

  if (a === "login") {
    if (!CFG.admin_password || !CFG.segreto) errore("Impostate prima i segreti ADMIN_PASSWORD e DS_SEGRETO in Supabase.", 500);
    if (!await limite("area_login", ip, 8, 900)) errore("Troppi tentativi. Riprovate tra 15 minuti.", 429);
    if (!uguali(String(inp.password ?? ""), CFG.admin_password)) { await new Promise((r) => setTimeout(r, 500)); errore("Password non corretta.", 401); }
    const scad = ora() + 3600 * CFG.admin_ore;
    return json({ ok: true, token: await firma(scad), scade: scad, siti: SITI });
  }
  if (a === "bing_auto") {   // GitHub Actions ogni mattina (strumenti/bing-giornaliero.py): si presenta con la stessa chiave API di Bing
    if (!BING_KEY || !uguali(String(inp.chiave ?? ""), BING_KEY)) errore("accesso", 401);
    const s_ = SITI[String(inp.sito ?? "")] ? String(inp.sito) : "stand";
    if (!await bingAcceso(s_)) json({ ok: true, n: 0, da: 0, totale: 0, metodo: "", esito: "Invio automatico spento dall'area privata" });
    json(await bingAutoGiro(s_, Math.min(Number(inp.quanti) || 100, 500), "automatico"));
  }
  if (a === "google_auto") {   // GitHub Actions ogni mattina (strumenti/google-giornaliero.py): stessa chiave di bing_auto
    if (!BING_KEY || !uguali(String(inp.chiave ?? ""), BING_KEY)) errore("accesso", 401);
    if (!GOOGLE_AUTO_SITI.includes(String(inp.sito ?? ""))) errore("Sito non previsto.", 400);
    return await googleAuto(String(inp.sito), inp);
  }
  if (a === "rend_auto") {   // GitHub Actions ogni mattina (strumenti/rendimento-giornaliero.py): stessa chiave di bing_auto
    if (!BING_KEY || !uguali(String(inp.chiave ?? ""), BING_KEY)) errore("accesso", 401);
    return await rendCron(String(inp.sito ?? ""), inp.ultimo === true);
  }
  if (a === "ics") return await calendarioIcs(G.get("k") || "", G.get("sito") || "");   // calendario dei lavori per il telefono (link con chiave fissa)
  if (!await autorizzato(req)) return json({ ok: false, errore: "accesso" }, 401);
  await colonneGeo();
  await tabellaRichieste();

  const g = (k: string, max = 190) => t(G.get(k) ?? inp[k] ?? "", max);
  const adesso = ora();
  const SITO = SITI[G.get("sito") || ""] ? String(G.get("sito")) : "";   // vuoto = tutti i siti
  const soloSito = (p: unknown[], alias = "s") => { if (!SITO) return ""; p.push(SITO); return ` AND ${alias}.sito = ?`; };

  /* ---------- filtri delle statistiche ---------- */
  const filtri = (p: unknown[], alias = "s") => {
    const w: string[] = [];
    if (SITO) { w.push(`${alias}.sito = ?`); p.push(SITO); }
    const mappa: Record<string, string> = { paese: "cc", canale: "canale", sorgente: "sorgente", dispositivo: "dispositivo", citta: "citta", browser: "browser", so: "so", lingua: "lingua" };
    for (const [k, col] of Object.entries(mappa)) { const v = G.get(k); if (v !== null && v !== "") { w.push(`${alias}.${col} = ?`); p.push(v); } }
    if (G.get("tipo") === "nuovi") w.push(`${alias}.ritorno = 0`);
    if (G.get("tipo") === "ritorno") w.push(`${alias}.ritorno = 1`);
    const ing = G.get("ingresso"); if (ing) { w.push(`${alias}.ingresso = ?`); p.push(ing); }
    const pag = G.get("pagina"); if (pag) { w.push(`${alias}.id IN (SELECT sessione FROM visualizzazioni WHERE percorso = ?)`); p.push(pag); }
    const reg = G.get("regione"); if (reg) { w.push(`${alias}.regione = ?`); p.push(reg); }
    const isp = G.get("isp"); if (isp) { w.push(`${alias}.isp = ?`); p.push(isp); }
    const az = G.get("azione"); if (az) { w.push(`${alias}.id IN (SELECT sessione FROM eventi WHERE tipo = ?)`); p.push(az); }
    if (G.get("noti") === "1") w.push(`${alias}.visitatore IN (SELECT id FROM visitatori WHERE identificato IS NOT NULL)`);
    if (G.get("noti") === "0") w.push(`${alias}.visitatore NOT IN (SELECT id FROM visitatori WHERE identificato IS NOT NULL)`);
    const pers = String(G.get("persona") || "").replace(/[^a-f0-9]/g, ""); if (pers.length >= 12) { w.push(`${alias}.visitatore LIKE ?`); p.push(pers + "%"); }
    return w.length ? " AND " + w.join(" AND ") : "";
  };
  const kpi = async (da: string, a_: string, senzaFiltri = false) => {
    const p: unknown[] = [da, a_]; const w = senzaFiltri ? soloSito(p) : filtri(p);
    const r = (await riga(`SELECT COUNT(*) sessioni, COUNT(DISTINCT s.visitatore) visitatori, COALESCE(SUM(s.ritorno),0) sess_ritorno,
      COUNT(DISTINCT CASE WHEN s.ritorno = 1 THEN s.visitatore END) vis_ritorno,
      COALESCE(SUM(CASE WHEN s.pagine <= 1 THEN 1 ELSE 0 END),0) rimbalzi, AVG(s.ultimo - s.inizio) durata, COALESCE(SUM(s.pagine),0) pagine
      FROM sessioni s WHERE s.giorno BETWEEN ? AND ?${w}`, p))!;
    const n = Number(r.sessioni);
    return { visitatori: Number(r.visitatori), sessioni: n, pagine: Number(r.pagine), nuovi: Number(r.visitatori) - Number(r.vis_ritorno), ritorno: Number(r.vis_ritorno),
      pagine_sessione: n ? Math.round(100 * Number(r.pagine) / n) / 100 : 0, durata: n ? Math.round(Number(r.durata)) : 0,
      rimbalzo: n ? Math.round(1000 * Number(r.rimbalzi) / n) / 10 : 0 };
  };
  const giorno_ok = (x: string | null, def: string) => /^\d{4}-\d{2}-\d{2}$/.test(String(x ?? "")) ? String(x) : def;

  if (a.startsWith("bing_rend") || a.startsWith("google_rend")) return await adminRendimento(a, inp, SITO || "stand");   // rendimento su Bing e Google (10/12/2026)
  if (a.startsWith("bing_")) return await adminBing(a, inp, SITO || "stand");
  if (a.startsWith("google_")) return await adminGoogle(a, inp, SITO || "stand");   // scheda Google: controllo indicizzazione   // scheda Bing: invio link a blocchi

  if (a === "live") {
    const live = await righe(`SELECT s.id, s.ritorno, s.n_visita, s.cc, s.paese, s.regione, s.citta, s.cap, s.gps_lat, s.gps_lon, s.gps_acc, s.gps_indirizzo, s.gps_citta, s.gps_cap, s.lat, s.lon, s.canale, s.sorgente, s.ingresso, s.pagina, s.titolo,
      s.dispositivo, s.browser, s.so, s.lingua, s.pagine, s.inizio, s.ultimo, s.modello, s.azioni, SUBSTR(s.visitatore, 1, 16) pid, v.nome, v.email, v.telefono
      FROM sessioni s LEFT JOIN visitatori v ON v.id = s.visitatore AND v.identificato IS NOT NULL WHERE s.ultimo >= ? AND s.chiuso = 0${SITO ? " AND s.sito = ?" : ""} ORDER BY s.inizio DESC LIMIT 500`, SITO ? [adesso - CFG.live_secondi, SITO] : [adesso - CFG.live_secondi]);
    for (const x of live) { x.id = String(x.id).slice(0, 12); x.durata = adesso - Number(x.inizio); }
    const rec = await righe(`SELECT inizio, ultimo FROM sessioni WHERE ultimo >= ?${SITO ? " AND sito = ?" : ""}`, SITO ? [adesso - 1900, SITO] : [adesso - 1900]);
    const serie = [];
    for (let i = 29; i >= 0; i--) {
      const fine = adesso - i * 60, ini = fine - 60; let n = 0;
      for (const r of rec) if (Number(r.inizio) <= fine && Number(r.ultimo) >= ini - 20) n++;
      serie.push({ t: hhmm(fine), n });
    }
    const oggi = giornoDi(adesso), ieri = giornoDi(adesso - 86400);
    const contaAzioni = async (g2: string) => { const m: Row = {}; for (const r of await righe(`SELECT tipo, COUNT(*) n FROM eventi WHERE giorno = ?${SITO ? " AND sito = ?" : ""} GROUP BY tipo`, SITO ? [g2, SITO] : [g2])) m[r.tipo] = Number(r.n); return m; };
    const ultimeAzioni = await righe(`SELECT e.ts, e.tipo, e.dettaglio, e.percorso, e.titolo, s.citta, s.paese, s.cc, s.dispositivo, SUBSTR(e.sessione, 1, 12) sid, v.nome
      FROM eventi e LEFT JOIN sessioni s ON s.id = e.sessione LEFT JOIN visitatori v ON v.id = e.visitatore AND v.identificato IS NOT NULL WHERE e.ts >= ? AND e.tipo NOT IN ${FUORI_ELENCHI}${SITO ? " AND e.sito = ?" : ""} ORDER BY e.ts DESC LIMIT 30`, SITO ? [adesso - 86400, SITO] : [adesso - 86400]);
    return json({ ok: true, ora: adesso, live, serie, oggi: await kpi(oggi, oggi, true), ieri: await kpi(ieri, ieri, true), tuo_ip: ip, geo: true,
      azioni_oggi: await contaAzioni(oggi), azioni_ieri: await contaAzioni(ieri), ultime_azioni: ultimeAzioni });
  }

  if (a === "storico" || a === "csv") {
    let a_ = giorno_ok(G.get("a_"), giornoDi(adesso));
    let da = giorno_ok(G.get("da"), piuGiorni(giornoDi(adesso), -29));
    if (da > a_) [da, a_] = [a_, da];
    if (a === "csv") {
      const p: unknown[] = [da, a_]; const w = filtri(p);
      const rs = await righe(`SELECT giorno, inizio, ultimo, ritorno, n_visita, paese, regione, citta, canale, sorgente, ref_host, campagna, ingresso, pagine,
        dispositivo, browser, so, lingua, isp, schermo, fuso, connessione, tema, azioni FROM sessioni s WHERE s.giorno BETWEEN ? AND ?${w} ORDER BY inizio`, p);
      return csv(`visite_${da}_${a_}.csv`, ["Giorno", "Ora inizio", "Durata (s)", "Tipo", "N. visita", "Paese", "Regione", "Città", "Canale", "Sorgente", "Sito di provenienza", "Campagna", "Pagina di ingresso", "Pagine viste", "Dispositivo", "Browser", "Sistema", "Lingua", "Provider", "Schermo", "Fuso orario", "Connessione", "Tema", "Azioni"],
        rs.map((r) => [r.giorno, hhmmss(Number(r.inizio)), Number(r.ultimo) - Number(r.inizio), r.ritorno ? "Di ritorno" : "Nuovo", r.n_visita, r.paese, r.regione, r.citta,
          r.canale, r.sorgente, r.ref_host, r.campagna, r.ingresso, r.pagine, r.dispositivo, r.browser, r.so, r.lingua, r.isp, r.schermo, r.fuso, r.connessione, r.tema, r.azioni]));
    }
    const giorni = diffGiorni(da, a_) + 1;
    const pda = piuGiorni(da, -giorni), pa = piuGiorni(da, -1);
    const out: Row = { ok: true, da, a: a_, giorni, kpi: await kpi(da, a_), prec: await kpi(pda, pa), prec_da: pda, prec_a: pa };
    const unita = giorni === 1 ? "ora" : (giorni > 92 ? "mese" : "giorno");
    const chiaveS = unita === "ora" ? "s.ora::text" : (unita === "mese" ? "SUBSTR(s.giorno, 1, 7)" : "s.giorno");
    const chiaveV = unita === "ora" ? "v.ora::text" : (unita === "mese" ? "SUBSTR(v.giorno, 1, 7)" : "v.giorno");
    let p: unknown[] = [da, a_]; let w = filtri(p);
    const S = await righe(`SELECT ${chiaveS} k, COUNT(*) sessioni, COUNT(DISTINCT s.visitatore) visitatori,
      COUNT(DISTINCT CASE WHEN s.ritorno = 0 THEN s.visitatore END) nuovi FROM sessioni s WHERE s.giorno BETWEEN ? AND ?${w} GROUP BY 1`, p);
    p = [da, a_]; w = filtri(p);
    const V = await righe(`SELECT ${chiaveV} k, COUNT(*) n FROM visualizzazioni v JOIN sessioni s ON s.id = v.sessione WHERE v.giorno BETWEEN ? AND ?${w} GROUP BY 1`, p);
    const idx: string[] = [];
    if (unita === "ora") for (let i = 0; i < 24; i++) idx.push(String(i));
    else if (unita === "mese") {
      let [y, m] = da.slice(0, 7).split("-").map(Number); const [ya, ma] = a_.slice(0, 7).split("-").map(Number);
      while (y < ya || (y === ya && m <= ma)) { idx.push(`${y}-${String(m).padStart(2, "0")}`); m++; if (m > 12) { m = 1; y++; } }
    } else for (let g2 = da; g2 <= a_; g2 = piuGiorni(g2, 1)) idx.push(g2);
    const mm: Record<string, Row> = {};
    for (const k of idx) mm[k] = { k, visitatori: 0, nuovi: 0, sessioni: 0, pagine: 0 };
    for (const r of S) { const k = String(r.k); if (mm[k]) { mm[k].visitatori = Number(r.visitatori); mm[k].nuovi = Number(r.nuovi); mm[k].sessioni = Number(r.sessioni); } }
    for (const r of V) { const k = String(r.k); if (mm[k]) mm[k].pagine = Number(r.n); }
    out.unita = unita; out.serie = Object.values(mm);
    const top = async (col: string, lim = 12, extra = "") => {
      const p2: unknown[] = [da, a_]; const w2 = filtri(p2);
      const extraCol = extra ? ", " + extra.replace(/^,\s*/, "") : "";
      return await righe(`SELECT ${col} k${extraCol}, COUNT(*) n, COUNT(DISTINCT s.visitatore) u FROM sessioni s WHERE s.giorno BETWEEN ? AND ?${w2} GROUP BY ${col}${extraCol} ORDER BY n DESC LIMIT ${lim}`, p2);
    };
    out.paesi = await top("s.cc", 50, ", s.paese");
    out.citta = await top("s.citta", 15, ", s.paese");
    out.canali = await top("s.canale", 10);
    out.sorgenti = await top("s.sorgente", 15, ", s.canale");
    out.dispositivi = await top("s.dispositivo", 5);
    out.browser = await top("s.browser", 8);
    out.so = await top("s.so", 8);
    out.lingue = await top("s.lingua", 10);
    out.ingressi = await top("s.ingresso", 15);
    p = [da, a_]; w = filtri(p);
    out.pagine = await righe(`SELECT v.percorso k, MAX(v.titolo) titolo, COUNT(*) n, COUNT(DISTINCT v.sessione) u FROM visualizzazioni v JOIN sessioni s ON s.id = v.sessione
      WHERE v.giorno BETWEEN ? AND ?${w} GROUP BY v.percorso ORDER BY n DESC LIMIT 25`, p);
    p = [da, a_]; w = filtri(p);
    out.mappa = await righe(`SELECT s.citta, s.paese, s.cc, ROUND(AVG(s.lat)::numeric, 2) lat, ROUND(AVG(s.lon)::numeric, 2) lon, COUNT(*) n, COUNT(DISTINCT s.visitatore) u
      FROM sessioni s WHERE s.giorno BETWEEN ? AND ? AND s.lat IS NOT NULL${w} GROUP BY s.citta, s.paese, s.cc ORDER BY n DESC LIMIT 600`, p);
    p = [da, a_]; w = filtri(p);
    out.orari = await righe(`SELECT s.dow d, s.ora h, COUNT(*) n FROM sessioni s WHERE s.giorno BETWEEN ? AND ?${w} GROUP BY s.dow, s.ora`, p);
    p = [da, a_]; w = filtri(p);
    const ult = await righe(`SELECT s.id, s.inizio, s.ultimo, s.ritorno, s.n_visita, s.cc, s.paese, s.regione, s.citta, s.cap, s.gps_lat, s.gps_lon, s.gps_acc, s.gps_indirizzo, s.gps_citta, s.gps_cap, s.canale, s.sorgente, s.ingresso, s.pagina, s.pagine, s.dispositivo, s.browser, s.so,
      s.modello, s.azioni, SUBSTR(s.visitatore, 1, 16) pid, v.nome, v.email
      FROM sessioni s LEFT JOIN visitatori v ON v.id = s.visitatore AND v.identificato IS NOT NULL WHERE s.giorno BETWEEN ? AND ?${w} ORDER BY s.inizio DESC LIMIT 300`, p);
    for (const x of ult) x.id = String(x.id).slice(0, 12);
    out.ultime = ult;
    // azioni (clic WhatsApp, telefono, email, carrello, ordini…) delle visite filtrate
    p = [da, a_]; w = filtri(p);
    out.azioni = await righe(`SELECT e.tipo k, COUNT(*) n, COUNT(DISTINCT e.sessione) u FROM eventi e JOIN sessioni s ON s.id = e.sessione
      WHERE e.giorno BETWEEN ? AND ?${w} GROUP BY e.tipo ORDER BY n DESC`, p);
    p = [pda, pa]; w = filtri(p);
    out.azioni_prec = await righe(`SELECT e.tipo k, COUNT(*) n FROM eventi e JOIN sessioni s ON s.id = e.sessione WHERE e.giorno BETWEEN ? AND ?${w} GROUP BY e.tipo`, p);
    p = [da, a_]; w = filtri(p);
    out.whatsapp_pagine = await righe(`SELECT e.percorso k, MAX(e.titolo) titolo, COUNT(*) n, COUNT(DISTINCT e.sessione) u FROM eventi e JOIN sessioni s ON s.id = e.sessione
      WHERE e.tipo = 'whatsapp' AND e.giorno BETWEEN ? AND ?${w} GROUP BY e.percorso ORDER BY n DESC LIMIT 20`, p);
    p = [da, a_]; w = filtri(p);
    out.azioni_ultime = await righe(`SELECT e.ts, e.tipo, e.dettaglio, e.percorso, e.titolo, s.citta, s.regione, s.paese, s.cc, s.dispositivo, s.sorgente, SUBSTR(e.sessione, 1, 12) sid,
      SUBSTR(e.visitatore, 1, 16) pid, v.nome FROM eventi e JOIN sessioni s ON s.id = e.sessione LEFT JOIN visitatori v ON v.id = e.visitatore AND v.identificato IS NOT NULL
      WHERE e.giorno BETWEEN ? AND ? AND e.tipo NOT IN ${FUORI_ELENCHI}${w} ORDER BY e.ts DESC LIMIT 300`, p);
    // comportamento dettagliato (solo visitatori con consenso): clic, scelte, sezioni lette, moduli
    const topDett = async (tipo: string, chiave: string, lim: number) => { const q: unknown[] = [tipo, da, a_]; const w2 = filtri(q);
      return await righe(`SELECT ${chiave} k, COUNT(*) n, COUNT(DISTINCT e.visitatore) u FROM eventi e JOIN sessioni s ON s.id = e.sessione
        WHERE e.tipo = ? AND e.giorno BETWEEN ? AND ?${w2} GROUP BY 1 ORDER BY n DESC LIMIT ${lim}`, q); };
    out.clic_top = await topDett("clic", "e.dettaglio", 30);
    out.scelte_top = await topDett("scelta", "e.dettaglio", 30);
    out.sezioni_top = await topDett("sezione", "e.dettaglio", 30);
    out.moduli = await topDett("modulo", "SPLIT_PART(e.dettaglio, ' · ', 1)", 40);
    out.tolti = await topDett("carrello_tolto", "e.dettaglio", 20);
    p = [da, a_]; w = filtri(p);
    out.ricerche = await righe(`SELECT LOWER(e.dettaglio) k, COUNT(*) n, COUNT(DISTINCT e.visitatore) u FROM eventi e JOIN sessioni s ON s.id = e.sessione
      WHERE e.tipo = 'ricerca' AND e.giorno BETWEEN ? AND ?${w} GROUP BY LOWER(e.dettaglio) ORDER BY n DESC LIMIT 20`, p);
    p = [da, a_]; w = filtri(p);
    out.prodotti = await righe(`SELECT x.percorso k, MAX(x.titolo) titolo, COUNT(*) n, COUNT(DISTINCT s.visitatore) u, ROUND(AVG(NULLIF(x.tempo,0))) tempo
      FROM visualizzazioni x JOIN sessioni s ON s.id = x.sessione WHERE x.giorno BETWEEN ? AND ?${w}
        AND (x.percorso ~ '(^|/)stand-[^/]+/{0,1}$' OR x.percorso ~ '/[^/]+-stand/{0,1}$' OR x.percorso LIKE '/render/%') GROUP BY x.percorso ORDER BY n DESC LIMIT 25`, p);
    p = [da, a_]; w = filtri(p);
    out.modelli = await righe(`SELECT COALESCE(NULLIF(s.modello, ''), s.so) k, COUNT(*) n, COUNT(DISTINCT s.visitatore) u FROM sessioni s WHERE s.giorno BETWEEN ? AND ?${w}
      GROUP BY 1 ORDER BY n DESC LIMIT 12`, p);
    p = [da, a_]; w = filtri(p);
    out.noti = (await riga(`SELECT COUNT(DISTINCT s.visitatore) FILTER (WHERE s.visitatore_noto = 1 OR s.visitatore IN (SELECT id FROM visitatori WHERE identificato IS NOT NULL)) noti,
      COUNT(DISTINCT s.visitatore) tutti FROM sessioni s WHERE s.giorno BETWEEN ? AND ?${w}`, p)) || {};
    out.regioni = await top("s.regione", 20, ", s.cc");
    out.schermi = await top("s.schermo", 12);
    out.isp = await top("s.isp", 15);
    out.fusi = await top("s.fuso", 10);
    out.connessioni = await top("s.connessione", 6);
    p = [da, a_]; w = filtri(p);
    out.scroll = (await riga(`SELECT ROUND(AVG(v.scroll)) scroll, ROUND(AVG(NULLIF(v.tempo,0))) tempo FROM visualizzazioni v JOIN sessioni s ON s.id = v.sessione
      WHERE v.giorno BETWEEN ? AND ?${w}`, p)) || {};
    return json(out);
  }

  /* ---------- persone: ogni visitatore con le sue visite (nome, telefono, email se ce li ha lasciati) ---------- */
  if (a === "persone") {
    let a_ = giorno_ok(G.get("a_"), giornoDi(adesso));
    let da = giorno_ok(G.get("da"), piuGiorni(giornoDi(adesso), -29));
    if (da > a_) [da, a_] = [a_, da];
    const p: unknown[] = [da, a_]; const w = filtri(p);
    const hv: string[] = [];
    const q = t(G.get("q") ?? "", 80);
    if (q) { hv.push(`(v.email ILIKE ? OR v.nome ILIKE ? OR v.telefono ILIKE ? OR STRING_AGG(DISTINCT s.citta, ' ') ILIKE ? OR STRING_AGG(DISTINCT s.isp, ' ') ILIKE ?
      OR EXISTS (SELECT 1 FROM eventi e WHERE e.visitatore = v.id AND e.dettaglio ILIKE ?))`); for (let i = 0; i < 6; i++) p.push("%" + q + "%"); }
    const minv = parseInt(G.get("min_visite") || "0"); if (minv > 1) { hv.push("COUNT(s.id) >= ?"); p.push(minv); }
    const ord: Record<string, string> = { recenti: "MAX(s.ultimo) DESC", visite: "COUNT(s.id) DESC", pagine: "SUM(s.pagine) DESC", tempo: "SUM(s.ultimo - s.inizio) DESC", azioni: "SUM(COALESCE(s.azioni,0)) DESC" };
    const r = await righe(`SELECT SUBSTR(v.id, 1, 16) pid, v.email, v.nome, v.telefono, v.fonte, v.identificato, v.primo, v.sessioni visite_totali,
        COUNT(s.id) visite, COALESCE(SUM(s.pagine),0) pagine, COALESCE(SUM(s.ultimo - s.inizio),0) tempo, MAX(s.ultimo) ultimo, MIN(s.inizio) inizio,
        COALESCE(SUM(s.azioni),0) azioni,
        (ARRAY_AGG(s.citta ORDER BY s.inizio DESC))[1] citta, (ARRAY_AGG(s.regione ORDER BY s.inizio DESC))[1] regione,
        (ARRAY_AGG(s.cc ORDER BY s.inizio DESC))[1] cc, (ARRAY_AGG(s.paese ORDER BY s.inizio DESC))[1] paese,
        (ARRAY_AGG(s.dispositivo ORDER BY s.inizio DESC))[1] dispositivo, (ARRAY_AGG(s.modello ORDER BY s.inizio DESC))[1] modello,
        (ARRAY_AGG(s.so ORDER BY s.inizio DESC))[1] so, (ARRAY_AGG(s.isp ORDER BY s.inizio DESC))[1] isp,
        (ARRAY_AGG(s.sorgente ORDER BY s.inizio ASC))[1] prima_sorgente, (ARRAY_AGG(s.canale ORDER BY s.inizio ASC))[1] primo_canale,
        (SELECT COUNT(*) FROM eventi e WHERE e.visitatore = v.id AND e.tipo = 'whatsapp') wa,
        (SELECT COUNT(*) FROM eventi e WHERE e.visitatore = v.id AND e.tipo = 'telefono') tel,
        (SELECT COUNT(*) FROM richieste r WHERE r.visitatore = v.id) richieste
      FROM visitatori v JOIN sessioni s ON s.visitatore = v.id
      WHERE s.giorno BETWEEN ? AND ?${w}
      GROUP BY v.id${hv.length ? " HAVING " + hv.join(" AND ") : ""}
      ORDER BY ${ord[G.get("ordina") || "recenti"] || ord.recenti} LIMIT 500`, p);
    const p2: unknown[] = [da, a_]; const w2 = filtri(p2);
    const tot = await riga(`SELECT COUNT(DISTINCT s.visitatore) tutti, COUNT(DISTINCT s.visitatore) FILTER (WHERE v.identificato IS NOT NULL) noti,
      COUNT(DISTINCT s.visitatore) FILTER (WHERE s.ritorno = 1) ritorno FROM sessioni s LEFT JOIN visitatori v ON v.id = s.visitatore WHERE s.giorno BETWEEN ? AND ?${w2}`, p2);
    return json({ ok: true, da, a: a_, persone: r, totali: tot });
  }

  if (a === "persona") {
    const pid = String(G.get("id") || "").replace(/[^a-f0-9]/g, "");
    if (pid.length < 12) return json({ ok: false }, 400);
    const v = await riga("SELECT * FROM visitatori WHERE id LIKE ? LIMIT 1", [pid + "%"]);
    if (!v) return json({ ok: false }, 404);
    const sess = await righe(`SELECT SUBSTR(id, 1, 12) id, inizio, ultimo, giorno, ritorno, n_visita, cc, paese, regione, citta, cap, lat, lon, gps_lat, gps_lon, gps_acc, gps_indirizzo, gps_citta, gps_cap, isp, canale, sorgente, ref_host, riferimento,
      campagna, utm_sorgente, utm_mezzo, utm_termine, ingresso, pagina, pagine, dispositivo, modello, browser, so, so_versione, schermo, finestra, dpr, touch, connessione,
      memoria, cpu, tema, lingua, lingue, fuso, azioni FROM sessioni WHERE visitatore = ? ORDER BY inizio DESC LIMIT 200`, [v.id]);
    const pagine = await righe(`SELECT SUBSTR(x.sessione, 1, 12) sid, x.ts, x.percorso, x.titolo, x.scroll, x.tempo FROM visualizzazioni x
      WHERE x.sessione IN (SELECT id FROM sessioni WHERE visitatore = ?) ORDER BY x.ts DESC LIMIT 1500`, [v.id]);
    const azioni = await righe("SELECT SUBSTR(sessione, 1, 12) sid, ts, tipo, dettaglio, percorso, titolo FROM eventi WHERE visitatore = ? ORDER BY ts DESC LIMIT 5000", [v.id]);
    const prodotti = await righe(`SELECT x.percorso k, MAX(x.titolo) titolo, COUNT(*) n, COALESCE(SUM(x.tempo),0) tempo, MAX(x.ts) ultimo FROM visualizzazioni x
      WHERE x.sessione IN (SELECT id FROM sessioni WHERE visitatore = ?) AND (x.percorso ~ '(^|/)stand-[^/]+/{0,1}$' OR x.percorso ~ '/[^/]+-stand/{0,1}$' OR x.percorso LIKE '/render/%')
      GROUP BY x.percorso ORDER BY n DESC, tempo DESC LIMIT 40`, [v.id]);
    const richieste = await righe(`SELECT id, creato, stato, oggetto, fiera, azienda, messaggio, valore FROM richieste
      WHERE visitatore = ?${v.email ? " OR LOWER(email) = ?" : ""} ORDER BY creato DESC LIMIT 50`, v.email ? [v.id, String(v.email).toLowerCase()] : [v.id]);
    const out: Row = { ...v, pid: String(v.id).slice(0, 16) }; delete out.id;
    return json({ ok: true, persona: out, sessioni: sess, pagine, azioni, prodotti, richieste, stati_nomi: STATI_R });
  }

  if (a === "csv_azioni") {
    let a_ = giorno_ok(G.get("a_"), giornoDi(adesso));
    let da = giorno_ok(G.get("da"), piuGiorni(giornoDi(adesso), -29));
    if (da > a_) [da, a_] = [a_, da];
    const p: unknown[] = [da, a_]; const w = filtri(p);
    const rs = await righe(`SELECT e.ts, e.tipo, e.dettaglio, e.percorso, e.titolo, s.citta, s.regione, s.paese, s.dispositivo, s.sorgente FROM eventi e
      JOIN sessioni s ON s.id = e.sessione WHERE e.giorno BETWEEN ? AND ?${w} ORDER BY e.ts`, p);
    return csv(`azioni_${da}_${a_}.csv`, ["Data e ora", "Azione", "Dettaglio", "Pagina", "Titolo pagina", "Città", "Regione", "Paese", "Dispositivo", "Arrivato da"],
      rs.map((r) => [dataOra(Number(r.ts)), r.tipo, r.dettaglio, r.percorso, r.titolo, r.citta, r.regione, r.paese, r.dispositivo, r.sorgente]));
  }

  if (a === "percorso") {
    const id = String(G.get("id") ?? "").replace(/[^a-f0-9]/g, "");
    if (id.length < 12) return json({ ok: false }, 400);
    const s = await riga("SELECT id, visitatore FROM sessioni WHERE id LIKE ? LIMIT 1", [id + "%"]);
    if (!s) return json({ ok: false }, 404);
    return json({ ok: true,
      persona: await riga("SELECT SUBSTR(id, 1, 16) pid, nome, email, telefono, fonte, identificato, primo, sessioni FROM visitatori WHERE id = ?", [s.visitatore]),
      sessione: await riga(`SELECT cc, ritorno, modello, so_versione, paese, regione, citta, cap, geo_fonte, lat, lon, gps_lat, gps_lon, gps_acc, gps_indirizzo, gps_citta, gps_ts, isp, fuso, schermo, finestra, dpr, touch, connessione, memoria, cpu, tema, lingue, lingua,
        riferimento, utm_sorgente, utm_mezzo, utm_termine, campagna, canale, sorgente, dispositivo, browser, so, ua, n_visita, inizio, ultimo FROM sessioni WHERE id = ?`, [s.id]),
      azioni: await righe("SELECT ts, tipo, dettaglio, percorso, titolo FROM eventi WHERE sessione = ? ORDER BY ts", [s.id]),
      pagine: await righe("SELECT ts, percorso, titolo, scroll, tempo FROM visualizzazioni WHERE sessione = ? ORDER BY ts", [s.id]),
      visite_precedenti: await righe("SELECT giorno, inizio, pagine, sorgente, ingresso FROM sessioni WHERE visitatore = ? AND id <> ? ORDER BY inizio DESC LIMIT 20", [s.visitatore, s.id]) });
  }

  /* ---------- richieste arrivate dai moduli del sito ---------- */
  const like = (q: string) => "%" + q + "%";
  switch (a) {
    case "richieste": {
      const st = g("stato") || "aperte";
      const w: string[] = []; let p: unknown[] = [];
      if (SITO) { w.push("sito = ?"); p.push(SITO); }
      if (st === "aperte") w.push("stato IN ('nuova','contattato','preventivo')"); else if (STATI_R[st]) { w.push("stato = ?"); p.push(st); }
      const q = g("q", 80);
      if (q !== "") { w.push("(nome ILIKE ? OR email ILIKE ? OR telefono ILIKE ? OR azienda ILIKE ? OR fiera ILIKE ? OR messaggio ILIKE ? OR oggetto ILIKE ? OR rif ILIKE ?)"); p = p.concat(Array(8).fill(like(q))); }
      const r = await righe(`SELECT r.*, SUBSTR(r.visitatore, 1, 16) pid,
          (SELECT COUNT(*) FROM sessioni s WHERE s.visitatore = r.visitatore) visite,
          (SELECT COALESCE(SUM(s.pagine),0) FROM sessioni s WHERE s.visitatore = r.visitatore) pagine_viste
        FROM richieste r${w.length ? " WHERE " + w.join(" AND ") : ""} ORDER BY r.creato DESC LIMIT 500`, p);
      for (const x of r) { delete x.visitatore; delete x.sessione; try { x.campi = JSON.parse(x.campi || "[]"); } catch { x.campi = []; } }
      const conta: Row = {};
      for (const x of await righe(`SELECT stato, COUNT(*) n FROM richieste${SITO ? " WHERE sito = ?" : ""} GROUP BY stato`, SITO ? [SITO] : [])) conta[x.stato] = Number(x.n);
      const oggi = giornoDi(adesso);
      const per = await riga(`SELECT COUNT(*) FILTER (WHERE creato >= ?) oggi, COUNT(*) FILTER (WHERE creato >= ?) d7, COUNT(*) FILTER (WHERE creato >= ?) d30,
        COALESCE(SUM(valore) FILTER (WHERE stato = 'acquisita'), 0) valore_acquisito FROM richieste${SITO ? " WHERE sito = ?" : ""}`,
        [mezzanotte(oggi), mezzanotte(piuGiorni(oggi, -6)), mezzanotte(piuGiorni(oggi, -29)), ...(SITO ? [SITO] : [])]);
      return json({ ok: true, richieste: r, conta, periodo: per, stati: STATI_R });
    }
    case "richiesta_salva": {
      const id = parseInt(g("id")) || 0;
      const st = STATI_R[inp.stato] ? inp.stato : "nuova";
      const valore = isNum(inp.valore) ? num(inp.valore) : null;
      await esegui(`UPDATE richieste SET stato = ?, note_admin = ?, valore = ?, aggiornato = ?,
        contattato = CASE WHEN ? <> 'nuova' THEN COALESCE(contattato, ?) ELSE contattato END WHERE id = ?`,
        [st, t(inp.note_admin, 4000), valore, adesso, st, adesso, id]);
      return json({ ok: true });
    }
    case "rif": { // codice "Rif." arrivato su WhatsApp: a chi corrisponde
      const r = rif_ok(g("rif"));
      if (!r) return json({ ok: false, errore: "Codice non valido" }, 400);
      const ev = await riga("SELECT SUBSTR(visitatore, 1, 16) pid, ts, percorso, titolo FROM eventi WHERE dettaglio ILIKE ? ORDER BY ts DESC LIMIT 1", ["%Rif. " + r + "%"]);
      const rq = await righe("SELECT id, nome, email, telefono, azienda, fiera, stato, creato, SUBSTR(visitatore, 1, 16) pid FROM richieste WHERE rif = ? ORDER BY creato DESC LIMIT 5", [r]);
      const pid = ev ? ev.pid : (rq.find((x) => x.pid)?.pid || null);
      const chi = pid ? await riga("SELECT nome, email, telefono FROM visitatori WHERE id LIKE ? LIMIT 1", [pid + "%"]) : null;
      return json({ ok: true, rif: r, pid, chi, evento: ev, richieste: rq });
    }
    case "csv_richieste": {
      const rr = await righe(`SELECT * FROM richieste${SITO ? " WHERE sito = ?" : ""} ORDER BY creato`, SITO ? [SITO] : []);
      return csv(`richieste_${SITO || "tutti"}_${giornoDi(adesso)}.csv`, ["Data", "Sito", "Stato", "Nome", "Azienda", "Email", "Telefono", "Fiera", "Quando vuole partire", "Messaggio", "Oggetto", "Altri campi", "Pagina", "Lingua", "Città", "Regione", "Paese", "Arrivato da", "Rif. WhatsApp", "Valore (€)", "Note interne"],
        rr.map((x) => {
          let altri = ""; try { altri = (JSON.parse(x.campi || "[]") as string[][]).map((c) => c[0] + ": " + c[1]).join(" | "); } catch { /* */ }
          return [dataOra(Number(x.creato)), SITI[x.sito] || x.sito || "", STATI_R[x.stato] || x.stato, x.nome, x.azienda, x.email, x.telefono, x.fiera, x.urgenza, x.messaggio, x.oggetto, altri,
            x.pagina, x.lingua, x.citta, x.regione, x.paese, x.sorgente, x.rif, x.valore != null ? vir(x.valore) : "", x.note_admin];
        }));
    }
  }
  if (/^(clienti|cliente_salva|cliente_elimina|lavoro_salva|lavoro_elimina|csv_lavori)$/.test(a)) { const r = await adminClienti(a, G, inp, SITO, adesso); if (r) return r; }
  return json({ ok: false, errore: "azione" }, 404);
}

/* ======================= clienti e lavori (scheda "Clienti & lavori") ======================= */
const STATI_C: Record<string, string> = { potenziale: "Potenziale", trattativa: "In trattativa", attivo: "Cliente", ex: "Non più attivo", perso: "Perso" };
const STATI_L: Record<string, string> = { preventivo: "Da confermare", confermato: "Confermato", produzione: "In produzione", montato: "Montato / in fiera", concluso: "Concluso", annullato: "Annullato" };
let tabellaClientiOk = false;
async function tabellaClienti() {
  if (tabellaClientiOk) return;
  await esegui(`CREATE TABLE IF NOT EXISTS clienti (
    id bigint generated by default as identity primary key, sito text default 'stand', creato bigint, aggiornato bigint,
    stato text default 'potenziale', nome text, referente text, email text, telefono text, citta text, piva text,
    settore text, fonte text, note text, richiesta bigint)`);
  await esegui(`CREATE TABLE IF NOT EXISTS lavori (
    id bigint generated by default as identity primary key, cliente bigint references clienti(id) on delete cascade,
    sito text default 'stand', creato bigint, aggiornato bigint, stato text default 'preventivo',
    titolo text, fiera text, luogo text, stand text, mq numeric(8,2),
    produzione smallint default 0, montaggio smallint default 1, smontaggio smallint default 1,
    prod_da text, prod_a text, mont_da text, mont_a text, evento_da text, evento_a text, smont_da text, smont_a text,
    valore numeric(12,2), note text)`);
  await esegui("ALTER TABLE clienti ENABLE ROW LEVEL SECURITY");
  await esegui("ALTER TABLE lavori ENABLE ROW LEVEL SECURITY");
  tabellaClientiOk = true;
}
const giornoOk = (x: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(x ?? "")) ? String(x) : null;
function periodo(da: unknown, a_: unknown): [string | null, string | null] {
  const d = giornoOk(da), a = giornoOk(a_);
  if (!d) return [a, a];
  if (!a || a < d) return [d, d];
  return [d, a];
}
async function chiaveIcs() { return (await hmac(CFG.segreto || "ds", "calendario-lavori")).slice(0, 32); }
async function calendarioIcs(k: string, sito: string) {
  if (!CFG.segreto || !uguali(k, await chiaveIcs())) return new Risposta({ ok: false, errore: "accesso" }, 401);
  await tabellaClienti();
  const p: unknown[] = []; let w = "l.stato <> 'annullato'";
  if (SITI[sito]) { w += " AND l.sito = ?"; p.push(sito); }
  const ll = await righe(`SELECT l.*, c.nome cliente_nome, c.referente, c.telefono FROM lavori l LEFT JOIN clienti c ON c.id = l.cliente WHERE ${w}`, p);
  const esc = (s: unknown) => String(s ?? "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const gg = (d: string) => d.replace(/-/g, "");
  const dopo = (d: string) => { const x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10).replace(/-/g, ""); };
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const ev: string[] = [];
  for (const l of ll) {
    const nome = [l.cliente_nome, l.fiera || l.titolo].filter(Boolean).join(" · ");
    const fasi: [string, string, string | null, string | null, boolean][] = [
      ["prod", "🏭 Produzione", l.prod_da, l.prod_a, !!Number(l.produzione)], ["mont", "🔧 Montaggio", l.mont_da, l.mont_a, !!Number(l.montaggio)],
      ["fiera", "🎪 Fiera", l.evento_da, l.evento_a, true], ["smont", "📦 Smontaggio", l.smont_da, l.smont_a, !!Number(l.smontaggio)],
    ];
    for (const [k_, et, da, a, attiva] of fasi) {
      if (!attiva || !da) continue;
      ev.push(["BEGIN:VEVENT", `UID:lavoro-${l.id}-${k_}@danova`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${gg(da)}`, `DTEND;VALUE=DATE:${dopo(a || da)}`,
        `SUMMARY:${esc(et + " — " + nome)}`, l.luogo || l.stand ? `LOCATION:${esc([l.luogo, l.stand ? "stand " + l.stand : ""].filter(Boolean).join(", "))}` : "",
        `DESCRIPTION:${esc([STATI_L[l.stato] || l.stato, l.referente ? "Referente: " + l.referente : "", l.telefono ? "Tel: " + l.telefono : "", l.mq ? l.mq + " mq" : "", l.note || ""].filter(Boolean).join("\n"))}`,
        "END:VEVENT"].filter(Boolean).join("\r\n"));
    }
  }
  const corpo = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Danova//Lavori//IT", "CALSCALE:GREGORIAN", "X-WR-CALNAME:Danova · Lavori", "X-PUBLISHED-TTL:PT1H", ...ev, "END:VCALENDAR"].join("\r\n") + "\r\n";
  return new Risposta(corpo, 200, { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="danova-lavori.ics"' });
}
async function adminClienti(a: string, G: URLSearchParams, inp: Row, SITO: string, adesso: number) {
  await tabellaClienti();
  const g = (k: string, max = 190) => t(G.get(k) ?? inp[k] ?? "", max);
  switch (a) {
    case "clienti": {
      const p = SITO ? [SITO] : [];
      const cc = await righe(`SELECT * FROM clienti${SITO ? " WHERE sito = ?" : ""} ORDER BY LOWER(nome)`, p);
      const ll = await righe(`SELECT * FROM lavori${SITO ? " WHERE sito = ?" : ""} ORDER BY COALESCE(mont_da, evento_da, prod_da, smont_da, '9999')`, p);
      return json({ ok: true, clienti: cc, lavori: ll, stati_c: STATI_C, stati_l: STATI_L, ics: `/functions/v1/ds/admin?a=ics&k=${await chiaveIcs()}${SITO ? "&sito=" + SITO : ""}` });
    }
    case "cliente_salva": {
      const id = parseInt(g("id")) || 0;
      const nome = t(inp.nome, 160);
      if (!nome) errore("Scrivete almeno il nome del cliente o dell'azienda.", 400, "nome");
      const v = [STATI_C[inp.stato] ? inp.stato : "potenziale", nome, t(inp.referente, 120), t(inp.email, 190), t(inp.telefono, 40), t(inp.citta, 120), t(inp.piva, 40), t(inp.settore, 120), t(inp.fonte, 120), t(inp.note, 6000)];
      if (id) {
        await esegui("UPDATE clienti SET stato=?, nome=?, referente=?, email=?, telefono=?, citta=?, piva=?, settore=?, fonte=?, note=?, aggiornato=? WHERE id=?", [...v, adesso, id]);
        return json({ ok: true, id });
      }
      const nuovo = await val("INSERT INTO clienti (stato, nome, referente, email, telefono, citta, piva, settore, fonte, note, sito, creato, aggiornato, richiesta) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id",
        [...v, SITI[inp.sito] ? inp.sito : (SITO || "stand"), adesso, adesso, parseInt(inp.richiesta) || null]);
      return json({ ok: true, id: nuovo });
    }
    case "cliente_elimina": {
      await esegui("DELETE FROM clienti WHERE id = ?", [parseInt(g("id")) || 0]);
      return json({ ok: true });
    }
    case "lavoro_salva": {
      const id = parseInt(g("id")) || 0;
      const cliente = parseInt(inp.cliente) || 0;
      const c = cliente ? await riga("SELECT id, sito FROM clienti WHERE id = ?", [cliente]) : null;
      if (!c) errore("Scegliete il cliente.", 400, "cliente");
      const [pd, pa] = periodo(inp.prod_da, inp.prod_a), [md, ma] = periodo(inp.mont_da, inp.mont_a), [ed, ea] = periodo(inp.evento_da, inp.evento_a), [sd, sa] = periodo(inp.smont_da, inp.smont_a);
      const v = [cliente, STATI_L[inp.stato] ? inp.stato : "preventivo", t(inp.titolo, 160), t(inp.fiera, 160), t(inp.luogo, 160), t(inp.stand, 80), isNum(inp.mq) ? num(inp.mq) : null,
        inp.produzione ? 1 : 0, inp.montaggio ? 1 : 0, inp.smontaggio ? 1 : 0, pd, pa, md, ma, ed, ea, sd, sa, isNum(inp.valore) ? num(inp.valore) : null, t(inp.note, 6000)];
      if (!v[2] && !v[3]) errore("Scrivete il nome della fiera o del lavoro.", 400, "fiera");
      const cols = "cliente=?, stato=?, titolo=?, fiera=?, luogo=?, stand=?, mq=?, produzione=?, montaggio=?, smontaggio=?, prod_da=?, prod_a=?, mont_da=?, mont_a=?, evento_da=?, evento_a=?, smont_da=?, smont_a=?, valore=?, note=?";
      if (id) {
        await esegui(`UPDATE lavori SET ${cols}, sito=?, aggiornato=? WHERE id=?`, [...v, c!.sito || "stand", adesso, id]);
        return json({ ok: true, id });
      }
      const nuovo = await val(`INSERT INTO lavori (cliente, stato, titolo, fiera, luogo, stand, mq, produzione, montaggio, smontaggio, prod_da, prod_a, mont_da, mont_a, evento_da, evento_a, smont_da, smont_a, valore, note, sito, creato, aggiornato)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, [...v, c!.sito || "stand", adesso, adesso]);
      // un cliente con un lavoro confermato diventa "Cliente"
      if (["confermato", "produzione", "montato", "concluso"].includes(String(v[1]))) await esegui("UPDATE clienti SET stato = 'attivo' WHERE id = ? AND stato IN ('potenziale','trattativa')", [cliente]);
      return json({ ok: true, id: nuovo });
    }
    case "lavoro_elimina": {
      await esegui("DELETE FROM lavori WHERE id = ?", [parseInt(g("id")) || 0]);
      return json({ ok: true });
    }
    case "csv_lavori": {
      const ll = await righe(`SELECT l.*, c.nome cliente_nome, c.referente, c.email, c.telefono FROM lavori l LEFT JOIN clienti c ON c.id = l.cliente${SITO ? " WHERE l.sito = ?" : ""} ORDER BY COALESCE(l.mont_da, l.evento_da, l.prod_da, '9999')`, SITO ? [SITO] : []);
      const it = (d: unknown) => d ? String(d).split("-").reverse().join("/") : "";
      const per = (s: string, d: unknown, a_: unknown) => s === "0" ? "" : d ? it(d) + (a_ && a_ !== d ? " → " + it(a_) : "") : "";
      return csv(`lavori_${SITO || "tutti"}_${giornoDi(adesso)}.csv`, ["Cliente", "Referente", "Telefono", "Email", "Fiera / lavoro", "Luogo", "Stand", "Mq", "Stato", "Produzione", "Montaggio", "Fiera (date)", "Smontaggio", "Valore (€)", "Note"],
        ll.map((x) => [x.cliente_nome, x.referente, x.telefono, x.email, [x.fiera, x.titolo].filter(Boolean).join(" — "), x.luogo, x.stand, x.mq != null ? vir(x.mq) : "", STATI_L[x.stato] || x.stato,
          per(String(x.produzione), x.prod_da, x.prod_a), per(String(x.montaggio), x.mont_da, x.mont_a), per("1", x.evento_da, x.evento_a), per(String(x.smontaggio), x.smont_da, x.smont_a),
          x.valore != null ? vir(x.valore) : "", x.note]));
    }
  }
  return null;
}

/* ======================= /richiesta : copia delle richieste dei moduli ======================= */
const STATI_R: Record<string, string> = { nuova: "Nuova", contattato: "Contattato", preventivo: "Preventivo inviato", acquisita: "Acquisita", persa: "Persa" };
/* ======================= Bing: invio dei link a blocchi (scheda "Bing" della dashboard) =======================
   Il pulsante prende i link da danovastand.com/private_area/bing-lista.txt (se manca: dalla sitemap del sito scelto),
   salta quelli già mandati e invia i successivi a Bing con la URL Submission API (SubmitUrlbatch).
   Serve il segreto BING_API_KEY (Bing Webmaster Tools → Impostazioni → API access → API key). */
const BING_KEY = Deno.env.get("BING_API_KEY") || "";
const BING = "https://ssl.bing.com/webmaster/api.svc/json/";
const BING_LISTA = "https://danovastand.com/private_area/bing-lista.txt";
let tabellaBingOk = false;
async function tabellaBing() {
  if (tabellaBingOk) return;
  await esegui("CREATE TABLE IF NOT EXISTS bing_inviati (sito text not null, url text not null, inviato bigint, primary key (sito, url))");
  await esegui("ALTER TABLE bing_inviati ENABLE ROW LEVEL SECURITY");
  tabellaBingOk = true;
}
function bingFiltra(testo: string, re: RegExp, dom: string) {
  const out: string[] = [], visti = new Set<string>();
  for (const m of testo.matchAll(re)) {
    const u = String(m[1] || m[0]).trim();
    try { if (new URL(u).hostname.replace(/^www\./, "") !== dom) continue; } catch { continue; }
    if (!visti.has(u)) { visti.add(u); out.push(u); }
  }
  return out;
}
async function bingLista(dom: string): Promise<[string[], string]> {
  const prova: [string, RegExp, string][] = [
    [BING_LISTA, /https?:\/\/[^\s<>"',;]+/g, "private_area/bing-lista.txt"],
    [`https://${dom}/sitemap.xml`, /<loc>\s*([^<\s]+)\s*<\/loc>/g, "sitemap.xml di " + dom],
  ];
  for (const [indirizzo, re, nome] of prova) {
    try {
      const r = await fetch(indirizzo + "?v=" + Date.now(), { headers: { "Cache-Control": "no-cache" } });
      if (!r.ok) continue;
      const lista = bingFiltra(await r.text(), re, dom);
      if (lista.length) return [lista, nome];
    } catch { /* provo la fonte successiva */ }
  }
  return [[], ""];
}
async function bingQuota(dom: string): Promise<{ giorno: number; mese: number } | null> {
  try {
    const r = await fetch(`${BING}GetUrlSubmissionQuota?apikey=${encodeURIComponent(BING_KEY)}&siteUrl=${encodeURIComponent("https://" + dom + "/")}`);
    const j = await r.json();
    const q = j?.d ?? j;
    if (!r.ok || q?.DailyQuota === undefined) return null;
    return { giorno: Number(q.DailyQuota) || 0, mese: Number(q.MonthlyQuota) || 0 };
  } catch { return null; }
}
async function adminBing(a: string, inp: Row, sito: string) {
  const dom = SITI[sito] || "danovastand.com";
  await tabellaBing();
  if (a === "bing_segna") {   // link già mandati a mano: li segno per non rimandarli
    const urls = bingFiltra(String(inp.testo ?? ""), /https?:\/\/[^\s<>"',;]+/g, dom).slice(0, 5000);
    for (const u of urls) await esegui("INSERT INTO bing_inviati (sito, url, inviato) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", [sito, u, ora()]);
    json({ ok: true, segnati: urls.length });
  }
  if (a === "bing_azzera") { const n = await esegui("DELETE FROM bing_inviati WHERE sito = ?", [sito]); json({ ok: true, cancellati: n }); }
  if (a === "bing_acceso") {   // pulsante Accendi / Spegni dell'invio automatico
    if (!BING_AUTO_SITI.includes(sito)) errore("L'invio automatico non è previsto per questo sito.", 400);
    await tabellaAuto();
    await esegui("INSERT INTO bing_opzioni (sito, acceso) VALUES (?, ?) ON CONFLICT (sito) DO UPDATE SET acceso = EXCLUDED.acceso", [sito, inp.acceso === true ? 1 : 0]);
    json({ ok: true, acceso: inp.acceso === true });
  }
  if (a === "bing_pagine") json({ ok: true, sito, pagine: await bingPagine(sito, dom) });
  if (a === "bing_reinvia") json(await bingReinvia(sito, dom, inp));
  if (a === "bing_auto_ora") json(await bingAutoGiro(sito, Math.min(Number(inp.quanti) || 100, 500), "a mano"));
  if (!BING_KEY) errore("Manca la chiave di Bing: in Supabase → Edge Functions → Secrets aggiungete BING_API_KEY (vedi GUIDA-SUPABASE.md).", 500);
  const [lista, fonte] = await bingLista(dom);
  const fatti = new Set((await righe("SELECT url FROM bing_inviati WHERE sito = ?", [sito])).map((r) => String(r.url)));
  const mancanti = lista.filter((u) => !fatti.has(u));
  let quota = await bingQuota(dom);
  let inviati: string[] = [];
  if (a === "bing_invia") {
    if (quota && quota.giorno < 1) errore("La quota di oggi su Bing è finita: riprovate domani.", 429);
    const quanti = Math.max(1, Math.min(Number(inp.quanti) || 100, 500, quota ? quota.giorno : 500));
    inviati = mancanti.slice(0, quanti);
    if (!inviati.length) errore(lista.length ? "Tutti i link della lista sono già stati inviati: mettete una lista nuova in private_area/bing-lista.txt." : "Lista vuota: non trovo né private_area/bing-lista.txt né la sitemap.", 400);
    const r = await fetch(`${BING}SubmitUrlbatch?apikey=${encodeURIComponent(BING_KEY)}`, {
      method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ siteUrl: `https://${dom}/`, urlList: inviati }),
    });
    const risposta = await r.text();
    if (!r.ok) { let m = risposta; try { const j = JSON.parse(risposta); m = j.Message || j.d?.Message || risposta; } catch { /* */ } errore("Bing ha rifiutato l'invio: " + t(m, 300), 502); }
    const adesso = ora();
    for (const u of inviati) await esegui("INSERT INTO bing_inviati (sito, url, inviato) VALUES (?, ?, ?) ON CONFLICT (sito, url) DO UPDATE SET inviato = EXCLUDED.inviato", [sito, u, adesso]);
    quota = await bingQuota(dom) ?? quota;
  }
  const storico = await righe("SELECT inviato, count(*)::int AS n FROM bing_inviati WHERE sito = ? GROUP BY inviato ORDER BY inviato DESC LIMIT 15", [sito]);
  const restano = mancanti.length - inviati.length;
  json({ ok: true, sito, dominio: dom, fonte, in_lista: lista.length, gia_inviati: lista.length - restano, restano, quota, inviati,
    prossimi: mancanti.slice(inviati.length, inviati.length + 10), storico, auto: await bingAutoStato(sito), reinvii: await bingReinvii(sito), indexnow: !!INDEXNOW[dom] });
}

/* ---------- Bing: reinvio di pagine già mandate, tutte le volte che si vuole ----------
   bing_pagine: tutte le pagine (lista + sitemap) con la data dell'ultimo invio.
   bing_reinvia: manda le pagine indicate (urls / testo) oppure, senza indicarle, le "quanti" della lista ferme da più tempo.
   Usa la quota "Invio URL" di Bing finché c'è; quello che avanza parte con IndexNow (che avvisa Bing senza quella quota). */
let tabellaReinviiOk = false;
async function tabellaReinvii() {
  if (tabellaReinviiOk) return;
  await esegui("CREATE TABLE IF NOT EXISTS bing_reinvii (sito text not null, inviato bigint not null, n int, metodo text, esito text, urls text)");
  await esegui("ALTER TABLE bing_reinvii ENABLE ROW LEVEL SECURITY");
  tabellaReinviiOk = true;
}
async function bingReinvii(sito: string) {
  await tabellaReinvii();
  const rr = await righe("SELECT inviato, n, metodo, esito, urls FROM bing_reinvii WHERE sito = ? ORDER BY inviato DESC LIMIT 15", [sito]);
  return rr.map((r) => ({ inviato: Number(r.inviato), n: Number(r.n), metodo: r.metodo || "", esito: r.esito || "", urls: String(r.urls || "").split("\n").filter(Boolean) }));
}
async function bingUltimi(sito: string): Promise<Map<string, number>> {   // indirizzo → data dell'ultimo invio, da qualunque pulsante
  await tabellaReinvii(); await tabellaAuto();
  const m = new Map<string, number>();
  const segna = (u: string, q: number) => { if (u && q > (m.get(u) || 0)) m.set(u, q); };
  for (const r of await righe("SELECT url, inviato FROM bing_inviati WHERE sito = ?", [sito])) segna(String(r.url), Number(r.inviato));
  for (const tab of ["bing_auto", "bing_reinvii"])
    for (const r of await righe(`SELECT inviato, urls FROM ${tab} WHERE sito = ? AND n > 0 ORDER BY inviato DESC LIMIT 200`, [sito]))
      for (const u of String(r.urls || "").split("\n")) segna(u, Number(r.inviato));
  return m;
}
async function bingPagine(sito: string, dom: string) {
  const [lista] = await bingLista(dom);
  const ultimi = await bingUltimi(sito);
  return [...new Set([...lista, ...await bingSitemap(dom)])].map((url) => ({ url, inviato: ultimi.get(url) || 0 }));
}
async function bingReinvia(sito: string, dom: string, inp: Row) {
  const [lista] = await bingLista(dom);
  let urls: string[];
  if (Array.isArray(inp.urls) || inp.testo) {
    const testo = (Array.isArray(inp.urls) ? inp.urls.map(String).join("\n") : "") + "\n" + String(inp.testo ?? "");
    urls = bingFiltra(testo, /https?:\/\/[^\s<>"',;]+/g, dom);
    if (!urls.length) errore("Nessun link valido di " + dom + ": scrivete gli indirizzi completi, con https://", 400);
    if (urls.length > 2000) errore("Troppi link in una volta: al massimo 2000.", 400);
  } else {
    const ultimi = await bingUltimi(sito);
    urls = [...lista].sort((x, y) => (ultimi.get(x) || 0) - (ultimi.get(y) || 0)).slice(0, Math.max(1, Math.min(Number(inp.quanti) || 100, 500)));
    if (!urls.length) errore("Lista vuota: non trovo né private_area/bing-lista.txt né la sitemap.", 400);
  }
  const quota = BING_KEY ? await bingQuota(dom) : null;
  const note: string[] = [];
  let conBing: string[] = [], conIndexNow: string[] = [];
  const blocco = BING_KEY ? urls.slice(0, Math.min(500, quota ? quota.giorno : 500)) : [];
  if (blocco.length) {
    try {
      const r = await fetch(`${BING}SubmitUrlbatch?apikey=${encodeURIComponent(BING_KEY)}`, {
        method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ siteUrl: `https://${dom}/`, urlList: blocco }),
      });
      const risposta = await r.text();
      if (r.ok) conBing = blocco;
      else { let m = risposta; try { const j = JSON.parse(risposta); m = j.Message || j.d?.Message || risposta; } catch { /* */ } note.push("Bing ha rifiutato: " + t(m, 200)); }
    } catch { note.push("Bing non raggiungibile"); }
  } else if (BING_KEY) note.push("Quota Bing di oggi finita");
  const resto = urls.slice(conBing.length), k = INDEXNOW[dom];
  if (resto.length && k) {
    try {
      const r = await fetch("https://api.indexnow.org/indexnow", {
        method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
        body: JSON.stringify({ host: dom, key: k, keyLocation: `https://${dom}/${k}.txt`, urlList: resto }),
      });
      if (r.ok) conIndexNow = resto; else note.push("IndexNow ha risposto " + r.status);
    } catch { note.push("IndexNow non raggiungibile"); }
  }
  const inviati = [...conBing, ...conIndexNow], esclusi = urls.length - inviati.length;
  if (esclusi) note.push(esclusi + " link non inviati");
  const metodo = [conBing.length ? conBing.length + " con Bing" : "", conIndexNow.length ? conIndexNow.length + " con IndexNow" : ""].filter(Boolean).join(" + ");
  const esito = note.join(" · "), adesso = ora();
  if (!inviati.length) return { ok: false, errore: esito || "Invio non riuscito" };
  await tabellaReinvii();
  await esegui("INSERT INTO bing_reinvii (sito, inviato, n, metodo, esito, urls) VALUES (?, ?, ?, ?, ?, ?)", [sito, adesso, inviati.length, metodo, esito, inviati.join("\n")]);
  const inLista = new Set(lista);   // quelli della lista mai mandati prima ora risultano inviati; le date dei vecchi invii restano
  for (const u of inviati) if (inLista.has(u)) await esegui("INSERT INTO bing_inviati (sito, url, inviato) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", [sito, u, adesso]);
  return { ok: true, n: inviati.length, metodo, esito, inviati };
}

/* ---------- Bing: invio automatico ogni mattina (GitHub Actions) o col pulsante "Manda ora il prossimo gruppo" ----------
   Gira su tutta la sitemap a blocchi: ogni volta i 100 indirizzi successivi, anche quelli già inviati;
   finita la sitemap riparte dall'inizio. Usa la quota "Invio URL" di Bing; se Bing rifiuta, ripiega su IndexNow.
   Ogni giro è salvato nella tabella bing_auto e si vede nella scheda Bing. */
const INDEXNOW: Record<string, string> = { "danovastand.com": "431f85a1f959c91d9e984e63689aa560" };
let tabellaAutoOk = false;
async function tabellaAuto() {
  if (tabellaAutoOk) return;
  await esegui("CREATE TABLE IF NOT EXISTS bing_auto (sito text not null, inviato bigint not null, da int, n int, totale int, metodo text, esito text, origine text, urls text)");
  await esegui("ALTER TABLE bing_auto ENABLE ROW LEVEL SECURITY");
  await esegui("CREATE TABLE IF NOT EXISTS bing_opzioni (sito text primary key, acceso int not null)");
  await esegui("ALTER TABLE bing_opzioni ENABLE ROW LEVEL SECURITY");
  tabellaAutoOk = true;
}
const BING_AUTO_SITI = ["stand", "costruzioni"];   // gli stessi siti di strumenti/bing-giornaliero.py
async function bingAcceso(sito: string) {   // acceso finché non si preme Spegni
  await tabellaAuto();
  const r = await riga("SELECT acceso FROM bing_opzioni WHERE sito = ?", [sito]);
  return !r || Number(r.acceso) === 1;
}
async function bingSitemap(dom: string): Promise<string[]> {
  try {
    const r = await fetch(`https://${dom}/sitemap.xml?v=${Date.now()}`, { headers: { "Cache-Control": "no-cache" } });
    if (r.ok) return bingFiltra(await r.text(), /<loc>\s*([^<\s]+)\s*<\/loc>/g, dom).filter((u) => !/\/(render|private_area)\//.test(u));
  } catch { /* sitemap non raggiungibile */ }
  return [];
}
async function bingAutoGiro(sito: string, quanti: number, origine: string) {
  const dom = SITI[sito] || "danovastand.com";
  await tabellaAuto();
  const lista = await bingSitemap(dom);
  if (!lista.length) errore("Non riesco a leggere la sitemap di " + dom + ".", 502);
  const ult = await riga("SELECT da, n FROM bing_auto WHERE sito = ? AND n > 0 ORDER BY inviato DESC LIMIT 1", [sito]);
  const da = ult ? (Number(ult.da) + Number(ult.n)) % lista.length : 0;
  const quota = BING_KEY ? await bingQuota(dom) : null;
  const quotaFinita = !!quota && quota.giorno < 1;   // quota finita: se il sito ha la chiave IndexNow il giro parte lo stesso
  const n = Math.max(0, Math.min(quanti, lista.length, quota && !(quotaFinita && INDEXNOW[dom]) ? quota.giorno : quanti));
  const gruppo = Array.from({ length: n }, (_, i) => lista[(da + i) % lista.length]);
  let metodo = "", esito = "";
  if (!n) esito = "Quota Bing di oggi già finita: riprovo domani";
  else {
    if (quotaFinita) esito = "Quota Bing di oggi finita";
    else if (BING_KEY) {
      try {
        const r = await fetch(`${BING}SubmitUrlbatch?apikey=${encodeURIComponent(BING_KEY)}`, {
          method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify({ siteUrl: `https://${dom}/`, urlList: gruppo }),
        });
        const risposta = await r.text();
        if (r.ok) { metodo = "Bing"; esito = "ok"; }
        else { let m = risposta; try { const j = JSON.parse(risposta); m = j.Message || j.d?.Message || risposta; } catch { /* */ } esito = "Bing ha rifiutato: " + t(m, 200); }
      } catch (e) { esito = "Bing non raggiungibile: " + t(String(e), 150); }
    }
    if (!metodo && INDEXNOW[dom]) {
      try {
        const k = INDEXNOW[dom];
        const r = await fetch("https://api.indexnow.org/indexnow", {
          method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify({ host: dom, key: k, keyLocation: `https://${dom}/${k}.txt`, urlList: gruppo }),
        });
        if (r.ok) { metodo = "IndexNow"; esito = esito ? esito + " → inviati con IndexNow" : "ok"; }
        else esito = (esito ? esito + " · " : "") + "IndexNow ha risposto " + r.status;
      } catch (e) { esito = (esito ? esito + " · " : "") + "IndexNow non raggiungibile: " + t(String(e), 100); }
    }
  }
  const fatti = metodo ? n : 0;   // se l'invio fallisce il prossimo giro riparte dallo stesso punto
  await esegui("INSERT INTO bing_auto (sito, inviato, da, n, totale, metodo, esito, origine, urls) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    [sito, ora(), da, fatti, lista.length, metodo, esito, origine, gruppo.join("\n")]);
  return { ok: !!metodo, errore: metodo ? "" : esito, da, n: fatti, totale: lista.length, metodo, esito, inviati: metodo ? gruppo : [] };
}
async function bingAutoStato(sito: string) {
  await tabellaAuto();
  const giri = await righe("SELECT inviato, da, n, totale, metodo, esito, origine, urls FROM bing_auto WHERE sito = ? ORDER BY inviato DESC LIMIT 20", [sito]);
  const ok = giri.find((g) => Number(g.n) > 0);
  const totale = giri.length ? Number(giri[0].totale) || 0 : 0;
  return {
    previsto: BING_AUTO_SITI.includes(sito), acceso: await bingAcceso(sito),
    totale, prossimo: ok && totale ? (Number(ok.da) + Number(ok.n)) % totale : 0,
    giri: giri.map((g) => ({ inviato: Number(g.inviato), da: Number(g.da), n: Number(g.n), totale: Number(g.totale), metodo: g.metodo || "",
      esito: g.esito || "", origine: g.origine || "", urls: String(g.urls || "").split("\n").filter(Boolean) })),
  };
}

/* ======================= Google Search Console: controllo indicizzazione (scheda "Google" della dashboard) =======================
   Legge la sitemap del sito scelto, controlla ogni pagina con l'API "Controllo URL" di Search Console (solo lettura:
   Google non permette di chiedere l'indicizzazione via API) e tiene l'elenco delle pagine non ancora su Google.
   Serve il segreto GOOGLE_SA_JSON = il file JSON della chiave di un account di servizio Google Cloud,
   aggiunto come Proprietario della proprietà in Search Console (vedi GUIDA-SUPABASE.md). */
const GSA: Row | null = (() => { try { return JSON.parse(Deno.env.get("GOOGLE_SA_JSON") || "null"); } catch { return null; } })();
let gTok = { t: "", scad: 0 };
const gProp: Record<string, string> = {};
function b64u(x: ArrayBuffer | string) {
  const by = typeof x === "string" ? new TextEncoder().encode(x) : new Uint8Array(x);
  let s = ""; for (const c of by) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function googleToken() {
  if (gTok.t && gTok.scad > ora() + 120) return gTok.t;
  if (!GSA?.private_key || !GSA?.client_email) errore("Manca la chiave di Google: in Supabase → Edge Functions → Secrets aggiungete GOOGLE_SA_JSON (vedi GUIDA-SUPABASE.md).", 500);
  const pem = String(GSA!.private_key).replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const chiave = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const adesso = ora();
  const corpo = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" })) + "." + b64u(JSON.stringify({
    iss: GSA!.client_email, scope: "https://www.googleapis.com/auth/webmasters", aud: "https://oauth2.googleapis.com/token", iat: adesso, exp: adesso + 3600 }));
  const sig = b64u(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", chiave, new TextEncoder().encode(corpo)));
  const r = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: corpo + "." + sig }) });
  const j = await r.json().catch(() => ({}));
  if (!j.access_token) errore("Google non accetta la chiave dell'account di servizio: " + t(j.error_description || j.error || r.status, 200), 502);
  gTok = { t: j.access_token, scad: adesso + (Number(j.expires_in) || 3600) };
  return gTok.t;
}
async function googleApi(metodo: string, indirizzo: string, corpo?: unknown) {
  const r = await fetch(indirizzo, { method: metodo, headers: { Authorization: "Bearer " + await googleToken(), ...(corpo ? { "Content-Type": "application/json" } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const testo = await r.text(); let j: Row = {}; try { j = testo ? JSON.parse(testo) : {}; } catch { /* */ }
  return { ok: r.ok, codice: r.status, j, msg: t(j?.error?.message || testo || r.status, 300) };
}
async function googleProprieta(dom: string) {
  if (gProp[dom]) return gProp[dom];
  const r = await googleApi("GET", "https://www.googleapis.com/webmasters/v3/sites");
  if (!r.ok) errore("Search Console non risponde: " + r.msg + " (avete attivato la Google Search Console API nel progetto Google Cloud?)", 502);
  const siti = (r.j.siteEntry || []).map((s: Row) => String(s.siteUrl));
  const p = [`sc-domain:${dom}`, `https://${dom}/`, `https://www.${dom}/`, `http://${dom}/`].find((c) => siti.includes(c));
  if (!p) errore(`L'account di servizio ${GSA?.client_email} non vede ${dom}: in Search Console → Impostazioni → Utenti e autorizzazioni aggiungetelo come Proprietario.`, 403);
  return gProp[dom] = p!;
}
let tabellaGoogleOk = false;
async function tabellaGoogle() {
  if (tabellaGoogleOk) return;
  await esegui("CREATE TABLE IF NOT EXISTS google_indice (sito text not null, url text not null, verdetto text, stato text, ultimo_crawl bigint, controllato bigint, primary key (sito, url))");
  await esegui("ALTER TABLE google_indice ENABLE ROW LEVEL SECURITY");
  await esegui("CREATE TABLE IF NOT EXISTS google_richieste (sito text not null, url text not null, fatta bigint not null, primary key (sito, url))");
  await esegui("ALTER TABLE google_richieste ENABLE ROW LEVEL SECURITY");
  await esegui("CREATE TABLE IF NOT EXISTS google_opzioni (sito text primary key, acceso int not null default 1, ultimo bigint, esito text)");
  await esegui("ALTER TABLE google_opzioni ENABLE ROW LEVEL SECURITY");
  tabellaGoogleOk = true;
}
async function sitemapDi(dom: string) {
  try {
    const r = await fetch(`https://${dom}/sitemap.xml?v=${Date.now()}`, { headers: { "Cache-Control": "no-cache" } });
    if (r.ok) return bingFiltra(await r.text(), /<loc>\s*([^<\s]+)\s*<\/loc>/g, dom);
  } catch { /* */ }
  return [] as string[];
}
/* ---------- Google: ogni mattina controllo + sitemap, e le 11 pagine del giorno da far indicizzare a mano ---------- */
const GOOGLE_AUTO_SITI = ["stand", "costruzioni"];   // gli stessi siti di strumenti/google-giornaliero.py
const GOOGLE_AL_GIORNO = 11;
// pagine per cui chiedere l'indicizzazione non serve: prima va risolto il motivo
const GOOGLE_INUTILE = /noindex|404|robots|reindirizzament|redirect|duplicat|canonic|alternativ|non autorizzat|vietat|\b(401|403|4xx|5xx)\b/i;
async function googleAuto(sito: string, inp: Row) {
  await tabellaGoogle();
  const o = await riga("SELECT acceso FROM google_opzioni WHERE sito = ?", [sito]);
  if (o && Number(o.acceso) !== 1) json({ ok: true, spento: true, controllati: 0 });
  try { await adminGoogle(inp.passo === "sitemap" ? "google_sitemap" : "google_controlla", { quanti: 30 }, sito); }
  catch (e) {   // json() ed errore() arrivano qui: salvo l'esito per la scheda Google
    if (!(e instanceof Risposta)) throw e;
    const d = e.dati as Row;
    await esegui("INSERT INTO google_opzioni (sito, acceso, ultimo, esito) VALUES (?, 1, ?, ?) ON CONFLICT (sito) DO UPDATE SET ultimo = EXCLUDED.ultimo, esito = EXCLUDED.esito",
      [sito, ora(), t(d.ok ? d.fermato || "ok" : d.errore, 300)]);
    throw d.ok ? new Risposta({ ok: true, controllati: d.controllati, fermato: d.fermato, mai: d.mai, non_indicizzate: d.non_indicizzate }) : e;
  }
}
async function googleOggi(sito: string, non: Row[]) {   // fatte oggi + le prossime fino a 11; le non fatte restano per domani
  const adesso = ora(), oggi = giornoDi(adesso);
  const fatte = new Map((await righe("SELECT url, fatta FROM google_richieste WHERE sito = ?", [sito])).map((r) => [String(r.url), Number(r.fatta)]));
  const diOggi = [...fatte].filter(([, f]) => giornoDi(f) === oggi).sort((x, y) => x[1] - y[1]).map(([url]) => ({ url, fatta: true, stato: "" }));
  // mai chieste prima (quelle con l'indirizzo più corto: le più importanti), poi quelle chieste da più tempo, dopo almeno 7 giorni
  const coda = non.filter((r) => !GOOGLE_INUTILE.test(String(r.stato)) && (fatte.get(r.url) || 0) < adesso - 7 * 86400)
    .sort((x, y) => (fatte.get(x.url) || 0) - (fatte.get(y.url) || 0) || String(x.url).length - String(y.url).length || String(x.url).localeCompare(String(y.url)));
  const o = await riga("SELECT acceso, ultimo, esito FROM google_opzioni WHERE sito = ?", [sito]);
  return { previsto: GOOGLE_AUTO_SITI.includes(sito), acceso: !o || Number(o.acceso) === 1, ultimo: Number(o?.ultimo) || 0, esito: o?.esito || "", in_coda: coda.length,
    pagine: [...diOggi, ...coda.slice(0, Math.max(0, GOOGLE_AL_GIORNO - diOggi.length)).map((r) => ({ url: r.url, fatta: false, stato: r.stato }))] };
}
async function adminGoogle(a: string, inp: Row, sito: string) {
  const dom = SITI[sito] || "danovastand.com";
  await tabellaGoogle();
  if (a === "google_acceso") {
    if (!GOOGLE_AUTO_SITI.includes(sito)) errore("L'automatico non è previsto per questo sito.", 400);
    await esegui("INSERT INTO google_opzioni (sito, acceso) VALUES (?, ?) ON CONFLICT (sito) DO UPDATE SET acceso = EXCLUDED.acceso", [sito, inp.acceso === true ? 1 : 0]);
    json({ ok: true });
  }
  if (a === "google_fatta") {
    const [u] = bingFiltra(String(inp.url ?? ""), /https?:\/\/\S+/g, dom);
    if (!u) errore("Link non valido.", 400);
    if (inp.fatta === true) await esegui("INSERT INTO google_richieste (sito, url, fatta) VALUES (?, ?, ?) ON CONFLICT (sito, url) DO UPDATE SET fatta = EXCLUDED.fatta", [sito, u, ora()]);
    else await esegui("DELETE FROM google_richieste WHERE sito = ? AND url = ?", [sito, u]);
    json({ ok: true });
  }
  const configurato = !!(GSA?.private_key && GSA?.client_email);
  const prop = configurato ? await googleProprieta(dom) : "";
  const adesso = ora();
  let messaggio = "";
  if (a === "google_sitemap") {
    const r = await googleApi("PUT", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(prop)}/sitemaps/${encodeURIComponent(`https://${dom}/sitemap.xml`)}`);
    if (!r.ok) errore("Google ha rifiutato la sitemap: " + r.msg, 502);
    messaggio = "Sitemap reinviata a Google.";
  }
  const lista = await sitemapDi(dom);
  const dati = new Map((await righe("SELECT url, verdetto, stato, ultimo_crawl, controllato FROM google_indice WHERE sito = ?", [sito])).map((r) => [String(r.url), r]));
  let controllati = 0, fermato = "";
  if (a === "google_controlla") {
    if (!configurato) await googleToken();   // mostra l'errore "manca la chiave"
    const quanti = Math.max(1, Math.min(Number(inp.quanti) || 30, 60));
    // prima le pagine mai controllate, poi quelle non indicizzate controllate da più tempo, poi le indicizzate dopo 14 giorni
    const coda = lista.map((u) => ({ u, d: dati.get(u) }))
      .filter((x) => !x.d || (x.d.verdetto !== "PASS" ? Number(x.d.controllato) < adesso - 20 * 3600 : Number(x.d.controllato) < adesso - 14 * 86400))
      .sort((x, y) => (x.d ? 1 : 0) - (y.d ? 1 : 0) || (x.d?.verdetto === "PASS" ? 1 : 0) - (y.d?.verdetto === "PASS" ? 1 : 0) || Number(x.d?.controllato || 0) - Number(y.d?.controllato || 0))
      .slice(0, quanti).map((x) => x.u);
    ({ controllati, fermato } = await googleIspeziona(sito, prop, coda, dati));   // segna anche le pagine uscite da Google
  }
  const righeL = lista.map((u) => dati.get(u)).filter(Boolean) as Row[];
  const indicizzate = righeL.filter((r) => r.verdetto === "PASS").length;
  const non = righeL.filter((r) => r.verdetto !== "PASS").sort((x, y) => String(x.stato).localeCompare(String(y.stato)) || String(x.url).localeCompare(String(y.url)));
  const motivi: Record<string, number> = {}; for (const r of non) motivi[r.stato || "?"] = (motivi[r.stato || "?"] || 0) + 1;
  const oggi = Number(await val("SELECT count(*) FROM google_indice WHERE sito = ? AND controllato > ?", [sito, adesso - 86400])) || 0;
  json({ ok: true, sito, dominio: dom, configurato, account: GSA?.client_email || "", proprieta: prop, messaggio, controllati, fermato,
    in_sitemap: lista.length, controllate: righeL.length, mai: lista.length - righeL.length, indicizzate, non_indicizzate: non.length, motivi,
    controlli_24h: oggi, giorno: await googleOggi(sito, non), non: non.map((r) => ({ url: r.url, stato: r.stato, verdetto: r.verdetto, crawl: r.ultimo_crawl, controllato: r.controllato })) });
}

/* ======================= Rendimento su Bing e Google — 10/12/2026 (come su Pan.door.a, per ogni sito) =======================
   Ogni mattina (GitHub Actions, strumenti/rendimento-giornaliero.py, azione rend_auto) per Danova Stand e Danova Costruzioni:
   legge Bing Webmaster Tools e Search Console; email subito se su Bing spuntano errori nuovi o se una pagina esce da Google;
   il lunedì un'email di riepilogo per sito (pagine da migliorare, cali, doppioni, marchio). Le email vanno a REND_MAIL_A
   (se manca, MAIL_A, se manca info@danova-tech.com) e partono con la stessa casella delle richieste (SMTP_PASSWORD). */
const REND_SITI = ["stand", "costruzioni"];   // gli stessi di strumenti/rendimento-giornaliero.py
const rendMail = () => Deno.env.get("REND_MAIL_A") || Deno.env.get("MAIL_A") || CFG.contatto;
const MARCHIO_RE: Record<string, RegExp> = { stand: /d[a@]n+[o0]v+a/i, costruzioni: /d[a@]n+[o0]v+a/i, tech: /d[a@]n+[o0]v+a/i, newstand: /new\s*-?\s*stands?/i };
const AREA = "https://danovastand.com/private_area/";
let tabelleRendOk = false;
async function tabelleRend() {
  if (tabelleRendOk) return;
  await esegui("CREATE TABLE IF NOT EXISTS bing_rend (sito text primary key, giorno text, settimana text, quando bigint, esito text, dati text, google text, google_quando bigint)");
  await esegui("ALTER TABLE bing_rend ENABLE ROW LEVEL SECURITY");
  await esegui("CREATE TABLE IF NOT EXISTS bing_errori (sito text not null, url text not null, problema text not null, primary key (sito, url))");
  await esegui("ALTER TABLE bing_errori ENABLE ROW LEVEL SECURITY");
  await esegui("CREATE TABLE IF NOT EXISTS google_uscite (sito text not null, url text not null, stato text, quando bigint, avvisato boolean not null default false, primary key (sito, url))");
  await esegui("ALTER TABLE google_uscite ENABLE ROW LEVEL SECURITY");
  await esegui("CREATE TABLE IF NOT EXISTS rend_opzioni (sito text primary key, acceso int not null default 1)");
  await esegui("ALTER TABLE rend_opzioni ENABLE ROW LEVEL SECURITY");
  tabelleRendOk = true;
}
async function rendAcceso(sito: string) {   // acceso finché non si preme Spegni
  if (!REND_SITI.includes(sito)) return false;
  const r = await riga("SELECT acceso FROM rend_opzioni WHERE sito = ?", [sito]);
  return !r || Number(r.acceso) === 1;
}
function linguaLink(u: string) { try { const m = new URL(u).pathname.match(/^\/([a-z]{2}(?:-[a-z]{2,4})?)(?:\/|$)/i); return m ? m[1].toLowerCase() : "it"; } catch { return "it"; } }
const msgDi = (e: unknown) => t(e instanceof Risposta ? (e.dati as Row)?.errore : e instanceof Error ? e.message : "errore", 250);
async function bingLeggi(dom: string, metodo: string, extra: Record<string, string> = {}): Promise<Row[]> {
  const q = new URLSearchParams({ siteUrl: `https://${dom}/`, ...extra, apikey: BING_KEY });
  const r = await fetch(`${BING}${metodo}?${q}`);
  const testo = await r.text(); let j: Row = {}; try { j = JSON.parse(testo); } catch { /* */ }
  if (!r.ok || !Array.isArray(j?.d)) throw new Error(`Bing (${metodo}): ` + t(j?.Message || r.status, 150));
  return j.d;
}
type Somma = { clic: number; viste: number; pos: number };
const bingData = (x: unknown) => Number(/\d{9,}/.exec(String(x))?.[0] || 0);
/* somma per pagina (o ricerca) tra due date; funziona sia con dati giornalieri sia settimanali */
function bingSomma(r: Row[], da: number, a: number, scala: number) {
  const m = new Map<string, Somma & { pp: number; pv: number }>();
  for (const x of r) {
    const d = bingData(x.Date); if (d <= da || d > a) continue;
    const k = String(x.Query || ""), s = m.get(k) || { clic: 0, viste: 0, pos: 0, pp: 0, pv: 0 };
    const v = Number(x.Impressions) || 0, p = Number(x.AvgImpressionPosition) / scala;
    s.clic += Number(x.Clicks) || 0; s.viste += v;
    if (p > 0) { s.pp += p * v; s.pv += v; }
    s.pos = s.pv ? Math.round(s.pp / s.pv * 10) / 10 : 0;
    m.set(k, s);
  }
  return m;
}
function bingProblema(x: Row) {
  const f = Number(x.Issues) || 0, out: string[] = [];
  if (f & 4) out.push(`pagina non trovata (${x.HttpCode || "4xx"})`);
  if (f & 8) out.push(`errore del sito (${x.HttpCode || "5xx"})`);
  if (f & 32) out.push("malware segnalato");
  if (f & 64) out.push("pagina importante bloccata da robots.txt");
  if (f & 128) out.push("dominio non raggiungibile");
  if (f & 256) out.push("pagina troppo lenta a rispondere");
  return out.join(", ");   // reindirizzamenti e blocchi voluti in robots.txt non sono errori
}
async function bingAnalisi(dom: string) {
  if (!BING_KEY) throw new Error("Manca BING_API_KEY nei segreti di Supabase.");
  const G = 86400000;
  const [pagine, ricerche, problemi, sito] = await Promise.all([bingLeggi(dom, "GetPageStats"), bingLeggi(dom, "GetQueryStats"), bingLeggi(dom, "GetCrawlIssues"), bingLeggi(dom, "GetRankAndTrafficStats")]);
  // secondo la versione dell'API la posizione può arrivare moltiplicata per 10: in quel caso nessun valore è sotto 10
  const posizioni = [...pagine, ...ricerche].map((x) => Number(x.AvgImpressionPosition)).filter((p) => p > 0);
  const scala = posizioni.length >= 20 && posizioni.reduce((m, p) => Math.min(m, p), Infinity) >= 10 ? 10 : 1;
  const fine = pagine.reduce((m, x) => Math.max(m, bingData(x.Date)), 0);
  // 1. occasioni: ultimi 28 giorni
  const occasioni: Row[] = [];
  for (const [url, s] of bingSomma(pagine, fine - 28 * G, fine, scala)) {
    if (s.viste < 10 || !s.pos) continue;
    const vicina = s.pos >= 4 && s.pos <= 15, ignorata = s.pos < 4 && s.viste >= 30 && s.clic / s.viste < 0.01;
    const persi = Math.round(s.viste * 0.08 - s.clic);
    if ((vicina || ignorata) && persi > 0) occasioni.push({ url, clic: s.clic, viste: s.viste, pos: s.pos, persi, cosa: ignorata ? "Già in alto ma poco cliccata: migliorate titolo e descrizione" : "Vicina ai primi posti: ampliate il testo su queste ricerche", ricerche: [] });
  }
  occasioni.sort((x, y) => y.persi - x.persi);
  const top = occasioni.slice(0, 10);
  await Promise.all(top.map(async (o) => {
    try { o.ricerche = [...bingSomma(await bingLeggi(dom, "GetPageQueryStats", { page: o.url }), fine - 28 * G, fine, scala)].sort((x, y) => y[1].viste - x[1].viste).slice(0, 3).map((x) => x[0]); } catch { /* senza ricerche */ }
  }));
  // 2. errori
  const mappa = new Set(await sitemapDi(dom));
  const errori = problemi.map((x) => ({ url: String(x.Url || ""), problema: bingProblema(x), in_sitemap: mappa.has(String(x.Url || "")) })).filter((x) => x.url && x.problema)
    .sort((x, y) => Number(y.in_sitemap) - Number(x.in_sitemap));
  // 3. cali: ultima settimana disponibile contro quella prima
  const ora7 = bingSomma(pagine, fine - 7 * G, fine, scala), prima7 = bingSomma(pagine, fine - 14 * G, fine - 7 * G, scala);
  const cali: Row[] = [];
  for (const [url, p] of prima7) {
    const n = ora7.get(url);
    const menoClic = p.clic - (n?.clic || 0);
    if (menoClic >= 5 && menoClic / p.clic >= 0.3) cali.push({ url, testo: `clic da ${p.clic} a ${n?.clic || 0}`, peso: menoClic });
    else if (n && p.viste >= 20 && n.viste >= 10 && p.pos && n.pos - p.pos >= 3) cali.push({ url, testo: `posizione da ${p.pos} a ${n.pos}`, peso: 0 });
  }
  cali.sort((x, y) => y.peso - x.peso);
  const ultimo = sito.reduce((m, x) => Math.max(m, bingData(x.Date)), 0);
  const tot = (da: number, a: number) => sito.reduce((s, x) => { const d = bingData(x.Date); if (d > da && d <= a) { s.clic += Number(x.Clicks) || 0; s.viste += Number(x.Impressions) || 0; } return s; }, { clic: 0, viste: 0 });
  return { fine: Math.floor(fine / 1000), occasioni: top, errori: errori.slice(0, 200), n_errori: errori.length, tutti: errori, cali: cali.slice(0, 20), adesso: tot(ultimo - 7 * G, ultimo), prima: tot(ultimo - 14 * G, ultimo - 7 * G) };
}
type Analisi = Awaited<ReturnType<typeof bingAnalisi>>;
async function bingSalva(sito: string, x: Analisi) {
  const { tutti: _t, ...d } = x;
  await esegui("INSERT INTO bing_rend (sito, quando, dati, esito) VALUES (?, ?, ?, '') ON CONFLICT (sito) DO UPDATE SET quando = EXCLUDED.quando, dati = EXCLUDED.dati, esito = ''", [sito, ora(), JSON.stringify(d)]);
}
/* ---------- Google: occasioni per Paese, cali, pagine doppione, marchio (Search Console) ---------- */
async function googleRicerca(prop: string, da: string, a: string, dimensions: string[]): Promise<Row[]> {
  const r = await googleApi("POST", `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(prop)}/searchAnalytics/query`, { startDate: da, endDate: a, dimensions, rowLimit: 25000 });
  if (!r.ok) throw new Error("Google: " + r.msg);
  return r.j.rows || [];
}
/* somma per chiave (Google può dare la stessa pagina più volte con #ancora) */
function googleSomma(r: Row[], chiave: (k: string[]) => string) {
  const m = new Map<string, Somma & { pp: number }>();
  for (const x of r) {
    const k = chiave(x.keys || []), s = m.get(k) || { clic: 0, viste: 0, pos: 0, pp: 0 };
    s.clic += Number(x.clicks) || 0; s.viste += Number(x.impressions) || 0; s.pp += (Number(x.position) || 0) * (Number(x.impressions) || 0);
    s.pos = s.viste ? Math.round(s.pp / s.viste * 10) / 10 : 0;
    m.set(k, s);
  }
  return m;
}
/* controllo URL di una lista di pagine: aggiorna google_indice e segna quelle uscite da Google (avviso il mattino dopo) */
async function googleIspeziona(sito: string, prop: string, coda: string[], dati: Map<string, Row>) {
  const scade = Date.now() + 90000;
  let controllati = 0, fermato = "";
  for (let i = 0; i < coda.length && !fermato && Date.now() < scade; i += 5) {
    await Promise.all(coda.slice(i, i + 5).map(async (u) => {
      if (fermato) return;
      const r = await googleApi("POST", "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect", { inspectionUrl: u, siteUrl: prop, languageCode: "it-IT" });
      if (!r.ok) { fermato = r.codice === 429 ? "Limite di controlli di Google raggiunto: riprovate più tardi o domani." : "Errore da Google: " + r.msg; return; }
      const x = r.j.inspectionResult?.indexStatusResult || {};
      const crawl = x.lastCrawlTime ? Math.floor(Date.parse(x.lastCrawlTime) / 1000) : null;
      await esegui(`INSERT INTO google_indice (sito, url, verdetto, stato, ultimo_crawl, controllato) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (sito, url) DO UPDATE SET verdetto = EXCLUDED.verdetto, stato = EXCLUDED.stato, ultimo_crawl = EXCLUDED.ultimo_crawl, controllato = EXCLUDED.controllato`,
        [sito, u, t(x.verdict || "", 20), t(x.coverageState || "", 120), crawl, ora()]);
      const prima = dati.get(u)?.verdetto;
      if (prima === "PASS" && x.verdict && x.verdict !== "PASS") {   // era su Google e ora non più
        await tabelleRend();
        await esegui("INSERT INTO google_uscite (sito, url, stato, quando) VALUES (?, ?, ?, ?) ON CONFLICT (sito, url) DO UPDATE SET stato = EXCLUDED.stato, quando = EXCLUDED.quando, avvisato = false", [sito, u, t(x.coverageState || "", 120), ora()]);
      } else if (x.verdict === "PASS" && prima && prima !== "PASS") {
        await tabelleRend();
        await esegui("DELETE FROM google_uscite WHERE sito = ? AND url = ?", [sito, u]);
      }
      dati.set(u, { url: u, verdetto: x.verdict || "", stato: x.coverageState || "", ultimo_crawl: crawl, controllato: ora() });
      controllati++;
    }));
  }
  return { controllati, fermato };
}
async function googleAnalisi(sito: string, dom: string) {
  await googleToken();
  const prop = await googleProprieta(dom), MARCHIO = MARCHIO_RE[sito] || MARCHIO_RE.stand;
  const fine = piuGiorni(giornoDi(ora()), -3), g = (n: number) => piuGiorni(fine, -n);   // i dati definitivi arrivano dopo 2-3 giorni
  const pulisci = (u: string) => u.split("#")[0];
  const [tutto, perPaese, pag7, pag7p, tot7, tot7p] = await Promise.all([
    googleRicerca(prop, g(27), fine, ["page", "query", "country"]), googleRicerca(prop, g(27), fine, ["page", "country"]),
    googleRicerca(prop, g(6), fine, ["page"]), googleRicerca(prop, g(13), g(7), ["page"]),
    googleRicerca(prop, g(6), fine, []), googleRicerca(prop, g(13), g(7), []),
  ]);
  // ricerche per pagina + Paese, e pagine per ricerca + Paese + lingua
  const diPagina = new Map<string, [string, number][]>(), diRicerca = new Map<string, Map<string, Somma>>();
  for (const [k, s] of googleSomma(tutto, (k) => [pulisci(k[0]), k[1], k[2]].join("\t"))) {
    const [u, q, p] = k.split("\t"), a = u + "\t" + p, b = [q, p, linguaLink(u)].join("\t");
    if (!diPagina.has(a)) diPagina.set(a, []);
    diPagina.get(a)!.push([q, s.viste]);
    if (MARCHIO.test(q)) continue;
    if (!diRicerca.has(b)) diRicerca.set(b, new Map());
    diRicerca.get(b)!.set(u, s);
  }
  // 1. occasioni per Paese
  const occasioni: Row[] = [];
  for (const [k, s] of googleSomma(perPaese, (k) => pulisci(k[0]) + "\t" + k[1])) {
    const [url, paese] = k.split("\t");
    if (s.viste < 10) continue;
    const vicina = s.pos >= 4 && s.pos <= 15, ignorata = s.pos < 4 && s.viste >= 30 && s.clic / s.viste < 0.01;
    const persi = Math.round(s.viste * 0.08 - s.clic);
    if ((vicina || ignorata) && persi > 0) occasioni.push({ url, paese, clic: s.clic, viste: s.viste, pos: s.pos, persi, cosa: ignorata ? "Già in alto ma poco cliccata: migliorate titolo e descrizione" : "Vicina ai primi posti: ampliate il testo su queste ricerche",
      ricerche: (diPagina.get(k) || []).sort((x, y) => y[1] - x[1]).slice(0, 3).map((x) => x[0]) });
  }
  occasioni.sort((x, y) => y.persi - x.persi);
  const conta: Record<string, number> = {};
  const scelte = occasioni.filter((o) => (conta[o.paese] = (conta[o.paese] || 0) + 1) <= 10).slice(0, 150);   // massimo 10 per Paese
  // 2. cali e pagine sparite
  const ora7 = googleSomma(pag7, (k) => pulisci(k[0])), prima7 = googleSomma(pag7p, (k) => pulisci(k[0]));
  const cali: Row[] = [], sparite: string[] = [];
  for (const [url, p] of prima7) {
    const n = ora7.get(url), meno = p.clic - (n?.clic || 0);
    if (!n && p.viste >= 20) { cali.push({ url, testo: `non compare più nelle ricerche (prima vista ${p.viste} volte)`, peso: 1000 + p.viste }); sparite.push(url); }
    else if (meno >= 5 && meno / p.clic >= 0.3) cali.push({ url, testo: `clic da ${p.clic} a ${n?.clic || 0}`, peso: meno });
    else if (n && p.viste >= 20 && n.viste >= 10 && n.pos - p.pos >= 3) cali.push({ url, testo: `posizione da ${p.pos} a ${n.pos}`, peso: 0 });
  }
  cali.sort((x, y) => y.peso - x.peso);
  if (sparite.length) {   // conferma subito se sono uscite dall'indice
    await tabellaGoogle();
    const dati = new Map((await righe("SELECT url, verdetto, stato, ultimo_crawl, controllato FROM google_indice WHERE sito = ?", [sito])).map((r) => [String(r.url), r]));
    await googleIspeziona(sito, prop, sparite.slice(0, 20), dati);
  }
  // 3. pagine doppione: stessa ricerca, stesso Paese, stessa lingua, due o più pagine con una parte vera delle visualizzazioni
  const doppioni: Row[] = [];
  for (const [k, m] of diRicerca) {
    const tot = [...m.values()].reduce((x, s) => x + s.viste, 0);
    if (tot < 30) continue;
    const v = [...m].filter(([, s]) => s.viste >= 10 && s.viste >= tot * 0.2 && s.pos <= 50).sort((x, y) => y[1].clic - x[1].clic || x[1].pos - y[1].pos);
    if (v.length < 2) continue;
    const [ricerca, paese] = k.split("\t");
    doppioni.push({ ricerca, paese, viste: tot, pagine: v.slice(0, 4).map(([url, s]) => ({ url, clic: s.clic, viste: s.viste, pos: s.pos })) });
  }
  doppioni.sort((x, y) => y.viste - x.viste);
  // 4. chi cerca già il marchio e chi no
  const marchio = async (da: string, a: string) => {
    try {
      const r = await googleRicerca(prop, da, a, ["brandedClassification"]);
      const v = (n: string) => r.filter((x) => x.keys?.[0] === n).reduce((s, x) => s + (Number(x.clicks) || 0), 0);
      if (r.some((x) => /BRANDED$/.test(String(x.keys?.[0])))) return { marchio: v("BRANDED"), nuovi: v("NON_BRANDED"), stima: false };
    } catch { /* proprietà senza questa classificazione: stima dalle parole cercate */ }
    const s = { marchio: 0, nuovi: 0, stima: true };
    for (const x of await googleRicerca(prop, da, a, ["query"])) s[MARCHIO.test(String(x.keys?.[0])) ? "marchio" : "nuovi"] += Number(x.clicks) || 0;
    return s;
  };
  const [m28, m28p] = await Promise.all([marchio(g(27), fine), marchio(g(55), g(28))]);
  const tot = (r: Row[]) => ({ clic: Number(r[0]?.clicks) || 0, viste: Number(r[0]?.impressions) || 0 });
  return { fine, adesso: tot(tot7), prima: tot(tot7p), occasioni: scelte, cali: cali.slice(0, 30), doppioni: doppioni.slice(0, 30), n_doppioni: doppioni.length, marchio: m28, marchio_prima: m28p.stima === m28.stima ? m28p : null };
}
type AnalisiG = Awaited<ReturnType<typeof googleAnalisi>>;
async function googleSalva(sito: string, x: AnalisiG) {
  await esegui("INSERT INTO bing_rend (sito, google_quando, google) VALUES (?, ?, ?) ON CONFLICT (sito) DO UPDATE SET google_quando = EXCLUDED.google_quando, google = EXCLUDED.google", [sito, ora(), JSON.stringify(x)]);
}
const googlePronto = () => !!(GSA?.private_key && GSA?.client_email);
/* ---------- email ---------- */
async function mailRend(sito: string, oggetto: string, titolo: string, corpo: string, testo: string): Promise<boolean> {
  const pass = Deno.env.get("SMTP_PASSWORD") || "";
  if (!pass) { console.error("email rendimento: manca il segreto SMTP_PASSWORD"); return false; }
  const utente = Deno.env.get("SMTP_UTENTE") || CFG.contatto, marca = MARCHI[sito] || "Danova", dom = SITI[sito] || SITI.stand;
  const F = "font-family:Helvetica,Arial,sans-serif;";
  const html = `<!doctype html><html><body style="margin:0;background:#f4f3ef"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f3ef"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fff;border-radius:14px">
<tr><td style="${F}padding:26px 28px 6px;font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8a8a8a">${h(marca)} · ${h(dom)}</td></tr>
<tr><td style="${F}padding:0 28px 8px;font-size:22px;font-weight:700;color:#0d1524">${h(titolo)}</td></tr>
<tr><td style="${F}padding:8px 28px 10px;font-size:15px;line-height:1.55;color:#2a2f38">${corpo}</td></tr>
<tr><td style="padding:8px 28px 26px"><a href="${AREA}" style="${F}display:inline-block;background:#0d1524;color:#fff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px">Apri l'area privata</a></td></tr>
</table></td></tr></table></body></html>`;
  try {
    const posta = nodemailer.createTransport({ host: Deno.env.get("SMTP_SERVER") || "smtps.aruba.it", port: 465, secure: true,
      auth: { user: utente, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });
    await posta.sendMail({ from: { name: marca, address: utente }, to: rendMail(), subject: oggetto, html, text: testo + "\n\n" + AREA });
    return true;
  } catch (e) { console.error("email rendimento: " + ((e as Error)?.message || e)); return false; }
}
const voce = (url: string, sotto: string) => `<p style="margin:0 0 14px"><a href="${h(url)}" style="color:#0d1524;font-weight:700;word-break:break-all">${h(url.replace(/^https?:\/\/[^/]+/, "") || "/")}</a><br><span style="color:#6b7380;font-size:13px">${sotto}</span></p>`;
/* email del lunedì, una per sito, Google e Bing insieme */
async function mailRendimento(sito: string, x: Analisi | null, y: AnalisiG | null) {
  const marca = MARCHI[sito] || "Danova";
  const grande = (s: string) => `<p style="margin:26px 0 6px;font:500 21px Georgia,serif;color:#0d1524">${s}</p>`;
  const tit = (s: string) => `<p style="margin:20px 0 10px;font-weight:800;color:#0d1524">${s}</p>`;
  const numeri = (z: Analisi | AnalisiG) => `<p>Ultimi 7 giorni disponibili: <b>${z.adesso.clic} clic</b> (prima ${z.prima.clic}) e <b>${z.adesso.viste} visualizzazioni</b> (prima ${z.prima.viste}).</p>`;
  const occ = (o: Row) => voce(o.url, `${o.paese ? h(String(o.paese).toUpperCase()) + " · " : ""}Posizione ${o.pos} · vista ${o.viste} volte · ${o.clic} clic in 28 giorni<br>${h(o.cosa)}${o.ricerche.length ? "<br>Ricerche: " + h(o.ricerche.join(", ")) : ""}`);
  const migliora = (l: Row[]) => tit("Pagine da migliorare") + (l.slice(0, 10).map(occ).join("") || "<p>Nessuna con abbastanza dati.</p>");
  const calo = (l: Row[]) => tit("Pagine in calo") + (l.slice(0, 10).map((c) => voce(c.url, h(c.testo))).join("") || "<p>Nessun calo importante.</p>");
  const no = "<p>Dati non disponibili questa settimana.</p>";
  const corpoG = !googlePronto() ? "" : grande("Google") + (!y ? no : numeri(y)
    + `<p>Clic in 28 giorni${y.marchio.stima ? " (stima)" : ""}: <b>${y.marchio.nuovi}</b> da chi non cercava ${h(marca)}${y.marchio_prima ? ` (prima ${y.marchio_prima.nuovi})` : ""}, <b>${y.marchio.marchio}</b> da chi la cercava.</p>`
    + migliora(y.occasioni) + calo(y.cali) + tit("Pagine doppione")
    + (y.doppioni.slice(0, 5).map((d) => `<p style="margin:0 0 14px"><b>"${h(d.ricerca)}"</b> (${h(String(d.paese).toUpperCase())})<br><span style="color:#6b7380;font-size:13px">${d.pagine.map((p: Row) => `${h(String(p.url).replace(/^https?:\/\/[^/]+/, ""))} · posizione ${p.pos}`).join("<br>")}</span></p>`).join("") || "<p>Nessuna.</p>"));
  const corpoB = grande("Bing") + (!x ? no : numeri(x) + migliora(x.occasioni) + calo(x.cali) + tit("Errori") + `<p>${x.n_errori ? `${x.n_errori} pagine con errori: l'elenco è nell'area privata.` : "Nessun errore."}</p>`);
  const righeT = (n: string, z: Analisi | AnalisiG | null) => z ? `${n}: ${z.adesso.clic} clic (prima ${z.prima.clic})\nDa migliorare:\n${z.occasioni.slice(0, 10).map((o: Row) => `${o.url} - posizione ${o.pos}, ${o.viste} viste, ${o.clic} clic`).join("\n")}\nIn calo:\n${z.cali.slice(0, 10).map((c: Row) => `${c.url} - ${c.testo}`).join("\n")}\n\n` : "";
  return await mailRend(sito, `${marca} su Google e Bing: riepilogo della settimana`, "Riepilogo della settimana", corpoG + corpoB, righeT("Google", y) + righeT("Bing", x));
}
async function bingErroriAvviso(sito: string, x: Analisi, primaVolta: boolean) {
  // errori nuovi → email; la prima volta si memorizzano soltanto
  const noti = new Map((await righe("SELECT url, problema FROM bing_errori WHERE sito = ?", [sito])).map((r) => [String(r.url), String(r.problema)]));
  const nuovi = x.tutti.filter((e) => noti.get(e.url) !== e.problema);
  if (nuovi.length && !primaVolta) {
    const ok = await mailRend(sito, `${MARCHI[sito] || "Danova"} · Bing: ${nuovi.length} ${nuovi.length === 1 ? "pagina con un errore nuovo" : "pagine con errori nuovi"}`, "Errori nuovi su Bing",
      nuovi.slice(0, 30).map((e) => voce(e.url, h(e.problema) + (e.in_sitemap ? " · <b>è nella sitemap</b>" : ""))).join("") + (nuovi.length > 30 ? `<p>E altre ${nuovi.length - 30}.</p>` : ""),
      nuovi.slice(0, 30).map((e) => `${e.url} - ${e.problema}`).join("\n"));
    if (!ok) throw new Error("email degli errori non inviata");
  }
  await esegui("DELETE FROM bing_errori WHERE sito = ?", [sito]);
  const unici = [...new Map(x.tutti.map((e) => [e.url, e.problema]))];
  for (let i = 0; i < unici.length; i += 500) {
    const p: unknown[] = []; const v = unici.slice(i, i + 500).map(([u, pr]) => { p.push(sito, u, pr); return "(?,?,?)"; }).join(",");
    await esegui(`INSERT INTO bing_errori (sito, url, problema) VALUES ${v} ON CONFLICT DO NOTHING`, p);
  }
}
async function googleUsciteAvviso(sito: string) {
  const l = await righe("SELECT url, stato FROM google_uscite WHERE sito = ? AND NOT avvisato ORDER BY url", [sito]);
  if (!l.length) return;
  const ok = await mailRend(sito, `${MARCHI[sito] || "Danova"} · Google: ${l.length} ${l.length === 1 ? "pagina uscita dai risultati" : "pagine uscite dai risultati"}`, "Pagine uscite da Google",
    "<p>Prima erano su Google, ora non più:</p>" + l.slice(0, 30).map((r) => voce(String(r.url), h(r.stato))).join("") + (l.length > 30 ? `<p>E altre ${l.length - 30}.</p>` : ""),
    l.slice(0, 30).map((r) => `${r.url} - ${r.stato}`).join("\n"));
  if (!ok) throw new Error("email delle pagine uscite non inviata");
  await esegui("UPDATE google_uscite SET avvisato = true WHERE sito = ?", [sito]);
}
/* ---------- ogni mattina, da GitHub (azione rend_auto) ---------- */
async function rendCron(sito: string, ultimoTentativo: boolean) {
  await tabelleRend(); await tabellaGoogle();
  if (!REND_SITI.includes(sito)) errore("Sito non previsto.", 400);
  if (!await rendAcceso(sito)) json({ ok: true, spento: true });
  const dom = SITI[sito], giorno = giornoDi(ora());
  const gia = await riga("SELECT giorno, settimana FROM bing_rend WHERE sito = ?", [sito]);
  if (gia?.giorno === giorno) json({ ok: true, saltato: "già fatto oggi" });
  const dow = dowDi(ora()), lunedi = piuGiorni(giorno, 1 - dow);
  const guasti: string[] = [];
  const prova = async <T>(f: () => Promise<T>): Promise<T | null> => { try { return await f(); } catch (e) { guasti.push(msgDi(e)); return null; } };
  const x = await prova(async () => { const a = await bingAnalisi(dom); await bingSalva(sito, a); return a; });
  const y = googlePronto() ? await prova(async () => { const a = await googleAnalisi(sito, dom); await googleSalva(sito, a); return a; }) : null;
  if (x) await prova(() => bingErroriAvviso(sito, x, !gia?.giorno));
  await prova(() => googleUsciteAvviso(sito));
  // riepilogo del lunedì: se Google o Bing non risponde si ritenta, all'ultimo tentativo parte con i dati che ci sono
  let settimana: string | null = gia?.settimana || null;
  if (settimana !== lunedi) {
    if (!settimana && dow !== 1) settimana = lunedi;   // acceso a metà settimana: primo riepilogo lunedì prossimo
    else if ((x && (y || !googlePronto())) || (ultimoTentativo && (x || y))) {
      if (await mailRendimento(sito, x, y)) settimana = lunedi; else guasti.push("email del lunedì non inviata");
    }
  }
  const esito = guasti.length ? "Non riuscito: " + guasti.join("; ") : "";
  // se qualcosa non va, il giorno non si segna: GitHub ritenta; all'ultimo tentativo si segna comunque
  await esegui("INSERT INTO bing_rend (sito, giorno, settimana, esito) VALUES (?, ?, ?, ?) ON CONFLICT (sito) DO UPDATE SET giorno = EXCLUDED.giorno, settimana = EXCLUDED.settimana, esito = EXCLUDED.esito",
    [sito, guasti.length && !ultimoTentativo ? gia?.giorno || null : giorno, settimana, t(esito, 600)]);
  json({ ok: !guasti.length, guasti, esito });
}
/* ---------- area privata: azioni bing_rend*, google_rend* ---------- */
async function adminRendimento(a: string, inp: Row, sito: string) {
  await tabelleRend(); await tabellaGoogle();
  const dom = SITI[sito] || SITI.stand;
  let messaggio = "";
  const analizza = async <T>(f: () => Promise<T>): Promise<T> => { try { return await f(); } catch (e) { return errore(msgDi(e), 502); } };
  if (a.endsWith("_rend_auto")) {
    if (!REND_SITI.includes(sito)) errore("L'automatico non è previsto per questo sito.", 400);
    await esegui("INSERT INTO rend_opzioni (sito, acceso) VALUES (?, ?) ON CONFLICT (sito) DO UPDATE SET acceso = EXCLUDED.acceso", [sito, inp.acceso === true ? 1 : 0]);
  }
  if (a === "bing_rend_aggiorna") await bingSalva(sito, await analizza(() => bingAnalisi(dom)));
  if (a === "google_rend_aggiorna") await googleSalva(sito, await analizza(() => googleAnalisi(sito, dom)));
  if (a === "bing_rend_email") {
    const x = await analizza(() => bingAnalisi(dom)); await bingSalva(sito, x);
    const y = googlePronto() ? await analizza(() => googleAnalisi(sito, dom)) : null; if (y) await googleSalva(sito, y);
    if (!await mailRendimento(sito, x, y)) errore("Email non inviata: controllate SMTP_PASSWORD in Supabase.", 502);
    messaggio = "Email inviata a " + rendMail() + ".";
  }
  const r = await riga("SELECT quando, esito, dati, google, google_quando FROM bing_rend WHERE sito = ?", [sito]);
  const uscite = await righe("SELECT url, stato FROM google_uscite WHERE sito = ? ORDER BY quando DESC LIMIT 100", [sito]);
  const G = a.startsWith("google_"), d = G ? r?.google : r?.dati;
  json({ ok: true, rendimento: true, sito, dominio: dom, marca: MARCHI[sito] || "Danova", previsto: REND_SITI.includes(sito), messaggio, acceso: await rendAcceso(sito), email: rendMail(),
    quando: Number(G ? r?.google_quando : r?.quando) || 0, esito: r?.esito || "", dati: d ? JSON.parse(d) : null, uscite });
}

let tabellaRichiesteOk = false;
async function tabellaRichieste() {
  if (tabellaRichiesteOk) return;
  await esegui(`CREATE TABLE IF NOT EXISTS richieste (
    id bigint generated by default as identity primary key, creato bigint, aggiornato bigint, stato text default 'nuova',
    nome text, email text, telefono text, azienda text, fiera text, urgenza text, messaggio text, oggetto text, campi text,
    pagina text, titolo text, lingua text, rif text, visitatore text, sessione text,
    citta text, regione text, paese text, cc text, canale text, sorgente text,
    valore numeric(12,2), note_admin text, contattato bigint)`);
  await esegui("ALTER TABLE richieste ENABLE ROW LEVEL SECURITY");
  await esegui("ALTER TABLE richieste ADD COLUMN IF NOT EXISTS sito text");
  await esegui("UPDATE richieste SET sito = 'stand' WHERE sito IS NULL");
  tabellaRichiesteOk = true;
}
// etichette dei campi dei moduli (contatto.js, fiere-richiesta.js) → colonne
const CAMPI: [string, RegExp][] = [
  ["nome", /^(nome|name|姓名|name \/ 姓名|nom|nombre)\b/i], ["email", /^(e-?mail)\b/i], ["telefono", /^(telefono|phone|tel|telefon|téléphone|teléfono)|电话|電話/i],
  ["azienda", /^(azienda|company|firma|société|empresa)|公司/i], ["fiera", /^(fiera|fair|messe|salon|feria)|展会|展會/i],
  ["urgenza", /^quando vuole partire/i], ["messaggio", /^(messaggio|message|nachricht|mensaje|note|notes|notizen)|备注|備註/i],
];
async function richiesta(req: Request) {
  if (req.method !== "POST") return new Risposta({ ok: false }, 405);
  let inp: Row;
  try { inp = JSON.parse((await req.text()).slice(0, 20000)); } catch { return new Risposta({ ok: false }, 400); }
  if (!inp || typeof inp !== "object" || !Array.isArray(inp.campi)) return new Risposta({ ok: false }, 400);
  if (!await limite("richiesta", ipDi(req), 15, 3600)) return new Risposta({ ok: false, errore: "troppe" }, 429);
  await tabellaRichieste();
  const adesso = ora();
  const campi: string[][] = [];
  const col: Row = {};
  for (const c of inp.campi.slice(0, 40)) {
    if (!Array.isArray(c)) continue;
    const k = t(c[0], 60), v = t(c[1], 3000);
    if (!k || !v || /^_/.test(k)) continue;
    if (/^(pagina|page)$/i.test(k)) continue;
    let usato = false;
    for (const [nome, re] of CAMPI) if (!col[nome] && re.test(k)) { col[nome] = v; usato = true; break; }
    if (!usato) campi.push([k, v]);
  }
  if (!col.email && email_ok(t(inp.email, 190))) col.email = t(inp.email, 190);
  if (col.email && !email_ok(col.email)) col.email = "";
  if (!col.nome && !col.email && !col.telefono) return new Risposta({ ok: false }, 422);
  const v = /^[a-z0-9]{12,40}$/.test(String(inp.v ?? "")) ? String(inp.v) : "";
  const s = /^[a-z0-9]{12,40}$/.test(String(inp.s ?? "")) ? String(inp.s) : "";
  const vid = v ? await anonimo("v" + v) : null, sid = s ? await anonimo("s" + s) : null;
  const ses = sid ? await riga("SELECT citta, regione, paese, cc, canale, sorgente FROM sessioni WHERE id = ?", [sid]) : null;
  let percorso = t(inp.p ?? "/", 250); if (percorso[0] !== "/") percorso = "/";
  const rif = v ? v.slice(0, 6).toUpperCase() : "";
  const sito = sitoDi(inp.si, req);
  await colonneGeo();
  const id = await val(`INSERT INTO richieste (creato, aggiornato, stato, nome, email, telefono, azienda, fiera, urgenza, messaggio, oggetto, campi, pagina, titolo, lingua, rif,
      visitatore, sessione, citta, regione, paese, cc, canale, sorgente, sito) VALUES (?,?,'nuova',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`,
    [adesso, adesso, t(col.nome, 160), t(col.email, 190).toLowerCase(), t(col.telefono, 40), t(col.azienda, 160), t(col.fiera, 160), t(col.urgenza, 60),
      t(col.messaggio, 3000), t(inp.oggetto, 200), JSON.stringify(campi), percorso, t(inp.t, 200), t(inp.l, 10), rif, vid, sid,
      ses?.citta || null, ses?.regione || null, ses?.paese || null, ses?.cc || null, ses?.canale || null, ses?.sorgente || null, sito]);
  if (v) await identifica(v, { email: col.email, nome: col.nome, telefono: col.telefono, fonte: "richiesta" });
  if (sid && vid) {
    await esegui("INSERT INTO eventi (sessione, visitatore, ts, giorno, ora, tipo, dettaglio, percorso, titolo, sito) VALUES (?,?,?,?,?,?,?,?,?,?)",
      [sid, vid, adesso, giornoDi(adesso), oraDi(adesso), "richiesta", t((col.fiera ? col.fiera + " · " : "") + (col.azienda || col.nome || ""), 200), percorso, t(inp.t, 200), sito]);
    await esegui("UPDATE sessioni SET azioni = COALESCE(azioni,0) + 1, ultimo = ? WHERE id = ?", [adesso, sid]);
  }
  // testo con gli a capo originali (t() li toglie)
  const grezzo = (v: string) => { for (const c of inp.campi) if (Array.isArray(c) && t(c[1], 3000) === v) return String(c[1]).slice(0, 3000); return v; };
  if (col.messaggio) col.messaggio = grezzo(col.messaggio);
  await in_background(avvisaEmail(sito, percorso, t(inp.oggetto, 200), t(inp.l, 10), rif, col, campi));
  return new Risposta({ ok: true, id });
}

/* ======================= email di avviso per ogni richiesta ======================= */
const MARCHI: Record<string, string> = { stand: "Danova Stand", costruzioni: "Danova Costruzioni", tech: "Danova Tech", newstand: "Newstands" };
function emailRichiesta(sito: string, percorso: string, oggetto: string, lingua: string, rif: string, col: Row, campi: string[][]) {
  const marca = MARCHI[sito] || MARCHI.stand, dom = SITI[sito] || SITI.stand;
  const newsletter = /newsletter/i.test(oggetto);
  const chi = t(col.nome || col.azienda || col.email || col.telefono, 80);
  const titolo = (newsletter ? "Nuova iscrizione newsletter dal sito " : "Nuova richiesta di preventivo dal sito ") + marca + " — " + chi;
  const righeE: [string, string, string?][] = [];
  const metti = (k: string, v: unknown, link = "") => { if (v) righeE.push([k, String(v), link]); };
  metti("Nome", col.nome); metti("Azienda", col.azienda);
  metti("Email", col.email, col.email ? "mailto:" + col.email : "");
  metti("Telefono", col.telefono, col.telefono ? "tel:" + String(col.telefono).replace(/[^\d+]/g, "") : "");
  metti("Fiera", col.fiera);
  for (const [k, v] of campi) metti(k, v);
  metti("Inizio lavori", col.urgenza); metti("Messaggio", col.messaggio);
  metti("Pagina", percorso, "https://" + dom + percorso); metti("Lingua", lingua); metti("Rif.", rif);
  const F = "font-family:Arial,Helvetica,sans-serif;";
  const tab = righeE.map(([k, v, l]) => `<tr><td valign="top" style="${F}font-size:14px;color:#6b6b6b;padding:9px 16px 9px 0;border-bottom:1px solid #e8e6e1;width:96px">${h(k)}</td>`
    + `<td valign="top" style="${F}font-size:14px;line-height:1.45;font-weight:bold;color:#111;padding:9px 0;border-bottom:1px solid #e8e6e1;word-break:break-word">`
    + (l ? `<a href="${h(l)}" style="color:#0b57d0">${h(v)}</a>` : h(v).replace(/\r?\n/g, "<br>")) + "</td></tr>").join("");
  const wa = String(col.telefono || "").replace(/\D/g, "").replace(/^00/, "");
  const numeroWa = /^(\+|00)/.test(String(col.telefono || "").trim()) ? wa : (/^3\d{8,9}$/.test(wa) ? "39" + wa : "");
  const bottone = (u: string, x: string, bg: string, c: string) => `<a href="${h(u)}" style="${F}display:inline-block;background:${bg};color:${c};font-size:14px;font-weight:bold;text-decoration:none;padding:11px 18px;border-radius:8px;margin:0 8px 8px 0">${x}</a>`;
  const logo = sito === "newstand" ? "" : `<td style="padding-right:14px"><img src="https://danovastand.com/assets/img/icon-192.png" width="64" height="64" alt="" style="display:block;border:0;border-radius:12px"></td>`;
  const html = `<!DOCTYPE html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;background:#f1f0ec">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f0ec"><tr><td align="center" style="padding:24px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;background:#fff;border-radius:16px;border-top:6px solid #FFC93C">
<tr><td style="padding:28px 28px 0"><table role="presentation" cellpadding="0" cellspacing="0"><tr>${logo}<td style="${F}font-size:21px;font-weight:bold;color:#111">${h(marca)}</td></tr></table></td></tr>
<tr><td style="padding:22px 28px 10px;font-family:Georgia,'Times New Roman',serif;font-size:24px;line-height:1.25;color:#111">${h(titolo)}</td></tr>
<tr><td style="padding:0 28px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${tab}</table></td></tr>
<tr><td style="padding:22px 28px 6px">${numeroWa ? bottone("https://wa.me/" + numeroWa, "WhatsApp", "#1f8f4e", "#fff") : ""}${bottone("https://danovastand.com/private_area/", "Area privata", "#FFC93C", "#111")}</td></tr>
${col.email ? `<tr><td style="${F}font-size:14px;color:#6b6b6b;padding:4px 28px 24px">Per rispondere al cliente basta rispondere a questa email.</td></tr>` : ""}
<tr><td style="${F}font-size:12px;line-height:1.6;color:#8a8a8a;padding:18px 28px 24px;border-top:1px solid #e8e6e1">${sito === "stand" ? "Danova Stand, un marchio di Danova Tech · Via Rigole 48, 31040 Mansuè (TV)<br>+39 388 470 6887 · " : ""}${CFG.contatto} · <a href="https://${dom}/" style="color:#8a8a8a">${dom}</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = titolo + "\n\n" + righeE.map(([k, v, l]) => k + ": " + (k === "Pagina" ? l : v)).join("\n");
  return { marca, titolo, html, text };
}
async function avvisaEmail(sito: string, percorso: string, oggetto: string, lingua: string, rif: string, col: Row, campi: string[][]) {
  const pass = Deno.env.get("SMTP_PASSWORD") || "";
  if (!pass) { console.error("email: manca il segreto SMTP_PASSWORD, la richiesta e' solo nel database"); return; }
  const utente = Deno.env.get("SMTP_UTENTE") || CFG.contatto;
  const m = emailRichiesta(sito, percorso, oggetto, lingua, rif, col, campi);
  const posta = nodemailer.createTransport({ host: Deno.env.get("SMTP_SERVER") || "smtps.aruba.it", port: 465, secure: true,
    auth: { user: utente, pass }, connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000 });
  await posta.sendMail({ from: { name: m.marca, address: utente }, to: Deno.env.get("MAIL_A") || CFG.contatto,
    ...(col.email ? { replyTo: String(col.email) } : {}), subject: m.titolo, html: m.html, text: m.text });
}


/* ======================= ingresso ======================= */
Deno.serve(async (req) => {
  const origine = req.headers.get("origin") || "";
  const permesso = CFG.origini.includes(origine) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origine);
  const cors: Record<string, string> = permesso ? {
    "Access-Control-Allow-Origin": origine, "Vary": "Origin",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Area-Token",
    "Access-Control-Max-Age": "86400",
  } : {};
  if (req.method === "OPTIONS") return new Response(null, { status: permesso ? 204 : 403, headers: cors });

  const percorso = new URL(req.url).pathname.replace(/\/+$/, "");
  const sezione = percorso.split("/").pop();
  // dal browser accettiamo solo il vostro sito (i link CSV della dashboard non hanno "Origin")
  if (origine && !permesso) return new Response(JSON.stringify({ ok: false, errore: "origine" }), { status: 403, headers: { "Content-Type": "application/json" } });

  let r: Risposta;
  try {
    if (sezione === "richiesta") r = await richiesta(req);
    else if (sezione === "s") r = await statistiche(req);
    else if (sezione === "admin") r = await admin(req) as unknown as Risposta;
    else r = new Risposta({ ok: true, servizio: "ds", sezioni: ["s", "richiesta", "admin"] });
  } catch (e) {
    if (e instanceof Risposta) r = e;
    else {
      console.error("ds " + sezione + ": " + ((e as Error)?.stack || e));
      r = new Risposta({ ok: false, errore: "Si è verificato un problema. Riprovate tra poco o scriveteci a " + CFG.contatto + "." }, 500);
    }
  }
  const head: Record<string, string> = { ...cors, "Cache-Control": "no-store", "X-Robots-Tag": "noindex, nofollow", ...r.extra };
  if (r.dati === null) return new Response(null, { status: r.codice, headers: head });
  if (typeof r.dati === "string") return new Response(r.dati, { status: r.codice, headers: head });
  head["Content-Type"] = "application/json; charset=utf-8";
  return new Response(JSON.stringify(r.dati), { status: r.codice, headers: head });
});

