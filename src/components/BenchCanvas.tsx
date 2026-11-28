import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { DEVICE_DEFINITIONS, findPort, getPorts, portKey } from '../model/devices';
import type { Device, DeviceKind, PlacedPort, PortRef, Signal } from '../model/types';
import { CANVAS, clampToCanvas, wireAt, wirePath, wireShape, type Point } from '../model/layout';
import { signalInk } from '../styles/theme';
import type { BenchState, Selection } from '../state/bench';

interface Props {
  state: BenchState;
  activeTraceDevice: string | null;
  onSelect: (selection: Selection) => void;
  onMove: (deviceId: string, x: number, y: number) => void;
  onToggle: (deviceId: string) => void;
  onConnect: (from: PortRef, to: PortRef) => void;
  onDropDevice: (kind: DeviceKind, x: number, y: number) => void;
  onDeleteWire?: (wireId: string) => void;
}

type DragState = {
  deviceId: string;
  pointerId: number;
  startClient: Point;
  origin: Point;
  moved: boolean;
};

type WiringState = {
  anchor: PortRef;
  anchorDirection: 'in' | 'out';
  pointer: Point;
  startClient: Point;
  pointerId: number | null;
  moved: boolean;
};

function effectiveDevices(state: BenchState, positions: Record<string, Point>): Map<string, Device> {
  const map = new Map<string, Device>();
  for (const device of state.graph.devices) {
    const override = positions[device.id];
    map.set(device.id, override ? { ...device, x: override.x, y: override.y } : device);
  }
  return map;
}

function portOf(devices: Map<string, Device>, ref: PortRef): PlacedPort | null {
  const device = devices.get(ref.deviceId);
  if (!device) return null;
  return findPort(device, ref.portId);
}

function usePortHitTest(ref: React.MutableRefObject<SVGSVGElement | null>) {
  return useCallback((clientX: number, clientY: number): PortRef | null => {
    const svg = ref.current;
    if (!svg) return null;
    const elements = document.elementsFromPoint(clientX, clientY);
    for (const element of elements) {
      if (!(element instanceof Element) || !svg.contains(element)) continue;
      const portElement = element.closest('[data-port-id]') as HTMLElement | null;
      if (portElement) {
        const deviceId = portElement.getAttribute('data-device-id');
        const portId = portElement.getAttribute('data-port-id');
        if (deviceId && portId) return { deviceId, portId };
      }
    }
    return null;
  }, [ref]);
}

function toBenchPoint(svg: SVGSVGElement | null, clientX: number, clientY: number): Point {
  if (!svg) return { x: 0, y: 0 };
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const matrix = svg.getScreenCTM();
  if (!matrix) return { x: 0, y: 0 };
  const local = point.matrixTransform(matrix.inverse());
  return { x: local.x, y: local.y };
}

