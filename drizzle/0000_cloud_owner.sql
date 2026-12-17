CREATE TABLE "users" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "provider" text NOT NULL,
  "subject" text NOT NULL,
  "enabled" boolean DEFAULT true NOT NULL,
  CONSTRAINT "users_identity" UNIQUE("provider","subject")
);
