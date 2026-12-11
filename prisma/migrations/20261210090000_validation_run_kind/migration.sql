-- CreateEnum
CREATE TYPE "ValidationRunKind" AS ENUM ('AUTOMATED', 'MANUAL');

-- AlterTable
ALTER TABLE "validation_runs" ADD COLUMN     "kind" "ValidationRunKind" NOT NULL DEFAULT 'AUTOMATED';

-- CreateIndex
CREATE INDEX "validation_runs_dataset_id_kind_status_idx" ON "validation_runs"("dataset_id", "kind", "status");

