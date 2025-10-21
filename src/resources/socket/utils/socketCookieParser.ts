export const socketCookieParser = (cookieHeader: string): Record<string, string> => {
  const cookies: Record<string, string> = {};
  cookieHeader.split(";").forEach((cookie) => {
    const [name, ...rest] = cookie.split("=");
    if (!name || !rest) return;
    cookies[name.trim()] = decodeURIComponent(rest.join("="));
  });
  return cookies;
};