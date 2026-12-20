"use strict";
(() => {
  // node_modules/preact/dist/preact.module.js
  var n;
  var l;
  var u;
  var t;
  var i;
  var r;
  var o;
  var e;
  var f;
  var c;
  var a;
  var s;
  var h;
  var p;
  var v;
  var y;
  var d = {};
  var w = [];
  var _ = /acit|ex(?:s|g|n|p|$)|rph|grid|ows|mnc|ntw|ine[ch]|zoo|^ord|itera/i;
  var g = Array.isArray;
  function m(n2, l3) {
    for (var u4 in l3) n2[u4] = l3[u4];
    return n2;
  }
  function b(n2) {
    n2 && n2.parentNode && n2.parentNode.removeChild(n2);
  }
  function k(l3, u4, t3) {
    var i3, r3, o3, e3 = {};
    for (o3 in u4) "key" == o3 ? i3 = u4[o3] : "ref" == o3 ? r3 = u4[o3] : e3[o3] = u4[o3];
    if (arguments.length > 2 && (e3.children = arguments.length > 3 ? n.call(arguments, 2) : t3), "function" == typeof l3 && null != l3.defaultProps) for (o3 in l3.defaultProps) void 0 === e3[o3] && (e3[o3] = l3.defaultProps[o3]);
    return x(l3, e3, i3, r3, null);
  }
  function x(n2, t3, i3, r3, o3) {
    var e3 = { type: n2, props: t3, key: i3, ref: r3, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: null == o3 ? ++u : o3, __i: -1, __u: 0 };
    return null == o3 && null != l.vnode && l.vnode(e3), e3;
  }
  function S(n2) {
    return n2.children;
  }
  function C(n2, l3) {
    this.props = n2, this.context = l3;
  }
  function $(n2, l3) {
    if (null == l3) return n2.__ ? $(n2.__, n2.__i + 1) : null;
    for (var u4; l3 < n2.__k.length; l3++) if (null != (u4 = n2.__k[l3]) && null != u4.__e) return u4.__e;
    return "function" == typeof n2.type ? $(n2) : null;
  }
  function I(n2) {
    if (n2.__P && n2.__d) {
      var u4 = n2.__v, t3 = u4.__e, i3 = [], r3 = [], o3 = m({}, u4);
      o3.__v = u4.__v + 1, l.vnode && l.vnode(o3), q(n2.__P, o3, u4, n2.__n, n2.__P.namespaceURI, 32 & u4.__u ? [t3] : null, i3, null == t3 ? $(u4) : t3, !!(32 & u4.__u), r3), o3.__v = u4.__v, o3.__.__k[o3.__i] = o3, D(i3, o3, r3), u4.__e = u4.__ = null, o3.__e != t3 && P(o3);
    }
  }
  function P(n2) {
    if (null != (n2 = n2.__) && null != n2.__c) return n2.__e = n2.__c.base = null, n2.__k.some(function(l3) {
      if (null != l3 && null != l3.__e) return n2.__e = n2.__c.base = l3.__e;
    }), P(n2);
  }
  function A(n2) {
    (!n2.__d && (n2.__d = true) && i.push(n2) && !H.__r++ || r != l.debounceRendering) && ((r = l.debounceRendering) || o)(H);
  }
  function H() {
    try {
      for (var n2, l3 = 1; i.length; ) i.length > l3 && i.sort(e), n2 = i.shift(), l3 = i.length, I(n2);
    } finally {
      i.length = H.__r = 0;
    }
  }
  function L(n2, l3, u4, t3, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, _2, g2 = t3 && t3.__k || w, m3 = l3.length;
    for (f4 = T(u4, l3, g2, f4, m3), s3 = 0; s3 < m3; s3++) null != (p3 = u4.__k[s3]) && (h3 = -1 != p3.__i && g2[p3.__i] || d, p3.__i = s3, _2 = q(n2, p3, h3, i3, r3, o3, e3, f4, c3, a3), v3 = p3.__e, p3.ref && h3.ref != p3.ref && (h3.ref && J(h3.ref, null, p3), a3.push(p3.ref, p3.__c || v3, p3)), null == y3 && null != v3 && (y3 = v3), 4 & p3.__u ? (f4 = j(p3, f4, n2), h3.__e && (h3.__e = null)) : "function" == typeof p3.type && void 0 !== _2 ? f4 = _2 : v3 && (f4 = v3.nextSibling), p3.__u &= -7);
    return u4.__e = y3, f4;
  }
  function T(n2, l3, u4, t3, i3) {
    var r3, o3, e3, f4, c3, a3 = u4.length, s3 = a3, h3 = 0;
    for (n2.__k = new Array(i3), r3 = 0; r3 < i3; r3++) null != (o3 = l3[r3]) && "boolean" != typeof o3 && "function" != typeof o3 ? ("string" == typeof o3 || "number" == typeof o3 || "bigint" == typeof o3 || o3.constructor == String ? o3 = n2.__k[r3] = x(null, o3, null, null, null) : g(o3) ? o3 = n2.__k[r3] = x(S, { children: o3 }, null, null, null) : void 0 === o3.constructor && o3.__b > 0 ? o3 = n2.__k[r3] = x(o3.type, o3.props, o3.key, o3.ref ? o3.ref : null, o3.__v) : n2.__k[r3] = o3, f4 = r3 + h3, o3.__ = n2, o3.__b = n2.__b + 1, e3 = null, -1 != (c3 = o3.__i = O(o3, u4, f4, s3)) && (s3--, (e3 = u4[c3]) && (e3.__u |= 2)), null == e3 || null == e3.__v ? (-1 == c3 && (i3 > a3 ? h3-- : i3 < a3 && h3++), "function" != typeof o3.type && (o3.__u |= 4)) : c3 != f4 && (c3 == f4 - 1 ? h3-- : c3 == f4 + 1 ? h3++ : (c3 > f4 ? h3-- : h3++, o3.__u |= 4))) : n2.__k[r3] = null;
    if (s3) for (r3 = 0; r3 < a3; r3++) null != (e3 = u4[r3]) && 0 == (2 & e3.__u) && (e3.__e == t3 && (t3 = $(e3)), K(e3, e3));
    return t3;
  }
  function j(n2, l3, u4) {
    var t3, i3;
    if ("function" == typeof n2.type) {
      for (t3 = n2.__k, i3 = 0; t3 && i3 < t3.length; i3++) t3[i3] && (t3[i3].__ = n2, l3 = j(t3[i3], l3, u4));
      return l3;
    }
    n2.__e != l3 && (l3 && n2.type && !l3.parentNode && (l3 = $(n2)), l3 = u4.insertBefore(n2.__e, l3 || null));
    do {
      l3 = l3 && l3.nextSibling;
    } while (null != l3 && 8 == l3.nodeType);
    return l3;
  }
  function O(n2, l3, u4, t3) {
    var i3, r3, o3, e3 = n2.key, f4 = n2.type, c3 = l3[u4], a3 = null != c3 && 0 == (2 & c3.__u);
    if (null === c3 && null == e3 || a3 && e3 == c3.key && f4 == c3.type) return u4;
    if (t3 > (a3 ? 1 : 0)) {
      for (i3 = u4 - 1, r3 = u4 + 1; i3 >= 0 || r3 < l3.length; ) if (null != (c3 = l3[o3 = i3 >= 0 ? i3-- : r3++]) && 0 == (2 & c3.__u) && e3 == c3.key && f4 == c3.type) return o3;
    }
    return -1;
  }
  function z(n2, l3, u4) {
    "-" == l3[0] ? n2.setProperty(l3, null == u4 ? "" : u4) : n2[l3] = null == u4 ? "" : "number" != typeof u4 || _.test(l3) ? u4 : u4 + "px";
  }
  function N(n2, l3, u4, t3, i3) {
    var r3, o3;
    n: if ("style" == l3) if ("string" == typeof u4) n2.style.cssText = u4;
    else {
      if ("string" == typeof t3 && (n2.style.cssText = t3 = ""), t3) for (l3 in t3) u4 && l3 in u4 || z(n2.style, l3, "");
      if (u4) for (l3 in u4) t3 && u4[l3] == t3[l3] || z(n2.style, l3, u4[l3]);
    }
    else if ("o" == l3[0] && "n" == l3[1]) r3 = l3 != (l3 = l3.replace(s, "$1")), o3 = l3.toLowerCase(), l3 = o3 in n2 || "onFocusOut" == l3 || "onFocusIn" == l3 ? o3.slice(2) : l3.slice(2), n2.l || (n2.l = {}), n2.l[l3 + r3] = u4, u4 ? t3 ? u4[a] = t3[a] : (u4[a] = h, n2.addEventListener(l3, r3 ? v : p, r3)) : n2.removeEventListener(l3, r3 ? v : p, r3);
    else {
      if ("http://www.w3.org/2000/svg" == i3) l3 = l3.replace(/xlink(H|:h)/, "h").replace(/sName$/, "s");
      else if ("width" != l3 && "height" != l3 && "href" != l3 && "list" != l3 && "form" != l3 && "tabIndex" != l3 && "download" != l3 && "rowSpan" != l3 && "colSpan" != l3 && "role" != l3 && "popover" != l3 && l3 in n2) try {
        n2[l3] = null == u4 ? "" : u4;
        break n;
      } catch (n3) {
      }
      "function" == typeof u4 || (null == u4 || false === u4 && "-" != l3[4] ? n2.removeAttribute(l3) : n2.setAttribute(l3, "popover" == l3 && 1 == u4 ? "" : u4));
    }
  }
  function V(n2) {
    return function(u4) {
      if (this.l) {
        var t3 = this.l[u4.type + n2];
        if (null == u4[c]) u4[c] = h++;
        else if (u4[c] < t3[a]) return;
        return t3(l.event ? l.event(u4) : u4);
      }
    };
  }
  function q(n2, u4, t3, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, d3, _2, k3, x2, M, I2, P2, A3, H2, T3, j3, F = u4.type;
    if (void 0 !== u4.constructor) return null;
    128 & t3.__u && (c3 = !!(32 & t3.__u), o3 = [f4 = u4.__e = t3.__e]), (s3 = l.__b) && s3(u4);
    n: if ("function" == typeof F) {
      h3 = e3.length;
      try {
        if (x2 = u4.props, M = F.prototype && F.prototype.render, I2 = (s3 = F.contextType) && i3[s3.__c], P2 = s3 ? I2 ? I2.props.value : s3.__ : i3, t3.__c ? k3 = (p3 = u4.__c = t3.__c).__ = p3.__E : (M ? u4.__c = p3 = new F(x2, P2) : (u4.__c = p3 = new C(x2, P2), p3.constructor = F, p3.render = Q), I2 && I2.sub(p3), p3.state || (p3.state = {}), p3.__n = i3, v3 = p3.__d = true, p3.__h = [], p3._sb = []), M && null == p3.__s && (p3.__s = p3.state), M && null != F.getDerivedStateFromProps && (p3.__s == p3.state && (p3.__s = m({}, p3.__s)), m(p3.__s, F.getDerivedStateFromProps(x2, p3.__s))), y3 = p3.props, d3 = p3.state, p3.__v = u4, v3) M && null == F.getDerivedStateFromProps && null != p3.componentWillMount && p3.componentWillMount(), M && null != p3.componentDidMount && p3.__h.push(p3.componentDidMount);
        else {
          if (M && null == F.getDerivedStateFromProps && x2 !== y3 && null != p3.componentWillReceiveProps && p3.componentWillReceiveProps(x2, P2), u4.__v == t3.__v || !p3.__e && null != p3.shouldComponentUpdate && false === p3.shouldComponentUpdate(x2, p3.__s, P2)) {
            u4.__v != t3.__v && (p3.props = x2, p3.state = p3.__s, p3.__d = false), u4.__e = t3.__e, u4.__k = t3.__k, u4.__k.some(function(n3) {
              n3 && (n3.__ = u4);
            }), w.push.apply(p3.__h, p3._sb), p3._sb = [], p3.__h.length && e3.push(p3), f4 = $(t3);
            break n;
          }
          null != p3.componentWillUpdate && p3.componentWillUpdate(x2, p3.__s, P2), M && null != p3.componentDidUpdate && p3.__h.push(function() {
            p3.componentDidUpdate(y3, d3, _2);
          });
        }
        if (p3.context = P2, p3.props = x2, p3.__P = n2, p3.__e = false, A3 = l.__r, H2 = 0, M) p3.state = p3.__s, p3.__d = false, A3 && A3(u4), s3 = p3.render(p3.props, p3.state, p3.context), w.push.apply(p3.__h, p3._sb), p3._sb = [];
        else do {
          p3.__d = false, A3 && A3(u4), s3 = p3.render(p3.props, p3.state, p3.context), p3.state = p3.__s;
        } while (p3.__d && ++H2 < 25);
        p3.state = p3.__s, null != p3.getChildContext && (i3 = m(m({}, i3), p3.getChildContext())), M && !v3 && null != p3.getSnapshotBeforeUpdate && (_2 = p3.getSnapshotBeforeUpdate(y3, d3)), T3 = null != s3 && s3.type === S && null == s3.key ? E(s3.props.children) : s3, f4 = L(n2, g(T3) ? T3 : [T3], u4, t3, i3, r3, o3, e3, f4, c3, a3), p3.base = u4.__e, u4.__u &= -161, p3.__h.length && e3.push(p3), k3 && (p3.__E = p3.__ = null);
      } catch (n3) {
        if (e3.length = h3, u4.__v = null, c3 || null != o3) {
          if (n3.then) {
            for (u4.__u |= c3 ? 160 : 128; f4 && 8 == f4.nodeType && f4.nextSibling; ) f4 = f4.nextSibling;
            null != o3 && (o3[o3.indexOf(f4)] = null), u4.__e = f4;
          } else if (null != o3) for (j3 = o3.length; j3--; ) b(o3[j3]);
        } else u4.__e = t3.__e;
        null == u4.__k && (u4.__k = t3.__k || []), n3.then || B(u4), l.__e(n3, u4, t3);
      }
    } else null == o3 && u4.__v == t3.__v ? (u4.__k = t3.__k, u4.__e = t3.__e) : f4 = u4.__e = G(t3.__e, u4, t3, i3, r3, o3, e3, c3, a3);
    return (s3 = l.diffed) && s3(u4), 128 & u4.__u ? void 0 : f4;
  }
  function B(n2) {
    n2 && (n2.__c && (n2.__c.__e = true), n2.__k && n2.__k.some(B));
  }
  function D(n2, u4, t3) {
    for (var i3 = 0; i3 < t3.length; i3++) J(t3[i3], t3[++i3], t3[++i3]);
    l.__c && l.__c(u4, n2), n2.some(function(u5) {
      try {
        n2 = u5.__h, u5.__h = [], n2.some(function(n3) {
          n3.call(u5);
        });
      } catch (n3) {
        l.__e(n3, u5.__v);
      }
    });
  }
  function E(n2) {
    return "object" != typeof n2 || null == n2 || n2.__b > 0 ? n2 : g(n2) ? n2.map(E) : void 0 !== n2.constructor ? null : m({}, n2);
  }
  function G(u4, t3, i3, r3, o3, e3, f4, c3, a3) {
    var s3, h3, p3, v3, y3, w3, _2, m3 = i3.props || d, k3 = t3.props, x2 = t3.type;
    if ("svg" == x2 ? o3 = "http://www.w3.org/2000/svg" : "math" == x2 ? o3 = "http://www.w3.org/1998/Math/MathML" : o3 || (o3 = "http://www.w3.org/1999/xhtml"), null != e3) {
      for (s3 = 0; s3 < e3.length; s3++) if ((y3 = e3[s3]) && "setAttribute" in y3 == !!x2 && (x2 ? y3.localName == x2 : 3 == y3.nodeType)) {
        u4 = y3, e3[s3] = null;
        break;
      }
    }
    if (null == u4) {
      if (null == x2) return document.createTextNode(k3);
      u4 = document.createElementNS(o3, x2, k3.is && k3), c3 && (l.__m && l.__m(t3, e3), c3 = false), e3 = null;
    }
    if (null == x2) m3 === k3 || c3 && u4.data == k3 || (u4.data = k3);
    else {
      if (e3 = "textarea" == x2 && null != k3.defaultValue ? null : e3 && n.call(u4.childNodes), !c3 && null != e3) for (m3 = {}, s3 = 0; s3 < u4.attributes.length; s3++) m3[(y3 = u4.attributes[s3]).name] = y3.value;
      for (s3 in m3) y3 = m3[s3], "dangerouslySetInnerHTML" == s3 ? p3 = y3 : "children" == s3 || s3 in k3 || "value" == s3 && "defaultValue" in k3 || "checked" == s3 && "defaultChecked" in k3 || N(u4, s3, null, y3, o3);
      for (s3 in k3) y3 = k3[s3], "children" == s3 ? v3 = y3 : "dangerouslySetInnerHTML" == s3 ? h3 = y3 : "value" == s3 ? w3 = y3 : "checked" == s3 ? _2 = y3 : c3 && "function" != typeof y3 || m3[s3] === y3 || N(u4, s3, y3, m3[s3], o3);
      if (h3) c3 || p3 && (h3.__html == p3.__html || h3.__html == u4.innerHTML) || (u4.innerHTML = h3.__html), t3.__k = [];
      else if (p3 && (u4.innerHTML = ""), L("template" == t3.type ? u4.content : u4, g(v3) ? v3 : [v3], t3, i3, r3, "foreignObject" == x2 ? "http://www.w3.org/1999/xhtml" : o3, e3, f4, e3 ? e3[0] : i3.__k && $(i3, 0), c3, a3), null != e3) for (s3 = e3.length; s3--; ) b(e3[s3]);
      c3 && "textarea" != x2 || (s3 = "value", "progress" == x2 && null == w3 ? u4.removeAttribute("value") : null != w3 && (w3 !== u4[s3] || "progress" == x2 && !w3 || "option" == x2 && w3 != m3[s3]) && N(u4, s3, w3, m3[s3], o3), s3 = "checked", null != _2 && _2 != u4[s3] && N(u4, s3, _2, m3[s3], o3));
    }
    return u4;
  }
  function J(n2, u4, t3) {
    try {
      if ("function" == typeof n2) {
        var i3 = "function" == typeof n2.__u;
        i3 && n2.__u(), i3 && null == u4 || (n2.__u = n2(u4));
      } else n2.current = u4;
    } catch (n3) {
      l.__e(n3, t3);
    }
  }
  function K(n2, u4, t3) {
    var i3, r3;
    if (l.unmount && l.unmount(n2), (i3 = n2.ref) && (i3.current && i3.current != n2.__e || J(i3, null, u4)), null != (i3 = n2.__c)) {
      if (i3.componentWillUnmount) try {
        i3.componentWillUnmount();
      } catch (n3) {
        l.__e(n3, u4);
      }
      i3.base = i3.__P = i3.__n = null;
    }
    if (i3 = n2.__k) for (r3 = 0; r3 < i3.length; r3++) i3[r3] && K(i3[r3], u4, t3 || "function" != typeof n2.type);
    t3 || b(n2.__e), n2.__c = n2.__ = n2.__e = void 0;
  }
  function Q(n2, l3, u4) {
    return this.constructor(n2, u4);
  }
  function R(u4, t3, i3) {
    var r3, o3, e3, f4;
    t3 == document && (t3 = document.documentElement), l.__ && l.__(u4, t3), o3 = (r3 = "function" == typeof i3) ? null : i3 && i3.__k || t3.__k, e3 = [], f4 = [], q(t3, u4 = (!r3 && i3 || t3).__k = k(S, null, [u4]), o3 || d, d, t3.namespaceURI, !r3 && i3 ? [i3] : o3 ? null : t3.firstChild ? n.call(t3.childNodes) : null, e3, !r3 && i3 ? i3 : o3 ? o3.__e : t3.firstChild, r3, f4), D(e3, u4, f4), u4.props.children = null;
  }
  n = w.slice, l = { __e: function(n2, l3, u4, t3) {
    for (var i3, r3, o3; l3 = l3.__; ) if ((i3 = l3.__c) && !i3.__) try {
      if ((r3 = i3.constructor) && null != r3.getDerivedStateFromError && (i3.setState(r3.getDerivedStateFromError(n2)), o3 = i3.__d), null != i3.componentDidCatch && (i3.componentDidCatch(n2, t3 || {}), o3 = i3.__d), o3) return i3.__E = i3;
    } catch (l4) {
      n2 = l4;
    }
    throw n2;
  } }, u = 0, t = function(n2) {
    return null != n2 && void 0 === n2.constructor;
  }, C.prototype.setState = function(n2, l3) {
    var u4;
    u4 = null != this.__s && this.__s != this.state ? this.__s : this.__s = m({}, this.state), "function" == typeof n2 && (n2 = n2(m({}, u4), this.props)), n2 && m(u4, n2), null != n2 && this.__v && (l3 && this._sb.push(l3), A(this));
  }, C.prototype.forceUpdate = function(n2) {
    this.__v && (this.__e = true, n2 && this.__h.push(n2), A(this));
  }, C.prototype.render = S, i = [], o = "function" == typeof Promise ? Promise.prototype.then.bind(Promise.resolve()) : setTimeout, e = function(n2, l3) {
    return n2.__v.__b - l3.__v.__b;
  }, H.__r = 0, f = Math.random().toString(8), c = "__d" + f, a = "__a" + f, s = /(PointerCapture)$|Capture$/i, h = 0, p = V(false), v = V(true), y = 0;

  // node_modules/preact/hooks/dist/hooks.module.js
  var t2;
  var r2;
  var u2;
  var i2;
  var o2 = 0;
  var f2 = [];
  var c2 = l;
  var e2 = c2.__b;
  var a2 = c2.__r;
  var v2 = c2.diffed;
  var l2 = c2.__c;
  var m2 = c2.unmount;
  var p2 = c2.__;
  function s2(n2, t3) {
    c2.__h && c2.__h(r2, n2, o2 || t3), o2 = 0;
    var u4 = r2.__H || (r2.__H = { __: [], __h: [] });
    return n2 >= u4.__.length && u4.__.push({}), u4.__[n2];
  }
  function d2(n2) {
    return o2 = 1, y2(D2, n2);
  }
  function y2(n2, u4, i3) {
    var o3 = s2(t2++, 2);
    if (o3.t = n2, !o3.__c && (o3.__ = [i3 ? i3(u4) : D2(void 0, u4), function(n3) {
      var t3 = o3.__N ? o3.__N[0] : o3.__[0], r3 = o3.t(t3, n3);
      t3 !== r3 && (o3.__N = [r3, o3.__[1]], o3.__c.setState({}));
    }], o3.__c = r2, !r2.__f)) {
      var f4 = function(n3, t3, r3) {
        if (!o3.__c.__H) return true;
        var u5 = false, i4 = o3.__c.props !== n3;
        if (o3.__c.__H.__.some(function(n4) {
          if (n4.__N) {
            u5 = true;
            var t4 = n4.__[0];
            n4.__ = n4.__N, n4.__N = void 0, t4 !== n4.__[0] && (i4 = true);
          }
        }), c3) {
          var f5 = c3.call(this, n3, t3, r3);
          return u5 ? f5 || i4 : f5;
        }
        return !u5 || i4;
      };
      r2.__f = true;
      var c3 = r2.shouldComponentUpdate, e3 = r2.componentWillUpdate;
      r2.componentWillUpdate = function(n3, t3, r3) {
        if (this.__e) {
          var u5 = c3;
          c3 = void 0, f4(n3, t3, r3), c3 = u5;
        }
        e3 && e3.call(this, n3, t3, r3);
      }, r2.shouldComponentUpdate = f4;
    }
    return o3.__N || o3.__;
  }
  function h2(n2, u4) {
    var i3 = s2(t2++, 3);
    !c2.__s && C2(i3.__H, u4) && (i3.__ = n2, i3.u = u4, r2.__H.__h.push(i3));
  }
  function A2(n2) {
    return o2 = 5, T2(function() {
      return { current: n2 };
    }, []);
  }
  function T2(n2, r3) {
    var u4 = s2(t2++, 7);
    return C2(u4.__H, r3) && (u4.__ = n2(), u4.__H = r3, u4.__h = n2), u4.__;
  }
  function j2() {
    for (var n2; n2 = f2.shift(); ) {
      var t3 = n2.__H;
      if (n2.__P && t3) try {
        t3.__h.some(z2), t3.__h.some(B2), t3.__h = [];
      } catch (r3) {
        t3.__h = [], c2.__e(r3, n2.__v);
      }
    }
  }
  c2.__b = function(n2) {
    r2 = null, e2 && e2(n2);
  }, c2.__ = function(n2, t3) {
    n2 && t3.__k && t3.__k.__m && (n2.__m = t3.__k.__m), p2 && p2(n2, t3);
  }, c2.__r = function(n2) {
    a2 && a2(n2), t2 = 0;
    var i3 = (r2 = n2.__c).__H;
    i3 && (u2 === r2 ? (i3.__h = [], r2.__h = [], i3.__.some(function(n3) {
      n3.__N && (n3.__ = n3.__N), n3.u = n3.__N = void 0;
    })) : (i3.__h.some(z2), i3.__h.some(B2), i3.__h = [], t2 = 0)), u2 = r2;
  }, c2.diffed = function(n2) {
    v2 && v2(n2);
    var t3 = n2.__c;
    t3 && t3.__H && (t3.__H.__h.length && (1 !== f2.push(t3) && i2 === c2.requestAnimationFrame || ((i2 = c2.requestAnimationFrame) || w2)(j2)), t3.__H.__.some(function(n3) {
      n3.u && (n3.__H = n3.u, n3.u = void 0);
    })), u2 = r2 = null;
  }, c2.__c = function(n2, t3) {
    t3.some(function(n3) {
      try {
        n3.__h.some(z2), n3.__h = n3.__h.filter(function(n4) {
          return !n4.__ || B2(n4);
        });
      } catch (r3) {
        t3.some(function(n4) {
          n4.__h && (n4.__h = []);
        }), t3 = [], c2.__e(r3, n3.__v);
      }
    }), l2 && l2(n2, t3);
  }, c2.unmount = function(n2) {
    m2 && m2(n2);
    var t3, r3 = n2.__c;
    r3 && r3.__H && (r3.__H.__.some(function(n3) {
      try {
        z2(n3);
      } catch (n4) {
        t3 = n4;
      }
    }), r3.__H = void 0, t3 && c2.__e(t3, r3.__v));
  };
  var k2 = "function" == typeof requestAnimationFrame;
  function w2(n2) {
    var t3, r3 = function() {
      clearTimeout(u4), k2 && cancelAnimationFrame(t3), setTimeout(n2);
    }, u4 = setTimeout(r3, 35);
    k2 && (t3 = requestAnimationFrame(r3));
  }
  function z2(n2) {
    var t3 = r2, u4 = n2.__c;
    "function" == typeof u4 && (n2.__c = void 0, u4()), r2 = t3;
  }
  function B2(n2) {
    var t3 = r2;
    n2.__c = n2.__(), r2 = t3;
  }
  function C2(n2, t3) {
    return !n2 || n2.length !== t3.length || t3.some(function(t4, r3) {
      return t4 !== n2[r3];
    });
  }
  function D2(n2, t3) {
    return "function" == typeof t3 ? t3(n2) : t3;
  }

  // src/agent/model.ts
  function canBridgeFetch() {
    try {
      const c3 = globalThis.chrome;
      return !!(c3 && c3.runtime && c3.runtime.id && typeof c3.runtime.sendMessage === "function");
    } catch {
      return false;
    }
  }
  function bridgeFetch(url, method, headers, body, timeoutMs) {
    return new Promise((resolve) => {
      let settled = false;
      let guard;
      const finish = (v3) => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        resolve(v3);
      };
      guard = setTimeout(() => finish({ ok: false, timeout: true, error: `\u8BF7\u6C42\u8D85\u65F6\uFF08${Math.round(timeoutMs / 1e3)} \u79D2\uFF09` }), timeoutMs + 2e3);
      try {
        const c3 = globalThis.chrome;
        c3.runtime.sendMessage({ cmd: "piSwFetch", url, method, headers, body, timeoutMs }, (resp) => {
          const le = c3.runtime.lastError;
          if (le) finish({ ok: false, error: String(le.message || le) });
          else if (!resp) finish({ ok: false, error: "\u540E\u53F0\u6CA1\u6709\u54CD\u5E94" });
          else finish(resp);
        });
      } catch (e3) {
        finish({ ok: false, error: String(e3 && e3.message || e3) });
      }
    });
  }
  async function transportFetch(url, opts, timeoutMs) {
    if (canBridgeFetch()) {
      const r3 = await bridgeFetch(url, opts.method, opts.headers, opts.body, timeoutMs);
      if (r3 && r3.timeout) {
        const err = new Error(String(r3.error || "\u8BF7\u6C42\u8D85\u65F6"));
        err.name = "AbortError";
        throw err;
      }
      if (!r3 || !r3.ok) throw new Error(String(r3 && r3.error || "Failed to fetch"));
      return { status: Number(r3.status) || 0, text: String(r3.text == null ? "" : r3.text) };
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const resp = await fetch(url, { method: opts.method, headers: opts.headers, body: opts.body, signal: ctrl.signal });
      const text = await resp.text();
      return { status: resp.status, text };
    } finally {
      clearTimeout(timer);
    }
  }
  function normalizeBase(baseUrl) {
    let b2 = String(baseUrl || "").trim();
    if (!b2) return "";
    b2 = b2.replace(/\/+$/, "");
    return b2;
  }
  async function listModels(settings) {
    const base = normalizeBase(settings.baseUrl);
    if (!base) return { ok: false, error: "\u672A\u586B\u5199\u63A5\u53E3\u5730\u5740" };
    try {
      const headers = {};
      if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
      const r3 = await transportFetch(base + "/models", { method: "GET", headers }, 15e3);
      if (r3.status < 200 || r3.status >= 300) return { ok: false, error: `HTTP ${r3.status}\uFF1A${r3.text.slice(0, 300)}` };
      let data;
      try {
        data = JSON.parse(r3.text);
      } catch {
        return { ok: false, error: "\u8FD4\u56DE\u4E0D\u662F JSON" };
      }
      const arr = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      const models = arr.map((m3) => m3?.id || m3?.name || m3?.model).filter(Boolean);
      return { ok: true, models: Array.from(new Set(models)) };
    } catch (e3) {
      return { ok: false, error: e3?.name === "AbortError" ? "\u8BF7\u6C42\u8D85\u65F6" : String(e3 && e3.message || e3) };
    }
  }

  // src/shared/util.ts
  function uid(prefix = "id") {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  // src/shared/modelStore.ts
  var DEFAULT_PROFILE = {
    id: "default",
    name: "\u9ED8\u8BA4\u6A21\u578B",
    baseUrl: "http://localhost:11434/v1",
    model: "",
    apiKey: "",
    temperature: 0.2,
    supportsVision: true
  };
  function normalizeProfile(raw, fallbackId) {
    const p3 = raw || {};
    const model = String(p3.model ?? "").trim();
    const name = String(p3.name ?? "").trim() || model || "\u672A\u547D\u540D\u6A21\u578B";
    return {
      id: String(p3.id || fallbackId || uid("m")),
      name,
      baseUrl: String(p3.baseUrl ?? "").trim(),
      model,
      apiKey: String(p3.apiKey ?? "").trim(),
      temperature: typeof p3.temperature === "number" && isFinite(p3.temperature) ? p3.temperature : 0.2,
      supportsVision: p3.supportsVision !== false
    };
  }
  async function loadModelStore() {
    let r3 = {};
    try {
      r3 = await chrome.storage.local.get(["models", "activeModelId", "settings"]);
    } catch {
    }
    let profiles = Array.isArray(r3.models) ? r3.models.map((x2) => normalizeProfile(x2)).filter((x2) => !!x2.id) : [];
    if (!profiles.length) {
      const legacy = r3.settings && typeof r3.settings === "object" ? r3.settings : {};
      const first = normalizeProfile({ ...DEFAULT_PROFILE, ...legacy, id: "default", name: legacy.name || legacy.model || "\u9ED8\u8BA4\u6A21\u578B" });
      profiles = [first];
      try {
        await chrome.storage.local.set({ models: profiles, activeModelId: first.id });
      } catch {
      }
      return { profiles, activeId: first.id };
    }
    let activeId = String(r3.activeModelId || "");
    if (!profiles.some((p3) => p3.id === activeId)) activeId = profiles[0].id;
    return { profiles, activeId };
  }
  async function saveModelStore(profiles, activeId) {
    await chrome.storage.local.set({ models: profiles, activeModelId: activeId });
  }

  // src/shared/pageScripts.ts
  function normalizeHost(raw) {
    let s3 = String(raw || "").trim().toLowerCase();
    if (!s3) return "";
    s3 = s3.replace(/^[a-z][a-z0-9+.-]*:\/\//, "");
    s3 = s3.split("/")[0].split("?")[0].split("#")[0];
    if (s3.startsWith("*.")) s3 = s3.slice(2);
    s3 = s3.replace(/:\d+$/, "");
    if (!s3 || !/^[a-z0-9.-]+$/.test(s3) || s3.startsWith(".") || s3.endsWith(".") || s3.includes("..")) return "";
    return s3;
  }

  // src/shared/skills.ts
  var SKILLS_STORAGE_KEY = "skills";
  var MAX_SKILLS = 100;
  var MAX_NAME = 60;
  var MAX_DESC = 200;
  var MAX_CONTENT = 2e4;
  var MAX_CODE = 4e4;
  function str(v3) {
    return v3 == null ? "" : String(v3);
  }
  function normalizeSkill(raw, now = Date.now()) {
    const r3 = raw && typeof raw === "object" ? raw : {};
    const name = str(r3.name).replace(/\s+/g, " ").trim().slice(0, MAX_NAME) || "\u672A\u547D\u540D\u6280\u80FD";
    const description = str(r3.description).replace(/\s+/g, " ").trim().slice(0, MAX_DESC);
    const host = normalizeHost(str(r3.host ?? r3.match_host));
    let pathRegex = str(r3.pathRegex ?? r3.path_regex ?? r3.match_path).trim();
    if (pathRegex) {
      try {
        new RegExp(pathRegex);
      } catch {
        pathRegex = "";
      }
    }
    const content = str(r3.content ?? r3.body).trim().slice(0, MAX_CONTENT);
    const code = str(r3.code ?? r3.script).trim().slice(0, MAX_CODE);
    const createdAt = Number(r3.createdAt) > 0 ? Number(r3.createdAt) : now;
    const updatedAt = Number(r3.updatedAt) > 0 ? Number(r3.updatedAt) : now;
    const rec = {
      id: str(r3.id).trim() || uid("sk"),
      name,
      description,
      content,
      enabled: r3.enabled !== false,
      createdAt,
      updatedAt
    };
    if (host) rec.host = host;
    if (pathRegex) rec.pathRegex = pathRegex;
    if (code) rec.code = code;
    if (Number(r3.uses) > 0) rec.uses = Math.floor(Number(r3.uses));
    if (Number(r3.lastUsedAt) > 0) rec.lastUsedAt = Number(r3.lastUsedAt);
    return rec;
  }
  function formatSkillMarkdown(skill) {
    const s3 = normalizeSkill(skill, skill.createdAt || Date.now());
    const head = ["---", `name: ${s3.name}`, `description: ${s3.description}`];
    if (s3.host) head.push(`host: ${s3.host}`);
    if (s3.pathRegex) head.push(`path_regex: ${s3.pathRegex}`);
    head.push("---");
    const parts = [head.join("\n")];
    if (s3.content) parts.push(s3.content);
    if (s3.code) parts.push("## \u9644\u5E26\u811A\u672C\uFF08\u5DF2\u9A8C\u8BC1\uFF0C\u53EF\u5728 propose_page_script \u91CC\u76F4\u63A5\u4F5C\u4E3A code\uFF09\n\n```js\n" + s3.code + "\n```");
    return parts.join("\n\n");
  }
  function parseSkillsImport(text) {
    let data;
    try {
      data = JSON.parse(String(text || ""));
    } catch (e3) {
      throw new Error("\u4E0D\u662F\u5408\u6CD5\u7684 JSON\uFF1A" + String(e3?.message || e3));
    }
    let arr = [];
    if (Array.isArray(data)) arr = data;
    else if (data && Array.isArray(data.skills)) arr = data.skills;
    else if (data && typeof data === "object" && (data.name || data.content)) arr = [data];
    const out = [];
    for (const it of arr) {
      if (!it || typeof it !== "object") continue;
      const rec = normalizeSkill(it);
      if (!rec.name || rec.name === "\u672A\u547D\u540D\u6280\u80FD") continue;
      out.push(rec);
      if (out.length >= MAX_SKILLS) break;
    }
    if (!out.length) throw new Error("\u91CC\u9762\u6CA1\u6709\u53EF\u5BFC\u5165\u7684\u6280\u80FD\uFF08\u9700\u8981 name + description + content\uFF09");
    return out;
  }
  function mergeSkills(existing, incoming) {
    const next = [...existing || []];
    let added = 0, updated = 0;
    for (const inc of incoming || []) {
      const i3 = next.findIndex((s3) => s3.id === inc.id || s3.name === inc.name && (s3.host || "") === (inc.host || ""));
      if (i3 >= 0) {
        next[i3] = { ...inc, id: next[i3].id, createdAt: next[i3].createdAt || inc.createdAt, uses: next[i3].uses, lastUsedAt: next[i3].lastUsedAt };
        updated++;
      } else {
        next.push(inc);
        added++;
      }
    }
    return { skills: next.slice(0, MAX_SKILLS), added, updated };
  }

  // node_modules/preact/jsx-runtime/dist/jsxRuntime.module.js
  var f3 = 0;
  function u3(e3, t3, n2, o3, i3, u4) {
    t3 || (t3 = {});
    var a3, c3, p3 = t3;
    if ("ref" in p3) for (c3 in p3 = {}, t3) "ref" == c3 ? a3 = t3[c3] : p3[c3] = t3[c3];
    var l3 = { type: e3, props: p3, key: n2, ref: a3, __k: null, __: null, __b: 0, __e: null, __c: null, constructor: void 0, __v: --f3, __i: -1, __u: 0, __source: i3, __self: u4 };
    if ("function" == typeof e3 && (a3 = e3.defaultProps)) for (c3 in a3) void 0 === p3[c3] && (p3[c3] = a3[c3]);
    return l.vnode && l.vnode(l3), l3;
  }

  // src/ui/options.tsx
  var EMPTY_SKILL = { id: "", name: "", description: "", host: "", pathRegex: "", content: "", code: "", enabled: true };
  function Options() {
    const [profiles, setProfiles] = d2([]);
    const [activeId, setActiveId] = d2("");
    const [editing, setEditing] = d2(null);
    const [isNew, setIsNew] = d2(false);
    const [models, setModels] = d2([]);
    const [msg, setMsg] = d2("");
    const [busy, setBusy] = d2(false);
    const [scripts, setScripts] = d2([]);
    const [skills, setSkills] = d2([]);
    const [skillEditing, setSkillEditing] = d2(null);
    const [skillIsNew, setSkillIsNew] = d2(false);
    const [skillMsg, setSkillMsg] = d2("");
    const importInput = A2(null);
    const [loaded, setLoaded] = d2(false);
    const loadScripts = async () => {
      try {
        const r3 = await chrome.storage.local.get("pageScripts");
        setScripts(Array.isArray(r3.pageScripts) ? r3.pageScripts : []);
      } catch {
        setScripts([]);
      }
    };
    const loadSkills = async () => {
      try {
        const r3 = await chrome.storage.local.get(SKILLS_STORAGE_KEY);
        setSkills(Array.isArray(r3[SKILLS_STORAGE_KEY]) ? r3[SKILLS_STORAGE_KEY] : []);
      } catch {
        setSkills([]);
      }
    };
    h2(() => {
      (async () => {
        const st = await loadModelStore();
        setProfiles(st.profiles);
        setActiveId(st.activeId);
        setLoaded(true);
        await loadScripts();
        await loadSkills();
      })();
      const onChanged = (changes, area) => {
        if (area !== "local") return;
        if (changes.pageScripts) {
          setScripts(Array.isArray(changes.pageScripts.newValue) ? changes.pageScripts.newValue : []);
        }
        if (changes[SKILLS_STORAGE_KEY]) {
          setSkills(Array.isArray(changes[SKILLS_STORAGE_KEY].newValue) ? changes[SKILLS_STORAGE_KEY].newValue : []);
        }
      };
      try {
        chrome.storage.onChanged.addListener(onChanged);
      } catch {
      }
      return () => {
        try {
          chrome.storage.onChanged.removeListener(onChanged);
        } catch {
        }
      };
    }, []);
    const upd = (patch) => setEditing((cur) => cur ? { ...cur, ...patch } : cur);
    const startAdd = () => {
      setEditing(normalizeProfile({ ...DEFAULT_PROFILE, id: uid("m"), name: "", model: "", baseUrl: "http://localhost:11434/v1", apiKey: "" }));
      setIsNew(true);
      setModels([]);
      setMsg("");
    };
    const startEdit = (p3) => {
      setEditing({ ...p3 });
      setIsNew(false);
      setModels([]);
      setMsg("");
    };
    const saveEditing = async () => {
      if (!editing) return;
      const clean = normalizeProfile(editing);
      if (!clean.baseUrl) {
        setMsg("\u63A5\u53E3\u5730\u5740\u4E0D\u80FD\u4E3A\u7A7A");
        return;
      }
      const next = isNew ? [...profiles, clean] : profiles.map((p3) => p3.id === clean.id ? clean : p3);
      let nextActive = activeId;
      if (isNew && (!activeId || profiles.length === 0 || !next.some((p3) => p3.id === activeId))) nextActive = clean.id;
      await saveModelStore(next, nextActive);
      setProfiles(next);
      setActiveId(nextActive);
      setEditing(null);
      setMsg("\u5DF2\u4FDD\u5B58 \u2713\uFF08\u5BF9\u8BDD\u9876\u90E8\u53EF\u968F\u65F6\u5207\u6362\uFF09");
    };
    const removeProfile = async (p3) => {
      const next = profiles.filter((x2) => x2.id !== p3.id);
      const nextActive = activeId === p3.id ? next[0] ? next[0].id : "" : activeId;
      await saveModelStore(next, nextActive);
      setProfiles(next);
      setActiveId(nextActive);
      if (editing && editing.id === p3.id) setEditing(null);
      setMsg(next.length ? "\u5DF2\u5220\u9664" : "\u5DF2\u5220\u9664\uFF08\u73B0\u5728\u6CA1\u6709\u6A21\u578B\u914D\u7F6E\u4E86\uFF09");
    };
    const useProfile = async (p3) => {
      await saveModelStore(profiles, p3.id);
      setActiveId(p3.id);
      setMsg(`\u5F53\u524D\u4F7F\u7528\uFF1A${p3.name}`);
    };
    const refreshModels = async () => {
      if (busy || !editing) return;
      setBusy(true);
      setMsg("");
      const r3 = await listModels(editing);
      setBusy(false);
      if (r3.ok) {
        setModels(r3.models || []);
        setMsg(`\u8FDE\u63A5\u6210\u529F\uFF0C\u53D1\u73B0 ${(r3.models || []).length} \u4E2A\u6A21\u578B${(r3.models || []).length ? "\uFF0C\u70B9\u4E0B\u9762\u7684\u6A21\u578B\u540D\u53EF\u586B\u5165" : ""}`);
      } else {
        setMsg("\u83B7\u53D6\u6A21\u578B\u5217\u8868\u5931\u8D25\uFF1A" + r3.error);
      }
    };
    const saveScripts = async (next) => {
      setScripts(next);
      try {
        await chrome.storage.local.set({ pageScripts: next });
      } catch {
      }
    };
    const toggleScript = async (s3) => {
      await saveScripts(scripts.map((x2) => x2.id === s3.id ? { ...x2, enabled: x2.enabled === false } : x2));
    };
    const removeScript = async (s3) => {
      await saveScripts(scripts.filter((x2) => x2.id !== s3.id));
    };
    const saveSkills = async (next) => {
      setSkills(next);
      try {
        await chrome.storage.local.set({ [SKILLS_STORAGE_KEY]: next });
      } catch {
      }
    };
    const startAddSkill = () => {
      setSkillEditing({ ...EMPTY_SKILL, id: uid("sk") });
      setSkillIsNew(true);
      setSkillMsg("");
    };
    const startEditSkill = (s3) => {
      setSkillEditing({
        id: s3.id,
        name: s3.name,
        description: s3.description || "",
        host: s3.host || "",
        pathRegex: s3.pathRegex || "",
        content: s3.content || "",
        code: s3.code || "",
        enabled: s3.enabled !== false
      });
      setSkillIsNew(false);
      setSkillMsg("");
    };
    const updSkill = (patch) => setSkillEditing((cur) => cur ? { ...cur, ...patch } : cur);
    const saveSkillEditing = async () => {
      const d3 = skillEditing;
      if (!d3) return;
      if (!d3.name.trim()) {
        setSkillMsg("\u6280\u80FD\u540D\u79F0\u4E0D\u80FD\u4E3A\u7A7A");
        return;
      }
      if (!d3.description.trim()) {
        setSkillMsg("\u4E00\u53E5\u8BDD\u8BF4\u660E\u4E0D\u80FD\u4E3A\u7A7A\uFF08\u5199\u6E05\u4EC0\u4E48\u65F6\u5019\u8BE5\u7528\u8FD9\u4E2A\u6280\u80FD\uFF09");
        return;
      }
      if (!d3.content.trim()) {
        setSkillMsg("\u6280\u80FD\u6B63\u6587\u4E0D\u80FD\u4E3A\u7A7A");
        return;
      }
      const rawHost = d3.host.trim();
      const host = rawHost ? normalizeHost(rawHost) : "";
      if (rawHost && !host) {
        setSkillMsg("\u9002\u7528\u7AD9\u70B9\u4E3B\u673A\u540D\u65E0\u6548\uFF0C\u4F8B\u5982 www.example.com\uFF08\u7559\u7A7A = \u901A\u7528\u6280\u80FD\uFF09");
        return;
      }
      if (d3.pathRegex.trim()) {
        try {
          new RegExp(d3.pathRegex.trim());
        } catch {
          setSkillMsg("\u8DEF\u5F84\u6B63\u5219\u4E0D\u5408\u6CD5");
          return;
        }
      }
      const now = Date.now();
      const old = skillIsNew ? null : skills.find((s3) => s3.id === d3.id) || null;
      const rec = normalizeSkill({
        id: d3.id || uid("sk"),
        name: d3.name,
        description: d3.description,
        host,
        pathRegex: d3.pathRegex,
        content: d3.content,
        code: d3.code,
        enabled: d3.enabled,
        createdAt: old ? old.createdAt : now,
        updatedAt: now,
        uses: old ? old.uses : void 0,
        lastUsedAt: old ? old.lastUsedAt : void 0
      }, now);
      const next = old ? skills.map((s3) => s3.id === rec.id ? rec : s3) : [rec, ...skills];
      await saveSkills(next);
      setSkillEditing(null);
      setSkillMsg(old ? `\u5DF2\u4FDD\u5B58\u6280\u80FD\u300C${rec.name}\u300D\u2713` : `\u5DF2\u65B0\u5EFA\u6280\u80FD\u300C${rec.name}\u300D\u2713`);
    };
    const removeSkill = async (s3) => {
      await saveSkills(skills.filter((x2) => x2.id !== s3.id));
      if (skillEditing && skillEditing.id === s3.id) setSkillEditing(null);
      setSkillMsg(`\u5DF2\u5220\u9664\u6280\u80FD\u300C${s3.name}\u300D`);
    };
    const toggleSkill = async (s3) => {
      await saveSkills(skills.map((x2) => x2.id === s3.id ? { ...x2, enabled: !(x2.enabled !== false), updatedAt: Date.now() } : x2));
    };
    const exportSkills = () => {
      if (!skills.length) {
        setSkillMsg("\u6280\u80FD\u5E93\u8FD8\u662F\u7A7A\u7684\uFF0C\u6CA1\u6709\u53EF\u5BFC\u51FA\u7684\u6280\u80FD");
        return;
      }
      const payload = { version: 1, exportedAt: (/* @__PURE__ */ new Date()).toISOString(), skills };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const a3 = document.createElement("a");
      const d3 = /* @__PURE__ */ new Date();
      const stamp = `${d3.getFullYear()}${String(d3.getMonth() + 1).padStart(2, "0")}${String(d3.getDate()).padStart(2, "0")}`;
      a3.href = URL.createObjectURL(blob);
      a3.download = `page-insight-skills-${stamp}.json`;
      document.body.appendChild(a3);
      a3.click();
      a3.remove();
      setTimeout(() => URL.revokeObjectURL(a3.href), 1500);
      setSkillMsg(`\u5DF2\u5BFC\u51FA ${skills.length} \u4E2A\u6280\u80FD`);
    };
    const importSkillsFile = async (file) => {
      if (!file) return;
      try {
        const text = await file.text();
        const incoming = parseSkillsImport(text);
        const merged = mergeSkills(skills, incoming);
        await saveSkills(merged.skills);
        setSkillMsg(`\u5DF2\u5BFC\u5165 ${incoming.length} \u4E2A\u6280\u80FD\uFF08\u65B0\u589E ${merged.added}\uFF0C\u66F4\u65B0 ${merged.updated}\uFF09\u2713`);
      } catch (e3) {
        setSkillMsg("\u5BFC\u5165\u5931\u8D25\uFF1A" + String(e3 && e3.message || e3));
      }
    };
    return /* @__PURE__ */ u3("div", { class: "opt-wrap", children: [
      /* @__PURE__ */ u3("h1", { children: "\u9875\u9762\u6D1E\u5BDF \xB7 \u8BBE\u7F6E" }),
      /* @__PURE__ */ u3("p", { class: "opt-desc", children: "\u6A21\u578B\u548C\u9875\u9762\u5C0F\u5DE5\u5177\u90FD\u5728\u8FD9\u91CC\u7BA1\u7406\uFF0C\u914D\u7F6E\u53EA\u4FDD\u5B58\u5728\u672C\u673A\u6D4F\u89C8\u5668\u91CC\u3002\u5BF9\u8BDD\u9876\u90E8\u7684\u4E0B\u62C9\u53EF\u76F4\u63A5\u5207\u6362\u6A21\u578B\u3002" }),
      /* @__PURE__ */ u3("div", { class: "opt-card", children: [
        /* @__PURE__ */ u3("h2", { class: "opt-h2", children: "\u6A21\u578B" }),
        /* @__PURE__ */ u3("p", { class: "opt-hint", children: [
          "\u652F\u6301 OpenAI \u517C\u5BB9\u7684 ",
          /* @__PURE__ */ u3("code", { children: "/chat/completions" }),
          "\uFF08\u5E26 tools / function calling\uFF09\u3002\u672C\u5730 Ollama\u3001LM Studio \u548C\u4E91\u7AEF\u670D\u52A1\u90FD\u8D70\u540C\u4E00\u5957\u914D\u7F6E\u3002"
        ] }),
        !loaded && /* @__PURE__ */ u3("div", { class: "opt-hint", children: "\u8BFB\u53D6\u4E2D\u2026" }),
        loaded && profiles.length === 0 && /* @__PURE__ */ u3("div", { class: "opt-hint", children: "\u8FD8\u6CA1\u6709\u6A21\u578B\u914D\u7F6E\uFF0C\u70B9\u4E0B\u9762\u300C\uFF0B \u6DFB\u52A0\u6A21\u578B\u300D\u3002" }),
        profiles.map((p3) => /* @__PURE__ */ u3("div", { class: `prof-row ${p3.id === activeId ? "on" : ""}`, children: [
          /* @__PURE__ */ u3("div", { class: "prof-main", children: [
            /* @__PURE__ */ u3("div", { class: "prof-name", children: [
              p3.name,
              p3.id === activeId && /* @__PURE__ */ u3("span", { class: "badge badge-on", children: "\u5F53\u524D\u4F7F\u7528" }),
              p3.supportsVision !== false && /* @__PURE__ */ u3("span", { class: "badge", children: "\u652F\u6301\u56FE\u7247" })
            ] }),
            /* @__PURE__ */ u3("div", { class: "prof-meta", children: [
              "\u6A21\u578B\uFF1A",
              p3.model || "\uFF08\u672A\u586B\uFF09",
              " \xB7 \u63A5\u53E3\uFF1A",
              p3.baseUrl || "\uFF08\u672A\u586B\uFF09",
              p3.apiKey ? " \xB7 \u5DF2\u586B Key" : ""
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "prof-actions", children: [
            p3.id !== activeId && /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => void useProfile(p3), children: "\u8BBE\u4E3A\u5F53\u524D" }),
            /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => startEdit(p3), children: "\u7F16\u8F91" }),
            /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => void removeProfile(p3), children: "\u5220\u9664" })
          ] })
        ] })),
        !editing && /* @__PURE__ */ u3("div", { class: "opt-actions", style: "margin-top:10px", children: [
          /* @__PURE__ */ u3("button", { class: "btn btn-primary", onClick: startAdd, children: "\uFF0B \u6DFB\u52A0\u6A21\u578B" }),
          msg && /* @__PURE__ */ u3("span", { class: "opt-msg", children: msg })
        ] }),
        editing && /* @__PURE__ */ u3("div", { class: "prof-editor", children: [
          /* @__PURE__ */ u3("h3", { children: isNew ? "\u6DFB\u52A0\u6A21\u578B" : "\u7F16\u8F91\u6A21\u578B" }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u663E\u793A\u540D\u79F0" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "text",
                value: editing.name,
                placeholder: "\u4F8B\u5982 \u672C\u5730 Qwen / \u4E91\u7AEF DeepSeek",
                onInput: (e3) => upd({ name: e3.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u63A5\u53E3\u5730\u5740\uFF08Base URL\uFF09" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "text",
                value: editing.baseUrl,
                placeholder: "http://localhost:11434/v1",
                onInput: (e3) => upd({ baseUrl: e3.target.value })
              }
            ),
            /* @__PURE__ */ u3("div", { class: "opt-hint", children: [
              "\u672C\u5730\u793A\u4F8B\uFF1A",
              /* @__PURE__ */ u3("button", { class: "link-btn", onClick: () => upd({ baseUrl: "http://localhost:11434/v1" }), children: "Ollama\uFF08:11434/v1\uFF09" }),
              "\xB7",
              /* @__PURE__ */ u3("button", { class: "link-btn", onClick: () => upd({ baseUrl: "http://localhost:1234/v1" }), children: "LM Studio\uFF08:1234/v1\uFF09" })
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u6A21\u578B\u540D\u79F0" }),
            /* @__PURE__ */ u3("div", { class: "opt-inline", children: [
              /* @__PURE__ */ u3(
                "input",
                {
                  type: "text",
                  value: editing.model,
                  placeholder: "\u4F8B\u5982 qwen2.5:7b / deepseek-chat",
                  onInput: (e3) => upd({ model: e3.target.value })
                }
              ),
              /* @__PURE__ */ u3("button", { class: "btn", onClick: () => void refreshModels(), disabled: busy || !editing.baseUrl.trim(), children: busy ? "\u8FDE\u63A5\u4E2D\u2026" : "\u5237\u65B0\u6A21\u578B\u5217\u8868" })
            ] }),
            models.length > 0 && /* @__PURE__ */ u3("div", { class: "model-list", children: models.map((m3) => /* @__PURE__ */ u3("button", { class: `model-chip ${editing.model === m3 ? "on" : ""}`, onClick: () => upd({ model: m3 }), children: m3 })) })
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "API Key\uFF08\u672C\u5730\u6A21\u578B\u901A\u5E38\u7559\u7A7A\uFF09" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "password",
                value: editing.apiKey,
                placeholder: "sk-...",
                onInput: (e3) => upd({ apiKey: e3.target.value })
              }
            ),
            /* @__PURE__ */ u3("div", { class: "opt-hint", children: "\u660E\u6587\u4FDD\u5B58\u5728\u6D4F\u89C8\u5668\u672C\u5730\u5B58\u50A8\uFF08chrome.storage.local\uFF09\uFF0C\u4EC5\u5728\u8BF7\u6C42\u4F60\u914D\u7F6E\u7684\u63A5\u53E3\u65F6\u4F5C\u4E3A Bearer \u5934\u53D1\u9001\u3002" })
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row opt-row-short", children: [
            /* @__PURE__ */ u3("label", { children: "temperature" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "number",
                step: "0.1",
                min: "0",
                max: "1",
                value: String(editing.temperature ?? 0.2),
                onInput: (e3) => upd({ temperature: Number(e3.target.value) })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { class: "opt-check", children: [
              /* @__PURE__ */ u3(
                "input",
                {
                  type: "checkbox",
                  checked: editing.supportsVision !== false,
                  onChange: (e3) => upd({ supportsVision: e3.target.checked })
                }
              ),
              "\u8FD9\u4E2A\u6A21\u578B\u652F\u6301\u56FE\u7247\u8F93\u5165\uFF08\u89C6\u89C9\uFF09"
            ] }),
            /* @__PURE__ */ u3("div", { class: "opt-hint", children: "\u52FE\u9009\u540E\uFF0C\u5BF9\u8BDD\u6846\u91CC\u7C98\u8D34/\u62D6\u5165\u7684\u56FE\u7247\u4F1A\u4F5C\u4E3A\u591A\u6A21\u6001\u6D88\u606F\u53D1\u7ED9\u6A21\u578B\uFF1B\u4E0D\u52FE\u9009\u5219\u56FE\u7247\u4E0D\u4F1A\u53D1\u51FA\uFF08\u4F1A\u9644\u4E00\u53E5\u63D0\u793A\uFF09\u3002" })
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-actions", children: [
            /* @__PURE__ */ u3("button", { class: "btn btn-primary", onClick: () => void saveEditing(), children: "\u4FDD\u5B58" }),
            /* @__PURE__ */ u3("button", { class: "btn", onClick: () => {
              setEditing(null);
              setMsg("");
            }, children: "\u53D6\u6D88" }),
            msg && /* @__PURE__ */ u3("span", { class: "opt-msg", children: msg })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ u3("div", { class: "opt-card", children: [
        /* @__PURE__ */ u3("h2", { class: "opt-h2", children: "\u5DF2\u5B89\u88C5\u7684\u9875\u9762\u5C0F\u5DE5\u5177" }),
        /* @__PURE__ */ u3("p", { class: "opt-hint", children: "\u5728\u5BF9\u8BDD\u6846\u91CC\u8BA9\u6A21\u578B\u201C\u5199\u4E2A\u9875\u9762\u5C0F\u5DE5\u5177\u201D\uFF0C\u8BD5\u8DD1\u901A\u8FC7\u540E\u70B9\u3010\u5B89\u88C5\u5230\u9875\u9762\u3011\u5C31\u4F1A\u51FA\u73B0\u5728\u8FD9\u91CC\u3002\u88C5\u597D\u540E\u6253\u5F00\u5BF9\u5E94\u7AD9\u70B9\u7684\u7F51\u9875\uFF0C\u53F3\u4E0B\u89D2\u4F1A\u81EA\u52A8\u51FA\u73B0\u6309\u94AE\u3002" }),
        scripts.length === 0 && /* @__PURE__ */ u3("div", { class: "opt-hint", children: "\u8FD8\u6CA1\u6709\u5B89\u88C5\u4EFB\u4F55\u5C0F\u5DE5\u5177\u3002" }),
        scripts.map((s3) => /* @__PURE__ */ u3("div", { class: "prof-row", children: [
          /* @__PURE__ */ u3("div", { class: "prof-main", children: [
            /* @__PURE__ */ u3("div", { class: "prof-name", children: [
              s3.name,
              /* @__PURE__ */ u3("span", { class: `badge ${s3.enabled === false ? "" : "badge-on"}`, children: s3.enabled === false ? "\u5DF2\u505C\u7528" : "\u5DF2\u542F\u7528" })
            ] }),
            /* @__PURE__ */ u3("div", { class: "prof-meta", children: [
              "\u7AD9\u70B9\uFF1A",
              s3.host,
              s3.pathRegex ? " \xB7 \u8DEF\u5F84\uFF1A" + s3.pathRegex : " \xB7 \u5168\u7AD9",
              " \xB7 \u6309\u94AE\u300C",
              s3.button,
              "\u300D",
              s3.lastTest && typeof s3.lastTest.count === "number" ? ` \xB7 \u4E0A\u6B21\u8BD5\u8DD1 ${s3.lastTest.count} \u96C6` : ""
            ] }),
            /* @__PURE__ */ u3("details", { children: [
              /* @__PURE__ */ u3("summary", { children: "\u67E5\u770B\u4EE3\u7801" }),
              /* @__PURE__ */ u3("pre", { class: "code-pre", children: s3.code })
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "prof-actions", children: [
            /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => void toggleScript(s3), children: s3.enabled === false ? "\u542F\u7528" : "\u505C\u7528" }),
            /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => void removeScript(s3), children: "\u5220\u9664" })
          ] })
        ] }))
      ] }),
      /* @__PURE__ */ u3("div", { class: "opt-card", children: [
        /* @__PURE__ */ u3("h2", { class: "opt-h2", children: "\u6280\u80FD\u5E93" }),
        /* @__PURE__ */ u3("p", { class: "opt-hint", children: [
          "\u6280\u80FD\u662F SKILL.md \u5F0F\u7684\u7ECF\u9A8C\u6587\u6863\uFF08\u540D\u79F0 + \u4E00\u53E5\u8BDD\u8BF4\u660E\u4F55\u65F6\u7528 + \u6B63\u6587 + \u53EF\u9009\u7684\u5DF2\u9A8C\u8BC1\u811A\u672C\uFF09\u3002\u5BF9\u8BDD\u91CC\u53EA\u628A\u76EE\u5F55\u7ED9\u6A21\u578B\u770B\uFF0C\u547D\u4E2D\u65F6\u6A21\u578B\u81EA\u5DF1\u7528 ",
          /* @__PURE__ */ u3("code", { children: "read_skill" }),
          " \u8BFB\u5168\u6587\u7167\u7740\u505A\uFF1B\u4F60\u4E5F\u53EF\u4EE5\u8BF4\u201C\u628A\u8FD9\u4E2A\u603B\u7ED3\u6210\u6280\u80FD\u201D\u6216\u8BA9\u6A21\u578B\u8C03 ",
          /* @__PURE__ */ u3("code", { children: "create_skill" }),
          " \u65B0\u5EFA\u3002\u70B9\u9875\u9762\u5C0F\u5DE5\u5177\u5361\u7247\u4E0A\u7684\u3010\u5B58\u4E3A\u6280\u80FD\u3011\u4E5F\u4F1A\u5B58\u5230\u8FD9\u91CC\u3002"
        ] }),
        skills.length === 0 && /* @__PURE__ */ u3("div", { class: "opt-hint", children: "\u6280\u80FD\u5E93\u8FD8\u662F\u7A7A\u7684\u3002\u53EF\u4EE5\u5728\u5BF9\u8BDD\u91CC\u8BA9\u6A21\u578B\u603B\u7ED3\uFF0C\u6216\u70B9\u4E0B\u9762\u300C\uFF0B \u65B0\u5EFA\u6280\u80FD\u300D\u3002" }),
        skills.map((s3) => /* @__PURE__ */ u3("div", { class: "prof-row", children: [
          /* @__PURE__ */ u3("div", { class: "prof-main", children: [
            /* @__PURE__ */ u3("div", { class: "prof-name", children: [
              "\u2728 ",
              s3.name,
              /* @__PURE__ */ u3("span", { class: `badge ${s3.enabled === false ? "" : "badge-on"}`, children: s3.enabled === false ? "\u5DF2\u505C\u7528" : "\u5DF2\u542F\u7528" }),
              /* @__PURE__ */ u3("span", { class: "badge", children: s3.host ? "\u7AD9\u70B9\uFF1A" + s3.host : "\u901A\u7528" }),
              s3.code && /* @__PURE__ */ u3("span", { class: "badge", children: "\u5E26\u811A\u672C" }),
              Number(s3.uses) > 0 && /* @__PURE__ */ u3("span", { class: "badge", children: [
                "\u7528\u8FC7 ",
                s3.uses,
                " \u6B21"
              ] })
            ] }),
            /* @__PURE__ */ u3("div", { class: "prof-meta", children: [
              s3.description || "\uFF08\u6CA1\u6709\u4E00\u53E5\u8BDD\u8BF4\u660E\uFF09",
              s3.pathRegex ? " \xB7 \u8DEF\u5F84\uFF1A" + s3.pathRegex : ""
            ] }),
            /* @__PURE__ */ u3("details", { children: [
              /* @__PURE__ */ u3("summary", { children: "\u67E5\u770B\u6280\u80FD\u5168\u6587\uFF08SKILL.md \u9884\u89C8\uFF09" }),
              /* @__PURE__ */ u3("pre", { class: "code-pre skill-pre", children: formatSkillMarkdown(s3) })
            ] })
          ] }),
          /* @__PURE__ */ u3("div", { class: "prof-actions", children: [
            /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => void toggleSkill(s3), children: s3.enabled === false ? "\u542F\u7528" : "\u505C\u7528" }),
            /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => startEditSkill(s3), children: "\u7F16\u8F91" }),
            /* @__PURE__ */ u3("button", { class: "btn btn-sm", onClick: () => void removeSkill(s3), children: "\u5220\u9664" })
          ] })
        ] })),
        /* @__PURE__ */ u3("div", { class: "opt-actions", style: "margin-top:10px", children: [
          /* @__PURE__ */ u3("button", { class: "btn btn-primary", onClick: startAddSkill, children: "\uFF0B \u65B0\u5EFA\u6280\u80FD" }),
          /* @__PURE__ */ u3("button", { class: "btn", onClick: exportSkills, disabled: skills.length === 0, children: "\u5BFC\u51FA JSON" }),
          /* @__PURE__ */ u3(
            "input",
            {
              ref: importInput,
              type: "file",
              accept: ".json,application/json",
              style: "display:none",
              onChange: (e3) => {
                const f4 = e3.target.files?.[0];
                void importSkillsFile(f4);
                e3.target.value = "";
              }
            }
          ),
          /* @__PURE__ */ u3("button", { class: "btn", onClick: () => importInput.current?.click(), children: "\u5BFC\u5165 JSON" }),
          skillMsg && /* @__PURE__ */ u3("span", { class: "opt-msg", children: skillMsg })
        ] }),
        skillEditing && /* @__PURE__ */ u3("div", { class: "prof-editor", children: [
          /* @__PURE__ */ u3("h3", { children: skillIsNew ? "\u65B0\u5EFA\u6280\u80FD" : "\u7F16\u8F91\u6280\u80FD" }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u6280\u80FD\u540D\u79F0" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "text",
                value: skillEditing.name,
                placeholder: "\u4F8B\u5982 \u793A\u4F8B\u7AD9\u70B9-\u9875\u9762\u52A9\u624B",
                onInput: (e3) => updSkill({ name: e3.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u4E00\u53E5\u8BDD\u8BF4\u660E\uFF08\u4EC0\u4E48\u65F6\u5019\u8BE5\u7528\uFF09" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "text",
                value: skillEditing.description,
                placeholder: "\u4F8B\u5982 \u5728\u793A\u4F8B\u7AD9\u70B9\u5217\u8868\u9875\u6279\u91CF\u6574\u7406\u6761\u76EE\u65F6\u4F7F\u7528",
                onInput: (e3) => updSkill({ description: e3.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u9002\u7528\u7AD9\u70B9\u4E3B\u673A\u540D\uFF08\u53EF\u9009\uFF0C\u7559\u7A7A = \u901A\u7528\u6280\u80FD\uFF09" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "text",
                value: skillEditing.host,
                placeholder: "www.example.com",
                onInput: (e3) => updSkill({ host: e3.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u8DEF\u5F84\u6B63\u5219\uFF08\u53EF\u9009\uFF0C\u53EA\u5728 pathname \u5339\u914D\u65F6\u751F\u6548\uFF09" }),
            /* @__PURE__ */ u3(
              "input",
              {
                type: "text",
                value: skillEditing.pathRegex,
                placeholder: "^/list/",
                onInput: (e3) => updSkill({ pathRegex: e3.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u6280\u80FD\u6B63\u6587\uFF08Markdown\uFF1A\u9875\u9762\u89C4\u5F8B\u3001\u6B65\u9AA4\u3001\u6CE8\u610F\u4E8B\u9879\uFF09" }),
            /* @__PURE__ */ u3(
              "textarea",
              {
                class: "skill-textarea",
                rows: 8,
                value: skillEditing.content,
                placeholder: "## \u9875\u9762\u89C4\u5F8B\n...\n## \u6B65\u9AA4\n...",
                onInput: (e3) => updSkill({ content: e3.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-row", children: [
            /* @__PURE__ */ u3("label", { children: "\u9644\u5E26\u811A\u672C\uFF08\u53EF\u9009\uFF1A\u5DF2\u9A8C\u8BC1\u7684\u9875\u9762\u5C0F\u5DE5\u5177 code\uFF0C\u6A21\u578B\u53EF\u76F4\u63A5\u590D\u7528\uFF09" }),
            /* @__PURE__ */ u3(
              "textarea",
              {
                class: "skill-textarea code-textarea",
                rows: 6,
                value: skillEditing.code,
                placeholder: "piScript({ ... });",
                onInput: (e3) => updSkill({ code: e3.target.value })
              }
            )
          ] }),
          /* @__PURE__ */ u3("div", { class: "opt-actions", children: [
            /* @__PURE__ */ u3("button", { class: "btn btn-primary", onClick: () => void saveSkillEditing(), children: "\u4FDD\u5B58\u6280\u80FD" }),
            /* @__PURE__ */ u3("button", { class: "btn", onClick: () => {
              setSkillEditing(null);
              setSkillMsg("");
            }, children: "\u53D6\u6D88" })
          ] })
        ] })
      ] }),
      /* @__PURE__ */ u3("div", { class: "opt-card opt-note", children: [
        /* @__PURE__ */ u3("h3", { children: "\u8BF4\u660E" }),
        /* @__PURE__ */ u3("ul", { children: [
          /* @__PURE__ */ u3("li", { children: "\u5206\u6790\uFF08HTML/CSS/JS \u89E3\u6790\u3001\u8C03\u7528\u94FE\u3001\u5B57\u9762\u91CF\u7D22\u5F15\u3001\u8FD0\u884C\u65F6\u89C2\u6D4B\uFF09\u5168\u90E8\u5728\u672C\u5730\u5B8C\u6210\uFF1B\u53EA\u6709\u201C\u5BF9\u8BDD\u201D\u65F6\u624D\u4F1A\u628A\u95EE\u9898\u3001\u9875\u9762\u6458\u8981\u3001\u5DE5\u5177\u67E5\u5230\u7684\u5C0F\u6BB5\u4EE3\u7801\u4EE5\u53CA\u4F60\u53D1\u7684\u56FE\u7247\u53D1\u7ED9\u4E0A\u9762\u9009\u4E2D\u7684\u6A21\u578B\u63A5\u53E3\u3002" }),
          /* @__PURE__ */ u3("li", { children: "\u6A21\u578B\u9700\u8981\u652F\u6301\u5DE5\u5177\u8C03\u7528\uFF08tool calling / function calling\uFF09\uFF0C\u4F8B\u5982 qwen2.5\u3001llama3.1\u3001deepseek \u7B49\uFF1B\u8981\u53D1\u56FE\u7247\u8FD8\u9700\u8981\u6A21\u578B\u672C\u8EAB\u652F\u6301\u89C6\u89C9\u3002" }),
          /* @__PURE__ */ u3("li", { children: "\u9875\u9762\u5C0F\u5DE5\u5177\u662F\u6A21\u578B\u5199\u7684 JS\uFF08\u8DD1\u5728\u9875\u9762\u4E3B\u4E16\u754C\u91CC\uFF09\uFF0C\u5B89\u88C5\u524D\u4F1A\u5728\u5F53\u524D\u9875\u9762\u8BD5\u8DD1\u4E00\u904D\u5E76\u7ED9\u4F60\u770B\u7ED3\u679C\uFF0C\u4F60\u70B9\u3010\u5B89\u88C5\u5230\u9875\u9762\u3011\u624D\u4F1A\u4FDD\u5B58\u5E76\u6302\u4E0A\u6309\u94AE\uFF1B\u811A\u672C\u53EA\u4FDD\u5B58\u5728\u672C\u673A\uFF0C\u53EF\u5728\u8FD9\u91CC\u505C\u7528\u6216\u5220\u9664\u3002" })
        ] })
      ] })
    ] });
  }
  R(/* @__PURE__ */ u3(Options, {}), document.getElementById("app"));
})();
