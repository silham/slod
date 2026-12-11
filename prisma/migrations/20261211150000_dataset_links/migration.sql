-- CreateTable
CREATE TABLE "dataset_links" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "dataset_id" UUID NOT NULL,
    "url" TEXT NOT NULL,
    "hosting_provider" "HostingProvider" NOT NULL,
    "label" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dataset_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "dataset_links_dataset_id_idx" ON "dataset_links"("dataset_id");

-- AddForeignKey
ALTER TABLE "dataset_links" ADD CONSTRAINT "dataset_links_dataset_id_fkey" FOREIGN KEY ("dataset_id") REFERENCES "datasets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

