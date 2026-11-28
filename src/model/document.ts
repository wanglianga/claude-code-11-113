import type { Device, DeviceGraph, Wire } from './types';

export interface ProjectDocument {
  schema: 1;
  id: string;
  name: string;
  devices: Device[];
  wires: Wire[];
  createdAt: number;
  updatedAt: number;
}

export function documentOf(graph: DeviceGraph, name: string, id: string): ProjectDocument {
  const now = Date.now();
  return {
    schema: 1,
    id,
    name,
    devices: graph.devices.map((device) => ({ ...device })),
    wires: graph.wires.map((wire) => ({
      ...wire,
      from: { ...wire.from },
      to: { ...wire.to },
    })),
    createdAt: now,
    updatedAt: now,
  };
}

/** Demo bench: two independent branches that converge on a final gate.
 * 开关1=1、开关2=1 → 与门1=1；开关3=0 → 非门1=1；汇合与门=1。
 * 拨动任一开关都会改变汇合门，方便对比两种重算模式的拜访范围。
 */
export function demoGraph(): DeviceGraph {
  const devices: Device[] = [
    { id: 'sw-l', kind: 'switch', name: '开关1', x: 60, y: 96, value: 1 },
    { id: 'sw-t', kind: 'switch', name: '开关2', x: 60, y: 236, value: 1 },
    { id: 'and-l', kind: 'and', name: '与门1', x: 300, y: 142, value: 0 },
    { id: 'sw-r', kind: 'switch', name: '开关3', x: 60, y: 430, value: 0 },
    { id: 'not-r', kind: 'not', name: '非门1', x: 306, y: 426, value: 0 },
    { id: 'gate-final', kind: 'and', name: '汇合与门', x: 564, y: 312, value: 0 },
    { id: 'probe-p', kind: 'probe', name: '探针1', x: 836, y: 302, value: 0 },
  ];
  const wires: Wire[] = [
    { id: 'w-1', from: { deviceId: 'sw-l', portId: 'q' }, to: { deviceId: 'and-l', portId: 'b' } },
    { id: 'w-2', from: { deviceId: 'sw-t', portId: 'q' }, to: { deviceId: 'and-l', portId: 'a' } },
    { id: 'w-3', from: { deviceId: 'and-l', portId: 'q' }, to: { deviceId: 'gate-final', portId: 'a' } },
    { id: 'w-4', from: { deviceId: 'sw-r', portId: 'q' }, to: { deviceId: 'not-r', portId: 'a' } },
    { id: 'w-5', from: { deviceId: 'not-r', portId: 'q' }, to: { deviceId: 'gate-final', portId: 'b' } },
    { id: 'w-6', from: { deviceId: 'gate-final', portId: 'q' }, to: { deviceId: 'probe-p', portId: 'a' } },
  ];
  return { devices, wires };
}

export function emptyGraph(): DeviceGraph {
  return { devices: [], wires: [] };
}

