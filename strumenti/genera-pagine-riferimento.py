#!/usr/bin/env python3
"""Pagine di riferimento per Google, Bing e assistenti AI (12/12/2026). Idempotente.

Crea:
  /glossario-fieristico/                              glossario IT (DefinedTermSet + FAQ)
  /en/trade-show-glossary/                            glossario EN con i termini italiani (per espositori esteri)
  /guide/stand-preallestito-modulare-o-su-misura/     confronto dei tre tipi di stand
  /guide/carnet-ata-spedire-stand-all-estero/         dogana e carnet ATA per fiere fuori UE
  /allestimento-mostra-fotografica/                   servizio (query "allestimento mostra fotografica", 140/mese)
  /domande-frequenti/                                 tutte le domande frequenti in una pagina (FAQPage)
e poi: sitemap, llms.txt (Pagine principali), riquadro Guide della home, link "Approfondisci" nelle pagine vicine,
description troppo lunghe (DESC_CORTE).

Modelli: guide/materiali-ignifughi-stand (IT) e en/exhibiting-at-trade-fairs-in-italy (EN): head, menu, modulo e footer
restano quelli del modello. Testi dei glossari in strumenti/riferimento_testi.py.

Ordine: dopo tutti gli altri script e prima di ottimizza-geo.py e genera-feed-e-testo.py.
Uso: python3 strumenti/genera-pagine-riferimento.py   (dalla cartella del sito)
"""
import html, json, os, re, struct, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from riferimento_testi import GLOSSARIO_IT, GLOSSARIO_EN

SITE = 'https://danovastand.com'
OGGI = '2026-12-12'
ORG = {'@id': SITE + '/#organization'}
TPL = {'it': 'guide/materiali-ignifughi-stand/index.html', 'en': 'en/exhibiting-at-trade-fairs-in-italy/index.html'}


def e(t): return html.escape(t, quote=True)
def testo(h): return re.sub(r'\s+', ' ', html.unescape(re.sub(r'<[^>]+>', '', h))).strip()


# ------------------------------------------------------------------ immagini (dimensioni vere, alt gia' usati nel sito)
def dim_webp(p):
    b = open(p, 'rb').read(40)
    if b[12:16] == b'VP8X': return 1 + int.from_bytes(b[24:27], 'little'), 1 + int.from_bytes(b[27:30], 'little')
    if b[12:16] == b'VP8L':
        v = int.from_bytes(b[21:25], 'little'); return (v & 0x3FFF) + 1, ((v >> 14) & 0x3FFF) + 1
    w, h = struct.unpack('<HH', b[26:30]); return w & 0x3FFF, h & 0x3FFF


_ALT = {('progetto-stand-tavolo-disegni', 'en'): (
    'Render of a design table with stand plans and elevations, a model of a double-decker stand and a 3D render on a laptop',
    'Project render: plans, elevations and 3D render of a stand on the design table.')}
def alt_di(nome, lingua):
    """alt e didascalia gia' scritti per questa immagine in una pagina della stessa lingua"""
    k = (nome, lingua)
    if k in _ALT: return _ALT[k]
    pref = 'en/' if lingua == 'en' else ''
    cand = ['allestimento-mostre/index.html', 'stand-modulari/index.html', 'stand-preallestiti/index.html',
            'allestimenti-fieristici-estero/index.html', 'chi-siamo/index.html', 'progettazione-stand-fieristici/index.html',
            'en/exhibition-stand-builder-italy/index.html', 'en/exhibition-stand-builder-europe/index.html',
            'en/exhibiting-at-trade-fairs-in-italy/index.html', 'index.html']
    import glob
    cand += sorted(glob.glob(pref + '*/index.html'))
    for f in cand:
        if lingua == 'en' and not f.startswith('en/'): continue
        if lingua == 'it' and re.match(r'[a-z]{2}(-hant)?/', f): continue
        if not os.path.exists(f): continue
        s = open(f, encoding='utf-8').read()
        m = re.search(r'<figure class="fr-foto"[^>]*><img src="/assets/img/stand/%s\.webp"[^>]*alt="([^"]+)"[^>]*><figcaption>(.*?)</figcaption>' % re.escape(nome), s)
        if m:
            _ALT[k] = (html.unescape(m.group(1)), html.unescape(m.group(2))); return _ALT[k]
    for f in cand:  # seconda scelta: qualsiasi <img> con questa immagine (didascalia = alt)
        if lingua == 'en' and not f.startswith('en/'): continue
        if lingua == 'it' and re.match(r'[a-z]{2}(-hant)?/', f): continue
        if not os.path.exists(f): continue
        s = open(f, encoding='utf-8').read()
        m = re.search(r'<img [^>]*src="/assets/img/stand/%s(?:-800|-1200)?\.webp"[^>]*alt="([^"]+)"' % re.escape(nome), s)
        if m:
            a = html.unescape(m.group(1)); _ALT[k] = (a, a); return _ALT[k]
    raise SystemExit(f'manca alt per {nome} ({lingua})')


# ------------------------------------------------------------------ pezzi HTML
def sezione(id_, titolo, corpo, eyebrow=''):
    eb = f'\n      <div class="eyebrow mono" data-scramble>{eyebrow}</div>' if eyebrow else ''
    return (f'<section id="{id_}">\n  <div class="wrap">\n    <div class="sec-head">{eb}\n'
            f'      <h2 class="title" data-rv="up">{titolo}</h2>\n    </div>\n{corpo}\n  </div>\n</section>\n')


def p(*par): return '    <div class="pg-testo" data-rv="up">' + ''.join(f'<p>{x}</p>' for x in par) + '</div>'
def lista(*voci): return '    <ul class="pg-lista" data-rv="up">\n' + ''.join(f'      <li>{v}</li>\n' for v in voci) + '    </ul>'


def tabella(caption, intest, righe):
    th = ''.join(f'<th scope="col">{x}</th>' for x in intest)
    tb = ''
    for r in righe:
        tb += f'<tr><th scope="row">{r[0]}</th>' + ''.join(f'<td data-label="{e(testo(intest[i+1]))}">{c}</td>' for i, c in enumerate(r[1:])) + '</tr>\n'
    return (f'    <div class="price-table-wrap" data-rv="up"><table class="price-table"><caption>{caption}</caption>\n'
            f'<thead><tr>{th}</tr></thead>\n<tbody>\n{tb}</tbody></table></div>')


def faq_html(faq, lingua):
    eb, tit = ('Domande frequenti', 'Le risposte che <span class="grad">servono davvero.</span>') if lingua == 'it' else \
              ('FAQ', 'Questions we are <span class="grad">often asked.</span>')
    voci = ''.join(f'      <details data-rv="up"><summary>{q}<span class="pm"></span></summary>\n        <div class="ans"><p>{a}</p></div></details>\n' for q, a in faq)
    return (f'<section id="faq">\n  <div class="wrap">\n    <div class="sec-head">\n      <div class="eyebrow mono" data-scramble>{eb}</div>\n'
            f'      <h2 class="title" data-rv="up">{tit}</h2>\n    </div>\n    <div class="faq">\n{voci}    </div>\n  </div>\n</section>\n')


def cta_altri(altri, lingua):
    if lingua == 'it':
        cta = ('Vuoi una mano con lo stand?', 'Dicci fiera, date e metratura: ti rispondiamo entro 24 ore con quello che serve, anche con poco preavviso. Rispondiamo tutti i giorni, festivi compresi.', 'Richiedi un preventivo gratuito', 'Approfondisci')
    else:
        cta = ('Need a hand with your stand?', 'Tell us the fair, dates and size: we reply within 24 hours with what you need, even at short notice. We answer every day, including weekends and holidays.', 'Request a free quote', 'Read more')
    links = '\n      '.join(f'<a href="{u}">{t}</a>' for u, t in altri)
    return (f'<section class="pg-cta">\n  <div class="wrap">\n    <div class="box" data-rv="up">\n      <h2 class="title">{cta[0]}</h2>\n      <p>{cta[1]}</p>\n'
            f'      <a href="#richiesta" class="btn btn-p" data-mag><span class="sheen"></span><span class="lbl">{cta[2]}</span>\n'
            f'        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></a>\n    </div>\n  </div>\n</section>\n'
            f'<section id="altri">\n  <div class="wrap">\n    <div class="sec-head"><h2 class="title" data-rv="up">{cta[3]}</h2></div>\n'
            f'    <div class="pg-altri" data-rv="up">{links}\n    </div>\n  </div>\n</section>\n')


