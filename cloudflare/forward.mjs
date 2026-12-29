// The app trusts these headers (attempt limits per visitor, the address in redirects and the origin check of Server
// Actions). On Vercel the platform sets them. Here only this file does, so a visitor's own values never get through.
const TRUSTED = ["x-real-ip", "x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-forwarded-port", "forwarded"];

// One person has a whole /64 of IPv6 and can change the rest at will, so the attempt limit counts the network
function visitorAddress(ip) {
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::").map((part) => part.split(":").filter(Boolean));
  const groups = tail ? [...head, ...Array(8 - head.length - tail.length).fill("0"), ...tail] : head;
  return `${groups.slice(0, 4).join(":")}::`;
}

// Vercel does this by itself
export function redirectToHttps(request) {
  const url = new URL(request.url);
  if (url.protocol === "https:") return null;
  url.protocol = "https:";
  return Response.redirect(url, 308);
}

export function forwardRequest(request) {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  for (const name of TRUSTED) headers.delete(name);
  const ip = request.headers.get("cf-connecting-ip");
  if (ip) {
    headers.set("x-real-ip", visitorAddress(ip));
    headers.set("x-forwarded-for", visitorAddress(ip));
  }
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
  // The container speaks plain HTTP inside Cloudflare
  url.protocol = "http:";
  // Redirects belong to the browser, not to the Worker
  return new Request(url, new Request(request, { headers, redirect: "manual" }));
}
