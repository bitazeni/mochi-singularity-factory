/**
 * main.js — Portal controller, standby conveyor scene with robotic poking arm,
 * test line lifecycle management, input routing, and result reporting.
 */

import { factoryState } from './core/state.js';
import { audioEngine } from './core/audio.js?v=2';
import { FactoryRenderer, LOGICAL_WIDTH } from './core/renderer.js';
import { MochiActor } from './core/mochi.js?v=2';
import { TEST_LINES, getLineById, pickRandomPlayableLine } from './lines/registry.js?v=2';

const POKE_AI_LOGS = [
  '物理接触検知：検体No.001（無印）、弾力正常。',
  '外圧応答 0.04秒。表面亀裂ナシ。表情変化ナシ。',
  'ストレスログ更新。検体ノ感情反応：検出不能。',
  '定期触診完了。粘弾性係数 99.4%。無印品質維持。',
  '反復押圧ヲ確認。検体ハ依然トシテ真顔ヲ維持。',
];

/**
 * PortalStandbyScene — Idle conveyor belt with MochiActor and ceiling-mounted
 * small robotic poking arm easter egg.
 */
class PortalStandbyScene {
  constructor({ renderer, audio, state, onStatusText }) {
    this.renderer = renderer;
    this.audio = audio;
    this.state = state;
    this.onStatusText = onStatusText;

    this._destroyed = false;
    this._pokeCount = 0;

    // Small overhead robotic poking arm state
    this.armState = 'REST'; // 'REST' | 'EXTEND' | 'HOLD' | 'RETRACT'
    this.armRestY = 44;
    this.armPokeY = 123;
    this.armTipY = this.armRestY;
    this.armTimer = 0;

    this._setup();
  }

  _setup() {
    const PIXI = window.PIXI;
    this.renderer.clearScene();

    this._updateBg = this.renderer.buildFactoryBackground();
    this._conveyor = this.renderer.buildConveyorBelt(138);

    // Small ceiling-mounted robotic inspection arm in machine layer
    this.armGfx = new PIXI.Graphics();
    this.renderer.layers.machine.addChild(this.armGfx);

    // Protagonist mochi idling at conveyor center
    this.mochi = new MochiActor(LOGICAL_WIDTH / 2, 138);
    this.renderer.layers.actor.addChild(this.mochi.container);

    // Subtle crisp pixel label hovering on the upper rail
    this.standbyTag = new PIXI.Text('STANDBY // CLICK MOCHI', {
      fontFamily: '"DotGothic16", "Share Tech Mono", monospace',
      fontSize: 8,
      fill: 0x38e54d,
      letterSpacing: 1,
    });
    this.standbyTag.alpha = 0.65;
    this.standbyTag.x = 24;
    this.standbyTag.y = 18;
    this.renderer.layers.fx.addChild(this.standbyTag);

    this._drawArm();
    this._unsubUpdate = this.renderer.onUpdate((dt) => this._update(dt));

    if (this.onStatusText) {
      this.onStatusText('検体No.001（無印）、弾力正常。待機ライン稼働中。');
    }
  }

  isPointOverMochi(lx, ly) {
    return this.mochi.containsPoint(lx, ly);
  }

  handleCanvasClick(lx, ly) {
    if (this._destroyed) return false;
    if (!this.mochi.containsPoint(lx, ly)) return false;

    // Trigger small overhead robotic arm poke
    this.armState = 'EXTEND';
    this.armTimer = 0;
    return true;
  }

  _executePokeImpact() {
    this._pokeCount += 1;
    this.mochi.triggerPoke();
    this.audio.playMochiDeform('poke');
    this.state.addStress(1);
    this.renderer.shake(1.8, 0.11);
    this.renderer.emitSparks(LOGICAL_WIDTH / 2, 122, 7, {
      color: 0x38e54d,
      altColor: 0xf4b41b,
      speedMin: 25,
      speedMax: 75,
    });
    this.renderer.emitShockwave(LOGICAL_WIDTH / 2, 136, {
      color: 0x38e54d,
      startRx: 6,
      startRy: 2,
      endRx: 28,
      endRy: 6,
      life: 0.18,
    });

    if (this.onStatusText) {
      const msg = POKE_AI_LOGS[this._pokeCount % POKE_AI_LOGS.length];
      this.onStatusText(msg);
    }
  }

