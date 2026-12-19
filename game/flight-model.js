// CROSSWIND COURIER flight model: stall by cargo, three wind layers with
// gusts, a moving storm cell, throttle-driven fuel burn. Pure functions of
// state — no DOM — so the node autopilot check can import this file.

import { stormCenterAt } from './course.js';

export const KT_TO_MS = 0.514444;
export const FUEL_CAPACITY = 180;

export function stallSpeedKt(cargoSacks) {
  return 52 + 4 * cargoSacks;
}

export function windAtAltitudeFt(ft) {
  if (ft < 500) return { kt: 8, fromDeg: 270 };
  if (ft <= 1000) return { kt: 14, fromDeg: 300 };
  return { kt: 22, fromDeg: 330 };
}

export function gustKt(t) {
  return 3.4 * Math.sin(t * 0.9) + 1.6 * Math.sin(t * 2.27 + 0.8);
}

export function fuelBurnPerSec(throttle) {
  return 0.18 + 0.5 * Math.pow(throttle, 1.6);
}

export function stormDragAt(pos) {
  const cell = stormCenterAt(pos.t ?? 0);
  const dx = pos.x - cell.x;
  const dy = pos.y - cell.y;
  const dist = Math.hypot(dx, dy);
  if (dist >= cell.radiusM) return { drag: 0, turbulence: 0, inside: false };
  const k = 1 - dist / cell.radiusM;
  return { drag: 0.22 * k, turbulence: k, inside: true };
}

export function windVectorKt(ft, t) {
  const layer = windAtAltitudeFt(ft);
  const speed = Math.max(0, layer.kt + gustKt(t));
  const towardRad = ((layer.fromDeg + 180) * Math.PI) / 180;
  return { vxKt: Math.sin(towardRad) * speed, vyKt: Math.cos(towardRad) * speed, kt: speed, fromDeg: layer.fromDeg };
}

