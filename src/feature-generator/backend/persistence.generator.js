import { groupFields, hasMediaField } from '../fields/field-mappers.js';
import { getBackendFilePath } from '../../utils/project-paths.js';
import { isDapperOnly, usesDapper } from './architecture.js';
import { planDapperPersistenceFiles } from './dapper-persistence.generator.js';
import { planDbSetUpdates } from './clean-architecture.js';
import {
  collectionStorage,
  mediaDeleteBehavior,
  relationshipDeleteBehavior,
} from './schema-naming.js';

/**
 * @param {object} config
 * @returns {{ relativePath: string, contents: string }[]}
 */
export function planPersistenceFiles(config) {
  if (isDapperOnly(config.orm)) {
    return planDapperPersistenceFiles(config);
  }

  const { singularName } = config.feature;

  /** @type {{ relativePath: string, contents: string }[]} */
  const files = [
    {
      relativePath: getBackendFilePath(
        config,
        'Infrastructure',
        'Persistence',
        'Configurations',
        `${singularName}Configuration.cs`,
      ),
      contents: renderConfiguration(config),
    },
  ];

  if (usesDapper(config.orm)) {
    files.push(...planDapperPersistenceFiles(config));
  }

  return files;
}

/**
 * Upsert DbSet members into the canonical persistence abstractions.
 * @param {object} config
 */
export function planPersistenceRegistryUpdates(config) {
  if (isDapperOnly(config.orm)) {
    return [];
  }

  return planDbSetUpdates(
    config,
    config.projectName,
    config.feature.singularName,
    config.feature.pluralName,
  );
}

/**
 * @param {object} config
 */
function storageAvailable(config) {
  return config.hasFileStorage ?? hasMediaField(config.fields);
}

/**
 * @param {object} config
 */
function renderConfiguration(config) {
  const { singularName, pluralName } = config.feature;
  const ns = config.projectName;
  const groups = groupFields(config.fields);
  const hasStorage = storageAvailable(config);

  /** @type {string[]} */
  const blocks = [];

  const scalarBlock = groups.scalar
    .map((field) => scalarConfig(field))
    .filter(Boolean)
    .join('\n\n');
  if (scalarBlock) {
    blocks.push(scalarBlock);
  }

  const enumBlock = groups.enums
    .map((field) => enumConfig(field))
    .join('\n\n');
  if (enumBlock) {
    blocks.push(enumBlock);
  }

  const toOneBlock = groups.toOne
    .map((field) => toOneConfig(config, field))
    .join('\n\n');
  if (toOneBlock) {
    blocks.push(toOneBlock);
  }

  const toManyBlock = groups.toMany
    .map((field) => toManyConfig(config, field))
    .join('\n\n');
  if (toManyBlock) {
    blocks.push(toManyBlock);
  }

  if (hasStorage) {
    const singleMediaBlock = groups.mediaSingle
      .map((field) => mediaSingleConfig(config, field))
      .join('\n\n');
    if (singleMediaBlock) {
      blocks.push(singleMediaBlock);
    }

    const multiMediaBlock = groups.mediaMultiple
      .map((field) => joinTableConfig(config, field, 'StoredFile'))
      .join('\n\n');
    if (multiMediaBlock) {
      blocks.push(multiMediaBlock);
    }
  }

  const configBody = blocks.length > 0 ? `\n${blocks.join('\n\n')}\n` : '\n';

  return `using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;
using ${ns}.Domain.Entities;

namespace ${ns}.Infrastructure.Persistence.Configurations;

public sealed class ${singularName}Configuration : IEntityTypeConfiguration<${singularName}>
{
    public void Configure(EntityTypeBuilder<${singularName}> builder)
    {
        builder.ToTable("${pluralName}");
        builder.HasKey(entity => entity.Id);
${configBody}    }
}
`;
}

/**
 * @param {object} field
 */
function scalarConfig(field) {
  if (field.type === 'string') {
    const max = field.maxLength ?? 200;
    const required = field.required && !field.nullable ? '.IsRequired()' : '';
    return `        builder.Property(entity => entity.${field.name})
            ${required ? `${required}\n            ` : ''}.HasMaxLength(${max});`;
  }

  if (field.type === 'decimal') {
    return `        builder.Property(entity => entity.${field.name})
            .HasPrecision(${field.precision ?? 18}, ${field.scale ?? 2});`;
  }

  if (field.required && !field.nullable && field.type !== 'boolean') {
    return `        builder.Property(entity => entity.${field.name}).IsRequired();`;
  }

  return null;
}

/**
 * @param {object} field
 */
function enumConfig(field) {
  const required = field.required && !field.nullable ? '\n            .IsRequired()' : '';
  return `        builder.Property(entity => entity.${field.name})
            .HasConversion<int>()${required};`;
}

/**
 * @param {object} config
 * @param {object} field
 */
function toOneConfig(config, field) {
  const requiredCall = field.required && !field.nullable
    ? '\n            .IsRequired()'
    : '';

  return `        builder.HasOne(entity => entity.${field.name})
            .WithMany()
            .HasForeignKey(entity => entity.${field.foreignKeyName})
            .OnDelete(DeleteBehavior.${relationshipDeleteBehavior(config, field)})${requiredCall};

        builder.HasIndex(entity => entity.${field.foreignKeyName});`;
}

/**
 * @param {object} config
 * @param {object} field
 */
function toManyConfig(config, field) {
  if (field.relationshipType !== 'one-to-many') {
    return joinTableConfig(config, field, field.target);
  }

  return `        builder.HasMany(entity => entity.${field.collectionName})
            .WithOne()
            .HasForeignKey("${collectionStorage(config, field).ownerColumn}")
            .OnDelete(DeleteBehavior.${relationshipDeleteBehavior(config, field)});`;
}

/**
 * Join tables use explicit names so several collections may point at the same entity and
 * Dapper queries can rely on them. Only the owner side cascades: a second cascading path
 * from the item side is rejected by SQL Server.
 *
 * @param {object} config
 * @param {object} field
 * @param {string} itemEntity
 */
function joinTableConfig(config, field, itemEntity) {
  const { singularName } = config.feature;
  const { table, ownerColumn, itemColumn } = collectionStorage(config, field);

  return `        builder.HasMany(entity => entity.${field.collectionName})
            .WithMany()
            .UsingEntity<Dictionary<string, object>>(
                "${table}",
                item => item.HasOne<${itemEntity}>()
                    .WithMany()
                    .HasForeignKey("${itemColumn}")
                    .OnDelete(DeleteBehavior.Restrict),
                owner => owner.HasOne<${singularName}>()
                    .WithMany()
                    .HasForeignKey("${ownerColumn}")
                    .OnDelete(DeleteBehavior.Cascade),
                link =>
                {
                    link.ToTable("${table}");
                    link.HasKey("${ownerColumn}", "${itemColumn}");
                });`;
}

/**
 * @param {object} config
 * @param {object} field
 */
function mediaSingleConfig(config, field) {
  const isRequired = field.required && !field.nullable;
  const requiredCall = isRequired ? '\n            .IsRequired()' : '';

  return `        builder.HasOne(entity => entity.${field.name})
            .WithMany()
            .HasForeignKey(entity => entity.${field.foreignKeyName})
            .OnDelete(DeleteBehavior.${mediaDeleteBehavior(config, field)})${requiredCall};

        builder.HasIndex(entity => entity.${field.foreignKeyName});`;
}