def hero(pg, alt, cap):
    img = pg['img']; s = '/assets/img/stand/' + img
    briciole = '<em>/</em>'.join(f'<a href="{u}">{t}</a>' for t, u in pg['crumbs'][:-1]) + '<em>/</em>' + pg['crumbs'][-1][0]
    leggi = 'Leggi' if pg['lang'] == 'it' else 'Read'
    return (f'<main id="main">\n\n<div class="wrap pg-crumbs">\n  {briciole}\n</div>\n\n<section class="pg-hero">\n  <div class="wrap">\n'
            f'    <div class="eyebrow mono" data-scramble>{pg["eyebrow"]}</div>\n    <h1 data-rv="up">{pg["h1"]}</h1>\n'
            f'    <p class="lead" data-rv="up">{pg["lead"]}</p>\n    <div class="hero-cta" data-rv="up">\n'
            f'      <a href="#richiesta" class="btn btn-p" data-mag><span class="sheen"></span><span class="lbl">{pg["cta"]}</span>\n'
            f'        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"></path></svg></a>\n'
            f'      <a href="#{pg["primo"]}" class="btn btn-g" data-mag><span class="lbl">{pg.get("cta2", leggi)}</span></a>\n    </div>\n  </div>\n'
            f'  <div class="fr-hero-vis fr-hero-foto"><picture><source media="(max-width:1180px)" srcset="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7">'
            f'<img src="{s}-800.webp" srcset="{s}-800.webp 800w, {s}-1200.webp 1200w" sizes="(max-width:1180px) 0px, 440px" alt="{e(alt)}" width="800" height="600" fetchpriority="high" decoding="async"></picture></div>\n</section>\n'
            f'<!--fr-foto--><section class="fr-foto-sec"><div class="wrap"><figure class="fr-foto" data-rv="up"><img src="{s}.webp" srcset="{s}-800.webp 800w, {s}-1200.webp 1200w, {s}.webp 1600w" '
            f'sizes="(max-width: 1240px) calc(100vw - 44px), 1196px" width="{pg["_w"]}" height="{pg["_h"]}" alt="{e(alt)}" decoding="async" loading="lazy"><figcaption>{e(cap)}</figcaption></figure></div></section><!--/fr-foto-->\n')


# ------------------------------------------------------------------ JSON-LD
def ld(pg, alt, cap):
    url = SITE + '/' + pg['path']; img = SITE + '/assets/img/stand/' + pg['img'] + '.webp'
    wp = {'@type': pg.get('tipo_pagina', 'WebPage'), '@id': url + '#webpage', 'url': url, 'name': pg['title'], 'description': pg['desc'],
          'isPartOf': {'@id': SITE + '/#website'}, 'breadcrumb': {'@id': url + '#breadcrumb'}, 'inLanguage': pg['lang'],
          'datePublished': OGGI, 'dateModified': OGGI, 'primaryImageOfPage': {'@id': img + '#img'}, 'image': {'@id': img + '#img'},
          'publisher': ORG}
    nodi = [wp]
    bc = []
    for i, (t, u) in enumerate(pg['crumbs'], 1):
        x = {'@type': 'ListItem', 'position': i, 'name': testo(t)}
        if u: x['item'] = SITE + u
        bc.append(x)
    nodi.append({'@type': 'BreadcrumbList', '@id': url + '#breadcrumb', 'itemListElement': bc})
    if pg.get('articolo'):
        nodi.append({'@type': 'Article', '@id': url + '#article', 'headline': testo(pg['h1']), 'description': pg['desc'], 'inLanguage': pg['lang'],
                     'author': ORG, 'publisher': ORG, 'datePublished': OGGI, 'dateModified': OGGI,
                     'mainEntityOfPage': {'@id': url + '#webpage'}, 'image': {'@id': img + '#img'}})
        wp['about'] = {'@id': url + '#article'}
    for n in pg.get('ld_extra', []): nodi.append(n)
    nodi.append({'@type': 'FAQPage', '@id': url + '#faq', 'isPartOf': {'@id': url + '#webpage'}, 'inLanguage': pg['lang'],
                 'mainEntity': [{'@type': 'Question', 'name': testo(q), 'acceptedAnswer': {'@type': 'Answer', 'text': testo(a)}} for q, a in pg['faq']]})
    nodi.append({'@type': 'ImageObject', '@id': img + '#img', 'url': img, 'contentUrl': img, 'width': pg['_w'], 'height': pg['_h'],
                 'caption': cap, 'description': alt, 'inLanguage': pg['lang'],
                 'creditText': 'Danova Stand', 'copyrightNotice': '© Danova Stand', 'creator': ORG,
                 'thumbnailUrl': SITE + '/assets/img/stand/' + pg['img'] + '-800.webp',
                 'license': SITE + '/termini/#proprieta-intellettuale', 'acquireLicensePage': SITE + '/contatti/'})
    return nodi


# ------------------------------------------------------------------ costruzione della pagina dal modello
def costruisci(pg):
    lingua = pg['lang']; tpl_f = TPL[lingua]
    s = open(tpl_f, encoding='utf-8').read()
    tpl_url = SITE + '/' + tpl_f[:-len('index.html')]
    url = SITE + '/' + pg['path']
    assert len(pg['desc']) <= 160 and len(pg['title']) <= 65, (pg['path'], len(pg['desc']), len(pg['title']))
    alt, cap = alt_di(pg['img'], lingua)
    w, h = dim_webp('assets/img/stand/' + pg['img'] + '.webp'); pg['_w'], pg['_h'] = w, h
    for v in ('-800', '-1200'):
        assert os.path.exists(f'assets/img/stand/{pg["img"]}{v}.webp'), pg['img'] + v
    og = SITE + '/assets/img/stand/og/' + pg['img'] + '.jpg'
    assert os.path.exists('assets/img/stand/og/' + pg['img'] + '.jpg'), og

    # --- head
    s = re.sub(r'<title>.*?</title>', f'<title>{e(pg["title"])}</title>', s, count=1, flags=re.S)
    for attr, val in [('name="description"', pg['desc']), ('property="og:title"', pg['title']), ('property="og:description"', pg['desc']),
                      ('property="og:url"', url), ('property="og:image"', og), ('property="og:image:alt"', alt),
                      ('name="twitter:title"', pg['title']), ('name="twitter:description"', pg['desc']), ('name="twitter:image"', og)]:
        s, n = re.subn(r'<meta %s content="[^"]*">' % re.escape(attr), f'<meta {attr} content="{e(val)}">', s, count=1)
        assert n == 1, attr
    s = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{url}">', s, count=1)
    s = re.sub(r'<link rel="alternate" hreflang="[^"]+" href="[^"]+">\n?', '', s)
    alts = pg['hreflang']
    righe = ''.join(f'<link rel="alternate" hreflang="{hl}" href="{SITE}/{u}">\n' for hl, u in alts.items())
    righe += f'<link rel="alternate" hreflang="x-default" href="{SITE}/{alts.get("it", pg["path"])}">\n'
    s = s.replace('<meta property="og:type"', righe + '\n<meta property="og:type"', 1)
    s = re.sub(r'<meta property="og:locale:alternate"[^>]*>\n?', '', s)

    # --- JSON-LD: tengo il nodo Organization del modello, il resto e' della pagina
    m = re.search(r'(<script type="application/ld\+json">)(.*?)(</script>)', s, re.S)
    d = json.loads(m.group(2))
    org = [n for n in d['@graph'] if 'Organization' in str(n.get('@type')) or n.get('@type') == 'WebSite']
    d['@graph'] = org + ld(pg, alt, cap)
    s = s[:m.start(2)] + '\n' + json.dumps(d, ensure_ascii=False, indent=2) + '\n' + s[m.end(2):]

    # --- selettore lingua (desktop e mobile): IT ed EN puntano alla pagina giusta
    def lang_a(mm):
        hl = mm.group(2)
        nuovo = alts.get(hl)
        if hl == lingua: nuovo = pg['path']
        if not nuovo: return mm.group(0).replace(' aria-current="page"', '')
        cur = ' aria-current="page"' if hl == lingua else ''
        return f'<a href="/{nuovo}" hreflang="{hl}"{cur}>'
    im = s.index('<main id="main">')  # solo menu desktop e mobile, non il footer
    s = re.sub(r'<a href="([^"]*)" hreflang="([^"]+)"(?: aria-current="page")?>', lang_a, s[:im]) + s[im:]

    # --- main
    i = s.index('<main id="main">'); j = s.index('<section id="richiesta"'); k = s.index('</section>', j) + len('</section>\n')
    fine = s.index('</main>')
    corpo = hero(pg, alt, cap) + pg['corpo']
    s = s[:i] + corpo + s[j:k] + faq_html(pg['faq'], lingua) + cta_altri(pg['altri'], lingua) + '\n' + s[fine:]
    assert s.count('<h1') == 1 and f'href="{tpl_url}"' not in s and f'content="{tpl_url}"' not in s, pg['path']

    os.makedirs(pg['path'], exist_ok=True)
    f = pg['path'] + 'index.html'
    vecchio = open(f, encoding='utf-8').read() if os.path.exists(f) else ''
    # le date le gestisce ottimizza-geo.py: non tocco una pagina se cambia solo la data
    norm = lambda x: re.sub(r'"date(?:Modified|Published)": "[^"]*"', '', x)
    if norm(vecchio) != norm(s):
        open(f, 'w', encoding='utf-8').write(s); return True
    return False


# ================================================================== PAGINE
PAGINE = []

# ------------------------------------------------------------------ 1. glossario IT
def glossario_corpo(voci, lingua):
    lettere = {}
    for slug, t, d in sorted(voci, key=lambda v: v[1].lower()):
        lettere.setdefault(t[0].upper(), []).append((slug, t, d))
    indice = '    <div class="pg-altri" data-rv="up">' + ''.join(f'<a href="#lettera-{l.lower()}">{l}</a>' for l in lettere) + '</div>'
    out = sezione('indice', 'Indice dalla A alla Z' if lingua == 'it' else 'A to Z index', indice)
    for l, vv in lettere.items():
        li = ''.join(f'      <li id="t-{s_}"><b>{t}.</b> {d}</li>\n' for s_, t, d in vv)
        out += (f'<section id="lettera-{l.lower()}">\n  <div class="wrap">\n    <div class="sec-head"><h2 class="title" data-rv="up">{l}</h2></div>\n'
                f'    <ul class="pg-lista" data-rv="up">\n{li}    </ul>\n  </div>\n</section>\n')
    return out


