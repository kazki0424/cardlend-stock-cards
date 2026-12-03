// CARDLEND の言語切り替え(日本語・English・中文・한국어)
// 画面の文は日本語で書いてあり、ここで表示の直前に訳へ置きかえる。訳は web/i18n/<言語>.js にある。
// 訳が見つからない文は、日本語のまま表示する(画面は止めない)。
(function () {
  "use strict";
  var LANGS = { ja: "日本語", en: "English", zh: "中文", ko: "한국어" };
  var HTML_LANG = { ja: "ja", en: "en", zh: "zh-Hans", ko: "ko" };
  var KEY = "cardlend_lang";
  function pick() {
    try { var q = new URLSearchParams(location.search).get("lang"); if (q && LANGS[q]) { try { localStorage.setItem(KEY, q); } catch (e) {} return q; } } catch (e) {}
    try { var s = localStorage.getItem(KEY); if (s && LANGS[s]) return s; } catch (e) {}
    var n = String((navigator.languages && navigator.languages[0]) || navigator.language || "ja").toLowerCase();
    return n.indexOf("ja") === 0 ? "ja" : n.indexOf("zh") === 0 ? "zh" : n.indexOf("ko") === 0 ? "ko" : "en";
  }
  var lang = pick();
  var JP = /[぀-ヿ㐀-鿿]/;
  var missing = new Set();
  var api = window.I18N = {
    lang: lang, langs: LANGS, missing: missing,
    t: function (s) { return s; },
    keep: function () {},
    set: function (l) { if (!LANGS[l] || l === lang) return; try { localStorage.setItem(KEY, l); } catch (e) {} var u = new URL(location.href); u.searchParams.delete("lang"); location.replace(u.pathname + u.search + u.hash); if (u.href === location.href) location.reload(); },
  };
  document.documentElement.lang = HTML_LANG[lang];

  // 言語を選ぶ部品。<span data-langsel></span> を置いた場所に入る
  function mountPicker(root) {
    var slots = (root || document).querySelectorAll ? (root || document).querySelectorAll("[data-langsel]:not([data-ready])") : [];
    for (var i = 0; i < slots.length; i++) {
      var slot = slots[i]; slot.setAttribute("data-ready", "1"); slot.setAttribute("translate", "no");
      var sel = document.createElement("select"); sel.className = "langsel"; sel.setAttribute("aria-label", "Language");
      for (var k in LANGS) { var o = document.createElement("option"); o.value = k; o.textContent = LANGS[k]; if (k === lang) o.selected = true; sel.appendChild(o); }
      sel.onchange = function () { api.set(this.value); };
      slot.appendChild(sel);
    }
  }
  var css = document.createElement("style");
  css.textContent = ".langsel{font:inherit;font-size:13px;line-height:1;padding:7px 8px;border-radius:8px;border:1px solid currentColor;background:transparent;color:inherit;opacity:.85;cursor:pointer;max-width:108px}.langsel option{color:#111;background:#fff}" +
    "html[lang='zh-Hans'] body,html[lang='zh-Hans'] [style*='DotGothic16']{font-family:'PingFang SC','Microsoft YaHei','Noto Sans SC',system-ui,sans-serif!important}" +
    "html[lang='ko'] body,html[lang='ko'] [style*='DotGothic16']{font-family:'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR',system-ui,sans-serif!important}" +
    "html[lang='en'] body{font-family:system-ui,-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif}";
  (document.head || document.documentElement).appendChild(css);

  if (lang === "ja") {
    // 日本語は置きかえなし。部品だけ置く
    var mo0 = new MutationObserver(function () { mountPicker(document); });
    mo0.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("DOMContentLoaded", function () { mountPicker(document); mo0.disconnect(); });
    return;
  }

  // 訳を読み込む(ページの文より先に読み終えるよう、ここで書き込む)。
  // 読み込む訳のファイルは、ふつうは /i18n/<言語>.js。このスクリプトのタグに data-dict="/i18n/try-" のように書くと、その頭に言語を付けたもの(/i18n/try-en.js)を読む(お試しページ用の、小さい訳)
  var DICT = "/i18n/"; try { var me = document.currentScript, dd = me && me.getAttribute("data-dict"); if (dd && /^\/i18n\/[a-z-]{1,12}$/.test(dd)) DICT = dd; } catch (e) {}
  document.write('<script src="' + DICT + lang + '.js"><\/script>');

  var D = null, exact = null, patterns = null, cache = new Map(), kept = {};
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function ready() {
    if (D) return true;
    var src = window.CARDLEND_I18N; if (!src) return false;
    D = src; exact = src.s || {}; patterns = [];
    var list = src.p || [];
    for (var i = 0; i < list.length; i++) {
      var k = list[i][0], lit = k.replace(/\{\d+\}/g, ""), order = [];
      var parts = k.split(/(\{\d+\})/), lazy = "^", greedy = "^";
      for (var j = 0; j < parts.length; j++) { var m = /^\{(\d+)\}$/.exec(parts[j]); if (m) { order.push(+m[1]); lazy += "([\\s\\S]*?)"; greedy += "([\\s\\S]*)"; } else { lazy += esc(parts[j]); greedy += esc(parts[j]); } }
      patterns.push({ re: new RegExp(lazy + "$"), re2: order.length > 1 ? new RegExp(greedy + "$") : null, order: order, out: list[i][1], w: lit.length });
    }
    patterns.sort(function (a, b) { return b.w - a.w || a.order.length - b.order.length; }); // 決まった文字が多い型から。同じなら、差し込みの少ない型から(「Lv5で覚える」が、後ろに何か付く型に取られないように)
    return true;
  }
  var norm = function (s) { return s.replace(/\s+/g, " ").trim(); };
  var STOP = lang === "zh" ? "。" : ".", COMMA = lang === "zh" ? "、" : ", ", GAP = lang === "zh" ? "" : " ";
  function exactOf(core) { return Object.prototype.hasOwnProperty.call(exact, core) ? exact[core] : kept[core] ? core : null; }
  // 差し込まれた部分(名前や数字)を取り出す。日本語が入っていれば、それも訳す。訳せなければ、この型は合っていない
  function fill(p, m, depth) {
    var vals = [];
    for (var g = 0; g < p.order.length; g++) {
      var v = m[g + 1];
      if (JP.test(v)) { var lead = /^\s/.test(v) ? " " : "", tail = /\s$/.test(v) ? " " : "", t = inner(norm(v), depth + 1); if (t == null) return null; v = lead + t + tail; }
      vals[p.order[g]] = v;
    }
    return vals;
  }
  // 1つの文を、そのまま、または型(数字や名前が入る文)で訳す。見つからなければ null
  function one(core, depth) {
    var e = exactOf(core); if (e != null) return e;
    if (cache.has(core)) return cache.get(core);
    if (depth > 3) return null;
    var out = null;
    for (var i = 0; i < patterns.length && out == null; i++) {
      var p = patterns[i], m = p.re.exec(core); if (!m) continue;
      var vals = fill(p, m, depth);
      if (!vals && p.re2) { m = p.re2.exec(core); vals = m ? fill(p, m, depth) : null; }
      if (vals) out = p.out.replace(/\{(\d+)\}/g, (function (vs) { return function (_, n) { return vs[+n] == null ? "" : vs[+n]; }; })(vals));
    }
    // 見つかった訳は覚えておく。見つからなかったことは、いちばん外側で調べたときだけ覚える(深い所では、途中で打ち切っていることがある)
    if (out != null || depth === 0) { if (cache.size > 4000) cache.clear(); cache.set(core, out); }
    return out;
  }
  // 1文を訳す。direct が false のときは、文全体を型に当てるのを後回しにする
  // そのままで見つからなければ、終わりの「。」を外す、「、」でつないだ並びを1つずつ訳す、の順に試す
  function piece(core, depth, direct) {
    var out = direct ? one(core, depth) : exactOf(core); if (out != null) return out;
    if (depth > 5) return null;
    if (/。$/.test(core) && core.length > 1) { var t = piece(norm(core.slice(0, -1)), depth + 1, direct); if (t != null) { t = t.replace(/\s+$/, ""); return /[.。!?!?…]$/.test(t) ? t : t + STOP; } }
    var parts = core.split("、");
    if (parts.length > 1) {
      var res = [];
      for (var i = 0; i < parts.length; i++) { var x = norm(parts[i]), y = JP.test(x) ? one(x, depth) : x; if (y == null) return null; res.push(y.replace(/\s+$/, "")); }
      return res.join(COMMA);
    }
    // 「炎・フルーツ」のように「・」でつないだ名前は、どれも辞書にそのまま載っているときだけ、1つずつ訳してつなぐ
    var dots = core.split("・");
    if (dots.length > 1) {
      var ds = [];
      for (var k = 0; k < dots.length; k++) { var dx = norm(dots[k]), dy = JP.test(dx) ? exactOf(dx) : dx; if (dy == null || dy === "") return null; ds.push(dy); }
      return ds.join(lang === "en" ? " / " : "·");
    }
    return null;
  }
  // 文がいくつか続いているときは、1文ずつ訳す
  function look(core, depth, direct) {
    var out = piece(core, depth, direct); if (out != null) return out;
    var parts = core.match(/[^。!?]+[。!?]*\s*/g);
    if (!parts || parts.length < 2) return null;
    var res = [];
    for (var i = 0; i < parts.length; i++) { var s1 = norm(parts[i]), t = JP.test(s1) ? piece(s1, depth, true) : s1; if (t == null) return null; res.push(t.replace(/\s+$/, "")); }
    return res.join(GAP);
  }
  // 型に差し込まれていた部分を訳す。「、」「。」が入っているときは、先に区切って訳す(まとめて別の型に当てると、取り違えやすい)
  function inner(core, depth) {
    if (!/[、。]/.test(core)) return look(core, depth, true);
    var t = look(core, depth, false); if (t != null) return t;
    return one(core, depth);
  }
  function tr(s) {
    if (s == null || s === "" || !ready()) return s;
    s = String(s); if (!JP.test(s)) return s;
    var m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), core = norm(m[2]);
    var out = look(core, 0, true);
    if (out == null) { missing.add(core); return s; }
    return (m[1] ? " " : "") + out + (m[3] ? " " : "");
  }
  api.t = tr;
  // 持ち主が付けた名前など、訳さずにそのまま出すことばを覚える(文の中に差し込まれていても、そのまま通す)。辞書にあることばは、辞書の訳が先
  api.keep = function (list) {
    if (!list || !list.length) return; var added = false;
    for (var i = 0; i < list.length; i++) { var k = norm(String(list[i] == null ? "" : list[i])); if (k && JP.test(k) && !kept[k]) { kept[k] = 1; added = true; } }
    if (added) cache.clear();
  };

  var ATTRS = ["placeholder", "title", "aria-label", "alt", "data-th"];
  var doneText = new WeakMap(), doneAttr = new WeakMap();
  function skipEl(el) { return !el || el.nodeType !== 1 ? false : /^(SCRIPT|STYLE|TEXTAREA|CODE)$/.test(el.tagName) || el.closest("[translate='no']") != null; }
  function textNode(n) {
    var v = n.nodeValue; if (!v || !JP.test(v) || doneText.get(n) === v) return;
    if (skipEl(n.parentElement)) return;
    var t = tr(v); if (t !== v) { n.nodeValue = t; } doneText.set(n, n.nodeValue);
  }
  function attrs(el) {
    if (skipEl(el)) return;
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i], v = el.getAttribute(a); if (!v || !JP.test(v)) continue;
      var d = doneAttr.get(el); if (d && d[a] === v) continue;
      var t = tr(v); if (t !== v) el.setAttribute(a, t);
      if (!d) { d = {}; doneAttr.set(el, d); } d[a] = el.getAttribute(a);
    }
  }
  function walk(node) {
    if (node.nodeType === 3) return textNode(node);
    if (node.nodeType !== 1 || skipEl(node)) return;
    attrs(node);
    var w = document.createTreeWalker(node, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, null), n;
    while ((n = w.nextNode())) { if (n.nodeType === 3) textNode(n); else if (n.hasAttributes()) attrs(n); }
  }
  var mo = new MutationObserver(function (list) {
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (r.type === "characterData") textNode(r.target);
      else if (r.type === "attributes") { if (!skipEl(r.target)) attrs(r.target); }
      else for (var j = 0; j < r.addedNodes.length; j++) walk(r.addedNodes[j]);
    }
    mountPicker(document);
  });
  mo.observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  document.addEventListener("DOMContentLoaded", function () { walk(document.documentElement); mountPicker(document); });
})();
