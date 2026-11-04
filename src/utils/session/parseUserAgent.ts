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

export interface SessionDevice {
  browser?: string;
  browserVersion?: string;
  os?: string;
  osVersion?: string;
  deviceType: "desktop" | "mobile" | "tablet" | "unknown";
}

// Versão estruturada para a tela de sessões: o front só monta o texto, nunca parseia UA.
export function parseSessionDevice(userAgent: string): SessionDevice {
  const parser = new UAParser(userAgent);
  const browser = parser.getBrowser();
  const os = parser.getOS();
  const type = parser.getDevice().type;

  let deviceType: SessionDevice["deviceType"] = "unknown";
  if (type === "mobile" || type === "tablet") deviceType = type;
  else if (!type && (browser.name || os.name)) deviceType = "desktop";

  return {
    browser: browser.name,
    browserVersion: browser.version,
    os: os.name,
    osVersion: os.version,
    deviceType,
  };
}