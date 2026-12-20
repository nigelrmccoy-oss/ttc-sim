import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const infraPath = path.join(ROOT, 'public/data/network/infra.json');
const routesPath = path.join(ROOT, 'public/data/network/routes.json');
const outputPath = path.join(ROOT, 'public/data/network/profiles.json');

async function main() {
  // Check if infra.json exists and has no-data status
  let infraData = null;
  try {
    const infraContent = await fs.promises.readFile(infraPath, 'utf8');
    infraData = JSON.parse(infraContent);
  } catch (err) {
    // infra.json missing - treat as no-data
  }

  // Check if routes.json exists
  let routesData = null;
  try {
    const routesContent = await fs.promises.readFile(routesPath, 'utf8');
    routesData = JSON.parse(routesContent);
  } catch (err) {
    // routes.json missing - use default route shorts
  }

  // If infra has no-data status or routes is missing, write estimate profiles
  if (!infraData || infraData.status === 'no-data' || !routesData) {
    const defaultRoutes = ['2', '4', '5', '6'];
    const profiles = {};

    for (const short of defaultRoutes) {
      profiles[short] = {
        stepM: 10,
        sections: [{
          s0: 0,
          s1: Infinity,
          kind: 'open'
        }],
        basis: 'ESTIMATE no OSM data'
      };
    }

    await fs.promises.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.promises.writeFile(outputPath, JSON.stringify(profiles, null, 2));
    return 0;
  }

  // TODO: Implement actual profile baking when infra data is available
  // This will be done in piece 2 of the split

  return 0;
}

main().then(code => process.exit(code)).catch(err => {
  console.error(err);
  process.exit(1);
});
