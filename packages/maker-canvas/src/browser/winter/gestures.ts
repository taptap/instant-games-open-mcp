export const gestureSource = `function releaseSnow(move, event) {
  clearTimeout(move.stopTimer);
  if (event && move.nodes.length === 1 && !(move.swing?.legs >= 2))
    snow.flingPassenger(move.id, move.track, point(event), event.timeStamp);
  if (move.thrown || !move.kick) return;
  move.thrown = true;
  snow.shed(move.id, move.kick.vx, move.kick.vy);
}
function measureSwing(move, pos, now) {
  const state = move.swing;
  if (!state || state.legs === 6) return;
  const dx = pos.x - state.peak.x,
    dy = pos.y - state.peak.y;
  const duration = now - state.time;
  if (duration > 390 || (state.legs && now - state.first > 1700)) {
    move.swing = { peak: pos, time: now, sign: 0, legs: 0 };
    return;
  }
  if (state.sign && state.sign === Math.sign(dx)) {
    state.peak = pos;
    state.time = now;
    return;
  }
  if (Math.abs(dx) < Math.max(24, Math.abs(dy) * 1.3, duration * 0.16)) return;
  if (!state.legs) state.first = now;
  state.legs++;
  state.peak = pos;
  state.time = now;
  state.sign = Math.sign(dx);
  if (state.legs >= 2) snow.charge(move.id, state.legs);
}
function measureThrow(move, point, now) {
  if (move.nodes.length !== 1) return;
  const track = move.track;
  track.push({ ...point, time: now });
  while (track.length > 2 && now - track[0].time > 110) track.shift();
  if (move.thrown) return;
  const delta = Math.max(18, now - track[0].time),
    dx = point.x - track[0].x,
    dy = point.y - track[0].y;
  const vx = (dx * 1000) / delta,
    vy = (dy * 1000) / delta;
  if (Math.hypot(dx, dy) >= 18 && Math.hypot(vx, vy) >= 245) {
    move.kick = { vx, vy, time: now };
  } else if (move.kick && now - move.kick.time > 90) move.kick = null;
  clearTimeout(move.stopTimer);
  if (move.kick)
    move.stopTimer = setTimeout(() => {
      if (drag === move && !(move.swing?.legs >= 2)) releaseSnow(move);
    }, 85);
}`;
