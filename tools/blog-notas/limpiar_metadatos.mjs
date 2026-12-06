// Quita de una imagen JPEG o PNG los metadatos que no se publican: Exif/XMP, IPTC, JUMBF/C2PA (FLUX 3.1 lo incrusta en APP11),
// comentarios y, en PNG, caBX/eXIf/tEXt/iTXt/zTXt/tIME. Conserva la orientación Exif. Misma función que el nodo «Quitar metadatos Render» de F3.
// Devuelve { ok, formato, bytes_antes, bytes_despues, eliminados, orientacion, buffer, error }; si falla, ok=false y buffer=null.
import { Buffer } from "node:buffer";

export function stripImageMetadata(input) {
  const buf = Buffer.from(input);
  const res = { ok: false, formato: 'desconocido', bytes_antes: buf.length, bytes_despues: 0, eliminados: [], orientacion: 1, buffer: null, error: '' };
  const u16 = (b, o, le) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (b, o, le) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  function leerOrientacion(seg) { // seg = payload APP1 que empieza con "Exif\0\0"
    try {
      const t = seg.subarray(6);
      const le = t.toString('latin1', 0, 2) === 'II';
      if (!le && t.toString('latin1', 0, 2) !== 'MM') return 1;
      const ifd = u32(t, 4, le);
      const n = u16(t, ifd, le);
      for (let k = 0; k < n; k++) {
        const e = ifd + 2 + k * 12;
        if (u16(t, e, le) === 0x0112) { const v = u16(t, e + 8, le); return v >= 1 && v <= 8 ? v : 1; }
      }
    } catch (e) { /* EXIF corrupto: se ignora */ }
    return 1;
  }
  function app1Orientacion(v) { // Exif mínimo big-endian: header TIFF + IFD0 con 1 entrada (Orientation)
    const tiff = Buffer.from([0x4D, 0x4D, 0x00, 0x2A, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, v, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
    const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
    const len = Buffer.alloc(2); len.writeUInt16BE(payload.length + 2);
    return Buffer.concat([Buffer.from([0xFF, 0xE1]), len, payload]);
  }
  try {
    if (buf.length > 3 && buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
      res.formato = 'jpeg';
      const partes = [buf.subarray(0, 2)];
      let i = 2, fin = -1, insertarEn = 1, orient = 1;
      while (i < buf.length) {
        if (buf[i] !== 0xFF) throw new Error('marcador JPEG inválido en byte ' + i);
        let m = buf[i + 1];
        if (m === 0xFF) { i++; continue; }                       // relleno 0xFF
        if (m === 0xD9) { partes.push(buf.subarray(i, i + 2)); fin = i + 2; break; }
        if ((m >= 0xD0 && m <= 0xD7) || m === 0x01) { partes.push(buf.subarray(i, i + 2)); i += 2; continue; }
        const L = buf.readUInt16BE(i + 2);
        if (L < 2 || i + 2 + L > buf.length) throw new Error('segmento truncado 0x' + m.toString(16));
        const seg = buf.subarray(i, i + 2 + L);
        const payload = buf.subarray(i + 4, i + 2 + L);
        let quitar = null;
        if (m === 0xE1) { quitar = payload.toString('latin1', 0, 6) === 'Exif\0\0' ? 'APP1-Exif' : 'APP1-XMP'; if (quitar === 'APP1-Exif') orient = leerOrientacion(payload); }
        else if (m === 0xED) quitar = 'APP13-IPTC';
        else if (m === 0xEB) quitar = 'APP11-JUMBF/C2PA';
        else if (m === 0xFE) quitar = 'COM';
        else if (m === 0xE2 && payload.toString('latin1', 0, 4) === 'MPF\0') quitar = 'APP2-MPF';
        if (quitar) res.eliminados.push(quitar); else { partes.push(seg); if (m === 0xE0) insertarEn = partes.length; }
        i += 2 + L;
        if (m === 0xDA) {                                        // datos entrópicos hasta el siguiente marcador real
          let j = i;
          while (j < buf.length - 1) {
            if (buf[j] === 0xFF) {
              const n = buf[j + 1];
              if (n === 0x00 || (n >= 0xD0 && n <= 0xD7) || n === 0xFF) { j += (n === 0xFF ? 1 : 2); continue; }
              break;
            }
            j++;
          }
          partes.push(buf.subarray(i, j));
          i = j;
        }
      }
      if (fin < 0) throw new Error('JPEG sin EOI');
      if (fin < buf.length) res.eliminados.push('datos tras EOI (' + (buf.length - fin) + ' B: MPO/gain map)');
      res.orientacion = orient;
      if (orient !== 1) partes.splice(insertarEn, 0, app1Orientacion(orient));
      res.buffer = Buffer.concat(partes);
    } else if (buf.length > 8 && buf.readUInt32BE(0) === 0x89504E47 && buf.readUInt32BE(4) === 0x0D0A1A0A) {
      res.formato = 'png';
      const QUITAR = ['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME', 'caBX'];
      const partes = [buf.subarray(0, 8)];
      let i = 8, iend = false;
      while (i + 12 <= buf.length) {
        const L = buf.readUInt32BE(i);
        const tipo = buf.toString('latin1', i + 4, i + 8);
        if (i + 12 + L > buf.length) throw new Error('chunk PNG truncado ' + tipo);
        if (QUITAR.includes(tipo)) res.eliminados.push('PNG-' + tipo); else partes.push(buf.subarray(i, i + 12 + L));
        i += 12 + L;
        if (tipo === 'IEND') { iend = true; break; }
      }
      if (!iend) throw new Error('PNG sin IEND');
      res.buffer = Buffer.concat(partes);
    } else {
      throw new Error('formato no soportado para limpieza (solo JPEG/PNG)');
    }
    res.bytes_despues = res.buffer.length;
    res.ok = true;
  } catch (e) {
    res.ok = false; res.buffer = null; res.error = String(e.message || e);
  }
  return res;
}
