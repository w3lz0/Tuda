import {
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
export type PairingRequest = {
  id: string;
  code: string;
  address: string;
  createdAt: number;
};
type Session = PairingRequest & {
  secret: string;
  deviceId?: string;
  remembered?: { id: string; secret: string };
  agent?: string;
  deviceName?: string;
  status: "pending" | "approved" | "rejected";
  expiresAt: number;
};
function equals(a: string, b: string) {
  const left = Buffer.from(a),
    right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export class PairingGate {
  private invitation = randomBytes(32).toString("hex");
  private issued: number;
  private sessions = new Map<string, Session>();
  constructor(private now: () => number = Date.now) {
    this.issued = now();
  }
  get token() {
    if (this.now() - this.issued > 600000) {
      this.invitation = randomBytes(32).toString("hex");
      this.issued = this.now();
    }
    return this.invitation;
  }
  private prune() {
    for (const [id, session] of this.sessions)
      if (session.expiresAt <= this.now()) this.sessions.delete(id);
  }
  request(secret: string, address: string, agent = "", deviceName?: string) {
    this.prune();
    if (!equals(secret, this.token)) return undefined;
    if (this.sessions.size >= 8) throw Error("pairingLimit");
    const session: Session = {
      agent: agent.slice(0, 256),
      deviceName,
      id: randomUUID(),
      code: String(randomInt(100000, 1000000)),
      address,
      createdAt: this.now(),
      secret: randomBytes(32).toString("hex"),
      status: "pending",
      expiresAt: this.now() + 120000,
    };
    this.sessions.set(session.id, session);
    return { session: session.secret, code: session.code, id: session.id };
  }
  authenticate(secret: string, address: string) {
    this.prune();
    return [...this.sessions.values()].find(
      (session) =>
        session.address === address && equals(session.secret, secret),
    );
  }
  approve(id: string, allow: boolean) {
    this.prune();
    const session = this.sessions.get(id);
    if (!session || session.status !== "pending") return false;
    session.status = allow ? "approved" : "rejected";
    session.expiresAt = this.now() + (allow ? 28800000 : 30000);
    return true;
  }
  resume(address: string, deviceId: string) {
    this.prune();
    const existing = [...this.sessions.values()].find(
      (s) =>
        s.deviceId === deviceId &&
        s.address === address &&
        s.status === "approved",
    );
    if (existing) return existing;
    if (this.sessions.size >= 8) throw Error("pairingLimit");
    const session: Session = {
      id: randomUUID(),
      code: "",
      address,
      deviceId,
      createdAt: this.now(),
      secret: randomBytes(32).toString("hex"),
      status: "approved",
      expiresAt: this.now() + 28800000,
    };
    this.sessions.set(session.id, session);
    return session;
  }
  revoke(deviceId: string) {
    for (const [id, s] of this.sessions)
      if (s.deviceId === deviceId) this.sessions.delete(id);
  }
  pending() {
    this.prune();
    return [...this.sessions.values()]
      .filter((session) => session.status === "pending")
      .map(({ id, code, address, createdAt }) => ({
        id,
        code,
        address,
        createdAt,
      }));
  }
  rotate() {
    this.sessions.clear();
    this.invitation = randomBytes(32).toString("hex");
    this.issued = this.now();
  }
}
