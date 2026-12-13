/** crossws 升级请求只暴露 url 与 headers，不是完整 Web Request */
export interface RealtimeUpgradeRequest {
  url: string;
  headers: Headers;
}
