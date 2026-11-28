import { DEVICE_DEFINITIONS, DEVICE_KINDS } from '../model/devices';
import type { DeviceKind } from '../model/types';
import { SAMPLES, type SampleId } from '../model/samples';
import { DeviceGlyph } from './icons';

interface Props {
  onAdd: (kind: DeviceKind) => void;
  onLoadSample: (sampleId: SampleId) => void;
}

export function Palette({ onAdd, onLoadSample }: Props) {
  return (
    <aside className="card palette" aria-label="器件与样例">
      <div>
        <div className="section-label">
          <span>器件</span>
          <span>拖入画布</span>
        </div>
        {DEVICE_KINDS.map((kind) => {
          const def = DEVICE_DEFINITIONS[kind];
          return (
            <button
              key={kind}
              className="palette-item"
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData('application/x-logic-kind', kind);
                event.dataTransfer.effectAllowed = 'copy';
              }}
              onClick={() => onAdd(kind)}
              title={`${def.label}：${def.description}（点击放到空位，或拖入画布）`}
            >
              <span className="palette-icon">
                <DeviceGlyph kind={kind} />
              </span>
              <span className="palette-meta">
                <span className="palette-name">{def.label}</span>
                <span className="palette-desc">{def.description}</span>
              </span>
            </button>
          );
        })}
        <p className="palette-hint">
          左侧为输入，右侧为输出 Q。拖出输出端口，松在输入端口上即提交接线；点击开关可拨动 0 / 1。
        </p>
      </div>

      <div>
        <div className="section-label">
          <span>样例电路</span>
          <span>替换画布</span>
        </div>
        <div className="sample-list">
          {SAMPLES.map((sample) => (
            <button
              key={sample.id}
              className="sample-button"
              onClick={() => onLoadSample(sample.id)}
              title={sample.detail}
            >
              <span className="sample-title">{sample.title}</span>
              <span className="sample-detail">{sample.detail}</span>
            </button>
          ))}
        </div>
      </div>

      <div>
        <div className="section-label"><span>操作</span><span>快捷键</span></div>
        <div className="help-grid">
          <span><b>拖动器件</b>只改位置，不动接线。</span>
          <span><b>点击开关</b>切换 0 / 1 并传播。</span>
          <span><b>输出端口</b>是接线起点。</span>
          <span><b>Delete</b> 删除选中器件或接线。</span>
          <span><b>Ctrl+Z / Ctrl+Shift+Z</b> 撤销 / 重做。</span>
          <span><b>Ctrl+S</b> 保存到 IndexedDB。</span>
        </div>
      </div>
    </aside>
  );
}
