(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TrainSim = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const ENGINE_SPEC = { kind: 'engine', length: 18, width: 7.4 };
  const CARRIAGE_SPEC = { kind: 'carriage', length: 14.5, width: 6.8 };
  const UNIT_GAP = 2.6;

  const DEFAULT_CARRIAGES_DESKTOP = 4;
  const DEFAULT_CARRIAGES_SMALL = 2;

  const STATION_STOP_OFFSET = 54; // Locomotive nose stops cleanly at the station platform
  const STATION_LOCK_DIST = 148; // Interlock zone radius from station along any track
  const SIGNAL_HOLD_BUFFER = 20; // Extra clearance behind interlock boundary when waiting
  const MAX_SUBSTEP_DT = 0.05;
  const TANGENT_SMOOTH_WINDOW = 10; // Smooths heading slightly across Bézier fillets

  const ACCEL = 42;
  const DECEL = 52;
  const DWELL_MIN = 3.2;
  const DWELL_MAX = 4.6;
  const OFF_MAP_MIN = 1.6;
  const OFF_MAP_MAX = 3.2;

  // Exact 2D SAT overlap test between two rotated rectangles (same contract as TrafficSim)
  function obbOverlap(a, b, pad) {
    const extra = pad || 0;
    const radA = a.angleRad !== undefined ? a.angleRad : (a.angle * Math.PI) / 180;
    const radB = b.angleRad !== undefined ? b.angleRad : (b.angle * Math.PI) / 180;
    const cosA = Math.cos(radA);
    const sinA = Math.sin(radA);
    const cosB = Math.cos(radB);
    const sinB = Math.sin(radB);

    const aHL = a.halfLen + extra;
    const aHW = a.halfWid + extra;
    const bHL = b.halfLen + extra;
    const bHW = b.halfWid + extra;

    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const rSum = Math.hypot(aHL, aHW) + Math.hypot(bHL, bHW);
    if (dx * dx + dy * dy > rSum * rSum) return false;

    const axesX = [cosA, -sinA, cosB, -sinB];
    const axesY = [sinA, cosA, sinB, cosB];

    for (let i = 0; i < 4; i += 1) {
      const ax = axesX[i];
      const ay = axesY[i];
      const dist = Math.abs(dx * ax + dy * ay);
      const projA =
        aHL * Math.abs(cosA * ax + sinA * ay) +
        aHW * Math.abs(-sinA * ax + cosA * ay);
      const projB =
        bHL * Math.abs(cosB * ax + sinB * ay) +
        bHW * Math.abs(-sinB * ax + cosB * ay);
      if (dist > projA + projB) return false;
    }
    return true;
  }

  // Build arc-length track parameterized from s = 0 (map edge) to s = totalLen (station).
  function compileTrack(rawTrack) {
    const src = rawTrack.points || [];
    // Railway points run station -> edge; reverse so s = 0 is the map edge and s = totalLen is the station
    const pts = src.slice().reverse().map(function (p) { return { x: p.x, y: p.y }; });
    const cumLens = [0];
    let total = 0;
    for (let i = 1; i < pts.length; i += 1) {
      total += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      cumLens.push(total);
    }
    return {
      direction: rawTrack.direction,
      town: rawTrack.town || '',
      points: pts,
      cumLens: cumLens,
      totalLen: Math.max(total, 1),
    };
  }

  function samplePointAtS(track, targetS) {
    const pts = track.points;
    const cum = track.cumLens;
    const total = track.totalLen;
    if (pts.length === 1) return { x: pts[0].x, y: pts[0].y };
    if (targetS < 0) {
      const dx = pts[1].x - pts[0].x;
      const dy = pts[1].y - pts[0].y;
      const len = Math.hypot(dx, dy) || 1;
      return {
        x: pts[0].x + (dx / len) * targetS,
        y: pts[0].y + (dy / len) * targetS,
      };
    }
    if (targetS > total) {
      const n = pts.length;
      const dx = pts[n - 1].x - pts[n - 2].x;
      const dy = pts[n - 1].y - pts[n - 2].y;
      const len = Math.hypot(dx, dy) || 1;
      const extra = targetS - total;
      return {
        x: pts[n - 1].x + (dx / len) * extra,
        y: pts[n - 1].y + (dy / len) * extra,
      };
    }
    for (let i = 1; i < cum.length; i += 1) {
      if (targetS <= cum[i]) {
        const span = cum[i] - cum[i - 1];
        const f = span > 1e-6 ? (targetS - cum[i - 1]) / span : 0;
        return {
          x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * f,
          y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * f,
        };
      }
    }
    const last = pts[pts.length - 1];
    return { x: last.x, y: last.y };
  }

  function sampleTrackPose(track, s) {
    const pos = samplePointAtS(track, s);
    const pBack = samplePointAtS(track, s - TANGENT_SMOOTH_WINDOW);
    const pAhead = samplePointAtS(track, s + TANGENT_SMOOTH_WINDOW);
    const dx = pAhead.x - pBack.x;
    const dy = pAhead.y - pBack.y;
    const angleRad = Math.atan2(dy, dx);
    return {
      x: pos.x,
      y: pos.y,
      angleRad: angleRad,
      angle: angleRad * (180 / Math.PI),
    };
  }

  function buildUnitLayout(carriageCount) {
    const units = [];
    let cursor = ENGINE_SPEC.length / 2; // Offset behind nose (s = headS)
    units.push({
      kind: 'engine',
      offset: cursor,
      length: ENGINE_SPEC.length,
      width: ENGINE_SPEC.width,
      halfLen: ENGINE_SPEC.length / 2,
      halfWid: ENGINE_SPEC.width / 2,
    });
    cursor += ENGINE_SPEC.length / 2;

    for (let c = 0; c < carriageCount; c += 1) {
      cursor += UNIT_GAP + CARRIAGE_SPEC.length / 2;
      units.push({
        kind: 'carriage',
        offset: cursor,
        length: CARRIAGE_SPEC.length,
        width: CARRIAGE_SPEC.width,
        halfLen: CARRIAGE_SPEC.length / 2,
        halfWid: CARRIAGE_SPEC.width / 2,
      });
      cursor += CARRIAGE_SPEC.length / 2;
    }

    return {
      units: units,
      totalLen: cursor,
    };
  }

  function syncTrainUnits(train, headS) {
    for (let i = 0; i < train.units.length; i += 1) {
      const u = train.units[i];
      const pose = sampleTrackPose(train.track, headS - u.offset);
      u.s = headS - u.offset;
      u.x = pose.x;
      u.y = pose.y;
      u.angleRad = pose.angleRad;
      u.angle = pose.angle;
      u.visible = u.s + u.halfLen >= -2 && u.s - u.halfLen <= train.track.totalLen + 2;
    }
  }

  function trainUnitsAtS(train, headS) {
    const out = [];
    for (let i = 0; i < train.units.length; i += 1) {
      const u = train.units[i];
      const s = headS - u.offset;
      const pose = sampleTrackPose(train.track, s);
      out.push({
        x: pose.x,
        y: pose.y,
        angleRad: pose.angleRad,
        halfLen: u.halfLen,
        halfWid: u.halfWid,
        s: s,
      });
    }
    return out;
  }

  function trainOverlapsOther(candidateBoxes, otherTrain, pad) {
    if (otherTrain.phase === 'waiting') return false;
    for (let i = 0; i < candidateBoxes.length; i += 1) {
      const a = candidateBoxes[i];
      for (let j = 0; j < otherTrain.units.length; j += 1) {
        const b = otherTrain.units[j];
        if (obbOverlap(a, b, pad)) return true;
      }
    }
    return false;
  }

  function createTrainSimulation(railway, options) {
    const opts = options || {};
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;
    const rawTracks = Array.isArray(railway && railway.tracks) ? railway.tracks : [];
    const tracks = rawTracks.filter(function (t) {
      return t && Array.isArray(t.points) && t.points.length >= 2;
    }).map(compileTrack);

    let stationOwnerId = null;
    const trains = [];
    let currentCarriageCount =
      typeof opts.carriageCount === 'number' && opts.carriageCount >= 1
        ? opts.carriageCount
        : DEFAULT_CARRIAGES_DESKTOP;

    function randBetween(min, max) {
      return min + rng() * (max - min);
    }

    function hasAnyOverlapAt(train, headS, pad) {
      const boxes = trainUnitsAtS(train, headS);
      for (let i = 0; i < trains.length; i += 1) {
        const other = trains[i];
        if (other.id === train.id) continue;
        if (trainOverlapsOther(boxes, other, pad)) return true;
      }
      return false;
    }

    function spawn(carriageCount) {
      if (typeof carriageCount === 'number' && carriageCount >= 1) {
        currentCarriageCount = carriageCount;
      }
      trains.length = 0;
      stationOwnerId = null;

      // Stagger initial phases so all lines are visibly active on load (including reduced motion)
      const initialPlans = [
        { phase: 'stopped', frac: 1.0 },
        { phase: 'approaching', frac: 0.52 },
        { phase: 'departing', frac: 0.42 },
        { phase: 'approaching', frac: 0.24 },
      ];

      for (let i = 0; i < tracks.length; i += 1) {
        const track = tracks[i];
        const layout = buildUnitLayout(currentCarriageCount);
        const stopS = Math.max(layout.totalLen * 0.5, track.totalLen - STATION_STOP_OFFSET);
        const signalS = Math.max(0, Math.min(stopS - 40, track.totalLen - STATION_LOCK_DIST - SIGNAL_HOLD_BUFFER));
        const lockEnterS = Math.max(0, track.totalLen - STATION_LOCK_DIST);
        const plan = initialPlans[i % initialPlans.length];
        const cruiseSpeed = randBetween(88, 108);

        const train = {
          id: i + 1,
          direction: track.direction,
          town: track.town,
          track: track,
          units: layout.units.map(function (u) {
            return {
              kind: u.kind,
              offset: u.offset,
              length: u.length,
              width: u.width,
              halfLen: u.halfLen,
              halfWid: u.halfWid,
              s: 0,
              x: 0,
              y: 0,
              angleRad: 0,
              angle: 0,
              visible: false,
            };
          }),
          trainLen: layout.totalLen,
          stopS: stopS,
          signalS: signalS,
          lockEnterS: lockEnterS,
          cruiseSpeed: cruiseSpeed,
          speed: 0,
          phase: 'waiting',
          headS: -20,
          waitTimer: 0,
          dwellTimer: 0,
          // 'front' while approaching (engine leads), 'rear' while departing (push-pull tail leads)
          lightEnd: 'front',
          stationVisits: 0,
        };
        trains.push(train);

        let desiredHeadS = Math.min(stopS, Math.max(layout.totalLen + 16, stopS * plan.frac));
        let desiredPhase = plan.phase;
        if (plan.phase === 'stopped') {
          desiredHeadS = stopS;
          if (stationOwnerId === null) {
            stationOwnerId = train.id;
            train.dwellTimer = randBetween(2.2, 3.6);
            train.stationVisits = 1;
          } else {
            desiredPhase = 'approaching';
            desiredHeadS = Math.min(signalS, stopS * 0.45);
          }
        } else if (plan.phase === 'approaching' && desiredHeadS > signalS) {
          desiredHeadS = Math.max(layout.totalLen + 12, signalS * 0.85);
        } else if (plan.phase === 'departing') {
          desiredHeadS = Math.min(signalS - 20, stopS * plan.frac);
        }

        if (!hasAnyOverlapAt(train, desiredHeadS, 6)) {
          train.phase = desiredPhase;
          train.headS = desiredHeadS;
          train.lightEnd = desiredPhase === 'departing' ? 'rear' : 'front';
          train.speed = desiredPhase === 'stopped' ? 0 : cruiseSpeed * 0.65;
          syncTrainUnits(train, train.headS);
        } else {
          // Graceful fallback: hold off-map until track/station clears
          train.phase = 'waiting';
          train.headS = -20;
          train.speed = 0;
          train.waitTimer = randBetween(OFF_MAP_MIN, OFF_MAP_MAX);
          syncTrainUnits(train, train.headS);
        }
      }

      return trains;
    }

    function stepTrain(train, dt) {
      if (train.phase === 'waiting') {
        train.speed = 0;
        train.waitTimer -= dt;
        if (train.waitTimer <= 0) {
          const entryHeadS = 10;
          if (!hasAnyOverlapAt(train, entryHeadS, 12)) {
            train.phase = 'approaching';
            train.lightEnd = 'front';
            train.headS = 0;
            train.speed = Math.min(train.cruiseSpeed, 42);
            syncTrainUnits(train, train.headS);
          } else {
            train.waitTimer = 0.5;
          }
        }
        return;
      }

      if (train.phase === 'stopped') {
        train.speed = 0;
        train.dwellTimer -= dt;
        if (train.dwellTimer <= 0) {
          train.phase = 'departing';
          train.lightEnd = 'rear';
          train.speed = 0;
        }
        return;
      }

      if (train.phase === 'approaching') {
        const ownsStation = stationOwnerId === train.id;
        // Request the station interlock smoothly when nearing the lock boundary
        let targetStop = train.stopS;
        if (!ownsStation) {
          const distToSignal = train.signalS - train.headS;
          if (distToSignal <= 65 && stationOwnerId === null) {
            stationOwnerId = train.id;
          } else if (stationOwnerId !== train.id) {
            targetStop = train.signalS;
          }
        }

        const remaining = Math.max(0, targetStop - train.headS);
        // Kinematic braking profile: v <= sqrt(2 * decel * remaining)
        const maxBrakeSpeed = Math.sqrt(2 * DECEL * remaining);
        const desiredSpeed = Math.min(train.cruiseSpeed, maxBrakeSpeed);

        if (desiredSpeed > train.speed) {
          train.speed = Math.min(desiredSpeed, train.speed + ACCEL * dt);
        } else {
          train.speed = Math.max(desiredSpeed, train.speed - DECEL * dt);
        }

        const move = Math.min(remaining, train.speed * dt);
        if (move <= 0.001) {
          if (stationOwnerId === train.id && train.stopS - train.headS <= 1.2) {
            train.headS = train.stopS;
            train.speed = 0;
            train.phase = 'stopped';
            train.dwellTimer = randBetween(DWELL_MIN, DWELL_MAX);
            train.stationVisits += 1;
            syncTrainUnits(train, train.headS);
          } else {
            train.speed = 0;
          }
          return;
        }

        const nextHeadS = train.headS + move;
        if (hasAnyOverlapAt(train, nextHeadS, 1.5)) {
          train.speed = 0;
          return;
        }

        train.headS = nextHeadS;
        syncTrainUnits(train, train.headS);

        if (stationOwnerId === train.id && train.stopS - train.headS <= 0.8) {
          train.headS = train.stopS;
          train.speed = 0;
          train.phase = 'stopped';
          train.dwellTimer = randBetween(DWELL_MIN, DWELL_MAX);
          train.stationVisits += 1;
          syncTrainUnits(train, train.headS);
        }
        return;
      }

      if (train.phase === 'departing') {
        const desiredSpeed = train.cruiseSpeed;
        if (desiredSpeed > train.speed) {
          train.speed = Math.min(desiredSpeed, train.speed + ACCEL * dt);
        } else {
          train.speed = Math.max(desiredSpeed, train.speed - DECEL * dt);
        }

        const nextHeadS = train.headS - train.speed * dt;
        if (hasAnyOverlapAt(train, nextHeadS, 1.5)) {
          train.speed = 0;
          return;
        }

        train.headS = nextHeadS;
        syncTrainUnits(train, train.headS);

        // Release station interlock once locomotive has cleared the station zone
        if (stationOwnerId === train.id && train.headS < train.lockEnterS - 18) {
          stationOwnerId = null;
        }

        // Once the whole train (including tail carriage) is cleanly past the map edge, wait briefly
        if (train.headS <= -12) {
          if (stationOwnerId === train.id) stationOwnerId = null;
          train.phase = 'waiting';
          train.speed = 0;
          train.waitTimer = randBetween(OFF_MAP_MIN, OFF_MAP_MAX);
        }
      }
    }

    function step(dt) {
      let remaining = Math.max(0, dt);
      while (remaining > 0) {
        const sub = Math.min(remaining, MAX_SUBSTEP_DT);
        remaining -= sub;
        // Departing trains step FIRST so station clears promptly for waiting arrivals
        for (let i = 0; i < trains.length; i += 1) {
          if (trains[i].phase === 'departing') stepTrain(trains[i], sub);
        }
        for (let i = 0; i < trains.length; i += 1) {
          if (trains[i].phase !== 'departing') stepTrain(trains[i], sub);
        }
      }
    }

    return {
      trains: trains,
      tracks: tracks,
      spawn: spawn,
      step: step,
      getStationOwnerId: function () { return stationOwnerId; },
    };
  }

  return {
    ENGINE_SPEC: ENGINE_SPEC,
    CARRIAGE_SPEC: CARRIAGE_SPEC,
    UNIT_GAP: UNIT_GAP,
    DEFAULT_CARRIAGES_DESKTOP: DEFAULT_CARRIAGES_DESKTOP,
    DEFAULT_CARRIAGES_SMALL: DEFAULT_CARRIAGES_SMALL,
    obbOverlap: obbOverlap,
    sampleTrackPose: sampleTrackPose,
    createTrainSimulation: createTrainSimulation,
  };
}));
