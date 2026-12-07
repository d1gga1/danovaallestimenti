#!/usr/bin/env python3
"""Danova Stand: toglie dal sito le fiere concluse e le porta alla prossima edizione (7/12/2026). Idempotente.

    python3 strumenti/aggiorna-fiere-concluse.py      # una volta al mese, e dopo migra-da-danovatech.py
    poi: ottimizza-geo.py, genera-feed-e-testo.py (per ultimi)

Perche': calendari e FAQ dicevano "le prossime fiere sono EIMA, EICMA..." con fiere gia' finite. Il JavaScript le nascondeva
a chi visita, ma Bing, ChatGPT e gli altri assistenti leggono l'HTML e trovavano informazioni scadute.
- calendari: via le fiere concluse (elenco, dati strutturati, FAQ, frasi iniziali, conteggi); se esiste la pagina
  /stand-<fiera>/ con la prossima edizione, la fiera resta con la data nuova; i nomi linkano la pagina della fiera;
- MEDICA, METSTRADE, Cibus: pagine portate al 2027 (IT, EN, ZH);
- home: riquadro "Prossime fiere" con link alle pagine fiera dei prossimi mesi, anni aggiornati nei link,
  foto degli stand veri spostate in alto;
- "ad Amsterdam / ad Amburgo / ad Arezzo" nei titoli.
"""
import datetime, glob, html, json, os, re
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); os.chdir(ROOT)
OGGI = os.environ.get('OGGI') or datetime.date.today().isoformat()
MESI = 'gennaio febbraio marzo aprile maggio giugno luglio agosto settembre ottobre novembre dicembre'.split()
AB = [m[:3] for m in MESI]
TBC = 'date da confermare'
leggi = lambda f: open(f, encoding='utf-8').read()
cambiati = []
def scrivi(f, s, s0):
    if s != s0:
        open(f, 'w', encoding='utf-8').write(s); cambiati.append(f)

# id nel calendario -> cartella della pagina fiera (quando il calendario non la linka gia')
PAG = {'sial': 'stand-sial-paris', 'electronica': 'stand-electronica', 'medica': 'stand-medica', 'metstrade': 'stand-metstrade',
 'sirha': 'stand-sirha-lyon', 'heimtextil': 'stand-heimtextil', 'maison-objet': 'stand-maison-et-objet',
 'maison-objet-set': 'stand-maison-et-objet', 'fitur': 'stand-fitur', 'ambiente': 'stand-ambiente-francoforte',
 'spielwarenmesse': 'stand-spielwarenmesse', 'fruit-logistica': 'stand-fruit-logistica', 'bit': 'stand-bit-milano',
 'wine-paris': 'stand-wine-paris', 'mercanteinfiera': 'stand-mercanteinfiera', 'mwc': 'stand-mwc-barcellona',
 'prowein': 'stand-prowein', 'ish': 'stand-ish-francoforte', 'hannover-messe': 'stand-hannover-messe',
 'salone-libro': 'stand-salone-del-libro', 'interzum': 'stand-interzum', 'sps-italia': 'stand-sps-italia',
 'gamescom': 'stand-gamescom', 'salone-nautico': 'stand-salone-nautico-genova', 'ifa': 'stand-ifa-berlino',
 'fruit-attraction': 'stand-fruit-attraction', 'anuga': 'stand-anuga', 'agritechnica': 'stand-agritechnica',
 'motor-bike-expo': 'stand-motor-bike-expo'}

# ------------------------------------------------------------------ 1. pagine fiera concluse
TITOLI = {'stand-cibus/index.html': [('Stand Cibus 2026: allestimento', 'Stand Cibus 2027: allestimento'),
   ('<span>Cibus Tec: 27–30 ottobre 2026</span>', ''), ('<br>Cibus Tec: 27–30 ottobre 2026', '')]}
NUOVE = {'medica': ('MEDICA', '2026-11-16', '2026-11-19', '2027-11-15', '2027-11-18', '16–19', '15–18', '16日至19日', '15日至18日'),
         'metstrade': ('METSTRADE', '2026-11-17', '2026-11-19', '2027-11-16', '2027-11-18', '17–19', '16–18', '17日至19日', '16日至18日')}
