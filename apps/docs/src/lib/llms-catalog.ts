import en from "@trainingloadai/messages/docs/en.json";
import { zone2Guide } from "@/lib/zone-2-guide";
import { localePrefix, seoIndexedLanguagesForPath } from "@/lib/locale-url";

export type LlmToolPage = {
  title: string;
  path: string;
  description: string;
};

export const llmProductPages: LlmToolPage[] = [
  {
    title: "TrainingLoad MCP",
    path: "/features/mcp",
    description:
      "Connect ChatGPT, Codex, Claude, Cursor, VS Code, or opencode to 17 read-only TrainingLoad tools with OAuth, bounded queries, and transparent evidence.",
  },
  {
    title: "Trainingload.ai Product Overview",
    path: "/features",
    description:
      "Understand the Trainingload.ai product: plans, calendar, completed workouts, training load, AI coach review, and confirmable workout adjustments.",
  },
  {
    title: "Training Load Management",
    path: "/training-load",
    description:
      "Learn how Trainingload.ai turns CTL, ATL, TSB, and real workout feedback into better adaptive endurance plan decisions.",
  },
  {
    title: "Training Analysis",
    path: "/training-analysis",
    description:
      "Review plan-vs-actual execution, load response, readiness, and next-step training adjustments in one evidence-based workflow.",
  },
  {
    title: "Adaptive Training Plans",
    path: "/ai-training-plan",
    description:
      "Build an AI training plan that reads completed workouts and training load, then drafts confirmable adjustments instead of staying fixed.",
  },
  {
    title: "AI Marathon Training Plan",
    path: "/ai-marathon-training-plan",
    description:
      "Use AI marathon planning to review completed long runs, training load, and taper decisions, then confirm adjustments before they reach the calendar.",
  },
  {
    title: "AI Half Marathon Training Plan",
    path: "/ai-half-marathon-training-plan",
    description:
      "Use AI half marathon planning to review completed long runs, training load, and two-week taper decisions, then confirm adjustments before they reach the calendar.",
  },
  {
    title: "AI Endurance Coach",
    path: "/ai-coach",
    description:
      "Browse AI coach pages for endurance athletes, including running and cycling coach workflows tied to plans, workouts, and training load.",
  },
  {
    title: "AI Running Coach",
    path: "/ai-coach/running-coach",
    description:
      "Use Trainingload.ai as an AI running coach for plan execution, completed run review, load management, and confirmable workout adjustments.",
  },
  {
    title: "AI Cycling Coach",
    path: "/ai-coach/cycling-coach",
    description:
      "Use Trainingload.ai as an AI cycling coach for FTP and power-zone context, ride review, training load, and plan adjustments.",
  },
  {
    title: "Training Plan Collection",
    path: "/plan",
    description:
      "Browse reviewed official 5K templates plus 10K, half-marathon, and marathon planning workflows that can connect to AI Coach review.",
  },
  {
    title: "RPE Scale & Meaning: 1–10 & Borg 6–20 Effort Chart + sRPE",
    path: "/rpe-scale",
    description:
      "Understand RPE meaning with a 1–10 vs. Borg 6–20 effort chart, heart-rate zone and talk-test mapping, and an interactive Foster (1998) Session RPE (sRPE) training load calculator.",
  },
  {
    title: "Couch to 5K Training Plan",
    path: "/couch-to-5k-training-plan",
    description:
      "Follow a complete nine-week couch-to-5K run-walk schedule, then personalize it around available days, completed runs, and reviewable adjustments.",
  },
  {
    title: "8-Week 5K Training Plan",
    path: "/5k-training-plan",
    description:
      "Follow a complete eight-week 5K schedule with easy running, controlled quality sessions, a weekly long run, taper, and AI-assisted personalization.",
  },
  {
    title: "Intermediate 5K Training Plan",
    path: "/5k-training-plan/intermediate",
    description:
      "Follow a complete eight-week intermediate 5K schedule with easy runs, intervals, tempo work, long runs, recovery spacing, and optional VDOT pace anchors.",
  },
  {
    title: "10K Training Plan | Free 10-Week Beginner Schedule",
    path: "/10k-training-plan",
    description:
      "Follow a free 10-week beginner 10K training plan with three runs a week, a 65-minute peak long run, three controlled steady sessions, and a two-week taper. There is no separate AI 10K URL.",
  },
  {
    title: "Half Marathon Training Plan: Free 14-Week Beginner Schedule",
    path: "/half-marathon-training-plan",
    description:
      "Follow a free 14-week beginner half marathon training plan with a week-by-week schedule, four runs a week, a 110-minute peak long run, and a two-week taper. AI modifiers stay on the AI half marathon URL.",
  },
  {
    title: "Marathon Training Plan | Free 18-Week Beginner Schedule",
    path: "/marathon-training-plan",
    description:
      "Follow a free 18-week beginner marathon training plan with four runs a week, a 165-minute peak long run, three absorption weeks, and a three-week taper. AI modifiers stay on the AI marathon URL.",
  },
  {
    title: "Cycling Training Plan",
    path: "/cycling-training-plan",
    description:
      "Load-based cycling training plan hub for gran fondo and century goals. Official week-by-day templates are running-only; this page is a 12–16 week framework plus FTP, TSS, and confirmable AI—not a fake bike template export.",
  },
  {
    title: "24-Week Ironman Training Plan (140.6 Schedule & CTL)",
    path: "/ironman-training-plan",
    description:
      "Structured 24-week full-distance Ironman (140.6) training plan with interactive race-day countdown scheduler, 3 weekly volume tiers (8–12h, 12–16h, 16–20h), Base/Build/Peak/Taper CTL and TSS targets, peak week schedule, and bike/run pacing and nutrition anchors.",
  },
  {
    title: "Triathlon Training Plans & Programs (Sprint to Ironman 140.6)",
    path: "/triathlon-training-plan",
    description:
      "English-first triathlon training plan hub comparing Sprint, Olympic, Half Ironman 70.3, and Full Ironman 140.6 distances, weekly hours, swim-bike-run splits, weekly TSS/CTL targets, an interactive Distance & Plan Matcher, and a beginner 8-week Sprint sample week.",
  },
  {
    title: "IRONMAN 70.3 Training Plan",
    path: "/ironman-70-3-training-plan",
    description:
      "IRONMAN 70.3 / 113 training plan hub across swim, bike, and run. There is no official 70.3 template JSON; use the phase framework, combined training load, and confirmable AI adjustments.",
  },
  {
    title: "PMC Fitness Chart",
    path: "/features/pmc-fitness-chart",
    description:
      "Use PMC, CTL, ATL, and TSB to decide when to build training load, hold steady, or recover before the next key session.",
  },
  {
    title: "Power Curve",
    path: "/features/power-curve",
    description:
      "Analyze power-duration performance, connect it to CP and FTP estimates, and identify which endurance limiter to train next.",
  },
  {
    title: "Power Rankings",
    path: "/features/power-rankings",
    description:
      "Compare best efforts by duration to identify strengths, weaknesses, and block-to-block performance changes.",
  },
  {
    title: "Custom Zones",
    path: "/features/custom-zones",
    description:
      "Set custom power, heart-rate, and pace zones when default models do not match field tests, physiology, or block goals.",
  },
  {
    title: "CP, FTP, and LTHR Estimator",
    path: "/features/cp-ftp-lthr-estimator",
    description:
      "Estimate threshold anchors and apply them to zones, workout targets, and training-load planning.",
  },
  {
    title: "effective VO2max Trend",
    path: "/features/effective-vo2max-trend",
    description:
      "Read effective VO2max trends together with load, recovery, and workout execution before changing plan intensity.",
  },
  {
    title: "Best Efforts",
    path: "/features/best-efforts",
    description:
      "Review best efforts across durations and connect peak performances to training blocks, fatigue, and progression checks.",
  },
  {
    title: "Fitness, Fatigue, and Form",
    path: "/features/fitness-fatigue-form",
    description:
      "Translate Fitness, Fatigue, and Form signals into weekly training-load decisions using CTL, ATL, and TSB context.",
  },
  {
    title: "Pricing",
    path: "/pricing",
    description:
      "Compare Free, PLUS, and PRO monthly AI credits, credit packs, Standard and Deep mode multipliers, and monthly or yearly billing.",
  },
  {
    title: "Best training load app alternatives",
    path: "/alternatives",
    description:
      "Compare Garmin Connect, Strava, TrainingPeaks, Intervals.icu, Runalyze, and FormBeat alternatives. Trainingload.ai is a training load app that turns completed workouts into AI-reviewed plan adjustments.",
  },
];

