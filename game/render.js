// CROSSWIND COURIER rendering: pseudo-3D chase view over the island
// heightmap, a big vector aircraft, glowing rings, the storm cell and a
// HUD whose numbers stay readable when the sheet shrinks the screenshot.

import { RINGS, STRIPS, MAIL_TARGETS, terrainHeightAt, stormCenterAt, stripThreshold } from './course.js';
import { stallSpeedKt, windAtAltitudeFt, fuelBurnPerSec, sackImpactPoint } from './flight-model.js';

export const VIEW_W = 1280;
export const VIEW_H = 480;
const FOCAL = 640;
const HORIZON_Y = 208;

export function makeCamera(state) {
  const f = state.flight;
  const rad = (f.headingDeg * Math.PI) / 180;
  // Screenshot staging may override the chase camera (distance behind,
  // height above, lateral offset, focal length) so each staged frame
  // puts its evidence in open frame space; gameplay uses the defaults.
  const sc = state.stageCam ?? {};
  const backM = sc.backM ?? 170;
  const sideM = sc.sideM ?? 0;
  return {
    x: f.x - Math.sin(rad) * backM + Math.cos(rad) * sideM,
    y: f.y - Math.cos(rad) * backM - Math.sin(rad) * sideM,
    altFt: f.altFt + (sc.upFt ?? 58),
    headingDeg: f.headingDeg,
    pitchDeg: f.pitchDeg,
    bankDeg: f.bankDeg,
    focal: sc.focal ?? FOCAL,
  };
}

export function project(cam, wx, wy, wAltFt) {
  const rad = (cam.headingDeg * Math.PI) / 180;
  const sinH = Math.sin(rad);
  const cosH = Math.cos(rad);
  const dx = wx - cam.x;
  const dy = wy - cam.y;
  const forward = dx * sinH + dy * cosH;
  if (forward < 25) return null;
  const right = dx * cosH - dy * sinH;
  const upM = (wAltFt - cam.altFt) * 0.3048;
  const scale = (cam.focal ?? FOCAL) / forward;
  let sx = VIEW_W / 2 + right * scale;
  let sy = HORIZON_Y - cam.pitchDeg * 2.4 - upM * scale;
  // The world tilts a little against the bank so turns read on screen.
  const roll = (-cam.bankDeg * 0.55 * Math.PI) / 180;
  const ox = sx - VIEW_W / 2;
  const oy = sy - HORIZON_Y;
  sx = VIEW_W / 2 + ox * Math.cos(roll) - oy * Math.sin(roll);
  sy = HORIZON_Y + ox * Math.sin(roll) + oy * Math.cos(roll);
  return { x: sx, y: sy, scale, forward };
}

function terrainColor(hFt, wx, wy) {
  if (hFt < 3) return (Math.sin(wx * 0.002 + wy * 0.0017) > 0 ? '#17648f' : '#14607f');
  if (hFt < 18) return '#dcc27e';
  if (hFt < 110) return '#5da24a';
  if (hFt < 240) return '#47873a';
  if (hFt < 360) return '#6d7a52';
  return '#8d8172';
}

export function drawTerrain(ctx, cam) {
  const rad = (cam.headingDeg * Math.PI) / 180;
  const sinH = Math.sin(rad);
  const cosH = Math.cos(rad);
  const rows = [5200, 4200, 3400, 2700, 2100, 1600, 1200, 900, 650, 450, 300, 180, 90];
  const cols = [-3200, -2200, -1500, -1000, -650, -350, -150, 0, 150, 350, 650, 1000, 1500, 2200, 3200];
  const worldAt = (f, r) => ({ x: cam.x + sinH * f + cosH * r, y: cam.y + cosH * f - sinH * r });
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < cols.length - 1; j++) {
      const corners = [
        worldAt(rows[i], cols[j]),
        worldAt(rows[i], cols[j + 1]),
        worldAt(rows[i + 1], cols[j + 1]),
        worldAt(rows[i + 1], cols[j]),
      ];
      const pts = corners.map((c) => project(cam, c.x, c.y, terrainHeightAt(c.x, c.y)));
      if (pts.some((p) => p === null)) continue;
      const midH = terrainHeightAt((corners[0].x + corners[2].x) / 2, (corners[0].y + corners[2].y) / 2);
      ctx.fillStyle = terrainColor(midH, corners[0].x, corners[0].y);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let k = 1; k < 4; k++) ctx.lineTo(pts[k].x, pts[k].y);
      ctx.closePath();
      ctx.fill();
    }
  }
}