for k, (N, s0, e0, s1, e1, g0, g1, z0, z1) in NUOVE.items():
    for f in (f'stand-{k}/index.html', f'en/{k}-stand-builder/index.html', f'zh/{k}-stand/index.html', f'zh-hant/{k}-stand/index.html'):
        h = h0 = leggi(f)
        if s0 not in h: continue
        for a, b in [(s0, s1), (e0, e1), (f'{g0} novembre 2026', f'{g1} novembre 2027'), (f'{g0} November 2026', f'{g1} November 2027'),
                     (f'2026年11月{z0}', f'2027年11月{z1}'), (f'{N} Stand Builder 2026', f'{N} Stand Builder 2027'),
                     (f'Stand {N} 2026:', f'Stand {N} 2027:'), (f'{N} 2026 stand builder', f'{N} 2027 stand builder'),
                     (f'Exhibition stands · {N} 2026', f'Exhibition stands · {N} 2027'), (f'· {N} 2026</div>', f'· {N} 2027</div>'),
                     (f'Exhibiting at {N} 2026?', f'Exhibiting at {N} 2027?'), (f'{N}%202026', f'{N}%202027'),
                     (f'value="{N} 2026', f'value="{N} 2027'), (f'参加{N} 2026', f'参加{N} 2027'), (f'參加{N} 2026', f'參加{N} 2027')]:
            h = h.replace(a, b)
        h = re.sub(r'(value="[^"]*）)2026"', r'\g<1>2027"', h)
        h = re.sub(r'2026(年[^<"]{0,30}%s)' % N, r'2027\1', h) if f.startswith('zh') else h
        scrivi(f, h, h0)
for f, rr in TITOLI.items():
    h = h0 = leggi(f)
    for a, b in rr: h = h.replace(a, b)
    scrivi(f, h, h0)

def jsonld(h, fn):
    def r(m):
        o = json.loads(m.group(1)); p = json.dumps(o, ensure_ascii=False, indent=2)
        if m.group(1).strip() != p: return m.group(0)          # formato diverso: non toccare
        fn(o); q = json.dumps(o, ensure_ascii=False, indent=2)
        return m.group(0).replace(m.group(1).strip(), q) if p != q else m.group(0)
    return re.sub(r'<script type="application/ld\+json">(.*?)</script>', r, h, flags=re.S)
def tipo(o, t): x = o.get('@type'); return t == x or (isinstance(x, list) and t in x)

def via_cibustec(o):
    o['@graph'] = [g for g in o['@graph'] if not (tipo(g, 'BusinessEvent') and g.get('endDate', '9') < OGGI)]
f = 'stand-cibus/index.html'; h0 = leggi(f); scrivi(f, jsonld(h0, via_cibustec), h0)

for f in glob.glob('**/stand-*/index.html', recursive=True):
    if f.startswith(('strumenti', 'render', 'private')): continue
    h = h0 = leggi(f)
    h = re.sub(r'allestitore a (?=Amsterdam|Amburgo|Arezzo)', 'allestitore ad ', h)
    h = re.sub(r'allestimento a (?=Amsterdam|Amburgo|Arezzo)', 'allestimento ad ', h)
    scrivi(f, h, h0)

# ------------------------------------------------------------------ 2. calendari
def data_pagina(cartella):
    """prossima edizione letta dai dati strutturati della pagina fiera"""
    f = f'{cartella}/index.html'
    if not os.path.exists(f): return None
    h = leggi(f)
    s = re.findall(r'"startDate":\s*"([^"]+)"', h); e = re.findall(r'"endDate":\s*"([^"]+)"', h)
    if not s or e[0] < OGGI[:len(e[0])] or len(s[0]) < 7: return None
    if len(s[0]) == 10 and s[0][:7] != e[0][:7]: return None
    return s[0], e[0]
def testo_data(s, e):
    a, m = s[:4], MESI[int(s[5:7]) - 1]
    return f'{int(s[8:])}–{int(e[8:])} {m} {a}' if len(s) == 10 else f'{m} {a} ({TBC})'
