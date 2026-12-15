import { add } from './model.js?v=8';
import { supplyCapHalfWidth, supplyHead, symbols } from './symbols.js?v=8';

export function supplyRails(figure) {
  const rows = new Map();
  const rails = new Map();
  figure.devices.forEach((device, index) => {
    if (device.kind !== 'supply' || device.rotation % 4 !== 0) return;
    const [x, y] = add(device.at, supplyHead);
    if (!rows.has(y)) rows.set(y, { terminals: [], spans: [] });
    rows.get(y).terminals.push({ x, index, device });
  });
  for (const [[x1, y1], [x2, y2]] of figure.wires) {
    const row = rows.get(y1);
    if (y1 === y2 && row?.terminals.length > 1) row.spans.push([x1, x2]);
  }
  for (const [y, { terminals, spans }] of rows) {
    if (!spans.length) continue;
    terminals.sort((a, b) => a.x - b.x);
    spans.sort((a, b) => a[0] - b[0]);
    let nextTerminal = 0;
    for (let i = 0; i < spans.length;) {
      let [left, right] = spans[i++];
      while (i < spans.length && spans[i][0] <= right) right = Math.max(right, spans[i++][1]);
      while (terminals[nextTerminal]?.x < left) nextTerminal++;
      const first = nextTerminal;
      while (terminals[nextTerminal]?.x <= right) nextTerminal++;
      const members = terminals.slice(first, nextTerminal);
      if (members.length < 2 || members[0].x === members.at(-1).x) continue;
      const named = members.filter(({ device }) => device.text.trim());
      const labels = [...new Map(named.map(({ device }) => [device.text, device])).values()];
      const rail = { left, right, y, labels, labelIndex: named.at(-1)?.index,
        labelX: right + (members.at(-1).x === right ? supplyCapHalfWidth : 0) + .35 };
      for (const { index } of members) rails.set(index, rail);
    }
  }
  return rails;
}

export function railSymbolShapes(device, rail) {
  const [stem] = symbols.supply.shapes;
  const direction = device.at[0] === rail.left ? -1 : device.at[0] === rail.right ? 1 : 0;
  const end = direction * supplyCapHalfWidth * (device.flipped ? -1 : 1);
  return end ? [stem, { points: [supplyHead, [end, supplyHead[1]]] }] : [stem];
}

export function railLabel(rail, labelShift) {
  return { at: add([rail.labelX, rail.y], labelShift), anchor: 'w' };
}
