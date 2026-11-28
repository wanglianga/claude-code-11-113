/** A three-valued logic signal. */
export type Signal = 0 | 1 | 'X';

export type SwitchValue = 0 | 1;

export type DeviceKind = 'switch' | 'and' | 'or' | 'not' | 'probe';

export type PortDirection = 'in' | 'out';

export interface Device {
  id: string;
  kind: DeviceKind;
  name: string;
  /** Top-left corner in bench coordinates. */
  x: number;
  y: number;
  /** Only meaningful for switches. */
  value: SwitchValue;
}

export interface PortRef {
  deviceId: string;
  portId: string;
}

export interface Wire {
  id: string;
  /** Must reference an output port. */
  from: PortRef;
  /** Must reference an input port. */
  to: PortRef;
}

export interface PortDef {
  id: string;
  label: string;
  direction: PortDirection;
}

export interface PlacedPort extends PortDef {
  x: number;
  y: number;
}

export interface DeviceDefinition {
  kind: DeviceKind;
  label: string;
  description: string;
  width: number;
  height: number;
  inputs: PortDef[];
  outputs: PortDef[];
}

export interface DeviceGraph {
  devices: Device[];
  wires: Wire[];
}
