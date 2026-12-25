import path from 'node:path';

export function resolveProjectPaths(manifest) {
  const safeManifest = manifest && typeof manifest === 'object' ? manifest : {};
  const paths = safeManifest.paths && typeof safeManifest.paths === 'object' ? safeManifest.paths : {};
  let backend = paths.backend;
  let frontend = paths.frontend;

  const hasBackend = Boolean(
    safeManifest.backend?.enabled ?? (safeManifest.backend === true || safeManifest.backend === 'aspnet-core'),
  );
  const hasFrontend = Boolean(
    safeManifest.frontend?.enabled ?? (safeManifest.frontend?.library || safeManifest.frontend === true),
  );

  if (backend === undefined) {
    if (hasBackend) {
      backend = hasFrontend ? 'Backend' : '.';
    } else {
      backend = null;
    }
  }

  if (frontend === undefined) {
    if (hasFrontend) {
      frontend = hasBackend ? 'Frontend' : '.';
    } else {
      frontend = null;
    }
  }

  return { backend, frontend };
}

export function getBackendRelativePath(manifest) {
  return resolveProjectPaths(manifest).backend;
}

export function getFrontendRelativePath(manifest) {
  return resolveProjectPaths(manifest).frontend;
}

export function getBackendDirectory(projectRoot, manifest) {
  if (!projectRoot) return null;
  const rel = getBackendRelativePath(manifest);
  if (!rel) return null;
  return rel === '.' ? projectRoot : path.join(projectRoot, rel);
}

export function getFrontendDirectory(projectRoot, manifest) {
  if (!projectRoot) return null;
  const rel = getFrontendRelativePath(manifest);
  if (!rel) return null;
  return rel === '.' ? projectRoot : path.join(projectRoot, rel);
}

export function getBackendFilePath(manifest, projectFolder, ...segments) {
  if (!projectFolder) {
    throw new Error('projectFolder is required to compute backend file path.');
  }
  const rel = getBackendRelativePath(manifest);
  if (!rel || rel === '.') {
    return path.join(projectFolder, ...segments);
  }
  return path.join(rel, projectFolder, ...segments);
}

export function getFrontendFilePath(manifest, ...segments) {
  const rel = getFrontendRelativePath(manifest);
  if (!rel || rel === '.') {
    return path.join(...segments);
  }
  return path.join(rel, ...segments);
}
