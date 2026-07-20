// YouSound — create_placeholder_icons.js
// Creates minimal valid PNG icons using pure Node.js (no dependencies)
// These are placeholder icons — replace with the final icons from generate_icons.html

const fs = require('fs');
const path = require('path');

// Minimal 1x1 purple PNG (valid PNG, will scale via Chrome)
// This is a proper PNG with purple (#6C3AE8) single pixel
function createMinimalPNG(width, height, r, g, b) {
  const zlib = require('zlib');
  
  // PNG signature
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  
  // IHDR chunk
  function makeChunk(type, data) {
    const typeBuffer = Buffer.from(type, 'ascii');
    const crc = crc32(Buffer.concat([typeBuffer, data]));
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc >>> 0);
    return Buffer.concat([len, typeBuffer, data, crcBuf]);
  }
  
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;  // bit depth
  ihdr[9] = 2;  // color type: RGB
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  
  // Raw image data: filter byte + RGB per row
  const rawRows = [];
  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 3);
    row[0] = 0; // no filter
    for (let x = 0; x < width; x++) {
      // Gradient from purple to magenta
      const t = x / Math.max(width - 1, 1);
      const pr = Math.round(108 + (255 - 108) * t);
      const pg = Math.round(58 + (79 - 58) * t);
      const pb = Math.round(232 + (155 - 232) * t);
      row[1 + x * 3] = pr;
      row[2 + x * 3] = pg;
      row[3 + x * 3] = pb;
    }
    rawRows.push(row);
  }
  
  const rawData = Buffer.concat(rawRows);
  const compressed = zlib.deflateSync(rawData, { level: 6 });
  
  const png = Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
  
  return png;
}

// CRC32 implementation
function crc32(buffer) {
  const table = crc32.table || (crc32.table = buildCRCTable());
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buffer.length; i++) {
    crc = (crc >>> 8) ^ table[(crc ^ buffer[i]) & 0xFF];
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function buildCRCTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[n] = c;
  }
  return table;
}

// Generate icons
const iconsDir = path.join(__dirname, 'icons');
fs.mkdirSync(iconsDir, { recursive: true });

const sizes = [16, 32, 48, 128];
sizes.forEach(size => {
  const png = createMinimalPNG(size, size, 108, 58, 232);
  const filePath = path.join(iconsDir, `icon${size}.png`);
  fs.writeFileSync(filePath, png);
  console.log(`OK icons/icon${size}.png (${size}x${size})`);
});

console.log('\nPlaceholder icons created! Open generate_icons.html in browser for final icons.');
