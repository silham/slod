-- CreateEnum
CREATE TYPE "InspectionStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

-- AlterTable
ALTER TABLE "submission_files" ADD COLUMN     "report" JSONB;

-- AlterTable
ALTER TABLE "submissions" ADD COLUMN     "inspected_at" TIMESTAMP(3),
ADD COLUMN     "inspected_url" TEXT,
ADD COLUMN     "inspection_error" TEXT,
ADD COLUMN     "inspection_status" "InspectionStatus",
ADD COLUMN     "suggested_publication_id" UUID,
ADD COLUMN     "suggested_source_id" UUID;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_suggested_source_id_fkey" FOREIGN KEY ("suggested_source_id") REFERENCES "sources"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "submissions" ADD CONSTRAINT "submissions_suggested_publication_id_fkey" FOREIGN KEY ("suggested_publication_id") REFERENCES "publications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