export function newFlightState(start) {
  return {
    t: 0,
    x: start.x,
    y: start.y,
    altFt: start.altFt,
    headingDeg: start.headingDeg,
    speedKt: start.speedKt ?? 0,
    pitchDeg: 0,
    bankDeg: 0,
    throttle: start.throttle ?? 0,
    fuel: FUEL_CAPACITY,
    cargoSacks: 3,
    verticalFpm: 0,
    stalled: false,
    onGround: start.onGround ?? false,
    turbulence: 0,
    windKt: 0,
    windFromDeg: 270,
  };
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function moveToward(v, target, maxStep) {
  if (v < target) return Math.min(target, v + maxStep);
  return Math.max(target, v - maxStep);
}

export function stepFlight(state, input, dt) {
  const s = { ...state };
  s.t += dt;
  const burn = s.fuel > 0 ? fuelBurnPerSec(s.throttle) : 0;
  s.fuel = Math.max(0, s.fuel - burn * dt);
  const power = s.fuel > 0 ? s.throttle : 0;

  // Pitch and roll answer at fixed rates; bank is capped at 45 degrees.
  const wantPitch = clamp(input.pitch, -1, 1) * 22;
  const wantBank = clamp(input.roll, -1, 1) * 45;
  s.pitchDeg = moveToward(s.pitchDeg, wantPitch, 28 * dt);
  s.bankDeg = moveToward(s.bankDeg, wantBank, 60 * dt);

  const storm = stormDragAt(s);
  s.turbulence = storm.turbulence;
  if (storm.inside) {
    s.pitchDeg += Math.sin(s.t * 7.3) * 9 * storm.turbulence * dt * 4;
    s.bankDeg += Math.sin(s.t * 5.1 + 2.0) * 14 * storm.turbulence * dt * 4;
  }

  // Speed chases a throttle equilibrium (95 kt near 0.65, 145 kt flat out);
  // climbing bleeds speed, diving gains it, the storm drags.
  const equilibriumKt = 20 + 125 * Math.pow(power, 1.1);
  let accelKtPerSec = (equilibriumKt - s.speedKt) * 0.22 - s.pitchDeg * 0.55;
  accelKtPerSec -= storm.drag * s.speedKt * 0.4;
  if (s.onGround) accelKtPerSec = power > 0.05 ? (equilibriumKt - s.speedKt) * 0.35 : -s.speedKt * 0.8;
  s.speedKt = clamp(s.speedKt + accelKtPerSec * dt, 0, 175);

  const stallKt = stallSpeedKt(s.cargoSacks);
  s.stalled = !s.onGround && s.speedKt < stallKt;
  if (s.stalled) {
    s.pitchDeg = moveToward(s.pitchDeg, -14, 40 * dt);
  }

  // Coordinated turn: rate from bank and speed.
  if (!s.onGround && s.speedKt > 20) {
    const turnDegPerSec = (1091 * Math.tan((s.bankDeg * Math.PI) / 180)) / Math.max(40, s.speedKt);
    s.headingDeg = (s.headingDeg + turnDegPerSec * dt + 360) % 360;
  }

  // Vertical speed from pitch and airspeed, plus a stall sink.
  let fpm = Math.sin((s.pitchDeg * Math.PI) / 180) * s.speedKt * 101.27;
  if (s.stalled) fpm -= 750;
  if (s.onGround) fpm = 0;
  s.verticalFpm = fpm;
  s.altFt += (fpm / 60) * dt;

  // Ground track: air velocity along heading plus the wind layer's push.
  const wind = windVectorKt(s.altFt, s.t);
  s.windKt = wind.kt;
  s.windFromDeg = wind.fromDeg;
  const headRad = (s.headingDeg * Math.PI) / 180;
  const vxKt = Math.sin(headRad) * s.speedKt + (s.onGround ? 0 : wind.vxKt);
  const vyKt = Math.cos(headRad) * s.speedKt + (s.onGround ? 0 : wind.vyKt);
  s.x += vxKt * KT_TO_MS * dt;
  s.y += vyKt * KT_TO_MS * dt;
  return s;
}

export function sackImpactPoint(state) {
  // A dropped sack keeps the aircraft's ground velocity, drifts with the
  // wind layer, and falls under gravity from the release altitude.
  const heightM = Math.max(0, state.altFt * 0.3048);
  const fallSec = Math.sqrt((2 * heightM) / 9.81);
  const wind = windVectorKt(state.altFt, state.t);
  const headRad = (state.headingDeg * Math.PI) / 180;
  const vx = (Math.sin(headRad) * state.speedKt + wind.vxKt) * KT_TO_MS;
  const vy = (Math.cos(headRad) * state.speedKt + wind.vyKt) * KT_TO_MS;
  return { x: state.x + vx * fallSec, y: state.y + vy * fallSec, fallSec };
}

export function headingErrorDeg(fromDeg, toDeg) {
  let err = (toDeg - fromDeg) % 360;
  if (err > 180) err -= 360;
  if (err < -180) err += 360;
  return err;
}

export function autopilotHeadingInput(state, trackHeadingDeg, altFt, speedKt) {
  // Crab into the wind layer so the ground track, not just the nose,
  // follows the desired heading: without this a 13 kt crosswind leaves
  // a steady cross-track error larger than a small ring.
  const wind = windVectorKt(state.altFt, state.t);
  const trackRad = (trackHeadingDeg * Math.PI) / 180;
  const windPerpKt = wind.vxKt * Math.cos(trackRad) - wind.vyKt * Math.sin(trackRad);
  const crabDeg = (Math.asin(Math.max(-0.6, Math.min(0.6, windPerpKt / Math.max(45, state.speedKt)))) * 180) / Math.PI;
  const desiredHeading = trackHeadingDeg - crabDeg;
  const err = headingErrorDeg(state.headingDeg, desiredHeading);
  const roll = clamp(err / 10, -1, 1);
  const altErrFt = altFt - state.altFt;
  const pitch = clamp(altErrFt / 300, -0.65, 1);
  const cruiseKt = altErrFt > 200 ? (speedKt ?? 95) - 10 : (speedKt ?? 95);
  const speedErr = cruiseKt - state.speedKt;
  const throttle = clamp(0.66 + speedErr * 0.035 + Math.max(0, altErrFt) * 0.0002, 0.15, 0.92);
  return { pitch, roll, throttle, headingErrDeg: err };
}

export function autopilotInput(state, target) {
  // Deterministic waypoint follower shared by the in-game autopilot mode
  // and the node validation check. target: {x, y, altFt, speedKt}.
  const dx = target.x - state.x;
  const dy = target.y - state.y;
  const distM = Math.hypot(dx, dy);
  const trackHeading = ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
  return { ...autopilotHeadingInput(state, trackHeading, target.altFt, target.speedKt), distM };
}

export function groundVelocityMs(state) {
  const wind = windVectorKt(state.altFt, state.t);
  const rad = (state.headingDeg * Math.PI) / 180;
  return {
    vx: (Math.sin(rad) * state.speedKt + wind.vxKt) * KT_TO_MS,
    vy: (Math.cos(rad) * state.speedKt + wind.vyKt) * KT_TO_MS,
  };
}
