/**
 * LINE-02: 遠心分離ストレッチ試験 (Centrifugal Stretch Tension Test)
 *
 * One-button hold-and-release tension control minigame (Hold Click/Tap, Space, or Z):
 * - Specimen No.001 is suspended inside a high-speed rotating industrial centrifuge drum.
 * - Centrifugal force continuously stretches the mochi outward toward 100% (TEAR LIMIT).
 * - Holding the button makes the mochi contract inward against centrifugal pull.
 * - Keep the tension needle inside the monitor-green target zone near the breaking limit
 *   to harvest endurance data (+1 PT per cycle).
 * - Escalating RPM introduces telegraphed TURBO SURGE and AIR BRAKE pulses.
 * - Reaching 100% snaps the mochi into two deadpan halves; dropping to 0% locks up the core!
 */

import { MochiActor } from '../core/mochi.js?v=2';
import { LOGICAL_WIDTH } from '../core/renderer.js?v=3';

export const LINE02_META = {
  id: 'line02',
  code: 'LINE-02',
  name: '遠心分離ストレッチ試験',
  shortDesc: '高速回転ドラムの遠心力に抗い、ちぎれる限界寸前で収縮を維持する耐久プロトコル。',
  tags: ['長押し', '張力制御', '1ボタン'],
  passThreshold: 10,
  passUnit: 'PT',
  scoreLabel: '維持スコア',
  controlsHint: '長押しで収縮／離すと遠心伸長・緑の限界維持ゾーンをキープせよ',
  playable: true,
};

const DRUM_CX = LOGICAL_WIDTH / 2;
const DRUM_CY = 80;
const DRUM_OUTER_R = 52;
const DRUM_INNER_R = 43;

const GAUGE_X = 56;
const GAUGE_Y = 153;
const GAUGE_W = 208;
const GAUGE_H = 11;

const HARVEST_AI_LOGS = [
  (n, rpm) => `遠心張力データ採取 +1（累計 ${String(n).padStart(2, '0')} PT / ${rpm} RPM）。検体異常ナシ。`,
  (n, rpm) => `伸長率限界域ヲ維持中（${String(n).padStart(2, '0')} PT）。検体ノ真顔精度：100.0%。`,
  (n, rpm) => `高速回転 ${rpm} RPM。繊維破断兆候ナシ。張力ログ ${String(n).padStart(2, '0')} PT。`,
  (n, rpm) => `検体No.001（無印）、異次元ノ粘性ヲ記録（${String(n).padStart(2, '0')} PT突破）。`,
];

export function evaluateLine02Report(score, failReason) {
  let recoveryRate;
  if (score === 0) {
    recoveryRate = failReason === 'tear' ? '92.4%' : '95.1%';
  } else if (score < 10) {
    recoveryRate = `${(95.4 + score * 0.35).toFixed(1)}%`;
  } else if (score < 18) {
    recoveryRate = `${Math.min(99.8, 98.9 + (score - 10) * 0.11).toFixed(1)}%`;
  } else {
    recoveryRate = '99.9%';
  }

  let comment;
  if (score === 0) {
    comment =
      failReason === 'tear'
        ? '初期回転ニテ即座ニ破断。二分割後モ片側ガ真顔ヲ維持。'
        : '過度ナ収縮ニヨリ中心軸ロックアップ。検体ガ硬球化シマシタ。';
  } else if (score < 10) {
    comment =
      failReason === 'tear'
        ? '破断面ノ自己融着確認。但シ合格基準（10PT）未達。再回転ヲ推奨。'
        : '過収縮ニテ緊急停止。張力制御精度ノ向上ガ必要デス。';
  } else if (score < 18) {
    comment = '合格基準達成。高G環境下デモ検体No.001（無印）ノ粘弾性ハ極めて優秀。';
  } else if (score < 28) {
    comment = '警告：遠心ドラム駆動軸ガ過熱中。餅ノ張力ガ設計上限ヲ超過。';
  } else {
    comment = 'シンギュラリティ級伸長耐性確認。当該検体ハ宇宙エレベーター材ニ転用可能。';
  }

  return { recoveryRate, comment };
}

