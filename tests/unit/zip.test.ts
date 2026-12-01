import { describe, expect, it } from 'vitest';
import { crc32, looksLikeZip, makeZip, readZip, ZipError } from '../../services/zip';
import { imageMime, photoFileName, planPhotoRestore, validPhotoRows, derivedId, PhotoBackupRow } from '../../services/backup';

const text = (s: string) => new Blob([s]);

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  it('reads back what it writes, with UTF-8 names and binary data', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0, 1, 2, 250]);
    const zip = await makeZip([{ name: 'backup.json', data: text('{"a":1}') }, { name: 'photos/brouwerij-é.jpg', data: new Blob([bytes]) }]);
    expect(await looksLikeZip(zip)).toBe(true);
    const files = await readZip(zip);
    expect([...files.keys()]).toEqual(['backup.json', 'photos/brouwerij-é.jpg']);
    expect(await files.get('backup.json')!.text()).toBe('{"a":1}');
    expect(new Uint8Array(await files.get('photos/brouwerij-é.jpg')!.arrayBuffer())).toEqual(bytes);
  });

  it('reads deflated entries (a backup zipped again by the computer)', async () => {
    const zip = new Uint8Array(await (await makeZip([{ name: 'a.txt', data: text('hallo hallo hallo hallo') }])).arrayBuffer());
    const raw = new TextEncoder().encode('hallo hallo hallo hallo');
    const deflated = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
    // Rebuild the same archive with the deflated data and method 8
    const name = new TextEncoder().encode('a.txt');
    const local = zip.slice(0, 30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint16(8, 8, true); lv.setUint32(18, deflated.length, true);
    const cdStart = 30 + name.length + raw.length;
    const central = zip.slice(cdStart, cdStart + 46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint16(10, 8, true); cv.setUint32(20, deflated.length, true);
    const end = zip.slice(cdStart + 46 + name.length);
    new DataView(end.buffer).setUint32(16, local.length + deflated.length, true);
    const files = await readZip(new Blob([local, deflated, central, end]));
    expect(await files.get('a.txt')!.text()).toBe('hallo hallo hallo hallo');
  });

  it('refuses what is not a ZIP', async () => {
    expect(await looksLikeZip(text('{"format":"x"}'))).toBe(false);
    await expect(readZip(text('no zip here'))).rejects.toBeInstanceOf(ZipError);
  });
});

describe('photos in a backup', () => {
  const row = (id: string, target: string): PhotoBackupRow => ({ id, kind: 'tasting', target_type: 'tasting_note', target_id: target, mime: 'image/webp' });

  it('names the files', () => {
    expect(photoFileName({ id: 'x', mime: 'image/jpeg' })).toBe('photos/x.jpg');
    expect(photoFileName({ id: 'x', mime: 'image/webp' }, true)).toBe('photos/x_thumb.webp');
  });

  it('recognises WebP and JPEG only', () => {
    expect(imageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(imageMime(new TextEncoder().encode('RIFF\0\0\0\0WEBPVP8 '))).toBe('image/webp');
    expect(imageMime(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });

  it('keeps only well-formed rows', () => {
    const ok = row('00000000-0000-0000-0000-000000000001', 'n1');
    expect(validPhotoRows([ok, { ...ok, kind: 'avatar' }, { ...ok, id: '../x' }, { ...ok, mime: 'image/svg+xml' }, null, 'x'])).toEqual([ok]);
    expect(validPhotoRows(undefined)).toEqual([]);
  });

  it('keeps ids in the same brewery and skips photos that are there', async () => {
    const a = row('00000000-0000-0000-0000-000000000001', 'n1'), b = row('00000000-0000-0000-0000-000000000002', 'n2');
    const plan = await planPhotoRestore([a, b], { sameBrewery: true, idMap: { n1: 'n1', n2: 'n2' } }, 'brew', new Set([a.id]));
    expect(plan.present).toBe(1);
    expect(plan.add).toEqual([{ source: b, row: b }]);
  });

  it('gives new, repeatable ids in another brewery and follows the item', async () => {
    const a = row('00000000-0000-0000-0000-000000000001', 'n1');
    const plan = await planPhotoRestore([a], { sameBrewery: false, idMap: { n1: 'new-n1' } }, 'other', new Set());
    expect(plan.add[0].row.id).toBe(await derivedId('other', a.id));
    expect(plan.add[0].row.target_id).toBe('new-n1');
    const again = await planPhotoRestore([a], { sameBrewery: false, idMap: { n1: 'new-n1' } }, 'other', new Set([plan.add[0].row.id]));
    expect(again).toEqual({ add: [], present: 1 });
  });
});
