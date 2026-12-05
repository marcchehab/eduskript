/*
  Warnings:

  - A unique constraint covering the columns `[class_site_id]` on the table `page_layouts` will be added. If there are existing duplicate values, this will fail.

*/
-- AlterTable
ALTER TABLE "classes" ADD COLUMN     "class_site_id" TEXT;

-- AlterTable
ALTER TABLE "page_layouts" ADD COLUMN     "class_site_id" TEXT,
ALTER COLUMN "site_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "class_sites" (
    "id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_sites_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "class_site_choices" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "site_id" TEXT NOT NULL,
    "class_site_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "class_site_choices_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "class_sites_site_id_idx" ON "class_sites"("site_id");

-- CreateIndex
CREATE INDEX "class_site_choices_class_site_id_idx" ON "class_site_choices"("class_site_id");

-- CreateIndex
CREATE UNIQUE INDEX "class_site_choices_user_id_site_id_key" ON "class_site_choices"("user_id", "site_id");

-- CreateIndex
CREATE INDEX "classes_class_site_id_idx" ON "classes"("class_site_id");

-- CreateIndex
CREATE UNIQUE INDEX "page_layouts_class_site_id_key" ON "page_layouts"("class_site_id");

-- AddForeignKey
ALTER TABLE "class_sites" ADD CONSTRAINT "class_sites_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_site_choices" ADD CONSTRAINT "class_site_choices_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_site_choices" ADD CONSTRAINT "class_site_choices_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "class_site_choices" ADD CONSTRAINT "class_site_choices_class_site_id_fkey" FOREIGN KEY ("class_site_id") REFERENCES "class_sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "page_layouts" ADD CONSTRAINT "page_layouts_class_site_id_fkey" FOREIGN KEY ("class_site_id") REFERENCES "class_sites"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "classes" ADD CONSTRAINT "classes_class_site_id_fkey" FOREIGN KEY ("class_site_id") REFERENCES "class_sites"("id") ON DELETE SET NULL ON UPDATE CASCADE;
