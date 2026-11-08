/** A short element id. `crypto.randomUUID` is missing outside secure contexts (plain http on a LAN, e.g. an iPad on the classroom Wi-Fi); `getRandomValues` is not. */
export function newId(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `${prefix}-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
