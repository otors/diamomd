import argon2 from "argon2";

const OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 2,
  parallelism: 1,
} satisfies argon2.HashOptions;

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
}

export const password = {
  async hash(password: string): Promise<string> {
    return await argon2.hash(password, OPTIONS);
  },
  async verify(password: string, hash: string): Promise<boolean> {
    return await argon2.verify(hash, password);
  },
} satisfies PasswordHasher;