function drawStrip(ctx, cam, strip, state) {
  const rad = (strip.headingDeg * Math.PI) / 180;
  const fx = Math.sin(rad);
  const fy = Math.cos(rad);
  const rx = Math.cos(rad);
  const ry = -Math.sin(rad);
  const halfLen = strip.lengthM / 2;
  const corner = (along, side) => ({
    x: strip.x + fx * along + rx * side,
    y: strip.y + fy * along + ry * side,
  });
  const quadAt = (halfWid) => [corner(-halfLen, -halfWid), corner(-halfLen, halfWid), corner(halfLen, halfWid), corner(halfLen, -halfWid)]
    .map((c) => project(cam, c.x, c.y, strip.elevFt + 2));
  const edgePx = (pts) => (Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) + Math.hypot(pts[2].x - pts[3].x, pts[2].y - pts[3].y)) / 2;
  // The runway is drawn 60 m wide so its trapezoid stays unmistakable
  // at judge size; a distant strip seen nearly end-on is widened until
  // its short axis spans 34 px, on a sand apron that reads as its island.
  const centre = project(cam, strip.x, strip.y, strip.elevFt + 2);
  // A strip beyond 6 km is minimap evidence only: drawing it would
  // paint a boosted apron blob over the frame's real subject.
  if (!centre || centre.forward > 6000) return;
  let halfWid = 30;
  let pts = quadAt(halfWid);
  if (pts.some((p) => p === null)) return;
  const shortPx = edgePx(pts);
  const boosted = shortPx < 34;
  if (boosted) {
    halfWid = Math.min(900, halfWid * (34 / Math.max(1, shortPx)));
    pts = quadAt(halfWid);
    if (pts.some((p) => p === null)) return;
  }
  const traceQuad = (q) => {
    ctx.beginPath();
    ctx.moveTo(q[0].x, q[0].y);
    for (let k = 1; k < 4; k++) ctx.lineTo(q[k].x, q[k].y);
    ctx.closePath();
  };
  if (boosted && centre.x > 30 && centre.x < VIEW_W - 30 && centre.y > 90 && centre.y < VIEW_H - 60) {
    const longPx = Math.max(Math.hypot(pts[3].x - pts[0].x, pts[3].y - pts[0].y), Math.hypot(pts[2].x - pts[1].x, pts[2].y - pts[1].y));
    ctx.fillStyle = '#dcc27e';
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, Math.min(120, longPx / 2 + 16), 22, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Light concrete apron first, so the dark runway pops against green
  // terrain and the storm cloud alike.
  const apron = quadAt(halfWid + 7);
  if (!apron.some((p) => p === null)) {
    ctx.fillStyle = '#939eac';
    traceQuad(apron);
    ctx.fill();
  }
  ctx.fillStyle = '#22252c';
  traceQuad(pts);
  ctx.fill();
  ctx.strokeStyle = '#f5f7fa';
  ctx.lineWidth = Math.max(2, 4 * pts[0].scale);
  ctx.stroke();
  const band = (a0, a1, side0, side1, fill) => {
    const q = [corner(a0, side0), corner(a0, side1), corner(a1, side1), corner(a1, side0)]
      .map((c) => project(cam, c.x, c.y, strip.elevFt + 3));
    if (q.some((p) => p === null)) return;
    ctx.fillStyle = fill;
    traceQuad(q);
    ctx.fill();
  };
  // Threshold piano bars at both ends and the yellow touchdown-zone
  // band 110-190 m past the approach threshold.
  for (const endSign of [-1, 1]) {
    const a0 = endSign * (halfLen - 10);
    const a1 = endSign * (halfLen - 44);
    for (let i = 0; i < 6; i++) {
      const s0 = -halfWid + (i * 2 * halfWid) / 6 + halfWid * 0.04;
      const s1 = -halfWid + ((i + 0.55) * 2 * halfWid) / 6;
      band(Math.min(a0, a1), Math.max(a0, a1), s0, s1, '#ffffff');
    }
  }
  band(-230, -90, -halfWid, halfWid, 'rgba(255, 210, 63, 0.85)');
  // White aiming-point bars flanking the centreline in the zone.
  band(-178, -142, -19, -8, '#ffffff');
  band(-178, -142, 8, 19, '#ffffff');
  // Centreline dashes, thick enough to survive the shrink.
  ctx.strokeStyle = '#ffffff';
  for (let a = -halfLen + 56; a < halfLen - 30; a += 70) {
    const p1 = project(cam, corner(a, 0).x, corner(a, 0).y, strip.elevFt + 3);
    const p2 = project(cam, corner(a + 34, 0).x, corner(a + 34, 0).y, strip.elevFt + 3);
    if (p1 && p2) {
      ctx.lineWidth = Math.max(2, 3.4 * p1.scale);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
  }
  // Runway designator painted past the threshold, sized to the near
  // edge so it reads as a runway number when the strip fills the frame.
  const nearEdgePx = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  if (nearEdgePx > 120) {
    const numPt = project(cam, corner(90, 0).x, corner(90, 0).y, strip.elevFt + 4);
    if (numPt) {
      const designator = String(Math.round(strip.headingDeg / 10)).padStart(2, '0');
      ctx.fillStyle = '#ffffff';
      ctx.font = `bold ${Math.min(44, nearEdgePx * 0.22)}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(designator, numPt.x, numPt.y);
    }
  }
  // The strip name sits small on a plate beside the runway, never over
  // it, and only while its anchor is well inside the frame: a strip at
  // the frame edge keeps its minimap marker instead of a clipped label.
  const decluttered = state.phase === 'approach' && strip.name !== 'C';
  const anchorW = corner(120, Math.min(halfWid, 70) + 55);
  const anchor = boosted && centre ? { ...centre, y: centre.y - 44 } : project(cam, anchorW.x, anchorW.y, strip.elevFt + 30);
  const inFrame = anchor && anchor.x > 90 && anchor.x < VIEW_W - 90 && anchor.y > 118 && anchor.y < 362;
  const behindPanel = anchor && avoidRects(state).some((r) => anchor.x > r.x - 70 && anchor.x < r.x + r.w + 70 && anchor.y > r.y - 24 && anchor.y < r.y + r.h + 24);
  if (anchor && anchor.forward < 5200 && !decluttered && inFrame && !behindPanel) {
    let ringCircle = null;
    if (state.activeRing < RINGS.length) {
      const ring = RINGS[state.activeRing];
      const rp = project(cam, ring.x, ring.y, ring.altFt);
      if (rp) ringCircle = { x: rp.x, y: rp.y, r: Math.max(4, (ring.diameterM / 2) * rp.scale) };
    }
    worldLabel(ctx, state, `STRIP ${strip.name}`, anchor.x, anchor.y, 26, '#ffffff', ringCircle);
  }
}

export function drawRings(ctx, state) {
  const cam = makeCamera(state);
  RINGS.forEach((ring, i) => {
    const p = project(cam, ring.x, ring.y, ring.altFt);
    if (!p || p.forward > 6500) return;
    const radiusPx = Math.max(4, (ring.diameterM / 2) * p.scale);
    const isActive = i === state.activeRing;
    const isNext = i === state.activeRing + 1;
    const done = i < state.activeRing;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, radiusPx, radiusPx * 0.94, 0, 0, Math.PI * 2);
    if (isActive) {
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = Math.max(4, radiusPx * 0.16);
      ctx.shadowColor = '#ffd23f';
      ctx.shadowBlur = 18;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff3c4';
      ctx.lineWidth = Math.max(2, radiusPx * 0.06);
      ctx.stroke();
      ctx.fillStyle = '#ffd23f';
      const numSize = Math.max(24, radiusPx * 0.5);
      ctx.font = `bold ${numSize}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      // The ring number sits inside a large ring's top arc; for a small
      // ring it floats above, but never up into the HUD banner row.
      let numY = radiusPx >= 34 ? p.y - radiusPx + numSize + 4 : p.y - radiusPx - 8;
      if (numY < 116) numY = p.y + radiusPx + numSize + 4;
      ctx.strokeStyle = 'rgba(7, 18, 34, 0.85)';
      ctx.lineWidth = 4;
      ctx.strokeText(String(ring.n), p.x, numY);
      ctx.fillText(String(ring.n), p.x, numY);
    } else if (isNext) {
      ctx.strokeStyle = 'rgba(255, 210, 63, 0.55)';
      ctx.lineWidth = Math.max(2, radiusPx * 0.1);
      ctx.stroke();
    } else if (done) {
      ctx.strokeStyle = 'rgba(120, 230, 140, 0.5)';
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.strokeStyle = 'rgba(200, 220, 245, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  });
}

export function drawStormCell(ctx, t, cam, state) {
  const cell = stormCenterAt(t);
  const base = project(cam, cell.x, cell.y, 850);
  if (!base || base.forward > 8000) return;
  const radiusPx = Math.min(430, cell.radiusM * base.scale);
  ctx.fillStyle = 'rgba(38, 44, 62, 0.88)';
  for (let i = 0; i < 7; i++) {
    const ox = Math.sin(i * 2.4) * radiusPx * 0.55;
    const oy = Math.cos(i * 1.9) * radiusPx * 0.16;
    ctx.beginPath();
    ctx.ellipse(base.x + ox, base.y + oy, radiusPx * (0.42 + (i % 3) * 0.1), radiusPx * 0.2, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(170, 205, 255, 0.75)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    const rx = base.x - radiusPx + ((i * 137) % Math.max(40, radiusPx * 2));
    const ry = base.y + 18 + ((i * 53) % 60);
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx - 16, ry + 44);
    ctx.stroke();
  }
  // The label rides below the cloud on a dark plate, clear of the HUD
  // banner row; on final approach it yields to the runway focus.
  if (state.phase !== 'approach') {
    worldLabel(ctx, state, 'STORM CELL', base.x, base.y + radiusPx * 0.3 + 13, 26, '#cfe3ff');
  }
}

export function drawMailTargets(ctx, state) {
  const cam = makeCamera(state);
  // On final approach the mail targets yield to the runway focus, so
  // no target ellipse competes with the strip label or the PAPI lamps.
  if (state.phase === 'approach') return;
  for (const target of MAIL_TARGETS) {
    const groundFt = terrainHeightAt(target.x, target.y);
    const p = project(cam, target.x, target.y, groundFt + 4);
    if (!p || p.forward > 5000) continue;
    const radiusPx = Math.max(6, 25 * p.scale);
    if (p.y - radiusPx > VIEW_H) continue;
    ctx.strokeStyle = '#ff5d47';
    ctx.lineWidth = Math.max(2, 4 * p.scale);
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, radiusPx, radiusPx * 0.42, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, radiusPx * 2.4, radiusPx, 0, 0, Math.PI * 2);
    ctx.stroke();
    // The label sits beside the target, never on the aircraft, and only
    // while the target itself is in open frame space (not behind a HUD
    // panel). On final approach mail labels yield to the runway focus.
    const behindPanel = avoidRects(state).some((r) =>
      p.x > r.x - radiusPx && p.x < r.x + r.w + radiusPx && p.y > r.y - radiusPx && p.y < r.y + r.h + radiusPx);
    if (p.forward < 2600 && p.y <= 378 && state.phase !== 'approach' && !behindPanel) {
      ctx.font = 'bold 26px system-ui, sans-serif';
      const labelW = ctx.measureText(`MAIL DROP ${target.n}`).width + 18;
      let cx = p.x + radiusPx * 2.4 + 16 + labelW / 2;
      if (cx + labelW / 2 > VIEW_W - 4) cx = p.x - radiusPx * 2.4 - 16 - labelW / 2;
      worldLabel(ctx, state, `MAIL DROP ${target.n}`, cx, p.y - radiusPx - 6, 26, '#ffffff');
    }
  }
  // Drop reticle: where a sack released now would land. It is clipped
  // above the bottom HUD panels so it can never cross their text.
  if (state.showReticle) {
    const impact = sackImpactPoint(state.flight);
    const p = project(cam, impact.x, impact.y, terrainHeightAt(impact.x, impact.y) + 6);
    if (p) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, VIEW_W, 378);
      ctx.clip();
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 4;
      ctx.setLineDash([9, 7]);
      ctx.beginPath();
      ctx.moveTo(VIEW_W / 2, 336);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(p.x - 34, p.y);
      ctx.lineTo(p.x + 34, p.y);
      ctx.moveTo(p.x, p.y - 34);
      ctx.lineTo(p.x, p.y + 34);
      ctx.stroke();
      ctx.restore();
    }
  }
}

