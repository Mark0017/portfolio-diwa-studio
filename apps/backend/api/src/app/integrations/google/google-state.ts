import { randomUUID } from 'node:crypto';
import { errors, jwtVerify, SignJWT, type JWTPayload } from 'jose';
import { GOOGLE_ACCESS, type GoogleAccess } from './google-access';

const LIFETIME_MS = 10 * 60_000;
/** Keeps these apart from visitor session tokens, which are signed with the same secret. */
const AUDIENCE = 'google-sign-in';

/** Where a Google sign-in started, and what it asked for. */
export interface SignInStart {
  agentId: string;
  access: GoogleAccess;
  /** The admin app to return to. */
  origin: string;
}

/**
 * The `state` value that travels through Google and back. Google's redirect carries no admin
 * token, so this is what proves that the owner started the sign-in here, a moment ago.
 */
export class GoogleStates {
  private readonly key: Uint8Array;
  /** Sign-ins that were started and have not come back, and when they lapse. */
  private readonly open = new Map<string, number>();

  constructor(secret: string) {
    this.key = new TextEncoder().encode(secret);
  }

  async issue({ agentId, access, origin }: SignInStart): Promise<string> {
    const now = Date.now();
    for (const [id, lapses] of this.open) if (lapses <= now) this.open.delete(id);
    const id = randomUUID();
    this.open.set(id, now + LIFETIME_MS);
    return new SignJWT({ agentId, access, origin })
      .setProtectedHeader({ alg: 'HS256' })
      .setAudience(AUDIENCE)
      .setJti(id)
      .setExpirationTime(new Date(now + LIFETIME_MS))
      .sign(this.key);
  }

  /**
   * Null when this server did not sign the value. `fresh` is false when it did, but the value is
   * too old or was used before: the owner can then be sent back to where they started.
   */
  async redeem(state: unknown): Promise<{ start: SignInStart; fresh: boolean } | null> {
    if (typeof state !== 'string' || !state) return null;
    let claims: JWTPayload;
    let expired = false;
    try {
      ({ payload: claims } = await jwtVerify(state, this.key, { audience: AUDIENCE, algorithms: ['HS256'] }));
    } catch (error) {
      // Thrown only after the signature was found to be right.
      if (!(error instanceof errors.JWTExpired)) return null;
      claims = error.payload;
      expired = true;
    }
    const { agentId, access, origin, jti = '' } = claims as JWTPayload & Partial<SignInStart>;
    if (!agentId || !origin || !access || !GOOGLE_ACCESS.includes(access)) return null;
    const unused = this.open.delete(jti);
    return { start: { agentId, access, origin }, fresh: unused && !expired };
  }
}
