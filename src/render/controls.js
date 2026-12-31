// Contrôles de caméra : souris (PC) et tactile (Android).
//  - souris : glisser = tourner, molette = zoom, clic droit (ou Maj + glisser) = déplacer
//  - tactile : un doigt = tourner, pincer = zoomer, deux doigts = déplacer
// Un simple clic / toucher (sans glisser) est transmis à onTap pour la sélection.

import * as THREE from 'three';

export class OrbitControls {
  /** `depth` : longueur du plateau du haut vers le bas (12 ; 33 pour le grand plateau de 23 rangées). */
  constructor(camera, element, target, depth = 12, width = 20.8) {
    this.depth = depth;
    this.width = width; // 43,3 pour le plateau Overlord
    this.wide = width > 30;
    this.tall = depth > 20;
    this.camera = camera;
    this.el = element;
    this.target = target.clone();
    this.home = target.clone();
    this.azimuth = 0;                 // 0 = on regarde le plateau depuis le camp du bas
    this.polar = THREE.MathUtils.degToRad(46);
    this.distance = 19.5;
    this.minDistance = 6; this.maxDistance = depth > 20 || this.wide ? Math.max(85, width * 1.05) : 60;
    this.onTap = null;
    this._aspectBoost = 1;
    this._pointers = new Map();
    this._tapInfo = null;
    this._dirty = true;

    element.style.touchAction = 'none';
    element.addEventListener('pointerdown', (e) => this._down(e));
    element.addEventListener('pointermove', (e) => this._move(e));
    element.addEventListener('pointerup', (e) => this._up(e));
    element.addEventListener('pointercancel', (e) => this._up(e, true));
    element.addEventListener('wheel', (e) => { e.preventDefault(); this._zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    element.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /**
   * Téléphone en portrait : le plateau (plus long que large) est tourné d'un quart de tour
   * pour que sa longueur suive la hauteur de l'écran. Les Alliés sont alors à gauche.
   * Le joueur peut ensuite tourner et zoomer librement.
   */
  fitAspect(aspect) {
    const portrait = aspect < 0.9;
    if (this._portrait === portrait) return;
    const first = this._portrait === undefined;
    this._portrait = portrait;
    if (first || !this._userMoved) this.reset();
  }

  /** Se place du côté du joueur actif (les Allemands regardent le plateau depuis le haut). */
  faceSide(side) {
    this._side = side;
    this.reset();
  }

  /** Plusieurs plateaux réunis : partie regardée { id, x, z0, z1 }. En changer déplace la vue sans toucher au zoom ni à l'angle. */
  setArea(a) {
    const old = this.area;
    if (old?.id === a.id) return;
    this.area = a;
    if (!old) { this.reset(); return; }
    this.target.x += a.x - old.x; this.target.z += a.z0 - old.z0;
    this._dirty = true;
  }

  reset() {
    this.target.copy(this.home);
    if (this.area) this.target.x = this.area.x;
    const flip = this._side === 'axis' ? Math.PI : 0;
    if (this.tall) { // grand plateau, plus long que large : dans le sens de l'écran, au-dessus de sa propre moitié
      this.azimuth = flip;
      this.polar = THREE.MathUtils.degToRad(this._portrait ? 34 : 46);
      this.distance = this._portrait ? 44 : 23;
      const near = this._portrait ? 10.5 : 7.5;
      this.target.z = flip ? (this.area?.z0 ?? 0) + near : (this.area?.z1 ?? this.depth) - near;
    } else if (this.wide) { // plateau Overlord : même sens que le plateau habituel, vu de plus loin
      this.azimuth = (this._portrait ? Math.PI / 2 : 0) + flip;
      this.polar = THREE.MathUtils.degToRad(this._portrait ? 34 : 46);
      this.distance = this._portrait ? 62 : 32;
      if (this._portrait) this.target.z = 6.0;
    } else if (this._portrait) {
      this.azimuth = Math.PI / 2 + flip;
      this.polar = THREE.MathUtils.degToRad(40);
      this.distance = 43;
      this.target.z = 6.0;
    } else {
      this.azimuth = flip;
      this.polar = THREE.MathUtils.degToRad(46);
      this.distance = 19.5;
    }
    this._userMoved = false;
    this._dirty = true;
  }

  _zoom(f) {
    this._userMoved = true;
    this.distance = THREE.MathUtils.clamp(this.distance * f, this.minDistance, this.maxDistance);
    this._dirty = true;
  }

  _rotate(dx, dy) {
    this._userMoved = true;
    this.azimuth -= dx * 0.006;
    this.polar = THREE.MathUtils.clamp(this.polar - dy * 0.005, 0.15, 1.35);
    this._dirty = true;
  }

  _pan(dx, dy) {
    const scale = (this.distance * this._aspectBoost) * 0.0016;
    const right = new THREE.Vector3(Math.cos(this.azimuth), 0, -Math.sin(this.azimuth));
    const fwd = new THREE.Vector3(-Math.sin(this.azimuth), 0, -Math.cos(this.azimuth));
    this._userMoved = true;
    this.target.addScaledVector(right, -dx * scale).addScaledVector(fwd, dy * scale);
    this.target.x = THREE.MathUtils.clamp(this.target.x, -2, this.width + 2.2);
    this.target.z = THREE.MathUtils.clamp(this.target.z, -2, this.depth + 2);
    this._dirty = true;
  }

  _down(e) {
    this.el.setPointerCapture?.(e.pointerId);
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button });
    if (this._pointers.size === 1) this._tapInfo = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, button: e.button };
    else if (this._tapInfo) this._tapInfo.moved = true; // geste à plusieurs doigts : jamais un tap
    this._pinch = null;
  }

  _move(e) {
    const p = this._pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (this._tapInfo && Math.hypot(e.clientX - this._tapInfo.x, e.clientY - this._tapInfo.y) > 7) this._tapInfo.moved = true;

    if (this._pointers.size === 1) {
      if (!this._tapInfo?.moved) return;
      if (p.button === 2 || e.shiftKey) this._pan(dx, dy);
      else this._rotate(dx, dy);
    } else if (this._pointers.size === 2) {
      const [a, b] = [...this._pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      if (this._pinch) {
        if (this._pinch.dist > 0) this._zoom(this._pinch.dist / dist);
        this._pan(mid.x - this._pinch.mid.x, mid.y - this._pinch.mid.y);
      }
      this._pinch = { dist, mid };
    }
  }

  _up(e, cancelled = false) {
    const had = this._pointers.delete(e.pointerId);
    this._pinch = null;
    if (!had) return;
    const t = this._tapInfo;
    if (!cancelled && t && !t.moved && this._pointers.size === 0 && t.button !== 2 && performance.now() - t.t < 600) {
      this.onTap?.(e.clientX, e.clientY);
    }
    if (this._pointers.size === 0) this._tapInfo = null;
  }

  update() {
    const d = this.distance * this._aspectBoost;
    const sp = Math.sin(this.polar), cp = Math.cos(this.polar);
    this.camera.position.set(
      this.target.x + d * sp * Math.sin(this.azimuth),
      this.target.y + d * cp,
      this.target.z + d * sp * Math.cos(this.azimuth),
    );
    this.camera.lookAt(this.target);
    this._dirty = false;
  }
}