  _update(dt) {
    if (this._destroyed) return;

    this._updateBg(dt);
    this._conveyor.update(dt, 18);
    this.mochi.update(dt);

    switch (this.armState) {
      case 'EXTEND': {
        this.armTipY += 560 * dt;
        if (this.armTipY >= this.armPokeY) {
          this.armTipY = this.armPokeY;
          this.armState = 'HOLD';
          this.armTimer = 0.08;
          this._executePokeImpact();
        }
        break;
      }
      case 'HOLD': {
        this.armTimer -= dt;
        if (this.armTimer <= 0) {
          this.armState = 'RETRACT';
        }
        break;
      }
      case 'RETRACT': {
        this.armTipY -= 310 * dt;
        if (this.armTipY <= this.armRestY) {
          this.armTipY = this.armRestY;
          this.armState = 'REST';
        }
        break;
      }
      case 'REST':
      default:
        break;
    }

    this._drawArm();
  }

  _drawArm() {
    const g = this.armGfx;
    g.clear();

    const cx = LOGICAL_WIDTH / 2;
    const tipY = Math.round(this.armTipY);

    // Ceiling rail mount bracket
    g.beginFill(0x2e3646);
    g.drawRect(cx - 12, 14, 24, 8);
    g.endFill();
    g.beginFill(0x46536b);
    g.drawRect(cx - 10, 15, 20, 2);
    g.endFill();
    g.beginFill(this.armState === 'REST' ? 0x38e54d : 0xf4b41b);
    g.drawRect(cx - 2, 17, 4, 2);
    g.endFill();

    // Telescoping hydraulic probe rod
    const rodTop = 22;
    const rodH = Math.max(2, tipY - 12 - rodTop);
    g.beginFill(0x4c5870);
    g.drawRect(cx - 3, rodTop, 6, rodH);
    g.endFill();
    g.beginFill(0x7c8aa4);
    g.drawRect(cx - 2, rodTop, 2, rodH);
    g.endFill();

    // Articulated mini-probe housing with warning yellow stripe
    const headY = tipY - 12;
    g.beginFill(0x2e3646);
    g.drawRect(cx - 6, headY, 12, 7);
    g.endFill();
    g.beginFill(0xf4b41b);
    g.drawRect(cx - 5, headY + 4, 10, 2);
    g.endFill();

    // Soft tactile rubber poker tip
    g.beginFill(0x181c24);
    g.drawRect(cx - 3, headY + 7, 6, 4);
    g.endFill();
    g.beginFill(0x6c7a94);
    g.drawRect(cx - 4, headY + 10, 8, 2);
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

/* ==========================================================================
   Main Application Controller
   ========================================================================== */

class MochiFactoryApp {
  constructor() {
    this.dom = {
      statTotalTests: document.getElementById('stat-total-tests'),
      statStressLog: document.getElementById('stat-stress-log'),
      btnSfxToggle: document.getElementById('btn-sfx-toggle'),
      sfxToggleLabel: document.getElementById('sfx-toggle-label'),
      monitorModeBadge: document.getElementById('monitor-mode-badge'),
      monitorLineTitle: document.getElementById('monitor-line-title'),
      btnAbortTest: document.getElementById('btn-abort-test'),
      canvasMount: document.getElementById('canvas-mount'),
      aiStatusText: document.getElementById('ai-status-text'),
      controlsHint: document.getElementById('game-controls-hint'),
      hintText: document.getElementById('hint-text'),
      portalDeck: document.getElementById('portal-deck'),
      btnAutoDispatch: document.getElementById('btn-auto-dispatch'),
      lineCardsGrid: document.getElementById('line-cards-grid'),
      resultOverlay: document.getElementById('result-overlay'),
      resultLineCode: document.getElementById('result-line-code'),
      resultPassBadge: document.getElementById('result-pass-badge'),
      resScoreLabel: document.getElementById('res-score-label'),
      resScore: document.getElementById('res-score'),
      resBest: document.getElementById('res-best'),
      resNewRecord: document.getElementById('res-new-record'),
      resRecovery: document.getElementById('res-recovery'),
      resComment: document.getElementById('res-comment'),
      btnRetry: document.getElementById('btn-retry'),
      btnReturnPortal: document.getElementById('btn-return-portal'),
    };

    this.mode = 'portal'; // 'portal' | 'game' | 'result'
    this.activeScene = null;
    this.activeLineId = null;
    this._resultAcceptTime = 0;
    this._pointerHeld = false;
    this._keysHeld = new Set();

    // Sync audio preference from persisted state
    audioEngine.setEnabled(factoryState.isSfxEnabled());

    // Initialize PixiJS 320x180 WebGL renderer
    this.renderer = new FactoryRenderer(this.dom.canvasMount);

    this._bindEvents();

    // Subscribe UI telemetry & cards to persistent state updates
    factoryState.subscribe((snapshot) => this._renderState(snapshot));

    // Start in portal standby line
    this.enterPortal();
  }

  _syncHoldState() {
    if (this.mode === 'game' && this.activeScene && typeof this.activeScene.handleActionHold === 'function') {
      this.activeScene.handleActionHold(this._pointerHeld || this._keysHeld.size > 0);
    }
  }

  _resetHoldState() {
    this._pointerHeld = false;
    this._keysHeld.clear();
    if (this.activeScene && typeof this.activeScene.handleActionHold === 'function') {
      this.activeScene.handleActionHold(false);
    }
  }

  _bindEvents() {
    // Unlock Web Audio safely on first user gesture
    const unlockAudio = () => audioEngine.unlock();
    window.addEventListener('pointerdown', unlockAudio, { passive: true });
    window.addEventListener('keydown', unlockAudio, { passive: true });

    // SFX toggle button
    this.dom.btnSfxToggle.addEventListener('click', () => {
      const enabled = factoryState.toggleSfx();
      audioEngine.setEnabled(enabled);
      if (enabled) {
        audioEngine.playUiConfirm();
      }
    });

    // Random auto-dispatch button
    this.dom.btnAutoDispatch.addEventListener('click', () => {
      const line = pickRandomPlayableLine();
      if (!line) return;
      audioEngine.playUiConfirm();
      this.startLine(line.id);
    });

    // Abort active test & return to factory monitor
    this.dom.btnAbortTest.addEventListener('click', () => {
      audioEngine.playUiConfirm();
      this.enterPortal();
    });

    // Result modal actions
    this.dom.btnRetry.addEventListener('click', () => {
      if (!this.activeLineId) return;
      audioEngine.playUiConfirm();
      this.startLine(this.activeLineId);
    });

    this.dom.btnReturnPortal.addEventListener('click', () => {
      audioEngine.playUiConfirm();
      this.enterPortal();
    });

    // Canvas pointer interactions (portal poke OR minigame 1-button tap/hold)
    this.renderer.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      audioEngine.unlock();

      if (this.mode === 'portal' && this.activeScene) {
        const pt = this.renderer.clientToLogical(e.clientX, e.clientY);
        this.activeScene.handleCanvasClick(pt.x, pt.y);
      } else if (this.mode === 'game' && this.activeScene) {
        this._pointerHeld = true;
        if (typeof this.activeScene.handleActionInput === 'function') {
          this.activeScene.handleActionInput();
        }
        this._syncHoldState();
      }
    });

    const releasePointer = () => {
      if (!this._pointerHeld) return;
      this._pointerHeld = false;
      this._syncHoldState();
    };
    window.addEventListener('pointerup', releasePointer);
    window.addEventListener('pointercancel', releasePointer);
    window.addEventListener('blur', () => this._resetHoldState());

    // Show pointer cursor when hovering over mochi in portal standby mode
    this.renderer.canvas.addEventListener('pointermove', (e) => {
      if (this.mode === 'portal' && this.activeScene) {
        const pt = this.renderer.clientToLogical(e.clientX, e.clientY);
        const over = this.activeScene.isPointOverMochi(pt.x, pt.y);
        this.renderer.canvas.classList.toggle('cursor-pointer', over);
      } else {
        this.renderer.canvas.classList.toggle('cursor-pointer', this.mode === 'game');
      }
    });

    // Keyboard controls: Space or Z for 1-button minigame tap/hold; R/Enter for quick retry on result
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;

      const isActionKey = e.code === 'Space' || e.code === 'KeyZ';

      if (this.mode === 'game' && isActionKey) {
        e.preventDefault();
        audioEngine.unlock();
        this._keysHeld.add(e.code);
        if (this.activeScene && typeof this.activeScene.handleActionInput === 'function') {
          this.activeScene.handleActionInput();
        }
        this._syncHoldState();
        return;
      }

      if (this.mode === 'result' && performance.now() > this._resultAcceptTime) {
        if (e.code === 'KeyR' || e.code === 'Enter') {
          e.preventDefault();
          audioEngine.playUiConfirm();
          if (this.activeLineId) this.startLine(this.activeLineId);
        } else if (e.code === 'Escape') {
          e.preventDefault();
          audioEngine.playUiConfirm();
          this.enterPortal();
        }
      }
    });

    window.addEventListener('keyup', (e) => {
      if (this._keysHeld.delete(e.code)) {
        this._syncHoldState();
      }
    });
  }

  _setStatusText(text) {
    this.dom.aiStatusText.textContent = text;
  }

  _destroyActiveScene() {
    this._resetHoldState();
    if (this.activeScene && typeof this.activeScene.destroy === 'function') {
      this.activeScene.destroy();
    }
    this.activeScene = null;
  }

  enterPortal() {
    this._destroyActiveScene();
    this.mode = 'portal';
    this.activeLineId = null;

    this.dom.resultOverlay.classList.add('is-hidden');
    this.dom.btnAbortTest.classList.add('is-hidden');
    this.dom.controlsHint.classList.add('is-hidden');
    this.dom.portalDeck.classList.remove('is-hidden');

    this.dom.monitorModeBadge.textContent = 'STANDBY';
    this.dom.monitorModeBadge.classList.remove('is-active');
    this.dom.monitorLineTitle.textContent = '中央待機ライン // 検体No.001（無印）';

    this.activeScene = new PortalStandbyScene({
      renderer: this.renderer,
      audio: audioEngine,
      state: factoryState,
      onStatusText: (msg) => this._setStatusText(msg),
    });
  }

  startLine(lineId) {
    const lineDef = getLineById(lineId);
    if (!lineDef || !lineDef.playable || !lineDef.createGame) return;

    this._destroyActiveScene();
    this.mode = 'game';
    this.activeLineId = lineDef.id;

    this.dom.resultOverlay.classList.add('is-hidden');
    this.dom.btnAbortTest.classList.remove('is-hidden');
    this.dom.controlsHint.classList.remove('is-hidden');
    this.dom.portalDeck.classList.add('is-hidden');

    if (this.dom.hintText && lineDef.controlsHint) {
      this.dom.hintText.textContent = lineDef.controlsHint;
    }

    this.dom.monitorModeBadge.textContent = 'TESTING';
    this.dom.monitorModeBadge.classList.add('is-active');
    this.dom.monitorLineTitle.textContent = `${lineDef.code} // ${lineDef.name}`;
    this.renderer.canvas.classList.add('cursor-pointer');

    this.activeScene = lineDef.createGame({
      renderer: this.renderer,
      audio: audioEngine,
      state: factoryState,
      onStatusText: (msg) => this._setStatusText(msg),
      onFinish: (result) => this._showResult(result),
    });
  }

  _showResult(result) {
    this._resetHoldState();
    this.mode = 'result';
    this._resultAcceptTime = performance.now() + 350;

    this.dom.resultLineCode.textContent = result.lineMeta.code;
    if (this.dom.resScoreLabel) {
      this.dom.resScoreLabel.textContent = result.lineMeta.scoreLabel || '耐久回数';
    }
    this.dom.resScore.textContent = String(result.score).padStart(2, '0');
    this.dom.resBest.textContent = String(result.bestScore).padStart(2, '0');
    this.dom.resRecovery.textContent = result.recoveryRate;
    this.dom.resComment.textContent = result.comment;

    this.dom.resNewRecord.classList.toggle('is-hidden', !result.isNewRecord);

    if (result.passed) {
      this.dom.resultPassBadge.textContent = 'PASS';
      this.dom.resultPassBadge.classList.remove('is-fail');
    } else {
      this.dom.resultPassBadge.textContent = 'RETEST';
      this.dom.resultPassBadge.classList.add('is-fail');
    }

    this.dom.resultOverlay.classList.remove('is-hidden');
    this.renderer.canvas.classList.remove('cursor-pointer');
  }

  _renderState(snapshot) {
    // Update header telemetry
    this.dom.statTotalTests.textContent = String(snapshot.totalTests).padStart(4, '0');
    this.dom.statStressLog.textContent = String(snapshot.stressLog).padStart(4, '0');

    // Update SFX toggle button
    this.dom.btnSfxToggle.setAttribute('aria-pressed', String(snapshot.sfxEnabled));
    this.dom.sfxToggleLabel.textContent = snapshot.sfxEnabled ? 'SFX: ON' : 'SFX: OFF';

    // Render dynamic test line cards from registry
    this._renderLineCards();
  }

  _renderLineCards() {
    const grid = this.dom.lineCardsGrid;
    grid.innerHTML = '';

    for (const line of TEST_LINES) {
      const rec = factoryState.getLineRecord(line.id);
      const card = document.createElement('button');
      card.type = 'button';
      card.id = `card-${line.id}`;
      card.className = `line-card ${line.playable ? 'is-playable' : 'is-offline'}`;
      card.disabled = !line.playable;

      const unit = line.passUnit || '回';
      const badgeText = !line.playable
        ? 'OFFLINE'
        : rec.passed
        ? 'PASS'
        : `PASS: ${line.passThreshold}${unit}`;
      const badgeClass = rec.passed ? 'card-badge is-pass' : 'card-badge';

      const tagsHtml = line.tags
        .map((t) => `<span class="card-tag">${t}</span>`)
        .join('');

      card.innerHTML = `
        <div class="card-top-row">
          <span class="card-code">${line.code}</span>
          <span class="${badgeClass}">${badgeText}</span>
        </div>
        <h3 class="card-title">${line.name}</h3>
        <p class="card-desc">${line.shortDesc}</p>
        <div class="card-tags">${tagsHtml}</div>
        <div class="card-footer">
          <span class="card-highscore">HIGH SCORE: ${String(rec.bestScore).padStart(2, '0')}</span>
          <span class="card-cta">${line.playable ? 'LAUNCH &gt;' : 'MAINTENANCE'}</span>
        </div>
      `;

      if (line.playable) {
        card.addEventListener('click', () => {
          audioEngine.playUiConfirm();
          this.startLine(line.id);
        });
      }

      grid.appendChild(card);
    }
  }
}

function ensurePixiLoaded() {
  if (typeof window.PIXI !== 'undefined') {
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('./vendor/pixi.min.js', import.meta.url).href;
    script.onload = () => {
      if (typeof window.PIXI !== 'undefined') {
        resolve();
      } else {
        reject(new Error('PixiJS v7 local fallback loaded without PIXI global.'));
      }
    };
    script.onerror = () => {
      reject(new Error('PixiJS v7 failed to load from CDN and local fallback.'));
    };
    document.head.appendChild(script);
  });
}

async function boot() {
  try {
    await ensurePixiLoaded();
    window.__mochiFactory = new MochiFactoryApp();
  } catch (err) {
    console.error('[MOCHI-SINGULARITY FACTORY] Initialization error:', err);
    const status = document.getElementById('ai-status-text');
    if (status) {
      status.textContent = `システム初期化エラー：${err.message}`;
    }
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
