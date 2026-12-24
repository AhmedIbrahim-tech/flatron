import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const PREFERENCES_DIR_NAME = '.flatron';
const LEGACY_PREFERENCES_DIR_NAMES = ['.create-fullstack-app', '.generate-fullstack-app'];
const PREFERENCES_FILE_NAME = 'config.json';

export function getUserPreferencesPath() {
  return path.join(os.homedir(), PREFERENCES_DIR_NAME, PREFERENCES_FILE_NAME);
}

export function loadUserPreferences() {
  try {
    let filePath = getUserPreferencesPath();
    if (!fs.existsSync(filePath)) {
      for (const legacyDir of LEGACY_PREFERENCES_DIR_NAMES) {
        const legacyPath = path.join(os.homedir(), legacyDir, PREFERENCES_FILE_NAME);
        if (fs.existsSync(legacyPath)) {
          filePath = legacyPath;
          break;
        }
      }
      if (!fs.existsSync(filePath)) {
        return null;
      }
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveUserPreferences(preferences) {
  try {
    const dirPath = path.join(os.homedir(), PREFERENCES_DIR_NAME);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
    }
    const filePath = getUserPreferencesPath();
    fs.writeFileSync(filePath, `${JSON.stringify(preferences, null, 2)}\n`, 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function clearUserPreferences() {
  try {
    const filePath = getUserPreferencesPath();
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    return true;
  } catch {
    return false;
  }
}
