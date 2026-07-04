export function resolveApiBase(rawValue) {
  const defaultBase = 'http://localhost:5000';
  let apiBase = rawValue || defaultBase;

  if (typeof apiBase !== 'string') {
    apiBase = String(apiBase);
  }

  apiBase = apiBase.trim();

  if (!apiBase) {
    if (typeof window !== 'undefined') {
      console.warn('[API_BASE] VITE_API_BASE is empty; falling back to', defaultBase);
    }
    return defaultBase;
  }

  if (apiBase.startsWith(':')) {
    const normalized = typeof window !== 'undefined' && window.location
      ? `${window.location.protocol}//${window.location.hostname}${apiBase}`
      : `http://localhost${apiBase}`;

    if (typeof window !== 'undefined') {
      console.warn('[API_BASE] VITE_API_BASE appears to be a short host value', apiBase, 'using', normalized);
    }
    return normalized;
  }

  if (!apiBase.startsWith('http://') && !apiBase.startsWith('https://')) {
    const normalized = `http://${apiBase}`;
    if (typeof window !== 'undefined') {
      console.warn('[API_BASE] VITE_API_BASE is missing protocol; using', normalized);
    }
    return normalized;
  }

  return apiBase;
}
