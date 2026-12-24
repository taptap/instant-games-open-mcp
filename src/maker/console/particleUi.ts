export const particleStyles = String.raw`
main[data-view="particles"]{max-width:none;padding:0;height:100%;overflow:auto}
.fx-shell{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(355px,1fr);height:100%;background:var(--surface);container-type:inline-size}
.fx-browser,.fx-details{display:flex;min-height:0;flex-direction:column;gap:12px;padding:18px;overflow:auto;min-width:0}
.fx-details{border-left:1px solid var(--border);background:color-mix(in srgb,var(--bg) 48%,var(--surface))}
.fx-row{display:flex;align-items:center;flex-wrap:wrap;gap:6px}
.fx-row button,.fx-row select{font-size:12px;padding:4px 10px;min-height:28px}
.fx-tabs{padding-bottom:10px;border-bottom:1px solid var(--border)}
.fx-tabs strong{margin-right:auto;font-size:16px}
.fx-tabs button{font-size:13px}
.fx-filters{display:grid;gap:8px}
.fx-filters .fx-row:first-of-type button{border-radius:var(--radius-pill)}
.fx-shell button[aria-pressed=true]{border-color:var(--primary);background:color-mix(in srgb,var(--primary) 10%,var(--soft));color:var(--text)}
.fx-meta,.fx-status{color:var(--muted);font-size:12px;overflow-wrap:anywhere}
.fx-status{display:flex;align-items:center;gap:8px}
.fx-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,223px),1fr));align-content:start;gap:8px;overflow:auto;min-height:0;flex:1;padding-right:3px}
.fx-card{padding:9px;gap:10px;justify-content:flex-start;text-align:left;min-width:0;background:transparent;border:1px solid var(--border);border-radius:10px;min-height:76px}
.fx-thumb{height:56px;width:76px;flex:none;display:grid;place-items:center;background:black;color:#b9bdc9;border-radius:6px;overflow:hidden;font-size:11px}
.fx-thumb img{width:100%;height:100%;object-fit:contain;min-height:0;grid-area:1/1}
.fx-thumb>*{grid-area:1/1}
.fx-info{min-width:0;display:grid;gap:4px}
.fx-info strong,.fx-info small{white-space:nowrap;text-overflow:ellipsis;overflow:hidden}
.fx-tags{display:flex;gap:4px;overflow:hidden}
.fx-tags span{color:var(--muted);background:var(--soft);font-size:11px;padding:2px 5px;white-space:nowrap;border-radius:4px}
.fx-tags span:first-child{color:var(--text)}
.fx-stage{position:relative;min-height:240px;flex:1;max-height:540px;overflow:hidden;border-radius:12px;background:#101117;color:#c7cad5}
.fx-stage iframe,.fx-veil{position:absolute;inset:0;width:100%;height:100%;border:0}
.fx-veil{background:#101117;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;text-align:center;padding:16px;font-size:13px}
.fx-form{border-top:1px solid var(--border);padding-top:14px;display:grid;gap:8px;overflow-wrap:anywhere}
.fx-form input,.fx-filters input{width:100%;min-width:0}
.fx-form .fx-row input{flex:1 1 170px}
.fx-form .fx-row button{min-height:34px}
.fx-details strong{overflow-wrap:anywhere}
.fx-error{color:var(--danger)}
.fx-list>.fx-status,.fx-list>.fx-more{grid-column:1/-1}
@container (max-width:1040px){.fx-thumb{width:60px;height:48px}.fx-tags{flex-wrap:wrap;max-height:21px}.fx-card{padding:7px;gap:7px}}
body:has(main[data-view="particles"]:not([hidden])) .mxs-corner-ornament{display:none}
@media(max-width:950px){.fx-shell{grid-template-columns:minmax(0,1fr);height:auto;min-height:100%}.fx-details{grid-row:1;border-left:none;border-bottom:1px solid var(--border)}.fx-stage{flex:none;height:33vh}.fx-list{overflow:visible}.fx-browser{overflow:visible}}
`;

