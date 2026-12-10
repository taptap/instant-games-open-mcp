import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SvgCanvasFiles } from '../files.js';

const { PNG } = require('pngjs') as {
  PNG: {
    new (size: { width: number; height: number }): object;
    sync: { write: (image: object) => Buffer };
  };
};
const png = (width: number, height: number) => PNG.sync.write(new PNG({ width, height }));
const upload = (bytes = png(2, 3)) => ({
  dataBase64: bytes.toString('base64'),
  mimeType: 'image/png',
});
const sha256 = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

describe('SVG canvas image ownership', () => {
  let dir: string;
  let store: SvgCanvasFiles;
  let canvasId: string;

  beforeEach(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'svg-image-ownership-'));
    store = new SvgCanvasFiles({ mode: 'standalone', baseDir: dir });
    canvasId = (await store.create()).id;
  });

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('keeps authoritative task state and sanitizes new cards submitted in a layout save', async () => {
    const { item, document } = await store.reserveImage(canvasId, {
      provider: 'maker',
      jobId: 'server-job',
      requestId: 'server-request',
      executionState: 'running',
      deliveryState: 'pending',
      recoverable: true,
    });
    const stored = await store.saveCanvasImage(canvasId, upload());
    const saved = await store.save(canvasId, {
      revision: document.revision,
      nodes: document.nodes,
      items: [
        {
          ...item,
          x: item.x + 40,
          imagePath: stored.imagePath,
          status: 'ready',
          generation: { attemptId: 'fake-attempt', jobId: 'fake-job', error: 'fake error' },
        },
        { ...item, id: 'dropped-clone' },
        { ...item, id: 'draft-clone', slotDraft: { prompt: 'Try this later' } },
        { ...item, id: 'pasted-image', imagePath: stored.imagePath, naturalWidth: 800 },
      ],
    });
    const items = new Map(saved.items?.map((entry) => [entry.id, entry]));
    expect(items.get(item.id)).toMatchObject({
      x: item.x + 40,
      imagePath: '',
      status: 'generating',
      generation: item.generation,
    });
    expect(items.has('dropped-clone')).toBe(false);
    expect(items.get('draft-clone')).toMatchObject({
      imagePath: '',
      slotDraft: { prompt: 'Try this later' },
    });
    expect(items.get('draft-clone')).not.toHaveProperty('status');
    expect(items.get('draft-clone')).not.toHaveProperty('generation');
    expect(items.get('pasted-image')).toMatchObject({
      status: 'ready',
      naturalWidth: 2,
      assetHash: stored.assetHash,
    });
    expect(items.get('pasted-image')).not.toHaveProperty('generation');
    const patched = await store.updateImageItem(canvasId, item.id, {
      generation: {
        jobId: 'fake-job',
        recoverable: false,
        error: 'fake error',
        executionState: 'succeeded',
      },
    });
    expect(patched.item.generation).toEqual(item.generation);
  });

  it('settles a locked card with the exact attempt after its layout revision changes', async () => {
    const reserved = await store.reserveImage(canvasId, { provider: 'maker', jobId: 'server-job' });
    const { item, document } = reserved;
    const attemptId = item.generation!.attemptId;
    await store.save(canvasId, {
      revision: document.revision,
      nodes: document.nodes,
      items: [{ ...item, locked: true }],
    });
    const payload = { ...upload(), itemId: item.id, attemptId };
    await expect(store.pushImage(canvasId, payload)).rejects.toMatchObject({ code: 'ITEM_LOCKED' });
    await expect(
      store.pushImage(canvasId, { ...payload, allowLocked: true, attemptId: 'stale-attempt' })
    ).rejects.toMatchObject({ code: 'IMAGE_ATTEMPT_CONFLICT' });
    await expect(
      store.pushImage(canvasId, { ...payload, allowLocked: true, attemptId: undefined })
    ).rejects.toMatchObject({ code: 'IMAGE_ATTEMPT_CONFLICT' });
    const complete = await store.pushImage(canvasId, {
      ...payload,
      allowLocked: true,
      expectedRevision: document.revision,
    });
    expect(complete).toMatchObject({
      mergedFromRevision: document.revision,
      item: {
        locked: true,
        status: 'ready',
        generation: { attemptId, executionState: 'succeeded', deliveryState: 'delivered' },
      },
    });
    await expect(
      store.pushImage(canvasId, { ...payload, allowLocked: true })
    ).rejects.toMatchObject({ code: 'IMAGE_ATTEMPT_CONFLICT' });
    await expect(
      store.failImage(canvasId, item.id, 'late error', { allowLocked: true, attemptId })
    ).rejects.toMatchObject({ code: 'IMAGE_ATTEMPT_CONFLICT' });
  });

  it('retains tracked slots, their links and the unknown remote state when waiting stops', async () => {
    const source = (await store.pushImage(canvasId, upload())).item;
    const reserved = (
      await store.reserveImage(canvasId, {
        provider: 'custom',
        jobId: 'server-job',
        requestId: 'server-request',
        deliveryState: 'pending',
        recoverable: true,
        referenceItemIds: [source.id],
        linkRefs: true,
      })
    ).item;
    const attemptId = reserved.generation!.attemptId;
    await store.updateImageItem(canvasId, reserved.id, { locked: true });
    await expect(
      store.failImage(canvasId, reserved.id, 'timeout', { allowLocked: true })
    ).rejects.toMatchObject({ code: 'IMAGE_ATTEMPT_CONFLICT' });
    await store.failImage(canvasId, reserved.id, 'timeout', {
      allowLocked: true,
      attemptId,
      executionState: 'unknown',
    });
    const { document, item } = await store.cancelImage(canvasId, reserved.id, {
      allowLocked: true,
      attemptId,
    });
    expect(document.edges).toEqual([
      expect.objectContaining({ fromId: source.id, toId: item.id, kind: 'reference', order: 0 }),
    ]);
    expect(document.items).toContainEqual(item);
    expect(item).toMatchObject({
      status: 'stopped',
      locked: true,
      generation: {
        jobId: 'server-job',
        requestId: 'server-request',
        attemptId,
        executionState: 'unknown',
        deliveryState: 'pending',
        recoverable: true,
        stopWaiting: true,
        error: 'timeout',
      },
    });
    await expect(
      store.pushImage(canvasId, { ...upload(), itemId: item.id, attemptId, allowLocked: true })
    ).rejects.toMatchObject({ code: 'IMAGE_ATTEMPT_CONFLICT' });
    const recovered = await store.pushImage(canvasId, {
      ...upload(),
      itemId: item.id,
      attemptId,
      allowLocked: true,
      recoverStopped: true,
    });
    expect(recovered.item).toMatchObject({ status: 'ready', generation: { attemptId } });
    expect(recovered.item.generation).not.toHaveProperty('stopWaiting');
  });

  it('snapshots ordered references once and replaces draft links without mutating snapshots', async () => {
    const first = (await store.pushImage(canvasId, upload())).item;
    const second = (await store.pushImage(canvasId, upload(png(5, 6)))).item;
    const ids = [second.id, first.id, second.id];
    const snapshots = await store.snapshotImageReferences(canvasId, ids);
    expect(snapshots.map(({ snapshot }) => snapshot)).toEqual([
      expect.objectContaining({
        itemId: second.id,
        order: 0,
        assetHash: second.assetHash,
        naturalWidth: 5,
      }),
      expect.objectContaining({
        itemId: first.id,
        order: 1,
        assetHash: first.assetHash,
        naturalWidth: 2,
      }),
    ]);
    const reserved = await store.reserveImage(canvasId, { referenceItemIds: ids, linkRefs: true });
    expect(
      reserved.document.edges?.map(({ fromId, kind, order }) => [fromId, kind, order])
    ).toEqual([
      [second.id, 'reference', 0],
      [first.id, 'reference', 1],
    ]);
    await expect(store.snapshotImageReferences(canvasId, ['missing-image'])).rejects.toMatchObject({
      status: 400,
      code: 'INVALID_IMAGE_REFERENCE',
    });
    await expect(store.snapshotImageReferences(canvasId, [reserved.item.id])).rejects.toMatchObject(
      { status: 409, code: 'IMAGE_REFERENCE_UNAVAILABLE' }
    );
    const revised = await store.updateImageItem(canvasId, reserved.item.id, {
      referenceItemIds: [first.id],
    });
    expect(revised.item.generation?.refs).toEqual(snapshots.map(({ snapshot }) => snapshot));
    expect(revised.item.slotDraft?.referenceItemIds).toEqual([first.id]);
    expect((await store.get(canvasId)).edges).toEqual([
      expect.objectContaining({
        fromId: first.id,
        toId: reserved.item.id,
        kind: 'reference',
        order: 0,
      }),
    ]);
    fs.unlinkSync(snapshots[0].filePath);
    await expect(store.snapshotImageReferences(canvasId, ids)).rejects.toMatchObject({
      status: 409,
      code: 'IMAGE_REFERENCE_UNAVAILABLE',
    });
  });

  it('retains the previous asset and recalculates metadata when undo restores its path', async () => {
    const before = png(2, 3);
    const after = png(4, 5);
    const { item, document } = await store.pushImage(canvasId, {
      ...upload(before),
      prompt: 'History',
    });
    const replacement = await store.replaceCanvasImage(canvasId, item.id, {
      ...upload(after),
      expectedRevision: document.revision,
    });
    expect(replacement.previousImagePath).toBe(item.imagePath);
    expect(replacement.item).toMatchObject({
      naturalWidth: 4,
      naturalHeight: 5,
      assetHash: sha256(after),
      generation: item.generation,
    });
    expect((await store.readCanvasImage(canvasId, item.imagePath)).content).toEqual(before);
    const undone = await store.save(canvasId, {
      revision: replacement.document.revision,
      nodes: replacement.document.nodes,
      items: [{ ...replacement.item, imagePath: replacement.previousImagePath }],
    });
    expect(undone.items?.[0]).toMatchObject({
      imagePath: item.imagePath,
      naturalWidth: 2,
      naturalHeight: 3,
      assetHash: sha256(before),
    });
    expect((await store.readCanvasImage(canvasId, replacement.item.imagePath)).content).toEqual(
      after
    );
  });

  it('validates signatures, declared MIME, and total pixel dimensions on image ingestion', async () => {
    await expect(
      store.saveCanvasImage(canvasId, { ...upload(), mimeType: 'image/gif' })
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    await expect(
      store.saveCanvasImage(canvasId, upload(Buffer.from('not an image')))
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    await expect(
      store.saveCanvasImage(canvasId, {
        ...upload(),
        dataBase64: 'data:image/gif;base64,' + upload().dataBase64,
      })
    ).rejects.toMatchObject({ code: 'INVALID_IMAGE' });
    const oversized = png(1, 1);
    oversized.writeUInt32BE(7000, 16);
    oversized.writeUInt32BE(7000, 20);
    await expect(store.saveCanvasImage(canvasId, upload(oversized))).rejects.toMatchObject({
      code: 'INVALID_IMAGE',
    });
    const image = await store.saveCanvasImage(canvasId, upload());
    const metadata = await store.statCanvasImage(canvasId, image.imagePath);
    expect(metadata).not.toHaveProperty('content');
    expect(metadata.etag).toBe((await store.readCanvasImage(canvasId, image.imagePath)).etag);
  });

  it('stores immutable artifacts in their canvas and rejects traversal or cross-canvas reads', async () => {
    const bytes = png(3, 4);
    const result = await store.saveImageArtifact(canvasId, { ...upload(bytes), kind: 'mask' });
    expect(result).toMatchObject({
      naturalWidth: 3,
      naturalHeight: 4,
      sha256: sha256(bytes),
      mimeType: 'image/png',
    });
    const artifact = await store.readImageArtifact(canvasId, result.artifactId);
    expect(artifact).toMatchObject({
      content: bytes,
      sha256: result.sha256,
      filePath: path.join(store.getCanvasDataDir(canvasId), 'image-artifacts', result.artifactId),
    });
    for (const candidate of [
      '../' + result.artifactId,
      '..\\' + result.artifactId,
      '%2e%2e%2f' + result.artifactId,
    ]) {
      await expect(store.readImageArtifact(canvasId, candidate)).rejects.toMatchObject({
        status: 400,
        code: 'UNSAFE_PATH',
      });
    }
    await expect(
      store.readImageArtifact((await store.create()).id, result.artifactId)
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });
});
