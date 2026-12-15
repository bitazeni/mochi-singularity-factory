/**
 * LINE-03: 超高温バーナー品質検査 (Ultra-High-Temp Burner & Branding Laser Inspection)
 *
 * One-button agile jump & fast-drop evasion minigame (Click/Tap, Space, or Z):
 * - Specimen No.001 rides a high-speed industrial heat-treatment conveyor belt.
 * - Grounded press -> Elastic mochi jump (hold briefly for higher arc, tap for short hop).
 * - Mid-air press  -> Instant Fast-Drop Squash straight back onto the belt!
 * - Dodge rolling floor thermal flame jets (LOW), fast plasma branding bolts (LOW),
 *   and overhead horizontal branding scan lasers (HIGH -> stay grounded / fast-drop under!).
 * - Smoothly escalates into a blistering 45-second OVERLOAD furnace climax.
 * - Getting scorched stamps a comical toasted "済" brand mark onto the mochi's forehead
 *   while keeping its stoic deadpan (・ ー ・) face completely unchanged!
 */

import { MochiActor } from '../core/mochi.js?v=2';
import { LOGICAL_WIDTH } from '../core/renderer.js?v=3';

export const LINE03_META = {
  id: 'line03',
  code: 'LINE-03',
  name: '超高温バーナー品質検査',
  shortDesc: '無印品質を守るため、焼印レーザーと熱風をかわし真っ白な状態を保つ回避試験。',
  tags: ['回避', '無印死守', '1ボタン'],
  passThreshold: 15,
  passUnit: '回',
  scoreLabel: '回避回数',
  controlsHint: '押してジャンプ（空中押しで急降下）・下段は跳び上段レーザーは潜れ',
  playable: true,
};

const BELT_Y = 142;
const MOCHI_X = 78;
const GRAVITY = 740;
const JUMP_VEL = -258;
const FAST_DROP_VEL = 410;

const EVADE_AI_LOGS = [
  (n, temp) => `熱源回避確認（累計 ${String(n).padStart(2, '0')} 回 / 炉内 ${temp}℃）。白度 100.0% 維持。`,
  (n, temp) => `焼印レーザー空振リ。検体No.001（無印）、焦ゲ目ナシ（${String(n).padStart(2, '0')} 回突破）。`,
  (n, temp) => `炉内温度 ${temp}℃ 上昇中。検体ノ真顔精度ニ熱劣化ナシ（${String(n).padStart(2, '0')} 回）。`,
  (n, temp) => `無印死守プロトコル順調。表面反射率正常（回避 ${String(n).padStart(2, '0')} 回）。`,
];

export function evaluateLine03Report(score, failReason) {
  let recoveryRate;
  if (score === 0) {
    recoveryRate = '93.8%';
  } else if (score < 15) {
    recoveryRate = `${(95.2 + score * 0.22).toFixed(1)}%`;
  } else if (score < 26) {
    recoveryRate = `${Math.min(99.8, 98.6 + (score - 15) * 0.11).toFixed(1)}%`;
  } else {
    recoveryRate = '99.9%';
  }

  let comment;
  if (score === 0) {
    comment =
      failReason === 'laser'
        ? '初期照射ニテ即座ニ「済」焼印刻印。無印品質完全喪失。'
        : '初期熱風ニテ即座ニ香バシイ焼キ餅化。無印規格外デス。';
  } else if (score < 15) {
    comment =
      failReason === 'laser'
        ? '額ニ焼印痕ヲ検出。合格基準（15回）未達。表面漂白後ニ再試験ヲ推奨。'
        : '表面ニ微細ナ焦ゲ目確認。美味ソウダガ合格基準（15回）未達。';
  } else if (score < 25) {
    comment = '合格基準達成。高熱炉内デモ真っ白ナ無印品質ト真顔ヲ完全維持。';
  } else if (score < 35) {
    comment = '警告：焼印レーザー出力上限到達。検体ノ断熱性能ガ仕様書ヲ逸脱。';
  } else {
    comment = 'シンギュラリティ級耐熱性確認。当該検体ハ大気圏突入ニ耐エウル。';
  }

  return { recoveryRate, comment };
}

