/**
 * FactoryRenderer — PixiJS v7 WebGL renderer at 320x180 logical 16-bit resolution.
 *
 * Layer separation:
 *   1. bg      (factory walls, girders, pipes, dim indicators)
 *   2. machine (conveyor belt, press rig, robotic arm)
 *   3. actor   (protagonist mochi)
 *   4. fx      (additive-blended sparks, impact rings, flashes)
 *
 * Includes custom CRT 180-line scanline + corner vignette fragment shader (PIXI.Filter),
 * pixel-snapped screen shake, and deltaTime-clamped stable update loop.
 */

export const LOGICAL_WIDTH = 320;
export const LOGICAL_HEIGHT = 180;
export const RENDER_SCALE = 3; // 960x540 crisp WebGL backing buffer over 320x180 logical pixel space

const CRT_VERTEX_SHADER = `
attribute vec2 aVertexPosition;

uniform mat3 projectionMatrix;
uniform vec4 inputSize;
uniform vec4 outputFrame;

varying vec2 vTextureCoord;
varying vec2 vLogicalPos;
varying vec2 vNormUv;

void main(void) {
  vec2 size = max(outputFrame.zw, vec2(0.0));
  vec2 position = aVertexPosition * size + outputFrame.xy;
  gl_Position = vec4((projectionMatrix * vec3(position, 1.0)).xy, 0.0, 1.0);
  vTextureCoord = aVertexPosition * (size * inputSize.zw);
  vLogicalPos = aVertexPosition * size;
  vNormUv = aVertexPosition;
}
`;

const CRT_FRAGMENT_SHADER = `
varying vec2 vTextureCoord;
varying vec2 vLogicalPos;
varying vec2 vNormUv;

uniform sampler2D uSampler;
uniform float uTime;
uniform float uFlash;

void main(void) {
  vec4 color = texture2D(uSampler, vTextureCoord);

  // Delicate 180-line PVM-style CRT scanline (1/3 sub-row gap per logical row so HUD text stays razor-sharp)
  float scanGap = step(0.67, fract(vLogicalPos.y));
  float scanline = mix(1.0, 0.93, scanGap);

  // Subtle four-corner CRT vignette
  vec2 centered = vNormUv - 0.5;
  float distSq = dot(centered, centered);
  float vignette = clamp(1.0 - distSq * 0.72, 0.72, 1.0);

  // Apply scanlines, vignette, and impact flash boost
  vec3 finalRgb = color.rgb * scanline * vignette;
  finalRgb += vec3(uFlash * 0.22, uFlash * 0.18, uFlash * 0.08);

  gl_FragColor = vec4(finalRgb, color.a);
}
`;

