import { logger } from './logger.js';

export function isPromptCancellation(error) {
  if (!error) {
    return false;
  }

  if (typeof error === 'object' && error !== null) {
    const err = (error);
    const name = err.name;
    if (
      name === 'ExitPromptError' ||
      name === 'CancelPromptError' ||
      name === 'AbortPromptError' ||
      name === 'UserCancellationError'
    ) {
      return true;
    }

    if (
      typeof err.message === 'string' &&
      (err.message.includes('force closed the prompt') ||
        err.message.includes('User force closed') ||
        err.message.includes('Prompt was cancelled'))
    ) {
      return true;
    }
  }

  return false;
}

export function handleCliCancellation(error, message = 'Project generation cancelled.') {
  if (isPromptCancellation(error)) {
    logger.warn(message);
    process.exitCode = 130;
    return true;
  }

  return false;
}
