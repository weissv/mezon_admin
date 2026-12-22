-- Свои дела в журнале собеседований (уроки, делегации): занимают время, к соискателям не относятся
CREATE TABLE "ApplicantAgendaNote" (
    "id" SERIAL NOT NULL,
    "title" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "durationMin" INTEGER NOT NULL DEFAULT 40,
    "confirmed" BOOLEAN NOT NULL DEFAULT false,
    "comment" TEXT,
    "authorId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ApplicantAgendaNote_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ApplicantAgendaNote_startsAt_idx" ON "ApplicantAgendaNote"("startsAt");
