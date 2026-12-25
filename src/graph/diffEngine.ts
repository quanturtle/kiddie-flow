import { DataSample, FieldDiff, SchemaDelta } from './types';

export type ComputedTransformDiff = {
  rowsIn?: number;
  rowsOut?: number;
  rowChangeKind: 'exploded' | 'filtered' | 'deduped' | 'same' | 'unknown';
  rowBadge: string | null;
  columnsAdded: string[];
  columnsRemoved: string[];
  columnsChanged: string[];
  columnsUnchanged: string[];
  fieldDiffs: FieldDiff[];
};

const inferRowCount = (sample?: DataSample): number | undefined => {
  if (!sample) return undefined;
  if (typeof sample.totalRows === 'number') return sample.totalRows;
  if (sample.format === 'table' && Array.isArray(sample.rows)) return sample.rows.length;
  if (sample.format === 'json' && sample.raw) {
    try {
      const parsed = JSON.parse(sample.raw);
      if (Array.isArray(parsed)) return parsed.length;
      if (parsed && typeof parsed === 'object') return 1;
    } catch {
      return undefined;
    }
  }
  return undefined;
};

const extractRepresentativeObject = (sample?: DataSample): Record<string, unknown> | null => {
  if (!sample) return null;
  if (sample.format === 'table' && Array.isArray(sample.rows) && sample.rows.length > 0) {
    return sample.rows[0];
  }
  if (sample.format === 'json' && sample.raw) {
    try {
      const parsed = JSON.parse(sample.raw);
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0] && typeof parsed[0] === 'object') {
        return parsed[0] as Record<string, unknown>;
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
};

const valuesEqual = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null || typeof a !== 'object') return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
};

export const computeTransformDiff = (params: {
  sampleIn?: DataSample;
  sampleOut?: DataSample;
  explicitDiffs?: FieldDiff[];
  rowsIn?: number;
  rowsOut?: number;
  schemaDelta?: SchemaDelta;
}): ComputedTransformDiff => {
  const rowsIn = params.rowsIn ?? inferRowCount(params.sampleIn);
  const rowsOut = params.rowsOut ?? inferRowCount(params.sampleOut);

  let rowChangeKind: ComputedTransformDiff['rowChangeKind'] = 'unknown';
  let rowBadge: string | null = null;

  if (typeof rowsIn === 'number' && typeof rowsOut === 'number') {
    rowBadge = `${rowsIn} → ${rowsOut}`;
    if (rowsOut > rowsIn) {
      rowChangeKind = 'exploded';
    } else if (rowsOut < rowsIn) {
      rowChangeKind = rowsOut === 1 ? 'deduped' : 'filtered';
    } else {
      rowChangeKind = 'same';
    }
  }

  let fieldDiffs: FieldDiff[] = [];
  if (params.explicitDiffs && params.explicitDiffs.length > 0) {
    fieldDiffs = params.explicitDiffs;
  } else {
    const inObj = extractRepresentativeObject(params.sampleIn);
    const outObj = extractRepresentativeObject(params.sampleOut);

    if (inObj && outObj) {
      const allKeys = Array.from(new Set([...Object.keys(inObj), ...Object.keys(outObj)]));
      for (const field of allKeys) {
        const hasIn = Object.prototype.hasOwnProperty.call(inObj, field);
        const hasOut = Object.prototype.hasOwnProperty.call(outObj, field);
        if (!hasIn && hasOut) {
          fieldDiffs.push({ field, status: 'added', after: outObj[field] });
        } else if (hasIn && !hasOut) {
          fieldDiffs.push({ field, status: 'removed', before: inObj[field] });
        } else if (!valuesEqual(inObj[field], outObj[field])) {
          fieldDiffs.push({
            field,
            status: 'changed',
            before: inObj[field],
            after: outObj[field],
          });
        } else {
          fieldDiffs.push({
            field,
            status: 'unchanged',
            before: inObj[field],
            after: outObj[field],
          });
        }
      }
    }
  }

  const columnsAdded = new Set<string>(params.schemaDelta?.added ?? []);
  const columnsRemoved = new Set<string>(params.schemaDelta?.removed ?? []);
  const columnsChanged = new Set<string>(
    (params.schemaDelta?.modified ?? []).map(m => m.column)
  );
  const columnsUnchanged = new Set<string>();

  for (const diff of fieldDiffs) {
    if (diff.status === 'added') columnsAdded.add(diff.field);
    else if (diff.status === 'removed') columnsRemoved.add(diff.field);
    else if (diff.status === 'changed') columnsChanged.add(diff.field);
    else if (diff.status === 'unchanged') columnsUnchanged.add(diff.field);
  }

  return {
    rowsIn,
    rowsOut,
    rowChangeKind,
    rowBadge,
    columnsAdded: Array.from(columnsAdded),
    columnsRemoved: Array.from(columnsRemoved),
    columnsChanged: Array.from(columnsChanged),
    columnsUnchanged: Array.from(columnsUnchanged),
    fieldDiffs,
  };
};
