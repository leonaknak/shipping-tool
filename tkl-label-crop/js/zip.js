/* 零依赖 ZIP 打包（store 无压缩，支持中文文件名 UTF-8） */
(function (global) {
  'use strict';
  const LC = global.LC;

  const CRC_TABLE = (function () {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function dosTime(d) {
    return ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() >> 1) & 31);
  }
  function dosDate(d) {
    return (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  }

  function u16(view, off, v) { view.setUint16(off, v & 0xFFFF, true); }
  function u32(view, off, v) { view.setUint32(off, v >>> 0, true); }

  /* files: [{name, bytes: Uint8Array}] -> Uint8Array */
  function makeZip(files) {
    const enc = new TextEncoder();
    const now = new Date();
    const time = dosTime(now), date = dosDate(now);
    const entries = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const data = f.bytes instanceof Uint8Array ? f.bytes : new Uint8Array(f.bytes);
      const crc = crc32(data);
      const head = new Uint8Array(30 + nameBytes.length);
      const hv = new DataView(head.buffer);
      u32(hv, 0, 0x04034B50);
      u16(hv, 4, 20);
      u16(hv, 6, 0x0800);
      u16(hv, 8, 0);
      u16(hv, 10, time);
      u16(hv, 12, date);
      u32(hv, 14, crc);
      u32(hv, 18, data.length);
      u32(hv, 22, data.length);
      u16(hv, 26, nameBytes.length);
      u16(hv, 28, 0);
      head.set(nameBytes, 30);
      entries.push({ nameBytes, data, crc, head, offset });
      offset += head.length + data.length;
    }

    const centralSize = entries.reduce((s, e) => s + 46 + e.nameBytes.length, 0);
    const out = new Uint8Array(offset + centralSize + 22);
    const ov = new DataView(out.buffer);
    let p = 0;
    for (const e of entries) {
      out.set(e.head, p); p += e.head.length;
      out.set(e.data, p); p += e.data.length;
    }
    const cdStart = p;
    for (const e of entries) {
      const ch = new Uint8Array(46 + e.nameBytes.length);
      const cv = new DataView(ch.buffer);
      u32(cv, 0, 0x02014B50);
      u16(cv, 4, 20);
      u16(cv, 6, 20);
      u16(cv, 8, 0x0800);
      u16(cv, 10, 0);
      u16(cv, 12, time);
      u16(cv, 14, date);
      u32(cv, 16, e.crc);
      u32(cv, 20, e.data.length);
      u32(cv, 24, e.data.length);
      u16(cv, 28, e.nameBytes.length);
      u16(cv, 30, 0);
      u16(cv, 32, 0);
      u16(cv, 34, 0);
      u16(cv, 36, 0);
      u32(cv, 38, 0);
      u32(cv, 42, e.offset);
      ch.set(e.nameBytes, 46);
      out.set(ch, p); p += ch.length;
    }
    u32(ov, p, 0x06054B50);
    u16(ov, p + 4, 0);
    u16(ov, p + 6, 0);
    u16(ov, p + 8, entries.length);
    u16(ov, p + 10, entries.length);
    u32(ov, p + 12, centralSize);
    u32(ov, p + 16, cdStart);
    u16(ov, p + 20, 0);
    return out;
  }

  Object.assign(LC, { makeZip, crc32 });
})(window);
