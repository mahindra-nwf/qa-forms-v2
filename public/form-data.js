const attachmentPathPattern = /^[a-z][a-zA-Z0-9]*(?:\.[0-9]+\.[a-z][a-zA-Z0-9]*)?$/;

const hasValue = value => value === false || value === true || (value !== null && value !== undefined && String(value).trim() !== '');
const setPath = (target, path, value) => {
  let cursor = target;
  path.forEach((part, index) => {
    if (index === path.length - 1) cursor[part] = value;
    else cursor = cursor[part] ||= {};
  });
};

function buildSnapshot(definition, entries, matrixMarks = [], attachmentPaths = []) {
  const answers = {};
  const rowIndexes = {};
  const values = new Map();
  for (const entry of entries) values.set(entry.name, entry.value);

  for (const section of definition.sections) {
    for (const field of section.fields) {
      if (field.type === 'note' || field.type === 'info' || field.type === 'photos') continue;

      if (field.type === 'table') {
        const rows = new Map();
        const prefix = `${field.id}.`;
        for (const [name, value] of values) {
          if (!name.startsWith(prefix)) continue;
          const [, rowText, columnId] = name.split('.');
          if (!/^\d+$/.test(rowText) || !columnId) continue;
          const rowIndex = Number(rowText);
          const row = rows.get(rowIndex) || {};
          if (hasValue(value)) row[columnId] = value;
          rows.set(rowIndex, row);
        }
        const fixedCount = field.fixedRows?.length || 0;
        const attachedIndexes = attachmentPaths.flatMap(path => {
          const [root, row] = path.split('.');
          return root === field.id && /^\d+$/.test(row || '') ? [Number(row)] : [];
        });
        const indexes = new Set(rows.keys());
        for (let index = 0; index < fixedCount; index++) indexes.add(index);
        attachedIndexes.forEach(index => indexes.add(index));
        const sourceIndexes = [...indexes].sort((a, b) => a - b)
          .filter(index => {
            if (index < fixedCount || attachedIndexes.includes(index)) return true;
            const row = rows.get(index) || {};
            return Object.entries(row).some(([key, value]) => key === 'rowType' || value !== false);
          });
        const ordered = sourceIndexes.map(index => rows.get(index) || {});
        rowIndexes[field.id] = new Map(sourceIndexes.map((source, canonical) => [source, canonical]));
        if (ordered.length) answers[field.id] = ordered;
        continue;
      }

      if (field.type === 'matrix') {
        const matrix = {};
        const prefix = `${field.id}.`;
        for (const [name, value] of values) {
          if (!name.startsWith(prefix) || !hasValue(value)) continue;
          setPath(matrix, name.slice(prefix.length).split('.'), value);
        }
        for (const mark of matrixMarks) {
          if (!mark.name.startsWith(prefix)) continue;
          setPath(matrix, mark.name.slice(prefix.length).split('.'), mark.value);
        }
        if (Object.keys(matrix).length) answers[field.id] = matrix;
        continue;
      }

      const value = values.get(field.id);
      if (field.type === 'checkbox') answers[field.id] = value === true;
      else if (hasValue(value)) answers[field.id] = value;
    }
  }
  return { answers, rowIndexes };
}

export function buildAnswerSnapshot(definition, entries, matrixMarks = [], attachmentPaths = []) {
  return buildSnapshot(definition, entries, matrixMarks, attachmentPaths).answers;
}

export function buildSubmissionData(definition, entries, matrixMarks = [], attachments = []) {
  const snapshot = buildSnapshot(definition, entries, matrixMarks, attachments.map(item => item.fieldPath));
  const canonicalAttachments = attachments.map(item => {
    const [root, row, column] = item.fieldPath.split('.');
    if (row === undefined) return item;
    const canonicalRow = snapshot.rowIndexes[root]?.get(Number(row));
    if (canonicalRow === undefined) throw new Error('Attachment row is not present in the answer snapshot');
    return { ...item, fieldPath: `${root}.${canonicalRow}.${column}` };
  });
  return { answers: snapshot.answers, attachments: canonicalAttachments };
}

export function collectSubmissionSnapshot(form, definition) {
  const entries = [];
  for (const control of form.querySelectorAll('[name]')) {
    if (control instanceof HTMLInputElement && control.type === 'file') continue;
    if (control instanceof HTMLInputElement && control.type === 'radio' && !control.checked) continue;
    const value = control instanceof HTMLInputElement && control.type === 'checkbox'
      ? control.checked
      : control.value;
    entries.push({ name: control.name, value });
  }

  const matrixMarks = [...form.querySelectorAll('.tick[data-name]')].flatMap(button => {
    const value = button.textContent === '✓' ? 'checked' : button.textContent === '✱' ? 'attention' : null;
    return value ? [{ name: button.dataset.name, value }] : [];
  });

  const attachments = [];
  for (const box of form.querySelectorAll('[data-docs][data-name]')) {
    for (const item of box.docs || []) {
      if (!attachmentPathPattern.test(box.dataset.name)) throw new Error('Invalid attachment field path');
      attachments.push({
        fieldPath: box.dataset.name,
        file: item.file,
        documentType: item.type || null,
      });
    }
  }
  for (const input of form.querySelectorAll('input[type="file"][data-photocell][name]')) {
    const file = input.files?.[0];
    if (!file) continue;
    if (!attachmentPathPattern.test(input.name)) throw new Error('Invalid attachment field path');
    attachments.push({ fieldPath: input.name, file, documentType: null });
  }
  for (const photo of form.photos || []) {
    attachments.push({ fieldPath: 'paperLog', file: photo.file, documentType: null });
  }

  return buildSubmissionData(definition, entries, matrixMarks, attachments);
}
