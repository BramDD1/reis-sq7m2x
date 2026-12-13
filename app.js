/* Reisplanner – alles blijft lokaal op dit toestel.
 * Veiligheid: geplakte tekst wordt nooit als HTML gebruikt (alleen textContent),
 * links worden enkel toegelaten als http(s), en er is geen server of tracking. */
(function () {
  'use strict';

  var KEY_TRIP = 'rp.trip.v1';
  var KEY_USER = 'rp.user.v1';
  var KEY_SETTINGS = 'rp.settings.v1';
  var MAX_INPUT = 2000000; // 2 MB tekst is ruim genoeg

  // Bewust leeg: je verblijf staat nergens in de code, alleen op je toestel.
  var DEFAULT_SETTINGS = { hotelName: '', hotelAddress: '' };

  // ---------- Opslag ----------
  function load(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) { toast('Opslaan lukte niet (geheugen vol of privémodus?)'); return false; }
  }

  var settings = Object.assign({}, DEFAULT_SETTINGS, load(KEY_SETTINGS, {}));
  var trip = load(KEY_TRIP, null);
  var userData = load(KEY_USER, {}) || {};
  if (trip && !isValidStoredTrip(trip)) trip = null;

  // Vraag de browser om de opslag niet automatisch te wissen (best effort).
  if (navigator.storage && navigator.storage.persist) {
    navigator.storage.persist().catch(function () {});
  }

  // ---------- Hulpfuncties ----------
  function $(id) { return document.getElementById(id); }

  // Maak een element. Tekst gaat ALTIJD via textContent, nooit als HTML.
  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v === null || v === undefined || v === false) return;
        if (k === 'text') node.textContent = String(v);
        else if (k === 'class') node.className = v;
        else if (k === 'onclick') node.addEventListener('click', v);
        else if (k === 'onchange') node.addEventListener('change', v);
        else node.setAttribute(k, v === true ? '' : String(v));
      });
    }
    (children || []).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return node;
  }

  function str(v, max) {
    if (v === null || v === undefined) return '';
    if (typeof v === 'number' || typeof v === 'boolean') v = String(v);
    if (typeof v !== 'string') return '';
    // verwijder controletekens, behoud regeleinden
    v = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
    return v.slice(0, max || 1000);
  }
  function bool(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'string') return /^(ja|yes|true|waar|1)$/i.test(v.trim());
    return v === 1;
  }
  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(String(v || '').replace(',', '.'));
    return isFinite(n) ? n : null;
  }
  // Alleen echte web-links toelaten (geen javascript:, data:, …)
  function safeUrl(v) {
    var s = str(v, 2000);
    if (!s) return null;
    if (!/^https?:\/\//i.test(s)) {
      if (/^www\./i.test(s)) s = 'https://' + s; else return null;
    }
    try {
      var u = new URL(s);
      if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
      if (u.username || u.password) return null;
      return u.href;
    } catch (e) { return null; }
  }
  function normDate(v) {
    var s = str(v, 20);
    var m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
    if (!m) {
      m = s.match(/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/); // 28/12/2026
      if (m) m = [m[0], m[3], m[2], m[1]];
    }
    if (!m) return '';
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return '';
    return y + '-' + pad(mo) + '-' + pad(d);
  }
  function normTime(v) {
    var s = str(v, 10);
    var m = s.match(/^(\d{1,2})[:.hu](\d{2})/i) || s.match(/^(\d{1,2})$/);
    if (!m) return '';
    var h = +m[1], mi = m[2] ? +m[2] : 0;
    if (h > 24 || mi > 59) return '';
    return pad(h) + ':' + pad(mi);
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateObj(iso) { var p = iso.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function todayIso() { var d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function addDays(iso, n) { var d = dateObj(iso); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  var fmtLong = new Intl.DateTimeFormat('nl-BE', { weekday: 'long', day: 'numeric', month: 'long' });
  var fmtShortWd = new Intl.DateTimeFormat('nl-BE', { weekday: 'short' });
  var fmtDayMonth = new Intl.DateTimeFormat('nl-BE', { day: 'numeric', month: 'short' });
  var fmtFull = new Intl.DateTimeFormat('nl-BE', { day: 'numeric', month: 'long', year: 'numeric' });
  function cap(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { t.hidden = true; }, 2200);
  }

  function copyText(text) {
    function fallback() {
      var ta = el('textarea', { readonly: true, 'aria-hidden': 'true' });
      ta.value = text;
      ta.style.position = 'fixed'; ta.style.top = '-1000px'; ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select(); ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return ok;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
    }
    return Promise.resolve(fallback());
  }

  // ---------- Opdracht voor ChatGPT ----------
  function buildPrompt() {
    var hotel = settings.hotelName ? settings.hotelName + ', ' + settings.hotelAddress : '<vul hier de naam en het adres van je hotel in>';
    var hn = settings.hotelName || '<naam hotel>', ha = settings.hotelAddress || '<adres hotel>';
    return [
      'Je bent mijn reisassistent. Zet de reisplanning uit dit gesprek (of de planning die ik onderaan plak) om naar een gedetailleerd dagprogramma voor mijn reisplanner-app.',
      '',
      'ONS VERBLIJF: ' + hotel,
      '',
      'WAT IK VAN JE VRAAG',
      '1. Zoek op het web de actuele, exacte gegevens op voor ELKE activiteit: het volledige adres met postcode, de coördinaten, de openingsuren op die specifieke datum (let op feestdagen zoals 24, 25, 26 en 31 december en 1 januari), de prijs per persoon in de lokale munt, of er tickets of een reservatie nodig zijn, en de officiële boekingslink.',
      '2. Bepaal per activiteit hoe we er het best naartoe gaan vanaf de vorige plek. De eerste activiteit van elke dag vertrekt vanaf ons verblijf. Te voet als het minder dan ongeveer 20 minuten wandelen is, anders met het openbaar vervoer. Geef de exacte lijn (bv. "Piccadilly line" of "bus 38"), het station of de halte waar we opstappen en afstappen, de geschatte reistijd en de kostprijs per persoon.',
      '3. Geef na de laatste activiteit van elke dag de terugweg naar ons verblijf in "terug". Ook als we tussendoor naar het verblijf gaan.',
      '4. Controleer of het openbaar vervoer op die datum normaal rijdt (bv. aangepaste dienst op feestdagen of oudejaarsavond) en zet dat in "uitleg".',
      '5. Zet elke dag in chronologische volgorde, ook maaltijden en vrije tijd als die in de planning staan. Geef elke activiteit een start- en einduur.',
      '6. Verzin niets. Als je iets niet zeker weet of niet kan vinden: zet null en leg het kort uit in "opmerking".',
      '7. Tijden in 24-uursformaat "HH:MM", datums als "JJJJ-MM-DD". Alle tekst in het Nederlands.',
      '8. "vervoer" is altijd een van: "te voet", "metro", "bus", "trein", "tram", "boot", "taxi".',
      '9. Zet "al_geboekt" op true als in ons gesprek staat dat het al geboekt is, anders false.',
      '10. "status" is VAST (bevestigd/geboekt), PLAN (voorgesteld), OPTIE (flexibel of nog te controleren) of FOTO (korte fotostop).',
      '11. Zet in "links" handige extra links (officiële site, tickets, video), enkel echte https-links.',
      '',
      'ANTWOORD met ALLEEN één JSON-codeblok, zonder uitleg ervoor of erna, in exact deze structuur (vervang de voorbeeldwaarden tussen < > door echte gegevens):',
      '',
      '```json',
      JSON.stringify({
        reis: {
          titel: '<naam van de reis, bv. Londen>',
          startdatum: '<JJJJ-MM-DD>',
          einddatum: '<JJJJ-MM-DD>',
          verblijf: { naam: '<naam hotel>', adres: '<volledig adres met postcode>' },
          algemene_tips: ['<bv. uitleg over betalen met contactloze kaart in het openbaar vervoer>']
        },
        dagen: [
          {
            datum: '<JJJJ-MM-DD>',
            titel: '<korte titel van de dag>',
            activiteiten: [
              {
                start: '<HH:MM>',
                einde: '<HH:MM>',
                titel: '<naam activiteit>',
                status: '<VAST | PLAN | OPTIE | FOTO>',
                soort: '<bezienswaardigheid | museum | eten | shopping | show | wandeling | vrije tijd | vervoer>',
                beschrijving: '<wat we doen en zien, 1 à 3 zinnen>',
                locatie: { naam: '<naam van de plek>', adres: '<volledig adres met postcode>', lat: 0.0, lng: 0.0 },
                heen: {
                  van: { naam: '<vertrekplek>', adres: '<adres vertrekplek>' },
                  vervoer: '<te voet | metro | bus | trein | tram | boot | taxi>',
                  lijn: '<bv. Central line, of null>',
                  opstappen: '<station of halte, of null>',
                  afstappen: '<station of halte, of null>',
                  duur_min: 0,
                  kost: '<prijs per persoon, of null>',
                  uitleg: '<korte routebeschrijving>'
                },
                terug: null,
                tickets: {
                  nodig: true,
                  al_geboekt: false,
                  boekingslink: '<https://officiële boekingspagina, of null>',
                  uitleg: '<bv. tijdslot kiezen, online goedkoper, of null>'
                },
                prijs: { per_persoon: '<bv. £20 volwassene>', totaal: '<of null>', opmerking: '<kortingen, gratis, … of null>' },
                openingsuren: '<openingsuren op die dag>',
                website: '<https://officiële website, of null>',
                tips: '<handige tip, of null>',
                links: [{ label: '<bv. Officiële website>', url: '<https://...>' }],
                opmerking: null
              }
            ]
          }
        ]
      }, null, 2),
      '```',
      '',
      'Voorbeeld van "terug" (enkel nodig na de laatste activiteit van de dag of als we naar het verblijf gaan):',
      '"terug": { "naar": { "naam": "' + hn + '", "adres": "' + ha + '" }, "vervoer": "metro", "lijn": "...", "opstappen": "...", "afstappen": "...", "duur_min": 20, "kost": "...", "uitleg": "..." }',
      '',
      'Is de reis lang? Geef dan toch alles in één JSON-codeblok. Lukt dat niet, schrijf dan eerst dag 1 t/m 3 en vraag of je verder mag.'
    ].join('\n');
  }

  // ---------- Inlezen en controleren ----------
  function extractJson(text) {
    var t = text.replace(/^﻿/, '').trim();
    var fence = t.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
    if (fence) t = fence[1].trim();
    var a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a === -1 || b <= a) throw new Error('Ik vind geen planning in de geplakte tekst. Kopieer het volledige antwoord van ChatGPT (het codeblok).');
    t = t.slice(a, b + 1);
    try { return JSON.parse(t); }
    catch (e1) {
      // Soms worden aanhalingstekens "slim" gemaakt; probeer dat te herstellen.
      var fixed = t.replace(/[“”„‟″]/g, '"').replace(/,\s*([}\]])/g, '$1');
      try { return JSON.parse(fixed); }
      catch (e2) { throw new Error('De tekst is geen geldige planning (JSON). Is ze volledig gekopieerd?\nTip: vraag ChatGPT "Geef het resultaat opnieuw, enkel als één geldig JSON-codeblok".'); }
    }
  }

  function normPlace(p) {
    if (!p) return null;
    if (typeof p === 'string') { var s = str(p, 300); return s ? { naam: s, adres: '', lat: null, lng: null } : null; }
    if (typeof p !== 'object') return null;
    var lat = num(p.lat), lng = num(p.lng !== undefined ? p.lng : p.lon);
    if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) { lat = null; lng = null; }
    var out = { naam: str(p.naam || p.name, 200), adres: str(p.adres || p.address, 300), lat: lat, lng: lng };
    return (out.naam || out.adres || lat !== null) ? out : null;
  }

  function normLeg(l) {
    if (!l || typeof l !== 'object') return null;
    var out = {
      van: normPlace(l.van),
      naar: normPlace(l.naar),
      vervoer: str(l.vervoer || l.mode, 40).toLowerCase(),
      lijn: str(l.lijn, 120),
      opstappen: str(l.opstappen, 150),
      afstappen: str(l.afstappen, 150),
      duur: num(l.duur_min),
      kost: str(l.kost, 120),
      uitleg: str(l.uitleg, 1200)
    };
    if (!out.vervoer && !out.uitleg && !out.lijn) return null;
    return out;
  }

  var STATUS = { VAST: 'Vast', PLAN: 'Plan', OPTIE: 'Optie', FOTO: 'Fotostop' };
  function normStatus(v) {
    var s = str(v, 20).toUpperCase().split(/[\/ ,]+/)[0];
    return STATUS[s] ? s : '';
  }
  function statusChip(s) {
    if (s === 'VAST') return el('span', { class: 'chip ok', text: '✓ Vast' });
    if (s === 'OPTIE') return el('span', { class: 'chip warn', text: 'Optie' });
    if (s === 'FOTO') return el('span', { class: 'chip', text: '📸 Fotostop' });
    return null;
  }

  function normActivity(a, idx) {
    if (!a || typeof a !== 'object') return null;
    var titel = str(a.titel || a.naam || a.title, 200);
    if (!titel) return null;
    var t = a.tickets && typeof a.tickets === 'object' ? a.tickets : {};
    var p = a.prijs && typeof a.prijs === 'object' ? a.prijs : { per_persoon: a.prijs };
    return {
      start: normTime(a.start),
      einde: normTime(a.einde),
      titel: titel,
      soort: str(a.soort, 60),
      beschrijving: str(a.beschrijving, 2000),
      locatie: normPlace(a.locatie),
      heen: normLeg(a.heen),
      terug: normLeg(a.terug),
      tickets: {
        nodig: t.nodig === null || t.nodig === undefined ? null : bool(t.nodig),
        geboekt: bool(t.al_geboekt),
        link: safeUrl(t.boekingslink),
        uitleg: str(t.uitleg, 800)
      },
      prijs: { pp: str(p.per_persoon, 160), totaal: str(p.totaal, 160), opmerking: str(p.opmerking, 600) },
      openingsuren: str(a.openingsuren, 300),
      website: safeUrl(a.website),
      tips: str(a.tips, 1500),
      opmerking: str(a.opmerking, 1000),
      status: normStatus(a.status),
      links: (Array.isArray(a.links) ? a.links : []).slice(0, 10).map(function (l) {
        if (!l || typeof l !== 'object') return null;
        var u = safeUrl(l.url);
        return u ? { label: str(l.label, 80) || new URL(u).hostname, url: u } : null;
      }).filter(Boolean),
      _i: idx
    };
  }

  function normalizeTrip(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('De planning heeft niet de juiste vorm.');
    var r = raw.reis && typeof raw.reis === 'object' ? raw.reis : {};
    var rawDays = Array.isArray(raw.dagen) ? raw.dagen : null;
    if (!rawDays || !rawDays.length) throw new Error('Ik vind geen dagen in de planning. Vraag ChatGPT om de structuur met "dagen" te gebruiken.');
    if (rawDays.length > 60) throw new Error('Deze planning heeft meer dan 60 dagen. Dat lijkt niet te kloppen.');

    var days = {};
    rawDays.forEach(function (d) {
      if (!d || typeof d !== 'object') return;
      var datum = normDate(d.datum);
      if (!datum) return;
      var acts = (Array.isArray(d.activiteiten) ? d.activiteiten : []).slice(0, 80)
        .map(normActivity).filter(Boolean);
      acts.sort(function (x, y) {
        if (x.start && y.start) return x.start < y.start ? -1 : x.start > y.start ? 1 : x._i - y._i;
        if (x.start) return -1;
        if (y.start) return 1;
        return x._i - y._i;
      });
      if (days[datum]) {
        days[datum].activiteiten = days[datum].activiteiten.concat(acts);
      } else {
        days[datum] = { datum: datum, titel: str(d.titel, 200), activiteiten: acts };
      }
    });
    var dates = Object.keys(days).sort();
    if (!dates.length) throw new Error('Geen enkele dag had een geldige datum (JJJJ-MM-DD).');

    var start = normDate(r.startdatum) || dates[0];
    var eind = normDate(r.einddatum) || dates[dates.length - 1];
    if (start > dates[0]) start = dates[0];
    if (eind < dates[dates.length - 1]) eind = dates[dates.length - 1];
    // Vul ontbrekende dagen aan zodat elke dag van de reis zichtbaar is.
    var list = [];
    for (var cur = start, guard = 0; cur <= eind && guard < 62; cur = addDays(cur, 1), guard++) {
      list.push(days[cur] || { datum: cur, titel: '', activiteiten: [] });
    }

    var verblijf = normPlace(r.verblijf);
    return {
      titel: str(r.titel, 120) || 'Mijn reis',
      start: start,
      eind: eind,
      verblijf: verblijf,
      tips: (Array.isArray(r.algemene_tips) ? r.algemene_tips : []).map(function (x) { return str(x, 600); }).filter(Boolean).slice(0, 20),
      dagen: list,
      geimporteerd: new Date().toISOString()
    };
  }

  function isValidStoredTrip(t) {
    return t && typeof t === 'object' && Array.isArray(t.dagen) && typeof t.start === 'string';
  }

  function actKey(day, a) {
    return (day.datum + '|' + (a.start || '') + '|' + a.titel).toLowerCase();
  }
  function getUser(day, a) { return userData[actKey(day, a)] || {}; }
  function setUser(day, a, patch) {
    var k = actKey(day, a);
    userData[k] = Object.assign({}, userData[k] || {}, patch);
    save(KEY_USER, userData);
  }
  function isBooked(day, a) {
    var u = getUser(day, a);
    return typeof u.geboekt === 'boolean' ? u.geboekt : !!a.tickets.geboekt;
  }
  function bookingLink(day, a) {
    var u = getUser(day, a);
    return safeUrl(u.link) || a.tickets.link;
  }

  // ---------- Routes en kaartlinks ----------
  function hotelPlace() {
    return { naam: settings.hotelName, adres: settings.hotelAddress, lat: null, lng: null };
  }
  // Tekst die kaart-apps het best begrijpen: adres (met postcode) > coördinaten > naam.
  function placeQuery(p) {
    if (!p) return '';
    if (p.adres) {
      // Zet de naam ervoor als die nog niet in het adres staat (helpt bij herkenning).
      return p.naam && p.adres.toLowerCase().indexOf(p.naam.toLowerCase()) === -1 && p.naam.length < 60
        ? p.naam + ', ' + p.adres : p.adres;
    }
    if (p.lat !== null && p.lat !== undefined) return p.lat + ',' + p.lng;
    return p.naam ? p.naam + ', London' : '';
  }
  function placeLabel(p) { return p ? (p.naam || p.adres || 'locatie') : ''; }

  function normAddr(x) { return (x || '').toLowerCase().replace(/united kingdom|verenigd koninkrijk|uk\b/g, '').replace(/[^a-z0-9]/g, ''); }
  function distM(p, q) {
    if (!p || !q || p.lat == null || q.lat == null) return null;
    var R = 6371000, toR = Math.PI / 180;
    var dLat = (q.lat - p.lat) * toR, dLng = (q.lng - p.lng) * toR;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(p.lat * toR) * Math.cos(q.lat * toR) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  // Zelfde plek? Dan heeft een route geen zin.
  function samePlace(p, q) {
    if (!p || !q) return false;
    var d = distM(p, q);
    if (d !== null) return d < 40;
    if (p.adres && q.adres) return normAddr(p.adres) === normAddr(q.adres);
    return !!p.naam && normAddr(p.naam) === normAddr(q.naam);
  }

  function modeOf(vervoer) {
    var v = (vervoer || '').toLowerCase();
    if (/voet|wandel|lopen|walk/.test(v)) return 'walking';
    if (/taxi|uber|auto|car|bolt/.test(v)) return 'driving';
    if (/fiets|bike|cycl/.test(v)) return 'cycling';
    if (!v) return 'transit';
    return 'transit';
  }
  function modeIcon(vervoer) {
    var v = (vervoer || '').toLowerCase();
    if (/voet|wandel|lopen|walk/.test(v)) return '🚶';
    if (/metro|tube|underground|ondergrond|dlr|elizabeth|overground/.test(v)) return '🚇';
    if (/bus/.test(v)) return '🚌';
    if (/trein|train|rail/.test(v)) return '🚆';
    if (/tram/.test(v)) return '🚊';
    if (/boot|boat|ferry|clipper|veer/.test(v)) return '⛴️';
    if (/taxi|uber|auto|car/.test(v)) return '🚕';
    if (/fiets|bike/.test(v)) return '🚲';
    return '🧭';
  }

  // %20 i.p.v. + voor spaties: zo begrijpt elke kaart-app het adres zeker.
  function qs(q) { return q.toString().replace(/\+/g, '%20'); }
  // Brits postcode-patroon (bv. WC2H 9HD); de TfL-planner werkt het best met postcodes.
  function postcodeOf(p) {
    var m = p && p.adres && p.adres.toUpperCase().match(/\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/);
    return m ? m[1] + ' ' + m[2] : null;
  }
  function appleUrl(from, to, mode) {
    var q = new URLSearchParams();
    if (from) q.set('source', placeQuery(from));
    q.set('destination', placeQuery(to));
    q.set('mode', mode);
    return 'https://maps.apple.com/directions?' + qs(q);
  }
  function googleUrl(from, to, mode) {
    var q = new URLSearchParams();
    q.set('api', '1');
    if (from) q.set('origin', placeQuery(from));
    q.set('destination', placeQuery(to));
    q.set('travelmode', mode === 'cycling' ? 'bicycling' : mode);
    return 'https://www.google.com/maps/dir/?' + qs(q);
  }
  function tflUrl(from, to) {
    var q = new URLSearchParams();
    if (from) q.set('from', postcodeOf(from) || placeQuery(from));
    q.set('to', postcodeOf(to) || placeQuery(to));
    return 'https://tfl.gov.uk/plan-a-journey/?' + qs(q);
  }
  function applePlaceUrl(p) {
    var q = new URLSearchParams();
    if (p.adres) q.set('address', placeQuery(p));
    else if (p.lat !== null && p.lat !== undefined) q.set('coordinate', p.lat + ',' + p.lng);
    else q.set('address', placeQuery(p));
    if (p.naam) q.set('name', p.naam);
    return 'https://maps.apple.com/place?' + qs(q);
  }
  function googlePlaceUrl(p) {
    var q = new URLSearchParams();
    q.set('api', '1');
    q.set('query', placeQuery(p));
    return 'https://www.google.com/maps/search/?' + qs(q);
  }

  function extLink(href, label, cls) {
    return el('a', { href: href, target: '_blank', rel: 'noopener noreferrer', referrerpolicy: 'no-referrer', class: cls || null, text: label });
  }

  // ---------- Weergave ----------
  var state = { view: null, dayIdx: 0, actIdx: null };

  function show(view) {
    ['viewSetup', 'viewTrip', 'viewDetail', 'viewSettings', 'viewSearch'].forEach(function (v) { $(v).hidden = v !== view; });
    state.view = view;
    $('backBtn').hidden = !(view === 'viewDetail' || view === 'viewSettings' || view === 'viewSearch' || (view === 'viewSetup' && trip));
    $('menuBtn').hidden = view === 'viewSettings';
    $('searchBtn').hidden = !trip || view === 'viewSearch' || view === 'viewSetup';
    if (view === 'viewSetup') $('appTitle').textContent = trip ? 'Planning plakken' : 'Reisplanner';
    else if (view === 'viewSettings') $('appTitle').textContent = 'Instellingen';
    else if (view === 'viewSearch') $('appTitle').textContent = 'Zoeken';
    else $('appTitle').textContent = trip ? trip.titel : 'Reisplanner';
    window.scrollTo(0, 0);
  }

  function renderSetup() {
    $('promptText').textContent = buildPrompt();
    $('promptHotel').textContent = settings.hotelName || 'nog niet ingesteld';
    $('importError').hidden = true;
    $('cancelSetupBtn').hidden = !trip;
    show('viewSetup');
  }

  function renderTrip() {
    if (!trip) { renderSetup(); return; }
    var range = trip.start === trip.eind ? cap(fmtFull.format(dateObj(trip.start)))
      : fmtDayMonth.format(dateObj(trip.start)) + ' – ' + fmtFull.format(dateObj(trip.eind));
    $('tripDates').textContent = range + ' · ' + trip.dagen.length + (trip.dagen.length === 1 ? ' dag' : ' dagen');
    var stay = settings.hotelName || (trip.verblijf && trip.verblijf.naam) || '';
    $('tripStay').textContent = stay ? '🏨 ' + stay : '';

    var tabs = $('dayTabs');
    tabs.textContent = '';
    tabs.setAttribute('role', 'tablist');
    var today = todayIso();
    trip.dagen.forEach(function (d, i) {
      var dt = dateObj(d.datum);
      var b = el('button', {
        type: 'button', class: 'day-tab' + (d.datum === today ? ' today' : ''), role: 'tab',
        'aria-selected': i === state.dayIdx ? 'true' : 'false',
        onclick: function () { state.dayIdx = i; renderTrip(); }
      }, [
        el('span', { class: 'dt-wd', text: d.datum === today ? 'vandaag' : fmtShortWd.format(dt).replace('.', '') }),
        el('span', { class: 'dt-d', text: fmtDayMonth.format(dt).replace('.', '') })
      ]);
      tabs.appendChild(b);
    });

    var day = trip.dagen[state.dayIdx];
    var box = $('dayContent');
    box.textContent = '';
    var h = el('h2', { class: 'day-title', text: cap(fmtLong.format(dateObj(day.datum))) });
    if (day.datum === today) h.appendChild(el('span', { class: 'badge-today', text: 'Vandaag' }));
    box.appendChild(h);
    box.appendChild(el('p', { class: 'day-sub', text: 'Dag ' + (state.dayIdx + 1) + (day.titel ? ' · ' + day.titel : '') }));

    if (!day.activiteiten.length) {
      box.appendChild(el('p', { class: 'empty', text: 'Nog niets gepland op deze dag.' }));
    } else {
      var ul = el('ul', { class: 'timeline' });
      day.activiteiten.forEach(function (a, ai) {
        if (a.heen && a.heen.vervoer) {
          var gap = modeIcon(a.heen.vervoer) + ' ' + cap(a.heen.vervoer) + (a.heen.lijn ? ' · ' + a.heen.lijn : '') + (a.heen.duur ? ' · ±' + a.heen.duur + ' min' : '');
          ul.appendChild(el('li', { class: 'travel-gap', text: gap }));
        }
        var chips = [];
        var sc = statusChip(a.status);
        if (sc && !(a.status === 'VAST' && isBooked(day, a))) chips.push(sc);
        if (a.tickets.nodig || isBooked(day, a)) {
          chips.push(isBooked(day, a) ? el('span', { class: 'chip ok', text: '✓ Geboekt' }) : el('span', { class: 'chip warn', text: '🎟 Ticket nodig' }));
        } else if (a.tickets.nodig === false) {
          chips.push(el('span', { class: 'chip', text: 'Geen ticket nodig' }));
        }
        if (a.prijs.pp) chips.push(el('span', { class: 'chip', text: '💷 ' + a.prijs.pp }));
        var li = el('li', null, [
          el('button', { type: 'button', class: 'act', onclick: function () { openDetail(ai); } }, [
            el('span', { class: 'act-time' }, [a.start || '—', a.einde ? el('small', { text: 'tot ' + a.einde }) : null]),
            el('span', { class: 'act-body' }, [
              el('span', { class: 'act-title', text: a.titel }),
              a.locatie ? el('span', { class: 'act-place', text: '📍 ' + placeLabel(a.locatie) }) : null,
              chips.length ? el('span', { class: 'chips' }, chips) : null
            ]),
            el('span', { class: 'act-arrow', 'aria-hidden': 'true', text: '›' })
          ])
        ]);
        ul.appendChild(li);
      });
      var last = day.activiteiten[day.activiteiten.length - 1];
      if (last && last.terug && last.terug.vervoer) {
        ul.appendChild(el('li', { class: 'travel-gap', text: modeIcon(last.terug.vervoer) + ' Terug naar het hotel · ' + cap(last.terug.vervoer) + (last.terug.duur ? ' · ±' + last.terug.duur + ' min' : '') }));
      }
      box.appendChild(ul);
    }

    if (state.dayIdx === 0 && trip.tips.length) {
      var tc = el('div', { class: 'card' }, [el('h2', { text: '💡 Algemene tips' })]);
      var tl = el('ul', null, trip.tips.map(function (t) { return el('li', { text: t }); }));
      tc.appendChild(tl);
      box.appendChild(tc);
    }
    show('viewTrip');
    var sel = tabs.children[state.dayIdx];
    if (sel) tabs.scrollLeft = Math.max(0, sel.offsetLeft - (tabs.clientWidth - sel.offsetWidth) / 2);
  }

  function kv(rows) {
    var dl = el('dl', { class: 'kv' });
    rows.forEach(function (r) {
      if (!r || !r[1]) return;
      dl.appendChild(el('div', null, [el('dt', { text: r[0] }), el('dd', null, [r[1]])]));
    });
    return dl.children.length ? dl : null;
  }

  function routeBox(title, leg, from, to, isReturn) {
    var mode;
    if (leg && leg.vervoer) mode = modeOf(leg.vervoer);
    else {
      // Geen vervoersinfo: korte stukken (< 1,5 km) te voet, anders openbaar vervoer.
      var d = distM(from, to);
      mode = d !== null && d > 1500 ? 'transit' : 'walking';
    }
    var label = leg && leg.vervoer ? modeIcon(leg.vervoer) + ' ' + cap(leg.vervoer) : (mode === 'walking' ? '🚶 Te voet' : '🚇 Openbaar vervoer');
    var box = el('div', { class: 'route-box' });
    box.appendChild(el('p', { class: 'route-mode', text: label + (leg && leg.duur ? ' · ±' + leg.duur + ' min' : '') }));
    box.appendChild(el('p', { class: 'small muted', text: 'Van ' + placeLabel(from) + ' naar ' + placeLabel(to) }));
    if (leg) {
      var rows = kv([
        ['Lijn', leg.lijn], ['Opstappen', leg.opstappen], ['Afstappen', leg.afstappen], ['Kost', leg.kost]
      ]);
      if (rows) box.appendChild(rows);
      if (leg.uitleg) box.appendChild(el('p', { class: 'text-block small', text: leg.uitleg }));
    }
    var links = el('div', { class: 'route-links' });
    var appleLabel = mode === 'walking' ? ' Apple Kaarten (te voet)' : mode === 'driving' ? ' Apple Kaarten (auto)' : ' Apple Kaarten (OV)';
    links.appendChild(extLink(appleUrl(from, to, mode), '🗺' + appleLabel, 'main'));
    links.appendChild(extLink(googleUrl(from, to, mode), 'Google Maps'));
    if (mode === 'transit') links.appendChild(extLink(tflUrl(from, to), '🚇 TfL routeplanner'));
    if (!isReturn) links.appendChild(extLink(appleUrl(null, to, mode), '📍 Vanaf waar ik nu ben'));
    box.appendChild(links);
    return el('div', { class: 'card detail-section' }, [el('h3', { text: title }), box]);
  }

  function openDetail(ai) {
    state.actIdx = ai;
    try { history.pushState({ v: 'detail' }, ''); } catch (e) {}
    renderDetail();
  }

  function renderDetail() {
    var day = trip.dagen[state.dayIdx];
    var acts = day.activiteiten;
    var a = acts[state.actIdx];
    if (!a) { renderTrip(); return; }
    var c = $('detailContent');
    c.textContent = '';
    var tijd = (a.start || '') + (a.einde ? ' – ' + a.einde : '');
    c.appendChild(el('div', { class: 'detail-head' }, [
      el('p', { class: 'detail-time', text: cap(fmtLong.format(dateObj(day.datum))) + (tijd ? ' · ' + tijd : '') }),
      el('h2', { class: 'detail-title', text: a.titel }),
      (a.soort || a.status) ? el('p', { class: 'chips' }, [statusChip(a.status), a.soort ? el('span', { class: 'chip', text: cap(a.soort) }) : null]) : null,
      a.beschrijving ? el('p', { class: 'text-block', text: a.beschrijving }) : null
    ]));

    // Locatie
    if (a.locatie) {
      var locCard = el('div', { class: 'card detail-section' }, [el('h3', { text: '📍 Waar' })]);
      locCard.appendChild(el('p', { class: 'text-block', text: [a.locatie.naam, a.locatie.adres].filter(Boolean).join('\n') }));
      locCard.appendChild(el('div', { class: 'route-links' }, [
        extLink(applePlaceUrl(a.locatie), '🗺 Toon in Apple Kaarten', 'main'),
        extLink(googlePlaceUrl(a.locatie), 'Google Maps')
      ]));
      c.appendChild(locCard);
    }

    // Heen
    var hotel = trip.verblijf && (trip.verblijf.adres || trip.verblijf.naam) ? trip.verblijf : hotelPlace();
    if (settings.hotelAddress) hotel = hotelPlace(); // instelling op dit toestel heeft voorrang
    // Waar waren we vóór deze activiteit? Na een "terug" zijn we in het hotel (of de opgegeven plek).
    var prevPlace = null;
    for (var i = state.actIdx - 1; i >= 0; i--) {
      if (acts[i].terug) { prevPlace = acts[i].terug.naar || hotel; break; }
      if (acts[i].locatie) { prevPlace = acts[i].locatie; break; }
    }
    if (a.locatie) {
      var from = (a.heen && a.heen.van) || prevPlace || hotel;
      if (!samePlace(from, a.locatie)) c.appendChild(routeBox('Heen', a.heen, from, a.locatie, false));
      var isLast = state.actIdx === acts.length - 1;
      if (a.terug || isLast) {
        var to = (a.terug && a.terug.naar) || hotel;
        if (!samePlace(a.locatie, to)) c.appendChild(routeBox(samePlace(to, hotel) ? 'Terug naar het hotel' : 'Terug', a.terug, a.locatie, to, true));
      }
    } else if (a.heen) {
      c.appendChild(el('div', { class: 'card detail-section' }, [el('h3', { text: 'Vervoer' }), el('p', { class: 'text-block', text: [a.heen.vervoer, a.heen.lijn, a.heen.uitleg].filter(Boolean).join(' · ') })]));
    }

    // Tickets & prijs
    var tCard = el('div', { class: 'card detail-section' }, [el('h3', { text: a.tickets.nodig === null && !a.prijs.pp ? '🎟 Boeking' : '🎟 Tickets en prijs' })]);
    var hasTicketInfo = a.tickets.nodig !== null || a.prijs.totaal || a.tickets.uitleg || a.tickets.link || isBooked(day, a) || getUser(day, a).link;
    var tRows = kv([
      ['Ticket nodig', a.tickets.nodig === null ? null : a.tickets.nodig ? 'Ja' : 'Nee'],
      ['Prijs p.p.', a.prijs.pp],
      ['Totaal', a.prijs.totaal],
      ['Info', a.prijs.opmerking],
      ['Ticket-info', a.tickets.uitleg]
    ]);
    if (tRows) tCard.appendChild(tRows);
    var booked = isBooked(day, a);
    var cb = el('input', { type: 'checkbox', id: 'bookedCb' });
    cb.checked = booked;
    var lbl = el('label', { class: 'check' + (booked ? ' is-on' : ''), for: 'bookedCb' }, [cb, el('span', { text: booked ? 'Geboekt / gereserveerd ✓' : 'Nog niet geboekt / gereserveerd' })]);
    cb.addEventListener('change', function () {
      setUser(day, a, { geboekt: cb.checked });
      lbl.className = 'check' + (cb.checked ? ' is-on' : '');
      lbl.lastChild.textContent = cb.checked ? 'Geboekt / gereserveerd ✓' : 'Nog niet geboekt / gereserveerd';
      toast(cb.checked ? 'Aangeduid als geboekt' : 'Aangeduid als niet geboekt');
    });
    var bookBox = hasTicketInfo ? tCard : el('details', { class: 'book-more' }, [el('summary', { text: 'Boeking of reservatie toevoegen' })]);
    if (!hasTicketInfo) tCard.appendChild(bookBox);
    bookBox.appendChild(lbl);

    var link = bookingLink(day, a);
    var linkRow = el('div', { class: 'link-row' });
    if (link) linkRow.appendChild(extLink(link, '🔗 Open boekingslink', 'btn'));
    bookBox.appendChild(linkRow);
    var inp = el('input', { type: 'url', inputmode: 'url', placeholder: 'https://… (boekingslink of bevestiging)', maxlength: '2000', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    inp.value = getUser(day, a).link || '';
    var saveLink = el('button', { type: 'button', class: 'btn', text: 'Bewaar link', onclick: function () {
      var v = inp.value.trim();
      if (v && !safeUrl(v)) { toast('Dit is geen geldige link (moet beginnen met https://)'); return; }
      setUser(day, a, { link: v ? safeUrl(v) : '' });
      toast(v ? 'Link bewaard' : 'Link verwijderd');
      renderDetail();
    } });
    bookBox.appendChild(el('label', null, ['Eigen boekingslink toevoegen', inp]));
    bookBox.appendChild(saveLink);
    c.appendChild(tCard);

    // Praktisch
    var prak = kv([
      ['Openingsuren', a.openingsuren],
      ['Website', a.website ? extLink(a.website, new URL(a.website).hostname) : null],
      ['Tip', a.tips],
      ['Let op', a.opmerking]
    ]);
    if (prak) c.appendChild(el('div', { class: 'card detail-section' }, [el('h3', { text: 'ℹ️ Praktisch' }), prak]));
    if (a.links.length) {
      c.appendChild(el('div', { class: 'card detail-section' }, [
        el('h3', { text: '🔗 Links' }),
        el('div', { class: 'route-links' }, a.links.map(function (l) { return extLink(l.url, l.label); }))
      ]));
    }

    // Vorige / volgende
    var nav = el('div', { class: 'row' });
    if (state.actIdx > 0) nav.appendChild(el('button', { type: 'button', class: 'btn', text: '‹ Vorige', onclick: function () { state.actIdx--; renderDetail(); } }));
    if (state.actIdx < acts.length - 1) nav.appendChild(el('button', { type: 'button', class: 'btn', text: 'Volgende ›', onclick: function () { state.actIdx++; renderDetail(); } }));
    c.appendChild(nav);
    show('viewDetail');
  }

  function renderSettings() {
    $('hotelName').value = settings.hotelName;
    $('hotelAddress').value = settings.hotelAddress;
    $('hotelSaved').hidden = true;
    try { history.pushState({ v: 'settings' }, ''); } catch (e) {}
    show('viewSettings');
  }

  function pickInitialDay() {
    var t = todayIso();
    var idx = trip.dagen.findIndex(function (d) { return d.datum === t; });
    state.dayIdx = idx >= 0 ? idx : 0;
  }

  // ---------- Acties ----------
  // Compacte planningscode: "REIS1:" + base64 van deflate-raw gecomprimeerde JSON.
  function decodeCompact(text) {
    var b64 = text.trim().slice(6).replace(/[^A-Za-z0-9+/=_-]/g, '').replace(/-/g, '+').replace(/_/g, '/');
    var bin;
    try { bin = atob(b64); } catch (e) { return Promise.reject(new Error('De planningscode is niet volledig gekopieerd.')); }
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('Deze browser is te oud voor een planningscode. Werk je iPhone bij.'));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).text().catch(function () { throw new Error('De planningscode is niet volledig gekopieerd. Kopieer ze opnieuw in één keer.'); });
  }

  function doImport() {
    var text = $('importText').value;
    var err = $('importError');
    err.hidden = true;
    if (/^\s*REIS1:/.test(text)) {
      if (text.length > MAX_INPUT) { err.textContent = 'De geplakte tekst is te groot.'; err.hidden = false; return; }
      decodeCompact(text).then(function (json) { importText(json); }, function (e) { err.textContent = e.message; err.hidden = false; });
      return;
    }
    importText(text);
  }

  function importText(text) {
    var err = $('importError');
    try {
      if (!text.trim()) throw new Error('Het vak is nog leeg. Plak eerst het antwoord van ChatGPT of je planningscode.');
      if (text.length > MAX_INPUT) throw new Error('De geplakte tekst is te groot.');
      var data = extractJson(text);
      var t = normalizeTrip(data);
      var count = t.dagen.reduce(function (n, d) { return n + d.activiteiten.length; }, 0);
      if (!count) throw new Error('De planning bevat nog geen activiteiten.');
      trip = t;
      if (!save(KEY_TRIP, trip)) return;
      // Geen eigen hotel ingesteld? Neem het verblijf uit de planning over.
      if (!settings.hotelAddress && t.verblijf && t.verblijf.adres) {
        settings.hotelName = t.verblijf.naam || 'Verblijf';
        settings.hotelAddress = t.verblijf.adres;
        save(KEY_SETTINGS, settings);
      }
      $('importText').value = '';
      pickInitialDay();
      renderTrip();
      toast('Reis geladen: ' + count + ' activiteiten');
    } catch (e) {
      err.textContent = e.message || 'Er ging iets mis bij het inlezen.';
      err.hidden = false;
    }
  }

  function goBack() {
    if (state.view === 'viewDetail' && state.fromSearch) { state.fromSearch = false; renderSearch(); return; }
    if (state.view === 'viewDetail' || state.view === 'viewSettings' || state.view === 'viewSetup' || state.view === 'viewSearch') {
      state.fromSearch = false;
      if (trip) renderTrip(); else renderSetup();
    }
  }

  // ---------- Zoeken ----------
  function fold(x) { return (x || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’'‘`]/g, ''); }
  function actText(day, a) {
    var parts = [a.titel, a.soort, a.beschrijving, a.tips, a.opmerking, a.openingsuren, a.prijs.pp, a.prijs.totaal, a.prijs.opmerking, a.tickets.uitleg,
      a.status ? STATUS[a.status] : '', isBooked(day, a) ? 'geboekt gereserveerd' : '', a.tickets.nodig ? 'ticket tickets' : ''];
    if (a.locatie) parts.push(a.locatie.naam, a.locatie.adres);
    [a.heen, a.terug].forEach(function (l) { if (l) parts.push(l.vervoer, l.lijn, l.opstappen, l.afstappen, l.uitleg); });
    parts.push(fmtLong.format(dateObj(day.datum)));
    return fold(parts.filter(Boolean).join(' \n '));
  }
  // Toon tekst met de zoekwoorden gemarkeerd (veilig: enkel tekstknopen en <mark>).
  function highlight(text, words) {
    var span = el('span');
    var f = fold(text), pos = 0, ranges = [];
    if (f.length !== text.length) { span.textContent = text; return span; } // markeren enkel als posities kloppen
    words.forEach(function (w) { var i = -1; while ((i = f.indexOf(w, i + 1)) !== -1) ranges.push([i, i + w.length]); });
    ranges.sort(function (x, y) { return x[0] - y[0]; });
    ranges.forEach(function (r) {
      if (r[0] < pos) return;
      span.appendChild(document.createTextNode(text.slice(pos, r[0])));
      span.appendChild(el('mark', { text: text.slice(r[0], r[1]) }));
      pos = r[1];
    });
    span.appendChild(document.createTextNode(text.slice(pos)));
    return span;
  }
  function renderSearch() {
    show('viewSearch');
    runSearch();
    setTimeout(function () { $('searchInput').focus(); }, 50);
  }
  function runSearch() {
    var q = fold($('searchInput').value).trim();
    var list = $('searchResults');
    list.textContent = '';
    if (!q) { $('searchCount').textContent = 'Typ een woord, bv. "metro", "geboekt", "Harrods" of "foto".'; return; }
    var words = q.split(/\s+/).filter(Boolean);
    var hits = [];
    trip.dagen.forEach(function (day, di) {
      day.activiteiten.forEach(function (a, ai) {
        var t = actText(day, a);
        if (words.every(function (w) { return t.indexOf(w) !== -1; })) hits.push([day, di, a, ai]);
      });
    });
    $('searchCount').textContent = hits.length ? hits.length + (hits.length === 1 ? ' resultaat' : ' resultaten') : 'Niets gevonden.';
    hits.slice(0, 200).forEach(function (h) {
      var day = h[0], di = h[1], a = h[2], ai = h[3];
      list.appendChild(el('li', null, [
        el('button', { type: 'button', class: 'act', onclick: function () {
          state.dayIdx = di; state.fromSearch = true; openDetail(ai);
        } }, [
          el('span', { class: 'act-time' }, [a.start || '—', a.einde ? el('small', { text: 'tot ' + a.einde }) : null]),
          el('span', { class: 'act-body' }, [
            el('span', { class: 'act-date', text: cap(fmtLong.format(dateObj(day.datum))) }),
            el('span', { class: 'act-title' }, [highlight(a.titel, words)]),
            a.locatie ? el('span', { class: 'act-place' }, ['📍 ', highlight(placeLabel(a.locatie), words)]) : null
          ]),
          el('span', { class: 'act-arrow', 'aria-hidden': 'true', text: '›' })
        ])
      ]));
    });
  }

  // ---------- Thema ----------
  var KEY_THEME = 'rp.theme.v1';
  function applyTheme(t) {
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
    else document.documentElement.removeAttribute('data-theme');
    var dark = t === 'dark' || (t !== 'light' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.setAttribute('content', dark ? '#1b212a' : '#1f4e8c');
    Array.prototype.forEach.call(document.querySelectorAll('[data-theme-choice]'), function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-theme-choice') === (t || 'auto') ? 'true' : 'false');
    });
  }
  var currentTheme = 'auto';
  try { currentTheme = localStorage.getItem(KEY_THEME) || 'auto'; } catch (e) {}
  applyTheme(currentTheme);
  Array.prototype.forEach.call(document.querySelectorAll('[data-theme-choice]'), function (b) {
    b.addEventListener('click', function () {
      currentTheme = b.getAttribute('data-theme-choice');
      try { if (currentTheme === 'auto') localStorage.removeItem(KEY_THEME); else localStorage.setItem(KEY_THEME, currentTheme); } catch (e) {}
      applyTheme(currentTheme);
    });
  });
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', function () { applyTheme(currentTheme); });
  }

  $('copyPromptBtn').addEventListener('click', function () {
    copyText(buildPrompt()).then(function (ok) { toast(ok ? 'Opdracht gekopieerd ✓ Plak ze in ChatGPT' : 'Kopiëren lukte niet. Open "Bekijk de opdracht" en kopieer zelf.'); });
  });
  $('copyPrompt2Btn').addEventListener('click', function () {
    copyText(buildPrompt()).then(function (ok) { toast(ok ? 'Opdracht gekopieerd ✓' : 'Kopiëren lukte niet'); });
  });
  $('pasteBtn').addEventListener('click', function () {
    if (!navigator.clipboard || !navigator.clipboard.readText) { toast('Houd je vinger in het vak en kies "Plak"'); $('importText').focus(); return; }
    navigator.clipboard.readText().then(function (t) {
      $('importText').value = t || '';
      if (t) toast('Geplakt ✓');
    }, function () { toast('Houd je vinger in het vak en kies "Plak"'); $('importText').focus(); });
  });
  $('importBtn').addEventListener('click', doImport);
  $('fileInput').addEventListener('change', function (e) {
    var f = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > MAX_INPUT) { toast('Dit bestand is te groot'); return; }
    var r = new FileReader();
    r.onload = function () { $('importText').value = String(r.result || ''); doImport(); };
    r.onerror = function () { toast('Het bestand kon niet gelezen worden'); };
    r.readAsText(f);
  });
  $('editHotelBtn').addEventListener('click', renderSettings);
  $('menuBtn').addEventListener('click', renderSettings);
  $('searchBtn').addEventListener('click', function () {
    try { history.pushState({ v: 'search' }, ''); } catch (e) {}
    renderSearch();
  });
  $('searchInput').addEventListener('input', runSearch);
  $('backBtn').addEventListener('click', function () {
    if (history.state && history.state.v) { history.back(); } else { goBack(); }
  });
  window.addEventListener('popstate', function () {
    if (state.view === 'viewDetail' || state.view === 'viewSettings' || state.view === 'viewSearch') goBack();
  });
  $('cancelSetupBtn').addEventListener('click', renderTrip);
  $('saveHotelBtn').addEventListener('click', function () {
    var n = str($('hotelName').value, 120), ad = str($('hotelAddress').value, 200);
    if (!n || !ad) { toast('Vul naam en adres in'); return; }
    settings.hotelName = n; settings.hotelAddress = ad;
    save(KEY_SETTINGS, settings);
    $('hotelSaved').hidden = false;
    $('promptText').textContent = buildPrompt();
    $('promptHotel').textContent = settings.hotelName;
    $('tripStay').textContent = '🏨 ' + settings.hotelName;
  });
  $('newTripBtn').addEventListener('click', renderSetup);
  $('wipeBtn').addEventListener('click', function () {
    if (!window.confirm('Weet je zeker dat je je reis en alle instellingen van dit toestel wil wissen?')) return;
    try {
      localStorage.removeItem(KEY_TRIP); localStorage.removeItem(KEY_USER); localStorage.removeItem(KEY_SETTINGS); localStorage.removeItem(KEY_THEME);
    } catch (e) {}
    trip = null; userData = {}; settings = Object.assign({}, DEFAULT_SETTINGS);
    currentTheme = 'auto'; applyTheme('auto');
    renderSetup();
    toast('Alles gewist');
  });

  // ---------- Start ----------
  $('promptText').textContent = buildPrompt();
  if (trip) { pickInitialDay(); renderTrip(); } else { renderSetup(); }

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