export const llmGuidePages: LlmToolPage[] = [
  {
    title: "Get Started with Your First Activity",
    path: "/api/docs-markdown/en/guide/getting-started",
    description:
      "Check account settings, choose one data route, import a known activity, verify processing and source, then continue to daily use, plans or AI Coach.",
  },
  {
    title: "Connect and Verify Training Data",
    path: "/api/docs-markdown/en/guide/connect-data",
    description:
      "Choose platform sync, original activity files or mobile recording; follow import and analysis states; verify date, source, duplicates and sensor coverage.",
  },
  {
    title: "Calendar and Plan vs Actual",
    path: "/api/docs-markdown/en/guide/calendar",
    description:
      "Find a date, separate scheduled workouts from recorded activities, link the intended recording, and check summary scope and missing load.",
  },
  {
    title: "Activity Detail",
    path: "/api/docs-markdown/en/guide/activity-detail",
    description:
      "Review a completed workout using analysis tabs, sensor and load context, route, plan association, and optional AI Coach review, with a linked demo activity.",
  },
  {
    title: "Activity Timeline and Segment Analysis",
    path: "/api/docs-markdown/en/guide/activity-timeline",
    description:
      "Analyze running and cycling on desktop web with synchronized charts, point readings, range statistics, route highlights, chart settings, and editable analysis segments. Includes real screenshots and a read-only demo.",
  },
  {
    title: "Self-hosting",
    path: "/api/docs-markdown/en/self-host",
    description:
      "Choose, install, configure, back up, and troubleshoot a signed Trainingload.ai self-host instance.",
  },
  {
    title: "Self-hosted vs Cloud",
    path: "/api/docs-markdown/en/self-host/self-host-vs-cloud",
    description:
      "Choose Cloud or self-hosting by comparing setup, data storage, activity imports, AI costs, backups, and updates. Apple Watch app support is currently unavailable.",
  },
  {
    title: "Self-host Quick Start",
    path: "/api/docs-markdown/en/self-host/installation",
    description:
      "Verify and install an exact signed release bundle, claim the local owner, check readiness, and create the first backup.",
  },
  {
    title: "Product Tour",
    path: "/api/docs-markdown/en/guide/product-tour",
    description:
      "Understand how profile data, activities, calendar, plans, analysis, competitions, AI Coach, connections, and mobile recording fit together.",
  },
  {
    title: "Choose Your Training Workflow",
    path: "/api/docs-markdown/en/guide/choose-your-path",
    description:
      "Choose the shortest setup path for recent-training analysis, plan execution, mobile recording, AI assistance, or strength workouts.",
  },
  {
    title: "Create a Training Plan",
    path: "/api/docs-markdown/en/guide/create-training-plan",
    description:
      "Add workouts to your single primary training plan using reviewed official templates, manual calendar scheduling, or AI Coach working drafts with explicit confirmation.",
  },
  {
    title: "Manage Your Primary Plan and Imports",
    path: "/api/docs-markdown/en/planning/plan-lifecycle",
    description:
      "Manage workout execution states on your continuous primary training plan, confirm or discard AI Coach working drafts, and append compatible template or VDOT imports safely.",
  },
  {
    title: "Web and Mobile",
    path: "/api/docs-markdown/en/guide/web-and-mobile",
    description:
      "Understand shared account data, synchronization, mobile recording, plan execution, and when to use each product surface.",
  },
  {
    title: "Today and Current Status",
    path: "/api/docs-markdown/en/guide/today-and-current-state",
    description:
      "Read advice and its evidence, open the relevant workout, inspect an offered independent-workout preview, set a reminder when offered, and verify recorded training.",
  },
  {
    title: "Connect Third-Party Platforms",
    path: "/api/docs-markdown/en/guide/connect-third-party-platforms",
    description:
      "Connect supported Cloud platforms, receive new Garmin data through OAuth, or import older Garmin files. Self-hosting uses separate Intervals.icu and Garmin Personal API guides.",
  },
  {
    title: "AI Coach",
    path: "/api/docs-markdown/en/guide/ai-coach",
    description:
      "Use account context for training questions, structured plan drafts, reviews, and confirmable workout adjustments.",
  },
  {
    title: "Training Analysis Workflow",
    path: "/api/docs-markdown/en/guide/training-analysis-workflow",
    description:
      "Review plan-versus-actual execution, load response, performance trends, and the next evidence-based training decision.",
  },
  {
    title: "PMC History and Forecasts",
    path: "/api/docs-markdown/en/guide/pmc-forecast",
    description:
      "Choose a sport, inspect current CTL, ATL and TSB, distinguish recorded load from conditional forecasts, check daily load and its basis, and understand missing future values.",
  },
  {
    title: "Effective VO2max History and Forecasts",
    path: "/api/docs-markdown/en/guide/effective-vo2max-for-endurance",
    description:
      "Use history tabs and activity estimates, distinguish the current value from the four-week outlook and reference range, and handle unavailable or outdated running observations.",
  },
  {
    title: "Garmin Connect Alternative for Serious Training Load Analysis",
    path: "/api/docs-markdown/en/guide/garmin-connect-alternative-for-training-load",
    description:
      "Honest Garmin Connect alternative for endurance athletes who keep Garmin watch sync and add transparent PMC (CTL/ATL/TSB) forecasting, multi-device aggregation, CP/eFTP/LTHR thresholds, free browser FIT tools, self-hosted Garmin Personal API, and native MCP.",
  },
  {
    title: "ChatGPT & Claude as a Running Coach vs. TrainingLoad.ai",
    path: "/api/docs-markdown/en/guide/chatgpt-and-claude-alternative-for-training-load",
    description:
      "Compare using raw ChatGPT or Claude as a running or cycling coach against TrainingLoad.ai's deterministic PMC (CTL/ATL/TSB) engine, adaptive AI Coach, and native MCP for Claude Desktop and ChatGPT.",
  },
  {
    title: "Strava Alternative for Training Load & Endurance Analytics",
    path: "/api/docs-markdown/en/guide/strava-alternative-for-training-load",
    description:
      "Honest Strava alternative for runners, cyclists, and triathletes who want transparent PMC (CTL/ATL/TSB) forecasting, CP/W'/eFTP/LTHR thresholds, adaptive AI plans, native MCP, and direct Strava sync.",
  },
  {
    title: "TrainingPeaks Alternative for Training Load",
    path: "/api/docs-markdown/en/guide/trainingpeaks-alternative-for-training-load",
    description:
      "Honest TrainingPeaks alternative for athletes who want PMC-style training load plus an AI coach that adjusts the plan from completed workouts.",
  },
  {
    title: "Intervals.icu Alternative for Training Load",
    path: "/api/docs-markdown/en/guide/intervals-icu-alternative-for-training-load",
    description:
      "Honest Intervals.icu alternative for athletes who want free PMC-style analysis plus confirmed weekly plan adjustments.",
  },
  {
    title: "Runalyze Alternative for Training Load",
    path: "/api/docs-markdown/en/guide/runalyze-alternative-for-training-load",
    description:
      "Honest Runalyze alternative for athletes who want endurance analysis next to plan vs completed and confirmable AI drafts.",
  },
  {
    title: "FormBeat Alternative for Training Load",
    path: "/api/docs-markdown/en/guide/formbeat-alternative-for-training-load",
    description:
      "Honest FormBeat alternative for athletes who want cycling-style fitness, fatigue, and form inside a multi-sport plan loop.",
  },
  {
    title: "Account, Permissions, Exports, and AI Usage",
    path: "/api/docs-markdown/en/guide/account-permissions-and-usage",
    description:
      "Review identity, connections, permissions, data exports, account deletion, automatic metric updates, membership source, AI credit balance, and usage history.",
  },
  {
    title: "15 Copy-Paste MCP Prompts for Endurance Training (Garmin, COROS, Strava & Apple Health)",
    path: "/api/docs-markdown/en/mcp/prompts",
    description:
      "15 copy-paste prompts for Claude, ChatGPT, and Gemini connected to TrainingLoad.ai MCP: CTL/ATL/TSB reviews, marathon pacing, fatigue adjustments, and watch sync.",
  },
  {
    title: "Mobile Recording",
    path: "/api/docs-markdown/en/guide/mobile-recording",
    description:
      "Prepare permissions, record safely, recover an interrupted session, upload it, and verify synchronization.",
  },
];

