import { previewProject } from '../preview/protocol.js';
import { queryCharacters, updateRegistry } from '../audio/characterRegistry.js';
import fs from 'node:fs';
import path from 'node:path';
import { validateImportedFrameSet } from '../../../packages/maker-canvas/src/browser/automationAssets.js';
import { resolvedModelSettingsForDisplay } from '../console/canvasRecognition.js';
import {
  canvasExportDirectory,
  readCanvasImport,
  readCanvasTemplateImport,
  writeCanvasExport,
} from './automationFiles.js';
import { selectCanvasSnapshot } from './automationInfo.js';
import { randomUUID } from 'node:crypto';
import { canvasConsoleConnection } from '../console/cli.js';
import {
  canvasAutomationCapabilities,
  canvasAutomationSnapshot,
  validateCanvasCommand,
} from './automation.js';
import type { CanvasDocument } from './model.js';
import { MakerCanvasFiles } from './files.js';
import { templateCategories } from './templatePresentation.js';
import type { CanvasTemplatePage } from './templates.js';
import { webRecognitionInput } from './webRecognition.js';

export async function runCanvasCli(
  action: string | undefined,
  options: Record<string, string | boolean>,
  positionals: string[] = []
) {
  const print = (value: unknown) =>
    process.stdout.write(JSON.stringify(value) + String.fromCharCode(10));
  if (positionals.length)
    throw new Error('canvas 命令请使用命名参数；用 canvas capabilities 查看格式。');
  const localOptions: Record<string, string[]> = {
    capabilities: [],
    'model-settings': [],
    'recognition-input': ['canvas_id', 'id', 'input', 'input_file'],
    'recognition-result': ['canvas_id', 'id', 'input', 'input_file'],
    'assemble-ui': ['canvas_id', 'id', 'new_version', 'ui_name', 'ui_title', 'design_png'],
    'ui-delivery': ['canvas_id', 'id'],
    'ui-archives': ['canvas_id'],
    'archive-ui': ['canvas_id'],
    list: [],
    templates: ['page', 'q', 'category'],
    'export-template': ['id', 'revision', 'output_dir'],
    'import-template': ['file'],
    pages: [],
    sessions: [],
    status: ['operation_id', 'timeout'],
    wait: ['operation_id', 'timeout'],
    download: ['operation_id', 'output_dir'],
    models: ['canvas_id'],
    // Audio cards: every action maps to the console audio route of the same name.
    'audio-characters': ['q', 'with_lines'],
    'audio-character-route': ['input', 'input_file'],
    'audio-request-status': ['canvas_id', 'input', 'input_file'],
    'audio-presets': ['canvas_id'],
    'audio-import': ['canvas_id'],
    'audio-probe': ['canvas_id', 'input', 'input_file'],
    'audio-analyze-segments': ['canvas_id', 'input', 'input_file'],
    'audio-apply-edit': ['canvas_id', 'input', 'input_file'],
    'audio-generate': ['canvas_id', 'input', 'input_file'],
    'audio-separate': ['canvas_id', 'input', 'input_file'],
    'audio-register-voice': ['canvas_id', 'input', 'input_file'],
    'audio-delete-voice': ['canvas_id', 'input', 'input_file'],
    'audio-export': ['canvas_id', 'input', 'input_file'],
  };
  const automationAction = canvasAutomationCapabilities().actions.includes(action || '');
  if (!action || (!automationAction && !Object.prototype.hasOwnProperty.call(localOptions, action)))
    throw new Error('未知画布命令，请运行 canvas capabilities。');
  const allowed = new Set([
    'target_dir',
    'session_id',
    'json',
    'env',
    ...(automationAction
      ? ['page_id', 'canvas_id', 'revision', 'request_id', 'input', 'input_file']
      : localOptions[action]),
    ...(['run', 'recognize-ui', 'confirm-model', 'retry-changed-image'].includes(action)
      ? ['allow_paid']
      : []),
    ...(['audio-generate', 'audio-separate'].includes(action) ? ['allow_paid'] : []),
    ...(action === 'inspect' ? ['saved', 'id'] : []),
    ...(['import', 'fill-slot', 'replace-image', 'audio-import'].includes(action) ? ['file'] : []),
    ...(action === 'export' ? ['output_dir'] : []),
  ]);
  for (const key of Object.keys(options))
    if (!allowed.has(key))
      throw new Error(action + ' 不支持 --' + key.replace(/_/g, '-') + '，命令未执行。');
  let input: Record<string, unknown> = {};
  if (options.input !== undefined || options.input_file !== undefined) {
    if (options.input !== undefined && options.input_file !== undefined)
      throw new Error('--input 与 --input-file 不能同时使用。');
    const limit = action.startsWith('recognition-') ? 2 * 1024 * 1024 : 128 * 1024;
    let content: string;
    if (options.input !== undefined) {
      if (typeof options.input !== 'string') throw new Error('--input 缺少 JSON 内容。');
      content = options.input;
    } else {
      if (typeof options.input_file !== 'string') throw new Error('--input-file 缺少文件路径。');
      const stat = fs.statSync(options.input_file);
      if (!stat.isFile() || stat.size > limit) throw new Error('input 文件超过大小限制。');
      content = fs.readFileSync(options.input_file, 'utf8');
    }
    if (Buffer.byteLength(content) > limit) throw new Error('input 超过大小限制。');
    input = JSON.parse(content.replace(/^\uFEFF/, ''));
    if (!input || typeof input !== 'object' || Array.isArray(input))
      throw new Error('input 必须是 JSON 对象。');
  }
  if (action === 'inspect') {
    if (options.id !== undefined) {
      if (typeof options.id !== 'string') throw new Error('--id 缺少卡片或分组 ID。');
      if (input.id !== undefined && input.id !== options.id)
        throw new Error('--id 与 input.id 不一致。');
      input.id = options.id;
    }
    if (
      Object.keys(input).some((key) => key !== 'id') ||
      (input.id !== undefined && typeof input.id !== 'string')
    )
      throw new Error('inspect input 只接受可选的卡片或分组 id。');
  }
  if (action === 'capabilities') {
    print(canvasAutomationCapabilities());
    return;
  }
  if (action === 'audio-characters' || action === 'audio-character-route') {
    if (
      options.session_id !== undefined ||
      typeof options.target_dir !== 'string' ||
      !path.isAbsolute(options.target_dir)
    )
      throw new Error('请提供 --target-dir 绝对路径，不能指定 --session-id');
    const root = new MakerCanvasFiles(options.target_dir).root;
    if (action === 'audio-character-route') {
      previewProject(root);
      const change = input as { route?: string; revision?: number };
      if (change?.route !== 'legacy' && change?.route !== 'doubao')
        throw new Error('请显式指定 route 与 revision');
      await updateRegistry(root, change.revision, { route: change.route });
    }
    print(
      queryCharacters(
        root,
        typeof options.q === 'string' ? options.q : '',
        options.with_lines === true
      )
    );
    return;
  }
  let sessionConnection: Awaited<ReturnType<typeof canvasConsoleConnection>> | undefined;
  if (options.session_id !== undefined) {
    if (
      typeof options.session_id !== 'string' ||
      !/^[a-zA-Z0-9._:-]{1,128}$/.test(options.session_id)
    )
      throw new Error('--session-id 必须为 1～128 位字母、数字或 . _ : -。');
    if (typeof options.target_dir !== 'string')
      throw new Error('会话登记必须显式传入 --target-dir 项目绝对路径。');
    sessionConnection = await canvasConsoleConnection(options.target_dir);
    // Record the invocation once, not each wait poll; reading the register never updates it.
    if (action !== 'sessions')
      await sessionConnection.request('/automation/sessions', { sessionId: options.session_id });
  }
  if (action === 'model-settings') {
    const root =
      typeof options.target_dir === 'string'
        ? new MakerCanvasFiles(options.target_dir).root
        : undefined;
    print(await resolvedModelSettingsForDisplay(root));
    return;
  }
  if (typeof options.target_dir !== 'string')
    throw new Error('canvas 操作必须显式传入 --target-dir 项目绝对路径。');
  if (action === 'recognition-input' || action === 'recognition-result') {
    if (typeof options.canvas_id !== 'string' || typeof options.id !== 'string')
      throw new Error('缺少 --canvas-id 或 --id 识图卡片 ID。');
    print(
      await webRecognitionInput(
        options.target_dir,
        options.canvas_id,
        options.id,
        input,
        action === 'recognition-result'
      )
    );
    return;
  }
  if (action === 'assemble-ui' || action === 'ui-delivery') {
    // Same local service as the canvas「组装 UI」button; no generation, no recognition.
    if (typeof options.canvas_id !== 'string' || typeof options.id !== 'string')
      throw new Error('缺少 --canvas-id 或 --id（UI 资源包卡片 ID）。');
    const { UiDeliveryService } = await import('./uiDelivery.js');
    const files = new MakerCanvasFiles(options.target_dir);
    const service = new UiDeliveryService(files.root);
    const hasName = options.ui_name !== undefined || options.ui_title !== undefined;
    if (hasName && (typeof options.ui_name !== 'string' || typeof options.ui_title !== 'string'))
      throw new Error('请同时提供 --ui-title 中文界面名和 --ui-name 英文文件标识。');
    // A user-provided PNG inside the project; read here so the service only sees bytes.
    const designPng =
      typeof options.design_png === 'string' ? files.readProjectPng(options.design_png) : undefined;
    print(
      action === 'ui-delivery'
        ? await service.status(options.canvas_id, options.id)
        : await service.assemble(options.canvas_id, options.id, {
            newVersion: options.new_version === true || options.new_version === 'true',
            source: 'cli',
            ...(hasName
              ? { screen: { name: options.ui_title as string, key: options.ui_name as string } }
              : {}),
            ...(designPng ? { designPng } : {}),
          })
    );
    return;
  }
  if (action === 'ui-archives' || action === 'archive-ui') {
    const files = new MakerCanvasFiles(options.target_dir);
    const canvasId = typeof options.canvas_id === 'string' ? options.canvas_id : undefined;
    if (action === 'archive-ui' && !canvasId) throw new Error('缺少 --canvas-id。');
    print({
      source: 'local',
      project: files.root,
      archives:
        action === 'archive-ui' ? await files.archiveUi(canvasId!) : files.listUiArchives(canvasId),
    });
    return;
  }
  if (action === 'import-template') {
    const bytes = readCanvasTemplateImport(options.file);
    const connection = sessionConnection || (await canvasConsoleConnection(options.target_dir));
    const response = await connection.transfer('/templates/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/zip' },
      body: new Uint8Array(bytes),
    });
    const template = await response.json();
    print({
      templateId: template.id,
      revision: template.revision,
      name: template.name,
      skills: template.skills || [],
    });
    return;
  }
  if (action === 'export-template') {
    if (typeof options.id !== 'string' || !/^[0-9a-f-]{36}$/i.test(options.id))
      throw new Error('缺少有效 --id 模板 ID；请先用 canvas templates 查询。');
    const revision = Number(options.revision);
    if (!Number.isSafeInteger(revision) || revision < 1)
      throw new Error('缺少有效 --revision 模板版本；请先用 canvas templates 查询。');
    const directory = canvasExportDirectory(options.output_dir);
    const connection = sessionConnection || (await canvasConsoleConnection(options.target_dir));
    const response = await connection.transfer(
      '/templates/' + encodeURIComponent(options.id) + '/export?revision=' + revision
    );
    const bytes = new Uint8Array(await response.arrayBuffer());
    const outputPath = writeCanvasExport(directory, 'template.zip', bytes);
    print({ templateId: options.id, revision, outputPath, size: bytes.byteLength });
    return;
  }
  const connection = sessionConnection || (await canvasConsoleConnection(options.target_dir));
  if (action.startsWith('audio-') && !automationAction) {
    // Thin CLI over the console audio routes; no second copy of generate/export logic.
    if (typeof options.canvas_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(options.canvas_id))
      throw new Error('音频命令需要 --canvas-id 音频画布 ID；请先用 canvas list 查询。');
    const canvasId = encodeURIComponent(options.canvas_id);
    const paid = ['audio-generate', 'audio-separate'].includes(action);
    if (paid && options.allow_paid !== true)
      throw new Error(
        action +
          ' 会调用云端 Seed Audio 1.5 并按音频时长扣除项目积分；确认后请再次执行并追加 --allow-paid。'
      );
    // Generation and separation block until the cloud job finishes; edits and probes are local.
    const timeoutMs = paid ? 18 * 60 * 1000 : 120 * 1000;
    if (action === 'audio-import') {
      if (typeof options.file !== 'string')
        throw new Error('audio-import 需要 --file 本地音频绝对路径（MP3、WAV、OGG、M4A）。');
      const filePath = options.file;
      const stat = fs.statSync(filePath);
      if (!stat.isFile()) throw new Error('--file 必须是本地音频文件。');
      if (stat.size > 50 * 1024 * 1024) throw new Error('音频文件不能超过 50 MiB。');
      const bytes = fs.readFileSync(filePath);
      const mime =
        {
          '.mp3': 'audio/mpeg',
          '.wav': 'audio/wav',
          '.ogg': 'audio/ogg',
          '.m4a': 'audio/mp4',
          '.mp4': 'audio/mp4',
        }[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
      const response = await connection.transfer('/' + canvasId + '/audio/import', {
        method: 'POST',
        headers: { 'Content-Type': mime },
        body: new Uint8Array(bytes),
      });
      print({
        source: 'canvas-cache',
        canvasId: options.canvas_id,
        ...(await response.json()),
        next: '生成、编辑与分轨只写入画布缓存；确认后再执行 audio-export 写入项目 assets/audio/。',
      });
      return;
    }
    const route = action === 'audio-presets' ? 'preset-voices' : action.slice('audio-'.length);
    print(await connection.request('/' + canvasId + '/audio/' + route, input, timeoutMs));
    return;
  }
  if (action === 'sessions') {
    print({ sessions: await connection.request('/automation/sessions') });
    return;
  }
  const outputDirectory =
    ['export', 'download'].includes(action) && options.output_dir !== undefined
      ? canvasExportDirectory(options.output_dir)
      : undefined;
  async function download(operation: Record<string, any>) {
    if (!outputDirectory) throw new Error('下载需要 --output-dir 指定已有目录。');
    if (operation.status !== 'succeeded' || !operation.result?.export)
      throw new Error('此操作尚无导出结果，请先查询 status。');
    const exported = operation.result.export;
    const response = await connection.transfer(
      '/automation/exports/' + encodeURIComponent(operation.id)
    );
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.byteLength !== exported.size)
      throw new Error('导出内容不完整，请重新 download 原操作。');
    const outputPath = writeCanvasExport(outputDirectory, exported.filename, bytes);
    let warning: string | undefined;
    try {
      await connection.transfer('/automation/exports/' + encodeURIComponent(operation.id), {
        method: 'DELETE',
      });
    } catch {
      warning = '文件已保存，临时导出缓存未释放，将在10分钟后过期。';
    }
    return { ...operation, outputPath, ...(warning ? { warning } : {}) };
  }
  if (action === 'download') {
    if (typeof options.operation_id !== 'string') throw new Error('缺少 --operation-id。');
    print(
      await download(
        await connection.request(
          '/automation/status?id=' + encodeURIComponent(options.operation_id)
        )
      )
    );
    return;
  }
  if (action === 'list') {
    print(await connection.request(''));
    return;
  }
  if (action === 'models') {
    if (typeof options.canvas_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(options.canvas_id))
      throw new Error('缺少有效 --canvas-id。');
    print({
      source: 'saved',
      attempts: await connection.request('/' + options.canvas_id + '/models'),
    });
    return;
  }
  if (action === 'templates') {
    const category = options.category as (typeof templateCategories)[number] | undefined;
    if (category !== undefined && !templateCategories.includes(category))
      throw new Error('--category 可选：' + templateCategories.join('、') + '。');
    const query = new URLSearchParams({
      page: String(options.page || 1),
      q: String(options.q || ''),
    });
    if (category && category !== '全部' && category !== '我的模板') query.set('category', category);
    const result: CanvasTemplatePage = await connection.request('/templates?' + query);
    if (category && category !== '全部')
      result.presets = result.presets.filter((item) => item.category === category);
    print(result);
    return;
  }
  if (action === 'pages') {
    const pages = await connection.request('/automation/pages');
    print({
      url: connection.url,
      pages,
      ...(Array.isArray(pages) && pages.length === 0
        ? {
            next_action:
              '当前项目没有已连接的自由画布页。请调用 maker_open_workbench(target_dir, page="canvas", wait_canvas=true) 或运行 `console open --target-dir <项目绝对路径> --page canvas --wait-canvas --json` 打开制造工作台自由画布（客户端有内置浏览器时可传 no_open=true 后在内置浏览器打开返回的 url）。',
          }
        : {}),
    });
    return;
  }
  if (action === 'inspect' && options.saved === true) {
    if (typeof options.canvas_id !== 'string') throw new Error('缺少 --canvas-id。');
    const saved = await connection.request('/' + encodeURIComponent(options.canvas_id));
    print(
      selectCanvasSnapshot(
        {
          source: 'saved',
          capturedAt: new Date().toISOString(),
          ...canvasAutomationSnapshot(saved as CanvasDocument),
          executionState: 'unavailable',
        },
        input.id as string | undefined
      )
    );
    return;
  }
  if (action === 'status' || action === 'wait') {
    if (typeof options.operation_id !== 'string') throw new Error('缺少 --operation-id。');
    const seconds = options.timeout === undefined ? 30 : Number(options.timeout);
    if (!Number.isFinite(seconds) || seconds < 0 || seconds > 60)
      throw new Error('--timeout 范围为 0～60 秒。');
    const deadline = Date.now() + seconds * 1000;
    for (;;) {
      const operation = await connection.request(
        '/automation/status?id=' + encodeURIComponent(options.operation_id)
      );
      if (
        action === 'status' ||
        !['queued', 'running'].includes(operation.status) ||
        Date.now() >= deadline
      ) {
        print(operation);
        if (operation.status === 'failed' || operation.status === 'unknown') process.exitCode = 1;
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  const command = validateCanvasCommand({
    requestId: typeof options.request_id === 'string' ? options.request_id : randomUUID(),
    pageId: options.page_id,
    canvasId: options.canvas_id,
    action,
    input,
    ...(options.revision !== undefined ? { revision: Number(options.revision) } : {}),
    allowPaid: options.allow_paid === true,
  });
  const replacesImage = action === 'replace-image' || action === 'fill-slot';
  if (options.file !== undefined && action !== 'import' && !replacesImage)
    throw new Error('--file 仅支持 import、fill-slot 或 replace-image。');
  if (replacesImage && options.file !== undefined && 'assetPath' in command.input)
    throw new Error('--file 与 input.assetPath 不能同时使用，请只指定一个图片来源。');
  if (
    replacesImage &&
    options.file === undefined &&
    (typeof command.input.assetPath !== 'string' || !command.input.assetPath.trim())
  )
    throw new Error(
      action + ' 需要 --file 本地图片绝对路径，或 input.assetPath 已有画布图片路径。'
    );
  if (action === 'import' || (replacesImage && options.file !== undefined)) {
    if (typeof options.file !== 'string')
      throw new Error(action + ' 需要 --file 本地素材绝对路径。');
    if (
      !input ||
      typeof input !== 'object' ||
      Array.isArray(input) ||
      Object.keys(input).some(
        (key) =>
          !(
            replacesImage
              ? ['id', 'prompt']
              : ['title', 'prompt', 'sourceId', 'frameSetInfo', 'targetId']
          ).includes(key)
      )
    )
      throw new Error(
        replacesImage
          ? action + ' 使用 --file 时 input 只接受 id 和可选 prompt。'
          : 'import input 支持 title、prompt、sourceId、frameSetInfo 或独立媒体的 targetId；素材由 --file 指定。'
      );
    if (
      'targetId' in input &&
      (typeof input.targetId !== 'string' ||
        !/^[a-f0-9-]{36}$/i.test(input.targetId) ||
        'prompt' in input ||
        'sourceId' in input)
    )
      throw new Error('targetId 必须是独立导入动画或视频的 ID，不能与 prompt 或 sourceId 混用。');
    if (
      replacesImage &&
      (!('id' in input) || typeof input.id !== 'string' || !/^[a-f0-9-]{36}$/i.test(input.id))
    )
      throw new Error('id 必须是当前画布中已有图片卡的 ID。');
    if (
      'title' in input &&
      (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 80)
    )
      throw new Error('导入标题必须为1～80字符。');
    // Check what the page would refuse before the file is uploaded into the project.
    if (
      'prompt' in input &&
      (typeof input.prompt !== 'string' || !input.prompt.trim() || input.prompt.length > 8000)
    )
      throw new Error('prompt 必须为 1～8000 字符。');
    if (
      'sourceId' in input &&
      (typeof input.sourceId !== 'string' || !/^[a-f0-9-]{36}$/i.test(input.sourceId))
    )
      throw new Error('sourceId 必须是当前画布中已有图片的 ID。');
    if (options.request_id !== undefined) {
      let exists = false;
      try {
        await connection.request('/automation/status?id=' + encodeURIComponent(command.requestId));
        exists = true;
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith('操作记录不存在')) throw error;
      }
      if (exists) throw new Error('原 request-id 已有记录，请用 status 查询，不要再次导入。');
    }
    const asset = readCanvasImport(options.file);
    if ('frameSetInfo' in input) {
      if (asset.kind !== 'image' || 'prompt' in input || 'sourceId' in input)
        throw new Error('动画图集不能与视频、prompt 或 sourceId 混用。');
      command.input.frameSetInfo = validateImportedFrameSet(input.frameSetInfo);
    }
    if (replacesImage && asset.kind !== 'image')
      throw new Error(action + ' 只接受 PNG、JPEG 或 WebP 图片。');
    if (asset.kind !== 'image' && ('prompt' in input || 'sourceId' in input))
      throw new Error('prompt、sourceId 只能用于导入图片。');
    const response = await connection.transfer(
      '/' + encodeURIComponent(command.canvasId) + (asset.kind === 'image' ? '/images' : '/videos'),
      {
        method: 'POST',
        headers: { 'Content-Type': asset.mime },
        body: new Uint8Array(asset.bytes),
      }
    );
    const saved = (await response.json()) as { relativePath: string };
    command.input = {
      ...command.input,
      ...(!replacesImage ? { title: command.input.title || asset.title, kind: asset.kind } : {}),
      assetPath: saved.relativePath,
    };
  }
  try {
    let operation = await connection.request('/automation/submit', command);
    if (action === 'export' && outputDirectory) {
      const deadline = Date.now() + 60000;
      while (['queued', 'running'].includes(operation.status) && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        operation = await connection.request(
          '/automation/status?id=' + encodeURIComponent(operation.id)
        );
      }
      if (operation.status === 'succeeded') {
        try {
          print(await download(operation));
        } catch (error) {
          print({
            ...operation,
            downloadStatus: 'failed',
            error: (error as Error).message,
            next:
              '用 download --operation-id ' +
              operation.id +
              ' --output-dir <目录> 取回原导出；不要重新生成素材。',
          });
          process.exitCode = 1;
        }
        return;
      }
      operation = {
        ...operation,
        next:
          operation.status === 'failed'
            ? '导出失败，请按 error 修复后重新导出；不要重新生成已有素材。'
            : operation.status === 'unknown'
              ? '执行结果待确认，请 inspect 原卡片并查询原操作，不要重复生成。'
              : '继续查询原操作；成功后用 download --operation-id ' +
                operation.id +
                ' --output-dir <目录> 取回。',
      };
    }
    print(operation);
    if (operation.status === 'failed' || operation.status === 'unknown') process.exitCode = 1;
  } catch (error) {
    const rejected =
      typeof (error as { status?: unknown }).status === 'number' &&
      (error as { status: number }).status < 500;
    print({
      status: rejected ? 'rejected' : 'unknown',
      operationId: command.requestId,
      error: error instanceof Error ? error.message : String(error),
      next: rejected
        ? '命令未被接受，请根据错误处理后重新 inspect。'
        : '先用 status 查询此 operationId；不要用新 requestId 自动重发。',
    });
    process.exitCode = 1;
  }
}
