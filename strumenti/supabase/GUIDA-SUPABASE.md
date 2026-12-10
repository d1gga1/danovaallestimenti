# Area privata di danovastand.com: guida passo passo

È la stessa area privata di pandooragroup.it (`/private_area/`), adattata a Danova Stand:
niente shop, al posto di Ordini / Clienti / Newsletter c'è la scheda **Richieste**.

| Scheda | Cosa vedi |
|---|---|
| **Live** | chi c'è sul sito adesso, mappa, pagine aperte, azioni di oggi (richieste, WhatsApp, telefono) |
| **Storico** | visitatori, visite, canali, sorgenti, paesi, città, dispositivi, pagine stand e fiere più guardate, azioni, comportamento (solo chi accetta il banner) |
| **Persone** | ogni visitatore con il suo percorso; nome, email e telefono quando invia un modulo |
| **Richieste** | tutte le richieste dei moduli (contatti e "Richiedi lo stand"), con stato, valore, note, chi le ha mandate e cosa aveva guardato. Ricerca del codice **Rif.** dei messaggi WhatsApp |

Le email delle richieste continuano ad arrivare a info@danova-tech.com da FormSubmit come prima:
il database ne tiene una copia in più.

File in questa cartella (`strumenti/supabase`, non viene pubblicata online):

| File | Cosa contiene |
|---|---|
| `1-schema-database.sql` | crea le tabelle: visitatori, sessioni, visualizzazioni, eventi, richieste |
| `2-edge-function-ds.ts` | il "server": statistiche, copia delle richieste, dashboard |

---

## Passo 1: creare il progetto Supabase (uno nuovo, separato da Pandoora)

1. Su supabase.com → **New project**. Nome: `danova-stand`.
2. **Region: Central EU (Frankfurt)**, così i dati restano nell'Unione europea (è scritto anche nella privacy).
3. Inventa una password per il database (non serve dopo) e crea il progetto.
4. Il **codice del progetto** è la parte dell'indirizzo prima di `.supabase.co`
   (Project Settings → General → Project ID, es. `abcdefghijklmnopqrst`). Ti serve al passo 5.

Il piano gratuito permette 2 progetti attivi: Pandoora + Danova Stand ci stanno.

## Passo 2: creare le tabelle

1. Nel progetto: **SQL Editor** → **+ New query**.
2. Apri `1-schema-database.sql` con TextEdit, copia tutto, incolla, **Run**.
3. Deve comparire `ok: tabelle create`.

## Passo 3: impostare i segreti

**Edge Functions → Secrets** → **Add new secret**:

| Nome (esattamente così) | Valore |
|---|---|
| `ADMIN_PASSWORD` | la password per entrare in `danovastand.com/private_area/` |
| `DS_SEGRETO` | una frase lunga a caso. Non cambiarla più dopo l'avvio |
| `IPINFO_TOKEN` | facoltativo: posizione dei visitatori più precisa (token gratuito di ipinfo.io, lo stesso di Pandoora va bene) |

## Passo 4: pubblicare la funzione

1. **Edge Functions → Deploy a new function → Via Editor**.
2. Nome esattamente: `ds`
3. Cancella il codice di esempio, incolla tutto `2-edge-function-ds.ts`, **Deploy function**.
4. **Importante:** apri la funzione `ds` → **Details** → **disattiva "Verify JWT"** e salva.

Controllo: apri `https://CODICE-PROGETTO.supabase.co/functions/v1/ds`
Devi vedere `{"ok":true,"servizio":"ds","sezioni":["s","richiesta","admin"]}`.
Se vedi un errore 401, "Verify JWT" è ancora attivo.

## Passo 5: collegare il sito

Nel Terminale:

    cd ~/danova_allestimenti
    python3 strumenti/attiva-area-privata.py CODICE-PROGETTO

Scrive il codice in `assets/js/ds-live.js` e `private_area/index.html`. Prima di questo passo lo script
delle statistiche è già nelle pagine ma resta spento: non succede niente.

## Passo 6: pubblicare e provare

1. Pubblica come sempre (commit e push su GitHub).
2. Apri `danovastand.com/private_area/` ed entra con `ADMIN_PASSWORD`.
3. Da ogni tuo computer e telefono apri una volta `danovastand.com/?dslive=no`: le tue visite non verranno contate.
4. Da un telefono non escluso apri una pagina fiera, clicca WhatsApp e invia il modulo "Richiedi lo stand":
   in **Live** compare la visita, in **Richieste** la richiesta.

