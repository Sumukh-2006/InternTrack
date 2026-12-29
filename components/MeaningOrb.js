'use client';

// components/MeaningOrb.js - The home page globe.
// Every dot is a sample role, and roles that are close in meaning tend to sit near each other.
// The positions and matches are real; scripts/build_orb.js works them out with the app's search model.

import React, { useEffect, useRef, useState } from 'react';
import { IconRefresh, IconSearch } from '@tabler/icons-react';
import data from './meaning_orb_data.json';
import styles from './MeaningOrb.module.css';

const { roles, searches } = data;
const RADIUS = 0.4;          // globe radius as a share of the canvas width
const NEXT_SEARCH_MS = 6500; // until the visitor takes over
const DRAW_MS = 900;         // time an arc takes to fly
const MAX_TILT = 1.1;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const ease = (t) => 1 - (1 - t) ** 3;

// Faint, evenly spread specks that make the turning visible.
const SPECKS = Array.from({ length: 420 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 420;
  const r = Math.sqrt(1 - y * y);
  return [r * Math.cos(i * 2.39996), y, r * Math.sin(i * 2.39996)];
});

/** What is being shown: a search, or a role the visitor picked. */
function describe(pick) {
  const item = pick.kind === 'search' ? searches[pick.index] : roles[pick.index];
  return { at: item.at, near: item.near, label: pick.kind === 'search' ? item.text : item.title };
}

/** The turn and tilt that bring the middle of the picked dot and its matches to the front. */
function facing({ at, near }) {
  const mid = [0, 1, 2].map((k) => at[k] * 1.5 + near.reduce((sum, [i]) => sum + roles[i].at[k], 0));
  return { turn: Math.atan2(-mid[0], mid[2]), tilt: clamp(Math.atan2(mid[1], Math.hypot(mid[0], mid[2])), -MAX_TILT, MAX_TILT) };
}

/** Points along a raised path between two places on the globe. */
function arcBetween(a, b) {
  const angle = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
  const lift = 0.1 + 0.2 * angle;
  return Array.from({ length: 41 }, (_, i) => {
    const t = i / 40;
    const [p, q] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
    const h = 1 + lift * Math.sin(Math.PI * t);
    return [0, 1, 2].map((k) => (a[k] * p + b[k] * q) * h);
  });
}