def leggi_data(t):
    """'17–21 ottobre 2026' / '31 ottobre – 8 novembre 2026' / 'gennaio 2027 (date da confermare)' -> inizio, fine"""
    m = re.match(r'(\d+)(?: (\w+))? ?–? ?(\d+)? ?(\w+) (\d{4})', t)
    if m:
        g, m1, g2, m2, a = m.groups(); f_ = f'{a}-{MESI.index(m2)+1:02d}-{int(g2 or g):02d}'
        return f'{a}-{MESI.index(m1 or m2)+1:02d}-{int(g):02d}', f_
    m = re.match(r'(\w+) (\d{4})', t)
    if m and m.group(1) in MESI: p = f'{m.group(2)}-{MESI.index(m.group(1))+1:02d}'; return p, p + '-31'
    raise ValueError(t)

MAIN = 'calendario-fiere/index.html'
paese = dict(re.findall(r'data-id="([^"]+)" data-paese="([^"]+)"', leggi(MAIN)))
for li in re.findall(r'<li class="cal-ev".*?</li>', leggi(MAIN), re.S):
    i = re.search(r'id="f-([^"]+)"', li).group(1); m = re.search(r'href="/(stand-[^"/]+)/"', li)
    if m: PAG.setdefault(i, m.group(1))
PAG.pop('cibus-tec', None)

class Ev:
    def __init__(s, li):
        s.li = li; s.id = re.search(r'id="f-([^"]+)"', li).group(1)
        req = html.unescape(re.search(r'data-req="([^"]+)"', li).group(1))
        testa, s.quando = req.rsplit(', ', 1); s.nome, s.citta = testa.rsplit(' – ', 1)
        s.ini, s.fine = leggi_data(s.quando)
    def sistema(s):
        """nuova data se conclusa (o data certa se prima era da confermare); False = da togliere"""
        cart = PAG.get(s.id); d = data_pagina(cart) if cart else None
        # maison-objet e maison-objet-set condividono la pagina: la data della pagina vale per una sola
        if s.fine < OGGI:
            if not d: return False
            s.metti(*d)
        elif TBC in s.quando and d and len(d[0]) == 10 and d[0][:7] == s.ini[:7]: s.metti(*d)
        if cart and os.path.exists(cart) and f'href="/{cart}/"' not in s.li:
            s.li = re.sub(r'<h4>([^<]+)', lambda m: f'<h4><a href="/{cart}/">{m.group(1)}</a>', s.li, count=1)
            s.li = s.li.replace('</button>', f'</button><a class="cal-btn g" href="/{cart}/">Scheda stand</a>', 1)
        return True
    def metti(s, a, b):
        nuovo, tbc = testo_data(a, b), len(a) < 10; L = s.li.replace(s.quando, nuovo)
        ab, an = AB[int(a[5:7]) - 1], a[:4]
        if 'data-mese' in L:
            L = re.sub(r'data-mese="[^"]+"', f'data-mese="{a[:7]}"', L); L = re.sub(r'data-end="[^"]+"', f'data-end="{b if not tbc else a + "-30"}"', L)
            d = f'{ab}.<i>{an}</i>' if tbc else f'{int(a[8:])}–{int(b[8:])} {ab}<i>{an}</i>'
        else: d = (f'{ab}.' if tbc else str(int(a[8:]))) + f'<i>{ab} {an}</i>'
        L = re.sub(r'<div class="d">.*?</div>', f'<div class="d">{d}</div>', L, count=1)
        L = L.replace(f'<span class="tag tbc">{TBC}</span>', '')
        L = re.sub(r' · 3–4 novembre giornate stampa[^<]*', '', L)
        if tbc: L = L.replace('</h4>', f'<span class="tag tbc">{TBC}</span></h4>', 1)
        s.li, s.quando = L, nuovo; s.ini, s.fine = leggi_data(nuovo)

