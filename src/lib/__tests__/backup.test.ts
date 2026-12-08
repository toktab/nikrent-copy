import { describe, expect, it } from 'vitest';
import {
  BACKUP_KIND,
  BACKUP_PARTS,
  onlyParts,
  parseBackup,
  partsOf,
  pickParts,
  restorableParts,
  restoreTarget,
  type BackupFile,
} from '../backup';
import { diffSnapshots, type DataSnapshot } from '../syncDiff';
import type { DrawingDoc, Material } from '../../types';

const mat = (id: string, stock: Record<string, number> = {}, weight = 1): Material => ({
  id,
  name: id,
  category: 'panel',
  w: 90,
  h: 300,
  depth: 10,
  shape: 'rect',
  color: '#888888',
  builtin: false,
  stock,
  weight,
  article: '',
  supplier: '',
});

const doc = (id: string, name = id): DrawingDoc => ({
  id,
  name,
  status: 'active',
  updatedAt: 1,
  pieces: [],
  sketch: [],
  measures: [],
  projectName: '',
  revision: '',
  scale: 50,
  info: { clientName: 'x', prices: { show: true, perM2: 12 } },
});

const server: DataSnapshot = {
  warehouses: [{ id: 'main', name: 'მთავარი' }, { id: 'b', name: 'B' }],
  materials: [mat('p1', { main: 5, b: 2 }), mat('p2', { main: 1 })],
  documents: [doc('d1'), doc('d2')],
};

const backup: DataSnapshot = {
  warehouses: [{ id: 'main', name: 'მთავარი' }],
  materials: [mat('p1', { main: 9 }, 7), mat('p3', { main: 3 })],
  documents: [doc('d1', 'renamed'), doc('d3')],
};

describe('restoreTarget', () => {
  it('merge overwrites by id, adds new, removes nothing', () => {
    const t = restoreTarget(server, backup, 'merge');
    expect(t.documents.map((d) => d.id)).toEqual(['d1', 'd2', 'd3']);
    expect(t.documents[0].name).toBe('renamed');
    const p1 = t.materials.find((m) => m.id === 'p1')!;
    expect(p1.weight).toBe(7);
    // the warehouse only the server knows keeps its count
    expect(p1.stock).toEqual({ main: 9, b: 2 });
    const plan = diffSnapshots(server, t);
    expect(plan.documentsDelete).toEqual([]);
    expect(plan.materialsDelete).toEqual([]);
    expect(plan.warehousesDelete).toEqual([]);
    expect(plan.documentsUpsert.map((d) => d.id).sort()).toEqual(['d1', 'd3']);
  });

  it('replace leaves exactly the file', () => {
    const t = restoreTarget(server, backup, 'replace');
    const plan = diffSnapshots(server, t);
    expect(plan.documentsDelete).toEqual(['d2']);
    expect(plan.materialsDelete).toEqual(['p2']);
    expect(plan.warehousesDelete).toEqual(['b']);
    // p1's stock in the deleted warehouse is zeroed, its own count set
    expect(plan.stockSet).toEqual(
      expect.arrayContaining([
        { materialId: 'p1', warehouseId: 'main', quantity: 9 },
        { materialId: 'p1', warehouseId: 'b', quantity: 0 },
      ]),
    );
  });

  it('drops stock pointing at a warehouse that will not exist', () => {
    const t = restoreTarget(server, { ...backup, materials: [mat('p9', { gone: 4, main: 1 })] }, 'replace');
    expect(t.materials[0].stock).toEqual({ main: 1 });
  });
});