Se qualcosa non va: Supabase → Edge Functions → `ds` → **Logs**.

---

## Da sapere

- **Sicurezza:** RLS attiva su tutte le tabelle, nessuna regola pubblica: le legge e scrive solo la funzione `ds`.
  La dashboard si apre solo con la password; l'accesso dura 12 ore.
- **Privacy:** l'indirizzo IP non viene salvato. I conteggi sono anonimi; clic, sezioni lette e moduli
  solo per chi accetta il banner. Cookie policy e privacy (IT, EN, DE, FR, ES) sono state aggiornate dallo
  script: falle comunque rileggere a chi segue la parte legale.
- **Banner:** compare alla prima visita (non sulle pagine `/render/`). Per toglierlo: in `assets/js/ds-live.js`
  metti `var MOSTRA_BANNER = false;` (restano solo i conteggi anonimi).
- **Pagine render dei clienti:** le visite a `/render/...` vengono contate: in Storico e Persone vedi quando
  il cliente ha aperto il suo progetto.
- **Dopo `migra-da-danovatech.py`** rilancia `python3 strumenti/attiva-area-privata.py` (rimette lo script
  nelle pagine e i testi legali).
- **Cambiare password della dashboard:** Supabase → Edge Functions → Secrets → `ADMIN_PASSWORD`.
- **Piano gratuito:** 500.000 chiamate al mese. Ogni visitatore ne usa qualche decina. Controlla in Supabase → Usage.

---

## Più siti nella stessa area privata (22/11/2026)