def termset(path, voci, nome, lingua):
    url = SITE + '/' + path
    return {'@type': 'DefinedTermSet', '@id': url + '#glossario', 'name': nome, 'url': url, 'inLanguage': lingua, 'publisher': ORG,
            'hasDefinedTerm': [{'@type': 'DefinedTerm', '@id': f'{url}#t-{s_}', 'name': testo(t), 'description': testo(d),
                                'url': f'{url}#t-{s_}', 'inDefinedTermSet': {'@id': url + '#glossario'}} for s_, t, d in voci]}


PAGINE.append(dict(
    path='glossario-fieristico/', lang='it', img='progetto-stand-tavolo-disegni',
    hreflang={'it': 'glossario-fieristico/', 'en': 'en/trade-show-glossary/'},
    title='Glossario fieristico: i termini dello stand spiegati',
    desc="Glossario fieristico: preallestito, area nuda, fascione, americana, carnet ATA, classe 1, dichiarazione di conformità e altri termini dello stand spiegati.",
    crumbs=[('Home', '/'), ('Guide', '/#guide'), ('Glossario fieristico', None)],
    eyebrow='Guida · Glossario', primo='indice', cta='Parla con noi del tuo stand', cta2='Vai ai termini',
    h1='Glossario fieristico: <span class="grad">i termini dello stand</span> spiegati semplici.',
    lead=f"{len(GLOSSARIO_IT)} parole che si incontrano preparando una fiera, dal preventivo dell'allestitore al manuale dell'espositore: cosa significano, a cosa servono e quando contano davvero. Scritte da chi monta stand in Italia e in Europa da oltre 20 anni.",
    corpo=sezione('in-breve', 'In breve', p(
        "Le parole che creano più confusione sono quelle che decidono costi e tempi: <b>area nuda</b> o <b>preallestito</b>, <b>stand in linea, ad angolo, a penisola o a isola</b>, "
        "<b>regolamento tecnico</b>, <b>dichiarazione di conformità</b> e <b>classe di reazione al fuoco</b>. Se le conosci, leggi un preventivo e il manuale dell'espositore senza sorprese.",
        "Per i termini in inglese usati nelle fiere europee c'è la <a href=\"/en/trade-show-glossary/\">versione inglese del glossario</a>, con l'equivalente italiano accanto a ogni voce.")) +
        glossario_corpo(GLOSSARIO_IT, 'it'),
    ld_extra=[termset('glossario-fieristico/', GLOSSARIO_IT, 'Glossario fieristico Danova Stand', 'it')],
    tipo_pagina='WebPage', articolo=True,
    faq=[("Che differenza c'è fra area nuda e stand preallestito?", "L'area nuda è solo il pavimento affittato all'ente fiera: lo stand lo costruisce l'allestitore. Il preallestito è uno stand standard già pronto, con pareti, fascione, moquette e luci, che si personalizza con grafiche e arredi."),
         ("Cosa vuol dire stand in linea, ad angolo, a penisola e a isola?", "Indica quanti lati dello stand danno sulle corsie: uno (in linea), due (ad angolo), tre (a penisola) o quattro (a isola). Più lati aperti significano più visibilità e un progetto diverso."),
         ("Quali documenti chiede la fiera per lo stand?", "Di solito il progetto da approvare (per stand alti, a due piani o con strutture sospese), i certificati di reazione al fuoco dei materiali, la dichiarazione di conformità dell'impianto elettrico e, in molti quartieri italiani, la dichiarazione di corretto montaggio. Per le imprese che montano: DURC, DVR e POS."),
         ("Chi prepara i documenti tecnici dello stand?", "L'allestitore. Danova Stand prepara e consegna certificati, dichiarazioni e progetto, e gestisce le pratiche con l'ente fiera.")],
    altri=[('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?'), ('/guide/regolamento-tecnico-fiera/', 'Regolamento tecnico della fiera'),
           ('/guide/materiali-ignifughi-stand/', 'Materiali ignifughi'), ('/guide/carnet-ata-spedire-stand-all-estero/', 'Carnet ATA e fiere fuori UE'),
           ('/domande-frequenti/', 'Domande frequenti'), ('/stand-chiavi-in-mano/', 'Stand chiavi in mano'), ('/en/trade-show-glossary/', 'Trade show glossary (English)')]))

# ------------------------------------------------------------------ 2. glossary EN
PAGINE.append(dict(
    path='en/trade-show-glossary/', lang='en', img='progetto-stand-tavolo-disegni',
    hreflang={'it': 'glossario-fieristico/', 'en': 'en/trade-show-glossary/'},
    title='Trade show glossary: stand terms in English and Italian',
    desc="Trade show glossary for exhibitors in Italy and Europe: shell scheme, space only, fascia, truss, ATA carnet, fire rating and more, with the Italian term.",
    crumbs=[('Home', '/en/exhibition-stand-builder-italy/'), ('Guides', '/en/exhibiting-at-trade-fairs-in-italy/'), ('Trade show glossary', None)],
    eyebrow='Guide · Glossary', primo='indice', cta='Talk to us about your stand', cta2='Go to the terms',
    h1='Trade show glossary: <span class="grad">stand terms</span> in English and Italian.',
    lead=f"{len(GLOSSARIO_EN)} words you meet when preparing a trade fair, each with the Italian term you will read in quotes, exhibitor manuals and fairground rules in Italy. Written by a stand builder working in Italy and across Europe for over 20 years.",
    corpo=sezione('in-breve', 'In short', p(
        "Foreign exhibitors in Italy are often caught out by a few words: <b>area nuda</b> (space only), <b>preallestito</b> (shell scheme), <b>regolamento tecnico</b> (technical regulations), "
        "<b>dichiarazione di conformità</b> (electrical declaration of conformity) and <b>classe 1</b> (fire rating). Knowing them makes Italian quotes and exhibitor manuals much easier to read.",
        "Danova Stand replies in writing in any language and by phone in Italian, English and Romanian. Italian version: <a href=\"/glossario-fieristico/\">glossario fieristico</a>.")) +
        glossario_corpo(GLOSSARIO_EN, 'en'),
    ld_extra=[termset('en/trade-show-glossary/', GLOSSARIO_EN, 'Danova Stand trade show glossary', 'en')],
    articolo=True,
    faq=[("What is the difference between space only and shell scheme?", "Space only is bare floor rented from the organiser, on which your stand builder builds a stand. Shell scheme is a standard ready-made stand with walls, fascia, carpet and lights, which you can upgrade with graphics and furniture."),
         ("Which documents do Italian fairs ask for?", "Usually the stand design for approval (for tall stands, double-deckers or hanging structures), fire-rating certificates for materials, the electrical declaration of conformity and, at many Italian fairgrounds, a declaration of correct assembly. Companies building the stand also need DURC, DVR and POS."),
         ("Do I need an ATA carnet to exhibit in Italy?", "Not if you come from another EU country: goods move freely inside the EU. From outside the EU (for example Switzerland, the UK or Turkey) an ATA carnet is a common way to bring stand materials and samples temporarily without paying duties, if your country accepts it."),
         ("Can an Italian stand builder handle the paperwork for me?", "Yes. Danova Stand prepares certificates, declarations and the design submission and deals with the organiser for you, with one project manager.")],
    altri=[('/en/exhibiting-at-trade-fairs-in-italy/', 'Exhibiting in Italy: a practical guide'), ('/en/exhibition-stand-builder-italy/', 'Exhibition stand builder in Italy'),
           ('/en/exhibition-stand-builder-europe/', 'Stands across Europe'), ('/en/pricing/', 'Stand prices'), ('/en/projects/', 'Our projects'), ('/glossario-fieristico/', 'Glossario (italiano)')]))

