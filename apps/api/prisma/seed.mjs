import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { readFile } from "node:fs/promises";
const rawUrl = process.env.DATABASE_URL;
const datasourceUrl = rawUrl ? (() => { const url = new URL(rawUrl); if (url.port === "6543" && url.hostname.endsWith(".pooler.supabase.com")) url.searchParams.set("pgbouncer", "true"); return url.toString(); })() : undefined;
const prisma = new PrismaClient({ datasourceUrl });
const teams = [
  { teamCode: "TH1011", teamName: "Canopy Trackers", members: ["Aarav Mehta", "Isha Rao", "Kabir Nair"] },
  { teamCode: "TH1012", teamName: "Riverstone Crew", members: ["Ananya Sharma", "Dev Patel", "Mira Joshi"] },
  { teamCode: "TH1013", teamName: "The Greenway", members: ["Rohan Das", "Sana Khan", "Neil Thomas"] },
  { teamCode: "TH1014", teamName: "North Star Walkers", members: ["Priya Menon", "Arjun Sen", "Tara Kapoor"] },
  { teamCode: "TH1015", teamName: "Wildwood Circle", members: ["Aditi Kulkarni", "Vihaan Bose", "Leela Iyer"] },
];
const locations = [
 {stage:1,locationId:"stage-1-library-banyan",name:"Library Banyan Tree",code:"TH101A",directions:"Go to the Library. Find the Banyan Tree near the Library."},
 {stage:2,locationId:"stage-2-garden-bench",name:"Campus Garden",code:"TH102A",directions:"Follow the main garden path to the wooden bench beside the native planting bed."},
 {stage:3,locationId:"stage-3-courtyard-tree",name:"Shaded Courtyard",code:"TH103A",directions:"Walk to the shaded courtyard and look beside the central rainwater channel."}
];
const bank = JSON.parse(await readFile(new URL("./riddle-bank.json", import.meta.url), "utf8"));
const allot = {"TH1011":[[1,"A"],[2,"B"],[3,"C"]],"TH1012":[[2,"A"],[3,"B"],[4,"C"]],"TH1013":[[3,"A"],[4,"B"],[5,"C"]],"TH1014":[[4,"A"],[5,"B"],[1,"C"]],"TH1015":[[5,"A"],[1,"B"],[2,"C"]]};
try {
 const username=(process.env.ADMIN_USERNAME||"admin.trailhunt.in").trim().toLowerCase(); const password=process.env.ADMIN_PASSWORD;
 if(!password) throw new Error("ADMIN_PASSWORD must be configured to seed the Admin account.");
 await prisma.event.upsert({where:{id:"default"},create:{id:"default",name:process.env.EVENT_NAME||"Trail Hunt"},update:{}});
 await prisma.eventConfig.upsert({where:{eventId:"default"},create:{eventId:"default"},update:{}});
 const passwordHash=await bcrypt.hash(password,12);
 await prisma.admin.upsert({where:{eventId_username:{eventId:"default",username}},create:{eventId:"default",username,passwordHash,isActive:true},update:{passwordHash,isActive:true}});
 for(const l of locations) await prisma.location.upsert({where:{locationId:l.locationId},create:{locationId:l.locationId,eventId:"default",stage:l.stage,name:l.name,displayCode:l.code,directions:l.directions,sketchUrl:"",minTransitSeconds:20},update:{name:l.name,displayCode:l.code,directions:l.directions,minTransitSeconds:20,status:"ACTIVE"}});
 for(const r of bank) {const loc=locations.find(x=>x.stage===r.stage); await prisma.puzzle.upsert({where:{puzzleId:r.puzzleId},create:{puzzleId:r.puzzleId,eventId:"default",stage:r.stage,locationId:loc.locationId,promptText:r.prompt,acceptedAnswers:[r.answer]},update:{stage:r.stage,locationId:loc.locationId,promptText:r.prompt,acceptedAnswers:[r.answer]}});}
 for(const t of teams) {await prisma.team.upsert({where:{teamCode:t.teamCode},create:{...t,eventId:"default",checkedIn:true},update:{...t,eventId:"default",checkedIn:true}}); for(let stage=1;stage<=3;stage++){const [group,version]=allot[t.teamCode][stage-1];const puzzleId=`riddle-g${group}-${version.toLowerCase()}`;const location=locations.find(x=>x.stage===stage);await prisma.teamStage.upsert({where:{teamCode_stage:{teamCode:t.teamCode,stage}},create:{eventId:"default",teamCode:t.teamCode,stage,puzzleId,locationId:location.locationId},update:{puzzleId,locationId:location.locationId}});}}
 const ids=bank.map(r=>r.puzzleId); await prisma.puzzle.deleteMany({where:{eventId:"default",puzzleId:{notIn:ids},teamStages:{none:{}}}});
 console.log(`Seeded ${bank.length} distinct riddles and ${teams.length*3} team-stage assignments.`);
} finally {await prisma.$disconnect();}
