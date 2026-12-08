#!/usr/bin/env python3
"""Ogni giorno manda a Bing un gruppo di pagine della sitemap da (ri)scansionare,
anche pagine gia' inviate in passato. Lo lancia da solo il workflow
.github/workflows/bing-giornaliero.yml (ogni mattina), ma si puo' lanciare anche a mano.

Le pagine girano a rotazione: ogni giorno le 100 successive, poi si riparte dall'inizio
(con ~1250 pagine il giro completo dura circa 13 giorni). Nessun file da salvare: il
gruppo del giorno si ricava dalla data.

Come invia:
  0. prima chiede alla funzione Supabase "ds" di fare il giro: cosi' ogni invio compare nella
     scheda Bing dell'area privata (private_area/, sezione "Invio automatico ogni mattina")
     e il punto della rotazione e' salvato li'. Se la funzione non risponde, fa da solo:
  1. se c'e' la variabile BING_API_KEY (segreto GitHub) usa l'API "Invio URL" di Bing
     Webmaster Tools: gli invii compaiono nella pagina "Invio URL" e consumano la quota
     giornaliera. Il numero di pagine si adatta da solo alla quota rimasta oggi.
  2. altrimenti (o se l'API fallisce) usa IndexNow con la chiave gia' presente nel sito.

Uso:
    python3 strumenti/bing-giornaliero.py            # invia il gruppo di oggi
    python3 strumenti/bing-giornaliero.py --prova    # mostra solo quali pagine invierebbe
    QUANTI=50 python3 strumenti/bing-giornaliero.py  # gruppo da 50 invece di 100
"""
import datetime, json, os, re, sys, urllib.parse, urllib.request

HOST = "danovastand.com"
SITO = "https://" + HOST
INDEXNOW_KEY = "431f85a1f959c91d9e984e63689aa560"
QUANTI = int(os.environ.get("QUANTI", "100"))
TUTTI = int(os.environ.get("QUANTI", "500"))  # alla funzione chiediamo il massimo: si ferma da sola alla quota Bing disponibile oggi
API_KEY = os.environ.get("BING_API_KEY", "").strip()
PROVA = "--prova" in sys.argv
BING_API = "https://ssl.bing.com/webmaster/api.svc/json/"

radice = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
tutte = re.findall(r"<loc>(.*?)</loc>", open(radice + "/sitemap.xml", encoding="utf-8").read())
# stesse esclusioni del workflow di pubblicazione (per sicurezza: oggi non sono in sitemap)
tutte = [u for u in dict.fromkeys(tutte)
         if not re.search(r"/(render|private_area|strumenti|_google_business)/", u)]
if not tutte:
    sys.exit("Sitemap vuota: niente da inviare")


def chiama(url, dati=None):
    req = urllib.request.Request(url, data=json.dumps(dati).encode() if dati else None,
                                 headers={"Content-Type": "application/json; charset=utf-8"})
    with urllib.request.urlopen(req, timeout=60) as r:
        testo = r.read().decode() or "{}"
        return r.status, testo


SUPABASE = "https://hqodsztwzcofdsunnpxa.supabase.co/functions/v1/ds/admin?a=bing_auto"
# Gli altri siti: il giro lo fa tutto la funzione Supabase (sitemap, quota e storico di quel sito).
# Se uno fallisce si va avanti lo stesso con Danova Stand.
for altro in ["costruzioni"] if API_KEY and not PROVA else []:
    try:
        _, testo = chiama(SUPABASE, {"chiave": API_KEY, "sito": altro, "quanti": TUTTI})
        r = json.loads(testo)
        print(f"{altro}:", r.get("n"), "link inviati con", r.get("metodo") or "-", "| esito:", r.get("esito"))
        if not r.get("ok"):
            print(f"::warning::Bing {altro}: {r.get('esito')}")
    except Exception as e:
        dettaglio = e.read().decode()[:200] if hasattr(e, "read") else ""
        print(f"::warning::Bing {altro}: invio non riuscito ({e}) {dettaglio}")

if API_KEY and not PROVA:
    try:
        _, testo = chiama(SUPABASE, {"chiave": API_KEY, "sito": "stand", "quanti": TUTTI})
        r = json.loads(testo)
        print("Area privata:", r.get("n"), "link inviati con", r.get("metodo") or "-", "| esito:", r.get("esito"),
              f"| n. {r.get('da', 0) + 1} di {r.get('totale')}")
        if r.get("ok") or "quota" in str(r.get("esito", "")).lower():
            sys.exit(0)
        print("La funzione non e' riuscita a inviare: provo direttamente")
    except SystemExit:
        raise
    except Exception as e:
        dettaglio = e.read().decode()[:200] if hasattr(e, "read") else ""
        print("Funzione Supabase non disponibile (", e, dettaglio, "): invio direttamente")

quanti = QUANTI
if API_KEY and not PROVA:
    try:  # quanta quota resta oggi su Bing Webmaster Tools?
        q = urllib.parse.urlencode({"siteUrl": SITO + "/", "apikey": API_KEY})
        _, testo = chiama(BING_API + "GetUrlSubmissionQuota?" + q)
        quota = json.loads(testo).get("d", {}).get("DailyQuota")
        print("Quota Bing rimasta oggi:", quota)
        if isinstance(quota, int):
            quanti = min(quanti, quota)
    except Exception as e:
        print("Quota non letta (", e, "): provo comunque con", quanti)
if quanti <= 0:
    sys.exit("Quota Bing di oggi gia' esaurita: riprovo domani")

# gruppo del giorno: parte da un punto diverso ogni giorno e gira su tutta la sitemap
giorno = (datetime.date.today() - datetime.date(2026, 1, 1)).days
inizio = (giorno * QUANTI) % len(tutte)
gruppo = [tutte[(inizio + i) % len(tutte)] for i in range(min(quanti, len(tutte)))]
print(f"Pagine in sitemap: {len(tutte)} - gruppo di oggi: {len(gruppo)} (da n. {inizio + 1})")

if PROVA:
    print("\n".join(gruppo))
    sys.exit(0)

inviato = False
if API_KEY:
    try:
        stato, testo = chiama(BING_API + "SubmitUrlbatch?apikey=" + urllib.parse.quote(API_KEY),
                              {"siteUrl": SITO + "/", "urlList": gruppo})
        print("Bing Invio URL:", stato, testo[:200])
        inviato = stato == 200
    except Exception as e:
        dettaglio = e.read().decode()[:300] if hasattr(e, "read") else ""
        print("Bing Invio URL non riuscito:", e, dettaglio)

if not inviato:
    stato, _ = chiama("https://api.indexnow.org/indexnow",
                      {"host": HOST, "key": INDEXNOW_KEY,
                       "keyLocation": f"{SITO}/{INDEXNOW_KEY}.txt", "urlList": gruppo})
    print("IndexNow:", stato, "-", len(gruppo), "indirizzi inviati")  # 200 o 202 = ok
