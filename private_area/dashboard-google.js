/* DANOVA STAND — dashboard · scheda Google: controlla quali pagine della sitemap sono già su Google
   (API "Controllo URL" di Search Console, solo lettura) e dà l'elenco di quelle da far indicizzare a mano.
   Il lavoro lo fa la funzione Supabase "ds" (azioni google_stato, google_controlla, google_sitemap).
   In alto le 11 pagine del giorno da far indicizzare (google_fatta) e l'automatico del mattino (google_acceso).
   In fondo "Rendimento su Google" (10/12/2026): occasioni per Paese, cali, doppioni, pagine uscite (google_rend, google_rend_*). */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NF = new Intl.NumberFormat('it-IT');
  var dt = function (t) { if (!t) return '—'; var d = new Date(t * 1000); return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' }); };
  function api(a, corpo) {
    var opt = { cache: 'no-store', headers: PDADM.headers() };
    if (corpo) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(corpo); }
    return fetch(PDADM.url('a=' + a), opt).then(function (r) { if (r.status === 401) { PDADM.esci(); throw new Error('accesso'); } return r.json(); });
  }
  var inp = 'background:var(--page);border:1px solid var(--line-2);border-radius:8px;padding:7px;color:inherit';
  $('#tab-google').innerHTML =
    '<div class="card">' +
      '<h3>Indicizzazione su Google · <span id="gg-dom"></span></h3>' +
      '<p class="muted small" style="margin:6px 0 14px">Controlla le pagine della sitemap con Search Console e vi dice quali <b>non</b> sono ancora su Google. ' +
      'Google non permette di chiedere l\'indicizzazione via API: per quelle pagine usate "Apri in Search Console" → <i>Richiedi indicizzazione</i>.</p>' +
      '<div id="gg-kpi" class="mini-kpi" style="grid-template-columns:repeat(5,1fr);margin-bottom:14px"></div>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
        '<button id="gg-tutto" class="btn">Controlla tutte le pagine</button>' +
        '<button id="gg-stop" class="ghost" hidden>Ferma</button>' +
        '<button id="gg-sitemap" class="ghost">Reinvia la sitemap a Google</button>' +
        '<button id="gg-agg" class="ghost">Aggiorna</button>' +
      '</div>' +
      '<p id="gg-msg" class="small" style="margin:12px 0 0" hidden></p>' +
      '<h3 class="mt">Controllo automatico ogni mattina</h3>' +
      '<p class="muted small" style="margin:6px 0 10px">Da solo controlla le pagine, reinvia la sitemap e prepara le 11 pagine del giorno.</p>' +
      '<p class="small" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 12px"><span id="gg-sw-t" role="status"></span><button id="gg-sw-b" class="ghost" hidden></button></p>' +
      '<h3 class="mt">Da far indicizzare oggi · <span id="gg-oggi-n"></span></h3>' +
      '<p class="muted small" style="margin:6px 0 10px">Per ogni pagina: <b>Apri in Search Console</b> → <b>Richiedi indicizzazione</b> → tornate qui e premete <b>Fatta</b>. Quelle che non fate restano per domani.</p>' +
      '<div id="gg-oggi" class="small"></div>' +
      '<div id="gg-motivi" class="mt"></div>' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap" class="mt">' +
        '<h3 style="margin:0">Pagine non ancora su Google</h3>' +
        '<span style="display:flex;gap:8px"><input id="gg-filtro" placeholder="Filtra…" style="' + inp + '"><button id="gg-copia" class="ghost">Copia i link</button></span>' +
      '</div>' +
      '<div id="gg-lista" class="small" style="margin-top:10px;max-height:60vh;overflow:auto"></div>' +
    '</div>';
  var ultimo = null, ferma = false, lavora = false;
  var msg = function (t, male) { var p = $('#gg-msg'); p.hidden = !t; p.textContent = t || ''; p.style.color = male ? 'var(--bad)' : 'var(--good)'; };
  function ispeziona(r, u) { return 'https://search.google.com/search-console/inspect?resource_id=' + encodeURIComponent(r.proprieta) + '&id=' + encodeURIComponent(u); }
  function visibili() { var f = ($('#gg-filtro').value || '').toLowerCase(); return (ultimo ? ultimo.non : []).filter(function (x) { return !f || (x.url + ' ' + x.stato).toLowerCase().indexOf(f) >= 0; }); }
  function lista() {
    var r = ultimo, v = visibili();
    $('#gg-lista').innerHTML = !r ? '' : !v.length ? '<span class="muted">' + (r.controllate ? 'Nessuna: tutte le pagine controllate sono su Google 🎉' : 'Ancora nessun controllo fatto.') + '</span>' :
      '<table style="width:100%;border-collapse:collapse">' + v.map(function (x) {
        return '<tr style="border-top:1px solid var(--line)"><td style="padding:6px 8px 6px 0;word-break:break-all">' + esc(x.url) + '</td>' +
          '<td style="padding:6px 8px" class="muted">' + esc(x.stato || x.verdetto) + '</td>' +
          '<td style="padding:6px 8px;white-space:nowrap" class="muted" title="Ultima scansione di Google">' + dt(x.crawl) + '</td>' +
          '<td style="padding:6px 0;white-space:nowrap"><a class="ghost" target="_blank" rel="noopener" href="' + esc(ispeziona(r, x.url)) + '">Apri in Search Console</a></td></tr>';
      }).join('') + '</table>';
  }
  var acceso = null;
  function giorno(r) {
    var g = r.giorno, b = $('#gg-sw-b');
    if (!g) { b.hidden = true; $('#gg-oggi-n').textContent = ''; $('#gg-oggi').innerHTML = ''; $('#gg-sw-t').innerHTML = '<span class="muted">Da attivare: ripubblicate la funzione ds in Supabase.</span>'; return; }
    acceso = g.acceso; b.hidden = !g.previsto; b.disabled = false; b.textContent = acceso ? 'Spegni' : 'Accendi';
    $('#gg-sw-t').innerHTML = !g.previsto ? '<span class="muted">Non previsto per questo sito.</span>' :
      (acceso ? '<b style="color:var(--good)">Acceso</b>' : '<b style="color:var(--bad)">Spento</b>') + ' · ' +
      (g.ultimo ? 'ultimo controllo ' + new Date(g.ultimo * 1000).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ancora nessun controllo automatico') +
      (g.esito && g.esito !== 'ok' ? ' · <span style="color:var(--bad)">' + esc(g.esito) + '</span>' : '');
    var fatte = g.pagine.filter(function (p) { return p.fatta; }).length;
    $('#gg-oggi-n').textContent = g.pagine.length ? fatte + ' di ' + g.pagine.length + ' fatte' : 'nessuna';
    $('#gg-oggi').innerHTML = g.pagine.length ? '<table style="width:100%;border-collapse:collapse">' + g.pagine.map(function (p) {
      return '<tr style="border-top:1px solid var(--line)"><td style="padding:8px 8px 8px 0;word-break:break-all' + (p.fatta ? ';opacity:.55' : '') + '">' + (p.fatta ? '✓ ' : '') + esc(p.url) + '</td>' +
        '<td style="padding:8px" class="muted">' + esc(p.stato) + '</td>' +
        '<td style="padding:8px 0;white-space:nowrap;text-align:right">' + (p.fatta ? '' : '<a class="ghost" target="_blank" rel="noopener" href="' + esc(ispeziona(r, p.url)) + '">Apri in Search Console</a> ') +
        '<button class="ghost" data-u="' + esc(p.url) + '" data-f="' + (p.fatta ? 0 : 1) + '">' + (p.fatta ? 'Annulla' : 'Fatta') + '</button></td></tr>';
    }).join('') + '</table>' : '<span class="muted">' + (r.controllate ? 'Nessuna pagina da chiedere oggi.' : 'Prima serve un controllo: premete "Controlla tutte le pagine" o aspettate domattina.') + '</span>';
  }
  $('#gg-oggi').addEventListener('click', function (e) {
    var b = e.target.closest('button[data-u]'); if (!b) return; b.disabled = true;
    api('google_fatta', { url: b.dataset.u, fatta: b.dataset.f === '1' }).then(function (r) { if (!r.ok) throw new Error(r.errore); return carica(); })
      .catch(function (x) { b.disabled = false; if (x.message !== 'accesso') msg(x.message, true); });
  });
  $('#gg-sw-b').addEventListener('click', function () {
    var b = this; b.disabled = true;
    api('google_acceso', { acceso: !acceso }).then(function (r) { if (!r.ok) throw new Error(r.errore); return carica(); })
      .catch(function (x) { b.disabled = false; if (x.message !== 'accesso') msg(x.message, true); });
  });
  function mostra(r) {
    giorno(r);
    ultimo = r;
    $('#gg-dom').textContent = r.dominio || '';
    $('#gg-kpi').innerHTML = [
      ['Pagine in sitemap', r.in_sitemap], ['Su Google', r.indicizzate], ['Non su Google', r.non_indicizzate], ['Mai controllate', r.mai], ['Controlli ultime 24 ore', r.controlli_24h]
    ].map(function (k) { return '<div><b>' + NF.format(k[1] || 0) + '</b><span class="muted small" style="display:block">' + k[0] + '</span></div>'; }).join('');
    var m = r.motivi || {};
    $('#gg-motivi').innerHTML = Object.keys(m).length ? '<div class="small">' + Object.keys(m).sort(function (a, b) { return m[b] - m[a]; }).map(function (k) { return '<span class="ghost" style="display:inline-block;margin:0 6px 6px 0;cursor:pointer" data-m="' + esc(k) + '">' + esc(k) + ' · <b>' + m[k] + '</b></span>'; }).join('') + '</div>' : '';
    if (!r.configurato) msg('Manca il collegamento con Google: seguite la guida (segreto GOOGLE_SA_JSON in Supabase).', true);
    lista();
  }
  $('#gg-motivi').addEventListener('click', function (e) { var s = e.target.closest('[data-m]'); if (!s) return; var f = $('#gg-filtro'); f.value = f.value === s.dataset.m ? '' : s.dataset.m; lista(); });
  $('#gg-filtro').addEventListener('input', lista);
  $('#gg-copia').addEventListener('click', function () {
    var t = visibili().map(function (x) { return x.url; }).join('\n'); if (!t) return;
    (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(function () { msg(visibili().length + ' link copiati.'); }, function () { msg('Copia non riuscita: selezionate i link a mano.', true); });
  });
  function carica() {
    return api('google_stato').then(function (r) { if (!r.ok) throw new Error(r.errore); msg(''); mostra(r); }).catch(function (e) { if (e.message !== 'accesso') msg(e.message, true); });
  }
  function giro(fatti) {
    if (ferma) { fine('Fermato: ' + fatti + ' pagine controllate.'); return; }
    api('google_controlla', { quanti: 30 }).then(function (r) {
      if (!r.ok) throw new Error(r.errore);
      fatti += r.controllati; mostra(r);
      if (r.fermato) { fine(r.fermato, true); return; }
      if (!r.controllati) { fine(fatti ? 'Fatto: ' + fatti + ' pagine controllate.' : 'Niente da controllare: le pagine sono già state controllate di recente.'); return; }
      msg('Controllo in corso… ' + fatti + ' pagine controllate (restano ' + r.mai + ' mai controllate).');
      giro(fatti);
    }).catch(function (e) { fine(e.message, true); });
  }
  function fine(t, male) { lavora = false; $('#gg-tutto').disabled = false; $('#gg-stop').hidden = true; msg(t, male); }
  $('#gg-tutto').addEventListener('click', function () {
    if (lavora) return; lavora = true; ferma = false;
    this.disabled = true; $('#gg-stop').hidden = false; msg('Controllo in corso…'); giro(0);
  });
  $('#gg-stop').addEventListener('click', function () { ferma = true; msg('Mi fermo dopo questo blocco…'); });
  $('#gg-agg').addEventListener('click', carica);
  $('#gg-sitemap').addEventListener('click', function () {
    var b = this; b.disabled = true;
    api('google_sitemap', {}).then(function (r) { if (!r.ok) throw new Error(r.errore); mostra(r); msg(r.messaggio); }).catch(function (e) { msg(e.message, true); }).then(function () { b.disabled = false; });
  });
  /* ---------- Rendimento su Google: occasioni, cali, doppioni, marchio (10/12/2026, come su Pan.door.a) ---------- */
  $('#tab-google').insertAdjacentHTML('beforeend',
    '<div class="card mt">' +
      '<h3>Rendimento su Google · <span id="gr-dom"></span></h3>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px"><span id="gr-t" class="small"></span><button id="gr-auto" class="ghost" hidden></button></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px"><button id="gr-agg" class="btn">Aggiorna i dati</button></div>' +
      '<p id="gr-msg" class="small" style="margin:12px 0 0" role="status" hidden></p><div id="gr-dati"></div>' +
    '</div>');
  var gr = null, grPaese = '', dq = function (t) { return new Date(t * 1000).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); };
  var NOMI_P = (function () { try { return new Intl.DisplayNames(['it'], { type: 'region' }); } catch (e) { return null; } })();
  var ISO3 = { ita: 'IT', deu: 'DE', fra: 'FR', esp: 'ES', aut: 'AT', che: 'CH', gbr: 'GB', usa: 'US', nld: 'NL', bel: 'BE', pol: 'PL', prt: 'PT', rou: 'RO', svn: 'SI', hrv: 'HR', alb: 'AL', srb: 'RS', grc: 'GR', cze: 'CZ', svk: 'SK', hun: 'HU', bgr: 'BG', tur: 'TR', are: 'AE', sau: 'SA', chn: 'CN', swe: 'SE', dnk: 'DK', nor: 'NO', fin: 'FI', est: 'EE', ltu: 'LT', lva: 'LV', ind: 'IN', jpn: 'JP', kor: 'KR', rus: 'RU', ukr: 'UA', bra: 'BR', can: 'CA', aus: 'AU', isr: 'IL', irn: 'IR', pak: 'PK', bgd: 'BD', idn: 'ID', mys: 'MY', tha: 'TH', vnm: 'VN', tun: 'TN', mar: 'MA', egy: 'EG', qat: 'QA', lux: 'LU', irl: 'IE', mex: 'MX' };
  var paese = function (p) { p = String(p || '').toLowerCase(); if (p === 'zzz' || !p) return 'Paese non noto'; try { if (ISO3[p] && NOMI_P) return NOMI_P.of(ISO3[p]); } catch (e) {} return p.toUpperCase(); };
  var grMsg = function (t, male) { var p = $('#gr-msg'); p.hidden = !t; p.textContent = t || ''; p.style.color = male ? 'var(--bad)' : 'var(--good)'; };
  function grLink(u) { var n = esc(u.replace(/^https?:\/\/[^/]+/, '') || '/'); return /^https?:\/\//.test(u) ? '<a target="_blank" rel="noopener" style="color:inherit" href="' + esc(u) + '"><b>' + n + '</b></a>' : n; }
  function grRiga(testa, sotto) { return '<div style="border-top:1px solid var(--line);padding:8px 0;word-break:break-word">' + testa + '<span class="muted" style="display:block">' + sotto + '</span></div>'; }
  function grSez(t, voci, vuoto) { return '<h3 class="mt">' + t + '</h3><div class="small" style="margin-top:6px;max-height:50vh;overflow:auto">' + (voci.join('') || '<span class="muted">' + vuoto + '</span>') + '</div>'; }
  function grOcc() {
    var v = gr.dati.occasioni.filter(function (o) { return !grPaese || o.paese === grPaese; }).slice(0, grPaese ? 10 : 20);
    $('#gr-occ').innerHTML = v.map(function (o) { return grRiga(grLink(o.url), esc(paese(o.paese)) + ' · posizione ' + NF.format(o.pos) + ' · vista ' + NF.format(o.viste) + ' volte · ' + NF.format(o.clic) + ' clic in 28 giorni<br>' + esc(o.cosa) + (o.ricerche.length ? '<br>Ricerche: ' + esc(o.ricerche.join(', ')) : '')); }).join('') || '<span class="muted">Nessuna con abbastanza dati.</span>';
  }
  function grMostra(r) {
    if (!r.rendimento) { $('#gr-t').textContent = 'Da attivare: ripubblicate la funzione ds in Supabase (vedi GUIDA-SUPABASE.md).'; $('#gr-agg').disabled = true; return; }
    gr = r;
    $('#gr-dom').textContent = r.dominio || '';
    $('#gr-t').innerHTML = !r.previsto ? '<span class="muted">Controllo automatico non previsto per questo sito: i dati si leggono con "Aggiorna i dati".</span>' :
      (r.acceso ? '<b style="color:var(--good)">Acceso</b>' : '<b>Spento</b>') + ' · ogni mattina verso le 7 per Google e Bing insieme (stesso interruttore della scheda Bing); email a ' + esc(r.email) + ' il lunedì e quando una pagina esce da Google';
    $('#gr-auto').hidden = !r.previsto; $('#gr-auto').textContent = r.acceso ? 'Spegni' : 'Accendi';
    grMsg(r.esito || r.messaggio, !!r.esito);
    var d = r.dati; if (!d) { $('#gr-dati').innerHTML = '<p class="small muted mt">Nessun dato: premete "Aggiorna i dati".</p>'; return; }
    var m = d.marchio, mp = d.marchio_prima, prima = function (x) { return x == null ? '' : ' (prima ' + NF.format(x) + ')'; }, marca = esc(r.marca || 'Danova');
    var paesi = d.occasioni.map(function (o) { return o.paese; }).filter(function (p, i, a) { return a.indexOf(p) === i; });
    if (paesi.indexOf(grPaese) < 0) grPaese = '';
    $('#gr-dati').innerHTML = '<p class="small muted" style="margin:12px 0">Letti il ' + dq(r.quando) + '</p>' +
      '<div class="mini-kpi" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr))">' + [
        ['Clic in 7 giorni' + prima(d.prima.clic), d.adesso.clic], ['Visualizzazioni in 7 giorni' + prima(d.prima.viste), d.adesso.viste],
        ['Clic da chi non cercava ' + marca + ', 28 giorni' + prima(mp && mp.nuovi) + (m.stima ? ' · stima' : ''), m.nuovi], ['Clic da chi cercava ' + marca + ', 28 giorni' + prima(mp && mp.marchio) + (m.stima ? ' · stima' : ''), m.marchio]
      ].map(function (k) { return '<div><b>' + NF.format(k[1]) + '</b><span class="muted small" style="display:block">' + k[0] + '</span></div>'; }).join('') + '</div>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap" class="mt"><h3 style="margin:0">Pagine da migliorare</h3><select id="gr-paese" aria-label="Paese" style="' + inp + '"><option value="">Tutti i Paesi</option>' + paesi.map(function (p) { return '<option value="' + esc(p) + '"' + (p === grPaese ? ' selected' : '') + '>' + esc(paese(p)) + '</option>'; }).join('') + '</select></div>' +
      '<div id="gr-occ" class="small" style="margin-top:6px;max-height:50vh;overflow:auto"></div>' +
      grSez('Pagine doppione' + (d.n_doppioni > d.doppioni.length ? ' (prime ' + d.doppioni.length + ' su ' + NF.format(d.n_doppioni) + ')' : ''), d.doppioni.map(function (x) {
        return grRiga('<b>"' + esc(x.ricerca) + '"</b> · ' + esc(paese(x.paese)), x.pagine.map(function (p, i) { return grLink(p.url) + ' · posizione ' + NF.format(p.pos) + ' · ' + NF.format(p.clic) + ' clic' + (i ? '' : ' · <b>la più forte</b>'); }).join('<br>')); }), 'Nessuna pagina si fa concorrenza.') +
      grSez('Pagine uscite da Google', r.uscite.map(function (u) { return grRiga(grLink(u.url), esc(u.stato)); }), 'Nessuna rilevata.') +
      grSez('Pagine in calo', d.cali.map(function (c) { return grRiga(grLink(c.url), esc(c.testo)); }), 'Nessun calo importante.');
    grOcc();
  }
  $('#gr-dati').addEventListener('change', function (e) { if (e.target.id === 'gr-paese') { grPaese = e.target.value; grOcc(); } });
  function grApi(a, corpo, b, attesa) {
    var testo = b && b.textContent; if (b) { b.disabled = true; if (attesa) b.textContent = attesa; }
    var fine = function () { if (b) { b.disabled = false; if (attesa) b.textContent = testo; } };
    return api(a, corpo).then(function (r) { if (!r.ok) throw new Error(r.errore); fine(); grMostra(r); }).catch(function (e) { fine(); if (e.message !== 'accesso') grMsg(e.message, true); });
  }
  $('#gr-agg').addEventListener('click', function () { grApi('google_rend_aggiorna', {}, this, 'Leggo i dati…'); });
  $('#gr-auto').addEventListener('click', function () { grApi('google_rend_auto', { acceso: !(gr && gr.acceso) }, this); });   // stesso interruttore della scheda Bing
  function apri(t) { if (t === 'google' && !lavora) { carica(); grApi('google_rend'); } }
  document.addEventListener('pd-tab', function (e) { apri(e.detail); });
  var att = $('.tabs button.on'); if (att) apri(att.dataset.tab);
})();
