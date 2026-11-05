CREATE TABLE "FacebookSettings" (
    "id" TEXT NOT NULL DEFAULT 'default',
    "pageAccessToken" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FacebookSettings_pkey" PRIMARY KEY ("id")
);
