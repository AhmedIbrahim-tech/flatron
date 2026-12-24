import { groupFields } from '../fields/field-types.js';
import { getBackendFilePath } from '../../utils/project-paths.js';

export function planEnumFiles(config) {
  const ns = config.projectName;
  const { enums } = groupFields(config.fields);

  const unique = new Map();
  for (const field of enums) {
    if (!unique.has(field.enumName)) {
      unique.set(field.enumName, field);
    } else {
      const existing = unique.get(field.enumName);
      if (
        existing.enumValues.join('|') !== field.enumValues.join('|')
      ) {
        throw new Error(
          `Enum "${field.enumName}" is declared with conflicting values in feature "${config.feature.singularName}".`,
        );
      }
    }
  }

  const files = [];

  for (const field of unique.values()) {
    files.push({
      relativePath: getBackendFilePath(config, 'Domain', 'Enums', `${field.enumName}.cs`),
      contents: renderEnum(ns, field),
      writeMode: 'ifMissing',
      conflict: {
        type: 'enum',
        name: field.enumName,
        values: [...field.enumValues],
      },
    });
  }

  return files;
}

function renderEnum(ns, field) {
  const members = field.enumValues
    .map((value, index) => `    ${value} = ${index + 1},`)
    .join('\n');

  return `namespace ${ns}.Domain.Enums;

public enum ${field.enumName}
{
${members}
}
`;
}
