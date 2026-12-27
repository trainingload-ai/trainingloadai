import en from "@trainingloadai/messages/docs/en.json" with { type: "json" };
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const currentDir = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(currentDir, "../public/og");
const brandIconSource = await readFile(resolve(currentDir, "../public/LOGO.png"));
const brandIconCardDataUri = `data:image/png;base64,${(
  await sharp(brandIconSource)
    .resize(96, 96)
    .png({ compressionLevel: 9, palette: true })
    .toBuffer()
).toString("base64")}`;
const brandIconSquareDataUri = `data:image/png;base64,${brandIconSource.toString("base64")}`;

const enMessages = JSON.parse(
  await readFile(resolve(currentDir, "../../../packages/messages/docs/en.json"), "utf8"),
);

const assets = {
  "lactate-curve-calculator": {
    kicker: "MEASURED TEST DATA",
    title: ["Lactate Curve", "Calculator"],
    description: "Analyze blood lactate step tests in your browser",
    screenTitle: "Lactate curve · illustrative example",
    metric: "LT1 / LT2",
    unit: "METHODS",
    detail: "OBLA · Baseline · Log-log · Dmax",
    preview: "power",
    tabs: ["CURVE", "METHODS", "ZONES"],
  },
  converter: {
    kicker: "FILE TOOL",
    title: ["GPX / FIT / TCX", "Converter"],
    description: "Convert workout files for training platforms",
    screenTitle: "File converter",
    metric: "FIT",
    unit: "READY",
    detail: "Route and activity data preserved",
    preview: "file",
    tabs: ["GPX", "FIT", "TCX"],
  },
  "critical-power-calculator": {
    kicker: "POWER TOOL",
    title: ["Critical Power", "Calculator"],
    description: "Estimate CP and W' from test efforts",
    screenTitle: "Critical power model",
    metric: "312",
    unit: "W CP",
    detail: "Model fitted from your best efforts",
    preview: "power",
    tabs: ["CP", "W'", "CURVE"],
  },
  "estimate-cp": {
    kicker: "FREE TOOL",
    title: ["CP / FTP", "Estimator"],
    description: "Estimate CP, FTP, and W' from activity files",
    screenTitle: "Power model",
    metric: "294",
    unit: "W CP",
    detail: "Calculated from uploaded activities",
    preview: "power",
    tabs: ["CP", "FTP", "W'"],
  },
  "fit-course-converter": {
    kicker: "ROUTE TOOL",
    title: ["FIT Course", "Converter"],
    description: "Turn routes into device-ready course files",
    screenTitle: "Course preview",
    metric: "42.6",
    unit: "KM",
    detail: "Elevation and course points preserved",
    preview: "route",
    tabs: ["GPX", "TCX", "FIT"],
  },
  "fit-file-viewer": {
    kicker: "LOCAL TOOL",
    title: ["FIT File Viewer", "Online"],
    description: "Open Garmin FIT files locally in your browser",
    screenTitle: "Activity.fit",
    metric: "25",
    unit: "MB MAX",
    detail: "Parsed locally · No upload",
    preview: "viewer",
    tabs: ["HEADER", "CRC", "MESSAGES"],
  },
  "fit-file-viewer-zh": {
    kicker: "本地工具",
    title: ["FIT 文件", "在线查看"],
    description: "在浏览器本地打开 Garmin FIT 文件",
    screenTitle: "活动文件.fit",
    metric: "25",
    unit: "MB 上限",
    detail: "本地解析 · 无需上传",
    preview: "viewer",
    tabs: ["文件头", "CRC", "消息"],
  },
  "fit-file-viewer-zh-hant": {
    kicker: "本機工具",
    title: ["FIT 檔案", "線上查看"],
    description: "在裝置內解析 FIT 檔案，無需上傳",
    screenTitle: "活動檔案.fit",
    metric: "25",
    unit: "MB 上限",
    detail: "本機解析 · 無需上傳",
    preview: "viewer",
    tabs: ["檔頭", "CRC", "訊息"],
  },
  "fit-file-viewer-ja": {
    kicker: "ローカルツール",
    title: ["FITファイルを", "オンラインで表示"],
    description: "端末内で解析。アップロード不要。",
    screenTitle: "アクティビティ.fit",
    metric: "25",
    unit: "MB 上限",
    detail: "端末内で解析 · 通信なし",
    preview: "viewer",
    tabs: ["ヘッダー", "CRC", "メッセージ"],
  },
  "ftp-calculator": {
    kicker: "FREE TOOL",
    title: ["FTP Calculator"],
    description: "Estimate FTP, CP, and W' from activity files",
    screenTitle: "Power model",
    metric: "294",
    unit: "W FTP",
    detail: "Calculated from your power curve",
    preview: "power",
    tabs: ["FTP", "CP", "W'"],
  },
  "heart-rate-zones-calculator": {
    kicker: "FREE TOOL",
    title: ["Heart Rate Zones", "Calculator"],
    description: "Karvonen / LTHR / Max HR zone models",
    screenTitle: "Heart rate zones",
    metric: "168",
    unit: "BPM LTHR",
    detail: "Five personalized training zones",
    preview: "zones",
    tabs: ["HRR", "LTHR", "MAX HR"],
  },
  "lactate-threshold-calculator": {
    kicker: "THRESHOLD TOOL",
    title: ["Lactate Threshold", "Calculator"],
    description: "Estimate threshold pace, power, and heart rate",
    screenTitle: "Threshold profile",
    metric: "4:08",
    unit: "/KM",
    detail: "Steady-hard intensity anchor",
    preview: "threshold",
    tabs: ["PACE", "POWER", "HR"],
  },
  "max-heart-rate-calculator": {
    kicker: "HEART RATE TOOL",
    title: ["Max Heart Rate", "Calculator"],
    description: "Estimate HRmax and training zones",
    screenTitle: "Heart rate estimate",
    metric: "188",
    unit: "BPM HRMAX",
    detail: "Compare proven estimation formulas",
    preview: "zones",
    tabs: ["FORMULA", "ZONES", "BPM"],
  },
  "power-zones-calculator": {
    kicker: "FREE TOOL",
    title: ["Power Zones", "Calculator"],
    description: "FTP / CP zones for running and cycling",
    screenTitle: "Power zones",
    metric: "286",
    unit: "W FTP",
    detail: "Six actionable intensity ranges",
    preview: "zones",
    tabs: ["FTP", "CP", "WATTS"],
  },
  "vdot-calculator": {
    kicker: "RUNNING TOOL",
    title: ["VDOT Calculator"],
    description: "Race result, training paces, and predictions",
    screenTitle: "Race predictions",
    metric: "52",
    unit: "VDOT",
    detail: "Training paces matched to fitness",
    preview: "pace",
    tabs: ["EASY", "TEMPO", "INTERVAL"],
  },
  "running-pace-calculator": {
    kicker: "RUNNING TOOL",
    title: ["Running Pace", "Calculator"],
    description: "Pace, time, distance, and even-split charts",
    screenTitle: "Pace conversion",
    metric: "5:00",
    unit: "/KM",
    detail: "Even-split marathon chart included",
    preview: "pace",
    tabs: ["PACE", "TIME", "DISTANCE"],
  },
  "race-pace-conversion-chart": {
    kicker: "RUNNING REFERENCE",
    title: ["Race Pace", "Conversion Chart"],
    description: "Kilometers, miles, speed & printable chart",
    screenTitle: "Pace and speed equivalents",
    metric: "5:00",
    unit: "MIN/KM",
    detail: "8:03 /mile · 12.00 km/h · 7.46 mph",
    preview: "conversion",
    tabs: ["KM", "MILES", "PNG / PDF"],
  },
  "running-times-1k": {
    ...en.runningStandards.distances["1k"].assets.og,
    preview: "pace",
  },
  "running-times-1-mile": {
    kicker: "RUNNING STANDARDS",
    title: ["Average Mile Time", "By Age & Gender"],
    description: "Good 1-mile standards, age-graded % & VDOT",
    screenTitle: "1-mile standards · Beginner to Elite",
    metric: "6:38",
    unit: "AVG MILE",
    detail: "Men 6:38 · Women 7:44 · Ages 15–70+",
    preview: "pace",
    tabs: ["STANDARDS", "VDOT", "5K PRED"],
  },
  "running-times-1-5-mile": {
    ...en.runningStandards.distances["1-5-mile"].assets.og,
    preview: "pace",
  },
  "running-times-2-mile": {
    ...en.runningStandards.distances["2-mile"].assets.og,
    preview: "pace",
  },
  "running-times-3k": {
    ...en.runningStandards.distances["3k"].assets.og,
    preview: "pace",
  },
  "running-times-3-mile": {
    ...en.runningStandards.distances["3-mile"].assets.og,
    preview: "pace",
  },
  "running-times-5k": {
    kicker: "RUNNING STANDARDS",
    title: ["Average 5K Time", "By Age & Gender"],
    description: "Good & fast 5K standards, pace & VDOT",
    screenTitle: "5K standards · Beginner to Elite",
    metric: "22:41",
    unit: "AVG 5K",
    detail: "Men 22:41 · Women 27:19 · Ages 15–70+",
    preview: "pace",
    tabs: ["STANDARDS", "PACE", "VDOT"],
  },
  "running-times-5-mile": {
    ...en.runningStandards.distances["5-mile"].assets.og,
    preview: "pace",
  },
  "running-times-10k": {
    kicker: "RUNNING STANDARDS",
    title: ["Average 10K Time", "By Age & Gender"],
    description: "6.21 miles · Good 10K times, pace & VDOT",
    screenTitle: "10K standards · Beginner to Elite",
    metric: "48:28",
    unit: "AVG 10K",
    detail: "Men 48:28 · Women 56:14 · Ages 15–70+",
    preview: "pace",
    tabs: ["STANDARDS", "SUB-50", "VDOT"],
  },
  "running-times-10-mile": {
    ...en.runningStandards.distances["10-mile"].assets.og,
    preview: "pace",
  },
  "age-grading-calculator": {
    kicker: "WMA RUNNING TOOL",
    title: ["Age Grading", "Calculator"],
    description: "WMA age-graded %, open time & runner comparison",
    screenTitle: "Male · Age 45 · 5K in 22:00",
    metric: "63.6%",
    unit: "LOCAL CLASS",
    detail: "Open eq 20:08 · Factor 0.9154 · 1 Mi to Marathon",
    preview: "pace",
    tabs: ["WMA %", "OPEN TIME", "COMPARE"],
  },
  "cooper-test-calculator": {
    kicker: "COOPER 12-MINUTE RUN",
    title: ["Cooper Test", "Calculator"],
    description: "12-minute & 1.5-mile VO2 max, MAS & age norms",
    screenTitle: "Male · Age 30 · 2,400 m (6.0 laps)",
    metric: "42.4",
    unit: "VO2 MAX · GOOD",
    detail: "5:00/km · MAS 12.0 km/h · 2:00 / 400m lap",
    preview: "pace",
    tabs: ["12-MIN RUN", "TARGET VO2", "1.5-MILE"],
  },
  "running-times-half-marathon": {
    kicker: "RUNNING STANDARDS",
    title: ["Average Half Marathon", "Time by Age & Gender"],
    description: "13.1 miles (21.1 km) · Good times, VDOT & splits",
    screenTitle: "Half marathon standards · Beginner to Elite",
    metric: "1:45",
    unit: "AVG HALF",
    detail: "Men 1:45:48 · Women 2:02:58 · Ages 18–70+",
    preview: "pace",
    tabs: ["STANDARDS", "SUB-2:00", "VDOT"],
  },
  "running-times-marathon": {
    kicker: "RUNNING STANDARDS",
    title: ["Average Marathon", "Time by Age"],
    description: "26.2 miles · Good times, BQ 2026 gaps & VDOT",
    screenTitle: "Marathon standards · Beginner to Elite",
    metric: "3:42",
    unit: "TRAINED AVG",
    detail: "Men 3:42 · Women 4:19 · BQ 2026 · Ages 18–75+",
    preview: "pace",
    tabs: ["STANDARDS", "BQ 2026", "VDOT"],
  },
  "15k-pace-chart": {
    kicker: "RUNNING REFERENCE",
    title: ["15K Pace Chart", "9.32 Miles"],
    description: "Goal paces, splits & a printable pace band",
    screenTitle: "1:15:00 goal · 15 kilometers",
    metric: "5:00",
    unit: "MIN/KM",
    detail: "8:03 /mile · 5K 25:00 · 10K 50:00",
    preview: "conversion",
    tabs: ["15 KM", "9.32 MILES", "PNG / PDF"],
  },
  "how-many-miles-is-10000-steps": {
    kicker: "WALKING GUIDE",
    title: ["10,000 Steps", "In Miles & KM"],
    description: "Estimate distance, walking time & calories",
    screenTitle: "Distance depends on step length",
    metric: "4–5",
    unit: "MILES WALKING",
    detail: "6.4–8.0 km · Personalize by height & pace",
    preview: "steps",
    tabs: ["DISTANCE", "TIME", "CALORIES"],
  },
  "walking-calorie-calculator": {
    kicker: "WALKING TOOL",
    title: ["Walking Calorie", "Calculator"],
    description: "Burn by time, distance, steps, incline & rucking",
    screenTitle: "ACSM gross & net calorie burn",
    metric: "239",
    unit: "KCAL · 3 MI",
    detail: "170 net kcal · 3.2 mph · Incline & pack load",
    preview: "walking-calories",
    tabs: ["DISTANCE", "TIME", "STEPS"],
  },
  "running-calorie-calculator": {
    kicker: "RUNNING TOOL",
    title: ["Running Calorie", "Calculator"],
    description: "5K, 10K, half & marathon burn by pace, weight & grade",
    screenTitle: "ACSM gross, net & carb fueling",
    metric: "384",
    unit: "KCAL · 5K",
    detail: "350 net kcal · 70 kg · 5:30/km · 67g carbs",
    preview: "running-calories",
    tabs: ["5K / 10K", "HALF", "MARATHON"],
  },
  "race-time-predictor": {
    kicker: "RUNNING TOOL",
    title: ["Race Time", "Predictor"],
    description: "5K, 10K, half, and marathon finish times",
    screenTitle: "Finish times",
    metric: "3:49",
    unit: "MARATHON",
    detail: "Daniels VDOT from a recent race",
    preview: "pace",
    tabs: ["5K", "HALF", "MARATHON"],
  },
  "tss-calculator": {
    kicker: "LOAD TOOL",
    title: ["TSS Calculator"],
    description: "Training Stress Score from NP, FTP, and duration",
    screenTitle: "Session load",
    metric: "100",
    unit: "TSS",
    detail: "One hour at FTP = 100 TSS",
    preview: "power",
    tabs: ["NP", "IF", "TSS"],
  },
  "css-calculator": {
    kicker: "SWIM TOOL",
    title: ["CSS Calculator"],
    description: "Critical swim speed from two timed distances",
    screenTitle: "CSS pace",
    metric: "1:45",
    unit: "/100M",
    detail: "400 / 200 timed swims",
    preview: "pace",
    tabs: ["400", "200", "CSS"],
  },
  "training-load-calculator": {
    kicker: "PMC TOOL",
    title: ["Training Load", "Calculator"],
    description: "CTL, ATL, and TSB from a week of TSS",
    screenTitle: "Load projection",
    metric: "−7.6",
    unit: "TSB",
    detail: "42-day CTL · 7-day ATL",
    preview: "dashboard",
    tabs: ["CTL", "ATL", "TSB"],
  },
  "workout-editor": {
    kicker: "WORKOUT TOOL",
    title: ["Workout Editor", "& Builder"],
    description: "Structured endurance sessions in the browser",
    screenTitle: "Session preview",
    metric: "5x3",
    unit: "MIN",
    detail: "Warm-up, intervals, cooldown",
    preview: "zones",
    tabs: ["SPORT", "STEPS", "DSL"],
  },
  "vo2max-calculator": {
    kicker: "AEROBIC TOOL",
    title: ["VO₂ Max", "Calculator"],
    description: "Cooper, Rockport, and Beep test estimates",
    screenTitle: "Aerobic fitness",
    metric: "54.2",
    unit: "ML/KG/MIN",
    detail: "High aerobic fitness",
    preview: "oxygen",
    tabs: ["COOPER", "ROCKPORT", "BEEP"],
  },
  "10-mile-pace-chart": {
    kicker: "PACE CHART",
    title: ["10 Mile", "Pace Chart"],
    description: "10 miles = 16.09 km · Splits from 50:00 to 2:30:00",
    screenTitle: "10-mile race splits",
    metric: "8:00",
    unit: "/MILE",
    detail: "1:20:00 finish · 4:58 /km · 5-mi 40:00",
    preview: "pace",
    tabs: ["MILES", "KM", "BAND"],
  },
  "2-55-marathon-pace-chart": {
    kicker: "MARATHON GOAL · BQ",
    title: ["2:55 Marathon", "Pace Chart"],
    description: "2:55:00 exact mile & km splits, BQ & wristband",
    screenTitle: "2:55 marathon splits",
    metric: "6:40.5",
    unit: "/MILE",
    detail: "4:08.8 /km · Half 1:27:30 · VDOT ~55.4",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "sub-3-marathon-pace-chart": {
    kicker: "MARATHON GOAL",
    title: ["Sub-3 Hour", "Marathon Pace"],
    description: "2:59:59 exact mile & km splits, VDOT & wristband",
    screenTitle: "Sub-3 marathon splits",
    metric: "6:51.9",
    unit: "/MILE",
    detail: "4:15.9 /km · Half 1:30:00 · VDOT ~53.5",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "3-15-marathon-pace-chart": {
    kicker: "MARATHON GOAL",
    title: ["3:15 Marathon", "Pace Chart"],
    description: "3:15:00 exact km & mile splits, 1:37:30 half & pace band",
    screenTitle: "3:15 marathon splits",
    metric: "4:37",
    unit: "/KM",
    detail: "7:26 /mi · Half 1:37:30 · 30K 2:18:39",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "3-25-marathon-pace-chart": {
    kicker: "MARATHON GOAL",
    title: ["3:25 Marathon", "Pace Chart"],
    description: "3:25:00 exact mile & km splits, 1:42:30 half & pace band",
    screenTitle: "3:25 marathon splits",
    metric: "7:49.1",
    unit: "/MILE",
    detail: "4:51.5 /km · Half 1:42:30 · 30s buffer 3:24:30",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "30S BUFFER"],
  },
  "3-30-marathon-pace-chart": {
    kicker: "MARATHON GOAL",
    title: ["3:30 Marathon", "Pace Chart"],
    description: "3:30:00 exact mile & km splits, VDOT & wristband",
    screenTitle: "3:30 marathon splits",
    metric: "8:00.6",
    unit: "/MILE",
    detail: "4:58.6 /km · Half 1:45:00 · VDOT ~44.7",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "3-45-marathon-pace-chart": {
    kicker: "MARATHON GOAL",
    title: ["3:45 Marathon", "Pace Chart"],
    description: "3:45:00 exact mile & km splits, VDOT & wristband",
    screenTitle: "3:45 marathon splits",
    metric: "8:34.9",
    unit: "/MILE",
    detail: "5:19.9 /km · Half 1:52:30 · VDOT ~41.1",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "4-hour-marathon-pace-chart": {
    kicker: "MARATHON GOAL",
    title: ["4-Hour Marathon", "Pace Chart"],
    description: "Sub-4 exact mile & km splits, VDOT & wristband",
    screenTitle: "Sub-4 marathon splits",
    metric: "9:09.2",
    unit: "/MILE",
    detail: "5:41.3 /km · Half 2:00:00 · VDOT ~38.0",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "4-30-marathon-pace-chart": {
    kicker: "MARATHON GOAL",
    title: ["4:30 Marathon", "Pace Chart"],
    description: "4:30:00 exact km & mile splits, 2:15:00 half & pace band",
    screenTitle: "4:30 marathon splits",
    metric: "6:24",
    unit: "/KM",
    detail: "10:18 /mi · Half 2:15:00 · 30K 3:11:58",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "1-30-half-marathon-pace-chart": {
    kicker: "HALF MARATHON GOAL",
    title: ["1:30 Half", "Marathon Pace"],
    description: "4:16/km & 6:52/mi splits, 10K 42:40 & printable band",
    screenTitle: "1:30 half marathon splits",
    metric: "4:16",
    unit: "/KM",
    detail: "6:52 /mi · 10K 42:40 · VDOT ~51.0",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "1-40-half-marathon-pace-chart": {
    kicker: "HALF MARATHON GOAL",
    title: ["1:40 Half", "Marathon Pace"],
    description: "4:44/km & 7:38/mi splits, 10K 47:24 & printable band",
    screenTitle: "1:40 half marathon splits",
    metric: "4:44",
    unit: "/KM",
    detail: "7:38 /mi · 10K 47:24 · VDOT ~45.1",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "1-45-half-marathon-pace-chart": {
    kicker: "HALF MARATHON GOAL",
    title: ["1:45 Half", "Marathon Pace"],
    description: "8:00.6/mi & 4:58.6/km splits, VDOT ~42.5 & wristband",
    screenTitle: "1:45 half marathon splits",
    metric: "8:00.6",
    unit: "/MILE",
    detail: "4:58.6 /km · 10K 49:46 · VDOT ~42.5",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "2-hour-half-marathon-pace-chart": {
    kicker: "HALF MARATHON GOAL",
    title: ["2-Hour Half", "Marathon Pace"],
    description: "Sub-2 exact mile & km splits, VDOT & wristband",
    screenTitle: "2-hour half marathon splits",
    metric: "9:09.2",
    unit: "/MILE",
    detail: "5:41.3 /km · 10K 56:53 · VDOT ~35.6",
    preview: "pace",
    tabs: ["EVEN", "NEG SPLIT", "BAND"],
  },
  "how-many-steps-in-a-mile": {
    kicker: "RUNNING & WALKING",
    title: ["How Many Steps", "in a Mile?"],
    description: "Walking & running charts by height, pace & cadence",
    screenTitle: "Steps per mile",
    metric: "2,100",
    unit: "STEPS/MI",
    detail: "Walk 2,000–2,500 · Run 1,400–1,950",
    preview: "pace",
    tabs: ["HEIGHT", "PACE", "DISTANCE"],
  },
  "what-to-eat-before-running": {
    kicker: "RUNNING NUTRITION",
    title: ["What to Eat", "Before a Run"],
    description: "Pre-run carb calculator, timing guide & food chart",
    screenTitle: "Pre-run fueling",
    metric: "1–4",
    unit: "G/KG CARB",
    detail: "3–4h meal · 1–2h snack · 15–30m quick fuel",
    preview: "zones",
    tabs: ["3–4H", "1–2H", "15–30M"],
  },
  "running-electrolytes": {
    kicker: "RUNNING HYDRATION",
    title: ["Running Electrolytes", "& Sodium Guide"],
    description: "Hourly sodium targets & Sweat-Sodium Loss Calculator",
    screenTitle: "90 min · Warm (22–28°C) · Avg sweater",
    metric: "500+",
    unit: "MG NA/HR",
    detail: "500–750 mg/h target · 550–750 mL/h fluid · Weigh-in test",
    preview: "zones",
    tabs: ["QUICK", "WEIGH-IN", "HEAT CHART"],
  },
  "treadmill-calorie-calculator": {
    kicker: "TREADMILL TOOL",
    title: ["Treadmill Calorie", "Calculator"],
    description: "ACSM incline walk & run burn, 12-3-30 preset & chart",
    screenTitle: "12-3-30 workout · 70 kg",
    metric: "304",
    unit: "GROSS KCAL",
    detail: "267 net kcal · 12% incline · 3.0 mph · 30 min",
    preview: "zones",
    tabs: ["12-3-30", "WALK", "RUN"],
  },
  "cycling-calorie-calculator": {
    kicker: "CYCLING TOOL",
    title: ["Cycling Calorie", "Calculator"],
    description: "Road, MTB, stationary bike & power meter watts (kJ)",
    screenTitle: "Cycling energy burn",
    metric: "645",
    unit: "KCAL / HR",
    detail: "180 W = 648 kJ · Gross, Net & Carbs",
    preview: "power",
    tabs: ["SPEED", "STATIONARY", "WATTS (KJ)"],
  },
  "swimming-calorie-calculator": {
    ...enMessages.swimmingCalorieCalculator.og,
    preview: "power",
  },
  "stationary-bike-calorie-calculator": {
    kicker: "INDOOR CYCLING TOOL",
    title: ["Stationary Bike", "Calorie Calculator"],
    description: "Exercise, spin, Peloton, recumbent & air bike (METs & Watts)",
    screenTitle: "Upright / Spin · Moderate (6.8 MET) · 75 kg",
    metric: "402",
    unit: "KCAL · 45 MIN",
    detail: "343 net kcal · 536 kcal/hr · 160 W = 432 kJ",
    preview: "power",
    tabs: ["SPIN / PELOTON", "RECUMBENT", "WATTS (KJ)"],
  },
  "rowing-calorie-calculator": {
    ...enMessages.rowingCalorieCalculator.og,
    preview: "power",
  },
  "hiking-calorie-calculator": {
    ...enMessages.hikingCalorieCalculator.og,
    preview: "pace",
  },
  "blog-running-form-drills": {
    ...enMessages.blogRunningFormDrills.og,
    preview: "pace",
  },
  "blog-whoop-vs-garmin": {
    ...enMessages.blogWhoopVsGarmin.og,
    preview: "zones",
  },
  "blog-best-fitness-mcp-servers": {
    ...enMessages.blogBestFitnessMcpServers.og,
    preview: "viewer",
  },
  "docs-mcp-prompts": {
    ...enMessages.docsMcpPrompts.og,
    preview: "viewer",
  },
  "blog-coros-vs-garmin": {
    ...enMessages.blogCorosVsGarmin.og,
    preview: "zones",
  },
  "blog-garmin-connect-plus-alternatives": {
    ...enMessages.blogGarminConnectPlusAlternatives.og,
    preview: "dashboard",
  },
  trust: {
    ...enMessages.trustPage.og,
    preview: "viewer",
  },
  "track-split-calculator": {
    ...enMessages.trackSplitCalculator.og,
    preview: "pace",
  },
  "carb-loading-calculator": {
    ...enMessages.carbLoadingCalculator.og,
    preview: "zones",
  },
  "race-weight-calculator": {
    ...enMessages.raceWeightCalculator.og,
    preview: "pace",
  },
  "sweat-rate-calculator": {
    ...enMessages.sweatRateCalculator.og,
    preview: "zones",
  },
  "altitude-pace-calculator": {
    kicker: "RUNNING TOOL",
    title: ["Altitude Pace", "Calculator"],
    description: "Convert running pace & altitude race times (ft / m)",
    screenTitle: "Denver · 5,280 ft (1,609 m) · 10K",
    metric: "46:40",
    unit: "10K (+3.7%)",
    detail: "45:00 sea-level eq · 94.6% VO2max · VDOT 45.3",
    preview: "pace",
    tabs: ["SEA → ALT", "ALT → SEA", "ACCLIMATED"],
  },
  "heat-adjusted-pace-calculator": {
    kicker: "RUNNING TOOL",
    title: ["Heat-Adjusted", "Pace Calculator"],
    description: "Adjust running pace for heat, humidity & dew point (°F / °C)",
    screenTitle: "80°F · 70% RH · Dew point 69.3°F",
    metric: "8:21",
    unit: "/MILE (+4.4%)",
    detail: "8:00/mi cool pace · Combined 149.3°F · Zones & cautions",
    preview: "zones",
    tabs: ["TEMP + RH%", "DEW POINT", "ACCLIMATED"],
  },
  "watts-per-kg-calculator": {
    kicker: "CYCLING TOOL",
    title: ["Watts per Kg (W/kg)", "Calculator"],
    description: "Coggan male/female power chart, Zwift cat & watts vs weight",
    screenTitle: "Male · 250 W FTP · 70 kg",
    metric: "3.57",
    unit: "W/KG · CAT 4",
    detail: "Zwift Cat B · +23 W or −5.9 kg to reach Cat 3",
    preview: "power",
    tabs: ["COGGAN", "ZWIFT CAT", "4-DURATION"],
  },
  "fit-file-repair": {
    kicker: "LOCAL FIT TOOL",
    title: ["FIT File Repair", "Tool Online"],
    description: "Fix corrupt, truncated & malformed Garmin & Strava .FIT files",
    screenTitle: "garmin-activity-repaired.fit",
    metric: "99.4%",
    unit: "RECOVERED",
    detail: "Header & File CRC rebuilt · Session restored",
    preview: "file",
    tabs: ["CRC FIX", "SPIKES", "SESSION"],
  },
  "combine-gpx-files": {
    kicker: "GPX MERGER",
    title: ["Combine GPX Files", "Online"],
    description: "Merge GPX tracks & routes with HR, power & elevation intact",
    screenTitle: "Combined route preview · GPX 1.1",
    metric: "2+ GPX",
    unit: "IN BROWSER",
    detail: "HR, power, cadence & elevation · Zero upload",
    preview: "route",
    tabs: ["STRAVA", "GARMIN", "ROUTES"],
  },
  "ironman-training-plan": {
    kicker: "24-WEEK 140.6 PLAN",
    title: ["Ironman Training", "Plan & CTL"],
    description: "24-week schedule, 8–20h tiers, brick workouts & taper",
    screenTitle: "Finisher · 12–16 hrs/wk · 24 Weeks",
    metric: "80–95",
    unit: "PEAK CTL",
    detail: "Base W1–8 · Build W9–16 · Peak W17–22 · Taper W23–24",
    preview: "zones",
    tabs: ["8–12H", "12–16H", "16–20H"],
  },
  "triathlon-training-plan": {
    kicker: "TRIATHLON HUB",
    title: ["Triathlon Training", "Plans & Programs"],
    description: "Sprint, Olympic, 70.3 & Ironman 140.6 matcher and schedules",
    screenTitle: "Olympic · 7 hrs/wk · Balanced split",
    metric: "12–16",
    unit: "WEEKS",
    detail: "20% Swim · 48% Bike · 32% Run · 350–460 TSS/wk",
    preview: "zones",
    tabs: ["SPRINT", "OLYMPIC", "70.3 / 140.6"],
  },
};

const escapeXml = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const text = (value, x, y, options = {}) => {
  const {
    size = 18,
    weight = 500,
    fill = "#111827",
    anchor = "start",
    spacing = 0,
    opacity = 1,
  } = options;
  return `<text x="${x}" y="${y}" fill="${fill}" fill-opacity="${opacity}" font-family="Inter, ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans SC', 'Noto Sans JP', Arial, sans-serif" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" letter-spacing="${spacing}">${escapeXml(value)}</text>`;
};

function barsPreview(type, paceRows) {
  if (type === "pace") {
    const rows = paceRows ?? [
      ["5K", "18:42", 0.88],
      ["10K", "38:52", 0.76],
      ["21K", "1:26", 0.64],
    ];
    return rows
      .map(([label, value, width], index) => {
        const y = 120 + index * 55;
        return `<rect x="28" y="${y}" width="430" height="38" rx="12" fill="#F1F5F4"/>
          <rect x="28" y="${y}" width="${430 * width}" height="38" rx="12" fill="url(#bar)"/>
          ${text(label, 48, y + 26, { size: 14, weight: 800 })}
          ${text(value, 438, y + 26, { size: 15, weight: 700, anchor: "end" })}`;
      })
      .join("");
  }

  const labels =
    type === "zones"
      ? ["Z1", "Z2", "Z3", "Z4", "Z5"]
      : ["EASY", "STEADY", "HARD"];
  return labels
    .map((label, index) => {
      const y = 116 + index * (type === "zones" ? 35 : 52);
      const widths =
        type === "zones" ? [235, 292, 342, 385, 420] : [260, 335, 405];
      const colors = ["#D8F99D", "#A7F3D0", "#67E8F9", "#5EEAD4", "#2DD4BF"];
      return `<rect x="28" y="${y}" width="${widths[index]}" height="24" rx="8" fill="${colors[index]}"/>
        ${text(label, 39, y + 17, { size: 11, weight: 900, fill: "#0B241E" })}`;
    })
    .join("");
}

function mainVisualization(asset) {
  if (asset.preview === "walking-calories") {
    return `<rect x="28" y="116" width="430" height="144" rx="6" fill="#F1F5F4"/>
      ${text("3.0 miles · 3.2 mph · 155 lbs", 48, 149, { size: 17, weight: 800 })}
      ${text("Flat (0%): 239 kcal gross · 170 net", 48, 192, { size: 17, weight: 600 })}
      ${text("8% + 20 lb ruck: 546 kcal (+128%)", 48, 232, { size: 17, weight: 600 })}`;
  }
  if (asset.preview === "running-calories") {
    return `<rect x="28" y="116" width="430" height="144" rx="6" fill="#F1F5F4"/>
      ${text("70 kg (154 lbs) · 5:30 /km · 0% grade", 48, 149, { size: 17, weight: 800 })}
      ${text("5K: 384 kcal · Half: 1,619 kcal", 48, 192, { size: 17, weight: 600 })}
      ${text("Marathon: 3,238 kcal · 567g carbs", 48, 232, { size: 17, weight: 600 })}`;
  }
  if (asset.preview === "steps") {
    return `<rect x="28" y="116" width="430" height="144" rx="6" fill="#F1F5F4"/>
      ${text("10,000 steps · 170 cm example", 48, 149, { size: 17, weight: 800 })}
      ${text("Everyday walk: 4.37 mi / 7.04 km", 48, 192, { size: 18, weight: 600 })}
      ${text("Brisk walk: 4.64 mi / 7.46 km", 48, 232, { size: 18, weight: 600 })}`;
  }
  if (asset.preview === "conversion") {
    const columns = [48, 150, 270, 380];
    const headings = ["MIN/KM", "MIN/MILE", "KM/H", "MPH"];
    const rows = [
      ["5:00", "8:03", "12.00", "7.46"],
      ["5:30", "8:51", "10.91", "6.78"],
      ["6:00", "9:39", "10.00", "6.21"],
    ];
    return `${headings.map((label, index) => text(label, columns[index], 126, { size: 11, weight: 800, fill: "#64748B" })).join("")}
      ${rows
        .map((row, index) => {
          const y = 140 + index * 42;
          return `<rect x="28" y="${y}" width="430" height="36" rx="6" fill="${index === 0 ? "#C9F7E7" : "#F1F5F4"}"/>
          ${row.map((value, column) => text(value, columns[column], y + 24, { size: 16, weight: index === 0 ? 800 : 600 })).join("")}`;
        })
        .join("")}`;
  }
  if (["zones", "pace"].includes(asset.preview))
    return barsPreview(asset.preview, asset.paceRows);

  if (asset.preview === "route") {
    return `<rect x="28" y="110" width="430" height="152" rx="18" fill="#E7F1EE"/>
      <path d="M54 224C95 190 90 145 139 157C188 169 197 219 245 196C292 173 302 126 355 140C388 149 408 122 438 126" fill="none" stroke="#D1D9D6" stroke-width="18" stroke-linecap="round"/>
      <path d="M54 224C95 190 90 145 139 157C188 169 197 219 245 196C292 173 302 126 355 140C388 149 408 122 438 126" fill="none" stroke="url(#bar)" stroke-width="6" stroke-linecap="round"/>
      <circle cx="54" cy="224" r="9" fill="#00BFA5" stroke="#fff" stroke-width="4"/>
      <circle cx="438" cy="126" r="9" fill="#0B241E" stroke="#fff" stroke-width="4"/>`;
  }

  if (asset.preview === "file" || asset.preview === "viewer") {
    return `<rect x="28" y="112" width="430" height="80" rx="18" fill="#F0F5F3" stroke="#DCE7E3"/>
      <circle cx="64" cy="152" r="19" fill="#CCFBF1"/>
      <path d="M57 152L63 158L73 145" fill="none" stroke="#009F8E" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
      ${text(asset.screenTitle, 96, 146, { size: 16, weight: 800 })}
      ${text("Validated and ready", 96, 170, { size: 13, fill: "#64748B" })}
      <rect x="28" y="212" width="130" height="50" rx="14" fill="#E8EFED"/>
      <rect x="178" y="212" width="130" height="50" rx="14" fill="#E8EFED"/>
      <rect x="328" y="212" width="130" height="50" rx="14" fill="#E8EFED"/>`;
  }

  if (asset.preview === "oxygen") {
    return `<path d="M95 235A128 128 0 0 1 351 235" fill="none" stroke="#E5ECEA" stroke-width="28" stroke-linecap="round"/>
      <path d="M95 235A128 128 0 0 1 326 159" fill="none" stroke="url(#bar)" stroke-width="28" stroke-linecap="round"/>
      <circle cx="326" cy="159" r="9" fill="#fff" stroke="#00BFA5" stroke-width="5"/>
      ${text("AEROBIC CAPACITY", 223, 236, { size: 13, weight: 800, fill: "#64748B", anchor: "middle", spacing: 1.5 })}`;
  }

  const threshold = asset.preview === "threshold";
  return `<rect x="28" y="110" width="430" height="152" rx="18" fill="#F3F6F5"/>
    <path d="M48 230C93 215 124 185 166 198C209 211 230 158 274 172C322 187 351 134 438 132" fill="none" stroke="#D9E3E0" stroke-width="5" stroke-linecap="round"/>
    <path d="M48 229C92 218 126 195 170 184C212 173 246 168 282 151C330 128 370 127 438 124" fill="none" stroke="url(#bar)" stroke-width="7" stroke-linecap="round"/>
    ${threshold ? '<path d="M285 124V240" stroke="#0F766E" stroke-width="2" stroke-dasharray="6 7"/><circle cx="285" cy="151" r="9" fill="#fff" stroke="#0F766E" stroke-width="5"/>' : ""}
    ${text("3 min", 48, 250, { size: 11, fill: "#64748B" })}
    ${text("20 min", 438, 250, { size: 11, fill: "#64748B", anchor: "end" })}`;
}

function miniPanel(asset) {
  if (asset.preview === "dashboard") {
    const days = Array.from({ length: 21 }, (_, index) => {
      const x = 28 + (index % 7) * 52;
      const y = 86 + Math.floor(index / 7) * 44;
      const active = [8, 9, 15, 16, 17, 18].includes(index);
      return `<rect x="${x}" y="${y}" width="42" height="34" rx="8" fill="${active ? "#C9F7E7" : "#F1F5F4"}"/>
        ${text(index + 1, x + 10, y + 21, { size: 10, weight: 700, fill: active ? "#087F70" : "#64748B" })}`;
    }).join("");
    return `${text("TRAINING CALENDAR", 28, 50, { size: 12, weight: 900, fill: "#64748B", spacing: 2 })}${days}
      <rect x="410" y="86" width="118" height="122" rx="16" fill="#F1F5F4"/>
      ${text("THIS WEEK", 430, 112, { size: 10, weight: 900, fill: "#64748B", spacing: 1.5 })}
      ${text("6h 42m", 430, 151, { size: 25, weight: 850 })}
      ${text("+8% load", 430, 181, { size: 13, weight: 700, fill: "#009F8E" })}`;
  }

  const chips = asset.tabs
    .map((label, index) => {
      const x = 28 + index * 167;
      const fills = ["#C9F7E7", "#D9F99D", "#CFFAFE"];
      return `<rect x="${x}" y="186" width="145" height="43" rx="13" fill="${fills[index]}"/>
        ${text(label, x + 72.5, 213, { size: label.length > 8 ? 11 : 13, weight: 900, fill: "#0B241E", anchor: "middle" })}`;
    })
    .join("");
  return `${text(asset.resultLabel ?? "RESULT", 28, 48, { size: 12, weight: 900, fill: "#64748B", spacing: 2 })}
    ${text(asset.metric, 28, 105, { size: asset.metric.length > 4 ? 42 : 52, weight: 900 })}
    ${text(asset.unit, 180, 102, { size: 14, weight: 850, fill: "#0F766E" })}
    ${text(asset.detail, 28, 143, { size: 15, fill: "#64748B" })}
    ${chips}`;
}

function createSvg(asset) {
  const titleSize = asset.title.some((line) => line.length > 19) ? 51 : 58;
  const titleStart = asset.title.length === 1 ? 286 : 258;
  const titleMarkup = asset.title
    .map((line, index) =>
      text(line, 68, titleStart + index * 66, {
        size: titleSize,
        weight: 900,
        fill: "#F8FAFC",
        spacing: -1.8,
      }),
    )
    .join("");
  const descriptionY = titleStart + asset.title.length * 66 + 28;

  return `<svg width="1200" height="630" viewBox="0 0 1200 630" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="background" x1="0" y1="0" x2="1200" y2="630" gradientUnits="userSpaceOnUse">
      <stop stop-color="#020706"/><stop offset="0.58" stop-color="#03120F"/><stop offset="1" stop-color="#05231E"/>
    </linearGradient>
    <radialGradient id="glow" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(946 144) rotate(132) scale(570 460)">
      <stop stop-color="#00BFA5" stop-opacity="0.22"/><stop offset="0.7" stop-color="#00BFA5" stop-opacity="0.04"/><stop offset="1" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bar" x1="28" y1="0" x2="458" y2="0" gradientUnits="userSpaceOnUse">
      <stop stop-color="#B8F34B"/><stop offset="0.55" stop-color="#56DDA4"/><stop offset="1" stop-color="#20CDBB"/>
    </linearGradient>
    <filter id="shadow" x="-25%" y="-25%" width="150%" height="170%" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="24" stdDeviation="25" flood-color="#000000" flood-opacity="0.42"/>
    </filter>
    <filter id="softShadow" x="-25%" y="-25%" width="150%" height="170%" color-interpolation-filters="sRGB">
      <feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#001D17" flood-opacity="0.30"/>
    </filter>
    <clipPath id="mainClip"><rect x="0" y="0" width="514" height="326" rx="22"/></clipPath>
  </defs>

  <rect width="1200" height="630" fill="url(#background)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>
  <g opacity="0.14" fill="none" stroke="#78D8C4" stroke-width="1.5">
    <path d="M-95 77C35 12 92 117 226 51C353 -12 424 83 552 28C697 -34 764 87 909 23C1038 -34 1110 41 1268 -22"/>
    <path d="M-105 111C35 39 96 146 236 76C367 11 435 111 568 52C714 -13 784 112 928 47C1053 -10 1127 68 1282 2"/>
    <path d="M-98 532C42 466 104 567 242 500C375 436 444 536 580 478C727 415 797 535 941 472C1077 412 1135 492 1292 426"/>
    <path d="M-103 566C36 497 108 603 249 531C385 462 451 570 589 510C736 446 808 566 951 505C1087 447 1147 526 1298 461"/>
  </g>
  <path d="M-70 521C66 476 128 512 247 458C364 405 446 461 573 392C701 322 754 332 860 278C988 212 1070 231 1277 143" fill="none" stroke="#12B8A1" stroke-opacity="0.22" stroke-width="2"/>
  <g opacity="0.36">
    <circle cx="75" cy="491" r="5" fill="#20CDBB"/><circle cx="248" cy="458" r="5" fill="#20CDBB"/><circle cx="574" cy="392" r="5" fill="#20CDBB"/><circle cx="860" cy="278" r="5" fill="#20CDBB"/>
  </g>

  <image href="${brandIconCardDataUri}" x="68" y="58" width="46" height="46"/>
  <rect x="68" y="58" width="46" height="46" rx="10.3" fill="none" stroke="#FFFFFF" stroke-opacity="0.16" stroke-width="1"/>
  ${text("TrainingLoad.ai", 126, 92, { size: 28, weight: 850, fill: "#F8FAFC", spacing: -0.7 })}
  ${text(asset.kicker, 68, 197, { size: 15, weight: 900, fill: "#36E0BD", spacing: 3.2 })}
  ${titleMarkup}
  ${text(asset.description, 68, descriptionY, { size: 20, fill: "#BCD0CB" })}
  <rect x="68" y="${descriptionY + 38}" width="58" height="4" rx="2" fill="#00DDB0"/>
  ${text("trainingload.ai", 68, 576, { size: 15, weight: 750, fill: "#88AAA2", spacing: 0.7 })}

  <g transform="translate(640 48) rotate(-2 257 163)" filter="url(#shadow)">
    <rect width="514" height="326" rx="22" fill="#FDFEFE"/>
    <g clip-path="url(#mainClip)">
      <rect width="514" height="62" fill="#F7F9F8"/>
      <circle cx="28" cy="31" r="5" fill="#00BFA5"/>
      ${text("TrainingLoad.ai", 44, 37, { size: 13, weight: 850 })}
      <circle cx="442" cy="31" r="4" fill="#CBD5D1"/><circle cx="462" cy="31" r="4" fill="#CBD5D1"/><circle cx="482" cy="31" r="4" fill="#CBD5D1"/>
      ${text(asset.screenTitle, 28, 94, { size: 18, weight: 850 })}
      ${mainVisualization(asset)}
    </g>
  </g>

  <g transform="translate(628 328) rotate(1.4 282 126)" filter="url(#softShadow)">
    <rect width="565" height="252" rx="22" fill="#FFFFFF"/>
    ${miniPanel(asset)}
  </g>
  <rect width="1200" height="630" fill="none" stroke="#FFFFFF" stroke-opacity="0.05"/>
</svg>`;
}

await mkdir(outputDir, { recursive: true });
const selectedAssets = new Set(process.argv.slice(2));

for (const [name, asset] of Object.entries(assets)) {
  if (selectedAssets.size && !selectedAssets.has(name)) continue;
  const svg = createSvg(asset).replace(/[ \t]+$/gm, "");
  const svgPath = resolve(outputDir, `${name}.svg`);
  const pngPath = resolve(outputDir, `${name}.png`);
  await writeFile(svgPath, `${svg}\n`, "utf8");
  await sharp(Buffer.from(svg))
    .png({ compressionLevel: 9, palette: true })
    .toFile(pngPath);
  console.log(`${name}: ${svgPath} -> ${pngPath}`);
}

const squareBrandCardPath = resolve(outputDir, "brand-card-square.png");
const squareBrandCardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <rect width="600" height="600" fill="#FFFFFF"/>
  <image href="${brandIconSquareDataUri}" x="56" y="252" width="96" height="96"/>
  ${text("Trainingload.ai", 175, 319, { size: 54, weight: 850, fill: "#080B0B", spacing: -1.8 })}
</svg>`;

if (!selectedAssets.size) {
  await sharp(Buffer.from(squareBrandCardSvg))
    .png({ compressionLevel: 9 })
    .toFile(squareBrandCardPath);
  console.log(`brand card: ${squareBrandCardPath}`);
}