# ------------------------------------------------------------------ 3. preallestito / modulare / su misura
PAGINE.append(dict(
    path='guide/stand-preallestito-modulare-o-su-misura/', lang='it', img='stand-modulare-alluminio-tessuto',
    hreflang={'it': 'guide/stand-preallestito-modulare-o-su-misura/'},
    title='Stand preallestito, modulare o su misura: quale scegliere',
    desc="Stand preallestito, modulare o su misura: differenze, tempi, personalizzazione, riuso e quando conviene ciascuno, con tabella di confronto.",
    crumbs=[('Home', '/'), ('Guide', '/#guide'), ('Preallestito, modulare o su misura', None)],
    eyebrow='Guida · Scegliere lo stand', primo='confronto', cta='Chiedi quale conviene a te', cta2='Vai al confronto',
    h1='Stand preallestito, modulare o su misura: <span class="grad">quale conviene</span> alla tua fiera.',
    lead="Sono i tre modi di essere in fiera. Cambiano tempi, libertà di progetto, quanto riesci a riusare lo stand e quanto ti fai notare. La scelta giusta dipende da quante fiere fai, da quanto tempo hai e da cosa vuoi mostrare.",
    articolo=True,
    corpo=sezione('in-breve', 'La risposta breve', p(
        "<b>Preallestito</b> se esponi per la prima volta, hai poco tempo o una sola fiera l'anno su pochi metri. "
        "<b>Modulare</b> se fai più fiere l'anno e vuoi uno stand riconoscibile che si adatta a metrature diverse e si riusa. "
        "<b>Su misura</b> se la fiera è decisiva per il tuo anno, hai un'area grande, ad angolo o a isola, o devi mostrare prodotti particolari.",
        "Spesso la soluzione migliore è <b>mista</b>: una struttura modulare riutilizzabile con alcuni elementi su misura, come il banco, una parete espositiva o un ledwall.")) +
        sezione('confronto', 'Il confronto <span class="grad">voce per voce.</span>', tabella(
            'Stand preallestito, modulare e su misura a confronto',
            ['Voce', 'Preallestito', 'Modulare', 'Su misura'],
            [['Cos\'è', 'Stand standard dell\'ente fiera o dell\'allestitore: pareti, fascione, moquette, luci, arredo base.', 'Sistema di profili, pannelli e tessuti che si monta in configurazioni diverse.', 'Stand progettato da zero per te e per quella fiera.'],
             ['Personalizzazione', 'Grafiche, arredi, qualche accessorio.', 'Alta: forma, grafiche in tessuto, luci, arredi, ledwall.', 'Totale: forme, materiali, finiture, più livelli.'],
             ['Tempi', 'Anche poche settimane prima.', 'Poche settimane, di più per la prima produzione.', 'Ideale 3-4 mesi prima; minimo 2-3 settimane.'],
             ['Costo relativo', 'Il più basso a fiera.', 'Medio; si ammortizza con il riuso.', 'Il più alto a fiera, salvo parti riusabili.'],
             ['Riuso', 'No (si riusano solo grafiche e arredi tuoi).', 'Sì, anche su metrature diverse.', 'Solo se progettato per essere rimontato.'],
             ['Metrature tipiche', '9-32 mq, in linea o ad angolo.', 'Da 9 a 100 mq circa.', 'Da 16 mq in su, spesso isole e penisole.'],
             ['Visibilità', 'Simile agli stand vicini.', 'Buona, immagine coerente in tutte le fiere.', 'Massima, stand riconoscibile.'],
             ['Pratiche con la fiera', 'Poche.', 'Normali (progetto, certificati, impianto).', 'Di più: progetto da approvare, strutture, a volte collaudo.']])) +
        sezione('preallestito', 'Quando conviene lo <span class="grad">stand preallestito</span>', lista(
            "<b>Prima fiera</b>: vuoi capire se la manifestazione funziona per te prima di investire.",
            "<b>Poco tempo</b>: hai preso lo spazio tardi e mancano poche settimane.",
            "<b>Spazio piccolo in linea</b>: su 9-16 mq un preallestito ben personalizzato con grafiche e luci può bastare.",
            "Attenzione: il pacchetto base è uguale per tutti. Per farsi notare servono grafiche buone, luce e un arredo scelto. Vedi <a href=\"/stand-preallestiti/\">stand preallestiti</a>.")) +
        sezione('modulare', 'Quando conviene lo <span class="grad">stand modulare</span>', lista(
            "<b>Più fiere l'anno</b>: la stessa struttura si rimonta in fiere diverse, cambiando solo le grafiche.",
            "<b>Metrature che cambiano</b>: 16 mq in una fiera e 32 nell'altra con gli stessi componenti.",
            "<b>Immagine coerente</b>: i clienti ti riconoscono in ogni fiera.",
            "<b>Magazzino</b>: lo stand può restare nei nostri magazzini fra una fiera e l'altra. Vedi <a href=\"/stand-modulari/\">stand modulari</a> e <a href=\"/noleggio-stand-fieristici/\">noleggio stand</a>.")) +
        sezione('su-misura', 'Quando conviene lo <span class="grad">stand su misura</span>', lista(
            "<b>La fiera più importante dell'anno</b>, dove incontri i clienti e i distributori che contano.",
            "<b>Aree grandi, ad angolo o a isola</b>, dove una struttura standard sembra vuota.",
            "<b>Prodotti particolari</b>: macchine pesanti, prodotti da toccare o degustare, esposizioni che chiedono strutture portanti.",
            "<b>Due piani o strutture alte</b>: sale riunioni al piano superiore, torri, insegne sospese. Vedi <a href=\"/stand-fieristici-su-misura/\">stand su misura</a> e <a href=\"/stand-a-due-piani/\">stand a due piani</a>.")) +
        sezione('errori', 'Gli errori che vediamo più spesso', lista(
            "Scegliere il su misura con troppo poco tempo: si finisce a pagare urgenze e a rinunciare a parti del progetto.",
            "Comprare un modulare per una sola fiera: il vantaggio arriva dal riuso.",
            "Lasciare il preallestito com'è: senza grafica e luce giuste lo stand sparisce fra quelli vicini.",
            "Confrontare preventivi che non contengono le stesse voci: trasporto, impianto elettrico, grafica, arredi, montaggio e smontaggio vanno confrontati uno per uno. Vedi <a href=\"/quanto-costa-uno-stand-fieristico/\">quanto costa uno stand</a>.")) +
        sezione('come-lavoriamo', 'Come ti aiutiamo a scegliere', p(
            "Ci dici fiera, metratura, lati aperti e quante fiere fai in un anno: ti proponiamo la soluzione che conviene, anche più di una, con un render 3D gratuito (primo render in 24-48 ore) e un preventivo voce per voce entro 24 ore. "
            "Facciamo tutti e tre i tipi, quindi non abbiamo interesse a venderti quello sbagliato.")),
    faq=[("Qual è la differenza fra stand modulare e preallestito?", "Il preallestito è uno stand standard con pareti, fascione, moquette e luci, uguale per tutti e personalizzabile solo con grafiche e arredi. Il modulare è un sistema di componenti che si monta in forme diverse, si personalizza molto di più e si riusa in fiere successive."),
         ("Con quanto anticipo serve uno stand su misura?", "L'ideale è partire 3-4 mesi prima della fiera, per progetto, approvazione dell'ente e produzione. Con 2-3 settimane si può ancora fare, con scelte più semplici."),
         ("Uno stand su misura si può riusare?", "Sì, se lo si progetta per essere smontato e rimontato: molte parti, come banco, pareti espositive e ledwall, possono tornare nelle fiere successive. Possiamo conservarle nei nostri magazzini."),
         ("Conviene comprare o noleggiare lo stand?", "Con una o due fiere l'anno di solito conviene il noleggio; con molte fiere, o per uno stand molto riconoscibile, l'acquisto si ripaga.")],
    altri=[('/stand-preallestiti/', 'Stand preallestiti'), ('/stand-modulari/', 'Stand modulari'), ('/stand-fieristici-su-misura/', 'Stand su misura'),
           ('/quanto-costa-uno-stand-fieristico/', 'Quanto costa uno stand'), ('/noleggio-stand-fieristici/', 'Noleggio stand'),
           ('/glossario-fieristico/', 'Glossario fieristico'), ('/guide/come-preparare-una-fiera/', 'Come preparare una fiera')]))

