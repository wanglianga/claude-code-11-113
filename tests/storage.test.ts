import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { deleteProject, listProjects, loadProject, saveProject } from '../src/storage/db';
import { demoGraph, documentOf } from '../src/model/document';
import { evaluateFull } from '../src/engine/evaluate';

function freshDoc(id: string, name: string) {
  const graph = demoGraph();
  const full = evaluateFull(graph);
  const doc = documentOf(graph, name, id);
  return { doc: { ...doc, devices: graph.devices, wires: graph.wires }, values: full.values };
}

describe('IndexedDB 工程存储', () => {
  beforeEach(async () => {
    for (const project of await listProjects()) {
      await deleteProject(project.id);
    }
  });

  it('保存后可列出并原样载入', async () => {
    const { doc } = freshDoc('p-1', '测试工程');
    await saveProject(doc);
    const list = await listProjects();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: 'p-1', name: '测试工程', deviceCount: 7, wireCount: 6 });
    const loaded = await loadProject('p-1');
    expect(loaded?.wires).toHaveLength(6);
    expect(loaded?.devices.find((device) => device.id === 'sw-r')?.value).toBe(0);
  });

  it('覆盖保存保留 createdAt 并刷新 updatedAt', async () => {
    const { doc } = freshDoc('p-2', '覆盖测试');
    await saveProject(doc);
    const first = await loadProject('p-2');
    const again = { ...doc, name: '覆盖后的名字' };
    await saveProject(again);
    const second = await loadProject('p-2');
    expect(second?.createdAt).toBe(first?.createdAt);
    expect(second?.updatedAt).toBeGreaterThanOrEqual(first!.updatedAt);
    expect(second?.name).toBe('覆盖后的名字');
  });

  it('删除后列表与载入都为 empty', async () => {
    const { doc } = freshDoc('p-3', '删除测试');
    await saveProject(doc);
    await deleteProject('p-3');
    expect(await listProjects()).toHaveLength(0);
    expect(await loadProject('p-3')).toBeNull();
  });
});