export class Line02CentrifugeGame {
  constructor({ renderer, audio, state, onStatusText, onFinish }) {
    this.renderer = renderer;
    this.audio = audio;
    this.state = state;
    this.onStatusText = onStatusText;
    this.onFinish = onFinish;

    this._destroyed = false;
    this._unsubUpdate = null;

    // Core gameplay state
    this.score = 0;
    this.phase = 'INTRO'; // INTRO | ACTIVE | FAIL_ANIM | FINISHED
    this.phaseTimer = 0.72;
    this.failReason = null; // 'tear' | 'clench'

    // Hold input state
    this.isHolding = false;

    // Tension physics (0 .. 100)
    this.tension = 56;
    this.tensionVel = 0;

    // Target sweet-spot zone (percentage of 0..100 gauge)
    this.zoneMin = 48;
    this.zoneMax = 82;
    this._zoneTargetCenter = 65;
    this._zoneHalfWidth = 17;

    // Data harvest progress (fills 0 -> 1 inside green zone for +1 PT)
    this.harvestProgress = 0;
    this._creakCooldown = 0;
    this._sparkCooldown = 0;

    // Rotor visual state
    this.rotorAngle = 0;
    this.rpm = 1200;

    // 45-second escalating endurance clock
    this.elapsedTime = 0;
    this.overloadAnnounced = false;

    // Dynamic centrifugal surge / air-brake events
    this.eventMode = 'NONE'; // NONE | WARN_SURGE | SURGE | WARN_BRAKE | BRAKE
    this.eventTimer = 2.8;
    this.lampBlink = 0;

    // Torn halves physics state (used on tear failure)
    this.tornHalves = null;

    this._setupScene();
    this._setStatus('LINE-02 起動。遠心ドラム加速中。長押シデ収縮シ緑ゾーンヲ維持セヨ。');
  }

  _setupScene() {
    const PIXI = window.PIXI;
    this.renderer.clearScene();

    this._updateBg = this.renderer.buildFactoryBackground();

    // Machine layer: centrifuge housing, rotating drum, clamps, tension gauge
    this.drumStaticGfx = new PIXI.Graphics();
    this.drumRotorGfx = new PIXI.Graphics();
    this.clampGfx = new PIXI.Graphics();
    this.gaugeGfx = new PIXI.Graphics();

    this.renderer.layers.machine.addChild(this.drumStaticGfx);
    this.renderer.layers.machine.addChild(this.drumRotorGfx);
    this.renderer.layers.machine.addChild(this.clampGfx);
    this.renderer.layers.machine.addChild(this.gaugeGfx);

    // Protagonist Mochi suspended at the heart of the centrifuge drum
    this.mochi = new MochiActor(DRUM_CX, DRUM_CY + 12);
    this.mochi.setShadowVisible(false);
    this.renderer.layers.actor.addChild(this.mochi.container);

    // Container for snapped mochi halves on tear failure
    this.tornGfx = new PIXI.Graphics();
    this.renderer.layers.actor.addChild(this.tornGfx);

    // Additive speed arcs & glow in fx layer
    this.centrifugeFxGfx = new PIXI.Graphics();
    this.centrifugeFxGfx.blendMode = PIXI.BLEND_MODES.ADD;
    this.renderer.layers.fx.addChild(this.centrifugeFxGfx);

    // Crisp 3x high-legibility in-canvas HUD
    this.hudContainer = new PIXI.Container();
    this.renderer.layers.fx.addChild(this.hudContainer);

    this.scoreText = this.renderer.createHudText('SCORE 00', {
      fontSize: 11,
      fill: 0x38e54d,
      letterSpacing: 0.8,
    });
    this.scoreText.x = 22;
    this.scoreText.y = 16;
    this.hudContainer.addChild(this.scoreText);

    this.timerText = this.renderer.createHudText('00.0s', {
      fontSize: 9,
      fill: 0xb8c6db,
      letterSpacing: 0.6,
    });
    this.timerText.anchor.set(0.5, 0);
    this.timerText.x = DRUM_CX;
    this.timerText.y = 16;
    this.hudContainer.addChild(this.timerText);

    this.rpmText = this.renderer.createHudText('1200 RPM', {
      fontSize: 10,
      fill: 0xf4b41b,
      letterSpacing: 0.8,
    });
    this.rpmText.anchor.set(1, 0);
    this.rpmText.x = LOGICAL_WIDTH - 22;
    this.rpmText.y = 16;
    this.hudContainer.addChild(this.rpmText);

    this.zoneBadge = this.renderer.createHudText('HOLD: 収縮 / RELEASE: 伸長', {
      fontSize: 9.5,
      fill: 0xc2cfe0,
      strokeThickness: 3,
      letterSpacing: 0.5,
    });
    this.zoneBadge.anchor.set(0.5, 0);
    this.zoneBadge.x = LOGICAL_WIDTH / 2;
    this.zoneBadge.y = 136;
    this.hudContainer.addChild(this.zoneBadge);

    this.calloutLabel = this.renderer.createHudText('', {
      fontSize: 12,
      fill: 0x38e54d,
      strokeThickness: 3.2,
      letterSpacing: 0.8,
    });
    this.calloutLabel.anchor.set(0.5, 0.5);
    this.calloutLabel.x = DRUM_CX;
    this.calloutLabel.y = 44;
    this.calloutLabel.visible = false;
    this.calloutTimer = 0;
    this.hudContainer.addChild(this.calloutLabel);

    this._drawStaticHousing();
    this._drawRotor();
    this._drawClamps();
    this._drawGauge();

    this._unsubUpdate = this.renderer.onUpdate((dt) => this._update(dt));
  }

  _setStatus(text) {
    if (this.onStatusText) this.onStatusText(text);
  }

  _showCallout(text, color = 0x38e54d, duration = 0.5, y = 42) {
    this.calloutLabel.text = text;
    this.calloutLabel.style.fill = color;
    this.calloutLabel.y = y;
    this.calloutLabel.visible = true;
    this.calloutTimer = duration;
  }

