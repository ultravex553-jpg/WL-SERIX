/* Launcher UI: version picker, server list, performance mods, settings and the
 * phone-button editor. Pure DOM wiring — no game logic lives here. */

import { VERSIONS, TIER, versionByLabel } from './versions.js';
import { MODS, applyPreset, saveSettings } from './settings.js';
import { ACTIONS } from './touch.js';

const SETTINGS_SPEC = [
  { key: 'renderDistance', label: 'Render distance', min: 2, max: 16, step: 1, suffix: ' chunks' },
  { key: 'fov', label: 'Field of view', min: 50, max: 110, step: 1, suffix: '°' },
  { key: 'sensitivity', label: 'Sensitivity', min: 0.04, max: 0.6, step: 0.01, scale: 100, suffix: '%' },
  { key: 'resolutionScale', label: 'Resolution', min: 0.5, max: 1, step: 0.05, scale: 100, suffix: '%' },
  { key: 'brightness', label: 'Brightness', min: 0.6, max: 1.6, step: 0.05, scale: 100, suffix: '%' },
];

const $ = (id) => document.getElementById(id);

export class Launcher {
  constructor({ settings, touch, onPlay, onDemo, onPing }) {
    this.settings = settings;
    this.touch = touch;
    this.onPlay = onPlay;
    this.onDemo = onDemo;
    this.onPing = onPing;
    this.statusEl = $('status');
    this.el = {
      username: $('username'),
      version: $('version'),
      relay: $('relay'),
      serverAddr: $('serverAddr'),
      serverList: $('serverList'),
      modList: $('modList'),
      settingsList: $('settingsList'),
      touchList: $('touchList'),
      touchToggle: $('touchToggle'),
      statFps: $('statFps'),
      statChunks: $('statChunks'),
    };
    this.build();
  }

  build() {
    const s = this.settings;
    this.el.username.value = s.username;
    this.el.relay.value = s.relay;
    this.el.serverAddr.value = s.serverAddr;
    this.el.touchToggle.checked = this.touch.enabled;

    this.renderVersions();
    this.renderServers();
    this.renderMods();
    this.renderSettings();
    this.renderTouchList();

    this.el.username.addEventListener('input', () => {
      s.username = this.el.username.value.replace(/[^\w]/g, '').slice(0, 16) || 'Steve';
      this.persist();
    });
    this.el.relay.addEventListener('change', () => {
      s.relay = this.el.relay.value.trim();
      this.persist();
    });
    this.el.serverAddr.addEventListener('change', () => {
      s.serverAddr = this.el.serverAddr.value.trim();
      this.persist();
    });
    this.el.version.addEventListener('change', () => {
      s.version = this.el.version.value;
      this.persist();
      this.showVersionHint();
    });

    $('btnConnect').addEventListener('click', () => this.onPlay(this.values()));
    $('btnDemo').addEventListener('click', () => this.onDemo());
    $('btnPing').addEventListener('click', () => this.onPing(this.values()));
    $('btnAddServer').addEventListener('click', () => this.addServer());
    this.el.touchToggle.addEventListener('change', () => {
      this.touch.setEnabled(this.el.touchToggle.checked);
      this.persist();
    });

    $('btnAddButton').addEventListener('click', () => {
      const label = (prompt('Button label (max 8 characters)', 'BTN') || '').slice(0, 8);
      if (!label) return;
      const command = prompt('What should it send? (a chat command like /spawn, or leave empty)', '/spawn') || '';
      this.touch.addButton({
        label: label.toUpperCase(),
        action: command ? 'command' : 'jump',
        command,
        x: 50,
        y: 40,
      });
      this.renderTouchList();
    });

    $('btnEditTouch').addEventListener('click', () => {
      const editing = !this.touch.editing;
      this.touch.setEditing(editing);
      $('btnEditTouch').textContent = editing ? 'Done' : 'Arrange';
      if (editing) {
        this.setStatus('Drag the buttons on screen to place them, then press Done.', 'busy');
      }
    });

    $('btnResetTouch').addEventListener('click', () => {
      this.touch.reset();
      this.renderTouchList();
    });

    for (const btn of document.querySelectorAll('[data-preset]')) {
      btn.addEventListener('click', () => {
        applyPreset(this.settings, btn.dataset.preset);
        this.persist();
        this.renderMods();
        this.renderSettings();
        this.setStatus(`Preset applied: ${btn.dataset.preset}`, 'ok');
      });
    }

    this.showVersionHint();
  }

