export async function api<T = any>(
  path: string,
  data?: unknown,
  method = data === undefined ? 'GET' : 'POST',
): Promise<T> {
  const upload = data instanceof FormData
  const res = await fetch('/api/' + path, {
    method,
    headers: upload ? {} : { 'Content-Type': 'application/json' },
    body: upload ? data : JSON.stringify(data),
  })
  if (!res.ok) throw Error((await res.json().catch(() => ({}))).error || '请求失败')
  return res.json()
}
