// TwinDesk Single Viewer V0.5: native host + fullscreen decoded-frame handoffs.
'use strict';
(() => {
  const M = window.VirtualSpaceModel;
  const $ = (id) => document.getElementById(id);
  const canvas = $('stage');
  const ctx = canvas.getContext('2d');
  const tilesEl = $('tiles');

  const players = new Map();
  const api = window.virtualTransport;
  let handoff = null, armed = false, displayToken = null, cursor = { x: 0.5, y: 0.5 };
  setInterval(() => { if (armed) api.heartbeat(); }, 400);
  const coordinator = new window.VirtualStreamCoordinator({
    reverseMs: 3500,
    open: async (id, token) => {
      const p = new window.VirtualPlayer(id, token, () => { coordinator.frame(id, token); if (activeId === id) draw(); }, error => coordinator.fail(id, token, error));
      players.set(token, p); await api.open(id, token);
    },
    close: (id, token) => { players.get(token)?.close(); players.delete(token); api.close(id, token).catch(console.error); },
    commit: async (id, token) => {
      if (armed) {
        if (!handoff || handoff.id !== id) return false;
        const request = handoff.request, source = players.get(token)?.source();
        if (!source) return false;
        const previous = activeId, previousToken = displayToken;
        activeId = id; displayToken = token; document.body.classList.add('remote');
        cursor = { x: handoff.x, y: handoff.y }; draw();
        try {
          const ok = await api.commit({ id, token, request, width: source.videoWidth || source.width, height: source.videoHeight || source.height });
          if (!ok) throw Error('Handoff cancelled');
          if (handoff?.request === request) handoff = null; drawTiles(); return true;
        } catch (e) {
          if (armed && handoff?.request === request) { activeId = previous; displayToken = previousToken; }
          if (!activeId) document.body.classList.remove('remote');
          draw(); throw e;
        }
      }
      activeId = id; displayToken = token; drawTiles(); draw(); return true;
    },
    status: (state, id, error, role) => {
      if (error && activeId === id && !coordinator.active) { activeId = null; drawTiles(); draw(); }
      $('stream-state').textContent = error || state + ': ' + id;
      if (error && handoff?.id === id) { api.failed({ id, request: handoff.request, error }); handoff = null; }
      // A rejected first handoff releases capture in failed() and stays armed.
      if (error && role === 'active' && armed) api.stop('stream');
    },
  });
  api.onPacket(p => {
    const player = players.get(p.token);
    if (player?.id !== p.id) return;
    if ((p.kind === 'rtc' && p.message?.t === 'rtc.offer') || (p.kind === 'video' && p.packet?.config)) coordinator.invalidate(p.id, p.token);
    if (players.get(p.token) === player) player.packet(p);
  });
  api.onSession(p => {
    if (p.type === 'refresh') refresh();
    if (p.type === 'armed') armed = true;
    if (p.type === 'switch') { handoff = p; coordinator.request(p.id); }
    if (p.type === 'withdraw' && handoff?.request === p.request) {
      handoff = null; coordinator.withdraw();
      activeId = coordinator.active?.id ?? null;
      displayToken = coordinator.active?.token ?? null;
      if (activeId) cursor = p;
      document.body.classList.toggle('remote', !!activeId);
      drawTiles(); draw();
    }
    if (p.type === 'prewarm') coordinator.request(p.id, true);
    if (p.type === 'active') { cursor = p; draw(); }
    if (p.type === 'cursor') {
      cursor = p;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); });
    }
    if (p.type === 'home' || p.type === 'stopped') {
      handoff = null; coordinator.dispose(); activeId = null; displayToken = null;
      document.body.classList.remove('remote'); drawTiles(); draw();
    }
    if (p.type === 'stopped') { armed = false; $('stream-state').textContent = p.reason; }
    if (p.type === 'error') $('stream-state').textContent = p.error;
  });
  let devices = [];
  let layout = null;
  let activeId = null;
  let raf = 0;
  let resizeObserver = null;

  const defaults = (os) => {
    const s = String(os || '').toLowerCase();
    if (s.includes('android') || s.includes('ios') || s.includes('phone')) return [1080, 2400];
    return [1920, 1080];
  };
  const safeDevice = (p) => {
    const [width, height] = defaults(p.os);
    return {
      id: String(p.id || '').slice(0, 64),
      name: String(p.name || p.id || 'Device').slice(0, 80),
      type: /android/i.test(p.os || '') ? 'android' : /mac/i.test(p.os || '') ? 'mac' : /linux/i.test(p.os || '') ? 'linux' : 'windows',
      width: Number.isInteger(p.width) ? p.width : width,
      height: Number.isInteger(p.height) ? p.height : height,
      online: p.state === 'connected' || p.connected === true,
      state: String(p.state || 'offline'),
    };
  };

  function setDevices(list, saved = routes) {
    const seen = new Set(['host-native']);
    const remote = (Array.isArray(list) ? list : []).filter(p => p && typeof p.id === 'string' && p.id.length <= 64).map(safeDevice).filter(d => {
      if (!d.id || seen.has(d.id)) return false;
      seen.add(d.id); return true;
    }).slice(0,127).map(d => M.normalizeDevice(d) ? d : { ...d, width: 1920, height: 1080 });
    devices = [{ id: 'host-native', name: 'This Windows PC', type: 'windows', width: 1920, height: 1080, online: true, state: 'native', host: true }, ...remote];
    arrange(saved);
    for (const s of [coordinator.active, coordinator.pending, coordinator.warm]) if (s && !remote.some(d => d.id === s.id && d.online)) coordinator.fail(s.id, s.token, 'Device removed or offline');
    if (!coordinator.active) activeId = null;
    drawTiles();
    draw();
  }

  const labels = { right: '→ Right', left: '← Left', top: '↑ Top', bottom: '↓ Bottom' };
  const sides = Object.keys(labels);
  let routes = {}, dragging = null;
  function arrange(saved) {
    const byId = new Map(devices.slice(1).map(d => [d.id, d]));
    const unused = new Set(byId.keys());
    routes = {};
    for (const side of sides) routes[side] = Array.isArray(saved?.[side]) ? saved[side].filter(id => unused.delete(id)) : [];
    routes.right.push(...unused);
    const host = devices[0];
    const tiles = [{...host, x:0, y:0, right:host.width, bottom:host.height}];
    for (const side of sides) {
      let edge = side === 'right' ? host.width : side === 'bottom' ? host.height : 0;
      for (const id of routes[side]) {
        const d = byId.get(id);
        let x = (host.width - d.width)/2, y = (host.height - d.height)/2;
        if (side === 'left') x = edge -= d.width;
        if (side === 'top') y = edge -= d.height;
        if (side === 'right') { x = edge; edge += d.width; }
        if (side === 'bottom') { y = edge; edge += d.height; }
        tiles.push({...d, x, y, right:x+d.width, bottom:y+d.height, side});
      }
    }
    devices = [host, ...tiles.slice(1).map(t => byId.get(t.id))];
    layout = {mode:'four-edges', routes, tiles, order:tiles.map(d=>d.id)};
  }
  function place(id, side, before) {
    if (armed || !id || id === before) return;
    for (const s of sides) routes[s] = routes[s].filter(v => v !== id);
    const pos = routes[side].indexOf(before);
    routes[side].splice(pos < 0 ? routes[side].length : pos, 0, id);
    arrange(routes); drawTiles(); draw();
    const tile = [...tilesEl.querySelectorAll('.tile')].find(t => t.dataset.deviceId === id);
    tile?.scrollIntoView({block:'nearest',inline:'nearest'});
    $('save-state').textContent = 'Saving…';
    api.layout(routes).then(() => $('save-state').textContent = 'Layout saved', () => $('save-state').textContent = 'Could not save layout');
  }
  function drawTiles() {
    tilesEl.replaceChildren();
    const cards = new Map();
    for (const d of devices) {
      const b = document.createElement('button');
      b.type = 'button'; b.dataset.deviceId = d.id;
      b.className = 'tile' + (d.host ? ' host' : '') + (d.id === activeId ? ' active' : '') + (d.online ? '' : ' offline');
      b.title = d.name + ' · ' + d.type;
      const name = document.createElement('span'); name.className = 'tile-name'; name.textContent = d.name;
      const status = document.createElement('span'); status.className = 'tile-status';
      status.textContent = d.host ? 'HOST · WINDOWS' : d.type.toUpperCase() + ' · ' + (d.online ? 'CONNECTED' : 'OFFLINE');
      b.append(name,status);
      b.onclick = () => { if (armed) return; if (!d.host) select(d.id); else { coordinator.dispose(); activeId = null; drawTiles(); draw(); } };
      if (d.host) { tilesEl.append(b); continue; }
      b.draggable = true;
      b.ondragstart = e => { dragging = d.id; e.dataTransfer.setData('text/plain', d.id); e.dataTransfer.effectAllowed = 'move'; };
      b.ondragend = () => { dragging = null; clearHints(); };
      cards.set(d.id,b);
    }
    function clearHints() {
      tilesEl.querySelectorAll('.over,.before,.after').forEach(el => el.classList.remove('over','before','after'));
    }
    for (const side of sides) {
      const lane = document.createElement('section'); lane.dataset.side = side; lane.className = 'lane';
      const heading = document.createElement('strong'); heading.textContent = labels[side] + ' · ' + routes[side].length;
      const row = document.createElement('div'); row.className = 'row';
      routes[side].forEach((id,i) => {
        const n = document.createElement('b'); n.textContent = i+1;
        const card = cards.get(id); card.prepend(n); row.append(card);
      });
      if (!row.children.length) row.textContent = 'Drop a screen here';
      lane.append(heading,row); tilesEl.append(lane);
      const reverse = side === 'left';
      function insertion(e) {
        const card = e.target.closest('.tile');
        if (!card) return null;
        const r = card.getBoundingClientRect();
        const after = (e.clientX > r.left + r.width / 2) !== reverse;
        card.classList.add(after !== reverse ? 'after' : 'before');
        return (after ? card.nextElementSibling : card)?.dataset.deviceId;
      }
      lane.ondragover = e => {
        if (!dragging) return;
        e.preventDefault(); clearHints(); lane.classList.add('over'); insertion(e);
        const r = row.getBoundingClientRect();
        if (e.clientX < r.left+26) row.scrollLeft -= 22;
        if (e.clientX > r.right-26) row.scrollLeft += 22;
      };
      lane.ondragleave = e => { if (!lane.contains(e.relatedTarget)) clearHints(); };
      lane.ondrop = e => {
        e.preventDefault(); if (!dragging) return;
        const before = insertion(e); clearHints(); place(dragging, side, before); dragging = null;
      };
    }
    $('device-count').textContent = devices.length + ' screens';
  }

  function select(id) {
    if (armed) return false;
    const d = devices.find((x) => x.id === id && !x.host);
    if (!d) return false;
    if (!d.online) return false;
    coordinator.request(id);
    return true;
  }

  function draw() {
    if (!layout) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    const w = Math.max(1, Math.round(rect.width * dpr));
    const h = Math.max(1, Math.round(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    ctx.fillStyle = '#111318'; ctx.fillRect(0, 0, w, h);
    const active = devices.find((d) => d.id === activeId);
    if (!active) {
      $('active-name').textContent = 'No remote device selected';
      $('active-meta').textContent = 'The host desktop remains native Windows';
      $('empty').hidden = false;
      return;
    }
    $('active-name').textContent = active.name;
    $('active-meta').textContent = active.type.toUpperCase() + (armed ? ' · Esc returns to host' : ' · preview');
    const tile = M.tileOf(layout, active.id);
    const pad = armed ? 0 : 48*dpr;
    const scale = Math.min((w - pad) / tile.width, (h - pad) / tile.height);
    const drawW = tile.width * scale, drawH = tile.height * scale;
    const x = (w - drawW) / 2, y = (h - drawH) / 2;
    ctx.fillStyle = '#242a33'; ctx.fillRect(x, y, drawW, drawH);
    ctx.strokeStyle = '#2d9cff'; ctx.lineWidth = 3*dpr; ctx.strokeRect(x, y, drawW, drawH);
    const player = players.get(displayToken ?? coordinator.active?.token);
    const source = player?.source();
    const video = player?.ready ? { readyState: 2, videoWidth: source.videoWidth || source.width, videoHeight: source.videoHeight || source.height, source } : null;
    if (video && video.readyState >= 2 && video.videoWidth > 0) {
      const areaW = w - pad, areaH = h - pad;
      const s = Math.min(areaW / video.videoWidth, areaH / video.videoHeight);
      const vw = video.videoWidth * s, vh = video.videoHeight * s;
      const vx = (w-vw)/2, vy = (h-vh)/2;
      ctx.fillStyle = '#111318'; ctx.fillRect(0,0,w,h);
      ctx.drawImage(video.source, vx, vy, vw, vh);
      if (armed) {
        const cx = vx + cursor.x * vw, cy = vy + cursor.y * vh;
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = dpr;
        ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + 11*dpr, cy + 16*dpr); ctx.lineTo(cx + 3*dpr, cy + 14*dpr); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      $('empty').hidden = true;
      $('stream-state').textContent = 'Live';
    } else {
      ctx.fillStyle = '#dfe7f0'; ctx.textAlign = 'center'; ctx.font = `600 ${18*dpr}px Segoe UI`;
      ctx.fillText(active.name, w/2, h/2 - 12*dpr);
      ctx.fillStyle = '#9ba5b3'; ctx.font = `${12*dpr}px Segoe UI`;
      ctx.fillText(`${active.type.toUpperCase()} · ${active.width} × ${active.height}`, w/2, h/2 + 14*dpr);
      ctx.fillText('Select a device to start its stream', w/2, h/2 + 38*dpr);
      $('empty').hidden = false;
      $('stream-state').textContent = 'No live stream';
    }
    $('position').textContent = `Virtual position: ${tile.x}, ${tile.y} · Host origin at 0,0`;
  }

  async function refresh() {
    try {
      const [list,saved] = await Promise.all([api.devices(),api.layout()]);
      if (!armed) setDevices(list,saved);
      draw();
    } catch (e) {
      console.error('[virtual-space] refresh:', e);
      $('device-count').textContent = 'Could not load devices';
    }
  }

  function move(step) {
    const remote = devices.filter((d) => !d.host && d.online);
    if (!remote.length) return;
    let i = remote.findIndex((d) => d.id === activeId);
    i = (i + step + remote.length) % remote.length;
    select(remote[i].id);
    const b = tilesEl.querySelector(`[data-device-id="${CSS.escape(remote[i].id)}"]`);
    if (b) b.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
  }

  $('refresh').addEventListener('click', refresh);
  $('start').addEventListener('click', async () => {
    try {
      coordinator.dispose(); activeId = null; displayToken = null;
      setDevices(await api.devices());
      const online = new Set(devices.filter(d => !d.host && d.online).map(d => d.id));
      if (!online.size) throw Error('Connect a device before starting');
      await api.start(Object.fromEntries(sides.map(side => [side, routes[side].filter(id => online.has(id))])));
    } catch (e) { $('stream-state').textContent = e.message; }
  });
  window.addEventListener('beforeunload', () => coordinator.dispose());

  $('prev').addEventListener('click', () => move(-1));
  $('next').addEventListener('click', () => move(1));
  window.addEventListener('resize', draw);
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') { e.preventDefault(); api.stop(); return; }
    if (e.altKey && e.key === 'ArrowRight') { e.preventDefault(); move(1); }
    if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); move(-1); }
  });
  window.VirtualSpace = Object.freeze({ setDevices, select, getActive: () => activeId, getLayout: () => layout, getSession: () => ({ armed, handoff, displayToken }) });
  refresh();
})();
