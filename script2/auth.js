let cachedToken = null;
let tokenExpiresAt = 0;

export async function getAccessToken(force = false) {
  const now = Date.now();

  if (!force && cachedToken && now < tokenExpiresAt) {
    return cachedToken;
  }

  const response = await fetch("https://accounts.pyrus.com/api/v4/auth", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      login: process.env.LOGIN,
      security_key: process.env.SECURITY_KEY,
    }),
  });

  if (!response.ok) {
    let errorDetails;
    try {
      errorDetails = await response.json();
    } catch {
      errorDetails = await response.text();
    }
    throw new Error(
      `Ошибка получения токена: ${response.status} ${response.statusText} — ${JSON.stringify(errorDetails)}`
    );
  }

  const data = await response.json();
  cachedToken = data.access_token;
  tokenExpiresAt = now + 5 * 60 * 1000; // TTL = 5 минут
  return cachedToken;
}

export function invalidateAccessToken() {
  cachedToken = null;
  tokenExpiresAt = 0;
}