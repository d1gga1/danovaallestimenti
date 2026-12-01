#!/usr/bin/env python3
"""Reinvia la sitemap a Google Search Console (la usa il workflow GitHub dopo ogni pubblicazione).

Uso:  GOOGLE_SA_JSON='{...}' python3 strumenti/google_sitemap.py danovastand.com
Serve: pip install google-auth requests
GOOGLE_SA_JSON = il file JSON della chiave dell'account di servizio Google Cloud, che deve essere
Proprietario della proprietà in Search Console (vedi strumenti/supabase/GUIDA-SUPABASE.md, scheda Google).
"""
import json, os, sys, urllib.parse
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession

dom = sys.argv[1] if len(sys.argv) > 1 else "danovastand.com"
cred = service_account.Credentials.from_service_account_info(
    json.loads(os.environ["GOOGLE_SA_JSON"]), scopes=["https://www.googleapis.com/auth/webmasters"])
s = AuthorizedSession(cred)
q = lambda x: urllib.parse.quote(x, safe="")
r = s.get("https://www.googleapis.com/webmasters/v3/sites")
siti = [x["siteUrl"] for x in r.json().get("siteEntry", [])]
prop = next((c for c in (f"sc-domain:{dom}", f"https://{dom}/", f"https://www.{dom}/", f"http://{dom}/") if c in siti), None)
if not prop:
    sys.exit(f"L'account {cred.service_account_email} non vede {dom} in Search Console: aggiungetelo come Proprietario.")
sitemap = f"https://{dom}/sitemap.xml"
r = s.put(f"https://www.googleapis.com/webmasters/v3/sites/{q(prop)}/sitemaps/{q(sitemap)}")
print(r.status_code, "-", sitemap, "inviata a Google" if r.ok else r.text[:300])
sys.exit(0 if r.ok else 1)
