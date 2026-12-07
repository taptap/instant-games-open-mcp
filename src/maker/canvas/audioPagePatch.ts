/*
 * Isolated local-only audio & voice workbench patch for Maker Canvas.
 *
 * All UI entries and runtime controllers are gated by `canvasFeatureEnabled(host, 'audio')`
 * (opt-in `true`, set only by the local host). Web hosts never see any audio UI or behavior changes.
 */

function replaceOnceAudio(page: string, search: string, replacement: string): string {
  const first = page.indexOf(search);
  if (first < 0 || page.indexOf(search, first + search.length) >= 0) {
    throw new Error('Canvas audio patch is out of sync: ' + search.slice(0, 96));
  }
  return page.slice(0, first) + replacement + page.slice(first + search.length);
}

const AUDIO_STYLES = `<style id="maker-audio-styles">
.card.audio, .card.voice {
  padding: 0;
  display: flex;
  flex-direction: column;
  background: var(--maker-card-bg, #161b26);
  border: 1px solid rgba(148, 163, 184, 0.28);
  color: var(--maker-text, #f1f5f9);
  overflow: visible;
}
.card.audio.audio-cat-sfx { border-color: rgba(245, 158, 11, 0.52); }
.card.audio.audio-cat-voice { border-color: rgba(59, 130, 246, 0.52); }
.card.audio.audio-cat-bgm { border-color: rgba(168, 85, 247, 0.52); }
.card.audio.audio-cat-scene { border-color: rgba(6, 182, 212, 0.52); }
.card.audio.audio-cat-stem { border-color: rgba(16, 185, 129, 0.52); }
.card.voice { border-color: rgba(59, 130, 246, 0.55); }
.card.audio.audio-stem-muted { opacity: 0.48; }
.card.audio.audio-stem-solo { box-shadow: 0 0 0 2px #f59e0b; }

.maker-audio-body {
  padding: 8px 10px 10px;
  display: flex;
  flex-direction: column;
  gap: 7px;
  flex: 1;
  min-height: 0;
  overflow: hidden;
  font-size: 12px;
}
.maker-audio-badges {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.maker-audio-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 6px;
  line-height: 1.3;
  white-space: nowrap;
}
.maker-audio-pill.sfx { background: rgba(245, 158, 11, 0.18); color: #fbbf24; }
.maker-audio-pill.voice { background: rgba(59, 130, 246, 0.2); color: #60a5fa; }
.maker-audio-pill.bgm { background: rgba(168, 85, 247, 0.2); color: #c084fc; }
.maker-audio-pill.scene { background: rgba(6, 182, 212, 0.2); color: #22d3ee; }
.maker-audio-pill.stem { background: rgba(16, 185, 129, 0.2); color: #34d399; }
.maker-audio-pill.muted { background: rgba(148, 163, 184, 0.14); color: #94a3b8; font-weight: 600; }

.maker-audio-desc {
  margin: 0;
  font-size: 11.5px;
  color: #94a3b8;
  line-height: 1.4;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.maker-audio-segs {
  position: relative;
  height: 24px;
  display: flex;
  gap: 2px;
  width: 100%;
  border-radius: 6px;
  overflow: hidden;
  background: rgba(15, 23, 42, 0.55);
}
.maker-audio-seg {
  position: relative;
  height: 100%;
  min-width: 18px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  font-size: 10.5px;
  font-weight: 700;
  color: #f8fafc;
  cursor: pointer;
  border: 1px solid rgba(255,255,255,0.14);
  border-radius: 5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: filter 0.12s, transform 0.12s;
  box-sizing: border-box;
}
.maker-audio-seg:hover { filter: brightness(1.18); }
.maker-audio-seg.active {
  outline: 2px solid #ffffff;
  filter: brightness(1.25);
  z-index: 2;
}

.maker-audio-wave {
  position: relative;
  height: 54px;
  border-radius: 8px;
  background: #0b101b;
  border: 1px solid rgba(148, 163, 184, 0.2);
  padding: 6px 8px;
  display: flex;
  align-items: center;
  gap: 1.5px;
  cursor: pointer;
  user-select: none;
  overflow: hidden;
  flex-shrink: 0;
}
.maker-audio-bar {
  flex: 1;
  border-radius: 2px;
  background: rgba(148, 163, 184, 0.34);
  min-height: 3px;
  pointer-events: none;
}
.maker-audio-bar.played { background: linear-gradient(180deg, #fbbf24, #f97316); }
.card.audio.audio-cat-voice .maker-audio-bar.played { background: linear-gradient(180deg, #60a5fa, #2563eb); }
.card.audio.audio-cat-bgm .maker-audio-bar.played { background: linear-gradient(180deg, #c084fc, #7e22ce); }
.card.audio.audio-cat-scene .maker-audio-bar.played { background: linear-gradient(180deg, #22d3ee, #0284c7); }
.card.audio.audio-cat-stem .maker-audio-bar.played { background: linear-gradient(180deg, #34d399, #059669); }
.maker-audio-bar.trimmed { opacity: 0.18; }
.maker-audio-head {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  background: #ffffff;
  box-shadow: 0 0 8px rgba(255,255,255,0.9);
  left: 0%;
  pointer-events: none;
}
.maker-audio-trim-l, .maker-audio-trim-r {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgba(239, 68, 68, 0.22);
  pointer-events: none;
}
.maker-audio-trim-l { left: 0; border-right: 2px solid #f87171; }
.maker-audio-trim-r { right: 0; border-left: 2px solid #f87171; }
.maker-audio-time {
  position: absolute;
  right: 6px;
  bottom: 3px;
  font-size: 10px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: rgba(241, 245, 249, 0.8);
  background: rgba(11, 16, 27, 0.72);
  padding: 1px 4px;
  border-radius: 4px;
  pointer-events: none;
}

.maker-audio-karaoke {
  padding: 5px 8px;
  border-radius: 7px;
  background: rgba(11, 16, 27, 0.72);
  border: 1px solid rgba(148, 163, 184, 0.16);
  font-size: 12px;
  line-height: 1.55;
  max-height: 48px;
  overflow-y: auto;
}
.maker-audio-kchar { padding: 0 0.5px; border-radius: 3px; color: #cbd5e1; }
.maker-audio-kchar.on { background: #facc15; color: #0f172a; font-weight: 800; }
.maker-audio-kchar.done { color: #60a5fa; }

.maker-audio-controls {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
}
.maker-audio-btn {
  border: 1px solid rgba(148, 163, 184, 0.28);
  background: rgba(255, 255, 255, 0.06);
  color: #f1f5f9;
  font-size: 11px;
  font-weight: 600;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
  line-height: 1.2;
  white-space: nowrap;
}
.maker-audio-btn:hover:not(:disabled) {
  background: rgba(59, 130, 246, 0.24);
  border-color: rgba(96, 165, 250, 0.65);
}
.maker-audio-btn:disabled { opacity: 0.45; cursor: wait; }
.maker-audio-btn.primary {
  background: #d97706;
  border-color: #f59e0b;
  color: #fff;
}
.maker-audio-btn.primary:hover:not(:disabled) { background: #f59e0b; }
.maker-audio-btn.active {
  background: rgba(245, 158, 11, 0.25);
  border-color: #f59e0b;
  color: #fcd34d;
}

.maker-audio-drawer {
  background: rgba(11, 16, 27, 0.85);
  border: 1px solid rgba(148, 163, 184, 0.22);
  border-radius: 8px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.maker-audio-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #cbd5e1;
}
.maker-audio-row label { min-width: 48px; color: #94a3b8; }
.maker-audio-row input[type="range"] { flex: 1; accent-color: #f59e0b; }
.maker-audio-row input[type="text"],
.maker-audio-row input[type="number"],
.maker-audio-row select,
.maker-audio-drawer textarea {
  background: #161d2d;
  color: #f1f5f9;
  border: 1px solid rgba(148, 163, 184, 0.3);
  border-radius: 5px;
  padding: 3px 6px;
  font-size: 11px;
  font-family: inherit;
}
.maker-audio-drawer textarea {
  width: 100%;
  min-height: 56px;
  resize: vertical;
  box-sizing: border-box;
}
.maker-audio-seg-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 120px;
  overflow-y: auto;
}
.maker-audio-seg-item {
  display: grid;
  grid-template-columns: 14px 52px 52px 1fr 22px;
  gap: 4px;
  align-items: center;
}
.maker-audio-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 4px 0;
}
.maker-audio-stem-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  padding-top: 2px;
  border-top: 1px dashed rgba(148, 163, 184, 0.18);
  font-size: 11px;
  color: #cbd5e1;
}
.maker-audio-status {
  font-size: 11px;
  color: #38bdf8;
  padding: 3px 6px;
  border-radius: 5px;
  background: rgba(56, 189, 248, 0.12);
}

/* Keep the segment ruler aligned with source time, including silent gaps. */
.maker-audio-segs{flex:none;height:26px}
.maker-audio-seg{position:absolute;top:0;min-width:0;display:block;padding:0 3px;text-align:center;border-right:2px solid #161b26}
.maker-audio-count{color:#9ba9b6;font-size:11px}
.maker-audio-wave{height:42px;padding-inline:0;border-radius:5px}
.maker-audio-tools{padding-top:5px;border-top:1px solid rgba(148,163,184,.24)}
.maker-audio-clip{display:inline-flex;min-width:0;align-items:center;gap:6px;font-size:11px}
.maker-audio-clip span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.maker-audio-clip button{background:transparent;border:0;padding:1px 3px;color:inherit;font:inherit;text-decoration:underline;cursor:pointer}
.maker-audio-clip[hidden]{display:none}
.maker-audio-controls button:focus-visible,.maker-audio-seg:focus-visible{outline:2px solid #e6b15c;outline-offset:-2px}
.maker-audio-seg[aria-pressed="true"]{box-shadow:inset 0 -3px 0 #fff}
.card.audio .canvas-card-meta,.card.voice .canvas-card-meta{overflow:visible;line-height:1.4}
.card.audio .canvas-card-header,.card.voice .canvas-card-header{min-height:36px}
.maker-audio-controls{gap:6px}.maker-audio-btn{padding:5px 9px}
.maker-audio-body{gap:8px}.maker-audio-clip button{flex:none}
@media (max-height:650px) {
  .card.audio .maker-audio-body{gap:5px;padding-top:5px}
  .card.audio .maker-audio-wave{height:30px}
}
/* Light theme compatibility */
:root[data-theme="light"] .card.audio,
:root[data-theme="light"] .card.voice {
  background: #ffffff;
  color: #16202a;
}
:root[data-theme="light"] .maker-audio-wave,
:root[data-theme="light"] .maker-audio-karaoke,
:root[data-theme="light"] .maker-audio-drawer {
  background: #f1f5f9;
  color: #16202a;
}
:root[data-theme="light"] .maker-audio-btn {
  background: #ffffff;
  color: #16202a;
  border-color: #cbd5e1;
}
:root[data-theme="light"] .maker-audio-btn.primary {
  background: #d97706;
  color: #ffffff;
}
:root[data-theme="light"] .maker-audio-kchar { color: #334155; }
:root[data-theme="light"] .maker-audio-row input[type="text"],
:root[data-theme="light"] .maker-audio-row input[type="number"],
:root[data-theme="light"] .maker-audio-row select,
:root[data-theme="light"] .maker-audio-drawer textarea {
  background: #ffffff;
  color: #16202a;
  border-color: #cbd5e1;
}
</style>`;

