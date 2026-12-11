-- Admin portal: operator flag, manual plan, domain disable, MTA delivery facts and rollups,
-- manual invoices, audit trail and reputation notes. Every new column on an existing
-- table is nullable or defaulted, so this does not rewrite emails, projects or domains.

-- CreateEnum
CREATE TYPE "ProjectPlan" AS ENUM ('FREE', 'PAID');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'SENT', 'PAID', 'VOID');

-- CreateEnum
CREATE TYPE "MtaEventKind" AS ENUM ('DELIVERED', 'HARD', 'SOFT', 'POLICY', 'QUOTA', 'COMPLAINT', 'OTHER');

-- AlterTable
ALTER TABLE "domains" ADD COLUMN     "disabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "disabledAt" TIMESTAMP(3),
ADD COLUMN     "disabledReason" TEXT;

-- AlterTable
ALTER TABLE "emails" ADD COLUMN     "egressPool" TEXT,
ADD COLUMN     "egressSource" TEXT;

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "plan" "ProjectPlan" NOT NULL DEFAULT 'FREE';

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "isAdmin" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totpEnabledAt" TIMESTAMP(3),
ADD COLUMN     "totpSecret" TEXT;

-- CreateTable
CREATE TABLE "mta_events" (
    "id" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "emailId" TEXT,
    "projectId" TEXT,
    "fromDomain" TEXT,
    "recipientDomain" TEXT,
    "type" TEXT NOT NULL,
    "kind" "MtaEventKind" NOT NULL,
    "classification" TEXT,
    "smtpCode" INTEGER,
    "enhancedCode" TEXT,
    "response" TEXT,
    "egressPool" TEXT,
    "egressSource" TEXT,
    "stream" TEXT,
    "sourceType" TEXT,
    "simulated" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "mta_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mta_daily_stats" (
    "id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "dimension" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "recipientDomain" TEXT NOT NULL DEFAULT '',
    "injected" INTEGER NOT NULL DEFAULT 0,
    "delivered" INTEGER NOT NULL DEFAULT 0,
    "hardBounces" INTEGER NOT NULL DEFAULT 0,
    "softBounces" INTEGER NOT NULL DEFAULT 0,
    "policyBlocks" INTEGER NOT NULL DEFAULT 0,
    "complaints" INTEGER NOT NULL DEFAULT 0,
    "unsubscribes" INTEGER NOT NULL DEFAULT 0,
    "opens" INTEGER NOT NULL DEFAULT 0,
    "clicks" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mta_daily_stats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "projectId" TEXT,
    "projectName" TEXT NOT NULL,
    "billTo" JSONB NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "lines" JSONB NOT NULL,
    "subtotalCents" INTEGER NOT NULL,
    "taxCents" INTEGER NOT NULL DEFAULT 0,
    "totalCents" INTEGER NOT NULL,
    "currency" TEXT NOT NULL,
    "issuedAt" TIMESTAMP(3),
    "dueAt" TIMESTAMP(3),
    "sentAt" TIMESTAMP(3),
    "paidAt" TIMESTAMP(3),
    "paymentRef" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_sequences" (
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "invoice_sequences_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "admin_audit_logs" (
    "id" TEXT NOT NULL,
    "actorType" TEXT NOT NULL,
    "actorId" TEXT,
    "actorEmail" TEXT,
    "action" TEXT NOT NULL,
    "targetType" TEXT NOT NULL,
    "targetId" TEXT,
    "projectId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "ip" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reputation_notes" (
    "id" TEXT NOT NULL,
    "subjectType" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "rating" TEXT,
    "spamRate" DOUBLE PRECISION,
    "note" TEXT,
    "observedOn" DATE NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reputation_notes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "mta_events_occurredAt_idx" ON "mta_events"("occurredAt");

-- CreateIndex
CREATE INDEX "mta_events_egressSource_occurredAt_idx" ON "mta_events"("egressSource", "occurredAt");

-- CreateIndex
CREATE INDEX "mta_events_egressPool_occurredAt_idx" ON "mta_events"("egressPool", "occurredAt");

-- CreateIndex
CREATE INDEX "mta_events_projectId_occurredAt_idx" ON "mta_events"("projectId", "occurredAt");

-- CreateIndex
CREATE INDEX "mta_events_fromDomain_occurredAt_idx" ON "mta_events"("fromDomain", "occurredAt");

-- CreateIndex
CREATE INDEX "mta_events_recipientDomain_kind_occurredAt_idx" ON "mta_events"("recipientDomain", "kind", "occurredAt");

-- CreateIndex
CREATE INDEX "mta_daily_stats_dimension_key_day_idx" ON "mta_daily_stats"("dimension", "key", "day");

-- CreateIndex
CREATE INDEX "mta_daily_stats_dimension_day_idx" ON "mta_daily_stats"("dimension", "day");

-- CreateIndex
CREATE UNIQUE INDEX "mta_daily_stats_day_dimension_key_recipientDomain_key" ON "mta_daily_stats"("day", "dimension", "key", "recipientDomain");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_number_key" ON "invoices"("number");

-- CreateIndex
CREATE INDEX "invoices_projectId_periodStart_idx" ON "invoices"("projectId", "periodStart");

-- CreateIndex
CREATE INDEX "invoices_status_dueAt_idx" ON "invoices"("status", "dueAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_createdAt_idx" ON "admin_audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_projectId_createdAt_idx" ON "admin_audit_logs"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_actorId_createdAt_idx" ON "admin_audit_logs"("actorId", "createdAt");

-- CreateIndex
CREATE INDEX "admin_audit_logs_action_createdAt_idx" ON "admin_audit_logs"("action", "createdAt");

-- CreateIndex
CREATE INDEX "reputation_notes_subjectType_subject_observedOn_idx" ON "reputation_notes"("subjectType", "subject", "observedOn");

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

