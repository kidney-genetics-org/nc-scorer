export const UNSUPPORTED_ASSEMBLY_MESSAGE =
  'Unsupported genome assembly. Choose GRCh37 or GRCh38.';

/**
 * Return the Ensembl REST root for a canonical assembly. Local pages go
 * through the Vite proxies to avoid CORS failures.
 */
export function getEnsemblBaseUrl(assembly) {
  const isLocalOrDev =
    import.meta.env.DEV ||
    (typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' ||
        window.location.hostname === '127.0.0.1'));
  if (isLocalOrDev) {
    return assembly === 'GRCh37' ? '/ensembl_grch37' : '/ensembl';
  }
  return assembly === 'GRCh37'
    ? 'https://grch37.rest.ensembl.org'
    : 'https://rest.ensembl.org';
}

/** Return the canonical supported assembly, or null for unsupported input. */
export function normalizeAssembly(assembly) {
  if (typeof assembly !== 'string') return null;
  switch (assembly.trim().toUpperCase()) {
    case 'GRCH37':
      return 'GRCh37';
    case 'GRCH38':
      return 'GRCh38';
    default:
      return null;
  }
}