  /**
   * 1-button hold state handler (called by main.js on pointerdown/up & keydown/up).
   */
  handleActionHold(holding) {
    if (this._destroyed) return;
    const next = Boolean(holding);
    if (next && !this.isHolding && this.phase === 'ACTIVE') {
      // Subtle tactile squish cue on engaging contraction
      this.audio.playMochiDeform('poke');
    }
    this.isHolding = next;
  }

  /**
   * Compatibility no-op for tap hook (LINE-02 uses handleActionHold).
   */
  handleActionInput() {
    // Handled continuously via handleActionHold
  }

  _computeTargetRpm() {
    const prog = Math.min(1.4, this.elapsedTime / 40);
    const overload = Math.max(0, (this.elapsedTime - 26) / 14);
    const base = 1300 + prog * 3400 + overload * overload * 2800;
    if (this.eventMode === 'SURGE') return Math.round(base * 1.48);
    if (this.eventMode === 'BRAKE') return Math.round(base * 0.34);
    return Math.round(base);
  }

  _triggerFail(reason) {
    this.failReason = reason;
    this.phase = 'FAIL_ANIM';
    this.phaseTimer = 0.92;
    this.isHolding = false;
    this.eventMode = 'NONE';
    this.state.addStress(1);

    if (reason === 'tear') {
      this.tension = 100;
      this.audio.playStretchSnapFail();
      this.renderer.shake(7.0, 0.34);
      this.renderer.flash(0.85);
      this.renderer.emitSparks(DRUM_CX, DRUM_CY, 22, {
        color: 0xff5252,
        altColor: 0xf4b41b,
        speedMin: 40,
        speedMax: 160,
        spreadUp: false,
      });
      this.renderer.emitShockwave(DRUM_CX, DRUM_CY, {
        color: 0xff5252,
        startRx: 10,
        startRy: 6,
        endRx: 52,
        endRy: 26,
        life: 0.30,
      });

      // Hide intact mochi and launch two bouncing torn halves inside the drum!
      this.mochi.container.visible = false;
      this.tornHalves = {
        lx: DRUM_CX - 14,
        ly: DRUM_CY,
        lvx: -88,
        lvy: -14,
        rx: DRUM_CX + 14,
        ry: DRUM_CY,
        rvx: 88,
        rvy: -10,
      };
      this._showCallout('SNAPPED // 破断分離！', 0xff5252, 0.9, 44);
      this._setStatus('検体破断確認。二分割状態デモ表情変化ナシ。試験終了シーケンスへ移行。');
    } else {
      this.tension = 0;
      this.audio.playOverClenchFail();
      this.renderer.shake(5.5, 0.28);
      this.renderer.flash(0.65);
      this.renderer.emitSteam(DRUM_CX, DRUM_CY, 12, 0xd4dde8);
      this.renderer.emitSparks(DRUM_CX, DRUM_CY, 14, {
        color: 0xf4b41b,
        altColor: 0xff5252,
        speedMin: 30,
        speedMax: 110,
        spreadUp: false,
      });
      this.mochi.triggerCompressedBall();
      this._showCallout('LOCKUP // 過度収縮！', 0xf4b41b, 0.9, 44);
      this._setStatus('過収縮検知：中心軸ロックアップ。検体ガ硬球化シマシタ。');
    }
  }

  _finishGame() {
    this.phase = 'FINISHED';
    const record = this.state.recordTestResult(LINE02_META.id, this.score, LINE02_META.passThreshold);
    const report = evaluateLine02Report(this.score, this.failReason);
    this._setStatus(`試験終了：復元率${report.recoveryRate}（維持スコア ${this.score} PT / ${this.elapsedTime.toFixed(1)}秒）`);

    if (this.onFinish) {
      this.onFinish({
        lineMeta: LINE02_META,
        score: record.score,
        bestScore: record.bestScore,
        isNewRecord: record.isNewRecord,
        passed: record.passed,
        everPassed: record.everPassed,
        recoveryRate: report.recoveryRate,
        comment: report.comment,
        failReason: this.failReason,
      });
    }
  }

