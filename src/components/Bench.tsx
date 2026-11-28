import { useCallback, useMemo, useState } from 'react';
import { DEVICE_DEFINITIONS } from '../model/devices';
import type { DeviceKind } from '../model/types';
import { findFreeSpot } from '../model/layout';
import { BenchCanvas } from './BenchCanvas';
import { Palette } from './Palette';
import { Inspector } from './Inspector';
import { VerificationModal } from './VerificationModal';
import { ProjectsDialog } from './ProjectsDialog';
import { BrandGlyph, IconRedo, IconUndo } from './icons';
import type { BenchState } from '../state/bench';
import type { SampleId } from '../model/samples';

interface Props {
  state: BenchState;
  activeTraceDevice: string | null;
  onSelect: (selection: { deviceId?: string; wireId?: string }) => void;
  onMove: (deviceId: string, x: number, y: number) => void;
  onToggle: (deviceId: string) => void;
  onConnect: (from: { deviceId: string; portId: string }, to: { deviceId: string; portId: string }) => void;
  onDeleteWire: (wireId: string) => void;
  onDeleteDevice: (deviceId: string) => void;
  onRename: (deviceId: string, name: string) => void;
  onDropDevice: (kind: DeviceKind, x: number, y: number) => void;
  onSetMode: (mode: 'incremental' | 'full') => void;
  onUndo: () => void;
  onRedo: () => void;
  onRecompute: () => void;
  onNewProject: () => void;
  onLoadSample: (sampleId: SampleId) => void;
  onSave: (name: string) => void;
  onLoadProject: (id: string) => void;
  onDeleteProject: (id: string) => void;
  onOpenProjects: () => void;
  onCloseProjects: () => void;
  projectsOpen: boolean;
  onTrace: (deviceId: string | null) => void;
  onRenameProject: (name: string) => void;
  storageReady: boolean;
}

