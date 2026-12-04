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
      try { clearTimeout(uiState.syncActive.timer); } catch (_) {}
      try { uiState.syncActive.audioEl && uiState.syncActive.audioEl.pause(); } catch (_) {}
      try { uiState.syncActive.videoEl && uiState.syncActive.videoEl.pause(); } catch (_) {}
      uiState.syncActive = null;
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
    const pos = opts.pos || nextPlacement('image');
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

  async function importAudioFiles(filesList, pos) {
    const doc = current();
    if (!doc || !store.importAudio) return;
    let offsetY = 0;
    for (const file of Array.from(filesList || [])) {
      try {
        setError('正在导入音频：' + file.name + ' …');
        const res = await store.importAudio(doc.id, file, file.type || 'audio/mpeg');
        if (current()?.id !== doc.id) return;
        const basePos = pos || nextPlacement('image');
        const title = file.name.replace(/\\.[^.]+$/, '').slice(0, 60) || '导入音频';
        const node = addAudioNode({
          title: title,
          assetPath: res.relativePath,
          pos: { x: basePos.x, y: basePos.y + offsetY },
          audioInfo: {
            category: 'sfx',
            duration: res.duration || 0,
            sampleRate: res.sampleRate,
            lufs: res.lufs,
            peaks: res.peaks,
            mode: 'import',
          },
        });
        offsetY += 260;
        if (node) void runAnalyzeSegments(node.id, true);
      } catch (err) {
        setError('导入音频失败：' + (err && err.message ? err.message : String(err)));
        return;
      }
    }
    setError('');
  }

  async function runAnalyzeSegments(nodeId, silent) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !node.assetPath || !store.audioAction) return;
    uiState.busy[nodeId] = '正在解析音频分段…';
    if (!silent) render();
    try {
      const info = node.audioInfo || { category: 'sfx', duration: 0 };
      const res = await store.audioAction(doc.id, 'analyze-segments', {
        assetPath: node.assetPath,
        title: node.title,
        prompt: info.prompt || info.description || '',
        srt: info.srt || '',
        category: info.category || 'sfx',
      });
      if (current()?.id !== doc.id) return;
      const live = findNode(nodeId);
      if (live) {
        remember();
        live.audioInfo = Object.assign({}, live.audioInfo || { category: 'sfx', duration: 0 }, {
          duration: res.probe && res.probe.duration ? res.probe.duration : (live.audioInfo && live.audioInfo.duration) || 0,
          sampleRate: res.probe && res.probe.sampleRate,
          lufs: res.probe && res.probe.lufs,
          peaks: (res.probe && res.probe.peaks) || (live.audioInfo && live.audioInfo.peaks),
          segments: res.segments || [],
        });
        markDirty();
      }
    } catch (err) {
      if (!silent) setError('智能分段失败：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function runGenerateAudio(nodeId, params) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !store.audioAction) return;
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

      const mode = params.mode || (vidSource ? 'tav2a' : imgSource ? 'ti2a' : 'timeline');
      const res = await store.audioAction(doc.id, 'generate', {
        mode: mode,
        prompt: params.prompt,
        voiceRefs: voiceRefs,
        imageAssetPath: imgSource ? imgSource.assetPath : undefined,
        videoAssetPath: vidSource ? vidSource.assetPath : undefined,
        targetLanguage: params.targetLanguage || 'en',
        includeSubtitles: mode !== 'ti2a',
        category: params.category || (mode === 'voice' ? 'voice' : mode === 'ti2a' ? 'sfx' : 'scene'),
      });

      if (current()?.id !== doc.id) return;
      const live = findNode(nodeId);
      if (live) {
        remember();
        live.assetPath = res.relativePath;
        live.audioInfo = Object.assign({}, live.audioInfo || {}, {
          category: params.category || (mode === 'voice' ? 'voice' : mode === 'ti2a' ? 'sfx' : 'scene'),
          duration: res.duration || 0,
          sampleRate: res.sampleRate,
          lufs: res.lufs,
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
        if (res.videoRelativePath) {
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
      setError('Seed Audio 1.5 生成失败：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function runSeparateStems(nodeId) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !node.assetPath || !store.audioAction) return;
    const dur = (node.audioInfo && node.audioInfo.duration) || 15;
    const customPrompt = window.prompt(
      'Seed Audio 1.5 原生音频分轨（按输出各轨累计时长计费，约 3~4 倍时长）：\\n请输入要拆出的音轨描述（留空则自动拆人声/音效/BGM）：',
      '请将该音频拆分为独立的人声轨、音效与环境声轨、背景音乐轨。'
    );
    if (customPrompt === null) return;
    uiState.busy[nodeId] = '正在执行 1.5 原生分轨（约 30s）…';
    render();
    try {
      const res = await store.audioAction(doc.id, 'separate', {
        assetPath: node.assetPath,
        prompt: customPrompt,
      });
      const stems = res.stems || [];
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
      setError('分轨失败：' + (err && err.message ? err.message : String(err)));
    } finally {
      delete uiState.busy[nodeId];
      render();
    }
  }

  async function runApplyEdit(nodeId, asNewCard, normalizeLufs) {
    const doc = current();
    const node = findNode(nodeId);
    if (!doc || !node || !node.assetPath || !store.audioAction) return;
    uiState.busy[nodeId] = '正在应用裁切与调音…';
    render();
    try {
      const info = node.audioInfo || { category: 'sfx', duration: 0 };
      const edit = Object.assign({}, info.edit || {}, normalizeLufs ? { normalizeLufs: true } : {});
      const res = await store.audioAction(doc.id, 'apply-edit', {
        assetPath: node.assetPath,
        edit: edit,
        segments: info.segments || [],
      });
      if (current()?.id !== doc.id) return;
      const live = findNode(nodeId);
      if (!live) return;
      remember();
      if (asNewCard) {
        addAudioNode({
          title: live.title + ' (已裁切)',
          assetPath: res.relativePath,
          pos: { x: live.x + live.width + 44, y: live.y },
          edgeFrom: live.id,
          edgeKind: 'audio-source',
          audioInfo: {
            category: info.category || 'sfx',
            duration: res.duration,
            sampleRate: res.sampleRate,
            lufs: res.lufs,
            peaks: res.peaks,
            description: info.description,
            prompt: info.prompt,
            segments: res.segments || [],
            edit: { loop: Boolean(info.edit && info.edit.loop) },
          },
        });
      } else {
        live.assetPath = res.relativePath;
        live.audioInfo = Object.assign({}, info, {
          duration: res.duration,
          sampleRate: res.sampleRate,
          lufs: res.lufs,
          peaks: res.peaks,
          segments: res.segments || [],
          edit: { loop: Boolean(info.edit && info.edit.loop) },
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
      setError('已导出 ' + (res.exported ? res.exported.length : items.length) + ' 条音频到 assets/audio/ 及 audio-manifest.json');
    } catch (err) {
      setError('导出失败：' + (err && err.message ? err.message : String(err)));
    }
  }

  function startSyncPlay(visualNode, audioNode) {
    stopAllAudio();
    if (!audioNode || !audioNode.assetPath) return;
    const audioEl = new Audio(store.mediaUrl(audioNode.assetPath));
    const info = audioNode.audioInfo || {};
    const edit = info.edit || {};
    audioEl.volume = Math.min(1, Math.max(0.05, Math.pow(10, (edit.gainDb || 0) / 20)));
    audioEl.playbackRate = edit.speed || 1;
    const offsetMs = Number(edit.syncOffsetMs || 0);

    const visualCard = world.querySelector('.card[data-id="' + CSS.escape(visualNode.id) + '"]');
    const videoEl = visualCard ? visualCard.querySelector('video') : null;
    if (videoEl) {
      videoEl.currentTime = 0;
      videoEl.muted = true;
    }

    const trimStart = Math.max(0, Number(edit.trimStart || 0));
    audioEl.currentTime = trimStart;

    let timer = 0;
    if (offsetMs >= 0) {
      if (videoEl) void videoEl.play().catch(function () {});
      timer = setTimeout(function () {
        void audioEl.play().catch(function () {});
      }, offsetMs);
    } else {
      void audioEl.play().catch(function () {});
      timer = setTimeout(function () {
        if (videoEl) void videoEl.play().catch(function () {});
      }, -offsetMs);
    }
    uiState.syncActive = { audioEl: audioEl, videoEl: videoEl, timer: timer };
    audioEl.addEventListener('ended', function () {
      if (videoEl) try { videoEl.pause(); } catch (_) {}
      uiState.syncActive = null;
    });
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
    const catNames = { sfx: 'SFX 音效', voice: 'VOICE 语音', bgm: 'BGM 配乐', scene: 'SCENE 演出', stem: 'STEM 分轨' };
    const pill = document.createElement('span');
    pill.className = 'maker-audio-pill ' + cat;
    pill.textContent = catNames[cat] || cat.toUpperCase();
    badges.append(pill);

    if (info.edit && info.edit.loop) {
      const lp = document.createElement('span');
      lp.className = 'maker-audio-pill muted';
      lp.textContent = '↻ Loop';
      badges.append(lp);
    }
    if (info.edit && info.edit.syncOffsetMs) {
      const off = document.createElement('span');
      off.className = 'maker-audio-pill muted';
      off.textContent = '⏱ ' + (info.edit.syncOffsetMs > 0 ? '+' : '') + info.edit.syncOffsetMs + 'ms';
      badges.append(off);
    }
    if (info.model) {
      const mp = document.createElement('span');
      mp.className = 'maker-audio-pill muted';
      mp.textContent = info.model.includes('1-5') ? 'Seed Audio 1.5' : info.model;
      badges.append(mp);
    }
    if (info.targetLanguage) {
      const lang = document.createElement('span');
      lang.className = 'maker-audio-pill voice';
      lang.textContent = '🌍 ' + info.targetLanguage.toUpperCase();
      badges.append(lang);
    }
    body.append(badges);

    if (uiState.busy[node.id]) {
      const st = document.createElement('div');
      st.className = 'maker-audio-status';
      st.textContent = '⏳ ' + uiState.busy[node.id];
      body.append(st);
    }

    if (info.description || info.prompt) {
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
      const trimStart = Math.max(0, Math.min(dur - 0.1, Number(edit.trimStart || 0)));
      const trimEnd = edit.trimEnd && edit.trimEnd > trimStart ? Math.min(dur, edit.trimEnd) : dur;

      // Setup audio element
      let entry = liveAudios.get(node.id);
      const srcUrl = store.mediaUrl(node.assetPath);
      if (!entry || entry.assetPath !== node.assetPath) {
        if (entry) entry.audio.pause();
        const audio = new Audio(srcUrl);
        audio.preload = 'metadata';
        entry = { audio: audio, assetPath: node.assetPath, updateUi: function () {} };
        liveAudios.set(node.id, entry);
      }
      const audioEl = entry.audio;
      audioEl.loop = Boolean(edit.loop);
      audioEl.volume = Math.min(1, Math.max(0.05, Math.pow(10, (edit.gainDb || 0) / 20)));
      audioEl.playbackRate = Math.max(0.5, Math.min(2, Number(edit.speed || 1)));

      // 1. Visual Timeline Segments Strip
      const segments = Array.isArray(info.segments) ? info.segments : [];
      const segDomList = [];
      if (segments.length) {
        const segBar = document.createElement('div');
        segBar.className = 'maker-audio-segs';
        stopDrag(segBar);
        segments.forEach(function (seg, idx) {
          const span = Math.max(0.1, seg.end - seg.start);
          const segBtn = document.createElement('button');
          segBtn.type = 'button';
          segBtn.className = 'maker-audio-seg';
          segBtn.style.flex = String(span);
          segBtn.style.background = (seg.color || SEG_COLORS[idx % SEG_COLORS.length]) + 'cc';
          segBtn.textContent = seg.label;
          segBtn.title = seg.start.toFixed(1) + 's–' + seg.end.toFixed(1) + 's · ' + seg.label + (seg.note ? '：' + seg.note : '');
          segBtn.addEventListener('click', function (e) {
            e.stopPropagation();
            stopAllAudio(node.id);
            audioEl.currentTime = seg.start;
            void audioEl.play().catch(function () {});
            entry.updateUi();
          });
          segBar.append(segBtn);
          segDomList.push({ el: segBtn, seg: seg });
        });
        body.append(segBar);
      }

      // 2. Interactive Real Waveform
      const wave = document.createElement('div');
      wave.className = 'maker-audio-wave';
      stopDrag(wave);
      const peaks = Array.isArray(info.peaks) && info.peaks.length
        ? info.peaks
        : Array.from({ length: 72 }, function (_, i) { return 0.22 + 0.55 * Math.abs(Math.sin(i * 0.4 + 1)); });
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
        stopAllAudio(node.id);
        audioEl.currentTime = frac * dur;
        void audioEl.play().catch(function () {});
        entry.updateUi();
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
        stopAllAudio(node.id);
        if (audioEl.currentTime < trimStart || audioEl.currentTime >= trimEnd - 0.05) {
          audioEl.currentTime = trimStart;
        }
        void audioEl.play().catch(function () {});
        entry.updateUi();
      });

      const loopBtn = document.createElement('button');
      loopBtn.type = 'button';
      loopBtn.className = 'maker-audio-btn' + (edit.loop ? ' active' : '');
      loopBtn.textContent = '↻';
      loopBtn.title = '切换循环试听';
      loopBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        remember();
        node.audioInfo = Object.assign({}, info, {
          edit: Object.assign({}, edit, { loop: !edit.loop }),
        });
        markDirty();
        render();
      });

      const segBtn = document.createElement('button');
      segBtn.type = 'button';
      segBtn.className = 'maker-audio-btn' + (uiState.openPanel[node.id] === 'segments' ? ' active' : '');
      segBtn.textContent = segments.length ? '✨ 分段(' + segments.length + ')' : '✨ 智能分段';
      segBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        if (!segments.length && uiState.openPanel[node.id] !== 'segments') {
          uiState.openPanel[node.id] = 'segments';
          void runAnalyzeSegments(node.id, false);
        } else {
          uiState.openPanel[node.id] = uiState.openPanel[node.id] === 'segments' ? null : 'segments';
          render();
        }
      });

      const trimBtn = document.createElement('button');
      trimBtn.type = 'button';
      trimBtn.className = 'maker-audio-btn' + (uiState.openPanel[node.id] === 'trim' ? ' active' : '');
      trimBtn.textContent = '✂ 裁切';
      trimBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        uiState.openPanel[node.id] = uiState.openPanel[node.id] === 'trim' ? null : 'trim';
        render();
      });

      const sepBtn = document.createElement('button');
      sepBtn.type = 'button';
      sepBtn.className = 'maker-audio-btn';
      sepBtn.textContent = '🎚️ 分轨';
      sepBtn.title = 'Seed Audio 1.5 原生拆成独立人声/音效/BGM轨';
      sepBtn.disabled = Boolean(uiState.busy[node.id]);
      sepBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        void runSeparateStems(node.id);
      });

      const expBtn = document.createElement('button');
      expBtn.type = 'button';
      expBtn.className = 'maker-audio-btn';
      expBtn.textContent = '⬇ 导出';
      expBtn.title = '导出到项目 assets/audio/（带字幕与分段清单）';
      expBtn.addEventListener('click', function (e) {
        e.stopPropagation();
        void runExportNodes([node], true);
      });

      controls.append(playBtn, loopBtn, segBtn, trimBtn);
      if (cat !== 'stem') controls.append(sepBtn);
      controls.append(expBtn);
      body.append(controls);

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
        const t = audioEl.currentTime || 0;
        const pct = Math.min(1, Math.max(0, t / dur));
        head.style.left = (pct * 100).toFixed(2) + '%';
        timeLabel.textContent = formatSec(t) + ' / ' + formatSec(dur);
        playBtn.textContent = audioEl.paused ? '▶ 播放' : '⏸ 暂停';
        barEls.forEach(function (b, i) { b.classList.toggle('played', i / barEls.length <= pct); });
        segDomList.forEach(function (item) {
          item.el.classList.toggle('active', !audioEl.paused && t >= item.seg.start && t < item.seg.end);
        });
        kSpans.forEach(function (ks) {
          ks.el.classList.toggle('on', !audioEl.paused && t >= ks.s && t <= ks.e + 0.08);
          ks.el.classList.toggle('done', t > ks.e + 0.08);
        });
        if (!audioEl.paused) {
          if (t >= trimEnd - 0.03 && trimEnd < dur - 0.05) {
            if (edit.loop) audioEl.currentTime = trimStart;
            else audioEl.pause();
          }

        }
      };
      audioEl.ontimeupdate = audioEl.onplaying = function () { entry.updateUi(); };
      audioEl.onended = function () { entry.updateUi(); };
      audioEl.onpause = function () { entry.updateUi(); };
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
          inp.type = 'range';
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
          drawer.append(row);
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
          shadeL.style.width = ((ts / dur) * 100).toFixed(1) + '%';
          shadeR.style.width = (((dur - te) / dur) * 100).toFixed(1) + '%';
          audioEl.volume = Math.min(1, Math.max(0.05, Math.pow(10, (e2.gainDb || 0) / 20)));
          audioEl.playbackRate = Math.max(0.5, Math.min(2, Number(e2.speed || 1)));
        };

        addSlider('起裁点', 0, Math.max(0.1, dur - 0.2), 0.1, trimStart, formatSec, function (v) { updateEdit({ trimStart: v }); });
        addSlider('终裁点', 0.2, dur, 0.1, trimEnd, formatSec, function (v) { updateEdit({ trimEnd: v }); });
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
        aiSeg.textContent = '✨ AI 重新解析分段';
        aiSeg.onclick = function (e) { e.stopPropagation(); void runAnalyzeSegments(node.id, false); };

        const splitNow = document.createElement('button');
        splitNow.type = 'button';
        splitNow.className = 'maker-audio-btn';
        splitNow.textContent = '+ 在当前播放点切一刀';
        splitNow.onclick = function (e) {
          e.stopPropagation();
          const t = Number(Math.max(0.2, Math.min(dur - 0.2, audioEl.currentTime || dur / 2)).toFixed(2));
          remember();
          const list = (node.audioInfo && node.audioInfo.segments ? node.audioInfo.segments.slice() : []);
          const idx = list.findIndex(function (s) { return t > s.start + 0.1 && t < s.end - 0.1; });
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

          const commit = function () {
            const next = segments.slice();
            next[idx] = Object.assign({}, seg, {
              start: Math.max(0, Number(sIn.value) || 0),
              end: Math.min(dur, Math.max(0.1, Number(eIn.value) || dur)),
              label: lIn.value.trim() || '分段',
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
      modeSel.style.flex = '1';
      [
        ['timeline', '时间轴 / 多人演出 (1.5)'],
        ['voice', '角色台词 + 字级字幕 (1.5)'],
        ['ti2a', '看图生音 (1.5 TI2A)'],
        ['tav2a', '视频配声 (1.5 TAV2A)'],
        ['dubbing', '视频出海翻配 (1.5 Dubbing)'],
      ].forEach(function (pair) {
        const opt = document.createElement('option');
        opt.value = pair[0];
        opt.textContent = pair[1];
        if ((info.mode || 'timeline') === pair[0]) opt.selected = true;
        modeSel.append(opt);
      });
      const langSel = document.createElement('select');
      langSel.hidden = modeSel.value !== 'dubbing';
      [['en', '英语 EN'], ['ja', '日语 JA'], ['ko', '韩语 KO'], ['zh', '中文 ZH']].forEach(function (p) {
        const opt = document.createElement('option');
        opt.value = p[0]; opt.textContent = p[1];
        langSel.append(opt);
      });
      modeSel.onchange = function () {
        langSel.hidden = modeSel.value !== 'dubbing';
        node.audioInfo = Object.assign({}, info, { mode: modeSel.value });
        markDirty();
      };
      modeRow.append(modeSel, langSel);

      const promptArea = document.createElement('textarea');
      promptArea.placeholder = '输入时间轴脚本或音效/台词描述，例如：[0-3s] 雷电蓄力嗡鸣，[3-4.8s] 喊招「雷霆裁决，降临！」，[4.8-7s] 雷霆爆发轰鸣，[7-10s] 余波消散';
      promptArea.value = info.prompt || '';
      promptArea.oninput = function () {
        node.audioInfo = Object.assign({}, info, { prompt: promptArea.value });
      };

      const actRow = document.createElement('div');
      actRow.className = 'maker-audio-controls';
      const genBtn = document.createElement('button');
      genBtn.type = 'button';
      genBtn.className = 'maker-audio-btn primary';
      genBtn.textContent = '✨ 1.5 生成音频';
      genBtn.disabled = Boolean(uiState.busy[node.id]);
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
      impBtn.textContent = '📂 本地导入 MP3/WAV';
      impBtn.onclick = function (e) {
        e.stopPropagation();
        const picker = document.createElement('input');
        picker.type = 'file';
        picker.accept = 'audio/*,.mp3,.wav,.ogg,.m4a';
        picker.onchange = async function () {
          const f = picker.files && picker.files[0];
          if (!f || !store.importAudio) return;
          uiState.busy[node.id] = '正在导入音频…';
          render();
          try {
            const doc = current();
            const res = await store.importAudio(doc.id, f, f.type || 'audio/mpeg');
            remember();
            node.assetPath = res.relativePath;
            node.title = f.name.replace(/\\.[^.]+$/, '').slice(0, 60) || node.title;
            node.audioInfo = Object.assign({}, info, {
              duration: res.duration || 0,
              sampleRate: res.sampleRate,
              lufs: res.lufs,
              peaks: res.peaks,
              mode: 'import',
            });
            markDirty({ immediate: true });
            void runAnalyzeSegments(node.id, true);
          } catch (err) {
            setError('导入失败：' + (err && err.message ? err.message : String(err)));
          } finally {
            delete uiState.busy[node.id];
            render();
          }
        };
        picker.click();
      };
      actRow.append(genBtn, impBtn);

      const box = document.createElement('div');
      box.className = 'maker-audio-drawer';
      box.append(modeRow, promptArea, actRow);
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
      ? '自有注册 file://'
      : info.source === 'preset'
        ? '预置 speaker:// · 0槽位'
        : '本地样本（未注册）';
    badges.append(srcPill);
    body.append(badges);

    if (uiState.busy[node.id]) {
      const st = document.createElement('div');
      st.className = 'maker-audio-status';
      st.textContent = '⏳ ' + uiState.busy[node.id];
      body.append(st);
    }

    const desc = document.createElement('p');
    desc.className = 'maker-audio-desc';
    desc.textContent = info.description || info.voiceUri;
    body.append(desc);

    if (node.assetPath) {
      const wave = document.createElement('div');
      wave.className = 'maker-audio-wave';
      wave.style.height = '38px';
      stopDrag(wave);
      const peaks = Array.isArray(info.peaks) && info.peaks.length
        ? info.peaks
        : Array.from({ length: 48 }, function (_, i) { return 0.25 + 0.5 * Math.abs(Math.sin(i * 0.5)); });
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
        expAll.onclick = function (e) { e.stopPropagation(); void runExportNodes(members, true); };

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
      expAll.onclick = function (e) { e.stopPropagation(); void runExportNodes(audioPicked, true); };
      actions.append(playMix, stopMix, expAll);
      return;
    }

    // Case 4: Single audio card with linked video/animation -> Sync-Play + Offset slider!
    if (chosen.length === 1 && chosen[0].type === 'audio' && chosen[0].assetPath) {
      const aud = chosen[0];
      const linkedEdge = doc.edges.find(function (ed) {
        return (ed.to === aud.id || ed.from === aud.id) && ['audio-sync', 'audio-source'].includes(ed.kind);
      });
      const partnerId = linkedEdge ? (linkedEdge.to === aud.id ? linkedEdge.from : linkedEdge.to) : null;
      const partner = partnerId ? findNode(partnerId) : null;
      if (partner && ['video-source', 'animation', 'image'].includes(partner.type)) {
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
    importAudioFiles: importAudioFiles,
    renderCard: function (card, node) {
      if (node.type === 'audio') renderAudioCard(card, node);
      else if (node.type === 'voice') renderVoiceCard(card, node);
    },
    renderSelection: renderSelection,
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
      '  <button id="add-audio" type="button" hidden>🔊 音频卡</button>\n' +
      '  <button id="add-voice" type="button" hidden>🎭 音色卡</button>\n' +
      '  <button id="import-audio" type="button" hidden>导入音频</button>\n' +
      '  <input id="audio-file" type="file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,.mp3,.wav,.ogg,.m4a" multiple hidden>'
  );

  // 3. Inject controller factory + initialization right before wireUi
  page = replaceOnceAudio(
    page,
    '  wireUi = createCanvasWireUi({',
    AUDIO_CONTROLLER_SOURCE +
      "\n  const canvasAudioUi = canvasFeatureEnabled(host, 'audio') ? createCanvasAudioUi({\n" +
      '    store: store,\n' +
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
      "    const addAudioBtn = document.getElementById('add-audio');\n" +
      "    const addVoiceBtn = document.getElementById('add-voice');\n" +
      "    const importAudioBtn = document.getElementById('import-audio');\n" +
      "    const audioFileInput = document.getElementById('audio-file');\n" +
      '    if (addAudioBtn) { addAudioBtn.hidden = false; addAudioBtn.addEventListener("click", function () { canvasAudioUi.addAudioNode({}); }); }\n' +
      '    if (addVoiceBtn) { addVoiceBtn.hidden = false; addVoiceBtn.addEventListener("click", function () { canvasAudioUi.addVoiceNode({}); }); }\n' +
      '    if (importAudioBtn && audioFileInput) {\n' +
      '      importAudioBtn.hidden = false;\n' +
      '      importAudioBtn.addEventListener("click", function () { audioFileInput.value = ""; audioFileInput.click(); });\n' +
      '      audioFileInput.addEventListener("change", function () { if (audioFileInput.files && audioFileInput.files.length) void canvasAudioUi.importAudioFiles(audioFileInput.files); });\n' +
      '    }\n' +
      '  }\n' +
      '  wireUi = createCanvasWireUi({'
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
    '      if (canvasAudioUi) canvasAudioUi.renderSelection(chosen, selectionMenu, selectionToolbar);\n      positionSelectionToolbar();\n    }\n    decorateWebCards();'
  );

  return page;
}