  _updateEvents(dt) {
    if (this.elapsedTime < 2.6 && this.eventMode === 'NONE') return;

    const prog = Math.min(1, this.elapsedTime / 40);
    const overload = Math.max(0, (this.elapsedTime - 26) / 14);

    this.eventTimer -= dt;
    if (this.eventTimer > 0) return;

    switch (this.eventMode) {
      case 'NONE': {
        // Alternate unpredictable TURBO SURGE and AIR BRAKE pulses
        const isSurge = Math.random() < 0.56;
        const warnDur = Math.max(0.32, 0.60 - prog * 0.22 - overload * 0.08);
        if (isSurge) {
          this.eventMode = 'WARN_SURGE';
          this.eventTimer = warnDur;
          this.audio.playWarningAlert(1.12 + prog * 0.25);
          this._showCallout('WARNING // 遠心加速！', 0xf4b41b, warnDur + 0.15, 36);
          this._setStatus('WARNING // 遠心加速パルス発生！長押シデ収縮ヲ維持セヨ！');
        } else {
          this.eventMode = 'WARN_BRAKE';
          this.eventTimer = warnDur;
          this.audio.playPneumaticBrake();
          this.audio.playWarningAlert(0.86);
          this._showCallout('BRAKE // 急制動！', 0x5cc8ff, warnDur + 0.15, 36);
          this._setStatus('WARNING // 急制動パルス発生！離シテ過収縮ヲ防ゲ！');
        }
        break;
      }
      case 'WARN_SURGE': {
        this.eventMode = 'SURGE';
        this.eventTimer = Math.max(0.65, 1.05 - prog * 0.25) + Math.random() * 0.25;
        this.renderer.shake(2.6 + overload * 1.8, 0.15);
        break;
      }
      case 'WARN_BRAKE': {
        this.eventMode = 'BRAKE';
        this.eventTimer = Math.max(0.55, 0.90 - prog * 0.22) + Math.random() * 0.22;
        this.audio.playPneumaticBrake();
        this.renderer.emitSteam(DRUM_CX, DRUM_CY - 42, 6, 0xb8c8dc);
        break;
      }
      case 'SURGE':
      case 'BRAKE': {
        this.eventMode = 'NONE';
        const restBase = Math.max(0.45, 2.3 - prog * 1.5 - overload * 0.45);
        this.eventTimer = restBase + Math.random() * Math.max(0.25, 0.75 - prog * 0.4);
        if (!this.overloadAnnounced) {
          this._setStatus('遠心ドラム定常運転復帰。緑ゾーン維持ヲ継続セヨ。');
        }
        break;
      }
    }
  }

  _update(dt) {
    if (this._destroyed) return;

    this._updateBg(dt);
    this.lampBlink += dt * 14;

    // Floating callout decay
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      this.calloutLabel.y -= dt * 8;
      this.calloutLabel.alpha = Math.min(1, this.calloutTimer * 3.0);
      if (this.calloutTimer <= 0) {
        this.calloutLabel.visible = false;
      }
    }

