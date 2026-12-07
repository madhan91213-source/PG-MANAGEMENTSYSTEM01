const TOKEN_KEY = 'pg_manager_token';

export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || '';
}

export function setToken(token) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

export async function apiRequest(path, options = {}) {
  const token = getToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    cache: 'no-store',
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const isAuthAttempt = path === '/api/auth/login' || path === '/api/auth/register';
    if (!isAuthAttempt && token && (res.status === 401 || data?.revoked)) {
      setToken('');
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('rentmate:session-revoked', {
            detail: { message: data.error || 'Your access was revoked by the Admin.' },
          })
        );
      }
    }
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}
