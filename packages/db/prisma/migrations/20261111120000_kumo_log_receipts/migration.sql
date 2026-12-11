-- One row per KumoMTA log record we have applied. The id is Kumo's record id.
-- A redelivery hits the primary key and is ignored, so a duplicate Delivery does not
-- fire workflows again. No foreign key to emails: deleting an email must not delete
-- the receipt, or the redelivery would be processed as new.

CREATE TABLE "kumo_log_receipts" (
    "id" TEXT NOT NULL,
    "emailId" TEXT,
    "type" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "kumo_log_receipts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "kumo_log_receipts_emailId_idx" ON "kumo_log_receipts"("emailId");