def ad(c): return ('ad ' if c[0] == 'A' else 'a ') + c
g = datetime.date.fromisoformat(OGGI); AGG = f'{g.day} {MESI[g.month-1]} {g.year}'
for f in sorted(glob.glob('calendario-fiere*/index.html')):
    h = h0 = leggi(f); main = f == MAIN
    tutti = [Ev(x) for x in re.findall(r'<li class="cal-ev".*?</li>', h, re.S)]
    vive = [x for x in tutti if x.sistema()]
    vive.sort(key=lambda x: (x.ini if len(x.ini) == 10 else x.ini + '-00', x.nome)); ok = {x.id for x in vive}; perid = {x.id: x for x in vive}
    blocco = lambda xs: '\n      ' + '\n      '.join(x.li for x in xs) + '\n    '
    if main:
        i = h.index('<div class="cal-mese"'); j = h.rindex('<li class="cal-ev"'); j = h.index('</div>', h.index('</ul>', j)) + 6
        mesi = sorted({x.ini[:7] for x in vive}); nomem = lambda m: f'{MESI[int(m[5:])-1].capitalize()} {m[:4]}'
        out = '\n    '.join(f'<div class="cal-mese" data-mese="{m}">\n      <h3>{nomem(m)}</h3>\n      <ul class="cal-list">'
                            + blocco([x for x in vive if x.ini[:7] == m]) + '  </ul>\n    </div>' for m in mesi)
        h = h[:i] + out + h[j:]
        h = re.sub(r'(<option value="">Tutti i mesi</option>).*?(</select>)', lambda m: m.group(1) + ''.join(f'<option value="{x}">{nomem(x)}</option>' for x in mesi) + m.group(2), h, flags=re.S)
        n, it = len(vive), sum('data-paese="IT"' in x.li for x in vive); np = len(set(re.findall(r'data-paese="(\w+)"', out)))
        h = re.sub(r'\d+ manifestazioni in \d+ paesi', f'{n} manifestazioni in {np} paesi', h)
        h = re.sub(r'<span>\d+ fiere</span><span>\d+ in Italia</span><span>\d+ paesi</span>', f'<span>{n} fiere</span><span>{it} in Italia</span><span>{np} paesi</span>', h)
        h = re.sub(r'\d+ fiere in calendario', f'{n} fiere in calendario', h)
    else:
        ult = iter(range(9)); quale = []
        def lista(m):
            ids = re.findall(r'id="f-([^"]+)"', m.group(0)); xs = [x for x in vive if x.id in ids]; quale.append(len(xs))
            return '<ul class="cal-list">' + blocco(xs) + '</ul>'
        h = re.sub(r'<ul class="cal-list">.*?</ul>', lista, h, flags=re.S)
        settore = 'Le prossime sono:' in h
        # frase "Le prossime ... sono:" (FAQ visibile e FAQ nei dati strutturati) e frase iniziale
        voci = '; '.join(x.nome + (f' {ad(x.citta)}' if settore else '') + f' ({x.quando})' for x in vive[:6])
        for q, esc in ((voci, True), ):
            h = re.sub(r'(>[^<"]*?(?:Le prossime|Le prossime fiere[^<:]*?) sono: )(.*?)(\.(?:</p>| Le date sono))', lambda m: m.group(1) + html.escape(q, quote=False).replace('&amp;', '&') + m.group(3), h)
        nomi = ', '.join(x.nome for x in vive[:4])
        h = re.sub(r'((?:nei prossimi mesi|Le prossime): )[^<]*?( e le altre[.,])', lambda m: m.group(1) + nomi + m.group(2), h)
        def faq(o):
            for gx in o.get('@graph', [o]):
                if tipo(gx, 'FAQPage'):
                    for d in gx['mainEntity']:
                        a = d['acceptedAnswer']
                        a['text'] = re.sub(r'((?:Le prossime|Le prossime fiere[^:]*?) sono: )(.*?)(\.$|\. Le date sono)', lambda m: m.group(1) + voci + m.group(3), a['text'])
        h = jsonld(h, faq)
        n = len(vive); h = re.sub(r'<span>\d+ fiere</span>', f'<span>{n} fiere</span>', h)
        it = sum(1 for x in vive if paese.get(x.id, 'IT') == 'IT')
        if len(quale) == 2: it = quale[0]
        elif re.search(r'<span>0 in Italia</span>', h): it = 0
        if re.search(r'<span>\d+ in Italia</span>', h):
            h = re.sub(r'<span>\d+ in Italia</span><span>\d+ all\'estero</span>', f"<span>{it} in Italia</span><span>{n-it} all'estero</span>", h)
    def eventi(o):
        for gx in o.get('@graph', [o]):
            if not (tipo(gx, 'ItemList') and gx['itemListElement'] and isinstance(gx['itemListElement'][0].get('item'), dict)): continue
            el = []
            for x in gx['itemListElement']:
                ev = x['item']
                if ev.get('endDate', '9') < OGGI:
                    v = next((y for y in vive if y.nome == ev['name'] and len(y.ini) == 10), None)
                    if not v: continue
                    ev['startDate'], ev['endDate'] = v.ini, v.fine
                el.append(x)
            el.sort(key=lambda x: x['item'].get('startDate', '9'))
            for i, x in enumerate(el): x['position'] = i + 1
            gx['itemListElement'] = el
            if 'numberOfItems' in gx: gx['numberOfItems'] = len(el)
    h = jsonld(h, eventi)
    if f.startswith('calendario-fiere-rimini'):
        h = h.replace('Ecomondo 3–6 novembre 2026, Sigep World 23–27 gennaio 2027, KEY, Macfrut, RiminiWellness.', 'Sigep World 23–27 gennaio 2027, KEY 10–12 marzo, Macfrut, RiminiWellness, Ecomondo.')
    if re.sub(r'\s+', '', h) != re.sub(r'\s+', '', h0):
        h = re.sub(r"Aggiornato (?:al|all’)\s?\d+ \w+ 20\d\d", f"Aggiornato {'all’' if g.day in (8, 11) else 'al '}{AGG}", h)
        scrivi(f, h, h0)
        print(f, 'tolte', len(tutti) - len(vive), 'restano', len(vive))