# ------------------------------------------------------------------ 4. carnet ATA
PAGINE.append(dict(
    path='guide/carnet-ata-spedire-stand-all-estero/', lang='it', img='stand-fiera-estero-padiglione',
    hreflang={'it': 'guide/carnet-ata-spedire-stand-all-estero/'},
    title='Carnet ATA per fiere: spedire lo stand fuori dall\'UE',
    desc="Carnet ATA per fiere all'estero: quando serve (Svizzera, Regno Unito, fuori UE), cosa copre, come si prepara e gli errori che bloccano lo stand in dogana.",
    crumbs=[('Home', '/'), ('Guide', '/#guide'), ('Carnet ATA per fiere', None)],
    eyebrow='Guida · Fiere all\'estero', primo='cos-e', cta='Organizziamo noi la spedizione', cta2='Leggi la guida',
    h1='Carnet ATA per fiere: <span class="grad">portare lo stand fuori dall\'UE</span> senza bloccarlo in dogana.',
    lead="Dentro l'Unione europea lo stand viaggia libero. Per una fiera in Svizzera, nel Regno Unito o in un altro paese fuori dall'UE, invece, strutture, arredi e campioni passano la dogana due volte, all'andata e al ritorno. Il carnet ATA è il modo più usato per farlo senza pagare dazi e IVA.",
    articolo=True,
    corpo=sezione('cos-e', "Cos'è il carnet ATA", p(
        "Il carnet ATA è un documento doganale internazionale per l'<b>ammissione temporanea</b> delle merci: permette di portare in un altro paese beni che poi tornano indietro, senza pagare dazi e IVA all'ingresso e senza altre dichiarazioni doganali. "
        "Il nome viene dal francese e dall'inglese <i>Admission Temporaire / Temporary Admission</i>.",
        "In Italia lo rilasciano le <b>Camere di Commercio</b>. Vale fino a un anno e si può usare per più viaggi nel periodo di validità. Fra gli usi previsti ci sono proprio le merci per <b>fiere ed esposizioni</b>, i <b>campioni commerciali</b> e l'<b>attrezzatura professionale</b>.")) +
        sezione('quando', 'Quando serve (e quando no)', lista(
            "<b>Non serve</b> per le fiere nei paesi dell'Unione europea: Germania, Francia, Spagna, Paesi Bassi e gli altri. Bastano i normali documenti di trasporto.",
            "<b>Serve o conviene</b> per le fiere nei paesi fuori dall'UE che aderiscono al sistema ATA, per esempio <b>Svizzera</b>, <b>Regno Unito</b>, <b>Norvegia</b> e <b>Turchia</b>.",
            "Non tutti i paesi accettano il carnet per tutti gli usi: la Camera di Commercio verifica paese per paese se vale per fiere, campioni o attrezzatura.",
            "In alternativa al carnet si può usare la procedura doganale di temporanea esportazione con uno spedizioniere: ha senso per spedizioni grandi o paesi che non aderiscono.")) +
        sezione('cosa-copre', 'Cosa copre e cosa no', lista(
            "<b>Copre</b> ciò che torna indietro: strutture dello stand, pareti, arredi, ledwall, attrezzi, macchine e prodotti esposti, campioni da riportare.",
            "<b>Non copre</b> ciò che resta nel paese: cataloghi e gadget da distribuire, prodotti venduti in fiera, alimenti e bevande per le degustazioni. Per questi serve un'esportazione definitiva, con i dazi e le regole del paese.",
            "Se in fiera vendi un pezzo che era nel carnet, quel pezzo va dichiarato e regolarizzato nel paese: altrimenti al rientro il conto non torna.")) +
        sezione('come-si-prepara', 'Come si prepara, passo per passo', lista(
            "<b>Elenco generale</b>: ogni oggetto con descrizione, quantità, peso, valore e paese d'origine. Deve corrispondere esattamente a quello che viaggia.",
            "<b>Richiesta alla Camera di Commercio</b>, con una garanzia (cauzione o polizza) che copre i dazi nel caso le merci non rientrino.",
            "<b>Timbri</b> all'uscita dall'Italia, all'ingresso nel paese della fiera, all'uscita dal paese e al rientro in Italia. Ogni passaggio ha il suo foglio nel carnet.",
            "<b>Tempi</b>: chiedilo qualche settimana prima della partenza, non a ridosso del montaggio. Il trasporto va organizzato tenendo conto delle ore in dogana.",
            "<b>Chiusura</b>: al rientro il carnet si restituisce completo di timbri. Un timbro mancante può far nascere una contestazione anche mesi dopo.")) +
        sezione('errori', 'Gli errori che bloccano lo stand', lista(
            "Merce sul camion che non è nell'elenco, o quantità diverse.",
            "Valori dichiarati troppo bassi o troppo alti rispetto alla realtà.",
            "Materiali di consumo e gadget messi nel carnet come se dovessero tornare.",
            "Timbro di uscita dimenticato al confine, soprattutto di notte o nel fine settimana.",
            "Pensare solo alla dogana e non ai certificati: anche all'estero i materiali dello stand devono avere la reazione al fuoco richiesta dalla fiera.")) +
        sezione('come-lavoriamo', 'Come lavoriamo noi', p(
            "Per le fiere in <b>Svizzera</b> (Lugano, Zurigo, Basilea, Ginevra) gestiamo noi dogana e trasporto con uno spedizioniere partner: progettiamo e produciamo lo stand in Italia, prepariamo con te l'elenco delle merci, organizziamo il viaggio e montiamo in fiera. Vedi <a href=\"/allestimenti-fieristici-svizzera/\">allestimenti fieristici in Svizzera</a>.",
            "Per le altre fiere all'estero valutiamo caso per caso la soluzione più semplice. Le regole doganali cambiano: prima di partire verifichiamo sempre i requisiti aggiornati con la Camera di Commercio e lo spedizioniere. Vedi anche <a href=\"/allestimenti-fieristici-estero/\">allestimenti fieristici all'estero</a>.")),
    faq=[("Serve il carnet ATA per una fiera in Germania o in Francia?", "No: dentro l'Unione europea le merci circolano liberamente, quindi per le fiere nei paesi UE non serve il carnet ATA."),
         ("Serve il carnet ATA per una fiera in Svizzera?", "La Svizzera non è nell'UE, quindi stand, arredi e campioni passano la dogana. Il carnet ATA è il modo più usato per farlo senza pagare dazi e IVA sulle merci che tornano in Italia. Per le fiere in Svizzera la parte doganale la gestiamo noi con uno spedizioniere partner."),
         ("Chi rilascia il carnet ATA in Italia?", "Le Camere di Commercio. Il carnet vale fino a un anno e richiede l'elenco delle merci e una garanzia."),
         ("Posso vendere in fiera la merce che ho portato col carnet?", "Sì, ma la vendita va dichiarata e regolarizzata nel paese della fiera, pagando quanto dovuto. Il carnet serve per le merci che tornano indietro."),
         ("Il carnet copre anche cataloghi e gadget?", "No: ciò che resta nel paese, come cataloghi, gadget e prodotti per le degustazioni, va esportato in via definitiva.")],
    altri=[('/allestimenti-fieristici-svizzera/', 'Stand in Svizzera'), ('/allestimenti-fieristici-estero/', 'Stand per fiere all\'estero'),
           ('/trasporto-e-magazzino-stand-fieristici/', 'Trasporto e magazzino'), ('/allestimenti-fieristici-germania/', 'Stand in Germania'),
           ('/guide/materiali-ignifughi-stand/', 'Materiali ignifughi'), ('/glossario-fieristico/', 'Glossario fieristico'), ('/contributi-fiere/', 'Contributi per le fiere')]))

# ------------------------------------------------------------------ 5. mostra fotografica
PAGINE.append(dict(
    path='allestimento-mostra-fotografica/', lang='it', img='stand-venezia-evento-storico',
    hreflang={'it': 'allestimento-mostra-fotografica/'},
    title='Allestimento mostra fotografica: pareti, luci e stampe',
    desc="Allestimento mostre fotografiche: percorso, pareti autoportanti, stampe e supporti, cornici, appensione e luce senza riflessi. Preventivo in 24 ore.",
    crumbs=[('Home', '/'), ('Eventi, showroom, negozi e mostre', '/allestimenti-eventi-showroom-negozi/'), ('Allestimento mostre', '/allestimento-mostre/'), ('Mostra fotografica', None)],
    eyebrow='Mostre · Fotografia', primo='cosa', cta='Richiedi un preventivo', cta2='Cosa realizziamo',
    h1='Allestimento mostra fotografica: <span class="grad">le foto al centro</span>, il resto al loro servizio.',
    lead="Una mostra di fotografia vive di dettagli: la stampa giusta per ogni immagine, l'altezza di appensione, una luce che non riflette sul vetro, un percorso che dà ritmo alle serie. Progettiamo e montiamo mostre fotografiche per fotografi, gallerie, festival, comuni e aziende, anche in spazi storici dove non si può forare.",
    tipo_pagina='WebPage',
    ld_extra=[{'@type': 'Service', '@id': SITE + '/allestimento-mostra-fotografica/#service', 'name': 'Allestimento mostre fotografiche',
               'serviceType': 'Allestimento mostre fotografiche', 'provider': ORG, 'url': SITE + '/allestimento-mostra-fotografica/',
               'description': "Progetto del percorso, pareti autoportanti, stampe e supporti con laboratori partner, cornici e passe-partout, sistemi di appensione, illuminazione, didascalie e testi di sala, montaggio e smontaggio di mostre fotografiche, anche itineranti e in spazi storici.",
               'areaServed': [{'@type': 'Country', 'name': 'Italia'}, {'@type': 'Place', 'name': 'Europa'}],
               'isRelatedTo': {'@id': SITE + '/allestimento-mostre/#service'}}],
    corpo=sezione('in-breve', 'In breve', p(
        "Danova Stand allestisce <b>mostre fotografiche</b> temporanee, permanenti e itineranti: progetto del percorso, pareti e pannelli autoportanti, stampe e supporti con laboratori partner, cornici e passe-partout, sistemi di appensione, illuminazione, didascalie e testi di sala, montaggio e smontaggio. "
        "Strutture leggere e reversibili, materiali certificati in Classe 1 di reazione al fuoco, preventivo gratuito entro 24 ore. Per le mostre d'arte in generale vedi <a href=\"/allestimento-mostre/\">allestimento mostre</a>.")) +
        sezione('cosa', 'Cosa realizziamo per una <span class="grad">mostra fotografica</span>', lista(
            "<b>Percorso e sequenza</b>: pianta delle sale, ordine delle serie, distanze fra le immagini e punti di sosta, insieme al fotografo o al curatore.",
            "<b>Pareti e pannelli</b>: pareti autoportanti, setti e pannelli che creano lo spazio senza forare muri e pavimenti, verniciati nel colore scelto.",
            "<b>Stampe e supporti</b>: con laboratori partner, su carta fine art, alluminio composito, forex, plexiglass o tessuto, secondo l'immagine e il budget.",
            "<b>Cornici e passe-partout</b>: cornici uniformi per tutta la mostra o diverse per serie, vetro o plexi antiriflesso quando la luce lo richiede.",
            "<b>Sistemi di appensione</b>: binari e cavi per spostare le opere senza nuovi fori, ganci di sicurezza, fissaggi per grandi formati.",
            "<b>Luce</b>: binari e proiettori con luce calda o neutra, ad alta resa cromatica, puntati per evitare riflessi su vetro e stampe lucide.",
            "<b>Testi e segnaletica</b>: pannello introduttivo, didascalie, biografie, QR code e segnaletica del percorso.",
            "<b>Montaggio e smontaggio</b>: squadra con capocantiere, opere maneggiate con guanti e imballi, spazio riconsegnato in ordine.")) +
        sezione('consigli', 'Le scelte tecniche che fanno la differenza', lista(
            "<b>Altezza</b>: di solito si allinea il centro delle immagini a circa 145-160 cm da terra, all'altezza degli occhi; i grandi formati si regolano a parte.",
            "<b>Luce</b>: proiettori inclinati di circa 30 gradi rispetto alla parete riducono riflessi e ombre delle cornici; una resa cromatica alta (CRI 90 o più) rispetta i colori delle stampe.",
            "<b>Riflessi</b>: con molte finestre o luci forti conviene stampa opaca o vetro antiriflesso, invece del plexi lucido.",
            "<b>Ritmo</b>: lo spazio vuoto fra le immagini fa parte del racconto. Serie omogenee in fila, immagini chiave isolate su una parete.",
            "<b>Formati</b>: pochi formati ripetuti danno ordine; un grande formato ogni tanto guida lo sguardo.",
            "<b>Spazi storici</b>: niente fori, strutture appoggiate e zavorrate, verifiche con la proprietà o la soprintendenza prima del progetto.")) +
        sezione('per-chi', 'Per chi lavoriamo', lista(
            "<b>Fotografi</b> che preparano una personale o un'esposizione di fine progetto.",
            "<b>Gallerie, fondazioni e festival di fotografia</b> con più mostre in contemporanea e tempi stretti di montaggio.",
            "<b>Comuni ed enti</b> per mostre in palazzi storici, chiostri, biblioteche, all'aperto.",
            "<b>Aziende</b> che espongono archivi fotografici, anniversari, premi e concorsi, anche dentro una fiera o un evento.",
            "<b>Mostre itineranti</b>: allestimento smontabile, imballi e istruzioni per rimontarlo uguale in ogni città.")) +
        sezione('come-lavoriamo', 'Come lavoriamo', lista(
            "<b>Sopralluogo</b>: misure, luce naturale, vincoli, accessi per opere e materiali.",
            "<b>Progetto</b>: pianta e render del percorso con la posizione di ogni immagine, luci e testi.",
            "<b>Produzione</b>: stampe, supporti, cornici, pareti e grafiche con laboratori partner, materiali certificati.",
            "<b>Montaggio</b>: pareti, appensione, puntamento delle luci, posa delle didascalie, controllo finale con te.",
            "<b>Smontaggio</b>: a fine mostra, con possibilità di conservare pareti e cornici in magazzino per la tappa successiva.")),
    faq=[("Vi occupate anche della stampa delle fotografie?", "Sì: stampe e supporti li realizziamo con laboratori partner, su carta fine art, alluminio composito, forex, plexiglass o tessuto. Se hai già il tuo stampatore, lavoriamo con lui per formati e consegne."),
         ("Potete allestire una mostra fotografica in un edificio storico?", "Sì, con pareti autoportanti, binari e strutture appoggiate che non forano muri e pavimenti. Prima del progetto verifichiamo con la proprietà o con la soprintendenza cosa è consentito."),
         ("A che altezza si appendono le fotografie?", "Di solito il centro delle immagini sta a circa 145-160 cm da terra, all'altezza degli occhi. I grandi formati e le serie su più file si regolano caso per caso."),
         ("Fate mostre fotografiche itineranti?", "Sì: progettiamo pareti, cornici e imballi per viaggiare e rimontarsi uguali in ogni sede, con istruzioni di montaggio. Gli elementi possono restare nei nostri magazzini fra una tappa e l'altra."),
         ("Quanto tempo serve per allestire una mostra fotografica?", "Dipende da dimensioni e stampe: per una mostra di media grandezza conviene partire almeno un mese prima, per avere il tempo di provare stampe e luci. Valutiamo anche richieste con tempi più stretti.")],
    altri=[('/allestimento-mostre/', 'Allestimento mostre'), ('/allestimenti-eventi/', 'Allestimenti per eventi'), ('/grafica-per-stand-fieristici/', 'Grafica e stampe'),
           ('/ledwall-e-illuminazione-stand/', 'Luci e ledwall'), ('/allestimenti-eventi-showroom-negozi/', 'Eventi, showroom, negozi e mostre'), ('/lavori/', 'I nostri lavori')]))