export function BenchCanvas(props: Props) {
  const { state, activeTraceDevice } = props;
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [drag, setDrag] = useState<DragState | null>(null);
  const [wiring, setWiring] = useState<WiringState | null>(null);
  const [armed, setArmed] = useState<PortRef | null>(null);
  const [hoverPort, setHoverPort] = useState<PortRef | null>(null);
  const hitPort = usePortHitTest(svgRef);

  const devices = useMemo(() => effectiveDevices(state, positions), [state, positions]);
  const issuePorts = useMemo(() => {
    const keys = new Set<string>();
    if (state.error) {
      for (const ref of state.error.portRefs) keys.add(portKey(ref));
    }
    return keys;
  }, [state.error]);

  const wireView = useMemo(() => state.graph.wires.map((wire) => {
    const from = portOf(devices, wire.from);
    const to = portOf(devices, wire.to);
    if (!from || !to) return null;
    const signal = state.values[wire.from.deviceId]?.output ?? 'X';
    return { wire, from, to, signal };
  }).filter(Boolean), [state.graph.wires, devices, state.values]);

  const finishWiring = useCallback(
    (target: PortRef | null, moved = true) => {
      if (!wiring) return;
      if (target && !moved && target.deviceId === wiring.anchor.deviceId && target.portId === wiring.anchor.portId) {
        // A plain click on a port arms click-to-connect mode; it never
        // attempts a self-connection.
        setArmed(wiring.anchor);
        setWiring(null);
        setHoverPort(null);
        return;
      }
      if (target) {
        const anchorDirection = wiring.anchorDirection;
        const targetDevice = state.graph.devices.find((device) => device.id === target.deviceId);
        const targetPort = targetDevice ? findPort(targetDevice, target.portId) : null;
        if (targetPort) {
          if (anchorDirection === 'out' && targetPort.direction === 'in') {
            props.onConnect(wiring.anchor, target);
          } else if (anchorDirection === 'in' && targetPort.direction === 'out') {
            props.onConnect(target, wiring.anchor);
          } else {
            props.onConnect(wiring.anchor, target);
          }
        }
      }
      setWiring(null);
      setArmed(null);
      setHoverPort(null);
    },
    [wiring, props, state.graph.devices],
  );

  useEffect(() => {
    if (!drag) return;
    const move = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      const dx = event.clientX - drag.startClient.x;
      const dy = event.clientY - drag.startClient.y;
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) > 3) {
        setDrag((current) => (current ? { ...current, moved: true } : current));
      }
      if (!drag.moved && Math.abs(dx) + Math.abs(dy) <= 3) return;
      const svg = svgRef.current;
      if (!svg) return;
      const start = toBenchPoint(svg, drag.startClient.x, drag.startClient.y);
      const current = toBenchPoint(svg, event.clientX, event.clientY);
      const device = state.graph.devices.find((entry) => entry.id === drag.deviceId);
      if (!device) return;
      const def = DEVICE_DEFINITIONS[device.kind];
      const raw = { x: drag.origin.x + (current.x - start.x), y: drag.origin.y + (current.y - start.y) };
      const clamped = clampToCanvas(raw.x, raw.y, def.width, def.height);
      setPositions((previous) => ({ ...previous, [drag.deviceId]: clamped }));
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== drag.pointerId) return;
      const final = positions[drag.deviceId];
      setDrag(null);
      if (final && drag.moved) {
        props.onMove(drag.deviceId, final.x, final.y);
      } else if (!drag.moved) {
        const device = state.graph.devices.find((entry) => entry.id === drag.deviceId);
        if (device?.kind === 'switch') props.onToggle(device.id);
        props.onSelect({ deviceId: drag.deviceId });
      }
      setPositions((previous) => {
        if (!previous[drag.deviceId]) return previous;
        const next = { ...previous };
        delete next[drag.deviceId];
        return next;
      });
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [drag, positions, props, state.graph.devices]);

  useEffect(() => {
    if (!wiring) return;
    const move = (event: PointerEvent) => {
      if (wiring.pointerId !== null && event.pointerId !== wiring.pointerId) return;
      const svg = svgRef.current;
      const point = toBenchPoint(svg, event.clientX, event.clientY);
      const hovered = hitPort(event.clientX, event.clientY);
      setHoverPort(hovered);
      setWiring((current) => {
        if (!current) return current;
        const moved = current.moved
          || Math.hypot(event.clientX - current.startClient.x, event.clientY - current.startClient.y) > 6;
        return { ...current, pointer: point, moved };
      });
    };
    const up = (event: PointerEvent) => {
      if (wiring.pointerId !== null && event.pointerId !== wiring.pointerId) return;
      const target = hitPort(event.clientX, event.clientY);
      finishWiring(target, wiring.moved);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
  }, [wiring, hitPort, finishWiring]);

  const onPortPointerDown = (ref: PortRef, direction: 'in' | 'out') => (event: ReactPointerEvent) => {
    event.stopPropagation();
    event.preventDefault();
    if (armed) {
      if (portKey(armed) !== portKey(ref)) {
        const armedDevice = state.graph.devices.find((device) => device.id === armed.deviceId);
        const armedPort = armedDevice ? findPort(armedDevice, armed.portId) : null;
        if (armedPort?.direction === 'out' && direction === 'in') props.onConnect(armed, ref);
        else if (armedPort?.direction === 'in' && direction === 'out') props.onConnect(ref, armed);
        else props.onConnect(armed, ref);
      }
      setArmed(null);
      setWiring(null);
      return;
    }
    const svg = svgRef.current;
    const point = toBenchPoint(svg, event.clientX, event.clientY);
    setWiring({
      anchor: ref,
      anchorDirection: direction,
      pointer: point,
      startClient: { x: event.clientX, y: event.clientY },
      pointerId: event.pointerId,
      moved: false,
    });
  };

  const onDevicePointerDown = (device: Device) => (event: ReactPointerEvent) => {
    if ((event.target as Element).closest('[data-port-id]')) return;
    event.preventDefault();
    const svg = svgRef.current;
    const point = toBenchPoint(svg, event.clientX, event.clientY);
    props.onSelect({ deviceId: device.id });
    setDrag({
      deviceId: device.id,
      pointerId: event.pointerId,
      startClient: { x: event.clientX, y: event.clientY },
      origin: { x: device.x, y: device.y },
      moved: false,
    });
    void point;
  };

  const onCanvasPointerMove = (event: ReactPointerEvent) => {
    if (drag) return;
    const hovered = hitPort(event.clientX, event.clientY);
    if (hovered) setHoverPort(hovered);
    else if (!wiring) setHoverPort(null);
  };

  const onCanvasPointerDown = (event: ReactPointerEvent) => {
    if ((event.target as Element).closest('[data-device-id]')) return;
    if ((event.target as Element).closest('[data-wire-id]')) return;
    props.onSelect({});
    if (armed) setArmed(null);
  };

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault();
    const kind = event.dataTransfer.getData('application/x-logic-kind') as DeviceKind;
    if (!kind) return;
    const svg = svgRef.current;
    const point = toBenchPoint(svg, event.clientX, event.clientY);
    const def = DEVICE_DEFINITIONS[kind];
    const spot = clampToCanvas(point.x - def.width / 2, point.y - def.height / 2, def.width, def.height);
    props.onDropDevice(kind, spot.x, spot.y);
  };

  const ghost = wiring ? portOf(devices, wiring.anchor) : null;
  const wiringTargetOk = hoverPort !== null && wiring !== null;
  const hoverPoint = useMemo(() => {
    if (!hoverPort) return null;
    return portOf(devices, hoverPort);
  }, [hoverPort, devices]);

  return (
    <svg
      ref={svgRef}
      className="bench-svg"
      viewBox={`0 0 ${CANVAS.maxX} ${CANVAS.maxY}`}
      preserveAspectRatio="xMidYMid meet"
      onPointerDown={onCanvasPointerDown}
      onPointerMove={onCanvasPointerMove}
      onPointerLeave={() => { if (!wiring) setHoverPort(null); }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={onDrop}
      role="application"
      aria-label="逻辑实验台画布"
    >
      <defs>
        <pattern id="bench-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="1" fill="#e2dacb" />
        </pattern>
        <filter id="device-shadow" x="-20%" y="-30%" width="140%" height="170%">
          <feDropShadow dx="0" dy="2" stdDeviation="3" floodColor="#2b2a26" floodOpacity="0.09" />
        </filter>
      </defs>
      <rect width={CANVAS.maxX} height={CANVAS.maxY} fill="url(#bench-grid)" opacity="0.85" />
      <rect width={CANVAS.maxX} height={CANVAS.maxY} fill="#fbf8f1" opacity="0.55" />

      {wireView.map((entry) => {
        if (!entry) return null;
        const { wire, from, to, signal } = entry;
        const selected = state.selection.wireId === wire.id;
        const shape = wireShape(from, to);
        const path = shape.d;
        const arrow = wireAt(shape, 0.66);
        return (
          <g key={wire.id} data-wire-id={wire.id}>
            <path
              d={path}
              fill="none"
              stroke={selected ? '#b0713c' : signalInk(signal)}
              strokeWidth={selected ? 3.4 : 2.2}
              strokeLinecap="round"
              opacity={selected ? 0.95 : 0.78}
              style={{ cursor: 'pointer' }}
              onPointerDown={(event) => {
                event.stopPropagation();
                props.onSelect({ wireId: wire.id });
              }}
            />
            <path d={path} fill="none" stroke="transparent" strokeWidth={18} style={{ cursor: 'pointer' }}
              onPointerDown={(event) => {
                event.stopPropagation();
                props.onSelect({ wireId: wire.id });
              }}
            />
            <g transform={`translate(${arrow.point.x} ${arrow.point.y}) rotate(${arrow.angle})`} pointerEvents="none">
              <path d="M -5 -3.4 L 3.4 0 L -5 3.4 z" fill={selected ? '#b0713c' : signalInk(signal)} opacity={0.92} />
            </g>
            <circle cx={from.x} cy={from.y} r={3.2} fill={signalInk(signal)} />
          </g>
        );
      })}

      {armed ? (() => {
        const anchor = portOf(devices, armed);
        return anchor ? (
          <g pointerEvents="none">
            <circle cx={anchor.x} cy={anchor.y} r={11} fill="none" stroke="#b0713c" strokeWidth={2} strokeDasharray="4 3" />
            <text x={anchor.x} y={anchor.y - 18} textAnchor="middle" fontSize="10" fill="#b0713c" fontFamily="'IBM Plex Mono', monospace">
              已选端口，点另一端
            </text>
          </g>
        ) : null;
      })() : null}

      {wiring && ghost ? (
        <g pointerEvents="none">
          <path
            d={wiring.anchorDirection === 'out'
              ? wirePath(ghost, hoverPoint ?? wiring.pointer)
              : wirePath(hoverPoint ?? wiring.pointer, ghost)}
            fill="none"
            stroke={wiringTargetOk ? '#2f6f67' : '#9c968a'}
            strokeWidth={2}
            strokeDasharray="5 5"
            strokeLinecap="round"
            opacity="0.85"
          />
          <circle
            cx={(ghost.x + (hoverPoint ?? wiring.pointer).x) / 2}
            cy={(ghost.y + (hoverPoint ?? wiring.pointer).y) / 2}
            r={3}
            fill={wiringTargetOk ? '#2f6f67' : '#9c968a'}
          />
        </g>
      ) : null}

      {Array.from(devices.values()).map((device) => {
        const selected = state.selection.deviceId === device.id;
        const traced = activeTraceDevice === device.id;
        return (
          <DeviceNode
            key={device.id}
            device={device}
            state={state}
            selected={selected}
            traced={traced}
            issuePorts={issuePorts}
            hoverPort={hoverPort}
            armedPort={armed}
            onPointerDown={onDevicePointerDown(device)}
            onPortPointerDown={onPortPointerDown}
            onSelectWire={props.onDeleteWire}
          />
        );
      })}

      {state.graph.devices.length === 0 ? (
        <g pointerEvents="none">
          <text x={CANVAS.maxX / 2} y={CANVAS.maxY / 2 - 20} textAnchor="middle" fill="#a39a8a" fontSize="19" fontFamily="Inter, sans-serif">
            从左侧拖入开关或门，开始搭线路
          </text>
          <text x={CANVAS.maxX / 2} y={CANVAS.maxY / 2 + 10} textAnchor="middle" fill="#b7ae9d" fontSize="13" fontFamily="Inter, sans-serif">
            输出端口拖到输入端口即可接线；点击开关可拨动 0 / 1
          </text>
        </g>
      ) : null}
    </svg>
  );
}

