import type { HeartbeatData, HeartbeatResponse, OwnerState } from "./types";

export class AgentApiError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = "AgentApiError";
  }
}

export interface HeartbeatBody {
  state?: OwnerState;
  activity?: string;
  activitySource?: "auto" | "manual";
  sessionId?: string;
  deviceName?: string;
  claim?: boolean;
}

function errorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object") {
    const record = payload as Record<string, unknown>;
    const message = record.message ?? record.statusMessage;
    if (typeof message === "string" && message) return message;
  }
  return fallback;
}

export class AgentApi {
  constructor(
    private readonly serverUrl: string,
    private readonly token: string,
  ) {}

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.token}`,
      Accept: "application/json",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers as Record<string, string> | undefined),
    };

    let response: Response;
    try {
      response = await fetch(`${this.serverUrl}${path}`, {
        ...init,
        headers,
        signal: AbortSignal.timeout(12_000),
      });
    } catch (error) {
      throw new AgentApiError(error instanceof Error ? error.message : "网络请求失败");
    }

    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (!response.ok) {
      throw new AgentApiError(errorMessage(payload, `请求失败（HTTP ${response.status}）`), response.status);
    }
    return payload as T;
  }

  async heartbeat(body: HeartbeatBody): Promise<HeartbeatData> {
    const res = await this.request<HeartbeatResponse>("/api/agent/heartbeat", {
      method: "POST",
      body: JSON.stringify(body),
    });
    return res.data;
  }
}