export class Line03BurnerGame {
  constructor({ renderer, audio, state, onStatusText, onFinish }) {
    this.renderer = renderer;
    this.audio = audio;
    this.state = state;
    this.onStatusText = onStatusText;
    this.onFinish = onFinish;

    this._destroyed = false;
    this._unsubUpdate = null;

    // Gameplay state
    this.score = 0;
    this.phase = 'INTRO'; // INTRO | ACTIVE | SCORCHED | FINISHED
    this.phaseTimer = 0.65;
    this.failReason = null; // 'flame' | 'laser'
    this.elapsedTime = 0;
    this.overloadAnnounced = false;
    this.tempC = 420;

    // Mochi jump / fast-drop state
    this.mochiY = BELT_Y;
    this.mochiVy = 0;
    this.isGrounded = true;
    this.isHolding = false;
    this.usedFastDrop = false;
    this.jumpBufferTimer = 0;

    // Conveyor & hazard spawning
    this.beltSpeed = 122;
    this.hazards = [];
    this.spawnTimer = 0.75;
    this.lastHazardKind = null;
    this.lampBlink = 0;
    this._emberTimer = 0;
    this._smokeTimer = 0;

    this._setupScene();
    this._setStatus('LINE-03 起動。超高温バーナー点火。熱風ト焼印レーザーヲ回避セヨ。');
  }

  _setupScene() {
    const PIXI = window.PIXI;
    this.renderer.clearScene();

    this._updateBg = this.renderer.buildFactoryBackground();

    // Subtle furnace heat glow overlay inside bg layer
    this.furnaceGlowGfx = new PIXI.Graphics();
    this.renderer.layers.bg.addChild(this.furnaceGlowGfx);

    // High-speed furnace conveyor belt
    this._conveyor = this.renderer.buildConveyorBelt(BELT_Y);

    // Right-wall burner nozzle & laser emitter rig in machine layer
    this.rigGfx = new PIXI.Graphics();
    this.renderer.layers.machine.addChild(this.rigGfx);

    // Active hazards graphic layer (solid bodies in machine, additive glow in fx)
    this.hazardBodyGfx = new PIXI.Graphics();
    this.renderer.layers.machine.addChild(this.hazardBodyGfx);

    // Protagonist Mochi in actor layer
    this.mochi = new MochiActor(MOCHI_X, BELT_Y);
    this.renderer.layers.actor.addChild(this.mochi.container);

    // Comical scorch/brand overlay drawn only on failure (keeps MochiActor 100% plain!)
    this.scorchOverlayGfx = new PIXI.Graphics();
    this.renderer.layers.actor.addChild(this.scorchOverlayGfx);

    // Additive plasma & flame glow layer
    this.hazardGlowGfx = new PIXI.Graphics();
    this.hazardGlowGfx.blendMode = PIXI.BLEND_MODES.ADD;
    this.renderer.layers.fx.addChild(this.hazardGlowGfx);

    // Crisp 3x high-legibility HUD overlay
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
    this.timerText.x = LOGICAL_WIDTH / 2;
    this.timerText.y = 16;
    this.hudContainer.addChild(this.timerText);

    this.tempText = this.renderer.createHudText('420°C', {
      fontSize: 10,
      fill: 0xf4b41b,
      letterSpacing: 0.8,
    });
    this.tempText.anchor.set(1, 0);
    this.tempText.x = LOGICAL_WIDTH - 22;
    this.tempText.y = 16;
    this.hudContainer.addChild(this.tempText);

    this.calloutLabel = this.renderer.createHudText('', {
      fontSize: 12,
      fill: 0x38e54d,
      strokeThickness: 3.2,
      letterSpacing: 0.8,
    });
    this.calloutLabel.anchor.set(0.5, 0.5);
    this.calloutLabel.x = MOCHI_X + 34;
    this.calloutLabel.y = 84;
    this.calloutLabel.visible = false;
    this.calloutTimer = 0;
    this.hudContainer.addChild(this.calloutLabel);

    this._drawRig();
    this._unsubUpdate = this.renderer.onUpdate((dt) => this._update(dt));
  }

