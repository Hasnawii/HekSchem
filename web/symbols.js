// Symbol geometry uses grid units relative to each device's placement point.
export const supplyHead = [0, -.75];
export const supplyCapHalfWidth = .5;

const baseSymbols = {
  nmos: {
    name: "NMOS", prefix: "M", defaultLabel: "",
    pins: [[-2, 0], [1, -2], [1, 2]],
    shapes: [
      { points: [[-2, 0], [-0.25, 0]] },
      { points: [[-0.25, -0.75], [-0.25, 0.75]] },
      { points: [[0.1, -0.7], [1, -0.7], [1, -2]] },
      { points: [[0.1, 0.7], [1, 0.7], [1, 2]] },
      { points: [[0.1, -0.95], [0.1, 0.95]] },
      { points: [[0.24, 0.56], [0.78, 0.7], [0.24, 0.84]], fill: true },
    ],
  },
  pmos: {
    name: "PMOS", prefix: "M", defaultLabel: "",
    defaultVerticalFlip: true,
    pins: [[-2, 0], [1, -2], [1, 2]],
    shapes: [
      { points: [[-2, 0], [-0.25, 0]] },
      { points: [[-0.25, -0.75], [-0.25, 0.75]] },
      { points: [[0.1, -0.7], [1, -0.7], [1, -2]] },
      { points: [[0.1, 0.7], [1, 0.7], [1, 2]] },
      { points: [[0.1, -0.95], [0.1, 0.95]] },
      { points: [[0.78, 0.56], [0.24, 0.7], [0.78, 0.84]], fill: true },
    ],
  },
  nmos4: {
    name: "NMOS · 4 pin", prefix: "M", defaultLabel: "",
    pins: [[-2, 0], [1, -2], [1, 2], [2, 0]],
    shapes: [
      { points: [[-2, 0], [-0.25, 0]] },
      { points: [[-0.25, -0.75], [-0.25, 0.75]] },
      { points: [[0.1, -0.7], [1, -0.7], [1, -2]] },
      { points: [[0.1, 0.7], [1, 0.7], [1, 2]] },
      { points: [[0.1, -0.95], [0.1, -0.44]] },
      { points: [[0.1, -0.22], [0.1, 0.22]] },
      { points: [[0.1, 0.44], [0.1, 0.95]] },
      { points: [[0.1, 0], [2, 0]] },
      { points: [[0.78, -0.14], [0.24, 0], [0.78, 0.14]], fill: true },
    ],
  },
  pmos4: {
    name: "PMOS · 4 pin", prefix: "M", defaultLabel: "",
    defaultVerticalFlip: true,
    pins: [[-2, 0], [1, -2], [1, 2], [2, 0]],
    shapes: [
      { points: [[-2, 0], [-0.25, 0]] },
      { points: [[-0.25, -0.75], [-0.25, 0.75]] },
      { points: [[0.1, -0.7], [1, -0.7], [1, -2]] },
      { points: [[0.1, 0.7], [1, 0.7], [1, 2]] },
      { points: [[0.1, -0.95], [0.1, -0.44]] },
      { points: [[0.1, -0.22], [0.1, 0.22]] },
      { points: [[0.1, 0.44], [0.1, 0.95]] },
      { points: [[0.1, 0], [2, 0]] },
      { points: [[0.24, -0.14], [0.78, 0], [0.24, 0.14]], fill: true },
    ],
  },
  npn: {
    name: "NPN", prefix: "Q", defaultLabel: "",
    pins: [[-2, 0], [1, -2], [1, 2]],
    shapes: [
      { points: [[-2, 0], [0, 0]] },
      { points: [[0, -0.85], [0, 0.85]] },
      { points: [[0, -0.4], [1, -0.9], [1, -2]] },
      { points: [[0, 0.4], [1, 0.9], [1, 2]] },
      { points: [[0.33, 0.73], [0.8, 0.79], [0.49, 0.45]], fill: true },
    ],
  },
  pnp: {
    name: "PNP", prefix: "Q", defaultLabel: "",
    defaultVerticalFlip: true,
    pins: [[-2, 0], [1, -2], [1, 2]],
    shapes: [
      { points: [[-2, 0], [0, 0]] },
      { points: [[0, -0.85], [0, 0.85]] },
      { points: [[0, -0.4], [1, -0.9], [1, -2]] },
      { points: [[0, 0.4], [1, 0.9], [1, 2]] },
      { points: [[0.65, 0.88], [0.34, 0.54], [0.81, 0.6]], fill: true },
    ],
  },
  resistor: {
    name: "Resistor", prefix: "R", defaultLabel: "",
    pins: [[-2, 0], [2, 0]],
    shapes: [
      { points: [[-2, 0], [-1.1, 0], [-0.9, -0.38], [-0.6, 0.38], [-0.3, -0.38], [0, 0.38], [0.3, -0.38], [0.6, 0.38], [0.9, -0.38], [1.1, 0], [2, 0]] },
    ],
  },
  capacitor: {
    name: "Capacitor", prefix: "C", defaultLabel: "",
    pins: [[-2, 0], [2, 0]],
    shapes: [
      { points: [[-2, 0], [-0.24, 0]] },
      { points: [[-0.24, -0.67], [-0.24, 0.67]] },
      { points: [[0.24, -0.67], [0.24, 0.67]] },
      { points: [[0.24, 0], [2, 0]] },
    ],
  },
  inductor: {
    name: "Inductor", prefix: "L", defaultLabel: "",
    pins: [[-2, 0], [2, 0]],
    shapes: [
      { points: [[-2, 0], [-1.2, 0], [-1.1864, -0.1372], [-1.1464, -0.265], [-1.0828, -0.3748], [-1.0, -0.459], [-0.9035, -0.5119], [-0.8, -0.53], [-0.6965, -0.5119], [-0.6, -0.459], [-0.5172, -0.3748], [-0.4536, -0.265], [-0.4136, -0.1372], [-0.4, -0.0], [-0.3864, -0.1372], [-0.3464, -0.265], [-0.2828, -0.3748], [-0.2, -0.459], [-0.1035, -0.5119], [-0.0, -0.53], [0.1035, -0.5119], [0.2, -0.459], [0.2828, -0.3748], [0.3464, -0.265], [0.3864, -0.1372], [0.4, -0.0], [0.4136, -0.1372], [0.4536, -0.265], [0.5172, -0.3748], [0.6, -0.459], [0.6965, -0.5119], [0.8, -0.53], [0.9035, -0.5119], [1.0, -0.459], [1.0828, -0.3748], [1.1464, -0.265], [1.1864, -0.1372], [1.2, -0.0], [2, 0]] },
    ],
  },
  diode: {
    name: "Diode", prefix: "D", defaultLabel: "",
    pins: [[-2, 0], [2, 0]],
    shapes: [
      { points: [[-2, 0], [-0.56, 0]] },
      { points: [[-0.56, -0.62], [0.55, 0], [-0.56, 0.62], [-0.56, -0.62]] },
      { points: [[0.55, -0.65], [0.55, 0.65]] },
      { points: [[0.55, 0], [2, 0]] },
    ],
  },
  current: {
    name: "Current source", prefix: "I", defaultLabel: "",
    pins: [[0, -2], [0, 2]],
    shapes: [
      { points: [[0, -2], [0, -0.92]] },
      { points: [[0.92, 0.0], [0.9121, 0.1201], [0.8887, 0.2381], [0.85, 0.3521], [0.7967, 0.46], [0.7299, 0.5601], [0.6505, 0.6505], [0.5601, 0.7299], [0.46, 0.7967], [0.3521, 0.85], [0.2381, 0.8887], [0.1201, 0.9121], [0.0, 0.92], [-0.1201, 0.9121], [-0.2381, 0.8887], [-0.3521, 0.85], [-0.46, 0.7967], [-0.5601, 0.7299], [-0.6505, 0.6505], [-0.7299, 0.5601], [-0.7967, 0.46], [-0.85, 0.3521], [-0.8887, 0.2381], [-0.9121, 0.1201], [-0.92, 0.0], [-0.9121, -0.1201], [-0.8887, -0.2381], [-0.85, -0.3521], [-0.7967, -0.46], [-0.7299, -0.5601], [-0.6505, -0.6505], [-0.5601, -0.7299], [-0.46, -0.7967], [-0.3521, -0.85], [-0.2381, -0.8887], [-0.1201, -0.9121], [-0.0, -0.92], [0.1201, -0.9121], [0.2381, -0.8887], [0.3521, -0.85], [0.46, -0.7967], [0.5601, -0.7299], [0.6505, -0.6505], [0.7299, -0.5601], [0.7967, -0.46], [0.85, -0.3521], [0.8887, -0.2381], [0.9121, -0.1201], [0.92, -0.0]] },
      { points: [[0, 0.92], [0, 2]] },
      { points: [[0, 0.52], [0, -0.22]] },
      { points: [[-0.19, -0.14], [0, -0.53], [0.19, -0.14]], fill: true },
    ],
  },
  voltage: {
    name: "Voltage source", prefix: "V", defaultLabel: "",
    pins: [[0, -2], [0, 2]],
    shapes: [
      { points: [[0, -2], [0, -0.92]] },
      { points: [[0.92, 0.0], [0.9121, 0.1201], [0.8887, 0.2381], [0.85, 0.3521], [0.7967, 0.46], [0.7299, 0.5601], [0.6505, 0.6505], [0.5601, 0.7299], [0.46, 0.7967], [0.3521, 0.85], [0.2381, 0.8887], [0.1201, 0.9121], [0.0, 0.92], [-0.1201, 0.9121], [-0.2381, 0.8887], [-0.3521, 0.85], [-0.46, 0.7967], [-0.5601, 0.7299], [-0.6505, 0.6505], [-0.7299, 0.5601], [-0.7967, 0.46], [-0.85, 0.3521], [-0.8887, 0.2381], [-0.9121, 0.1201], [-0.92, 0.0], [-0.9121, -0.1201], [-0.8887, -0.2381], [-0.85, -0.3521], [-0.7967, -0.46], [-0.7299, -0.5601], [-0.6505, -0.6505], [-0.5601, -0.7299], [-0.46, -0.7967], [-0.3521, -0.85], [-0.2381, -0.8887], [-0.1201, -0.9121], [-0.0, -0.92], [0.1201, -0.9121], [0.2381, -0.8887], [0.3521, -0.85], [0.46, -0.7967], [0.5601, -0.7299], [0.6505, -0.6505], [0.7299, -0.5601], [0.7967, -0.46], [0.85, -0.3521], [0.8887, -0.2381], [0.9121, -0.1201], [0.92, -0.0]] },
      { points: [[0, 0.92], [0, 2]] },
      { points: [[-0.26, -0.34], [0.26, -0.34]] },
      { points: [[0, -0.59], [0, -0.09]] },
      { points: [[-0.26, 0.36], [0.26, 0.36]] },
    ],
  },
  opamp: {
    name: "Op amp", prefix: "A", defaultLabel: "",
    pins: [[-2, -1], [-2, 1], [2, 0]],
    shapes: [
      { points: [[-2, -1], [-1.25, -1]] },
      { points: [[-2, 1], [-1.25, 1]] },
      { points: [[-1.25, -1.65], [1.42, 0], [-1.25, 1.65], [-1.25, -1.65]] },
      { points: [[1.42, 0], [2, 0]] },
      { points: [[-1.02, -0.92], [-0.62, -0.92]] },
      { points: [[-1.02, 0.92], [-0.62, 0.92]] },
      { points: [[-0.82, 0.72], [-0.82, 1.12]] },
    ],
  },
  ground: {
    name: "Ground", prefix: "", defaultLabel: "",
    pins: [[0, 0]],
    shapes: [
      { points: [[0, 0], [0, 0.7]] },
      { points: [[-0.55, 0.7], [0.55, 0.7]] },
      { points: [[-0.36, 0.88], [0.36, 0.88]] },
      { points: [[-0.17, 1.06], [0.17, 1.06]] },
    ],
  },
  supply: {
    name: "Supply", prefix: "", defaultLabel: "VDD",
    pins: [[0, 0]],
    shapes: [
      { points: [[0, 0], supplyHead] },
      { points: [[-supplyCapHalfWidth, supplyHead[1]], [supplyCapHalfWidth, supplyHead[1]]] },
    ],
  },
  port: {
    name: "Open port", prefix: "", defaultLabel: "",
    pins: [[0, 0]],
    shapes: [
    ],
  },
  block: {
    name: "4-pin block", prefix: "U", defaultLabel: "",
    pins: [[-2, -1], [-2, 1], [2, -1], [2, 1]],
    shapes: [
      { points: [[-2, -1], [-1.35, -1]] },
      { points: [[-2, 1], [-1.35, 1]] },
      { points: [[2, -1], [1.35, -1]] },
      { points: [[2, 1], [1.35, 1]] },
      { points: [[-1.35, -1.55], [1.35, -1.55], [1.35, 1.55], [-1.35, 1.55], [-1.35, -1.55]] },
    ],
  },
};

