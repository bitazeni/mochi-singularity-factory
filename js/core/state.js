/**
 * FactoryState — Persistent factory metrics and per-line records.
 * Stored locally via localStorage with safe schema migration/fallback.
 */

const STORAGE_KEY = 'mochi_singularity_factory_v1';

function createDefaultState() {
  return {
    totalTests: 0,
    stressLog: 0,
    sfxEnabled: true,
    lines: {},
  };
}

class FactoryState {
  constructor() {
    this._data = this._load();
    this._listeners = new Set();
  }

  _load() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      return {
        totalTests: Number.isFinite(parsed.totalTests) ? Math.max(0, Math.floor(parsed.totalTests)) : 0,
        stressLog: Number.isFinite(parsed.stressLog) ? Math.max(0, Math.floor(parsed.stressLog)) : 0,
        sfxEnabled: typeof parsed.sfxEnabled === 'boolean' ? parsed.sfxEnabled : true,
        lines: parsed.lines && typeof parsed.lines === 'object' ? parsed.lines : {},
      };
    } catch {
      return createDefaultState();
    }
  }

  _save() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this._data));
    } catch {
      // Ignore storage quota or private-mode errors gracefully
    }
    this._emit();
  }

  _emit() {
    const snapshot = this.getSnapshot();
    for (const fn of this._listeners) {
      try {
        fn(snapshot);
      } catch (err) {
        console.error('[FactoryState] listener error:', err);
      }
    }
  }

  subscribe(listener) {
    this._listeners.add(listener);
    listener(this.getSnapshot());
    return () => this._listeners.delete(listener);
  }

  getSnapshot() {
    return {
      totalTests: this._data.totalTests,
      stressLog: this._data.stressLog,
      sfxEnabled: this._data.sfxEnabled,
      lines: { ...this._data.lines },
    };
  }

  getLineRecord(lineId) {
    const rec = this._data.lines[lineId];
    return {
      bestScore: rec && Number.isFinite(rec.bestScore) ? rec.bestScore : 0,
      passed: Boolean(rec && rec.passed),
      playCount: rec && Number.isFinite(rec.playCount) ? rec.playCount : 0,
    };
  }

  addStress(amount = 1) {
    const inc = Math.max(1, Math.floor(amount));
    this._data.stressLog += inc;
    this._save();
    return this._data.stressLog;
  }

  recordTestResult(lineId, score, passThreshold) {
    const prev = this.getLineRecord(lineId);
    const cleanScore = Math.max(0, Math.floor(score));
    const isNewRecord = cleanScore > prev.bestScore;
    const passedNow = cleanScore >= passThreshold;

    this._data.totalTests += 1;
    this._data.lines[lineId] = {
      bestScore: Math.max(prev.bestScore, cleanScore),
      passed: prev.passed || passedNow,
      playCount: prev.playCount + 1,
    };
    this._save();

    return {
      score: cleanScore,
      bestScore: this._data.lines[lineId].bestScore,
      isNewRecord,
      passed: passedNow,
      everPassed: this._data.lines[lineId].passed,
    };
  }

  isSfxEnabled() {
    return this._data.sfxEnabled;
  }

  toggleSfx() {
    this._data.sfxEnabled = !this._data.sfxEnabled;
    this._save();
    return this._data.sfxEnabled;
  }

  setSfxEnabled(enabled) {
    this._data.sfxEnabled = Boolean(enabled);
    this._save();
    return this._data.sfxEnabled;
  }
}

export const factoryState = new FactoryState();