  values() {
    return {
      username: this.el.username.value.trim() || 'Steve',
      version: this.el.version.value,
      relay: this.el.relay.value.trim(),
      addr: this.el.serverAddr.value.trim(),
    };
  }

  persist() {
    saveSettings(this.settings);
  }

  /* ------------------------------- versions ------------------------------- */

  renderVersions() {
    const select = this.el.version;
    select.innerHTML = '';
    const groups = [
      { tier: TIER.FULL, label: 'Fully playable' },
      { tier: TIER.EXPERIMENTAL, label: 'Experimental' },
      { tier: TIER.STATUS, label: 'Ping / login only' },
    ];
    for (const group of groups) {
      const og = document.createElement('optgroup');
      og.label = group.label;
      for (const v of VERSIONS.filter((x) => x.tier === group.tier)) {
        const opt = document.createElement('option');
        opt.value = v.label;
        opt.textContent = `${v.label}  ·  protocol ${v.protocol}`;
        og.appendChild(opt);
      }
      select.appendChild(og);
    }
    select.value = this.settings.version;
    if (!select.value) select.value = '1.8.9';
  }

  showVersionHint() {
    const info = versionByLabel(this.el.version.value);
    if (info.tier === TIER.FULL) {
      this.setStatus(`${info.label} — full play support (protocol ${info.protocol}).`, 'ok');
    } else if (info.tier === TIER.EXPERIMENTAL) {
      this.setStatus(
        `${info.label} — experimental: login and chat work, but modern block-state ` +
        'ids are not mapped, so terrain will look wrong.', 'busy');
    } else {
      this.setStatus(
        `${info.label} — ping/login only. Mojang changed the world format in 1.16 ` +
        '(and again in 1.20.5); terrain decoding for this range is not in this build. ' +
        'Use 1.8–1.12 for real gameplay.', 'busy');
    }
  }

  /* -------------------------------- servers ------------------------------- */

  renderServers() {
    const list = this.el.serverList;
    list.innerHTML = '';
    this.settings.servers.forEach((server, index) => {
      const li = document.createElement('li');
      li.innerHTML = `
        <div class="ico">${server.name.slice(0, 2).toUpperCase()}</div>
        <div class="meta">
          <b>${server.name}</b>
          <small>${server.addr}</small>
        </div>
        <span class="badge ${server.locked ? 'locked' : ''}">${server.note || 'offline-mode'}</span>
        <button class="del" title="Remove">×</button>
      `;
      li.addEventListener('click', (e) => {
        if (e.target.classList.contains('del')) {
          this.settings.servers.splice(index, 1);
          this.persist();
          this.renderServers();
          return;
        }
        this.el.serverAddr.value = server.addr;
        this.settings.serverAddr = server.addr;
        this.persist();
        if (server.locked) {
          this.setStatus(
            `${server.name} is online-mode: the browser cannot complete Mojang session auth. ` +
            'Use an offline-mode server, or run the relay with auth enabled.', 'busy');
        } else {
          this.setStatus(`Selected ${server.name} (${server.addr}).`, 'ok');
        }
      });
      list.appendChild(li);
    });
  }

