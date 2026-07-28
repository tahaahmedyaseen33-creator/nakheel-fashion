import sharp from 'sharp';

export async function createDHash(buffer) {
  const { data, info } = await sharp(buffer)
    .rotate()
    .resize(9, 8, { fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const bits = [];
  const channels = info.channels;
  for (let y = 0; y < 8; y += 1) {
    for (let x = 0; x < 8; x += 1) {
      const left = data[(y * 9 + x) * channels];
      const right = data[(y * 9 + x + 1) * channels];
      bits.push(left > right ? 1 : 0);
    }
  }

  let hex = '';
  for (let i = 0; i < bits.length; i += 4) {
    hex += parseInt(bits.slice(i, i + 4).join(''), 2).toString(16);
  }
  return hex.padStart(16, '0');
}

export function hammingDistance(hashA, hashB) {
  let xor = BigInt(`0x${hashA}`) ^ BigInt(`0x${hashB}`);
  let count = 0;
  while (xor > 0n) {
    count += Number(xor & 1n);
    xor >>= 1n;
  }
  return count;
}

export function similarityPercent(hashA, hashB) {
  const distance = hammingDistance(hashA, hashB);
  return Math.max(0, Math.round((1 - distance / 64) * 100));
}
