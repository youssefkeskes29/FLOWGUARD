/* FlowGuard twin engine (JavaScript reference implementation).
 * Same logic, same parameters, same random stream (mulberry32) as unity-project/Assets/FlowGuard/Scripts/LineSimulation.cs.
 * Pure logic: no DOM, no three.js. Runs in the browser (window.FlowGuardEngine) and in Node (module.exports).
 * Every parameter is tagged as measured / hmi / site / assumption.
 */
(function (root) {
  'use strict';

  // random stream (identical in C#)
  function Rng(seed) { this.s = seed >>> 0; }
  Rng.prototype.next = function () { // mulberry32, returns [0,1)
    this.s = (this.s + 0x6D2B79F5) >>> 0;
    var t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1) >>> 0;
    t = (t ^ ((t + Math.imul(t ^ (t >>> 7), t | 61)) >>> 0)) >>> 0;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  Rng.prototype.gauss = function (mean, sd) { // Box-Muller, always consumes 2 draws
    var u1 = 1 - this.next(), u2 = this.next();
    return mean + sd * Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
  };
  Rng.prototype.expo = function (mean) { return -mean * Math.log(1 - this.next()); };

  // parameters (see engine.js)
  function defaultParams() {
    return {
      seed: 20261130,
      shiftS: 8 * 3600,              // assumption: 1 shift of 8 h = planned production time
      daysPerMonth: 22,              // assumption
      recipe: 'STANDARD 650 ML',
      nozzles: 6,                    // measured
      bottleNominalMl: 650,          // measured (label)
      setpoints: [610, 603, 610, 600, 602, 605], // hmi (units unconfirmed, used as relative bias)
      volSdMl: 2.0,                  // assumption
      bottleDiameterMm: 72.0,        // assumption (to measure)
      nozzlePitchMm: 72.5,           // assumption (to measure) -> mismatch 0.5 mm
      neckTolMm: 5.0,                // assumption: (neck ID - nozzle OD)/2
      offsetNoiseSdMm: 0.8,          // assumption: rail play + ovality
      driftRateMmPerMin: 0.04,       // assumption: rail slip ramp (mm of mismatch per run-minute)
      driftMaxMm: 1.2,               // assumption
      driftRatePerRunH: 0.38,        // assumption (calibrated -> ~6 spills/day baseline)
      // cycle (measured 18 s per 6 bottles = 12 s fill + 6 s index)
      indexS: 4.0, releaseS: 2.0, indexNoiseSdS: 0.4, fillS: 12.0,
      pumpSpeed: 30, pumpSlowSpeed: 12, fillSlowPct: 70, // hmi
      idealCycleS: 18.0,
      ibcCapacityL: 1000,            // measured (IBC)
      ibcStartL: 1000,
      // energy (assumption)
      pumpW: 750, conveyorW: 180, baseW: 150,
      // stop model per mode: rates per RUN hour, durations in s (assumption, calibrated)
      AS_IS: {
        setupS: 2400, alarmRate: 10, alarmS: 12, jamRate: 2.4, jamMeanS: 132,
        starveRate: 4, starveMeanS: 180, cleanS: 60, ibcDryS: 240, ibcChangeS: 90,
        realignS: 600, spillsToReact: 3, centreAtSetup: false, camera: false, levelSensor: false, conditionMonitoring: false,
        alignWarnMm: 3.5, alignWindow: 5, reactBatches: 2, ibcWarnMin: 10
      },
      TO_BE: {
        setupS: 900, alarmRate: 7, alarmS: 12, jamRate: 1.92, jamMeanS: 132,
        starveRate: 4, starveMeanS: 90, cleanS: 60, ibcDryS: 0, ibcChangeS: 90,
        realignS: 180, spillsToReact: 3, centreAtSetup: true, camera: true, levelSensor: true, conditionMonitoring: true,
        alignWarnMm: 3.5, alignWindow: 5, reactBatches: 2, ibcWarnMin: 10
      },
      faults: { airDropS: 900, airFixS: 180, airAlarmMult: 5, airNoiseMult: 1.8, vibS: 1200, vibJamMult: 4, vibCheckS: 300 } // assumption
    };
  }

  var PHASES = ['INDEXING', 'FILL_FAST', 'FILL_SLOW', 'RELEASING'];
  var DOWNTIME_REASONS = { OTHER: 1, JAM: 1, CLEANING: 1, SPILL: 1, IBC_CHANGE: 1, MAINTENANCE: 1 };

  function Engine(params) {
    this.p = params || defaultParams();
    this.listeners = { batch: [], alert: [], shift: [] };
    this.reset(this.p.seed, 'AS_IS');
  }

  Engine.prototype.on = function (ev, fn) { this.listeners[ev].push(fn); };
  Engine.prototype.emit = function (ev, obj) { var l = this.listeners[ev]; for (var i = 0; i < l.length; i++) l[i](obj); };

  Engine.prototype.reset = function (seed, mode) {
    var p = this.p;
    this.rng = new Rng(seed === undefined ? p.seed : seed);
    this.mode = mode || this.mode || 'AS_IS';
    this.paused = false;
    this.totalCounter = 24213;      // hmi
    this.batchId = 0; this.alertSeq = 0; this.shiftNo = 0;
    this.ibcL = p.ibcStartL;
    this.mismatch = p.nozzlePitchMm - p.bottleDiameterMm;
    this.centreShift = 0;
    this.drift = { active: false, runS: 0 };
    this.air = { active: false, elapsedS: 0, bar: 6.0 };
    this.vib = { g: 0.35, leftS: 0, alerted: false };
    // hazard countdowns in "standard run seconds"
    this.cd = { alarm: 0, jam: 0, starve: 0, drift: 0 };
    this.cd.alarm = this.rng.expo(3600 / p[this.mode].alarmRate);
    this.cd.jam = this.rng.expo(3600 / p[this.mode].jamRate);
    this.cd.starve = this.rng.expo(3600 / p[this.mode].starveRate);
    this.cd.drift = this.rng.expo(3600 / p.driftRatePerRunH);
    this.alertsActive = {};
    this.lastShift = null;
    this.startShift();
  };

  Engine.prototype.cfg = function () { return this.p[this.mode]; };

  Engine.prototype.startShift = function () {
    this.shiftNo++;
    this.t = 0;
    this.k = { runS: 0, batches: 0, good: 0, spilled: 0, inputB: 0, energyWh: 0, lostL: 0, stopS: {}, stops: {}, idealS: 0 };
    this.spillTimes = [];
    this.recentOffsets = [];
    this.pendingRealignIn = -1;
    this.queue = [];
    this.batch = null;
    this.activity = null;
    // shift start-up / format setup (manual in baseline, guided in FlowGuard)
    this.pushStop('CHANGEOVER', 'CHANGEOVER', this.cfg().setupS, 'setup');
    this.nextActivity();
  };

  Engine.prototype.pushStop = function (state, reason, durS, tag) {
    if (durS > 0) this.queue.push({ state: state, reason: reason, durS: durS, tag: tag || '' });
  };

  Engine.prototype.setMode = function (mode) {
    if (mode !== 'AS_IS' && mode !== 'TO_BE') return;
    this.mode = mode;
  };

  Engine.prototype.offsetMean = function (k) { // k = 1..6, mm, + = towards exit stopper
    var d = this.mismatch + this.driftMm();
    return (k - 1) * d - this.centreShift;
  };
  Engine.prototype.driftMm = function () {
    if (!this.drift.active) return 0;
    return Math.min(this.p.driftMaxMm, this.p.driftRateMmPerMin * this.drift.runS / 60);
  };

  Engine.prototype.realign = function () { // operator re-sets guide rails / stopper
    this.drift.active = false; this.drift.runS = 0;
    this.centreShift = this.cfg().centreAtSetup ? 2.5 * this.mismatch : 0;
    this.spillTimes = []; this.recentOffsets = []; this.pendingRealignIn = -1;
    delete this.alertsActive.ALIGN_DRIFT;
  };

  Engine.prototype.alert = function (severity, code, message, asset, value, threshold) {
    this.alertSeq++;
    var a = { ts: new Date().toISOString(), src: 'twin', id: 'twin-' + this.alertSeq, severity: severity, code: code,
      message: message, asset: asset, acknowledged: false };
    if (value !== undefined) a.value = Math.round(value * 100) / 100;
    if (threshold !== undefined) a.threshold = threshold;
    this.emit('alert', a);
  };

  // activities
  Engine.prototype.nextActivity = function () {
    if (this.queue.length > 0) {
      var s = this.queue.shift();
      if (s.tag === 'setup' || s.tag === 'realign') this.realign();
      if (s.tag === 'ibc') this.ibcL = this.p.ibcCapacityL; // refilled when the change completes (simplified)
      this.activity = { kind: 'STOP', state: s.state, reason: s.reason, left: s.durS, total: s.durS, tag: s.tag };
      this.k.stops[s.reason] = (this.k.stops[s.reason] || 0) + 1;
      return;
    }
    this.startCycle();
  };

  Engine.prototype.startCycle = function () {
    var p = this.p, rng = this.rng, n = p.nozzles;
    var idx = p.indexS + Math.abs(rng.gauss(0, p.indexNoiseSdS));
    var fastShare = (p.fillSlowPct / p.pumpSpeed) / (p.fillSlowPct / p.pumpSpeed + (100 - p.fillSlowPct) / p.pumpSlowSpeed);
    var durs = [idx, p.fillS * fastShare, p.fillS * (1 - fastShare), p.releaseS];
    var offsets = [], volumes = [], spilled = [], sumSp = 0, i;
    for (i = 0; i < n; i++) sumSp += p.setpoints[i];
    var meanSp = sumSp / n, doseL = 0;
    for (i = 0; i < n; i++) {
      var off = this.offsetMean(i + 1) + rng.gauss(0, p.offsetNoiseSdMm * (this.air.active ? p.faults.airNoiseMult : 1));
      var vol = p.bottleNominalMl * p.setpoints[i] / meanSp + rng.gauss(0, p.volSdMl);
      offsets.push(off);
      doseL += vol / 1000;
      if (Math.abs(off) > p.neckTolMm) { spilled.push(i + 1); vol = vol * (0.4 + 0.4 * rng.next()); }
      volumes.push(vol);
    }
    this.ibcL = Math.max(0, this.ibcL - doseL);
    this.k.inputB += n;
    this.batchId++;
    this.batch = { id: this.batchId, offsets: offsets, volumes: volumes, spilled: spilled, cycleS: durs[0] + durs[1] + durs[2] + durs[3] };
    this.activity = { kind: 'CYCLE', phase: 0, left: durs[0], durs: durs, elapsed: 0 };
  };

  Engine.prototype.finishBatch = function () {
    var b = this.batch, p = this.p, c = this.cfg(), i;
    var good = p.nozzles - b.spilled.length;
    this.k.batches++; this.k.good += good; this.k.spilled += b.spilled.length; this.k.idealS += p.idealCycleS;
    this.k.lostL += b.spilled.length * p.bottleNominalMl / 1000;
    this.totalCounter += p.nozzles;
    var round = function (x) { return Math.round(x * 100) / 100; };
    this.emit('batch', { ts: new Date().toISOString(), src: 'twin', batchId: b.id, cycleS: round(b.cycleS),
      volumesMl: b.volumes.map(round), offsetsMm: b.offsets.map(round), spilledNozzles: b.spilled.slice(), ok: b.spilled.length === 0 });

    // decide what happens before the next cycle (order matters for reproducibility)
    if (b.spilled.length > 0) {
      for (i = 0; i < b.spilled.length; i++) {
        this.alert('ALARM', 'SPILL_DETECTED', 'Spill at nozzle ' + b.spilled[i] + (c.camera ? ' (camera)' : ' (seen by operator)'),
          'nozzle-' + b.spilled[i], b.offsets[b.spilled[i] - 1], p.neckTolMm);
        this.spillTimes.push(this.k.runS);
      }
      this.pushStop('CLEANING', 'CLEANING', c.cleanS, 'clean');
    }
    // baseline rule: operator re-aligns after N spills within 30 run-minutes
    var now = this.k.runS;
    this.spillTimes = this.spillTimes.filter(function (t) { return now - t <= 1800; });
    if (!c.camera && this.spillTimes.length >= c.spillsToReact) this.pushStop('STOPPED', 'SPILL', c.realignS, 'realign');
    // FlowGuard rule: camera sees the trend before it spills
    if (c.camera) {
      this.recentOffsets.push(b.offsets.slice());
      if (this.recentOffsets.length > c.alignWindow) this.recentOffsets.shift();
      if (this.pendingRealignIn < 0 && this.recentOffsets.length === c.alignWindow) {
        var worst = 0, worstK = 1;
        for (var k = 0; k < p.nozzles; k++) {
          var m = 0;
          for (var j = 0; j < this.recentOffsets.length; j++) m += this.recentOffsets[j][k];
          m /= this.recentOffsets.length;
          if (Math.abs(m) > Math.abs(worst)) { worst = m; worstK = k + 1; }
        }
        if (Math.abs(worst) > c.alignWarnMm) {
          this.alertsActive.ALIGN_DRIFT = true;
          this.alert('WARNING', 'ALIGN_DRIFT', 'Bottle ' + worstK + ' drifting ' + worst.toFixed(1) + ' mm from nozzle axis: re-align guide rail',
            'nozzle-' + worstK, Math.abs(worst), c.alignWarnMm);
          this.pendingRealignIn = c.reactBatches;
        }
      } else if (this.pendingRealignIn > 0) {
        this.pendingRealignIn--;
        if (this.pendingRealignIn === 0) this.pushStop('STOPPED', 'SPILL', c.realignS, 'realign');
      }
    }
    // IBC
    var batchL = p.nozzles * p.bottleNominalMl / 1000;
    if (c.levelSensor && !this.alertsActive.IBC_LOW && this.minutesToEmpty() !== null && this.minutesToEmpty() < c.ibcWarnMin) {
      this.alertsActive.IBC_LOW = true;
      this.alert('WARNING', 'IBC_LOW', 'IBC empty in ' + Math.round(this.minutesToEmpty()) + ' min: prepare the next tank', 'ibc', this.minutesToEmpty(), c.ibcWarnMin);
    }
    if (this.ibcL < batchL) {
      if (c.ibcDryS > 0) {
        this.alert('CRITICAL', 'IBC_EMPTY', 'IBC ran dry: pump sucking air', 'ibc', this.ibcL, 0);
        this.pushStop('FAULT', 'IBC_CHANGE', c.ibcDryS, 'dry');
      }
      this.pushStop('STOPPED', 'IBC_CHANGE', c.ibcChangeS, 'ibc');
      delete this.alertsActive.IBC_LOW;
    }
    // vibration fault: FlowGuard inspects once alerted
    if (this.vib.leftS > 0 && c.conditionMonitoring && !this.vib.alerted) {
      this.vib.alerted = true;
      this.alert('WARNING', 'VIBRATION_HIGH', 'Filler vibration ' + this.vib.g.toFixed(2) + ' g RMS: inspect conveyor drive', 'conveyor', this.vib.g, 0.8);
      this.pushStop('STOPPED', 'MAINTENANCE', this.p.faults.vibCheckS, 'vibfix');
    }
    // hazard-based stops (one countdown each, redrawn after firing)
    if (this.cd.alarm <= 0) { this.pushStop('FAULT', 'OTHER', c.alarmS, 'alarm'); this.cd.alarm = this.rng.expo(3600 / c.alarmRate); }
    if (this.cd.jam <= 0) { this.pushStop('STOPPED', 'JAM', this.rng.expo(c.jamMeanS), 'jam'); this.cd.jam = this.rng.expo(3600 / c.jamRate); }
    if (this.cd.starve <= 0) { this.pushStop('IDLE', 'NO_BOTTLES', this.rng.expo(c.starveMeanS), 'starve'); this.cd.starve = this.rng.expo(3600 / c.starveRate); }
    if (this.cd.drift <= 0) {
      this.drift.active = true; // rail starts slipping (no stop by itself)
      this.cd.drift = this.rng.expo(3600 / p.driftRatePerRunH);
    }
  };

  // time advance (exact, tick-size independent)
  Engine.prototype.step = function (dt) {
    if (this.paused) return;
    var guard = 0;
    while (dt > 1e-9 && guard++ < 100000) {
      var a = this.activity;
      var h = Math.min(dt, a.left, this.p.shiftS - this.t);
      this.advance(h);
      dt -= h; this.t += h; a.left -= h;
      if (this.t >= this.p.shiftS - 1e-9) { this.endShift(); continue; }
      if (a.left <= 1e-9) {
        if (a.kind === 'CYCLE') {
          a.phase++;
          if (a.phase < 4) { a.left = a.durs[a.phase]; }
          else { this.finishBatch(); this.batch = null; this.nextActivity(); }
        } else { this.nextActivity(); }
      }
    }
  };

  Engine.prototype.advance = function (h) {
    var p = this.p, a = this.activity, c = this.cfg();
    var w = p.baseW;
    if (a.kind === 'CYCLE') {
      this.k.runS += h;
      a.elapsed += h;
      w += p.conveyorW + ((a.phase === 1 || a.phase === 2) ? p.pumpW : 0);
      var alarmMult = this.air.active ? p.faults.airAlarmMult : 1;
      var jamMult = this.vib.leftS > 0 ? p.faults.vibJamMult : 1;
      this.cd.alarm -= h * alarmMult; this.cd.jam -= h * jamMult; this.cd.starve -= h;
      if (this.drift.active) this.drift.runS += h; else this.cd.drift -= h;
    } else {
      this.k.stopS[a.reason] = (this.k.stopS[a.reason] || 0) + h;
    }
    this.k.energyWh += w * h / 3600;
    if (this.air.active) { // baseline: lasts until someone notices; FlowGuard: fixed quickly after the alert
      this.air.elapsedS += h;
      if (this.air.elapsedS >= (c.conditionMonitoring ? p.faults.airFixS : p.faults.airDropS)) { this.air.active = false; this.air.bar = 6.0; this.air.elapsedS = 0; }
    }
    if (this.vib.leftS > 0) {
      this.vib.leftS -= h;
      if (this.vib.alerted && a.kind === 'STOP' && a.tag === 'vibfix' && a.left - h <= 1e-9) this.vib.leftS = 0;
      if (this.vib.leftS <= 0) { this.vib.leftS = 0; this.vib.g = 0.35; this.vib.alerted = false; }
    }
  };

  Engine.prototype.endShift = function () {
    this.lastShift = this.summary();
    this.emit('shift', this.lastShift);
    this.startShift();
  };

  // fault injection (SimCommand INJECT_FAULT)
  Engine.prototype.inject = function (f) {
    var c = this.cfg();
    switch (f) {
      case 'MISALIGN': this.drift.active = true; this.drift.runS = Math.max(this.drift.runS, 0.6 / this.p.driftRateMmPerMin * 60); break;
      case 'IBC_EMPTY': this.ibcL = Math.min(this.ibcL, 2); break;
      case 'AIR_DROP':
        this.air.active = true; this.air.elapsedS = 0; this.air.bar = 3.8;
        if (c.conditionMonitoring) this.alert('ALARM', 'AIR_PRESSURE_LOW', 'Air pressure 3.8 bar (min 5.5): stoppers may misfire', 'pneumatics', 3.8, 5.5);
        break;
      case 'VIBRATION': this.vib.leftS = this.p.faults.vibS; this.vib.g = 1.45; this.vib.alerted = false; break;
      case 'JAM': this.queue.unshift({ state: 'STOPPED', reason: 'JAM', durS: 120, tag: 'jam' }); this.interrupt(); break;
      case 'CLEANING': this.queue.unshift({ state: 'CLEANING', reason: 'CLEANING', durS: c.cleanS, tag: 'clean' }); this.interrupt(); break;
    }
  };
  Engine.prototype.interrupt = function () { // abort current cycle (bottles stay in place) and run the queued stop
    if (this.activity && this.activity.kind === 'CYCLE') { this.batch = null; this.nextActivity(); }
  };

  Engine.prototype.command = function (cmd) { // SimCommand from the dashboard
    if (!cmd || !cmd.cmd) return;
    switch (cmd.cmd) {
      case 'SET_MODE': this.setMode(cmd.arg); break;
      case 'INJECT_FAULT': this.inject(cmd.arg); break;
      case 'RESET': this.reset(typeof cmd.arg === 'number' ? cmd.arg : this.p.seed, this.mode); break;
      case 'PAUSE': this.paused = true; break;
      case 'RESUME': this.paused = false; break;
    }
  };

  // outputs
  Engine.prototype.minutesToEmpty = function () {
    if (!this.cfg().levelSensor) return null; // baseline: no level sensor, nobody knows
    var lPerMin = this.p.nozzles * this.p.bottleNominalMl / 1000 / this.p.idealCycleS * 60;
    return this.ibcL / lPerMin;
  };

  Engine.prototype.kpi = function () {
    var k = this.k, t = Math.max(this.t, 1e-6);
    var A = k.runS / t, P = k.runS > 0 ? Math.min(1, k.idealS / k.runS) : 0;
    var tot = k.good + k.spilled, Q = tot > 0 ? k.good / tot : 1;
    return { availability: A * 100, performance: P * 100, quality: Q * 100, oee: A * P * Q * 100,
      bottlesPerHour: k.good / (t / 3600), energyWhPerBottle: k.good > 0 ? k.energyWh / k.good : 0 };
  };

  Engine.prototype.summary = function () {
    var k = this.k, kp = this.kpi(), down = 0, r;
    for (r in k.stopS) if (DOWNTIME_REASONS[r]) down += k.stopS[r];
    return { shift: this.shiftNo, mode: this.mode, plannedMin: this.t / 60, runMin: k.runS / 60,
      availability: kp.availability, performance: kp.performance, quality: kp.quality, oee: kp.oee,
      bottles: k.good, spills: k.spilled, productLostL: k.lostL, downtimeMin: down / 60,
      downtimeHPerMonth: down / 3600 * this.p.daysPerMonth, energyWhPerBottle: kp.energyWhPerBottle,
      stopMin: Object.keys(k.stopS).reduce(function (o, key) { o[key] = k.stopS[key] / 60; return o; }, {}),
      stopCount: JSON.parse(JSON.stringify(k.stops)) };
  };

  Engine.prototype.state = function () {
    var p = this.p, a = this.activity, b = this.batch, i;
    var phase = 'LOADING', progress = 0, st = 'RUNNING', reason, frac = 0;
    if (a.kind === 'CYCLE') {
      phase = PHASES[a.phase];
      var tot = a.durs[0] + a.durs[1] + a.durs[2] + a.durs[3];
      progress = Math.min(1, a.elapsed / tot);
      frac = 1 - a.left / a.durs[a.phase];
    } else { st = a.state; reason = a.reason; frac = a.total > 0 ? 1 - a.left / a.total : 0; }
    var nozzles = [];
    for (i = 0; i < p.nozzles; i++) {
      var fill = 0, off = 0, spill = false;
      if (b && a.kind === 'CYCLE') {
        off = b.offsets[i];
        if (a.phase === 1) fill = p.fillSlowPct * (1 - a.left / a.durs[1]);
        else if (a.phase === 2) fill = p.fillSlowPct + (100 - p.fillSlowPct) * (1 - a.left / a.durs[2]);
        else if (a.phase === 3) fill = 100;
        spill = b.spilled.indexOf(i + 1) >= 0 && a.phase >= 1;
        if (spill) fill = Math.min(fill, 60);
      }
      nozzles.push({ id: i + 1, on: true, setpointMl: p.setpoints[i], fillPct: Math.round(fill * 10) / 10, offsetMm: Math.round(off * 100) / 100, spill: spill });
    }
    var engaged = a.kind === 'CYCLE' ? { input: a.phase !== 0, middle: a.phase !== 0, output: a.phase !== 3 } : { input: true, middle: true, output: true };
    var kp = this.kpi(), mte = this.minutesToEmpty();
    var s = { ts: new Date().toISOString(), src: 'twin', mode: this.mode, recipe: p.recipe, state: st, phase: phase,
      phaseProgress: Math.round(progress * 1000) / 1000, pumpSpeed: p.pumpSpeed, pumpSlowSpeed: p.pumpSlowSpeed, fillSlowPct: p.fillSlowPct,
      nozzles: nozzles, stoppers: engaged,
      counters: { input: this.k.inputB, output: this.k.good, shift: this.k.good + this.k.spilled, total: this.totalCounter, spillsShift: this.k.spilled },
      ibc: { levelPct: Math.round(this.ibcL / p.ibcCapacityL * 1000) / 10, litres: Math.round(this.ibcL * 10) / 10, minutesToEmpty: mte === null ? null : Math.round(mte * 10) / 10 },
      kpi: { availability: r1(kp.availability), performance: r1(kp.performance), quality: r1(kp.quality), oee: r1(kp.oee), bottlesPerHour: Math.round(kp.bottlesPerHour), energyWhPerBottle: Math.round(kp.energyWhPerBottle * 100) / 100 },
      // extras (allowed: unknown fields are ignored by other layers)
      phaseFrac: Math.max(0, Math.min(1, frac)), shiftTimeS: Math.round(this.t), shiftNo: this.shiftNo, airBar: this.air.bar, vibrationG: this.vib.g };
    if (reason) s.stopReason = reason;
    return s;
  };
  function r1(x) { return Math.round(x * 10) / 10; }

  var api = { Engine: Engine, Rng: Rng, defaultParams: defaultParams };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FlowGuardEngine = api;
})(typeof window !== 'undefined' ? window : this);