export function Bench(props: Props) {
  const { state } = props;
  const [verificationOpen, setVerificationOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const openVerification = useCallback(() => setVerificationOpen(true), []);

  const addToSpot = useCallback(
    (kind: DeviceKind) => {
      const def = DEVICE_DEFINITIONS[kind];
      const spot = findFreeSpot(def.width, def.height, state.graph.devices);
      props.onDropDevice(kind, spot.x, spot.y);
    },
    [props, state.graph.devices],
  );

  const selectedName = useMemo(() => {
    if (state.selection.deviceId) {
      return state.graph.devices.find((device) => device.id === state.selection.deviceId)?.name ?? null;
    }
    return null;
  }, [state.selection, state.graph.devices]);

  const mode = state.mode;
  const latestStep = state.run.steps[state.run.steps.length - 1] ?? null;

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark"><BrandGlyph /></span>
          <span>
            <span className="brand-title">逻辑实验台</span>
            <span className="brand-sub">Logic Bench · 本地模拟</span>
          </span>
        </div>

        <div className="project-field">
          <span className={state.dirty ? 'dot-dirty' : 'dot-clean'} title={state.dirty ? '有未保存改动' : '已保存'} />
          <input
            value={state.projectName}
            onChange={(event) => props.onRenameProject(event.target.value)}
            aria-label="工程名称"
            spellCheck={false}
          />
        </div>

        <div className="toolbar-cluster">
          <button className="btn" onClick={props.onUndo} disabled={state.past.length === 0} title="撤销 (Ctrl+Z)">
            <IconUndo /> 撤销
          </button>
          <button className="btn" onClick={props.onRedo} disabled={state.future.length === 0} title="重做 (Ctrl+Shift+Z)">
            <IconRedo /> 重做
          </button>
          <button className="btn ghost" onClick={props.onRecompute} title="按拓扑顺序全图重算（不改动图）">
            全部重算
          </button>
        </div>

        <div className="toolbar-spacer" />

        <div className="mode-switch" role="group" aria-label="求值模式">
          <button
            className="mode-option"
            aria-pressed={mode === 'incremental'}
            onClick={() => props.onSetMode('incremental')}
            title="改动后只沿接线向下游传播"
          >
            增量传播
          </button>
          <button
            className="mode-option"
            aria-pressed={mode === 'full'}
            onClick={() => props.onSetMode('full')}
            title="每次改动都按拓扑顺序拜访全图"
          >
            全图重算
          </button>
        </div>
        <span className="mode-note">
          {mode === 'incremental' ? '只算变动可达的下游' : '每轮遍历全图'}
        </span>

        <div className="window-controls">
          <button className="btn" onClick={() => setHelpOpen(true)}>说明</button>
          <button className="btn" onClick={props.onOpenProjects} title="打开 / 保存工程">
            工程
          </button>
          <button className="btn primary" onClick={() => props.onSave(state.projectName)} disabled={!props.storageReady}>
            保存
          </button>
        </div>
      </header>

      <div className="hint-strip">
        <span className="signal-key"><span className="signal-chip one">1</span> 高</span>
        <span className="signal-key"><span className="signal-chip zero">0</span> 低</span>
        <span className="signal-key"><span className="signal-chip x">X</span> 未知（悬空或无法确定）</span>
        <span className="hint-sep" />
        <span className="hint-item"><b>与门</b> 见 0 得 0，双 1 才 1，其余 X</span>
        <span className="hint-item"><b>或门</b> 见 1 得 1，双 0 才 0，其余 X</span>
        <span className="hint-item"><b>非门</b> X 进 X 出</span>
        <span className="hint-sep" />
        <span className="hint-item">拖动只改位置，<b>接线提交时</b>才校验方向 / 单源 / 无环</span>
      </div>

      <div className="workspace">
        <Palette onAdd={addToSpot} onLoadSample={props.onLoadSample} />

        <div className="canvas-shell">
          <div className="canvas-wrap">
            <BenchCanvas
              state={state}
              activeTraceDevice={props.activeTraceDevice}
              onSelect={props.onSelect}
              onMove={props.onMove}
              onToggle={props.onToggle}
              onConnect={props.onConnect}
              onDropDevice={props.onDropDevice}
              onDeleteWire={props.onDeleteWire}
            />
          </div>
          <div className="canvas-overlay">
            <div className="canvas-badge run">
              <span className={`badge mode-${state.run.mode}`}>
                {state.run.mode === 'full'
                  ? '全图'
                  : state.run.mode === 'incremental'
                    ? '增量'
                    : state.run.mode === 'restore'
                      ? '快照'
                      : '待求值'}
              </span>
              <span>
                最后：<strong>{state.run.reason}</strong>
              </span>
            </div>
            {latestStep ? (
              <div className="canvas-badge">
                探针与门输出均为<b>稳定值</b>；途中只出现在「本轮求值」轨迹里
              </div>
            ) : null}
          </div>
        </div>

        <Inspector
          state={state}
          activeTraceDevice={props.activeTraceDevice}
          onSelect={props.onSelect}
          onToggle={props.onToggle}
          onDeleteDevice={props.onDeleteDevice}
          onDeleteWire={props.onDeleteWire}
          onRename={props.onRename}
          onTrace={props.onTrace}
          onShowVerification={openVerification}
        />
      </div>

      <div className="statusbar">
        <span className={`status-main ${state.error ? 'error' : state.warnings.length > 0 ? 'warn' : ''}`}>
          {state.error
            ? `接线被拒绝：${state.error.message}`
            : state.hint ?? (state.warnings.length > 0 ? `${state.warnings.length} 个悬空输入按 X 处理。` : '就绪。')}
        </span>
        <span className="spacer" />
        {selectedName ? <span className="crumb">选中 {selectedName}</span> : null}
        <span className="crumb">v{state.revision}</span>
        <span className="crumb">器件 {state.graph.devices.length} · 接线 {state.graph.wires.length}</span>
        <span className="crumb">{props.storageReady ? 'IndexedDB 可用' : 'IndexedDB 不可用'}</span>
      </div>

      {verificationOpen ? <VerificationModal onClose={() => setVerificationOpen(false)} /> : null}

      {props.projectsOpen ? (
        <ProjectsDialog
          currentName={state.projectName}
          currentDirty={state.dirty}
          onClose={props.onCloseProjects}
          onSave={props.onSave}
          onLoad={props.onLoadProject}
          onDelete={props.onDeleteProject}
          onNew={props.onNewProject}
        />
      ) : null}

      {helpOpen ? (
        <div className="modal" onClick={() => setHelpOpen(false)}>
          <div className="modal-sheet" onClick={(event) => event.stopPropagation()} role="dialog" aria-label="使用说明">
            <div className="modal-head">
              <h2>使用说明</h2>
              <button className="btn small ghost" onClick={() => setHelpOpen(false)}>关闭</button>
            </div>
            <div className="modal-body">
              <p className="local-note">
                <b>搭建：</b>从左侧点击或拖入开关、与门、或门、非门、探针。左侧圆点为输入端口，右侧为输出 Q。
                从输出端口拖动，在输入端口上松开即提交接线；点击端口再点另一个端口也可接线。
              </p>
              <p className="local-note">
                <b>接线提交时</b>同时检查：必须是输出→输入、输入端口单源、组合图无环。任一失败都会拒绝整条接线并保留原图，错误会标出具体端口。
              </p>
              <p className="local-note">
                <b>模拟：</b>全部在浏览器本地完成。信号为 0 / 1 / X。与门遇 0 得 0、双 1 才 1，其余 X；或门遇 1 得 1、双 0 才 0，其余 X；非门保留 X；悬空输入按 X。探针只显示当前图稳定态。
              </p>
              <p className="local-note">
                <b>两种重算模式：</b>「全图重算」按拓扑顺序每次拜访所有器件，结果稳定但会访问独立支路；
                「增量传播」只从变动源沿接线向下游传播，独立支路保持原值并列入「本轮未拜访」，汇合门在拓扑序中只算一次。
              </p>
              <p className="local-note">
                <b>撤销 / 重做</b>保存整张图的稳定值快照，恢复时直接还原结果、不重算，并在轨迹中注明「快照恢复」。
                拖动器件只改布局；删除器件会连同相关接线与探针引用一起清除。
              </p>
              <p className="local-note">
                <b>工程</b>保存在浏览器 IndexedDB。重开工程时会校验接线：无效端口、重复、多源与反馈环会被移除，并逐端口列出修复项，确保画面接线都能被求值。
              </p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="footer-note">所有计算在浏览器本地完成，无后端、无预画真值表。</div>
    </div>
  );
}