interface DeviceNodeProps {
  device: Device;
  state: BenchState;
  selected: boolean;
  traced: boolean;
  issuePorts: Set<string>;
  hoverPort: PortRef | null;
  armedPort: PortRef | null;
  onPointerDown: (event: ReactPointerEvent) => void;
  onPortPointerDown: (ref: PortRef, direction: 'in' | 'out') => (event: ReactPointerEvent) => void;
  onSelectWire?: (wireId: string) => void;
}

function DeviceNode(props: DeviceNodeProps) {
  const { device, state } = props;
  const def = DEVICE_DEFINITIONS[device.kind];
  const ports = getPorts(device);
  const value = state.values[device.id];
  const display = value?.display ?? null;
  const traced = props.traced;

  const signalFill = (signal: Signal | null) => signal === 1 ? '#dcebe6' : signal === 0 ? '#efe3d3' : '#e8e3f0';

  return (
    <g
      data-device-id={device.id}
      onPointerDown={props.onPointerDown}
      style={{ cursor: 'grab' }}
    >
      <rect
        x={device.x - 7}
        y={device.y - 7}
        width={def.width + 14}
        height={def.height + 14}
        rx={12}
        fill="#fbf7ee"
        stroke={traced ? '#b0713c' : props.selected ? '#d8b48b' : 'transparent'}
        strokeWidth={traced ? 2 : 1.4}
        strokeDasharray={traced ? '6 3' : undefined}
        opacity={0.92}
        filter="url(#device-shadow)"
      />

      {device.kind === 'switch' ? (
        <SwitchBody device={device} />
      ) : null}
      {device.kind === 'and' ? <AndBody device={device} /> : null}
      {device.kind === 'or' ? <OrBody device={device} /> : null}
      {device.kind === 'not' ? <NotBody device={device} /> : null}
      {device.kind === 'probe' ? <ProbeBody device={device} display={display} /> : null}

      <text
        x={device.x}
        y={device.y - 12}
        fill="#8c8475"
        fontSize="11"
        fontFamily="'IBM Plex Mono', monospace"
        style={{ pointerEvents: 'none', userSelect: 'none' }}
      >
        {device.name}
      </text>

      {device.kind !== 'probe' && def.outputs.length > 0 ? (
        <g style={{ pointerEvents: 'none' }}>
          <circle
            cx={device.x + def.width + 20}
            cy={device.y + def.height / 2}
            r={9.5}
            fill={signalFill(value?.output ?? null)}
            stroke={signalInk(value?.output ?? null)}
            strokeWidth={1.4}
          />
          <text
            x={device.x + def.width + 20}
            y={device.y + def.height / 2 + 4}
            textAnchor="middle"
            fontSize="11"
            fontWeight="700"
            fill={signalInk(value?.output ?? null)}
            fontFamily="'IBM Plex Mono', monospace"
          >
            {value?.output === null || value?.output === undefined ? '·' : value.output === 'X' ? 'X' : value.output}
          </text>
        </g>
      ) : null}

      {ports.map((port) => {
        const key = portKey({ deviceId: device.id, portId: port.id });
        const showLabel = device.kind !== 'switch' && device.kind !== 'probe';
        const signal = port.direction === 'in'
          ? (value?.inputs.find((input) => input.portId === port.id)?.signal ?? 'X')
          : (value?.output ?? null);
        const isIssue = props.issuePorts.has(key);
        const isHover = props.hoverPort?.deviceId === device.id && props.hoverPort.portId === port.id;
        const isArmed = props.armedPort?.deviceId === device.id && props.armedPort.portId === port.id;
        const floating = port.direction === 'in' && (value?.inputs.find((input) => input.portId === port.id)?.floating ?? false);
        return (
          <g
            key={port.id}
            data-device-id={device.id}
            data-port-id={port.id}
            onPointerDown={props.onPortPointerDown({ deviceId: device.id, portId: port.id }, port.direction)}
            style={{ cursor: 'crosshair' }}
          >
            <circle cx={port.x} cy={port.y} r={15} fill="transparent" />
            <circle
              cx={port.x}
              cy={port.y}
              r={isHover || isArmed ? 8.5 : 6.5}
              fill={port.direction === 'in' ? signalFill(signal) : '#fbf7ee'}
              stroke={isIssue ? '#a4442e' : isArmed ? '#b0713c' : signalInk(signal)}
              strokeWidth={isIssue ? 2.4 : isArmed ? 2.2 : 1.5}
            />
            {showLabel ? (
              <text
                x={port.x + (port.direction === 'in' ? 12 : -12)}
                y={port.y + 3.5}
                textAnchor={port.direction === 'in' ? 'start' : 'end'}
                fontSize="9.5"
                fontFamily="'IBM Plex Mono', monospace"
                fill="#8c8475"
                style={{ pointerEvents: 'none' }}
              >
                {port.id.toUpperCase()}
              </text>
            ) : null}
            {floating ? (
              <text
                x={port.x - 12}
                y={port.y - 12}
                textAnchor="end"
                fontSize="10"
                fontFamily="'IBM Plex Mono', monospace"
                fill="#8b7fa8"
                style={{ pointerEvents: 'none' }}
              >
                X
              </text>
            ) : null}
          </g>
        );
      })}
    </g>
  );
}