  _setStatus(text) {
    if (this.onStatusText) this.onStatusText(text);
  }

  _showCallout(text, color = 0x38e54d, duration = 0.48, y = 78, x = MOCHI_X + 26) {
    this.calloutLabel.text = text;
    this.calloutLabel.style.fill = color;
    this.calloutLabel.x = Math.max(76, Math.min(LOGICAL_WIDTH - 76, x));
    this.calloutLabel.y = y;
    this.calloutLabel.visible = true;
    this.calloutTimer = duration;
  }

  /**
   * 1-button tap trigger: Jump if grounded, Fast-Drop if airborne!
   */
  handleActionInput() {
    if (this._destroyed || this.phase !== 'ACTIVE') return;

    if (this.isGrounded) {
      this._performJump();
    } else if (!this.usedFastDrop && this.mochiY < BELT_Y - 8) {
      // Mid-air fast-drop squash for snappy recovery & dodging overhead lasers!
      this.usedFastDrop = true;
      this.mochiVy = Math.max(this.mochiVy, FAST_DROP_VEL);
      this.mochi.triggerSquashDodge(0.14);
      this.audio.playMochiDeform('poke');
    } else {
      // Buffer jump right before landing for ultra-responsive arcade feel
      this.jumpBufferTimer = 0.10;
    }
  }

  /**
   * Variable jump height: releasing hold while ascending cuts upward velocity cleanly.
   */
  handleActionHold(holding) {
    if (this._destroyed) return;
    const next = Boolean(holding);
    if (!next && this.isHolding && this.phase === 'ACTIVE' && !this.isGrounded && this.mochiVy < -88) {
      this.mochiVy *= 0.56;
    }
    this.isHolding = next;
  }

  _performJump() {
    this.isGrounded = false;
    this.usedFastDrop = false;
    this.jumpBufferTimer = 0;
    this.mochiVy = JUMP_VEL;
    this.mochi.triggerStretchDodge(0.18);
    this.audio.playMochiDeform('stretch');
    this.renderer.emitSteam(MOCHI_X, BELT_Y - 1, 4, 0xdce4f0);
  }

  _computeSpeed() {
    const prog = Math.min(1.0, this.elapsedTime / 42);
    const overload = Math.max(0, (this.elapsedTime - 25) / 15);
    return 124 + prog * 128 + overload * overload * 125;
  }

  _spawnNextHazard() {
    const prog = Math.min(1.0, this.elapsedTime / 42);
    const overload = Math.max(0, (this.elapsedTime - 25) / 15);
    const speed = this._computeSpeed();

    // Select hazard pattern based on progression
    const roll = Math.random();
    let kind;
    if (this.elapsedTime < 4.5) {
      kind = roll < 0.65 ? 'flame' : 'brand_low';
    } else if (this.elapsedTime < 14) {
      if (roll < 0.42) kind = 'flame';
      else if (roll < 0.74) kind = 'brand_low';
      else kind = 'brand_high';
    } else {
      if (roll < 0.34) kind = 'flame';
      else if (roll < 0.68) kind = 'brand_low';
      else kind = 'brand_high';
    }

    // Avoid spawning 3 high lasers in a row (keep gameplay dynamic!)
    if (kind === 'brand_high' && this.lastHazardKind === 'brand_high') {
      kind = Math.random() < 0.5 ? 'flame' : 'brand_low';
    }
    this.lastHazardKind = kind;

    const spawnX = LOGICAL_WIDTH - 14;

    if (kind === 'flame') {
      const tall = this.elapsedTime >= 11 && Math.random() < 0.38;
      const w = tall ? 22 : 18 + Math.floor(Math.random() * 6);
      const h = tall ? 23 : 17;
      this.hazards.push({
        kind: 'flame',
        x: spawnX,
        y: BELT_Y - h,
        w,
        h,
        speed: speed * (0.98 + Math.random() * 0.08),
        scored: false,
        phase: Math.random() * Math.PI * 2,
      });
      this.audio.playFlameWhoosh();
    } else if (kind === 'brand_low') {
      const w = 26 + Math.floor(prog * 10);
      const h = 11;
      this.hazards.push({
        kind: 'brand_low',
        x: spawnX + 8,
        y: BELT_Y - 14,
        w,
        h,
        speed: speed * 1.18,
        scored: false,
        phase: 0,
      });
      this.audio.playLaserFire();
    } else {
      // Overhead horizontal branding scan laser at jump-arc height (safe while standing on belt!)
      const w = 36 + Math.floor(prog * 14);
      const h = 10;
      this.hazards.push({
        kind: 'brand_high',
        x: spawnX + 10,
        y: BELT_Y - 46, // y=96..106 -> standing mochi head is at y=119, completely safe!
        w,
        h,
        speed: speed * 1.14,
        scored: false,
        phase: 0,
      });
      this.audio.playLaserCharge();
    }

    // Compute fair next spawn interval: comfortable early -> relentless OVERLOAD by 35-45s
    const minGapSec = Math.max(0.28, 1.05 - prog * 0.54 - overload * 0.26);
    const randGapSec = Math.max(0.08, 0.44 - prog * 0.24 - overload * 0.12);
    this.spawnTimer = minGapSec + Math.random() * randGapSec;

    // Extra close follow-up combo during OVERLOAD (26s+)
    if (overload > 0.35 && kind === 'brand_high' && Math.random() < 0.55) {
      this.spawnTimer = Math.max(0.26, 0.44 - overload * 0.12);
    }
  }

