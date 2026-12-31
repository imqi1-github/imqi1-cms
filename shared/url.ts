/** host 是否就是 domain 或其子域；不能用 includes，否则 music.163.com.evil.com 也算命中。 */
export function hostMatches(host: string, domain: string): boolean {
  const h = host.toLowerCase();
  return h === domain || h.endsWith(`.${domain}`);
}