const AUDIO_CONTROLLER_SOURCE = `
function createCanvasAudioUi(ctx) {
  const { store, current, remember, markDirty, render, setError, select, nextPlacement, world } = ctx;
  const SEG_COLORS = ['#a855f7', '#3b82f6', '#f59e0b', '#06b6d4', '#10b981', '#ec4899'];
  const uiState = {
    openPanel: {},      // nodeId -> 'trim' | 'segments' | 'generate' | null
    busy: {},           // nodeId -> status text
    stemMuted: {},      // nodeId -> boolean
    presetVoices: null,
    syncActive: null,   // { audioEl, videoEl, timer }
    mixActive: null,    // { els: HTMLAudioElement[] }
  };
  const liveAudios = new Map(); // nodeId -> { audio: HTMLAudioElement, updateUi: () => void }

  function stopAllAudio(exceptId) {
    if (uiState.syncActive) {
      const session = uiState.syncActive;
      uiState.syncActive = null;
      session.controller.abort();
      clearTimeout(session.timer);
      session.audioEl.pause();
      if (session.videoEl) { session.videoEl.pause(); session.videoEl.muted = session.muted; }
      const button = liveAudios.get(session.nodeId)?.syncButton;
      if (button) button.textContent = '音画同播';
    }
    if (uiState.mixActive) {
      uiState.mixActive.els.forEach(function (a) { try { a.pause(); a.currentTime = 0; } catch (_) {} });
      uiState.mixActive = null;
    }
    liveAudios.forEach(function (entry, id) {
      if (id !== exceptId) {
        try { entry.audio.pause(); } catch (_) {}
        try { entry.updateUi(); } catch (_) {}
      }
    });
  }

  function formatSec(sec) {
    const v = Math.max(0, Number(sec) || 0);
    return v.toFixed(1) + 's';
  }

  function stopDrag(el) {
    el.addEventListener('pointerdown', function (e) { e.stopPropagation(); });
    el.addEventListener('mousedown', function (e) { e.stopPropagation(); });
  }

  function findNode(id) {
    const doc = current();
    return doc ? doc.nodes.find(function (n) { return n.id === id; }) : null;
  }

  function connectedSources(nodeId) {
    const doc = current();
    if (!doc) return [];
    return doc.edges
      .filter(function (e) { return e.to === nodeId; })
      .map(function (e) { return doc.nodes.find(function (n) { return n.id === e.from; }); })
      .filter(Boolean);
  }

  function addAudioNode(opts) {
    const doc = current();
    if (!doc) return null;
    remember();
    const pos = opts.pos || nextPlacement('audio');
    const id = crypto.randomUUID();
    const node = {
      id: id,
      type: 'audio',
      x: pos.x,
      y: pos.y,
      width: opts.width || 380,
      height: opts.height || 240,
      title: opts.title || '音频卡片',
      ...(opts.sectionId ? { sectionId: opts.sectionId } : {}),
      ...(opts.assetPath ? { assetPath: opts.assetPath } : {}),
      audioInfo: Object.assign(
        { category: 'sfx', duration: 0, mode: 'timeline' },
        opts.audioInfo || {}
      ),
    };
    doc.nodes.push(node);
    if (opts.edgeFrom) {
      doc.edges.push({
        id: crypto.randomUUID(),
        from: opts.edgeFrom,
        to: id,
        kind: opts.edgeKind || 'audio-source',
      });
    }
    if (!opts.assetPath) uiState.openPanel[id] = 'generate';
    if (opts.select !== false) select([id]);
    markDirty({ immediate: true });
    render();
    return node;
  }

  function addVoiceNode(opts) {
    const doc = current();
    if (!doc) return null;
    remember();
    const pos = opts.pos || nextPlacement('image');
    const id = crypto.randomUUID();
    const node = {
      id: id,
      type: 'voice',
      x: pos.x,
      y: pos.y,
      width: opts.width || 310,
      height: opts.height || 210,
      title: opts.title || '角色音色卡',
      ...(opts.sectionId ? { sectionId: opts.sectionId } : {}),
      ...(opts.assetPath ? { assetPath: opts.assetPath } : {}),
      voiceInfo: Object.assign(
        {
          name: opts.title || '清亮女主 · VV',
          source: 'preset',
          voiceUri: 'speaker://zh_female_vv_uranus_bigtts',
          description: '预置精品音色（零槽位占用），拖线连到音频卡即可复用声线',
        },
        opts.voiceInfo || {}
      ),
    };
    doc.nodes.push(node);
    if (opts.edgeFrom) {
      doc.edges.push({
        id: crypto.randomUUID(),
        from: opts.edgeFrom,
        to: id,
        kind: 'voice-ref',
      });
    }
    if (opts.select !== false) select([id]);
    markDirty({ immediate: true });
    render();
    return node;
  }

  async function runAnalyzeSegments(nodeId) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !node.assetPath || !store.audioAction) return;
    uiState.busy[nodeId] = '正在解析音频分段…';
    render();
    try {
      const info = node.audioInfo || { category: 'sfx', duration: 0 };
      const res = await store.audioAction(doc.id, 'analyze-segments', {
        assetPath: node.assetPath,
        title: node.title,
        semantic: true,
        prompt: info.prompt || info.description || '',
        srt: info.srt || '',
        category: info.category || 'sfx',
      });
      if (current()?.id !== doc.id) return;
      const live = findNode(nodeId);
      if (live && live.assetPath === node.assetPath) {
        if (res.probe?.probeWarning && !res.probe.peaks.length) {
          setError(res.probe.probeWarning);
          return;
        }
        remember();
        live.audioInfo = Object.assign({}, live.audioInfo || { category: 'sfx', duration: 0 }, {
          duration: res.probe && res.probe.duration ? res.probe.duration : (live.audioInfo && live.audioInfo.duration) || 0,
          probeWarning: res.probe?.probeWarning,
          sampleRate: res.probe && res.probe.sampleRate,
          lufs: res.probe && res.probe.lufs,
          peaks: (res.probe && res.probe.peaks) || (live.audioInfo && live.audioInfo.peaks),
          segments: res.segments || [],
        });
        markDirty();
        setError(res.source ? '分段已更新 · ' + res.source : '未检测到可用分段。');
      }
    } catch (err) {
      setError('分段失败：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function paidAudioAction(doc,node,operation,payload,description,lookupOnly) {
    const { record } = await store.audioAction(doc.id,'request-status',{nodeId:node.id,operation});
    if (current()?.id !== doc.id || !findNode(node.id)) return null;
    if (record?.status === 'ready') {
      const prior = record.result;
      const active = current();
      const applied = operation === 'generate' ? findNode(node.id)?.assetPath === prior.relativePath && (!prior.videoRelativePath || active.nodes.some(n => n.assetPath === prior.videoRelativePath)) : prior.stems?.every(stem => active.nodes.some(n => n.assetPath === stem.relativePath));
      if (!applied) return prior;
    }
    if (lookupOnly) { setError(record?.status === 'unconfirmed' ? '原请求仍在执行或结果待核对。稍后可再取回，也可核对方舟用量。' : record?.status === 'ready' ? '该结果已在当前画布中。' : '这张卡还没有可取回的结果。'); return null; }
    const caution = record?.status === 'unconfirmed' ? '上一次请求尚未确认。请先核对方舟用量及产物。再次提交可能重复计费。' : '';
    if (!window.confirm([caution, description,'将使用已配置的方舟 Key，按供应商规则计费。确认提交？'].filter(Boolean).join('\\n'))) return null;
    try { return await store.audioAction(doc.id,operation,Object.assign({},payload,{nodeId:node.id,previousId:record?.id || null})); }
    catch(error) { throw new Error((error.message || '连接中断') + '。再次操作会先检查原卡片的本地结果。'); }
  }

  async function runGenerateAudio(nodeId, params) {
    let doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !store.audioAction || uiState.busy[nodeId]) return;
    uiState.busy[nodeId] = '正在调用 Seed Audio 1.5 生成…';
    setError('');
    render();
    try {
      const sources = connectedSources(nodeId);
      const voiceRefs = sources
        .filter(function (s) { return s.type === 'voice' && (s.voiceInfo || s.assetPath); })
        .map(function (s) {
          return {
            name: s.title,
            uri: s.voiceInfo && s.voiceInfo.voiceUri && (s.voiceInfo.voiceUri.startsWith('file://') || s.voiceInfo.voiceUri.startsWith('speaker://'))
              ? s.voiceInfo.voiceUri
              : undefined,
            assetPath: s.assetPath,
          };
        });
      const imgSource = sources.find(function (s) { return s.type === 'image' && s.assetPath; });
      const vidSource = sources.find(function (s) { return s.type === 'video-source' && s.assetPath; });

      let mode = params.mode || (vidSource ? 'tav2a' : imgSource ? 'ti2a' : 'timeline');
      const res = await paidAudioAction(doc, node, 'generate', {
        mode: mode,
        prompt: params.prompt,
        voiceRefs: voiceRefs,
        imageAssetPath: imgSource ? imgSource.assetPath : undefined,
        videoAssetPath: vidSource ? vidSource.assetPath : undefined,
        targetLanguage: params.targetLanguage || 'en',
        includeSubtitles: mode !== 'ti2a',
        category: params.category || (mode === 'voice' ? 'voice' : mode === 'ti2a' ? 'sfx' : 'scene'),
      }, '发送生成描述' + (sources.length ? '及关联素材（' + sources.map(s=>s.title).join('、') + '）' : '') + '到方舟。',params.lookupOnly);
      if (!res || current()?.id !== doc.id) return;
      doc = current();
      if (res.draft) { params = res.draft; mode = params.mode; }
      const live = findNode(nodeId);
      if (live) {
        remember();
        live.assetPath = res.relativePath;
        live.audioInfo = Object.assign({}, live.audioInfo || {}, {
          category: params.category || (mode === 'voice' ? 'voice' : mode === 'ti2a' ? 'sfx' : 'scene'),
          duration: res.duration || 0,
          sampleRate: res.sampleRate,
          lufs: res.lufs,
          probeWarning: res.probeWarning,
          peaks: res.peaks,
          prompt: params.prompt,
          model: res.model || 'doubao-seed-audio-1-5-261128',
          mode: mode,
          srt: res.srt,
          sourceSrt: res.sourceSrt,
          words: res.words,
          segments: res.segments || [],
          targetLanguage: mode === 'dubbing' ? (params.targetLanguage || 'en') : undefined,
        });
        if (res.videoRelativePath && !doc.nodes.some(n => n.assetPath === res.videoRelativePath)) {
          const vidNodeId = crypto.randomUUID();
          doc.nodes.push({
            id: vidNodeId,
            type: 'video-source',
            x: live.x + live.width + 48,
            y: live.y,
            width: 340,
            height: 230,
            title: (mode === 'dubbing' ? '翻配成品视频 (' + (params.targetLanguage || 'en') + ')' : '配声成品视频'),
            assetPath: res.videoRelativePath,
            videoInfo: { duration: res.duration || 10, width: 1280, height: 720 },
          });
          doc.edges.push({
            id: crypto.randomUUID(),
            from: live.id,
            to: vidNodeId,
            kind: 'audio-sync',
          });
        }
        uiState.openPanel[nodeId] = null;
        markDirty({ immediate: true });
      }
    } catch (err) {
      setError('音频生成：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function runSeparateStems(nodeId,lookupOnly) {
    let doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !node.assetPath || !store.audioAction) return;
    const dur = (node.audioInfo && node.audioInfo.duration) || 15;
    if (uiState.busy[nodeId]) return;
    uiState.busy[nodeId] = '正在执行 1.5 原生分轨（约 30s）…';
    render();
    try {
      const res = await paidAudioAction(doc,node,'separate',{assetPath:node.assetPath},'将上传「' + node.title + '」并拆分人声、音效和配乐，费用按输出各轨累计。',lookupOnly);
      if (!res || current()?.id !== doc.id) return;
      doc = current();
      const stems = (res.stems || []).filter(stem => !doc.nodes.some(n => n.assetPath === stem.relativePath));
      if (!stems.length) throw new Error('未返回独立音轨');
      if (current()?.id !== doc.id) return;
      const live = findNode(nodeId);
      if (!live) return;
      remember();
      const groupId = crypto.randomUUID();
      const baseX = live.x + live.width + 80;
      const baseY = live.y - 20;
      const stemW = 340;
      const stemH = 200;
      const cols = 2;
      const rows = Math.ceil(stems.length / cols);
      doc.nodes.push({
        id: groupId,
        type: 'section',
        x: baseX - 24,
        y: baseY - 54,
        width: cols * stemW + (cols - 1) * 24 + 48,
        height: rows * stemH + (rows - 1) * 20 + 78,
        title: '🎛️ 分轨混音台 · ' + live.title,
      });
      const createdIds = [groupId];
      stems.forEach(function (stem, idx) {
        const sid = crypto.randomUUID();
        const col = idx % cols;
        const row = Math.floor(idx / cols);
        const typeLabel = stem.stemType === 'speaker' ? '人声轨' : stem.stemType === 'bgm' ? '音乐轨' : '音效轨';
        doc.nodes.push({
          id: sid,
          type: 'audio',
          sectionId: groupId,
          x: baseX + col * (stemW + 24),
          y: baseY + row * (stemH + 20),
          width: stemW,
          height: stemH,
          title: '轨' + (idx + 1) + ' · ' + typeLabel,
          assetPath: stem.relativePath,
          audioInfo: {
            category: 'stem',
            stemType: stem.stemType,
            sourceAudioId: live.id,
            description: stem.description,
            duration: stem.duration || dur,
            sampleRate: stem.sampleRate,
            lufs: stem.lufs,
            probeWarning: stem.probeWarning,
            peaks: stem.peaks,
            model: res.model,
            mode: 'separate',
          },
        });
        doc.edges.push({
          id: crypto.randomUUID(),
          from: live.id,
          to: sid,
          kind: 'audio-stem',
        });
        createdIds.push(sid);
      });
      select([groupId]);
      markDirty({ immediate: true });
    } catch (err) {
      setError('音频分轨：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function runApplyEdit(nodeId, asNewCard, normalizeLufs, clip) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !node.assetPath || !store.audioAction || uiState.busy[nodeId]) return;
    uiState.busy[nodeId] = '正在应用裁切与调音…';
    render();
    try {
      const info = node.audioInfo || { category: 'sfx', duration: 0 };
      const edit = Object.assign({}, info.edit || {}, normalizeLufs ? { normalizeLufs: true } : {});
      if (clip) Object.assign(edit, {trimStart: clip.start, trimEnd: clip.end});
      const res = await store.audioAction(doc.id, 'apply-edit', {
        assetPath: node.assetPath,
        edit: edit,
        segments: info.segments || [], words: info.words, srt: info.srt, sourceSrt: info.sourceSrt,
      });
      if (current()?.id !== doc.id) return;
      const live = findNode(nodeId);
      if (!live) return;
      if (asNewCard) {
        let x = live.x + live.width + 32;
        const others = doc.nodes.filter(n => n.type !== 'section' && n.y < live.y + 240 && n.y + n.height > live.y);
        for (const n of others.sort((a,b) => a.x-b.x)) if (x < n.x+n.width+16 && x+380+16 > n.x) x = n.x+n.width+32;
        addAudioNode({
          title: clip ? clip.label : live.title + ' · 裁切',
          assetPath: res.relativePath,
          pos: { x: x, y: live.y },
          edgeFrom: live.id,
          edgeKind: 'audio-source',
          audioInfo: {
            category: info.category || 'sfx',
            duration: res.duration,
            sampleRate: res.sampleRate,
            lufs: res.lufs,
            probeWarning: res.probeWarning,
            peaks: res.peaks,
            description: info.description,
            prompt: info.prompt,
            segments: res.segments || [], words: res.words, srt: res.srt, sourceSrt: res.sourceSrt,
            edit: { loop: Boolean(info.edit && info.edit.loop) },
          },
        });
      } else {
        remember();
        live.assetPath = res.relativePath;
        live.audioInfo = Object.assign({}, info, {
          duration: res.duration,
          sampleRate: res.sampleRate,
          lufs: res.lufs,
          probeWarning: res.probeWarning,
          peaks: res.peaks,
          segments: res.segments || [], words: res.words, srt: res.srt, sourceSrt: res.sourceSrt,
          edit: { loop: Boolean(info.edit && info.edit.loop), syncOffsetMs: info.edit?.syncOffsetMs },
        });
        uiState.openPanel[nodeId] = null;
        markDirty({ immediate: true });
      }
    } catch (err) {
      setError('裁切应用失败：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function runExportNodes(nodesToExport, normalizeLufs) {
    const doc = current();
    if (!doc || !store.audioAction) return;
    const items = nodesToExport
      .filter(function (n) { return n.type === 'audio' && n.assetPath; })
      .map(function (n) {
        const info = n.audioInfo || {};
        return {
          title: n.title,
          assetPath: n.assetPath,
          category: info.category || 'sfx',
          edit: info.edit,
          segments: info.segments,
          srt: info.srt,
          words: info.words,
        };
      });
    if (!items.length) { setError('所选卡片没有可导出的音频。'); return; }
    try {
      setError('正在导出 ' + items.length + ' 条音频到项目 assets/audio/ …');
      const res = await store.audioAction(doc.id, 'export', {
        items: items,
        normalizeLufs: Boolean(normalizeLufs),
      });
      const paths = res.exported.map(item => item.relativePath.slice('assets/'.length));
      setError('已导出至项目 assets/，游戏资源路径：' + paths.join('、'));
    } catch (err) {
      setError('导出失败：' + (err && err.message ? err.message : String(err)));
    }
  }

  function videoPartner(node) {
    for (const edge of current().edges) {
      if (!['audio-sync','audio-source'].includes(edge.kind)) continue;
      const id = edge.to === node.id ? edge.from : edge.from === node.id ? edge.to : null;
      if (!id) continue;
      const partner = findNode(id);
      if (partner?.type === 'video-source' && partner.assetPath) return partner;
    }
    return null;
  }

  function startSyncPlay(visualNode, audioNode) {
    stopAllAudio();
    if (!audioNode?.assetPath) return;
    const visualCard = world.querySelector('.card[data-id="' + CSS.escape(visualNode.id) + '"]');
    const videoEl = visualCard?.querySelector('video');
    if (!videoEl) { setError('请选用含视频素材的卡片进行音画同播。'); return; }
    const audioEl = new Audio(store.mediaUrl(audioNode.assetPath));
    const edit = audioNode.audioInfo?.edit || {};
    audioEl.volume = Math.min(1, Math.pow(10,(edit.gainDb || 0)/20));
    audioEl.playbackRate = edit.speed || 1;
    const offset = edit.syncOffsetMs || 0;
    const controller = new AbortController();
    const session = {nodeId:audioNode.id, audioEl, videoEl, muted:videoEl.muted, timer:0, controller};
    uiState.syncActive = session;
    const button = liveAudios.get(audioNode.id)?.syncButton;
    if (button) button.textContent = '停止同播';
    videoEl.muted = true;
    videoEl.currentTime = 0;
    audioEl.currentTime = edit.trimStart || 0;
    const stop = () => { if (uiState.syncActive === session) stopAllAudio(); };
    const failed = () => { if (uiState.syncActive === session) { stop(); setError('同播未能启动，请确认两份素材可播放后重试。'); } };
    const options = {signal:controller.signal};
    for (const el of [audioEl,videoEl]) { el.addEventListener('error',failed,options); el.addEventListener('ended',stop,options); }
    audioEl.addEventListener('timeupdate',()=>{ if (edit.trimEnd && audioEl.currentTime >= edit.trimEnd) stop(); },options);
    const start = () => {
      if (uiState.syncActive !== session || audioEl.readyState < 3 || videoEl.readyState < 3 || session.started) return;
      session.started = true;
      clearTimeout(session.timer);
      const first = offset >= 0 ? videoEl : audioEl;
      const second = offset >= 0 ? audioEl : videoEl;
      first.play().then(()=>{
        if (uiState.syncActive === session) session.timer = setTimeout(()=>{ void second.play().catch(failed); },Math.abs(offset));
      }).catch(failed);
    };
    for (const el of [audioEl,videoEl]) { el.addEventListener('canplay',start,options); el.preload='auto'; }
    session.timer = setTimeout(failed,15000);
    start();
  }

  function startMixPlay(audioNodes) {
    stopAllAudio();
    const els = [];
    audioNodes.forEach(function (n) {
      if (!n.assetPath) return;
      const a = new Audio(store.mediaUrl(n.assetPath));
      a.muted = Boolean(uiState.stemMuted[n.id]);
      a.dataset.nodeId = n.id;
      const edit = (n.audioInfo && n.audioInfo.edit) || {};
      a.volume = Math.min(1, Math.max(0.05, Math.pow(10, (edit.gainDb || 0) / 20)));
      els.push(a);
    });
    if (!els.length) return;
    uiState.mixActive = { els: els };
    els.forEach(function (a) { a.currentTime = 0; void a.play().catch(function () {}); });
  }

  function syncLiveMixMutes() {
    if (!uiState.mixActive) return;
    uiState.mixActive.els.forEach(function (a) {
      a.muted = Boolean(uiState.stemMuted[a.dataset.nodeId]);
    });
  }

  function renderAudioCard(card, node) {
    card.querySelector('.canvas-card-content')?.remove();
    const info = node.audioInfo || { category: 'sfx', duration: 0 };
    const cat = info.category || 'sfx';
    card.classList.add('audio-cat-' + cat);
    if (cat === 'stem') {
      card.classList.toggle('audio-stem-muted', Boolean(uiState.stemMuted[node.id]));
    }
    if (node.assetPath && uiState.openPanel[node.id] === 'generate') delete uiState.openPanel[node.id];
    if (uiState.openPanel[node.id] || !node.assetPath) {
      card.style.height = 'auto';
      card.style.minHeight = node.height + 'px';
      if (uiState.openPanel[node.id]) card.style.zIndex = '25';
    }

    const body = document.createElement('div');
    body.className = 'maker-audio-body';
    card.append(body);

    // Top pills
    const badges = document.createElement('div');
    badges.className = 'maker-audio-badges';
    const catNames = { sfx: '音效', voice: '对白', bgm: '配乐', scene: '场景', stem: '分轨' };
    const pill = document.createElement('span');
    pill.className = 'maker-audio-pill ' + cat;
    const parentEdge = current().edges.find(edge => edge.to === node.id && edge.kind === 'audio-source' && findNode(edge.from)?.type === 'audio');
    pill.textContent = parentEdge ? '截取片段' : catNames[cat] || cat.toUpperCase();
    if (parentEdge) pill.title = '来源：' + findNode(parentEdge.from).title;
    badges.append(pill);

    if (info.segments?.length) {
      const count = document.createElement('span'); count.className = 'maker-audio-count';
      count.textContent = info.segments.length + ' 段'; badges.append(count);
    }
    if (info.duration) { const duration = document.createElement('span'); duration.className='maker-audio-count'; duration.textContent=formatSec(info.duration); badges.append(duration); }
    if (info.model || info.description) badges.title = [info.model, info.description].filter(Boolean).join(' · ');
    if (info.targetLanguage) {
      const lang = document.createElement('span');
      lang.className = 'maker-audio-pill voice';
      lang.textContent = '🌍 ' + info.targetLanguage.toUpperCase();
      badges.append(lang);
    }
    const meta = card.querySelector('.canvas-card-meta');
    if (meta) { meta.replaceChildren(badges); meta.title = info.model || ''; } else body.append(badges);

    if (canvasUploadingCards.has(node.id)) return;
    if (uiState.busy[node.id]) {
      const st = document.createElement('div');
      st.className = 'maker-audio-status';
      st.textContent = '⏳ ' + uiState.busy[node.id];
      body.append(st);
    }

    if (!node.assetPath && (info.description || info.prompt)) {
      const desc = document.createElement('p');
      desc.className = 'maker-audio-desc';
      desc.textContent = info.description || info.prompt;
      desc.title = info.description || info.prompt;
      body.append(desc);
    }

    // If audio exists: render Timeline Segments + Real Waveform + Karaoke + Controls
    if (node.assetPath) {
      const dur = Math.max(0.1, Number(info.duration) || 1);
      const edit = info.edit || {};
      let trimStart = Math.max(0, Math.min(dur - 0.1, Number(edit.trimStart || 0)));
      let trimEnd = edit.trimEnd && edit.trimEnd > trimStart ? Math.min(dur, edit.trimEnd) : dur;

      if (info.probeWarning) {
        const warning = document.createElement('div');
        warning.className = 'maker-audio-status';
        warning.textContent = info.probeWarning;
        body.append(warning);
      }

      // Setup audio element
      let entry = liveAudios.get(node.id);
      const srcUrl = store.mediaUrl(node.assetPath);
      if (!entry || entry.assetPath !== node.assetPath) {
        if (entry) { entry.audio.pause(); clearTimeout(entry.boundaryTimer); }
        const audio = new Audio(srcUrl);
        audio.preload = 'metadata';
        entry = { audio: audio, assetPath: node.assetPath, updateUi: function () {} };
        liveAudios.set(node.id, entry);
      }
      const audioEl = entry.audio;
      audioEl.loop = false;
      audioEl.volume = Math.min(1, Math.max(0.05, Math.pow(10, (edit.gainDb || 0) / 20)));
      audioEl.playbackRate = Math.max(0.5, Math.min(2, Number(edit.speed || 1)));

      // 1. Visual Timeline Segments Strip
      const segments = Array.isArray(info.segments) ? info.segments : [];
      function selectedClip() {
        const segment = segments.find(item => item.id === entry.selectedSegmentId);
        if (!segment) return null;
        const start = Math.max(trimStart, segment.start);
        const end = Math.min(trimEnd, segment.end);
        return end > start ? { id:segment.id, label:segment.label, start, end } : null;
      }
      let clip = selectedClip();
      if (entry.selectedSegmentId && !clip) { entry.selectedSegmentId = null; audioEl.pause(); }
      const segDomList = [];
      if (segments.length) {
        const segBar = document.createElement('div');
        segBar.className = 'maker-audio-segs';
        stopDrag(segBar);
        segments.forEach(function (seg, idx) {
          const segBtn = document.createElement('button');
          segBtn.type = 'button';
          segBtn.className = 'maker-audio-seg';
          segBtn.style.left = (100 * Math.max(0, seg.start) / dur) + '%';
          segBtn.style.width = (100 * Math.max(0, Math.min(dur, seg.end) - seg.start) / dur) + '%';
          segBtn.style.backgroundColor = seg.color || SEG_COLORS[idx % SEG_COLORS.length];
          segBtn.textContent = seg.label;
          segBtn.title = seg.label + ' · ' + formatSec(seg.start) + ' – ' + formatSec(seg.end);
          segBtn.setAttribute('aria-label','试听' + segBtn.title);
          segBtn.onclick = function (e) {
            e.stopPropagation();
            if (seg.end <= trimStart || seg.start >= trimEnd || seg.end <= seg.start) { setError('该分段在当前裁切范围之外。'); return; }
            entry.selectedSegmentId = seg.id;
            clip = selectedClip();
            playFrom(clip.start);
          };
          segBar.append(segBtn);
          segDomList.push({ el: segBtn, seg: seg });
        });
        body.append(segBar);
      }

      // 2. Interactive Real Waveform
      const wave = document.createElement('div');
      wave.className = 'maker-audio-wave';
      wave.title = '点击波形，从该位置试听';
      stopDrag(wave);
      const peaks = Array.isArray(info.peaks) && info.peaks.length
        ? info.peaks
        : [];
      if (!peaks.length) wave.textContent = '暂无波形数据';
      const barEls = [];
      peaks.forEach(function (p, idx) {
        const bar = document.createElement('div');
        bar.className = 'maker-audio-bar';
        bar.style.height = Math.max(10, Math.round(Math.min(1, p) * 100)) + '%';
        const frac = idx / peaks.length;
        if (frac < trimStart / dur || frac > trimEnd / dur) bar.classList.add('trimmed');
        wave.append(bar);
        barEls.push(bar);
      });
      const shadeL = document.createElement('div');
      shadeL.className = 'maker-audio-trim-l';
      shadeL.style.width = ((trimStart / dur) * 100).toFixed(1) + '%';
      const shadeR = document.createElement('div');
      shadeR.className = 'maker-audio-trim-r';
      shadeR.style.width = (((dur - trimEnd) / dur) * 100).toFixed(1) + '%';
      const head = document.createElement('div');
      head.className = 'maker-audio-head';
      const timeLabel = document.createElement('span');
      timeLabel.className = 'maker-audio-time';
      timeLabel.textContent = formatSec(0) + ' / ' + formatSec(dur);
      wave.append(shadeL, shadeR, head, timeLabel);

      wave.addEventListener('click', function (e) {
        e.stopPropagation();
        const rect = wave.getBoundingClientRect();
        const frac = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
        entry.selectedSegmentId = null;
        clip = null;
        playFrom(Math.min(trimEnd, Math.max(trimStart, frac * dur)));
      });
      body.append(wave);

      // 3. Word-level Karaoke Subtitles (when JSONL words or SRT exist)
      const kSpans = [];
      if (Array.isArray(info.words) && info.words.length) {
        const kBox = document.createElement('div');
        kBox.className = 'maker-audio-karaoke';
        stopDrag(kBox);
        info.words.forEach(function (w) {
          const sp = document.createElement('span');
          sp.className = 'maker-audio-kchar';
          sp.textContent = w.char;
          kBox.append(sp);
          kSpans.push({ el: sp, s: w.start, e: w.end });
        });
        body.append(kBox);
      } else if (info.srt) {
        const srtPreview = document.createElement('div');
        srtPreview.className = 'maker-audio-karaoke';
        stopDrag(srtPreview);
        const cleanText = info.srt
          .split(/\\r?\\n/)
          .filter(function (l) { return l.trim() && !/^\\d+$/.test(l.trim()) && !l.includes('-->'); })
          .join(' ');
        srtPreview.textContent = cleanText;
        body.append(srtPreview);
      }

      // 4. Primary Controls
      const controls = document.createElement('div');
      controls.className = 'maker-audio-controls';
      stopDrag(controls);

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'maker-audio-btn primary';
      playBtn.textContent = audioEl.paused ? '▶ 播放' : '⏸ 暂停';
      playBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (!audioEl.paused) {
          audioEl.pause();
          entry.updateUi();
          return;
        }
        const start = clip ? clip.start : trimStart;
        const end = clip ? clip.end : trimEnd;
        const time = audioEl.currentTime;
        playFrom(audioEl.ended || time < start || time >= end - 0.012 ? start : time);
      });

      const loopBtn = document.createElement('button');
      loopBtn.type = 'button';
      loopBtn.className = 'maker-audio-btn' + (edit.loop ? ' active' : '');
      loopBtn.textContent = '循环'; loopBtn.setAttribute('aria-pressed', String(Boolean(edit.loop)));
      loopBtn.title = '切换循环试听';
      loopBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        remember();
        const latest = node.audioInfo || info;
        node.audioInfo = Object.assign({}, latest, { edit: Object.assign({}, latest.edit, {loop: !latest.edit?.loop}) });
        markDirty();
        render();
      });

      const segBtn = document.createElement('button');
      segBtn.type = 'button';
      segBtn.className = 'maker-audio-btn' + (uiState.openPanel[node.id] === 'segments' ? ' active' : '');
      segBtn.textContent = '编辑分段';
      segBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        uiState.openPanel[node.id] = uiState.openPanel[node.id] === 'segments' ? 'tools' : 'segments'; render();
      });

      const trimBtn = document.createElement('button');
      trimBtn.type = 'button';
      trimBtn.className = 'maker-audio-btn' + (uiState.openPanel[node.id] === 'trim' ? ' active' : '');
      trimBtn.textContent = '裁切与调音';
      trimBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        uiState.openPanel[node.id] = uiState.openPanel[node.id] === 'trim' ? null : 'trim';
        render();
      });

      const sepBtn = document.createElement('button');
      sepBtn.type = 'button';
      sepBtn.className = 'maker-audio-btn';
      sepBtn.textContent = 'AI 分轨';
      sepBtn.title = 'Seed Audio 1.5 原生拆成独立人声/音效/BGM轨';
      sepBtn.disabled = Boolean(uiState.busy[node.id]);
      sepBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        void runSeparateStems(node.id);
      });

      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'maker-audio-btn';
      expBtn.textContent = (edit.trimStart > 0 || (edit.trimEnd > 0 && edit.trimEnd < dur)) ? '导出裁区' : parentEdge ? '导出片段' : '导出整条';
      expBtn.title = '导出到项目 assets/audio/（带字幕与分段清单）';
      expBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        void runExportNodes([node], false);
      });

      function playFrom(time) {
        stopAllAudio(node.id);
        if (audioEl.currentTime !== time) audioEl.currentTime = time;
        void audioEl.play().catch(function (err) { if (err.name !== 'AbortError') setError('无法试听，请重新载入素材。'); });
        entry.updateUi();
      }
      const toolsBtn = document.createElement('button');
      toolsBtn.type = 'button'; toolsBtn.className = 'maker-audio-btn'; toolsBtn.textContent = '编辑';
      toolsBtn.setAttribute('aria-expanded',String(Boolean(uiState.openPanel[node.id])));
      toolsBtn.onclick = e => { e.stopPropagation(); uiState.openPanel[node.id] = uiState.openPanel[node.id] ? null : 'tools'; render(); };
      controls.append(playBtn, loopBtn);
      const linkedVideo = videoPartner(node);
      if (linkedVideo) {
        const sync = document.createElement('button'); sync.type = 'button'; sync.className = 'maker-audio-btn';
        sync.textContent = '音画同播'; sync.title = linkedVideo.title;
        sync.onclick = e => { e.stopPropagation(); if (uiState.syncActive?.nodeId === node.id) stopAllAudio(); else startSyncPlay(linkedVideo,node); };
        entry.syncButton = sync;
        if (uiState.syncActive?.nodeId === node.id) sync.textContent = '停止同播';
        controls.append(sync);
      }
      controls.append(toolsBtn, expBtn); body.append(controls);
      const clipRow = document.createElement('span'); clipRow.className = 'maker-audio-clip'; stopDrag(clipRow);
      const clipLabel = document.createElement('span');
      const full = document.createElement('button'); full.type = 'button'; full.textContent = '听全段';
      full.title = '退出选段，从起裁点试听';
      full.onclick = e => { e.stopPropagation(); entry.selectedSegmentId = null; clip = null; playFrom(trimStart); };
      const extract = document.createElement('button'); extract.type = 'button'; extract.className = 'maker-audio-btn'; extract.textContent = '截为新卡';
      extract.onclick = e => { e.stopPropagation(); if (clip) void runApplyEdit(node.id,true,false,clip); };
      controls.insertBefore(extract,loopBtn);
      const summaryFields = Array.from(badges.querySelectorAll('.maker-audio-count'));
      clipRow.append(clipLabel,full); badges.append(clipRow);
      if (uiState.openPanel[node.id]) {
        const tools = document.createElement('div'); tools.className = 'maker-audio-controls maker-audio-tools'; stopDrag(tools);
        if (cat !== 'stem') {
          const usage = document.createElement('select'); usage.setAttribute('aria-label','导出分类'); usage.title='导出分类';
          for (const value of ['sfx','voice','bgm','scene']) { const opt=document.createElement('option'); opt.value=value; opt.textContent=catNames[value]; usage.append(opt); }
          usage.value=cat; usage.onchange=()=>{remember();node.audioInfo=Object.assign({},node.audioInfo,{category:usage.value});markDirty();render();}; tools.append(usage);
        }
        tools.append(trimBtn,segBtn);
        if (['timeline','voice','ti2a','tav2a','dubbing'].includes(info.mode)) {
          const recover = document.createElement('button'); recover.type='button'; recover.className='maker-audio-btn'; recover.textContent='取回上次生成';
          recover.onclick=e=>{e.stopPropagation();void runGenerateAudio(node.id,{lookupOnly:true});}; tools.append(recover);
        }
        if (cat !== 'stem') {
          const recover = document.createElement('button'); recover.type='button'; recover.className='maker-audio-btn'; recover.textContent='取回上次分轨';
          recover.onclick=e=>{e.stopPropagation();void runSeparateStems(node.id,true);}; tools.append(sepBtn,recover);
        }
        body.append(tools);
        if (linkedVideo) {
          const label = document.createElement('label'); label.className='maker-audio-row'; stopDrag(label);
          const offset = document.createElement('input'); offset.type='range'; offset.min='-1000'; offset.max='1000'; offset.step='10'; offset.value=String(edit.syncOffsetMs || 0);
          offset.setAttribute('aria-label','音画偏移'); const value = document.createElement('span');
          const show = ()=>{ const n=Number(offset.value); value.textContent=n===0?'同步':(n>0?'晚 ':'早 ')+Math.abs(n)+' ms'; }; show();
          offset.oninput=()=>{ node.audioInfo.edit=Object.assign({},node.audioInfo.edit,{syncOffsetMs:Number(offset.value)}); show(); markDirty(); };
          label.append('声音起点',offset,value); body.append(label);
        }
      }

      // Stem Solo/Mute footer
      if (cat === 'stem') {
        const stemBar = document.createElement('div');
        stemBar.className = 'maker-audio-stem-bar';
        stopDrag(stemBar);
        const lbl = document.createElement('label');
        lbl.style.display = 'flex';
        lbl.style.alignItems = 'center';
        lbl.style.gap = '5px';
        lbl.style.cursor = 'pointer';
        const chk = document.createElement('input');
        chk.type = 'checkbox';
        chk.checked = !uiState.stemMuted[node.id];
        chk.addEventListener('change', function () {
          uiState.stemMuted[node.id] = !chk.checked;
          card.classList.toggle('audio-stem-muted', !chk.checked);
          syncLiveMixMutes();
        });
        lbl.append(chk, document.createTextNode('参与同步合播'));

        const solo = document.createElement('button');
        solo.type = 'button';
        solo.className = 'maker-audio-btn';
        solo.textContent = 'Solo 独奏';
        solo.addEventListener('click', function (e) {
          e.stopPropagation();
          const doc = current();
          const siblings = doc
            ? doc.nodes.filter(function (n) {
                return n.type === 'audio' && n.sectionId && n.sectionId === node.sectionId;
              })
            : [node];
          siblings.forEach(function (s) { uiState.stemMuted[s.id] = s.id !== node.id; });
          startMixPlay(siblings);
          render();
        });
        stemBar.append(lbl, solo);
        body.append(stemBar);
      }

      // Live playback progress animation
      entry.updateUi = function () {
        clearTimeout(entry.boundaryTimer);
        clipRow.hidden = extract.hidden = !clip;
        summaryFields.forEach(field => { field.hidden = Boolean(clip); });
        if (clip) clipLabel.textContent = clip.label + ' · ' + formatSec(clip.start) + ' – ' + formatSec(clip.end);
        const t = audioEl.currentTime || 0;
        const start = clip ? clip.start : trimStart;
        const end = clip ? clip.end : trimEnd;
        const pct = Math.min(1, Math.max(0, t / dur));
        head.style.left = (pct * 100).toFixed(2) + '%';
        timeLabel.textContent = formatSec(t) + ' / ' + formatSec(dur);
        playBtn.textContent = !audioEl.paused ? '⏸ 暂停' : clip ? (audioEl.ended || t >= end - 0.012 ? '▶ 重听本段' : '▶ 继续本段') : '▶ 播放';
        barEls.forEach(function (b, i) { b.classList.toggle('played', i / barEls.length <= pct); });
        segDomList.forEach(function (item) {
          item.el.setAttribute('aria-pressed', String(Boolean(clip && item.seg.id === clip.id)));
          item.el.classList.toggle('active', !audioEl.paused && t >= item.seg.start && t < item.seg.end);
        });
        kSpans.forEach(function (ks) {
          ks.el.classList.toggle('on', !audioEl.paused && t >= ks.s && t <= ks.e + 0.08);
          ks.el.classList.toggle('done', t > ks.e + 0.08);
        });
        if (!audioEl.paused && !audioEl.seeking) {
          if (t < start - 0.012) audioEl.currentTime = start;
          else if (t >= end - 0.012) {
            if (edit.loop) audioEl.currentTime = start;
            else { audioEl.pause(); if (t > end) audioEl.currentTime = end; }
          } else entry.boundaryTimer = setTimeout(entry.updateUi,Math.max(20,(end-t)*1000/audioEl.playbackRate));
        }
      };
      audioEl.ontimeupdate = audioEl.onplaying = audioEl.onseeked = audioEl.onpause = function () { entry.updateUi(); };
      audioEl.onended = function () { if (edit.loop && !uiState.syncActive) playFrom(clip ? clip.start : trimStart); else entry.updateUi(); };
      entry.updateUi();

      // 5. Expandable Trim / Edit Drawer
      if (uiState.openPanel[node.id] === 'trim') {
        const drawer = document.createElement('div');
        drawer.className = 'maker-audio-drawer';
        stopDrag(drawer);

        function addSlider(label, min, max, step, val, fmt, onChange) {
          const row = document.createElement('div');
          row.className = 'maker-audio-row';
          const l = document.createElement('label');
          l.textContent = label;
          const inp = document.createElement('input');
          inp.type = 'range'; inp.setAttribute('aria-label',label);
          inp.min = String(min);
          inp.max = String(max);
          inp.step = String(step);
          inp.value = String(val);
          const out = document.createElement('span');
          out.style.minWidth = '42px';
          out.textContent = fmt(val);
          inp.addEventListener('input', function () {
            const v = Number(inp.value);
            out.textContent = fmt(v);
            onChange(v);
          });
          row.append(l, inp, out);
          drawer.append(row); return inp;
        }

        const updateEdit = function (patch) {
          node.audioInfo = Object.assign({}, node.audioInfo || info, {
            edit: Object.assign({}, (node.audioInfo && node.audioInfo.edit) || edit, patch),
          });
          markDirty();
          // Live update visual trim overlays
          const e2 = node.audioInfo.edit;
          const ts = Math.max(0, Number(e2.trimStart || 0));
          const te = e2.trimEnd && e2.trimEnd > ts ? Math.min(dur, e2.trimEnd) : dur;
          trimStart = ts; trimEnd = te;
          clip = selectedClip();
          if (entry.selectedSegmentId && !clip) { entry.selectedSegmentId = null; audioEl.pause(); }
          barEls.forEach((bar, i) => { bar.classList.toggle('trimmed', i / peaks.length < ts / dur || i / peaks.length > te / dur); });
          shadeL.style.width = ((ts / dur) * 100).toFixed(1) + '%';
          shadeR.style.width = (((dur - te) / dur) * 100).toFixed(1) + '%';
          audioEl.volume = Math.min(1, Math.max(0.05, Math.pow(10, (e2.gainDb || 0) / 20)));
          audioEl.playbackRate = Math.max(0.5, Math.min(2, Number(e2.speed || 1)));
          expBtn.textContent = ts > 0 || te < dur ? '导出裁区' : parentEdge ? '导出片段' : '导出整条';
          entry.updateUi();
        };

        const startSlider = addSlider('起裁点', 0, Math.max(0, trimEnd - 0.05), 0.01, trimStart, formatSec, function (v) { endSlider.min=String(v+0.05); updateEdit({ trimStart: v }); });
        const endSlider = addSlider('终裁点', Math.min(dur, trimStart+0.05), dur, 0.01, trimEnd, formatSec, function (v) { startSlider.max=String(Math.max(0,v-0.05)); updateEdit({ trimEnd: v }); });
        addSlider('淡入', 0, Math.min(3, dur / 2), 0.1, Number(edit.fadeIn || 0), formatSec, function (v) { updateEdit({ fadeIn: v }); });
        addSlider('淡出', 0, Math.min(3, dur / 2), 0.1, Number(edit.fadeOut || 0), formatSec, function (v) { updateEdit({ fadeOut: v }); });
        addSlider('音量', -12, 12, 0.5, Number(edit.gainDb || 0), function (v) { return (v > 0 ? '+' : '') + v + 'dB'; }, function (v) { updateEdit({ gainDb: v }); });
        addSlider('语速', 0.7, 1.4, 0.05, Number(edit.speed || 1), function (v) { return v.toFixed(2) + 'x'; }, function (v) { updateEdit({ speed: v }); });

        const btns = document.createElement('div');
        btns.className = 'maker-audio-controls';
        const bakeNew = document.createElement('button');
        bakeNew.type = 'button';
        bakeNew.className = 'maker-audio-btn primary';
        bakeNew.textContent = '✂ 裁切生成新卡';
        bakeNew.onclick = function (e) { e.stopPropagation(); void runApplyEdit(node.id, true, false); };

        const bakeOver = document.createElement('button');
        bakeOver.type = 'button';
        bakeOver.className = 'maker-audio-btn';
        bakeOver.textContent = '覆盖原音频';
        bakeOver.onclick = function (e) { e.stopPropagation(); void runApplyEdit(node.id, false, false); };

        const lufsBtn = document.createElement('button');
        lufsBtn.type = 'button';
        lufsBtn.className = 'maker-audio-btn';
        lufsBtn.textContent = '统一 -16 LUFS';
        lufsBtn.onclick = function (e) { e.stopPropagation(); void runApplyEdit(node.id, false, true); };

        btns.append(bakeNew, bakeOver, lufsBtn);
        drawer.append(btns);
        body.append(drawer);
      }

      // 6. Expandable Segment Editor Drawer
      if (uiState.openPanel[node.id] === 'segments') {
        const drawer = document.createElement('div');
        drawer.className = 'maker-audio-drawer';
        stopDrag(drawer);

        const topBtns = document.createElement('div');
        topBtns.className = 'maker-audio-controls';
        const aiSeg = document.createElement('button');
        aiSeg.type = 'button';
        aiSeg.className = 'maker-audio-btn primary';
        aiSeg.textContent = '重新分析分段'; aiSeg.title = '如配置了语义服务，会使用标题、描述、字幕和能量摘要';
        aiSeg.onclick = function (e) { e.stopPropagation(); void runAnalyzeSegments(node.id); };

        const splitNow = document.createElement('button');
        splitNow.type = 'button';
        splitNow.className = 'maker-audio-btn';
        splitNow.textContent = '+ 在当前播放点切一刀';
        splitNow.onclick = function (e) {
          e.stopPropagation();
          const t = Number(audioEl.currentTime.toFixed(2));
          const list = (node.audioInfo && node.audioInfo.segments ? node.audioInfo.segments.slice() : []);
          const idx = list.findIndex(s => t > s.start && t < s.end);
          if (t <= 0 || t >= dur || (list.length && idx < 0)) {
            setError('请点波形，把播放头移到要拆分的段内。', 'info'); return;
          }
          remember(); setError('');
          if (idx >= 0) {
            const orig = list[idx];
            list.splice(idx, 1,
              Object.assign({}, orig, { end: t }),
              { id: crypto.randomUUID(), start: t, end: orig.end, label: '新分段', color: SEG_COLORS[list.length % SEG_COLORS.length] }
            );
          } else {
            list.push({ id: crypto.randomUUID(), start: 0, end: t, label: '前段', color: SEG_COLORS[0] });
            list.push({ id: crypto.randomUUID(), start: t, end: dur, label: '后段', color: SEG_COLORS[2] });
          }
          node.audioInfo = Object.assign({}, info, { segments: list });
          markDirty();
          render();
        };
        topBtns.append(aiSeg, splitNow);
        drawer.append(topBtns);

        const listEl = document.createElement('div');
        listEl.className = 'maker-audio-seg-list';
        segments.forEach(function (seg, idx) {
          const item = document.createElement('div');
          item.className = 'maker-audio-seg-item';
          const dot = document.createElement('span');
          dot.style.width = '10px';
          dot.style.height = '10px';
          dot.style.borderRadius = '50%';
          dot.style.background = seg.color || SEG_COLORS[idx % SEG_COLORS.length];

          const sIn = document.createElement('input');
          sIn.type = 'number'; sIn.step = '0.1'; sIn.value = String(seg.start);
          const eIn = document.createElement('input');
          eIn.type = 'number'; eIn.step = '0.1'; eIn.value = String(seg.end);
          const lIn = document.createElement('input');
          lIn.type = 'text'; lIn.value = seg.label;
          const del = document.createElement('button');
          del.type = 'button'; del.className = 'maker-audio-btn'; del.textContent = '×';
          del.style.padding = '2px 4px';

          sIn.setAttribute('aria-label', '分段起点'); eIn.setAttribute('aria-label', '分段终点');
          lIn.setAttribute('aria-label', '分段名称'); lIn.maxLength = 80;
          del.setAttribute('aria-label', '删除分段 ' + seg.label);
          const commit = function () {
            const start = sIn.valueAsNumber, end = eIn.valueAsNumber;
            const label = lIn.value.trim() || '分段';
            if (start === seg.start && end === seg.end && label === seg.label) return;
            if (start !== seg.start || end !== seg.end) {
              if (!(start >= 0 && start < end && end <= dur)) {
                setError('起点须早于终点，且两者须在音频时长内。'); return;
              }
              if (segments.some((other, i) => i !== idx && start < other.end && end > other.start)) {
                setError('时间与其他分段重叠，请调整分界。'); return;
              }
            }
            remember(); setError('');
            const next = segments.slice();
            next[idx] = Object.assign({}, seg, {
              start, end, label,
            });
            node.audioInfo = Object.assign({}, info, { segments: next });
            markDirty();
          };
          sIn.onchange = function () { commit(); render(); };
          eIn.onchange = function () { commit(); render(); };
          lIn.onchange = function () { commit(); render(); };
          del.onclick = function (e) {
            e.stopPropagation();
            remember();
            const next = segments.filter(function (_, i) { return i !== idx; });
            node.audioInfo = Object.assign({}, info, { segments: next });
            markDirty();
            render();
          };
          item.append(dot, sIn, eIn, lIn, del);
          listEl.append(item);
        });
        drawer.append(listEl);
        body.append(drawer);
      }
    } else {
      // Empty Audio Card: Generation Composer + Direct Import
      const empty = document.createElement('div');
      empty.className = 'maker-audio-empty';
      stopDrag(empty);

      const sources = connectedSources(node.id);
      if (sources.length) {
        const srcRow = document.createElement('div');
        srcRow.className = 'maker-audio-badges';
        sources.forEach(function (s) {
          const sp = document.createElement('span');
          sp.className = 'maker-audio-pill scene';
          sp.textContent = '已连入：' + s.title;
          srcRow.append(sp);
        });
        empty.append(srcRow);
      }

      const modeRow = document.createElement('div');
      modeRow.className = 'maker-audio-row';
      const modeSel = document.createElement('select');
      modeSel.style.flex = '1'; modeSel.setAttribute('aria-label', '生成方式');
      const hasImage = sources.some(s => s.type === 'image' && s.assetPath);
      const hasVideo = sources.some(s => s.type === 'video-source' && s.assetPath);
      const modes = [
        ['timeline', '音效与时间轴', true], ['voice', '角色台词', true],
        ['ti2a', '看图生音', hasImage], ['tav2a', '视频配声', hasVideo], ['dubbing', '视频翻配', hasVideo],
      ];
      for (const [value, label, available] of modes) {
        if (!available && info.mode !== value) continue;
        const opt = document.createElement('option');
        opt.value = value; opt.textContent = label + (available ? '' : value === 'ti2a' ? '（需连接图片）' : '（需连接视频）');
        modeSel.append(opt);
        opt.selected = info.mode === value;
      }
      const langSel = document.createElement('select'); langSel.setAttribute('aria-label', '翻配语言');
      for (const [value, label] of [['en', '英语'], ['ja', '日语'], ['ko', '韩语'], ['zh', '中文']]) {
        const opt = document.createElement('option'); opt.value = value; opt.textContent = label; langSel.append(opt);
      }
      langSel.value = info.targetLanguage || 'en';
      langSel.onchange = () => { node.audioInfo.targetLanguage = langSel.value; markDirty(); };
      modeSel.onchange = function () {
        node.audioInfo = Object.assign({}, node.audioInfo, { mode: modeSel.value });
        updateComposer(); markDirty();
      };
      modeRow.append(modeSel, langSel);
      const promptArea = document.createElement('textarea');
      promptArea.setAttribute('aria-label','生成描述');
      promptArea.value = info.prompt || '';
      promptArea.oninput = function () {
        node.audioInfo = Object.assign({}, node.audioInfo, { prompt: promptArea.value }); updateComposer(); markDirty();
      };
      function updateComposer() {
        const mode = modeSel.value;
        const available = modes.find(item => item[0] === mode)?.[2];
        langSel.hidden = mode !== 'dubbing';
        promptArea.placeholder = mode === 'voice' ? '输入角色要说的台词' : mode === 'timeline' ? '描述音效，也可标时间，如「0–2 秒蓄力，2–3 秒落雷」' : '补充声音要求（可选）';
        genBtn.disabled = Boolean(uiState.busy[node.id]) || !available || (['voice','timeline'].includes(mode) && !promptArea.value.trim());
      }

      const actRow = document.createElement('div');
      actRow.className = 'maker-audio-controls';
      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = 'maker-audio-btn primary';
      genBtn.textContent = '生成音频'; genBtn.title = '使用方舟生成，已有本地结果时优先取回';
      updateComposer();
      genBtn.onclick = function (e) {
        e.stopPropagation();
        void runGenerateAudio(node.id, {
          mode: modeSel.value,
          prompt: promptArea.value,
          targetLanguage: langSel.value,
          category: modeSel.value === 'voice' ? 'voice' : modeSel.value === 'ti2a' ? 'sfx' : 'scene',
        });
      };

      const impBtn = document.createElement('button');
      impBtn.type = 'button';
      impBtn.className = 'maker-audio-btn';
      impBtn.textContent = '导入音频文件';
      impBtn.onclick = function (e) {
        e.stopPropagation();
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = '.mp3,.wav,.ogg,.m4a';
        picker.onchange = function () {
          if (picker.files?.length && findNode(node.id) === node) void ctx.importFiles(picker.files, null, node);
        };
        picker.click();
      };
      const recover = document.createElement('button'); recover.type='button'; recover.className='maker-audio-btn'; recover.textContent='取回上次生成';
      recover.onclick=e=>{e.stopPropagation();void runGenerateAudio(node.id,{lookupOnly:true});};
      const more = document.createElement('details');
      const summary = document.createElement('summary'); summary.textContent = '恢复生成结果'; more.append(summary,recover);
      actRow.append(genBtn, impBtn);

      const box = document.createElement('div');
      box.className = 'maker-audio-drawer';
      box.append(modeRow, promptArea, actRow, more);
      empty.append(box);
      body.append(empty);
    }
  }

  function renderVoiceCard(card, node) {
    card.querySelector('.canvas-card-content')?.remove();
    const info = node.voiceInfo || {
      name: node.title,
      source: 'preset',
      voiceUri: 'speaker://zh_female_vv_uranus_bigtts',
    };

    const body = document.createElement('div');
    body.className = 'maker-audio-body';
    card.append(body);

    const badges = document.createElement('div');
    badges.className = 'maker-audio-badges';
    const srcPill = document.createElement('span');
    srcPill.className = 'maker-audio-pill ' + (info.source === 'registered' ? 'stem' : 'voice');
    srcPill.textContent = info.source === 'registered'
      ? '已注册音色'
      : info.source === 'preset'
        ? '预置音色'
        : '本地样本（未注册）';
    badges.append(srcPill);
    const meta = card.querySelector('.canvas-card-meta');
    if (meta) meta.replaceChildren(badges); else body.append(badges);

    if (canvasUploadingCards.has(node.id)) return;
    if (uiState.busy[node.id]) {
      const st = document.createElement('div');
      st.className = 'maker-audio-status';
      st.textContent = '⏳ ' + uiState.busy[node.id];
      body.append(st);
    }

    const desc = document.createElement('p');
    desc.className = 'maker-audio-desc';
    desc.textContent = info.description || ''; desc.title = info.voiceUri || '';
    if (!desc.textContent) desc.hidden = true;
    body.append(desc);

    if (node.assetPath) {
      const wave = document.createElement('div');
      wave.className = 'maker-audio-wave';
      wave.style.height = '38px';
      stopDrag(wave);
      const peaks = Array.isArray(info.peaks) && info.peaks.length
        ? info.peaks
        : [];
      if (!peaks.length) wave.textContent = '音色样本';
      peaks.forEach(function (p) {
        const b = document.createElement('div');
        b.className = 'maker-audio-bar';
        b.style.height = Math.max(12, Math.round(p * 100)) + '%';
        wave.append(b);
      });
      body.append(wave);
    }

    const controls = document.createElement('div');
    controls.className = 'maker-audio-controls';
    stopDrag(controls);

    if (node.assetPath) {
      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'maker-audio-btn primary';
      playBtn.textContent = '▶ 试听原声';
      playBtn.onclick = function (e) {
        e.stopPropagation();
        stopAllAudio();
        const a = new Audio(store.mediaUrl(node.assetPath));
        liveAudios.set(node.id, { audio: a, srcUrl: store.mediaUrl(node.assetPath), updateUi: function () {} });
        void a.play().catch(function () {});
      };
      controls.append(playBtn);
    }

    const spawnBtn = document.createElement('button');
    spawnBtn.type = 'button';
    spawnBtn.className = 'maker-audio-btn';
    spawnBtn.textContent = '+ 连出语音卡';
    spawnBtn.onclick = function (e) {
      e.stopPropagation();
      addAudioNode({
        title: node.title + ' · 新台词',
        pos: { x: node.x + node.width + 64, y: node.y },
        edgeFrom: node.id,
        edgeKind: 'voice-ref',
        audioInfo: { category: 'voice', duration: 0, mode: 'voice' },
      });
    };
    controls.append(spawnBtn);

    const presetBtn = document.createElement('button');
    presetBtn.type = 'button';
    presetBtn.className = 'maker-audio-btn';
    presetBtn.textContent = '换预置音色';
    presetBtn.onclick = async function (e) {
      e.stopPropagation();
      const doc = current();
      if (!doc || !store.audioAction) return;
      if (!uiState.presetVoices) {
        const res = await store.audioAction(doc.id, 'preset-voices', {});
        uiState.presetVoices = res.presets || [];
      }
      const list = uiState.presetVoices;
      if (!list.length) return;
      const curIdx = list.findIndex(function (p) { return p.voiceUri === info.voiceUri; });
      const next = list[(curIdx + 1) % list.length];
      remember();
      node.title = next.name;
      node.voiceInfo = Object.assign({}, info, {
        name: next.name,
        source: 'preset',
        voiceUri: next.voiceUri,
        description: next.description,
      });
      markDirty();
      render();
    };
    controls.append(presetBtn);

    if (node.assetPath && info.source !== 'registered') {
      const regBtn = document.createElement('button');
      regBtn.type = 'button';
      regBtn.className = 'maker-audio-btn';
      regBtn.textContent = '注册 1.5 音色';
      regBtn.onclick = async function (e) {
        e.stopPropagation();
        const doc = current();
        if (!doc || !store.audioAction) return;
        uiState.busy[node.id] = '正在注册方舟音色池…';
        render();
        try {
          const res = await store.audioAction(doc.id, 'register-voice', { assetPath: node.assetPath });
          remember();
          node.voiceInfo = Object.assign({}, info, {
            source: 'registered',
            fileId: res.fileId,
            voiceUri: res.voiceUri,
          });
          markDirty({ immediate: true });
        } catch (err) {
          setError('音色注册失败：' + (err && err.message ? err.message : String(err)));
        } finally {
          delete uiState.busy[node.id];
          render();
        }
      };
      controls.append(regBtn);
    }

    if (info.source === 'registered' && info.fileId) {
      const delSlot = document.createElement('button');
      delSlot.type = 'button';
      delSlot.className = 'maker-audio-btn';
      delSlot.textContent = '回收槽位';
      delSlot.onclick = async function (e) {
        e.stopPropagation();
        const doc = current();
        if (!doc || !store.audioAction) return;
        if (!window.confirm('确认从方舟音色池删除 ' + info.fileId + ' 回收槽位？')) return;
        try {
          await store.audioAction(doc.id, 'delete-voice', { fileId: info.fileId });
          remember();
          node.voiceInfo = Object.assign({}, info, { source: 'sample', fileId: undefined, voiceUri: '' });
          markDirty({ immediate: true });
          render();
        } catch (err) {
          setError('回收槽位失败：' + (err && err.message ? err.message : String(err)));
        }
      };
      controls.append(delSlot);
    }

    body.append(controls);
  }

  function renderSelection(chosen, selectionMenu, selectionToolbar) {
    const doc = current();
    if (!doc || !chosen || !chosen.length) return;

    function ensureActions() {
      selectionMenu.hidden = false;
      let actions = selectionMenu.querySelector('.selection-actions');
      if (!actions) {
        actions = document.createElement('div');
        actions.className = 'selection-actions';
        selectionMenu.append(actions);
      }
      return actions;
    }

    // Case 1: Section containing 2+ audio cards -> Group Stem Mixer Bar
    if (chosen.length === 1 && chosen[0].type === 'section') {
      const members = doc.nodes.filter(function (n) {
        return n.sectionId === chosen[0].id && n.type === 'audio' && n.assetPath;
      });
      if (members.length >= 2) {
        const actions = ensureActions();
        const playMix = document.createElement('button');
        playMix.type = 'button';
        playMix.textContent = '🎛️ 同步合播 (' + members.length + '轨)';
        playMix.onclick = function (e) { e.stopPropagation(); startMixPlay(members); };

        const stopMix = document.createElement('button');
        stopMix.type = 'button';
        stopMix.textContent = '■ 停止';
        stopMix.onclick = function (e) { e.stopPropagation(); stopAllAudio(); };

        const allOn = document.createElement('button');
        allOn.type = 'button';
        allOn.textContent = '全选音轨';
        allOn.onclick = function (e) {
          e.stopPropagation();
          members.forEach(function (m) { uiState.stemMuted[m.id] = false; });
          syncLiveMixMutes();
          render();
        };

        const expAll = document.createElement('button');
        expAll.type = 'button';
        expAll.textContent = '⬇ 导出全组 (-16 LUFS)';
        expAll.onclick = function (e) { e.stopPropagation(); void runExportNodes(members, false); };

        actions.append(playMix, stopMix, allOn, expAll);
        return;
      }
    }

    // Case 2: Multi-select containing visual + audio -> Sync Play & Bind!
    const audioPicked = chosen.filter(function (n) { return n.type === 'audio'; });
    const visualPicked = chosen.filter(function (n) {
      return ['video-source', 'animation', 'image'].includes(n.type) && n.assetPath;
    });
    if (audioPicked.length === 1 && visualPicked.length === 1) {
      const actions = ensureActions();
      const vis = visualPicked[0];
      const aud = audioPicked[0];
      const syncBtn = document.createElement('button');
      syncBtn.type = 'button';
      syncBtn.textContent = '▶ 音画同播';
      syncBtn.onclick = function (e) { e.stopPropagation(); startSyncPlay(vis, aud); };

      const stopBtn = document.createElement('button');
      stopBtn.type = 'button';
      stopBtn.textContent = '■ 停止';
      stopBtn.onclick = function (e) { e.stopPropagation(); stopAllAudio(); };

      const bindBtn = document.createElement('button');
      bindBtn.type = 'button';
      bindBtn.textContent = '🔗 绑定音画同步';
      bindBtn.onclick = function (e) {
        e.stopPropagation();
        if (!doc.edges.some(function (ed) { return ed.from === vis.id && ed.to === aud.id && ed.kind === 'audio-sync'; })) {
          remember();
          doc.edges.push({ id: crypto.randomUUID(), from: vis.id, to: aud.id, kind: 'audio-sync' });
          markDirty({ immediate: true });
          render();
        }
      };
      actions.append(syncBtn, stopBtn, bindBtn);
      return;
    }

    // Case 3: Multi-select 2+ audio cards -> Mix Play & Batch Export
    if (audioPicked.length >= 2 && chosen.length === audioPicked.length) {
      const actions = ensureActions();
      const playMix = document.createElement('button');
      playMix.type = 'button';
      playMix.textContent = '🎛️ 同步合播 (' + audioPicked.length + '轨)';
      playMix.onclick = function (e) { e.stopPropagation(); startMixPlay(audioPicked); };

      const stopMix = document.createElement('button');
      stopMix.type = 'button';
      stopMix.textContent = '■ 停止';
      stopMix.onclick = function (e) { e.stopPropagation(); stopAllAudio(); };

      const expAll = document.createElement('button');
      expAll.type = 'button';
      expAll.textContent = '⬇ 批量导出 (-16 LUFS)';
      expAll.onclick = function (e) { e.stopPropagation(); void runExportNodes(audioPicked, false); };
      actions.append(playMix, stopMix, expAll);
      return;
    }

    // Case 4: Single audio card with linked video/animation -> Sync-Play + Offset slider!
    if (chosen.length === 1 && chosen[0].type === 'audio' && chosen[0].assetPath) {
      const aud = chosen[0];
      const partner = videoPartner(aud);
      if (partner) {
        const actions = ensureActions();
        const syncBtn = document.createElement('button');
        syncBtn.type = 'button';
        syncBtn.textContent = '▶ 与「' + partner.title.slice(0, 10) + '」音画同播';
        syncBtn.onclick = function (e) { e.stopPropagation(); startSyncPlay(partner, aud); };

        const stopBtn = document.createElement('button');
        stopBtn.type = 'button';
        stopBtn.textContent = '■ 停止';
        stopBtn.onclick = function (e) { e.stopPropagation(); stopAllAudio(); };

        const curOff = Number((aud.audioInfo && aud.audioInfo.edit && aud.audioInfo.edit.syncOffsetMs) || 0);
        const offWrap = document.createElement('span');
        offWrap.className = 'selection-label';
        offWrap.style.display = 'inline-flex';
        offWrap.style.alignItems = 'center';
        offWrap.style.gap = '4px';
        const offIn = document.createElement('input');
        offIn.type = 'range';
        offIn.min = '-1000';
        offIn.max = '1000';
        offIn.step = '50';
        offIn.value = String(curOff);
        offIn.style.width = '82px';
        stopDrag(offIn);
        const offTxt = document.createElement('span');
        offTxt.textContent = '偏移 ' + (curOff > 0 ? '+' : '') + curOff + 'ms';
        offIn.oninput = function () {
          const v = Number(offIn.value);
          offTxt.textContent = '偏移 ' + (v > 0 ? '+' : '') + v + 'ms';
          aud.audioInfo = Object.assign({}, aud.audioInfo || { category: 'sfx', duration: 0 }, {
            edit: Object.assign({}, (aud.audioInfo && aud.audioInfo.edit) || {}, { syncOffsetMs: v }),
          });
          markDirty();
        };
        offWrap.append(offTxt, offIn);
        actions.append(syncBtn, stopBtn, offWrap);
      }
      return;
    }

    // Case 5: Single image card -> Quick TI2A button
    if (chosen.length === 1 && chosen[0].type === 'image' && chosen[0].assetPath) {
      const img = chosen[0];
      const actions = ensureActions();
      const ti2aBtn = document.createElement('button');
      ti2aBtn.type = 'button';
      ti2aBtn.textContent = '🔊 看图生音';
      ti2aBtn.onclick = function (e) {
        e.stopPropagation();
        addAudioNode({
          title: img.title + ' · 场景音效',
          pos: { x: img.x, y: img.y + img.height + 36 },
          edgeFrom: img.id,
          edgeKind: 'audio-sync',
          audioInfo: { category: 'sfx', duration: 0, mode: 'ti2a' },
        });
      };
      actions.append(ti2aBtn);
      return;
    }

    // Case 6: Single video-source card -> Quick Audio Sync / Voicing / Dubbing buttons
    if (chosen.length === 1 && chosen[0].type === 'video-source' && chosen[0].assetPath) {
      const vid = chosen[0];
      const actions = ensureActions();

      const voiceBtn = document.createElement('button');
      voiceBtn.type = 'button';
      voiceBtn.textContent = '🎙️ 1.5 配声';
      voiceBtn.onclick = function (e) {
        e.stopPropagation();
        addAudioNode({
          title: vid.title + ' · 配声',
          pos: { x: vid.x, y: vid.y + vid.height + 36 },
          edgeFrom: vid.id,
          edgeKind: 'audio-sync',
          audioInfo: { category: 'scene', duration: 0, mode: 'tav2a' },
        });
      };

      const dubBtn = document.createElement('button');
      dubBtn.type = 'button';
      dubBtn.textContent = '🌍 1.5 出海翻配';
      dubBtn.onclick = function (e) {
        e.stopPropagation();
        addAudioNode({
          title: vid.title + ' · 出海翻配',
          pos: { x: vid.x + vid.width + 52, y: vid.y },
          edgeFrom: vid.id,
          edgeKind: 'audio-source',
          audioInfo: { category: 'scene', duration: 0, mode: 'dubbing', targetLanguage: 'en' },
        });
      };
      actions.append(voiceBtn, dubBtn);
    }
  }

  return {
    addAudioNode: addAudioNode,
    addVoiceNode: addVoiceNode,
    isBusy: function (nodeId) { return Boolean(uiState.busy[nodeId]); },
    renderCard: function (card, node) {
      if (node.type === 'audio') renderAudioCard(card, node);
      else if (node.type === 'voice') renderVoiceCard(card, node);
    },
    renderSelection: renderSelection,
    beforeRender: function (doc) {
      if (uiState.canvasId !== doc.id) { stopAllAudio(); liveAudios.clear(); uiState.canvasId = doc.id; }
      const ids = new Set(doc.nodes.filter(n => n.type === 'audio' || n.type === 'voice').map(n=>n.id));
      if (uiState.syncActive && !ids.has(uiState.syncActive.nodeId)) stopAllAudio();
      for (const [id, entry] of liveAudios) if (!ids.has(id)) { entry.audio.pause(); clearTimeout(entry.boundaryTimer); liveAudios.delete(id); }
    },
    stopAll: stopAllAudio,
  };
}
`;