function SwitchBody({ device }: { device: Device }) {
  const width = DEVICE_DEFINITIONS.switch.width;
  const height = DEVICE_DEFINITIONS.switch.height;
  const on = device.value === 1;
  return (
    <g style={{ pointerEvents: 'none' }}>
      <rect x={device.x} y={device.y} width={width} height={height} rx={15} fill="#efe8da" stroke="#c3b8a3" strokeWidth={1.4} />
      <rect x={device.x + 11} y={device.y + 25} width={78} height={22} rx={11} fill={on ? '#2f6f67' : '#d8cfbe'} />
      <circle cx={on ? device.x + 72 : device.x + 28} cy={device.y + 36} r={10} fill="#fbf7ee" stroke={on ? '#2f6f67' : '#a89d88'} strokeWidth={1.5} />
      <text
        x={device.x + 52}
        y={device.y + 41}
        textAnchor="middle"
        fontSize="13"
        fontWeight="700"
        fontFamily="'IBM Plex Mono', monospace"
        fill={on ? '#f6f2e8' : '#8c8475'}
      >
        {on ? '1' : '0'}
      </text>
      <text x={device.x + 101} y={device.y + 31} fontSize="10" fill="#9a9384" fontFamily="Inter, sans-serif">拨动</text>
      <text x={device.x + 101} y={device.y + 45} fontSize="10" fill="#9a9384" fontFamily="Inter, sans-serif">输入</text>
    </g>
  );
}

