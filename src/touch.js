/* On-screen controls for phones/tablets: a thumb stick plus fully editable
 * buttons. Everything is stored in localStorage so a layout survives reloads. */

const STORE_KEY = 'ultravex.touch.v1';

export const DEFAULT_BUTTONS = [
  { id: 'jump', label: 'JUMP', action: 'jump', x: 85, y: 64, size: 66 },
  { id: 'sneak', label: 'SNEAK', action: 'sneak', x: 72, y: 85, size: 56 },
  { id: 'sprint', label: 'RUN', action: 'sprint', x: 93, y: 85, size: 56 },
  { id: 'fly', label: 'FLY', action: 'fly', x: 76, y: 47, size: 50 },
  { id: 'chat', label: 'CHAT', action: 'chat', x: 93, y: 45, size: 50 },
  { id: 'menu', label: 'MENU', action: 'menu', x: 94, y: 9, size: 46 },
];

export const ACTIONS = ['jump', 'sneak', 'sprint', 'fly', 'chat', 'menu', 'command'];

export class TouchControls {
  constructor(layer, { onAction, onLook, onMove }) {
    this.layer = layer;
    this.onAction = onAction || (() => {});
    this.onLook = onLook || (() => {});
    this.onMove = onMove || (() => {});
    this.enabled = false;
    this.editing = false;
    this.buttons = [];
    this.held = new Set();
    this.stick = { x: 0, y: 0, active: false, pointerId: null };
    this.lookPointer = null;
    this.load();
    this.render();
  }

  load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (raw && Array.isArray(raw.buttons)) {
        this.enabled = !!raw.enabled;
        this.buttons = raw.buttons;
        return;
      }
    } catch { /* fall through to defaults */ }
    this.buttons = DEFAULT_BUTTONS.map((b) => ({ ...b }));
  }

  save() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ enabled: this.enabled, buttons: this.buttons }));
    } catch { /* storage may be full or blocked */ }
  }

  setEnabled(on) {
    this.enabled = on;
    this.save();
    this.render();
  }

  setEditing(on) {
    this.editing = on;
    this.layer.classList.toggle('editing', on);
    for (const el of this.layer.querySelectorAll('.tbtn')) {
      el.classList.toggle('editing', on);
    }
    if (on) this.render();
  }

  addButton(partial = {}) {
    const id = 'btn' + Math.random().toString(36).slice(2, 7);
    this.buttons.push({
      id,
      label: partial.label || 'BTN',
      action: partial.action || 'command',
      command: partial.command || '/spawn',
      x: partial.x ?? 50,
      y: partial.y ?? 30,
      size: partial.size ?? 52,
    });
    this.save();
    this.render();
    return id;
  }

  removeButton(id) {
    this.buttons = this.buttons.filter((b) => b.id !== id);
    this.save();
    this.render();
  }

  updateButton(id, patch) {
    const b = this.buttons.find((x) => x.id === id);
    if (!b) return;
    Object.assign(b, patch);
    this.save();
    this.render();
  }

  reset() {
    this.buttons = DEFAULT_BUTTONS.map((b) => ({ ...b }));
    this.save();
    this.render();
  }

  isHeld(action) { return this.held.has(action); }

  move() {
    return this.stick;
  }

  render() {
    const layer = this.layer;
    document.body.classList.toggle('touch-ui', this.enabled);
    layer.innerHTML = '';
    layer.classList.toggle('hidden', !this.enabled);
    if (!this.enabled) return;

    const stick = document.createElement('div');
    stick.className = 'stick';
    stick.innerHTML = '<div class="nub"></div>';
    this._bindStick(stick);
    layer.appendChild(stick);

    for (const btn of this.buttons) {
      const el = document.createElement('div');
      el.className = 'tbtn' + (this.editing ? ' editing' : '');
      el.textContent = btn.label;
      el.style.left = btn.x + '%';
      el.style.top = btn.y + '%';
      el.style.transform = 'translate(-50%, -50%)';
      el.style.minWidth = btn.size + 'px';
      el.style.minHeight = btn.size + 'px';
      el.dataset.id = btn.id;
      this._bindButton(el, btn);
      layer.appendChild(el);
    }
  }

  _bindButton(el, btn) {
    let dragStart = null;

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);

      if (this.editing) {
        dragStart = { px: e.clientX, py: e.clientY, x: btn.x, y: btn.y };
        el.classList.add('drag');
        return;
      }

      el.classList.add('held');
      if (btn.action === 'command') {
        this.onAction('command', btn.command);
      } else {
        this.held.add(btn.action);
        this.onAction(btn.action, btn);
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (!dragStart) return;
      const rect = this.layer.getBoundingClientRect();
      const dx = ((e.clientX - dragStart.px) / rect.width) * 100;
      const dy = ((e.clientY - dragStart.py) / rect.height) * 100;
      btn.x = Math.max(3, Math.min(97, dragStart.x + dx));
      btn.y = Math.max(4, Math.min(96, dragStart.y + dy));
      el.style.left = btn.x + '%';
      el.style.top = btn.y + '%';
    });

    const release = (e) => {
      if (dragStart) {
        dragStart = null;
        el.classList.remove('drag');
        this.save();
        return;
      }
      el.classList.remove('held');
      this.held.delete(btn.action);
      if (e) e.preventDefault();
    };

    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('pointerleave', (e) => {
      if (this.held.has(btn.action)) release(e);
    });
  }

  _bindStick(el) {
    const nub = el.querySelector('.nub');
    const radius = 44;
    let id = null;

    const update = (e) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const len = Math.hypot(dx, dy) || 1;
      const clamped = Math.min(len, radius);
      dx = (dx / len) * clamped;
      dy = (dy / len) * clamped;
      nub.style.transform = `translate(${dx}px, ${dy}px)`;
      this.stick.x = dx / radius;
      this.stick.y = dy / radius;
      this.stick.active = true;
      this.onMove(this.stick);
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      id = e.pointerId;
      el.setPointerCapture(id);
      update(e);
    });

    el.addEventListener('pointermove', (e) => {
      if (id !== e.pointerId) return;
      e.preventDefault();
      update(e);
    });

    const end = (e) => {
      if (id !== e.pointerId) return;
      id = null;
      this.stick.x = 0;
      this.stick.y = 0;
      this.stick.active = false;
      nub.style.transform = 'translate(0px, 0px)';
      this.onMove(this.stick);
      if (e) e.preventDefault();
    };

    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  /** Drag anywhere that is not a control to look around. */
  bindLookSurface(surface) {
    surface.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'mouse') return;
      if (this.lookPointer !== null) return;
      if (e.target.closest('.tbtn') || e.target.closest('.stick')) return;
      this.lookPointer = e.pointerId;
      this._lastLook = { x: e.clientX, y: e.clientY };
    });

    surface.addEventListener('pointermove', (e) => {
      if (this.lookPointer !== e.pointerId) return;
      const dx = e.clientX - this._lastLook.x;
      const dy = e.clientY - this._lastLook.y;
      this._lastLook = { x: e.clientX, y: e.clientY };
      this.onLook(dx, dy);
    });

    const end = (e) => {
      if (this.lookPointer === e.pointerId) this.lookPointer = null;
    };
    surface.addEventListener('pointerup', end);
    surface.addEventListener('pointercancel', end);
  }
}
