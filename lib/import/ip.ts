/**
 * Is this address one that a server may fetch from?
 *
 * Used by the link import (app/api/import) to refuse everything that is not a
 * public address, on every hop of a download. No imports and no dependency:
 * the module can be unit tested in Node on its own (tests/import.test.mjs).
 *
 * The rule is "refuse what is not global":
 *   - IPv4: private, loopback, link-local (cloud metadata is 169.254.169.254),
 *     carrier-grade NAT, multicast, reserved and documentation ranges;
 *   - IPv6: only global unicast (2000::/3) is allowed, minus special ranges.
 *     An address that carries an IPv4 address inside (IPv4-mapped, NAT64,
 *     6to4) is judged by that IPv4 address.
 * Anything that does not parse is refused.
 */

/** "1.2.3.4" -> [1, 2, 3, 4], or null. */
export function parseIpv4(ip: string): number[] | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  const out: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    out.push(n);
  }
  return out;
}

/**
 * "2001:db8::1" -> 16 bytes, or null. Accepts the embedded IPv4 form of the
 * last two groups ("::ffff:192.0.2.1") and ignores a zone id ("fe80::1%eth0").
 */
export function parseIpv6(ip: string): number[] | null {
  let s = ip;
  const zone = s.indexOf("%");
  if (zone !== -1) s = s.slice(0, zone);

  // An IPv4 tail stands for the last two groups.
  let v4: number[] | null = null;
  const lastColon = s.lastIndexOf(":");
  const tail = lastColon === -1 ? s : s.slice(lastColon + 1);
  if (tail.includes(".")) {
    v4 = parseIpv4(tail);
    if (!v4) return null;
    s = `${s.slice(0, lastColon + 1)}0:0`;
  }

  const halves = s.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  for (const group of [...left, ...right]) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
  }
  const missing = 8 - left.length - right.length;
  // Without "::" all eight groups must be there; with it, the gap cannot be negative.
  if ((halves.length === 1 && missing !== 0) || missing < 0) return null;
  const groups = [...left, ...Array<string>(missing).fill("0"), ...right].map((g) => parseInt(g, 16));

  const bytes: number[] = [];
  for (const g of groups) bytes.push(g >> 8, g & 0xff);
  if (v4) bytes.splice(12, 4, ...v4);
  return bytes;
}

/** A network as "address/prefix". */
type Cidr = { bytes: number[]; bits: number };

function cidr(text: string): Cidr {
  const [address, bits] = text.split("/");
  const bytes = address.includes(":") ? parseIpv6(address) : parseIpv4(address);
  if (!bytes) throw new Error(`bad CIDR: ${text}`);
  return { bytes, bits: Number(bits) };
}

/** Do the first `bits` bits of both addresses agree? */
function inCidr(bytes: number[], range: Cidr): boolean {
  let remaining = range.bits;
  for (let i = 0; i < bytes.length && remaining > 0; i++) {
    const take = Math.min(8, remaining);
    const mask = take === 8 ? 0xff : (0xff << (8 - take)) & 0xff;
    if ((bytes[i] & mask) !== (range.bytes[i] & mask)) return false;
    remaining -= take;
  }
  return true;
}

const V4_REFUSED: Cidr[] = [
  "0.0.0.0/8", // "this network"
  "10.0.0.0/8", // private
  "100.64.0.0/10", // carrier-grade NAT
  "127.0.0.0/8", // loopback
  "169.254.0.0/16", // link-local; 169.254.169.254 is the cloud metadata address
  "172.16.0.0/12", // private
  "192.0.0.0/24", // IETF protocol assignments
  "192.0.2.0/24", // documentation
  "192.168.0.0/16", // private
  "198.18.0.0/15", // benchmarking
  "198.51.100.0/24", // documentation
  "203.0.113.0/24", // documentation
  "224.0.0.0/4", // multicast
  "240.0.0.0/4", // reserved and broadcast
].map(cidr);

const V6_GLOBAL: Cidr = cidr("2000::/3");
const V6_REFUSED: Cidr[] = [
  "2001::/32", // Teredo
  "2001:2::/48", // benchmarking
  "2001:10::/28", // ORCHID
  "2001:20::/28", // ORCHIDv2
  "2001:db8::/32", // documentation
  "3fff::/20", // documentation
].map(cidr);

const is = (bytes: number[], offset: number, prefix: number[]) =>
  prefix.every((value, i) => bytes[offset + i] === value);
const zeros = (bytes: number[], from: number, to: number) => bytes.slice(from, to).every((x) => x === 0);

/** The IPv4 address carried inside an IPv6 address, or null when there is none. */
function embeddedIpv4(b: number[]): number[] | null {
  if (zeros(b, 0, 10) && b[10] === 0xff && b[11] === 0xff) return b.slice(12); // ::ffff:a.b.c.d (IPv4-mapped)
  if (is(b, 0, [0x00, 0x64, 0xff, 0x9b]) && zeros(b, 4, 12)) return b.slice(12); // 64:ff9b::a.b.c.d (NAT64)
  if (is(b, 0, [0x20, 0x02])) return b.slice(2, 6); // 2002:a.b.c.d:: (6to4)
  return null;
}

function refusedV4(b: number[]): boolean {
  return V4_REFUSED.some((range) => inCidr(b, range));
}

/** True only for a public address. Input that does not parse is refused. */
export function isPublicIp(ip: string): boolean {
  const v4 = parseIpv4(ip);
  if (v4) return !refusedV4(v4);
  const v6 = parseIpv6(ip);
  if (!v6) return false;
  const embedded = embeddedIpv4(v6);
  if (embedded) return !refusedV4(embedded);
  if (!inCidr(v6, V6_GLOBAL)) return false;
  return !V6_REFUSED.some((range) => inCidr(v6, range));
}

/**
 * The address when the host of a URL is an IP address written out
 * ("127.0.0.1", "[::1]"), else null: then it is a name that has to be
 * resolved. The URL parser has already turned the short forms of IPv4
 * addresses ("127.1", "0x7f.1", "2130706433") into dotted quads.
 */
export function ipLiteral(hostname: string): string | null {
  const host = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (parseIpv4(host) || parseIpv6(host)) return host;
  return null;
}