function AndBody({ device }: { device: Device }) {
  const w = DEVICE_DEFINITIONS.and.width;
  const h = DEVICE_DEFINITIONS.and.height;
  const x = device.x;
  const y = device.y;
  const d = `M ${x} ${y} H ${x + 44} C ${x + 90} ${y + 6}, ${x + w} ${y + 26}, ${x + w} ${y + h / 2} C ${x + w} ${y + h - 26}, ${x + 90} ${y + h - 6}, ${x + 44} ${y + h} H ${x} Z`;
  return (
    <g style={{ pointerEvents: 'none' }}>
      <path d={d} fill="#dcebe6" stroke="#5d857d" strokeWidth={1.6} />
      <text x={x + 44} y={y + h / 2 + 6} textAnchor="middle" fontSize="19" fontWeight="700" fill="#2f6f67" fontFamily="'IBM Plex Mono', monospace">&amp;</text>
    </g>
  );
}

function OrBody({ device }: { device: Device }) {
  const w = DEVICE_DEFINITIONS.or.width;
  const h = DEVICE_DEFINITIONS.or.height;
  const x = device.x;
  const y = device.y;
  const d = `M ${x} ${y} C ${x + 40} ${y + 2}, ${x + 76} ${y + 22}, ${x + w} ${y + h / 2} C ${x + 76} ${y + h - 22}, ${x + 40} ${y + h - 2}, ${x} ${y + h} C ${x + 16} ${y + h - 18}, ${x + 16} ${y + 18}, ${x} ${y} Z`;
  return (
    <g style={{ pointerEvents: 'none' }}>
      <path d={d} fill="#e2ecf0" stroke="#6e8c9c" strokeWidth={1.6} />
      <text x={x + 48} y={y + h / 2 + 6} textAnchor="middle" fontSize="16" fontWeight="700" fill="#3f6478" fontFamily="'IBM Plex Mono', monospace">≥1</text>
    </g>
  );
}