export class FactoryRenderer {
  constructor(mountEl) {
    if (typeof window.PIXI === 'undefined') {
      throw new Error('PixiJS v7 failed to load from CDN.');
    }

    const PIXI = window.PIXI;

    // Enforce crisp 16-bit nearest-neighbor pixel rendering globally
    PIXI.settings.SCALE_MODE = PIXI.SCALE_MODES.NEAREST;
    PIXI.settings.ROUND_PIXELS = true;
    if (PIXI.BaseTexture && PIXI.BaseTexture.defaultOptions) {
      PIXI.BaseTexture.defaultOptions.scaleMode = PIXI.SCALE_MODES.NEAREST;
    }

    this.app = new PIXI.Application({
      width: LOGICAL_WIDTH,
      height: LOGICAL_HEIGHT,
      backgroundColor: 0x181c24,
      antialias: false,
      resolution: RENDER_SCALE,
      autoDensity: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });

    this.canvas = this.app.view;
    this.canvas.id = 'factory-canvas';
    this.canvas.setAttribute('aria-label', 'MOCHI-SINGULARITY FACTORY 試験ラインモニター');
    mountEl.innerHTML = '';
    mountEl.appendChild(this.canvas);

    // Root world container (shifted for pixel-snapped screen shake)
    this.world = new PIXI.Container();
    this.app.stage.addChild(this.world);

    // 4 strictly separated rendering layers
    this.layers = {
      bg: new PIXI.Container(),
      machine: new PIXI.Container(),
      actor: new PIXI.Container(),
      fx: new PIXI.Container(),
    };
    this.world.addChild(this.layers.bg);
    this.world.addChild(this.layers.machine);
    this.world.addChild(this.layers.actor);
    this.world.addChild(this.layers.fx);

    // Apply custom CRT scanline + corner vignette shader filter at full 3x backing resolution
    this.crtFilter = new PIXI.Filter(CRT_VERTEX_SHADER, CRT_FRAGMENT_SHADER, {
      uTime: 0,
      uFlash: 0,
    });
    this.crtFilter.resolution = RENDER_SCALE;
    this.app.stage.filterArea = new PIXI.Rectangle(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    this.app.stage.filters = [this.crtFilter];

    // Screen shake state
    this._shakeIntensity = 0;
    this._shakeDuration = 0;
    this._shakeElapsed = 0;
    this._flashAlpha = 0;

    // Additive spark & ring particle pool in fx layer
    this._particles = [];
    this._fxGraphics = new PIXI.Graphics();
    this._fxGraphics.blendMode = PIXI.BLEND_MODES.ADD;
    this.layers.fx.addChild(this._fxGraphics);

    // Registered scene/system update callbacks
    this._updaters = new Set();
    this._elapsed = 0;

    this.app.ticker.add(() => {
      // Clamp deltaTime (seconds) for physics stability across refresh rates & tab switches
      const dt = Math.min(this.app.ticker.deltaMS / 1000, 0.05);
      this._update(dt);
    });
  }

  onUpdate(fn) {
    this._updaters.add(fn);
    return () => this._updaters.delete(fn);
  }

  /**
   * Create crisp 3x high-legibility HUD text over the 320x180 logical pixel-art scene.
   */
  createHudText(text, style = {}) {
    const PIXI = window.PIXI;
    const txt = new PIXI.Text(text, {
      fontFamily: '"DotGothic16", "Share Tech Mono", "Hiragino Kaku Gothic ProN", sans-serif',
      fontSize: 10,
      fill: 0x38e54d,
      stroke: 0x0b0e14,
      strokeThickness: 2.5,
      lineJoin: 'round',
      letterSpacing: 0.6,
      ...style,
    });
    txt.resolution = RENDER_SCALE;
    return txt;
  }

  /**
   * Clear dynamic scene contents while preserving the persistent FX graphics layer.
   */
  clearScene() {
    this.layers.bg.removeChildren();
    this.layers.machine.removeChildren();
    this.layers.actor.removeChildren();
    this.layers.fx.removeChildren();
    this.layers.fx.addChild(this._fxGraphics);
    this._particles.length = 0;
    this._fxGraphics.clear();
  }

  /**
   * Trigger pixel-snapped screen shake.
   * @param {number} intensity Max pixel displacement (in logical 320x180 pixels)
   * @param {number} duration Duration in seconds
   */
  shake(intensity = 4, duration = 0.22) {
    if (intensity >= this._shakeIntensity || this._shakeElapsed >= this._shakeDuration) {
      this._shakeIntensity = intensity;
      this._shakeDuration = Math.max(0.05, duration);
      this._shakeElapsed = 0;
    }
  }

  /**
   * Trigger brief screen exposure flash on heavy impact.
   */
  flash(amount = 0.8) {
    this._flashAlpha = Math.max(this._flashAlpha, Math.min(1.0, amount));
  }

  /**
   * Emit additive-blended industrial sparks in the fx layer.
   */
  emitSparks(x, y, count = 14, options = {}) {
    const color = options.color ?? 0xf4b41b;
    const altColor = options.altColor ?? 0xfff3b0;
    const speedMin = options.speedMin ?? 45;
    const speedMax = options.speedMax ?? 145;
    const spreadUp = options.spreadUp ?? true;

    for (let i = 0; i < count; i++) {
      const angle = spreadUp
        ? -Math.PI * (0.08 + Math.random() * 0.84)
        : Math.random() * Math.PI * 2;
      const speed = speedMin + Math.random() * (speedMax - speedMin);
      const life = 0.18 + Math.random() * 0.24;
      this._particles.push({
        type: 'spark',
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - (spreadUp ? 18 : 0),
        gravity: options.gravity ?? 260,
        size: Math.random() > 0.55 ? 2 : 1,
        color: Math.random() > 0.35 ? color : altColor,
        life,
        maxLife: life,
      });
    }
  }

  /**
   * Emit an expanding additive impact shockwave ring in the fx layer.
   */
  emitShockwave(x, y, options = {}) {
    const life = options.life ?? 0.24;
    this._particles.push({
      type: 'ring',
      x,
      y,
      rx: options.startRx ?? 8,
      ry: options.startRy ?? 3,
      endRx: options.endRx ?? 48,
      endRy: options.endRy ?? 14,
      color: options.color ?? 0x38e54d,
      life,
      maxLife: life,
    });
  }

  /**
   * Emit soft rising white-yellow steam or pressure puffs.
   */
  emitSteam(x, y, count = 6, color = 0x9aa8bd) {
    for (let i = 0; i < count; i++) {
      const life = 0.28 + Math.random() * 0.22;
      this._particles.push({
        type: 'puff',
        x: x + (Math.random() - 0.5) * 24,
        y: y + (Math.random() - 0.5) * 4,
        vx: (Math.random() - 0.5) * 42,
        vy: -(16 + Math.random() * 24),
        size: 2 + Math.floor(Math.random() * 3),
        color,
        life,
        maxLife: life,
      });
    }
  }

  /**
   * Convert a pointer client coordinate to logical 320x180 canvas coordinates.
   */
  clientToLogical(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * LOGICAL_WIDTH,
      y: ((clientY - rect.top) / rect.height) * LOGICAL_HEIGHT,
    };
  }

