/* DANOVA STAND — dashboard · scheda Bing: un pulsante che manda a Bing i prossimi 100 link
   della lista private_area/bing-lista.txt (se manca, della sitemap), saltando quelli già inviati.
   Il lavoro vero lo fa la funzione Supabase "ds" (azioni bing_stato, bing_invia, bing_segna, bing_azzera). */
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
  var box = $('#tab-bing');
  box.innerHTML =
    '<div class="card" style="max-width:860px">' +
      '<h3>Invio link a Bing · <span id="bg-dom"></span></h3>' +
      '<p class="muted small" style="margin:6px 0 14px">Mettete i link (uno per riga, anche di siti diversi: vengono usati solo quelli del sito scelto in alto) in <b>private_area/bing-lista.txt</b> e pubblicate il sito. ' +
      'Ogni clic manda a Bing i prossimi link non ancora inviati. Se nel file non ci sono link di quel sito, usa la sua sitemap. Con "Tutti i siti" lavora su Danova Stand.</p>' +
      '<div id="bg-kpi" class="mini-kpi" style="grid-template-columns:repeat(4,1fr);margin-bottom:14px"></div>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">' +
        '<label class="small">Quanti <input id="bg-n" type="number" min="1" max="500" value="100" style="width:80px;background:var(--page);border:1px solid var(--line-2);border-radius:8px;padding:7px;color:inherit"></label>' +
        '<button id="bg-invia" class="btn">Invia i prossimi 100 a Bing</button>' +
        '<button id="bg-agg" class="ghost">Aggiorna</button>' +
      '</div>' +
      '<p id="bg-msg" class="small" style="margin:12px 0 0" hidden></p>' +
      '<div id="bg-esito"></div>' +
      '<h3 class="mt">Prossimi in coda</h3><div id="bg-prossimi" class="small muted"></div>' +
      '<h3 class="mt">Invii fatti</h3><div id="bg-storico" class="small"></div>' +
      '<h3 class="mt">Invio automatico ogni mattina</h3>' +
      '<p class="muted small" style="margin:6px 0 12px">Ogni mattina alle 6:41 GitHub manda a Bing le 100 pagine successive della sitemap, anche quelle già inviate; finita la sitemap ricomincia dall\'inizio. Usa la stessa quota del pulsante qui sopra.</p>' +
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
    if (r.fonte) $('#bg-kpi').title = 'Fonte: ' + r.fonte;
    mostraAuto(r.auto);
  }
  function mostraAuto(a) {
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
  var fatto = false;
  function apri(t) { if (t !== 'bing') return; fatto = true; carica(); }
  document.addEventListener('pd-tab', function (e) { apri(e.detail); });
  var att = $('.tabs button.on'); if (att) apri(att.dataset.tab);
})();
