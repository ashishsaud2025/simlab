const Kit = (() => {
  'use strict';
  const TAU = Math.PI * 2;

  const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
  const lerp = (a, b, t) => a + (b - a) * t;

  const EASES = {
    linear: t => t,
    in: t => t * t * t,
    out: t => 1 - (1 - t) ** 3,
    inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
    back: t => { const c = 1.70158; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; },
    sine: t => 0.5 - 0.5 * Math.cos(Math.PI * t)
  };

  function anim(motion, duration = 0.45, delay = 0, ease = 'out') {
    if (!motion || motion.reducedMotion) return 1;
    const t = (motion.t - delay) / Math.max(0.001, duration);
    return EASES[ease](clamp(t));
  }

  function stagger(motion, index, { duration = 0.4, delay = 0, gap = 0.07, ease = 'out' } = {}) {
    return anim(motion, duration, delay + index * gap, ease);
  }

  function breathe(t, period = 2.4, offset = 0) {
    return 0.5 + 0.5 * Math.sin((t / period + offset) * TAU);
  }

  function phase(t, period = 2.4, offset = 0) {
    const x = (t / period + offset) % 1;
    return x < 0 ? x + 1 : x;
  }

  function parseColor(c) {
    const s = String(c || '').trim();
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length === 3 || h.length === 4) h = [...h].map(x => x + x).join('');
      const n = parseInt(h.slice(0, 6), 16);
      if (Number.isFinite(n)) {
        return [(n >> 16) & 255, (n >> 8) & 255, n & 255, h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
      }
    }
    const m = s.match(/^rgba?\(([^)]+)\)$/i);
    if (m) {
      const p = m[1].split(/[,\s/]+/).filter(Boolean).map(Number);
      if (p.length >= 3) return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
    }
    return null;
  }

  function alpha(color, a) {
    const c = parseColor(color);
    return c ? `rgba(${c[0]},${c[1]},${c[2]},${clamp(a) * c[3]})` : color;
  }

  function mix(a, b, t) {
    const p = parseColor(a), q = parseColor(b);
    if (!p || !q) return a;
    const k = clamp(t);
    return `rgb(${Math.round(lerp(p[0], q[0], k))},${Math.round(lerp(p[1], q[1], k))},${Math.round(lerp(p[2], q[2], k))})`;
  }

  function curvePoint(from, to, t) {
    const dx = to.x - from.x, dy = to.y - from.y;
    const c1x = from.x + dx * 0.55, c1y = from.y;
    const c2x = to.x - dx * 0.55, c2y = to.y;
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: a * from.x + b * c1x + c * c2x + d * to.x, y: a * from.y + b * c1y + c * c2y + d * to.y };
  }

  function pen(ctx, view, motion) {
    const W = 1000, H = 625;
    const scale = Math.min(view.w / W, view.h / H);
    const ox = (view.w - W * scale) / 2, oy = (view.h - H * scale) / 2;
    const c = name => view.color(name) || '#7f8c8d';
    const sans = c('sans') || 'sans-serif';
    const mono = c('mono') || 'monospace';

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    function fontOf(o) {
      return `${o.italic ? 'italic ' : ''}${o.weight || 500} ${o.size || 18}px ${o.mono ? mono : sans}`;
    }

    function measure(txt, o = {}) {
      ctx.save();
      ctx.font = fontOf(o);
      if (o.tracking && 'letterSpacing' in ctx) ctx.letterSpacing = o.tracking + 'px';
      const w = ctx.measureText(String(txt)).width;
      ctx.restore();
      return w;
    }

    function text(txt, x, y, o = {}) {
      const a = o.alpha == null ? 1 : o.alpha;
      if (a <= 0.001) return;
      ctx.save();
      ctx.globalAlpha *= clamp(a);
      ctx.font = fontOf(o);
      ctx.textAlign = o.align || 'left';
      ctx.textBaseline = o.baseline || 'middle';
      ctx.fillStyle = o.color || c('ink');
      if (o.tracking && 'letterSpacing' in ctx) ctx.letterSpacing = o.tracking + 'px';
      if (o.glow) { ctx.shadowColor = alpha(o.glow, 0.7); ctx.shadowBlur = o.glowBlur || 14; }
      ctx.fillText(String(txt), x, y);
      ctx.restore();
    }

    function rrect(x, y, w, h, r) {
      const q = Math.max(0, Math.min(r, w / 2, h / 2));
      ctx.beginPath();
      ctx.moveTo(x + q, y);
      ctx.arcTo(x + w, y, x + w, y + h, q);
      ctx.arcTo(x + w, y + h, x, y + h, q);
      ctx.arcTo(x, y + h, x, y, q);
      ctx.arcTo(x, y, x + w, y, q);
      ctx.closePath();
    }

    function card(x, y, w, h, o = {}) {
      const a = o.alpha == null ? 1 : o.alpha;
      if (a <= 0.001 || w <= 0 || h <= 0) return;
      ctx.save();
      ctx.globalAlpha *= clamp(a);
      rrect(x, y, w, h, o.r == null ? 18 : o.r);
      if (o.fill) {
        if (o.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.22)'; ctx.shadowBlur = o.shadow === true ? 22 : o.shadow; ctx.shadowOffsetY = 4; }
        if (o.glow) { ctx.shadowColor = alpha(o.glow, 0.55); ctx.shadowBlur = o.glowBlur || 26; ctx.shadowOffsetY = 0; }
        ctx.fillStyle = o.fill;
        ctx.fill();
        ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      }
      if (o.stroke) {
        if (o.glow) { ctx.shadowColor = alpha(o.glow, 0.5); ctx.shadowBlur = o.glowBlur || 26; }
        ctx.strokeStyle = o.stroke;
        ctx.lineWidth = o.lineWidth || 2;
        ctx.stroke();
      }
      ctx.restore();
    }

    function circle(x, y, r, o = {}) {
      const a = o.alpha == null ? 1 : o.alpha;
      if (a <= 0.001 || r <= 0) return;
      ctx.save();
      ctx.globalAlpha *= clamp(a);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      if (o.fill) {
        if (o.shadow) { ctx.shadowColor = 'rgba(0,0,0,0.25)'; ctx.shadowBlur = o.shadow === true ? 14 : o.shadow; ctx.shadowOffsetY = 3; }
        if (o.glow) { ctx.shadowColor = alpha(o.glow, 0.6); ctx.shadowBlur = o.glowBlur || 20; ctx.shadowOffsetY = 0; }
        ctx.fillStyle = o.fill;
        ctx.fill();
        ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      }
      if (o.stroke) {
        if (o.glow) { ctx.shadowColor = alpha(o.glow, 0.55); ctx.shadowBlur = o.glowBlur || 20; }
        ctx.strokeStyle = o.stroke;
        ctx.lineWidth = o.lineWidth || 3;
        ctx.stroke();
      }
      ctx.restore();
    }

    function stroked(o, width, alphaValue, glowColor, drawPath) {
      ctx.save();
      ctx.globalAlpha *= clamp(alphaValue == null ? 1 : alphaValue);
      ctx.strokeStyle = o.color || c('ink');
      ctx.lineWidth = width;
      if (o.dash) {
        ctx.setLineDash(o.dash);
        ctx.lineDashOffset = o.phase || 0;
      }
      if (glowColor || o.glow) { ctx.shadowColor = alpha(glowColor || o.glow, 0.55); ctx.shadowBlur = o.glowBlur || 14; }
      drawPath();
      ctx.stroke();
      ctx.restore();
    }

    function arrowHead(x, y, angle, size, color, a) {
      ctx.save();
      ctx.globalAlpha *= clamp(a == null ? 1 : a);
      ctx.fillStyle = color;
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-size, -size * 0.52);
      ctx.lineTo(-size * 0.72, 0);
      ctx.lineTo(-size, size * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    function line(x1, y1, x2, y2, o = {}) {
      const p = o.progress == null ? 1 : clamp(o.progress);
      if (p <= 0.001) return;
      const ex = lerp(x1, x2, p), ey = lerp(y1, y2, p);
      stroked(o, o.width || 2, o.alpha, null, () => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(ex, ey);
      });
    }

    function arrow(x1, y1, x2, y2, o = {}) {
      const p = o.progress == null ? 1 : clamp(o.progress);
      if (p <= 0.001) return;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const size = o.headSize || 13;
      const ex = lerp(x1, x2, p), ey = lerp(y1, y2, p);
      const stop = p >= 0.999 ? size * 0.7 : 0;
      stroked(o, o.width || 2, o.alpha, null, () => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(ex - Math.cos(angle) * stop, ey - Math.sin(angle) * stop);
      });
      if (p >= 0.999) arrowHead(x2, y2, angle, size, o.color || c('ink'), o.alpha == null ? 1 : o.alpha);
    }

    function curve(from, to, o = {}) {
      const p = o.progress == null ? 1 : clamp(o.progress);
      if (p <= 0.001) return;
      const n = o.samples || 36;
      const pts = [];
      for (let i = 0; i <= n; i++) pts.push(curvePoint(from, to, (i / n) * p));
      stroked(o, o.width || 4, o.alpha, null, () => {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
      });
      if (o.head && p >= 0.999) {
        const a = pts[pts.length - 2] || from, b = pts[pts.length - 1] || to;
        arrowHead(b.x, b.y, Math.atan2(b.y - a.y, b.x - a.x), o.headSize || 13, o.color || c('ink'), o.alpha == null ? 1 : o.alpha);
      }
    }

    function pill(label, x, y, o = {}) {
      const txt = String(label);
      const size = o.size || 17;
      const weight = o.weight || 700;
      const tw = measure(txt, { size, weight, mono: o.mono, tracking: o.tracking });
      const w = tw + (o.padX == null ? 16 : o.padX) * 2;
      const h = o.h || 36;
      const left = o.align === 'left' ? x : x - w / 2;
      const top = y - h / 2;
      const box = { x: left, y: top, w, h, cx: left + w / 2, cy: y };
      const a = o.alpha == null ? 1 : o.alpha;
      if (a <= 0.001) return box;
      const s = o.scale == null ? 1 : o.scale;
      ctx.save();
      ctx.translate(box.cx, box.cy);
      ctx.scale(s, s);
      ctx.translate(-box.cx, -box.cy);
      card(left, top, w, h, {
        r: o.r == null ? h / 2 : o.r, fill: o.fill, stroke: o.stroke,
        lineWidth: o.lineWidth || 2.5, alpha: a, glow: o.glow, glowBlur: o.glowBlur, shadow: o.shadow
      });
      text(txt, box.cx, y + 1, {
        size, weight, mono: o.mono, tracking: o.tracking,
        color: o.color || c('ink'), align: 'center', alpha: a
      });
      ctx.restore();
      return box;
    }

    function dotGrid(x, y, w, h, o = {}) {
      const gap = o.gap || 26, r = o.r || 1.1;
      const a = o.alpha == null ? 1 : o.alpha;
      if (a <= 0.001) return;
      ctx.save();
      ctx.globalAlpha *= clamp(a);
      ctx.fillStyle = o.color || c('line');
      for (let gy = y + gap / 2; gy < y + h; gy += gap) {
        for (let gx = x + gap / 2; gx < x + w; gx += gap) {
          ctx.beginPath();
          ctx.arc(gx, gy, r, 0, TAU);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    return {
      W, H, ctx, view, motion,
      c, alpha,
      text, measure, card, circle, line, arrow, curve, pill, dotGrid,
      restore() { ctx.restore(); }
    };
  }

  return {
    pen, anim, stagger, breathe, phase, clamp, lerp, alpha, mix, curvePoint, parseColor, EASES
  };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = Kit;