  _checkCollisions() {
    // Forgiving inner hitbox for our plain white mochi
    const mLeft = MOCHI_X - 8;
    const mRight = MOCHI_X + 8;
    const mTop = this.mochiY - 17;
    const mBottom = this.mochiY - 2;

    for (const h of this.hazards) {
      // Trim hazard hitbox by 2px so visual glow edges feel fair
      const hLeft = h.x + 2;
      const hRight = h.x + h.w - 2;
      const hTop = h.y + 2;
      const hBottom = h.y + h.h - 1;

      if (mRight > hLeft && mLeft < hRight && mBottom > hTop && mTop < hBottom) {
        this._triggerScorchFail(h.kind === 'flame' ? 'flame' : 'laser');
        return true;
      }
    }
    return false;
  }

  _triggerScorchFail(reason) {
    this.failReason = reason;
    this.phase = 'SCORCHED';
    this.phaseTimer = 0.96;
    this.isHolding = false;
    this.state.addStress(1);

    // Pop mochi slightly on scorch impact
    this.mochiVy = -115;
    this.isGrounded = false;
    this.mochi.triggerPoke();

    this.audio.playLaserBrandFail();
    this.renderer.shake(7.2, 0.34);
    this.renderer.flash(0.92);

    this.renderer.emitSparks(MOCHI_X, this.mochiY - 12, 24, {
      color: 0xff6b2b,
      altColor: 0xfff3b0,
      speedMin: 40,
      speedMax: 165,
      spreadUp: false,
    });
    this.renderer.emitSteam(MOCHI_X, this.mochiY - 16, 12, 0xe8edf5);
    this.renderer.emitShockwave(MOCHI_X, this.mochiY - 10, {
      color: 0xff5252,
      startRx: 8,
      startRy: 8,
      endRx: 46,
      endRy: 22,
      life: 0.28,
    });

    if (reason === 'laser') {
      this._showCallout('BRANDED // 焼印刻印！', 0xff5252, 0.9, 66, MOCHI_X + 42);
      this._setStatus('警告：焼印刻印ヲ検出。無印品質喪失。試験終了シーケンスへ移行。');
    } else {
      this._showCallout('TOASTED // 焦ゲ目検出！', 0xf4b41b, 0.9, 66, MOCHI_X + 42);
      this._setStatus('警告：熱風ニヨル焦ゲ目発生。香バシイ匂イヲ検知。試験終了。');
    }
  }

