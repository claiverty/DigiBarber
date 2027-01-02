export function getActiveBarbershopHeaders(): Record<string, string> {
  if (typeof window === "undefined") return {};
  try {
    const slug = window.localStorage.getItem("digibarber:active-shop");
    return slug ? { "X-Barbershop-Slug": slug } : {};
  } catch {
    return {};
  }
}