export const particleScript = String.raw`
let particleSession;
function cleanupParticles(){
  particleSession?.dispose();
  particleSession = null;
}
function renderParticles(effectPath){
  if(particleSession?.key === selected && particleSession.shell.isConnected) return;
  cleanupParticles();
  const project = currentProject(), key = selected, base = projectPath(key,'/particles/');
  const shell=node('section',undefined,'fx-shell');
  const browser=node('div',undefined,'fx-browser'), details=node('aside',undefined,'fx-details');
  const tabs=node('div',undefined,'fx-row fx-tabs'), filters=node('div',undefined,'fx-filters');
  const status=node('div',undefined,'fx-status'), list=node('div',undefined,'fx-list');
  const title=node('strong','选择特效'), stage=node('div',undefined,'fx-stage');
  const controls=node('div',undefined,'fx-row'), form=node('div',undefined,'fx-form');
  status.setAttribute('role','status');
  browser.append(tabs,filters,status,list);
  details.append(title,stage,controls,form);
  shell.append(browser,details);
  replace($('view'),[shell]);
  const category={combat:'战斗打击',magic:'法术能量',environment:'环境氛围',ui:'界面反馈',general:'通用特效'};
  const themes={ember_hellfire:'地狱余烬',storm_lightning:'雷霆风暴',void_abyss:'虚空深渊',arcane_astral:'奥术星界',solar_gold:'曜金圣光',azure_anime:'苍蓝动漫',soul_necrotic:'幽魂死灵',crimson_blood:'绯红鲜血',blight_venom:'剧毒瘟疫',sacred_radiance:'圣洁光辉',glacial_frost:'冰霜寒冰',cyber_cyan:'赛博青蓝',meadow_nature:'自然森语',sakura_cel:'樱花赛璐璐',earthen_rock:'大地岩石',mecha_amber:'机甲琥珀',plasma_magenta:'等离子品红',candy_prism:'糖果棱镜'};
  const families={df_melee_slash:'近战斩击',df_ground_slam:'震地裂隙',df_nova_burst:'环形冲击波',df_sky_pillar:'天降光柱',df_vortex_singularity:'引力漩涡',df_rune_circle:'地面法阵',df_projectile_impact:'弹道爆破',df_channel_spray:'引导喷涌',df_aura_shield:'护盾光环',df_status_debuff:'异常状态',df_boss_telegraph:'Boss 预警',df_dark_env_loot:'环境战利品',uni_anime_slash:'二次元刀光',uni_anime_magic:'二次元魔导',uni_scifi_weapon:'科幻武器',uni_scifi_tech:'科幻机甲',uni_casual_merge:'休闲合成',uni_gacha_reward:'抽卡奖励',uni_micro_interact:'微交互反馈',uni_micro_env:'小尺度环境'};
  const query = new URLSearchParams();
  let local=false, closed=false, searchTimer, sequence=0, requestId=0, active, frame, ready=false, pending, watchdog, failed=false;
  const veil=node('div','请选择一个粒子特效','fx-veil');
  stage.append(veil);
  let previewRequest, listRequest;
  function stopPreview(){
    previewRequest?.abort();
    previewRequest=null;
    pending=null;
    clearTimeout(watchdog);
    if(ready)send({type:'clearEffect'});
  }
  const send = message => frame?.contentWindow?.postMessage(message,'*');
  function control(action,value=0){send({type:'liveControl',requestId,action,value});}
  const play=button('暂停',()=>control('togglePlay'));
  const loop=button('循环',()=>{
    const on=loop.getAttribute('aria-pressed')!=='true';
    loop.setAttribute('aria-pressed',String(on));control('setLoop',Number(on));
  });
  loop.setAttribute('aria-pressed','true');
  function selectBox(label,items,onchange){
    const box=node('select');box.setAttribute('aria-label',label);
    for(const [value,text] of Object.entries(items)) box.append(new Option(text,value));
    box.onchange=()=>onchange(box.value);return box;
  }
  const speed=selectBox('播放速度',{'1':'1×','0.5':'0.5×','0.25':'0.25×','0.1':'0.1×'},value=>control('setSpeed',Number(value)));
  const camera=selectBox('视角',{1:'主视',2:'顶视',3:'侧视',4:'正视'},value=>control('setCamera',Number(value)));
  const clock=node('span','','fx-meta');
  const seek=node('input');seek.type='range';seek.step='0.01';seek.min='0';seek.value='0';seek.style.width='100%';seek.setAttribute('aria-label','播放进度');
  seek.oninput=()=>control('seek',Number(seek.value));
  controls.append(seek,play,button('重播',()=>control('replay')),loop,speed,camera,clock);
  function apply(){
    if(!ready || !pending || failed) return;
    veil.textContent='正在准备特效…';
    const files=pending.files.map(f=>({path:f.path,data:Uint8Array.from(atob(f.data),c=>c.charCodeAt(0)).buffer}));
    frame.contentWindow.postMessage({type:'loadBundle',requestId,bundleId:active.id,entry:pending.entry,duration:pending.duration,preserve:false,targetTime:-1,files},'*',files.map(f=>f.data));
    pending=null;
  }
  function fail(message,restart=false){
    stopPreview();failed=true;controls.hidden=true;veil.hidden=false;
    if(restart){frame?.remove();frame=null;ready=false;}
    veil.replaceChildren(node('span',message),button('重试预览',()=>preview(active)));
  }
  function onMessage(event){
    if(!frame || event.source!==frame.contentWindow || event.origin!=='null') return;
    const m=event.data;
    if(!m || (m.requestId!=null && m.requestId!==requestId)) return;
    if(m.type==='engineReady'){ready=true;apply();return;}
    if(m.type==='liveError' && m.requestId==null){
      if(active) fail(typeof m.error==='string'?m.error:'引擎启动失败',true);
      else {frame.remove();frame=null;ready=false;}
      return;
    }
    if(!active || failed) return;
    if(m.type==='engineProgress' && typeof m.text==='string') veil.textContent=m.text || '正在加载引擎…';
    if(m.type==='liveKey' && m.eventType==='keydown' && !m.repeat){
      if(m.code==='Space') control('togglePlay');
      if(m.code==='KeyR') control('replay');
    }
    if(m.type==='liveError') fail(typeof m.error==='string'?m.error:'预览失败');
    if(m.type==='warmupReady'){
      if(m.hasError) return fail('特效加载失败，请检查资源引用。');
      clearTimeout(watchdog);veil.hidden=true;controls.hidden=false;
      if(!m.skipStartPlayback) send({type:'startPlayback',requestId});
      control('setLoop',Number(loop.getAttribute('aria-pressed')==='true'));
      control('setSpeed',Number(speed.value));control('setCamera',Number(camera.value));
    }
    if(m.type==='liveState'){
      if(m.error) return fail(String(m.error),true);
      if(!Number.isFinite(m.time)||!Number.isFinite(m.duration))return;
      play.textContent=m.paused?'播放':'暂停';play.setAttribute('aria-label',play.textContent);
      seek.max=m.duration;if(!seek.matches(':active'))seek.value=m.time;
      clock.textContent=m.time.toFixed(2)+' / '+m.duration.toFixed(2)+' s';
    }
  }
  window.addEventListener('message',onMessage);
  async function preview(item){
    const id=++requestId;
    stopPreview();previewRequest=new AbortController();
    controls.hidden=true;veil.hidden=false;veil.textContent='正在加载粒子资源…';
    watchdog=setTimeout(()=>fail('预览超时，请检查网络和浏览器 WebGPU 支持。',true),60000);
    failed=false;
    if(!frame){
      frame=node('iframe');frame.title='UrhoX 3D 粒子预览';frame.setAttribute('sandbox','allow-scripts');
      frame.allow='cross-origin-isolated';frame.src=base+'viewer';stage.prepend(frame);
    }
    try{
      const data=await api(base+(local?'project/preview?path=':'preview?id=')+encodeURIComponent(item.id),{timeoutMs:40000,controller:previewRequest});
      if(closed || id!==requestId || failed) return;
      pending=data;apply();
    }catch(e){if(!closed && !failed && id===requestId) fail(e.message);}
  }
  function select(item,card){
    active=item;
    list.querySelectorAll('.fx-card').forEach(c=>c.setAttribute('aria-pressed',String(c===card)));
    title.textContent=item.name;
    form.replaceChildren();
    if(local){
      form.append(node('code',item.id,'fx-meta'),button('复制路径',async()=>{
        try{await navigator.clipboard.writeText(item.id);announce('粒子路径已复制');}catch{notify('请手动选择路径复制');}
      },{icon:'copy'}));
    }else{
      const slug=node('input'), line=node('div',undefined,'fx-row'), path=node('code',undefined,'fx-meta');
      slug.value=item.slug;slug.maxLength=64;slug.setAttribute('aria-label','导入目录名');
      const result=node('div',undefined,'fx-status');result.setAttribute('role','status');
      const submit=button('导入项目', async()=>{
        submit.disabled=slug.disabled=true;result.className='fx-status';result.textContent='正在导入…';
        try{
          const imported=await api(base+'import',{method:'POST',body:{id:item.id,slug:slug.value},timeoutMs:45000});
          if(closed)return;
          result.replaceChildren(node('span','已导入 '+imported.count+' 个文件'),button('查看项目粒子',()=>switchTab(true,imported.path)));
          if(!result.isConnected)announce('已导入 '+imported.path);
        }catch(e){result.classList.add('fx-error');result.textContent=e.message;if(!closed&&!result.isConnected) notify(e.message);}
        finally{submit.disabled=slug.disabled=false;}
      },{className:'primary'});
      slug.oninput=()=>{path.textContent='assets/particle/'+slug.value+'/'+item.entryPath;result.textContent='';};slug.oninput();
      line.append(slug,submit);
      form.append(node('strong','导入到 '+project.name),path,line,result);
    }
    preview(item);
  }
  function makeCard(item){
    const card=button(item.name,()=>select(item,card),{className:'fx-card'});
    const info=node('span',undefined,'fx-info');info.append(node('strong',item.name));
    card.replaceChildren();
    if(local) info.append(node('small',item.id,'fx-meta'));
    else {
      const thumb=node('span',undefined,'fx-thumb');
      if(item.hasThumbnail){
        let attempt=0;
        const load=()=>{
          const img=node('img');img.alt='';img.loading='lazy';
          thumb.replaceChildren(node('span',undefined,'loading-spinner'),img);
          img.onload=()=>{thumb.querySelector('.loading-spinner')?.remove();};
          img.onerror=()=>{thumb.textContent='点击重试';thumb.onclick=e=>{e.stopPropagation();thumb.onclick=null;load();};};
          img.src=base+'thumbnail?id='+encodeURIComponent(item.id)+'&attempt='+attempt++;
        };
        load();
      } else thumb.append(icon('sparkles'));
      const tags=node('span',undefined,'fx-tags'), labels=item.tags || [];
      for(const label of [category[item.category],labels.map(t=>families[t]).find(Boolean),labels.find(t=>/[一-龥]/.test(t)),labels.map(t=>themes[t]).find(Boolean)].filter(Boolean).slice(0,3)) tags.append(node('span',label));
      info.append(tags);card.append(thumb);
    }
    card.append(info);return card;
  }
  function clearSelection(){
    requestId++;stopPreview();active=null;
    title.textContent='粒子预览';controls.hidden=true;form.replaceChildren();
    veil.hidden=false;veil.textContent='请选择一个粒子特效';
    list.replaceChildren();
  }
  async function load(pageNumber=1,focusPath){
    const seq=++sequence;
    listRequest?.abort();listRequest=new AbortController();
    clearTimeout(searchTimer);
    if(pageNumber===1)clearSelection();
    status.replaceChildren(node('span',undefined,'loading-spinner'),node('span',local?'正在扫描项目粒子…':'正在加载公共粒子库…'));
    try{
      const data=await api(base+(local?'project/list':'list?'+query+'&page='+pageNumber),{controller:listRequest});
      if(closed||seq!==sequence)return;
      const items=local?data.effects.map(id=>({id,name:id.split('/').pop()})):data.particles;
      // An explicit project file can fall outside a bounded scan. Preview it by its exact path.
      if(local && focusPath && !data.effects.includes(focusPath)) {
        items.unshift({id:focusPath,name:focusPath.split('/').pop()});
      }
      status.textContent=local?'共 '+data.effects.length+' 个项目粒子'+(data.truncated?' · 扫描达到上限，仅显示部分结果':''):'共 '+data.pagination.total+' 个特效';
      if(!items.length && pageNumber===1){
        list.append(node('p',local?'assets 下还没有 .effect 文件，可从公共粒子库导入。':'没有符合条件的特效，请调整搜索或筛选条件。','fx-status'));return;
      }
      const cards=items.map(makeCard);list.append(...cards);
      if(pageNumber===1){
        const i=focusPath ? items.findIndex(item=>item.id===focusPath) : 0;
        select(items[i],cards[i]);list.scrollTop=0;
        if(focusPath)cards[i].scrollIntoView({block:'nearest'});
      }
      if(!local && data.pagination.hasMore){
        const more=button('加载更多',()=>{more.remove();load(pageNumber+1);},{className:'fx-more'});list.append(more);
      }
    }catch(e){if(!closed && seq===sequence) status.replaceChildren(node('span',e.message,'fx-error'),button('重试',()=>load(pageNumber,focusPath)));}
  }
  function change(field,value){
    if(value)query.set(field,value);else query.delete(field);
    load();
  }
  function chips(row,field,items){
    const group=[];
    for(const [value,label] of Object.entries(items)){
      const b=button(label,()=>{
        const next=query.get(field)===value?'':value;
        for(const other of group)other.setAttribute('aria-pressed',String(other.value===next));
        change(field,next);
      });
      b.value=value;b.setAttribute('aria-pressed',String(value===''));group.push(b);row.append(b);
    }
  }
  const search=node('input');search.type='search';search.placeholder='搜索公共粒子库…';search.maxLength=100;
  search.oninput=()=>{
    sequence++;clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>change('q',search.value.trim()),200);
  };
  const first=node('div',undefined,'fx-row'),second=node('div',undefined,'fx-row');
  chips(first,'category',{'':'全部',...category});
  chips(second,'cadence',{oneshot:'瞬发',loop:'循环'});
  chips(second,'track',{dark_fantasy:'暗黑奇幻',maker_universal:'通用高频'});
  second.append(selectBox('色系',{'':'全部色系',...themes},value=>change('theme',value)));
  filters.append(search,first,second);
  const library=button('公共粒子库',()=>switchTab(false)),projectTab=button('项目粒子',()=>switchTab(true));
  tabs.append(node('strong','粒子预览与导入'),library,projectTab,button('刷新',()=>load()));
  function switchTab(isLocal,focusPath){
    local=isLocal;filters.hidden=local;
    if(search.value.trim())query.set('q',search.value.trim());else query.delete('q');
    library.setAttribute('aria-pressed',String(!local));projectTab.setAttribute('aria-pressed',String(local));
    load(1,focusPath);
  }
  particleSession={key,shell,dispose(){
    closed=true;listRequest?.abort();stopPreview();clearTimeout(searchTimer);
    list.replaceChildren();
    window.removeEventListener('message',onMessage);frame?.remove();
  }};
  switchTab(Boolean(effectPath),effectPath);
}
`;
