// Vue 3D : renderer, lumières, caméra, synchronisation avec l'état du moteur, sélection par clic.

import * as THREE from 'three';
import { BoardView, hexWorld, groundY } from './board.js';
import { makeUnitModel, makeBarge, modelSig, makeBadge, badgeModel, faceBadge, setFigureCount } from './units.js';
import { OrbitControls } from './controls.js';
import { Fx } from './fx.js';
import { Dice3D } from './dice.js';
import { installPlanes } from './planes.js';
import { waterTime } from './water.js';
import { maxXOf } from '../engine/hex.js';
import { Weather, weatherPref, resolveWeather } from './weather.js';

export class View {
  constructor(canvas, game, quality = 'high') {
    this.canvas = canvas;
    this.game = game;
    this.quality = quality;
    const hi = quality === 'high';

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: hi, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, hi ? 2 : 1.25));
    this.renderer.shadowMap.enabled = hi;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#bcd3e8');
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.1, maxXOf(game.dims) > 60 ? 320 : 200);

    // légèrement décalé vers le camp du bas : la barre de cartes masque le bas de l'écran
    const depth = (game.rows - 1) * 1.5; // 12 sur le plateau habituel
    const width = maxXOf(game.dims) * (Math.sqrt(3) / 2); // 20,8 ; 43,3 sur le plateau Overlord
    const center = new THREE.Vector3(width / 2, 0, depth / 2 + 0.9);
    this.controls = new OrbitControls(this.camera, canvas, center, depth, width);

    this.scene.add(new THREE.HemisphereLight('#ffffff', '#5b6b4a', hi ? 0.9 : 1.1));
    const sun = new THREE.DirectionalLight('#fff4dd', hi ? 1.6 : 0.9);
    sun.position.set(center.x + 9, 22, center.z + 12);
    sun.target.position.copy(center);
    if (hi) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(2048, 2048);
      const s = sun.shadow.camera;
      const r = Math.max(16, depth * 0.62, width * 0.62);
      s.left = -r; s.right = r; s.top = r; s.bottom = -r; s.near = 1; s.far = Math.max(70, r * 1.6);
      sun.shadow.bias = -0.0008;
    }
    this.scene.add(sun, sun.target);

    this.board = new BoardView(game, quality);
    this.scene.add(this.board.group);
    this.weather = new Weather(this.scene, quality, this.renderer.getPixelRatio(), depth, width);
    this.setWeather(weatherPref());

    this.unitGroups = new Map();
    this.unitLayer = new THREE.Group();
    this.scene.add(this.unitLayer);
    this.bargeGroups = new Map();
    this.bargeLayer = new THREE.Group();
    this.scene.add(this.bargeLayer);
    this._initPlanes();
    this.fx = new Fx(this.scene, quality);
    this.dice = new Dice3D(quality);
    this._impactAt = 0;          // instant (horloge des effets) où le dernier coup arrive
    this._dying = [];            // unités éliminées : restent visibles jusqu'à l'impact
    this.raycaster = new THREE.Raycaster();
    this.sync();

    this._resize = () => this.resize();
    window.addEventListener('resize', this._resize);
    this.resize();
    this._last = performance.now();
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this._w = w; this._h = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.controls.fitAspect(w / h);
  }

  /** Aligne les modèles 3D sur l'état du moteur. */
  sync({ instant = false } = {}) {
    const alive = new Set();
    for (const u of this.game.drawnUnits()) {
      alive.add(u.id);
      let g = this.unitGroups.get(u.id);
      const old = g && g.userData.sig !== modelSig(u) ? g : null; // plus de figurine de soutien ni d'écusson
      if (!g || old) {
        g = makeUnitModel(u, this.quality, this.game.homeEdge);
        g.userData.first = true;
        this.unitGroups.set(u.id, g);
        this.unitLayer.add(g);
        if (old) { g.position.copy(old.position); g.userData.first = false; this.unitLayer.remove(old); }
      }
      const p = hexWorld(u.x, u.y);
      const aboard = this.game.isAboard(u); // à bord d'une barge : figurines plus petites, posées dans la caisse
      const target = new THREE.Vector3(p.x, this.game.isNaval(u) ? -0.12 : groundY(this.game.cell(u.x, u.y).terrain), p.z);
      if (g.userData.aboard !== aboard) { g.userData.aboard = aboard; g.userData.full ??= g.userData.figs.scale.x; g.userData.figs.scale.setScalar(g.userData.full * (aboard ? 0.72 : 1)); }
      g.userData.target = target;
      if (g.userData.first || instant) { g.position.copy(target); g.userData.first = false; }
      setFigureCount(g, u.figs);
    }
    for (const [id, g] of this.unitGroups) {
      if (alive.has(id)) continue;
      this.unitGroups.delete(id);
      if (instant) { this.unitLayer.remove(g); continue; }
      g.userData.sink = 0; // disparaît après l'explosion (voir _animate)
      this._dying.push(g);
    }
    this._syncBarges(instant);
    this._syncPlanes(instant);
    this.board.refreshObstacles();
    this.board.setObjectives(this.game.objectives);
    this.board.setControl(this.game);
  }

  /** Barges de débarquement : un modèle par barge à flot. */
  _syncBarges(instant) {
    const afloat = new Set();
    for (const b of this.game.barges) {
      if (b.x === null) continue;
      afloat.add(b.id);
      let g = this.bargeGroups.get(b.id);
      const fresh = !g;
      if (fresh) {
        g = makeBarge(this.quality);
        const side = this.game.scenario.rules.barges.side, edge = this.game.homeEdge?.[side] ?? 'bottom';
        g.rotation.y = edge === 'bottom' ? Math.PI / 2 : -Math.PI / 2; // la rampe vers la côte
        this.bargeGroups.set(b.id, g); this.bargeLayer.add(g);
      }
      g.userData.target = hexWorld(b.x, b.y);
      if (fresh || instant) g.position.copy(g.userData.target);
    }
    for (const [id, g] of this.bargeGroups) if (!afloat.has(id)) { this.bargeGroups.delete(id); this.bargeLayer.remove(g); }
  }

  /** Image (data URL) de l'écusson d'une unité : le même modèle que sur le plateau, photographié une seule fois. */
  badgeIcon(unit) {
    const name = badgeModel(unit);
    this._icons ??= {};
    if (this._icons[name]) return this._icons[name];
    const S = 128;
    const badge = makeBadge(unit, this.quality);
    if (!badge) return '';
    if (!badge.userData.glb) badge.rotation.x = Math.PI / 2; // disques à plat : vus de dessus
    const scene = new THREE.Scene();
    const light = new THREE.DirectionalLight('#ffffff', 1.6);
    light.position.set(1, 2, 5);
    scene.add(new THREE.HemisphereLight('#ffffff', '#c8c8c8', 2), light, badge);
    const box = new THREE.Box3().setFromObject(badge);
    const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.x, size.y) * 0.54;
    const cam = new THREE.OrthographicCamera(-r, r, r, -r, 0.01, 20);
    cam.position.set(c.x, c.y, c.z + 5);
    const rt = new THREE.WebGLRenderTarget(S, S);
    const R = this.renderer, px = new Uint8Array(S * S * 4);
    const alpha = R.getClearAlpha();
    R.setClearAlpha(0);
    R.setRenderTarget(rt);
    R.clear();
    R.render(scene, cam);
    R.readRenderTargetPixels(rt, 0, 0, S, S, px);
    R.setRenderTarget(null);
    R.setClearAlpha(alpha);
    rt.dispose();
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const ctx = cv.getContext('2d'), img = ctx.createImageData(S, S);
    const srgb = (b) => { const l = b / 255; return 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * l ** (1 / 2.4) - 0.055); };
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { // l'image lue est à l'envers et en couleurs linéaires
      const i = ((S - 1 - y) * S + x) * 4, o = (y * S + x) * 4;
      for (let k = 0; k < 3; k++) img.data[o + k] = srgb(px[i + k]);
      img.data[o + 3] = px[i + 3];
    }
    ctx.putImageData(img, 0, 0);
    return (this._icons[name] = cv.toDataURL());
  }

  setHighlights(list) { this.board.setHighlights(list); }

  /** Position écran (pixels client) du centre d'un hexagone : utile pour les tests automatisés. */
  screenPos(x, y) {
    const p = hexWorld(x, y);
    p.y = 0.3;
    p.project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  /** Renvoie { unitId } ou { x, y } pour un point de l'écran (coordonnées client). */
  pick(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hits = this.raycaster.intersectObjects([this.unitLayer, this.planeLayer, this.board.group], true);
    let hexHit = null;
    for (const h of hits) {
      let o = h.object;
      while (o) {
        if (o.userData?.unitId) return { unitId: o.userData.unitId };
        if (o.parent === this.planeLayer) { if (o.visible) return { ...o.userData.hex, plane: true }; break; }
        if (!hexHit && o.userData?.hex) hexHit = o.userData.hex;
        o = o.parent;
      }
    }
    return hexHit ? { x: hexHit.x, y: hexHit.y } : null;
  }

  _world({ x, y }) {
    const p = hexWorld(x, y);
    p.y = groundY(this.game.cell(x, y)?.terrain);
    return p;
  }

  /** Animation d'un tir (événement 'attack' du moteur) : départ, projectile, impact. */
  fire(e) {
    const tg = this.unitGroups.get(e.targetId);
    const to = e.to ? this._world(e.to) : tg?.position.clone();
    if (!to) return;
    let travel;
    if (e.air) travel = this.airStrafe(e, to);
    else if (e.strike) {
      const side = this.game.turn;
      const dir = (this.game.homeEdge?.[side] ?? (side === 'allies' ? 'bottom' : 'top')) === 'bottom' ? 1 : -1;
      travel = this.fx.strike(to, e.strike, e.hits, dir);
    } else {
      const a = this.unitGroups.get(e.attackerId);
      const from = e.from ? this._world(e.from) : a?.position.clone();
      if (!from) return;
      if (a) a.userData.figs.children.forEach((f) => f.traverse((o) => { if (o.name === 'Barrel' || o.name === 'Weapon') o.userData.recoil = 1; }));
      travel = this.fx.shot(from, to, e.attackerType ?? 'infantry', e.hits);
    }
    this._impactAt = Math.max(this._impactAt, this.fx.time + travel);
    if (tg && e.hits > 0) this.fx._later(travel, () => { tg.userData.shake = 0.4; });
  }

  /** Unité éliminée (événement 'unitDestroyed') : explosion et fumée quand le coup arrive. */
  destroyed(e) {
    this.fx.destroyed(this._world(e), e.unitType, Math.max(0, this._impactAt - this.fx.time) + 0.05);
  }

  /** Dés 3D : renvoie la durée du roulé (s), pour n'afficher le résultat écrit qu'à l'arrêt des dés. */
  rollDice(faces) {
    this.dice.roll(faces);
    return this.dice.rollTime;
  }

  /** Météo visuelle : 'auto' (celle du scénario), 'none', 'snow', 'blizzard', 'fog'. */
  setWeather(pref) {
    this.weather.set(resolveWeather(pref, this.game.scenario));
  }

  _animate(now, dt) {
    const t = now / 1000;
    waterTime.value = t;
    this.weather.update(t, this.controls.distance * (this.controls._aspectBoost ?? 1));
    for (const f of this.board.foam) {
      const ph = f.userData.phase;
      f.position.x = f.userData.base.x + Math.sin(t * 0.9 + ph) * 0.05;
      f.position.z = f.userData.base.z + Math.cos(t * 0.7 + ph) * 0.03;
      f.scale.setScalar(0.85 + 0.15 * Math.sin(t * 1.3 + ph));
    }
    this.dice.update(dt);
    this._animatePlanes(dt, t);
    for (const g of this.unitGroups.values()) {
      faceBadge(g, this.controls.azimuth);
      const moving = g.userData.target && g.position.distanceTo(g.userData.target) > 0.03;
      const shake = g.userData.shake = Math.max(0, (g.userData.shake ?? 0) - dt);
      g.userData.figs.children.forEach((f) => {
        if (!f.userData.glb) return;
        const ph = f.userData.phase;
        const inf = f.userData.kind === 'infantry', sea = f.userData.kind === 'ship';
        if (sea) return;
        let y = 0, rz = 0;
        if (moving) { y = inf ? Math.abs(Math.sin(t * 14 + ph)) * 0.07 : Math.sin(t * 22 + ph) * 0.006; rz = inf ? 0 : Math.sin(t * 9 + ph) * 0.02; }
        else if (inf) { y = (Math.sin(t * 2 + ph) * 0.5 + 0.5) * 0.012; rz = Math.sin(t * 1.3 + ph) * 0.02; }
        f.position.y = y;
        f.rotation.z = rz;
        f.position.x = f.userData.baseX ??= f.position.x;
        if (shake > 0) f.position.x = f.userData.baseX + Math.sin(t * 60 + ph) * 0.03 * (shake / 0.4);
        f.traverse((o) => {
          if (o.userData.recoil > 0) {
            o.userData.baseX ??= o.position.x;
            o.userData.recoil = Math.max(0, o.userData.recoil - dt * 4);
            o.position.x = o.userData.baseX - Math.sin(o.userData.recoil * Math.PI) * 0.05;
          }
        });
      });
    }
    for (const m of this.board.objGroup?.children ?? []) {
      if (m.userData.spin) { m.rotation.y = t * 0.8; m.children[0].position.y = Math.sin(t * 1.6) * 0.05; }
    }
    // véhicules en mouvement : poussière
    for (const g of this.unitGroups.values()) {
      const kind = g.userData.figs.children[0]?.userData.kind;
      if (kind === 'infantry' || kind === 'ship' || g.userData.aboard || !g.userData.target || g.position.distanceTo(g.userData.target) < 0.08) continue;
      g.userData.dustAcc = (g.userData.dustAcc ?? 0) + dt;
      if (g.userData.dustAcc > (this.quality === 'high' ? 0.06 : 0.12)) { g.userData.dustAcc = 0; this.fx.dust(g.position); }
    }
    // unités éliminées : attendent l'impact, puis s'enfoncent dans le sol
    this._dying = this._dying.filter((g) => {
      if (this.fx.time < this._impactAt + 0.1) return true;
      g.userData.sink += dt;
      g.position.y -= dt * 0.6;
      g.scale.setScalar(Math.max(0.01, 1 - g.userData.sink * 1.6));
      if (g.userData.sink < 0.6) return true;
      this.unitLayer.remove(g);
      return false;
    });
    this.fx.update(dt);
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this._last) / 1000);
    this._last = now;
    const k = 1 - Math.exp(-dt * 10);
    for (const g of this.unitGroups.values()) if (g.userData.target) g.position.lerp(g.userData.target, k);
    for (const g of this.bargeGroups.values()) g.position.lerp(g.userData.target, k);
    this._animate(now, dt);
    this.controls.update(dt);
    if (this.fx.shake > 0) { // secousse de caméra lors des grosses explosions
      const s = this.fx.shake;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
    }
    this.renderer.render(this.scene, this.camera);
    this.dice.render(this.renderer, this._w, this._h);
    requestAnimationFrame(this._loop);
  }
}

installPlanes(View);