# ------------------------------------------------------------------ 3. home e link con l'anno vecchio
# (solo in home: cambiare l'etichetta in 850 pagine le farebbe sembrare tutte aggiornate senza motivo)
f = 'index.html'; h = h0 = leggi(f)
def anno(m):
    p = m.group(2)
    if not os.path.exists(f'{p}/index.html'): return m.group(0)
    t = re.search(r'<title>.*?\b(20\d\d)\b', leggi(f'{p}/index.html'))
    return m.group(1) + re.sub(r'20\d\d', t.group(1), m.group(3)) if t else m.group(0)
i, j = h.index('<section id="fiere">'), h.index('<section id="citta">')
sez = re.sub(r'(<a href="/(stand-[^"/]+)/">)([^<]*20\d\d[^<]*)', anno, h[i:j]); h = h[:i] + sez + h[j:]
h = re.sub(r'(<a [^>]*href="/calendario-fiere[^"]*"[^>]*>[^<]*?)2026–2027', r'\g<1>2027', h)
h = h.replace('fiere 2026–2027.</span>', 'fiere 2027.</span>')
h = re.sub(r'<!--ds-prossime-->.*?<!--/ds-prossime-->\n?', '', h, flags=re.S)
pross = []
for x in [Ev(y) for y in re.findall(r'<li class="cal-ev".*?</li>', leggi(MAIN), re.S)]:
    c = PAG.get(x.id)
    if len(x.ini) == 10 and x.ini > OGGI and c and os.path.exists(c): pross.append((x, c))
limite = (g + datetime.timedelta(days=150)).isoformat()
ital = [p for p in pross if 'data-paese="IT"' in p[0].li and p[0].ini < limite][:16]
est = [p for p in pross if 'data-paese="IT"' not in p[0].li and p[0].ini < limite][:12]
lk = lambda xs: '\n      '.join(f'<a href="/{c}/">Stand {html.escape(x.nome, quote=False)} · {x.citta}, {x.quando}</a>' for x, c in xs)
bl = f'''<!--ds-prossime--><section id="prossime-fiere">
  <div class="wrap">
    <div class="sec-head">
      <h2 class="title" data-rv="up">Prossime fiere: <span class="grad">stand ancora in tempo.</span></h2>
      <p class="lead" data-rv="up">Le fiere dei prossimi mesi in ordine di data. Per uno stand preallestito o modulare bastano spesso poche settimane: scegli la fiera e <a href="#richiesta">chiedi il preventivo</a>, rispondiamo tutti i giorni.</p>
    </div>
    <h3>In Italia</h3>
    <div class="pg-altri" data-rv="up">{lk(ital)}</div>
    <h3 style="margin-top:28px">All'estero</h3>
    <div class="pg-altri" data-rv="up">{lk(est)}</div>
  </div>
</section>
<!--/ds-prossime-->
'''
h = h.replace('<section id="come">', bl + '<section id="come">', 1)
h = h.replace('<a href="#fiere" class="btn btn-g"', '<a href="#prossime-fiere" class="btn btn-g"', 1)
scrivi(f, h, h0)
print(len(cambiati), 'scritture,', len(set(cambiati)), 'pagine cambiate')
