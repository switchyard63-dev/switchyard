(function () {
  if (window.__pickerInstalled) return;
  window.__pickerInstalled = true;
  var last = null;
  var enabled = __ENABLED__;   // false: the page behaves normally so the user can click and navigate
  window.__pickerSetEnabled = function (on) { enabled = !!on; if (!enabled && last) { last.style.outline = ''; last = null; } };

  function realTarget(ev) {
    var p = ev.composedPath ? ev.composedPath() : [];
    return (p.length && p[0].nodeType === 1) ? p[0] : ev.target;
  }
  function parentOf(el) {
    var p = el.parentNode;
    if (p && p.nodeType === 11 && p.host) return p.host;   // crossed a shadow root
    return el.parentElement;
  }
  function crossesShadow(el) { var p = el.parentNode; return !!(p && p.nodeType === 11 && p.host); }

  function selector(el) {
    var parts = [], cur = el, guard = 0;
    while (cur && cur.nodeType === 1 && cur !== document.documentElement && guard++ < 40) {
      var seg;
      if (cur.id) { seg = '#' + cur.id; parts.unshift(seg); if (!crossesShadow(cur)) break; }
      else {
        var i = 1, s = cur;
        while ((s = s.previousElementSibling)) if (s.tagName === cur.tagName) i++;
        seg = cur.tagName.toLowerCase() + ':nth-of-type(' + i + ')';
        parts.unshift(seg);
      }
      if (crossesShadow(cur)) parts.unshift('>>>');
      cur = parentOf(cur);
    }
    return parts.join(' > ').replace(/ > >>> > /g, ' >>> ');
  }

  function angularChain(el) {
    var info = { debugApi: !!(window.ng && window.ng.getComponent), components: [] };
    if (!info.debugApi) return info;
    var cur = el, guard = 0;
    while (cur && guard++ < 60) {
      var c = null;
      try { c = window.ng.getComponent(cur); } catch (e) {}
      if (c && c.constructor) info.components.push(c.constructor.name + ' <' + cur.tagName.toLowerCase() + '>');
      cur = parentOf(cur);
    }
    return info;
  }

  document.addEventListener('mouseover', function (ev) {
    if (!enabled) return;
    if (last) last.style.outline = '';
    last = realTarget(ev); last.style.outline = '2px solid #e5484d';
  }, true);

  document.addEventListener('click', function (ev) {
    if (!enabled) return;
    ev.preventDefault(); ev.stopPropagation();
    var el = realTarget(ev), r = el.getBoundingClientRect();
    var msg = JSON.stringify({
      selector: selector(el),
      tag: el.tagName.toLowerCase(),
      inShadowDom: crossesShadow(el) || selector(el).indexOf('>>>') >= 0,
      text: (el.innerText || el.textContent || '').trim().slice(0, 100),
      html: el.outerHTML.slice(0, 220),
      rect: [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)],
      angular: angularChain(el),
      url: location.href
    });
    __BRIDGE__
  }, true);
})();