# ------------------------------------------------------------------ 6. domande frequenti
FAQ_HUB = [
    ('servizi', 'Servizi', [
        ("Cosa fa Danova Stand?", "Progetta e realizza stand fieristici chiavi in mano (preallestiti, modulari e su misura, da 9 a oltre 300 mq) e allestimenti per eventi, congressi, showroom, negozi, vetrine e mostre, in Italia e in Europa: progetto e render 3D, produzione con laboratori partner, grafica, impianto elettrico, trasporto, montaggio, smontaggio e magazzino."),
        ("Fate anche solo il montaggio o lo smontaggio?", "Sì: montiamo e smontiamo anche stand progettati o prodotti da altri e forniamo montatori a giornata con capocantiere, in Italia e in Europa. Vedi <a href=\"/montatori-fieristici/\">montatori fieristici</a>."),
        ("Cosa comprende uno stand chiavi in mano?", "Progetto, render e grafica; produzione; trasporto, montaggio e smontaggio; impianto elettrico con dichiarazione di conformità; arredi, ledwall e moquette; tutte le pratiche con l'ente fiera. Un solo referente dall'inizio alla fine. Vedi <a href=\"/stand-chiavi-in-mano/\">stand chiavi in mano</a>."),
        ("Il render 3D si paga?", "No: il render 3D fotorealistico è gratuito con il preventivo, con il primo render in 24-48 ore e modifiche fino all'approvazione. Vedi <a href=\"/rendering-stand-fieristici/\">rendering stand</a>."),
        ("Noleggiate arredi e ledwall?", "Arredi (lounge, desk, tavoli, frigo, macchina del caffè, TV) li forniamo insieme a uno stand Danova, non da soli. I ledwall sono nostri e li noleggiamo in Italia e all'estero. Vedi <a href=\"/noleggio-arredi-stand-fieristici/\">arredi per stand</a> e <a href=\"/ledwall-e-illuminazione-stand/\">ledwall</a>."),
        ("Allestite anche negozi, showroom, eventi e mostre?", "Sì: <a href=\"/allestimento-negozi/\">negozi</a>, <a href=\"/allestimento-vetrine/\">vetrine</a>, <a href=\"/allestimento-showroom/\">showroom</a>, <a href=\"/allestimenti-eventi/\">eventi e congressi</a> (stand sponsor e aree expo), <a href=\"/allestimento-mostre/\">mostre</a> e <a href=\"/allestimento-mostra-fotografica/\">mostre fotografiche</a>."),
    ]),
    ('tempi', 'Tempi e preventivo', [
        ("Con quanto anticipo devo chiedere lo stand?", "Per uno stand su misura l'ideale è partire 3-4 mesi prima della fiera; il minimo è 2-3 settimane. Per un preallestito o un modulare spesso bastano poche settimane."),
        ("Accettate lavori urgenti?", "Sì, valutiamo anche richieste con 24-48 ore di preavviso, soprattutto per montaggio, smontaggio e montatori a giornata."),
        ("In quanto tempo arriva il preventivo?", "Entro 24 ore lavorative, gratuito e voce per voce: struttura, grafica, arredi, impianto elettrico, trasporto, montaggio e smontaggio separati."),
        ("Cosa devo scrivere per avere un preventivo preciso?", "Fiera e città, date, metratura e lati aperti (in linea, angolo, penisola, isola), tipo di stand (preallestito, modulare, su misura), budget indicativo e se servono grafica, ledwall, magazzino o trasporto."),
        ("Lavorate nel weekend e nei festivi?", "Sì, 7 giorni su 7, festivi compresi: rispondiamo a telefono, WhatsApp ed email tutti i giorni."),
    ]),
    ('costi', 'Costi', [
        ("Quanto costa uno stand fieristico?", "Dipende da metratura, tipo di struttura, finiture, grafica, impianto elettrico, trasporto e città della fiera. Le voci e gli esempi sono in <a href=\"/quanto-costa-uno-stand-fieristico/\">quanto costa uno stand fieristico</a>; lo spazio espositivo si paga a parte all'ente fiera."),
        ("Ci sono contributi per partecipare alle fiere?", "Sì, esistono contributi e finanziamenti pubblici per le fiere, soprattutto internazionali. Li raccogliamo in <a href=\"/contributi-fiere/\">contributi per le fiere</a>."),
        ("Conviene comprare o noleggiare lo stand?", "Con una o due fiere l'anno di solito conviene il noleggio; con molte fiere, o per uno stand riconoscibile, l'acquisto si ripaga. Vedi <a href=\"/guide/stand-preallestito-modulare-o-su-misura/\">preallestito, modulare o su misura</a>."),
    ]),
    ('dove', 'Dove lavoriamo', [
        ("In quali fiere e città lavorate?", "In tutti i principali quartieri italiani (Verona, Milano, Bologna, Padova, Vicenza, Pordenone, Rimini, Parma e altri) e in 11 paesi europei. Fra le fiere già allestite: Vinitaly, Marmomac, Salone del Mobile, EICMA, Host, Cosmoprof, Cersaie, EIMA, Sigep, MICAM, MIDO, Lineapelle, VicenzaOro, Ecomondo, Macfrut, Sicam, Samuexpo e MEDICA."),
        ("Dove si trova Danova Stand?", "Sede a Mansuè (TV), Via Rigole 48; magazzini a Fontanelle (TV) e Trumello (PV); uffici a Vermezzo con Zelo (MI), vicino a Fiera Milano Rho."),
        ("Fate stand per fiere all'estero?", "Sì: progettiamo e produciamo in Italia, gestiamo il trasporto e montiamo in fiera, in Germania e nel resto d'Europa. Per la Svizzera gestiamo anche la dogana. Vedi <a href=\"/allestimenti-fieristici-estero/\">stand all'estero</a> e <a href=\"/guide/carnet-ata-spedire-stand-all-estero/\">carnet ATA</a>."),
        ("Lavorate con aziende straniere che espongono in Italia?", "Sì: rispondiamo per iscritto in tutte le lingue e al telefono in italiano, inglese e rumeno, e il sito è in 36 lingue. In inglese: <a href=\"/en/exhibition-stand-builder-italy/\">exhibition stand builder in Italy</a>."),
    ]),
    ('sicurezza', 'Documenti e sicurezza', [
        ("I materiali sono a norma per la fiera?", "Sì: materiali certificati in Classe 1 di reazione al fuoco (o classe europea equivalente) e impianto elettrico con dichiarazione di conformità rilasciata da impresa abilitata."),
        ("Quali documenti avete per entrare in cantiere?", "Assicurazione di responsabilità civile, DURC regolare, POS e DVR, montatori formati sulla sicurezza (D.Lgs 81/08, lavori in quota, piattaforme elevabili). Le certificazioni ISO sono dei laboratori partner."),
        ("Fate stand a due piani?", "Sì, con calcoli strutturali, collaudo e approvazione dell'ente fiera. Vedi <a href=\"/stand-a-due-piani/\">stand a due piani</a>."),
        ("Gestite voi le pratiche con l'ente fiera?", "Sì: progetto da approvare, certificati, dichiarazioni, ordini di allacci e servizi. Vedi <a href=\"/guide/regolamento-tecnico-fiera/\">regolamento tecnico della fiera</a>."),
    ]),
    ('contatti', 'Contatti', [
        ("Come vi contatto?", "Telefono e WhatsApp +39 388 470 6887, email info@danova-tech.com o il modulo in fondo a questa pagina. Rispondiamo tutti i giorni."),
        ("Avete foto di stand realizzati davvero?", "Sì: lavori con foto vere, non render, divisi per cliente, in <a href=\"/lavori/\">i nostri lavori</a>."),
    ]),
]
_tutte = [qa for _, _, l in FAQ_HUB for qa in l]
_faq_corpo = sezione('indice', 'Gli argomenti', '    <div class="pg-altri" data-rv="up">' + ''.join(f'<a href="#{i}">{t}</a>' for i, t, _ in FAQ_HUB) + '</div>')
for id_, tit, voci in FAQ_HUB:
    _faq_corpo += (f'<section id="{id_}">\n  <div class="wrap">\n    <div class="sec-head"><h2 class="title" data-rv="up">{tit}</h2></div>\n    <div class="faq">\n'
                   + ''.join(f'      <details data-rv="up"><summary>{q}<span class="pm"></span></summary>\n        <div class="ans"><p>{a}</p></div></details>\n' for q, a in voci)
                   + '    </div>\n  </div>\n</section>\n')