export const llmFreeToolPages: LlmToolPage[] = [
  {
    title: en.paceBandGenerator.name,
    path: "/pace-band-generator",
    description: en.paceBandGenerator.metadata.description,
  },
  {
    title: "Lactate Curve Calculator",
    path: "/lactate-curve-calculator",
    description:
      "Analyze measured cycling or running step-test lactate data locally. Compare baseline, OBLA, Log-log and Dmax methods, inspect LT1/LT2 zones, and export CSV or a printable report.",
  },
  {
    title: "Free AI Workout Review",
    path: "/free-ai-workout-review",
    description:
      "Upload one FIT, GPX, or TCX activity for a structured AI workout review with evidence, recovery guidance, and an origin-free Three.js route. No account or API key is required; the file and result are not persisted.",
  },
  {
    title: "Workout Editor & Builder",
    path: "/workout-editor",
    description:
      "Browser workout editor and structured workout builder for endurance sessions. Add sport, steps, and interval repeats, preview the session, then download a Garmin workout FIT, copy intervals.icu workout_doc JSON, or copy Trainingload Workout DSL. Saving to a plan happens in the Trainingload app.",
  },
  {
    title: "FIT File Viewer",
    path: "/fit-file-viewer",
    description:
      "Open Garmin FIT files entirely in the browser to inspect file identity, activity summaries, CRC integrity, developer fields, and decoded FIT messages. Files are never uploaded; JSON and per-message CSV exports are generated locally.",
  },
  {
    title: "FIT to CSV Converter",
    path: "/fit-to-csv",
    description:
      "Convert Garmin, Wahoo, Coros, and Zwift .FIT files to clean CSV spreadsheets locally in the browser with zero upload. Preview the first 20 rows, select Records, Laps, or Session tables, customize speed/pace and metric/imperial units, and download Excel-ready UTF-8 BOM CSV.",
  },
  {
    title: "Combine FIT Files Online",
    path: "/combine-fit-files",
    description:
      "Combine two or more Garmin, Wahoo, Zwift, or COROS .FIT activity files into one continuous .FIT recording in the browser. Automatically sorts segments chronologically, recalculates cumulative distance and session totals, preserves or inserts boundary laps, and writes verified Header + File CRCs.",
  },
  {
    title: "Combine GPX Files Online",
    path: "/combine-gpx-files",
    description:
      "Merge two or more GPX 1.1 or GPX 1.0 tracks or timeless routes into one clean .GPX file locally in the browser with zero upload. Supports chronological sorting and manual route ordering, single vs. separate <trkseg> blocks, overlap trimming, verbatim heart rate/power/cadence/elevation extension preservation, and an interactive SVG route map preview.",
  },
  {
    title: "Free Online FIT File Repair Tool",
    path: "/fit-file-repair",
    description:
      "Repair corrupt, truncated, or malformed Garmin, Wahoo, COROS, and Zwift .FIT files locally in the browser with zero upload. Rescues intact records before truncation, filters invalid timestamps, GPS teleport spikes (> 500 m), and extreme HR (> 240 bpm) or power (> 2500 W) spikes, and rebuilds verified 14-byte headers, Session/Activity summaries, and Header + File CRC-16 checksums.",
  },
  {
    title: "FTP Calculator: Calculate Cycling FTP, eFTP & 7 Power Zones",
    path: "/ftp-calculator",
    description:
      "Calculate cycling FTP from a 20-minute, ramp, 2×8, or 60-minute test, an eFTP best-effort PR or 2-point Critical Power estimate, or an optional GPX, FIT, or TCX ride. Includes W/kg and Coggan 7 power zones.",
  },
  {
    title: "Watts per Kg Calculator (W/kg) & Coggan Cycling Power Chart",
    path: "/watts-per-kg-calculator",
    description:
      "Calculate cycling power-to-weight ratio (W/kg) from FTP and body weight in kg or lbs, match Dr. Andrew Coggan male and female 5s/1m/5m/FTP categories, check Zwift racing categories (Cat A–D), classify 4-duration rider profiles, and compare Gain Watts vs. Lose Weight targets.",
  },
  {
    title: "CSS Calculator",
    path: "/css-calculator",
    description:
      "Critical swim speed calculator: CSS pace and swim training zones from two timed swims (200 and 400), in meters or yards.",
  },
  {
    title: "Critical Power Calculator",
    path: "/critical-power-calculator",
    description:
      "Calculate critical power and W′ from two or three maximal efforts, with W/kg, model fit, 5-, 8- and 20-minute power predictions, and a clear CP-versus-FTP explanation.",
  },
  {
    title: "Lactate Threshold Calculator",
    path: "/lactate-threshold-calculator",
    description:
      "Estimate LT1 and LT2 from a race or field test, including lactate-threshold pace, LTHR and threshold power, with method limits and handoffs to training zones.",
  },
  {
    title: "VDOT Calculator",
    path: "/vdot-calculator",
    description:
      "Calculate VDOT from a recent race or local activity file, then generate Daniels-style E, M, T, I and R training paces and equivalent race times while keeping VDOT distinct from measured VO2max.",
  },
  {
    title: "Age Grading Calculator (WMA Age-Graded Running Calculator)",
    path: "/age-grading-calculator",
    description:
      "Calculate WMA age-graded running percentage, age-graded equivalent open time, open world standard, age factor, performance level (World Class to Recreational), and equivalent VDOT across 8 distances from 1 Mile to Marathon, plus side-by-side Compare Two Runners mode.",
  },
  {
    title: en.runningStandards.distances["1k"].metadata.title,
    path: "/running-times/1k",
    description: en.runningStandards.distances["1k"].metadata.description,
  },
  {
    title: "Average Mile Time by Age & Gender (1-Mile Running Standards)",
    path: "/running-times/1-mile",
    description:
      "Check all-out 1-mile running time standards by age (15–70+) and gender across Beginner to Elite levels, with instant age-graded score, equivalent Daniels VDOT, and Riegel 5K/10K/half/marathon predictions.",
  },
  {
    title: en.runningStandards.distances["1-5-mile"].metadata.title,
    path: "/running-times/1-5-mile",
    description: en.runningStandards.distances["1-5-mile"].metadata.description,
  },
  {
    title: en.runningStandards.distances["3k"].metadata.title,
    path: "/running-times/3k",
    description: en.runningStandards.distances["3k"].metadata.description,
  },
  {
    title: en.runningStandards.distances["2-mile"].metadata.title,
    path: "/running-times/2-mile",
    description: en.runningStandards.distances["2-mile"].metadata.description,
  },
  {
    title: en.runningStandards.distances["3-mile"].metadata.title,
    path: "/running-times/3-mile",
    description: en.runningStandards.distances["3-mile"].metadata.description,
  },
  {
    title: "Average 5K Time by Age & Gender (Good & Fast 5K Standards)",
    path: "/running-times/5k",
    description:
      "Check average, good, and fast 5K running time standards by age (15–70+) and gender from Beginner to Elite, contrasting regular-runner benchmarks against recreational race averages with live min/km and min/mi pace, Daniels VDOT, and Riegel 10K/half/marathon predictions.",
  },
  {
    title: en.runningStandards.distances["5-mile"].metadata.title,
    path: "/running-times/5-mile",
    description: en.runningStandards.distances["5-mile"].metadata.description,
  },
  {
    title: "Average 10K Time by Age & Gender (Good 10K Run Standards)",
    path: "/running-times/10k",
    description:
      "Learn how long a 10K is in miles (6.21 miles / 10,000 meters) and check 10K running time standards by age (15–70+) and gender across Beginner to Elite levels, with average pace, age-graded score, equivalent Daniels VDOT, Sub-60 to Sub-40 benchmarks, and Riegel 5K/half/marathon predictions.",
  },
  {
    title: en.runningStandards.distances["10-mile"].metadata.title,
    path: "/running-times/10-mile",
    description: en.runningStandards.distances["10-mile"].metadata.description,
  },
  {
    title: "Average Half Marathon Time by Age & Gender (Good 13.1-Mile Standards)",
    path: "/running-times/half-marathon",
    description:
      "Learn how long a half marathon is (13.1 miles / 21.0975 km) and check half marathon time standards by age (18–70+) and gender from Beginner to Elite, contrasting regular-runner averages (1:45:48 men / 2:02:58 women) with mass-race averages (~2:05–2:20), plus instant VDOT, Sub-2:00/Sub-1:45/Sub-1:30 paces, and full marathon predictions.",
  },
  {
    title: "Average Marathon Time by Age & Gender (Good 26.2 Standards)",
    path: "/running-times/marathon",
    description:
      "Compare 26.2-mile marathon finish times by age (18–75+) and gender from Beginner to Elite, contrast global mass-race averages (~4:21–4:32) against trained-runner standards, calculate live pace, Daniels VDOT, and BAA 2026 Boston Marathon qualifying (BQ) gaps, and browse Sub-4:00 to Sub-3:00 milestones.",
  },
  {
    title: en.paceChartHalfMarathon130.metadata.title,
    path: "/pace-charts/half-marathon/1-30",
    description: en.paceChartHalfMarathon130.metadata.description,
  },
  {
    title: en.paceChartHalfMarathon140.metadata.title,
    path: "/pace-charts/half-marathon/1-40",
    description: en.paceChartHalfMarathon140.metadata.description,
  },
  {
    title: "1:45 Half Marathon Pace Chart (Mile & KM Splits)",
    path: "/pace-charts/half-marathon/1-45",
    description:
      "Exact 1:45 half marathon pace chart (8:00.6/mile or 4:58.6/km; hold 8:00/mi for 1:44:53 or 4:58/km for a 1:44:47 cushion) with full 13.1-mile and 21.1-km splits, a 50:15 / 54:35 negative split plan, VDOT ~42.5 training paces, and a printable race wristband.",
  },
  {
    title: "2:55 Marathon Pace Chart (Mile & KM Splits)",
    path: "/pace-charts/marathon/2-55",
    description:
      "Exact 2:55 marathon pace chart (6:40.5/mile or 4:08.8/km; 4:08/km for a 2:54:24 36s buffer; Men 18–34 BQ standard) with full 26.2-mile and 42.2-km splits, a 1:28:15 / 1:26:35 negative split strategy, VDOT ~55.4 training paces, and a printable race wristband.",
  },
  {
    title: en.marathonTargetPace.targets["3-15"].metadata.title,
    path: "/pace-charts/marathon/3-15",
    description: en.marathonTargetPace.targets["3-15"].metadata.description,
  },
  {
    title: "3:25 Marathon Pace Chart",
    path: "/pace-charts/marathon/3-25",
    description:
      "Exact 3:25 marathon pace chart (4:51.5/km or 7:49.1/mi; 1:42:30 halfway; 30-second buffer 3:24:30) with full 26.2-mile and 42.2-km splits, 4:52/km rounding drift analysis, and a printable pace band.",
  },
  {
    title: "3:45 Marathon Pace Chart (Mile & KM Splits)",
    path: "/pace-charts/marathon/3-45",
    description:
      "Exact 3:45 marathon pace chart (8:34.9/mile or 5:19.9/km; 5:19/km for a 3:44:20 sub-3:45 cushion) with full 26.2-mile and 42.2-km splits, a 1:53:30 / 1:51:20 negative split strategy, VDOT ~41.1 training paces, and a printable race wristband.",
  },
  {
    title: en.marathonTargetPace.targets["4-30"].metadata.title,
    path: "/pace-charts/marathon/4-30",
    description: en.marathonTargetPace.targets["4-30"].metadata.description,
  },
  {
    title: "Running Pace Calculator",
    path: "/running-pace-calculator",
    description:
      "Calculate running pace, time, or distance; convert min/km, min/mile, km/h, and mph; and use goal-time pace charts and even splits for 5K, 10K, half marathon, and marathon. Times at the same pace are arithmetic conversions, not fitness-based race predictions. Includes formulas, examples, and print/share results.",
  },
  {
    title: en.gradeAdjustedPaceCalculator.page.name,
    path: "/grade-adjusted-pace-calculator",
    description: en.gradeAdjustedPaceCalculator.metadata.description,
  },
  {
    title: "Altitude Pace Calculator (Elevation & Sea-Level Race Converter)",
    path: "/altitude-pace-calculator",
    description:
      "Calculate altitude-adjusted running pace or convert high-elevation 5K, 10K, half marathon, and marathon race times to sea-level equivalents and Daniels-Gilbert VDOT in ft or meters. Uses the Péronnet / Daniels VO2max hypoxic model with distance aerobic weights, unacclimated vs. 2+ week acclimation toggle, six high-altitude venue presets (Denver, Albuquerque, Flagstaff, Mexico City, Bogotá, Leadville), and a 1,000–10,000 ft slowdown chart.",
  },
  {
    title: "Heat Adjusted Pace Calculator (Temperature & Dew Point)",
    path: "/heat-adjusted-pace-calculator",
    description:
      "Adjust running pace for heat, relative humidity, and dew point in °F or °C and min/mi or min/km. Uses Magnus-Tetens dew point conversion, piecewise temperature-plus-dew-point slowdown interpolation, heat acclimation toggle, adjusted Easy/Marathon/Threshold/Interval training paces, extreme heat warnings, and a 9-band reference chart.",
  },
  {
    title: "Treadmill Calorie Calculator (With Incline, Walk & Run)",
    path: "/treadmill-calorie-calculator",
    description:
      "Calculate exact calories burned on a treadmill using ACSM incline walking and running metabolic equations across speed (mph or km/h), incline (0–30%), duration, and body weight (kg or lbs). Includes 12-3-30, Incline Power Walk, and Easy 5K Run presets, gross vs. net calorie burn, handrail accuracy disclaimer, and a 30-minute reference chart.",
  },
  {
    title: "Walking Calorie Calculator",
    path: "/walking-calorie-calculator",
    description:
      "Calculate gross and net calories burned walking by distance, duration, or steps using the ACSM metabolic walking equation. Adjusts for walking speed, 0%–15% incline grade, and 0–40 lbs (0–18 kg) rucking backpack weight, with an 8-row body-weight chart and printable PNG.",
  },
  {
    title: en.hrvNumbersByAge.metadata.title,
    path: "/blog/hrv-numbers-by-age",
    description: en.hrvNumbersByAge.metadata.description,
  },
  {
    title: zone2Guide.post.seoTitle,
    path: "/blog/zone-2-training-guide",
    description: zone2Guide.post.description,
  },
  {
    title: "Running Electrolytes Guide & Sweat Sodium Calculator",
    path: "/blog/running-electrolytes",
    description:
      "Science-backed running electrolytes and hydration guide with an interactive Sweat & Sodium Loss Estimator (Quick Estimator and Exact Weigh-In Test in metric or imperial units), Duration x Heat decision table covering <60 min to marathon 2.5h+ with carb pairing, electrolyte formula criteria, and hyponatremia safety guidance.",
  },
  {
    title: en.blogRunningFormDrills.post.seoTitle,
    path: "/blog/running-form-drills",
    description: en.blogRunningFormDrills.post.description,
  },
  {
    title: "WHOOP vs Garmin (2026): Which Is Better for Endurance Data?",
    path: "/blog/whoop-vs-garmin",
    description:
      "Honest WHOOP vs Garmin comparison for runners, cyclists, and triathletes: GPS accuracy, HRV recovery, 3-year cost, and how to use your data with AI coaches.",
  },
  {
    title: "Best Fitness & Garmin MCP Servers (2026) — Honest Guide",
    path: "/blog/best-fitness-mcp-servers",
    description:
      "Compare the best fitness and Garmin MCP servers in 2026: open-source vs paid SaaS vs local DIY scripts, OAuth 2.1 security, training load math, and watch sync.",
  },
  {
    title: "COROS vs Garmin (2026): Which Watch Wins for Runners?",
    path: "/blog/coros-vs-garmin",
    description:
      "Honest COROS vs Garmin comparison for runners, trail athletes, and triathletes: battery life, GPS accuracy, training load metrics, price, and switching data.",
  },
  {
    title: "Is Garmin Connect+ Worth It? Best Free Alternatives (2026)",
    path: "/blog/garmin-connect-plus-alternatives",
    description:
      "Objective 2026 review of Garmin Connect+ (Active Intelligence) and the best free or open-source alternatives for real training load, AI coaching, and MCP.",
  },
  {
    title: "Running Calorie Calculator",
    path: "/running-calorie-calculator",
    description:
      "Calculate gross and net calories burned running by distance or duration, pace, body weight, and incline grade or elevation gain using the ACSM running metabolic equation. Includes 5K, 10K, half marathon, and marathon quick presets, carbohydrate/glycogen burn and gel fueling guidance, a 6-distance body-weight chart, and a printable PNG.",
  },
  {
    title: "Race Time Predictor",
    path: "/race-time-predictor",
    description:
      "Estimate equivalent 5K, 10K, half marathon, and marathon times with Daniels VDOT from a recent race, known pace, or local GPX, FIT, or TCX file. Includes pace per km/mile, example tables, marathon assumptions, and model comparisons. Files stay in the browser; equivalents assume preparation for each distance.",
  },
  {
    title: "Daniels' Running Formula and VDOT Guide",
    path: "/daniels-running-formula",
    description:
      "Learn how VDOT and E/M/T/I/R training intensities inform running plans, with clear methodology attribution and an explicit non-affiliation disclosure.",
  },
  {
    title: "VO2 Max Calculator",
    path: "/vo2-max-calculator",
    description:
      "Estimate VO2 max from distance, time, pace, resting heart rate, or fitness data.",
  },
  {
    title: "Cooper Test Calculator (12-Minute Run VO2 Max & Age Standards)",
    path: "/cooper-test-calculator",
    description:
      "Calculate estimated VO2 max, Cooper Institute fitness rating by age and gender (13–50+ and Experienced Athletes), average pace, maximal aerobic speed (MAS), 400m track lap splits, and equivalent 5K/10K times from the Cooper 12-minute run test, target VO2 max planner, or Cooper 1.5-mile run test.",
  },
  {
    title: "Cycling Calorie Calculator",
    path: "/cycling-calorie-calculator",
    description:
      "Calculate calories burned cycling by road speed, MTB trail, stationary bike intensity (Compendium METs), or power meter watts (kJ with 22%–25% gross mechanical efficiency). Includes gross vs. net calories, carbohydrate fueling guidance, and a printable weight-by-speed chart.",
  },
  {
    title: en.swimmingCalorieCalculator.hub.title,
    path: "/swimming-calorie-calculator",
    description: en.swimmingCalorieCalculator.metadata.description,
  },
  {
    title: "Stationary Bike Calorie Calculator (Exercise & Spin Bike)",
    path: "/stationary-bike-calorie-calculator",
    description:
      "Calculate calories burned on a stationary, exercise, spin, Peloton, recumbent, or air/assault bike using 12 2024 Compendium MET tiers or direct power meter watts (kJ with 18%–28% efficiency, default 23.9% where 1 kJ ≈ 1 kcal). Includes 20/30/45/60-min class presets, gross vs. net calories, fat vs. carb substrate split, and a 30/45/60-min weight chart.",
  },
  {
    title: en.rowingCalorieCalculator.hub.title,
    path: "/rowing-calorie-calculator",
    description: en.rowingCalorieCalculator.metadata.description,
  },
  {
    title: en.hikingCalorieCalculator.hub.title,
    path: "/hiking-calorie-calculator",
    description: en.hikingCalorieCalculator.metadata.description,
  },
  {
    title: en.trackSplitCalculator.hub.title,
    path: "/track-split-calculator",
    description: en.trackSplitCalculator.metadata.description,
  },
  {
    title: en.carbLoadingCalculator.catalog.title,
    path: "/carb-loading-calculator",
    description: en.carbLoadingCalculator.metadata.description,
  },
  {
    title: en.raceWeightCalculator.catalog.title,
    path: "/race-weight-calculator",
    description: en.raceWeightCalculator.metadata.description,
  },
  {
    title: en.sweatRateCalculator.catalog.title,
    path: "/sweat-rate-calculator",
    description: en.sweatRateCalculator.metadata.description,
  },
  {
    title: "Cycling Power Zone Calculator",
    path: "/power-zones-calculator",
    description:
      "Calculate continuous whole-watt Coggan cycling power zones from FTP, compare Friel, review common workout targets, and use separately labeled Vance or Stryd running-power models when a plan calls for them.",
  },
  {
    title: "Heart Rate Zones Calculator",
    path: "/heart-rate-zones-calculator",
    description:
      "Build a complete non-overlapping heart-rate training table with Karvonen HRR or max-HR five-zone models, or the Friel LTHR seven-zone model. Outputs every zone's bpm range, percent band, purpose, and feel; use the separate Zone 2 calculator when only one aerobic range is needed.",
  },
  {
    title: "TSS Calculator and Training Stress Score Guide",
    path: "/tss-calculator",
    description:
      "Calculate cycling Training Stress Score and Intensity Factor from duration, Normalized Power or average power, and FTP. Includes the power TSS formula, worked examples, differences between TSS, rTSS, sTSS, and hrTSS, interpretation limits, and links into CTL, ATL, TSB, and the in-app PMC.",
  },
  {
    title: "Training Load Calculator",
    path: "/training-load-calculator",
    description:
      "Project CTL, ATL, and TSB from starting fitness/fatigue and a short table of daily TSS using a TrainingPeaks-style EWMA. Teaching demo of the Performance Management Chart, not the full synced PMC.",
  },
  {
    title: "Max Heart Rate Calculator",
    path: "/max-heart-rate-calculator",
    description:
      "Estimate HRmax by age with Fox, Tanaka, Gulati, HUNT/Nes, or Arena; compare a measured test or observed activity peak; and understand uncertainty before opening full training zones.",
  },
  {
    title: "Zone 2 Heart Rate Calculator",
    path: "/zone-2-heart-rate-calculator",
    description:
      "Calculate one aerobic Zone 2 bpm range from measured max HR, Karvonen heart-rate reserve, Friel LTHR, or age-predicted HRmax. Includes method comparison, a Tanaka age table, talk-test guidance, and an explicit handoff to the complete five- or seven-zone calculator.",
  },
  {
    title: "Brick Workout",
    path: "/brick-workout",
    description:
      "Educational triathlon brick workout hub: bike-to-run formats, combined load and fatigue notes, and CTAs into Olympic/70.3 plan hubs and the workout editor. Not a fake session library.",
  },
  {
    title: "Olympic Triathlon Training Plan",
    path: "/olympic-triathlon-training-plan",
    description:
      "Olympic-distance triathlon planning hub for 1.5 km / 40 km / 10 km. Phase framework, weekly structure, bricks, CSS/FTP context, and confirmable AI load adjustments—not an official day-by-day template.",
  },
  {
    title: "Swim Training Plan",
    path: "/swim-training-plan",
    description:
      "Load-based swim training plan hub for aerobic base, technique, CSS sets, and race prep. Official week-by-day templates are running-only; this page is a framework plus CSS and confirmable AI—not a fake 12-week spreadsheet.",
  },
  {
    title: "GPX FIT TCX Converter",
    path: "/converter",
    description:
      "Free online hub to convert endurance activity files between GPX, FIT, and TCX. One file at a time, up to 16 MB.",
  },
  {
    title: "FIT to GPX Converter",
    path: "/fit-to-gpx",
    description:
      "Free online FIT to GPX converter (file converter). Upload one Garmin FIT activity file, convert to GPX, and download.",
  },
  {
    title: "GPX to FIT Converter",
    path: "/gpx-to-fit",
    description:
      "Free online GPX to FIT converter (file converter). Upload one GPX activity file, convert to Garmin FIT, and download.",
  },
  {
    title: "TCX to GPX Converter",
    path: "/tcx-to-gpx",
    description:
      "Free online TCX to GPX converter (file converter). Upload one TCX activity file, convert to GPX, and download.",
  },
  {
    title: "GPX to TCX Converter",
    path: "/gpx-to-tcx",
    description:
      "Free online GPX to TCX converter (file converter). Upload one GPX activity file, convert to Garmin TCX, and download.",
  },
  {
    title: "FIT to TCX Converter",
    path: "/fit-to-tcx",
    description:
      "Free online FIT to TCX converter (file converter). Upload one Garmin FIT activity file, convert to TCX, and download.",
  },
  {
    title: "TCX to FIT Converter",
    path: "/tcx-to-fit",
    description:
      "Free online TCX to FIT converter (file converter). Upload one TCX activity file, convert to Garmin FIT, and download. Preserve GPS, heart rate, and laps.",
  },
  {
    title: "FIT Course Converter",
    path: "/fit-course-converter",
    description:
      "Convert GPX or TCX route/course files into Garmin-compatible FIT course files.",
  },
];

export const llmToolPages: LlmToolPage[] = [
  ...llmProductPages,
  ...llmFreeToolPages,
];

export function localizedPageUrls(siteUrl: string, path: string) {
  const base = siteUrl.replace(/\/+$/, "");
  return seoIndexedLanguagesForPath(path).map((lang) => {
    const prefix = localePrefix(lang);
    return { lang, url: `${base}${prefix}${path}` };
  });
}