  addServer() {
    const addr = (prompt('Server address (host:port)', 'play.example.com:25565') || '').trim();
    if (!addr) return;
    const name = (prompt('Name for this server', addr.split(':')[0]) || addr).slice(0, 24);
    this.settings.servers.push({ name, addr, note: 'offline-mode' });
    this.persist();
    this.renderServers();
  }

  /* --------------------------------- mods --------------------------------- */

  renderMods() {
    const wrap = this.el.modList;
    wrap.innerHTML = '';
    for (const mod of MODS) {
      const row = document.createElement('div');
      row.className = 'mod';
      row.innerHTML = `
        <div class="mod-body">
          <b>${mod.name}</b>
          <small>${mod.desc}</small>
        </div>
        <span class="gain">${mod.gain}</span>
        <label class="tog">
          <input type="checkbox" ${this.settings.mods[mod.id] ? 'checked' : ''}>
          <span class="knob"></span>
        </label>
      `;
      row.querySelector('input').addEventListener('change', (e) => {
        this.settings.mods[mod.id] = e.target.checked;
        this.persist();
      });
      wrap.appendChild(row);
    }
  }

  /* ------------------------------- settings ------------------------------- */

  renderSettings() {
    const wrap = this.el.settingsList;
    wrap.innerHTML = '';
    for (const spec of SETTINGS_SPEC) {
      const value = this.settings[spec.key];
      const shown = spec.scale ? Math.round(value * spec.scale) : value;
      const row = document.createElement('div');
      row.className = 'setting';
      row.innerHTML = `
        <div class="lab"><span>${spec.label}</span><b>${shown}${spec.suffix}</b></div>
        <input type="range" min="${spec.min}" max="${spec.max}" step="${spec.step}" value="${value}">
      `;
      const input = row.querySelector('input');
      const label = row.querySelector('b');
      input.addEventListener('input', () => {
        const raw = Number(input.value);
        this.settings[spec.key] = raw;
        const display = spec.scale ? Math.round(raw * spec.scale) : raw;
        label.textContent = `${display}${spec.suffix}`;
        this.persist();
      });
      wrap.appendChild(row);
    }
  }

  /* ----------------------------- phone buttons ---------------------------- */

  renderTouchList() {
    const wrap = this.el.touchList;
    wrap.innerHTML = '';
    for (const btn of this.touch.buttons) {
      const row = document.createElement('div');
      row.className = 'touch-row';
      const options = ACTIONS.map((a) => `<option value="${a}" ${btn.action === a ? 'selected' : ''}>${a}</option>`).join('');
      row.innerHTML = `
        <span class="grip">::</span>
        <input class="lbl" maxlength="8" value="${btn.label}">
        <select class="act">${options}</select>
        ${btn.action === 'command' ? `<input class="cmd" maxlength="64" value="${(btn.command || '').replace(/"/g, '&quot;')}">` : ''}
        <div class="row-actions"><button title="Delete">×</button></div>
      `;
      row.querySelector('.lbl').addEventListener('change', (e) => {
        this.touch.updateButton(btn.id, { label: e.target.value.slice(0, 8).toUpperCase() });
      });
      row.querySelector('.act').addEventListener('change', (e) => {
        this.touch.updateButton(btn.id, { action: e.target.value });
        this.renderTouchList();
      });
      const cmd = row.querySelector('.cmd');
      if (cmd) {
        cmd.addEventListener('change', (e) => this.touch.updateButton(btn.id, { command: e.target.value }));
      }
      row.querySelector('.row-actions button').addEventListener('click', () => {
        this.touch.removeButton(btn.id);
        this.renderTouchList();
      });
      wrap.appendChild(row);
    }
  }

  setStatus(text, kind = '') {
    this.statusEl.textContent = text;
    this.statusEl.className = 'status ' + kind;
  }

  setStats(fps, chunks) {
    if (this.el.statFps && fps != null) this.el.statFps.textContent = fps;
    if (this.el.statChunks && chunks != null) this.el.statChunks.textContent = chunks;
  }
}
