/* DANOVA STAND — dashboard · scheda Bing: un pulsante che manda a Bing i prossimi 100 link
   della lista private_area/bing-lista.txt (se manca, della sitemap), saltando quelli già inviati.
   Il lavoro vero lo fa la funzione Supabase "ds" (azioni bing_stato, bing_invia, bing_segna, bing_azzera).
   Finita la lista il pulsante la reinvia; "Reinvia pagine" rimanda quelle scelte, quante volte si vuole (bing_pagine, bing_reinvia).
   In fondo "Rendimento su Bing" (10/12/2026): occasioni, cali ed errori, email il lunedì (bing_rendimento, bing_rend_*). */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var NF = new Intl.NumberFormat('it-IT');
  var dt = function (t) { var d = new Date(t * 1000); return d.toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: '2-digit' }) + ' ' + d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }); };
  function api(a, corpo) {
    var opt = { cache: 'no-store', headers: PDADM.headers() };
    if (corpo) { opt.method = 'POST'; opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(corpo); }
    return fetch(PDADM.url('a=' + a), opt).then(function (r) { if (r.status === 401) { PDADM.esci(); throw new Error('accesso'); } return r.json(); });
  }
  var CAMPO = 'background:var(--page);border:1px solid var(--line-2);border-radius:8px;padding:8px;color:inherit';
  var box = $('#tab-bing');
  box.innerHTML =
    '<div class="card" style="max-width:860px">' +
      '<h3>Invio link a Bing · <span id="bg-dom"></span></h3>' +
      '<p class="muted small" style="margin:6px 0 14px">Mettete i link (uno per riga, anche di siti diversi: vengono usati solo quelli del sito scelto in alto) in <b>private_area/bing-lista.txt</b> e pubblicate il sito. ' +
      'Ogni clic manda a Bing i prossimi link non ancora inviati; quando sono finiti, il pulsante li reinvia. Se nel file non ci sono link di quel sito, usa la sua sitemap. Con "Tutti i siti" lavora su Danova Stand.</p>' +
      '<div id="bg-kpi" class="mini-kpi" style="grid-template-columns:repeat(4,1fr);margin-bottom:14px"></div>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
        '<label class="small">Quanti <input id="bg-n" type="number" min="1" max="500" value="100" style="width:80px;background:var(--page);border:1px solid var(--line-2);border-radius:8px;padding:7px;color:inherit"></label>' +
        '<button id="bg-invia" class="btn">Invia i prossimi 100 a Bing</button>' +
        '<button id="bg-agg" class="ghost">Aggiorna</button>' +
      '</div>' +
      '<p id="bg-msg" class="small" style="margin:12px 0 0" hidden></p>' +
      '<div id="bg-esito"></div>' +
      '<h3 class="mt">Reinvia pagine a Bing</h3>' +
      '<p class="muted small" style="margin:6px 0 10px">Rimandate le pagine che volete, anche già inviate, tutte le volte che serve. <span id="bg-re-nota"></span></p>' +
      '<div id="bg-re">' +
        '<button id="bg-re-apri" class="ghost">Scegli le pagine</button>' +
        '<div id="bg-re-box" hidden>' +
          '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center">' +
            '<input id="bg-re-cerca" type="search" placeholder="Cerca (es. verona, /de/, stand-)" aria-label="Cerca una pagina" style="flex:1;min-width:200px;' + CAMPO + '">' +
            '<button id="bg-re-tutte" class="ghost">Seleziona le trovate</button><button id="bg-re-vuota" class="ghost">Deseleziona tutto</button>' +
          '</div>' +
          '<div id="bg-re-lista" class="small" style="max-height:300px;overflow:auto;margin:10px 0;border:1px solid var(--line-2);border-radius:8px;padding:6px 10px"></div>' +
        '</div>' +
        '<textarea id="bg-re-t" rows="3" aria-label="Link da reinviare" placeholder="Oppure incollate qui i link da reinviare, uno per riga" style="display:block;width:100%;margin:10px 0;' + CAMPO + '"></textarea>' +
        '<button id="bg-re-invia" class="btn" disabled>Reinvia a Bing</button>' +
        '<p id="bg-re-msg" class="small" role="status" style="margin:10px 0 0" hidden></p>' +
      '</div>' +
      '<div id="bg-re-storico" class="small" style="margin-top:12px"></div>' +
      '<h3 class="mt">Prossimi in coda</h3><div id="bg-prossimi" class="small muted"></div>' +
      '<h3 class="mt">Invii fatti</h3><div id="bg-storico" class="small"></div>' +
      '<h3 class="mt">Invio automatico ogni mattina</h3>' +
      '<p class="muted small" style="margin:6px 0 12px">Per Danova Stand e Danova Costruzioni, ogni mattina (dalle 6:41, GitHub può tardare) partono da sole verso Bing tante pagine della sitemap quante ne permette la quota del giorno, anche quelle già inviate; finita la sitemap ricomincia dall\'inizio. Usa la stessa quota del pulsante qui sopra.</p>' +
      '<p id="bg-sw" class="small" style="display:flex;gap:10px;align-items:center;margin:0 0 12px"><span id="bg-sw-t" role="status"></span><button id="bg-sw-b" class="ghost" hidden></button></p>' +
      '<div id="bg-auto-kpi" class="mini-kpi" style="grid-template-columns:repeat(3,1fr);margin-bottom:12px"></div>' +
      '<button id="bg-auto-ora" class="ghost">Manda ora il prossimo gruppo</button>' +
      '<div id="bg-auto" class="small" style="margin-top:12px"></div>' +
      '<details class="mt"><summary class="small muted" style="cursor:pointer">Segna come già inviati (link mandati a mano su Bing)</summary>' +
        '<textarea id="bg-segna-t" rows="6" style="width:100%;margin-top:8px;background:var(--page);border:1px solid var(--line-2);border-radius:8px;padding:8px;color:inherit" placeholder="Incollate qui i link, uno per riga"></textarea>' +
        '<div style="display:flex;gap:10px;margin-top:8px"><button id="bg-segna" class="ghost">Segna come inviati</button><button id="bg-azzera" class="ghost" style="color:var(--bad)">Azzera lo storico</button></div>' +
      '</details>' +
    '</div>';
  var msg = function (t, male) { var p = $('#bg-msg'); p.hidden = !t; p.textContent = t || ''; p.style.color = male ? 'var(--bad)' : 'var(--good)'; };
  function mostra(r) {
    var q = r.quota;
    $('#bg-dom').textContent = r.dominio || '';
    $('#bg-kpi').innerHTML = [
      ['Link in lista', NF.format(r.in_lista || 0)], ['Già inviati', NF.format(r.gia_inviati || 0)],
      ['Da inviare', NF.format(r.restano || 0)], ['Quota Bing oggi', q ? NF.format(q.giorno) : '?']
    ].map(function (k) { return '<div><b>' + k[1] + '</b><span class="muted small" style="display:block">' + k[0] + '</span></div>'; }).join('');
    $('#bg-prossimi').innerHTML = (r.prossimi || []).length ? r.prossimi.map(esc).join('<br>') + (r.restano > r.prossimi.length ? '<br>…' : '') : 'Nessuno: lista finita.';
    $('#bg-storico').innerHTML = (r.storico || []).length ? r.storico.map(function (s) { return dt(s.inviato) + ' · <b>' + s.n + '</b> link'; }).join('<br>') : '<span class="muted">Ancora nessuno.</span>';
    var n = Math.min(+$('#bg-n').value || 100, r.restano || 0, q ? q.giorno : 500);
    $('#bg-invia').textContent = n ? 'Invia i prossimi ' + n + ' a Bing' : (r.restano && q && q.giorno < 1 ? 'Quota di oggi finita: riprovate domani' : 'Niente da inviare');
    $('#bg-invia').disabled = !n;
    var tutto = !r.restano && r.in_lista > 0 && !!r.reinvii;   // lista finita: il pulsante la reinvia
    reinviaLista = tutto;
    if (tutto) {
      var m = Math.min(+$('#bg-n').value || 100, r.in_lista, 500), fermo = q && q.giorno < 1 && !r.indexnow;
      $('#bg-invia').textContent = fermo ? 'Quota di oggi finita: riprovate domani' : 'Reinvia ' + m + ' link a Bing';
      $('#bg-invia').disabled = !!fermo;
    }
    mostraReinvii(r);
    if (r.fonte) $('#bg-kpi').title = 'Fonte: ' + r.fonte;
    mostraAuto(r.auto);
  }
  /* ---- Reinvia pagine ---- */
  var reinviaLista = false, sitoOra = null, pagine = null, scelte = {}, occupato = false;
  var MAX_RIGHE = 300;
  function mostraReinvii(r) {
    if (sitoOra !== null && sitoOra !== r.sito) { pagine = null; scelte = {}; $('#bg-re-t').value = ''; $('#bg-re-box').hidden = true; $('#bg-re-apri').hidden = false; msgRe(''); }
    sitoOra = r.sito;
    $('#bg-re').hidden = !r.reinvii;
    if (!r.reinvii) { $('#bg-re-nota').textContent = ''; $('#bg-re-storico').innerHTML = '<span class="muted">Da attivare: ripubblicate la funzione ds in Supabase (vedi GUIDA-SUPABASE.md).</span>'; return; }
    $('#bg-re-nota').textContent = r.indexnow ? 'Se la quota Bing di oggi finisce, le altre partono con IndexNow.' : 'Per questo sito vale la quota giornaliera di Bing.';
    $('#bg-re-storico').innerHTML = r.reinvii.map(function (g) {
      return '<details style="margin:4px 0"><summary style="cursor:pointer">' + dt(g.inviato) + ' · <b>' + g.n + '</b> link · ' + esc(g.metodo) + (g.esito ? ' · <span class="muted">' + esc(g.esito) + '</span>' : '') +
        '</summary><div class="muted" style="margin:6px 0 8px">' + g.urls.map(esc).join('<br>') + '</div></details>';
    }).join('');
    contaRe();
  }
  function msgRe(t, male) { var p = $('#bg-re-msg'); p.hidden = !t; p.textContent = t || ''; p.style.color = male ? 'var(--bad)' : 'var(--good)'; }
  function daReinviare() {
    var v = {};
    Object.keys(scelte).concat($('#bg-re-t').value.match(/https?:\/\/[^\s<>"',;]+/g) || []).forEach(function (u) { v[u] = 1; });
    return Object.keys(v);
  }
  function contaRe() {
    var n = daReinviare().length, b = $('#bg-re-invia');
    b.disabled = occupato || !n;
    b.textContent = occupato ? 'Invio in corso…' : n ? 'Reinvia ' + NF.format(n) + (n === 1 ? ' pagina' : ' pagine') + ' a Bing' : 'Reinvia a Bing';
  }
  function trovate() { var c = $('#bg-re-cerca').value.trim().toLowerCase(); return (pagine || []).filter(function (p) { return !c || p.url.toLowerCase().indexOf(c) >= 0; }); }
  function elenco() {
    var l = trovate();
    $('#bg-re-lista').innerHTML = (l.length ? l.slice(0, MAX_RIGHE).map(function (p) {
      return '<label style="display:flex;gap:8px;align-items:baseline;padding:3px 0;cursor:pointer"><input type="checkbox" data-u="' + esc(p.url) + '"' + (scelte[p.url] ? ' checked' : '') + '>' +
        '<span style="flex:1;min-width:0;overflow-wrap:anywhere">' + esc(p.url.replace(/^https?:\/\/[^/]+/, '') || '/') + '</span><span class="muted" style="white-space:nowrap">' + (p.inviato ? dt(p.inviato) : 'mai inviata') + '</span></label>';
    }).join('') : '<span class="muted">Nessuna pagina trovata.</span>') +
      (l.length > MAX_RIGHE ? '<p class="muted">…e altre ' + NF.format(l.length - MAX_RIGHE) + ': usate la ricerca.</p>' : '');
    $('#bg-re-tutte').textContent = 'Seleziona le ' + NF.format(l.length) + ' trovate';
    contaRe();
  }
  function caricaPagine() {
    var sito = sitoOra;
    return api('bing_pagine').then(function (r) { if (!r.ok) throw new Error(r.errore); if (sito !== sitoOra) return; pagine = r.pagine; elenco(); });
  }
  $('#bg-re-apri').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Carico le pagine…'; msgRe('');
    caricaPagine().then(function () { if (pagine) { $('#bg-re-box').hidden = false; b.hidden = true; } })
      .catch(function (e) { if (e.message !== 'accesso') msgRe(e.message, true); })
      .then(function () { b.disabled = false; b.textContent = 'Scegli le pagine'; });
  });
  $('#bg-re-cerca').addEventListener('input', elenco);
  $('#bg-re-t').addEventListener('input', contaRe);
  $('#bg-re-lista').addEventListener('change', function (e) { var u = e.target.dataset.u; if (!u) return; if (e.target.checked) scelte[u] = 1; else delete scelte[u]; contaRe(); });
  $('#bg-re-tutte').addEventListener('click', function () { trovate().forEach(function (p) { scelte[p.url] = 1; }); elenco(); });
  $('#bg-re-vuota').addEventListener('click', function () { scelte = {}; elenco(); });
  $('#bg-re-invia').addEventListener('click', function () {
    var urls = daReinviare(); if (!urls.length || occupato) return;
    occupato = true; contaRe(); msgRe('');
    api('bing_reinvia', { urls: urls }).then(function (r) {
      if (!r.ok) throw new Error(r.errore);
      scelte = {}; $('#bg-re-t').value = '';
      msgRe('Fatto: ' + r.metodo + (r.esito ? ' (' + r.esito + ')' : '') + '.');
      carica(); if (pagine) caricaPagine().catch(function () {});
    }).catch(function (e) { if (e.message !== 'accesso') msgRe(e.message, true); }).then(function () { occupato = false; contaRe(); });
  });
  var acceso = null;
  function mostraAcceso(a) {
    var b = $('#bg-sw-b'); acceso = a && a.acceso;
    b.hidden = !a || !a.previsto; b.disabled = false; b.textContent = acceso ? 'Spegni' : 'Accendi';
    $('#bg-sw-t').innerHTML = !a || a.previsto === undefined ? '<span class="muted">Accendi/Spegni da attivare: ripubblicate la funzione ds in Supabase.</span>' :
      !a.previsto ? '<span class="muted">Non previsto per questo sito.</span>' :
      acceso ? '<b style="color:var(--good)">Acceso</b> · ogni giorno, tutta la quota disponibile' : '<b style="color:var(--bad)">Spento</b> · non parte nessun invio automatico';
  }
  $('#bg-sw-b').addEventListener('click', function () {
    var b = this; b.disabled = true;
    api('bing_acceso', { acceso: !acceso }).then(function (r) { if (!r.ok) throw new Error(r.errore); return carica(); })
      .catch(function (e) { b.disabled = false; if (e.message !== 'accesso') msg(e.message, true); });
  });
  function mostraAuto(a) {
    mostraAcceso(a);
    if (!a) { $('#bg-auto-kpi').innerHTML = ''; $('#bg-auto').innerHTML = '<span class="muted">Da attivare: ripubblicate la funzione ds in Supabase (vedi GUIDA-SUPABASE.md).</span>'; $('#bg-auto-ora').disabled = true; return; }
    $('#bg-auto-ora').disabled = false;
    var ult = a.giri[0];
    $('#bg-auto-kpi').innerHTML = [
      ['Pagine nel giro', a.totale ? NF.format(a.totale) : '?'],
      ['Prossimo gruppo da', a.totale ? 'n. ' + NF.format(a.prossimo + 1) : 'n. 1'],
      ['Ultimo invio', ult ? dt(ult.inviato) : 'ancora nessuno']
    ].map(function (k) { return '<div><b style="font-size:18px">' + esc(k[1]) + '</b><span class="muted small" style="display:block">' + k[0] + '</span></div>'; }).join('');
    $('#bg-auto').innerHTML = a.giri.length ? a.giri.map(function (g) {
      var buono = g.n > 0;
      var testa = dt(g.inviato) + ' · <b>' + g.n + '</b> link' + (buono ? ' (n. ' + (g.da + 1) + '–' + (g.da + g.n) + ' di ' + g.totale + ')' : '') +
        ' · ' + esc(g.metodo || '—') + ' · ' + esc(g.origine) + (g.esito && g.esito !== 'ok' ? ' · <span style="color:var(' + (buono ? '--accent' : '--bad') + ')">' + esc(g.esito) + '</span>' : '');
      return '<details style="margin:4px 0"><summary style="cursor:pointer">' + testa + '</summary><div class="muted" style="margin:6px 0 8px">' + g.urls.map(esc).join('<br>') + '</div></details>';
    }).join('') : '<span class="muted">Ancora nessun invio automatico: il primo parte domani mattina, oppure premete il pulsante.</span>';
  }
  function carica() {
    msg('');
    return api('bing_stato').then(function (r) { if (!r.ok) throw new Error(r.errore); mostra(r); }).catch(function (e) { if (e.message !== 'accesso') msg(e.message, true); });
  }
  $('#bg-agg').addEventListener('click', carica);
  $('#bg-n').addEventListener('change', carica);
  $('#bg-invia').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Invio in corso…'; $('#bg-esito').innerHTML = '';
    if (reinviaLista) {
      api('bing_reinvia', { quanti: +$('#bg-n').value || 100 }).then(function (r) {
        if (!r.ok) throw new Error(r.errore);
        return carica().then(function () { msg('Fatto: ' + r.n + ' link reinviati (' + r.metodo + (r.esito ? ' · ' + r.esito : '') + ').'); });
      }).catch(function (e) { if (e.message !== 'accesso') carica().then(function () { msg(e.message, true); }); });
      return;
    }
    api('bing_invia', { quanti: +$('#bg-n').value || 100 }).then(function (r) {
      if (!r.ok) throw new Error(r.errore);
      msg('Fatto: ' + r.inviati.length + ' link inviati a Bing.');
      $('#bg-esito').innerHTML = '<details class="mt"><summary class="small" style="cursor:pointer">Vedi i ' + r.inviati.length + ' link inviati</summary><div class="small muted" style="margin-top:6px">' + r.inviati.map(esc).join('<br>') + '</div></details>';
      mostra(r);
    }).catch(function (e) { if (e.message !== 'accesso') { msg(e.message, true); carica().then(function () { msg(e.message, true); }); } });
  });
  $('#bg-auto-ora').addEventListener('click', function () {
    var b = this; b.disabled = true; b.textContent = 'Invio in corso…';
    api('bing_auto_ora', { quanti: +$('#bg-n').value || 100 }).then(function (r) {
      b.textContent = 'Manda ora il prossimo gruppo';
      if (!r.ok) throw new Error(r.errore);
      return carica().then(function () { msg('Fatto: ' + r.n + ' link inviati con ' + r.metodo + ' (n. ' + (r.da + 1) + '–' + (r.da + r.n) + ' di ' + r.totale + ').'); });
    }).catch(function (e) { b.textContent = 'Manda ora il prossimo gruppo'; b.disabled = false; if (e.message !== 'accesso') carica().then(function () { msg(e.message, true); }); });
  });
  $('#bg-segna').addEventListener('click', function () {
    var t = $('#bg-segna-t').value; if (!t.trim()) return;
    api('bing_segna', { testo: t }).then(function (r) { if (!r.ok) throw new Error(r.errore); $('#bg-segna-t').value = ''; carica().then(function () { msg(r.segnati + ' link segnati come già inviati.'); }); }).catch(function (e) { msg(e.message, true); });
  });
  $('#bg-azzera').addEventListener('click', function () {
    if (!confirm('Cancellare lo storico degli invii? Al prossimo clic i link verranno mandati di nuovo dall\'inizio della lista.')) return;
    api('bing_azzera', {}).then(function (r) { if (!r.ok) throw new Error(r.errore); carica(); }).catch(function (e) { msg(e.message, true); });
  });
  /* ---------- Rendimento: occasioni, errori, cali (10/12/2026, come su Pan.door.a) ---------- */
  box.insertAdjacentHTML('beforeend',
    '<div class="card mt" style="max-width:860px">' +
      '<h3>Rendimento su Bing · <span id="br-dom"></span></h3>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:8px"><span id="br-t" class="small"></span><button id="br-auto" class="ghost" hidden></button></div>' +
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px"><button id="br-agg" class="btn">Aggiorna i dati</button><button id="br-mail" class="ghost">Mandami l\'email adesso</button></div>' +
      '<p id="br-msg" class="small" style="margin:12px 0 0" role="status" hidden></p>' +
      '<div id="br-dati"></div>' +
    '</div>');
  var rAcceso = false;
  var rMsg = function (t, male) { var p = $('#br-msg'); p.hidden = !t; p.textContent = t || ''; p.style.color = male ? 'var(--bad)' : 'var(--good)'; };
  function rVoce(u, sotto) {
    var nome = esc(u.replace(/^https?:\/\/[^/]+/, '') || '/');
    return '<div style="border-top:1px solid var(--line);padding:8px 0;word-break:break-word">' + (/^https?:\/\//.test(u) ? '<a target="_blank" rel="noopener" style="color:inherit" href="' + esc(u) + '"><b>' + nome + '</b></a>' : nome) + '<span class="muted" style="display:block">' + sotto + '</span></div>';
  }
  function rSez(titolo, voci, vuoto) { return '<h3 class="mt">' + titolo + '</h3><div class="small" style="margin-top:6px;max-height:50vh;overflow:auto">' + (voci.join('') || '<span class="muted">' + vuoto + '</span>') + '</div>'; }
  function rMostra(r) {
    if (!r.rendimento) { $('#br-t').textContent = 'Da attivare: ripubblicate la funzione ds in Supabase (vedi GUIDA-SUPABASE.md).'; $('#br-agg').disabled = $('#br-mail').disabled = true; return; }
    rAcceso = r.acceso;
    $('#br-dom').textContent = r.dominio || '';
    $('#br-t').innerHTML = !r.previsto ? '<span class="muted">Controllo automatico non previsto per questo sito: i dati si leggono con "Aggiorna i dati".</span>' :
      (r.acceso ? '<b style="color:var(--good)">Acceso</b>' : '<b>Spento</b>') + ' · controllo ogni mattina verso le 7 (GitHub può tardare), email a ' + esc(r.email) + ' il lunedì (Google e Bing insieme) e quando spunta un errore nuovo';
    $('#br-auto').hidden = !r.previsto; $('#br-auto').textContent = r.acceso ? 'Spegni' : 'Accendi';
    rMsg(r.esito || r.messaggio, !!r.esito);
    var d = r.dati; if (!d) { $('#br-dati').innerHTML = '<p class="small muted mt">Nessun dato: premete "Aggiorna i dati".</p>'; return; }
    $('#br-dati').innerHTML = '<p class="small muted" style="margin:12px 0">Letti il ' + dt(r.quando) + '</p>' +
      '<div class="mini-kpi" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))">' + [['Clic in 7 giorni', d.adesso.clic, d.prima.clic], ['Visualizzazioni in 7 giorni', d.adesso.viste, d.prima.viste]].map(function (k) {
        return '<div><b>' + NF.format(k[1]) + '</b><span class="muted small" style="display:block">' + k[0] + ' (prima ' + NF.format(k[2]) + ')</span></div>'; }).join('') +
        '<div><b>' + NF.format(d.n_errori) + '</b><span class="muted small" style="display:block">Pagine con errori</span></div></div>' +
      rSez('Pagine da migliorare', d.occasioni.map(function (o) { return rVoce(o.url, 'Posizione ' + NF.format(o.pos) + ' · vista ' + NF.format(o.viste) + ' volte · ' + NF.format(o.clic) + ' clic in 28 giorni<br>' + esc(o.cosa) + (o.ricerche.length ? '<br>Ricerche: ' + esc(o.ricerche.join(', ')) : '')); }), 'Nessuna con abbastanza dati.') +
      rSez('Pagine in calo', d.cali.map(function (c) { return rVoce(c.url, esc(c.testo)); }), 'Nessun calo importante.') +
      rSez('Errori' + (d.n_errori > d.errori.length ? ' (primi ' + d.errori.length + ')' : ''), d.errori.map(function (e) { return rVoce(e.url, esc(e.problema) + (e.in_sitemap ? ' · <b>è nella sitemap</b>' : '')); }), 'Nessun errore.');
  }
  function rApi(a, corpo, b, attesa) {
    var testo = b && b.textContent; if (b) { b.disabled = true; if (attesa) b.textContent = attesa; }
    return api(a, corpo).then(function (r) { if (!r.ok) throw new Error(r.errore); if (b && attesa) b.textContent = testo; if (b) b.disabled = false; rMostra(r); })
      .catch(function (e) { if (b) { b.disabled = false; if (attesa) b.textContent = testo; } if (e.message !== 'accesso') rMsg(e.message, true); });
  }
  $('#br-agg').addEventListener('click', function () { rApi('bing_rend_aggiorna', {}, this, 'Leggo i dati…'); });
  $('#br-mail').addEventListener('click', function () { rApi('bing_rend_email', {}, this, 'Invio…'); });
  $('#br-auto').addEventListener('click', function () { rApi('bing_rend_auto', { acceso: !rAcceso }, this); });
  var fatto = false;
  function apri(t) { if (t !== 'bing') return; fatto = true; carica(); rApi('bing_rendimento'); }
  document.addEventListener('pd-tab', function (e) { apri(e.detail); });
  var att = $('.tabs button.on'); if (att) apri(att.dataset.tab);
})();
