import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { users } from "./schema";

export async function ownerId(databaseUrl: string, subject: string, register: boolean): Promise<string | undefined> {
  const db = drizzle(databaseUrl);
  if (register) {
    // Роли приложения разрешена вставка только этих двух столбцов.
    await db.execute(sql`INSERT INTO public.users (provider, subject) VALUES (${"google"}, ${subject}) ON CONFLICT (provider, subject) DO NOTHING`);
  }
  const [user] = await db.select({ id: users.id }).from(users).where(and(
    eq(users.provider, "google"), eq(users.subject, subject), eq(users.enabled, true),
  )).limit(1);
  return user?.id;
}