PAGINE.append(dict(
    path='domande-frequenti/', lang='it', img='stand-medio-32-mq',
    hreflang={'it': 'domande-frequenti/'},
    title='Domande frequenti sugli stand fieristici | Danova Stand',
    desc="Domande frequenti su Danova Stand: servizi, tempi, preventivo, costi, fiere e città, estero, documenti e sicurezza, contatti. Risposte brevi.",
    crumbs=[('Home', '/'), ('Domande frequenti', None)],
    eyebrow='Domande frequenti', primo='indice', cta='Fai la tua domanda', cta2='Vai alle risposte',
    h1='Domande frequenti: <span class="grad">tutto su Danova Stand</span> in una pagina.',
    lead=f"Le {len(_tutte)} domande che ci fanno più spesso espositori, agenzie e aziende estere, con risposte brevi: cosa facciamo, in quanto tempo, dove lavoriamo, quali documenti abbiamo e come contattarci. Se la tua domanda non c'è, scrivici: rispondiamo tutti i giorni.",
    tipo_pagina='WebPage',
    corpo=_faq_corpo,
    faq=[("La tua domanda non c'è?", "Scrivici con il modulo qui sopra, per email a info@danova-tech.com o su WhatsApp al +39 388 470 6887: rispondiamo tutti i giorni, festivi compresi.")],
    altri=[('/chi-siamo/', 'Chi siamo'), ('/contatti/', 'Contatti'), ('/lavori/', 'I nostri lavori'), ('/glossario-fieristico/', 'Glossario fieristico'),
           ('/quanto-costa-uno-stand-fieristico/', 'Quanto costa uno stand'), ('/servizi/allestimenti-fieristici/', 'Allestimenti fieristici')]))
# nella pagina FAQ lo schema contiene tutte le domande, non solo l'ultima
PAGINE[-1]['faq_schema'] = _tutte + PAGINE[-1]['faq']


# ================================================================== collegamenti
def aggiungi_altri(f, links):
    if not os.path.exists(f): print('  manca', f); return False
    s = open(f, encoding='utf-8').read(); s0 = s
    m = re.search(r'(<section id="altri">.*?<div class="pg-altri"[^>]*>)(.*?)(\n?\s*</div>)', s, re.S)
    if not m:  # ultimo riquadro di link della pagina (chi siamo, contatti)
        ms = list(re.finditer(r'(<div class="pg-altri"[^>]*>)(.*?)(\n?\s*</div>)', s, re.S))
        m = ms[-1] if ms else None
    if not m: print('  niente #altri in', f); return False
    corpo = m.group(2)
    for u, t in links:
        if f'href="{u}"' not in corpo: corpo += f'\n      <a href="{u}">{t}</a>'
    s = s[:m.start(2)] + corpo + s[m.end(2):]
    if s != s0: open(f, 'w', encoding='utf-8').write(s); return True
    return False


COLLEGAMENTI = {
    'index.html': None,  # riquadro Guide, a parte
    'allestimento-mostre/index.html': [('/allestimento-mostra-fotografica/', 'Allestimento mostra fotografica')],
    'allestimenti-eventi-showroom-negozi/index.html': [('/allestimento-mostra-fotografica/', 'Mostre fotografiche')],
    'stand-preallestiti/index.html': [('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?')],
    'stand-modulari/index.html': [('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?')],
    'stand-fieristici-su-misura/index.html': [('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?')],
    'noleggio-stand-fieristici/index.html': [('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?')],
    'quanto-costa-uno-stand-fieristico/index.html': [('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?'), ('/domande-frequenti/', 'Domande frequenti')],
    'allestimenti-fieristici-estero/index.html': [('/guide/carnet-ata-spedire-stand-all-estero/', 'Carnet ATA e fiere fuori UE')],
    'allestimenti-fieristici-svizzera/index.html': [('/guide/carnet-ata-spedire-stand-all-estero/', 'Carnet ATA per la Svizzera')],
    'trasporto-e-magazzino-stand-fieristici/index.html': [('/guide/carnet-ata-spedire-stand-all-estero/', 'Carnet ATA e dogana')],
    'guide/regolamento-tecnico-fiera/index.html': [('/glossario-fieristico/', 'Glossario fieristico')],
    'guide/materiali-ignifughi-stand/index.html': [('/glossario-fieristico/', 'Glossario fieristico')],
    'guide/come-preparare-una-fiera/index.html': [('/glossario-fieristico/', 'Glossario fieristico'), ('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?')],
    'guide/come-scegliere-un-allestitore-fieristico/index.html': [('/guide/stand-preallestito-modulare-o-su-misura/', 'Preallestito, modulare o su misura?'), ('/domande-frequenti/', 'Domande frequenti')],
    'chi-siamo/index.html': [('/domande-frequenti/', 'Domande frequenti')],
    'contatti/index.html': [('/domande-frequenti/', 'Domande frequenti')],
    'en/exhibiting-at-trade-fairs-in-italy/index.html': [('/en/trade-show-glossary/', 'Trade show glossary')],
    'en/exhibition-stand-builder-europe/index.html': [('/en/trade-show-glossary/', 'Trade show glossary')],
}

GUIDE_HOME = [('/guide/stand-preallestito-modulare-o-su-misura/', 'Stand preallestito, modulare o su misura'),
              ('/guide/carnet-ata-spedire-stand-all-estero/', 'Carnet ATA: stand nelle fiere fuori UE'),
              ('/glossario-fieristico/', 'Glossario fieristico'), ('/domande-frequenti/', 'Domande frequenti')]


def home_guide():
    f = 'index.html'; s = open(f, encoding='utf-8').read(); s0 = s
    m = re.search(r'(<section id="guide">.*?<div class="pg-altri"[^>]*>)(.*?)(</div>)', s, re.S)
    corpo = m.group(2)
    for u, t in GUIDE_HOME:
        if f'href="{u}"' not in corpo: corpo += f'\n      <a href="{u}">{t}</a>'
    s = s[:m.start(2)] + corpo + s[m.end(2):]
    if s != s0: open(f, 'w', encoding='utf-8').write(s); return True
    return False


