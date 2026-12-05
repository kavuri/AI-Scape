import fs from 'fs';
import path from 'path';
import type { SavedDesign } from '../src/types/garden.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DESIGNS_FILE = path.join(DATA_DIR, 'saved-designs.json');

function ensureStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(DESIGNS_FILE)) {
    fs.writeFileSync(DESIGNS_FILE, '[]', 'utf-8');
  }
}

export function listSavedDesigns(): SavedDesign[] {
  ensureStore();
  try {
    const raw = fs.readFileSync(DESIGNS_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedDesign[]) : [];
  } catch {
    return [];
  }
}

export function upsertSavedDesign(design: SavedDesign): SavedDesign[] {
  ensureStore();
  const existing = listSavedDesigns().filter((d) => d.id !== design.id);
  const updated = [design, ...existing].slice(0, 50);
  fs.writeFileSync(DESIGNS_FILE, JSON.stringify(updated, null, 2), 'utf-8');
  return updated;
}

export function deleteSavedDesign(id: string): SavedDesign[] {
  ensureStore();
  const updated = listSavedDesigns().filter((d) => d.id !== id);
  fs.writeFileSync(DESIGNS_FILE, JSON.stringify(updated, null, 2), 'utf-8');
  return updated;
}