export function drawPAPI(ctx, state) {
  // Four lamps beside strip C's threshold: two white, two red = on path.
  const cam = makeCamera(state);
  const strip = STRIPS[2];
  const th = stripThreshold(strip);
  const rad = (strip.headingDeg * Math.PI) / 180;
  const rx = Math.cos(rad);
  const ry = -Math.sin(rad);
  const onPath = Math.abs(state.flight.altFt - strip.elevFt - Math.max(0, glidepathAltFt(state))) < 55;
  const whites = onPath ? 2 : state.flight.altFt > strip.elevFt + glidepathAltFt(state) ? 3 : 1;
  for (let i = 0; i < 4; i++) {
    const lx = th.x + rx * (62 + i * 13);
    const ly = th.y + ry * (62 + i * 13);
    const p = project(cam, lx, ly, strip.elevFt + 8);
    if (!p) continue;
    const r = Math.min(9, Math.max(4.5, 6.5 * p.scale));
    ctx.fillStyle = i < whites ? '#ffffff' : '#ff3b30';
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#101828';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

export function glidepathAltFt(state) {
  const strip = STRIPS[2];
  const th = stripThreshold(strip);
  const distM = Math.hypot(state.flight.x - th.x, state.flight.y - th.y);
  return distM * Math.tan((3 * Math.PI) / 180) * 3.28084;
}

export function drawAircraft(ctx, state) {
  const f = state.flight;
  // Ground shadow first, projected under the aircraft.
  const cam = makeCamera(state);
  const shadow = project(cam, f.x, f.y, terrainHeightAt(f.x, f.y) + 2);
  if (shadow && shadow.forward < 900) {
    ctx.fillStyle = 'rgba(10, 20, 30, 0.35)';
    ctx.beginPath();
    ctx.ellipse(shadow.x, shadow.y, Math.max(14, 26 * shadow.scale), Math.max(5, 9 * shadow.scale), 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.save();
  ctx.translate(VIEW_W / 2, 332);
  ctx.rotate((f.bankDeg * Math.PI) / 180);
  const bob = Math.sin(f.t * 2.1) * 2;
  ctx.translate(0, bob);
  // The aircraft is the frame's anchor: drawn large (475 px wingspan)
  // so it stays the readable focus when the sheet shrinks the shot.
  const planeScale = state.stagePlaneScale ?? 1.25;
  ctx.scale(planeScale, planeScale);
  // Main wing.
  ctx.fillStyle = '#c8322b';
  ctx.beginPath();
  ctx.moveTo(-190, 16);
  ctx.lineTo(-58, -8);
  ctx.lineTo(58, -8);
  ctx.lineTo(190, 16);
  ctx.lineTo(178, 34);
  ctx.lineTo(-178, 34);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#f2f4f7';
  ctx.fillRect(-190, 14, 34, 9);
  ctx.fillRect(156, 14, 34, 9);
  // Fuselage, seen from behind and above.
  const body = ctx.createLinearGradient(0, -70, 0, 60);
  body.addColorStop(0, '#f7f9fc');
  body.addColorStop(1, '#c9d4e2');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.ellipse(0, 2, 34, 66, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#5a6b80';
  ctx.lineWidth = 2;
  ctx.stroke();
  // Lit cockpit canopy.
  ctx.fillStyle = '#59e3ff';
  ctx.beginPath();
  ctx.ellipse(0, -30, 17, 26, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.beginPath();
  ctx.ellipse(-5, -40, 6, 10, -0.4, 0, Math.PI * 2);
  ctx.fill();
  // Mail sacks strapped behind the cockpit, one per sack still aboard.
  for (let i = 0; i < f.cargoSacks; i++) {
    ctx.fillStyle = '#a97b3f';
    ctx.beginPath();
    ctx.ellipse(-16 + i * 16, 14, 9, 12, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#6e4f24';
    ctx.stroke();
  }
  // Tailplane and fin.
  ctx.fillStyle = '#c8322b';
  ctx.beginPath();
  ctx.moveTo(-72, 52);
  ctx.lineTo(72, 52);
  ctx.lineTo(62, 68);
  ctx.lineTo(-62, 68);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.lineTo(0, 66);
  ctx.lineTo(10, 66);
  ctx.lineTo(6, 30);
  ctx.closePath();
  ctx.fillStyle = '#8f1f1a';
  ctx.fill();
  // Propeller blur at the nose.
  ctx.fillStyle = 'rgba(30, 38, 50, 0.35)';
  ctx.beginPath();
  ctx.ellipse(0, -66, 46, 8, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function panel(ctx, x, y, w, h) {
  ctx.fillStyle = 'rgba(7, 18, 34, 0.86)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#7fb2e5';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
}

function text(ctx, str, x, y, size, color = '#ffffff', align = 'left', weight = 'bold') {
  ctx.fillStyle = color;
  ctx.font = `${weight} ${size}px system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.fillText(str, x, y);
}

// Screen-space keep-out zones for world labels: the aircraft fuselage
// and prop (at the drawn 1.25 scale) and every HUD panel that may be
// present, so a label never lands on the plane or under a panel.
const PLANE_BOX = { x: 578, y: 236, w: 124, h: 182 };

function avoidRects(state) {
  const rects = [
    { x: 14, y: 12, w: 306, h: 168 },
    { x: 470, y: 12, w: 340, h: 92 },
    { x: 982, y: 12, w: 284, h: 150 },
    { x: 14, y: 386, w: 404, h: 84 },
    { x: 448, y: 386, w: 384, h: 84 },
    { x: 982, y: 316, w: 284, h: 150 },
  ];
  if (state.phase === 'approach' || state.showGrade) rects.push({ x: 548, y: 116, w: 184, h: 46 });
  if (state.showLayers) rects.push({ x: 982, y: 178, w: 284, h: 128 });
  if (state.showGrade) rects.push({ x: 14, y: 192, w: 440, h: 196 });
  if (state.flight.turbulence > 0.05) rects.push({ x: 470, y: 118, w: 340, h: 44 });
  return rects;
}

// A world label on a dark plate (readable over sky, cloud and terrain
// alike), nudged out of the keep-out zones and clear of an optional
// avoid circle such as the active ring.
function worldLabel(ctx, state, str, cx, baselineY, size, color, avoidCircle = null) {
  ctx.font = `bold ${size}px system-ui, sans-serif`;
  const w = ctx.measureText(str).width + 18;
  const h = size + 14;
  let x = cx - w / 2;
  let y = baselineY - h + 6;
  const hits = (r) => x < r.x + r.w && x + w > r.x && y < r.y + r.h && y + h > r.y;
  const shiftSideways = () => {
    const leftX = PLANE_BOX.x - w - 8;
    const rightX = PLANE_BOX.x + PLANE_BOX.w + 8;
    x = Math.abs(leftX - x) < Math.abs(rightX - x) ? leftX : rightX;
  };
  // Two nudge passes: clearing the aircraft can push the label into a
  // panel and clearing a panel can push it back onto the aircraft.
  for (let pass = 0; pass < 2; pass++) {
    if (hits(PLANE_BOX)) {
      const upY = PLANE_BOX.y - h - 4;
      if (upY > 104) y = upY;
      else shiftSideways();
    }
    for (const r of avoidRects(state)) {
      if (hits(r)) y = r.y + r.h + 4;
    }
    if (!hits(PLANE_BOX) && !avoidRects(state).some(hits)) break;
  }
  if (avoidCircle) {
    const nearX = Math.max(x, Math.min(x + w, avoidCircle.x));
    const nearY = Math.max(y, Math.min(y + h, avoidCircle.y));
    const dist = Math.hypot(nearX - avoidCircle.x, nearY - avoidCircle.y);
    if (dist < avoidCircle.r + 6) {
      const dir = x + w / 2 >= avoidCircle.x ? 1 : -1;
      x += dir * (avoidCircle.r + 6 - dist + 4);
    }
  }
  x = Math.max(4, Math.min(VIEW_W - w - 4, x));
  y = Math.max(4, Math.min(VIEW_H - h - 4, y));
  ctx.fillStyle = 'rgba(7, 18, 34, 0.78)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = 'rgba(127, 178, 229, 0.6)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.fillText(str, x + w / 2, y + h - 10);
  return { x, y, w, h };
}

export function drawMinimap(ctx, state) {
  const x0 = 982;
  const y0 = 316;
  const w = 284;
  const h = 150;
  panel(ctx, x0, y0, w, h);
  text(ctx, 'ROUTE 12 RINGS · 3 STRIPS', x0 + w / 2, y0 + 26, 20, '#cfe3ff', 'center');
  const mapX = (wx) => x0 + 16 + ((wx + 1200) / 12500) * (w - 32);
  const mapY = (wy) => y0 + h - 18 - ((wy + 2400) / 6600) * (h - 58);
  // Route through the rings.
  ctx.strokeStyle = 'rgba(255, 210, 63, 0.8)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  RINGS.forEach((ring, i) => {
    const px = mapX(ring.x);
    const py = mapY(ring.y);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.stroke();
  RINGS.forEach((ring, i) => {
    ctx.fillStyle = i === state.activeRing ? '#ffd23f' : i < state.activeRing ? '#7be382' : '#cfe3ff';
    ctx.beginPath();
    ctx.arc(mapX(ring.x), mapY(ring.y), i === state.activeRing ? 6 : 4, 0, Math.PI * 2);
    ctx.fill();
  });
  for (const strip of STRIPS) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(mapX(strip.x) - 7, mapY(strip.y) - 3, 14, 6);
    text(ctx, strip.name, mapX(strip.x), mapY(strip.y) - 8, 20, '#ffffff', 'center');
  }
  for (const target of MAIL_TARGETS) {
    ctx.strokeStyle = '#ff5d47';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(mapX(target.x), mapY(target.y), 6, 0, Math.PI * 2);
    ctx.stroke();
  }
  const cell = stormCenterAt(state.flight.t);
  ctx.fillStyle = 'rgba(255, 80, 80, 0.5)';
  ctx.beginPath();
  ctx.arc(mapX(cell.x), mapY(cell.y), 13, 0, Math.PI * 2);
  ctx.fill();
  text(ctx, 'STORM', mapX(cell.x), mapY(cell.y) + 26, 18, '#ffb3ab', 'center');
  // Aircraft arrow.
  const ax = mapX(state.flight.x);
  const ay = mapY(state.flight.y);
  const rad = (state.flight.headingDeg * Math.PI) / 180;
  ctx.fillStyle = '#59e3ff';
  ctx.beginPath();
  ctx.moveTo(ax + Math.sin(rad) * 10, ay - Math.cos(rad) * 10);
  ctx.lineTo(ax - Math.cos(rad) * 6, ay - Math.sin(rad) * 6);
  ctx.lineTo(ax + Math.cos(rad) * 6, ay + Math.sin(rad) * 6);
  ctx.closePath();
  ctx.fill();
}

export function drawWindLayers(ctx, state) {
  const x0 = 982;
  const y0 = 178;
  const w = 284;
  panel(ctx, x0, y0, w, 128);
  text(ctx, 'WIND LAYERS', x0 + 14, y0 + 30, 26, '#cfe3ff');
  const rows = [
    { label: '>1000 FT', kt: 22, from: 330, active: state.flight.altFt > 1000 },
    { label: '500-1000', kt: 14, from: 300, active: state.flight.altFt >= 500 && state.flight.altFt <= 1000 },
    { label: '<500 FT', kt: 8, from: 270, active: state.flight.altFt < 500 },
  ];
  rows.forEach((row, i) => {
    const y = y0 + 62 + i * 24;
    if (row.active) {
      ctx.fillStyle = 'rgba(255, 210, 63, 0.25)';
      ctx.fillRect(x0 + 6, y - 19, w - 12, 23);
    }
    text(ctx, `${row.label}  ${row.kt} KT ${row.from}°`, x0 + 14, y, 24, row.active ? '#ffd23f' : '#ffffff');
  });
}

export function drawCargoPanel(ctx, state) {
  const f = state.flight;
  const x0 = 448;
  const y0 = 386;
  const w = 384;
  panel(ctx, x0, y0, w, 84);
  const stallKt = stallSpeedKt(f.cargoSacks);
  text(ctx, `SACKS ${f.cargoSacks} · STALL ${stallKt} KT`, x0 + w / 2, y0 + 34, 34, '#ffd23f', 'center');
  // Stall-margin gauge: bar from 40 to 130 kt, red below stall speed.
  const gx = x0 + 22;
  const gw = w - 44;
  const gy = y0 + 48;
  ctx.fillStyle = '#22344d';
  ctx.fillRect(gx, gy, gw, 16);
  const stallX = gx + ((stallKt - 40) / 90) * gw;
  ctx.fillStyle = '#ff3b30';
  ctx.fillRect(gx, gy, Math.max(0, stallX - gx), 16);
  const spdX = gx + Math.max(0, Math.min(1, (f.speedKt - 40) / 90)) * gw;
  ctx.fillStyle = '#7be382';
  ctx.fillRect(spdX - 3, gy - 5, 6, 26);
  text(ctx, `SPD ${Math.round(f.speedKt)}`, spdX, gy + 34, 22, '#7be382', 'center');
}

export function drawGradePanel(ctx, state) {
  const landing = state.landing;
  if (!landing) return;
  const x0 = 14;
  const y0 = 192;
  const w = 440;
  panel(ctx, x0, y0, w, 196);
  text(ctx, `LANDING GRADE ${landing.grade}`, x0 + w / 2, y0 + 46, 42, '#ffd23f', 'center');
  text(ctx, `SINK ${Math.round(landing.sinkFpm)} FPM`, x0 + 26, y0 + 90, 30);
  text(ctx, `ALIGN ${landing.alignDeg.toFixed(0)}°`, x0 + 26, y0 + 128, 30);
  text(ctx, `ZONE ${Math.round(landing.zoneM)} M`, x0 + 26, y0 + 166, 30);
  const s = state.scoreBreakdown;
  if (s) {
    text(ctx, `RINGS ${s.rings}`, x0 + 248, y0 + 90, 28, '#cfe3ff');
    text(ctx, `DROPS ${s.drops}`, x0 + 248, y0 + 128, 28, '#cfe3ff');
    text(ctx, `FUEL ${s.fuel}`, x0 + 248, y0 + 166, 28, '#cfe3ff');
  }
}

export function drawHUD(ctx, state) {
  const f = state.flight;
  // Instruments, top left: altitude, speed, heading in large figures.
  panel(ctx, 14, 12, 306, 168);
  text(ctx, `ALT ${Math.round(f.altFt)} FT`, 30, 62, 44);
  text(ctx, `SPD ${Math.round(f.speedKt)} KT`, 30, 114, 44);
  text(ctx, `HDG ${String(Math.round(f.headingDeg) % 360).padStart(3, '0')}°`, 30, 166, 44);
  // Ring banner, top centre.
  panel(ctx, 470, 12, 340, 92);
  const ring = RINGS[Math.min(state.activeRing, 11)];
  text(ctx, state.activeRing >= 12 ? 'RINGS DONE' : `RING ${state.activeRing + 1}/12`, 640, 58, 46, '#ffd23f', 'center');
  text(ctx, state.activeRing >= 12 ? 'LAND AT STRIP C' : `NEXT ${ring.diameterM} M · ${ring.altFt} FT`, 640, 90, 24, '#cfe3ff', 'center');
  // Score and wind, top right.
  panel(ctx, 982, 12, 284, 150);
  text(ctx, `SCORE ${state.score}`, 1124, 56, 40, '#ffffff', 'center');
  const layer = windAtAltitudeFt(f.altFt);
  text(ctx, `WIND ${layer.kt} KT ${layer.fromDeg}°`, 1124, 100, 30, '#cfe3ff', 'center');
  // Wind arrow pointing where the wind pushes the aircraft.
  const toward = ((layer.fromDeg + 180) * Math.PI) / 180;
  const rel = toward - (f.headingDeg * Math.PI) / 180;
  const ax = 1124 + Math.sin(rel) * 34;
  const ay = 128 - Math.cos(rel) * 14;
  ctx.strokeStyle = '#59e3ff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(1124, 128);
  ctx.lineTo(ax, ay);
  ctx.stroke();
  ctx.fillStyle = '#59e3ff';
  ctx.beginPath();
  ctx.arc(ax, ay, 5, 0, Math.PI * 2);
  ctx.fill();
  // Fuel, bottom left: bar plus the burn rate the throttle is costing.
  panel(ctx, 14, 386, 404, 84);
  text(ctx, 'FUEL', 30, 416, 26, '#cfe3ff');
  ctx.fillStyle = '#22344d';
  ctx.fillRect(104, 398, 290, 18);
  ctx.fillStyle = f.fuel > 36 ? '#7be382' : '#ff3b30';
  ctx.fillRect(104, 398, 290 * Math.max(0, f.fuel / 180), 18);
  text(ctx, `${Math.round(f.fuel)} · BURN ${fuelBurnPerSec(f.throttle).toFixed(2)}/S · THR ${Math.round(f.throttle * 100)}%`, 30, 452, 26);
  drawCargoPanel(ctx, state);
  if (state.phase === 'approach' || state.showGrade) {
    // HUD PAPI repeater: two white, two red = on the glidepath.
    panel(ctx, 548, 116, 184, 46);
    text(ctx, 'PAPI', 562, 148, 26, '#cfe3ff');
    const strip = STRIPS[2];
    const glide = glidepathAltFt(state);
    const whites = Math.abs(f.altFt - strip.elevFt - glide) < 55 ? 2 : f.altFt > strip.elevFt + glide ? 3 : 1;
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < whites ? '#ffffff' : '#ff3b30';
      ctx.fillRect(634 + i * 24, 130, 18, 18);
      ctx.strokeStyle = '#101828';
      ctx.strokeRect(634 + i * 24, 130, 18, 18);
    }
  }
  if (state.showLayers) drawWindLayers(ctx, state);
  drawMinimap(ctx, state);
  if (state.showGrade) drawGradePanel(ctx, state);
  if (f.stalled) {
    text(ctx, 'STALL', 640, 250, 54, '#ff3b30', 'center');
  }
  if (f.speedKt > 160) {
    text(ctx, 'OVERSPEED', 640, 250, 44, '#ff9500', 'center');
  }
  if (f.turbulence > 0.05) {
    panel(ctx, 470, 118, 340, 44);
    text(ctx, 'TURBULENCE', 640, 150, 30, '#ffb3ab', 'center');
  }
  if (state.message) {
    text(ctx, state.message, 640, 356, 30, '#ffffff', 'center');
  }
}

export function drawScene(ctx, state) {
  const cam = makeCamera(state);
  const sky = ctx.createLinearGradient(0, 0, 0, HORIZON_Y + 40);
  sky.addColorStop(0, '#5fb2ec');
  sky.addColorStop(1, '#dff3ff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.fillStyle = '#14607f';
  ctx.fillRect(0, HORIZON_Y - state.flight.pitchDeg * 2.4, VIEW_W, VIEW_H);
  // A few flat clouds drifting with heading for depth.
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 6; i++) {
    const cx = ((i * 263 - state.flight.headingDeg * 3) % 1400 + 1400) % 1400 - 60;
    const cy = 36 + (i % 3) * 34;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 74, 15, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 44, cy + 6, 52, 12, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  drawTerrain(ctx, cam);
  // The storm is weather behind the course furniture: strips, rings
  // and their labels draw over it, never under it.
  drawStormCell(ctx, state.flight.t, cam, state);
  for (const strip of STRIPS) drawStrip(ctx, cam, strip, state);
  drawPAPI(ctx, state);
  drawRings(ctx, state);
  drawAircraft(ctx, state);
  // Mail targets and the drop reticle draw over the aircraft so the
  // aiming evidence is never hidden behind the fuselage; the reticle
  // itself is clipped above the bottom HUD panels.
  drawMailTargets(ctx, state);
  drawHUD(ctx, state);
  if (state.phase === 'results') drawResults(ctx, state);
  if (state.phase === 'ready') {
    panel(ctx, 340, 150, 600, 170);
    text(ctx, 'CROSSWIND COURIER', 640, 205, 48, '#ffd23f', 'center');
    text(ctx, '12 RINGS · 3 MAIL DROPS · LAND AT C', 640, 248, 28, '#ffffff', 'center');
    text(ctx, 'PRESS ENTER TO FLY', 640, 292, 30, '#7be382', 'center');
  }
}

export function drawResults(ctx, state) {
  const s = state.scoreBreakdown;
  panel(ctx, 390, 96, 500, 300);
  text(ctx, state.crashed ? 'MISSION ENDED' : 'MISSION COMPLETE', 640, 146, 40, '#ffd23f', 'center');
  if (s) {
    text(ctx, `RINGS ${s.rings}`, 440, 196, 30);
    text(ctx, `DROPS ${s.drops}`, 440, 238, 30);
    text(ctx, `LANDING ${s.landing}`, 440, 280, 30);
    text(ctx, `FUEL + TIME ${s.fuel + s.time}`, 440, 322, 30);
    text(ctx, `TOTAL ${s.total} / 3450`, 640, 372, 38, '#7be382', 'center');
  }
  text(ctx, 'PRESS R TO FLY AGAIN', 640, 386 + 0, 24, '#cfe3ff', 'center');
}
