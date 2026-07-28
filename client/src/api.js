export async function api(path, options = {}) {
  const config = { credentials: 'include', ...options };
  if (config.body && !(config.body instanceof FormData)) {
    config.headers = { 'Content-Type': 'application/json', ...(config.headers || {}) };
    config.body = JSON.stringify(config.body);
  }
  const response = await fetch(`/api${path}`, config);
  const data = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null;
  if (!response.ok) throw new Error(data?.message || 'تعذر تنفيذ الطلب.');
  return data;
}

export function imageUrl(id) {
  return id ? `/api/images/${id}` : '/logo.jpg';
}
