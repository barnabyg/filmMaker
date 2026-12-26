import { scoreLongFilm } from "./long-films.ts";

const dir = process.argv[2];
if (!dir) throw Error("Provide a study directory with completed review.json.");
const report = await scoreLongFilm(dir);
console.log("Human comparison", report.outcome, "See report.json in", dir);
