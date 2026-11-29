// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Wet Paint's theme, icons and paper filters, shared by every widget in the pack.
var WP = (function () {
  var root = document.documentElement;
  var WASH = { garden: ['#F4C2CF', '#C9E0BE', '#F6DB95', '#BFD9EE'], ocean: ['#BFD9EE', '#B9E3DD', '#D6D3F0', '#E7EFD0'], dusk: ['#F7C9B6', '#E3C3E6', '#F5DFA3', '#C5CDEB'] };
  var PIG = { garden: ['#C9546E', '#7FA06F', '#D9A93A', '#4F8FC0'], ocean: ['#4F8FC0', '#3E9A90', '#7A6BC0', '#8CA84A'], dusk: ['#D9774F', '#A867B5', '#D9A93A', '#6F7FC4'] };
  var SWATCH = {
    garden: [['Rose', '#C9546E'], ['Sage', '#7FA06F'], ['Ochre', '#D9A93A'], ['Cerulean', '#4F8FC0'], ['Umber', '#7A4B2E']],
    ocean: [['Cobalt', '#3C6FB0'], ['Teal', '#3E9A90'], ['Indigo', '#4B4FA0'], ['Glass', '#8FC9C0'], ['Slate', '#4F5B66']],
    dusk: [['Coral', '#D9774F'], ['Mauve', '#A867B5'], ['Gold', '#D9A93A'], ['Violet', '#6F7FC4'], ['Plum', '#6A3A5A']]
  };
  var current = 'garden';
  function theme(f) {
    var w = WASH[f.wash] ? f.wash : 'garden', op = (f.plateOpacity == null ? 96 : +f.plateOpacity) / 100;
    var set = function (k, v) { root.style.setProperty(k, v); };
    current = w;
    for (var i = 0; i < 4; i++) { set('--w' + i, WASH[w][i]); set('--p' + i, PIG[w][i]); }
    set('--pig', PIG[w][0]);
    set('--plate', 'rgba(251,247,238,' + Math.max(0.5, Math.min(1, op)) + ')');
    set('--fs', String((+f.textSize || 100) / 100));
  }
  Kit.onFields(theme);

  // the pack's paper filters: a rough edge for washes, a finer wobble for pencil lines
  var DEFS = '<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>' +
    '<filter id="wprough" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="4" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="12"/></filter>' +
    '<filter id="wpfine" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed="9" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="4"/></filter>' +
    '</defs></svg>';
  function addDefs() { document.body.insertAdjacentHTML('afterbegin', DEFS); }
  if (document.body) addDefs(); else document.addEventListener('DOMContentLoaded', addDefs);

  var ICONS = {
    follow: '<circle cx="20" cy="15" r="7"/><path d="M6 41c0-8 6-13 14-13s14 5 14 13"/><path d="M38 13v12M32 19h12"/>',
    sub: '<polygon points="24,5 29.5,17.5 43,19 33,28.5 36,42 24,35 12,42 15,28.5 5,19 18.5,17.5"/>',
    paid: '<circle cx="24" cy="24" r="18"/><path d="M24 12v24M30 18c-2-3-12-3-12 2s12 3 12 8-10 5-12 2"/>',
    cheer: '<polygon points="24,5 42,19 24,43 6,19"/><path d="M6 19h36M17 19l7-14 7 14M17 19l7 24M31 19l-7 24"/>',
    raid: '<path d="M12 5v39"/><path d="M12 8h27l-7 9 7 9H12"/>',
    redeem: '<rect x="7" y="21" width="34" height="22"/><rect x="4" y="14" width="40" height="7"/><path d="M24 14v29M24 14c-5-9-14-5-9 0M24 14c5-9 14-5 9 0"/>'
  };
  function icon(kind, size, sw) {
    return '<svg width="' + size + '" height="' + size + '" viewBox="0 0 48 48" fill="none" stroke="#2B2A33" stroke-width="' + (sw || 3.4) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[kind] || '') + '</svg>';
  }
  // which wash each kind of event is painted in (an index into the four washes)
  var KIND_WASH = { follow: 1, sub: 0, paid: 2, cheer: 3, raid: 1, redeem: 0 };
  // names are dark enough for the paper
  var NAMES = ['#9B2D20', '#2F5A8F', '#3E6B3A', '#7A4A8C', '#8A5A00'];
  function nameColour(n) {
    var h = 0, s = String(n || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return NAMES[h % NAMES.length];
  }
  // a lightly different tilt per message, the same every time for the same one
  function tilt(id) {
    var h = 0, s = String(id || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return [0.3, -0.3, 0.2, -0.2][h % 4];
  }
  // an event's detail: "7 months", "$25.00", "500 bits", "142 viewers"
  function detail(e) {
    var k = Kit.kind(e), a = Kit.amount(e);
    if (k === 'follow') return 'new';
    if (k === 'sub') return a || 'new';
    if (k === 'redeem') return e.headline || e.text || 'a reward';
    return a;
  }
  var WORD = { follow: 'follow', sub: 'sub', paid: 'donation', cheer: 'cheer', raid: 'raid', redeem: 'redeem' };
  return {
    wash: function () { return current; }, swatches: function () { return SWATCH[current]; },
    icon: icon, kindWash: function (k) { return KIND_WASH[k] == null ? 0 : KIND_WASH[k]; },
    nameColour: nameColour, tilt: tilt, detail: detail, word: function (k) { return WORD[k] || k; }
  };
})();

// Wet Paint chat: each message on its own slightly tilted paper plate, newest at the bottom.
var list = document.getElementById('list');
var ROLES = { host: ['Host', 3], mod: ['Mod', 1], vip: ['VIP', 2], sub: ['Sub', 0] };
function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}
function row(e, f) {
  var d = document.createElement('div');
  d.className = 'pp cm';
  d.style.transform = 'rotate(' + WP.tilt(e.native_id || e.id) + 'deg)';
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var html = '', r = ROLES[Kit.badge(e)];
  if (f.showPlatform !== false && e.platform) html += '<img class="pf" alt="" src="' + Kit.icon(e.platform) + '">';
  if (f.showBadges !== false && r) html += '<span class="hand rl" style="background:var(--w' + r[1] + ')">' + r[0] + '</span>';
  d.innerHTML = html + '<span class="nm" style="color:' + WP.nameColour(Kit.name(e)) + '">' + Kit.esc(Kit.name(e)) + '</span><span class="nm" style="margin-right:7px">:</span>' + Kit.message(e, '34px');
  return d;
}
function add(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = row(e, f);
  if (animate) d.classList.add('new');
  list.appendChild(d);
  var max = Math.max(1, +f.maxMessages || 7);
  while (list.children.length > max) list.removeChild(list.firstChild);
  var life = +f.lifetime || 0;
  if (life > 0) setTimeout(function () { d.classList.add('gone'); setTimeout(function () { d.remove(); }, 450); }, life * 1000);
}
function remove(e) {
  var k = e.kind || {};
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
}
lightair.on('load', function (api) {
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) (api.recents || []).forEach(function (e) { add(e, false); });
});
lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') remove(e);
  else add(e, true);
});
