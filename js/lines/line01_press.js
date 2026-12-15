/**
 * LINE-01: 超高速プレス耐久試験 (Ultra-High-Speed Hydraulic Press Endurance Test)
 *
 * One-button timing minigame (Click/Tap, Space, or Z):
 * - Giant hydraulic press descends onto Specimen No.001 on the conveyor belt.
 * - Warning lamps + alert beep telegraph each cycle.
 * - Input right before impact to deform into horizontal squash or vertical stretch and deflect/evade.
 * - Speed escalates with consecutive successes; at 3+ successes, mid-air "寸止めフェイント" feints mix in.
 * - Too early or too late -> flattened into wafer-thin noshimochi (stoic deadpan face unchanged).
 */

import { MochiActor } from '../core/mochi.js?v=2';
import { LOGICAL_WIDTH } from '../core/renderer.js?v=3';

export const LINE01_META = {
  id: 'line01',
  code: 'LINE-01',
  name: '超高速プレス耐久試験',
  shortDesc: '油圧プレスの着弾スレスレで変形し衝撃をいなせ。3回以降は寸止めフェイント発生。',
  tags: ['タイミング', '1ボタン', '油圧耐久'],
  passThreshold: 5,
  passUnit: '回',
  scoreLabel: '耐久回数',
  controlsHint: '着弾スレスレのタイミングで入力して変形回避',
  playable: true,
};

const BELT_Y = 138;
const PRESS_REST_Y = 42;
const PRESS_FEINT_Y = 74;
const PRESS_IMPACT_Y = 135;

const SUCCESS_AI_LOGS = [
  (n) => `衝撃吸収確認。連続耐久 ${String(n).padStart(2, '0')} 回。弾力異常ナシ。`,
  (n) => `検体No.001（無印）、塑性変形ヲ即時復元。記録 ${String(n).padStart(2, '0')} 回。`,
  (n) => `油圧圧力上昇中。検体ノ表情変化：0.00%。耐久 ${String(n).padStart(2, '0')} 回。`,
  (n) => `異常ナ粘弾性ヲ観測。試験プロトコル継続（${String(n).padStart(2, '0')} 回突破）。`,
];

export function evaluateLine01Report(score) {
  // Deadpan recovery rate calculation (always absurdly resilient even when flattened)
  let recoveryRate;
  if (score === 0) {
    recoveryRate = '94.2%';
  } else if (score < 5) {
    recoveryRate = `${(96.5 + score * 0.5).toFixed(1)}%`;
  } else if (score < 12) {
    recoveryRate = `${Math.min(99.8, 98.8 + (score - 5) * 0.14).toFixed(1)}%`;
  } else {
    recoveryRate = '99.9%';
  }

  let comment;
  if (score === 0) {
    comment = '初期加圧ニテ即座ニノシモチ化。検体ノ反応速度データ不足。';
  } else if (score < 5) {
    comment = '基礎弾性確認。但シ量産試験規格（5回）未達。再圧縮ヲ推奨。';
  } else if (score < 10) {
    comment = '合格基準達成。検体No.001（無印）、極限圧力下デモ真顔ヲ維持。';
  } else if (score < 16) {
    comment = '警告：油圧プレス側ニ微細ナ金属疲労ヲ検出。餅ガ硬過ギル可能性。';
  } else {
    comment = 'シンギュラリティ級弾性確認。当該検体ハ物理法則ヲ無視シテイル。';
  }

  return { recoveryRate, comment };
}

export class Line01PressGame {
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
    this.phase = 'INTRO'; // INTRO | WAIT | WARNING | FEINT_DROP | FEINT_HOLD | FEINT_REWARN | DROP | EARLY_SLAM | DODGE_HOLD | RETRACT | CRUSHED_HOLD | CRUSHED_LIFT | FINISHED
    this.phaseTimer = 0;
    this.pressY = PRESS_REST_Y;
    this.pressVel = 0;
    this.dropSpeed = 205;
    this.dodgeThresholdY = 92;
    this.isFeintCycle = false;
    this.consecutiveFeints = 0;
    this.lastDodgeType = null;
    this.sameDodgeStreak = 0;
    this.hitstopTimer = 0;
    this.failReason = null; // 'early' | 'late'
    this.elapsedTime = 0;
    this.overloadAnnounced = false;