describe('parseBackup', () => {
  const file: BackupFile = {
    kind: BACKUP_KIND,
    version: 1,
    createdAt: '2026-12-05T12:00:00Z',
    source: 'server',
    ...backup,
    templates: [{ id: 't1', name: 'კოლონა', pieces: [], sketch: [], width: 10, height: 10, price: 150 }],
    customAlgorithms: [{ name: 'a', source: 'export default 1' }],
  };

  it('round-trips a file, prices and all', () => {
    const { backup: b, skipped } = parseBackup('﻿' + JSON.stringify(file));
    expect(skipped).toBe(0);
    expect(b.documents.map((d) => d.id)).toEqual(['d1', 'd3']);
    expect(b.documents[0].info?.prices?.perM2).toBe(12);
    expect(b.materials.find((m) => m.id === 'p1')!.stock).toEqual({ main: 9 });
    expect(b.templates?.[0].price).toBe(150);
    expect(b.customAlgorithms).toHaveLength(1);
  });

  it('skips broken records and keeps ids exact', () => {
    const broken = { ...file, materials: [...file.materials, mat('p1'), { name: '' }], documents: [{ id: 'x' }] };
    const { backup: b, skipped } = parseBackup(JSON.stringify(broken));
    expect(b.materials.map((m) => m.id)).toEqual(['p1', 'p3']);
    expect(b.documents).toEqual([]);
    expect(skipped).toBe(3);
  });

  it('refuses a file that is not a backup', () => {
    expect(() => parseBackup('{"kind":"catalog"}')).toThrow();
    expect(() => parseBackup('not json')).toThrow();
  });
});

describe('backing up and restoring by part', () => {
  it('a part left unticked is not touched by a replace', () => {
    // only the drawings: the catalog, stock and warehouses stay as they are
    const t = restoreTarget(server, pickParts(server, backup, ['documents']), 'replace');
    const plan = diffSnapshots(server, t);
    expect(plan.documentsDelete).toEqual(['d2']);
    expect(plan.materialsDelete).toEqual([]);
    expect(plan.warehousesDelete).toEqual([]);
    expect(plan.stockSet).toEqual([]);
  });

  it('the catalog without the stock keeps today’s counts', () => {
    const t = pickParts(server, backup, ['catalog']);
    expect(t.materials.find((m) => m.id === 'p1')).toMatchObject({ weight: 7, stock: { main: 5, b: 2 } });
    expect(t.documents).toBe(server.documents);
  });

  it('the stock without the catalog puts the file’s counts on today’s materials', () => {
    const t = pickParts(server, backup, ['stock']);
    expect(t.materials.map((m) => m.id)).toEqual(['p1', 'p2']);
    expect(t.materials[0]).toMatchObject({ weight: 1, stock: { main: 9 } });
    expect(t.warehouses).toBe(backup.warehouses);
  });

  it('a file taken with some parts says so, and holds nothing else', () => {
    const full: BackupFile = {
      kind: BACKUP_KIND,
      version: 1,
      createdAt: '',
      source: 'server',
      ...backup,
      templates: [],
      customAlgorithms: [],
    };
    const cut = onlyParts(full, ['catalog']);
    expect(partsOf(cut)).toEqual(['catalog']);
    expect(cut.documents).toEqual([]);
    expect(cut.warehouses).toEqual([]);
    expect(cut.materials.every((m) => Object.keys(m.stock).length === 0)).toBe(true);
    expect(cut.templates).toBeNull();
    // and it survives the trip through a file
    expect(partsOf(parseBackup(JSON.stringify(cut)).backup)).toEqual(['catalog']);
    // a file from before parts existed holds everything there was then
    expect(partsOf(parseBackup(JSON.stringify({ ...full, parts: undefined })).backup)).toEqual(
      BACKUP_PARTS.filter((p) => p !== 'ipNames' && p !== 'logs'),
    );
  });

  it('keeps IP names and the log, and never offers the log back', () => {
    const full: BackupFile = {
      kind: BACKUP_KIND,
      version: 1,
      createdAt: '',
      source: 'server',
      ...backup,
      templates: [],
      customAlgorithms: [],
      ipNames: [{ ip: '1.2.3.4', name: 'ბადრის კომპიუტერი' }, { ip: '', name: 'x' }],
      activityLog: [{ id: 1, action: 'deleteSelected' }],
    };
    const { backup: b, skipped } = parseBackup(JSON.stringify(onlyParts(full, ['ipNames', 'logs'])));
    expect(skipped).toBe(1);
    expect(b.ipNames).toEqual([{ ip: '1.2.3.4', name: 'ბადრის კომპიუტერი' }]);
    expect(b.activityLog).toHaveLength(1);
    expect(partsOf(b)).toEqual(['ipNames', 'logs']);
    expect(restorableParts(b)).toEqual(['ipNames']);
  });
});
