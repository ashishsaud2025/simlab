(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const DRAFT = 'simlab:draft:';
  const DEBOUNCE = 400;

  let preview = null;
  let editor = null;
  let current = null;
  let savedText = '';
  let applying = false;
  let previewTimer = null;

  function setStatus(text) { $('status').textContent = text; }

  function draftGet(name) {
    try { return localStorage.getItem(DRAFT + name); } catch { return null; }
  }
  function draftSet(name, text) {
    try {
      if (text === null) localStorage.removeItem(DRAFT + name);
      else localStorage.setItem(DRAFT + name, text);
    } catch {   }
  }

  function makeEditor(onChange) {
    const area = $('code');
    if (window.CodeMirror) {
      const cm = window.CodeMirror.fromTextArea(area, {
        mode: 'javascript', lineNumbers: true, indentUnit: 2, tabSize: 2, lineWrapping: true
      });
      cm.on('change', () => { if (!applying) onChange(); });
      return {
        get: () => cm.getValue(),
        set: v => cm.setValue(v)
      };
    }
    area.addEventListener('input', () => { if (!applying) onChange(); });
    return {
      get: () => area.value,
      set: v => { area.value = v; }
    };
  }

  function applyPreview(text) {
    const res = Engine.core.evaluate(text);
    if (res.error) preview.fail(res.error);
    else preview.load(res.def);
  }

  function onEdit() {
    if (!current) return;
    const name = current;
    const text = editor.get();
    draftSet(name, text === savedText ? null : text);
    setStatus(text === savedText ? 'Saved' : 'Unsaved changes');
    clearTimeout(previewTimer);
    previewTimer = setTimeout(() => {
      previewTimer = null;
      if (current !== name) return;
      applyPreview(editor.get());
    }, DEBOUNCE);
  }

  async function refreshList() {
    const r = await fetch('/api/sims', { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const body = await r.json();
    const names = (body.sims || []).map(s => s.name);
    const pick = $('pick');
    pick.replaceChildren(...names.map(n => new Option(n, n)));
    if (current && names.includes(current)) pick.value = current;
    return names;
  }

  async function openSim(name) {
    clearTimeout(previewTimer);
    previewTimer = null;
    current = name;
    $('pick').value = name;
    preview.pause();
    preview.setName('sims/' + name + '.js');
    preview.clear();

    let source;
    try {
      const r = await fetch('/api/sims/' + encodeURIComponent(name), { cache: 'no-store' });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || ('HTTP ' + r.status));
      if (typeof body.source !== 'string') throw new Error('Server returned no source.');
      source = body.source;
    } catch (e) {
      if (current !== name) return;
      savedText = '';
      applying = true; editor.set(''); applying = false;
      setStatus('Could not load');
      preview.clear('Could not load sims/' + name + '.js: ' + e.message);
      return;
    }
    if (current !== name) return;

    savedText = source;
    const draft = draftGet(name);
    let text = source, status = 'Saved';
    if (draft !== null && draft !== source) {
      text = draft;
      status = 'Restored unsaved draft';
    } else if (draft !== null) {
      draftSet(name, null);
    }
    applying = true;
    editor.set(text);
    applying = false;
    setStatus(status);
    applyPreview(text);
  }

  async function save() {
    if (!current) return;
    const name = current;
    const source = editor.get();
    setStatus('Saving…');
    try {
      const r = await fetch('/api/sims/' + encodeURIComponent(name), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source })
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || ('HTTP ' + r.status));
    } catch (e) {
      if (current === name) setStatus('Save failed: ' + e.message);
      return;
    }
    if (current !== name) return;
    savedText = source;
    const now = editor.get();
    if (now === source) {
      draftSet(name, null);
      setStatus('Saved');
    } else {
      draftSet(name, now);
      setStatus('Unsaved changes');
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => {
        previewTimer = null;
        if (current === name) applyPreview(editor.get());
      }, DEBOUNCE);
    }
  }

  async function newSim() {
    const raw = window.prompt('Name for the new sim (lowercase letters, digits, hyphens):');
    if (raw == null) return;
    const name = raw.trim();
    if (!name) return;
    try {
      const r = await fetch('/api/sims', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name })
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body.error || ('HTTP ' + r.status));
    } catch (e) {
      window.alert(e.message);
      return;
    }
    await refreshList();
    await openSim(name);
  }

  async function boot() {
    preview = Engine.createPreview({
      name: $('sim-name'), error: $('error'), params: $('params'), stage: $('stage'),
      readout: $('readout'), math: $('math'), note: $('note'), count: $('count'),
      back: $('back'), next: $('next'), play: $('play'), reset: $('reset'), seed: $('seed')
    });
    editor = makeEditor(onEdit);

    $('save').addEventListener('click', save);
    $('new-sim').addEventListener('click', newSim);
    $('pick').addEventListener('change', e => { if (e.target.value) openSim(e.target.value); });
    document.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 's' || e.key === 'S')) {
        e.preventDefault();
        save();
      }
    }, true);

    setStatus('Loading…');
    let names;
    try {
      names = await refreshList();
    } catch (e) {
      setStatus('Server not reachable');
      preview.clear('Could not reach the SimLab server. Run "node server.js" in the project folder and open the address it prints.');
      return;
    }
    if (names.length) await openSim(names[0]);
    else {
      setStatus('');
      preview.clear('No sims yet. Click "New sim" to create one from the starter template.');
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