const line = (...points) => ({ points });
const filled = (...points) => ({ points, fill: true });
const [diodeLead, diodeTriangle, , diodeEnd] = baseSymbols.diode.shapes;
const diodeBody = [diodeLead, diodeTriangle, diodeEnd];
const [sourceTop, sourceRing, sourceBottom] = baseSymbols.voltage.shapes;

function jfet(name, arrow) {
  return {
    name, prefix: 'J', defaultLabel: '', pins: [[-2, 0], [1, -2], [1, 2]],
    shapes: [
      line([-2, 0], [.08, 0]),
      line([.08, -.91], [.08, .91]),
      line([.08, -.67], [1, -.67], [1, -2]),
      line([.08, .67], [1, .67], [1, 2]),
      arrow,
    ],
  };
}

function coil(x, direction) {
  return line(...Array.from({ length: 33 }, (_, i) =>
    [x + direction * .29 * Math.sin(Math.PI * (i % 8) / 8), -1.4 + i * 2.8 / 32]));
}

function switchContact(x, y) {
  return line(...Array.from({ length: 17 }, (_, i) =>
    [x + .11 * Math.cos(i * Math.PI / 8), y + .11 * Math.sin(i * Math.PI / 8)]));
}

export const symbols = {
  ...baseSymbols,
  njfet: jfet('N-channel JFET', filled([-.04, 0], [-.47, -.15], [-.47, .15])),
  pjfet: {
    ...jfet('P-channel JFET', filled([-.47, 0], [-.04, -.15], [-.04, .15])),
    defaultVerticalFlip: true,
  },
  polarizedCap: {
    name: 'Polarized capacitor', prefix: 'C', defaultLabel: '', pins: [[-2, 0], [2, 0]],
    shapes: [
      line([-2, 0], [-.25, 0]), line([-.25, -.68], [-.25, .68]),
      line([.52, -.68], [.35, -.45], [.24, -.23], [.20, 0], [.24, .23], [.35, .45], [.52, .68]),
      line([.20, 0], [2, 0]),
      line([-.94, -.71], [-.57, -.71]), line([-.755, -.895], [-.755, -.525]),
    ],
  },
  potentiometer: {
    name: 'Potentiometer', prefix: 'R', defaultLabel: '', pins: [[-2, 0], [2, 0], [0, 2]],
    shapes: [
      ...baseSymbols.resistor.shapes,
      line([0, 2], [0, .83]), filled([0, .4], [-.18, .89], [.18, .89]),
    ],
  },
  transformer: {
    name: 'Transformer', prefix: 'T', defaultLabel: '', pins: [[-2, -2], [-2, 2], [2, -2], [2, 2]],
    shapes: [
      line([-2, -2], [-.95, -2], [-.95, -1.4]), coil(-.95, 1), line([-.95, 1.4], [-.95, 2], [-2, 2]),
      line([2, -2], [.95, -2], [.95, -1.4]), coil(.95, -1), line([.95, 1.4], [.95, 2], [2, 2]),
      line([-.17, -1.46], [-.17, 1.46]), line([.17, -1.46], [.17, 1.46]),
    ],
  },
  led: {
    name: 'LED', prefix: 'D', defaultLabel: '', pins: baseSymbols.diode.pins,
    shapes: [
      ...baseSymbols.diode.shapes,
      line([-.71, -.64], [-.24, -1.16]), filled([-.15, -1.26], [-.47, -1.12], [-.28, -.95]),
      line([-.23, -.63], [.24, -1.15]), filled([.33, -1.25], [.01, -1.11], [.20, -.94]),
    ],
  },
  zener: {
    name: 'Zener diode', prefix: 'D', defaultLabel: '', pins: baseSymbols.diode.pins,
    shapes: [...diodeBody, line([.25, -.80], [.55, -.65], [.55, .65], [.85, .80])],
  },
  schottky: {
    name: 'Schottky diode', prefix: 'D', defaultLabel: '', pins: baseSymbols.diode.pins,
    shapes: [...diodeBody, line([.30, -.38], [.30, -.66], [.55, -.66], [.55, .66], [.80, .66], [.80, .38])],
  },
  acVoltage: {
    name: 'AC voltage source', prefix: 'V', defaultLabel: '', pins: baseSymbols.voltage.pins,
    shapes: [
      sourceTop, sourceRing, sourceBottom,
      line([-.62, 0], [-.52, -.18], [-.41, -.30], [-.31, -.34], [-.21, -.30], [-.10, -.18], [0, 0],
        [.10, .18], [.21, .30], [.31, .34], [.41, .30], [.52, .18], [.62, 0]),
    ],
  },
  cell: {
    name: 'Single cell', prefix: 'BT', defaultLabel: '', pins: [[0, -2], [0, 2]],
    shapes: [
      line([0, -2], [0, -.22]), line([-.68, -.22], [.68, -.22]),
      line([-.37, .22], [.37, .22]), line([0, .22], [0, 2]),
    ],
  },
  battery: {
    name: 'Two-cell battery', prefix: 'BT', defaultLabel: '', pins: [[0, -2], [0, 2]],
    shapes: [
      line([0, -2], [0, -.68]), line([-.68, -.68], [.68, -.68]), line([-.37, -.31], [.37, -.31]),
      line([0, -.31], [0, .31]), line([-.68, .31], [.68, .31]), line([-.37, .68], [.37, .68]),
      line([0, .68], [0, 2]),
    ],
  },
  spst: {
    name: 'SPST switch', prefix: 'SW', defaultLabel: '', pins: [[-2, 0], [2, 0]],
    shapes: [
      line([-2, 0], [-1.01, 0]), switchContact(-.90, 0),
      line([-.79, -.04], [.52, -.89]), switchContact(.90, 0), line([1.01, 0], [2, 0]),
    ],
  },
  spdt: {
    name: 'SPDT switch', prefix: 'SW', defaultLabel: '', pins: [[-2, 0], [2, -1], [2, 1]],
    shapes: [
      line([-2, 0], [-1.01, 0]), switchContact(-.90, 0), line([-.79, -.04], [.80, -.95]),
      switchContact(.90, -1), line([1.01, -1], [2, -1]), switchContact(.90, 1), line([1.01, 1], [2, 1]),
    ],
  },
};

export const symbolGroups = [
  ['Transistors', ['nmos', 'pmos', 'nmos4', 'pmos4', 'npn', 'pnp', 'njfet', 'pjfet']],
  ['Passives', ['resistor', 'capacitor', 'polarizedCap', 'inductor', 'potentiometer', 'transformer']],
  ['Diodes', ['diode', 'led', 'zener', 'schottky']],
  ['Sources and terminals', ['current', 'voltage', 'acVoltage', 'cell', 'battery', 'ground', 'supply', 'port']],
  ['Switches', ['spst', 'spdt']],
  ['Amplifiers and blocks', ['opamp', 'block']],
];