    if (this.phase === 'INTRO') {
      this.phaseTimer -= dt;
      this.rpm += (1300 - this.rpm) * Math.min(1, dt * 6);
      this.rotorAngle += (this.rpm / 600) * dt;
      this.mochi.setCustomStretch(1.25, 0.80, 180, 14);
      this.mochi.update(dt);
      if (this.phaseTimer <= 0) {
        this.phase = 'ACTIVE';
        this._setStatus('遠心試験開始。長押シデ収縮、離スト伸長。緑ゾーンヲ維持セヨ。');
      }
    } else if (this.phase === 'ACTIVE') {
      this.elapsedTime += dt;
      const prog = Math.min(1.0, this.elapsedTime / 42);
      const overload = Math.max(0, (this.elapsedTime - 26) / 14); // 0 until 26s, 1.0 at 40s, >1.3 at 45s

      // Announce OVERLOAD climax phase at 26s
      if (this.elapsedTime >= 26 && !this.overloadAnnounced) {
        this.overloadAnnounced = true;
        this.audio.playWarningAlert(1.35);
        this.renderer.shake(3.5, 0.22);
        this._showCallout('OVERLOAD // 限界突破！', 0xff5252, 0.9, 36);
        this._setStatus('警告：遠心限界突破。物理試験強度ヲ超臨界モードへ移行。');
      }

      // Update live survival timer HUD
      if (this.overloadAnnounced) {
        this.timerText.text = `OVERLOAD ${this.elapsedTime.toFixed(1)}s`;
        this.timerText.style.fill = Math.sin(this.lampBlink) > 0 ? 0xff5252 : 0xf4b41b;
      } else {
        this.timerText.text = `${this.elapsedTime.toFixed(1)}s`;
        this.timerText.style.fill = this.elapsedTime >= 16 ? 0xf4b41b : 0xb8c6db;
      }

      this._updateEvents(dt);

      // Smoothly ramp RPM display & spin rate
      const targetRpm = this._computeTargetRpm();
      this.rpm += (targetRpm - this.rpm) * Math.min(1, dt * 6.0);
      this.rotorAngle += (this.rpm / 360) * dt;
      this.rpmText.text = `${Math.round(this.rpm)} RPM`;

      // Target zone progressively narrows and oscillates faster as 45s climax approaches
      this._zoneHalfWidth = Math.max(5.5, 15.5 - prog * 8.5 - overload * 2.5);
      const driftAmp = this.elapsedTime >= 6 ? Math.min(18, (this.elapsedTime - 6) * 0.52 + overload * 6) : 0;
      const driftFreq = 0.85 + prog * 1.4 + overload * 1.1;
      const center = 65 + Math.sin(this.elapsedTime * driftFreq) * driftAmp;
      this.zoneMin = Math.max(30, center - this._zoneHalfWidth);
      this.zoneMax = Math.min(89, center + this._zoneHalfWidth);

      // Centrifugal outward pull vs player contraction force (tuned so runs peak & end <= ~45s)
      let outwardAccel = 96 + prog * 140 + overload * overload * 210;
      if (this.eventMode === 'SURGE') {
        outwardAccel += 92 + prog * 78 + overload * 95;
      } else if (this.eventMode === 'BRAKE') {
        outwardAccel *= 0.14;
      }

      // Compound turbulent G-force gusts starting from 7s and spiking violently during OVERLOAD (26s-45s)
      let gustAccel = 0;
      if (this.elapsedTime >= 7) {
        const gustAmp = (this.elapsedTime - 7) * 5.2 + overload * overload * 240;
        gustAccel =
          Math.sin(this.elapsedTime * (2.7 + prog * 3.8)) * gustAmp * 0.62 +
          Math.sin(this.elapsedTime * (6.3 + prog * 5.2)) * gustAmp * 0.38;
      }

      const holdAccel = this.isHolding ? -(212 + prog * 185 + overload * 135) : 0;
      const netAccel = outwardAccel + gustAccel + holdAccel;

      this.tensionVel += netAccel * dt;
      // Slightly looser damping at high speed makes extreme G-forces whip the needle sharply
      const damp = Math.max(1.85, 3.3 - prog * 1.1 - overload * 0.35);
      this.tensionVel *= Math.exp(-damp * dt);
      this.tension += this.tensionVel * dt;

      // Map tension (0..100) to hilarious elastic mochi stretch with volume conservation
      const tNorm = Math.max(0, Math.min(1, this.tension / 100));
      const targetScaleX = 0.62 + tNorm * 1.88; // 0.62 (clenched) -> 2.50 (about to snap!)
      const targetScaleY = Math.max(0.24, 1.0 / Math.pow(targetScaleX, 0.82));
      this.mochi.setCustomStretch(targetScaleX, targetScaleY, 210, 12.5);

      // Subtle high-G vibration jitter on mochi position when tension is high or in OVERLOAD
      const jitter = (tNorm > 0.70 ? (tNorm - 0.70) * 6.0 : 0) + overload * 1.8;
      this.mochi.x = DRUM_CX + Math.round((Math.random() * 2 - 1) * jitter);
      this.mochi.y = DRUM_CY + Math.round((this.mochi.baseHeight * this.mochi.scaleY) * 0.5);
      this.mochi.update(dt);

      // Check green sweet-spot harvest
      const inZone = this.tension >= this.zoneMin && this.tension <= this.zoneMax;
      if (inZone) {
        this.harvestProgress += dt * 1.12; // ~0.89s per point (PASS 10PT achievable ~11-15s)
        this._sparkCooldown -= dt;
        if (this._sparkCooldown <= 0) {
          this._sparkCooldown = 0.16;
          this.renderer.emitSparks(
            DRUM_CX + (Math.random() > 0.5 ? 28 : -28),
            DRUM_CY + (Math.random() - 0.5) * 14,
            2,
            { color: 0x38e54d, altColor: 0xf4b41b, speedMin: 20, speedMax: 65, spreadUp: false, gravity: 40 }
          );
        }

        if (this.harvestProgress >= 1.0) {
          this.harvestProgress -= 1.0;
          this.score += 1;
          this.state.addStress(1);
          this.scoreText.text = `SCORE ${String(this.score).padStart(2, '0')}`;
          this.audio.playCentrifugeTick(this.score);
          this.renderer.emitShockwave(DRUM_CX, DRUM_CY, {
            color: 0x38e54d,
            startRx: 18,
            startRy: 18,
            endRx: 52,
            endRy: 52,
            life: 0.24,
          });
          this._showCallout('+1 PT // 張力安定', 0x38e54d, 0.42, 40);

          if (this.eventMode === 'NONE' && !this.overloadAnnounced) {
            const msgFn = HARVEST_AI_LOGS[this.score % HARVEST_AI_LOGS.length];
            this._setStatus(msgFn(this.score, Math.round(this.rpm)));
          }
        }
      } else {
        // Decay when outside target zone
        this.harvestProgress = Math.max(0, this.harvestProgress - dt * 0.55);
      }

      // Tension danger creak sound near breaking edge (> 84%)
      this._creakCooldown -= dt;
      if (this.tension > 84 && this._creakCooldown <= 0) {
        this._creakCooldown = 0.20;
        this.audio.playTensionCreak((this.tension - 80) / 20);
      }

      // Check failure bounds
      if (this.tension >= 100) {
        this._triggerFail('tear');
      } else if (this.tension <= 0) {
        this._triggerFail('clench');
      }
    } else if (this.phase === 'FAIL_ANIM') {
      this.phaseTimer -= dt;
      this.rpm = Math.max(0, this.rpm - 2600 * dt);
      this.rotorAngle += (this.rpm / 380) * dt;
      this.rpmText.text = `${Math.round(this.rpm)} RPM`;

      if (this.failReason === 'tear' && this.tornHalves) {
        const h = this.tornHalves;
        h.lx += h.lvx * dt;
        h.ly += h.lvy * dt;
        h.rx += h.rvx * dt;
        h.ry += h.rvy * dt;
        h.lvy += 120 * dt;
        h.rvy += 120 * dt;

        // Bounce cleanly inside the centrifuge inner chamber walls
        if (h.lx < DRUM_CX - DRUM_INNER_R + 10) {
          h.lx = DRUM_CX - DRUM_INNER_R + 10;
          h.lvx = -h.lvx * 0.45;
        }
        if (h.rx > DRUM_CX + DRUM_INNER_R - 10) {
          h.rx = DRUM_CX + DRUM_INNER_R - 10;
          h.rvx = -h.rvx * 0.45;
        }
        if (h.ly > DRUM_CY + 24) {
          h.ly = DRUM_CY + 24;
          h.lvy = -h.lvy * 0.35;
          h.lvx *= 0.8;
        }
        if (h.ry > DRUM_CY + 24) {
          h.ry = DRUM_CY + 24;
          h.rvy = -h.rvy * 0.35;
          h.rvx *= 0.8;
        }
      } else {
        this.mochi.x = DRUM_CX;
        this.mochi.y = DRUM_CY + Math.round((this.mochi.baseHeight * this.mochi.scaleY) * 0.5);
        this.mochi.update(dt);
      }

      if (this.phaseTimer <= 0) {
        this._finishGame();
      }
    }

