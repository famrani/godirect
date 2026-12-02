export function storageNamespace(): 'live' | 'test' | '' {
  const mode = process.env.GCS_STORAGE_NAMESPACE;
  if (!mode) return '';
  if ((mode !== 'live' && mode !== 'test') || mode !== process.env.STRIPE_OWNER_MODE) {
    throw new Error('GCS_STORAGE_NAMESPACE must match STRIPE_OWNER_MODE');
  }
  return mode;
}

export function storageObjectPath(logicalPath: string): string {
  if (!/^(assets|users|reservations)\/[A-Za-z0-9._/-]+$/.test(logicalPath)
      || logicalPath.split('/').some(s => !s || s === '.' || s === '..')) {
    throw new Error('invalid_storage_object_path');
  }
  const mode = storageNamespace();
  return mode ? mode + '/' + logicalPath : logicalPath;
}