function NotBody({ device }: { device: Device }) {
  const w = DEVICE_DEFINITIONS.not.width;
  const h = DEVICE_DEFINITIONS.not.height;
  const x = device.x;
  const y = device.y;
  const d = `M ${x + 6} ${y + 8} L ${x + w - 24} ${y + h / 2} L ${x + 6} ${y + h - 8} Z`;
  return (
    <g style={{ pointerEvents: 'none' }}>
      <path d={d} fill="#efe4e8" stroke="#9b7885" strokeWidth={1.6} />
      <circle cx={x + w - 17} cy={y + h / 2} r={7} fill="#fbf7ee" stroke="#9b7885" strokeWidth={1.6} />
      <text x={x + 40} y={y + h / 2 + 5} textAnchor="middle" fontSize="13" fontWeight="700" fill="#86566b" fontFamily="'IBM Plex Mono', monospace">¬</text>
    </g>
  );
}

function ProbeBody({ device, display }: { device: Device; display: Signal | null }) {
  const w = DEVICE_DEFINITIONS.probe.width;
  const h = DEVICE_DEFINITIONS.probe.height;
  const usingText = display === null || display === undefined ? '—' : display === 'X' ? 'X' : String(display);
  const ink = signalInk(display);
  const bg = display === 1 ? '#dcebe6' : display === 0 ? '#efe3d3' : '#e8e3f0';
  return (
    <g style={{ pointerEvents: 'none' }}>
      <rect x={device.x} y={device.y} width={w} height={h} rx={10} fill="#f7f2e8" stroke="#c3b8a3" strokeWidth={1.4} />
      <rect x={device.x + 11} y={device.y + 20} width={w - 22} height={46} rx={8} fill={bg} />
      <text
        x={device.x + w / 2}
        y={device.y + 53}
        textAnchor="middle"
        fontSize="30"
        fontWeight="700"
        fontFamily="'IBM Plex Mono', monospace"
        fill={ink}
      >
        {usingText}
      </text>
      <text x={device.x + w / 2} y={device.y + 84} textAnchor="middle" fontSize="10" fill="#9a9384" fontFamily="Inter, sans-serif">
        稳定值
      </text>
    </g>
  );
}
