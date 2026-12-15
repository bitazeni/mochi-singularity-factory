/**
 * MochiActor — Reusable "plain squishy round mochi" character engine.
 *
 * Visual design:
 * - Zero toppings, zero brand marks, completely plain freshly-pounded round mochi.
 * - Soft gravity-sagged lower silhouette with stubby little side arms.
 * - Palette: body #FFFDF7, lower shadow #E2DCD0, outline/face #3A322C, top-left highlight #FFFFFF.
 * - Permanently deadpan stoic face (・ ー ・) regardless of extreme squash/stretch/flattening.
 * - Volume-preserving spring-damper deformation physics (stiffness & damping).
 */

const PALETTE = {
  body: '#FFFDF7',
  shadow: '#E2DCD0',
  outline: '#3A322C',
  highlight: '#FFFFFF',
};

let cachedTextures = null;

function buildPixelCanvas(w, h, drawFn) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  drawFn(ctx);
  const PIXI = window.PIXI;
  const tex = PIXI.Texture.from(canvas, {
    scaleMode: PIXI.SCALE_MODES.NEAREST,
  });
  return tex;
}

function getMochiTextures() {
  if (cachedTextures) return cachedTextures;

  // 1. Mochi Body (32x24) — plump gravity-sagged silhouette, bottom-resting at row 22
  // Legend: '.' transparent, '#' outline (#3A322C), 'W' body (#FFFDF7), 'S' lower shadow (#E2DCD0), 'H' highlight (#FFFFFF)
  const bodyRows = [
    '................................',
    '...........##########...........',
    '.........##WWWWWWWWWW##.........',
    '.......##WWHHHWWWWWWWWW##.......',
    '......#WWHHWWWWWWWWWWWWWW#......',
    '.....#WWHWWWWWWWWWWWWWWWWW#.....',
    '....#WWWHWWWWWWWWWWWWWWWWWW#....',
    '....#WWWWWWWWWWWWWWWWWWWWWW#....',
    '...#WWWWWWWWWWWWWWWWWWWWWWWW#...',
    '...#WWWWWWWWWWWWWWWWWWWWWWWW#...',
    '..#WWWWWWWWWWWWWWWWWWWWWWWWWW#..',
    '..#WWWWWWWWWWWWWWWWWWWWWWWWWW#..',
    '..#WWWWWWWWWWWWWWWWWWWWWWWWWW#..',
    '.#WWWWWWWWWWWWWWWWWWWWWWWWWWWW#.',
    '.#WWWWWWWWWWWWWWWWWWWWWWWWWWWW#.',
    '.#SSWWWWWWWWWWWWWWWWWWWWWWWWSS#.',
    '.#SSSWWWWWWWWWWWWWWWWWWWWWWSSS#.',
    '.#SSSSSWWWWWWWWWWWWWWWWWWSSSSS#.',
    '.#SSSSSSSSWWWWWWWWWWWWWSSSSSSS#.',
    '.#SSSSSSSSSSSSSSSSSSSSSSSSSSSS#.',
    '..#SSSSSSSSSSSSSSSSSSSSSSSSSS#..',
    '...##SSSSSSSSSSSSSSSSSSSSSS##...',
    '.....######################.....',
    '................................',
  ];

  const colorMap = {
    '#': PALETTE.outline,
    W: PALETTE.body,
    S: PALETTE.shadow,
    H: PALETTE.highlight,
  };

  const bodyTex = buildPixelCanvas(32, 23, (ctx) => {
    for (let y = 0; y < 23; y++) {
      const row = bodyRows[y];
      for (let x = 0; x < 32; x++) {
        const ch = row[x];
        if (ch !== '.' && colorMap[ch]) {
          ctx.fillStyle = colorMap[ch];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  });

  // 2. Stubby left arm (6x5)
  const leftArmRows = [
    '..###.',
    '.#WW##',
    '#WWWW#',
    '.#SS##',
    '..###.',
  ];
  const leftArmTex = buildPixelCanvas(6, 5, (ctx) => {
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 6; x++) {
        const ch = leftArmRows[y][x];
        if (ch !== '.' && colorMap[ch]) {
          ctx.fillStyle = colorMap[ch];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  });

  // 3. Stubby right arm (6x5)
  const rightArmRows = [
    '.###..',
    '##WW#.',
    '#WWWW#',
    '##SS#.',
    '.###..',
  ];
  const rightArmTex = buildPixelCanvas(6, 5, (ctx) => {
    for (let y = 0; y < 5; y++) {
      for (let x = 0; x < 6; x++) {
        const ch = rightArmRows[y][x];
        if (ch !== '.' && colorMap[ch]) {
          ctx.fillStyle = colorMap[ch];
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  });

  // 4. Stoic deadpan face (16x6): spaced dark eyes (・  ・) + short straight mouth (ー)
  const faceRows = [
    '.##..........##.',
    '.##..........##.',
    '................',
    '......####......',
    '................',
    '................',
  ];
  const faceTex = buildPixelCanvas(16, 6, (ctx) => {
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 16; x++) {
        if (faceRows[y][x] === '#') {
          ctx.fillStyle = PALETTE.outline;
          ctx.fillRect(x, y, 1, 1);
        }
      }
    }
  });

  cachedTextures = { bodyTex, leftArmTex, rightArmTex, faceTex };
  return cachedTextures;
}

export class MochiActor {
  constructor(x = 160, y = 138) {
    const PIXI = window.PIXI;
    const textures = getMochiTextures();

    this.container = new PIXI.Container();
    this.container.x = Math.round(x);
    this.container.y = Math.round(y);

    // Subtle ground contact shadow beneath mochi
    this.shadowGfx = new PIXI.Graphics();
    this.container.addChild(this.shadowGfx);

    // Arms sit slightly behind the outer body contour for a cute tucked-in look
    this.leftArm = new PIXI.Sprite(textures.leftArmTex);
    this.leftArm.anchor.set(1.0, 0.5);
    this.container.addChild(this.leftArm);

    this.rightArm = new PIXI.Sprite(textures.rightArmTex);
    this.rightArm.anchor.set(0.0, 0.5);
    this.container.addChild(this.rightArm);

    // Main mochi body anchored at bottom-center so it stays planted on the conveyor
    this.body = new PIXI.Sprite(textures.bodyTex);
    this.body.anchor.set(0.5, 1.0);
    this.container.addChild(this.body);

    // Deadpan face sprite (separate from body so it remains crisp & stoic even when flattened!)
    this.face = new PIXI.Sprite(textures.faceTex);
    this.face.anchor.set(0.5, 0.5);
    this.container.addChild(this.face);

    // Logical dimensions of unscaled mochi body
    this.baseWidth = 32;
    this.baseHeight = 23;

    // Spring-damper deformation physics
    this.scaleX = 1.0;
    this.scaleY = 1.0;
    this.velX = 0.0;
    this.velY = 0.0;
    this.targetScaleX = 1.0;
    this.targetScaleY = 1.0;

    // Spring tuning (chewy elastic mochi feel)
    this.stiffness = 220;
    this.damping = 14;

    // State control
    this.mode = 'idle'; // 'idle' | 'squash' | 'stretch' | 'noshimochi'
    this._holdTimer = 0;
    this._breathTime = 0;

    this._syncVisuals();
  }

  get x() {
    return this.container.x;
  }

  set x(val) {
    this.container.x = Math.round(val);
  }

  get y() {
    return this.container.y;
  }

  set y(val) {
    this.container.y = Math.round(val);
  }

  /**
   * Reset back to calm resting mochi state.
   */
  reset() {
    this.mode = 'idle';
    this._holdTimer = 0;
    this.scaleX = 1.0;
    this.scaleY = 1.0;
    this.velX = 0;
    this.velY = 0;
    this.targetScaleX = 1.0;
    this.targetScaleY = 1.0;
    this.stiffness = 220;
    this.damping = 14;
    this._syncVisuals();
  }

  /**
   * Portal robotic arm poke — sharp downward squish with lively chewy rebound.
   */
  triggerPoke() {
    if (this.mode === 'noshimochi') return;
    this.mode = 'idle';
    this._holdTimer = 0;
    // Instant volume-conserving squash impulse
    this.scaleY = 0.54;
    this.scaleX = 1.48;
    this.velY = -1.6;
    this.velX = 2.4;
    this.stiffness = 240;
    this.damping = 11.5;
  }

  /**
   * Horizontal squash dodge ("横ぺちゃんこ") — instantly flattens wide & rebounds smoothly.
   */
  triggerSquashDodge(holdDuration = 0.24) {
    this.mode = 'squash';
    this._holdTimer = holdDuration;
    this.targetScaleX = 1.72;
    this.targetScaleY = 0.44;
    this.scaleX = 1.84;
    this.scaleY = 0.38;
    this.velX = 2.0;
    this.velY = -1.8;
    this.stiffness = 270;
    this.damping = 13;
  }

  /**
   * Vertical stretch dodge ("縦びよーん") — shoots tall & slender with elastic recoil.
   */
  triggerStretchDodge(holdDuration = 0.24) {
    this.mode = 'stretch';
    this._holdTimer = holdDuration;
    this.targetScaleX = 0.56;
    this.targetScaleY = 1.76;
    this.scaleX = 0.50;
    this.scaleY = 1.88;
    this.velX = -1.6;
    this.velY = 2.6;
    this.stiffness = 270;
    this.damping = 13;
  }

  /**
   * Premature small twitch when player inputs too early.
   */
  triggerEarlyTwitch() {
    if (this.mode === 'noshimochi') return;
    this.scaleX = 1.24;
    this.scaleY = 0.78;
    this.velX = 1.1;
    this.velY = -0.9;
  }

  /**
   * Failure flattened wafer-thin noshimochi ("失敗時のペラペラなのし餅状態").
   * Stays flat on the conveyor with its deadpan stoic face completely unchanged.
   */
  triggerNoshimochi() {
    this.mode = 'noshimochi';
    this._holdTimer = 0;
    this.targetScaleX = 2.28;
    this.targetScaleY = 0.17;
    this.scaleX = 2.42;
    this.scaleY = 0.13;
    this.velX = 1.5;
    this.velY = -1.2;
    this.stiffness = 180;
    this.damping = 16;
  }

  /**
   * Continuous externally-driven deformation (e.g. centrifuge tension stretch).
   * Preserves spring-damper wobble and deadpan face alignment.
   */
  setCustomStretch(targetX, targetY, stiffness = 210, damping = 13.5) {
    this.mode = 'custom';
    this._holdTimer = 0;
    this.targetScaleX = targetX;
    this.targetScaleY = targetY;
    this.stiffness = stiffness;
    this.damping = damping;
  }

  /**
   * Over-compressed dense mochi marble state (for centrifuge over-clench failure).
   */
  triggerCompressedBall() {
    this.mode = 'custom';
    this._holdTimer = 0;
    this.targetScaleX = 0.54;
    this.targetScaleY = 0.64;
    this.scaleX = 0.44;
    this.scaleY = 0.52;
    this.velX = -1.8;
    this.velY = -1.5;
    this.stiffness = 240;
    this.damping = 11;
  }

  /**
   * Toggle ground contact shadow (hide when suspended inside centrifuge drum).
   */
  setShadowVisible(visible) {
    this.shadowGfx.visible = Boolean(visible);
  }

  /**
   * Hit-test in logical 320x180 coordinates (for portal mochi poking).
   */
  containsPoint(lx, ly) {
    const halfW = (this.baseWidth * this.scaleX) * 0.62 + 6;
    const h = this.baseHeight * this.scaleY + 8;
    return (
      lx >= this.container.x - halfW &&
      lx <= this.container.x + halfW &&
      ly >= this.container.y - h &&
      ly <= this.container.y + 4
    );
  }

  /**
   * Step spring-damper physics & idle breathing using clamped dt (seconds).
   */
  update(dt) {
    this._breathTime += dt;

    if (this.mode === 'squash' || this.mode === 'stretch') {
      this._holdTimer -= dt;
      if (this._holdTimer <= 0) {
        this.mode = 'idle';
        this.stiffness = 220;
        this.damping = 12.5;
      }
    }

    if (this.mode === 'idle') {
      // Subtle volume-conserving resting breath
      const breath = Math.sin(this._breathTime * 2.7) * 0.028;
      this.targetScaleY = 1.0 + breath;
      this.targetScaleX = 1.0 / this.targetScaleY;
    }

    // Spring-damper integration (semi-implicit Euler with sub-stepping for rock-solid stability)
    const steps = 2;
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const forceX = (this.targetScaleX - this.scaleX) * this.stiffness - this.velX * this.damping;
      const forceY = (this.targetScaleY - this.scaleY) * this.stiffness - this.velY * this.damping;
      this.velX += forceX * h;
      this.velY += forceY * h;
      this.scaleX += this.velX * h;
      this.scaleY += this.velY * h;
    }

    // Safe visual bounds so extreme impulses never invert sprites
    this.scaleX = Math.max(0.36, Math.min(2.65, this.scaleX));
    this.scaleY = Math.max(0.12, Math.min(2.25, this.scaleY));

    this._syncVisuals();
  }

  _syncVisuals() {
    this.body.scale.set(this.scaleX, this.scaleY);

    const currentW = this.baseWidth * this.scaleX;
    const currentH = this.baseHeight * this.scaleY;

    // Ground contact shadow adapts to current horizontal footprint
    this.shadowGfx.clear();
    if (this.shadowGfx.visible) {
      this.shadowGfx.beginFill(0x0b0e13, 0.55);
      this.shadowGfx.drawEllipse(0, 0, Math.round(currentW * 0.46), 2);
      this.shadowGfx.endFill();
    }

    // Stubby little side arms track the lower-mid silhouette edges with subtle idle sway
    const armSway = this.mode === 'noshimochi' ? 0 : Math.sin(this._breathTime * 2.7 + 0.5) * 0.7;
    const armOffsetX = Math.round(currentW * 0.45);
    const armOffsetY = -Math.max(2, Math.round(currentH * 0.40));

    this.leftArm.x = -armOffsetX + 1;
    this.leftArm.y = armOffsetY + Math.round(armSway);
    this.rightArm.x = armOffsetX - 1;
    this.rightArm.y = armOffsetY - Math.round(armSway);

    // Keep arm scale modest so the tiny stubby hands stay cute even when body stretches/flattens
    const armScaleY = this.mode === 'noshimochi' ? 0.6 : Math.max(0.75, Math.min(1.15, this.scaleY * 0.9 + 0.1));
    this.leftArm.scale.set(1, armScaleY);
    this.rightArm.scale.set(1, armScaleY);

    // Stoic deadpan face tracks body upper-middle and stays cleanly readable even as a paper-thin noshimochi
    this.face.x = 0;
    if (this.mode === 'noshimochi') {
      this.face.y = -Math.max(2, Math.round(currentH * 0.55));
      this.face.scale.set(1.0, 0.55);
    } else {
      this.face.y = -Math.max(4, Math.round(currentH * 0.54));
      const faceScaleX = Math.max(0.75, Math.min(1.25, 0.6 + this.scaleX * 0.4));
      const faceScaleY = Math.max(0.65, Math.min(1.2, 0.65 + this.scaleY * 0.35));
      this.face.scale.set(faceScaleX, faceScaleY);
    }
  }
}
