export class GenerationError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'GenerationError';
    this.step = details.step ?? 'Unknown step';
    this.command = details.command ?? '(none)';
    this.targetDirectory = details.targetDirectory ?? '(unknown)';
  }
}