  /**
   * Populate the reusable 16-bit dark industrial factory background in the bg layer.
   * Returns an update(dt) function for subtle animated background beacons & vents.
   */
  buildFactoryBackground() {
    const PIXI = window.PIXI;
    const bg = this.layers.bg;
    bg.removeChildren();

    const g = new PIXI.Graphics();

    // Base dark slate wall
    g.beginFill(0x181c24);
    g.drawRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
    g.endFill();

    // Recessed upper bay & distant industrial abyss
    g.beginFill(0x12161d);
    g.drawRect(0, 14, LOGICAL_WIDTH, 118);
    g.endFill();

    // Subtle horizontal bulkhead ribs (Mega Man X / DKC factory wall plating)
    for (let y = 20; y < 130; y += 18) {
      g.beginFill(0x1d232e);
      g.drawRect(0, y, LOGICAL_WIDTH, 2);
      g.endFill();
      g.beginFill(0x0f1218);
      g.drawRect(0, y + 2, LOGICAL_WIDTH, 1);
      g.endFill();
    }

    // Distant vertical structural columns & cross-bracing
    const farPillars = [28, 96, 160, 224, 292];
    for (const px of farPillars) {
      g.beginFill(0x202734);
      g.drawRect(px - 8, 14, 16, 118);
      g.endFill();
      g.beginFill(0x283040);
      g.drawRect(px - 6, 14, 3, 118);
      g.endFill();
      g.beginFill(0x141820);
      g.drawRect(px + 5, 14, 3, 118);
      g.endFill();
    }

    // Overhead horizontal pressure pipes (layered depth)
    const pipes = [
      { y: 24, h: 7, base: 0x2a3342, hi: 0x3b475c, sh: 0x161b24 },
      { y: 36, h: 5, base: 0x242c39, hi: 0x343f52, sh: 0x141820 },
      { y: 98, h: 6, base: 0x252d3a, hi: 0x354054, sh: 0x13171f },
    ];
    for (const p of pipes) {
      g.beginFill(p.base);
      g.drawRect(0, p.y, LOGICAL_WIDTH, p.h);
      g.endFill();
      g.beginFill(p.hi);
      g.drawRect(0, p.y + 1, LOGICAL_WIDTH, 1);
      g.endFill();
      g.beginFill(p.sh);
      g.drawRect(0, p.y + p.h - 1, LOGICAL_WIDTH, 1);
      g.endFill();

      // Pipe joints / flanges
      for (let x = 18; x < LOGICAL_WIDTH; x += 48) {
        g.beginFill(0x3a4559);
        g.drawRect(x, p.y - 1, 4, p.h + 2);
        g.endFill();
        g.beginFill(0x141820);
        g.drawRect(x + 4, p.y - 1, 1, p.h + 2);
        g.endFill();
      }
    }

    // Foreground left & right heavy steel girders with rivets
    const drawGirder = (x) => {
      g.beginFill(0x2e3646);
      g.drawRect(x, 0, 18, LOGICAL_HEIGHT);
      g.endFill();
      g.beginFill(0x3d475c);
      g.drawRect(x + 2, 0, 3, LOGICAL_HEIGHT);
      g.endFill();
      g.beginFill(0x1b202b);
      g.drawRect(x + 15, 0, 3, LOGICAL_HEIGHT);
      g.endFill();
      // Rivets
      for (let ry = 10; ry < LOGICAL_HEIGHT; ry += 16) {
        g.beginFill(0x4d5972);
        g.drawRect(x + 4, ry, 2, 2);
        g.drawRect(x + 11, ry, 2, 2);
        g.endFill();
        g.beginFill(0x13171f);
        g.drawRect(x + 5, ry + 1, 1, 1);
        g.drawRect(x + 12, ry + 1, 1, 1);
        g.endFill();
      }
    };
    drawGirder(0);
    drawGirder(LOGICAL_WIDTH - 18);

    // Ceiling catwalk / rail beam
    g.beginFill(0x2e3646);
    g.drawRect(0, 0, LOGICAL_WIDTH, 14);
    g.endFill();
    g.beginFill(0x3e485d);
    g.drawRect(0, 2, LOGICAL_WIDTH, 2);
    g.endFill();
    g.beginFill(0x141820);
    g.drawRect(0, 13, LOGICAL_WIDTH, 2);
    g.endFill();

    // Recessed observation window / dark monitor bay on left & right walls
    const drawWallPanel = (x, y) => {
      g.beginFill(0x2e3646);
      g.drawRect(x, y, 42, 28);
      g.endFill();
      g.beginFill(0x10141b);
      g.drawRect(x + 2, y + 2, 38, 24);
      g.endFill();
      // Faint green waveform bars inside monitor
      g.beginFill(0x1a4728);
      g.drawRect(x + 5, y + 18, 32, 1);
      g.drawRect(x + 5, y + 11, 32, 1);
      g.endFill();
    };
    drawWallPanel(32, 54);
    drawWallPanel(246, 54);

    // Lower sub-floor dark pit under conveyor
    g.beginFill(0x101319);
    g.drawRect(18, 134, LOGICAL_WIDTH - 36, 46);
    g.endFill();

    // Diagonal hazard stripe strip along lower floor wall
    for (let hx = 18; hx < LOGICAL_WIDTH - 18; hx += 12) {
      g.beginFill(0x2a2417);
      g.drawPolygon([hx, 174, hx + 6, 174, hx + 10, 180, hx + 4, 180]);
      g.endFill();
    }

    bg.addChild(g);

    // Animated background LEDs & faint waveform blips
    const ledGfx = new PIXI.Graphics();
    bg.addChild(ledGfx);

    let bgTime = 0;
    return (dt) => {
      bgTime += dt;
      ledGfx.clear();

      // Blinking monitor green telemetry bars on left & right wall bays
      for (let i = 0; i < 6; i++) {
        const hL = 2 + Math.floor((Math.sin(bgTime * 2.6 + i * 1.1) * 0.5 + 0.5) * 9);
        const hR = 2 + Math.floor((Math.cos(bgTime * 2.1 + i * 0.9) * 0.5 + 0.5) * 9);
        ledGfx.beginFill(0x38e54d, 0.45);
        ledGfx.drawRect(38 + i * 5, 74 - hL, 3, hL);
        ledGfx.drawRect(252 + i * 5, 74 - hR, 3, hR);
        ledGfx.endFill();
      }

      // Tiny amber & green status LEDs along ceiling rail
      const pulse = Math.sin(bgTime * 3.2) > 0;
      ledGfx.beginFill(pulse ? 0x38e54d : 0x1b5227);
      ledGfx.drawRect(24, 6, 3, 2);
      ledGfx.drawRect(LOGICAL_WIDTH - 27, 6, 3, 2);
      ledGfx.endFill();

      ledGfx.beginFill(pulse ? 0x705514 : 0xf4b41b);
      ledGfx.drawRect(30, 6, 3, 2);
      ledGfx.drawRect(LOGICAL_WIDTH - 33, 6, 3, 2);
      ledGfx.endFill();
    };
  }

