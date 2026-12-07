export const modelSettingsScript = String.raw`
function createWorkbenchSettingsCard(epoch) {
  const workbenchPanel = node('section',undefined,'card');
  workbenchPanel.id = 'workbench-settings';
  workbenchPanel.append(node('h2','制造工作台'));
  const workbenchRow = node('label',undefined,'checkbox-row');
  workbenchRow.style.display = 'flex';
  workbenchRow.style.alignItems = 'center';
  workbenchRow.style.gap = '8px';
  workbenchRow.style.cursor = 'pointer';
  const autoOpenInput = node('input');
  autoOpenInput.id = 'workbench-auto-open';
  autoOpenInput.type = 'checkbox';
  autoOpenInput.checked = true;
  autoOpenInput.disabled = true;
  workbenchRow.append(autoOpenInput, node('span','自动开启 制造工作台'));
  const workbenchHint = node(
    'p',
    '默认开启。勾选时，初始化或在 AI 开发需要画布等能力时会自动打开制造工作台（同项目已打开则直接复用，不重复弹新标签页）；取消勾选后，仅在你主动对话要求打开时才会开启。',
    'muted'
  );
  const workbenchStatus = node('p','','muted');
  workbenchPanel.append(workbenchRow, workbenchHint, workbenchStatus);

  void api('/api/settings/workbench').then(wb => {
    if (page !== 'settings' || epoch !== viewEpoch) return;
    autoOpenInput.checked = wb.autoOpenWorkbench !== false;
    autoOpenInput.disabled = false;
  }).catch(err => {
    if (page !== 'settings' || epoch !== viewEpoch) return;
    autoOpenInput.disabled = false;
    workbenchStatus.className = 'bad';
    workbenchStatus.textContent = err.message;
  });
  autoOpenInput.onchange = async () => {
    const nextValue = autoOpenInput.checked;
    autoOpenInput.disabled = true;
    workbenchStatus.className = 'muted';
    workbenchStatus.textContent = '正在保存…';
    try {
      const saved = await api('/api/settings/workbench', {
        method: 'PUT',
        body: { autoOpenWorkbench: nextValue },
      });
      if (page !== 'settings' || epoch !== viewEpoch) return;
      autoOpenInput.checked = saved.autoOpenWorkbench !== false;
      workbenchStatus.className = 'muted';
      workbenchStatus.textContent = autoOpenInput.checked
        ? '已开启自动打开制造工作台。'
        : '已关闭自动打开，仅在你主动要求时开启。';
    } catch (err) {
      if (page !== 'settings' || epoch !== viewEpoch) return;
      autoOpenInput.checked = !nextValue;
      workbenchStatus.className = 'bad';
      workbenchStatus.textContent = err.message;
    } finally {
      if (page === 'settings' && epoch === viewEpoch) autoOpenInput.disabled = false;
    }
  };
  return workbenchPanel;
}
async function renderSettingsPage() {
  if ($('workbench-settings') && $('ui-vision-settings')) return;
  const epoch = viewEpoch;
  const workbenchPanel = createWorkbenchSettingsCard(epoch);
  await renderVisionSettings();
  if (page !== 'settings' || epoch !== viewEpoch) return;
  if (!$('workbench-settings') && $('view')) {
    const vision = $('ui-vision-settings');
    if (vision && typeof $('view').prepend === 'function') {
      $('view').prepend(workbenchPanel);
    } else if (typeof $('view').append === 'function') {
      $('view').append(workbenchPanel);
    }
  }
}
async function renderVisionSettings() {
  if ($('ui-vision-settings')) return;
  const epoch = viewEpoch;
  const panel = node('section',undefined,'card');
  panel.id = 'ui-vision-settings';
  panel.append(node('h2','模型设置'));
  replace($('view'),[panel]);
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