La dashboard mostra anche **Danova Costruzioni** (danovacostruzioni.it) e **Danova Tech** (danova-tech.com):
si sceglie il sito dal menu giallo in alto a sinistra (c'è anche "Tutti i siti").
Stesso database, stessa funzione `ds`: ogni sito manda il proprio nome con le visite e le richieste.

- `assets/js/ds-live.js` è **lo stesso file** nei tre siti (il sito si riconosce dal dominio).
  Se lo modifichi qui, ricopialo negli altri con lo script qui sotto.
- Collegare / aggiornare gli altri siti (mette lo script nelle pagine e aggiorna cookie policy e privacy):

      python3 strumenti/attiva-area-privata.py --sito costruzioni ~/danova_costruzioni
      python3 strumenti/attiva-area-privata.py --sito tech ~/Desktop/dantech/danovatech

- Il popup −3% newsletter e la fascia preventivo restano solo su Danova Stand.
- "Non contare le mie visite": il link `?dslive=no` va aperto una volta **per ogni sito**.
- Le visite e richieste raccolte prima di questo aggiornamento risultano di Danova Stand.

---

## Scheda "Clienti & lavori" (aggiunta il 23/11/2026)

Rubrica dei clienti (anche potenziali) e dei lavori con le date di **produzione, montaggio, fiera e smontaggio**:
calendario del mese (avvisa con ⚠ quando più montaggi/smontaggi cadono lo stesso giorno), agenda dei prossimi 60 giorni,
elenco lavori, CSV e calendario da aggiungere al telefono. Dalla scheda Richieste: «➕ Salva tra i clienti».

Per attivarla basta **ripubblicare la funzione**: Edge Functions → `ds` → **Code** → incolla tutto `2-edge-function-ds.ts` → **Deploy**.
Le tabelle `clienti` e `lavori` si creano da sole al primo accesso. "Verify JWT" deve restare disattivato.

---

## Newstands nell'area privata (25/11/2026)

Nel menu giallo c'è anche **Newstands** (newstandsallestimenti.com). Stesso database e stessa funzione `ds`, nome breve `newstand`.

- Su Newstands `assets/js/ds-live.js` è già copiato e lo script è nei modelli del generatore (`_build/build.py` e
  `_build/home.tpl.html`): resta anche quando rigeneri il sito con `python3 _build/build.py`.
- Su Newstands non si caricano popup −3%, fascia preventivo e fumetto (`ds-conversioni.js`): sono di Danova.
- Il banner cookie su Newstands non ha il link alla cookie policy, perché il sito non ha ancora quella pagina.
- **Da fare in Supabase:** Edge Functions → `ds` → **Code** → incolla tutto `2-edge-function-ds.ts` → **Deploy**.
  Se nei Secrets esiste `DS_ORIGINI`, aggiungi in fondo `,https://newstandsallestimenti.com,https://www.newstandsallestimenti.com`.
- "Non contare le mie visite": apri una volta `newstandsallestimenti.com/?dslive=no`.

---

## Scheda Bing: inviare i link a Bing con un pulsante (01/12/2026)

Nella dashboard c'è la scheda **Bing**. Il pulsante **Invia i prossimi 100 a Bing** fa quello che prima
si faceva a mano in Bing Webmaster Tools → URL Submission.

**Una volta sola:**

1. Bing Webmaster Tools → ingranaggio **Impostazioni** (in alto a destra) → **API access** → **API Key** → **Generate** e copiate la chiave.
2. Supabase → **Edge Functions → Secrets** → **Add new secret**: nome `BING_API_KEY`, valore = la chiave.
3. Ripubblicate la funzione `ds`: Edge Functions → `ds` → **Code** → incollate tutto `2-edge-function-ds.ts` → **Deploy**.
   (La tabella `bing_inviati` si crea da sola al primo clic.)

**Ogni volta:**

1. Mettete i link, uno per riga, in `private_area/bing-lista.txt` e pubblicate il sito (push).
   Se il file non c'è o è vuoto, il pulsante usa la `sitemap.xml` del sito scelto in alto.
2. Dashboard → **Bing** → **Invia i prossimi 100 a Bing**. Ogni clic manda i successivi; quelli già
   inviati vengono saltati (lo storico è nella tabella `bing_inviati`).
3. Il numero si può cambiare (fino a 500), ma non supera mai la quota giornaliera che Bing mostra nella scheda.

Link mandati a mano dal sito di Bing: incollateli in "Segna come già inviati", così il pulsante non li rimanda.

---

## Scheda Google: quali pagine non sono ancora su Google + sitemap automatica (01/12/2026)

La scheda **Google** controlla le pagine della sitemap del sito scelto in alto con l'API "Controllo URL"
di Search Console e mostra quelle **non** ancora su Google, con il motivo e il pulsante "Apri in Search Console"
per chiedere l'indicizzazione a mano (Google non permette di farlo via API per pagine normali).
Limite di Google: circa 2.000 controlli al giorno per sito. Le pagine già su Google si ricontrollano dopo 14 giorni,
le altre dopo 20 ore. Il pulsante "Reinvia la sitemap a Google" fa lo stesso di Search Console → Sitemap.

**Una volta sola (vale per tutti i siti):**

1. console.cloud.google.com → crea un progetto (es. `danova-search-console`).
2. **API e servizi → Libreria** → cerca **Google Search Console API** → **Abilita**.
3. **IAM e amministrazione → Account di servizio** → **Crea account di servizio** (nome es. `search-console`), nessun ruolo → Fine.
4. Apri l'account creato → **Chiavi** → **Aggiungi chiave → Crea nuova chiave → JSON**: si scarica un file `.json`. Tenetelo privato.
5. Copiate l'email dell'account (tipo `search-console@danova-search-console.iam.gserviceaccount.com`).
6. Search Console → per **ogni** proprietà (danovastand.com, danovacostruzioni.it…) → **Impostazioni → Utenti e autorizzazioni →
   Aggiungi utente** → incollate l'email → autorizzazione **Proprietario**.
7. Supabase → **Edge Functions → Secrets** → `GOOGLE_SA_JSON` = tutto il contenuto del file `.json`.
8. Ripubblicate la funzione `ds` (incollate di nuovo `2-edge-function-ds.ts` → Deploy).

**Sitemap automatica dopo ogni pubblicazione:** in GitHub, nei repository `danovaallestimenti` e `danovacostruzioni`:
**Settings → Secrets and variables → Actions → New repository secret** → nome `GOOGLE_SA_JSON`, valore = tutto il file `.json`.
Da lì ogni push reinvia la sitemap a Google (Danova Stand: ultimo passo di `pubblica.yml`;
Danova Costruzioni: `.github/workflows/sitemap-google.yml`). Senza il segreto il passo viene saltato, il sito si pubblica lo stesso.

## Bing: invio automatico ogni mattina (6/12/2026)
GitHub Actions (`.github/workflows/bing-giornaliero.yml`, ore 6:41) lancia `strumenti/bing-giornaliero.py`,
che chiede alla funzione `ds` (azione `bing_auto`) di mandare a Bing le 100 pagine successive della sitemap,
anche quelle già inviate; finita la sitemap riparte. Ogni giro finisce nella tabella `bing_auto` (si crea da sola)
e si vede nella scheda **Bing** dell'area privata, sezione "Invio automatico ogni mattina", con il pulsante
"Manda ora il prossimo gruppo".
- GitHub si presenta alla funzione con la chiave Bing: il segreto GitHub `BING_API_KEY` deve essere
  **identico** al segreto `BING_API_KEY` di Supabase. Se generate una chiave nuova, aggiornatela in tutti e due.
- Se Bing rifiuta l'invio, la funzione ripiega su IndexNow; se la funzione non risponde, lo script invia da solo
  (in quel caso il giro non compare nella scheda).

## Bing: reinviare le pagine quando si vuole (8/12/2026)
**Da fare una volta:** ripubblicate la funzione `ds` (incollate di nuovo `2-edge-function-ds.ts` → Deploy).
- Finita la lista, il pulsante principale diventa **Reinvia N link a Bing** (parte da quelli fermi da più tempo).
- **Reinvia pagine a Bing**: scegliete le pagine dalla sitemap o incollate i link, anche già inviati.
- Finita la quota Bing del giorno, il resto parte con IndexNow (solo danovastand.com, che ha la chiave).
- I reinvii sono nella tabella `bing_reinvii` (si crea da sola).
- L'invio automatico del mattino vale per Danova Stand e Danova Costruzioni. Ogni giorno usa tutta la quota Bing disponibile (massimo 500 pagine per sito).

## Google: controllo automatico ogni mattina e 11 pagine del giorno (8/12/2026)
GitHub (`google-giornaliero.yml`) reinvia la sitemap e controlla le pagine di Danova Stand e Danova Costruzioni.
La scheda **Google** propone 11 pagine al giorno da chiedere a mano in Search Console; premete **Fatta** dopo ognuna.
Tabelle `google_richieste` e `google_opzioni` (si creano da sole). Serve ripubblicare la funzione `ds`.

## Moduli su Supabase al posto di FormSubmit (8/12/2026)
FormSubmit non risponde più (errore 521): i moduli di danovastand.com ora salvano direttamente in Supabase (scheda **Richieste**).
Le parti più in alto di questa guida che citano le email di FormSubmit non valgono più.
A ogni richiesta la funzione manda anche un'email a info@danova-tech.com. **Da fare una volta:**
1. Supabase → **Edge Functions → Secrets** → `SMTP_PASSWORD` = password della casella info@danova-tech.com (Aruba).
2. Ripubblicate la funzione `ds` (incollate tutto `2-edge-function-ds.ts` → Deploy). "Verify JWT" resta disattivato.
Se l'email non arriva: Edge Functions → `ds` → **Logs**, cercate `background` o `email`.

## Rendimento su Bing e Google, con email (10/12/2026, come su Pan.door.a)
In fondo alle schede **Bing** e **Google** dell'area privata c'è la sezione **Rendimento** del sito scelto in alto:
- **Bing**: clic e visualizzazioni della settimana (con quella prima), pagine da migliorare, pagine in calo, errori di scansione.
- **Google**: clic e visualizzazioni, clic da chi cercava già Danova e da chi no, pagine da migliorare per Paese,
  pagine doppione (due pagine dello stesso sito sulla stessa ricerca), pagine uscite da Google, pagine in calo.
- "Aggiorna i dati" li legge subito; "Mandami l'email adesso" manda il riepilogo.

**Ogni mattina in automatico** (Danova Stand e Danova Costruzioni): GitHub (`.github/workflows/rendimento-giornaliero.yml`,
verso le 7:03) lancia `strumenti/rendimento-giornaliero.py`, che chiama la funzione `ds` (azione `rend_auto`, stessa chiave
`BING_API_KEY` degli altri automatismi). Email:
- subito, se su Bing spuntano **errori nuovi** o se una pagina **esce da Google** (la prima volta gli errori si memorizzano soltanto);
- ogni **lunedì**, un riepilogo per sito con Google e Bing insieme.

Le email partono dalla casella delle richieste (`SMTP_PASSWORD`) e arrivano a `REND_MAIL_A`; se non c'è, a `MAIL_A`, se no a info@danova-tech.com.
Il pulsante **Accendi/Spegni** è lo stesso nelle due schede (tabella `rend_opzioni`). Altre tabelle nuove, si creano da sole:
`bing_rend`, `bing_errori`, `google_uscite`.

**Da fare una volta:** ripubblicate la funzione `ds` (Edge Functions → `ds` → **Code** → incollate tutto `2-edge-function-ds.ts` → **Deploy**;
"Verify JWT" resta disattivato). Facoltativo: segreto `REND_MAIL_A` per mandare queste email a un'altra casella.
Per Google serve che l'account di servizio veda anche i **dati sul rendimento** (con il ruolo Proprietario già dato li vede).