  _finishGame() {
    this.phase = 'FINISHED';
    const record = this.state.recordTestResult(LINE03_META.id, this.score, LINE03_META.passThreshold);
    const report = evaluateLine03Report(this.score, this.failReason);
    this._setStatus(`試験終了：漂白復元率${report.recoveryRate}（回避回数 ${this.score} 回 / ${this.elapsedTime.toFixed(1)}秒）`);

    if (this.onFinish) {
      this.onFinish({
        lineMeta: LINE03_META,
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
      this._conveyor.update(dt, -68);
      this.mochi.update(dt);
      if (this.phaseTimer <= 0) {
        this.phase = 'ACTIVE';
        this._setStatus('バーナー検査開始。下段ハ跳ビ越エ、上段レーザーハ潜リ抜ケヨ。');
      }
    } else if (this.phase === 'ACTIVE') {
      this.elapsedTime += dt;
      const prog = Math.min(1.0, this.elapsedTime / 42);
      const overload = Math.max(0, (this.elapsedTime - 25) / 15);

      this.beltSpeed = this._computeSpeed();
      this._conveyor.update(dt, -this.beltSpeed);

      // Update furnace temperature readout (420°C -> 1850°C)
      this.tempC = Math.round(420 + prog * 960 + overload * overload * 580);
      this.tempText.text = `${this.tempC}°C`;
      this.tempText.style.fill = this.overloadAnnounced ? 0xff5252 : this.tempC >= 950 ? 0xff7a1a : 0xf4b41b;

      // Announce OVERLOAD furnace climax at 25s
      if (this.elapsedTime >= 25 && !this.overloadAnnounced) {
        this.overloadAnnounced = true;
        this.audio.playWarningAlert(1.38);
        this.renderer.shake(3.4, 0.22);
        this._showCallout('OVERLOAD // 炉心臨界！', 0xff5252, 0.9, 64, LOGICAL_WIDTH / 2);
        this._setStatus('警告：炉心温度臨界。焼印照射間隔ヲ極限短縮シマス。');
      }

      if (this.overloadAnnounced) {
        this.timerText.text = `OVERLOAD ${this.elapsedTime.toFixed(1)}s`;
        this.timerText.style.fill = Math.sin(this.lampBlink) > 0 ? 0xff5252 : 0xf4b41b;
      } else {
        this.timerText.text = `${this.elapsedTime.toFixed(1)}s`;
        this.timerText.style.fill = this.elapsedTime >= 15 ? 0xf4b41b : 0xb8c6db;
      }

      // Ambient drifting furnace embers
      this._emberTimer -= dt;
      if (this._emberTimer <= 0) {
        this._emberTimer = Math.max(0.08, 0.28 - prog * 0.16);
        this.renderer.emitSparks(LOGICAL_WIDTH - 20, 48 + Math.random() * 88, 1, {
          color: 0xff6b2b,
          altColor: 0xf4b41b,
          speedMin: 35,
          speedMax: 75,
          spreadUp: false,
          gravity: -15,
        });
      }

      // Jump buffer timer
      if (this.jumpBufferTimer > 0) {
        this.jumpBufferTimer -= dt;
      }

      // Mochi vertical jump physics
      if (!this.isGrounded) {
        this.mochiVy += GRAVITY * dt;
        this.mochiY += this.mochiVy * dt;
        if (this.mochiY >= BELT_Y) {
          this.mochiY = BELT_Y;
          this.mochiVy = 0;
          this.isGrounded = true;
          this.usedFastDrop = false;
          // Soft chewy landing squash
          this.mochi.triggerPoke();
          if (this.jumpBufferTimer > 0) {
            this._performJump();
          }
        }
      }

      this.mochi.x = MOCHI_X;
      this.mochi.y = this.mochiY;
      this.mochi.update(dt);

      // Spawn hazards
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this._spawnNextHazard();
      }

      // Update hazards & award score when cleanly evaded
      for (let i = this.hazards.length - 1; i >= 0; i--) {
        const h = this.hazards[i];
        h.x -= h.speed * dt;
        h.phase += dt * 18;

        if (!h.scored && h.x + h.w < MOCHI_X - 10) {
          h.scored = true;
          this.score += 1;
          this.state.addStress(1);
          this.scoreText.text = `SCORE ${String(this.score).padStart(2, '0')}`;
          this.audio.playCentrifugeTick(Math.min(12, this.score));
          this._showCallout(
            h.kind === 'brand_high' ? '+1 潜リ回避！' : '+1 無印維持！',
            0x38e54d,
            0.38,
            Math.max(46, this.mochiY - 34),
            MOCHI_X + 24
          );
          if (!this.overloadAnnounced) {
            const msgFn = EVADE_AI_LOGS[this.score % EVADE_AI_LOGS.length];
            this._setStatus(msgFn(this.score, this.tempC));
          }
        }

        if (h.x + h.w < 12) {
          this.hazards.splice(i, 1);
        }
      }

      this._checkCollisions();
    } else if (this.phase === 'SCORCHED') {
      this.phaseTimer -= dt;
      this._conveyor.update(dt, 0);

      // Let scorched mochi fall gently back onto belt
      if (!this.isGrounded) {
        this.mochiVy += GRAVITY * dt;
        this.mochiY += this.mochiVy * dt;
        if (this.mochiY >= BELT_Y) {
          this.mochiY = BELT_Y;
          this.mochiVy = 0;
          this.isGrounded = true;
          this.mochi.triggerPoke();
        }
      }
      this.mochi.x = MOCHI_X;
      this.mochi.y = this.mochiY;
      this.mochi.update(dt);

      // Keep puffing comical tiny smoke wisps from the toasted forehead
      this._smokeTimer -= dt;
      if (this._smokeTimer <= 0) {
        this._smokeTimer = 0.14;
        this.renderer.emitSteam(MOCHI_X, this.mochiY - 22, 2, 0xd4dde8);
      }

      if (this.phaseTimer <= 0) {
        this._finishGame();
      }
    }

    this._drawFurnaceGlow();
    this._drawRig();
    this._drawHazards();
    this._drawScorchOverlay();
  }

  _drawFurnaceGlow() {
    const g = this.furnaceGlowGfx;
    g.clear();

    const heatAlpha = Math.min(0.28, 0.06 + (this.tempC - 420) / 5200);
    const pulse = 0.85 + Math.sin(this.lampBlink * 0.5) * 0.15;

    // Subtle warm furnace radiance from lower background vents
    g.beginFill(0xff521b, heatAlpha * pulse);
    g.drawRect(18, 108, LOGICAL_WIDTH - 36, 34);
    g.endFill();

    if (this.overloadAnnounced) {
      g.beginFill(0xff2a2a, 0.07 * pulse);
      g.drawRect(18, 14, LOGICAL_WIDTH - 36, 128);
      g.endFill();
    }
  }

  _drawRig() {
    const g = this.rigGfx;
    g.clear();

    const rx = LOGICAL_WIDTH - 24;

    // Lower Right Thermal Burner Nozzle (emits floor flame jets & low lasers)
    g.beginFill(0x2e3646);
    g.drawRect(rx, BELT_Y - 24, 10, 24);
    g.endFill();
    g.beginFill(0xf4b41b);
    g.drawRect(rx, BELT_Y - 22, 2, 20);
    g.endFill();
    g.beginFill(0xff521b, 0.85);
    g.drawRect(rx - 2, BELT_Y - 17, 2, 11);
    g.endFill();

    // Upper Right Overhead Laser Emitter (emits high horizontal branding scan beams)
    g.beginFill(0x2e3646);
    g.drawRect(rx, BELT_Y - 50, 10, 18);
    g.endFill();
    g.beginFill(0xff4b4b);
    g.drawRect(rx - 2, BELT_Y - 44, 3, 6);
    g.endFill();

    // Subtle height reference guide ticks near mochi showing safe crouch/jump clearance
    g.beginFill(0xff5252, 0.25);
    g.drawRect(MOCHI_X - 20, BELT_Y - 46, 3, 1);
    g.drawRect(MOCHI_X + 17, BELT_Y - 46, 3, 1);
    g.endFill();
  }

  _drawHazards() {
    const body = this.hazardBodyGfx;
    const glow = this.hazardGlowGfx;
    body.clear();
    glow.clear();

    for (const h of this.hazards) {
      const x = Math.round(h.x);
      const y = Math.round(h.y);

      if (h.kind === 'flame') {
        const flicker = Math.round(Math.sin(h.phase) * 2);

        // Outer crimson-orange thermal jet tongue
        body.beginFill(0xff451a);
        body.drawRoundedRect(x, y + Math.max(0, flicker), h.w, h.h - Math.max(0, flicker), 4);
        body.endFill();

        // Mid blazing amber-orange body
        body.beginFill(0xff8c1a);
        body.drawRoundedRect(x + 2, y + 3, h.w - 4, h.h - 4, 3);
        body.endFill();

        // Bright white-yellow core
        body.beginFill(0xfff3b0);
        body.drawRect(x + 4, y + 6, Math.max(4, h.w - 9), Math.max(4, h.h - 9));
        body.endFill();

        // Trailing flame sparks
        body.beginFill(0xf4b41b);
        body.drawRect(x + h.w, y + 4 + flicker, 4, 3);
        body.drawRect(x + h.w + 3, y + h.h - 7 - flicker, 3, 2);
        body.endFill();

        // Additive thermal aura
        glow.beginFill(0xff6b2b, 0.32);
        glow.drawRoundedRect(x - 2, y - 2, h.w + 4, h.h + 3, 5);
        glow.endFill();
      } else {
        // Low or High Plasma Branding Laser Bar
        const isHigh = h.kind === 'brand_high';
        const outerColor = isHigh ? 0xff2e63 : 0xff3b30;

        // Crisp dark casing tips at beam ends
        body.beginFill(0x181c24);
        body.drawRect(x - 1, y - 1, h.w + 2, h.h + 2);
        body.endFill();

        // High-energy crimson/magenta plasma outer sheath
        body.beginFill(outerColor);
        body.drawRect(x, y, h.w, h.h);
        body.endFill();

        // Blinding white-yellow hot laser core
        body.beginFill(0xfffdf0);
        body.drawRect(x + 2, y + 3, Math.max(4, h.w - 4), Math.max(2, h.h - 6));
        body.endFill();

        // Faint leading targeting sight line ahead of incoming laser
        if (x > MOCHI_X + 20) {
          glow.beginFill(outerColor, 0.25);
          glow.drawRect(18, y + Math.floor(h.h / 2), x - 18, 1);
          glow.endFill();
        }

        // Additive laser bloom
        glow.beginFill(outerColor, 0.45);
        glow.drawRect(x - 2, y - 2, h.w + 4, h.h + 4);
        glow.endFill();
      }
    }
  }

  _drawScorchOverlay() {
    const g = this.scorchOverlayGfx;
    g.clear();
    if (this.phase !== 'SCORCHED' && this.phase !== 'FINISHED') return;

    const mx = Math.round(this.mochi.x);
    const my = Math.round(this.mochi.y);
    const curH = Math.round(this.mochi.baseHeight * this.mochi.scaleY);

    // Light golden-brown toasted grill blush on top crest of the mochi
    g.beginFill(0xc67a32, 0.65);
    g.drawEllipse(mx, my - Math.round(curH * 0.78), 10, 4);
    g.endFill();

    if (this.failReason === 'laser') {
      // Crisp dark brown pixel branding stamp ("X" / square inspection brand) right on forehead above the deadpan eyes!
      const bx = mx - 4;
      const by = my - Math.round(curH * 0.86);
      g.beginFill(0x5a2d10, 0.92);
      g.drawRect(bx, by, 8, 5);
      g.endFill();
      g.beginFill(0xdfa15a, 0.9);
      g.drawRect(bx + 1, by + 1, 6, 3);
      g.endFill();
      g.beginFill(0x4a2008);
      g.drawRect(bx + 2, by + 2, 4, 1);
      g.drawRect(bx + 3, by + 1, 2, 3);
      g.endFill();
    } else {
      // Comical twin diagonal grill sear marks on forehead
      const gy = my - Math.round(curH * 0.82);
      g.beginFill(0x6b3814, 0.9);
      g.drawRect(mx - 6, gy, 5, 2);
      g.drawRect(mx + 1, gy + 1, 5, 2);
      g.endFill();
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
