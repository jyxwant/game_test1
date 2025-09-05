(() => {
  // 视口尺寸
  const VIEW_W = 960, VIEW_H = 540;
  // 世界尺寸（比视口大，便于摆荡与通关）
  const WORLD_W = 2400, WORLD_H = 1200;

  const config = {
    type: Phaser.AUTO,
    parent: 'game',
    backgroundColor: '#202531',
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH, width: VIEW_W, height: VIEW_H },
    physics: { default: 'matter', matter: { gravity: { y: 1.2 }, debug: false } },
    scene: { preload, create, update }
  };

  // 全局引用
  let scene, Matter, world, camera;
  let playerBody, playerGo; // 刚体与用于相机跟随的可视对象
  let hooks = [];           // {x,y,gfx}
  let hookBodies = [];      // Matter bodies（静态）
  let ropeConstraint = null; // Matter constraint（可调长度）
  let ropeGfx, aimGfx, worldGfx; // 绳子与提示/装饰绘制
  let cursors, keys; // 键盘输入
  let infoText, stateText; // UI 文本
  let finishBody = null, lavaBody = null;

  const params = {
    maxRange: 420,            // 最大可挂距离
    baseAngleLimitDeg: 75,    // 基础角度窗口
    assistAngleLimitDeg: 100, // 低速时的角度窗口（容错）
    assistSpeed: 2.0,         // 低速阈值（像素/帧近似）
    stiffness: 0.9,           // 绳子“硬度”
    ropeMin: 60,              // 最短绳长
    ropeMax: 520,             // 最长绳长
    ropeAdjustPerSec: 220,    // 收/放绳速度（像素/秒）
    airControlForce: 0.00055  // 左右加力
  };

  const startPos = { x: 120, y: 260 };
  let finished = false;

  function preload() {}

  function create() {
    scene = this;
    Matter = Phaser.Physics.Matter.Matter;
    world = this.matter.world;
    camera = this.cameras.main;

    // 世界边界 & 相机边界
    world.setBounds(0, 0, WORLD_W, WORLD_H, 32, true, true, true, true);
    camera.setBounds(0, 0, WORLD_W, WORLD_H);

    // UI
    infoText = this.add.text(12, 10, '操作：鼠标按住=挂钩 松开=断绳  A/D或左右=摆动  W/S=收放绳  R=重开', { color: '#cbd5e1' })
      .setScrollFactor(0).setDepth(1000);
    stateText = this.add.text(VIEW_W/2, 40, '', { color: '#90ee90' }).setScrollFactor(0).setOrigin(0.5,0).setDepth(1000);

    // 背景/装饰绘制层
    worldGfx = this.add.graphics();
    worldGfx.lineStyle(2, 0x324053, 1);

    // 玩家刚体 + 可视
    playerBody = this.matter.add.circle(startPos.x, startPos.y, 14, {
      restitution: 0,
      frictionAir: 0.02,
      friction: 0.001,
      density: 0.002,
      label: 'player'
    });
    playerGo = this.add.circle(startPos.x, startPos.y, 14, 0xffffff).setDepth(5);
    camera.startFollow(playerGo, true, 0.15, 0.15);

    // 平台/地形
    addPlatform(0, WORLD_H-20, WORLD_W, 40);      // 地面
    addPlatform(200, 480, 300, 20);
    addPlatform(640, 360, 280, 20);
    addPlatform(1020, 520, 260, 20);
    addPlatform(1380, 420, 300, 20);
    addPlatform(1760, 300, 320, 20);

    // 危险区域（红色熔岩，传感器）
    lavaBody = this.matter.add.rectangle(1200, WORLD_H-40, 800, 20, { isStatic: true, isSensor: true, label: 'lava' });
    worldGfx.fillStyle(0xd24c4c, 1); worldGfx.fillRect(800, WORLD_H-50, 800, 20);

    // 钩点（分布在平台上方）
    const hookCoords = [
      [260, 380],[340, 320],[480, 240],
      [700, 260],[820, 220],[960, 180],
      [1120, 240],[1280, 180],[1460, 200],
      [1660, 180],[1860, 160],[2060, 220]
    ];
    hooks = []; hookBodies = [];
    hookCoords.forEach(([x, y]) => {
      const dot = this.add.circle(x, y, 5, 0xffcc00);
      hooks.push({ x, y, gfx: dot });
      hookBodies.push(this.matter.add.circle(x, y, 2, { isStatic: true, label: 'hook' }));
    });

    // 终点（绿色传感器）
    finishBody = this.matter.add.rectangle(WORLD_W - 120, 220, 80, 80, { isStatic: true, isSensor: true, label: 'finish' });
    worldGfx.lineStyle(3, 0x4caf50, 1);
    worldGfx.strokeRect(WORLD_W - 160, 180, 80, 80);

    // 绳子与指示图层
    ropeGfx = this.add.graphics();
    ropeGfx.lineStyle(3, 0xffffff, 1);
    aimGfx = this.add.graphics();

    // 碰撞与传感器处理
    world.on('collisionstart', (evt) => {
      for (const pair of evt.pairs) {
        const A = pair.bodyA, B = pair.bodyB;
        if (isPair(A,B,'player','finish')) onFinished();
        if (isPair(A,B,'player','lava')) onDeath();
      }
    });

    // 输入
    this.input.on('pointerdown', onPointerDown, this);
    this.input.on('pointerup', onPointerUp, this);
    cursors = this.input.keyboard.createCursorKeys();
    keys = this.input.keyboard.addKeys('A,D,W,S,R');
  }

  function update(t, dt) {
    const dtSec = dt ? dt / 1000 : 0.016;

    // 跟随：把 GameObject 对齐到物理刚体
    playerGo.x = playerBody.position.x;
    playerGo.y = playerBody.position.y;

    // 绳子绘制
    ropeGfx.clear();
    if (ropeConstraint) {
      ropeGfx.lineBetween(
        playerBody.position.x, playerBody.position.y,
        ropeConstraint.bodyB.position.x, ropeConstraint.bodyB.position.y
      );
    }

    // 目标指示与候选高亮
    drawAimAssist();

    // 左右摆动微力
    if (cursors?.left?.isDown || keys.A.isDown) Matter.Body.applyForce(playerBody, playerBody.position, { x: -params.airControlForce, y: 0 });
    if (cursors?.right?.isDown || keys.D.isDown) Matter.Body.applyForce(playerBody, playerBody.position, { x: params.airControlForce, y: 0 });

    // 收/放绳
    if (ropeConstraint) {
      const s = params.ropeAdjustPerSec * dtSec;
      if (cursors?.up?.isDown || keys.W.isDown) ropeConstraint.length = Math.max(params.ropeMin, ropeConstraint.length - s);
      if (cursors?.down?.isDown || keys.S.isDown) ropeConstraint.length = Math.min(params.ropeMax, ropeConstraint.length + s);
    }

    // 掉出世界则重生
    if (playerBody.position.y > WORLD_H + 200) onDeath();
  }

  // =============== 交互与逻辑 ===============
  function dynamicAngleLimit() {
    const v = playerBody.velocity; // 物理每步的速度
    const speed = Math.hypot(v.x, v.y);
    return speed < params.assistSpeed ? params.assistAngleLimitDeg : params.baseAngleLimitDeg;
  }

  function pickHook(aim) {
    let bestIdx = -1, bestDist = Number.POSITIVE_INFINITY;
    const limit = dynamicAngleLimit();
    for (let i = 0; i < hookBodies.length; i++) {
      const b = hookBodies[i];
      const vx = b.position.x - playerBody.position.x;
      const vy = b.position.y - playerBody.position.y;
      const dist = Math.hypot(vx, vy);
      if (dist > params.maxRange) continue;
      const dot = (vx*aim.x + vy*aim.y) / (Math.hypot(vx,vy) || 1);
      const angle = Phaser.Math.RadToDeg(Math.acos(Phaser.Math.Clamp(dot, -1, 1)));
      if (angle > limit) continue;
      if (dist < bestDist) { bestDist = dist; bestIdx = i; }
    }
    return bestIdx;
  }

  function onPointerDown(pointer) {
    if (finished) return;
    const aim = new Phaser.Math.Vector2(pointer.worldX - playerBody.position.x, pointer.worldY - playerBody.position.y);
    if (aim.length() === 0) return;
    aim.normalize();
    const idx = pickHook(aim);
    if (idx >= 0) attach(idx);
  }

  function onPointerUp() { if (!finished) detach(); }

  function attach(idx) {
    detach();
    const bodyB = hookBodies[idx];
    const dx = bodyB.position.x - playerBody.position.x;
    const dy = bodyB.position.y - playerBody.position.y;
    const len = Phaser.Math.Clamp(Math.hypot(dx, dy), params.ropeMin, params.ropeMax);
    ropeConstraint = scene.matter.add.constraint(playerBody, bodyB, len, params.stiffness);
  }

  function detach() {
    if (ropeConstraint) {
      scene.matter.world.removeConstraint(ropeConstraint);
      ropeConstraint = null;
    }
  }

  function onFinished() {
    finished = true;
    detach();
    stateText.setText('通关！按 R 重开');
    // 监听 R 复位
    keys.R?.once('down', () => restart());
  }

  function onDeath() { restart(); }

  function restart() {
    finished = false;
    detach();
    Matter.Body.setPosition(playerBody, startPos);
    Matter.Body.setVelocity(playerBody, { x: 0, y: 0 });
    stateText.setText('');
  }

  // =============== 绘制与工具 ===============
  function drawAimAssist() {
    aimGfx.clear();
    const p = scene.input.activePointer;
    if (!p) return;
    const aim = new Phaser.Math.Vector2(p.worldX - playerBody.position.x, p.worldY - playerBody.position.y);
    if (aim.length() === 0) return;
    aim.normalize();
    // 候选
    const idx = pickHook(aim);
    if (idx >= 0) {
      const hb = hookBodies[idx];
      aimGfx.lineStyle(2, 0x9ad0ff, 0.8);
      aimGfx.strokeCircle(hb.position.x, hb.position.y, 10);
      // 画一条辅助线
      aimGfx.lineBetween(playerBody.position.x, playerBody.position.y, p.worldX, p.worldY);
    }
  }

  function addPlatform(x, y, w, h) {
    // 物理
    scene.matter.add.rectangle(x + w/2, y + h/2, w, h, { isStatic: true, label: 'platform' });
    // 可视
    worldGfx.fillStyle(0x2a3444, 1);
    worldGfx.fillRect(x, y, w, h);
    worldGfx.lineStyle(2, 0x39475f, 1);
    worldGfx.strokeRect(x, y, w, h);
  }

  function isPair(A, B, la, lb) {
    const a = (A.label||'').toLowerCase();
    const b = (B.label||'').toLowerCase();
    return (a===la && b===lb) || (a===lb && b===la);
  }

  window.addEventListener('load', () => new Phaser.Game(config));
})();
