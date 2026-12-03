import jwt, { type JwtPayload } from "jsonwebtoken";

export interface SessionPayload extends JwtPayload {
  sub: string;
}

function secret(): string {
  const value = process.env.JWT_SECRET;
  if (!value || value.length < 32) {
    throw new Error("JWT_SECRET deve possuir ao menos 32 caracteres.");
  }
  return value;
}

export function signJwt(userId: string): string {
  return jwt.sign({}, secret(), {
    subject: userId,
    expiresIn: Number(process.env.JWT_EXPIRES_IN ?? 3600),
    algorithm: "HS256",
  });
}

export function verifyJwt(token: string): SessionPayload {
  const payload = jwt.verify(token, secret(), { algorithms: ["HS256"] });
  if (typeof payload === "string" || typeof payload.sub !== "string") {
    throw new Error("Token inválido.");
  }
  return payload as SessionPayload;
}