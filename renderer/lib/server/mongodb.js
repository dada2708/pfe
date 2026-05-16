import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

function loadRootEnv() {
  for (const file of [path.join(process.cwd(), '.env'), path.join(process.cwd(), '..', '.env')]) {
    if (!fs.existsSync(file)) continue;
    const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!match || process.env[match[1]]) continue;
      process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  }
}

loadRootEnv();

const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/lumen';

let cached = global.__lumenMongoose;
if (!cached) cached = global.__lumenMongoose = { conn: null, promise: null };

export async function connectMongo() {
  if (cached.conn) return cached.conn;
  if (!cached.promise) {
    cached.promise = mongoose.connect(MONGODB_URI, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
    });
  }
  cached.conn = await cached.promise;
  return cached.conn;
}

export function toPlain(doc) {
  if (!doc) return null;
  const raw = typeof doc.toObject === 'function' ? doc.toObject({ virtuals: false }) : doc;
  if (Array.isArray(raw)) return raw.map(toPlain);
  if (raw && typeof raw === 'object') {
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
      if (key === '_id') {
        out.id = String(value);
        out._id = String(value);
      } else if (value instanceof Date) {
        out[key] = value.toISOString();
      } else if (value && typeof value === 'object') {
        out[key] = toPlain(value);
      } else {
        out[key] = value;
      }
    }
    return out;
  }
  return raw;
}
