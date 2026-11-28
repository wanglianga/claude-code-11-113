import { createDevice } from '../model/devices';
import { emptyRun, evaluateFull, evaluateIncremental, pruneValues, type EvalRun, type ValueMap } from '../engine/evaluate';
import {
  addDevice,
  addWire,
  removeDevice,
  removeWire,
  updateDevice,
  validateGraph,
  type GraphIssue,
} from '../engine/graph';
import type { Device, DeviceGraph, DeviceKind, PortRef } from '../model/types';
import { createId } from '../model/ids';

export type SimMode = 'incremental' | 'full';

export interface Selection {
  deviceId?: string;
  wireId?: string;
}

export interface Snapshot {
  graph: DeviceGraph;
  values: ValueMap;
  label: string;
}

export interface BenchState {
  graph: DeviceGraph;
  values: ValueMap;
  run: EvalRun;
  mode: SimMode;
  past: Snapshot[];
  future: Snapshot[];
  projectId: string;
  projectName: string;
  dirty: boolean;
  error: GraphIssue | null;
  warnings: GraphIssue[];
  /** Problems repaired while opening a stored document, each locating ports. */
  repairs: GraphIssue[];
  selection: Selection;
  hint: string | null;
  revision: number;
}

export type BenchAction =
  | { type: 'load'; graph: DeviceGraph; values: ValueMap; run: EvalRun; projectId: string; projectName: string; hint?: string; repairs?: GraphIssue[] }
  | { type: 'new-project' }
  | { type: 'add-device'; kind: DeviceKind; x: number; y: number }
  | { type: 'move-device'; deviceId: string; x: number; y: number }
  | { type: 'toggle-switch'; deviceId: string }
  | { type: 'toggle-many'; deviceIds: string[] }
  | { type: 'connect'; from: PortRef; to: PortRef }
  | { type: 'delete-wire'; wireId: string }
  | { type: 'delete-device'; deviceId: string }
  | { type: 'rename-device'; deviceId: string; name: string }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'set-mode'; mode: SimMode }
  | { type: 'recompute' }
  | { type: 'select'; selection: Selection }
  | { type: 'saved'; projectName?: string }
  | { type: 'set-project-name'; name: string }
  | { type: 'dismiss-error' }
  | { type: 'set-hint'; hint: string | null };

const HISTORY_LIMIT = 100;

function wrapRun(graph: DeviceGraph, run: EvalRun): BenchState['run'] {
  return { ...run, totalDevices: graph.devices.length };
}

function warningsOf(graph: DeviceGraph): GraphIssue[] {
  return validateGraph(graph).warnings;
}

function snapshotOf(state: BenchState, label: string): Snapshot {
  return { graph: state.graph, values: state.values, label };
}

function withHistory(state: BenchState, label: string): BenchState {
  return {
    ...state,
    past: [...state.past, snapshotOf(state, label)].slice(-HISTORY_LIMIT),
    future: [],
    dirty: true,
    revision: state.revision + 1,
  };
}

function restoreRun(graph: DeviceGraph, values: ValueMap, reason: string): EvalRun {
  const steps = graph.devices
    .filter((device) => values[device.id])
    .map((device) => {
      const value = values[device.id];
      return {
        deviceId: device.id,
        name: device.name,
        kind: device.kind,
        inputs: value.inputs,
        output: value.output,
        display: value.display,
        previousOutput: value.output,
        previousDisplay: value.display,
        changed: false,
        isSeed: false,
        reasons: ['快照恢复，未重算'],
        basis: '来自历史快照的稳定值',
      };
    });
  return {
    mode: 'restore',
    reason,
    seeds: [],
    visited: steps.map((step) => step.deviceId),
    changed: [],
    steps,
    totalDevices: graph.devices.length,
    untouched: [],
  };
}

