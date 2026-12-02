import { describe, expect, it } from 'vitest';
import { buildAnswerSnapshot, buildSubmissionData } from '../../../../public/form-data.js';

const definition = {
  sections: [{ fields: [
    { id: 'date', type: 'date' },
    { id: 'verified', type: 'checkbox' },
    { id: 'notes', type: 'textarea' },
    { id: 'rows', type: 'table', columns: [{ id: 'time', type: 'time' }, { id: 'ok', type: 'passfail' }] },
    { id: 'fixed', type: 'table', fixedRows: ['A', 'B'], columns: [{ id: 'result', type: 'passfail' }] },
    { id: 'checks', type: 'matrix', columns: [{ id: 'line', label: 'Line' }], items: [{ id: 'a', label: 'A' }] },
    { id: 'documents', type: 'photos' },
    { id: 'instructions', type: 'note' },
  ] }],
};

describe('canonical form answer snapshot', () => {
  it('collects scalar values and preserves an explicit false checkbox', () => {
    expect(buildAnswerSnapshot(definition, [
      { name: 'date', value: '2026-12-01' },
      { name: 'verified', value: false },
      { name: 'notes', value: '' },
    ])).toMatchObject({ date: '2026-12-01', verified: false });
  });

  it('removes blank dynamic rows but keeps row types and entered values', () => {
    expect(buildAnswerSnapshot(definition, [
      { name: 'rows.0.time', value: '' },
      { name: 'rows.1.rowType', value: 'full' },
      { name: 'rows.1.time', value: '09:30' },
      { name: 'rows.3.ok', value: 'Pass' },
    ])).toMatchObject({ rows: [
      { rowType: 'full', time: '09:30' },
      { ok: 'Pass' },
    ] });
  });

  it('does not create a dynamic row from an unchecked checkbox alone', () => {
    const withCheckbox = structuredClone(definition);
    withCheckbox.sections[0].fields.find(field => field.id === 'rows').columns.push({ id: 'done', type: 'checkbox' });
    expect(buildAnswerSnapshot(withCheckbox, [
      { name: 'rows.0.done', value: false },
      { name: 'rows.1.time', value: '10:00' },
      { name: 'rows.1.done', value: false },
    ]).rows).toEqual([{ time: '10:00', done: false }]);
  });

  it('canonicalizes sparse source rows when an attachment keeps a row', () => {
    const result = buildSubmissionData(definition, [
      { name: 'rows.4.time', value: '' },
    ], [], [{ fieldPath: 'rows.4.photo', file: 'test' }]);
    expect(result.answers.rows).toEqual([{}]);
    expect(result.attachments[0].fieldPath).toBe('rows.0.photo');
  });

  it('retains every published fixed row, including an incomplete one', () => {
    expect(buildAnswerSnapshot(definition, [
      { name: 'fixed.0.result', value: 'Accept' },
      { name: 'fixed.1.result', value: '' },
    ]).fixed).toEqual([{ result: 'Accept' }, {}]);
  });

  it('uses canonical matrix marks alongside readings and initials', () => {
    expect(buildAnswerSnapshot(definition, [
      { name: 'checks.a.reading', value: '250' },
      { name: 'checks.initials.line', value: 'QA' },
    ], [{ name: 'checks.a.line', value: 'attention' }])).toMatchObject({
      checks: { a: { reading: '250', line: 'attention' }, initials: { line: 'QA' } },
    });
  });
});
