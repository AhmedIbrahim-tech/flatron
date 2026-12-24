import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { renderApiServiceExtensions } from '../src/feature-generator/backend/clean-architecture.js';

const TEMPLATE_PATH = fileURLToPath(
  new URL('../src/templates/backend/API/Middleware/GlobalExceptionHandler.cs', import.meta.url),
);

test('GlobalExceptionHandler injects IHostEnvironment and hides exception.Message outside Development', () => {
  const source = fs.readFileSync(TEMPLATE_PATH, 'utf8');

  assert.match(source, /using Microsoft\.Extensions\.Hosting;/);
  assert.match(source, /private readonly IHostEnvironment _environment;/);
  assert.match(source, /IHostEnvironment environment/);
  assert.match(source, /_environment\.IsDevelopment\(\)/);

  // Must not unconditionally assign Detail = exception.Message
  assert.doesNotMatch(source, /Detail\s*=\s*exception\.Message\s*[,}]/);

  // Generic safe fallback message for non-Development environments
  assert.match(source, /An unexpected error occurred\. Please try again later\./);

  // Original exception is still logged server-side
  assert.match(source, /_logger\.LogError\(\s*exception,/);
});

test('GlobalExceptionHandler preserves ApplicationValidationException and DomainException handling', () => {
  const source = fs.readFileSync(TEMPLATE_PATH, 'utf8');

  assert.match(source, /if \(exception is ApplicationValidationException validationException\)/);
  assert.match(source, /title = "Validation failed"/);
  assert.match(source, /errors = validationException\.Errors/);

  assert.match(source, /using __PASCAL_NAME__\.Domain\.Exceptions;/);
  assert.match(source, /if \(exception is DomainException domainException\)/);
  assert.match(source, /Title = "Business rule violation"/);
  assert.match(source, /Detail = domainException\.Message/);
});

test('Both Controllers and Minimal API register GlobalExceptionHandler and ProblemDetails consistently', () => {
  const controllersDi = renderApiServiceExtensions('AcmeApp', { minimalApi: false });
  const minimalApiDi = renderApiServiceExtensions('AcmeApp', { minimalApi: true });

  for (const di of [controllersDi, minimalApiDi]) {
    assert.match(di, /services\.AddExceptionHandler<GlobalExceptionHandler>\(\);/);
    assert.match(di, /services\.AddProblemDetails\(\);/);
  }
});
