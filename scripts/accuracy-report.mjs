#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Constants
const GTFS_PATH = path.join(__dirname, '../../data/gtfs');
const STOPS_FILE = path.join(GTFS_PATH, 'stops.txt');
const ROUTES_FILE = path.join(__dirname, '../../src/game/Routes.ts');
const OUTPUT_FILE = path.join(__dirname, '../logs/accuracy.md');

// Earth radius in meters
const EARTH_RADIUS = 6371000;

// Check if GTFS data exists
if (!fs.existsSync(STOPS_FILE)) {
  console.log('GTFS missing');
  process.exit(0);
}

// Load game's route data
function loadGameStations() {
  try {
    const routesContent = fs.readFileSync(ROUTES_FILE, 'utf8');
    // Extract stations data from Routes.ts
    const stationsMatch = routesContent.match(/stations:\s*\[([\s\S]*?)\]\s*;/);
    if (!stationsMatch) return [];

    const stationsStr = `[${stationsMatch[1]}]`;
    const stations = JSON.parse(stationsStr);

    return stations.map(station => ({
      name: station.name,
      chainageM: station.chainageM,
      platformSide: station.platformSideEstimate || null
    }));
  } catch (err) {
    console.error('Error loading game stations:', err);
    return [];
  }
}

// Load TTC GTFS stops
function loadGtfsStops() {
  try {
    const content = fs.readFileSync(STOPS_FILE, 'utf8');
    const lines = content.trim().split('\n').slice(1); // Skip header
    const stops = [];

    for (const line of lines) {
      const parts = line.split(',');
      if (parts.length >= 7 && parts[1] === '1') { // Line 1 subway
        stops.push({
          stop_id: parts[0],
          stop_name: parts[2],
          stop_lat: parseFloat(parts[4]),
          stop_lon: parseFloat(parts[5]),
          location_type: parseInt(parts[6]),
          parent_station: parts[7] || null
        });
      }
    }

    return stops;
  } catch (err) {
    console.error('Error loading GTFS stops:', err);
    return [];
  }
}

// Calculate distance between two lat/lon points in meters
function haversineDistance(lat1, lon1, lat2, lon2) {
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS * c;
}

// Match game stations to GTFS stops
function matchStations(gameStations, gtfsStops) {
  const matches = [];

  for (const gameStation of gameStations) {
    // Find closest GTFS stop
    let closestStop = null;
    let minDistance = Infinity;

    for (const gtfsStop of gtfsStops) {
      // Skip platform stops (location_type=1)
      if (gtfsStop.location_type === 1) continue;

      const distance = haversineDistance(
        43.7, -79.4, // Game origin (ESTIMATE)
        gtfsStop.stop_lat,
        gtfsStop.stop_lon
      );

      if (distance < minDistance) {
        minDistance = distance;
        closestStop = gtfsStop;
      }
    }

    if (closestStop) {
      matches.push({
        gameStation,
        gtfsStop: closestStop,
        distanceErrorM: minDistance
      });
    }
  }

  return matches;
}

// Calculate spacing errors
function calculateSpacingErrors(matches) {
  const spacingErrors = [];

  for (let i = 1; i < matches.length; i++) {
    const prev = matches[i - 1];
    const curr = matches[i];

    const gameSpacing = curr.gameStation.chainageM - prev.gameStation.chainageM;
    const gtfsSpacing = haversineDistance(
      prev.gtfsStop.stop_lat, prev.gtfsStop.stop_lon,
      curr.gtfsStop.stop_lat, curr.gtfsStop.stop_lon
    );

    spacingErrors.push({
      station1: prev.gameStation.name,
      station2: curr.gameStation.name,
      gameSpacingM: gameSpacing,
      gtfsSpacingM: gtfsSpacing,
      spacingErrorM: Math.abs(gameSpacing - gtfsSpacing),
      spacingErrorPct: Math.abs((gameSpacing - gtfsSpacing) / gtfsSpacing * 100)
    });
  }

  return spacingErrors;
}

// Generate report
function generateReport(matches, spacingErrors) {
  let report = `# TTC Line 1 Accuracy Report\n\n`;
  report += `Generated: ${new Date().toISOString()}\n\n`;
  report += `Comparison between game data and TTC GTFS stops.txt\n\n`;

  report += `## Station Position Errors\n\n`;
  report += `| Station | Position Error (m) | Platform Side |\n`;
  report += `|---------|-------------------|----------------|\n`;

  for (const match of matches) {
    report += `| ${match.gameStation.name} | ${match.distanceErrorM.toFixed(1)} | ${match.gameStation.platformSide || 'unknown'} |\n`;
  }

  report += `\n## Station Spacing Errors\n\n`;
  report += `| Station 1 | Station 2 | Game Spacing (m) | GTFS Spacing (m) | Error (m) | Error (%) |\n`;
  report += `|----------|----------|------------------|------------------|-----------|-----------|\n`;

  for (const error of spacingErrors) {
    report += `| ${error.station1} | ${error.station2} | ${error.gameSpacingM.toFixed(1)} | ${error.gtfsSpacingM.toFixed(1)} | ${error.spacingErrorM.toFixed(1)} | ${error.spacingErrorPct.toFixed(1)} |\n`;
  }

  report += `\n## Summary Statistics\n\n`;
  report += `- Average position error: ${(matches.reduce((sum, m) => sum + m.distanceErrorM, 0) / matches.length).toFixed(1)} m\n`;
  report += `- Average spacing error: ${(spacingErrors.reduce((sum, e) => sum + e.spacingErrorM, 0) / spacingErrors.length).toFixed(1)} m\n`;

  return report;
}

// Main execution
async function main() {
  console.log('Loading game stations...');
  const gameStations = loadGameStations();
  if (gameStations.length === 0) {
    console.error('No game stations found');
    process.exit(1);
  }

  console.log('Loading GTFS stops...');
  const gtfsStops = loadGtfsStops();
  if (gtfsStops.length === 0) {
    console.error('No GTFS stops found for Line 1');
    process.exit(1);
  }

  console.log('Matching stations...');
  const matches = matchStations(gameStations, gtfsStops);
  if (matches.length === 0) {
    console.error('No station matches found');
    process.exit(1);
  }

  console.log('Calculating spacing errors...');
  const spacingErrors = calculateSpacingErrors(matches);

  console.log('Generating report...');
  const report = generateReport(matches, spacingErrors);

  // Ensure logs directory exists
  const logsDir = path.dirname(OUTPUT_FILE);
  if (!fs.existsSync(logsDir)) {
    fs.mkdirSync(logsDir, { recursive: true });
  }

  fs.writeFileSync(OUTPUT_FILE, report);
  console.log(`Report written to ${OUTPUT_FILE}`);
}

main().catch(err => {
  console.error('Error:', err);
  process.exit(1);
});