export function applyAudioPagePatch(source: string): string {
  let page = source;

  // 1. Inject isolated CSS
  page = replaceOnceAudio(page, '</head>', AUDIO_STYLES + '\n</head>');

  // 2. Inject local-only audio toolbar buttons & file input (hidden unless features.audio === true)
  page = replaceOnceAudio(
    page,
    '<button id="add-note" type="button">便签</button>',
    '<button id="add-note" type="button">便签</button>\n' +
      '  <button id="add-audio" type="button" hidden>生成音频</button>\n' +
      '  <button id="add-voice" type="button" hidden>角色音色</button>\n' +
      '  <button id="import-audio" type="button" hidden>导入音频文件</button>\n' +
      '  <input id="audio-file" type="file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,.mp3,.wav,.ogg,.m4a" multiple hidden>'
  );

  // 3. Inject controller factory + initialization right before wireUi
  page = replaceOnceAudio(
    page,
    '  wireUi = createCanvasWireUi({',
    AUDIO_CONTROLLER_SOURCE +
      "\n  const canvasAudioUi = canvasFeatureEnabled(host, 'audio') ? createCanvasAudioUi({\n" +
      '    store: store,\n' +
      '    importFiles: importCanvasFiles,\n' +
      '    current: function () { return documentState; },\n' +
      '    remember: remember,\n' +
      '    markDirty: markDirty,\n' +
      '    render: render,\n' +
      '    setError: setError,\n' +
      '    select: function (ids) { selected.clear(); ids.forEach(function (id) { selected.add(id); }); },\n' +
      '    nextPlacement: nextPlacement,\n' +
      '    world: world,\n' +
      '  }) : null;\n' +
      '  if (canvasAudioUi) {\n' +
      '    window.addEventListener("pagehide", () => canvasAudioUi.stopAll());\n' +
      "    const addAudioBtn = document.getElementById('add-audio');\n" +
      "    const addVoiceBtn = document.getElementById('add-voice');\n" +
      "    const importAudioBtn = document.getElementById('import-audio');\n" +
      "    const audioFileInput = document.getElementById('audio-file');\n" +
      "    document.getElementById('add-note').before(importAudioBtn, addAudioBtn, addVoiceBtn);\n" +
      '    if (addAudioBtn) { addAudioBtn.hidden = false; addAudioBtn.addEventListener("click", function () { canvasAudioUi.addAudioNode({}); }); }\n' +
      '    if (addVoiceBtn) { addVoiceBtn.hidden = false; addVoiceBtn.addEventListener("click", function () { canvasAudioUi.addVoiceNode({}); }); }\n' +
      '    if (importAudioBtn && audioFileInput) {\n' +
      '      importAudioBtn.hidden = false;\n' +
      '      importAudioBtn.addEventListener("click", function () { audioFileInput.value = ""; audioFileInput.click(); });\n' +
      '      audioFileInput.addEventListener("change", function () { if (audioFileInput.files && audioFileInput.files.length) void importCanvasFiles(audioFileInput.files); });\n' +
      '    }\n' +
      '  }\n' +
      '  wireUi = createCanvasWireUi({'
  );

  page = replaceOnceAudio(
    page,
    '    animationCards.beginRender(documentState.nodes);',
    '    if (canvasAudioUi) canvasAudioUi.beforeRender(documentState);\n    animationCards.beginRender(documentState.nodes);'
  );

  page = replaceOnceAudio(
    page,
    '  function canvasFillableSlot(node) {',
    '  function canvasFillableSlot(node) {\n    if (node?.type === "audio" && canvasAudioUi?.isBusy(node.id)) return null;'
  );

  // 4. Render audio & voice cards inside render()
  page = replaceOnceAudio(
    page,
    'if (node.type === "mark") renderCanvasMark(card, node); else decorateCanvasCard(card, node, title, showContextMenu);',
    'if (node.type === "mark") renderCanvasMark(card, node); else decorateCanvasCard(card, node, title, showContextMenu);\n' +
      '      if (canvasAudioUi && (node.type === "audio" || node.type === "voice")) { canvasAudioUi.renderCard(card, node); }'
  );

  // 5. Render audio selection menu actions right before positionSelectionToolbar()
  page = replaceOnceAudio(
    page,
    '      positionSelectionToolbar();\n    }\n    decorateWebCards();',
    '      if (typeof canvasAudioUi !== "undefined" && canvasAudioUi) canvasAudioUi.renderSelection(chosen, selectionMenu, selectionToolbar);\n      positionSelectionToolbar();\n    }\n    decorateWebCards();'
  );

  return page;
}