function applyGraphChange(
  state: BenchState,
  graph: DeviceGraph,
  seeds: Array<{ deviceId: string; reason: string }>,
  reason: string,
  force: boolean,
  label: string,
): BenchState {
  const base = withHistory(state, label);
  if (!validateGraph(graph).valid) {
    return {
      ...state,
      error: {
        code: 'cycle',
        severity: 'error',
        message: '内部一致性检查未通过，改动已回滚。',
        portRefs: [],
        deviceIds: [],
      },
    };
  }
  if (state.mode === 'full') {
    const result = evaluateFull(graph, state.values, reason);
    return {
      ...base,
      graph,
      values: result.values,
      run: { ...wrapRun(graph, result.run), reason: `${reason}（全图重算，拜访全部 ${graph.devices.length} 个器件）` },
      warnings: warningsOf(graph),
      error: null,
    };
  }
  const result = evaluateIncremental(graph, state.values, seeds, reason, { force });
  const values = pruneValues(graph, result.values);
  return {
    ...base,
    graph,
    values,
    run: wrapRun(graph, result.run),
    warnings: warningsOf(graph),
    error: null,
  };
}

export const initialState = (graph: DeviceGraph, values: ValueMap, run: EvalRun): BenchState => ({
  graph,
  values,
  run,
  mode: 'incremental',
  past: [],
  future: [],
  projectId: createId('project'),
  projectName: '未命名工程',
  dirty: false,
  error: null,
  warnings: warningsOf(graph),
  repairs: [],
  selection: {},
  hint: null,
  revision: 0,
});

