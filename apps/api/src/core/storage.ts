import type { Prisma, PrismaClient } from "@prisma/client";
export class Failure extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export function missing(): never {
  throw new Failure(404, "NOT_FOUND", "Kayıt bulunamadı.");
}
export function conflict(): never {
  throw new Failure(
    409,
    "CONFLICT",
    "Kayıt değişti veya bu kimlik zaten kullanılıyor. Yenileyin.",
  );
}
export type Scope = { tx: Prisma.TransactionClient; ownerId: string };
export interface Repository<T, Query> {
  find(scope: Scope, query: Query): Promise<T[]>;
  get(scope: Scope, id: string): Promise<T | null>;
}
export function transaction<T>(
  db: PrismaClient,
  ownerId: string,
  work: (scope: Scope) => Promise<T>,
) {
  return db.$transaction((tx) => work({ tx, ownerId }));
}
export function owned(ownerId: string, id: string) {
  return { id, ownerId };
}
export function nextVersion(previous: Date, now: Date) {
  return new Date(Math.max(previous.getTime() + 1, now.getTime()));
}
// The caller supplies a conditional UPDATE with owner, key and the previous timestamp.
// Check existence in the same transaction without exposing another owner's objects.
export async function checkWrite(
  result: { count: number },
  exists: () => Promise<unknown>,
) {
  if (result.count === 1) return;
  if (await exists()) conflict();
  missing();
}
