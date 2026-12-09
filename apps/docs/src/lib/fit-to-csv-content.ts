export const FIT_TO_CSV_SEO = {
  path: "/fit-to-csv",
  title: "FIT to CSV Converter (Free, Browser-Based Garmin FIT Tool)",
  description:
    "Convert Garmin, Wahoo, or Zwift .FIT files to clean CSV spreadsheets instantly in your browser. Export second-by-second HR, power, pace, GPS & laps—no upload.",
  h1: "FIT to CSV Converter",
  subtitle:
    "Decode Garmin, Wahoo, Coros, and Zwift .FIT activity files into clean CSV spreadsheets directly in your browser. Preview the first 20 rows, pick Records, Laps, or Session tables, choose speed or pace units, and download Excel-ready UTF-8 CSV.",
  privacyBadge:
    "Runs locally in your browser — your Garmin/Strava files never leave your device",
  keywords: [
    "fit to csv",
    "fit to csv converter",
    "convert fit file to csv",
    "convert fit to csv",
    "fit file to csv",
    "garmin fit to csv",
    "fit to csv python",
  ],
} as const;

export const FIT_TO_CSV_FIELD_REFERENCE = [
  {
    field: "timestamp",
    fitMessage: "record / lap / session",
    unit: "ISO 8601 UTC",
    notes:
      "Decoded from Garmin's 1989-12-31 FIT epoch into standard ISO-8601 strings (e.g. 2026-11-15T07:30:00.000Z) that Excel, Google Sheets, and pandas parse cleanly.",
  },
  {
    field: "heart_rate",
    fitMessage: "record (avg/max in lap & session)",
    unit: "bpm",
    notes:
      "Second-by-second optical or chest-strap heart rate in beats per minute; blank when no heart-rate sensor was active.",
  },
  {
    field: "power",
    fitMessage: "record (avg/max/NP in session)",
    unit: "W (watts)",
    notes:
      "Cycling power meter or running power stream in watts, plus average, max, and normalized power in Session exports.",
  },
  {
    field: "cadence",
    fitMessage: "record / lap / session",
    unit: "rpm (or strides/min)",
    notes:
      "Combines whole cadence with fractional cadence when recorded by Garmin, Wahoo, or Stryd sensors.",
  },
  {
    field: "speed",
    fitMessage: "record (enhanced_speed fallback to speed)",
    unit: "m/s, km/h, min/km, or min/mi",
    notes:
      "Reads Garmin's high-resolution enhanced_speed field first and converts on export to m/s, km/h, min/km, or min/mi.",
  },
  {
    field: "distance",
    fitMessage: "record / lap / session",
    unit: "m, km, or mi",
    notes:
      "Cumulative activity distance in Records and per-split distance in Laps and Session exports.",
  },
  {
    field: "altitude",
    fitMessage: "record (enhanced_altitude fallback to altitude)",
    unit: "m or ft",
    notes:
      "Prefers barometric/GPS enhanced_altitude over legacy 16-bit altitude to preserve elevation precision.",
  },
  {
    field: "position_lat / position_long",
    fitMessage: "record",
    unit: "decimal degrees (WGS84)",
    notes:
      "Automatically converted from Garmin 32-bit semicircles (semicircles × 180 / 2^31) into standard decimal latitude and longitude.",
  },
  {
    field: "temperature",
    fitMessage: "record",
    unit: "°C",
    notes:
      "Ambient device or Tempe sensor reading in degrees Celsius whenever recorded in the .FIT stream.",
  },
] as const;

export const FIT_TO_CSV_PYTHON_SNIPPET = `import pandas as pd

# Read the exported Records CSV (UTF-8 with BOM supported automatically)
df = pd.read_csv("activity.records.csv", parse_dates=["timestamp"])

# Quick summary stats for heart rate, power, and speed
print(df[["heart_rate", "power", "speed_m_s"]].describe())

# Example: compute 30-second rolling power average
df["power_30s"] = df["power"].rolling(window=30, min_periods=1).mean()`;

export const FIT_TO_CSV_FAQS = [
  {
    question: "How do I convert a Garmin .FIT file to CSV?",
    answer:
      "Drop one or more .fit files from Garmin Connect, Wahoo, Coros, or Zwift into the converter above—or click Try Sample FIT File to test immediately. Select whether you want Records (second-by-second data), Laps, or Session summary rows, pick your columns and speed/pace units, preview the first 20 rows, and click Download CSV.",
  },
  {
    question: "Are my Garmin, Wahoo, or Strava .FIT files uploaded to a server?",
    answer:
      "No. Parsing and CSV generation run 100% locally in your browser using the official Garmin FIT JavaScript SDK. Your raw .fit files, GPS coordinates, and biometric streams never leave your device.",
  },
  {
    question:
      "Will the exported CSV open cleanly in Microsoft Excel and Google Sheets?",
    answer:
      "Yes. Every exported CSV uses RFC 4180 quoting, standard CRLF line endings, spreadsheet formula-injection protection on text fields, and a UTF-8 BOM prefix so Microsoft Excel on Windows and macOS opens columns and symbols cleanly without garbled characters.",
  },
  {
    question: "How can I analyze an exported FIT CSV in Python with pandas?",
    answer:
      "Export the Records CSV in raw m/s and metric units, then load it directly with pd.read_csv('activity.records.csv', parse_dates=['timestamp']). Because GPS semicircles are pre-converted to decimal degrees and timestamps use ISO 8601 UTC, you can immediately plot heart rate, power, pace, and route tracks without writing binary FIT decoders.",
  },
  {
    question:
      "What is the difference between Records, Laps, and Session CSV tables?",
    answer:
      "Records CSV contains the full second-by-second sensor stream (timestamp, heart rate, power, cadence, speed/pace, distance, altitude, GPS latitude/longitude, and temperature). Laps CSV exports one row per manual or auto-lap split. Session CSV exports high-level activity totals such as sport, duration, total distance, normalized power, and average heart rate.",
  },
] as const;

export const FIT_TO_CSV_RELATED_LINKS = [
  { href: "/fit-file-viewer", label: "FIT File Viewer" },
  { href: "/tcx-to-fit", label: "TCX to FIT Converter" },
  { href: "/gpx-to-fit", label: "GPX to FIT Converter" },
  { href: "/fit-to-gpx", label: "FIT to GPX Converter" },
  { href: "/fit-to-tcx", label: "FIT to TCX Converter" },
  { href: "/converter", label: "GPX / FIT / TCX Converter Hub" },
  { href: "/free-ai-workout-review", label: "Free AI Workout Review" },
  { href: "/tools", label: "All Free Training Tools" },
] as const;