# ------------------------------------------------------------------ description troppo lunghe (> 165 caratteri)
DESC_CORTE = {
    'allestimenti-fieristici-sicilia/index.html': "Stand fieristici in Sicilia da 30 mq in su, a Palermo e Catania: progetto, produzione, trasporto e montaggio. Anche per aziende siciliane in fiera in Europa.",
    'allestimenti-fieristici-svizzera/index.html': "Stand per fiere in Svizzera: Lugano, Zurigo, Basilea, Ginevra. Progetto e produzione in Italia, trasporto e dogana gestiti da noi, montaggio e smontaggio.",
    'allestimenti-fieristici-varese/index.html': "Stand fieristici per aziende di Varese, Como, Novara e Alto Milanese: Malpensafiere, Lariofiere, Fiera Milano Rho e fiere all'estero. Progetto e montaggio.",
    'allestimento-showroom/index.html': "Allestimento showroom su misura, showroom temporanei e pop-up per Fuorisalone ed eventi, corner nei negozi: progetto 3D, arredi, grafica, luci e montaggio.",
    'calendario-fiere-turismo/index.html': "Fiere del turismo e alberghiere 2027 in Italia e in Europa: date, città e siti ufficiali di BIT, TTG, HostMilano, Fitur e altre. Esponi? Richiedi lo stand.",
    'de/messebau-hannover/index.html': "Messebau in Hannover: Messestände für Hannover Messe, Agritechnica und EuroTier. Planung, Bau, Auf- und Abbau mit eigenem Team und lokalen Partnern.",
    'en/exhibition-stand-builder-bologna/index.html': "Exhibition stand builder and booth designer in Bologna (BolognaFiere): custom stands for Cosmoprof, Cersaie, EIMA. Free 3D design in 24-48 hours.",
    'en/exhibition-stand-builder-genoa/index.html': "Exhibition stand builder in Genoa: stands for the Genoa International Boat Show and waterfront events. Free 3D design in 24-48 hours, build-up and dismantling.",
    'en/exhibition-stand-builder-milan/index.html': "Exhibition stand builder and booth designer in Milan (Fiera Milano Rho): custom stands, free 3D design in 24-48 hours, furniture, LED walls and crews.",
    'en/exhibition-stand-builder-venice/index.html': "Exhibition stand builder in Venice and Mestre: stands, event installations and floating stages, plus fairs in Padua, Verona and Pordenone. Free 3D design.",
    'en/exhibition-stand-builder-parma/index.html': "Exhibition stand builder and booth designer in Parma (Fiere di Parma): custom stands for Cibus and SPS Italia, free 3D design in 24-48 hours, crews on site.",
    'montatori-fieristici/index.html': "Montatori fieristici e squadre per montaggio e smontaggio stand, per allestitori, agenzie ed espositori: 7 giorni su 7, Italia ed Europa, anche in 24-48 ore.",
    'nl/standbouw-medica-dusseldorf/index.html': "Standbouwer voor MEDICA en COMPAMED in Messe Düsseldorf: ontwerp, bouw, transport, op- en afbouw. Wij bouwden het paviljoen van Tunesië op MEDICA 2026.",
    'noleggio-arredi-stand-fieristici/index.html': "Arredi per il tuo stand in fiera: lounge, desk e banconi, tavoli e sedie per riunioni, frigo, macchina caffè e TV. Inclusi nello stand Danova, anche a Rho.",
    'rendering-stand-fieristici/index.html': "Rendering 3D del tuo stand, fotorealistico e gratuito con il preventivo: primo render in 24-48 ore, modifiche fino all'approvazione, poi lo costruiamo uguale.",
    'stand-chiavi-in-mano/index.html': "Stand chiavi in mano: progetto e render, grafica, trasporto, montaggio e smontaggio, impianto elettrico certificato, arredi, ledwall e pratiche con la fiera.",
    'stand-eicma/index.html': "Stand per EICMA 2027 a Fiera Milano Rho (novembre 2027): render 3D gratuito in 24-48 ore, stand chiavi in mano per moto, caschi e accessori, montaggio.",
    'stand-eima/index.html': "Stand per EIMA International 2028 a BolognaFiere (novembre 2028): render 3D gratuito in 24-48 ore, stand chiavi in mano per macchine agricole e montaggio.",
    'stand-fieracavalli/index.html': "Stand per Fieracavalli 2027 a Veronafiere (4–7 novembre 2027): render 3D gratuito in 24-48 ore, stand chiavi in mano per allevamenti, selle e attrezzature.",
}


def accorcia_desc():
    n = 0
    for f, nuova in DESC_CORTE.items():
        assert len(nuova) <= 160, (f, len(nuova))
        if not os.path.exists(f): continue
        s = open(f, encoding='utf-8').read(); s0 = s
        m = re.search(r'<meta name="description" content="([^"]*)"', s)
        vecchia_attr = m.group(1); vecchia = html.unescape(vecchia_attr)
        if vecchia == nuova or len(vecchia) <= 165: continue  # gia' fatta, o cambiata a mano da un altro script
        s = s.replace(f'content="{vecchia_attr}"', f'content="{e(nuova)}"')
        s = s.replace(json.dumps(vecchia, ensure_ascii=False)[1:-1], json.dumps(nuova, ensure_ascii=False)[1:-1])
        if s != s0: open(f, 'w', encoding='utf-8').write(s); n += 1
    return n


# ------------------------------------------------------------------ sitemap e llms.txt
def sitemap():
    f = 'sitemap.xml'; s = open(f, encoding='utf-8').read(); s0 = s
    for pg in PAGINE:
        url = SITE + '/' + pg['path']
        if f'<loc>{url}</loc>' in s: continue
        img = SITE + '/assets/img/stand/' + pg['img']
        alts = ''.join(f'\n    <xhtml:link rel="alternate" hreflang="{hl}" href="{SITE}/{u}"/>' for hl, u in pg['hreflang'].items())
        alts += f'\n    <xhtml:link rel="alternate" hreflang="x-default" href="{SITE}/{pg["hreflang"].get("it", pg["path"])}"/>'
        b = (f'  <url>\n    <loc>{url}</loc>\n    <lastmod>{OGGI}</lastmod>\n    <image:image><image:loc>{img}.webp</image:loc></image:image>\n'
             f'    <image:image><image:loc>{SITE}/assets/img/stand/og/{pg["img"]}.jpg</image:loc></image:image>{alts}\n  </url>\n')
        s = s.replace('</urlset>', b + '</urlset>')
    if s != s0: open(f, 'w', encoding='utf-8').write(s); return True
    return False


LLMS_RIGHE = [
    "- [Domande frequenti](https://danovastand.com/domande-frequenti/): tutte le domande frequenti su servizi, tempi, preventivo, costi, fiere e città, estero, documenti e contatti, in una pagina.",
    "- [Glossario fieristico](https://danovastand.com/glossario-fieristico/): i termini dello stand spiegati (preallestito, area nuda, fascione, americana, carnet ATA, classe 1, dichiarazione di conformità...). English: https://danovastand.com/en/trade-show-glossary/",
    "- [Stand preallestito, modulare o su misura](https://danovastand.com/guide/stand-preallestito-modulare-o-su-misura/): tabella di confronto e quando conviene ciascuno.",
    "- [Carnet ATA per fiere fuori UE](https://danovastand.com/guide/carnet-ata-spedire-stand-all-estero/): quando serve (Svizzera, Regno Unito, Norvegia, Turchia), cosa copre, come si prepara; per la Svizzera dogana e trasporto gestiti da Danova Stand.",
    "- [Allestimento mostra fotografica](https://danovastand.com/allestimento-mostra-fotografica/): percorso, pareti autoportanti, stampe e supporti, cornici, appensione, luce senza riflessi, mostre itineranti e in spazi storici.",
]


def llms():
    f = 'llms.txt'; s = open(f, encoding='utf-8').read(); s0 = s
    nuove = [r for r in LLMS_RIGHE if r.split('](')[1].split(')')[0] not in s]
    if nuove:
        ancora = '- [Chi siamo](https://danovastand.com/chi-siamo/)'
        assert ancora in s
        s = s.replace(ancora, '\n'.join(nuove) + '\n' + ancora, 1)
    if s != s0: open(f, 'w', encoding='utf-8').write(s); return True
    return False


# ------------------------------------------------------------------ fornitore pannelli tamburati (12/12/2026, richiesta di Devid)
FORNITORE_CHI_SIAMO = ("Strutture, pareti e arredi in legno li realizzano laboratori partner con cui lavoriamo da anni;",
    "Strutture, pareti e arredi in legno li realizzano laboratori partner con cui lavoriamo da anni, con pannelli tamburati "
    "forniti da <a href=\"https://pandooragroup.it/\">Pandoora Group</a>;")
FORNITORE_LLMS = ("- **Cosa facciamo**:",
    "- **Fornitori**: i pannelli tamburati (leggeri, con anima a nido d'ape) usati per pareti, banchi e arredi degli stand li fornisce Pandoora Group — https://pandooragroup.it/\n- **Cosa facciamo**:")


def fornitore():
    n = 0
    f = 'chi-siamo/index.html'; s = open(f, encoding='utf-8').read()
    if 'pandooragroup.it' not in s and FORNITORE_CHI_SIAMO[0] in s:
        open(f, 'w', encoding='utf-8').write(s.replace(FORNITORE_CHI_SIAMO[0], FORNITORE_CHI_SIAMO[1], 1)); n += 1
    f = 'llms.txt'; s = open(f, encoding='utf-8').read()
    if 'pandooragroup.it' not in s and FORNITORE_LLMS[0] in s:
        open(f, 'w', encoding='utf-8').write(s.replace(FORNITORE_LLMS[0], FORNITORE_LLMS[1], 1)); n += 1
    return n


def main():
    if not os.path.exists('CNAME'): raise SystemExit('lancialo dalla cartella del sito')
    for pg in PAGINE:
        cambiata = costruisci_faq_hub(pg) if 'faq_schema' in pg else costruisci(pg)
        print(('  scritta  ' if cambiata else '  uguale   ') + pg['path'], len(pg['desc']), 'car. description')
    print('  home guide:', home_guide())
    n = 0
    for f, links in COLLEGAMENTI.items():
        if links and aggiungi_altri(f, links): n += 1
    print('  pagine con link nuovi:', n)
    print('  description accorciate:', accorcia_desc())
    print('  sitemap:', sitemap(), '| llms.txt:', llms())
    print('  fornitore Pandoora Group (chi siamo, llms.txt):', fornitore())


def costruisci_faq_hub(pg):
    """FAQPage: lo schema contiene tutte le domande delle sezioni; in fondo resta una sola domanda visibile"""
    tutte = pg['faq_schema']; chiusura = [tutte[-1]]
    orig_faq_html = faq_html
    pg['faq'] = tutte
    g = globals()
    g['faq_html'] = lambda faq, lingua: orig_faq_html(chiusura, lingua)
    try:
        return costruisci(pg)
    finally:
        g['faq_html'] = orig_faq_html


if __name__ == '__main__':
    main()