  /**
   * Build the shared animated 16-bit conveyor belt inside the machine layer.
   * Returns { topY, update(dt, speed) }.
   */
  buildConveyorBelt(topY = 138) {
    const PIXI = window.PIXI;
    const container = new PIXI.Container();
    this.layers.machine.addChild(container);

    const staticGfx = new PIXI.Graphics();
    const beltX = 18;
    const beltW = LOGICAL_WIDTH - 36;

    // Steel support pedestals
    for (const sx of [52, 152, 252]) {
      staticGfx.beginFill(0x252c39);
      staticGfx.drawRect(sx, topY + 14, 16, LOGICAL_HEIGHT - (topY + 14));
      staticGfx.endFill();
      staticGfx.beginFill(0x343e50);
      staticGfx.drawRect(sx + 2, topY + 14, 3, LOGICAL_HEIGHT - (topY + 14));
      staticGfx.endFill();
    }

    // Conveyor steel chassis body
    staticGfx.beginFill(0x2e3646);
    staticGfx.drawRect(beltX, topY + 4, beltW, 13);
    staticGfx.endFill();
    staticGfx.beginFill(0x161a22);
    staticGfx.drawRect(beltX, topY + 16, beltW, 2);
    staticGfx.endFill();

    // Rubber belt top deck
    staticGfx.beginFill(0x1d222c);
    staticGfx.drawRect(beltX, topY, beltW, 5);
    staticGfx.endFill();
    staticGfx.beginFill(0x3a4356);
    staticGfx.drawRect(beltX, topY, beltW, 1);
    staticGfx.endFill();

    // Center specimen target zone markers (warning yellow brackets under mochi)
    staticGfx.beginFill(0xf4b41b);
    staticGfx.drawRect(136, topY + 5, 6, 2);
    staticGfx.drawRect(178, topY + 5, 6, 2);
    staticGfx.endFill();
    staticGfx.beginFill(0x38e54d, 0.8);
    staticGfx.drawRect(156, topY + 5, 8, 2);
    staticGfx.endFill();

    container.addChild(staticGfx);

    const animGfx = new PIXI.Graphics();
    container.addChild(animGfx);

    let scrollOffset = 0;

    const drawDynamic = () => {
      animGfx.clear();

      // Moving tread cleats along top belt
      const step = 12;
      const offset = ((scrollOffset % step) + step) % step;
      animGfx.beginFill(0x2d3443);
      for (let x = beltX + offset; x < beltX + beltW - 2; x += step) {
        animGfx.drawRect(Math.floor(x), topY + 1, 4, 3);
      }
      animGfx.endFill();

      // Rotating steel rollers inside chassis
      const spokePhase = Math.floor(scrollOffset * 0.4) % 4;
      for (let rx = beltX + 10; rx < beltX + beltW - 6; rx += 22) {
        animGfx.beginFill(0x181c24);
        animGfx.drawRect(rx - 4, topY + 7, 8, 8);
        animGfx.endFill();
        animGfx.beginFill(0x465269);
        animGfx.drawRect(rx - 3, topY + 8, 6, 6);
        animGfx.endFill();
        // Rotating yellow bolt dot
        animGfx.beginFill(0xf4b41b);
        const dx = spokePhase === 0 ? -1 : spokePhase === 1 ? 1 : spokePhase === 2 ? 1 : -1;
        const dy = spokePhase === 0 ? -1 : spokePhase === 1 ? -1 : spokePhase === 2 ? 1 : 1;
        animGfx.drawRect(rx + dx - 1, topY + 11 + dy - 1, 2, 2);
        animGfx.endFill();
      }
    };

    drawDynamic();

    return {
      topY,
      container,
      update(dt, speed = 22) {
        scrollOffset += speed * dt;
        drawDynamic();
      },
    };
  }

