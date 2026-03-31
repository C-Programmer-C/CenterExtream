import { getAccessToken } from "../../../auth.js";

export async function pyrusFetch(endpoint, options = {}) {
  const token = await getAccessToken();
  const url = `https://api.pyrus.com/v4${endpoint}`;

  let res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });

  if (res.status === 401) {
    const fresh = await getAccessToken(true);
    res = await fetch(url, {
      ...options,
      headers: {
        Authorization: `Bearer ${fresh}`,
        "Content-Type": "application/json",
        ...(options.headers || {}),
      },
    });
  }

  return res;
}