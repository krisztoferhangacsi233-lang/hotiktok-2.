export class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

async function request(path, options = {}) {
  const { method = 'GET', body, headers = {} } = options;
  const init = {
    method,
    credentials: 'same-origin',
    headers: { ...headers },
  };
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`/api${path}`, init);
  } catch {
    throw new ApiError('Hálózati hiba. Ellenőrizd az internetkapcsolatod.', 'network', 0);
  }

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    throw new ApiError(
      data?.error || 'A kérés nem sikerült. Próbáld újra.',
      data?.code || 'request_failed',
      response.status
    );
  }
  return data ?? {};
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path, body) => request(path, { method: 'DELETE', body }),
};

export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const form = new FormData();
    form.append('file', file);
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/upload');
    xhr.withCredentials = true;
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100));
      }
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText || '{}');
      } catch {
        data = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data?.url) {
        resolve(data);
      } else {
        reject(new ApiError(data?.error || 'A feltöltés nem sikerült.', data?.code, xhr.status));
      }
    };
    xhr.onerror = () => reject(new ApiError('A feltöltés megszakadt.', 'network', 0));
    xhr.send(form);
  });
}

export function timeAgo(value) {
  if (!value) return '';
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return '';
  const diff = Math.max(0, Date.now() - then);
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return 'most';
  if (minutes < 60) return `${minutes} perccel ezelőtt`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} órával ezelőtt`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days} nappal ezelőtt`;
  return new Date(value).toLocaleDateString('hu-HU', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function compact(value) {
  const number = Number(value || 0);
  if (number < 1000) return String(number);
  if (number < 1000000) return `${(number / 1000).toFixed(number < 10000 ? 1 : 0)} E`;
  return `${(number / 1000000).toFixed(1)} M`;
}
