// Writes text as a valid Unix .Z file without compressing it: 7 letters, then a "restart the table" code, in each group of 8.
module.exports = text => {
  const out = [0x1f, 0x9d, 0x90], src = Buffer.from(text);
  for (let i = 0; i < src.length; i += 7) {
    const codes = [...src.subarray(i, i + 7)]; if (codes.length === 7) codes.push(256);
    let acc = 0n; codes.forEach((c, k) => { acc |= BigInt(c) << BigInt(9 * k); });
    for (let k = 0; k < Math.ceil(codes.length * 9 / 8); k++) out.push(Number(acc >> BigInt(8 * k) & 255n));
  }
  return Buffer.from(out);
};