export function benchReducer(state: BenchState, action: BenchAction): BenchState {
  switch (action.type) {
    case 'load':
      return {
        ...state,
        graph: action.graph,
        values: action.values,
        run: action.run,
        projectId: action.projectId,
        projectName: action.projectName,
        dirty: false,
        error: null,
        warnings: warningsOf(action.graph),
        repairs: action.repairs ?? [],
        selection: {},
        past: [],
        future: [],
        hint: action.hint ?? '工程已加载',
        revision: state.revision + 1,
      };

    case 'new-project': {
      const graph: DeviceGraph = { devices: [], wires: [] };
      return {
        ...state,
        graph,
        values: {},
        run: emptyRun(graph, '空白工程，等待放置器件'),
        projectId: createId('project'),
        projectName: '未命名工程',
        dirty: false,
        past: [],
        future: [],
        error: null,
        warnings: [],
        repairs: [],
        selection: {},
        hint: '已新建空白工程',
        revision: state.revision + 1,
      };
    }

    case 'add-device': {
      const device = createDevice(action.kind, action.x, action.y, state.graph.devices);
      const graph = addDevice(state.graph, device);
      const base = withHistory({ ...state, error: null }, `放置${device.name}`);
      if (state.mode === 'full') {
        const result = evaluateFull(graph, state.values, `放置${device.name}`);
        return {
          ...base,
          graph,
          values: result.values,
          run: wrapRun(graph, result.run),
          warnings: warningsOf(graph),
          selection: { deviceId: device.id },
        };
      }
      const result = evaluateIncremental(
        graph,
        state.values,
        [{ deviceId: device.id, reason: `新器件 ${device.name} 加入` }],
        `放置${device.name}`,
        { force: true },
      );
      const values = pruneValues(graph, result.values);
      return {
        ...base,
        graph,
        values,
        run: wrapRun(graph, result.run),
        warnings: warningsOf(graph),
        selection: { deviceId: device.id },
      };
    }

    case 'move-device': {
      const current = state.graph.devices.find((device) => device.id === action.deviceId);
      if (!current || (current.x === action.x && current.y === action.y)) return state;
      const graph = updateDevice(state.graph, action.deviceId, { x: action.x, y: action.y });
      return {
        ...withHistory(state, `移动 ${current.name}`),
        graph,
        run: emptyRun(graph, '仅移动布局，未改动任何接线；保留上一轮稳定值'),
        hint: '拖动只改变画面位置，不影响电气连接。',
        revision: state.revision + 1,
      };
    }

    case 'toggle-switch': {
      const device = state.graph.devices.find((entry) => entry.id === action.deviceId);
      if (!device || device.kind !== 'switch') return state;
      const graph = updateDevice(state.graph, device.id, { value: device.value === 1 ? 0 : 1 });
      return applyGraphChange(
        state,
        graph,
        [{ deviceId: device.id, reason: `${device.name} ${device.value}→${device.value === 1 ? 0 : 1}` }],
        `${device.name} 改输入`,
        false,
        `改 ${device.name}`,
      );
    }

    case 'toggle-many': {
      const switches = state.graph.devices.filter(
        (device) => device.kind === 'switch' && action.deviceIds.includes(device.id),
      );
      if (switches.length === 0) return state;
      const graph: DeviceGraph = {
        devices: state.graph.devices.map((device) =>
          switches.some((entry) => entry.id === device.id)
            ? { ...device, value: device.value === 1 ? 0 : 1 }
            : device,
        ),
        wires: state.graph.wires,
      };
      return applyGraphChange(
        state,
        graph,
        switches.map((device) => ({
          deviceId: device.id,
          reason: `${device.name} ${device.value}→${device.value === 1 ? 0 : 1}`,
        })),
        `${switches.map((device) => device.name).join('、')} 同时改输入`,
        false,
        '同时拨动多个开关',
      );
    }

    case 'connect': {
      const candidateId = createId('wire');
      const result = addWire(state.graph, action.from, action.to, candidateId);
      if (!result.ok) {
        return {
          ...state,
          error: result.issues[0] ?? {
            code: 'direction',
            severity: 'error',
            message: '接线被拒绝。',
            portRefs: [action.from, action.to],
            deviceIds: [],
          },
          hint: '接线未提交，原图保持不变。',
          revision: state.revision + 1,
        };
      }
      const target = state.graph.devices.find((device) => device.id === action.to.deviceId);
      return {
        ...applyGraphChange(
          state,
          result.graph,
          [{ deviceId: action.to.deviceId, reason: `新增接线到 ${target?.name ?? action.to.deviceId}.${action.to.portId}` }],
          '提交接线',
          true,
          '新增接线',
        ),
        selection: { wireId: candidateId },
        hint: '接线已提交，端口方向、单源与无环检查通过。',
      };
    }

    case 'delete-wire': {
      const wire = state.graph.wires.find((entry) => entry.id === action.wireId);
      if (!wire) return state;
      const graph = removeWire(state.graph, action.wireId);
      const target = state.graph.devices.find((device) => device.id === wire.to.deviceId);
      const result = applyGraphChange(
        state,
        graph,
        [{ deviceId: wire.to.deviceId, reason: `${target?.name ?? wire.to.deviceId}.${wire.to.portId} 断开` }],
        '断开接线',
        true,
        '删除接线',
      );
      return { ...result, selection: {}, hint: `已断开 ${target?.name ?? wire.to.deviceId}.${wire.to.portId} 的输入。` };
    }

    case 'delete-device': {
      const device = state.graph.devices.find((entry) => entry.id === action.deviceId);
      if (!device) return state;
      const affectedTargets = state.graph.wires
        .filter((wire) => wire.from.deviceId === device.id)
        .map((wire) => wire.to.deviceId)
        .filter((id) => id !== device.id);
      const graph = removeDevice(state.graph, device.id);
      const values = pruneValues(graph, state.values);
      const base = withHistory({ ...state, error: null, selection: {} }, `删除 ${device.name}`);
      if (state.mode === 'full') {
        const result = evaluateFull(graph, values, `删除 ${device.name}`);
        return {
          ...base,
          graph,
          values: result.values,
          run: wrapRun(graph, result.run),
          warnings: warningsOf(graph),
          hint: `已删除 ${device.name}：相关接线与探针引用一并清除。`,
        };
      }
      const result = evaluateIncremental(
        graph,
        values,
        Array.from(new Set(affectedTargets)).map((deviceId) => ({
          deviceId,
          reason: `${device.name} 被删除，重算受影响的下游`,
        })),
        `删除 ${device.name}`,
        { force: true },
      );
      const nextValues = pruneValues(graph, result.values);
      return {
        ...base,
        graph,
        values: nextValues,
        run: wrapRun(graph, result.run),
        warnings: warningsOf(graph),
        hint: `已删除 ${device.name}：相关接线与探针引用一并清除。`,
      };
    }

    case 'rename-device': {
      const device = state.graph.devices.find((entry) => entry.id === action.deviceId);
      const name = action.name.trim();
      if (!device || !name || name === device.name) return state;
      const graph = updateDevice(state.graph, device.id, { name });
      const values: ValueMap = {};
      for (const id of Object.keys(state.values)) {
        const value = state.values[id];
        if (id === device.id) {
          values[id] = { ...value };
        } else {
          values[id] = {
            ...value,
            inputs: value.inputs.map((input) => ({ ...input })),
          };
        }
      }
      return {
        ...withHistory(state, `重命名 ${device.name} → ${name}`),
        graph,
        values,
        run: { ...state.run, steps: state.run.steps.map((step) => step.deviceId === device.id ? { ...step, name } : step), totalDevices: graph.devices.length },
        warnings: warningsOf(graph),
      };
    }

    case 'undo': {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      const current = snapshotOf(state, previous.label);
      return {
        ...state,
        graph: previous.graph,
        values: previous.values,
        run: restoreRun(previous.graph, previous.values, `已撤销「${previous.label}」，直接还原当时的稳定结果（未重算）`),
        past: state.past.slice(0, -1),
        future: [current, ...state.future].slice(0, HISTORY_LIMIT),
        warnings: warningsOf(previous.graph),
        error: null,
        dirty: true,
        selection: {},
        hint: `已撤销：${previous.label}`,
        revision: state.revision + 1,
      };
    }

    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      const current = snapshotOf(state, '重做前');
      return {
        ...state,
        graph: next.graph,
        values: next.values,
        run: restoreRun(next.graph, next.values, `已重做「${next.label}」，直接还原当时的稳定结果（未重算）`),
        past: [...state.past, current].slice(-HISTORY_LIMIT),
        future: state.future.slice(1),
        warnings: warningsOf(next.graph),
        error: null,
        dirty: true,
        selection: {},
        hint: `已重做：${next.label}`,
        revision: state.revision + 1,
      };
    }

    case 'set-mode': {
      if (action.mode === state.mode) return state;
      return {
        ...state,
        mode: action.mode,
        run: emptyRun(
          state.graph,
          action.mode === 'incremental'
            ? '已切换到增量传播：下一次改动只沿接线向下游传播。'
            : '已切换到全量重算：下一次改动用拓扑顺序遍历全图。',
        ),
        hint: action.mode === 'incremental'
          ? '增量模式：只重算变动输出可达的器件。'
          : '全量模式：每轮按拓扑顺序拜访全图。',
      };
    }

    case 'recompute': {
      const result = evaluateFull(state.graph, state.values, '手动全量重算');
      return {
        ...state,
        values: result.values,
        run: wrapRun(state.graph, result.run),
        error: null,
        hint: '已按拓扑顺序重算全图。',
        revision: state.revision + 1,
      };
    }

    case 'select':
      return { ...state, selection: action.selection };

    case 'saved':
      return { ...state, dirty: false, projectName: action.projectName ?? state.projectName, hint: '工程已保存到 IndexedDB。' };

    case 'set-project-name':
      return { ...state, projectName: action.name, dirty: true };

    case 'dismiss-error':
      return { ...state, error: null };

    case 'set-hint':
      return { ...state, hint: action.hint };

    default:
      return state;
  }
}

export function selectedDevice(state: BenchState): Device | null {
  if (!state.selection.deviceId) return null;
  return state.graph.devices.find((device) => device.id === state.selection.deviceId) ?? null;
}