    // Visual pulse states
    this.lampMode = 'idle'; // 'idle' | 'warn' | 'danger' | 'pass' | 'fail'
    this.lampBlink = 0;
    this.sensorActive = false;
    this.calloutText = null;
    this.calloutTimer = 0;
    this.calloutColor = 0x38e54d;

    this._setupScene();
    this._startIntro();
  }

  _setupScene() {
    const PIXI = window.PIXI;
    this.renderer.clearScene();

    this._updateBg = this.renderer.buildFactoryBackground();
    this._conveyor = this.renderer.buildConveyorBelt(BELT_Y);

    // Side sensor laser posts in machine layer (shows visual dodge target zone cleanly)
    this.sensorGfx = new PIXI.Graphics();
    this.renderer.layers.machine.addChild(this.sensorGfx);

    // Giant Hydraulic Press graphics in machine layer
    this.pressContainer = new PIXI.Container();
    this.pressGfx = new PIXI.Graphics();
    this.pressContainer.addChild(this.pressGfx);
    this.renderer.layers.machine.addChild(this.pressContainer);

    // Protagonist Mochi in actor layer
    this.mochi = new MochiActor(LOGICAL_WIDTH / 2, BELT_Y);
    this.renderer.layers.actor.addChild(this.mochi.container);

    // Crisp 3x high-legibility HUD overlay (score, timer, speed & floating callout)
    this.hudContainer = new PIXI.Container();
    this.renderer.layers.fx.addChild(this.hudContainer);

    this.scoreText = this.renderer.createHudText('COUNT 00', {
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

    this.speedText = this.renderer.createHudText('SPD 1.0x', {
      fontSize: 10,
      fill: 0xf4b41b,
      letterSpacing: 0.8,
    });
    this.speedText.anchor.set(1, 0);
    this.speedText.x = LOGICAL_WIDTH - 22;
    this.speedText.y = 16;
    this.hudContainer.addChild(this.speedText);

    this.calloutLabel = this.renderer.createHudText('', {
      fontSize: 12,
      fill: 0x38e54d,
      strokeThickness: 3.2,
      letterSpacing: 0.8,
    });
    this.calloutLabel.anchor.set(0.5, 0.5);
    this.calloutLabel.x = LOGICAL_WIDTH / 2;
    this.calloutLabel.y = 92;
    this.calloutLabel.visible = false;
    this.hudContainer.addChild(this.calloutLabel);

    this._drawPress();
    this._drawSensorGuides();

    this._unsubUpdate = this.renderer.onUpdate((dt) => this._update(dt));
  }

  _startIntro() {
    this.phase = 'INTRO';
    this.phaseTimer = 0.55;
    this.pressY = PRESS_REST_Y;
    this.lampMode = 'idle';
    this._setStatus('LINE-01 起動。油圧シリンダー充填完了。着弾直前ニ入力セヨ。');
  }

  _setStatus(text) {
    if (this.onStatusText) this.onStatusText(text);
  }

  _showCallout(text, color = 0x38e54d, duration = 0.45, y = 96) {
    this.calloutLabel.text = text;
    this.calloutLabel.style.fill = color;
    this.calloutLabel.y = y;
    this.calloutLabel.visible = true;
    this.calloutTimer = duration;
  }

  _updateHudCounters() {
    this.scoreText.text = `COUNT ${String(this.score).padStart(2, '0')}`;
    const spdRatio = (this._computeDropSpeed(this.score) / 210).toFixed(1);
    this.speedText.text = `SPD ${spdRatio}x`;
  }

  _computeDropSpeed(score) {
    // Fair opening through PASS (score 5), then accelerates steeply into 45s OVERLOAD climax
    const overload = Math.max(0, (this.elapsedTime - 25) / 15);
    return Math.min(920, 210 + score * 20 + Math.max(0, score - 5) * 14 + overload * overload * 340);
  }

  _beginNextCycle() {
    this.phase = 'WAIT';
    const overload = Math.max(0, (this.elapsedTime - 25) / 15);
    // Cadence tightens rapidly after PASS so late-game becomes blistering rapid-fire
    const baseWait = Math.max(0.06, 0.62 - this.score * 0.032 - overload * 0.14);
    const randSpan = Math.max(0.07, 0.30 - this.score * 0.012 - overload * 0.08);
    this.phaseTimer = baseWait + Math.random() * randSpan;
    this.pressY = PRESS_REST_Y;
    this.lampMode = 'idle';
    this.sensorActive = false;

    // Decide whether this cycle includes a "寸止めフェイント" (3+ consecutive successes)
    if (this.score >= 3 && this.consecutiveFeints < 2) {
      const feintProb = Math.min(0.58, 0.38 + (this.score - 3) * 0.028);
      this.isFeintCycle = Math.random() < feintProb;
    } else {
      this.isFeintCycle = false;
    }
    if (this.isFeintCycle) {
      this.consecutiveFeints += 1;
    } else {
      this.consecutiveFeints = 0;
    }
  }

  _enterWarning() {
    this.phase = 'WARNING';
    const overload = Math.max(0, (this.elapsedTime - 25) / 15);
    // Warning telegraph shortens dramatically past 25s
    this.phaseTimer = Math.max(0.11, 0.38 - this.score * 0.014 - overload * 0.10);
    this.lampMode = 'warn';
    this.lampBlink = 0;
    this.audio.playWarningAlert(1.0 + Math.min(0.38, this.score * 0.018 + overload * 0.15));
    if (!this.overloadAnnounced) {
      this._setStatus('WARNING // 圧縮開始。着弾スレスレデ回避セヨ。');
    }
  }

  _enterRealDrop(fromFeint = false) {
    this.phase = 'DROP';
    this.lampMode = 'danger';
    const rawSpeed = this._computeDropSpeed(this.score);
    const overload = Math.max(0, (this.elapsedTime - 25) / 15);
    this.dropSpeed = fromFeint ? rawSpeed * 0.84 : rawSpeed;

    // Fair window up to PASS (~0.19s -> 0.15s), tightening sharply into OVERLOAD (~0.06s by 42s)
    const dodgeWindowSec = Math.max(0.055, 0.205 - this.score * 0.0055 - overload * 0.055);
    const minWindowPx = Math.max(22, 36 - overload * 12);
    const windowPx = Math.max(minWindowPx, this.dropSpeed * dodgeWindowSec);
    const upperBound = fromFeint ? PRESS_FEINT_Y + 10 : PRESS_REST_Y + 34;
    this.dodgeThresholdY = Math.max(upperBound, Math.min(104, PRESS_IMPACT_Y - windowPx));
  }

  /**
   * Public 1-button player input handler (Click / Tap / Space / Z).
   */
  handleActionInput() {
    if (this._destroyed) return;

    // Ignore inputs during non-interactive phases
    if (
      this.phase === 'INTRO' ||
      this.phase === 'WAIT' ||
      this.phase === 'DODGE_HOLD' ||
      this.phase === 'RETRACT' ||
      this.phase === 'CRUSHED_HOLD' ||
      this.phase === 'CRUSHED_LIFT' ||
      this.phase === 'FINISHED' ||
      this.phase === 'EARLY_SLAM'
    ) {
      return;
    }

    // Active real DROP: check if inside the just-before-impact timing window!
    if (this.phase === 'DROP') {
      if (this.pressY >= this.dodgeThresholdY && this.pressY < PRESS_IMPACT_Y) {
        this._triggerDodgeSuccess();
        return;
      }
      // Pressed too early while press was still too high!
      this._triggerEarlyFail();
      return;
    }

    // Pressed during WARNING, FEINT_DROP, FEINT_HOLD, or FEINT_REWARN -> baited / too early!
    if (
      this.phase === 'WARNING' ||
      this.phase === 'FEINT_DROP' ||
      this.phase === 'FEINT_HOLD' ||
      this.phase === 'FEINT_REWARN'
    ) {
      this._triggerEarlyFail();
    }
  }

  _triggerDodgeSuccess() {
    this.score += 1;
    this.state.addStress(1);
    this._updateHudCounters();

    // Alternate / vary between horizontal squash ("横ぺちゃんこ") and vertical stretch ("縦びよーん")
    let dodgeType;
    if (this.sameDodgeStreak >= 2) {
      dodgeType = this.lastDodgeType === 'squash' ? 'stretch' : 'squash';
    } else {
      dodgeType = Math.random() < 0.5 ? 'squash' : 'stretch';
    }
    if (dodgeType === this.lastDodgeType) {
      this.sameDodgeStreak += 1;
    } else {
      this.lastDodgeType = dodgeType;
      this.sameDodgeStreak = 1;
    }

    this.phase = 'DODGE_HOLD';
    this.phaseTimer = 0.24;
    this.hitstopTimer = 0.045;
    this.lampMode = 'pass';
    this.sensorActive = false;

    const cx = LOGICAL_WIDTH / 2;

    if (dodgeType === 'squash') {
      // 横ぺちゃんこ: press slams right down to clearance stop, mochi squishes flat wide & slips impact!
      this.pressY = 124;
      this.mochi.triggerSquashDodge(0.24);
      this.audio.playHydraulicPress(0.95);
      this.audio.playMochiDeform('squash');
      this.renderer.shake(4.5, 0.20);
      this.renderer.flash(0.55);
      this.renderer.emitSparks(cx - 26, 127, 9, { color: 0xf4b41b, altColor: 0x38e54d, speedMax: 135 });
      this.renderer.emitSparks(cx + 26, 127, 9, { color: 0xf4b41b, altColor: 0x38e54d, speedMax: 135 });
      this.renderer.emitShockwave(cx, BELT_Y - 4, { color: 0x38e54d, endRx: 56, endRy: 12 });
      this._showCallout('横ぺちゃんこ回避！ +1', 0x38e54d, 0.42, 86);
    } else {
      // 縦びよーん: mochi rockets upward elastically and rebounds the hydraulic press head!
      this.pressY = 100;
      this.mochi.triggerStretchDodge(0.24);
      this.audio.playHydraulicPress(0.85);
      this.audio.playMochiDeform('stretch');
      this.renderer.shake(4.0, 0.19);
      this.renderer.flash(0.5);
      this.renderer.emitSparks(cx, 102, 16, { color: 0x38e54d, altColor: 0xffffff, speedMax: 150 });
      this.renderer.emitShockwave(cx, 104, { color: 0xf4b41b, endRx: 44, endRy: 18 });
      this._showCallout('縦びよーん弾性反発！ +1', 0x38e54d, 0.42, 74);
    }

    const msgFn = SUCCESS_AI_LOGS[this.score % SUCCESS_AI_LOGS.length];
    this._setStatus(msgFn(this.score));
  }

  _triggerEarlyFail() {
    this.failReason = 'early';
    this.phase = 'EARLY_SLAM';
    this.lampMode = 'fail';
    this.sensorActive = false;

    // Premature mochi twitch caught completely off-guard
    this.mochi.triggerEarlyTwitch();
    this.audio.playMochiDeform('poke');
    this._showCallout('EARLY! // タイミング早過ギ', 0xf4b41b, 0.45, 78);
    this._setStatus('誤作動検知：早過ギル変形入力。検体防御不能。');
  }

  _triggerCrushFail() {
    if (!this.failReason) this.failReason = 'late';
    this.phase = 'CRUSHED_HOLD';
    this.phaseTimer = 0.52;
    this.pressY = PRESS_IMPACT_Y;
    this.lampMode = 'fail';
    this.sensorActive = false;

    this.state.addStress(1);
    this.mochi.triggerNoshimochi();
    this.audio.playSquashFail();
    this.renderer.shake(7.5, 0.34);
    this.renderer.flash(0.9);

    const cx = LOGICAL_WIDTH / 2;
    this.renderer.emitSparks(cx, BELT_Y - 3, 24, { color: 0xff5252, altColor: 0xf4b41b, speedMax: 165 });
    this.renderer.emitShockwave(cx, BELT_Y - 2, { color: 0xff5252, endRx: 68, endRy: 16, life: 0.32 });
    this.renderer.emitSteam(cx, BELT_Y - 6, 10, 0xd4dde8);

    this._showCallout('CRUSHED // ノシモチ化', 0xff5252, 0.9, 80);
    this._setStatus('検体圧縮完了。ノシモチ化確認。試験終了シーケンスへ移行。');
  }

  _finishGame() {
    this.phase = 'FINISHED';
    const record = this.state.recordTestResult(LINE01_META.id, this.score, LINE01_META.passThreshold);
    const report = evaluateLine01Report(this.score);
    this._setStatus(`試験終了：復元率${report.recoveryRate}（耐久回数 ${this.score} 回）`);

    if (this.onFinish) {
      this.onFinish({
        lineMeta: LINE01_META,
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
    // Conveyor pauses while press is actively testing, slowly crawls during intro/retract
    const beltSpeed = this.phase === 'INTRO' ? 24 : 0;
    this._conveyor.update(dt, beltSpeed);

    // Hitstop micro-freeze on dramatic impact
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= dt;
      this.mochi.update(dt * 0.25);
      this._drawPress();
      return;
    }

    this.lampBlink += dt * 14;
    this.mochi.update(dt);

    // Advance active endurance clock & OVERLOAD HUD state
    const isActivePhase =
      this.phase !== 'INTRO' &&
      this.phase !== 'CRUSHED_HOLD' &&
      this.phase !== 'CRUSHED_LIFT' &&
      this.phase !== 'FINISHED';
    if (isActivePhase) {
      this.elapsedTime += dt;
      if (this.elapsedTime >= 25 && !this.overloadAnnounced) {
        this.overloadAnnounced = true;
        this.audio.playWarningAlert(1.35);
        this.renderer.shake(3.0, 0.20);
        this._showCallout('OVERLOAD // 超臨界加圧！', 0xff5252, 0.85, 62);
        this._setStatus('警告：油圧リミッター解除。超臨界加圧モードへ移行。');
      }
      if (this.overloadAnnounced) {
        this.timerText.text = `OVERLOAD ${this.elapsedTime.toFixed(1)}s`;
        this.timerText.style.fill = Math.sin(this.lampBlink) > 0 ? 0xff5252 : 0xf4b41b;
      } else {
        this.timerText.text = `${this.elapsedTime.toFixed(1)}s`;
        this.timerText.style.fill = this.elapsedTime >= 15 ? 0xf4b41b : 0xb8c6db;
      }
      this._updateHudCounters();
    }

    // Floating callout animation
    if (this.calloutTimer > 0) {
      this.calloutTimer -= dt;
      this.calloutLabel.y -= dt * 10;
      this.calloutLabel.alpha = Math.min(1, this.calloutTimer * 3.2);
      if (this.calloutTimer <= 0) {
        this.calloutLabel.visible = false;
      }
    }

    switch (this.phase) {
      case 'INTRO': {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this._beginNextCycle();
        }
        break;
      }

      case 'WAIT': {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this._enterWarning();
        }
        break;
      }

      case 'WARNING': {
        this.phaseTimer -= dt;
        // Slight hydraulic pre-tension shudder before drop
        this.pressY = PRESS_REST_Y + Math.sin(this.lampBlink * 2.2) * 1.1;
        if (this.phaseTimer <= 0) {
          this.pressY = PRESS_REST_Y;
          if (this.isFeintCycle) {
            this.phase = 'FEINT_DROP';
            this.lampMode = 'danger';
          } else {
            this._enterRealDrop(false);
          }
        }
        break;
      }

      case 'FEINT_DROP': {
        const feintSpeed = this._computeDropSpeed(this.score) * 0.92;
        this.pressY += feintSpeed * dt;
        if (this.pressY >= PRESS_FEINT_Y) {
          this.pressY = PRESS_FEINT_Y;
          this.phase = 'FEINT_HOLD';
          const overload = Math.max(0, (this.elapsedTime - 25) / 15);
          this.phaseTimer = Math.max(0.12, 0.24 - overload * 0.09) + Math.random() * 0.14;
          this.lampMode = 'warn';
          this.audio.playPneumaticBrake();
          this.renderer.shake(1.8, 0.10);
          this.renderer.emitSteam(LOGICAL_WIDTH / 2, PRESS_FEINT_Y - 14, 7, 0xb6c4d6);
          if (!this.overloadAnnounced) {
            this._setStatus('油圧ブレーキ一時停止...（寸止めフェイント）');
          }
        }
        break;
      }

      case 'FEINT_HOLD': {
        this.phaseTimer -= dt;
        // Subtle mechanical vibration while holding mid-air
        this.pressY = PRESS_FEINT_Y + Math.sin(this.lampBlink * 2.5) * 0.8;
        if (this.phaseTimer <= 0) {
          this.pressY = PRESS_FEINT_Y;
          this.phase = 'FEINT_REWARN';
          const overload = Math.max(0, (this.elapsedTime - 25) / 15);
          this.phaseTimer = Math.max(0.07, 0.13 - overload * 0.04);
          this.audio.playWarningAlert(1.22 + overload * 0.18);
          if (!this.overloadAnnounced) {
            this._setStatus('WARNING // 再加圧！');
          }
        }
        break;
      }

      case 'FEINT_REWARN': {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this._enterRealDrop(true);
        }
        break;
      }

      case 'DROP': {
        this.pressY += this.dropSpeed * dt;
        this.sensorActive = this.pressY >= this.dodgeThresholdY && this.pressY < PRESS_IMPACT_Y;
        if (this.pressY >= PRESS_IMPACT_Y) {
          this._triggerCrushFail();
        }
        break;
      }

      case 'EARLY_SLAM': {
        // Unstoppable slam down onto the prematurely-twitched mochi
        this.pressY += 480 * dt;
        if (this.pressY >= PRESS_IMPACT_Y) {
          this._triggerCrushFail();
        }
        break;
      }

      case 'DODGE_HOLD': {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.phase = 'RETRACT';
          this.lampMode = 'idle';
        }
        break;
      }

      case 'RETRACT': {
        const overload = Math.max(0, (this.elapsedTime - 25) / 15);
        const retractSpeed = 260 + Math.min(260, this.score * 14 + overload * 160);
        this.pressY -= retractSpeed * dt;
        if (this.pressY <= PRESS_REST_Y) {
          this.pressY = PRESS_REST_Y;
          this._beginNextCycle();
        }
        break;
      }

      case 'CRUSHED_HOLD': {
        this.phaseTimer -= dt;
        if (this.phaseTimer <= 0) {
          this.phase = 'CRUSHED_LIFT';
          this.audio.playPneumaticBrake();
        }
        break;
      }

      case 'CRUSHED_LIFT': {
        // Slowly lift press to reveal the flattened stoic noshimochi on the belt
        this.pressY -= 115 * dt;
        if (this.pressY <= 68) {
          this.pressY = 68;
          this._finishGame();
        }
        break;
      }

      case 'FINISHED':
      default:
        break;
    }

    this._drawSensorGuides();
    this._drawPress();
  }

  _drawSensorGuides() {
    const g = this.sensorGfx;
    g.clear();

    const cx = LOGICAL_WIDTH / 2;
    const leftX = cx - 54;
    const rightX = cx + 54;

    // Laser emitter posts mounted along the test bay
    g.beginFill(0x2e3646);
    g.drawRect(leftX - 4, 86, 5, 50);
    g.drawRect(rightX - 1, 86, 5, 50);
    g.endFill();

    const active = this.sensorActive;
    const zoneTop = Math.round(this.dodgeThresholdY);
    const zoneBottom = PRESS_IMPACT_Y - 1;

    // Faint vertical timing bracket markers
    const lineColor = active ? 0x38e54d : this.lampMode === 'warn' || this.lampMode === 'danger' ? 0xf4b41b : 0x3c4659;
    const lineAlpha = active ? 0.95 : 0.35;

    g.beginFill(lineColor, lineAlpha);
    g.drawRect(leftX + 1, zoneTop, 3, 1);
    g.drawRect(rightX - 4, zoneTop, 3, 1);
    g.drawRect(leftX + 1, zoneTop, 1, zoneBottom - zoneTop);
    g.drawRect(rightX - 2, zoneTop, 1, zoneBottom - zoneTop);
    g.endFill();

    // When inside the just-dodge zone, flash crisp horizontal laser beam cue across the sides
    if (active) {
      g.beginFill(0x38e54d, 0.22);
      g.drawRect(leftX + 2, zoneTop, (rightX - leftX) - 4, 2);
      g.endFill();
      g.beginFill(0x38e54d, 0.9);
      g.drawRect(leftX - 2, zoneTop - 1, 3, 3);
      g.drawRect(rightX - 1, zoneTop - 1, 3, 3);
      g.endFill();
    }
  }

  _drawPress() {
    const g = this.pressGfx;
    g.clear();

    const cx = LOGICAL_WIDTH / 2;
    const bottomY = Math.round(this.pressY);
    const headH = 26;
    const headW = 86;
    const headTop = bottomY - headH;
    const headLeft = cx - headW / 2;

    // Twin heavy hydraulic piston rods extending from ceiling beam (y=14) down to press head
    const rodPositions = [cx - 24, cx + 14];
    for (const rx of rodPositions) {
      const rodH = Math.max(0, headTop - 14);
      g.beginFill(0x4b576e);
      g.drawRect(rx, 14, 10, rodH);
      g.endFill();
      g.beginFill(0x7c8aa3);
      g.drawRect(rx + 2, 14, 2, rodH);
      g.endFill();
      g.beginFill(0x212733);
      g.drawRect(rx + 8, 14, 2, rodH);
      g.endFill();
    }

    // Center hydraulic actuator tube
    const centerH = Math.max(0, headTop - 14);
    g.beginFill(0x262d3b);
    g.drawRect(cx - 7, 14, 14, centerH);
    g.endFill();
    g.beginFill(0x3a4458);
    g.drawRect(cx - 5, 14, 3, centerH);
    g.endFill();

    // Press Head Armored Steel Housing
    g.beginFill(0x2e3646);
    g.drawRect(headLeft, headTop, headW, headH - 6);
    g.endFill();

    // Top bevel highlight & side dark edges
    g.beginFill(0x49556c);
    g.drawRect(headLeft + 1, headTop + 1, headW - 2, 2);
    g.endFill();
    g.beginFill(0x161a22);
    g.drawRect(headLeft, headTop, headW, 1);
    g.drawRect(headLeft, headTop, 1, headH);
    g.drawRect(headLeft + headW - 1, headTop, 1, headH);
    g.endFill();

    // Central pressure core vent on press housing
    g.beginFill(0x1a1f29);
    g.drawRect(cx - 18, headTop + 5, 36, 11);
    g.endFill();
    const coreColor =
      this.lampMode === 'danger'
        ? 0xff5252
        : this.lampMode === 'warn'
        ? 0xf4b41b
        : this.lampMode === 'pass'
        ? 0x38e54d
        : 0x355e43;
    g.beginFill(coreColor, 0.85);
    g.drawRect(cx - 14, headTop + 9, 28, 3);
    g.endFill();

    // Twin Warning Beacon Lamps on press shoulders
    const blinkOn = Math.sin(this.lampBlink) > 0;
    let lampFill = 0x3a4356;
    if (this.lampMode === 'warn') lampFill = blinkOn ? 0xf4b41b : 0x705110;
    if (this.lampMode === 'danger') lampFill = blinkOn ? 0xff4b4b : 0xf4b41b;
    if (this.lampMode === 'pass') lampFill = 0x38e54d;
    if (this.lampMode === 'fail') lampFill = 0xff3b3b;

    const lampXs = [headLeft + 6, headLeft + headW - 14];
    for (const lx of lampXs) {
      g.beginFill(0x141820);
      g.drawRect(lx - 1, headTop + 5, 10, 9);
      g.endFill();
      g.beginFill(lampFill);
      g.drawRect(lx, headTop + 6, 8, 7);
      g.endFill();
      // Lamp glass specular pixel
      g.beginFill(0xffffff, 0.65);
      g.drawRect(lx + 1, headTop + 7, 2, 2);
      g.endFill();
    }

    // Lower striking ram plate with industrial yellow/black diagonal hazard stripes
    const ramTop = bottomY - 6;
    g.beginFill(0x181c24);
    g.drawRect(headLeft, ramTop, headW, 6);
    g.endFill();

    for (let sx = headLeft + 2; sx < headLeft + headW - 6; sx += 10) {
      g.beginFill(0xf4b41b);
      g.drawPolygon([sx, ramTop, sx + 5, ramTop, sx + 2, ramTop + 5, sx - 2, ramTop + 5]);
      g.endFill();
    }

    // Bottom heavy steel impact sole
    g.beginFill(0x525f78);
    g.drawRect(headLeft - 1, bottomY - 2, headW + 2, 2);
    g.endFill();
    g.beginFill(0x12151c);
    g.drawRect(headLeft - 1, bottomY, headW + 2, 1);
    g.endFill();
  }

  destroy() {
    this._destroyed = true;
    if (this._unsubUpdate) {
      this._unsubUpdate();
      this._unsubUpdate = null;
    }
  }
}
