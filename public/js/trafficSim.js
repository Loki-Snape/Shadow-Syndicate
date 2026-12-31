(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.TrafficSim = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Cluster junctions closer together than this (> longest bus + clearance) so short edges
  // between nearby crossings behave as one single controlled intersection.
  const CLUSTER_DIST = 34;

  // Vehicle specs: single source of truth shared between physics OBBs and SVG drawing.
  // Widths strictly fit inside one lane of a width-12 colony street (laneOffset = 3.15).
  const VEHICLE_TYPES = [
    {
      kind: 'sedan-slate',
      weight: 30,
      length: 9.6,
      width: 4.2,
      speedMin: 42,
      speedMax: 64,
    },
    {
      kind: 'sedan-cyan',
      weight: 18,
      length: 9.4,
      width: 4.2,
      speedMin: 48,
      speedMax: 72,
    },
    {
      kind: 'compact-scarlet',
      weight: 14,
      length: 8.4,
      width: 4.0,
      speedMin: 46,
      speedMax: 62,
    },
    {
      kind: 'van-courier',
      weight: 16,
      length: 11.4,
      width: 4.5,
      speedMin: 36,
      speedMax: 52,
    },
    {
      kind: 'cruiser',
      weight: 10,
      length: 10.0,
      width: 4.2,
      speedMin: 46,
      speedMax: 68,
    },
    {
      kind: 'bus',
      weight: 12,
      length: 16.8,
      width: 4.8,
      speedMin: 28,
      speedMax: 40,
    },
  ];

  const MAX_VEHICLE_HALF_WIDTH = VEHICLE_TYPES.reduce(
    function (max, t) { return Math.max(max, t.width / 2); },
    0
  );
  const MAX_VEHICLE_HALF_LEN = VEHICLE_TYPES.reduce(
    function (max, t) { return Math.max(max, t.length / 2); },
    0
  );
  const TOTAL_TYPE_WEIGHT = VEHICLE_TYPES.reduce(function (s, t) { return s + t.weight; }, 0);

  const SAFE_STOP_GAP = 4.2;
  const SLOW_DOWN_GAP = 22;
  const SPAWN_EXTRA_GAP = 9.0;
  const MAX_ACCEL = 80;
  const MAX_DECEL = 220;
  const MAX_SUBSTEP_DT = 0.05;
  const CURVE_SAMPLES = 24;

  // Left-hand traffic offset from road centerline.
  // Width 12 -> 3.15 (opposite bus gap = 2 * 3.15 - 4.8 = 1.50px, outer edge = 5.55 <= 6.0).
  // Width 20 -> 4.60 (opposite bus gap = 2 * 4.60 - 4.8 = 4.40px, outer edge = 7.00 <= 10.0).
  function laneOffsetForWidth(width) {
    const w = typeof width === 'number' && width > 0 ? width : 12;
    if (w <= 14) return 3.15;
    return w * 0.23;
  }

  // Exact 2D Oriented Bounding Box (SAT) overlap test for rotated rectangles.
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

    // Quick bounding-circle reject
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

  function buildEdgeSegments(edge) {
    const segs = [];
    let accum = 0;
    for (let i = 1; i < edge.points.length; i += 1) {
      const a = edge.points[i - 1];
      const b = edge.points[i];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      if (len <= 0.001) continue;
      segs.push({
        ax: a.x,
        ay: a.y,
        dx: dx,
        dy: dy,
        ux: dx / len,
        uy: dy / len,
        start: accum,
        len: len,
      });
      accum += len;
    }
    return { segs: segs, totalLen: accum };
  }

  function sampleEdgePose(edge, dist, dir) {
    const segs = edge._segs;
    const clamped = Math.max(0, Math.min(edge._totalLen, dist));
    let seg = segs[segs.length - 1];
    for (let i = 0; i < segs.length; i += 1) {
      if (clamped <= segs[i].start + segs[i].len) {
        seg = segs[i];
        break;
      }
    }
    const localT = seg.len > 0 ? (clamped - seg.start) / seg.len : 0;
    const cx = seg.ax + seg.dx * localT;
    const cy = seg.ay + seg.dy * localT;
    const tx = dir >= 0 ? seg.ux : -seg.ux;
    const ty = dir >= 0 ? seg.uy : -seg.uy;

    // Left-hand traffic in SVG coordinates (x right, y down): left normal is (ty, -tx)
    const offset = laneOffsetForWidth(edge.width);
    const x = cx + ty * offset;
    const y = cy - tx * offset;
    const angleRad = Math.atan2(ty, tx);
    return {
      x: x,
      y: y,
      tx: tx,
      ty: ty,
      angleRad: angleRad,
      angle: angleRad * (180 / Math.PI),
    };
  }

  function evalCubicBezier(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const u2 = u * u;
    const t2 = t * t;
    const b0 = u2 * u;
    const b1 = 3 * u2 * t;
    const b2 = 3 * u * t2;
    const b3 = t2 * t;
    const x = b0 * p0.x + b1 * p1.x + b2 * p2.x + b3 * p3.x;
    const y = b0 * p0.y + b1 * p1.y + b2 * p2.y + b3 * p3.y;

    const d0 = 3 * u2;
    const d1 = 6 * u * t;
    const d2 = 3 * t2;
    const dx = d0 * (p1.x - p0.x) + d1 * (p2.x - p1.x) + d2 * (p3.x - p2.x);
    const dy = d0 * (p1.y - p0.y) + d1 * (p2.y - p1.y) + d2 * (p3.y - p2.y);
    return { x: x, y: y, dx: dx, dy: dy };
  }

  function buildCubicCurve(p0, p1, p2, p3) {
    const samples = [];
    let accum = 0;
    let prev = evalCubicBezier(p0, p1, p2, p3, 0);
    const len0 = Math.hypot(prev.dx, prev.dy) || 1;
    samples.push({
      s: 0,
      x: prev.x,
      y: prev.y,
      angleRad: Math.atan2(prev.dy / len0, prev.dx / len0),
    });

    for (let i = 1; i <= CURVE_SAMPLES; i += 1) {
      const t = i / CURVE_SAMPLES;
      const cur = evalCubicBezier(p0, p1, p2, p3, t);
      accum += Math.hypot(cur.x - prev.x, cur.y - prev.y);
      const dLen = Math.hypot(cur.dx, cur.dy);
      const angleRad =
        dLen > 1e-5
          ? Math.atan2(cur.dy / dLen, cur.dx / dLen)
          : samples[samples.length - 1].angleRad;
      samples.push({ s: accum, x: cur.x, y: cur.y, angleRad: angleRad });
      prev = cur;
    }

    return { samples: samples, totalLen: Math.max(accum, 0.001) };
  }

  function sampleCurvePose(curve, dist) {
    const samples = curve.samples;
    const clamped = Math.max(0, Math.min(curve.totalLen, dist));
    if (clamped <= 0) {
      const s0 = samples[0];
      return { x: s0.x, y: s0.y, angleRad: s0.angleRad, angle: s0.angleRad * (180 / Math.PI) };
    }
    for (let i = 1; i < samples.length; i += 1) {
      const b = samples[i];
      if (clamped <= b.s) {
        const a = samples[i - 1];
        const span = b.s - a.s;
        const f = span > 1e-6 ? (clamped - a.s) / span : 0;
        const x = a.x + (b.x - a.x) * f;
        const y = a.y + (b.y - a.y) * f;
        // Shortest-angle interpolation prevents wrap-around jumps across +/-PI
        let da = b.angleRad - a.angleRad;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        const angleRad = a.angleRad + da * f;
        return { x: x, y: y, angleRad: angleRad, angle: angleRad * (180 / Math.PI) };
      }
    }
    const last = samples[samples.length - 1];
    return { x: last.x, y: last.y, angleRad: last.angleRad, angle: last.angleRad * (180 / Math.PI) };
  }

  // Group nodes closer than CLUSTER_DIST (via direct edge OR spatial distance) into one cluster.
  function buildClusters(nodes, edges) {
    const parent = new Array(nodes.length);
    const nodeIdxById = new Map();
    for (let i = 0; i < nodes.length; i += 1) {
      parent[i] = i;
      nodeIdxById.set(nodes[i].id, i);
    }

    function find(x) {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    }
    function union(a, b) {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[ra] = rb;
    }

    // Union endpoints of short edges (< CLUSTER_DIST)
    for (let i = 0; i < edges.length; i += 1) {
      const e = edges[i];
      if (e._totalLen < CLUSTER_DIST) {
        const ia = nodeIdxById.get(e.from);
        const ib = nodeIdxById.get(e.to);
        if (ia !== undefined && ib !== undefined) union(ia, ib);
      }
    }

    // Union any two nodes spatially closer than CLUSTER_DIST
    for (let i = 0; i < nodes.length; i += 1) {
      for (let j = i + 1; j < nodes.length; j += 1) {
        if (Math.hypot(nodes[j].x - nodes[i].x, nodes[j].y - nodes[i].y) < CLUSTER_DIST) {
          union(i, j);
        }
      }
    }

    const rootToCluster = new Map();
    const clusters = [];
    const clusterIdByNodeId = new Map();

    for (let i = 0; i < nodes.length; i += 1) {
      const r = find(i);
      if (!rootToCluster.has(r)) {
        const cId = clusters.length;
        rootToCluster.set(r, cId);
        clusters.push({
          id: cId,
          nodeIds: [],
          exits: [], // [{ edge, leaveDir, boundaryNodeId }]
          maxCrossWidth: 0,
          isDeadEnd: false,
          ownerId: null,
          queue: [],
          cx: 0,
          cy: 0,
        });
      }
      const cid = rootToCluster.get(r);
      clusters[cid].nodeIds.push(nodes[i].id);
      clusters[cid].cx += nodes[i].x;
      clusters[cid].cy += nodes[i].y;
      clusterIdByNodeId.set(nodes[i].id, cid);
    }

    for (let i = 0; i < clusters.length; i += 1) {
      const c = clusters[i];
      c.cx /= c.nodeIds.length;
      c.cy /= c.nodeIds.length;
    }

    const drivingEdges = [];
    for (let i = 0; i < edges.length; i += 1) {
      const e = edges[i];
      const cFrom = clusterIdByNodeId.get(e.from);
      const cTo = clusterIdByNodeId.get(e.to);
      if (cFrom === undefined || cTo === undefined) continue;
      if (cFrom === cTo) continue; // Internal edge absorbed inside merged junction cluster
      e._fromCluster = cFrom;
      e._toCluster = cTo;
      e._isDeadEndEdge = false;
      drivingEdges.push(e);

      clusters[cFrom].exits.push({ edge: e, leaveDir: 1, boundaryNodeId: e.from });
      clusters[cTo].exits.push({ edge: e, leaveDir: -1, boundaryNodeId: e.to });
      if (e.width > clusters[cFrom].maxCrossWidth) clusters[cFrom].maxCrossWidth = e.width;
      if (e.width > clusters[cTo].maxCrossWidth) clusters[cTo].maxCrossWidth = e.width;
    }

    for (let i = 0; i < clusters.length; i += 1) {
      clusters[i].isDeadEnd = clusters[i].exits.length === 1;
    }

    for (let i = 0; i < drivingEdges.length; i += 1) {
      const e = drivingEdges[i];
      e._isDeadEndEdge = clusters[e._fromCluster].isDeadEnd || clusters[e._toCluster].isDeadEnd;
    }

    return { clusters: clusters, drivingEdges: drivingEdges, clusterIdByNodeId: clusterIdByNodeId };
  }

  // Junction sweep boundary (where turning curves begin/end relative to the boundary node).
  function curveSetbackForEdge(edge, cluster) {
    if (cluster.isDeadEnd) {
      return Math.min(edge._totalLen * 0.22, 8.0);
    }
    const crossHalf = laneOffsetForWidth(cluster.maxCrossWidth || edge.width) + MAX_VEHICLE_HALF_WIDTH;
    const ideal = Math.max(11.0, crossHalf + 4.0);
    return Math.min(edge._totalLen * 0.24, ideal);
  }

  // Waiting stop-line setback keeps the waiting vehicle's FRONT BUMPER behind the junction sweep boundary.
  function stopSetbackForVehicle(vehicle, edge, cluster) {
    const base = curveSetbackForEdge(edge, cluster);
    if (cluster.isDeadEnd) {
      return Math.min(edge._totalLen * 0.35, base + 1.0);
    }
    return Math.min(edge._totalLen * 0.38, base + vehicle.halfLen + 1.5);
  }

  // Back-compat alias used for spawn clearance (conservative using max vehicle half-length).
  function stopSetbackForEdge(edge, cluster) {
    const base = curveSetbackForEdge(edge, cluster);
    return Math.min(edge._totalLen * 0.38, base + MAX_VEHICLE_HALF_LEN + 2.0);
  }

  // Creates a smooth cubic Bézier turning (or dead-end U-turn) curve starting at the vehicle's
  // actual current position `inDist` and ending cleanly past the cluster on `outEdge`.
  function createTransitionCurve(vehicle, inEdge, inDir, inDist, outEdge, outDir, cluster) {
    const outSetback = Math.min(
      outEdge._totalLen * 0.38,
      curveSetbackForEdge(outEdge, cluster) + (cluster.isDeadEnd ? 1.0 : vehicle.halfLen + 1.0)
    );
    const outDist = outDir >= 0 ? Math.min(outEdge._totalLen, outSetback) : Math.max(0, outEdge._totalLen - outSetback);

    const p0Pose = sampleEdgePose(inEdge, inDist, inDir);
    const p3Pose = sampleEdgePose(outEdge, outDist, outDir);

    const p0 = { x: p0Pose.x, y: p0Pose.y };
    const p3 = { x: p3Pose.x, y: p3Pose.y };
    const t0 = { x: p0Pose.tx, y: p0Pose.ty };
    const t3 = { x: p3Pose.tx, y: p3Pose.ty };

    const isUTurn = inEdge.id === outEdge.id && inDir !== outDir;
    let p1;
    let p2;

    if (isUTurn) {
      // Smooth circular-arc cubic Bézier turnaround inside the dead-end turning circle.
      // For a semicircle of radius r = laneOffset, handle = (4/3) * r gives constant curvature (no pinch!).
      const offset = laneOffsetForWidth(inEdge.width);
      const semiHandle = (4 / 3) * Math.max(offset, 3.8);
      p1 = { x: p0.x + t0.x * semiHandle, y: p0.y + t0.y * semiHandle };
      p2 = { x: p3.x + t0.x * semiHandle, y: p3.y + t0.y * semiHandle };
    } else {
      const chord = Math.hypot(p3.x - p0.x, p3.y - p0.y);
      const handle = Math.max(4.5, Math.min(chord * 0.48, 16));
      p1 = { x: p0.x + t0.x * handle, y: p0.y + t0.y * handle };
      p2 = { x: p3.x - t3.x * handle, y: p3.y - t3.y * handle };
    }

    const curve = buildCubicCurve(p0, p1, p2, p3);
    const turnDot = Math.max(-1, Math.min(1, t0.x * t3.x + t0.y * t3.y));
    const maxCurveSpeed = isUTurn
      ? 18
      : turnDot < 0.35
        ? 30
        : turnDot < 0.85
          ? 42
          : vehicle.cruiseSpeed;

    return {
      curve: curve,
      inDist: inDist,
      outDist: outDist,
      isUTurn: isUTurn,
      maxCurveSpeed: maxCurveSpeed,
    };
  }

  // Deterministic check: does the candidate curve collide with ANY other active vehicle?
  function isCurveClear(vehicle, curve, vehicles, pad) {
    const step = 2.0;
    const total = curve.totalLen;
    for (let s = 0; s <= total; s += step) {
      const pose = sampleCurvePose(curve, Math.min(s, total));
      const box = {
        x: pose.x,
        y: pose.y,
        angleRad: pose.angleRad,
        halfLen: vehicle.halfLen,
        halfWid: vehicle.halfWid,
      };
      for (let i = 0; i < vehicles.length; i += 1) {
        const other = vehicles[i];
        if (other.id === vehicle.id) continue;
        if (obbOverlap(box, other, pad)) return false;
      }
    }
    return true;
  }

  // Returns true if `box` would enter the remaining swept path of a vehicle actively turning in `curve`.
  function boxHitsRemainingCurve(box, curveOwner, pad) {
    if (!curveOwner || curveOwner.state !== 'curve' || !curveOwner.curve) return false;
    const curve = curveOwner.curve;
    const total = curve.totalLen;
    const start = Math.max(0, curveOwner.curveDist);
    const step = 2.5;
    for (let s = start; s <= total; s += step) {
      const pose = sampleCurvePose(curve, Math.min(s, total));
      const otherBox = {
        x: pose.x,
        y: pose.y,
        angleRad: pose.angleRad,
        halfLen: curveOwner.halfLen,
        halfWid: curveOwner.halfWid,
      };
      if (obbOverlap(box, otherBox, pad)) return true;
    }
    return false;
  }

  function hasRoomOnExit(vehicle, outEdge, outDir, outDist, vehicles) {
    const needClear = vehicle.halfLen * 2 + SAFE_STOP_GAP + 2.0;
    const exitPose = sampleEdgePose(outEdge, outDist, outDir);
    const exitBox = {
      x: exitPose.x,
      y: exitPose.y,
      angleRad: exitPose.angleRad,
      halfLen: vehicle.halfLen,
      halfWid: vehicle.halfWid,
    };

    for (let i = 0; i < vehicles.length; i += 1) {
      const other = vehicles[i];
      if (other.id === vehicle.id) continue;

      if (other.state === 'edge' && other.edge.id === outEdge.id && other.dir === outDir) {
        const distAhead = outDir >= 0 ? other.dist - outDist : outDist - other.dist;
        if (distAhead >= -vehicle.halfLen && distAhead < needClear + other.halfLen) {
          return false;
        }
      }

      if (obbOverlap(exitBox, other, 0.25)) return false;
    }

    // Dead-end circular-wait prevention: cap vehicles on dead-end edges strictly below
    // single-lane capacity so the return lane can always accept turning vehicles.
    if (outEdge._isDeadEndEdge && outEdge._totalLen > 1) {
      const deadEndEdge = outEdge;
      let countSameDir = 0;
      for (let i = 0; i < vehicles.length; i += 1) {
        const other = vehicles[i];
        if (other.id === vehicle.id) continue;
        if (other.state === 'edge' && other.edge.id === deadEndEdge.id && other.dir === outDir) {
          countSameDir += 1;
        } else if (other.state === 'curve' && other.outEdge.id === deadEndEdge.id && other.outDir === outDir) {
          countSameDir += 1;
        }
      }
      const laneCap = Math.max(1, Math.floor(deadEndEdge._totalLen / (MAX_VEHICLE_HALF_LEN * 2 + SAFE_STOP_GAP + 6)));
      if (countSameDir >= Math.max(1, Math.floor(laneCap * 0.55))) {
        return false;
      }
    }

    return true;
  }

  function createSimulation(graph, options) {
    const opts = options || {};
    const rng = typeof opts.rng === 'function' ? opts.rng : Math.random;

    const rawNodes = Array.isArray(graph && graph.nodes) ? graph.nodes : [];
    const rawEdges = (Array.isArray(graph && graph.edges) ? graph.edges : [])
      .filter(function (e) { return e && Array.isArray(e.points) && e.points.length >= 2; })
      .map(function (e) {
        const copy = {
          id: e.id,
          from: e.from,
          to: e.to,
          kind: e.kind,
          width: typeof e.width === 'number' && e.width > 0 ? e.width : 12,
          points: e.points.map(function (p) { return { x: p.x, y: p.y }; }),
        };
        const geom = buildEdgeSegments(copy);
        copy._segs = geom.segs;
        copy._totalLen = geom.totalLen;
        return copy;
      })
      .filter(function (e) { return e._totalLen > 1; });

    const { clusters, drivingEdges } = buildClusters(rawNodes, rawEdges);

    let totalRoadLength = 0;
    for (let i = 0; i < drivingEdges.length; i += 1) {
      totalRoadLength += drivingEdges[i]._totalLen;
    }

    const vehicles = [];
    let nextId = 1;

    function pickVehicleType() {
      let r = rng() * TOTAL_TYPE_WEIGHT;
      for (let i = 0; i < VEHICLE_TYPES.length; i += 1) {
        r -= VEHICLE_TYPES[i].weight;
        if (r <= 0) return VEHICLE_TYPES[i];
      }
      return VEHICLE_TYPES[0];
    }

    function pickWeightedEdge(pool) {
      let sum = 0;
      for (let i = 0; i < pool.length; i += 1) sum += pool[i]._totalLen;
      if (sum <= 0) return null;
      let target = rng() * sum;
      for (let i = 0; i < pool.length; i += 1) {
        target -= pool[i]._totalLen;
        if (target <= 0) return pool[i];
      }
      return pool[pool.length - 1];
    }

    function setVehiclePose(v, pose) {
      v.x = pose.x;
      v.y = pose.y;
      v.angleRad = pose.angleRad;
      v.angle = pose.angle;
    }

    function collidesAny(v, box, pad) {
      for (let i = 0; i < vehicles.length; i += 1) {
        const other = vehicles[i];
        if (other.id === v.id) continue;
        if (obbOverlap(box, other, pad)) return true;
      }
      return false;
    }

    function spawn(requestedCount) {
      vehicles.length = 0;
      for (let i = 0; i < clusters.length; i += 1) {
        clusters[i].ownerId = null;
        clusters[i].queue.length = 0;
      }

      if (drivingEdges.length === 0) return vehicles;
      const target = typeof requestedCount === 'number' && requestedCount >= 0 ? requestedCount : 24;

      // Filter spawnable edges with enough interior room outside both endpoint stop zones
      const spawnEdges = drivingEdges.filter(function (e) {
        const sFrom = stopSetbackForEdge(e, clusters[e._fromCluster]);
        const sTo = stopSetbackForEdge(e, clusters[e._toCluster]);
        return e._totalLen - sFrom - sTo >= MAX_VEHICLE_HALF_LEN * 2 + 6;
      });
      if (spawnEdges.length === 0) return vehicles;

      for (let n = 0; n < target; n += 1) {
        const type = pickVehicleType();
        const halfLen = type.length / 2;
        const halfWid = type.width / 2;
        let placed = false;

        for (let attempt = 0; attempt < 36; attempt += 1) {
          const edge = pickWeightedEdge(spawnEdges);
          const dir = rng() < 0.5 ? 1 : -1;
          const sFrom = stopSetbackForEdge(edge, clusters[edge._fromCluster]) + halfLen + 4;
          const sTo = stopSetbackForEdge(edge, clusters[edge._toCluster]) + halfLen + 4;
          const minD = sFrom;
          const maxD = edge._totalLen - sTo;
          if (maxD <= minD) continue;

          // On dead-end edges, leave extra breathing room so cars can always turn around
          if (edge._isDeadEndEdge) {
            let countOnDir = 0;
            for (let k = 0; k < vehicles.length; k += 1) {
              if (vehicles[k].edge && vehicles[k].edge.id === edge.id && vehicles[k].dir === dir) {
                countOnDir += 1;
              }
            }
            const cap = Math.max(
              1,
              Math.floor(edge._totalLen / (MAX_VEHICLE_HALF_LEN * 2 + SAFE_STOP_GAP + 10) * 0.55)
            );
            if (countOnDir >= cap) continue;
          }

          const dist = minD + rng() * (maxD - minD);
          const pose = sampleEdgePose(edge, dist, dir);
          const box = {
            x: pose.x,
            y: pose.y,
            angleRad: pose.angleRad,
            halfLen: halfLen,
            halfWid: halfWid,
          };

          let hits = false;
          for (let i = 0; i < vehicles.length; i += 1) {
            if (obbOverlap(box, vehicles[i], SPAWN_EXTRA_GAP * 0.5)) {
              hits = true;
              break;
            }
          }
          if (hits) continue;

          const speed = type.speedMin + rng() * (type.speedMax - type.speedMin);
          const v = {
            id: nextId++,
            kind: type.kind,
            length: type.length,
            width: type.width,
            halfLen: halfLen,
            halfWid: halfWid,
            cruiseSpeed: speed,
            speed: speed * 0.5,
            state: 'edge',
            edge: edge,
            dir: dir,
            dist: dist,
            curve: null,
            curveDist: 0,
            outEdge: null,
            outDir: 1,
            outDist: 0,
            clusterId: null,
            waitTime: 0,
            x: pose.x,
            y: pose.y,
            angleRad: pose.angleRad,
            angle: pose.angle,
          };
          vehicles.push(v);
          placed = true;
          break;
        }
        if (!placed) {
          // Stop gracefully with fewer vehicles if the city cannot fit another cleanly.
          continue;
        }
      }

      return vehicles;
    }

    function removeFromQueue(cluster, vId) {
      const idx = cluster.queue.indexOf(vId);
      if (idx !== -1) cluster.queue.splice(idx, 1);
    }

    function releaseCluster(v) {
      if (v.clusterId === null) return;
      const c = clusters[v.clusterId];
      if (c && c.ownerId === v.id) c.ownerId = null;
      if (c) removeFromQueue(c, v.id);
      v.clusterId = null;
    }

    function shuffledExitsFor(v, cluster) {
      const exits = cluster.exits;
      if (exits.length === 0) return [];
      if (exits.length === 1) return exits.slice();
      // Never U-turn back onto the incoming edge/direction unless cluster is a dead end (1 exit)
      const candidates = exits.filter(function (ex) {
        return !(ex.edge.id === v.edge.id && ex.leaveDir === -v.dir);
      });
      const pool = candidates.length > 0 ? candidates : exits;
      const copy = pool.slice();
      for (let i = copy.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = copy[i];
        copy[i] = copy[j];
        copy[j] = tmp;
      }
      return copy;
    }

    // Distance from vehicle's center to the closest vehicle directly ahead on the same edge+direction.
    function leadGapOnSameLane(v) {
      let bestGap = Infinity;
      for (let i = 0; i < vehicles.length; i += 1) {
        const other = vehicles[i];
        if (other.id === v.id) continue;
        if (other.state === 'edge' && other.edge.id === v.edge.id && other.dir === v.dir) {
          const delta = v.dir >= 0 ? other.dist - v.dist : v.dist - other.dist;
          if (delta > 0) {
            const gap = delta - v.halfLen - other.halfLen;
            if (gap < bestGap) bestGap = gap;
          }
        } else if (other.state === 'curve' && other.outEdge && other.outEdge.id === v.edge.id && other.outDir === v.dir) {
          // Vehicle currently exiting into our lane ahead of us
          const dAhead = v.dir >= 0 ? other.outDist - v.dist : v.dist - other.outDist;
          if (dAhead > 0) {
            const gap = dAhead - v.halfLen - other.halfLen;
            if (gap < bestGap) bestGap = gap;
          }
        }
      }
      return bestGap;
    }

    // Distance to closest vehicle ahead along the vehicle's active curve (if any) or next exit lane.
    function leadGapOnCurve(v) {
      let bestGap = Infinity;
      const remain = v.curve.totalLen - v.curveDist;
      if (v.outEdge) {
        for (let i = 0; i < vehicles.length; i += 1) {
          const other = vehicles[i];
          if (other.id === v.id) continue;
          if (other.state === 'edge' && other.edge.id === v.outEdge.id && other.dir === v.outDir) {
            const deltaOnOut = v.outDir >= 0 ? other.dist - v.outDist : v.outDist - other.dist;
            if (deltaOnOut >= -other.halfLen) {
              const gap = remain + deltaOnOut - v.halfLen - other.halfLen;
              if (gap < bestGap) bestGap = gap;
            }
          }
        }
      }
      return bestGap;
    }

    function targetSpeedFromGap(cruise, gap) {
      if (gap <= SAFE_STOP_GAP) return 0;
      if (gap >= SLOW_DOWN_GAP) return cruise;
      return cruise * ((gap - SAFE_STOP_GAP) / (SLOW_DOWN_GAP - SAFE_STOP_GAP));
    }

    function updateSpeed(v, desiredSpeed, dt) {
      if (desiredSpeed > v.speed) {
        v.speed = Math.min(desiredSpeed, v.speed + MAX_ACCEL * dt);
      } else {
        v.speed = Math.max(desiredSpeed, v.speed - MAX_DECEL * dt);
      }
      if (v.speed < 0.05 && desiredSpeed === 0) v.speed = 0;
    }

    function stepEdgeVehicle(v, dt) {
      const targetClusterId = v.dir >= 0 ? v.edge._toCluster : v.edge._fromCluster;
      const cluster = clusters[targetClusterId];
      const stopSetback = stopSetbackForVehicle(v, v.edge, cluster);
      const stopDist = v.dir >= 0 ? v.edge._totalLen - stopSetback : stopSetback;
      const distToStop = v.dir >= 0 ? stopDist - v.dist : v.dist - stopDist;

      const laneGap = leadGapOnSameLane(v);
      let desired = targetSpeedFromGap(v.cruiseSpeed, laneGap);

      // Slow smoothly approaching the cluster stop line
      if (distToStop <= 26) {
        const approachFactor = Math.max(0, Math.min(1, distToStop / 26));
        desired = Math.min(desired, Math.max(12, v.cruiseSpeed * approachFactor));
      }

      // If at the stop line, try to reserve the junction cluster and enter a clear exit curve
      if (distToStop <= 1.2) {
        if (cluster.queue.indexOf(v.id) === -1) {
          cluster.queue.push(v.id);
        }

        if (cluster.ownerId === null) {
          const orderedExits = shuffledExitsFor(v, cluster);
          let entered = false;
          for (let i = 0; i < orderedExits.length; i += 1) {
            const ex = orderedExits[i];
            const outSetback = Math.min(
              ex.edge._totalLen * 0.38,
              curveSetbackForEdge(ex.edge, cluster) + (cluster.isDeadEnd ? 1.0 : v.halfLen + 1.0)
            );
            const exitDist = ex.leaveDir >= 0 ? Math.min(ex.edge._totalLen, outSetback) : Math.max(0, ex.edge._totalLen - outSetback);
            if (!hasRoomOnExit(v, ex.edge, ex.leaveDir, exitDist, vehicles)) {
              continue;
            }
            const transition = createTransitionCurve(v, v.edge, v.dir, v.dist, ex.edge, ex.leaveDir, cluster);
            if (!isCurveClear(v, transition.curve, vehicles, 0.5)) {
              continue;
            }

            // Reserve cluster & smoothly transition onto the curve!
            cluster.ownerId = v.id;
            removeFromQueue(cluster, v.id);
            v.clusterId = cluster.id;
            v.state = 'curve';
            v.curve = transition.curve;
            v.curveDist = 0;
            v.outEdge = ex.edge;
            v.outDir = ex.leaveDir;
            v.outDist = transition.outDist;
            v.maxCurveSpeed = transition.maxCurveSpeed;
            v.waitTime = 0;
            v.speed = Math.min(v.maxCurveSpeed, Math.max(v.speed, 14));
            entered = true;
            break;
          }

          if (!entered) {
            v.speed = 0;
            v.waitTime += dt;
            return;
          }
          return;
        } else {
          // Cluster currently occupied by another vehicle
          v.speed = 0;
          v.waitTime += dt;
          return;
        }
      }

      // Normal edge cruising with safe following gap and hard OBB safety check
      updateSpeed(v, desired, dt);
      const maxMove = Math.max(0, Math.min(distToStop, laneGap - SAFE_STOP_GAP));
      const move = Math.min(v.speed * dt, maxMove);
      if (move <= 0.0001) {
        v.waitTime += dt;
        return;
      }

      const nextDist = v.dir >= 0 ? v.dist + move : v.dist - move;
      const nextPose = sampleEdgePose(v.edge, nextDist, v.dir);
      const nextBox = {
        x: nextPose.x,
        y: nextPose.y,
        angleRad: nextPose.angleRad,
        halfLen: v.halfLen,
        halfWid: v.halfWid,
      };
      if (collidesAny(v, nextBox, 0.25)) {
        v.speed = 0;
        v.waitTime += dt;
        return;
      }

      // Yield cleanly before entering the swept path of any vehicle actively turning in the ahead cluster
      if (cluster.ownerId !== null && cluster.ownerId !== v.id && distToStop <= 36) {
        let owner = null;
        for (let k = 0; k < vehicles.length; k += 1) {
          if (vehicles[k].id === cluster.ownerId) {
            owner = vehicles[k];
            break;
          }
        }
        if (owner && boxHitsRemainingCurve(nextBox, owner, 0.6)) {
          v.speed = 0;
          v.waitTime += dt;
          return;
        }
      }

      v.dist = nextDist;
      setVehiclePose(v, nextPose);
      v.waitTime = 0;
    }

    function stepCurveVehicle(v, dt) {
      const gapAhead = leadGapOnCurve(v);
      const cap = typeof v.maxCurveSpeed === 'number' ? v.maxCurveSpeed : v.cruiseSpeed * 0.8;
      // Never stall inside the reserved cluster: keep minimum steady clearing speed
      // unless a vehicle right at the exit blocks us.
      let desired = targetSpeedFromGap(cap, gapAhead);
      if (gapAhead > SAFE_STOP_GAP + 2) {
        desired = Math.max(desired, Math.min(cap, 16));
      }
      updateSpeed(v, desired, dt);

      const move = Math.max(0, v.speed * dt);
      const nextCurveDist = v.curveDist + move;

      if (nextCurveDist >= v.curve.totalLen) {
        // Complete transition onto exit edge
        const exitPose = sampleEdgePose(v.outEdge, v.outDist, v.outDir);
        const exitBox = {
          x: exitPose.x,
          y: exitPose.y,
          angleRad: exitPose.angleRad,
          halfLen: v.halfLen,
          halfWid: v.halfWid,
        };
        if (collidesAny(v, exitBox, 0.25)) {
          v.speed = 0;
          v.waitTime += dt;
          return;
        }
        v.edge = v.outEdge;
        v.dir = v.outDir;
        v.dist = v.outDist;
        v.curve = null;
        v.curveDist = 0;
        v.outEdge = null;
        v.state = 'edge';
        setVehiclePose(v, exitPose);
        releaseCluster(v);
        v.waitTime = 0;
        return;
      }

      const nextPose = sampleCurvePose(v.curve, nextCurveDist);
      const nextBox = {
        x: nextPose.x,
        y: nextPose.y,
        angleRad: nextPose.angleRad,
        halfLen: v.halfLen,
        halfWid: v.halfWid,
      };
      if (collidesAny(v, nextBox, 0.25)) {
        v.speed = 0;
        v.waitTime += dt;
        return;
      }

      v.curveDist = nextCurveDist;
      setVehiclePose(v, nextPose);
      v.waitTime = 0;
    }

    function step(dt) {
      let remaining = Math.max(0, dt);
      while (remaining > 0) {
        const sub = Math.min(remaining, MAX_SUBSTEP_DT);
        remaining -= sub;
        // Move vehicles currently inside curves FIRST so clusters clear promptly before waiters try to enter.
        // Mark stepped so a vehicle finishing its curve doesn't also run stepEdgeVehicle in the same sub-step.
        for (let i = 0; i < vehicles.length; i += 1) {
          vehicles[i]._stepped = false;
        }
        for (let i = 0; i < vehicles.length; i += 1) {
          if (vehicles[i].state === 'curve') {
            vehicles[i]._stepped = true;
            stepCurveVehicle(vehicles[i], sub);
          }
        }
        for (let i = 0; i < vehicles.length; i += 1) {
          if (!vehicles[i]._stepped && vehicles[i].state === 'edge') {
            vehicles[i]._stepped = true;
            stepEdgeVehicle(vehicles[i], sub);
          }
        }
      }
    }

    return {
      vehicles: vehicles,
      clusters: clusters,
      drivingEdges: drivingEdges,
      totalRoadLength: totalRoadLength,
      spawn: spawn,
      step: step,
    };
  }

  return {
    CLUSTER_DIST: CLUSTER_DIST,
    VEHICLE_TYPES: VEHICLE_TYPES,
    SAFE_STOP_GAP: SAFE_STOP_GAP,
    laneOffsetForWidth: laneOffsetForWidth,
    obbOverlap: obbOverlap,
    sampleEdgePose: sampleEdgePose,
    createSimulation: createSimulation,
  };
}));