  _update(dt) {
    this._elapsed += dt;
    this.crtFilter.uniforms.uTime = this._elapsed;

    // Update impact flash decay
    if (this._flashAlpha > 0) {
      this._flashAlpha = Math.max(0, this._flashAlpha - dt * 4.5);
    }
    this.crtFilter.uniforms.uFlash = this._flashAlpha;

    // Update pixel-snapped screen shake
    if (this._shakeElapsed < this._shakeDuration) {
      this._shakeElapsed += dt;
      const progress = Math.min(1, this._shakeElapsed / this._shakeDuration);
      const mag = this._shakeIntensity * (1 - progress);
      this.world.x = Math.round((Math.random() * 2 - 1) * mag);
      this.world.y = Math.round((Math.random() * 2 - 1) * mag);
    } else {
      this.world.x = 0;
      this.world.y = 0;
      this._shakeIntensity = 0;
    }

    // Run active scene callbacks
    for (const fn of this._updaters) {
      fn(dt);
    }

    // Update & render additive FX particles
    this._updateParticles(dt);
  }

  _updateParticles(dt) {
    const g = this._fxGraphics;
    g.clear();

    for (let i = this._particles.length - 1; i >= 0; i--) {
      const p = this._particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this._particles.splice(i, 1);
        continue;
      }

      const ratio = p.life / p.maxLife;
      if (p.type === 'spark') {
        p.vy += p.gravity * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        // Draw short additive spark streak
        const px = Math.round(p.x);
        const py = Math.round(p.y);
        g.beginFill(p.color, Math.min(1, ratio * 1.3));
        g.drawRect(px, py, p.size, p.size);
        // Subtle trail pixel
        g.beginFill(p.color, ratio * 0.55);
        g.drawRect(Math.round(p.x - p.vx * 0.015), Math.round(p.y - p.vy * 0.015), 1, 1);
        g.endFill();
      } else if (p.type === 'ring') {
        const t = 1 - ratio;
        const rx = p.rx + (p.endRx - p.rx) * t;
        const ry = p.ry + (p.endRy - p.ry) * t;
        g.lineStyle(1, p.color, ratio * 0.9);
        g.drawEllipse(Math.round(p.x), Math.round(p.y), Math.round(rx), Math.round(ry));
        g.lineStyle(0);
      } else if (p.type === 'puff') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        g.beginFill(p.color, ratio * 0.4);
        g.drawRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
        g.endFill();
      }
    }
  }
}
