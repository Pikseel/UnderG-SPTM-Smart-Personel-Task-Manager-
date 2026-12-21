import "dotenv/config";
import { PrismaClient } from "@prisma/client";
const db = new PrismaClient();
async function seed() {
  const owner = await db.user.findFirst({ select: { id: true } });
  if (!owner)
    throw new Error(
      "Önce Google ile giriş yapın. Seed, Owner kaydı oluşturmaz.",
    );
  for (const [id, name] of [
    ["c91ab84e-8905-48bc-b949-f637fa616501", "Ev"],
    ["c91ab84e-8905-48bc-b949-f637fa616502", "Okul"],
  ]) {
    await db.context.upsert({
      where: { id, ownerId: owner.id },
      update: {},
      create: { ownerId: owner.id, id, name },
    });
  }
}
seed().finally(() => db.$disconnect());
