#!/usr/bin/env python3
"""Ogni mattina, per ogni sito: reinvia la sitemap a Google e controlla quali pagine non sono ancora indicizzate.
Il lavoro lo fa la funzione Supabase "ds" (azione google_auto); qui la si chiama a blocchi di 30 pagine.
Lo lancia .github/workflows/google-giornaliero.yml. Serve il segreto GitHub BING_API_KEY (lo stesso dell'invio a Bing).
L'elenco delle 11 pagine del giorno si vede nell'area privata, scheda Google.
"""
import json, os, sys, time, urllib.error, urllib.request

URL = "https://hqodsztwzcofdsunnpxa.supabase.co/functions/v1/ds/admin?a=google_auto"
CHIAVE = os.environ.get("BING_API_KEY", "").strip()
BLOCCHI = 50   # 50 x 30 = 1500 controlli al giorno per sito (Google ne permette circa 2000)
if not CHIAVE:
    sys.exit("Manca il segreto GitHub BING_API_KEY")


def chiama(sito, passo):
    req = urllib.request.Request(URL, data=json.dumps({"chiave": CHIAVE, "sito": sito, "passo": passo}).encode(),
                                 headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        with urllib.request.urlopen(req, timeout=150) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode())
        except ValueError:
            return {"ok": False, "errore": str(e)}
    except Exception as e:
        return {"ok": False, "errore": str(e)}


errori = False
for sito in ["stand", "costruzioni"]:
    r = chiama(sito, "sitemap")
    if r.get("spento"):
        print(sito, "- automatico spento dall'area privata")
        continue
    print(sito, "- sitemap:", "reinviata" if r.get("ok") else r.get("errore"))
    errori = errori or not r.get("ok")
    fatti = guasti = 0
    for _ in range(BLOCCHI):
        r = chiama(sito, "controlla")
        if not r.get("ok"):
            guasti += 1
            print(sito, "- errore:", r.get("errore"))
            if guasti == 2:
                errori = True
                break
            time.sleep(20)
            continue
        fatti += r.get("controllati") or 0
        if r.get("fermato"):
            print(f"::warning::{sito}: {r['fermato']}")
        if r.get("spento") or r.get("fermato") or not r.get("controllati"):
            break
    print(sito, "- pagine controllate:", fatti, "| non su Google:", r.get("non_indicizzate"))
if errori:
    sys.exit("Qualcosa non ha funzionato: vedi sopra")   # cosi' GitHub segnala l'errore
