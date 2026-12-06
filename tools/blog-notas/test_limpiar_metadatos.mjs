// node tools/blog-notas/test_limpiar_metadatos.mjs  → prueba con imágenes sintéticas (sin red).
import assert from "node:assert/strict";
import { stripImageMetadata } from "./limpiar_metadatos.mjs";

const seg = (m, payload) => { const l = Buffer.alloc(2); l.writeUInt16BE(payload.length + 2); return Buffer.concat([Buffer.from([0xff, m]), l, payload]); };
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
  seg(0xeb, Buffer.from("JP\0\0c2pa manifest", "latin1")),
  seg(0xe1, Buffer.from("http://ns.adobe.com/xap/1.0/\0<x/>", "latin1")),
  seg(0xda, Buffer.from([0, 0])), Buffer.from([0x12, 0xff, 0x00, 0x34]),
  Buffer.from([0xff, 0xd9]),
]);
const r = stripImageMetadata(jpeg);
assert.equal(r.ok, true, r.error);
assert.deepEqual(r.eliminados, ["APP11-JUMBF/C2PA", "APP1-XMP"]);
assert.equal(r.buffer.includes(Buffer.from("c2pa")), false);
assert.equal(r.buffer.subarray(-2).toString("hex"), "ffd9");

const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); return Buffer.concat([l, Buffer.from(t, "latin1"), d, Buffer.alloc(4)]); };
const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", Buffer.alloc(13)), chunk("caBX", Buffer.from("c2pa")), chunk("IDAT", Buffer.alloc(3)), chunk("IEND", Buffer.alloc(0))]);
const p = stripImageMetadata(png);
assert.equal(p.ok, true, p.error);
assert.deepEqual(p.eliminados, ["PNG-caBX"]);

assert.equal(stripImageMetadata(Buffer.from("no es imagen")).ok, false);
console.log("OK limpiar_metadatos: 3 casos");
