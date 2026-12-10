#!/usr/bin/env python3
"""Ogni mattina, per Danova Stand e Danova Costruzioni: legge il rendimento su Bing e Google e manda le email
(errori nuovi su Bing e pagine uscite da Google subito; il lunedi' il riepilogo della settimana).
Il lavoro lo fa la funzione Supabase "ds" (azione rend_auto). Se qualcosa non risponde si riprova dopo 10 minuti;
all'ultimo tentativo il riepilogo del lunedi' parte con i dati che ci sono.
Lo lancia .github/workflows/rendimento-giornaliero.yml. Serve il segreto GitHub BING_API_KEY (lo stesso dell'invio a Bing).
Si accende e si spegne dall'area privata, schede Bing e Google, sezione "Rendimento".
"""
import json, os, sys, time, urllib.error, urllib.request

URL = "https://hqodsztwzcofdsunnpxa.supabase.co/functions/v1/ds/admin?a=rend_auto"
CHIAVE = os.environ.get("BING_API_KEY", "").strip()
SITI = ["stand", "costruzioni"]   # gli stessi di REND_SITI nella funzione ds
TENTATIVI = 3
if not CHIAVE:
    sys.exit("Manca il segreto GitHub BING_API_KEY")


def chiama(sito, ultimo):
    req = urllib.request.Request(URL, data=json.dumps({"chiave": CHIAVE, "sito": sito, "ultimo": ultimo}).encode(),
                                 headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        with urllib.request.urlopen(req, timeout=170) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except ValueError:
            return {"ok": False, "errore": str(e)}
    except Exception as e:
        return {"ok": False, "errore": str(e)}


da_fare = list(SITI)
for giro in range(1, TENTATIVI + 1):
    ultimo = giro == TENTATIVI
    rimasti = []
    for sito in da_fare:
        r = chiama(sito, ultimo)
        if r.get("spento"):
            print(sito, "- rendimento spento dall'area privata")
        elif r.get("saltato"):
            print(sito, "-", r["saltato"])
        elif r.get("ok"):
            print(sito, "- fatto")
        else:
            print(sito, f"- tentativo {giro}:", r.get("esito") or r.get("errore") or r.get("guasti"))
            if not ultimo:
                rimasti.append(sito)
            else:
                print(f"::warning::{sito}: {r.get('esito') or r.get('errore')}")
    da_fare = rimasti
    if not da_fare:
        break
    time.sleep(600)
