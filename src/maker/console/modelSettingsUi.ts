export const modelSettingsScript = String.raw`
let activeSettingsTab = new URLSearchParams(location.search).get('tab') === 'models' ? 'models' : 'preferences';
let activePreferenceScope = 'global';

function createWorkbenchSettingsCard(epoch) {
  const workbenchPanel = node('section',undefined,'card settings-panel');
  workbenchPanel.id = 'workbench-settings';
  const head = node('div',undefined,'settings-panel-head');
  const titleWrap = node('div');
  titleWrap.append(
    node('h2','偏好设置'),
    node('p','按你的习惯一次设好，AI 在构建预览、素材创作和界面调整时自动按偏好执行。','muted')
  );
  head.append(titleWrap);

  const scopeBar = node('div',undefined,'pref-scope-bar');
  const scopeInfo = node('span','','muted pref-scope-info');
  const scopeControls = node('div',undefined,'pref-scope-controls');
  const resetAllBtn = button('恢复继承',() => {},{className:'link-btn pref-reset-btn'});
  resetAllBtn.hidden = true;
  const scopeSeg = node('div',undefined,'pref-seg');
  const scopeProjectBtn = node('button','当前项目','pref-seg-btn');
  scopeProjectBtn.type = 'button';
  const scopeGlobalBtn = node('button','所有项目','pref-seg-btn');
  scopeGlobalBtn.type = 'button';
  scopeSeg.append(scopeProjectBtn, scopeGlobalBtn);
  scopeControls.append(resetAllBtn, scopeSeg);
  scopeBar.append(scopeInfo, scopeControls);

  const list = node('div',undefined,'pref-list');
  const workbenchStatus = node('p','','muted');
  workbenchPanel.append(head, scopeBar, list, workbenchStatus);

  const projectKey = selected || '';
  if (!projectKey) activePreferenceScope = 'global';
  else if (activePreferenceScope !== 'project' && activePreferenceScope !== 'global') activePreferenceScope = 'project';

  let currentData = null;
  let saving = false;

  const PREF_ROWS = [
    {
      key: 'buildPreviewPreference',
      title: '查看改动效果（构建与预览）',
      desc: '日常改完看效果默认走秒级本地预览，全部完成后再提交构建；多人联机改服务端代码时仍需提交构建才生效。',
      unsetNote: '尚未设置：首次在对话中看效果/构建时会提示选择一次',
      options: [
        { value: 'local_preview', label: '本地预览（推荐）' },
        { value: 'remote_build', label: '提交构建' },
        { value: 'ask', label: '每次询问' },
      ],
    },
    {
      key: 'canvasCreationPreference',
      title: '素材创作（生图 / 视频 / 3D / 音频）',
      desc: '决定优先拉起自由画布可视化创作，还是在对话中直接生成落盘。',
      options: [
        { value: 'canvas', label: '自由画布（推荐）' },
        { value: 'direct_chat', label: '对话直出' },
        { value: 'ask', label: '每次询问' },
      ],
    },
    {
      key: 'uiWorkflowPreference',
      title: '游戏 UI 制作与布局',
      desc: '新建整页界面或精调布局时，优先走画布拆分与 UI 编辑器，还是由 AI 直接改代码。',
      options: [
        { value: 'workbench_ui', label: '可视化 UI（推荐）' },
        { value: 'code_direct', label: '直接改代码' },
        { value: 'ask', label: '每次询问' },
      ],
    },
  ];

  const getApiUrl = () => '/api/settings/workbench' + (projectKey ? '?project=' + encodeURIComponent(projectKey) : '');

  const currentScopeValues = () => {
    if (!currentData) return {};
    if (activePreferenceScope === 'project' && projectKey) {
      return currentData.effective || currentData;
    }
    return currentData.global || currentData;
  };

  const isKeyOverridden = (key) =>
    Boolean(projectKey && Array.isArray(currentData?.overriddenKeys) && currentData.overriddenKeys.includes(key));

  const savePreference = async (payload, doneText) => {
    if (saving) return;
    saving = true;
    workbenchStatus.className = 'muted';
    workbenchStatus.textContent = '正在保存…';
    renderRows();
    try {
      const saved = await api(getApiUrl(), { method: 'PUT', body: payload });
      if (page !== 'settings' || epoch !== viewEpoch) return;
      currentData = saved;
      workbenchStatus.className = 'muted';
      workbenchStatus.textContent = doneText || '偏好设置已保存。';
    } catch (err) {
      if (page !== 'settings' || epoch !== viewEpoch) return;
      workbenchStatus.className = 'bad';
      workbenchStatus.textContent = err.message;
    } finally {
      saving = false;
      if (page === 'settings' && epoch === viewEpoch) renderRows();
    }
  };

  const renderRows = () => {
    const hasProject = Boolean(projectKey);
    const overrides = Array.isArray(currentData?.overriddenKeys) ? currentData.overriddenKeys : [];
    scopeProjectBtn.hidden = !hasProject;
    scopeProjectBtn.className = 'pref-seg-btn' + (activePreferenceScope === 'project' ? ' is-active' : '');
    scopeGlobalBtn.className = 'pref-seg-btn' + (activePreferenceScope === 'global' ? ' is-active' : '');
    scopeProjectBtn.textContent = overrides.length ? '当前项目 · ' + overrides.length : '当前项目';
    scopeProjectBtn.disabled = saving || !hasProject;
    scopeGlobalBtn.disabled = saving;

    const showReset = hasProject && activePreferenceScope === 'project' && overrides.length > 0;
    resetAllBtn.hidden = !showReset;
    resetAllBtn.disabled = saving;
    scopeInfo.textContent = !hasProject
      ? '全局默认设置（对本机所有 Maker 项目生效）'
      : activePreferenceScope === 'project'
        ? (overrides.length ? '仅对当前项目生效，优先于全局默认' : '当前项目正继承全局默认，修改任意项将只覆盖本项目')
        : '全局默认设置（未单独覆盖的项目都会继承此处设置）';

    const vals = currentScopeValues();
    const children = [];

    for (const rowDef of PREF_ROWS) {
      const row = node('div',undefined,'pref-row');
      const meta = node('div',undefined,'pref-row-meta');
      const titleLine = node('div',undefined,'pref-row-title');
      titleLine.append(node('strong', rowDef.title));
      if (activePreferenceScope === 'project' && isKeyOverridden(rowDef.key)) {
        titleLine.append(node('span','本项目','pref-override-badge'));
      }
      meta.append(titleLine, node('p', rowDef.desc, 'muted pref-row-desc'));
      const val = vals[rowDef.key];
      if (rowDef.unsetNote && val === 'unset') {
        meta.append(node('p', rowDef.unsetNote, 'pref-unset-note'));
      }
      const seg = node('div',undefined,'pref-seg');
      for (const opt of rowDef.options) {
        const btn = node('button', opt.label, 'pref-seg-btn' + (val === opt.value ? ' is-active' : ''));
        btn.type = 'button';
        btn.disabled = saving || !currentData;
        btn.onclick = () => {
          if (val === opt.value) return;
          const scope = hasProject ? activePreferenceScope : 'global';
          void savePreference({
            scope,
            ...(scope === 'project' ? { projectKey } : {}),
            patch: { [rowDef.key]: opt.value },
          }, '已更新「' + rowDef.title + '」为 ' + opt.label + '。');
        };
        seg.append(btn);
      }
      row.append(meta, seg);
      children.push(row);
    }

    const autoRow = node('div',undefined,'pref-row');
    const autoMeta = node('div',undefined,'pref-row-meta');
    const autoTitleLine = node('div',undefined,'pref-row-title');
    autoTitleLine.append(node('strong','自动开启 制造工作台'));
    if (activePreferenceScope === 'project' && isKeyOverridden('autoOpenWorkbench')) {
      autoTitleLine.append(node('span','本项目','pref-override-badge'));
    }
    autoMeta.append(
      autoTitleLine,
      node('p','默认开启。启动 Maker MCP 进入已绑定项目或需要画布时自动拉起工作台（已打开标签页自动复用）；关闭后仅主动要求时打开。','muted pref-row-desc')
    );
    const autoLabel = node('label',undefined,'checkbox-row pref-toggle-wrap');
    const autoOpenInput = node('input');
    autoOpenInput.id = 'workbench-auto-open';
    autoOpenInput.type = 'checkbox';
    autoOpenInput.checked = vals.autoOpenWorkbench !== false;
    autoOpenInput.disabled = saving || !currentData;
    autoOpenInput.onchange = () => {
      const nextValue = autoOpenInput.checked;
      const scope = hasProject ? activePreferenceScope : 'global';
      void savePreference({
        scope,
        ...(scope === 'project' ? { projectKey } : {}),
        patch: { autoOpenWorkbench: nextValue },
      }, nextValue ? '已开启自动打开制造工作台。' : '已关闭自动打开，仅在你主动要求时开启。');
    };
    autoLabel.append(autoOpenInput, node('span', autoOpenInput.checked ? '已开启' : '已关闭'));
    autoRow.append(autoMeta, autoLabel);
    children.push(autoRow);

    replace(list, children);
  };

  scopeProjectBtn.onclick = () => {
    if (!projectKey || activePreferenceScope === 'project') return;
    activePreferenceScope = 'project';
    renderRows();
  };
  scopeGlobalBtn.onclick = () => {
    if (activePreferenceScope === 'global') return;
    activePreferenceScope = 'global';
    renderRows();
  };
  resetAllBtn.onclick = () => {
    const overrides = Array.isArray(currentData?.overriddenKeys) ? currentData.overriddenKeys : [];
    if (!projectKey || !overrides.length) return;
    void savePreference({
      scope: 'project',
      projectKey,
      resetKeys: overrides,
    }, '当前项目已恢复继承全局默认偏好。');
  };

  renderRows();
  void api(getApiUrl()).then(wb => {
    if (page !== 'settings' || epoch !== viewEpoch) return;
    currentData = wb;
    if (projectKey && Array.isArray(wb.overriddenKeys) && wb.overriddenKeys.length > 0) {
      activePreferenceScope = 'project';
    }
    renderRows();
  }).catch(err => {
    if (page !== 'settings' || epoch !== viewEpoch) return;
    workbenchStatus.className = 'bad';
    workbenchStatus.textContent = err.message;
  });
  return workbenchPanel;
}

async function renderSettingsPage() {
  const currentProjectKey = selected || '';
  const existingShell = $('settings-shell');
  if (existingShell && existingShell.dataset?.projectKey === currentProjectKey) return;
  const epoch = viewEpoch;
  const shell = node('div',undefined,'settings-shell');
  shell.id = 'settings-shell';
  shell.dataset.projectKey = currentProjectKey;

  const tabBar = node('div',undefined,'settings-tabs');
  tabBar.setAttribute('role','tablist');
  tabBar.setAttribute('aria-label','设置分类');

  const prefTabBtn = node('button','偏好设置','settings-tab');
  prefTabBtn.id = 'settings-tab-preferences';
  prefTabBtn.type = 'button';
  prefTabBtn.setAttribute('role','tab');

  const modelTabBtn = node('button','模型设置','settings-tab');
  modelTabBtn.id = 'settings-tab-models';
  modelTabBtn.type = 'button';
  modelTabBtn.setAttribute('role','tab');

  tabBar.append(prefTabBtn, modelTabBtn);
  const tabBody = node('div',undefined,'settings-tab-body');
  tabBody.id = 'settings-tab-body';
  shell.append(tabBar, tabBody);
  replace($('view'),[shell]);

  const showTab = async (tab) => {
    activeSettingsTab = tab === 'models' ? 'models' : 'preferences';
    const isPref = activeSettingsTab === 'preferences';
    prefTabBtn.className = 'settings-tab' + (isPref ? ' is-active' : '');
    prefTabBtn.setAttribute('aria-selected', String(isPref));
    modelTabBtn.className = 'settings-tab' + (!isPref ? ' is-active' : '');
    modelTabBtn.setAttribute('aria-selected', String(!isPref));
    if (isPref) {
      replace(tabBody, [createWorkbenchSettingsCard(epoch)]);
    } else {
      await renderVisionSettings(tabBody);
    }
  };

  prefTabBtn.onclick = () => { void showTab('preferences'); };
  modelTabBtn.onclick = () => { void showTab('models'); };
  await showTab(activeSettingsTab);
}

async function renderVisionSettings(targetContainer) {
  const host = targetContainer || $('view');
  if (!targetContainer && $('ui-vision-settings')) return;
  const epoch = viewEpoch;
  const panel = node('section',undefined,'card');
  panel.id = 'ui-vision-settings';
  panel.append(node('h2','模型设置'));
  replace(host,[panel]);
  const status = node('p','','muted');
  const field = (title,input) => { const label = node('label',undefined,'model-setting-field'); label.append(node('span',title),input); return label; };
  try {
    const settingsUrl = '/api/settings/models' + (selected ? '?project=' + encodeURIComponent(selected) : '');
    let settings = await api(settingsUrl);
    if (page !== 'settings' || epoch !== viewEpoch) return;
    const body = node('div');
    panel.append(body,status);
    const save = async input => {
      settings = await api(settingsUrl,{method:'PUT',body:input});
      status.textContent = '';
    };
    const audioCheck = readFields => {
      let revision = 0;
      const feedback = node('p','','model-audio-check-result');
      feedback.setAttribute('role','status');
      const check = button('检测连接',async()=>{
        const current = ++revision;
        check.disabled = true;
        feedback.className = 'model-audio-check-result muted';
        feedback.textContent = '正在查询模型目录…';
        try {
          const result = await api('/api/settings/models/audio/check',{method:'POST',body:readFields()});
          if(current !== revision) return;
          feedback.className = 'model-audio-check-result ' + (result.modelVisible ? 'good' : 'pending');
          feedback.textContent = result.modelVisible ? '连接成功，已查到 Seed Audio 1.5。' : '连接成功，但模型目录未列出 Seed Audio 1.5。';
        } catch(failure) {
          if(current !== revision) return;
          feedback.className = 'model-audio-check-result bad';
          feedback.textContent = failure.message;
        } finally { if(current === revision) check.disabled = false; }
      });
      check.title = '只查询模型目录，不生成音频';
      return {check,feedback,clear:()=>{ revision++; feedback.textContent=''; check.disabled=false; }};
    };
    const editProfile = (profile,kind) => {
      const audio = kind === 'audio';
      const dialogTitle = audio ? (profile ? '编辑豆包音频' : '配置豆包音频') : (profile ? '编辑 API' : '新增 API');
      const dialog = node('dialog',undefined,'model-api-dialog');
      dialog.setAttribute('aria-label',dialogTitle);
      const form = node('form');
      const title = node('h2',dialogTitle);
      const name = node('input'); name.value = profile?.name || (audio ? settings.audio.name : ''); name.maxLength = 80; name.required = true; name.placeholder = audio ? '给这个连接起个名字' : '例如 GPT';
      const base = node('input'); base.value = profile?.baseUrl || (audio ? settings.audio.baseUrl : ''); base.type = 'url'; base.required = true; base.placeholder = audio ? settings.audio.baseUrl : 'https://api.example.com/v1';
      const key = node('input'); key.type = 'password'; key.autocomplete = 'new-password'; key.maxLength = 4096; key.required = !profile; key.placeholder = profile ? '已保存，留空不修改' : 'API Key';
      const model = node('input'); model.value = profile?.model || ''; model.maxLength = 120; model.required = !audio; model.placeholder = '填写模型 ID';
      const error = node('p','','bad');
      const actions = node('div',undefined,'actions model-api-actions');
      const submit = button('保存',()=>{},{className:'primary'}); submit.type = 'submit';
      const cancel = button('取消',()=>dialog.close());
      let busy = false;
      dialog.addEventListener('cancel',event=>{ if(busy) event.preventDefault(); });
      dialog.addEventListener('close',()=>{ key.value = ''; dialog.remove(); });
      actions.append(cancel,submit);
      if(profile) actions.prepend(button('删除',async()=>{
        if(!await consoleConfirm({title:'删除 API 配置？',message:'确定删除 API 配置「'+profile.name+'」？删除后无法恢复。',confirmText:'确认删除',tone:'danger',allowNested:true})) return;
        busy = true; Array.from(form.elements).forEach(item=>item.disabled=true);
        try { await save(audio ? {action:'delete-audio'} : {action:'delete-profile',id:profile.id}); dialog.close(); renderChoices(); }
        catch(failure) { error.textContent = failure.message; }
        finally { busy=false; Array.from(form.elements).forEach(item=>item.disabled=false); }
      },{className:'model-api-delete'}));
      const modelHint = node('p','填写服务商提供的准确模型 ID。API Key 本身不能确定模型名称；画布会使用此配置中的模型。','muted');
      form.append(title,field('名称',name),field('Base URL',base),field('API Key',key));
      if(audio) {
        const probe = audioCheck(()=>({baseUrl:base.value.trim(),apiKey:key.value}));
        const testRow = node('div',undefined,'model-audio-check');
        testRow.append(probe.check,probe.feedback); form.append(testRow);
        base.addEventListener('input',probe.clear); key.addEventListener('input',probe.clear);
      }
      if(!audio) form.append(field('模型名称',model),modelHint);
      form.append(error,actions);
      if(audio && profile) base.oninput = () => {
        const changed = base.value.trim().replace(/\/+$/, '') !== profile.baseUrl;
        key.required = changed;
        key.placeholder = changed ? '地址已更改，请重新填写 API Key' : '已保存，留空不修改';
      };
      form.onsubmit = async event => {
        event.preventDefault(); if(busy) return;
        busy=true; Array.from(form.elements).forEach(item=>item.disabled=true);
        try {
          const fields = {name:name.value.trim(),baseUrl:base.value.trim(),apiKey:key.value};
          await save(audio ? {action:'save-audio',...fields} : {action:'save-profile',...(profile ? {id:profile.id} : {}),...fields,model:model.value.trim()});
          key.value = '';
          if(!audio && !profile) {
            const saved = settings.profiles.find(item=>item.name===name.value.trim());
            if(saved) await save({action:'select',kind,source:'custom',profileId:saved.id});
          }
          dialog.close(); renderChoices();
        } catch(failure) { error.textContent = failure.message; }
        finally { busy=false; Array.from(form.elements).forEach(item=>item.disabled=false); }
      };
      dialog.append(form); document.body.append(dialog); dialog.showModal(); (audio && !profile ? key : name).focus();
    };
    const renderChoices = () => {
      body.replaceChildren();
      for(const kind of ['vision','generation']) {
        const selection = settings[kind];
        const section = node('div',undefined,'model-settings-choice');
        const source = node('select');
        const choices = kind==='vision' ? [/* Retired vision choices: ['local','本地模型（仅限 CLI 调用）'], ['chatgpt-web','ChatGPT 网页识图'] */ ['server',selection.serverAvailable ? 'Server API' : 'Server API（暂不可用）'],['custom','自定义 API']] : [['maker','Maker MCP 生图'],['local','本地模型（仅限 CLI 调用）'],['custom','自定义 API']];
        choices.forEach(([value,label])=>{const option=node('option',label);option.value=value;option.disabled=kind==='vision' && value==='server' && !selection.serverAvailable;source.append(option);});
        source.value=selection.source;
        const custom=node('div',undefined,'actions model-settings-custom');
        const profiles=node('select'); profiles.setAttribute('aria-label',(kind==='vision'?'识图':'生图')+' API 配置');
        const empty=node('option','选择已保存的 API'); empty.value=''; profiles.append(empty);
        settings.profiles.forEach(profile=>{const option=node('option',profile.name+' · '+profile.model);option.value=profile.id;profiles.append(option);});
        profiles.value=selection.profileId || '';
        const add=button('新增',()=>editProfile(null,kind));
        const edit=button('编辑',()=>{ const profile=settings.profiles.find(item=>item.id===profiles.value); if(profile) editProfile(profile,kind); });
        const sync=()=>{
          custom.hidden=source.value!=='custom';edit.disabled=profiles.disabled || !profiles.value;
        };
        const select = async () => {
          sync(); if(source.value==='custom' && !profiles.value) return;
          source.disabled=profiles.disabled=add.disabled=edit.disabled=true;
          sync();
          try { await save({action:'select',kind,source:source.value,profileId:profiles.value}); renderChoices(); }
          catch(failure) { status.className='bad';status.textContent=failure.message; source.value=selection.source;profiles.value=selection.profileId || ''; }
          finally {source.disabled=profiles.disabled=add.disabled=false;sync();}
        };
        source.onchange=select; profiles.onchange=select;
        custom.append(profiles,add,edit);
        section.append(field(kind==='vision'?'识图方式':'生图方式',source),custom);
        if(kind==='generation') section.append(node('p',selection.source==='maker' ? '画布模型选项来自 Maker MCP，自动选项使用服务默认模型。' : selection.source==='custom' ? '画布使用所选 API 配置中的模型；修改配置后重新打开图片参数即可刷新。' : '由当前 AI 客户端生成后导入画布。','muted'));
        if(kind==='vision' && selection.selectedSource==='server' && !selection.serverAvailable) section.append(node('p','当前项目的 Server API 暂不可用，请恢复接口或选择自定义 API；不会切换到本地 AI 或网页识图。','muted'));
        // Retired website guidance, retained but not rendered.
        // if(kind==='vision' && selection.source==='chatgpt-web') section.append(node('p','由当前 AI 使用已有浏览器完成 ChatGPT 网页识图，无需安装执行器。登录可选：未登录时可选择直接识图，或登录后识图；未登录无法选择模型，识别质量和 Bbox 准确度可能有偏差。已登录则沿用当前模型和思考程度。图片会上传至 ChatGPT，受网页额度限制。','muted'));
        body.append(section);sync();
      }
      if(settings.audio) {
        const audio = settings.audio;
        const saved = audio.source === 'saved';
        const row = node('div',undefined,'model-settings-choice model-audio-row');
        const details = node('div',undefined,'model-audio-details');
        const label = node('h3','豆包音频');
        const summary = saved ? audio.name + ' · ' + new URL(audio.baseUrl).host : audio.source === 'environment' ? '使用本机环境变量' : '尚未配置';
        details.append(label,node('p','Seed Audio 1.5 · '+summary,'muted'));
        const configure = button(saved ? '编辑配置' : '配置 API',()=>editProfile(saved ? audio : null,'audio'));
        const buttons = node('div',undefined,'actions');
        if(audio.source !== 'none') {
          const probe = audioCheck(()=>({baseUrl:audio.baseUrl}));
          buttons.append(probe.check); details.append(probe.feedback);
        }
        buttons.append(configure); row.append(details,buttons); body.append(row);
      }
    };
    renderChoices();
  } catch(error) { status.className='bad';status.textContent=error.message;panel.append(status); }
}
`;