    this._drawRotor();
    this._drawClamps();
    this._drawTornHalves();
    this._drawGauge();
    this._drawCentrifugeFx();
  }

  _drawStaticHousing() {
    const g = this.drumStaticGfx;
    g.clear();

    // Heavy structural mounting stanchions anchoring drum to ceiling & lower deck
    g.beginFill(0x262d3b);
    g.drawRect(DRUM_CX - 22, 14, 44, 18);
    g.drawRect(DRUM_CX - 28, DRUM_CY + DRUM_OUTER_R - 6, 56, 12);
    g.endFill();

    // Lower control console deck behind gauge
    g.beginFill(0x212734);
    g.drawRect(18, 144, LOGICAL_WIDTH - 36, 36);
    g.endFill();
    g.beginFill(0x3a4459);
    g.drawRect(18, 144, LOGICAL_WIDTH - 36, 2);
    g.endFill();

    // Outer steel centrifuge casing ring
    g.beginFill(0x141820);
    g.drawCircle(DRUM_CX, DRUM_CY, DRUM_OUTER_R + 2);
    g.endFill();
    g.beginFill(0x2e3646);
    g.drawCircle(DRUM_CX, DRUM_CY, DRUM_OUTER_R);
    g.endFill();
    g.beginFill(0x414c63);
    g.drawCircle(DRUM_CX, DRUM_CY, DRUM_OUTER_R - 2);
    g.endFill();
    g.beginFill(0x242b38);
    g.drawCircle(DRUM_CX, DRUM_CY, DRUM_INNER_R + 3);
    g.endFill();

    // Dark recessed centrifuge interior chamber
    g.beginFill(0x11151d);
    g.drawCircle(DRUM_CX, DRUM_CY, DRUM_INNER_R);
    g.endFill();

    // Rivets around outer casing ring
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const rx = Math.round(DRUM_CX + Math.cos(a) * (DRUM_OUTER_R - 4));
      const ry = Math.round(DRUM_CY + Math.sin(a) * (DRUM_OUTER_R - 4));
      g.beginFill(0x5d6c87);
      g.drawRect(rx - 1, ry - 1, 2, 2);
      g.endFill();
    }
  }

  _drawRotor() {
    const g = this.drumRotorGfx;
    g.clear();

    // Rotating radial turbine spokes inside the dark chamber
    const spokeCount = 6;
    for (let i = 0; i < spokeCount; i++) {
      const a = this.rotorAngle + (i / spokeCount) * Math.PI * 2;
      const x1 = DRUM_CX + Math.cos(a) * 10;
      const y1 = DRUM_CY + Math.sin(a) * 10;
      const x2 = DRUM_CX + Math.cos(a) * (DRUM_INNER_R - 1);
      const y2 = DRUM_CY + Math.sin(a) * (DRUM_INNER_R - 1);

      g.lineStyle(3, 0x1e2533, 1);
      g.moveTo(Math.round(x1), Math.round(y1));
      g.lineTo(Math.round(x2), Math.round(y2));

      // Caution yellow rotor rim markers
      const mx = Math.round(DRUM_CX + Math.cos(a) * (DRUM_INNER_R - 3));
      const my = Math.round(DRUM_CY + Math.sin(a) * (DRUM_INNER_R - 3));
      g.lineStyle(0);
      g.beginFill(i % 2 === 0 ? 0xf4b41b : 0x3b465c);
      g.drawRect(mx - 2, my - 2, 4, 4);
      g.endFill();
    }

    // Center drive hub behind mochi
    g.lineStyle(0);
    g.beginFill(0x283040);
    g.drawCircle(DRUM_CX, DRUM_CY, 11);
    g.endFill();
    g.beginFill(0x161b24);
    g.drawCircle(DRUM_CX, DRUM_CY, 6);
    g.endFill();

    // Twin status beacons mounted on left & right shoulders of drum housing
    const blinkOn = Math.sin(this.lampBlink) > 0;
    let lampColor = 0x38e54d;
    if (this.eventMode === 'WARN_SURGE' || this.eventMode === 'SURGE') {
      lampColor = blinkOn ? 0xff5252 : 0xf4b41b;
    } else if (this.eventMode === 'WARN_BRAKE' || this.eventMode === 'BRAKE') {
      lampColor = blinkOn ? 0x5cc8ff : 0x265470;
    } else if (this.tension > 85 || this.tension < 14) {
      lampColor = blinkOn ? 0xff5252 : 0x6b1c1c;
    } else if (this.tension < this.zoneMin || this.tension > this.zoneMax) {
      lampColor = 0xf4b41b;
    }

    for (const side of [-1, 1]) {
      const bx = DRUM_CX + side * (DRUM_OUTER_R + 8);
      const by = DRUM_CY - 4;
      g.beginFill(0x2e3646);
      g.drawRect(bx - 5, by - 3, 10, 14);
      g.endFill();
      g.beginFill(lampColor);
      g.drawRect(bx - 3, by - 1, 6, 10);
      g.endFill();
    }
  }

  _drawClamps() {
    const g = this.clampGfx;
    g.clear();

    if (this.failReason === 'tear') return;

    const halfMochiW = Math.round((this.mochi.baseWidth * this.mochi.scaleX) * 0.48);
    const leftEdge = DRUM_CX - halfMochiW;
    const rightEdge = DRUM_CX + halfMochiW;

    const tNorm = Math.max(0, Math.min(1, this.tension / 100));
    const cableColor =
      this.tension > 86 ? 0xff5252 : this.isHolding ? 0x38e54d : 0xf4b41b;

    // Left & right tension cables from drum wall to mochi flanks
    g.beginFill(cableColor, 0.9);
    g.drawRect(DRUM_CX - DRUM_INNER_R + 2, DRUM_CY - 1, Math.max(2, leftEdge - (DRUM_CX - DRUM_INNER_R + 2)), 2);
    g.drawRect(rightEdge, DRUM_CY - 1, Math.max(2, DRUM_CX + DRUM_INNER_R - 2 - rightEdge), 2);
    g.endFill();

    // Small mechanical clamp jaws gripping the mochi sides
    g.beginFill(0x4a566e);
    g.drawRect(leftEdge - 3, DRUM_CY - 5, 4, 10);
    g.drawRect(rightEdge - 1, DRUM_CY - 5, 4, 10);
    g.endFill();
    g.beginFill(tNorm > 0.85 ? 0xff5252 : 0xf4b41b);
    g.drawRect(leftEdge - 2, DRUM_CY - 2, 2, 4);
    g.drawRect(rightEdge, DRUM_CY - 2, 2, 4);
    g.endFill();
  }

  _drawTornHalves() {
    const g = this.tornGfx;
    g.clear();
    if (!this.tornHalves) return;

    const { lx, ly, rx, ry } = this.tornHalves;

    // Left torn mochi half (still wearing its totally unfazed deadpan ・ ー ・ face!)
    const drawHalf = (x, y, hasFace) => {
      const px = Math.round(x);
      const py = Math.round(y);
      g.beginFill(0x3a322c);
      g.drawEllipse(px, py, 10, 8);
      g.endFill();
      g.beginFill(0xfffdf7);
      g.drawEllipse(px, py, 9, 7);
      g.endFill();
      g.beginFill(0xe2dcd0);
      g.drawRect(px - 7, py + 2, 14, 3);
      g.endFill();

      if (hasFace) {
        // Deadpan eyes (・ ・) & straight mouth (ー) completely unchanged!
        g.beginFill(0x3a322c);
        g.drawRect(px - 5, py - 2, 2, 2);
        g.drawRect(px + 3, py - 2, 2, 2);
        g.drawRect(px - 2, py + 1, 4, 1);
        g.endFill();
      }
    };

    drawHalf(lx, ly, true);
    drawHalf(rx, ry, false);
  }

  _drawGauge() {
    const g = this.gaugeGfx;
    g.clear();

    // Recessed steel bezel around tension gauge
    g.beginFill(0x101319);
    g.drawRect(GAUGE_X - 2, GAUGE_Y - 2, GAUGE_W + 4, GAUGE_H + 4);
    g.endFill();
    g.beginFill(0x1a1f29);
    g.drawRect(GAUGE_X, GAUGE_Y, GAUGE_W, GAUGE_H);
    g.endFill();

    // Left OVER-CLENCH danger band (0..12%)
    const leftDangerW = Math.round(GAUGE_W * 0.12);
    g.beginFill(0x6b3a12, 0.75);
    g.drawRect(GAUGE_X, GAUGE_Y, leftDangerW, GAUGE_H);
    g.endFill();

    // Right TEAR SNAP danger band (88..100%)
    const rightDangerX = GAUGE_X + Math.round(GAUGE_W * 0.88);
    g.beginFill(0x701a1a, 0.85);
    g.drawRect(rightDangerX, GAUGE_Y, GAUGE_X + GAUGE_W - rightDangerX, GAUGE_H);
    g.endFill();

    // Monitor-Green Target Sweet Spot Zone
    const zStart = GAUGE_X + Math.round((this.zoneMin / 100) * GAUGE_W);
    const zEnd = GAUGE_X + Math.round((this.zoneMax / 100) * GAUGE_W);
    const zW = Math.max(4, zEnd - zStart);
    const inZone = this.tension >= this.zoneMin && this.tension <= this.zoneMax;

    g.beginFill(0x38e54d, inZone ? 0.42 : 0.20);
    g.drawRect(zStart, GAUGE_Y + 1, zW, GAUGE_H - 2);
    g.endFill();
    g.lineStyle(1, 0x38e54d, inZone ? 1.0 : 0.75);
    g.drawRect(zStart, GAUGE_Y, zW, GAUGE_H);
    g.lineStyle(0);

    // Tension fill bar & crisp moving needle cursor
    const needleX = GAUGE_X + Math.round((Math.max(0, Math.min(100, this.tension)) / 100) * GAUGE_W);
    const needleColor =
      this.tension > 88 || this.tension < 12
        ? 0xff5252
        : inZone
        ? 0x38e54d
        : 0xf4b41b;

    g.beginFill(needleColor, 0.35);
    g.drawRect(GAUGE_X + 1, GAUGE_Y + 3, Math.max(0, needleX - GAUGE_X - 1), GAUGE_H - 6);
    g.endFill();

    // Bright pixel needle marker
    g.beginFill(0xffffff);
    g.drawRect(needleX - 1, GAUGE_Y - 2, 3, GAUGE_H + 4);
    g.endFill();
    g.beginFill(needleColor);
    g.drawRect(needleX, GAUGE_Y - 1, 1, GAUGE_H + 2);
    g.endFill();

    // Harvest progress micro-bar beneath tension gauge (shows time-to-next +1 PT)
    const progY = GAUGE_Y + GAUGE_H + 4;
    g.beginFill(0x101319);
    g.drawRect(GAUGE_X, progY, GAUGE_W, 4);
    g.endFill();
    const progW = Math.round(GAUGE_W * Math.max(0, Math.min(1, this.harvestProgress)));
    if (progW > 0) {
      g.beginFill(0x38e54d);
      g.drawRect(GAUGE_X, progY, progW, 4);
      g.endFill();
    }

    // Update live helper text color
    if (this.eventMode === 'WARN_SURGE' || this.eventMode === 'SURGE') {
      this.zoneBadge.text = '>> 遠心加速！長押シデ耐エヨ <<';
      this.zoneBadge.style.fill = 0xf4b41b;
    } else if (this.eventMode === 'WARN_BRAKE' || this.eventMode === 'BRAKE') {
      this.zoneBadge.text = '>> 急制動！ボタンヲ離セ <<';
      this.zoneBadge.style.fill = 0x5cc8ff;
    } else if (inZone) {
      this.zoneBadge.text = 'TARGET LOCKED // 限界維持中';
      this.zoneBadge.style.fill = 0x38e54d;
    } else if (this.tension > this.zoneMax) {
      this.zoneBadge.text = 'DANGER // 破断寸前！長押シ！';
      this.zoneBadge.style.fill = 0xff5252;
    } else {
      this.zoneBadge.text = 'HOLD: 収縮 / RELEASE: 伸長';
      this.zoneBadge.style.fill = 0x9aa8bd;
    }
  }

  _drawCentrifugeFx() {
    const g = this.centrifugeFxGfx;
    g.clear();

    if (this.phase !== 'ACTIVE') return;

    // Additive spinning speed arcs inside drum at high RPM / during surges
    const intensity = Math.min(1, Math.max(0, (this.rpm - 1100) / 2400));
    const arcColor =
      this.eventMode === 'SURGE'
        ? 0xf4b41b
        : this.eventMode === 'BRAKE'
        ? 0x5cc8ff
        : this.tension >= this.zoneMin && this.tension <= this.zoneMax
        ? 0x38e54d
        : 0x4b6285;

    for (let i = 0; i < 3; i++) {
      const startA = this.rotorAngle * 1.6 + i * ((Math.PI * 2) / 3);
      const r = 34 + i * 4;
      g.lineStyle(1, arcColor, 0.22 + intensity * 0.45);
      g.moveTo(DRUM_CX + Math.cos(startA) * r, DRUM_CY + Math.sin(startA) * r);
      g.arc(DRUM_CX, DRUM_CY, r, startA, startA + 0.65);
      g.lineStyle(0);
    }
  }

  destroy() {
    this._destroyed = true;
    this.isHolding = false;
    if (this._unsubUpdate) {
      this._unsubUpdate();
      this._unsubUpdate = null;
    }
  }
}
