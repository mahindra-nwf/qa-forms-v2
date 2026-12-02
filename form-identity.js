const formFileKey = fileName => fileName.replace(/\.json$/, '');

const formTemplateKey = (regionCode, fileName) => {
  const fileKey = formFileKey(fileName);
  return fileKey === 'receiving-documents'
    ? 'receiving-documents'
    : `${regionCode.toLowerCase()}-${fileKey}`;
};

module.exports = { formFileKey, formTemplateKey };
