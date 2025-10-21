import { UAParser } from "ua-parser-js";

export function parseUserAgent(userAgent: string): {
  deviceType: "desktop" | "mobile";
  deviceName: string;
} {
  const parser = new UAParser(userAgent);
  const browser = parser.getBrowser();
  const os = parser.getOS();
  const device = parser.getDevice();

  const deviceName = `${browser.name ?? "Navegador desconhecido"} on ${os.name ?? "Sistema desconhecido"}`;
  const deviceType = device.type === "mobile" || device.type === "tablet" ? "mobile" : "desktop";

  return { deviceName, deviceType };
}