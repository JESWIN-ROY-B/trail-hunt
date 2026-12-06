import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();
const teams = [
  { teamCode: "TH1011", teamName: "Canopy Trackers", members: ["Aarav Mehta", "Isha Rao", "Kabir Nair"] },
  { teamCode: "TH1012", teamName: "Riverstone Crew", members: ["Ananya Sharma", "Dev Patel", "Mira Joshi"] },
  { teamCode: "TH1013", teamName: "The Greenway", members: ["Rohan Das", "Sana Khan", "Neil Thomas"] },
  { teamCode: "TH1014", teamName: "North Star Walkers", members: ["Priya Menon", "Arjun Sen", "Tara Kapoor"] },
  { teamCode: "TH1015", teamName: "Wildwood Circle", members: ["Aditi Kulkarni", "Vihaan Bose", "Leela Iyer"] },
];
const stages = [
  { stage: 1, locationId: "stage-1-library-banyan", name: "Library Banyan Tree", code: "TH101A", directions: "Go to the Library. Find the Banyan Tree near the Library." , puzzleId: "stage-1-observation", promptText: "Near the library, look for a tree whose branches send roots down to the ground. What kind of tree is it?", acceptedAnswers: ["banyan", "banyan tree"] },
  { stage: 2, locationId: "stage-2-garden-bench", name: "Campus Garden", code: "TH102A", directions: "Follow the main garden path to the wooden bench beside the native planting bed.", puzzleId: "stage-2-observation", promptText: "At the garden, observe the plant bed sign. Which season is named as the best time to plant native wildflowers?", acceptedAnswers: ["monsoon", "rainy season"] },
  { stage: 3, locationId: "stage-3-courtyard-tree", name: "Shaded Courtyard", code: "TH103A", directions: "Walk to the shaded courtyard and look beside the central rainwater channel.", puzzleId: "stage-3-observation", promptText: "At the courtyard channel, follow the water toward the planted area. What natural feature receives it?", acceptedAnswers: ["rain garden", "garden"] },
];

try {
  const adminUsername = (process.env.ADMIN_USERNAME || "admin.trailhunt.in").trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD;
  if (!adminPassword) throw new Error("ADMIN_PASSWORD must be configured to seed the Admin account.");
  await prisma.event.upsert({ where: { id: "default" }, create: { id: "default", name: process.env.EVENT_NAME || "Trail Hunt" }, update: {} });
  await prisma.eventConfig.upsert({ where: { eventId: "default" }, create: { eventId: "default" }, update: {} });
  const passwordHash = await bcrypt.hash(adminPassword, 12);
  await prisma.admin.upsert({ where: { eventId_username: { eventId: "default", username: adminUsername } }, create: { eventId: "default", username: adminUsername, passwordHash, isActive: true }, update: { passwordHash, isActive: true } });
  for (const item of stages) {
    await prisma.location.upsert({ where: { locationId: item.locationId }, create: { locationId: item.locationId, eventId: "default", stage: item.stage, name: item.name, displayCode: item.code, directions: item.directions, sketchUrl: "", minTransitSeconds: 20 }, update: { name: item.name, displayCode: item.code, directions: item.directions, minTransitSeconds: 20, status: "ACTIVE" } });
    await prisma.puzzle.upsert({ where: { puzzleId: item.puzzleId }, create: { puzzleId: item.puzzleId, eventId: "default", stage: item.stage, locationId: item.locationId, promptText: item.promptText, acceptedAnswers: item.acceptedAnswers }, update: { locationId: item.locationId, promptText: item.promptText, acceptedAnswers: item.acceptedAnswers } });
  }
  for (const account of teams) {
    await prisma.team.upsert({ where: { teamCode: account.teamCode }, create: { ...account, eventId: "default", checkedIn: true, totalScore: 0, totalElapsedSec: 0 }, update: { ...account, eventId: "default", checkedIn: true, activeSessionHash: null, totalScore: 0, totalElapsedSec: 0 } });
    for (const stage of [1, 2, 3]) {
      const assignment = stages.find((item) => item.stage === stage);
      await prisma.teamStage.upsert({ where: { teamCode_stage: { teamCode: account.teamCode, stage } }, create: { eventId: "default", teamCode: account.teamCode, stage, puzzleId: assignment.puzzleId, locationId: assignment.locationId }, update: { puzzleId: assignment.puzzleId, locationId: assignment.locationId, startedAt: null, startMode: null, puzzleSolvedAt: null, codeEnteredAt: null, elapsedSec: null, points: 0, fastClaimFlag: false } });
    }
  }
  console.log("Seeded the Trail Hunt administrator and five checked-in team accounts with zero scores and upcoming stages.");
} finally {
  await prisma.$disconnect();
}
