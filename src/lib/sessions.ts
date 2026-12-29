import { getClientIP } from "@/lib/audit";
import { parseUserAgent } from "@/lib/session-utils";

export interface SessionMetadata {
  device: string;
  ip: string;
}

export function getSessionMetadata(request: Request): SessionMetadata {
  return {
    device: parseUserAgent(request.headers.get("user-agent")),
    ip: getClientIP(request),
  };
}
