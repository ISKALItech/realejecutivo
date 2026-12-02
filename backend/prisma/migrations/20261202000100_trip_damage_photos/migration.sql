CREATE TABLE "TripDamagePhoto" (
  "id" UUID NOT NULL,
  "unitId" TEXT NOT NULL,
  "tripId" TEXT,
  "sourceId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "stage" TEXT,
  "driverId" TEXT,
  "driverName" TEXT,
  "uploadedById" TEXT NOT NULL,
  "uploadedBy" TEXT NOT NULL,
  "uploadedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "content" BYTEA NOT NULL,
  CONSTRAINT "TripDamagePhoto_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "TripDamagePhoto_unitId_uploadedAt_idx" ON "TripDamagePhoto"("unitId", "uploadedAt");
CREATE INDEX "TripDamagePhoto_unitId_sourceId_idx" ON "TripDamagePhoto"("unitId", "sourceId");