export default function MeaningOrb() {
  const [pick, setPick] = useState({ kind: 'search', index: 0 });
  const [hover, setHover] = useState(null);       // { index, x, y }
  const [touched, setTouched] = useState(false);  // the visitor has taken over
  const canvasRef = useRef(null);
  const orb = useRef(null); // what the drawing loop reads; kept out of React state so a frame never re-renders

  if (!orb.current) {
    const start = facing(describe({ kind: 'search', index: 0 }));
    orb.current = { turn: start.turn - 1.2, tilt: start.tilt, spin: 0, aim: start, light: [-0.35, -0.4], hover: -1, drag: null, shownAt: 0, view: null, wake: () => {} };
  }

  // Turn towards whatever was picked, and fly the arcs again.
  useEffect(() => {
    const o = orb.current;
    o.view = { ...describe(pick), pick };
    o.view.arcs = o.view.near.map(([i]) => arcBetween(o.view.at, roles[i].at));
    o.aim = facing(o.view);
    o.shownAt = performance.now();
    o.wake();
  }, [pick]);

  // Move through the searches until the visitor takes over.
  useEffect(() => {
    if (touched || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(() => {
      if (!document.hidden) setPick((p) => ({ kind: 'search', index: (p.index + 1) % searches.length }));
    }, NEXT_SEARCH_MS);
    return () => clearInterval(timer);
  }, [touched]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const o = orb.current;
    let frame = 0;
    let last = 0;
    let onScreen = true;
    let size = 0;

    const resize = () => {
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      size = canvas.clientWidth;
      canvas.width = Math.round(size * scale);
      canvas.height = Math.round(size * scale);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      o.wake();
    };

    const draw = (now) => {
      const c = size / 2;
      const R = size * RADIUS;
      const [ct, st, cp, sp] = [Math.cos(o.turn), Math.sin(o.turn), Math.cos(o.tilt), Math.sin(o.tilt)];
      const place = ([x, y, z]) => {
        const depth = z * ct - x * st;
        return [c + (x * ct + z * st) * R, c - (y * cp - depth * sp) * R, y * sp + depth * cp];
      };
      const circle = (x, y, r) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); };
      ctx.clearRect(0, 0, size, size);

      // Soft shadow, then the glass ball with a light that follows the pointer.
      const [lx, ly] = [c + o.light[0] * R, c + o.light[1] * R];
      ctx.save();
      ctx.shadowColor = 'rgba(24, 51, 72, 0.3)';
      ctx.shadowBlur = size * 0.07;
      ctx.shadowOffsetY = size * 0.03;
      const body = ctx.createRadialGradient(lx, ly, 0, c, c, R * 1.25);
      body.addColorStop(0, '#7fabc9');
      body.addColorStop(0.4, '#3e6d90');
      body.addColorStop(0.8, '#183348');
      body.addColorStop(1, '#0d1e2b');
      ctx.fillStyle = body;
      circle(c, c, R);
      ctx.fill();
      ctx.restore();
      const shine = ctx.createRadialGradient(lx, ly, 0, lx, ly, R * 0.55);
      shine.addColorStop(0, 'rgba(255, 255, 255, 0.3)');
      shine.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = shine;
      circle(c, c, R);
      ctx.fill();

      // Thin bright edge, strongest on the lit side.
      const rim = ctx.createRadialGradient(c - o.light[0] * R * 0.12, c - o.light[1] * R * 0.12, R * 0.86, c, c, R);
      rim.addColorStop(0, 'rgba(165, 214, 245, 0)');
      rim.addColorStop(1, 'rgba(165, 214, 245, 0.55)');
      ctx.fillStyle = rim;
      circle(c, c, R);
      ctx.fill();

      ctx.fillStyle = '#ffffff';
      for (const s of SPECKS) {
        const [x, y, z] = place(s);
        ctx.globalAlpha = z > 0 ? 0.08 + 0.22 * z : 0.05;
        ctx.fillRect(x - 0.6, y - 0.6, 1.2, 1.2);
      }

      const { at, near, arcs, pick: shown } = o.view;
      const matched = new Map(near.map(([i], rank) => [i, rank]));
      const age = calm.matches ? Infinity : now - o.shownAt;
      const landed = (rank) => age > rank * 180 + DRAW_MS;

      roles.forEach((role, i) => {
        if (matched.has(i) && landed(matched.get(i))) return;
        const [x, y, z] = place(role.at);
        const lit = i === o.hover && z > 0;
        ctx.globalAlpha = z > 0 ? 0.35 + 0.6 * z : 0.12;
        ctx.fillStyle = '#dcebf5';
        circle(x, y, (lit ? 5.5 : 2.4 + 1.2 * Math.max(z, 0)));
        ctx.fill();
        if (lit) {
          ctx.globalAlpha = 0.35;
          circle(x, y, 10);
          ctx.fill();
        }
      });

      // Arcs from the search to its closest roles. The part behind the ball is hidden.
      ctx.lineCap = 'round';
      arcs.forEach((arc, rank) => {
        const grown = ease(clamp((age - rank * 180) / DRAW_MS, 0, 1)) * (arc.length - 1);
        const pts = arc.map(place);
        const seen = ([x, y, z]) => z > 0 || Math.hypot(x - c, y - c) > R;
        ctx.lineWidth = rank === 0 ? 2 : 1.3;
        ctx.globalAlpha = rank === 0 ? 0.95 : 0.65;
        // Outside the ball a white line would vanish on the light page, so it turns blue there.
        const colour = (p) => (!seen(p) ? null : Math.hypot(p[0] - c, p[1] - c) > R ? '#3b6b8f' : '#ffffff');
        let line = null;
        for (let i = 0; i <= grown; i++) {
          const next = colour(pts[i]);
          if (next !== line) {
            if (line) { ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); }
            if (next) { ctx.strokeStyle = next; ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); }
            line = next;
          } else if (line) {
            ctx.lineTo(pts[i][0], pts[i][1]);
          }
        }
        if (line) ctx.stroke();
        if (landed(rank) && !calm.matches) { // a spark keeps travelling along the arc
          const p = pts[Math.floor(((now / 1800 + rank * 0.3) % 1) * (pts.length - 1))];
          if (seen(p)) { ctx.globalAlpha = 1; ctx.fillStyle = '#ff8a7d'; circle(p[0], p[1], 2.4); ctx.fill(); }
        }
      });

      // Numbered matches, in the same order as the list under the globe.
      ctx.font = `600 ${size < 330 ? 10 : 11}px ui-monospace, Menlo, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      near.forEach(([i], rank) => {
        if (!landed(rank)) return;
        const [x, y, z] = place(roles[i].at);
        if (z <= 0) return;
        const pop = calm.matches ? 1 : ease(clamp((age - rank * 180 - DRAW_MS) / 250, 0, 1));
        ctx.globalAlpha = 0.4 + 0.6 * clamp(z * 2, 0, 1);
        ctx.fillStyle = '#ffffff';
        circle(x, y, (i === o.hover ? 11 : 9) * pop);
        ctx.fill();
        ctx.fillStyle = '#183348';
        if (pop > 0.7) ctx.fillText(String(rank + 1), x, y + 0.5);
      });

      // The search itself (red), or the picked role (white ring around red).
      const [x, y, z] = place(at);
      if (z > 0) {
        if (!calm.matches) {
          const ripple = (now / 1600) % 1;
          ctx.globalAlpha = 0.5 * (1 - ripple);
          ctx.fillStyle = '#d92d20';
          circle(x, y, 6 + 14 * ripple);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#ffffff';
        circle(x, y, shown.kind === 'role' ? 9 : 7.5);
        ctx.fill();
        ctx.fillStyle = '#d92d20';
        circle(x, y, 5.5);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const step = (now) => {
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      if (!o.drag) {
        if (o.aim && calm.matches) {
          Object.assign(o, o.aim);
        } else if (o.aim) {
          const pull = 1 - Math.exp(-3.2 * dt);
          const sway = 0.16 * Math.sin((now - o.shownAt) / 2600);
          const gap = o.aim.turn + sway - o.turn;
          o.turn += (gap - Math.PI * 2 * Math.round(gap / (Math.PI * 2))) * pull;
          o.tilt += (o.aim.tilt - o.tilt) * pull;
        } else { // let go after a drag: keep gliding, then drift slowly
          const drift = calm.matches ? 0 : 0.1;
          o.spin = drift + (o.spin - drift) * Math.exp(-1.6 * dt);
          o.turn += o.spin * dt;
        }
      }
      draw(now);
      frame = onScreen && !calm.matches ? requestAnimationFrame(step) : 0;
    };

    o.wake = () => {
      if (frame || !onScreen || !size) return;
      last = performance.now();
      frame = requestAnimationFrame(step);
    };

    const sizes = new ResizeObserver(resize);
    const sight = new IntersectionObserver(([entry]) => {
      onScreen = entry.isIntersecting;
      if (onScreen) o.wake();
    });
    sizes.observe(canvas);
    sight.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      sight.disconnect();
      o.wake = () => {};
    };
  }, []);

  /** The role under the pointer, if there is one on the near side. */
  const roleAt = (event) => {
    const o = orb.current;
    const box = canvasRef.current.getBoundingClientRect();
    const [px, py] = [event.clientX - box.left, event.clientY - box.top];
    const R = box.width * RADIUS;
    const [ct, st, cp, sp] = [Math.cos(o.turn), Math.sin(o.turn), Math.cos(o.tilt), Math.sin(o.tilt)];
    let best = null;
    let reach = event.pointerType === 'mouse' ? 14 : 24;
    roles.forEach(({ at: [x, y, z] }, index) => {
      const depth = z * ct - x * st;
      if (y * sp + depth * cp <= 0.05) return;
      const dx = box.width / 2 + (x * ct + z * st) * R;
      const dy = box.width / 2 - (y * cp - depth * sp) * R;
      const away = Math.hypot(dx - px, dy - py);
      if (away < reach) { reach = away; best = { index, x: dx, y: dy, width: box.width }; }
    });
    return best;
  };

  const showHover = (found) => {
    const o = orb.current;
    if ((found ? found.index : -1) === o.hover) return;
    o.hover = found ? found.index : -1;
    setHover(found);
    o.wake();
  };

  const pickRole = (index) => {
    setTouched(true);
    setPick((p) => ({ kind: 'role', index, lastSearch: p.kind === 'search' ? p.index : p.lastSearch }));
  };

  const onPointerDown = (event) => {
    if (event.button) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    orb.current.drag = { x: event.clientX, y: event.clientY, time: event.timeStamp, moved: 0 };
  };

  const onPointerMove = (event) => {
    const o = orb.current;
    const box = event.currentTarget.getBoundingClientRect();
    if (event.pointerType === 'mouse') {
      const lx = ((event.clientX - box.left) / box.width - 0.5) * 1.3;
      const ly = ((event.clientY - box.top) / box.height - 0.5) * 1.3;
      const shrink = Math.min(1, 0.6 / (Math.hypot(lx, ly) || 1));
      o.light = [lx * shrink, ly * shrink];
    }
    const { drag } = o;
    if (!drag) { showHover(event.pointerType === 'mouse' ? roleAt(event) : null); return; }

    const [dx, dy] = [event.clientX - drag.x, event.clientY - drag.y];
    drag.moved += Math.hypot(dx, dy);
    if (drag.moved < 6) return; // still a click
    const R = box.width * RADIUS;
    if (o.aim) { o.aim = null; setTouched(true); }
    showHover(null);
    o.turn += dx / R;
    o.tilt = clamp(o.tilt + dy / R, -MAX_TILT, MAX_TILT);
    o.spin = clamp(dx / R / Math.max((event.timeStamp - drag.time) / 1000, 0.008), -7, 7);
    Object.assign(drag, { x: event.clientX, y: event.clientY, time: event.timeStamp });
    o.wake();
  };

  const onPointerUp = (event) => {
    const o = orb.current;
    const { drag } = o;
    o.drag = null;
    if (!drag) return;
    if (drag.moved < 6) {
      const found = roleAt(event);
      if (found) { showHover(null); pickRole(found.index); }
    } else if (event.timeStamp - drag.time > 80) {
      o.spin = 0; // held still before letting go
    }
  };

  const nextSearch = () => {
    setTouched(true);
    setPick((p) => {
      const from = p.kind === 'search' ? p.index : p.lastSearch ?? -1;
      return { kind: 'search', index: (from + 1) % searches.length };
    });
  };

  const { label, near } = describe(pick);
  const hovered = hover && roles[hover.index];

  return (
    <div className={styles.wrap}>
      <div className={styles.stage}>
        <canvas
          ref={canvasRef}
          className={styles.globe}
          role="img"
          aria-label={`Globe of ${roles.length} sample internships. Roles with similar meaning tend to sit close together.`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => { orb.current.drag = null; }}
          onPointerLeave={() => { if (!orb.current.drag) showHover(null); }}
        />
        {hovered && (
          <div
            className={styles.tip}
            style={{ left: clamp(hover.x, 100, hover.width - 100), top: hover.y }}
          >
            <strong>{hovered.title}</strong>
            <span>{hovered.company}</span>
          </div>
        )}
      </div>

      <div className={styles.card}>
        <div className={styles.query}>
          <IconSearch size={16} aria-hidden="true" />
          <div aria-live={touched ? 'polite' : 'off'}>
            {pick.kind === 'search' ? <>&ldquo;{label}&rdquo;</> : <>Roles like {label}</>}
          </div>
          <button type="button" onClick={nextSearch} aria-label="Try another search" title="Try another search">
            <IconRefresh size={16} aria-hidden="true" />
          </button>
        </div>
        <ol className={styles.results}>
          {near.map(([i, similarity]) => (
            <li key={i}>
              <button type="button" onClick={() => pickRole(i)}>
                <span className={styles.role}>{roles[i].title}</span>
                <span className={styles.company}>{roles[i].company}</span>
                <span className={styles.score} title="Similarity in meaning, from 0 to 1">{similarity.toFixed(2)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <p className={styles.hint}>Drag to spin. Pick a dot to see similar roles.</p>
    </div>
  );
}
